// ----------------------------------------------------------------
// ui-components.js — Core UI component library (Card, Badge, Input, etc.)
// ----------------------------------------------------------------
// Extracted from index.js. Contains reusable React UI primitives:
// Card (with Header, Title, Description, Content), Badge (with variant
// styles), Input, and time-formatting helpers. All built on cva/shadcn.
//
// Exports: B (Badge), C (formatTimeHoursMinutes), I (Input),
//          a/b (Card), c/d (CardContent, CardHeader), e (CardTitle),
//          f (CardDescription), g/h/i (additional Card sub-components)
// Imports: vendor.js (React, cva), index.js (cn utility)
// Used by: AdminPage, UserSettings, SessionSetup, many others
// ----------------------------------------------------------------

/* eslint-disable */
/* cSpell:disable */

// ---- Vite module dependency map ----
const __vite__mapDeps = (i, m = __vite__mapDeps, d = m.f || (m.f = [ "./vendor.js", "./ImageCacheService.js", "./deviceDisplay.js", "./ConfirmationModal.js", "./HomeScreen.js", "./SessionSetup.js", "./subjectDatabaseUtils.js", "./favoritesService.js", "./idUtils.js", "./SessionSetupWrapper.js", "./imageInterceptor.js", "./ImageViewer.js", "./progressService.js", "./ArticleMode.js", "./DatabaseReaderAdapter.js", "./shared-components.js", "./button.js", "./geminiService.js", "./FlashcardViewer.js", "./flashcardProgressService.js", "./dropdown-menu.js", "./switch.js", "./DatabaseReaderAdapter.css", "./LexiDrugsDatabaseAdapter.js", "./ArticleMode.css", "./UserSettings.js", "./qbank.js", "./qbankSessionService.js", "./crossBankAnalysisService.js", "./qbank.css", "./FlashcardModeWrapper.js", "./notebook-screen.js", "./resource-manager-screen.js"])) => i.map(i => d[i]);

// ---- Class field decorator ----
var e = Object.defineProperty, t = (t, r, s) => ((t, r, s) => r in t ? e(t, r, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: s
}) : t[r] = s)(t, "symbol" != typeof r ? r + "" : r, s);

// ---- Module imports (matching original index.js) ----
import { getRuntime } from "./runtime-bridge.js";
import { t as r, r as s, b as a, T as n, C as w, p as v, D as _, _ as I, v as k, w as C, x as A, R as D, L as T, M as N, y as P, z as M, A as R, U as O, B as j, E as L, H as F, I as U, J as $, O as q, K as B, N as z, X as W, P as V, Q as G, V as H, W as K, Y, Z as J, $ as Q, a0 as X, a1 as Z, a2 as ee, a3 as te, a4 as re, a5 as se, a6 as ae, a7 as ne, a8 as oe, a9 as ie, aa as ce, ab as le, ac as de, ad as ue, ae as me, af as he, ag as pe, ah as ge, ak as we, al as ve, am as be, an as Se, ao as _e, ap as xe, aq as Ie, ar as Ee, as as ke, at as Ce, au as Ae, av as De, aw as Te, ax as Ne, ay as Pe, az as Me, aA as Re, aB as Oe, aC as je, aG as $e, a_ as SettingsIcon } from "./vendor.js";
import { assetUrl, iconUrl, iconPath } from "./utils.js";

import { cn } from "./class-names.js";
import { NAV_MODES } from "./screen-modes.js";
import { AppToaster } from "./toast.js";

import { LS_KEYS as He, Z_LAYER } from "./constants.js";
import { APP_THEMES, DEFAULT_APP_THEME, applyAppTheme, isDarkTheme } from "./app-themes.js";
import { isNewer } from "./version-utils.js";
import { fetchLatestRelease } from "./update-service.js";

import { loggerService as Qe, logger as Xe, loggerModule } from "./logger.js";
import { safeAsyncTuple as et, logError as tt, safeLocalStorage as at } from "./helpers.js";
import { userDataRepository as UdRepo } from "./user-data-repository.js";
import { cacheService as Qr } from "./cache-service.js";
import { questionBankProgressService as Hr } from "./index.js";
import { getCachedNotesValue, restoreNotes } from "./notes-service.js";
import { CARD_ROW_PREFIX } from "./flashcardProgressService.js";

// ---- Platform imports ----
import { isElectron as Kr, getElectronAPI as Yr, isValidUserId as Wr, getProgressScopeId } from "./platform.js";
import { onAppBack } from "./app-shortcuts.js";

// ---- Utility stubs (used throughout Ui component) ----
const AppTopBar = ({setGameMode: e, onToggleSidebar: t, gameMode: n}) => a.jsxs("header", { className: "safe-header fixed top-0 left-0 right-0 bg-[var(--bg-primary)] border-b border-[var(--border-color)]", style: { zIndex: Z_LAYER.header, paddingTop: "env(safe-area-inset-top)" }, children: [ a.jsxs("div", { className: "flex items-center justify-between px-3 h-12", children: [ a.jsx("button", { onClick: t, className: "p-2 -ml-2 rounded-lg hover:bg-[var(--bg-tertiary)] transition-colors", "aria-label": "Menu", children: a.jsx("svg", { width: "22", height: "22", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", children: a.jsxs(a.Fragment, { children: [ a.jsx("line", { x1: "3", y1: "6", x2: "21", y2: "6" }), a.jsx("line", { x1: "3", y1: "12", x2: "21", y2: "12" }), a.jsx("line", { x1: "3", y1: "18", x2: "21", y2: "18" }) ] }) }) }), a.jsx("button", { onClick: () => e(NAV_MODES.Home), className: "flex items-center gap-0.5 cursor-pointer bg-transparent border-none p-0", "aria-label": "Home", children: a.jsxs("span", { className: "text-3xl font-black tracking-tighter", style: { color: "var(--text-primary)" }, children: [ a.jsx("span", { style: { color: "var(--accent-primary)" }, children: "Ming" }), "Ming" ] }) }), a.jsx("button", { onClick: () => e(n === NAV_MODES.Profile ? NAV_MODES.Home : NAV_MODES.Profile), className: "p-2 rounded-lg hover:bg-[var(--bg-tertiary)] transition-colors", "aria-label": n === NAV_MODES.Profile ? "Home" : "Settings", title: n === NAV_MODES.Profile ? "Home" : "Settings", children: n === NAV_MODES.Profile ? a.jsx(X, { size: 22 }) : a.jsx(SettingsIcon, { size: 22 }) }) ] }) ] });
let goalCompletionCallback = null, profileRefreshCallback = null;

const SessionServiceClass = class e {
    constructor() {}
    static getInstance() {
        return this.instance || (this.instance = new e), this.instance;
    }
    static setGoalCompletionCallback(e) {
        goalCompletionCallback = e;
    }
    static setProfileRefreshCallback(e) {
        profileRefreshCallback = e;
    }
    static get goalCompletionCallback() {
        return goalCompletionCallback;
    }
    static get profileRefreshCallback() {
        return profileRefreshCallback;
    }
    async recordSession(e) {
        try {
            let t = {
                score: 0
            };
            if (void 0 !== e.calculatedScore) t = {
                score: e.calculatedScore
            };
            const r = {
                success: !0,
                scoreGained: t.score
            };
            return window.dispatchEvent(new CustomEvent("sessionRecorded", {
                detail: {
                    scoreGained: t.score
                }
            })), r;
        } catch (t) {
            return Xe.error("Error recording session", {
                error: t,
                mode: e.mode
            }), {
                success: !1,
                scoreGained: 0,
                error: t instanceof Error ? t.message : "Unknown error"
            };
        }
    }
    async getCompletedCases() { return []; }
    validateSessionData(e) {
        const t = [];
        return e.mode && [ "flashcard" ].includes(e.mode) || t.push("Invalid or missing game mode"), 
        e.correct_answers < 0 && t.push("Correct answers cannot be negative"), e.incorrect_answers < 0 && t.push("Incorrect answers cannot be negative"), 
        e.total_answers !== e.correct_answers + e.incorrect_answers && t.push("Total answers must equal correct + incorrect answers"), 
        e.session_time_seconds && e.session_time_seconds < 0 && t.push("Session time cannot be negative"), 
        {
            isValid: 0 === t.length,
            errors: t
        };
    }
};

t(SessionServiceClass, "instance");

let sessionServiceInstance = SessionServiceClass;

sessionServiceInstance.getInstance();

const drugCategoryList = e => [ "GIT Drugs", "CVS Drugs", "CNS Drugs", "Respiratory Drugs", "Endocrine Drugs", "AntimicroviPortalals", "Analgesics", "Immunosuppressants" ].includes(e) ? "Pharma" : "Bacteria" === e ? "Bacteria" : "Virus" === e ? "Virus" : "Fungus" === e || "Fungi" === e ? "Fungus" : "Parasite" === e ? "Parasite" : "Bacteria", Ko = e => "Pharma" === drugCategoryList(e) ? "Pharma" : "Micro", Yo = (e, t = null) => {
    if (null == e) return t;
    if ("string" != typeof e) return e;
    try {
        let t = JSON.parse(e);
        for (;"string" == typeof t; ) t = JSON.parse(t);
        return t;
    } catch (r) {
        return Xe.error("Failed to parse JSON data", r, "useGameLogic"), t;
    }
}, defaultUserProgress = {
    score: 0,
    lastLogin: (new Date).toISOString(),
    unlockedThemes: APP_THEMES.map(theme => theme.id),
    completedCaseIds: [],
    articleStats: {
        totalArticlesRead: 0,
        totalReadingTime: 0,
        articlesBookmarked: 0,
        averageReadingSpeed: 0,
        completionRate: 0
    },
    lastActivityDate: "",
    championTitle: void 0,
    qbankStats: {
        totalCorrect: 0,
        totalIncorrect: 0,
        totalOmitted: 0,
        totalSessions: 0,
        totalScore: 0
    },
    flashcardStudyStats: {
        totalCardsStudied: 0,
        totalCardsReviewed: 0,
        totalSessions: 0,
        totalScore: 0
    }
}, useNativePerformanceHook = () => {
    s.useEffect(() => {
        w.isNativePlatform() && ((() => {
            if ((() => {
                let e = !1;
                const t = () => {};
                try {
                    const r = {
                        get passive() {
                            return e = !0, !1;
                        }
                    };
                    window.addEventListener("test", t, r), window.removeEventListener("test", t, r);
                } catch (r) {
                    e = !1;
                }
                return e;
            })()) {
                const e = EventTarget.prototype.addEventListener;
                EventTarget.prototype.addEventListener = function(t, r, s) {
                    if ("touchstart" === t || "touchmove" === t || "touchend" === t || "wheel" === t) {
                        const a = "object" == typeof s ? {
                            ...s
                        } : {};
                        return a.passive = !1 !== a.passive, e.call(this, t, r, a);
                    }
                    return e.call(this, t, r, s);
                };
            }
        })(), window.matchMedia("(prefers-reduced-motion: reduce)").matches && (document.documentElement.style.setProperty("--animation-duration", "0.01ms"), 
        document.documentElement.style.setProperty("--transition-duration", "0.01ms")), 
        (() => {
            const e = window.fetch, t = new Map;
            window.fetch = function(r, s) {
                const a = "string" == typeof r ? r : r.toString(), n = `${s?.method || "GET"}-${a}`, o = (s?.method || "GET").toUpperCase(), i = a.includes("/api/"), c = a.includes("/proxy-download") || a.includes("/manifest.json") || a.includes("/chunk_"), l = "GET" === o && i && !c, d = t.get(n);
                if (l && d) return Xe.debug("Reusing pending request", {
                    key: n
                }, "usePerformanceOptimizations"), d.then(({buffer: e, responseInit: t}) => new Response(e.slice(0), t));
                if (!l) return e(r, s);
                const u = e(r, s).then(async e => {
                    const t = await e.arrayBuffer(), r = new Headers;
                    return e.headers.forEach((e, t) => r.set(t, e)), {
                        buffer: t,
                        responseInit: {
                            status: e.status,
                            statusText: e.statusText,
                            headers: r
                        }
                    };
                });
                return t.set(n, u), u.finally(() => {
                    t.delete(n);
                }), u.then(({buffer: e, responseInit: t}) => new Response(e.slice(0), t));
            };
        })());
    }, []);
}, themeServiceStub = {
    async saveTheme(e) {},
    async loadTheme() { return null; }
};

function getCurrentThemeName() {
    return "undefined" == typeof document ? DEFAULT_APP_THEME : document.documentElement.getAttribute("data-theme") || DEFAULT_APP_THEME;
}

function getCssVarValue(e) {
    return "undefined" == typeof document ? "" : getComputedStyle(document.documentElement).getPropertyValue(e).trim();
}

function getThemeColors() {
    return {
        bgPrimary: getCssVarValue("--bg-primary"),
        bgSecondary: getCssVarValue("--bg-secondary"),
        bgTertiary: getCssVarValue("--bg-tertiary"),
        textPrimary: getCssVarValue("--text-primary"),
        textSecondary: getCssVarValue("--text-secondary"),
        borderColor: getCssVarValue("--border-color"),
        accentPrimary: getCssVarValue("--accent-primary")
    };
}

function useTheme() {
    const [e, t] = s.useState(getCurrentThemeName), [r, a] = s.useState(getThemeColors), n = s.useCallback(() => {
        a(getThemeColors());
    }, []);
    s.useEffect(() => {
        n();
        const e = new MutationObserver(e => {
            e.forEach(e => {
                if ("attributes" === e.type && "data-theme" === e.attributeName) {
                    const e = getCurrentThemeName();
                    t(e), setTimeout(n, 10);
                }
            });
        });
        return e.observe(document.documentElement, {
            attributes: !0,
            attributeFilter: [ "data-theme" ]
        }), () => e.disconnect();
    }, [ n ]);
    const o = isDarkTheme(e), i = !o;
    return {
        theme: e,
        isDark: o,
        isLight: i,
        themeType: o ? "dark" : "light",
        cssVars: r
    };
}

function themeFallbackStyles(e) {
    return e === "light" ? {
        bg: "#f5f7f7",
        text: "#000000",
        contentBg: "#ffffff",
        contentText: "#202124",
        border: "#dadce0",
        hoverBg: "#f1f3f4",
        accent: "#007D8A",
        correctAnswerBg: "#E6F4EA",
        wrongAnswerBg: "#FEEEEE",
        selectedAnswerBg: "#e8f0fe",
        hintBg: "#e8f0fe",
        hintBorder: "#c6dafc"
    } : e === "dark" ? {
        bg: "#0d1117",
        text: "#ffffff",
        contentBg: "#161b22",
        contentText: "#c9d1d9",
        border: "#30363d",
        hoverBg: "#21262d",
        accent: "#58a6ff",
        correctAnswerBg: "rgb(35, 68, 45)",
        wrongAnswerBg: "rgb(68, 35, 35)",
        selectedAnswerBg: "rgb(40, 45, 50)",
        hintBg: "#1a2a3a",
        hintBorder: "#2a3a4a"
    } : {
        bg: "var(--bg-primary)",
        text: "var(--text-primary)",
        contentBg: "var(--bg-secondary)",
        contentText: "var(--text-secondary)",
        border: "var(--border-color)",
        hoverBg: "var(--bg-tertiary)",
        accent: "var(--accent-primary)",
        usesCssVars: !0,
        correctAnswerBg: "var(--correct-answer-bg, rgba(0, 212, 170, 0.15))",
        wrongAnswerBg: "var(--wrong-answer-bg, rgba(239, 68, 68, 0.15))",
        selectedAnswerBg: "var(--selected-answer-bg, rgba(0, 212, 170, 0.1))",
        hintBg: "var(--hint-bg, var(--bg-secondary))",
        hintBorder: "var(--hint-border, var(--border-color))"
    };
}

 const DialogRoot = G, DialogPortal = V, DialogOverlay = s.forwardRef(({className: e, ...t}, r) => a.jsx(q, {
    ref: r,
    "data-slot": "dialog-overlay",
    className: cn("data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 bg-black/60 backdrop-blur-sm", e),
    style: { zIndex: Z_LAYER.dialog },
    ...t
}));

DialogOverlay.displayName = q.displayName;

const DialogContent = s.forwardRef(({className: e, children: t, showCloseButton: r = !0, ...s}, n) => a.jsxs(DialogPortal, {
    children: [ a.jsx(DialogOverlay, {}), a.jsxs(B, {
        ref: n,
        "data-slot": "dialog-content",
        className: cn("bg-background data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 fixed top-[50%] left-[50%] grid w-full max-w-[calc(100%-2rem)] translate-x-[-50%] translate-y-[-50%] gap-4 rounded-2xl border p-6 shadow-lift duration-200 sm:max-w-lg", e),
        style: { zIndex: Z_LAYER.dialog },
        ...s,
        children: [ t, r && a.jsxs(z, {
            "data-slot": "dialog-close",
            className: "ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
            children: [ a.jsx(W, {}), a.jsx("span", {
                className: "sr-only",
                children: "Close"
            }) ]
        }) ]
    }) ]
}));

function DialogHeader({className: e, ...t}) {
    return a.jsx("div", {
        "data-slot": "dialog-header",
        className: cn("flex flex-col gap-2 text-center sm:text-left", e),
        ...t
    });
}

function DialogFooter({className: e, ...t}) {
    return a.jsx("div", {
        "data-slot": "dialog-footer",
        className: cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", e),
        ...t
    });
}

DialogContent.displayName = B.displayName;

const DialogTitle = s.forwardRef(({className: e, ...t}, r) => a.jsx(H, {
    ref: r,
    "data-slot": "dialog-title",
    className: cn("text-lg leading-none font-semibold", e),
    ...t
}));

DialogTitle.displayName = H.displayName;

const DialogDescription = s.forwardRef(({className: e, ...t}, r) => a.jsx(K, {
    ref: r,
    "data-slot": "dialog-description",
    className: cn("text-muted-foreground text-sm", e),
    ...t
}));

DialogDescription.displayName = K.displayName;

// Which user-data groups feed each exported category (ROADMAP §P2c item 7).
// `dataExportService.exportExtras()` supplies the categories whose group has
// NOT migrated, so the Rust export never silently drops data on a build where
// a group is still on raw localStorage (web/PWA, a failed migration).
const BACKUP_CATEGORY_GROUPS = {
    flashcardProgress: [ "flashcards" ],
    highlights: [ "highlights" ],
    articleHighlights: [ "highlights" ],
    articleProgress: [ "progress" ],
    notes: [ "notebook" ],
    qbankProgress: [ "answers", "flashcards", "highlights", "notebook", "progress", "sessions" ],
    userFlashcards: [ "flashcards" ],
    flashcardDecks: [ "flashcards" ],
    dbFlashcardMarks: [ "flashcards" ],
    userProgressData: [ "progress" ],
    questionAttempts: [ "progress" ],
    diagnosisStats: [ "progress" ],
    gameState: [ "progress" ],
    userProgress: [ "progress" ],
    questionBankProgress: [ "progress" ],
    interruptedSessions: [ "sessions" ]
}, dataExportService = new class {
    constructor() {
        t(this, "EXPORT_VERSION", "2.0.0"), t(this, "STORAGE_KEYS", {
            flashcardProgress: "flashcard_progress",
            flashcardProgressPrefix: "flashcard_progress_",
            highlightPrefix: "highlight_v1_",
            articleHighlightPrefix: "article_highlights_",
            notebookStore: "mingming_notebook",
            qbankProgressPrefix: "qbank_",
            articleProgressPrefix: "articleProgress_",
            themeLegacy: "mingming_theme",
            theme: He.THEME,
            soundSettingsLegacy: "mingming_sound_settings",
            soundSettings: He.SOUND_SETTINGS,
            userFlashcards: "flashcards",
            userFlashcardsModern: He.FLASHCARDS,
            flashcardDecks: "flashcardDecks",
            flashcardDecksModern: He.FLASHCARD_DECKS,
            dbFlashcardMarks: "dbFlashcardMarks",
            dbFlashcardMarksModern: He.DB_CARD_MARKS,
            userProgressData: "userProgressData",
            userProgressDataModern: He.USER_PROGRESS_DATA,
            questionAttempts: "mingming_question_attempts",
            diagnosisStats: "mingming_diagnosis_stats",
            gameState: He.GAME_STATE,
            userProgress: He.USER_PROGRESS,
            userProgressLocal: He.USER_PROGRESS_LOCAL,
            questionBankProgress: "qbank_progress",
            interruptedSessions: He.INTERRUPTED_SESSIONS,
            filterPresets: He.FILTER_PRESETS,
            qbankLibraryMap: He.QBANK_LIBRARY_MAP,
            qbankAppearanceMap: He.QBANK_APPEARANCE_MAP,
            viewerPrefPrefix: "viewer-pref-"
        });
    }
    // Tauri invoke handle, or null on the web/PWA build.
    get invoke() {
        const apt = typeof window !== "undefined" ? window.__TAURI__ : null, fn = apt && (apt.core?.invoke || apt.invoke);
        return fn ? fn.bind(apt.core || apt) : null;
    }
    /**
     * Groups the backup may read/write through SQLite right now.
     */
    backupGroups() {
        return UdRepo.batchableGroups ? UdRepo.batchableGroups() : [];
    }
    /**
     * Categories only the renderer can supply: the raw-localStorage keys
     * (theme, sound, filter presets, viewer prefs), plus every category whose
     * backing group has not migrated. `ud_backup_export` takes a supplied
     * value verbatim, so the exported shape never changes.
     *
     * The AI stores are not here: `ud_backup_export` serializes a fixed field
     * list and ignores unknown extras, so `injectAiExtras` merges them into the
     * document it returns instead. The old `aiWalkthroughs` / `aiChatHistory`
     * fields are gone on purpose - both keys are purged at boot
     * (geminiService.js) and were exported as dead data.
     */
    exportExtras() {
        const batchable = new Set(this.backupGroups()), extras = {
            themePreferences: {
                theme: at.getItem(this.STORAGE_KEYS.theme) || at.getItem(this.STORAGE_KEYS.themeLegacy),
                soundSettings: this.getSoundSettings()
            },
            filterPresets: this.getFilterPresets(),
            qbankLibraryMap: this.getQbankLibraryMap(),
            qbankAppearanceMap: this.getQbankAppearanceMap(),
            viewerPreferences: this.getViewerPreferences(),
            qbankSessionMaxQuestions: at.getItem(He.QBANK_SESSION_MAX_QUESTIONS),
            highlightColorIndex: at.getItem(He.HIGHLIGHT_COLOR_INDEX),
            backupReminderEnabled: at.getItem(He.BACKUP_REMINDER_ENABLED)
        }, getters = {
            flashcardProgress: () => this.getFlashcardProgress(),
            highlights: () => this.getAllHighlights(),
            articleHighlights: () => this.getAllArticleHighlights(),
            articleProgress: () => this.getArticleProgress(),
            notes: () => this.getNotebookData(),
            qbankProgress: () => this.getQbankProgress(),
            userFlashcards: () => this.getUserFlashcards(),
            flashcardDecks: () => this.getFlashcardDecks(),
            dbFlashcardMarks: () => this.getDbFlashcardMarks(),
            userProgressData: () => this.getUserProgressData(),
            questionAttempts: () => this.getQuestionAttempts(),
            diagnosisStats: () => this.getDiagnosisStats(),
            gameState: () => this.getGameState(),
            userProgress: () => this.getUserProgress(),
            questionBankProgress: () => this.getQuestionBankProgress(),
            interruptedSessions: () => this.getInterruptedSessions()
        };
        for (const [category, groups] of Object.entries(BACKUP_CATEGORY_GROUPS)) {
            if (!groups.every(group => batchable.has(group))) extras[category] = getters[category]();
        }
        // The legacy `userProgressData` spelling belongs to no group, so when
        // the store holds no modern row the renderer must supply the value.
        if (void 0 === extras.userProgressData && !UdRepo.get(He.USER_PROGRESS_DATA)) {
            extras.userProgressData = this.getUserProgressData();
        }
        return extras;
    }
    /**
     * ROADMAP §P2c item 7: the whole document is assembled and serialized in
     * Rust, from one read of the migrated groups. The AI extras are not in the
     * Rust field list, so `injectAiExtras` merges them in - parsing and
     * re-serializing the document only when there is AI data to add. Falls
     * back to the renderer export on the web/PWA build or a command failure.
     */
    async exportAllDataJson() {
        const stamp = (new Date).toISOString(), invoke = this.invoke;
        if (invoke) {
            try {
                const text = await invoke("ud_backup_export", {
                    version: this.EXPORT_VERSION,
                    stamp,
                    uid: getProgressScopeId(),
                    ns: UdRepo.namespace(),
                    extras: this.exportExtras(),
                    groups: this.backupGroups()
                });
                if ("string" == typeof text && text.length > 0) return this.injectAiExtras(text);
            } catch (e) {
                Xe.warn("Rust backup export unavailable — falling back to the renderer export", e, "DataExportService");
            }
        }
        return JSON.stringify(this.exportAllData(stamp));
    }
    exportAllData(stamp) {
        try {
            const e = {
                version: this.EXPORT_VERSION,
                exportDate: stamp || (new Date).toISOString(),
                data: {
                    flashcardProgress: this.getFlashcardProgress(),
                    highlights: this.getAllHighlights(),
                    articleHighlights: this.getAllArticleHighlights(),
                    articleProgress: this.getArticleProgress(),
                    notes: this.getNotebookData(),
                    qbankProgress: this.getQbankProgress(),
                    themePreferences: {
                        theme: at.getItem(this.STORAGE_KEYS.theme) || at.getItem(this.STORAGE_KEYS.themeLegacy),
                        soundSettings: this.getSoundSettings()
                    },
                    userFlashcards: this.getUserFlashcards(),
                    flashcardDecks: this.getFlashcardDecks(),
                    dbFlashcardMarks: this.getDbFlashcardMarks(),
                    userProgressData: this.getUserProgressData(),
                    questionAttempts: this.getQuestionAttempts(),
                    diagnosisStats: this.getDiagnosisStats(),
                    gameState: this.getGameState(),
                    userProgress: this.getUserProgress(),
                    questionBankProgress: this.getQuestionBankProgress(),
                    interruptedSessions: this.getInterruptedSessions(),
                    filterPresets: this.getFilterPresets(),
                    qbankLibraryMap: this.getQbankLibraryMap(),
                    qbankAppearanceMap: this.getQbankAppearanceMap(),
                    viewerPreferences: this.getViewerPreferences(),
                    qbankSessionMaxQuestions: at.getItem(He.QBANK_SESSION_MAX_QUESTIONS),
                    highlightColorIndex: at.getItem(He.HIGHLIGHT_COLOR_INDEX),
                    backupReminderEnabled: at.getItem(He.BACKUP_REMINDER_ENABLED),
                    // Non-secret AI stores only; MM_ai_settings (the API key)
                    // is never exported.
                    ...this.getAiBackupExtras()
                }
            };
            return Xe.info("Data exported successfully", {
                highlightCount: Object.keys(e.data.highlights).length,
                hasFlashcardProgress: !!e.data.flashcardProgress
            }, "DataExportService"), e;
        } catch (e) {
            throw Xe.error("Failed to export data", e, "DataExportService"), new Error("Failed to export user data");
        }
    }
    async downloadExport(e) {
        const t = e || `MingMing-${(new Date).toISOString().split("T")[0]}.json`;
        try {
            const r = await this.exportAllDataJson();
            const rt = typeof getRuntime === 'function' && getRuntime();
            // Tauri Android: save to Downloads via the Kotlin FileSystemBridge.
            // The capability flag matters - saveToDownloads exists on every
            // platform and only throws when the bridge is absent, so testing the
            // method itself sent desktop exports into a guaranteed failure.
            if (rt?.name === 'tauri' && rt.hasDownloadsBridge) {
                try {
                    const base64 = btoa(unescape(encodeURIComponent(r)));
                    const result = await rt.saveToDownloads(t, base64);
                    return void Xe.info("Data exported to Downloads", {
                        filename: t,
                        uri: result.uri
                    }, "DataExportService");
                } catch (nativeErr) {
                    Xe.warn("Tauri saveToDownloads failed, falling through to download", nativeErr, "DataExportService");
                }
            }
            // Tauri desktop: native save dialog + Rust write. The webview has no
            // download handler (vendored wry registers one only when a
            // `download_started_handler` is set), so a blob anchor here is a
            // silent no-op - the export used to "succeed" and write nothing.
            // A cancelled dialog is not a failure, so it does not fall through.
            if (rt?.name === 'tauri' && rt.hasSaveDialog) {
                try {
                    const saved = await rt.saveTextFile(t, r);
                    if (!saved) return void Xe.info("Data export cancelled", {
                        filename: t
                    }, "DataExportService");
                    return void Xe.info("Data exported", {
                        filename: t,
                        path: saved.path,
                        size: saved.size
                    }, "DataExportService");
                } catch (saveErr) {
                    Xe.warn("Tauri save dialog failed, falling through to download", saveErr, "DataExportService");
                }
            }
            // Web/PWA only. Every Tauri platform returns above: Android through
            // the Kotlin bridge, desktop through the save dialog. (The old
            // Capacitor `MingMingExport` fallback here was deleted - the stub's
            // `isNativePlatform()` is always false, so it could never run.)
            const a = new Blob([ r ], {
                type: "application/json"
            }), n = URL.createObjectURL(a), o = document.createElement("a");
            o.href = n, o.download = t, document.body.appendChild(o), o.click(), document.body.removeChild(o), 
            URL.revokeObjectURL(n), Xe.info("Data downloaded successfully", {}, "DataExportService");
        } catch (r) {
            throw Xe.error("Failed to download export", r, "DataExportService"), r;
        }
    }
    async importData(e) {
        try {
            const t = await e.text(), uid = at.getItem(He.USER_ID) || at.getItem(He.USER_ID_LEGACY) || "anonymous", invoke = this.invoke;
            if (invoke) try {
                // ROADMAP §P2c item 7 (Rust half): the document is parsed and
                // routed in Rust, the migrated-group rows merge in ONE
                // transaction, and only the raw-localStorage writes plus the
                // merged rows to mirror into the caches come back.
                const outcome = await invoke("ud_backup_import_json", {
                    text: t,
                    uid,
                    ns: UdRepo.namespace(),
                    groups: this.backupGroups()
                });
                if (outcome) {
                    if (outcome.rows && outcome.rows.length) UdRepo.applyImportedRows(outcome.rows);
                    for (const [key, value] of outcome.local || []) this.importOrMergeValue(key, value);
                    for (const [key, value] of outcome.rawLocal || []) at.setItem(key, value) || Xe.error("Backup import: a setting could not be restored", {
                        key
                    }, "DataExportService");
                    const imported = outcome.categories || [];
                    if (imported.includes("Question Bank Progress")) try {
                        Hr.invalidate && Hr.invalidate(), Hr.cache && Hr.cache.clear();
                    } catch (_) {}
                    // ud_backup_import_json ignores data keys it does not know,
                    // so the AI stores a backup carries are restored here.
                    this.restoreAiExtrasFromText(t);
                    Xe.info("Data imported successfully", { imported }, "DataExportService");
                    return {
                        success: !0,
                        message: `Successfully imported ${imported.length} data categories`,
                        imported
                    };
                }
            } catch (r) {
                Xe.warn("Rust backup import failed — falling back to the renderer import", r, "DataExportService");
            }
            return this.importDataInRenderer(t, uid);
        } catch (t) {
            return Xe.error("Failed to import data", t, "DataExportService"), {
                success: !1,
                message: t instanceof Error ? t.message : "Failed to import data",
                imported: []
            };
        }
    }
    /**
     * Web/PWA path, and the fallback when the Rust command is unavailable:
     * parse in the renderer, rescope, route, then one batched
     * ud_backup_import for the groups that live in SQLite.
     */
    async importDataInRenderer(t, uid) {
        try {
            const r = JSON.parse(t);
            if (!r.version || !r.data) throw new Error("Invalid backup file format");
            const s = [], d = r.data;
            // AI stores ride outside the Rust categories; only the two
            // non-secret keys are read, and malformed values are skipped.
            this.restoreAiBackupExtras(d);
            // ROADMAP §P2c item 7: collect the writes instead of merging key
            // by key. Keys living in migrated SQLite groups go to
            // ud_backup_import in one call (merge + upsert in Rust, one
            // transaction); raw localStorage keys keep importOrMergeValue.
            // The category list `s` is built exactly as before — nothing
            // between two queued entries reads a value another entry writes.
            const sqlitePlan = [], localPlan = [];
            const planImport = (e, t) => {
                const r = UdRepo.matchGroup(e);
                if (r && UdRepo.batchable(r) && typeof window !== "undefined" && window.__TAURI__) {
                    sqlitePlan.push([UdRepo.groupTarget(r), UdRepo.normalizeKey(e), t]);
                    return;
                }
                localPlan.push([e, t]);
            };
            if (d.flashcardProgress && (planImport(this.STORAGE_KEYS.flashcardProgress, d.flashcardProgress),
            s.push("Flashcard Progress")), d.highlights && Object.keys(d.highlights).length > 0) {
                for (const [e, t] of Object.entries(d.highlights)) {
                    const key = this.rescopeUserKey(e, uid);
                    planImport(key, t && "object" == typeof t && !Array.isArray(t) ? { ...t, userId: uid } : t);
                }
                s.push("Highlights");
            }
            if (d.articleHighlights && Object.keys(d.articleHighlights).length > 0) {
                for (const [e, t] of Object.entries(d.articleHighlights)) planImport(e, t);
                s.push("Article Highlights");
            }
            if (d.articleProgress && Object.keys(d.articleProgress).length > 0) {
                for (const [e, t] of Object.entries(d.articleProgress)) planImport(this.rescopeUserKey(e, uid), t);
                s.push("Article Progress");
            }
            d.notes && (getCachedNotesValue() ? restoreNotes(d.notes) : planImport(this.STORAGE_KEYS.notebookStore, d.notes), s.push("Notes"));
            const qbankProgress = d.qbankProgress;
            if (qbankProgress && Object.keys(qbankProgress).length > 0) {
                // rescopeUserKey keeps the session id of every session-scoped
                // key (answers rows, qorder, time). This fallback only rescopes;
                // the Rust import additionally rebuilds answer rows a pre-0.13.8
                // rescope had collapsed (backup.rs recover_collapsed_answer_key).
                for (const [e, t] of Object.entries(qbankProgress)) planImport(this.rescopeUserKey(e, uid), t);
                s.push("QBanks Progress");
            }
            if (d.themePreferences) {
                d.themePreferences.theme && (at.setItem(this.STORAGE_KEYS.theme, d.themePreferences.theme) && at.setItem(this.STORAGE_KEYS.themeLegacy, d.themePreferences.theme) ? s.push("Theme") : Xe.error("Backup import: theme could not be restored", void 0, "DataExportService"));
                d.themePreferences.soundSettings && (planImport(this.STORAGE_KEYS.soundSettings, d.themePreferences.soundSettings),
                planImport(this.STORAGE_KEYS.soundSettingsLegacy, d.themePreferences.soundSettings), s.push("Sound Settings"));
            }
            if (d.userFlashcards && Array.isArray(d.userFlashcards) && d.userFlashcards.length > 0 && (planImport(this.STORAGE_KEYS.userFlashcards, d.userFlashcards),
            planImport(this.STORAGE_KEYS.userFlashcardsModern, d.userFlashcards), s.push("User Flashcards")),
            d.userProgressData && (planImport(this.STORAGE_KEYS.userProgressData, d.userProgressData),
            planImport(this.STORAGE_KEYS.userProgressDataModern, d.userProgressData), s.push("User Progress Data")),
            d.flashcardDecks && Array.isArray(d.flashcardDecks) && d.flashcardDecks.length > 0 && (planImport(this.STORAGE_KEYS.flashcardDecks, d.flashcardDecks),
            planImport(this.STORAGE_KEYS.flashcardDecksModern, d.flashcardDecks), s.push("Flashcard Decks")),
            d.dbFlashcardMarks && Object.keys(d.dbFlashcardMarks).length > 0 && (planImport(this.STORAGE_KEYS.dbFlashcardMarks, d.dbFlashcardMarks),
            planImport(this.STORAGE_KEYS.dbFlashcardMarksModern, d.dbFlashcardMarks), s.push("Flashcard Marks")),
            d.questionAttempts && (planImport(this.STORAGE_KEYS.questionAttempts, d.questionAttempts), s.push("Question Attempts")),
            d.diagnosisStats && (planImport(this.STORAGE_KEYS.diagnosisStats, d.diagnosisStats), s.push("Diagnosis Stats")),
            d.gameState && (planImport(this.STORAGE_KEYS.gameState, d.gameState), s.push("Game State")),
            d.userProgress && (planImport(this.STORAGE_KEYS.userProgress, d.userProgress),
            planImport(this.STORAGE_KEYS.userProgressLocal, d.userProgress), s.push("User Progress")),
            d.questionBankProgress) {
                for (const [e, t] of Object.entries(d.questionBankProgress)) planImport(this.rescopeUserKey(e, uid), t);
                try { Hr.invalidate && Hr.invalidate(); Hr.cache && Hr.cache.clear(); } catch (_) {}
                s.push("Question Bank Progress");
            }
            if (d.ccsProgress && "object" == typeof d.ccsProgress && !Array.isArray(d.ccsProgress)) {
                const prefixes = [ He.CCS_PROGRESS, He.CCS_ACTIVE, He.CCS_EXAM ];
                for (const [k, v] of Object.entries(d.ccsProgress)) {
                    if (!prefixes.some(prefix => k === prefix || k.startsWith(prefix + "_"))) continue;
                    // rescopeUserKey does not know the CCS families (its list
                    // is parity-checked against backup.rs); ccs rows carry
                    // <prefix>_<userId>_<bankId>, so rescopeCcsKey moves the
                    // user segment exactly like restoreCCSProgress does.
                    planImport(this.rescopeCcsKey(k, uid), v);
                }
                s.push("CCS Progress");
            }
            if (d.interruptedSessions && (planImport(this.STORAGE_KEYS.interruptedSessions, d.interruptedSessions), s.push("Interrupted Sessions")),
            d.filterPresets && (planImport(this.STORAGE_KEYS.filterPresets, d.filterPresets), s.push("Filter Presets")),
            d.qbankLibraryMap && (planImport(this.STORAGE_KEYS.qbankLibraryMap, d.qbankLibraryMap), s.push("Reference Library Links")),
            d.qbankAppearanceMap && (planImport(this.STORAGE_KEYS.qbankAppearanceMap, d.qbankAppearanceMap), s.push("Session Screen Defaults")),
            d.viewerPreferences) {
                for (const [e, t] of Object.entries(d.viewerPreferences)) planImport(this.rescopeUserKey(e, uid), t);
                s.push("Viewer Preferences");
            }
            // Dispatch. SQLite plan first — one transactional ud_backup_import
            // rounds the lot; any failure (invoke missing, command error)
            // falls back to the per-key merge, which is outcome-identical
            // because the command never partially commits.
            if (sqlitePlan.length) {
                let merged = null;
                try {
                    const apt = window.__TAURI__, invoke = apt && (apt.core?.invoke || apt.invoke);
                    if (invoke) merged = await invoke("ud_backup_import", {
                        entries: sqlitePlan
                    });
                } catch (r) {
                    Xe.warn("Batched backup import failed, falling back to the per-key merge", r, "DataExportService"), merged = null;
                }
                if (merged) UdRepo.applyImportedRows(merged);
                else for (const [, e, t] of sqlitePlan) this.importOrMergeValue(e, t);
            }
            for (const [e, t] of localPlan) this.importOrMergeValue(e, t);
            return d.qbankSessionMaxQuestions && (at.setItem(He.QBANK_SESSION_MAX_QUESTIONS, d.qbankSessionMaxQuestions) ? s.push("Session Question Limit") : Xe.error("Backup import: session question limit NOT saved", void 0, "DataExportService")), d.highlightColorIndex && (at.setItem(He.HIGHLIGHT_COLOR_INDEX, d.highlightColorIndex) ? s.push("Highlight Color") : Xe.error("Backup import: highlight color NOT saved", void 0, "DataExportService")), d.backupReminderEnabled && (at.setItem(He.BACKUP_REMINDER_ENABLED, d.backupReminderEnabled) ? s.push("Backup Reminder") : Xe.error("Backup import: backup reminder NOT saved", void 0, "DataExportService")), Xe.info("Data imported successfully", {
                imported: s
            }, "DataExportService"), {
                success: !0,
                message: `Successfully imported ${s.length} data categories`,
                imported: s
            };
        } catch (t) {
            return Xe.error("Failed to import data", t, "DataExportService"), {
                success: !1,
                message: t instanceof Error ? t.message : "Failed to import data",
                imported: []
            };
        }
    }
    mergeStoreValues(current, incoming) {
        const isObj = (v) => v && "object" == typeof v && !Array.isArray(v);
        if (isObj(current) && isObj(incoming)) {
            const out = { ...current };
            for (const [k, v] of Object.entries(incoming)) {
                out[k] = k in out ? this.mergeStoreValues(out[k], v) : v;
            }
            return out;
        }
        if (Array.isArray(current) && Array.isArray(incoming)) {
            const idOf = (x) => x && "object" == typeof x ? x.id ?? x._id ?? x.cardId : undefined;
            if (current.length && incoming.every((x) => x && "object" == typeof x) && incoming.some((x) => idOf(x) !== undefined)) {
                const m = new Map();
                for (const x of current) m.set(idOf(x), x);
                for (const x of incoming) m.set(idOf(x), x);
                return [ ...m.values() ];
            }
            const seen = new Set(), out = [];
            for (const x of [ ...current, ...incoming ]) {
                const k = JSON.stringify(x);
                seen.has(k) || (seen.add(k), out.push(x));
            }
            return out;
        }
        return incoming;
    }
    importOrMergeValue(e, t) {
        // The generic import/merge path must never write a secret-bearing AI
        // store. MM_ai_settings holds the API key (the export excludes it and
        // Reset Progress preserves it), and the legacy chat/walkthrough stores
        // are dead. A crafted backup can carry one of them under an ordinary
        // progress or viewer key, so refusal happens here, on the key itself.
        if (e === He.AI_SETTINGS || e === He.AI_CHAT_HISTORY || e === He.AI_WALKTHROUGHS) return Xe.warn("Backup import: refused a secret AI store", {
            key: e
        }, "DataExportService"), !1;
        const r = at.getItem(e);
        if (null === r) return at.setItem(e, JSON.stringify(t)) || (Xe.error("Backup import: value NOT saved", {
            key: e
        }, "DataExportService"), !1);
        try {
            if (at.setItem(e, JSON.stringify(this.mergeStoreValues(JSON.parse(r), t)))) return !0;
        } catch {}
        return at.setItem(e, JSON.stringify(t)) || (Xe.error("Backup import: value NOT saved", {
            key: e
        }, "DataExportService"), !1);
    }
    getFlashcardProgress() {
        try {
            // §P2c item 8: the service keeps one row per card; post-lift the
            // rows hold everything the blob once did, so rows go first and
            // the blob read stays only for a card that never lifted.
            const e = getProgressScopeId(), t = `${this.STORAGE_KEYS.flashcardProgressPrefix}${e}`, r = at.getItem(t) || at.getItem(this.STORAGE_KEYS.flashcardProgress);
            const rows = at.entriesWithPrefixParsed(`${CARD_ROW_PREFIX}_${e}_`);
            const cards = {};
            if (rows) {
                for (const [cardId, row] of Object.entries(rows)) {
                    if (row && "object" == typeof row) cards[cardId] = row;
                }
            }
            if (Object.keys(cards).length > 0) return cards;
            return r ? JSON.parse(r) : null;
        } catch {
            return null;
        }
    }
    /**
     * (§P2c follow-up, backup export) Rows for one group, already parsed:
     * the Rust-parsed boot cache first — no JS JSON.parse loop at all —
     * falling back to the raw text snapshot + per-row parse when that group
     * has no parsed cache (web/PWA, boot not finished). Falsy rows and rows
     * that fail to parse are skipped with the same warning the export used
     * before, so the exported shape is unchanged.
     */
    snapshotParsedRows(group, prefix, label) {
        const parsed = UdRepo.snapshotParsed(group, prefix);
        const out = {};
        if (parsed) {
            for (const [s, t] of Object.entries(parsed)) {
                // Only the empties the old raw-text check skipped; a parsed
                // 0/false row is data and stays.
                if (null == t || "" === t) continue;
                if ("string" == typeof t) try {
                    out[s] = JSON.parse(t);
                } catch (r) {
                    Xe.warn(`Failed to export ${label} key: ${s}`, r, "DataExportService");
                } else out[s] = t;
            }
            return out;
        }
        for (const [s, t] of Object.entries(UdRepo.snapshot(group, prefix))) try {
            t && (out[s] = JSON.parse(t));
        } catch (r) {
            Xe.warn(`Failed to export ${label} key: ${s}`, r, "DataExportService");
        }
        return out;
    }
    getArticleProgress() {
        return this.snapshotParsedRows("progress", this.STORAGE_KEYS.articleProgressPrefix, "article progress");
    }
    getAllHighlights() {
        return this.snapshotParsedRows("highlights", this.STORAGE_KEYS.highlightPrefix, "highlight");
    }
    getNotebookData() {
        // notes.db is the source of truth on Tauri; the cache is refreshed
        // after every note mutation and at boot.
        const cached = getCachedNotesValue();
        if (cached) return cached;
        try {
            const e = at.getItem(this.STORAGE_KEYS.notebookStore);
            return e ? JSON.parse(e) : null;
        } catch {
            return null;
        }
    }
    getQbankProgress() {
        // §P2c follow-up: snapshotAllParsed hands back rows already parsed
        // in Rust; a raw string can only come from a group without a parsed
        // cache — parsed here with the old keep-the-raw-text fallback.
        const e = {};
        for (const [s, t] of Object.entries(UdRepo.snapshotAllParsed())) {
            if (!s.startsWith("qbank_") || null == t || "" === t) continue;
            if ("string" == typeof t) try {
                e[s] = JSON.parse(t);
            } catch {
                e[s] = t;
            } else e[s] = t;
        }
        return e;
    }
    getCCSProgress() {
        // CCS rows live in raw localStorage (see ccs-progress.js); collect
        // every ccs_* progress/active/exam row for backup export.
        const e = {}, prefixes = [ He.CCS_PROGRESS, He.CCS_ACTIVE, He.CCS_EXAM ];
        try {
            const store = typeof window !== "undefined" ? window.localStorage : null;
            if (!store) return e;
            for (let i = 0; i < store.length; i += 1) {
                const key = store.key(i);
                if (!key || !prefixes.some(prefix => key === prefix || key.startsWith(prefix + "_"))) continue;
                const raw = store.getItem(key);
                if (null == raw || "" === raw) continue;
                try {
                    e[key] = JSON.parse(raw);
                } catch {
                    e[key] = raw;
                }
            }
        } catch (t) {
            Xe.warn("Failed to export CCS progress", t, "DataExportService");
        }
        return e;
    }
    getSoundSettings() {
        try {
            const e = at.getItem(this.STORAGE_KEYS.soundSettings) || at.getItem(this.STORAGE_KEYS.soundSettingsLegacy);
            return e ? JSON.parse(e) : null;
        } catch {
            return null;
        }
    }
    /** One localStorage JSON object, or null when absent/corrupt/not an object. */
    getJsonStore(e) {
        const t = at.getJSON(e, null);
        return t && "object" == typeof t && !Array.isArray(t) ? t : null;
    }
    /**
     * The non-secret AI stores a backup carries: prompt overrides
     * (MM_ai_prompts) and per-bank AI preferences (MM_qbank_ai_map).
     * MM_ai_settings is deliberately absent - it holds the API key.
     */
    getAiBackupExtras() {
        const e = {}, t = this.getJsonStore(He.AI_PROMPTS), r = this.getJsonStore(He.QBANK_AI_MAP);
        return t && (e.aiPrompts = t), r && (e.qbankAiMap = r), e;
    }
    /** Write one restored AI store: a plain JSON object, or skipped. */
    restoreJsonStore(e, t) {
        if (!t || "object" != typeof t || Array.isArray(t)) return !1;
        try {
            return at.setJSON(e, t) !== !1;
        } catch (r) {
            return Xe.warn(`Backup import: skipped malformed ${e}`, r, "DataExportService"), !1;
        }
    }
    /**
     * Restore the AI stores a backup carries. MM_ai_settings, the API key and
     * the dead walkthrough/chat keys are never written, even when an old
     * backup contains them. Malformed values are skipped, never thrown.
     */
    restoreAiBackupExtras(e) {
        if (!e || "object" != typeof e || Array.isArray(e)) return;
        this.restoreJsonStore(He.AI_PROMPTS, e.aiPrompts), this.restoreJsonStore(He.QBANK_AI_MAP, e.qbankAiMap);
    }
    /**
     * Merge the AI extras into a Rust-built backup document. ud_backup_export
     * serializes a fixed field list and ignores unknown `extras`, so these two
     * plain-localStorage stores would otherwise be missing from every Tauri
     * backup. The document is parsed and re-serialized as a whole; AI stores
     * live beside the Rust groups, never inside them.
     */
    injectAiExtras(text) {
        if ("string" != typeof text || !text) return text;
        try {
            const doc = JSON.parse(text);
            if (!doc || "object" != typeof doc || Array.isArray(doc)) return text;
            const extras = typeof this.getAiBackupExtras === "function" ? this.getAiBackupExtras() : {};
            const ccsProgress = typeof this.getCCSProgress === "function" ? this.getCCSProgress() : null;
            const hasCcs = !!ccsProgress && Object.keys(ccsProgress).length > 0;
            if (!Object.keys(extras).length && !hasCcs) return text;
            // AI stores live beside the Rust groups, never inside them.
            const data = doc.data && "object" == typeof doc.data && !Array.isArray(doc.data) ? doc.data : (doc.data = {});
            if (extras.aiPrompts && !("aiPrompts" in data)) data.aiPrompts = extras.aiPrompts;
            if (extras.qbankAiMap && !("qbankAiMap" in data)) data.qbankAiMap = extras.qbankAiMap;
            // CCS rows are raw-localStorage data, so the Rust export cannot
            // reach them; merge them beside the AI stores.
            if (hasCcs && !("ccsProgress" in data)) data.ccsProgress = ccsProgress;
            return JSON.stringify(doc);
        } catch (err) {
            Xe.warn("Backup export: AI extras not added", err, "DataExportService");
            return text;
        }
    }
    /**
     * Read the AI extras back out of a backup document. ud_backup_import_json
     * ignores unknown keys, so this runs after it. The document is only parsed
     * when one of the markers is present - a backup without AI data is never
     * materialized as a renderer object tree.
     */
    restoreAiExtrasFromText(e) {
        if ("string" != typeof e || !e) return;
        if (!e.includes('"aiPrompts":') && !e.includes('"qbankAiMap":') && !e.includes('"ccsProgress":')) return;
        try {
            const t = JSON.parse(e);
            this.restoreAiBackupExtras(t && t.data);
            this.restoreCCSProgress(t && t.data && t.data.ccsProgress);
        } catch (t) {
            Xe.warn("Backup import: skipped unreadable AI extras", t, "DataExportService");
        }
    }
    /**
     * Merge a backup's optional ccsProgress bag (raw-localStorage CCS rows).
     * Missing bag is a no-op; old backups restore unchanged.
     */
    restoreCCSProgress(ccsProgress) {
        if (!ccsProgress || "object" != typeof ccsProgress || Array.isArray(ccsProgress)) return !1;
        const uid = at.getItem(He.USER_ID) || at.getItem(He.USER_ID_LEGACY) || "anonymous";
        const prefixes = [ He.CCS_PROGRESS, He.CCS_ACTIVE, He.CCS_EXAM ];
        let restored = 0;
        for (const [key, value] of Object.entries(ccsProgress)) {
            if (!prefixes.some(prefix => key === prefix || key.startsWith(prefix + "_"))) continue;
            if (this.importOrMergeValue(this.rescopeCcsKey(key, uid), value)) restored += 1;
        }
        return restored > 0;
    }
    /**
     * CCS rows are scoped <prefix>_<userId>_<bankId>: replace the user
     * segment, keep the bank id (and the case id after ROW_SEP).
     */
    rescopeCcsKey(key, uid) {
        const prefixes = [ He.CCS_PROGRESS, He.CCS_ACTIVE, He.CCS_EXAM ];
        for (const prefix of prefixes) {
            if (!key.startsWith(prefix + "_")) continue;
            const rest = key.slice(prefix.length + 1); // <userId>_<bankId...>
            const cut = rest.indexOf("_");
            if (cut === -1) return `${prefix}_${uid}`;
            return `${prefix}_${uid}${rest.slice(cut)}`;
        }
        return key;
    }
    getAllArticleHighlights() {
        return this.snapshotParsedRows("highlights", this.STORAGE_KEYS.articleHighlightPrefix, "article highlight");
    }
    getUserFlashcards() {
        try {
            const e = at.getItem(this.STORAGE_KEYS.userFlashcardsModern) || at.getItem(this.STORAGE_KEYS.userFlashcards);
            return e ? JSON.parse(e) : null;
        } catch {
            return null;
        }
    }
    getFlashcardDecks() {
        try {
            const e = at.getItem(this.STORAGE_KEYS.flashcardDecksModern) || at.getItem(this.STORAGE_KEYS.flashcardDecks);
            return e ? JSON.parse(e) : null;
        } catch {
            return null;
        }
    }
    getDbFlashcardMarks() {
        try {
            const e = at.getItem(this.STORAGE_KEYS.dbFlashcardMarksModern) || at.getItem(this.STORAGE_KEYS.dbFlashcardMarks);
            return e ? JSON.parse(e) : null;
        } catch {
            return null;
        }
    }
    getUserProgressData() {
        try {
            const e = at.getItem(this.STORAGE_KEYS.userProgressDataModern) || at.getItem(this.STORAGE_KEYS.userProgressData);
            return e ? JSON.parse(e) : null;
        } catch {
            return null;
        }
    }
    getQuestionAttempts() {
        try {
            const e = at.getItem(this.STORAGE_KEYS.questionAttempts);
            return e ? JSON.parse(e) : null;
        } catch {
            return null;
        }
    }
    getDiagnosisStats() {
        try {
            const e = at.getItem(this.STORAGE_KEYS.diagnosisStats);
            return e ? JSON.parse(e) : null;
        } catch {
            return null;
        }
    }
    getGameState() {
        try {
            const e = at.getItem(this.STORAGE_KEYS.gameState);
            return e ? JSON.parse(e) : null;
        } catch {
            return null;
        }
    }
    getUserProgress() {
        try {
            const e = at.getItem(this.STORAGE_KEYS.userProgress) || at.getItem(this.STORAGE_KEYS.userProgressLocal);
            return e ? JSON.parse(e) : null;
        } catch {
            return null;
        }
    }
    getQuestionBankProgress() {
        try {
            const e = at.getItem(this.STORAGE_KEYS.questionBankProgress);
            if (e) {
                const t = JSON.parse(e);
                return t && "object" == typeof t && !Array.isArray(t) && (void 0 !== t.banks || void 0 !== t.version) ? { "qbank_progress": t } : t;
            }
            const t = {};
            // §P2c follow-up: parsed boot cache first; the raw snapshot +
            // per-row JSON.parse stays for a group without one. A row that
            // fails to parse still throws to the outer catch (return null),
            // exactly as the old loop did.
            const parsed = UdRepo.snapshotParsed("progress", "qbank_progress");
            for (const [e, r] of Object.entries(parsed || UdRepo.snapshot("progress", "qbank_progress"))) {
                if (null == r || "" === r) continue;
                t[e] = "string" == typeof r ? JSON.parse(r) : r;
            }
            return Object.keys(t).length > 0 ? t : null;
        } catch {
            return null;
        }
    }
    getInterruptedSessions() {
        try {
            const e = at.getItem(this.STORAGE_KEYS.interruptedSessions);
            return e ? JSON.parse(e) : null;
        } catch {
            return null;
        }
    }
    getFilterPresets() {
        try {
            const e = at.getItem(this.STORAGE_KEYS.filterPresets);
            return e ? JSON.parse(e) : null;
        } catch {
            return null;
        }
    }
    getQbankLibraryMap() {
        try {
            const e = at.getItem(this.STORAGE_KEYS.qbankLibraryMap);
            return e ? JSON.parse(e) : null;
        } catch {
            return null;
        }
    }
    getQbankAppearanceMap() {
        try {
            const e = at.getItem(this.STORAGE_KEYS.qbankAppearanceMap);
            return e ? JSON.parse(e) : null;
        } catch {
            return null;
        }
    }
    getViewerPreferences() {
        const e = {};
        for (let r = 0; r < localStorage.length; r++) {
            const s = localStorage.key(r);
            if (s && s.startsWith(this.STORAGE_KEYS.viewerPrefPrefix)) try {
                const t = at.getItem(s);
                t && (e[s] = JSON.parse(t));
            } catch (t) {
                Xe.warn(`Failed to export viewer preference key: ${s}`, t, "DataExportService");
            }
        }
        return Object.keys(e).length > 0 ? e : null;
    }
    getCurrentUserId() {
        try {
            const e = at.getItem(He.USER_ID) || at.getItem(He.USER_ID_LEGACY);
            if (e && "anonymous" !== e) return e;
            const t = at.getItem(He.USER_DATA) || at.getItem("MM_user_data");
            if (t) {
                const e = JSON.parse(t);
                if (e?.id) return e.id;
            }
            const r = at.getItem("mingming_token");
            if (!r) return null;
            const s = r.split(".");
            if (3 !== s.length) return null;
            const a = JSON.parse(atob(s[1]));
            return a.user_id || a.sub || null;
        } catch {
            return null;
        }
    }
    rescopeUserKey(e, t) {
        const r = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
        // Known prefix families FIRST: their first "_"-separated segment is
        // the user id, so everything behind it survives — including the
        // session uuid in qbank_answers_cache_<uid>_<sessionUuid>__<questionId>,
        // qbank_session_qorder_<uid>_<sessionUuid> and
        // qbank_session_time_<uid>_<sessionUuid>. The uuid rule used to run
        // first and rewrote the SESSION id, collapsing every session onto
        // "<uid>_<uid>" — the import wrote rows no per-session read could find,
        // so restored sessions came back with no answer history.
        const i = [ "qbank_session_cache_", "qbank_answers_cache_", "qbank_active_sessions_", "qbank_progress_cache_", "qbank_stats_cache_", "qbank_pending_answers_", "qbank_pending_progress_", "qbank_session_qorder_", "qbank_session_time_", "usmle_exam_state_", "qbank_progress_", "qbank_scoped_migration_done_", "qbank_session_epc_impact_cache_", "qbank_subject_stats_", "highlight_v1_", "articleProgress_" ];
        for (const a of i) if (e.startsWith(a)) {
            const r = e.slice(a.length), s = r.indexOf("_");
            return -1 === s ? a + t : a + t + r.slice(s);
        }
        // Outside those families the first uuid in the key IS the owner.
        if (r.test(e)) return e.replace(r, t);
        if (e.startsWith("qbank_")) {
            const r = e.slice("qbank_".length), s = r.indexOf("_");
            return s > 0 ? "qbank_" + t + r.slice(s) : "qbank_" + t;
        }
        return e;
    }
    getDataSummary() {
        try {
            const e = this.getFlashcardProgress(), t = this.getAllHighlights(), r = this.getNotebookData(), a = this.getQbankProgress();
            return {
                articleCount: 0,
                flashcardCount: e ? Object.keys(e).length : 0,
                highlightCount: Object.keys(t).length,
                noteCount: r && "object" == typeof r && "notes" in r ? r.notes.length : 0,
                qbankSessionCount: Object.keys(a).length
            };
        } catch {
            return {
                articleCount: 0,
                flashcardCount: 0,
                highlightCount: 0,
                noteCount: 0,
                hasStreakData: !1,
                qbankSessionCount: 0
            };
        }
    }
};

function useWhatsNewGate() {
    const [e, t] = s.useState(!1), [r, n] = s.useState(!1), [o, i] = s.useState(!1);
    s.useEffect(() => {
        const check = () => {
            if ("false" === at.getItem(He.BACKUP_REMINDER_ENABLED)) return;
            const last = at.getItem(He.BACKUP_REMINDER_LAST_SHOWN);
            last && Date.now() - new Date(last).getTime() < 6048e5 || t(!0);
        };
        const timer = setTimeout(check, 3e3);
        // The app can stay open for days: re-check hourly and on focus so the
        // week-old reminder is not missed until the next restart.
        const interval = setInterval(check, 36e5);
        const onFocus = () => check();
        const onVisible = () => {
            "visible" === document.visibilityState && check();
        };
        window.addEventListener("focus", onFocus);
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            clearTimeout(timer);
            clearInterval(interval);
            window.removeEventListener("focus", onFocus);
            document.removeEventListener("visibilitychange", onVisible);
        };
    }, []);
    const c = s.useCallback(() => {
        at.setItem(He.BACKUP_REMINDER_LAST_SHOWN, (new Date).toISOString()), t(!1); // best-effort UI preference
    }, []), l = s.useCallback(async () => {
        n(!0);
        try {
            await dataExportService.downloadExport(), i(!0), at.setItem(He.BACKUP_REMINDER_LAST_SHOWN, (new Date).toISOString()), // best-effort UI preference
            setTimeout(() => t(!1), 1500);
        } catch {
            c();
        } finally {
            n(!1);
        }
    }, [ c ]);
    return e ? a.jsx(DialogRoot, {
        open: e,
        onOpenChange: e => !e && c(),
        children: a.jsx(DialogContent, {
            className: "bg-[var(--bg-secondary)] border border-[var(--accent-primary)]/20 rounded-2xl shadow-lift animate-modal-in\r\n          left-3 right-3 bottom-3 top-auto w-auto\r\n          translate-x-0 translate-y-0\r\n          sm:left-[50%] sm:right-auto sm:bottom-auto sm:top-[50%] sm:w-full\r\n          sm:translate-x-[-50%] sm:translate-y-[-50%] sm:max-w-md\r\n          max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-4rem)]\r\n          overflow-y-auto overscroll-contain overflow-x-hidden\r\n          p-0",
            showCloseButton: !1,
            children: a.jsxs("div", {
                className: "p-4 sm:p-6",
                children: [ a.jsx(DialogHeader, {
                    children: a.jsxs("div", {
                        className: "flex items-start gap-3 sm:gap-4",
                        children: [ a.jsx("div", {
                            className: "flex h-10 w-10 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-blue-500/20 to-blue-400/5 text-blue-400",
                            children: a.jsx(Me, {
                                className: "h-5 w-5 sm:h-6 sm:w-6"
                            })
                        }), a.jsxs("div", {
                            className: "min-w-0 text-left flex-1",
                            children: [ a.jsx(DialogTitle, {
                                className: "text-lg sm:text-xl font-bold text-[var(--text-primary)]",
                                children: "Weekly Backup Reminder"
                            }), a.jsx(DialogDescription, {
                                className: "text-xs sm:text-sm mt-1 sm:mt-1.5 leading-snug text-[var(--text-secondary)]",
                                children: "It's been a week since your last backup. Keep your progress safe by exporting a copy now."
                            }) ]
                        }) ]
                    })
                }), a.jsx("div", {
                    className: "rounded-xl border border-[var(--border-color)]/50 bg-[var(--bg-tertiary)] p-3 sm:p-4 text-xs sm:text-sm leading-relaxed my-3 sm:my-4 break-words",
                    children: a.jsx("p", {
                        className: "text-[var(--text-secondary)]",
                        children: "Your progress, highlights, notes, flashcards, and settings will be saved to a single JSON file you can import later on any device."
                    })
                }), a.jsxs(DialogFooter, {
                    className: "mt-2 sm:mt-4 flex-col gap-2.5",
                    children: [ o ? a.jsxs("div", {
                        className: "w-full py-3 flex items-center justify-center gap-2 text-sm font-semibold text-emerald-400",
                        children: [ a.jsx(Re, {
                            className: "w-5 h-5"
                        }), "Backup downloaded!" ]
                    }) : a.jsx("button", {
                        onClick: l,
                        disabled: r,
                        className: "w-full flex items-center justify-center gap-2 bg-[var(--accent-primary)] text-white font-bold py-3 rounded-xl hover:bg-[var(--accent-primary-hover)] transition-all duration-200 hover:shadow-soft-lg hover:-translate-y-[1px] active:translate-y-0 disabled:opacity-60 disabled:pointer-events-none text-sm sm:text-base",
                        children: r ? a.jsxs(a.Fragment, {
                            children: [ a.jsx("div", {
                                className: "w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"
                            }), "Exporting..." ]
                        }) : a.jsxs(a.Fragment, {
                            children: [ a.jsx(be, {
                                className: "w-4 h-4"
                            }), "Export Backup Now" ]
                        })
                    }), a.jsx("button", {
                        onClick: c,
                        className: "w-full py-3 rounded-xl text-sm font-medium bg-[var(--bg-tertiary)] text-[var(--text-secondary)] border border-[var(--border-color)]/50 hover:bg-[var(--bg-tertiary)]/80 hover:text-[var(--text-primary)] transition-all duration-200",
                        children: "Remind Me Next Week"
                    }) ]
                }) ]
            })
        })
    }) : null;
}

function parseVersionString(e) {
    if (!e) return null;
    const t = e.match(/\d+(?:\.\d+)+/);
    return t ? t[0] : null;
}

function useIndexedDBMigration() {
    // Was: dynamic-import of IndexedDBMigrationService.js (Electron-only
    // IndexedDB→disk migration) on mount. Electron and the download pipeline
    // are gone; the hook keeps its rendering duties only.
    const i = (() => {
        const getInitialGameMode = () => {
            if (typeof window === "undefined") return NAV_MODES.Home;
            const path = window.location.pathname;
            if (path === "/qbanks" || path === "/qbanks/") return NAV_MODES.Qbanks;
            if (path === "/ccs" || path === "/ccs/") return NAV_MODES.CCS;
            if (path === "/libraries" || path === "/libraries/") return NAV_MODES.ArticleReview;
            if (path === "/flashcards" || path === "/flashcards/") return NAV_MODES.Flashcards;
            if (path === "/notebook" || path === "/notebook/") return NAV_MODES.Notebook;
            if (path === "/resources" || path === "/resources/") return NAV_MODES.ResourceManagement;
            if (path === "/profile" || path === "/profile/") return NAV_MODES.Profile;
            if (path === "/session-setup" || path === "/session-setup/") return NAV_MODES.SessionSetup;
            return NAV_MODES.Home;
        };
        const [e, t] = s.useState({
            gameMode: getInitialGameMode(),
            setupMode: null,
            filterOptions: null,
            sessionMode: "random",
            returningFromSession: !1
        }), {navigateTo: r, goBack: a, canGoBack: n, getPreviousMode: o, clearHistory: i} = ((e = NAV_MODES.Home) => {
            const [t, r] = s.useState([ {
                gameMode: e,
                timestamp: Date.now()
            } ]), a = s.useRef(t), n = s.useCallback(e => {
                a.current = e, r(e);
            }, []), o = s.useCallback((e, t) => {
                const r = a.current[a.current.length - 1];
                if (r && r.gameMode === e) return;
                const s = {
                    gameMode: e,
                    timestamp: Date.now(),
                    metadata: t
                };
                n([ ...a.current, s ]);
            }, [ n ]), i = s.useCallback((e, t) => {
                const r = {
                    gameMode: e,
                    timestamp: Date.now(),
                    metadata: t
                }, s = [ ...a.current.slice(0, -1), r ];
                n(s);
            }, [ n ]), c = s.useCallback(() => a.current.length > 1, []), l = s.useCallback(() => a.current.length < 2 ? null : a.current[a.current.length - 2].gameMode, []);
            return {
                history: t,
                navigateTo: o,
                goBack: s.useCallback(() => {
                    if (a.current.length <= 1) return !1;
                    const e = a.current.slice(0, -1);
                    return n(e), !0;
                }, [ n ]),
                canGoBack: c,
                getPreviousMode: l,
                clearHistory: s.useCallback(() => {
                    n([ {
                        gameMode: e,
                        timestamp: Date.now()
                    } ]);
                }, [ e, n ]),
                replace: i
            };
        })(NAV_MODES.Home), c = s.useCallback(e => {
            t(t => ({
                ...t,
                gameMode: e
            })), r(e);
        }, [ r ]), l = s.useCallback(e => {
            e === NAV_MODES.ArticleReview ? (t({
                gameMode: NAV_MODES.ArticleReview,
                setupMode: null,
                filterOptions: null,
                sessionMode: "random",
                returningFromSession: !1
            }), r(NAV_MODES.ArticleReview)) : e === NAV_MODES.Qbanks ? (t({
                gameMode: NAV_MODES.Qbanks,
                setupMode: null,
                filterOptions: null,
                sessionMode: "random",
                returningFromSession: !1
            }), r(NAV_MODES.Qbanks)) : e === NAV_MODES.CCS ? (t({
                gameMode: NAV_MODES.CCS,
                setupMode: null,
                filterOptions: null,
                sessionMode: "random",
                returningFromSession: !1
            }), r(NAV_MODES.CCS)) : e === NAV_MODES.Flashcards ? (t({
                gameMode: NAV_MODES.Flashcards,
                setupMode: null,
                filterOptions: null,
                sessionMode: "random",
                returningFromSession: !1
            }), r(NAV_MODES.Flashcards)) : e === NAV_MODES.Notebook ? (t({
                gameMode: NAV_MODES.Notebook,
                setupMode: null,
                filterOptions: null,
                sessionMode: "random",
                returningFromSession: !1
            }), r(NAV_MODES.Notebook)) : e === NAV_MODES.ResourceManagement ? (t({
                gameMode: NAV_MODES.ResourceManagement,
                setupMode: null,
                filterOptions: null,
                sessionMode: "random",
                returningFromSession: !1
            }), r(NAV_MODES.ResourceManagement)) : (t({
                gameMode: NAV_MODES.SessionSetup,
                setupMode: e,
                filterOptions: null,
                sessionMode: "random",
                returningFromSession: !1
            }), r(NAV_MODES.SessionSetup));
        }, [ r ]), d = s.useCallback((s, a = "random") => {
            const n = NAV_MODES.ArticleReview;
            t(e => ({
                ...e,
                gameMode: n,
                filterOptions: s,
                sessionMode: a
            })), r(n);
        }, [ e.setupMode, r ]), u = s.useCallback(() => {
            t({
                gameMode: NAV_MODES.Home,
                setupMode: null,
                filterOptions: null,
                sessionMode: "random",
                returningFromSession: !1
            }), i(), r(NAV_MODES.Home);
        }, [ i, r ]), m = s.useCallback(() => {
            t(e => ({
                ...e,
                gameMode: NAV_MODES.SessionSetup,
                returningFromSession: !1
            })), r(NAV_MODES.SessionSetup);
        }, [ r ]), h = s.useCallback(() => {
            if (n()) {
                const e = o();
                if (null !== e) return t(t => ({
                    ...t,
                    gameMode: e
                })), a(), !0;
            }
            return !1;
        }, [ n, o, a ]);
        // Desktop Alt+← back: the shell sits at the bottom of the back stack.
        // A mounted session/reader subscribes later and wins (onAppBack).
        s.useEffect(() => onAppBack(h), [ h ]);
        return {
            ...e,
            gameMode: e.gameMode,
            setGameMode: c,
            handleStartSetup: l,
            handleStartSession: d,
            handleSessionEnd: u,
            handleReturnToSetup: m,
            canGoBack: n,
            handleBackNavigation: h,
            getPreviousMode: o
        };
    })(), c = (() => {
        const [e, t] = s.useState(!1);
        return {
            isVisible: e,
            toggle: () => t(e => !e),
            DevToolsComponent: no
        };
    })();
    s.useEffect(() => {
        if (!w.isNativePlatform()) return;
        const e = async () => {
            try {
                await ke.hide({
                    animation: Ce.Fade
                }), await ke.setOverlaysWebView({
                    overlay: !0
                });
                const e = isDarkTheme(document.documentElement.getAttribute("data-theme") || DEFAULT_APP_THEME);
                await ke.setStyle({
                    style: e ? Ae.Dark : Ae.Light
                });
            } catch (e) {
                Xe.warn("useMoviPortalleOptimizations", "Status bar configuration failed");
            }
        };
        (async () => {
            try {
                await Ie.setResizeMode({
                    mode: Ee.Native
                }), await Ie.setAccessoryBarVisible({
                    isVisible: !0
                }), await Ie.setScroll({
                    isDisabled: !1
                });
            } catch (e) {
                Xe.warn("useMoviPortalleOptimizations", "Keyboard configuration failed");
            }
        })(), e();
        const t = new MutationObserver(() => {
            e();
        });
        return t.observe(document.documentElement, {
            attributes: !0,
            attributeFilter: [ "data-theme" ]
        }), () => {
            t.disconnect();
        };
    }, []), useNativePerformanceHook(), (e => {
        const r = s.useRef(e);
        s.useEffect(() => {
            if (w.isNativePlatform() && r.current !== e) {
                Xe.debug("Page transition", {
                    from: r.current,
                    to: e
                }, "useSmoothTransitions");
                window.scrollTo({
                    top: 0,
                    behavior: "smooth"
                }), r.current = e;
            }
        }, [ e, t ]);
    })(i.gameMode.toString());
    const [m, h] = s.useState(!1), [p, g] = s.useState(!1), [v, b] = s.useState("profile"), [chromeHidden, setChromeHidden] = s.useState(!1);
    // Deep link to a Settings tab from anywhere in the app ("Open Preferences"
    // on a session with no linked reference library, etc.).
    s.useEffect(() => {
        const openSettingsTab = event => {
            const tab = event && event.detail && event.detail.tab;
            "string" == typeof tab && b(tab), i.setGameMode(NAV_MODES.Profile);
        };
        window.addEventListener("mm-open-settings", openSettingsTab);
        return () => window.removeEventListener("mm-open-settings", openSettingsTab);
    }, [ i.setGameMode ]);
    s.useEffect(() => {
        i.gameMode !== NAV_MODES.Flashcards && h(!1);
    }, [ i.gameMode ]), s.useEffect(() => {
        g(!1);
    }, [ i.gameMode ]);
    const [S, _] = s.useState(() => at.getItem(He.THEME) || DEFAULT_APP_THEME), {devMode: x} = function(e) {
        const [t, r] = s.useState(!1), [a, n] = s.useState(!1);
        return s.useEffect(() => {
            const t = new URLSearchParams(window.location.search);
            "true" === t.get("dev") && r(!0);
            const s = t.get("mode"), a = t.get("oobCode");
            if (s && a) return void n(!0);
            const o = t.get("payment_success"), i = t.get("payment_cancel");
            "true" !== o && "true" !== i || (window.history.replaceState({}, document.title, window.location.pathname), 
            e(NAV_MODES.Home));
        }, [ e ]), s.useEffect(() => {
            (async () => {
                try {
                    Xe.debug("Initializing database services", {}, "useAppInitialization"), await async function() {
                        try {
                            const {localStorageService: e} = await I(async () => {
                                const {localStorageService: e} = await Promise.resolve().then(() => localStorageServiceModule);
                                return {
                                    localStorageService: e
                                };
                            }, void 0, import.meta.url), {logger: t} = await I(async () => {
                                const {logger: e} = await Promise.resolve().then(() => loggerModule);
                                return {
                                    logger: e
                                };
                            }, void 0, import.meta.url);
                            await e.initialize();
                        } catch (e) {
                            const {logger: t} = await I(async () => {
                                const {logger: e} = await Promise.resolve().then(() => loggerModule);
                                return {
                                    logger: e
                                };
                            }, void 0, import.meta.url);
                            t.error("Failed to initialize core services", {
                                error: e
                            }), t.warn("Continuing without full service initialization");
                        }
                    }(), Xe.debug("Database services initialized", {}, "useAppInitialization");
                } catch (e) {
                    Xe.error("Failed to initialize database services", e, "useAppInitialization"), tt(e, "database_service_init", {
                        severity: "medium"
                    });
                }
            })();
        }, []), {
            devMode: t,
            setDevMode: r,
            showOfflineIdentityActionHandler: a,
            setShowOfflineIdentityActionHandler: n
        };
    }(i.setGameMode), C = (e => {
        const [t, r] = s.useState(defaultUserProgress), [a, n] = s.useState(!0), d = s.useRef(0), m = s.useCallback(async t => {
            r(t);
            try {
                const r = {
                    score: t.score,
                    unlocked_themes: t.unlockedThemes,
                    completed_case_ids: t.completedCaseIds,
                    last_played_date: t.lastLogin,
                    champion_title: t.championTitle,
                };
            } catch (s) {
                Xe.error("Failed to save progress locally", s, "useGameLogic");
            }
        }, [ e ]), h = s.useCallback((e, t, s) => {
            const o = { ...e };
            return r(o), s?.skipSave || m(o), o;
        }, [ m, r ]);
        s.useEffect(() => {
            const e = e => {
                const {score: s} = e.detail;
                Xe.info("GameLogic received progress update", {
                    score: s
                }, "useGameLogic"), r(e => ({
                    ...e,
                    score: void 0 !== s ? s : e.score
                }));
            };
            return window.addEventListener("userProgressUpdated", e), () => {
                window.removeEventListener("userProgressUpdated", e);
            };
        }, []), s.useEffect(() => {
            (async () => {
                if (!e) return at.removeItem("userProgressData"), r(defaultUserProgress), void n(!1);
                try {
                    n(!0);
                    let s = at.getItem("userProgressData");
                    if (s) try {
                        const t = JSON.parse(s), a = {
                            ...defaultUserProgress,
                            score: t.score || 0,
                            unlockedThemes: Yo(t.unlockedThemes, defaultUserProgress.unlockedThemes),
                            completedCaseIds: Yo(t.completedCaseIds, defaultUserProgress.completedCaseIds),
                            championTitle: t.champion_title || defaultUserProgress.championTitle,
                            lastLogin: (new Date).toISOString()
                        };
                        return r(a), n(!1);
                    } catch (t) {
                        Xe.error("Error parsing stored progress data", t, "useGameLogic"), at.removeItem("userProgressData"); // best-effort cleanup of corrupt data
                    }
                    r(defaultUserProgress), n(!1);
                } catch (s) {
                    Xe.error("Error in loadUserProgress", s, "useGameLogic"), r(defaultUserProgress);
                } finally {
                    n(!1);
                }
            })();
        }, [ e ])
        const p = s.useCallback(async (s, a, n, o, i, c) => {
            const b = "anonymous";
            const x = {
                ...t,
                lastActivityDate: (new Date).toISOString(),
                lastLogin: (new Date).toISOString()
            };
            try {
                at.removeItem("analytics_cache"), at.removeItem("analytics_cache_timestamp"), at.removeItem("realtime_insights_cache"), // best-effort cache
                at.removeItem("realtime_insights_cache_timestamp"); // best-effort cache
            } catch (E) {
                Xe.warn("useGameLogic", "Failed to clear analytics cache");
            }
            const I = h(x, void 0, {
                skipSave: !0
            });
            return m(I), {
                scoreGained: 0
            };
        }, [ t, h, e, r, m ]), g = s.useCallback(async (r, s, a, n, o = !1) => {
            const c = a > 0 && 0 === s, l = t.completedCaseIds.includes(n);
            let u = 0;
            if (!o) {
                u = r * (l ? 10 : 20);
            }
            const y = "anonymous";
            const w = {
                ...t,
                score: t.score + u,
                lastActivityDate: o ? t.lastActivityDate : (new Date).toISOString(),
                completedCaseIds: c && !o ? [ ...new Set([ ...t.completedCaseIds, n ]) ] : t.completedCaseIds,
                lastLogin: (new Date).toISOString()
            }, v = h(w, void 0, {
                skipSave: o
            });
            if (!o) try {
                await m(v);
            } catch (b) {
                Xe.error("Failed to save state", b, "useGameLogic");
            }
        }, [ t, h, e, m ]), f = s.useCallback(async (s, a, n) => {
            if (d.current = 0, 0 === s.length) return 0;
            let o = 0, i = 0, c = 0, l = 0;
            const u = [], p = [];
            for (const e of s) {
                const {caseId: r, correct: s, incorrect: a, totalQuestions: n, isPerfect: m, isSolved: h} = e;
                p.push(r);
                const g = void 0 !== h ? h : t.completedCaseIds.includes(r);
                o += s, i += a, l++, m && !g && (u.push(r), c++), m && d.current++;
            }
            const y = "anonymous";
            const v = [ ...new Set([ ...t.completedCaseIds, ...u ]) ], S = {
                ...t,
                lastActivityDate: (new Date).toISOString(),
                completedCaseIds: v,
                lastLogin: (new Date).toISOString()
            };
            let x = 0, I = S;
            if (a) {
                x = a.score;
                const e = {
                    ...S,
                    score: t.score + x + 0
                };
                m(e), I = e;
            } else m(S);
            const E = h(I, void 0, {
                skipSave: !0
            });
            try {
                at.removeItem("analytics_cache"), at.removeItem("analytics_cache_timestamp"), at.removeItem("realtime_insights_cache"), // best-effort cache
                at.removeItem("realtime_insights_cache_timestamp"); // best-effort cache
            } catch (k) {
                Xe.warn("useGameLogic", "Failed to clear analytics cache");
            }
            if (!e) return await m(E), {
                score: 0
            };
            try {
                await m(E);
                return {
                    score: x
                };
            } catch (k) {
                return Xe.error("Failed to record session", k, "useGameLogic"), await m(E), {
                    score: 0
                };
            }
            return 0;
        }, [ t, h, e, r, m ]), y = s.useCallback(async (r, s, a, n, o, i) => {
            const y = "anonymous";
            const w = t.qbankStats || {
                totalCorrect: 0,
                totalIncorrect: 0,
                totalOmitted: 0,
                totalSessions: 0,
                totalScore: 0
            }, v = {
                ...t,
                lastActivityDate: (new Date).toISOString(),
                qbankStats: {
                    totalCorrect: w.totalCorrect + r,
                    totalIncorrect: w.totalIncorrect + s,
                    totalOmitted: w.totalOmitted + a,
                    totalSessions: w.totalSessions + 1,
                    totalScore: w.totalScore
                },
                lastLogin: (new Date).toISOString()
            };
            const b = h(v, void 0, {});
            try {
                await m(b);
            } catch (_) {
                Xe.error("Failed to save qbank session stats", _, "useGameLogic");
            }
            if (e) try {
                sessionServiceInstance.getInstance().recordSession({
                    mode: "qbank",
                    correct_answers: r,
                    incorrect_answers: s,
                    total_answers: n,
                    session_time_seconds: o,
                    calculatedScore: 0,
                    questionData: {
                        bankId: i,
                        omitted: a
                    }
                }).catch(e => {
                    Xe.error("Failed to record qbank session to backend", e, "useGameLogic");
                });
            } catch (_) {
                Xe.error("Failed to record qbank session", _, "useGameLogic");
            }
            return {
                scoreGained: 0
            };
        }, [ t, h, e, m ]), w = s.useCallback(async (r, s, a, n) => {
            const g = "anonymous";
            const f = t.flashcardStudyStats || {
                totalCardsStudied: 0,
                totalCardsReviewed: 0,
                totalSessions: 0,
                totalScore: 0
            }, y = {
                ...t,
                lastActivityDate: (new Date).toISOString(),
                flashcardStudyStats: {
                    totalCardsStudied: f.totalCardsStudied + r,
                    totalCardsReviewed: f.totalCardsReviewed + s,
                    totalSessions: f.totalSessions + 1,
                    totalScore: f.totalScore
                },
                lastLogin: (new Date).toISOString()
            }, w = h(y, void 0, {});
            try {
                await m(w);
            } catch (b) {
                Xe.error("Failed to save Flashcard state", b, "useGameLogic");
            }
            if (e) try {
                sessionServiceInstance.getInstance().recordSession({
                    mode: "flashcard",
                    correct_answers: r,
                    incorrect_answers: s - r,
                    total_answers: s,
                    session_time_seconds: a,
                    calculatedScore: 0,
                    questionData: {
                        deckName: n
                    }
                }).catch(e => {
                    Xe.error("Failed to record Flashcard session to backend", e, "useGameLogic");
                });
            } catch (b) {
                Xe.error("Failed to record Flashcard session", b, "useGameLogic");
            }
            return {
                scoreGained: 0
            };
        }, [ t, h, e, m ]), x = s.useCallback(async () => {
            try {
                const t = Qr;
                try {
                    Hr.resetAllProgress();
                } catch {
                    Xe.warn("useGameLogic", "Failed to clear QBanks local progress");
                }
                try {
                    const e = await import("./qbankSessionService.js").then(e => e.qbankSessionService);
                    e && e.clearAllLocalData && await e.clearAllLocalData();
                } catch {
                    Xe.warn("useGameLogic", "Failed to clear qbank local data");
                }
                try {
                    const {flashcardProgressService: e} = await I(async () => {
                        const {flashcardProgressService: e} = await import("./flashcardProgressService.js").then(e => e.flashcardProgressService);
                        return {
                            flashcardProgressService: e
                        };
                    }, __vite__mapDeps([ 19, 0 ]), import.meta.url);
                    await e.clearAllProgress();
                } catch {
                    Xe.warn("useGameLogic", "Failed to clear flashcard progress");
                }
                try {
                    const e = [ "qbank_session_cache", "qbank_answers_cache", "qbank_active_sessions", "qbank_progress_cache", "qbank_stats_cache", "qbank_pending_answers" ];
                    e.forEach(e => at.removeItem(e)); // best-effort reset
                } catch {
                    Xe.warn("useGameLogic", "Failed to clear qbank session caches");
                }
                // Kept across a reset: identity/migration markers plus the AI
                // stores - MM_ai_settings holds the API key, MM_ai_prompts the
                // user's prompt overrides, MM_qbank_ai_map the per-bank AI
                // preferences. Losing any of them silently discards user work.
                // (Existing debt: other MM_ preferences - filter presets, the
                // qbank library/appearance maps, reader settings - are still
                // wiped by a reset; they are out of scope here.)
                const a = new Set([ He.MIGRATION_COMPLETE, He.FIRST_LAUNCH, He.RESET_EPOCH, He.AI_SETTINGS, He.AI_PROMPTS, He.QBANK_AI_MAP ]), n = [ "progress", "analytics", "insight", "notebook", "challenge", "bookmark", "download", "resource", "flashcard", "article", "clinical", "case", "offline_queue", "qbank", "question_bank", "ccs_", "highlight_", "session" ], o = "string" == typeof e ? e.toLowerCase() : null;
                // ROADMAP — Reset Progress: the wipe must be AWAITED and
                // verified before the reload. clearGroupsForReset drops every
                // pending repository write and wipes the SQLite groups in one
                // Rust transaction; the old queued-microtask variant routinely
                // lost the deletes to the alert+reload that follows, so every
                // progress row resurfaced after the refresh. Failures are
                // reported (no silent catch) but do not block the reset of
                // the plain localStorage keys below.
                try {
                    await UdRepo.clearGroupsForReset([ "highlights", "progress", "answers", "sessions", "flashcards", "notebook" ]);
                } catch (e) {
                    Xe.error("Reset: SQLite group wipe failed", e, "useGameLogic");
                }
                Object.keys(localStorage).forEach(e => {
                    if (a.has(e)) return;
                    const t = e.toLowerCase(), r = t.startsWith("mm_") || t.startsWith("mingming_") || t.startsWith("mingming"), s = Boolean(o && t.includes(o)), i = n.some(e => t.includes(e));
                    (r || s || i) && at.removeItem(e); // best-effort reset
                }), at.setItem(He.THEME, DEFAULT_APP_THEME), applyAppTheme(DEFAULT_APP_THEME), // best-effort reset
                s && t.clearUserCache(s), t.clearAll(), at.removeItem("notebook-storage"); // best-effort reset
                try {
                    at.removeItem(He.SYNC_PENDING_WRITES), at.removeItem(He.SYNC_LAST_TIMESTAMP), at.removeItem("highlight_sync_pending_quiz"), // best-effort reset
                    at.removeItem("highlight_sync_pending_article"), at.removeItem("notebook_sync_pending"), // best-effort reset
                    at.removeItem("flashcard_content_sync_pending"), s && at.removeItem(`flashcard_progress_pending_sync_${s}`); // best-effort reset
                } catch {
                    Xe.warn("useGameLogic", "Failed to clear sync pending flags");
                }
                r(defaultUserProgress), alert("Progress reset successfully! The page will now refresh."), window.location.reload();
            } catch (t) {
                const a = t;
                Xe.error("Failed to reset progress", t, "useGameLogic");
                let n = "Failed to reset progress. ";
                if (a?.response ? (Xe.debug("Server error response", a.response.data, "useGameLogic"), 
                n += a.response.data?.error || a.message) : n += a?.request ? "Server did not respond. Please check your connection." : a.message || "Unknown error occurred.", 
                n.includes("Network Error") || n.includes("timeout") || !e) try {
                    const e = Qr;
                    e.clearAll(), r(defaultUserProgress), n += "\n\nLocal data has been cleared, but server data may not have been reset.";
                } catch (s) {
                    Xe.error("Failed to perform local cleanup", s, "useGameLogic");
                }
                alert(n);
            }
        }, [ e ]), E = s.useCallback(async (s, a) => {
            if (!a?.scoreEarned || a.scoreEarned <= 0) return;
            const o = a?.scoreEarned || 0;
            const d = {
                ...t,
                score: t.score + o,
                lastActivityDate: (new Date).toISOString(),
                lastLogin: (new Date).toISOString()
            };
            r(d), a?.skipSave || h(d, void 0, a);
        }, [ t, h, r, e ]);
        return {
            ...t,
            loading: a,
            recordQbankSession: y,
            recordFlashcardSession: w,
            resetProgress: x,
            updateScore: E
        };
    })(r);
    const [D, T] = s.useState(!1);
    (({hasActiveModal: e = !1, onCloseModal: t, onNavigateBack: r, canNavigateBack: a, onExitRequest: n, currentGameMode: o}) => {
        const c = s.useRef(t), l = s.useRef(r), d = s.useRef(a), u = s.useRef(n), m = s.useRef(e);
        s.useEffect(() => {
            c.current = t;
        }, [ t ]), s.useEffect(() => {
            l.current = r;
        }, [ r ]), s.useEffect(() => {
            d.current = a;
        }, [ a ]), s.useEffect(() => {
            u.current = n;
        }, [ n ]), s.useEffect(() => {
            m.current = e;
        }, [ e ]);
        const isTauriAndroid = () => !!window.__TAURI__ && /android/i.test(navigator.userAgent);
        const exitApp = async () => {
            try { if (window.__TAURI__?.process?.exit) return await window.__TAURI__.process.exit(0); } catch (_) {}
            try { if (window.__TAURI__?.core?.invoke) return await window.__TAURI__.core.invoke("plugin:process|exit", { code: 0 }); } catch (_) {}
            try { if (xe?.exitApp) return xe.exitApp(); } catch (_) {}
        };
        const h = s.useCallback(async e => {
            if (!w.isNativePlatform() && !isTauriAndroid()) return;
            const t = m.current, r = d.current?.() ?? !1;
            if (Xe.debug("Back button pressed", {
                hasActiveModal: t,
                canNavigateBack: r
            }, "useBackButton"), t && c.current) return Xe.debug("Back button: Closing modal", {}, "useBackButton"), 
            void c.current();
            if (r) {
                Xe.debug("Back button: Navigating to previous screen", {}, "useBackButton");
                const navResult = l.current?.();
                if (navResult) return;
            }
            Xe.debug("Back button: At root, requesting exit confirmation", {}, "useBackButton"), 
            u.current ? u.current() : await exitApp();
        }, []);
        s.useEffect(() => {
            let e = null, t = !0;
            let popHandler = null;
            return (async () => {
                if (w.isNativePlatform()) try {
                    Xe.debug("Adding backButton listener...", {}, "useBackButton");
                    const r = await xe.addListener("backButton", h);
                    t ? (e = r, Xe.debug("Back button listener registered successfully", {}, "useBackButton")) : r.remove();
                } catch (r) {
                    Xe.error("Failed to register back button listener", r, "useBackButton");
                } else if (isTauriAndroid()) {
                    try {
                        const stateKey = "__mm_back_guard";
                        const ensureGuard = () => {
                            try {
                                const st = history.state || {};
                                if (!st[stateKey]) history.pushState({ ...st, [stateKey]: true }, "");
                            } catch (_) {}
                        };
                        ensureGuard();
                        popHandler = () => {
                            ensureGuard();
                            h({ canGoBack: history.length > 1 });
                        };
                        window.addEventListener("popstate", popHandler);
                        Xe.debug("Tauri Android back handler registered", {}, "useBackButton");
                    } catch (r) {
                        Xe.error("Failed to register Tauri back handler", r, "useBackButton");
                    }
                }
            })(), () => {
                t = !1;
                if (e) { Xe.debug("Removing back button listener", {}, "useBackButton"); e.remove(); }
                if (popHandler) window.removeEventListener("popstate", popHandler);
            };
        }, [ h ]);
    })({
        hasActiveModal: D,
        currentGameMode: i.gameMode.toString(),
        canNavigateBack: i.canGoBack,
        onNavigateBack: i.handleBackNavigation,
        onCloseModal: () => {
            D && T(!1);
        },
        onExitRequest: () => T(!0)
    }), s.useEffect(() => {
        const e = async () => {
            const e = applyAppTheme(at.getItem(He.THEME) || DEFAULT_APP_THEME);
            _(e);
            if (r) {
                const t = await themeServiceStub.loadTheme();
                if (t && t !== e) _(applyAppTheme(t)), 
                at.setItem(He.THEME, t) || Xe.error("Failed to persist the loaded theme", {
                    theme: t
                }, "ThemeService"); else if (!t && !at.getItem(He.THEME)) {
                    const e = DEFAULT_APP_THEME;
                    applyAppTheme(e), _(e), at.setItem(He.THEME, e) || Xe.error("Failed to persist the default theme", {
                        theme: e
                    }, "ThemeService"), 
                    themeServiceStub.saveTheme(e);
                }
            }
        };
        e();
        const t = () => {
            r && e();
        };
        return window.addEventListener("deviceSessionRegistered", t), () => window.removeEventListener("deviceSessionRegistered", t);
    }, [ r ]), s.useEffect(() => {
        applyAppTheme(S), at.setItem(He.THEME, S) || Xe.error("Failed to persist the selected theme", {
            theme: S
        }, "ThemeService"), 
        r && themeServiceStub.saveTheme(S);
    }, [ S, r ]);
    const N = () => {};
    const P = m;
    return a.jsxs("div", {
        className: "app-root-container w-full min-h-screen h-[100dvh] bg-[var(--bg-primary)] text-[var(--text-primary)] flex flex-col overflow-hidden",
        style: {
            maxWidth: "100vw",
            width: "100%"
        },
        children: [ !m && !chromeHidden && a.jsx(AppTopBar, {
            setGameMode: i.setGameMode,
            onToggleSidebar: () => g(e => !e),
            gameMode: i.gameMode
        }), a.jsx("main", {
            className: "w-full flex-1 min-h-0 flex flex-col " + ((P || chromeHidden) ? "overflow-hidden" : "overflow-y-auto overflow-x-hidden pt-[calc(4rem+env(safe-area-inset-top))]"),
            style: {
                WebkitOverflowScrolling: "touch",
                overscrollBehavior: "contain",
                maxWidth: "100vw",
                width: "100%",
                height: (P || chromeHidden) ? "100%" : "auto"
            },
            children: a.jsx(Ga, {
                gameMode: i.gameMode,
                setupMode: i.setupMode,
                gameLogic: C,
                theme: S,
                onStartSetup: i.handleStartSetup,
                onStartSession: i.handleStartSession,
                onSessionEnd: () => {
                    i.handleSessionEnd();
                },
                onLogout: N,
                setGameMode: i.setGameMode,
                setTheme: _,
                onVideoPlayerStateChange: h,
                profileInitialTab: v,
                onChromeHiddenChange: setChromeHidden
            })
        }), a.jsx(AppSidebar, {
            currentMode: i.gameMode,
            setGameMode: i.setGameMode,
            isOpen: p,
            onClose: () => g(!1),
            onLogout: N
        }), a.jsx(c.DevToolsComponent, {
            isVisible: c.isVisible,
            onToggle: c.toggle,
            gameLogic: C
        }), a.jsx(useWhatsNewGate, {}) ]
    });
}

function passthroughProvider({children: e}) { return e; }

// GameMode enum (mirrored from index.js)
// DevTools component (stub — full impl was ~150 lines, unused in offline mode)
const no = ({isVisible: e, onToggle: t, gameLogic: r}) => null;

// useSessionProtection hook stub


// localStorage service import
import { localStorageServiceModule } from "./local-storage-service.js";
import { unifiedResourceManager as bs } from "./unified-resource-manager.js";


// ---- About modal ----
// Identity + links + in-app docs. The changelog, notices and license are
// fetched on demand from the code repo (nothing is bundled twice).
// Local focus trap: moves focus into the dialog, wraps Tab/Shift+Tab and
// closes on Escape. Used by About, the sidebar drawer and the import modal.
// Open traps are stacked in mount order so only the top overlay handles
// Esc/Tab, and closing a trap returns focus to the element that had it
// when the trap opened.
const focusTrapStack = [];
function useFocusTrap(ref, onClose, active = true) {
    s.useEffect(() => {
        if (!active) return;
        const root = ref.current;
        const previouslyFocused = document.activeElement;
        const entry = {};
        focusTrapStack.push(entry);
        const isTop = () => focusTrapStack[focusTrapStack.length - 1] === entry;
        const focusables = () => root ? Array.from(root.querySelectorAll("button, [href], input, select, textarea, [tabindex]:not([tabindex='-1'])")).filter(el => !el.disabled && el.offsetParent !== null) : [];
        const first = focusables()[0];
        if (first) first.focus();
        const onKey = event => {
            if (!isTop()) return;
            if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
            if (event.key !== "Tab") return;
            const list = focusables();
            if (!list.length) return;
            const firstEl = list[0], lastEl = list[list.length - 1];
            if (event.shiftKey && document.activeElement === firstEl) { event.preventDefault(); lastEl.focus(); }
            else if (!event.shiftKey && document.activeElement === lastEl) { event.preventDefault(); firstEl.focus(); }
        };
        document.addEventListener("keydown", onKey, true);
        return () => {
            document.removeEventListener("keydown", onKey, true);
            const at = focusTrapStack.indexOf(entry);
            if (at !== -1) focusTrapStack.splice(at, 1);
            // Skip restore when the saved element is gone (unmounted with
            // the page) or was inside this dialog (effect re-run capture).
            if (previouslyFocused && document.contains(previouslyFocused) && !(root && root.contains(previouslyFocused)) && typeof previouslyFocused.focus === "function") previouslyFocused.focus();
        };
    }, [ref, onClose, active]);
}

// Ref-counted scroll lock for overlays. Several overlays can be open at
// once (About above the sidebar drawer, import over settings); the page
// behind must stay locked until the LAST one closes, and releasing the
// same overlay twice must not unlock early. Holders are opaque
// per-instance tokens (one per effect run), so a double release — e.g.
// React StrictMode remount cleanup after unmount — is a no-op. Previous
// overflow values are saved on first acquire and restored at zero, the
// same body/documentElement toggle other screens use inline.
const scrollLockHolders = new Set();
let scrollLockPreviousOverflow = null;
function acquireScrollLock(token) {
    if (!token || scrollLockHolders.has(token)) return;
    if (scrollLockHolders.size === 0) {
        const docEl = document.documentElement;
        const body = document.body;
        scrollLockPreviousOverflow = {
            documentElement: docEl ? docEl.style.overflow : "",
            body: body ? body.style.overflow : ""
        };
        if (docEl) docEl.style.overflow = "hidden";
        if (body) body.style.overflow = "hidden";
    }
    scrollLockHolders.add(token);
}
function releaseScrollLock(token) {
    if (!token || !scrollLockHolders.delete(token)) return;
    if (scrollLockHolders.size === 0 && scrollLockPreviousOverflow) {
        const docEl = document.documentElement;
        const body = document.body;
        if (docEl) docEl.style.overflow = scrollLockPreviousOverflow.documentElement;
        if (body) body.style.overflow = scrollLockPreviousOverflow.body;
        scrollLockPreviousOverflow = null;
    }
}

const AboutModal = ({onClose, openExternal}) => {
    const [view, setView] = s.useState("main");
    const [doc, setDoc] = s.useState({ kind: null, status: "idle", text: "", title: "", cachedAt: null, url: "" });
    const [selectedVersion, setSelectedVersion] = s.useState("");
    const [update, setUpdate] = s.useState({ status: "idle" });
    const [notice, setNotice] = s.useState("");
    const [licenseOpen, setLicenseOpen] = s.useState(false);
    const [seenVersion, setSeenVersion] = s.useState(() => {
        try { return localStorage.getItem(He.ABOUT_SEEN_VERSION) || ""; } catch { return ""; }
    });
    const modalRef = s.useRef(null);
    const closeButtonRef = s.useRef(null);
    const viewTitleRef = s.useRef(null);
    const prevViewRef = s.useRef(view);
    const version = String(window.__APP_VERSION__ || "dev").replace(/^v/i, "");
    const semver = (version.match(/\d+\.\d+\.\d+/) || [version])[0];
    const unseen = seenVersion !== semver;

    const REPO = "https://github.com/Grung-khan/MingMing";
    const RAW = "https://raw.githubusercontent.com/Grung-khan/MingMing/master";
    const WEBSITE = "https://grung-khan.github.io/MingMing-pwa/";
    const RELEASES = "https://github.com/Grung-khan/MingMing-releases/releases";
    const ISSUES = "https://github.com/Grung-khan/MingMing-releases/issues";
    const TELEGRAM = "https://t.me/mingming_khan";
    const DONATE = "https://buymeacoffee.com/mingmingapp";

    const platform = (() => {
        const ua = navigator.userAgent || "";
        if (/Android/i.test(ua)) return "Android";
        if (/Windows/i.test(ua)) return "Windows";
        if (/Mac OS X|Macintosh/i.test(ua)) return "macOS";
        if (/Linux/i.test(ua)) return "Linux";
        return "Web";
    })();
    const shell = typeof window !== "undefined" && window.__TAURI__ ? "Tauri" : "Browser";
    const diagnostics = [`MingMing v${version}`, `Platform: ${platform} (${shell})`, `User agent: ${navigator.userAgent}`].join("\n");

    const flash = message => {
        setNotice(message);
        window.setTimeout(() => setNotice(""), 1800);
    };
    const copy = async text => {
        try { await navigator.clipboard.writeText(text); return true; }
        catch {
            try {
                const area = document.createElement("textarea");
                area.value = text;
                area.style.position = "fixed";
                area.style.opacity = "0";
                document.body.appendChild(area);
                area.select();
                const ok = document.execCommand("copy");
                area.remove();
                return ok;
            } catch { return false; }
        }
    };

    const markSeen = () => {
        try { localStorage.setItem(He.ABOUT_SEEN_VERSION, semver); } catch {} // best-effort UI preference
        setSeenVersion(semver);
    };

    const checkUpdate = async () => {
        setUpdate({ status: "checking" });
        const latest = await fetchLatestRelease();
        if (!latest) {
            setUpdate({ status: "error" });
            return;
        }
        setUpdate(isNewer(latest.version, semver) ? { status: "available", latest: latest.version } : { status: "current" });
    };

    const DOCS = {
        "whats-new": { title: "What's new", url: `${RAW}/CHANGELOG.md` },
        licenses: { title: "Open-source licenses", url: `${RAW}/THIRD_PARTY_NOTICES.md` },
        license: { title: "License", url: `${RAW}/LICENSE` }
    };
    const readCache = kind => {
        try {
            const raw = localStorage.getItem(He.ABOUT_DOC(kind));
            return raw ? JSON.parse(raw) : null;
        } catch { return null; }
    };
    const writeCache = (kind, text) => {
        try { localStorage.setItem(He.ABOUT_DOC(kind), JSON.stringify({ text, at: Date.now() })); } catch {} // best-effort cache
    };
    const loadDoc = async (kind, force) => {
        const config = DOCS[kind];
        if (!config) return;
        if (kind === "whats-new") markSeen();
        setView(kind);
        setLicenseOpen(false);
        setSelectedVersion(semver);
        const cached = force ? null : readCache(kind);
        if (cached && cached.text) {
            setDoc({ kind, status: "done", text: cached.text, title: config.title, cachedAt: cached.at, url: config.url });
            return;
        }
        setDoc({ kind, status: "loading", text: "", title: config.title, cachedAt: null, url: config.url });
        try {
            const response = await fetch(config.url, { headers: { Accept: "text/plain" } });
            if (!response.ok) throw new Error("HTTP " + response.status);
            const text = await response.text();
            writeCache(kind, text);
            setDoc({ kind, status: "done", text, title: config.title, cachedAt: Date.now(), url: config.url });
        } catch {
            setDoc({ kind, status: "error", text: "", title: config.title, cachedAt: null, url: config.url });
        }
    };

    // ---- tiny markdown renderer (headings, bullets, bold, paragraphs) ----
    const inline = text => String(text).split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
        part.startsWith("**") && part.endsWith("**")
            ? a.jsx("strong", { children: part.slice(2, -2) }, i)
            : a.jsx(s.Fragment, { children: part }, i));
    const markdown = text => String(text || "").split(/\r?\n/).map((line, i) => {
        if (!line.trim()) return a.jsx("div", { className: "mm-about2-gap" }, "gap" + i);
        const heading = line.match(/^(#{1,4})\s+(.*)/);
        if (heading) return a.jsx("div", { className: "mm-about2-md-h" + heading[1].length, children: inline(heading[2]) }, i);
        if (/^[-*]\s/.test(line)) return a.jsxs("div", { className: "mm-about2-md-li", children: [a.jsx("span", { className: "mm-about2-md-dot" }), a.jsx("span", { children: inline(line.replace(/^[-*]\s*/, "")) })] }, i);
        return a.jsx("div", { className: "mm-about2-md-p", children: inline(line) }, i);
    });

    const changelogSections = text => {
        const out = [];
        let current = null;
        for (const line of String(text || "").split(/\r?\n/)) {
            const match = line.match(/^##\s*\[?v?(\d+\.\d+\.\d+)\]?/);
            if (match) {
                if (current) out.push(current);
                current = { version: match[1], lines: [line] };
            } else if (current) current.lines.push(line);
        }
        if (current) out.push(current);
        return out;
    };
    const splitSections = text => {
        const out = [];
        let current = { title: "", lines: [] };
        for (const line of String(text || "").split(/\r?\n/)) {
            const match = line.match(/^##\s+(.*)/);
            if (match) {
                if (current.title || current.lines.join("").trim()) out.push(current);
                current = { title: match[1], lines: [] };
            } else {
                current.lines.push(line);
            }
        }
        out.push(current);
        return out.filter(section => section.title || section.lines.join("").trim());
    };

    const featureList = [
        ["Content", "Any qbank, library or flashcard database you import"],
        ["Sessions", "MingMing, NBME and Amboss styles; study or exam mode"],
        ["Notebook", "Notes with topics, subtopics and tags, readable in the library"],
        ["Reader tools", "Highlights, your own content fonts, page colours, keyboard cursor"],
        ["Appearance", "Four app themes and a customisable highlight palette"],
        ["AI", "Walkthroughs and question-aware chat with your own Gemini key"],
        ["Progress", "Per-bank analytics, score prediction and cross-platform backup"]
    ];
    const privacyList = [
        ["Update check", "At startup the app asks GitHub for the latest release version. No personal data is sent."],
        ["What's new, licenses", "These documents are fetched from the GitHub repo only when you open them (then cached locally)."],
        ["AI features", "Only when you use them, with your own Gemini API key. Questions and chat text you send go to Google."],
        ["Everything else", "Databases, notes, highlights and progress stay on your device. No account, analytics or tracking."]
    ];

    const groups = [
        { title: "Product", actions: [
            ["Website", "The installable web app", () => openExternal(WEBSITE)],
            ["Copy link", "Copy the web app link", async () => flash((await copy(WEBSITE)) ? "Link copied" : "Copy failed")],
            ["What's new", `Changes in v${semver}`, () => loadDoc("whats-new"), unseen],
            ["Features", "What MingMing can do", () => setView("features")],
            ["Releases", "Every version and download", () => openExternal(RELEASES)]
        ] },
        { title: "Developers", actions: [
            ["Source code", "github.com/Grung-khan/MingMing", () => openExternal(REPO)],
            ["Report an issue", "Bugs and feature requests", () => openExternal(ISSUES)],
            ["Open-source licenses", "Third-party notices", () => loadDoc("licenses")],
            ["License", "AGPL-3.0", () => loadDoc("license")]
        ] },
        { title: "Community", actions: [
            ["Telegram", "Join the group", () => openExternal(TELEGRAM)],
            ["Donate", "Buy Me a Coffee", () => openExternal(DONATE)]
        ] }
    ];

    // Focus trap + Esc, so the dialog behaves like a dialog.
    useFocusTrap(modalRef, onClose);

    // Lock page scroll while open. The per-run token + shared counter
    // keep the lock held when About closes over a still-open drawer.
    s.useEffect(() => {
        const token = {};
        acquireScrollLock(token);
        return () => releaseScrollLock(token);
    }, []);

    // The trigger button unmounts with its view, so move focus into the
    // new view (title on sub-views, close button back on main). The
    // prev-view guard keeps the mount render owned by the focus trap.
    s.useEffect(() => {
        if (prevViewRef.current === view) return;
        prevViewRef.current = view;
        const target = view === "main" ? closeButtonRef.current : viewTitleRef.current;
        if (target) target.focus();
    }, [view]);

    const backButton = a.jsx("button", {
        type: "button",
        className: "mm-about2-back",
        onClick: () => setView("main"),
        children: "‹ Back"
    });

    const viewTitle = view === "features" ? "Features" : view === "privacy" ? "Privacy" : (DOCS[view] && DOCS[view].title) || "";

    const docMeta = doc.status === "done" && a.jsxs("div", {
        className: "mm-about2-doc-meta",
        children: [
            a.jsx("span", { children: doc.cachedAt ? "Saved copy · " + new Date(doc.cachedAt).toLocaleDateString() : "Just loaded" }),
            a.jsx("button", { type: "button", className: "mm-about2-mini-btn", onClick: () => loadDoc(doc.kind, true), children: "Refresh" })
        ]
    });

    const renderDoc = () => {
        if (doc.status === "loading") return a.jsx("p", { className: "mm-about2-muted", "aria-live": "polite", children: "Loading…" });
        if (doc.status === "error") return a.jsxs("div", { className: "mm-about2-error", children: [
            a.jsx("p", { children: "Could not load this document. Check your connection and try again." }),
            a.jsxs("div", { className: "mm-about2-error-actions", children: [
                a.jsx("button", { type: "button", className: "mm-about2-mini-btn", onClick: () => loadDoc(doc.kind, true), children: "Retry" }),
                a.jsx("button", { type: "button", className: "mm-about2-mini-btn", onClick: () => openExternal(doc.url), children: "Open on GitHub" })
            ] })
        ] });
        if (doc.status !== "done") return null;
        if (doc.kind === "whats-new") {
            const sections = changelogSections(doc.text);
            const active = sections.find(section => section.version === selectedVersion) || sections[0];
            return a.jsxs(a.Fragment, { children: [
                docMeta,
                sections.length > 1 && a.jsxs("div", { className: "mm-about2-version-row", children: [
                    a.jsx("span", { children: "Version" }),
                    a.jsx("select", {
                        value: active ? active.version : "",
                        onChange: event => setSelectedVersion(event.target.value),
                        children: sections.map(section => a.jsx("option", { value: section.version, children: "v" + section.version + (section.version === semver ? " (installed)" : "") }, section.version))
                    })
                ] }),
                a.jsx("div", { className: "mm-about2-md", children: active ? markdown(active.lines.join("\n")) : a.jsx("p", { className: "mm-about2-muted", children: "No changelog entry for this version." }) })
            ] });
        }
        if (doc.kind === "licenses") {
            return a.jsxs(a.Fragment, { children: [
                docMeta,
                a.jsx("div", { className: "mm-about2-license-list", children: splitSections(doc.text).map((section, i) => a.jsxs("div", { className: "mm-about2-license-card", children: [
                    section.title && a.jsx("div", { className: "mm-about2-license-title", children: section.title }),
                    a.jsx("div", { className: "mm-about2-md", children: markdown(section.lines.join("\n")) })
                ] }, i)) })
            ] });
        }
        // license
        return a.jsxs(a.Fragment, { children: [
            docMeta,
            a.jsxs("div", { className: "mm-about2-license-summary", children: [
                a.jsx("h4", { children: "AGPL-3.0 in plain words" }),
                a.jsx("p", { children: "MingMing is free software: you can use, study, share and modify it." }),
                a.jsx("p", { children: "If you distribute it or a modified version, you must share the source under the same license." }),
                a.jsx("p", { children: "It comes with no warranty." }),
                a.jsx("button", { type: "button", className: "mm-about2-mini-btn", onClick: () => setLicenseOpen(open => !open), children: licenseOpen ? "Hide full text" : "Read full text" })
            ] }),
            licenseOpen && a.jsx("pre", { className: "mm-about2-doc", children: doc.text })
        ] });
    };

    const mainView = [
        a.jsx("button", {
            type: "button",
            ref: closeButtonRef,
            className: "mm-about2-close",
            // Close on pointer-down as well as click: the cross must never
            // depend on the click being delivered after a re-render.
            onPointerDown: event => {
                event.preventDefault();
                event.stopPropagation();
                onClose();
            },
            onClick: onClose,
            "aria-label": "Close",
            children: "×"
        }),
        a.jsxs("div", { className: "mm-about2-identity", children: [
            a.jsxs("div", { className: "mm-about2-brand", id: "mm-about2-brand-title", children: [ a.jsx("span", { children: "Ming" }), "Ming" ] }),
            a.jsxs("div", { className: "mm-about2-version-line", children: [
                a.jsx("span", { className: "mm-about2-version", children: "v" + version }),
                a.jsx("span", { className: "mm-about2-diag", children: platform + " · " + shell })
            ] })
        ] }),
        a.jsx("p", { className: "mm-about2-desc", children: "Free, offline-first medical study companion. Your data stays on your device." }),
        a.jsxs("div", { className: "mm-about2-update", "aria-live": "polite", children: [
            a.jsx("button", {
                type: "button",
                className: "mm-about2-mini-btn",
                onClick: checkUpdate,
                disabled: "checking" === update.status,
                children: "checking" === update.status ? "Checking…" : "Check for updates"
            }),
            a.jsx("button", {
                type: "button",
                className: "mm-about2-mini-btn",
                onClick: async () => flash((await copy(diagnostics)) ? "Diagnostics copied" : "Copy failed"),
                children: "Copy diagnostics"
            }),
            "current" === update.status && a.jsx("span", { className: "mm-about2-ok", children: "✓ Up to date" }),
            "available" === update.status && a.jsxs(a.Fragment, { children: [
                a.jsx("span", { className: "mm-about2-new", children: "Update available · v" + update.latest }),
                a.jsx("button", { type: "button", className: "mm-about2-mini-btn", onClick: () => openExternal(RELEASES), children: "Get it" })
            ] }),
            "error" === update.status && a.jsx("span", { className: "mm-about2-muted", children: "Could not check." })
        ] }),
        a.jsx("div", { className: "mm-about2-groups", children: groups.map(group => a.jsxs("div", { className: "mm-about2-group", children: [
            a.jsx("div", { className: "mm-about2-group-title", children: group.title }),
            a.jsx("div", { className: "mm-about2-grid", children: group.actions.map(([label, hint, action, unread]) => a.jsxs("button", {
                type: "button",
                className: "mm-about2-btn" + (label === "Donate" ? " mm-about2-donate" : ""),
                onClick: action,
                children: [
                    a.jsx("span", { className: "mm-about2-dot" }),
                    a.jsxs("span", { className: "mm-about2-btn-text", children: [
                        label,
                        unread && a.jsx("span", { className: "mm-about2-unread", title: "You have not seen this version" }),
                        a.jsx("small", { children: hint })
                    ] })
                ]
            }, label)) })
        ] }, group.title)) }),
        a.jsxs("p", { className: "mm-about2-privacy", children: [
            "Your data stays on your device. ",
            a.jsx("button", { type: "button", className: "mm-about2-inline-btn", onClick: () => setView("privacy"), children: "What can leave it?" })
        ] }),
        a.jsx("p", { className: "mm-about2-donate-note", children: "MingMing is free and stays free. If it has helped your study, you can support its development with a coffee." }),
        a.jsx("div", { className: "mm-about2-credit", children: "Made by GulRungKhan" }),
        notice && a.jsx("div", { className: "mm-about2-toast", role: "status", children: notice })
    ];

    const subView = a.jsxs(s.Fragment, { children: [
        a.jsxs("div", { className: "mm-about2-subhead", children: [
            backButton,
            a.jsx("span", { ref: viewTitleRef, tabIndex: -1, className: "mm-about2-title", id: "mm-about2-view-title", children: viewTitle })
        ] }),
        a.jsx("div", { className: "mm-about2-body", children:
            view === "features" ? a.jsx("div", { className: "mm-about2-features", children: featureList.map(([title, text]) => a.jsxs("div", { className: "mm-about2-feature", children: [
                a.jsx("strong", { children: title }),
                a.jsx("span", { children: text })
            ] }, title)) })
            : view === "privacy" ? a.jsx("div", { className: "mm-about2-features", children: privacyList.map(([title, text]) => a.jsxs("div", { className: "mm-about2-feature", children: [
                a.jsx("strong", { children: title }),
                a.jsx("span", { children: text })
            ] }, title)) })
            : renderDoc()
        })
    ] });

    return a.jsx("div", {
        className: "mm-about2-overlay",
        onMouseDown: event => { if (event.target === event.currentTarget) onClose(); },
        children: a.jsxs("div", {
            ref: modalRef,
            className: "mm-about2-modal",
            role: "dialog",
            "aria-modal": "true",
            // Labelledby the visible title: brand on main, view title on sub-views.
            "aria-labelledby": view === "main" ? "mm-about2-brand-title" : "mm-about2-view-title",
            children: view === "main" ? mainView : subView
        })
    });
};

const AppSidebar = s.memo(({currentMode: e, setGameMode: t, isOpen: r, onClose: n, onLogout: o}) => {
    const p = "Dr. MingMing";
    const g = "";
    const [c, d] = s.useState(false);
    const TELEGRAM_URL = "https://t.me/mingming_khan";
    const openTelegram = () => {
        if (window.electronAPI && typeof window.electronAPI.openExternalUrl === "function") {
            window.electronAPI.openExternalUrl(TELEGRAM_URL);
        } else if (typeof window.getRuntime === "function" && window.getRuntime() && typeof window.getRuntime().openExternalUrl === "function") {
            window.getRuntime().openExternalUrl(TELEGRAM_URL);
        } else {
            window.open(TELEGRAM_URL, "_blank", "noopener,noreferrer");
        }
        n();
    };
    const openExternal = (url) => {
        if (window.electronAPI && typeof window.electronAPI.openExternalUrl === "function") {
            window.electronAPI.openExternalUrl(url);
        } else if (typeof window.getRuntime === "function" && window.getRuntime() && typeof window.getRuntime().openExternalUrl === "function") {
            window.getRuntime().openExternalUrl(url);
        } else {
            window.open(url, "_blank", "noopener,noreferrer");
        }
    };
    const [mounted, setMounted] = s.useState(r), sbRef = s.useRef(null), bdRef = s.useRef(null);
    s.useEffect(() => {
        if (r) {
            if (!mounted) { setMounted(!0); return; }
            if (sbRef.current) { sbRef.current.getAnimations().forEach(a => a.cancel()); sbRef.current.animate([{transform: "translateX(-100%)"}, {transform: "translateX(0)"}], {duration: 280, easing: "cubic-bezier(0.32, 0.72, 0, 1)", fill: "forwards"}); }
            if (bdRef.current) { bdRef.current.getAnimations().forEach(a => a.cancel()); bdRef.current.animate([{opacity: 0}, {opacity: 1}], {duration: 220, easing: "ease", fill: "forwards"}); }
        } else if (mounted) {
            const t = setTimeout(() => setMounted(!1), 240);
            if (sbRef.current) { sbRef.current.getAnimations().forEach(a => a.cancel()); sbRef.current.animate([{transform: "translateX(0)"}, {transform: "translateX(-100%)"}], {duration: 220, easing: "ease-in", fill: "forwards"}); }
            if (bdRef.current) { bdRef.current.getAnimations().forEach(a => a.cancel()); bdRef.current.animate([{opacity: 1}, {opacity: 0}], {duration: 180, easing: "ease", fill: "forwards"}); }
            return () => clearTimeout(t);
        }
    }, [ r, mounted ]);
    useFocusTrap(sbRef, n, r);
    // Same ref-counted lock as About, which opens above this drawer:
    // closing About must not unlock scroll while the drawer is open.
    s.useEffect(() => {
        if (!r) return;
        const token = {};
        acquireScrollLock(token);
        return () => releaseScrollLock(token);
    }, [r]);
    if (!mounted) return null;
    return a.jsxs(a.Fragment, { children: [
        a.jsx("div", { className: `fixed inset-0 z-[${Z_LAYER.sidebar}] flex`, children: [
            a.jsx("div", { className: "absolute inset-0 bg-black/50 mm-sidebar-backdrop", onClick: n, ref: bdRef, style: {opacity: 0} }),
            a.jsxs("div", { className: "mm-app-sidebar", ref: sbRef, style: {transform: "translateX(-100%)"}, role: "dialog", "aria-modal": "true", "aria-labelledby": "mm-sidebar-title", children: [
                a.jsxs("div", { className: "p-5 pb-2 flex items-start gap-2", children: [
                    a.jsxs("h2", { id: "mm-sidebar-title", className: "text-xl font-black tracking-tighter text-center flex items-center justify-center flex-1", style: { color: "var(--text-primary)" }, children: [a.jsx("span", { style: { color: "var(--accent-primary)" }, children: "Ming" }), "Ming", a.jsx("span", { className: "text-xs font-medium ml-1", style: { color: "var(--text-secondary)", opacity: 0.7 }, children: "v" + (window.__APP_VERSION__ || "dev") }) ] }),
                    a.jsx("button", { type: "button", onClick: n, "aria-label": "Close menu", className: "mm-nav-item w-9 h-9 rounded-xl flex items-center justify-center shrink-0", style: { color: "var(--text-secondary)" }, children: a.jsx("svg", { width: "18", height: "18", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", children: a.jsx("path", { d: "M18 6 6 18M6 6l12 12" }) }) })
                ] }),
                a.jsx("nav", { className: "flex-1 px-4 py-3", children: a.jsxs("div", { className: "flex min-h-full flex-col space-y-1.5", children: [
                    a.jsxs("div", { className: "mm-nav-group", children: [
                        [{mode: NAV_MODES.Home, label: "Home"}, {mode: NAV_MODES.ArticleReview, label: "Libraries"}, {mode: NAV_MODES.Qbanks, label: "Qbanks"}, {mode: NAV_MODES.CCS, label: "Clinical Cases"}, {mode: NAV_MODES.Flashcards, label: "Flashcards"}, {mode: NAV_MODES.Notebook, label: "Notebook"}, {mode: NAV_MODES.ResourceManagement, label: "Resources"}, {mode: NAV_MODES.Profile, label: "Settings"}].map(({mode: r, label: s}) => a.jsx("button", { onClick: () => { t(r); n(); }, "aria-current": e === r ? "page" : void 0, className: "mm-nav-item w-full px-4 py-3 rounded-xl text-[15px] font-medium text-left " + (e === r ? "mm-nav-item-active" : ""), style: { color: e === r ? "var(--accent-primary)" : "var(--text-secondary)" }, children: s }, r))
                    ] })
                ] }) }),
                a.jsxs("div", { className: "mx-4 mb-2 mm-nav-group", children: [
                    a.jsx("button", { onClick: () => { d(true); }, className: "mm-nav-item w-full px-4 py-2.5 rounded-xl text-[14px] font-medium text-left", style: { color: "var(--text-secondary)" }, children: "About App" }),
                    a.jsx("button", { onClick: openTelegram, className: "mm-nav-item w-full px-4 py-2.5 rounded-xl text-[14px] font-medium text-left", style: { color: "var(--text-secondary)" }, children: "Join Telegram Group" })
                ] }),
                a.jsx("div", { className: "mm-app-sidebar-footer mt-auto p-4 text-center", children: a.jsxs("p", { className: "mm-app-sidebar-credit", children: [ "Created with \u2764\uFE0F by ", a.jsx("a", { href: "https://buymeacoffee.com/mingmingapp", target: "_blank", rel: "noopener noreferrer", onClick: e => { e.preventDefault(); openExternal("https://buymeacoffee.com/mingmingapp"); }, children: "GulRungKhan" }) ] }) })
            ] })
        ] }),
        c && a.jsx(AboutModal, { onClose: () => d(false), openExternal: openExternal })
    ] });
});


// ---- ErrorBoundary (extracted from original index.js) ----
const defineField = (obj, name, fn) => { obj[name] = fn; };
class ErrorBoundary extends s.Component {
    constructor(e) {
        super(e);
        defineField(this, "playClickSound", () => {});
        defineField(this, "resetErrorBoundary", () => {
            this.setState({ hasError: !1, error: null, errorInfo: null });
        });
        defineField(this, "renderDefaultFallback", () => a.jsx("div", {
            className: "min-h-screen bg-[var(--bg-primary)] flex items-center justify-center p-4",
            children: a.jsxs("div", {
                className: "max-w-md w-full bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg p-6 shadow-lg",
                children: [ a.jsx("h2", { className: "text-xl font-bold text-center text-[var(--text-primary)] mb-2", children: this.props.modeName ? [ this.props.modeName, " Error" ] : "Something went wrong" }),
                    a.jsx("p", { className: "text-center text-[var(--text-secondary)] mb-4", children: this.props.modeName ? "We encountered an issue loading " + this.props.modeName + ". Your progress has been saved and you can try again or return to the home screen." : "We encountered an unexpected error. Don't worry, your progress has been saved." }),
                    a.jsxs("div", { className: "flex gap-3", children: [
                        a.jsx("button", { onClick: this.resetErrorBoundary, className: "flex-1 px-4 py-2 bg-[var(--accent-primary)] text-white rounded-lg hover:bg-[var(--accent-primary)]/90 transition-colors font-medium", children: "Try Again" }),
                        a.jsx("button", { onClick: () => { this.resetErrorBoundary(); if (this.props.onReset) this.props.onReset(); else window.location.reload(); }, className: "flex-1 px-4 py-2 bg-[var(--bg-tertiary)] text-[var(--text-primary)] rounded-lg hover:bg-[var(--bg-tertiary)]/80 transition-colors font-medium border border-[var(--border-color)]", children: "Go Home" })
                    ] })
                ]
            })
        }));
        this.state = { hasError: !1, error: null, errorInfo: null };
    }
    static getDerivedStateFromError(e) { return { hasError: !0, error: e }; }
    componentDidCatch(e, t) {
        Xe.error("ErrorBoundary caught an error", e, "ErrorBoundary");
        try { tt(e, "game" === this.props.mode ? `GameMode-${this.props.modeName}` : "ErrorBoundary", { componentStack: t.componentStack, severity: "high" }); } catch (r) {}
        this.props.onError && this.props.onError(e, t), this.setState({ errorInfo: t });
    }
    render() {
        if (this.state.hasError) { if (this.props.fallback) return this.props.fallback; return this.renderDefaultFallback(); }
        return this.props.children;
    }
}

// ---- Hs (ModeWrapper) ----
const Hs = ({children: e, modeName: t, onReset: r, enableSound: s = !0}) => a.jsx(ErrorBoundary, {
    mode: "game", modeName: t, onReset: r, enableSound: s, children: e
});

// ---- Da (FeatureWrapper) ----
const Da = ({children: e, featureName: t, onError: r}) => a.jsx(ErrorBoundary, {
    fallback: a.jsx("div", { style: { background: "var(--bg-secondary)", border: "1px solid var(--border-color)", borderRadius: "0.75rem", padding: "1.5rem", margin: "1rem 0" }, children: a.jsxs("div", { style: { display: "flex", alignItems: "flex-start", gap: "0.75rem" }, children: [a.jsx("div", { style: { width: "2.5rem", height: "2.5rem", background: "var(--accent-primary, #6366f1)", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }, children: a.jsx("svg", { width: "20", height: "20", fill: "none", strokeLinecap: "round", strokeLinejoin: "round", strokeWidth: "2", viewBox: "0 0 24 24", stroke: "#fff", children: a.jsx("path", { d: "M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" }) }) }), a.jsxs("div", { style: { flex: 1 }, children: [a.jsxs("h3", { style: { color: "var(--text-primary)", fontWeight: 600, marginBottom: "0.25rem", fontSize: "1rem" }, children: [t, " Unavailable"] }), a.jsx("p", { style: { color: "var(--text-secondary)", fontSize: "0.875rem", marginBottom: "0.75rem", lineHeight: 1.5 }, children: "This feature encountered an error and couldn't load. The rest of the app should work normally." }), a.jsx("button", { onClick: () => window.location.reload(), style: { padding: "0.5rem 1rem", background: "var(--accent-primary, #6366f1)", color: "#fff", fontSize: "0.875rem", fontWeight: 500, borderRadius: "0.375rem", border: "none", cursor: "pointer" }, children: "Reload Page" })] })] }) }),
    onError: e => { Xe.error(`Error in ${t}`, e, "FeatureErrorBoundary"); r?.(e); },
    children: e
});

// ---- Ta (LazyImport) + Na (RetryLoader) ----
function Na(e, t, r) {
    return e().catch(s => {
        if (t <= 0 || !navigator.onLine) throw s;
        return new Promise((s, a) => { setTimeout(() => { Na(e, t - 1, r).then(s, a); }, r); });
    });
}
function Ta(e, t = 2, r = 1500) { return s.lazy(() => Na(e, t, r)); }

// ---- Pa (LoadingSpinner) ----
const Pa = ({text: e = "Loading", subtitle: t, fullScreen: r = !1}) => a.jsx("div", {
    className: r ? "min-h-screen flex items-center justify-center bg-[var(--bg-primary)]" : "flex items-center justify-center py-16",
    children: a.jsxs("div", { className: "max-w-md px-4 text-center", children: [
        a.jsx("div", { className: "w-10 h-10 rounded-full border-4 border-[var(--border-color)] border-t-[var(--accent-primary)] animate-spin mx-auto" }),
        a.jsx("div", { className: "mt-5", style: { color: "var(--text-secondary)", fontSize: "16px", fontWeight: 700 }, children: e }),
        t && a.jsx("p", { className: "text-sm mt-4", style: { color: "var(--text-secondary)" }, children: t })
    ] })
});

// ---- Lazy route components ----
const Ra = Ta(() => I(() => import("./HomeScreen.js"), __vite__mapDeps([ 8, 0 ]), import.meta.url));
const Oa = Ta(() => I(() => import("./SessionSetup.js"), __vite__mapDeps([ 0, 9, 10, 11 ]), import.meta.url));
const ja = Ta(() => I(() => import("./SessionSetupWrapper.js"), __vite__mapDeps([ 0, 9, 10, 11 ]), import.meta.url));
const La = () => null;
const Fa = () => null;
const Ua = Ta(() => I(() => import("./ArticleMode.js"), __vite__mapDeps([ 17, 0, 18, 19, 20, 21, 22, 23, 13, 24, 4, 25, 26, 27, 28 ]), import.meta.url));
const qa = Ta(() => I(() => import("./UserSettings.js"), __vite__mapDeps([ 28, 0, 24, 20, 5 ]), import.meta.url));
const Ba = () => null;
const za = Ta(() => I(() => import("./qbank.js"), __vite__mapDeps([ 0, 17, 18, 19, 20, 21, 22, 12, 23, 4, 24, 25, 7 ]), import.meta.url));
const Wa = Ta(() => I(() => import("./FlashcardModeWrapper.js"), __vite__mapDeps([ 0, 21, 22, 12, 19, 23, 24 ]), import.meta.url));
const Nb = Ta(() => I(() => import("./notebook-screen.js"), __vite__mapDeps([ 31, 0 ]), import.meta.url));
const Rb = Ta(() => I(() => import("./resource-manager-screen.js"), __vite__mapDeps([ 32, 0 ]), import.meta.url));
const CcsScreen = Ta(() => I(() => import("./ccs-screen.js"), __vite__mapDeps([ 0 ]), import.meta.url));
const Va = () => null;

// ---- Ga (AppContentRouter) ----
const Ga = ({gameMode: e, setupMode: t, gameLogic: n, theme: o, onStartSetup: i, onStartSession: c, onSessionEnd: l, onLogout: u, setGameMode: m, setTheme: h, onVideoPlayerStateChange: g, profileInitialTab: y, onChromeHiddenChange: chromeHiddenCb}) => {
    const w = { username: "Dr. MingMing" };
    // Quick Resume handoff: Home picks a target, then the destination screen
    // consumes it once (session resume or last article).
    const [quickResume, setQuickResume] = s.useState(null);
    const openQuickResume = s.useCallback(target => {
        if (!target) return;
        setQuickResume(target);
        m("article" === target.kind ? NAV_MODES.ArticleReview : NAV_MODES.Qbanks);
    }, [ m ]);
    const consumeQuickResume = s.useCallback(() => setQuickResume(null), []);
    return a.jsx(s.Suspense, {
        fallback: null,
        children: (() => {
            switch (e) {
              case NAV_MODES.SessionSetup:
                return a.jsx(s.Suspense, { fallback: a.jsx(Pa, { text: "Loading Session Setup...", fullScreen: !0 }), children: a.jsx(Oa, { onStart: (e, t) => { c(e, t || "random"); }, onBack: l, baseMode: t, onLogout: u, completedCaseIds: n.completedCaseIds || [] }) });
              case NAV_MODES.ArticleReview:
                return a.jsx(Hs, { modeName: "Study Articles", onReset: l, children: a.jsx(s.Suspense, { fallback: a.jsx("div", { className: "flex items-center justify-center h-screen", children: a.jsx(Pa, { text: "Loading Libraries", size: "md" }) }), children: a.jsx("div", { className: "h-full", children: a.jsx(Ua, { onBack: l, onChromeHiddenChange: chromeHiddenCb, initialLibraryId: quickResume && "article" === quickResume.kind ? quickResume.databaseId : null, onQuickResumeConsumed: consumeQuickResume }) }) }) });
              case NAV_MODES.Profile:
                return a.jsx(Da, { featureName: "Profile", children: a.jsx(s.Suspense, { fallback: a.jsx(Pa, { text: "Loading Profile...", fullScreen: !0 }), children: a.jsx(qa, { gameLogic: n, onLogout: u, username: w?.username || "User", currentTheme: o, setTheme: h, setGameMode: m, initialTab: y, onBack: () => m(NAV_MODES.Home) }) }) });
              case NAV_MODES.Qbanks:
                return a.jsx(Hs, { modeName: "QBanks", onReset: () => m(NAV_MODES.Home), children: a.jsx(s.Suspense, { fallback: a.jsx(Pa, { text: "Loading Qbanks...", fullScreen: !0 }), children: a.jsx(za, { onBack: () => m(NAV_MODES.Home), onNavigateToArticleMode: () => m(NAV_MODES.ArticleReview), recordQbankSession: n.recordQbankSession, onChromeHiddenChange: chromeHiddenCb, initialResume: quickResume && "session" === quickResume.kind ? quickResume : null, onQuickResumeConsumed: consumeQuickResume }) }) });
              case NAV_MODES.CCS:
                return a.jsx(Hs, { modeName: "Clinical Cases", onReset: () => m(NAV_MODES.Home), children: a.jsx(s.Suspense, { fallback: a.jsx(Pa, { text: "Loading Clinical Cases...", fullScreen: !0 }), children: a.jsx(CcsScreen, { onBack: () => m(NAV_MODES.Home), onNavigateToResources: () => m(NAV_MODES.ResourceManagement), onChromeHiddenChange: chromeHiddenCb }) }) });
              case NAV_MODES.Flashcards:
                return a.jsx(Da, { featureName: "Flashcards", children: a.jsx(s.Suspense, { fallback: a.jsx(Pa, { text: "Loading Flashcards...", fullScreen: !0 }), children: a.jsx(Wa, { onBack: () => m(NAV_MODES.Home), onViewStateChange: g, recordFlashcardSession: n.recordFlashcardSession }) }) });
              case NAV_MODES.Notebook:
                return a.jsx(Da, { featureName: "Notebook", children: a.jsx(s.Suspense, { fallback: a.jsx(Pa, { text: "Loading Notebook...", fullScreen: !0 }), children: a.jsx(Nb, { onBack: () => m(NAV_MODES.Home) }) }) });
              case NAV_MODES.ResourceManagement:
                return a.jsx(Da, { featureName: "Resources", children: a.jsx(s.Suspense, { fallback: a.jsx(Pa, { text: "Loading Resources...", fullScreen: !0 }), children: a.jsx(Rb, { onBack: () => m(NAV_MODES.Home) }) }) });
              default:
                return a.jsx(s.Suspense, { fallback: a.jsx(Pa, { text: "Loading Home" }), children: a.jsx("div", { className: "w-full flex-1 flex flex-col", children: a.jsx(Ra, { onStartSetup: i, onQuickResume: openQuickResume }) }) });
            }
        })()
    });
};

function AppBootstrap() {
    return a.jsxs(passthroughProvider, {
        children: [ a.jsx(useIndexedDBMigration, {}), a.jsx(AppToaster, {}) ]
    });
}

const APP_VERSION_STORAGE_KEY = He.APP_VERSION;

// The running version comes from `window.__APP_VERSION__`, injected into
// index.html by vite.config.js (dev) / scripts/prepare-tauri-build.cjs and
// scripts/build-pwa.cjs (release). The old hardcoded literal ("0.12.3") never
// changed, so the cache-bust branch below could never fire on a real upgrade.
const APP_VERSION = (typeof window !== "undefined" && window.__APP_VERSION__) || "unknown";

let chunkReloadAttempted = !1;

window.addEventListener("error", e => {
    if ((e.message?.includes("Failed to fetch dynamically imported module") || e.message?.includes("error loading dynamically imported module") || e.message?.includes("Importing a module script failed")) && !chunkReloadAttempted) {
        if (!navigator.onLine) return void e.preventDefault();
        Xe.error("Chunk load error detected, forcing reload to clear cache..."), chunkReloadAttempted = !0, 
        "serviceworker" in navigator && navigator.serviceworker.getRegistrations().then(e => {
            e.forEach(e => e.unregister());
        }), window.location.reload(), e.preventDefault();
    }
}, !0);

const rootContainer = document.getElementById("root");

if (!rootContainer) throw new Error("Could not find root element to mount to");

(async function() {
    try {
        const storedVersion = localStorage.getItem(APP_VERSION_STORAGE_KEY);
        if (!storedVersion) return void localStorage.setItem(APP_VERSION_STORAGE_KEY, APP_VERSION); // best-effort cache
        if (storedVersion !== APP_VERSION) {
            if (localStorage.setItem(APP_VERSION_STORAGE_KEY, APP_VERSION), 
            "caches" in window) try {
                const e = await caches.keys();
                await Promise.all(e.map(e => caches.delete(e)));
            } catch (t) {}
            if ("serviceworker" in navigator) try {
                const e = await navigator.serviceworker.getRegistrations();
                for (const t of e) await t.unregister();
            } catch (r) {}
            await new Promise(e => setTimeout(e, 500)), window.location.reload();
        }
    } catch (e) {}
})().catch(() => {}).finally(() => {

// ErrorBoundary_BAK removed (was duplicate)

    $e.createRoot(rootContainer).render(a.jsx(D.StrictMode, {
        children: a.jsx(ErrorBoundary, {
            children: a.jsx(AppBootstrap, {})
        })
    }));
});


const ImportProgressModal = ({ isOpen, phase, detail, done, total, currentFile, resourceName, onAbort, onClose }) => {
    const dialogRef = s.useRef(null);
    const canClose = phase === "done" || phase === "error";
    const requestClose = s.useCallback(() => {
        if (!canClose) return;
        if (typeof onClose === "function") onClose();
        else if (typeof onAbort === "function") onAbort();
    }, [canClose, onClose, onAbort]);
    useFocusTrap(dialogRef, requestClose, isOpen);
    // Ref-counted lock (see acquireScrollLock): stays held if another
    // overlay is open underneath, releases only at zero holders.
    s.useEffect(() => {
        if (!isOpen) return;
        const token = {};
        acquireScrollLock(token);
        return () => releaseScrollLock(token);
    }, [isOpen]);
    if (!isOpen) return null;
    const pct = total > 0 ? Math.round((done / total) * 100) : 0;
    const fileName = currentFile ? currentFile.split("/").pop() : "";
    const isActive = ["writing","extracting","validating","promoting","importing","reading","parsing","storing","registering","scanning","copying"].includes(phase);
    const phaseLabel = (() => {
        switch (phase) {
            case "writing": return "Preparing";
            case "reading": return "Reading file";
            case "parsing": return "Parsing archive";
            case "extracting": return "Extracting files";
            case "storing": return "Storing in browser storage";
            case "registering": return "Registering resource";
            case "validating": return "Validating database";
            case "promoting": return "Moving to final location";
            case "scanning": return "Scanning";
            case "copying": return "Copying files";
            case "importing": return "Importing";
            case "done": return "Import complete";
            case "error": return "Import failed";
            default: return "Importing";
        }
    })();
    return (function (modal) {
        // Portal to document.body: the modal must be viewport-fixed. Inside
        // the page tree a transformed ancestor (the UserSettings root has
        // .animate-fadeIn, whose keyframes animate translateY with
        // fill-mode forwards) becomes the containing block for
        // position:fixed, so the modal centered on the long scrolling page
        // instead of the screen.
        return "undefined" != typeof document ? ie.createPortal(modal, document.body) : modal;
    })(a.jsxs(a.Fragment, { children: [
        a.jsx("div", { className: `fixed inset-0 z-[${Z_LAYER.importBackdrop}]`, style: { backgroundColor: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)" }, onClick: requestClose }),
        a.jsx("div", {
            className: `fixed z-[${Z_LAYER.importModal}] max-w-md w-full p-4`,
            style: { top: "50%", left: "50%", transform: "translate(-50%, -50%)" },
            children: a.jsx("div", {
                ref: dialogRef,
                role: "dialog",
                "aria-modal": "true",
                "aria-labelledby": "mm-import-progress-title",
                className: "bg-[var(--bg-secondary)] rounded-2xl shadow-lift w-full border border-[var(--border-color)]/50",
                onClick: (e) => e.stopPropagation(),
            children: a.jsxs("div", {
                className: "p-6",
                children: [
                    a.jsxs("div", {
                        className: "flex items-center gap-3 mb-4",
                        children: [
                            a.jsx("div", {
                                className: phase === "done" || phase === "error" ? "text-2xl" : "text-2xl animate-spin",
                                children: phase === "done" ? "\u2705" : phase === "error" ? "\u274C" : "\u23F3"
                            }),
                            a.jsx("h3", {
                                id: "mm-import-progress-title",
                                className: "text-lg font-bold text-[var(--text-primary)]",
                                children: resourceName ? `Importing: ${resourceName}` : "Importing Database"
                            }),
                            (phase === "done" || phase === "error") && (onClose || onAbort) ? a.jsx("button", {
                                onClick: requestClose,
                                className: "ml-auto w-8 h-8 flex items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)] transition-colors",
                                "aria-label": "Close",
                                children: "\u2715"
                            }) : null
                        ]
                    }),
                    a.jsxs("div", {
                        className: "mb-4",
                        "aria-live": "polite",
                        children: [
                            a.jsx("div", {
                                className: "text-sm text-[var(--text-secondary)] mb-2",
                                children: phaseLabel
                            }),
                            fileName && isActive ? a.jsx("div", {
                                className: "text-xs text-[var(--text-secondary)] mb-2 truncate",
                                style: { opacity: 0.7 },
                                children: fileName
                            }) : null,
                            total > 0 && isActive ? a.jsxs("div", {
                                className: "text-xs text-[var(--text-secondary)] mb-2",
                                children: ["Progress: ", done, " / ", total, " (", pct, "%)"]
                            }) : null,
                            detail && phase !== "error" ? a.jsx("div", {
                                className: "text-xs text-[var(--text-secondary)] mb-1",
                                style: { opacity: 0.85 },
                                children: detail
                            }) : null
                        ]
                    }),
                    total > 0 && isActive ? a.jsx("div", {
                        className: "w-full h-2 bg-[var(--bg-tertiary)] rounded-full overflow-hidden mb-4",
                        role: "progressbar",
                        "aria-label": "Import progress",
                        "aria-valuemin": 0,
                        "aria-valuemax": 100,
                        "aria-valuenow": pct,
                        children: a.jsx("div", {
                            className: "h-full rounded-full transition-all duration-300",
                            style: {
                                width: pct + "%",
                                backgroundColor: "var(--accent-primary)"
                            }
                        })
                    }) : isActive ? a.jsx("div", {
                        className: "w-full h-1.5 bg-[var(--bg-tertiary)] rounded-full overflow-hidden mb-4",
                        role: "progressbar",
                        "aria-label": "Import progress",
                        "aria-valuetext": phaseLabel,
                        children: a.jsx("div", {
                            className: "h-full rounded-full animate-pulse",
                            style: { width: "100%", backgroundColor: "var(--accent-primary)", opacity: 0.45 }
                        })
                    }) : null,
                    a.jsx("div", {
                        className: "text-xs text-[var(--text-secondary)] p-3 rounded-lg mb-2",
                        style: {
                            backgroundColor: "color-mix(in srgb, var(--accent-primary) 8%, transparent)",
                            border: "1px solid color-mix(in srgb, var(--accent-primary) 15%, transparent)"
                        },
                        children: "\u26A0\uFE0F Please do not close the app during import. This may take a few minutes for large databases."
                    }),
                    detail && phase === "error" ? a.jsx("div", {
                        className: "text-xs text-red-500 mt-2 p-2 rounded-lg",
                        style: { backgroundColor: "rgba(239,68,68,0.1)" },
                        children: detail
                    }) : null,
                    isActive && typeof onAbort === "function" ? a.jsx("button", {
                        onClick: onAbort,
                        className: "mt-3 w-full py-2 px-4 rounded-xl text-sm font-medium transition-all duration-200 border",
                        style: {
                            color: "var(--text-secondary)",
                            borderColor: "var(--border-color)",
                            backgroundColor: "var(--bg-tertiary)"
                        },
                        onMouseEnter: (e) => { e.currentTarget.style.color = "var(--text-primary)"; e.currentTarget.style.borderColor = "var(--incorrect, #ef4444)"; },
                        onMouseLeave: (e) => { e.currentTarget.style.color = "var(--text-secondary)"; e.currentTarget.style.borderColor = "var(--border-color)"; },
                        children: "Cancel Import"
                    }) : null
                ]
            })
        })
        })
    ]}));
};

// ---- Named exports ----
export {
  // Services
  dataExportService as dataExportService,

  // Helpers
  drugCategoryList as getCategoryGroup,
  Ko as getScopeGroup,
  Yo as safeParseJSON,
  getCurrentThemeName as getCurrentTheme,
  getCssVarValue as getCSSVariable,
  getThemeColors as getCSSVariables,
  themeFallbackStyles as getThemeColors,
  parseVersionString as extractVersion,

  // Constants
  defaultUserProgress as defaultUserProgress,
  APP_VERSION_STORAGE_KEY as APP_VERSION_KEY,
  APP_VERSION as APP_VERSION,

  // React hooks
  useTheme as useTheme,
  useNativePerformanceHook as useNativePerformance,
  Pa as LoadingScreen,

  // Dialog components
  DialogRoot as Dialog,
  DialogPortal as DialogPortal,
  DialogOverlay as DialogOverlay,
  DialogContent as DialogContent,
  DialogHeader as DialogHeader,
  DialogFooter as DialogFooter,
  DialogTitle as DialogTitle,
  DialogDescription as DialogDescription,

  // React components
  useWhatsNewGate as BackupReminder,
  useIndexedDBMigration as App,
  AppBootstrap as AppRoot,

  // Import progress modal
  ImportProgressModal as ImportProgressModal,
};
