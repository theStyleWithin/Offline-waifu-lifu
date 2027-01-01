# Built to outlast its servers

When an online gacha game shuts down, the collection goes with it. Offline Waifu Life is built so
that nothing outside your computer can switch it off. This page says how, what can still go wrong,
and how to keep your copies. You can follow the same recipe for your own game.

## The recipe

1. **No server.** Draws, rewards, battles, shops and quests are worked out on your machine. No
   account, sign-in, licence check or online save.
2. **No money and no paid pulls.** With no shop there is no payment service to lose. The price is
   that no company sends you new characters: you and other players make them.
3. **No timed content.** No seasons, limited banners or expiry dates. Quests and wheels never run out.
4. **A clock that cannot lock you out.** The daily reward only asks whether today's date differs from
   the date of the last claim. Missed days cost nothing. Changing the clock lets you claim again;
   we accept that rather than ask a server for the time.
5. **Player-made content.** Cards, stories and visual novels come from files on your computer.
   Where a file carries pictures or sounds, they are inside it, not web addresses.
6. **Nothing fetched while running.** Fonts, pictures and rules ship with the game. There is no
   updater and no crash reporting.
7. **Check it; do not assume it.** Frameworks can make requests you did not write. The desktop
   version (Electron) asked Google for a spelling dictionary at every start, although web requests
   were blocked and spell checking was off. `app/main.js` now points that download at an empty local
   address. Nothing is lost: spell checking was already off. Trace the network again after every
   framework update.

Checked on Linux only. Windows, Switch and PS4 have not been traced.

## Your files are yours

| What | Form |
|---|---|
| Save | `save.json` in the profile folder, with pictures in `art/` and visual novels in `vn/` |
| Backup | one JSON file: the save, its pictures (base64) and its visual novels |
| Cards (`.owlcards`) | text, one JSON value per line: a header, then one card with its picture per line |
| Story (`.owlstory`) | one JSON file with the script and maps, without pictures or characters |
| Visual novel story | one JSON file |

Anyone can write another program that reads these. The desktop game shows its data folder in
Settings. Where the C++ version saves is listed in [`native/README.md`](../native/README.md).

## Keep your copies

- **The game:** keep the download for your system and its `SHA256SUMS` file. A copy you already have
  needs no server. On Linux, the programs use some of your system's own libraries, so a much newer
  system may one day need an older one, a container or a virtual machine.
- **Your collection:** use **Backup** now and then, and keep the file on a second drive.
- **The source:** keep a full clone or source archive somewhere other than where it is hosted.

## What could still stop a rebuild

Playing an existing copy and building a new one are different things. Building still leans on the
outside:

| Part | Risk today |
|---|---|
| SDL2 | Not in the repository, and no exact version is recorded. Linux uses the system's copy; Windows needs a downloaded mingw package. |
| Compilers and tools | A C/C++ compiler everywhere; mingw-w64 and NSIS for Windows. |
| Switch | Builds in a `devkitpro/devkita64` container with no fixed version. |
| PS4 | Needs OpenOrbis 0.5.4, and its packaging tool needs .NET and the retired libssl 1.1. |
| PS4 package | Includes three prebuilt files copied from the toolchain samples. We have no source for them, and their origin and terms should be checked. |
| Desktop (Electron) version | `npm ci` downloads 285 locked packages; Electron and the packaging tools are downloaded too. |
| Linux AppImage and `.tar.gz` of the C++ version | The packaging steps are not in the repository. |
| Consoles | They need homebrew-capable firmware. A system update can take that away. The PC versions are the lasting copy. |
| Hosting | Source and downloads are linked from one site. |

The C++ version's other libraries (the script engine, picture and sound readers, JSON) and its fonts
are in the repository, each under its own licence.

## Proposals, not done yet

- Keep SDL2's source, or a fixed archive of it with its checksum, with the project.
- Pin the Switch container by digest and save a copy of the image.
- Archive the PS4 toolchain and the libssl it needs, if their terms allow it.
- Add the Linux packaging step to `native/build.sh`.
- For the desktop version, keep an archive of the npm, Electron and packaging-tool downloads.
- With each release, publish a source archive, and mirror releases in a second place.
- Write out each file format field by field.

## A checklist for your own game

- Pull the network cable on day one and keep playing it that way.
- Trace what your program asks for, including what your framework does by itself.
- Never let a date, a server reply or a licence decide whether the game starts.
- Use plain, documented files, and let players copy them.
- Keep your dependencies' source or archives, with versions and checksums.
- Rebuild from your archive, offline, to prove it works. (We have not done this yet.)
