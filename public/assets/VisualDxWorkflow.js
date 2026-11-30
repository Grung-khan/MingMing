// ----------------------------------------------------------------
// VisualDxWorkflow.js — VisualDX clinical dermatology workflow
// ----------------------------------------------------------------
// Self-contained VisualDX UI + data layer: registers the two SQLite
// DBs through the Rust pool, reads folder assets via the local:
// fetch bridge, and drives the focus/body/lesion/differential/
// detail/search screens. Extracted from ArticleMode.js so VisualDX
// logic stays separate from the general article/library readers.
//
// Imports: vendor.js (React + icons), db-invoke.js, logger.js,
//          ImageViewer.js
// Used by: ArticleMode.js
// ----------------------------------------------------------------

var e = Object.defineProperty, t = (t, s, r) => ((t, s, r) => s in t ? e(t, s, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: r
}) : t[s] = r)(t, "symbol" != typeof s ? s + "" : s, r);

import { r as s, b as r, aX as a, b2 as o, X as n, aQ as l, C as i, b3 as c, b4 as d, an as u, b5 as x, b6 as m, _ as h, b7 as p, b8 as g, aR as f, z as y, b9 as b, ba as v, R as j, aC as w, bb as C, y as k, aA as S, aZ as I } from "./vendor.js";
import { dbInvoke } from "./db-invoke.js";
import { logger as B } from "./logger.js";
import { ImageViewer as Y } from "./ImageViewer.js";

// VisualDX is a resource *folder* on disk (visualdx-core/), not a row set in
// the IndexedDB resource store the retired Electron importer used to fill.
// Every static asset - the module/body-location JSON, the icon set and the
// Medium JPEGs - therefore has to be read off disk. The `local:` fetch bridge
// installed by local-resource-resolver covers every runtime (Tauri desktop via
// mingming-local://, Tauri Android via readFile, PWA via the dev server), and
// it is also what the media interceptor uses for every other library.
const VISUALDX_CORE_ID = "visualdx-core";

async function readVisualDxFile(resourceId, relPath) {
    const id = resourceId || VISUALDX_CORE_ID;
    const rel = String(relPath || "").replace(/^\/+/, "");
    if (!id || !rel) return null;
    try {
        const response = await fetch(`local:${id}/${rel}`);
        if (!response || !response.ok) return null;
        const buffer = await response.arrayBuffer();
        return buffer && buffer.byteLength ? new Uint8Array(buffer) : null;
    } catch (_) {
        return null;
    }
}

const LEXI_FIELD_LABELS = {
    1: "ICD Codes",
    2: "Synopsis",
    3: "Look For",
    4: "Diagnostic Pearls",
    5: "Differential Diagnosis & Pitfalls",
    6: "Best Tests",
    7: "Management Pearls",
    8: "Therapy",
    9: "References",
    10: "Associated Findings",
    11: "Associated Medications"
}, de = class e {
    constructor() {
        t(this, "db", null), t(this, "searchDb", null), t(this, "resourceId", null), t(this, "initialized", !1);
    }
    static getInstance() {
        return e.instance || (e.instance = new e), e.instance;
    }
    async initialize(e, t) {
        // Phase 2 content-db: register the VisualDX DBs with the Rust pool
        // instead of loading them into sql.js. Args may be ArrayBuffers
        // (legacy) or { path } objects; only the path is used now.
        //
        // The path is relative to the local-databases root: db_register joins
        // it onto that root, so a "local-databases/" prefix resolves to
        // <root>/local-databases/... and never finds the file.
        this.dispose();
        const resourceId = e && e.resourceId ? e.resourceId : VISUALDX_CORE_ID;
        const withoutRoot = pathValue => String(pathValue || "").replace(/^local-databases\//, "");
        const mainPath = withoutRoot(e && e.path ? e.path : `${resourceId}/VisualDX.db`);
        const searchPath = withoutRoot(t && t.path ? t.path : `${resourceId}/fcontentsearch.db`);
        this.resourceId = resourceId;
        this.db = await dbInvoke("db_register", { path: mainPath, db_id: "VisualDX", schema: {} });
        this.searchDb = await dbInvoke("db_register", { path: searchPath, db_id: "fcontentsearch", schema: {} }).catch(() => null);
        this.initialized = !0, B.info("[VisualDX] Databases registered with Rust pool", {
            main: this.db,
            search: this.searchDb
        });
    }
    isReady() {
        return this.initialized && null !== this.db;
    }
    async query(e, t, s) {
        const rows = await dbInvoke("db_query", { dbId: e, sql: t, params: s || [] });
        return rows || [];
    }
    async getDifferentialDiagnosis(e, t) {
        if (!this.db || 0 === t.length) return [];
        try {
            const s = t.map(() => "?").join(",");
            return (await this.query(this.db, `SELECT diagnosesModulesId, diagnosisTitle, severity, sort, images,\n                COUNT(DISTINCT findingId) as matchCount\n         FROM DiagnosesModulesFindings\n         WHERE moduleId = ? AND findingId IN (${s})\n         GROUP BY diagnosesModulesId\n         ORDER BY matchCount DESC, severity ASC, sort ASC`, [ e, ...t ])).map(e => ({
                diagnosesModulesId: e.diagnosesModulesId,
                diagnosisTitle: e.diagnosisTitle,
                severity: e.severity,
                sort: e.sort,
                images: e.images || null,
                matchCount: e.matchCount
            }));
        } catch (s) {
            return B.error("[VisualDX] getDifferentialDiagnosis error", {
                error: s
            }), [];
        }
    }
    async getConditionContent(e) {
        const t = {
            diagnosesModulesId: e,
            fields: {}
        };
        if (!this.db) return t;
        try {
            const s = await this.query(this.db, "SELECT fieldId, doc FROM Documents WHERE diagnosesModulesId = ? ORDER BY fieldId", [ e ]);
            for (const e of s) {
                const s = LEXI_FIELD_LABELS[e.fieldId] || `Field ${e.fieldId}`;
                t.fields[s] = e.doc || "";
            }
            return t;
        } catch (s) {
            return B.error("[VisualDX] getConditionContent error", {
                error: s
            }), t;
        }
    }
    async getConditionImages(e) {
        if (!this.db) return [];
        try {
            return (await this.query(this.db, "SELECT imageId, copyRight FROM Images WHERE diagnosesModulesId = ?", [ e ])).map(e => ({
                imageId: e.imageId,
                copyRight: e.copyRight || null
            }));
        } catch (t) {
            return B.error("[VisualDX] getConditionImages error", {
                error: t
            }), [];
        }
    }
    async getFindingName(e) {
        if (!this.db) return "";
        try {
            const t = await this.query(this.db, "SELECT shortName FROM Findings WHERE id = ? LIMIT 1", [ e ]);
            return t.length > 0 && t[0].shortName || "";
        } catch {
            return "";
        }
    }
    async getModuleInfo(e) {
        if (!this.db) return null;
        try {
            const t = await this.query(this.db, "SELECT id, shortName, longName, authors, desc, category1, category2 FROM Modules WHERE id = ? LIMIT 1", [ e ]);
            if (0 === t.length) return null;
            const s = t[0];
            return {
                id: s.id,
                shortName: s.shortName || "",
                longName: s.longName || "",
                authors: s.authors || "",
                desc: s.desc || "",
                category1: s.category1 || "",
                category2: s.category2 || ""
            };
        } catch {
            return null;
        }
    }
    async searchDiagnoses(e) {
        if (!this.db) return [];
        try {
            return (await this.query(this.db, "SELECT id, dName FROM DiagnosesSearch WHERE dName MATCH ?", [ e ])).map(e => ({
                id: Number(e.id),
                name: e.dName || ""
            }));
        } catch (t) {
            return B.error("[VisualDX] searchDiagnoses error", {
                error: t
            }), [];
        }
    }
    async searchContent(e) {
        if (!this.searchDb) return [];
        try {
            return (await this.query(this.searchDb, "SELECT Text, SubText, URL FROM Search WHERE content MATCH ?", [ e ])).map(e => {
                const t = e.URL || "", [s, r] = t.split("-"), a = parseInt(s, 10), o = parseInt(r, 10);
                return {
                    id: isNaN(a) ? 0 : a,
                    name: e.Text || "",
                    subText: e.SubText || "",
                    diagnosisId: isNaN(a) ? void 0 : a,
                    moduleId: isNaN(o) ? void 0 : o
                };
            });
        } catch (t) {
            return B.error("[VisualDX] searchContent error", {
                error: t
            }), [];
        }
    }
    async getAllDiagnoses() {
        if (!this.db) return [];
        try {
            return (await this.query(this.db, "SELECT id, dName, severityLevel, defaultModule FROM Diagnoses ORDER BY dName ASC")).map(e => ({
                id: e.id,
                name: e.dName || "",
                severity: e.severityLevel || 0,
                defaultModule: e.defaultModule || 0
            }));
        } catch (e) {
            return B.error("[VisualDX] getAllDiagnoses error", {
                error: e
            }), [];
        }
    }
    async getDiagnosesModulesId(e, t) {
        if (!this.db) return null;
        try {
            const s = await this.query(this.db, "SELECT id FROM DiagnosesModules WHERE diagnosisId = ? AND moduleId = ? LIMIT 1", [ e, t ]);
            return s.length > 0 ? s[0].id : null;
        } catch {
            return null;
        }
    }
    async getFindingCategories(t) {
        if (!this.db) return [];
        try {
            const s = Object.keys(e.CATEGORY_IDS).map(Number), r = [];
            for (const a of s) (await this.getCategoryFindings(t, a)).length > 0 && r.push({
                id: a,
                name: e.CATEGORY_IDS[a]
            });
            return r.sort((e, t) => e.name.localeCompare(t.name));
        } catch (s) {
            return B.error("[VisualDX] getFindingCategories error", {
                error: s
            }), [];
        }
    }
    async getCategoryFindings(t, s) {
        if (!this.db) return [];
        try {
            const r = Object.keys(e.CATEGORY_IDS).map(Number).sort((e, t) => e - t), a = r.indexOf(s), o = a < r.length - 1 ? r[a + 1] : s + 1e5;
            return (await this.query(this.db, "SELECT DISTINCT f.id as findingId, f.shortName as name\n         FROM Findings f\n         INNER JOIN DiagnosesModulesFindings dmf ON dmf.findingId = f.id\n         WHERE dmf.moduleId = ?\n           AND f.id > ? AND f.id < ?\n           AND f.id != ?\n         ORDER BY f.shortName ASC", [ t, s, o, s ])).map(e => ({
                findingId: e.findingId,
                name: e.name || `Finding ${e.findingId}`
            }));
        } catch (r) {
            return B.error("[VisualDX] getCategoryFindings error", {
                error: r
            }), [];
        }
    }
    dispose() {
        // db_close takes the id flat (no `req` wrapper); the ids are strings
        // handed back by db_register, so handing them to the pool is the only
        // way to release the connection.
        for (const dbId of [ this.db, this.searchDb ]) {
            if (!dbId) continue;
            try {
                dbInvoke("db_close", { dbId }).catch(() => {});
            } catch (_) {}
        }
        this.db = null, this.searchDb = null, this.resourceId = null, this.initialized = !1;
    }
};

t(de, "instance"), t(de, "CATEGORY_IDS", {
    1100: "Appearance",
    1200: "Body Location",
    1400: "Configuration",
    2e3: "Exposures",
    2600: "Laboratory",
    3e3: "Lesion",
    3700: "Medications",
    4700: "Occupations",
    9200: "Social History",
    9600: "Travel",
    2e4: "Signs and Symptoms",
    20182: "Distribution",
    23500: "Temporal",
    105e4: "Medical History"
});

const readerServiceInstance = de.getInstance(), VisualdxDataCache = class e {
    constructor() {
        t(this, "cache", new Map), t(this, "accessOrder", []), t(this, "maxCacheSize", 150), 
        t(this, "coreFiles", null), t(this, "resourceId", null), t(this, "pendingLoads", new Map);
    }
    static getInstance() {
        return e.instance || (e.instance = new e), e.instance;
    }
    initialize(e, t) {
        this.dispose(), this.coreFiles = e, this.resourceId = t, B.info("VisualDX image store initialized", {
            coreFileCount: e.size,
            resourceId: t
        });
    }
    async getImageUrl(e) {
        const t = `img:${e}`, s = this.cache.get(t);
        if (s) return this.touchAccess(t), s;
        const r = this.pendingLoads.get(t);
        if (r) return r;
        const a = this.loadImageFromStorage(e, t);
        this.pendingLoads.set(t, a);
        try {
            return await a;
        } finally {
            this.pendingLoads.delete(t);
        }
    }
    async loadImageFromStorage(e, t) {
        if (!this.resourceId) return null;
        try {
            const s = `Medium/${e}.jpg`, r = await readVisualDxFile(this.resourceId, s);
            if (!r) return null;
            const a = this.createBlobUrl(r);
            return this.addToCache(t, a), a;
        } catch {
            return null;
        }
    }
    async getIconUrl(e) {
        const t = `icon:${e}`, s = this.cache.get(t);
        if (s) return this.touchAccess(t), s;
        if (!this.resourceId) return null;
        const r = e.startsWith("/") ? e.slice(1) : e, a = this.coreFiles?.get(r);
        if (a) {
            const e = this.createBlobUrl(a);
            return this.addToCache(t, e), e;
        }
        try {
            const e = await readVisualDxFile(this.resourceId, r);
            if (!e) return null;
            const s = this.createBlobUrl(e);
            return this.addToCache(t, s), s;
        } catch {
            return null;
        }
    }
    async getBodyLocationUrl(e) {
        return this.getIconUrl(e);
    }
    dispose() {
        for (const e of this.cache.values()) URL.revokeObjectURL(e);
        this.cache.clear(), this.accessOrder = [], this.coreFiles = null, this.resourceId = null, 
        this.pendingLoads.clear(), B.debug("VisualDX image store disposed");
    }
    createBlobUrl(e) {
        const t = new Blob([ e ], {
            type: "image/jpeg"
        });
        return URL.createObjectURL(t);
    }
    addToCache(e, t) {
        this.cache.size >= this.maxCacheSize && this.evictOldest(), this.cache.set(e, t), 
        this.accessOrder.push(e);
    }
    touchAccess(e) {
        const t = this.accessOrder.indexOf(e);
        -1 !== t && this.accessOrder.splice(t, 1), this.accessOrder.push(e);
    }
    evictOldest() {
        const e = this.accessOrder.shift();
        if (void 0 !== e) {
            const t = this.cache.get(e);
            t && (URL.revokeObjectURL(t), this.cache.delete(e));
        }
    }
};

t(VisualdxDataCache, "instance");

const visualdxDataCache = VisualdxDataCache.getInstance();

function splitCamelCase(e) {
    return e.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").replace(/^./, e => e.toUpperCase());
}

function VisualDxBodyLocationsScreen({bodyLocationConfig: e, bodyLocationType: t, onNext: a, onBack: o}) {
    const [n, l] = s.useState(new Set), [i, c] = s.useState(new Set), {bodyLocation: d, bodyDistribution: u} = e, x = s.useMemo(() => {
        const e = [];
        return n.forEach(t => {
            e.push(...d[t].findingIds);
        }), i.forEach(t => {
            e.push(...u[t].findingIds);
        }), e;
    }, [ n, i, d, u ]), m = n.size > 0 || i.size > 0;
    return r.jsxs("div", {
        className: "flex flex-col gap-6 p-4 rounded-xl",
        style: {
            backgroundColor: "var(--bg-primary)",
            color: "var(--text-primary)"
        },
        children: [ r.jsxs("div", {
            className: "flex items-center gap-2",
            children: [ r.jsx(p, {
                className: "w-5 h-5",
                style: {
                    color: "var(--accent-primary)"
                }
            }), r.jsx("h2", {
                className: "text-lg font-semibold",
                children: "Select Body Location"
            }) ]
        }), r.jsxs("div", {
            className: "flex flex-col gap-2",
            children: [ r.jsx("p", {
                className: "text-sm font-medium",
                style: {
                    color: "var(--text-secondary)"
                },
                children: "Body Regions"
            }), r.jsx("div", {
                className: "grid grid-cols-2 sm:grid-cols-3 gap-2",
                children: d.map((e, t) => {
                    const s = n.has(t);
                    return r.jsxs("button", {
                        onClick: () => (e => {
                            l(t => {
                                const s = new Set(t);
                                return s.has(e) ? s.delete(e) : s.add(e), s;
                            });
                        })(t),
                        className: "flex items-center gap-2 px-3 py-2.5 rounded-lg border text-sm font-medium transition-all",
                        style: {
                            borderColor: s ? "var(--accent-primary)" : "var(--border-color)",
                            backgroundColor: s ? "var(--accent-primary)" : "var(--bg-secondary)",
                            color: s ? "#fff" : "var(--text-primary)"
                        },
                        children: [ r.jsx(p, {
                            className: "w-4 h-4 shrink-0"
                        }), r.jsx("span", {
                            className: "truncate",
                            children: e.title || splitCamelCase(e.imageName)
                        }) ]
                    }, t);
                })
            }) ]
        }), u.length > 0 && r.jsxs("div", {
            className: "flex flex-col gap-2",
            children: [ r.jsx("p", {
                className: "text-sm font-medium",
                style: {
                    color: "var(--text-secondary)"
                },
                children: "Distribution"
            }), r.jsx("div", {
                className: "grid grid-cols-2 sm:grid-cols-3 gap-2",
                children: u.map((e, t) => {
                    const s = i.has(t);
                    return r.jsxs("button", {
                        onClick: () => (e => {
                            c(t => {
                                const s = new Set(t);
                                return s.has(e) ? s.delete(e) : s.add(e), s;
                            });
                        })(t),
                        className: "flex items-center gap-2 px-3 py-2.5 rounded-lg border text-sm font-medium transition-all",
                        style: {
                            borderColor: s ? "var(--accent-primary)" : "var(--border-color)",
                            backgroundColor: s ? "var(--accent-primary)" : "var(--bg-secondary)",
                            color: s ? "#fff" : "var(--text-primary)"
                        },
                        children: [ r.jsx(p, {
                            className: "w-4 h-4 shrink-0"
                        }), r.jsx("span", {
                            className: "truncate",
                            children: e.title || splitCamelCase(e.imageName)
                        }) ]
                    }, t);
                })
            }) ]
        }), m && r.jsxs("p", {
            className: "text-xs",
            style: {
                color: "var(--text-secondary)"
            },
            children: [ x.length, " finding", 1 !== x.length ? "s" : "", " selected" ]
        }), r.jsxs("div", {
            className: "flex items-center justify-between pt-2",
            children: [ r.jsxs("button", {
                onClick: () => a([]),
                className: "flex items-center gap-1.5 text-sm font-medium transition-opacity hover:opacity-80",
                style: {
                    color: "var(--text-secondary)"
                },
                children: [ r.jsx(g, {
                    className: "w-4 h-4"
                }), "Skip Body Location" ]
            }), r.jsxs("button", {
                onClick: () => a(x),
                disabled: !m,
                className: "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-opacity disabled:opacity-40",
                style: {
                    backgroundColor: "var(--accent-primary)",
                    color: "#fff"
                },
                children: [ "Continue", r.jsx(f, {
                    className: "w-4 h-4"
                }) ]
            }) ]
        }) ]
    });
}

function VisualdxImageGallery({images: e}) {
    const [t, a] = s.useState(null), [o, n] = s.useState(new Map), l = s.useRef(null), i = s.useRef(new Map), c = s.useCallback(e => {
        n(t => (t.has(e) || visualdxDataCache.getImageUrl(e).then(t => {
            t && n(s => {
                if (s.has(e)) return s;
                const r = new Map(s);
                return r.set(e, t), r;
            });
        }), t));
    }, []);
    s.useEffect(() => {
        l.current = new IntersectionObserver(e => {
            for (const t of e) if (t.isIntersecting) {
                const e = Number(t.target.getAttribute("data-image-id"));
                isNaN(e) || (c(e), l.current?.unobserve(t.target));
            }
        }, {
            rootMargin: "100px"
        });
        const e = l.current;
        for (const [, t] of i.current) e.observe(t);
        return () => e.disconnect();
    }, [ e, c ]);
    const d = s.useCallback((e, t) => {
        t ? (i.current.set(e, t), l.current?.observe(t)) : i.current.delete(e);
    }, []), u = s.useMemo(() => e.map((e, t) => ({
        url: o.get(e.imageId) || "",
        title: e.copyRight || `Clinical image ${t + 1}`
    })).filter(e => e.url), [ e, o ]);
    if (s.useEffect(() => {
        if (null === t) return;
        const s = (t - 1 + e.length) % e.length, r = (t + 1) % e.length;
        c(e[s].imageId), c(e[r].imageId);
    }, [ t, e, c ]), 0 === e.length) return r.jsx("div", {
        className: "flex items-center justify-center rounded-lg py-8 text-sm",
        style: {
            backgroundColor: "var(--bg-secondary)",
            color: "var(--text-secondary)",
            border: "1px solid var(--border-color)"
        },
        children: "No images available"
    });
    const x = null !== t ? e[t] : null, m = x ? o.get(x.imageId) : null;
    return r.jsxs(r.Fragment, {
        children: [ r.jsx("div", {
            className: "flex gap-2 overflow-x-auto py-2 px-1",
            style: {
                scrollbarWidth: "thin"
            },
            children: e.map((t, s) => {
                const n = o.get(t.imageId);
                return r.jsx("div", {
                    ref: e => d(t.imageId, e),
                    "data-image-id": t.imageId,
                    className: "flex-shrink-0 cursor-pointer rounded overflow-hidden transition-all hover:ring-2",
                    style: {
                        width: 120,
                        height: 90,
                        backgroundColor: "var(--bg-tertiary)",
                        "--tw-ring-color": "var(--accent-primary)"
                    },
                    onClick: () => (t => {
                        const s = e[t];
                        s && c(s.imageId), a(t);
                    })(s),
                    children: n ? r.jsx("img", {
                        src: n,
                        alt: `Clinical image ${s + 1}`,
                        className: "w-full h-full object-cover",
                        loading: "lazy"
                    }) : r.jsx("div", {
                        className: "w-full h-full animate-pulse"
                    })
                }, t.imageId);
            })
        }), null !== t && m && r.jsx(Y, {
            onClose: () => a(null),
            title: x?.copyRight || `Clinical image ${t + 1}`,
            imageUrl: m,
            images: u,
            currentIndex: u.findIndex(e => e.url === m),
            onNavigate: t => {
                const s = u[t];
                if (s) {
                    const t = e.findIndex(e => o.get(e.imageId) === s.url);
                    t >= 0 && (c(e[t].imageId), a(t));
                }
            }
        }) ]
    });
}

const VISUALDX_FINDING_SECTIONS = [ "Synopsis", "Look For", "Diagnostic Pearls", "Differential Diagnosis & Pitfalls", "Best Tests", "Management Pearls", "Therapy", "ICD Codes", "References", "Associated Findings", "Associated Medications" ], ye = new Set([ "Synopsis", "Look For" ]);

function sanitizeAnchorTags(e) {
    return e.replace(/<a\b([^>]*)>/gi, (e, t) => `<span ${t.replace(/\bhref\s*=\s*(?:"[^"]*"|'[^']*'|\S+)/gi, "").replace(/\btarget\s*=\s*(?:"[^"]*"|'[^']*'|\S+)/gi, "").trim()} style="color: var(--text-primary); text-decoration: none; cursor: text;">`).replace(/<\/a>/gi, "</span>");
}

function DifferentialDiagnosisScreen({diagnosesModulesId: e, title: t, onBack: o, onNavigateToDiagnosis: n}) {
    const [i, c] = s.useState(null), [d, m] = s.useState([]), [h, p] = s.useState(() => new Set(ye)), [g, f] = s.useState(!0);
    const y = s.useCallback(e => {
        p(t => {
            const s = new Set(t);
            return s.has(e) ? s.delete(e) : s.add(e), s;
        });
    }, []), b = s.useCallback(e => {
        e.target.closest("a") && (e.preventDefault(), e.stopPropagation());
    }, []), v = s.useMemo(() => i ? VISUALDX_FINDING_SECTIONS.filter(e => i.fields[e]?.trim()) : [], [ i ]);
    s.useEffect(() => {
        let cancelled = !1;
        (async () => {
            const content = await readerServiceInstance.getConditionContent(e);
            const images = await readerServiceInstance.getConditionImages(e);
            if (cancelled) return;
            c(content), m(images), p(new Set(ye)), f(!1);
        })().catch(() => f(!1));
        return () => { cancelled = !0; };
    }, [ e, c ]);
    return g ? r.jsx("div", {
        className: "flex items-center justify-center py-12",
        style: {
            color: "var(--text-secondary)"
        },
        children: "Loading condition details..."
    }) : r.jsxs("div", {
        className: "flex flex-col h-full",
        style: {
            backgroundColor: "var(--bg-primary)"
        },
        children: [ r.jsxs("div", {
            className: "flex items-center gap-3 px-4 py-3 sticky top-0 z-10 flex-shrink-0",
            style: {
                backgroundColor: "var(--bg-primary)",
                borderBottom: "1px solid var(--border-color)"
            },
            children: [ r.jsx("button", {
                onClick: o,
                className: "p-1.5 rounded-full transition-colors hover:bg-[var(--bg-tertiary)]",
                style: {
                    color: "var(--text-primary)"
                },
                "aria-label": "Go back",
                children: r.jsx(a, {
                    size: 20
                })
            }), r.jsx("h2", {
                className: "text-lg font-semibold truncate",
                style: {
                    color: "var(--text-primary)"
                },
                children: t
            }) ]
        }), r.jsxs("div", {
            className: "flex-1 overflow-y-auto px-4 py-4 space-y-4 select-text",
            children: [ r.jsx(VisualdxImageGallery, {
                images: d
            }), 0 === v.length && r.jsxs("div", {
                className: "flex items-center gap-2 py-8 justify-center text-sm",
                style: {
                    color: "var(--text-secondary)"
                },
                children: [ r.jsx(x, {
                    size: 16
                }), "No content available for this condition." ]
            }), v.map(e => {
                const t = h.has(e), s = i.fields[e];
                return r.jsxs("div", {
                    className: "rounded-lg overflow-hidden",
                    style: {
                        border: "1px solid var(--border-color)",
                        backgroundColor: "var(--bg-secondary)"
                    },
                    children: [ r.jsxs("button", {
                        className: "w-full flex items-center gap-2 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-tertiary)]",
                        style: {
                            color: "var(--text-primary)"
                        },
                        onClick: () => y(e),
                        "aria-expanded": t,
                        children: [ t ? r.jsx(u, {
                            size: 16,
                            className: "flex-shrink-0"
                        }) : r.jsx(l, {
                            size: 16,
                            className: "flex-shrink-0"
                        }), r.jsx("span", {
                            className: "font-medium text-sm",
                            children: e
                        }) ]
                    }), t && r.jsx("div", {
                        className: "px-4 pb-4 pt-3 text-[15px] leading-[1.75] max-w-none select-text vdx-content",
                        style: {
                            color: "var(--text-primary)",
                            borderTop: "1px solid var(--border-color)"
                        },
                        onClick: b,
                        dangerouslySetInnerHTML: {
                            __html: sanitizeAnchorTags(s)
                        }
                    }) ]
                }, e);
            }) ]
        }) ]
    });
}

function DiagnosisMatchResults({result: e, maxMatch: t, onSelect: a, onImageClick: o}) {
    const n = function(e) {
        const [t, r] = s.useState(null);
        return s.useEffect(() => {
            if (!e) return void r(null);
            const t = e.split(",")[0]?.trim();
            if (!t) return void r(null);
            const s = parseInt(t, 10);
            if (isNaN(s)) return void r(null);
            let a = !1;
            return visualdxDataCache.getImageUrl(s).then(e => {
                a || r(e);
            }), () => {
                a = !0;
            };
        }, [ e ]), t;
    }(e.images), l = t > 0 ? e.matchCount / t * 100 : 0;
    return r.jsxs("button", {
        onClick: a,
        className: "w-full flex items-center gap-4 px-4 py-4 transition-colors text-left",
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
        children: [ r.jsx("div", {
            className: "w-14 h-14 rounded-lg flex-shrink-0 overflow-hidden flex items-center justify-center cursor-pointer",
            style: {
                background: "var(--bg-tertiary)"
            },
            onClick: t => {
                n && (t.stopPropagation(), o(n, e.diagnosisTitle));
            },
            children: n ? r.jsx("img", {
                src: n,
                alt: e.diagnosisTitle,
                className: "w-full h-full object-cover"
            }) : r.jsx(b, {
                size: 24,
                style: {
                    color: "var(--text-secondary)"
                }
            })
        }), r.jsxs("div", {
            className: "flex-1 min-w-0",
            children: [ r.jsxs("div", {
                className: "flex items-center gap-2 mb-1",
                children: [ r.jsx("span", {
                    className: "w-2.5 h-2.5 rounded-full flex-shrink-0",
                    style: {
                        background: (i = e.severity, 1 === i ? "#ef4444" : 2 === i ? "#eab308" : "#22c55e")
                    }
                }), r.jsx("span", {
                    className: "font-semibold truncate",
                    children: e.diagnosisTitle
                }) ]
            }), r.jsx("div", {
                className: "w-full h-2 rounded-full overflow-hidden mb-1",
                style: {
                    background: "var(--bg-tertiary)"
                },
                children: r.jsx("div", {
                    className: "h-full rounded-full transition-all",
                    style: {
                        width: `${l}%`,
                        background: "var(--accent-primary)"
                    }
                })
            }), r.jsxs("span", {
                className: "text-xs",
                style: {
                    color: "var(--text-secondary)"
                },
                children: [ e.matchCount, " finding", 1 !== e.matchCount ? "s" : "", " match" ]
            }) ]
        }) ]
    });
    var i;
}

function VisualDxFindingsScreen({moduleId: e, findings: t, onSelectDiagnosis: l, onBack: i}) {
    const [c, d] = s.useState([]), [u, x] = s.useState(""), [m, h] = s.useState(!1), p = s.useRef(null), [g, f] = s.useState(null), b = c.length > 0 ? c[0].matchCount : 1;
    s.useEffect(() => {
        let cancelled = !1;
        readerServiceInstance.getDifferentialDiagnosis(e, t).then(rows => { !cancelled && d(rows || []); }).catch(() => {});
        return () => { cancelled = !0; };
    }, [ e, t ]);
    const v = s.useMemo(() => {
        if (!u.trim()) return c;
        const e = u.toLowerCase();
        return c.filter(t => t.diagnosisTitle.toLowerCase().includes(e));
    }, [ c, u ]);
    return r.jsxs("div", {
        className: "flex flex-col h-full",
        style: {
            background: "var(--bg-primary)"
        },
        children: [ r.jsxs("div", {
            className: "flex items-center gap-3 px-4 py-3 border-b flex-shrink-0",
            style: {
                background: "var(--accent-primary)",
                borderColor: "var(--border-color)",
                color: "white"
            },
            children: [ r.jsx("button", {
                onClick: i,
                className: "p-2 rounded hover:bg-white/10 transition-colors",
                children: r.jsx(a, {
                    size: 24
                })
            }), m ? r.jsxs("div", {
                className: "flex-1 flex items-center gap-2",
                children: [ r.jsx("input", {
                    ref: p,
                    autoFocus: !0,
                    type: "text",
                    value: u,
                    onChange: e => x(e.target.value),
                    placeholder: "Search diagnoses...",
                    className: "flex-1 bg-white/20 text-white placeholder-white/60 rounded-lg px-3 py-1.5 text-sm outline-none"
                }), r.jsx("button", {
                    onClick: () => {
                        h(!1), x("");
                    },
                    className: "p-1.5 rounded hover:bg-white/10 transition-colors",
                    children: r.jsx(n, {
                        size: 20
                    })
                }) ]
            }) : r.jsxs(r.Fragment, {
                children: [ r.jsx("div", {
                    className: "flex-1",
                    children: r.jsxs("h1", {
                        className: "text-lg font-semibold",
                        children: [ c.length, " ", 1 === c.length ? "Diagnosis" : "Diagnoses", " Found" ]
                    })
                }), r.jsx("button", {
                    onClick: () => h(!0),
                    className: "p-2 rounded hover:bg-white/10 transition-colors",
                    children: r.jsx(o, {
                        size: 22
                    })
                }) ]
            }) ]
        }), r.jsx("div", {
            className: "flex-1 overflow-y-auto select-text",
            children: 0 === v.length ? r.jsxs("div", {
                className: "flex flex-col items-center justify-center h-full gap-3",
                children: [ r.jsx(y, {
                    size: 48,
                    style: {
                        color: "var(--text-secondary)"
                    }
                }), r.jsx("p", {
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: u ? "No diagnoses match your search." : "No matching diagnoses found for the selected findings."
                }) ]
            }) : r.jsx("div", {
                className: "divide-y",
                style: {
                    borderColor: "var(--border-color)"
                },
                children: v.map(e => r.jsx(DiagnosisMatchResults, {
                    result: e,
                    maxMatch: b,
                    onSelect: () => l(e.diagnosesModulesId, e.diagnosisTitle),
                    onImageClick: (e, t) => f({
                        url: e,
                        title: t
                    })
                }, e.diagnosesModulesId))
            })
        }), g && r.jsx(Y, {
            onClose: () => f(null),
            title: g.title,
            imageUrl: g.url
        }) ]
    });
}

const ICON_EMOJI_MAP = {
    "adult.gif": "🧑",
    "pediatric.gif": "👶",
    "eye.gif": "👁",
    "oral.gif": "👄",
    "pulmonary.gif": "🫁",
    "drug.gif": "💊",
    "publichealth.gif": "🏥",
    "neonate.gif": "👶",
    "genital.gif": "🩺"
};

function resolveIconEmoji(e) {
    if (e.icon && ICON_EMOJI_MAP[e.icon.toLowerCase()]) return ICON_EMOJI_MAP[e.icon.toLowerCase()];
    const t = e.name.toLowerCase();
    return t.includes("adult") ? "🧑" : t.includes("pediatric") || t.includes("child") || t.includes("neonat") || t.includes("infant") ? "👶" : t.includes("eye") ? "👁" : t.includes("oral") || t.includes("mouth") ? "👄" : t.includes("pulmonary") || t.includes("lung") || t.includes("chest") ? "🫁" : t.includes("drug") || t.includes("medication") ? "💊" : t.includes("public health") || t.includes("travel") ? "🏥" : t.includes("genital") ? "🩺" : "📋";
}

function IsCustomModule(e) {
    return -1 === e.moduleId;
}

function FocusAreasSelector({focusAreas: e, onSelect: t}) {
    const [a, o] = s.useState(new Set), n = (e, s) => {
        var r;
        IsCustomModule(e) && e.children.length > 0 ? (r = s, o(e => {
            const t = new Set(e);
            return t.has(r) ? t.delete(r) : t.add(r), t;
        })) : e.moduleId > 0 && t(e.moduleId, e.bodyLocation ?? "");
    }, i = (e, t, s) => e.map(e => {
        const o = `${t} > ${e.name}`, c = IsCustomModule(e) && e.children.length > 0, d = a.has(o);
        return r.jsxs("div", {
            children: [ r.jsxs("button", {
                onClick: () => n(e, o),
                className: "w-full flex items-center gap-3 px-4 py-3 text-left transition-colors",
                style: {
                    paddingLeft: 16 * s + 16 + "px",
                    color: "var(--text-primary)",
                    background: "transparent"
                },
                onMouseEnter: e => {
                    e.currentTarget.style.background = "var(--bg-tertiary)";
                },
                onMouseLeave: e => {
                    e.currentTarget.style.background = "transparent";
                },
                children: [ c ? d ? r.jsx(u, {
                    size: 16,
                    style: {
                        color: "var(--accent-primary)"
                    }
                }) : r.jsx(l, {
                    size: 16,
                    style: {
                        color: "var(--text-secondary)"
                    }
                }) : r.jsx(l, {
                    size: 14,
                    style: {
                        color: "var(--accent-primary)"
                    }
                }), r.jsx("span", {
                    className: `flex-1 ${c ? "font-medium" : ""} text-sm`,
                    children: e.name
                }), e.fullName && r.jsx("span", {
                    className: "text-xs ml-2 truncate max-w-[200px]",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: e.fullName
                }) ]
            }), c && d && r.jsx("div", {
                className: "border-l ml-6",
                style: {
                    borderColor: "var(--border-color)"
                },
                children: i(e.children, o, s + 1)
            }) ]
        }, o);
    });
    return r.jsx("div", {
        className: "flex flex-col gap-3 p-4",
        children: e.map(e => {
            const t = e.name, s = IsCustomModule(e) && e.children.length > 0, o = a.has(t);
            return r.jsxs("div", {
                className: "rounded-xl overflow-hidden border",
                style: {
                    background: "var(--bg-secondary)",
                    borderColor: "var(--border-color)"
                },
                children: [ r.jsxs("button", {
                    onClick: () => n(e, t),
                    className: "w-full flex items-center gap-4 px-4 py-4 text-left transition-colors",
                    style: {
                        color: "var(--text-primary)"
                    },
                    onMouseEnter: e => {
                        e.currentTarget.style.background = "var(--bg-tertiary)";
                    },
                    onMouseLeave: e => {
                        e.currentTarget.style.background = "transparent";
                    },
                    children: [ r.jsx("span", {
                        className: "text-2xl flex-shrink-0",
                        children: resolveIconEmoji(e)
                    }), r.jsxs("div", {
                        className: "flex-1 min-w-0",
                        children: [ r.jsx("span", {
                            className: "font-semibold text-base",
                            children: e.name
                        }), e.fullName && r.jsx("p", {
                            className: "text-xs mt-0.5 truncate",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: e.fullName
                        }) ]
                    }), s ? o ? r.jsx(u, {
                        size: 20,
                        style: {
                            color: "var(--accent-primary)"
                        }
                    }) : r.jsx(l, {
                        size: 20,
                        style: {
                            color: "var(--text-secondary)"
                        }
                    }) : r.jsx(l, {
                        size: 20,
                        style: {
                            color: "var(--accent-primary)"
                        }
                    }) ]
                }), s && o && r.jsx("div", {
                    className: "border-t",
                    style: {
                        background: "var(--bg-primary)",
                        borderColor: "var(--border-color)"
                    },
                    children: i(e.children, t, 1)
                }) ]
            }, t);
        })
    });
}

function FindingSelectionPanel({moduleId: e, selectedFindings: t, onToggleFinding: a}) {
    const [o, i] = s.useState(!1), [c, d] = s.useState([]), [x, m] = s.useState(null), [h, p] = s.useState([]), [g, f] = s.useState(!1), [y, setCount] = s.useState(0);
    s.useEffect(() => {
        let cancelled = !1;
        (async () => {
            const cats = await readerServiceInstance.getFindingCategories(e);
            if (!cancelled) d(cats || []);
        })().catch(() => {});
        return () => { cancelled = !0; };
    }, [ e ]);
    s.useEffect(() => {
        let cancelled = !1;
        (async () => {
            let n = 0;
            for (const cat of c) {
                const findings = await readerServiceInstance.getCategoryFindings(e, cat.id);
                for (const fnd of findings || []) t.has(fnd.findingId) && n++;
            }
            if (!cancelled) setCount(n);
        })().catch(() => {});
        return () => { cancelled = !0; };
    }, [ c, e, t ]);
    const b = s.useCallback(async catId => {
        if (x === catId) return m(null), void p([]);
        f(!0), m(catId);
        const findings = await readerServiceInstance.getCategoryFindings(e, catId);
        p(findings || []), f(!1);
    }, [ x, e ]);
    return o ? r.jsxs("div", {
        className: "rounded-lg border overflow-hidden",
        style: {
            borderColor: "var(--border-color)",
            backgroundColor: "var(--bg-secondary)"
        },
        children: [ r.jsxs("div", {
            className: "flex items-center justify-between px-4 py-3",
            style: {
                borderBottom: "1px solid var(--border-color)"
            },
            children: [ r.jsxs("h3", {
                className: "text-sm font-semibold",
                style: {
                    color: "var(--text-primary)"
                },
                children: [ "Add Findings", y > 0 && r.jsx("span", {
                    className: "ml-2 px-2 py-0.5 rounded-full text-xs font-semibold",
                    style: {
                        backgroundColor: "var(--accent-primary)",
                        color: "#fff"
                    },
                    children: y
                }) ]
            }), r.jsx("button", {
                onClick: () => i(!1),
                className: "p-1 rounded transition-colors",
                style: {
                    color: "var(--text-secondary)"
                },
                children: r.jsx(n, {
                    size: 16
                })
            }) ]
        }), r.jsx("div", {
            className: "max-h-80 overflow-y-auto",
            children: c.map(e => {
                const s = x === e.id;
                return r.jsxs("div", {
                    children: [ r.jsxs("button", {
                        onClick: () => b(e.id),
                        className: "w-full flex items-center justify-between px-4 py-3 text-sm transition-colors",
                        style: {
                            color: "var(--text-primary)",
                            borderBottom: "1px solid var(--border-color)"
                        },
                        children: [ r.jsx("span", {
                            className: "font-medium",
                            children: e.name
                        }), s ? r.jsx(u, {
                            size: 16,
                            style: {
                                color: "var(--text-secondary)"
                            }
                        }) : r.jsx(l, {
                            size: 16,
                            style: {
                                color: "var(--text-secondary)"
                            }
                        }) ]
                    }), s && !g && r.jsx("div", {
                        className: "px-4 py-2",
                        style: {
                            backgroundColor: "var(--bg-primary)"
                        },
                        children: 0 === h.length ? r.jsx("p", {
                            className: "text-xs py-2",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: "No findings available"
                        }) : r.jsx("div", {
                            className: "flex flex-col gap-1",
                            children: h.map(e => {
                                const s = t.has(e.findingId);
                                return r.jsxs("label", {
                                    className: "flex items-center gap-3 py-2 px-2 rounded cursor-pointer text-sm transition-colors",
                                    style: {
                                        color: "var(--text-primary)",
                                        backgroundColor: s ? "color-mix(in srgb, var(--accent-primary) 10%, transparent)" : "transparent"
                                    },
                                    children: [ r.jsx("input", {
                                        type: "checkbox",
                                        checked: s,
                                        onChange: () => a(e.findingId),
                                        className: "w-4 h-4 rounded accent-[var(--accent-primary)] flex-shrink-0"
                                    }), r.jsx("span", {
                                        className: "leading-tight",
                                        children: e.name
                                    }) ]
                                }, e.findingId);
                            })
                        })
                    }) ]
                }, e.id);
            })
        }) ]
    }) : r.jsxs("button", {
        onClick: () => i(!0),
        className: "w-full flex items-center justify-center gap-2 py-3 px-4 rounded-lg border text-sm font-medium transition-colors",
        style: {
            borderColor: "var(--border-color)",
            backgroundColor: "var(--bg-secondary)",
            color: "var(--accent-primary)"
        },
        children: [ r.jsx(v, {
            size: 16
        }), "Add Findings", y > 0 && r.jsx("span", {
            className: "ml-1 px-2 py-0.5 rounded-full text-xs font-semibold",
            style: {
                backgroundColor: "var(--accent-primary)",
                color: "#fff"
            },
            children: y
        }) ]
    });
}

function VisualDxQuestionnaire({moduleId: e, moduleConfig: t, previousFindings: a, onSubmit: o, onBack: n}) {
    const [l, i] = s.useState(new Set), [c, d] = s.useState(new Set), [u, x] = s.useState({}), [m, h] = s.useState(new Set), [p, g] = s.useState(new Set), [y, b] = s.useState({}), [v, j] = s.useState(new Set), w = s.useMemo(() => {
        const e = new Set, s = t => {
            for (const s of t) if (e.add(s.findingId), s.childIcons) for (const t of s.childIcons) e.add(t.findingId);
        };
        s(t.visualFindingIconImageList), s(t.distributionFindingIconImageList);
        for (const r of t.keyQuestionList) for (const t of r.findings) e.add(t.findingId);
        return Array.from(e);
    }, [ t ]);
    s.useEffect(() => {
        let cancelled = !1;
        (async () => {
            const names = {};
            for (const fid of w) names[fid] = await readerServiceInstance.getFindingName(fid);
            if (!cancelled) b(names);
        })().catch(() => {});
        return () => { cancelled = !0; };
    }, [ w ]);
    const N = s.useCallback((e, t) => {
        e(e => {
            const s = new Set(e);
            return s.has(t) ? s.delete(t) : s.add(t), s;
        });
    }, []), C = s.useCallback(e => {
        N(i, e.findingId), e.childIcons && e.childIcons.length > 0 && g(t => {
            const s = new Set(t);
            return s.has(e.findingId) ? s.delete(e.findingId) : s.add(e.findingId), s;
        });
    }, [ N ]), k = s.useCallback(e => N(d, e), [ N ]), S = s.useCallback(e => N(h, e), [ N ]), I = s.useCallback(e => {
        j(t => {
            const s = new Set(t);
            return s.has(e) ? s.delete(e) : s.add(e), s;
        });
    }, []), D = s.useCallback((e, t) => {
        x(s => ({
            ...s,
            [e]: t
        }));
    }, []), L = l.size > 0, E = s.useCallback(() => {
        const e = [ ...l, ...c, ...Object.values(u), ...m, ...v ];
        o(e);
    }, [ l, c, u, m, v, o ]), T = t.distributionFindingIconImageList.length > 0;
    return r.jsxs("div", {
        className: "flex flex-col gap-6 p-4",
        style: {
            color: "var(--text-primary)"
        },
        children: [ r.jsxs("button", {
            onClick: n,
            className: "flex items-center gap-1.5 text-sm font-medium self-start transition-colors",
            style: {
                color: "var(--accent-primary)"
            },
            children: [ r.jsx(f, {
                className: "h-4 w-4 rotate-180"
            }), "Back" ]
        }), r.jsxs("section", {
            children: [ r.jsx("h2", {
                className: "text-lg font-semibold mb-3",
                children: "Lesion Type"
            }), r.jsx(FindingsTreePanel, {
                icons: t.visualFindingIconImageList,
                selectedIds: l,
                expandedIds: p,
                findingNames: y,
                onToggle: C,
                onToggleChild: e => N(i, e)
            }) ]
        }), T && r.jsxs("section", {
            children: [ r.jsx("h2", {
                className: "text-lg font-semibold mb-3",
                children: "Distribution"
            }), r.jsx(FindingsTreePanel, {
                icons: t.distributionFindingIconImageList,
                selectedIds: c,
                expandedIds: p,
                findingNames: y,
                onToggle: e => k(e.findingId),
                onToggleChild: k
            }) ]
        }), t.keyQuestionList.length > 0 && r.jsxs("section", {
            className: "flex flex-col gap-4",
            children: [ r.jsx("h2", {
                className: "text-lg font-semibold",
                children: "Key Questions"
            }), t.keyQuestionList.map(e => r.jsx(DxQuizQuestion, {
                question: e,
                findingNames: y,
                radioAnswers: u,
                checkboxAnswers: m,
                onRadioChange: D,
                onCheckboxToggle: S
            }, e.title)) ]
        }), r.jsx("section", {
            children: r.jsx(FindingSelectionPanel, {
                moduleId: e,
                selectedFindings: v,
                onToggleFinding: I
            })
        }), r.jsxs("button", {
            onClick: E,
            disabled: !L,
            className: "mt-2 w-full py-3 px-4 rounded-lg font-semibold text-white text-base transition-opacity flex items-center justify-center gap-2",
            style: {
                backgroundColor: "var(--accent-primary)",
                opacity: L ? 1 : .4,
                cursor: L ? "pointer" : "not-allowed"
            },
            children: [ "Get Diagnosis Results", r.jsx(f, {
                className: "h-5 w-5"
            }) ]
        }) ]
    });
}

function FindingsTreePanel({icons: e, selectedIds: t, expandedIds: s, findingNames: a, onToggle: o, onToggleChild: n}) {
    return r.jsx("div", {
        className: "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3",
        children: e.map(e => r.jsxs(j.Fragment, {
            children: [ r.jsx(FindingTreeNode, {
                icon: e,
                isSelected: t.has(e.findingId),
                isExpanded: s.has(e.findingId),
                name: a[e.findingId] || `Finding ${e.findingId}`,
                hasChildren: !!e.childIcons && e.childIcons.length > 0,
                onToggle: () => o(e)
            }), e.childIcons && e.childIcons.length > 0 && s.has(e.findingId) && r.jsx("div", {
                className: "col-span-full grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 pl-4 pb-2",
                children: e.childIcons.map(e => r.jsx(FindingTreeNode, {
                    icon: e,
                    isSelected: t.has(e.findingId),
                    isExpanded: !1,
                    name: a[e.findingId] || `Finding ${e.findingId}`,
                    hasChildren: !1,
                    onToggle: () => n(e.findingId)
                }, e.findingId))
            }) ]
        }, e.findingId))
    });
}

function FindingTreeNode({icon: e, isSelected: t, isExpanded: a, name: o, hasChildren: n, onToggle: i}) {
    const [c, d] = s.useState(!1), [x, m] = s.useState(null), h = t ? e.mouseoverImageName : e.imageName;
    return s.useEffect(() => {
        let e = !1;
        return visualdxDataCache.getIconUrl(h).then(t => {
            e || m(t);
        }), () => {
            e = !0;
        };
    }, [ h ]), r.jsxs("button", {
        onClick: i,
        className: "flex flex-col items-center gap-2 p-3 rounded-lg border-2 transition-all text-center",
        style: {
            backgroundColor: t ? "var(--accent-primary)" : "var(--bg-secondary)",
            borderColor: t ? "var(--accent-primary)" : "var(--border-color)",
            color: t ? "#fff" : "var(--text-primary)"
        },
        children: [ x && !c ? r.jsx("img", {
            src: x,
            alt: o,
            className: "h-12 w-12 object-contain",
            onError: () => d(!0)
        }) : r.jsx("div", {
            className: "h-12 w-12 flex items-center justify-center rounded text-xs font-medium",
            style: {
                backgroundColor: "var(--bg-primary)",
                color: "var(--text-secondary)"
            },
            children: o.slice(0, 3)
        }), r.jsx("span", {
            className: "text-xs font-medium leading-tight",
            children: o
        }), n && r.jsxs("span", {
            className: "flex items-center gap-0.5 text-[10px]",
            style: {
                color: t ? "#fff" : "var(--text-secondary)"
            },
            children: [ a ? r.jsx(u, {
                className: "h-3 w-3"
            }) : r.jsx(l, {
                className: "h-3 w-3"
            }), "subtypes" ]
        }) ]
    });
}

function DxQuizQuestion({question: e, findingNames: t, radioAnswers: s, checkboxAnswers: a, onRadioChange: o, onCheckboxToggle: n}) {
    const l = "radiogroup" === e.type;
    return r.jsxs("div", {
        className: "rounded-lg p-4 border",
        style: {
            backgroundColor: "var(--bg-secondary)",
            borderColor: "var(--border-color)"
        },
        children: [ r.jsx("h3", {
            className: "text-sm font-semibold mb-3",
            children: e.title
        }), r.jsx("div", {
            className: "flex flex-col gap-2",
            children: e.findings.map(i => {
                const c = t[i.findingId] || `Finding ${i.findingId}`, d = l ? s[e.title] === i.findingId : a.has(i.findingId);
                return r.jsxs("label", {
                    className: "flex items-center gap-2.5 cursor-pointer text-sm py-1",
                    style: {
                        color: "var(--text-primary)"
                    },
                    children: [ r.jsx("input", {
                        type: l ? "radio" : "checkbox",
                        name: l ? e.title : void 0,
                        checked: d,
                        onChange: () => l ? o(e.title, i.findingId) : n(i.findingId),
                        className: "accent-[var(--accent-primary)] h-4 w-4 shrink-0"
                    }), c ]
                }, i.findingId);
            })
        }) ]
    });
}

const ANSWER_CHOICE_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

function VisualDxSearchScreen({onSelectDiagnosis: e, onBack: t}) {
    const [l, i] = s.useState("search"), [c, d] = s.useState(""), [u, x] = s.useState([]), [m, h] = s.useState(!1), [p, g] = s.useState([]), [f, y] = s.useState(!1), b = s.useRef(null), v = s.useRef(), j = s.useRef({}), N = s.useRef(null);
    s.useEffect(() => {
        b.current?.focus();
    }, []), s.useEffect(() => {
        if (p.length > 0) return;
        y(!0);
        readerServiceInstance.getAllDiagnoses().then(rows => { g(rows || []), y(!1); }).catch(() => y(!1));
    }, []);
    const C = s.useMemo(() => {
        const e = {};
        for (const t of ANSWER_CHOICE_LETTERS) e[t] = [];
        e["#"] = [];
        for (const t of p) {
            const s = t.name.charAt(0).toUpperCase();
            ANSWER_CHOICE_LETTERS.includes(s) ? e[s].push(t) : e["#"].push(t);
        }
        return e;
    }, [ p ]), k = s.useCallback(e => {
        if (v.current && clearTimeout(v.current), !e.trim()) return x([]), void h(!1);
        h(!0), v.current = setTimeout(async () => {
            const t = await readerServiceInstance.searchDiagnoses(e), s = await readerServiceInstance.searchContent(e), r = new Set, a = [];
            for (const e of t || []) r.has(e.id) || (r.add(e.id), a.push(e));
            for (const e of s || []) r.has(e.id) || (r.add(e.id), a.push(e));
            x(a), h(!1);
        }, 300);
    }, []);
    return r.jsxs("div", {
        className: "flex flex-col h-screen",
        style: {
            background: "var(--bg-primary)"
        },
        children: [ r.jsxs("div", {
            className: "flex items-center gap-4 px-4 py-3 border-b flex-shrink-0",
            style: {
                background: "var(--accent-primary)",
                borderColor: "var(--border-color)",
                color: "white"
            },
            children: [ r.jsx("button", {
                onClick: t,
                className: "p-2 rounded hover:bg-white/10 transition-colors",
                children: r.jsx(a, {
                    size: 24
                })
            }), r.jsx("h1", {
                className: "text-lg font-semibold flex-1",
                children: "Search VisualDX"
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
                    ref: b,
                    type: "text",
                    placeholder: "Search conditions...",
                    value: c,
                    onChange: e => {
                        return t = e.target.value, d(t), void k(t);
                        var t;
                    },
                    onFocus: () => i("search"),
                    className: "flex-1 bg-transparent outline-none",
                    style: {
                        color: "var(--text-primary)"
                    }
                }), c && r.jsx("button", {
                    onClick: () => {
                        d(""), x([]), b.current?.focus();
                    },
                    className: "p-1 rounded hover:opacity-70 transition-opacity",
                    children: r.jsx(n, {
                        size: 18,
                        style: {
                            color: "var(--text-secondary)"
                        }
                    })
                }) ]
            })
        }), r.jsxs("div", {
            className: "flex border-b flex-shrink-0",
            style: {
                borderColor: "var(--border-color)",
                background: "var(--bg-secondary)"
            },
            children: [ r.jsxs("button", {
                onClick: () => i("search"),
                className: "flex-1 flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium transition-colors",
                style: {
                    color: "search" === l ? "var(--accent-primary)" : "var(--text-secondary)",
                    borderBottom: "search" === l ? "2px solid var(--accent-primary)" : "2px solid transparent"
                },
                children: [ r.jsx(o, {
                    size: 16
                }), "Search" ]
            }), r.jsxs("button", {
                onClick: () => i("browse"),
                className: "flex-1 flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium transition-colors",
                style: {
                    color: "browse" === l ? "var(--accent-primary)" : "var(--text-secondary)",
                    borderBottom: "browse" === l ? "2px solid var(--accent-primary)" : "2px solid transparent"
                },
                children: [ r.jsx(w, {
                    size: 16
                }), "Browse A-Z" ]
            }) ]
        }), r.jsx("div", {
            className: "flex-1 overflow-hidden",
            children: "search" === l ? r.jsxs("div", {
                className: "h-full overflow-y-auto",
                children: [ m && r.jsx("div", {
                    className: "px-4 py-8 text-center",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: "Searching..."
                }), !m && c && 0 === u.length && r.jsxs("div", {
                    className: "px-4 py-8 text-center",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: [ "No results found for “", c, "”" ]
                }), !m && !c && r.jsxs("div", {
                    className: "flex flex-col items-center justify-center h-full gap-3",
                    style: {
                        color: "var(--text-secondary)"
                    },
                    children: [ r.jsx(o, {
                        size: 48,
                        strokeWidth: 1
                    }), r.jsx("p", {
                        children: "Type to search conditions"
                    }) ]
                }), u.length > 0 && r.jsx("div", {
                    className: "divide-y",
                    style: {
                        borderColor: "var(--border-color)"
                    },
                    children: u.map((t, s) => r.jsxs("button", {
                        onClick: () => (async t => {
                            let s = t.moduleId;
                            if (!s) {
                                const e = p.find(e => e.id === t.id);
                                if (e) s = e.defaultModule; else {
                                    const all = await readerServiceInstance.getAllDiagnoses();
                                    const e = (all || []).find(e => e.id === t.id);
                                    s = e?.defaultModule ?? 0;
                                }
                            }
                            e(t.id, s, t.name);
                        })(t),
                        className: "w-full flex flex-col px-4 py-3 text-left transition-colors",
                        style: {
                            background: "transparent"
                        },
                        onMouseEnter: e => {
                            e.currentTarget.style.background = "var(--bg-secondary)";
                        },
                        onMouseLeave: e => {
                            e.currentTarget.style.background = "transparent";
                        },
                        children: [ r.jsx("span", {
                            className: "font-medium",
                            style: {
                                color: "var(--text-primary)"
                            },
                            children: t.name
                        }), t.subText && r.jsx("span", {
                            className: "text-sm mt-0.5 line-clamp-2",
                            style: {
                                color: "var(--text-secondary)"
                            },
                            children: t.subText
                        }) ]
                    }, `${t.id}-${s}`))
                }) ]
            }) : r.jsxs("div", {
                className: "h-full flex",
                children: [ r.jsx("div", {
                    ref: N,
                    className: "flex-1 overflow-y-auto",
                    children: f ? r.jsx("div", {
                        className: "px-4 py-8 text-center",
                        style: {
                            color: "var(--text-secondary)"
                        },
                        children: "Loading conditions..."
                    }) : ANSWER_CHOICE_LETTERS.map(t => {
                        const s = C[t];
                        return s && 0 !== s.length ? r.jsxs("div", {
                            ref: e => {
                                j.current[t] = e;
                            },
                            children: [ r.jsx("div", {
                                className: "sticky top-0 px-4 py-1.5 text-sm font-bold z-10",
                                style: {
                                    background: "var(--bg-tertiary)",
                                    color: "var(--accent-primary)",
                                    borderBottom: "1px solid var(--border-color)"
                                },
                                children: t
                            }), r.jsx("div", {
                                className: "divide-y",
                                style: {
                                    borderColor: "var(--border-color)"
                                },
                                children: s.map(t => r.jsx("button", {
                                    onClick: () => (t => {
                                        e(t.id, t.defaultModule, t.name);
                                    })(t),
                                    className: "w-full px-4 py-3 text-left transition-colors",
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
                                    children: t.name
                                }, t.id))
                            }) ]
                        }, t) : null;
                    })
                }), r.jsx("div", {
                    className: "flex flex-col items-center justify-center py-1 px-1 flex-shrink-0 overflow-y-auto",
                    style: {
                        background: "var(--bg-secondary)",
                        borderLeft: "1px solid var(--border-color)"
                    },
                    children: ANSWER_CHOICE_LETTERS.map(e => {
                        const t = (C[e]?.length ?? 0) > 0;
                        return r.jsx("button", {
                            onClick: () => (e => {
                                const t = j.current[e];
                                t && N.current && t.scrollIntoView({
                                    behavior: "smooth",
                                    block: "start"
                                });
                            })(e),
                            disabled: !t,
                            className: "text-xs font-semibold w-6 h-5 flex items-center justify-center rounded transition-colors",
                            style: {
                                color: t ? "var(--accent-primary)" : "var(--text-secondary)",
                                opacity: t ? 1 : .3
                            },
                            onMouseEnter: e => {
                                t && (e.currentTarget.style.background = "var(--bg-tertiary)");
                            },
                            onMouseLeave: e => {
                                e.currentTarget.style.background = "transparent";
                            },
                            children: e
                        }, e);
                    })
                }) ]
            })
        }) ]
    });
}

const VISUALDX_STEP_LABELS = {
    focus: "Focus Area",
    body: "Body Location",
    lesion: "Lesion & Findings",
    results: "Differential",
    detail: "Condition",
    search: "Search"
}, ze = [ "focus", "body", "lesion", "results", "detail" ];

async function Be(e) {
    const t = await readVisualDxFile(VISUALDX_CORE_ID, e);
    if (!t) return null;
    try {
        let e = (new TextDecoder).decode(t);
        e = e.replace(/^\uFEFF/, "").replace(/\0+$/, "").trim(), e = e.replace(/^\s*(?:var|let|const)\s+\w+\s*=\s*/, "").replace(/;\s*$/, "").trim();
        try {
            return JSON.parse(e);
        } catch {
            return JSON.parse(function(e) {
                return e.replace(/,\s*([}\]])/g, "$1");
            }(e));
        }
    } catch (s) {
        return console.error(`[VisualDX] Failed to parse config: ${e}`, s, "First 200 chars:", (new TextDecoder).decode(t).slice(0, 200)), 
        null;
    }
}

function VisualDxWorkflowScreen({onBack: e}) {
    const [t, n] = s.useState("focus"), [l, i] = s.useState(null), [c, d] = s.useState("bl_adultMale"), [u, x] = s.useState([]), [m, h] = s.useState(null), [p, g] = s.useState(""), [f, y] = s.useState(!0), [b, v] = s.useState(null), [w, N] = s.useState(null), [C, k] = s.useState(null), [S, I] = s.useState([]);
    s.useEffect(() => {
        let e = !1;
        return async function() {
            try {
                const t = await Be("focusAreaList.json");
                if (e) return;
                // Phase 2 content-db: Rust pool registers the DB files directly;
                // no bytes are read into the renderer any more.
                await readerServiceInstance.initialize(
                    { path: `${VISUALDX_CORE_ID}/VisualDX.db`, resourceId: VISUALDX_CORE_ID },
                    { path: `${VISUALDX_CORE_ID}/fcontentsearch.db`, resourceId: VISUALDX_CORE_ID }
                );
                if (e) return;
                const a = new Map;
                visualdxDataCache.initialize(a, VISUALDX_CORE_ID), t && I(t), y(!1);
            } catch (t) {
                if (e) return;
                v(t instanceof Error ? t.message : "Failed to load VisualDX resources"), y(!1);
            }
        }(), () => {
            e = !0;
        };
    }, []);
    const D = s.useCallback(async e => Be(`modules/${e}.json`), []), L = s.useCallback(async e => Be(`BodyLocation/${e}/info.js`), []), E = s.useCallback(async (e, t) => {
        i(e), x([]);
        const s = await D(e);
        if (N(s), t) {
            d(t);
            const e = await L(t);
            k(e), n("body");
        } else k(null), n("lesion");
    }, [ D, L ]), T = s.useCallback(e => {
        x(t => [ ...t, ...e ]), n("lesion");
    }, []), R = s.useCallback(e => {
        x(t => [ ...t, ...e ]), n("results");
    }, []), M = s.useCallback((e, t) => {
        h(e), g(t), n("detail");
    }, []), A = s.useCallback(async (e, t, s) => {
        const r = await readerServiceInstance.getDiagnosesModulesId(e, t);
        r && (h(r), g(s), n("detail"));
    }, []), F = s.useCallback(() => {
        if ("search" === t) return void n("focus");
        const s = ze.indexOf(t);
        s <= 0 ? e() : n(ze[s - 1]);
    }, [ t, e ]), B = s.useCallback(() => {
        n("search");
    }, []), O = "search" === t ? [ "search" ] : ze.slice(0, ze.indexOf(t) + 1);
    return f ? null : b ? r.jsxs("div", {
        className: "flex flex-col items-center justify-center h-full gap-3 px-6 text-center",
        style: {
            backgroundColor: "var(--bg-primary)",
            color: "var(--text-primary)"
        },
        children: [ r.jsx("p", {
            className: "text-sm font-medium",
            style: {
                color: "var(--error-color, #ef4444)"
            },
            children: b
        }), r.jsx("button", {
            onClick: e,
            className: "text-sm underline",
            style: {
                color: "var(--text-secondary)"
            },
            children: "Go back"
        }) ]
    }) : r.jsxs("div", {
        className: "flex flex-col h-full",
        style: {
            backgroundColor: "var(--bg-primary)",
            color: "var(--text-primary)"
        },
        children: [ r.jsxs("div", {
            className: "flex items-center gap-2 shrink-0",
            style: {
                backgroundColor: "var(--bg-primary)",
                borderBottom: "1px solid var(--border-color)",
                padding: "10px 16px",
                minHeight: "52px"
            },
            children: [ r.jsx("button", {
                onClick: F,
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
            }), r.jsx("h1", {
                className: "flex-1 font-semibold truncate",
                style: {
                    fontSize: "16px",
                    color: "var(--text-primary)"
                },
                children: "VisualDX"
            }), r.jsx("button", {
                onClick: B,
                className: "flex items-center justify-center shrink-0 rounded-lg transition-colors",
                style: {
                    width: "36px",
                    height: "36px",
                    color: "var(--text-secondary)"
                },
                "aria-label": "Search",
                children: r.jsx(o, {
                    size: 20
                })
            }) ]
        }), r.jsx("div", {
            className: "flex items-center gap-1 shrink-0 overflow-x-auto text-xs px-4 py-2",
            style: {
                backgroundColor: "var(--bg-secondary)",
                borderBottom: "1px solid var(--border-color)",
                color: "var(--text-secondary)"
            },
            children: O.map((e, s) => r.jsxs(j.Fragment, {
                children: [ s > 0 && r.jsx("span", {
                    className: "mx-1 opacity-50",
                    children: "›"
                }), r.jsx("span", {
                    className: "whitespace-nowrap",
                    style: {
                        color: e === t ? "var(--text-primary)" : "var(--text-secondary)",
                        fontWeight: e === t ? 600 : 400
                    },
                    children: VISUALDX_STEP_LABELS[e]
                }) ]
            }, e))
        }), r.jsxs("div", {
            className: "flex-1 overflow-y-auto select-text",
            style: {
                backgroundColor: "var(--bg-primary)"
            },
            children: [ "focus" === t && r.jsx(FocusAreasSelector, {
                focusAreas: S,
                onSelect: E
            }), "body" === t && C && r.jsx(VisualDxBodyLocationsScreen, {
                bodyLocationConfig: C,
                bodyLocationType: c,
                onNext: T,
                onBack: F
            }), "lesion" === t && w && null !== l && r.jsx(VisualDxQuestionnaire, {
                moduleId: l,
                moduleConfig: w,
                previousFindings: u,
                onSubmit: R,
                onBack: F
            }), "results" === t && null !== l && r.jsx(VisualDxFindingsScreen, {
                moduleId: l,
                findings: [ ...new Set(u) ],
                onSelectDiagnosis: M,
                onBack: F
            }), "detail" === t && null !== m && r.jsx(DifferentialDiagnosisScreen, {
                diagnosesModulesId: m,
                title: p,
                onBack: F
            }), "search" === t && r.jsx(VisualDxSearchScreen, {
                onSelectDiagnosis: A,
                onBack: F
            }) ]
        }) ]
    });
}

export { VisualDxWorkflowScreen };
