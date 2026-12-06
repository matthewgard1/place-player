# Place Player

Drop a Roblox place into your browser for a quick playtest. Capture a scene, check a control, or run the same shot after your coding agent changes the build.

**[Open the player](https://place-player.ga1.workers.dev/)** · **[Download a release](https://github.com/matthewgard1/place-player/releases/latest)**

<p>
  <img src="docs/images/launcher.webp" width="49%" alt="Place Player’s browser launcher with a Roblox file drop zone">
  <img src="docs/images/capture.webp" width="49%" alt="An offline capture showing a custom magenta and teal checkerboard decal">
</p>

## Pick your setup

- **Hosted player.** Drop in an `.rbxl`, `.rbxlx`, or ZIP with a place and its assets. [Browser guide](docs/browser.md)
- **Static site ZIP.** Host the whole player on your own web server.
- **WASM library.** Embed a player with a direct canvas API or an iframe. [Embedding guide](EMBEDDING.md)
- **CLI.** Script a camera and inputs to capture screenshots, clips, or game audio. [Capture guide](capture/README.md)
- **Linux AMD64 Docker image.** Run the same capture jobs in CI or an agent loop.

**Speed up repeat opens.** The browser caches built-in content. Run `bake-lighting.mjs` from the WASM download to pack precomputed lighting into a place ZIP. For Linux captures, use `prime-shader-cache.sh` to prepare Mesa's cache. [Precompute guide](docs/precompute.md)

Play sessions run locally. Lighting, materials, and some gameplay can differ from Roblox Studio.

Built on Rustudio and licensed GPL-3.0-only. [Rustudio upstream](https://github.com/rustudio-org/rustudio) · [Browser engine fork](https://github.com/matthewgard1/rustudio) · [Build from source](docs/build.md) · [License](LICENSE)
