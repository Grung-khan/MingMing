# Content-DB Query Layer in Rust (Plan A)

## Status
- **Approved**: 2026-10-11
- **Target**: v0.14.0
- **Phases**: 1-5 (~2 weeks)

---

## Problem Statement

Current renderer-side architecture loads entire content SQLite files into sql.js WASM:
- `read_local_db_file` → base64 (+33%) → IPC → renderer decode → sql.js WASM heap
- Renderer holds 100s MB per bank; no mmap/OS page cache sharing
- WASM 32-bit heap limit, worker crashes, LRU eviction bugs
- `DatabaseCacheManager`, `ResourceDbEngine`, `SqlJsEngine`, worker all deletable

**Goal**: Persistent `rusqlite` connections in Rust, typed query commands, renderer only receives result rows (KBs not MBs).

---

## SQL Surface Inventory (All Parameterized)

### Question Banks (uworld/amboss/nbme)
| Adapter | Method | SQL Pattern |
|---------|--------|-------------|
| UworldAdapter | getQuestions | `SELECT q.id, q.question, q.explanation, q.corrAns, q.subId, q.sysId, q.pplTaken, q.corrTaken, q.title, q.mediaName, q.otherMedias, s.name as subjectName, sys.name as systemName, q.parentQId FROM Questions q LEFT JOIN Subjects s ON q.subId = s.id LEFT JOIN Systems sys ON q.sysId = sys.id WHERE q.id IN (?,?,...)` |
| UworldAdapter | getQuestionIds | `SELECT id FROM Questions` (+ filters by subject/system via sub-queries) |
| UworldAdapter | getAnswerChoices | `SELECT id, qId, answerId, answerText, correctPercentage FROM Answers WHERE qId = ? ORDER BY answerId` |
| UworldAdapter | getDisciplines | `SELECT id, name FROM Subjects ORDER BY name` |
| UworldAdapter | getSystems | `SELECT id, name FROM Systems ORDER BY name` |
| NbmeAdapter | getQuestions | Same shape as Uworld |
| NbmeAdapter | getQuestionIds | Same |
| NbmeAdapter | getAnswerChoices | Same |
| AccessMedicineAdapter | getQuestions | Similar to Uworld (Questions + joins) |

### Article Libraries (amboss/uptodate/access-medicine)
| Adapter | Method | SQL Pattern |
|---------|--------|-------------|
| ArticleDatabaseAdapter | getMetadata | `SELECT COUNT(*) FROM Docs`, `SELECT COUNT(*) FROM TOC` |
| ArticleDatabaseAdapter | getTOC(root) | `SELECT id, name, docId, parentId, leaf, section FROM TOC WHERE parentId = 0 LIMIT 200` (dynamic table/col names from manifest) |
| ArticleDatabaseAdapter | getTOCChildren(parent) | Same with `WHERE parentId = ?` |
| ArticleDatabaseAdapter | searchTOC | `SELECT ... FROM TOC WHERE name LIKE ? LIMIT 200 OFFSET ?` |
| ArticleDatabaseAdapter | getDocument | `SELECT id, title, content, path FROM Docs WHERE id = ?` (fallback DocIdMap) |
| ArticleDatabaseAdapter | search | FTS5: `SELECT text, contentId, content FROM Search WHERE content MATCH ? LIMIT ?` |
| ArticleDatabaseAdapter | getGraphic | `SELECT id, title, imageHtml, base64Image FROM Graphics WHERE id = ?` |

### UpToDate (ArticleMode - own engine)
| File | Method | SQL |
|------|--------|-----|
| ArticleMode.js | loadDocument | `SELECT fieldId, doc FROM Documents WHERE diagnosesModulesId = ? ORDER BY fieldId` |
| ArticleMode.js | searchDiagnoses | `SELECT id, dName FROM DiagnosesSearch WHERE dName MATCH ?` (FTS5) |
| ArticleMode.js | searchContent | `SELECT Text, SubText, URL FROM Search WHERE content MATCH ?` (FTS5) |
| ArticleMode.js | getModule | `SELECT id, shortName, longName, authors, desc, category1, category2 FROM Modules WHERE id = ?` |

### LexiDrugs
| Method | SQL |
|--------|-----|
| getMetadata | `SELECT COUNT(*) FROM document`, `SELECT COUNT(*) FROM chapter`, `SELECT COUNT(*) FROM media WHERE filename LIKE '%.jpg'` |
| getDocument | `SELECT * FROM document WHERE id = ?` |
| search | `SELECT * FROM document WHERE content LIKE ?` |

### Flashcards
| Method | SQL |
|--------|-----|
| getMetadata | `SELECT COUNT(*) FROM Questions`, `SELECT COUNT(*) FROM Subjects` |
| getQuestionsBySubject | `SELECT id FROM Questions WHERE subId = ? ORDER BY id` |

---

## Features Requiring Parity

| Feature | Current | Rust Plan |
|---------|---------|-----------|
| FTS5 virtual tables | `CREATE VIRTUAL TABLE ... USING fts5(... content=..., content_rowid='rowid')` | `rusqlite` with `fts5` feature (default on) |
| Dynamic table/column names | Manifest-driven (`e.schema.tables.toc`, `e.schema.columns.toc.id`) | Pass names as params; validate against allowlist from manifest |
| FTS rebuild on import | `FTS_DEFINITIONS` + `db.exec()` multi-stmt | Rust `db_exec` command runs same statements in transaction |
| LRU eviction (max 2-4) | `DatabaseCacheManager` (JS) + `ResourceDbEngine` (JS) | Rust `LruCache<String, Connection>` with `max_size=4` |
| `exec` returning row arrays | sql.js `exec` → `{columns, values}[][]` | Rusqlite `prepare` + `query_map` → `Vec<HashMap<String, Value>>` |
| IndexedDB fallback (PWA) | settings-config `openIndexedDB` | **Dropped** — PWA abandoned |
| `getAsObject()` per row | SqlJsWorker `execute` | Map column names manually in Rust handler |

---

## Phase 1: Rust Pool + Commands (Week 1)

### Files to Create
- `src-tauri/src/db_pool.rs` — connection pool state
- `src-tauri/src/db_commands.rs` — typed invoke handlers
- Register in `lib.rs`

### State
```rust
// db_pool.rs
use lru::LruCache;
use rusqlite::{Connection, Config};
use std::sync::{Mutex, Arc};
use std::num::NonZeroUsize;

pub struct DbPool {
    conns: Mutex<LruCache<String, Arc<Mutex<Connection>>>>,
}

impl DbPool {
    pub fn new(max_size: usize) -> Self {
        Self {
            conns: Mutex::new(LruCache::new(NonZeroUsize::new(max_size).unwrap())),
        }
    }

    pub fn get_or_open(&self, db_id: &str, path: &std::path::Path) -> Result<Arc<Mutex<Connection>>, String> {
        let mut cache = self.conns.lock().unwrap();
        if let Some(conn) = cache.get(db_id) {
            return Ok(Arc::clone(conn));
        }
        if cache.len() >= cache.cap().get() {
            cache.pop_lru();
        }
        let conn = Connection::open_with_flags(path, Config::SQLITE_OPEN_READ_WRITE | Config::SQLITE_OPEN_CREATE)
            .map_err(|e| format!("open {}: {}", path.display(), e))?;
        conn.busy_timeout(std::time::Duration::from_millis(5000))
            .map_err(|e| e.to_string())?;
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA mmap_size=268435456;")
            .map_err(|e| e.to_string())?;
        let arc = Arc::new(Mutex::new(conn));
        cache.put(db_id.to_string(), Arc::clone(&arc));
        Ok(arc)
    }

    pub fn close(&self, db_id: &str) {
        self.conns.lock().unwrap().pop(db_id);
    }

    pub fn list(&self) -> Vec<String> {
        self.conns.lock().unwrap().iter().map(|(k, _)| k.clone()).collect()
    }
}
```

### Commands (`db_commands.rs`)
```rust
#[tauri::command]
async fn db_query(
    pool: State<'_, DbPool>,
    db_id: String,
    sql: String,
    params: Vec<Value>
) -> Result<Vec<HashMap<String, Value>>, String> {
    let conn = pool.get_or_open(&db_id, &resolve_path(&db_id))?;
    let mut stmt = conn.lock().unwrap().prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt.query_map(params, |row| {
        let mut map = HashMap::new();
        for i in 0..row.column_count() {
            let name = row.column_name(i).unwrap().to_string();
            let val = row.get_ref(i).unwrap().into();
            map.insert(name, val);
        }
        Ok(map)
    }).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows { out.push(r.map_err(|e| e.to_string())?); }
    Ok(out)
}

#[tauri::command]
async fn db_exec(pool: State<'_, DbPool>, db_id: String, sql: String) -> Result<u64, String> { ... }

#[tauri::command]
async fn db_metadata(pool: State<'_, DbPool>, db_id: String) -> Result<DbMetadata, String> { ... }

#[tauri::command]
async fn db_register(
    pool: State<'_, DbPool>,
    path: String,
    schema: Value
) -> Result<String, String> { ... } // returns db_id

#[tauri::command]
async fn db_close(pool: State<'_, DbPool>, db_id: String) -> Result<(), String> { ... }

#[tauri::command]
async fn db_list(pool: State<'_, DbPool>) -> Result<Vec<DbInfo>, String> { ... }
```

### Registration in `lib.rs`
```rust
.manage(DbPool::new(4))
.invoke_handler(tauri::generate_handler![
    db_query, db_exec, db_metadata, db_register, db_close, db_list,
    // ... existing commands
])
```

### Gate
- `cargo check`
- `npm run gate`
- Smoke: `npm run tauri:dev` → open uworld bank → TOC renders → question fetch works

---

## Phase 2: Adapter Rewrite (Week 1-2)

### Files Modified
- `public/assets/settings-config.js` — `databaseRegistry` internals, adapters
- `public/assets/FlashcardViewer.js` — replace engine with invoke
- `public/assets/LexiDrugsDatabaseAdapter.js` — same
- `public/assets/ArticleMode.js` — defer to Phase 4

### Changes
1. **Delete from settings-config**:
   - `ResourceDbEngine` class (lines 1015-1260)
   - `openIndexedDB`, `initSqlJs`, `sqlJs`, `openDatabases`, `closeDatabase`, `closeAll`, `IDLE_TIMEOUT_MS`
   - `FTS_DEFINITIONS` + `rebuildFtsIfNeeded` (→ Phase 3)
   - `DatabaseCacheManager` import

2. **databaseRegistry methods** → invoke:
   ```js
   async getMetadata(db_id) { return await invoke("db_metadata", { db_id }); }
   async getTOC(db_id, parentId=0, limit=200) { return await invoke("db_toc", { db_id, parentId, limit }); }
   async getDocument(db_id, docId) { return await invoke("db_document", { db_id, docId }); }
   async searchTOC(db_id, query, limit=200, offset=0) { return await invoke("db_search", { db_id, query, limit, offset }); }
   async getQuestions(db_id, questionIds) { return await invoke("db_questions", { db_id, questionIds }); }
   async getAnswerChoices(db_id, qid) { return await invoke("db_answer_choices", { db_id, qid }); }
   ```

3. **Adapters** (`UworldAdapter`, `AmbossAdapter`, `NbmeAdapter`, `AccessMedicineAdapter`, `ArticleDatabaseAdapter`):
   - Keep SQL string builders exactly as-is
   - Replace `this.engine.query(db, sql, params)` → `await invoke("db_query", { db_id, sql, params })`
   - `this.engine.loadDatabase(path)` → `db_id` from registry (already registered)
   - `getDisciplines`/`getSystems` → `invoke("db_disciplines", { db_id })` / `db_systems`

4. **FlashcardViewer.js**:
   - Remove dynamic `SqlJsEngine` import
   - `loadDatabase(path)` → `const db_id = await invoke("db_register", { path })`
   - `engine.query(db, sql, params)` → `invoke("db_query", { db_id, sql, params })`

5. **LexiDrugsDatabaseAdapter.js**: Same pattern.

6. **Delete files** after verified:
   - `SqlJsEngine.js`
   - `SqlJsWorker-BR1Eo-oJ.js`
   - `DatabaseCacheManager.js`

### Gate
- `npm run gate`
- Manual: each bank type (uworld, amboss, nbme, uptodate, lexi, flashcard) — TOC, search, question fetch, session start

---

## Phase 3: FTS Rebuild + Import (Week 2)

### Rust
```rust
#[tauri::command]
async fn db_rebuild_fts(pool: State<'_, DbPool>, db_id: String) -> Result<(), String> {
    let conn = pool.get_or_open(&db_id, &resolve_path(&db_id))?;
    let tx = conn.lock().unwrap().unchecked_transaction().map_err(|e| e.to_string())?;
    // FTS_DEFINITIONS translated to Rust:
    for def in FTS_DEFINITIONS {
        let sql = format!(
            "CREATE VIRTUAL TABLE IF NOT EXISTS {} USING fts5({}, content='{}', content_rowid='rowid')",
            def.ftsTable, def.columns, def.table
        );
        tx.execute(&sql, []).map_err(|e| e.to_string())?;
        // Trigger to keep FTS in sync
        let trigger_sql = format!(
            "CREATE TRIGGER IF NOT EXISTS {}_ai AFTER INSERT ON {} BEGIN INSERT INTO {} (rowid, {}) VALUES (new.rowid, {}); END;",
            def.ftsTable, def.table, def.ftsTable, def.columns, def.columns
        );
        tx.execute(&trigger_sql, []).map_err(|e| e.to_string())?;
        // ... update/delete triggers
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}
```

### Import Flow (commands.rs `import_database_zip`)
- After extract: for each DB folder → `db_register(path, schema)` → `db_rebuild_fts(db_id)`

### Delete from settings-config
- `FTS_DEFINITIONS` const
- `rebuildFtsIfNeeded` function

---

## Phase 4: ArticleMode / UpToDate (Week 2-3)

1. Register UpToDate DBs on init (manifest scan → `db_register` for each).
2. `ArticleMode.js`:
   - Remove `initSqlJs`, `sqlJs`, `db`, `searchDb`
   - `loadDatabase(path)` → `db_id = await invoke("db_register", { path, schema })`
   - `query(sql, params)` → `await invoke("db_query", { db_id: this.dbId, sql, params })`
   - `searchDb` queries → same with `this.searchDbId`

---

## Phase 5: Cleanup (Week 3)

1. Delete: `SqlJsEngine.js`, `SqlJsWorker-BR1Eo-oJ.js`, `DatabaseCacheManager.js`, `IndexedDBMigrationService.js` (verify unused).
2. `scripts/vendor-map.json`: remove `sql.js` entry.
3. `vite.config.js`: remove `/sql-wasm/` static route if present.
4. `cargo check --features fts5` (ensure fts5 enabled).
5. Full regression test all 6 adapter types.

---

## Testing Matrix (Banks Available on Disk)

| Platform | Type | DB Files | Adapter |
|----------|------|----------|---------|
| uworld | question-bank | `uworld-step2-2025`, `uworld-library` | UworldAdapter |
| amboss | library | `amboss-library`, `amboss-internal-medicine` | AmbossAdapter |
| uptodate | library | `uptodate` | ArticleDatabaseAdapter / ArticleMode |
| nbme | question-bank | `nbme` | NbmeAdapter |
| lexi-drugs | library | `lexi-drugs-2024` | LexiDrugsDatabaseAdapter |
| flashcard | flashcard | embedded | FlashcardViewer |

---

## Open Decisions (Resolved)

| Decision | Resolution |
|----------|------------|
| PWA support | Dropped — PWA abandoned |
| Max concurrent DBs | 4 |
| FTS5 feature | Enabled in `rusqlite` (default) |
| Schema versioning | `db_register` stores schema JSON; migrate on change |
| IndexedDB / PWA | Removed |

---

## Next Action

**Start Phase 1 implementation** → `src-tauri/src/db_pool.rs` + `db_commands.rs` + register in `lib.rs`.