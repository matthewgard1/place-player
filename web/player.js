import { createPlacePlayer } from "./player.mjs";

const byId = (id) => document.getElementById(id);
const query = new URLSearchParams(location.search);
const offline = query.get("offline") === "1";
const stage = byId("stage");
const input = byId("file");
const drop = byId("drop");
const loadingScreen = byId("loading-screen");
const cancel = byId("cancel");
const menu = byId("game-menu");
const fullscreen = byId("fullscreen");
const actions = byId("game-actions");
const assetWarnings = new Map();
const assetToggle = byId("asset-warnings");
const assetReport = byId("asset-report");
let requestVersion = 0;
const player = createPlacePlayer(stage, {
  assets: query.get("assets"),
  backend: query.get("backend"),
  offline,
  onStatus: (message) => setStatus(message, { pending: true }),
  onKeyDown: onEscape,
  onAssetWarning: addAssetWarning,
});

if (query.get("embed") === "1") document.body.classList.add("embed");
if (offline) {
  byId("url-options").hidden = true;
  byId("privacy").textContent = "Networking disabled. Open a local file.";
}
fullscreen.hidden = !document.fullscreenEnabled;

function updateFullscreen() {
  const active = Boolean(document.fullscreenElement);
  const label = active ? "Exit fullscreen" : "Enter fullscreen";
  fullscreen.toggleAttribute("data-active", active);
  fullscreen.setAttribute("aria-label", label);
  fullscreen.title = label;
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch (error) {
    console.warn("Could not change fullscreen mode.", error);
  } finally {
    if (document.body.classList.contains("playing")) player.focus();
  }
}

function setStatus(message, { pending = false, error = false } = {}) {
  const wasPending = !loadingScreen.hidden;
  document.body.classList.toggle("loading", pending);
  loadingScreen.hidden = !pending;
  byId("loading-status").textContent = pending ? message : "";
  byId("status").textContent = pending ? "" : message;
  byId("status-row").hidden = pending || !message;
  byId("status-row").toggleAttribute("data-error", error);
  if (pending && !wasPending) cancel.focus({ preventScroll: true });
}

function toggleMenu(open, restoreFocus = true) {
  actions.hidden = !open;
  menu.setAttribute("aria-expanded", String(open));
  if (open) {
    player.frame?.contentDocument?.exitPointerLock?.();
    byId("leave").focus();
  } else if (restoreFocus) {
    player.focus();
  }
}

function toggleAssetReport(open) {
  assetReport.hidden = !open;
  assetToggle.setAttribute("aria-expanded", String(open));
  if (open) player.frame?.contentDocument?.exitPointerLock?.();
}

function addAssetWarning({ id, path, message }) {
  const reference = path ? `./${path}` : `rbxassetid://${id}`;
  if (assetWarnings.has(reference)) return;
  assetWarnings.set(reference, message);
  const row = document.createElement("li");
  row.textContent = `${reference} · ${message}`;
  byId("asset-list").append(row);
  const count = assetWarnings.size;
  byId("asset-count").textContent = count;
  assetToggle.setAttribute("aria-label", `${count} missing asset${count === 1 ? "" : "s"}`);
  assetToggle.hidden = false;
}

function clearAssetWarnings() {
  toggleAssetReport(false);
  assetWarnings.clear();
  assetToggle.hidden = true;
  byId("asset-list").replaceChildren();
  byId("asset-feedback").textContent = "";
  byId("asset-copy-text").hidden = true;
}

function stop() {
  requestVersion += 1;
  player.close();
  clearAssetWarnings();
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
  const pending = !loadingScreen.hidden;
  if (event.key !== "Escape" || event.repeat || (!pending && !document.body.classList.contains("playing"))) return;
  if (!pending && document.fullscreenElement) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (pending) {
    leave();
  } else if (!assetReport.hidden) {
    toggleAssetReport(false);
    player.focus();
  } else {
    toggleMenu(actions.hidden);
  }
}

async function open(source) {
  stop();
  const version = requestVersion;
  try {
    await player.open(source);
    if (version !== requestVersion) return;
    document.body.classList.add("playing");
    byId("controls").hidden = false;
    setStatus("");
    player.focus();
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
  document.addEventListener(eventName, (event) => {
    if (!event.dataTransfer?.types.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    drop.classList.add("dragging");
  });
}
document.addEventListener("dragleave", (event) => {
  if (!event.relatedTarget) drop.classList.remove("dragging");
});
document.addEventListener("drop", (event) => {
  drop.classList.remove("dragging");
  const transfer = event.dataTransfer;
  if (!transfer?.files.length && !transfer?.types.includes("Files")) return;
  event.preventDefault();
  localFile(transfer.files[0]);
});
byId("url-form").addEventListener("submit", (event) => {
  event.preventDefault();
  void open(byId("url").value.trim());
});
cancel.addEventListener("click", leave);
byId("leave").addEventListener("click", leave);
menu.addEventListener("click", () => toggleMenu(actions.hidden));
fullscreen.addEventListener("click", toggleFullscreen);
document.addEventListener("fullscreenchange", updateFullscreen);
assetToggle.addEventListener("click", () => {
  toggleAssetReport(assetReport.hidden);
  if (assetReport.hidden) player.focus();
});
byId("copy-assets").addEventListener("click", async () => {
  const report = ["Place Player asset report",
    ...[...assetWarnings].map(([reference, reason]) => `${reference} — ${reason}`)].join("\n");
  try {
    await navigator.clipboard.writeText(report);
    byId("asset-feedback").textContent = "Copied";
  } catch {
    const field = byId("asset-copy-text");
    field.value = report;
    field.hidden = false;
    field.focus();
    field.select();
  }
});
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
