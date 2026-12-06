# Place Player

Drop a Roblox place into your browser for a quick playtest. Check a scene, try a control, or give a coding agent a screenshot or clip from the latest build. The capture runner can reuse a camera and replay a few inputs so you can compare the next build from the same spot.

Rustudio runs and renders the game. Place Player adds the browser launcher, embedding tools, and capture runner. The browser build uses our Rustudio fork. [Rustudio upstream](https://github.com/rustudio-org/rustudio) · [Browser engine fork](https://github.com/matthewgard1/rustudio)

Lighting, materials, and some gameplay can differ from Roblox Studio. Play sessions are local. For assets the browser can’t fetch, bring them along in the place ZIP.

## Ways to use it

| What you want to do | What to use |
| --- | --- |
| Play a build right now | [Open the hosted player](https://place-player.ga1.workers.dev/) and drop in an `.rbxl`, `.rbxlx`, or ZIP. |
| Host your own copy of the site | `place-player-<version>-web.zip` has the complete static site. Unzip it into your web root or a subdirectory. Serve it over HTTPS or localhost and serve `.wasm` as `application/wasm`. |
| Add a player to your app | `place-player-<version>-wasm.zip` includes the JavaScript and WASM, a direct canvas API, and an iframe wrapper. [Embedding guide](EMBEDDING.md) · [Live iframe examples](https://place-player.ga1.workers.dev/embed.html) |
| Capture from a terminal | `place-player-<version>-cli.tar.gz` includes the Python CLI, camera helper, sample place, and shot plan. Use it for screenshots, clips, or game audio with Rustudio v0.9.1, Python 3.10+, and FFmpeg. |
| Run capture jobs in CI or an agent loop | `place-player-<version>-linux-amd64-image.tar.gz` is the ready-to-load Docker image. Give it a place and a JSON shot plan to get back media and a receipt. |

The release includes downloads, `SHA256SUMS`, and the matching application and browser engine source archive. [GitHub Releases](https://github.com/matthewgard1/place-player/releases/latest)

The capture image uses upstream Rustudio v0.9.1. [Rustudio v0.9.1 source](https://github.com/rustudio-org/rustudio/tree/5bc50651cd6df369417ddfc5c9c660c038bd808f)

Load the image with `docker load --input place-player-<version>-linux-amd64-image.tar.gz` and use `place-player-capture:<version>` in the capture commands below. If you have access to the registry package, you can also pull `ghcr.io/matthewgard1/place-player-capture:<version>`.

## Browser player

Drop a `.rbxl`, `.rbxlx`, or `.zip` anywhere on the launcher, use the native picker, or open a URL. The launcher loads before WebAssembly. The selected file stays in your browser. The centered loading screen shows progress. Press Escape or choose Cancel to return to the picker. Once the game is running, Escape or the top-right menu opens the option to leave and release the renderer and simulation.

With the standard Roblox camera, hold the right mouse button and drag to orbit, and scroll to zoom. Left-click works on in-game buttons and prompts that accept clicks. Places can define their own camera and controls.

See the **Embed** page for a working iframe, URL and file bytes examples. In a URL, use `?embed=1&src=...` for a preloaded place. With `parentOrigin` set to the embedding site’s origin, that window can send an ArrayBuffer with the message shown on the page. Omit `src` to let the user select a file.

The hosted player looks up public Roblox asset IDs and downloads the available assets from Roblox’s CDN. The warning button lists IDs that could not load. Copy the report to identify assets to supply.

### Bundle a place with its assets

Put exactly one `.rbxl` or `.rbxlx` at the root of the ZIP. Put the assets anywhere inside it. The player reads them as they are needed.

```text
scene.rbxl
assets/12345.png
assets/footsteps.ogg
assets.json
```

- `assets/12345.png` automatically satisfies `rbxassetid://12345`.
- If a numeric ID has multiple matching files or the file has a descriptive name, add an optional root `assets.json` such as `{"67890":"assets/footsteps.ogg"}`. Its paths are relative to the ZIP root.
- A place can reference a bundled file directly with `rbxasset://assets/footsteps.ogg` or `./assets/footsteps.ogg` in supported content properties. Bundled filenames are case-sensitive.
- Use a standard unencrypted ZIP, up to 100 MB compressed and 250 MB expanded, with up to 100 MB per file.

For a separate asset host, pass the `assets` URL to a JSON mapping such as `{"12345":"./mesh.bin"}`. Its URLs resolve from the manifest. A remote place or asset host must permit browser reads through CORS. The player stores Studio archives in browser Cache Storage and checks for a new Studio version after seven days. On repeat opens, it prepares the same assets from disk. If the version check fails, it can reuse a complete cached set. Clearing site data also clears the player cache.

Add `?offline=1` to the player page to disable in-game networking, remote places, and external asset manifests. The browser still loads the player itself from its host. Open a place once with networking enabled to fill the built-in assets cache, then drop a local place or ZIP in the network-off player. Include any game-specific assets in the ZIP.

### Pre-bake lighting for a place ZIP

Use Node.js 22 or newer and an unpacked static or WASM player build. Pass your place's bundle directory, with the place file already at its root, and the directory holding your installed Studio content.

```sh
node scripts/bake-lighting.mjs build/static ./place-bundle \
  --studio-dir /Applications/RobloxStudio.app/Contents/Resources
(cd place-bundle && zip -r ../place.zip .)
```

The script writes the indoor and default sky lighting under `lighting/v1/`. For a custom sky, add `--sky sky.json` with `{"faces":["bk.png","dn.png","ft.png","lf.png","rt.png","up.png"],"orientation":[0,0,0]}`. Face paths are relative to that manifest. A custom-sky-only bake can omit `--studio-dir`.

The player matches the bake to the six source textures, orientation, and browser texture size. A changed sky or Studio asset version is baked in a browser worker. Both the sky and indoor jobs can run at the same time on a browser with at least four logical cores.

## Capture runner

Use Python 3.10+, Rustudio 0.9.1 and FFmpeg. On new workers, prefetch engine content once with `rustudio --install-studio-content` or point `RUSTUDIO_STUDIO_DIR` to your own Studio content directory. Keep game-specific assets in a persistent `RUSTUDIO_CACHE_DIR` when you have them.

```sh
python3 capture/place-capture.py web/sample.rbxlx \
  --job examples/capture.json --output build/first-capture
```

The headless runner uses an offscreen Vulkan renderer on Linux. It produces PNG stills, H.264 MP4 clips with optional AAC game audio, and AAC audio-only M4A takes. Key holds and viewport clicks are timed from Play start. Edit stills use an explicit camera, native 70° field of view and world up. Play supports spawn, explicit cameras and named landmarks. The engine can emit a silent audio track if the place plays no sound or a sound asset is unavailable.

```sh
docker build --platform linux/amd64 -f capture/Dockerfile -t place-capture .
docker volume create place-capture-content
docker run --rm --platform linux/amd64 \
  -v place-capture-content:/home/capture/.local/share/rustudio \
  --entrypoint /opt/rustudio/rustudio place-capture --install-studio-content
mkdir -p build/container-capture
docker run --rm --platform linux/amd64 \
  -v place-capture-content:/home/capture/.local/share/rustudio \
  -v "$PWD:/work:ro" -v "$PWD/build/container-capture:/output" \
  place-capture web/sample.rbxlx --job examples/capture.json --output /output
```

The container user is UID 1000. Ensure the mounted output directory is writable by that user. The image contains the Rustudio release and software renderer. The named volume keeps Studio content local to the worker.

Add `--no-network` to a capture command to block new network sockets for Rustudio, FFmpeg, and their descendants. The flag requires Linux and `libseccomp.so.2`, which the capture image includes. Prepare the Studio content and game asset cache before running the job. The receipt records `"network": "disabled"` when the restriction is active.

For an offline custom asset check, run `python3 examples/offline-assets/fixture.py build/offline-assets` from the source checkout. This generates a player ZIP and a Rustudio cache with the same custom decal. Capture `examples/offline-assets/place.rbxlx` using its `capture.json`. Set `RUSTUDIO_CACHE_DIR` to the generated `build/offline-assets/cache` directory for the first render, and to an empty directory for the control. The checker should appear only in the first PNG. CI checks both renders with Docker networking disabled. The browser player can open the generated ZIP directly.

### Felicity job handoff

Pass the exact place bytes and the declarative `shots` array. Optionally pass the selected `fileId`, `versionId`, `operationId` and `inputSha256`. The runner validates the input checksum when supplied. The receipt preserves the IDs and reports per-shot status, MIME, bytes, output SHA-256, input SHA-256, camera, dimensions, engine binary checksum and timings. Reuse `savedShot` in a second job with the new exact place file. Match the viewport in both jobs. A saved spawn or landmark camera locks the viewpoint on a retake.

Felicity’s Roblox Preview Action can route a capture to Studio or Rustudio. Its separate Cloudflare adapter invokes this CLI on the pinned place and returns the media and receipts through the existing Project Files flow. This version accepts JSON shot specs plus timed key and click inputs. Studio’s natural-language fields, follow cameras, state-event triggers and prompt or tool actions still require the existing renderer. The container is a CLI worker image.

## Build and host

For a local static bundle, use `./scripts/build-web.sh build/static --static` with the toolchain configured below, then serve that directory with a regular static server. The uncompressed WASM exceeds Cloudflare’s per-file static asset limit. For Workers hosting, use the default compressed build and the included Worker.

```sh
git clone --recurse-submodules https://github.com/matthewgard1/place-player.git
cd place-player
rustup target add wasm32-unknown-unknown
WASI_SDK_PATH=/path/to/wasi-sdk-34 ./scripts/build-web.sh
npx wrangler dev
npx wrangler deploy
```

Install Trunk, Binaryen 134 and Brotli for the build. The packaging script handles the player-only output, updates the WASM integrity hash, and serves Brotli or gzip through the Worker. The Worker uploads only files under `dist`. The deploy contains the open-source engine and an original sample place. The license page links the exact source revisions.

The browser build pins Rustudio as a submodule. The amd64 capture image checks the digest of the upstream v0.9.1 binary archive.

## Publishing releases

GitHub Actions packages a release when a version tag such as `v1.0.0` is pushed. Run **Package and release** from the Actions tab to generate build artifacts without creating a release.

Licensed GPL-3.0-only. See [LICENSE](LICENSE) and the engine’s upstream license and credits.
