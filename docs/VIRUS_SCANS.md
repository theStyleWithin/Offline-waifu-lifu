# Virus scans

Every file offered for download can be checked before you run it. These are the scans done so far, on
[VirusTotal](https://www.virustotal.com), which runs a file past many antivirus engines at once.

## The next build

Code is being changed for the next build: a visual novel editor, ejecting, zip backups, languages and fixes.
**None of it has been scanned.** The results below are only for the exact files listed, by SHA-256. New files
will be scanned and added here.

## Scan results: C++ 0.4

| File | Version | Engines that flagged it | Scanned | SHA-256 |
|---|---|---|---|---|
| `OfflineWaifuLife-native-0.4-PS4.zip` | C++ 0.4, PS4 | 0 of 60 | 2026-12-31 | [`d789673c0fcc6e0f3b9627686236667b2d4b1142824c2d110db307c72f91c681`](https://www.virustotal.com/gui/file/d789673c0fcc6e0f3b9627686236667b2d4b1142824c2d110db307c72f91c681) |
| `OfflineWaifuLife-native-0.4-linux-x86_64.tar.gz` | C++ 0.4, Linux | 0 of 63 | 2026-12-31 | [`edc83f5d542d2dc771d861352b1cab2611a734e9bc3df0302581824a2a08e6dc`](https://www.virustotal.com/gui/file/edc83f5d542d2dc771d861352b1cab2611a734e9bc3df0302581824a2a08e6dc) |
| `OfflineWaifuLife-native-0.4-x86_64.AppImage` | C++ 0.4, Linux | 0 of 65 | 2026-12-31 | [`ade317ce871aa7d9441da8a32a61899b27c45166ba23e764a017d44381164bd7`](https://www.virustotal.com/gui/file/ade317ce871aa7d9441da8a32a61899b27c45166ba23e764a017d44381164bd7) |
| `OfflineWaifuLifeNative.nro` | C++ 0.4, Switch | 0 of 62 | 2026-12-31 | [`88c3426f9b8e15b8eb99862c9032153714ce2afe53c3c421b755eaf9754abcb7`](https://www.virustotal.com/gui/file/88c3426f9b8e15b8eb99862c9032153714ce2afe53c3c421b755eaf9754abcb7) |
| `OfflineWaifuLife-native-0.4-windows-setup.zip` | C++ 0.4, Windows, installer | 0 of 67 | 2026-12-31 | [`88fdcc2e803863a19ca88f69ca0f0853b21aefecbb97c4d9d49aeb070db767bc`](https://www.virustotal.com/gui/file/88fdcc2e803863a19ca88f69ca0f0853b21aefecbb97c4d9d49aeb070db767bc) |
| `OfflineWaifuLife-native-0.4-windows-portable.zip` | C++ 0.4, Windows, portable | 0 of 67 | 2026-12-31 | [`43ad4394218f7982292ba3fd7c252be161af02d0c5b2baf7009582af05204155`](https://www.virustotal.com/gui/file/43ad4394218f7982292ba3fd7c252be161af02d0c5b2baf7009582af05204155) |

## Scan results: C++ 0.2

| File | Version | Engines that flagged it | Scanned | SHA-256 |
|---|---|---|---|---|
| `OfflineWaifuLife-native-0.2-PS4.zip` | C++ 0.2, PS4 | 0 of 65 | 2026-12-31 | [`1060bfa046aaccc2764ced2b07cbba960e5457a610d56b96872ad524a8a8ed52`](https://www.virustotal.com/gui/file/1060bfa046aaccc2764ced2b07cbba960e5457a610d56b96872ad524a8a8ed52) |
| `OfflineWaifuLifeNative.nro` | C++ 0.2, Switch | 0 of 62 | 2026-12-31 | [`8b379ac4af6bb75efce1e5425b6749e6b092fa1b2c71ff17282f631ea0a928d5`](https://www.virustotal.com/gui/file/8b379ac4af6bb75efce1e5425b6749e6b092fa1b2c71ff17282f631ea0a928d5) |
| `OfflineWaifuLife-native-0.2-linux-x86_64.tar.gz` | C++ 0.2, Linux | 0 of 63 | 2026-12-31 | [`51f14095d2da579f7e8434c141b8e276aeb640ed4eefcc246e4e70de15ea54da`](https://www.virustotal.com/gui/file/51f14095d2da579f7e8434c141b8e276aeb640ed4eefcc246e4e70de15ea54da) |
| `OfflineWaifuLife-native-0.2-r2-x86_64.AppImage` | C++ 0.2, Linux | 0 of 65 | 2026-12-31 | [`e49ad3689c09eb1832ab519dad3db1bcfd16d7e6ab5be9b33872220d501ad8d7`](https://www.virustotal.com/gui/file/e49ad3689c09eb1832ab519dad3db1bcfd16d7e6ab5be9b33872220d501ad8d7) |

## Flagged builds

The first 0.2 Linux AppImage ([`b768e58d3821…`](https://www.virustotal.com/gui/file/b768e58d3821d49a7020682749567ff60c58a78555b5a19ce8b3a9d0fe21189c)) was flagged by 1 of 65 engines:
Microsoft, as `Trojan:Script/Wacatac.B!ml`, where `ml` marks a machine-learning guess. Its contents were checked: the
game program was byte for byte what a clean build of the source produces, it calls nothing that opens a network
connection or starts another program, the bundled libraries matched Ubuntu's packages, and the AppImage launcher
matched the official one. A false alarm is the likely explanation, but that build was replaced and is not offered.

## Not scanned on its own

Each PS4 package and Windows program here comes inside its scanned zip.

| File | SHA-256 |
|---|---|
| `OfflineWaifuLife-native-0.4-setup-x64.exe` (the file inside the 0.4 Windows setup zip) | `c5060c0620c0267cad69df5211d51fc0aa5c845f40f61e648181365cf6e9a7d5` |
| `OfflineWaifuLife-native-0.4-portable-x64.exe` (the file inside the 0.4 Windows portable zip) | `60fb8c5bb2301e8063e8fe0b99a5d6107cb956eac6ac335de6ac3a268968ec21` |
| `OfflineWaifuLife-native-0.4-PS4.pkg` (the file inside the 0.4 PS4 zip) | `e45e2483078bd08b487cbdca272f10739bf5334bd6aec93d4f93fa794f72c96d` |
| `OfflineWaifuLife-native-0.2-PS4.pkg` (the file inside the 0.2 PS4 zip) | `7ea49971055b120472282de5dddeacef864556d4125575661e1a094bd5aadd48` |

## Check your own download

Get the SHA-256 of the file you downloaded.

Linux:

```bash
sha256sum path/to/file
```

Windows (PowerShell):

```powershell
Get-FileHash path\to\file
```

If it matches a line above, you have the same file that line is about. You can also upload your copy to
VirusTotal yourself, or search it for the hash.

## What a scan does and does not tell you

A result of 0 means none of those engines recognised anything harmful on that date. It is good evidence,
not a guarantee. Antivirus engines are mostly made for Windows, macOS, Linux and Android, so they can
be expected to tell you less about Switch and PS4 program files. The source code is in this repository
if you would rather read it or build the game yourself.
