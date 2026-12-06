// Reuse cached Studio content and overlap downloads with WASM initialization.
(() => {
  const bootPack = window.__rswBootPack;
  if (new URLSearchParams(location.search).get("play") !== "1" || !bootPack) return;

  const versionUrl = "https://clientsettingscdn.roblox.com/v2/client-version/WindowsStudio64";
  const cacheName = "rustudio-studio-cdn-v1";
  const offline = window.__rswOffline;
  const versionKey = new URL("./__studio-version-v1", location.href).href;
  const versionLifetime = 7 * 24 * 60 * 60 * 1000;
  const retryDelay = 60 * 60 * 1000;
  const studioCdn = "https://setup.rbxcdn.com";
  // These are the boot archives from rustudio-core/src/studio_cdn_web.rs.
  // Start the largest three first so they don't serialize behind smaller files.
  const archives = [
    "content-fonts.zip", "content-textures3.zip", "content-sky.zip", "extracontent-scripts.zip", "content-terrain.zip",
    "studiocontent-models.zip", "content-avatar.zip", "content-sounds.zip",
  ];
  const fetchOriginal = window.fetch.bind(window);
  const pending = new Map();
  const cancel = new AbortController();
  const packResponse = window.__rswBootPackResponse;
  let cache;

  window.addEventListener("pagehide", () => cancel.abort(), { once: true });

  async function download(url, priority = "low", signal = cancel.signal) {
    const response = await fetchOriginal(url, { credentials: "omit", redirect: "error", priority, signal });
    return response.status === 200 ? response : null;
  }

  function archiveUrl(version, name) {
    return `${studioCdn}/${version}-${name}`;
  }

  function isVersion(value) {
    return typeof value === "string" && /^version-[a-z0-9]+$/i.test(value);
  }

  async function selectVersion() {
    if (await bootPack || !window.caches || cancel.signal.aborted) return null;
    cache = await caches.open(cacheName);
    const saved = await cache.match(versionKey).then(response => response?.json()).catch(() => null);
    const urls = new Set((await cache.keys()).map(request => request.url));
    const complete = (version) => isVersion(version) &&
      archives.every(name => urls.has(archiveUrl(version, name))) &&
      urls.has(`${studioCdn}/__extracted/${version}/ReflectionMetadata.xml`);
    const now = Date.now();
    const remember = (version, nextCheck) => {
      void cache.put(versionKey, Response.json({ version, nextCheck })).catch(() => {});
    };
    const fallback = [saved?.version, ...[...urls].reverse().map(url =>
      /^https:\/\/setup\.rbxcdn\.com\/(version-[a-z0-9]+)-content-fonts\.zip$/i.exec(url)?.[1]
    )].find(complete);

    if (offline) return fallback ? { version: fallback, cached: true } : null;
    if (fallback && !isVersion(saved?.version)) {
      // Adopt the complete set created by older Place Player builds.
      remember(fallback, now + versionLifetime);
      return { version: fallback, cached: true };
    }
    if (isVersion(saved?.version) && saved.nextCheck > now) {
      const version = fallback ?? saved.version;
      return { version, cached: complete(version) };
    }

    const signal = AbortSignal.any([cancel.signal, AbortSignal.timeout(4000)]);
    try {
      const response = await download(versionUrl, "auto", signal);
      const version = (await response?.json())?.clientVersionUpload;
      if (isVersion(version)) {
        const cached = complete(version);
        // Keep the previous complete set available until the new one has downloaded.
        if (cached || !fallback) remember(version, now + versionLifetime);
        return { version, cached };
      }
    } catch {
      // An offline browser can still use a complete older version.
    }
    if (!fallback) return null;
    remember(fallback, now + retryDelay);
    return { version: fallback, cached: true };
  }

  const versionChoice = selectVersion().catch(() => null);
  if (offline) window.__rswOfflineStudio = versionChoice.then(Boolean);

  window.fetch = async (input, init) => {
    // The engine retries the optional local pack after the HTML probe.
    if (input === "./studio-boot.pack.gz" && init === undefined && packResponse) {
      const response = await packResponse.catch(() => null);
      if (response?.status === 404) return new Response(null, { status: 404 });
    }
    // Join only Rustudio's plain CDN GETs. Range requests, other services and
    // requests with custom options still use their own network request.
    if (init === undefined && input instanceof Request && input.method === "GET" &&
        input.credentials === "same-origin" && input.cache === "default" &&
        input.mode === "cors" && input.redirect === "follow" && !input.integrity &&
        !input.signal.aborted && input.headers.keys().next().done) {
      if (input.url === versionUrl) {
        const selected = await versionChoice;
        if (selected) {
          const subtitle = document.querySelector("#loading_overlay .subtitle");
          if (subtitle?.textContent === "Downloading Roblox Studio assets from CDN…") {
            subtitle.textContent = selected.cached ? "Preparing cached built-in assets…" : "Downloading built-in assets…";
          }
          return Response.json({ clientVersionUpload: selected.version });
        }
        if (offline) return new Response(null, { status: 503 });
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
    const selected = await versionChoice;
    if (!selected || selected.cached || navigator.connection?.saveData || cancel.signal.aborted) return;

    // Stream into Rustudio's cache without holding ZIP contents in JS memory.
    // Three lanes keep download concurrency bounded.
    const lanes = Array.from({ length: 3 }, () => Promise.resolve());
    for (const [index, name] of archives.entries()) {
      const url = archiveUrl(selected.version, name);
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
