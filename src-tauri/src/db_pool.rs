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

/// Capacity of the AI read-only cache. One active library per AI session is
/// the normal case; two keeps the previous library warm while the next opens.
const AI_POOL_SIZE: usize = 2;

pub struct DbPool {
    conns: Mutex<LruCache<String, Arc<Mutex<Connection>>>>,
    /// Strictly read-only handles for the AI library commands, keyed by
    /// db_id. A separate, small cache on purpose: an AI open or eviction can
    /// never evict a writable connection or forget a path registration.
    ai_conns: Mutex<LruCache<String, Arc<Mutex<Connection>>>>,
    /// db_id -> absolute file path, recorded by db_register. Covers
    /// layouts where the file name differs from the resource folder name
    /// (e.g. local-databases/clinical-workflow-core/clinical-workflow.db -> local:clinical-workflow).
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
            ai_conns: Mutex::new(LruCache::new(
                NonZeroUsize::new(AI_POOL_SIZE).unwrap(),
            )),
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

    /// Open (or reuse) the strictly read-only handle of a registered database.
    ///
    /// This is the only handle the AI library commands may use. The file is
    /// opened `READ_ONLY | NO_MUTEX` - never `READ_WRITE`, never `CREATE` - and
    /// `query_only` makes the connection itself reject writes, so it stays
    /// read-only even when the database file (and its pooled writable handle)
    /// would allow them. The path comes from the pool registry: a db_id that
    /// was never registered is an error, never a heuristic file lookup.
    pub fn get_or_open_readonly(&self, db_id: &str) -> Result<Arc<Mutex<Connection>>, String> {
        if let Some(conn) = self.lookup_ai(db_id) {
            return Ok(conn);
        }
        let path = self.known_path(db_id).ok_or_else(|| {
            // Debug aid: the id the caller used is often the JS config id while
            // the pool holds the id derived from the database stem. Ids only,
            // never paths.
            let mut registered: Vec<String> =
                lock_or_recover(&self.paths).keys().cloned().collect();
            registered.sort();
            registered.truncate(10);
            let listed = if registered.is_empty() {
                "none".to_string()
            } else {
                registered.join(", ")
            };
            format!("content db not registered: {db_id} (registered: {listed})")
        })?;
        let open_lock = {
            let mut opening = lock_or_recover(&self.opening);
            opening
                .entry(format!("ai-ro:{db_id}"))
                .or_insert_with(|| Arc::new(Mutex::new(())))
                .clone()
        };
        let result = {
            let _open_guard = open_lock
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            // Another thread may have opened it while we waited for the lock.
            match self.lookup_ai(db_id) {
                Some(conn) => Ok(conn),
                None => self.open_readonly_and_insert(db_id, &path),
            }
        };
        self.release_open_lock(&format!("ai-ro:{db_id}"), &open_lock);
        result
    }

    fn lookup_ai(&self, db_id: &str) -> Option<Arc<Mutex<Connection>>> {
        lock_or_recover(&self.ai_conns).get(db_id).cloned()
    }

    /// Open a separate read-only connection into the AI cache.
    fn open_readonly_and_insert(
        &self,
        db_id: &str,
        path: &Path,
    ) -> Result<Arc<Mutex<Connection>>, String> {
        if !path.is_file() {
            return Err(format!("content db not found: {}", path.display()));
        }
        // READ_ONLY | NO_MUTEX only: no writable fallback and no CREATE, so a
        // missing file errors instead of springing into existence, and a
        // read-only mount still works.
        let conn = Connection::open_with_flags(
            path,
            OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )
        .map_err(|e| format!("open readonly {}: {}", path.display(), e))?;
        conn.busy_timeout(Duration::from_millis(5000))
            .map_err(|e| format!("busy_timeout {}: {}", path.display(), e))?;
        // Belt and braces: the READ_ONLY flag already refuses writes on the
        // file; query_only also refuses writes that would only touch the
        // connection (temp tables, mutating pragmas). Never a writing pragma.
        conn.execute_batch("PRAGMA query_only = ON;")
            .map_err(|e| format!("query_only {}: {}", path.display(), e))?;
        let arc = Arc::new(Mutex::new(conn));
        // Only the AI cache is touched: the writable pool and its path
        // registrations are out of reach of this eviction.
        lock_or_recover(&self.ai_conns).push(db_id.to_string(), Arc::clone(&arc));
        Ok(arc)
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
        lock_or_recover(&self.ai_conns).pop(db_id);
        // Same lock order as open (conns -> ai_conns -> paths): a close cannot
        // race a fresh open into leaving a stale path behind.
        lock_or_recover(&self.paths).remove(db_id);
    }

    /// Drop only the AI read-only handle of a database. The writable handle
    /// and the path registration stay: used when the AI handle's lock was
    /// poisoned and a fresh connection has to be opened.
    pub fn close_readonly(&self, db_id: &str) {
        lock_or_recover(&self.ai_conns).pop(db_id);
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

    /// The AI handle is a second, read-only connection: reads work, writes
    /// are rejected by `query_only`, the writable handle is untouched, and
    /// the handle never shows up as a database in list().
    #[test]
    fn readonly_handle_is_separate_and_rejects_writes() {
        let path = temp_db("readonly-ai");
        let pool = DbPool::new(4);
        pool.register_path("local:ai", &path);
        let writable = pool.get_or_open("local:ai", &path).unwrap();
        let readonly = pool.get_or_open_readonly("local:ai").unwrap();
        assert!(!Arc::ptr_eq(&writable, &readonly));

        {
            let guard = readonly.lock().unwrap();
            let n: i64 = guard
                .query_row("SELECT COUNT(*) FROM t", [], |r| r.get(0))
                .unwrap();
            assert_eq!(n, 0);
            assert!(
                guard.execute("INSERT INTO t (x) VALUES (1)", []).is_err(),
                "query_only must reject an INSERT on the AI handle"
            );
        }

        // The writable handle still writes: the AI handle changed nothing.
        writable
            .lock()
            .unwrap()
            .execute("INSERT INTO t (x) VALUES (1)", [])
            .unwrap();
        assert_eq!(pool.list(), vec!["local:ai".to_string()]);

        // close() drops both handles.
        pool.close("local:ai");
        assert!(pool.list().is_empty());
        let _ = std::fs::remove_dir_all(path.parent().unwrap());
    }

    /// No registration, no AI handle - the read-only path is never guessed
    /// from a db_id.
    #[test]
    fn readonly_requires_registration() {
        let pool = DbPool::new(2);
        let err = pool.get_or_open_readonly("local:never-registered").unwrap_err();
        assert!(err.contains("not registered"), "{err}");
    }

    /// AI opens have their own cache: filling and evicting it must leave every
    /// writable handle and every path registration untouched.
    #[test]
    fn ai_cache_eviction_never_touches_the_writable_pool() {
        let a = temp_db("ai-sep-a");
        let b = temp_db("ai-sep-b");
        let c = temp_db("ai-sep-c");
        let entries = [("local:a", &a), ("local:b", &b), ("local:c", &c)];
        let pool = DbPool::new(2);
        for (id, path) in entries {
            pool.register_path(id, path);
        }
        // Writable pool at capacity.
        let wa = pool.get_or_open("local:a", &a).unwrap();
        let wb = pool.get_or_open("local:b", &b).unwrap();

        // Three AI opens against an AI cache of 2: one AI handle is evicted.
        let _ra = pool.get_or_open_readonly("local:a").unwrap();
        let _rb = pool.get_or_open_readonly("local:b").unwrap();
        let _rc = pool.get_or_open_readonly("local:c").unwrap();

        assert_eq!(pool.ai_conns.lock().unwrap().len(), 2, "AI cache is capped");
        assert_eq!(pool.conns.lock().unwrap().len(), 2, "writable cache untouched");
        for (id, path) in [("local:a", &a), ("local:b", &b)] {
            assert_eq!(pool.known_path(id), Some((*path).clone()), "{id} path kept");
            assert!(pool.list().iter().any(|k| k == id), "{id} still listed");
        }
        assert!(pool.known_path("local:c").is_some(), "AI eviction never drops a path");
        // The pooled writable Arcs are the same ones as before the AI opens.
        assert!(Arc::ptr_eq(&pool.get_or_open("local:a", &a).unwrap(), &wa));
        assert!(Arc::ptr_eq(&pool.get_or_open("local:b", &b).unwrap(), &wb));

        // close() clears both caches; close_readonly() clears only the AI one.
        pool.close_readonly("local:a");
        assert!(pool.list().iter().any(|k| k == "local:a"));
        assert!(!pool.ai_conns.lock().unwrap().contains("local:a"));
        pool.close("local:a");
        assert!(!pool.list().iter().any(|k| k == "local:a"));

        let _ = std::fs::remove_dir_all(a.parent().unwrap());
        let _ = std::fs::remove_dir_all(b.parent().unwrap());
        let _ = std::fs::remove_dir_all(c.parent().unwrap());
    }

    /// A registered-but-missing file must error, and READ_ONLY must not
    /// create it.
    #[test]
    fn readonly_does_not_create_a_missing_file() {
        let dir = std::env::temp_dir().join(format!("mm-pool-ro-missing-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let missing = dir.join("nope.db");
        let pool = DbPool::new(2);
        pool.register_path("local:ro-missing", &missing);
        let err = pool.get_or_open_readonly("local:ro-missing").unwrap_err();
        assert!(err.contains("content db not found"), "{err}");
        assert!(!missing.exists(), "a read-only open must never create the file");
        let _ = std::fs::remove_dir_all(&dir);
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
