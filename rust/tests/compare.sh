#!/bin/sh
# Plays the same script in the C++ and the Rust build and compares the screenshots.
# usage: tests/compare.sh cpp-build-folder rust-build-folder work-folder
# Everything happens in throwaway folders under work-folder; no real save is touched.
set -e
CPP=$(realpath "$1") RUST=$(realpath "$2") W=$3
HERE=$(dirname "$(realpath "$0")")
rm -rf "$W"
mkdir -p "$W/home" "$W/seed/card-art" "$W/cpp" "$W/rust"
W=$(realpath "$W")
python3 "$HERE/make-pictures.py" "$W/seed/card-art"

run() { # program data-folder script
  HOME="$W/home" SDL_VIDEODRIVER=dummy SDL_AUDIODRIVER=dummy OWL_DATA="$2" OWL_SCRIPT="$3" timeout 120 "$1/offline-waifu-life"
}

# One build makes the save both will open, so that both show the same things.
# SEED=rust makes the Rust build write it instead: saves must work across versions.
if [ "$SEED" = rust ]; then S=$RUST; else S=$CPP; fi
run "$S" "$W/seed" "$HERE/seed.script" > "$W/seed.out"
if [ -n "$RICH" ]; then python3 "$HERE/rich.py" "$W/seed"; fi
for side in cpp rust; do
  rm -rf "$W/data"
  cp -r "$W/seed" "$W/data"
  sed "s#@OUT@#$W/$side#g" "$HERE/${VIEW:-view}.script" > "$W/view-$side.script"
  if [ $side = cpp ]; then P=$CPP; else P=$RUST; fi
  run "$P" "$W/data" "$W/view-$side.script" > "$W/$side.out"
done
diff --strip-trailing-cr "$W/cpp.out" "$W/rust.out" && echo "same screen, choice and message at every step"
python3 "$HERE/diff.py" "$W/cpp" "$W/rust" "$W/sheet"
