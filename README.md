# Offline Waifu Life

**An offline gacha game with no money in it.** Make your own characters, collect them, build a town and battle.

A card collecting game that runs on your own computer. No account, no internet
connection, no shop that takes money. It ships with no cards and no art: you
make every card and add your own pictures. (The name is a working title.)

## Announcement: the game is moving to C++

Offline Waifu Life is being rebuilt in C++ with SDL2, for **every version**: PC, Nintendo Switch
and PS4, from one set of source files. It keeps the look of the original: the side menu, the color
themes, the cards and the angled town.

**Why.** The console versions were the desktop game running inside a web browser engine (chromium-nx
on the Switch, a web app on the PS4), and the PC version runs on Electron, which brings a browser
with it too. On the Switch, and also on the PS4, choosing a building in town could freeze the game,
and the browser made it heavy to download and set up. The C++ version has no browser in it:

| | Version 3.1.0 download | C++ version 0.4 |
|---|---|---|
| Switch | about 200 MB | about 12 MB |
| PS4 | about 660 MB | about 23 MB |
| Linux AppImage | | about 6 MB |

**Rust too (experimental).** The same game has also been rebuilt in Rust for Linux and Windows. Those builds are on
[the same 0.4 release](https://github.com/theStyleWithin/Offline-waifu-lifu/releases/tag/native-v0.4.0), are newer and less tested than the C++ ones, and have [their own source](https://github.com/theStyleWithin/Offline-waifu-lifu/tree/82e020a883fbe6f4467081fba2f4096ea10de85e).

**Where it stands.** [C++ 0.4 is out as an experimental release](https://github.com/theStyleWithin/Offline-waifu-lifu/releases/tag/native-v0.4.0). All testing of it was simulated:
nothing has run on a real Windows computer, Switch, PS4 or Steam Deck, except that version 0.1 ran on a real
Switch. Some antivirus scanners flag its Linux and Windows files; see
[the scan results](docs/VIRUS_SCANS.md) before downloading. Version 3.1.0 remains the one to rely on.
Video in visual novels does not play yet. The source for the 0.4 files is [here](https://github.com/theStyleWithin/Offline-waifu-lifu/tree/588d6845a55a4bd13080be7cf77ad46647f98dbb); the `native/` folder
in the main branch still holds an earlier version.

**Your game.** On Linux and Windows, the C++ version copies your profiles over the first time it starts and leaves
the originals as they were. On Switch and PS4 it starts fresh: bring your cards across with
**Export all cards** in the old version or on your PC, then **Import cards** in the new one (cards
only, not characters or town), or restore a backup made on your PC. **Back up first.**

## Built to outlast a shutdown

Gacha games tend to vanish with their servers. This one is meant as a worked example of one that cannot:
no account, no server, no expiry date, no pulls to buy. You make the content, back it up, and share it
with friends.

## New in C++ 0.4

- **A visual novel editor** in the game: scenes, lines, choices, your own pictures, test play. Sudo Make
  Art exports still import and play.
- **Export, import and eject** for story games and visual novels. Eject takes one out of the game into a file
  of your own, with your progress kept.
- **Sharing without your characters.** Story games travel as script, dialogue and maps. Visual novels
  travel as script, plus only the pictures and sounds you tick. Names become "Unknown character".
- **Stand-ins** for anything a friend has not filled in, so skipping setup never blocks a story.
- **Eject profile** and a **zip** option for ejects and backups (no password).
- **Art is remembered, not copied**, for card and story pictures. A moved file shows a stand-in until you
  point to it again. Art packed inside an imported file is still copied.
- **Spanish, French, German, Brazilian Portuguese and Italian** (machine translated, not checked by native
  speakers), under Settings > Language.
- Fixes for controller cursor traps, accidental deletes and overwrites, and large or damaged files.

**Known limits**

- Check the export preview before sharing. The game cannot recognise nicknames it was not told about,
  an edited copy of character art, or an unmarked voice clip.
- Japanese and similar scripts show as boxes unless you add your own font file.

**Helping with the antivirus flags:** if you want to dig into what is tripping them up,
[open an issue](https://github.com/theStyleWithin/Offline-waifu-lifu/issues) with what you find.

How this is being tested, and how AI agents are used to make it: [`docs/TESTING.md`](docs/TESTING.md).

## See it before you download it

A tour of the C++ version, 0.4. These are pictures the game itself drew on Linux; other systems use
the same screens, though button names follow your controller.

### Cards and collecting

Sample cards with a placeholder picture; in your game the art is your own.

<table>
<tr><td width="50%"><img src="docs/screenshots/card-maker.png" alt="Card Maker"><br><sub>Card Maker</sub></td><td width="50%"><img src="docs/screenshots/swiper.png" alt="Swiper"><br><sub>Swiper</sub></td></tr>
<tr><td width="50%"><img src="docs/screenshots/collection.png" alt="Collection"><br><sub>Collection</sub></td><td width="50%"><img src="docs/screenshots/party.png" alt="My Party"><br><sub>My Party</sub></td></tr>
<tr><td width="50%"><img src="docs/screenshots/hotel.png" alt="Hotel"><br><sub>Hotel</sub></td></tr>
</table>

### Town and farm

<table>
<tr><td width="50%"><img src="docs/screenshots/town.png" alt="Town"><br><sub>Town</sub></td><td width="50%"><img src="docs/screenshots/home.png" alt="Who lives in a house"><br><sub>Who lives in a house</sub></td></tr>
<tr><td width="50%"><img src="docs/screenshots/inside.png" alt="Furnishing a home"><br><sub>Furnishing a home</sub></td><td width="50%"><img src="docs/screenshots/farm.png" alt="Farm"><br><sub>Farm</sub></td></tr>
</table>

### Story: build your own card RPG

<table>
<tr><td width="50%"><img src="docs/screenshots/story-editor.png" alt="Writing a map card"><br><sub>Writing a map card</sub></td><td width="50%"><img src="docs/screenshots/story-battle.png" alt="A story battle"><br><sub>A story battle</sub></td></tr>
</table>

### Visual novels

A short test novel made with Sudo Make Visual Novel and imported into the game.

<table>
<tr><td width="50%"><img src="docs/screenshots/novel-title.png" alt="Title screen"><br><sub>Title screen</sub></td><td width="50%"><img src="docs/screenshots/novel-line.png" alt="A scene"><br><sub>A scene</sub></td></tr>
<tr><td width="50%"><img src="docs/screenshots/novel-choice.png" alt="A choice"><br><sub>A choice</sub></td></tr>
</table>

### Mini games

<table>
<tr><td width="50%"><img src="docs/screenshots/chess.png" alt="Chess"><br><sub>Chess</sub></td><td width="50%"><img src="docs/screenshots/checkers.png" alt="Checkers"><br><sub>Checkers</sub></td></tr>
<tr><td width="50%"><img src="docs/screenshots/chinese-checkers.png" alt="Chinese checkers"><br><sub>Chinese checkers</sub></td><td width="50%"><img src="docs/screenshots/solitaire.png" alt="Solitaire"><br><sub>Solitaire</sub></td></tr>
<tr><td width="50%"><img src="docs/screenshots/stack-off.png" alt="Waifu Stack-Off"><br><sub>Waifu Stack-Off</sub></td></tr>
</table>

### Battles, quests and shops

<table>
<tr><td width="50%"><img src="docs/screenshots/battle.png" alt="Battle"><br><sub>Battle</sub></td><td width="50%"><img src="docs/screenshots/quests.png" alt="Quests"><br><sub>Quests</sub></td></tr>
<tr><td width="50%"><img src="docs/screenshots/prize-wheels.png" alt="Prize Wheels"><br><sub>Prize Wheels</sub></td><td width="50%"><img src="docs/screenshots/trader.png" alt="Trader"><br><sub>Trader</sub></td></tr>
</table>

## Download

The files in the table below are from [version 3.1.0](https://github.com/theStyleWithin/Offline-waifu-lifu/releases/tag/v3.1.0). The experimental C++ and Rust files are on
[the 0.4 release](https://github.com/theStyleWithin/Offline-waifu-lifu/releases/tag/native-v0.4.0). `SHA256SUMS` on a release lets you check a download.
Antivirus results for the C++ builds are in [`docs/VIRUS_SCANS.md`](docs/VIRUS_SCANS.md).

| System | File |
|---|---|
| Any Linux | `.AppImage` (make it executable and run it), or `.tar.gz` |
| Debian, Ubuntu, Mint, Pop!_OS | `.deb` |
| Fedora, openSUSE | `.rpm` |
| Arch, CachyOS, EndeavourOS, Manjaro | `.pacman` (`sudo pacman -U file.pacman`) |
| Windows | `setup` `.exe` installs it; `portable` `.exe` runs as is and saves beside itself |

Linux comes in x86_64 and ARM64 (the ARM builds are untested). Android is planned. The builds are not code
signed, so Windows may warn before running them.

Flathub and AUR handoff notes are in [`packaging/`](packaging/). The author
maintains neither.

## Run from source

You need [Node.js](https://nodejs.org) 22 or newer.

```bash
npm install
```

```bash
npm start
```

To build the packages yourself (output in `dist/`):

```bash
npm run dist:linux
```

```bash
npm run dist:win
```

## Playing

Pick a profile on the first screen, make one, or play as a guest. The cog there
opens Settings. Right-click a user to open or hide them; hidden users have
their own tab in Settings, where you can open them or blur their names. Settings also has
dark and light backgrounds and a choice of colors. Every change
is saved as you go and the game reopens where you left it. A guest game is
thrown away unless you press **Save game** and name it.

The **Hotel** is where the characters you have kept rest, listed with their
levels and stats. Search, filter and sort them, and click one to visit, feed,
give gifts or release.

Under **Town** you can buy homes with gold and move your characters into them.
On the **Farm**, residents work the fields; selling what they grow earns gold
(your first RV and lemon seeds are free), or feed it to characters or the town. **Free Build** has its own town and farm where
everything is free.
**Go inside** a home to choose wallpaper and floors and set out furniture, room
by room. Residents have days of their own: pick a time or press **Watch the
day** to see them walk about, work, rest and go home. It is only for watching.

**Story** holds card RPGs you build yourself, each in its own named slot.
Playtest one while you build it, then mark it finished to play it with saved
progress. Give characters an age and a gender (your own words if you like);
shared games remember them and can auto-fill their roles from your cards.
Export a game to share it as one file, or import one someone sent
you: your characters stay yours, and theirs arrive as "Unknown character" for
you to replace. Each starts as a blank table: lay map
cards, put your characters on them with dialogue you write, pick a start, then
walk it with your piece as the cards turn over.
Cards can hold fights: turn-based battles with shared gems, against enemies
made from your cards. Each game has its own heroes, which you can copy from
My Party.
A story can have several maps joined by doors, treasure to pick up, cards that
stay locked until you carry an item or have visited someone, and an ending.

**Visual Novel** plays what you make with
[Sudo Make Visual Novel](https://github.com/theStyleWithin/sudo-make-art).
Import its Linux `.run` or Windows `.zip` export (nothing in it is run); each
gets its own slot, saves as you read, and can be updated or exported again as
one `.json` story file. The player is taken from Sudo Make Visual Novel, under
its own licence, which is kept at the top of those files.

In the Card Maker, the eye on a card blurs its art everywhere in the game.

In the Swiper you can skip a card without deciding, and use the arrows to go
back to the ones you passed.

In the Card Maker, **Copy** puts a card in another profile and keeps it here.
**Move** takes the card, and the characters collected from it, to the other one.

1. **Card Maker**: add a picture, name, rarity and the other details.
2. **Swiper**: keep (↑), sell (↓), discard (Del) or skip (S) whoever shows up,
   or drag the card. ← and → go back through skipped cards.
3. **Collection**: search, filter and sort what you kept.
- **Games**: pick a character and play chess, checkers, solitaire or Chinese
  checkers, or **Waifu Stack-Off**, a falling-block race for the high score.
  Playing raises their affection, winning pays gold, and losing gets
  you called a loser. **Save** keeps your place in a game and **Exit** leaves it, to be continued from
  that place later. Play with the mouse (click or drag), the keyboard
  (arrows, Enter, Esc) or a game controller, which also works on every screen:
  direction pad to move, A to press, B to back out, shoulder buttons to change
  screen. While a mini game, story or visual novel is being played, the
  pad stays with it until you leave.
- **Menu**: drag the buttons down the side into any order you like. **Settings** sits
  at the bottom, and behind the cog wheel on the first screen.
- **Folders and order**: drag cards in the Card Maker or the Collection to
  reorder them, or onto a folder to file them. Cards take tags and a series.
4. **My Party**: keep several parties of up to six and choose which is active;
   drag parties to reorder them and characters to swap slots. Their combined Luck, Perception and Charisma
   improve your odds, sale prices and shop prices.
5. **Trader**: spend gold earned by playing. Five items are on sale each day.
6. **Characters**: open one to feed it (XP and levels) or give gifts (bond).
7. **Town**: build on the map, send characters on missions and harvest groves.
   Nothing uses real-time timers: the town moves when you press **End day**.
8. **Battle**: your party fights wild creatures, stage by stage. Elements matter,
   and town defense cuts the damage you take.
9. **Quests**: no timers, nothing expires.
10. **Prize Wheels**: spend gold on spins, with the odds shown, and claim one free
    reward a day.
11. **Backup**: save everything, pictures included, to one file. Or export just
    your cards (all of them, or the ones you tick in the Card Maker) and import
    one or several of those files into any profile, on this computer or another.

Only use pictures you have the right to use, especially if you share a backup.

## Stages

- [x] 1: card maker, swiper, collection, party
- [x] 2: items, daily trader, feeding, gifts, leveling
- [x] 3: quests and battles
- [x] 4: town, farms, missions
- [x] 5: prize wheels, daily rewards

## Tests

```bash
npm test
```

```bash
npm run test:app
```

## License

[REE Open Source License 2.0](LICENSE). Build things.
