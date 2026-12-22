# Flathub handoff

The author does not maintain a Flathub package and will not. Anyone who wants
to publish one and look after it may try, subject to the license question below.

## Read this first

Flathub's [Generative AI policy](https://docs.flathub.org/docs/for-app-authors/requirements#generative-ai-policy):

- **The manifest must be written by a person.** AI-written or AI-assisted
  manifests are not allowed, even if disclosed. That is why there is none here.
- AI tools must not open the submission or write its messages or replies.
- **This application was written with an AI coding assistant**: the game code,
  tests, icon, desktop file, metainfo and these notes. You have to disclose that
  when you submit. Reviewers may reject the app for it.

## Still missing

- A license. There is none yet, so nobody may redistribute the game. Ask the author.
- The GitHub repository must be public.
- Tagged releases and some history. Flathub usually refuses brand new apps.
- Screenshots in the metainfo.

## Facts you need

| | |
|---|---|
| App ID | `io.github.theStyleWithin.Offline_waifu_lifu` |
| Source | https://github.com/theStyleWithin/Offline-waifu-lifu |
| Stack | Electron, plain JavaScript, no runtime npm dependencies |
| Build | `npm ci`, then `npx electron-builder --linux dir` (must run offline on Flathub) |
| Output | `dist/linux-unpacked/`, program `offline-waifu-life` |
| Desktop, metainfo | `packaging/linux/` |
| Icons | `build/icons/`, `build/icon.svg` |
| Network | none needed: do not share the network |
| Display | Wayland, with X11 fallback, and GPU access |
| Files | pictures and backups go through the file chooser, so no home access |
| Saves | the app's own config folder |
