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
var e = Object.defineProperty, t = (t, r, s) => ((t, r, s) => r in t ? e(t, r, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: s
}) : t[r] = s)(t, "symbol" != typeof r ? r + "" : r, s);

import { logger as Xe } from "./logger.js";
import { safeLocalStorage as at } from "./helpers.js";

class CacheService {
    constructor() {
        t(this, "config", {
            defaultTTL: 3e5,
            version: "1.0.0",
            maxCacheSize: 50,
            keyPrefix: "mingming_cache_"
        }), t(this, "TTL_CONFIG", {
            user_profile: 9e5,
            user_rank: 18e4,
            subscription_info: 18e5,
            reading_streak: 864e5,
            user_analytics: 18e5,
            session_history: 9e5,
            user_preferences: 36e5
        });
    }
    generateKey(e, t) {
        const r = t ? `_${t}` : "";
        return `${this.config.keyPrefix}${e}${r}`;
    }
    isValidCacheItem(e) {
        const t = Date.now() - e.timestamp < e.ttl, r = e.version === this.config.version;
        return t && r;
    }
    set(e, t, r, s) {
        try {
            const a = s || this.TTL_CONFIG[e] || this.config.defaultTTL, n = this.generateKey(e, r), o = {
                data: t,
                timestamp: Date.now(),
                ttl: a,
                version: this.config.version,
                userId: r
            };
            return at.setItem(n, JSON.stringify(o)), this.cleanupOldEntries(), !0;
        } catch (a) {
            return Xe.warn("Failed to set cache item", {
                error: a,
                key: e
            }), !1;
        }
    }
    get(e, t) {
        try {
            const r = this.generateKey(e, t), s = at.getItem(r);
            if (!s) return null;
            const a = JSON.parse(s);
            return this.isValidCacheItem(a) ? a.data : (at.removeItem(r), null);
        } catch (r) {
            return Xe.warn("Failed to get cache item", {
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
            return at.removeItem(r), !0;
        } catch (r) {
            return Xe.warn("Failed to remove cache item", {
                error: r,
                key: e
            }), !1;
        }
    }
    clearUserCache(e) {
        try {
            Object.keys(localStorage).filter(t => t.startsWith(this.config.keyPrefix) && t.endsWith(`_${e}`)).forEach(e => at.removeItem(e));
        } catch (t) {
            Xe.warn("Failed to clear user cache", {
                error: t,
                userId: e
            });
        }
    }
    clearAll() {
        try {
            Object.keys(localStorage).filter(e => e.startsWith(this.config.keyPrefix)).forEach(e => at.removeItem(e));
        } catch (e) {
            Xe.warn("Failed to clear all cache", {
                error: e
            });
        }
    }
    getStats() {
        try {
            const e = Object.keys(localStorage).filter(e => e.startsWith(this.config.keyPrefix));
            let t = 0, r = 0, s = 0;
            return e.forEach(e => {
                try {
                    const a = at.getItem(e);
                    if (a) {
                        s += a.length;
                        const e = JSON.parse(a);
                        this.isValidCacheItem(e) ? t++ : r++;
                    }
                } catch {
                    r++;
                }
            }), {
                totalEntries: e.length,
                validEntries: t,
                expiredEntries: r,
                totalSize: s
            };
        } catch (e) {
            return Xe.warn("Failed to get cache stats", {
                error: e
            }), {
                totalEntries: 0,
                validEntries: 0,
                expiredEntries: 0,
                totalSize: 0
            };
        }
    }
    cleanupOldEntries() {
        try {
            Object.keys(localStorage).filter(e => e.startsWith(this.config.keyPrefix)).forEach(e => {
                try {
                    const t = at.getItem(e);
                    if (t) {
                        const r = JSON.parse(t);
                        this.isValidCacheItem(r) || at.removeItem(e);
                    }
                } catch {
                    at.removeItem(e);
                }
            });
            const e = Object.keys(localStorage).filter(e => e.startsWith(this.config.keyPrefix));
            if (e.length > this.config.maxCacheSize) {
                const t = [];
                e.forEach(e => {
                    try {
                        const r = at.getItem(e);
                        if (r) {
                            const s = JSON.parse(r);
                            t.push({
                                key: e,
                                timestamp: s.timestamp
                            });
                        }
                    } catch {
                        t.push({
                            key: e,
                            timestamp: 0
                        });
                    }
                }), t.sort((e, t) => e.timestamp - t.timestamp), t.slice(0, t.length - this.config.maxCacheSize).forEach(({key: e}) => at.removeItem(e));
            }
        } catch (e) {
            Xe.warn("Failed to cleanup old cache entries", {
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
            Object.keys(localStorage).filter(t => t.startsWith(this.config.keyPrefix) && t.includes(e)).forEach(e => at.removeItem(e));
        } catch (t) {
            Xe.warn("Failed to invalidate cache pattern", {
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
