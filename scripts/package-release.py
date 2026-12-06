#!/usr/bin/env python3
"""Create a static website ZIP, a WASM library, a capture CLI archive and full browser source."""
import argparse
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]


def extract_git(repo, destination):
    destination.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryFile() as source:
        subprocess.run(["git", "-C", repo, "archive", "HEAD"], stdout=source, check=True)
        source.seek(0)
        subprocess.run(["tar", "-xf", "-", "-C", destination], stdin=source, check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version")
    parser.add_argument("website", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    version = args.version
    if not re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?", version):
        parser.error("Use a version such as v1.0.0 or v1.0.0-rc.1.")
    website = args.website.resolve()
    if len(list((website / "runtime").glob("*.wasm"))) != 1:
        parser.error("Build the website with --static to include its .wasm file.")
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    basename = f"place-player-{version}"
    source_url = f"https://github.com/matthewgard1/place-player/releases/download/{version}/{basename}-source.tar.gz"
    with tempfile.TemporaryDirectory() as temporary:
        staging = Path(temporary)
        static = staging / "site"
        shutil.copytree(website, static)
        revisions_file = static / "source.json"
        revisions = json.loads(revisions_file.read_text())
        revisions["releaseSource"] = source_url
        revisions_file.write_text(json.dumps(revisions, indent=2) + "\n")
        license_page = static / "license.html"
        page = license_page.read_text().replace(
            '<p><a href="./GPL-3.0.txt">',
            f'<p><a href="{source_url}">Download release source</a></p>\n    <p><a href="./GPL-3.0.txt">',
        )
        license_page.write_text(page)
        shutil.make_archive(str(output / (basename + "-web")), "zip", static)

        library = staging / "library"
        shutil.copytree(static / "runtime", library / "runtime")
        for name in ("player.mjs", "player-canvas.mjs", "place-zip.mjs", "GPL-3.0.txt", "source.json"):
            shutil.copyfile(static / name, library / name)
        shutil.copyfile(ROOT / "scripts/bake-lighting.mjs", library / "bake-lighting.mjs")
        shutil.copyfile(ROOT / "EMBEDDING.md", library / "README.md")
        shutil.make_archive(str(output / (basename + "-wasm")), "zip", library)

        cli = staging / (basename + "-cli")
        for name in (
            "capture/place-capture.py", "capture/play-camera.luau", "capture/prime-shader-cache.sh",
            "docs/offline-asset-bundles.md", "examples/capture.json", "scripts/bundle-place-assets.py",
            "web/sample.rbxlx", "LICENSE",
        ):
            target = cli / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / name, target)
        shutil.copyfile(ROOT / "capture/README.md", cli / "README.md")
        shutil.make_archive(str(output / cli.name), "gztar", staging, cli.name)

        source = staging / (basename + "-source")
        extract_git(ROOT, source)
        extract_git(ROOT / "engine/rustudio", source / "engine/rustudio")
        (source / "source-revisions.json").write_text(json.dumps({
            key: revisions[key] for key in ("project", "engine")
        }, indent=2) + "\n")
        shutil.make_archive(str(output / source.name), "gztar", staging, source.name)


if __name__ == "__main__":
    main()
