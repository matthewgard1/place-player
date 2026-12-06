# Capture runner

Use Python 3.10+, Rustudio 0.10 and FFmpeg. On new workers, prefetch engine content once with `rustudio --install-studio-content` or point `RUSTUDIO_STUDIO_DIR` to your own Studio content directory. Keep game-specific assets in a persistent `RUSTUDIO_CACHE_DIR` when you have them.

```sh
python3 capture/place-capture.py web/sample.rbxlx \
  --job examples/capture.json --output build/first-capture
```

The headless runner uses an offscreen Vulkan renderer on Linux. It produces PNG stills, H.264 MP4 clips with optional AAC game audio, and AAC audio-only M4A takes. Key holds and viewport clicks are timed from Play start. Edit stills use an explicit camera, native 70° field of view and world up. Play supports spawn, explicit cameras and named landmarks. The engine can emit a silent audio track if the place plays no sound or a sound asset is unavailable.

## Run in Docker

Load the Linux AMD64 image from [GitHub Releases](https://github.com/matthewgard1/place-player/releases/latest) with `docker load --input place-player-<version>-linux-amd64-image.tar.gz`. Use the loaded tag `place-player-capture:<version>` for the commands below. The first line builds an image from a source checkout and names it `place-capture`.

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

If the 0.10 content installer repeatedly reports HTTP 429 for legacy textures, prepare the same volume with the `place-player-capture:v0.1.1` image from GitHub Releases or reuse an existing Studio content volume. The 0.9.1 installer uses individual asset lookups and writes the same content format. CI uses that installer for content setup and runs the captures with 0.10.

On native Vulkan adapters that expose the pipeline cache feature, Rustudio can save compiled GPU pipelines between runs. Keep a writable `RUSTUDIO_CACHE_DIR` on the same worker and reuse it across jobs. The driver checks compatibility when it loads the cache.

Add `--no-network` to a capture command to block new network sockets for Rustudio, FFmpeg, and their descendants. The flag requires Linux and `libseccomp.so.2`, which the capture image includes. Prepare the Studio content and game asset cache before running the job. The receipt records `"network": "disabled"` when the restriction is active.

For an offline custom asset check, run `python3 examples/offline-assets/fixture.py build/offline-assets` from the source checkout. This generates a player ZIP and a Rustudio cache with the same custom decal. Capture `examples/offline-assets/place.rbxlx` using its `capture.json`. Set `RUSTUDIO_CACHE_DIR` to the generated `build/offline-assets/cache` directory for the first render, and to an empty directory for the control. The checker should appear only in the first PNG. CI checks both renders with Docker networking disabled. The browser player can open the generated ZIP directly.

For the browser and hosted Felicity Rustudio captures, the CLI download also includes `scripts/bundle-place-assets.py` and its guide at `docs/offline-asset-bundles.md`. The helper packs an unchanged place and checksum-verified local asset files into a ZIP.

## Felicity job handoff

Pass the exact place bytes and the declarative `shots` array. Optionally pass the selected `fileId`, `versionId`, `operationId` and `inputSha256`. The runner validates the input checksum when supplied. The receipt preserves the IDs and reports per-shot status, MIME, bytes, output SHA-256, input SHA-256, camera, dimensions, engine binary checksum and timings. Reuse `savedShot` in a second job with the new exact place file. Match the viewport in both jobs. A saved spawn or landmark camera locks the viewpoint on a retake.

Felicity’s Roblox Preview Action can route a capture to Studio or Rustudio. Its separate Cloudflare adapter invokes this CLI on the pinned place and returns the media and receipts through the existing Project Files flow. This version accepts JSON shot specs plus timed key and click inputs. Studio’s natural-language fields, follow cameras, state-event triggers and prompt or tool actions still require the existing renderer. The container is a CLI worker image.
