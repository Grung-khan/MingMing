// ----------------------------------------------------------------
// notes.rs — Notebook storage (SQLite, library-schema compatible)
// ----------------------------------------------------------------
// Notes live in `local-databases/notebook/notes.db` with the same table
// shape the article reader understands:
//   Docs(id, title, doc, path, ...)  one row per note, `doc` is rich HTML
//   TOC(id, name, docId, parentId, leaf)  topics/subtopics (docId NULL)
//   Search(text, contentId, content)      plain-text search rows
// A manifest.json makes the folder a normal library resource, so the
// reader opens it through the existing content-DB path. Writes go through
// the shared DbPool (one connection, WAL) so editor and reader never fight.
// ----------------------------------------------------------------

use crate::db_pool::DbPool;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;

const SCHEMA_VERSION: i64 = 1;
const NOTES_DB_ID: &str = "notes";

pub fn notebook_dir() -> PathBuf {
    crate::paths::local_databases_dir().join("notebook")
}

pub fn notes_db_path() -> PathBuf {
    notebook_dir().join("notes.db")
}

// ---- Time -------------------------------------------------------

/// UTC ISO-8601 without pulling in chrono.
fn utc_now_iso() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    iso_from_unix(secs)
}

fn iso_from_unix(secs: i64) -> String {
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
        y,
        m,
        d,
        rem / 3600,
        (rem % 3600) / 60,
        rem % 60
    )
}

/// Howard Hinnant's days-from-civil inverse.
fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

// ---- HTML helpers ----------------------------------------------

fn html_to_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut in_tag = false;
    for ch in html.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    let decoded = out
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&#39;", "'");
    decoded.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn excerpt_of(html: &str) -> String {
    let text = html_to_text(html);
    if text.chars().count() <= 160 {
        return text;
    }
    let cut: String = text.chars().take(160).collect();
    format!("{}…", cut)
}

// ---- Schema -----------------------------------------------------

pub fn init_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         CREATE TABLE IF NOT EXISTS Docs (
             id           INTEGER PRIMARY KEY AUTOINCREMENT,
             title        TEXT NOT NULL,
             doc          TEXT NOT NULL DEFAULT '',
             path         TEXT,
             tags         TEXT NOT NULL DEFAULT '[]',
             contextType  TEXT,
             contextId    TEXT,
             contextTitle TEXT,
             createdAt    TEXT NOT NULL,
             updatedAt    TEXT NOT NULL
         );
         CREATE TABLE IF NOT EXISTS TOC (
             id       INTEGER PRIMARY KEY AUTOINCREMENT,
             name     TEXT NOT NULL,
             docId    INTEGER,
             parentId INTEGER,
             leaf     INTEGER NOT NULL DEFAULT 1
         );
         CREATE TABLE IF NOT EXISTS Search (text TEXT, contentId INTEGER, content TEXT);
         CREATE TABLE IF NOT EXISTS Meta (key TEXT PRIMARY KEY, value TEXT);
         CREATE INDEX IF NOT EXISTS idx_toc_parent ON TOC(parentId);
         CREATE UNIQUE INDEX IF NOT EXISTS idx_toc_unique_doc ON TOC(docId) WHERE docId IS NOT NULL;
         CREATE INDEX IF NOT EXISTS idx_docs_title ON Docs(title);",
    )
    .map_err(|e| format!("notes schema: {e}"))?;
    conn.execute(
        "INSERT OR IGNORE INTO Meta(key, value) VALUES ('schema_version', ?1)",
        params![SCHEMA_VERSION.to_string()],
    )
    .map_err(|e| format!("notes schema version: {e}"))?;
    Ok(())
}

fn seed_root_topic(conn: &Connection) -> Result<(), String> {
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM TOC WHERE docId IS NULL", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    if count == 0 {
        conn.execute(
            "INSERT INTO TOC(name, docId, parentId, leaf) VALUES (?1, NULL, NULL, 0)",
            params!["Notes"],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

// ---- Resource bootstrap ----------------------------------------

/// Creates the notebook folder, database, schema and manifest if missing.
/// Runs at Tauri startup (before resource discovery) and before any command.
pub fn ensure_notebook_resource() -> Result<PathBuf, String> {
    let dir = notebook_dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
    let db_path = dir.join("notes.db");
    if !db_path.is_file() {
        let conn = Connection::open(&db_path).map_err(|e| format!("create notes.db: {e}"))?;
        init_schema(&conn)?;
        seed_root_topic(&conn)?;
    } else {
        let conn = Connection::open(&db_path).map_err(|e| format!("open notes.db: {e}"))?;
        init_schema(&conn)?;
        seed_root_topic(&conn)?;
    }
    write_manifest_if_needed(&dir, &db_path)?;
    Ok(db_path)
}

fn write_manifest_if_needed(dir: &Path, db_path: &Path) -> Result<(), String> {
    use crate::resource_manifest::{synthetic_manifest, SyntheticManifest};

    let manifest_path = dir.join("manifest.json");
    let size = std::fs::metadata(db_path).map(|m| m.len()).unwrap_or(0);
    // packagedAt only moves when the database did: the manifest is derived
    // data, and stamping it with "now" on every boot rewrote the file every
    // launch. A changed size means a new packaged snapshot, so a new stamp.
    let existing: Option<Value> = std::fs::read_to_string(&manifest_path)
        .ok()
        .and_then(|raw| serde_json::from_str(&raw).ok());
    let packaged_at = match existing.as_ref() {
        Some(v) if v["sizeBytes"].as_u64() == Some(size) => v["packagedAt"]
            .as_str()
            .map(str::to_string)
            .unwrap_or_else(utc_now_iso),
        _ => utc_now_iso(),
    };
    let mut manifest = synthetic_manifest(&SyntheticManifest {
        resource_id: "notebook",
        display_name: "My Notebook",
        resource_type: "library",
        adapter: "article",
        version: "1",
        packaged_at: &packaged_at,
        size_bytes: size,
        tags: &["notes"],
        primary_db: "notes.db",
        description: "Personal notes, flashcards and highlights",
        icon: "icon.png",
    });
    manifest["reader"] = json!({
        "schema": {
            "tables": { "docs": "Docs", "toc": "TOC", "search": "Search" },
            "columns": {
                "docs": { "id": "id", "title": "title", "content": "doc", "path": "path" },
                "toc": { "id": "id", "name": "name", "docId": "docId", "parentId": "parentId" }
            }
        }
    });
    let text = serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?;
    let changed = std::fs::read_to_string(&manifest_path)
        .map(|existing| existing != text)
        .unwrap_or(true);
    if changed {
        std::fs::write(&manifest_path, text).map_err(|e| format!("write manifest: {e}"))?;
    }
    Ok(())
}

fn with_conn<T>(
    pool: &DbPool,
    f: impl FnOnce(&Connection) -> Result<T, String>,
) -> Result<T, String> {
    let path = ensure_notebook_resource()?;
    pool.with_conn(NOTES_DB_ID, &path, f)
}

// ---- Types ------------------------------------------------------

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct NoteFields {
    pub title: String,
    pub content: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub topic_id: Option<i64>,
    pub subtopic_id: Option<i64>,
    pub context_type: Option<String>,
    pub context_id: Option<String>,
    pub context_title: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteSummary {
    pub id: i64,
    pub title: String,
    pub tags: Vec<String>,
    pub topic_id: Option<i64>,
    pub topic_name: Option<String>,
    pub subtopic_id: Option<i64>,
    pub subtopic_name: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub excerpt: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoteDetail {
    pub id: i64,
    pub title: String,
    pub content: String,
    pub tags: Vec<String>,
    pub topic_id: Option<i64>,
    pub topic_name: Option<String>,
    pub subtopic_id: Option<i64>,
    pub subtopic_name: Option<String>,
    pub context_type: Option<String>,
    pub context_id: Option<String>,
    pub context_title: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TopicRow {
    pub id: i64,
    pub name: String,
    pub parent_id: Option<i64>,
    pub note_count: i64,
}

fn tags_from_json(raw: &str) -> Vec<String> {
    serde_json::from_str::<Vec<String>>(raw).unwrap_or_default()
}

// ---- Topic helpers ---------------------------------------------

fn topic_rows(conn: &Connection) -> Result<Vec<TopicRow>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT t.id, t.name, t.parentId,
                    (SELECT COUNT(*) FROM TOC c WHERE c.parentId = t.id AND c.docId IS NOT NULL)
             FROM TOC t WHERE t.docId IS NULL ORDER BY t.parentId IS NOT NULL, t.name COLLATE NOCASE",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok(TopicRow {
                id: r.get(0)?,
                name: r.get(1)?,
                parent_id: r.get(2)?,
                note_count: r.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

fn create_topic(conn: &Connection, name: &str, parent_id: Option<i64>) -> Result<i64, String> {
    conn.execute(
        "INSERT INTO TOC(name, docId, parentId, leaf) VALUES (?1, NULL, ?2, 0)",
        params![name, parent_id],
    )
    .map_err(|e| e.to_string())?;
    Ok(conn.last_insert_rowid())
}

fn find_or_create_topic(conn: &Connection, name: &str, parent_id: Option<i64>) -> Result<i64, String> {
    let existing: Option<i64> = conn
        .query_row(
            "SELECT id FROM TOC WHERE docId IS NULL AND name = ?1 AND parentId IS ?2 LIMIT 1",
            params![name, parent_id],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())?;
    match existing {
        Some(id) => Ok(id),
        None => create_topic(conn, name, parent_id),
    }
}

/// Resolves a note's TOC parent into (topic, subtopic).
fn topic_pair(conn: &Connection, parent_id: Option<i64>) -> Result<(Option<i64>, Option<String>, Option<i64>, Option<String>), String> {
    let Some(parent) = parent_id else {
        return Ok((None, None, None, None));
    };
    let row: Option<(i64, String, Option<i64>)> = conn
        .query_row("SELECT id, name, parentId FROM TOC WHERE id = ?1", params![parent], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?))
        })
        .optional()
        .map_err(|e| e.to_string())?;
    match row {
        Some((id, name, Some(grand))) => {
            let topic_name: Option<String> = conn
                .query_row("SELECT name FROM TOC WHERE id = ?1", params![grand], |r| r.get(0))
                .optional()
                .map_err(|e| e.to_string())?;
            Ok((Some(grand), topic_name, Some(id), Some(name)))
        }
        Some((id, name, None)) => Ok((Some(id), Some(name), None, None)),
        None => Ok((None, None, None, None)),
    }
}

// ---- Note helpers ----------------------------------------------

fn note_detail(conn: &Connection, id: i64) -> Result<Option<NoteDetail>, String> {
    let row: Option<(i64, String, String, String, Option<String>, Option<String>, Option<String>, String, String, Option<i64>)> = conn
        .query_row(
            "SELECT d.id, d.title, d.doc, d.tags, d.contextType, d.contextId, d.contextTitle,
                    d.createdAt, d.updatedAt, n.parentId
             FROM Docs d LEFT JOIN TOC n ON n.docId = d.id WHERE d.id = ?1",
            params![id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                    r.get(6)?,
                    r.get(7)?,
                    r.get(8)?,
                    r.get(9)?,
                ))
            },
        )
        .optional()
        .map_err(|e| e.to_string())?;
    let Some((id, title, content, tags, ctx_type, ctx_id, ctx_title, created, updated, parent)) = row else {
        return Ok(None);
    };
    let (topic_id, topic_name, subtopic_id, subtopic_name) = topic_pair(conn, parent)?;
    Ok(Some(NoteDetail {
        id,
        title,
        content,
        tags: tags_from_json(&tags),
        topic_id,
        topic_name,
        subtopic_id,
        subtopic_name,
        context_type: ctx_type,
        context_id: ctx_id,
        context_title: ctx_title,
        created_at: created,
        updated_at: updated,
    }))
}

fn sync_search(conn: &Connection, id: i64, title: &str, content: &str) -> Result<(), String> {
    conn.execute("DELETE FROM Search WHERE contentId = ?1", params![id])
        .map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO Search(text, contentId, content) VALUES (?1, ?2, ?3)",
        params![title, id, html_to_text(content)],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn create_note(conn: &Connection, fields: &NoteFields) -> Result<NoteDetail, String> {
    let now = utc_now_iso();
    let tags = serde_json::to_string(&fields.tags).unwrap_or_else(|_| "[]".into());
    conn.execute(
        "INSERT INTO Docs(title, doc, path, tags, contextType, contextId, contextTitle, createdAt, updatedAt)
         VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, ?7, ?7)",
        params![
            fields.title,
            fields.content,
            tags,
            fields.context_type,
            fields.context_id,
            fields.context_title,
            now
        ],
    )
    .map_err(|e| e.to_string())?;
    let id = conn.last_insert_rowid();
    conn.execute("UPDATE Docs SET path = ?1 WHERE id = ?2", params![format!("note-{id}"), id])
        .map_err(|e| e.to_string())?;
    let parent = fields.subtopic_id.or(fields.topic_id);
    conn.execute(
        "INSERT INTO TOC(name, docId, parentId, leaf) VALUES (?1, ?2, ?3, 1)",
        params![fields.title, id, parent],
    )
    .map_err(|e| e.to_string())?;
    sync_search(conn, id, &fields.title, &fields.content)?;
    note_detail(conn, id)?.ok_or_else(|| "note vanished after insert".to_string())
}

fn update_note(conn: &Connection, id: i64, fields: &NoteFields) -> Result<NoteDetail, String> {
    let now = utc_now_iso();
    let tags = serde_json::to_string(&fields.tags).unwrap_or_else(|_| "[]".into());
    let changed = conn
        .execute(
            "UPDATE Docs SET title = ?1, doc = ?2, tags = ?3, contextType = ?4, contextId = ?5,
                              contextTitle = ?6, updatedAt = ?7 WHERE id = ?8",
            params![
                fields.title,
                fields.content,
                tags,
                fields.context_type,
                fields.context_id,
                fields.context_title,
                now,
                id
            ],
        )
        .map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err(format!("note {id} not found"));
    }
    conn.execute(
        "UPDATE TOC SET name = ?1 WHERE docId = ?2",
        params![fields.title, id],
    )
    .map_err(|e| e.to_string())?;
    if fields.topic_id.is_some() || fields.subtopic_id.is_some() {
        let parent = fields.subtopic_id.or(fields.topic_id);
        conn.execute(
            "UPDATE TOC SET parentId = ?1 WHERE docId = ?2",
            params![parent, id],
        )
        .map_err(|e| e.to_string())?;
    }
    sync_search(conn, id, &fields.title, &fields.content)?;
    note_detail(conn, id)?.ok_or_else(|| "note vanished after update".to_string())
}

fn delete_note(conn: &Connection, id: i64) -> Result<(), String> {
    conn.execute("DELETE FROM Search WHERE contentId = ?1", params![id])
        .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM TOC WHERE docId = ?1", params![id])
        .map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM Docs WHERE id = ?1", params![id])
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn list_notes(conn: &Connection, query: &str, topic_id: Option<i64>) -> Result<Vec<NoteSummary>, String> {
    let needle = query.trim().to_lowercase();
    let mut stmt = conn
        .prepare(
            "SELECT d.id, d.title, d.doc, d.tags, d.createdAt, d.updatedAt, n.parentId
             FROM Docs d LEFT JOIN TOC n ON n.docId = d.id
             ORDER BY d.updatedAt DESC, d.id DESC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, String>(4)?,
                r.get::<_, String>(5)?,
                r.get::<_, Option<i64>>(6)?,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut out = Vec::new();
    for (id, title, content, tags, created, updated, parent) in rows {
        let (t_id, t_name, s_id, s_name) = topic_pair(conn, parent)?;
        if let Some(wanted) = topic_id {
            if t_id != Some(wanted) && s_id != Some(wanted) {
                continue;
            }
        }
        if !needle.is_empty() {
            let haystack = format!("{} {}", title, html_to_text(&content)).to_lowercase();
            if !haystack.contains(&needle) {
                continue;
            }
        }
        out.push(NoteSummary {
            id,
            title,
            tags: tags_from_json(&tags),
            topic_id: t_id,
            topic_name: t_name,
            subtopic_id: s_id,
            subtopic_name: s_name,
            created_at: created,
            updated_at: updated,
            excerpt: excerpt_of(&content),
        });
    }
    Ok(out)
}

// ---- Legacy import / export ------------------------------------

fn import_legacy_value(conn: &Connection, raw: &str) -> Result<usize, String> {
    let value: Value = serde_json::from_str(raw).map_err(|e| format!("legacy notes json: {e}"))?;
    let notes = value
        .get("notes")
        .and_then(|n| n.as_array())
        .ok_or_else(|| "legacy notes: missing notes array".to_string())?;
    let mut count = 0;
    import_legacy_list(conn, notes, None, &mut count)?;
    Ok(count)
}

/// `"note-{N}"` is the stable id an export writes; every other legacy id is
/// opaque and keeps the insert-only path.
fn stable_note_id(note: &Value) -> Option<i64> {
    note.get("id")?
        .as_str()?
        .strip_prefix("note-")?
        .parse::<i64>()
        .ok()
}

fn note_text<'a>(note: &'a Value, key: &str) -> Option<&'a str> {
    note.get(key).and_then(Value::as_str)
}

fn note_i64(note: &Value, key: &str) -> Option<i64> {
    note.get(key).and_then(Value::as_i64)
}

/// A numeric topic id in the document is only usable when the local notebook
/// already has that TOC row; ids from another install mean nothing here.
fn toc_topic_exists(conn: &Connection, id: i64) -> Result<bool, String> {
    let n: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM TOC WHERE id = ?1 AND docId IS NULL",
            params![id],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    Ok(n > 0)
}

/// Resolves a document note into `(topic, parent)`:
/// `topicName` (or the legacy `categoryId`) under `parent_topic`, then
/// `subtopicName` under that topic. Numeric ids fall back to `parent_topic`
/// when the local TOC has no such row. `parent` is what the note's TOC row
/// points at (the subtopic when there is one).
fn resolve_note_topics(
    conn: &Connection,
    note: &Value,
    parent_topic: Option<i64>,
) -> Result<(Option<i64>, Option<i64>), String> {
    let topic = match note_text(note, "topicName").or_else(|| note_text(note, "categoryId")) {
        Some(name) => Some(find_or_create_topic(conn, name, parent_topic)?),
        None => match note_i64(note, "topicId") {
            Some(id) if toc_topic_exists(conn, id)? => Some(id),
            _ => parent_topic,
        },
    };
    let parent = match note_text(note, "subtopicName") {
        Some(name) => Some(find_or_create_topic(conn, name, topic)?),
        None => match note_i64(note, "subtopicId") {
            Some(id) if toc_topic_exists(conn, id)? => Some(id),
            Some(_) => parent_topic,
            None => topic,
        },
    };
    Ok((topic, parent))
}

fn import_legacy_list(
    conn: &Connection,
    notes: &[Value],
    parent_topic: Option<i64>,
    count: &mut usize,
) -> Result<(), String> {
    for note in notes {
        let title = note.get("title").and_then(|v| v.as_str()).unwrap_or("Untitled Note");
        let content = note.get("content").and_then(|v| v.as_str()).unwrap_or("");
        let tags: Vec<String> = note
            .get("tags")
            .and_then(|v| v.as_array())
            .map(|a| a.iter().filter_map(|t| t.as_str().map(String::from)).collect())
            .unwrap_or_default();
        let (topic, parent) = resolve_note_topics(conn, note, parent_topic)?;
        let created = note
            .get("createdAt")
            .and_then(|v| v.as_str())
            .map(String::from)
            .unwrap_or_else(utc_now_iso);
        let updated = note
            .get("updatedAt")
            .and_then(|v| v.as_str())
            .map(String::from)
            .unwrap_or_else(|| created.clone());
        let tags_json = serde_json::to_string(&tags).unwrap_or_else(|_| "[]".into());
        let context_type = note.get("contextType").and_then(|v| v.as_str());
        let context_id = note.get("contextId").and_then(|v| v.as_str());
        let context_title = note.get("contextTitle").and_then(|v| v.as_str());

        // A stable id updates the row it names only when the createdAt also
        // agrees: a local note that merely shares `note-7` is left alone and
        // the incoming note is inserted as a new row.
        let existing_created: Option<String> = match stable_note_id(note) {
            Some(id) => conn
                .query_row("SELECT createdAt FROM Docs WHERE id = ?1", params![id], |r| r.get(0))
                .optional()
                .map_err(|e| e.to_string())?,
            None => None,
        };
        let doc_id = match (stable_note_id(note), existing_created) {
            (Some(id), Some(existing)) if existing == created => {
                conn.execute(
                    "UPDATE Docs SET title = ?1, doc = ?2, tags = ?3, contextType = ?4,
                                      contextId = ?5, contextTitle = ?6, updatedAt = ?7
                     WHERE id = ?8",
                    params![title, content, tags_json, context_type, context_id, context_title, updated, id],
                )
                .map_err(|e| e.to_string())?;
                id
            }
            (Some(id), None) => {
                // First restore of this note: keep its stable id (and the
                // document's createdAt) so the next restore matches it.
                conn.execute(
                    "INSERT INTO Docs(id, title, doc, path, tags, contextType, contextId, contextTitle, createdAt, updatedAt)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                    params![
                        id,
                        title,
                        content,
                        format!("note-{id}"),
                        tags_json,
                        context_type,
                        context_id,
                        context_title,
                        created,
                        updated
                    ],
                )
                .map_err(|e| e.to_string())?;
                id
            }
            _ => {
                conn.execute(
                    "INSERT INTO Docs(title, doc, path, tags, contextType, contextId, contextTitle, createdAt, updatedAt)
                     VALUES (?1, ?2, NULL, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![title, content, tags_json, context_type, context_id, context_title, created, updated],
                )
                .map_err(|e| e.to_string())?;
                let id = conn.last_insert_rowid();
                conn.execute("UPDATE Docs SET path = ?1 WHERE id = ?2", params![format!("note-{id}"), id])
                    .map_err(|e| e.to_string())?;
                id
            }
        };

        let changed = conn
            .execute(
                "UPDATE TOC SET name = ?1, parentId = ?2 WHERE docId = ?3",
                params![title, parent, doc_id],
            )
            .map_err(|e| e.to_string())?;
        if changed == 0 {
            conn.execute(
                "INSERT INTO TOC(name, docId, parentId, leaf) VALUES (?1, ?2, ?3, 1)",
                params![title, doc_id, parent],
            )
            .map_err(|e| e.to_string())?;
        }
        sync_search(conn, doc_id, title, content)?;
        *count += 1;
        if let Some(children) = note.get("children").and_then(|v| v.as_array()) {
            // Children nest under the parent's topic, not its subtopic.
            import_legacy_list(conn, children, topic, count)?;
        }
    }
    Ok(())
}

fn export_notes_value(conn: &Connection) -> Result<Value, String> {
    let mut stmt = conn
        .prepare(
            "SELECT d.id, d.title, d.doc, d.tags, d.contextType, d.contextId, d.contextTitle,
                    d.createdAt, d.updatedAt, n.parentId
             FROM Docs d LEFT JOIN TOC n ON n.docId = d.id ORDER BY d.id",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, i64>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, String>(3)?,
                r.get::<_, Option<String>>(4)?,
                r.get::<_, Option<String>>(5)?,
                r.get::<_, Option<String>>(6)?,
                r.get::<_, String>(7)?,
                r.get::<_, String>(8)?,
                r.get::<_, Option<i64>>(9)?,
            ))
        })
        .map_err(|e| e.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;

    let mut notes = Vec::new();
    for (id, title, content, tags, ctx_type, ctx_id, ctx_title, created, updated, parent) in rows {
        let (topic_id, topic_name, subtopic_id, subtopic_name) = topic_pair(conn, parent)?;
        let mut note = json!({
            "id": format!("note-{id}"),
            "title": title,
            "content": content,
            "tags": tags_from_json(&tags),
            "children": [],
            "createdAt": created,
            "updatedAt": updated,
            "contextType": ctx_type,
            "contextId": ctx_id,
            "contextTitle": ctx_title,
            "topicId": topic_id,
            "topicName": topic_name,
            "subtopicId": subtopic_id,
            "subtopicName": subtopic_name
        });
        if let Some(name) = topic_name {
            note["categoryId"] = json!(name);
        }
        notes.push(note);
    }
    Ok(json!({ "notes": notes, "version": 1 }))
}

// ---- Backup bridges --------------------------------------------

pub fn notes_db_exists() -> bool {
    notes_db_path().is_file()
}

/// Notes as the legacy JSON document, read straight from notes.db.
/// `Ok(None)` when the notebook database does not exist (pre-feature backup).
pub fn export_notes_json_from_disk() -> Result<Option<String>, String> {
    export_notes_json_at(&notes_db_path())
}

pub(crate) fn export_notes_json_at(path: &Path) -> Result<Option<String>, String> {
    if !path.is_file() {
        return Ok(None);
    }
    let conn = Connection::open(path).map_err(|e| format!("open notes.db: {e}"))?;
    let value = export_notes_value(&conn)?;
    Ok(Some(serde_json::to_string(&value).map_err(|e| e.to_string())?))
}

/// An open notes.db transaction holding a parsed legacy import. Dropping it
/// without committing rolls the import back, so a restore can stage notes
/// before the user-data transaction and commit both together.
pub struct StagedNotesImport {
    conn: Connection,
    committed: bool,
    count: usize,
}

impl StagedNotesImport {
    pub fn count(&self) -> usize {
        self.count
    }

    /// Commits the staged import, returning how many notes were imported.
    pub fn commit(mut self) -> Result<usize, String> {
        self.conn
            .execute_batch("COMMIT")
            .map_err(|e| format!("notes commit: {e}"))?;
        self.committed = true;
        Ok(self.count)
    }
}

impl Drop for StagedNotesImport {
    fn drop(&mut self) {
        if !self.committed {
            let _ = self.conn.execute_batch("ROLLBACK");
        }
    }
}

/// Parses and imports `raw` inside a `BEGIN IMMEDIATE` transaction on `path`.
/// The caller owns the outcome: `commit()` keeps it, dropping the guard rolls
/// it back.
pub fn stage_notes_import_at(path: &Path, raw: &str) -> Result<StagedNotesImport, String> {
    let conn = Connection::open(path).map_err(|e| format!("open notes.db: {e}"))?;
    conn.busy_timeout(std::time::Duration::from_millis(5000))
        .map_err(|e| e.to_string())?;
    conn.execute_batch("BEGIN IMMEDIATE")
        .map_err(|e| format!("notes begin: {e}"))?;
    match import_legacy_value(&conn, raw) {
        Ok(count) => Ok(StagedNotesImport {
            conn,
            committed: false,
            count,
        }),
        Err(e) => {
            let _ = conn.execute_batch("ROLLBACK");
            Err(e)
        }
    }
}

/// Restore a backup's `notes` document into notes.db (creating it if needed).
pub fn import_notes_json_to_disk(raw: &str) -> Result<usize, String> {
    ensure_notebook_resource()?;
    stage_notes_import_at(&notes_db_path(), raw)?.commit()
}

// ---- Commands ---------------------------------------------------

#[tauri::command]
pub fn notes_list_topics(pool: State<'_, Arc<DbPool>>) -> Result<Vec<TopicRow>, String> {
    with_conn(&pool, topic_rows)
}

#[tauri::command]
pub fn notes_create_topic(
    pool: State<'_, Arc<DbPool>>,
    name: String,
    parent_id: Option<i64>,
) -> Result<i64, String> {
    with_conn(&pool, |conn| create_topic(conn, name.trim(), parent_id))
}

#[tauri::command]
pub fn notes_rename_topic(pool: State<'_, Arc<DbPool>>, id: i64, name: String) -> Result<(), String> {
    with_conn(&pool, |conn| {
        conn.execute("UPDATE TOC SET name = ?1 WHERE id = ?2 AND docId IS NULL", params![name.trim(), id])
            .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
pub fn notes_delete_topic(pool: State<'_, Arc<DbPool>>, id: i64) -> Result<(), String> {
    with_conn(&pool, |conn| {
        let parent: Option<Option<i64>> = conn
            .query_row("SELECT parentId FROM TOC WHERE id = ?1 AND docId IS NULL", params![id], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?;
        let Some(parent) = parent else { return Ok(()) };
        conn.execute("UPDATE TOC SET parentId = ?1 WHERE parentId = ?2", params![parent, id])
            .map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM TOC WHERE id = ?1", params![id])
            .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
pub fn notes_list(
    pool: State<'_, Arc<DbPool>>,
    query: Option<String>,
    topic_id: Option<i64>,
) -> Result<Vec<NoteSummary>, String> {
    with_conn(&pool, |conn| list_notes(conn, query.as_deref().unwrap_or(""), topic_id))
}

#[tauri::command]
pub fn notes_get(pool: State<'_, Arc<DbPool>>, id: i64) -> Result<Option<NoteDetail>, String> {
    with_conn(&pool, |conn| note_detail(conn, id))
}

#[tauri::command]
pub fn notes_create(pool: State<'_, Arc<DbPool>>, fields: NoteFields) -> Result<NoteDetail, String> {
    with_conn(&pool, |conn| {
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let note = create_note(&tx, &fields)?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(note)
    })
}

#[tauri::command]
pub fn notes_update(
    pool: State<'_, Arc<DbPool>>,
    id: i64,
    fields: NoteFields,
) -> Result<NoteDetail, String> {
    with_conn(&pool, |conn| {
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let note = update_note(&tx, id, &fields)?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(note)
    })
}

#[tauri::command]
pub fn notes_delete(pool: State<'_, Arc<DbPool>>, id: i64) -> Result<(), String> {
    with_conn(&pool, |conn| {
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        delete_note(&tx, id)?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
pub fn notes_move(pool: State<'_, Arc<DbPool>>, id: i64, parent_id: Option<i64>) -> Result<(), String> {
    with_conn(&pool, |conn| {
        conn.execute("UPDATE TOC SET parentId = ?1 WHERE docId = ?2", params![parent_id, id])
            .map_err(|e| e.to_string())?;
        Ok(())
    })
}

#[tauri::command]
pub fn notes_import_legacy(pool: State<'_, Arc<DbPool>>, notes_json: String) -> Result<usize, String> {
    with_conn(&pool, |conn| {
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let count = import_legacy_value(&tx, &notes_json)?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(count)
    })
}

#[tauri::command]
pub fn notes_export_json(pool: State<'_, Arc<DbPool>>) -> Result<String, String> {
    with_conn(&pool, |conn| {
        let value = export_notes_value(conn)?;
        serde_json::to_string(&value).map_err(|e| e.to_string())
    })
}

// ---- Tests ------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        init_schema(&conn).unwrap();
        seed_root_topic(&conn).unwrap();
        conn
    }

    fn fields(title: &str, content: &str) -> NoteFields {
        NoteFields {
            title: title.into(),
            content: content.into(),
            tags: vec!["tag".into()],
            ..Default::default()
        }
    }

    #[test]
    fn create_get_update_delete_roundtrip() {
        let conn = db();
        let note = create_note(&conn, &fields("First", "<p>alpha</p>")).unwrap();
        assert_eq!(note.title, "First");
        assert_eq!(note.content, "<p>alpha</p>");
        assert_eq!(note.tags, vec!["tag".to_string()]);

        let fetched = note_detail(&conn, note.id).unwrap().unwrap();
        assert_eq!(fetched.id, note.id);

        let mut changed = fields("Second", "<p>beta</p>");
        changed.tags = vec![];
        let updated = update_note(&conn, note.id, &changed).unwrap();
        assert_eq!(updated.title, "Second");
        assert_eq!(updated.content, "<p>beta</p>");

        delete_note(&conn, note.id).unwrap();
        assert!(note_detail(&conn, note.id).unwrap().is_none());
        let toc: i64 = conn.query_row("SELECT COUNT(*) FROM TOC WHERE docId = ?1", params![note.id], |r| r.get(0)).unwrap();
        assert_eq!(toc, 0);
        let search: i64 = conn.query_row("SELECT COUNT(*) FROM Search WHERE contentId = ?1", params![note.id], |r| r.get(0)).unwrap();
        assert_eq!(search, 0);
    }

    #[test]
    fn repeated_titles_stay_separate_notes() {
        let conn = db();
        let a = create_note(&conn, &fields("Same", "<p>one</p>")).unwrap();
        let b = create_note(&conn, &fields("Same", "<p>two</p>")).unwrap();
        assert_ne!(a.id, b.id);
        assert_eq!(list_notes(&conn, "", None).unwrap().len(), 2);
        assert_eq!(list_notes(&conn, "two", None).unwrap().len(), 1);
    }

    #[test]
    fn topics_and_subtopics_resolve() {
        let conn = db();
        let topic = create_topic(&conn, "Cardiology", None).unwrap();
        let sub = create_topic(&conn, "Heart failure", Some(topic)).unwrap();
        let mut f = fields("HF note", "<p>x</p>");
        f.topic_id = Some(topic);
        f.subtopic_id = Some(sub);
        let note = create_note(&conn, &f).unwrap();
        assert_eq!(note.topic_id, Some(topic));
        assert_eq!(note.topic_name.as_deref(), Some("Cardiology"));
        assert_eq!(note.subtopic_id, Some(sub));
        assert_eq!(note.subtopic_name.as_deref(), Some("Heart failure"));

        // Deleting the topic re-parents its children, never deletes notes.
        delete_topic_for_test(&conn, topic).unwrap();
        assert!(note_detail(&conn, note.id).unwrap().is_some());
    }

    fn delete_topic_for_test(conn: &Connection, id: i64) -> Result<(), String> {
        let parent: Option<Option<i64>> = conn
            .query_row("SELECT parentId FROM TOC WHERE id = ?1 AND docId IS NULL", params![id], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?;
        let Some(parent) = parent else { return Ok(()) };
        conn.execute("UPDATE TOC SET parentId = ?1 WHERE parentId = ?2", params![parent, id]).map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM TOC WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
        Ok(())
    }

    #[test]
    fn legacy_import_and_export() {
        let conn = db();
        let legacy = json!({
            "notes": [
                { "id": "a", "title": "Parent", "content": "<p>p</p>", "tags": ["x"], "categoryId": "Imported", "children": [
                    { "id": "b", "title": "Child", "content": "<p>c</p>", "tags": [] }
                ]},
                { "id": "c", "title": "Second", "content": "<p>s</p>", "tags": [] }
            ],
            "version": 1
        });
        let count = import_legacy_value(&conn, &legacy.to_string()).unwrap();
        assert_eq!(count, 3);
        let exported = export_notes_value(&conn).unwrap();
        assert_eq!(exported["notes"].as_array().unwrap().len(), 3);
        assert_eq!(exported["version"], 1);
        let topics = topic_rows(&conn).unwrap();
        assert!(topics.iter().any(|t| t.name == "Imported"));
    }

    #[test]
    fn reimporting_a_document_by_stable_id_keeps_one_note_and_its_subtopic() {
        let conn = db();
        let doc = json!({
            "notes": [{
                "id": "note-1",
                "title": "Heart failure",
                "content": "<p>body</p>",
                "tags": ["cardio"],
                "createdAt": "2026-01-01T00:00:00Z",
                "updatedAt": "2026-01-01T00:00:00Z",
                "topicName": "Cardiology",
                "subtopicName": "Heart failure"
            }],
            "version": 1
        });
        let raw = doc.to_string();
        assert_eq!(import_legacy_value(&conn, &raw).unwrap(), 1);
        assert_eq!(import_legacy_value(&conn, &raw).unwrap(), 1);

        let docs: i64 = conn.query_row("SELECT COUNT(*) FROM Docs", [], |r| r.get(0)).unwrap();
        assert_eq!(docs, 1, "the stable id must update, not append");
        let search: i64 = conn.query_row("SELECT COUNT(*) FROM Search", [], |r| r.get(0)).unwrap();
        assert_eq!(search, 1, "sync_search must replace the old row");
        let toc: i64 = conn.query_row("SELECT COUNT(*) FROM TOC WHERE docId IS NOT NULL", [], |r| r.get(0)).unwrap();
        assert_eq!(toc, 1);

        let exported = export_notes_value(&conn).unwrap();
        let note = &exported["notes"][0];
        assert_eq!(note["topicName"], json!("Cardiology"));
        assert_eq!(note["subtopicName"], json!("Heart failure"));
    }

    #[test]
    fn a_stable_id_with_a_different_created_at_is_a_second_note() {
        let conn = db();
        let first = json!({"notes": [{
            "id": "note-7", "title": "Old", "content": "<p>a</p>",
            "createdAt": "2026-01-01T00:00:00Z"
        }]});
        let second = json!({"notes": [{
            "id": "note-7", "title": "New", "content": "<p>b</p>",
            "createdAt": "2026-02-02T00:00:00Z"
        }]});
        import_legacy_value(&conn, &first.to_string()).unwrap();
        import_legacy_value(&conn, &second.to_string()).unwrap();

        let docs: i64 = conn.query_row("SELECT COUNT(*) FROM Docs", [], |r| r.get(0)).unwrap();
        assert_eq!(docs, 2, "a different createdAt must not clobber the local note");
        let created: String = conn
            .query_row("SELECT createdAt FROM Docs WHERE id = 7", [], |r| r.get(0))
            .unwrap();
        assert_eq!(created, "2026-01-01T00:00:00Z", "the existing createdAt is never overwritten");
        let titles: Vec<String> = {
            let mut stmt = conn.prepare("SELECT title FROM Docs ORDER BY id").unwrap();
            let rows = stmt.query_map([], |r| r.get(0)).unwrap();
            rows.collect::<Result<_, _>>().unwrap()
        };
        assert_eq!(titles, vec!["Old".to_string(), "New".to_string()]);
    }

    #[test]
    fn legacy_children_still_nest_under_the_parent_topic() {
        let conn = db();
        let doc = json!({
            "notes": [{
                "id": "a", "title": "Parent", "content": "<p>p</p>",
                "categoryId": "Parent topic",
                "children": [{ "id": "b", "title": "Child", "content": "<p>c</p>" }]
            }]
        });
        import_legacy_value(&conn, &doc.to_string()).unwrap();

        let topic: i64 = conn
            .query_row("SELECT id FROM TOC WHERE docId IS NULL AND name = 'Parent topic'", [], |r| r.get(0))
            .unwrap();
        let parents: Vec<Option<i64>> = {
            let mut stmt = conn
                .prepare("SELECT n.parentId FROM TOC n JOIN Docs d ON d.id = n.docId ORDER BY d.title")
                .unwrap();
            let rows = stmt.query_map([], |r| r.get(0)).unwrap();
            rows.collect::<Result<_, _>>().unwrap()
        };
        assert_eq!(parents, vec![Some(topic), Some(topic)]);
    }

    #[test]
    fn search_rows_follow_updates() {
        let conn = db();
        let note = create_note(&conn, &fields("Alpha", "<p>needle</p>")).unwrap();
        let content: String = conn
            .query_row("SELECT content FROM Search WHERE contentId = ?1", params![note.id], |r| r.get(0))
            .unwrap();
        assert_eq!(content, "needle");
        update_note(&conn, note.id, &fields("Beta", "<p>other</p>")).unwrap();
        let rows: i64 = conn.query_row("SELECT COUNT(*) FROM Search WHERE contentId = ?1", params![note.id], |r| r.get(0)).unwrap();
        assert_eq!(rows, 1);
        let content: String = conn
            .query_row("SELECT content FROM Search WHERE contentId = ?1", params![note.id], |r| r.get(0))
            .unwrap();
        assert_eq!(content, "other");
    }

    #[test]
    fn manifest_is_a_valid_library_resource() {
        let dir = std::env::temp_dir().join(format!("mm-notes-manifest-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let db = dir.join("notes.db");
        std::fs::write(&db, b"x").unwrap();
        write_manifest_if_needed(&dir, &db).unwrap();
        let value: Value = serde_json::from_str(&std::fs::read_to_string(dir.join("manifest.json")).unwrap()).unwrap();
        assert_eq!(value["resourceId"], "notebook");
        assert_eq!(value["primaryDb"], "notes.db");
        assert_eq!(value["type"], "library");
        assert_eq!(value["adapter"], "article");
        assert_eq!(value["reader"]["schema"]["tables"]["docs"], "Docs");
        // The synthetic manifest passes the same gate a shipped ZIP does.
        crate::resource_manifest::validate_manifest(
            &std::fs::read(dir.join("manifest.json")).unwrap(),
            "notebook",
            &["notes.db".to_string()],
        )
        .unwrap();
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// packagedAt is derived data: it must not change between boots unless
    /// the database itself changed.
    #[test]
    fn manifest_packaged_at_is_stable_until_the_db_changes() {
        let dir = std::env::temp_dir().join(format!("mm-notes-stable-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let db = dir.join("notes.db");
        std::fs::write(&db, b"x").unwrap();
        let manifest = dir.join("manifest.json");

        write_manifest_if_needed(&dir, &db).unwrap();
        let first = std::fs::read_to_string(&manifest).unwrap();
        write_manifest_if_needed(&dir, &db).unwrap();
        assert_eq!(std::fs::read_to_string(&manifest).unwrap(), first);

        std::fs::write(&db, b"a bigger database").unwrap();
        write_manifest_if_needed(&dir, &db).unwrap();
        let second = std::fs::read_to_string(&manifest).unwrap();
        assert_ne!(first, second);
        assert!(second.contains("\"sizeBytes\": 17"), "{second}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn backup_bridge_roundtrip_on_disk() {
        let dir = std::env::temp_dir().join(format!("mm-notes-bridge-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("notes.db");
        {
            let conn = Connection::open(&path).unwrap();
            init_schema(&conn).unwrap();
            seed_root_topic(&conn).unwrap();
        }
        let legacy = json!({"notes":[{ "title": "A", "content": "<p>x</p>", "tags": [] }], "version": 1});
        assert_eq!(stage_notes_import_at(&path, &legacy.to_string()).unwrap().commit().unwrap(), 1);
        let exported = export_notes_json_at(&path).unwrap().unwrap();
        let value: Value = serde_json::from_str(&exported).unwrap();
        assert_eq!(value["notes"].as_array().unwrap().len(), 1);
        assert!(export_notes_json_at(&dir.join("missing.db")).unwrap().is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn iso_time_is_plausible() {
        let iso = utc_now_iso();
        assert!(iso.ends_with('Z'));
        assert_eq!(iso.len(), 20);
        assert!(iso.starts_with("20"));
    }
}
