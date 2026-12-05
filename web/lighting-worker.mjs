let bindings;

self.onmessage = async ({ data }) => {
  try {
    if (!bindings) {
      bindings = await import(data.script);
      await bindings.default({ module_or_path: data.module });
    }
    const result = bindings.bake_lighting(new Uint8Array(data.request));
    if (!result.length) throw new Error("Invalid lighting inputs");
    self.postMessage({ result: result.buffer }, [result.buffer]);
  } catch (error) {
    self.postMessage({ error: String(error.message || error) });
  }
};
