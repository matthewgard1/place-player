const byId = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const stage = byId("stage");
const input = byId("file");
const drop = byId("drop");
const menu = byId("game-menu");
const actions = byId("game-actions");
const maxFileBytes = 100 * 1024 * 1024;
const placeExtension = /\.rbxlx?$/i;
let active = null;
let frame;

if (query.get("embed") === "1") document.body.classList.add("embed");

function setStatus(message, { pending = false, error = false } = {}) {
  byId("status").textContent = message;
  byId("status-row").hidden = !message;
  byId("status-row").toggleAttribute("data-error", error);
  byId("cancel").hidden = !pending;
}

function toggleMenu(open, restoreFocus = true) {
  actions.hidden = !open;
  menu.setAttribute("aria-expanded", String(open));
  if (open) {
    frame?.contentDocument.exitPointerLock?.();
    byId("leave").focus();
  } else if (restoreFocus) {
    frame?.contentDocument.getElementById("rustudio_canvas")?.focus();
  }
}

function stop() {
  active?.abort();
  active = null;
  frame?.remove();
  frame = null;
  document.body.classList.remove("playing");
  byId("controls").hidden = true;
  toggleMenu(false, false);
  setStatus("");
}

function leave() {
  stop();
  // Reopening the shared URL still loads its specified place. Refreshing after
  // leaving stays in the launcher.
  const url = new URL(location.href);
  url.searchParams.delete("src");
  history.replaceState(null, "", url);
  input.focus();
}

function onEscape(event) {
  if (event.key !== "Escape" || event.repeat || !document.body.classList.contains("playing")) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  toggleMenu(actions.hidden);
}

function play(file, signal) {
  return new Promise((resolve, reject) => {
    const engine = new URL("/runtime/", location.origin);
    engine.searchParams.set("play", "1");
    engine.searchParams.set("coreui", "0");
    for (const key of ["assets", "backend"]) {
      const value = query.get(key);
      if (value) engine.searchParams.set(key, key === "assets" ? httpUrl(value).href : value);
    }
    const gameFrame = document.createElement("iframe");
    frame = gameFrame;
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    gameFrame.title = "Rustudio game";
    gameFrame.allow = "autoplay; fullscreen";
    gameFrame.src = engine.href;

    gameFrame.addEventListener("load", () => {
      const doc = gameFrame.contentDocument;
      const win = gameFrame.contentWindow;
      const canvas = doc?.getElementById("rustudio_canvas");
      const picker = doc?.getElementById("rsw_player_picker");
      const errorMessage = doc?.getElementById("rsw_player_message");
      if (!canvas || !picker || !errorMessage) {
        signal.removeEventListener("abort", abort);
        reject(new Error("The player could not start. Try refreshing the page."));
        return;
      }
      win.addEventListener("keydown", onEscape, { capture: true });
      let submitted = false;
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
        if (!submitted && !loading) {
          submitted = true;
          setStatus(`Opening ${file.name}…`, { pending: true });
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
    stage.replaceChildren(gameFrame);
  });
}

async function open(getFile, message) {
  stop();
  const operation = new AbortController();
  active = operation;
  const { signal } = operation;
  setStatus(message, { pending: true });
  try {
    const file = await getFile(signal);
    if (signal.aborted) return;
    if (!placeExtension.test(file.name)) throw new Error("Choose a Roblox place file (.rbxl or .rbxlx).");
    if (!file.size || file.size > maxFileBytes) throw new Error("Choose a non-empty place file up to 100 MB.");
    setStatus(`Starting player for ${file.name}…`, { pending: true });
    const canvas = await play(file, signal);
    if (signal.aborted) return;
    document.body.classList.add("playing");
    byId("controls").hidden = false;
    canvas.focus();
    setStatus("");
  } catch (error) {
    if (signal.aborted) return;
    stop();
    setStatus(error.message, { error: true });
  }
}

function localFile(file) {
  if (file) open(() => file, `Selected ${file.name}…`);
}

function httpUrl(value) {
  const url = new URL(value, location.href);
  if (!["https:", "http:"].includes(url.protocol)) throw new Error("Enter an HTTP or HTTPS URL.");
  return url;
}

function openUrl(source) {
  open(async (signal) => {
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
    return new File([await response.blob()], placeExtension.test(tail) ? tail : "place.rbxl");
  }, "Fetching place…");
}

input.addEventListener("change", () => {
  localFile(input.files[0]);
  input.value = "";
});

for (const eventName of ["dragenter", "dragover"]) {
  drop.addEventListener(eventName, (event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    drop.classList.add("dragging");
  });
}
drop.addEventListener("dragleave", (event) => {
  if (!event.relatedTarget || !drop.contains(event.relatedTarget)) drop.classList.remove("dragging");
});
drop.addEventListener("drop", (event) => {
  event.preventDefault();
  drop.classList.remove("dragging");
  localFile(event.dataTransfer.files[0]);
});
byId("url-form").addEventListener("submit", (event) => {
  event.preventDefault();
  openUrl(byId("url").value.trim());
});
byId("cancel").addEventListener("click", leave);
byId("leave").addEventListener("click", leave);
menu.addEventListener("click", () => toggleMenu(actions.hidden));
window.addEventListener("keydown", onEscape, { capture: true });

// Byte transfers are opt-in and accepted only from the embedding window.
const parentOrigin = query.get("parentOrigin");
if (parentOrigin && window.parent !== window) {
  window.addEventListener("message", (event) => {
    if (event.source !== window.parent || event.origin !== parentOrigin) return;
    const { type, bytes, name } = event.data || {};
    if (type === "place-player:open" && bytes instanceof ArrayBuffer && typeof name === "string") {
      localFile(new File([bytes], name));
    }
  });
}

const source = query.get("src");
if (source) openUrl(source);
