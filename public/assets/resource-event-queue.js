// resource-event-queue.js — bounded replay queue for late listeners.
// Pure (no emitter/DOM/logger imports) so index.js can wire the singleton
// emitter through it and tests can drive it headlessly.
// Keyed by (type, resourceId): only the latest event per key is kept,
// replayed in arrival order of the survivors. Cap evicts oldest first.

const MAX_PENDING_RESOURCE_EVENTS = 128;

class ResourceEventQueue {
    constructor(maxPendingEvents = MAX_PENDING_RESOURCE_EVENTS) {
        this.maxPendingEvents = maxPendingEvents;
        this.byKey = new Map();
    }
    enqueue(event) {
        if (!event || !event.type || !event.resourceId) return !1;
        const key = `${event.type}\u0000${event.resourceId}`;
        this.byKey.delete(key);
        this.byKey.set(key, event);
        while (this.byKey.size > this.maxPendingEvents) this.byKey.delete(this.byKey.keys().next().value);
        return !0;
    }
    replay(type) {
        const events = [...this.byKey.values()];
        return type ? events.filter(event => event.type === type) : events;
    }
    clearForResource(resourceId) {
        if (!resourceId) return;
        for (const [key, event] of this.byKey) event.resourceId === resourceId && this.byKey.delete(key);
    }
    prunePresent(resources) {
        if (!Array.isArray(resources)) return;
        const present = new Set();
        for (const r of resources) {
            const id = "string" == typeof r ? r : r && (r.id || r.resourceId);
            id && present.add(id);
        }
        if (!present.size) return;
        for (const [key, event] of this.byKey) present.has(event.resourceId) && this.byKey.delete(key);
    }
    clear() {
        this.byKey.clear();
    }
    get size() {
        return this.byKey.size;
    }
}

export { MAX_PENDING_RESOURCE_EVENTS, ResourceEventQueue };
