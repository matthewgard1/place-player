const wasmPath = /^\/runtime\/[a-z0-9_-]+\.wasm$/i;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!wasmPath.test(url.pathname)) return env.ASSETS.fetch(request);

    const encodings = request.cf?.clientAcceptEncoding || request.headers.get("Accept-Encoding") || "";
    const accepts = new Set(encodings.split(",").flatMap((entry) => {
      const [name, ...params] = entry.trim().toLowerCase().split(";");
      return params.some((p) => /^\s*q=0(?:\.0*)?$/.test(p)) ? [] : [name];
    }));
    const encoding = accepts.has("br") ? "br" : accepts.has("gzip") ? "gzip" : null;
    if (!encoding) return new Response("This engine requires Brotli or gzip support.", { status: 406 });
    url.pathname += encoding === "br" ? ".br" : ".gz";
    const asset = await env.ASSETS.fetch(new Request(url, { method: request.method }));
    if (!asset.ok) return asset;
    return new Response(asset.body, {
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
