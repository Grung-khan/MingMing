# Linux Tauri UI Flicker — WebKitGTK dmabuf Renderer

**Status:** root cause confirmed 2026-10-06. Workaround intentionally NOT baked into build (decision recorded below).
**Recheck trigger:** see "Manual recheck" section — when Debian ships a newer `webkit2gtk-4.1`.

## Symptom

- UI flickers in the Tauri Linux app (sidebar open/close, tab/screen transitions, page content flash).
- Same build renders fine in Firefox and Brave on the same machine.
- Reproduced on a clean `2b1cd34` tree with no local changes → **not app code**.

## Root cause

WebKitGTK DMA-BUF renderer frame-sync bug in the system WebKit library.

- Debian 13.7 (trixie), system `webkit2gtk-4.1` / `libwebkit2gtk-4.1-0` version **2.54.0-1~deb13u2**.
- WebKitGTK ≥ 2.42 shares frame buffers via dmabuf (zero-copy direct scanout) for lower latency.
- Frame synchronization in this build duplicates/reorders animation frames → visible flicker on opacity/transform animations.
- Firefox/Brave unaffected because they use their own compositors (Gecko / Chromium) and never touch WebKitGTK.
- Tauri on Linux always uses WebKitGTK → only Tauri Linux builds are affected. The library is a system dependency (not bundled by deb/rpm), so each user's flicker depends on their installed WebKitGTK version.

## Verification (2026-10-06)

```bash
npm run tauri:dev                                       # flicker present
WEBKIT_DISABLE_DMABUF_RENDERER=1 npm run tauri:dev      # flicker gone
```

The env var forces WebKitGTK onto the legacy buffer-copy compositing path, which renders correctly.

## Tradeoff of disabling dmabuf

- Cost: one extra CPU-side buffer copy per frame instead of zero-copy GPU handoff → a few percent CPU/GPU, slightly higher power draw on animation/video-heavy content. Hardware video decode still works.
- For this app (DOM content: articles, flashcards, sidebar transitions) the copy cost is negligible.
- The workaround is widespread (GNOME Web, Electron apps, several distro patches disable dmabuf for the same class of bug).

## Decision (2026-10-06)

**Do not** set `WEBKIT_DISABLE_DMABUF_RENDERER` in the build for now. Dev/testing workaround only:

```bash
WEBKIT_DISABLE_DMABUF_RENDERER=1 npm run tauri:dev
```

If the recheck below still flickers on a newer WebKitGTK, wire the fix into the binary instead — Linux-only, in `src-tauri` `main()` before window/webview creation:

```rust
#[cfg(target_os = "linux")]
std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
```

(WebKitGTK reads the env var at library init, so setting it before the first window is created takes effect.)

## Manual recheck — scheduled on WebKitGTK update

Trigger: Debian packages `webkit2gtk-4.1` **newer than 2.54.0** (upstream dmabuf sync fix expected in a later WebKitGTK release).

Check current version:

```bash
dpkg -l | grep webkit2gtk-4.1
```

Recheck steps when version changes:

1. `npm run tauri:dev` **without** any env var.
2. Open/close sidebar, switch tabs, navigate screens — watch for flicker.
3. No flicker → mark this doc RESOLVED (upstream fixed) and delete the workaround note.
4. Still flickers → apply the Rust env-var fix above and keep this doc.
