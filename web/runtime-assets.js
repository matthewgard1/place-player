/* Anonymous public asset delivery for the packaged player. */
(() => {
  const relay = document.currentScript.dataset.relay === "true";
  const offline = window.__rswOffline;
  const locations = new Map();
  const warned = new Set();
  const encoder = new TextEncoder();
  const numeric = /^[1-9]\d{0,19}$/;

  function warn(id, message) {
    if (warned.has(id)) return;
    warned.add(id);
    window.dispatchEvent(new CustomEvent("place-player:asset-warning", { detail: { id, message } }));
  }

  function cdnUrl(value) {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !/^(?:[a-z0-9-]+\.)+rbxcdn\.com$/.test(url.hostname)) return null;
    return url;
  }

  function result(status, bytes = new Uint8Array(), contentType = "") {
    return { status, bytes, contentType, csrf: "", setCookie: "", challenge: "", headers: {} };
  }

  function lookup(id) {
    const cached = locations.get(id);
    if (cached?.until > Date.now()) return cached.asset;
    const asset = (async () => {
      if (!relay) return { status: 404, message: "Add this asset to the JSON manifest." };
      try {
        const response = await fetch("./public-assets/" + id);
        if (!response.ok) {
          const message = response.status === 404 ? "Roblox did not provide a public download."
            : response.status === 403 ? "Roblox denied public access."
            : `Asset lookup failed (HTTP ${response.status}).`;
          return { status: response.status, message };
        }
        const url = cdnUrl((await response.json()).location);
        if (url) return { status: 200, url };
        return { status: 404, message: "Roblox did not provide a public download." };
      } catch {
        return { status: 503, message: "Could not reach the public asset service." };
      }
    })();
    locations.set(id, { asset, until: Date.now() + 60_000 });
    return asset;
  }

  async function download(url) {
    try {
      const response = await fetch(url, { credentials: "omit", redirect: "error" });
      return result(response.status, new Uint8Array(await response.arrayBuffer()),
        response.headers.get("content-type") || "");
    } catch {
      return result(503);
    }
  }

  window.__rswRbxFetch = async (method, value, cookie, csrf) => {
    // Place Player makes anonymous reads. The editor's authenticated API
    // transport is outside this bundle.
    if (method !== "GET" || cookie || csrf) return result(403);
    const url = new URL(value);
    const cdn = cdnUrl(value);
    if (cdn) return offline ? result(503) : download(cdn);
    if (url.origin !== "https://assetdelivery.roblox.com") return result(404);
    const version2 = /^\/v2\/assetId\/([1-9]\d{0,19})$/.exec(url.pathname);
    const id = version2?.[1] ||
      (url.pathname === "/v1/asset/" || url.pathname === "/v1/asset" ? url.searchParams.get("id") : null);
    if (!id || !numeric.test(id)) return result(404);
    if (offline) {
      warn(id, "Networking is disabled. Include this asset in the place ZIP.");
      return result(503);
    }
    const asset = await lookup(id);
    if (!asset.url) {
      if (!version2) warn(id, asset.message);
      return result(asset.status);
    }
    if (version2) {
      return result(200, encoder.encode(JSON.stringify({ locations: [{ location: asset.url.href }] })), "application/json");
    }
    const response = await download(asset.url);
    if (response.status !== 200 || !response.bytes.length) {
      warn(id, `Roblox CDN download failed (HTTP ${response.status}).`);
    }
    return response;
  };

  // Some engine paths can fetch an asset successfully but fail to decode it.
  const original = console.warn;
  console.warn = (...values) => {
    for (const value of values) {
      if (typeof value !== "string") continue;
      const match = /Failed to load animation with sanitized ID rbxassetid:\/\/([1-9]\d{0,19})(?!\d)/.exec(value);
      if (match) {
        warn(match[1], "The engine could not load this animation.");
      }
    }
    original.apply(console, values);
  };
})();
