#!/bin/sh
# Packs the desktop game's rules and save code with the native glue into one script.
# usage: tools/pack-rules.sh out-file   (run from native/)
{
  cat js/boot.js
  for f in ../src/*.js ../app/store.js ../app/profiles.js ../app/safe-delete.js ../app/vnimport.js ../app/zip.js ../app/carts.js ../app/eject-profile.js ../app/settings.js; do
    name=${f#../}
    printf '\n__define("%s", function (module, exports, require) {\n' "$name"
    cat "$f"
    printf '\n});\n'
  done
  cat js/bridge.js js/screens/*.js
} > "$1"
