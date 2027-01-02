#!/bin/sh
# Builds the Rust game. usage: ./build.sh pc
# The rules (JavaScript), pictures, fonts and languages are the same files the C++ build uses.
set -e
cd "$(dirname "$0")"
case "$1" in
pc)
  cargo build --release
  rm -rf out/pc
  mkdir -p out/pc/assets
  cp target/release/offline-waifu-life out/pc/
  cp ../native/assets/* out/pc/assets/
  (cd ../native && tools/pack-rules.sh ../rust/out/pc/assets/rules.js)
  ;;
*)
  echo "usage: $0 pc" >&2
  exit 1
  ;;
esac
