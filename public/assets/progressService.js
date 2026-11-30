// ----------------------------------------------------------------
// progressService.js — User progress tracking (no-op stub)
// ----------------------------------------------------------------
// Server-dependent progress tracking gutted. Local-only app.
// Exports: UnifiedProgressService, default (progressService)
// Imports: index.js (logger)
// Used by: ui-components.js (dynamic import)
// ----------------------------------------------------------------

var defineProperty = Object.defineProperty, defineHiddenProperty = (obj, prop, value) => ((obj, prop, value) => prop in obj ? defineProperty(obj, prop, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: value
}) : obj[prop] = value)(obj, "symbol" != typeof prop ? prop + "" : prop, value);

import { logger as logger } from "./index.js";

import "./vendor.js";

const ProgressService = class {
    static getInstance() {
        return this.instance || (this.instance = new this), this.instance;
    }
    async getCurrentProgress() { return null; }
    async updateProgressIncremental() { return !1; }
    async updateProgressAbsolute() { return !1; }
    queueProgressUpdate() {}
    async processQueueDelayed() {}
    async processQueue() {}
    async validateProgress() { return { isValid: !0, issues: [] }; }
    getCurrentUserId() { return null; }
    async flushQueue() {}
    static clearLocalStorageData() {}
};

defineHiddenProperty(ProgressService, "instance");

let progressService = ProgressService;

export { progressService as UnifiedProgressService, progressService as default };
