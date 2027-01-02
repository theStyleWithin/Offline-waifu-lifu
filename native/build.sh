#!/bin/sh
# Builds the native game. usage: ./build.sh pc | switch | ps4 | windows
# windows needs mingw-w64, makensis and SDL2_MINGW (the x86_64-w64-mingw32 folder of SDL2's mingw package).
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
windows)
  S=${SDL2_MINGW:?set SDL2_MINGW}
  P=x86_64-w64-mingw32
  O=out/windows
  rm -rf $O
  mkdir -p $O/obj $O/setup/assets
  cp assets/* $O/setup/assets/
  tools/pack-rules.sh $O/setup/assets/rules.js
  for f in $C_SOURCES; do $P-gcc -std=gnu11 -O2 -w $C_DEFINES -c $f -o $O/obj/$(basename $f .c).o; done
  # The portable .exe holds every asset; the list of them is made here.
  n=100
  echo 'static const struct { int number; const char* name; } ASSETS[] = {' > $O/assets_list.h
  : > $O/assets.rc
  : > $O/remove.nsh
  for f in $O/setup/assets/*; do
    n=$((n + 1))
    name=$(basename "$f")
    echo "  {$n, \"$name\"}," >> $O/assets_list.h
    echo "$n RCDATA \"$f\"" >> $O/assets.rc
    printf 'Delete "$INSTDIR\\assets\\%s"\n' "$name" >> $O/remove.nsh
  done
  echo '};' >> $O/assets_list.h
  V=$(echo $VERSION.0.0 | tr . ,)
  cat > $O/app.rc <<RC
1 ICON "win/owl.ico"
1 24 "win/app.manifest"
1 VERSIONINFO
FILEVERSION $V
PRODUCTVERSION $V
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "040904b0"
    BEGIN
      VALUE "CompanyName", "theStyleWithin"
      VALUE "LegalCopyright", "REE Open Source License 2.0"
      VALUE "ProductName", "Offline Waifu Life Native"
      VALUE "FileDescription", "Offline Waifu Life Native"
      VALUE "ProductVersion", "$VERSION"
      VALUE "FileVersion", "$VERSION"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x409, 1200
  END
END
RC
  $P-windres $O/app.rc $O/obj/app.res.o
  $P-windres $O/assets.rc $O/assets.res.o
  link () { # output, then any extra flags and objects
    out=$1; shift
    $P-g++ -std=c++17 -O2 -s -static -mwindows -Ithird_party -I$S/include/SDL2 -I$O src/*.cpp $O/obj/*.o "$@" -o $out \
      -L$S/lib -lmingw32 -lSDL2main -lSDL2 -ldinput8 -ldxguid -ldxerr8 -luser32 -lgdi32 -lwinmm -limm32 -lole32 -loleaut32 -lshell32 -lsetupapi -lversion -luuid
  }
  link $O/setup/offline-waifu-life.exe
  link $O/OfflineWaifuLife-native-$VERSION-portable-x64.exe -DOWL_PORTABLE $O/assets.res.o
  makensis -V2 -DVERSION=$VERSION -DGAME="$PWD/$O/setup" -DREMOVE="$PWD/$O/remove.nsh" -DOUT="$PWD/$O/OfflineWaifuLife-native-$VERSION-setup-x64.exe" win/installer.nsi
  ;;
*)
  echo "usage: $0 pc|switch|ps4|windows" >&2
  exit 1
  ;;
esac
