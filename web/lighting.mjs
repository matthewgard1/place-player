import { lightingPath, validLighting } from "./lighting-format.mjs";

export function createLightingPool(module, script) {
  const limit = navigator.hardwareConcurrency >= 4 ? 2 : 1;
  const lanes = new Set();
  const queue = [];
  let closed = false;

  function pump() {
    while (queue.length && !closed) {
      let lane = [...lanes].find(entry => !entry.job);
      if (!lane) {
        if (lanes.size >= limit) return;
        try {
          lane = { worker: new Worker(new URL("./lighting-worker.mjs", import.meta.url), { type: "module" }) };
        } catch (error) {
          queue.shift().reject(error);
          continue;
        }
        lanes.add(lane);
        lane.worker.onmessage = ({ data }) => settle(lane, data.error ? new Error(data.error) : null, data.result);
        lane.worker.onerror = () => settle(lane, new Error("Lighting worker failed"));
        lane.worker.onmessageerror = () => settle(lane, new Error("Unreadable lighting worker result"));
      }
      const job = lane.job = queue.shift();
      job.timer = setTimeout(() => settle(lane, new Error("Lighting worker timed out")), 30_000);
      try {
        lane.worker.postMessage({ module, script, request: job.input.buffer }, [job.input.buffer]);
      } catch (error) {
        settle(lane, error);
      }
    }
  }

  function settle(lane, error, result) {
    const job = lane.job;
    lane.job = undefined;
    if (error) {
      lanes.delete(lane);
      lane.worker.terminate();
    }
    if (job) {
      clearTimeout(job.timer);
      if (error) job.reject(error);
      else job.resolve(result);
    }
    pump();
  }

  window.addEventListener("pagehide", () => {
    closed = true;
    const error = new Error("The player closed");
    for (const job of queue.splice(0)) job.reject(error);
    for (const lane of lanes) settle(lane, error);
  }, { once: true });

  return async (input) => {
    const kind = new DataView(input.buffer, input.byteOffset).getUint32(0, true);
    const readBake = window.__rswReadLightingBake;
    const mark = (source) => {
      if (kind >= 2) return;
      const name = `place-player-lighting-${source}-${kind === 0 ? "indoor" : "sky"}`;
      performance.clearMarks(name);
      performance.mark(name);
    };
    if (readBake && kind < 2) {
      try {
        const digest = await crypto.subtle.digest("SHA-256", input);
        const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
        const baked = await readBake(lightingPath(hex));
        if (baked && validLighting(baked, input)) {
          mark("bundle");
          return new Uint8Array(baked.buffer, baked.byteOffset, baked.byteLength);
        }
      } catch {
        // The same worker path handles missing, unreadable and older bakes.
      }
    }
    if (closed) throw new Error("The player closed");
    const result = await new Promise((resolve, reject) => {
      queue.push({ input, resolve, reject });
      pump();
    });
    mark("worker");
    return new Uint8Array(result);
  };
}
