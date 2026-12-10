const __vite__mapDeps = (i, m = __vite__mapDeps, d = m.f || (m.f = [ "./index.js", "./vendor.js", "./index.css" ])) => i.map(i => d[i]);

// ----------------------------------------------------------------
// DatabaseReaderAdapter.js — Database reader & notebook UI
// ----------------------------------------------------------------
// Renders the database reader interface for qbank and article modes.
// Handles question display, note-taking (NotebookSidebar), bookmarks,
// highlights, and database metadata.
//
// Major sections:
//   Imports & vendor aliases
//   DatabaseReaderAdapter component — main reader
//   NotebookSidebar — note-taking panel
//   ArticleReader — article display
//   ContextHeader — navigation breadcrumbs
//   ReaderService — database access layer
//   Bookmark/note/highlight utilities
//
// Imports: vendor.js, shared-components.js, index.js
// Used by: qbank.js, ArticleMode.js, ui-components.js
// ----------------------------------------------------------------

var e = Object.defineProperty, t = (t, r, n) => ((t, r, n) => r in t ? e(t, r, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: n
}) : t[r] = n)(t, "symbol" != typeof r ? r + "" : r, n);

import { r, b as n, A as o, b2 as a, az as s, B as i, y as l, _ as c, an as d, L as m, aB as u, ck as h, cl as p, cm as g, cn as x, co as f, bB as b, cp as y, cq as v, a$ as w, X as k, cr as j, ci as C, aZ as N, cs as S, ba as I, bV as A, bR as T, bS as E, ct as L, cu as M, cv as $, cw as D, cx as z, cy as O, cz as R, bC as H, cA as B, cB as F, a9 as _, aQ as q, a0 as W, cC as P, aN as U, bE as G, cD as V, b5 as Y, cE as K, aP as Q, cF as X, cG as J, aa as Z, aX as ee, cH as te, a_ as re, cI as ne, cJ as oe, cK as ae, cL as se, cM as ie, aC as le, cN as ce, C as de, ap as me, t as ue, b4 as ChevronsUpDown, aO as GraduationCap } from "./vendor.js";

import { I as he, C as pe, a as ge, B as xe, b as fe, c as be } from "./shared-components.js";

import { Button as ve } from "./button.js";

import { offlineSession as we, useHaptics as ke, unifiedResourceManager as Ce, resourceEventEmitter as Ne, logger as Se, ARTICLE_DATABASES as Ae, toastApi as Ee, BOOKMARK_MESSAGES as Le, unifiedDatabaseService as Me, cn as $e, safeLocalStorage as De, LS_KEYS as ze, Dialog as Oe, DialogContent as Re, DialogHeader as He, DialogTitle as Be, DialogFooter as Fe, Sheet as _e, SheetContent as qe, SheetTitle as We, SheetDescription as Pe, useDeviceViewport as Ue, resolveErrorKind as Ge, useTheme as Ve, LoadingScreen as Ye } from "./index.js";

import { geminiClient as Qe } from "./geminiService.js";
import { userDataRepository as Ud } from "./user-data-repository.js";
import { base64ToBytes } from "./helpers.js";
import { resolveReaderProfile, applyReaderMarkup, clearReaderMarkup, defaultToggleState } from "./reader-profile.js";
import { resolveReaderCapabilities, READER_CAPABILITY, dataOriginalDir } from "./reader-capabilities.js";
import { prepareArticleHtml, collectExternalGraphics, isExternalGraphicMediaIdx, scrollToGraphicReference, externalRedirectTarget, isTableReferenceLink, resolveTableReference, GraphicThumb } from "./article-format-support.js";

import { findNotesCategory as Xe, readNotebookCategories as Je, getSelectedDeckId as Ze, setSelectedDeckId as et, findCategoryById as tt, addNotebookCategory as rt, updateCategoryById as nt, addDeckCategory as ot, updateNotebookCategory as at, removeNotebookCategory as st, patchNotebookCategory as it, removeCategoryById as lt, readDeckCategories as ct, FlashcardViewer as dt } from "./FlashcardViewer.js";

import { DropdownMenu as mt, DropdownMenuTrigger as ut, DropdownMenuContent as ht, DropdownMenuItem as pt } from "./dropdown-menu.js";

import { sanitizeHtml as gt, stripHtmlTags as xt, SafeHtml as ft, ImageViewer as bt, rewriteBareImgSrc as _rbi } from "./ImageViewer.js";

import { imageLoader as yt, interceptImagesInElement as vt } from "./imageInterceptor.js";

import { imageCacheService as Ic } from "./ImageCacheService.js";

import { Switch as wt } from "./switch.js";

import { MINGMING_PAGE_THEMES, getPageThemeCssVars, buildPageThemeOptions, normalizePageTheme, readPageTheme, writePageTheme } from "./page-themes.js";

import { onOpenSettings as onOpenSettings } from "./app-shortcuts.js";
import { expandRangeToWord, readHighlightFullWords, readHighlightToolbarLayout, HIGHLIGHT_TOOLBAR_LAYOUT, readHighlightRecentColors, recordHighlightColor } from "./highlight-word.js";

function useDebouncedValue(e, t = 300) {
    const [n, o] = r.useState(e);
    return r.useEffect(() => {
        const r = setTimeout(() => {
            o(e);
        }, t);
        return () => {
            clearTimeout(r);
        };
    }, [ e, t ]), n;
}

// ROADMAP §P2c item 10: pasted/inserted images used to cross as data URLs —
// ~1.37x the file size base64 inside the persisted note/flashcard HTML, up
// against the 5 MiB WebKit localStorage quota. On Tauri the file goes to
// Rust: decoded, downscaled (long edge ≤ 1600), written under
// local-databases/attachments/, and referenced by a mingming-local URL. The
// FileReader data-URL path below stays for the web/PWA build, where there
// is no Rust.
async function resolveImageInsertSrc(file) {
    if (!file) return null;
    const apt = typeof window !== "undefined" ? window.__TAURI__ : null;
    const invoke = apt && (apt.core?.invoke || apt.invoke);
    if (invoke) {
        try {
            const bytes = new Uint8Array(await file.arrayBuffer());
            let bin = "";
            for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
            const ext = ((file.name || "").split(".").pop() || "jpg").replace(/[^A-Za-z0-9]/g, "").slice(0, 5) || "jpg";
            const saved = await invoke("save_pasted_image", { data: btoa(bin), ext });
            if (saved && saved.url) return saved.url;
            Se.warn("save_pasted_image returned no url; falling back to the data URL", { ext }, "DatabaseReaderAdapter");
        } catch (error) {
            Se.warn("save_pasted_image failed; falling back to the data URL", error, "DatabaseReaderAdapter");
        }
    }
    return new Promise((resolve) => {
        const reader = new FileReader;
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
    });
}

const RESOURCE_CATALOG_CACHE_KEY = "MM_resource_catalog_cache";

// ----------------------------------------------------------------
// ArticleReader — article display & category filtering
// ----------------------------------------------------------------
const ArticleReader = ({categoryFilter: categoryFilter = "all", showPlatformTabs: showPlatformTabs = !0, showImages: showImages = !0, customFilter: customFilter}) => {
    const {user: user} = we(), haptics = ke(), [resources, setResources] = r.useState([]), [loading, setLoading] = r.useState(!0), [error, setError] = r.useState(null), [showingStaleCatalog, setShowStaleCatalog] = r.useState(!1), [activePlatform, setActivePlatform] = r.useState("All"), [searchInput, setSearchInput] = r.useState(""), debouncedSearch = useDebouncedValue(searchInput, 300), platformScrollRef = r.useRef(null);
    // Filter options are derived from the resources actually installed: the
    // publisher/platform string is resource metadata, never a hardcoded list.
    const platformOptions = r.useMemo(() => {
        const labels = new Map;
        for (const t of resources) {
            const key = String(t.platform || "").toLowerCase();
            if (!key || "other" === key || labels.has(key)) continue;
            labels.set(key, key.split(/[-_]/).filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" "));
        }
        return [ "All", ...[ ...labels.entries() ].sort((a, b) => a[1].localeCompare(b[1])).map(([, label]) => label) ];
    }, [ resources ]), filteredResources = r.useMemo(() => resources.filter(t => {
        if (categoryFilter && "all" !== categoryFilter) if (t.category !== categoryFilter) return !1;
        if (debouncedSearch) {
            const e = debouncedSearch.toLowerCase(), r = (t.display_name || t.name).toLowerCase().includes(e), n = t.category?.toLowerCase().includes(e), o = t.tags?.some(t => t.toLowerCase().includes(e));
            if (!r && !n && !o) return !1;
        }
        if ("All" !== activePlatform) {
            const e = activePlatform.toLowerCase();
            if ([ "pathology", "physiology", "pharmacology" ].includes(e)) {
                const r = t.category?.toLowerCase() === e, n = t.tags?.some(t => t.toLowerCase() === e), o = (t.display_name || t.name).toLowerCase().includes(e);
                if (!r && !n && !o) return !1;
            } else {
                const platform = String(t.platform || "").toLowerCase(), r = t.tags || [], n = (t.display_name || t.name || "").toLowerCase();
                if (!platform.includes(e) && !n.includes(e) && !r.some(t => String(t).toLowerCase().includes(e))) return !1;
            }
        }
        if (customFilter && "All" !== customFilter) if ("Libraries" === customFilter) {
            if ("library" !== t.category && !t.tags?.includes("library") && !t.display_name?.toLowerCase().includes("library")) return !1;
        } else if ("Books" === customFilter) {
            if ("book" !== t.category && !t.tags?.includes("book") && !t.display_name?.toLowerCase().includes("book")) return !1;
        } else if ("Notes" === customFilter && !("note" === t.category || "article" === t.category || "notes" === t.category || t.tags?.includes("note") || t.tags?.includes("notes") || t.tags?.includes("article"))) return !1;
        return !0;
    }).sort((e, t) => {
        if ("All" === activePlatform) {
            const stepRank = r => {
                const t = (r.display_name || r.name).toLowerCase();
                return t.includes("step 1") || t.includes("step1") ? 0 : t.includes("step 2") || t.includes("step2") ? 1 : t.includes("step 3") || t.includes("step3") ? 2 : 3;
            }, isUsmle = r => {
                const t = (r.display_name || r.name).toLowerCase();
                return t.includes("step 1") || t.includes("step 2") || t.includes("step 3") || t.includes("usmle") || (r.tags || []).some(e => String(e).toLowerCase().includes("usmle"));
            }, s = isUsmle(e), i = isUsmle(t);
            if (s !== i) return s ? -1 : 1;
            const byPlatform = String(e.platform || "").toLowerCase().localeCompare(String(t.platform || "").toLowerCase());
            if (0 !== byPlatform) return byPlatform;
            return s && i ? stepRank(e) - stepRank(t) : 0;
        }
        return 0;
    }), [ resources, debouncedSearch, activePlatform, categoryFilter, customFilter ]);
    r.useEffect(() => {
        user?.id && loadResources();
    }, [ user?.id ]), r.useEffect(() => {
        const e = Ne.on("catalogRefreshed", () => {
            loadResources(!0);
        });
        return () => e();
    }, [ user?.id ]);
    const loadResources = async (e = !1) => {
        if (!user?.id) return setError("Please log in to view resources"), void setLoading(!1);
        try {
            e || setLoading(!0), setError(null), setShowStaleCatalog(!1);
            const t = await Ce.getResourcesPreferCache() || [];
            setResources(t);
            try {
                localStorage.setItem(RESOURCE_CATALOG_CACHE_KEY, JSON.stringify(t));
            } catch {}
        } catch (t) {
            Se.error("Failed to fetch resources", t, "ResourceBrowser");
            try {
                const e = localStorage.getItem(RESOURCE_CATALOG_CACHE_KEY);
                if (e) {
                    const t = JSON.parse(e);
                    if (t.length > 0) return setResources(t), setShowStaleCatalog(!0), void setError(null);
                }
            } catch {}
            Se.error("Resource catalog fetch failed", t, "ResourceBrowser"), setError("Failed to load resources. Please check your connection and try again.");
        } finally {
            setLoading(!1);
        }
    }, formatBytes = e => {
        const t = e / 1073741824, r = e / 1048576, n = e / 1024;
        return t >= 1 ? t.toFixed(2) + " GB" : r >= 1 ? r.toFixed(2) + " MB" : n.toFixed(2) + " KB";
    };
    return loading ? null : error ? n.jsx("div", {
        className: "flex items-center justify-center min-h-[400px]",
        children: n.jsxs("div", {
            className: "text-center",
            children: [ n.jsx(o, {
                className: "w-12 h-12 text-amber-500 mx-auto mb-4"
            }), n.jsx("h3", {
                className: "text-lg font-semibold text-[var(--text-primary)] mb-2",
                children: navigator.onLine ? "Failed to Load Resources" : "You Are Offline"
            }), n.jsx("p", {
                className: "text-[var(--text-secondary)] mb-4",
                children: navigator.onLine ? error : "Resource catalog requires an internet connection. Your imported resources are still available from the home screen."
            }), n.jsx("button", {
                onClick: () => loadResources(),
                className: "px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700",
                children: "Retry"
            }) ]
        })
    }) : n.jsxs("div", {
        className: "px-4 sm:px-6 lg:px-8 py-6 pb-24",
        children: [ showingStaleCatalog && n.jsxs("div", {
            className: "mb-4 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-700 dark:text-amber-400",
            children: [ n.jsx(o, {
                className: "w-4 h-4 flex-shrink-0"
            }), n.jsx("span", {
                children: "You're offline. Showing last available resource catalog."
            }), n.jsx("button", {
                onClick: () => loadResources(),
                className: "ml-auto text-xs font-medium underline hover:no-underline",
                children: "Retry"
            }) ]
        }), n.jsx("div", {
            className: "mb-6 relative group",
            children: n.jsx("div", {
                ref: platformScrollRef,
                className: "overflow-x-scroll overflow-y-hidden scrollbar-hide",
                style: {
                    WebkitOverflowScrolling: "touch",
                    scrollBehavior: "smooth",
                    touchAction: "pan-x"
                },
                children: showPlatformTabs && n.jsx("div", {
                    className: "flex space-x-2 pb-2",
                    style: {
                        display: "inline-flex",
                        minWidth: "max-content"
                    },
                    children: platformOptions.map(e => {
                        return n.jsxs("button", {
                            onClick: () => {
                                haptics.click(), setActivePlatform(e);
                            },
                            className: "rounded-full text-xs md:text-sm font-medium transition-all duration-200 whitespace-nowrap flex-shrink-0 flex items-center " + (activePlatform === e ? "bg-[var(--accent-primary)] text-white shadow-soft" : "bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] border border-[var(--border-color)]/50"),
                            style: {
                                padding: "2px 8px",
                                gap: "5px",
                                minHeight: "26px",
                                lineHeight: "1.1"
                            },
                            children: [ e ]
                        }, e);
                    })
                })
            })
        }), n.jsx("style", {
            children: "\n        .scrollbar-hide::-webkit-scrollbar {\n          display: none;\n        }\n        .scrollbar-hide {\n          -ms-overflow-style: none;\n          scrollbar-width: none;\n          -webkit-overflow-scrolling: touch;\n        }\n      "
        }), n.jsx("div", {
            className: "mb-8",
            children: n.jsxs("div", {
                className: "relative",
                children: [ n.jsx(a, {
                    className: "absolute left-3 top-1/2 transform -translate-y-1/2 text-[var(--text-secondary)] w-5 h-5"
                }), n.jsx(he, {
                    type: "text",
                    placeholder: "Search resources...",
                    value: searchInput,
                    onChange: e => setSearchInput(e.target.value),
                    className: "pl-10 h-12 bg-[var(--bg-secondary)] border-[var(--border-color)]/50 rounded-xl"
                }) ]
            })
        }), n.jsx("div", {
            className: "mb-6",
            children: n.jsxs("p", {
                className: "text-[var(--text-secondary)]",
                children: [ "Showing", " ", n.jsx("span", {
                    className: "font-semibold text-[var(--text-primary)]",
                    children: filteredResources.length
                }), " ", "resource", 1 !== filteredResources.length ? "s" : "" ]
            })
        }), n.jsx("div", {
            className: "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 items-start",
            children: filteredResources.map(e => {
                return n.jsxs(pe, {
                    style: {
                        backgroundColor: "var(--bg-secondary)",
                        borderColor: "var(--border-color)",
                        color: "var(--text-primary)"
                    },
                    className: "transition-all duration-200 ease-out hover:shadow-soft-lg hover:-translate-y-1 hover:border-[var(--accent-primary)]/50",
                    children: [ n.jsxs(ge, {
                        className: "pb-4",
                        children: [ n.jsxs("div", {
                            className: "flex items-start justify-between mb-2",
                            children: [ n.jsxs("div", {
                                className: "flex items-center gap-2",
                                children: [ n.jsx(xe, {
                                    variant: "secondary",
                                    style: {
                                        backgroundColor: "var(--accent-primary)",
                                        color: "white",
                                        opacity: .9
                                    },
                                    className: "transition-colors duration-200",
                                    children: e.tags && e.tags.length > 0 ? e.tags[0].toUpperCase() : "USMLE"
                                }) ]
                            }), r && !t && n.jsx(xe, {
                                variant: "outline",
                                className: "bg-green-500/10 text-green-600 border-green-500/20",
                                children: "Available"
                            }) ]
                        }), n.jsx(fe, {
                            style: {
                                color: "var(--text-primary)"
                            },
                            className: "text-xl font-bold leading-tight",
                            children: e.display_name || e.name
                        }), n.jsx("p", {
                            className: "text-sm text-[var(--text-secondary)] mt-1",
                            children: e.version || "v2025"
                        }) ]
                    }), n.jsx(be, {
                        children: n.jsxs("div", {
                            className: "flex items-center justify-between pt-4",
                            style: {
                                borderTop: "1px solid color-mix(in srgb, var(--border-color) 50%, transparent)"
                            },
                            children: [ n.jsxs("div", {
                                className: "flex items-center space-x-2",
                                children: [ n.jsx(s, {
                                    className: "w-5 h-5",
                                    style: {
                                        color: "var(--accent-primary)"
                                    }
                                }), n.jsx("span", {
                                    className: "text-sm font-semibold",
                                    style: {
                                        color: "var(--text-primary)"
                                    },
                                    children: formatBytes(e.size_bytes)
                                }) ]
                            }) ]
                        })
                    }) ]
                }, e.id);
            })
        }), 0 === filteredResources.length && !loading && n.jsxs("div", {
            className: "text-center py-16",
            children: [ n.jsx(o, {
                className: "w-12 h-12 text-gray-500 mx-auto mb-4"
            }), n.jsx("p", {
                className: "text-[var(--text-secondary)] text-lg",
                children: "No resources found"
            }) ]
        }) ]
    });
};

let catalogCacheData = null;

function invalidateCatalogCache() {
    catalogCacheData = null;
}

function getCachedCatalogItems() {
    return catalogCacheData && Date.now() - catalogCacheData.timestamp < 6e4 ? catalogCacheData.items : null;
}

/**
 * v0.15: the card attribution line is manifest-driven. `publisher` is the one
 * attribution field (it replaced the old `author`/`company` pair); the legacy
 * hardcoded string stays only as the last resort for resources packaged before
 * manifests existed.
 */
function manifestAttribution(manifest, fallback) {
    return (manifest && "object" == typeof manifest && manifest.publisher) || fallback || "";
}

// v0.15: a resource folder may ship its own artwork (manifest `icon`). Tauri
// serves it through the mingming-local scheme; WebView2 and Android cannot
// fetch a custom scheme, so those runtimes take the
// http://mingming-local.localhost/ mapping (same rule as qbank.js buildIconUrl).
// A folder without an icon returns undefined: the card renders its lucide
// fallback rather than a broken <img>.
function manifestIconUrl(resourceId, iconPath) {
    if (!resourceId || !iconPath) return void 0;
    const rel = `${resourceId}/${iconPath}`;
    if (!window.__TAURI__) return `/local-databases/${rel}`;
    const needsHttpMapping = /Windows|Android/i.test(navigator.userAgent)
        || (window.__APP_VERSION__ || "").match(/-win|-android/);
    return needsHttpMapping ? `http://mingming-local.localhost/${rel}` : `mingming-local://${rel}`;
}

async function buildCatalogItems() {
    if (catalogCacheData && Date.now() - catalogCacheData.timestamp < 6e4) return catalogCacheData.items;
    try {
        const r = [];
        // v0.15: catalog resources carry the on-disk manifest. Fetch them before
        // the static entries so a shipped library with a manifest renders its
        // attribution from the manifest instead of the hardcoded copy in
        // ARTICLE_DATABASES.
        const [t, n] = await Promise.all([ Ce.getResourcesByTypePreferCache("library"), Ce.getResourcesByTypePreferCache("libraries") ]).catch(() => [[], []]), a = [...t, ...n];
        // A legacy descriptor is only listed when its folder is actually
        // present. The app ships no content, so it advertises no catalog.
        const presentById = new Map;
        for (const s of a) {
            if (!s || !s.id) continue;
            presentById.set(String(s.id), s);
            const rid = s.manifest && s.manifest.resourceId;
            if (rid) presentById.set(String(rid), s);
        }
        for (const e of Ae) {
            if (!(e && e.platform)) {
                Se.warn("Skipping database with missing config or platform", { config: e });
                continue;
            }
            const res = presentById.get(e.id);
            if (!res) continue;
            // Display copy: manifest first, then the discovered resource, then
            // the neutral legacy descriptor.
            const mf = res.manifest && "object" == typeof res.manifest ? res.manifest : null;
            r.push({
                id: e.id,
                type: e.type,
                title: mf && mf.displayName || res.name || e.name,
                author: manifestAttribution(mf, res.author || e.author),
                category: "book" === e.type ? "Medical Textbook" : "Medical Library",
                publicationDate: mf && mf.version || res.version || e.publishedDate || "local",
                description: mf && mf.description || res.description || e.description || "",
                popularity: 100,
                tags: [ e.type, "SQLite", "Available" ].concat(mf && Array.isArray(mf.tags) && mf.tags.length ? mf.tags : []),
                icon: manifestIconUrl(e.id, mf && mf.icon),
                manifestVersion: mf && mf.version || null,
                manifestTags: mf && Array.isArray(mf.tags) ? mf.tags : [],
                chapters: 0,
                itemCount: 0,
                _isDatabaseItem: !0,
                _databaseConfig: e
            });
        }
        try {
            for (const s of a) {
                if (r.some(e => e.id === s.id)) continue;
                if (!0 !== s.isDownloaded && "downloaded" !== s.downloadStatus && "installed" !== s.downloadStatus) continue;
                // Manifest keys drive classification/routing (no name/id hardcoding).
                const _mtype = (s.manifest && s.manifest.adapter) || s.type || s.category;
                const _madapter = s.manifest && s.manifest.adapter;
                const o = "lexi-drugs" === _madapter || "lexi-drugs" === s.platform;
                const a = "visualdx" === _madapter || "visualdx" === s.platform;
                const t = !a && !o && ("library" === s.type || "libraries" === s.category || "library" === (s.manifest && s.manifest.type) || ["article","uptodate","access-medicine"].includes(String(_madapter || "")));
                const n = !1;
                if (!(t || o || a)) continue;
                // Platform is resource metadata, not behaviour: whatever the
                // manifest declares (or the folder supplied) is used verbatim.
                const i = (s.platform || (s.manifest && s.manifest.platform) || "other").toLowerCase();
                if (a) {
                    r.push({
                        id: s.id,
                        type: "library",
                        title: s.name,
                        author: manifestAttribution(s.manifest, "Local resource"),
                        category: "Clinical Diagnostic Tool",
                        publicationDate: s.version || "2024",
                        description: s.description || "Local diagnostic workflow resource.",
                        popularity: 97,
                        tags: [ "Downloaded", "Diagnostic Tool", "Dermatology" ],
                        icon: manifestIconUrl(s.id, s.manifest && s.manifest.icon),
                        manifestVersion: s.manifest && s.manifest.version || null,
                        manifestTags: s.manifest && Array.isArray(s.manifest.tags) ? s.manifest.tags : [],
                        chapters: 0,
                        itemCount: 0,
                        _isDatabaseItem: !0,
                        _isVisualDX: !0,
                        _databaseConfig: {
                            id: s.id,
                            name: s.name,
                            path: `local:${s.id}`,
                            type: "library",
                            platform: "visualdx",
                            author: manifestAttribution(s.manifest, "Local resource"),
                            description: s.description || "Local diagnostic workflow resource.",
                            tables: {
                                docs: "",
                                toc: "",
                                search: ""
                            },
                            columns: {
                                docs: {
                                    id: "",
                                    title: "",
                                    content: ""
                                },
                                toc: {
                                    id: "",
                                    name: "",
                                    docId: "",
                                    parentId: "",
                                    leaf: ""
                                }
                            }
                        }
                    });
                    continue;
                }
                const l = `local:${s.id}`, d = {
                    id: s.id,
                    name: s.name,
                    path: l,
                    type: o || t ? "library" : "book",
                    platform: i,
                    author: manifestAttribution(s.manifest, "Local resource"),
                    description: s.description,
                    publishedDate: s.version || "2024",
                    ...(s.manifest && typeof s.manifest === "object" ? { manifest: s.manifest } : {}),
                    tables: o ? {
                        document: "document",
                        field: "field",
                        chapter: "chapter",
                        viewfield: "viewfield",
                        media: "media"
                    } : {
                        toc: "TOC",
                        docs: "Docs",
                        search: "search",
                        images: "images"
                    },
                    columns: o ? {
                        document: {
                            id: "id",
                            globalid: "globalid",
                            title: "title",
                            chapter_id: "chapter_id"
                        },
                        field: {
                            id: "id",
                            document_id: "document_id",
                            fieldtype_id: "fieldtype_id",
                            content: "content"
                        }
                    } : {
                        toc: {
                            id: "id",
                            name: "name",
                            docId: "docId",
                            parentId: "parentId",
                            leaf: "leaf",
                            ..."uptodate" !== i ? {
                                section: "section"
                            } : {}
                        },
                        docs: {
                            id: "id",
                            title: "title",
                            path: "path",
                            content: "doc"
                        }
                    }
                }, m = {
                    id: s.id,
                    name: s.name,
                    path: l,
                    type: o || t ? "library" : "book",
                    platform: i,
                    author: manifestAttribution(s.manifest, "Local resource"),
                    description: s.description,
                    publishedDate: s.version || "2024",
                    // v0.15: the catalog resource's manifest rides along so the
                    // registry's adapterKeyFor can route manifest-first and the
                    // article UI can render its displayName/tags verbatim.
                    ...(s.manifest && typeof s.manifest === "object" ? { manifest: s.manifest } : {}),
                    schema: o ? {
                        tables: {
                            document: "document",
                            field: "field",
                            chapter: "chapter",
                            viewfield: "viewfield",
                            media: "media"
                        },
                        columns: {
                            document: {
                                id: "id",
                                globalid: "globalid",
                                title: "title",
                                chapter_id: "chapter_id"
                            },
                            field: {
                                id: "id",
                                document_id: "document_id",
                                fieldtype_id: "fieldtype_id",
                                content: "content"
                            }
                        }
                    } : {
                        tables: {
                            toc: "TOC",
                            docs: "Docs",
                            images: "images"
                        },
                        columns: {
                            toc: {
                                id: "id",
                                name: "name",
                                docId: "docId",
                                parentId: "parentId",
                                leaf: "leaf",
                                ..."uptodate" !== i ? {
                                    section: "section"
                                } : {}
                            },
                            docs: {
                                id: "id",
                                title: "title",
                                path: "path",
                                doc: "doc"
                            },
                            images: {
                                imageName: "imageName",
                                desc: "desc"
                            }
                        }
                    }
                };
                try {
                    const {unifiedDatabaseService: e} = await c(async () => {
                        const {unifiedDatabaseService} = await import("./index.js");
                        return { unifiedDatabaseService };
                    }, __vite__mapDeps([ 0, 1, 2 ]), import.meta.url);
                    e.registerDatabase(m), Se.debug("Registered local database", {
                        id: d.id
                    }, "databaseAdapter");
                } catch (e) {
                    Se.error("Failed to register database config", e, "databaseAdapter");
                }
                r.push({
                    id: s.id,
                    type: "library",
                    title: s.display_name || s.name,
                    author: manifestAttribution(s.manifest, "book" === s.type ? "Medical Textbook" : "Medical Library"),
                    category: o ? "Drug Reference" : t ? "Medical Library" : "Medical Textbook",
                    publicationDate: s.version || (s.manifest && s.manifest.version) || "2024",
                    description: (s.manifest && s.manifest.description) || s.description,
                    popularity: o ? 95 : 80,
                    tags: o ? [ "Downloaded", "Drug Reference", "Library" ] : [ "Downloaded", t ? "Library" : "Book" ].concat(s.manifest && Array.isArray(s.manifest.tags) && s.manifest.tags.length ? s.manifest.tags : []),
                    icon: manifestIconUrl(s.id, s.manifest && s.manifest.icon),
                    manifestVersion: s.manifest && s.manifest.version || null,
                    manifestTags: s.manifest && Array.isArray(s.manifest.tags) ? s.manifest.tags : [],
                    chapters: 0,
                    itemCount: 0,
                    _isDatabaseItem: !0,
                    _databaseConfig: d
                });
            }
        } catch (t) {
            Se.warn("Failed to load local resources for Article Mode", {
                error: t
            });
        }
        return catalogCacheData = {
            items: r,
            timestamp: Date.now()
        }, r;
    } catch (r) {
        return Se.error("Failed to load databases", {
            error: r
        }), [];
    }
}

function IsDatabaseItem(e) {
    return !0 === e._isDatabaseItem;
}

function GetItemDatabaseConfig(e) {
    return e._databaseConfig || null;
}

function useBookmarks(databaseId) {
    const key = ze?.ARTICLE_BOOKMARKS || "mm_article_bookmarks";
    const readAll = () => {
        try {
            const v = De.getItem(key);
            const a = v ? JSON.parse(v) : [];
            return Array.isArray(a) ? a : [];
        } catch {
            return [];
        }
    };
    const scoped = r.useCallback(e => e.filter(b => !databaseId || b.databaseId === databaseId), [ databaseId ]);
    const [bookmarks, setBookmarks] = r.useState(() => scoped(readAll()));
    r.useEffect(() => {
        const sync = () => setBookmarks(scoped(readAll()));
        sync();
        window.addEventListener("mm:bookmarks-changed", sync);
        return () => window.removeEventListener("mm:bookmarks-changed", sync);
    }, [ databaseId, scoped ]);
    const isBookmarked = r.useCallback((dbId, articleId) => {
        const did = dbId ?? databaseId;
        if (!did || null == articleId) return !1;
        return readAll().some(b => b.databaseId === did && String(b.articleId) === String(articleId));
    }, [ databaseId ]);
    const toggleBookmark = r.useCallback(async (dbId, articleId, title) => {
        const did = dbId ?? databaseId;
        if (!did || null == articleId) return;
        const all = readAll();
        const idx = all.findIndex(b => b.databaseId === did && String(b.articleId) === String(articleId));
        let next;
        if (idx >= 0) {
            next = all.filter((_, i) => i !== idx);
        } else {
            next = [ ...all, {
                id: `${did}:${String(articleId)}`,
                databaseId: did,
                articleId: String(articleId),
                article_title: title || String(articleId),
                articleTitle: title || String(articleId)
            } ];
        }
        try {
            De.setItem(key, JSON.stringify(next));
        } catch (e) {
            Se.warn("Failed to save bookmark", e, "useBookmarks");
        }
        setBookmarks(scoped(next));
        window.dispatchEvent(new Event("mm:bookmarks-changed"));
    }, [ databaseId, scoped ]);
    const refreshBookmarks = r.useCallback(async () => {
        setBookmarks(scoped(readAll()));
    }, [ databaseId, scoped ]);
    return {
        bookmarks: bookmarks,
        loading: !1,
        isBookmarked: isBookmarked,
        toggleBookmark: toggleBookmark,
        refreshBookmarks: refreshBookmarks
    };
}

// ----------------------------------------------------------------
// ReaderService — database access layer
// ----------------------------------------------------------------
const readerService = new class {
    constructor() {
        t(this, "documentCache", new Map), t(this, "tocCache", new Map), t(this, "metadataCache", new Map),
        t(this, "currentDocId", null);
    }
    isCacheValid(e) {
        return !!e && Date.now() - e.timestamp < 18e5;
    }
    getDocCacheKey(e, t) {
        return `${e}:${t}`;
    }
    invalidateCache(e) {
        if (e) {
            for (const t of this.documentCache.keys()) t.startsWith(`${e}:`) && this.documentCache.delete(t);
            this.tocCache.delete(e), this.metadataCache.delete(e);
        } else this.documentCache.clear(), this.tocCache.clear(), this.metadataCache.clear();
    }
    clearDocumentCache() {
        this.documentCache.clear();
        this.currentDocId = null;
    }
    async initialize() {
        await Me.initialize();
    }
    async loadDatabase(e) {
        return !0;
    }
    async getDatabaseMetadata(e) {
        const t = this.metadataCache.get(e.id);
        if (t && this.isCacheValid(t)) return t.data;
        const r = await Me.getMetadata(e.id), n = {
            id: r.id,
            name: r.name,
            type: r.type,
            author: e.author || "",
            description: e.description || "",
            totalDocs: r.totalRecords,
            totalChapters: r.totalChapters || 0,
            hasImages: r.hasImages,
            isLoaded: r.isLoaded
        };
        return this.metadataCache.set(e.id, {
            data: n,
            timestamp: Date.now()
        }), n;
    }
    async getRootTOC(e) {
        const t = this.tocCache.get(e.id);
        if (t && this.isCacheValid(t)) return t.data;
        const r = await Me.getTOC(e.id);
        return this.tocCache.set(e.id, {
            data: r,
            timestamp: Date.now()
        }), r;
    }
    /**
     * One page of the table-of-contents root. The root of a large library
     * holds tens of thousands of entries, so it is paged with a keyset
     * cursor over the id. Returns { nodes, nextCursor }.
     */
    async getRootTOCPage(e, cursor = null, limit = 200) {
        return await Me.getTOCPage(e.id, cursor, limit);
    }
    async getChildrenTOC(e, t) {
        return await Me.getTOCChildren(e.id, t);
    }
    async getTOCChildren(e, t) {
        return await this.getChildrenTOC(e, t);
    }
    async searchTOC(e, t, r = 0) {
        return await Me.searchTOC(e.id, t, r);
    }
    async getDocument(e, t) {
        if (this.currentDocId && this.currentDocId !== t) {
            const oldKey = this.getDocCacheKey(e.id, this.currentDocId);
            this.documentCache.delete(oldKey);
        }
        this.currentDocId = t;
        const r = this.getDocCacheKey(e.id, t), n = this.documentCache.get(r);
        if (n && this.isCacheValid(n)) return n.data;
        const o = await Me.getDocument(e.id, t);
        if (!o) return null;
        const a = o, s = {
            id: o.id,
            title: o.title,
            content: o.content,
            path: o.path,
            htmlContent: a.htmlContent,
            payload: a.payload
        };
        return this.documentCache.set(r, {
            data: s,
            timestamp: Date.now()
        }), s;
    }
    async searchContent(e, t, r = 20) {
        return (await Me.search(e.id, t, r)).map(e => ({
            text: e.title,
            contentId: e.id,
            snippet: e.snippet
        }));
    }
    closeDatabase(e) {
        Me.closeDatabase(e);
    }
    closeAll() {
        Me.closeAll();
    }
    getLoadedDatabaseIds() {
        return Me.getDatabaseIds();
    }
    async getGraphic(e, t) {
        return this.getDocument(e, t);
    }
    async getExternalGraphic(e, t) {
        return Me.getExternalGraphic(e.id, t);
    }
    async findTocEntryByDocPath(e, t) {
        try {
            return await Me.findTocEntryByDocPath(e.id, t);
        } catch (r) {
            return null;
        }
    }
};

function useAIAvailabilityState() {
    const [e, t] = r.useState(!1), [n, o] = r.useState(null), [a, s] = r.useState(null), [i, l] = r.useState(!1);
    return r.useEffect(() => {
        l(Qe.isAvailable());
        const e = setInterval(() => {
            l(Qe.isAvailable());
        }, 3e3);
        return () => clearInterval(e);
    }, []), {
        isGenerating: e,
        error: n,
        generatedContent: a,
        isAIAvailable: i,
        generate: r.useCallback(async e => {
            if (Qe.isAvailable()) {
                t(!0), o(null), s(null);
                try {
                    const t = await Qe.generateFlashcard(e);
                    s(t);
                } catch (r) {
                    const e = r instanceof Error ? r.message : "Failed to generate flashcard. Please try again.";
                    o(e);
                } finally {
                    t(!1);
                }
            } else o("AI features not configured. Please add your Gemini API key in Settings.");
        }, []),
        reset: r.useCallback(() => {
            s(null), o(null), t(!1);
        }, [])
    };
}

const NotebookRichEditor = r.forwardRef(({value: value, onChange: onChange, placeholder: placeholder, className: className, editorClassName: editorClassName, maxLength: maxLength, autoFocus: autoFocus}, forwardedRef) => {
    const editorRef = r.useRef(null);
    r.useImperativeHandle(forwardedRef, () => editorRef.current);
    const lastHtmlRef = r.useRef(value || ""), skipNextSyncRef = r.useRef(!1), lastValueRef = r.useRef(value || "");
    r.useEffect(() => {
        const t = editorRef.current;
        if (skipNextSyncRef.current) {
            skipNextSyncRef.current = !1;
            lastValueRef.current = value;
            lastHtmlRef.current = t ? t.innerHTML : lastHtmlRef.current;
            return;
        }
        if (t && value !== lastValueRef.current) {
            t.innerHTML = gt(value || "", "BASIC");
            lastHtmlRef.current = t.innerHTML, lastValueRef.current = t.innerHTML;
        }
    }, [ value ]), r.useEffect(() => {
        autoFocus && editorRef.current?.focus();
        try {
            document.execCommand("defaultParagraphSeparator", !1, "p");
        } catch (e) {}
    }, [ autoFocus ]);
    const handleInput = () => {
        const e = editorRef.current;
        if (!e) return;
        const r = e.innerHTML;
        if (maxLength && function(e) {
            const t = document.createElement("div");
            return t.innerHTML = gt(e || "", "BASIC"), (t.textContent || "").length;
        }(r) > maxLength) return e.innerHTML = lastHtmlRef.current, void function(e) {
            const t = document.createRange();
            t.selectNodeContents(e), t.collapse(!1);
            const r = window.getSelection();
            r && (r.removeAllRanges(), r.addRange(t));
        }(e);
        lastHtmlRef.current = r, skipNextSyncRef.current = !0, onChange(r);
    }, isEmpty = !value || "<br>" === value || 0 === value.replace(/<[^>]*>/g, "").trim().length;
    return n.jsxs("div", {
        className: $e("relative", className),
        children: [ isEmpty && n.jsx("div", {
            className: "pointer-events-none absolute left-3 top-2 text-sm text-muted-foreground select-none",
            children: placeholder
        }), n.jsx("div", {
            ref: editorRef,
            contentEditable: !0,
            className: $e("rich-editor min-h-[200px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-0", editorClassName),
            style: {
                WebkitUserSelect: "text",
                userSelect: "text",
                WebkitTouchCallout: "default"
            },
            onInput: handleInput,
            onBlur: handleInput,
            spellCheck: !0,
            "data-placeholder": placeholder
        }) ]
    });
});

NotebookRichEditor.displayName = "RichTextarea";

const WALKTHROUGH_MODE_LABELS = {
    auto: "✨ Auto (Best Fit)",
    diagnosis: "🩺 Diagnosis Recognition",
    why_wrong: "❌ Why Wrong Answers Are Wrong",
    mechanism: "🧬 Pathophysiology Mechanism",
    trigger: "⚡ If X → Think Y",
    lab_interpretation: "🧪 Lab Interpretation",
    treatment: "💊 Treatment Algorithm",
    comparison: "⚖️ Comparison (A vs B)",
    next_step: "🎯 Most Important Next Step",
    cloze_mechanism: "📝 Cloze: Mechanism",
    cloze_lab: "📝 Cloze: Lab Values",
    cloze_treatment: "📝 Cloze: Treatment",
    cloze_buzzword: "📝 Cloze: Buzzword",
    cloze_genetics: "📝 Cloze: Genetics/Pathway",
    cloze_algorithm: "📝 Cloze: Algorithm Step"
}, Ft = {
    auto: "AI picks the best card style for this question",
    diagnosis: "Classic presentation → diagnosis pattern",
    why_wrong: "Why each wrong answer is wrong — prevents repeat mistakes",
    mechanism: "Core pathophysiology mechanism explanation",
    trigger: "Buzzword/finding → instant diagnosis association",
    lab_interpretation: "Lab values → interpretation and diagnosis",
    treatment: "Step-by-step treatment algorithm",
    comparison: "Side-by-side comparison of similar conditions",
    next_step: "Most important next step in management",
    cloze_mechanism: "Fill-in-the-blank mechanism card (1-2 blanks)",
    cloze_lab: "Fill-in-the-blank lab values card",
    cloze_treatment: "Fill-in-the-blank treatment card",
    cloze_buzzword: "Fill-in-the-blank buzzword association",
    cloze_genetics: "Fill-in-the-blank genetics/pathway card",
    cloze_algorithm: "Fill-in-the-blank algorithm step card"
}, _t = ({onClose: e, onCancel: t, cardId: o, prefilledFront: a, prefilledBack: s, onSideChange: i, onClearPrefilled: l, initialActiveSide: c, articleId: N, questionId: S, questionContext: I, draftContent: A, onDraftSave: T, onContentChange: E, aiFlashcard: L}) => {
    const [M, $] = r.useState(c || "front"), [D, z] = r.useState(""), [O, R] = r.useState(""), [H, B] = r.useState([]), [F, _] = r.useState(() => o || A ? "" : (De.getItem(ze.FLASHCARD_LAST_TAG, "") ?? "").trim()), [q, W] = r.useState([]), [P, U] = r.useState([]), [G, V] = r.useState(!1), Y = r.useRef(null), [K, Q] = r.useState([]), [X, J] = r.useState(null);
    r.useEffect(() => {
        const e = Xe(), t = Je();
        Q(t.length ? t : [ e ]);
        const r = Ze() || e.id;
        J(r), et(r);
    }, []), r.useEffect(() => {
        if (o) {
            const e = tt(o);
            e && (z(e.frontHtml), R(e.backHtml), B(e.tags), W(e.frontImages || []), U(e.backImages || []), 
            J(e.deckId || ""), et(e.deckId || ""), V(!0));
        } else V(!1), fe.current = void 0, be.current = void 0, ye.current = !1;
    }, [ o ]);
    const [Z, ee] = r.useState(!1);
    r.useEffect(() => {
        !A || o || Z || (Se.debug("Loading draft content on mount", {
            draftContent: A
        }, "FlashcardCreator"), void 0 !== A.front && z(A.front), void 0 !== A.back && R(A.back), 
        A.tags && B(A.tags), A.deckId && (J(A.deckId), et(A.deckId)), A.activeSide && $(A.activeSide), 
        A.frontImages && W(A.frontImages), A.backImages && U(A.backImages), ee(!0));
    }, [ A, o, Z ]), r.useEffect(() => {
        E && !o && E({
            front: D,
            back: O,
            tags: H,
            deckId: X || "",
            activeSide: M,
            frontImages: q,
            backImages: P
        });
    }, [ D, O, H, X, M, q, P, E, o ]), r.useEffect(() => {
        i?.(M);
    }, [ M ]), r.useEffect(() => {
        if (o) return;
        let e = !1;
        !a || a === fe.current || c && "front" !== c || (Se.debug("New prefilled front content detected", {
            prefilledFront: a,
            prevFront: fe.current,
            initialActiveSide: c
        }, "FlashcardCreator"), z(e => {
            Se.debug("Current front content", {
                prev: e
            }, "FlashcardCreator");
            const t = xt(e || ""), r = xt(a);
            return t.trim().endsWith(r.trim()) ? (Se.debug("Content already exists at end, skipping", {
                currentText: t,
                newText: r
            }, "FlashcardCreator"), e) : (Se.debug("Appending new prefilled content to existing front", {}, "FlashcardCreator"), 
            e && e.trim() ? e + " " + a : a);
        }), fe.current = a, e = !0, l && l()), !s || s === be.current || c && "back" !== c || (Se.debug("New prefilled back content detected", {
            prefilledBack: s,
            initialActiveSide: c
        }, "FlashcardCreator"), R(e => {
            Se.debug("Current back content", {
                prev: e
            }, "FlashcardCreator");
            const t = xt(e || ""), r = xt(s);
            return t.trim().endsWith(r.trim()) ? (Se.debug("Content already exists at end, skipping", {
                currentText: t,
                newText: r
            }, "FlashcardCreator"), e) : (Se.debug("Appending new prefilled content to existing back", {}, "FlashcardCreator"), 
            e && e.trim() ? e + " " + s : s);
        }), be.current = s, e = !0, l && l()), e && c && $(c);
    }, [ a, s, c, o, l ]);
    const [te, re] = r.useState(!1), [ne, oe] = r.useState(""), ae = () => {
        const e = ne.trim();
        if (!e) return;
        const t = {
            id: `deck_${Date.now().toString(36)}`,
            name: e,
            createdAt: Date.now(),
            color: "#22c55e"
        };
        rt(t);
        const r = Je();
        Q(r), J(t.id), et(t.id), re(!1), oe(""), Ee.success("Deck created");
    }, [se, ie] = r.useState(!1), [le, ce] = r.useState(!1), [de, me] = r.useState(!1), [ue, pe] = r.useState(!1), [ge, xe] = r.useState(!1), fe = r.useRef(void 0), be = r.useRef(void 0), ye = r.useRef(!1), we = useAIAvailabilityState(), ke = L ?? we, [je, Ce] = r.useState("auto"), [Ne, Ie] = r.useState(!1);
    r.useEffect(() => {
        ke.generatedContent && (z(ke.generatedContent.front), R(ke.generatedContent.back), 
        $("front"), setTimeout(() => {
            if (!I?.questionText) return;
            const e = document.querySelectorAll('.question-text img, .question-content img, [class*="question"] img, .prose img'), t = document.createElement("div");
            t.innerHTML = I.questionText;
            const r = t.querySelectorAll("img"), n = new Set;
            r.forEach(e => {
                const t = e.getAttribute("src");
                t && n.add(t);
            });
            const o = [];
            e.forEach(e => {
                if (e.complete && 0 !== e.naturalWidth && (n.has(e.src) || n.has(e.getAttribute("src") || "") || e.naturalWidth > 50 && e.naturalHeight > 50)) try {
                    const t = document.createElement("canvas");
                    t.width = e.naturalWidth, t.height = e.naturalHeight;
                    const r = t.getContext("2d");
                    if (!r) return;
                    r.drawImage(e, 0, 0);
                    const n = t.toDataURL("image/png");
                    n && "data:," !== n && o.push(n);
                } catch {}
            });
            const a = [ ...new Set(o) ];
            a.length > 0 && W(a);
        }, 100), Ee.success("AI flashcard generated! Review and save when ready.", {
            duration: 3e3
        }));
    }, [ ke.generatedContent ]), r.useEffect(() => {
        ke.error && Ee.error(ke.error, {
            duration: 5e3
        });
    }, [ ke.error ]);
    const Ae = 2e3, Te = Ae - xt("front" === M ? D : O).trim().length, Le = () => {
        const e = window.getSelection(), t = Y.current;
        if (!e || !t) return;
        const r = e.anchorNode;
        if (r && t.contains(r)) try {
            ie(document.queryCommandState("bold")), ce(document.queryCommandState("italic")), 
            me(document.queryCommandState("underline")), pe(document.queryCommandState("insertUnorderedList")), 
            xe(document.queryCommandState("insertOrderedList"));
        } catch (n) {}
    };
    r.useEffect(() => {
        const e = () => Le();
        return document.addEventListener("selectionchange", e), () => document.removeEventListener("selectionchange", e);
    }, []), r.useEffect(() => {
        Le();
    }, [ M ]);
    const Me = () => {
        const e = Y.current;
        if (!e) return;
        const t = e.innerHTML;
        "front" === M ? z(t) : R(t);
    }, $e = e => {
        const t = Y.current;
        if (!t) return;
        t.focus();
        const r = {
            bold: "bold",
            italic: "italic",
            underline: "underline",
            list: "insertUnorderedList",
            orderedList: "insertOrderedList",
            indent: "indent",
            outdent: "outdent"
        }[e];
        if (r) try {
            document.execCommand(r, !1), Me(), Le();
        } catch (n) {}
    }, _e = e => {
        const t = Y.current;
        if (t) {
            t.focus();
            try {
                document.execCommand("fontSize", !1, e), Me();
            } catch (r) {}
        }
    };
    return n.jsxs(n.Fragment, {
        children: [ n.jsx("style", {
            children: "\n        /* Mobile-specific fixes for flashcard editor toolbar */\n        @media (max-width: 640px) {\n          .flashcard-editor-toolbar {\n            overflow-x: auto !important;\n            -webkit-overflow-scrolling: touch !important;\n            scrollbar-width: thin !important;\n            flex-wrap: nowrap !important;\n          }\n\n          .flashcard-editor-toolbar::-webkit-scrollbar {\n            height: 6px !important;\n          }\n\n          .flashcard-editor-toolbar::-webkit-scrollbar-thumb {\n            background-color: rgba(0, 0, 0, 0.3) !important;\n            border-radius: 3px !important;\n          }\n\n          .flashcard-editor-toolbar::-webkit-scrollbar-track {\n            background-color: rgba(0, 0, 0, 0.1) !important;\n            border-radius: 3px !important;\n          }\n\n          .flashcard-editor-toolbar button {\n            flex-shrink: 0 !important;\n            min-width: 32px !important;\n          }\n\n          .flashcard-editor-toolbar .h-4.w-px {\n            flex-shrink: 0 !important;\n          }\n        }\n      "
        }), n.jsxs("div", {
            className: "h-full flex flex-col bg-background overflow-hidden",
            children: [ n.jsx("div", {
                className: "p-4 border-b border-border flex-shrink-0",
                children: n.jsxs(mt, {
                    children: [ n.jsx(ut, {
                        asChild: !0,
                        children: n.jsxs(ve, {
                            variant: "outline",
                            className: "w-full justify-start gap-2",
                            children: [ n.jsx("div", {
                                className: "h-6 w-6 rounded-full bg-green-500 flex items-center justify-center text-white text-xs font-semibold",
                                children: (K.find(e => e.id === X)?.name || "N").slice(0, 1)
                            }), n.jsx("span", {
                                children: K.find(e => e.id === X)?.name || "Notes"
                            }), n.jsx(d, {
                                className: "h-4 w-4 ml-auto"
                            }) ]
                        })
                    }), n.jsxs(ht, {
                        className: "w-[240px] p-1 max-h-64 overflow-auto rounded-lg shadow-md",
                        children: [ n.jsx(pt, {
                            onClick: () => re(!0),
                            children: n.jsxs("div", {
                                className: "flex items-center gap-2",
                                children: [ n.jsx("span", {
                                    className: "text-lg",
                                    children: "+"
                                }), n.jsx("span", {
                                    children: "New Deck"
                                }) ]
                            })
                        }), K.map(e => n.jsx(pt, {
                            onClick: () => {
                                J(e.id), et(e.id);
                            },
                            children: n.jsxs("div", {
                                className: "flex items-center gap-2",
                                children: [ n.jsx("span", {
                                    className: "h-2 w-2 rounded-full bg-green-500"
                                }), n.jsx("span", {
                                    children: e.name
                                }) ]
                            })
                        }, e.id)) ]
                    }) ]
                })
            }), n.jsx(Oe, {
                open: te,
                onOpenChange: re,
                children: n.jsxs(Re, {
                    children: [ n.jsx(He, {
                        children: n.jsx(Be, {
                            children: "New Deck"
                        })
                    }), n.jsx("div", {
                        className: "space-y-2",
                        children: n.jsx(he, {
                            autoFocus: !0,
                            placeholder: "Deck name",
                            value: ne,
                            onChange: e => oe(e.target.value),
                            onKeyDown: e => {
                                "Enter" === e.key && ae();
                            }
                        })
                    }), n.jsxs(Fe, {
                        children: [ n.jsx(ve, {
                            variant: "ghost",
                            onClick: () => re(!1),
                            children: "Cancel"
                        }), n.jsx(ve, {
                            onClick: ae,
                            disabled: !ne.trim(),
                            children: "Create"
                        }) ]
                    }) ]
                })
            }), n.jsxs("div", {
                className: "flex border-b border-border flex-shrink-0",
                children: [ n.jsx("button", {
                    onClick: () => {
                        $("front"), i?.("front");
                    },
                    className: "flex-1 px-4 py-3 text-sm font-medium transition-colors " + ("front" === M ? "text-foreground bg-secondary/50 border-b-2 border-primary" : "text-muted-foreground hover:text-foreground"),
                    children: "Front"
                }), n.jsx("button", {
                    onClick: () => {
                        $("back"), i?.("back");
                    },
                    className: "flex-1 px-4 py-3 text-sm font-medium transition-colors " + ("back" === M ? "text-foreground bg-secondary/50 border-b-2 border-primary" : "text-muted-foreground hover:text-foreground"),
                    children: "Back"
                }) ]
            }), I && !o && n.jsxs("div", {
                className: "px-4 py-2 border-b border-border flex-shrink-0 space-y-2",
                children: [ n.jsxs("div", {
                    className: "relative",
                    children: [ n.jsxs("button", {
                        onClick: () => Ie(!Ne),
                        className: "w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-medium border border-border bg-secondary/30 hover:bg-secondary/50 transition-colors text-left",
                        children: [ n.jsxs("div", {
                            className: "flex-1 min-w-0",
                            children: [ n.jsx("div", {
                                className: "text-muted-foreground text-[10px] uppercase tracking-wider mb-0.5",
                                children: "Card Style"
                            }), n.jsx("div", {
                                className: "text-foreground truncate",
                                children: WALKTHROUGH_MODE_LABELS[je]
                            }) ]
                        }), n.jsx(d, {
                            size: 14,
                            className: "text-muted-foreground transition-transform flex-shrink-0 " + (Ne ? "rotate-180" : "")
                        }) ]
                    }), Ne && n.jsxs("div", {
                        className: "absolute z-50 top-full left-0 right-0 mt-1 max-h-[280px] overflow-y-auto rounded-lg border border-border bg-popover shadow-lg",
                        children: [ n.jsxs("div", {
                            className: "px-2 py-1.5",
                            children: [ n.jsx("div", {
                                className: "text-[10px] uppercase tracking-wider text-muted-foreground px-2 py-1 font-semibold",
                                children: "Standard Cards"
                            }), [ "auto", "diagnosis", "why_wrong", "mechanism", "trigger", "lab_interpretation", "treatment", "comparison", "next_step" ].map(e => n.jsxs("button", {
                                onClick: () => {
                                    Ce(e), Ie(!1);
                                },
                                className: "w-full text-left px-2 py-1.5 rounded-md text-xs transition-colors " + (je === e ? "bg-primary/15 text-primary font-medium" : "hover:bg-secondary/50 text-foreground"),
                                children: [ n.jsx("div", {
                                    className: "font-medium",
                                    children: WALKTHROUGH_MODE_LABELS[e]
                                }), n.jsx("div", {
                                    className: "text-[10px] text-muted-foreground mt-0.5 leading-tight",
                                    children: Ft[e]
                                }) ]
                            }, e)) ]
                        }), n.jsxs("div", {
                            className: "px-2 py-1.5 border-t border-border",
                            children: [ n.jsx("div", {
                                className: "text-[10px] uppercase tracking-wider text-muted-foreground px-2 py-1 font-semibold",
                                children: "Cloze (Fill-in-the-Blank)"
                            }), [ "cloze_mechanism", "cloze_lab", "cloze_treatment", "cloze_buzzword", "cloze_genetics", "cloze_algorithm" ].map(e => n.jsxs("button", {
                                onClick: () => {
                                    Ce(e), Ie(!1);
                                },
                                className: "w-full text-left px-2 py-1.5 rounded-md text-xs transition-colors " + (je === e ? "bg-primary/15 text-primary font-medium" : "hover:bg-secondary/50 text-foreground"),
                                children: [ n.jsx("div", {
                                    className: "font-medium",
                                    children: WALKTHROUGH_MODE_LABELS[e]
                                }), n.jsx("div", {
                                    className: "text-[10px] text-muted-foreground mt-0.5 leading-tight",
                                    children: Ft[e]
                                }) ]
                            }, e)) ]
                        }) ]
                    }) ]
                }), n.jsx("button", {
                    onClick: async () => {
                        I && (ke.isAIAvailable ? await ke.generate({
                            ...I,
                            cardType: je
                        }) : Ee.info("Set up AI Features first", {
                            description: "Go to Profile → Settings → AI Features to add your free Google API key.",
                            duration: 5e3
                        }));
                    },
                    disabled: ke.isGenerating,
                    className: "ai-generate-btn w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold transition-all duration-200",
                    style: {
                        background: ke.isGenerating ? "linear-gradient(135deg, #3b82f680, #8b5cf680)" : "linear-gradient(135deg, #3b82f6, #8b5cf6)",
                        cursor: ke.isGenerating ? "wait" : "pointer",
                        opacity: ke.isGenerating ? .8 : 1,
                        border: "1px solid rgba(139, 92, 246, 0.3)",
                        boxShadow: "0 2px 8px rgba(59, 130, 246, 0.2)"
                    },
                    onMouseEnter: e => {
                        ke.isGenerating || (e.currentTarget.style.boxShadow = "0 4px 15px rgba(59, 130, 246, 0.35)", 
                        e.currentTarget.style.transform = "translateY(-1px)");
                    },
                    onMouseLeave: e => {
                        e.currentTarget.style.boxShadow = "0 2px 8px rgba(59, 130, 246, 0.2)", e.currentTarget.style.transform = "translateY(0)";
                    },
                    children: ke.isGenerating ? n.jsxs(n.Fragment, {
                        children: [ n.jsx(m, {
                            size: 16,
                            className: "animate-spin"
                        }), n.jsxs("span", {
                            children: [ "Generating", " ", WALKTHROUGH_MODE_LABELS[je].replace(/^[^\s]+\s/, ""), " card..." ]
                        }) ]
                    }) : n.jsxs(n.Fragment, {
                        children: [ n.jsx(u, {
                            size: 16
                        }), n.jsx("span", {
                            children: "AI Generate Flashcard"
                        }) ]
                    })
                }) ]
            }), n.jsx("div", {
                className: "flex-1 overflow-y-auto min-h-0",
                children: n.jsxs("div", {
                    className: "p-4 pb-32 sm:pb-20",
                    children: [ n.jsxs("div", {
                        className: "flashcard-editor-toolbar flex items-center gap-1 p-2 mb-2 border border-border rounded-t-lg bg-editor-toolbar-bg overflow-x-auto",
                        style: {
                            flexWrap: "nowrap"
                        },
                        children: [ n.jsxs(mt, {
                            children: [ n.jsx(ut, {
                                asChild: !0,
                                children: n.jsx(ve, {
                                    variant: "ghost",
                                    size: "icon",
                                    className: "h-8 w-8",
                                    onClick: e => e.stopPropagation(),
                                    children: n.jsx(h, {
                                        className: "h-4 w-4"
                                    })
                                })
                            }), n.jsxs(ht, {
                                align: "start",
                                children: [ n.jsx(pt, {
                                    onClick: () => _e("1"),
                                    children: "Small (10px)"
                                }), n.jsx(pt, {
                                    onClick: () => _e("3"),
                                    children: "Normal (16px)"
                                }), n.jsx(pt, {
                                    onClick: () => _e("5"),
                                    children: "Large (20px)"
                                }), n.jsx(pt, {
                                    onClick: () => _e("7"),
                                    children: "Extra Large (24px)"
                                }) ]
                            }) ]
                        }), n.jsx(ve, {
                            variant: "ghost",
                            size: "icon",
                            className: "h-8 w-8 " + (se ? "bg-primary/20 text-primary" : ""),
                            onMouseDown: e => e.preventDefault(),
                            onClick: () => $e("bold"),
                            children: n.jsx(p, {
                                className: "h-4 w-4"
                            })
                        }), n.jsx(ve, {
                            variant: "ghost",
                            size: "icon",
                            className: "h-8 w-8 " + (le ? "bg-primary/20 text-primary" : ""),
                            onMouseDown: e => e.preventDefault(),
                            onClick: () => $e("italic"),
                            children: n.jsx(g, {
                                className: "h-4 w-4"
                            })
                        }), n.jsx(ve, {
                            variant: "ghost",
                            size: "icon",
                            className: "h-8 w-8 " + (de ? "bg-primary/20 text-primary" : ""),
                            onMouseDown: e => e.preventDefault(),
                            onClick: () => $e("underline"),
                            children: n.jsx(x, {
                                className: "h-4 w-4"
                            })
                        }), n.jsx("div", {
                            className: "h-4 w-px bg-border mx-1"
                        }), n.jsx(ve, {
                            variant: "ghost",
                            size: "icon",
                            className: "h-8 w-8 " + (ue ? "bg-primary/20 text-primary" : ""),
                            onMouseDown: e => e.preventDefault(),
                            onClick: () => $e("list"),
                            children: n.jsx(f, {
                                className: "h-4 w-4"
                            })
                        }), n.jsx(ve, {
                            variant: "ghost",
                            size: "icon",
                            className: "h-8 w-8 " + (ge ? "bg-primary/20 text-primary" : ""),
                            onMouseDown: e => e.preventDefault(),
                            onClick: () => $e("orderedList"),
                            children: n.jsx(b, {
                                className: "h-4 w-4"
                            })
                        }), n.jsx("div", {
                            className: "h-4 w-px bg-border mx-1"
                        }), n.jsx(ve, {
                            variant: "ghost",
                            size: "icon",
                            className: "h-8 w-8",
                            onMouseDown: e => e.preventDefault(),
                            onClick: () => $e("indent"),
                            children: n.jsx(y, {
                                className: "h-4 w-4"
                            })
                        }), n.jsx(ve, {
                            variant: "ghost",
                            size: "icon",
                            className: "h-8 w-8",
                            onMouseDown: e => e.preventDefault(),
                            onClick: () => $e("outdent"),
                            children: n.jsx(v, {
                                className: "h-4 w-4"
                            })
                        }), n.jsx("div", {
                            className: "h-4 w-px bg-border mx-1"
                        }), n.jsx("label", {
                            htmlFor: "image-upload",
                            children: n.jsx(ve, {
                                variant: "ghost",
                                size: "icon",
                                className: "h-8 w-8",
                                type: "button",
                                onMouseDown: e => e.preventDefault(),
                                onClick: () => document.getElementById("image-upload")?.click(),
                                children: n.jsx(w, {
                                    className: "h-4 w-4"
                                })
                            })
                        }), n.jsx("input", {
                            id: "image-upload",
                            type: "file",
                            accept: "image/*",
                            multiple: !0,
                            className: "hidden",
                            onChange: e => {
                                const t = e.target.files;
                                t && Array.from(t).forEach(n => {
                                    resolveImageInsertSrc(n).then(src => {
                                        src && ("front" === M ? W(e => [ ...e, src ]) : U(e => [ ...e, src ]));
                                    });
                                });
                            }
                        }) ]
                    }), n.jsx("div", {
                        onPaste: async e => {
                            const t = async e => {
                                const n = await resolveImageInsertSrc(e);
                                n && ("front" === M ? W(e => [ ...e, n ]) : U(e => [ ...e, n ]), Ee.success("Image pasted successfully"));
                            }, r = e.clipboardData?.items;
                            if (r) for (let o = 0; o < r.length; o++) if (r[o].type.startsWith("image/")) {
                                e.preventDefault();
                                const n = r[o].getAsFile();
                                return void (n && t(n));
                            }
                            const n = e.clipboardData?.files;
                            if (n && n.length > 0) for (let o = 0; o < n.length; o++) if (n[o].type.startsWith("image/")) return e.preventDefault(), 
                            void t(n[o]);
                        },
                        children: n.jsx(NotebookRichEditor, {
                            ref: Y,
                            value: "front" === M ? D : O,
                            onChange: e => {
                                "front" === M ? z(e) : R(e), Le();
                            },
                            placeholder: `Enter ${M} content...`,
                            editorClassName: "border-t-0 rounded-t-none min-h-[200px]",
                            maxLength: Ae,
                            autoFocus: !0
                        })
                    }), ("front" === M ? q : P).length > 0 && n.jsx("div", {
                        className: "flex flex-wrap gap-2 p-2 border-t border-border",
                        children: ("front" === M ? q : P).map((e, t) => n.jsxs("div", {
                            className: "relative",
                            children: [ n.jsx("img", {
                                src: e,
                                alt: `Upload ${t + 1}`,
                                className: "h-20 w-20 object-cover rounded border border-border"
                            }), n.jsx("button", {
                                onClick: () => {
                                    return e = t, void ("front" === M ? W(q.filter((t, r) => r !== e)) : U(P.filter((t, r) => r !== e)));
                                    var e;
                                },
                                className: "absolute -top-2 -right-2 h-5 w-5 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center",
                                children: n.jsx(k, {
                                    className: "h-3 w-3"
                                })
                            }) ]
                        }, t))
                    }), n.jsxs("p", {
                        className: "text-xs text-muted-foreground mt-1",
                        children: [ "Max ", Ae, " ", n.jsx("span", {
                            className: "italic",
                            children: "characters allowed"
                        }), Te < 100 && n.jsxs("span", {
                            className: "ml-2 text-destructive",
                            children: [ "(", Te, " remaining)" ]
                        }) ]
                    }), n.jsx("div", {
                        className: "flex justify-center my-4",
                        children: n.jsx(ve, {
                            variant: "ghost",
                            size: "icon",
                            onClick: () => {
                                const e = D;
                                z(O), R(e), Ee.success("Content swapped");
                            },
                            className: "h-8 w-8",
                            children: n.jsx(j, {
                                className: "h-4 w-4"
                            })
                        })
                    }), n.jsxs("div", {
                        className: "mt-4",
                        children: [ n.jsxs("div", {
                            className: "flex items-center gap-2 mb-2",
                            children: [ n.jsx(C, {
                                className: "h-4 w-4 text-muted-foreground"
                            }), n.jsx(he, {
                                value: F,
                                onChange: e => _(e.target.value),
                                onKeyDown: e => {
                                    if ("Enter" === e.key || "," === e.key) {
                                        e.preventDefault();
                                        const t = F.trim();
                                        t && !H.includes(t) && (B([ ...H, t ]), _(""));
                                    }
                                },
                                placeholder: "Tag name, comma separated",
                                className: "flex-1"
                            }) ]
                        }), H.length > 0 && n.jsx("div", {
                            className: "flex flex-wrap gap-2",
                            children: H.map(e => n.jsxs("span", {
                                className: "inline-flex items-center gap-1 px-2 py-1 text-xs rounded-full bg-tag-bg text-tag-foreground",
                                children: [ e, n.jsx("button", {
                                    onClick: () => {
                                        return t = e, void B(H.filter(e => e !== t));
                                        var t;
                                    },
                                    className: "hover:text-destructive",
                                    children: n.jsx(k, {
                                        className: "h-3 w-3"
                                    })
                                }) ]
                            }, e))
                        }) ]
                    }) ]
                })
            }), n.jsxs("div", {
                className: "flex items-center justify-between p-4 border-t border-border bg-secondary/30 flex-shrink-0",
                children: [ n.jsx(ve, {
                    variant: "ghost",
                    onClick: () => {
                        Se.debug("Cancel clicked - discarding draft", {}, "FlashcardCreator"), z(""), R(""), 
                        B([]), W([]), U([]), $("front"), fe.current = void 0, be.current = void 0, ye.current = !1, 
                        T && T({
                            front: "",
                            back: "",
                            tags: [],
                            deckId: "",
                            activeSide: "front",
                            frontImages: [],
                            backImages: []
                        }), De.removeItem("flashcard_draft"), t ? t() : e();
                    },
                    children: "Cancel"
                }), n.jsx(ve, {
                    variant: "ghost",
                    onClick: () => {
                        const t = xt(D).trim(), r = xt(O).trim(), n = !!t || q.length > 0, a = !!r || P.length > 0;
                        if (!n || !a) return void Ee.error("Add text or an image on both sides");
                        const s = F.trim(), i = s && !H.includes(s) ? [ ...H, s ] : H, l = s || i[i.length - 1] || "";
                        if (l ? De.setItem(ze.FLASHCARD_LAST_TAG, l) : De.removeItem(ze.FLASHCARD_LAST_TAG), 
                        G && o) nt(o, {
                            frontHtml: D,
                            backHtml: O,
                            tags: i,
                            frontImages: q,
                            backImages: P,
                            deckId: X || void 0,
                            articleId: N,
                            questionId: S,
                            sourceType: N ? "article" : S ? "qbank" : "manual"
                        }), Ee.success("Flashcard updated", {
                            duration: 1500
                        }); else {
                            const e = Date.now().toString(36);
                            ot({
                                id: e,
                                frontHtml: D,
                                backHtml: O,
                                tags: i,
                                frontImages: q,
                                backImages: P,
                                createdAt: Date.now(),
                                deckId: X || void 0,
                                articleId: N,
                                questionId: S,
                                sourceType: N ? "article" : S ? "qbank" : "manual"
                            }), Ee.success("Flashcard created", {
                                duration: 1500
                            });
                        }
                        z(""), R(""), B([]), _(""), W([]), U([]), V(!1), fe.current = void 0, be.current = void 0, 
                        ye.current = !1, T && T({
                            front: "",
                            back: "",
                            tags: [],
                            deckId: "",
                            activeSide: "front",
                            frontImages: [],
                            backImages: []
                        }), De.removeItem("flashcard_draft"), e();
                    },
                    children: G ? "Update" : "Save"
                }) ]
            }) ]
        }) ]
    });
}, qt = ({card: e, onClick: t, onDelete: r, onMoveToDeck: o, decks: a}) => n.jsx("div", {
    className: "group relative w-full p-3 border rounded-xl text-left transition-all hover:shadow-md hover:-translate-y-0.5 cursor-pointer",
    style: {
        borderColor: e.isMarked ? "#facc15" : "var(--reader-border-color)",
        backgroundColor: e.isMarked ? "rgba(254, 249, 195, 0.3)" : "var(--reader-bg-secondary)",
        color: "var(--reader-text-primary)"
    },
    role: "button",
    onClick: t,
    children: n.jsxs("div", {
        className: "relative flex items-center justify-center min-h-[3rem]",
        children: [ n.jsx("div", {
            className: "flex flex-wrap gap-1 justify-center transition-opacity duration-200 " + (r || o ? "group-hover:opacity-0" : ""),
            children: e.tags && e.tags.length > 0 ? e.tags.map(e => n.jsx("span", {
                className: "px-2 py-0.5 text-xs rounded-full",
                style: {
                    backgroundColor: "var(--reader-bg-primary)",
                    color: "var(--reader-text-secondary)"
                },
                children: e
            }, e)) : n.jsx("span", {
                className: "text-xs text-muted-foreground italic",
                children: "No tags"
            })
        }), (r || o) && n.jsx("div", {
            className: "absolute opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none group-hover:pointer-events-auto",
            children: n.jsxs("div", {
                className: "flex gap-1",
                children: [ r && n.jsx(ve, {
                    variant: "ghost",
                    size: "icon",
                    className: "h-8 w-8",
                    onClick: e => {
                        e.stopPropagation(), r();
                    },
                    "aria-label": "Delete flashcard",
                    children: n.jsx(N, {
                        className: "h-4 w-4 text-destructive"
                    })
                }), o && a && n.jsxs(mt, {
                    children: [ n.jsx(ut, {
                        asChild: !0,
                        children: n.jsx(ve, {
                            variant: "ghost",
                            size: "icon",
                            className: "h-8 w-8",
                            onClick: e => e.stopPropagation(),
                            children: n.jsx(S, {
                                className: "h-4 w-4"
                            })
                        })
                    }), n.jsx(ht, {
                        align: "end",
                        style: {
                            zIndex: 99999
                        },
                        children: 0 === a.filter(t => t.id !== e.deckId).length ? n.jsx("div", {
                            className: "px-2 py-1.5 text-sm text-muted-foreground",
                            children: "No other decks"
                        }) : a.filter(t => t.id !== e.deckId).map(e => n.jsxs(pt, {
                            onClick: t => {
                                t.stopPropagation(), o(e.id);
                            },
                            children: [ "Move to ", e.name ]
                        }, e.id))
                    }) ]
                }) ]
            })
        }) ]
    })
}), Wt = ({onCreateNew: e, onViewCard: t, onDeckChange: o, articleId: s, questionId: i}) => {
    const [l, c] = r.useState(""), [d, m] = r.useState([]), [u, h] = r.useState([]), [p, g] = r.useState(null), [x, f] = r.useState(!1), [b, y] = r.useState(""), v = () => {
        m(ct());
        const e = Ze();
        e && e !== p && g(e);
    };
    r.useEffect(() => {
        v();
        const e = Xe(), t = Je();
        h(t.length ? t : [ e ]);
        const r = Ze() || e.id;
        g(r), et(r);
    }, []), r.useEffect(() => {
        const e = () => {
            m(ct());
            const e = Je();
            if (h(e), p && e.length > 0 && !e.find(e => e.id === p)) {
                const t = e.find(e => "Notes" === e.name) || e[0];
                t && (g(t.id), et(t.id));
            }
        };
        return window.addEventListener("flashcards-synced", e), () => window.removeEventListener("flashcards-synced", e);
    }, [ p ]);
    const w = d.filter(e => s ? e.articleId === s : !i || e.questionId === i), k = (s || i ? w : w.filter(e => !p || e.deckId === p)).filter(e => {
        const t = l.toLowerCase(), r = xt(e.frontHtml).toLowerCase().includes(t), n = e.tags.some(e => e.toLowerCase().includes(t));
        return r || n;
    }).map(e => ({
        id: e.id,
        frontContent: xt(e.frontHtml).slice(0, 280),
        tags: e.tags,
        isMarked: !!e.isMarked,
        deckId: e.deckId
    })), j = new Set(d.map(e => e.id));
    return n.jsxs("div", {
        className: "h-full flex flex-col",
        style: {
            backgroundColor: "var(--reader-bg-primary)"
        },
        children: [ n.jsxs("div", {
            className: "p-4",
            style: {
                borderBottom: "1px solid var(--reader-border-color)",
                backgroundColor: "var(--reader-bg-primary)"
            },
            children: [ n.jsxs("div", {
                className: "flex gap-2 items-center",
                children: [ n.jsxs("div", {
                    className: "relative flex-1",
                    children: [ n.jsx(a, {
                        className: "absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
                    }), n.jsx(he, {
                        placeholder: "Search...",
                        className: "pl-9 bg-[var(--reader-bg-secondary)] border-[var(--reader-border-color)] focus-visible:ring-1 focus-visible:ring-[var(--reader-accent-primary)]",
                        value: l,
                        onChange: e => c(e.target.value)
                    }) ]
                }), n.jsxs(mt, {
                    children: [ n.jsx(ut, {
                        asChild: !0,
                        children: n.jsx(ve, {
                            variant: "outline",
                            size: "icon",
                            className: "h-10 w-10 flex-shrink-0",
                            style: {
                                border: "1px solid var(--reader-border-color)",
                                backgroundColor: "var(--reader-bg-secondary)"
                            },
                            children: n.jsx("div", {
                                className: "h-6 w-6 rounded-full bg-green-500 flex items-center justify-center text-white text-xs font-semibold",
                                children: (u.find(e => e.id === p)?.name || "N").slice(0, 1)
                            })
                        })
                    }), n.jsxs(ht, {
                        align: "end",
                        side: "bottom",
                        sideOffset: 8,
                        className: "w-[220px] p-1 max-h-64 overflow-auto",
                        style: {
                            zIndex: 99999
                        },
                        children: [ n.jsx(pt, {
                            onClick: () => f(!0),
                            children: n.jsxs("div", {
                                className: "flex items-center gap-2",
                                children: [ n.jsx("span", {
                                    className: "text-lg",
                                    children: "+"
                                }), n.jsx("span", {
                                    children: "New Deck"
                                }) ]
                            })
                        }), u.map(e => n.jsx(pt, {
                            onClick: () => {
                                g(e.id), et(e.id), o?.(e.id);
                            },
                            children: n.jsxs("div", {
                                className: "flex items-center gap-2",
                                children: [ n.jsx("span", {
                                    className: "h-2 w-2 rounded-full bg-green-500"
                                }), n.jsx("span", {
                                    className: "truncate",
                                    children: e.name
                                }) ]
                            })
                        }, e.id)) ]
                    }) ]
                }) ]
            }), n.jsx(Oe, {
                open: x,
                onOpenChange: f,
                children: n.jsxs(Re, {
                    children: [ n.jsx(He, {
                        children: n.jsx(Be, {
                            children: "New Deck"
                        })
                    }), n.jsx(he, {
                        autoFocus: !0,
                        placeholder: "Deck name",
                        value: b,
                        onChange: e => y(e.target.value),
                        onKeyDown: e => {
                            if ("Enter" === e.key && b.trim()) {
                                rt({
                                    id: `deck_${Date.now().toString(36)}`,
                                    name: b.trim(),
                                    createdAt: Date.now(),
                                    color: "#22c55e"
                                }), h(Je());
                                const e = Je()[0].id;
                                g(e), et(e), o?.(e), f(!1), y("");
                            }
                        }
                    }), n.jsxs(Fe, {
                        children: [ n.jsx(ve, {
                            variant: "ghost",
                            onClick: () => f(!1),
                            children: "Cancel"
                        }), n.jsx(ve, {
                            onClick: () => {
                                if (b.trim()) {
                                    rt({
                                        id: `deck_${Date.now().toString(36)}`,
                                        name: b.trim(),
                                        createdAt: Date.now(),
                                        color: "#22c55e"
                                    }), h(Je());
                                    const e = Je()[0].id;
                                    g(e), et(e), o?.(e), f(!1), y("");
                                }
                            },
                            disabled: !b.trim(),
                            children: "Create"
                        }) ]
                    }) ]
                })
            }) ]
        }), n.jsxs("div", {
            className: "flex-1 overflow-y-auto",
            children: [ n.jsxs("div", {
                className: "p-4",
                children: [ n.jsx("h3", {
                    className: "text-sm font-medium text-foreground mb-3",
                    children: i ? "This Question" : "This Article"
                }), n.jsxs("button", {
                    onClick: e,
                    className: "w-full h-32 border-2 border-dashed border-border rounded-xl flex flex-col items-center justify-center gap-2 hover:border-primary hover:bg-primary/5 transition-colors",
                    children: [ n.jsx("div", {
                        className: "h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center",
                        children: n.jsx(I, {
                            className: "h-5 w-5 text-primary"
                        })
                    }), n.jsx("span", {
                        className: "text-sm font-medium text-foreground",
                        children: "New Card"
                    }) ]
                }) ]
            }), n.jsxs("div", {
                className: "p-4 pt-0",
                children: [ n.jsxs("div", {
                    className: "flex items-center justify-between mb-3",
                    children: [ n.jsxs("div", {
                        className: "flex items-center gap-2",
                        children: [ n.jsx("h3", {
                            className: "text-sm font-medium text-foreground",
                            children: u.find(e => e.id === p)?.name || "Notes"
                        }), n.jsx(ve, {
                            variant: "ghost",
                            size: "icon",
                            className: "h-7 w-7",
                            onClick: () => {
                                const e = u.find(e => e.id === p), t = prompt("Rename deck", e?.name || "");
                                t && p && (at(p, {
                                    name: t.trim()
                                }), h(Je()));
                            },
                            children: n.jsx(A, {
                                className: "h-4 w-4"
                            })
                        }), n.jsx(ve, {
                            variant: "ghost",
                            size: "icon",
                            className: "h-7 w-7",
                            onClick: () => {
                                if (p && confirm("Delete this deck? Cards will be moved to Notes.")) {
                                    st(p);
                                    const e = Xe();
                                    h(Je()), g(e.id), et(e.id), v();
                                }
                            },
                            children: n.jsx(N, {
                                className: "h-4 w-4 text-destructive"
                            })
                        }) ]
                    }), n.jsx("button", {
                        className: "text-sm text-primary hover:underline",
                        children: "See All"
                    }) ]
                }), n.jsxs("div", {
                    className: "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3",
                    children: [ 0 === k.length && n.jsx("div", {
                        className: "text-sm text-muted-foreground col-span-full",
                        children: "No results"
                    }), k.map(e => n.jsx(qt, {
                        card: e,
                        onClick: () => t(e.id),
                        onDelete: j.has(e.id) ? () => {
                            lt(e.id), v();
                        } : void 0,
                        onMoveToDeck: j.has(e.id) ? t => {
                            it(e.id, t), v();
                        } : void 0,
                        decks: u
                    }, e.id)) ]
                }) ]
            }) ]
        }) ]
    });
// ----------------------------------------------------------------
// NotebookSidebar — note-taking panel with flashcards
// ----------------------------------------------------------------
}, NotebookSidebar = ({isOpen: e, onClose: t, onMinimize: o, currentDeckId: a, prefilledContent: s, onSideChange: i, onClearPrefilled: l, articleId: c, questionId: d, questionContext: m}) => {
    const [u, h] = r.useState("dashboard"), [p, g] = r.useState(!1), [x, f] = r.useState(null), [b, y] = r.useState(null), [v, w] = r.useState(null), [j, C] = r.useState(!1), [N, S] = r.useState(0), I = useAIAvailabilityState(), [A, M] = r.useState(() => {
        try {
            const e = De.getItem("flashcard_draft");
            if (e) return Se.debug("Loading draft from localStorage", {
                saved: e
            }, "FlashcardModal"), JSON.parse(e);
        } catch (e) {
            Se.error("Error loading draft", e, "FlashcardModal");
        }
        return null;
    }), [$, D] = r.useState(null);
    r.useEffect(() => {
        Se.debug("currentContent updated", {
            currentContent: $
        }, "FlashcardModal");
    }, [ $ ]), r.useEffect(() => {
        if (Se.debug("useEffect triggered", {
            isOpen: e,
            draftContent: A
        }, "FlashcardModal"), e) {
            if (A && (A.front || A.back)) return Se.debug("Draft found, setting view to create", {}, "FlashcardModal"), 
            void h("create");
            if (s?.autoOpenCreator && (s.front || s.back) && !j) return Se.debug("Prefilled content, setting view to create", {}, "FlashcardModal"), 
            h("create"), void C(!0);
        }
        e || C(!1);
    }, [ e, A, s, j ]);
    const z = e => {
        y(e), h("edit");
    }, O = () => {
        Se.debug("handleBack called", {
            draftContent: A
        }, "FlashcardModal"), A && (A.front || A.back) ? Se.debug("Draft exists, keeping view as create", {}, "FlashcardModal") : (Se.debug("No draft, setting view to dashboard", {}, "FlashcardModal"), 
        h("dashboard")), f(null), y(null), C(!0);
    };
    return r.useEffect(() => {
        const e = e => {
            const t = e.detail.cardId;
            t && z(t);
        };
        return window.addEventListener("edit-flashcard", e), () => {
            window.removeEventListener("edit-flashcard", e);
        };
    }, []), r.useEffect(() => {
        if (e) {
            if (window.innerWidth < 640) {
                document.body.classList.add("flashcard-modal-open");
                const e = window.scrollY;
                document.body.style.top = `-${e}px`;
            }
        } else {
            document.body.classList.remove("flashcard-modal-open");
            const e = document.body.style.top;
            document.body.style.top = "", e && window.scrollTo(0, -1 * parseInt(e || "0"));
        }
        return () => {
            document.body.classList.remove("flashcard-modal-open"), document.body.style.top = "";
        };
    }, [ e ]), n.jsxs(_e, {
        open: e,
        onOpenChange: e => !e && t(),
        children: [ n.jsx("style", {
            children: '\n        /* Fix: Ensure Radix portaled menus (dropdown, context) can receive pointer events\n           and appear above the Sheet (z-99999) when opened from within the flashcard modal */\n        [data-radix-popper-content-wrapper] {\n          pointer-events: auto !important;\n          z-index: 999999 !important;\n        }\n\n        /* Flashcard Modal now uses app CSS variables for consistent theming */\n        .flashcard-modal-wrapper {\n          --reader-bg-primary: var(--modal-bg, var(--bg-secondary));\n          --reader-bg-secondary: var(--nav-bg, var(--bg-secondary));\n          --reader-text-primary: var(--text-primary);\n          --reader-text-secondary: var(--text-secondary);\n          --reader-border-color: var(--border-color);\n          --reader-link-color: var(--accent-primary);\n          --reader-hover-bg: var(--bg-tertiary, var(--bg-secondary));\n          --reader-button-hover: var(--bg-tertiary, var(--bg-secondary));\n        }\n\n        /* Override Tailwind/shadcn classes inside flashcard modal to use theme colors */\n        .flashcard-modal-wrapper .bg-background,\n        .flashcard-modal-wrapper .bg-flashcard-bg {\n          background-color: var(--reader-bg-primary) !important;\n        }\n\n        .flashcard-modal-wrapper .bg-secondary,\n        .flashcard-modal-wrapper .bg-secondary\\/20,\n        .flashcard-modal-wrapper .bg-secondary\\/30,\n        .flashcard-modal-wrapper .bg-secondary\\/50 {\n          background-color: var(--reader-bg-secondary) !important;\n        }\n\n        .flashcard-modal-wrapper .text-foreground {\n          color: var(--reader-text-primary) !important;\n        }\n\n        .flashcard-modal-wrapper .text-muted-foreground {\n          color: var(--reader-text-secondary) !important;\n        }\n\n        .flashcard-modal-wrapper .border-border {\n          border-color: var(--reader-border-color) !important;\n        }\n\n        .flashcard-modal-wrapper .text-primary {\n          color: var(--reader-link-color) !important;\n        }\n\n        .flashcard-modal-wrapper .hover\\:bg-secondary\\/50:hover,\n        .flashcard-modal-wrapper .hover\\:bg-secondary:hover {\n          background-color: var(--reader-hover-bg) !important;\n        }\n\n        .flashcard-modal-wrapper .bg-editor-toolbar-bg {\n          background-color: var(--reader-bg-secondary) !important;\n        }\n\n        .flashcard-modal-wrapper .bg-tag-bg {\n          background-color: var(--reader-bg-secondary) !important;\n        }\n\n        .flashcard-modal-wrapper .text-tag-foreground {\n          color: var(--reader-text-primary) !important;\n        }\n\n        /* Input styling */\n        .flashcard-modal-wrapper input,\n        .flashcard-modal-wrapper textarea,\n        .flashcard-modal-wrapper [contenteditable] {\n          background-color: var(--reader-bg-primary) !important;\n          color: var(--reader-text-primary) !important;\n          border-color: var(--reader-border-color) !important;\n        }\n\n        .flashcard-modal-wrapper input::placeholder,\n        .flashcard-modal-wrapper textarea::placeholder {\n          color: var(--reader-text-secondary) !important;\n        }\n\n        /* Button styling */\n        .flashcard-modal-wrapper button {\n          color: var(--reader-text-primary) !important;\n        }\n\n        /* AI Generate button needs white text override */\n        .flashcard-modal-wrapper button.ai-generate-btn,\n        .flashcard-modal-wrapper button.ai-generate-btn span {\n          color: #ffffff !important;\n        }\n\n        /* Show Answer / nav buttons with accent background need white text */\n        .flashcard-modal-wrapper button.flashcard-white-text {\n          color: #ffffff !important;\n        }\n\n        .flashcard-modal-wrapper button:hover:not([disabled]):not(.fc-header-btn):not([data-slot="sheet-close"]):not(.flashcard-white-text) {\n          background-color: var(--reader-button-hover) !important;\n        }\n\n        /* Show Answer / Hide Answer button — darken accent on hover, keep white text visible */\n        .flashcard-modal-wrapper button.flashcard-white-text:hover:not([disabled]) {\n          opacity: 0.82 !important;\n          color: #ffffff !important;\n        }\n\n        /* Header control buttons (close/minimize/maximize) should use a subtle hover */\n        .flashcard-modal-wrapper .fc-header-btn:hover,\n        .flashcard-modal-wrapper [data-slot="sheet-close"]:hover {\n          background-color: var(--reader-hover-bg) !important;\n          opacity: 1 !important;\n        }\n\n        /* Dropdown menus and dialogs inside modal */\n        .flashcard-modal-wrapper [role="menu"],\n        .flashcard-modal-wrapper [role="dialog"] {\n          background-color: var(--reader-bg-primary) !important;\n          border-color: var(--reader-border-color) !important;\n          color: var(--reader-text-primary) !important;\n        }\n\n        /* Portaled dialogs and menus - ensure they appear above modal with proper z-index */\n        body[data-flashcard-theme] [role="dialog"],\n        body[data-flashcard-theme] [role="menu"] {\n          z-index: 99999 !important;\n          background-color: var(--modal-bg, var(--bg-secondary)) !important;\n          border-color: var(--border-color) !important;\n          color: var(--text-primary) !important;\n        }\n\n        body[data-flashcard-theme] [role="dialog"] input {\n          background-color: var(--bg-primary) !important;\n          color: var(--text-primary) !important;\n          border-color: var(--border-color) !important;\n        }\n\n        /* Mobile-specific fixes for flashcard modal */\n        @media (max-width: 640px) {\n          .flashcard-modal-wrapper {\n            width: 100vw !important;\n            max-width: 100vw !important;\n            height: 100dvh !important;\n            max-height: 100dvh !important;\n            top: 0 !important;\n            right: 0 !important;\n            bottom: 0 !important;\n            left: 0 !important;\n            position: fixed !important;\n            overflow: hidden !important;\n            display: flex !important;\n            flex-direction: column !important;\n          }\n\n          /* Mobile uses fade animations instead of slide */\n          .flashcard-modal-wrapper.flashcard-modal-initial {\n            opacity: 0;\n            transform: none !important;\n          }\n\n          .flashcard-modal-wrapper.flashcard-modal-slide-in {\n            transform: none !important;\n            animation: fadeIn 0.2s ease-out forwards !important;\n          }\n\n          .flashcard-modal-wrapper.flashcard-modal-open {\n            opacity: 1;\n            transform: none !important;\n          }\n\n          .flashcard-modal-wrapper.flashcard-modal-slide-out {\n            transform: none !important;\n            animation: fadeOut 0.15s ease-out forwards !important;\n          }\n\n          /* CRITICAL: Ensure header is always visible at the top */\n          .flashcard-modal-wrapper > div:first-of-type {\n            flex-shrink: 0 !important;\n            position: relative !important;\n            top: 0 !important;\n            z-index: 10 !important;\n            background-color: var(--reader-bg-secondary) !important;\n            min-height: 57px !important;\n          }\n\n          /* Ensure buttons are visible */\n          .flashcard-modal-wrapper button {\n            flex-shrink: 0 !important;\n            min-width: 32px !important;\n            min-height: 32px !important;\n          }\n\n          /* Content area should flex and scroll */\n          .flashcard-modal-wrapper > div:last-of-type {\n            flex: 1 1 auto !important;\n            overflow-y: auto !important;\n            -webkit-overflow-scrolling: touch !important;\n            min-height: 0 !important;\n          }\n        }\n\n        /* Prevent body scroll when modal is open on mobile */\n        body.flashcard-modal-open {\n          overflow: hidden !important;\n          position: fixed !important;\n          width: 100% !important;\n          height: 100dvh !important;\n        }\n\n        /* Android paste support: ensure contentEditable has text selection\n           and native context menu (paste) enabled on long-press */\n        .flashcard-modal-wrapper [contenteditable] {\n          -webkit-user-select: text !important;\n          user-select: text !important;\n          -webkit-touch-callout: default !important;\n        }\n      '
        }), n.jsxs(qe, {
            side: "right",
            className: "flashcard-modal-wrapper p-0 gap-0 flex flex-col " + (p ? "w-full sm:w-full max-w-none sm:max-w-none" : "w-full sm:w-[400px]"),
            style: {
                backgroundColor: "var(--reader-bg-primary)",
                borderLeft: "1px solid var(--reader-border-color)"
            },
            children: [ n.jsx(We, {
                className: "sr-only",
                children: "Flashcards"
            }), n.jsx(Pe, {
                className: "sr-only",
                children: "Create and manage your flashcards"
            }), n.jsxs("div", {
                className: "flex items-center justify-between px-4",
                style: {
                    borderBottom: "1px solid var(--reader-border-color)",
                    backgroundColor: "var(--reader-bg-secondary)",
                    paddingTop: "max(12px, env(safe-area-inset-top))",
                    paddingBottom: "12px",
                    position: "sticky",
                    top: 0,
                    zIndex: 20,
                    flexShrink: 0
                },
                children: [ n.jsx("h2", {
                    className: "text-lg font-semibold",
                    style: {
                        color: "var(--reader-text-primary)"
                    },
                    children: "Flashcards"
                }), n.jsxs("div", {
                    className: "hidden sm:flex items-center gap-1",
                    children: [ n.jsx("button", {
                        className: "fc-header-btn h-8 w-8 inline-flex items-center justify-center rounded-md hover:bg-accent hover:text-accent-foreground",
                        onClick: () => g(!p),
                        style: {
                            color: "var(--reader-text-primary)"
                        },
                        children: p ? n.jsx(T, {
                            className: "h-4 w-4"
                        }) : n.jsx(E, {
                            className: "h-4 w-4"
                        })
                    }), o && n.jsx("button", {
                        className: "fc-header-btn h-8 w-8 inline-flex items-center justify-center rounded-md hover:bg-accent hover:text-accent-foreground",
                        onClick: () => {
                            Se.debug("Minimize clicked", {
                                currentContent: $
                            }, "FlashcardModal"), $ && ($.front || $.back) && (Se.debug("Saving draft to state and localStorage", {}, "FlashcardModal"), 
                            M($), De.setItem("flashcard_draft", JSON.stringify($))), o();
                        },
                        style: {
                            color: "var(--reader-text-primary)"
                        },
                        children: n.jsx(L, {
                            className: "h-4 w-4"
                        })
                    }), n.jsx("button", {
                        className: "fc-header-btn h-8 w-8 inline-flex items-center justify-center rounded-md hover:bg-accent hover:text-accent-foreground",
                        onClick: t,
                        style: {
                            color: "var(--reader-text-primary)"
                        },
                        children: n.jsx(k, {
                            className: "h-4 w-4"
                        })
                    }) ]
                }) ]
            }), n.jsxs("div", {
                className: "sm:hidden flex items-center justify-center gap-2 p-2 border-b border-border bg-secondary/30",
                children: [ n.jsx("button", {
                    onClick: () => g(!p),
                    className: "flex items-center gap-1 px-3 h-8 rounded-md text-xs hover:bg-accent hover:text-accent-foreground",
                    children: p ? n.jsxs(n.Fragment, {
                        children: [ n.jsx(T, {
                            className: "h-4 w-4"
                        }), n.jsx("span", {
                            className: "text-xs",
                            children: "Minimize"
                        }) ]
                    }) : n.jsxs(n.Fragment, {
                        children: [ n.jsx(E, {
                            className: "h-4 w-4"
                        }), n.jsx("span", {
                            className: "text-xs",
                            children: "Maximize"
                        }) ]
                    })
                }), o && n.jsxs("button", {
                    onClick: () => {
                        Se.debug("Mobile minimize clicked", {
                            currentContent: $
                        }, "FlashcardModal"), $ && ($.front || $.back) && (Se.debug("Saving draft to state and localStorage", {}, "FlashcardModal"), 
                        M($), De.setItem("flashcard_draft", JSON.stringify($))), o();
                    },
                    className: "flex items-center gap-1 px-3 h-8 rounded-md text-xs hover:bg-accent hover:text-accent-foreground",
                    children: [ n.jsx(L, {
                        className: "h-4 w-4"
                    }), n.jsx("span", {
                        className: "text-xs",
                        children: "Hide"
                    }) ]
                }), n.jsxs("button", {
                    onClick: t,
                    className: "flex items-center gap-1 px-3 h-8 rounded-md text-xs hover:bg-accent hover:text-accent-foreground",
                    children: [ n.jsx(k, {
                        className: "h-4 w-4"
                    }), n.jsx("span", {
                        className: "text-xs",
                        children: "Close"
                    }) ]
                }) ]
            }), n.jsxs("div", {
                className: "flex-1 overflow-y-auto",
                style: {
                    WebkitOverflowScrolling: "touch",
                    overscrollBehavior: "contain"
                },
                children: [ "dashboard" === u && n.jsx(Wt, {
                    onCreateNew: () => {
                        Se.debug("Creating new card, clearing draft", {}, "FlashcardModal"), M(null), De.removeItem("flashcard_draft"), 
                        S(e => e + 1), C(!0), h("create");
                    },
                    onViewCard: e => {
                        f(e), h("view");
                    },
                    onDeckChange: e => {
                        w(e), et(e);
                    },
                    articleId: c,
                    questionId: d
                }), "create" === u && n.jsx(_t, {
                    onClose: O,
                    onCancel: () => {
                        Se.debug("Cancel clicked, forcing back to dashboard", {}, "FlashcardModal"), M(null), 
                        De.removeItem("flashcard_draft"), h("dashboard"), t();
                    },
                    prefilledFront: s?.front,
                    prefilledBack: s?.back,
                    onClearPrefilled: l,
                    initialActiveSide: A?.activeSide || s?.activeSide,
                    draftContent: A || void 0,
                    onDraftSave: e => {
                        Se.debug("onDraftSave called", {
                            draft: e
                        }, "FlashcardModal"), M(e), e.front || e.back || (Se.debug("Draft cleared after save, clearing prefilled content", {}, "FlashcardModal"), 
                        De.removeItem("flashcard_draft"), S(e => e + 1), l && l(), h("dashboard"));
                    },
                    onContentChange: e => {
                        Se.debug("Content changed", {
                            content: e
                        }, "FlashcardModal"), D(e);
                    },
                    onSideChange: e => {
                        Se.debug("Side changed", {
                            side: e
                        }, "FlashcardModal"), i?.(e);
                    },
                    articleId: c,
                    questionId: d,
                    questionContext: m,
                    aiFlashcard: I
                }, `create-${N}`), "edit" === u && b && n.jsx(_t, {
                    cardId: b,
                    onClose: O,
                    articleId: c,
                    questionId: d,
                    aiFlashcard: I
                }, `edit-${b}`), "view" === u && x && n.jsx(dt, {
                    cardId: x,
                    onClose: O,
                    onCardChange: e => {
                        f(e);
                    },
                    onEdit: z,
                    onDelete: e => {
                        O();
                    },
                    deckId: (() => {
                        const e = v || a || Ze();
                        return Se.debug("getCurrentDeckId", {
                            deckId: e
                        }, "FlashcardModal"), e && e.startsWith("deck_") && !e.startsWith("user_") ? (Se.debug("Adding user_ prefix", {}, "FlashcardModal"), 
                        `user_${e}`) : (Se.debug("Returning deckId as-is", {}, "FlashcardModal"), e);
                    })() || void 0,
                    currentDeck: (() => {
                        if (!x) return null;
                        const e = tt(x);
                        return e?.deckId && Je().find(t => t.id === e.deckId) || null;
                    })() || void 0
                }) ]
            }) ]
        }) ]
    });
}, Ut = new class {
    constructor() {
        t(this, "STORAGE_KEY", "mingming_notebook"), t(this, "VERSION", 1);
    }
    getAllNotes() {
        try {
            const e = De.getItem(this.STORAGE_KEY);
            return e && JSON.parse(e).notes || this.getDefaultNotes();
        } catch (e) {
            return Se.error("Error loading notes", e, "notebookService"), this.getDefaultNotes();
        }
    }
    saveNotes(e) {
        try {
            const t = {
                notes: e,
                version: this.VERSION
            };
            De.setItem(this.STORAGE_KEY, JSON.stringify(t)), Se.debug(`Notes saved: ${e.length}`, void 0, "notebookService");
        } catch (t) {
            Se.error("Error saving notes", t, "notebookService");
        }
    }
    getNotesByContext(e, t) {
        const r = this.getAllNotes();
        return this.filterNotesByContext(r, e, t);
    }
    filterNotesByContext(e, t, r) {
        const n = [];
        for (const o of e) if (o.contextType === t && o.contextId === r && n.push(o), o.children && o.children.length > 0) {
            const e = this.filterNotesByContext(o.children, t, r);
            e.length > 0 && n.push({
                ...o,
                children: e
            });
        }
        return n;
    }
    searchNotes(e) {
        if (!e.trim()) return this.getAllNotes();
        const t = this.getAllNotes(), r = e.toLowerCase();
        return this.filterNotesByQuery(t, r);
    }
    filterNotesByQuery(e, t) {
        const r = [];
        for (const n of e) {
            const e = n.title.toLowerCase().includes(t), o = n.content.toLowerCase().includes(t), a = n.tags.some(e => e.toLowerCase().includes(t)), s = n.contextTitle?.toLowerCase().includes(t);
            if (e || o || a || s) r.push(n); else if (n.children && n.children.length > 0) {
                const e = this.filterNotesByQuery(n.children, t);
                e.length > 0 && r.push({
                    ...n,
                    children: e
                });
            }
        }
        return r;
    }
    saveNote(e) {
        const t = this.getAllNotes(), r = this.upsertNote(t, e);
        this.saveNotes(r);
    }
    upsertNote(e, t) {
        const r = e.findIndex(e => e.id === t.id);
        if (-1 !== r) return e[r] = {
            ...t,
            updatedAt: (new Date).toISOString()
        }, e;
        for (let n = 0; n < e.length; n++) {
            const r = e[n].children;
            r && r.length > 0 && (e[n].children = this.upsertNote(r, t));
        }
        return e;
    }
    deleteNote(e) {
        const t = this.getAllNotes(), r = this.removeNote(t, e);
        this.saveNotes(r);
    }
    removeNote(e, t) {
        return e.filter(e => e.id !== t && (e.children && e.children.length > 0 && (e.children = this.removeNote(e.children, t)), 
        !0));
    }
    getDefaultNotes() {
        return [ {
            id: "untitled-note-1",
            title: "Untitled Note",
            content: "<p><br></p>",
            tags: [],
            children: [],
            createdAt: (new Date).toISOString(),
            updatedAt: (new Date).toISOString(),
            contextType: "general"
        } ];
    }
    clearAllNotes() {
        De.removeItem(this.STORAGE_KEY);
    }
};

function toStorageNote(e) {
    return {
        id: e.id,
        title: e.title,
        content: e.content,
        tags: e.tags || [],
        children: [],
        createdAt: e.createdAt instanceof Date ? e.createdAt.toISOString() : String(e.createdAt),
        updatedAt: e.updatedAt instanceof Date ? e.updatedAt.toISOString() : String(e.updatedAt),
        contextType: e.contextType || "general",
        contextId: e.contextId,
        contextTitle: e.contextTitle
    };
}

function persistNotesMerged(e) {
    try {
        const t = e.map(toStorageNote), r = new Set(t.map(e => e.id)), n = Ut.getAllNotes().filter(e => e.contextType && "general" !== e.contextType), o = [ ...t, ...n.filter(e => !r.has(e.id)) ];
        Ut.saveNotes(o);
    } catch {}
}

// ----------------------------------------------------------------
// Notebook context store & note utilities
// ----------------------------------------------------------------
const generateShortId = () => Math.random().toString(36).substring(2, 9), useNotebookStore = M((e, t) => ({
    isOpen: !1,
    selectedNote: null,
    selectedCategoryId: null,
    searchQuery: "",
    categories: [],
    notes: [],
    isEditMode: !1,
    pendingContent: null,
    openNotebook: () => e({
        isOpen: !0
    }),
    closeNotebook: () => e({
        isOpen: !1,
        pendingContent: null
    }),
    setSelectedNote: t => e({
        selectedNote: t,
        isEditMode: !1
    }),
    setSelectedCategoryId: t => e({
        selectedCategoryId: t
    }),
    setSearchQuery: t => e({
        searchQuery: t
    }),
    setEditMode: t => e({
        isEditMode: t
    }),
    setPendingContent: t => e({
        pendingContent: t
    }),
    addPendingContentToNote: () => {
        const {selectedNote: r, pendingContent: n, notes: o} = t();
        if (r && n) {
            const t = r.content ? `${r.content}<p><br></p><p>${n}</p>` : `<p>${n}</p>`;
            e({
                notes: o.map(e => e.id === r.id ? {
                    ...e,
                    content: t,
                    updatedAt: new Date
                } : e),
                selectedNote: {
                    ...r,
                    content: t,
                    updatedAt: new Date
                },
                pendingContent: null
            });
        }
    },
    createNote: t => {
        const r = {
            ...t,
            id: generateShortId(),
            createdAt: new Date,
            updatedAt: new Date
        };
        e(e => {
            const t = [ ...e.notes, r ];
            return persistNotesMerged(t), {
                notes: t,
                selectedNote: r,
                isEditMode: !0
            };
        });
    },
    createNoteInCategory: t => {
        const r = {
            title: "Untitled",
            content: "",
            categoryId: t,
            parentNoteId: void 0,
            tags: [],
            id: generateShortId(),
            createdAt: new Date,
            updatedAt: new Date
        };
        e(e => {
            const t = [ ...e.notes, r ];
            return persistNotesMerged(t), {
                notes: t,
                selectedNote: r,
                isEditMode: !0
            };
        });
    },
    createChildNote: r => {
        const n = t().notes.find(e => e.id === r), o = {
            title: "Untitled",
            content: "",
            categoryId: n?.categoryId,
            parentNoteId: r,
            tags: [],
            id: generateShortId(),
            createdAt: new Date,
            updatedAt: new Date
        };
        e(e => {
            const t = [ ...e.notes, o ];
            return persistNotesMerged(t), {
                notes: t,
                selectedNote: o,
                isEditMode: !0
            };
        });
    },
    updateNote: (t, r) => {
        e(e => {
            const n = e.notes.map(e => e.id === t ? {
                ...e,
                ...r,
                updatedAt: new Date
            } : e);
            return persistNotesMerged(n), {
                notes: n,
                selectedNote: e.selectedNote?.id === t ? {
                    ...e.selectedNote,
                    ...r,
                    updatedAt: new Date
                } : e.selectedNote
            };
        });
    },
    deleteNote: t => {
        e(e => {
            const r = (e, t) => {
                const n = t.filter(t => t.parentNoteId === e);
                return [ ...n.map(e => e.id), ...n.flatMap(e => r(e.id, t)) ];
            }, n = [ t, ...r(t, e.notes) ], o = e.notes.filter(e => !n.includes(e.id));
            return persistNotesMerged(o), {
                notes: o,
                selectedNote: n.includes(e.selectedNote?.id || "") ? null : e.selectedNote
            };
        });
    },
    toggleCategory: t => {
        const r = e => e.map(e => e.id === t ? {
            ...e,
            isExpanded: !e.isExpanded
        } : e.children ? {
            ...e,
            children: r(e.children)
        } : e);
        e(e => ({
            categories: r(e.categories)
        }));
    },
    deleteCategory: t => {
        const r = e => e.filter(e => e.id !== t).map(e => e.children ? {
            ...e,
            children: r(e.children)
        } : e);
        e(e => ({
            categories: r(e.categories),
            selectedCategoryId: e.selectedCategoryId === t ? null : e.selectedCategoryId
        }));
    },
    toggleNote: t => {
        e(e => ({
            notes: e.notes.map(e => e.id === t ? {
                ...e,
                isExpanded: !e.isExpanded
            } : e)
        }));
    },
    initializeSampleData: () => {
        const {notes: r} = t();
        if (r.length > 0) return;
        const n = [ {
            id: "note1",
            categoryId: void 0,
            parentNoteId: void 0,
            title: "Untitled",
            content: "",
            tags: [],
            createdAt: new Date,
            updatedAt: new Date
        } ];
        e({
            categories: [],
            notes: n,
            selectedNote: n[0]
        });
    }
})), Qt = ({node: e, level: t, selectedId: o, onSelect: a, onDelete: s, onAddChild: i, themeStyles: l}) => {
    const [c, m] = r.useState(!0), [u, h] = r.useState(!1), [p, g] = r.useState(!1), x = e.children && e.children.length > 0, f = o === e.id;
    return n.jsxs("div", {
        children: [ n.jsxs("div", {
            className: "flex items-center gap-2 py-2 px-3 cursor-pointer text-sm transition-all duration-150 group relative rounded-lg mx-1 my-0.5",
            style: {
                paddingLeft: 12 * t + 12 + "px",
                backgroundColor: f ? l.selected : u ? l.hover : "transparent",
                color: f ? l.selectedText : l.text,
                fontWeight: f ? 500 : 400
            },
            onClick: () => a(e.id),
            onMouseEnter: () => {
                h(!0), g(!0);
            },
            onMouseLeave: () => {
                h(!1), g(!1);
            },
            children: [ x ? n.jsx("button", {
                onClick: e => {
                    e.stopPropagation(), m(!c);
                },
                className: "p-0.5 h-5 w-5 flex items-center justify-center rounded-md transition-colors hover:bg-black/5 dark:hover:bg-white/10",
                children: c ? n.jsx(d, {
                    className: "h-3.5 w-3.5"
                }) : n.jsx(q, {
                    className: "h-3.5 w-3.5"
                })
            }) : n.jsx("div", {
                className: "w-5"
            }), n.jsx("span", {
                className: "flex-1 truncate",
                children: e.label
            }), p && n.jsxs("div", {
                className: "flex items-center gap-0.5",
                children: [ n.jsx("button", {
                    onClick: t => {
                        t.stopPropagation(), i(e.id);
                    },
                    className: "h-6 w-6 flex items-center justify-center rounded-md opacity-60 hover:opacity-100 hover:bg-black/5 dark:hover:bg-white/10 transition-all",
                    title: "Add child note",
                    children: n.jsx(I, {
                        className: "h-3.5 w-3.5"
                    })
                }), n.jsx("button", {
                    onClick: t => {
                        t.stopPropagation(), s(e.id);
                    },
                    className: "h-6 w-6 flex items-center justify-center rounded-md opacity-60 hover:opacity-100 hover:bg-red-500/10 hover:text-red-500 transition-all",
                    title: "Delete note",
                    children: n.jsx(N, {
                        className: "h-3.5 w-3.5"
                    })
                }) ]
            }) ]
        }), x && c && n.jsx("div", {
            children: e.children.map(e => n.jsx(Qt, {
                node: e,
                level: t + 1,
                selectedId: o,
                onSelect: a,
                onDelete: s,
                onAddChild: i,
                themeStyles: l
            }, e.id))
        }) ]
    });
// ----------------------------------------------------------------
// ContextHeader — navigation breadcrumbs & inline note editor
// ----------------------------------------------------------------
}, ContextHeader = ({contextType: e = "general", contextId: t, contextTitle: o}) => {
    const {isOpen: s, closeNotebook: i, initializeSampleData: l, pendingContent: c, setPendingContent: d} = useNotebookStore(), [m, u] = r.useState([]), [h, j] = r.useState(""), [S, A] = r.useState("Untitled Note"), [T, E] = r.useState(""), [L, M] = r.useState([]), [q, W] = r.useState(!1), [P, U] = r.useState(""), [G, V] = r.useState(""), [Y, K] = r.useState(!1), [Q, X] = r.useState(3), [J, Z] = r.useState(3), [ee, te] = r.useState(!1), [re, ne] = r.useState(null), [oe, ae] = r.useState(!1), [se, ie] = r.useState(new Set), le = r.useMemo(() => {
        if (G.trim()) {
            const e = G.toLowerCase();
            return m.filter(t => t.title.toLowerCase().includes(e) || t.content.toLowerCase().includes(e) || t.tags.some(t => t.toLowerCase().includes(e)) || t.contextTitle?.toLowerCase().includes(e));
        }
        return "general" !== e && t ? m.filter(r => r.contextType === e && r.contextId === t) : m;
    }, [ G, m, e, t ]), ce = r.useRef(null), de = r.useRef(null), me = r.useRef(null), ue = r.useRef(""), nbDebRef = r.useRef(null), {isMobile: he, isTablet: pe} = Ue({
        listenForResize: !0,
        componentName: "MyNotebook"
    }), ge = he && !pe;
    r.useEffect(() => {
        ge && ae(!1);
    }, [ ge ]), r.useEffect(() => {
        if (!s) return;
        l();
        const r = Ut.getAllNotes();
        let n;
        u(r), ue.current = "", n = "general" !== e && t ? r.filter(r => r.contextType === e && r.contextId === t) : r, 
        n.length > 0 ? j(n[0].id) : j("");
    }, [ s, l, e, t ]), r.useEffect(() => {
        if (!s) return;
        const e = () => {
            const e = Ut.getAllNotes();
            u(e);
        };
        return window.addEventListener("notes-synced", e), () => window.removeEventListener("notes-synced", e);
    }, [ s ]), r.useEffect(() => {
        if (!s) return;
        const e = (t, r) => {
            for (const n of t) {
                if (n.id === r) return n;
                if (n.children) {
                    const t = e(n.children, r);
                    if (t) return t;
                }
            }
            return null;
        }, t = e(le, h) || e(m, h);
        t && h !== ue.current && (ue.current = h, A(t.title), E(t.content), M(t.tags || []), 
        ce.current && (ce.current.innerHTML = _rbi(gt(t.content, "MEDICAL"))));
    }, [ s, h, le, m ]), r.useEffect(() => {
        if (!s || !c) return;
        const pn = `note-${Date.now()}`, dn = e => e.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"), cn = c.split(/\n+/).map(e => e.trim()).filter(Boolean).map(e => `<p>${dn(e)}</p>`).join("") || "<p><br></p>", a = {
            id: pn,
            title: "Untitled Note",
            content: cn,
            tags: [],
            children: [],
            createdAt: (new Date).toISOString(),
            updatedAt: (new Date).toISOString(),
            contextType: e,
            contextId: t,
            contextTitle: o
        };
        u(r => [ ...r, a ]), j(pn), ue.current = "", d(null);
        const r = setTimeout(() => {
            if (!ce.current) return;
            ce.current.focus();
            const e = window.getSelection();
            if (e) {
                const t = document.createRange();
                t.selectNodeContents(ce.current), t.collapse(!1), e.removeAllRanges(), e.addRange(t);
            }
        }, 150);
        return () => clearTimeout(r);
    }, [ s, c, e, t, o ]);
    const xe = (() => {
        const e = "undefined" != typeof window ? getComputedStyle(document.documentElement) : null, t = (t, r) => e?.getPropertyValue(t)?.trim() || r, r = t("--modal-bg", t("--bg-secondary", "#1f1f23")), n = t("--nav-bg", t("--bg-secondary", "#1f1f23"));
        return {
            bg: r,
            bgGradient: r,
            text: t("--text-primary", "#f4f4f5"),
            textSecondary: t("--text-secondary", "#a1a1aa"),
            border: t("--border-color", "#27272a"),
            borderSubtle: t("--border-color", "#3f3f46"),
            sidebar: n,
            sidebarGradient: n,
            hover: `${t("--bg-tertiary", "rgba(63, 63, 70, 0.5)")}`,
            selected: `${t("--accent-primary", "#3b82f6")}20`,
            selectedText: t("--accent-primary", "#60a5fa"),
            toolbar: n,
            content: r,
            accent: t("--accent-primary", "#3b82f6"),
            accentHover: t("--accent-primary-hover", "#2563eb"),
            shadow: "rgba(0, 0, 0, 0.25)"
        };
    })(), fe = (e, t) => {
        document.execCommand(e, !1, t), ce.current?.focus(), ye();
    }, be = e => {
        if (!ce.current) return;
        ce.current.focus();
        const t = window.getSelection();
        if (t && t.rangeCount > 0) {
            const r = t.getRangeAt(0);
            r.deleteContents();
            const n = document.createElement("template");
            n.innerHTML = _rbi(e);
            const o = n.content, a = o.lastChild;
            r.insertNode(o), a && (r.setStartAfter(a), r.setEndAfter(a), t.removeAllRanges(), 
            t.addRange(r));
        } else ce.current.insertAdjacentHTML("beforeend", _rbi(e));
        E(ce.current.innerHTML), ye();
    };
    r.useEffect(() => (window.alignImage = (e, t) => {
        const r = document.getElementById(`container-${e}`);
        r && (r.style.justifyContent = "left" === t ? "flex-start" : "right" === t ? "flex-end" : "center", 
        ce.current && E(ce.current.innerHTML));
    }, () => {
        delete window.alignImage;
    }), []), r.useEffect(() => (window.deleteElement = e => {
        const t = document.getElementById(e);
        if (t && ce.current) {
            const e = t.nextElementSibling;
            e && "P" === e.tagName && "<br>" === e.innerHTML && e.remove(), t.remove(), E(ce.current.innerHTML);
        }
    }, window.startImageResize = (e, t) => {
        e.preventDefault(), e.stopPropagation();
        const r = document.getElementById(t), n = document.getElementById(`wrapper-${t}`), o = document.getElementById(`overlay-${t}`);
        if (!r || !n) return;
        o && (o.style.opacity = "1");
        const a = e.clientX, s = e.clientY, i = r.offsetWidth, l = r.offsetHeight, c = i / l, d = e => {
            e.preventDefault();
            const t = e.clientX - a, o = e.clientY - s, l = Math.max(t, o / c), d = Math.max(100, Math.min(800, i + l)), m = d / c;
            r.style.width = `${d}px`, r.style.height = `${m}px`, n.style.maxWidth = "none";
        }, m = () => {
            document.removeEventListener("mousemove", d), document.removeEventListener("mouseup", m), 
            o && (o.style.opacity = "0"), ce.current && E(ce.current.innerHTML);
        };
        document.addEventListener("mousemove", d), document.addEventListener("mouseup", m);
    }, window.alignImage = (e, t) => {
        const r = document.getElementById(`container-${e}`);
        r && (r.style.justifyContent = "left" === t ? "flex-start" : "right" === t ? "flex-end" : "center", 
        ce.current && E(ce.current.innerHTML));
    }, () => {
        delete window.deleteElement, delete window.startImageResize, delete window.alignImage;
    }), []);
    const ye = () => {
        const e = new Set;
        document.queryCommandState("bold") && e.add("bold"), document.queryCommandState("italic") && e.add("italic"), 
        document.queryCommandState("underline") && e.add("underline"), document.queryCommandState("strikeThrough") && e.add("strikethrough"), 
        document.queryCommandState("insertOrderedList") && e.add("orderedlist"), document.queryCommandState("insertUnorderedList") && e.add("unorderedlist"), 
        ie(e);
    }, ve = e => {
        const t = (e, r) => {
            for (const n of e) {
                if (n.id === r) return n;
                if (n.children) {
                    const e = t(n.children, r);
                    if (e) return e;
                }
            }
            return null;
        }, r = t(le, e);
        r && ne({
            show: !0,
            noteId: e,
            noteTitle: r.title
        });
    }, we = e => {
        if (!ce.current) return;
        const t = window.getSelection();
        if (!t || 0 === t.rangeCount) return;
        let r = null, n = t.getRangeAt(0).startContainer;
        for (n.nodeType === Node.TEXT_NODE && (n = n.parentElement); n && n !== ce.current; ) {
            if (n.nodeType === Node.ELEMENT_NODE) {
                const e = n.tagName.toLowerCase();
                if ([ "p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "li" ].includes(e)) {
                    r = n;
                    break;
                }
            }
            n = n.parentElement;
        }
        if (r) {
            const t = parseInt(r.style.marginLeft || "0", 10), n = 40;
            r.style.marginLeft = "indent" === e ? `${Math.min(t + n, 200)}px` : `${Math.max(t - n, 0)}px`, 
            E(ce.current.innerHTML);
        } else fe(e);
        ce.current?.focus();
    }, ke = r => {
        const n = `note-${Date.now()}`, a = {
            id: n,
            title: "Untitled Child Note",
            content: "<p><br></p>",
            tags: [],
            children: [],
            createdAt: (new Date).toISOString(),
            updatedAt: (new Date).toISOString(),
            contextType: e,
            contextId: t,
            contextTitle: o
        }, s = e => e.map(e => e.id === r ? {
            ...e,
            children: [ ...e.children || [], a ]
        } : e.children ? {
            ...e,
            children: s(e.children)
        } : e), i = s(m);
        u(i), Ut.saveNotes(i), j(n);
    }, je = () => {
        P.trim() && (M([ ...L, P.trim() ]), U(""));
    };
    if (!s) return null;
    const Ce = n.jsxs(n.Fragment, {
        children: [ n.jsx("div", {
            className: "fixed inset-0 bg-black/30 backdrop-blur-sm z-[9998] animate-in fade-in duration-200 md:flex md:items-center md:justify-center",
            onClick: i
        }), n.jsxs("div", {
            className: "fixed inset-0 md:inset-auto md:top-1/2 md:left-1/2 md:right-auto md:bottom-auto md:-translate-x-1/2 md:-translate-y-1/2 md:w-[94vw] md:max-w-[1200px] md:h-[88vh] md:max-h-[92vh] lg:w-[90vw] lg:h-[85vh] lg:max-h-[90vh] z-[9999] flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 fade-in duration-300",
            style: {
                background: xe.bgGradient,
                color: xe.text,
                boxShadow: `0 25px 50px -12px ${xe.shadow}, 0 0 0 1px ${xe.border}`,
                borderRadius: pe && !ge ? "16px" : "clamp(0px, 2vw, 16px)"
            },
            children: [ n.jsx("style", {
                children: `\n          @keyframes slideInLeft {\n            from { transform: translateX(-100%); opacity: 0; }\n            to { transform: translateX(0); opacity: 1; }\n          }\n          .animate-slideInLeft {\n            animation: slideInLeft 0.3s ease-out forwards;\n          }\n          .notebook-tool-active {\n            background-color: var(--accent-primary-15, rgba(59, 130, 246, 0.2)) !important;\n            color: var(--accent-primary, #3b82f6) !important;\n          }\n          .notebook-btn {\n            transition: all 0.15s ease;\n          }\n          .notebook-btn:hover {\n            transform: translateY(-1px);\n          }\n          .notebook-btn:active {\n            transform: translateY(0);\n          }\n          .notebook-select {\n            background-color: ${xe.content} !important;\n            color: ${xe.text} !important;\n            box-shadow: inset 0 0 0 1px ${xe.border};\n          }\n          .notebook-select option {\n            background-color: ${xe.content};\n            color: ${xe.text};\n          }\n          .notebook-scrollbar::-webkit-scrollbar {\n            width: 6px;\n          }\n          .notebook-scrollbar::-webkit-scrollbar-track {\n            background: transparent;\n          }\n          .notebook-scrollbar::-webkit-scrollbar-thumb {\n            background: ${xe.borderSubtle};\n            border-radius: 3px;\n          }\n          .notebook-scrollbar::-webkit-scrollbar-thumb:hover {\n            background: ${xe.textSecondary};\n          }\n\n          /* Table Styles */\n          .notebook-table-wrapper {\n            margin: 16px 0;\n            border-radius: 12px;\n            overflow: hidden;\n            box-shadow: 0 2px 8px ${xe.shadow};\n            border: 1px solid ${xe.borderSubtle};\n          }\n\n          [contenteditable] table {\n            border-collapse: separate;\n            border-spacing: 0;\n            width: 100%;\n            font-size: 14px;\n            line-height: 1.5;\n            background-color: ${xe.content};\n          }\n\n          [contenteditable] thead {\n            background: linear-gradient(135deg, ${xe.accent}15, ${xe.accent}25);\n          }\n\n          [contenteditable] th {\n            padding: 12px 16px;\n            text-align: left;\n            font-weight: 600;\n            color: ${xe.text};\n            border-bottom: 2px solid ${xe.accent}40;\n            border-right: 1px solid ${xe.borderSubtle}30;\n          }\n\n          [contenteditable] th:last-child {\n            border-right: none;\n          }\n\n          [contenteditable] td {\n            padding: 10px 16px;\n            color: ${xe.text};\n            border-bottom: 1px solid ${xe.borderSubtle}40;\n            border-right: 1px solid ${xe.borderSubtle}30;\n          }\n\n          [contenteditable] td:last-child {\n            border-right: none;\n          }\n\n          [contenteditable] tbody tr:last-child td {\n            border-bottom: none;\n          }\n\n          [contenteditable] tbody tr:nth-child(even) {\n            background-color: ${xe.hover}80;\n          }\n\n          [contenteditable] tbody tr:hover {\n            background-color: ${xe.hover};\n          }\n\n          [contenteditable] tbody tr {\n            transition: background-color 0.15s ease;\n          }\n\n          /* Image Wrapper Styles */\n          .notebook-image-wrapper {\n            display: inline-block;\n            position: relative;\n            margin: 8px 0;\n            user-select: none;\n          }\n\n          .notebook-image-wrapper:hover .image-resize-overlay {\n            opacity: 1 !important;\n          }\n\n          .notebook-image-wrapper:hover .image-resize-handle {\n            transform: scale(1.1);\n          }\n\n          .notebook-image-wrapper img {\n            border-radius: 8px;\n            box-shadow: 0 2px 8px ${xe.shadow};\n            transition: box-shadow 0.2s ease;\n          }\n\n          .notebook-image-wrapper:hover img {\n            box-shadow: 0 4px 16px ${xe.shadow};\n          }\n\n          .image-resize-handle {\n            transition: transform 0.15s ease, box-shadow 0.15s ease;\n          }\n\n          .image-resize-handle:hover {\n            transform: scale(1.2);\n            box-shadow: 0 2px 8px ${xe.accent}80;\n          }\n\n          /* Ensure images don't overflow */\n          [contenteditable] img {\n            max-width: 100%;\n            height: auto;\n          }\n\n          /* Image Container Styles */\n          .notebook-image-container {\n            display: flex;\n            margin: 8px 0;\n            position: relative;\n          }\n\n          .notebook-image-wrapper:hover .image-align-toolbar {\n            opacity: 1 !important;\n          }\n\n          .notebook-image-wrapper .image-align-toolbar:hover {\n            opacity: 1 !important;\n          }\n\n          /* Table Delete Button Styles */\n          .notebook-table-wrapper {\n            position: relative;\n          }\n\n          .notebook-table-wrapper:hover .table-delete-btn {\n            opacity: 1 !important;\n          }\n\n          .table-delete-btn:hover {\n            background-color: rgba(239, 68, 68, 0.25) !important;\n            color: #ff4444 !important;\n            transform: scale(1.1);\n          }\n\n          /* Indent Styles */\n          [contenteditable] p,\n          [contenteditable] div,\n          [contenteditable] h1,\n          [contenteditable] h2,\n          [contenteditable] h3,\n          [contenteditable] h4,\n          [contenteditable] h5,\n          [contenteditable] h6 {\n            transition: margin-left 0.2s ease;\n          }\n\n          /* List Styles - Fix for bullet points and numbering */\n          [contenteditable] ul {\n            list-style-type: disc;\n            padding-left: 24px;\n            margin: 8px 0;\n          }\n\n          [contenteditable] ol {\n            list-style-type: decimal;\n            padding-left: 24px;\n            margin: 8px 0;\n          }\n\n          [contenteditable] ul li {\n            list-style-type: disc;\n            display: list-item;\n            margin: 4px 0;\n            color: ${xe.text};\n          }\n\n          [contenteditable] ol li {\n            list-style-type: decimal;\n            display: list-item;\n            margin: 4px 0;\n            color: ${xe.text};\n          }\n\n          /* Nested lists */\n          [contenteditable] ul ul {\n            list-style-type: circle;\n            margin: 4px 0;\n          }\n\n          [contenteditable] ul ul ul {\n            list-style-type: square;\n          }\n\n          [contenteditable] ol ol {\n            list-style-type: lower-alpha;\n            margin: 4px 0;\n          }\n\n          [contenteditable] ol ol ol {\n            list-style-type: lower-roman;\n          }\n\n          /* Mixed nested lists */\n          [contenteditable] ol ul {\n            list-style-type: disc;\n            margin: 4px 0;\n          }\n\n          [contenteditable] ul ol {\n            list-style-type: decimal;\n            margin: 4px 0;\n          }\n\n          /* Android paste support: ensure contentEditable has text selection\n             and native context menu (paste) enabled on long-press */\n          [contenteditable] {\n            -webkit-user-select: text !important;\n            user-select: text !important;\n            -webkit-touch-callout: default !important;\n          }\n        `
            }), n.jsxs("div", {
                className: "h-14 flex items-center justify-between px-5 flex-shrink-0",
                style: {
                    borderBottom: `1px solid ${xe.border}`,
                    background: xe.sidebarGradient
                },
                children: [ n.jsxs("div", {
                    className: "flex items-center gap-3",
                    children: [ n.jsx("button", {
                        className: "md:hidden h-9 w-9 p-0 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex items-center justify-center",
                        onClick: () => ae(!oe),
                        style: {
                            color: xe.text
                        },
                        "aria-label": "Toggle sidebar",
                        children: n.jsx("svg", {
                            className: "h-5 w-5",
                            fill: "none",
                            stroke: "currentColor",
                            viewBox: "0 0 24 24",
                            children: n.jsx("path", {
                                strokeLinecap: "round",
                                strokeLinejoin: "round",
                                strokeWidth: 2,
                                d: "M4 6h16M4 12h16M4 18h16"
                            })
                        })
                    }), n.jsxs("div", {
                        className: "flex items-center gap-2",
                        children: [ n.jsx("div", {
                            className: "h-8 w-8 rounded-lg flex items-center justify-center",
                            style: {
                                background: `linear-gradient(135deg, ${xe.accent}, ${xe.accentHover})`
                            },
                            children: n.jsx("svg", {
                                className: "h-4 w-4 text-white",
                                fill: "none",
                                stroke: "currentColor",
                                viewBox: "0 0 24 24",
                                children: n.jsx("path", {
                                    strokeLinecap: "round",
                                    strokeLinejoin: "round",
                                    strokeWidth: 2,
                                    d: "M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                                })
                            })
                        }), n.jsxs("div", {
                            className: "flex flex-col",
                            children: [ n.jsx("h2", {
                                className: "text-base font-semibold",
                                style: {
                                    color: xe.text
                                },
                                children: "My Notebook"
                            }), "general" !== e && o && n.jsxs("span", {
                                className: "text-xs opacity-70",
                                style: {
                                    color: xe.textSecondary
                                },
                                children: [ "question" === e ? "Question: " : "Article: ", o ]
                            }) ]
                        }) ]
                    }) ]
                }), n.jsx("button", {
                    className: "h-9 w-9 p-0 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors flex items-center justify-center",
                    onClick: i,
                    style: {
                        color: xe.textSecondary
                    },
                    "aria-label": "Close notebook",
                    children: n.jsx(k, {
                        className: "h-5 w-5"
                    })
                }) ]
            }), n.jsxs("div", {
                className: "flex flex-1 overflow-hidden relative",
                children: [ oe && n.jsx("div", {
                    className: "md:hidden fixed inset-0 bg-black/50 backdrop-blur-sm z-[65] animate-in fade-in duration-200",
                    onClick: () => ae(!1)
                }), (!ge || oe) && n.jsxs("div", {
                    className: `w-[240px] flex flex-col h-full transition-all duration-300 md:translate-x-0 ${ge && oe ? "translate-x-0 animate-slideInLeft" : ge ? "-translate-x-full" : "translate-x-0"} md:relative fixed left-0 top-0 bottom-0 z-[70]`,
                    style: {
                        background: xe.sidebarGradient,
                        borderRight: `1px solid ${xe.border}`
                    },
                    children: [ n.jsxs("div", {
                        className: "p-4",
                        style: {
                            borderBottom: `1px solid ${xe.border}`
                        },
                        children: [ n.jsxs("div", {
                            className: "relative mb-4",
                            children: [ n.jsx(a, {
                                className: "absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4",
                                style: {
                                    color: xe.textSecondary
                                }
                            }), n.jsx("input", {
                                placeholder: "Search notes...",
                                value: G,
                                onChange: e => V(e.target.value),
                                className: "w-full pl-10 pr-3 h-10 text-sm rounded-xl border-0 outline-none transition-shadow focus:ring-2",
                                style: {
                                    backgroundColor: xe.hover,
                                    color: xe.text,
                                    boxShadow: `inset 0 0 0 1px ${xe.border}`
                                }
                            }) ]
                        }), n.jsxs("button", {
                            className: "notebook-btn w-full h-10 rounded-xl px-3 flex items-center justify-center gap-2 font-medium text-sm transition-all",
                            style: {
                                color: "#ffffff",
                                background: `linear-gradient(135deg, ${xe.accent}, ${xe.accentHover})`,
                                boxShadow: `0 4px 12px ${xe.accent}40`
                            },
                            onClick: () => {
                                const r = `note-${Date.now()}`, n = {
                                    id: r,
                                    title: "Untitled Note",
                                    content: "<p><br></p>",
                                    tags: [],
                                    children: [],
                                    createdAt: (new Date).toISOString(),
                                    updatedAt: (new Date).toISOString(),
                                    contextType: e,
                                    contextId: t,
                                    contextTitle: o
                                }, a = [ ...m, n ];
                                u(a), Ut.saveNotes(a), j(r);
                            },
                            children: [ n.jsx(I, {
                                className: "h-4 w-4"
                            }), n.jsx("span", {
                                children: "New Note"
                            }) ]
                        }) ]
                    }), n.jsx("div", {
                        className: "flex-1 overflow-auto py-3 px-2 notebook-scrollbar",
                        children: 0 === le.length ? n.jsxs("div", {
                            className: "flex flex-col items-center justify-center h-full px-4 text-center",
                            children: [ n.jsx("div", {
                                className: "w-12 h-12 rounded-full flex items-center justify-center mb-3",
                                style: {
                                    backgroundColor: xe.hover
                                },
                                children: n.jsx("svg", {
                                    className: "w-6 h-6",
                                    style: {
                                        color: xe.textSecondary
                                    },
                                    fill: "none",
                                    stroke: "currentColor",
                                    viewBox: "0 0 24 24",
                                    children: n.jsx("path", {
                                        strokeLinecap: "round",
                                        strokeLinejoin: "round",
                                        strokeWidth: 1.5,
                                        d: "M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                                    })
                                })
                            }), n.jsx("p", {
                                className: "text-sm font-medium mb-1",
                                style: {
                                    color: xe.text
                                },
                                children: "No notes yet"
                            }), n.jsx("p", {
                                className: "text-xs",
                                style: {
                                    color: xe.textSecondary
                                },
                                children: "general" !== e && o ? `Create a note for this ${e}` : "Create your first note to get started"
                            }) ]
                        }) : le.map(e => {
                            const t = e => ({
                                id: e.id,
                                label: e.title,
                                children: e.children?.map(t)
                            });
                            return n.jsx(Qt, {
                                node: t(e),
                                level: 0,
                                selectedId: h,
                                onSelect: e => {
                                    j(e), ae(!1);
                                },
                                onDelete: ve,
                                onAddChild: ke,
                                themeStyles: xe
                            }, e.id);
                        })
                    }) ]
                }), n.jsxs("div", {
                    className: "flex-1 flex flex-col overflow-hidden",
                    children: [ n.jsx("div", {
                        className: "flex items-center justify-between px-6 py-4",
                        style: {
                            borderBottom: `1px solid ${xe.border}`
                        },
                        children: n.jsx("input", {
                            type: "text",
                            value: S,
                            onChange: e => A(e.target.value),
                            className: "text-xl font-semibold outline-none bg-transparent flex-1 placeholder:text-gray-400",
                            style: {
                                color: xe.text
                            },
                            placeholder: "Note title..."
                        })
                    }), n.jsx("div", {
                        className: "px-4 py-3 overflow-x-auto notebook-toolbar-mobile",
                        style: {
                            borderBottom: `1px solid ${xe.border}`,
                            background: xe.sidebarGradient
                        },
                        children: n.jsxs("div", {
                            className: "flex items-center gap-2 min-w-max",
                            children: [ n.jsxs("div", {
                                className: "flex items-center gap-1.5 p-1 rounded-lg",
                                style: {
                                    backgroundColor: xe.hover
                                },
                                children: [ n.jsxs("select", {
                                    className: "notebook-select h-8 text-xs rounded-md border-0 px-2 outline-none cursor-pointer font-medium",
                                    style: {
                                        backgroundColor: xe.content,
                                        color: xe.text
                                    },
                                    onChange: e => fe("formatBlock", e.target.value),
                                    children: [ n.jsx("option", {
                                        value: "p",
                                        children: "Normal"
                                    }), n.jsx("option", {
                                        value: "h1",
                                        children: "Heading 1"
                                    }), n.jsx("option", {
                                        value: "h2",
                                        children: "Heading 2"
                                    }), n.jsx("option", {
                                        value: "h3",
                                        children: "Heading 3"
                                    }) ]
                                }), n.jsx("div", {
                                    className: "w-px h-5",
                                    style: {
                                        backgroundColor: xe.border
                                    }
                                }), n.jsxs("select", {
                                    className: "notebook-select h-8 text-xs rounded-md border-0 px-2 outline-none cursor-pointer font-medium",
                                    style: {
                                        backgroundColor: xe.content,
                                        color: xe.text
                                    },
                                    onChange: e => fe("fontSize", e.target.value),
                                    children: [ n.jsx("option", {
                                        value: "3",
                                        children: "Normal"
                                    }), n.jsx("option", {
                                        value: "1",
                                        children: "Small"
                                    }), n.jsx("option", {
                                        value: "5",
                                        children: "Large"
                                    }), n.jsx("option", {
                                        value: "7",
                                        children: "Huge"
                                    }) ]
                                }) ]
                            }), n.jsxs("div", {
                                className: "flex items-center gap-0.5 p-1 rounded-lg",
                                style: {
                                    backgroundColor: xe.hover
                                },
                                children: [ n.jsx("button", {
                                    className: "notebook-btn h-8 w-8 p-0 rounded-md flex items-center justify-center transition-all " + (se.has("bold") ? "notebook-tool-active" : ""),
                                    onClick: () => fe("bold"),
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Bold (Ctrl+B)",
                                    "aria-label": "Bold",
                                    children: n.jsx(p, {
                                        className: "h-4 w-4"
                                    })
                                }), n.jsx("button", {
                                    className: "notebook-btn h-8 w-8 p-0 rounded-md flex items-center justify-center transition-all " + (se.has("italic") ? "notebook-tool-active" : ""),
                                    onClick: () => fe("italic"),
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Italic (Ctrl+I)",
                                    "aria-label": "Italic",
                                    children: n.jsx(g, {
                                        className: "h-4 w-4"
                                    })
                                }), n.jsx("button", {
                                    className: "notebook-btn h-8 w-8 p-0 rounded-md flex items-center justify-center transition-all " + (se.has("underline") ? "notebook-tool-active" : ""),
                                    onClick: () => fe("underline"),
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Underline (Ctrl+U)",
                                    "aria-label": "Underline",
                                    children: n.jsx(x, {
                                        className: "h-4 w-4"
                                    })
                                }), n.jsx("button", {
                                    className: "notebook-btn h-8 w-8 p-0 rounded-md flex items-center justify-center transition-all " + (se.has("strikethrough") ? "notebook-tool-active" : ""),
                                    onClick: () => fe("strikeThrough"),
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Strikethrough",
                                    "aria-label": "Strikethrough",
                                    children: n.jsx($, {
                                        className: "h-4 w-4"
                                    })
                                }), n.jsx("div", {
                                    className: "w-px h-5 mx-0.5",
                                    style: {
                                        backgroundColor: xe.border
                                    }
                                }), n.jsxs("div", {
                                    className: "relative",
                                    children: [ n.jsx("input", {
                                        ref: me,
                                        type: "color",
                                        className: "h-8 w-8 rounded-md cursor-pointer opacity-0 absolute inset-0",
                                        onChange: e => {
                                            const t = e.target.value;
                                            document.execCommand("styleWithCSS", !1, "true"), document.execCommand("foreColor", !1, t), 
                                            ce.current?.focus();
                                        },
                                        title: "Text Color"
                                    }), n.jsx("div", {
                                        className: "h-8 w-8 rounded-md flex items-center justify-center cursor-pointer hover:bg-black/5 dark:hover:bg-white/10",
                                        style: {
                                            color: xe.text
                                        },
                                        onClick: () => me.current?.click(),
                                        children: n.jsxs("div", {
                                            className: "relative",
                                            children: [ n.jsx("span", {
                                                className: "text-base font-bold",
                                                children: "A"
                                            }), n.jsx("div", {
                                                className: "absolute -bottom-0.5 left-0 right-0 h-1 rounded-full bg-gradient-to-r from-red-500 via-yellow-500 to-blue-500"
                                            }) ]
                                        })
                                    }) ]
                                }) ]
                            }), n.jsxs("div", {
                                className: "flex items-center gap-0.5 p-1 rounded-lg",
                                style: {
                                    backgroundColor: xe.hover
                                },
                                children: [ n.jsxs("button", {
                                    className: "notebook-btn h-8 rounded-md flex items-center justify-center transition-all hover:bg-black/5 dark:hover:bg-white/10 " + (ge ? "min-w-[72px] gap-1.5 px-2.5" : "w-8 p-0"),
                                    onClick: () => {
                                        ge && ae(!1), K(!0);
                                    },
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Insert Table",
                                    "aria-label": "Insert Table",
                                    children: [ n.jsx(D, {
                                        className: "h-4 w-4 shrink-0"
                                    }), ge && n.jsx("span", {
                                        className: "text-xs font-medium leading-none",
                                        children: "Table"
                                    }) ]
                                }), n.jsx("button", {
                                    className: "notebook-btn h-8 w-8 p-0 rounded-md flex items-center justify-center transition-all hover:bg-black/5 dark:hover:bg-white/10",
                                    onClick: () => {
                                        de.current?.click();
                                    },
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Insert Image",
                                    "aria-label": "Insert Image",
                                    children: n.jsx(w, {
                                        className: "h-4 w-4"
                                    })
                                }), n.jsx("input", {
                                    ref: de,
                                    type: "file",
                                    accept: "image/*",
                                    className: "hidden",
                                    onChange: e => {
                                        const t = e.target.files?.[0];
                                        if (!t) return;
                                        resolveImageInsertSrc(t).then(rr => {
                                            const e = String(rr), n = t.name || "image", o = `img-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`, a = `\n        <div class="notebook-image-container" id="container-${o}" style="\n          display: flex;\n          justify-content: flex-start;\n          margin: 8px 0;\n          position: relative;\n        " contenteditable="false">\n          <div class="notebook-image-wrapper" id="wrapper-${o}" style="\n            display: inline-block;\n            position: relative;\n            max-width: 400px;\n          ">\n            <img\n              id="${o}"\n              src="${e}"\n              alt="${n}"\n              style="\n                max-width: 100%;\n                height: auto;\n                display: block;\n                border-radius: 8px;\n                cursor: move;\n              "\n              onmousedown="window.startImageResize(event, '${o}')"\n            />\n            <div class="image-resize-handle" data-image="${o}" style="\n              position: absolute;\n              bottom: -6px;\n              right: -6px;\n              width: 16px;\n              height: 16px;\n              background: ${xe.accent};\n              border: 2px solid ${xe.content};\n              border-radius: 50%;\n              cursor: se-resize;\n              box-shadow: 0 2px 4px rgba(0,0,0,0.2);\n              z-index: 10;\n            " onmousedown="window.startImageResize(event, '${o}')"></div>\n            <div class="image-resize-overlay" id="overlay-${o}" style="\n              position: absolute;\n              top: 0;\n              left: 0;\n              right: 0;\n              bottom: 0;\n              border: 2px dashed ${xe.accent};\n              border-radius: 8px;\n              pointer-events: none;\n              opacity: 0;\n              transition: opacity 0.2s;\n            "></div>\n            \x3c!-- Image Alignment Toolbar --\x3e\n            <div class="image-align-toolbar" style="\n              position: absolute;\n              bottom: 8px;\n              left: 50%;\n              transform: translateX(-50%);\n              display: flex;\n              gap: 2px;\n              padding: 3px 4px;\n              background: ${xe.toolbar}ee;\n              border-radius: 6px;\n              box-shadow: 0 2px 8px ${xe.shadow};\n              opacity: 0;\n              transition: opacity 0.2s;\n              pointer-events: auto;\n              z-index: 20;\n            ">\n              <button onclick="window.alignImage('${o}', 'left')" style="\n                padding: 3px 8px;\n                background: transparent;\n                border: none;\n                border-radius: 4px;\n                cursor: pointer;\n                color: ${xe.text};\n                font-size: 11px;\n                font-weight: bold;\n              " onmouseover="this.style.background='${xe.hover}'" onmouseout="this.style.background='transparent'" title="Align Left">←</button>\n              <button onclick="window.alignImage('${o}', 'center')" style="\n                padding: 3px 8px;\n                background: transparent;\n                border: none;\n                border-radius: 4px;\n                cursor: pointer;\n                color: ${xe.text};\n                font-size: 11px;\n                font-weight: bold;\n              " onmouseover="this.style.background='${xe.hover}'" onmouseout="this.style.background='transparent'" title="Center">↔</button>\n              <button onclick="window.alignImage('${o}', 'right')" style="\n                padding: 3px 8px;\n                background: transparent;\n                border: none;\n                border-radius: 4px;\n                cursor: pointer;\n                color: ${xe.text};\n                font-size: 11px;\n                font-weight: bold;\n              " onmouseover="this.style.background='${xe.hover}'" onmouseout="this.style.background='transparent'" title="Align Right">→</button>\n              <div style="width: 1px; background: ${xe.border}; margin: 2px 2px;"></div>\n              <button onclick="window.deleteElement('container-${o}')" style="\n                padding: 3px 8px;\n                background: transparent;\n                border: none;\n                border-radius: 4px;\n                cursor: pointer;\n                color: #ef4444;\n                font-size: 11px;\n                font-weight: bold;\n              " onmouseover="this.style.background='rgba(239, 68, 68, 0.2)'" onmouseout="this.style.background='transparent'" title="Delete Image">×</button>\n            </div>\n          </div>\n        </div>\n        <p><br></p>\n      `;
                                            be(a);
                                        }), e.target.value = "";
                                    }
                                }) ]
                            }), n.jsxs("div", {
                                className: "flex items-center gap-0.5 p-1 rounded-lg",
                                style: {
                                    backgroundColor: xe.hover
                                },
                                children: [ n.jsx("button", {
                                    className: "notebook-btn h-8 w-8 p-0 rounded-md flex items-center justify-center transition-all " + (se.has("orderedlist") ? "notebook-tool-active" : ""),
                                    onClick: () => fe("insertOrderedList"),
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Numbered List",
                                    "aria-label": "Numbered List",
                                    children: n.jsx(b, {
                                        className: "h-4 w-4"
                                    })
                                }), n.jsx("button", {
                                    className: "notebook-btn h-8 w-8 p-0 rounded-md flex items-center justify-center transition-all " + (se.has("unorderedlist") ? "notebook-tool-active" : ""),
                                    onClick: () => fe("insertUnorderedList"),
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Bullet List",
                                    "aria-label": "Bullet List",
                                    children: n.jsx(f, {
                                        className: "h-4 w-4"
                                    })
                                }), n.jsx("div", {
                                    className: "w-px h-5 mx-0.5",
                                    style: {
                                        backgroundColor: xe.border
                                    }
                                }), n.jsx("button", {
                                    className: "notebook-btn h-8 w-8 p-0 rounded-md flex items-center justify-center transition-all hover:bg-black/5 dark:hover:bg-white/10",
                                    onClick: () => we("outdent"),
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Decrease Indent",
                                    "aria-label": "Decrease Indent",
                                    children: n.jsx(v, {
                                        className: "h-4 w-4"
                                    })
                                }), n.jsx("button", {
                                    className: "notebook-btn h-8 w-8 p-0 rounded-md flex items-center justify-center transition-all hover:bg-black/5 dark:hover:bg-white/10",
                                    onClick: () => we("indent"),
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Increase Indent",
                                    "aria-label": "Increase Indent",
                                    children: n.jsx(y, {
                                        className: "h-4 w-4"
                                    })
                                }) ]
                            }), n.jsxs("div", {
                                className: "flex items-center gap-0.5 p-1 rounded-lg",
                                style: {
                                    backgroundColor: xe.hover
                                },
                                children: [ n.jsx("button", {
                                    className: "notebook-btn h-8 w-8 p-0 rounded-md flex items-center justify-center transition-all hover:bg-black/5 dark:hover:bg-white/10",
                                    onClick: () => fe("justifyLeft"),
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Align Left",
                                    "aria-label": "Align Left",
                                    children: n.jsx(z, {
                                        className: "h-4 w-4"
                                    })
                                }), n.jsx("button", {
                                    className: "notebook-btn h-8 w-8 p-0 rounded-md flex items-center justify-center transition-all hover:bg-black/5 dark:hover:bg-white/10",
                                    onClick: () => fe("justifyCenter"),
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Align Center",
                                    "aria-label": "Align Center",
                                    children: n.jsx(O, {
                                        className: "h-4 w-4"
                                    })
                                }), n.jsx("button", {
                                    className: "notebook-btn h-8 w-8 p-0 rounded-md flex items-center justify-center transition-all hover:bg-black/5 dark:hover:bg-white/10",
                                    onClick: () => fe("justifyRight"),
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Align Right",
                                    "aria-label": "Align Right",
                                    children: n.jsx(R, {
                                        className: "h-4 w-4"
                                    })
                                }), n.jsx("button", {
                                    className: "notebook-btn h-8 w-8 p-0 rounded-md flex items-center justify-center transition-all hover:bg-black/5 dark:hover:bg-white/10",
                                    onClick: () => fe("justifyFull"),
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Justify",
                                    "aria-label": "Justify",
                                    children: n.jsx(H, {
                                        className: "h-4 w-4"
                                    })
                                }) ]
                            }), n.jsxs("div", {
                                className: "flex items-center gap-0.5 p-1 rounded-lg",
                                style: {
                                    backgroundColor: xe.hover
                                },
                                children: [ n.jsx("button", {
                                    className: "notebook-btn h-8 w-8 p-0 rounded-md flex items-center justify-center transition-all hover:bg-black/5 dark:hover:bg-white/10",
                                    onClick: () => fe("undo"),
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Undo (Ctrl+Z)",
                                    "aria-label": "Undo",
                                    children: n.jsx(B, {
                                        className: "h-4 w-4"
                                    })
                                }), n.jsx("button", {
                                    className: "notebook-btn h-8 w-8 p-0 rounded-md flex items-center justify-center transition-all hover:bg-black/5 dark:hover:bg-white/10",
                                    onClick: () => fe("redo"),
                                    style: {
                                        color: xe.text
                                    },
                                    title: "Redo (Ctrl+Y)",
                                    "aria-label": "Redo",
                                    children: n.jsx(F, {
                                        className: "h-4 w-4"
                                    })
                                }) ]
                            }) ]
                        })
                    }), n.jsxs("div", {
                        className: "flex-1 flex flex-col overflow-hidden",
                        style: {
                            backgroundColor: xe.content
                        },
                        children: [ n.jsx("div", {
                            ref: ce,
                            contentEditable: !0,
                            onInput: () => {
                                clearTimeout(nbDebRef.current);
                                nbDebRef.current = setTimeout(() => ye(), 150);
                            },
                            onPaste: e => {
                                const t = e.clipboardData?.items;
                                if (t) for (let r = 0; r < t.length; r++) {
                                    const n = t[r];
                                    if (n.type.startsWith("image/")) {
                                        e.preventDefault();
                                        const t = n.getAsFile();
                                        if (!t) continue;
                                        return void resolveImageInsertSrc(t).then(rr => {
                                            if (!rr) return;
                                            const e = String(rr), t = `img-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`, n = `\n            <div class="notebook-image-container" id="container-${t}" style="\n              display: flex;\n              justify-content: flex-start;\n              margin: 8px 0;\n              position: relative;\n            " contenteditable="false">\n              <div class="notebook-image-wrapper" id="wrapper-${t}" style="\n                display: inline-block;\n                position: relative;\n                max-width: 400px;\n              ">\n                <img\n                  id="${t}"\n                  src="${e}"\n                  alt="pasted image"\n                  style="\n                    max-width: 100%;\n                    height: auto;\n                    display: block;\n                    border-radius: 8px;\n                    cursor: move;\n                  "\n                  onmousedown="window.startImageResize(event, '${t}')"\n                />\n                <div class="image-resize-handle" data-image="${t}" style="\n                  position: absolute;\n                  bottom: -6px;\n                  right: -6px;\n                  width: 16px;\n                  height: 16px;\n                  background: ${xe.accent};\n                  border: 2px solid ${xe.content};\n                  border-radius: 50%;\n                  cursor: se-resize;\n                  box-shadow: 0 2px 4px rgba(0,0,0,0.2);\n                  z-index: 10;\n                " onmousedown="window.startImageResize(event, '${t}')"></div>\n                <div class="image-align-toolbar" style="\n                  position: absolute;\n                  bottom: 8px;\n                  left: 50%;\n                  transform: translateX(-50%);\n                  display: flex;\n                  gap: 2px;\n                  padding: 3px 4px;\n                  background: ${xe.toolbar}ee;\n                  border-radius: 6px;\n                  box-shadow: 0 2px 8px ${xe.shadow};\n                  opacity: 0;\n                  transition: opacity 0.2s;\n                  pointer-events: auto;\n                  z-index: 20;\n                ">\n                  <button onclick="window.alignImage('${t}', 'left')" style="\n                    padding: 3px 8px; background: transparent; border: none; border-radius: 4px;\n                    cursor: pointer; color: ${xe.text}; font-size: 11px; font-weight: bold;\n                  " title="Align Left">←</button>\n                  <button onclick="window.alignImage('${t}', 'center')" style="\n                    padding: 3px 8px; background: transparent; border: none; border-radius: 4px;\n                    cursor: pointer; color: ${xe.text}; font-size: 11px; font-weight: bold;\n                  " title="Center">↔</button>\n                  <button onclick="window.alignImage('${t}', 'right')" style="\n                    padding: 3px 8px; background: transparent; border: none; border-radius: 4px;\n                    cursor: pointer; color: ${xe.text}; font-size: 11px; font-weight: bold;\n                  " title="Align Right">→</button>\n                  <div style="width: 1px; background: ${xe.border}; margin: 2px 2px;"></div>\n                  <button onclick="window.deleteElement('container-${t}')" style="\n                    padding: 3px 8px; background: transparent; border: none; border-radius: 4px;\n                    cursor: pointer; color: #ef4444; font-size: 11px; font-weight: bold;\n                  " title="Delete Image">×</button>\n                </div>\n              </div>\n            </div>\n            <p><br></p>\n          `;
                                            be(n), Ee.success("Image pasted");
                                        });
                                    }
                                }
                            },
                            className: "flex-1 p-8 overflow-y-auto overflow-x-hidden outline-none notebook-scrollbar prose prose-sm max-w-none",
                            style: {
                                color: xe.text,
                                maxHeight: "100%",
                                overflowY: "auto",
                                WebkitOverflowScrolling: "touch",
                                lineHeight: "1.8",
                                fontSize: "15px",
                                WebkitUserSelect: "text",
                                userSelect: "text",
                                WebkitTouchCallout: "default"
                            },
                            suppressContentEditableWarning: !0
                        }), n.jsxs("div", {
                            className: "p-4 flex items-center justify-between flex-wrap gap-3 notebook-footer-mobile",
                            style: {
                                borderTop: `1px solid ${xe.border}`,
                                background: xe.sidebarGradient
                            },
                            children: [ n.jsxs("div", {
                                className: "flex items-center gap-2 flex-wrap flex-1 min-w-0",
                                children: [ L.map((e, t) => n.jsxs("span", {
                                    className: "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all hover:scale-105",
                                    style: {
                                        backgroundColor: `${xe.accent}15`,
                                        color: xe.accent,
                                        border: `1px solid ${xe.accent}30`
                                    },
                                    children: [ e, n.jsx("button", {
                                        onClick: () => {
                                            return t = e, void M(L.filter(e => e !== t));
                                            var t;
                                        },
                                        className: "hover:opacity-70 transition-opacity",
                                        children: n.jsx(k, {
                                            className: "h-3 w-3"
                                        })
                                    }) ]
                                }, t)), q ? n.jsxs("div", {
                                    className: "flex items-center gap-2",
                                    children: [ n.jsx("input", {
                                        type: "text",
                                        value: P,
                                        onChange: e => U(e.target.value),
                                        onKeyDown: e => {
                                            "Enter" === e.key ? je() : "Escape" === e.key && (W(!1), U(""));
                                        },
                                        placeholder: "Tag name...",
                                        className: "px-3 py-1.5 text-xs rounded-full border-0 outline-none",
                                        style: {
                                            backgroundColor: xe.hover,
                                            color: xe.text,
                                            boxShadow: `inset 0 0 0 1px ${xe.border}`
                                        },
                                        autoFocus: !0
                                    }), n.jsx("button", {
                                        onClick: je,
                                        className: "px-3 py-1.5 text-xs rounded-full font-medium transition-all hover:scale-105",
                                        style: {
                                            backgroundColor: xe.accent,
                                            color: "#ffffff"
                                        },
                                        children: "Add"
                                    }) ]
                                }) : n.jsxs("button", {
                                    onClick: () => W(!0),
                                    className: "flex items-center gap-1.5 text-sm font-medium hover:opacity-80 transition-opacity px-3 py-1.5 rounded-full",
                                    style: {
                                        color: xe.textSecondary,
                                        backgroundColor: xe.hover
                                    },
                                    children: [ n.jsx(C, {
                                        className: "h-3.5 w-3.5"
                                    }), n.jsx("span", {
                                        children: "Add tag"
                                    }) ]
                                }) ]
                            }), n.jsxs("div", {
                                className: "flex gap-3 w-full md:w-auto",
                                children: [ n.jsx("button", {
                                    className: "notebook-btn px-5 py-2.5 rounded-xl font-medium text-sm transition-all flex-1 md:flex-none",
                                    onClick: i,
                                    style: {
                                        color: xe.text,
                                        backgroundColor: xe.hover,
                                        border: `1px solid ${xe.border}`
                                    },
                                    children: "Cancel"
                                }), n.jsx("button", {
                                    className: "notebook-btn px-5 py-2.5 rounded-xl font-medium text-sm transition-all flex-1 md:flex-none",
                                    onClick: () => {
                                        const r = ce.current?.innerHTML || T;
                                        if (!h || !m.some(e => {
                                            if (e.id === h) return !0;
                                            const t = e => !!e && e.some(e => e.id === h || t(e.children));
                                            return t(e.children);
                                        })) {
                                            const n = `note-${Date.now()}`, a = {
                                                id: n,
                                                title: S || "Untitled Note",
                                                content: r,
                                                tags: L,
                                                children: [],
                                                createdAt: (new Date).toISOString(),
                                                updatedAt: (new Date).toISOString(),
                                                contextType: e,
                                                contextId: t,
                                                contextTitle: o
                                            }, s = [ ...m, a ];
                                            return u(s), j(n), ue.current = n, E(r), Ut.saveNotes(s), Se.debug("New note created on save", {
                                                noteTitle: S
                                            }, "MyNotebook"), void Ee.success("Note saved successfully!");
                                        }
                                        const n = e => e.map(e => e.id === h ? {
                                            ...e,
                                            title: S,
                                            content: r,
                                            tags: L,
                                            updatedAt: (new Date).toISOString()
                                        } : e.children ? {
                                            ...e,
                                            children: n(e.children)
                                        } : e), a = n(m);
                                        u(a), E(r), Ut.saveNotes(a), Se.debug("Note saved", {
                                            noteTitle: S
                                        }, "MyNotebook"), Ee.success("Note saved successfully!");
                                    },
                                    style: {
                                        background: `linear-gradient(135deg, ${xe.accent}, ${xe.accentHover})`,
                                        color: "#ffffff",
                                        boxShadow: `0 4px 12px ${xe.accent}40`
                                    },
                                    children: "Save"
                                }) ]
                            }) ]
                        }) ]
                    }) ]
                }) ]
            }), Y && n.jsx("div", {
                className: "absolute inset-0 bg-black/55 backdrop-blur-sm z-[90] flex items-center justify-center p-3 sm:p-4 rounded-[inherit]",
                children: n.jsxs("div", {
                    className: "rounded-2xl shadow-2xl w-full max-w-[22rem] sm:max-w-sm p-4 sm:p-6 max-h-[calc(100%-1.5rem)] overflow-y-auto",
                    style: {
                        background: xe.bgGradient,
                        border: `1px solid ${xe.border}`,
                        boxShadow: `0 25px 50px -12px ${xe.shadow}`
                    },
                    children: [ n.jsx("h3", {
                        className: "text-lg font-semibold mb-4",
                        style: {
                            color: xe.text
                        },
                        children: "Insert Table"
                    }), n.jsxs("div", {
                        className: "space-y-4 mb-6",
                        children: [ n.jsxs("div", {
                            children: [ n.jsx("label", {
                                className: "block text-sm mb-2",
                                style: {
                                    color: xe.textSecondary
                                },
                                children: "Rows"
                            }), n.jsx("input", {
                                type: "number",
                                min: "1",
                                max: "20",
                                value: Q,
                                onChange: e => X(parseInt(e.target.value) || 1),
                                className: "w-full px-3 py-2 rounded-lg text-sm",
                                style: {
                                    backgroundColor: xe.bg,
                                    border: `1px solid ${xe.border}`,
                                    color: xe.text
                                }
                            }) ]
                        }), n.jsxs("div", {
                            children: [ n.jsx("label", {
                                className: "block text-sm mb-2",
                                style: {
                                    color: xe.textSecondary
                                },
                                children: "Columns"
                            }), 'min="1"', n.jsx("input", {
                                type: "number",
                                min: "1",
                                max: "10",
                                value: J,
                                onChange: e => Z(parseInt(e.target.value) || 1),
                                className: "w-full px-3 py-2 rounded-lg text-sm",
                                style: {
                                    backgroundColor: xe.bg,
                                    border: `1px solid ${xe.border}`,
                                    color: xe.text
                                }
                            }) ]
                        }) ]
                    }), n.jsxs("div", {
                        className: "flex flex-col-reverse sm:flex-row gap-2 sm:gap-3 justify-end",
                        children: [ n.jsx("button", {
                            className: "px-5 py-2.5 rounded-xl font-medium text-sm transition-all w-full sm:w-auto",
                            onClick: () => K(!1),
                            style: {
                                color: xe.text,
                                backgroundColor: xe.hover,
                                border: `1px solid ${xe.border}`
                            },
                            children: "Cancel"
                        }), n.jsx("button", {
                            className: "px-5 py-2.5 rounded-xl font-medium text-sm transition-all w-full sm:w-auto",
                            onClick: () => {
                                const e = Math.max(1, Q), t = Math.max(1, J), r = `table-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
                                let n = `\n      <div class="notebook-table-wrapper" id="wrapper-${r}" style="\n        margin: 16px 0;\n        border-radius: 12px;\n        overflow: hidden;\n        box-shadow: 0 2px 8px ${xe.shadow};\n        border: 1px solid ${xe.borderSubtle};\n        position: relative;\n      " contenteditable="false">\n        <div class="table-delete-btn" onclick="window.deleteElement('wrapper-${r}')" style="\n          position: absolute;\n          top: 8px;\n          right: 8px;\n          width: 24px;\n          height: 24px;\n          background: ${xe.content};\n          border: 1px solid ${xe.borderSubtle};\n          border-radius: 6px;\n          display: flex;\n          align-items: center;\n          justify-content: center;\n          cursor: pointer;\n          opacity: 0;\n          transition: opacity 0.2s, background-color 0.2s;\n          z-index: 10;\n          font-size: 14px;\n          color: #ef4444;\n          font-weight: bold;\n        " title="Delete Table">×</div>\n        <table id="${r}" style="\n          border-collapse: separate;\n          border-spacing: 0;\n          width: 100%;\n          font-size: 14px;\n          line-height: 1.5;\n        ">\n          <thead>\n            <tr style="\n              background: linear-gradient(135deg, ${xe.accent}15, ${xe.accent}25);\n            ">\n    `;
                                for (let o = 0; o < t; o++) n += `<th style="\n        padding: 12px 16px;\n        text-align: left;\n        font-weight: 600;\n        color: ${xe.text};\n        border-bottom: 2px solid ${xe.accent}40;\n        border-right: 1px solid ${xe.borderSubtle}30;\n        ${o === t - 1 ? "border-right: none;" : ""}\n      ">Header ${o + 1}</th>`;
                                n += "</tr></thead><tbody>";
                                for (let o = 0; o < e; o++) {
                                    const r = o % 2 == 0 ? xe.content : `${xe.hover}80`;
                                    n += `<tr style="\n        background-color: ${r};\n        transition: background-color 0.15s ease;\n      " onmouseover="this.style.backgroundColor='${xe.hover}'" onmouseout="this.style.backgroundColor='${r}'">`;
                                    for (let a = 0; a < t; a++) {
                                        const r = o === e - 1;
                                        n += `<td style="\n          padding: 10px 16px;\n          color: ${xe.text};\n          border-bottom: ${r ? "none" : `1px solid ${xe.borderSubtle}40`};\n          border-right: 1px solid ${xe.borderSubtle}30;\n          ${a === t - 1 ? "border-right: none;" : ""}\n        " contenteditable="true">&nbsp;</td>`;
                                    }
                                    n += "</tr>";
                                }
                                n += "</tbody></table></div><p><br></p>", be(n), K(!1);
                            },
                            style: {
                                background: `linear-gradient(135deg, ${xe.accent}, ${xe.accentHover})`,
                                color: "#ffffff",
                                boxShadow: `0 4px 12px ${xe.accent}40`
                            },
                            children: "Insert"
                        }) ]
                    }) ]
                })
            }) ]
        }), ee && c && n.jsx("div", {
            className: "fixed inset-0 bg-black/50 backdrop-blur-sm z-[10000] flex items-center justify-center p-4 animate-in fade-in duration-200",
            children: n.jsxs("div", {
                className: "rounded-2xl shadow-2xl max-w-2xl w-full p-6 animate-in zoom-in-95 duration-200",
                style: {
                    background: xe.bgGradient,
                    color: xe.text,
                    boxShadow: `0 25px 50px -12px ${xe.shadow}`
                },
                children: [ n.jsx("h3", {
                    className: "text-lg font-semibold mb-4",
                    children: "Select Note to Paste Content"
                }), n.jsxs("div", {
                    className: "mb-4",
                    children: [ n.jsx("label", {
                        className: "text-sm font-medium mb-2 block",
                        style: {
                            color: xe.textSecondary
                        },
                        children: "Content to paste:"
                    }), n.jsx(ft, {
                        html: c,
                        sanitizeLevel: "MEDICAL",
                        className: "p-4 rounded-xl text-sm max-h-32 overflow-auto notebook-scrollbar",
                        style: {
                            backgroundColor: xe.hover
                        }
                    }) ]
                }), n.jsxs("div", {
                    className: "mb-6",
                    children: [ n.jsx("label", {
                        className: "text-sm font-medium mb-2 block",
                        style: {
                            color: xe.textSecondary
                        },
                        children: "Select note:"
                    }), n.jsx("div", {
                        className: "max-h-48 overflow-auto rounded-xl border p-2 notebook-scrollbar",
                        style: {
                            borderColor: xe.border,
                            backgroundColor: xe.hover
                        },
                        children: le.map(e => {
                            const t = (e, r = 0) => {
                                const o = [];
                                return o.push(n.jsxs("div", {
                                    className: "flex items-center gap-2 py-2 px-2 cursor-pointer rounded transition-colors",
                                    style: {
                                        paddingLeft: 16 * r + 8 + "px",
                                        backgroundColor: h === e.id ? xe.selected : "transparent",
                                        color: h === e.id ? xe.selectedText : xe.text
                                    },
                                    onClick: () => j(e.id),
                                    onMouseEnter: t => {
                                        h !== e.id && (t.currentTarget.style.backgroundColor = xe.hover);
                                    },
                                    onMouseLeave: t => {
                                        h !== e.id && (t.currentTarget.style.backgroundColor = "transparent");
                                    },
                                    children: [ n.jsx("input", {
                                        type: "radio",
                                        checked: h === e.id,
                                        onChange: () => j(e.id),
                                        className: "cursor-pointer"
                                    }), n.jsx("span", {
                                        className: "text-sm",
                                        children: e.title
                                    }) ]
                                }, e.id)), e.children && e.children.length > 0 && e.children.forEach(e => {
                                    o.push(...t(e, r + 1));
                                }), o;
                            };
                            return t(e);
                        })
                    }) ]
                }), n.jsxs("div", {
                    className: "flex gap-3 justify-end",
                    children: [ n.jsx("button", {
                        className: "notebook-btn px-5 py-2.5 rounded-xl font-medium text-sm transition-all",
                        onClick: () => {
                            te(!1), d(null);
                        },
                        style: {
                            color: xe.text,
                            backgroundColor: xe.hover,
                            border: `1px solid ${xe.border}`
                        },
                        children: "Cancel"
                    }), n.jsx("button", {
                        className: "notebook-btn px-5 py-2.5 rounded-xl font-medium text-sm transition-all",
                        onClick: () => {
                            if (c && ce.current && h) {
                                const e = document.createElement("div");
                                e.innerHTML = gt(c, "MEDICAL");
                                const t = e.textContent || e.innerText || "";
                                te(!1), setTimeout(() => {
                                    if (!ce.current) return;
                                    ce.current.focus();
                                    const e = window.getSelection();
                                    if (e && e.rangeCount > 0) {
                                        const r = e.getRangeAt(0);
                                        r.deleteContents();
                                        const n = document.createTextNode(t);
                                        r.insertNode(n), r.setStartAfter(n), r.setEndAfter(n), e.removeAllRanges(), e.addRange(r);
                                    } else {
                                        const e = document.createTextNode(t);
                                        ce.current.appendChild(e);
                                    }
                                    E(ce.current.innerHTML), d(null);
                                }, 100);
                            }
                        },
                        style: {
                            background: `linear-gradient(135deg, ${xe.accent}, ${xe.accentHover})`,
                            color: "#ffffff",
                            boxShadow: `0 4px 12px ${xe.accent}40`
                        },
                        children: "Paste to Selected Note"
                    }) ]
                }) ]
            })
        }), re && n.jsx("div", {
            className: "fixed inset-0 bg-black/50 backdrop-blur-sm z-[10000] flex items-center justify-center p-4 animate-in fade-in duration-200",
            children: n.jsxs("div", {
                className: "rounded-2xl shadow-2xl max-w-md w-full p-6 animate-in zoom-in-95 duration-200",
                style: {
                    background: xe.bgGradient,
                    color: xe.text,
                    boxShadow: `0 25px 50px -12px ${xe.shadow}`
                },
                children: [ n.jsxs("div", {
                    className: "flex items-center gap-3 mb-4",
                    children: [ n.jsx("div", {
                        className: "h-10 w-10 rounded-full bg-red-500/10 flex items-center justify-center",
                        children: n.jsx(N, {
                            className: "h-5 w-5 text-red-500"
                        })
                    }), n.jsx("h3", {
                        className: "text-lg font-semibold",
                        children: "Delete Note?"
                    }) ]
                }), n.jsxs("p", {
                    className: "mb-6 text-sm",
                    style: {
                        color: xe.textSecondary
                    },
                    children: [ 'Are you sure you want to delete "', n.jsx("strong", {
                        style: {
                            color: xe.text
                        },
                        children: re.noteTitle
                    }), '"?', le.find(e => e.id === re.noteId)?.children?.length ? n.jsx("span", {
                        className: "block mt-2 text-red-500 font-medium",
                        children: "This will also delete all child notes."
                    }) : null ]
                }), n.jsxs("div", {
                    className: "flex gap-3 justify-end",
                    children: [ n.jsx("button", {
                        className: "notebook-btn px-5 py-2.5 rounded-xl font-medium text-sm transition-all",
                        onClick: () => ne(null),
                        style: {
                            color: xe.text,
                            backgroundColor: xe.hover,
                            border: `1px solid ${xe.border}`
                        },
                        children: "Cancel"
                    }), n.jsx("button", {
                        className: "notebook-btn px-5 py-2.5 rounded-xl font-medium text-sm transition-all",
                        onClick: () => {
                            if (!re) return;
                            Ut.deleteNote(re.noteId);
                            const r = Ut.getAllNotes();
                            if (u(r), re.noteId === h) {
                                let n;
                                n = "general" !== e && t ? r.filter(r => r.contextType === e && r.contextId === t) : r, 
                                ue.current = "", n.length > 0 ? j(n[0].id) : (j(""), A("Untitled Note"), E(""), 
                                M([]), ce.current && (ce.current.innerHTML = ""));
                            }
                            ne(null);
                        },
                        style: {
                            background: "linear-gradient(135deg, #ef4444, #dc2626)",
                            color: "#ffffff",
                            boxShadow: "0 4px 12px rgba(239, 68, 68, 0.4)"
                        },
                        children: "Delete"
                    }) ]
                }) ]
            })
        }) ]
    });
    return "undefined" != typeof document ? _.createPortal(Ce, document.body) : Ce;
};

function ReaderToolbar({onHomeClick: e, onNotebookClick: t, onFlashcardClick: o, onBookmarkClick: a, isBookmarked: s = !1, onNotesClick: i, onSummaryClick: l, homeLabel: c, homeIcon: d}) {
    const [m, u] = r.useState(null), h = (e, t) => {
        u(e), t && t(), setTimeout(() => u(null), 200);
    }, p = e => ({
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "4px",
        padding: "12px 16px",
        background: m === e ? "var(--reader-bg-tertiary)" : "transparent",
        border: "none",
        borderRadius: "8px",
        cursor: "pointer",
        transition: "all 0.2s ease",
        color: "var(--reader-text-primary)",
        fontSize: "12px",
        fontWeight: "500"
    });
    return n.jsxs("div", {
        className: "article-bottom-toolbar",
        style: {
            position: "fixed",
            bottom: 0,
            left: 0,
            right: 0,
            height: "70px",
            backgroundColor: "var(--reader-bg-secondary)",
            borderTop: "1px solid var(--reader-border-color)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "8px",
            padding: "0 24px",
            zIndex: 40,
            boxShadow: "0 -2px 10px rgba(0, 0, 0, 0.05)"
        },
        children: [ n.jsx("style", {
            children: "\n        .article-bottom-toolbar button:hover {\n          background-color: var(--reader-bg-tertiary) !important;\n        }\n\n        .article-bottom-toolbar button:active {\n          transform: scale(0.95);\n        }\n\n        .article-bottom-toolbar svg {\n          transition: transform 0.2s ease;\n        }\n\n        .article-bottom-toolbar button:hover svg {\n          transform: translateY(-2px);\n          color: var(--reader-accent-primary);\n        }\n      "
        }), e && n.jsxs("button", {
            onClick: () => h("home", e),
            style: p("home"),
            "aria-label": c || "Home",
            children: [ d || n.jsx(W, {
                size: 24,
                strokeWidth: 1.5
            }), n.jsx("span", {
                children: c || "Home"
            }) ]
        }), n.jsxs("button", {
            onClick: () => h("notebook", t),
            style: p("notebook"),
            "aria-label": "Open notebook",
            children: [ n.jsx(P, {
                size: 24,
                strokeWidth: 1.5
            }), n.jsx("span", {
                children: "Notebook"
            }) ]
        }), n.jsxs("button", {
            onClick: () => h("flashcards", o),
            style: p("flashcards"),
            "aria-label": "Open flashcards",
            children: [ n.jsx(U, {
                size: 24,
                strokeWidth: 1.5
            }), n.jsx("span", {
                children: "Flashcards"
            }) ]
        }), a && n.jsxs("button", {
            onClick: () => h("bookmark", a),
            style: p("bookmark"),
            "aria-label": s ? "Remove bookmark" : "Add bookmark",
            children: [ n.jsx(G, {
                size: 24,
                strokeWidth: 1.5,
                fill: s ? "currentColor" : "none",
                style: {
                    color: s ? "var(--reader-accent-primary)" : "inherit"
                }
            }), n.jsx("span", {
                style: {
                    color: s ? "var(--reader-accent-primary)" : "inherit"
                },
                children: s ? "Saved" : "Bookmark"
            }) ]
        }), i && n.jsxs("button", {
            onClick: () => h("notes", i),
            style: p("notes"),
            "aria-label": "Notes",
            children: [ n.jsx(V, {
                size: 24,
                strokeWidth: 1.5
            }), n.jsx("span", {
                children: "Notes"
            }) ]
        }), l && n.jsxs("button", {
            onClick: () => h("summary", l),
            style: p("summary"),
            "aria-label": "Summary",
            children: [ n.jsx(Y, {
                size: 24,
                strokeWidth: 1.5
            }), n.jsx("span", {
                children: "Summary"
            }) ]
        }) ]
    });
}

// ----------------------------------------------------------------
// HighlightService — text highlight persistence & rendering
// ----------------------------------------------------------------
const ARTICLE_HIGHLIGHTS_PREFIX = "article_highlights_", articleHighlightsStore = new class {
    constructor() {
        t(this, "cache", new Map);
    }
    getHighlights(e) {
        if (this.cache.has(e)) return this.cache.get(e) || [];
        try {
            const t = De.getItem(`${ARTICLE_HIGHLIGHTS_PREFIX}${e}`);
            if (t) {
                const r = JSON.parse(t);
                return this.cache.set(e, r), Se.debug("Loaded highlights from storage", {
                    articleId: e,
                    count: r.length
                }, "HighlightService"), r;
            }
        } catch (t) {
            Se.error("Failed to load highlights", t, "HighlightService");
        }
        return [];
    }
    saveHighlight(e) {
        const t = (new Date).toISOString(), r = {
            ...e,
            createdAt: t,
            updatedAt: t
        }, n = this.getHighlights(e.articleId);
        return n.push(r), this.persistHighlights(e.articleId, n), Se.debug("Saved highlight", {
            articleId: e.articleId,
            id: e.id
        }, "HighlightService"), r;
    }
    removeHighlight(e, t) {
        const r = this.getHighlights(e), n = r.filter(e => e.id !== t);
        return n.length !== r.length && (this.persistHighlights(e, n), Se.debug("Removed highlight", {
            articleId: e,
            highlightId: t
        }, "HighlightService"), !0);
    }
    updateHighlight(e, t, r) {
        const n = this.getHighlights(e), o = n.findIndex(e => e.id === t);
        return -1 === o ? null : (n[o] = {
            ...n[o],
            ...r,
            updatedAt: (new Date).toISOString()
        }, this.persistHighlights(e, n), n[o]);
    }
    clearHighlights(e) {
        this.cache.delete(e), De.removeItem(`${ARTICLE_HIGHLIGHTS_PREFIX}${e}`),
        Se.debug("Cleared all highlights", {
            articleId: e
        }, "HighlightService");
    }
    checkOverlap(e, t, r, n, o) {
        return this.getHighlights(e).filter(e => e.sectionId === t && (e.subsectionId === o && !(n <= e.startOffset || e.endOffset <= r)));
    }
    createTextAnchor(e, t, r) {
        return {
            prefix: e.substring(Math.max(0, t - 20), t),
            suffix: e.substring(r, Math.min(e.length, r + 20)),
            exactText: e.substring(t, r)
        };
    }
    findByTextAnchor(e, t) {
        if (!t) return null;
        const r = e.indexOf(t.exactText);
        if (-1 !== r) {
            const n = e.substring(Math.max(0, r - 20), r), o = e.substring(r + t.exactText.length, Math.min(e.length, r + t.exactText.length + 20));
            if (this.fuzzyMatch(n, t.prefix) && this.fuzzyMatch(o, t.suffix)) return {
                startOffset: r,
                endOffset: r + t.exactText.length
            };
        }
        const n = t.prefix + t.exactText + t.suffix, o = e.indexOf(n);
        if (-1 !== o) {
            const e = o + t.prefix.length;
            return {
                startOffset: e,
                endOffset: e + t.exactText.length
            };
        }
        return null;
    }
    fuzzyMatch(e, t) {
        if (!e || !t) return !0;
        if (e === t) return !0;
        const r = e.length > t.length ? e : t, n = e.length > t.length ? t : e;
        if (0 === r.length) return !0;
        let o = 0;
        for (let a = 0; a < n.length; a++) r.includes(n[a]) && o++;
        return o / n.length > .7;
    }
    exportHighlights(e) {
        const t = this.getHighlights(e);
        return JSON.stringify(t, null, 2);
    }
    importHighlights(e, t, r = !0) {
        try {
            const n = JSON.parse(t);
            if (r) {
                const t = this.getHighlights(e), r = new Set(t.map(e => e.id)), o = n.filter(e => !r.has(e.id));
                return this.persistHighlights(e, [ ...t, ...o ]), o.length;
            }
            return this.persistHighlights(e, n), n.length;
        } catch (n) {
            return Se.error("Failed to import highlights", n, "HighlightService"), 0;
        }
    }
    getAllArticleIds() {
        const e = Object.keys(Ud.snapshot("highlights", ARTICLE_HIGHLIGHTS_PREFIX));
        return e.map((e) => e.replace(ARTICLE_HIGHLIGHTS_PREFIX, ""));
    }
    getTotalCount() {
        return this.getAllArticleIds().reduce((e, t) => e + this.getHighlights(t).length, 0);
    }
    persistHighlights(e, t) {
        try {
            De.setItem(`${ARTICLE_HIGHLIGHTS_PREFIX}${e}`, JSON.stringify(t)), this.cache.set(e, t);
        } catch (r) {
            if (Se.error("Failed to persist highlights", r, "HighlightService"), r instanceof DOMException && "QuotaExceededError" === r.name) {
                Se.warn("HighlightService", "Storage quota exceeded, clearing old highlights"), 
                this.clearOldHighlights();
                try {
                    De.setItem(`${ARTICLE_HIGHLIGHTS_PREFIX}${e}`, JSON.stringify(t)), this.cache.set(e, t);
                } catch {
                    Se.error("Failed to persist highlights after cleanup", r, "HighlightService");
                }
            }
        }
    }
    clearOldHighlights() {
        const e = [];
        for (const r of this.getAllArticleIds()) {
            const t = this.getHighlights(r);
            if (t.length > 0) {
                const n = t.reduce((e, t) => {
                    const r = new Date(t.createdAt);
                    return r < e ? r : e;
                }, new Date);
                e.push({
                    articleId: r,
                    oldestDate: n
                });
            }
        }
        e.sort((e, t) => e.oldestDate.getTime() - t.oldestDate.getTime());
        const t = Math.max(1, Math.floor(.2 * e.length));
        for (let r = 0; r < t; r++) this.clearHighlights(e[r].articleId);
    }
}, tr = new Set([ "medscape.com", "mayoclinic.org", "webmd.com", "nih.gov", "ncbi.nlm.nih.gov", "pubmed.ncbi.nlm.nih.gov", "who.int", "cdc.gov", "fda.gov", "nejm.org", "thelancet.com", "bmj.com", "jamanetwork.com", "nature.com", "cell.com", "springer.com", "wiley.com", "elsevier.com", "sciencedirect.com", "khanacademy.org", "osmosis.org", "lecturio.com", "amboss.com", "ama-assn.org", "aafp.org", "acc.org", "heart.org", "cancer.org", "diabetes.org", "drugs.com", "rxlist.com", "epocrates.com", "radiopaedia.org", "pathologyoutlines.com", "wikipedia.org", "google.com", "scholar.google.com" ]), rr = new Set([]);

const HIGHLIGHT_COLOR_PRESETS = [ {
    id: "yellow",
    color: "#fff59d",
    name: "Yellow",
    textColor: "#000000"
}, {
    id: "green",
    color: "#a5d6a7",
    name: "Green",
    textColor: "#000000"
}, {
    id: "blue",
    color: "#90caf9",
    name: "Blue",
    textColor: "#000000"
}, {
    id: "orange",
    color: "#ffab91",
    name: "Orange",
    textColor: "#000000"
}, {
    id: "purple",
    color: "#ce93d8",
    name: "Purple",
    textColor: "#000000"
}, {
    id: "pink",
    color: "#f8bbd0",
    name: "Pink",
    textColor: "#000000"
}, {
    id: "red",
    color: "#ef9a9a",
    name: "Red",
    textColor: "#000000"
} ];

// ----------------------------------------------------------------
// HighlightMenu — floating toolbar for text highlights
// ----------------------------------------------------------------
function SelectionToolbar({position: e, selectedText: t, onHighlight: onHighlight, onAddToFlashcard: o, onAddToNotebook: a, onClose: s, settings: i}) {
    const l = i.multicolorHighlighting, c = i.addToFlashcard, d = i.addToNotebook, u = Math.max(8, e.y);
    // The toolbar is centred with translateX(-50%). Clamp its anchor to its
    // measured half-width so the first (default Yellow) colour button never
    // lands off-screen for selections near the left edge — Lexi's article
    // column sits right beside the TOC, where this happened every time.
    const toolbarRef = r.useRef(null);
    const [mmLeft, setMmLeft] = r.useState(() => Math.max(16, Math.min(e.x, "undefined" != typeof window ? window.innerWidth - 16 : e.x)));
    r.useLayoutEffect(() => {
        const el = toolbarRef.current;
        if (!el || "undefined" == typeof window) return;
        const half = (el.offsetWidth || 320) / 2;
        const lo = half + 8;
        const hi = Math.max(lo, window.innerWidth - half - 8);
        setMmLeft(Math.max(lo, Math.min(e.x, hi)));
    }, [ e.x, l, c, d, i ]);
    const defaultColor = i && i.defaultHighlighter || "#fff59d";
    const toolbarLayout = readHighlightToolbarLayout();
    // Most-recently used colours first. The row keeps every preset, but the
    // slide layout only shows five at a time (see mm-ui-legacy.css).
    const orderedColorPresets = (() => {
        const recent = readHighlightRecentColors(), seen = new Set, ordered = [];
        for (const c of recent) {
            const preset = HIGHLIGHT_COLOR_PRESETS.find(p => p.color.toLowerCase() === String(c).toLowerCase());
            if (preset && !seen.has(preset.color)) {
                seen.add(preset.color), ordered.push(preset);
            }
        }
        for (const preset of HIGHLIGHT_COLOR_PRESETS) {
            if (!seen.has(preset.color)) ordered.push(preset);
        }
        return ordered;
    })();
    const chooseColor = color => {
        recordHighlightColor(color), onHighlight(color);
    };
    // Keyboard path: the read-only caret asks for the user's default colour
    // through this event, and Enter/Esc work on any selection even when the
    // caret is off (keyboard-only selection is useful on its own).
    r.useEffect(() => {
        const onDefaultHighlight = event => {
            if (event.detail) event.detail.handled = true;
            chooseColor(defaultColor);
        };
        return window.addEventListener("mm:default-highlight", onDefaultHighlight), () => window.removeEventListener("mm:default-highlight", onDefaultHighlight);
    }, [ r, defaultColor ]), r.useEffect(() => {
        const onKey = event => {
            if (event.defaultPrevented || event.isComposing) return;
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            const active = document.activeElement;
            if (active && active !== document.body && "function" == typeof active.closest && active.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])") ) return;
            if ("Enter" === event.key) {
                const selection = window.getSelection();
                if (!selection || 0 === selection.rangeCount || selection.isCollapsed) return;
                event.preventDefault(), event.stopImmediatePropagation(), chooseColor(defaultColor);
            } else if ("Escape" === event.key) {
                event.preventDefault(), event.stopImmediatePropagation(), s();
            }
        };
        return window.addEventListener("keydown", onKey, true), () => window.removeEventListener("keydown", onKey, true);
    }, [ r, s, defaultColor ]), r.useEffect(() => {
        const onPointerDown = event => {
            const el = toolbarRef.current;
            if (el && event.target instanceof Node && el.contains(event.target)) return;
            s();
        };
        return document.addEventListener("mousedown", onPointerDown, true), document.addEventListener("touchstart", onPointerDown, true), () => {
            document.removeEventListener("mousedown", onPointerDown, true), document.removeEventListener("touchstart", onPointerDown, true);
        };
    }, [ s ]);
    return n.jsx("div", {
        ref: toolbarRef,
        className: "highlighting-toolbar fixed rounded-xl shadow-lg",
        onMouseDown: e => {
            e.preventDefault(), e.stopPropagation();
        },
        onTouchStart: e => {
            e.stopPropagation();
        },
        style: {
            left: `${mmLeft}px`,
            top: `${u}px`,
            transform: "translateX(-50%)",
            zIndex: 1e4,
            backgroundColor: "var(--modal-bg, var(--bg-secondary))",
            border: "1px solid var(--border-color)",
            maxWidth: "calc(100vw - 32px)"
        },
        children: n.jsxs("div", {
            className: "mm-highlight-toolbar-row flex items-center gap-1 p-2",
            children: [ n.jsxs("div", {
                className: `mm-highlight-swatches ${toolbarLayout === HIGHLIGHT_TOOLBAR_LAYOUT.WRAP ? "mm-highlight-swatches--wrap" : "mm-highlight-swatches--slide"}`,
                children: [ l && n.jsx(n.Fragment, {
                    children: orderedColorPresets.map(({color: e, name: t}) => n.jsx("button", {
                        onClick: () => chooseColor(e),
                        className: "mm-highlight-swatch w-8 h-8 rounded-full border-2 transition-all hover:scale-110 active:scale-95",
                        style: {
                            backgroundColor: e,
                            borderColor: "var(--border-color)"
                        },
                        title: t
                    }, e))
                }), !l && n.jsx("button", {
                    onClick: () => chooseColor(defaultColor),
                    className: "mm-highlight-swatch w-8 h-8 rounded-full border-2 transition-all hover:scale-110 active:scale-95",
                    style: {
                        backgroundColor: defaultColor,
                        borderColor: "var(--border-color)"
                    },
                    title: "Highlight",
                    "aria-label": "Highlight"
                }) ]
            }), n.jsx("div", {
                className: "mm-highlight-divider w-px h-6",
                style: {
                    backgroundColor: "var(--border-color)"
                }
            }), n.jsx("button", {
                onClick: () => {
                    navigator.clipboard.writeText(t).then(() => Ee.success("Copied"), () => Ee.error("Failed to copy"));
                    s();
                },
                className: "mm-highlight-action p-2 rounded-lg transition-colors hover:opacity-80",
                style: {
                    color: "var(--text-primary)"
                },
                title: "Copy to Clipboard",
                children: n.jsxs("svg", {
                    width: 18,
                    height: 18,
                    viewBox: "0 0 24 24",
                    fill: "none",
                    stroke: "currentColor",
                    strokeWidth: 2,
                    strokeLinecap: "round",
                    strokeLinejoin: "round",
                    children: [n.jsx("rect", {
                        x: 9,
                        y: 9,
                        width: 13,
                        height: 13,
                        rx: 2,
                        ry: 2
                    }), n.jsx("path", {
                        d: "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"
                    })]
                })
            }), c && n.jsx("button", {
                onClick: o,
                className: "mm-highlight-action p-2 rounded-lg transition-colors hover:opacity-80",
                style: {
                    color: "var(--text-primary)"
                },
                title: "Add to Flashcard",
                children: n.jsx(K, {
                    size: 18
                })
            }), d && n.jsx("button", {
                onClick: a,
                className: "mm-highlight-action p-2 rounded-lg transition-colors hover:opacity-80",
                style: {
                    color: "var(--text-primary)"
                },
                title: "Add to Notebook",
                children: n.jsx(Y, {
                    size: 18
                })
            }) ]
        })
    });
}

HIGHLIGHT_COLOR_PRESETS[0].color;

const INLINE_BLOCK_TYPES = new Set([ "topic", "graphic", "image", "table", "drug", "drugInfo", "section", "reference", "abstract", "video", "calculator", "external" ]);

function collapseBoldParagraphs(e) {
    return e ? e.replace(/<(p|div)\b[^>]*>\s*<(strong|b)\b[^>]*>([\s\S]*?)<\/\2>((?:[\s\u00A0:.-]|(?:\([A-Za-z0-9\s-]+\)))*)<\/\1>/gi, (e, t, r, n, o) => n.length > 100 ? e : `<h3>${n}${o || ""}</h3>`) : e;
}

function probeCollapsibleSections(html) {
    if (!html || "string" != typeof html || "undefined" == typeof document) return !1;
    try {
        const root = document.createElement("div");
        root.innerHTML = html;
        const sections = Array.from(root.querySelectorAll("section")).filter(sec => !/\bheader\b/i.test(sec.className) && sec.querySelector("h2, h3"));
        if (sections.length >= 2) return !0;
        // Fallback: flat h2/h3 sequence in a single container (same structure
        // prepareSectionHtml wraps) counts as collapsible headings.
        const container = 1 === root.children.length ? root.children[0] : root;
        const topHeadings = Array.from(container.children || container.childNodes).filter(n => n.nodeType === 1 && /^(H2|H3)$/.test(n.tagName));
        return topHeadings.length >= 2;
    } catch {
        return !1;
    }
}

function applyInlineImageGroups(root) {
    if (!root || !root.querySelectorAll) return;
    // Structural default: span[data-type="image"] (DOM attribute contract).
    root.querySelectorAll("p").forEach(p => {
        const images = Array.from(p.querySelectorAll('span[data-type="image"]'));
        if (0 === images.length) return;
        const text = (p.textContent || "").trim();
        if (!(images.length > 1 || 0 === text.length)) return;
        const wrapper = document.createElement("div");
        wrapper.className = "mm-inline-group-row";
        const track = document.createElement("div");
        track.className = "mm-inline-group-track";
        wrapper.appendChild(track);
        images.forEach(img => {
            img.classList.add("mm-inline-group-card");
            const t = img.querySelector("img"), title = t?.getAttribute("title")?.trim();
            title && img.setAttribute("data-render-title", title);
            track.appendChild(img);
        });
        Array.from(p.querySelectorAll("span, div")).reverse().forEach(el => {
            el.querySelector("img, video, table, ul, ol") || 0 === (el.textContent || "").trim().length && el.remove();
        });
        0 !== (p.textContent || "").trim().length ? p.insertAdjacentElement("afterend", wrapper) : p.parentNode?.replaceChild(wrapper, p);
    });
}

// ----------------------------------------------------------------
// ArticleContent — article rendering & highlight integration
// ----------------------------------------------------------------
function ArticleReaderPane({article: article, isHighlightsVisible: isHighlightsVisible, settings: settings, onAddToFlashcard: onAddToFlashcard, onAddToNotebook: onAddToNotebook, databaseConfig: databaseConfig, onArticleSelect: onArticleSelect, readerProfile: readerProfile = null, sectionsCollapsed: sectionsCollapsed = !1, sectionCollapseAvailable: sectionCollapseAvailable = !1, markupState: markupState = {}, onSectionProbe: onSectionProbe, navItems: navItems, activeNavId: activeNavId, onNavJump: onNavJump}) {
    const [showSelectionToolbar, setShowSelectionToolbar] = r.useState(!1), [toolbarPosition, setToolbarPosition] = r.useState({
        x: 0,
        y: 0
    }), [selectedText, setSelectedText] = r.useState(""), [appliedHighlights, setAppliedHighlights] = r.useState([]), [highlightsLoaded, setHighlightsLoaded] = r.useState(!1), [selectedRange, setSelectedRange] = r.useState(null), [zoomMediaSrc, setZoomMediaSrc] = r.useState(null), [mediaFilename, setMediaFilename] = r.useState(void 0), [mediaCaption, setMediaCaption] = r.useState(null), [graphicViewer, setGraphicViewer] = r.useState(null), [referenceCard, setReferenceCard] = r.useState(null), [graphicLoading, setGraphicLoading] = r.useState(!1), [bonusCard, setBonusCard] = r.useState(null), {isOpen: notebookOpen} = useNotebookStore(), pendingHighlightRef = r.useRef(null), toolbarOpenRef = r.useRef(!1), settingsRef = r.useRef(settings);
    // Formats are capabilities, not publishers (reader-capabilities.js).
    const readerCaps = r.useMemo(() => resolveReaderCapabilities(databaseConfig), [ databaseConfig ]);
    r.useEffect(() => {
        settingsRef.current = settings;
    }, [ settings ]);
    const [navRailVisible, setNavRailVisible] = r.useState(true);
    const navHideTimerRef = r.useRef(null);
    const showNavRail = r.useCallback(() => {
        setNavRailVisible(true);
        if (navHideTimerRef.current) clearTimeout(navHideTimerRef.current);
        navHideTimerRef.current = setTimeout(() => setNavRailVisible(false), 1600);
    }, []);
    r.useEffect(() => () => { if (navHideTimerRef.current) clearTimeout(navHideTimerRef.current); }, []);
    r.useEffect(() => {
        if (navItems && navItems.length > 1) showNavRail();
        else setNavRailVisible(false);
    }, [ article && article.id, navItems ? navItems.length : 0, showNavRail ]);
    const justSelectedRef = r.useRef(!1), objectUrlTracker = r.useRef([]), contentRootRef = r.useRef(null), localImagePlaceholder = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", {isMobile: isMobile, enforceViewport: enforceViewport} = Ue({
        enforceViewport: !0,
        componentName: "ArticleContent"
    });
    r.useEffect(() => {
        (() => {
            const t = articleHighlightsStore.getHighlights(article.id).map(e => ({
                id: e.id,
                sectionId: e.sectionId,
                subsectionId: e.subsectionId,
                startOffset: e.startOffset,
                endOffset: e.endOffset,
                color: e.color,
                text: e.text
            }));
            setAppliedHighlights(t), setHighlightsLoaded(!0);
        })();
    }, [ article.id ]);
    const syncHighlights = r.useCallback(t => {
        if (!highlightsLoaded) return;
        const r = articleHighlightsStore.getHighlights(article.id), n = new Set(r.map(e => e.id)), o = new Set(t.map(e => e.id));
        for (const a of n) o.has(a) || articleHighlightsStore.removeHighlight(article.id, a);
        for (const a of t) if (!n.has(a.id)) {
            const t = article.sections.find(e => e.id === a.sectionId);
            let r = "";
            if (a.subsectionId && t?.subsections) {
                const e = t.subsections.find(e => e.id === a.subsectionId);
                e && (r = e.content);
            } else t?.content && (r = t.content);
            const n = document.createElement("div");
            n.innerHTML = r;
            const o = n.textContent || "", s = articleHighlightsStore.createTextAnchor(o, a.startOffset, a.endOffset);
            articleHighlightsStore.saveHighlight({
                id: a.id,
                articleId: article.id,
                sectionId: a.sectionId,
                subsectionId: a.subsectionId,
                startOffset: a.startOffset,
                endOffset: a.endOffset,
                color: a.color,
                text: a.text,
                textAnchor: s
            });
        }
    }, [ article.id, article.sections, highlightsLoaded ]);
    r.useEffect(() => {
        highlightsLoaded && syncHighlights(appliedHighlights);
    }, [ appliedHighlights, syncHighlights, highlightsLoaded ]), r.useEffect(() => {
        isMobile && enforceViewport();
    }, [ article.id, isMobile, enforceViewport ]), r.useEffect(() => {
        notebookOpen && (setShowSelectionToolbar(!1), setSelectedRange(null), window.getSelection()?.removeAllRanges());
    }, [ notebookOpen ]), r.useEffect(() => {
        if (!highlightsLoaded) return;
        const e = document.querySelector(".article-content-area");
        if (e && (e.querySelectorAll("mark[data-highlight]").forEach(e => {
            const t = e.parentNode;
            if (t) {
                for (;e.firstChild; ) t.insertBefore(e.firstChild, e);
                t.removeChild(e), t.normalize();
            }
        }), isHighlightsVisible && 0 !== appliedHighlights.length)) for (const t of appliedHighlights) try {
            const e = t.subsectionId || t.sectionId, r = document.getElementById(e);
            if (!r) continue;
            const n = t.text;
            if (!n) continue;
            const o = document.createTreeWalker(r, NodeFilter.SHOW_TEXT, null), a = [];
            let s, i = 0;
            for (;s = o.nextNode(); ) {
                const e = s.parentElement;
                if (e && ("MARK" === e.tagName || "SCRIPT" === e.tagName || "STYLE" === e.tagName)) continue;
                const t = s.textContent?.length || 0;
                t > 0 && (a.push({
                    node: s,
                    globalStart: i
                }), i += t);
            }
            const l = e => {
                const t = document.createElement("mark");
                return t.style.backgroundColor = e.color, t.style.color = "#000000", t.style.fontWeight = "inherit", 
                t.style.padding = "2px 0", t.style.borderRadius = "2px", t.style.cursor = "pointer", 
                t.setAttribute("data-highlight", "true"), t.setAttribute("data-highlight-id", e.id), 
                t.setAttribute("data-color", e.color), t.title = "Click to remove highlight", t;
            }, c = (e, t) => {
                let r = null, n = 0, o = null, s = 0;
                for (const {node: i, globalStart: l} of a) {
                    const a = l + (i.textContent?.length || 0);
                    !r && e >= l && e < a && (r = i, n = e - l), t > l && t <= a && (o = i, s = t - l);
                }
                return {
                    startNode: r,
                    startLocalOffset: n,
                    endNode: o,
                    endLocalOffset: s
                };
            }, d = (e, t) => {
                const r = l(t);
                const blockOf = n => { const el = n.nodeType === 1 ? n : n.parentElement; return el?.closest?.("p,li,h1,h2,h3,h4,h5,h6,td,th,blockquote,dt,dd,pre") || null; };
                const crossBlock = blockOf(e.startContainer) !== blockOf(e.endContainer);
                try {
                    return e.surroundContents(r), !0;
                } catch {
                    if (!crossBlock) try {
                        const t = e.extractContents();
                        return r.appendChild(t), e.insertNode(r), !0;
                    } catch {}
                    // Cross-block (or extractContents failed): wrap each text-node slice.
                    try {
                        const s0 = t.startOffset, e0 = t.endOffset, hits = [];
                        for (const {node, globalStart} of a) {
                            const len = node.textContent?.length || 0, gEnd = globalStart + len;
                            if (e0 <= globalStart || s0 >= gEnd) continue;
                            hits.push({ node, start: Math.max(0, s0 - globalStart), end: Math.min(len, e0 - globalStart) });
                        }
                        for (let k = hits.length - 1; k >= 0; k--) {
                            const h = hits[k];
                            let target = h.node;
                            if (h.start > 0) target = target.splitText(h.start);
                            const sliceLen = h.end - h.start;
                            if (sliceLen < (target.textContent?.length || 0)) target.splitText(sliceLen);
                            const mk = l(t);
                            target.parentNode.insertBefore(mk, target);
                            mk.appendChild(target);
                        }
                        return hits.length > 0;
                    } catch { return !1; }
                }
            };
            let m = !1;
            if (t.startOffset >= 0 && t.endOffset > t.startOffset) {
                const e = t.startOffset, r = t.endOffset, {startNode: o, startLocalOffset: a, endNode: s, endLocalOffset: i} = c(e, r);
                if (o && s) {
                    const e = document.createRange();
                    e.setStart(o, a), e.setEnd(s, i);
                    const r = e.toString();
                    r !== n && r.trim() !== n.trim() || (m = d(e, t));
                }
            }
            if (!m) {
                const e = a.map(e => e.node.textContent || "").join(""), r = [];
                let o = 0;
                for (;-1 !== (o = e.indexOf(n, o)); ) r.push(o), o++;
                let s = r[0] ?? -1;
                if (r.length > 1 && t.startOffset >= 0) {
                    let e = 1 / 0;
                    for (const n of r) {
                        const r = Math.abs(n - t.startOffset);
                        r < e && (e = r, s = n);
                    }
                }
                if (s >= 0) {
                    const e = s + n.length, {startNode: r, startLocalOffset: o, endNode: a, endLocalOffset: i} = c(s, e);
                    if (r && a) {
                        const e = document.createRange();
                        e.setStart(r, o), e.setEnd(a, i), m = d(e, t);
                    }
                }
            }
        } catch (r) {}
    }, [ appliedHighlights, isHighlightsVisible, highlightsLoaded, article.id ]), r.useEffect(() => {
        isMobile && enforceViewport();
    }, [ appliedHighlights, isMobile, enforceViewport ]), r.useEffect(() => {
        pendingHighlightRef.current = selectedRange;
    }, [ selectedRange ]), r.useEffect(() => {
        toolbarOpenRef.current = showSelectionToolbar;
    }, [ showSelectionToolbar ]), r.useEffect(() => {
        const e = e => {
            const t = e.target;
            if ("A" === t.tagName || t.closest("a") || "IMG" === t.tagName) return;
            const r = t.closest("mark[data-highlight]") || (t.classList.contains("highlighted-text") ? t : null);
            if (r) {
                const t = r.getAttribute("data-highlight-id");
                t && (setAppliedHighlights(e => e.filter(e => e.id !== t)), e.stopPropagation());
            }
        }, t = document.querySelector(".article-content-area");
        if (t) return t.addEventListener("click", e), () => {
            t.removeEventListener("click", e);
        };
    }, [ appliedHighlights ]), r.useEffect(() => {
        const e = () => {
            setTimeout(() => {
                const e = window.getSelection(), t = e?.toString().trim();
                if (t && t.length > 0 && e.rangeCount > 0) {
                    const r = e.getRangeAt(0), n = document.querySelector(".article-content-area"), o = n?.contains(r.commonAncestorContainer);
                    if (o) {
                        const e = r.getBoundingClientRect();
                        let o = r.startContainer.nodeType === Node.TEXT_NODE ? r.startContainer.parentElement : r.startContainer, a = "", s = "", i = !1;
                        for (;o && o !== n; ) {
                            if ("SECTION" === o.tagName && o.id && (a = o.id, i = !0), i && "DIV" === o.tagName && o.id && !s) {
                                const e = o.parentElement;
                                e && "DIV" === e.tagName && "SECTION" === e.parentElement?.tagName && (s = o.id);
                            }
                            o = o.parentElement;
                        }
                        if (!a && r.commonAncestorContainer) {
                            const e = r.commonAncestorContainer.nodeType === Node.TEXT_NODE ? r.commonAncestorContainer.parentElement : r.commonAncestorContainer, t = e?.closest("section");
                            t?.id && (a = t.id);
                        }
                        if (s && !a && (s = ""), setSelectedRange({
                            startContainer: r.startContainer,
                            startOffset: r.startOffset,
                            endContainer: r.endContainer,
                            endOffset: r.endOffset,
                            text: t,
                            sectionId: a,
                            subsectionId: s
                        }), settingsRef.current.autoHighlight) return;
                        setSelectedText(t);
                        const l = e.left + e.width / 2, c = e.bottom + 10;
                        setToolbarPosition({
                            x: l,
                            y: c
                        }), setShowSelectionToolbar(!0);
                    }
                } else {
                    if (toolbarOpenRef.current && pendingHighlightRef.current) return;
                    setShowSelectionToolbar(!1), setSelectedRange(null);
                }
            }, 100);
        }, t = () => {
            settingsRef.current.autoHighlight && setTimeout(() => {
                const e = window.getSelection(), t = e?.toString().trim();
                if (!t || 0 === t.length) return;
                const r = document.querySelector(".article-content-area");
                if (!e?.rangeCount || !r) return;
                const n = e.getRangeAt(0);
                r.contains(n.commonAncestorContainer) && pendingHighlightRef.current && (justSelectedRef.current = !0, setSelectedRange({
                    ...pendingHighlightRef.current
                }));
            }, 10);
        };
        return document.addEventListener("selectionchange", e), document.addEventListener("mouseup", t), 
        () => {
            document.removeEventListener("selectionchange", e), document.removeEventListener("mouseup", t);
        };
    }, []), r.useEffect(() => {
        const e = (e, t) => {
            const r = function(e) {
                const t = function(e) {
                    try {
                        return new URL(e).hostname.toLowerCase().replace(/^www\./, "");
                    } catch {
                        return null;
                    }
                }(e);
                return t ? rr.has(t) ? (Se.warn("DomainAllowlist", `Blocked domain access attempt: ${t}`), 
                {
                    isAllowed: !1,
                    isTrusted: !1,
                    isBlocked: !0,
                    domain: t,
                    reason: "This domain has been blocked for security reasons"
                }) : function(e) {
                    if (tr.has(e)) return !0;
                    for (const t of tr) if (e.endsWith("." + t)) return !0;
                    return !1;
                }(t) ? {
                    isAllowed: !0,
                    isTrusted: !0,
                    isBlocked: !1,
                    domain: t
                } : (Se.debug("Opening untrusted domain", {
                    domain: t
                }, "DomainAllowlist"), {
                    isAllowed: !0,
                    isTrusted: !1,
                    isBlocked: !1,
                    domain: t,
                    reason: "This link goes to an external website that is not in our trusted list"
                }) : {
                    isAllowed: !1,
                    isTrusted: !1,
                    isBlocked: !0,
                    domain: "",
                    reason: "Invalid URL format"
                };
            }(e);
            if (r.isBlocked) return Ee.error("Link blocked", {
                description: r.reason || "This link has been blocked for security reasons.",
                duration: 4e3
            }), void Se.warn("ArticleContent", `Blocked external link: ${e}`);
            window.open(e, "_blank", "noopener,noreferrer"), Ee.info("Opened in external browser", {
                description: `${t} was opened in your default browser.`,
                duration: 3e3
            });
        }, t = e => {
            if (sectionsCollapsed) {
                const expanded = !e.classList.contains("mm-section-expanded");
                e.classList.toggle("mm-section-expanded", expanded), e.classList.remove("mm-section-user-collapsed");
                const h = e.querySelector(".mm-section-heading-block, .mm-section-heading");
                h?.setAttribute("aria-expanded", expanded ? "true" : "false");
            } else {
                const collapsed = !e.classList.contains("mm-section-user-collapsed");
                e.classList.toggle("mm-section-user-collapsed", collapsed), e.classList.remove("mm-section-expanded");
                const h = e.querySelector(".mm-section-heading-block, .mm-section-heading");
                h?.setAttribute("aria-expanded", collapsed ? "false" : "true");
            }
        }, r = r => {
            const n = r.target, o = window.getSelection(), a = o && o.toString().trim().length > 0, s = n.closest(".mm-section-heading, .mm-section-heading-block");
            if (sectionCollapseAvailable && s) {
                const e = s.closest(".mm-collapsible-section");
                if (e) return r.preventDefault(), r.stopPropagation(), void t(e);
            }
            // Rich inline blocks are recognized by the block itself: the content is
            // the capability, so no format flag or publisher identity is needed.
            const m = n.closest('span[data-type="video"]');
            if (m && !a) {
                r.preventDefault(), r.stopPropagation();
                const {url: t, title: n} = (e => {
                    const t = e.querySelector("img"), r = t?.getAttribute("video-title") || t?.getAttribute("title") || "AMBOSS video", n = e.getAttribute("data-host"), o = e.getAttribute("data-key"), a = t?.getAttribute("miamed-video") || e.getAttribute("miamed-video");
                    if ("youtube" === n && o) return {
                        url: `https://www.youtube.com/watch?v=${o}`,
                        title: r
                    };
                    if (a) try {
                        const e = new URL(a);
                        if (e.hostname.includes("youtube-nocookie.com")) {
                            const t = e.pathname.split("/").filter(Boolean).pop();
                            if (t) return {
                                url: `https://www.youtube.com/watch?v=${t}`,
                                title: r
                            };
                        }
                        return {
                            url: e.toString(),
                            title: r
                        };
                    } catch {
                        return {
                            url: a,
                            title: r
                        };
                    }
                    return {
                        url: null,
                        title: r
                    };
                })(m);
                return void (t ? e(t, n) : Ee.info("Video unavailable", {
                    description: "This AMBOSS video link is not available in the current article data.",
                    duration: 3e3
                }));
            }
            if ("IMG" === n.tagName) {
                const e = n.src;
                if (setMediaFilename(void 0), n.closest('span[data-type="image"]')) {
                    const e = e => {
                        if (!e) return "";
                        try {
                            return (new TextDecoder).decode(base64ToBytes(e));
                        } catch {
                            return "";
                        }
                    }, t = n.closest('span[data-type="image"]');
                    if (t) {
                        const r = e(t.getAttribute("data-title")), n = e(t.getAttribute("data-description")), o = [ e(t.getAttribute("data-author")), e(t.getAttribute("data-copyright")) ].filter(Boolean).join(" · ");
                        setMediaCaption(r || n || o ? {
                            title: r,
                            desc: n,
                            meta: o
                        } : null);
                    } else setMediaCaption(null);
                } else setMediaCaption(null);
                return setZoomMediaSrc(e), r.stopPropagation(), void r.preventDefault();
            }
            if ("VIDEO" === n.tagName || n.closest("video")) {
                const e = "VIDEO" === n.tagName ? n : n.closest("video");
                if (e) {
                    const t = e.src || e.querySelector("source")?.src;
                    if (t) return setMediaFilename(e.dataset.filename), setZoomMediaSrc(t), r.stopPropagation(), void r.preventDefault();
                }
            }
            const u = n.closest('span[data-type="link"]');
            if (u && !a) {
                r.preventDefault(), r.stopPropagation();
                const e = u.getAttribute("data-learningcard-id"), t = u.getAttribute("data-section-id"), n = u.getAttribute("data-title"), o = n ? (() => {
                    try {
                        return (new TextDecoder).decode(base64ToBytes(n));
                    } catch {
                        return n || "related topic";
                    }
                })() : "related topic";
                if (e && onArticleSelect && databaseConfig) {
                    const r = u.getAttribute("data-anker"), n = (e, t = 400) => {
                        e && setTimeout(() => {
                            const t = document.getElementById(e);
                            if (t) {
                                const e = document.querySelector("main.article-reader-container.overflow-y-auto") || t.closest(".overflow-y-auto");
                                if (e) {
                                    const r = e.getBoundingClientRect().top, n = t.getBoundingClientRect().top;
                                    e.scrollTo({
                                        top: e.scrollTop + (n - r) - 100,
                                        behavior: "smooth"
                                    });
                                } else t.scrollIntoView({
                                    behavior: "smooth",
                                    block: "start"
                                });
                            }
                        }, t);
                    };
                    if (r && document.getElementById(r)) return void n(r, 50);
                    readerService.findTocEntryByDocPath(databaseConfig, e).then(e => {
                        null != e ? (onArticleSelect(String(e)), n(r || t)) : Ee.info(`Opening: ${o}`, {
                            description: "Article not found in database.",
                            duration: 3e3
                        });
                    }).catch(() => {
                        Ee.info(`Opening: ${o}`, {
                            description: "Could not navigate to that article.",
                            duration: 3e3
                        });
                    });
                } else e && Ee.info(`Link: ${o}`, {
                    duration: 2e3
                });
                return;
            }
            const h = n.closest('span[data-type="bonus"]');
            if (h && !a) {
                r.preventDefault(), r.stopPropagation();
                const e = h.getAttribute("data-content");
                if (e) try {
                    const r = (new TextDecoder).decode(base64ToBytes(e)), n = h.getBoundingClientRect();
                    setBonusCard({
                        content: r,
                        x: n.left + n.width / 2,
                        y: n.bottom + window.scrollY
                    });
                } catch {}
                return;
            }
            const p = n.closest("a");
            if (p && !a) {
                const t = p.getAttribute("href");
                if (!t) return;
                const n = p.getAttribute("data-app-action");
                if (n) {
                    r.preventDefault(), r.stopPropagation();
                    try {
                        const t = n.replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">"), r = JSON.parse(t), o = r.meta || {}, a = r.data?.[0] || {}, s = o.assetType || a.type, c = o.section || a.section;
                        if (s && !INLINE_BLOCK_TYPES.has(s)) return Se.warn("ArticleContent", `Unknown asset type rejected: ${s}`), 
                        void Ee.error("Action blocked", {
                            description: "This action type is not supported.",
                            duration: 3e3
                        });
                        const d = e => "string" != typeof e ? "" : e.replace(/[<>]/g, "").substring(0, 500);
                        if ("graphic" === s) {
                            const e = a.id, t = a.label || "figure", r = document.querySelector(`[data-graphic-id="${e}"]`);
                            if (r) {
                                const e = r.querySelector("img");
                                if (e) return void setZoomMediaSrc(e.src);
                            }
                            const _externalGraphic = readerCaps.has(READER_CAPABILITY.EXTERNAL_GRAPHICS); return _externalGraphic ? (setGraphicLoading(!0), void readerService.getExternalGraphic(databaseConfig, e).then(e => {
                                if (setGraphicLoading(!1), e) if (e.base64Image) {
                                    let t = e.title || "", r = "", n = "";
                                    if (e.imageHtml) {
                                        const t = (new DOMParser).parseFromString(e.imageHtml, "text/html"), o = t.querySelector(".graphic_lgnd"), a = t.querySelector(".graphic_reference");
                                        o && (r = o.innerHTML), a && (n = a.textContent || "");
                                    }
                                    setMediaCaption(t || r || n ? {
                                        title: t,
                                        desc: r,
                                        meta: n
                                    } : null), setZoomMediaSrc(`data:image/jpeg;base64,${e.base64Image}`);
                                } else e.imageHtml ? setGraphicViewer({
                                    title: e.title,
                                    content: e.imageHtml
                                }) : Ee.error(`Graphic ${t} not available`); else Ee.error(`Graphic ${t} not available`);
                            }).catch(() => {
                                setGraphicLoading(!1), Ee.error("Couldn't load graphic");
                            })) : void (databaseConfig ? (setGraphicLoading(!0), readerService.getGraphic(databaseConfig, e).then(r => {
                                setGraphicLoading(!1), r ? setGraphicViewer({
                                    title: String(r.title || t),
                                    content: r.content
                                }) : (Se.warn("ArticleContent", `Graphic not found in database: ${e}`), Ee.error("Figure not found", {
                                    description: `Graphic "${d(t)}" is not available in this database.`,
                                    duration: 4e3
                                }));
                            }).catch(e => {
                                setGraphicLoading(!1), Se.error("Error fetching graphic", e, "ArticleContent"), Ee.error("Couldn’t load figure", {
                                    description: Ge(e),
                                    duration: 4e3
                                });
                            })) : (Se.warn("ArticleContent", "No database config available for graphic fetching"), 
                            Ee.info("Figure viewer", {
                                description: `Looking for "${d(t)}". Scroll down to find images in the article.`,
                                duration: 3e3
                            })));
                        }
                        if (c && "topic" === s) {
                            const e = document.getElementById(c) ?? contentRootRef.current?.querySelector(`[id="${CSS.escape(c)}"]`) ?? contentRootRef.current?.querySelector(`[id="${c}"]`);
                            if (e) {
                                const t = document.querySelector("main.article-reader-container.overflow-y-auto") || document.querySelector(".article-reader-container.overflow-y-auto") || e.closest(".overflow-y-auto");
                                if (t) {
                                    const r = t.getBoundingClientRect().top, n = e.getBoundingClientRect().top, o = 100, a = t.scrollTop + (n - r) - o;
                                    t.scrollTo({
                                        top: Math.max(0, a),
                                        behavior: "smooth"
                                    });
                                } else e.scrollIntoView({
                                    behavior: "smooth",
                                    block: "start"
                                });
                                const r = e;
                                r.style.backgroundColor = "var(--accent-muted, rgba(59,130,246,0.15))", setTimeout(() => {
                                    r.style.backgroundColor = "";
                                }, 3e3);
                            } else {
                                const e = a.id;
                                e && onArticleSelect && databaseConfig ? onArticleSelect(String(e)) : Se.warn("ArticleContent", `Target section not found: ${c}`);
                            }
                            return;
                        }
                        if ("topic" === s && !c) {
                            const e = a.id, t = a.title || "related topic";
                            return void (onArticleSelect && databaseConfig ? onArticleSelect(String(e)) : (Se.warn("ArticleContent", "No onArticleSelect callback or databaseConfig available"), 
                            Ee.info(`Cross-reference: ${d(t)}`, {
                                description: "Navigation not available for this link.",
                                duration: 3e3
                            })));
                        }
                        if ("abstract" === s) {
                            const e = a.number;
                            if (e) {
                                const t = contentRootRef.current?.querySelector("#reference") ?? document.getElementById("reference");
                                if (t) {
                                    const r = t.querySelectorAll(":scope > li")[Number(e) - 1];
                                    if (r) {
                                        const t = r.textContent?.trim() || "";
                                        return void setReferenceCard({
                                            number: String(e),
                                            citation: t
                                        });
                                    }
                                }
                            }
                            return void Ee.info(`Reference [${a.number || a.id}]`, {
                                description: "Reference details are at the bottom of the article.",
                                duration: 3e3
                            });
                        }
                        if (("drug" === s || "drugInfo" === s) && a.id) {
                            const e = a.id, t = a.title || "drug information";
                            return void (onArticleSelect && databaseConfig ? onArticleSelect(String(e)) : Ee.info(`Drug reference: ${d(t)}`, {
                                description: "Navigation not available for this link.",
                                duration: 3e3
                            }));
                        }
                        if ("external" === s && a.url) {
                            const t = readerCaps.has(READER_CAPABILITY.EXTERNAL_REDIRECT_UNWRAP)
                                ? externalRedirectTarget(a.url)
                                : a.url;
                            return void e(t, d(a.label) || "External link");
                        }
                    } catch (g) {
                        Se.error("Failed to parse appAction data", g, "ArticleContent");
                    }
                    return;
                }
                const o = p.getAttribute("data-graphic-doc-id");
                if (o) {
                    r.preventDefault(), r.stopPropagation();
                    const e = document.getElementById(o);
                    if (e) {
                        const t = e.querySelector("table") ? null : e.querySelector("img");
                        if (t && t.src) return void setZoomMediaSrc(t.src);
                        const r = document.querySelector(".article-reader-container");
                        if (r) {
                            const t = r.getBoundingClientRect().top, n = e.getBoundingClientRect().top, o = r.scrollTop + (n - t) - 100;
                            r.scrollTo({
                                top: Math.max(0, o),
                                behavior: "smooth"
                            });
                        } else e.scrollIntoView({
                            behavior: "smooth",
                            block: "start"
                        });
                        return;
                    }
                    return void (databaseConfig && (setGraphicLoading(!0), readerService.getGraphic(databaseConfig, o).then(e => {
                        setGraphicLoading(!1), e ? setGraphicViewer({
                            title: String(e.title || "Figure"),
                            content: e.content
                        }) : Ee.error("Figure not found", {
                            description: "This figure is not available in the current library.",
                            duration: 4e3
                        });
                    }).catch(e => {
                        setGraphicLoading(!1), Se.error("Error fetching graphic doc", e, "ArticleContent"), Ee.error("Couldn’t load figure", {
                            description: Ge(e),
                            duration: 4e3
                        });
                    })));
                }
                // Table references resolve strictly against the rendered article:
                // the id must name a real table target, otherwise nothing opens.
                // A stale CMS id, a keyword-span collision, or a bare numeric
                // document id can never scroll to, zoom, or open the wrong thing.
                if (isTableReferenceLink(p)) {
                    const _tableId = t.startsWith("#") ? t.substring(1) : /^\d+$/.test(t) ? t : null;
                    if (_tableId) {
                        r.preventDefault(), r.stopPropagation();
                        const _tableRoot = contentRootRef.current || document.querySelector(".article-content-area");
                        const _tableEl = resolveTableReference(_tableRoot, _tableId);
                        const _tableImg = _tableEl && "IMG" === _tableEl.tagName ? _tableEl : _tableEl?.querySelector("img");
                        const _tableHasTable = !!_tableEl && ("TABLE" === _tableEl.tagName || !!_tableEl.querySelector("table"));
                        if (!_tableHasTable && _tableImg && _tableImg.src && _tableImg.src !== localImagePlaceholder) return void setZoomMediaSrc(_tableImg.src);
                        if (!_tableHasTable) return void Ee.info("Table unavailable", {
                            description: "This library does not include the table this link points to.",
                            duration: 4e3
                        });
                        _tableEl.scrollIntoView({
                            behavior: "smooth",
                            block: "start"
                        });
                        return;
                    }
                }
                if (t.startsWith("#")) {
                    r.preventDefault(), r.stopPropagation();
                    const e = t.substring(1);
                    if (!e) return;
                    const n = document.getElementById(e);
                    if (n) {
                        if (!n.querySelector("table")) {
                            const e = n.querySelector("img");
                            if (e && e.src && e.src !== localImagePlaceholder) return void setZoomMediaSrc(e.src);
                        }
                        n.scrollIntoView({
                            behavior: "smooth",
                            block: "start"
                        });
                    } else {
                        const t = e.match(/(\d+)/), r = /^\d+$/.test(e) ? e : t?.[1];
                        databaseConfig && r ? (setGraphicLoading(!0), readerService.getGraphic(databaseConfig, r).then(t => {
                            setGraphicLoading(!1), t ? setGraphicViewer({
                                title: String(t.title || "Figure"),
                                content: t.content
                            }) : Se.warn("ArticleContent", `Target element not found for ID: ${e}`);
                        }).catch(() => {
                            setGraphicLoading(!1), Se.warn("ArticleContent", `Target element not found for ID: ${e}`);
                        })) : Se.warn("ArticleContent", `Target element not found for ID: ${e}`);
                    }
                    return;
                }
                if (t.startsWith("http://") || t.startsWith("https://")) return r.preventDefault(), 
                r.stopPropagation(), void e(t, "This link");
                const _relMatch = t.match(/^(\d+)\.html(?:#(.*))?$/);
                if (_relMatch && onArticleSelect && databaseConfig) {
                    r.preventDefault(), r.stopPropagation();
                    const _docId = _relMatch[1], _anchor = _relMatch[2];
                    onArticleSelect(String(_docId));
                    if (_anchor) setTimeout(() => {
                        const _el = document.getElementById(_anchor);
                        if (_el) _el.scrollIntoView({ behavior: "smooth", block: "start" });
                    }, 600);
                    return;
                }
                r.preventDefault(), r.stopPropagation();
            }
        }, n = e => {
            const r = e;
            if (!sectionCollapseAvailable) return;
            if ("Enter" !== r.key && " " !== r.key) return;
            const n = r.target.closest(".mm-section-heading, .mm-section-heading-block");
            if (!n) return;
            const o = n.closest(".mm-collapsible-section");
            o && (r.preventDefault(), r.stopPropagation(), t(o));
        }, o = contentRootRef.current;
        if (o) return o.addEventListener("click", r, !0), o.addEventListener("keydown", n, !0), 
        () => {
            o.removeEventListener("click", r, !0), o.removeEventListener("keydown", n, !0);
        };
    }, [ sectionsCollapsed, sectionCollapseAvailable, databaseConfig, onArticleSelect ]), r.useEffect(() => {
        if (zoomMediaSrc) return document.body.style.overflow = "hidden", () => {
            document.body.style.overflow = "";
        };
    }, [ zoomMediaSrc ]), r.useEffect(() => {
        const e = document.querySelector(".article-content-area");
        e && (e.classList.remove("theme-light", "theme-dark", "theme-sepia"), e.classList.add(`theme-${settings.colorTheme}`), 
        e.querySelectorAll("img").forEach(e => {
            if (e.closest("figure")) return;
            let t = null, r = null;
            const n = e.nextElementSibling, o = e.parentElement;
            if (o && "DIV" === o.tagName && 1 === o.children.length && o.children[0] === e && o) r = o, 
            t = o.nextElementSibling; else if (t = n, !t && e.nextSibling) {
                let r = e.nextSibling;
                for (;r && r.nodeType === Node.TEXT_NODE && !r.textContent?.trim(); ) r = r.nextSibling;
                r && r.nodeType === Node.ELEMENT_NODE && (t = r);
            }
            if (t && t instanceof Element && ("P" === t.tagName || "DIV" === t.tagName || "SPAN" === t.tagName)) {
                const n = t.textContent?.trim(), o = t.classList.contains("caption") || t.classList.contains("image-title"), a = n && n.length > 0 && n.length < 120, s = n && /^(Figure|Image|Table|Source|Illustration)\b/i.test(n);
                if (o || a && s) {
                    t.classList.add("caption");
                    const n = document.createElement("figure");
                    n.className = "image-figure";
                    const o = r || e;
                    o.parentNode && (o.parentNode.insertBefore(n, o), n.appendChild(e), n.appendChild(t), 
                    r && r.parentNode && r.remove());
                }
            }
        }), e.querySelectorAll("table").forEach(e => {
            if (e.parentElement?.classList.contains("table-wrapper")) return;
            const t = document.createElement("div");
            t.className = "table-wrapper", e.parentNode?.insertBefore(t, e), t.appendChild(e);
        }), applyInlineImageGroups(e));
    }, [ settings.colorTheme, article.id ]);
    // Section-collapse capability: probed from rendered content when profile
    // leaves it on "auto". Markup roles are applied only while active.
    r.useEffect(() => {
        const root = contentRootRef.current;
        if (!root) return;
        const collapsibleSetting = readerProfile?.sections?.collapsible ?? "auto";
        const probed = "boolean" == typeof collapsibleSetting ? collapsibleSetting : probeCollapsibleSections(root.innerHTML);
        onSectionProbe && onSectionProbe(Boolean(probed));
        applyReaderMarkup(root, readerProfile, markupState);
        return () => { clearReaderMarkup(root); };
    }, [ article.id, readerProfile, markupState, onSectionProbe ]);
    // Section-collapse capability: probed from rendered content when profile
    // leaves it on "auto". Markup roles are applied only while active.
    r.useEffect(() => {
        const root = contentRootRef.current;
        if (!root) return;
        const collapsibleSetting = readerProfile?.sections?.collapsible ?? "auto";
        const probed = "boolean" == typeof collapsibleSetting ? collapsibleSetting : probeCollapsibleSections(root.innerHTML);
        onSectionProbe && onSectionProbe(Boolean(probed));
        applyReaderMarkup(root, readerProfile, markupState);
        return () => { clearReaderMarkup(root); };
    }, [ article.id, readerProfile, markupState, onSectionProbe ]);
    const rewriteLocalImages = r.useCallback(e => {
        if (!databaseConfig?.path.startsWith("local:") || "undefined" == typeof document) return e;
        const t = document.createElement("div");
        return t.innerHTML = e, t.querySelectorAll("img").forEach(e => {
            const t = e.getAttribute("src");
            t && t.startsWith("local:") && (e.setAttribute("data-local-src", t), e.setAttribute("src", localImagePlaceholder));
        }), t.innerHTML;
    }, [ databaseConfig?.path, localImagePlaceholder ]), prepareSectionHtml = r.useCallback(e => {
        const needsFormat = readerCaps.has(READER_CAPABILITY.APP_ACTION_LINKS) || readerCaps.has(READER_CAPABILITY.HTML_NORMALIZATION), t = needsFormat ? prepareArticleHtml(e, readerCaps) : e, base = collapseBoldParagraphs(t);
        // Section collapsing is a structural capability (probed / profile-driven),
        // not publisher-gated. The same collapsible DOM structure is applied when
        // the content qualifies (≥2 section+h2/h3 groups).
        const n = function(e, capable) {
            if (!capable || !e || "undefined" == typeof document) return e;
            const r = document.createElement("div");
            r.innerHTML = e;
            if (!probeCollapsibleSections(e)) return e;
            const n = (e, t, r) => {
                e.classList.add("mm-collapsible-section"), t.classList.add("mm-section-heading");
                const n = r && r !== e ? r : t;
                n !== t && n.classList.add("mm-section-heading-block"), n.setAttribute("role", "button"), 
                n.setAttribute("tabindex", "0"), n.setAttribute("aria-expanded", "true");
            }, o = (() => {
                const e = Array.from(r.children), t = Array.from(r.childNodes).some(e => e.nodeType === Node.TEXT_NODE && (e.textContent || "").trim().length > 0);
                return 1 !== e.length || t ? r : e[0];
            })();
            if ((() => {
                const e = Array.from(r.querySelectorAll("section")).filter(e => {
                    const t = e;
                    return !/\bheader\b/i.test(t.className) && Boolean(t.querySelector("h2, h3"));
                });
                if (e.length < 2) return !1;
                for (const t of e) {
                    const e = t.querySelector("h2, h3");
                    if (!e) continue;
                    let r = e;
                    for (;r.parentElement && r.parentElement !== t; ) r = r.parentElement;
                    n(t, e, r);
                }
                return !0;
            })()) return r.innerHTML;
            const a = Array.from(o.childNodes), s = document.createElement("div");
            let i = null, l = [];
            const c = () => {
                if (!i) return l.forEach(e => s.appendChild(e)), void (l = []);
                const e = document.createElement("section");
                e.className = "mm-collapsible-section", n(e, i), e.appendChild(i);
                const t = document.createElement("div");
                t.className = "mm-collapsible-section-body", l.forEach(e => t.appendChild(e)), 
                e.appendChild(t), s.appendChild(e), i = null, l = [];
            };
            for (const d of a) d.nodeType === Node.ELEMENT_NODE && [ "H2", "H3" ].includes(d.tagName) ? (c(), 
            i = d) : l.push(d);
            return c(), o === r ? s.innerHTML : (o.innerHTML = s.innerHTML, r.innerHTML);
        }(base, sectionCollapseAvailable);
        return rewriteLocalImages(n);
    }, [ sectionCollapseAvailable, readerCaps, rewriteLocalImages ]);
    r.useEffect(() => {
        const e = contentRootRef.current;
        e && (e.querySelectorAll(".mm-collapsible-section.mm-section-expanded, .mm-collapsible-section.mm-section-user-collapsed").forEach(e => {
            e.classList.remove("mm-section-expanded"), e.classList.remove("mm-section-user-collapsed");
        }), e.querySelectorAll(".mm-section-heading, .mm-section-heading-block").forEach(e => {
            e.setAttribute("aria-expanded", sectionsCollapsed ? "false" : "true");
        }));
    }, [ article.id, sectionsCollapsed ]), r.useEffect(() => {
        if (!databaseConfig?.path.startsWith("local:")) return;
        for (const t of objectUrlTracker.current) URL.revokeObjectURL(t);
        objectUrlTracker.current = [];
        const e = setTimeout(async () => {
            const e = contentRootRef.current;
            if (!e) return;
            e.querySelectorAll('img[src^="local:"]').forEach(e => {
                if (!e.getAttribute("data-local-src")) {
                    const t = e.getAttribute("src");
                    t && (e.setAttribute("data-local-src", t), e.setAttribute("src", localImagePlaceholder));
                }
            });
            const t = e.querySelectorAll("img[data-local-src]");
            if (!t.length) return;
            const r = databaseConfig.path;
            for (const o of t) {
                const e = o.getAttribute("data-local-src");
                if (e) try {
                    const t = r + "/";
                    let n = e;
                    if (e.startsWith(t)) n = e.substring(t.length); else if (e.startsWith("local:")) {
                        const t = e.replace(/^local:\/*/, ""), r = t.indexOf("/");
                        n = r >= 0 ? t.substring(r + 1) : t;
                    }
                    const a = await yt.loadImage(r, n);
                    a && (o.setAttribute("src", a), o.removeAttribute("data-local-src"), objectUrlTracker.current.push(a));
                } catch (n) {}
            }
        }, 50);
        return () => clearTimeout(e);
    }, [ article.id, databaseConfig?.path, localImagePlaceholder ]), r.useEffect(() => () => {
        for (const e of objectUrlTracker.current) URL.revokeObjectURL(e);
        objectUrlTracker.current = [];
    }, []), r.useEffect(() => {
        if (!readerCaps.has(READER_CAPABILITY.EXTERNAL_GRAPHICS)) return;
        const e = setTimeout(async () => {
            const e = contentRootRef.current;
            if (!e) return;
            const t = e.querySelectorAll("img[data-graphic-ref-id]");
            if (t.length) for (const r of t) {
                const e = r.getAttribute("data-graphic-ref-id");
                if (e) try {
                    const t = await readerService.getExternalGraphic(databaseConfig, e);
                    t?.base64Image && (r.setAttribute("src", `data:image/jpeg;base64,${t.base64Image}`), 
                    r.removeAttribute("data-graphic-ref-id"));
                } catch {}
            }
        }, 100);
        return () => clearTimeout(e);
    }, [ article.id, databaseConfig ]), r.useEffect(() => {
        justSelectedRef.current && selectedRange && (justSelectedRef.current = !1, applySelectedHighlight(settingsRef.current.defaultHighlighter));
    }, [ selectedRange ]);
    const applySelectedHighlight = t => {
        // The selection can grow while the 100 ms selectionchange debounce is
        // still catching up (keyboard Shift+arrows, then Enter). Always anchor
        // the highlight to the live DOM selection; the state copy is only a
        // fallback for cases where the selection has already been cleared.
        const liveRange = (() => {
            try {
                const sel = window.getSelection();
                if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
                const range = sel.getRangeAt(0), area = document.querySelector(".article-content-area");
                if (!area || !area.contains(range.commonAncestorContainer)) return null;
                let sectionId = "", subsectionId = "";
                let el = range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentElement : range.startContainer;
                for (; el && el !== area; ) {
                    if ("SECTION" === el.tagName && el.id && !sectionId) sectionId = el.id;
                    if (sectionId && "DIV" === el.tagName && el.id && !subsectionId && el.parentElement?.tagName === "SECTION") subsectionId = el.id;
                    el = el.parentElement;
                }
                if (!sectionId) {
                    const sec = (range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentElement : range.startContainer)?.closest?.("section");
                    if (sec?.id) sectionId = sec.id;
                }
                if (subsectionId && !sectionId) subsectionId = "";
                if (!sectionId) return null;
                return { startContainer: range.startContainer, startOffset: range.startOffset, endContainer: range.endContainer, endOffset: range.endOffset, text: sel.toString().trim(), sectionId, subsectionId };
            } catch { return null; }
        })();
        const fallbackRange = selectedRange;
        if ((liveRange || fallbackRange) && (liveRange || fallbackRange).sectionId) {
            const selectedRange = liveRange || fallbackRange;
            try {
                let r = selectedRange.text;
                if (!r.trim()) return;
                const n = article.sections.find(e => e.id === selectedRange.sectionId);
                if (!n) return void Se.error("Section not found", new Error(`Section ${selectedRange.sectionId} not found`), "ArticleContent.handleHighlight");
                let o = "";
                if (selectedRange.subsectionId && n.subsections) {
                    const e = n.subsections.find(e => e.id === selectedRange.subsectionId);
                    e && (o = e.content);
                } else n.content && (o = n.content);
                if (!o) return void Se.error("Content not found", new Error("Content HTML is empty"), "ArticleContent.handleHighlight");
                const a = collapseBoldParagraphs(o), s = document.createElement("div");
                s.innerHTML = a;
                const i = s.textContent || "";
                let l = -1;
                const c = selectedRange.subsectionId ? document.getElementById(selectedRange.subsectionId) : document.getElementById(selectedRange.sectionId);
                let d = -1;
                if (c) {
                    const e = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
                    let t, n = 0;
                    for (;t = e.nextNode(); ) {
                        const e = t, r = e.textContent?.length || 0;
                        if (e === selectedRange.startContainer) {
                            d = n + selectedRange.startOffset;
                            break;
                        }
                        n += r;
                    }
                    const o = c.textContent || "";
                    if (d >= 0) {
                        const e = [];
                        let t = 0;
                        for (;-1 !== (t = o.indexOf(r, t)); ) e.push(t), t++;
                        const n = e.findIndex(e => e === d);
                        if (-1 !== n) {
                            const e = [];
                            let t = 0;
                            for (;-1 !== (t = i.indexOf(r, t)); ) e.push(t), t++;
                            e.length > n && (l = e[n]);
                        }
                    }
                }
                let m = -1;
                if (-1 === l) {
                    // selection.toString() inserts \n at block boundaries; textContent
                    // does not. Normalize whitespace for search, then map back to the
                    // original index in `i` so stored offsets remain stable.
                    const normWs = str => {
                        let out = "", map = [];
                        let prevWs = false;
                        for (let p = 0; p < str.length; p++) {
                            const ch = str[p];
                            const ws = /\s/.test(ch);
                            if (ws) {
                                if (prevWs) continue;
                                prevWs = true;
                                out += " ";
                                map.push(p);
                            } else {
                                prevWs = false;
                                out += ch;
                                map.push(p);
                            }
                        }
                        return { out: out.trim(), map, raw: out };
                    };
                    const ni = normWs(i);
                    const nr = normWs(r);
                    // Rebuild nr trimmed but keep map alignment by trimming from ni-style.
                    const nrTrim = nr.raw.trim();
                    const nrLead = nr.raw.length - nr.raw.trimStart().length;
                    const findAllNorm = (hay, needle) => {
                        const hits = [];
                        if (!needle) return hits;
                        let pos = 0;
                        for (;-1 !== (pos = hay.indexOf(needle, pos)); ) { hits.push(pos); pos++; }
                        return hits;
                    };
                    const mapBack = (normIdx, normObj) => normObj.map[normIdx] ?? normIdx;

                    d >= 0 && (l = d);
                    m = -1;
                    // Use the whole section prefix, not just the local text
                    // node: a repeated phrase can occur many times, and only
                    // the preceding text disambiguates which one was picked.
                    let ctx = "";
                    try {
                        const prefix = document.createRange();
                        prefix.selectNodeContents(c);
                        prefix.setEnd(selectedRange.startContainer, selectedRange.startOffset);
                        ctx = prefix.toString().slice(-120);
                    } catch {
                        ctx = (selectedRange.startContainer.textContent || "").substring(Math.max(0, selectedRange.startOffset - 30), selectedRange.startOffset);
                    }
                    const wantNorm = normWs(ctx + r).raw.trim();
                    const ctxNorm = normWs(ctx).raw.trimEnd();
                    const wantIdx = ni.raw.indexOf(wantNorm);
                    const normEndToOrig = (normEnd) => {
                        const idx = normEnd - 1;
                        return idx >= 0 && idx < ni.map.length ? ni.map[idx] + 1 : (ni.map[ni.map.length - 1] ?? 0) + 1;
                    };
                    if (-1 !== wantIdx) {
                        const targetNorm = wantIdx + ctxNorm.length + (ctxNorm && wantNorm.startsWith(ctxNorm) ? (wantNorm[ctxNorm.length] === " " ? 1 : 0) : 0);
                        l = mapBack(targetNorm, ni);
                        m = normEndToOrig(wantIdx + wantNorm.length);
                    } else {
                        const hitsNorm = findAllNorm(ni.raw, nrTrim);
                        if (!hitsNorm.length) {
                            const tRaw = [];
                            let nRaw = 0;
                            for (;-1 !== (nRaw = i.indexOf(r, nRaw)); ) tRaw.push(nRaw), nRaw++;
                            if (!tRaw.length) return void Se.error("Text not found in plain text", new Error("Highlight text not found"), "ArticleContent.handleHighlight");
                            let best = tRaw[0], bestD = Math.abs(tRaw[0] - (d >= 0 ? d : 0));
                            for (const hit of tRaw) { const dd = Math.abs(hit - (d >= 0 ? d : 0)); if (dd < bestD) { bestD = dd; best = hit; } }
                            l = best;
                            m = l + r.length;
                        } else {
                            let target = 0;
                            if (c) {
                                const domText = c.textContent || "";
                                const domWant = normWs(ctx + r).raw.trim();
                                const domCtx = normWs(ctx).raw.trimEnd();
                                const domIdx = normWs(domText).raw.indexOf(domWant);
                                if (-1 !== domIdx) target = domIdx + domCtx.length + (domCtx && domWant.startsWith(domCtx) ? (domWant[domCtx.length] === " " ? 1 : 0) : 0);
                            }
                            let bestNorm = hitsNorm[0], bestD = Math.abs(mapBack(hitsNorm[0] + nrLead, ni) - (d >= 0 ? d : target));
                            for (const hitNorm of hitsNorm) {
                                const hitOrig = mapBack(hitNorm + nrLead, ni);
                                const dd = Math.abs(hitOrig - (d >= 0 ? d : target));
                                if (dd < bestD) { bestD = dd; bestNorm = hitNorm; }
                            }
                            l = mapBack(bestNorm + nrLead, ni);
                            m = normEndToOrig(bestNorm + nrLead + nrTrim.length);
                        }
                    }
                }
                if (m < 0) m = l + r.length;
                if (readHighlightFullWords() && l >= 0) {
                    const expanded = expandRangeToWord(i, l, m);
                    l = expanded.start;
                    m = expanded.end;
                    r = i.substring(l, m);
                }
                const sameScope = e => {
                    const ss = e.subsectionId || void 0, rs = selectedRange.subsectionId || void 0;
                    return e.sectionId === selectedRange.sectionId && ss === rs;
                };
                const overlapping = appliedHighlights.filter(e => sameScope(e) && l < e.endOffset && m > e.startOffset);
                if (overlapping.length) {
                    // Merge: union range, new color wins. Avoids the dead-end "remove first" toast.
                    for (const o of overlapping) { l = Math.min(l, o.startOffset); m = Math.max(m, o.endOffset); }
                    r = i.substring(l, m);
                    const mergedId = Date.now().toString();
                    const u = { id: mergedId, sectionId: selectedRange.sectionId, subsectionId: selectedRange.subsectionId, startOffset: l, endOffset: m, color: t, text: r };
                    setAppliedHighlights(e => [ ...e.filter(x => !overlapping.some(o => o.id === x.id)), u ]);
                } else {
                    const u = {
                        id: Date.now().toString(),
                        sectionId: selectedRange.sectionId,
                        subsectionId: selectedRange.subsectionId,
                        startOffset: l,
                        endOffset: m,
                        color: t,
                        text: r
                    };
                    setAppliedHighlights(e => [ ...e, u ]);
                }
            } catch (r) {
                Se.error("Error applying highlight", r, "ArticleContent.handleHighlight");
            }
            window.getSelection()?.removeAllRanges(), setShowSelectionToolbar(!1), setSelectedRange(null);
        }
    };
    // `prepareSectionHtml` is not a cheap string transform: it rewrites appAction links and then
    // runs the body through `rewriteLocalImages`, which assigns to `innerHTML` and reads
    // `innerHTML` back - a full DOM parse AND serialisation of the whole
    // article. It was called inline in render (`prepareSectionHtml(section.content)` passed to
    // SafeHtml), so every
    // state change on this screen (font size, theme, highlight, section
    // toggle) re-parsed the article, and because the returned string is a new
    // object each time, SafeHtml's `useMemo` memo check failed too and DOMPurify
    // re-sanitised the whole thing. A 860 KB article paid that twice per render.
    //
    // Section bodies are immutable for the life of a loaded article - highlights
    // are applied to the DOM afterwards, never written back into `content` - so
    // one transform per distinct body is enough. The cache is rebuilt whenever
    // `prepareSectionHtml` itself changes (it closes over the platform and the amboss mode).
    const sectionHtmlCache = r.useMemo(() => new Map(), [ prepareSectionHtml ]);
    const htmlFor = r.useCallback(e => {
        if (!e) return e;
        const t = sectionHtmlCache.get(e);
        if (void 0 !== t) return t;
        const r = prepareSectionHtml(e);
        return sectionHtmlCache.set(e, r), r;
    }, [ sectionHtmlCache, prepareSectionHtml ]);
    return n.jsxs("main", {
        className: `flex-1 overflow-y-auto overflow-x-hidden article-reader-container ${readerCaps.has(READER_CAPABILITY.EMBEDDED_SHELL) ? "mm-reader-embedded" : ""} ${sectionCollapseAvailable ? (sectionsCollapsed ? "mm-sections-collapsed" : "mm-sections-expanded") : ""}`,
        onMouseMove: navItems && navItems.length > 1 ? showNavRail : void 0,
        onMouseEnter: navItems && navItems.length > 1 ? showNavRail : void 0,
        onScroll: navItems && navItems.length > 1 ? showNavRail : void 0,
        onPointerMove: navItems && navItems.length > 1 ? showNavRail : void 0,
        onTouchStart: navItems && navItems.length > 1 ? showNavRail : void 0,
        style: {
            paddingBottom: "100px",
            maxWidth: "100vw",
            width: "100%",
            boxSizing: "border-box",
            WebkitOverflowScrolling: "touch",
            overscrollBehavior: "contain",
            position: "relative",
            height: "100%"
        },
        children: [ navItems && navItems.length > 1 && n.jsx("div", {
            className: "article-nav-rail-anchor",
            style: { position: "sticky", top: "45%", float: "right", width: "34px", height: 0, marginRight: "0px", zIndex: 30, overflow: "visible", pointerEvents: "none" },
            children: n.jsx(ArticleNavRail, { items: navItems, activeId: activeNavId, onJump: onNavJump, visible: navRailVisible })
        }), n.jsx("div", {
            className: "w-full article-header",
            children: n.jsx(ft, {
                html: article.title,
                tag: "h1",
                className: "article-title",
                sanitizeLevel: "MEDICAL"
            })
        }), n.jsx("div", {
            ref: contentRootRef,
            className: "select-text article-content-area",
            style: {
                fontSize: `${settings.fontSize}px`,
                overflowX: "hidden",
                wordWrap: "break-word",
                boxSizing: "border-box"
            },
            children: article.sections.map((e, sIdx) => n.jsxs("section", {
                id: e.id,
                style: {
                    width: "100%",
                    maxWidth: "none"
                },
                children: [ "Content" !== e.heading && n.jsx("h2", {
                    className: "article-body-header",
                    children: e.heading
                }), e.subsections ? n.jsx("div", {
                    style: {
                        width: "100%",
                        maxWidth: "none"
                    },
                    children: e.subsections.map((e, idx) => n.jsxs("div", {
                        id: e.id,
                        style: {
                            width: "100%",
                            maxWidth: "none",
                            marginTop: idx === 0 ? "0px" : "12px"
                        },
                        children: [ n.jsx("h3", {
                            style: {
                                display: "block",
                                margin: "0 0 8px 0"
                            },
                            children: e.title
                        }), n.jsx(ft, {
                            html: htmlFor(e.content),
                            sanitizeLevel: "app" === settings.colorTheme ? "MEDICAL_NO_COLORS" : "MEDICAL",
                            style: {
                                width: "100%",
                                maxWidth: "none"
                            }
                        }, `${e.id}-${isHighlightsVisible}`) ]
                    }, e.id))
                }) : e.content ? n.jsx(ft, {
                    html: htmlFor(e.content),
                    sanitizeLevel: "app" === settings.colorTheme ? "MEDICAL_NO_COLORS" : "MEDICAL",
                    style: {
                        width: "100%",
                        maxWidth: "none"
                    }
                }, `${e.id}-${isHighlightsVisible}`) : null ]
            }, e.id))
        }), showSelectionToolbar && "undefined" != typeof document && _.createPortal(n.jsx(SelectionToolbar, {
            position: toolbarPosition,
            selectedText: selectedText,
            onHighlight: applySelectedHighlight,
            onAddToFlashcard: () => {
                onAddToFlashcard && (onAddToFlashcard(selectedText), setShowSelectionToolbar(!1));
            },
            onAddToNotebook: () => {
                onAddToNotebook && (onAddToNotebook(selectedText), setShowSelectionToolbar(!1));
            },
            onClose: () => setShowSelectionToolbar(!1),
            settings: settings
        }), document.body), graphicViewer && _.createPortal(n.jsx("div", {
            className: "fixed inset-0 flex items-center justify-center",
            style: {
                backgroundColor: "dark" === settings.colorTheme ? "rgba(0, 0, 0, 0.95)" : "rgba(0, 0, 0, 0.9)",
                zIndex: 99999,
                padding: "0"
            },
            onClick: () => setGraphicViewer(null),
            children: n.jsxs("div", {
                className: "relative w-full h-full flex flex-col",
                style: {
                    backgroundColor: "dark" === settings.colorTheme ? "#1a1a1a" : "#ffffff",
                    color: "dark" === settings.colorTheme ? "#ffffff" : "#000000"
                },
                onClick: e => e.stopPropagation(),
                children: [ n.jsxs("div", {
                    className: "flex items-start justify-between p-4 border-b flex-shrink-0",
                    style: {
                        borderColor: "dark" === settings.colorTheme ? "#333" : "#e5e7eb",
                        backgroundColor: "dark" === settings.colorTheme ? "#1a1a1a" : "#ffffff"
                    },
                    children: [ graphicViewer.title && n.jsx("h2", {
                        className: "text-lg md:text-xl font-semibold pr-4 flex-1",
                        style: {
                            color: "dark" === settings.colorTheme ? "#ffffff" : "#000000",
                            lineHeight: "1.4"
                        },
                        children: graphicViewer.title
                    }), n.jsx("button", {
                        onClick: () => setGraphicViewer(null),
                        className: "transition-opacity hover:opacity-70 flex-shrink-0",
                        style: {
                            color: "dark" === settings.colorTheme ? "#ffffff" : "#000000",
                            backgroundColor: "dark" === settings.colorTheme ? "rgba(255, 255, 255, 0.1)" : "rgba(0, 0, 0, 0.1)",
                            border: "none",
                            borderRadius: "50%",
                            width: "36px",
                            height: "36px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            cursor: "pointer",
                            fontSize: "20px",
                            padding: 0
                        },
                        "aria-label": "Close graphic",
                        children: n.jsx(k, {
                            size: 20
                        })
                    }) ]
                }), n.jsx("div", {
                    className: "flex-1 overflow-auto p-4 md:p-6",
                    children: n.jsx("div", {
                        className: "max-w-5xl mx-auto",
                        children: n.jsx(ft, {
                            html: graphicViewer.content,
                            sanitizeLevel: "MEDICAL",
                            className: "graphic-content",
                            style: {
                                color: "dark" === settings.colorTheme ? "#e0e0e0" : "#333333"
                            }
                        })
                    })
                }), n.jsx("style", {
                    children: `\n              .graphic-content table {\n                border: 1px solid ${"dark" === settings.colorTheme ? "#444" : "#d1d5db"};\n                background-color: ${"dark" === settings.colorTheme ? "#1a1a1a" : "#ffffff"};\n              }\n\n              .graphic-content th,\n              .graphic-content td {\n                border: 1px solid ${"dark" === settings.colorTheme ? "#444" : "#d1d5db"};\n              }\n\n              .graphic-content th {\n                background-color: ${"dark" === settings.colorTheme ? "#2a2a2a" : "#f9fafb"};\n                color: ${"dark" === settings.colorTheme ? "#ffffff" : "#111827"};\n              }\n\n              .graphic-content tbody tr:nth-child(odd) {\n                background-color: ${"dark" === settings.colorTheme ? "#1f1f1f" : "#ffffff"};\n              }\n\n              .graphic-content tbody tr:nth-child(even) {\n                background-color: ${"dark" === settings.colorTheme ? "#252525" : "#f9fafb"};\n              }\n\n              .graphic-content tbody tr:hover {\n                background-color: ${"dark" === settings.colorTheme ? "#333" : "#f3f4f6"};\n              }\n\n              .graphic-content caption {\n                color: ${"dark" === settings.colorTheme ? "#ffffff" : "#111827"};\n              }\n            `
                }) ]
            })
        }), document.body), referenceCard && _.createPortal(n.jsx("div", {
            className: "fixed inset-0 flex items-center justify-center",
            style: {
                backgroundColor: "rgba(0, 0, 0, 0.6)",
                zIndex: 99999,
                padding: "16px"
            },
            onClick: () => setReferenceCard(null),
            children: n.jsxs("div", {
                className: "relative w-full max-w-lg rounded-lg shadow-2xl flex flex-col",
                style: {
                    backgroundColor: "dark" === settings.colorTheme ? "#1a1a1a" : "#ffffff",
                    color: "dark" === settings.colorTheme ? "#e0e0e0" : "#000000",
                    maxHeight: "70vh"
                },
                onClick: e => e.stopPropagation(),
                children: [ n.jsx("div", {
                    className: "px-5 py-3 rounded-t-lg flex-shrink-0",
                    style: {
                        backgroundColor: "dark" === settings.colorTheme ? "#1a5276" : "#1a6b8a",
                        color: "#ffffff"
                    },
                    children: n.jsx("h3", {
                        className: "text-base font-bold tracking-wide",
                        children: "ABSTRACT"
                    })
                }), n.jsx("div", {
                    className: "flex-1 overflow-auto px-5 py-4",
                    children: n.jsxs("p", {
                        className: "text-sm leading-relaxed",
                        style: {
                            color: "dark" === settings.colorTheme ? "#d0d0d0" : "#333333"
                        },
                        children: [ n.jsxs("span", {
                            className: "font-semibold mr-2",
                            children: [ "[", referenceCard.number, "]" ]
                        }), referenceCard.citation ]
                    })
                }), n.jsxs("div", {
                    className: "px-5 py-3 flex flex-col gap-2 flex-shrink-0",
                    children: [ n.jsx("button", {
                        onClick: () => {
                            const e = referenceCard.number;
                            setReferenceCard(null), setTimeout(() => {
                                const t = contentRootRef.current?.querySelector("#reference") ?? document.getElementById("reference");
                                if (t) {
                                    const r = t.querySelectorAll(":scope > li")[Number(e) - 1];
                                    if (r) {
                                        const e = document.querySelector(".article-reader-container");
                                        if (e) {
                                            const t = e.getBoundingClientRect().top, n = r.getBoundingClientRect().top, o = e.scrollTop + (n - t) - 100;
                                            e.scrollTo({
                                                top: Math.max(0, o),
                                                behavior: "smooth"
                                            });
                                        } else r.scrollIntoView({
                                            behavior: "smooth",
                                            block: "center"
                                        });
                                        setTimeout(() => {
                                            r.style.backgroundColor = "var(--accent-muted, rgba(59,130,246,0.15))", setTimeout(() => {
                                                r.style.backgroundColor = "";
                                            }, 3e3);
                                        }, 400);
                                    }
                                }
                            }, 100);
                        },
                        className: "w-full py-3 rounded-md font-bold text-sm",
                        style: {
                            backgroundColor: "dark" === settings.colorTheme ? "#1a5276" : "#1a6b8a",
                            color: "#ffffff",
                            border: "none",
                            cursor: "pointer"
                        },
                        children: "OPEN IN MAIN WINDOW"
                    }), n.jsx("button", {
                        onClick: () => setReferenceCard(null),
                        className: "w-full py-3 rounded-md font-bold text-sm",
                        style: {
                            backgroundColor: "dark" === settings.colorTheme ? "#333" : "#e5e7eb",
                            color: "dark" === settings.colorTheme ? "#ffffff" : "#000000",
                            border: "none",
                            cursor: "pointer"
                        },
                        children: "DISMISS"
                    }) ]
                }) ]
            })
        }), document.body), graphicLoading && _.createPortal(n.jsx("div", {
            className: "fixed inset-0 flex items-center justify-center",
            style: {
                backgroundColor: "rgba(0, 0, 0, 0.7)",
                zIndex: 99998
            },
            children: n.jsx("div", {
                className: "text-white text-xl",
                children: "Loading figure..."
            })
        }), document.body), zoomMediaSrc && n.jsx(bt, {
            imageUrl: zoomMediaSrc,
            filename: mediaFilename,
            title: mediaCaption?.title || (mediaFilename ? "Article Video" : "Article Image"),
            captionContent: mediaCaption ? n.jsxs("div", {
                className: "px-4 py-3 text-left",
                children: [ mediaCaption.title && n.jsx("p", {
                    className: "text-sm font-semibold leading-snug",
                    children: mediaCaption.title
                }), mediaCaption.desc && n.jsx("div", {
                    className: "text-xs mt-1 opacity-80 leading-relaxed",
                    dangerouslySetInnerHTML: {
                        __html: mediaCaption.desc
                    }
                }), mediaCaption.meta && n.jsx("p", {
                    className: "text-xs mt-1 opacity-50 italic",
                    children: mediaCaption.meta
                }) ]
            }) : void 0,
            onClose: () => {
                setZoomMediaSrc(null), setMediaFilename(void 0), setMediaCaption(null);
            }
        }), bonusCard && "undefined" != typeof document && _.createPortal(n.jsx("div", {
            className: "fixed inset-0",
            style: {
                zIndex: 99990
            },
            onClick: () => setBonusCard(null),
            children: n.jsxs("div", {
                className: "absolute max-w-sm rounded-xl shadow-2xl border p-4 text-sm",
                style: {
                    left: Math.min(bonusCard.x, window.innerWidth - 340),
                    top: bonusCard.y + 8,
                    backgroundColor: "var(--reader-bg-secondary, #1e2433)",
                    borderColor: "var(--reader-border-color, #334155)",
                    color: "var(--reader-text-primary, #e2e8f0)",
                    maxWidth: "320px",
                    zIndex: 99991
                },
                onClick: e => e.stopPropagation(),
                children: [ n.jsx(ft, {
                    html: bonusCard.content,
                    sanitizeLevel: "MEDICAL_NO_COLORS"
                }), n.jsx("button", {
                    onClick: () => setBonusCard(null),
                    className: "absolute top-2 right-2 opacity-60 hover:opacity-100",
                    style: {
                        color: "var(--reader-text-secondary, #94a3b8)",
                        fontSize: "18px",
                        lineHeight: 1,
                        background: "none",
                        border: "none",
                        cursor: "pointer"
                    },
                    children: "×"
                }) ]
            })
        }), document.body) ]
    });
}

// ----------------------------------------------------------------
// Article nav rail — in-article heading quick navigation (dock-style overlay)
// ----------------------------------------------------------------
function ArticleNavRail({items, activeId, onJump, visible = true}) {
    const [hoverIndex, setHoverIndex] = r.useState(-1);
    const [hoveredId, setHoveredId] = r.useState(null);
    const hovered = hoveredId ? items.find(e => e.id === hoveredId) : null;
    const barsRef = r.useRef(null);

    const getIndexFromEvent = r.useCallback((ev) => {
        const el = barsRef.current;
        if (!el || !items.length) return -1;
        const rect = el.getBoundingClientRect();
        // clamp y so clicks slightly above/below bars area still pick nearest
        const y = Math.min(Math.max(ev.clientY - rect.top, 0), Math.max(rect.height, 1));
        // pick nearest bar center (forgiving targeting; matches most popped-out/nearest)
        let best = 0, bestD = Infinity;
        const step = rect.height / Math.max(items.length, 1);
        for (let i = 0; i < items.length; i++) {
            const cy = step * (i + 0.5);
            const d = Math.abs(y - cy);
            if (d < bestD) { bestD = d; best = i; }
        }
        return Math.max(0, Math.min(items.length - 1, best));
    }, [items]);

    const updateHoverFromEvent = r.useCallback((ev) => {
        const idx = getIndexFromEvent(ev);
        if (idx < 0) return;
        setHoverIndex(idx);
        setHoveredId(items[idx] && items[idx].id);
    }, [getIndexFromEvent, items]);

    const clearHover = r.useCallback(() => { setHoverIndex(-1); setHoveredId(null); }, []);

    const handleActivate = r.useCallback((ev) => {
        const idx = hoverIndex >= 0 ? hoverIndex : getIndexFromEvent(ev);
        if (idx >= 0 && items[idx] && onJump) onJump(items[idx].id);
    }, [hoverIndex, getIndexFromEvent, items, onJump]);

    const spread = 2.4;
    const maxScale = 2.6;
    const scaleFor = (i) => {
        if (hoverIndex < 0) return 1;
        const d = Math.abs(i - hoverIndex);
        if (d > spread) return 1;
        // cosine bulge (dock-like wave)
        const t = Math.cos((d / spread) * (Math.PI / 2));
        return 1 + (maxScale - 1) * t;
    };

    return n.jsx("nav", {
        className: `article-nav-rail ${visible ? "is-visible" : "is-hidden"}`,
        "aria-label": "Article headings",
        onMouseMove: updateHoverFromEvent,
        onMouseLeave: clearHover,
        onClick: handleActivate,
        children: n.jsxs("div", {
            className: "article-nav-rail__inner",
            children: [ n.jsx("div", {
                ref: barsRef,
                className: "article-nav-rail__bars",
                children: items.map((e, i) => {
                    const active = e.id === activeId;
                    const sc = scaleFor(i);
                    const baseW = (e.level || 2) <= 2 ? 16 : 10;
                    const baseH = 4;
                    const w = Math.round(baseW * sc);
                    const h = Math.max(baseH, Math.round(baseH * (1 + (sc - 1) * 0.45)));
                    const pushX = Math.round((sc - 1) * baseW * 0.4);
                    const vGap = hoverIndex < 0 ? 0 : Math.round((sc - 1) * 5); // increased inter-rail distance near hover
                    const ty = hoverIndex < 0 ? 0 : (i < hoverIndex ? -Math.round((sc - 1) * 2) : i > hoverIndex ? Math.round((sc - 1) * 2) : 0);
                    const isTarget = hoverIndex === i && hoverIndex >= 0;
                    return n.jsx("button", {
                        type: "button",
                        className: `article-nav-rail__bar ${active ? "is-active" : ""} ${isTarget ? "is-target" : ""} level-${e.level || 2}`,
                        style: {
                            width: w + "px",
                            minWidth: w + "px",
                            height: h + "px",
                            marginTop: vGap + "px",
                            marginBottom: vGap + "px",
                            transform: `translateX(${-pushX}px) translateY(${ty}px)`,
                            opacity: hoverIndex >= 0 ? (0.5 + 0.5 * (sc / maxScale)) : void 0,
                            zIndex: isTarget ? 3 : 1
                        },
                        onClick: (ev) => { ev.stopPropagation(); handleActivate(ev); },
                        onFocus: () => { setHoverIndex(i); setHoveredId(e.id); },
                        onBlur: clearHover,
                        "aria-label": e.label,
                        "aria-current": active ? "true" : void 0
                    }, e.id || i);
                })
            }), hovered && n.jsx("div", {
                className: "article-nav-rail__tooltip",
                role: "tooltip",
                style: hoverIndex >= 0 ? { top: `${((hoverIndex + 0.5) / Math.max(items.length, 1)) * 100}%` } : void 0,
                children: hovered.label
            }) ]
        })
    });
}

// ----------------------------------------------------------------
// Media components — image/table rendering & lazy loading
// ----------------------------------------------------------------
const MEDIA_CAPTION_REGEX = /^(Figure|Image|Table|Source|Illustration)\b/i;

function CollapsibleSection({title: e, count: t, icon: o, children: a}) {
    const [s, i] = r.useState(!0);
    return n.jsxs("div", {
        children: [ n.jsxs("button", {
            className: "flex items-center gap-1.5 w-full mb-1.5",
            onClick: () => i(e => !e),
            children: [ n.jsx("span", {
                style: {
                    color: "var(--reader-text-secondary)"
                },
                children: o
            }), n.jsx("span", {
                className: "text-[11px] font-semibold uppercase tracking-wider",
                style: {
                    color: "var(--reader-text-secondary)"
                },
                children: e
            }), n.jsx("span", {
                className: "text-[10px] ml-auto tabular-nums",
                style: {
                    color: "var(--reader-text-secondary)"
                },
                children: t
            }), n.jsx(q, {
                className: $e("w-3 h-3 transition-transform", s && "rotate-90"),
                style: {
                    color: "var(--reader-text-secondary)"
                }
            }) ]
        }), s && a ]
    });
}

function SmartImage({rawSrc: e, alt: t, className: o, onClick: a}) {
    const [resolved, setResolved] = r.useState(""), [loaded, setLoaded] = r.useState(!1), [hidden, setHidden] = r.useState(!1), [retry, setRetry] = r.useState(0), alive = r.useRef(!0);
    r.useEffect(() => () => { alive.current = !1; }, []);
    r.useEffect(() => { setRetry(0); }, [ e ]);
    r.useEffect(() => {
        alive.current = !0;
        let cancelled = !1;
        setLoaded(!1), setHidden(!1);
        if (!e) { setResolved(""); return () => { cancelled = !0; }; }
        if (!e.startsWith("local:")) { setResolved(e); return () => { cancelled = !0; }; }
        const m = e.match(/^local:([^/]+)\/(.+)$/);
        if (!m) { setResolved(e); return () => { cancelled = !0; }; }
        const dbPath = `local:${m[1]}`, imgPath = m[2], cacheKey = `${dbPath}:${imgPath}`;
        const cached = retry === 0 ? Ic.getCachedImage(cacheKey) : null;
        if (cached) { setResolved(cached); return () => { cancelled = !0; }; }
        if (retry > 0) try { Ic.removeFromCache(cacheKey); } catch (_) {}
        yt.loadImage(dbPath, imgPath).then(res => {
            if (cancelled || !alive.current) return;
            if (!res) { setResolved(e); return; }
            try { Ic.cacheImage(cacheKey, res); } catch (_) {}
            setResolved(res);
        }).catch(() => { if (!cancelled && alive.current) setResolved(e); });
        return () => { cancelled = !0; };
    }, [ e, retry ]);
    if (hidden || !resolved) return null;
    const resolvedBlob = "string" == typeof resolved && resolved.startsWith("blob:");
    return n.jsx("div", {
        className: $e("rounded overflow-hidden cursor-pointer hover:ring-2 transition-all", o || "aspect-[4/3]"),
        style: {
            backgroundColor: "var(--reader-bg-primary)",
            "--tw-ring-color": "var(--reader-link-color)"
        },
        onClick: a,
        children: n.jsx("img", {
            src: resolved,
            alt: t,
            className: $e("w-full h-full object-cover transition-opacity duration-200", loaded ? "opacity-100" : "opacity-0"),
            onLoad: () => setLoaded(!0),
            onError: ev => {
                const el = ev && ev.currentTarget;
                const cur = el ? (el.currentSrc || el.src || "") : "";
                // A revoked/stale blob URL won't be fixed by the interceptor; drop the
                // cache entry and re-resolve once from the original source.
                if (resolvedBlob && retry < 1) { setRetry(r => r + 1); return; }
                // For interceptable (non-blob) images, give the global interceptor
                // time to swap in a working blob/data URL before hiding.
                if (el && !el.dataset.thumbRetry) {
                    el.dataset.thumbRetry = "1";
                    setTimeout(() => {
                        try {
                            if (!el.isConnected) return;
                            if (el.complete && el.naturalWidth > 0) { setLoaded(!0); return; }
                            const now = el.currentSrc || el.src || "";
                            if (now.startsWith("blob:") || now.startsWith("data:")) { setLoaded(!0); return; }
                        } catch (_) {}
                        setHidden(!0);
                    }, 1200);
                } else {
                    if (cur.startsWith("blob:") || cur.startsWith("data:")) setLoaded(!0); else setHidden(!0);
                }
            },
            loading: "lazy",
            ...(resolvedBlob ? { "data-no-intercept": "true" } : {})
        })
    });
}



function extractArticleMedia({articleContent: articleContent, databaseConfig: databaseConfig, onMediaClick: onMediaClick, width: panelWidth, onResizeStart: onResizeStart}) {
    const [mediaPaneOpen, setMediaPaneOpen] = r.useState(!0), {images: images, tables: tables, figures: figures} = r.useMemo(() => function(e, cfg) {
        if (!e || "undefined" == typeof window) return { images: [], tables: [], figures: [] };
        const t = (new DOMParser).parseFromString(e, "text/html"), r = [], n = [], o = [], a = new Set, u = [];
        t.querySelectorAll("figure").forEach(e => {
            const t = e.querySelector("img[data-media-idx]"), r = e.querySelector("figcaption");
            if (t) {
                const e = t.getAttribute("data-media-idx") || "";
                a.add(e), o.push({ type: "figure", mediaIdx: e, src: t.getAttribute("src") || "", alt: t.getAttribute("alt") || "", caption: r?.textContent?.trim() || "" });
            }
        }), t.querySelectorAll("img[data-media-idx]").forEach(e => {
            const t = e.getAttribute("src") || "", n = e.getAttribute("data-media-idx") || "";
            if (isExternalGraphicMediaIdx(n)) return; // handled below
            if (!t || t.startsWith("data:") || a.has(n)) return;
            const s = function(e) {
                const t = e.parentElement, r = t && "DIV" === t.tagName && 1 === t.children.length && t.children[0] === e ? t.nextElementSibling : e.nextElementSibling;
                if (!r) return "";
                const n = r.tagName;
                if ("P" !== n && "DIV" !== n && "SPAN" !== n) return "";
                const o = r.textContent?.trim() || "", a = r.classList.contains("caption") || r.classList.contains("image-title"), s = o.length > 0 && o.length < 120, i = MEDIA_CAPTION_REGEX.test(o);
                return a || s && i ? o : "";
            }(e);
            s ? (a.add(n), o.push({ type: "figure", mediaIdx: n, src: t, alt: e.getAttribute("alt") || "", caption: s })) : r.push({ type: "image", mediaIdx: n, src: t, alt: e.getAttribute("alt") || "" });
        }), t.querySelectorAll("table[data-media-idx]").forEach(e => {
            const t = e.getAttribute("data-media-idx") || "";
            if (isExternalGraphicMediaIdx(t)) return;
            const r = e.querySelector("caption"), o = Array.from(e.querySelectorAll("th")).map(e => e.textContent?.trim()).filter(Boolean).slice(0, 4);
            n.push({ type: "table", mediaIdx: t, caption: r?.textContent?.trim() || "", tableHeaders: o });
        });
        // UpToDate: figures/tables/algorithms are appAction-linked Graphics, not inline.
        if (resolveReaderCapabilities(cfg).has(READER_CAPABILITY.EXTERNAL_GRAPHICS)) collectExternalGraphics(t, a, n, o);
        return { images: r, tables: n, figures: o };
    }(articleContent, databaseConfig), [ articleContent, databaseConfig ]), totalMediaCount = images.length + tables.length + figures.length;
    return 0 === totalMediaCount ? null : mediaPaneOpen ? n.jsx("button", {
        onClick: () => setMediaPaneOpen(!1),
        className: "group flex items-center justify-center w-4 hover:w-6 border-l flex-shrink-0 transition-all duration-150",
        style: { borderColor: "var(--reader-border-color)", color: "var(--reader-text-secondary)", background: "transparent" },
        title: `Show media (${totalMediaCount})`,
        "aria-label": `Show media panel (${totalMediaCount} items)`,
        children: n.jsx("span", { className: "flex h-10 w-full items-center justify-center rounded-l opacity-30 group-hover:opacity-100 group-hover:bg-[var(--reader-bg-secondary)] transition-all", children: n.jsx(Q, { className: "w-3 h-3" }) })
    }) : n.jsxs("div", {
        className: "border-l flex flex-col overflow-hidden flex-shrink-0",
        style: { width: (panelWidth || 256) + "px", backgroundColor: "var(--reader-bg-secondary)", borderColor: "var(--reader-border-color)", position: "relative" },
        children: [ n.jsx("div", {
            role: "separator", "aria-orientation": "vertical", "aria-label": "Resize media panel",
            onPointerDown: onResizeStart,
            className: "absolute left-0 top-0 bottom-0 cursor-col-resize hover:bg-[var(--reader-accent-primary)]/30 active:bg-[var(--reader-accent-primary)]/40 transition-colors",
            style: { width: "4px", marginLeft: "-2px", zIndex: 10, touchAction: "none", backgroundColor: "transparent" }
        }), n.jsxs("div", {
            className: "flex items-center justify-between px-3 py-2 border-b flex-shrink-0",
            style: { borderColor: "var(--reader-border-color)" },
            children: [ n.jsxs("span", { className: "text-xs font-semibold uppercase tracking-wider", style: { color: "var(--reader-text-secondary)" }, children: [ "Media (", totalMediaCount, ")" ] }), n.jsx("button", {
                onClick: () => setMediaPaneOpen(!0), className: "p-1 rounded hover:opacity-80",
                style: { color: "var(--reader-text-secondary)" }, title: "Collapse panel",
                children: n.jsx(q, { className: "w-4 h-4" })
            }) ]
        }), n.jsxs("div", {
            className: "flex-1 overflow-y-auto p-2 space-y-4",
            children: [ images.length > 0 && n.jsx(CollapsibleSection, {
                title: "IMAGES", count: images.length, icon: n.jsx(w, { className: "w-3.5 h-3.5" }),
                children: n.jsx("div", { className: "grid grid-cols-2 gap-1.5", children: images.map(e => n.jsx(SmartImage, { rawSrc: e.src || "", alt: e.alt || "Image", onClick: () => onMediaClick(e.mediaIdx) }, e.mediaIdx)) })
            }), figures.length > 0 && n.jsx(CollapsibleSection, {
                title: "FIGURES", count: figures.length, icon: n.jsx(X, { className: "w-3.5 h-3.5" }),
                children: n.jsx("div", { className: "space-y-1.5", children: figures.map(e => "external-graphic" === e.type ? n.jsxs("div", {
                    className: "flex gap-2 items-start cursor-pointer rounded p-1.5 hover:opacity-80 transition-opacity",
                    style: { backgroundColor: "var(--reader-bg-primary)" },
                    onClick: () => onMediaClick(e.mediaIdx),
                    children: [ n.jsx(GraphicThumb, { graphicId: e.graphicId, databaseConfig: databaseConfig, label: e.label, subtype: e.subtype, className: "w-16 h-12 flex-shrink-0", onClick: () => onMediaClick(e.mediaIdx), compact: !0, loadGraphic: (cfg, id) => readerService.getExternalGraphic(cfg, id) }), n.jsx("span", { className: "text-[11px] leading-tight line-clamp-2", style: { color: "var(--reader-text-secondary)" }, children: e.caption || e.label || "Figure" }) ]
                }, e.mediaIdx) : n.jsxs("div", {
                    className: "flex gap-2 items-start cursor-pointer rounded p-1.5 hover:opacity-80 transition-opacity",
                    style: { backgroundColor: "var(--reader-bg-primary)" },
                    onClick: () => onMediaClick(e.mediaIdx),
                    children: [ n.jsx(SmartImage, { rawSrc: e.src || "", alt: e.caption || "Figure", className: "w-16 h-12 flex-shrink-0" }), e.caption && n.jsx("span", { className: "text-[11px] leading-tight line-clamp-2", style: { color: "var(--reader-text-secondary)" }, children: e.caption }) ]
                }, e.mediaIdx)) })
            }), tables.length > 0 && n.jsx(CollapsibleSection, {
                title: "TABLES", count: tables.length, icon: n.jsx(J, { className: "w-3.5 h-3.5" }),
                children: n.jsx("div", { className: "space-y-1.5", children: tables.map((e, r) => "external-graphic" === e.type ? n.jsx(GraphicThumb, { graphicId: e.graphicId, databaseConfig: databaseConfig, label: e.caption || e.label, subtype: e.subtype || "table", onClick: () => onMediaClick(e.mediaIdx), tableMode: !0, loadGraphic: (cfg, id) => readerService.getExternalGraphic(cfg, id) }, e.mediaIdx) : n.jsxs("div", {
                    className: "cursor-pointer rounded p-2 hover:opacity-80 transition-opacity border",
                    style: { backgroundColor: "var(--reader-bg-primary)", borderColor: "var(--reader-border-color)" },
                    onClick: () => onMediaClick(e.mediaIdx),
                    children: [ n.jsxs("div", { className: "flex items-center gap-1.5", children: [ n.jsx(J, { className: "w-3.5 h-3.5 flex-shrink-0", style: { color: "var(--reader-link-color)" } }), n.jsx("span", { className: "text-xs font-medium", style: { color: "var(--reader-text-primary)" }, children: e.caption || `Table ${r + 1}` }) ] }), e.tableHeaders && e.tableHeaders.length > 0 && n.jsx("p", { className: "text-[10px] mt-1 truncate", style: { color: "var(--reader-text-secondary)" }, children: e.tableHeaders.join(" · ") }) ]
                }, e.mediaIdx)) })
            }) ]
        }) ]
    });
}

const EXAM_EMPHASIS_OPTIONS = [ {
    value: "off",
    label: "Off",
    description: "Show the article without exam-specific emphasis."
}, {
    value: "step1",
    label: "Step 1",
    description: "Prioritize foundational and preclinical exam cues."
}, {
    value: "step2",
    label: "Step 2",
    description: "Emphasize clinical management and next-step details."
} ];

// ----------------------------------------------------------------
// Sidebar — navigation toolbar & key exam controls
// ----------------------------------------------------------------
function ReaderTopBar({onMenuClick: onMenuClick, canGoBackInHistory: canGoBackInHistory = !1, onHistoryBack: onHistoryBack, onFallbackBack: onFallbackBack, isHighlightsVisible: isHighlightsVisible, onToggleHighlights: onToggleHighlights, onSettingsClick: onSettingsClick, onBookmarkClick: onBookmarkClick, isBookmarked: isBookmarked = !1, sectionCollapseAvailable: sectionCollapseAvailable = !1, sectionsCollapsed: sectionsCollapsed = !1, onToggleSections: onToggleSections, readerProfile: readerProfile = null, markupState: markupState = {}, onMarkupChange: onMarkupChange, libraryName: libraryName, onNotebookClick: onNotebookClick, onFlashcardClick: onFlashcardClick}) {
    const actionBase = "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full border text-xs font-medium transition-all whitespace-nowrap",
        actionIcon = actionBase + " w-8 px-0",
        actionLabel = actionBase + " px-2 sm:px-2.5",
        actionInactive = {
            backgroundColor: "var(--reader-bg-secondary)",
            borderColor: "var(--reader-border-color)",
            color: "var(--reader-text-primary)"
        },
        actionActive = {
            backgroundColor: "color-mix(in srgb, var(--reader-accent-primary) 14%, var(--reader-bg-secondary))",
            borderColor: "color-mix(in srgb, var(--reader-accent-primary) 48%, var(--reader-border-color))",
            color: "var(--reader-accent-primary)"
        },
        actionStyle = e => e ? actionActive : actionInactive,
        clusterDivider = n.jsx("div", {
            className: "h-4 w-px shrink-0",
            style: {
                backgroundColor: "var(--reader-border-color)"
            }
        });
    const sectionsToggleLabel = sectionsCollapsed ? "Expand all sections" : "Collapse all sections";
    const markupToggles = readerProfile && Array.isArray(readerProfile.toggles) ? readerProfile.toggles : [];
    const showMarkup = markupToggles.length > 0;
    const showReaderControls = sectionCollapseAvailable || showMarkup;
    const renderMarkupToggle = t => {
        const value = Object.prototype.hasOwnProperty.call(markupState || {}, t.id) ? markupState[t.id] : t.default;
        if ("boolean" === t.type) {
            const on = Boolean(value), label = t.label || t.id;
            return n.jsxs("button", {
                key: t.id,
                className: actionLabel,
                onClick: () => onMarkupChange && onMarkupChange(t.id, !on),
                style: actionStyle(on),
                "aria-label": label,
                "aria-pressed": on,
                title: label,
                children: [ n.jsx(GraduationCap, { size: 16 }), n.jsx("span", { className: "hidden lg:inline", children: label }) ]
            });
        }
        // enum: cycle through options
        const opts = Array.isArray(t.options) ? t.options : [];
        const idx = Math.max(0, opts.findIndex(o => o.value === value));
        const cur = opts[idx] || opts[0] || { value, label: String(value) };
        const active = cur.value !== (opts[0] ? opts[0].value : "off") && cur.value !== "off";
        const next = opts[(idx + 1) % (opts.length || 1)] || cur;
        return n.jsxs("button", {
            key: t.id,
            className: actionLabel,
            onClick: () => onMarkupChange && onMarkupChange(t.id, next.value),
            style: actionStyle(active),
            "aria-label": `${t.label || t.id}: ${cur.label}`,
            title: `${t.label || t.id}: ${cur.label}`,
            children: [ n.jsx(GraduationCap, { size: 16 }), n.jsx("span", { className: "hidden lg:inline", children: `${t.label || t.id}: ${cur.label}` }) ]
        });
    };
    return n.jsx("header", {
        className: "sticky top-0 transition-all duration-200 flex-shrink-0",
        style: {
            backgroundColor: "color-mix(in srgb, var(--reader-bg-primary) 85%, transparent)",
            backdropFilter: "blur(12px)",
            WebkitBackdropFilter: "blur(12px)",
            borderBottom: "1px solid color-mix(in srgb, var(--reader-border-color) 50%, transparent)",
            zIndex: 50
        },
        children: n.jsx("div", {
            className: "px-3 py-2.5 sm:px-6 sm:py-4",
            children: n.jsxs("div", {
                className: "flex flex-row items-center justify-between gap-2 lg:gap-4",
                children: [ n.jsxs("div", {
                    className: "flex min-w-0 items-center gap-2 lg:gap-3",
                    style: {
                        flex: "1 1 50%",
                        minWidth: 0
                    },
                    children: [ onMenuClick && n.jsx("button", {
                        onClick: onMenuClick,
                        className: "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all hover:bg-[var(--reader-bg-tertiary)]",
                        style: {
                            color: "var(--reader-text-primary)"
                        },
                        "aria-label": "Toggle sidebar",
                        title: "Toggle sidebar",
                        children: n.jsxs("svg", {
                            width: 20,
                            height: 20,
                            viewBox: "0 0 24 24",
                            fill: "none",
                            stroke: "currentColor",
                            strokeWidth: "2",
                            strokeLinecap: "round",
                            strokeLinejoin: "round",
                            "aria-hidden": "true",
                            children: [ n.jsx("rect", { width: "18", height: "18", x: "3", y: "3", rx: "2" }), n.jsx("path", { d: "M9 3v18" }) ]
                        })
                    }), n.jsx("button", {
                        onClick: canGoBackInHistory ? onHistoryBack : onFallbackBack,
                        disabled: !canGoBackInHistory && !onFallbackBack,
                        className: "inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-all hover:bg-[var(--reader-bg-tertiary)] disabled:opacity-40 disabled:cursor-not-allowed",
                        style: {
                            color: "var(--reader-text-primary)"
                        },
                        "aria-label": canGoBackInHistory ? "Go to previous article" : "Back to TOC",
                        title: canGoBackInHistory ? "Previous article" : "Back to TOC",
                        children: n.jsx(ee, {
                            size: 18
                        })
                    }), n.jsx("h1", {
                        className: "text-base sm:text-lg font-serif font-medium tracking-wide min-w-0",
                        style: {
                            color: "var(--reader-text-primary)",
                            fontFamily: "var(--font-serif)",
                            display: "-webkit-box",
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: "vertical",
                            overflow: "hidden",
                            wordBreak: "break-word",
                            lineHeight: "1.2"
                        },
                        children: libraryName || "Library"
                    }) ]
                }), n.jsxs("div", {
                    className: "flex min-w-0 items-center gap-1.5 overflow-x-auto pb-0.5 sm:gap-2 lg:shrink-0 lg:max-w-[calc(100vw-14rem)] xl:max-w-none",
                    style: {
                        scrollbarWidth: "none",
                        msOverflowStyle: "none",
                        WebkitOverflowScrolling: "touch"
                    },
                    children: [ n.jsx("button", {
                        onClick: onFallbackBack,
                        className: actionIcon,
                        style: actionInactive,
                        "aria-label": "Libraries",
                        title: "Libraries",
                        children: n.jsx(le, {
                            size: 16
                        })
                    }), n.jsx("button", {
                        onClick: onNotebookClick,
                        className: actionIcon,
                        style: actionInactive,
                        "aria-label": "Notebook",
                        title: "Notebook",
                        children: n.jsx(P, {
                            size: 16
                        })
                    }), n.jsx("button", {
                        onClick: onFlashcardClick,
                        className: actionIcon,
                        style: actionInactive,
                        "aria-label": "Flashcards",
                        title: "Flashcards",
                        children: n.jsx(U, {
                            size: 16
                        })
                    }), showReaderControls && n.jsxs(n.Fragment, {
                        children: [ clusterDivider, sectionCollapseAvailable && n.jsx("button", {
                            className: actionIcon,
                            onClick: onToggleSections,
                            style: actionStyle(sectionsCollapsed),
                            "aria-label": sectionsToggleLabel,
                            "aria-pressed": sectionsCollapsed,
                            title: sectionsToggleLabel,
                            children: sectionsCollapsed ? n.jsx(ChevronsUpDown, {
                                size: 16
                            }) : n.jsxs("svg", {
                                width: "16",
                                height: "16",
                                viewBox: "0 0 24 24",
                                fill: "none",
                                stroke: "currentColor",
                                strokeWidth: "2",
                                strokeLinecap: "round",
                                strokeLinejoin: "round",
                                children: [ n.jsx("path", { d: "m7 20 5-5 5 5" }), n.jsx("path", { d: "m7 4 5 5 5-5" }) ]
                            })
                        }), showMarkup && markupToggles.map(renderMarkupToggle) ]
                    }), n.jsxs("button", {
                        onClick: onToggleHighlights,
                        className: actionLabel,
                        style: actionStyle(isHighlightsVisible),
                        title: isHighlightsVisible ? "Hide Highlights" : "Show Highlights",
                        children: [ n.jsx(te, { size: 16 }), n.jsx("span", { className: "hidden lg:inline", children: "Highlights" }) ]
                    }), clusterDivider, onBookmarkClick && n.jsx("button", {
                        onClick: onBookmarkClick,
                        className: actionIcon,
                        style: actionStyle(isBookmarked),
                        "aria-label": isBookmarked ? "Remove bookmark" : "Add bookmark",
                        title: isBookmarked ? "Remove bookmark" : "Add bookmark",
                        children: n.jsx(G, { size: 16, fill: isBookmarked ? "currentColor" : "none" })
                    }), n.jsx("button", {
                        onClick: onSettingsClick,
                        className: actionIcon,
                        style: actionInactive,
                        "aria-label": "Open settings",
                        title: "Settings",
                        children: n.jsx(re, { size: 16 })
                    }) ]
                }) ]
            })
        })
    });
}

const labelClassName = oe("text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"), br = r.forwardRef(({className: e, ...t}, r) => n.jsx(ne, {
    ref: r,
    className: $e(labelClassName(), e),
    ...t
}));

br.displayName = ne.displayName;

const Separator = r.forwardRef(({className: e, orientation: t = "horizontal", decorative: r = !0, ...o}, a) => n.jsx(ae, {
    ref: a,
    decorative: r,
    orientation: t,
    className: $e("shrink-0 bg-border", "horizontal" === t ? "h-[1px] w-full" : "h-full w-[1px]", e),
    ...o
}));

// ----------------------------------------------------------------
// SettingsModal — reader settings & appearance controls
// ----------------------------------------------------------------
function ReaderSettingsModal({isOpen: isOpen, onClose: onClose, settings: settings, onSettingsChange: onSettingsChange, showTimerOption: showTimerOption, showTimer: showTimer, onShowTimerChange: onShowTimerChange, splitScreenOption: splitScreenOption, splitScreenExplanations: splitScreenExplanations, onSplitScreenChange: onSplitScreenChange, showQuestionStatsOption: showQuestionStatsOption, showQuestionStats: showQuestionStats, onShowQuestionStatsChange: onShowQuestionStatsChange, accentBoldOption: accentBoldOption, accentBoldText: accentBoldText, onAccentBoldChange: onAccentBoldChange, appearanceOption: appearanceOption, appearance: appearance, onAppearanceChange: onAppearanceChange, pageThemeOption: pageThemeOption, pageTheme: pageTheme, pageThemeOptions: pageThemeOptions, onPageThemeChange: onPageThemeChange, questionNavSideOption: questionNavSideOption, questionNavSide: questionNavSide, onQuestionNavSideChange: onQuestionNavSideChange, showIconLabelsOption: showIconLabelsOption, showIconLabels: showIconLabels, onShowIconLabelsChange: onShowIconLabelsChange, toolsOption: toolsOption = !0}) {
    const [contentReady, setContentReady] = r.useState(!1);
    r.useEffect(() => {
        if (isOpen) {
            const id = requestAnimationFrame(() => setContentReady(!0));
            return () => cancelAnimationFrame(id);
        }
        setContentReady(!1);
    }, [isOpen]);
    const {cssVars: cssVars} = Ve(), fontSizeMap = {
        xsmall: 12,
        small: 14,
        normal: 16,
        large: 18,
        xlarge: 20,
        xxlarge: 24,
        xxxlarge: 28
    }, fontSizeKeys = [ "xsmall", "small", "normal", "large", "xlarge", "xxlarge", "xxxlarge" ], currentFontSizeIndex = () => {
        const e = Object.values(fontSizeMap).indexOf(settings.fontSize);
        return e >= 0 ? e : 2;
    }, adjustFontSize = e => {
        const t = currentFontSizeIndex(), r = Math.max(0, Math.min(fontSizeKeys.length - 1, t + e));
        onSettingsChange({
            fontSize: fontSizeMap[fontSizeKeys[r]]
        });
    }, appearancePalettes = {
        light: {
            bg: "#ffffff",
            text: "#333333",
            textSecondary: "#6c757d",
            border: "#e5e7eb"
        },
        dark: {
            bg: "#1a1a1a",
            text: "#e0e0e0",
            textSecondary: "#9ca3af",
            border: "#3a3a3a"
        },
        sepia: {
            bg: "#f4ecd8",
            text: "#5c4a2f",
            textSecondary: "#8a7355",
            border: "#d4c4a8"
        },
        app: {
            bg: cssVars.bgPrimary || "#ffffff",
            text: cssVars.textPrimary || "#333333",
            textSecondary: cssVars.textSecondary || "#6c757d",
            border: cssVars.borderColor || "#e5e7eb"
        }
    };
    const pageThemeColorsForModal = pageTheme && "theme" !== pageTheme ? MINGMING_PAGE_THEMES[normalizePageTheme(pageTheme)] : null;
    const activePalette = pageThemeColorsForModal ? {
        bg: pageThemeColorsForModal.colors.bg,
        text: pageThemeColorsForModal.colors.text,
        textSecondary: pageThemeColorsForModal.colors.contentText,
        border: pageThemeColorsForModal.colors.border
    } : (appearancePalettes[settings.colorTheme] || appearancePalettes.app);
    const pageThemeScrollRef = r.useRef(null);
    const scrollPageThemes = (dir) => {
        const el = pageThemeScrollRef.current;
        el && el.scrollBy({ left: dir * 220, behavior: "smooth" });
    };
    const pageColorBlock = (pageThemeOption && pageThemeOptions && pageThemeOptions.length > 0) && n.jsxs(n.Fragment, {
                            children: [ n.jsx("div", {
                                className: "mb-1.5",
                                children: n.jsx("h3", {
                                    className: "text-sm font-medium mb-1",
                                    style: {
                                        color: activePalette.textSecondary
                                    },
                                    children: "Page color"
                                })
                            }), (() => {
                                const ordered = [ ...pageThemeOptions ].sort((a, b) => (a.id === pageTheme ? -1 : b.id === pageTheme ? 1 : 0));
                                const renderOption = option => n.jsxs("button", {
                                    onClick: () => onPageThemeChange?.(option.id),
                                    className: "flex items-center gap-2 py-2 px-3 rounded-md text-sm transition-all border text-left flex-shrink-0 whitespace-nowrap",
                                    "aria-pressed": pageTheme === option.id,
                                    style: {
                                        backgroundColor: pageTheme === option.id ? "var(--accent-primary, #2563eb)" : "transparent",
                                        color: pageTheme === option.id ? "#ffffff" : activePalette.text,
                                        borderColor: pageTheme === option.id ? "var(--accent-primary, #2563eb)" : activePalette.border
                                    },
                                    children: [ n.jsx("span", {
                                        "aria-hidden": "true",
                                        style: {
                                            width: 16,
                                            height: 16,
                                            borderRadius: 4,
                                            flexShrink: 0,
                                            backgroundColor: option.swatch?.[0] || "#ffffff",
                                            border: `1px solid ${option.swatch?.[1] || activePalette.border}`
                                        }
                                    }), n.jsx("span", {
                                        children: option.label
                                    }) ]
                                }, option.id);
                                return n.jsxs("div", {
                                    className: "flex items-center gap-1",
                                    children: [ n.jsx("button", {
                                        type: "button",
                                        onClick: () => scrollPageThemes(-1),
                                        className: "shrink-0 h-8 w-8 flex items-center justify-center rounded-md border transition-colors hover:opacity-80",
                                        style: {
                                            borderColor: activePalette.border,
                                            color: activePalette.textSecondary,
                                            backgroundColor: "transparent"
                                        },
                                        "aria-label": "Scroll page colors left",
                                        title: "Scroll left",
                                        children: n.jsx("svg", {
                                            viewBox: "0 0 24 24",
                                            width: 16,
                                            height: 16,
                                            fill: "none",
                                            stroke: "currentColor",
                                            strokeWidth: 2,
                                            strokeLinecap: "round",
                                            strokeLinejoin: "round",
                                            "aria-hidden": "true",
                                            children: n.jsx("path", { d: "M15 18l-6-6 6-6" })
                                        })
                                    }), n.jsx("div", {
                                        ref: pageThemeScrollRef,
                                        className: "flex gap-2 overflow-x-auto pb-1 flex-1 min-w-0",
                                        style: {
                                            scrollbarWidth: "thin"
                                        },
                                        children: ordered.map(renderOption)
                                    }), n.jsx("button", {
                                        type: "button",
                                        onClick: () => scrollPageThemes(1),
                                        className: "shrink-0 h-8 w-8 flex items-center justify-center rounded-md border transition-colors hover:opacity-80",
                                        style: {
                                            borderColor: activePalette.border,
                                            color: activePalette.textSecondary,
                                            backgroundColor: "transparent"
                                        },
                                        "aria-label": "Scroll page colors right",
                                        title: "Scroll right",
                                        children: n.jsx("svg", {
                                            viewBox: "0 0 24 24",
                                            width: 16,
                                            height: 16,
                                            fill: "none",
                                            stroke: "currentColor",
                                            strokeWidth: 2,
                                            strokeLinecap: "round",
                                            strokeLinejoin: "round",
                                            "aria-hidden": "true",
                                            children: n.jsx("path", { d: "M9 18l6-6-6-6" })
                                        })
                                    }) ]
                                });
                            })() ]
                        });
    return n.jsx(_e, {
        open: isOpen,
        onOpenChange: e => !e && onClose(),
        children: n.jsxs(qe, {
            side: "right",
            className: "w-full sm:w-[400px] p-0 gap-0",
            hideClose: !0,
            ref: el => {
                if (el) {
                    el.style.setProperty("background-color", activePalette.bg, "important");
                    el.style.setProperty("color", activePalette.text, "important");
                }
            },
            style: {
                backgroundColor: activePalette.bg,
                borderLeft: `1px solid ${activePalette.border}`,
                color: activePalette.text
            },
            children: [ n.jsx(We, {
                className: "sr-only",
                children: "Settings"
            }), n.jsx(Pe, {
                className: "sr-only",
                children: "Customize your reading experience and preferences"
            }), n.jsxs("div", {
                className: "h-full flex flex-col",
                children: [ n.jsx("div", {
                    className: "flex-shrink-0",
                    style: {
                        borderBottom: `1px solid ${activePalette.border}`
                    },
                    children: n.jsxs("div", {
                        className: "flex items-center justify-between px-4 sm:px-6 py-3 sm:py-4",
                        children: [ n.jsx("h2", {
                            className: "text-lg sm:text-xl font-bold",
                            style: {
                                color: activePalette.text
                            },
                            children: "Settings"
                        }), n.jsx("button", {
                            onClick: onClose,
                            className: "p-2 rounded-full transition-all duration-200 focus:outline-none active:scale-95",
                            style: {
                                color: activePalette.textSecondary,
                                backgroundColor: "transparent"
                            },
                            onMouseEnter: e => {
                                e.currentTarget.style.backgroundColor = activePalette.border, e.currentTarget.style.color = activePalette.text;
                            },
                            onMouseLeave: e => {
                                e.currentTarget.style.backgroundColor = "transparent", e.currentTarget.style.color = activePalette.textSecondary;
                            },
                            "aria-label": "Close settings",
                            children: n.jsx(k, {
                                size: 20
                            })
                        }) ]
                    })
                }), contentReady && n.jsxs("div", {
                    className: "flex-1 overflow-y-auto px-4 sm:px-6 py-3 sm:py-4 space-y-2 sm:space-y-3",
                    children: [ appearanceOption && n.jsxs(n.Fragment, {
                        children: [ n.jsxs("div", {
                            children: [ n.jsx("h3", {
                                className: "text-sm font-medium mb-4",
                                style: {
                                    color: activePalette.textSecondary
                                },
                                children: "Appearance"
                            }), n.jsxs("div", {
                                className: "flex gap-2",
                                children: [ n.jsx("button", {
                                    onClick: () => onAppearanceChange?.("nbme"),
                                    className: "flex-1 py-1.5 px-2.5 rounded-md text-sm font-medium transition-all border",
                                    style: {
                                        backgroundColor: "nbme" === appearance ? "var(--accent-primary, #2563eb)" : "transparent",
                                        color: "nbme" === appearance ? "#ffffff" : activePalette.text,
                                        borderColor: "nbme" === appearance ? "var(--accent-primary, #2563eb)" : activePalette.border
                                    },
                                    children: "NBME"
                                }), n.jsx("button", {
                                    onClick: () => onAppearanceChange?.("mingming"),
                                    className: "flex-1 py-1.5 px-2.5 rounded-md text-sm font-medium transition-all border",
                                    style: {
                                        backgroundColor: "mingming" === appearance ? "var(--accent-primary, #2563eb)" : "transparent",
                                        color: "mingming" === appearance ? "#ffffff" : activePalette.text,
                                        borderColor: "mingming" === appearance ? "var(--accent-primary, #2563eb)" : activePalette.border
                                    },
                                    children: "MingMing"
                                }), n.jsx("button", {
                                    onClick: () => onAppearanceChange?.("amboss"),
                                    className: "flex-1 py-1.5 px-2.5 rounded-md text-sm font-medium transition-all border",
                                    style: {
                                        backgroundColor: "amboss" === appearance ? "var(--accent-primary, #2563eb)" : "transparent",
                                        color: "amboss" === appearance ? "#ffffff" : activePalette.text,
                                        borderColor: "amboss" === appearance ? "var(--accent-primary, #2563eb)" : activePalette.border
                                    },
                                    children: "AMBOSS"
                                }) ]
                            }) ]
                        }), pageColorBlock, questionNavSideOption && n.jsxs(n.Fragment, {
                            children: [ n.jsx("div", {
                                className: "mb-1.5 mt-1",
                                children: n.jsx("h3", {
                                    className: "text-sm font-medium mb-2",
                                    style: {
                                        color: activePalette.textSecondary
                                    },
                                    children: "Question navigator"
                                })
                            }), n.jsxs("div", {
                                className: "flex gap-2",
                                children: [ n.jsx("button", {
                                    onClick: () => onQuestionNavSideChange?.("left"),
                                    className: "flex-1 py-1.5 px-2.5 rounded-md text-sm font-medium transition-all border",
                                    "aria-pressed": "left" === questionNavSide,
                                    style: {
                                        backgroundColor: "left" === questionNavSide ? "var(--accent-primary, #2563eb)" : "transparent",
                                        color: "left" === questionNavSide ? "#ffffff" : activePalette.text,
                                        borderColor: "left" === questionNavSide ? "var(--accent-primary, #2563eb)" : activePalette.border
                                    },
                                    children: "Left"
                                }), n.jsx("button", {
                                    onClick: () => onQuestionNavSideChange?.("right"),
                                    className: "flex-1 py-1.5 px-2.5 rounded-md text-sm font-medium transition-all border",
                                    "aria-pressed": "right" === questionNavSide,
                                    style: {
                                        backgroundColor: "right" === questionNavSide ? "var(--accent-primary, #2563eb)" : "transparent",
                                        color: "right" === questionNavSide ? "#ffffff" : activePalette.text,
                                        borderColor: "right" === questionNavSide ? "var(--accent-primary, #2563eb)" : activePalette.border
                                    },
                                    children: "Right"
                                }) ]
                            }) ]
                        }), n.jsx(Separator, {
                            style: {
                                backgroundColor: activePalette.border
                            }
                        }) ]
                    }), !appearanceOption && pageColorBlock, n.jsxs("div", {
                        children: [ n.jsx("h3", {
                            className: "text-sm font-medium mb-4",
                            style: {
                                color: activePalette.textSecondary
                            },
                            children: "Reading"
                        }), n.jsxs("div", {
                            className: "mb-1.5",
                            children: [ n.jsx(br, {
                                className: "text-sm font-medium mb-3 block",
                                style: {
                                    color: activePalette.text
                                },
                                children: "Text size"
                            }), n.jsxs("div", {
                                className: "flex items-center gap-2",
                                children: [ n.jsx("button", {
                                    onClick: () => adjustFontSize(-1),
                                    className: "w-10 h-10 p-0 rounded-md flex items-center justify-center transition-colors disabled:opacity-50",
                                    disabled: 0 === currentFontSizeIndex(),
                                    style: {
                                        border: `1px solid ${activePalette.border}`,
                                        backgroundColor: activePalette.bg,
                                        color: activePalette.text
                                    },
                                    children: n.jsx(L, {
                                        size: 18,
                                        strokeWidth: 3
                                    })
                                }), n.jsxs("div", {
                                    className: "flex-1 flex flex-col items-center justify-center",
                                    children: [ n.jsx("span", {
                                        className: "text-3xl font-medium",
                                        style: {
                                            color: activePalette.text
                                        },
                                        children: "Aa"
                                    }), n.jsx("span", {
                                        className: "text-xs mt-1 capitalize",
                                        style: {
                                            color: activePalette.textSecondary
                                        },
                                        children: fontSizeKeys[currentFontSizeIndex()] + " · " + Object.values(fontSizeMap)[currentFontSizeIndex()] + " px"
                                    }) ]
                                }), n.jsx("button", {
                                    onClick: () => adjustFontSize(1),
                                    className: "w-10 h-10 p-0 rounded-md flex items-center justify-center transition-colors disabled:opacity-50",
                                    disabled: currentFontSizeIndex() === fontSizeKeys.length - 1,
                                    style: {
                                        border: `1px solid ${activePalette.border}`,
                                        backgroundColor: activePalette.bg,
                                        color: activePalette.text
                                    },
                                    children: n.jsx(I, {
                                        size: 18,
                                        strokeWidth: 3
                                    })
                                }) ]
                            }) ]
                        }) ]
                    }), n.jsx(Separator, {
                        style: {
                            backgroundColor: activePalette.border
                        }
                    }), toolsOption && n.jsxs("div", {

                        children: [ n.jsx("h3", {
                            className: "text-sm font-medium mb-4",
                            style: {
                                color: activePalette.textSecondary
                            },
                            children: "Tools"
                        }), n.jsxs("div", {
                            className: "space-y-1",
                            children: [ n.jsxs("div", {
                                className: "py-2",
                                children: [ n.jsx(br, {
                                    className: "text-sm font-normal mb-2 block",
                                    style: {
                                        color: activePalette.text
                                    },
                                    children: "Highlighter"
                                }), n.jsx("div", {
                                    className: "flex gap-2 mt-2",
                                    children: HIGHLIGHT_COLOR_PRESETS.map(e => n.jsx("button", {
                                        className: "w-8 h-8 rounded-full border-2 transition-all " + (settings.defaultHighlighter === e.color ? "border-gray-600 scale-110" : "border-gray-300"),
                                        style: {
                                            backgroundColor: e.color
                                        },
                                        onClick: () => onSettingsChange({
                                            defaultHighlighter: e.color
                                        }),
                                        "aria-label": `${e.name} highlighter`
                                    }, e.id))
                                }) ]
                            }), n.jsxs("div", {
                                className: "flex items-center justify-between py-1.5",
                                children: [ n.jsx(br, {
                                    htmlFor: "multicolor",
                                    className: "text-sm font-normal cursor-pointer",
                                    style: {
                                        color: settings.autoHighlight ? activePalette.textSecondary : activePalette.text,
                                        opacity: settings.autoHighlight ? .5 : 1
                                    },
                                    children: "Multicolor highlights"
                                }), n.jsx(wt, {
                                    id: "multicolor",
                                    checked: settings.multicolorHighlighting,
                                    disabled: settings.autoHighlight,
                                    onCheckedChange: e => onSettingsChange({
                                        multicolorHighlighting: e
                                    })
                                }) ]
                            }), n.jsxs("div", {
                                className: "flex items-center justify-between py-1.5",
                                children: [ n.jsx(br, {
                                    htmlFor: "autoHighlight",
                                    className: "text-sm font-normal cursor-pointer",
                                    style: {
                                        color: activePalette.text
                                    },
                                    children: "Auto-highlight selection"
                                }), n.jsx(wt, {
                                    id: "autoHighlight",
                                    checked: settings.autoHighlight,
                                    onCheckedChange: e => onSettingsChange({
                                        autoHighlight: e,
                                        ...e ? {
                                            multicolorHighlighting: !1
                                        } : {}
                                    })
                                }) ]
                            }), n.jsxs("div", {
                                className: "flex items-center justify-between py-1.5",
                                children: [ n.jsx(br, {
                                    htmlFor: "flashcard",
                                    className: "text-sm font-normal cursor-pointer",
                                    style: {
                                        color: activePalette.text
                                    },
                                    children: "Save to flashcards"
                                }), n.jsx(wt, {
                                    id: "flashcard",
                                    checked: settings.addToFlashcard,
                                    onCheckedChange: e => onSettingsChange({
                                        addToFlashcard: e
                                    })
                                }) ]
                            }), n.jsxs("div", {
                                className: "flex items-center justify-between py-1.5",
                                children: [ n.jsx(br, {
                                    htmlFor: "notebook",
                                    className: "text-sm font-normal cursor-pointer",
                                    style: {
                                        color: activePalette.text
                                    },
                                    children: "Save to notebook"
                                }), n.jsx(wt, {
                                    id: "notebook",
                                    checked: settings.addToNotebook,
                                    onCheckedChange: e => onSettingsChange({
                                        addToNotebook: e
                                    })
                                }) ]
                            }), n.jsxs("div", {
                                className: "flex items-center justify-between py-1.5",
                                children: [ n.jsx(br, {
                                    htmlFor: "aiChatbot",
                                    className: "text-sm font-normal cursor-pointer",
                                    style: {
                                        color: activePalette.text
                                    },
                                    children: "AI chatbot"
                                }), n.jsx(wt, {
                                    id: "aiChatbot",
                                    checked: settings.aiChatbot,
                                    onCheckedChange: e => onSettingsChange({
                                        aiChatbot: e
                                    })
                                }) ]
                            }), n.jsxs("div", {
                                className: "flex items-center justify-between py-1.5",
                                children: [ n.jsx(br, {
                                    htmlFor: "mediaSidebar",
                                    className: "text-sm font-normal cursor-pointer",
                                    style: {
                                        color: activePalette.text
                                    },
                                    children: "Media sidebar"
                                }), n.jsx(wt, {
                                    id: "mediaSidebar",
                                    checked: settings.showMediaSidebar ?? !0,
                                    onCheckedChange: e => onSettingsChange({
                                        showMediaSidebar: e
                                    })
                                }) ]
                            }) ]
                        }) ]
                    }), (showTimerOption || splitScreenOption || showQuestionStatsOption || accentBoldOption || showIconLabelsOption) && n.jsxs(n.Fragment, {
                        children: [ n.jsx(Separator, {
                            style: {
                                backgroundColor: activePalette.border
                            }
                        }), n.jsxs("div", {
                            children: [ n.jsx("h3", {
                                className: "text-sm font-medium mb-4",
                                style: {
                                    color: activePalette.textSecondary
                                },
                                children: "Session"
                            }), n.jsxs("div", {
                                className: "space-y-1",
                                children: [ showTimerOption && n.jsxs("div", {
                                    className: "flex items-center justify-between py-1.5",
                                    children: [ n.jsx(br, {
                                        htmlFor: "showTimer",
                                        className: "text-sm font-normal cursor-pointer",
                                        style: {
                                            color: activePalette.text
                                        },
                                        children: "Timer"
                                    }), n.jsx(wt, {
                                        id: "showTimer",
                                        checked: showTimer ?? !0,
                                        onCheckedChange: e => onShowTimerChange?.(e)
                                    }) ]
                                }), splitScreenOption && n.jsxs("div", {
                                    className: "flex items-center justify-between py-1.5",
                                    children: [ n.jsx(br, {
                                        htmlFor: "splitScreen",
                                        className: "text-sm font-normal cursor-pointer",
                                        style: {
                                            color: activePalette.text
                                        },
                                        children: "Split view"
                                    }), n.jsx(wt, {
                                        id: "splitScreen",
                                        checked: splitScreenExplanations ?? !0,
                                        onCheckedChange: e => onSplitScreenChange?.(e)
                                    }) ]
                                }), showQuestionStatsOption && n.jsxs("div", {
                                    className: "flex items-center justify-between py-1.5",
                                    children: [ n.jsx(br, {
                                        htmlFor: "showQuestionStats",
                                        className: "text-sm font-normal cursor-pointer",
                                        style: {
                                            color: activePalette.text
                                        },
                                        children: "Question stats"
                                    }), n.jsx(wt, {
                                        id: "showQuestionStats",
                                        checked: showQuestionStats ?? !0,
                                        onCheckedChange: e => onShowQuestionStatsChange?.(e)
                                    }) ]
                                }), accentBoldOption && n.jsxs("div", {
                                    className: "flex items-center justify-between py-1.5",
                                    children: [ n.jsx(br, {
                                        htmlFor: "accentBoldText",
                                        className: "text-sm font-normal cursor-pointer",
                                        style: {
                                            color: activePalette.text
                                        },
                                        children: "Accent Bold in Explanations"
                                    }), n.jsx(wt, {
                                        id: "accentBoldText",
                                        checked: accentBoldText ?? !0,
                                        onCheckedChange: e => onAccentBoldChange?.(e)
                                    }) ]
                                }), showIconLabelsOption && n.jsxs("div", {
                                    className: "flex items-center justify-between py-1.5",
                                    children: [ n.jsx(br, {
                                        htmlFor: "showIconLabels",
                                        className: "text-sm font-normal cursor-pointer",
                                        style: {
                                            color: activePalette.text
                                        },
                                        children: "Show icon labels"
                                    }), n.jsx(wt, {
                                        id: "showIconLabels",
                                        checked: showIconLabels ?? !1,
                                        onCheckedChange: e => onShowIconLabelsChange?.(e)
                                    }) ]
                                }) ]
                            }) ]
                        }) ]
                    }) ]
                }) ]
            }) ]
        })
    });
}

function filterTreeByQuery(e, t) {
    const r = t.toLowerCase().trim();
    return r ? e.reduce((e, n) => {
        const o = n.name.toLowerCase().includes(r), a = n.children ? filterTreeByQuery(n.children, t) : [];
        return (o || a.length > 0) && e.push({
            ...n,
            children: a.length > 0 ? a : n.children,
            isExpanded: a.length > 0 || n.isExpanded
        }), e;
    }, []) : e;
}

// ----------------------------------------------------------------
// MedicalLibraryViewer — category navigation & TOC sidebar
// ----------------------------------------------------------------
function LibraryNavigationSidebar({isOpen: e, categories: t, tocEntries: o, navigationTree: s, currentArticleId: i, currentArticleTitle: l, onSectionSelect: c, onArticleSelect: m, onTOCExpand: u, databaseConfig: h, isMobile: p = !1, width: sidebarWidth, fontSize: mmTocFontSize}) {
    const [activeView, setActiveView] = r.useState("toc"), [searchQuery, setSearchQuery] = r.useState(""), [expandedCategories, setExpandedCategories] = r.useState(new Set([ "allergy" ])), [expandedHeadings, setExpandedHeadings] = r.useState(new Set), {bookmarks: bookmarks} = useBookmarks(h?.id), tocDrilldown = resolveReaderCapabilities(h).has(READER_CAPABILITY.TOC_DRILLDOWN) && o && o.length > 0, [drillPath, setDrillPath] = r.useState([]), [tocSearchResults, setTocSearchResults] = r.useState([]), searchInputRef = r.useRef(null);
    r.useEffect(() => {
        if ("search" === activeView) searchInputRef.current?.focus();
    }, [ activeView ]);
    r.useEffect(() => {
        if (!searchQuery.trim() || tocDrilldown || !h?.id) { setTocSearchResults([]); return; }
        const t = setTimeout(async () => {
            try { setTocSearchResults(await readerService.searchTOC(h, searchQuery.trim())); } catch { setTocSearchResults([]); }
        }, 300);
        return () => clearTimeout(t);
    }, [ searchQuery, h, tocDrilldown ]);
    const drilledEntries = r.useMemo(() => {
        if (!tocDrilldown || !o) return [];
        if (0 === drillPath.length) return o;
        let e = o;
        for (const t of drillPath) {
            let r = e.find(e => e.id === t.id);
            if (!r) {
                const n = e => {
                    for (const r of e) {
                        if (r.id === t.id) return r;
                        if (r.children?.length) {
                            const e = n(r.children);
                            if (e) return e;
                        }
                    }
                };
                r = n(e);
            }
            if (!(r?.children && r.children.length > 0)) return [];
            e = r.children;
        }
        return e;
    }, [ tocDrilldown, o, drillPath ]), entriesAllHaveChildren = r.useMemo(() => {
        const e = drilledEntries.filter(e => "group" === e.kind);
        return e.length > 0 && e.every(e => e.children && e.children.length > 0);
    }, [ drilledEntries ]), filteredDrillEntries = r.useMemo(() => {
        if (!searchQuery.trim()) return drilledEntries;
        if (tocSearchResults.length > 0 && !tocDrilldown) return tocSearchResults;
        const e = searchQuery.toLowerCase();
        return entriesAllHaveChildren ? drilledEntries.filter(t => !!t.name.toLowerCase().includes(e) || t.children?.some(t => t.name.toLowerCase().includes(e))) : drilledEntries.filter(t => t.name.toLowerCase().includes(e));
    }, [ drilledEntries, entriesAllHaveChildren, searchQuery, tocSearchResults, tocDrilldown ]), articleSearchResults = r.useMemo(() => {
        if (!searchQuery.trim()) return null;
        if (tocSearchResults.length > 0 && !tocDrilldown) return tocSearchResults;
        return null;
    }, [ searchQuery, tocSearchResults, tocDrilldown ]), selectResolvedEntry = e => {
        if ("article" === e.kind && e.docKey) { setSelectedTocId(e.id), m(String(e.docKey)); return; }
        if (u && e.id) { u(e.id); return; }
    },
    selectEntry = async e => {
        if (searchQuery.trim() && tocSearchResults.length > 0 && !tocDrilldown) { selectResolvedEntry(e); return; }
        if ("article" === e.kind && e.docKey) { setSelectedTocId(e.id), m(String(e.docKey)); return; }
        u && await u(e.id), setDrillPath(t => [ ...t, e ]);
    }, prevTopicCountRef = r.useRef(0);
    r.useEffect(() => {
        if (tocDrilldown && drillPath.length !== prevTopicCountRef.current) {
            prevTopicCountRef.current = drillPath.length;
            for (const e of drilledEntries) "group" === e.kind && !(e.children && e.children.length) && u && u(e.id);
        }
    }, [ tocDrilldown, drillPath.length, drilledEntries, u ]);
    const filteredTocEntries = r.useMemo(() => {
        if (articleSearchResults && !tocDrilldown) return articleSearchResults;
        return o ? filterTreeByQuery(o, searchQuery) : void 0;
    }, [ o, searchQuery, articleSearchResults, tocDrilldown ]), filteredCategories = r.useMemo(() => function(e, t) {
        const r = t.toLowerCase().trim();
        return r ? e.reduce((e, t) => {
            const n = t.name.toLowerCase().includes(r), o = t.articles.filter(e => e.title.toLowerCase().includes(r));
            return (n || o.length > 0) && e.push({
                ...t,
                articles: n ? t.articles : o
            }), e;
        }, []) : e;
    }(t, searchQuery), [ t, searchQuery ]), filteredHeadings = r.useMemo(() => s ? function(e, t) {
        const r = t.toLowerCase().trim();
        return r ? e.filter(e => e.label.toLowerCase().includes(r)) : e;
    }(s, searchQuery) : void 0, [ s, searchQuery ]), [currentArticleExpanded, setCurrentArticleExpanded] = r.useState(!0),
    // Which row the user actually clicked. One document can sit under several
    // branches (a measured library lists "Tuberculosis" nine times), so matching
    // by document id alone would light up every copy. The clicked row wins;
    // without one (history, bookmark, deep link) the FIRST row for the document
    // is used.
    [selectedTocId, setSelectedTocId] = r.useState(null),
    tocRowById = r.useMemo(() => {
        const byId = new Map;
        const walk = rows => {
            for (const row of rows || []) byId.set(row.id, row), walk(row.children);
        };
        return walk(o), byId;
    }, [ o ]),
    firstTocRowIdByDocKey = r.useMemo(() => {
        const first = new Map;
        const walk = rows => {
            for (const row of rows || []) {
                row.docKey && !first.has(String(row.docKey)) && first.set(String(row.docKey), row.id), walk(row.children);
            }
        };
        return walk(o), first;
    }, [ o ]),
    focusedTocRowId = (() => {
        const clicked = selectedTocId ? tocRowById.get(selectedTocId) : null;
        if (clicked && "article" === clicked.kind && String(clicked.docKey) === String(i)) return clicked.id;
        const first = firstTocRowIdByDocKey.get(String(i));
        return void 0 === first ? null : first;
    })(), renderNavRow = (e, t = 0) => {
        // The row's role is derived (toc-classify.js) from the database, not
        // read off `leaf` - one library inverts that column. `docKey` is the id
        // of the document the row actually opens, which for a stale-docId
        // library is the only id that resolves.
        const isAnchor = "anchor" === e.kind, isGroup = "group" === e.kind, isArticle = "article" === e.kind, isUnavailable = "unavailable" === e.kind;
        const anchorId = isAnchor ? String(e.section ?? "").trim() || ("string" == typeof e.id && e.id.startsWith("section-") ? String(e.id).replace("section-", "") : "") || null : null;
        // Groups and articles expand/collapse in the TOC (articles reveal in-document
        // sections/headings - real TOC anchors or, once loaded, the doc navigation
        // tree). Every expandable row shows a chevron, never a book/file icon.
        const expandable = isGroup || isArticle;
        const expanded = e.isExpanded || !1, focused = isArticle && e.id === focusedTocRowId;
        const muted = isUnavailable, color = focused ? "var(--reader-accent-primary)" : "var(--reader-text-primary)";
        return n.jsxs("div", {
            children: [ n.jsxs("button", {
                onClick: () => {
                    if (isAnchor) { anchorId && c(anchorId); return; }
                    if (isArticle) {
                        if (!e.docKey) return void Se.warn("Sidebar", `TOC row "${e.name}" names no document in this database`);
                        // Clicking the open, expanded article collapses its subtopics;
                        // clicking any other article opens it and reveals them.
                        if (focused && expanded) { u && u(e.id); return; }
                        setSelectedTocId(e.id), m(String(e.docKey));
                        if (!expanded) u && u(e.id);
                        return;
                    }
                    isGroup && e.id && u && u(e.id);
                },
                disabled: muted,
                title: muted ? "Not included in this database" : void 0,
                className: "flex items-center gap-2 w-full px-4 py-2 transition-colors text-sm",
                style: {
                    paddingLeft: 16 * (t + 1) + "px",
                    color: color,
                    backgroundColor: focused ? "var(--reader-bg-tertiary)" : "transparent",
                    fontWeight: focused ? 600 : 400,
                    opacity: muted ? .45 : 1
                },
                onMouseEnter: e => { muted || (e.currentTarget.style.backgroundColor = "var(--reader-bg-tertiary)"); },
                onMouseLeave: e => { focused || (e.currentTarget.style.backgroundColor = "transparent"); },
                children: [ isAnchor ? n.jsx(q, {
                    size: 12,
                    style: { opacity: .4 }
                }) : expandable ? expanded ? n.jsx(d, { size: 16 }) : n.jsx(q, { size: 16 }) : n.jsx(le, { size: 16, style: { opacity: .5 } }), n.jsx(ft, {
                    html: e.name,
                    tag: "span",
                    className: "flex-1 text-left truncate",
                    sanitizeLevel: "MEDICAL"
                }) ]
            }), expanded && e.children && e.children.length > 0 && n.jsx("div", {
                children: e.children.map(e => renderNavRow(e, t + 1))
            }) ]
        }, e.id);
    }, validBookmarkCount = bookmarks.filter(e => {
        const id = e.article_id ?? e.articleId;
        return null != id && id !== "" && id !== "undefined" && id !== "null";
    }).length;
    const viewBtn = (id, label, icon, badge) => {
        const active = activeView === id;
        return n.jsxs("button", {
            onClick: () => setActiveView(id),
            className: "mm-reader-nav-btn flex flex-1 items-center justify-center gap-1.5 px-2 py-2 text-xs font-medium rounded-md transition-colors min-w-0",
            style: {
                color: active ? "var(--reader-accent-primary)" : "var(--reader-text-secondary)",
                backgroundColor: active ? "var(--reader-bg-tertiary)" : "transparent"
            },
            "aria-pressed": active,
            "aria-label": label,
            title: label,
            children: [ n.jsx("span", { className: "flex-shrink-0 inline-flex", children: icon }), n.jsx("span", { className: "mm-reader-nav-label truncate", children: label }), badge ? n.jsx("span", {
                className: "mm-reader-nav-label mm-reader-nav-badge ml-0.5 text-[10px] px-1.5 py-0.5 rounded-full flex-shrink-0",
                style: { backgroundColor: "var(--reader-accent-primary)", color: "white" },
                children: badge
            }) : null ]
        }, id);
    };
    const searchList = (() => {
        if (!searchQuery.trim()) return n.jsx("div", { className: "px-4 py-8 text-center text-sm", style: { color: "var(--reader-text-secondary)" }, children: "Type to search" });
        if (tocDrilldown) {
            return 0 === filteredDrillEntries.length ? n.jsx("div", { className: "px-4 py-8 text-center text-sm", style: { color: "var(--reader-text-secondary)" }, children: "No matching topics" }) : n.jsx("div", { children: filteredDrillEntries.map(e => {
                const isArticle = "article" === e.kind, focused = isArticle && String(e.docKey) === String(i), a = e.children?.length, expandable = "group" === e.kind || (isArticle && e.hasChildren);
                return n.jsxs("button", {
                    onClick: () => selectEntry(e),
                    disabled: "unavailable" === e.kind,
                    className: "flex items-center gap-3 w-full px-4 py-3 text-sm transition-colors text-left",
                    style: { color: focused ? "var(--reader-accent-primary)" : "var(--reader-text-primary)", backgroundColor: focused ? "var(--reader-bg-tertiary)" : "transparent", fontWeight: focused ? 600 : 400, borderBottom: "1px solid var(--reader-border-color)", opacity: "unavailable" === e.kind ? .45 : 1 },
                    onMouseEnter: e => !focused && (e.currentTarget.style.backgroundColor = "var(--reader-bg-tertiary)"),
                    onMouseLeave: e => !focused && (e.currentTarget.style.backgroundColor = "transparent"),
                    children: [ expandable ? n.jsx(q, { size: 16, className: "flex-shrink-0", style: { opacity: .7 } }) : isArticle ? focused ? n.jsx(ie, { size: 16, className: "flex-shrink-0" }) : n.jsx(le, { size: 16, className: "flex-shrink-0", style: { opacity: .5 } }) : n.jsx(ce, { size: 16, className: "flex-shrink-0", style: { opacity: .5 } }), n.jsx(ft, { html: e.name, tag: "span", className: "flex-1 truncate", sanitizeLevel: "MEDICAL" }), "group" === e.kind && a ? n.jsx("span", { className: "text-xs flex-shrink-0", style: { color: "var(--reader-text-secondary)" }, children: a }) : null ]
                }, e.id);
            }) });
        }
        if (tocSearchResults.length > 0) return n.jsx("div", { children: tocSearchResults.map(e => renderNavRow(e, 0)) });
        const hasToc = filteredTocEntries && filteredTocEntries.length > 0, hasCat = filteredCategories && filteredCategories.length > 0, hasHead = filteredHeadings && filteredHeadings.length > 0;
        if (!hasToc && !hasCat && !hasHead) return n.jsx("div", { className: "px-4 py-8 text-center text-sm", style: { color: "var(--reader-text-secondary)" }, children: "No results found" });
        return n.jsxs(n.Fragment, { children: [
            hasToc ? filteredTocEntries.map(e => renderNavRow(e, 0)) : null,
            hasCat ? filteredCategories.map(e => n.jsxs("div", { children: [ n.jsxs("button", { onClick: () => { const t = e.id; setExpandedCategories(e => { const r = new Set(e); return r.has(t) ? r.delete(t) : r.add(t), r; }); }, className: "flex items-center gap-2 w-full px-4 py-2 transition-colors text-sm", style: { color: "var(--reader-text-primary)" }, onMouseEnter: e => e.currentTarget.style.backgroundColor = "var(--reader-bg-tertiary)", onMouseLeave: e => e.currentTarget.style.backgroundColor = "transparent", children: [ e.articles.length > 0 ? (expandedCategories.has(e.id) ? n.jsx(d, { size: 16 }) : n.jsx(q, { size: 16 })) : ("book" === e.icon ? n.jsx(le, { size: 18 }) : n.jsx(ce, { size: 18 })), n.jsx("span", { className: "flex-1 text-left font-normal", children: e.name }) ] }), expandedCategories.has(e.id) && e.articles.length > 0 && n.jsx("div", { className: "ml-4", children: e.articles.map(e => { const t = e.isActive || e.id === i; return n.jsx("div", { children: n.jsxs("button", { onClick: () => { m && m(e.id); }, className: "flex items-center gap-2 w-full px-4 py-2 transition-colors text-sm", style: { backgroundColor: t ? "var(--reader-bg-tertiary)" : "transparent", color: t ? "var(--reader-accent-primary)" : "var(--reader-text-primary)" }, onMouseEnter: e => !t && (e.currentTarget.style.backgroundColor = "var(--reader-bg-tertiary)"), onMouseLeave: e => !t && (e.currentTarget.style.backgroundColor = "transparent"), children: [ t ? n.jsx(ie, { size: 16, style: { color: "var(--reader-accent-primary)" } }) : null, n.jsx("span", { className: "flex-1 text-left text-sm font-normal", children: e.title }) ] }) }, e.id); }) }) ] }, e.id)) : null,
            hasHead ? n.jsxs("div", { className: "mb-2", children: filteredHeadings.filter(e => 0 === e.level).map(e => n.jsxs("button", { onClick: () => c(e.id), className: "flex items-center gap-2 w-full pl-8 pr-4 py-1.5 transition-all duration-150 text-sm", style: { color: "var(--reader-text-primary)", fontWeight: "500", fontFamily: "var(--font-sans)" }, onMouseEnter: e => { e.currentTarget.style.backgroundColor = "var(--reader-bg-tertiary)"; }, onMouseLeave: e => { e.currentTarget.style.backgroundColor = "transparent"; }, children: [ n.jsx(q, { size: 12, style: { opacity: .3 } }), n.jsx("span", { className: "flex-1 text-left truncate", style: { lineHeight: "1.4" }, children: e.label }) ] }, e.id)) }) : null
        ] });
    })();
    const tocList = tocDrilldown ? n.jsxs("div", {
        children: [ drillPath.length > 0 && n.jsxs("button", {
            onClick: () => { setDrillPath(e => e.slice(0, -1)); },
            className: "flex items-center gap-2 w-full px-4 py-3 text-sm font-medium transition-colors",
            style: { color: "var(--reader-accent-primary)", borderBottom: "1px solid var(--reader-border-color)" },
            onMouseEnter: e => e.currentTarget.style.backgroundColor = "var(--reader-bg-tertiary)",
            onMouseLeave: e => e.currentTarget.style.backgroundColor = "transparent",
            children: [ n.jsx(ee, { size: 16 }), n.jsx("span", { className: "truncate", children: drillPath.length > 1 ? drillPath[drillPath.length - 2].name : "All Topics" }) ]
        }), drillPath.length > 0 && n.jsx("div", { className: "px-4 py-2.5 text-xs font-semibold uppercase tracking-wider", style: { color: "var(--reader-text-secondary)", borderBottom: "1px solid var(--reader-border-color)", backgroundColor: "var(--reader-bg-secondary)" }, children: n.jsx(ft, { html: drillPath[drillPath.length - 1].name, tag: "span", sanitizeLevel: "MEDICAL" }) }), 0 === drilledEntries.length ? n.jsx("div", { className: "px-4 py-8 text-center text-sm", style: { color: "var(--reader-text-secondary)" }, children: drillPath.length > 0 ? "Loading..." : "No topics" }) : entriesAllHaveChildren ? drilledEntries.map(e => {
            if ("group" === e.kind) {
                const t = e.children || [];
                return n.jsxs("div", { children: [ n.jsxs("div", { className: "px-4 py-2.5 text-xs font-semibold uppercase tracking-wider", style: { color: "var(--reader-text-secondary)", backgroundColor: "var(--reader-bg-secondary)", borderBottom: "1px solid var(--reader-border-color)" }, children: [ n.jsx(ft, { html: e.name, tag: "span", sanitizeLevel: "MEDICAL" }), t.length > 0 && n.jsxs("span", { style: { marginLeft: "0.5rem", opacity: .6 }, children: [ "(", t.length, ")" ] }) ] }), t.length > 0 ? t.map(e => { const isArticle = "article" === e.kind, focused = isArticle && String(e.docKey) === String(i); return n.jsxs("button", { onClick: () => selectEntry(e), disabled: "unavailable" === e.kind, className: "flex items-center gap-3 w-full px-4 py-3 text-sm transition-colors text-left", style: { color: focused ? "var(--reader-accent-primary)" : "var(--reader-text-primary)", backgroundColor: focused ? "var(--reader-bg-tertiary)" : "transparent", fontWeight: focused ? 600 : 400, borderBottom: "1px solid var(--reader-border-color)", opacity: "unavailable" === e.kind ? .45 : 1 }, onMouseEnter: e => !focused && (e.currentTarget.style.backgroundColor = "var(--reader-bg-tertiary)"), onMouseLeave: e => !focused && (e.currentTarget.style.backgroundColor = "transparent"), children: [ isArticle ? focused ? n.jsx(ie, { size: 16, className: "flex-shrink-0" }) : n.jsx(le, { size: 16, className: "flex-shrink-0", style: { opacity: .5 } }) : n.jsx(q, { size: 16, className: "flex-shrink-0", style: { opacity: .5 } }), n.jsx(ft, { html: e.name, tag: "span", className: "flex-1", sanitizeLevel: "MEDICAL" }), "group" === e.kind && n.jsx(q, { size: 16, style: { color: "var(--reader-text-secondary)" } }) ] }, e.id); }) : n.jsx("div", { className: "px-4 py-3 text-sm", style: { color: "var(--reader-text-secondary)", opacity: .6 }, children: "Loading..." }) ] }, e.id);
            }
            const focused = "article" === e.kind && String(e.docKey) === String(i);
            return n.jsxs("button", { onClick: () => selectEntry(e), disabled: "unavailable" === e.kind, className: "flex items-center gap-3 w-full px-4 py-3 text-sm transition-colors text-left", style: { color: focused ? "var(--reader-accent-primary)" : "var(--reader-text-primary)", backgroundColor: focused ? "var(--reader-bg-tertiary)" : "transparent", fontWeight: focused ? 600 : 400, borderBottom: "1px solid var(--reader-border-color)", opacity: "unavailable" === e.kind ? .45 : 1 }, onMouseEnter: e => !focused && (e.currentTarget.style.backgroundColor = "var(--reader-bg-tertiary)"), onMouseLeave: e => !focused && (e.currentTarget.style.backgroundColor = "transparent"), children: [ n.jsx(le, { size: 16, className: "flex-shrink-0", style: { opacity: .5 } }), n.jsx(ft, { html: e.name, tag: "span", className: "flex-1", sanitizeLevel: "MEDICAL" }) ] }, e.id);
        }) : drilledEntries.map(e => {
            const isArticle = "article" === e.kind, focused = isArticle && String(e.docKey) === String(i), a = e.children?.length, expandable = "group" === e.kind || (isArticle && e.hasChildren);
            return n.jsxs("button", { onClick: () => selectEntry(e), disabled: "unavailable" === e.kind, className: "flex items-center gap-3 w-full px-4 py-3 text-sm transition-colors text-left", style: { color: focused ? "var(--reader-accent-primary)" : "var(--reader-text-primary)", backgroundColor: focused ? "var(--reader-bg-tertiary)" : "transparent", fontWeight: focused ? 600 : 400, borderBottom: "1px solid var(--reader-border-color)", opacity: "unavailable" === e.kind ? .45 : 1 }, onMouseEnter: e => !focused && (e.currentTarget.style.backgroundColor = "var(--reader-bg-tertiary)"), onMouseLeave: e => !focused && (e.currentTarget.style.backgroundColor = "transparent"), children: [ expandable ? n.jsx(q, { size: 16, className: "flex-shrink-0", style: { opacity: .7 } }) : isArticle ? focused ? n.jsx(ie, { size: 16, className: "flex-shrink-0" }) : n.jsx(le, { size: 16, className: "flex-shrink-0", style: { opacity: .5 } }) : n.jsx(ce, { size: 16, className: "flex-shrink-0", style: { opacity: .5 } }), n.jsx(ft, { html: e.name, tag: "span", className: "flex-1 truncate", sanitizeLevel: "MEDICAL" }), "group" === e.kind && a ? n.jsx("span", { className: "text-xs flex-shrink-0", style: { color: "var(--reader-text-secondary)" }, children: a }) : null ] }, e.id);
        }) ]
    }) : o && o.length > 0 ? n.jsx("div", { children: o.map(e => renderNavRow(e, 0)) }) : t && t.length > 0 ? n.jsx("div", { children: t.map(e => n.jsxs("div", { children: [ n.jsxs("button", { onClick: () => { const t = e.id; setExpandedCategories(e => { const r = new Set(e); return r.has(t) ? r.delete(t) : r.add(t), r; }); }, className: "flex items-center gap-2 w-full px-4 py-2 transition-colors text-sm", style: { color: "var(--reader-text-primary)" }, onMouseEnter: e => e.currentTarget.style.backgroundColor = "var(--reader-bg-tertiary)", onMouseLeave: e => e.currentTarget.style.backgroundColor = "transparent", children: [ e.articles.length > 0 ? (expandedCategories.has(e.id) ? n.jsx(d, { size: 16 }) : n.jsx(q, { size: 16 })) : ("book" === e.icon ? n.jsx(le, { size: 18 }) : n.jsx(ce, { size: 18 })), n.jsx("span", { className: "flex-1 text-left font-normal", children: e.name }) ] }), expandedCategories.has(e.id) && e.articles.length > 0 && n.jsx("div", { className: "ml-4", children: e.articles.map(e => { const t = e.isActive || e.id === i; return n.jsx("div", { children: n.jsxs("button", { onClick: () => { m && m(e.id); }, className: "flex items-center gap-2 w-full px-4 py-2 transition-colors text-sm", style: { backgroundColor: t ? "var(--reader-bg-tertiary)" : "transparent", color: t ? "var(--reader-accent-primary)" : "var(--reader-text-primary)" }, onMouseEnter: e => !t && (e.currentTarget.style.backgroundColor = "var(--reader-bg-tertiary)"), onMouseLeave: e => !t && (e.currentTarget.style.backgroundColor = "transparent"), children: [ t ? n.jsx(ie, { size: 16, style: { color: "var(--reader-accent-primary)" } }) : null, n.jsx("span", { className: "flex-1 text-left text-sm font-normal", children: e.title }) ] }) }, e.id); }) }) ] }, e.id)) }) : s && s.length > 0 ? n.jsxs("div", { className: "mb-2", children: [ n.jsxs("button", { onClick: () => setCurrentArticleExpanded(!currentArticleExpanded), className: "flex items-center gap-2 w-full px-4 py-2.5 transition-all duration-150 text-sm", style: { color: "var(--reader-accent-primary)", fontWeight: "600", fontFamily: "var(--font-sans)", backgroundColor: "var(--reader-bg-tertiary)" }, children: [ n.jsx("span", { style: { flexShrink: 0, display: "flex", alignItems: "center", opacity: .7 }, children: currentArticleExpanded ? n.jsx(d, { size: 16 }) : n.jsx(q, { size: 16 }) }), n.jsx(le, { size: 16, style: { flexShrink: 0, opacity: .8 } }), n.jsx("span", { className: "flex-1 text-left truncate", style: { lineHeight: "1.4" }, children: l || "Current Article" }) ] }), currentArticleExpanded && n.jsx("div", { style: { marginTop: "1px" }, children: s.filter(e => 0 === e.level).map(e => { const t = s.indexOf(e), r = s.findIndex((e, r) => r > t && 0 === e.level), o = -1 === r ? s.length : r, a = s.slice(t + 1, o).filter(e => 1 === e.level), g = a.length > 0, x = expandedHeadings.has(e.id); return n.jsxs("div", { style: { marginBottom: "1px" }, children: [ n.jsxs("button", { onClick: () => { c(e.id), g && setExpandedHeadings(t => { const r = new Set(t); return r.has(e.id) ? r.delete(e.id) : r.add(e.id), r; }); }, className: "flex items-center gap-2 w-full pl-8 pr-4 py-1.5 transition-all duration-150 text-sm", style: { color: "var(--reader-text-primary)", fontWeight: "500", fontFamily: "var(--font-sans)" }, onMouseEnter: e => { e.currentTarget.style.backgroundColor = "var(--reader-bg-tertiary)"; }, onMouseLeave: e => { e.currentTarget.style.backgroundColor = "transparent"; }, children: [ g ? n.jsx("span", { style: { flexShrink: 0, display: "flex", alignItems: "center", opacity: .6 }, children: x ? n.jsx(d, { size: 12 }) : n.jsx(q, { size: 12 }) }) : n.jsx(q, { size: 12, style: { opacity: .3 } }), n.jsx("span", { className: "flex-1 text-left truncate", style: { lineHeight: "1.4" }, children: e.label }) ] }), x && g && n.jsx("div", { style: { marginTop: "1px" }, children: a.map(e => n.jsx("button", { onClick: () => c(e.id), className: "flex items-center gap-2 w-full pl-12 pr-4 py-1.5 transition-all duration-150 text-sm", style: { color: "var(--reader-text-secondary)", fontWeight: "400", fontSize: "0.8rem", fontFamily: "var(--font-sans)" }, onMouseEnter: e => { e.currentTarget.style.backgroundColor = "var(--reader-bg-tertiary)", e.currentTarget.style.color = "var(--reader-text-primary)"; }, onMouseLeave: e => { e.currentTarget.style.backgroundColor = "transparent", e.currentTarget.style.color = "var(--reader-text-secondary)"; }, children: n.jsx("span", { className: "flex-1 text-left truncate", style: { lineHeight: "1.4" }, children: e.label }) }, e.id)) }) ] }, e.id); }) }) ] }) : n.jsx("div", { className: "px-4 py-8 text-center text-sm", style: { color: "var(--reader-text-secondary)" }, children: "No contents" });
    const bookmarksList = (() => {
        const valid = bookmarks.filter(e => { const id = e.article_id ?? e.articleId; return null != id && id !== "" && id !== "undefined" && id !== "null"; });
        return 0 === valid.length ? n.jsx("div", { className: "px-4 py-8 text-center text-sm", style: { color: "var(--reader-text-secondary)" }, children: "No bookmarks yet" }) : n.jsx("div", { className: "px-2", children: valid.map(e => n.jsxs("button", { onClick: () => { const id = e.article_id ?? e.articleId; if (m && null != id && id !== "" && id !== "undefined" && id !== "null") m(String(id)); }, className: "flex items-center gap-2 w-full px-4 py-2 transition-colors text-sm rounded-md", style: { color: "var(--reader-text-primary)", textAlign: "left" }, onMouseEnter: e => e.currentTarget.style.backgroundColor = "var(--reader-bg-tertiary)", onMouseLeave: e => e.currentTarget.style.backgroundColor = "transparent", children: [ n.jsx(G, { size: 16, className: "flex-shrink-0" }), n.jsx("span", { className: "truncate", children: e.article_title || e.articleTitle || "Untitled" }) ] }, e.id || e.article_id || e.articleId)) });
    })();
    return e ? n.jsxs("aside", {
        className: "mm-reader-nav-sidebar flex flex-col overflow-hidden " + (p && e ? "animate-slideInLeft" : ""),
        style: p ? {
            position: "fixed",
            left: 0,
            top: "57px",
            bottom: 0,
            width: "280px",
            maxWidth: "85vw",
            height: "calc(100vh - 57px)",
            zIndex: 50,
            backgroundColor: "var(--reader-bg-secondary)",
            borderRight: "1px solid var(--reader-border-color)",
            backdropFilter: "blur(12px)",
            WebkitBackdropFilter: "blur(12px)",
            containerType: "inline-size",
            fontSize: `${mmTocFontSize || 16}px`
        } : {
            position: "relative",
            width: (sidebarWidth || 320) + "px",
            height: "100%",
            flexShrink: 0,
            backgroundColor: "transparent",
            borderRight: "1px solid var(--reader-border-color)",
            containerType: "inline-size",
            fontSize: `${mmTocFontSize || 16}px`
        },
        children: [ n.jsxs("div", {
            className: "p-3 flex-shrink-0 flex flex-col gap-2",
            style: { borderBottom: "1px solid var(--reader-border-color)" },
            children: [ n.jsxs("div", {
                className: "flex items-center gap-1",
                children: [
                    viewBtn("toc", "TOC", n.jsx(le, { size: 16 })),
                    viewBtn("bookmarks", "Bookmarks", n.jsx(se, { size: 16 }), validBookmarkCount > 0 ? validBookmarkCount : null),
                    viewBtn("search", "Search", n.jsx(a, { size: 16 }))
                ]
            }), "search" === activeView && n.jsxs("div", {
                className: "relative",
                children: [ n.jsx(a, { size: 16, className: "absolute left-3 top-1/2 -translate-y-1/2", style: { color: "var(--reader-text-secondary)" } }), n.jsx("input", {
                    ref: searchInputRef,
                    type: "text",
                    placeholder: "Search...",
                    value: searchQuery,
                    onChange: e => setSearchQuery(e.target.value),
                    className: "w-full pl-9 pr-8 py-2.5 rounded-lg text-sm transition-all",
                    style: { backgroundColor: "var(--reader-bg-tertiary)", border: "1px solid transparent", color: "var(--reader-text-primary)", fontFamily: "var(--font-sans)" }
                }), searchQuery && n.jsx("button", {
                    onClick: () => setSearchQuery(""),
                    className: "absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-gray-200 transition-colors",
                    style: { color: "var(--reader-text-secondary)" },
                    "aria-label": "Clear search",
                    children: n.jsx(k, { size: 14 })
                }) ]
            }) ]
        }), n.jsx("div", {
            className: "py-2 flex-1 overflow-y-auto",
            children: "search" === activeView ? searchList : "bookmarks" === activeView ? bookmarksList : tocList
        }) ]
    }) : null;
}


Separator.displayName = ae.displayName;

const DEFAULT_READER_SETTINGS = {
    fontSize: 16,
    colorTheme: "app",
    pageTheme: "theme",
    defaultHighlighter: "#fff59d",
    multicolorHighlighting: !0,
    autoHighlight: !1,
    highlightFullWords: !1,
    addToFlashcard: !0,
    addToNotebook: !0,
    aiChatbot: !1,
    showQuestionStats: !0,
    showMediaSidebar: !0
};

// ----------------------------------------------------------------
// ReaderLayout — main reader layout with sidebar & content
// ----------------------------------------------------------------
function MedicalLibraryViewer({article: article, categories: categories, tocEntries: tocEntries, onBack: onBack, canGoBackInHistory: canGoBackInHistory = !1, onHistoryBack: onHistoryBack, onArticleSelect: onArticleSelect, onTOCExpand: onTOCExpand, databaseConfig: databaseConfig, onBookmarkClick: onBookmarkClick, isBookmarked: isBookmarked = !1, homeLabel: homeLabel, homeIcon: homeIcon, libraryName: libraryName}) {
    const _adapterKey = databaseConfig?.adapterKey || databaseConfig?.adapter || databaseConfig?.manifest?.adapter || "", _platform = String(databaseConfig?.platform || "").toLowerCase();
    const readerCaps = r.useMemo(() => resolveReaderCapabilities(databaseConfig), [ databaseConfig ]), embeddedShell = readerCaps.has(READER_CAPABILITY.EMBEDDED_SHELL), {isMobile: isMobile} = Ue({
        listenForResize: !0,
        componentName: "MedicalLibraryViewer"
    });
    Ve();
    const readerProfile = r.useMemo(() => resolveReaderProfile(databaseConfig?.manifest), [ databaseConfig?.manifest ]);
    const sectionSetting = readerProfile?.sections?.collapsible ?? "auto";
    const [sectionProbeAvailable, setSectionProbeAvailable] = r.useState(!1);
    const sectionCollapseAvailable = "boolean" == typeof sectionSetting ? sectionSetting : sectionProbeAvailable;
    const [sidebarOpen, setSidebarOpen] = r.useState(!isMobile), contentContainerRef = r.useRef(null), headerRef = r.useRef(null), [headerHeight, setHeaderHeight] = r.useState(57), sidebarOpenRef = r.useRef(sidebarOpen), isMobileRef = r.useRef(isMobile), [tocWidth, setTocWidth] = r.useState(320), tocResizeRef = r.useRef(null), [mediaWidth, setMediaWidth] = r.useState(256), mediaResizeRef = r.useRef(null);
    r.useEffect(() => {
        const onMove = e => {
            if (tocResizeRef.current) {
                const x = e.clientX;
                if (null != x) setTocWidth(Math.min(600, Math.max(220, Math.round(x))));
            }
            if (mediaResizeRef.current) {
                const x = e.clientX;
                if (null != x) setMediaWidth(Math.min(600, Math.max(200, Math.round(mediaResizeRef.current.startWidth + (mediaResizeRef.current.startX - x)))));
            }
        }, onUp = () => {
            if (!tocResizeRef.current && !mediaResizeRef.current) return;
            tocResizeRef.current = null, mediaResizeRef.current = null, document.body.style.cursor = "", document.body.style.userSelect = "";
        };
        window.addEventListener("pointermove", onMove), window.addEventListener("pointerup", onUp), window.addEventListener("pointercancel", onUp);
        return () => {
            window.removeEventListener("pointermove", onMove), window.removeEventListener("pointerup", onUp), window.removeEventListener("pointercancel", onUp);
        };
    }, []);
    const startTocResize = e => {
        e.preventDefault(), tocResizeRef.current = !0, document.body.style.cursor = "col-resize", document.body.style.userSelect = "none";
    }, startMediaResize = e => {
        e.preventDefault(), mediaResizeRef.current = {
            startX: e.clientX,
            startWidth: mediaWidth
        }, document.body.style.cursor = "col-resize", document.body.style.userSelect = "none";
    };
    r.useEffect(() => {
        setSidebarOpen(!isMobile);
    }, [ isMobile ]), r.useEffect(() => {
        sidebarOpenRef.current = sidebarOpen;
    }, [ sidebarOpen ]), r.useEffect(() => {
        isMobileRef.current = isMobile;
    }, [ isMobile ]), r.useEffect(() => {
        if (databaseConfig?.path.startsWith("local:") && contentContainerRef.current) {
            const e = databaseConfig.path.replace("local:", "");
            vt(contentContainerRef.current, e);
            const t = setTimeout(() => {
                contentContainerRef.current && vt(contentContainerRef.current, e);
            }, 300);
            return () => clearTimeout(t);
        }
    }, [ databaseConfig?.path, article.id ]), r.useEffect(() => () => {
        Ee.dismiss();
    }, []), r.useEffect(() => {
        isMobile && setSidebarOpen(!1);
    }, [ isMobile, article.id ]), r.useEffect(() => {
        const e = headerRef.current;
        if (!e) return;
        const t = () => {
            setHeaderHeight(Math.ceil(e.getBoundingClientRect().height) || 57);
        };
        t();
        const r = new ResizeObserver(t);
        return r.observe(e), window.addEventListener("resize", t), () => {
            r.disconnect(), window.removeEventListener("resize", t);
        };
    }, [ isMobile ]);
    const [highlightsVisible, setHighlightsVisible] = r.useState(!0), [sectionsCollapsed, setSectionsCollapsed] = r.useState(!1), [markupState, setMarkupState] = r.useState(() => defaultToggleState(readerProfile)), [readerSettingsOpen, setReaderSettingsOpen] = r.useState(!1), settingsOpenRef = r.useRef(readerSettingsOpen), [readerSettings, setReaderSettings] = r.useState(() => {
        try {
            const e = De.getItem("MM_reader_settings");
            const base = e ? {
                ...DEFAULT_READER_SETTINGS,
                ...JSON.parse(e)
            } : { ...DEFAULT_READER_SETTINGS };
            base.pageTheme = readPageTheme();
            // The global Settings → Preferences value is authoritative; a stale
            // per-reader value from the retired toggle must not win.
            base.highlightFullWords = readHighlightFullWords();
            return base;
        } catch {
            const base = { ...DEFAULT_READER_SETTINGS, pageTheme: readPageTheme() };
            base.highlightFullWords = readHighlightFullWords();
            return base;
        }
    });
    r.useEffect(() => onOpenSettings(() => setReaderSettingsOpen(v => !v)), []);
    const [notebookOpen, setNotebookOpen] = r.useState(!1), [notebookMinimized, setNotebookMinimized] = r.useState(!1), {openNotebook: openNotebook} = useNotebookStore(), [notebookPrefill, setNotebookPrefill] = r.useState({
        active: !1,
        side: "front"
    });
    const articleNavItems = r.useMemo(() => {
        if (!article) return [];
        const items = [], seen = new Set();
        const push = (id, label, level) => {
            const lid = id != null ? String(id).trim() : "";
            const text = label != null ? String(label).replace(/<[^>]+>/g, "").trim() : "";
            if (!lid || !text || "Content" === text || seen.has(lid)) return;
            seen.add(lid);
            items.push({ id: lid, label: text, level: Math.max(1, Math.min(6, Number(level) || 2)) });
        };
        if (Array.isArray(article.navigationTree) && article.navigationTree.length) {
            for (const n of article.navigationTree) push(n && n.id, n && n.label, (n && n.level != null ? Number(n.level) + 1 : 2));
        }
        if (!items.length && Array.isArray(article.sections)) {
            for (const sec of article.sections) {
                const heading = sec && sec.heading != null ? String(sec.heading).trim() : "";
                if (heading && "Content" !== heading) push(sec.id, heading, 2);
                if (Array.isArray(sec && sec.subsections)) {
                    for (const sub of sec.subsections) push(sub && sub.id, sub && sub.title, 3);
                }
            }
        }
        return items;
    }, [ article ]);
    const [activeNavId, setActiveNavId] = r.useState(null);
    r.useEffect(() => {
        if (!articleNavItems.length || !contentContainerRef.current) { setActiveNavId(null); return; }
        let obs = null, raf = 0, retry = 0, cancelled = !1;
        const setup = () => {
            if (cancelled) return;
            const root = contentContainerRef.current.querySelector("main.article-reader-container.overflow-y-auto") || contentContainerRef.current.querySelector(".overflow-y-auto") || contentContainerRef.current;
            const els = articleNavItems.map(i => document.getElementById(i.id)).filter(Boolean);
            if (!els.length) {
                setActiveNavId(articleNavItems[0]?.id || null);
                if (retry < 20) { retry += 1; setTimeout(setup, 80); }
                return;
            }
            const ratios = new Map();
            const pick = () => {
                raf = 0;
                let bestId = null, best = -1;
                for (const el of els) {
                    const ratio = ratios.get(el) || 0;
                    if (ratio > best) { best = ratio; bestId = el.id; }
                }
                if (!bestId) {
                    const top = root.getBoundingClientRect ? root.getBoundingClientRect().top : 0;
                    let cand = null, candTop = -Infinity;
                    for (const el of els) {
                        const rct = el.getBoundingClientRect();
                        const rel = rct.top - top;
                        if (rel <= 140 && rel > candTop) { candTop = rel; cand = el.id; }
                    }
                    bestId = cand || articleNavItems[0]?.id || null;
                }
                setActiveNavId(bestId);
            };
            obs = new IntersectionObserver(entries => {
                for (const e of entries) ratios.set(e.target, e.isIntersecting ? e.intersectionRatio : 0);
                if (!raf) raf = requestAnimationFrame(pick);
            }, { root, rootMargin: "-10% 0px -60% 0px", threshold: [0, 0.1, 0.25, 0.5, 0.75, 1] });
            els.forEach(el => obs.observe(el));
            pick();
        };
        setup();
        return () => { cancelled = !0; if (obs) obs.disconnect(); if (raf) cancelAnimationFrame(raf); };
    }, [ articleNavItems, article && article.id ]);
    r.useEffect(() => { setMarkupState(defaultToggleState(readerProfile)); }, [ readerProfile ]);
    const toggleHighlights = () => {
        setHighlightsVisible(!highlightsVisible);
    };
    r.useEffect(() => {
        settingsOpenRef.current = readerSettingsOpen;
    }, [ readerSettingsOpen ]), r.useEffect(() => {
        const isAndroid = "android" === (de?.getPlatform ? de.getPlatform() : "") || (!!window.__TAURI__ && /android/i.test(navigator.userAgent));
        if (!isAndroid) return;
        let cleanup, handled = !1, unmounted = !1;
        const onBackPress = ({canGoBack: e} = {}) => {
            if (handled) return;

            if (settingsOpenRef.current) { setReaderSettingsOpen(!1); return; }
            if (!sidebarOpenRef.current || !isMobileRef.current) {
                if (canGoBackInHistory && onHistoryBack) {
                    handled = !0;
                    Promise.resolve(onHistoryBack()).finally(() => { handled = !1; });
                    return;
                }
                if (!e && onBack) onBack();
                return;
            }
            setSidebarOpen(!1);
        };
        (async () => {
            if (me?.addListener) {
                try {
                    const n = await me.addListener("backButton", onBackPress), o = () => { n.remove(); };
                    unmounted ? o() : cleanup = o;
                    return;
                } catch (_) {}
            }
            if (window.__TAURI__ && /android/i.test(navigator.userAgent)) {
                const stateKey = "__mm_reader_back_guard";
                const ensureGuard = () => { try { const st = history.state || {}; if (!st[stateKey]) history.pushState({ ...st, [stateKey]: true }, ""); } catch (_) {} };
                ensureGuard();
                const popHandler = () => { ensureGuard(); onBackPress({ canGoBack: history.length > 1 }); };
                window.addEventListener("popstate", popHandler);
                const o = () => window.removeEventListener("popstate", popHandler);
                unmounted ? o() : cleanup = o;
            }
        })();
        return () => { unmounted = !0; cleanup?.(); };
    }, [ canGoBackInHistory, onBack, onHistoryBack ]);
    const selectArticle = e => {
        isMobile && setSidebarOpen(!1), setTimeout(() => {
            const e = document.querySelector("main.article-reader-container.overflow-y-auto") || document.querySelector(".overflow-y-auto");
            e && (e.scrollTop = 0);
        }, 100), onArticleSelect && onArticleSelect(e);
    }, scrollToSection = r.useCallback(e => {
        setTimeout(() => {
            const t = document.getElementById(e);
            if (!t) return;
            const sc = t.closest(".overflow-y-auto");
            if (!sc) return Se.warn("MedicalLibraryViewer", "No scroll container found, using scrollIntoView"), 
            void t.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
            const n = sc.getBoundingClientRect().top, o = t.getBoundingClientRect().top, a = sc.scrollTop + (o - n) - 100;
            sc.scrollTo({
                top: Math.max(0, a),
                behavior: "smooth"
            });
        }, 100);
    }, []), scrollToMedia = r.useCallback(e => {
        const t = contentContainerRef.current;
        if (!t) return;
        const el = t.querySelector(`main.article-reader-container [data-media-idx="${CSS.escape(e)}"]`) || t.querySelector(`[data-media-idx="${CSS.escape(e)}"]`);
        if (!el) return;
        // UpToDate graphics are referenced via appAction links (not inline).
        // Scroll to the hyperlinked reference and flash it instead of opening.
        if (isExternalGraphicMediaIdx(e)) { scrollToGraphicReference(el); return; }
        const n = el.closest(".overflow-y-auto");
        if (!n) return void el.scrollIntoView({
            behavior: "smooth",
            block: "center"
        });
        const o = n.getBoundingClientRect().top, a = el.getBoundingClientRect().top;
        n.scrollTo({
            top: Math.max(0, n.scrollTop + (a - o) - 100),
            behavior: "smooth"
        });
    }, []), openReaderSettings = () => {
        setReaderSettingsOpen(!0);
    };
    r.useEffect(() => {
        if (!isMobile) return;
        let e = null, t = 0;
        const r = () => {
            const e = Date.now();
            if (e - t < 50) return;
            t = e;
            const r = document.querySelector('meta[name="viewport"]');
            r && r.setAttribute("content", "width=device-width, initial-scale=1.0, maximum-scale=5.0, minimum-scale=1.0, user-scalable=yes"), 
            document.body.style.width = "100vw", document.body.style.maxWidth = "100vw", document.body.style.overflowX = "hidden", 
            document.documentElement.style.width = "100vw", document.documentElement.style.maxWidth = "100vw", 
            document.documentElement.style.overflowX = "hidden";
            const n = document.querySelector(".medical-library-reader");
            n && (n.style.width = "100%", n.style.maxWidth = "100vw", n.style.overflowX = "hidden");
        }, n = () => {
            e && clearTimeout(e), e = setTimeout(r, 100);
        };
        r();
        const o = document.querySelector(".medical-library-reader");
        if (!o) return void Se.warn("MedicalLibraryViewer", "Reader container not found for MutationObserver");
        const a = new MutationObserver(n);
        a.observe(o, {
            childList: !1,
            subtree: !1,
            attributes: !0,
            attributeFilter: [ "style", "class" ]
        });
        const s = new ResizeObserver(n);
        return s.observe(o), () => {
            a.disconnect(), s.disconnect(), e && clearTimeout(e);
        };
    }, [ isMobile ]);
    const pageThemeColors = MINGMING_PAGE_THEMES[normalizePageTheme(readerSettings.pageTheme)] || null;
    return n.jsxs("div", {
        className: "h-screen flex flex-col medical-library-reader article-reader-container",
        "data-mobile": isMobile ? "true" : "false",
        style: {
            "--reader-header-height": `${headerHeight}px`,
            ...getPageThemeCssVars(pageThemeColors)
        },
        children: [ n.jsx("style", {
            children: '\n        /* Mobile optimizations - Force mobile layout */\n        @media (max-width: 768px) {\n          .medical-library-reader {\n            width: 100% !important;\n            max-width: 100vw !important;\n            overflow-x: hidden !important;\n            -webkit-overflow-scrolling: touch !important;\n          }\n\n          .medical-library-reader * {\n            max-width: 100vw !important;\n          }\n\n          /* Enable smooth scrolling on mobile */\n          .medical-library-reader .overflow-y-auto {\n            -webkit-overflow-scrolling: touch !important;\n            overscroll-behavior: contain !important;\n          }\n        }\n\n        /* Ensure proper mobile rendering on all devices */\n        .medical-library-reader .flex-1 {\n          min-width: 0;\n          flex: 1 1 0%;\n        }\n\n        /* Force mobile layout via data attribute (overrides CSS media queries) */\n        .medical-library-reader[data-mobile="true"] {\n          width: 100% !important;\n          max-width: 100vw !important;\n          overflow-x: hidden !important;\n          -webkit-overflow-scrolling: touch !important;\n        }\n\n        .medical-library-reader[data-mobile="true"] * {\n          max-width: 100vw !important;\n        }\n\n        /* Critical: Enable touch scrolling on mobile article content */\n        .medical-library-reader[data-mobile="true"] .article-reader-container {\n          -webkit-overflow-scrolling: touch !important;\n          overscroll-behavior-y: contain !important;\n          touch-action: pan-y !important;\n        }\n\n        /* CRITICAL FIX: Force mobile layout regardless of viewport size */\n        /* The main container should be flex-col (vertical stacking) */\n        .medical-library-reader[data-mobile="true"] {\n          display: flex !important;\n          flex-direction: column !important;\n        }\n\n        /* The content wrapper (below header) should also be flex-col on mobile */\n        .medical-library-reader[data-mobile="true"] > div.flex.flex-1 {\n          display: flex !important;\n          flex-direction: column !important;\n        }\n\n        .medical-library-reader[data-mobile="true"] .flex-1 {\n          width: 100% !important;\n          max-width: 100vw !important;\n          min-width: 0 !important;\n        }\n\n        /* Ensure sidebar is hidden on mobile */\n        .medical-library-reader[data-mobile="true"] .desktop-sidebar {\n          display: none !important;\n        }\n\n        /* Force article content to full width on mobile */\n        .medical-library-reader[data-mobile="true"] .article-content-container {\n          width: 100% !important;\n          max-width: 100vw !important;\n          flex: 1 1 auto !important;\n          display: flex !important;\n          flex-direction: column !important;\n          overflow: hidden !important;\n        }\n\n        /* Ensure header stays at top with proper layout */\n        .medical-library-reader[data-mobile="true"] header {\n          position: sticky !important;\n          top: 0 !important;\n          left: 0 !important;\n          right: 0 !important;\n          width: 100% !important;\n          z-index: 50 !important;\n          display: flex !important;\n          flex-direction: row !important;\n          justify-content: space-between !important;\n          align-items: center !important;\n        }\n\n        /* Ensure header children maintain proper layout */\n        .medical-library-reader[data-mobile="true"] header > * {\n          flex-shrink: 0 !important;\n        }\n\n        /* Ensure bottom toolbar is visible and properly positioned */\n        .medical-library-reader[data-mobile="true"] .article-bottom-toolbar {\n          position: fixed !important;\n          bottom: 0 !important;\n          left: 0 !important;\n          right: 0 !important;\n          width: 100% !important;\n          z-index: 40 !important;\n        }\n\n        /* Ensure proper spacing for mobile content */\n        .medical-library-reader[data-mobile="true"] .article-reader-container {\n          padding-bottom: 16px !important;\n          height: calc(100vh - var(--reader-header-height, 57px)) !important;\n          overflow-y: auto !important;\n          overflow-x: hidden !important;\n        }\n\n        /* Fix main content wrapper height on mobile */\n        .medical-library-reader[data-mobile="true"] > .flex.flex-1 {\n          height: calc(100vh - var(--reader-header-height, 57px)) !important;\n          overflow: hidden !important;\n        }\n\n        /* Center all images in reader content */\n        .article-reader-container img {\n          display: block !important;\n          margin-left: auto !important;\n          margin-right: auto !important;\n        }\n      '
        }), n.jsx("div", {
            ref: headerRef,
            children: n.jsx(ReaderTopBar, {
                onMenuClick: embeddedShell ? void 0 : () => {
                    setSidebarOpen(!sidebarOpen);
                },
                canGoBackInHistory: canGoBackInHistory,
                onHistoryBack: onHistoryBack,
                onFallbackBack: onBack,
                isHighlightsVisible: highlightsVisible,
                onToggleHighlights: toggleHighlights,
                onSettingsClick: openReaderSettings,
                isBookmarked: isBookmarked,
                onBookmarkClick: onBookmarkClick,
                sectionCollapseAvailable: sectionCollapseAvailable,
                sectionsCollapsed: sectionsCollapsed,
                onToggleSections: () => setSectionsCollapsed(e => !e),
                readerProfile: readerProfile,
                markupState: markupState,
                onMarkupChange: (id, value) => setMarkupState(s => ({ ...s, [id]: value })),
                libraryName: libraryName,
                onNotebookClick: () => {
                    openNotebook();
                },
                onFlashcardClick: () => {
                    setNotebookOpen(!0);
                }
            })
        }), isMobile && sidebarOpen && !embeddedShell && n.jsx("div", {
            className: "fixed inset-0 bg-black bg-opacity-50 z-40",
            onClick: () => setSidebarOpen(!1),
            style: {
                top: `${headerHeight}px`
            }
        }), isMobile && sidebarOpen && !embeddedShell && n.jsx(LibraryNavigationSidebar, {
            isOpen: sidebarOpen,
            categories: categories,
            tocEntries: tocEntries,
            navigationTree: article.navigationTree,
            currentArticleId: article.id,
            currentArticleTitle: article.title,
            onArticleSelect: selectArticle,
            onSectionSelect: scrollToSection,
            onTOCExpand: onTOCExpand,
            databaseConfig: databaseConfig,
            isMobile: !0
        }), n.jsxs("div", {
            className: "flex flex-1 overflow-hidden",
            style: {
                maxWidth: "100vw",
                width: "100%",
                minWidth: 0,
                position: "relative",
                height: "100%"
            },
            children: [ !isMobile && !embeddedShell && sidebarOpen && n.jsxs(n.Fragment, {
                children: [ n.jsx(LibraryNavigationSidebar, {
                    isOpen: sidebarOpen,
                    categories: categories,
                    tocEntries: tocEntries,
                    navigationTree: article.navigationTree,
                    currentArticleId: article.id,
                    currentArticleTitle: article.title,
                    onArticleSelect: selectArticle,
                    onSectionSelect: scrollToSection,
                    onTOCExpand: onTOCExpand,
                    databaseConfig: databaseConfig,
                    isMobile: !1,
                    width: tocWidth,
                    fontSize: readerSettings.fontSize
                }), n.jsx("div", {
                    role: "separator",
                    "aria-orientation": "vertical",
                    "aria-label": "Resize table of contents",
                    onPointerDown: startTocResize,
                    className: "shrink-0 cursor-col-resize hover:bg-[var(--reader-accent-primary)]/30 active:bg-[var(--reader-accent-primary)]/40 transition-colors",
                    style: {
                        width: "4px",
                        marginLeft: "-2px",
                        marginRight: "-2px",
                        zIndex: 10,
                        touchAction: "none",
                        backgroundColor: "transparent"
                    }
                }) ]
            }), n.jsxs("div", {
                ref: contentContainerRef,
                className: "flex-1 article-content-container",
                style: {
                    minWidth: 0,
                    width: isMobile ? "100%" : "auto",
                    overflow: "visible",
                    position: "relative",
                    height: "100%",
                    display: "flex",
                    flexDirection: "row"
                },
                children: [ n.jsx("div", {
                    className: "flex-1 flex flex-col overflow-hidden",
                    style: {
                        minWidth: 0
                    },
                    children: n.jsx(ArticleReaderPane, {
                        article: article,
                        isHighlightsVisible: highlightsVisible,
                        onToggleHighlights: toggleHighlights,
                        onSettingsClick: openReaderSettings,
                        settings: readerSettings,
                        onAddToFlashcard: e => {
                            setNotebookPrefill(t => notebookOpen || t.active ? "front" === t.side ? {
                                ...t,
                                active: !0,
                                frontText: e,
                                isNewAddition: !0
                            } : {
                                ...t,
                                active: !0,
                                backText: e,
                                isNewAddition: !0
                            } : (setNotebookOpen(!0), setNotebookMinimized(!1), {
                                active: !0,
                                side: "front",
                                frontText: e,
                                isNewAddition: !1
                            })), notebookMinimized && setNotebookMinimized(!1);
                        },
                        onAddToNotebook: e => {
                            const {setPendingContent: t, selectedNote: r, notes: n, setSelectedNote: o, setEditMode: a} = useNotebookStore.getState();
                            if (r) a(!0); else {
                                const e = [ ...n ].sort((e, t) => new Date(t.updatedAt).getTime() - new Date(e.updatedAt).getTime());
                                e.length > 0 && (o(e[0]), a(!0));
                            }
                            t(e), openNotebook();
                        },
                        databaseConfig: databaseConfig,
                        onArticleSelect: selectArticle,
                        readerProfile: readerProfile,
                        sectionsCollapsed: sectionsCollapsed,
                        sectionCollapseAvailable: sectionCollapseAvailable,
                        markupState: markupState,
                        onSectionProbe: setSectionProbeAvailable,
                        navItems: articleNavItems,
                        activeNavId: activeNavId,
                        onNavJump: scrollToSection
                    })
                }), !isMobile && readerSettings.showMediaSidebar && n.jsx(extractArticleMedia, {
                    articleContent: article.sections[0]?.content || "",
                    databaseConfig: databaseConfig,
                    onMediaClick: scrollToMedia,
                    width: mediaWidth,
                    onResizeStart: startMediaResize
                }) ]
            }) ]
        }), n.jsx(ReaderSettingsModal, {
            isOpen: readerSettingsOpen,
            onClose: () => setReaderSettingsOpen(!1),
            settings: readerSettings,
            onSettingsChange: e => {
                setReaderSettings(t => {
                    const r = {
                        ...t,
                        ...e
                    };
                    return De.setItem("MM_reader_settings", JSON.stringify(r)), r;
                });
            },
            pageThemeOption: true,
            pageTheme: readerSettings.pageTheme || "theme",
            pageThemeOptions: buildPageThemeOptions(),
            onPageThemeChange: e => {
                const next = writePageTheme(e);
                setReaderSettings(t => {
                    const r = {
                        ...t,
                        pageTheme: next
                    };
                    De.setItem("MM_reader_settings", JSON.stringify(r));
                    return r;
                });
            }
        }), n.jsx(NotebookSidebar, {
            isOpen: notebookOpen && !notebookMinimized,
            onClose: () => {
                setNotebookOpen(!1), setNotebookPrefill({
                    active: !1,
                    side: "front",
                    frontText: void 0,
                    backText: void 0
                }), setNotebookMinimized(!1);
            },
            onMinimize: () => {
                setNotebookMinimized(!0);
            },
            onClearPrefilled: () => {
                setNotebookPrefill({
                    active: !1,
                    side: "front",
                    frontText: void 0,
                    backText: void 0
                });
            },
            articleId: article.id,
            prefilledContent: notebookPrefill.active ? {
                front: notebookPrefill.frontText,
                back: notebookPrefill.backText,
                autoOpenCreator: !0,
                activeSide: notebookPrefill.side
            } : void 0,
            onSideChange: e => {
                setNotebookPrefill(t => ({
                    ...t,
                    side: e
                }));
            }
        }), notebookOpen && notebookMinimized && n.jsx("div", {
            className: "fixed bottom-6 right-6 px-4 py-3 rounded-lg shadow-lg cursor-pointer border-2 transition-all hover:scale-105",
            style: {
                backgroundColor: "var(--reader-bg-secondary)",
                borderColor: "var(--reader-link-color)",
                color: "var(--reader-text-primary)",
                zIndex: 9999
            },
            onClick: () => setNotebookMinimized(!1),
            children: n.jsxs("div", {
                className: "flex items-center gap-2",
                children: [ n.jsx("div", {
                    className: "w-2 h-2 rounded-full",
                    style: {
                        backgroundColor: "var(--reader-link-color)"
                    }
                }), n.jsxs("span", {
                    className: "text-sm font-medium",
                    children: [ "Flashcard: ", "front" === notebookPrefill.side ? "Front" : "Back", " side active" ]
                }) ]
            })
        }), n.jsx(ContextHeader, {
            contextType: "article",
            contextId: article.id,
            contextTitle: article.title
        }) ]
    });
}

// ----------------------------------------------------------------
// DatabaseReaderAdapter — main reader entry point
// ----------------------------------------------------------------
function DatabaseReaderAdapter({config: config, onBack: onBack, initialTocId: initialTocId, initialDocId: initialDocId, homeLabel: homeLabel, homeIcon: homeIcon, libraryName: libraryName}) {
    const [loading, setLoading] = r.useState(!0), [loadingOverlayActive, setLoadingOverlayActive] = r.useState(!1), [loadError, setLoadError] = r.useState(null), [historyDocs, setHistoryDocs] = r.useState([]), {isBookmarked: x, toggleBookmark: f} = useBookmarks(config?.id), [tocEntries, setTocEntries] = r.useState([]), tocEntriesRef = r.useRef([]), viewerRef = r.useRef(null), [currentDocError, setCurrentDocError] = r.useState(null), [historyPath, setHistoryPath] = r.useState([]), historyPathRef = r.useRef([]), [historyIndex, setHistoryIndex] = r.useState(-1), historyIndexRef = r.useRef(-1), syncHistory = r.useCallback((e, t) => {
        historyPathRef.current = e, historyIndexRef.current = t, setHistoryPath(e), setHistoryIndex(t);
    }, []), updateTocEntries = r.useCallback(e => {
        setTocEntries(t => {
            const r = "function" == typeof e ? e(t) : e;
            return tocEntriesRef.current = r, r;
        });
    }, []);
    r.useEffect(() => {
        (async () => {
            setLoading(!0), setCurrentDocError(null);
            try {
                const t = await readerService.getRootTOC(config);
                updateTocEntries(t);
                const r = function(e) {
                    const t = [];
                    return e.forEach((e, r) => {
                        if (!e.parentId || null === e.parentId) {
                            const n = {
                                id: e.id?.toString() || `cat-${r}`,
                                name: e.name,
                                icon: "📚",
                                articles: []
                            };
                            if (e.children && e.children.length > 0) n.articles = e.children.filter(e => {
                                const t = "string" == typeof e.docId ? parseInt(e.docId, 10) : e.docId;
                                return null != t && t >= 0 && !isNaN(t);
                            }).map((e, t) => ({
                                id: e.docId.toString(),
                                title: e.name,
                                isActive: !1
                            })); else if (null !== e.docId && void 0 !== e.docId) {
                                const t = "string" == typeof e.docId ? parseInt(e.docId, 10) : e.docId;
                                null != t && t >= 0 && !isNaN(t) && n.articles.push({
                                    id: e.docId.toString(),
                                    title: e.name,
                                    isActive: !1
                                });
                            }
                            t.push(n);
                        }
                    }), t;
                }(t);
                if (setHistoryDocs(r), void 0 !== initialDocId) await loadDocument(initialDocId, {
                    resetHistory: !0
                }); else if (initialTocId) {
                    const r = async (t, n) => {
                        for (const a of t) {
                            if (a.id === n) return a;
                            if (a.children && a.children.length > 0) {
                                const e = await r(a.children, n);
                                if (e) return e;
                            }
                            if (!a.children && "group" === a.kind) try {
                                const t = await readerService.getTOCChildren(config, a.id);
                                if (t.length > 0) {
                                    const e = await r(t, n);
                                    if (e) return e;
                                }
                            } catch (o) {
                                Se.warn("DatabaseReaderAdapter.findTocEntry", `Failed to load children for entry: ${a.id}`);
                            }
                        }
                        return null;
                    }, n = await r(t, initialTocId);
                    if (n) if ("article" === n.kind && n.docKey) {
                        await loadDocument(n.docKey, {
                            resetHistory: !0
                        });
                    } else if ("group" === n.kind) Se.warn("DatabaseReaderAdapter", "TOC entry is a group, no document to open"),
                    setCurrentDocError("Selected topic has no content"); else Se.warn("DatabaseReaderAdapter", "TOC entry has no document"), 
                    setCurrentDocError("Selected topic has no content"); else Se.warn("DatabaseReaderAdapter", `Could not find TOC entry with ID: ${initialTocId}`), 
                    setCurrentDocError("Selected topic not found");
                } else if (t.length > 0) {
                    let opened = !1;
                    try {
                        const last = parseInt(De.getItem(ze.LAST_OPENED_ARTICLE + "_" + config.id) || "", 10);
                        if (Number.isFinite(last) && last >= 0) opened = await loadDocument(last, { resetHistory: !0 });
                    } catch (_) {}
                    if (!opened) {
                        const r = await Sr(t, config), n = null != r?.docId ? "string" == typeof r.docId ? parseInt(r.docId, 10) : r.docId : NaN;
                        r && n >= 0 && !isNaN(n) ? await loadDocument(n, {
                            resetHistory: !0
                        }) : (Se.warn("DatabaseReaderAdapter", `No valid document found in TOC (docId: ${n})`), 
                        setCurrentDocError("No content available in this database"));
                    }
                } else Se.warn("DatabaseReaderAdapter", "No TOC entries found"), setCurrentDocError("Database is empty");
            } catch (t) {
                Se.error("Failed to load database content", t, "DatabaseReaderAdapter"), setCurrentDocError(`Failed to load content: ${t instanceof Error ? t.message : String(t)}`);
            } finally {
                setLoading(!1);
            }
        })();
    }, [ config, initialTocId, initialDocId ]);
    r.useEffect(() => {
        return () => {
            readerService.clearDocumentCache();
            readerService.invalidateCache(config.id);
            try { Me.closeDatabase(config.id); } catch (_) {}
            try { Me.clearArticleCache(config.id); } catch (_) {}
        };
    }, [ config.id ]);
    const loadDocument = r.useCallback(async (t, r) => {
        const {addToHistory: n = !0, resetHistory: o = !1, showLoadingOverlay: a = !1} = r ?? {};
        a && (_.flushSync(() => {
            setLoadingOverlayActive(!0), setCurrentDocError(null);
        }), await (async () => {
            "undefined" != typeof window && await new Promise(e => {
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        e();
                    });
                });
            });
        })());
        try {
            const r = "string" == typeof t ? parseInt(t, 10) : t;
            if (null == r || r < 0 || isNaN(r)) return Se.error("Invalid docId (category header)", new Error(`Cannot load category header as document: ${t}`), "DatabaseReaderAdapter.loadArticle"), 
            setCurrentDocError(`Cannot load category header as document: ${t}`), !1;
            const a = await readerService.getDocument(config, t);
            if (a) {
                const t = function(e, t) {
                    let r = e.content || "";
                    const n = t.path.startsWith("local:"), o = n ? t.path : t.path.substring(0, t.path.lastIndexOf("/"));
                    (r.match(/<style[\s\S]*?<\/style>/gi) || []).length, r = r.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ""), 
                    r = r.replace(/<style[\s\S]*?<\/style>/gi, ""), r = r.replace(/<style[^>]*>/gi, ""), 
                    r = r.replace(/<\/style>/gi, "");
                    const a = (r.match(/<style[\s\S]*?<\/style>/gi) || []).length;
                    a > 0 && Se.warn("processDocumentImages", `WARNING: ${a} <style> tags still remain!`);
                    r = r.replace(/<section[^>]*class="[^"]*header[^"]*"[^>]*>[\s\S]*?<\/section>/gi, ""), 
                    r = r.replace(/<h1[^>]*class="[^"]*headerTitle[^"]*"[^>]*>[\s\S]*?<\/h1>/gi, ""), 
                    r = r.replace(/<\/?(?:html|head|body)\b[^>]*>/gi, "");
                    // Every pass below matches `<img` (or a src that only an image
                    // carries). UpToDate's library has no image in a single one of
                    // its 22 214 documents, but uworld-library carries them in
                    // 1 041 of 1 176, so the test is on the document, never on the
                    // platform - a library that ships pictures keeps its pictures.
                    // Skipping the ~15 full-document scans when there is nothing to
                    // match saves ~12 ms on an 860 KB article.
                    const hasImg = /<img/i.test(r);
                    if (hasImg) {
                        // `<img data-original="…">` is the real source for some
                        // formats; the asset directory is declared per library
                        // (manifest.reader.assets.originalSrcDir), never by
                        // publisher identity.
                        const originalDir = dataOriginalDir(t);
                        originalDir && (r = r.replace(/<img([^>]*)data-original=["']([^"']+)["']([^>\/]*)\/?>/gi, (e, t, r, n) => {
                            const a = r.split("/").pop();
                            return `<img${t}src="${o}/${originalDir}/${a}" data-original="${r}"${n} loading="lazy" decoding="async">`;
                        })), r = r.replace(/src=["']\.\.\/Images\/([^"']+)["']/gi, (e, t) => `src="${o}/Images/${t}" loading="lazy" decoding="async"`), 
                        r = r.replace(/src=["']Images\/([^"']+)["']/gi, (e, t) => `src="${o}/Images/${t}" loading="lazy" decoding="async"`), 
                        r = r.replace(/src=["']base\/([^"']+)["']/gi, (e, t) => `src="${o}/base/${t}" loading="lazy" decoding="async"`), 
                        n && (r = r.replace(/<img([^>]*)data-medium-size-url=["']([^"']+)["']([^>]*)>/gi, (e, t, r, n) => {
                            const a = r.match(/(?:medium|small|big)_([a-f0-9]+(?:\.[a-f0-9]+)?)\.(jpg|jpeg|png|gif|webp|svg)/i);
                            if (a) {
                                const e = a[1], s = a[2], i = `${o}/Images/big_${e}.${s}`;
                                return `<img${t.replace(/src=["'][^"']*["']\s*/gi, "")}src="${i}" data-medium-size-url="${r}"${n.replace(/src=["'][^"']*["']\s*/gi, "")} loading="lazy" decoding="async">`;
                            }
                            return e;
                        })), r = r.replace(/<img[^>]*src=["']\s*["'][^>]*\/?>/gi, ""), n && (r = r.replace(/src=["']([^"'/\\]+\.(jpg|jpeg|png|gif|webp|svg))["']/gi, (e, t) => `src="${o}/Images/${t}" loading="lazy" decoding="async"`)), 
                        r = r.replace(/<\/img>/gi, ""), 
                        r = r.replace(/<img(?![^>]*loading=)/gi, '<img loading="lazy" decoding="async"');
                    }
                    // The replacer below already strips max-width, width: Npx and
                    // min-width from every style attribute. The three passes that
                    // ran those rules over the whole document first were pure
                    // duplicates - three extra full scans of the article.
                    r = r.replace(/style\s*=\s*["']([^"']*)["']/gi, (e, t) => {
                        let r = t.replace(/max-width\s*:\s*[^;]+;?/gi, "").replace(/width\s*:\s*\d+px;?/gi, "").replace(/min-width\s*:\s*[^;]+;?/gi, "").replace(/user-select\s*:\s*[^;]+;?/gi, "").replace(/-webkit-user-select\s*:\s*[^;]+;?/gi, "").replace(/-moz-user-select\s*:\s*[^;]+;?/gi, "").replace(/-ms-user-select\s*:\s*[^;]+;?/gi, "").replace(/pointer-events\s*:\s*none;?/gi, "").trim();
                        return r = r.replace(/;+/g, ";").replace(/^;|;$/g, ""), r ? `style="${r}"` : "";
                    }), r = r.replace(/style\s*=\s*["']\s*["']/gi, "");
                    let s = 0, i = 0;
                    r = r.replace(/<table\b/gi, () => `<table data-media-idx="tbl-${i++}"`);
                    hasImg && (r = r.replace(/<img\b/gi, () => `<img data-media-idx="img-${s++}"`));
                    return {
                        ...e,
                        content: r
                    };
                }(a, config), s = function(e, t) {
                    const r = function(e) {
                        let t = 0, r = e.replace(/<(h[1-6])([^>]*)>(.*?)<\/\1>/gi, (e, r, n, o) => {
                            if (/id\s*=\s*["'][^"']*["']/i.test(n)) return e;
                            const a = o.replace(/<[^>]+>/g, "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").substring(0, 50), s = `heading-${t}-${a}`;
                            return t++, `<${r}${n.trim() ? `${n} id="${s}"` : ` id="${s}"`}>${o}</${r}>`;
                        });
                        return r = r.replace(/<div\s+([^>]*class=["'][^"']*(?:heading|section|title)[^"']*["'][^>]*)>(.*?)<\/div>/gi, (e, r, n) => {
                            if (/id\s*=\s*["'][^"']*["']/i.test(r)) return e;
                            const o = n.replace(/<[^>]+>/g, "").trim();
                            if (!o || o.length < 3) return e;
                            const a = o.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").substring(0, 50), s = `section-${t}-${a}`;
                            return t++, `<div ${r} id="${s}">${n}</div>`;
                        }), r = r.replace(/<p[^>]*>\s*<strong[^>]*>([A-Z\s]{3,}[^<]*)<\/strong>\s*<\/p>/g, (e, r) => {
                            const n = r.trim();
                            if (n.length < 3) return e;
                            const o = n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").substring(0, 50), a = `section-${t}-${o}`;
                            return t++, `<p id="${a}"><strong>${r}</strong></p>`;
                        }), r;
                    }((a = e.content) ? a.replace(/<(p|div)\b[^>]*>\s*<(strong|b)\b[^>]*>([\s\S]*?)<\/\2>((?:[\s\u00A0:.\-]|(?:\([A-Za-z0-9\s\-]+\)))*)<\/\1>/gi, (e, t, r, n, o) => {
                        const a = n.replace(/<[^>]+>/g, "").trim();
                        return a.length > 100 || a.length < 2 ? e : `<h3>${n}${o || ""}</h3>`;
                    }) : a), n = [ {
                        id: "content",
                        type: "Content",
                        heading: "Content",
                        content: r
                    } ], o = function(e) {
                        const t = [];
                        const seen = new Set();
                        const isMetaNav = (id, label) => {
                            const i = String(id || "").toLowerCase(), l = String(label || "").trim();
                            if (/^(topic(title|text|content|retrieveddate|versionrevision|whatsnewcontainer|disclaimer.*|contributor.*)|disclaimer(link|content)?|reviewprocess|contributorssectionweb|drugtitle)$/.test(i)) return true;
                            if (/retrieved|versionrevision|disclaimer|contributor|whatsnew|literaturereview/i.test(i)) return true;
                            if (/^this topic retrieved from/i.test(l)) return true;
                            if (/^topic\s+\d+\s+version\s+[\d.]+$/i.test(l)) return true;
                            if (/^all topics are updated as new evidence becomes available/i.test(l)) return true;
                            if (/^literature review current through/i.test(l)) return true;
                            return false;
                        };
                        const norm = s => String(s || "").replace(/\s+/g, " ").trim();
                        const push = (id, label, level) => {
                            if (!id || seen.has(id)) return;
                            const l = norm(label);
                            if (!l || l.length < 2 || l.length > 220) return;
                            if (isMetaNav(id, l)) return;
                            seen.add(id);
                            t.push({ id, label: l, level });
                        };
                        // Use DOM parsing for robust nested-HTML handling
                        let doc = null;
                        try { if ("undefined" != typeof DOMParser) doc = (new DOMParser).parseFromString(e, "text/html"); } catch (_) {}
                        if (doc) {
                            // 1) article-body-header spans (UWorld-style)
                            doc.querySelectorAll("span.article-body-header[id], span[id].article-body-header").forEach(el => {
                                if (/\barticle-body-subheader\b/i.test(el.className || "")) return;
                                push(el.id, el.textContent, 0);
                            });
                            if (t.length > 0) return t;
                            // 2) semantic heading anchors: elements with id containing role=heading / h1-h6 marker / aria-level
                            const nodes = Array.from(doc.querySelectorAll("[id]"));
                            for (const el of nodes) {
                                const tag = (el.tagName || "").toLowerCase();
                                if (!/^(p|div|section|h[1-6])$/.test(tag)) continue;
                                const id = el.id;
                                let lvl = 0, label = "";
                                if (/^h[1-6]$/.test(tag)) {
                                    lvl = parseInt(tag.substring(1), 10) - 1;
                                    label = el.textContent;
                                } else {
                                    // direct/descendant heading marker (limit depth by preferring closest semantic marker)
                                    const inner = el.querySelector('[role="heading"], span.h1, span.h2, span.h3, span.h4, span.h5, span.h6, h1, h2, h3, h4, h5, h6');
                                    if (inner) {
                                        // ignore if marker belongs to a deeper nested heading anchor (would be picked separately)
                                        const owner = inner.closest("[id]");
                                        if (owner && owner !== el) continue;
                                        const al = inner.getAttribute && inner.getAttribute("aria-level");
                                        const cls = (inner.className || "").toString();
                                        const hc = cls.match(/\bh([1-6])\b/i);
                                        const itag = (inner.tagName || "").toLowerCase().match(/^h([1-6])$/);
                                        lvl = al ? Math.max(0, parseInt(al, 10) - 1) : hc ? Math.max(0, parseInt(hc[1], 10) - 1) : itag ? Math.max(0, parseInt(itag[1], 10) - 1) : 0;
                                        label = inner.textContent;
                                    } else if (/\bheadingAnchor\b/i.test(el.className || "")) {
                                        label = el.textContent;
                                        lvl = 0;
                                    } else {
                                        continue;
                                    }
                                }
                                if (lvl <= 3) push(id, label, lvl);
                            }
                            if (t.length > 0) {
                                const min = Math.min(...t.map(e => e.level));
                                if (min > 0) for (const x of t) x.level -= min;
                                return t;
                            }
                            // 3) p with id > strong
                            doc.querySelectorAll("p[id] > strong").forEach(st => {
                                const p = st.parentElement;
                                if (!p || !p.id) return;
                                if (norm(p.textContent).length < 180) push(p.id, st.textContent, 0);
                            });
                            // 4) generic divs with ids (last resort, filtered)
                            doc.querySelectorAll("div[id]").forEach(el => {
                                const label = norm(el.textContent);
                                if (label.length > 3 && label.length < 180) push(el.id, label, 0);
                            });
                            if (t.length > 0) {
                                const min = Math.min(...t.map(e => e.level));
                                if (min > 0) for (const x of t) x.level -= min;
                            }
                            return t;
                        }
                        // Fallback (no DOMParser): minimal regex extraction
                        let r;
                        const n = /<span[^>]+id\s*=\s*["']([^"']+)["'][^>]*class\s*=\s*["'][^"']*\barticle-body-header\b[^"']*["'][^>]*>(.*?)<\/span>/gi;
                        for (;null !== (r = n.exec(e)); ) { if (!/article-body-subheader/i.test(r[0])) push(r[1], r[2], 0); }
                        if (0 === t.length) {
                            const n2 = /<span[^>]+class\s*=\s*["'][^"']*\barticle-body-header\b[^"']*["'][^>]*id\s*=\s*["']([^"']+)["'][^>]*>(.*?)<\/span>/gi;
                            for (;null !== (r = n2.exec(e)); ) { if (!/article-body-subheader/i.test(r[0])) push(r[1], r[2], 0); }
                        }
                        if (t.length > 0) return t;
                        const o2 = /<(h[1-6])([^>]*?)id\s*=\s*["']([^"']+)["']([^>]*)>(.*?)<\/\1>/gi;
                        for (;null !== (r = o2.exec(e)); ) { const lvl = parseInt(r[1].substring(1), 10) - 1; if (lvl <= 2) push(r[3], r[5], lvl); }
                        if (t.length > 0) return t;
                        return t;
                    }(r);
                    var a;
                    return {
                        id: e.id?.toString() || "unknown",
                        title: e.title,
                        category: t.name,
                        isRead: !1,
                        sections: n,
                        navigationTree: o,
                        payload: e.path ? {
                            path: e.path
                        } : void 0
                    };
                }(t, config);
                viewerRef.current = s, setLoadError(s), setCurrentDocError(null);
                const i = String(s.id ?? r);
                if (o) syncHistory([ i ], 0); else if (n) {
                    const e = historyPathRef.current, t = historyIndexRef.current;
                    if (e[t] !== i) {
                        const r = e.slice(0, t + 1);
                        r.push(i), syncHistory(r, r.length - 1);
                    }
                }
                if (s.navigationTree && s.navigationTree.length > 0) {
                    const e = String(r);
                    updateTocEntries(t => {
                        const r = t => t.map(t => {
                            if ("article" === t.kind && String(t.docKey) === e) {
                                const existing = t.children || [];
                                const onlySynthetic = existing.length > 0 && existing.every(c => "anchor" === c.kind && "string" == typeof c.id && c.id.startsWith("section-"));
                                if (0 === existing.length || onlySynthetic) {
                                    const r = s.navigationTree.map(r => ({
                                        id: `section-${e}-${r.id}`,
                                        name: r.label,
                                        docId: e,
                                        docKey: e,
                                        parentId: t.id,
                                        kind: "anchor",
                                        hasChildren: !1,
                                        section: r.id,
                                        isExpanded: !1
                                    }));
                                    return {
                                        ...t,
                                        children: r,
                                        isExpanded: !0
                                    };
                                }
                            }
                            return t.children ? {
                                ...t,
                                children: r(t.children)
                            } : t;
                        });
                        return r(t);
                    });
                }
                try { De.setItem(ze.LAST_OPENED_ARTICLE + "_" + config.id, String(r)); } catch (_) {}
                return !0;
            }
            return Se.warn("DatabaseReaderAdapter", `Document not found: ${t}`), ue.info("Article not available", {
                description: `Topic ${t} is not included in this database.`,
                duration: 3e3
            }), !1;
        } catch (s) {
            return Se.error("Failed to load article", s, "DatabaseReaderAdapter.loadArticle"), 
            setCurrentDocError(`Failed to load article: ${s instanceof Error ? s.message : String(s)}`), !1;
        } finally {
            a && setLoadingOverlayActive(!1);
        }
    }, [ config, syncHistory, updateTocEntries ]), openArticle = r.useCallback(async e => {
        await loadDocument(e, {
            addToHistory: !0,
            showLoadingOverlay: !0
        });
    }, [ loadDocument ]), goBackInHistory = r.useCallback(async () => {
        const e = historyIndexRef.current - 1;
        if (e < 0) return;
        const t = historyPathRef.current[e];
        await loadDocument(t, {
            addToHistory: !1,
            showLoadingOverlay: !0
        }) && syncHistory(historyPathRef.current, e);
    }, [ loadDocument, syncHistory ]), toggleTocEntry = r.useCallback(async t => {
        const r = e => {
            for (const n of e) {
                if (n.id === t) return n;
                if (n.children) {
                    const e = r(n.children);
                    if (e) return e;
                }
            }
            return null;
        }, n = (e, r) => e.map(e => e.id === t ? {
            ...e,
            ...r
        } : e.children ? {
            ...e,
            children: n(e.children, r)
        } : e), o = r(tocEntriesRef.current);
        if (o) if (o.isExpanded) updateTocEntries(e => n(e, {
            isExpanded: !1
        })); else if (o.children && o.children.length > 0) updateTocEntries(e => n(e, {
            isExpanded: !0
        })); else try {
            let r = await readerService.getTOCChildren(config, t);
            if (0 === r.length && "article" === o.kind && o.docKey) {
                const e = viewerRef.current;
                // Only reuse the currently open document's in-document headings when
                // they belong to THIS article; otherwise expanding a different article
                // would show the wrong document's subheadings.
                e && String(e.id) === String(o.docKey) && e.navigationTree && e.navigationTree.length > 0 && (r = e.navigationTree.map((e, r) => ({
                    id: `section-${o.docKey}-${e.id}`,
                    name: e.label,
                    docId: o.docKey,
                    docKey: o.docKey,
                    parentId: t,
                    kind: "anchor",
                    hasChildren: !1,
                    section: e.id,
                    isExpanded: !1
                })));
            }
            updateTocEntries(e => n(e, {
                children: r,
                isExpanded: !0
            }));
        } catch (a) {
            Se.error("Failed to load TOC children", a, "DatabaseReaderAdapter");
        }
    }, [ config, updateTocEntries ]);
    return loading ? n.jsx("div", {
        className: "h-screen",
        style: {
            backgroundColor: "var(--bg-primary)"
        },
        children: n.jsx(Ye, {
            text: `Loading ${config.name}`,
            size: "md",
            fullScreen: !0,
            spinnerStyle: "custom"
        })
    }) : currentDocError ? n.jsx("div", {
        className: "flex flex-col items-center justify-center h-screen",
        style: {
            backgroundColor: "var(--bg-primary)"
        },
        children: n.jsxs("div", {
            className: "text-center",
            children: [ n.jsx("h2", {
                className: "text-2xl font-bold mb-2",
                style: {
                    color: "var(--error-color, #ef4444)"
                },
                children: "Error"
            }), n.jsx("p", {
                className: "mb-4",
                style: {
                    color: "var(--text-secondary)"
                },
                children: currentDocError
            }), n.jsx("button", {
                onClick: onBack,
                className: "px-4 py-2 rounded transition-colors",
                style: {
                    backgroundColor: "var(--accent-primary)",
                    color: "white"
                },
                onMouseEnter: e => e.currentTarget.style.opacity = "0.9",
                onMouseLeave: e => e.currentTarget.style.opacity = "1",
                children: "Go Back"
            }) ]
        })
    }) : loadError ? n.jsxs("div", {
        className: "relative h-screen",
        children: [ n.jsx(MedicalLibraryViewer, {
            article: loadError,
            categories: historyDocs,
            tocEntries: tocEntries,
            onBack: onBack,
            canGoBackInHistory: historyIndex > 0,
            onHistoryBack: goBackInHistory,
            onArticleSelect: openArticle,
            onTOCExpand: toggleTocEntry,
            databaseConfig: config,
            isBookmarked: !!loadError && x(config.id, historyPath[historyIndex] ?? loadError.id),
            onBookmarkClick: () => {
                loadError && f(config.id, historyPath[historyIndex] ?? loadError.id, loadError.title);
            },
            homeLabel: homeLabel,
            homeIcon: homeIcon,
            libraryName: libraryName
        }), loadingOverlayActive && n.jsx("div", {
            className: "absolute inset-0 z-[80] flex items-center justify-center pointer-events-auto",
            style: {
                backgroundColor: "color-mix(in srgb, var(--bg-primary, #0f172a) 72%, transparent)"
            },
            children: n.jsxs("div", {
                className: "flex items-center gap-3 rounded-2xl border px-4 py-3 shadow-2xl",
                style: {
                    backgroundColor: "color-mix(in srgb, var(--bg-primary, #111827) 92%, white 8%)",
                    borderColor: "color-mix(in srgb, var(--border-color, #334155) 70%, transparent)"
                },
                role: "status",
                "aria-live": "polite",
                children: [ null, n.jsx("span", {
                    className: "text-sm font-semibold",
                    style: {
                        color: "var(--text-primary)"
                    },
                    children: "Loading article..."
                }) ]
            })
        }) ]
    }) : n.jsxs("div", {
        className: "flex flex-col items-center justify-center h-screen",
        style: {
            backgroundColor: "var(--bg-primary)"
        },
        children: [ n.jsx("p", {
            style: {
                color: "var(--text-secondary)"
            },
            children: "No content available"
        }), n.jsx("button", {
            onClick: onBack,
            className: "mt-4 px-4 py-2 rounded transition-colors",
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

async function Sr(e, t, r = 0) {
    for (const o of e) {
        const e = "string" == typeof o.docId ? parseInt(o.docId, 10) : o.docId;
        if (null != e && e >= 0 && !isNaN(e)) return o;
        if (o.children && o.children.length > 0) {
            const e = await Sr(o.children, t, r + 1);
            if (e) return e;
        }
        const a = "string" == typeof o.docId ? parseInt(o.docId, 10) : o.docId;
        if ((null == a || isNaN(a)) && o.id) try {
            const e = "string" == typeof o.id ? parseInt(o.id, 10) : o.id, n = await readerService.getTOCChildren(t, e);
            if (n.length > 0) {
                const e = await Sr(n, t, r + 1);
                if (e) return e;
            }
        } catch (n) {
            Se.error("Failed to load children", n, "findFirstDocument");
        }
    }
    return Se.warn("findFirstDocument", "No document found in TOC entries"), null;
}

export { DatabaseReaderAdapter, NotebookSidebar, SelectionToolbar, ContextHeader, ArticleReader, ReaderSettingsModal, readerService, GetItemDatabaseConfig, invalidateCatalogCache, useNotebookStore, HIGHLIGHT_COLOR_PRESETS, getCachedCatalogItems, articleHighlightsStore, IsDatabaseItem, buildCatalogItems, useDebouncedValue };
if (typeof document !== "undefined" && !document.querySelector('link[data-mm-serif-font]')) {
  const l = document.createElement("link");
  l.rel = "stylesheet";
  l.href = "./assets/fonts-serif.css";
  l.setAttribute("data-mm-serif-font", "1");
  document.head.appendChild(l);
}
