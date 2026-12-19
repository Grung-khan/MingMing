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
    /// One open lock per db_id. Two commands for the same database must not
    /// open it twice (two SQLite handles, two writers), while different
    /// databases still open in parallel - a single global lock would
    /// serialize every first open. Entries are removed when nobody holds or
    /// waits on them, so the map stays as small as the set of opens in
    /// flight.
    opening: Mutex<HashMap<String, Arc<Mutex<()>>>>,
}

impl DbPool {
    pub fn new(max_size: usize) -> Self {
        let cap = NonZeroUsize::new(max_size.max(1)).unwrap();
        Self {
            conns: Mutex::new(LruCache::new(cap)),
            paths: Mutex::new(HashMap::new()),
            opening: Mutex::new(HashMap::new()),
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
        if let Some(conn) = self.lookup(db_id)? {
            return Ok(conn);
        }
        let open_lock = {
            let mut opening = self.opening.lock().map_err(|_| "pool lock poisoned")?;
            opening
                .entry(db_id.to_string())
                .or_insert_with(|| Arc::new(Mutex::new(())))
                .clone()
        };
        let result = {
            let _open_guard = open_lock
                .lock()
                .map_err(|_| "pool open lock poisoned")?;
            // Another thread may have opened it while we waited for the lock.
            match self.lookup(db_id)? {
                Some(conn) => Ok(conn),
                None => self.open_and_insert(db_id, path),
            }
        };
        self.release_open_lock(db_id, &open_lock);
        result
    }

    fn lookup(&self, db_id: &str) -> Result<Option<Arc<Mutex<Connection>>>, String> {
        let mut cache = self.conns.lock().map_err(|_| "pool lock poisoned")?;
        Ok(cache.get(db_id).cloned())
    }

    fn open_and_insert(
        &self,
        db_id: &str,
        path: &Path,
    ) -> Result<Arc<Mutex<Connection>>, String> {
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
        if let Some((evicted_id, _conn)) = cache.push(db_id.to_string(), Arc::clone(&arc)) {
            // The LRU connection is gone: forget its file too, or known_path
            // would keep handing out a path for a database that is no longer
            // pooled.
            if let Ok(mut paths) = self.paths.lock() {
                paths.remove(&evicted_id);
            }
        }
        Ok(arc)
    }

    /// Drop the per-id open lock once no one holds or waits on it. Called
    /// while still holding the lock: the map holds one reference and this
    /// call another, so anything above two is a waiter that must keep the
    /// entry alive.
    fn release_open_lock(&self, db_id: &str, lock: &Arc<Mutex<()>>) {
        if let Ok(mut opening) = self.opening.lock() {
            if Arc::strong_count(lock) <= 2 {
                opening.remove(db_id);
            }
        }
    }

    pub fn close(&self, db_id: &str) {
        if let Ok(mut cache) = self.conns.lock() {
            cache.pop(db_id);
            // Same lock order as open (conns -> paths): a close cannot race a
            // fresh open into leaving a stale path behind.
            if let Ok(mut paths) = self.paths.lock() {
                paths.remove(db_id);
            }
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

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Barrier;

    fn temp_db(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("mm-pool-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("content.db");
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch("CREATE TABLE t (x INTEGER);").unwrap();
        path
    }

    /// Eight commands for one database must all get the same connection, not
    /// eight independently opened ones.
    #[test]
    fn concurrent_opens_share_one_connection() {
        let path = temp_db("concurrent");
        let pool = Arc::new(DbPool::new(4));
        let barrier = Arc::new(Barrier::new(8));
        let mut handles = Vec::new();
        for _ in 0..8 {
            let pool = Arc::clone(&pool);
            let barrier = Arc::clone(&barrier);
            let path = path.clone();
            handles.push(std::thread::spawn(move || {
                barrier.wait();
                pool.get_or_open("local:shared", &path).unwrap()
            }));
        }
        let conns: Vec<_> = handles.into_iter().map(|h| h.join().unwrap()).collect();
        for conn in &conns[1..] {
            assert!(Arc::ptr_eq(&conns[0], conn));
        }
        // The per-id lock is cleaned up once the opens are done.
        assert!(pool.opening.lock().unwrap().is_empty());
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    /// Evicting a connection must evict its path with it: a known_path for a
    /// database that is no longer pooled would reopen it behind the pool's
    /// back.
    #[test]
    fn eviction_forgets_the_evicted_path() {
        let a = temp_db("evict-a");
        let b = temp_db("evict-b");
        let pool = DbPool::new(1);
        pool.register_path("local:a", &a);
        pool.get_or_open("local:a", &a).unwrap();
        assert_eq!(pool.known_path("local:a"), Some(a.clone()));

        pool.register_path("local:b", &b);
        pool.get_or_open("local:b", &b).unwrap();

        assert_eq!(pool.known_path("local:a"), None);
        assert_eq!(pool.known_path("local:b"), Some(b.clone()));
        assert_eq!(pool.list(), vec!["local:b".to_string()]);
        let _ = std::fs::remove_dir_all(a.parent().unwrap());
        let _ = std::fs::remove_dir_all(b.parent().unwrap());
    }

    #[test]
    fn missing_file_still_errors() {
        let pool = DbPool::new(2);
        let missing = std::env::temp_dir().join("mm-pool-missing").join("nope.db");
        let err = pool.get_or_open("local:missing", &missing).unwrap_err();
        assert!(err.contains("content db not found"), "{err}");
        assert!(pool.list().is_empty());
        assert!(pool.opening.lock().unwrap().is_empty());
    }
}
