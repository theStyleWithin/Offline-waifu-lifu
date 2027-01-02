#!/bin/sh
# Builds the Rust game. usage: ./build.sh pc | windows
# windows needs mingw-w64, makensis, the x86_64-pc-windows-gnu Rust target and SDL2_MINGW
# (the x86_64-w64-mingw32 folder of SDL2's mingw package).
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
windows)
  S=$(realpath "${SDL2_MINGW:?set SDL2_MINGW}")
  T=x86_64-pc-windows-gnu
  V=0.4
  O=out/windows
  rm -rf $O
  mkdir -p $O/setup/assets
  cp ../native/assets/* $O/setup/assets/
  (cd ../native && tools/pack-rules.sh ../rust/$O/setup/assets/rules.js)
  export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc
  export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_RUSTFLAGS="-L native=$S/lib -C target-feature=+crt-static"
  cargo build --release --target $T
  cp target/$T/release/offline-waifu-life.exe $O/setup/
  OWL_EMBED=$O/setup/assets cargo build --release --target $T --features portable
  cp target/$T/release/offline-waifu-life.exe $O/OfflineWaifuLife-rust-$V-portable-x64.exe
  : > $O/remove.nsh
  for f in $O/setup/assets/*; do printf 'Delete "$INSTDIR\\assets\\%s"\n' "$(basename "$f")" >> $O/remove.nsh; done
  makensis -V2 -DVERSION=$V -DGAME="$PWD/$O/setup" -DICON="$PWD/../native/win/owl.ico" -DREMOVE="$PWD/$O/remove.nsh" \
    -DOUT="$PWD/$O/OfflineWaifuLife-rust-$V-setup-x64.exe" win/installer.nsi
  ;;
*)
  echo "usage: $0 pc|windows" >&2
  exit 1
  ;;
esac
