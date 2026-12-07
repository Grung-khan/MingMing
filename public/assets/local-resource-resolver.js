// ----------------------------------------------------------------
// local-resource-resolver.js — Fetch interceptor for local: and /local-databases/ URLs
// ----------------------------------------------------------------
// F5: Extracted from fix_myqbanks.js patchFetch(). Owns the global window.fetch
// wrapper that rewrites mingming-local://, local:, and /local-databases/ URLs
// with runtime-specific file reads (Tauri/Electron/Android/PWA).
//
// Exports: installLocalFetchResolver
// Imports: runtime-bridge.js (getRuntime)
// Used by: index.js (side-effect import — auto-installs on load)
// ----------------------------------------------------------------

import { getRuntime } from './runtime-bridge.js';

import { base64ToBytes } from './helpers.js';

const getRt = getRuntime;

// ── Intent gating ──────────────────────────────────────────────
const OPEN_INTENT = new Set();
let lastUserClickAt = 0;
document.addEventListener("click", function() {
    lastUserClickAt = Date.now();
}, true);

function markOpenIntent(resourceId) {
    const id = String(resourceId || "").trim();
    if (!id) return;
    OPEN_INTENT.add(id);
    OPEN_INTENT.add(id.toLowerCase());
}

function hasOpenIntent(resourceId) {
    const id = String(resourceId || "").trim();
    if (!id) return false;
    return OPEN_INTENT.has(id) || OPEN_INTENT.has(id.toLowerCase());
}

// ── Helpers ────────────────────────────────────────────────────

function getBaseUrl() {
    if (window.location.protocol === "file:") return ".";
    const path = window.location.pathname;
    if (path.includes("/public/")) return "/public";
    return "";
}

function resolveResourceDir(resourceId) {
    const id = String(resourceId || "");
    if (!id) return id;
    const map = window.DB_FILE_MAP;
    if (map) {
        const info = map[id];
        if (info && info.dir) return info.dir;
    }
    return id;
}

function localCandidates(resourceId, requestedFile) {
    const dir = resolveResourceDir(resourceId);
    const currentRt = getRt();
    const isElectronRuntime = currentRt && currentRt.name === 'electron';
    const isTauri = !!window.__TAURI__;
    let base;
    if (isElectronRuntime || isTauri) {
        base = `mingming-local://${encodeURIComponent(dir)}`;
    } else {
        base = `${getBaseUrl()}/local-databases/${dir}`;
    }
    const files = [];
    if (!requestedFile) {
        const info = window.DB_FILE_MAP && window.DB_FILE_MAP[resourceId];
        if (info && info.localFile) {
            files.push(`${base}/${info.localFile}`);
        }
        files.push(`${base}/${resourceId}.db`);
        files.push(`${base}/${resourceId}.sqlite`);
        return files;
    }
    files.push(`${base}/${requestedFile}`);
    if (requestedFile.match(/\.(jpe?g|png|gif|webp|svg|mp[34])$/i)) {
        const fullFilename = requestedFile.split("/").pop();
        const cleanFilename = fullFilename.replace(/^(highresdefault_|thumbnail_|small_|medium_)/i, "");
        const MEDIA_VARIANTS = [ "media-E", "media-e", "media", "Media", "Images", "images", "Image", "image" ];
        for (const v of MEDIA_VARIANTS) {
            files.push(`${base}/${v}/${fullFilename}`);
            if (cleanFilename !== fullFilename) {
                files.push(`${base}/${v}/${cleanFilename}`);
            }
        }
        if (cleanFilename !== fullFilename) {
            files.push(`${base}/${cleanFilename}`);
        }
    }
    return [ ...new Set(files) ];
}

function candidateToUserDataRelative(candidateUrl) {
    if (typeof candidateUrl !== "string") return "";
    const localMarker = "/local-databases/";
    const lower = candidateUrl.toLowerCase();
    const markerIndex = lower.indexOf(localMarker);
    if (markerIndex >= 0) {
        return candidateUrl.slice(markerIndex + localMarker.length).replace(/^\/+/, "");
    }
    const scheme = "mingming-local://";
    if (lower.startsWith(scheme)) {
        const raw = candidateUrl.slice(scheme.length);
        try {
            return decodeURIComponent(raw).replace(/^\/+/, "");
        } catch (_) {
            return raw.replace(/^\/+/, "");
        }
    }
    return "";
}

async function tryElectronLocalCandidate(candidateUrl) {
    const currentRt = getRt();
    if (!(currentRt && typeof currentRt.readLocalDbFile === "function")) return null;
    const rel = candidateToUserDataRelative(candidateUrl);
    if (!rel) return null;
    try {
        const result = await currentRt.readLocalDbFile(rel);
        if (result instanceof ArrayBuffer) {
            // ROADMAP §P2c item 5: raw bytes over the IPC, no base64.
            if (!result.byteLength) return null;
            return new Response(new Uint8Array(result), {
                status: 200
            });
        }
        const buf = result && result.buffer ? result.buffer : null;
        if (!buf) return null;
        const bytes = base64ToUint8Array(buf);
        if (!bytes || !bytes.length) return null;
        return new Response(bytes, {
            status: 200
        });
    } catch (_) {
        return null;
    }
}

function base64ToUint8Array(base64) {
    try {
        return base64ToBytes(base64);
    } catch (_) {
        return null;
    }
}

function guessMimeFromPath(rel) {
    const low = String(rel || "").toLowerCase();
    if (low.endsWith(".json")) return "application/json";
    if (low.endsWith(".png")) return "image/png";
    if (low.endsWith(".jpg") || low.endsWith(".jpeg")) return "image/jpeg";
    if (low.endsWith(".gif")) return "image/gif";
    if (low.endsWith(".webp")) return "image/webp";
    if (low.endsWith(".svg")) return "image/svg+xml";
    if (low.endsWith(".mp4")) return "video/mp4";
    if (low.endsWith(".db") || low.endsWith(".sqlite") || low.endsWith(".sqlite3") || low.endsWith(".bin")) return "application/octet-stream";
    return "application/octet-stream";
}

async function tryAndroidLocalCandidate(candidateUrl) {
    const rel = candidateToUserDataRelative(candidateUrl);
    if (!rel) return null;
    const cap = window.Capacitor;
    const plugin = cap && cap.Plugins && (cap.Plugins.MingMingZipImporter || cap.Plugins.DatabaseZipImporter || cap.Plugins.ZipImporter);
    if (!plugin || typeof plugin.readLocalDbFile !== "function") {
        window.__MINGMING_LAST_LOCAL_ERROR__ = "ANDROID_PLUGIN_READ_MISSING";
        return null;
    }
    try {
        const result = await plugin.readLocalDbFile({
            path: rel
        });
        const bytes = result && result.base64 ? base64ToUint8Array(result.base64) : null;
        if (!bytes) {
            window.__MINGMING_LAST_LOCAL_ERROR__ = `ANDROID_LOCAL_READ_EMPTY:${rel}`;
            return null;
        }
        return new Response(bytes, {
            status: 200,
            headers: {
                "Content-Type": guessMimeFromPath(rel)
            }
        });
    } catch (e) {
        window.__MINGMING_LAST_LOCAL_ERROR__ = `ANDROID_LOCAL_READ_FAILED:${rel}:${e && e.message ? e.message : "unknown"}`;
        return null;
    }
}

async function tryTauriAndroidLocalCandidate(candidateUrl) {
    const rel = candidateToUserDataRelative(candidateUrl);
    if (!rel) return null;
    try {
        const bridge = window.MingMingFileSystem;
        if (!bridge || typeof bridge.readFile !== 'function') return null;
        const raw = bridge.readFile(rel);
        const parsed = JSON.parse(raw);
        if (parsed && parsed.data) {
            const bytes = base64ToUint8Array(parsed.data);
            if (!bytes) return null;
            return new Response(bytes, {
                status: 200,
                headers: { "Content-Type": guessMimeFromPath(rel) }
            });
        }
    } catch (_) {}
    return null;
}

// ── Core: fetch interceptor ────────────────────────────────────

export function installLocalFetchResolver() {
    if (window.__originalFetchForMyQbanks) return;
    const originalFetch = window.fetch;
    window.__originalFetchForMyQbanks = originalFetch;
    // wry's .localhost HTTP mapping for custom protocols exists only on Windows (WebView2)
    // and Android. On Linux/macOS (WebKitGTK/WKWebView) the scheme is registered natively, so
    // the rewrite must NOT be applied there — it would resolve to a dead network host.
    const tauriNeedsSchemeHttpWorkaround = (() => {
        const v = window.__APP_VERSION__ || "";
        if (v.includes("-win") || v.includes("-android")) return true;
        if (v.includes("-linux") || v.includes("-mac") || v.includes("-ios")) return false;
        return /Windows|Android/i.test(navigator.userAgent);
    })();
    // WebView2 cannot fetch a custom scheme, so a mingming-local:// URL has
    // to go through the http://mingming-local.localhost/ mapping. On the
    // runtimes where the scheme is served natively the rewrite is a no-op.
    const toFetchable = (url) =>
        window.__TAURI__ && tauriNeedsSchemeHttpWorkaround && url.startsWith("mingming-local://")
            ? url.replace(/^mingming-local:\/\//, "http://mingming-local.localhost/")
            : url;

    window.fetch = async function(...args) {
        const input = args[0];
        const url = typeof input === "string" ? input : input && input.url ? input.url : "";
        const urlLower = url.toLowerCase();
        if (window.__TAURI__ && tauriNeedsSchemeHttpWorkaround && url.startsWith("mingming-local://")) {
            args[0] = url.replace(/^mingming-local:\/\//, "http://mingming-local.localhost/");
            return originalFetch(...args);
        }
        // Handle custom local: protocol
        if (url.startsWith("local:")) {
            try {
                const loader = window.__MM_CATALOG__ && window.__MM_CATALOG__.loadCatalogResources;
                if (typeof loader === "function") await loader();
            } catch (_) {}
            const localPath = url.slice("local:".length);
            const slash = localPath.indexOf("/");
            const resourceId = slash >= 0 ? localPath.slice(0, slash) : localPath;
            const filePath = slash >= 0 ? localPath.slice(slash + 1) : null;
            const looksLikeDatabaseRead = !filePath || /\.(db|sqlite|sqlite3|bin)$/i.test(filePath);
            if (looksLikeDatabaseRead && !hasOpenIntent(resourceId)) {
                if (Date.now() - lastUserClickAt < 1500) {
                    markOpenIntent(resourceId);
                } else {
                    return new Response(null, {
                        status: 404,
                        statusText: "Local database read gated until qbank open intent"
                    });
                }
            }
            const candidates = localCandidates(resourceId, filePath);
            for (const candidate of candidates) {
                try {
                    let response;
                    const currentRt = getRt();
                    if (currentRt && currentRt.name === 'tauri') {
                        if (navigator.userAgent.includes('Android')) {
                            response = await tryTauriAndroidLocalCandidate(candidate);
                            if (!response) response = await originalFetch(toFetchable(candidate), ...args.slice(1));
                        } else {
                            response = await originalFetch(toFetchable(candidate), ...args.slice(1));
                        }
                    } else if (currentRt && currentRt.name === 'electron') {
                        response = await tryElectronLocalCandidate(candidate);
                        if (!response) response = await originalFetch(toFetchable(candidate), ...args.slice(1));
                    } else {
                        response = await tryAndroidLocalCandidate(candidate);
                        if (!response) response = await originalFetch(toFetchable(candidate), ...args.slice(1));
                    }
                    if (response.ok) return response;
                } catch (_) {}
            }
            return new Response(null, {
                status: 404,
                statusText: "Local resource not found (android files/local-databases fallback failed)"
            });
        }
        // Handle standard /local-databases/ URLs (case-insensitive check)
        if (urlLower.includes("/local-databases/")) {
            const parts = url.split(/\/local-databases\//i);
            const subPath = parts[parts.length - 1] || "";
            const slash = subPath.indexOf("/");
            const resourceId = slash >= 0 ? subPath.slice(0, slash) : subPath;
            const filePath = slash >= 0 ? subPath.slice(slash + 1) : null;
            if (filePath && /\.(db|sqlite|sqlite3|bin)$/i.test(filePath) && !hasOpenIntent(resourceId)) {
                if (Date.now() - lastUserClickAt < 1500) {
                    markOpenIntent(resourceId);
                }
            }
            // In Tauri, local-databases/ files are NOT in the web bundle.
            // Use the registered custom protocol (via HTTP-mapped URL) — no IPC needed.
            const isTauri = !!window.__TAURI__;
            let response = null;
            try {
                response = await originalFetch(...args);
                if (response.ok) {
                    // Verify it's not an HTML error page disguised as 200
                    const ct = response.headers.get("content-type") || "";
                    if (!ct.includes("text/html")) return response;
                }
            } catch (_) {
                response = null;
            }
            // If 404, try fallback candidates (DB/media)
            if (!subPath) return response || new Response(null, {
                status: 404,
                statusText: "Local resource not found"
            });
            const shouldTryFallback = !!filePath && (filePath.match(/\.(db|sqlite|sqlite3|bin)$/i) && (hasOpenIntent(resourceId) || isTauri) || filePath.match(/\.(jpe?g|png|gif|webp|svg|mp[34])$/i) || /\.json$/i.test(filePath));
            if (shouldTryFallback) {
                const candidates = localCandidates(resourceId, filePath);
                for (const candidate of candidates) {
                    try {
                        let retryResp;
                        const currentRt = getRt();
                        if (currentRt && currentRt.name === 'tauri') {
                            if (navigator.userAgent.includes('Android')) {
                                retryResp = await tryTauriAndroidLocalCandidate(candidate);
                                if (!retryResp) retryResp = await originalFetch(toFetchable(candidate), ...args.slice(1));
                            } else {
                                retryResp = await originalFetch(toFetchable(candidate), ...args.slice(1));
                            }
                        } else if (currentRt && currentRt.name === 'electron') {
                            retryResp = await tryElectronLocalCandidate(candidate);
                            if (!retryResp) retryResp = await originalFetch(toFetchable(candidate), ...args.slice(1));
                        } else {
                            retryResp = await tryAndroidLocalCandidate(candidate);
                            if (!retryResp) retryResp = await originalFetch(toFetchable(candidate), ...args.slice(1));
                        }
                        if (retryResp.ok) return retryResp;
                    } catch (e) {}
                }
            }
            return response || new Response(null, {
                status: 404,
                statusText: "Local resource not found (android files/local-databases fallback failed)"
            });
        }
        return originalFetch(...args);
    };
}

// Auto-install when module loads (matches classic pre-bundle timing)
installLocalFetchResolver();
