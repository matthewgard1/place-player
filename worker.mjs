const wasmPath = /^\/runtime\/[a-z0-9_-]+\.wasm$/i;

const publicAssetPath = /^\/runtime\/public-assets\/([1-9]\d{0,19})$/;

async function publicAsset(id) {
  try {
    const metadata = await fetch("https://assetdelivery.roblox.com/v2/assetId/" + id, {
      redirect: "manual",
      headers: { Accept: "application/json" }
    });
    if (!metadata.ok) {
      const status = [401, 403].includes(metadata.status) ? 403 : metadata.status === 404 ? 404 : 502;
      return Response.json({}, { status });
    }
    const asset = (await metadata.json()).locations?.[0]?.location;
    if (typeof asset !== "string") return Response.json({}, { status: 404 });
    const url = new URL(asset);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !/^(?:[a-z0-9-]+\.)+rbxcdn\.com$/.test(url.hostname)) {
      return Response.json({}, { status: 502 });
    }
    return Response.json({ location: url.href }, {
      headers: { "Cache-Control": "public, max-age=60" }
    });
  } catch {
    return Response.json({}, { status: 502 });
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const asset = publicAssetPath.exec(url.pathname);
    if (asset) {
      if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
      return publicAsset(asset[1]);
    }
    if (!wasmPath.test(url.pathname)) return env.ASSETS.fetch(request);

    const encodings = request.cf?.clientAcceptEncoding || request.headers.get("Accept-Encoding") || "";
    const accepts = new Set(encodings.split(",").flatMap((entry) => {
      const [name, ...params] = entry.trim().toLowerCase().split(";");
      return params.some((p) => /^\s*q=0(?:\.0*)?$/.test(p)) ? [] : [name];
    }));
    const encoding = accepts.has("br") ? "br" : accepts.has("gzip") ? "gzip" : null;
    if (!encoding) return new Response("This engine requires Brotli or gzip support.", { status: 406 });
    url.pathname += encoding === "br" ? ".br" : ".gz";
    const wasm = await env.ASSETS.fetch(new Request(url, { method: request.method }));
    if (!wasm.ok) return wasm;
    return new Response(wasm.body, {
      encodeBody: "manual",
      headers: {
        "Content-Type": "application/wasm",
        "Content-Encoding": encoding,
        "Cache-Control": "public, max-age=31536000, immutable",
        "Vary": "Accept-Encoding"
      }
    });
  }
};
