# Browser player

Drop a `.rbxl`, `.rbxlx`, or `.zip` anywhere on the launcher, use the native picker, or open a URL. The launcher loads before WebAssembly. The selected file stays in your browser. The centered loading screen shows progress. Press Escape or choose Cancel to return to the picker. Once the game is running, Escape or the top-right menu opens the option to leave and release the renderer and simulation.

With the standard Roblox camera, hold the right mouse button and drag to orbit, and scroll to zoom. Left-click works on in-game buttons and prompts that accept clicks. Places can define their own camera and controls.

In a URL, use `?embed=1&src=...` for a preloaded place. With `parentOrigin` set to the embedding site’s origin, that window can send place bytes as an ArrayBuffer. Omit `src` to let the user select a file. [Live iframe and file examples](https://place-player.ga1.workers.dev/embed.html)

The hosted player looks up public Roblox asset IDs and downloads the available assets from Roblox’s CDN. The warning button lists IDs that could not load. Copy the report to identify assets to supply.

## Bundle a place with its assets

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

If you already track your game assets in a CSV, the capture CLI download includes `bundle-place-assets.py`. It verifies the local files, reports unassigned IDs, and packs a ZIP. [Local asset bundle guide](offline-asset-bundles.md)

For a separate asset host, pass the `assets` URL to a JSON mapping such as `{"12345":"./mesh.bin"}`. Its URLs resolve from the manifest. A remote place or asset host must permit browser reads through CORS. The player stores Studio archives in browser Cache Storage and checks for a new Studio version after seven days. On repeat opens, it prepares the same assets from disk. If the version check fails, it can reuse a complete cached set. Clearing site data also clears the player cache.

Add `?offline=1` to the player page to disable in-game networking, remote places, and external asset manifests. The browser still loads the player itself from its host. Open a place once with networking enabled to fill the built-in assets cache, then drop a local place or ZIP in the network-off player. Include any game-specific assets in the ZIP.

## Pre-bake lighting for a place ZIP

Unzip the WASM library to `place-player-wasm/`. It includes `bake-lighting.mjs`. The source checkout has the same script at `scripts/bake-lighting.mjs`. Use Node.js 22 or newer and keep the place file at the root of its bundle directory. Point `--studio-dir` to your installed Studio content. [WASM library download](https://github.com/matthewgard1/place-player/releases/latest)

```sh
node ./place-player-wasm/bake-lighting.mjs ./place-player-wasm ./place-bundle \
  --studio-dir /Applications/RobloxStudio.app/Contents/Resources
(cd place-bundle && zip -r ../place.zip .)
```

The script writes the indoor and default sky lighting under `lighting/v1/`. For a custom sky, add `--sky sky.json` with `{"faces":["bk.png","dn.png","ft.png","lf.png","rt.png","up.png"],"orientation":[0,0,0]}`. Face paths are relative to that manifest. A custom-sky-only bake can omit `--studio-dir`.

Keep `lighting/v1/` in the ZIP. The player reuses the result when the source textures, orientation, and browser texture size match. The hosted player and iframe wrapper bake missing or stale entries in browser workers. Sky and indoor jobs can run together on a browser with at least four logical cores. The direct canvas module computes a missing bake on its own thread.

To check reuse on the hosted player, open the ZIP and inspect the runtime frame’s Performance marks in browser DevTools. `place-player-lighting-bundle-indoor` and `place-player-lighting-bundle-sky` show that the player found both bakes. The `worker` marks show that it computed them during play.

The browser’s built-in content cache, the portable lighting files, and the native Vulkan shader pipeline cache are separate. The browser player has no portable shader cache to put in a place ZIP.
