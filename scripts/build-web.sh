#!/bin/sh
set -eu

root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
: "${WASI_SDK_PATH:?Set WASI_SDK_PATH to wasi-sdk 34}"
: "${WASM_OPT:=wasm-opt}"
export CC_wasm32_unknown_unknown="$WASI_SDK_PATH/bin/clang"
export CXX_wasm32_unknown_unknown="$WASI_SDK_PATH/bin/clang++"
export AR_wasm32_unknown_unknown="$WASI_SDK_PATH/bin/llvm-ar"
mkdir -p "$root/build"
cd "$root/engine/rustudio"
trunk build --locked --cargo-profile web-fast --no-default-features --dist "$root/build/trunk"
python3 "$root/scripts/package-web.py" "$root/build/trunk" "${1:-$root/dist}" --wasm-opt "$WASM_OPT"
