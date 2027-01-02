# Playtest log

What the AI agents found while making the next build, what was fixed, and what came back broken. The build is
[released as C++ 0.4](https://github.com/theStyleWithin/Offline-waifu-lifu/releases/tag/native-v0.4.0) on 2027-01-02. Its code is on a work branch. All testing was simulated on Linux. This is a
record of one project, not a controlled study.

## The boards

The agents wrote to a live board while they worked. These are stills of its counts, all on the same scale,
oldest first. Numbers are the running totals at that time. Three stills were drawn afterwards from the
times on the board's entries; the third was drawn at the time. Some late checks were written to the agents'
own notes and not to the board, so the last still does not count them.

### 1. The first round

![Board after the first round](screens/board-1-first-round.png)

### 2. Sharing, editors and languages

![Board after sharing and editors](screens/board-2-sharing-and-editors.png)

### 3. 08:28 UTC, during the eject retests

![Board at 08:28](screens/board-3-overnight.png)

### 4. The candidate build

![Board at the candidate build](screens/board-4-candidate.png)

### 5. Export and eject everywhere, and a Windows pass

![Board after the export and Windows round](screens/board-5-export-eject-windows.png)

## Round 1: five teams play the C++ version

**Found:** delete confirmations that started on "Yes"; one button press doing two things; the cursor getting
stuck or landing somewhere unexpected; a stick press moving twice; small text and touch targets; games not
pausing when the window lost focus; slowdowns in very large saves; very large backups failing; damaged files
that could crash the game.

**Sent back by the testers:** a larger touch area was rejected twice, because a near miss could spend currency.
It was replaced by a short list of buttons that are safe to enlarge. A picture size limit was too strict and
was raised.

## Round 2: a replacement build

**Found:** the cursor could still land by itself on a button that acts at once; a heal button spent currency by
accident; a visual novel save could be overwritten without asking.

## Sharing stories without your characters

The author's rule: a friend's characters never travel in a shared story.

| What was tried | What happened |
|---|---|
| Replace character names with placeholders | Names that are ordinary words got through; titles such as "Dr." were replaced everywhere |
| Fix name handling | Held, with known limits: nicknames and unusual spellings |
| Share visual novel pictures and sounds, minus character pictures | **Rule broken:** character art reused as a background, voice clips and details hidden inside audio files still travelled |
| Share only what the author ticks | Held, but a crafted sound file could freeze the screen; fixed |

## Editors and languages

A beginner walkthrough led to plainer words and fewer choices on first view. A visual novel editor was added.
Menus were translated by machine into five languages, then a check was added that fails when screen text has
no translation.

## Eject, and never deleting the player's files

| Build | Found by trying to break it |
|---|---|
| First | A damaged save could lose a profile; deleting followed linked folders; two identical imports shared one save; one screen showed an error |
| Second | A player's picture in the game's folder could be deleted; a damaged character could vanish; a leftover file blocked ejecting; the screen error remained |
| Third | Some of the player's files in the game's folders could still be deleted; the screen error remained |
| Fourth | The deletion problems were fixed. A power cut at one exact moment can leave an extra "Recovered profile" behind |
| Fifth | The extra profile was fixed. Deleting and ejecting by clicking through the screens left the player's files in place |

Every one of these builds passed its automatic tests.

The screen error reported in the first three builds turned out to be **the tester's mistake**: its test script
skipped a step that the game always takes. The tester found this on the fourth build and said so.

## Preparing the candidate build

| Check | What happened |
|---|---|
| Full pass in German | Several questions and labels were still in English; fixed in all five languages |
| Automatic checks on GitHub | Failed on Windows: line endings in the language files, and mixed slashes when finding moved pictures |
| Desktop app test | Out of date with the new screens (choosing heroes, previewing a share, choosing zip); updated |
| Last run on the candidate | Button mashing with pad and touch: no crash, lost data or blocked screen. Simulated, no sign-off |
| Compiling | Linux, Windows, Switch and PS4 all build. Only the Linux build has been played, in a simulator |

## Export, import and eject, and Windows

The author asked for all three on every story game and visual novel.

| What was found | What happened |
|---|---|
| Imported games offered eject but no export | Export and eject added to every row |
| Story games with your own pictures would not eject | Fixed; the pictures come back |
| The installed Windows version saved ejected files in a hidden folder | Now saved where they can be found, and the full path is shown |
| A finished story of your own came back locked | Fixed after the Steam Deck pass; checked by the automatic tests only |
| Windows files flagged by a few scanners | Checked and run under Wine; installer made plainer and given publisher details. New files not yet scanned |

## What we learned

- **Passing tests is not the same as safe.** The worst problems above got past the automatic tests and were
  found by an agent whose job was to break things.
- **Check the tester too.** An error was reported three times that the game did not have. A test that skips a
  step the real program takes can be as misleading as one that passes.
- **State the rules in plain words.** "Never delete the player's files" and "a friend's characters never
  travel" gave the testers something exact to attack.
- **Agents sharing one folder can trip each other.** One build failed to start because two changes were only
  half written. Builds for testers are now separate copies.
- **Check on more than one system.** Two faults only showed once the tests ran on Windows.
- **Plan for interruptions.** Usage limits cut agents off partway. Work saved to files could be resumed.
