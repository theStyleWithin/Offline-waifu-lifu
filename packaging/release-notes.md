**An offline gacha game with no money in it.** No accounts, no tracking, nothing to buy. You start with no cards and make your own.

## What's new in 3.1

**Take your cards with you**
- **Export cards** saves the cards you made, with their pictures, to one `.owlcards` file. Export them all, or tick the ones you want.
- **Import cards** adds one or several of those files to any profile, on this computer or another. Cards you already have are skipped.
- Find both in the Card Maker and on the Backup screen.

**PS4 and Switch**
- Both console packages now carry 3.1. The Switch version draws its own keyboard for every text box.

**Updating:** your profiles, cards and town carry over. Saving a backup first is still a good idea.

## Installing on Switch

Unzip to the **top level** of your SD card, not inside another folder. You should end up with exactly this:

```
SD card
└── switch
    └── OfflineWaifuLife
        ├── OfflineWaifuLife.nro
        ├── chromium-full.ext4
        ├── programs.txt
        ├── card-art/
        └── Downloads/
```

Then hold **R** while starting an installed game, and open Offline Waifu Life from the Homebrew Menu.

- **Google opens instead of the game:** `programs.txt` is missing from the `OfflineWaifuLife` folder.
- **It says it cannot use `chromium-full.ext4`:** the files are in the wrong place, often one `switch` folder too deep.
- **Updating:** replace the files and keep the folder. `profile.ext4` in it holds your saves.

## Downloads

| System | Download |
| --- | --- |
| Any Linux | `.AppImage` |
| Debian, Ubuntu, Mint | `.deb` |
| Fedora, openSUSE | `.rpm` |
| Arch, CachyOS | `.pacman` |
| Other Linux | `.tar.gz` |
| Windows installer | `setup.exe` |
| Windows, no install | `portable.exe` |
| PS4 (homebrew) | `OfflineWaifuLife-PS4-v1.02.pkg` |
| Switch (homebrew) | `OfflineWaifuLife.zip` |

`x86_64`, `x64` or `amd64` is for ordinary PCs; `arm64` or `aarch64` is for ARM. Only the x86-64 Linux packages are tested by starting them.

Released under the [REE Open Source License 2.0](https://github.com/theStyleWithin/REE-Open-Source-License-REE-1.0-).

The Windows files are not code-signed, so Windows may warn before running them.
