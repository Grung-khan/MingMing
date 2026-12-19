// ----------------------------------------------------------------
// user_data.rs — migrated user-data store (SQLite via rusqlite)
// ----------------------------------------------------------------
// Backing store for renderer groups migrated out of localStorage
// (P2). One logical group per
// localStorage family (e.g. "highlights"); kv table keyed by
// (group_name, key), values are raw strings (JSON text as before).
// Migration is renderer-driven: the JS side scans localStorage once,
// batch-uploads via ud_put_many, marks the group migrated, then
// deletes the legacy keys. Reads/writes after that go through
// ud_get_all / ud_put_many / ud_delete_many.
// ----------------------------------------------------------------

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Manager, State};

pub struct UserDataState(pub Mutex<Option<Connection>>, pub Mutex<Option<PathBuf>>);

/// Returns candidate directories for the user-data store.
/// Tries external first, falls back to internal.
fn candidate_dirs() -> Vec<PathBuf> {
    // 1. Android: external files dir first (user-visible, matches local-databases).
    //    Not every device/build can create it (scoped storage, package id) — probe.
    #[cfg(target_os = "android")]
    {
        let mut v = vec![
            PathBuf::from("/storage/emulated/0/Android/data/com.mingming.app/files/user-data"),
            PathBuf::from("/sdcard/Android/data/com.mingming.app/files/user-data"),
        ];
        if let Some(home) = dirs::home_dir() {
            v.push(home.join("Android/data/com.mingming.app/files/user-data"));
        }
        v
    }
    #[cfg(not(target_os = "android"))]
    {
        Vec::new()
    }
}

/// Returns the primary local-databases directory (for content DBs).
/// Mirrors `get_local_databases_dir` in lib.rs but lives here for shared access.
pub fn resolve_local_databases_dir() -> std::path::PathBuf {
    // 1. Internal storage (Rust import_database_zip stores here)
    let primary = dirs::data_dir()
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("MingMing")
        .join("local-databases");
    if primary.exists() {
        return primary;
    }
    // 2. Also check data_local_dir (some Android versions differ)
    if let Some(local) = dirs::data_local_dir() {
        let local_path = local.join("MingMing").join("local-databases");
        if local_path.exists() {
            return local_path;
        }
    }
    // 3. Android: prefer external files dir (user-visible, matches Kotlin bridge)
    #[cfg(target_os = "android")]
    {
        let candidates = [
            "/storage/emulated/0/Android/data/com.mingming.app/files/local-databases",
            "/sdcard/Android/data/com.mingming.app/files/local-databases",
        ];
        for c in &candidates {
            let p = std::path::PathBuf::from(c);
            if p.exists() {
                return p;
            }
        }
        if let Some(home) = dirs::home_dir() {
            let ext = home.join("Android/data/com.mingming.app/files/local-databases");
            if ext.exists() {
                return ext;
            }
        }
        // Default: create external (dirs::data_dir() returns .local/share on Android — wrong)
        let external = std::path::PathBuf::from(
            "/storage/emulated/0/Android/data/com.mingming.app/files/local-databases",
        );
        let _ = std::fs::create_dir_all(&external);
        return external;
    }
    #[cfg(not(target_os = "android"))]
    primary
}

fn internal_dir() -> PathBuf {
    // App-private storage — always writable without any Android permission.
    dirs::data_dir()
        .or_else(dirs::data_local_dir)
        .unwrap_or_else(|| PathBuf::from("."))
        .join("MingMing")
        .join("user-data")
}

fn try_open(dir: &std::path::Path) -> Result<Connection, String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
    let conn =
        Connection::open(dir.join("user-data.sqlite")).map_err(|e| format!("open user-data.sqlite: {e}"))?;
    conn.busy_timeout(Duration::from_millis(5000))
        .map_err(|e| format!("busy_timeout: {e}"))?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         CREATE TABLE IF NOT EXISTS kv (
             group_name TEXT NOT NULL,
             key        TEXT NOT NULL,
             value      TEXT NOT NULL,
             updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
             PRIMARY KEY (group_name, key)
         );
         CREATE TABLE IF NOT EXISTS migration_state (
             group_name  TEXT NOT NULL PRIMARY KEY,
             migrated_at INTEGER NOT NULL
         );",
    )
    .map_err(|e| format!("schema: {e}"))?;
    Ok(conn)
}

fn open_connection() -> Result<(Connection, PathBuf), String> {
    let mut dirs_to_try = candidate_dirs();
    dirs_to_try.push(internal_dir());
    let mut errs = Vec::new();
    for dir in dirs_to_try {
        match try_open(&dir) {
            Ok(conn) => return Ok((conn, dir)),
            Err(e) => errs.push(e),
        }
    }
    Err(errs.join("; "))
}

/// Open the store once at app setup; safe to call again (no-op).
pub fn init_user_data(app: &tauri::App) {
    match open_connection() {
        Ok((conn, dir)) => {
            eprintln!("[user-data] store open at {}", dir.display());
            let state = app.state::<UserDataState>();
            if let Ok(mut guard) = state.0.lock() {
                *guard = Some(conn);
            };
            if let Ok(mut guard) = state.1.lock() {
                *guard = Some(dir);
            };
        }
        Err(e) => {
            eprintln!("[user-data] failed to open store: {e}");
        }
    }
}

pub(crate) fn with_conn<T>(
    state: &State<UserDataState>,
    f: impl FnOnce(&Connection) -> Result<T, String>,
) -> Result<T, String> {
    let guard = state.0.lock().map_err(|_| "user data store lock poisoned".to_string())?;
    let conn = guard.as_ref().ok_or_else(|| "user data store not open".to_string())?;
    f(conn)
}

/// Load every (key, value) pair of a group. Renderer calls this once per
/// boot to build its in-memory cache.
///
/// `parse = true` (ROADMAP §P2c item 4): the JSON text of every row is
/// parsed HERE, once, so the renderer's per-row `JSON.parse` loops stop
/// re-doing it on every load of a fully-answered bank. A row whose text does
/// not parse stays a string, exactly the outcome the consumer's
/// try/JSON.parse/continue produced.
#[tauri::command]
pub fn ud_get_all(
    state: State<UserDataState>,
    group: String,
    parse: Option<bool>,
) -> Result<Vec<Value>, String> {
    let guard = state.0.lock().map_err(|_| "user data store lock poisoned".to_string())?;
    let conn = guard.as_ref().ok_or_else(|| "user data store not open".to_string())?;
    get_all_rows(conn, &group, parse)
}

fn get_all_rows(conn: &Connection, group: &str, parse: Option<bool>) -> Result<Vec<Value>, String> {
        let mut stmt = conn
            .prepare("SELECT key, value FROM kv WHERE group_name = ?1 ORDER BY key")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![group], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for row in rows {
            let (key, value) = row.map_err(|e| e.to_string())?;
            if parse != Some(true) {
                out.push(serde_json::json!([key, value]));
            } else {
                let parsed =
                    serde_json::from_str::<serde_json::Value>(&value).unwrap_or(Value::String(value));
                out.push(serde_json::json!([key, parsed]));
            }
        }
        Ok(out)
}

/// `ud_get_all`'s blocking half through a test face.
pub fn get_all_for_test(conn: &Connection, group: &str, parse: Option<bool>) -> Result<Vec<Value>, String> {
    get_all_rows(conn, group, parse)
}

/// Batch upsert (group, key, value) entries in one transaction.
#[tauri::command]
pub fn ud_put_many(
    state: State<UserDataState>,
    group: String,
    entries: Vec<(String, String)>,
) -> Result<u64, String> {
    with_conn(&state, |conn| {
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        {
            let mut stmt = tx
                .prepare(
                    "INSERT INTO kv (group_name, key, value, updated_at)
                     VALUES (?1, ?2, ?3, strftime('%s','now'))
                     ON CONFLICT(group_name, key)
                     DO UPDATE SET value = excluded.value,
                                   updated_at = excluded.updated_at",
                )
                .map_err(|e| e.to_string())?;
            for (k, v) in &entries {
                stmt.execute(params![group, k, v]).map_err(|e| e.to_string())?;
            }
        }
        let n = entries.len() as u64;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(n)
    })
}

/// Batch delete keys within a group.
#[tauri::command]
pub fn ud_delete_many(
    state: State<UserDataState>,
    group: String,
    keys: Vec<String>,
) -> Result<u64, String> {
    with_conn(&state, |conn| {
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        {
            let mut stmt = tx
                .prepare("DELETE FROM kv WHERE group_name = ?1 AND key = ?2")
                .map_err(|e| e.to_string())?;
            for k in &keys {
                stmt.execute(params![group, k]).map_err(|e| e.to_string())?;
            }
        }
        let n = keys.len() as u64;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(n)
    })
}

/// ROADMAP — Reset Progress fix. Wipe WHOLE groups in one transaction.
///
/// The renderer's reset used to delete the SQLite-backed groups through
/// the queued outbox flush (a microtask `ud_delete_many` per batch) and
/// immediately `alert()` + `location.reload()` — the flush routinely lost
/// the race against the navigation, so every progress row survived the
/// reset and resurfaced after the reload. The reset now calls this
/// instead: no dependence on what the renderer happens to have cached,
/// one awaited transaction, per-group deleted counts back.
///
/// `groups` = the canonical group targets as ud_delete_many sees them
/// (e.g. `<origin>::progress`).
pub fn clear_group_rows(
    conn: &Connection,
    groups: &[String],
) -> Result<Vec<(String, i64)>, String> {
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let mut counts = Vec::with_capacity(groups.len());
    {
        let mut stmt = tx
            .prepare("DELETE FROM kv WHERE group_name = ?1")
            .map_err(|e| e.to_string())?;
        for group in groups {
            let n = stmt.execute(params![group]).map_err(|e| e.to_string())?;
            counts.push((group.clone(), n as i64));
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(counts)
}

#[tauri::command]
pub fn ud_clear_groups(
    state: State<UserDataState>,
    groups: Vec<String>,
) -> Result<Vec<(String, i64)>, String> {
    with_conn(&state, |conn| clear_group_rows(conn, &groups))
}

/// ROADMAP §P2c item 7 — backup import merge + write, in Rust.
///
/// The renderer's backup import used to run a per-key
/// read → JSON.parse → deep-merge → JSON.stringify → setItem loop over
/// every SQLite-backed key (one row per answered question bank row: a
/// full uworld_progress import means thousands of setItem calls and as
/// many re-serializations of every `answerHistory` array member).
///
/// `entries = [[group, key, incoming]]` (the canonical group target as
/// ud_put_many sees it, e.g. `<origin>::progress`, and the canonical key).
/// For each entry the CURRENT row is read here, the merge semantics of
/// `importOrMergeValue`/`mergeStoreValues` are applied, the row is
/// upserted exactly like ud_put_many does, and all of it happens in one
/// transaction. The merged strings come back so the renderer can level
/// its caches in place instead of re-reading the store.
///
/// An entry whose row does not exist (or whose text does not parse) is
/// written as-is — the old importOrMergeValue fallthrough.
#[tauri::command]
pub fn ud_backup_import(
    state: State<UserDataState>,
    entries: Vec<(String, String, Value)>,
) -> Result<Vec<(String, String, String)>, String> {
    with_conn(&state, |conn| backup_import_rows(conn, &entries))
}

pub fn backup_import_rows(
    conn: &Connection,
    entries: &[(String, String, Value)],
) -> Result<Vec<(String, String, String)>, String> {
    write_backup_rows(conn, entries, false)
}

/// The same write, but a row the database already holds wins: the stored
/// text comes back unchanged and nothing is upserted. Used for rows the
/// import RECOVERS from a damaged key (backup.rs `recover_collapsed_answer_key`)
/// — a recovery may fill a hole, never rewrite history that survived.
pub fn backup_import_rows_missing(
    conn: &Connection,
    entries: &[(String, String, Value)],
) -> Result<Vec<(String, String, String)>, String> {
    write_backup_rows(conn, entries, true)
}

/// Both backup row families in ONE transaction: the merged rows and the
/// recovered-if-absent rows commit together or not at all. This is the store
/// half of a restore, so a failure here rolls everything back.
pub fn backup_import_rows_all(
    conn: &Connection,
    entries: &[(String, String, Value)],
    missing: &[(String, String, Value)],
) -> Result<Vec<(String, String, String)>, String> {
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let mut out = write_backup_rows_in(&tx, entries, false)?;
    out.extend(write_backup_rows_in(&tx, missing, true)?);
    tx.commit().map_err(|e| e.to_string())?;
    Ok(out)
}

fn write_backup_rows(
    conn: &Connection,
    entries: &[(String, String, Value)],
    keep_existing: bool,
) -> Result<Vec<(String, String, String)>, String> {
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let out = write_backup_rows_in(&tx, entries, keep_existing)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(out)
}

fn write_backup_rows_in(
    conn: &Connection,
    entries: &[(String, String, Value)],
    keep_existing: bool,
) -> Result<Vec<(String, String, String)>, String> {
    let mut out = Vec::with_capacity(entries.len());
    {
        let mut select = conn
            .prepare("SELECT value FROM kv WHERE group_name = ?1 AND key = ?2")
            .map_err(|e| e.to_string())?;
        let mut upsert = conn
            .prepare(
                "INSERT INTO kv (group_name, key, value, updated_at)
                 VALUES (?1, ?2, ?3, strftime('%s','now'))
                 ON CONFLICT(group_name, key)
                 DO UPDATE SET value = excluded.value,
                               updated_at = excluded.updated_at",
            )
            .map_err(|e| e.to_string())?;
        for (group, key, incoming) in entries {
            let current: Option<String> = select
                .query_row(params![group, key], |row| row.get(0))
                .optional()
                .map_err(|e| e.to_string())?;
            if keep_existing {
                if let Some(existing) = current {
                    // Already there: report it so the renderer cache levels on
                    // the stored value, and leave the row alone.
                    out.push((group.clone(), key.clone(), existing));
                    continue;
                }
            }
            let merged = import_or_merge_row(current.as_deref(), incoming);
            upsert
                .execute(params![group, key, merged])
                .map_err(|e| e.to_string())?;
            out.push((group.clone(), key.clone(), merged));
        }
    }
    Ok(out)
}

/// `importOrMergeValue` against a directly-read row: no current row (or
/// text that fails to parse) → the incoming value as-is; otherwise the
/// merged value serialized as text, exactly what setItem received before.
pub fn import_or_merge_row(current: Option<&str>, incoming: &Value) -> String {
    let incoming_text = serde_json::to_string(incoming).unwrap_or_else(|_| "null".to_string());
    let Some(current_text) = current else {
        return incoming_text;
    };
    let Ok(current_value) = serde_json::from_str::<Value>(current_text) else {
        return incoming_text;
    };
    let merged = merge_store_values(&current_value, incoming);
    serde_json::to_string(&merged).unwrap_or(incoming_text)
}

fn is_map_json(v: &Value) -> bool {
    v.is_object()
}

fn is_json_seq(v: &Value) -> bool {
    v.is_array()
}

/// `x && typeof x === "object"` over a parsed row member: JSON objects and
/// arrays only (every falsy JSON scalar — null, 0, "", false — is out).
fn is_json_composite(v: &Value) -> bool {
    v.is_object() || v.is_array()
}

/// `idOf` from mergeStoreValues: `x.id ?? x._id ?? x.cardId`, where `??`
/// steps over null/undefined — a present non-null member value is the id.
fn id_of(x: &Value) -> Option<Value> {
    if !is_json_composite(x) {
        return None;
    }
    let obj = Value::as_object(x)?;
    for key in ["id", "_id", "cardId"] {
        match obj.get(key) {
            Some(v) if !v.is_null() => return Some(v.clone()),
            _ => {}
        }
    }
    None
}

/// Port of `mergeStoreValues` (ui-components.js): objects merge key-wise,
/// arrays merge by id when they line up, dedupe by JSON text otherwise,
/// and any other pair of values takes the incoming one.
pub fn merge_store_values(current: &Value, incoming: &Value) -> Value {
    if is_map_json(current) && is_map_json(incoming) {
        let mut out = current.as_object().unwrap().clone();
        for (k, v) in incoming.as_object().unwrap() {
            let merged = match out.get(k) {
                Some(cur) => merge_store_values(cur, v),
                None => v.clone(),
            };
            out.insert(k.clone(), merged);
        }
        return Value::Object(out);
    }
    if is_json_seq(current) && is_json_seq(incoming) {
        let current_arr = current.as_array().unwrap();
        let incoming_arr = incoming.as_array().unwrap();
        if !current_arr.is_empty()
            && incoming_arr.iter().all(is_json_composite)
            && incoming_arr.iter().any(|x| id_of(x).is_some())
        {
            // Map-by-id: JS m.set keeps the FIRST insertion position for
            // a repeated id and the LAST value set — current members first
            // (replacing in place), then incoming ones. Members with no id
            // share the single `undefined` Map key: first position, last
            // value — same as m.set(undefined, …).
            let mut out: Vec<Value> = Vec::with_capacity(current_arr.len());
            let mut by_id: HashMap<Option<Value>, usize> = HashMap::new();
            let place = |x: &Value, out: &mut Vec<Value>, by_id: &mut HashMap<Option<Value>, usize>| {
                let id = id_of(x);
                match by_id.get(&id) {
                    Some(&idx) => out[idx] = x.clone(),
                    None => {
                        by_id.insert(id, out.len());
                        out.push(x.clone());
                    }
                }
            };
            for x in current_arr {
                place(x, &mut out, &mut by_id);
            }
            for x in incoming_arr {
                place(x, &mut out, &mut by_id);
            }
            return Value::Array(out);
        }
        // Dedupe path: `[...current, ...incoming]`, a member joins when its
        // JSON text has not been seen. JS inserts with parse-order keys, so
        // serde's preserve_order stringify produces the same text.
        let mut out: Vec<Value> = Vec::new();
        let mut seen: HashSet<String> = HashSet::new();
        for x in current_arr.iter().chain(incoming_arr.iter()) {
            if seen.insert(serde_json::to_string(x).unwrap_or_default()) {
                out.push(x.clone());
            }
        }
        return Value::Array(out);
    }
    incoming.clone()
}

/// Has the renderer finished migrating this group out of localStorage?
#[tauri::command]
pub fn ud_migration_state(state: State<UserDataState>, group: String) -> Result<bool, String> {
    with_conn(&state, |conn| {
        let n: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM migration_state WHERE group_name = ?1",
                params![group],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        Ok(n > 0)
    })
}

/// Mark a group migrated (called after the LS → SQLite upload succeeds).
#[tauri::command]
pub fn ud_mark_migrated(state: State<UserDataState>, group: String) -> Result<(), String> {
    with_conn(&state, |conn| {
        conn.execute(
            "INSERT INTO migration_state (group_name, migrated_at)
             VALUES (?1, strftime('%s','now'))
             ON CONFLICT(group_name) DO NOTHING",
            params![group],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    })
}

/// Store location, for debugging/status display.
#[tauri::command]
pub fn ud_info(state: State<UserDataState>) -> Result<String, String> {
    let dir = state
        .1
        .lock()
        .ok()
        .and_then(|g| g.clone())
        .unwrap_or_else(internal_dir);
    Ok(dir.join("user-data.sqlite").to_string_lossy().into_owned())
}
