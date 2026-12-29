// src-tauri/src/db_commands.rs
// Content-DB query commands (db_query, db_register, db_close, db_list,
// db_search, db_search_questions, db_toc_search, db_toc_index).

use crate::db_pool::DbPool;
use crate::paths::local_databases_dir;
use base64::Engine;
use rusqlite::{params, params_from_iter, Connection, ToSql, types::ValueRef};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::{command, State};

#[derive(Debug, Serialize, Deserialize)]
pub struct DbInfo {
    pub id: String,
    pub path: String,
    pub size: u64,
}

#[derive(Debug, Deserialize)]
pub struct QueryRequest {
    pub db_id: String,
    pub sql: String,
    pub params: Vec<serde_json::Value>,
}

#[derive(Debug, Deserialize)]
pub struct SearchRequest {
    pub db_id: String,
    pub query: String,
    #[serde(default = "default_search_limit")]
    pub limit: u32,
}

fn default_search_limit() -> u32 {
    20
}

/// A question-bank text search.
///
/// `db_search` returns a page of CONTENT rows - the library search shows a
/// snippet per hit. A question bank stores FOUR Search rows per question
/// (title, question, explanation, and one per answer choice), so that page
/// holds the same question up to four times and the 200-row page covers a
/// fraction of the matches.
///
/// This groups by question and reports the true number of matches, so the UI
/// can say "42 of 318" instead of silently showing a page.
#[derive(Debug, Deserialize)]
pub struct QuestionSearchRequest {
    pub db_id: String,
    pub query: String,
    #[serde(default = "default_question_search_limit")]
    pub limit: u32,
}

fn default_question_search_limit() -> u32 {
    50
}

/// How many matching ids a bank search may report. A bank holds a few
/// thousand questions, so this covers every bank we ship - and the match
/// count above says when the cap was reached.
const MAX_QUESTION_IDS: u32 = 5_000;

#[derive(Debug, Serialize)]
pub struct QuestionSearchResult {
    /// How many questions match in total - the page below can be shorter.
    pub total: u64,
    /// The matching questions: { id, title, content }.
    pub questions: Vec<serde_json::Value>,
    /// The id of EVERY matching question, so a caller can select them all
    /// without asking again. Capped - a bank has a few thousand questions,
    /// and the count above says when the cap was reached.
    pub ids: Vec<i64>,
}

#[derive(Debug, Deserialize)]
pub struct TocSearchRequest {
    pub db_id: String,
    pub query: String,
    #[serde(default = "default_search_limit")]
    pub limit: u32,
    #[serde(default)]
    pub offset: u32,
}

#[derive(Debug, Deserialize)]
pub struct RegisterRequest {
    pub path: String,
    #[serde(default)]
    pub db_id: Option<String>,
    pub schema: serde_json::Value,
}

/// Resolve a db_id to its SQLite file path.
/// Order: pool registry (db_register) → direct file → folder with same-named
/// db → folder containing any sqlite-ish file.
///
/// Renderer-supplied ids must use the `local:` scheme and a plain resource
/// name (no path separators, no `..`, no NUL). Resolved files must live inside
/// the local-databases root (symlink escapes are rejected).
pub(crate) fn resolve_path_with(pool: &DbPool, db_id: &str) -> Result<std::path::PathBuf, String> {
    if let Some(p) = pool.known_path(db_id) {
        return Ok(p);
    }
    resolve_path(db_id)
}

/// Heuristic resolution when a db_id was never registered explicitly.
fn resolve_path(db_id: &str) -> Result<std::path::PathBuf, String> {
    if !db_id.starts_with("local:") {
        return Err(format!("db id must use the local: scheme: {db_id}"));
    }
    let name = db_id.strip_prefix("local:").unwrap_or("");
    if name.is_empty() {
        return Err("db id must use the local: scheme: local:".to_string());
    }
    if name.contains('/') || name.contains('\\') || name.contains("..") || name.contains('\0') {
        return Err(format!("db id must use the local: scheme: {db_id}"));
    }

    let base = local_databases_dir();
    let direct = base.join(name);
    let folder_name_lower = name.to_lowercase();

    // 1. Direct file at base root (with/without extension)
    if direct.is_file() {
        return confine_resolved_path(&base, &direct);
    }
    for ext in &[ ".db", ".sqlite", ".sqlite3" ] {
        let p = base.join(format!("{name}{ext}"));
        if p.is_file() {
            return confine_resolved_path(&base, &p);
        }
    }

    // 2. Folder named after the resource, containing same-named db file
    let folder = base.join(name);
    for ext in &[ ".db", ".sqlite", ".sqlite3" ] {
        let p = folder.join(format!("{name}{ext}"));
        if p.is_file() {
            return confine_resolved_path(&base, &p);
        }
    }

    // v0.15: a folder that carries a manifest is authoritative about which
    // db it is - the manifest's primaryDb names the real file, which is what
    // fixes e.g. a "drug-reference-2024" folder declaring primaryDb "1_patch_f".
    // The heuristic below only runs for folders without a usable manifest.
    if folder.is_dir() {
        if let Some(primary) = crate::resource_manifest::primary_db_for_folder(&folder) {
            let p = folder.join(&primary);
            if p.is_file() {
                return confine_resolved_path(&base, &p);
            }
        }
    }

    // 3. Folder with any sqlite-ish file inside (single DB folder layout).
    //    Multi-DB folders (e.g. clinical-workflow-core has clinical-workflow.db + fcontentsearch.db)
    //    should be registered explicitly via db_register; this heuristic only
    //    covers the common single-file case: skip empty files, prefer a file
    //    whose stem matches the folder name, then alphabetical.
    if folder.is_dir() {
        if let Some(p) = db_file_in_folder(&folder, &folder_name_lower) {
            return confine_resolved_path(&base, &p);
        }
    }

    // 4. A folder whose name differs from the id only in separators or case.
    //
    //    The importer and the renderer used to sanitize a resource name
    //    differently - the Rust kept underscores, the JS turned them into
    //    dashes - so a bank imported before the two were made to agree has a
    //    folder the id does not match exactly ("sample_bank_2024" vs
    //    "sample-bank-2024"). Comparing the names without their
    //    separators finds it, so an existing import does not have to be
    //    redone.
    let wanted = normalize_separators(name);
    if !wanted.is_empty() {
        if let Ok(entries) = std::fs::read_dir(&base) {
            let mut hits: Vec<std::path::PathBuf> = entries
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.is_dir())
                .filter(|p| {
                    normalize_separators(&p.file_name().and_then(|n| n.to_str()).unwrap_or(""))
                        == wanted
                })
                .collect();
            hits.sort();
            for hit in hits {
                let hit_name = hit
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_lowercase();
                if let Some(p) = db_file_in_folder(&hit, &hit_name) {
                    return confine_resolved_path(&base, &p);
                }
            }
        }
    }

    // Fallback: direct path (open surfaces a clear error). The lexical join is
    // under the root; canonicalization only applies when the file exists.
    confine_resolved_path(&base, &direct)
}

/// Require a resolved content-db path to live inside the local-databases root.
///
/// If the file exists, canonicalize it so a symlinked resource folder/file
/// pointing outside the root is rejected. If it does not exist, the lexical
/// join is already under the root (callers only ever join under `base`) and is
/// returned so the pool surfaces "content db not found".
fn confine_resolved_path(base: &std::path::Path, candidate: &std::path::Path) -> Result<std::path::PathBuf, String> {
    if candidate.exists() {
        let canon = candidate
            .canonicalize()
            .map_err(|e| format!("failed to resolve db path: {e}"))?;
        let canon_base = base
            .canonicalize()
            .map_err(|e| format!("failed to resolve local databases dir: {e}"))?;
        if !canon.starts_with(&canon_base) {
            return Err("db path escapes the local-databases root".to_string());
        }
        return Ok(canon);
    }
    Ok(candidate.to_path_buf())
}

/// Find the database file inside a resource folder.
///
/// Prefers a file whose stem matches the folder name, then falls back to
/// alphabetical order. 0-byte placeholders are skipped.
fn db_file_in_folder(
    folder: &std::path::Path,
    folder_name_lower: &str,
) -> Option<std::path::PathBuf> {
    let entries = std::fs::read_dir(folder).ok()?;
    let mut candidates: Vec<(bool, std::path::PathBuf)> = Vec::new();
    for e in entries.flatten() {
        let p = e.path();
        if !p.is_file() {
            continue;
        }
        let fname = p
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        if !(fname.ends_with(".db")
            || fname.ends_with(".sqlite")
            || fname.ends_with(".sqlite3")
            || fname.ends_with(".bin"))
        {
            continue;
        }
        let len = std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
        if len == 0 {
            continue; // 0-byte placeholder (e.g. DiagPro.db)
        }
        let stem = p
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();
        let stem_matches = !stem.is_empty()
            && (folder_name_lower.contains(&stem) || stem.contains(&folder_name_lower));
        candidates.push((stem_matches, p));
    }
    candidates.sort_by(|a, b| {
        b.0.cmp(&a.0) // stem match first
            .then_with(|| a.1.cmp(&b.1))
    });
    candidates.first().map(|(_, p)| p.clone())
}

/// What a resource id and a folder name agree on: lowercase, with the
/// separators (-, _, space) removed.
fn normalize_separators(value: &str) -> String {
    value
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect()
}

// ---------------------------------------------------------------------------
// Index bootstrap
// ---------------------------------------------------------------------------
//
// The pre-Rust app ran `ensureIndexes(db)` every time it opened a content
// database (settings-config.js, commit 8ece45d). The Rust port moved the FTS
// half into an FTS rebuild but left the import hook as a stub that logged
// "scheduled rebuild" and did nothing - so since the content-DB migration no
// content database has carried the regular indexes either. Question banks
// ship with no `idx_*` index at all, which turns every subId/sysId filter
// into a full table scan.
//
// Definitions are ported verbatim from the old INDEX_DEFINITIONS. A
// definition whose source table does not exist in this database kind is
// skipped, exactly as the JS did.

const INDEX_DEFINITIONS: &[(&str, &str, &[&str])] = &[
    ("TOC", "idx_toc_parent", &["parentId"]),
    // The TOC of a large library holds hundreds of thousands of entries and
    // is walked level by level. (parentId, id) lets a level be paged with a
    // keyset cursor (id > ?) instead of an OFFSET scan.
    ("TOC", "idx_toc_parent_id", &["parentId", "id"]),
    ("Docs", "idx_docs_id", &["id"]),
    ("field", "idx_field_doc", &["document_id", "fieldtype_id"]),
    ("document", "idx_document_chapter", &["chapter_id"]),
    ("Questions", "idx_questions_sub", &["subId"]),
    ("Questions", "idx_questions_sys", &["sysId"]),
    ("Answers", "idx_answers_qid", &["qId"]),
    ("Subjects", "idx_subjects_name", &["name"]),
];

/// FTS tables the old app created over the content tables. These have no
/// reader yet (the shipped `Search` table is what the search path uses), so
/// they are built on demand by the search path rather than on every open.
const FTS_DEFINITIONS: &[(&str, &str, &[&str])] = &[
    ("Docs", "docs_fts", &["title", "doc"]),
    ("TOC", "toc_fts", &["name"]),
    ("document", "document_fts", &["title"]),
];

/// Indexes that carry a `WHERE` clause, so their SQL is not just
/// `ON table(columns)`. Kept apart from INDEX_DEFINITIONS for that reason.
const PARTIAL_INDEXES: &[(&str, &str, &str)] = &[
    // The root of a library's table of contents is mostly articles
    // (an article-parts library: 20 648 of 20 676 root rows) and the navigation is the small
    // set of rows without a document. Without this index the categories
    // query scans the whole root level and sorts the result - 42 ms cold on
    // the 197 192 row article-parts TOC. Only ~1 671 rows of the table carry a
    // null/zero docId, so the index itself is tiny.
    (
        "idx_toc_categories",
        "TOC",
        "CREATE INDEX IF NOT EXISTS \"idx_toc_categories\" ON \"TOC\"(parentId, id) WHERE docId IS NULL OR docId = 0",
    ),
];

/// Does an object with this name exist? Covers tables, FTS virtual tables
/// (sqlite_master type='table') and regular indexes (type='index') - the
/// bootstrap has to see both kinds to stay idempotent.
pub(crate) fn object_exists(conn: &Connection, name: &str) -> Result<bool, String> {
    let n: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE name = ?1 AND type IN ('table', 'index')",
            params![name],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok(n > 0)
}

/// Create the regular indexes on a freshly opened content database.
/// Idempotent (every index is guarded by an existence check) and never
/// fatal: a database that refuses the index is still perfectly usable,
/// just slower.
pub fn ensure_indexes(conn: &Connection) {
    for (table, index, columns) in INDEX_DEFINITIONS {
        match (object_exists(conn, index), object_exists(conn, table)) {
            (Ok(true), _) => continue, // already there
            (_, Ok(false)) => continue, // table not in this database kind
            (Err(e), _) | (_, Err(e)) => {
                eprintln!("[db] index check failed for {index}: {e}");
                continue;
            }
            _ => {}
        }
        let cols = columns.join(", ");
        if let Err(e) = conn.execute(
            &format!("CREATE INDEX IF NOT EXISTS \"{index}\" ON \"{table}\"({cols})"),
            [],
        ) {
            eprintln!("[db] index {index} on {table} skipped: {e}");
        }
    }

    for (index, table, sql) in PARTIAL_INDEXES {
        match (object_exists(conn, index), object_exists(conn, table)) {
            (Ok(true), _) => continue, // already there
            (_, Ok(false)) => continue, // table not in this database kind
            (Err(e), _) | (_, Err(e)) => {
                eprintln!("[db] index check failed for {index}: {e}");
                continue;
            }
            _ => {}
        }
        if let Err(e) = conn.execute(sql, []) {
            eprintln!("[db] index {index} on {table} skipped: {e}");
        }
    }
}

/// Build the FTS index over one content table.
///
/// External-content FTS5: the index stores only the tokenized copy, the
/// source table stays authoritative. The delete/update triggers must use
/// the special 'delete' command - a plain INSERT on a deleted row would
/// add a second copy to the index instead of removing the old one.
fn create_fts(conn: &Connection, table: &str, fts_table: &str, columns: &[&str]) -> Result<(), String> {
    let cols = columns.join(", ");
    let new_vals = columns
        .iter()
        .map(|c| format!("new.{c}"))
        .collect::<Vec<_>>()
        .join(", ");
    let old_vals = columns
        .iter()
        .map(|c| format!("old.{c}"))
        .collect::<Vec<_>>()
        .join(", ");

    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    tx.execute(
        &format!(
            "CREATE VIRTUAL TABLE IF NOT EXISTS \"{fts_table}\" USING fts5({cols}, content='{table}', content_rowid='rowid')"
        ),
        [],
    )
    .map_err(|e| e.to_string())?;
    tx.execute(
        &format!("INSERT INTO \"{fts_table}\"(rowid, {cols}) SELECT rowid, {cols} FROM \"{table}\""),
        [],
    )
    .map_err(|e| e.to_string())?;
    tx.execute_batch(&format!(
        "CREATE TRIGGER IF NOT EXISTS \"{fts_table}_ai\" AFTER INSERT ON \"{table}\" BEGIN
             INSERT INTO \"{fts_table}\"(rowid, {cols}) VALUES (new.rowid, {new_vals});
         END;
         CREATE TRIGGER IF NOT EXISTS \"{fts_table}_ad\" AFTER DELETE ON \"{table}\" BEGIN
             INSERT INTO \"{fts_table}\"(\"{fts_table}\", rowid, {cols}) VALUES ('delete', old.rowid, {old_vals});
         END;
         CREATE TRIGGER IF NOT EXISTS \"{fts_table}_au\" AFTER UPDATE ON \"{table}\" BEGIN
             INSERT INTO \"{fts_table}\"(\"{fts_table}\", rowid, {cols}) VALUES ('delete', old.rowid, {old_vals});
             INSERT INTO \"{fts_table}\"(rowid, {cols}) VALUES (new.rowid, {new_vals});
         END;"
    ))
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())
}

/// Build every FTS index this database kind supports. Idempotent.
pub fn ensure_fts(conn: &Connection) {
    for (table, fts_table, columns) in FTS_DEFINITIONS {
        ensure_fts_table(conn, table, fts_table, columns);
    }
}

/// Build one FTS index, if its source table exists and the index is not
/// there yet. Idempotent, never fatal.
pub fn ensure_fts_table(conn: &Connection, table: &str, fts_table: &str, columns: &[&str]) {
    match (object_exists(conn, fts_table), object_exists(conn, table)) {
        (Ok(true), _) => return, // already built
        (_, Ok(false)) => return, // table not in this database kind
        (Err(e), _) | (_, Err(e)) => {
            eprintln!("[db] fts check failed for {fts_table}: {e}");
            return;
        }
        _ => {}
    }
    if let Err(e) = create_fts(conn, table, fts_table, columns) {
        eprintln!("[db] fts {fts_table} on {table} skipped: {e}");
    }
}

/// Is the table an FTS virtual table? The shipped `Search` table is one in
/// some libraries and a plain table in others, and `MATCH` only works on the
/// former.
fn is_fts_table(conn: &Connection, name: &str) -> Result<bool, String> {
    let sql: Option<String> = conn
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name = ?1",
            params![name],
            |r| r.get(0),
        )
        .ok();
    Ok(sql
        .map(|s| s.to_ascii_uppercase().contains("CREATE VIRTUAL TABLE"))
        .unwrap_or(false))
}

/// Does the table have this column? The TOC of some libraries carries
/// `section` and `audience` (article-parts) and others do not.
fn column_exists(conn: &Connection, table: &str, column: &str) -> Result<bool, String> {
    let mut stmt = conn
        .prepare(&format!("PRAGMA table_info(\"{table}\")"))
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|e| e.to_string())?;
    for name in rows {
        if name.map_err(|e| e.to_string())? == column {
            return Ok(true);
        }
    }
    Ok(false)
}

/// FTS4 declares its numeric columns as Real, so an id can come back as
/// 1012.0. Keep ids integral - the renderer uses them to open a document.
fn json_id(value: serde_json::Value) -> serde_json::Value {
    match &value {
        serde_json::Value::Number(n) if n.is_f64() => {
            let f = n.as_f64().unwrap_or(0.0);
            if f.fract() == 0.0 && f.abs() < 9e15 {
                serde_json::Value::from(f as i64)
            } else {
                value
            }
        }
        _ => value,
    }
}

/// Turn what the user typed into an FTS5 expression.
///
/// Every word is quoted - so punctuation in a name can never be read as FTS
/// syntax - and every word gets a trailing `*`, which makes it a prefix match
/// instead of a whole-word match. The words are ANDed.
///
/// The previous version wrapped the whole query in one quoted phrase, so it
/// only ever matched that exact phrase. Typing `diabet` returned nothing
/// although the libraries say `Diabetes`, and `hypertens` returned nothing
/// although every library carries a `Hypertension` topic: a search box that
/// only worked once the whole word had already been typed. A multi-word query
/// was an adjacency test (`"heart failure"`) rather than "both words appear",
/// which is not how a search box is read.
///
/// A query with no word in it at all (only punctuation) becomes the quoted
/// empty phrase, which matches nothing; a bare empty MATCH expression is an
/// FTS5 syntax error, so that is not an option.
fn quote_fts_query(query: &str) -> String {
    let tokens: Vec<String> = query
        .split_whitespace()
        .map(|token| token.replace('"', ""))
        .filter(|token| token.chars().any(char::is_alphanumeric))
        .map(|token| format!("\"{token}\"*"))
        .collect();
    if tokens.is_empty() {
        return "\"\"".to_string();
    }
    tokens.join(" ")
}

/// Escape a LIKE pattern.
fn escape_like(query: &str) -> String {
    query
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

/// Search a content database for text.
///
/// The strategy depends on what the database actually has:
///
///   1. a shipped FTS `Search` table (qbank-library, every question bank)
///      - a MATCH against the content column;
///   2. a plain `Search` table (article-parts) - LIKE over text and content,
///      because `MATCH` is not valid on a normal table;
///   3. no `Search` table at all (study-library) - the FTS index over
///      `Docs` that ensure_fts builds.
///
/// The renderer used to hardcode `WHERE content MATCH ?` against the table
/// named by the schema, which silently returned nothing for 2 and 3.
pub(crate) fn search_rows(conn: &Connection, query: &str, limit: u32) -> Result<Vec<serde_json::Value>, String> {
    let limit = limit.clamp(1, 200);
    let mut out = Vec::new();

    if object_exists(conn, "Search")? {
        if is_fts_table(conn, "Search")? {
            let sql = "SELECT text, contentId, content FROM Search WHERE content MATCH ?1 LIMIT ?2";
            let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(params![quote_fts_query(query), limit], |row| {
                    // SELECT text, contentId, content - the title is the
                    // first column, the id the second.
                    let mut map = serde_json::Map::new();
                    map.insert("id".into(), json_id(value_ref_to_json(row.get_ref(1)?)));
                    map.insert("title".into(), value_ref_to_json(row.get_ref(0)?));
                    map.insert("content".into(), value_ref_to_json(row.get_ref(2)?));
                    Ok(serde_json::Value::Object(map))
                })
                .map_err(|e| e.to_string())?;
            for r in rows {
                out.push(r.map_err(|e| e.to_string())?);
            }
            return Ok(out);
        }
        // A plain Search table: MATCH is not valid on it.
        let pattern = format!("%{}%", escape_like(query));
        let sql = "SELECT text, contentId, content FROM Search
                   WHERE text LIKE ?1 ESCAPE '\\' OR content LIKE ?1 ESCAPE '\\'
                   LIMIT ?2";
        let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![pattern, limit], |row| {
                let mut map = serde_json::Map::new();
                map.insert("id".into(), json_id(value_ref_to_json(row.get_ref(1)?)));
                map.insert("title".into(), value_ref_to_json(row.get_ref(0)?));
                map.insert("content".into(), value_ref_to_json(row.get_ref(2)?));
                Ok(serde_json::Value::Object(map))
            })
            .map_err(|e| e.to_string())?;
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
        return Ok(out);
    }

    // No Search table: search the documents through the FTS index over Docs.
    if object_exists(conn, "Docs")? {
        ensure_fts_table(conn, "Docs", "docs_fts", &["title", "doc"]);
        if !object_exists(conn, "docs_fts")? {
            return Ok(out);
        }
        let sql = "SELECT d.title, d.id, d.doc FROM docs_fts f
                   JOIN Docs d ON d.rowid = f.rowid
                   WHERE docs_fts MATCH ?1 LIMIT ?2";
        let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![quote_fts_query(query), limit], |row| {
                let mut map = serde_json::Map::new();
                map.insert("id".into(), json_id(value_ref_to_json(row.get_ref(1)?)));
                map.insert("title".into(), value_ref_to_json(row.get_ref(0)?));
                map.insert("content".into(), value_ref_to_json(row.get_ref(2)?));
                Ok(serde_json::Value::Object(map))
            })
            .map_err(|e| e.to_string())?;
        for r in rows {
            out.push(r.map_err(|e| e.to_string())?);
        }
    }

    Ok(out)
}

/// The questions of a bank matching a text query - one row per question.
///
/// The strategy is picked from what the database actually has, for the same
/// reason it is picked in `search_rows`: `MATCH` is only valid on an FTS
/// virtual table, and the shipped `Search` table is a plain table in
/// an article-parts library.
///
/// The `type` column says what a row holds: 0 = title, 1 = question,
/// 2 = explanation, 3 = answer choice. The answers are left out - they are
/// five times the size of everything else and every question offers them as
/// distractors, so they match constantly.
pub fn search_questions(
    conn: &Connection,
    query: &str,
    limit: u32,
) -> Result<QuestionSearchResult, String> {
    let limit = limit.clamp(1, 200);
    let mut result = QuestionSearchResult {
        total: 0,
        questions: Vec::new(),
        ids: Vec::new(),
    };
    if !object_exists(conn, "Search")? {
        return Ok(result);
    }
    if !column_exists(conn, "Search", "contentId")? {
        return Ok(result);
    }
    let has_type = column_exists(conn, "Search", "type")?;

    if is_fts_table(conn, "Search")? {
        // The `type` column only carries the 0=title / 1=question /
        // 2=explanation convention in some banks. In others it holds the
        // question text itself (some banks ship it that way), and filtering
        // on it would match nothing at all. Only filter when it is numeric.
        let numeric_type = has_type
            && conn
                .query_row(
                    "SELECT 1 FROM Search WHERE typeof(type) = 'integer' LIMIT 1",
                    [],
                    |r| r.get::<_, i64>(0),
                )
                .is_ok();
        let type_filter = if numeric_type { " AND type IN (0,1,2)" } else { "" };
        // The whole table is matched, not just the `content` column: a bank
        // may keep the question in `text` and the explanation in `content`,
        // or the other way round. Matching the table
        // searches both, plus the topic.
        let sql = format!(
            "SELECT s.contentId, s.text, s.content
             FROM Search s
             JOIN (SELECT contentId, MIN(rowid) AS first_row
                   FROM Search WHERE Search MATCH ?1{type_filter}
                   GROUP BY contentId) g ON s.rowid = g.first_row
             ORDER BY g.first_row LIMIT ?2"
        );
        let count_sql = format!(
            "SELECT COUNT(DISTINCT contentId) FROM Search WHERE Search MATCH ?1{type_filter}"
        );
        let pattern = quote_fts_query(query);
        result.total = conn
            .query_row(&count_sql, params![pattern], |r| r.get::<_, i64>(0))
            .unwrap_or(0) as u64;
        // Every matching id, so the caller can select the whole set. The
        // order is the bank's own first-match order (MIN(rowid)), so the
        // same query always returns the same list - DISTINCT alone left the
        // order up to the query planner.
        let ids_sql = format!(
            "SELECT contentId FROM Search WHERE Search MATCH ?1{type_filter} \
             GROUP BY contentId ORDER BY MIN(rowid) LIMIT ?2"
        );
        let mut stmt = conn.prepare(&ids_sql).map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![pattern, MAX_QUESTION_IDS], |row| row.get::<_, i64>(0))
            .map_err(|e| e.to_string())?;
        for r in rows {
            result.ids.push(r.map_err(|e| e.to_string())?);
        }
        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![pattern, limit], |row| {
                let mut map = serde_json::Map::new();
                map.insert("id".into(), json_id(value_ref_to_json(row.get_ref(0)?)));
                map.insert("title".into(), value_ref_to_json(row.get_ref(1)?));
                map.insert("content".into(), value_ref_to_json(row.get_ref(2)?));
                Ok(serde_json::Value::Object(map))
            })
            .map_err(|e| e.to_string())?;
        for r in rows {
            result.questions.push(r.map_err(|e| e.to_string())?);
        }
        return Ok(result);
    }

    // A plain Search table: MATCH is not valid on it.
    let pattern = format!("%{}%", escape_like(query));
    let sql = "SELECT contentId, text, content FROM Search
               WHERE text LIKE ?1 ESCAPE '\\' OR content LIKE ?1 ESCAPE '\\'
               LIMIT ?2";
    result.total = conn
        .query_row(
            "SELECT COUNT(DISTINCT contentId) FROM Search
             WHERE text LIKE ?1 ESCAPE '\\' OR content LIKE ?1 ESCAPE '\\'",
            params![pattern],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0) as u64;
    let mut stmt = conn
        .prepare(
            "SELECT contentId FROM Search
             WHERE text LIKE ?1 ESCAPE '\\' OR content LIKE ?1 ESCAPE '\\'
             GROUP BY contentId ORDER BY MIN(rowid) LIMIT ?2",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![pattern, MAX_QUESTION_IDS], |row| row.get::<_, i64>(0))
        .map_err(|e| e.to_string())?;
    for r in rows {
        result.ids.push(r.map_err(|e| e.to_string())?);
    }
    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![pattern, limit], |row| {
            let mut map = serde_json::Map::new();
            map.insert("id".into(), json_id(value_ref_to_json(row.get_ref(0)?)));
            map.insert("title".into(), value_ref_to_json(row.get_ref(1)?));
            map.insert("content".into(), value_ref_to_json(row.get_ref(2)?));
            Ok(serde_json::Value::Object(map))
        })
        .map_err(|e| e.to_string())?;
    for r in rows {
        result.questions.push(r.map_err(|e| e.to_string())?);
    }
    Ok(result)
}

/// Search the questions of a question bank, by database id.
pub fn search_questions_database(
    pool: &DbPool,
    db_id: &str,
    query: &str,
    limit: u32,
) -> Result<QuestionSearchResult, String> {
    let path = resolve_path_with(pool, db_id)?;
    pool.with_conn(db_id, &path, |conn| {
        search_questions(conn, query, limit)
    })
}

/// Search the questions of a question bank for text.
#[command]
pub async fn db_search_questions(
    pool: State<'_, Arc<DbPool>>,
    req: QuestionSearchRequest,
) -> Result<QuestionSearchResult, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let path = resolve_path_with(pool.as_ref(), &req.db_id)?;
        pool.with_conn(&req.db_id, &path, |conn| {
            search_questions(conn, &req.query, req.limit)
        })
    })
    .await
    .map_err(|e| format!("db_search_questions task failed: {e}"))?
}

pub(crate) fn value_ref_to_json(v: ValueRef<'_>) -> serde_json::Value {
    match v {
        ValueRef::Null => serde_json::Value::Null,
        ValueRef::Integer(i) => serde_json::Value::Number(serde_json::Number::from(i)),
        ValueRef::Real(f) => serde_json::Number::from_f64(f).map(serde_json::Value::Number).unwrap_or(serde_json::Value::Null),
        ValueRef::Text(s) => serde_json::Value::String(String::from_utf8_lossy(s).into_owned()),
        ValueRef::Blob(b) => serde_json::Value::String(base64::engine::general_purpose::STANDARD.encode(b)),
    }
}

pub(crate) fn json_params_to_rusqlite(params: Vec<serde_json::Value>) -> Vec<Box<dyn ToSql>> {
    params
        .into_iter()
        .map(|v| match v {
            serde_json::Value::Null => Box::new(None::<String>) as Box<dyn ToSql>,
            serde_json::Value::Bool(b) => Box::new(b) as Box<dyn ToSql>,
            serde_json::Value::Number(n) => {
                if n.is_i64() {
                    Box::new(n.as_i64().unwrap()) as Box<dyn ToSql>
                } else if n.is_u64() {
                    Box::new(n.as_u64().unwrap()) as Box<dyn ToSql>
                } else {
                    Box::new(n.as_f64().unwrap()) as Box<dyn ToSql>
                }
            }
            serde_json::Value::String(s) => Box::new(s) as Box<dyn ToSql>,
            serde_json::Value::Array(_) | serde_json::Value::Object(_) => {
                Box::new(v.to_string()) as Box<dyn ToSql>
            }
        })
        .collect()
}

/// The blocking half of db_query. Runs on the blocking pool, never on the
/// async runtime: a query that scans a 69 MB bank would otherwise stall
/// every other command behind it.

fn sql_starts_with_attach_or_detach(sql: &str) -> bool {
    let mut s = sql.trim_start();
    // Skip leading line/block comments.
    loop {
        if s.starts_with("--") {
            match s.find('\n') {
                Some(pos) => { s = s[pos + 1..].trim_start(); continue; }
                None => return false,
            }
        } else if s.starts_with("/*") {
            match s.find("*/") {
                Some(pos) => { s = s[pos + 2..].trim_start(); continue; }
                None => return false,
            }
        } else {
            break;
        }
    }
    let head: String = s.chars().take(7).flat_map(|c| c.to_uppercase()).collect();
    head.starts_with("ATTACH") || head.starts_with("DETACH")
}
/// Row/byte caps for renderer-supplied db_query. Largest legit results:
/// whole-bank `SELECT id, subId, sysId FROM Questions` (a few thousand narrow
/// rows) and a single article/document row (a few MB). 20k rows / 32 MiB leaves
/// headroom for real banks while stopping an unbounded dump.
const MAX_QUERY_ROWS: usize = 20_000;
const MAX_QUERY_BYTES: usize = 32 * 1024 * 1024;

fn query_rows(pool: &DbPool, req: &QueryRequest) -> Result<Vec<serde_json::Value>, String> {
    query_rows_with_limits(pool, req, MAX_QUERY_ROWS, MAX_QUERY_BYTES)
}

/// The read-only query path, with explicit caps so tests can exercise the
/// limit without building a 20k-row fixture.
fn query_rows_with_limits(
    pool: &DbPool,
    req: &QueryRequest,
    max_rows: usize,
    max_bytes: usize,
) -> Result<Vec<serde_json::Value>, String> {
    let path = resolve_path_with(pool, &req.db_id)?;
    pool.with_conn(&req.db_id, &path, |conn| {
        let mut stmt = conn.prepare(&req.sql).map_err(|e| e.to_string())?;

        // Renderer SQL is read-only. The writable pool exists so Rust can build
        // indexes/FTS; the renderer must never write through it.
        // ATTACH/DETACH are connection-level side effects that sqlite3_stmt_readonly
        // may classify as read-only, but they can mount other files.
        if !stmt.readonly() || sql_starts_with_attach_or_detach(&req.sql) {
            return Err("WRITE_NOT_ALLOWED: db_query only runs read-only SQL".to_string());
        }

        let params = json_params_to_rusqlite(req.params.clone());
        let cols: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
        let rows = stmt
            .query_map(params_from_iter(params), |row| {
                let mut map = serde_json::Map::new();
                for (i, name) in cols.iter().enumerate() {
                    let val_ref = row.get_ref(i)?;
                    map.insert(name.clone(), value_ref_to_json(val_ref));
                }
                Ok(serde_json::Value::Object(map))
            })
            .map_err(|e| e.to_string())?;

        let mut out = Vec::new();
        let mut total_bytes: usize = 0;
        for r in rows {
            let value = r.map_err(|e| e.to_string())?;
            // Pragmatic size check: serialize this row once to count bytes.
            // Bounded by max_rows/max_bytes, so this stays cheap in practice.
            total_bytes += serde_json::to_vec(&value).map(|b| b.len()).unwrap_or(0);
            out.push(value);
            if out.len() > max_rows || total_bytes > max_bytes {
                return Err(format!(
                    "QUERY_TOO_LARGE: result exceeds cap (rows {}, bytes {}, cap {} rows / {} bytes)",
                    out.len(),
                    total_bytes,
                    max_rows,
                    max_bytes
                ));
            }
        }
        Ok(out)
    })
}

#[command]
pub async fn db_query(
    pool: State<'_, Arc<DbPool>>,
    req: QueryRequest,
) -> Result<Vec<serde_json::Value>, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || query_rows(&pool, &req))
        .await
        .map_err(|e| format!("db_query task failed: {e}"))?
}


/// Which file a registration should actually open.
///
/// v0.15: when the folder of this file carries a valid manifest, the manifest
/// is authoritative about which db the *folder* is - the db_id derives from the
/// primaryDb stem, not from the caller-supplied path stem. This reconciles a
/// folder whose name/db pair disagrees with its manifest (e.g.
/// "qbankSTEP2-2025" vs "qbank-step2-2025"), where the legacy file-stem
/// derivation produced a db_id that never matched the file.
///
/// An explicit db_id means the caller named the file it wants, so the manifest
/// must NOT redirect it. `clinical-workflow-core` is the case that proves it: its
/// manifest declares `clinical-workflow.db` as primaryDb, but the folder also ships
/// `fcontentsearch.db` - redirecting that registration to the primary would
/// register the main DB under the search id, and every search would look for a
/// `Search` table in the wrong file.
fn effective_db_path(
    path: &std::path::Path,
    explicit_db_id: bool,
) -> (std::path::PathBuf, Option<String>) {
    if explicit_db_id {
        return (path.to_path_buf(), None);
    }
    if let Some(parent) = path.parent() {
        if let Some(primary) = crate::resource_manifest::primary_db_for_folder(parent) {
            let primary_path = parent.join(&primary);
            if primary_path.is_file() {
                let stem = std::path::Path::new(&primary)
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .map(|s| s.to_string());
                return (primary_path, stem);
            }
        }
    }
    (path.to_path_buf(), None)
}

/// Resolve a `db_register` path against the local-databases root.
///
/// The renderer builds relative paths as `local-databases/<name>/<primaryDb>`
/// (settings-config.js) / `ClinicalWorkflow.js` / `DatabaseReaderAdapter.js`),
/// which already carries the root folder's own name. Joining that verbatim
/// under the root doubled the segment
/// (`.../local-databases/local-databases/<name>/...`), so a relative path is
/// normalized first: a leading `./` and one leading `local-databases`
/// component are stripped before the join.
///
/// Absolute paths are rejected. Every real renderer caller sends a relative
/// path under the local-databases root; allowing absolute paths would let the
/// renderer register (and then query) any readable SQLite file on the machine.
///
/// A relative path that climbs out of the root with `..` is rejected: the pool
/// would otherwise open a database the content root does not own.
pub(crate) fn normalize_register_path(
    base: &std::path::Path,
    raw: &std::path::Path,
) -> Result<std::path::PathBuf, String> {
    use std::path::Component;

    if raw.is_absolute() {
        return Err(format!(
            "database path must be relative to the local-databases root: {}",
            raw.display()
        ));
    }

    let mut components = raw.components().peekable();
    // A leading "./" says nothing about where the file is.
    while matches!(components.peek(), Some(Component::CurDir)) {
        components.next();
    }
    // The renderer prefixes a relative path with the root folder's own name.
    if matches!(components.peek(), Some(Component::Normal(c)) if c.to_str() == Some("local-databases"))
    {
        components.next();
    }

    // Normalize lexically: `..` pops one component, and popping past the start
    // means the result would land outside the root.
    let mut normalized = std::path::PathBuf::new();
    for component in components {
        match component {
            Component::ParentDir => {
                if !normalized.pop() {
                    return Err(format!(
                        "database path escapes the local-databases root: {}",
                        raw.display()
                    ));
                }
            }
            Component::Normal(part) => normalized.push(part),
            Component::CurDir => {}
            Component::RootDir | Component::Prefix(_) => {
                // Not reachable for a relative path; reject rather than drop it.
                return Err(format!(
                    "database path is not relative to the local-databases root: {}",
                    raw.display()
                ));
            }
        }
    }

    Ok(base.join(normalized))
}

fn register_database(pool: &DbPool, req: &RegisterRequest) -> Result<String, String> {
    // Accept a path relative to the local-databases root. Absolute paths and
    // root escapes are rejected by normalize_register_path.
    let path =
        normalize_register_path(&local_databases_dir(), std::path::Path::new(&req.path))?;
    if !path.is_file() {
        return Err(format!("database file not found: {}", path.display()));
    }
    // Canonicalize and confine (blocks a symlinked folder/file pointing outside
    // the local-databases root).
    let path = confine_resolved_path(&local_databases_dir(), &path)?;

    let (db_path, db_stem_override) = effective_db_path(&path, req.db_id.is_some());

    // db_id: explicit override wins; otherwise derived from the effective
    // primary db (manifest) or the file stem (legacy heuristic).
    let db_id = req
        .db_id
        .clone()
        .unwrap_or_else(|| {
            db_stem_override
                .clone()
                .unwrap_or_else(|| {
                    db_path.file_stem().and_then(|s| s.to_str()).unwrap_or("db").to_string()
                })
        });
    let db_id = format!("local:{db_id}");
    pool.register_path(&db_id, &db_path);
    // Opening can create the query indexes, which is disk work.
    pool.get_or_open(&db_id, &db_path)?;
    Ok(db_id)
}

#[command]
pub async fn db_register(
    pool: State<'_, Arc<DbPool>>,
    req: RegisterRequest,
) -> Result<String, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || register_database(&pool, &req))
        .await
        .map_err(|e| format!("db_register task failed: {e}"))?
}

#[command]
pub async fn db_close(
    pool: State<'_, Arc<DbPool>>,
    db_id: String,
) -> Result<(), String> {
    let pool = pool.inner();
    pool.close(&db_id);
    Ok(())
}

#[command]
pub async fn db_list(
    pool: State<'_, Arc<DbPool>>,
) -> Result<Vec<DbInfo>, String> {
    let pool = pool.inner();
    let ids = pool.list();
    let mut out = Vec::new();
    for id in ids {
        let path = match resolve_path_with(pool, &id) {
            Ok(p) => p,
            Err(_) => continue,
        };
        let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        out.push(DbInfo { id, path: path.to_string_lossy().into_owned(), size });
    }
    Ok(out)
}

/// Search a content database by id. The strategy is picked from what the
/// database has - see search_rows.
pub fn search_database(
    pool: &DbPool,
    db_id: &str,
    query: &str,
    limit: u32,
) -> Result<Vec<serde_json::Value>, String> {
    let path = resolve_path_with(pool, db_id)?;
    pool.with_conn(db_id, &path, |conn| {
        search_rows(conn, query, limit)
    })
}

fn search_content(pool: &DbPool, req: &SearchRequest) -> Result<Vec<serde_json::Value>, String> {
    search_database(pool, &req.db_id, &req.query, req.limit)
}

/// Search the table of contents of a content database.
///
/// The TOC of a large library holds hundreds of thousands of entries
/// (article-parts: 197 192). The name is searched through the FTS index
/// (`toc_fts`, built on demand over TOC(name)) and ranked by bm25, so a
/// search finds every entry instead of the first 200 in id order.
///
/// Falls back to a LIKE scan when the database has no TOC table or the FTS
/// index cannot be built.
pub(crate) fn toc_search_rows(
    conn: &Connection,
    query: &str,
    limit: u32,
    offset: u32,
) -> Result<Vec<serde_json::Value>, String> {
    let limit = limit.clamp(1, 200);
    let mut out = Vec::new();

    if !object_exists(conn, "TOC")? {
        // No table of contents (a drug-reference library keeps its content in other tables) -
        // there is nothing to search.
        return Ok(out);
    }
    {
        // The FTS index is external content over TOC(name); the rowid of the
        // index is the rowid of the TOC row.
        ensure_fts_table(conn, "TOC", "toc_fts", &["name"]);
        if object_exists(conn, "toc_fts")? {
            let has_section = column_exists(conn, "TOC", "section")?;
            let has_audience = column_exists(conn, "TOC", "audience")?;
            let mut columns = "t.id, t.name, t.docId, t.parentId, t.leaf".to_string();
            if has_section {
                columns.push_str(", t.section");
            }
            if has_audience {
                columns.push_str(", t.audience");
            }
            let sql = format!(
                "SELECT {columns} FROM toc_fts f JOIN TOC t ON t.rowid = f.rowid
                 WHERE toc_fts MATCH ?1 ORDER BY rank LIMIT ?2 OFFSET ?3"
            );
            let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map(
                    params![quote_fts_query(query), limit, offset],
                    |row| {
                        let mut map = serde_json::Map::new();
                        map.insert("id".into(), value_ref_to_json(row.get_ref(0)?));
                        map.insert("name".into(), value_ref_to_json(row.get_ref(1)?));
                        map.insert("docId".into(), value_ref_to_json(row.get_ref(2)?));
                        map.insert("parentId".into(), value_ref_to_json(row.get_ref(3)?));
                        map.insert("leaf".into(), value_ref_to_json(row.get_ref(4)?));
                        if has_section {
                            map.insert("section".into(), value_ref_to_json(row.get_ref(5)?));
                        }
                        if has_audience {
                            let i = if has_section { 6 } else { 5 };
                            map.insert("audience".into(), value_ref_to_json(row.get_ref(i)?));
                        }
                        Ok(serde_json::Value::Object(map))
                    },
                )
                .map_err(|e| e.to_string())?;
            for r in rows {
                out.push(r.map_err(|e| e.to_string())?);
            }
            return Ok(out);
        }
    }

    // Fallback: a LIKE scan over the name.
    let pattern = format!("%{}%", escape_like(query));
    let sql = "SELECT id, name, docId, parentId, leaf FROM TOC
               WHERE name LIKE ?1 ESCAPE '\\'
               ORDER BY id LIMIT ?2 OFFSET ?3";
    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![pattern, limit, offset], |row| {
            let mut map = serde_json::Map::new();
            map.insert("id".into(), value_ref_to_json(row.get_ref(0)?));
            map.insert("name".into(), value_ref_to_json(row.get_ref(1)?));
            map.insert("docId".into(), value_ref_to_json(row.get_ref(2)?));
            map.insert("parentId".into(), value_ref_to_json(row.get_ref(3)?));
            map.insert("leaf".into(), value_ref_to_json(row.get_ref(4)?));
            Ok(serde_json::Value::Object(map))
        })
        .map_err(|e| e.to_string())?;
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

pub fn toc_search(pool: &DbPool, req: &TocSearchRequest) -> Result<Vec<serde_json::Value>, String> {
    let path = resolve_path_with(pool, &req.db_id)?;
    pool.with_conn(&req.db_id, &path, |conn| {
        toc_search_rows(conn, &req.query, req.limit, req.offset)
    })
}

/// Search the table of contents of a content database. Returns
/// { id, name, docId, parentId, leaf } rows, ranked by relevance.
#[command]
pub async fn db_toc_search(
    pool: State<'_, Arc<DbPool>>,
    req: TocSearchRequest,
) -> Result<Vec<serde_json::Value>, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || toc_search(&pool, &req))
        .await
        .map_err(|e| format!("db_toc_search task failed: {e}"))?
}

#[derive(Debug, Deserialize)]
pub struct TocIndexRequest {
    pub db_id: String,
}

/// Real column names of a table; empty when the table is missing.
pub(crate) fn table_columns(conn: &Connection, table: &str) -> Vec<String> {
    let sql = format!("PRAGMA table_info({})", table);
    let Ok(mut stmt) = conn.prepare(&sql) else {
        return Vec::new();
    };
    let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(1)) else {
        return Vec::new();
    };
    rows.filter_map(|r| r.ok()).collect()
}

pub(crate) fn column_named<'a>(columns: &'a [String], name: &str) -> Option<&'a str> {
    columns
        .iter()
        .find(|c| c.eq_ignore_ascii_case(name))
        .map(|c| c.as_str())
}

/// Text projection of a column value, so integer/text key columns compare the
/// same way in the renderer.
fn cell_text(value: &ValueRef<'_>) -> Option<String> {
    match value {
        ValueRef::Integer(i) => Some(i.to_string()),
        ValueRef::Real(f) => Some(f.to_string()),
        ValueRef::Text(t) => Some(String::from_utf8_lossy(t).to_string()),
        _ => None,
    }
}

fn distinct_parent_ids(conn: &Connection, toc_columns: &[String], non_anchor_only: bool) -> Vec<String> {
    let mut sql = String::from("SELECT DISTINCT parentId FROM TOC WHERE parentId IS NOT NULL");
    if non_anchor_only {
        // A branch is a row with at least one child that is not an in-document
        // anchor. An article whose only children are anchors is still an
        // article: that is the shape of a library whose TOC lists one row per
        // document plus one row per heading.
        if let Some(section) = column_named(toc_columns, "section") {
            sql.push_str(&format!(
                " AND NOT ({s} IS NOT NULL AND TRIM(CAST({s} AS TEXT)) <> '' AND TRIM(CAST({s} AS TEXT)) <> '1')",
                s = section
            ));
        }
    }
    let Ok(mut stmt) = conn.prepare(&sql) else {
        return Vec::new();
    };
    let Ok(rows) = stmt.query_map([], |r| Ok(cell_text(&r.get_ref(0)?))) else {
        return Vec::new();
    };
    rows.filter_map(|r| r.ok()).flatten().collect()
}

/// Build the normalized-table-of-contents index for one content database.
///
/// The renderer cannot classify a TOC row from the schema alone:
///
/// - whether a row is a branch depends on whether anything points at it
///   (the `leaf` column lies — one measured library marks its categories
///   `leaf=1` and its articles `leaf=0`, every other one does the opposite);
/// - whether a row opens a document can only be answered by joining it to
///   `Docs`, and `TOC.docId` is frequently stale: a measured library ships
///   6 930 article rows whose `docId` names only 1 390 real documents, the
///   remaining 5 540 joining by title instead.
///
/// Answering that per row would cost a full scan per row on a 197 k-row TOC,
/// so it is computed once here and cached by the caller.
///
/// Returns:
/// - `parents`        every distinct `parentId` (row has children at all)
/// - `branchParents`  distinct `parentId` with at least one non-anchor child
/// - `docIds`         every `Docs.id`, as text
/// - `titles`         `[title, id]` for titles that map to exactly ONE document
///                    (ambiguous titles are dropped, never guessed)
/// - `tocColumns` / `docsColumns`  the real columns, so the caller can select
///                    `section`, `audience`, … without guessing
pub fn toc_index(pool: &DbPool, req: &TocIndexRequest) -> Result<serde_json::Value, String> {
    let path = resolve_path_with(pool, &req.db_id)?;
    pool.with_conn(&req.db_id, &path, |conn| {
        let toc_columns = table_columns(conn, "TOC");
        if toc_columns.is_empty() {
            return Ok(serde_json::json!({
                "dbId": req.db_id,
                "tocColumns": [],
                "docsColumns": [],
                "parents": [],
                "branchParents": [],
                "docIds": [],
                "titles": [],
            }));
        }
        let docs_columns = table_columns(conn, "Docs");

        let parents = distinct_parent_ids(conn, &toc_columns, false);
        let branch_parents = distinct_parent_ids(conn, &toc_columns, true);

        let (doc_ids, titles) = if docs_columns.is_empty() {
            (Vec::new(), Vec::new())
        } else {
            let mut ids = Vec::new();
            if let Ok(mut stmt) = conn.prepare("SELECT id FROM Docs ORDER BY id") {
                if let Ok(rows) = stmt.query_map([], |r| Ok(cell_text(&r.get_ref(0)?))) {
                    ids = rows.filter_map(|r| r.ok()).flatten().collect();
                }
            }
            let mut pairs: Vec<(String, String)> = Vec::new();
            if let Ok(mut stmt) = conn.prepare(
                "SELECT title, MIN(id) FROM Docs \
                 WHERE title IS NOT NULL AND TRIM(CAST(title AS TEXT)) <> '' \
                 GROUP BY title HAVING COUNT(*) = 1",
            ) {
                if let Ok(rows) = stmt.query_map([], |r| {
                    Ok((cell_text(&r.get_ref(0)?), cell_text(&r.get_ref(1)?)))
                }) {
                    pairs = rows
                        .filter_map(|r| r.ok())
                        .filter_map(|(t, i)| Some((t?, i?)))
                        .collect();
                }
            }
            (ids, pairs)
        };

        Ok(serde_json::json!({
            "dbId": req.db_id,
            "tocColumns": toc_columns,
            "docsColumns": docs_columns,
            "parents": parents,
            "branchParents": branch_parents,
            "docIds": doc_ids,
            "titles": titles,
        }))
    })
}

#[command]
pub async fn db_toc_index(
    pool: State<'_, Arc<DbPool>>,
    req: TocIndexRequest,
) -> Result<serde_json::Value, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || toc_index(&pool, &req))
        .await
        .map_err(|e| format!("db_toc_index task failed: {e}"))?
}

/// Search a content database for text. Returns { id, title, content } rows.
#[command]
pub async fn db_search(
    pool: State<'_, Arc<DbPool>>,
    req: SearchRequest,
) -> Result<Vec<serde_json::Value>, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || search_content(&pool, &req))
        .await
        .map_err(|e| format!("db_search task failed: {e}"))?
}

#[cfg(test)]
mod resolve_tests {
    use super::resolve_path;

    /// Resolver must find the single SQLite file inside a resource folder,
    /// whatever it is named (folder name != file name in real libraries).
    #[test]
    fn resolves_folder_layouts() {
        let base = crate::paths::local_databases_dir();
        for (id, needle) in [
            ("local:qbank-step2-2025", "qbankSTEP2-2025.db"),
            ("local:drug-reference-2024", "1_patch_f.sqlite"),
            ("local:study-library", "study-2025.db"),
            ("local:clinical-workflow-core", "clinical-workflow.db"),
        ] {
            if !base.join(id.trim_start_matches("local:")).exists() {
                continue; // library not installed on this machine
            }
            let p = resolve_path(id).unwrap_or_else(|e| panic!("{id}: {e}"));
            assert!(p.ends_with(needle), "{id}: got {} want {needle}", p.display());
        }
    }

    #[test]
    fn missing_db_falls_back_to_direct_path() {
        let p = resolve_path("local:definitely-not-a-real-db-xyz").unwrap();
        assert!(p.ends_with("definitely-not-a-real-db-xyz"));
    }

    #[test]
    fn rejects_non_local_id() {
        let err = resolve_path("/tmp/some/absolute/path.db").unwrap_err();
        assert!(err.contains("local:"), "{err}");
    }

    #[test]
    fn rejects_absolute_path_id() {
        let err = resolve_path("C:\\Windows\\system32\\config.db").unwrap_err();
        assert!(err.contains("local:"), "{err}");
    }

    #[test]
    fn rejects_empty_local_name() {
        let err = resolve_path("local:").unwrap_err();
        assert!(err.contains("local:"), "{err}");
    }

    #[test]
    fn rejects_dotdot_name() {
        let err = resolve_path("local:..").unwrap_err();
        assert!(err.contains("local:"), "{err}");
    }

    #[test]
    fn rejects_slash_name() {
        let err = resolve_path("local:a/b").unwrap_err();
        assert!(err.contains("local:"), "{err}");
    }

    #[test]
    fn rejects_backslash_and_nul_name() {
        let err = resolve_path("local:a\\b").unwrap_err();
        assert!(err.contains("local:"), "{err}");
        let err = resolve_path("local:a\0b").unwrap_err();
        assert!(err.contains("local:"), "{err}");
    }

    #[test]
    fn accepts_valid_local_name() {
        let p = resolve_path("local:bank-a").unwrap();
        assert!(p.ends_with("bank-a"));
    }
}

#[cfg(test)]
mod register_path_tests {
    use super::effective_db_path;

    fn temp_resource_folder(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "mm-register-{tag}-{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// A caller that names no db lets the folder manifest pick the file (the
    /// legacy name-sniffing case: the guessed file is the wrong one).
    #[test]
    fn manifest_primary_wins_when_no_db_id_is_given() {
        let dir = temp_resource_folder("manifest");
        std::fs::write(dir.join("guessed.db"), b"x").unwrap();
        std::fs::write(dir.join("realName-2025.db"), b"x").unwrap();
        std::fs::write(
            dir.join("manifest.json"),
            br#"{"primaryDb":"realName-2025.db"}"#,
        )
        .unwrap();

        let (path, stem) = effective_db_path(&dir.join("guessed.db"), false);
        assert_eq!(path.file_name().unwrap(), "realName-2025.db");
        assert_eq!(stem.as_deref(), Some("realName-2025"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// clinical-workflow-core declares clinical-workflow.db as its primaryDb but also ships
    /// fcontentsearch.db. An explicitly named db must keep its own file, or the
    /// search registration opens the main DB and every search looks for a
    /// `Search` table in the wrong file.
    #[test]
    fn explicit_db_id_keeps_the_named_file() {
        let dir = temp_resource_folder("explicit");
        std::fs::write(dir.join("clinical-workflow.db"), b"x").unwrap();
        std::fs::write(dir.join("fcontentsearch.db"), b"x").unwrap();
        std::fs::write(dir.join("manifest.json"), br#"{"primaryDb":"clinical-workflow.db"}"#).unwrap();

        let (path, stem) = effective_db_path(&dir.join("fcontentsearch.db"), true);
        assert_eq!(path.file_name().unwrap(), "fcontentsearch.db");
        assert_eq!(stem, None);

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// End-to-end for the clinical-workflow layout: a folder whose manifest declares one
    /// primaryDb while shipping a second, explicitly registered DB. The register
    /// must open the named file, and the pool must resolve the id to that file.
    ///
    /// The path is relative to the local-databases root (real callers always
    /// send relative paths; absolute paths are rejected).
    #[test]
    fn register_opens_the_named_db_in_a_multi_db_folder() {
        let base = crate::paths::local_databases_dir();
        let folder_name = format!("mm-register-multi-{}", std::process::id());
        let dir = base.join(&folder_name);
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let main = dir.join("clinical-workflow.db");
        let search = dir.join("fcontentsearch.db");
        let conn = rusqlite::Connection::open(&main).unwrap();
        conn.execute_batch("CREATE TABLE Diagnoses (id INTEGER PRIMARY KEY);")
            .unwrap();
        drop(conn);
        let conn = rusqlite::Connection::open(&search).unwrap();
        conn.execute_batch("CREATE TABLE Search (Text TEXT);")
            .unwrap();
        drop(conn);
        std::fs::write(dir.join("manifest.json"), br#"{"primaryDb":"clinical-workflow.db"}"#).unwrap();

        let pool = crate::db_pool::DbPool::new(4);
        let db_id = format!("fcontentsearch-test-{}", std::process::id());
        let req = super::RegisterRequest {
            path: format!("{folder_name}/fcontentsearch.db"),
            db_id: Some(db_id.clone()),
            schema: serde_json::json!({}),
        };

        let registered = super::register_database(&pool, &req).unwrap();
        assert_eq!(registered, format!("local:{db_id}"));
        let known = pool.known_path(&registered).unwrap();
        assert!(known.ends_with("fcontentsearch.db"));
        assert!(!known.ends_with("clinical-workflow.db"));

        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[cfg(test)]
mod register_normalize_tests {
    use super::normalize_register_path;
    use std::path::{Path, PathBuf};

    fn root() -> &'static Path {
        // A fake root: the helper is lexical, it never touches the filesystem.
        Path::new("ROOT")
    }

    #[test]
    fn strips_the_duplicated_root_segment() {
        let p = normalize_register_path(root(), Path::new("local-databases/foo/foo.db")).unwrap();
        assert_eq!(p, root().join("foo").join("foo.db"));
    }

    #[test]
    fn plain_relative_path_is_joined_once() {
        let p = normalize_register_path(root(), Path::new("foo/foo.db")).unwrap();
        assert_eq!(p, root().join("foo").join("foo.db"));
    }

    #[test]
    fn leading_dot_slash_is_ignored() {
        let p =
            normalize_register_path(root(), Path::new("./local-databases/foo/foo.db")).unwrap();
        assert_eq!(p, root().join("foo").join("foo.db"));
    }

    #[test]
    fn only_the_first_root_segment_is_stripped() {
        // A folder that happens to be named local-databases inside the root
        // keeps its place: only the leading component is the root's name.
        let p = normalize_register_path(
            root(),
            Path::new("local-databases/local-databases/foo.db"),
        )
        .unwrap();
        assert_eq!(p, root().join("local-databases").join("foo.db"));
    }

    #[test]
    fn escape_is_rejected() {
        let err = normalize_register_path(root(), Path::new("../outside.db")).unwrap_err();
        assert!(err.contains("escapes"), "{err}");
        let err = normalize_register_path(root(), Path::new("foo/../../outside.db")).unwrap_err();
        assert!(err.contains("escapes"), "{err}");
        // The root prefix does not launder an escape either.
        let err =
            normalize_register_path(root(), Path::new("local-databases/../../outside.db"))
                .unwrap_err();
        assert!(err.contains("escapes"), "{err}");
    }

    #[test]
    fn parent_dir_that_stays_inside_is_normalized() {
        let p = normalize_register_path(root(), Path::new("foo/../bar/bar.db")).unwrap();
        assert_eq!(p, root().join("bar").join("bar.db"));
    }

    #[test]
    fn absolute_path_is_rejected() {
        let abs: PathBuf = std::env::temp_dir().join("some").join("absolute").join("path.db");
        assert!(abs.is_absolute());
        let err = normalize_register_path(root(), &abs).unwrap_err();
        assert!(err.contains("relative"), "{err}");
    }
}

#[cfg(test)]
mod fts_query_tests {
    use super::quote_fts_query;

    #[test]
    fn every_word_is_a_prefix_match_and_the_words_are_anded() {
        assert_eq!(quote_fts_query("hypertens"), "\"hypertens\"*");
        assert_eq!(quote_fts_query("heart failure"), "\"heart\"* \"failure\"*");
        assert_eq!(
            quote_fts_query("  Heart   Failure "),
            "\"Heart\"* \"Failure\"*"
        );
    }

    #[test]
    fn punctuation_can_never_become_fts_syntax() {
        assert_eq!(
            quote_fts_query("sepsis\" OR \"shock"),
            "\"sepsis\"* \"OR\"* \"shock\"*"
        );
        // Nothing to match on: the bare empty string is an FTS5 syntax
        // error, so the quoted empty phrase (matches nothing) is used.
        assert_eq!(quote_fts_query("?"), "\"\"");
        assert_eq!(quote_fts_query("   "), "\"\"");
    }
}

/// Test/FFI hook: the heuristic resolver used when a db_id was never registered.
pub fn resolve_path_for_test(db_id: &str) -> Result<std::path::PathBuf, String> {
    resolve_path(db_id)
}

#[cfg(test)]
mod search_order_tests {
    use super::*;

    // The ids come back in first-match order (MIN(rowid)), not in whatever
    // order the planner happens to emit the distinct rows.
    #[test]
    fn fts_ids_are_ordered_by_first_match() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE VIRTUAL TABLE Search USING fts5(text, contentId, content);
             INSERT INTO Search(rowid, text, contentId, content) VALUES (1, 'needle alpha', 30, 'a');
             INSERT INTO Search(rowid, text, contentId, content) VALUES (2, 'needle beta', 10, 'b');
             INSERT INTO Search(rowid, text, contentId, content) VALUES (3, 'needle gamma', 30, 'c');
             INSERT INTO Search(rowid, text, contentId, content) VALUES (4, 'needle delta', 20, 'd');",
        )
        .unwrap();
        let result = search_questions(&conn, "needle", 50).unwrap();
        assert_eq!(result.total, 3);
        assert_eq!(result.ids, vec![30, 10, 20]);
        assert_eq!(result.questions.len(), 3);
        assert_eq!(result.questions[0]["id"].to_string(), "30");
    }

    #[test]
    fn plain_ids_are_ordered_by_first_match() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE Search (text TEXT, contentId INTEGER, content TEXT);
             INSERT INTO Search(rowid, text, contentId, content) VALUES (1, 'needle', 30, 'a');
             INSERT INTO Search(rowid, text, contentId, content) VALUES (2, 'needle', 10, 'b');
             INSERT INTO Search(rowid, text, contentId, content) VALUES (3, 'needle', 30, 'c');",
        )
        .unwrap();
        let result = search_questions(&conn, "needle", 50).unwrap();
        assert_eq!(result.total, 2);
        assert_eq!(result.ids, vec![30, 10]);
    }
}

#[cfg(test)]
mod query_safety_tests {
    use super::*;
    use crate::paths::local_databases_dir;
    use std::fs;

    fn make_fixture() -> (String, String, DbPool) {
        let base = local_databases_dir();
        fs::create_dir_all(&base).unwrap();
        let folder_name = format!("mm-s2-test-{}-{}", std::process::id(), std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos());
        let dir = base.join(&folder_name);
        fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("fixture.db");
        let conn = Connection::open(&db_path).unwrap();
        conn.execute_batch(
            "CREATE TABLE Items (id INTEGER PRIMARY KEY, name TEXT);
             INSERT INTO Items (id, name) VALUES (1, 'alpha');
             INSERT INTO Items (id, name) VALUES (2, 'beta');
             INSERT INTO Items (id, name) VALUES (3, 'gamma');",
        )
        .unwrap();
        drop(conn);

        let pool = DbPool::new(4);
        let db_id = format!("s2-test-{}", std::process::id());
        let registered = register_database(
            &pool,
            &RegisterRequest {
                path: format!("{folder_name}/fixture.db"),
                db_id: Some(db_id.clone()),
                schema: serde_json::json!({}),
            },
        )
        .unwrap();
        (folder_name, registered, pool)
    }

    fn cleanup(folder_name: &str) {
        let _ = fs::remove_dir_all(local_databases_dir().join(folder_name));
    }

    #[test]
    fn db_query_select_and_pragma_read_work() {
        let (folder, db_id, pool) = make_fixture();
        let rows = query_rows_with_limits(
            &pool,
            &QueryRequest {
                db_id: db_id.clone(),
                sql: "SELECT id, name FROM Items ORDER BY id".to_string(),
                params: vec![],
            },
            MAX_QUERY_ROWS,
            MAX_QUERY_BYTES,
        )
        .unwrap();
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0]["name"], "alpha");

        let pragma = query_rows_with_limits(
            &pool,
            &QueryRequest {
                db_id: db_id.clone(),
                sql: "PRAGMA table_info(Items)".to_string(),
                params: vec![],
            },
            MAX_QUERY_ROWS,
            MAX_QUERY_BYTES,
        )
        .unwrap();
        assert!(!pragma.is_empty());

        cleanup(&folder);
    }

    #[test]
    fn db_query_rejects_writes() {
        let (folder, db_id, pool) = make_fixture();
        let cases = [
            "CREATE TABLE hacked(x TEXT)",
            "INSERT INTO Items (id, name) VALUES (9, 'x')",
            "UPDATE Items SET name = 'x' WHERE id = 1",
            "DELETE FROM Items WHERE id = 1",
            "ATTACH DATABASE ':memory:' AS other",
        ];
        for sql in cases {
            let res = query_rows_with_limits(
                &pool,
                &QueryRequest {
                    db_id: db_id.clone(),
                    sql: sql.to_string(),
                    params: vec![],
                },
                MAX_QUERY_ROWS,
                MAX_QUERY_BYTES,
            );
            assert!(res.is_err(), "{sql}: expected WRITE_NOT_ALLOWED, got {:?}", res);
            let err = res.unwrap_err();
            assert!(err.contains("WRITE_NOT_ALLOWED"), "{sql}: {err}");
        }
        cleanup(&folder);
    }

    #[test]
    fn db_query_enforces_row_and_byte_caps() {
        let (folder, db_id, pool) = make_fixture();
        let err = query_rows_with_limits(
            &pool,
            &QueryRequest {
                db_id: db_id.clone(),
                sql: "SELECT id, name FROM Items ORDER BY id".to_string(),
                params: vec![],
            },
            2,
            MAX_QUERY_BYTES,
        )
        .unwrap_err();
        assert!(err.contains("QUERY_TOO_LARGE"), "{err}");

        let err = query_rows_with_limits(
            &pool,
            &QueryRequest {
                db_id: db_id.clone(),
                sql: "SELECT id, name FROM Items ORDER BY id".to_string(),
                params: vec![],
            },
            MAX_QUERY_ROWS,
            8,
        )
        .unwrap_err();
        assert!(err.contains("QUERY_TOO_LARGE"), "{err}");
        cleanup(&folder);
    }

    #[cfg(unix)]
    #[test]
    fn register_rejects_symlink_escape() {
        use std::os::unix::fs::symlink;

        let base = local_databases_dir();
        fs::create_dir_all(&base).unwrap();
        let outside = std::env::temp_dir().join(format!("mm-s2-outside-{}", std::process::id()));
        let _ = fs::remove_dir_all(&outside);
        fs::create_dir_all(&outside).unwrap();
        let outside_db = outside.join("escape.db");
        let conn = Connection::open(&outside_db).unwrap();
        conn.execute_batch("CREATE TABLE t(x TEXT);").unwrap();
        drop(conn);

        let link_name = format!("mm-s2-link-{}", std::process::id());
        let link_path = base.join(&link_name);
        let _ = fs::remove_dir_all(&link_path);
        let _ = fs::remove_file(&link_path);
        symlink(&outside, &link_path).unwrap();

        let pool = DbPool::new(2);
        let err = register_database(
            &pool,
            &RegisterRequest {
                path: format!("{link_name}/escape.db"),
                db_id: Some(format!("s2-escape-{}", std::process::id())),
                schema: serde_json::json!({}),
            },
        )
        .unwrap_err();
        assert!(err.contains("escapes the local-databases root"), "{err}");

        let _ = fs::remove_file(&link_path);
        let _ = fs::remove_dir_all(&outside);
    }
}
