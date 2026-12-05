#!/usr/bin/env bash
# Install the pinned Linux/AMD64 WebAssembly build tools in an isolated directory.
set -euo pipefail
destination="${1:?Pass a toolchain directory}"
mkdir -p "$destination/bin"
cd "$destination"

download() {
  local url="$1" checksum="$2"
  curl --fail --silent --show-error --location --retry 3 "$url" -o tool.tar.gz
  printf '%s  tool.tar.gz\n' "$checksum" | sha256sum -c -
}

download https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-34/wasi-sdk-34.0-x86_64-linux.tar.gz \
  b761e3a0721dbae9c09a0059e5fdb2bf917d1b4a8a7b430fb3b5aafb0984b2c4
tar -xzf tool.tar.gz

download https://github.com/trunk-rs/trunk/releases/download/v0.22.2/trunk-x86_64-unknown-linux-gnu.tar.gz \
  26fca8a9952e46cd7d8b8b9a2e2c1786c090fc14b8e10b6678ab4d0f9f1a385f
tar -xzf tool.tar.gz -C bin trunk

download https://github.com/WebAssembly/binaryen/releases/download/version_134.a/binaryen-version_134.a-x86_64-linux.tar.gz \
  1d36402f83ccef82f7d53ed5cc4a1f55b73b4e9e141e469397cdcdc33d46f6dd
tar -xzf tool.tar.gz
mv binaryen-version_134.a/bin/wasm-opt bin/
