#!/bin/sh
set -eu

if [ "$#" -ne 3 ]; then
    printf '%s\n' 'Usage: sh prime-shader-cache.sh <cache-directory> <place.rbxl[x]> <shot-plan.json>' >&2
    exit 2
fi
if [ "$(uname -s)" != Linux ]; then
    printf '%s\n' 'Prime the Mesa cache inside the Linux image that will run the captures.' >&2
    exit 2
fi

runner_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
mkdir -p -- "$1"
export MESA_SHADER_CACHE_DIR
MESA_SHADER_CACHE_DIR=$(CDPATH= cd -- "$1" && pwd)
export RUSTUDIO_NO_STUDIO_FETCH=1
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

python3 "$runner_dir/place-capture.py" "$2" --job "$3" --output "$scratch" --no-network

if ! find "$MESA_SHADER_CACHE_DIR" -path '*/mesa_shader_cache*/*' -type f -size +0c -print -quit | grep -q .; then
    printf '%s\n' 'This capture did not populate a Mesa shader cache. Check the active graphics driver.' >&2
    exit 1
fi
printf 'Mesa shader cache ready at %s\n' "$MESA_SHADER_CACHE_DIR"
