// ----------------------------------------------------------------
// UserSettings.js — User settings and profile page
// ----------------------------------------------------------------
// Full user settings page with profile management, theme selection,
// AI configuration, device info display, and account controls.
// Uses Switch for toggles, geminiService for AI settings, and
// deviceDisplay for platform info.
//
// Exports: default (ProfilePage)
// Imports: vendor.js (React, Radix), index.js (state/hooks/services),
//          switch.js, geminiService.js, deviceDisplay.js
// Used by: App router, navigation system
// ----------------------------------------------------------------

const __vite__mapDeps = (i, m = __vite__mapDeps, d = m.f || (m.f = [ "./index.js", "./vendor.js", "./index.css" ])) => i.map(i => d[i]);

import { b as e, ad as t, aI as a, _ as s, r, U as i, B as n, X as o, bd as l, aB as c, E as d, H as m, ba as x, aZ as u, be as p, a9 as h, bf as v, a2 as g, C as b, y, L as f, ap as j, bg as w, a7 as N, bh as k, fileDown as FileDownIcon, fileUp as FileUpIcon, bj as S, a6 as E, bk as I, aQ as P, aX as D, bl as _, az as T, a8 as M, af as F, ae as U, ak as L, bm as R, bn as z, aA as B, al as $, R as O } from "./vendor.js";

import { assetUrl, safeLocalStorage as X, useHaptics as J, LoadingScreen as ee, LS_KEYS as ae, logger as ne, darkThemes as xe, isElectron as ue, UPDATE_MESSAGES as pe, getElectronAPI as he, dataExportService as ve, cn as ge, offlineSession as be, initSoundSettings as je, DEFAULT_SOUND_SETTINGS as we, saveSoundSettings as Ne, unifiedResourceManager as unifiedResourceManager } from "./index.js";
import { importContentFonts, deleteContentFont, setContentFontEnabled, currentContentFont, listContentFonts, selectContentFont, previewFontFamily, releaseFontPreviewFaces } from "./index.js";
import { deleteDatabaseFile, storageBreakdown } from "./wasm-runtime.js";
import { readImportedResources, writeImportedResources } from "./unified-resource-manager.js";

import { listQbankIdentities, listReaderLibraries, readLibraryMap, setLibraryLink, clearLibraryLink, suggestLibraryFor } from "./qbank-library-map.js";

import { readAppearanceMap, setAppearanceLink, clearAppearanceLink, APPEARANCE_OPTIONS, DEFAULT_APPEARANCE } from "./qbank-appearance-map.js";

import { getQbankSessionMaxQuestions, setQbankSessionMaxQuestions, DEFAULT_QBANK_SESSION_MAX_QUESTIONS, QBANK_SESSION_MAX_QUESTIONS_LIMIT, readTopicFilterEnabled, writeTopicFilterEnabled } from "./qbank-session-prefs.js";

import { readHighlightFullWords, writeHighlightFullWords, readHighlightToolbarLayout, writeHighlightToolbarLayout, HIGHLIGHT_TOOLBAR_LAYOUT } from "./highlight-word.js";

import { readKeyboardCaretEnabled, writeKeyboardCaretEnabled, readSelectToHighlight, writeSelectToHighlight, readMulticolorCaret, writeMulticolorCaret } from "./keyboard-caret.js";
import { SHORTCUT_SECTIONS as ALL_SHORTCUT_SECTIONS, KEYBOARD_CURSOR_SHORTCUTS as KEYBOARD_CURSOR_KEYS } from "./app-shortcuts.js";

import { Switch as Ce } from "./switch.js";

import { geminiClient as Ae } from "./geminiService.js";

import { getDeviceDisplayName as Se, getPlatformName as Ee, getPlatformIcon as Ie } from "./deviceDisplay.js";

import { ImportProgressModal as ImportProgressModal } from "./ui-components.js";

function ApiKeysDialog({open: t, initialKeys: a, onSave: s, onClose: i}) {
    const [n, l] = r.useState([ ...a ]), [c, p] = r.useState({}), g = r.useRef(null);
    return r.useEffect(() => {
        t && l([ ...a ]);
    }, [ t, a ]), t ? h.createPortal(e.jsx("div", {
        ref: g,
        className: "fixed inset-0 z-[9999] flex items-center justify-center",
        style: {
            backgroundColor: "rgba(0,0,0,0.45)"
        },
        onClick: e => {
            e.target === g.current && i();
        },
        children: e.jsxs("div", {
            className: "relative w-full mx-4 rounded-2xl shadow-2xl overflow-hidden",
            style: {
                maxWidth: "480px",
                backgroundColor: "var(--bg-primary)",
                border: "1px solid var(--border-color)"
            },
            children: [ e.jsxs("div", {
                className: "flex items-center justify-between px-5 py-4",
                style: {
                    borderBottom: "1px solid var(--border-color)"
                },
                children: [ e.jsxs("div", {
                    className: "flex items-center gap-2.5",
                    children: [ e.jsx("div", {
                        className: "w-8 h-8 rounded-full bg-gradient-to-r from-blue-500 to-violet-500 flex items-center justify-center",
                        children: e.jsx(v, {
                            size: 15,
                            className: "text-white"
                        })
                    }), e.jsxs("div", {
                        children: [ e.jsx("h3", {
                            className: "text-sm font-bold",
                            style: {
                                color: "var(--text-primary)"
                            },
                            children: "Additional API Keys"
                        }), e.jsxs("p", {
                            className: "text-[11px]",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: [ "Up to ", 4, " extra keys for rate-limit fallback" ]
                        }) ]
                    }) ]
                }), e.jsx("button", {
                    onClick: i,
                    className: "p-1.5 rounded-lg transition-colors",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    onMouseEnter: e => e.currentTarget.style.backgroundColor = "var(--bg-secondary)",
                    onMouseLeave: e => e.currentTarget.style.backgroundColor = "transparent",
                    children: e.jsx(o, {
                        size: 18
                    })
                }) ]
            }), e.jsxs("div", {
                className: "px-5 py-4 space-y-3 max-h-[50vh] overflow-y-auto",
                children: [ e.jsx("p", {
                    className: "text-xs leading-relaxed",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: "Adding multiple API keys helps avoid rate limits. When one key is throttled, the app automatically switches to the next available key."
                }), 0 === n.length && e.jsxs("div", {
                    className: "text-center py-6 rounded-xl",
                    style: {
                        backgroundColor: "var(--bg-secondary)"
                    },
                    children: [ e.jsx(v, {
                        size: 28,
                        className: "mx-auto mb-2",
                        style: {
                            color: "var(--text-secondary)",
                            opacity: .5
                        }
                    }), e.jsx("p", {
                        className: "text-xs",
                        style: {
                            color: "var(--text-secondary)"
                        },
                        children: "No additional keys yet. Click the button below to add one."
                    }) ]
                }), n.map((t, a) => e.jsxs("div", {
                    className: "flex items-center gap-2",
                    children: [ e.jsx("span", {
                        className: "text-[11px] font-bold shrink-0 w-5 h-5 rounded-full flex items-center justify-center",
                        style: {
                            backgroundColor: "var(--accent-primary)",
                            color: "#fff"
                        },
                        children: a + 2
                    }), e.jsxs("div", {
                        className: "relative flex-1",
                        children: [ e.jsx("input", {
                            type: c[a] ? "text" : "password",
                            value: t,
                            onChange: e => ((e, t) => {
                                const a = [ ...n ];
                                a[e] = t, l(a);
                            })(a, e.target.value),
                            placeholder: "AIzaSy...",
                            className: "w-full px-3 py-2 pr-11 rounded-lg text-sm outline-none transition-colors",
                            style: {
                                backgroundColor: "var(--bg-secondary)",
                                color: "var(--text-primary)",
                                border: "1px solid var(--border-color)"
                            },
                            onFocus: e => e.currentTarget.style.borderColor = "var(--accent-primary)",
                            onBlur: e => e.currentTarget.style.borderColor = "var(--border-color)"
                        }), e.jsx("button", {
                            onClick: () => p(e => ({
                                ...e,
                                [a]: !e[a]
                            })),
                            className: "absolute right-1 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: c[a] ? e.jsx(d, {
                                size: 14
                            }) : e.jsx(m, {
                                size: 14
                            })
                        }) ]
                    }), e.jsx("button", {
                        onClick: () => (e => {
                            l(n.filter((t, a) => a !== e)), p(t => {
                                const a = {
                                    ...t
                                };
                                return delete a[e], a;
                            });
                        })(a),
                        className: "p-1.5 rounded-lg transition-colors shrink-0",
                        style: {
                            color: "var(--incorrect, #ef4444)"
                        },
                        onMouseEnter: e => e.currentTarget.style.backgroundColor = "rgba(239,68,68,0.1)",
                        onMouseLeave: e => e.currentTarget.style.backgroundColor = "transparent",
                        title: "Remove this key",
                        children: e.jsx(u, {
                            size: 14
                        })
                    }) ]
                }, a)), n.length < 4 && e.jsxs("button", {
                    onClick: () => {
                        n.length < 4 && l([ ...n, "" ]);
                    },
                    className: "w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-medium transition-colors",
                    style: {
                        border: "1px dashed var(--border-color)",
                        color: "var(--accent-primary)"
                    },
                    onMouseEnter: e => e.currentTarget.style.backgroundColor = "var(--bg-secondary)",
                    onMouseLeave: e => e.currentTarget.style.backgroundColor = "transparent",
                    children: [ e.jsx(x, {
                        size: 14
                    }), "Add Key ", n.length + 2, " of 5" ]
                }) ]
            }), e.jsxs("div", {
                className: "flex items-center justify-end gap-2 px-5 py-3.5",
                style: {
                    borderTop: "1px solid var(--border-color)"
                },
                children: [ e.jsx("button", {
                    onClick: i,
                    className: "px-4 py-2 rounded-lg text-xs font-medium transition-colors",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    onMouseEnter: e => e.currentTarget.style.backgroundColor = "var(--bg-secondary)",
                    onMouseLeave: e => e.currentTarget.style.backgroundColor = "transparent",
                    children: "Cancel"
                }), e.jsx("button", {
                    onClick: () => {
                        s(n.filter(e => e.trim().length > 0)), i();
                    },
                    className: "px-4 py-2 rounded-lg text-xs font-medium text-white transition-colors",
                    style: {
                        backgroundColor: "var(--accent-primary)"
                    },
                    children: "Save Keys"
                }) ]
            }) ]
        })
    }), document.body) : null;
}

function AiSettingsPanel() {
    const t = Ae.getSettings(), [a, s] = r.useState(t.enabled), [i, n] = r.useState(t.apiKey), [l, h] = r.useState(t.additionalApiKeys ?? []), [v, g] = r.useState(!1), [b, y] = r.useState(!1), [f, j] = r.useState(!1), [w, N] = r.useState(!1), k = r.useCallback(e => {
        s(e), Ae.saveSettings({
            enabled: e,
            apiKey: i,
            additionalApiKeys: l
        });
    }, [ i, l ]), C = r.useCallback(() => {
        Ae.saveSettings({
            enabled: a,
            apiKey: i.trim(),
            additionalApiKeys: l
        }), y(!0), setTimeout(() => y(!1), 2e3);
    }, [ a, i, l ]), A = r.useCallback(() => {
        n(""), y(!1), Ae.saveSettings({
            enabled: !1,
            apiKey: "",
            additionalApiKeys: []
        }), s(!1), h([]);
    }, []), S = r.useCallback(e => {
        h(e), Ae.saveSettings({
            enabled: a,
            apiKey: i,
            additionalApiKeys: e
        });
    }, [ a, i ]), E = (i.trim().length > 10 ? 1 : 0) + l.filter(e => e.trim().length > 10).length;
    return e.jsxs(SettingsCard, {
        title: "AI features",
        description: "Gemini explanations and hints using your own API key.",
        collapsible: !0,
        icon: e.jsx(c, {
            size: 16
        }),
        children: [ e.jsxs("div", {
            className: "space-y-3 max-w-lg",
            children: [ e.jsxs("div", {
                className: "flex items-center justify-between",
                children: [ e.jsxs("div", {
                    className: "flex items-center gap-3",
                    children: [ e.jsxs("div", {
                        children: [ e.jsx("div", {
                            className: "text-[var(--text-primary)] font-medium",
                            children: "Enable AI"
                        }), e.jsx("div", {
                            className: "text-[var(--text-secondary)] text-sm",
                            children: a ? "On" : "Off"
                        }) ]
                    }) ]
                }), e.jsx("div", {
                    className: "shrink-0 ml-4",
                    children: e.jsx(Ce, {
                        checked: a,
                        onCheckedChange: k
                    })
                }) ]
            }), e.jsxs("div", {
                className: "space-y-2",
                children: [ e.jsxs("div", {
                    className: "flex items-center justify-between",
                    children: [ e.jsx("label", {
                        className: "text-sm font-medium text-[var(--text-primary)]",
                        children: "Google Gemini API Key"
                    }), E > 0 && e.jsxs("span", {
                        className: "text-[10px] font-semibold px-2 py-0.5 rounded-full",
                        style: {
                            backgroundColor: "var(--accent-primary)",
                            color: "#fff",
                            opacity: .85
                        },
                        children: [ E, " key", E > 1 ? "s" : "", " active" ]
                    }) ]
                }), e.jsxs("div", {
                    className: "flex gap-2",
                    children: [ e.jsxs("div", {
                        className: "relative flex-1",
                        children: [ e.jsx("input", {
                            type: v ? "text" : "password",
                            value: i,
                            onChange: e => {
                                n(e.target.value), y(!1);
                            },
                            placeholder: "AIzaSy...",
                            className: "w-full px-3 py-2 pr-12 rounded-lg text-sm outline-none transition-colors",
                            style: {
                                backgroundColor: "var(--bg-secondary)",
                                color: "var(--text-primary)",
                                border: "1px solid var(--border-color)"
                            },
                            onFocus: e => e.currentTarget.style.borderColor = "var(--accent-primary)",
                            onBlur: e => e.currentTarget.style.borderColor = "var(--border-color)"
                        }), e.jsx("button", {
                            onClick: () => g(!v),
                            className: "absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: v ? e.jsx(d, {
                                size: 16
                            }) : e.jsx(m, {
                                size: 16
                            })
                        }) ]
                    }), e.jsxs("button", {
                        onClick: () => N(!0),
                        className: "shrink-0 w-10 h-10 flex items-center justify-center rounded-lg transition-colors relative",
                        style: {
                            backgroundColor: "var(--bg-secondary)",
                            border: "1px solid var(--border-color)",
                            color: "var(--accent-primary)"
                        },
                        onMouseEnter: e => e.currentTarget.style.borderColor = "var(--accent-primary)",
                        onMouseLeave: e => e.currentTarget.style.borderColor = "var(--border-color)",
                        title: "Manage additional API keys",
                        children: [ e.jsx(x, {
                            size: 18
                        }), l.length > 0 && e.jsx("span", {
                            className: "absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full text-[9px] font-bold flex items-center justify-center",
                            style: {
                                backgroundColor: "var(--accent-primary)",
                                color: "#fff"
                            },
                            children: l.length
                        }) ]
                    }) ]
                }), e.jsxs("div", {
                    className: "flex items-center gap-2 pt-1",
                    children: [ e.jsx("button", {
                        onClick: C,
                        disabled: !i.trim(),
                        className: "px-3 py-1.5 rounded text-xs font-medium transition-colors disabled:opacity-50",
                        style: {
                            backgroundColor: "var(--accent-primary)",
                            color: "#ffffff"
                        },
                        children: b ? "Saved ✓" : "Save"
                    }), i && e.jsxs("button", {
                        onClick: A,
                        className: "flex items-center gap-1 px-3 py-1.5 rounded text-xs font-medium transition-colors",
                        style: {
                            color: "var(--incorrect, #ef4444)"
                        },
                        children: [ e.jsx(u, {
                            size: 12
                        }), "Clear" ]
                    }) ]
                }) ]
            }) ]
        }), e.jsx(ApiKeysDialog, {
            open: w,
            initialKeys: l,
            onSave: S,
            onClose: () => N(!1)
        }) ]
    });
}

// One compact shell for every settings panel. `collapsible` starts closed so
// long, resource-driven lists don't push the rest of the page away; the user
// opens them only when they want to make a change.
const SettingsCard = ({icon: t, title: a, description: s, tone: i, children: n, collapsible: c = !1, badge: l, headerAction: A}) => {
    const [open, setOpen] = r.useState(!c);
    const titleNode = e.jsxs(e.Fragment, {
        children: [ e.jsx("h2", {
            className: "text-sm font-semibold text-[var(--text-primary)] leading-tight truncate",
            children: a
        }), !c && s && e.jsx("p", {
            className: "text-xs text-[var(--text-secondary)] mt-0.5 leading-snug",
            children: s
        }) ]
    });
    return e.jsxs("section", {
        className: "rounded-xl border border-[var(--border-color)]/60 bg-[var(--bg-tertiary)]",
        style: { overflow: "hidden" },
        children: [ e.jsxs("div", {
            className: "flex items-center gap-3 px-3 py-2",
            children: [ e.jsx("span", {
                className: "w-6 h-6 shrink-0 rounded-lg flex items-center justify-center",
                style: {
                    backgroundColor: "danger" === i ? "var(--incorrect, #ef4444)" : "var(--accent-primary)",
                    color: "#ffffff"
                },
                children: t
            }), c ? e.jsx("button", {
                type: "button",
                onClick: () => setOpen(v => !v),
                className: "min-w-0 flex-1 text-left",
                children: titleNode
            }) : e.jsx("div", { className: "min-w-0 flex-1", children: titleNode }), l != null && e.jsx("span", {
                className: "text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0",
                style: { backgroundColor: "var(--bg-primary)", color: "var(--text-secondary)" },
                children: l
            }), A, c && e.jsx("button", {
                type: "button",
                onClick: () => setOpen(v => !v),
                className: "shrink-0 p-1 rounded-md text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                "aria-label": (open ? "Collapse " : "Expand ") + a,
                "aria-expanded": open,
                children: e.jsx("svg", {
                    width: 16, height: 16, viewBox: "0 0 24 24", fill: "none",
                    stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round",
                    style: { transform: open ? "rotate(180deg)" : "rotate(0deg)", transition: "transform .15s ease" },
                    children: e.jsx("path", { d: "m6 9 6 6 6-6" })
                })
            }) ]
        }), (!c || open) && e.jsx("div", {
            className: "px-3 pb-3",
            children: [ c && s && e.jsx("p", {
                className: "text-xs text-[var(--text-secondary)] mb-3 leading-snug",
                children: s
            }), n ]
        }) ]
    });
};

const DisplayNameCard = ({username: t}) => {
    const [a, s] = r.useState(() => localStorage.getItem("MM_username") || t || ""), [i, n] = r.useState(!1), l = J();
    return e.jsxs(SettingsCard, {
        title: "Display name",
        description: "The name the home screen greets you with.",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("path", { d: "M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" }), e.jsx("circle", { cx: "12", cy: "7", r: "4" }) ]
            })
        }),
        children: e.jsxs("div", {
            className: "flex gap-2",
            children: [ e.jsx("input", {
                type: "text",
                value: a,
                onChange: e => {
                    s(e.target.value), n(!1);
                },
                className: "flex-1 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-lg px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-primary)]",
                placeholder: "Enter your name"
            }), e.jsx("button", {
                onClick: () => {
                    const e = a.trim() || "Dr. MingMing";
                    localStorage.setItem("MM_username", e), localStorage.setItem("mingMingUsername", e);
                    try {
                        const t = JSON.parse(localStorage.getItem("MM_user_data") || "{}");
                        t.username = e, t.name = e, localStorage.setItem("MM_user_data", JSON.stringify(t));
                    } catch (_) {}
                    s(e), n(!0), l.click(), setTimeout(() => n(!1), 2e3);
                },
                className: "px-4 py-2 bg-[var(--accent-primary)] text-white text-sm font-semibold rounded-lg hover:opacity-90 transition-opacity",
                children: i ? "Saved" : "Save"
            }) ]
        })
    });
};

const formatBytes = (b) => {
    if (!Number.isFinite(b) || b < 0) return "—";
    if (b < 1048576) return (b / 1024).toFixed(0) + " KB";
    if (b < 1073741824) return (b / 1048576).toFixed(1) + " MB";
    return (b / 1073741824).toFixed(2) + " GB";
};
const PwaStorageCard = () => {
    const [est, setEst] = r.useState(null);
    const [sizes, setSizes] = r.useState({});
    const [res, setRes] = r.useState([]);
    const [busy, setBusy] = r.useState("");
    const [err, setErr] = r.useState("");
    const [upd, setUpd] = r.useState(null);
    const [canInstall, setCanInstall] = r.useState(!1);
    const [installMsg, setInstallMsg] = r.useState("");
    r.useEffect(() => {
        const onReady = () => setCanInstall(!!window.__MM_PWA_UPDATE__?.canInstallPwa?.());
        onReady();
        window.addEventListener("mm-pwa-install-ready", onReady);
        return () => window.removeEventListener("mm-pwa-install-ready", onReady);
    }, []);
    const install = async () => {
        const api = window.__MM_PWA_UPDATE__;
        if (!api) return;
        if (await api.installPwa()) { setInstallMsg("Install requested — check your home screen."); return; }
        const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
        setInstallMsg(ios
            ? "On iPhone/iPad: Safari → Share → Add to Home Screen. On Mac Safari: File → Add to Dock."
            : "Use your browser menu → Install app / Create shortcut. Some browsers (Firefox) do not offer PWA installation.");
    };
    const refresh = r.useCallback(async () => {
        try {
            if (navigator.storage && navigator.storage.estimate) setEst(await navigator.storage.estimate());
            setRes(readImportedResources());
            try { setSizes(await storageBreakdown()); } catch (_) {}
        } catch (e) { setErr(String(e && e.message || e)); }
    }, []);
    r.useEffect(() => { refresh(); }, [refresh]);
    const isWeb = !window.__TAURI__;
    if (!isWeb) return null;
    const used = est && est.usage || 0, quota = est && est.quota || 0;
    const pct = quota > 0 ? Math.min(100, Math.round(used / quota * 100)) : 0;
    const remove = async (id, name) => {
        if (!window.confirm("Delete '" + name + "' from browser storage? This cannot be undone.")) return;
        setBusy(id); setErr("");
        try {
            await deleteDatabaseFile(id);
            writeImportedResources(readImportedResources().filter((x) => String(x && (x.id || x.resourceId)) !== String(id)));
            if (window.__MM_CATALOG__ && window.__MM_CATALOG__.resetCatalogCache) window.__MM_CATALOG__.resetCatalogCache();
            window.dispatchEvent(new CustomEvent("mingming-local-databases-refresh"));
            await refresh();
        } catch (e) { setErr("Failed to delete: " + String(e && e.message || e)); }
        finally { setBusy(""); }
    };
    const checkUpdate = async () => {
        const api = window.__MM_PWA_UPDATE__;
        if (!api) { setErr("Web updater is not available in this build."); return; }
        const info = await api.checkPwaUpdate();
        if (!info) { setUpd("Could not check (offline or native build)."); return; }
        setUpd(info.available ? "New version v" + info.latest + " is available." : "You are up to date (v" + info.current + ").");
        if (info.available) api.showPwaUpdateBanner(info);
    };
    return e.jsxs(SettingsCard, {
        title: "Browser storage",
        description: "Space used by the web app and imported databases in this browser.",
        icon: e.jsx("svg", { xmlns: "http://www.w3.org/2000/svg", width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", children: e.jsxs("g", { children: [ e.jsx("path", { d: "M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" }), e.jsx("path", { d: "M21 3v5h-5" }) ] }) }),
        children: [
            e.jsxs("div", { className: "mb-4", children: [
                e.jsx("div", { className: "text-sm text-[var(--text-primary)] font-semibold mb-1", children: formatBytes(used) + " used of " + formatBytes(quota) + " browser quota" + (quota ? " (" + pct + "%)" : "") }),
                e.jsx("div", { className: "w-full h-2 rounded-full bg-[var(--bg-tertiary)] overflow-hidden", children: e.jsx("div", { className: "h-full rounded-full bg-[var(--accent-primary)] transition-all", style: { width: pct + "%" } }) }),
                e.jsx("p", { className: "mt-2 text-xs text-[var(--text-secondary)]", children: "This is the browser's storage allowance for this site, not free space on your device. Data lives in this browser only; clearing site data erases imported databases and progress." })
            ] }),
            e.jsxs("div", { className: "flex flex-wrap gap-2 mb-3", children: [
                e.jsx("button", { onClick: refresh, className: "px-3 py-1.5 text-xs rounded-lg border border-[var(--border-color)] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]", children: "Refresh" }),
                e.jsx("button", { onClick: checkUpdate, className: "px-3 py-1.5 text-xs rounded-lg border border-[var(--border-color)] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]", children: "Check for web update" }),
                e.jsx("button", { onClick: install, className: "px-3 py-1.5 text-xs rounded-lg border border-[var(--border-color)] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]", children: canInstall ? "Install app" : "How to install" })
            ] }),
            installMsg && e.jsx("p", { className: "text-xs mb-2", style: { color: "var(--text-secondary)" }, children: installMsg }),
            upd && e.jsx("p", { className: "text-xs mb-2", style: { color: "var(--accent-primary)" }, children: upd }),
            err && e.jsx("p", { className: "text-xs mb-2", style: { color: "var(--incorrect,#ef4444)" }, children: err }),
            res.length > 0 && e.jsxs("div", { className: "space-y-2", children: [
                e.jsx("div", { className: "text-xs font-semibold text-[var(--text-secondary)]", children: "Imported resources" }),
                ...res.map((x) => {
                    const id = String(x && (x.id || x.resourceId) || "");
                    const name = x && (x.display_name || x.name || x.displayName) || id;
                    const bytes = Number(sizes[id]) || Number(x && (x.size_bytes || x.size)) || 0;
                    return e.jsxs("div", { className: "flex items-center justify-between gap-2 p-2 rounded-lg border border-[var(--border-color)]", children: [
                        e.jsxs("span", { className: "text-xs text-[var(--text-primary)] truncate", children: [ name, " — ", formatBytes(bytes) ] }),
                        e.jsx("button", { onClick: () => remove(id, name), disabled: busy === id, className: "px-2 py-1 text-xs rounded-lg border border-[var(--border-color)] text-[var(--incorrect,#ef4444)] hover:bg-[var(--bg-tertiary)] disabled:opacity-50", children: busy === id ? "Deleting…" : "Delete" })
                    ] }, id);
                })
            ] })
        ]
    });
};
const AppUpdatesCard = () => {
    const [t, a] = r.useState(!1);
    return e.jsx(SettingsCard, {
        title: "App updates",
        description: "Check whether a newer version of MingMing is available.",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("path", { d: "M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" }), e.jsx("path", { d: "M21 3v5h-5" }) ]
            })
        }),
        children: e.jsx("button", {
            onClick: async () => {
                if (!t) {
                    a(!0);
                    try {
                        if (typeof window.checkForUpdates === "function") await window.checkForUpdates(!0);
                    } finally {
                        a(!1);
                    }
                }
            },
            disabled: t,
            className: "px-4 py-2 bg-[var(--accent-primary)] text-white text-sm font-semibold rounded-lg hover:opacity-90 transition-all disabled:opacity-60 disabled:cursor-not-allowed flex items-center gap-2",
            children: t ? e.jsxs(e.Fragment, {
                children: [ e.jsx("span", {
                    className: "inline-block w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin"
                }), "Checking..." ]
            }) : e.jsx(e.Fragment, {
                children: "Check now"
            })
        })
    });
};

const ResetProgressCard = ({onResetProgress: t, isResetting: a = !1}) => {
    const [s, i] = r.useState(!1), [n, l] = r.useState(""), [c, d] = r.useState(""), m = () => {
        a || (i(!1), l(""), d(""));
    };
    return e.jsxs(e.Fragment, {
        children: [ e.jsxs(SettingsCard, {
            title: "Reset progress",
            description: "Permanently deletes your stats, progress, session history and app preferences.",
            tone: "danger",
            icon: e.jsx(w, {
                className: "w-4 h-4"
            }),
            children: [ e.jsxs("div", {
                className: "flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4",
                children: [ e.jsx("p", {
                    className: "text-sm font-medium text-[var(--text-primary)]",
                    children: "This cannot be undone."
                }), e.jsx("button", {
                    onClick: () => {
                        i(!0), l(""), d("");
                    },
                    disabled: a,
                    className: "flex items-center justify-center gap-2 bg-red-600/20 text-red-400 font-semibold py-2 px-6 rounded-lg border border-red-500/50 hover:bg-red-600/40 hover:text-red-300 transition-colors whitespace-nowrap w-full sm:w-auto disabled:opacity-50 disabled:cursor-not-allowed",
                    children: a ? e.jsxs(e.Fragment, {
                        children: [ e.jsx(f, {
                            className: "w-4 h-4 animate-spin"
                        }), "Resetting..." ]
                    }) : e.jsxs(e.Fragment, {
                        children: [ e.jsx(w, {
                            className: "w-5 h-5"
                        }), "Reset Progress" ]
                    })
                }) ]
            }) ]
        }), s && "undefined" != typeof document && h.createPortal(e.jsx("div", {
            className: "fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-transparent backdrop-blur-sm",
            onClick: e => {
                e.target === e.currentTarget && m();
            },
            children: e.jsxs("div", {
                className: "bg-[var(--bg-secondary)] border border-red-500/20 rounded-2xl p-6 max-w-md w-full shadow-lift animate-modal-in",
                children: [ e.jsxs("div", {
                    className: "flex items-center gap-3 mb-4",
                    children: [ e.jsx("div", {
                        className: "w-10 h-10 rounded-full bg-red-500/20 flex items-center justify-center",
                        children: e.jsx(N, {
                            className: "w-5 h-5 text-red-500"
                        })
                    }), e.jsx("h3", {
                        className: "text-xl font-bold text-[var(--text-primary)]",
                        children: "Confirm Reset"
                    }), e.jsx("button", {
                        onClick: m,
                        disabled: a,
                        className: "ml-auto w-8 h-8 rounded-full bg-[var(--bg-tertiary)] hover:bg-[var(--bg-primary)] text-[var(--text-secondary)] transition-colors flex items-center justify-center disabled:opacity-50",
                        children: e.jsx(o, {
                            className: "w-4 h-4"
                        })
                    }) ]
                }), e.jsxs("div", {
                    className: "space-y-4",
                    children: [ e.jsxs("div", {
                        className: "p-4 bg-red-500/10 border border-red-500/20 rounded-lg",
                        children: [ e.jsx("p", {
                            className: "text-[var(--text-primary)] text-sm",
                            children: "This will permanently delete:"
                        }), e.jsxs("ul", {
                            className: "mt-2 text-sm text-[var(--text-secondary)] list-disc list-inside space-y-1",
                            children: [ e.jsx("li", {
                                children: "All your stats and progress"
                            }), e.jsx("li", {
                                children: "All themes"
                            }), e.jsx("li", {
                                children: "Session history"
                            }) ]
                        }) ]
                    }), e.jsxs("div", {
                        children: [ e.jsxs("label", {
                            className: "block text-sm font-medium text-[var(--text-primary)] mb-2",
                            children: [ "Type ", e.jsx("span", {
                                className: "font-bold text-red-400",
                                children: "RESET"
                            }), " to confirm:" ]
                        }), e.jsx("input", {
                            type: "text",
                            value: n,
                            onChange: e => {
                                l(e.target.value), d("");
                            },
                            disabled: a,
                            placeholder: "Type RESET",
                            className: "w-full px-4 py-3 bg-[var(--bg-primary)] border border-[var(--border-color)] rounded-lg text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-red-500/50 focus:border-red-500/50 disabled:opacity-50 uppercase",
                            autoFocus: !0
                        }), c && e.jsx("p", {
                            className: "mt-2 text-sm text-red-400",
                            children: c
                        }) ]
                    }), e.jsxs("div", {
                        className: "flex gap-3 pt-2",
                        children: [ e.jsx("button", {
                            onClick: m,
                            disabled: a,
                            className: "flex-1 py-3 px-4 rounded-lg bg-[var(--bg-tertiary)] text-[var(--text-primary)] font-medium hover:bg-[var(--bg-primary)] transition-colors disabled:opacity-50",
                            children: "Cancel"
                        }), e.jsx("button", {
                            onClick: async () => {
                                if ("RESET" === n) try {
                                    await t(), i(!1), l("");
                                } catch (e) {
                                    d("Failed to reset progress. Please try again.");
                                } else d("Please type RESET to confirm");
                            },
                            disabled: a || "RESET" !== n,
                            className: "flex-1 py-3 px-4 rounded-lg bg-red-600 text-white font-medium hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2",
                            children: a ? e.jsxs(e.Fragment, {
                                children: [ e.jsx(f, {
                                    className: "w-4 h-4 animate-spin"
                                }), "Resetting..." ]
                            }) : "Reset Everything"
                        }) ]
                    }) ]
                }) ]
            })
        }), document.body) ]
    });
}, ThemeSection = ({currentTheme: t, setTheme: a}) => {
    const themes = [ ["light", "Light"], ["dark", "Dark"], ["surgical-scrub", "Surgical Scrub"], ["champion-gold", "Champion Gold"] ];
    return e.jsx(SettingsCard, {
        title: "Appearance",
        description: "The colour theme used across the whole app.",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("circle", { cx: "13.5", cy: "6.5", r: "0.5", fill: "currentColor" }), e.jsx("circle", { cx: "17.5", cy: "10.5", r: "0.5", fill: "currentColor" }), e.jsx("circle", { cx: "8.5", cy: "7.5", r: "0.5", fill: "currentColor" }), e.jsx("circle", { cx: "6.5", cy: "12.5", r: "0.5", fill: "currentColor" }), e.jsx("path", { d: "M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" }) ]
            })
        }),
        children: e.jsx("div", {
            className: "flex flex-wrap gap-2",
            children: themes.map(([value, label]) => e.jsx("button", {
                onClick: () => a(value),
                className: "px-3 py-2 text-sm font-semibold rounded-lg transition-all duration-300 border-2 whitespace-nowrap " + (t === value ? "bg-[var(--accent-primary)] border-[var(--accent-primary)] text-white" : "bg-[var(--bg-primary)] border-[var(--border-color)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]"),
                children: label
            }, value))
        })
    });
}, LocalDatabaseCard = () => {
    const [refreshing, setRefreshing] = r.useState(!1);
    const [importing, setImporting] = r.useState(!1);
    const [importProgress, setImportProgress] = r.useState(null);
    const [msg, setMsg] = r.useState("");
    const [msgColor, setMsgColor] = r.useState("");
    const abortRef = r.useRef(null);
    const isPWAFolder = !window.electronAPI && !window.__TAURI__ && !window.Capacitor?.Plugins?.MingMingZipImporter && !!window.__PWA_HANDLE_STORE__;
    const refreshDb = async () => {
        setRefreshing(!0);
        try {
            localStorage.removeItem("mingming_qbank_metadata_cache");
            localStorage.removeItem("MM_resource_catalog_cache");
            // On the web/PWA there is no live filesystem scan to re-discover
            // imported DBs — MM_imported_resources_catalog is the only record
            // of them, so clearing it makes every imported resource vanish.
            // Native builds re-list from disk, so clearing there is safe.
            if (window.__TAURI__) localStorage.removeItem("MM_imported_resources_catalog");
            for (const key of Object.keys(localStorage)) {
                if (key.startsWith("resource_catalog_cache_")) localStorage.removeItem(key);
                if (key.startsWith("resource_manifest_")) localStorage.removeItem(key);
            }
        } catch (_) {}
        try {
            if (window.__MM_CATALOG__ && window.__MM_CATALOG__.resetCatalogCache) {
                window.__MM_CATALOG__.resetCatalogCache();
            }
        } catch (_) {}
        try {
            const cap = window.Capacitor;
            const plugin = cap && cap.Plugins && (cap.Plugins.MingMingZipImporter || cap.Plugins.DatabaseZipImporter || cap.Plugins.ZipImporter);
            if (plugin && typeof plugin.listLocalDatabases === "function") {
                const { unifiedResourceManager } = await import("./unified-resource-manager.js");
                if (unifiedResourceManager && typeof unifiedResourceManager.registerResources === "function") {
                    const result = await plugin.listLocalDatabases();
                    const resources = Array.isArray(result && result.resources) ? result.resources : [];
                    const registered = unifiedResourceManager.registerResources(resources);
                    if (registered && registered.changed && typeof plugin.restartApp === "function") {
                        window.dispatchEvent(new CustomEvent("mingming-local-databases-refresh"));
                        await plugin.restartApp();
                        return;
                    }
                }
            }
        } catch (_) {}
        window.dispatchEvent(new CustomEvent("mingming-local-databases-refresh"));
        setTimeout(() => window.location.reload(), 400);
    };
    const importZip = async () => {
        let importModule;
        try {
            importModule = await import("./unified-resource-manager.js");
        } catch (_) {}
        const importer = importModule && importModule.unifiedResourceManager;
        if (!importer || typeof importer.importDatabaseZipFromPicker !== "function") {
            setMsg("Database importer is not available in this build.");
            setMsgColor("var(--incorrect,#ef4444)");
            return;
        }
        setImporting(!0);
        setMsg("Starting import…");
        setMsgColor("var(--text-secondary)");
        const ac = new AbortController();
        abortRef.current = ac;
        const progressCb = function(state) {
            setImportProgress(state);
            if (state.detail) { setMsg(state.detail); return; }
            if (state.phase === "importing") setMsg("Importing…");
            else if (state.phase === "scanning") setMsg("Scanning…");
            else if (state.phase === "reading") setMsg("Reading file…");
            else if (state.phase === "parsing") setMsg("Parsing archive…");
            else if (state.phase === "extracting") setMsg("Extracting files…");
            else if (state.phase === "storing") setMsg("Storing in browser storage…");
            else if (state.phase === "registering") setMsg("Registering resource…");
            else if (state.phase === "copying") {
                const pct = state.total > 0 ? Math.round(state.done / state.total * 100) : 0;
                const fileLabel = state.currentFile ? " (" + state.currentFile.split("/").pop() + ")" : "";
                setMsg("Copying " + state.done + "/" + state.total + fileLabel + " — " + pct + "%");
            }
        };
        try {
            const result = await importer.importDatabaseZipFromPicker(progressCb, { signal: ac.signal });
            if (result && result.cancelled) {
                setImportProgress(null);
                setMsg("Import cancelled.");
                setMsgColor("var(--text-secondary)");
                setImporting(!1);
                return;
            }
            const count = result && result.count ? result.count : 0;
            setImportProgress({ phase: "done", detail: count > 0 ? `Imported ${count} resource(s)` : "No resources imported" });
            setMsg(count > 0 ? "Imported " + count + " resource(s). Refreshing..." : "No resources imported.");
            setMsgColor(count > 0 ? "var(--accent-primary)" : "var(--incorrect,#ef4444)");
            if (count > 0) {
                window.dispatchEvent(new CustomEvent("mingming-local-databases-refresh"));
                setTimeout(() => window.location.reload(), 450);
            }
        } catch (err) {
            console.error("[UserSettings] ZIP import failed:", err);
            const raw = err && err.message ? err.message : "Failed to import ZIP package.";
            let message = raw;
            if (raw.includes("USER_CANCELLED")) message = "Import cancelled.";
            if (raw.includes("ZIP_STRUCTURE_INVALID")) message = "Invalid ZIP structure. ZIP must contain one top-level folder.";
            if (raw.includes("NO_DATABASE_FILE_FOUND")) message = "No .db/.sqlite/.sqlite3/.bin file found in ZIP.";
            if (raw.includes("Native ZIP importer plugin is missing")) message = "Android importer plugin is missing from this APK build.";
            setImportProgress({ phase: "error", detail: message });
            setMsg(message);
            setMsgColor("var(--incorrect,#ef4444)");
        } finally {
            abortRef.current = null;
            setImporting(!1);
        }
    };
    const handleAbort = () => {
        if (abortRef.current) { abortRef.current.abort(); abortRef.current = null; }
        setImportProgress({ phase: "error", detail: "Import cancelled." });
        setMsg("Import cancelled.");
        setMsgColor("var(--text-secondary)");
        setImporting(!1);
    };
    return e.jsxs(SettingsCard, {
        title: "Local databases",
        description: "Import a database ZIP, or rescan the folder to pick up databases added by hand.",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("path", { d: "M21.5 2v6h-6" }), e.jsx("path", { d: "M2.5 22v-6h6" }), e.jsx("path", { d: "M2.5 11.5a19 19 0 0 1 18.772-9" }), e.jsx("path", { d: "M21.5 12.5a19 19 0 0 1-18.772 9" }) ]
            })
        }),
        children: [ e.jsxs("div", {
            className: "space-y-4",
            children: [ e.jsx("button", {
                onClick: refreshDb,
                disabled: refreshing,
                className: "w-full flex items-center justify-center gap-2 bg-[var(--accent-primary)] text-white font-semibold py-3 px-6 rounded-xl hover:bg-[var(--accent-primary-hover)] transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed",
                children: refreshing ? e.jsxs(e.Fragment, {
                    children: [ e.jsx("div", { className: "w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" }), "Refreshing…" ]
                }) : e.jsxs(e.Fragment, {
                    children: [ e.jsx("svg", {
                        xmlns: "http://www.w3.org/2000/svg",
                        width: "20",
                        height: "20",
                        viewBox: "0 0 24 24",
                        fill: "none",
                        stroke: "currentColor",
                        strokeWidth: "2",
                        strokeLinecap: "round",
                        strokeLinejoin: "round",
                        children: e.jsxs("g", {
                            children: [ e.jsx("path", { d: "M21.5 2v6h-6" }), e.jsx("path", { d: "M2.5 22v-6h6" }), e.jsx("path", { d: "M2.5 11.5a19 19 0 0 1 18.772-9" }), e.jsx("path", { d: "M21.5 12.5a19 19 0 0 1-18.772 9" }) ]
                        })
                    }), "Refresh Databases" ]
                })
            }), e.jsxs("button", {
                onClick: importZip,
                disabled: importing,
                className: "w-full flex items-center justify-center gap-2 bg-[var(--bg-primary)] text-[var(--text-primary)] font-semibold py-3 px-6 rounded-xl border border-[var(--border-color)] hover:bg-[var(--bg-secondary)] transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed",
                children: [ importing ? e.jsx("div", { className: "w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" }) : e.jsx("svg", {
                    xmlns: "http://www.w3.org/2000/svg",
                    width: "20",
                    height: "20",
                    viewBox: "0 0 24 24",
                    fill: "none",
                    stroke: "currentColor",
                    strokeWidth: "2",
                    strokeLinecap: "round",
                    strokeLinejoin: "round",
                    children: e.jsxs("g", {
                        children: [ e.jsx("path", { d: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" }), e.jsx("polyline", { points: "7 10 12 15 17 10" }), e.jsx("line", { x1: "12", y1: "15", x2: "12", y2: "3" }) ]
                    })
                }), "Import Database" ]
            }), msg && e.jsx("p", {
                className: "text-sm",
                style: { color: msgColor || "var(--text-secondary)" },
                children: msg
            }) ]
        }), e.jsx(ImportProgressModal, {
            isOpen: !!importProgress,
            phase: importProgress && importProgress.phase,
            detail: importProgress && importProgress.detail,
            done: importProgress && importProgress.done,
            total: importProgress && importProgress.total,
            currentFile: importProgress && importProgress.fileName,
            resourceName: null,
            onAbort: handleAbort,
            onClose: () => setImportProgress(null)
        }) ]
    });
}, BackupCard = () => {
    const [a, s] = r.useState(!1), [i, n] = r.useState(!1), [o, l] = r.useState(null), [c, d] = r.useState(() => "false" !== X.getItem(ae.BACKUP_REMINDER_ENABLED)), m = r.useRef(null);
    return e.jsxs(SettingsCard, {
        title: "Backup & restore",
        description: "Export your progress, highlights, notes and settings to one file, or restore them on this or another device.",
        icon: e.jsx(k, {
            className: "w-4 h-4"
        }),
        children: [ e.jsxs("div", {
            className: "flex flex-col sm:flex-row gap-3",
            children: [ e.jsx("button", {
                onClick: async () => {
                    s(!0), l(null);
                    try {
                        await ve.downloadExport(), l({
                            success: !0,
                            message: "Data exported successfully! Check your Downloads folder.",
                            imported: []
                        });
                    } catch (e) {
                        l({
                            success: !1,
                            message: "Failed to export data. Please try again.",
                            imported: []
                        });
                    } finally {
                        s(!1);
                    }
                },
                disabled: a,
                className: "flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-xl font-medium transition-all duration-200 bg-[var(--accent-primary)] text-white hover:bg-[var(--accent-primary-hover)] hover:-translate-y-[1px] hover:shadow-soft-lg active:translate-y-0 disabled:opacity-50 disabled:cursor-not-allowed",
                children: a ? e.jsxs(e.Fragment, {
                    children: [ e.jsx("div", {
                        className: "w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"
                    }), "Exporting..." ]
                }) : e.jsxs(e.Fragment, {
                    children: [ e.jsx(FileUpIcon, {
                        className: "w-4 h-4"
                    }), "Export Data" ]
                })
            }), e.jsx("button", {
                onClick: () => {
                    l(null), m.current?.click();
                },
                disabled: i,
                className: "flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-xl font-medium transition-all duration-200 border-2 border-[var(--accent-primary)] text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-white hover:-translate-y-[1px] active:translate-y-0 disabled:opacity-50 disabled:cursor-not-allowed",
                children: i ? e.jsxs(e.Fragment, {
                    children: [ e.jsx("div", {
                        className: "w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin"
                    }), "Importing..." ]
                }) : e.jsxs(e.Fragment, {
                    children: [ e.jsx(FileDownIcon, {
                        className: "w-4 h-4"
                    }), "Import Data" ]
                })
            }), e.jsx("input", {
                ref: m,
                type: "file",
                accept: ".json",
                onChange: async e => {
                    const t = e.target.files?.[0];
                    if (t) {
                        n(!0), l(null);
                        try {
                            const e = await ve.importData(t);
                            l(e), e.success && e.imported.length > 0 && setTimeout(() => window.location.reload(), 1500);
                        } catch (a) {
                            l({
                                success: !1,
                                message: "Failed to import data. Please check the file format.",
                                imported: []
                            });
                        } finally {
                            n(!1), m.current && (m.current.value = "");
                        }
                    }
                },
                className: "hidden"
            }) ]
        }), e.jsxs("div", {
            className: "mt-4 flex items-start gap-2 text-sm text-[var(--text-secondary)]",
            children: [ e.jsx(N, {
                className: "w-4 h-4 flex-shrink-0 mt-0.5 text-yellow-500"
            }), e.jsx("p", {
                children: 'Importing will merge with existing data. For a clean restore, clear your data first using the "Reset Progress" option below.'
            }) ]
        }), e.jsx("div", {
            className: "mt-4 pt-4 border-t border-[var(--border-color)]",
            children: e.jsxs("div", {
                className: "flex items-center justify-between gap-3",
                children: [ e.jsxs("div", {
                    className: "flex items-start gap-2 min-w-0",
                    children: [ e.jsx(S, {
                        className: "w-4 h-4 flex-shrink-0 mt-0.5 text-[var(--accent-primary)]"
                    }), e.jsxs("div", {
                        className: "min-w-0",
                        children: [ e.jsx("p", {
                            className: "text-sm font-medium text-[var(--text-primary)]",
                            children: "Weekly Backup Reminder"
                        }), e.jsx("p", {
                            className: "text-xs text-[var(--text-secondary)] mt-0.5",
                            children: "Get a weekly reminder to export your progress"
                        }) ]
                    }) ]
                }), e.jsx("button", {
                    type: "button",
                    role: "switch",
                    "aria-checked": c,
                    onClick: () => {
                        const e = !c;
                        d(e), X.setItem(ae.BACKUP_REMINDER_ENABLED, String(e)), e && X.setItem(ae.BACKUP_REMINDER_LAST_SHOWN, (new Date).toISOString());
                    },
                    className: "relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none " + (c ? "bg-[var(--accent-primary)]" : "bg-gray-400/40"),
                    children: e.jsx("span", {
                        className: "pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out " + (c ? "translate-x-5" : "translate-x-0")
                    })
                }) ]
            })
        }), o && e.jsxs("div", {
            className: "mt-4 p-3 rounded-lg flex items-start gap-2 " + (o.success ? "bg-green-500/10 text-green-500 border border-green-500/30" : "bg-red-500/10 text-red-400 border border-red-500/30"),
            children: [ o.success ? e.jsx(E, {
                className: "w-5 h-5 flex-shrink-0 mt-0.5"
            }) : e.jsx(N, {
                className: "w-5 h-5 flex-shrink-0 mt-0.5"
            }), e.jsxs("div", {
                children: [ e.jsx("p", {
                    className: "font-medium",
                    children: o.message
                }), o.imported.length > 0 && e.jsxs("p", {
                    className: "text-sm mt-1 opacity-80",
                    children: [ "Imported: ", o.imported.join(", ") ]
                }) ]
            }) ]
        }) ]
    });
}, nt = ({icon: t, title: a, children: s}) => e.jsxs("div", {
    className: "border border-[var(--border-color)]/50 rounded-2xl p-5 bg-[var(--bg-secondary)]",
    children: [ e.jsxs("h2", {
        className: "text-base font-semibold text-[var(--text-primary)] flex items-center gap-2 mb-3",
        children: [ t, a ]
    }), e.jsx("div", {
        className: "text-sm text-[var(--text-secondary)] space-y-2 leading-relaxed",
        children: s
    }) ]
}), ot = ({number: t, text: a}) => e.jsxs("div", {
    className: "flex items-start gap-3",
    children: [ e.jsx("span", {
        className: "flex-shrink-0 w-6 h-6 rounded-full bg-[var(--accent-primary)]/15 text-[var(--accent-primary)] text-xs font-bold flex items-center justify-center mt-0.5",
        children: t
    }), e.jsx("p", {
        children: a
    }) ]
}), lt = ({icon: t, text: a, sub: s}) => e.jsxs("div", {
    className: "flex items-start gap-2",
    children: [ e.jsx("span", {
        className: "flex-shrink-0 mt-0.5 text-[var(--accent-primary)]",
        children: t ?? e.jsx(B, {
            className: "w-4 h-4"
        })
    }), e.jsxs("div", {
        children: [ e.jsx("span", {
            className: "text-[var(--text-primary)] font-medium",
            children: a
        }), s && e.jsx("p", {
            className: "text-[var(--text-secondary)] text-xs mt-0.5",
            children: s
        }) ]
    }) ]
});

// Reference library per question-bank publisher.
//
// The session Library button opens the current topic in a reference library.
// Which library belongs to a bank is a user preference (a user may own several
// libraries, or none), stored by `qbank-library-map.js`. Rows are the
// publishers of the installed banks; banks without a manifest publisher group
// under their own name so every bank stays mappable.
const ReferenceLibrarySettings = () => {
    const [resources, setResources] = r.useState(null), [mapVersion, bumpMapVersion] = r.useState(0);
    r.useEffect(() => {
        let alive = !0;
        (async () => {
            try {
                const list = await unifiedResourceManager.getCatalog();
                alive && setResources(Array.isArray(list) ? list : []);
            } catch (error) {
                ne.warn("Could not list resources for the reference-library mapping", { error }, "Preferences");
                alive && setResources([]);
            }
        })();
        return () => {
            alive = !1;
        };
    }, []);
    const banks = r.useMemo(() => listQbankIdentities(resources || []), [resources]), libraries = r.useMemo(() => listReaderLibraries(resources || []), [resources]), libraryMap = r.useMemo(() => readLibraryMap(), [mapVersion, resources]);
    const chooseLibrary = (label, libraryId) => {
        const ok = libraryId ? setLibraryLink(label, libraryId) : clearLibraryLink(label);
        ok || ne.warn("Could not save the reference-library link", { label, libraryId }, "Preferences"), bumpMapVersion(v => v + 1);
    };
    return e.jsx(SettingsCard, {
        title: "Question bank libraries",
        description: "Which library the session Library button opens for each bank.",
        collapsible: !0,
        badge: null === resources ? null : banks.length + " banks",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("path", { d: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20" }), e.jsx("path", { d: "M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" }) ]
            })
        }),
        children: null === resources ? e.jsx("p", {
            className: "text-sm text-[var(--text-secondary)]",
            children: "Reading installed resources…"
        }) : 0 === banks.length ? e.jsx("p", {
            className: "text-sm text-[var(--text-secondary)]",
            children: "No question banks imported yet."
        }) : 0 === libraries.length ? e.jsx("p", {
            className: "text-sm text-[var(--text-secondary)]",
            children: "No reference library imported yet. Import one in Libraries first."
        }) : e.jsx("div", {
            className: "space-y-2",
            children: banks.map(bank => {
                const mapped = libraryMap[bank.key]?.libraryId || "", suggested = suggestLibraryFor(bank.key, libraries);
                return e.jsxs("div", {
                    className: "flex flex-col sm:flex-row sm:items-center gap-2 p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-color)]/60",
                    children: [ e.jsxs("div", {
                        className: "min-w-0 flex-1",
                        children: [ e.jsx("p", {
                            className: "text-sm font-medium text-[var(--text-primary)] truncate",
                            children: bank.label
                        }), e.jsx("p", {
                            className: "text-xs text-[var(--text-secondary)] truncate mt-0.5",
                            children: bank.declared ? bank.bankNames.length + " question bank" + (1 === bank.bankNames.length ? "" : "s") : "No publisher declared — grouped by bank name"
                        }), !mapped && suggested && e.jsxs("p", {
                            className: "text-xs text-[var(--text-secondary)] truncate mt-0.5",
                            children: [ "Suggested: ", suggested.name ]
                        }) ]
                    }), e.jsxs("div", {
                        className: "flex items-center gap-2 shrink-0",
                        children: [ e.jsxs("select", {
                            value: mapped,
                            onChange: event => chooseLibrary(bank.label, event.target.value),
                            className: "mm-themed-select rounded-lg px-2 py-1.5 text-xs max-w-[220px]",
                            children: [ e.jsx("option", {
                                value: "",
                                children: suggested ? "Automatic (" + suggested.name + ")" : "Not linked"
                            }), libraries.map(library => e.jsx("option", {
                                value: library.id,
                                children: library.name
                            }, library.id)) ]
                        }), mapped && e.jsx("button", {
                            onClick: () => chooseLibrary(bank.label, ""),
                            className: "text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-1.5 py-1 rounded-md hover:bg-[var(--bg-secondary)]",
                            children: "Clear"
                        }) ]
                    }) ]
                }, bank.key);
            })
        })
    });
};

// Default session screen (skin) per question-bank publisher.
// Unchosen defaults to MingMing for every publisher — the old publisher
// hardcoding (AMBOSS→amboss, UWorld/NBME→nbme) is gone; the user picks.
const DefaultSessionScreenSettings = () => {
    const [resources, setResources] = r.useState(null), [mapVersion, bumpMapVersion] = r.useState(0);
    r.useEffect(() => {
        let alive = !0;
        (async () => {
            try {
                const list = await unifiedResourceManager.getCatalog();
                alive && setResources(Array.isArray(list) ? list : []);
            } catch (error) {
                ne.warn("Could not list resources for the session-screen mapping", { error }, "Preferences");
                alive && setResources([]);
            }
        })();
        return () => {
            alive = !1;
        };
    }, []);
    const banks = r.useMemo(() => listQbankIdentities(resources || []), [resources]), appearanceMap = r.useMemo(() => readAppearanceMap(), [mapVersion, resources]);
    const chooseAppearance = (label, appearance) => {
        const ok = appearance && appearance !== DEFAULT_APPEARANCE ? setAppearanceLink(label, appearance) : clearAppearanceLink(label);
        ok || ne.warn("Could not save the session-screen choice", { label, appearance }, "Preferences"), bumpMapVersion(v => v + 1);
    };
    return e.jsx(SettingsCard, {
        title: "Default session screen",
        description: "Session skin for each bank. Defaults to MingMing.",
        collapsible: !0,
        badge: null === resources ? null : banks.length + " banks",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("rect", { x: "3", y: "3", width: "18", height: "18", rx: "2" }), e.jsx("path", { d: "M3 9h18" }), e.jsx("path", { d: "M9 21V9" }) ]
            })
        }),
        children: null === resources ? e.jsx("p", {
            className: "text-sm text-[var(--text-secondary)]",
            children: "Reading installed resources…"
        }) : 0 === banks.length ? e.jsx("p", {
            className: "text-sm text-[var(--text-secondary)]",
            children: "No question banks imported yet."
        }) : e.jsx("div", {
            className: "space-y-2",
            children: banks.map(bank => {
                const chosen = appearanceMap[bank.key]?.appearance || "";
                return e.jsxs("div", {
                    className: "flex flex-col sm:flex-row sm:items-center gap-2 p-3 rounded-xl bg-[var(--bg-primary)] border border-[var(--border-color)]/60",
                    children: [ e.jsxs("div", {
                        className: "min-w-0 flex-1",
                        children: [ e.jsx("p", {
                            className: "text-sm font-medium text-[var(--text-primary)] truncate",
                            children: bank.label
                        }), e.jsx("p", {
                            className: "text-xs text-[var(--text-secondary)] truncate mt-0.5",
                            children: bank.declared ? bank.bankNames.length + " question bank" + (1 === bank.bankNames.length ? "" : "s") : "No publisher declared — grouped by bank name"
                        }) ]
                    }), e.jsxs("div", {
                        className: "flex items-center gap-2 shrink-0",
                        children: [ e.jsxs("select", {
                            value: chosen || DEFAULT_APPEARANCE,
                            onChange: event => chooseAppearance(bank.label, event.target.value),
                            className: "mm-themed-select rounded-lg px-2 py-1.5 text-xs max-w-[220px]",
                            children: [ e.jsx("option", {
                                value: DEFAULT_APPEARANCE,
                                children: "MingMing (default)"
                            }), APPEARANCE_OPTIONS.filter(option => option.value !== DEFAULT_APPEARANCE).map(option => e.jsx("option", {
                                value: option.value,
                                children: option.label
                            }, option.value)) ]
                        }), chosen && chosen !== DEFAULT_APPEARANCE && e.jsx("button", {
                            onClick: () => chooseAppearance(bank.label, DEFAULT_APPEARANCE),
                            className: "text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] px-1.5 py-1 rounded-md hover:bg-[var(--bg-secondary)]",
                            children: "Clear"
                        }) ]
                    }) ]
                }, bank.key);
            })
        })
    });
};

// Upper bound for questions in one qbank session (replaces the fixed 100 cap).
const SessionQuestionLimitSettings = () => {
    const [value, setValue] = r.useState(() => String(getQbankSessionMaxQuestions())), [saved, setSaved] = r.useState(!1);
    const commit = raw => {
        const n = setQbankSessionMaxQuestions(raw);
        if (null != n) {
            setValue(String(n)), setSaved(!0), setTimeout(() => setSaved(!1), 1500);
        } else {
            setValue(String(getQbankSessionMaxQuestions()));
        }
    };
    return e.jsx(SettingsCard, {
        title: "Max questions per session",
        description: "Session question cap (default " + DEFAULT_QBANK_SESSION_MAX_QUESTIONS + ").",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("path", { d: "M8 6h13" }), e.jsx("path", { d: "M8 12h13" }), e.jsx("path", { d: "M8 18h13" }), e.jsx("path", { d: "M3 6h.01" }), e.jsx("path", { d: "M3 12h.01" }), e.jsx("path", { d: "M3 18h.01" }) ]
            })
        }),
        children: e.jsxs("div", {
            className: "flex flex-col sm:flex-row sm:items-center gap-3",
            children: [ e.jsxs("label", {
                className: "flex items-center gap-2 text-sm text-[var(--text-primary)]",
                children: [ e.jsx("span", {
                    className: "text-[var(--text-secondary)]",
                    children: "Limit"
                }), e.jsx("input", {
                    type: "number",
                    min: "1",
                    max: String(QBANK_SESSION_MAX_QUESTIONS_LIMIT),
                    value: value,
                    onChange: event => {
                        setValue(event.target.value), setSaved(!1);
                    },
                    onBlur: () => commit(value),
                    onKeyDown: event => {
                        "Enter" === event.key && (event.currentTarget.blur(), commit(value));
                    },
                    className: "mm-themed-select w-28 rounded-lg px-2 py-1.5 text-sm"
                }) ]
            }), e.jsxs("p", {
                className: "text-xs text-[var(--text-secondary)]",
                children: [ "1–", QBANK_SESSION_MAX_QUESTIONS_LIMIT, " questions", saved ? " · Saved" : "" ]
            }) ]
        })
    });
};

// Universal default: highlight the whole word when the user highlights part
// of a word. Applies across the article reader and quiz screens.
const TopicFilterSettings = () => {
    const [on, setOn] = r.useState(readTopicFilterEnabled);
    return e.jsx(SettingsCard, {
        title: "Topic filter",
        description: "Show the Topic selector when building a session. When off, session questions are not filtered by topic.",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("path", { d: "M3 5h18" }), e.jsx("path", { d: "M6 12h12" }), e.jsx("path", { d: "M10 19h4" }) ]
            })
        }),
        children: e.jsxs("div", {
            className: "flex items-center justify-between",
            children: [ e.jsxs("div", {
                className: "flex items-center gap-3",
                children: [ e.jsx("div", {
                    className: "text-sm text-[var(--text-primary)] font-medium",
                    children: "Enabled"
                }), e.jsx("div", {
                    className: "text-xs text-[var(--text-secondary)]",
                    children: on ? "On" : "Off"
                }) ]
            }), e.jsx("div", {
                className: "shrink-0 ml-4",
                children: e.jsx(Ce, {
                    checked: on,
                    onCheckedChange: v => {
                        setOn(v), writeTopicFilterEnabled(v);
                    }
                })
            }) ]
        })
    });
};

const HighlightSettingsCard = () => {
    const [on, setOn] = r.useState(readHighlightFullWords);
    const [layout, setLayout] = r.useState(readHighlightToolbarLayout);
    const layoutOptions = [ {
        value: HIGHLIGHT_TOOLBAR_LAYOUT.WRAP,
        label: "Wrap"
    }, {
        value: HIGHLIGHT_TOOLBAR_LAYOUT.SLIDE,
        label: "Slide"
    } ];
    return e.jsx(SettingsCard, {
        title: "Highlights",
        description: "Applies to readers and quizzes.",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("path", { d: "M3 7h18" }), e.jsx("path", { d: "M5 12h14" }), e.jsx("path", { d: "M7 17h10" }) ]
            })
        }),
        children: e.jsxs("div", {
            className: "space-y-3",
            children: [ e.jsxs("div", {
                className: "flex items-center justify-between",
                children: [ e.jsxs("div", {
                    className: "flex items-center gap-3",
                    children: [ e.jsx("div", {
                        className: "text-sm text-[var(--text-primary)] font-medium",
                        children: "Highlight full words"
                    }), e.jsx("div", {
                        className: "text-xs text-[var(--text-secondary)]",
                        children: on ? "On" : "Off"
                    }) ]
                }), e.jsx("div", {
                    className: "shrink-0 ml-4",
                    children: e.jsx(Ce, {
                        checked: on,
                        onCheckedChange: v => {
                            setOn(v), writeHighlightFullWords(v);
                        }
                    })
                }) ]
            }), e.jsxs("div", {
                className: "flex items-center justify-between gap-3",
                children: [ e.jsxs("div", {
                    className: "min-w-0",
                    children: [ e.jsx("div", {
                        className: "text-sm text-[var(--text-primary)] font-medium",
                        children: "Toolbar layout"
                    }), e.jsx("div", {
                        className: "text-xs text-[var(--text-secondary)]",
                        children: layout === HIGHLIGHT_TOOLBAR_LAYOUT.WRAP ? "Wrap: every colour is shown" : "Slide: the colour row scrolls sideways"
                    }) ]
                }), e.jsx("div", {
                    className: "flex shrink-0 rounded-lg overflow-hidden",
                    style: {
                        border: "1px solid var(--border-color)"
                    },
                    children: layoutOptions.map(opt => e.jsx("button", {
                        onClick: () => {
                            setLayout(opt.value), writeHighlightToolbarLayout(opt.value);
                        },
                        className: "px-3 py-1.5 text-xs font-medium transition-colors",
                        style: {
                            backgroundColor: layout === opt.value ? "var(--accent-primary)" : "var(--bg-tertiary)",
                            color: layout === opt.value ? "#fff" : "var(--text-secondary)"
                        },
                        "aria-pressed": layout === opt.value,
                        children: opt.label
                    }, opt.value))
                }) ]
            }) ]
        })
    });
};

// Keyboard cursor is a global reading preference: it follows the user between
// the article reader and every question bank, like "Highlight full words".
const ShortcutsDialog = ({open, onClose, sections = ALL_SHORTCUT_SECTIONS, title = "Keyboard shortcuts"}) => {
    const ref = r.useRef(null);
    if (!open) return null;
    return h.createPortal(e.jsx("div", {
        ref: ref,
        className: "mm-shortcuts-overlay",
        onClick: ev => { ev.target === ref.current && onClose(); },
        children: e.jsxs("div", {
            className: "mm-shortcuts-card",
            children: [ e.jsxs("div", {
                className: "flex items-center justify-between px-5 py-4",
                style: { borderBottom: "1px solid var(--border-color)" },
                children: [ e.jsx("h3", {
                    className: "text-sm font-bold text-[var(--text-primary)]",
                    children: title
                }), e.jsx("button", {
                    onClick: onClose,
                    className: "p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                    "aria-label": "Close shortcuts",
                    children: e.jsx(o, { size: 18 })
                }) ]
            }), e.jsx("div", {
                className: "px-5 py-4 space-y-4",
                children: sections.map(section => e.jsxs("div", {
                    children: [ e.jsx("div", {
                        className: "text-[10px] font-bold uppercase tracking-wide text-[var(--text-secondary)] mb-2",
                        children: section.title
                    }), e.jsx("div", {
                        className: "space-y-2",
                        children: section.items.map(([key, action]) => e.jsxs("div", {
                            className: "flex items-center gap-3 text-xs",
                            children: [ e.jsx("span", {
                                className: "font-mono shrink-0 px-2 py-1 rounded-md",
                                style: { backgroundColor: "var(--bg-tertiary)", color: "var(--text-primary)", minWidth: "124px", textAlign: "center" },
                                children: key
                            }), e.jsx("span", {
                                className: "text-[var(--text-secondary)]",
                                children: action
                            }) ]
                        }, key))
                    }) ]
                }, section.title))
            }) ]
        })
    }), document.body);
};

const KeyboardCursorSettingsCard = () => {
    const [on, setOn] = r.useState(readKeyboardCaretEnabled);
    const [autoHighlight, setAutoHighlight] = r.useState(readSelectToHighlight);
    const [multicolor, setMulticolor] = r.useState(readMulticolorCaret);
    const [helpOpen, setHelpOpen] = r.useState(!1);
    const row = (label, checked, write) => e.jsxs("div", {
        className: "flex items-center justify-between py-1.5",
        children: [ e.jsx("div", {
            className: "text-sm text-[var(--text-primary)] font-medium",
            children: label
        }), e.jsx("div", {
            className: "shrink-0 ml-4",
            children: e.jsx(Ce, {
                checked: checked,
                onCheckedChange: v => {
                    write(v);
                    window.dispatchEvent(new CustomEvent("mm-keyboard-caret-changed"));
                }
            })
        }) ]
    });
    return e.jsxs(SettingsCard, {
        title: "Keyboard cursor",
        description: "A read-only cursor for article and quiz content, driven entirely from the keyboard.",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg",
            width: "16",
            height: "16",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            strokeWidth: "2",
            strokeLinecap: "round",
            strokeLinejoin: "round",
            children: e.jsxs("g", {
                children: [ e.jsx("path", { d: "M12 2v20" }), e.jsx("path", { d: "M8 6l4-4 4 4" }), e.jsx("path", { d: "M8 18l4 4 4-4" }) ]
            })
        }),
        headerAction: e.jsx("button", {
            type: "button",
            onClick: () => setHelpOpen(!0),
            className: "shrink-0 w-6 h-6 rounded-full border border-[var(--border-color)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-bold",
            title: "Keyboard shortcuts",
            "aria-label": "Keyboard shortcuts",
            children: "?"
        }),
        children: [ row("Cursor", on, v => { setOn(v); writeKeyboardCaretEnabled(v); }), on && row("Select to highlight", autoHighlight, v => { setAutoHighlight(v); writeSelectToHighlight(v); }), on && row("Multicolor cursor", multicolor, v => { setMulticolor(v); writeMulticolorCaret(v); }), e.jsx(ShortcutsDialog, { open: helpOpen, onClose: () => setHelpOpen(!1), sections: [ { title: "Keyboard cursor", items: KEYBOARD_CURSOR_KEYS } ], title: "Keyboard cursor shortcuts" }) ]
    });
};

// Preferences is the home for universal defaults (not per-bank settings). The
// library/session defaults and the AI key live here; more default behaviours
// land here as single cards.
const ContentFontCard = () => {
    const [fonts, setFonts] = r.useState(() => listContentFonts());
    const [activeId, setActiveId] = r.useState(() => currentContentFont()?.id || "");
    const [family, setFamily] = r.useState("");
    const [busy, setBusy] = r.useState("");
    const [err, setErr] = r.useState("");
    const [previews, setPreviews] = r.useState({});
    const fileRef = r.useRef(null);
    const refresh = () => { setFonts(listContentFonts()); setActiveId(currentContentFont()?.id || ""); };
    r.useEffect(() => {
        const onChange = () => refresh();
        window.addEventListener("mm-content-font-changed", onChange);
        return () => window.removeEventListener("mm-content-font-changed", onChange);
    }, []);
    r.useEffect(() => {
        let cancelled = !1;
        releaseFontPreviewFaces();
        setPreviews({});
        const active = fonts.find(f => f.id === activeId);
        if (!active) return () => { cancelled = !0; };
        previewFontFamily(active.id).then(family => {
            if (!cancelled && family) setPreviews({ [active.id]: family });
        }).catch(() => {});
        return () => { cancelled = !0; };
    }, [ fonts ]);
    const run = async (label, fn) => {
        setBusy(label); setErr("");
        try { await fn(); refresh(); }
        catch (e) { setErr(String(e && e.message || e)); }
        finally { setBusy(""); }
    };
    const onImport = (ev) => {
        const files = Array.from(ev.target.files || []);
        if (!files.length) return;
        run("import", async () => {
            await importContentFonts(files, family);
            setFamily("");
            if (fileRef.current) fileRef.current.value = "";
        });
    };
    return e.jsxs(SettingsCard, {
        title: "Content fonts",
        description: "Bring your own fonts for article and quiz content. Select one to apply; none are bundled.",
        icon: e.jsx("svg", { xmlns: "http://www.w3.org/2000/svg", width: "16", height: "16", viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round", children: e.jsxs("g", { children: [ e.jsx("path", { d: "M4 7V4h16v3" }), e.jsx("path", { d: "M9 20h6" }), e.jsx("path", { d: "M12 4v16" }) ] }) }),
        children: [
            fonts.length > 0 && e.jsxs("div", { className: "space-y-2 mb-4", children: fonts.map(f => e.jsxs("div", {
                className: "p-3 rounded-lg border " + (f.id === activeId ? "border-[var(--accent-primary)]" : "border-[var(--border-color)]"),
                children: [
                    e.jsxs("div", { className: "flex items-center justify-between gap-2", children: [
                        e.jsxs("span", { className: "text-sm font-semibold text-[var(--text-primary)] truncate", children: [ f.family || f.id, f.id === activeId ? " — active" : "" ] }),
                        e.jsxs("div", { className: "flex gap-2", children: [
                            f.id !== activeId && e.jsx("button", { onClick: () => run("select-" + f.id, () => selectContentFont(f.id)), disabled: !!busy, className: "px-2 py-1 text-xs rounded-lg border border-[var(--border-color)] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]", children: "Use" }),
                            e.jsx("button", { onClick: () => run("toggle-" + f.id, () => setContentFontEnabled(f.id, !f.enabled)), disabled: !!busy, className: "px-2 py-1 text-xs rounded-lg border border-[var(--border-color)] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]", children: f.enabled ? "Disable" : "Enable" }),
                            e.jsx("button", { onClick: () => run("delete-" + f.id, () => deleteContentFont(f.id)), disabled: !!busy, className: "px-2 py-1 text-xs rounded-lg border border-[var(--border-color)] text-[var(--incorrect,#ef4444)] hover:bg-[var(--bg-tertiary)]", children: busy === "delete-" + f.id ? "Deleting…" : "Delete" })
                        ] })
                    ] }),
                    e.jsx("div", { className: "text-xs text-[var(--text-secondary)] mt-1", children: (f.files || []).map(x => x.role).join(" · ") }),
                    f.id === activeId && e.jsx("div", {
                        className: "mt-2 px-3 py-2 rounded-md border border-[var(--border-color)] bg-[var(--bg-primary)]",
                        style: previews[f.id] ? { fontFamily: `"${previews[f.id]}", Georgia, serif` } : undefined,
                        children: e.jsxs("div", { className: "flex flex-col gap-1", children: [
                            e.jsx("span", { className: "text-base break-words", children: "The quick brown fox jumps over the lazy dog 123" }),
                            e.jsx("span", { className: "text-xs text-[var(--text-secondary)]", children: `${f.family || f.id} — preview only; content uses the active font` })
                        ] })
                    })
                ]
            }, f.id)) }),
            e.jsxs("div", { className: "flex flex-wrap items-center gap-2", children: [
                e.jsx("input", { ref: fileRef, type: "file", multiple: !0, accept: ".woff2,.woff,.ttf,.otf", onChange: onImport, disabled: !!busy, className: "hidden" }),
                e.jsx("input", { type: "text", value: family, onChange: e => setFamily(e.target.value), placeholder: "Font family name (optional)", className: "px-3 py-2 text-sm rounded-lg bg-[var(--bg-primary)] border border-[var(--border-color)] text-[var(--text-primary)] flex-1 min-w-[180px]" }),
                e.jsx("button", { onClick: () => fileRef.current && fileRef.current.click(), disabled: !!busy, className: "px-4 py-2 text-sm rounded-lg bg-[var(--accent-primary)] text-white font-semibold disabled:opacity-50", children: busy === "import" ? "Importing…" : "Import font files" })
            ] }),
            e.jsx("p", { className: "text-xs text-[var(--text-secondary)] mt-2 leading-snug", children: ".woff2/.woff/.ttf/.otf. Roles come from filenames. Import only fonts you own. Content only — never app chrome." }),
            err && e.jsx("p", { className: "text-xs mt-2", style: { color: "var(--incorrect,#ef4444)" }, children: err })
        ]
    });
};

const AppShortcutsCard = () => {
    const [open, setOpen] = r.useState(!1);
    return e.jsx(SettingsCard, {
        title: "Keyboard shortcuts",
        description: "Quiz, reader and keyboard-cursor shortcuts in one place.",
        icon: e.jsx("svg", {
            xmlns: "http://www.w3.org/2000/svg", width: "16", height: "16", viewBox: "0 0 24 24",
            fill: "none", stroke: "currentColor", strokeWidth: "2", strokeLinecap: "round", strokeLinejoin: "round",
            children: e.jsxs("g", { children: [ e.jsx("rect", { x: "2", y: "6", width: "20", height: "12", rx: "2" }), e.jsx("path", { d: "M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h8" }) ] })
        }),
        children: [ e.jsx("button", {
            onClick: () => setOpen(!0),
            className: "px-3 py-1.5 text-xs font-semibold rounded-lg text-white",
            style: { backgroundColor: "var(--accent-primary)" },
            children: "View all shortcuts"
        }), e.jsx(ShortcutsDialog, { open: open, onClose: () => setOpen(!1) }) ]
    });
};

const PreferencesDefaultsNote = () => e.jsx("p", {
    className: "text-xs text-center text-[var(--text-secondary)] leading-snug pt-2",
    children: "Preferences are universal: they apply to quiz sessions and to the article and Lexi library readers, and are stored on this device."
});

const SETTINGS_TABS = [ [ "general", "General" ], [ "preferences", "Preferences" ] ];

const SETTINGS_TAB_BLURB = {
    general: "Your profile, appearance, databases and data.",
    preferences: "Universal defaults for quizzes and readers."
};

const normalizeSettingsTab = tab => {
    if ("preferences" === tab) return "preferences";
    if ("general" === tab || "profile" === tab || "appearance" === tab || "customization" === tab || "data" === tab) return "general";
    return "general";
};

const UserSettingsScreen = O.memo(({gameLogic: t, onLogout: a, username: s, currentTheme: i, setTheme: n, setGameMode: o, initialTab: l}) => {
    const {resetProgress: m} = t, [w, N] = r.useState({
        activeTab: normalizeSettingsTab(l),
        resettingProgress: !1
    }), D = e => {
        N(t => ({
            ...t,
            ...e
        }));
    }, _ = J(), activeTab = w.activeTab;
    r.useEffect(() => {
        l && D({
            activeTab: normalizeSettingsTab(l)
        });
    }, [ l ]);
    return e.jsx("div", {
        className: "h-full bg-[var(--bg-primary)] p-4 md:p-8 animate-fadeIn overflow-y-auto pb-20 md:pb-8",
        children: e.jsxs("div", {
            className: "max-w-2xl mx-auto animate-slideUp",
            children: [ e.jsxs("div", {
                className: "flex items-center justify-between gap-3 mb-5",
                children: [ e.jsx("div", {
                    className: "flex-1 min-w-0 text-center",
                    children: [ e.jsx("h1", {
                        className: "text-3xl md:text-4xl font-black text-[var(--text-primary)]",
                        children: SETTINGS_TABS.find(([ id ]) => id === activeTab)[1]
                    }), e.jsx("p", {
                        className: "text-sm text-[var(--text-secondary)] mt-1",
                        children: SETTINGS_TAB_BLURB[activeTab]
                    }) ]
                }), e.jsx("button", {
                    onClick: () => o(0),
                    className: "p-2 rounded-lg hover:bg-[var(--bg-secondary)] transition-colors text-[var(--text-primary)]",
                    children: e.jsx("svg", {
                        xmlns: "http://www.w3.org/2000/svg",
                        width: "24",
                        height: "24",
                        viewBox: "0 0 24 24",
                        fill: "none",
                        stroke: "currentColor",
                        strokeWidth: "2",
                        strokeLinecap: "round",
                        strokeLinejoin: "round",
                        children: e.jsxs("g", {
                            children: [ e.jsx("path", {
                                d: "M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"
                            }), e.jsx("path", {
                                d: "M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
                            }) ]
                        })
                    })
                }) ]
            }), e.jsx("div", {
                className: "flex items-center gap-1 mb-5 p-1 rounded-xl bg-[var(--bg-tertiary)] border border-[var(--border-color)]",
                children: SETTINGS_TABS.map(([tab, label]) => e.jsx("button", {
                    onClick: () => D({
                        activeTab: tab
                    }),
                    className: "flex-1 px-2 py-1.5 rounded-lg text-xs font-semibold transition-colors " + (activeTab === tab ? "bg-[var(--accent-primary)] text-white" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"),
                    children: label
                }, tab))
            }), e.jsxs("div", {
                className: "space-y-3",
                children: "preferences" === activeTab ? [ e.jsx(ReferenceLibrarySettings, {
                    key: "library"
                }), e.jsx(DefaultSessionScreenSettings, {
                    key: "session-screen"
                }), e.jsx(SessionQuestionLimitSettings, {
                    key: "session-limit"
                }), e.jsx(TopicFilterSettings, {
                    key: "topic-filter"
                }), e.jsx(HighlightSettingsCard, {
                    key: "highlight-full-words"
                }), e.jsx(KeyboardCursorSettingsCard, {
                    key: "keyboard-cursor"
                }), e.jsx(AiSettingsPanel, {
                    key: "ai"
                }), e.jsx(ContentFontCard, {
                    key: "content-font"
                }), e.jsx(AppShortcutsCard, {
                    key: "shortcuts"
                }), e.jsx(PreferencesDefaultsNote, {
                    key: "note"
                }) ] : [ e.jsx(DisplayNameCard, {
                    key: "name",
                    username: s
                }), e.jsx(ThemeSection, {
                    key: "appearance",
                    currentTheme: i,
                    setTheme: n
                }), e.jsx(LocalDatabaseCard, {
                    key: "databases"
                }), e.jsx(BackupCard, {
                    key: "backup"
                }), e.jsx(AppUpdatesCard, {
                    key: "updates"
                }), e.jsx(ResetProgressCard, {
                    key: "reset",
                    onResetProgress: async () => {
                        _.click(), D({
                            resettingProgress: !0
                        });
                        try {
                            await m();
                        } finally {
                            D({
                                resettingProgress: !1
                            });
                        }
                    },
                    isResetting: w.resettingProgress
                }), e.jsx(PwaStorageCard, {
                    key: "web-storage"
                }) ]
            }) ]
        })
    });
});

UserSettingsScreen.displayName = "ProfilePage";

export { UserSettingsScreen as default };