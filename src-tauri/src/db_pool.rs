// src-tauri/src/db_pool.rs
// Content-DB connection pool (rusqlite, WAL, mmap, LRU)

use lru::LruCache;
use rusqlite::{Connection, OpenFlags};
use std::collections::HashMap;
use std::num::NonZeroUsize;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Duration;

/// Take a lock, ignoring poisoning: a panic elsewhere must not lock the pool
/// out for the rest of the process. Only used for the plain maps - a poisoned
/// *connection* is reopened instead (see `with_conn`), because the SQLite
/// handle may have been mid-statement when the panic happened.
fn lock_or_recover<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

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
        lock_or_recover(&self.paths).insert(db_id.to_string(), path.to_path_buf());
    }

    /// Known file for a db_id, if it was registered.
    pub fn known_path(&self, db_id: &str) -> Option<PathBuf> {
        lock_or_recover(&self.paths).get(db_id).cloned()
    }

    pub fn get_or_open(&self, db_id: &str, path: &Path) -> Result<Arc<Mutex<Connection>>, String> {
        if let Some(conn) = self.lookup(db_id) {
            return Ok(conn);
        }
        let open_lock = {
            let mut opening = lock_or_recover(&self.opening);
            opening
                .entry(db_id.to_string())
                .or_insert_with(|| Arc::new(Mutex::new(())))
                .clone()
        };
        let result = {
            let _open_guard = open_lock
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            // Another thread may have opened it while we waited for the lock.
            match self.lookup(db_id) {
                Some(conn) => Ok(conn),
                None => self.open_and_insert(db_id, path),
            }
        };
        self.release_open_lock(db_id, &open_lock);
        result
    }

    /// Run `f` against the pooled connection of a database.
    ///
    /// A poisoned connection lock means a holder panicked mid-statement, and
    /// the SQLite handle may be half inside a transaction. The guard is
    /// dropped, the connection is closed and a fresh one is opened (and
    /// indexed) before `f` runs - permanent lockout is not an option for a
    /// content database that is only ever read.
    pub fn with_conn<T>(
        &self,
        db_id: &str,
        path: &Path,
        f: impl FnOnce(&Connection) -> Result<T, String>,
    ) -> Result<T, String> {
        let conn = self.get_or_open(db_id, path)?;
        let out = match conn.lock() {
            Ok(guard) => f(&guard),
            Err(poisoned) => {
                // Dropping the error drops the guard it holds.
                drop(poisoned);
                self.close(db_id);
                let fresh = self.get_or_open(db_id, path)?;
                let guard = fresh
                    .lock()
                    .map_err(|_| "db lock poisoned after reopen".to_string())?;
                f(&guard)
            }
        };
        out
    }

    fn lookup(&self, db_id: &str) -> Option<Arc<Mutex<Connection>>> {
        lock_or_recover(&self.conns).get(db_id).cloned()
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
        let (conn, writable) = Self::open_connection(path)?;
        // The pre-Rust app created its query indexes every time it opened a
        // content database (ensureIndexes in the old settings-config.js).
        // The Rust port lost that step, so imported banks ran every
        // subId/sysId filter as a full table scan. Restored here: the
        // definitions are idempotent and never fatal. A read-only handle
        // cannot create them - the database arrives indexed or not at all.
        if writable {
            crate::db_commands::ensure_indexes(&conn);
        }
        let arc = Arc::new(Mutex::new(conn));
        let mut cache = lock_or_recover(&self.conns);
        if let Some((evicted_id, _conn)) = cache.push(db_id.to_string(), Arc::clone(&arc)) {
            // The LRU connection is gone: forget its file too, or known_path
            // would keep handing out a path for a database that is no longer
            // pooled.
            lock_or_recover(&self.paths).remove(&evicted_id);
        }
        Ok(arc)
    }

    /// Drop the per-id open lock once no one holds or waits on it. Called
    /// while still holding the lock: the map holds one reference and this
    /// call another, so anything above two is a waiter that must keep the
    /// entry alive.
    fn release_open_lock(&self, db_id: &str, lock: &Arc<Mutex<()>>) {
        let mut opening = lock_or_recover(&self.opening);
        if Arc::strong_count(lock) <= 2 {
            opening.remove(db_id);
        }
    }

    pub fn close(&self, db_id: &str) {
        let mut cache = lock_or_recover(&self.conns);
        cache.pop(db_id);
        // Same lock order as open (conns -> paths): a close cannot race a
        // fresh open into leaving a stale path behind.
        lock_or_recover(&self.paths).remove(db_id);
    }

    pub fn list(&self) -> Vec<String> {
        lock_or_recover(&self.conns)
            .iter()
            .map(|(k, _)| k.clone())
            .collect()
    }

    /// Open a content database, preferring a writable handle.
    ///
    /// A content database is shipped read-only data, so a handle that cannot
    /// write is still fully usable: READ_WRITE is tried first (the pool also
    /// creates the query indexes through it), READ_ONLY is the fallback for a
    /// read-only file or mount. Returns the connection and whether it may
    /// write.
    ///
    /// No CREATE flag: a missing file must error, not spring into existence
    /// as an empty database.
    fn open_connection(path: &Path) -> Result<(Connection, bool), String> {
        let open = |mode: OpenFlags| {
            Connection::open_with_flags(path, mode | OpenFlags::SQLITE_OPEN_NO_MUTEX)
        };
        let (conn, writable) = match open(OpenFlags::SQLITE_OPEN_READ_WRITE) {
            Ok(conn) => (conn, true),
            Err(rw_err) => match open(OpenFlags::SQLITE_OPEN_READ_ONLY) {
                Ok(conn) => (conn, false),
                Err(ro_err) => {
                    return Err(format!(
                        "open {}: read-write failed ({}); read-only failed ({})",
                        path.display(),
                        rw_err,
                        ro_err
                    ))
                }
            },
        };

        // Mandatory on every handle: a locked database must wait for the
        // other writer, not fail the query.
        conn.busy_timeout(Duration::from_millis(5000))
            .map_err(|e| format!("busy_timeout {}: {}", path.display(), e))?;

        if writable {
            // Writer tuning only. A read-only handle rejects journal_mode
            // (and has no business changing any of these), and a database
            // that refuses one pragma is still usable - best effort.
            let _ = conn.execute_batch(
                "PRAGMA journal_mode = WAL;
                 PRAGMA synchronous = NORMAL;
                 PRAGMA mmap_size = 268435456;
                 PRAGMA page_size = 4096;
                 PRAGMA temp_store = MEMORY;",
            );
        }

        Ok((conn, writable))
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

    /// A read-only content database must still open and read, and must not
    /// be forced into WAL (which a read-only handle cannot do anyway, but the
    /// old open tried and failed the whole open).
    #[cfg(unix)]
    #[test]
    fn read_only_file_opens_and_reads_without_wal() {
        use std::os::unix::fs::PermissionsExt;
        let path = temp_db("readonly");
        let dir = path.parent().unwrap().to_path_buf();
        let ro = dir.join("readonly.db");
        std::fs::copy(&path, &ro).unwrap();
        std::fs::set_permissions(&ro, std::fs::Permissions::from_mode(0o444)).unwrap();
        // root ignores the permission bits; the scenario cannot be staged.
        if std::fs::OpenOptions::new().write(true).open(&ro).is_ok() {
            let _ = std::fs::remove_dir_all(&dir);
            return;
        }

        let pool = DbPool::new(2);
        let conn = pool.get_or_open("local:ro", &ro).unwrap();
        {
            let guard = conn.lock().unwrap();
            let n: i64 = guard
                .query_row("SELECT COUNT(*) FROM t", [], |r| r.get(0))
                .unwrap();
            assert_eq!(n, 0);
        }
        assert!(!dir.join("readonly.db-wal").exists());
        assert!(!dir.join("readonly.db-shm").exists());
        let _ = std::fs::remove_dir_all(&dir);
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

    /// A holder panicked mid-use: the connection lock is poisoned. The pool
    /// must drop that handle, reopen the database and keep serving.
    #[test]
    fn poisoned_connection_is_reopened() {
        let path = temp_db("poison");
        let pool = Arc::new(DbPool::new(2));
        let conn = pool.get_or_open("local:poison", &path).unwrap();
        {
            let poisoner = Arc::clone(&conn);
            let _ = std::thread::spawn(move || {
                let _guard = poisoner.lock().unwrap();
                panic!("poison the connection lock");
            })
            .join();
        }
        assert!(conn.lock().is_err(), "the lock must be poisoned");

        let n: i64 = pool
            .with_conn("local:poison", &path, |c| {
                c.query_row("SELECT COUNT(*) FROM t", [], |r| r.get(0))
                    .map_err(|e| e.to_string())
            })
            .unwrap();
        assert_eq!(n, 0);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    /// The pool's own maps are plain data: a panic while one was held is
    /// recovered through into_inner, not reopened. (The connection case is
    /// the one that needs a fresh handle - see above.)
    #[test]
    fn poisoned_map_lock_does_not_lock_the_pool_out() {
        let path = temp_db("poison-map");
        let pool = DbPool::new(2);
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let _guard = pool.paths.lock().unwrap();
            panic!("poison the paths map");
        }));
        assert!(result.is_err());

        pool.register_path("local:x", &path);
        assert_eq!(pool.known_path("local:x"), Some(path.clone()));
        pool.get_or_open("local:x", &path).unwrap();
        assert_eq!(pool.list(), vec!["local:x".to_string()]);
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }
}
