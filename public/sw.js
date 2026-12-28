// Dev/Vite source SW -- there is NO cache storage and no precache here, so
// nothing can go stale: it only serves /local-databases/ imports from
// IndexedDB (network fallback otherwise). The shipped PWA sw.js is a
// different artifact: scripts/build-pwa.cjs overwrites this file in dist/
// with a Workbox generateSW precache whose per-file revisions are content
// hashes (and excludes version.json, so update checks stay fresh). Do not
// add cache names here expecting them to ship -- versioning lives in the
// generated precache manifest, not in a static string in this source.
self.skipWaiting();

self.addEventListener('activate', () => {
    self.clients.claim();
});

// Intercept /local-databases/ requests and serve from IndexedDB
self.addEventListener("fetch", event => {
    const url = new URL(event.request.url);
    if (!url.pathname.includes("/local-databases/")) return;
    event.respondWith(serveFromIndexedDB(event.request, url));
});

async function serveFromIndexedDB(request, url) {
    try {
        const pathMatch = url.pathname.match(/\/local-databases\/(.+)/);
        if (!pathMatch) return fetch(request);
        const idbKey = decodeURIComponent(pathMatch[1]);
        const db = await openDB();
        const blob = await getBlob(db, idbKey);
        db.close();
        if (blob) {
            const ext = idbKey.split(".").pop().toLowerCase();
            const mime = {
                png: "image/png",
                jpg: "image/jpeg",
                jpeg: "image/jpeg",
                gif: "image/gif",
                svg: "image/svg+xml",
                webp: "image/webp",
                ico: "image/x-icon",
                db: "application/octet-stream",
                sqlite: "application/octet-stream",
                sqlite3: "application/octet-stream",
                bin: "application/octet-stream"
            }[ext] || "application/octet-stream";
            return new Response(blob, {
                status: 200,
                headers: {
                    "Content-Type": mime,
                    "Content-Length": blob.size
                }
            });
        }
        // Not found in IndexedDB — fall back to the network (dev server serves
        // real files from the OS data dir). Keep a 204 for missing images only
        // if the network also fails, so the network isn't swallowed by the 204
        // used to silence missing question-image 404s.
        try {
            const network = await fetch(request);
            if (network && network.ok) return network;
            const isMedia = /\.(png|jpg|jpeg|gif|svg|webp|ico)$/i.test(idbKey);
            return isMedia ? new Response(null, {
                status: 204
            }) : network;
        } catch (e) {
            const isMedia = /\.(png|jpg|jpeg|gif|svg|webp|ico)$/i.test(idbKey);
            return isMedia ? new Response(null, {
                status: 204
            }) : new Response(null, {
                status: 500
            });
        }
    } catch (e) {
        return new Response(null, {
            status: 500
        });
    }
}

function openDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open("MingMingPWADB", 1);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains("databaseFiles")) {
                db.createObjectStore("databaseFiles");
            }
        };
    });
}

function getBlob(db, key) {
    return new Promise((resolve, reject) => {
        const tx = db.transaction("databaseFiles", "readonly");
        const req = tx.objectStore("databaseFiles").get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}