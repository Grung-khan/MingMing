# Notebook: first-class notes feature

Status: **implemented (2026-12-11)**

## Goal

Make notes a mainstream feature: a real SQLite database the article reader can
open, a proper hierarchy, a modern editor with working save/cancel/drafts, a
Notebook tab on the home screen, and notes readable in the default article
reader.

## Decisions (from the user)

| Topic | Decision |
|---|---|
| Notes DB location | `local-databases/notebook/notes.db`, visible in Libraries |
| Existing notes | Auto-import once, then clear the legacy JSON (verified import only) |
| Drafts | Explicit Save; draft kept locally; warn before losing it |
| Editing | Reader stays read-only; an Edit button opens the editor |
| Hierarchy | TOC hierarchy (topic/subtopic) + free-form tags |
| Backup | Export notes as JSON from the DB (old shape, old backups still restore) |
| Notebook entry point | Home card after Flashcards + app drawer item |

## Architecture

```
NotebookScreen ── lists notes, opens reader or editor
      │
NotesEditor ── save/cancel/draft ── notes-service.js ── invoke ── notes.rs
      │                                                          │
      └── Edit button in reader                                  ▼
ArticleMode / DatabaseReaderAdapter ── dbInvoke ── DbPool ── notes.db
                                                              (library schema)
```

- `notes.db` uses the library schema the reader already understands:
  `Docs(id, title, doc, path, …)`, `TOC(id, name, docId, parentId, leaf)`,
  optional `Search(text, contentId, content)`.
- The editor writes through Rust commands. The reader reads through the normal
  content-DB path (`db_register` → `db_query`).
- One writer connection (via `DbPool`), WAL mode, so the reader connection and
  the editor cannot corrupt each other.

## Phase 0 — Schema, manifest and resource bootstrap

Files:
- `src-tauri/src/notes.rs` (new)
- `local-databases/notebook/manifest.json` (created at runtime, not committed)

Schema (`notes.db`):

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;

CREATE TABLE IF NOT EXISTS Docs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title       TEXT NOT NULL,
  doc         TEXT NOT NULL DEFAULT '',   -- sanitized rich HTML
  path        TEXT,                      -- slug, for findTocEntryByDocPath
  tags        TEXT NOT NULL DEFAULT '[]', -- JSON array
  contextType TEXT,
  contextId   TEXT,
  contextTitle TEXT,
  createdAt   TEXT NOT NULL,
  updatedAt   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS TOC (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  name     TEXT NOT NULL,
  docId    INTEGER,                      -- NULL on topic/subtopic nodes
  parentId INTEGER,                      -- NULL on topics
  leaf     INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS Search (text TEXT, contentId INTEGER, content TEXT);
CREATE TABLE IF NOT EXISTS Meta (key TEXT PRIMARY KEY, value TEXT);

CREATE INDEX IF NOT EXISTS idx_toc_parent ON TOC(parentId);
CREATE INDEX IF NOT EXISTS idx_toc_doc ON TOC(docId);
CREATE INDEX IF NOT EXISTS idx_docs_title ON Docs(title);
```

Manifest (`manifest.json`):

```json
{
  "manifestVersion": 1,
  "resourceId": "notebook",
  "displayName": "My Notebook",
  "type": "library",
  "publisher": "MingMing",
  "adapter": "article",
  "version": "1",
  "packagedAt": "2026-12-10T00:00:00Z",
  "sizeBytes": 0,
  "tags": ["notes"],
  "primaryDb": "notes.db",
  "reader": {
    "schema": {
      "tables": { "docs": "Docs", "toc": "TOC", "search": "Search" },
      "columns": {
        "docs": { "id": "id", "title": "title", "content": "doc", "path": "path" },
        "toc": { "id": "id", "name": "name", "docId": "docId", "parentId": "parentId" }
      }
    }
  }
}
```

- `notes::ensure_notebook_resource()` runs in the Tauri `setup` hook before
  resource discovery: creates the folder, DB, schema and manifest if missing.
- `commands::get_local_databases_dir()` becomes `pub(crate)` so `notes.rs`
  resolves the same runtime folder (Android external dir first).
- `sizeBytes`/`packagedAt` are refreshed by `notes::refresh_manifest()` after
  writes (cheap, best effort).

Acceptance: with the folder present, the app lists "My Notebook" under
Libraries and the reader opens it.

## Phase 1 — Rust notes backend

File: `src-tauri/src/notes.rs`; register commands in `lib.rs`.

Commands (all return JSON-friendly structs):

| Command | Purpose |
|---|---|
| `notes_list_topics` | TOC tree of topic/subtopic nodes |
| `notes_create_topic(name, parentId)` | Create topic/subtopic |
| `notes_rename_topic(id, name)` | Rename |
| `notes_delete_topic(id)` | Move children notes to the topic root, then delete |
| `notes_list(query?, topicId?)` | Notes with id, title, tags, topic path, timestamps, snippet |
| `notes_get(id)` | Full note (title, HTML, tags, topic, subtopic, context) |
| `notes_create(fields)` | Insert Docs + TOC row + Search rows; returns id |
| `notes_update(id, fields)` | Update Docs + TOC name + Search rows + timestamp |
| `notes_delete(id)` | Delete Docs + TOC row + Search rows |
| `notes_move(id, parentId)` | Re-parent |
| `notes_import_legacy(json)` | One-time import, returns imported count |
| `notes_export_json()` | Old `{notes:[…],version:1}` shape for backup |

Rules:
- `notes` topic is seeded once (`Meta.schema_version = 1`).
- `Search` rows are rewritten on every create/update/delete.
- Content is stored as HTML; sanitization happens in the renderer before the
  call and again on read.
- Reuse `DbPool::get_or_open("notes", path)`; no second connection.
- Rust unit tests: create/update/delete, repeated titles, TOC re-parent,
  Search sync, legacy import.

Acceptance: `cargo test` for the notes module passes; a manually created note
is visible through the reader.

## Phase 2 — JS notes service

File: `public/assets/notes-service.js` (new).

- Thin `invoke` wrappers for the commands above, with the same
  `withGlobalTauri` guard as other native paths.
- **Legacy migration** (`migrateLegacyNotesOnce`): read `mingming_notebook` via
  `safeLocalStorage`; if it has notes, call `notes_import_legacy`; compare the
  returned count with the legacy count; only then remove the key and set
  `LS_KEYS.NOTES_MIGRATED = "1"`. On any failure the legacy data stays.
- **Draft store**: `LS_KEYS.NOTE_DRAFT(id)` → `mm_note_draft_<id>`
  (`new` for unsaved notes), value `{title, content, tags, topicId, subtopicId,
  updatedAt}`. API: `readDraft`, `writeDraft`, `clearDraft`, `listDrafts`.
- **Backup adapter**: `notesForBackup()` returns the DB JSON; `restoreNotes()`
  accepts both the old shape and the new one.
- Web/dev fallback (no Tauri): keep the legacy store so `npm run dev` still
  works; the Notebook tab shows a "notebook needs the desktop app" hint for
  the reader part.

Add to `public/assets/constants.js` `LS_KEYS`:
`NOTES_MIGRATED: "mm_notes_migrated"`, `NOTE_DRAFT: id => \`mm_note_draft_${id}\``.

## Phase 3 — Editor modernization

Files: `public/assets/notes-editor.js` (new), `public/assets/mm-ui-legacy.css`
(new `/* Notes editor */` section).

Layout (toolbar **above** the title):

```
┌───────────────────────────────────────────────────────────────┐
│ [☰] B I U S · H1 H2 · • 1 · 🔗 🖼 ⌗  …       [Cancel] [Save]  │
│ Title input                                                   │
│ Topic [Cardiology ▾]  Subtopic [Vasculitis ▾] [+]  Tags [x] [+]│
├──────────────┬────────────────────────────────────────────────┤
│ Notes list   │  rich text editor                              │
│ (collapsible)│                                                │
└──────────────┴────────────────────────────────────────────────┘
```

- Sidebar collapsible (persisted in `MM_qbank_quiz_settings`
  `notesSidebarCollapsed`).
- Compact grouped toolbar with tooltips + an overflow menu; sticky; icon-only
  on narrow screens.
- Editor = `contentEditable` div (the keyboard caret already yields to it),
  sanitized through the reader's `MEDICAL` policy on save and load.
- Working **Save**: DB write, clears the draft. **Cancel**: closes, keeps the
  draft. Closing with unsaved edits asks: *Save* / *Discard* / *Keep draft*.
  `Ctrl+S` saves, `Esc` cancels.
- Topic/subtopic pickers create entries inline (`+`), tags are chips.
- Draft restored on reopen; a dot marks notes with a draft.

## Phase 4 — Notebook screen and navigation

Files:
- `public/assets/NotebookScreen.js` (new)
- `public/assets/HomeScreen.js` (card after Flashcards)
- `public/assets/ui-components.js` (`SCREEN_INDEX_MAP.Notebook: 16`, drawer item)
- `public/assets/index.js` (`NAV_MODES.Notebook: 16`, route `/notebook`,
  lazy import)
- `public/assets/settings-config.js` only if the resource catalog needs it

Screen:
- Header: "Notebook", search, topic filter, **New Note**.
- List grouped by topic → subtopic; each row: title, snippet, tags, updated,
  draft dot.
- Row click → reader on that note.
- Row edit action → editor.
- Empty state with "Create your first note".

Routing: mode `16` renders `NotebookScreen`; the drawer shows Notebook between
Flashcards and Settings.

## Phase 5 — Reader integration

Files: `public/assets/ArticleMode.js`, `public/assets/DatabaseReaderAdapter.js`.

- `ArticleMode` gains optional `initialLibraryId` / `initialDocId` props
  (backward compatible) so Notebook can open a specific note.
- When the active library is the notebook, the reader top bar shows an
  **Edit** button that dispatches `mm:edit-note` with the current doc id; the
  Notebook feature listens and opens the editor.
- The reader stays read-only; no inline editing.

Acceptance: Notebook → note → reader shows the note; Edit → editor with the
same content; Save → reader shows the new content.

## Phase 6 — Backup and restore

Files: `public/assets/ui-components.js`, `src-tauri/src/backup.rs`.

- Export: the `notes` category comes from `notes_export_json()` (DB) instead
  of the legacy key. Keep the old JSON shape.
- Import: if the notes DB exists, import into it via `notes_import_legacy`;
  otherwise keep the legacy `mingming_notebook` write (which the one-time
  migration later imports).
- `backup.rs` reads/writes notes.db for the `notes` category; add a test with
  a notes DB present and one without.
- A backup taken before this feature still restores.

## Phase 7 — Retire the old paths

- `useNotebookStore` persistence (`Ut`, `persistNotesMerged`, `toStorageNote`)
  is replaced by `notes-service`; the store keeps UI state only.
- `noteAutoSaveService` in `qbank.js` writes through `notes-service.create`.
- The qbank "Add Notes" modal either saves through the service or is removed
  (its Save currently discards the draft).
- Categories currently kept in `flashcardDecks` move into the DB TOC; a
  one-time import maps them to topics.
- `mingming_notebook` is removed only after the verified migration.

## Phase 8 — Tests and verification

Commands:
- `cargo test --manifest-path src-tauri/Cargo.toml notes` (Rust unit tests)
- `node --test tests/electron/notes-*.test.cjs` (service, draft, migration)
- `npm run gate`
- `graphify update .`

Runtime:
- `npm run tauri:dev` is the only proof for the DB path.
- Playwright against `npm run dev` covers the legacy editor fallback, drafts,
  warning dialog and layout.
- Manual matrix: create, tag, assign topic/subtopic, save, cancel, reopen
  draft, discard, delete, search, open in reader, edit from reader, backup,
  restore.

## Acceptance checklist (maps to the request)

1. Notes live in `notes.db`, opened by the article reader adapter.
2. Hierarchy: topic/subtopic TOC + tags, editable per note.
3. Compact editor: toolbar above the title, collapsible sidebar, icon grouping.
4. Save/Cancel work; draft is held and restored; warning before losing it.
5. All saved notes reachable from a Notebook home tab below Flashcards.
6. A note opens in the default article reader.

## Risks / notes

- **Dev/PWA** has no Tauri commands: v1 keeps the legacy store there; parity
  needs the wasm DB worker later.
- **Concurrent access**: one pool writer + WAL; never open a second writer.
- **Reader TOC shape**: topics must be `docId NULL` rows so the reader shows
  them as categories (the `leaf` column is not trusted).
- **New modules and `.gitignore`**: the generated-chunk glob has swallowed a
  hand-written module before; run `git check-ignore -v <file>` after creating
  each file and add a `!` exception if needed.
- **HTML safety**: every legacy note is sanitized on import and read.
- **Backup compatibility** is a hard requirement; test an old backup file.
