// ----------------------------------------------------------------
// cache-service.js — Generic TTL cache with versioned entries
// ----------------------------------------------------------------
// Provides CacheService class with configurable TTL, version-based
// invalidation, and max-size eviction. Includes a singleton instance
// and utility functions for array shuffling and grouping.
//
// Exports: CacheService, cacheService (singleton), cacheManager,
//          shuffleArray, groupByThenFlatten
// Imports: logger from logger.js; safeLocalStorage from helpers.js
// Used by: bundle, various cache consumers
// ----------------------------------------------------------------

import { logger } from "./logger.js";
import { safeLocalStorage } from "./helpers.js";

const DEFAULT_CONFIG = {
    defaultTTL: 3e5,
    version: "1.0.0",
    maxCacheSize: 50,
    keyPrefix: "mingming_cache_"
};

class CacheService {
    constructor(config) {
        this.config = { ...DEFAULT_CONFIG, ...config };
    }
    generateKey(e, t) {
        const r = t ? `_${t}` : "";
        return `${this.config.keyPrefix}${e}${r}`;
    }
    // One enumerator for every raw cache key. Uses the Storage interface
    // (length/key) so it works with localStorage, sessionStorage and fakes.
    rawKeys() {
        const keys = [];
        try {
            const prefix = this.config.keyPrefix;
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key && key.startsWith(prefix)) keys.push(key);
            }
        } catch (e) {
            logger.warn("Failed to enumerate cache keys", {
                error: e
            });
        }
        return keys;
    }
    // One getItem + one parse per entry; null when the entry is missing
    // or not valid JSON.
    readEntry(key) {
        try {
            const raw = safeLocalStorage.getItem(key);
            if (null === raw) return null;
            return {
                raw,
                entry: JSON.parse(raw)
            };
        } catch {
            return null;
        }
    }
    isValidCacheItem(e) {
        const t = Date.now() - e.timestamp < e.ttl, r = e.version === this.config.version;
        return t && r;
    }
    set(e, t, r, s) {
        try {
            const a = s || this.config.defaultTTL, n = this.generateKey(e, r), o = {
                data: t,
                timestamp: Date.now(),
                ttl: a,
                version: this.config.version,
                userId: r
            };
            return safeLocalStorage.setItem(n, JSON.stringify(o)), this.evictIfNeeded(), !0;
        } catch (a) {
            return logger.warn("Failed to set cache item", {
                error: a,
                key: e
            }), !1;
        }
    }
    get(e, t) {
        try {
            const r = this.generateKey(e, t), s = this.readEntry(r);
            if (!s) return null;
            return this.isValidCacheItem(s.entry) ? s.entry.data : (safeLocalStorage.removeItem(r), null); // best-effort cache
        } catch (r) {
            return logger.warn("Failed to get cache item", {
                error: r,
                key: e
            }), null;
        }
    }
    has(e, t) {
        return null !== this.get(e, t);
    }
    remove(e, t) {
        try {
            const r = this.generateKey(e, t);
            return safeLocalStorage.removeItem(r);
        } catch (r) {
            return logger.warn("Failed to remove cache item", {
                error: r,
                key: e
            }), !1;
        }
    }
    clearUserCache(e) {
        try {
            this.rawKeys().filter(t => t.endsWith(`_${e}`)).forEach(e => safeLocalStorage.removeItem(e)); // best-effort cache
        } catch (t) {
            logger.warn("Failed to clear user cache", {
                error: t,
                userId: e
            });
        }
    }
    clearAll() {
        try {
            this.rawKeys().forEach(e => safeLocalStorage.removeItem(e)); // best-effort cache
        } catch (e) {
            logger.warn("Failed to clear all cache", {
                error: e
            });
        }
    }
    getStats() {
        try {
            const e = this.rawKeys();
            let t = 0, r = 0, s = 0;
            for (const a of e) {
                const n = this.readEntry(a);
                if (!n) {
                    r++;
                    continue;
                }
                s += n.raw.length, this.isValidCacheItem(n.entry) ? t++ : r++;
            }
            return {
                totalEntries: e.length,
                validEntries: t,
                expiredEntries: r,
                totalSize: s
            };
        } catch (e) {
            return logger.warn("Failed to get cache stats", {
                error: e
            }), {
                totalEntries: 0,
                validEntries: 0,
                expiredEntries: 0,
                totalSize: 0
            };
        }
    }
    // Only pays the scan when the cache is over its cap: one parse per
    // entry, expired/corrupt entries removed, then the oldest trimmed.
    evictIfNeeded() {
        try {
            const e = this.rawKeys();
            if (e.length <= this.config.maxCacheSize) return;
            const t = [];
            for (const r of e) {
                const s = this.readEntry(r);
                if (!s || !this.isValidCacheItem(s.entry)) {
                    safeLocalStorage.removeItem(r); // best-effort cache
                    continue;
                }
                t.push({
                    key: r,
                    timestamp: s.entry.timestamp
                });
            }
            t.length > this.config.maxCacheSize && (t.sort((e, t) => e.timestamp - t.timestamp), 
            t.slice(0, t.length - this.config.maxCacheSize).forEach(({key: e}) => safeLocalStorage.removeItem(e))); // best-effort cache
        } catch (e) {
            logger.warn("Failed to cleanup old cache entries", {
                error: e
            });
        }
    }
    updateConfig(e) {
        this.config = {
            ...this.config,
            ...e
        };
    }
    invalidatePattern(e) {
        try {
            this.rawKeys().filter(t => t.includes(e)).forEach(e => safeLocalStorage.removeItem(e)); // best-effort cache
        } catch (t) {
            logger.warn("Failed to invalidate cache pattern", {
                error: t,
                pattern: e
            });
        }
    }
}

const cacheService = new CacheService, cacheManager = Object.freeze(Object.defineProperty({
    __proto__: null,
    CacheService: CacheService,
    cacheService: cacheService,
    default: cacheService
}, Symbol.toStringTag, {
    value: "Module"
}));

function shuffleArray(e) {
    const t = [ ...e ];
    for (let r = t.length - 1; r > 0; r--) {
        const e = Math.floor(Math.random() * (r + 1));
        [t[r], t[e]] = [ t[e], t[r] ];
    }
    return t;
}

function groupByThenFlatten(e, t) {
    const r = new Map, s = [];
    for (const a of e) {
        const e = t(a);
        if (e && 0 !== e) {
            if (!r.has(e)) {
                const t = [];
                r.set(e, t), s.push(t);
            }
            r.get(e).push(a);
        } else s.push([ a ]);
    }
    for (let a = s.length - 1; a > 0; a--) {
        const e = Math.floor(Math.random() * (a + 1));
        [s[a], s[e]] = [ s[e], s[a] ];
    }
    return s.flat();
}

export { CacheService, cacheService, cacheManager, shuffleArray, groupByThenFlatten };
