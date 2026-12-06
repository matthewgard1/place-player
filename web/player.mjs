const maxFileBytes = 100 * 1024 * 1024;
const placeExtension = /\.(rbxlx?|zip)$/i;
const loadingPhases = {
  "Loading Roblox Studio assets…": "Preparing built-in assets…",
  "Downloading Roblox Studio assets from CDN…": "Preparing built-in assets…",
  "Preparing cached built-in assets…": "Preparing cached built-in assets…",
  "Downloading built-in assets…": "Downloading built-in assets…",
  "Initializing WebGPU / WebGL2…": "Preparing graphics…",
};

function httpUrl(value) {
  const url = new URL(value, location.href);
  if (!["https:", "http:"].includes(url.protocol)) throw new Error("Enter an HTTP or HTTPS URL.");
  return url;
}

async function fetchPlace(source, signal) {
  const url = httpUrl(source);
  let response;
  try {
    response = await fetch(url, { signal, credentials: "omit" });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error("Could not read that URL. Its host must allow browser access (CORS).");
  }
  if (!response.ok) throw new Error(`The place URL returned HTTP ${response.status}.`);
  if (Number(response.headers.get("Content-Length")) > maxFileBytes) throw new Error("This place exceeds 100 MB.");
  const tail = decodeURIComponent(url.pathname.split("/").pop());
  const fallback = response.headers.get("Content-Type")?.includes("application/zip") ? "place.zip" : "place.rbxl";
  return new File([await response.blob()], placeExtension.test(tail) ? tail : fallback);
}

/**
 * Mount a player in a container with a height. Keep this module and runtime/
 * together on the embedding page's origin.
 */
export function createPlacePlayer(container, { assets, backend, offline = false, onStatus, onKeyDown, onAssetWarning } = {}) {
  let active;
  let frame;

  function focus() {
    const canvas = frame?.contentDocument?.getElementById("rustudio_canvas");
    if (!canvas) return;
    canvas.focus({ preventScroll: true });
  }

  function close() {
    active?.abort();
    active = undefined;
    frame?.remove();
    frame = undefined;
  }

  function play(file, signal, bundle) {
    return new Promise((resolve, reject) => {
      const engine = new URL("./runtime/", import.meta.url);
      engine.searchParams.set("play", "1");
      engine.searchParams.set("coreui", "0");
      if (offline) engine.searchParams.set("offline", "1");
      else if (assets) engine.searchParams.set("assets", httpUrl(assets).href);
      if (backend) engine.searchParams.set("backend", backend);
      const gameFrame = document.createElement("iframe");
      frame = gameFrame;
      const abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      gameFrame.title = "Rustudio game";
      gameFrame.style.cssText = "width:100%;height:100%;display:block;border:0";
      gameFrame.allow = "autoplay; fullscreen";
      gameFrame.src = engine.href;

      gameFrame.addEventListener("load", async () => {
        const doc = gameFrame.contentDocument;
        const win = gameFrame.contentWindow;
        if (offline && !await win?.__rswOfflineStudio) {
          signal.removeEventListener("abort", abort);
          reject(new Error("Built-in assets aren’t cached. Open a place once with networking enabled, then retry."));
          return;
        }
        if (signal.aborted) return;
        const canvas = doc?.getElementById("rustudio_canvas");
        const picker = doc?.getElementById("rsw_player_picker");
        const errorMessage = doc?.getElementById("rsw_player_message");
        if (!canvas || !picker || !errorMessage) {
          signal.removeEventListener("abort", abort);
          reject(new Error("The player could not start. Try refreshing the page."));
          return;
        }
        if (onKeyDown) win.addEventListener("keydown", onKeyDown, { capture: true });
        if (onAssetWarning) {
          win.addEventListener("place-player:asset-warning", (event) => onAssetWarning(event.detail));
        }
        let submitted = false;
        let phase;
        const observer = new MutationObserver(update);
        const timer = setTimeout(() => {
          cleanup();
          reject(new Error("The player took too long to start. Try again or check your connection."));
        }, 120_000);
        function cleanup() {
          clearTimeout(timer);
          observer.disconnect();
          signal.removeEventListener("abort", cleanup);
          signal.removeEventListener("abort", abort);
        }
        function update() {
          if (signal.aborted) return;
          const loading = doc.getElementById("loading_overlay");
          if (loading?.querySelector(".error-box")) {
            cleanup();
            reject(new Error("The graphics engine could not start. Check that WebGPU or WebGL2 is available."));
            return;
          }
          const message = loadingPhases[loading?.querySelector(".subtitle")?.textContent.trim()];
          if (message && message !== phase) {
            phase = message;
            onStatus?.(message);
          }
          if (!submitted && !loading) {
            submitted = true;
            try {
              bundle?.install(win, onAssetWarning);
            } catch (error) {
              cleanup();
              reject(error);
              return;
            }
            onStatus?.(`Opening ${file.name}…`);
            const transfer = new win.DataTransfer();
            transfer.items.add(file);
            canvas.dispatchEvent(new win.DragEvent("drop", { dataTransfer: transfer, cancelable: true }));
          }
          if (submitted && (picker.hidden || errorMessage.textContent)) {
            cleanup();
            if (picker.hidden) resolve(canvas);
            else reject(new Error(errorMessage.textContent));
          }
        }
        signal.addEventListener("abort", cleanup, { once: true });
        observer.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"], characterData: true });
        update();
      }, { once: true, signal });
      container.append(gameFrame);
    });
  }

  async function open(source) {
    close();
    const operation = new AbortController();
    active = operation;
    const { signal } = operation;
    try {
      const fromUrl = typeof source === "string" || source instanceof URL;
      if (offline && fromUrl) throw new Error("Networking is disabled. Drop a local place or ZIP file to play.");
      onStatus?.(fromUrl ? "Fetching place…" : "Reading place…");
      let file = fromUrl ? await fetchPlace(source, signal) : source;
      signal.throwIfAborted();
      if (!(file instanceof File) || !placeExtension.test(file.name)) {
        throw new Error("Choose a .rbxl, .rbxlx, or .zip containing a Roblox place.");
      }
      if (!file.size || file.size > maxFileBytes) throw new Error("Choose a non-empty place or ZIP up to 100 MB.");
      let bundle;
      if (/\.zip$/i.test(file.name)) {
        onStatus?.(`Reading ${file.name}…`);
        const { openPlaceZip } = await import("./place-zip.mjs");
        bundle = await openPlaceZip(file, signal);
        file = bundle.place;
      }
      signal.throwIfAborted();
      onStatus?.(`Starting player for ${file.name}…`);
      return await play(file, signal, bundle);
    } catch (error) {
      if (active === operation) close();
      throw error;
    }
  }

  return {
    open,
    close,
    focus,
    get frame() { return frame; },
  };
}
