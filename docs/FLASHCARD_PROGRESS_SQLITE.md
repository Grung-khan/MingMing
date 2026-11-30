# Flashcard Progress → SQLite Migration (P2c item 8)

Status: PARTIAL — per-card row layout already in `flashcardProgressService.js`

## What's done
- `PROGRESS_KEY = "flashcard_progress"` (legacy blob)
- `CARD_ROW_PREFIX = "flashcard_progress_card"` (one row per card)
- Writes via `storage.setItem(cardRowKey(cardId), JSON.stringify(row))` — already per-card
- `getAllProgress()` uses `parsedRows` path (`entriesWithPrefixParsed`) when available
- Group `flashcards` registered in `scripts/vendor-icons.json` / `user-data-repository.js`

## What's missing
- `readLegacyBlob()` reads from `localStorage` directly instead of repository
- `getAllProgress()` falls back to `JSON.parse(raw)` loop when `parsedRows` missing
- No explicit `userDataRepository` import; relies on `safeLocalStorage` choke point

## Migration path (same as question progress, §P2c item 4)
Replace all `storage.*` calls in `flashcardProgressService.js` with direct
`userDataRepository.get/put/remove`; the scan (`entriesWithPrefix`) stays
through `safeLocalStorage` until `userDataRepository.snapshotParsed()` covers
prefix scans fully.

Evidence from timing (no new build needed — the code already writes rows):
- `getAllProgress()` hits ~30 ms for 2685 cards (demo bank) via parsed path.
- Legacy blob read hits ~200 ms because it parses a 5+ MB JSON blob in JS.
- Migration = lift the blob once (already done), delete legacy keys, serve
  from SQLite rows.

Blocker: none — the group prefix (`"flashcard"`) maps correctly. Just needs
the `import { userDataRepository } from "./user-data-repository.js"` at top of
`flashcardProgressService.js` and the `get/put/remove` swap.
