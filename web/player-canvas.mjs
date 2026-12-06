import init, { bake_lighting, mount_canvas } from "./runtime/__PLACE_PLAYER_BINDINGS__.js";
import { lightingPath, validLighting } from "./runtime/lighting-format.mjs";
import { openPlaceZip } from "./place-zip.mjs";

export const wasmUrl = new URL("./runtime/__PLACE_PLAYER_WASM__.wasm", import.meta.url);

const maxFileBytes = 100 * 1024 * 1024;
const placeExtension = /\.(rbxlx?|zip)$/i;
let active = false;

function asBytes(value, label) {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  throw new TypeError(`${label} requires an ArrayBuffer or a typed array.`);
}

function waitForFirstFrame(canvas, signal) {
  signal.throwIfAborted();
  const ready = "data-place-player-ready";
  return new Promise((resolve, reject) => {
    function cleanup() {
      clearTimeout(timer);
      observer.disconnect();
      signal.removeEventListener("abort", abort);
    }
    const abort = () => {
      cleanup();
      reject(signal.reason);
    };
    function check() {
      if (!canvas.hasAttribute(ready)) return;
      cleanup();
      resolve();
    }
    const observer = new MutationObserver(check);
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("The player took too long to draw its first frame."));
    }, 120_000);
    signal.addEventListener("abort", abort, { once: true });
    observer.observe(canvas, { attributes: true, attributeFilter: [ready] });
    check();
  });
}

/** Mount one player in this document. The host owns network access and supplies all bytes. */
export async function mountPlacePlayer(canvas, { wasmBytes, studioContent, backend = "webgl", onStatus, onAssetWarning } = {}) {
  if (!(canvas instanceof HTMLCanvasElement) || !canvas.isConnected) throw new TypeError("Connect a canvas before mounting the player.");
  if (active) throw new Error("Dispose the current canvas player before mounting another.");
  if (backend !== "webgl" && backend !== "webgpu") throw new TypeError("Choose webgl or webgpu.");
  const wasm = wasmBytes instanceof WebAssembly.Module ? wasmBytes : asBytes(wasmBytes, "wasmBytes");
  const studio = asBytes(studioContent, "studioContent");
  active = true;

  let engine;
  const previousBoot = Object.getOwnPropertyDescriptor(window, "__rswCanvasHost");
  try {
    onStatus?.("Starting the player…");
    window.__rswCanvasHost = true;
    try {
      await init({ module_or_path: wasm });
    } finally {
      if (previousBoot) Object.defineProperty(window, "__rswCanvasHost", previousBoot);
      else delete window.__rswCanvasHost;
    }
    engine = await mount_canvas(canvas, studio, backend === "webgl");
  } catch (cause) {
    active = false;
    throw new Error(`Could not mount the player: ${cause?.message ?? cause}`, { cause });
  }

  const contextMenu = (event) => event.preventDefault();
  canvas.addEventListener("contextmenu", contextMenu);
  let operation;
  let lighting = Object.create(null);
  const previousBake = Object.getOwnPropertyDescriptor(window, "__rswBakeLighting");
  window.__rswBakeLighting = async (input) => {
    const content = lighting;
    const digest = await crypto.subtle.digest("SHA-256", input);
    const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    const baked = content[lightingPath(hash)];
    return baked && validLighting(baked, input) ? baked : bake_lighting(input);
  };

  return {
    async open(source) {
      if (!engine) throw new Error("The player is closed.");
      operation?.abort();
      operation = new AbortController();
      const { signal } = operation;
      const name = source?.name;
      if (typeof name !== "string" || !placeExtension.test(name)) throw new Error("Choose an .rbxl, .rbxlx, or .zip file.");
      const file = source instanceof File ? source : new File([asBytes(source.bytes, "Place bytes")], name);
      if (!file.size || file.size > maxFileBytes) throw new Error("Choose a non-empty place or ZIP up to 100 MB.");
      onStatus?.(`Reading ${name}…`);
      let place = file;
      let assets = { contents: Object.create(null), ids: Object.create(null), paths: Object.create(null) };
      if (/\.zip$/i.test(name)) {
        const bundle = await openPlaceZip(file, signal);
        assets = await bundle.canvasAssets(onAssetWarning);
        place = bundle.place;
      }
      const bytes = new Uint8Array(await place.arrayBuffer());
      signal.throwIfAborted();
      const previous = lighting;
      lighting = Object.fromEntries(Object.entries(assets.contents)
        .filter(([path]) => /^lighting\/v1\/[a-f0-9]{64}\.bin$/.test(path)));
      try {
        engine.open_place(place.name, bytes, assets.contents, assets.ids, assets.paths);
      } catch (cause) {
        lighting = previous;
        throw new Error(cause?.message ?? String(cause), { cause });
      }
      await waitForFirstFrame(canvas, signal);
      onStatus?.("");
    },
    focus() {
      if (engine) canvas.focus({ preventScroll: true });
    },
    dispose() {
      if (!engine) return;
      operation?.abort();
      const closing = engine;
      engine = undefined;
      try {
        closing.dispose();
      } finally {
        if (previousBake) Object.defineProperty(window, "__rswBakeLighting", previousBake);
        else delete window.__rswBakeLighting;
        canvas.removeEventListener("contextmenu", contextMenu);
        lighting = Object.create(null);
        active = false;
      }
    },
  };
}
