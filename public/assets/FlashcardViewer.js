// ----------------------------------------------------------------
// FlashcardViewer.js — Flashcard viewer and study interface
// ----------------------------------------------------------------
// Full flashcard study interface with card display, flip animation,
// navigation, study modes (normal/reversed/spaced), progress tracking,
// and sync support. Includes FlashcardBankManager for deck management.
//
// Exports: F (FlashcardViewer), a/b/c/d/e/f/g/h/i/j (sub-components),
//          l (FlashcardBankManager), m/n/s/u (helpers)
// Imports: vendor.js (React), index.js (state/hooks/services),
//          flashcardProgressService.js
// Used by: App router, flashcard study mode
// ----------------------------------------------------------------

const __vite__mapDeps = (i, m = __vite__mapDeps, d = m.f || (m.f = [ "./index.js", "./vendor.js", "./index.css", "./imageInterceptor.js", "./ImageCacheService.js" ])) => i.map(i => d[i]);

var e = Object.defineProperty, t = (t, s, a) => ((t, s, a) => s in t ? e(t, s, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: a
}) : t[s] = a)(t, "symbol" != typeof s ? s + "" : s, a);

import { _ as s, R as a, r, b as n, aX as i, ab as c, cs as l } from "./vendor.js";

import { BaseSessionAdapter as d, unifiedDatabaseService as h, LoadingScreen as m } from "./index.js";
import { safeLocalStorage as o } from "./helpers.js";
import { logger as u } from "./logger.js";
import { LS_KEYS, Z_LAYER } from "./constants.js";
import { PLATFORM } from "./platform-keys.js";
import { engineLoad, engineQuery } from "./session-services.js";

import { flashcardProgressService, FlashcardScheduler as p } from "./flashcardProgressService.js";

import { discoverFlashcardResources } from "./flashcard-resources.js";

import { SafeHtml as g, ImageViewer as x } from "./ImageViewer.js";

import { Button as y } from "./button.js";

import { DropdownMenu as b, DropdownMenuTrigger as I, DropdownMenuContent as v, DropdownMenuItem as w } from "./dropdown-menu.js";

const FLASHCARDS_CATEGORY = LS_KEYS.FLASHCARDS_LIVE, FLASHCARD_DECKS_CATEGORY = LS_KEYS.FLASHCARD_DECKS_LIVE, SELECTED_DECK_ID_KEY = LS_KEYS.SELECTED_DECK_ID;

// Persist flashcard metadata and report a rejected write instead of letting
// the deck silently revert on the next read.
function persistValue(key, value, what) {
    if (o.setItem(key, value)) return !0;
    return u.error(`[FlashcardViewer] Failed to save ${what} (storage rejected the write)`, {
        key
    }, "FlashcardViewer"), !1;
}

function readDeckCategories() {
    try {
        const e = o.getItem(FLASHCARDS_CATEGORY);
        if (!e) return [];
        const t = JSON.parse(e);
        return Array.isArray(t) ? t : [];
    } catch {
        return [];
    }
}

function addDeckCategory(e) {
    const t = readDeckCategories();
    t.unshift({
        isMarked: !1,
        ...e
    }), persistValue(FLASHCARDS_CATEGORY, JSON.stringify(t), "flashcard");
}

function findCategoryById(e) {
    return readDeckCategories().find(t => t.id === e);
}

function removeCategoryById(e) {
    const t = readDeckCategories().filter(t => t.id !== e);
    persistValue(FLASHCARDS_CATEGORY, JSON.stringify(t), "flashcard delete");
    // The card is gone: its scheduling row would otherwise stay behind.
    flashcardProgressService.clearProgressForCards([ e ]);
}

function updateCategoryById(e, t) {
    const s = readDeckCategories(), a = s.findIndex(t => t.id === e);
    a >= 0 && (s[a] = {
        ...s[a],
        ...t
    }, persistValue(FLASHCARDS_CATEGORY, JSON.stringify(s), "flashcard update"));
}

function readNotebookCategories() {
    try {
        const e = o.getItem(FLASHCARD_DECKS_CATEGORY);
        if (!e) return [];
        const t = JSON.parse(e);
        return Array.isArray(t) ? t : [];
    } catch {
        return [];
    }
}

function addNotebookCategory(e) {
    const t = readNotebookCategories();
    t.unshift(e), persistValue(FLASHCARD_DECKS_CATEGORY, JSON.stringify(t), "deck");
}

function findNotesCategory() {
    const e = readNotebookCategories().find(e => "Notes" === e.name);
    if (e) return e;
    const t = {
        id: `deck_${Date.now().toString(36)}`,
        name: "Notes",
        createdAt: Date.now(),
        color: "#22c55e"
    };
    return addNotebookCategory(t), t;
}

function getSelectedDeckId() {
    return o.getItem(SELECTED_DECK_ID_KEY);
}

function setSelectedDeckId(e) {
    persistValue(SELECTED_DECK_ID_KEY, e, "selected deck");
}

function updateNotebookCategory(e, t) {
    const s = readNotebookCategories(), a = s.findIndex(t => t.id === e);
    a >= 0 && (s[a] = {
        ...s[a],
        ...t
    }, persistValue(FLASHCARD_DECKS_CATEGORY, JSON.stringify(s), "deck update"));
}

function removeNotebookCategory(e) {
    const t = readNotebookCategories().filter(t => t.id !== e);
    persistValue(FLASHCARD_DECKS_CATEGORY, JSON.stringify(t), "deck delete");
    // The deck is gone: drop the scheduling rows of the cards it held. The
    // ids are read before the cards are moved to the fallback deck.
    const r = readDeckCategories().filter(t => t.deckId === e).map(t => t.id);
    const s = findNotesCategory(), a = readDeckCategories().map(t => t.deckId === e ? {
        ...t,
        deckId: s.id
    } : t);
    persistValue(FLASHCARDS_CATEGORY, JSON.stringify(a), "flashcard deck move"), getSelectedDeckId() === e && setSelectedDeckId(s.id);
    r.length > 0 && flashcardProgressService.clearProgressForCards(r);
}

function patchNotebookCategory(e, t) {
    updateCategoryById(e, {
        deckId: t
    });
}

// AI-generated missed-question cards live in the same deck and card stores as
// every other flashcard (the Flashcards tab reads these keys), so a separate
// store would hide them. The deck is created once and reused afterwards.
// ai-missed-deck:start
const AI_MISSED_DECK_NAME = "AI - Missed questions";
function ensureAiMissedDeck() {
    const decks = readNotebookCategories();
    const existing = decks.find(deck => deck && deck.name === AI_MISSED_DECK_NAME);
    if (existing) return existing;
    const deck = {
        id: `deck_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name: AI_MISSED_DECK_NAME,
        createdAt: Date.now(),
        color: "#8b5cf6"
    };
    addNotebookCategory(deck);
    return readNotebookCategories().find(entry => entry && entry.id === deck.id) || deck;
}

function saveAiMissedFlashcard({ front, back, metadata } = {}) {
    const deck = ensureAiMissedDeck();
    const source = metadata && "object" == typeof metadata ? metadata : {};
    const card = {
        ...source,
        id: source.id || `mm${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
        deckId: deck.id,
        frontHtml: String(front || ""),
        backHtml: String(back || ""),
        tags: Array.isArray(source.tags) ? source.tags : [],
        createdAt: source.createdAt || Date.now()
    };
    addDeckCategory(card);
    return findCategoryById(card.id) ? { deck, card } : null;
}
// ai-missed-deck:end

function filterDeckCategoriesByTags(e) {
    const t = readDeckCategories();
    // Legacy cards may have no tags field at all.
    return e && 0 !== e.length ? t.filter(t => {
        const tags = Array.isArray(t.tags) ? t.tags : [];
        return e.some(e => tags.includes(e));
    }) : t;
}

const DB_FLASHCARD_MARKS_KEY = "dbFlashcardMarks", DB_CARD_MARKS_KEY = "dbCardMarks";

// The legacy marks key is folded into the current one once, outside render.
function migrateCardMarks() {
    try {
        const legacy = o.getItem(DB_CARD_MARKS_KEY);
        if (!legacy) return;
        const currentRaw = o.getItem(DB_FLASHCARD_MARKS_KEY), merged = {
            ...JSON.parse(legacy),
            ...currentRaw ? JSON.parse(currentRaw) : {}
        };
        if (!o.setItem(DB_FLASHCARD_MARKS_KEY, JSON.stringify(merged))) return void u.warn("[FlashcardViewer] Could not migrate card marks; legacy marks kept", void 0, "FlashcardViewer");
        o.removeItem(DB_CARD_MARKS_KEY); // best-effort cache: the merged marks are saved
    } catch (e) {
        u.warn("[FlashcardViewer] Could not migrate card marks", e, "FlashcardViewer");
    }
}

// Pure read: legacy entries are merged on the fly, never written here.
function readCardMarks() {
    try {
        const e = o.getItem(DB_FLASHCARD_MARKS_KEY), t = o.getItem(DB_CARD_MARKS_KEY), s = e ? JSON.parse(e) : {}, a = {
            ...t ? JSON.parse(t) : {},
            ...s
        };
        return a;
    } catch {
        return {};
    }
}

// One resolver per render pass: the deck categories and the marks are
// parsed once instead of once per card.
function createCardMarkResolver() {
    const categories = readDeckCategories(), marks = readCardMarks(), byId = new Map(categories.map(e => [ e.id, e ]));
    return e => {
        const t = byId.get(e);
        return t ? t.isMarked || !1 : marks[e] || !1;
    };
}

function isCardMarked(e) {
    return createCardMarkResolver()(e);
}

const flashcardViewerExports = Object.freeze(Object.defineProperty({
    __proto__: null,
    deleteDeck: removeNotebookCategory,
    deleteFlashcard: removeCategoryById,
    ensureDefaultDeck: findNotesCategory,
    getCardMarkStatus: isCardMarked,
    getDecks: readNotebookCategories,
    getFlashcardById: findCategoryById,
    getFlashcards: readDeckCategories,
    getFlashcardsByTags: filterDeckCategoriesByTags,
    getSelectedDeckId: getSelectedDeckId,
    saveDeck: addNotebookCategory,
    saveFlashcard: addDeckCategory,
    setCardDeck: patchNotebookCategory,
    setSelectedDeckId: setSelectedDeckId,
    toggleFlashcardMark: function(e) {
        const t = findCategoryById(e);
        if (t) {
            const s = !t.isMarked;
            return updateCategoryById(e, {
                isMarked: s
            }), s;
        }
        const s = !readCardMarks()[e];
        return function(e, t) {
            const s = readCardMarks();
            s[e] = t, persistValue(DB_FLASHCARD_MARKS_KEY, JSON.stringify(s), "card mark");
        }(e, s), s;
    },
    updateDeck: updateNotebookCategory,
    updateFlashcard: updateCategoryById
}, Symbol.toStringTag, {
    value: "Module"
}));

class FlashcardDatabaseAdapter extends d {
    constructor(e) {
        super(e), t(this, "subjectColors", [ "#EF4444", "#F97316", "#F59E0B", "#10B981", "#3B82F6", "#8B5CF6", "#EC4899", "#06B6D4" ]);
    }
    async getMetadata(e) {
        const t = await engineLoad(e.path), s = await engineQuery(t, "SELECT COUNT(*) as count FROM Questions"), a = s[0]?.values[0]?.[0] || 0, r = await engineQuery(t, "SELECT COUNT(*) as count FROM Subjects"), n = r[0]?.values[0]?.[0] || 0;
        return {
            id: e.id,
            name: e.name,
            type: e.type,
            platform: e.platform,
            totalRecords: a,
            totalQuestions: a,
            totalChapters: n,
            hasImages: !0,
            isLoaded: !0
        };
    }
    async getSubjects(e) {
        const t = this.cacheKey(e.id, "subjects"), s = this.getCached(t);
        if (s) return u.info("[FlashcardAdapter] Returning cached subjects"), s;
        try {
            const s = await engineLoad(e.path), a = "\n        SELECT id, name, count\n        FROM Subjects\n        ORDER BY name\n      ", r = await engineQuery(s, a);
            if (!r.length || !r[0]?.values?.length) return u.warn("[FlashcardAdapter] No subjects found"), 
            [];
            const n = r[0].values.map((e, t) => ({
                id: e[0],
                name: e[1],
                count: e[2],
                color: this.subjectColors[t % this.subjectColors.length]
            }));
            return this.setCached(t, n), u.info(`[FlashcardAdapter] Loaded ${n.length} subjects`), 
            n;
        } catch (a) {
            const t = a instanceof Error ? a.message : String(a);
            return t.includes("manifest not found") || t.includes("Failed to load database") ? u.debug("[FlashcardAdapter] Database not available (not imported?):", {
                configId: e.id,
                error: t
            }) : u.error("[FlashcardAdapter] Error loading subjects:", a), [];
        }
    }
    async getFlashcardsBySubject(e, t, s) {
        const a = this.cacheKey(e.id, "flashcards", t, s ?? "all"), r = this.getCached(a);
        if (r) return r;
        try {
            const r = await engineLoad(e.path), n = "number" == typeof s && Number.isFinite(s) && s > 0, i = "\n        SELECT id, subId, sysId, title, question, explanation, mediaName, otherMedias\n        FROM Questions\n        WHERE subId = ?\n        ORDER BY id\n      " + (n ? "LIMIT ?" : ""), c = n ? [ t, Math.floor(s) ] : [ t ], l = await engineQuery(r, i, c);
            if (!l.length || !l[0]?.values?.length) return [];
            const o = l[0].values.map(e => {
                const t = e[0], s = e[4] || "", a = e[5] || "";
                return {
                    id: t,
                    subjectId: e[1],
                    systemId: e[2],
                    title: e[3],
                    question: this.processHtmlContent(s),
                    explanation: this.processHtmlContent(a),
                    mediaName: e[6],
                    otherMedias: e[7]
                };
            });
            return this.setCached(a, o), o;
        } catch (n) {
            return u.error("[FlashcardAdapter] Error loading flashcards:", n), [];
        }
    }
    async getFlashcardById(e, t) {
        try {
            const s = await engineLoad(e.path), a = "\n        SELECT id, subId, sysId, title, question, explanation, mediaName, otherMedias\n        FROM Questions\n        WHERE id = ?\n        LIMIT 1\n      ", r = await engineQuery(s, a, [ t ]);
            if (!r.length || !r[0]?.values?.length) return null;
            const n = r[0].values[0], i = n[4] || "", c = n[5] || "";
            return {
                id: n[0],
                subjectId: n[1],
                subId: n[1],
                systemId: n[2],
                title: n[3],
                question: this.processHtmlContent(i),
                explanation: this.processHtmlContent(c),
                mediaName: n[6],
                otherMedias: n[7]
            };
        } catch (s) {
            return u.error("[FlashcardAdapter] Error loading flashcard by ID:", s), null;
        }
    }
    async getCardIdsBySubject(e, t) {
        const s = this.cacheKey(e.id, "cardIds", t), a = this.getCached(s);
        if (a) return a;
        try {
            const a = await engineLoad(e.path), r = "SELECT id FROM Questions WHERE subId = ? ORDER BY id", n = await engineQuery(a, r, [ t ]);
            if (!n.length || !n[0]?.values?.length) return [];
            const i = n[0].values.map(e => e[0]);
            return this.setCached(s, i), i;
        } catch (r) {
            return u.error("[FlashcardAdapter] Error loading card IDs:", r), [];
        }
    }
    async getFlashcardsBySubjectPaginated(e, t, s, a) {
        const r = this.cacheKey(e.id, "flashcards_page", t, s, a), n = this.getCached(r);
        if (n) return n;
        try {
            const n = await engineLoad(e.path), i = "\n        SELECT id, subId, sysId, title, question, explanation, mediaName, otherMedias\n        FROM Questions\n        WHERE subId = ?\n        ORDER BY id\n        LIMIT ? OFFSET ?\n      ", c = await engineQuery(n, i, [ t, a, s ]);
            if (!c.length || !c[0]?.values?.length) return [];
            const l = c[0].values.map(e => {
                const t = e[0], s = e[4] || "", a = e[5] || "";
                return {
                    id: t,
                    subjectId: e[1],
                    systemId: e[2],
                    title: e[3],
                    question: this.processHtmlContent(s),
                    explanation: this.processHtmlContent(a),
                    mediaName: e[6],
                    otherMedias: e[7]
                };
            });
            return this.setCached(r, l), l;
        } catch (i) {
            return u.error("[FlashcardAdapter] Error loading paginated flashcards:", i), [];
        }
    }
    async getFlashcardsSample(e, t) {
        return this.getFlashcardsBySubject(e, t, 6);
    }
    processHtmlContent(e) {
        return e ? e.replace(/<img([^>]*)src=["']([^"']+)["']([^>]*)>/gi, (e, t, s, a) => {
            if (e.includes("data-src=")) return e;
            if (s.startsWith("http://") || s.startsWith("https://") || s.startsWith("data:")) return e;
            let r = s;
            return s.includes("/") && (r = s.split("/").pop() || s), `<img${t}src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" data-src="media-E/${r}" loading="lazy"${a}>`;
        }) : "";
    }
}

const FlashcardBankManager = new class {
    constructor() {
        t(this, "adapter", null), t(this, "currentBank", "step1"), t(this, "initialized", !1), 
        t(this, "isDemoMode", !0), t(this, "resolvedResourceIds", {}), t(this, "fallbackWarningsShown", new Set), 
        t(this, "configs", {
        });
        this._discoveryPromise = null;
    }
    async ensureConfigsDiscovered() {
        if (Object.keys(this.configs).length > 0) return;
        if (this._discoveryPromise) return this._discoveryPromise;
        this._discoveryPromise = (async () => {
            try {
                const resources = await discoverFlashcardResources();
                for (const {resourceId: id, manifest} of resources) {
                    const demoId = manifest.demoResourceId || manifest.demoId || (id.includes("-demo") ? id : `${id}-demo`);
                    const schema = manifest.schema || {
                        tables: { questions: "Questions", subjects: "Subjects", systems: "Systems", answers: "Answers" },
                        columns: {
                            questions: { id: "id", question: "question", explanation: "explanation", title: "title", subId: "subId", sysId: "sysId" },
                            subjects: { id: "id", name: "name", count: "count" }
                        }
                    };
                    if (!this.configs[id]) {
                        this.configs[id] = {
                            premium: {
                                id: id,
                                name: manifest.displayName || manifest.name || id,
                                path: manifest.path || `local:${id}`,
                                type: "question-bank",
                                platform: manifest.platform || PLATFORM.QBANK,
                                schema: schema,
                                manifest: manifest
                            },
                            demo: {
                                id: demoId,
                                name: manifest.displayName || manifest.name || id,
                                path: manifest.path || `local:${demoId}`,
                                type: "question-bank",
                                platform: manifest.platform || PLATFORM.QBANK,
                                schema: schema,
                                manifest: manifest
                            }
                        };
                    }
                }
            } catch (e) {
                u.warn("[FlashcardService] Failed to discover flashcard configs", e);
            }
        })();
        return this._discoveryPromise;
    }
    _resolveConfigKey(e) {
        if (this.configs[e]) return e;
        const pref = e + "-";
        for (const k of Object.keys(this.configs)) {
            if (k.startsWith(pref)) return k;
        }
        return e;
    }
    getConfig(e) {
        const k = this._resolveConfigKey(e), config = this.configs[k];
        // An unknown bank id is not a bank: callers must handle null instead
        // of throwing a TypeError from a missing config.
        if (!config) return null;
        return this.isDemoMode ? config.demo : config.premium;
    }
    setDemoMode(e) {
        this.isDemoMode !== e && (this.isDemoMode = e, this.resolvedResourceIds = {}, this.fallbackWarningsShown.clear(), 
        u.info(`[FlashcardService] Switched to ${e ? "demo" : "premium"} mode`));
    }
    getIsDemoMode() {
        return this.isDemoMode;
    }
    async initialize() {
        if (!this.initialized) try {
            u.info("[FlashcardService] Initializing..."), await h.initialize();
            // Rust SQLite backend: no sql.js engine needed (Phase 2 content-db migration)
            this.adapter = new FlashcardDatabaseAdapter(), this.initialized = !0, u.info("[FlashcardService] Initialized successfully");
        } catch (e) {
            throw u.error("[FlashcardService] Initialization failed:", e), e;
        }
    }
    getCurrentBank() {
        return this.currentBank;
    }
    setCurrentBank(e) {
        this.currentBank !== e && (this.currentBank = e, u.info(`[FlashcardService] Switched to ${e}`));
    }
    setDatabase(e) {
        this.setCurrentBank(e);
    }
    getUserDecks() {
        try {
            const e = o.getItem("flashcardDecks");
            if (!e) return [];
            const t = JSON.parse(e);
            if (!Array.isArray(t)) return [];
            const s = o.getItem("flashcards"), a = s ? JSON.parse(s) : [], r = Array.isArray(a) ? a : [], n = "user";
            return t.map(e => {
                const t = r.filter(t => t.deckId === e.id);
                return {
                    id: `user_${e.id}`,
                    name: e.name,
                    color: e.color || "#22c55e",
                    count: t.length,
                    subjectId: 0,
                    bank: n
                };
            });
        } catch (e) {
            return u.error("[FlashcardService] Error loading user decks:", e), [];
        }
    }
    async getAllDecks() {
        await this.ensureInitialized();
        const e = [];
        for (const s of Object.keys(this.configs)) {
            if (!await this.isBankAvailable(s)) {
                u.debug(`[FlashcardService] Skipping ${s} — not imported`);
                continue;
            }
            const a = await this.resolveRuntimeConfig(s);
            if (!a) continue;
            u.info(`[FlashcardService] Loading decks from ${s}`);
            try {
                const t = await this.getAdapter().getSubjects(a);
                u.info(`[FlashcardService] Loaded ${t.length} subjects from ${s}`);
                const r = t.map(e => ({
                    id: `${s}_${e.id}`,
                    name: e.name,
                    color: e.color,
                    count: e.count,
                    subjectId: e.id,
                    bank: s
                }));
                e.push(...r);
            } catch (t) {
                u.error(`[FlashcardService] Error loading decks from ${s}:`, t);
            }
        }
        return [ ...this.getUserDecks(), ...e ];
    }
    async getFlashcardsByDeck(e, t) {
        if (u.debug(`getFlashcardsByDeck called with deckId: ${e}`, void 0, "flashcardService"), 
        e && e.startsWith("user_")) return u.debug("Loading user deck", void 0, "flashcardService"), 
        this.getUserFlashcardsByDeck(e, t);
        u.debug("Loading database deck", void 0, "flashcardService"), await this.ensureInitialized();
        const {bank: s, subjectId: a} = this.parseDeckId(e), r = await this.resolveRuntimeConfig(s);
        return r ? (await this.getAdapter().getFlashcardsBySubject(r, a, t)).map(t => ({
            id: `${s}_${t.id}`,
            deckId: e,
            frontHtml: t.question,
            backHtml: t.explanation,
            title: t.title,
            hasImage: !(!t.mediaName && !t.otherMedias)
        })) : [];
    }
    getUserFlashcardsByDeck(e, t) {
        try {
            const s = o.getItem("flashcards");
            if (!s) return [];
            const a = JSON.parse(s);
            if (!Array.isArray(a)) return [];
            const r = a, n = e.replace("user_", ""), i = r.filter(e => e.deckId === n);
            return ("number" == typeof t && Number.isFinite(t) && t > 0 ? i.slice(0, Math.floor(t)) : i).map(t => ({
                id: t.id,
                deckId: e,
                frontHtml: t.frontHtml || "",
                backHtml: t.backHtml || "",
                title: "",
                tags: Array.isArray(t.tags) ? t.tags : [],
                hasImage: (t.frontImages?.length ?? 0) > 0 || (t.backImages?.length ?? 0) > 0
            }));
        } catch (s) {
            return u.error("[FlashcardService] Error loading user flashcards:", s), [];
        }
    }
    async getFlashcardsSample(e) {
        if (e.startsWith("user_")) return this.getUserFlashcardsByDeck(e, 6);
        await this.ensureInitialized();
        const {bank: t, subjectId: s} = this.parseDeckId(e), a = await this.resolveRuntimeConfig(t);
        return a ? (await this.getAdapter().getFlashcardsSample(a, s)).map(s => ({
            id: `${t}_${s.id}`,
            deckId: e,
            frontHtml: s.question,
            backHtml: s.explanation,
            title: s.title,
            hasImage: !(!s.mediaName && !s.otherMedias)
        })) : [];
    }
    async getCardIdsByDeck(e) {
        if (e && e.startsWith("user_")) try {
            const t = o.getItem("flashcards");
            if (!t) return [];
            const s = JSON.parse(t), a = e.replace("user_", "");
            return s.filter(e => e.deckId === a).map(e => e.id);
        } catch {
            return [];
        }
        await this.ensureInitialized();
        const {bank: t, subjectId: s} = this.parseDeckId(e), a = await this.resolveRuntimeConfig(t);
        return a ? (await this.getAdapter().getCardIdsBySubject(a, s)).map(e => `${t}_${e}`) : [];
    }
    async getFlashcardsByDeckPaginated(e, t, s) {
        if (e && e.startsWith("user_")) return this.getUserFlashcardsByDeck(e).slice(t, t + s);
        await this.ensureInitialized();
        const {bank: a, subjectId: r} = this.parseDeckId(e), n = await this.resolveRuntimeConfig(a);
        return n ? (await this.getAdapter().getFlashcardsBySubjectPaginated(n, r, t, s)).map(t => ({
            id: `${a}_${t.id}`,
            deckId: e,
            frontHtml: t.question,
            backHtml: t.explanation,
            title: t.title,
            hasImage: !(!t.mediaName && !t.otherMedias)
        })) : [];
    }
    async getFlashcardById(e) {
        const i = e.lastIndexOf("_");
        const bank = i > 0 ? e.slice(0, i) : "";
        if (bank && !bank.startsWith("user_") && !bank.startsWith("deck_")) {
            // Database card from an installed resource bank - go through the
            // adapter. If the backend is unavailable (e.g. plain-browser dev)
            // fall back to a user-card lookup instead of throwing.
            try { await this.ensureInitialized(); } catch (r) {
                u.warn("[FlashcardService] Flashcard backend unavailable, treating as a user card", { bank: bank });
                return this.getUserFlashcardById(e);
            }
            if (!isDatabaseCardId(e)) return this.getUserFlashcardById(e);
            const {bank: t, id: s} = this.parseCardId(e), a = await this.resolveRuntimeConfig(t);
            if (!a) return this.getUserFlashcardById(e);
            try {
                const e = await this.getAdapter().getFlashcardById(a, s);
                if (e) return {
                    id: `${t}_${e.id}`,
                    deckId: `${t}_${e.subId || 0}`,
                    frontHtml: e.question,
                    backHtml: e.explanation,
                    title: e.title,
                    hasImage: !(!e.mediaName && !e.otherMedias)
                };
            } catch (r) {
                u.error("[FlashcardService] Error fetching flashcard by ID:", r);
            }
            return null;
        }
        return this.getUserFlashcardById(e);
    }
    getUserFlashcardById(e) {
        try {
            const t = o.getItem("flashcards");
            if (!t) return null;
            const s = JSON.parse(t);
            if (!Array.isArray(s)) return null;
            const a = s.find(t => t.id === e);
            return a ? {
                id: a.id,
                deckId: a.deckId ? `user_${a.deckId}` : "",
                frontHtml: a.frontHtml || "",
                backHtml: a.backHtml || "",
                title: "",
                tags: Array.isArray(a.tags) ? a.tags : [],
                hasImage: (a.frontImages?.length ?? 0) > 0 || (a.backImages?.length ?? 0) > 0
            } : null;
        } catch (t) {
            return u.error("[FlashcardService] Error loading user flashcard:", t), null;
        }
    }
    parseDeckId(e) {
        const i = String(e || "").lastIndexOf("_");
        return {
            bank: i > 0 ? e.slice(0, i) : String(e || ""),
            subjectId: parseInt(i > 0 ? e.slice(i + 1) : e, 10)
        };
    }
    parseCardId(e) {
        const i = String(e || "").lastIndexOf("_");
        return {
            bank: i > 0 ? e.slice(0, i) : String(e || ""),
            id: parseInt(i > 0 ? e.slice(i + 1) : e, 10)
        };
    }
    getResourceIdForBank(e) {
        const t = this.resolvedResourceIds[e];
        if (t) return t;
        const s = this.getConfig(e);
        return s ? this.extractResourceId(s) : null;
    }
    extractResourceId(e) {
        return e.path.startsWith("local:") ? e.path.replace("local:", "") : e.path;
    }
    async isConfigAvailable(e) {
        if (!e || !e.path) return !1;
        if (!e.path.startsWith("local:")) return !0;
        try {
            const {localResourceLoader: t} = await s(async () => {
                const {localResourceLoader: e} = await import("./index.js").then(m => ({ localResourceLoader: m.localResourceLoader }));
                return {
                    localResourceLoader: e
                };
            }, __vite__mapDeps([ 1, 2, 3 ]), import.meta.url), a = this.extractResourceId(e);
            return t.isResourceAvailable(a);
        } catch (t) {
            return u.warn("[FlashcardService] Failed to verify resource availability", {
                configId: e.id,
                error: t instanceof Error ? t.message : String(t)
            }), !1;
        }
    }
    async isBankAvailable(e) {
        const k = this._resolveConfigKey(e), t = this.getConfig(k);
        if (!t) return !1;
        const s = this.isDemoMode ? this.configs[k].premium : this.configs[k].demo;
        return await this.isConfigAvailable(t) || await this.isConfigAvailable(s);
    }
    async resolveRuntimeConfig(e) {
        const k = this._resolveConfigKey(e), t = this.getConfig(k);
        if (!t) return null;
        const s = this.isDemoMode ? this.configs[k].premium : this.configs[k].demo;
        if (await this.isConfigAvailable(t)) return this.resolvedResourceIds[e] = this.extractResourceId(t), 
        t;
        if (await this.isConfigAvailable(s)) {
            const a = `${e}:${t.id}->${s.id}`;
            return this.fallbackWarningsShown.has(a) || (u.warn("[FlashcardService] Preferred flashcard resource not available, falling back", {
                bank: e,
                preferred: t.id,
                fallback: s.id
            }), this.fallbackWarningsShown.add(a)), this.resolvedResourceIds[e] = this.extractResourceId(s), 
            s;
        }
        return this.resolvedResourceIds[e] = this.extractResourceId(t), t;
    }
    async ensureInitialized() {
        this.initialized || await this.initialize();
        if (Object.keys(this.configs).length === 0) {
            await this.ensureConfigsDiscovered();
        }
    }
    getAdapter() {
        if (!this.adapter) throw new Error("Flashcard adapter not initialized");
        return this.adapter;
    }
};
// A database card id is "<resourceId>_<number>" when it comes from an
// installed resource bank; user-created cards keep other id shapes. Used to
// gate the read-only rules (no edit/delete) and image interception.
function isDatabaseCardId(e) {
    if (!e) return !1;
    const i = e.lastIndexOf("_");
    if (i <= 0) return !1;
    const bank = e.slice(0, i);
    if (bank.startsWith("user_") || bank.startsWith("deck_")) return !1;
    const cfgs = (FlashcardBankManager.configs || {});
    return Object.keys(cfgs).some(k => k === bank || k.startsWith(bank + "-") || bank.startsWith(k + "-"));
}
const FlashcardViewer = a.memo(({cardId: e, onClose: t, onCardChange: a, onEdit: o, onDelete: d, onReview: h, deckId: k, currentDeck: j, studyMode: S = !1, cardIds: N, autoAdvanceSeconds: F = null, studyProgress: E}) => {
    const [C, A] = r.useState("single"), [D, _] = r.useState(!1), [M, B] = r.useState(!1), [L, R] = r.useState(null), [T, $] = r.useState([]), [O, H] = r.useState(!0), [q, z] = r.useState(!1), [W, V] = r.useState(null), [J, U] = r.useState([]), [K, Y] = r.useState([]), [G, X] = r.useState({
        again: "1m",
        hard: "10m",
        good: "1d",
        easy: "4d"
    });
    // Timers owned by this viewer: a card advance after review and the
    // browse auto advance. Both are cleared on unmount.
    const reviewTimerRef = r.useRef(null), autoAdvanceTimerRef = r.useRef(null);
    r.useEffect(() => () => {
        reviewTimerRef.current && clearTimeout(reviewTimerRef.current);
        autoAdvanceTimerRef.current && clearTimeout(autoAdvanceTimerRef.current);
    }, []);
    r.useEffect(() => {
        let t = !0;
        return (async () => {
            if (u.debug("loadCardData called", {
                cardId: e,
                deckId: k,
                cardIds: N
            }, "FlashcardViewer"), T.length > 0 && T.includes(e)) try {
                const s = await FlashcardBankManager.getFlashcardById(e);
                t && s && R(s);
            } catch (a) {
                u.error("Error loading card by ID", a, "FlashcardViewer");
            } else {
                0 === T.length && H(!0);
                try {
                    if (N && N.length > 0) {
                        if (u.debug("Loading from cardIds array", {}, "FlashcardViewer"), !t) return;
                        $(N);
                        const s = await FlashcardBankManager.getFlashcardById(e);
                        if (!t) return;
                        R(s || null);
                    } else if (k) {
                        u.debug("Loading from deckId", {
                            deckId: k
                        }, "FlashcardViewer");
                        let s = k;
                        k.startsWith("deck_") && !k.startsWith("user_") && (s = `user_${k}`, u.debug("Normalized deckId", {
                            normalizedDeckId: s
                        }, "FlashcardViewer"));
                        const a = await FlashcardBankManager.getCardIdsByDeck(s);
                        if (u.debug("Loaded card IDs", {
                            count: a.length
                        }, "FlashcardViewer"), !t) return;
                        $(a);
                        const r = await FlashcardBankManager.getFlashcardById(e);
                        if (!t) return;
                        R(r || null), u.debug("Found current card", {
                            found: !!r
                        }, "FlashcardViewer");
                    } else {
                        u.debug("Loading single card by ID", {}, "FlashcardViewer");
                        const s = await FlashcardBankManager.getFlashcardById(e);
                        if (u.debug("Loaded card", {
                            found: !!s
                        }, "FlashcardViewer"), !t) return;
                        R(s), $(s ? [ s.id ] : []);
                    }
                    if (!t) return;
                    if (e) {
                        const {getCardMarkStatus: a, getFlashcardById: r} = await s(async () => {
                            const {getCardMarkStatus: e, getFlashcardById: t} = await Promise.resolve().then(() => flashcardViewerExports);
                            return {
                                getCardMarkStatus: e,
                                getFlashcardById: t
                            };
                        }, void 0, import.meta.url);
                        if (!t) return;
                        const n = a(e);
                        if (B(n), !isDatabaseCardId(e)) {
                            const t = r(e);
                            t && (U(t.frontImages || []), Y(t.backImages || []));
                        }
                    }
                } catch (a) {
                    u.error("Error loading flashcard", a, "FlashcardViewer");
                } finally {
                    t && H(!1);
                }
            }
        })(), () => {
            t = !1, V(null), U([]), Y([]);
        };
    }, [ e, k, N ]), r.useEffect(() => {
        _(!1), z(!1);
    }, [ e ]), r.useEffect(() => {
        if (L && isDatabaseCardId(e)) {
            const t = async () => {
                try {
                    const {interceptImagesInElement: t} = await s(async () => {
                        const {interceptImagesInElement: e} = await import("./imageInterceptor.js").then(e => e.ImageUtils);
                        return {
                            interceptImagesInElement: e
                        };
                    }, __vite__mapDeps([ 4, 1, 2, 3 ]), import.meta.url), r = FlashcardBankManager.getResourceIdForBank(e.slice(0, e.lastIndexOf("_"))), n = document.querySelector(".flashcard-content-area");
                    n && r && (await t(n, r), u.debug("Images intercepted for flashcard", {
                        cardId: e,
                        resourceId: r
                    }, "FlashcardViewer"));
                } catch (t) {
                    u.error("Failed to intercept flashcard images", {
                        error: t,
                        cardId: e
                    }, "FlashcardViewer");
                }
            };
            t();
            const a = setTimeout(t, 500);
            return () => clearTimeout(a);
        }
    }, [ L, e, D, C ]);
    const Z = "var(--bg-primary)", ee = "var(--bg-secondary)", te = "var(--text-primary)", se = "var(--text-secondary)", ae = "var(--border-color)", re = "var(--accent-primary)", ne = s => {
        if (!L) return;
        const r = k || L.deckId;
        if (r) try {
            if (flashcardProgressService.reviewCard(L.id, r, s), z(!0), h && h(s, L.id), S && h) return;
            reviewTimerRef.current && clearTimeout(reviewTimerRef.current), reviewTimerRef.current = setTimeout(() => {
                reviewTimerRef.current = null;
                const s = T.indexOf(e);
                s >= 0 && s + 1 < T.length && a ? a(T[s + 1]) : t();
            }, 500);
        } catch (n) {
            u.error("Error reviewing card", n, "FlashcardViewer");
        }
    }, ie = T.indexOf(e) + 1, ce = T.length, le = () => {
        ie > 1 && a && a(T[ie - 2]);
    }, oe = () => {
        S && !q || ie < ce && a && a(T[ie]);
    };
    return r.useEffect(() => {
        const e = e => {
            const t = e.target;
            "IMG" === t.tagName && V(t.src);
        }, t = document.querySelector(".flashcard-content-area");
        if (t) return t.addEventListener("click", e), () => t.removeEventListener("click", e);
    }, [ L, D ]), r.useEffect(() => {
        if (!L || !S) return;
        // One snapshot per pass: getCardProgress would rebuild the card map.
        const e = flashcardProgressService.getCardProgress(L.id, flashcardProgressService.getAllProgress()), t = p.getIntervalPreviews(e || {});
        X(t);
    }, [ L, S ]), r.useEffect(() => {
        if (S || !D || !F || F <= 0) return;
        autoAdvanceTimerRef.current = window.setTimeout(() => {
            autoAdvanceTimerRef.current = null;
            const s = T.indexOf(e);
            s >= 0 && s + 1 < T.length ? oe() : t();
        }, 1e3 * F);
        return () => {
            autoAdvanceTimerRef.current && window.clearTimeout(autoAdvanceTimerRef.current), autoAdvanceTimerRef.current = null;
        };
    }, [ S, D, F, e, T ]), r.useEffect(() => {
        if (!S) return;
        const e = e => {
            // A dialog (e.g. the session summary) owns the keyboard while it
            // is open: never flip the card or rate it behind it.
            if (document.querySelector('[aria-modal="true"]')) return;
            if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
                if ("Space" === e.code && !D) return e.preventDefault(), void _(!0);
                if (D && !q) switch (e.key) {
                  case "1":
                    e.preventDefault(), ne(1);
                    break;

                  case "2":
                    e.preventDefault(), ne(2);
                    break;

                  case "3":
                    e.preventDefault(), ne(3);
                    break;

                  case "4":
                    e.preventDefault(), ne(4);
                }
                "ArrowLeft" === e.key && ie > 1 ? (e.preventDefault(), le()) : "ArrowRight" === e.key && ie < ce && (!S || q) && (e.preventDefault(), 
                oe());
            }
        };
        return window.addEventListener("keydown", e), () => window.removeEventListener("keydown", e);
    }, [ S, D, q, ie, ce ]), O ? n.jsx("div", {
        className: "h-full flex items-center justify-center",
        style: {
            background: Z
        },
        children: n.jsx(m, {
            text: "Loading Flashcard",
            size: "sm"
        })
    }) : L ? n.jsxs("div", {
        className: "fixed inset-0 flex flex-col flashcard-viewer",
        style: {
            zIndex: Z_LAYER.dialog,
            background: Z,
            paddingTop: "env(safe-area-inset-top)",
            paddingBottom: "env(safe-area-inset-bottom)",
            paddingLeft: "env(safe-area-inset-left)",
            paddingRight: "env(safe-area-inset-right)"
        },
        children: [ n.jsx("style", {
            children: "\n        .flashcard-viewer {\n          font-variant-ligatures: common-ligatures;\n          text-rendering: optimizeLegibility;\n        }\n\n        .flashcard-header {\n          backdrop-filter: blur(8px);\n        }\n\n        .flashcard-card {\n          border-radius: 16px;\n          box-shadow: 0 12px 28px -20px rgba(0, 0, 0, 0.4);\n        }\n\n        .flashcard-side-title {\n          font-size: 0.7rem;\n          letter-spacing: 0.12em;\n          text-transform: uppercase;\n        }\n\n        .flashcard-content {\n          font-size: 1rem;\n          line-height: 1.75;\n        }\n\n        .flashcard-content-area img {\n          max-width: min(100%, 520px);\n          max-height: 320px;\n          width: auto;\n          height: auto;\n          cursor: pointer;\n          border-radius: 10px;\n          box-shadow: 0 10px 24px -16px rgba(0, 0, 0, 0.35);\n        }\n\n        .flashcard-nav-button {\n          border-radius: 12px;\n          transition: transform 0.15s ease, box-shadow 0.15s ease;\n        }\n\n        .flashcard-nav-button:not(:disabled):hover {\n          transform: translateY(-1px);\n          box-shadow: 0 10px 18px -16px rgba(0, 0, 0, 0.4);\n        }\n\n        @media (max-width: 768px) {\n          .flashcard-content-area img {\n            max-width: 100%;\n            max-height: 220px;\n          }\n\n          .flashcard-double-view {\n            grid-template-columns: 1fr !important;\n            gap: 1rem !important;\n          }\n\n          .flashcard-content-area {\n            -webkit-overflow-scrolling: touch;\n            overscroll-behavior: contain;\n          }\n        }\n      "
        }), n.jsxs("div", {
            className: "flex items-center justify-between p-2 sm:p-4 flex-shrink-0 gap-2 flashcard-header",
            style: {
                borderBottom: `1px solid ${ae}`,
                background: Z
            },
            children: [ n.jsxs("div", {
                className: "flex items-center gap-1 sm:gap-2 min-w-0 flex-shrink",
                children: [ n.jsx(y, {
                    variant: "ghost",
                    size: "icon",
                    className: "h-7 w-7 sm:h-8 sm:w-8 flex-shrink-0",
                    onClick: t,
                    children: n.jsx(i, {
                        className: "h-4 w-4"
                    })
                }), n.jsx("div", {
                    className: "h-5 w-5 sm:h-6 sm:w-6 rounded-full flex items-center justify-center text-white text-xs font-semibold flex-shrink-0",
                    style: {
                        backgroundColor: j?.color || "#22c55e"
                    },
                    children: j?.name ? j.name.charAt(0).toUpperCase() : "N"
                }), n.jsx("span", {
                    className: "text-xs sm:text-sm font-medium truncate",
                    style: {
                        color: te
                    },
                    children: j?.name || "Notes"
                }), E && n.jsxs("div", {
                    className: "flex items-center gap-1.5 ml-2 flex-shrink-0",
                    children: [ n.jsxs("div", {
                        className: "flex gap-1.5 text-xs font-medium",
                        children: [ n.jsx("span", {
                            style: {
                                color: "#3b82f6"
                            },
                            children: E.newCards
                        }), n.jsx("span", {
                            style: {
                                color: se
                            },
                            children: "·"
                        }), n.jsx("span", {
                            style: {
                                color: "#ef4444"
                            },
                            children: E.learning
                        }), n.jsx("span", {
                            style: {
                                color: se
                            },
                            children: "·"
                        }), n.jsx("span", {
                            style: {
                                color: "#22c55e"
                            },
                            children: E.review
                        }) ]
                    }), n.jsxs("span", {
                        className: "text-xs",
                        style: {
                            color: se
                        },
                        children: [ E.reviewed, "/", E.total ]
                    }) ]
                }) ]
            }), n.jsxs("div", {
                className: "flex items-center gap-1 sm:gap-2 flex-shrink-0",
                children: [ n.jsxs("button", {
                    className: "px-2 sm:px-3 py-1 sm:py-1.5 text-xs rounded-lg transition-colors whitespace-nowrap flashcard-nav-button",
                    style: {
                        background: ee,
                        color: te,
                        border: `1px solid ${ae}`
                    },
                    onClick: () => {
                        A(e => "single" === e ? "double" : "single");
                    },
                    onMouseEnter: e => e.currentTarget.style.opacity = "0.8",
                    onMouseLeave: e => e.currentTarget.style.opacity = "1",
                    children: [ n.jsx("span", {
                        className: "hidden sm:inline",
                        children: "single" === C ? "Single Side View" : "Double Side View"
                    }), n.jsx("span", {
                        className: "sm:hidden",
                        children: "single" === C ? "Single" : "Double"
                    }) ]
                }), n.jsx(y, {
                    variant: "ghost",
                    size: "icon",
                    className: "h-7 w-7 sm:h-8 sm:w-8 flex-shrink-0",
                    onClick: async () => {
                        if (e) {
                            const {toggleFlashcardMark: t} = await s(async () => {
                                const {toggleFlashcardMark: e} = await Promise.resolve().then(() => flashcardViewerExports);
                                return {
                                    toggleFlashcardMark: e
                                };
                            }, void 0, import.meta.url), a = t(e);
                            B(a), u.debug("Card marked", {
                                newState: a
                            }, "FlashcardViewer");
                        }
                    },
                    children: n.jsx(c, {
                        className: "h-4 w-4 " + (M ? "fill-yellow-500 text-yellow-500" : "")
                    })
                }), n.jsxs(b, {
                    children: [ n.jsx(I, {
                        asChild: !0,
                        children: n.jsx(y, {
                            variant: "ghost",
                            size: "icon",
                            className: "h-7 w-7 sm:h-8 sm:w-8 flex-shrink-0",
                            children: n.jsx(l, {
                                className: "h-4 w-4"
                            })
                        })
                    }), n.jsxs(v, {
                        align: "end",
                        side: "bottom",
                        className: `z-[${Z_LAYER.flashcardMenu}]`,
                        children: [ n.jsx(w, {
                            onClick: () => {
                                !e || isDatabaseCardId(e) || (o ? o(e) : window.dispatchEvent(new CustomEvent("edit-flashcard", {
                                    detail: {
                                        cardId: e
                                    }
                                })));
                            },
                            disabled: isDatabaseCardId(e),
                            children: "Edit Flashcard"
                        }), n.jsx(w, {
                            className: "text-destructive",
                            onClick: async () => {
                                if (e && !isDatabaseCardId(e) && confirm("Are you sure you want to delete this flashcard?")) {
                                    const {deleteFlashcard: a} = await s(async () => {
                                        const {deleteFlashcard: e} = await Promise.resolve().then(() => flashcardViewerExports);
                                        return {
                                            deleteFlashcard: e
                                        };
                                    }, void 0, import.meta.url);
                                    a(e), d ? d(e) : t();
                                }
                            },
                            disabled: isDatabaseCardId(e),
                            children: "Delete"
                        }) ]
                    }) ]
                }) ]
            }) ]
        }), n.jsx("div", {
            className: "flex-1 overflow-y-auto flashcard-content-area",
            children: n.jsx("div", {
                className: "max-w-4xl mx-auto p-3 sm:p-6",
                children: "single" === C ? n.jsx("div", {
                    children: D ? n.jsxs("div", {
                        className: "p-4 sm:p-6 rounded-lg animate-in fade-in slide-in-from-bottom-2 duration-300 flashcard-card",
                        style: {
                            border: `1px solid ${ae}`,
                            background: ee
                        },
                        children: [ n.jsx("div", {
                            className: "flashcard-side-title font-semibold mb-3",
                            style: {
                                color: se
                            },
                            children: "Explanation"
                        }), n.jsx(g, {
                            html: L.backHtml,
                            sanitizeLevel: "MEDICAL",
                            className: "flashcard-content",
                            style: {
                                color: te
                            }
                        }, `${L.id}-single-back`), K.length > 0 && n.jsx("div", {
                            className: "flex flex-wrap gap-3 mt-4",
                            children: K.map((e, t) => n.jsx("img", {
                                src: e,
                                alt: `Back image ${t + 1}`,
                                className: "max-w-full h-auto rounded cursor-pointer",
                                style: {
                                    maxHeight: "200px"
                                },
                                onClick: () => V(e)
                            }, t))
                        }) ]
                    }) : n.jsxs("div", {
                        className: "p-4 sm:p-6 rounded-lg flashcard-card",
                        style: {
                            border: `1px solid ${ae}`,
                            background: ee
                        },
                        children: [ n.jsx("div", {
                            className: "flashcard-side-title font-semibold mb-3",
                            style: {
                                color: se
                            },
                            children: "Question"
                        }), n.jsx(g, {
                            html: L.frontHtml,
                            sanitizeLevel: "MEDICAL",
                            className: "flashcard-content",
                            style: {
                                color: te
                            }
                        }, `${L.id}-single-front`), J.length > 0 && n.jsx("div", {
                            className: "flex flex-wrap gap-3 mt-4",
                            children: J.map((e, t) => n.jsx("img", {
                                src: e,
                                alt: `Front image ${t + 1}`,
                                className: "max-w-full h-auto rounded cursor-pointer",
                                style: {
                                    maxHeight: "200px"
                                },
                                onClick: () => V(e)
                            }, t))
                        }) ]
                    })
                }) : n.jsxs("div", {
                    className: "flashcard-double-view grid grid-cols-1 md:grid-cols-2 gap-3",
                    children: [ n.jsxs("div", {
                        className: "p-4 sm:p-6 rounded-lg flashcard-card",
                        style: {
                            border: `1px solid ${ae}`,
                            background: ee
                        },
                        children: [ n.jsx("div", {
                            className: "flashcard-side-title font-semibold mb-3",
                            style: {
                                color: se
                            },
                            children: "Question"
                        }), n.jsx(g, {
                            html: L.frontHtml,
                            sanitizeLevel: "MEDICAL",
                            className: "flashcard-content",
                            style: {
                                color: te
                            }
                        }, `${L.id}-double-front`), J.length > 0 && n.jsx("div", {
                            className: "flex flex-wrap gap-3 mt-4",
                            children: J.map((e, t) => n.jsx("img", {
                                src: e,
                                alt: `Front image ${t + 1}`,
                                className: "max-w-full h-auto rounded cursor-pointer",
                                style: {
                                    maxHeight: "200px"
                                },
                                onClick: () => V(e)
                            }, t))
                        }) ]
                    }), n.jsxs("div", {
                        className: "p-4 sm:p-6 rounded-lg flashcard-card",
                        style: {
                            border: `1px solid ${ae}`,
                            background: ee
                        },
                        children: [ n.jsx("div", {
                            className: "flashcard-side-title font-semibold mb-3",
                            style: {
                                color: se
                            },
                            children: "Explanation"
                        }), D ? n.jsxs(n.Fragment, {
                            children: [ n.jsx(g, {
                                html: L.backHtml,
                                sanitizeLevel: "MEDICAL",
                                className: "flashcard-content",
                                style: {
                                    color: te
                                }
                            }, `${L.id}-double-back`), K.length > 0 && n.jsx("div", {
                                className: "flex flex-wrap gap-3 mt-4",
                                children: K.map((e, t) => n.jsx("img", {
                                    src: e,
                                    alt: `Back image ${t + 1}`,
                                    className: "max-w-full h-auto rounded cursor-pointer",
                                    style: {
                                        maxHeight: "200px"
                                    },
                                    onClick: () => V(e)
                                }, t))
                            }) ]
                        }) : n.jsx("div", {
                            className: "flex items-center justify-center h-12",
                            children: n.jsx("p", {
                                className: "text-xs italic",
                                style: {
                                    color: se
                                },
                                children: 'Click "Show Answer" to reveal'
                            })
                        }) ]
                    }) ]
                })
            })
        }), n.jsx("div", {
            className: "flex-shrink-0 p-2 sm:p-3",
            style: {
                borderTop: `1px solid ${ae}`,
                background: ee
            },
            children: n.jsxs("div", {
                className: "max-w-4xl mx-auto",
                children: [ n.jsx("div", {
                    className: "flex items-center justify-center gap-2 mb-1.5",
                    children: n.jsxs("span", {
                        className: "text-xs sm:text-sm",
                        style: {
                            color: se
                        },
                        children: [ ie, " of ", ce ]
                    })
                }), S && D && !q && n.jsxs("div", {
                    className: "mb-2",
                    children: [ n.jsxs("p", {
                        className: "text-xs text-center mb-2",
                        style: {
                            color: se
                        },
                        children: [ "How well did you know this? ", n.jsx("span", {
                            className: "opacity-60",
                            children: "(Press 1-4)"
                        }) ]
                    }), n.jsxs("div", {
                        className: "grid grid-cols-4 gap-1.5 sm:gap-2",
                        children: [ n.jsxs("button", {
                            className: "flex flex-col items-center justify-center py-2 sm:py-2.5 px-1 sm:px-2 rounded-lg transition-all font-medium min-h-[50px] sm:min-h-[56px] relative",
                            style: {
                                background: "#ef4444",
                                color: "#ffffff"
                            },
                            onClick: () => ne(1),
                            onMouseEnter: e => e.currentTarget.style.opacity = "0.9",
                            onMouseLeave: e => e.currentTarget.style.opacity = "1",
                            title: "Keyboard: 1",
                            children: [ n.jsx("span", {
                                className: "absolute top-1 right-1.5 text-[9px] opacity-50 hidden sm:block",
                                children: "1"
                            }), n.jsx("span", {
                                className: "text-xs sm:text-sm",
                                children: "Again"
                            }), n.jsx("span", {
                                className: "text-[10px] sm:text-xs opacity-80",
                                children: G.again
                            }) ]
                        }), n.jsxs("button", {
                            className: "flex flex-col items-center justify-center py-2 sm:py-2.5 px-1 sm:px-2 rounded-lg transition-all font-medium min-h-[50px] sm:min-h-[56px] relative",
                            style: {
                                background: "#f97316",
                                color: "#ffffff"
                            },
                            onClick: () => ne(2),
                            onMouseEnter: e => e.currentTarget.style.opacity = "0.9",
                            onMouseLeave: e => e.currentTarget.style.opacity = "1",
                            title: "Keyboard: 2",
                            children: [ n.jsx("span", {
                                className: "absolute top-1 right-1.5 text-[9px] opacity-50 hidden sm:block",
                                children: "2"
                            }), n.jsx("span", {
                                className: "text-xs sm:text-sm",
                                children: "Hard"
                            }), n.jsx("span", {
                                className: "text-[10px] sm:text-xs opacity-80",
                                children: G.hard
                            }) ]
                        }), n.jsxs("button", {
                            className: "flex flex-col items-center justify-center py-2 sm:py-2.5 px-1 sm:px-2 rounded-lg transition-all font-medium min-h-[50px] sm:min-h-[56px] relative",
                            style: {
                                background: "#10b981",
                                color: "#ffffff"
                            },
                            onClick: () => ne(3),
                            onMouseEnter: e => e.currentTarget.style.opacity = "0.9",
                            onMouseLeave: e => e.currentTarget.style.opacity = "1",
                            title: "Keyboard: 3",
                            children: [ n.jsx("span", {
                                className: "absolute top-1 right-1.5 text-[9px] opacity-50 hidden sm:block",
                                children: "3"
                            }), n.jsx("span", {
                                className: "text-xs sm:text-sm",
                                children: "Good"
                            }), n.jsx("span", {
                                className: "text-[10px] sm:text-xs opacity-80",
                                children: G.good
                            }) ]
                        }), n.jsxs("button", {
                            className: "flex flex-col items-center justify-center py-2 sm:py-2.5 px-1 sm:px-2 rounded-lg transition-all font-medium min-h-[50px] sm:min-h-[56px] relative",
                            style: {
                                background: re,
                                color: "#ffffff"
                            },
                            onClick: () => ne(4),
                            onMouseEnter: e => e.currentTarget.style.opacity = "0.9",
                            onMouseLeave: e => e.currentTarget.style.opacity = "1",
                            title: "Keyboard: 4",
                            children: [ n.jsx("span", {
                                className: "absolute top-1 right-1.5 text-[9px] opacity-50 hidden sm:block",
                                children: "4"
                            }), n.jsx("span", {
                                className: "text-xs sm:text-sm",
                                children: "Easy"
                            }), n.jsx("span", {
                                className: "text-[10px] sm:text-xs opacity-80",
                                children: G.easy
                            }) ]
                        }) ]
                    }) ]
                }), n.jsxs("div", {
                    className: "flex items-center justify-center gap-2",
                    children: [ n.jsx("button", {
                        className: "px-2 sm:px-3 py-2 transition-colors disabled:opacity-50 text-xs sm:text-sm min-h-[40px] flex-1 sm:flex-initial flashcard-nav-button",
                        style: {
                            background: ee,
                            color: te,
                            border: `1px solid ${ae}`
                        },
                        disabled: 1 === ie,
                        onClick: le,
                        onMouseEnter: e => !e.currentTarget.disabled && (e.currentTarget.style.opacity = "0.8"),
                        onMouseLeave: e => e.currentTarget.style.opacity = "1",
                        children: "Previous"
                    }), n.jsx("button", {
                        className: "px-2 sm:px-3 py-2 transition-colors text-xs sm:text-sm font-medium min-h-[40px] flex-1 sm:flex-initial relative flashcard-nav-button flashcard-white-text",
                        style: {
                            background: re,
                            color: "#ffffff"
                        },
                        onClick: () => _(!D),
                        onMouseEnter: e => e.currentTarget.style.opacity = "0.9",
                        onMouseLeave: e => e.currentTarget.style.opacity = "1",
                        title: !D && S ? "Keyboard: Space" : void 0,
                        children: D ? "Hide Answer" : n.jsxs(n.Fragment, {
                            children: [ "Show Answer", S && n.jsx("span", {
                                className: "opacity-60 ml-1 hidden sm:inline",
                                children: "(Space)"
                            }) ]
                        })
                    }), n.jsx("button", {
                        className: "px-2 sm:px-3 py-2 transition-colors disabled:opacity-50 text-xs sm:text-sm min-h-[40px] flex-1 sm:flex-initial flashcard-nav-button",
                        style: {
                            background: ee,
                            color: te,
                            border: `1px solid ${ae}`
                        },
                        disabled: ie === ce || S && !q,
                        onClick: oe,
                        onMouseEnter: e => !e.currentTarget.disabled && (e.currentTarget.style.opacity = "0.8"),
                        onMouseLeave: e => e.currentTarget.style.opacity = "1",
                        children: "Next"
                    }) ]
                }) ]
            })
        }), W && n.jsx(x, {
            imageUrl: W,
            title: "Flashcard Image",
            onClose: () => V(null)
        }) ]
    }) : n.jsx("div", {
        className: "h-full flex items-center justify-center",
        style: {
            background: Z
        },
        children: n.jsx("p", {
            style: {
                color: se
            },
            children: "Flashcard not found"
        })
    });
});

export { FlashcardViewer, getSelectedDeckId, findCategoryById, addNotebookCategory, addDeckCategory, findNotesCategory, updateNotebookCategory, readNotebookCategories, removeNotebookCategory, patchNotebookCategory, removeCategoryById, readDeckCategories, FlashcardBankManager, filterDeckCategoriesByTags, isCardMarked, setSelectedDeckId, updateCategoryById, createCardMarkResolver, migrateCardMarks, ensureAiMissedDeck, saveAiMissedFlashcard };