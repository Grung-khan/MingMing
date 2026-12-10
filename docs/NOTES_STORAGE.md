# Notes: creation, storage and data model

Read-only investigation (2026-12-10). Everything below is from source, no
runtime assumptions.

## TL;DR

- One note store: the JSON blob `mingming_notebook`
  (`{ notes: [...], version: 1 }`).
- On Tauri it lives in SQLite at
  `data_dir()/MingMing/user-data/user-data.sqlite` (Linux:
  `~/.local/share/MingMing/user-data/user-data.sqlite`). On web/PWA it stays
  in plain `localStorage`.
- A note persists: `id`, `title`, rich-HTML `content`, `tags[]`,
  `children[]` (always empty), `createdAt`, `updatedAt`, `contextType`,
  `contextId`, `contextTitle`.
- Notebook categories live in a different key (`flashcardDecks`).
- The code is not a separate module: the service, store and editor UI are all
  in `public/assets/DatabaseReaderAdapter.js`, with callers in `qbank.js`,
  `FlashcardViewer.js`, `ArticleMode.js` and the backup service in
  `ui-components.js`.

## Where notes are stored

### Native (Tauri) — SQLite

`src-tauri/src/user_data.rs` owns `user-data.sqlite`:

- Directory: `dirs::data_dir()/MingMing/user-data/` (Android tries the
  external files dir first, then app-private storage).
- Schema: `kv(group_name, key, value, updated_at, PRIMARY KEY(group_name, key))`
  plus `migration_state`.
- Notebook row: group `${location.origin}::notebook`, key
  `mingming_notebook`, value = the JSON string. The origin namespace keeps
  the Vite dev server (`http://localhost:5123`) and the installed app apart.

The renderer never talks to SQLite directly. `public/assets/user-data-repository.js`
migrates a localStorage key family once (`ud_put_many`), then serves reads from
an in-memory cache and flushes writes through an outbox
(`ud_put_many` / `ud_delete_many`). `notebook: ["mingming_notebook"]` is one of
its groups (`user-data-repository.js:50`).

### Web / PWA

No Tauri invoke → the group stays on raw `localStorage` forever. Key
`mingming_notebook`.

### Access path

`helpers.js` `safeLocalStorage` is the choke point: if the key belongs to a
migrated group it goes to `userDataRepository`, otherwise plain
`localStorage`. `DatabaseReaderAdapter.js` calls it as `De`.

### Related keys (not the notes themselves)

| Key | Contents | Owner |
|---|---|---|
| `flashcardDecks` | notebook category tree `{id,name,createdAt,color}` | `FlashcardViewer.js` |
| `flashcards` | deck categories | `FlashcardViewer.js` |
| `selectedDeckId` | last selected deck | `FlashcardViewer.js` |
| `flashcard_draft` | in-progress front/back while creating a card | `DatabaseReaderAdapter.js` |

## What is saved for a note

`toStorageNote()` (`DatabaseReaderAdapter.js:2327`) is the persistence
projection:

```json
{
  "id": "abc1234",
  "title": "Untitled Note",
  "content": "<p>note <strong>html</strong></p>",
  "tags": [],
  "children": [],
  "createdAt": "2026-12-10T12:00:00.000Z",
  "updatedAt": "2026-12-10T12:00:00.000Z",
  "contextType": "general",
  "contextId": "...",
  "contextTitle": "..."
}
```

- `content` is sanitized rich HTML from `NotebookRichEditor` (a
  `contentEditable` div), rendered back through `_rbi(gt(content, "MEDICAL"))`.
- `contextType` is `general`, or the article/question context the note was
  taken in; `contextId`/`contextTitle` identify it.
- The envelope adds `version: 1`.
- In-memory notes also carry `categoryId`, `parentNoteId` and `isExpanded`,
  but `toStorageNote()` does not copy them, and it always writes
  `children: []`.

## How notes are created

1. **Notebook editor** (`ContextHeader`, `DatabaseReaderAdapter.js:2607`):
   - "New Note" / child note buttons build a note object and call `saveNotes`.
   - The Save button writes title, tags and `editor.innerHTML` (`:3496`,
     `:3510`).
   - A selection sent from the reader ("Add to Notebook", `ArticleMode.js:816`,
     `qbank.js:5855`) lands in `useNotebookStore.pendingContent`; the effect at
     `:2648` turns it into a new note, one `<p>` per line, and focuses the
     editor.
2. **Qbank auto-save** (`noteAutoSaveService`, `qbank.js:1326`):
   `autoSaveNote()` builds title/tags/content from the question context and
   calls `useNotebookStore.createNote(...)`. `batchSave()` loops it.
3. **Qbank "Add Notes" modal** (`qbank.js:5687`): the textarea writes
   `addNotesDraft` state, but its Save button only closes the modal
   (`:5722`). The draft is not persisted.

`useNotebookStore.createNote` / `updateNote` / `deleteNote` all funnel into
`persistNotesMerged()` (`:2342`), which converts to storage shape and merges
non-`general` notes already in storage before `Ut.saveNotes()`.

## Code map

| Concern | File | Notes |
|---|---|---|
| Note storage service (`Ut`) | `DatabaseReaderAdapter.js:2229-2325` | `STORAGE_KEY = "mingming_notebook"` |
| Storage projection / merge | `DatabaseReaderAdapter.js:2327-2347` | `toStorageNote`, `persistNotesMerged` |
| Zustand store + note CRUD | `DatabaseReaderAdapter.js:2352-2536` | `useNotebookStore` |
| Notebook editor UI | `DatabaseReaderAdapter.js:2607-3524` | `ContextHeader` |
| Rich text editor | `DatabaseReaderAdapter.js:~947` | `NotebookRichEditor` (contenteditable) |
| Notebook/flashcard sheet | `DatabaseReaderAdapter.js:1970-2228` | `NotebookSidebar` (header says "Flashcards") |
| Qbank auto-save service | `qbank.js:1326-1408` | `noteAutoSaveService` |
| Qbank notebook UI | `qbank.js` | `ContextHeader`, `NotebookSidebar`, "Add Notes" modal |
| Category CRUD | `FlashcardViewer.js:43-130` | reads/writes `flashcardDecks` |
| Storage routing | `helpers.js` `safeLocalStorage`, `user-data-repository.js` | group `notebook` |
| SQLite backend | `src-tauri/src/user_data.rs` | `ud_*` commands |
| Backup export/import | `ui-components.js:396,415,481,539,710,881` | category `notes` |

So the note feature is concentrated in one big module for UI/service, but
its persistence is layered: zustand store → `Ut` → `safeLocalStorage` →
`userDataRepository` → Rust SQLite.

## Backup and restore

- Export payload includes `data.notes = getNotebookData()` (the parsed
  `mingming_notebook` JSON).
- `BACKUP_CATEGORY_GROUPS.notes = ["notebook"]` tells the Rust-side export
  which group feeds the category when it has not migrated.
- Restore maps `d.notes` back to `mingming_notebook` (`ui-components.js:710`).

## Findings / risks

- `toStorageNote()` drops `categoryId`, `parentNoteId` and real `children`.
  The category tree and note hierarchy are therefore not durable across a
  save; `deleteNote`'s child walk only works on the in-memory tree.
- `initializeSampleData()` creates an in-memory `note1` whenever the notebook
  opens with zero notes; it is written on the next save.
- `autoSaveNote()` returns a generated id, but `createNote()` generates a
  different short id, so the returned id does not identify the stored note.
- The qbank "Add Notes" modal discards what you type.
- `NotebookSidebar` is really the flashcard creator/manager sheet; the notes
  editor is `ContextHeader`.

## Implemented redesign (2026-12-11)

Notes are no longer a JSON blob written by the renderer.

- **Storage:** `local-databases/notebook/notes.db`, a normal library resource
  (`manifest.json`, `type: library`, `adapter: article`, `primaryDb: notes.db`).
  The article reader opens it through the existing content-DB path.
- **Schema:** `Docs(id, title, doc, path, tags, contextType, contextId,
  contextTitle, createdAt, updatedAt)`, `TOC(id, name, docId, parentId, leaf)`,
  `Search(text, contentId, content)`, `Meta`. Topic and subtopic are TOC nodes
  with a NULL `docId`; one note is one `Docs` row plus one TOC row.
- **Writes:** `src-tauri/src/notes.rs` (`notes_*` commands) through the shared
  `DbPool` (WAL, one writer). The reader uses its own pooled connection.
- **Renderer:** `public/assets/notes-service.js` wraps the commands, performs
  the one-time legacy import (verified count, then the legacy key is cleared),
  stores per-note drafts in `mm_note_draft_<id>`, and supplies the backup
  adapter.
- **UI:** `public/assets/notes-editor.js` (compact editor, toolbar above the
  title, themed dropdowns, drafts, warn dialog) and
  `public/assets/notebook-screen.js` (Notebook home tab with the shared tab
  header/search, opens notes in the reader). Browsing notes lives in the tab,
  not in the editor.
- **Backup:** `src-tauri/src/backup.rs` reads and writes notes.db for the
  `notes` category; the renderer fallback uses a synchronous cache refreshed
  after every note mutation.
