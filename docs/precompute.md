# Precompute lighting and shaders

## Browser lighting

Bake the indoor and sky lighting when you build a place ZIP. The browser uses the matching bake for its desktop or mobile texture size. It computes lighting as usual when the bake is missing, damaged, or built for different source textures or sky orientation.

With Node.js 22 or newer, point the recipe at an unpacked static player or WASM library and a directory with a place file at its root. Use `bake-lighting.mjs` from the WASM download or `scripts/bake-lighting.mjs` from the source checkout.

```sh
node scripts/bake-lighting.mjs ./player ./place-bundle \
  --studio-dir /Applications/RobloxStudio.app/Contents/Resources
(cd place-bundle && zip -r ../place.zip .)
```

The script writes `lighting/v1/*.bin` and reuses valid files on subsequent runs. For a custom sky, add `--sky sky.json` with `{"faces":["bk.png","dn.png","ft.png","lf.png","rt.png","up.png"],"orientation":[0,0,0]}`. Paths are relative to the manifest. Keep `--studio-dir` to include the indoor bake, or use `--sky` alone for just the custom sky. Use a clean bundle staging directory for a new release to avoid shipping old bakes for earlier skies.

For a quick check, open the ZIP in Place Player. Inspect the runtime iframe's Performance entries. A cache hit emits `place-player-lighting-bundle-indoor` or `place-player-lighting-bundle-sky`. Compare time until both results are ready on matching baked and unbaked ZIPs. The ZIP is larger with the bakes included.

## Linux capture shader cache

Prime Mesa inside the same Linux image and GPU or software driver that will render the captures. The helper runs a normal offline shot using the place and shot plan you supply. Prepare the Studio content locally first. Use a representative scene and a writable cache mounted where later capture jobs can use it.

```sh
sh capture/prime-shader-cache.sh ./shader-cache ./scene.rbxlx ./shot.json
MESA_SHADER_CACHE_DIR="$PWD/shader-cache" \
  python3 capture/place-capture.py ./scene.rbxlx --job ./shot.json --output ./media --no-network
```

For a container image or a pool of workers, seed the cache with a synthetic scene you can share. Copy the seed into a writable directory in each worker before launching Rustudio. Repeat the bake when the driver or runtime image changes. Compare empty and primed runs with the same camera and check the PNG hashes before relying on the speedup. The cache contains driver output for shaders exercised by the seed scene.
