# Offline Waifu Life, native (C++)

The game rebuilt in C++ with SDL2, with no browser engine. One source for PC, Switch and PS4.
Why the game is moving here is in the [announcement](../README.md#announcement-the-game-is-moving-to-c).
The PC build is Linux only so far.

**So far:** profiles, Card Maker (with `.owlcards` import and export), Swiper, Collection, Town, Free Build.
**Not yet:** party, items, trader, farm, homes and characters in town, RPG, story, mini games, wheels, quests,
visual novel player, backup, and Settings beyond the color themes and dark or light.

The save has the same layout as the desktop game's `save.json`; parts this version does not use yet are kept.

    ./build.sh pc       # needs SDL2
    ./build.sh switch   # needs Docker (devkitPro image)
    ./build.sh ps4      # needs OO_PS4_TOOLCHAIN, clang, ld.lld

| | Your pictures and card files | Saves |
|---|---|---|
| PC | `~/.local/share/offline-waifu-life-native/card-art` | the folder above it |
| Switch | `switch/OfflineWaifuLife/card-art` | `switch/OfflineWaifuLife/native-save` |
| PS4 | `/data/OfflineWaifuLife/card-art` | `/data/OfflineWaifuLife/native-save` |

Third-party: nlohmann/json (MIT), stb_truetype and stb_image (public domain), DejaVu Sans (see `assets/DejaVu-LICENSE.txt`).

## Looks

The screens follow the desktop game: the side menu, its colour themes (dark and light) and the
angled town. The town pictures in `assets/town-*.png` are drawn from the desktop game's own shapes
by `node tools/make-sprites.js`; their emoji come from Noto Color Emoji (see
`assets/NotoColorEmoji-LICENSE.txt`).
