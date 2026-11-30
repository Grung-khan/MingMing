# Pasted Image Storage (P2c item 10)

Status: DONE (2026-10-24, commit `8b13f55` "image(paste): decode and
downscale pasted images in Rust"). Kept here for the original rationale and
the fallback rules.

## The problem it fixed
- `FileReader.readAsDataURL` produces ~1.37x file-size overhead.
- A 4 MB photo → >5 MB HTML row, which exceeds WebKit's 5 MiB SQLite quota
  per DB (the quota `helpers.js` already shows a banner for).

## What the implementation does
`resolveImageInsertSrc(file)` in `DatabaseReaderAdapter.js` is the single
entry point for every inserted/pasted image (toolbar upload, paste handler,
and the two editor paths). On Tauri it:

1. reads the `File` as an `ArrayBuffer`,
2. base64s it in JS chunks and calls `save_pasted_image { data, ext }`,
3. Rust (`commands.rs`) decodes the base64, and for `jpg`/`jpeg`/`png`
   downscales the long edge to `MAX_PASTED_LONG_EDGE` (1600 px) with
   Lanczos3 **only when the source is larger and the re-encode is smaller**
   than the original bytes,
4. writes the file under `local-databases/attachments/pasted-<ms>-<seq>.<ext>`,
5. returns `{ url: "mingming-local://attachments/<name>", size, width, height, resized }`.

The note/flashcard HTML stores that URL, not a data URL. The custom scheme
(`mingming-local://`) already streams the file, and the interceptor keeps the
Windows/Android `mingming-local.localhost` rewrite.

Web/PWA still falls back to the `FileReader` data URL — there is no Rust
there.

Tests: `src-tauri/tests/commands.rs` covers the processing half (downscale,
small-file no-op, non-resizable gif passthrough, empty payload error).
