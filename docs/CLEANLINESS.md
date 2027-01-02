# App cleanliness: ideas for cleaner virus scans

A brainstorm, not a plan. Goal: downloads that scanners do not flag, without hiding anything from them.
Results are in [VIRUS_SCANS.md](VIRUS_SCANS.md).

## What we have seen (0.4 and 0.4.1)

- Switch and PS4 files: no flags.
- Windows and Linux files: 1 to 3 flags in 0.4.1. Microsoft flags all of them with a machine-learning guess (`!ml`).
- C++ and Rust both get flagged, so changing language did not fix it.
- A small rebuild can change a score: the Rust AppImage went from 0 flags to 1.
- Adding publisher details and changing installer settings did not clear the C++ Windows flags.

None of this proves why. No infection has been confirmed, and a false alarm is not confirmed either.

## Ideas to try

| Idea | Why it might help | Effort |
|---|---|---|
| Scan the pieces alone (game program, installer, AppImage launcher, bundled libraries) | Shows which part draws the flag. **Do this first** | Small |
| Windows portable as a zip folder | Nothing gets unpacked at startup; one engine calls the Rust portable a "dropper" | Small |
| Load pictures and fonts from memory instead of writing them out | Same reason, keeping a single file | Medium |
| A plain `.tar.gz` or zip for Linux beside the AppImage | Gives players a choice without the AppImage launcher | Small |
| Build on GitHub Actions, with build attestations | Anyone can check a file came from this source. It may not change scores | Medium |
| Build Windows files with Microsoft's compiler | Different, very common compiler output. Untested | Medium |
| Code signing | Gives the files a known publisher. Usually costs money; free options need checking | Large |

Reporting false alarms to vendors is possible. The owner has chosen not to for now.

## How to test an idea

1. Change one thing at a time.
2. Build twice from the same source and compare.
3. Scan the files themselves, not zips or links, and record the score, engine names and checksum.
4. Keep failures in the record too.
5. Release only the exact files that were scanned.

## Not doing

No packers, obfuscation or other tricks meant to slip past scanners. No hiding files in password-protected archives.

## Help

If you can work out what is tripping a scanner, please
[open an issue](https://github.com/theStyleWithin/Offline-waifu-lifu/issues).
