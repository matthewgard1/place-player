#!/usr/bin/env python3
"""Generate a checker decal for both players, or verify two rendered stills."""
import argparse
from pathlib import Path
import struct
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile
import zlib


PLACE = Path(__file__).with_name("place.rbxlx")
ASSET_ID = "886123450001"
COLORS = (b"\xff\x00\xff", b"\x00\xff\xff")


def png_chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def make_fixture(output):
    size = 64
    pixels = b"".join(b"\x00" + b"".join(COLORS[(x // 16 + y // 16) % 2] for x in range(size)) for y in range(size))
    texture = (b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
               + png_chunk(b"IDAT", zlib.compress(pixels)) + png_chunk(b"IEND", b""))
    cache = output / "cache" / "assets"
    cache.mkdir(parents=True, exist_ok=True)
    (cache / f"{ASSET_ID}_vlatest.bin").write_bytes(texture)
    with ZipFile(output / "offline-assets.zip", "w", ZIP_DEFLATED) as bundle:
        bundle.write(PLACE, "place.rbxlx")
        bundle.writestr(f"assets/{ASSET_ID}.png", texture)


def color_counts(image):
    pixels = subprocess.check_output([
        "ffmpeg", "-v", "error", "-i", str(image), "-f", "rawvideo", "-pix_fmt", "rgb24", "-threads", "1", "pipe:1",
    ])
    magenta = cyan = 0
    for red, green, blue in zip(pixels[::3], pixels[1::3], pixels[2::3]):
        magenta += red > 90 and blue > 90 and green < min(red, blue) * 0.5
        cyan += green > 90 and blue > 90 and red < min(green, blue) * 0.5
    return magenta, cyan


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="Fixture output directory")
    parser.add_argument("--verify", nargs=2, metavar=("CACHED", "UNCACHED"), type=Path)
    args = parser.parse_args()
    if args.verify is None:
        make_fixture(args.output)
        return
    cached, uncached = (color_counts(path) for path in args.verify)
    print(f"Checker pixels (magenta, cyan) with cache {cached}, without cache {uncached}")
    if min(cached) < 500 or max(uncached) > 50:
        parser.exit(1, "The checker must appear only when its asset bytes are available.\n")


if __name__ == "__main__":
    main()
