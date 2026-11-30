# App Launch Performance

How long MingMing's boot actually takes, what the boot loader is doing, what was
already fixed, and what is still on the table.

Investigated 2026-11-08 on `webview`/Chromium via Playwright with CDP CPU and
network throttling, against (a) `npm run dev` on `:5123`, (b) a copy of
`public/` served by a plain static server, and (c) `build/staging/tauri-web`
(the minified production staging). Numbers below are medians-ish single runs —
treat ±10 % as noise.

---

## 1. Does the loader outlast the app load?

**No. It is exactly the load.** There is no minimum display time and no timer.

- `public/index.html` ships `#mm-boot-loader` inside `#root`.
- It is replaced when `createRoot(root).render(...)` commits in
  `public/assets/ui-components.js` (search `rootContainer`).
- That render runs in the `.finally()` of an async IIFE. The only `await` used
  to be `xe.getInfo()`, which resolved to the dead **Capacitor stub**
  (`{getPlatform, isNativePlatform, isPluginAvailable, Plugins}`) and threw
  synchronously — so it never delayed anything.
- The only `setTimeout` on the path is the 500 ms wait before a cache-clearing
  reload on a **version change**.
- Removing the loader does not make the app faster; it only shows a blank
  window instead of the card.

Measured loader visibility (rAF probe counting frames where the loader is in
the DOM):

| machine | first painted | removed |
|---|---|---|
| desktop, 1× CPU | 217 ms | 582 ms |
| 4× CPU | 412 ms | 1217 ms |
| 6× CPU | 559 ms | 1769 ms |
| 4× CPU + 10 Mbps | 1081 ms | 5433 ms |
| 6× CPU + 10 Mbps | 1053 ms | 6197 ms |

Before this work the loader was **static** — no keyframes touched
`#mm-boot-loader`; `.mm-boot-progress span` was a fixed 64 % bar. It read as a
stuck progress bar.

## 2. Where the time went (before the fixes)

Boot payload to first home paint: **42 requests, 6.0 MB decoded**

| item | decoded | why |
|---|---|---|
| `vendor.js` fetched **twice** | 3.42 MB | `modulepreload href="vendor.js?v=20260508d"` ≠ the specifier `index.js` imports (`./vendor.js`) → two URLs, two downloads, two compiles |
| `icon.png` | 1.24 MB | 1191×1191 PNG used by the boot card at ~92 px and as favicon |
| other JS (24 files) | 0.57 MB | unbundled static module graph, 25 total requests |
| CSS (6 files) | 0.12 MB | all render-blocking; the boot CSS lives in the last one |
| fonts (Inter + Merriweather) | 0.15 MB | Merriweather is only used below the fold |
| `images/svg/Flashcards.svg` | 0.29 MB | one icon, 286 KB of SVG |

CPU profile of a 10 s boot window: `vendor.js` self **431 ms**, V8
`(program)` (parse/compile + GC) **905 ms**, `logger.js outputToConsole`
**71 ms** (console formatting ran on every message, in release too).

`vendor.js` composition (esbuild metafile over `.vendor-build/vendor-entry.js`,
1 705 609 B minified):

| package | KiB | % |
|---|---|---|
| jspdf | 332 | 19.9 |
| recharts | 259 | 15.5 |
| html2canvas | 201 | 12.1 |
| react-dom | 128 | 7.7 |
| canvg | 81 | 4.9 |
| crypto-js | 69 | 4.1 |
| fast-png | 60 | 3.6 |
| core-js | 48 | 2.9 |
| pako | 42 | 2.5 |

**~1.0 MB (59 %) is the jsPDF + recharts stacks, and the only consumer of those
aliases is `qbank.js`** — a lazy screen (PDF export, analytics charts). Boot
paid for all of it because `vendor.js` is one static chunk.

## 3. What was changed (2026-11-08)

| change | file | measured effect |
|---|---|---|
| preload the exact `./assets/vendor.js` specifier | `public/index.html` | −1.39 s and −1.7 MB on 10 Mbps; ~0 on local disk |
| preload the `HomeScreen.js` chunk | `public/index.html` | removes the post-mount chunk round trip |
| resize `icon.png` 1191² → 416² (1.24 MB → 131 KB) | `public/icon.png` | part of the −0.78 s step below; manifest already declared 416×416 |
| version gate uses the injected `window.__APP_VERSION__`; key moved to `LS_KEYS.APP_VERSION` | `ui-components.js`, `constants.js` | the cache-bust branch can now actually fire on upgrade |
| indeterminate `mm-boot-sweep` animation + reduced-motion fallback | `mm-ui-legacy.css` | loader no longer looks stuck |
| console output only when `window.__MM_DEV__` (injected by the vite dev server) | `logger.js`, `vite.config.js` | ~70–100 ms of boot CPU in release |
| Home Suspense renders `LoadingScreen` instead of `null` | `ui-components.js` | no empty panel while the home chunk resolves |
| **Boot loader is now an overlay** that stays until the first route renders into `<main>` (observer + 15 s ceiling). It is a sibling of `#root`, so React cannot remove it on mount. | `index.html`, `bootstrap.js`, `mm-ui-legacy.css` | no "Loading Home" flash; loader tracks boot exactly, never longer |
| **`vendor.js` is split.** jsPDF + recharts stacks (~1 MB) moved to `vendor-heavy.js`, fetched only when `qbank.js` loads; `react` hoisted into a shared chunk. Boot bundle 1.7 MB → 353 KB. | `build-vendor.cjs`, `qbank.js` | −0.9 s on 10 Mbps; ~0.25 s local at 4× CPU |
| Merriweather moved to `fonts-serif.css`, injected on first use by the article reader. | `fonts.css`, `fonts-serif.css` | −97 KB / −1 RTT on the boot path |
| Logger buffer capped at 500 entries. | `logger.js` | bounds memory on long sessions |
| Dead `MM_sync_enabled` write removed. | `ui-components.js` | cleanup |

A/B, same conditions (4× CPU + 10 Mbps, static server):

| variant | loader removed | home ready | decoded |
|---|---|---|---|
| baseline | 5686 ms | 6028 ms | 6.00 MB |
| dedupe vendor preload | 4298 ms | 4641 ms | 4.29 MB |
| + home preload + 416² icon | 3519 ms | 3835 ms | 3.11 MB |
| + vendor split (experiment only) | 2594 ms | 2976 ms | 3.11 MB |

6× CPU + 10 Mbps: baseline 6197/6602 → with the shipped fixes ≈ 2000/2340.
Desktop, 1× CPU, staged build: 632 ms → home 725 ms (before: 688/762).

## 4. Done in the second pass (2026-11-08)

- **Split `vendor.js`** — `build-vendor.cjs` now emits `vendor.js` (core, 353 KB)
  + `vendor-heavy.js` (785 KB) with `splitting: true`, hoisting `react` into a
  shared chunk. `qbank.js` imports the heavy aliases from `./vendor-heavy.js`,
  so the chunk loads only on the Qbanks screen (verified: 0 heavy requests at
  boot, 1 on navigation). Alias parity is checked across both bundles.
- **Merriweather** moved off the boot path (`fonts-serif.css`, injected on first
  use by `ArticleMode.js` / `DatabaseReaderAdapter.js`).
- **Logger buffer** capped at 500 entries.
- **Dead `MM_sync_enabled` write** removed.

## 5. Still open

- **Bundle the module graph** (25 requests today). Tauri serves assets locally,
  so RTTs are near-zero; benefit is small and the change touches the whole build
  pipeline. Recommend only if a real bottleneck shows up on Android.
- **`Flashcards.svg`** is 286 KB for a 32 px icon (a traced illustration, not a
  raster). Replacing it needs a design pass; left as-is.

## 6. Explicitly rejected

- Inlining the boot CSS into `index.html`: +13 ms FCP, sample noise.
- Removing the boot loader: no speed gain, just a blank window.
- Adding an artificial minimum display time: the loader already tracks load 1:1.

## 7. Re-measuring

Static-server A/B (no repo edits): copy `public/` to two temp dirs, serve with
`python3 -m http.server`, and drive both from Playwright with
`Emulation.setCPUThrottlingRate` + `Network.emulateNetworkConditions`.

Marks to collect in an init script:

- `first-contentful-paint` from `PerformanceObserver({type:'paint'})`
- `loaderRemoved` — first mutation where `#mm-boot-loader` is gone
- `homeGreeting` — first mutation where `.mm-greeting` exists

Watch for the console-listener trap: attaching `page.on('console')` inflates the
logger's cost through CDP serialization.
