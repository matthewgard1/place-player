#!/usr/bin/env python3
"""Package a place and locally available Roblox assets from a CSV inventory."""
import argparse
import csv
import hashlib
import json
from pathlib import Path
import re
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


MIB = 1024**2
MAX_ID = (1 << 64) - 1 - 10_000  # The browser reserves the IDs above this boundary.


def read_id(value):
    if isinstance(value, str):
        value = value.strip().removeprefix("rbxassetid://")
        if re.fullmatch(r"[1-9][0-9]{0,19}", value) and int(value) < MAX_ID:
            return value
    raise ValueError(f"Invalid asset ID {value!r}. Use a decimal string.")


def read_inventory(manifest, bindings):
    assets = {}
    missing = []
    used_slots = set()
    with manifest.open(newline="", encoding="utf-8-sig") as source:
        reader = csv.DictReader(source)
        if not {"source", "asset_id", "sha256"}.issubset(reader.fieldnames or []):
            raise ValueError("The CSV needs source, asset_id and sha256 columns.")
        for row in reader:
            name = row.get("source")
            if not name:
                raise ValueError(f"Missing source in row {reader.line_num}.")
            slot = row.get("config_slot") or ""
            value = (row.get("asset_id") or "").strip()
            if slot in bindings:
                used_slots.add(slot)
                if value and read_id(value) != read_id(bindings[slot]):
                    raise ValueError(f"The local binding conflicts with the inventory ID for {slot}.")
                value = bindings[slot]
            if not value:
                missing.append({"source": name, "config_slot": slot})
                continue
            asset_id = read_id(value)
            relative = Path(name)
            asset = (manifest.parent / relative).resolve(strict=True)
            if relative.is_absolute() or not asset.is_relative_to(manifest.parent) or not asset.is_file():
                raise ValueError(f"Asset path must name a file inside the inventory directory: {name}")
            checksum = (row.get("sha256") or "").strip().lower()
            if not re.fullmatch(r"[0-9a-f]{64}", checksum):
                raise ValueError(f"Missing or invalid SHA-256 for {name}.")
            previous = assets.get(asset_id)
            if previous is not None and previous != (asset, checksum):
                raise ValueError(f"Conflicting local files for asset ID {asset_id}.")
            assets[asset_id] = (asset, checksum)
    unused = bindings.keys() - used_slots
    if unused:
        raise ValueError(f"Unknown config slots in ID map: {', '.join(sorted(unused))}")
    return assets, missing


def write_entry(bundle, name, payload):
    # A fixed ZIP timestamp keeps identical inputs reproducible.
    bundle.writestr(ZipInfo(name), payload, compress_type=ZIP_DEFLATED)


def package(place, destination, assets):
    if not 0 < place.stat().st_size <= 100 * MIB or len(assets) > 9_998:
        raise ValueError("The place is empty or the place size or asset count exceeds the player ZIP limits.")
    if place.name.startswith("._") or re.search(r"[\\:\x00-\x1f]", place.name):
        raise ValueError("Use a place filename without a colon, backslash or control characters.")
    place_bytes = place.read_bytes()
    index = {}
    total = len(place_bytes)
    with tempfile.TemporaryDirectory(dir=destination.parent) as stage:
        staged = Path(stage) / "place.zip"
        with ZipFile(staged, "w", ZIP_DEFLATED, allowZip64=False) as bundle:
            write_entry(bundle, place.name, place_bytes)
            for asset_id, (asset, checksum) in sorted(assets.items()):
                if not 0 < asset.stat().st_size <= 100 * MIB:
                    raise ValueError(f"Asset is empty or exceeds the per-entry limit: {asset.name}")
                payload = asset.read_bytes()
                total += len(payload)
                if total > 249 * MIB:
                    raise ValueError("Asset payloads exceed 249 MiB, leaving room for assets.json.")
                if hashlib.sha256(payload).hexdigest() != checksum:
                    raise ValueError(f"SHA-256 differs from the inventory for {asset.name}.")
                suffix = asset.suffix.lower()
                extension = suffix if re.fullmatch(r"\.[a-z0-9]{1,12}", suffix) else ".bin"
                path = f"assets/{asset_id}{extension}"
                write_entry(bundle, path, payload)
                index[asset_id] = path
            write_entry(bundle, "assets.json", json.dumps(index, sort_keys=True).encode())
        if staged.stat().st_size > 100 * MIB:
            raise ValueError("The output ZIP exceeds the player's 100 MiB input limit.")
        # A hard link within the output directory commits the verified ZIP without replacing a file.
        destination.hardlink_to(staged)
    return hashlib.sha256(place_bytes).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("place", type=Path, help="One .rbxl or .rbxlx place file")
    parser.add_argument("manifest", type=Path, help="CSV inventory beside its local asset files")
    parser.add_argument("output", type=Path, help="New ZIP file path")
    parser.add_argument("--id-map", type=Path, help="JSON object mapping config slots to local ID strings")
    parser.add_argument("--require-all-ids", action="store_true", help="Fail before writing a ZIP if any row lacks an ID")
    args = parser.parse_args()
    try:
        if args.place.suffix.lower() not in {".rbxl", ".rbxlx"}:
            raise ValueError("Use an .rbxl or .rbxlx place.")
        if args.output.suffix.lower() != ".zip":
            raise ValueError("Choose a .zip output path.")
        bindings = json.loads(args.id_map.read_text(encoding="utf-8")) if args.id_map else {}
        if not isinstance(bindings, dict) or not all(isinstance(value, str) for value in bindings.values()):
            raise ValueError("The ID map must be a JSON object with decimal string values.")
        assets, missing = read_inventory(args.manifest.resolve(strict=True), bindings)
        report = {"bundled_assets": len(assets), "missing_asset_ids": missing}
        if missing and args.require_all_ids:
            print(json.dumps(report, indent=2))
            parser.exit(1, "The inventory has unassigned asset IDs. No ZIP was written.\n")
        report["place_sha256"] = package(args.place, args.output, assets)
        print(json.dumps(report, indent=2))
    except (OSError, ValueError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
