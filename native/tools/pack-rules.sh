#!/bin/sh
# Packs the desktop game's rules and save code with the native glue into one script.
# usage: tools/pack-rules.sh out-file   (run from native/)
{
  cat js/boot.js
  for f in ../src/*.js ../app/store.js ../app/profiles.js ../app/safe-delete.js ../app/zip.js ../app/carts.js ../app/eject-profile.js ../app/settings.js; do
    name=${f#../}
    # The visual novel is not part of these builds: its editor and sharing are left out.
    case $name in src/vnedit.js|src/vnshare.js) continue ;; esac
    printf '\n__define("%s", function (module, exports, require) {\n' "$name"
    # Methods only the old desktop app's visual novel calls are left out.
    sed '/\[visual novel\]/,/\[\/visual novel\]/d' "$f"
    printf '\n});\n'
  done
  # Stands where the reader of exported novels was, so that nothing opens those files.
  cat <<'STUB'

__define("app/vnimport.js", function (module) {
const refuse = () => { throw new Error('That is not a game from here.'); };
module.exports = { storyText: async () => refuse(), storyTextNow: () => null, MAX_PAGE: 210 * 1024 * 1024 };
});
__define("src/vnedit.js", function (module) { module.exports = {}; });
__define("src/vnshare.js", function (module) { module.exports = {}; });
STUB
  cat js/bridge.js js/screens/*.js
} > "$1"
