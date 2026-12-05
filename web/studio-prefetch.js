// Overlap the player's first Studio content download with WASM initialization.
(() => {
  const bootPack = window.__rswBootPack;
  if (new URLSearchParams(location.search).get("play") !== "1" || !bootPack ||
      !window.caches || navigator.connection?.saveData) return;

  const versionUrl = "https://clientsettingscdn.roblox.com/v2/client-version/WindowsStudio64";
  const cacheName = "rustudio-studio-cdn-v1";
  // These are the boot archives from rustudio-core/src/studio_cdn_web.rs.
  // Start the largest three first so they don't serialize behind smaller files.
  const archives = [
    "content-fonts.zip", "content-textures3.zip", "content-sky.zip", "extracontent-scripts.zip", "content-terrain.zip",
    "studiocontent-models.zip", "content-avatar.zip", "content-sounds.zip",
  ];
  const fetchOriginal = window.fetch.bind(window);
  const pending = new Map();
  const cancel = new AbortController();
  let cache;
  let versionResponse;

  window.addEventListener("pagehide", () => cancel.abort(), { once: true });

  async function download(url, priority = "low", signal = cancel.signal) {
    const response = await fetchOriginal(url, { credentials: "omit", redirect: "error", priority, signal });
    return response.status === 200 ? response : null;
  }

  window.fetch = async (input, init) => {
    // Join only Rustudio's plain CDN GETs. Range requests, other services and
    // requests with custom options still use their own network request.
    if (init === undefined && input instanceof Request && input.method === "GET" &&
        input.credentials === "same-origin" && input.cache === "default" &&
        input.mode === "cors" && input.redirect === "follow" && !input.integrity &&
        !input.signal.aborted && input.headers.keys().next().done) {
      if (input.url === versionUrl && versionResponse) {
        const response = await versionResponse;
        if (response) return response.clone();
      }
      const archive = pending.get(input.url);
      if (archive) {
        await archive;
        const response = await cache.match(input.url).catch(() => null);
        if (response?.ok) return response;
      }
    }
    return fetchOriginal(input, init);
  };

  async function prefetch() {
    // Rustudio consumes this same promise. A host-provided boot pack takes
    // precedence, even if loading it costs more than a network round trip.
    if (await bootPack || cancel.signal.aborted) return;
    cache = await caches.open(cacheName);
    const versionSignal = AbortSignal.any([cancel.signal, AbortSignal.timeout(4000)]);
    versionResponse = download(versionUrl, "auto", versionSignal).catch(() => null);
    const response = await versionResponse;
    if (!response) return;
    const { clientVersionUpload: version } = await response.clone().json();
    if (typeof version !== "string" || !/^version-[a-z0-9]+$/i.test(version)) return;

    // Stream into Rustudio's cache without holding ZIP contents in JS memory.
    // Three lanes keep download concurrency bounded.
    const lanes = Array.from({ length: 3 }, () => Promise.resolve());
    for (const [index, name] of archives.entries()) {
      const url = `https://setup.rbxcdn.com/${version}-${name}`;
      const lane = index % lanes.length;
      const work = lanes[lane].then(async () => {
        const cached = await cache.match(url);
        if (cached?.ok || cancel.signal.aborted) return;
        const archive = await download(url);
        if (archive) await cache.put(url, archive);
      }).catch(() => {});
      lanes[lane] = work;
      pending.set(url, work);
    }
    await Promise.all(lanes);
    pending.clear();
  }

  void prefetch().catch(() => {});
})();
