#!/usr/bin/env python3
"""Stage the player-only Trunk output as deployable Cloudflare static assets."""
import argparse
import base64
import gzip
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "engine/rustudio"


def git(path, *args):
    return subprocess.check_output(["git", "-C", path, *args], text=True).strip()


def package(source, output, optimizer):
    page = (source / "index.html").read_text()
    used_wasm = re.search(r"module_or_path: ['\"]/?([^'\"]+\.wasm)['\"]", page)
    used_js = re.search(r"import init, \* as bindings from ['\"]/?([^'\"]+\.js)['\"]", page)
    if not used_wasm or not used_js:
        raise ValueError("Trunk page did not include one WASM entry and one JS binding module.")
    wasm = source / used_wasm[1]
    script = source / used_js[1]
    if output.exists():
        raise ValueError(f"Destination already exists: {output}")
    shutil.copytree(ROOT / "web", output)
    runtime = output / "runtime"
    runtime.mkdir()
    with tempfile.TemporaryDirectory() as temporary:
        if optimizer:
            optimized = Path(temporary) / "optimized.wasm"
            subprocess.run([
                optimizer, str(wasm), "-O1", "--enable-simd", "--enable-bulk-memory",
                "--enable-sign-ext", "--enable-nontrapping-float-to-int",
                "--enable-exception-handling", "--enable-reference-types",
                "--enable-multivalue", "--enable-mutable-globals", "--strip-debug",
                "--strip-producers", "-o", str(optimized),
            ], check=True)
            wasm = optimized
        blob = wasm.read_bytes()
        name = f"rustudio-player-{hashlib.sha256(blob).hexdigest()[:16]}.wasm"
        integrity = "sha384-" + base64.b64encode(hashlib.sha384(blob).digest()).decode()
        page = re.sub(r'(<link[^>]*href="[^"]*' + re.escape(used_wasm[1]) + r'"[^>]*integrity=")[^"]+',
                      lambda match: match[1] + integrity, page)
        page = page.replace(used_wasm[1], name)
        # The source Trunk build uses root-relative module and preload URLs.
        for filename in (name, script.name):
            page = page.replace(f"/{filename}", f"/runtime/{filename}")
        page = page.replace("</head>", "<style>#rsw_player{display:none!important}</style></head>")
        (runtime / "index.html").write_text(page)
        (runtime / (name + ".gz")).write_bytes(gzip.compress(blob, compresslevel=9, mtime=0))
        br = runtime / (name + ".br")
        cached_br = source / (wasm.name + ".br")
        if not optimizer and cached_br.is_file():
            shutil.copyfile(cached_br, br)
        else:
            subprocess.run(["brotli", "-q", "9", "-o", str(br), str(wasm)], check=True)

    shutil.copyfile(script, runtime / script.name)
    # Trunk's HTML also references its favicon and web manifest.
    for pattern in ("rustudio-*.png", "apple-touch-icon.png", "manifest.webmanifest"):
        for asset in source.glob(pattern):
            shutil.copyfile(asset, output / asset.name)
            shutil.copyfile(asset, runtime / asset.name)
    shutil.copyfile(ROOT / "LICENSE", output / "GPL-3.0.txt")
    revisions = {
        "project": "https://github.com/matthewgard1/place-player/tree/" + git(ROOT, "rev-parse", "HEAD"),
        "engine": "https://github.com/matthewgard1/rustudio/tree/" + git(ENGINE, "rev-parse", "HEAD"),
        "wasmSha256": hashlib.sha256(blob).hexdigest(),
        "wasmBrotliBytes": br.stat().st_size,
    }
    (output / "source.json").write_text(json.dumps(revisions, indent=2) + "\n")
    print(json.dumps(revisions, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trunk_output", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--wasm-opt", help="Path to Binaryen wasm-opt")
    args = parser.parse_args()
    package(args.trunk_output, args.destination, args.wasm_opt)
