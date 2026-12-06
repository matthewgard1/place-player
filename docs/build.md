# Build and host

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

The browser build pins Rustudio as a submodule. The amd64 capture image checks the digest of the upstream v0.10.0 binary archive.

## Updating Rustudio

Use a separate checkout of the [engine fork](https://github.com/matthewgard1/rustudio) for engine changes. Fetch `main` from the [upstream repository](https://github.com/rustudio-org/rustudio) and preview the merge against the fork's `main` with `git merge-tree --write-tree origin/main upstream/main` (Git 2.38 or later). Resolve overlap in the fork and keep general engine fixes in small commits that can be sent upstream. The site, library wrapper and asset bundler live here in Place Player.

Build the player against the proposed engine revision. Check the first playable camera, keyboard and mouse, a material that loads online, and the same place offline with that material supplied in its ZIP. Run a fixed-camera native still and a short clip with the same input before changing the capture image. Use the same place hash, camera and output size for the comparisons. Check material grain, brightness and shadows in the decoded frames. Once the checks pass, push the fork revision and update the submodule pin here.

Update the native capture image's upstream tag and archive checksum in `capture/Dockerfile` separately. Felicity's Roblox Preview worker builds and pins its own patched native image in M‑1. Updating this submodule or releasing the website leaves those native versions at their existing pins.

## Publishing releases

GitHub Actions packages a release when a version tag such as `v1.0.0` is pushed. Run **Package and release** from the Actions tab to generate build artifacts without creating a release.
