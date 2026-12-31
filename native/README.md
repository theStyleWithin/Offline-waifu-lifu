# Offline Waifu Life, native (C++)

The game rebuilt in C++ with SDL2, with no browser engine. One source for Linux, Windows, Switch and PS4.
Why the game is moving here is in the [announcement](../README.md#announcement-the-game-is-moving-to-c).

The screens are C++. The rules and the save code are the desktop game's own JavaScript, run by a small
embedded engine (QuickJS), so both versions behave and save the same way. Every screen of the desktop game is here.

**Known limits:** video in visual novels does not play, moving GIFs show their first frame, the interface size
setting is not there, and cards are rearranged with an Arrange button rather than dragged. The PS4 and Switch
builds of 0.4 compile but have not been tried on a console yet.

Controllers use each console's own layout and button names (on PS4, the console's choice of confirm button);
on PC the layout and names follow the pad in use. Keyboard, mouse and touch work too.

    ./build.sh pc       # needs SDL2
    ./build.sh switch   # needs Docker (devkitPro image)
    ./build.sh ps4      # needs OO_PS4_TOOLCHAIN, clang, ld.lld
    ./build.sh windows  # needs mingw-w64, makensis and SDL2_MINGW; makes the setup and portable .exe

| | Your pictures and card files | Saves |
|---|---|---|
| PC | `~/.local/share/offline-waifu-life-native/card-art` | the folder above it |
| Windows, installed | `%APPDATA%\offline-waifu-life-native\card-art` | the folder above it |
| Windows, portable | `OfflineWaifuLife-native-data\card-art` beside the `.exe` | the folder above it |
| Switch | `switch/OfflineWaifuLife/card-art` | `switch/OfflineWaifuLife/native-save` |
| PS4 | `/data/OfflineWaifuLife/card-art` | `/data/OfflineWaifuLife/native-save` |

The Windows programs are not code signed, so Windows may warn before running them. The 0.4 Windows
builds have been tried under Wine on Linux, not on a Windows computer.

Third-party: QuickJS-ng (MIT), miniz (MIT), libwebp decoder (BSD, `third_party/webp/COPYING`), nlohmann/json
(MIT), stb_truetype, stb_image, stb_vorbis, dr_mp3, dr_wav and dr_flac (public domain), DejaVu Sans
(see `assets/DejaVu-LICENSE.txt`).

## Looks

The screens follow the desktop game: the side menu, its colour themes (dark and light) and the
angled town. The town pictures in `assets/town-*.png` are drawn from the desktop game's own shapes
by `node tools/make-sprites.js`; their emoji come from Noto Color Emoji (see
`assets/NotoColorEmoji-LICENSE.txt`).
