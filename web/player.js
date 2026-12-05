import { createPlacePlayer } from "./player.mjs";

const byId = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const stage = byId("stage");
const input = byId("file");
const drop = byId("drop");
const menu = byId("game-menu");
const actions = byId("game-actions");
let requestVersion = 0;
const player = createPlacePlayer(stage, {
  assets: query.get("assets"),
  backend: query.get("backend"),
  onStatus: (message) => setStatus(message, { pending: true }),
  onKeyDown: onEscape,
});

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
    player.frame?.contentDocument?.exitPointerLock?.();
    byId("leave").focus();
  } else if (restoreFocus) {
    player.frame?.contentDocument?.getElementById("rustudio_canvas")?.focus();
  }
}

function stop() {
  requestVersion += 1;
  player.close();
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

async function open(source) {
  stop();
  const version = requestVersion;
  try {
    const canvas = await player.open(source);
    if (version !== requestVersion) return;
    document.body.classList.add("playing");
    byId("controls").hidden = false;
    canvas.focus();
    setStatus("");
  } catch (error) {
    if (version !== requestVersion) return;
    stop();
    setStatus(error.message, { error: true });
  }
}

function localFile(file) {
  if (file) void open(file);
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
  void open(byId("url").value.trim());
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
if (source) void open(source);
