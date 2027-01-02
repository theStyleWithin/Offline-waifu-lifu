#!/bin/sh
# A backup and a card file written by one version, read by the other, both ways.
# usage: tests/exchange.sh cpp-build-folder rust-build-folder work-folder (after compare.sh's seed)
set -e
CPP=$(realpath "$1") RUST=$(realpath "$2")
rm -rf "$3"; mkdir -p "$3/home"; W=$(realpath "$3")
HERE=$(dirname "$(realpath "$0")")
mkdir -p "$W/seed/card-art"
python3 "$HERE/make-pictures.py" "$W/seed/card-art"
run() {
  HOME="$W/home" SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy OWL_DATA="$2" OWL_SCRIPT="$3" timeout 120 "$1/offline-waifu-life"
}
run "$RUST" "$W/seed" "$HERE/seed.script" > "$W/seed.out"
for way in "cpp rust" "rust cpp"; do
  set -- $way
  if [ $1 = cpp ]; then A=$CPP B=$RUST; else A=$RUST B=$CPP; fi
  rm -rf "$W/from-$1" "$W/into-$2"
  cp -r "$W/seed" "$W/from-$1"
  run "$A" "$W/from-$1" "$HERE/export.script" > "$W/$1-export.out"
  mkdir -p "$W/into-$2/Downloads"
  cp "$W/from-$1/Downloads/"* "$W/into-$2/Downloads/"
  sed "s#@OUT@#$W/$1-to-$2.bmp#" "$HERE/import.script" > "$W/import.script"
  run "$B" "$W/into-$2" "$W/import.script" > "$W/$2-import.out"
  echo "== written by $1, read by $2"
  ls "$W/from-$1/Downloads"
  cat "$W/$1-export.out" "$W/$2-import.out"
done

# A story and a visual novel cartridge ejected by one version and inserted in the other.
for way in "cpp rust" "rust cpp"; do
  set -- $way
  if [ $1 = cpp ]; then A=$CPP B=$RUST; else A=$RUST B=$CPP; fi
  rm -rf "$W/eject-$1" "$W/insert-$2"
  cp -r "$W/seed" "$W/eject-$1"
  run "$A" "$W/eject-$1" "$HERE/eject.script" > "$W/$1-eject.out"
  mkdir -p "$W/insert-$2/Downloads"
  cp "$W/eject-$1/Downloads/"* "$W/insert-$2/Downloads/"
  sed "s#@OUT@#$W/$1-cart-to-$2#" "$HERE/insert.script" > "$W/insert.script"
  run "$B" "$W/insert-$2" "$W/insert.script" > "$W/$2-insert.out"
  echo "== cartridges ejected by $1, inserted by $2"
  ls "$W/eject-$1/Downloads"
  cat "$W/$1-eject.out" "$W/$2-insert.out"
done
