#!/usr/bin/env python3
"""Run a declarative place capture job and write a media receipt."""
import argparse
import ctypes
from datetime import datetime
import errno
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time


HERE = Path(__file__).resolve().parent
CAMERA_PREFIX = "PLACE_PLAYER_CAMERA "
EDIT_FOV = 70
MIME = {"still": "image/png", "clip": "video/mp4", "audio": "audio/mp4"}
EXTENSION = {"still": ".png", "clip": ".mp4", "audio": ".m4a"}


def disable_network():
    if sys.platform != "linux":
        raise ValueError("--no-network requires Linux. Use the capture container on other platforms.")
    try:
        seccomp = ctypes.CDLL("libseccomp.so.2")
    except OSError as error:
        raise ValueError("--no-network requires libseccomp.so.2.") from error
    seccomp.seccomp_init.argtypes = [ctypes.c_uint32]
    seccomp.seccomp_init.restype = ctypes.c_void_p
    seccomp.seccomp_syscall_resolve_name.argtypes = [ctypes.c_char_p]
    seccomp.seccomp_rule_add.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_uint]
    seccomp.seccomp_load.argtypes = [ctypes.c_void_p]
    seccomp.seccomp_release.argtypes = [ctypes.c_void_p]
    seccomp.seccomp_release.restype = None
    allow = 0x7fff0000  # SCMP_ACT_ALLOW
    deny = 0x00050000 | errno.EPERM  # SCMP_ACT_ERRNO(EPERM)
    context = seccomp.seccomp_init(allow)
    if not context:
        raise ValueError("Could not initialize the network restriction.")
    try:
        # The filter is inherited by Rustudio, FFmpeg and their descendants.
        # io_uring can create sockets without going through the socket syscall.
        for syscall in (b"socket", b"io_uring_setup"):
            syscall_number = seccomp.seccomp_syscall_resolve_name(syscall)
            if syscall_number < 0 or seccomp.seccomp_rule_add(context, deny, syscall_number, 0) != 0:
                raise ValueError("Could not configure the network restriction.")
        if seccomp.seccomp_load(context) != 0:
            raise ValueError("Could not enforce the network restriction.")
    finally:
        seccomp.seccomp_release(context)
    os.environ["RUSTUDIO_OFFLINE"] = "1"


def digest(path):
    sha = hashlib.sha256()
    with path.open("rb") as source:
        for data in iter(lambda: source.read(1024 * 1024), b""):
            sha.update(data)
    return sha.hexdigest()


def number(value, minimum, maximum, label):
    if type(value) not in (int, float) or not math.isfinite(value) or not minimum <= value <= maximum:
        raise ValueError(f"{label} must be between {minimum} and {maximum}")
    return value


def vector(value, label):
    if not isinstance(value, list) or len(value) != 3:
        raise ValueError(f"{label} needs three coordinates")
    return [number(x, -1e7, 1e7, label) for x in value]


def viewport(value):
    if not isinstance(value, list) or len(value) != 2 or any(
        type(x) is not int or not 2 <= x <= 4096 or x % 2 for x in value
    ):
        raise ValueError("Viewport needs two even pixel dimensions from 2 to 4096")
    return value


def normalize(spec, defaults):
    if not isinstance(spec, dict):
        raise ValueError("Each shot must be an object")
    extra = spec.keys() - {
        "context", "mode", "media", "camera", "subject", "offset", "label",
        "interaction", "inputs", "duration", "audio", "after", "viewport", "fps", "timeout",
    }
    if extra:
        raise ValueError("Unsupported shot fields: " + ", ".join(sorted(extra)))
    shot = dict(spec)
    shot.setdefault("context", "play")
    shot.setdefault("media", "still")
    shot.setdefault("mode", "spawn")
    shot.setdefault("after", 0.25 if shot["context"] == "edit" else 1.5)
    shot.setdefault("duration", 4)
    shot.setdefault("timeout", 15)
    shot.setdefault("fps", defaults.get("fps", 12))
    shot.setdefault("audio", shot["media"] == "audio")
    number(shot["after"], 0.15 if shot["context"] == "edit" else 0.5, 60, "Capture start")
    number(shot["duration"], 1, 30, "Duration")
    number(shot["timeout"], 1, 60, "Timeout")
    if type(shot["fps"]) is not int or not 1 <= shot["fps"] <= 24:
        raise ValueError("FPS must be a whole number from 1 to 24")
    if shot["context"] not in ("play", "edit") or shot["media"] not in MIME:
        raise ValueError("Unknown context or media")
    if shot["mode"] not in ("spawn", "fixed", "landmark"):
        raise ValueError("Choose spawn, fixed or landmark")
    if type(shot["audio"]) is not bool or (shot["media"] == "still" and shot["audio"]) or (
        shot["media"] == "audio" and not shot["audio"]
    ):
        raise ValueError("Audio is available for clips and audio-only takes")
    camera = shot.get("camera")
    if camera is not None:
        if not isinstance(camera, dict) or camera.keys() - {"eye", "target", "up", "verticalFov", "viewport"}:
            raise ValueError("Invalid camera")
        eye = vector(camera.get("eye"), "Camera eye")
        target = vector(camera.get("target"), "Camera target")
        if math.dist(eye, target) < 0.001:
            raise ValueError("Camera eye and target must differ")
        if "up" in camera and math.hypot(*vector(camera["up"], "Camera up")) < 0.001:
            raise ValueError("Camera up must be nonzero")
        number(camera.get("verticalFov", 65), 1, 120, "Vertical FOV")
    if shot["mode"] == "fixed" and camera is None:
        raise ValueError("Fixed shots require a camera")
    if shot["mode"] == "landmark" and camera is None:
        subject = shot.get("subject")
        if not isinstance(subject, str) or not 0 < len(subject.strip()) <= 240:
            raise ValueError("Landmark shots need a name or Workspace path")
        if "offset" in shot and math.hypot(*vector(shot["offset"], "Landmark offset")) < 0.001:
            raise ValueError("Landmark offset must be nonzero")
    saved_size = (camera or {}).get("viewport")
    shot["viewport"] = viewport(shot.get("viewport", saved_size or defaults.get("viewport", [854, 480])))
    if saved_size is not None and viewport(saved_size) != shot["viewport"]:
        raise ValueError("Viewport differs from saved camera")
    inputs = shot.get("inputs", [])
    if not isinstance(inputs, list) or len(inputs) > 24:
        raise ValueError("Provide up to 24 inputs")
    if "interaction" in shot:
        interaction = shot["interaction"]
        if not isinstance(interaction, dict) or set(interaction) != {"key"}:
            raise ValueError("This renderer supports key interactions")
        inputs = [*inputs, {"key": interaction["key"], "at": 0.5}]
    if shot["context"] == "edit":
        if shot["media"] != "still" or camera is None or inputs:
            raise ValueError("Edit capture supports fixed stills with an explicit camera and no inputs")
        if camera.get("verticalFov", EDIT_FOV) != EDIT_FOV or camera.get("up", [0, 1, 0]) != [0, 1, 0]:
            raise ValueError(f"Edit camera uses a {EDIT_FOV}° FOV and world up. Use Play for a custom lens or roll.")
    shot["inputs"] = inputs
    return shot


def control_args(shot):
    args = []
    for control in shot["inputs"]:
        if not isinstance(control, dict):
            raise ValueError("Each input must be an object")
        at = number(control.get("at"), 0, 90, "Input time")
        if "key" in control and not control.keys() - {"key", "at", "hold"}:
            key = control["key"]
            if not isinstance(key, str) or not re.fullmatch(r"[A-Za-z0-9_]{1,24}", key):
                raise ValueError("Enter a Rustudio key name such as W, Space or Enter")
            hold = number(control.get("hold", 0.08), 0.02, 30, "Key hold")
            args.extend(["--key", f"{key}@{at}:{hold}"])
        elif "click" in control and set(control) == {"click", "at"}:
            point = control["click"]
            if not isinstance(point, list) or len(point) != 2 or any(
                type(x) is not int or not 0 <= x < bound for x, bound in zip(point, shot["viewport"])
            ):
                raise ValueError("Click must be within the viewport")
            args.extend(["--click", f"{point[0]},{point[1]}@{at}"])
        else:
            raise ValueError("Input must be a timed key or click")
    return args


def edit_angles(camera):
    x, y, z = (b - a for a, b in zip(camera["eye"], camera["target"]))
    return [*camera["eye"], math.degrees(math.atan2(-x, -z)), math.degrees(math.atan2(y, math.hypot(x, z)))]


def run(command, *, log, timeout, env=None):
    try:
        with log.open("wb") as output:
            subprocess.run(command, stdout=output, stderr=subprocess.STDOUT, timeout=timeout, env=env, check=True)
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
        tail = log.read_text(errors="replace")[-600:].strip()
        raise RuntimeError(f"{Path(command[0]).name} failed: {tail or error}") from error


def camera_script(shot, destination):
    payload = json.dumps({k: shot[k] for k in ("mode", "camera", "subject", "offset", "viewport") if k in shot})
    delimiter = "="
    while f"]{delimiter}]" in payload:
        delimiter += "="
    template = (HERE / "play-camera.luau").read_text()
    destination.write_text(template.replace("SHOT_JSON", f"[{delimiter}[{payload}]{delimiter}]", 1))


def timestamp(path):
    details = path.stat()
    if hasattr(details, "st_birthtime"):
        return details.st_birthtime
    data = subprocess.check_output(["stat", "--format=%w", path], text=True).strip()
    if data == "-":
        return details.st_mtime
    clock, zone = data.rsplit(" ", 1)
    seconds, _, nanos = clock.partition(".")
    # GNU stat writes nanoseconds and a separate numeric offset. Python 3.10
    # rejects that representation in fromisoformat.
    whole = datetime.strptime(f"{seconds} {zone}", "%Y-%m-%d %H:%M:%S %z")
    return whole.timestamp() + float(f"0.{nanos}")


def write_media(shot, frames, temporary, destination):
    if shot["media"] == "still":
        shutil.copyfile(frames[0], destination)
        return False
    fps = shot["fps"]
    has_video = shot["media"] == "clip"
    audio = [p for p in (temporary / "legacy.wav", temporary / "graph.wav") if p.exists() and p.stat().st_size > 44]
    args = ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-y"]
    if has_video:
        for ordinal, frame in enumerate(frames):
            os.link(frame, temporary / f"frame-{ordinal:04d}.png")
        args += ["-framerate", str(fps), "-i", str(temporary / "frame-%04d.png")]
    if shot["audio"]:
        if not audio:
            raise RuntimeError("Rustudio produced neither audio capture stream")
        take_start = timestamp(frames[0])
        filters = []
        labels = []
        for ordinal, path in enumerate(audio):
            # Rustudio refreshes the WAV header once a second. Read the samples
            # through EOF so the unflushed header length does not cut the take.
            args += ["-f", "f32le", "-ar", "48000", "-ac", "2", "-skip_initial_bytes", "44", "-i", str(path)]
            delay = timestamp(path) - take_start
            label = f"a{ordinal}"
            filters.append(
                f"[{int(has_video) + ordinal}:a]atrim=start={max(-delay, 0):.6f},"
                f"asetpts=PTS-STARTPTS,adelay={round(max(delay, 0) * 1000)}:all=1,apad[{label}]"
            )
            labels.append(f"[{label}]")
        filters.append("".join(labels) + f"amix=inputs={len(labels)}:normalize=0[mix]")
        args += ["-filter_complex", ";".join(filters), "-map", "[mix]", "-c:a", "aac", "-b:a", "160k"]
    if has_video:
        args += ["-map", "0:v:0", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-threads", "2"]
    args += ["-t", f"{shot['duration']:.6f}", "-movflags", "+faststart", str(destination)]
    run(args, log=temporary / "ffmpeg.log", timeout=120)
    return shot["audio"]


def take(engine, place, shot, temporary, media):
    started = time.monotonic()
    args = [engine, str(place), "--headless", "--no-ui", "--no-plugins", "--no-addons",
            "--window", "x".join(map(str, shot["viewport"]))]
    after = shot["after"]
    playing = shot["context"] == "play"
    if playing:
        args += ["--play", "--from-play", *control_args(shot)]
        setup = temporary / "camera.luau"
        camera_script(shot, setup)
        # Start the camera just before the first requested screenshot, in Play.
        args += ["--luau", "client", f"{setup}@{max(0.2, after - 0.25):.6f}"]
    else:
        args += ["--camera", ",".join(map(str, edit_angles(shot["camera"])))]

    fps = shot["fps"]
    count = math.ceil(shot["duration"] * fps) if shot["media"] == "clip" else 1
    times = [after + index / fps for index in range(count)]
    if shot["media"] == "audio":
        times.append(after + shot["duration"])
    if not shot["audio"]:
        args += ["--fixed-dt", "1/60"]
    report = temporary / "rustudio.json"
    args += ["--screenshot", str(temporary / "take.png"), "--shots", ",".join(f"{t:.6f}" for t in times),
             "--result", str(report)]
    env = {**os.environ, "RUSTUDIO_NO_SESSION": "1", "RUSTUDIO_NO_AUDIO": "1"}
    if shot["audio"]:
        env.update(RUSTUDIO_AUDIO_CAPTURE=str(temporary / "legacy.wav"),
                   RUSTUDIO_GRAPH_CAPTURE=str(temporary / "graph.wav"))
        args += ["--audio"]
    run(args, log=temporary / "engine.log", timeout=max(times) + shot["timeout"] + 60, env=env)
    rendered = time.monotonic()
    result = json.loads(report.read_text())
    if result["state"] != shot["context"] or len(result["shots"]) != len(times):
        raise RuntimeError(f"Engine ended with {result['state']}/{result['ended']} and {len(result['shots'])} of {len(times)} frames")
    frames = [Path(path) for path in result["shots"]]
    with frames[0].open("rb") as image:
        first = image.read(24)
    if first[:8] != b"\x89PNG\r\n\x1a\n" or list(struct.unpack(">II", first[16:24])) != shot["viewport"]:
        raise RuntimeError("Captured viewport does not match the requested dimensions")
    if playing:
        camera = next((json.JSONDecoder().raw_decode(line["text"].split(CAMERA_PREFIX, 1)[1])[0]
                       for line in result.get("output", []) if CAMERA_PREFIX in line["text"]), None)
        if camera is None:
            raise RuntimeError("Engine did not report the Play camera")
    else:
        camera = {**shot["camera"], "up": [0, 1, 0], "verticalFov": EDIT_FOV, "viewport": shot["viewport"]}
    has_audio = write_media(shot, frames, temporary, media)
    complete = time.monotonic()
    return {
        "camera": camera, "captureContext": shot["context"], "width": shot["viewport"][0],
        "height": shot["viewport"][1], "fps": fps if shot["media"] == "clip" else None,
        "duration": shot["duration"] if shot["media"] != "still" else None, "audio": has_audio,
        "timings": {"engineMs": round((rendered - started) * 1000),
                    "encodeMs": round((complete - rendered) * 1000),
                    "simulationSeconds": result["seconds"]},
        "engineWarnings": result["warnings"], "engineErrors": result["errors"],
    }


def atomic_json(path, value):
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as output:
        json.dump(value, output, indent=2)
        output.write("\n")
    os.replace(output.name, path)


def job(args):
    spec = json.loads(args.job.read_text())
    if not isinstance(spec, dict) or not isinstance(spec.get("shots"), list) or not 1 <= len(spec["shots"]) <= 24:
        raise ValueError("The job must contain one to 24 declarative shots")
    if args.place.suffix.lower() not in (".rbxl", ".rbxlx"):
        raise ValueError("Input needs a .rbxl or .rbxlx extension")
    executable = shutil.which(args.engine)
    if not executable:
        raise ValueError("Rustudio is missing. Set --engine or add rustudio to PATH.")
    executable = str(Path(executable).resolve())
    engine = {"name": os.environ.get("PLACE_PLAYER_ENGINE_ID", "Rustudio"), "sha256": digest(Path(executable))}
    args.output.mkdir(parents=True, exist_ok=True)
    results = []
    with tempfile.TemporaryDirectory(prefix="place-capture-", dir=args.output) as directory:
        workspace = Path(directory)
        pinned = workspace / ("input" + args.place.suffix.lower())
        shutil.copyfile(args.place, pinned)
        input_sha = digest(pinned)
        if "inputSha256" in spec and input_sha != spec["inputSha256"]:
            raise ValueError("Input SHA-256 does not match the pinned place version")
        for index, original in enumerate(spec["shots"]):
            row = {"ordinal": index, "spec": original}
            results.append(row)
            temporary = workspace / f"shot-{index:02d}"
            temporary.mkdir()
            try:
                shot = normalize(original, spec)
                filename = f"shot-{index:02d}" + EXTENSION[shot["media"]]
                media = temporary / filename
                receipt = take(executable, pinned, shot, temporary, media)
                row.update(mime=MIME[shot["media"]], file=filename, savedShot={**original, "camera": receipt["camera"]},
                           receipt={**receipt, "inputSha256": input_sha, "sha256": digest(media),
                                    "bytes": media.stat().st_size, "renderer": engine})
                os.replace(media, args.output / filename)
            except (ValueError, OSError, RuntimeError, KeyError) as error:
                row.update(error=str(error)[-1200:])
            for name in ("engine.log", "rustudio.json", "ffmpeg.log"):
                log = temporary / name
                if log.exists():
                    log.replace(args.output / f"shot-{index:02d}.{name}")
    success = sum("receipt" in row for row in results)
    status = "complete" if success == len(results) else "partial" if success else "failed"
    result = {key: spec[key] for key in ("fileId", "versionId", "operationId") if key in spec}
    result.update(status=status, inputSha256=input_sha, renderer=engine, shots=results)
    if args.no_network:
        result["network"] = "disabled"
    atomic_json(args.output / "receipt.json", result)
    print(json.dumps({"status": status, "receipt": str(args.output / "receipt.json")}))
    return 0 if status == "complete" else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("place", type=Path, help="Exact local .rbxl or .rbxlx file")
    parser.add_argument("--job", type=Path, required=True, help="JSON capture job")
    parser.add_argument("--output", type=Path, required=True, help="Directory for media and receipt.json")
    parser.add_argument("--engine", default="rustudio", help="Rustudio executable or PATH name")
    parser.add_argument("--no-network", action="store_true", help="Block network access for the capture and its subprocesses (Linux)")
    args = parser.parse_args()
    args.place = args.place.resolve()
    args.output = args.output.resolve()
    try:
        if args.no_network:
            disable_network()
        return job(args)
    except (ValueError, OSError) as error:
        parser.exit(2, f"Capture job failed: {error}\n")


if __name__ == "__main__":
    raise SystemExit(main())
