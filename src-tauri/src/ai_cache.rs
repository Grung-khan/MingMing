// src-tauri/src/ai_cache.rs
// Optional persistence of AI explanations for a question bank:
// db_ai_cache_read, db_ai_cache_append, db_ai_cache_clear, db_ai_cache_compact.
//
// The renderer never names a path. It sends the registered content-DB id
// (`db_id`); the cache file is always `<bank folder>/ai-explanations.jsonl`,
// where the bank folder is the parent of the file DbPool::known_path(db_id)
// returns. An unregistered db_id is an error, never a heuristic lookup.
//
// Confinement, defense in depth:
//   1. the folder comes from the pool registry, not from the caller;
//   2. the canonicalized folder must live inside the local-databases root;
//   3. the final file name must be exactly `ai-explanations.jsonl`;
//   4. an existing cache file must be a regular file, never a symlink.
// A read-only bank folder produces a clear error - there is no fallback
// location.
//
// Chat is never persisted; this file only holds explanation entries.

use crate::db_pool::DbPool;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::{command, State};

/// Fixed cache file name. Never derived from input.
const CACHE_FILE: &str = "ai-explanations.jsonl";
/// Largest single entry (serialized line, without the newline).
const MAX_ENTRY_BYTES: usize = 256 * 1024;
/// Largest cache file. Append refuses to grow past it; compact is the remedy.
const MAX_FILE_BYTES: u64 = 32 * 1024 * 1024;
/// Most entries a read returns (the file itself is also capped at 32 MB).
const MAX_READ_ENTRIES: usize = 5000;

/// Serializes every file operation: two appends must not interleave, and a
/// compact must not rewrite the file under a concurrent append. A single
/// process-wide lock is enough - the cache is tiny and rarely touched.
static CACHE_LOCK: Mutex<()> = Mutex::new(());

fn cache_lock() -> MutexGuard<'static, ()> {
    CACHE_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[derive(Debug, Deserialize)]
pub struct AiCacheReadRequest {
    pub db_id: String,
}

#[derive(Debug, Deserialize)]
pub struct AiCacheAppendRequest {
    pub db_id: String,
    pub entry: serde_json::Value,
}

#[derive(Debug, Deserialize)]
pub struct AiCacheClearRequest {
    pub db_id: String,
}

#[derive(Debug, Deserialize)]
pub struct AiCacheCompactRequest {
    pub db_id: String,
}

/// JS shape: `{ written: boolean, bytes: number, reason?: string }`.
#[derive(Debug, Serialize)]
pub struct AiCacheAppendResult {
    pub written: bool,
    pub bytes: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// JS shape: `{ removed: boolean }`.
#[derive(Debug, Serialize)]
pub struct AiCacheClearResult {
    pub removed: bool,
}

/// JS shape: `{ kept: number, dropped: number }`.
#[derive(Debug, Serialize)]
pub struct AiCacheCompactResult {
    pub kept: usize,
    pub dropped: usize,
}

/// Resolve the cache file for a bank folder.
///
/// `root` is the local-databases root and `db_path` the registered content DB.
/// Both are canonicalized before the containment test, so a symlinked folder
/// is judged by where it really points. The final name is fixed and an
/// existing file must be a regular file.
fn resolve_cache_path(root: &Path, db_path: &Path) -> Result<PathBuf, String> {
    let folder = db_path
        .parent()
        .ok_or_else(|| "AI cache: content db has no parent folder".to_string())?;
    let folder_real = folder
        .canonicalize()
        .map_err(|e| format!("AI cache: bank folder {}: {e}", folder.display()))?;
    let root_real = root
        .canonicalize()
        .map_err(|e| format!("AI cache: local-databases root {}: {e}", root.display()))?;
    if !folder_real.starts_with(&root_real) {
        return Err("AI cache: bank folder is outside local-databases".to_string());
    }
    let path = folder_real.join(CACHE_FILE);
    if path.file_name().and_then(|n| n.to_str()) != Some(CACHE_FILE) {
        return Err("AI cache: invalid cache file name".to_string());
    }
    // symlink_metadata does not follow links: a symlink is rejected even when
    // it points to a regular file inside the folder.
    match std::fs::symlink_metadata(&path) {
        Ok(meta) if meta.file_type().is_symlink() => {
            return Err("AI cache: cache file must not be a symlink".to_string())
        }
        Ok(meta) if !meta.is_file() => {
            return Err("AI cache: cache path is not a regular file".to_string())
        }
        _ => {}
    }
    Ok(path)
}

/// The cache path for a registered db_id, confined to the local-databases
/// root. Unregistered id = error.
fn cache_path_for(pool: &DbPool, db_id: &str) -> Result<PathBuf, String> {
    let db_path = pool
        .known_path(db_id)
        .ok_or_else(|| format!("content db not registered: {db_id}"))?;
    resolve_cache_path(&crate::paths::local_databases_dir(), &db_path)
}

/// An entry is appendable only when it carries the cache key and the text:
/// a JSON object with non-empty string `qid`, non-empty string `promptHash`
/// and string `text`.
fn validate_entry(entry: &serde_json::Value) -> Result<(), String> {
    let obj = entry
        .as_object()
        .ok_or_else(|| "AI cache: entry must be a JSON object".to_string())?;
    match obj.get("qid").and_then(|v| v.as_str()) {
        Some(s) if !s.is_empty() => {}
        _ => return Err("AI cache: entry.qid must be a non-empty string".to_string()),
    }
    match obj.get("promptHash").and_then(|v| v.as_str()) {
        Some(s) if !s.is_empty() => {}
        _ => return Err("AI cache: entry.promptHash must be a non-empty string".to_string()),
    }
    if !obj.get("text").map(|v| v.is_string()).unwrap_or(false) {
        return Err("AI cache: entry.text must be a string".to_string());
    }
    Ok(())
}

fn entry_key(entry: &serde_json::Value) -> Option<(String, String)> {
    let obj = entry.as_object()?;
    let qid = obj.get("qid")?.as_str()?;
    let hash = obj.get("promptHash")?.as_str()?;
    if qid.is_empty() || hash.is_empty() {
        return None;
    }
    Some((qid.to_string(), hash.to_string()))
}

/// Parse object lines from the cache file.
///
/// Reads at most 32 MB (a truncated final line simply fails to parse and is
/// skipped), keeps only JSON objects, and reports malformed lines. `max_entries`
/// of 0 means no entry cap (compact must see every line); a read caps it.
/// Never logs line content.
fn read_raw(path: &Path, max_entries: usize) -> Result<(Vec<serde_json::Value>, usize), String> {
    if !path.exists() {
        return Ok((Vec::new(), 0));
    }
    let file = File::open(path).map_err(|e| format!("AI cache: read {}: {e}", path.display()))?;
    let mut reader = BufReader::new(file).take(MAX_FILE_BYTES);
    let mut entries = Vec::new();
    let mut malformed = 0usize;
    let mut buf = Vec::new();
    loop {
        buf.clear();
        let n = reader
            .read_until(b'\n', &mut buf)
            .map_err(|e| format!("AI cache: read {}: {e}", path.display()))?;
        if n == 0 {
            break;
        }
        if max_entries > 0 && entries.len() >= max_entries {
            break;
        }
        let line = match std::str::from_utf8(&buf) {
            Ok(s) => s.trim(),
            Err(_) => {
                malformed += 1;
                continue;
            }
        };
        if line.is_empty() {
            continue;
        }
        match serde_json::from_str::<serde_json::Value>(line) {
            Ok(serde_json::Value::Object(obj)) => entries.push(serde_json::Value::Object(obj)),
            _ => malformed += 1,
        }
    }
    Ok((entries, malformed))
}

/// Read the cache: object lines only, malformed lines skipped, capped.
fn read_entries(path: &Path) -> Result<Vec<serde_json::Value>, String> {
    let _guard = cache_lock();
    let (entries, _) = read_raw(path, MAX_READ_ENTRIES)?;
    Ok(entries)
}

/// Append one entry as a single line.
///
/// Invalid entries are rejected with an error. A too-large entry or a full
/// file returns `written: false` with a reason and leaves the file untouched.
fn append_entry(
    path: &Path,
    entry: &serde_json::Value,
) -> Result<AiCacheAppendResult, String> {
    validate_entry(entry)?;
    let mut line = serde_json::to_vec(entry)
        .map_err(|e| format!("AI cache: serialize entry: {e}"))?;
    if line.len() > MAX_ENTRY_BYTES {
        return Ok(AiCacheAppendResult {
            written: false,
            bytes: 0,
            reason: Some("entry too large".to_string()),
        });
    }
    line.push(b'\n');

    let _guard = cache_lock();
    let current = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
    if current.saturating_add(line.len() as u64) > MAX_FILE_BYTES {
        return Ok(AiCacheAppendResult {
            written: false,
            bytes: 0,
            reason: Some("cache full".to_string()),
        });
    }
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|e| {
            format!(
                "AI cache: cannot write {}: {e} (is the bank folder read-only?)",
                path.display()
            )
        })?;
    file.write_all(&line)
        .map_err(|e| format!("AI cache: write {}: {e}", path.display()))?;
    file.sync_data()
        .map_err(|e| format!("AI cache: sync {}: {e}", path.display()))?;
    Ok(AiCacheAppendResult {
        written: true,
        bytes: line.len(),
        reason: None,
    })
}

fn clear_file(path: &Path) -> Result<AiCacheClearResult, String> {
    let _guard = cache_lock();
    match std::fs::remove_file(path) {
        Ok(()) => Ok(AiCacheClearResult { removed: true }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            Ok(AiCacheClearResult { removed: false })
        }
        Err(e) => Err(format!("AI cache: clear {}: {e}", path.display())),
    }
}

/// Keep the newest entry per `(qid, promptHash)`, drop malformed lines, and
/// rewrite through a temp file + rename so a crash never leaves a half file.
fn compact_file(path: &Path) -> Result<AiCacheCompactResult, String> {
    let _guard = cache_lock();
    let (entries, malformed) = read_raw(path, 0)?;
    let total = entries.len();

    let mut index: HashMap<(String, String), usize> = HashMap::new();
    let mut kept_entries: Vec<serde_json::Value> = Vec::new();
    let mut unkeyed = 0usize;
    for entry in entries {
        match entry_key(&entry) {
            Some(key) => match index.get(&key) {
                // Later lines are newer: overwrite in place.
                Some(&i) => kept_entries[i] = entry,
                None => {
                    index.insert(key, kept_entries.len());
                    kept_entries.push(entry);
                }
            },
            None => unkeyed += 1,
        }
    }
    let kept = kept_entries.len();
    let dropped = malformed + unkeyed + (total - kept);

    // In the same folder, so the rename is atomic on one filesystem.
    let tmp = path.with_file_name(format!("{CACHE_FILE}.tmp-{}", std::process::id()));
    let _ = std::fs::remove_file(&tmp);
    let write_tmp = || -> Result<(), String> {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)
            .map_err(|e| {
                format!(
                    "AI cache: cannot write {}: {e} (is the bank folder read-only?)",
                    tmp.display()
                )
            })?;
        for entry in &kept_entries {
            serde_json::to_writer(&mut file, entry)
                .map_err(|e| format!("AI cache: serialize entry: {e}"))?;
            file.write_all(b"\n")
                .map_err(|e| format!("AI cache: write {}: {e}", tmp.display()))?;
        }
        file.sync_data()
            .map_err(|e| format!("AI cache: sync {}: {e}", tmp.display()))
    };
    if let Err(e) = write_tmp() {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("AI cache: replace {}: {e}", path.display())
    })?;
    Ok(AiCacheCompactResult { kept, dropped })
}

/// Read the persisted AI explanations of one bank. The caller names the
/// registered db_id, never a path.
#[command]
pub async fn db_ai_cache_read(
    pool: State<'_, Arc<DbPool>>,
    req: AiCacheReadRequest,
) -> Result<Vec<serde_json::Value>, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let path = cache_path_for(&pool, &req.db_id)?;
        read_entries(&path)
    })
    .await
    .map_err(|e| format!("db_ai_cache_read task failed: {e}"))?
}

/// Append one AI explanation to the bank's cache. See append_entry.
#[command]
pub async fn db_ai_cache_append(
    pool: State<'_, Arc<DbPool>>,
    req: AiCacheAppendRequest,
) -> Result<AiCacheAppendResult, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let path = cache_path_for(&pool, &req.db_id)?;
        append_entry(&path, &req.entry)
    })
    .await
    .map_err(|e| format!("db_ai_cache_append task failed: {e}"))?
}

/// Remove the bank's cache file. Missing file is `removed: false`, not an error.
#[command]
pub async fn db_ai_cache_clear(
    pool: State<'_, Arc<DbPool>>,
    req: AiCacheClearRequest,
) -> Result<AiCacheClearResult, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let path = cache_path_for(&pool, &req.db_id)?;
        clear_file(&path)
    })
    .await
    .map_err(|e| format!("db_ai_cache_clear task failed: {e}"))?
}

/// Deduplicate and shrink the bank's cache. See compact_file.
#[command]
pub async fn db_ai_cache_compact(
    pool: State<'_, Arc<DbPool>>,
    req: AiCacheCompactRequest,
) -> Result<AiCacheCompactResult, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let path = cache_path_for(&pool, &req.db_id)?;
        compact_file(&path)
    })
    .await
    .map_err(|e| format!("db_ai_cache_compact task failed: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    /// A temp local-databases root with one bank folder inside it.
    fn temp_root(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mm-ai-cache-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("bank-a")).unwrap();
        dir
    }

    /// The bank's primary content DB inside the root, plus the resolved cache
    /// path for it.
    fn bank(root: &Path) -> (PathBuf, PathBuf) {
        let db = root.join("bank-a").join("content.db");
        std::fs::write(&db, b"not really sqlite").unwrap();
        let cache = resolve_cache_path(root, &db).unwrap();
        (db, cache)
    }

    fn entry(qid: &str, hash: &str, text: &str) -> Value {
        json!({ "qid": qid, "promptHash": hash, "text": text })
    }

    #[test]
    fn append_read_round_trip() {
        let root = temp_root("roundtrip");
        let (_db, cache) = bank(&root);

        let first = entry("q1", "h1", "explanation one");
        let second = entry("q2", "h2", "explanation two");
        let r = append_entry(&cache, &first).unwrap();
        assert!(r.written);
        assert!(r.bytes > 0);
        assert!(r.reason.is_none());
        assert!(append_entry(&cache, &second).unwrap().written);

        let read = read_entries(&cache).unwrap();
        assert_eq!(read, vec![first, second]);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn malformed_lines_are_skipped() {
        let root = temp_root("malformed");
        let (_db, cache) = bank(&root);
        let good = entry("q1", "h1", "good");
        let content = format!(
            "not json\n\n{}\n[1,2,3]\n{{\"broken\": \n{}\n",
            good,
            entry("q2", "h2", "also good")
        );
        std::fs::write(&cache, content).unwrap();

        let read = read_entries(&cache).unwrap();
        assert_eq!(read.len(), 2);
        assert_eq!(read[0]["qid"], json!("q1"));
        assert_eq!(read[1]["qid"], json!("q2"));

        // Compact counts the malformed lines as dropped.
        let c = compact_file(&cache).unwrap();
        assert_eq!(c.kept, 2);
        assert_eq!(c.dropped, 3);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn compact_keeps_newest_per_key() {
        let root = temp_root("compact");
        let (_db, cache) = bank(&root);
        append_entry(&cache, &entry("q1", "h1", "old")).unwrap();
        append_entry(&cache, &entry("q1", "h1", "new")).unwrap();
        append_entry(&cache, &entry("q1", "h2", "other prompt")).unwrap();
        append_entry(&cache, &entry("q2", "h1", "other question")).unwrap();

        let c = compact_file(&cache).unwrap();
        assert_eq!(c.kept, 3);
        assert_eq!(c.dropped, 1);

        let read = read_entries(&cache).unwrap();
        assert_eq!(read.len(), 3);
        let q1h1: Vec<_> = read
            .iter()
            .filter(|e| e["qid"] == json!("q1") && e["promptHash"] == json!("h1"))
            .collect();
        assert_eq!(q1h1.len(), 1);
        assert_eq!(q1h1[0]["text"], json!("new"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn invalid_entries_are_rejected() {
        let root = temp_root("invalid");
        let (_db, cache) = bank(&root);

        let bad = [
            json!([1, 2, 3]),
            json!({ "promptHash": "h1", "text": "t" }),
            json!({ "qid": "", "promptHash": "h1", "text": "t" }),
            json!({ "qid": "q1", "promptHash": "", "text": "t" }),
            json!({ "qid": "q1", "promptHash": "h1" }),
            json!({ "qid": "q1", "promptHash": "h1", "text": 7 }),
        ];
        for entry in bad {
            assert!(append_entry(&cache, &entry).is_err(), "{entry} must be rejected");
        }
        assert!(!cache.exists(), "a rejected entry must not create the file");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn oversized_entry_and_full_file_are_refused() {
        let root = temp_root("limits");
        let (_db, cache) = bank(&root);

        let big = entry("q1", "h1", &"x".repeat(MAX_ENTRY_BYTES));
        let r = append_entry(&cache, &big).unwrap();
        assert!(!r.written);
        assert_eq!(r.reason.as_deref(), Some("entry too large"));

        // A sparse file at the cap: the append must not grow it.
        let f = File::create(&cache).unwrap();
        f.set_len(MAX_FILE_BYTES).unwrap();
        drop(f);
        let r = append_entry(&cache, &entry("q1", "h1", "small")).unwrap();
        assert!(!r.written);
        assert_eq!(r.reason.as_deref(), Some("cache full"));
        assert_eq!(std::fs::metadata(&cache).unwrap().len(), MAX_FILE_BYTES);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn unregistered_db_id_is_rejected() {
        let pool = DbPool::new(2);
        let err = cache_path_for(&pool, "local:never-registered").unwrap_err();
        assert!(err.contains("not registered"), "{err}");
    }

    #[test]
    fn path_is_exactly_the_bank_folder_file() {
        let root = temp_root("path");
        let (db, cache) = bank(&root);
        let folder = db.parent().unwrap().canonicalize().unwrap();
        assert_eq!(cache.parent(), Some(folder.as_path()));
        assert_eq!(
            cache.file_name().and_then(|n| n.to_str()),
            Some("ai-explanations.jsonl")
        );
        // Nothing else was created next to the database.
        let names: Vec<_> = std::fs::read_dir(&folder)
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, vec!["content.db".to_string()]);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn folder_outside_the_root_is_rejected() {
        let root = temp_root("outside");
        let outside = root.join("outside");
        std::fs::create_dir_all(&outside).unwrap();
        let db = outside.join("content.db");
        std::fs::write(&db, b"x").unwrap();
        let err = resolve_cache_path(&root.join("bank-a"), &db).unwrap_err();
        assert!(err.contains("outside local-databases"), "{err}");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn symlinked_cache_file_is_rejected() {
        let root = temp_root("symlink");
        let (_db, cache) = bank(&root);
        let target = root.join("elsewhere.jsonl");
        std::fs::write(&target, b"").unwrap();
        std::os::unix::fs::symlink(&target, &cache).unwrap();
        // Every command resolves the path first; the guard lives there.
        let db = root.join("bank-a").join("content.db");
        let err = resolve_cache_path(&root, &db).unwrap_err();
        assert!(err.contains("symlink"), "{err}");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn clear_removes_the_file() {
        let root = temp_root("clear");
        let (_db, cache) = bank(&root);
        append_entry(&cache, &entry("q1", "h1", "t")).unwrap();
        assert!(cache.exists());

        assert!(clear_file(&cache).unwrap().removed);
        assert!(!cache.exists());
        // Idempotent: a missing file is removed:false, not an error.
        assert!(!clear_file(&cache).unwrap().removed);
        let _ = std::fs::remove_dir_all(&root);
    }
}
