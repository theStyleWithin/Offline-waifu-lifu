# Offline Waifu Life, native (Rust) — in progress

The C++ version in `../native` rebuilt in Rust. The screens are Rust; the rules and the save code are
the same JavaScript (`../src`, `../app`, `../native/js`), run unchanged by QuickJS, so saves and shared
files work across versions. The data folder is the same as the C++ version's.

Not a release. Linux only so far.

    ./build.sh pc        # needs Rust and SDL2; the program is out/pc/offline-waifu-life
    cargo test
    tests/compare.sh ../native/out/pc out/pc /tmp/owl-compare    # same script, both builds, screenshots compared
    VIEW=tour sh tests/compare.sh ...          # Town, Quests, Wheels, Battle, Story, Visual Novel, Games
    RICH=1 VIEW=tour2 sh tests/compare.sh ...  # fights, homes, cartridges, every game
    tests/exchange.sh ../native/out/pc out/pc /tmp/owl-exchange  # backups, card files and cartridges, both ways

**Screens ported:** all of the C++ ones. **Not yet:** Windows, Switch and PS4 builds.

Differences from the C++ build:
- Pick lists highlight the current choice. The C++ `App::chooser` takes a position in a moved-from
  list, so it can highlight the wrong row; that was not copied.
- WAV sounds must be PCM or float; the C++ build also reads ADPCM, a-law and mu-law.
- Sound has only been run against SDL's dummy driver.

`OWL_DATA`, `OWL_SCRIPT`, `OWL_ASSETS` and `OWL_I18N_LOG` work as in the C++ version.

Crates (all permissively licensed): sdl2 (MIT), rquickjs (MIT), serde_json, ab_glyph (Apache-2.0),
image, flate2, crc32fast (MIT or Apache-2.0); for sound lewton, nanomp3 (MIT or Apache-2.0), claxon,
hound (Apache-2.0).
