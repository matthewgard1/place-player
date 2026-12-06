# Embed Place Player from JavaScript

## Mount on a canvas

Import `player-canvas.mjs` from the WASM library ZIP. Keep its sibling `runtime/` directory and `place-zip.mjs` alongside it. This entry point runs in the document that owns the canvas, including an existing sandboxed Felicity Face. Give the connected canvas an explicit CSS width and height.

```js
import { mountPlacePlayer } from "./place-player/player-canvas.mjs";

const player = await mountPlacePlayer(canvas, {
  wasmBytes,      // ArrayBuffer, Uint8Array or WebAssembly.Module from the host
  studioContent,  // Bytes of studio-boot.pack.gz from the host
  backend: "webgl",
  onStatus: (message) => { status.textContent = message; },
});
await player.open({ name: "scene.zip", bytes: placeBytes });
player.focus();
// Call on unmount or when closing the player.
player.dispose();
```

The module also exports `wasmUrl` for hosts that can request the versioned binary. The direct player accepts the bytes of a `.rbxl`, `.rbxlx`, or bundled ZIP. It also accepts a browser `File`. `open()` resolves when the first playable frame is ready and can replace a place on the mounted canvas. Dispose releases the viewport, input handlers, and game, and the same document can mount a new player. Mount one player at a time per document.

For Felicity, serve the published JavaScript modules through the approved Face library path. Keep the current Face sandbox and feed it the pinned engine, Studio boot pack, and exact Project File bytes through a host-owned transport. The Face does not need network fetches, nested frames, workers, browser storage, or pointer lock. Use drag camera controls. ZIPs can supply game assets and pre-baked lighting. On a bake miss, the direct player computes lighting on its thread.

The release contains the player code and WASM. Prepare the Studio boot pack from content available to your host. From the pinned Rustudio engine source, run:

```sh
python3 scripts/build-web-bundle.py --player-only --studio-dir /path/to/studio --out-dir /path/to/host-assets
```

## Mount the iframe wrapper

Unzip the WASM library into a directory served from the same origin as your page. Keep `player.mjs` beside `runtime/`. The library includes the player runtime and its JavaScript bindings. Your page supplies the controls and the size of the viewport.

```html
<div id="place" style="height: min(65vh, 600px)"></div>
<input id="file" type="file" accept=".rbxl,.rbxlx,.zip">
<button id="close">Close game</button>
<p id="status" role="status"></p>
<script type="module">
  import { createPlacePlayer } from "./place-player/player.mjs";

  const status = document.querySelector("#status");
  const player = createPlacePlayer(document.querySelector("#place"), {
    onStatus: (message) => { status.textContent = message; },
  });

  document.querySelector("#file").addEventListener("change", async (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    try {
      await player.open(file);
      player.focus();
      status.textContent = "";
    } catch (error) {
      if (error.name !== "AbortError") status.textContent = error.message;
    }
  });

  document.querySelector("#close").addEventListener("click", () => {
    player.close();
    status.textContent = "";
  });
</script>
```

- `open(fileOrUrl)` accepts a browser `File`, a `URL`, or a URL string. It resolves with the canvas when the place starts. For raw bytes, pass `new File([bytes], "scene.rbxl")` or name it `"scene.zip"` for a place and asset bundle. The ZIP needs exactly one root `.rbxl` or `.rbxlx`, with assets in relative paths. For numeric asset IDs, use filenames such as `assets/12345.png` or map the ID in a root `assets.json` such as `{"12345":"assets/brick.png"}`.
- `close()` unloads the running game and cancels any pending open. You can reuse the player for another place.
- `focus()` hands keyboard input back to the running game. Call it after opening a place or after closing your own menus.
- `frame` is the current iframe, if mounted. Optional `onKeyDown` receives keyboard events inside it.
- Pass `assets` as a URL to a JSON mapping of Roblox asset IDs to URLs. Cross-origin places and assets must allow browser reads with CORS. The static library uses this manifest for external IDs. You can pass `onAssetWarning({ id, path, message })` to display unresolved asset warnings in your own UI. `path` is present for unreadable bundled files.
- Set `offline: true` in `createPlacePlayer` or add `offline=1` to the hosted iframe URL to disable game network requests. Open a place with networking enabled once on the same origin to populate the built-in assets cache. Then supply a `File` or send place bytes to the iframe. Put game assets in the ZIP. The browser still loads the player files from their host.
- Serve `.wasm` as `application/wasm`. Use HTTPS or localhost for graphics support. For a player hosted on another origin, use the website's iframe integration.

For a custom fullscreen button, call `requestFullscreen()` on the player element from its click handler and `document.exitFullscreen()` to return. Use `:fullscreen` to resize your viewport if it has a fixed height. Call `player.focus()` after the transition. For the hosted iframe, add `allow="fullscreen"` to enable its built-in button.

The library includes `bake-lighting.mjs`. Run `node bake-lighting.mjs --help` to generate lighting files that can travel with a place ZIP. The library uses the bundled bake when its texture inputs, orientation, and browser texture size match.

The library is GPL-3.0-only. See `GPL-3.0.txt` and `source.json` in the archive.
