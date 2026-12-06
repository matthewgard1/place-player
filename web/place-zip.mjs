const MiB = 1024 * 1024;
const maxEntryBytes = 100 * MiB;
const maxExpandedBytes = 250 * MiB;
const maxFiles = 10_000;
const decoder = new TextDecoder("utf-8", { fatal: true });
const assetId = /^[1-9]\d{0,19}$/;
const maxId = (1n << 64n) - 1n;
const firstLocalId = maxId - BigInt(maxFiles);
const placeName = /\.rbxlx?$/i;

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let bit = 0; bit < 8; bit++) n = (n >>> 1) ^ ((n & 1) ? 0xedb88320 : 0);
  return n;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index++) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[index]) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function view(blob) {
  return new DataView(await blob.arrayBuffer());
}

function endRecord(tail) {
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === 0x06054b50 &&
        i + 22 + tail.getUint16(i + 20, true) === tail.byteLength) return i;
  }
  throw new Error("The ZIP directory could not be read.");
}

function validatePath(path) {
  if (path.includes("\\") || /[\x00-\x1f:]/.test(path) ||
      path.split("/").some(part => !part || part === "." || part === "..")) {
    throw new Error("The ZIP contains an invalid relative path.");
  }
}

async function listFiles(file, signal) {
  const tailBytes = Math.min(file.size, 22 + 65535);
  const tail = await view(file.slice(file.size - tailBytes));
  const end = endRecord(tail);
  const count = tail.getUint16(end + 10, true);
  const size = tail.getUint32(end + 12, true);
  const start = tail.getUint32(end + 16, true);
  if (tail.getUint32(end + 4, true) || tail.getUint16(end + 8, true) !== count ||
      count > maxFiles || size > 8 * MiB || start + size > file.size - tailBytes + end) {
    throw new Error("Choose a standard ZIP with at most 10,000 files.");
  }

  const directory = await view(file.slice(start, start + size));
  signal.throwIfAborted();
  const files = new Map();
  let expanded = 0;
  let offset = 0;
  for (let index = 0; index < count; index++) {
    if (offset + 46 > size || directory.getUint32(offset, true) !== 0x02014b50) {
      throw new Error("The ZIP directory is incomplete.");
    }
    const nameLength = directory.getUint16(offset + 28, true);
    const next = offset + 46 + nameLength + directory.getUint16(offset + 30, true) + directory.getUint16(offset + 32, true);
    if (next > size) throw new Error("The ZIP directory is incomplete.");
    const path = decoder.decode(new Uint8Array(directory.buffer, offset + 46, nameLength));
    if (!path.startsWith("__MACOSX/") && !path.endsWith("/") && !path.endsWith("/.DS_Store") && path !== ".DS_Store") {
      validatePath(path);
      const flags = directory.getUint16(offset + 8, true);
      const method = directory.getUint16(offset + 10, true);
      const checksum = directory.getUint32(offset + 16, true);
      const compressed = directory.getUint32(offset + 20, true);
      const bytes = directory.getUint32(offset + 24, true);
      const header = directory.getUint32(offset + 42, true);
      expanded += bytes;
      if (flags & 1 || (method !== 0 && method !== 8)) {
        throw new Error("Use an unencrypted ZIP with standard Deflate compression.");
      }
      if (bytes > maxEntryBytes || expanded > maxExpandedBytes) {
        throw new Error("The ZIP expands beyond 100 MB per file or 250 MB total.");
      }
      if (files.has(path) || header + 30 + compressed > start || directory.getUint16(offset + 34, true)) {
        throw new Error("The ZIP contains a repeated name or an invalid file entry.");
      }
      files.set(path, { header, method, checksum, compressed, bytes });
    }
    offset = next;
  }
  return { files, dataEnd: start };
}

async function inflate(blob, expected, signal) {
  let stream;
  try {
    stream = new DecompressionStream("deflate-raw");
  } catch {
    throw new Error("This browser cannot decompress ZIP files. Try a newer browser.");
  }
  const reader = blob.stream().pipeThrough(stream).getReader();
  const stop = () => reader.cancel().catch(() => {});
  signal.addEventListener("abort", stop, { once: true });
  const output = new Uint8Array(expected);
  let used = 0;
  try {
    signal.throwIfAborted();
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      if (used + value.length > expected) throw new Error("A ZIP entry expanded beyond its listed size.");
      output.set(value, used);
      used += value.length;
    }
    if (used !== expected) throw new Error("A ZIP entry is incomplete.");
    return output;
  } finally {
    signal.removeEventListener("abort", stop);
    await stop();
    reader.releaseLock();
  }
}

function bundledId(value) {
  if (!assetId.test(value)) return false;
  return BigInt(value) < firstLocalId;
}

export async function openPlaceZip(file, signal) {
  const { files, dataEnd } = await listFiles(file, signal);
  const places = [...files.keys()].filter(path => !path.includes("/") && !path.startsWith("._") && placeName.test(path));
  if (places.length !== 1) {
    throw new Error("Put exactly one .rbxl or .rbxlx file at the root of the ZIP.");
  }
  const place = places[0];

  async function read(path) {
    signal.throwIfAborted();
    const entry = files.get(path);
    if (!entry) throw new Error(`The ZIP is missing ${path}.`);
    const local = await view(file.slice(entry.header, entry.header + 30));
    if (local.getUint32(0, true) !== 0x04034b50 ||
        local.getUint16(8, true) !== entry.method || (local.getUint16(6, true) & 1)) {
      throw new Error(`Could not read ${path} from the ZIP.`);
    }
    const start = entry.header + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    if (start + entry.compressed > dataEnd ||
        (entry.method === 0 && entry.compressed !== entry.bytes)) {
      throw new Error(`Could not read ${path} from the ZIP.`);
    }
    const blob = file.slice(start, start + entry.compressed);
    const bytes = entry.method === 0 ? new Uint8Array(await blob.arrayBuffer()) : await inflate(blob, entry.bytes, signal);
    if (crc32(bytes) !== entry.checksum) throw new Error(`The ZIP entry ${path} did not pass its checksum.`);
    return bytes;
  }

  const assets = new Map();
  const paths = new Map();
  const duplicates = new Set();
  for (const path of files.keys()) {
    if (path === place || path === "assets.json") continue;
    const virtualId = String(maxId - BigInt(paths.size));
    paths.set(path, virtualId);
    assets.set(virtualId, path);
    const numeric = /^([1-9]\d{0,19})(?:\.[^.]+)?$/.exec(path.split("/").at(-1))?.[1];
    if (numeric && bundledId(numeric)) {
      if (assets.has(numeric)) duplicates.add(numeric);
      else assets.set(numeric, path);
    }
  }
  for (const id of duplicates) assets.delete(id);
  if (files.has("assets.json")) {
    if (files.get("assets.json").bytes > MiB) throw new Error("The ZIP's assets.json is too large.");
    let manifest;
    try {
      manifest = JSON.parse(decoder.decode(await read("assets.json")));
    } catch {
      signal.throwIfAborted();
      throw new Error("The ZIP's assets.json could not be read.");
    }
    if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
      throw new Error("The ZIP's assets.json must map numeric Roblox IDs to relative file paths.");
    }
    for (const [id, target] of Object.entries(manifest)) {
      const path = typeof target === "string" ? target.replace(/^\.\//, "") : "";
      if (!bundledId(id) || !paths.has(path)) {
        throw new Error(`Asset ${id} in assets.json must name a file inside this ZIP.`);
      }
      assets.set(id, path);
    }
  }
  function install(window, onAssetWarning) {
    if ([...paths.keys()].some(path => /^lighting\/v1\/[a-f0-9]{64}\.bin$/.test(path))) {
      window.__rswReadLightingBake = (path) => files.has(path) ? read(path) : null;
    }
    const bundleUrl = new URL("./__place-zip__/", window.location.href);
    const bundled = Object.fromEntries([...assets].map(([id]) => [id, new URL(id, bundleUrl).href]));
    window.__rswPlaceAssetPaths = JSON.stringify(Object.fromEntries(paths));
    window.__rswPlaceAssets = window.Promise.resolve(window.__rswPlaceAssets).then(
      (external) => Object.assign(Object.create(null), external, bundled)
    );
    const fetch = window.fetch.bind(window);
    const pending = new Map();
    window.fetch = (input, init) => {
      const address = typeof input === "string" ? input : input?.url ?? input?.href;
      const target = address && URL.canParse(address, window.location.href) ? new URL(address, window.location.href) : null;
      if (target?.origin === bundleUrl.origin && target.pathname.startsWith(bundleUrl.pathname)) {
        const id = target.pathname.slice(bundleUrl.pathname.length);
        const path = assets.get(id);
        if (path) {
          if (!pending.has(path)) {
            pending.set(path, read(path).finally(() => pending.delete(path)));
          }
          return window.Promise.resolve(pending.get(path)).then(
            (bytes) => new window.Response(bytes),
            () => {
              if (!signal.aborted) onAssetWarning?.({ id, path, message: "Could not read this asset from the ZIP." });
              return new window.Response(null, { status: 422 });
            }
          );
        }
      }
      return fetch(input, init);
    };
  }

  async function canvasAssets(onAssetWarning) {
    const contents = Object.create(null);
    for (const [path, id] of paths) {
      signal.throwIfAborted();
      try {
        contents[path] = await read(path);
      } catch (error) {
        if (signal.aborted) throw error;
        onAssetWarning?.({ id, path, message: "Could not read this asset from the ZIP." });
      }
    }
    return { contents, ids: Object.fromEntries(assets), paths: Object.fromEntries(paths) };
  }
  return { place: new File([await read(place)], place), install, canvasAssets };
}
