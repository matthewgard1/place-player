# Place Player

Play local Roblox place files in a browser, or take repeatable PNG and video captures from a terminal. The browser runs Rustudio’s local game simulation. Roblox-hosted multiplayer, private assets, and full engine parity depend on functionality outside this project.

## Browser player

[Open the development site](https://place-player.ga1.workers.dev/) · [Try the iframe examples](https://place-player.ga1.workers.dev/embed.html)

Drop a `.rbxl` or `.rbxlx` onto the card, use the native picker, or open a URL. The launcher loads before WebAssembly. The selected file stays in your browser. Press Escape or the top-right menu to leave the running game. Leaving releases its renderer and simulation.

See the **Embed** page for a working iframe, URL and file bytes examples. In a URL, use `?embed=1&src=...` for a preloaded place. With `parentOrigin` set to the embedding site’s origin, that window can send an ArrayBuffer with the message shown on the page. Omit `src` to let the user select a file.

Use `assets` to supply a JSON mapping such as `{"12345":"./mesh.bin","67890":"./sound.ogg"}`. Mapped URLs resolve from the manifest. A remote place or asset host must permit browser reads through CORS. A ZIP can be extracted to a static directory and its contents listed in the manifest. Studio’s built-in assets are fetched directly from Roblox’s CDN when available.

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

### Felicity job handoff

Pass the exact place bytes and the declarative `shots` array. Optionally pass the selected `fileId`, `versionId`, `operationId` and `inputSha256`. The runner validates the input checksum when supplied. The receipt preserves the IDs and reports per-shot status, MIME, bytes, output SHA-256, input SHA-256, camera, dimensions, engine binary checksum and timings. Reuse `savedShot` in a second job with the new exact place file. Match the viewport in both jobs. A saved spawn or landmark camera locks the viewpoint on a retake.

Felicity’s submission and durable queue can stay in Roblox Preview. A worker adapter can run this command on the materialized file, then upload the returned files and receipts. This version accepts JSON shot specs plus timed key and click inputs. Studio’s natural-language fields, follow cameras, state-event triggers and prompt or tool actions still require the existing renderer. The container is a CLI worker image.

## Build and host

```sh
git clone --recurse-submodules https://github.com/matthewgard1/place-player.git
cd place-player
rustup target add wasm32-unknown-unknown
WASI_SDK_PATH=/path/to/wasi-sdk-34 ./scripts/build-web.sh
npx wrangler dev
npx wrangler deploy
```

Install Trunk, Binaryen 134 and Brotli for the build. The packaging script handles the player-only output, updates the WASM integrity hash, and serves Brotli or gzip through the Worker. The Worker uploads only files under `dist`. The deploy contains the open-source engine and an original sample place. The license page links the exact source revisions.

The launcher, embed examples, capture interface and deployments live here. Rustudio stays pinned as a submodule of a public fork. Keep engine changes small in the fork so they can be proposed upstream. The browser uses the fork revision. The amd64 CLI container pins the upstream v0.9.1 binary and checks its release archive digest.

Licensed GPL-3.0-only. See [LICENSE](LICENSE) and the engine’s upstream license and credits.
