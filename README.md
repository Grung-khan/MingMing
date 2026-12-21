# MingMing

Your all-in-one study companion for medical exam preparation.

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=for-the-badge&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/mingmingapp)

MingMing is an offline-first medical study app for question banks, libraries and
flashcards. It ships no content of its own — you import your own SQLite databases.

This repository is the **source code**. Downloads, user documentation, release
notes and database schema docs live in
**[MingMing-releases](https://github.com/Grung-khan/MingMing-releases)**:

- [Latest releases](https://github.com/Grung-khan/MingMing-releases/releases)
- [User guide](https://github.com/Grung-khan/MingMing-releases#readme)
- [Database schema docs](https://github.com/Grung-khan/MingMing-releases/tree/master/docs)
  (qbank, article, flashcard, Lexi, UpToDate, VisualDX)

## Contents

- [Using MingMing](#using-mingming)
- [Requirements](#requirements)
- [Getting started](#getting-started)
- [Building](#building)
- [Tests](#tests)
- [Project layout](#project-layout)
- [Releasing](#releasing)
- [License](#license)

## Using MingMing

1. Install a release for Windows, Linux or Android, or open the PWA. The
   download table is in the releases repo.
2. In the app, open **Settings → Import Database** and pick a resource ZIP
   (`.db` / `.sqlite` / `.sqlite3` / `.bin` files are also accepted by the web build).
3. Open the imported resource under **Qbanks**, **Libraries** or **Flashcards**.

A ZIP should contain one top-level folder with the database, optional `media/`,
and ideally a `manifest.json` plus `icon.png` (display name, publisher, version,
tags, icon). Without a manifest the resource still imports, but gets a generic
name and no attribution.

All user data stays on the device. The only network calls are the optional
Gemini AI features (your own API key), the startup update check, and the
opt-in online sources described below.

### Online sources (optional)

Settings → AI → **Online sources (NCBI)** is the opt-in switch for PubMed and
PubMed Central searches. It is off by default and available only in the
desktop or mobile app; the browser build cannot reach NCBI. The confined NCBI
layer sends only search terms and public article ids (PMID / PMCID), plus the
tool name, app version and a project contact email, to NCBI (US) - no API key,
no account identity, and nothing from your libraries, files, notes or chat
history. Local library grounding keeps working alongside it. Do not search for
patient identifiers. Both the reader AI chat and the question-bank AI tab
expose these tools; the switch is re-read while a chat is open, so changing it
applies without a restart.

## Requirements

Common to all builds:

- **Node.js 22+** and npm
- **Rust stable** (`rustup`)
- **WASM tooling** for the browser database worker (built automatically by `npm run dev`):
  - `rustup target add wasm32-unknown-unknown`
  - `cargo install wasm-bindgen-cli`

Desktop:

- **Linux**: `libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev`
- **Windows**: WebView2 (preinstalled on Windows 10/11) and the MSVC build tools.
  When cross-building from Linux: `cargo install cargo-xwin` and
  `rustup target add x86_64-pc-windows-msvc`.

Android:

- Android SDK + NDK and JDK 17
- `rustup target add aarch64-linux-android armv7-linux-androideabi`

## Getting started

```bash
git clone https://github.com/Grung-khan/MingMing.git
cd MingMing
npm install

npm run dev        # web/PWA-mode dev server at http://localhost:5123
npm run tauri:dev  # desktop app with devtools
```

**Where content databases are read from** — the two dev commands use different sources:

- `npm run dev` runs the **web/PWA build**. The Vite dev server scans
  `public/local-databases/` and serves it over HTTP, so database folders placed
  there appear in the app. Databases imported through the UI are stored in
  browser storage (OPFS, with an IndexedDB fallback).
- `npm run tauri:dev` runs the **native app**. It reads the OS app-data directory:
  `~/.local/share/MingMing/local-databases/` on Linux,
  `%APPDATA%\MingMing\local-databases\` on Windows, or the app's external files
  directory on Android. `public/local-databases/` is not used by the native build.

`npm run dev` is the fastest way to test UI changes. Use `npm run tauri:dev` when
you need native filesystem access (ZIP import, local database discovery) or Tauri IPC.

## Building

| Command | Output |
|---|---|
| `npm run tauri:build` | Desktop bundle for the host platform |
| `npm run tauri:build:win` | Windows NSIS installer (cross-build via cargo-xwin) |
| `npm run tauri:build:linux` | Linux deb + rpm for the host architecture (x86_64 on an amd64 machine) |
| `npm run tauri:build:linux:arm64` | Linux arm64 deb + rpm (cross-build) |
| `npm run tauri:android:build` | Android APK/AAB |
| `npm run build:pwa` | Static PWA in `dist/pwa/` |

Bundles land under `src-tauri/target/release/bundle/`. See `RELEASE.md` for the
full release checklist, Android signing and the arm64 sysroot setup.

## Tests

```bash
npm run test:electron   # node --test tests/electron/*.test.cjs
npm run gate            # syntax + export/import/mapDeps checks + Tauri lint + tests
```

Run `npm run gate` before opening a PR. The suite is source-level checking; for
runtime behaviour, drive the app (`npm run dev` or `npm run tauri:dev`).

## Project layout

| Path | Contents |
|---|---|
| `public/assets/` | Renderer source: app modules, UI, adapters, CSS |
| `public/` | `index.html`, static assets and dev content |
| `src-tauri/` | Rust backend, Tauri config and IPC commands |
| `wasm/` | Shared Rust crates used by the browser database worker |
| `scripts/` | Vendor/build/version/release tooling |
| `docs/` | Internal architecture and development notes |
| `tests/electron/` | Node test-runner suite (name kept from the Electron era) |

## Releasing

Releases are built and published by `.github/workflows/release.yml` when a `v*`
tag is pushed (or via `workflow_dispatch`), and are published to
**[MingMing-releases](https://github.com/Grung-khan/MingMing-releases)**:

```bash
npm run version:bump:patch
# update CHANGELOG.md
git add -A && git commit -m "Release vX.Y.Z"
git tag vX.Y.Z
git push origin master vX.Y.Z
```

## License

[GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0).

MingMing is an independent study tool. It is **not affiliated with, endorsed
by, or sponsored by** any publisher, exam board, or educational institution
(including, but not limited to, NBME, AMBOSS, UWorld, UpToDate, Lexicomp,
AccessMedicine, or VisualDx). Product and company names are used only to
describe the interface style a screen resembles, or as internal function and
component names in the code. They do not indicate compatibility with any
publisher's database: MingMing defines its own schema, and user-supplied
resources must follow it. Names may be changed if a rights holder requires it.
MingMing ships no content of its own; question banks, libraries and flashcard
decks are supplied by the user, who is responsible for ensuring they have the
right to use them.

Third-party icon and asset credits: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
