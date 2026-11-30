# Design: Eliminate fix_images.js Monkey Patch

## Status
Proposed

## Context

`fix_images.js` is a 499-line IIFE monkey patch loaded after the main bundle. It duplicates and extends image-loading logic that already partially exists in `imageInterceptor.js`. Two parallel image-resolution systems create confusion, maintenance burden, and inconsistent behavior across platforms.

## Decision

Enrich `imageInterceptor.js` with the missing resolution strategies (PWA handle, Android native, MIME fix, stub GIF rejection, dedup), add global DOM observers in a new lightweight `image-observers.js`, and remove `fix_images.js`.

## Consequences

- Single image-resolution path across all platforms
- Eliminates monkey-patching of the imageLoader singleton
- PWA File System Access API + Android native fallback now first-class in imageInterceptor
- DOM error recovery, MutationObserver, and periodic scanning move to dedicated observer module
- Existing Electron path via `resourceManager.getResourceFile()` preserved unchanged
- CSS styling moves to stylesheet
