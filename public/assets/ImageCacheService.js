// ----------------------------------------------------------------
// ImageCacheService.js — Image caching
// ----------------------------------------------------------------
// In-memory LRU cache for preloaded images with size and age limits.
// Evicts oldest entries when cache exceeds 1000 items or 2 hours.
// Provides preload, get, and cleanup operations for efficient image
// loading across quiz and article views.
//
// Exports: ImageCacheService, imageCacheService singleton
// Imports: index.js (logger)
// Used by: imageInterceptor.js
// ----------------------------------------------------------------

import { logger as t } from "./logger.js";

import "./vendor.js";

const DEFAULT_MAX_CACHE_SIZE = 1e3;
const DEFAULT_MAX_CACHE_BYTES = 256 * 1024 * 1024; // 256 MB
const DEFAULT_MAX_CACHE_AGE = 72e5; // 2 hours
const CLEANUP_INTERVAL_MS = 3e5; // 5 minutes

const normalizeSize = (size) => (Number.isFinite(size) && size > 0 ? size : 0);

const safeRevoke = (blobUrl) => {
    if (typeof blobUrl !== "string" || !blobUrl.startsWith("blob:")) return;
    try {
        URL.revokeObjectURL(blobUrl);
    } catch (c) {}
};

class ImageCacheService {
    constructor() {
        this.cache = new Map();
        this.preloadQueue = new Set();
        this.maxCacheSize = DEFAULT_MAX_CACHE_SIZE;
        this.maxCacheBytes = DEFAULT_MAX_CACHE_BYTES;
        this.maxCacheAge = DEFAULT_MAX_CACHE_AGE;
        this.totalBytes = 0;
        this.disposed = false;
        this._cleanupTimer = setInterval(() => this.cleanup(), CLEANUP_INTERVAL_MS);
    }

    static getInstance() {
        if (!ImageCacheService.instance || ImageCacheService.instance.disposed) {
            ImageCacheService.instance = new ImageCacheService();
        }
        return ImageCacheService.instance;
    }

    getCachedImage(e) {
        if (this.disposed) return null;
        const a = this.cache.get(e);
        if (!a) return null;
        const c = Date.now() - a.timestamp;
        return c > this.maxCacheAge ? (t.debug("[ImageCache] Cache entry expired", {
            path: e,
            age: c
        }), this.removeFromCache(e), null) : (t.debug("[ImageCache] Cache hit", {
            path: e
        }), a.blobUrl);
    }

    cacheImage(e, a, c) {
        if (this.disposed) return;
        const size = normalizeSize(c);
        const existing = this.cache.get(e);
        if (existing) {
            // Replacing an existing key: revoke the old blob URL exactly once and
            // adjust byte accounting before inserting the new entry.
            if (existing.blobUrl !== a) safeRevoke(existing.blobUrl);
            this.totalBytes -= normalizeSize(existing.size);
            this.cache.delete(e);
        }
        this._evictUntilFits(size, existing ? 0 : 1);
        this.cache.set(e, {
            blobUrl: a,
            timestamp: Date.now(),
            size
        });
        this.totalBytes += size;
        t.debug("[ImageCache] Image cached", {
            path: e,
            cacheSize: this.cache.size,
            totalBytes: this.totalBytes
        });
    }

    _evictUntilFits(incomingSize, additionalEntries) {
        // Entry-count cap is the secondary bound (always enforced). Byte budget
        // applies when sizes are known (non-zero); unknown-size entries count as 0
        // bytes so the byte budget only constrains entries with real metadata.
        while (this.cache.size > 0 && (this.cache.size + additionalEntries > this.maxCacheSize)) {
            this.evictOldest();
        }
        while (this.cache.size > 0 && this.totalBytes + incomingSize > this.maxCacheBytes) {
            this.evictOldest();
        }
    }

    async preloadImage(e, a) {
        if (this.disposed) return;
        if (!this.cache.has(e) && !this.preloadQueue.has(e)) {
            this.preloadQueue.add(e);
            try {
                const t = await a(e);
                t && !this.disposed && this.cacheImage(e, t);
            } catch (c) {
                t.error("[ImageCache] Preload failed", {
                    path: e,
                    error: c
                });
            } finally {
                this.preloadQueue.delete(e);
            }
        }
    }

    async preloadImages(e, a) {
        const t = e.map(e => this.preloadImage(e, a));
        await Promise.all(t);
    }

    removeFromCache(e) {
        const a = this.cache.get(e);
        if (a) {
            safeRevoke(a.blobUrl);
            this.totalBytes -= normalizeSize(a.size);
            if (this.totalBytes < 0) this.totalBytes = 0;
            this.cache.delete(e);
            t.debug("[ImageCache] Image removed", {
                path: e
            });
        }
    }

    clearCache() {
        t.info("[ImageCache] Clearing cache", {
            size: this.cache.size
        });
        this.cache.forEach((e) => {
            safeRevoke(e.blobUrl);
        });
        this.cache.clear();
        this.preloadQueue.clear();
        this.totalBytes = 0;
    }

    cleanup() {
        if (this.disposed) return;
        const e = Date.now();
        const a = [];
        this.cache.forEach((t, c) => {
            e - t.timestamp > this.maxCacheAge && a.push(c);
        });
        a.forEach(e => this.removeFromCache(e));
        a.length > 0 && t.debug("[ImageCache] Cleanup removed expired entries", {
            removed: a.length
        });
    }

    evictOldest() {
        let e = null;
        let a = Date.now();
        this.cache.forEach((t, c) => {
            t.timestamp < a && (a = t.timestamp, e = c);
        });
        if (e !== null) {
            t.debug("[ImageCache] Evicting oldest entry", {
                path: e
            });
            this.removeFromCache(e);
        } else if (this.cache.size > 0) {
            // Fallback for equal timestamps: evict first insertion-order entry.
            const firstKey = this.cache.keys().next().value;
            if (firstKey !== undefined) {
                t.debug("[ImageCache] Evicting oldest entry", {
                    path: firstKey
                });
                this.removeFromCache(firstKey);
            }
        }
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        if (this._cleanupTimer) {
            clearInterval(this._cleanupTimer);
            this._cleanupTimer = null;
        }
        this.clearCache();
        this.preloadQueue.clear();
        this.totalBytes = 0;
        if (ImageCacheService.instance === this) {
            ImageCacheService.instance = null;
        }
    }

    getStats() {
        return {
            size: this.cache.size,
            maxSize: this.maxCacheSize,
            maxCacheBytes: this.maxCacheBytes,
            totalBytes: this.totalBytes,
            queueSize: this.preloadQueue.size,
            paths: Array.from(this.cache.keys())
        };
    }
}

ImageCacheService.instance = null;

const imageCacheService = ImageCacheService.getInstance();

export { ImageCacheService, imageCacheService };
