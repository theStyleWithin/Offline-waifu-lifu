# Testing, and making a game with AI

This project is also meant as an example of building a game with AI agents carefully, as a craft. The author
decides what the game is, what it must never do and when it is ready. AI agents write code, play it through
scripts, try to break it, and report what they find, including when they got it wrong.

What has helped:

- **Rules stated plainly by the author**, then tested. For example: a friend's characters never travel in a
  shared story, and the game never deletes the player's own files.
- **Testers who do not write the fixes.** A separate tester checks each fix and can send it back.
- **Trying to break it.** Several problems passed the ordinary tests and were only found by an agent
  that set out to lose data or leak a name.
- **Saying what was not tested.** Simulated input is not a person holding a controller.

The features below are in [C++ 0.4](https://github.com/theStyleWithin/Offline-waifu-lifu/releases/tag/native-v0.4.0). Their code is [on a work branch](https://github.com/theStyleWithin/Offline-waifu-lifu/tree/588d6845a55a4bd13080be7cf77ad46647f98dbb), not in the main branch.

## How to run the checks

These work on the code in the main branch today.

Rules, saves and language files (no window needed):

```bash
npm test
```

The C++ game, built and driven by a script without a screen:

```bash
cd native && ./build.sh pc
```

```bash
OWL_DATA=/tmp/owl-test OWL_SCRIPT=script.txt SDL_VIDEODRIVER=dummy SDL_RENDER_DRIVER=software out/pc/offline-waifu-life
```

A script has one command a line: `.` (wait a frame), `up` `down` `left` `right`, `a` `b` `l` `r` `x` `y` `start`,
`tap X Y`, `type TEXT`, `shot FILE.bmp`, `where`, `quit`. Use a throwaway data folder, never your own saves.

A round by round record is in [`PLAYTEST_LOG.md`](PLAYTEST_LOG.md).

## The playtest team

Testers find problems, finetuners fix them, testers check the fixes, and team leads report back.
Teams: Steam Deck, input conflicts, button mapping, speed and size, and virus hunters.

![Team roles](screens/playtest-team-tree.png)

## What has been tested

All of it simulated on Linux. **No real Steam Deck, controller, touch screen or console has been used.**

| Area | Result |
|---|---|
| Controller, keyboard and touch, including button mashing | Passing |
| Story games and visual novels: build, play, save, share, import | Passing in normal use |
| Visual novel editor | Passing in normal use |
| Shared files leaving out your characters and names | Passing, with the limits below |
| Zip backups, profile eject and return, cartridge eject and insert | Passing in normal use |
| **Damaged or unusual situations around eject and delete** | **Failed three times; deletion fixes held on the fourth try** |

## Open items (back up before trusting it with real saves)

- The file deletion problems were fixed, and deleting and ejecting were checked by clicking through the
  screens of the C++ game. Cartridge eject was not clicked through.
- As a precaution, keep your own files out of the game's folders.
- On Windows and Switch the game cannot force a folder to disk, so a power cut during a profile eject
  still carries some risk there.
- The swapped-cartridge check will not stop a deliberately forged file.

A rule for the game: the game never deletes, moves or changes the player's own files or folders.

## Known limits

- The export preview cannot recognise nicknames it was not told about, edited copies of character art,
  or unmarked voice clips. Check it before sharing.
- Translations are machine made and not checked by native speakers. Not every screen has been looked at.
- Japanese and similar scripts need your own font file.

## Not tested at all

- Most new screens in the desktop (Electron) window. Its automatic test passes.
- Nothing has run on real Windows, a Switch or a PS4. The Windows builds were run under Wine, a
  compatibility layer on Linux.
