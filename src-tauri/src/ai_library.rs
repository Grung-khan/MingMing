// src-tauri/src/ai_library.rs
// Read-only, confined library access for the AI features:
// db_ai_search, db_ai_toc_search, db_ai_toc_children, db_ai_read_document.
//
// Every command opens the database through DbPool::get_or_open_readonly: a
// separate READ_ONLY connection with `query_only` on. The caller names one
// db_id and data values - never SQL, table/column names, or a path.

use crate::db_commands::{
    column_named, object_exists, search_rows, table_columns, toc_search_rows, value_ref_to_json,
};
use crate::db_pool::DbPool;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use tauri::{command, State};

/// Default page for a library search, matching db_search's SearchRequest.
const SEARCH_LIMIT: usize = 20;
/// Default/maximum page for a TOC level. A measured level holds up to 473
/// children, so the default has to cover it.
const TOC_CHILDREN_LIMIT: usize = 500;
const TOC_CHILDREN_MAX: usize = 1000;

#[derive(Debug, Deserialize)]
pub struct AiSearchRequest {
    pub db_id: String,
    pub query: String,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
pub struct AiTocSearchRequest {
    pub db_id: String,
    pub query: String,
    #[serde(default)]
    pub limit: Option<usize>,
    #[serde(default)]
    pub offset: Option<usize>,
}

#[derive(Debug, Deserialize)]
pub struct AiTocChildrenRequest {
    pub db_id: String,
    pub parent_id: i64,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Deserialize)]
pub struct AiReadDocumentRequest {
    pub db_id: String,
    pub doc_id: String,
}

/// Result of an AI library search.
///
/// JS shape: `{ available: boolean, results: [{ id, title, content }],
/// reason?: string }`.
///
/// `available: false` means this database has no usable search index on a
/// read-only handle - the AI must say so instead of reporting "no results".
/// `reason` is only present when `available` is false.
#[derive(Debug, Serialize)]
pub struct AiSearchResult {
    pub available: bool,
    pub results: Vec<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

fn to_u32(value: Option<usize>, default: usize) -> u32 {
    value.unwrap_or(default).min(u32::MAX as usize) as u32
}

/// Quote an identifier that came from `PRAGMA table_info`. It is a real
/// schema name, never caller input, but doubling any embedded quote keeps it
/// a single identifier no matter what the schema says.
fn quote_ident(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

/// The first column from a fixed candidate list that exists in `columns`.
///
/// Candidates are schema-name guesses only - the caller never supplies a
/// column name, so the SQL stays fixed no matter what the request contains.
fn first_column<'a>(columns: &'a [String], candidates: &[&str]) -> Option<&'a str> {
    candidates.iter().find_map(|c| column_named(columns, c))
}

/// Error for a missing Docs role: names the role and every candidate tried,
/// never a row value.
fn missing_column_error(table: &str, role: &str, candidates: &[&str]) -> String {
    format!(
        "{table} has no {role} column (tried: {})",
        candidates.join(", ")
    )
}

/// Run `f` on the AI read-only handle of a database.
///
/// A poisoned handle is dropped and reopened, like DbPool::with_conn does for
/// the writable one - but only the AI handle is closed, never the writable
/// connection or the path registration.
fn with_readonly_conn<T>(
    pool: &DbPool,
    db_id: &str,
    f: impl FnOnce(&Connection) -> Result<T, String>,
) -> Result<T, String> {
    let conn = pool.get_or_open_readonly(db_id)?;
    let out = match conn.lock() {
        Ok(guard) => f(&guard),
        Err(poisoned) => {
            drop(poisoned);
            pool.close_readonly(db_id);
            let fresh = pool.get_or_open_readonly(db_id)?;
            let guard = fresh
                .lock()
                .map_err(|_| "content db lock poisoned after reopen".to_string())?;
            f(&guard)
        }
    };
    out
}

/// The children of one TOC node.
///
/// Column names are discovered through `PRAGMA table_info(TOC)` and matched
/// against a fixed whitelist (id, name, parentId, docId, leaf,
/// case-insensitively). The SQL is fixed and fully parameterized - nothing the
/// caller sends becomes an identifier.
fn toc_children_rows(
    conn: &Connection,
    parent_id: i64,
    limit: u32,
) -> Result<Vec<serde_json::Value>, String> {
    let columns = table_columns(conn, "TOC");
    if columns.is_empty() {
        return Err("TOC table missing".to_string());
    }
    let id = column_named(&columns, "id").ok_or("TOC has no id column")?;
    let name = column_named(&columns, "name").ok_or("TOC has no name column")?;
    let parent = column_named(&columns, "parentId").ok_or("TOC has no parentId column")?;
    let doc = column_named(&columns, "docId");
    let leaf = column_named(&columns, "leaf");

    let mut select = format!(
        "{}, {}, {}",
        quote_ident(id),
        quote_ident(name),
        quote_ident(parent)
    );
    if let Some(doc) = doc {
        select.push_str(&format!(", {}", quote_ident(doc)));
    }
    if let Some(leaf) = leaf {
        select.push_str(&format!(", {}", quote_ident(leaf)));
    }
    let sql = format!(
        "SELECT {select} FROM \"TOC\" WHERE {} = ?1 ORDER BY {} LIMIT ?2",
        quote_ident(parent),
        quote_ident(id)
    );

    let limit = limit.clamp(1, TOC_CHILDREN_MAX as u32);
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![parent_id, limit], |row| {
            let mut map = serde_json::Map::new();
            map.insert("id".into(), value_ref_to_json(row.get_ref(0)?));
            map.insert("name".into(), value_ref_to_json(row.get_ref(1)?));
            map.insert("parentId".into(), value_ref_to_json(row.get_ref(2)?));
            let mut i = 3;
            if doc.is_some() {
                map.insert("docId".into(), value_ref_to_json(row.get_ref(i)?));
                i += 1;
            }
            if leaf.is_some() {
                map.insert("leaf".into(), value_ref_to_json(row.get_ref(i)?));
            }
            Ok(serde_json::Value::Object(map))
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for r in rows {
        out.push(r.map_err(|e| e.to_string())?);
    }
    Ok(out)
}

/// One document by id: { id, title, content }.
///
/// Docs columns are discovered the same way and resolved against fixed
/// candidate lists, so both the rich schema (title/content) and the generic
/// reader schema (title/doc) work: id → `id`, title → `title`/`name`,
/// content → `content`/`doc`/`text`/`body`. The first match wins and the SQL
/// is a fixed statement over the real column names. No caller-supplied SQL.
fn read_document_rows(
    conn: &Connection,
    doc_id: &str,
) -> Result<serde_json::Value, String> {
    const ID_COLUMNS: &[&str] = &["id"];
    const TITLE_COLUMNS: &[&str] = &["title", "name"];
    const CONTENT_COLUMNS: &[&str] = &["content", "doc", "text", "body"];

    let columns = table_columns(conn, "Docs");
    if columns.is_empty() {
        return Err("Docs table missing".to_string());
    }
    let id = first_column(&columns, ID_COLUMNS)
        .ok_or_else(|| missing_column_error("Docs", "id", ID_COLUMNS))?;
    let title = first_column(&columns, TITLE_COLUMNS)
        .ok_or_else(|| missing_column_error("Docs", "title", TITLE_COLUMNS))?;
    let content = first_column(&columns, CONTENT_COLUMNS)
        .ok_or_else(|| missing_column_error("Docs", "content", CONTENT_COLUMNS))?;

    let sql = format!(
        "SELECT {}, {}, {} FROM \"Docs\" WHERE {} = ?1 LIMIT 1",
        quote_ident(id),
        quote_ident(title),
        quote_ident(content),
        quote_ident(id)
    );
    conn.query_row(&sql, params![doc_id], |row| {
        let mut map = serde_json::Map::new();
        map.insert("id".into(), value_ref_to_json(row.get_ref(0)?));
        map.insert("title".into(), value_ref_to_json(row.get_ref(1)?));
        map.insert("content".into(), value_ref_to_json(row.get_ref(2)?));
        Ok(serde_json::Value::Object(map))
    })
    .map_err(|e| match e {
        rusqlite::Error::QueryReturnedNoRows => format!("document not found: {doc_id}"),
        other => other.to_string(),
    })
}

/// Search a library, reporting whether the index exists at all.
///
/// On a read-only handle `ensure_fts_table` cannot build anything, so calling
/// search_rows on a database with no index would silently return empty. The
/// availability test is read-only: a `Search` table (FTS or plain) or an
/// already-built `docs_fts` table.
fn ai_search_rows(
    conn: &Connection,
    query: &str,
    limit: u32,
) -> Result<AiSearchResult, String> {
    let available = object_exists(conn, "Search")? || object_exists(conn, "docs_fts")?;
    if !available {
        return Ok(AiSearchResult {
            available: false,
            results: Vec::new(),
            reason: Some("search index not available".to_string()),
        });
    }
    Ok(AiSearchResult {
        available: true,
        results: search_rows(conn, query, limit)?,
        reason: None,
    })
}

/// Search a library's TOC. The TOC search has a LIKE fallback, so it is
/// usable read-only whenever the TOC table exists - a missing TOC is an
/// error, not an empty result.
fn ai_toc_search_rows(
    conn: &Connection,
    query: &str,
    limit: u32,
    offset: u32,
) -> Result<Vec<serde_json::Value>, String> {
    if !object_exists(conn, "TOC")? {
        return Err("TOC table missing".to_string());
    }
    toc_search_rows(conn, query, limit, offset)
}

/// Search a library through the read-only handle. Same strategy as
/// db_search (shipped FTS Search, plain Search, or Docs FTS index), plus an
/// explicit `available` flag so an indexed-out library is not mistaken for
/// "no matches".
#[command]
pub async fn db_ai_search(
    pool: State<'_, Arc<DbPool>>,
    req: AiSearchRequest,
) -> Result<AiSearchResult, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        with_readonly_conn(&pool, &req.db_id, |conn| {
            ai_search_rows(conn, &req.query, to_u32(req.limit, SEARCH_LIMIT))
        })
    })
    .await
    .map_err(|e| format!("db_ai_search task failed: {e}"))?
}

/// Search a library's table of contents through the read-only handle.
#[command]
pub async fn db_ai_toc_search(
    pool: State<'_, Arc<DbPool>>,
    req: AiTocSearchRequest,
) -> Result<Vec<serde_json::Value>, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        with_readonly_conn(&pool, &req.db_id, |conn| {
            ai_toc_search_rows(
                conn,
                &req.query,
                to_u32(req.limit, SEARCH_LIMIT),
                to_u32(req.offset, 0),
            )
        })
    })
    .await
    .map_err(|e| format!("db_ai_toc_search task failed: {e}"))?
}

/// List the children of one TOC node through the read-only handle.
#[command]
pub async fn db_ai_toc_children(
    pool: State<'_, Arc<DbPool>>,
    req: AiTocChildrenRequest,
) -> Result<Vec<serde_json::Value>, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        with_readonly_conn(&pool, &req.db_id, |conn| {
            toc_children_rows(conn, req.parent_id, to_u32(req.limit, TOC_CHILDREN_LIMIT))
        })
    })
    .await
    .map_err(|e| format!("db_ai_toc_children task failed: {e}"))?
}

/// Read one document through the read-only handle.
#[command]
pub async fn db_ai_read_document(
    pool: State<'_, Arc<DbPool>>,
    req: AiReadDocumentRequest,
) -> Result<serde_json::Value, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        with_readonly_conn(&pool, &req.db_id, |conn| read_document_rows(conn, &req.doc_id))
    })
    .await
    .map_err(|e| format!("db_ai_read_document task failed: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    /// A temp content DB with a TOC and a Docs table, registered in a pool.
    fn temp_library(tag: &str) -> (DbPool, PathBuf) {
        let dir = std::env::temp_dir().join(format!("mm-ai-lib-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("content.db");
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            "CREATE TABLE TOC (id INTEGER PRIMARY KEY, name TEXT, parentId INTEGER, docId INTEGER, leaf INTEGER);
             CREATE TABLE Docs (id INTEGER PRIMARY KEY, title TEXT, content TEXT);
             INSERT INTO TOC (id, name, parentId, docId, leaf) VALUES (1, 'Root', NULL, NULL, 0);
             INSERT INTO TOC (id, name, parentId, docId, leaf) VALUES (2, 'Heart', 1, 10, 0);
             INSERT INTO TOC (id, name, parentId, docId, leaf) VALUES (3, 'Failure', 1, 11, 1);
             INSERT INTO Docs (id, title, content) VALUES (10, 'Heart', 'heart content');
             INSERT INTO Docs (id, title, content) VALUES (11, NULL, 'failure content');",
        )
        .unwrap();
        drop(conn);
        let pool = DbPool::new(4);
        pool.register_path("local:ai-test", &path);
        (pool, dir)
    }

    #[test]
    fn toc_children_lists_one_level_and_is_parameterized() {
        let (pool, dir) = temp_library("children");
        let conn = pool.get_or_open_readonly("local:ai-test").unwrap();
        let guard = conn.lock().unwrap();
        let rows = toc_children_rows(&guard, 1, 50).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0]["id"], serde_json::json!(2));
        assert_eq!(rows[0]["name"], serde_json::json!("Heart"));
        assert_eq!(rows[0]["parentId"], serde_json::json!(1));
        assert_eq!(rows[0]["docId"], serde_json::json!(10));
        assert_eq!(rows[1]["leaf"], serde_json::json!(1));
        drop(guard);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// A temp content DB file holding only the given Docs schema and rows.
    fn temp_docs(tag: &str, schema_and_data: &str) -> (Connection, PathBuf) {
        let dir = std::env::temp_dir().join(format!("mm-ai-docs-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("content.db");
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(schema_and_data).unwrap();
        (conn, dir)
    }

    /// The generic reader schema names the body column `doc`.
    #[test]
    fn read_document_accepts_the_generic_reader_schema() {
        let (conn, dir) = temp_docs(
            "generic",
            "CREATE TABLE Docs (id INTEGER PRIMARY KEY, title TEXT, doc TEXT);
             INSERT INTO Docs (id, title, doc) VALUES (1, 'Heart', 'heart body');",
        );
        let doc = read_document_rows(&conn, "1").unwrap();
        assert_eq!(doc["id"], serde_json::json!(1));
        assert_eq!(doc["title"], serde_json::json!("Heart"));
        assert_eq!(doc["content"], serde_json::json!("heart body"));
        let _ = std::fs::remove_dir_all(dir);
    }

    /// The rich schema with a literal `content` column still works.
    #[test]
    fn read_document_still_accepts_the_content_column() {
        let (conn, dir) = temp_docs(
            "content",
            "CREATE TABLE Docs (id INTEGER PRIMARY KEY, title TEXT, content TEXT);
             INSERT INTO Docs (id, title, content) VALUES (1, 'Heart', 'heart content');",
        );
        let doc = read_document_rows(&conn, "1").unwrap();
        assert_eq!(doc["title"], serde_json::json!("Heart"));
        assert_eq!(doc["content"], serde_json::json!("heart content"));
        let _ = std::fs::remove_dir_all(dir);
    }

    /// A title fallback to `name` works, but a NULL title stays null.
    #[test]
    fn read_document_accepts_name_as_title_and_keeps_null_null() {
        let (conn, dir) = temp_docs(
            "name-title",
            "CREATE TABLE Docs (id INTEGER PRIMARY KEY, name TEXT, doc TEXT);
             INSERT INTO Docs (id, name, doc) VALUES (1, 'Heart', 'heart body');
             INSERT INTO Docs (id, name, doc) VALUES (2, NULL, 'failure body');",
        );
        let doc = read_document_rows(&conn, "1").unwrap();
        assert_eq!(doc["title"], serde_json::json!("Heart"));
        let doc = read_document_rows(&conn, "2").unwrap();
        assert_eq!(doc["title"], serde_json::Value::Null);
        assert_eq!(doc["content"], serde_json::json!("failure body"));
        let _ = std::fs::remove_dir_all(dir);
    }

    /// No content-like column: a clear error naming the role and candidates.
    #[test]
    fn read_document_errors_when_no_content_like_column_exists() {
        let (conn, dir) = temp_docs(
            "no-content",
            "CREATE TABLE Docs (id INTEGER PRIMARY KEY, title TEXT);
             INSERT INTO Docs (id, title) VALUES (1, 'Heart');",
        );
        let err = read_document_rows(&conn, "1").unwrap_err();
        assert!(err.contains("content"), "{err}");
        for candidate in ["content", "doc", "text", "body"] {
            assert!(err.contains(candidate), "missing candidate {candidate}: {err}");
        }
        assert!(!err.contains("Heart"), "row data leaked: {err}");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn read_document_returns_id_title_content_without_a_title_fallback() {
        let (pool, dir) = temp_library("read-doc");
        let conn = pool.get_or_open_readonly("local:ai-test").unwrap();
        let guard = conn.lock().unwrap();

        let doc = read_document_rows(&guard, "10").unwrap();
        assert_eq!(doc["id"], serde_json::json!(10));
        assert_eq!(doc["title"], serde_json::json!("Heart"));
        assert_eq!(doc["content"], serde_json::json!("heart content"));

        // A NULL title stays null: never replaced by the content.
        let doc = read_document_rows(&guard, "11").unwrap();
        assert_eq!(doc["title"], serde_json::Value::Null);
        assert_eq!(doc["content"], serde_json::json!("failure content"));

        let err = read_document_rows(&guard, "999").unwrap_err();
        assert!(err.contains("document not found"), "{err}");
        drop(guard);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn missing_required_columns_are_errors() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("CREATE TABLE TOC (id INTEGER PRIMARY KEY, name TEXT);")
            .unwrap();
        let err = toc_children_rows(&conn, 1, 10).unwrap_err();
        assert!(err.contains("parentId"), "{err}");

        conn.execute_batch("CREATE TABLE Docs (id INTEGER PRIMARY KEY, content TEXT);")
            .unwrap();
        let err = read_document_rows(&conn, "1").unwrap_err();
        assert!(err.contains("title"), "{err}");
    }

    /// The AI handle rejects a write even though the same file is writable
    /// through the pool's normal connection.
    #[test]
    fn ai_connection_rejects_writes() {
        let (pool, dir) = temp_library("query-only");
        let conn = pool.get_or_open_readonly("local:ai-test").unwrap();
        let guard = conn.lock().unwrap();
        let err = guard
            .execute("INSERT INTO Docs (id, title, content) VALUES (99, 'x', 'y')", [])
            .unwrap_err();
        assert!(err.to_string().contains("readonly"), "{err}");
        drop(guard);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// A library with Docs but no Search and no docs_fts has no usable search
    /// index on a read-only handle: say so instead of returning "no results".
    #[test]
    fn ai_search_reports_an_unavailable_index_instead_of_empty_results() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE Docs (id INTEGER PRIMARY KEY, title TEXT, doc TEXT);
             INSERT INTO Docs (id, title, doc) VALUES (1, 'Heart', 'body');",
        )
        .unwrap();
        let out = ai_search_rows(&conn, "Heart", 20).unwrap();
        assert!(!out.available);
        assert!(out.results.is_empty());
        assert_eq!(out.reason.as_deref(), Some("search index not available"));
    }

    #[test]
    fn ai_search_is_available_with_a_search_table() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE Search (text TEXT, contentId INTEGER, content TEXT);
             INSERT INTO Search (text, contentId, content) VALUES ('Heart failure', 7, 'body');",
        )
        .unwrap();
        let out = ai_search_rows(&conn, "Heart", 20).unwrap();
        assert!(out.available);
        assert!(out.reason.is_none());
        assert_eq!(out.results.len(), 1);
        assert_eq!(out.results[0]["id"], serde_json::json!(7));
    }

    /// TOC search is available read-only through its LIKE fallback whenever
    /// the TOC exists; a missing TOC is an error, not an empty page.
    #[test]
    fn ai_toc_search_errors_when_toc_is_missing() {
        let conn = Connection::open_in_memory().unwrap();
        let err = ai_toc_search_rows(&conn, "Heart", 20, 0).unwrap_err();
        assert!(err.contains("TOC"), "{err}");
    }
}
