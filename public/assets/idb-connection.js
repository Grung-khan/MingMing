// ----------------------------------------------------------------
// idb-connection.js -- one IndexedDB connection per database
// ----------------------------------------------------------------
// indexedDB.open(name, version) is expensive: every call walks the
// origin's database list and can block on an upgrade. The app opens
// the same two databases from many places (the PWA DB worker, the
// local storage service), so the connection is memoized per
// `name@version` and shared until it is closed or a newer version
// asks for a `versionchange`.
//
// Exports: openIdb, closeIdb, resetIdbConnections
// Imports: none
// ----------------------------------------------------------------

const connections = new Map(); // "name@version" -> { promise, db }

function idbKey(name, version) {
    return `${name}@${version}`;
}

/**
 * Open (or reuse) one IndexedDB connection.
 * @param {string} name
 * @param {number} version
 * @param {(db: IDBDatabase, event: IDBVersionChangeEvent) => void} [onUpgrade]
 *        Runs inside `onupgradeneeded`; create stores/indexes here.
 * @returns {Promise<IDBDatabase>}
 */
function openIdb(name, version, onUpgrade) {
    const key = idbKey(name, version);
    const cached = connections.get(key);
    if (cached) return cached.promise;

    const entry = { db: null, promise: null };
    entry.promise = new Promise((resolve, reject) => {
        let request;
        try {
            request = indexedDB.open(name, version);
        } catch (error) {
            reject(error);
            return;
        }
        request.onupgradeneeded = (event) => {
            if (!onUpgrade) return;
            try {
                onUpgrade(request.result, event);
            } catch (error) {
                // An exception here aborts the upgrade transaction; the
                // request's onerror reports it.
                console.error("[idb] upgrade callback failed", error);
            }
        };
        request.onsuccess = () => {
            const db = request.result;
            entry.db = db;
            const drop = () => {
                if (connections.get(key) === entry) connections.delete(key);
            };
            // Another tab (or a future version of this one) wants to
            // upgrade: release our handle so it is not blocked.
            db.onversionchange = () => {
                try { db.close(); } catch (_) {}
                drop();
            };
            db.onclose = drop;
            resolve(db);
        };
        request.onerror = () => reject(request.error);
        request.onblocked = () => {
            console.warn(`[idb] open blocked: ${key}`);
        };
    });
    connections.set(key, entry);
    entry.promise.catch(() => {
        if (connections.get(key) === entry) connections.delete(key);
    });
    return entry.promise;
}

/** Close one memoized connection (if any) and forget it. */
function closeIdb(name, version) {
    const key = idbKey(name, version);
    const entry = connections.get(key);
    if (!entry) return;
    connections.delete(key);
    entry.promise.then((db) => {
        try { db.close(); } catch (_) {}
    }).catch(() => {});
}

/** Forget every connection without closing them (tests / teardown). */
function resetIdbConnections() {
    connections.clear();
}

export { openIdb, closeIdb, resetIdbConnections };
