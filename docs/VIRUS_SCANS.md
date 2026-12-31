# Virus scans

Every file offered for download can be checked before you run it. These are the scans done so far, on
[VirusTotal](https://www.virustotal.com), which runs a file past many antivirus engines at once.

## Scan results

| File | Version | Engines that flagged it | Scanned | SHA-256 |
|---|---|---|---|---|
| `OfflineWaifuLife-native-0.1-PS4.zip` | C++ 0.1, PS4 | 0 of 63 | 2026-12-31 | [`d277fa9be2961f542a9c94b0125f416328dfb1c4fd15bc8a2194dbd11bc3206a`](https://www.virustotal.com/gui/file/d277fa9be2961f542a9c94b0125f416328dfb1c4fd15bc8a2194dbd11bc3206a) |

## Current C++ files, not scanned yet

| File | SHA-256 |
|---|---|
| `OfflineWaifuLifeNative.nro` | `8b379ac4af6bb75efce1e5425b6749e6b092fa1b2c71ff17282f631ea0a928d5` |
| `OfflineWaifuLife-native-0.2-PS4.zip` | `1060bfa046aaccc2764ced2b07cbba960e5457a610d56b96872ad524a8a8ed52` |
| `OfflineWaifuLife-native-0.2-PS4.pkg` | `7ea49971055b120472282de5dddeacef864556d4125575661e1a094bd5aadd48` |
| `OfflineWaifuLife-native-0.2-x86_64.AppImage` | `b768e58d3821d49a7020682749567ff60c58a78555b5a19ce8b3a9d0fe21189c` |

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
