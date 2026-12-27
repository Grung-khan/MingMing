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
//   4. an existing cache file must be a regular file, never a symlink;
//   5. every open re-checks the final component (lstat, then dev/ino on Unix),
//      so a symlink swapped in after the resolve is refused too.
// A read-only bank folder produces a clear error - there is no fallback
// location.
//
// Chat is never persisted; this file only holds explanation entries.

use crate::db_pool::DbPool;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{File, Metadata, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use tauri::{command, State};

/// Fixed cache file name. Never derived from input.
const CACHE_FILE: &str = "ai-explanations.jsonl";
/// Largest single entry (serialized line, without the newline).
const MAX_ENTRY_BYTES: usize = 256 * 1024;
/// Largest cache file. Append refuses to grow past it; compact is the remedy.
const MAX_FILE_BYTES: u64 = 32 * 1024 * 1024;
/// Most entries a read returns, newest first (the file itself is also capped
/// at 32 MB).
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

/// An entry is appendable only when it carries the full cache key and the
/// text: a JSON object with non-empty string `qid`, non-empty string
/// `promptHash`, non-empty string `cacheKey` and string `text`.
///
/// `cacheKey` is required because the loader keys memory by it: a line with
/// only qid/promptHash can never be loaded, so accepting it would only fill the
/// file with dead entries.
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
    match obj.get("cacheKey").and_then(|v| v.as_str()) {
        Some(s) if !s.is_empty() => {}
        _ => return Err("AI cache: entry.cacheKey must be a non-empty string".to_string()),
    }
    if !obj.get("text").map(|v| v.is_string()).unwrap_or(false) {
        return Err("AI cache: entry.text must be a string".to_string());
    }
    Ok(())
}

/// Identity used by compaction: the full `cacheKey` when a line carries one,
/// else the legacy `(qid, promptHash)` pair. The first tuple element tags which
/// kind it is, so a legacy pair can never collide with a cache key string.
fn entry_key(entry: &serde_json::Value) -> Option<(String, String)> {
    let obj = entry.as_object()?;
    if let Some(key) = obj.get("cacheKey").and_then(|v| v.as_str()) {
        if !key.is_empty() {
            return Some(("cacheKey".to_string(), key.to_string()));
        }
    }
    let qid = obj.get("qid")?.as_str()?;
    let hash = obj.get("promptHash")?.as_str()?;
    if qid.is_empty() || hash.is_empty() {
        return None;
    }
    Some(("legacy".to_string(), format!("{qid}\u{0}{hash}")))
}

/// How the sidecar is opened.
#[derive(Clone, Copy, Debug)]
enum OpenMode {
    Read,
    Append,
}

/// lstat the sidecar without following the final component.
///
/// `Ok(None)` means it does not exist. A symlink, directory or device is an
/// error: the cache is always one plain file inside the bank folder.
fn lstat_regular(path: &Path) -> Result<Option<Metadata>, String> {
    match std::fs::symlink_metadata(path) {
        Ok(meta) => {
            if meta.file_type().is_symlink() {
                return Err(format!("AI cache: {} is a symlink", path.display()));
            }
            if !meta.is_file() {
                return Err(format!(
                    "AI cache: {} is not a regular file",
                    path.display()
                ));
            }
            Ok(Some(meta))
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("AI cache: inspect {}: {e}", path.display())),
    }
}

/// Check an opened handle: it must be a regular file and, on Unix, must still
/// be the inode the path named before the open (or the one it names now, for a
/// file this open created).
fn check_opened(path: &Path, before: Option<&Metadata>, file: &File) -> Result<(), String> {
    let opened = file
        .metadata()
        .map_err(|e| format!("AI cache: stat {}: {e}", path.display()))?;
    if !opened.is_file() {
        return Err(format!(
            "AI cache: {} is not a regular file",
            path.display()
        ));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let expected = match before {
            Some(meta) => Some((meta.dev(), meta.ino())),
            // The open created it: the path must name that same inode now.
            None => lstat_regular(path)?.map(|meta| (meta.dev(), meta.ino())),
        };
        if let Some((dev, ino)) = expected {
            if opened.dev() != dev || opened.ino() != ino {
                return Err(format!(
                    "AI cache: {} changed while it was opened",
                    path.display()
                ));
            }
        }
    }
    #[cfg(not(unix))]
    {
        // The parent is already canonicalized and confined; the regular-file
        // checks above are the best a non-Unix target can do.
        let _ = before;
    }
    Ok(())
}

/// Open the sidecar without ever following a symlink.
///
/// `resolve_cache_path` checks the path, but a local process can swap the
/// final component between that check and the open, and `File::open` /
/// `OpenOptions::append` would follow the swap. So every open re-checks:
///   1. the pre-open lstat must be a regular file (or absent);
///   2. the opened handle must be a regular file;
///   3. on Unix its (dev, ino) must equal the pre-open lstat's;
///   4. append creates with `create_new`, which cannot follow a symlink, and
///      only opens an existing file after the lstat check.
fn open_sidecar(path: &Path, mode: OpenMode) -> Result<File, String> {
    let before = lstat_regular(path)?;
    let open_err = |e: std::io::Error| format!("AI cache: open {}: {e}", path.display());
    let file = match mode {
        OpenMode::Read => {
            if before.is_none() {
                return Err(format!("AI cache: {} does not exist", path.display()));
            }
            File::open(path).map_err(open_err)?
        }
        OpenMode::Append => {
            if before.is_none() {
                // O_EXCL never follows a symlink for the final component.
                match OpenOptions::new().append(true).create_new(true).open(path) {
                    Ok(file) => file,
                    Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                        // Created between the lstat and the open: re-check it.
                        if lstat_regular(path)?.is_none() {
                            return Err(format!("AI cache: {} vanished", path.display()));
                        }
                        OpenOptions::new()
                            .append(true)
                            .open(path)
                            .map_err(open_err)?
                    }
                    Err(e) => return Err(open_err(e)),
                }
            } else {
                OpenOptions::new()
                    .append(true)
                    .open(path)
                    .map_err(open_err)?
            }
        }
    };
    check_opened(path, before.as_ref(), &file)?;
    Ok(file)
}

/// One raw line of the sidecar.
enum ParsedLine {
    Entry(serde_json::Value),
    Malformed,
    Empty,
}

/// Classify one raw line. Only JSON objects are entries; a blank line is
/// neither an entry nor malformed. Never logs line content.
fn parse_line(buf: &[u8]) -> ParsedLine {
    let line = match std::str::from_utf8(buf) {
        Ok(s) => s.trim(),
        Err(_) => return ParsedLine::Malformed,
    };
    if line.is_empty() {
        return ParsedLine::Empty;
    }
    match serde_json::from_str::<serde_json::Value>(line) {
        Ok(serde_json::Value::Object(obj)) => ParsedLine::Entry(serde_json::Value::Object(obj)),
        _ => ParsedLine::Malformed,
    }
}

/// Parse object lines from the cache file, newest first.
///
/// The file is append-only, so a capped read wants the tail, not the head: the
/// reader walks backwards from the end in fixed chunks, assembling complete
/// lines, and stops once `max_entries` valid entries are collected. It never
/// looks at more than `MAX_FILE_BYTES` even when the file on disk is larger, so
/// memory stays bounded by the cap. `max_entries` of 0 means no entry cap
/// (compact must see every line); a read caps it.
///
/// A final line without a trailing newline is still parsed (the file may end
/// mid-write). A line that crosses the cap boundary is discarded: only its tail
/// is in the window. Never logs line content.
fn read_raw(path: &Path, max_entries: usize) -> Result<(Vec<serde_json::Value>, usize), String> {
    // A missing cache is empty; a symlink or directory is an error, not empty.
    match std::fs::symlink_metadata(path) {
        Ok(_) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((Vec::new(), 0)),
        Err(e) => return Err(format!("AI cache: inspect {}: {e}", path.display())),
    }
    let mut file = open_sidecar(path, OpenMode::Read)?;
    let len = file
        .metadata()
        .map_err(|e| format!("AI cache: stat {}: {e}", path.display()))?
        .len();
    // The earliest byte this read may look at.
    let start = len.saturating_sub(MAX_FILE_BYTES);
    let mut pos = len;
    // Bytes of the line being assembled, newest byte first.
    let mut pending: Vec<u8> = Vec::new();
    // Valid entries, newest first.
    let mut newest_first: Vec<serde_json::Value> = Vec::new();
    let mut malformed = 0usize;
    // Fixed chunk so one read never loads the whole file.
    const CHUNK: usize = 64 * 1024;
    let mut chunk = vec![0u8; CHUNK];

    while pos > start && (max_entries == 0 || newest_first.len() < max_entries) {
        let want = std::cmp::min(CHUNK as u64, pos - start) as usize;
        let read_at = pos - want as u64;
        file.seek(SeekFrom::Start(read_at))
            .map_err(|e| format!("AI cache: seek {}: {e}", path.display()))?;
        file.read_exact(&mut chunk[..want])
            .map_err(|e| format!("AI cache: read {}: {e}", path.display()))?;
        for i in (0..want).rev() {
            let byte = chunk[i];
            if byte == b'\n' {
                // `pending` is now one complete line (reversed).
                if !pending.is_empty() {
                    pending.reverse();
                    match parse_line(&pending) {
                        ParsedLine::Entry(entry) => newest_first.push(entry),
                        ParsedLine::Malformed => malformed += 1,
                        ParsedLine::Empty => {}
                    }
                    pending.clear();
                }
            } else {
                pending.push(byte);
            }
        }
        pos = read_at;
    }

    // A leftover line is complete only when the whole file was read: at a cap
    // boundary its head may be outside the window.
    if pos == 0 && !pending.is_empty() {
        pending.reverse();
        match parse_line(&pending) {
            ParsedLine::Entry(entry) => newest_first.push(entry),
            ParsedLine::Malformed => malformed += 1,
            ParsedLine::Empty => {}
        }
    }

    // Keep the newest entries, then restore file order (oldest first).
    if max_entries > 0 {
        newest_first.truncate(max_entries);
    }
    newest_first.reverse();
    Ok((newest_first, malformed))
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
    // Open through the safe helper first: it never follows a symlink, and the
    // current size comes from the opened handle, not a second path lookup.
    let mut file = open_sidecar(path, OpenMode::Append)
        .map_err(|e| format!("{e} (is the bank folder read-only?)"))?;
    let current = file.metadata().map(|m| m.len()).unwrap_or(0);
    if current.saturating_add(line.len() as u64) > MAX_FILE_BYTES {
        return Ok(AiCacheAppendResult {
            written: false,
            bytes: 0,
            reason: Some("cache full".to_string()),
        });
    }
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

/// Keep the newest entry per full `cacheKey` (legacy lines without one fall
/// back to `(qid, promptHash)`), drop malformed lines, and rewrite through a
/// temp file + rename so a crash never leaves a half file.
///
/// Surviving lines keep their position in the file, and a duplicate is resolved
/// in favour of its newest occurrence, so a survivor's relative order is the
/// file's order.
fn compact_file(path: &Path) -> Result<AiCacheCompactResult, String> {
    let _guard = cache_lock();
    let (entries, malformed) = read_raw(path, 0)?;
    let total = entries.len();

    // Index of the newest occurrence of every key.
    let mut newest_index: HashMap<(String, String), usize> = HashMap::new();
    for (i, entry) in entries.iter().enumerate() {
        if let Some(key) = entry_key(entry) {
            newest_index.insert(key, i);
        }
    }
    // Keep only the newest occurrence of each key, in file order.
    // Rows with no recognized identity key (no cacheKey and no qid/promptHash)
    // are not loadable by any known version, so they are dropped like malformed
    // lines. Well-formed legacy rows (qid+promptHash, no cacheKey) ARE keyed.
    let mut kept_entries: Vec<serde_json::Value> = Vec::new();
    for (i, entry) in entries.into_iter().enumerate() {
        if let Some(key) = entry_key(&entry) {
            if newest_index.get(&key) == Some(&i) {
                kept_entries.push(entry);
            }
        }
    }
    let kept = kept_entries.len();
    // (total - kept) counts both unkeyed rows and older duplicate rows.
    let dropped = malformed + (total - kept);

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
    // rename replaces the final component itself: it never follows a symlink
    // at `path`, and `read_raw` above already refused one.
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

    /// A full-key entry: the loader keys memory by `cacheKey`, so every
    /// appendable line carries one.
    fn entry(qid: &str, hash: &str, text: &str) -> Value {
        entry_with_key(qid, hash, &format!("bank::{qid}::{hash}::model::ctx"), text)
    }

    fn entry_with_key(qid: &str, hash: &str, key: &str, text: &str) -> Value {
        json!({ "qid": qid, "promptHash": hash, "cacheKey": key, "text": text })
    }

    /// A pre-cacheKey line, as an older version of the app wrote it.
    fn legacy_entry(qid: &str, hash: &str, text: &str) -> Value {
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
    fn compact_keeps_distinct_cache_keys_for_the_same_question() {
        let root = temp_root("compact-full-key");
        let (_db, cache) = bank(&root);
        // Same question and prompt hash, different model/context variants.
        append_entry(
            &cache,
            &entry_with_key("q1", "h1", "bank::q1::h1::model-a::ctx-a", "variant a"),
        )
        .unwrap();
        append_entry(
            &cache,
            &entry_with_key("q1", "h1", "bank::q1::h1::model-b::ctx-b", "variant b"),
        )
        .unwrap();

        let c = compact_file(&cache).unwrap();
        assert_eq!(c.kept, 2);
        assert_eq!(c.dropped, 0);

        let read = read_entries(&cache).unwrap();
        let texts: Vec<_> = read.iter().map(|e| e["text"].clone()).collect();
        assert_eq!(texts, vec![json!("variant a"), json!("variant b")]);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn compact_falls_back_to_qid_and_hash_for_legacy_lines() {
        let root = temp_root("compact-legacy");
        let (_db, cache) = bank(&root);
        std::fs::write(
            &cache,
            format!(
                "{}\n{}\n",
                legacy_entry("q1", "h1", "old"),
                legacy_entry("q1", "h1", "new")
            ),
        )
        .unwrap();

        let c = compact_file(&cache).unwrap();
        assert_eq!(c.kept, 1);
        assert_eq!(c.dropped, 1);
        let read = read_entries(&cache).unwrap();
        assert_eq!(read, vec![legacy_entry("q1", "h1", "new")]);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn legacy_line_without_cache_key_is_rejected() {
        let root = temp_root("legacy-reject");
        let (_db, cache) = bank(&root);
        let err = append_entry(&cache, &legacy_entry("q1", "h1", "t")).unwrap_err();
        assert!(err.contains("cacheKey"), "{err}");
        assert!(!cache.exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn read_returns_the_newest_entries() {
        let root = temp_root("tail");
        let (_db, cache) = bank(&root);
        // One more entry than a read returns, so the cap has to choose.
        let count = MAX_READ_ENTRIES + 1;
        let mut content = String::new();
        for i in 0..count {
            let e = entry(&format!("q{i}"), "h", &format!("text {i}"));
            content.push_str(&e.to_string());
            content.push('\n');
        }
        std::fs::write(&cache, content).unwrap();

        let read = read_entries(&cache).unwrap();
        assert_eq!(read.len(), MAX_READ_ENTRIES);
        // The oldest line fell out of the window, the newest is present.
        assert_eq!(read.first().unwrap()["qid"], json!("q1"));
        assert_eq!(
            read.last().unwrap()["qid"],
            json!(format!("q{}", count - 1))
        );
        assert!(read.iter().all(|e| e["qid"] != json!("q0")));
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
            json!({ "qid": "q1", "promptHash": "h1", "text": "t" }),
            json!({ "qid": "q1", "promptHash": "h1", "cacheKey": "", "text": "t" }),
            json!({ "qid": "q1", "promptHash": "h1", "cacheKey": "k" }),
            json!({ "qid": "q1", "promptHash": "h1", "cacheKey": "k", "text": 7 }),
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
    fn compact_frees_a_full_file_for_the_next_append() {
        let root = temp_root("compact-full");
        let (_db, cache) = bank(&root);

        // A file at the cap: every append is refused until it is compacted.
        let f = File::create(&cache).unwrap();
        f.set_len(MAX_FILE_BYTES).unwrap();
        drop(f);
        let refused = append_entry(&cache, &entry("q1", "h1", "small")).unwrap();
        assert!(!refused.written);
        assert_eq!(refused.reason.as_deref(), Some("cache full"));

        // The sparse tail is not JSON, so compaction drops it and shrinks the
        // file below the cap.
        let compacted = compact_file(&cache).unwrap();
        assert_eq!(compacted.kept, 0);
        assert_eq!(compacted.dropped, 1);

        let written = append_entry(&cache, &entry("q1", "h1", "small")).unwrap();
        assert!(written.written);
        assert_eq!(read_entries(&cache).unwrap(), vec![entry("q1", "h1", "small")]);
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

    #[test]
    fn compact_preserves_legacy_rows_with_payload_intact() {
        let root = temp_root("compact-legacy-preserve");
        let (_db, cache) = bank(&root);

        // Hand-written JSONL: old-shape lines (no cacheKey) mixed with
        // current-format lines and one malformed line. Legacy rows must survive
        // compaction with their payload intact; only the malformed line is
        // dropped.
        let legacy_a = r#"{"qid":"q-legacy-1","promptHash":"hash-a","text":"legacy answer one","model":"model-a","createdAt":1000}"#;
        let legacy_b = r#"{"qid":"q-legacy-2","promptHash":"hash-b","text":"legacy answer two","model":"model-b","createdAt":2000,"references":["ref-1"]}"#;
        let current = r#"{"qid":"q-current-1","promptHash":"hash-c","cacheKey":"bank::q-current-1::hash-c::model-c::ctx","text":"current answer","model":"model-c","createdAt":3000}"#;
        let malformed = "{not json";
        let content = format!("{legacy_a}\n{malformed}\n{legacy_b}\n{current}\n");
        std::fs::write(&cache, content).unwrap();

        let c = compact_file(&cache).unwrap();
        assert_eq!(c.kept, 3, "all well-formed rows (2 legacy + 1 current) must be kept");
        assert_eq!(c.dropped, 1, "only the malformed line may be dropped");

        let read = read_entries(&cache).unwrap();
        assert_eq!(read.len(), 3);

        // Legacy rows: payload intact (text/model/createdAt/references preserved).
        let a: Vec<_> = read.iter().filter(|e| e["qid"] == json!("q-legacy-1")).collect();
        assert_eq!(a.len(), 1);
        assert_eq!(a[0]["promptHash"], json!("hash-a"));
        assert_eq!(a[0]["text"], json!("legacy answer one"));
        assert_eq!(a[0]["model"], json!("model-a"));
        assert_eq!(a[0]["createdAt"], json!(1000));
        assert!(a[0].get("cacheKey").is_none(), "legacy row must not gain a fabricated cacheKey");

        let b: Vec<_> = read.iter().filter(|e| e["qid"] == json!("q-legacy-2")).collect();
        assert_eq!(b.len(), 1);
        assert_eq!(b[0]["text"], json!("legacy answer two"));
        assert_eq!(b[0]["references"], json!(["ref-1"]));

        // Current-format row unchanged.
        let cur: Vec<_> = read.iter().filter(|e| e["qid"] == json!("q-current-1")).collect();
        assert_eq!(cur.len(), 1);
        assert_eq!(cur[0]["cacheKey"], json!("bank::q-current-1::hash-c::model-c::ctx"));
        assert_eq!(cur[0]["text"], json!("current answer"));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn compact_drops_unkeyed_object_but_keeps_keyed_legacy_neighbors() {
        let root = temp_root("compact-unkeyed-neighbor");
        let (_db, cache) = bank(&root);

        // An object with no cacheKey and no qid/promptHash has no identity and
        // is not loadable by any version -> dropped. Its well-formed legacy
        // neighbors must still survive.
        let legacy = r#"{"qid":"q1","promptHash":"h1","text":"keep me"}"#;
        let unkeyed = r#"{"text":"no identity","model":"m"}"#;
        let content = format!("{legacy}\n{unkeyed}\n");
        std::fs::write(&cache, content).unwrap();

        let c = compact_file(&cache).unwrap();
        assert_eq!(c.kept, 1);
        assert_eq!(c.dropped, 1);

        let read = read_entries(&cache).unwrap();
        assert_eq!(read.len(), 1);
        assert_eq!(read[0]["qid"], json!("q1"));
        assert_eq!(read[0]["text"], json!("keep me"));
        assert!(read[0].get("cacheKey").is_none());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn regular_sidecar_opens_and_round_trips() {
        let root = temp_root("open-regular");
        let (_db, cache) = bank(&root);

        // A missing cache reads as empty, not as an error.
        assert!(read_entries(&cache).unwrap().is_empty());

        // The helper opens a regular file for both modes (append creates it).
        let created = open_sidecar(&cache, OpenMode::Append).unwrap();
        assert!(created.metadata().unwrap().is_file());
        drop(created);

        append_entry(&cache, &entry("q1", "h1", "t")).unwrap();
        let file = open_sidecar(&cache, OpenMode::Read).unwrap();
        assert!(file.metadata().unwrap().is_file());
        assert_eq!(read_entries(&cache).unwrap(), vec![entry("q1", "h1", "t")]);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn symlink_sidecar_is_rejected_at_open() {
        let root = temp_root("open-symlink");
        let (_db, cache) = bank(&root);
        let target = root.join("elsewhere.jsonl");
        std::fs::write(&target, b"").unwrap();
        std::os::unix::fs::symlink(&target, &cache).unwrap();

        for mode in [OpenMode::Read, OpenMode::Append] {
            let err = open_sidecar(&cache, mode).unwrap_err();
            assert!(err.contains("symlink"), "{mode:?}: {err}");
        }
        // The command paths refuse too and never write through the link.
        let err = append_entry(&cache, &entry("q1", "h1", "t")).unwrap_err();
        assert!(err.contains("symlink"), "{err}");
        let err = read_entries(&cache).unwrap_err();
        assert!(err.contains("symlink"), "{err}");
        assert_eq!(std::fs::metadata(&target).unwrap().len(), 0);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn directory_at_sidecar_path_is_rejected() {
        let root = temp_root("open-dir");
        let (_db, cache) = bank(&root);
        std::fs::create_dir(&cache).unwrap();

        for mode in [OpenMode::Read, OpenMode::Append] {
            let err = open_sidecar(&cache, mode).unwrap_err();
            assert!(err.contains("not a regular file"), "{mode:?}: {err}");
        }
        let err = append_entry(&cache, &entry("q1", "h1", "t")).unwrap_err();
        assert!(err.contains("not a regular file"), "{err}");
        let _ = std::fs::remove_dir_all(&root);
    }
}
