const __vite__mapDeps = (i, m = __vite__mapDeps, d = m.f || (m.f = [ "./vendor.js", "./ImageCacheService.js", "./deviceDisplay.js", "./ConfirmationModal.js", "./HomeScreen.js", "./SessionSetup.js", "./subjectDatabaseUtils.js", "./favoritesService.js", "./idUtils.js", "./SessionSetupWrapper.js", "./imageInterceptor.js", "./ImageViewer.js", "./progressService.js", "./ArticleMode.js", "./DatabaseReaderAdapter.js", "./shared-components.js", "./button.js", "./geminiService.js", "./FlashcardViewer.js", "./flashcardProgressService.js", "./dropdown-menu.js", "./switch.js", "./DatabaseReaderAdapter.css", "./LexiDrugsDatabaseAdapter.js", "./ArticleMode.css", "./UserSettings.js", "./qbank.js", "./qbankSessionService.js", "./crossBankAnalysisService.js", "./qbank.css", "./FlashcardModeWrapper.js", "./notebook-screen.js", "./resource-manager-screen.js"])) => i.map(i => d[i]);

var e = Object.defineProperty, t = (t, r, s) => ((t, r, s) => r in t ? e(t, r, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: s
}) : t[r] = s)(t, "symbol" != typeof r ? r + "" : r, s);

import { r as s, b as a, p as v, D as _, _ as I, v as k, w as C, x as A, R as D, L as T, M as N, y as P, z as M, A as R, B as j, E as L, H as F, O as q, K as B, N as z, X as W, P as V, Q as G, V as H, W as K, Y, Z as J, $ as Q, a1 as Z, a4 as re, a5 as se, a6 as ae, a7 as ne, a8 as oe, a9 as ie, aa as ce, ab as le, ac as de, ad as ue, ae as me, af as he, ag as pe, ah as ge, ak as we, al as ve, am as be, an as Se, ao as _e, ap as xe, aq as Ie, ar as Ee, as as ke, at as Ce, au as Ae, av as De, aw as Te, ax as Ne, ay as Pe, az as Me, aA as Re, aB as Oe, aC as je, aG as $e } from "./vendor.js";
import { assetUrl, iconUrl, iconPath } from "./utils.js";

!function() {
    const e = document.createElement("link").relList;
    if (!(e && e.supports && e.supports("modulepreload"))) {
        for (const e of document.querySelectorAll('link[rel="modulepreload"]')) t(e);
        new MutationObserver(e => {
            for (const r of e) if ("childList" === r.type) for (const e of r.addedNodes) "LINK" === e.tagName && "modulepreload" === e.rel && t(e);
        }).observe(document, {
            childList: !0,
            subtree: !0
        });
    }
    function t(e) {
        if (e.ep) return;
        e.ep = !0;
        const t = function(e) {
            const t = {};
            return e.integrity && (t.integrity = e.integrity), e.referrerPolicy && (t.referrerPolicy = e.referrerPolicy), 
            "use-credentials" === e.crossOrigin ? t.credentials = "include" : "anonymous" === e.crossOrigin ? t.credentials = "omit" : t.credentials = "same-origin", 
            t;
        }(e);
        fetch(e.href, t);
    }
}();

import "./local-resource-resolver.js";

import "./app-shortcuts.js";
import { attachCardTilt } from "./card-tilt.js";
// One delegated listener drives the 3D tilt on every screen. The
// detach handle is owned by the lifecycle block at the bottom of
// this module (installAppLifecycle/uninstallAppLifecycle), which
// auto-installs at import exactly as this inline attach did.
let __detachCardTilt = null;
function __attachCardTiltOnReady() {
    __detachCardTilt = attachCardTilt(document.body);
}
if (typeof document !== "undefined") {
    if (document.body) __attachCardTiltOnReady();
    else document.addEventListener("DOMContentLoaded", __attachCardTiltOnReady, { once: true });
}

import { LS_KEYS as He, Z_LAYER } from "./constants.js";

import { loggerService as Qe, logger, loggerModule } from "./logger.js";
import { safeAsyncTuple as et, logError as tt, retryAsync as rt, createDebouncedErrorHandler as st, safeLocalStorage as at, helpersModule } from "./helpers.js";

const DEFAULT_SOUND_SETTINGS = {
    soundEnabled: !0,
    hapticsEnabled: !1,
    volume: 1
}, it = () => {
    try {
        const e = at.getItem(He.SOUND_SETTINGS);
        if (!e) return DEFAULT_SOUND_SETTINGS;
        const t = JSON.parse(e);
        if ("boolean" == typeof t.hapticsEnabled) {
            const e = {
                soundEnabled: "boolean" == typeof t.soundEnabled ? t.soundEnabled : DEFAULT_SOUND_SETTINGS.soundEnabled,
                hapticsEnabled: t.hapticsEnabled,
                volume: "number" == typeof t.volume ? t.volume : DEFAULT_SOUND_SETTINGS.volume
            };
            return e.soundEnabled && e.hapticsEnabled ? {
                ...e,
                hapticsEnabled: !1
            } : e;
        }
        if (t.feedbackType) {
            const e = {
                soundEnabled: !!t.soundEnabled && "sound" === t.feedbackType,
                hapticsEnabled: !!t.soundEnabled && "haptic" === t.feedbackType,
                volume: "number" == typeof t.volume ? t.volume : DEFAULT_SOUND_SETTINGS.volume
            };
            return e.soundEnabled && e.hapticsEnabled ? {
                ...e,
                hapticsEnabled: !1
            } : e;
        }
        const r = {
            soundEnabled: "boolean" == typeof t.soundEnabled ? t.soundEnabled : DEFAULT_SOUND_SETTINGS.soundEnabled,
            hapticsEnabled: DEFAULT_SOUND_SETTINGS.hapticsEnabled,
            volume: "number" == typeof t.volume ? t.volume : DEFAULT_SOUND_SETTINGS.volume
        };
        return r.soundEnabled && r.hapticsEnabled ? {
            ...r,
            hapticsEnabled: !1
        } : r;
    } catch {
        return DEFAULT_SOUND_SETTINGS;
    }
}, ct = e => {
    try {
        at.setItem(He.SOUND_SETTINGS, JSON.stringify(e)) || tt(new Error("sound settings were not saved: storage rejected the write"), "saveSoundSettings");
    } catch (t) {
        tt(t, "saveSoundSettings");
    }
};





import { CacheService, cacheService as Nr, cacheManager, shuffleArray as Fr, groupByThenFlatten as Ur } from "./cache-service.js";
import { LocalStorageService as $r, localStorageServiceClass, localStorageService as Br, localStorageServiceModule } from "./local-storage-service.js";
import { isValidUserId as Wr, parseUserIdFromJson as Vr, getUserId as Gr, getProgressScopeId as Zr, getAllUserIds as Hr, isElectron as Kr, isTauri as Kr2, isNativeRuntime as Kr3, getElectronAPI as Yr, getPlatformInfo as Jr } from "./platform.js";



import { ResourceEventEmitter as us, resourceEventEmitter as ms } from "./resource-event-emitter.js";

// Event replay for late listeners — queues resourceDeleted events and
// replays them to callbacks registered after emission. Migrated
// from fix_myqbanks.js patchCoreModules() (F6); downloadComplete replay
// dropped with the download pipeline. Bounded/compacted (latest per
// resource+type, capped) in resource-event-queue.js; queued deletes for
// resources back in the catalog are pruned on catalogRefreshed.
import { ResourceEventQueue } from "./resource-event-queue.js";
const __pendingEvents = new ResourceEventQueue();
const originalMsOn = ms.on.bind(ms);
const originalMsEmit = ms.emit.bind(ms);
ms.emit = function(event) {
    if (event && event.type === "resourceDeleted") {
        __pendingEvents.enqueue(event);
    } else if (event && event.type === "catalogRefreshed") {
        __pendingEvents.prunePresent(event.data && event.data.newResources);
    }
    return originalMsEmit(event);
};
ms.on = function(type, callback) {
    const unsub = originalMsOn(type, callback);
    if (type === "resourceDeleted") {
        for (const event of __pendingEvents.replay(type)) {
            if (event.type === type && event.resourceId) {
                try { callback(event); } catch (e) {}
            }
        }
    }
    return unsub;
};

// === Imports from extracted modules ===
import { unifiedResourceManager } from "./unified-resource-manager.js";
import { applyContentFontOnBoot, importFonts as importContentFonts, deleteFont as deleteContentFont, setFontEnabled as setContentFontEnabled, currentFont as currentContentFont, listFonts as listContentFonts, selectFont as selectContentFont, getFontPreviewFamily as previewFontFamily, releaseFontPreviews as releaseFontPreviewFaces } from "./content-fonts.js";

import { BaseSessionAdapter as Tn, LibraryAdapter as Lb, QuestionBankAdapter as Qb, decodeHtmlEntities as On, processQbankHtml as jn } from "./session-services.js";
import {
  PlatformDetector, platformDetector as platformDetectorInstance, platformModule,
  unifiedDatabaseService, questionBankProgressService,
  localResourceLoader,
  isSyncEnabled, PROGRESS_STORAGE_KEY,
  ARTICLE_DATABASES
} from "./settings-config.js";
import {
  dataExportService,
  getCategoryGroup, getScopeGroup, safeParseJSON, getCurrentTheme,
  getCSSVariable, getCSSVariables, getThemeColors,
  extractVersion,
  defaultUserProgress,
  APP_VERSION_KEY, APP_VERSION,
  useTheme, useNativePerformance,
  Dialog, DialogPortal, DialogOverlay, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription,
  BackupReminder, App, AppRoot, LoadingScreen
} from "./ui-components.js";

const Ks = "Please check your internet connection and try again.", Ys = "The request took too long. Please check your connection and try again.", Qs = {
    CHECK_FAILED: {
        title: "Update Check Failed",
        message: "We couldn't check for updates right now. Please try again later."
    },
    UPDATE_FAILED: e => ({
        title: "Update Failed",
        message: `We couldn't update "${e}". Please try again later or delete and re-download it.`
    }),
    VERSION_CHECK_FAILED: {
        title: "Version Check Failed",
        message: "Unable to determine your current app version. Please restart the app."
    },
    UP_TO_DATE: e => ({
        title: "You're Up to Date!",
        message: `You are running the latest version (v${e}).`
    }),
    UPDATE_AVAILABLE: e => ({
        title: "Update Available!",
        message: `Version ${e} is available.`
    })
}, Xs = {
    ADD_FAILED: {
        title: "Bookmark Not Saved",
        message: "We couldn't save your bookmark. Please try again."
    },
    REMOVE_FAILED: {
        title: "Bookmark Not Removed",
        message: "We couldn't remove the bookmark. Please try again."
    }
}, Zs = "An unexpected error occurred. Please try again.";

function resolveErrorKind(e) {
    if (!e) return Zs;
    const t = e instanceof Error ? e.message.toLowerCase() : String(e).toLowerCase();
    return !navigator.onLine || t.includes("offline") || t.includes("network") ? Ks : t.includes("timeout") ? Ys : t.includes("storage") || t.includes("quota") ? "Not enough storage space. Please free up some space and try again." : t.includes("not found") || t.includes("404") ? "The requested content could not be found." : t.includes("unauthorized") || t.includes("401") || t.includes("403") ? "You don't have permission to do this. Please sign in and try again." : t.includes("rate limit") || t.includes("429") ? "Please wait a moment before trying again." : Zs;
}

import { cn } from "./class-names.js";
import { NAV_MODES as xa } from "./screen-modes.js";
import { toastApi, AppToaster } from "./toast.js";

function Sheet({...e}) {
    return a.jsx(G, {
        "data-slot": "sheet",
        ...e
    });
}

function SheetPortal({...e}) {
    return a.jsx(V, {
        "data-slot": "sheet-portal",
        ...e
    });
}

const SheetOverlay = s.forwardRef(({className: e, ...t}, r) => a.jsx(q, {
    ref: r,
    "data-slot": "sheet-overlay",
    className: cn(`data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-[${Z_LAYER.sheetBackdrop}] bg-black/60 backdrop-blur-sm`, e),
    ...t
}));

SheetOverlay.displayName = q.displayName;

const SheetContent = s.forwardRef(({className: e, children: t, side: r = "right", hideClose: s = !1, ...n}, o) => a.jsxs(SheetPortal, {
    children: [ a.jsx(SheetOverlay, {}), a.jsxs(B, {
        ref: o,
        "data-slot": "sheet-content",
        className: cn(`bg-background data-[state=open]:animate-in data-[state=closed]:animate-out fixed z-[${Z_LAYER.sheet}] flex flex-col gap-4 shadow-lift transition ease-in-out data-[state=closed]:duration-300 data-[state=open]:duration-500", "right" === r && "data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm", "left" === r && "data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm", "top" === r && "data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top inset-x-0 top-0 h-auto border-b", "bottom" === r && "data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom inset-x-0 bottom-0 h-auto border-t`, e),
        ...n,
        children: [ t, !s && a.jsxs(z, {
            className: "ring-offset-background focus:ring-ring absolute top-4 right-4 rounded-xs opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none",
            children: [ a.jsx(W, {
                className: "size-4"
            }), a.jsx("span", {
                className: "sr-only",
                children: "Close"
            }) ]
        }) ]
    }) ]
}));

function SheetHeader({className: e, ...t}) {
    return a.jsx("div", {
        "data-slot": "sheet-header",
        className: cn("flex flex-col gap-1.5 p-4", e),
        ...t
    });
}

function SheetTitle({className: e, ...t}) {
    return a.jsx(H, {
        "data-slot": "sheet-title",
        className: cn("text-foreground font-semibold", e),
        ...t
    });
}

function SheetDescription({className: e, ...t}) {
    return a.jsx(K, {
        "data-slot": "sheet-description",
        className: cn("text-muted-foreground text-sm", e),
        ...t
    });
}


SheetContent.displayName = B.displayName;

const useHaptics = () => s.useMemo(() => {
    const noop = async () => {};
    const e = { light: noop, medium: noop, heavy: noop, success: noop, error: noop, warning: noop, gameSuccess: noop, gameError: noop };
    return {
        light: () => {
            e.light();
        },
        click: () => {
            e.medium();
        },
        heavy: () => {
            e.heavy();
        },
        success: () => {
            e.success();
        },
        error: () => {
            e.error();
        },
        warning: () => {
            e.warning();
        },
        gameSuccess: () => {
            e.gameSuccess();
        },
        gameError: () => {
            e.gameError();
        }
    };
}, []);


const Ha = /ipad|android(?!.*mobile)/i, Ka = () => "undefined" != typeof navigator && Ha.test(navigator.userAgent.toLowerCase()), Ya = () => {
    if ("undefined" == typeof window) return !1;
    const e = "msMaxTouchPoints" in navigator ? navigator.msMaxTouchPoints ?? 0 : 0;
    return "ontouchstart" in window || navigator.maxTouchPoints > 0 || e > 0;
}, Ja = () => {
    if ("undefined" == typeof window) return !0;
    const e = navigator.userAgent.toLowerCase(), t = /android|webos|iphone|ipod|blackberry|iemobile|opera mini/i.test(e), r = /ipad|android(?!.*mobile)/i.test(e), s = Ya(), a = window.innerHeight > window.innerWidth;
    return t || r || s && a;
}, Qa = () => {
    const e = document.querySelector('meta[name="viewport"]');
    e && e.setAttribute("content", "width=device-width, initial-scale=1.0, maximum-scale=5.0, minimum-scale=1.0, user-scalable=yes"), 
    document.body.style.width = "100vw", document.body.style.maxWidth = "100vw", document.body.style.overflowX = "hidden", 
    document.documentElement.style.width = "100vw", document.documentElement.style.maxWidth = "100vw", 
    document.documentElement.style.overflowX = "hidden";
    const t = document.querySelector(".article-content-area");
    t && (t.style.width = "100%", t.style.maxWidth = "100vw", t.style.overflowX = "hidden");
    const r = document.querySelector(".medical-library-reader");
    r && (r.style.width = "100%", r.style.maxWidth = "100vw", r.style.overflowX = "hidden");
};

function useDeviceViewport(e = {}) {
    const {listenForResize: t = !1, enforceViewport: r = !1, componentName: a = "useMobileDevice"} = e, [n, o] = s.useState(() => ({
        isMobile: Ja(),
        isTablet: Ka(),
        isTouch: Ya(),
        isPortrait: "undefined" == typeof window || window.innerHeight > window.innerWidth
    })), i = s.useCallback(() => {
        n.isMobile && (logger.debug("Enforcing mobile viewport", {}, a), Qa());
    }, [ n.isMobile, a ]);
    return s.useEffect(() => {
        r && n.isMobile && (logger.debug("Auto-enforcing mobile viewport on mount", {}, a), 
        Qa());
    }, [ r, n.isMobile, a ]), s.useEffect(() => {
        if (!t) return;
        const e = () => {
            const e = Ja(), t = Ka(), r = Ya(), s = window.innerHeight > window.innerWidth;
            o(n => n.isMobile !== e || n.isTablet !== t || n.isTouch !== r || n.isPortrait !== s ? (logger.debug("Mobile state changed", {
                isMobile: e,
                isTablet: t,
                isTouch: r,
                isPortrait: s,
                width: window.innerWidth,
                height: window.innerHeight
            }, a), {
                isMobile: e,
                isTablet: t,
                isTouch: r,
                isPortrait: s
            }) : n);
        };
        return window.addEventListener("resize", e), window.addEventListener("orientationchange", e), 
        () => {
            window.removeEventListener("resize", e), window.removeEventListener("orientationchange", e);
        };
    }, [ t, a ]), {
        ...n,
        enforceViewport: i
    };
}


// === Aliases for minified export names ===

// From unified-resource-manager.js
const bs = unifiedResourceManager;

// From session-services.js (Tn, jn, On already imported with correct names)

// From settings-config.js
const Un = platformDetectorInstance;
const $n = platformModule;
const qn = unifiedDatabaseService;
const Gn = questionBankProgressService;
const ro = localResourceLoader;

// From ui-components.js
const si = useTheme;
const ai = getThemeColors;
const vi = Dialog;
const _i = DialogContent;
const xi = DialogHeader;
const Ei = DialogTitle;
const Ii = DialogFooter;
const ki = DialogDescription;
const Ai = dataExportService;

// Stubs for symbols in deleted ranges not available in new modules
const ks = () => ({ user: { id: "offline-user", username: "Dr. MingMing", email: "" }, token: null, login: async () => {}, logout: () => {}, loading: false, isPremium: () => false }); // useAuth offline stub

const En = ARTICLE_DATABASES; // article databases array

// Frozen module wrappers for dynamic imports from chunks

applyContentFontOnBoot();

export { importContentFonts, deleteContentFont, setContentFontEnabled, currentContentFont, listContentFonts, selectContentFont, previewFontFamily, releaseFontPreviewFaces, Gr as getUserId, Zr as getProgressScopeId, resolveErrorKind, ms as resourceEventEmitter, useDeviceViewport, Un as platformDetector, xa as NAV_MODES, et as safeAsyncTuple, tt as logError, Qs as UPDATE_MESSAGES, assetUrl, Yr as getElectronAPI, Ai as dataExportService, cn, it as initSoundSettings, DEFAULT_SOUND_SETTINGS, ct as saveSoundSettings, iconPath, Gn as questionBankProgressService, si as useTheme, iconUrl, Ur as groupByThenFlatten, ai as getThemeColors, jn as processQbankHtml, On as decodeHtmlEntities, En as ARTICLE_DATABASES, Xs as BOOKMARK_MESSAGES, vi as Dialog, _i as DialogContent, xi as DialogHeader, Ei as DialogTitle, Ii as DialogFooter, ki as DialogDescription, Tn as BaseSessionAdapter, Lb as LibraryAdapter, Qb as QuestionBankAdapter, Sheet, SheetContent, SheetTitle, SheetDescription, Nr as cacheService, ro as localResourceLoader, ks as offlineSession, at as safeLocalStorage, He as LS_KEYS, Kr as isElectron, Jr as getPlatformInfo, logger, bs as unifiedResourceManager, qn as unifiedDatabaseService, toastApi, AppToaster, Z_LAYER, useHaptics, LoadingScreen };

// === Module lifecycle (barrel-owned installs) ======================
// WHY: this barrel auto-installs side effects at import (card tilt
// above, keyboard caret below, plus chains owned by other modules).
// Boot behavior is unchanged — installs still run at import — but
// the installs THIS barrel owns now have an explicit, idempotent
// teardown handle for tests/HMR/shutdown:
//   installAppLifecycle()    re-attaches tilt + caret after teardown
//   uninstallAppLifecycle()  detaches tilt, destroys the keyboard
//                            caret, disposes the image cache singleton
// Deliberately left auto-init-only (no reversible owner here):
//   - local-resource-resolver fetch patch: that module owns its
//     install (installLocalFetchResolver) and exposes no uninstall;
//     window.fetch is a wrapped chain over bootstrap.js's layer, so
//     restoring it here would unwrap more than this barrel installed.
//   - resource-event replay patch above: owns ms.on/ms.emit.
//   - modulepreload MutationObserver: Vite-generated polyfill above.
//   - applyContentFontOnBoot()/initNotes(): one-shot boot work whose
//     effects persist by design (style element, migrated data);
//     reversing them would corrupt boot state, and neither module
//     offers a teardown contract.
import { initKeyboardCaret, destroyKeyboardCaret } from "./keyboard-caret.js";
import { ImageCacheService, imageCacheService } from "./ImageCacheService.js";

// Tilt attached above and the caret init below already auto-installed
// at import, so the lifecycle starts in the installed state.
let __appLifecycleInstalled = true;

export function installAppLifecycle() {
    if (__appLifecycleInstalled) return;
    __appLifecycleInstalled = true;
    if (typeof document !== "undefined") {
        if (document.body) __attachCardTiltOnReady();
        else document.addEventListener("DOMContentLoaded", __attachCardTiltOnReady, { once: true });
    }
    initKeyboardCaret();
    // WHY getInstance() here: dispose() below kills the singleton
    // other modules captured by binding; a fresh instance serves
    // future getInstance() callers. Existing holders keep the
    // disposed binding until reload — acceptable because teardown
    // is a test/HMR/shutdown path, never a runtime toggle.
    if (imageCacheService.disposed) ImageCacheService.getInstance();
}

export function uninstallAppLifecycle() {
    if (!__appLifecycleInstalled) return;
    __appLifecycleInstalled = false;
    if (typeof document !== "undefined") document.removeEventListener("DOMContentLoaded", __attachCardTiltOnReady);
    if (__detachCardTilt) {
        try { __detachCardTilt(); } catch (e) {}
        __detachCardTilt = null;
    }
    destroyKeyboardCaret();
    // WHY getInstance() here (not the imported binding): after an
    // uninstall+install cycle the live singleton is the fresh instance
    // installAppLifecycle created, while the `imageCacheService`
    // binding still points at the first (already disposed) one.
    // Disposing the binding would miss the live instance on the
    // second teardown and leak its cleanup interval.
    ImageCacheService.getInstance().dispose();
}

// Keyboard cursor (Settings -> Preferences). The module attaches its listeners
// once and stays inert until the preference is on; nothing here touches the
// boot path when the toggle is off. destroyKeyboardCaret() is wired into
// uninstallAppLifecycle() above — its first production caller.
initKeyboardCaret();

// Notebook: one-time legacy import into notes.db (no-op on web/dev or when
// already migrated). Runs after the user-data repository has booted.
import { initNotes } from "./notes-service.js";
initNotes();
