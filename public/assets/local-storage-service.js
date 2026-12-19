// ----------------------------------------------------------------
// local-storage-service.js — localStorage abstraction
// ----------------------------------------------------------------
// Provides an IndexedDB-backed local storage abstraction with named
// object stores (metadata, questions, media, progress, downloads).
// Handles initialization, reads, writes, and store-level operations
// as a persistent alternative to browser localStorage.
//
// Exports: LocalStorageService, localStorageServiceClass, localStorageService, localStorageServiceModule,
//          METADATA_STORE, QUESTIONS_STORE, MEDIA_STORE,
//          PROGRESS_STORE, DOWNLOADS_STORE
// Imports: helpers.js (logError), cache-service.js (shuffleArray)
// Used by: index.js, unified-resource-manager.js, ui-components.js
// ----------------------------------------------------------------

var e = Object.defineProperty, t = (t, r, s) => ((t, r, s) => r in t ? e(t, r, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: s
}) : t[r] = s)(t, "symbol" != typeof r ? r + "" : r, s);

import { logError as tt } from "./helpers.js";
import { shuffleArray as Fr } from "./cache-service.js";
import { openIdb, closeIdb } from "./idb-connection.js";

const METADATA_STORE = "metadata", QUESTIONS_STORE = "questions", MEDIA_STORE = "media", PROGRESS_STORE = "progress", DOWNLOADS_STORE = "downloads", DB_NAME = "mingming_databases";

const LocalStorageService = class e {
    constructor() {
        t(this, "db", null), t(this, "initPromise", null);
    }
    static getInstance() {
        return e.instance || (e.instance = new e), e.instance;
    }
    async initialize() {
        return this.initPromise ? this.initPromise : this.db ? Promise.resolve() : (this.initPromise = this.openDatabase().catch((e) => {
            throw this.initPromise = null, e;
        }), this.initPromise);
    }
    async openDatabase() {
        try {
            const db = await openIdb(DB_NAME, 1, (t) => {
                if (!t.objectStoreNames.contains(METADATA_STORE)) {
                    const e = t.createObjectStore(METADATA_STORE, {
                        keyPath: "id"
                    });
                    e.createIndex("status", "status", {
                        unique: !1
                    }), e.createIndex("downloadedAt", "downloadedAt", {
                        unique: !1
                    });
                }
                if (!t.objectStoreNames.contains(QUESTIONS_STORE)) {
                    const e = t.createObjectStore(QUESTIONS_STORE, {
                        keyPath: "id"
                    });
                    e.createIndex("databaseId", "databaseId", {
                        unique: !1
                    }), e.createIndex("type", "type", {
                        unique: !1
                    }), e.createIndex("subject", "subject", {
                        unique: !1
                    }), e.createIndex("system", "system", {
                        unique: !1
                    }), e.createIndex("discipline", "discipline", {
                        unique: !1
                    });
                }
                if (!t.objectStoreNames.contains(MEDIA_STORE)) {
                    t.createObjectStore(MEDIA_STORE, {
                        keyPath: "url"
                    }).createIndex("databaseId", "databaseId", {
                        unique: !1
                    });
                }
                if (!t.objectStoreNames.contains(PROGRESS_STORE)) {
                    const e = t.createObjectStore(PROGRESS_STORE, {
                        keyPath: "id",
                        autoIncrement: !0
                    });
                    e.createIndex("userId", "userId", {
                        unique: !1
                    }), e.createIndex("questionId", "questionId", {
                        unique: !1
                    });
                }
                t.objectStoreNames.contains(DOWNLOADS_STORE) || t.createObjectStore(DOWNLOADS_STORE, {
                    keyPath: "databaseId"
                }).createIndex("status", "status", {
                    unique: !1
                });
            });
            this.db = db;
        } catch (e) {
            const t = e instanceof Error ? e : new Error("Failed to open IndexedDB");
            tt(t, "IndexedDB open error");
            throw t;
        }
    }
    async ensureInitialized() {
        this.db || await this.initialize();
    }
    getDb() {
        if (!this.db) throw new Error("Database not initialized");
        return this.db;
    }
    async saveMetadata(e) {
        await this.ensureInitialized();
        const t = this.getDb();
        return new Promise((r, s) => {
            const a = t.transaction([ METADATA_STORE ], "readwrite").objectStore(METADATA_STORE).put(e);
            a.onsuccess = () => r(), a.onerror = () => s(a.error);
        });
    }
    async getMetadata(e) {
        await this.ensureInitialized();
        const t = this.getDb();
        return new Promise((r, s) => {
            const a = t.transaction([ METADATA_STORE ], "readonly").objectStore(METADATA_STORE).get(e);
            a.onsuccess = () => r(a.result || null), a.onerror = () => s(a.error);
        });
    }
    async getAllMetadata() {
        await this.ensureInitialized();
        const e = this.getDb();
        return new Promise((t, r) => {
            const s = e.transaction([ METADATA_STORE ], "readonly").objectStore(METADATA_STORE).getAll();
            s.onsuccess = () => t(s.result || []), s.onerror = () => r(s.error);
        });
    }
    async deleteMetadata(e) {
        await this.ensureInitialized();
        const t = this.getDb();
        return new Promise((r, s) => {
            const a = t.transaction([ METADATA_STORE ], "readwrite").objectStore(METADATA_STORE).delete(e);
            a.onsuccess = () => r(), a.onerror = () => s(a.error);
        });
    }
    async saveQuestions(e) {
        if (!e || 0 === e.length) return;
        await this.ensureInitialized();
        const t = this.getDb();
        return new Promise((r, s) => {
            const a = t.transaction([ QUESTIONS_STORE ], "readwrite").objectStore(QUESTIONS_STORE);
            let n = 0;
            const o = e.length;
            e.forEach(e => {
                const t = a.put(e);
                t.onsuccess = () => {
                    n++, n === o && r();
                }, t.onerror = () => s(t.error);
            });
        });
    }
    async queryQuestions(e) {
        await this.ensureInitialized();
        const t = this.getDb();
        return new Promise((r, s) => {
            const a = t.transaction([ QUESTIONS_STORE ], "readonly").objectStore(QUESTIONS_STORE);
            let n;
            if (e.databaseId) {
                const t = a.index("databaseId");
                n = t.getAll(e.databaseId);
            } else n = a.getAll();
            n.onsuccess = () => {
                let t = n.result || [];
                const s = e.subjects;
                s && s.length > 0 && (t = t.filter(e => s.includes(e.subject || "")));
                const a = e.systems;
                a && a.length > 0 && (t = t.filter(e => a.includes(e.system || "")));
                const o = e.disciplines;
                o && o.length > 0 && (t = t.filter(e => o.includes(e.discipline || "")));
                const i = e.topics;
                i && i.length > 0 && (t = t.filter(e => i.includes(e.topic || "")));
                const c = e.difficulty;
                c && c.length > 0 && (t = t.filter(e => c.includes(e.difficulty || "medium"))), 
                e.random && (t = Fr(t)), e.offset && (t = t.slice(e.offset)), e.limit && (t = t.slice(0, e.limit)), 
                r(t);
            }, n.onerror = () => s(n.error);
        });
    }
    async deleteQuestions(e) {
        await this.ensureInitialized();
        const t = this.getDb();
        return new Promise((r, s) => {
            const a = t.transaction([ QUESTIONS_STORE ], "readwrite").objectStore(QUESTIONS_STORE).index("databaseId").openCursor(IDBKeyRange.only(e));
            a.onsuccess = e => {
                const t = e.target.result;
                t ? (t.delete(), t.continue()) : r();
            }, a.onerror = () => s(a.error);
        });
    }
    close() {
        this.db && (this.db = null, this.initPromise = null, closeIdb(DB_NAME, 1));
    }
};

t(LocalStorageService, "instance");

let localStorageServiceClass = LocalStorageService;

const localStorageService = localStorageServiceClass.getInstance(), localStorageServiceModule = Object.freeze(Object.defineProperty({
    __proto__: null,
    LocalStorageService: localStorageServiceClass,
    localStorageService: localStorageService
}, Symbol.toStringTag, {
    value: "Module"
}));

export { LocalStorageService, localStorageServiceClass, localStorageService, localStorageServiceModule, METADATA_STORE, QUESTIONS_STORE, MEDIA_STORE, PROGRESS_STORE, DOWNLOADS_STORE };
