# Question-bank → reference-library links

Status: shipped (2026-11-19) · modules: `public/assets/qbank-library-map.js`,
`public/assets/UserSettings.js` (Preferences), `public/assets/qbank.js`
(`ArticleReaderModal`, session Library button) · storage:
`MM_qbank_library_map` (declared in `constants.js` `LS_KEYS.QBANK_LIBRARY_MAP`)

## What broke

The session Library button used to open a reference library and focus it on the
current question's topic. After the publisher-targeting purge the reader picked
**whichever library the registry returned first**:

```js
ft.getDatabaseIds().find(id => config.type === "library" || config.type === "book")
```

That is not a library *choice*, it is registry iteration order. With several
libraries installed (AMBOSS + UWorld + eTG + Amirsys …) the button opened an
arbitrary one, and with none installed it said "import a library" while the user
had already imported one. The results-screen "read about this topic" path had the
same first-match bug.

The button itself was also gated on `platform === "uworld"`, so banks whose
manifest declares another publisher (Mehlman, PassMedicine, MCC) never showed it
at all.

## The contract

A bank's reference library is a **user fact**, not a code fact: a user may own
several libraries or none, and no publisher pairing ships in the source. So it is
stored as a preference.

- **Key**: the bank's identity — `manifest.publisher`, normalized
  (`normalizePublisherName`: whitespace collapsed, lowercased). A bank that
  declares no publisher is keyed by its own display name, so it stays mappable.
- **Value**: `{ publisher: "<display spelling>", libraryId: "<resource id>" }`.
- **Storage**: one JSON object in `localStorage` under `MM_qbank_library_map`.

```json
{
  "uworld": { "publisher": "UWorld", "libraryId": "uworldstep1library-september-2026" }
}
```

Mapping is **publisher-wide**, not per bank: every bank declaring `UWorld`
resolves through one entry. Per-bank overrides are deliberately not implemented —
they would need a bank id in the key and a second UI layer, and no shipped bank
needs it yet.

## Resolution order

`resolveLibrarySelection(identity, libraries, map)` returns
`{ library, source }`:

| Order | Source | Rule |
|---|---|---|
| 1 | `mapped` | the stored entry's `libraryId` is still installed |
| 2 | `suggested` | a library whose publisher matches the identity, else whose name starts with / contains it |
| 3 | `only` | exactly one reader library is installed (unambiguous) |
| 4 | `null` | nothing to guess — the caller must ask the user |

A mapping whose library was uninstalled falls through to the next tier instead of
hard-failing, so removing a library cannot leave a dead link.

### Eligible libraries

Only libraries an article reader can actually open: `type` is `library`/`book`
**and** the adapter is `article` or `uptodate`. Excluded by design:

- `lexi-drugs` — the Lexi browser workflow, not reference articles
- `visualdx` — the dedicated VisualDX workflow (`docs/SUPPORTED_FORMATS.md`)
- `access-medicine` — its own browser

A pre-manifest folder (no `adapter`) is judged by platform the same way
`settings-config.adapterKeyFor()` does it.

## Where it surfaces

**Session Library button** (`UWorldSessionScreen`, `MingmingSessionScreen`): shown
whenever the viewport is not narrow — no `platform` check. Opening it resolves the
bank publisher from `dbPath` (`ft.getConfig`, falling back to the catalog entry),
then opens the linked library and focuses the current question's topic.

The AMBOSS skin does not render this button and is left as-is on purpose (skins
mirror the publisher's interface).

**Topic focus** — the title handed to the reader is, in order:

1. the question's first plain (non-link) reference title,
2. `question.topic`,
3. `question.system`.

The reader then searches that title and prefers an exact (case/whitespace
normalized) match over the first fuzzy hit.

**Results screen** study recommendations use the same resolver, so "read more
about this" and the Library button can never disagree.

**Unmapped bank**: the session button still appears; the reader opens an empty
state naming the publisher ("No reference library linked") with an **Open
Preferences** action. It never silently opens a random library.

## Preferences (Settings)

`UserSettings.js` has two tabs — **General · Preferences** — rendered from the
existing `activeTab` state (so `initialTab`/`profileInitialTab` still deep-links;
`normalizeSettingsTab` maps an unknown tab to `general`, and keeps `profile` /
`appearance` / `data` / `customization` aliases for back-compat).

| Tab | Contents |
|---|---|
| General | Display name, Appearance (theme), Local databases, Backup & restore, App updates, Reset progress |
| Preferences | Question bank libraries, AI features, Universal defaults note |

Every panel is a `SettingsCard` (one surface, padding, icon badge, title and
description), so the page reads as a single list. `tone: "danger"` is the only
variation, used by Reset progress.

Preferences is the home for **universal defaults**, not per-bank settings. The
*Question bank libraries* card shows one row per installed publisher
(`publisher`, bank count, library `<select>`, `Clear`), with the auto-detected
match shown as `Suggested: <library>`. Choices save immediately; there is no Save
button.

Future default-behaviour cards (default appearance, default session length, …)
belong in Preferences as additional cards — see `PreferencesDefaultsNote` in
`UserSettings.js`.

**Dropdown colours.** A native `<select>` list is drawn by the platform, not the
page, so it comes up with the system's light list background while the option
text inherits the page colour — unreadable in the dark themes. The settings
dropdowns carry `.mm-themed-select` (in `mm-ui-legacy.css`), which pins the
control and the option list to theme tokens (`--bg-primary` / `--nav-bg`, both
opaque in every theme) and sets `color-scheme` per theme.

Any view can open it:

```js
window.dispatchEvent(new CustomEvent("mm-open-settings", { detail: { tab: "preferences" } }));
```

`ui-components.js` listens once, sets the tab and routes to
`SCREEN_INDEX_MAP.Profile`. `normalizeSettingsTab` keeps `preferences` on the
Preferences tab, so the Library button lands on the mapping card.

## Backup

The map is included in the data export as `qbankLibraryMap` and restored on
import (category label "Reference Library Links"), next to `filterPresets`. It is
a renderer-local key, so it is not part of the Rust user-data store groups.

## Tests

`tests/electron/qbank-library-map.test.cjs` — normalization, identity fallback,
eligible-library filtering, publisher grouping, resolution order, stale mapping
fallback, malformed stored JSON.

Not covered by tests (needs the Tauri bridge): opening a real bank session and
seeing the modal focus the topic. Verify with `tauri:dev`
(`WEBKIT_DISABLE_DMABUF_RENDERER=1`); the dev server enumerates
`public/local-databases`, which is empty in a working tree.
