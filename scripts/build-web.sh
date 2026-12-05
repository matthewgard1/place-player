#!/bin/sh
set -eu

root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
: "${WASI_SDK_PATH:?Set WASI_SDK_PATH to wasi-sdk 34}"
: "${WASM_OPT:=wasm-opt}"
output=${1:-"$root/dist"}
if [ "$#" -gt 0 ]; then shift; fi
case "$output" in
  /*) ;;
  *) output="$PWD/$output" ;;
esac
export CC_wasm32_unknown_unknown="$WASI_SDK_PATH/bin/clang"
export CXX_wasm32_unknown_unknown="$WASI_SDK_PATH/bin/clang++"
export AR_wasm32_unknown_unknown="$WASI_SDK_PATH/bin/llvm-ar"
mkdir -p "$root/build"
cd "$root/engine/rustudio"
trunk --skip-version-check build --locked --cargo-profile web-fast --no-default-features --dist "$root/build/trunk"
python3 "$root/scripts/package-web.py" "$root/build/trunk" "$output" --wasm-opt "$WASM_OPT" "$@"
