// ----------------------------------------------------------------
// resource-event-emitter.js — Event emitter for resource events
// ----------------------------------------------------------------
// Singleton event emitter (a type -> Set of listeners Map) for
// broadcasting resource-related events (database loaded, content
// updated, etc.) across decoupled components without direct imports.
//
// Exports: ResourceEventEmitter (class), resourceEventEmitter (singleton)
// Imports: logger.js (logger)
// Used by: index.js, unified-resource-manager.js
// ----------------------------------------------------------------

import { logger } from "./logger.js";

class ResourceEventEmitter {
    constructor() {
        this.listeners = new Map();
        logger.info("ResourceEventEmitter initialized");
    }
    static getInstance() {
        return ResourceEventEmitter.instance || (ResourceEventEmitter.instance = new ResourceEventEmitter), ResourceEventEmitter.instance;
    }
    emit(event) {
        logger.debug("Event emitted", {
            type: event.type,
            resourceId: event.resourceId
        });
        const set = this.listeners.get(event.type);
        if (!set) return;
        set.forEach(listener => {
            try {
                listener(event);
            } catch (error) {
                logger.error("Event listener error", {
                    error,
                    eventType: event.type
                });
            }
        });
    }
    on(type, listener) {
        this.listeners.has(type) || this.listeners.set(type, new Set);
        const set = this.listeners.get(type);
        return set ? (set.add(listener), logger.debug("Event listener added", {
            type
        }), () => this.off(type, listener)) : () => {};
    }
    off(type, listener) {
        const set = this.listeners.get(type);
        if (!set) return;
        set.delete(listener), logger.debug("Event listener removed", {
            type
        });
        // Do not keep a Set that no longer holds anything.
        0 === set.size && this.listeners.delete(type);
    }
    removeAllListeners(type) {
        type ? (this.listeners.delete(type), logger.debug("All listeners removed", {
            type
        })) : (this.listeners.clear(), logger.debug("All listeners removed"));
    }
    getListenerCount(type) {
        return this.listeners.get(type)?.size || 0;
    }
    emitResourceDeleted(resourceId, resourceName) {
        this.emit({
            type: "resourceDeleted",
            resourceId,
            timestamp: Date.now(),
            data: {
                resourceName
            }
        });
    }
    emitCatalogRefreshed(resourceCount, newResources) {
        this.emit({
            type: "catalogRefreshed",
            resourceId: "catalog",
            timestamp: Date.now(),
            data: {
                resourceCount,
                newResources
            }
        });
    }
}

ResourceEventEmitter.instance = null;

const resourceEventEmitter = ResourceEventEmitter.getInstance();

export { ResourceEventEmitter, resourceEventEmitter };
