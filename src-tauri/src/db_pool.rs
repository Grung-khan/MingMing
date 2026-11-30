// src-tauri/src/db_pool.rs
// Content-DB connection pool (rusqlite, WAL, mmap, LRU)

use lru::LruCache;
use rusqlite::{Connection, OpenFlags};
use std::collections::HashMap;
use std::num::NonZeroUsize;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

pub struct DbPool {
    conns: Mutex<LruCache<String, Arc<Mutex<Connection>>>>,
    /// db_id -> absolute file path, recorded by db_register. Covers
    /// layouts where the file name differs from the resource folder name
    /// (e.g. local-databases/visualdx-core/VisualDX.db -> local:VisualDX).
    paths: Mutex<HashMap<String, PathBuf>>,
}

impl DbPool {
    pub fn new(max_size: usize) -> Self {
        let cap = NonZeroUsize::new(max_size.max(1)).unwrap();
        Self {
            conns: Mutex::new(LruCache::new(cap)),
            paths: Mutex::new(HashMap::new()),
        }
    }

    /// Remember the file backing a db_id (idempotent).
    pub fn register_path(&self, db_id: &str, path: &Path) {
        if let Ok(mut paths) = self.paths.lock() {
            paths.insert(db_id.to_string(), path.to_path_buf());
        }
    }

    /// Known file for a db_id, if it was registered.
    pub fn known_path(&self, db_id: &str) -> Option<PathBuf> {
        self.paths.lock().ok().and_then(|p| p.get(db_id).cloned())
    }

    pub fn get_or_open(&self, db_id: &str, path: &Path) -> Result<Arc<Mutex<Connection>>, String> {
        {
            let mut cache = self.conns.lock().map_err(|_| "pool lock poisoned")?;
            if let Some(conn) = cache.get(db_id) {
                return Ok(Arc::clone(conn));
            }
        }
        // Refuse to create an empty DB for a missing content file — a typo'd
        // db_id would otherwise silently produce "no such table" errors.
        if !path.is_file() {
            return Err(format!("content db not found: {}", path.display()));
        }
        let conn = Self::open_connection(path)?;
        // The pre-Rust app created its query indexes every time it opened a
        // content database (ensureIndexes in the old settings-config.js).
        // The Rust port lost that step, so imported banks ran every
        // subId/sysId filter as a full table scan. Restored here: the
        // definitions are idempotent and never fatal.
        crate::db_commands::ensure_indexes(&conn);
        let arc = Arc::new(Mutex::new(conn));
        let mut cache = self.conns.lock().map_err(|_| "pool lock poisoned")?;
        if cache.len() >= cache.cap().get() {
            cache.pop_lru();
        }
        cache.put(db_id.to_string(), Arc::clone(&arc));
        Ok(arc)
    }

    pub fn close(&self, db_id: &str) {
        if let Ok(mut cache) = self.conns.lock() {
            cache.pop(db_id);
        }
        if let Ok(mut paths) = self.paths.lock() {
            paths.remove(db_id);
        }
    }

    pub fn list(&self) -> Vec<String> {
        self.conns
            .lock()
            .map(|c| c.iter().map(|(k, _)| k.clone()).collect())
            .unwrap_or_default()
    }

    fn open_connection(path: &Path) -> Result<Connection, String> {
        let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE | OpenFlags::SQLITE_OPEN_NO_MUTEX)
            .map_err(|e| format!("open {}: {}", path.display(), e))?;

        conn.busy_timeout(Duration::from_millis(5000))
            .map_err(|e| e.to_string())?;

        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA mmap_size = 268435456;
             PRAGMA page_size = 4096;
             PRAGMA temp_store = MEMORY;",
        )
        .map_err(|e| format!("pragma: {e}"))?;

        Ok(conn)
    }
}