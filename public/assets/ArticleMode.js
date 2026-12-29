var e = Object.defineProperty, t = (t, s, r) => ((t, s, r) => s in t ? e(t, s, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: r
}) : t[s] = r)(t, "symbol" != typeof s ? s + "" : s, r);

// ----------------------------------------------------------------
// ArticleMode.js — Medical article reader
// ----------------------------------------------------------------
// Renders medical article content. Handles section
// navigation, HTML content rendering, image loading, and article
// metadata display.
//
// Major sections:
//   Imports & vendor aliases
//   Article section definitions (Synopsis, Look For, etc.)
//   ArticleMode component — main article reader
//   Article section navigation
//   Article content renderer
//   Image handling within articles
//
// Imports: vendor.js, DatabaseReaderAdapter.js, index.js,
//          DrugReferenceAdapter.js, ImageViewer.js
// Used by: ui-components.js (lazy import)
// ----------------------------------------------------------------

import { r as s, b as r, aX as a, b2 as o, X as n, aQ as l, C as i, b3 as c, b4 as d, an as u, b5 as x, b6 as m, _ as h, b7 as p, b8 as g, aR as f, z as y, b9 as b, ba as v, R as j, aC as w, a9 as N, y as k, aA as S, aZ as I, a_ as MmGearIcon } from "./vendor.js";

import { readerService as D, getCachedCatalogItems as L, buildCatalogItems as E, IsDatabaseItem as T, GetItemDatabaseConfig as R, ArticleReader as M, invalidateCatalogCache as A, DatabaseReaderAdapter as F, ReaderSettingsModal as ReaderSettingsModal, SelectionToolbar as SelectionToolbar, articleHighlightsStore as articleHighlightsStore, HIGHLIGHT_COLOR_PRESETS as HIGHLIGHT_COLOR_PRESETS, useNotebookStore as mmNotebookStore, NotebookSidebar as NotebookSidebar, openNotebookWithContent as openNotebookWithContent } from "./DatabaseReaderAdapter.js";

import { NotesEditor } from "./notes-editor.js";

import { resolveReaderCapabilities, READER_CAPABILITY } from "./reader-capabilities.js";

import { PLATFORM, ADAPTER_KEY, normalizeAdapterKey } from "./platform-keys.js";

import { rewriteLegacyContentClasses } from "./article-format-support.js";

import { DRUG_SEARCH_PAGE_SIZE } from "./drug-structure.js";

import { MINGMING_PAGE_THEMES, getPageThemeCssVars, resolveEffectivePageTheme, buildPageThemeOptions, readPageTheme, writePageTheme } from "./page-themes.js";

import { onOpenSettings as onOpenSettings } from "./app-shortcuts.js";

import { resolveErrorKind as O, useDeviceViewport as _, LoadingScreen as V, platformDetector as H, unifiedDatabaseService as Me } from "./index.js";
import { unifiedResourceManager as z } from "./unified-resource-manager.js";
import { toastApi as U } from "./toast.js";
import { resourceEventEmitter as P } from "./resource-event-emitter.js";
import { logger as B } from "./logger.js";
import { LS_KEYS } from "./constants.js";

import { DrugReferenceAdapter as G } from "./DrugReferenceAdapter.js";

import { SafeHtml as J, ImageViewer as Y } from "./ImageViewer.js";

import { ClinicalWorkflowScreen } from "./ClinicalWorkflow.js";

import { TabPageHeader, TabCountLine, TabSearchBar, TabEmptyState, LibraryBookIcon } from "./shared-components.js";

import "./button.js";

import "./geminiService.js";

import "./FlashcardViewer.js";

import "./flashcardProgressService.js";

import "./dropdown-menu.js";

import "./imageInterceptor.js";

import "./ImageCacheService.js";

import "./switch.js";

const ANSWER_LETTERS = [ "#", "A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T", "U", "V", "W", "X", "Y", "Z" ];
const DRUG_BROWSE_LETTERS = [ "All", ...ANSWER_LETTERS ];

function DrugSearchScreen({config: e, onBack: t, onDrugSelect: i}) {
    const {isMobile: c} = _({
        listenForResize: !0,
        componentName: "DrugBrowser"
    }), [d, u] = s.useState("All"), [x, m] = s.useState(""), [h, p] = s.useState([]), [g, f] = s.useState([]), [y, b] = s.useState(2), [v, j] = s.useState(!0), [searchTotal, setSearchTotal] = s.useState(0), [searchMoreLoading, setSearchMoreLoading] = s.useState(!1), searchGen = s.useRef(0), w = s.useRef(null), N = s.useRef(null), C = s.useRef(null);
    s.useEffect(() => {
        let t = !1;
        return async function() {
            try {
                j(!0);
                const s = await H.getEngine(), r = new G(s);
                w.current = r;
                const a = await r.getChapters(e);
                if (t) return;
                f(a);
                const _pc = a.find(c => c.documentCount > 0)?.id ?? a[0]?.id ?? 2;
                b(_pc);
                u("All");
                const o = await r.getAllDrugs(e, _pc);
                if (t) return;
                p(o);
            } catch (s) {
                B.error("[DrugBrowser] Failed to initialize:", s);
            } finally {
                t || j(!1);
            }
        }(), () => {
            t = !0;
        };
    }, [ e ]);
    const k = s.useCallback(async (t, s) => {
        const r = w.current;
        if (r) try {
            j(!0);
            const a = "All" === t ? await r.getAllDrugs(e, s) : await r.getDrugsByLetter(e, t, s);
            p(a);
        } catch (a) {
            B.error("[DrugBrowser] Failed to load drugs:", t, a), p([]);
        } finally {
            j(!1);
        }
    }, [ e ]), S = s.useCallback(e => {
        u(e), m(""), C.current && (C.current.value = ""), k(e, y);
    }, [ y, k ]), I = s.useCallback(e => {
        const t = Number(e.target.value);
        b(t), x.length >= 2 || k(d, t);
    }, [ d, x, k ]), D = s.useCallback(t => {
        const s = t.target.value;
        m(s), N.current && (clearTimeout(N.current), N.current = null), searchGen.current++;
        if (s.length < 2) {
            if (0 === s.length) k(d, y);
            else p([]), setSearchTotal(0);
            return;
        }
        N.current = setTimeout(async () => {
            const t = w.current;
            if (!t) return;
            const gen = ++searchGen.current;
            try {
                j(!0);
                const [rows, total] = await Promise.all([
                    t.searchPage(e, s, { limit: DRUG_SEARCH_PAGE_SIZE, offset: 0 }),
                    t.countSearch(e, s)
                ]);
                if (gen !== searchGen.current) return;
                p(rows.map(e => ({
                    id: e.id,
                    title: e.title,
                    globalId: 0,
                    chapterId: 0
                }))), setSearchTotal(total);
            } catch (r) {
                gen === searchGen.current && (B.error("[DrugBrowser] Search failed:", r), p([]), setSearchTotal(0));
            } finally {
                gen === searchGen.current && j(!1);
            }
        }, 300);
    }, [ e, d, y, k ]), loadMoreSearch = s.useCallback(async () => {
        const t = w.current;
        if (!t || x.length < 2 || searchMoreLoading) return;
        const gen = searchGen.current;
        setSearchMoreLoading(!0);
        try {
            const rows = await t.searchPage(e, x, { limit: DRUG_SEARCH_PAGE_SIZE, offset: h.length });
            if (gen !== searchGen.current) return;
            p(prev => {
                const seen = new Set(prev.map(e => e.id));
                return [ ...prev, ...rows.filter(e => !seen.has(e.id)).map(e => ({
                    id: e.id,
                    title: e.title,
                    globalId: 0,
                    chapterId: 0
                })) ];
            });
        } catch (r) {
            B.error("[DrugBrowser] Load more failed:", r);
        } finally {
            setSearchMoreLoading(!1);
        }
    }, [ e, x, h.length, searchMoreLoading ]), L = s.useCallback(() => {
        m(""), C.current && (C.current.value = "", C.current.focus()), k(d, y);
    }, [ d, y, k ]);
    return s.useEffect(() => () => {
        N.current && clearTimeout(N.current);
    }, []), r.jsxs("div", {
        className: "flex flex-col h-full drug-browser",
        style: {
            backgroundColor: "var(--bg-primary)",
            color: "var(--text-primary)"
        },
        children: [ r.jsxs("div", {
            className: "flex items-center gap-2 shrink-0",
            style: {
                position: "relative",
                backgroundColor: "var(--bg-primary)",
                borderBottom: "1px solid var(--border-color)",
                padding: c ? "8px 12px" : "10px 16px",
                minHeight: c ? "48px" : "52px"
            },
            children: [ r.jsx("button", {
                onClick: t,
                className: "flex items-center justify-center shrink-0 rounded-lg transition-colors",
                style: {
                    width: "36px",
                    height: "36px",
                    color: "var(--text-primary)",
                    zIndex: 1
                },
                "aria-label": "Go back",
                children: r.jsx(a, {
                    size: 20
                })
            }), r.jsxs("div", {
                style: {
                    position: "absolute",
                    left: "50%",
                    transform: "translateX(-50%)",
                    maxWidth: c ? "calc(100% - 120px)" : "calc(100% - 220px)",
                    textAlign: "center",
                    pointerEvents: "none",
                    lineHeight: 1.15
                },
                children: [ r.jsx("div", {
                    className: "truncate",
                    style: {
                        fontFamily: "var(--font-serif, 'Merriweather', Georgia, serif)",
                        fontSize: c ? "14px" : "16px",
                        fontWeight: 700,
                        color: "var(--accent-primary)",
                        letterSpacing: "-0.01em"
                    },
                    children: "Drug Browser"
                }), r.jsx("div", {
                    className: "truncate",
                    style: {
                        fontSize: c ? "10px" : "11px",
                        fontWeight: 500,
                        color: "var(--text-secondary)",
                        marginTop: "1px",
                        opacity: .85
                    },
                    children: (e && e.manifest && e.manifest.displayName) || (e && (e.display_name || e.name)) || ""
                }) ]
            }), r.jsx("select", {
                value: y,
                onChange: I,
                className: "shrink-0 rounded-lg text-sm font-medium transition-colors",
                style: {
                    marginLeft: "auto",
                    zIndex: 1,
                    backgroundColor: "var(--bg-tertiary)",
                    color: "var(--text-primary)",
                    border: "1px solid var(--border-color)",
                    padding: c ? "4px 6px" : "5px 10px",
                    maxWidth: c ? "100px" : "160px",
                    fontSize: c ? "11px" : "13px",
                    outline: "none"
                },
                "aria-label": "Select chapter",
                children: g.map(e => r.jsxs("option", {
                    value: e.id,
                    children: [ e.title, e.documentCount ? ` (${e.documentCount})` : "" ]
                }, e.id))
            }) ]
        }), r.jsx("div", {
            className: "shrink-0",
            style: {
                padding: c ? "8px 12px" : "10px 16px",
                borderBottom: "1px solid var(--border-color)"
            },
            children: r.jsxs("div", {
                className: "flex items-center gap-2 rounded-xl",
                style: {
                    backgroundColor: "var(--bg-tertiary)",
                    height: c ? "38px" : "40px",
                    padding: "0 12px"
                },
                children: [ r.jsx(o, {
                    size: 17,
                    style: {
                        color: "var(--text-secondary)",
                        flexShrink: 0
                    }
                }), r.jsx("input", {
                    ref: C,
                    type: "text",
                    placeholder: "Search drugs...",
                    value: x,
                    onChange: D,
                    className: "flex-1 bg-transparent border-none outline-none",
                    style: {
                        color: "var(--text-primary)",
                        caretColor: "var(--accent-primary)",
                        fontSize: "14px"
                    },
                    "aria-label": "Search drugs"
                }), x.length > 0 && r.jsx("button", {
                    onClick: L,
                    className: "flex items-center justify-center shrink-0 rounded-full transition-colors",
                    style: {
                        width: "24px",
                        height: "24px",
                        color: "var(--text-secondary)"
                    },
                    "aria-label": "Clear search",
                    children: r.jsx(n, {
                        size: 16
                    })
                }) ]
            })
        }), !x && r.jsx("div", {
            className: "shrink-0",
            style: {
                borderBottom: "1px solid var(--border-color)",
                padding: c ? "6px 8px" : "8px 12px"
            },
            children: r.jsx("div", {
                className: "flex flex-wrap gap-0.5 justify-center",
                children: DRUG_BROWSE_LETTERS.map(e => {
                    const t = d === e;
                    return r.jsx("button", {
                        onClick: () => S(e),
                        className: "flex items-center justify-center rounded-lg font-semibold transition-all",
                        style: {
                            minWidth: "All" === e ? (c ? "38px" : "46px") : (c ? "30px" : "36px"),
                            height: c ? "30px" : "36px",
                            fontSize: c ? "12px" : "13px",
                            backgroundColor: t ? "var(--accent-primary)" : "transparent",
                            color: t ? "#ffffff" : "var(--text-secondary)",
                            border: "none",
                            boxShadow: t ? "0 2px 8px rgba(0,0,0,0.15)" : "none"
                        },
                        "aria-label": `Browse letter ${e}`,
                        "aria-pressed": t,
                        children: e
                    }, e);
                })
            })
        }), !v && r.jsxs("div", {
            className: "shrink-0",
            style: {
                color: "var(--text-secondary)",
                fontSize: "12px",
                borderBottom: "1px solid var(--border-color)",
                padding: c ? "4px 12px" : "5px 16px"
            },
            children: [ x.length >= 2 ? "Showing " : "", r.jsx("span", {
                style: {
                    fontWeight: 600
                },
                children: h.length
            }), x.length >= 2 ? ` of ${searchTotal}` : "", " ", 1 === (x.length >= 2 ? searchTotal : h.length) ? "drug" : "drugs", x.length >= 2 ? ` matching "${x}"` : "All" === d ? "" : ` starting with "${d}"` ]
        }), r.jsxs("div", {
            className: "flex-1 overflow-y-auto",
            style: {
                backgroundColor: "var(--bg-primary)"
            },
            children: [ v ? r.jsx("div", {
                className: "flex items-center justify-center py-12",
                children: r.jsx(V, {
                    text: "Loading drugs",
                    size: "sm",
                    spinnerStyle: "custom"
                })
            }) : 0 === h.length ? r.jsxs("div", {
                className: "flex flex-col items-center justify-center py-12 px-4 text-center",
                style: {
                    color: "var(--text-secondary)"
                },
                children: [ r.jsx(o, {
                    size: 40,
                    style: {
                        opacity: .3,
                        marginBottom: "12px"
                    }
                }), r.jsx("p", {
                    className: "text-base font-medium",
                    style: {
                        marginBottom: "4px"
                    },
                    children: "No drugs found"
                }), r.jsx("p", {
                    className: "text-sm",
                    children: x.length >= 2 ? `No results for "${x}". Try a different search term.` : "All" === d ? "No drugs found in this chapter." : `No drugs found starting with "${d}" in this chapter.`
                }) ]
            }) : h.map(e => r.jsxs("button", {
                onClick: () => i(e.id, e.title),
                className: "drug-item w-full flex items-center justify-between text-left transition-colors",
                style: {
                    minHeight: c ? "46px" : "48px",
                    backgroundColor: "var(--bg-primary)",
                    color: "var(--text-primary)",
                    borderBottom: "1px solid var(--border-color)",
                    padding: c ? "0 12px" : "0 16px"
                },
                children: [ r.jsx("span", {
                    className: "flex-1 truncate",
                    style: {
                        paddingRight: "8px",
                        fontSize: c ? "14px" : "14.5px",
                        fontFamily: "var(--font-sans, 'Inter', sans-serif)"
                    },
                    children: e.title
                }), r.jsx(l, {
                    size: 16,
                    className: "shrink-0",
                    style: {
                        color: "var(--text-secondary)",
                        opacity: .6
                    }
                }) ]
            }, e.id)), x.length >= 2 && h.length < searchTotal && r.jsx("div", {
                className: "flex justify-center",
                style: {
                    padding: "12px"
                },
                children: r.jsx("button", {
                    onClick: loadMoreSearch,
                    disabled: searchMoreLoading,
                    className: "rounded-lg px-4 py-2 text-sm font-medium transition-colors",
                    style: {
                        backgroundColor: "var(--bg-tertiary)",
                        color: "var(--text-primary)",
                        border: "1px solid var(--border-color)",
                        opacity: searchMoreLoading ? .6 : 1
                    },
                    children: searchMoreLoading ? "Loading…" : `Load more (${searchTotal - h.length} left)`
                })
            }), r.jsx("div", {
                style: {
                    height: c ? "100px" : "80px"
                }
            }) ]
        }) ]
    });
}

const AudioPlayerManager = new class {
    constructor() {
        t(this, "audioElement", null), t(this, "audioUrlCache", new Map), t(this, "adapter", null), 
        t(this, "isNative", i.isNativePlatform()), t(this, "audioContext", null);
    }
    setAdapter(e) {
        this.adapter = e;
    }
    getAudioContext() {
        return this.audioContext || (this.audioContext = new (window.AudioContext || window.webkitAudioContext)), 
        "suspended" === this.audioContext.state && this.audioContext.resume(), this.audioContext;
    }
    async playPronunciation(e, t) {
        const s = `${t}.mp3`, r = `${e.id}:${s}`;
        if (this.isNative) {
            const t = this.getAudioContext();
            if (this.stopCurrentSource(), !this.adapter) return void B.warn("[DrugAudio] No adapter set", null, "DrugAudio");
            const r = await this.adapter.getMediaBlob(e, s);
            if (!r) return void B.warn(`[DrugAudio] Audio not found: ${s}`, null, "DrugAudio");
            try {
                const e = r.buffer.slice(r.byteOffset, r.byteOffset + r.byteLength), s = await t.decodeAudioData(e), a = t.createBufferSource();
                a.buffer = s, a.connect(t.destination), a.start(0), this._currentSource = a;
            } catch (a) {
                B.error("[DrugAudio] Web Audio playback failed", a, "DrugAudio");
            }
        } else {
            let t = this.audioUrlCache.get(r);
            if (!t) {
                if (!this.adapter) return void B.warn("[DrugAudio] No adapter set", null, "DrugAudio");
                const a = await this.adapter.getMediaBlob(e, s);
                if (!a) return void B.warn(`[DrugAudio] Audio not found: ${s}`, null, "DrugAudio");
                const o = new Blob([ a ], {
                    type: "audio/mpeg"
                });
                t = URL.createObjectURL(o), this.audioUrlCache.set(r, t);
            }
            this.audioElement && (this.audioElement.pause(), this.audioElement.currentTime = 0), 
            this.audioElement = new Audio(t);
            try {
                await this.audioElement.play();
            } catch (o) {
                B.error("[DrugAudio] <audio> playback failed", o, "DrugAudio");
            }
        }
    }
    stop() {
        this.stopCurrentSource(), this.audioElement && (this.audioElement.pause(), this.audioElement.currentTime = 0);
    }
    stopCurrentSource() {
        const e = this._currentSource;
        if (e) {
            try {
                e.stop();
            } catch {}
            this._currentSource = void 0;
        }
    }
    dispose() {
        this.stop(), this.audioElement = null, this.audioContext && (this.audioContext.close().catch(() => {}), 
        this.audioContext = null);
        for (const [, e] of this.audioUrlCache.entries()) e.startsWith("blob:") && URL.revokeObjectURL(e);
        this.audioUrlCache.clear();
    }
}, ee = new Set([ "nam", "use", "doa" ]), te = new Set([ "internal-comment" ]), se = new Set([ "black-box-warn", "spa", "mst", "war" ]);

// Wrap every text fragment of a highlight in its own <mark>. A selection can
// span several text nodes (bold runs, list items, multiple rendered lines);
// one <mark> around the whole Range breaks on those boundaries. Per-text-node
// marks keep inline formatting, paint on every line, and never force a text
// colour — the content colour inherits through the mark instead.
function mmMarkHighlight(root, rec) {
    if (!root || !rec || !rec.text) return 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null), nodes = [];
    let node, total = 0;
    while ((node = walker.nextNode())) {
        const parent = node.parentElement;
        if (parent && [ "MARK", "SCRIPT", "STYLE" ].includes(parent.tagName)) continue;
        const len = (node.textContent || "").length;
        nodes.push({ node, start: total, end: total + len });
        total += len;
    }
    if (!nodes.length) return 0;
    const full = nodes.map(item => item.node.textContent || "").join("");
    const from = rec.textAnchor && articleHighlightsStore.findByTextAnchor(full, rec.textAnchor);
    const start = from ? from.startOffset : full.indexOf(String(rec.text));
    if (start < 0) return 0;
    const end = Math.min(full.length, start + String(rec.text).length);
    if (end <= start) return 0;
    let applied = 0;
    for (const item of nodes) {
        const a = Math.max(start, item.start), b = Math.min(end, item.end);
        if (b <= a) continue;
        try {
            const range = document.createRange();
            range.setStart(item.node, a - item.start);
            range.setEnd(item.node, b - item.start);
            const mark = document.createElement("mark");
            mark.style.backgroundColor = rec.color || "#fff59d";
            // Black always reads well on the highlighter palette — same as the
            // rest of the app's highlights.
            mark.style.color = "#000000";
            mark.style.fontWeight = "inherit";
            mark.style.padding = "2px 0";
            mark.style.borderRadius = "2px";
            mark.style.boxDecorationBreak = "clone";
            mark.style.webkitBoxDecorationBreak = "clone";
            mark.style.cursor = "pointer";
            mark.setAttribute("data-highlight", "true");
            mark.setAttribute("data-highlight-id", rec.id);
            mark.setAttribute("data-color", rec.color || "#fff59d");
            mark.title = "Click to remove highlight";
            range.surroundContents(mark);
            applied++;
        } catch (_) {}
    }
    return applied;
}

function DrugDetailScreen({drugDetail: e, config: t, onBack: o, onDrugNavigate: n}) {
    const {isMobile: l} = _({
        listenForResize: !0,
        componentName: "DrugViewer"
    }), [i, x] = s.useState(new Set(ee)), [m, h] = s.useState(!1), [p, g] = s.useState(!1), [settingsOpen, setSettingsOpen] = s.useState(!1), [drugPageTheme, setDrugPageTheme] = s.useState(() => readPageTheme()), [drugSettings, setDrugSettings] = s.useState(() => {
        try {
            const raw = window.localStorage.getItem(LS_KEYS.READER_SETTINGS);
            return { fontSize: 16, colorTheme: "app", defaultHighlighter: "#fff59d", multicolorHighlighting: !0, autoHighlight: !1, addToFlashcard: !0, addToNotebook: !0, aiChatbot: !1, showMediaSidebar: !0, ...(raw ? JSON.parse(raw) : {}) };
        } catch { return { fontSize: 16, colorTheme: "app", defaultHighlighter: "#fff59d", multicolorHighlighting: !0, autoHighlight: !1, addToFlashcard: !0, addToNotebook: !0, aiChatbot: !1, showMediaSidebar: !0 }; }
    }), f = s.useRef(null), [mmSel, setMmSel] = s.useState(null), [mmApplied, setMmApplied] = s.useState([]), [mmHighlightTick, setMmHighlightTick] = s.useState(0), [mmNotebookOpen, setMmNotebookOpen] = s.useState(!1), [mmNotebookMinimized, setMmNotebookMinimized] = s.useState(!1), [mmNotebookPrefill, setMmNotebookPrefill] = s.useState({ active: !1, side: "front", frontText: void 0, backText: void 0 }), mmArticleId = "drug:" + String((t && t.id) || "drug") + ":" + String(e.documentId || "unknown"), y = s.useMemo(() => e.sections.filter(e => !te.has(e.divId)), [ e.sections ]);
    const {isOpen: mmNotebookPanelOpen, closeNotebook: mmCloseNotebook, pendingContent: mmNotebookPendingContent} = mmNotebookStore();
    s.useEffect(() => {
        x(new Set(ee)), h(!1), setMmSel(null), f.current?.scrollTo(0, 0);
    }, [ e.documentId ]);
    s.useEffect(() => {
        setMmApplied([...(articleHighlightsStore.getHighlights(mmArticleId) || [])]);
    }, [ mmArticleId, mmHighlightTick ]);
    const mmContentStyle = s.useMemo(() => ({ color: "var(--text-primary)", fontSize: `${drugSettings.fontSize}px` }), [drugSettings.fontSize]);
    s.useEffect(() => onOpenSettings(() => setSettingsOpen(v => !v)), []);
    const mmUnwrapMarks = s.useCallback(root => {
        if (!root) return;
        root.querySelectorAll("mark[data-highlight]").forEach(mark => {
            const parent = mark.parentNode;
            if (!parent) return;
            while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
            parent.removeChild(mark);
            parent.normalize();
        });
    }, []);
    s.useEffect(() => {
        if (!o || !f.current) return;
        f.current.querySelectorAll(".drug-content").forEach(mmUnwrapMarks);
        for (const h of mmApplied) {
            if (!h || !h.text) continue;
            const section = f.current && f.current.querySelector("#drug-section-" + CSS.escape(String(h.sectionId || "")));
            const root = section && section.querySelector(".drug-content");
            if (root) mmMarkHighlight(root, h);
        }
    }, [ o, mmApplied, mmUnwrapMarks, mmContentStyle ]);
    const mmApplyHighlight = s.useCallback((color, sel) => {
        if (!sel) return;
        const hlColor = color || drugSettings.defaultHighlighter || "#fff59d";
        const rec = {
            id: "drug-hl-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
            articleId: mmArticleId,
            sectionId: sel.sectionId,
            startOffset: sel.start,
            endOffset: sel.end,
            color: hlColor,
            text: sel.text,
            textAnchor: articleHighlightsStore.createTextAnchor(sel.full, sel.start, sel.end)
        };
        articleHighlightsStore.saveHighlight(rec);
        try {
            const section = f.current && f.current.querySelector("#drug-section-" + CSS.escape(String(sel.sectionId || "")));
            const root = section && section.querySelector(".drug-content");
            if (root) mmMarkHighlight(root, rec);
        } catch (_) {}
        setMmApplied(prev => [...(prev || []), rec]);
        setMmSel(null);
        window.getSelection()?.removeAllRanges();
    }, [ mmArticleId, drugSettings.defaultHighlighter ]);
    const mmOnSelection = s.useCallback(() => {
        try {
            const sel = window.getSelection();
            if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
            const range = sel.getRangeAt(0);
            const node = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentElement : range.startContainer;
            const content = node && node.closest(".drug-content");
            const section = content && content.closest("[id^='drug-section-']");
            if (!content || !section) return;
            const preRange = document.createRange();
            preRange.selectNodeContents(content);
            preRange.setEnd(range.startContainer, range.startOffset);
            const start = preRange.toString().length;
            const text = range.toString();
            if (!text.trim()) return;
            const end = start + text.length;
            const fullText = content.textContent || "";
            const guessedStart = fullText.indexOf(text, Math.max(0, start - text.length - 1));
            const finalStart = guessedStart >= 0 ? guessedStart : start;
            const finalEnd = finalStart + text.length;
            const rect = range.getBoundingClientRect();
            const payload = { x: rect.left + rect.width / 2, y: rect.top - 8, text, start: finalStart, end: finalEnd, sectionId: section.id.replace("drug-section-", ""), full: fullText, range: range.cloneRange() };
            // Auto-highlight mirrors the article reader: apply the default
            // colour immediately and never open the selection toolbar.
            if (drugSettings.autoHighlight) {
                mmApplyHighlight(drugSettings.defaultHighlighter, payload);
                return;
            }
            setMmSel(payload);
        } catch (_) {}
    }, [ mmApplyHighlight, drugSettings.autoHighlight, drugSettings.defaultHighlighter ]);
    const mmHighlight = s.useCallback(color => mmApplyHighlight(color, mmSel), [ mmApplyHighlight, mmSel ]);
    s.useEffect(() => { if (drugSettings.autoHighlight) setMmSel(null); }, [ drugSettings.autoHighlight ]);
    const mmRemoveHighlight = s.useCallback(e => {
        const mark = e.target && e.target.closest && e.target.closest("mark[data-highlight-id]");
        if (!mark || !f.current || !f.current.contains(mark)) return;
        articleHighlightsStore.removeHighlight(mmArticleId, mark.getAttribute("data-highlight-id"));
        setMmHighlightTick(t => t + 1);
    }, [ mmArticleId ]);
    const b = s.useCallback(e => {
        x(t => {
            const s = new Set(t);
            return s.has(e) ? s.delete(e) : s.add(e), s;
        });
    }, []), v = s.useCallback(() => {
        if (m) x(new Set), h(!1); else {
            const e = y.map(e => e.divId);
            x(new Set(e)), h(!0);
        }
    }, [ m, y ]), j = s.useCallback(async () => {
        if (!p && e.hasAudio) {
            g(!0);
            try {
                await AudioPlayerManager.playPronunciation(t, e.globalId);
            } finally {
                g(!1);
            }
        }
    }, [ p, e.hasAudio, e.globalId, t ]), w = s.useCallback(e => {
        e.target.closest("a") && e.preventDefault();
    }, []), N = l ? "px-3 pb-3 pt-1" : "px-5 pb-5 pt-2", C = l ? "px-3" : "px-5";
    return r.jsxs("div", {
        className: "flex flex-col h-full drug-viewer",
        style: {
            backgroundColor: "var(--bg-primary)",
            color: "var(--text-primary)",
            ...getPageThemeCssVars(MINGMING_PAGE_THEMES[resolveEffectivePageTheme(drugPageTheme)])
        },
        children: [ r.jsxs("div", {
            className: "flex items-center gap-2 shrink-0",
            style: {
                backgroundColor: "var(--bg-primary)",
                borderBottom: "1px solid var(--border-color)",
                padding: l ? "8px 12px" : "10px 16px",
                minHeight: l ? "48px" : "52px"
            },
            children: [ r.jsx("button", {
                onClick: o,
                className: "flex items-center justify-center shrink-0 rounded-lg transition-colors",
                style: {
                    width: "36px",
                    height: "36px",
                    color: "var(--text-primary)"
                },
                "aria-label": "Go back",
                children: r.jsx(a, {
                    size: 20
                })
            }), r.jsxs("div", {
                className: "flex-1 min-w-0",
                children: [ r.jsx("h1", {
                    className: "font-semibold truncate",
                    style: {
                        fontFamily: "var(--font-serif, 'Merriweather', Georgia, serif)",
                        fontSize: l ? "14px" : "16px",
                        color: "var(--text-primary)",
                        lineHeight: "1.3",
                        letterSpacing: "-0.01em"
                    },
                    title: e.title,
                    children: e.title
                }), e.pronunciation && r.jsx("p", {
                    className: "truncate",
                    style: {
                        fontSize: "12px",
                        color: "var(--text-secondary)",
                        lineHeight: "1.3",
                        marginTop: "1px",
                        fontStyle: "italic"
                    },
                    children: e.pronunciation
                }) ]
            }), e.hasAudio && r.jsx("button", {
                onClick: j,
                disabled: p,
                className: "flex items-center justify-center shrink-0 rounded-lg transition-colors",
                style: {
                    width: "36px",
                    height: "36px",
                    color: p ? "var(--accent-primary)" : "var(--text-secondary)",
                    opacity: p ? .7 : 1
                },
                "aria-label": "Play pronunciation",
                children: r.jsx(c, {
                    size: 20,
                    className: p ? "animate-pulse" : ""
                })
            }), r.jsx("span", {
                className: "font-medium rounded-full",
                style: {
                    fontSize: l ? "10px" : "11px",
                    padding: l ? "3px 8px" : "4px 12px",
                    backgroundColor: "color-mix(in srgb, var(--accent-primary) 12%, transparent)",
                    color: "var(--accent-primary)",
                    letterSpacing: "0.03em",
                    textTransform: "uppercase",
                    flexShrink: 0,
                    maxWidth: l ? "120px" : "180px",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap"
                },
                title: e.chapterName,
                children: e.chapterName
            }), r.jsx("button", {
                onClick: () => setSettingsOpen(!0),
                className: "flex items-center justify-center shrink-0 rounded-lg transition-colors",
                style: { width: "36px", height: "36px", color: "var(--text-secondary)" },
                "aria-label": "Open settings",
                title: "Settings",
                children: r.jsx(MmGearIcon, { size: 16 })
            }) ]
        }), r.jsxs("div", {
            className: "flex items-center justify-between shrink-0",
            style: {
                borderBottom: "1px solid var(--border-color)",
                backgroundColor: "var(--bg-primary)",
                padding: l ? "6px 12px" : "6px 16px"
            },
            children: [ r.jsxs("button", {
                onClick: v,
                className: "flex items-center gap-1.5 text-sm font-medium rounded-md px-2.5 py-1.5 transition-colors",
                style: {
                    color: "var(--accent-primary)",
                    backgroundColor: "transparent"
                },
                children: [ r.jsx(d, {
                    size: 16
                }), m ? "Collapse All" : "Expand All" ]
            }), r.jsxs("span", {
                style: {
                    fontSize: "12px",
                    color: "var(--text-secondary)"
                },
                children: [ y.length, " sections" ]
            }) ]
        }), r.jsxs("div", {
            ref: f,
            className: "flex-1 overflow-y-auto",
            style: {
                backgroundColor: "var(--bg-primary)"
            },
            onClick: e => { w(e); mmRemoveHighlight(e); },
            onMouseUp: () => requestAnimationFrame(mmOnSelection),
            onTouchEnd: () => requestAnimationFrame(mmOnSelection),
            children: [ y.map(e => {
                const t = i.has(e.divId), s = se.has(e.divId);
                return r.jsxs("div", {
                    style: {
                        borderBottom: "1px solid var(--border-color)"
                    },
                    children: [ r.jsxs("button", {
                        onClick: () => b(e.divId),
                        className: `drug-section-header w-full flex items-center justify-between ${C} transition-colors`,
                        style: {
                            minHeight: l ? "44px" : "48px",
                            backgroundColor: "var(--bg-primary)",
                            color: "var(--text-primary)",
                            borderLeft: t ? "3px solid var(--accent-primary)" : "3px solid transparent"
                        },
                        "aria-expanded": t,
                        "aria-controls": `drug-section-${e.divId}`,
                        children: [ r.jsxs("span", {
                            className: "text-left",
                            style: {
                                fontFamily: "var(--font-serif, Georgia, serif)",
                                fontWeight: 600,
                                fontSize: l ? "13px" : "14px",
                                color: s ? "var(--error-color, #ef4444)" : "var(--text-primary)",
                                letterSpacing: "-0.005em"
                            },
                            children: [ s && "⚠ ", e.label ]
                        }), r.jsx(u, {
                            size: 18,
                            className: "shrink-0 transition-transform duration-200",
                            style: {
                                color: "var(--text-secondary)",
                                transform: t ? "rotate(180deg)" : "rotate(0deg)",
                                marginLeft: "8px"
                            }
                        }) ]
                    }), r.jsx("div", {
                        id: `drug-section-${e.divId}`,
                        className: "drug-section-content " + (t ? "expanded" : "collapsed"),
                        children: t && r.jsx("div", {
                            className: N,
                            style: {
                                color: "var(--text-primary)",
                                borderLeft: "3px solid var(--accent-primary)"
                            },
                            children: s ? r.jsx("div", {
                                style: {
                                    backgroundColor: "color-mix(in srgb, var(--error-color, #ef4444) 8%, transparent)",
                                    borderRadius: "8px",
                                    padding: l ? "10px 12px" : "12px 16px",
                                    marginBottom: "8px",
                                    borderLeft: "3px solid var(--error-color, #ef4444)"
                                },
                                children: r.jsx(J, {
                                    html: rewriteLegacyContentClasses(e.htmlContent),
                                    sanitizeLevel: "MEDICAL_NO_COLORS",
                                    className: "drug-content",
                                    style: mmContentStyle
                                })
                            }) : r.jsx(J, {
                                html: rewriteLegacyContentClasses(e.htmlContent),
                                sanitizeLevel: "MEDICAL_NO_COLORS",
                                className: "drug-content",
                                style: mmContentStyle
                            })
                        })
                    }) ]
                }, e.divId);
            }), r.jsx("div", {
                style: {
                    height: l ? "100px" : "80px"
                }
            }) ]
        }), mmSel && r.jsx(SelectionToolbar, {
            position: { x: mmSel.x, y: mmSel.y },
            selectedText: mmSel.text,
            onHighlight: mmHighlight,
            onAddToFlashcard: () => {
                mmSel && setMmNotebookPrefill(t => t.active ? {
                    ...t,
                    active: !0,
                    frontText: mmSel.text,
                    isNewAddition: !0
                } : {
                    active: !0,
                    side: "front",
                    frontText: mmSel.text,
                    isNewAddition: !1
                });
                setMmNotebookOpen(!0), setMmNotebookMinimized(!1);
                setMmSel(null);
            },
            onAddToNotebook: html => {
                openNotebookWithContent(html || mmSel.text);
                setMmSel(null);
            },
            onClose: () => setMmSel(null),
            settings: drugSettings
        }), r.jsx(ReaderSettingsModal, {
            isOpen: settingsOpen,
            onClose: () => setSettingsOpen(!1),
            settings: drugSettings,
            onSettingsChange: e => {
                const next = { ...drugSettings, ...e };
                setDrugSettings(next);
                try { window.localStorage.setItem(LS_KEYS.READER_SETTINGS, JSON.stringify(next)); } catch (error) { B.error("Failed to save the reader settings", error, "ArticleMode"); } // failure is logged in the catch
            },
            pageThemeOption: true,
            pageTheme: drugPageTheme,
            pageThemeOptions: buildPageThemeOptions(),
            onPageThemeChange: themeId => {
                const next = writePageTheme(themeId);
                setDrugPageTheme(next);
                setDrugSettings(prev => {
                    const merged = { ...prev, pageTheme: next };
                    try { window.localStorage.setItem(LS_KEYS.READER_SETTINGS, JSON.stringify(merged)); } catch (error) { B.error("Failed to save the reader page theme", error, "ArticleMode"); } // failure is logged in the catch
                    return merged;
                });
            }
        }), r.jsx(NotebookSidebar, {
            isOpen: mmNotebookOpen && !mmNotebookMinimized,
            onClose: () => {
                setMmNotebookOpen(!1), setMmNotebookMinimized(!1), setMmNotebookPrefill({
                    active: !1,
                    side: "front",
                    frontText: void 0,
                    backText: void 0
                });
            },
            onMinimize: () => setMmNotebookMinimized(!0),
            onClearPrefilled: () => setMmNotebookPrefill({
                active: !1,
                side: "front",
                frontText: void 0,
                backText: void 0
            }),
            articleId: mmArticleId,
            prefilledContent: mmNotebookPrefill.active ? {
                front: mmNotebookPrefill.frontText,
                back: mmNotebookPrefill.backText,
                autoOpenCreator: !0,
                activeSide: mmNotebookPrefill.side
            } : void 0,
            onSideChange: e => setMmNotebookPrefill(t => ({
                ...t,
                side: e
            }))
        }), r.jsx(NotesEditor, {
            isOpen: mmNotebookPanelOpen,
            onClose: mmCloseNotebook,
            pendingContent: mmNotebookPendingContent,
            onClearPending: () => mmNotebookStore.getState().setPendingContent(null),
            contextType: "article",
            contextId: mmArticleId,
            contextTitle: e.title
        }) ]
    });
}

const DRUG_IMG_REGEX = /drug-img:([^\s"'<>]+)/g;

function DrugDocumentReader({config: e, documentId: t, onBack: a}) {
    const [o, n] = s.useState(null), [l, i] = s.useState(!0), [c, d] = s.useState(null), [u, x] = s.useState(t), m = s.useRef(null), h = s.useRef([]), p = s.useCallback(() => {
        for (const e of h.current) try {
            URL.revokeObjectURL(e);
        } catch {}
        h.current = [];
    }, []), g = s.useCallback(async (t, s) => {
        const r = new Set;
        for (const e of t.sections) {
            let t;
            const s = new RegExp(DRUG_IMG_REGEX.source, "g");
            for (;null !== (t = s.exec(e.htmlContent)); ) r.add(t[1]);
        }
        if (0 === r.size) return t;
        B.debug("Processing drug-img references", { count: r.size }, "DrugReferenceAdapter");
        const a = new Map;
        const BATCH_SIZE = 5;
        const imgArray = Array.from(r);
        for (let i = 0; i < imgArray.length; i += BATCH_SIZE) {
            const batch = imgArray.slice(i, i + BATCH_SIZE);
            await Promise.all(batch.map(async t => {
                try {
                    const r = await s.getMediaBlob(e, t);
                    if (r) {
                        const e = t.split(".").pop()?.toLowerCase() || "jpg";
                        const data = (r && r.type === "Buffer" && Array.isArray(r.data)) ? new Uint8Array(r.data) : (Array.isArray(r) ? new Uint8Array(r) : r);
                        const s = new Blob([ data ], {
                            type: "png" === e ? "image/png" : "gif" === e ? "image/gif" : "webp" === e ? "image/webp" : "image/jpeg"
                        }), o = URL.createObjectURL(s);
                        h.current.push(o), a.set(t, o);
                    } else B.warn("DrugReferenceAdapter", `Image not found in media table: ${t}`);
                } catch (r) {
                    B.error("Failed to load image blob", r, "DrugReferenceAdapter");
                }
            }));
        }
        const o = t.sections.map(e => {
            let t = e.htmlContent;
            for (const [s, r] of a) t = t.split(`drug-img:${s}`).join(r);
            return { ...e, htmlContent: t };
        });
        return { ...t, sections: o };
    }, [ e ]), f = s.useCallback(async t => {
        i(!0), d(null), n(null), p();
        try {
            if (!m.current) {
                B.debug("Initializing database engine", {
                    configId: e.id
                }, "DrugReferenceAdapter");
                const t = await H.getEngine();
                m.current = new G(t);
            }
            const s = m.current;
            AudioPlayerManager.setAdapter(s), B.debug("Loading drug detail", {
                documentId: t
            }, "DrugReferenceAdapter");
            const r = await s.getDrugDetail(e, t);
            if (!r) return void d(`Drug document not found (ID: ${t})`);
            const a = await g(r, s);
            B.debug("Drug detail loaded successfully", {
                title: a.title,
                sectionCount: a.sections.length
            }, "DrugReferenceAdapter"), n(a);
        } catch (s) {
            const e = s instanceof Error ? s.message : String(s);
            B.error("Failed to load drug detail", s, "DrugReferenceAdapter"), d(`Failed to load drug information: ${e}`);
        } finally {
            i(!1);
        }
    }, [ e, g, p ]);
    s.useEffect(() => {
        x(t);
    }, [ t ]), s.useEffect(() => {
        f(u);
    }, [ u, f ]),     s.useEffect(() => () => {
        AudioPlayerManager.dispose(), p();
    }, [ p ]);
    const y = s.useCallback(e => {
        x(e);
    }, []), b = s.useCallback(() => {
        f(u);
    }, [ u, f ]);
    return l ? r.jsx("div", {
        className: "flex items-center justify-center h-screen",
        style: {
            backgroundColor: "var(--bg-primary)"
        },
        children: null
    }) : c ? r.jsx("div", {
        className: "flex flex-col items-center justify-center h-screen gap-4",
        style: {
            backgroundColor: "var(--bg-primary)"
        },
        children: r.jsxs("div", {
            className: "text-center max-w-md px-4",
            children: [ r.jsx("h2", {
                className: "text-xl font-semibold mb-2",
                style: {
                    color: "var(--error-color, #ef4444)"
                },
                children: "Error"
            }), r.jsx("p", {
                className: "mb-6 text-sm leading-relaxed",
                style: {
                    color: "var(--text-secondary)"
                },
                children: c
            }), r.jsxs("div", {
                className: "flex gap-3 justify-center",
                children: [ r.jsx("button", {
                    onClick: b,
                    className: "px-5 py-2 rounded-lg text-sm font-medium transition-colors",
                    style: {
                        backgroundColor: "var(--accent-primary)",
                        color: "white"
                    },
                    onMouseEnter: e => e.currentTarget.style.opacity = "0.9",
                    onMouseLeave: e => e.currentTarget.style.opacity = "1",
                    children: "Retry"
                }), r.jsx("button", {
                    onClick: a,
                    className: "px-5 py-2 rounded-lg text-sm font-medium transition-colors",
                    style: {
                        backgroundColor: "var(--bg-tertiary, #374151)",
                        color: "var(--text-primary)"
                    },
                    onMouseEnter: e => e.currentTarget.style.opacity = "0.9",
                    onMouseLeave: e => e.currentTarget.style.opacity = "1",
                    children: "Go Back"
                }) ]
            }) ]
        })
    }) : o ? r.jsx(DrugDetailScreen, {
        drugDetail: o,
        config: e,
        onBack: a,
        onDrugNavigate: y
    }) : r.jsxs("div", {
        className: "flex flex-col items-center justify-center h-screen",
        style: {
            backgroundColor: "var(--bg-primary)"
        },
        children: [ r.jsx("p", {
            style: {
                color: "var(--text-secondary)"
            },
            children: "No drug information available"
        }), r.jsx("button", {
            onClick: a,
            className: "mt-4 px-5 py-2 rounded-lg text-sm font-medium transition-colors",
            style: {
                backgroundColor: "var(--accent-primary)",
                color: "white"
            },
            onMouseEnter: e => e.currentTarget.style.opacity = "0.9",
            onMouseLeave: e => e.currentTarget.style.opacity = "1",
            children: "Go Back"
        }) ]
    });
}

// One level loader for both topic screens: a child level is complete, the
// root is paged ({ nodes, nextCursor }).
async function loadTocLevel(e, t = null, onAttempt = null) {
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt++) try {
        return null != t ? { nodes: await D.getTOCChildren(e, t), nextCursor: null } : await D.getRootTOCPage(e);
    } catch (error) {
        lastError = error, B.warn(`TOC load attempt ${attempt + 1} failed`, {
            error: error.message
        }, "TOC"), onAttempt && onAttempt(attempt + 1), attempt < 2 && await new Promise(e => setTimeout(e, 1e3 * Math.pow(2, attempt)));
    }
    throw lastError || new Error("Failed to load TOC");
}

function DrugTopicListScreen({config: e, onBack: t, onTopicSelect: n}) {
    const [i, c] = s.useState(!0), [d, u] = s.useState(null), [x, m] = s.useState([]), [h, p] = s.useState([]), [g, f] = s.useState(""), [y, b] = s.useState(0), [j, w] = s.useState([]), [N, C] = s.useState(!1), [tocCursor, setTocCursor] = s.useState(null);
    s.useEffect(() => {
        v();
    }, [ e ]);
    const v = async (t, s = !1) => {
        c(!0), s || (u(null), b(0));
        try {
            const level = await loadTocLevel(e, t, n => b(n));
            m(level.nodes), setTocCursor(level.nextCursor), b(0), c(!1);
        } catch (r) {
            B.error("Failed to load TOC after all retries", r, "TOCBrowser"), u(`Failed to load table of contents. ${r?.message || "Please try again."}`), 
            c(!1);
        }
    }, loadMore = async () => {
        if (!tocCursor) return;
        c(!0);
        try {
            const page = await D.getRootTOCPage(e, tocCursor);
            m(prev => [ ...prev, ...page.nodes ]), setTocCursor(page.nextCursor);
        } catch (r) {
            B.warn("Failed to load more topics", { error: r }, "TOCBrowser");
        } finally {
            c(!1);
        }
    };
    s.useEffect(() => {
        if (!g.trim()) return w([]), C(!1), void 0;
        C(!0);
        const t = setTimeout(async () => {
            try {
                const t = await D.searchTOC(e, g.trim());
                w(t);
            } catch (r) {
                B.warn("Search failed", { error: r }, "TOCBrowser"), w([]);
            }
        }, 300);
        return () => clearTimeout(t);
    }, [ g, e ]);
    let A;
    A = N ? j : (g ? x.filter(e => e.name.toLowerCase().includes(g.toLowerCase())) : x);
    return i && 0 === x.length ? r.jsx("div", {
        className: "h-screen",
        style: {
            background: "var(--bg-primary)"
        },
        children: r.jsx(V, {
            text: "Loading table of contents",
            size: "md",
            fullScreen: !0,
            spinnerStyle: "custom"
        })
    }) : d ? r.jsx("div", {
        className: "flex flex-col items-center justify-center h-screen",
        style: {
            background: "var(--bg-primary)"
        },
        children: r.jsxs("div", {
            className: "text-center",
            children: [ r.jsx("h2", {
                className: "text-2xl font-bold text-red-600 mb-2",
                children: "Error"
            }), r.jsx("p", {
                className: "mb-4",
                style: {
                    color: "var(--text-secondary)"
                },
                children: d
            }), r.jsxs("div", {
                className: "flex gap-3 justify-center",
                children: [ r.jsxs("button", {
                    onClick: () => v(void 0, !0),
                    className: "px-4 py-2 rounded",
                    style: {
                        background: "var(--accent-primary)",
                        color: "white"
                    },
                    children: [ "Retry ", y > 0 && `(${y})` ]
                }), r.jsx("button", {
                    onClick: t,
                    className: "px-4 py-2 rounded border",
                    style: {
                        borderColor: "var(--border-color)",
                        color: "var(--text-primary)"
                    },
                    children: "Go Back"
                }) ]
            }) ]
        })
    }) : r.jsxs("div", {
        className: "flex flex-col h-screen",
        style: {
            background: "var(--bg-primary)"
        },
        children: [ r.jsxs("div", {
            className: "flex items-center gap-4 px-4 py-3 border-b flex-shrink-0 z-10",
            style: {
                background: "var(--accent-primary)",
                borderColor: "var(--border-color)",
                color: "white"
            },
            children: [ r.jsx("button", {
                onClick: () => {
                    if (0 === h.length) return void t();
                    const e = h.slice(0, -1);
                    p(e);
                    const s = e.length > 0 ? e[e.length - 1].id : void 0;
                    v(s);
                },
                className: "p-2 rounded hover:bg-white/10 transition-colors",
                children: r.jsx(a, {
                    size: 24
                })
            }), r.jsxs("div", {
                className: "flex-1",
                children: [ r.jsx("h1", {
                    className: "text-lg font-semibold",
                    children: h.length > 0 ? h[h.length - 1].name : e.name
                }), h.length > 0 && r.jsx("p", {
                    className: "text-sm opacity-90",
                    children: e.name
                }) ]
            }) ]
        }), r.jsx("div", {
            className: "px-4 py-3 border-b flex-shrink-0",
            style: {
                borderColor: "var(--border-color)"
            },
            children: r.jsxs("div", {
                className: "flex items-center gap-2 px-3 py-2 rounded-lg",
                style: {
                    background: "var(--bg-secondary)"
                },
                children: [ r.jsx(o, {
                    size: 20,
                    style: {
                        color: "var(--text-secondary)"
                    }
                }), r.jsx("input", {
                    type: "text",
                    placeholder: "Search topics...",
                    value: g,
                    onChange: e => f(e.target.value),
                    className: "flex-1 bg-transparent outline-none",
                    style: {
                        color: "var(--text-primary)"
                    }
                }) ]
            })
        }), h.length > 0 && r.jsx("div", {
            className: "px-4 py-2 text-sm border-b flex-shrink-0",
            style: {
                background: "var(--bg-secondary)",
                borderColor: "var(--border-color)",
                color: "var(--text-secondary)"
            },
            children: N ? "Search results" : "Table of Contents"
        }), r.jsx("div", {
            className: "flex-1 overflow-y-auto",
            children: 0 === A.length ? r.jsx("div", {
                className: "flex flex-col items-center justify-center h-full",
                children: r.jsx("p", {
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: "No topics found"
                })
            }) : r.jsx("div", {
                className: "divide-y",
                style: {
                    borderColor: "var(--border-color)"
                },
                children: [ A.map(e => r.jsxs("button", {
                    onClick: () => {
                        if (N && e.docId) {
                            n(e.docId, e.name);
                            return;
                        }
                        return (async e => {
                            "group" === e.kind ? (p([ ...h, e ]), await v(e.id)) : e.docKey ? n(e.docKey, e.name) : null;
                        })(e);
                    },
                    className: "w-full flex items-center justify-between px-4 py-4 hover:bg-opacity-50 transition-colors text-left",
                    style: {
                        background: "transparent",
                        color: "var(--text-primary)"
                    },
                    onMouseEnter: e => {
                        e.currentTarget.style.background = "var(--bg-secondary)";
                    },
                    onMouseLeave: e => {
                        e.currentTarget.style.background = "transparent";
                    },
                    children: [ r.jsx(J, {
                        html: e.name,
                        tag: "span",
                        className: "flex-1 font-medium",
                        sanitizeLevel: "MEDICAL"
                    }), r.jsx(l, {
                        size: 20,
                        style: {
                            color: "var(--text-secondary)"
                        }
                    }) ]
                }, e.id)), tocCursor && !g.trim() && r.jsx("button", {
                    onClick: loadMore,
                    disabled: i,
                    className: "w-full flex items-center justify-center px-4 py-3.5 text-sm transition-colors disabled:opacity-50",
                    style: {
                        background: "transparent",
                        color: "var(--text-secondary)"
                    },
                    children: i ? "Loading..." : "Load more topics"
                }) ]
            })
        }) ]
    });
}

const TOPIC_FILTER_OPTIONS = [ {
    key: "all",
    label: "ALL"
}, {
    key: "adult",
    label: "ADULT"
}, {
    key: "pediatric",
    label: "PEDIATRIC"
}, {
    key: "patient",
    label: "PATIENT"
} ];

function DrugTopicSearchScreen({config: e, onBack: t, onTopicSelect: i}) {
    const [c, d] = s.useState(!0), [u, h] = s.useState(null), [p, g] = s.useState([]), [f, y] = s.useState("all"), [b, v] = s.useState(""), [j, w] = s.useState([]), [N, C] = s.useState(!1), k = p.length > 0 ? p[p.length - 1] : null, S = s.useMemo(() => k?.entries ?? [], [ k ]), I = k?.entry?.name ?? e.name, L = p.length <= 1, E = s.useCallback(t => loadTocLevel(e, t), [ e ]);
    s.useEffect(() => {
        let cancelled = !1;
        return (async () => {
            d(!0), h(null);
            try {
                const t = await E();
                if (cancelled) return;
                g([ {
                    entry: null,
                    entries: t.nodes,
                    cursor: t.nextCursor
                } ]);
            } catch (t) {
                if (cancelled) return;
                h(t.message || "Failed to load table of contents");
            } finally {
                cancelled || d(!1);
            }
        })(), () => {
            cancelled = !0;
        };
    }, [ e, E ]);
    const T = s.useCallback(async e => {
        if ("group" === e.kind) {
            d(!0), h(null);
            try {
                const t = await E(e.id);
                g(s => [ ...s, {
                    entry: e,
                    entries: t.nodes,
                    cursor: t.nextCursor
                } ]), v("");
            } catch (t) {
                h(t.message || "Failed to load topics");
            } finally {
                d(!1);
            }
        } else e.docKey && i(e.docKey, e.name);
    }, [ E, i ]),
    // The root level of a large library is paged: "Load more" appends the
    // next page of top level articles.
    loadMore = s.useCallback(async () => {
        const t = p[p.length - 1];
        if (!t || !t.cursor) return;
        d(!0);
        try {
            const r = await D.getRootTOCPage(e, t.cursor);
            g(s => s.map((e, i) => i === s.length - 1 ? {
                ...e,
                entries: [ ...e.entries, ...r.nodes ],
                cursor: r.nextCursor
            } : e));
        } catch (r) {
            B.warn("Failed to load more topics", {
                error: r
            }, "TopicTOC");
        } finally {
            d(!1);
        }
    }, [ e, p ]), R = s.useCallback(() => {
        if (N) return C(!1), v(""), w([]);
        L ? t() : (g(e => e.slice(0, -1)), v(""));
    }, [ L, t, N ]), M = s.useMemo(() => "all" === f ? S : S.filter(e => "group" === e.kind || e.audience === f), [ S, f ]);
    const [se, le] = s.useState(!1), ae = s.useRef(null);
    s.useEffect(() => {
        if (!b.trim()) return w([]), C(!1), clearTimeout(ae.current), void le(!1);
        C(!0), le(!0);
        const t = setTimeout(async () => {
            try {
                const t = await D.searchTOC(e, b.trim());
                w(t);
            } catch (e) {
                B.warn("Search failed", { error: e }, "TopicTOC"), w([]);
            } finally {
                le(!1);
            }
        }, 300);
        return () => clearTimeout(t);
    }, [ b, e ]);
    let A;
    A = N ? (b.trim() ? j : []) : (b.trim() ? M.filter(e => e.name.toLowerCase().includes(b.toLowerCase())) : M);
    const F = s.useMemo(() => {
        const e = {
            all: 0,
            adult: 0,
            pediatric: 0,
            patient: 0
        };
        for (const t of S) if ("article" === t.kind) {
            e.all++;
            const s = t.audience;
            s && s in e && e[s]++;
        }
        return e;
    }, [ S ]), O = !N && (S.some(e => "article" === e.kind) || L);
    return c && 0 === p.length ? r.jsx("div", {
        className: "h-screen",
        style: {
            background: "var(--bg-primary)"
        },
        children: r.jsx(V, {
            text: "Loading Library",
            size: "md",
            fullScreen: !0,
            spinnerStyle: "custom"
        })
    }) : u && 0 === p.length ? r.jsx("div", {
        className: "flex flex-col items-center justify-center h-screen",
        style: {
            background: "var(--bg-primary)"
        },
        children: r.jsxs("div", {
            className: "text-center",
            children: [ r.jsx("h2", {
                className: "text-2xl font-bold text-red-600 mb-2",
                children: "Error"
            }), r.jsx("p", {
                className: "mb-4",
                style: {
                    color: "var(--text-secondary)"
                },
                children: u
            }), r.jsxs("div", {
                className: "flex gap-3 justify-center",
                children: [ r.jsx("button", {
                    onClick: () => window.location.reload(),
                    className: "px-4 py-2 rounded",
                    style: {
                        background: "var(--accent-primary)",
                        color: "white"
                    },
                    children: "Retry"
                }), r.jsx("button", {
                    onClick: t,
                    className: "px-4 py-2 rounded border",
                    style: {
                        borderColor: "var(--border-color)",
                        color: "var(--text-primary)"
                    },
                    children: "Go Back"
                }) ]
            }) ]
        })
    }) : r.jsxs("div", {
        className: "flex flex-col h-screen",
        style: {
            background: "var(--bg-primary)"
        },
        children: [ r.jsxs("div", {
            className: "flex items-center gap-3 px-4 py-3 border-b flex-shrink-0",
            style: {
                background: "#0057B8",
                borderColor: "var(--border-color)",
                color: "white"
            },
            children: [ r.jsx("button", {
                onClick: R,
                className: "p-2 rounded hover:bg-white/10 transition-colors",
                children: r.jsx(a, {
                    size: 22
                })
            }), r.jsxs("div", {
                className: "flex-1 min-w-0",
                children: [ r.jsx("h1", {
                    className: "text-lg font-semibold truncate",
                    children: N ? "Search" : I
                }), !L && !N && r.jsx("p", {
                    className: "text-sm opacity-80 truncate",
                    children: e.name
                }) ]
            }), !c && !N && r.jsxs("span", {
                className: "text-sm opacity-80 flex-shrink-0",
                children: [ M.length, " ", 1 === M.length ? "item" : "items", " displayed" ]
            }) ]
        }), r.jsx("div", {
            className: "px-4 py-3 border-b flex-shrink-0",
            style: {
                borderColor: "var(--border-color)"
            },
            children: r.jsxs("div", {
                className: "flex items-center gap-2 px-3 py-2 rounded-lg",
                style: {
                    background: "var(--bg-secondary)"
                },
                children: [ r.jsx(o, {
                    size: 18,
                    style: {
                        color: "var(--text-secondary)"
                    }
                }), r.jsx("input", {
                    type: "text",
                    placeholder: "Search all topics...",
                    value: b,
                    onChange: e => v(e.target.value),
                    className: "flex-1 bg-transparent outline-none text-sm",
                    style: {
                        color: "var(--text-primary)"
                    }
                }), b && r.jsx("button", {
                    onClick: () => v(""),
                    className: "p-0.5",
                    children: r.jsx(n, {
                        size: 16,
                        style: {
                            color: "var(--text-secondary)"
                        }
                    })
                }) ]
            })
        }), O && r.jsx("div", {
            className: "flex border-b flex-shrink-0 px-2 gap-1",
            style: {
                borderColor: "var(--border-color)",
                background: "var(--bg-secondary)"
            },
            children: TOPIC_FILTER_OPTIONS.map(e => {
                const t = f === e.key, s = F[e.key];
                return r.jsxs("button", {
                    onClick: () => y(e.key),
                    className: "flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold tracking-wide transition-colors relative",
                    style: {
                        color: t ? "#0057B8" : "var(--text-secondary)",
                        background: "transparent"
                    },
                    children: [ e.label, s > 0 && r.jsx("span", {
                        className: "text-[10px] px-1.5 py-0.5 rounded-full",
                        style: {
                            background: t ? "#0057B8" : "var(--bg-tertiary, var(--bg-secondary))",
                            color: t ? "white" : "var(--text-secondary)"
                        },
                        children: s
                    }), t && r.jsx("span", {
                        className: "absolute bottom-0 left-2 right-2 h-0.5 rounded-t",
                        style: {
                            background: "#0057B8"
                        }
                    }) ]
                }, e.key);
            })
        }), c && p.length > 0 && r.jsx("div", {
            className: "px-4 py-8 text-center",
            children: r.jsx(V, {
                text: "Loading...",
                size: "sm",
                spinnerStyle: "custom"
            })
        }), se && b.trim() && r.jsx("div", {
            className: "px-4 py-4 text-center",
            children: r.jsx(V, {
                text: "Searching...",
                size: "sm",
                spinnerStyle: "custom"
            })
        }), !c && r.jsx("div", {
            className: "flex-1 overflow-y-auto",
            children: N && !b.trim() ? r.jsxs("div", {
                className: "flex flex-col items-center justify-center h-full px-4",
                children: [ r.jsx(o, {
                    size: 48,
                    className: "mb-4 opacity-20",
                    style: {
                        color: "var(--text-secondary)"
                    }
                }), r.jsxs("p", {
                    className: "text-center",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: [ "Type to search across all topics" ]
                }) ]
            }) : 0 === A.length ? r.jsx("div", {
                className: "flex flex-col items-center justify-center h-full px-4",
                children: r.jsx("p", {
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: b ? "No topics match your search" : "No topics found"
                })
            }) : r.jsxs("div", {
                className: "divide-y",
                style: {
                    borderColor: "var(--border-color)"
                },
                children: [ A.map(e => r.jsxs("button", {
                    onClick: () => T(e),
                    className: "w-full flex items-center gap-3 px-4 py-3.5 transition-colors text-left group",
                    style: {
                        background: "transparent",
                        color: "var(--text-primary)"
                    },
                    onMouseEnter: e => {
                        e.currentTarget.style.background = "var(--bg-secondary)";
                    },
                    onMouseLeave: e => {
                        e.currentTarget.style.background = "transparent";
                    },
                    children: [ "article" === e.kind ? r.jsx(x, {
                        size: 18,
                        className: "flex-shrink-0 opacity-40",
                        style: {
                            color: "#0057B8"
                        }
                    }) : r.jsx(m, {
                        size: 18,
                        className: "flex-shrink-0 opacity-50",
                        style: {
                            color: "var(--text-secondary)"
                        }
                    }), r.jsx(J, {
                        html: e.name,
                        tag: "span",
                        className: "flex-1 text-sm font-medium",
                        sanitizeLevel: "MEDICAL"
                    }), "article" === e.kind && e.audience && "adult" !== e.audience && r.jsx("span", {
                        className: "text-[10px] px-1.5 py-0.5 rounded-full flex-shrink-0 uppercase font-semibold",
                        style: {
                            background: "patient" === e.audience ? "#F59E0B20" : "#8B5CF620",
                            color: "patient" === e.audience ? "#D97706" : "#7C3AED"
                        },
                        children: e.audience
                    }), "group" === e.kind && r.jsx(l, {
                        size: 18,
                        className: "flex-shrink-0 opacity-40",
                        style: {
                            color: "var(--text-secondary)"
                        }
                    }) ]
                }, e.id)), k?.cursor && !b.trim() ? r.jsx("button", {
                    key: "load-more",
                    onClick: loadMore,
                    disabled: c,
                    className: "w-full flex items-center justify-center px-4 py-3.5 text-sm hover:bg-opacity-50 transition-colors disabled:opacity-50",
                    style: {
                        background: "transparent",
                        color: "var(--text-secondary)"
                    },
                    children: c ? "Loading..." : "Load more articles"
                }) : null ]
            })
        }) ]
    });
}


function extractResourceId(e) {
    const t = e.replace("local:", ""), s = t.indexOf("/");
    return s >= 0 ? t.substring(0, s) : t;
}

const readerContentTypeLabel = e => {
    switch (e) {
      case "article":
      default:
        return r.jsx(x, {
            className: "w-5 h-5"
        });

      case "book":
        return r.jsx(w, {
            className: "w-5 h-5"
        });

      case "library":
        return r.jsx(LibraryBookIcon, {
            className: "w-5 h-5"
        });
    }
}, buildLibBadges = (version, tags) => {
    const out = [];
    const v = version && !["local", "offline", "unknown", ""].includes(String(version).toLowerCase()) ? version : null;
    if (v) out.push(r.jsx("span", {
        className: "mm-tab-badge",
        children: v
    }, "v"));
    const list = Array.isArray(tags) ? tags : [];
    for (const t of list) {
        if (!t) continue;
        out.push(r.jsx("span", {
            className: "mm-tab-badge",
            children: String(t)
        }, "t:" + t));
    }
    return out;
}, We = ({item: e, onOpen: n}) => {
    // A manifest may declare an `icon` whose file never made it into the
    // folder, which used to leave the browser's broken-image glyph in the
    // card. Any load failure now falls back to the library mark instead.
    const badges = buildLibBadges(e.manifestVersion, e.manifestTags), [iconFailed, setIconFailed] = s.useState(!1), showIcon = !!e.icon && !iconFailed;
    return r.jsxs("div", {
        className: "mm-tab-card",
        onClick: () => n(e),
        role: "button",
        tabIndex: 0,
        onKeyDown: t => {
            "Enter" !== t.key && " " !== t.key || (t.preventDefault(), n(e));
        },
        children: [ r.jsxs("div", {
            className: "mm-tab-card-top",
            children: [ r.jsx("div", {
                className: "mm-tab-card-icon",
                children: showIcon ? r.jsx("img", {
                    src: e.icon,
                    alt: "",
                    "data-no-intercept": "true",
                    onError: () => setIconFailed(!0)
                }) : r.jsx("div", {
                    className: "mm-fallback-icon",
                    style: {
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: "24px",
                        height: "24px"
                    },
                    children: readerContentTypeLabel(e.type)
                })
            }), r.jsx("h3", {
                className: "mm-tab-card-title",
                children: e.title
            }), badges.length > 0 && r.jsx("div", {
                className: "mm-tab-card-badges mm-badge-lib",
                children: badges
            }) ]
        }), r.jsx("p", {
            className: "mm-tab-card-desc",
            children: e.description
        }), r.jsxs("div", {
            className: "mm-tab-card-footer",
            children: [ r.jsx("div", {
                className: "mm-tab-card-info",
                children: e.author
            }) ]
        }) ]
    });
}, ArticleMode = j.memo(({onBack: e, onChromeHiddenChange: onChromeHiddenChange, initialLibraryId: initialLibraryId = null, onQuickResumeConsumed: onQuickResumeConsumed}) => {
    // 2026-10-30: the type-filter state ("All"/"Libraries"/"Books"/"Notes") and its
    // single read in the catalog useMemo were removed — no control ever wrote it,
    // so the filter evaluated to "All" on every render since the page shipped.
    // If a type filter re-enters the UI, re-add the branch in the `pe` memo.
    const [t, n] = s.useState(""), [l, i] = s.useState({}), [c, d] = s.useState("downloaded"), [m, h] = s.useState(!1), [p, g] = s.useState(!1), [f, y] = s.useState(null), [b, v] = s.useState(null), w = L(), [S, I] = s.useState(!w), [D, _] = s.useState(w ?? []), [W, H] = s.useState(!1), [Q, K] = s.useState(!1), [ee, te] = s.useState(null), [se, re] = s.useState(!1);
    const ce = j.useCallback(async () => {
        L() || I(!0);
        try {
            const e = await E();
            _(e);
        } catch (e) {
            B.error("Failed to load databases", e, "ArticleMode"), _([]);
        } finally {
            I(!1);
        }
    }, []);
    s.useEffect(() => {
        ce();
    }, [ ce ]);
    const de = s.useMemo(() => D.map(e => e.id), [ D ]), {installedResources: ue, installationChecked: xe} = ((e = []) => {
        const [a, o] = s.useState(new Set), [n, l] = s.useState(!1), i = s.useRef(e), c = s.useMemo(() => e.join(","), [ e ]);
        s.useEffect(() => {
            i.current = e;
        }, [ e, c ]);
        const d = s.useRef(0), u = s.useCallback(async () => {
            const e = ++d.current, t = [ ...i.current ], s = await Promise.allSettled(t.map(e => z.isResourceInstalled(e)));
            if (e !== d.current) return;
            const r = new Set;
            s.forEach((e, s) => {
                "fulfilled" === e.status && e.value ? r.add(t[s]) : "rejected" === e.status && B.error("Failed to check installation", e.reason, "useResourceDownload");
            }), o(r), l(!0);
        }, []), x = s.useCallback(async e => {
            try {
                const t = await z.isResourceInstalled(e);
                return o(s => {
                    const r = new Set(s);
                    return t ? r.add(e) : r.delete(e), r;
                }), t;
            } catch (t) {
                return B.error("Failed to check installation", t, "useResourceDownload"), !1;
            }
        }, []);
        return s.useEffect(() => {
            i.current.length > 0 && u();
        }, [ c, u ]), s.useEffect(() => {
            const e = P.on("resourceDeleted", e => {
                B.debug("Resource deleted event received", {
                    resourceId: e.resourceId
                }, "useResourceDownload"), o(t => {
                    const s = new Set(t);
                    return s.delete(e.resourceId), s;
                });
            });
            return () => {
                e();
            };
        }, []), {
            installedResources: a,
            installationChecked: n,
            checkInstallation: x,
            refreshInstallationStatus: u
        };
    })(de), he = s.useMemo(() => {
        if (xe) return ue;
        const e = new Set;
        for (const t of D) if (t._isDatabaseItem && t._databaseConfig && t.tags?.includes("Downloaded")) {
            const s = t._databaseConfig.path;
            s.startsWith("local:") && e.add(extractResourceId(s));
        }
        return e;
    }, [ D, xe, ue ]);
    s.useEffect(() => {
        i(() => {
            const e = {};
            return he.forEach(t => {
                e[t] = {
                    progress: 100,
                    status: "completed"
                };
            }), e;
        });
    }, [ he ]);
    const pe = s.useMemo(() => {
        // The notebook has its own home tab; it is not a user-facing library.
        let e = D.filter(entry => {
            const path = String(entry._databaseConfig?.path || "");
            return String(entry.id) !== "notebook" && entry.manifest?.resourceId !== "notebook" && !path.endsWith(":notebook");
        });
        return "downloaded" === c && (e = e.filter(e => {
            if (e._isDatabaseItem && e._databaseConfig) {
                const t = e._databaseConfig.path;
                if (t.startsWith("local:")) {
                    const e = extractResourceId(t);
                    return he.has(e);
                }
            }
            return "completed" === l[e.id]?.status;
        })), 
        t && (e = e.filter(e => e.title.toLowerCase().includes(t.toLowerCase()) || e.author.toLowerCase().includes(t.toLowerCase()) || e.category.toLowerCase().includes(t.toLowerCase()) || e.description.toLowerCase().includes(t.toLowerCase()))), 
        [ ...e ].sort((e, t) => t.popularity - e.popularity);
    }, [ D, t, c, l, he, u ]), openReaderFor = e => {
        if (y(e), e._isClinicalWorkflow) re(!0); else {
            if (T(e) && e._databaseConfig) {
                const t = e._databaseConfig;
                const _adapter = normalizeAdapterKey((t.manifest && t.manifest.adapter) || t.platform);
                if (_adapter === ADAPTER_KEY.DRUG_REFERENCE) return void K(!0);
                if (_adapter === ADAPTER_KEY.ARTICLE_PARTS) return void g(!0);
            }
            h(!0);
        }
    };
    // Quick Resume from Home: open the library straight into its reader; the
    // reader itself reopens the last article (LAST_OPENED_ARTICLE).
    // Route through the same adapter-aware resolver as the click path so a
    // quick-resumed drug-reference/topic-screen library lands on its own home
    // screen, not the generic article reader.
    const quickResumeOpened = s.useRef(!1);
    s.useEffect(() => {
        if (quickResumeOpened.current || !initialLibraryId || !D.length) return;
        const item = D.find(x => String(x.id) === String(initialLibraryId) || String(x.resourceId) === String(initialLibraryId));
        if (!item) return;
        quickResumeOpened.current = !0;
        onQuickResumeConsumed && onQuickResumeConsumed();
        openReaderFor(item);
    }, [ D, initialLibraryId ]);
    const fe = (e, t) => {
        v(e), h(!0);
    };
    // Full-screen reader portals (clinical workflow, drug document/search/topics, article
    // reader) are `fixed inset-0 z-9999` over the app header. Do not render the
    // header under them; bring it back when the reader closes.
    const readerOverlayActive = !!(se || (f && T(f) && (null !== ee || Q || p || m)));
    s.useEffect(() => {
        onChromeHiddenChange && onChromeHiddenChange(readerOverlayActive);
        return () => {
            onChromeHiddenChange && onChromeHiddenChange(!1);
        };
    }, [ readerOverlayActive, onChromeHiddenChange ]);
    // One owner for the whole overlay group. The screens stay mounted while
    // stacked, so only the group becoming inactive may release the database
    // and clear the shared selection. The resource is kept in a ref because a
    // back handler may clear the selection in the same render.
    const overlayResourceRef = s.useRef(null);
    s.useEffect(() => {
        if (readerOverlayActive && f && T(f)) overlayResourceRef.current = f;
    }, [ f, readerOverlayActive ]);
    s.useEffect(() => {
        if (readerOverlayActive) return;
        const resource = overlayResourceRef.current;
        overlayResourceRef.current = null;
        if (resource) {
            try { Me.closeDatabase(resource.id); } catch (_) {}
            try { Me.clearArticleCache(resource.id); } catch (_) {}
        }
        te(null), K(false), g(false), h(false), v(null), y(null);
    }, [ readerOverlayActive ]);
    if (s.useEffect(() => {
        if (m) return document.documentElement.style.overflow = "hidden", document.body.style.overflow = "hidden", 
        () => {
            document.documentElement.style.overflow = "", document.body.style.overflow = "";
        };
    }, [ m ]), s.useEffect(() => {
        if (Q) return document.documentElement.style.overflow = "hidden", document.body.style.overflow = "hidden", 
        () => {
            document.documentElement.style.overflow = "", document.body.style.overflow = "";
        };
    }, [ Q ]), s.useEffect(() => {
        if (se) return document.documentElement.style.overflow = "hidden", document.body.style.overflow = "hidden", 
        () => {
            document.documentElement.style.overflow = "", document.body.style.overflow = "";
        };
    }, [ se ]), se) {
        const e = r.jsx("div", {
            className: "fixed inset-0",
            style: {
                backgroundColor: "var(--bg-primary)",
                zIndex: 9999,
                position: "fixed",
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                width: "100%",
                height: "100%"
            },
            children: r.jsx(ClinicalWorkflowScreen, {
                onBack: () => {
                    re(!1), y(null);
                }
            })
        });
        return N.createPortal(e, document.body);
    }
    const overlayConfig = f && T(f) ? R(f) : null;
    const overlayStyle = {
        backgroundColor: "var(--bg-primary)",
        zIndex: 9999,
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: "100%",
        height: "100%"
    };
    const overlayLayers = [];
    if (overlayConfig) {
        const readerConfig = {
            id: overlayConfig.id,
            name: overlayConfig.name,
            path: overlayConfig.path,
            type: overlayConfig.type,
            platform: overlayConfig.platform || PLATFORM.DRUG_REFERENCE,
            author: overlayConfig.author,
            description: overlayConfig.description,
            publishedDate: overlayConfig.publishedDate,
            schema: {
                tables: overlayConfig.tables,
                columns: overlayConfig.columns
            }
        };
        // Topic drilldown is a reader capability (TOC_DRILLDOWN), never a
        // publisher identity.
        const drilldown = resolveReaderCapabilities(overlayConfig).has(READER_CAPABILITY.TOC_DRILLDOWN);
        // Stacked, not exclusive: a screen opened from another keeps the one
        // below it mounted, so Back preserves its list state and DB handle.
        p && overlayLayers.push(r.jsx("div", {
            className: "fixed inset-0",
            style: overlayStyle,
            children: r.jsx(drilldown ? DrugTopicSearchScreen : DrugTopicListScreen, {
                config: overlayConfig,
                onBack: () => {
                    g(!1), y(null);
                },
                onTopicSelect: fe
            })
        }, "topics"));
        Q && overlayLayers.push(r.jsx("div", {
            className: "fixed inset-0",
            style: overlayStyle,
            children: r.jsx(DrugSearchScreen, {
                config: readerConfig,
                onBack: () => {
                    K(!1), y(null);
                },
                onDrugSelect: (e, t) => {
                    te(e);
                }
            })
        }, "search"));
        null !== ee && overlayLayers.push(r.jsx("div", {
            className: "fixed inset-0",
            style: overlayStyle,
            children: r.jsx(DrugDocumentReader, {
                config: readerConfig,
                documentId: ee,
                onBack: () => {
                    te(null);
                }
            })
        }, "detail"));
        m && overlayLayers.push(r.jsx("div", {
            className: "fixed inset-0",
            style: { ...overlayStyle, overflowY: "auto", overflowX: "hidden", maxWidth: "100vw", WebkitOverflowScrolling: "touch" },
            children: r.jsx(F, {
                config: overlayConfig,
                initialDocId: b || void 0,
                libraryName: f?.title || f?.name || "",
                onBack: () => {
                    h(!1), drilldown ? g(!0) : (y(null), v(null));
                }
            })
        }, "reader"));
    }
    if (overlayLayers.length) return N.createPortal(r.jsx(r.Fragment, { children: overlayLayers }), document.body);
    if (m) return null;
    return r.jsxs("div", {
        className: "h-full flex flex-col overflow-hidden mm-tab-root",
        style: {
            background: "var(--bg-primary)",
            WebkitOverflowScrolling: "touch",
            overscrollBehavior: "contain"
        },
        children: [ r.jsx(TabPageHeader, {
            onBack: e,
            icon: r.jsx(LibraryBookIcon, {}),
            title: "Libraries",
            subtitle: "Articles & Medical Libraries",
            actions: r.jsx("div", {
                className: "mm-tab-header-search",
                children: r.jsx(TabSearchBar, {
                    placeholder: "Search libraries...",
                    value: t,
                    onChange: e => n(e.target.value)
                })
            })
        }), r.jsx("div", {
            className: "flex-1 overflow-y-auto",
            style: {
                WebkitOverflowScrolling: "touch",
                overscrollBehavior: "contain"
            },
            children: r.jsx("div", {
                className: "max-w-6xl mx-auto py-8 pb-24",
                children: S ? r.jsx("div", {
                    className: "px-4 sm:px-6 lg:px-8",
                    children: null
                }) : r.jsxs("div", {
                    className: "px-4 sm:px-6 lg:px-8",
                    children: [ r.jsx("div", {
                        className: "mb-6",
                        children: r.jsx(TabCountLine, {
                            count: pe.length,
                            singular: "library",
                            plural: "libraries"
                        })
                    }), 0 === pe.length ? r.jsx(TabEmptyState, {
                        icon: r.jsx(o, {}),
                        title: t ? "No Libraries Found" : "No libraries imported yet",
                        message: t ? `No results for "${t}". Try a different search.` : "No libraries imported yet."
                    }) : r.jsx("div", {
                        className: "mm-tab-grid mm-tab-grid-library",
                        children: pe.map(e => r.jsx(We, {
                            item: e,
                            onOpen: openReaderFor
                        }, e.id))
                    }) ]
                })
            })
        }) ]
    });
});

export { ArticleMode as default };
// Merriweather is only needed by the article reader; keep it off the boot path
// by injecting its @font-face stylesheet on first use instead of shipping it
// in the globally loaded fonts.css.
if (typeof document !== "undefined" && !document.querySelector('link[data-mm-serif-font]')) {
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = "./assets/fonts-serif.css";
  l.setAttribute("data-mm-serif-font", "1");
  document.head.appendChild(l);
}
