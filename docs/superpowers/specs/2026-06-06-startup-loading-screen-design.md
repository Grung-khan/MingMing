# Startup Loading Screen Design

## Goal
- Show an immediate, polished startup loading screen while the precompiled app bundle initializes.
- Avoid the current blank startup state on Android, Electron, and web static runtime.

## Approved Visual Direction
- Use the revised orange `Study Energy` design.
- Background: warm orange-tinted light gradient using the app accent family.
- Card: centered rounded glass panel with soft orange shadow and subtle decorative shapes.
- Logo: `public/icon.png`, displayed full-bleed inside a squircle frame with clipped overflow.
- Wordmark: `MingMing` in the app header style, with first `Ming` in orange and second `Ming` in near-black.
- Message: `Getting your study resources ready`.
- Loading indicator: orange gradient progress bar plus small `Loading` status row.

## Architecture
- Implement the screen directly in `public/index.html` inside `#root` so it renders before `assets/index.js` starts.
- Keep it static and dependency-free: no external assets except `./icon.png`, no framework dependency, no network request.
- Use inline CSS in `index.html` near the existing startup/theme CSS so Android staging copies it with the rest of `public/`.
- Let React naturally replace the contents of `#root` when the bundle mounts.
- Do not add JavaScript removal logic or fade-out orchestration in the first implementation; the loader is plain initial `#root` content.

## Runtime Behavior
- The loading screen appears immediately when `public/index.html` is parsed.
- It remains visible until the app bundle renders into `#root`.
- It must not block existing patch scripts, service worker registration, native bridge initialization, or Android resource scanning.
- It must be responsive on phone screens and desktop windows.
- It must not show paths or technical startup details.

## Files To Change
- `public/index.html`: add startup loading markup/CSS inside `#root` and any small supporting style.
- `tests/electron/...`: add a source-level regression proving the startup loader exists, uses `./icon.png`, uses the split orange/black wordmark, and is placed inside `#root` before app boot.
- `docs/Files/File - index.html.md` or another relevant docs file if present; otherwise update the architecture/debug docs only if a non-obvious startup dependency is introduced.

## Testing
- Add a focused Electron source-level test for the loader markup and styling anchors.
- Run the focused test.
- Run adjacent Android-focused source tests if cache keys or startup patch ordering changes.
- Run `npm run android:apk:debug` because Android startup assets are staged from `public/`.

## Non-Goals
- Do not add a native Android splash-screen plugin.
- Do not edit the hashed React bundle.
- Do not introduce new images or generated assets.
- Do not add progress estimates tied to real startup work; the loader is visual feedback only.
