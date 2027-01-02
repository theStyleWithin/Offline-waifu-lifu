# Offline Waifu Life, native (Rust) — in progress

The C++ version in `../native` rebuilt in Rust. The screens are Rust; the rules and the save code are
the same JavaScript (`../src`, `../app`, `../native/js`), run unchanged by QuickJS, so saves and shared
files work across versions. The data folder is the same as the C++ version's.

Not a release: only some screens are here.

    ./build.sh pc        # needs Rust and SDL2; the program is out/pc/offline-waifu-life
    cargo test
    tests/compare.sh ../native/out/pc out/pc /tmp/owl-compare    # same script, both builds, screenshots compared
    tests/exchange.sh ../native/out/pc out/pc /tmp/owl-exchange  # backups and card files, both ways

**Screens ported:** first screen (profiles), Settings, Card Maker and editor, file picker, Backup,
Swiper, Collection, character, Hotel, My Party, Items, Trader, the on-screen keyboard.
**Not yet:** Town (farm, Free Build, homes), Story, Visual Novel and its editor, Games, Battle, Quests,
Prize Wheels, cartridges; Windows, Switch and PS4 builds.

`OWL_DATA`, `OWL_SCRIPT`, `OWL_ASSETS` and `OWL_I18N_LOG` work as in the C++ version.

Crates (all permissively licensed): sdl2 (MIT), rquickjs (MIT), serde_json, ab_glyph (Apache-2.0),
image, flate2, crc32fast (MIT or Apache-2.0).
