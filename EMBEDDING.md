# Embed Place Player from JavaScript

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
      const canvas = await player.open(file);
      canvas.focus();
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
- `frame` is the current iframe, if mounted. Optional `onKeyDown` receives keyboard events inside it.
- Pass `assets` as a URL to a JSON mapping of Roblox asset IDs to URLs. Cross-origin places and assets must allow browser reads with CORS. The static library uses this manifest for external IDs. You can pass `onAssetWarning({ id, path, message })` to display unresolved asset warnings in your own UI. `path` is present for unreadable bundled files.
- Serve `.wasm` as `application/wasm`. Use HTTPS or localhost for graphics support. For a player hosted on another origin, use the website's iframe integration.

The library is GPL-3.0-only. See `GPL-3.0.txt` and `source.json` in the archive.
