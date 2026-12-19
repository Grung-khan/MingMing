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

var e = Object.defineProperty, a = (a, t, c) => ((a, t, c) => t in a ? e(a, t, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: c
}) : a[t] = c)(a, "symbol" != typeof t ? t + "" : t, c);

import { logger as t } from "./logger.js";

import "./vendor.js";

const c = class e {
    constructor() {
        a(this, "cache", new Map), a(this, "preloadQueue", new Set), a(this, "maxCacheSize", 1e3), 
        a(this, "maxCacheAge", 72e5), setInterval(() => this.cleanup(), 3e5);
    }
    static getInstance() {
        return this.instance || (this.instance = new e), this.instance;
    }
    getCachedImage(e) {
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
        this.cache.size >= this.maxCacheSize && this.evictOldest(), this.cache.set(e, {
            blobUrl: a,
            timestamp: Date.now(),
            size: c
        }), t.debug("[ImageCache] Image cached", {
            path: e,
            cacheSize: this.cache.size
        });
    }
    async preloadImage(e, a) {
        if (!this.cache.has(e) && !this.preloadQueue.has(e)) {
            this.preloadQueue.add(e);
            try {
                const t = await a(e);
                t && this.cacheImage(e, t);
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
            try {
                URL.revokeObjectURL(a.blobUrl);
            } catch (c) {}
            this.cache.delete(e), t.debug("[ImageCache] Image removed", {
                path: e
            });
        }
    }
    clearCache() {
        t.info("[ImageCache] Clearing cache", {
            size: this.cache.size
        }), this.cache.forEach((e, a) => {
            try {
                URL.revokeObjectURL(e.blobUrl);
            } catch (t) {}
        }), this.cache.clear(), this.preloadQueue.clear();
    }
    cleanup() {
        const e = Date.now(), a = [];
        this.cache.forEach((t, c) => {
            e - t.timestamp > this.maxCacheAge && a.push(c);
        }), a.forEach(e => this.removeFromCache(e)), a.length > 0 && t.debug("[ImageCache] Cleanup removed expired entries", {
            removed: a.length
        });
    }
    evictOldest() {
        let e = null, a = Date.now();
        this.cache.forEach((t, c) => {
            t.timestamp < a && (a = t.timestamp, e = c);
        }), e && (t.debug("[ImageCache] Evicting oldest entry", {
            path: e
        }), this.removeFromCache(e));
    }
    getStats() {
        return {
            size: this.cache.size,
            maxSize: this.maxCacheSize,
            queueSize: this.preloadQueue.size,
            paths: Array.from(this.cache.keys())
        };
    }
};

a(c, "instance");

let ImageCacheService = c;

const imageCacheService = ImageCacheService.getInstance();

export { ImageCacheService, imageCacheService };