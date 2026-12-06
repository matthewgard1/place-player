# Package local game assets for offline play

Use the asset inventory you already maintain for the game. The helper copies the place unchanged, checks each selected file against its recorded SHA-256, and writes the browser and Felicity Rustudio ZIP format. It reads local files only. Keep the ZIP private when it contains game assets you have not released.

## Prepare the inventory

Save a CSV beside the asset directory. The `source` path is relative to the CSV. Each file must contain bytes the engine can read for that property, such as Wavefront OBJ or Roblox `.mesh` for mesh IDs, PNG for texture IDs, and supported audio such as WAV or Ogg for sound IDs. An authoring project or upload receipt alone cannot supply asset bytes.

```csv
source,asset_id,sha256,config_slot
meshes/window.obj,12345,<sha256 of window.obj>,Config.Assets.Meshes.Window
maps/window.png,67890,<sha256 of window.png>,Config.Assets.Maps.Window
```

Keep the IDs as strings. The helper lists every row with an empty ID. Use `--require-all-ids` to stop a batch when any row is unassigned. For a disposable test build whose game code has already been given local review IDs, pass `--id-map` with a JSON object such as `{"Config.Assets.Meshes.Window":"12345"}`. The keys must match the CSV's `config_slot` column. Use an ID the disposable place already references. The helper cannot wire a blank asset slot into a place.

## Make and check the ZIP

```sh
python3 scripts/bundle-place-assets.py scene.rbxl publish/assets/manifest.csv scene.zip --require-all-ids
```

Open the bundle in the browser player with `?offline=1` after preparing its built-in content, or submit the ZIP to the Felicity Rustudio runner. The browser accepts up to 100 MiB compressed. The hosted Felicity preview transfer limit is 20 MiB. Check the intended mesh silhouette, texture, and a known sound cue in a decoded capture. Compare with the same place in a ZIP without `assets/` or `assets.json`. A missing asset warning can reveal a reference the inventory does not cover, including IDs a script chooses during play.
