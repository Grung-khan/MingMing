// ----------------------------------------------------------------
// resource-event-emitter.js — Event emitter for resource events
// ----------------------------------------------------------------
// Singleton event emitter built on EventTarget for broadcasting
// resource-related events (database loaded, content updated, etc.)
// across decoupled components without direct imports.
//
// Exports: ResourceEventEmitter (class), resourceEventEmitter (singleton)
// Imports: logger.js (logger)
// Used by: index.js, unified-resource-manager.js
// ----------------------------------------------------------------

var e = Object.defineProperty, t = (t, r, s) => ((t, r, s) => r in t ? e(t, r, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: s
}) : t[r] = s)(t, "symbol" != typeof r ? r + "" : r, s);

import { logger as Xe } from "./logger.js";

const ResourceEventEmitter = class e extends EventTarget {
    constructor() {
        super(), t(this, "listeners", new Map), Xe.info("ResourceEventEmitter initialized");
    }
    static getInstance() {
        return e.instance || (e.instance = new e), e.instance;
    }
    emit(e) {
        Xe.debug("Event emitted", {
            type: e.type,
            resourceId: e.resourceId
        });
        const t = this.listeners.get(e.type);
        t && t.forEach(t => {
            try {
                t(e);
            } catch (r) {
                Xe.error("Event listener error", {
                    error: r,
                    eventType: e.type
                });
            }
        }), this.dispatchEvent(new CustomEvent(e.type, {
            detail: e
        }));
    }
    on(e, t) {
        this.listeners.has(e) || this.listeners.set(e, new Set);
        const r = this.listeners.get(e);
        return r ? (r.add(t), Xe.debug("Event listener added", {
            type: e
        }), () => this.off(e, t)) : () => {};
    }
    off(e, t) {
        const r = this.listeners.get(e);
        r && (r.delete(t), Xe.debug("Event listener removed", {
            type: e
        }));
    }
    removeAllListeners(e) {
        e ? (this.listeners.delete(e), Xe.debug("All listeners removed", {
            type: e
        })) : (this.listeners.clear(), Xe.debug("All listeners removed"));
    }
    getListenerCount(e) {
        return this.listeners.get(e)?.size || 0;
    }
    emitResourceDeleted(e, t) {
        this.emit({
            type: "resourceDeleted",
            resourceId: e,
            timestamp: Date.now(),
            data: {
                resourceName: t
            }
        });
    }
    emitCatalogRefreshed(e, t) {
        this.emit({
            type: "catalogRefreshed",
            resourceId: "catalog",
            timestamp: Date.now(),
            data: {
                resourceCount: e,
                newResources: t
            }
        });
    }
};

t(ResourceEventEmitter, "instance");

const resourceEventEmitter = ResourceEventEmitter.getInstance();

export { ResourceEventEmitter, resourceEventEmitter };
