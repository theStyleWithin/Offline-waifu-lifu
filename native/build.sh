#!/bin/sh
# Builds the native game. usage: ./build.sh pc | switch | ps4
# switch needs Docker. ps4 needs OO_PS4_TOOLCHAIN (OpenOrbis 0.5.4), clang and ld.lld.
set -e
cd "$(dirname "$0")"
VERSION=0.4
C_SOURCES="third_party/quickjs/quickjs-amalgam.c third_party/miniz/miniz.c $(ls third_party/webp/src/*/*.c)"
C_DEFINES="-D_GNU_SOURCE -DMINIZ_NO_ARCHIVE_APIS -Ithird_party/webp"
case "$1" in
pc)
  mkdir -p out/pc/assets out/pc/obj
  for f in $C_SOURCES; do
    o=out/pc/obj/$(basename $f .c).o
    [ $o -nt $f ] || ${CC:-gcc} -std=gnu11 -O2 -w $C_DEFINES -c $f -o $o
  done
  ${CXX:-g++} -std=c++17 -O2 -Ithird_party $(sdl2-config --cflags) src/*.cpp out/pc/obj/*.o -o out/pc/offline-waifu-life $(sdl2-config --libs) -lm -lpthread -ldl
  cp assets/* out/pc/assets/
  tools/pack-rules.sh out/pc/assets/rules.js
  ;;
switch)
  mkdir -p out/switch
  tools/pack-rules.sh out/switch/rules.js
  docker run --rm -u "$(id -u):$(id -g)" -v "$PWD:/game" -w /game devkitpro/devkita64 make -f switch/Makefile VERSION=$VERSION
  ;;
ps4)
  T=${OO_PS4_TOOLCHAIN:?set OO_PS4_TOOLCHAIN}
  B=$T/bin/linux
  O=out/ps4
  rm -rf $O
  mkdir -p $O/obj $O/sce_sys/about $O/sce_module $O/assets
  for f in src/*.cpp; do
    clang++ --target=x86_64-pc-freebsd12-elf -std=gnu++17 -D_GNU_SOURCE -D_BSD_SOURCE -O2 -fPIC -funwind-tables -c -isysroot $T -isystem $T/include -isystem $T/include/c++/v1 -isystem $T/include/SDL2 \
      -Ithird_party -D__ORBIS__ $f -o $O/obj/$(basename $f .cpp).o
  done
  for f in $C_SOURCES; do
    # OpenOrbis has no FreeBSD malloc_np.h, so the engine must not look for it.
    clang --target=x86_64-pc-freebsd12-elf -std=gnu11 -w $C_DEFINES -U__FreeBSD__ -D__ORBIS__ -O2 -fPIC -funwind-tables -c -isysroot $T -isystem $T/include $f -o $O/obj/$(basename $f .c).o
  done
  ld.lld -m elf_x86_64 -pie --script $T/link.x --eh-frame-hdr -L$T/lib $O/obj/*.o -o $O/obj/owl.elf \
    -lc -lkernel -lc++ -lSceUserService -lSceSystemService -lSceVideoOut -lSceAudioOut -lScePad -lSceSysmodule -lSDL2 $T/lib/crt1.o
  $B/create-fself -in=$O/obj/owl.elf -out=$O/obj/owl.oelf --eboot $O/eboot.bin --paid 0x3800000000000011
  cp assets/* $O/assets/
  tools/pack-rules.sh $O/assets/rules.js
  cp ps4/icon0.png $O/sce_sys/
  cp $T/samples/SDL2/sce_sys/about/right.sprx $O/sce_sys/about/
  cp $T/samples/SDL2/sce_module/*.prx $O/sce_module/
  cd $O
  SFO=sce_sys/param.sfo
  set_ () { $B/PkgTool.Core sfo_setentry $SFO "$1" --type "$2" --maxsize "$3" --value "$4"; }
  $B/PkgTool.Core sfo_new $SFO
  set_ APP_TYPE Integer 4 1
  set_ APP_VER Utf8 8 0$VERSION
  set_ ATTRIBUTE Integer 4 0
  set_ CATEGORY Utf8 4 gd
  set_ CONTENT_ID Utf8 48 IV0000-OWLN00001_00-OFFLINEWAIFULIFE
  set_ DOWNLOAD_DATA_SIZE Integer 4 0
  set_ SYSTEM_VER Integer 4 0
  set_ TITLE Utf8 128 "Offline Waifu Life Native"
  set_ TITLE_ID Utf8 12 OWLN00001
  set_ VERSION Utf8 8 0$VERSION
  $B/create-gp4 -out pkg.gp4 --content-id=IV0000-OWLN00001_00-OFFLINEWAIFULIFE \
    --files "eboot.bin sce_sys/about/right.sprx sce_sys/param.sfo sce_sys/icon0.png $(ls sce_module/*.prx assets/* | tr '\n' ' ')"
  $B/PkgTool.Core pkg_build pkg.gp4 .
  ;;
*)
  echo "usage: $0 pc|switch|ps4" >&2
  exit 1
  ;;
esac
