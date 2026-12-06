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

The browser build pins Rustudio as a submodule. The amd64 capture image checks the digest of the upstream v0.9.1 binary archive.

## Publishing releases

GitHub Actions packages a release when a version tag such as `v1.0.0` is pushed. Run **Package and release** from the Actions tab to generate build artifacts without creating a release.
