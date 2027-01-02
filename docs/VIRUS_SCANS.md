# Virus scans

Every file offered for download can be checked before you run it. These are the scans done so far, on
[VirusTotal](https://www.virustotal.com), which runs a file past many antivirus engines at once.

## 0.4.1 (experimental)

Scanned 2027-01-02. These are the builds for [release 0.4.1](https://github.com/theStyleWithin/Offline-waifu-lifu/releases/tag/v0.4.1), which adds a resizable window and a pick
list fix. **Every desktop file is flagged.** Microsoft's flags are `Wacatac.B!ml`, a
machine-learning guess. False alarms are likely, but this is **not confirmed**.

| File | Flagged by | SHA-256 |
|---|---|---|
| `OfflineWaifuLife-0.4-x86_64.AppImage` | **1 of 64** (Microsoft) | [`125f7b62ca8a84a35fe6cbe2fbfe9aa0e1dba784a01db50fb9a3b290008d762f`](https://www.virustotal.com/gui/file/125f7b62ca8a84a35fe6cbe2fbfe9aa0e1dba784a01db50fb9a3b290008d762f) |
| `OfflineWaifuLife-native-0.4-setup-x64.exe` | **3 of 70** (Microsoft, SecureAge, Trapmine) | [`2070ca6ec71faf0999285f6d61de73950b72966213978c9bee1139e515b68ba8`](https://www.virustotal.com/gui/file/2070ca6ec71faf0999285f6d61de73950b72966213978c9bee1139e515b68ba8) |
| `OfflineWaifuLife-native-0.4-portable-x64.exe` | **2 of 69** (Microsoft, SecureAge) | [`06b84efac442fcd1e78a0d016d8f31cda2fda7a60376a8e53fa53358d0c0bb22`](https://www.virustotal.com/gui/file/06b84efac442fcd1e78a0d016d8f31cda2fda7a60376a8e53fa53358d0c0bb22) |
| `OfflineWaifuLife-rust-0.4-x86_64.AppImage` | **1 of 65** (Microsoft) | [`f3896054288b0e33d994718489b89953062cddf11d19306ee5b11133df1f8740`](https://www.virustotal.com/gui/file/f3896054288b0e33d994718489b89953062cddf11d19306ee5b11133df1f8740) |
| `OfflineWaifuLife-rust-0.4-setup-x64.exe` | **2 of 70** (Microsoft, Trapmine) | [`3d5dae093747f3d619a1c11e2f999758c392eac70fcb02e4795c08e172c86017`](https://www.virustotal.com/gui/file/3d5dae093747f3d619a1c11e2f999758c392eac70fcb02e4795c08e172c86017) |
| `OfflineWaifuLife-rust-0.4-portable-x64.exe` | **3 of 70** (Microsoft, SecureAge, Skyhigh) | [`4c379367daaca7eb06560cdd96f7ba50f36d182df8eef2461de603fd348f83d9`](https://www.virustotal.com/gui/file/4c379367daaca7eb06560cdd96f7ba50f36d182df8eef2461de603fd348f83d9) |
| `OfflineWaifuLifeNative.nro` | 0 of 62 | [`09839d12ab33bc2c47f2f36e786026d59f713c5e501b04178ccd8fecf5158596`](https://www.virustotal.com/gui/file/09839d12ab33bc2c47f2f36e786026d59f713c5e501b04178ccd8fecf5158596) |
| `IV0000-OWLN00001_00-OFFLINEWAIFULIFE.pkg` | 0 of 62 | [`78558b57a906a1c2fbd3df62fadea934161fa545e36f22fda277ea84e9a265ee`](https://www.virustotal.com/gui/file/78558b57a906a1c2fbd3df62fadea934161fa545e36f22fda277ea84e9a265ee) |

The Rust AppImage had no flags before this rebuild and one after it.

## Narrowing tests: which part draws the flag?

2027-01-02. Pieces of the Rust 0.4.1 Linux build scanned on their own, and an empty window built and packaged the
same way with no game in it. The flag on both pieces is Microsoft's `Trojan:Script/Wacatac.B!ml`.

| What was scanned | Flagged by | SHA-256 |
|---|---|---|
| Empty window, Windows `.exe` | 0 of 70 | [`5b688373a1b405cef564fdbf4c56dfe89b3b308c9766aa64385885f85d4e1f23`](https://www.virustotal.com/gui/file/5b688373a1b405cef564fdbf4c56dfe89b3b308c9766aa64385885f85d4e1f23) |
| Empty window, AppImage | 0 of 65 | [`b1b7294618516eb004d175101290007803f1ed74e7f380556975f56aa5b4f1ea`](https://www.virustotal.com/gui/file/b1b7294618516eb004d175101290007803f1ed74e7f380556975f56aa5b4f1ea) |
| Rust game program alone (Linux) | **1 of 65** (Microsoft) | [`811fc8bbded1f4be99082b6c4f4e09c026fc42d312266be1172c51cd622162b9`](https://www.virustotal.com/gui/file/811fc8bbded1f4be99082b6c4f4e09c026fc42d312266be1172c51cd622162b9) |
| `rules.js` alone, the whole script | **1 of 62** (Microsoft) | [`625933a62fd6addadabdf497af6d779625845003213bc6627e91ab758d56952f`](https://www.virustotal.com/gui/file/625933a62fd6addadabdf497af6d779625845003213bc6627e91ab758d56952f) |
| `rules.js`, first half | 0 of 62 | [`61ffe77aa0d875b2efc08439d6c05b2c1ca20b63c4c35c8f20e8787ef92c8ef7`](https://www.virustotal.com/gui/file/61ffe77aa0d875b2efc08439d6c05b2c1ca20b63c4c35c8f20e8787ef92c8ef7) |
| `rules.js`, second half | 0 of 62 | [`0c07230b46cf84de866d15f7b63e513397a6cf1505a2aa86438b64822d3dea61`](https://www.virustotal.com/gui/file/0c07230b46cf84de866d15f7b63e513397a6cf1505a2aa86438b64822d3dea61) |
| `vnimport.js` alone, the Sudo Make Art import | 0 of 61 | [`9a8112eb3dda70d79968ce01623a22d34e99b3265ebf92b2ee6196f6766d36fe`](https://www.virustotal.com/gui/file/9a8112eb3dda70d79968ce01623a22d34e99b3265ebf92b2ee6196f6766d36fe) |

What this shows: the empty window was not flagged, while the game program and the script were each flagged on
their own. Neither half of the script was flagged, so these tests did **not** find one part that sets it off.

## Without the visual novel

2027-01-02. Test builds with the visual novel and the Sudo Make Art import taken out of the code (not released).
Both are still flagged, by the same Microsoft `Trojan:Script/Wacatac.B!ml`, so removing them changed nothing here.

| Test build | Flagged by | SHA-256 |
|---|---|---|
| C++ AppImage | 1 of 62 | [`13f0da0c1ce6d692b0e5ad761ee2ebdc65e1e68ded3c39c0a9e95c270407a664`](https://www.virustotal.com/gui/file/13f0da0c1ce6d692b0e5ad761ee2ebdc65e1e68ded3c39c0a9e95c270407a664) |
| Rust AppImage | 1 of 65 | [`c16749f5b5c057dd97b45c9db246e93101e094dd553f8de8971c6bbce0207dd8`](https://www.virustotal.com/gui/file/c16749f5b5c057dd97b45c9db246e93101e094dd553f8de8971c6bbce0207dd8) |

## Rust 0.4 builds (experimental)

Scanned 2027-01-02. The same game rebuilt in Rust. These files are on [the release](https://github.com/theStyleWithin/Offline-waifu-lifu/releases/tag/native-v0.4.0).

| File | Engines that flagged it | SHA-256 |
|---|---|---|
| `OfflineWaifuLife-rust-0.4-x86_64.AppImage` | 0 of 64 | [`9e765ea51d4bb68149d39438a3840340d74373effb710fb980c58378bc10c922`](https://www.virustotal.com/gui/file/9e765ea51d4bb68149d39438a3840340d74373effb710fb980c58378bc10c922) |
| `OfflineWaifuLife-rust-0.4-setup-x64.exe` | **1 of 69** | [`17de17078f69b77ed0b68730a67c164ae09c1c55f3b7031239e9d7f1a89f1920`](https://www.virustotal.com/gui/file/17de17078f69b77ed0b68730a67c164ae09c1c55f3b7031239e9d7f1a89f1920) |
| `OfflineWaifuLife-rust-0.4-portable-x64.exe` | **3 of 70** | [`81a8f95ecce9bf8b594e5ef3e93ac1a8f66588e3c036be4a7b96dd27a3f4b391`](https://www.virustotal.com/gui/file/81a8f95ecce9bf8b594e5ef3e93ac1a8f66588e3c036be4a7b96dd27a3f4b391) |

| File | Engine | What it reported |
|---|---|---|
| Installer | Trapmine | `Malicious.high.ml.score` |
| Portable | Microsoft | `Trojan:Win32/Wacatac.B!ml` |
| Portable | SecureAge | `Malicious` |
| Portable | Skyhigh (SWG) | `BehavesLike.Win64.Dropper.rh` |

The portable program carries its pictures, fonts and rules inside itself and writes them to a folder beside it
when it starts. That may be what the "dropper" label means, but it has **not been tested**. A false alarm is
likely for these flags, and it is not confirmed.

## C++ 0.4 as released

Built and scanned 2027-01-02 (UTC). These are the files on [the release](https://github.com/theStyleWithin/Offline-waifu-lifu/releases/tag/native-v0.4.0).
**The three desktop files are flagged.**

| File | Engines that flagged it | SHA-256 |
|---|---|---|
| `OfflineWaifuLife-0.4-x86_64.AppImage` | **1 of 65** | [`e03a1a8d43893b2591b5e37a13f650f0d775f21c07efe3129aecc03b167128c3`](https://www.virustotal.com/gui/file/e03a1a8d43893b2591b5e37a13f650f0d775f21c07efe3129aecc03b167128c3) |
| `OfflineWaifuLifeNative.nro` | 0 of 62 | [`6401adb222054c0fdd2a567a2e8f9845580c23de101f07b8940a69c4c36ed423`](https://www.virustotal.com/gui/file/6401adb222054c0fdd2a567a2e8f9845580c23de101f07b8940a69c4c36ed423) |
| `IV0000-OWLN00001_00-OFFLINEWAIFULIFE.pkg` | 0 of 62 | [`4e5b0ec935424ab816a9bbd97a4ae3f232d37ab4596edb8c7b17ca1dcec771a2`](https://www.virustotal.com/gui/file/4e5b0ec935424ab816a9bbd97a4ae3f232d37ab4596edb8c7b17ca1dcec771a2) |
| `OfflineWaifuLife-native-0.4-portable-x64.exe` | **2 of 67** | [`4ef297b6fc80985f654cbf9c4fa977d154e3244a8080634da372c4454193c99d`](https://www.virustotal.com/gui/file/4ef297b6fc80985f654cbf9c4fa977d154e3244a8080634da372c4454193c99d) |
| `OfflineWaifuLife-native-0.4-setup-x64.exe` | **3 of 70** | [`97f36c8fe2f5fd2e782598b3bf35e854bb340f9fe710023544fa8f5b39c0c2fa`](https://www.virustotal.com/gui/file/97f36c8fe2f5fd2e782598b3bf35e854bb340f9fe710023544fa8f5b39c0c2fa) |
| `1-linux-appimage.zip` | 0 of 66 (the zip holding the AppImage) | [`a0d4de1568da27239c51826fddebe0dce1027c872b00f5b37bc7d9509ec34179`](https://www.virustotal.com/gui/file/a0d4de1568da27239c51826fddebe0dce1027c872b00f5b37bc7d9509ec34179) |

### The flags

| File | Engine | What it reported |
|---|---|---|
| AppImage | Microsoft | `Trojan:Script/Wacatac.C!ml` |
| Portable | Microsoft | `Trojan:Win32/Wacatac.B!ml` |
| Portable | SecureAge | `Malicious` |
| Installer | Microsoft | `Trojan:Win32/Wacatac.B!ml` |
| Installer | SecureAge | `Malicious` |
| Installer | Trapmine | `Malicious.high.ml.score` |

Making the installer plainer and adding publisher details did not clear the Windows flags.

What was checked afterwards:

- **AppImage:** a fresh build from the source gave the same game program, byte for byte. The pictures and
  bundled libraries are the ones from the build. The launcher matches the AppImage project's, apart from the
  checksum field written into it. The game program itself calls nothing that opens a network connection or
  starts another program.
- **Windows installer:** unpacked, the game program and pictures inside are the build's own.

`ml` means a machine-learning guess. A false alarm is the likely explanation, but it is **not confirmed**, and
these checks cannot rule out a problem in the compiler or the libraries used.

## Earlier candidate, replaced

These files were replaced by the build above and cannot be downloaded from this project. Scanned 2027-01-01 and 02 (UTC).

| File | For | Engines that flagged it | SHA-256 |
|---|---|---|---|
| `OfflineWaifuLife-0.4-candidate-x86_64.AppImage` | Linux | 0 of 63 | [`f6f37e3a8560ea838c2804d52c5dfcce84c301592749789c69275719a333417a`](https://www.virustotal.com/gui/file/f6f37e3a8560ea838c2804d52c5dfcce84c301592749789c69275719a333417a) |
| `OfflineWaifuLifeNative.nro` | Switch | 0 of 62 | [`9de78cb0c4856b487a5da7a3b9f881d5be7d60a7abc30347f56a8c7ec609329e`](https://www.virustotal.com/gui/file/9de78cb0c4856b487a5da7a3b9f881d5be7d60a7abc30347f56a8c7ec609329e) |
| `ps4-candidate.zip` | PS4 | 0 of 64 | [`9c7da87a55a6ef3dab7e0c4cb5443e14f037e143dfe6d3266763b52d755052ea`](https://www.virustotal.com/gui/file/9c7da87a55a6ef3dab7e0c4cb5443e14f037e143dfe6d3266763b52d755052ea) |
| `OfflineWaifuLife-native-0.4-portable-x64.exe` | Windows, portable | **1 of 70** | [`78742b7aee6c6aa50b389183008ad05100bbc400b2e7c52a4d480f0ad2040880`](https://www.virustotal.com/gui/file/78742b7aee6c6aa50b389183008ad05100bbc400b2e7c52a4d480f0ad2040880) |
| `OfflineWaifuLife-native-0.4-setup-x64.exe` | Windows, installer | **3 of 69** | [`8ef1a6f27dd5be6af06451d68c912bd5995096c9cc38eda47af10db0407fd8bd`](https://www.virustotal.com/gui/file/8ef1a6f27dd5be6af06451d68c912bd5995096c9cc38eda47af10db0407fd8bd) |

The PS4 zip holds `IV0000-OWLN00001_00-OFFLINEWAIFULIFE.pkg`
(`e9b7815dc5d2d2731808b5e891a8a63e215fb2780704b10b619838ac09484462`), which was not scanned on its own.

### The Windows flags

| File | Engine | What it reported |
|---|---|---|
| Installer | Microsoft | `Trojan:Win32/Wacatac.C!ml` |
| Installer | Trapmine | `Malicious.high.ml.score` |
| Installer | SecureAge | `Malicious` |
| Portable | SecureAge | `Malicious` |

What was checked afterwards:

- The installer was unpacked. The program and pictures inside are the same as the build's.
- A fresh build from the same source gave Windows programs that differ from the scanned ones only in the
  build time and the file checksum that depends on it.
- The programs link to no networking library, and the game's own code does not open a connection or start
  another program.

`ml` means a machine-learning guess, and new programs without a signature are often flagged by one. A false
alarm is the likely explanation, but it is **not confirmed**, and the checks above cannot rule out a problem
in the compiler or the libraries used.

## Scan results: earlier C++ 0.4 builds, not released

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
