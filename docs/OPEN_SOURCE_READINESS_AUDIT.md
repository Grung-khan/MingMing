# Open-source readiness audit (deep dive, 2026-11-20)

Follow-up to `docs/OPEN_SOURCE_PUBLISHER_TARGETING_AUDIT.md` (R1–R10, v0.14.10).
That doc covered publisher-targeting *runtime logic*. This one covers the
remaining things that could (a) read as copyright/trademark/trade-dress
infringement by a publisher or (b) block a clean public release.

Ground rules (carried over): the app ships **code only** — resources are
user-supplied and never distributed. Interop with a publisher's DB schema is
legitimate; copying their assets, UI chrome, or content is not. Legal
determination is separate; this is an engineering risk list.

## Summary

- **HIGH:** 4 items (one is a real copied asset; one is screenshots with
  verbatim question content; one is a script that brands archives with
  publisher logos; one is git history containing the above).
- **MED:** 8 items (self-incriminating "strictly mirror" wording, a copied
  CSS comment, hardcoded brand strings in data paths, remote font import,
  license/attribution gaps for bundled third-party assets, no LICENSE).
- **LOW / hygiene:** ~12 items (personal paths, tracked .pyc, stale PWA
  manifest, missing community files, etc.).

## HIGH risk

### H1. `public/images/hammer.png` (+ `hammer 2.png`) — copied publisher asset
- Used as the QBank difficulty "hammer" indicator (`qbank.js` ~16195,
  `images/hammer.png`), listed in `UI_ICON_NAMES` sets in
  `image-observers.js`/`imageInterceptor.js`.
- UWorld's difficulty meter is a hammer pictogram. This is a direct copy
  of a publisher's graphical element.
- **Fix:** replace with the lucide `Hammer` icon (already available via
  `vendor.js`), delete both PNGs, and add `hammer*.png` to `.gitignore`.
  Must also be purged from git history (see H4).

### H2. `docs/Screenshots/` — verbatim copyrighted question content
- 13 PNG/JPG files (PC + Android) show full UWorld/AMBOSS question stems,
  answer choices, explanations, and publisher UI, including the 4-hammer
  difficulty icon.
- **Fix:** delete the directory from the working tree **and** from git
  history. Replace any needed README/docs visuals with generic UI
  screenshots that contain no question text.

### H3. `scripts/embed_qbank_manifests.py` — brands archives with publisher logos
- `ICON_MAP` maps publisher tokens (`uworld`, `amboss`, `nbme`, `bmj`,
  `emedici`, `mehlman`, `passmedicine`, …) to logo files (`uworld.png`,
  `amboss.png`, `nbme.jpg`, `bmjonexam.jpg`, …) and embeds them into
  user archives as `icon.png`. Also hardcodes
  `/home/abrarahmad/Projects/MingMing/...` paths.
- Even though the script is dev-only, shipping it signals (and automates)
  publisher branding of content, and the personal paths leak.
- **Fix:** move the whole script + `ICONS_DIR` publisher logos out of the
  public repo (private tooling), or replace the map with a single generic
  app icon. Remove the `.pyc` (see L1).

### H4. Git history contains H1/H2 (+ publisher-named commits)
- Both H1 and H2 are already committed, so a public push exposes them.
- **Fix:** before making the repo public, run `git filter-repo` to purge
  `docs/Screenshots/`, `public/images/hammer.png`,
  `public/images/hammer 2.png`, `scripts/__pycache__/`, and any
  `public/icons/icon-*.svg` you do not want public. Rewrite tags if
  needed. This is destructive — coordinate with the release flow.

## MEDIUM risk

### M1. Self-incriminating trade-dress wording
- `AGENTS.md` and `ROADMAP.md`: "UWorld/NBME and AMBOSS skins must
  **strictly mirror the publisher's interface**".
- `public/assets/medical-content.css:3`: "EXACT UWorld Medical Library
  styling".
- These are admissions of trade-dress mimicry, in a public file.
- **Fix:** reword to "exam-style layout" / "article styling" without the
  "mirror/exact" framing. (Does not change behaviour.)

### M2. Hardcoded publisher product strings in live data paths
- `public/assets/qbank.js`: `question_bank: "AMBOSS Step 1 2024"` (two
  sites) and `platform: platform || "amboss"` defaults, plus fallback
  paths `/databases/qbanks/Amboss -Step1/media-e/…` (two sites).
- `platform || "amboss"` is also used for highlight sync (`useHighlightSync`).
- These are wrong data (every bank labelled "AMBOSS Step 1 2024") and a
  brand string in shipped code.
- **Fix:** use `resolvedBankName` / the resolved platform; neutral fallback
  path (`media-e/` relative) instead of a publisher folder name.

### M3. Runtime network call contradicting the "offline" claim
- `qbank.js` ~3588 injects
  `@import url('https://fonts.googleapis.com/css2?family=Lato:…')`
  for the AMBOSS skin. This is a Google Fonts fetch on every AMBOSS
  session, plus a CDN dependency.
- **Fix:** bundle Lato (OFL) like Inter/Merriweather, or fall back to
  system fonts. Update README's "only network calls" sentence if any
  remote fetch remains (also `cdnjs.cloudflare.com` pdfobject, if still
  used).

### M4. No LICENSE / license metadata
- No `LICENSE` file; `package.json` and `Cargo.toml` have no `license`
  field. Without a license the code is "all rights reserved" by default,
  which defeats open-sourcing.
- **Fix:** choose a license (MIT/Apache-2.0/GPL-3.0/AGPL-3.0) and add
  `LICENSE`, plus `license`/`repository`/`homepage`/`bugs` to
  `package.json` and `Cargo.toml`.

### M5. Third-party asset licensing not documented
- Fonts `Inter`/`Merriweather` (OFL) — license text not shipped.
- `public/images/svg/Qbanks.svg` — SVG Repo (license varies per icon;
  check the specific icon's license).
- `public/images/svg/Flashcards.svg` — traced raster, origin unknown.
- `public/images/svg/Libraries.svg` — Streamline HQ icon (CC BY 4.0
  attribution required, or a Streamline license).
- `src-tauri/vendor/wry` (patched) — MIT/Apache-2.0, license files
  present; keep them and note the patch in THIRD_PARTY_NOTICES.
- `public/assets/vendor.js` re-exports lucide icons etc. — must keep
  their licenses.
- **Fix:** add `THIRD_PARTY_NOTICES.md` listing each asset, its source
  and license, and ship the OFL text for the fonts. Verify/replace any
  asset whose license is unclear.

### M6. "NBME reference ranges" label + factual table
- `SERUM_LABS_DATA` + modal title "Laboratory Values — NBME reference
  ranges with SI intervals" (`qbank.js` ~7947).
- The ranges are facts (low copyright risk) but the label attributes them
  to NBME.
- **Fix:** neutralise the label ("Reference ranges with SI intervals")
  and keep the data; or move the table into a user-supplied file.

### M7. `crossBankAnalysisService.js` `EXAM_DISPLAY_NAMES`
- Maps `amboss/uworld/nbme/…` to brand display strings used in charts.
- Nominative but avoidable. **Fix:** drive labels from `manifest.publisher`
  / a neutral map; keep the platform keys internally.

### M8. Telegram group link in the app sidebar
- `ui-components.js` `TELEGRAM_URL = "https://t.me/mingming_khan"` with a
  "Join Telegram Group" button.
- If that channel distributes publisher DBs, shipping the link is a
  contributory-infringement signal in a public repo/app.
- **Fix:** verify the channel's content; if it distributes third-party
  content, remove the link (and the "Download Qbanks" affordance) before
  release.

## LOW / hygiene

### L1. Tracked build junk / personal paths
- `scripts/__pycache__/prune-localstorage-quota.cpython-313.pyc` tracked.
- `scripts/pngpeek.py` (personal Pictures path), `scripts/shot.cjs`,
  `scripts/dump-bindings.cjs`, `scripts/interior-rename.cjs`,
  `scripts/prune-localstorage-quota.py`, `scripts/embed_qbank_manifests.py`
  (personal `/home/abrarahmad/...` paths).
- `.opencode/opencode.json` tracked with an absolute personal path.
- `ROADMAP.md` references `/home/abrarahmad/Pictures/…`.
- **Fix:** delete the personal one-offs or move them to a private
  `scripts/dev/` (gitignored), remove the `.pyc`, and scrub personal
  paths from tracked files.

### L2. `src-tauri/gen/` tracked despite `.gitignore`
- 22 generated files under `src-tauri/gen/android/…` are committed even
  though `src-tauri/gen/` is gitignored.
- **Fix:** `git rm -r --cached src-tauri/gen` and rely on codegen.

### L3. Stale PWA manifest copy
- `public/manifest.webmanifest` describes the app as a "microbiology"
  platform with `/quiz` and `/study` shortcuts that do not exist.
- **Fix:** rewrite the description/shortcuts for the real app.

### L4. Broken/missing PWA icon references
- `index.html`, `browserconfig.xml`, `manifest.json` reference
  `icon-152x152.svg`, `icon-192x192.svg`, `icon-256x256.svg`, …
  several of which were deleted from the working tree.
- **Fix:** regenerate the icon set or trim the references.

### L5. No community / security files
- Missing `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, issue
  templates, `CODEOWNERS`.
- **Fix:** add at least `CONTRIBUTING.md` and `SECURITY.md` (how to report
  vulnerabilities, supported versions).

### L6. `manifest.appearance` / publisher-named adapter vocabulary
- `resource_manifest.rs` and `platform-keys.js` keep `uworld`, `amboss`,
  `nbme`, `uptodate`, `lexi-drugs`, `visualdx` as identity strings.
- Per the audit's ground rules these are **acceptable as data/style
  identifiers** (they are not behavioural branches). Keep, but document
  them as "format/skin identifiers, not endorsements" in the README.

### L7. `public/assets/VisualDxWorkflow.js` + `docs/SUPPORTED_FORMATS.md`
- A whole module + schema doc for one proprietary product. Defensible as
  format support; the doc is internal. Consider moving the schema doc to
  a "supported formats" page and keeping the module as an optional adapter.

### L8. `scripts/embed_qbank_manifests.py` ships in repo (see H3)
- Also depends on publisher logo files that are not in the repo, so it
  cannot even run as-is. Delete or privatise.

### L9. `public/assets/qbank.js` legacy name-sniff list (~207–232)
- Lists ~15 publisher tokens to classify folders. Legacy-only fallback,
  but the token list is a brand inventory in shipped code.
- **Fix:** keep the fallback (needed for pre-manifest banks) but move the
  list into a single, clearly-marked `legacy*` module so it is obviously
  compat code, not a catalog.

### L10. `public/assets/settings-config.js` legacy descriptors
- `LEGACY_LIBRARY_DESCRIPTORS` / `QUESTION_BANK_DESCRIPTORS` contain
  branded ids (`uworld-library`, `amboss-step1`, `uworld-step1/2/3/ukmla`,
  `nbme-cbssa-form31`, `lexi-drugs-2024`, `uptodate`) and branded schema
  column names.
- Already documented as "render only when the folder is present". Keep,
  but the ids are publisher names baked into code; acceptable as legacy
  compat, not a catalog.

### L11. `geminiService.js` AI prompt mentions "USMLE/UWorld"
- One nominative reference in a prompt template ("the #1 tested format on
  USMLE/UWorld"). Low risk; neutralise to "USMLE-style" if desired.

### L12. `medical-content.css` "EXACT UWorld Medical Library styling"
- See M1.

## Recommended order of work

1. **Before any public push:** H4 (history purge) + H1/H2/H3 (remove the
   copied asset, screenshots, branding script).
2. **Code quick wins:** M2 (hardcoded bank name/paths), M1 (wording), M6
   (label), L1/L2/L3/L4 cleanup, L9.
3. **Legal/licensing:** M4 (LICENSE), M5 (third-party notices), M3 (bundle
   Lato), M8 (Telegram verification).
4. **Community/readme:** L5, plus a README "Disclaimer / not affiliated"
   section and "bring your own content" statement.

## What is already in good shape

- No copyrighted question/answer content shipped in code (verified: only
  one "year-old" string, in an AI prompt example).
- No secrets/keys in the tree or recent history; `.gitignore` covers
  keystores, `.env`, signing material.
- No remote DB downloads — content is imported from user-supplied ZIPs
  only; the app makes no publisher network calls beyond Gemini (user key)
  and the GitHub Releases update check.
- Publisher-targeting runtime logic already removed in v0.14.10
  (capability model, manifest-declared appearance, neutral catalogs).
- `About` modal explicitly states "MingMing ships no content of its own".
- `docs/OPEN_SOURCE_PUBLISHER_TARGETING_AUDIT.md` documents the
  engineering rationale for keeping skin/adapter names.

## Verification commands used

- `git grep` over the whole tracked tree for publisher tokens, secrets
  patterns, absolute `/home/` paths, and remote URLs.
- `git ls-files` for binary assets, fonts, screenshots, generated files.
- Inspection of `public/assets/qbank.js`, `session-services.js`,
  `settings-config.js`, `platform-keys.js`, `medical-content.css`,
  `scripts/embed_qbank_manifests.py`, `scripts/prune-localstorage-quota.py`.
- Cross-check against `docs/OPEN_SOURCE_PUBLISHER_TARGETING_AUDIT.md` and
  `ROADMAP.md` (v0.14.10 section).
