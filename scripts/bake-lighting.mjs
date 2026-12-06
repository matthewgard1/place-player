#!/usr/bin/env node
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const usage = "node bake-lighting.mjs <static player directory> <place bundle directory> [--studio-dir <path>] [--sky <manifest.json>]";

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { "studio-dir": { type: "string" }, sky: { type: "string" }, help: { type: "boolean" } },
  });
  if (values.help) { console.log(usage); return; }
  const [player, bundle] = positionals;
  if (positionals.length !== 2 || (!values["studio-dir"] && !values.sky)) throw new Error(usage);
  const runtime = resolve(player, "runtime");
  const files = await readdir(runtime);
  const wasm = files.find(name => /^rustudio-player-[a-f0-9]+\.wasm$/.test(name));
  const script = files.find(name => /^rustudio-web-[a-f0-9]+\.js$/.test(name));
  if (!wasm || !script) throw new Error("Use an unpacked static player or WASM library build.");
  const bindings = await import(pathToFileURL(join(runtime, script)));
  if (typeof bindings.bake_lighting !== "function") throw new Error("This player build does not include the lighting baker.");
  const { lightingPath, lightingRequest, validLighting } = await import(pathToFileURL(join(runtime, "lighting-format.mjs")));
  let initialized = false;

  async function bake(kind, limit, orientation, paths, mobile) {
    const faces = await Promise.all(paths.map(path => readFile(path)));
    const request = lightingRequest(kind, limit, orientation, faces, mobile);
    const hash = createHash("sha256").update(request).digest("hex");
    const relative = lightingPath(hash);
    const target = join(bundle, relative);
    const existing = await readFile(target).catch(error => {
      if (error.code !== "ENOENT") throw error;
      return undefined;
    });
    if (!existing || !validLighting(existing, request)) {
      if (!initialized) {
        await bindings.default({ module_or_path: await readFile(join(runtime, wasm)) });
        initialized = true;
      }
      const baked = bindings.bake_lighting(request);
      if (!validLighting(baked, request)) throw new Error("Could not bake the six source textures.");
      await mkdir(dirname(target), { recursive: true });
      const temporary = await mkdtemp(join(dirname(target), ".bake-"));
      const staged = join(temporary, "lighting.bin");
      try {
        await writeFile(staged, baked);
        await rename(staged, target);
      } finally {
        await rm(temporary, { recursive: true, force: true });
      }
    }
    console.log(relative);
  }

  const zero = [0, 0, 0];
  const fromStudio = (prefix) => ["bk", "dn", "ft", "lf", "rt", "up"].map(face =>
    join(values["studio-dir"], "PlatformContent", "pc", "textures", "sky", `${prefix}512_${face}.tex`)
  );
  if (values["studio-dir"]) {
    for (const mobile of [false, true]) await bake(0, 128, zero, fromStudio("indoor"), mobile);
  }
  let paths, orientation;
  if (values.sky) {
    const { faces, orientation: angles = zero } = JSON.parse(await readFile(values.sky, "utf8"));
    if (!Array.isArray(faces) || faces.length !== 6 || !faces.every(path => typeof path === "string") ||
        !Array.isArray(angles) || angles.length !== 3 || !angles.every(Number.isFinite)) {
      throw new Error("The sky manifest needs six face paths (Bk, Dn, Ft, Lf, Rt, Up) and an optional three-angle orientation.");
    }
    paths = faces.map(path => resolve(dirname(values.sky), path));
    orientation = angles;
  } else {
    paths = fromStudio("sky");
    orientation = zero;
  }
  for (const mobile of [false, true]) await bake(1, mobile ? 256 : 512, orientation, paths, mobile);
}

main().catch(error => {
  const exnref = "--experimental-wasm-exnref";
  if (error instanceof WebAssembly.CompileError && error.message.includes(exnref) && !process.execArgv.includes(exnref)) {
    const retry = spawnSync(process.execPath, [...process.execArgv, exnref, ...process.argv.slice(1)], { stdio: "inherit" });
    process.exitCode = retry.status ?? 1;
    return;
  }
  console.error(error.message);
  process.exitCode = 1;
});
