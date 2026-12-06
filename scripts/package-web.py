#!/usr/bin/env python3
"""Package the player for Cloudflare or a plain HTTP static host."""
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


def source_revisions():
    packaged = ROOT / "source-revisions.json"
    if packaged.is_file():
        return json.loads(packaged.read_text())
    return {
        "project": "https://github.com/matthewgard1/place-player/tree/" + git(ROOT, "rev-parse", "HEAD"),
        "engine": "https://github.com/matthewgard1/rustudio/tree/" + git(ENGINE, "rev-parse", "HEAD"),
    }


def package(source, output, optimizer, static):
    page = (source / "index.html").read_text()
    used_wasm = re.search(r"module_or_path: ['\"](?:\./|/)?([^'\"]+\.wasm)['\"]", page)
    used_js = re.search(r"import init, \* as bindings from ['\"](?:\./|/)?([^'\"]+\.js)['\"]", page)
    if not used_wasm or not used_js:
        raise ValueError("Trunk page did not include one WASM entry and one JS binding module.")
    wasm = source / used_wasm[1]
    script = source / used_js[1]
    if output.exists():
        raise ValueError(f"Destination already exists: {output}")
    shutil.copytree(ROOT / "web", output)
    runtime = output / "runtime"
    runtime.mkdir()
    for filename in ("runtime-assets.js", "lighting.mjs", "lighting-worker.mjs", "lighting-format.mjs"):
        shutil.move(output / filename, runtime / filename)
    prefetch = output / "studio-prefetch.js"
    prefetch_script = prefetch.read_text()
    prefetch.unlink()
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
        canvas_module = output / "player-canvas.mjs"
        canvas_module.write_text(canvas_module.read_text()
                                 .replace("__PLACE_PLAYER_BINDINGS__.js", script.name)
                                 .replace("__PLACE_PLAYER_WASM__.wasm", name))
        integrity = "sha384-" + base64.b64encode(hashlib.sha384(blob).digest()).decode()
        page = re.sub(r'(<link[^>]*href="[^"]*' + re.escape(used_wasm[1]) + r'"[^>]*integrity=")[^"]+',
                      lambda match: match[1] + integrity, page)
        page = page.replace(used_wasm[1], name)
        # Trunk emits root-relative URLs. The runtime and its files share a
        # directory in both distributions, including on subdirectory hosts.
        for filename in (name, script.name, *[p.name for p in source.glob("rustudio-*.png")]):
            page = page.replace(f'"/{filename}', f'"./{filename}')
            page = page.replace(f"'/{filename}", f"'./{filename}")
        page = page.replace('fetch("./__rbx_health", { cache: "no-store" })',
                            'Promise.resolve(new Response(null, { status: 404 }))')
        # Static and hosted runtimes enforce the same connection policy. The
        # only HTTP fetch allowed in this iframe is the engine binary itself.
        page = page.replace('<meta charset="utf-8" />', f'''<meta charset="utf-8" />
  <script>
    window.__rswOffline = new URLSearchParams(location.search).get("offline") === "1";
    if (window.__rswOffline) {{
      const wasm = new URL("./{name}", location.href).href;
      const policy = document.createElement("meta");
      policy.httpEquiv = "Content-Security-Policy";
      policy.content = `default-src 'none'; connect-src ${{wasm}}; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; worker-src 'self'; img-src 'self' data: blob:; manifest-src 'self'; form-action 'none'; base-uri 'none'`;
      document.head.append(policy);
    }}
  </script>''', 1)
        page = page.replace('window.__rswBootPack = fetch("./studio-boot.pack.gz")',
                            'window.__rswBootPack = (window.__rswBootPackResponse = window.__rswOffline'
                            ' ? Promise.resolve(new Response(null, { status: 404 })) : fetch("./studio-boot.pack.gz"))')
        relay = "false" if static else "true"
        page = page.replace("</head>",
                            '<style>#rsw_player{display:none!important}</style>'
                            f'<script data-relay="{relay}" src="./runtime-assets.js"></script>'
                            f'<script>{prefetch_script}</script></head>')
        revisions = source_revisions()
        revisions.update(wasmSha256=hashlib.sha256(blob).hexdigest(), wasmBytes=len(blob))
        if static:
            (runtime / name).write_bytes(blob)
        else:
            (runtime / (name + ".gz")).write_bytes(gzip.compress(blob, compresslevel=9, mtime=0))
            br = runtime / (name + ".br")
            cached_br = source / (wasm.name + ".br")
            if not optimizer and cached_br.is_file():
                shutil.copyfile(cached_br, br)
            else:
                subprocess.run(["brotli", "-q", "9", "-o", str(br), str(wasm)], check=True)
            revisions["wasmBrotliBytes"] = br.stat().st_size

    bindings = script.read_text()
    if "export function bake_lighting(" in bindings:
        if "wasmModule = module;" not in bindings:
            raise ValueError("The pinned wasm-bindgen module binding could not be found.")
        page = page.replace("import init, * as bindings", 'import { createLightingPool } from "./lighting.mjs";\nimport init, * as bindings')
        page = page.replace(
            'window.wasmBindings = bindings;',
            'window.wasmBindings = bindings;\n'
            f'window.__rswBakeLighting = createLightingPool(bindings.compiledModule, new URL("./{script.name}", import.meta.url).href);',
        )
        bindings += "\nexport { wasmModule as compiledModule };\n"
        integrity = "sha384-" + base64.b64encode(hashlib.sha384(bindings.encode()).digest()).decode()
        page = re.sub(r'(<link[^>]*href="[^"]*' + re.escape(script.name) + r'"[^>]*integrity=")[^"]+',
                      lambda match: match[1] + integrity, page)
    (runtime / "index.html").write_text(page)
    (runtime / script.name).write_text(bindings)
    # Trunk's HTML also references its favicon and web manifest.
    for pattern in ("rustudio-*.png", "apple-touch-icon.png", "manifest.webmanifest"):
        for asset in source.glob(pattern):
            shutil.copyfile(asset, output / asset.name)
            shutil.copyfile(asset, runtime / asset.name)
    shutil.copyfile(ROOT / "LICENSE", output / "GPL-3.0.txt")
    (output / "source.json").write_text(json.dumps(revisions, indent=2) + "\n")
    print(json.dumps(revisions, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trunk_output", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--wasm-opt", help="Path to Binaryen wasm-opt")
    parser.add_argument("--static", action="store_true", help="Store a regular .wasm file for plain HTTP hosting")
    args = parser.parse_args()
    package(args.trunk_output, args.destination, args.wasm_opt, args.static)
