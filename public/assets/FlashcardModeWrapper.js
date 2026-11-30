const __vite__mapDeps = (i, m = __vite__mapDeps, d = m.f || (m.f = [ "./index.js", "./vendor.js", "./index.css" ])) => i.map(i => d[i]);

// ----------------------------------------------------------------
// FlashcardModeWrapper.js — Flashcard study mode
// ----------------------------------------------------------------
// Wraps the flashcard study experience. Manages deck selection,
// card display with flip animations, spaced repetition scheduling,
// and session progress tracking.
//
// Major sections:
//   Imports & vendor aliases
//   Flashcard deck definitions
//   FlashcardModeWrapper component — main wrapper
//   Card display & flip logic
//   Session management
//
// Imports: vendor.js, shared-components.js, index.js,
//          flashcardProgressService.js, flashcardSyncService.js
// Used by: ui-components.js (lazy import)
// ----------------------------------------------------------------

var e = Object.defineProperty, t = (t, s, r) => ((t, s, r) => s in t ? e(t, s, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: r
}) : t[s] = r)(t, "symbol" != typeof s ? s + "" : s, r);

import { r as s, _ as r, b as a, y as n, aX as l, aN as o, aZ as c, aC as i, aO as d, B as u, am as m, bd as x, b2 as h, ab as p, b0 as y, aJ as g, aH as f, aA as v, ac as b, bg as j, X as w, a_ as N, be as k } from "./vendor.js";

import { TabPageHeader } from "./shared-components.js";

import { offlineSession as C, toastApi as S, UPDATE_MESSAGES as D, logger as _, Dialog as A, DialogContent as M, DialogHeader as I, DialogTitle as R, DialogDescription as L, DialogFooter as O, safeLocalStorage as F, LoadingScreen as U } from "./index.js";

import { readDeckCategories as $, readNotebookCategories as Q, FlashcardBankManager as P, filterDeckCategoriesByTags as W, isCardMarked as z, FlashcardViewer as q } from "./FlashcardViewer.js";

import { flashcardProgressService as V } from "./flashcardProgressService.js";

import { base64ToBytes } from "./helpers.js";

import { Switch as G } from "./switch.js";

import "./ImageViewer.js";

import "./button.js";

import "./dropdown-menu.js";

// Skeleton placeholder grid (original index.js export `Rs`/`Skeleton`,
// dropped from the barrel by the 2026-09 Phase-3 dead-export sweep; the only
// remaining consumer is this file's deck-list loading branch).
function Skeleton({lines: e = 3, className: t = "", avatar: r = !0}) {
    return a.jsx("div", {
        className: `space-y-3 ${t}`,
        children: Array.from({
            length: e
        }).map((e, t) => a.jsx("div", {
            className: "animate-pulse rounded-2xl border border-[var(--border-color)]/50 bg-[var(--bg-secondary)] p-4",
            children: a.jsxs("div", {
                className: "flex space-x-4",
                children: [ r && a.jsx("div", {
                    className: "h-10 w-10 flex-shrink-0 rounded-full bg-[var(--bg-tertiary)]"
                }), a.jsxs("div", {
                    className: "flex-1 space-y-2 py-1",
                    children: [ a.jsx("div", {
                        className: "h-4 w-3/4 rounded-full bg-[var(--bg-tertiary)]"
                    }), a.jsx("div", {
                        className: "h-4 w-1/2 rounded-full bg-[var(--bg-tertiary)]"
                    }) ]
                }) ]
            })
        }, t))
    });
}

// v0.15: build the version/manifest-tag chips rendered on the deck cards.
const buildFlashBadges = (version, tags) => {
    const out = [];
    const v = version && !["local", "offline", "unknown", ""].includes(String(version).toLowerCase()) ? version : null;
    if (v) out.push(a.jsx("span", {
        className: "mm-tab-badge",
        children: v
    }, "v"));
    const list = Array.isArray(tags) ? tags : [];
    for (const t of list) {
        if (!t) continue;
        out.push(a.jsx("span", {
            className: "mm-tab-badge",
            children: String(t)
        }, "t:" + t));
    }
    return out;
};

// v0.15: My Decks is the local collections card (no resource behind it).
// Resource cards are built at runtime from the installed flashcard resources
// (downloaded + catalog) - one card per installed resource, never hardcoded.
const MYDECKS_TAB = {
    type: "mydecks",
    name: "My Decks",
    description: "Your personal flashcard collections",
    publisher: "MingMing",
    icon: a.jsx(o, {
        className: "w-8 h-8"
    }),
};
// Vendor icon aliases for the deck cards, captured at module scope so they
// stay valid inside X (where `i` is destructured to the signed-in user).
const DECK_TAB_ICONS = { mydecks: o, resource: d };

const X = ({onSelect: e, onBack: t}) => {
    const {user: i} = C();
    const k = t => e(t.type);
    const [tabs, setTabs] = s.useState(null);
    s.useEffect(() => {
      (async () => {
        try {
          // qbank.js uses the same two services: the local resource loader
          // (imported DBs on disk) and the unified resource manager (catalog).
          const idx = await import("./index.js");
          const st = idx.localResourceLoader;
          const um = idx.unifiedResourceManager;
          const downloaded = await (st && st.getDownloadedResources ? st.getDownloadedResources() : Promise.resolve([]));
          const flashcards = downloaded.filter(r => r && r.manifest && (r.manifest.adapter === "flashcard" || r.manifest.type === "flashcard" || r.type === "flashcard"));
          // Map resource folder -> entry (only installed resources carry
          // manifests). Cards are built from this list alone - the catalog is
          // only an enrichment source for ids already here, never a source of
          // new cards. Entries whose id is the actual folder name win over
          // aliases (e.g. step2-flashcards -> step2-flashcards-demo).
          const byId = {};
          for (const r of flashcards) {
              const rid = r.resourceId || r.id;
              if (!rid) continue;
              const dir = r.localDir || rid;
              const cur = byId[dir];
              if (!cur || (cur.resourceId !== dir && (r.resourceId || r.id) === dir)) byId[dir] = r;
          }
          const byManifest = {};
          for (const r of Object.values(byId)) byManifest[r.resourceId || r.id] = r.manifest && typeof r.manifest === "object" ? r.manifest : r;
          // Best-effort enrichment (icon/tags/version) for the same ids.
          const catalogLoader = um;
          const catalogFlashcards = catalogLoader && catalogLoader.getResourcesByTypePreferCache ? await catalogLoader.getResourcesByTypePreferCache("flashcard").catch(() => []) : [];
          for (const r of catalogFlashcards) {
              const rid = r.id || r.resourceId;
              if (rid && byManifest[rid]) byManifest[rid] = { ...(r.manifest || r), ...byManifest[rid] };
          }
          const flashIconUrl = (resId, mf) => {
              if (!resId || !mf || !mf.icon) return null;
              const raw = window.__TAURI__ ? `mingming-local://${resId}/${mf.icon}` : `/local-databases/${resId}/${mf.icon}`;
              const needsWorkaround = window.__TAURI__ && (/Windows|Android/i.test(navigator.userAgent) || (window.__APP_VERSION__ || "").match(/-win|-android/));
              return needsWorkaround ? raw.replace(/^mingming-local:\/\//, "http://mingming-local.localhost/") : raw;
          };
          // One card per installed flashcard resource - nothing hardcoded.
          const resourceCards = Object.entries(byManifest).map(([rid, mf]) => ({
              type: rid,
              name: (mf && (mf.displayName || mf.name)) || rid,
              description: (mf && mf.description) || "",
              publisher: (mf && mf.publisher) || "",
              manifestVersion: (mf && mf.version) || null,
              manifestTags: (mf && Array.isArray(mf.tags) ? mf.tags : []),
              icon: a.jsx(DECK_TAB_ICONS.resource, { className: "w-8 h-8" }),
              iconUrl: flashIconUrl(rid, mf)
          }));
          setTabs([ MYDECKS_TAB, ...resourceCards ]);
        } catch (_) { setTabs([ MYDECKS_TAB ]); }
      })();
    }, []);
    const list = tabs || [ MYDECKS_TAB ];
    return a.jsxs("div", {
        className: "h-screen flex flex-col overflow-hidden mm-tab-root",
        style: {
            background: "var(--bg-primary)"
        },
        children: [ a.jsx(TabPageHeader, {
            onBack: t,
            icon: a.jsx(o, {}),
            title: "Flashcards",
            subtitle: "Select a deck to study"
        }), a.jsx("div", {
            className: "flex-1 overflow-y-auto",
            style: {
                WebkitOverflowScrolling: "touch",
                overscrollBehavior: "contain"
            },
            children: a.jsxs("div", {
            className: "max-w-6xl mx-auto px-4 py-8",
            children: [ a.jsx("h2", {
                className: "text-lg font-semibold text-[var(--text-primary)] mb-6",
                children: "Choose Your Deck"
            }), a.jsx("div", {
                className: "mm-tab-grid mm-tab-grid-flashcard",
                children: list.map(e => {
                    const badges = buildFlashBadges(e.manifestVersion, e.manifestTags);
                    return a.jsxs("div", {
                    onClick: () => k(e),
                    role: "button",
                    tabIndex: 0,
                    onKeyDown: t => {
                        "Enter" !== t.key && " " !== t.key || (t.preventDefault(), k(e));
                    },
                    className: "mm-tab-card",
                    children: [ a.jsxs("div", {
                        className: "mm-tab-card-top",
                        children: [ a.jsx("div", {
                            className: "mm-tab-card-icon",
                            children: e.iconUrl ? a.jsx("img", {
                                src: e.iconUrl,
                                alt: e.name,
                                "data-no-intercept": "true",
                                onError: t => {
                                    t.target.style.display = "none";
                                }
                            }) : a.jsx("div", {
                                className: "mm-fallback-icon",
                                children: e.icon
                            })
                        }), a.jsx("h3", {
                            className: "mm-tab-card-title",
                            children: e.name
                        }), badges.length > 0 && a.jsx("div", {
                            className: "mm-tab-card-badges mm-badge-flash",
                            children: badges
                        }) ]
                    }), a.jsx("p", {
                        className: "mm-tab-card-desc",
                        children: e.description
                    }), a.jsxs("div", {
                        className: "mm-tab-card-footer",
                        children: [ a.jsx("div", {
                            className: "mm-tab-card-info",
                            children: e.publisher
                        }) ]
                    }) ]
                }, e.type);
                })
            }) ]
            })
        }) ]
    });
};

async function ne(e) {
    const {deckName: t, cards: s} = e;
    _.info(`[AnkiExport] Exporting ${s.length} cards as "${t}"`, {}, "AnkiExport");
    // The collection is built in Rust: rusqlite writes the Anki schema and
    // the zip crate packages it. The renderer used to do the same with the
    // sql.js WASM build and JSZip, which meant shipping 643 KB of wasm for
    // one export.
    const a = await r(async () => {
        const w = typeof window !== "undefined" ? window.__TAURI__ : null;
        const invoke = w && (w.core?.invoke || w.invoke) ? (w.core?.invoke || w.invoke).bind(w.core || w) : null;
        if (!invoke) throw new Error("Anki export needs the desktop app (the PWA build has no SQLite backend)");
        return await invoke("export_anki", {
            req: {
                deckName: t,
                cards: s.map(e => ({
                    frontHtml: e.frontHtml || "",
                    backHtml: e.backHtml || "",
                    tags: e.tags || []
                }))
            }
        });
    }, [], import.meta.url);
    // The deck stays base64 here: desktop writes it through the native save
    // dialog, and only the web/PWA fallback needs the bytes.
    return _.info(`[AnkiExport] Export complete: ${(base64ToBytes(a).length / 1024).toFixed(1)} KB`, {}, "AnkiExport"), 
    a;
}

// Saves the deck. `e` is the base64 `.apkg` from export_anki.
//
// Desktop has no webview download handler - vendored wry registers one only
// when the app sets a `download_started_handler`, and the app sets none - so a
// blob `<a download>` is a silent no-op on WebKitGTK. That path now goes
// through the native save dialog + the Rust `write_base64_file` command.
// Returns false when the user cancelled (the caller must not report success);
// the blob anchor stays as the web/PWA download.
async function le(e, t) {
    const rt = typeof window !== "undefined" && typeof window.getRuntime === "function" ? window.getRuntime() : null;
    if (rt?.name === "tauri" && rt.hasSaveDialog) {
        const saved = await rt.saveBase64File(t, e, {
            filters: [ { name: "Anki deck", extensions: [ "apkg" ] } ]
        });
        if (!saved) return _.info("[AnkiExport] Save cancelled", { filename: t }, "AnkiExport"), !1;
        return _.info("[AnkiExport] Deck saved", { filename: t, path: saved.path, size: saved.size }, "AnkiExport"), !0;
    }
    const n = base64ToBytes(e), s = URL.createObjectURL(new Blob([ n ], { type: "application/octet-stream" })), r = document.createElement("a");
    r.href = s, r.download = t, document.body.appendChild(r), r.click(), document.body.removeChild(r), 
    URL.revokeObjectURL(s);
    return !0;
}

async function oe(e) {
    const t = $().filter(t => t.tags.includes(e));
    if (0 === t.length) throw new Error(`No cards found with tag "${e}"`);
    return le(await ne({
        deckName: `MingMing - ${e}`,
        cards: t
    }), `${e.replace(/[^a-zA-Z0-9_\- ]/g, "").trim() || "tag"}.apkg`);
}

function LockedDeckScreen({card: e}) {
    return e.is_locked ? a.jsx("div", {
        className: "mm-tab-card items-center justify-center min-h-[100px]",
        children: a.jsx(x, {
            className: "w-10 h-10",
            style: {
                color: "var(--text-tertiary)"
            }
        })
    }) : a.jsx("div", {
        className: "mm-tab-card cursor-pointer min-h-[100px] flex items-center",
        children: a.jsx("p", {
            className: "text-sm line-clamp-4",
            style: {
                color: "var(--text-primary)"
            },
            children: e.question
        })
    });
}

function DeckBrowseScreen({onDeckClick: onDeckClick, onCardClick: onCardClick, selectedDatabase: selectedDatabase, manifestDisplayName: manifestDisplayName, showDatabaseDecks: showDatabaseDecks = !0, autoAdvanceEnabled: autoAdvanceEnabled, autoAdvanceSeconds: autoAdvanceSeconds, onAutoAdvanceEnabledChange: onAutoAdvanceEnabledChange, onAutoAdvanceSecondsChange: onAutoAdvanceSecondsChange}) {
    const [searchQuery, setSearchQuery] = s.useState(""), [decks, setDecks] = s.useState([]), [deckSamples, setDeckSamples] = s.useState({}), [loading, setLoading] = s.useState(!0), [showMarkedOnly, setShowMarkedOnly] = s.useState(!1), [tagGroups, setTagGroups] = s.useState({}), [autoAdvanceDialogOpen, setAutoAdvanceDialogOpen] = s.useState(!1), [exportingDeck, setExportingDeck] = s.useState(null), runAnkiExport = async (e, t) => {
        if (!exportingDeck) {
            setExportingDeck(t);
            try {
                // false = the user cancelled the save dialog: no success toast,
                // and no error either.
                const saved = await e();
                !1 !== saved && S.success("Exported to Anki (.apkg)", {
                    duration: 2e3
                });
            } catch (s) {
                _.error("Anki export failed", s, "BrowseTab"), S.error("Export failed. Please try again.");
            } finally {
                setExportingDeck(null);
            }
        }
    };
    s.useEffect(() => {
        let e = !1;
        return _.debug("Database changed", {
            database: selectedDatabase
        }, "BrowseTab"), (async () => {
            setLoading(!0);
            try {
                _.debug("Loading decks for database", {
                    database: selectedDatabase
                }, "BrowseTab");
                const t = await P.getAllDecks();
                if (e) return;
                _.debug("Loaded decks", {
                    count: t.length
                }, "BrowseTab"), setDecks(t);
                const s = {};
                for (const r of t) {
                    if (e) return;
                    const t = await P.getFlashcardsSample(r.id);
                    s[r.id] = t;
                }
                if (e) return;
                setDeckSamples(s);
                const a = W([]), n = {};
                if (a.forEach(e => {
                    e.tags && 0 !== e.tags.length ? e.tags.forEach(t => {
                        n[t] || (n[t] = []), n[t].push(e);
                    }) : (n.Untagged || (n.Untagged = []), n.Untagged.push(e));
                }), e) return;
                setTagGroups(n), _.debug("Loaded tag groups", {
                    count: Object.keys(n).length
                }, "BrowseTab");
            } catch (t) {
                e || _.error("Error loading flashcard decks", t, "BrowseTab");
            } finally {
                e || setLoading(!1);
            }
        })(), () => {
            e = !0;
        };
    }, [ selectedDatabase ]);
    const filterMarkedCards = e => showMarkedOnly ? e.filter(e => {
        return t = e.id, z(t);
        var t;
    }) : e, visibleDecks = decks.filter(e => {
        if (!showDatabaseDecks) return e.id.startsWith("user_") || e.id.startsWith("deck_");
        if (e.id.startsWith("user_") || e.id.startsWith("deck_")) return !1;
        if (!e.id.startsWith(selectedDatabase + "_")) return !1;
        return e.name.toLowerCase().includes(searchQuery.toLowerCase());
    }), allTaggedCards = Object.values(tagGroups).flat(), myDecksPresent = !showDatabaseDecks && (allTaggedCards.length > 0 || decks.some(e => (e.id.startsWith("user_") || e.id.startsWith("deck_")) && e.count > 0)), databaseDecksPresent = showDatabaseDecks && visibleDecks.filter(e => !e.id.startsWith("user_")).some(e => {
        const t = deckSamples[e.id] || [];
        return filterMarkedCards(t).length > 0;
    }), hasVisibleDecks = myDecksPresent || databaseDecksPresent;
    return loading ? a.jsx("div", {
        className: "py-4",
        children: null
    }) : a.jsxs("div", {
        style: {
            WebkitOverflowScrolling: "touch",
            overscrollBehavior: "contain"
        },
        children: [ a.jsxs("div", {
            className: "flex items-center gap-2 mb-4 sm:mb-6",
            children: [ a.jsxs("div", {
                className: "relative flex-1",
                children: [ a.jsx(h, {
                    className: "absolute left-3 top-1/2 transform -translate-y-1/2 text-[var(--text-secondary)] w-4 h-4 md:w-5 md:h-5"
                }), a.jsx("input", {
                    type: "text",
                    placeholder: "Search decks...",
                    value: searchQuery,
                    onChange: e => setSearchQuery(e.target.value),
                    className: "w-full pl-9 md:pl-10 h-10 md:h-12 text-sm rounded-xl focus:outline-none focus:ring-2 transition-all",
                    style: {
                        background: "var(--bg-secondary)",
                        border: "1px solid var(--border-color)",
                        color: "var(--text-primary)",
                        "--tw-ring-color": "var(--accent-primary)"
                    }
                }) ]
            }), a.jsx("button", {
                onClick: () => setShowMarkedOnly(!showMarkedOnly),
                className: "flex items-center justify-center px-2 sm:px-3 py-2 rounded-lg transition-colors flex-shrink-0",
                style: {
                    background: showMarkedOnly ? "var(--accent-primary)" : "var(--bg-secondary)",
                    border: "1px solid var(--border-color)",
                    color: showMarkedOnly ? "#ffffff" : "var(--text-primary)"
                },
                title: "Show marked only",
                children: a.jsx(p, {
                    className: "w-4 h-4 " + (showMarkedOnly ? "fill-current" : "")
                })
            }), a.jsx("button", {
                onClick: () => setAutoAdvanceDialogOpen(!0),
                className: "flex items-center justify-center px-2 sm:px-3 py-2 rounded-lg transition-colors flex-shrink-0",
                style: {
                    background: autoAdvanceEnabled ? "var(--accent-primary)" : "var(--bg-secondary)",
                    border: "1px solid var(--border-color)",
                    color: autoAdvanceEnabled ? "#ffffff" : "var(--text-primary)"
                },
                title: "Auto advance",
                children: a.jsx(y, {
                    className: "w-4 h-4"
                })
            }) ]
        }), a.jsx(A, {
            open: autoAdvanceDialogOpen,
            onOpenChange: setAutoAdvanceDialogOpen,
            children: a.jsxs(M, {
                className: "w-[90vw] max-w-[425px] z-50 p-6 rounded-lg shadow-lg !animate-none data-[state=open]:!animate-none data-[state=closed]:!animate-none",
                style: {
                    background: "var(--bg-secondary)",
                    border: "1px solid var(--border-color)",
                    color: "var(--text-primary)",
                    position: "fixed",
                    left: "50%",
                    top: "50%",
                    transform: "translate(-50%, -50%)",
                    margin: 0
                },
                children: [ a.jsxs(I, {
                    children: [ a.jsx(R, {
                        children: "Browse Auto Advance"
                    }), a.jsx(L, {
                        children: "Automatically move to the next card after showing the answer."
                    }) ]
                }), a.jsxs("div", {
                    className: "space-y-3",
                    children: [ a.jsxs("div", {
                        className: "flex items-center justify-between gap-3",
                        children: [ a.jsxs("div", {
                            children: [ a.jsx("div", {
                                className: "text-sm font-medium",
                                style: {
                                    color: "var(--text-primary)"
                                },
                                children: "Auto Advance"
                            }), a.jsx("div", {
                                className: "text-xs",
                                style: {
                                    color: "var(--text-secondary)"
                                },
                                children: "Only applies in browse mode"
                            }) ]
                        }), a.jsx(G, {
                            checked: autoAdvanceEnabled,
                            onCheckedChange: onAutoAdvanceEnabledChange
                        }) ]
                    }), autoAdvanceEnabled && a.jsxs("div", {
                        className: "space-y-2",
                        children: [ a.jsx("div", {
                            className: "text-xs font-medium",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: "Auto Advance Timer"
                        }), a.jsx("div", {
                            className: "grid grid-cols-3 gap-2",
                            children: [ 5, 10, 15, 20 ].map(e => a.jsxs("button", {
                                onClick: () => onAutoAdvanceSecondsChange(e),
                                className: "px-3 py-2 rounded-lg text-xs transition-colors",
                                style: {
                                    background: autoAdvanceSeconds === e ? "var(--accent-primary)" : "var(--bg-secondary)",
                                    color: autoAdvanceSeconds === e ? "#ffffff" : "var(--text-primary)",
                                    border: "1px solid " + (autoAdvanceSeconds === e ? "var(--accent-primary)" : "var(--border-color)")
                                },
                                children: [ e, "s" ]
                            }, e))
                        }) ]
                    }) ]
                }), a.jsx(O, {
                    children: a.jsx("button", {
                        onClick: () => setAutoAdvanceDialogOpen(!1),
                        className: "px-4 py-2 rounded-lg text-sm",
                        style: {
                            background: "var(--bg-secondary)",
                            color: "var(--text-primary)",
                            border: "1px solid var(--border-color)"
                        },
                        children: "Close"
                    })
                }) ]
            })
        }), a.jsx("div", {
            className: "mb-6",
            children: hasVisibleDecks ? a.jsxs(a.Fragment, {
                children: [ !showDatabaseDecks && allTaggedCards.length > 0 && a.jsxs("div", {
                    className: "mb-8",
                    children: [ a.jsx("div", {
                        className: "flex justify-end mb-4",
                        children: a.jsxs("button", {
                            onClick: () => runAnkiExport(() => async function() {
                                const e = $();
                                if (0 === e.length) throw new Error("No flashcards found to export");
                                return le(await ne({
                                    deckName: "MingMing - All Cards",
                                    cards: e
                                }), "MingMing_All_Cards.apkg");
                            }(), "all"),
                            disabled: !!exportingDeck,
                            className: "flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors",
                            style: {
                                background: "var(--bg-secondary)",
                                border: "1px solid var(--border-color)",
                                color: "var(--accent-primary)",
                                opacity: exportingDeck ? .5 : 1
                            },
                            title: "Export all cards to Anki",
                            children: [ a.jsx(m, {
                                className: "w-3.5 h-3.5"
                            }), "all" === exportingDeck ? "Exporting..." : "Export All to Anki" ]
                        })
                    }), decks.filter(e => e.id.startsWith("user_") || e.id.startsWith("deck_")).map(e => {
                        const s = decks.filter(e => e.id.startsWith("user_") || e.id.startsWith("deck_")), r = s.flatMap(e => [ e.id, e.id.replace("user_", "") ]), n = s[0]?.id === e.id, l = new Set, o = allTaggedCards.filter(t => {
                            if (l.has(t.id)) return !1;
                            const s = t.deckId === e.id || t.deckId === e.id.replace("user_", ""), a = !t.deckId || !r.includes(t.deckId);
                            return !!(s || n && a) && (l.add(t.id), !0);
                        }), c = filterMarkedCards(o);
                        if (0 === c.length) return null;
                        const i = {};
                        return c.forEach(e => {
                            (e.tags && e.tags.length > 0 ? e.tags : [ "Untagged" ]).forEach(t => {
                                i[t] || (i[t] = []), i[t].find(t => t.id === e.id) || i[t].push(e);
                            });
                        }), a.jsxs("div", {
                            className: "mb-8",
                            children: [ a.jsxs("div", {
                                className: "flex items-center gap-3 mb-4",
                                children: [ a.jsx("h2", {
                                    className: "text-lg font-semibold",
                                    style: {
                                        color: "var(--text-primary)"
                                    },
                                    children: e.name
                                }), a.jsxs("span", {
                                    className: "text-sm",
                                    style: {
                                        color: "var(--text-secondary)"
                                    },
                                    children: [ "(", c.length, ")" ]
                                }), a.jsxs("button", {
                                    onClick: t => {
                                        t.stopPropagation(), runAnkiExport(() => async function(e) {
                                            const t = $(), s = Q(), r = e.replace("user_", ""), a = s.find(t => t.id === r || t.id === e), n = a?.name || "MingMing Deck", l = s.flatMap(e => [ e.id, `user_${e.id}` ]), o = s.length <= 1 || s[0]?.id === r, c = t.filter(t => {
                                                const s = t.deckId === r || t.deckId === e, a = !t.deckId || !l.includes(t.deckId);
                                                return s || o && a;
                                            });
                                            if (0 === c.length) throw new Error("No cards found in this deck");
                                            return le(await ne({
                                                deckName: n,
                                                cards: c
                                            }), `${n.replace(/[^a-zA-Z0-9_\- ]/g, "").trim() || "deck"}.apkg`);
                                        }(e.id), `deck_${e.id}`);
                                    },
                                    disabled: !!exportingDeck,
                                    className: "ml-auto flex items-center gap-1 px-2 py-1 rounded-md text-xs transition-colors",
                                    style: {
                                        color: "var(--accent-primary)",
                                        opacity: exportingDeck ? .5 : 1
                                    },
                                    title: "Export deck to Anki",
                                    children: [ a.jsx(m, {
                                        className: "w-3 h-3"
                                    }), exportingDeck === `deck_${e.id}` ? "Exporting..." : "Anki" ]
                                }) ]
                            }), Object.entries(i).filter(([e]) => !searchQuery || e.toLowerCase().includes(searchQuery.toLowerCase())).map(([e, s]) => {
                                const r = s.slice(0, 6), n = s.length > 6, l = `hsl(${e.split("").reduce((e, t) => e + t.charCodeAt(0), 0) % 360}, 65%, 55%)`;
                                return a.jsxs("div", {
                                    className: "mb-6",
                                    children: [ a.jsxs("div", {
                                        className: "flex items-center gap-3 mb-4",
                                        children: [ a.jsx("div", {
                                            className: "w-8 h-8 rounded-full flex items-center justify-center text-white font-semibold text-sm",
                                            style: {
                                                backgroundColor: l
                                            },
                                            children: e.charAt(0).toUpperCase()
                                        }), a.jsx("h3", {
                                            className: "text-base",
                                            style: {
                                                color: "var(--text-primary)"
                                            },
                                            children: e
                                        }), a.jsxs("span", {
                                            className: "text-sm",
                                            style: {
                                                color: "var(--text-secondary)"
                                            },
                                            children: [ "(", s.length, ")" ]
                                        }), "Untagged" !== e && a.jsx("button", {
                                            onClick: t => {
                                                t.stopPropagation(), runAnkiExport(() => oe(e), `tag_${e}`);
                                            },
                                            disabled: !!exportingDeck,
                                            className: "ml-auto flex items-center gap-1 px-2 py-1 rounded-md text-xs transition-colors hover:bg-[var(--bg-tertiary)]",
                                            style: {
                                                color: "var(--text-secondary)",
                                                opacity: exportingDeck ? .5 : 1
                                            },
                                            title: `Export "${e}" to Anki`,
                                            children: a.jsx(m, {
                                                className: "w-3 h-3"
                                            })
                                        }) ]
                                    }), 0 === s.length ? a.jsx("div", {
                                        className: "text-center py-8 rounded-lg",
                                        style: {
                                            background: "var(--bg-secondary)",
                                            border: "1px solid var(--border-color)"
                                        },
                                        children: a.jsx("p", {
                                            className: "text-sm",
                                            style: {
                                                color: "var(--text-secondary)"
                                            },
                                            children: "No flashcards found."
                                        })
                                    }) : a.jsxs("div", {
                                        className: "mm-tab-grid mm-tab-grid-flashcard",
                                        children: [ r.map(s => a.jsx("div", {
                                            onClick: () => onCardClick?.(s.id, s.deckId || "notes", e, l),
                                            className: "cursor-pointer",
                                            children: a.jsx(LockedDeckScreen, {
                                                card: {
                                                    id: s.id,
                                                    question: s.frontHtml.replace(/<[^>]*>/g, "").substring(0, 100),
                                                    is_locked: !1,
                                                    deck_id: s.deckId || "notes",
                                                    answer: "",
                                                    order_index: 0,
                                                    created_at: ""
                                                }
                                            })
                                        }, s.id)), n && a.jsx("div", {
                                            className: "rounded-lg p-4 flex items-center justify-center",
                                            style: {
                                                background: "var(--bg-secondary)",
                                                border: "1px solid var(--border-color)"
                                            },
                                            children: a.jsxs("span", {
                                                className: "text-sm",
                                                style: {
                                                    color: "var(--text-secondary)"
                                                },
                                                children: [ "+", s.length - 6, " more" ]
                                            })
                                        }) ]
                                    }) ]
                                }, e);
                            }) ]
                        }, e.id);
                    }), 0 === decks.filter(e => e.id.startsWith("user_") || e.id.startsWith("deck_")).length && (() => {
                        const e = decks.filter(e => e.id.startsWith("user_") || e.id.startsWith("deck_")).flatMap(e => [ e.id, e.id.replace("user_", "") ]), s = new Set, r = allTaggedCards.filter(t => !(t.deckId && e.includes(t.deckId) || s.has(t.id) || (s.add(t.id), 
                        0))), n = filterMarkedCards(r);
                        if (0 === n.length) return null;
                        const l = {};
                        return n.forEach(e => {
                            (e.tags && e.tags.length > 0 ? e.tags : [ "Untagged" ]).forEach(t => {
                                l[t] || (l[t] = []), l[t].find(t => t.id === e.id) || l[t].push(e);
                            });
                        }), a.jsxs("div", {
                            className: "mb-8",
                            children: [ a.jsx("h2", {
                                className: "text-lg font-semibold mb-4",
                                style: {
                                    color: "var(--text-primary)"
                                },
                                children: "Unsorted Cards"
                            }), Object.entries(l).filter(([e]) => !searchQuery || e.toLowerCase().includes(searchQuery.toLowerCase())).map(([e, s]) => {
                                const r = s.slice(0, 6), n = s.length > 6, l = `hsl(${e.split("").reduce((e, t) => e + t.charCodeAt(0), 0) % 360}, 65%, 55%)`;
                                return a.jsxs("div", {
                                    className: "mb-6",
                                    children: [ a.jsxs("div", {
                                        className: "flex items-center gap-3 mb-4",
                                        children: [ a.jsx("div", {
                                            className: "w-8 h-8 rounded-full flex items-center justify-center text-white font-semibold text-sm",
                                            style: {
                                                backgroundColor: l
                                            },
                                            children: e.charAt(0).toUpperCase()
                                        }), a.jsx("h3", {
                                            className: "text-base",
                                            style: {
                                                color: "var(--text-primary)"
                                            },
                                            children: e
                                        }), a.jsxs("span", {
                                            className: "text-sm",
                                            style: {
                                                color: "var(--text-secondary)"
                                            },
                                            children: [ "(", s.length, ")" ]
                                        }), "Untagged" !== e && a.jsx("button", {
                                            onClick: t => {
                                                t.stopPropagation(), runAnkiExport(() => oe(e), `tag_${e}`);
                                            },
                                            disabled: !!exportingDeck,
                                            className: "ml-auto flex items-center gap-1 px-2 py-1 rounded-md text-xs transition-colors hover:bg-[var(--bg-tertiary)]",
                                            style: {
                                                color: "var(--text-secondary)",
                                                opacity: exportingDeck ? .5 : 1
                                            },
                                            title: `Export "${e}" to Anki`,
                                            children: a.jsx(m, {
                                                className: "w-3 h-3"
                                            })
                                        }) ]
                                    }), a.jsxs("div", {
                                        className: "mm-tab-grid mm-tab-grid-flashcard",
                                        children: [ r.map(s => a.jsx("div", {
                                            onClick: () => onCardClick?.(s.id, s.deckId || "notes", e, l),
                                            className: "cursor-pointer",
                                            children: a.jsx(LockedDeckScreen, {
                                                card: {
                                                    id: s.id,
                                                    question: s.frontHtml.replace(/<[^>]*>/g, "").substring(0, 100),
                                                    is_locked: !1,
                                                    deck_id: s.deckId || "notes",
                                                    answer: "",
                                                    order_index: 0,
                                                    created_at: ""
                                                }
                                            })
                                        }, s.id)), n && a.jsx("div", {
                                            className: "rounded-lg p-4 flex items-center justify-center",
                                            style: {
                                                background: "var(--bg-secondary)",
                                                border: "1px solid var(--border-color)"
                                            },
                                            children: a.jsxs("span", {
                                                className: "text-sm",
                                                style: {
                                                    color: "var(--text-secondary)"
                                                },
                                                children: [ "+", s.length - 6, " more" ]
                                            })
                                        }) ]
                                    }) ]
                                }, e);
                            }) ]
                        });
                    })() ]
                }), showDatabaseDecks && visibleDecks.filter(e => !e.id.startsWith("user_")).length > 0 && a.jsxs("div", {
                    children: [ a.jsxs("h2", {
                        className: "text-lg font-semibold mb-4",
                        style: {
                            color: "var(--text-primary)"
                        },
                        children: manifestDisplayName || ("Database Flashcards")
                    }), visibleDecks.filter(e => !e.id.startsWith("user_")).map(s => {
                        const r = deckSamples[s.id] || [], n = filterMarkedCards(r);
                        if (0 === n.length && showMarkedOnly) return null;
                        const l = n.slice(0, 6), o = n.length > 6;
                        return a.jsxs("div", {
                            className: "mb-6",
                            children: [ a.jsxs("div", {
                                className: "flex items-center gap-3 mb-4",
                                children: [ a.jsx("div", {
                                    className: "w-8 h-8 rounded-full flex items-center justify-center text-white font-semibold text-sm",
                                    style: {
                                        backgroundColor: s.color
                                    },
                                    children: s.name.charAt(0).toUpperCase()
                                }), a.jsx("h3", {
                                    className: "text-base",
                                    style: {
                                        color: "var(--text-primary)"
                                    },
                                    children: s.name
                                }), a.jsxs("span", {
                                    className: "text-sm",
                                    style: {
                                        color: "var(--text-secondary)"
                                    },
                                    children: [ "(", showMarkedOnly ? n.length : s.count, ")" ]
                                }), a.jsx("button", {
                                    onClick: () => onDeckClick(s.id, s.name, s.color),
                                    className: "ml-auto text-sm transition-colors",
                                    style: {
                                        color: "var(--accent-primary)"
                                    },
                                    onMouseEnter: e => e.currentTarget.style.opacity = "0.8",
                                    onMouseLeave: e => e.currentTarget.style.opacity = "1",
                                    children: "See All"
                                }) ]
                            }), a.jsxs("div", {
                                className: "mm-tab-grid mm-tab-grid-flashcard",
                                children: [ l.map(e => a.jsx("div", {
                                    onClick: () => onCardClick?.(e.id, s.id, s.name, s.color),
                                    className: "cursor-pointer",
                                    children: a.jsx(LockedDeckScreen, {
                                        card: {
                                            id: e.id,
                                            question: e.frontHtml.replace(/<[^>]*>/g, "").substring(0, 100),
                                            is_locked: !1,
                                            deck_id: s.id,
                                            answer: "",
                                            order_index: 0,
                                            created_at: ""
                                        }
                                    })
                                }, e.id)), o && a.jsx("div", {
                                    className: "rounded-lg p-4 flex items-center justify-center",
                                    style: {
                                        background: "var(--bg-secondary)",
                                        border: "1px solid var(--border-color)"
                                    },
                                    children: a.jsxs("span", {
                                        className: "text-sm",
                                        style: {
                                            color: "var(--text-secondary)"
                                        },
                                        children: [ "+", s.count - 6, " more" ]
                                    })
                                }) ]
                            }) ]
                        }, s.id);
                    }) ]
                }) ]
            }) : a.jsxs("div", {
                className: "text-center py-16 px-4 rounded-xl border border-dashed",
                style: {
                    borderColor: "var(--border-color)"
                },
                children: [ a.jsx("div", {
                    className: "w-16 h-16 mx-auto mb-4 rounded-full flex items-center justify-center",
                    style: {
                        background: "var(--bg-tertiary)"
                    },
                    children: a.jsx(i, {
                        className: "w-8 h-8 opacity-50",
                        style: {
                            color: "var(--text-secondary)"
                        }
                    })
                }), a.jsx("h3", {
                    className: "text-lg font-semibold mb-2",
                    style: {
                        color: "var(--text-primary)"
                    },
                    children: "No flashcards found"
                }), a.jsx("p", {
                    className: "max-w-md mx-auto mb-6",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: showMarkedOnly ? "No marked flashcards found in the selected decks." : "Get started by creating flashcards from your study materials in Study Mode (Articles) or the Question Bank."
                }) ]
            })
        }) ]
    });
}

function DeckStudyScreen({deckId: deckId, onBack: onBack, onCardClick: onCardClick, manifestDisplayName: manifestDisplayName}) {
    const [deck, setDeck] = s.useState(null), [cards, setCards] = s.useState([]), [cardCount, setCardCount] = s.useState(0), [loading, setLoading] = s.useState(!0), [searchText, setSearchText] = s.useState(""), [showMarkedOnly, setShowMarkedOnly] = s.useState(!1), [visibleCount, setVisibleCount] = s.useState(50), loadMoreRef = s.useRef(null);
    s.useEffect(() => {
        loadDeck();
    }, [ deckId ]);
    const loadDeck = async () => {
        setLoading(!0);
        try {
            const t = await P.getAllDecks();
            let s = deckId;
            s && s.startsWith("deck_") && !s.startsWith("user_") && (s = `user_${s}`);
            const r = t.find(e => e.id === s);
            setDeck(r || null);
            const a = await P.getFlashcardsByDeck(s);
            setCardCount(a.length);
            const n = a.map(e => {
                return {
                    id: e.id,
                    text: (t = e.frontHtml, t.replace(/<[^>]*>/g, "")).substring(0, 200),
                    frontHtml: e.frontHtml
                };
                var t;
            });
            setCards(n), setVisibleCount(50);
        } catch (t) {
            _.error("Error loading deck", t, "DeckView");
        } finally {
            setLoading(!1);
        }
    }, getCardTags = s.useCallback(e => {
        try {
            const t = F.getItem("flashcards");
            if (!t) return [];
            const s = JSON.parse(t).find(t => t.id === e);
            return s?.tags || [];
        } catch {
            return [];
        }
    }, []), filteredCards = s.useMemo(() => cards.filter(e => {
        if (showMarkedOnly && (t = e.id, !z(t))) return !1;
        var t;
        if (searchText.trim()) {
            const t = searchText.toLowerCase(), s = e.frontHtml.toLowerCase().includes(t), r = getCardTags(e.id).some(e => e.toLowerCase().includes(t));
            if (!s && !r) return !1;
        }
        return !0;
    }), [ cards, searchText, showMarkedOnly, getCardTags ]), visibleCards = s.useMemo(() => filteredCards.slice(0, visibleCount), [ filteredCards, visibleCount ]), hasMoreCards = visibleCount < filteredCards.length;
    return s.useEffect(() => {
        setVisibleCount(50);
    }, [ searchText, showMarkedOnly ]), s.useEffect(() => {
        if (!loadMoreRef.current || !hasMoreCards) return;
        const e = new IntersectionObserver(e => {
            e[0].isIntersecting && setVisibleCount(e => Math.min(e + 50, filteredCards.length));
        }, {
            rootMargin: "400px"
        });
        return e.observe(loadMoreRef.current), () => e.disconnect();
    }, [ hasMoreCards, filteredCards.length ]), loading ? a.jsx("div", {
        className: "py-6",
        children: a.jsx(Skeleton, {
            lines: 4
        })
    }) : deck ? a.jsxs("div", {
        className: "overflow-y-auto",
        style: {
            WebkitOverflowScrolling: "touch",
            overscrollBehavior: "contain"
        },
        children: [ a.jsxs("div", {
            className: "flex flex-col gap-3 sm:gap-4 mb-4 sm:mb-6",
            children: [ a.jsxs("div", {
                className: "flex items-center gap-3",
                children: [ a.jsxs("button", {
                    onClick: onBack,
                    className: "flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-lg text-sm font-medium transition-all flex-shrink-0",
                    style: {
                        backgroundColor: "var(--bg-secondary)",
                        border: "1px solid var(--border-color)",
                        color: "var(--text-primary)"
                    },
                    children: [ a.jsx(l, {
                        className: "w-4 h-4"
                    }), a.jsx("span", {
                        className: "hidden xs:inline",
                        children: "Back"
                    }) ]
                }), a.jsx("div", {
                    className: "w-10 h-10 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center flex-shrink-0",
                    style: {
                        backgroundColor: deck?.color || "var(--accent-primary)"
                    },
                    children: a.jsx("span", {
                        className: "text-white font-bold text-lg",
                        children: deck?.name.charAt(0).toUpperCase() || "D"
                    })
                }), a.jsxs("div", {
                    className: "min-w-0 flex-1",
                    children: [ a.jsx("h1", {
                        className: "text-lg sm:text-2xl font-bold text-[var(--text-primary)] truncate",
                        children: deck?.name || "Deck"
                    }), a.jsxs("p", {
                        className: "text-xs sm:text-sm text-[var(--text-secondary)] hidden sm:block",
                        children: [ cardCount, " cards" ]
                    }) ]
                }) ]
            }), a.jsxs("div", {
                className: "flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:gap-3",
                children: [ a.jsxs("div", {
                    className: "relative flex-1",
                    children: [ a.jsx(h, {
                        className: "absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 sm:w-5 sm:h-5",
                        style: {
                            color: "var(--text-secondary)"
                        }
                    }), a.jsx("input", {
                        type: "text",
                        placeholder: "Search by content or tags...",
                        value: searchText,
                        onChange: e => setSearchText(e.target.value),
                        className: "w-full pl-9 sm:pl-10 pr-4 py-2.5 sm:py-2 rounded-xl focus:outline-none focus:ring-2 transition-all text-sm sm:text-base",
                        style: {
                            background: "var(--bg-secondary)",
                            border: "1px solid var(--border-color)",
                            color: "var(--text-primary)",
                            "--tw-ring-color": "var(--accent-primary)"
                        }
                    }) ]
                }), a.jsxs("button", {
                    onClick: () => setShowMarkedOnly(!showMarkedOnly),
                    className: "flex items-center justify-center gap-2 px-3 sm:px-4 py-2.5 sm:py-2 rounded-lg transition-colors min-h-[44px]",
                    style: {
                        background: showMarkedOnly ? "var(--accent-primary)" : "var(--bg-secondary)",
                        border: "1px solid var(--border-color)",
                        color: showMarkedOnly ? "#ffffff" : "var(--text-primary)"
                    },
                    children: [ a.jsx(p, {
                        className: "w-4 h-4 " + (showMarkedOnly ? "fill-current" : "")
                    }), a.jsx("span", {
                        className: "text-sm",
                        children: "Marked"
                    }) ]
                }) ]
            }), a.jsxs("div", {
                className: "text-sm",
                style: {
                    color: "var(--text-secondary)"
                },
                children: [ "Showing ", Math.min(visibleCount, filteredCards.length), " of ", filteredCards.length, " cards", searchText && ` matching "${searchText}"`, showMarkedOnly && " (marked only)" ]
            }) ]
        }), 0 === filteredCards.length ? a.jsxs("div", {
            className: "text-center py-16 px-4 rounded-xl border border-dashed",
            style: {
                borderColor: "var(--border-color)"
            },
            children: [ a.jsx("div", {
                className: "w-16 h-16 mx-auto mb-4 rounded-full flex items-center justify-center",
                style: {
                    background: "var(--bg-tertiary)"
                },
                children: a.jsx(i, {
                    className: "w-8 h-8 opacity-50",
                    style: {
                        color: "var(--text-secondary)"
                    }
                })
            }), a.jsx("h3", {
                className: "text-lg font-semibold mb-2",
                style: {
                    color: "var(--text-primary)"
                },
                children: showMarkedOnly ? "No marked cards" : searchText ? "No matches found" : "No cards in deck"
            }), a.jsx("p", {
                className: "max-w-md mx-auto mb-6",
                style: {
                    color: "var(--text-secondary)"
                },
                children: showMarkedOnly ? "Mark cards with the star icon to see them here." : searchText ? "Try adjusting your search terms to find what you are looking for." : a.jsxs("span", {
                    children: [ "Create flashcards in", " ", a.jsx("span", {
                        className: "font-semibold text-[var(--accent-primary)]",
                        children: "Study Mode (Articles)"
                    }), " ", "or ", a.jsx("span", {
                        className: "font-semibold text-[var(--accent-primary)]",
                        children: "Question Bank"
                    }), " to fill this deck." ]
                })
            }) ]
        }) : a.jsxs(a.Fragment, {
            children: [ a.jsx("div", {
                className: "grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-7 gap-3 sm:gap-4",
                children: visibleCards.map(t => a.jsx("div", {
                    onClick: () => onCardClick(t.id),
                    className: "cursor-pointer",
                    children: a.jsx(LockedDeckScreen, {
                        card: {
                            id: t.id,
                            question: t.text.substring(0, 100),
                            is_locked: !1,
                            deck_id: deckId,
                            answer: "",
                            order_index: 0,
                            created_at: ""
                        }
                    })
                }, t.id))
            }), hasMoreCards && a.jsx("div", {
                ref: loadMoreRef,
                className: "flex justify-center py-6",
                children: a.jsx("div", {
                    className: "text-sm",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: "Loading more cards..."
                })
            }) ]
        }) ]
    }) : a.jsxs("div", {
        className: "flex flex-col items-center justify-center py-16 px-4",
        children: [ a.jsx("div", {
            className: "w-16 h-16 mx-auto mb-4 rounded-full flex items-center justify-center",
            style: {
                background: "var(--bg-tertiary)"
            },
            children: a.jsx(i, {
                className: "w-8 h-8 opacity-50",
                style: {
                    color: "var(--text-secondary)"
                }
            })
        }), a.jsx("h3", {
            className: "text-lg font-semibold mb-2",
            style: {
                color: "var(--text-primary)"
            },
            children: "Deck not found"
        }), a.jsx("p", {
            className: "text-sm mb-4",
            style: {
                color: "var(--text-secondary)"
            },
            children: "This deck may have been removed."
        }), a.jsxs("button", {
            onClick: onBack,
            className: "flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition-all",
            style: {
                backgroundColor: "var(--accent-primary)",
                color: "#fff"
            },
            children: [ a.jsx(l, {
                className: "w-4 h-4"
            }), "Go Back" ]
        }) ]
    });
}

class DeckQueueManager {
    constructor(e, s, r) {
        t(this, "learningQueue", []), t(this, "reviewQueue", []), t(this, "newQueue", []), 
        t(this, "completed", new Set), t(this, "_currentCard", null), this.learningQueue = e.map(e => ({
            cardId: e.cardId,
            dueAt: e.dueAt,
            category: "learning"
        })), this.learningQueue.sort((e, t) => e.dueAt - t.dueAt), this.reviewQueue = [ ...s ], 
        this.newQueue = [ ...r ];
    }
    get currentCard() {
        return this._currentCard;
    }
    getNextCard() {
        const e = Date.now();
        if (this.learningQueue.length > 0 && this.learningQueue[0].dueAt <= e) {
            const e = this.learningQueue.shift();
            if (e) return this._currentCard = e.cardId, e.cardId;
        }
        if (this.reviewQueue.length > 0) {
            const e = this.reviewQueue.shift();
            if (e) return this._currentCard = e, e;
        }
        if (this.newQueue.length > 0) {
            const e = this.newQueue.shift();
            if (e) return this._currentCard = e, e;
        }
        return this._currentCard = null, null;
    }
    onCardReviewed(e, t) {
        if ("learning" === t.state || "relearning" === t.state) {
            const s = t.next_review ? t.next_review instanceof Date ? t.next_review.getTime() : new Date(t.next_review).getTime() : Date.now();
            this.insertLearning(e, s);
        } else this.completed.add(e);
        this._currentCard === e && (this._currentCard = null);
    }
    hasCards() {
        return this.learningQueue.length > 0 || this.reviewQueue.length > 0 || this.newQueue.length > 0;
    }
    hasCardNow() {
        const e = Date.now();
        return this.learningQueue.length > 0 && this.learningQueue[0].dueAt <= e || this.reviewQueue.length > 0 || this.newQueue.length > 0;
    }
    nextLearningDueIn() {
        return 0 === this.learningQueue.length ? null : Math.max(0, this.learningQueue[0].dueAt - Date.now());
    }
    getCounts() {
        return {
            learning: this.learningQueue.length,
            review: this.reviewQueue.length,
            newCards: this.newQueue.length,
            remaining: this.learningQueue.length + this.reviewQueue.length + this.newQueue.length,
            completed: this.completed.size
        };
    }
    getAllCardIds() {
        const e = new Set;
        this._currentCard && e.add(this._currentCard);
        for (const t of this.learningQueue) e.add(t.cardId);
        for (const t of this.reviewQueue) e.add(t);
        for (const t of this.newQueue) e.add(t);
        for (const t of this.completed) e.add(t);
        return Array.from(e);
    }
    get completedCount() {
        return this.completed.size;
    }
    insertLearning(e, t) {
        this.learningQueue = this.learningQueue.filter(t => t.cardId !== e);
        const s = {
            cardId: e,
            dueAt: t,
            category: "learning"
        }, r = this.learningQueue.findIndex(e => e.dueAt > t);
        -1 === r ? this.learningQueue.push(s) : this.learningQueue.splice(r, 0, s);
    }
}

function StudySessionSummaryModal({stats: e, onClose: t, deckName: s, scoringResult: r}) {
    const n = e.againCount + e.hardCount + e.goodCount + e.easyCount, l = n > 0 ? Math.round((e.goodCount + e.easyCount) / n * 100) : 0, o = e.endTime.getTime() - e.startTime.getTime(), c = Math.floor(o / 6e4), i = Math.floor(o % 6e4 / 1e3), d = c > 0 ? `${c}m ${i}s` : `${i}s`, u = n > 0 ? Math.round(o / n / 1e3) : 0, m = l >= 90 ? {
        label: "Excellent!",
        color: "#10b981",
        icon: f
    } : l >= 70 ? {
        label: "Great Job!",
        color: "#22c55e",
        icon: v
    } : l >= 50 ? {
        label: "Good Progress",
        color: "#f59e0b",
        icon: b
    } : {
        label: "Keep Practicing",
        color: "#f97316",
        icon: j
    }, x = m.icon;
    return a.jsx("div", {
        className: "fixed inset-0 flex items-center justify-center z-50 p-4",
        style: {
            background: "rgba(0,0,0,0.8)"
        },
        children: a.jsxs("div", {
            className: "w-full max-w-md rounded-2xl p-6 animate-in fade-in zoom-in duration-300",
            style: {
                background: "var(--bg-secondary)",
                border: "1px solid var(--border-color)"
            },
            children: [ a.jsxs("div", {
                className: "text-center mb-6",
                children: [ a.jsx("div", {
                    className: "w-20 h-20 mx-auto mb-4 rounded-full flex items-center justify-center",
                    style: {
                        background: `${m.color}20`,
                        color: m.color
                    },
                    children: a.jsx(x, {
                        className: "w-10 h-10"
                    })
                }), a.jsx("h2", {
                    className: "text-2xl font-bold mb-1",
                    style: {
                        color: "var(--text-primary)"
                    },
                    children: m.label
                }), a.jsxs("p", {
                    className: "text-sm",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: [ "Session Complete - ", s ]
                }) ]
            }), a.jsxs("div", {
                className: "grid grid-cols-2 gap-3 mb-6",
                children: [ a.jsxs("div", {
                    className: "p-4 rounded-xl text-center",
                    style: {
                        background: "var(--bg-tertiary)"
                    },
                    children: [ a.jsx("div", {
                        className: "text-2xl font-bold",
                        style: {
                            color: "var(--accent-primary)"
                        },
                        children: n
                    }), a.jsx("div", {
                        className: "text-xs",
                        style: {
                            color: "var(--text-secondary)"
                        },
                        children: "Cards Reviewed"
                    }) ]
                }), a.jsxs("div", {
                    className: "p-4 rounded-xl text-center",
                    style: {
                        background: "var(--bg-tertiary)"
                    },
                    children: [ a.jsxs("div", {
                        className: "text-2xl font-bold",
                        style: {
                            color: m.color
                        },
                        children: [ l, "%" ]
                    }), a.jsx("div", {
                        className: "text-xs",
                        style: {
                            color: "var(--text-secondary)"
                        },
                        children: "Accuracy"
                    }) ]
                }), a.jsxs("div", {
                    className: "p-4 rounded-xl text-center",
                    style: {
                        background: "var(--bg-tertiary)"
                    },
                    children: [ a.jsxs("div", {
                        className: "text-2xl font-bold flex items-center justify-center gap-1",
                        style: {
                            color: "var(--text-primary)"
                        },
                        children: [ a.jsx(y, {
                            className: "w-5 h-5"
                        }), d ]
                    }), a.jsx("div", {
                        className: "text-xs",
                        style: {
                            color: "var(--text-secondary)"
                        },
                        children: "Time Spent"
                    }) ]
                }), a.jsxs("div", {
                    className: "p-4 rounded-xl text-center",
                    style: {
                        background: "var(--bg-tertiary)"
                    },
                    children: [ a.jsxs("div", {
                        className: "text-2xl font-bold",
                        style: {
                            color: "var(--text-primary)"
                        },
                        children: [ u, "s" ]
                    }), a.jsx("div", {
                        className: "text-xs",
                        style: {
                            color: "var(--text-secondary)"
                        },
                        children: "Avg per Card"
                    }) ]
                }) ]
            }), r && r.scoreGained > 0 && a.jsxs("div", {
                className: "p-4 rounded-xl mb-4",
                style: {
                    background: "linear-gradient(135deg, rgba(var(--accent-primary-rgb, 99, 102, 241), 0.1), rgba(var(--accent-primary-rgb, 99, 102, 241), 0.05))",
                    border: "1px solid var(--border-color)"
                },
                children: [ a.jsxs("div", {
                    className: "flex items-center justify-center gap-6 mb-2",
                    children: [ a.jsxs("div", {
                        className: "flex items-center gap-1.5",
                        children: [ a.jsx(p, {
                            className: "w-5 h-5",
                            style: {
                                color: "#f59e0b"
                            }
                        }), a.jsxs("span", {
                            className: "text-xl font-bold",
                            style: {
                                color: "var(--accent-primary)"
                            },
                            children: [ "+", r.scoreGained.toLocaleString() ]
                        }) ]
                    }) ]
                }), a.jsx("div", {
                    className: "text-center mt-1",
                    children: a.jsx("span", {
                        className: "text-[10px]",
                        style: {
                            color: "var(--text-secondary)"
                        },
                        children: "Good & Easy cards earn rewards"
                    })
                }) ]
            }), a.jsxs("div", {
                className: "p-4 rounded-xl mb-6",
                style: {
                    background: "var(--bg-tertiary)"
                },
                children: [ a.jsx("div", {
                    className: "text-xs font-medium mb-3",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: "Rating Breakdown"
                }), a.jsxs("div", {
                    className: "grid grid-cols-4 gap-3",
                    children: [ a.jsxs("div", {
                        className: "text-center",
                        children: [ a.jsx("div", {
                            className: "text-lg font-bold",
                            style: {
                                color: "#ef4444"
                            },
                            children: e.againCount
                        }), a.jsx("div", {
                            className: "text-[10px]",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: "Again"
                        }) ]
                    }), a.jsxs("div", {
                        className: "text-center",
                        children: [ a.jsx("div", {
                            className: "text-lg font-bold",
                            style: {
                                color: "#f97316"
                            },
                            children: e.hardCount
                        }), a.jsx("div", {
                            className: "text-[10px]",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: "Hard"
                        }) ]
                    }), a.jsxs("div", {
                        className: "text-center",
                        children: [ a.jsx("div", {
                            className: "text-lg font-bold",
                            style: {
                                color: "#10b981"
                            },
                            children: e.goodCount
                        }), a.jsx("div", {
                            className: "text-[10px]",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: "Good"
                        }) ]
                    }), a.jsxs("div", {
                        className: "text-center",
                        children: [ a.jsx("div", {
                            className: "text-lg font-bold",
                            style: {
                                color: "var(--accent-primary)"
                            },
                            children: e.easyCount
                        }), a.jsx("div", {
                            className: "text-[10px]",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: "Easy"
                        }) ]
                    }) ]
                }) ]
            }), a.jsx("button", {
                onClick: t,
                className: "w-full py-3 rounded-xl font-medium transition-all",
                style: {
                    background: "var(--accent-primary)",
                    color: "#ffffff"
                },
                onMouseEnter: e => e.currentTarget.style.opacity = "0.9",
                onMouseLeave: e => e.currentTarget.style.opacity = "1",
                children: "Done"
            }) ]
        })
    });
}

const STUDY_CONFIG_KEY = "flashcard_study_config";

function StudySetupScreen({selectedDatabase: selectedDatabase, selectedDeckType: selectedDeckType, recordFlashcardSession: recordFlashcardSession}) {
    const savedConfigRef = s.useRef((() => {
        const e = {
            maxCards: 20,
            markedOnly: !1,
            dueOnly: !1,
            shuffleCards: !1
        }, t = F.getItem(STUDY_CONFIG_KEY);
        if (!t) return e;
        try {
            const s = JSON.parse(t);
            return {
                maxCards: "number" == typeof s.maxCards && s.maxCards > 0 ? s.maxCards : e.maxCards,
                markedOnly: "boolean" == typeof s.markedOnly ? s.markedOnly : e.markedOnly,
                dueOnly: "boolean" == typeof s.dueOnly ? s.dueOnly : e.dueOnly,
                shuffleCards: "boolean" == typeof s.shuffleCards ? s.shuffleCards : e.shuffleCards
            };
        } catch {
            return F.removeItem(STUDY_CONFIG_KEY), e;
        }
    })()), [deckSearch, setDeckSearch] = s.useState(""), [decks, setDecks] = s.useState([]), [loading, setLoading] = s.useState(!0), [activeDeck, setActiveDeck] = s.useState(null), queueRef = s.useRef(null), [currentCard, setCurrentCard] = s.useState(null), [queuedCardIds, setQueuedCardIds] = s.useState([]), [waitingForDue, setWaitingForDue] = s.useState(!1), [learningDueInSec, setLearningDueInSec] = s.useState(null), [maxCards, setMaxCards] = s.useState(savedConfigRef.current.maxCards), [markedOnly, setMarkedOnly] = s.useState(savedConfigRef.current.markedOnly), [dueOnly, setDueOnly] = s.useState(savedConfigRef.current.dueOnly), [shuffleCards, setShuffleCards] = s.useState(savedConfigRef.current.shuffleCards), [configDialogOpen, setConfigDialogOpen] = s.useState(!1), [sessionStats, setSessionStats] = s.useState(null), [summaryVisible, setSummaryVisible] = s.useState(!1), [reviewedCardIds, setReviewedCardIds] = s.useState(new Set), [scoringResult, setScoringResult] = s.useState(null), scoringRecordedRef = s.useRef(!1);
    s.useEffect(() => {
        loadDecks();
    }, []), s.useEffect(() => {
        F.setItem(STUDY_CONFIG_KEY, JSON.stringify({
            maxCards: maxCards,
            markedOnly: markedOnly,
            dueOnly: dueOnly,
            shuffleCards: shuffleCards
        }));
    }, [ maxCards, markedOnly, dueOnly, shuffleCards ]);
    const loadDecks = async () => {
        setLoading(!0);
        try {
            const e = await P.getAllDecks(), t = await Promise.all(e.map(async e => {
                const t = await P.getCardIdsByDeck(e.id), s = V.getDeckStats(e.id, t);
                return {
                    id: e.id,
                    name: e.name,
                    color: e.color,
                    count: e.count,
                    new_cards: s.new,
                    learning: s.learning,
                    to_review: s.review,
                    last_studied: s.lastStudied
                };
            }));
            setDecks(t);
        } catch (e) {
            _.error("Error loading deck stats", e, "StudyTab");
        } finally {
            setLoading(!1);
        }
    }, startStudySession = async (e, t, s) => {
        _.debug("Starting study for deck", {
            deckId: e,
            deckName: t
        }, "StudyTab");
        try {
            const r = await P.getCardIdsByDeck(e);
            _.debug("Loaded card IDs", {
                count: r.length
            }, "StudyTab");
            const a = markedOnly ? r.filter(e => z(e)) : r, n = V.getCategorisedCards(a, dueOnly ? 0 : 20);
            let l = [ ...n.review ], o = [ ...n.newCards ];
            if (!dueOnly) {
                const e = new Set([ ...n.learning.map(e => e.cardId), ...n.review, ...n.newCards ]), t = a.filter(t => !e.has(t));
                l.push(...t);
            }
            shuffleCards && (l = l.sort(() => Math.random() - .5), o = o.sort(() => Math.random() - .5));
            const c = Math.max(0, maxCards - n.learning.length);
            l = l.slice(0, c), o = o.slice(0, Math.max(0, c - l.length));
            const i = n.learning.length + l.length + o.length;
            if (0 === i) return void alert(dueOnly ? "No due cards found for this deck." : "No cards in this deck!");
            const d = new DeckQueueManager(n.learning, l, o);
            queueRef.current = d;
            const u = d.getNextCard();
            if (!u) return void alert("No cards available right now.");
            setCurrentCard(u), setQueuedCardIds(d.getAllCardIds()), setWaitingForDue(!1), setLearningDueInSec(null), setSessionStats({
                totalCards: i,
                cardsReviewed: 0,
                againCount: 0,
                hardCount: 0,
                goodCount: 0,
                easyCount: 0,
                startTime: new Date,
                endTime: new Date
            }), setReviewedCardIds(new Set), setSummaryVisible(!1), setActiveDeck({
                id: e,
                name: t,
                color: s
            }), _.debug("Study session started", {}, "StudyTab");
        } catch (r) {
            _.error("Error starting study session", r, "StudyTab");
        }
    }, endSession = async () => {
        sessionStats && sessionStats.cardsReviewed > 0 ? (setSessionStats(e => e ? {
            ...e,
            endTime: new Date
        } : null), setSummaryVisible(!0)) : resetSession();
    };
    s.useEffect(() => {
        if (summaryVisible && sessionStats && recordFlashcardSession && !scoringRecordedRef.current) {
            scoringRecordedRef.current = !0;
            const e = sessionStats.goodCount + sessionStats.easyCount, t = sessionStats.againCount + sessionStats.hardCount + sessionStats.goodCount + sessionStats.easyCount, s = sessionStats.endTime.getTime() - sessionStats.startTime.getTime(), a = Math.round(s / 1e3), n = activeDeck?.name;
            e > 0 && recordFlashcardSession(e, t, a, n).then(e => {
                setScoringResult(e);
            }).catch(e => {
                console.error("Failed to record flashcard session scoring", e);
            });
        }
    }, [ summaryVisible, sessionStats, recordFlashcardSession, activeDeck ]);
    const resetSession = async () => {
        setActiveDeck(null), queueRef.current = null, setCurrentCard(null), setQueuedCardIds([]), setWaitingForDue(!1), setLearningDueInSec(null), setSessionStats(null), setSummaryVisible(!1), setReviewedCardIds(new Set), 
        setScoringResult(null), scoringRecordedRef.current = !1, await loadDecks();
    }, handleCardChange = e => {
        setCurrentCard(e);
    }, advanceCard = s.useCallback(() => {
        const e = queueRef.current;
        if (!e) return;
        const t = e.getNextCard();
        if (t) return setCurrentCard(t), setQueuedCardIds(e.getAllCardIds()), setWaitingForDue(!1), void setLearningDueInSec(null);
        if (e.hasCards()) {
            setWaitingForDue(!0), setCurrentCard(null);
            const t = e.nextLearningDueIn();
            null !== t && setLearningDueInSec(Math.ceil(t / 1e3));
        } else setSessionStats(e => e ? {
            ...e,
            endTime: new Date
        } : null), setSummaryVisible(!0);
    }, []);
    s.useEffect(() => {
        if (!waitingForDue) return;
        const e = setInterval(() => {
            const t = queueRef.current;
            if (!t) return;
            if (t.hasCardNow()) return clearInterval(e), void advanceCard();
            const s = t.nextLearningDueIn();
            null !== s && setLearningDueInSec(Math.ceil(s / 1e3));
        }, 1e3);
        return () => clearInterval(e);
    }, [ waitingForDue, advanceCard ]);
    const ye = (e, t) => {
        setReviewedCardIds(e => {
            if (e.has(t)) return e;
            const s = new Set(e);
            return s.add(t), s;
        }), setSessionStats(t => {
            if (!t) return null;
            const s = {};
            switch (s.cardsReviewed = t.cardsReviewed + 1, e) {
              case 1:
                s.againCount = t.againCount + 1;
                break;

              case 2:
                s.hardCount = t.hardCount + 1;
                break;

              case 3:
                s.goodCount = t.goodCount + 1;
                break;

              case 4:
                s.easyCount = t.easyCount + 1;
            }
            return {
                ...t,
                ...s
            };
        });
        const s = V.getCardProgress(t);
        queueRef.current && s && queueRef.current.onCardReviewed(t, s), setTimeout(() => advanceCard(), 400);
    }, visibleDecks = decks.filter(e => {
        if ("mydecks" === selectedDeckType) {
            if (!e.id.startsWith("user_") && !e.id.startsWith("deck_")) return !1;
        } else if (!e.id.startsWith(selectedDeckType + "_")) return !1;
        return e.name.toLowerCase().includes(deckSearch.toLowerCase());
    });
    if (activeDeck) {
        const e = sessionStats?.totalCards ?? 0, t = e > 0 ? Math.round(reviewedCardIds.size / e * 100) : 0, s = queueRef.current?.getCounts();
        return a.jsxs("div", {
            className: "relative h-[calc(100vh-100px)] sm:h-[calc(100vh-120px)]",
            children: [ a.jsx("div", {
                className: "absolute top-0 left-0 right-0 z-10 px-4 py-2",
                style: {
                    background: "var(--bg-secondary)",
                    borderBottom: "1px solid var(--border-color)"
                },
                children: a.jsxs("div", {
                    className: "max-w-4xl mx-auto flex items-center gap-3",
                    children: [ a.jsx("button", {
                        onClick: endSession,
                        className: "p-1.5 rounded-lg transition-colors",
                        style: {
                            color: "var(--text-secondary)"
                        },
                        onMouseEnter: e => e.currentTarget.style.color = "var(--text-primary)",
                        onMouseLeave: e => e.currentTarget.style.color = "var(--text-secondary)",
                        children: a.jsx(w, {
                            className: "w-5 h-5"
                        })
                    }), a.jsxs("div", {
                        className: "flex-1",
                        children: [ a.jsxs("div", {
                            className: "flex items-center justify-between mb-1",
                            children: [ a.jsx("span", {
                                className: "text-xs font-medium",
                                style: {
                                    color: "var(--text-primary)"
                                },
                                children: activeDeck.name
                            }), a.jsxs("div", {
                                className: "flex items-center gap-2",
                                children: [ s && a.jsxs("div", {
                                    className: "flex gap-1.5 text-xs font-medium",
                                    children: [ a.jsx("span", {
                                        style: {
                                            color: "#3b82f6"
                                        },
                                        children: s.newCards
                                    }), a.jsx("span", {
                                        style: {
                                            color: "var(--text-tertiary)"
                                        },
                                        children: "·"
                                    }), a.jsx("span", {
                                        style: {
                                            color: "#ef4444"
                                        },
                                        children: s.learning
                                    }), a.jsx("span", {
                                        style: {
                                            color: "var(--text-tertiary)"
                                        },
                                        children: "·"
                                    }), a.jsx("span", {
                                        style: {
                                            color: "#22c55e"
                                        },
                                        children: s.review
                                    }) ]
                                }), a.jsxs("span", {
                                    className: "text-xs",
                                    style: {
                                        color: "var(--text-secondary)"
                                    },
                                    children: [ reviewedCardIds.size, "/", e ]
                                }) ]
                            }) ]
                        }), a.jsx("div", {
                            className: "h-1.5 rounded-full overflow-hidden",
                            style: {
                                background: "var(--bg-tertiary)"
                            },
                            children: a.jsx("div", {
                                className: "h-full rounded-full transition-all duration-300",
                                style: {
                                    width: `${t}%`,
                                    background: "var(--accent-primary)"
                                }
                            })
                        }) ]
                    }) ]
                })
            }), a.jsxs("div", {
                className: "pt-12 h-full",
                children: [ waitingForDue && a.jsxs("div", {
                    className: "flex flex-col items-center justify-center h-full gap-4",
                    children: [ a.jsx("div", {
                        className: "text-lg font-medium",
                        style: {
                            color: "var(--text-primary)"
                        },
                        children: "Next card in"
                    }), a.jsx("div", {
                        className: "text-5xl font-bold tabular-nums",
                        style: {
                            color: "var(--accent-primary)"
                        },
                        children: (fe = learningDueInSec, null === fe || fe <= 0 ? "0s" : fe < 60 ? `${fe}s` : `${Math.floor(fe / 60)}:${(fe % 60).toString().padStart(2, "0")}`)
                    }), a.jsx("div", {
                        className: "text-sm",
                        style: {
                            color: "var(--text-secondary)"
                        },
                        children: "Learning cards will reappear when their timer expires"
                    }) ]
                }), currentCard && !waitingForDue && a.jsx(q, {
                    cardId: currentCard,
                    onClose: endSession,
                    onCardChange: handleCardChange,
                    onReview: ye,
                    deckId: activeDeck.id,
                    currentDeck: {
                        id: activeDeck.id,
                        name: activeDeck.name,
                        color: activeDeck.color
                    },
                    studyMode: !0,
                    cardIds: queuedCardIds,
                    studyProgress: s ? {
                        newCards: s.newCards,
                        learning: s.learning,
                        review: s.review,
                        reviewed: reviewedCardIds.size,
                        total: e
                    } : void 0
                }) ]
            }), summaryVisible && sessionStats && a.jsx(StudySessionSummaryModal, {
                stats: sessionStats,
                deckName: activeDeck.name,
                onClose: resetSession,
                scoringResult: scoringResult
            }) ]
        });
    }
    var fe;
    return a.jsxs("div", {
        className: "pb-24",
        children: [ a.jsxs("div", {
            className: "flex flex-col sm:flex-row items-stretch sm:items-center gap-3 sm:gap-4 mb-6",
            children: [ a.jsxs("div", {
                className: "relative flex-1 sm:max-w-md",
                children: [ a.jsx(h, {
                    className: "absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5",
                    style: {
                        color: "var(--text-secondary)"
                    }
                }), a.jsx("input", {
                    type: "text",
                    placeholder: "Search deck names",
                    value: deckSearch,
                    onChange: e => setDeckSearch(e.target.value),
                    className: "w-full pl-10 pr-4 py-2 rounded-lg focus:outline-none focus:ring-2 transition-all",
                    style: {
                        background: "var(--bg-secondary)",
                        border: "1px solid var(--border-color)",
                        color: "var(--text-primary)",
                        "--tw-ring-color": "var(--accent-primary)"
                    }
                }) ]
            }), a.jsxs("button", {
                className: "flex items-center justify-center sm:justify-start gap-2 px-3 py-2 text-sm transition-colors rounded-lg flex-shrink-0",
                style: {
                    color: "var(--text-primary)",
                    background: "var(--bg-secondary)",
                    border: "1px solid var(--border-color)"
                },
                onMouseEnter: e => e.currentTarget.style.opacity = "0.8",
                onMouseLeave: e => e.currentTarget.style.opacity = "1",
                onClick: () => setConfigDialogOpen(!0),
                children: [ a.jsx(N, {
                    className: "w-4 h-4"
                }), a.jsx("span", {
                    children: "Config"
                }) ]
            }) ]
        }), a.jsxs(A, {
            open: configDialogOpen,
            onOpenChange: setConfigDialogOpen,
            children: [ a.jsx("style", {
                children: '\n          [data-dialog-type="study-config"] {\n            position: fixed !important;\n            left: 50% !important;\n            top: 50% !important;\n            transform: translate(-50%, -50%) !important;\n            margin: 0 !important;\n            animation: none !important;\n            transition: none !important;\n            z-index: 50 !important;\n          }\n          /* Ensure no other transforms interfere */\n          [data-dialog-type="study-config"][data-state] {\n            transform: translate(-50%, -50%) !important;\n          }\n        '
            }), a.jsxs(M, {
                "data-dialog-type": "study-config",
                className: "w-[90vw] max-w-[425px] p-6 rounded-lg shadow-lg",
                style: {
                    background: "var(--bg-secondary)",
                    border: "1px solid var(--border-color)",
                    color: "var(--text-primary)"
                },
                children: [ a.jsxs(I, {
                    children: [ a.jsx(R, {
                        children: "Study Config"
                    }), a.jsx(L, {
                        children: "Tune your study session settings."
                    }) ]
                }), a.jsxs("div", {
                    className: "space-y-3",
                    children: [ a.jsx("div", {
                        className: "text-sm font-medium",
                        style: {
                            color: "var(--text-primary)"
                        },
                        children: "Max Cards Per Session"
                    }), a.jsx("div", {
                        className: "grid grid-cols-2 sm:grid-cols-3 gap-2",
                        children: [ 10, 20, 30, 50, 100 ].map(e => a.jsxs("button", {
                            onClick: () => setMaxCards(e),
                            className: "px-3 py-2 rounded-lg text-sm transition-colors",
                            style: {
                                background: maxCards === e ? "var(--accent-primary)" : "var(--bg-secondary)",
                                color: maxCards === e ? "#ffffff" : "var(--text-primary)",
                                border: "1px solid " + (maxCards === e ? "var(--accent-primary)" : "var(--border-color)")
                            },
                            children: [ e, " cards" ]
                        }, e))
                    }) ]
                }), a.jsxs("div", {
                    className: "space-y-3",
                    children: [ a.jsxs("div", {
                        className: "flex items-center justify-between gap-3",
                        children: [ a.jsxs("div", {
                            children: [ a.jsx("div", {
                                className: "text-sm font-medium",
                                style: {
                                    color: "var(--text-primary)"
                                },
                                children: "Marked Only"
                            }), a.jsx("div", {
                                className: "text-xs",
                                style: {
                                    color: "var(--text-secondary)"
                                },
                                children: "Study only cards you marked"
                            }) ]
                        }), a.jsx(G, {
                            checked: markedOnly,
                            onCheckedChange: setMarkedOnly
                        }) ]
                    }), a.jsxs("div", {
                        className: "flex items-center justify-between gap-3",
                        children: [ a.jsxs("div", {
                            children: [ a.jsx("div", {
                                className: "text-sm font-medium",
                                style: {
                                    color: "var(--text-primary)"
                                },
                                children: "Due Only"
                            }), a.jsx("div", {
                                className: "text-xs",
                                style: {
                                    color: "var(--text-secondary)"
                                },
                                children: "Skip cards not due yet"
                            }) ]
                        }), a.jsx(G, {
                            checked: dueOnly,
                            onCheckedChange: setDueOnly
                        }) ]
                    }), a.jsxs("div", {
                        className: "flex items-center justify-between gap-3",
                        children: [ a.jsxs("div", {
                            children: [ a.jsx("div", {
                                className: "text-sm font-medium",
                                style: {
                                    color: "var(--text-primary)"
                                },
                                children: "Shuffle"
                            }), a.jsx("div", {
                                className: "text-xs",
                                style: {
                                    color: "var(--text-secondary)"
                                },
                                children: "Randomize study order"
                            }) ]
                        }), a.jsx(G, {
                            checked: shuffleCards,
                            onCheckedChange: setShuffleCards
                        }) ]
                    }) ]
                }), a.jsx(O, {
                    children: a.jsx("button", {
                        onClick: () => setConfigDialogOpen(!1),
                        className: "px-4 py-2 rounded-lg text-sm",
                        style: {
                            background: "var(--bg-secondary)",
                            color: "var(--text-primary)",
                            border: "1px solid var(--border-color)"
                        },
                        children: "Close"
                    })
                }) ]
            }) ]
        }), a.jsxs("div", {
            className: "mb-6",
            children: [ loading && a.jsx(U, {
                text: "Loading Statistics",
                size: "sm"
            }), !loading && 0 === visibleDecks.length && a.jsxs("div", {
                className: "text-center py-16 px-4 rounded-xl border border-dashed",
                style: {
                    borderColor: "var(--border-color)"
                },
                children: [ a.jsx("div", {
                    className: "w-16 h-16 mx-auto mb-4 rounded-full flex items-center justify-center",
                    style: {
                        background: "var(--bg-tertiary)"
                    },
                    children: a.jsx(i, {
                        className: "w-8 h-8 opacity-50",
                        style: {
                            color: "var(--text-secondary)"
                        }
                    })
                }), a.jsx("h3", {
                    className: "text-lg font-semibold mb-2",
                    style: {
                        color: "var(--text-primary)"
                    },
                    children: "No decks found"
                }), a.jsxs("p", {
                    className: "max-w-md mx-auto mb-6",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: [ "Create flashcards from your study materials in", " ", a.jsx("span", {
                        className: "font-semibold text-[var(--accent-primary)]",
                        children: "Study Mode (Articles)"
                    }), " ", "to see them here." ]
                }) ]
            }), !loading && visibleDecks.length > 0 && a.jsxs("div", {
                className: "mb-6",
                children: [ a.jsxs("div", {
                    className: "flex items-center justify-between gap-3 mb-3",
                    children: [ a.jsx("h2", {
                        className: "text-lg font-semibold",
                        style: {
                            color: "var(--text-primary)"
                        },
                        children: "Available Decks"
                    }), a.jsxs("button", {
                        onClick: async () => {
                            _.debug("Starting study for all visible decks", {
                                selectedDeckType: selectedDeckType,
                                searchQuery: deckSearch
                            }, "StudyTab");
                            try {
                                const e = visibleDecks.filter(e => e.count > 0);
                                if (0 === e.length) return void alert("No decks available to study.");
                                const s = (await Promise.all(e.map(async e => ({
                                    deck: e,
                                    cardIds: await P.getCardIdsByDeck(e.id)
                                })))).flatMap(e => e.cardIds), r = markedOnly ? s.filter(e => z(e)) : s, a = V.getCategorisedCards(r, dueOnly ? 0 : 20);
                                let n = [ ...a.review ], l = [ ...a.newCards ];
                                if (!dueOnly) {
                                    const e = new Set([ ...a.learning.map(e => e.cardId), ...a.review, ...a.newCards ]), t = r.filter(t => !e.has(t));
                                    n.push(...t);
                                }
                                shuffleCards && (n = n.sort(() => Math.random() - .5), l = l.sort(() => Math.random() - .5));
                                const o = Math.max(0, maxCards - a.learning.length);
                                n = n.slice(0, o), l = l.slice(0, Math.max(0, o - n.length));
                                const c = a.learning.length + n.length + l.length;
                                if (0 === c) return void alert(dueOnly ? "No due cards found across your visible decks." : "No cards available across your visible decks.");
                                const i = new DeckQueueManager(a.learning, n, l);
                                queueRef.current = i;
                                const d = i.getNextCard();
                                if (!d) return void alert("No cards available right now.");
                                const u = "mydecks" === selectedDeckType ? "All My Decks" : "All Decks";
                                setCurrentCard(d), setQueuedCardIds(i.getAllCardIds()), setWaitingForDue(!1), setLearningDueInSec(null), setSessionStats({
                                    totalCards: c,
                                    cardsReviewed: 0,
                                    againCount: 0,
                                    hardCount: 0,
                                    goodCount: 0,
                                    easyCount: 0,
                                    startTime: new Date,
                                    endTime: new Date
                                }), setReviewedCardIds(new Set), setSummaryVisible(!1), setActiveDeck({
                                    id: `all_${selectedDeckType}`,
                                    name: u,
                                    color: "var(--accent-primary)"
                                }), _.debug("Study-all session started", {
                                    decks: e.length,
                                    cards: c
                                }, "StudyTab");
                            } catch (e) {
                                _.error("Error starting study-all session", e, "StudyTab");
                            }
                        },
                        disabled: loading || visibleDecks.every(e => 0 === e.count),
                        className: "inline-flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
                        style: {
                            background: "#10B981",
                            color: "#ffffff"
                        },
                        onMouseEnter: e => !e.currentTarget.disabled && (e.currentTarget.style.opacity = "0.85"),
                        onMouseLeave: e => e.currentTarget.style.opacity = "1",
                        children: [ a.jsx(k, {
                            className: "w-4 h-4"
                        }), a.jsx("span", {
                            children: "Study All"
                        }) ]
                    }) ]
                }), a.jsx("div", {
                    className: "hidden md:block rounded-lg overflow-hidden",
                    style: {
                        background: "var(--bg-secondary)",
                        border: "1px solid var(--border-color)"
                    },
                    children: a.jsxs("table", {
                        className: "w-full",
                        children: [ a.jsx("thead", {
                            style: {
                                background: "var(--bg-tertiary)",
                                borderBottom: "1px solid var(--border-color)"
                            },
                            children: a.jsxs("tr", {
                                children: [ a.jsx("th", {
                                    className: "text-left px-6 py-3 text-sm font-medium",
                                    style: {
                                        color: "var(--text-primary)"
                                    },
                                    children: "Choose Deck"
                                }), a.jsx("th", {
                                    className: "text-center px-6 py-3 text-sm font-medium",
                                    style: {
                                        color: "var(--text-primary)"
                                    },
                                    children: "New Cards"
                                }), a.jsx("th", {
                                    className: "text-center px-6 py-3 text-sm font-medium",
                                    style: {
                                        color: "var(--text-primary)"
                                    },
                                    children: "Learning"
                                }), a.jsx("th", {
                                    className: "text-center px-6 py-3 text-sm font-medium",
                                    style: {
                                        color: "var(--text-primary)"
                                    },
                                    children: "To Review"
                                }), a.jsx("th", {
                                    className: "text-center px-6 py-3 text-sm font-medium",
                                    style: {
                                        color: "var(--text-primary)"
                                    },
                                    children: "Last Used"
                                }), a.jsx("th", {
                                    className: "text-center px-6 py-3 text-sm font-medium",
                                    style: {
                                        color: "var(--text-primary)"
                                    },
                                    children: "Action"
                                }) ]
                            })
                        }), a.jsx("tbody", {
                            style: {
                                borderTop: "1px solid var(--border-color)"
                            },
                            children: visibleDecks.map(e => {
                                return a.jsxs("tr", {
                                    className: "transition-colors",
                                    style: {
                                        borderBottom: "1px solid var(--border-color)"
                                    },
                                    onMouseEnter: e => e.currentTarget.style.background = "var(--bg-tertiary)",
                                    onMouseLeave: e => e.currentTarget.style.background = "transparent",
                                    children: [ a.jsx("td", {
                                        className: "px-6 py-4",
                                        children: a.jsxs("div", {
                                            className: "flex items-center gap-3",
                                            children: [ a.jsx("div", {
                                                className: "w-8 h-8 rounded-full flex items-center justify-center text-white font-semibold text-sm flex-shrink-0",
                                                style: {
                                                    backgroundColor: e.color
                                                },
                                                children: e.name.charAt(0).toUpperCase()
                                            }), a.jsx("span", {
                                                className: "text-sm",
                                                style: {
                                                    color: "var(--text-primary)"
                                                },
                                                children: e.name
                                            }) ]
                                        })
                                    }), a.jsx("td", {
                                        className: "px-6 py-4 text-center",
                                        children: a.jsx("span", {
                                            className: "text-sm font-medium",
                                            style: {
                                                color: "var(--accent-primary)"
                                            },
                                            children: e.new_cards
                                        })
                                    }), a.jsx("td", {
                                        className: "px-6 py-4 text-center",
                                        children: a.jsx("span", {
                                            className: "text-sm font-medium",
                                            style: {
                                                color: "#EF4444"
                                            },
                                            children: e.learning
                                        })
                                    }), a.jsx("td", {
                                        className: "px-6 py-4 text-center",
                                        children: a.jsx("span", {
                                            className: "text-sm font-medium",
                                            style: {
                                                color: "#10B981"
                                            },
                                            children: e.to_review
                                        })
                                    }), a.jsx("td", {
                                        className: "px-6 py-4 text-center",
                                        children: a.jsx("span", {
                                            className: "text-sm",
                                            style: {
                                                color: "var(--text-secondary)"
                                            },
                                            children: (t = e.last_studied, t ? new Date(t).toLocaleDateString("en-US", {
                                                month: "short",
                                                day: "numeric",
                                                year: "numeric"
                                            }) : "-")
                                        })
                                    }), a.jsx("td", {
                                        className: "px-6 py-4 text-center",
                                        children: a.jsxs("button", {
                                            onClick: () => startStudySession(e.id, e.name, e.color),
                                            disabled: 0 === e.count,
                                            className: "flex items-center gap-1 transition-colors mx-auto disabled:opacity-50 disabled:cursor-not-allowed",
                                            style: {
                                                color: "#10B981"
                                            },
                                            onMouseEnter: e => !e.currentTarget.disabled && (e.currentTarget.style.opacity = "0.8"),
                                            onMouseLeave: e => e.currentTarget.style.opacity = "1",
                                            children: [ a.jsx(k, {
                                                className: "w-4 h-4"
                                            }), a.jsx("span", {
                                                className: "text-sm",
                                                children: "Study"
                                            }) ]
                                        })
                                    }) ]
                                }, e.id);
                                var t;
                            })
                        }) ]
                    })
                }), a.jsx("div", {
                    className: "md:hidden space-y-3",
                    children: visibleDecks.map(e => a.jsxs("div", {
                        className: "rounded-lg p-4",
                        style: {
                            background: "var(--bg-secondary)",
                            border: "1px solid var(--border-color)"
                        },
                        children: [ a.jsx("div", {
                            className: "flex items-center justify-between mb-3",
                            children: a.jsxs("div", {
                                className: "flex items-center gap-3",
                                children: [ a.jsx("div", {
                                    className: "w-10 h-10 rounded-full flex items-center justify-center text-white font-semibold text-sm flex-shrink-0",
                                    style: {
                                        backgroundColor: e.color
                                    },
                                    children: e.name.charAt(0).toUpperCase()
                                }), a.jsx("span", {
                                    className: "text-base font-medium",
                                    style: {
                                        color: "var(--text-primary)"
                                    },
                                    children: e.name
                                }) ]
                            })
                        }), a.jsxs("div", {
                            className: "grid grid-cols-3 gap-3 mb-3",
                            children: [ a.jsxs("div", {
                                className: "text-center",
                                children: [ a.jsx("div", {
                                    className: "text-xs mb-1",
                                    style: {
                                        color: "var(--text-secondary)"
                                    },
                                    children: "New"
                                }), a.jsx("div", {
                                    className: "text-lg font-semibold",
                                    style: {
                                        color: "var(--accent-primary)"
                                    },
                                    children: e.new_cards
                                }) ]
                            }), a.jsxs("div", {
                                className: "text-center",
                                children: [ a.jsx("div", {
                                    className: "text-xs mb-1",
                                    style: {
                                        color: "var(--text-secondary)"
                                    },
                                    children: "Learning"
                                }), a.jsx("div", {
                                    className: "text-lg font-semibold",
                                    style: {
                                        color: "#EF4444"
                                    },
                                    children: e.learning
                                }) ]
                            }), a.jsxs("div", {
                                className: "text-center",
                                children: [ a.jsx("div", {
                                    className: "text-xs mb-1",
                                    style: {
                                        color: "var(--text-secondary)"
                                    },
                                    children: "Review"
                                }), a.jsx("div", {
                                    className: "text-lg font-semibold",
                                    style: {
                                        color: "#10B981"
                                    },
                                    children: e.to_review
                                }) ]
                            }) ]
                        }), a.jsxs("button", {
                            onClick: () => startStudySession(e.id, e.name, e.color),
                            disabled: 0 === e.count,
                            className: "w-full flex items-center justify-center gap-2 py-2.5 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed font-medium",
                            style: {
                                background: "#10B981",
                                color: "#ffffff"
                            },
                            onTouchStart: e => !e.currentTarget.disabled && (e.currentTarget.style.opacity = "0.8"),
                            onTouchEnd: e => e.currentTarget.style.opacity = "1",
                            children: [ a.jsx(k, {
                                className: "w-5 h-5"
                            }), a.jsx("span", {
                                children: "Study Now"
                            }) ]
                        }) ]
                    }, e.id))
                }) ]
            }) ]
        }) ]
    });
}

function FlashcardsScreen({onBack: onBack, selectedDeckType: selectedDeckType, onViewStateChange: onViewStateChange, recordFlashcardSession: recordFlashcardSession}) {
    const {user: user} = C(), [contentTab, setContentTab] = s.useState("browse"), [screen, setScreen] = s.useState("browse"), [selectedDeckId, setSelectedDeckId] = s.useState(null), [selectedCardId, setSelectedCardId] = s.useState(null), [selectedDeckInfo, setSelectedDeckInfo] = s.useState(null), [autoAdvanceEnabled, setAutoAdvanceEnabled] = s.useState(!1), [autoAdvanceSeconds, setAutoAdvanceSeconds] = s.useState(10), resolvedDatabase = selectedDeckType, D = (() => {
        switch (selectedDeckType) {
          case "mydecks":
            return {
                name: "My Decks",
                icon: a.jsx(o, {
                    className: "w-6 h-6 text-white"
                })
            };

          default:
            return {
                name: "Flashcards",
                icon: a.jsx(d, {
                    className: "w-6 h-6 text-white"
                })
            };
        }
    })();
    // v0.15: header name is manifest-driven; fetch the resource manifest displayName at mount
    const [manifestDisplayName, setManifestDisplayName] = s.useState(D.name);
    s.useEffect(() => {
      (async () => {
        try {
          const loader = (await import("./vendor.js")).localResourceLoader || (await import("./index.js")).localResourceLoader;
          if (!loader) return;
          const downloaded = await loader.getDownloadedResources?.() || [];
          const rid = resolvedDatabase; // the resource id, or "mydecks"
          const mf = downloaded.find(r => {
            const id = r.resourceId || r.id || "";
            return id && (id === rid || id.startsWith(rid + "-"));
          })?.manifest;
          setManifestDisplayName(mf?.displayName || mf?.name || D.name);
        } catch (_) {
          setManifestDisplayName(D.name);
        }
      })();
    }, [resolvedDatabase]);
    s.useEffect(() => {
        user?.id && (V.setUserId(user.id), _.debug("Set user ID for flashcard progress sync", {
            userId: user.id
        }, "FlashcardsMode"));
    }, [ user?.id ]), s.useEffect(() => {
        _.debug("Initializing flashcard service", {}, "FlashcardsMode"), P.initialize().then(() => _.debug("Flashcard service initialized successfully", {}, "FlashcardsMode")).catch(e => {
            _.error("Failed to initialize flashcard service", e, "FlashcardsMode");
        });
    }, []), s.useEffect(() => {
        const e = F.getItem("flashcard_browse_config");
        if (e) try {
            const t = JSON.parse(e);
            "boolean" == typeof t.enabled && setAutoAdvanceEnabled(t.enabled), "number" == typeof t.seconds && setAutoAdvanceSeconds(t.seconds);
        } catch {
            F.removeItem("flashcard_browse_config");
        }
    }, []), s.useEffect(() => {
        F.setItem("flashcard_browse_config", JSON.stringify({
            enabled: autoAdvanceEnabled,
            seconds: autoAdvanceSeconds
        }));
    }, [ autoAdvanceEnabled, autoAdvanceSeconds ]), s.useEffect(() => {
        _.debug("Database changed", {
            database: resolvedDatabase
        }, "FlashcardsMode"), P.setDatabase(resolvedDatabase);
    }, [ resolvedDatabase ]), s.useEffect(() => {
        P.setDemoMode(!1);
    }, []), s.useEffect(() => () => {
        _.debug("Flushing flashcard sync queue on unmount", {}, "FlashcardsMode"), V.flushSyncQueue();
    }, []), s.useEffect(() => {
        onViewStateChange && onViewStateChange(!0);
    }, [ screen, onViewStateChange ]);
    const [openedFromBrowse, setOpenedFromBrowse] = s.useState(!1);
    return a.jsxs("div", {
        className: "h-screen flex flex-col overflow-hidden",
        style: {
            background: "var(--bg-primary)"
        },
        children: [ ("study" === screen || "browse" === screen) && a.jsx("div", {
            className: "bg-[var(--bg-secondary)] border-b border-[var(--border-color)]",
            children: a.jsx("div", {
                className: "max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-4",
                children: a.jsxs("div", {
                    className: "flex items-center gap-3",
                    children: [ a.jsxs("button", {
                        onClick: onBack,
                        className: "flex items-center gap-1.5 px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-lg text-sm font-medium transition-all flex-shrink-0",
                        style: {
                            backgroundColor: "var(--bg-secondary)",
                            border: "1px solid var(--border-color)",
                            color: "var(--text-primary)"
                        },
                        children: [ a.jsx(l, {
                            className: "w-4 h-4"
                        }), a.jsx("span", {
                            className: "hidden xs:inline",
                            children: "Back"
                        }) ]
                    }), a.jsx("div", {
                        className: "w-10 h-10 sm:w-12 sm:h-12 bg-[var(--accent-primary)] rounded-xl flex items-center justify-center flex-shrink-0",
                        children: D.icon
                    }), a.jsxs("div", {
                        className: "min-w-0",
                        children: [ a.jsx("h1", {
                            className: "text-lg sm:text-2xl font-bold text-[var(--text-primary)] truncate",
                            children: manifestDisplayName || D.name
                        }), a.jsx("p", {
                            className: "text-xs sm:text-sm text-[var(--text-secondary)] hidden sm:block",
                            children: "Flashcard Deck"
                        }) ]
                    }) ]
                })
            })
        }), a.jsx("div", {
            className: "flex-1 overflow-y-auto",
            style: {
                WebkitOverflowScrolling: "touch",
                overscrollBehavior: "contain"
            },
            children: a.jsx("div", {
                className: "max-w-7xl mx-auto px-3 sm:px-4 py-4 sm:py-6 h-full",
                children: "viewer" === screen && selectedCardId ? a.jsx("div", {
                    className: "h-[calc(100vh-140px)] sm:h-[calc(100vh-160px)]",
                    children: a.jsx(q, {
                        cardId: selectedCardId,
                        onClose: () => {
                            openedFromBrowse ? (setScreen("browse"), setSelectedDeckId(null), setSelectedCardId(null), setOpenedFromBrowse(!1)) : (setScreen("deck"), setSelectedCardId(null));
                        },
                        onCardChange: setSelectedCardId,
                        deckId: selectedDeckId || void 0,
                        currentDeck: selectedDeckInfo || void 0,
                        autoAdvanceSeconds: "browse" === contentTab && autoAdvanceEnabled ? autoAdvanceSeconds : null
                    })
                }) : "deck" === screen ? a.jsx(DeckStudyScreen, {
                    deckId: selectedDeckId,
                    manifestDisplayName: manifestDisplayName,
                    onBack: () => {
                        setScreen("browse"), setSelectedDeckId(null), setSelectedCardId(null), setOpenedFromBrowse(!1);
                    },
                    onCardClick: e => {
                        setSelectedCardId(e), setScreen("viewer");
                    }
                }) : a.jsxs(a.Fragment, {
                    children: [ a.jsx("div", {
                        className: "mb-6",
                        children: a.jsxs("div", {
                            className: "inline-flex p-1 rounded-xl border border-[var(--border-color)] sm:w-auto relative",
                            style: {
                                background: "var(--bg-tertiary)"
                            },
                            children: [ a.jsx("button", {
                                onClick: () => {
                                    setContentTab("browse"), setScreen("browse");
                                },
                                className: "flex-1 sm:flex-none px-4 py-2 text-sm font-medium transition-all rounded-lg flex items-center justify-center gap-2 " + ("browse" === contentTab ? "shadow-sm" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]"),
                                style: "browse" === contentTab ? {
                                    background: "var(--bg-primary)",
                                    color: "var(--accent-primary)"
                                } : {},
                                children: "Browse"
                            }), a.jsx("button", {
                                onClick: () => {
                                    setContentTab("study"), setScreen("study");
                                },
                                className: "flex-1 sm:flex-none px-4 py-2 text-sm font-medium transition-all rounded-lg flex items-center justify-center gap-2 " + ("study" === contentTab ? "shadow-sm" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]"),
                                style: "study" === contentTab ? {
                                    background: "var(--bg-primary)",
                                    color: "var(--accent-primary)"
                                } : {},
                                children: "Study"
                            }) ]
                        })
                    }), "browse" === contentTab ? a.jsx(DeckBrowseScreen, {
                        onDeckClick: (e, t, s) => {
                            setSelectedDeckId(e), setSelectedDeckInfo({
                                id: e,
                                name: t,
                                color: s
                            }), setScreen("deck");
                        },
                        onCardClick: (e, t, s, r) => {
                            setSelectedDeckId(t), setSelectedDeckInfo({
                                id: t,
                                name: s,
                                color: r
                            }), setSelectedCardId(e), setOpenedFromBrowse(!0), setScreen("viewer");
                        },
                        selectedDatabase: resolvedDatabase,
                        manifestDisplayName: manifestDisplayName,
                        showDatabaseDecks: "mydecks" !== selectedDeckType,
                        autoAdvanceEnabled: autoAdvanceEnabled,
                        autoAdvanceSeconds: autoAdvanceSeconds,
                        onAutoAdvanceEnabledChange: setAutoAdvanceEnabled,
                        onAutoAdvanceSecondsChange: setAutoAdvanceSeconds
                    }) : a.jsx(StudySetupScreen, {
                        selectedDatabase: resolvedDatabase,
                        selectedDeckType: selectedDeckType,
                        recordFlashcardSession: recordFlashcardSession
                    }) ]
                })
            })
        }) ]
    });
}

const FlashcardModeWrapper = ({onBack: e, onViewStateChange: r, recordFlashcardSession: n}) => {
    const [wrapperView, setWrapperView] = s.useState("deck-selection"), [deckTypeSelection, setDeckTypeSelection] = s.useState(null);
    s.useEffect(() => {
        r && r("flashcards" === wrapperView);
    }, [ wrapperView, r ]);
    return "deck-selection" === wrapperView ? a.jsx(X, {
        onSelect: e => {
            setDeckTypeSelection(e), setWrapperView("flashcards");
        },
        onBack: e
    }) : a.jsx(FlashcardsScreen, {
        onBack: () => {
            setWrapperView("deck-selection"), setDeckTypeSelection(null);
        },
        selectedDeckType: deckTypeSelection || "mydecks",
        onViewStateChange: r,
        recordFlashcardSession: n
    });
};

export { FlashcardModeWrapper as FlashcardModeWrapper, FlashcardModeWrapper as default };