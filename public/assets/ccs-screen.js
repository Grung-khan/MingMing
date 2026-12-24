// ----------------------------------------------------------------
// ccs-screen.js — CCS home tab (bank list + case catalog + runner)
// ----------------------------------------------------------------
// Dedicated tab for Step 3 CCS clinical case simulations.
// Mirrors other home-tab catalogs: discover imported CCS banks,
// list cases, open the native EMR workspace, persist progress.
//
// Exports: default (CCSScreen)
// Imports: vendor.js, index.js (unifiedDatabaseService, LS_KEYS, ... via modules),
//          ccs-engine.js, ccs-case-view.js, ccs-progress.js, toast.js, logger.js
// ----------------------------------------------------------------

import { r as React, b as jsxRuntime, X as XIcon, aX as ArrowLeftIcon, bi as SearchIcon, b0 as ClockIcon, ba as PlayIcon, aZ as TrashIcon, aK as BrainIcon, an as ChevronDownIcon } from "./vendor.js";
import { NAV_MODES } from "./screen-modes.js";
import { toastApi } from "./toast.js";
import { logger } from "./logger.js";
import { safeLocalStorage as at } from "./helpers.js";
import { unifiedDatabaseService as db } from "./settings-config.js";
import createCCSEngine, { LOCATIONS } from "./ccs-engine.js";
import CaseWorkspace, { IntakeModals, FormattedText } from "./ccs-case-view.js";
import { createCCSProgress } from "./ccs-progress.js";

function ensureCcsStyles() {
    if (typeof document === "undefined") return;
    const id = "ccs-screen-styles";
    if (document.getElementById(id)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = new URL("./ccs.css", import.meta.url).toString();
    document.head.appendChild(link);
}
ensureCcsStyles();

const jsx = jsxRuntime.jsx;
const jsxs = jsxRuntime.jsxs;

function asArray(v) { return Array.isArray(v) ? v : []; }

function readLocalResources() {
    try {
        const raw = at.getItem("local_resources");
        const list = typeof raw === "string" ? JSON.parse(raw) : raw;
        return asArray(list);
    } catch (_) { return []; }
}

function isCCSResource(r) {
    if (!r || typeof r !== "object") return false;
    const t = String(r.type || r.dbType || "").toLowerCase();
    const a = String(r.adapterKey || r.manifest?.adapter || "").toLowerCase();
    const mt = String(r.manifest?.type || "").toLowerCase();
    return t === "ccs" || a === "ccs" || mt === "ccs" || String(r.category || "").toLowerCase() === "ccs-cases";
}

function titleForResource(r) {
    return r?.manifest?.displayName || r?.displayName || r?.name || r?.id || "CCS Bank";
}

function caseTitle(c) {
    const n = c?.patient_name || c?.patientName || c?.pt?.[0];
    return n ? String(n) : `Case ${c?.rank ?? c?.id ?? ""}`;
}

function caseVignette(c) {
    return String(c?.vignette || c?.vig || "").trim();
}

function systemLabel(c) { return String(c?.system || c?.sys || "General"); }
function locationLabel(c) {
    const loc = String(c?.location || c?.loc || "");
    return LOCATIONS[loc] || (loc === "ed" ? "Emergency Dept" : loc === "office" ? "Office" : loc || "—");
}

function yieldBadge(rank) {
    const n = Number(rank) || 999;
    if (n <= 25) return { text: "Must-know", stars: "★★★", cls: "is-high" };
    if (n <= 80) return { text: "High-yield", stars: "★★", cls: "is-mid" };
    return { text: "Good to know", stars: "★", cls: "is-low" };
}

function normalizeCaseSummary(c) {
    if (!c || typeof c !== "object") return null;
    return {
        id: String(c.id || ""),
        rank: Number(c.rank) || 0,
        system: systemLabel(c),
        location: String(c.location || c.loc || ""),
        locationLabel: locationLabel(c),
        patientName: caseTitle(c),
        vignette: caseVignette(c),
        durationMinutes: Number(c.duration_minutes || c.durationMinutes) || 0,
        startMinutes: Number(c.start_minutes || c.startMinutes || c.st) || 0,
    };
}

async function ensureRegistered(resource) {
    const id = resource?.id || resource?.name;
    if (!id) return null;
    try {
        const existing = typeof db.getDatabase === "function" ? db.getDatabase(String(id)) : null;
        if (existing) return String(id);
    } catch (_) {}
    try {
        if (typeof db.registerLocalDatabase === "function") {
            await db.registerLocalDatabase(String(id));
            return String(id);
        }
    } catch (err) {
        logger.warn("CCS: registerLocalDatabase failed", { id, error: String(err) }, "CCS");
    }
    return String(id);
}

function useDebounced(value, ms) {
    const [v, setV] = React.useState(value);
    React.useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
    return v;
}

export default function CCSScreen({ onBack, onNavigateToResources, onChromeHiddenChange }) {
    const [loading, setLoading] = React.useState(true);
    const [error, setError] = React.useState("");
    const [banks, setBanks] = React.useState([]);
    const [bankId, setBankId] = React.useState("");
    const [meta, setMeta] = React.useState(null);
    const [cases, setCases] = React.useState([]);
    const [systems, setSystems] = React.useState([]);
    const [q, setQ] = React.useState("");
    const [systemFilter, setSystemFilter] = React.useState("");
    const [locFilter, setLocFilter] = React.useState("");
    const [mode, setMode] = React.useState("practice");
    const [duration, setDuration] = React.useState(0);
    const [selected, setSelected] = React.useState(null); // {caseObj, orders, engine}
    const [starting, setStarting] = React.useState(false);
    const [activeResume, setActiveResume] = React.useState(null);

    const bank = React.useMemo(() => banks.find(b => b.id === bankId) || null, [banks, bankId]);
    const progress = React.useMemo(() => (bankId ? createCCSProgress(bankId) : null), [bankId]);

    React.useEffect(() => {
        let alive = true;
        (async () => {
            setLoading(true); setError("");
            try {
                const all = readLocalResources().filter(isCCSResource);
                const out = [];
                for (const r of all) {
                    const id = await ensureRegistered(r);
                    if (id) out.push({ id, resource: r, title: titleForResource(r) });
                }
                if (!alive) return;
                setBanks(out);
                setBankId(prev => (out.some(b => b.id === prev) ? prev : (out[0]?.id || "")));
            } catch (e) {
                if (alive) setError(String(e?.message || e || "Failed to load CCS banks"));
            } finally { if (alive) setLoading(false); }
        })();
        return () => { alive = false; };
    }, []);

    const refreshResume = React.useCallback(() => {
        if (!progress) { setActiveResume(null); return; }
        setActiveResume(progress.getActive());
    }, [progress]);

    React.useEffect(() => { refreshResume(); }, [refreshResume]);

    React.useEffect(() => {
        if (!bankId) { setCases([]); setSystems([]); setMeta(null); return; }
        let alive = true;
        (async () => {
            setLoading(true); setError("");
            try {
                const [m, list, sys] = await Promise.all([
                    db.getCCSMetadata ? db.getCCSMetadata(bankId) : db.getMetadata(bankId),
                    db.getCCSCases(bankId, {}),
                    db.getCCSSystems(bankId).catch(() => [])
                ]);
                if (!alive) return;
                setMeta(m || null);
                setSystems(asArray(sys));
                setCases(asArray(list?.cases || list).map(normalizeCaseSummary).filter(Boolean));
            } catch (e) {
                if (alive) { setError(String(e?.message || e || "Failed to load cases")); setCases([]); }
            } finally { if (alive) setLoading(false); }
        })();
        return () => { alive = false; };
    }, [bankId]);

    const dq = useDebounced(q, 180);
    const filtered = React.useMemo(() => {
        const needle = String(dq || "").trim().toLowerCase();
        return cases.filter(c => {
            if (systemFilter && c.system !== systemFilter) return false;
            if (locFilter && c.location !== locFilter) return false;
            if (!needle) return true;
            return `${c.patientName} ${c.system} ${c.vignette} ${c.rank}`.toLowerCase().includes(needle);
        });
    }, [cases, dq, systemFilter, locFilter]);

    const onOpenCase = React.useCallback(async (summary, resumeSnapshot = null) => {
        if (!bankId || !summary?.id) return;
        setStarting(true); setError("");
        try {
            const [full, ordersPayload] = await Promise.all([
                db.getCCSCase(bankId, summary.id),
                db.getCCSOrders(bankId)
            ]);
            const orders = ordersPayload?.orders || ordersPayload || {};
            const engine = createCCSEngine({ cases: [full], orders });
            setSelected({ caseObj: full, orders, engine, resumeSnapshot, durationMinutes: resumeSnapshot?.durationMinutes ?? duration, learningMode: resumeSnapshot?.learningMode ?? mode });
            onChromeHiddenChange && onChromeHiddenChange(true);
        } catch (e) {
            logger.error("CCS: failed to open case", e, "CCS");
            toastApi.error(String(e?.message || e || "Could not open case"));
        } finally { setStarting(false); }
    }, [bankId, duration, mode, onChromeHiddenChange]);

    const closeCase = React.useCallback(() => {
        setSelected(null);
        onChromeHiddenChange && onChromeHiddenChange(false);
        refreshResume();
    }, [onChromeHiddenChange, refreshResume]);

    const handleFinish = React.useCallback(({ caseId, score, dxOk, review, learningMode: lm, hints }) => {
        if (progress && caseId) {
            progress.recordAttempt({ caseId, score: score?.total ?? score, dxOk, review, mode: lm, learningMode: lm, hints: hints || 0, at: Date.now() });
            progress.clearActive();
        }
        refreshResume();
    }, [progress, refreshResume]);

    const handleSaveActive = React.useCallback((snapshot) => {
        if (progress) progress.saveActive(snapshot);
    }, [progress]);
    const handleClearActive = React.useCallback(() => {
        if (progress) progress.clearActive();
        refreshResume();
    }, [progress, refreshResume]);

    if (selected?.caseObj && selected?.engine) {
        return jsx("div", { className: "ccs-root ccs-root-session", children:
            jsxs("div", { className: "ccs-session-shell", children: [
                jsx(CaseWorkspace, {
                    engine: selected.engine,
                    caseObj: selected.caseObj,
                    restoreSnapshot: selected.resumeSnapshot || null,
                    durationMinutes: selected.durationMinutes,
                    learningMode: selected.learningMode,
                    isExamRun: false,
                    onSaveActive: handleSaveActive,
                    onClearActive: handleClearActive,
                    onFinish: (payload) => { handleFinish({ ...payload, caseId: selected.caseObj.id, learningMode: selected.learningMode }); },
                    onExitPractice: closeCase,
                    onExitExamToDashboard: closeCase
                }),
                jsx("div", { className: "ccs-session-topbar", children:
                    jsx("button", { type: "button", className: "ccs-btn ccs-btn-ghost", onClick: () => { if (window.confirm("Leave this case? Your in-progress state is saved.")) closeCase(); }, children: [jsx(ArrowLeftIcon,{size:14}), " Case list"] })
                })
            ] })
        });
    }

    return jsxs("div", { className: "ccs-root", children: [
        jsxs("div", { className: "ccs-header", children: [
            jsxs("div", { className: "ccs-header-left", children: [
                jsx("button", { type: "button", className: "ccs-icon-btn", onClick: onBack, "aria-label": "Back", children: jsx(ArrowLeftIcon, { size: 18 }) }),
                jsxs("div", { children: [
                    jsx("div", { className: "ccs-eyebrow", children: "Step 3" }),
                    jsx("h1", { className: "ccs-title", children: "Clinical Case Simulations" }),
                    jsx("p", { className: "ccs-sub", children: bank ? `${bank.title} · ${cases.length} cases` : "Import a CCS case bank to begin." })
                ] })
            ] }),
            banks.length > 1 ? jsx("label", { className: "ccs-bank-picker", children: [
                jsx("span", { className: "ccs-muted ccs-small", children: "Case bank" }),
                jsx("select", { className: "ccs-select", value: bankId, onChange: e => setBankId(e.target.value), children: banks.map(b => jsx("option", { value: b.id, children: b.title }, b.id)) })
            ] }) : null
        ] }),

        error ? jsx("div", { className: "ccs-error", role: "alert", children: String(error) }) : null,

        !loading && banks.length === 0 ? jsxs("div", { className: "ccs-empty", children: [
            jsx("div", { className: "ccs-empty-icon", children: jsx(BrainIcon, { size: 28 }) }),
            jsx("h2", { children: "No CCS case bank installed" }),
            jsx("p", { children: "Import a CCS .zip (a folder containing manifest.json + ccs.db) from Resources." }),
            jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", onClick: onNavigateToResources, children: "Open Resources" })
        ] }) : null,

        banks.length > 0 ? jsxs(React.Fragment, { children: [
            jsxs("div", { className: "ccs-toolbar", children: [
                jsxs("label", { className: "ccs-search", children: [
                    jsx(SearchIcon, { size: 15, "aria-hidden": "true" }),
                    jsx("input", { className: "ccs-search-input", value: q, onChange: e => setQ(e.target.value), placeholder: "Search cases by symptom, system, diagnosis context…" })
                ] }),
                jsxs("label", { className: "ccs-filter", children: [
                    jsx("span", { children: "System" }),
                    jsxs("select", { className: "ccs-select", value: systemFilter, onChange: e => setSystemFilter(e.target.value), children: [
                        jsx("option", { value: "", children: "All systems" }),
                        (systems.length ? systems : [...new Set(cases.map(c=>c.system).filter(Boolean))].sort().map(s=>({system:s,count:cases.filter(c=>c.system===s).length}))).map(s => jsx("option", { value: s.system || s, children: `${s.system || s}${s.count ? ` (${s.count})` : ""}` }, s.system || s))
                    ] })
                ] }),
                jsxs("label", { className: "ccs-filter", children: [
                    jsx("span", { children: "Location" }),
                    jsxs("select", { className: "ccs-select", value: locFilter, onChange: e => setLocFilter(e.target.value), children: [
                        jsx("option", { value: "", children: "All locations" }),
                        jsx("option", { value: "office", children: "Office" }),
                        jsx("option", { value: "ed", children: "Emergency Dept" })
                    ] })
                ] }),
                jsxs("label", { className: "ccs-filter", children: [
                    jsx("span", { children: "Mode" }),
                    jsxs("select", { className: "ccs-select", value: mode, onChange: e => setMode(e.target.value), children: [
                        jsx("option", { value: "practice", children: "Practice" }),
                        jsx("option", { value: "exam", children: "Exam (no hints)" })
                    ] })
                ] }),
                jsxs("label", { className: "ccs-filter", children: [
                    jsx("span", { children: "Time" }),
                    jsxs("select", { className: "ccs-select", value: String(duration), onChange: e => setDuration(Number(e.target.value) || 0), children: [
                        jsx("option", { value: "0", children: "Untimed" }),
                        jsx("option", { value: "10", children: "10 min real time" }),
                        jsx("option", { value: "20", children: "20 min real time" })
                    ] })
                ] })
            ] }),

            activeResume && activeResume.caseId ? jsx("div", { className: "ccs-resume", children:
                jsxs("div", { className: "ccs-resume-inner", children: [
                    jsxs("div", { children: [
                        jsx("div", { className: "ccs-resume-title", children: "Case in progress" }),
                        jsx("div", { className: "ccs-muted ccs-small", children: `Resume ${activeResume.caseId}${activeResume.savedAt ? ` · saved ${new Date(activeResume.savedAt).toLocaleString()}` : ""}` })
                    ] }),
                    jsxs("div", { className: "ccs-resume-actions", children: [
                        jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", disabled: starting, onClick: () => {
                            const summary = cases.find(c => c.id === activeResume.caseId) || { id: activeResume.caseId };
                            onOpenCase(summary, activeResume);
                        }, children: "Resume" }),
                        jsx("button", { type: "button", className: "ccs-btn", onClick: () => { if (progress) progress.clearActive(); refreshResume(); }, children: "Discard" })
                    ] })
                ] })
            }) : null,

            jsx("div", { className: "ccs-meta-line", children:
                jsx("span", { className: "ccs-muted ccs-small", children: loading ? "Loading cases…" : `${filtered.length} case${filtered.length === 1 ? "" : "s"}${filtered.length !== cases.length ? ` of ${cases.length}` : ""}` })
            }),

            jsx("div", { className: "ccs-grid", children: filtered.map(c => {
                const y = yieldBadge(c.rank);
                const row = progress ? progress.getCase(c.id) : null;
                const best = row && (row.best ?? row.bestAssisted);
                return jsxs("button", {
                    type: "button",
                    className: "ccs-case-card",
                    onClick: () => onOpenCase(c),
                    disabled: starting,
                    children: [
                        jsxs("div", { className: "ccs-case-card-top", children: [
                            jsx("span", { className: "ccs-case-rank", children: `#${c.rank || "—"}` }),
                            jsx("span", { className: `ccs-yield ${y.cls}`, title: "Practice priority, not exam frequency", children: y.text }),
                            best != null ? jsx("span", { className: "ccs-score-pill", children: `${best}%` }) : jsx("span", { className: "ccs-score-pill is-new", children: "New" })
                        ] }),
                        jsxs("div", { className: "ccs-case-meta", children: [
                            jsx("span", { className: "ccs-pill", children: c.locationLabel }),
                            jsx("span", { className: "ccs-pill", children: c.system || "General" })
                        ] }),
                        jsx("div", { className: "ccs-case-name", children: c.patientName }),
                        jsx("div", { className: "ccs-case-vig", children: c.vignette || "No vignette." }),
                        jsxs("div", { className: "ccs-case-footer", children: [
                            jsx("span", { className: "ccs-muted ccs-small", children: c.durationMinutes ? `${c.durationMinutes} min sim` : "Simulation" }),
                            jsxs("span", { className: "ccs-open-link", children: [jsx(PlayIcon, { size: 13 }), " Open case"] })
                        ] })
                    ]
                }, c.id);
            }) })
        ] }) : null
    ] });
}
