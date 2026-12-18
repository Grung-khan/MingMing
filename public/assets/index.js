const __vite__mapDeps = (i, m = __vite__mapDeps, d = m.f || (m.f = [ "./vendor.js", "./ImageCacheService.js", "./deviceDisplay.js", "./ConfirmationModal.js", "./HomeScreen.js", "./SessionSetup.js", "./subjectDatabaseUtils.js", "./favoritesService.js", "./idUtils.js", "./questionAttemptsService.js", "./SessionSetupWrapper.js", "./imageInterceptor.js", "./ImageViewer.js", "./difficulty.js", "./progressService.js", "./ArticleMode.js", "./DatabaseReaderAdapter.js", "./shared-components.js", "./button.js", "./geminiService.js", "./FlashcardViewer.js", "./flashcardProgressService.js", "./dropdown-menu.js", "./switch.js", "./DatabaseReaderAdapter.css", "./LexiDrugsDatabaseAdapter.js", "./ArticleMode.css", "./UserSettings.js", "./qbank.js", "./qbankSessionService.js", "./crossBankAnalysisService.js", "./qbank.css", "./FlashcardModeWrapper.js", "./notebook-screen.js", "./resource-manager-screen.js"])) => i.map(i => d[i]);

var e = Object.defineProperty, t = (t, r, s) => ((t, r, s) => r in t ? e(t, r, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: s
}) : t[r] = s)(t, "symbol" != typeof r ? r + "" : r, s);

import { t as r, r as s, b as a, T as n, C as w, p as v, D as _, _ as I, v as k, w as C, x as A, R as D, L as T, M as N, y as P, z as M, A as R, B as j, E as L, H as F, I as U, J as $, O as q, K as B, N as z, X as W, P as V, Q as G, V as H, W as K, Y, Z as J, $ as Q, a1 as Z, a4 as re, a5 as se, a6 as ae, a7 as ne, a8 as oe, a9 as ie, aa as ce, ab as le, ac as de, ad as ue, ae as me, af as he, ag as pe, ah as ge, ak as we, al as ve, am as be, an as Se, ao as _e, ap as xe, aq as Ie, ar as Ee, as as ke, at as Ce, au as Ae, av as De, aw as Te, ax as Ne, ay as Pe, az as Me, aA as Re, aB as Oe, aC as je, aG as $e } from "./vendor.js";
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
import { isDarkTheme } from "./app-themes.js";
import { attachCardTilt } from "./card-tilt.js";
// One delegated listener drives the 3D tilt on every screen.
if (typeof document !== "undefined") {
    if (document.body) attachCardTilt(document.body);
    else document.addEventListener("DOMContentLoaded", () => attachCardTilt(document.body), { once: true });
}

import { LS_KEYS as He } from "./constants.js";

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
        at.setItem(He.SOUND_SETTINGS, JSON.stringify(e));
    } catch {}
};

const toastApi = {
    success: (...e) => r.success(...e),
    error: (...e) => r.error(...e),
    info: (...e) => r.info(...e),
    warning: (...e) => r.warning(...e),
    loading: r.loading,
    promise: r.promise,
    custom: r.custom,
    message: r.message,
    dismiss: r.dismiss
}, pt = ({...e}) => {
    const [t, r] = s.useState("dark");
    return s.useEffect(() => {
        const e = () => {
            const e = document.documentElement.getAttribute("data-theme");
            r(isDarkTheme(e) ? "dark" : "light");
        };
        e();
        const t = new MutationObserver(e);
        return t.observe(document.documentElement, {
            attributes: !0,
            attributeFilter: [ "data-theme" ]
        }), () => t.disconnect();
    }, []), a.jsx(n, {
        theme: t,
        className: "toaster group",
        position: "top-center",
        toastOptions: {
            duration: 2e3,
            style: {
                backgroundColor: "var(--bg-secondary)",
                color: "var(--text-primary)",
                borderColor: "var(--border-color)",
                boxShadow: "0 4px 12px rgba(0, 0, 0, 0.3)"
            },
            classNames: {
                toast: "group toast group-[.toaster]:max-w-[400px] group-[.toaster]:w-[calc(100vw-2rem)]",
                description: "group-[.toast]:!text-[var(--text-secondary)]",
                actionButton: "group-[.toast]:!bg-[var(--accent-primary)] group-[.toast]:!text-white",
                cancelButton: "group-[.toast]:!bg-[var(--bg-tertiary)] group-[.toast]:!text-[var(--text-secondary)] group-[.toast]:!border-[var(--border-color)]"
            }
        },
        ...e
    });
}, gt = Object.freeze(Object.defineProperty({
    __proto__: null,
    Toaster: pt,
    toast: toastApi
}, Symbol.toStringTag, {
    value: "Module"
}));



import { CacheService, cacheService as Nr, cacheManager, shuffleArray as Fr, groupByThenFlatten as Ur } from "./cache-service.js";
import { LocalStorageService as $r, localStorageServiceClass, localStorageService as Br, localStorageServiceModule } from "./local-storage-service.js";
import { isValidUserId as Wr, parseUserIdFromJson as Vr, getUserId as Gr, getAllUserIds as Hr, isElectron as Kr, isTauri as Kr2, isNativeRuntime as Kr3, getElectronAPI as Yr, getPlatformInfo as Jr } from "./platform.js";



import { ResourceEventEmitter as us, resourceEventEmitter as ms } from "./resource-event-emitter.js";

// Event replay for late listeners — caches resourceDeleted events and
// replays them to callbacks registered after emission. Migrated
// from fix_myqbanks.js patchCoreModules() (F6); downloadComplete replay
// dropped with the download pipeline.
const __pendingEvents = [];
const originalMsOn = ms.on.bind(ms);
const originalMsEmit = ms.emit.bind(ms);
ms.emit = function(event) {
    if (event && event.type === "resourceDeleted") {
        __pendingEvents.push(event);
    }
    return originalMsEmit(event);
};
ms.on = function(type, callback) {
    const unsub = originalMsOn(type, callback);
    if (type === "resourceDeleted") {
        for (const event of __pendingEvents) {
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
  WHATS_NEW_SHOWN_KEY, APP_VERSION_KEY, APP_VERSION,
  useTheme, useNativePerformance,
  Dialog, DialogPortal, DialogOverlay, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription,
  BackupReminder, App, AppRoot
} from "./ui-components.js";

class ErrorBoundary extends s.Component {
    constructor(e) {
        super(e), t(this, "playClickSound", () => {}), t(this, "resetErrorBoundary", () => {
            this.setState({
                hasError: !1,
                error: null,
                errorInfo: null
            });
        }), t(this, "renderDefaultFallback", () => a.jsx("div", {
            className: "min-h-screen bg-[var(--bg-primary)] flex items-center justify-center p-4",
            children: a.jsxs("div", {
                className: "max-w-md w-full bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg p-6 shadow-lg",
                children: [ a.jsx("div", {
                    className: "flex items-center justify-center w-12 h-12 mx-auto mb-4 bg-red-100 dark:bg-red-900/20 rounded-full",
                    children: a.jsx("svg", {
                        className: "w-6 h-6 text-red-600 dark:text-red-400",
                        fill: "none",
                        stroke: "currentColor",
                        viewBox: "0 0 24 24",
                        children: a.jsx("path", {
                            strokeLinecap: "round",
                            strokeLinejoin: "round",
                            strokeWidth: 2,
                            d: "M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                        })
                    })
                }), a.jsx("h2", {
                    className: "text-xl font-bold text-center text-[var(--text-primary)] mb-2",
                    children: "Something went wrong"
                }), a.jsx("p", {
                    className: "text-center text-[var(--text-secondary)] mb-4",
                    children: "We encountered an unexpected error. Don't worry, your progress has been saved."
                }), this.state.error && a.jsxs("details", {
                    className: "mb-4 p-3 bg-[var(--bg-tertiary)] rounded-lg",
                    children: [ a.jsx("summary", {
                        className: "cursor-pointer text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                        children: "Error Details"
                    }), a.jsxs("pre", {
                        className: "mt-2 text-xs text-[var(--text-secondary)] overflow-auto",
                        children: [ this.state.error.toString(), this.state.errorInfo?.componentStack && a.jsxs(a.Fragment, {
                            children: [ "\n\n", this.state.errorInfo.componentStack ]
                        }) ]
                    }) ]
                }), a.jsxs("div", {
                    className: "flex gap-3",
                    children: [ a.jsx("button", {
                        onClick: this.resetErrorBoundary,
                        className: "flex-1 px-4 py-2 bg-[var(--accent-primary)] text-white rounded-lg hover:bg-[var(--accent-primary)]/90 transition-colors font-medium",
                        children: "Try Again"
                    }), a.jsx("button", {
                        onClick: () => {
                            window.location.href = "/";
                        },
                        className: "flex-1 px-4 py-2 bg-[var(--bg-tertiary)] text-[var(--text-primary)] rounded-lg hover:bg-[var(--bg-tertiary)]/80 transition-colors font-medium border border-[var(--border-color)]",
                        children: "Go Home"
                    }) ]
                }), a.jsx("p", {
                    className: "mt-4 text-xs text-center text-[var(--text-secondary)]",
                    children: "If this problem persists, please contact support."
                }) ]
            })
        })), t(this, "renderGameModeFallback", () => a.jsx("div", {
            className: "min-h-screen bg-[var(--bg-primary)] flex items-center justify-center p-4",
            children: a.jsxs("div", {
                className: "max-w-lg w-full bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-lg p-8 shadow-lg text-center",
                children: [ a.jsx("div", {
                    className: "flex items-center justify-center w-16 h-16 mx-auto mb-6 bg-red-100 dark:bg-red-900/20 rounded-full",
                    children: a.jsx("svg", {
                        className: "w-8 h-8 text-red-600 dark:text-red-400",
                        fill: "none",
                        stroke: "currentColor",
                        viewBox: "0 0 24 24",
                        children: a.jsx("path", {
                            strokeLinecap: "round",
                            strokeLinejoin: "round",
                            strokeWidth: 2,
                            d: "M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                        })
                    })
                }), a.jsxs("h2", {
                    className: "text-2xl font-bold text-[var(--text-primary)] mb-3",
                    children: [ this.props.modeName || "Game Mode", " Error" ]
                }), a.jsxs("p", {
                    className: "text-[var(--text-secondary)] mb-6",
                    children: [ "We encountered an issue loading ", this.props.modeName || "this game mode", ". Your progress has been saved and you can try again or return to the home screen." ]
                }), a.jsxs("div", {
                    className: "flex flex-col sm:flex-row gap-3 justify-center",
                    children: [ a.jsx("button", {
                        onClick: () => {
                            this.playClickSound(), this.props.onReset && this.props.onReset(), window.location.reload();
                        },
                        className: "px-6 py-3 bg-[var(--accent-primary)] text-white rounded-lg hover:bg-[var(--accent-primary)]/90 transition-colors font-medium",
                        children: "Retry"
                    }), a.jsx("button", {
                        onClick: () => {
                            this.playClickSound(), window.location.href = "/";
                        },
                        className: "px-6 py-3 bg-[var(--bg-tertiary)] text-[var(--text-primary)] rounded-lg hover:bg-[var(--bg-tertiary)]/80 transition-colors font-medium border border-[var(--border-color)]",
                        children: "Back to Home"
                    }) ]
                }), a.jsxs("div", {
                    className: "mt-6 p-4 bg-[var(--bg-tertiary)] rounded-lg",
                    children: [ a.jsx("p", {
                        className: "text-sm text-[var(--text-secondary)]",
                        children: a.jsx("strong", {
                            children: "Troubleshooting tips:"
                        })
                    }), a.jsxs("ul", {
                        className: "text-sm text-[var(--text-secondary)] text-left mt-2 space-y-1",
                        children: [ a.jsx("li", {
                            children: "â€¢ Check your internet connection"
                        }), a.jsx("li", {
                            children: "â€¢ Clear your browser cache"
                        }), a.jsx("li", {
                            children: "â€¢ Try a different browser"
                        }), a.jsx("li", {
                            children: "â€¢ Contact support if the issue persists"
                        }) ]
                    }) ]
                }) ]
            })
        })), t(this, "renderMinimalFallback", () => a.jsx("div", {
            className: "min-h-screen flex items-center justify-center bg-[var(--bg-primary)]",
            children: a.jsx("div", {
                className: "max-w-md w-full bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded-xl p-6 shadow-2xl",
                children: a.jsxs("div", {
                    className: "text-center",
                    children: [ a.jsx("div", {
                        className: "text-6xl mb-4",
                        children: "ðŸ˜µ"
                    }), a.jsx("h2", {
                        className: "text-2xl font-bold text-[var(--text-primary)] mb-4",
                        children: "Something went wrong"
                    }), a.jsx("p", {
                        className: "text-[var(--text-secondary)] mb-6",
                        children: "An unexpected error occurred. Please refresh the page or try again later."
                    }), a.jsxs("div", {
                        className: "space-y-3",
                        children: [ a.jsx("button", {
                            onClick: () => {
                                this.playClickSound(), window.location.reload();
                            },
                            className: "w-full px-4 py-2 bg-[var(--accent-primary)] text-white font-bold rounded-lg hover:bg-[var(--accent-primary-hover)] transition-colors",
                            children: "Refresh Page"
                        }), a.jsx("button", {
                            onClick: () => {
                                this.playClickSound(), this.resetErrorBoundary();
                            },
                            className: "w-full px-4 py-2 bg-[var(--bg-tertiary)] text-[var(--text-primary)] font-bold rounded-lg hover:bg-[var(--border-color)] transition-colors",
                            children: "Try Again"
                        }) ]
                    }), !1 ]
                })
            })
        })), this.state = {
            hasError: !1,
            error: null,
            errorInfo: null
        };
    }
    static getDerivedStateFromError(e) {
        return {
            hasError: !0,
            error: e
        };
    }
    componentDidCatch(e, t) {
        logger.error("ErrorBoundary caught an error", e, "ErrorBoundary");
        try {
            tt(e, "game" === this.props.mode ? `GameMode-${this.props.modeName}` : "ErrorBoundary", {
                componentStack: t.componentStack,
                severity: "high"
            });
        } catch (r) {
            logger.warn("ErrorBoundary", "Error logging service failed");
        }
        this.props.onError && this.props.onError(e, t), "game" === this.props.mode && this.props.onReset && logger.error(`Error in ${this.props.modeName} mode`, e, "ErrorBoundary"), 
        this.setState({
            errorInfo: t
        });
    }
    componentDidUpdate(e) {
        this.state.hasError && this.props.resetKeys && e.resetKeys && this.props.resetKeys.some((t, r) => t !== e.resetKeys[r]) && this.resetErrorBoundary();
    }
    render() {
        if (this.state.hasError) {
            if (this.props.fallback) return this.props.fallback;
            switch (this.props.mode) {
              case "game":
                return this.renderGameModeFallback();

              case "minimal":
                return this.renderMinimalFallback();

              default:
                return this.renderDefaultFallback();
            }
        }
        return this.props.children;
    }
}

const GameErrorBoundary = ({children: e, modeName: t, onReset: r, enableSound: s = !0}) => a.jsx(ErrorBoundary, {
    mode: "game",
    modeName: t,
    onReset: r,
    enableSound: s,
    children: e
}), Ks = "Please check your internet connection and try again.", Ys = "The request took too long. Please check your connection and try again.", Qs = {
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


function cn(...e) {
    return U($(e));
}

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
    className: cn("data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-[99998] bg-black/60 backdrop-blur-sm", e),
    ...t
}));

SheetOverlay.displayName = q.displayName;

const SheetContent = s.forwardRef(({className: e, children: t, side: r = "right", hideClose: s = !1, ...n}, o) => a.jsxs(SheetPortal, {
    children: [ a.jsx(SheetOverlay, {}), a.jsxs(B, {
        ref: o,
        "aria-describedby": void 0,
        "data-slot": "sheet-content",
        className: cn("bg-background data-[state=open]:animate-in data-[state=closed]:animate-out fixed z-[99999] flex flex-col gap-4 shadow-lift transition ease-in-out data-[state=closed]:duration-300 data-[state=open]:duration-500", "right" === r && "data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm", "left" === r && "data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm", "top" === r && "data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top inset-x-0 top-0 h-auto border-b", "bottom" === r && "data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom inset-x-0 bottom-0 h-auto border-t", e),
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

async function wa(e, t) {
    return;
}

SheetContent.displayName = B.displayName;

const useHaptics = () => {
    const e = { light: async () => {}, medium: async () => {}, heavy: async () => {}, success: async () => {}, error: async () => {}, warning: async () => {}, gameSuccess: async () => {}, gameError: async () => {} };
    return s.useMemo(() => ({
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
    }), [ e ]);
}, xa = {
    Home: 0,
    ArticleReview: 3,
    SessionSetup: 5,
    Profile: 6,
    Qbanks: 13,
    Flashcards: 14,
    Lectures: 15,
    Notebook: 16,
    ResourceManagement: 17
};


const FeatureErrorBoundary = ({children: e, featureName: t, onError: r}) => {
    const s = a.jsx("div", {
        style: {
            background: "var(--bg-secondary)",
            border: "1px solid var(--border-color)",
            borderRadius: "0.75rem",
            padding: "1.5rem",
            margin: "1rem 0"
        },
        children: a.jsxs("div", {
            style: {
                display: "flex",
                alignItems: "flex-start",
                gap: "0.75rem"
            },
            children: [ a.jsx("div", {
                style: {
                    width: "2.5rem",
                    height: "2.5rem",
                    background: "var(--accent-primary, #6366f1)",
                    borderRadius: "50%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    opacity: .9
                },
                children: a.jsx("svg", {
                    width: "20",
                    height: "20",
                    fill: "none",
                    strokeLinecap: "round",
                    strokeLinejoin: "round",
                    strokeWidth: "2",
                    viewBox: "0 0 24 24",
                    stroke: "#fff",
                    children: a.jsx("path", {
                        d: "M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                    })
                })
            }), a.jsxs("div", {
                style: {
                    flex: 1
                },
                children: [ a.jsxs("h3", {
                    style: {
                        color: "var(--text-primary)",
                        fontWeight: 600,
                        marginBottom: "0.25rem",
                        fontSize: "1rem"
                    },
                    children: [ t, " Unavailable" ]
                }), a.jsx("p", {
                    style: {
                        color: "var(--text-secondary)",
                        fontSize: "0.875rem",
                        marginBottom: "0.75rem",
                        lineHeight: 1.5
                    },
                    children: "This feature encountered an error and couldn't load. The rest of the app should work normally."
                }), a.jsx("button", {
                    onClick: () => window.location.reload(),
                    style: {
                        padding: "0.5rem 1rem",
                        background: "var(--accent-primary, #6366f1)",
                        color: "#fff",
                        fontSize: "0.875rem",
                        fontWeight: 500,
                        borderRadius: "0.375rem",
                        border: "none",
                        cursor: "pointer",
                        transition: "opacity 0.2s"
                    },
                    onMouseEnter: e => e.currentTarget.style.opacity = "0.85",
                    onMouseLeave: e => e.currentTarget.style.opacity = "1",
                    children: "Reload Page"
                }) ]
            }) ]
        })
    });
    return a.jsx(ErrorBoundary, {
        fallback: s,
        onError: e => {
            logger.error(`Error in ${t}`, e, "FeatureErrorBoundary"), r?.(e);
        },
        children: e
    });
};

function lazyWithRetry(e, t = 2, r = 1500) {
    return D.lazy(() => retryImport(e, t, r));
}

function retryImport(e, t, r) {
    return e().catch(s => {
        if (t <= 0 || !navigator.onLine) throw s;
        return new Promise((s, a) => {
            setTimeout(() => {
                retryImport(e, t - 1, r).then(s, a);
            }, r);
        });
    });
}

const LoadingScreen = ({text: e = "Loading", subtitle: t, size: r = "md", fullScreen: s = !1}) => {
    const n = s ? "min-h-screen flex items-center justify-center bg-[var(--bg-primary)]" : "flex items-center justify-center py-16";
    return a.jsx("div", {
        className: n,
        children: a.jsxs("div", {
            className: "max-w-md px-4 text-center",
            children: [ a.jsx("div", {
                className: "w-10 h-10 rounded-full border-4 border-[var(--border-color)] border-t-[var(--accent-primary)] animate-spin mx-auto"
            }), a.jsx("div", {
                className: "mt-5",
                style: {
                    color: "var(--text-secondary)",
                    fontFamily: "var(--font-sans, Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif)",
                    fontSize: "16px",
                    fontWeight: 700,
                    lineHeight: "1.35"
                },
                children: e
            }), t && a.jsx("p", {
                className: "text-sm mt-4",
                style: {
                    color: "var(--text-secondary)"
                },
                children: t
            }) ]
        })
    });
}, Ra = lazyWithRetry(() => I(() => import("./HomeScreen.js"), __vite__mapDeps([ 8, 0 ]), import.meta.url)), Oa = lazyWithRetry(() => I(() => import("./SessionSetup.js"), __vite__mapDeps([ 9, 0, 10, 11, 12 ]), import.meta.url)), ja = lazyWithRetry(() => I(() => import("./SessionSetupWrapper.js"), __vite__mapDeps([ 13, 0, 9, 10, 11, 12 ]), import.meta.url)), Ua = lazyWithRetry(() => I(() => import("./ArticleMode.js"), __vite__mapDeps([ 21, 0, 22, 23, 24, 25, 26, 17, 27, 15, 4, 28, 29, 30, 31 ]), import.meta.url)), qa = lazyWithRetry(() => I(() => import("./UserSettings.js"), __vite__mapDeps([ 28, 0, 27, 24, 5 ]), import.meta.url)), za = lazyWithRetry(() => I(() => import("./qbank.js"), __vite__mapDeps([ 30, 0, 21, 22, 23, 24, 25, 26, 16, 14, 4, 27, 28, 32, 7 ]), import.meta.url)), Wa = lazyWithRetry(() => I(() => import("./FlashcardModeWrapper.js"), __vite__mapDeps([ 0, 25, 26, 16, 23, 27 ]), import.meta.url)), Va = () => null, Ga = ({gameMode: e, setupMode: t, filterOptions: r, gameLogic: n, theme: o, onStartSetup: i, onStartSession: c, onSessionEnd: l, onReturnToSetup: d, onLogout: u, setGameMode: m, setTheme: h, onVideoPlayerStateChange: g, onFooterVisibilityChange: f, profileInitialTab: y}) => {
    const {user: w} = ks();
    return a.jsx(s.Suspense, {
        fallback: a.jsx("div", {}),
        children: (() => {
            switch (e) {
              case xa.SessionSetup:
                return a.jsx(s.Suspense, {
                    fallback: a.jsx(LoadingScreen, {
                        text: "Loading Session Setup...",
                        fullScreen: !0
                    }),
                    children: a.jsx(Oa, {
                        onStart: (e, t) => {
                            c(e, t || "random");
                        },
                        onBack: l,
                        baseMode: t,
                        onLogout: u,
                        completedCaseIds: n.completedCaseIds || []
                    })
                });

              case xa.ArticleReview:
                return a.jsx(GameErrorBoundary, {
                    modeName: "Study Articles",
                    onReset: l,
                    children: a.jsx(s.Suspense, {
                        fallback: a.jsx("div", {
                            className: "flex items-center justify-center h-screen",
                            children: a.jsx(LoadingScreen, {
                                text: "Loading Libraries",
                                size: "md"
                            })
                        }),
                        children: a.jsx("div", {
                            className: "h-full",
                            children: a.jsx(Ua, {
                                onBack: l
                            })
                        })
                    })
                });

              case xa.Profile:
                return a.jsx(FeatureErrorBoundary, {
                    featureName: "Profile",
                    children: a.jsx(s.Suspense, {
                        fallback: a.jsx(LoadingScreen, {
                            text: "Loading Profile...",
                            fullScreen: !0
                        }),
                        children: a.jsx(qa, {
                            gameLogic: n,
                            onLogout: u,
                            username: w?.username || "User",
                            currentTheme: o,
                            setTheme: h,
                            setGameMode: m,
                            initialTab: y
                        })
                    })
                });

              case xa.Qbanks:
                return a.jsx(GameErrorBoundary, {
                    modeName: "Qbanks",
                    onReset: () => m(xa.Home),
                    children: a.jsx(s.Suspense, {
                        fallback: a.jsx(LoadingScreen, {
                            text: "Loading Qbanks...",
                            fullScreen: !0
                        }),
                        children: a.jsx(za, {
                            onBack: () => m(xa.Home),
                            onNavigateToArticleMode: () => m(xa.ArticleReview),
                            recordQbankSession: n.recordQbankSession
                        })
                    })
                });

              case xa.Flashcards:
                return a.jsx(FeatureErrorBoundary, {
                    featureName: "Flashcards",
                    children: a.jsx(s.Suspense, {
                        fallback: a.jsx(LoadingScreen, {
                            text: "Loading Flashcards...",
                            fullScreen: !0
                        }),
                        children: a.jsx(Wa, {
                            onBack: () => m(xa.Home),
                            onViewStateChange: g,
                            recordFlashcardSession: n.recordFlashcardSession
                        })
                    })
                });

              default:
                return a.jsx(s.Suspense, {
                    fallback: null,
                    children: a.jsx("div", {
                        className: "w-full flex-1 flex flex-col",
                        children: a.jsx(Ra, {
                            onStartSetup: i
                        })
                    })
                });
            }
        })()
    });
}, Ha = /ipad|android(?!.*mobile)/i, Ka = () => "undefined" != typeof navigator && Ha.test(navigator.userAgent.toLowerCase()), Ya = () => {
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

export { importContentFonts, deleteContentFont, setContentFontEnabled, currentContentFont, listContentFonts, selectContentFont, previewFontFamily, releaseFontPreviewFaces, Gr as getUserId, resolveErrorKind, ms as resourceEventEmitter, useDeviceViewport, Un as platformDetector, xa as NAV_MODES, et as safeAsyncTuple, tt as logError, Qs as UPDATE_MESSAGES, assetUrl, Yr as getElectronAPI, Ai as dataExportService, cn, it as initSoundSettings, DEFAULT_SOUND_SETTINGS, ct as saveSoundSettings, iconPath, Gn as questionBankProgressService, si as useTheme, iconUrl, Ur as groupByThenFlatten, ai as getThemeColors, jn as processQbankHtml, On as decodeHtmlEntities, En as ARTICLE_DATABASES, Xs as BOOKMARK_MESSAGES, vi as Dialog, _i as DialogContent, xi as DialogHeader, Ei as DialogTitle, Ii as DialogFooter, ki as DialogDescription, Tn as BaseSessionAdapter, Lb as LibraryAdapter, Qb as QuestionBankAdapter, Sheet, SheetContent, SheetTitle, SheetDescription, Nr as cacheService, ro as localResourceLoader, ks as offlineSession, at as safeLocalStorage, He as LS_KEYS, Kr as isElectron, Jr as getPlatformInfo, logger, bs as unifiedResourceManager, qn as unifiedDatabaseService, toastApi, useHaptics, LoadingScreen };

// Keyboard cursor (Settings -> Preferences). The module attaches its listeners
// once and stays inert until the preference is on; nothing here touches the
// boot path when the toggle is off.
import { initKeyboardCaret } from "./keyboard-caret.js";
initKeyboardCaret();

// Notebook: one-time legacy import into notes.db (no-op on web/dev or when
// already migrated). Runs after the user-data repository has booted.
import { initNotes } from "./notes-service.js";
initNotes();
