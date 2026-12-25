// ----------------------------------------------------------------
// ccs-screen.js — CCS home tab (resource cards + case list + runner)
// ----------------------------------------------------------------
// Dedicated tab for Step 3 CCS clinical case simulations.
// Style matches other tab pages: TabPageHeader/Search/Count/EmptyState.
// Flow: resource cards -> case list for selected resource -> case workspace.
//
// Exports: default (CCSScreen)
// ----------------------------------------------------------------

import { r as React, b as jsxRuntime, aX as ArrowLeftIcon, ba as PlayIcon, aK as BrainIcon, bh as DatabaseIcon, aQ as ChevronRightIcon } from "./vendor.js";
import { NAV_MODES } from "./screen-modes.js";
import { toastApi } from "./toast.js";
import { logger } from "./logger.js";
import { safeLocalStorage as at } from "./helpers.js";
import { unifiedDatabaseService as db, loadCatalogResources } from "./settings-config.js";
import { TabPageHeader, TabSearchBar, TabCountLine, TabEmptyState } from "./shared-components.js";
import createCCSEngine, { LOCATIONS } from "./ccs-engine.js";
import CaseWorkspace, { IntakeModals, FormattedText } from "./ccs-case-view.js";
import { createCCSProgress } from "./ccs-progress.js";

const jsx = jsxRuntime.jsx;
const jsxs = jsxRuntime.jsxs;
const LOG = "CCS";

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

function asArray(v) { return Array.isArray(v) ? v : []; }

function readLocalResources() {
    try {
        const raw = at.getItem("MM_imported_resources_catalog");
        const list = typeof raw === "string" ? JSON.parse(raw) : raw;
        const fromStorage = asArray(list);
        const fromWindow = asArray(typeof window !== "undefined" ? window.__LOCAL_RESOURCES__ : null);
        const byId = new Map();
        // Live catalog entries carry the authoritative manifest; let them win
        // over any stale persisted imported copy for the same id.
        for (const r of [...fromWindow, ...fromStorage]) {
            const id = String(r?.id || r?.resourceId || r?.manifest?.resourceId || "").trim();
            if (!id) continue;
            if (!byId.has(id)) byId.set(id, r);
        }
        const out = Array.from(byId.values());
        logger.info("CCS: read local resources", { storage: fromStorage.length, window: fromWindow.length, merged: out.length }, LOG);
        return out;
    } catch (err) {
        logger.warn("CCS: failed to read local resources", { error: String(err?.message || err) }, LOG);
        return [];
    }
}

function isCCSResource(r) {
    if (!r || typeof r !== "object") return false;
    const t = String(r.type || r.dbType || "").toLowerCase();
    const a = String(r.adapterKey || r.adapter || r.manifest?.adapter || "").toLowerCase();
    const mt = String(r.manifest?.type || "").toLowerCase();
    const cat = String(r.category || "").toLowerCase();
    return t === "ccs" || a === "ccs" || mt === "ccs" || cat === "ccs-cases";
}

function titleForResource(r) {
    return r?.manifest?.displayName || r?.displayName || r?.name || r?.id || "CCS Bank";
}

function caseTitle(c) {
    const n = c?.patient_name || c?.patientName || c?.pt?.[0];
    return n ? String(n) : `Case ${c?.rank ?? c?.id ?? ""}`;
}
function caseVignette(c) { return String(c?.vignette || c?.vig || "").trim(); }
function systemLabel(c) { return String(c?.system || c?.sys || "General"); }
function locationLabel(c) {
    const loc = String(c?.location || c?.loc || "");
    return LOCATIONS[loc] || (loc === "ed" ? "Emergency Dept" : loc === "office" ? "Office" : loc || "—");
}
function yieldBadge(rank) {
    const n = Number(rank) || 999;
    if (n <= 25) return { text: "Must-know", cls: "is-high" };
    if (n <= 80) return { text: "High-yield", cls: "is-mid" };
    return { text: "Good to know", cls: "is-low" };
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
    };
}

function friendlyDbError(err, bankId) {
    const msg = String(err?.message || err || "Unknown error");
    if (/database not found/i.test(msg)) {
        return `Database not found: ${bankId}. The resource is listed but its database is not registered/openable. Re-import the ZIP or restart the app; if it persists, the import did not register this CCS bank.`;
    }
    if (/not found/i.test(msg) && /database|db/i.test(msg)) {
        return `${msg} (resource ${bankId}). Try re-importing the CCS ZIP.`;
    }
    return msg;
}

async function ensureRegistered(resource) {
    const resourceId = String(resource?.id || resource?.name || resource?.manifest?.resourceId || "").trim();
    if (!resourceId) return { id: null, resourceId, error: "Missing resource id" };
    const configId = resourceId.startsWith("local:") ? resourceId : `local:${resourceId}`;
    try {
        if (typeof db.registerLocalDatabase === "function") {
            logger.info("CCS: registering local database", { resourceId, configId }, LOG);
            // Pass the manifest directly so registration never depends on
            // window.__LOCAL_RESOURCES__ having been populated first.
            const registered = await db.registerLocalDatabase(resourceId, resource?.manifest || null);
            const finalId = String(registered || configId);
            logger.info("CCS: registered local database", { resourceId, configId: finalId }, LOG);
            return { id: finalId, resourceId, registered: true };
        }
        logger.warn("CCS: registerLocalDatabase unavailable; continuing with id", { resourceId, configId }, LOG);
        return { id: configId, resourceId, registered: false, warning: "registerLocalDatabase unavailable" };
    } catch (err) {
        const msg = String(err?.message || err);
        logger.error("CCS: registerLocalDatabase failed", { resourceId, configId, error: msg }, LOG);
        return { id: configId, resourceId, error: `Failed to register CCS database "${resourceId}": ${msg}` };
    }
}

async function safeGetBankMeta(id) {
    try {
        if (typeof db.getCCSMetadata === "function") {
            const meta = await db.getCCSMetadata(id);
            logger.info("CCS: loaded metadata via getCCSMetadata", { id, caseCount: meta?.caseCount ?? meta?.cases ?? null }, LOG);
            return meta;
        }
        if (typeof db.getMetadata === "function") {
            logger.info("CCS: getCCSMetadata missing; falling back to getMetadata", { id }, LOG);
            const meta = await db.getMetadata(id);
            return meta;
        }
        logger.warn("CCS: no metadata method available", { id }, LOG);
        return null;
    } catch (err) {
        logger.warn("CCS: metadata load failed", { id, error: String(err?.message || err) }, LOG);
        return null;
    }
}

function useDebounced(value, ms) {
    const [v, setV] = React.useState(value);
    React.useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
    return v;
}

function ResourceCard({ bank, onOpen }) {
    const count = bank.caseCount;
    return jsxs("button", {
        type: "button",
        className: "ccs-resource-card",
        onClick: () => onOpen(bank),
        children: [
            jsxs("div", { className: "ccs-resource-card-top", children: [
                jsx("div", { className: "ccs-resource-icon", children: jsx(DatabaseIcon, { size: 20 }) }),
                jsxs("div", { className: "ccs-resource-main", children: [
                    jsx("div", { className: "ccs-resource-name", children: bank.title }),
                    jsxs("div", { className: "ccs-resource-meta", children: [
                        jsx("span", { className: "ccs-pill", children: "CCS" }),
                        bank.systemCount != null ? jsx("span", { className: "ccs-pill", children: `${bank.systemCount} systems` }) : null,
                        count != null ? jsx("span", { className: "ccs-pill", children: `${count} cases` }) : null,
                        bank.id !== bank.title ? jsx("span", { className: "ccs-pill ccs-pill-muted", children: bank.id }) : null
                    ] })
                ] }),
                jsx(ChevronRightIcon, { size: 18, className: "ccs-resource-chevron" })
            ] }),
            jsx("div", { className: "ccs-resource-desc", children: bank.description || "Clinical case simulations. Open to choose a case." }),
            bank.error ? jsx("div", { className: "ccs-resource-error", children: String(bank.error) }) : null
        ]
    });
}

export default function CCSScreen({ onBack, onNavigateToResources, onChromeHiddenChange }) {
    const [loadingBanks, setLoadingBanks] = React.useState(true);
    const [error, setError] = React.useState("");
    const [banks, setBanks] = React.useState([]);
    const [bankQuery, setBankQuery] = React.useState("");

    const [selectedBankId, setSelectedBankId] = React.useState("");
    const [loadingCases, setLoadingCases] = React.useState(false);
    const [cases, setCases] = React.useState([]);
    const [systems, setSystems] = React.useState([]);
    const [caseQuery, setCaseQuery] = React.useState("");
    const [systemFilter, setSystemFilter] = React.useState("");
    const [locFilter, setLocFilter] = React.useState("");

    const [mode, setMode] = React.useState("exam"); // choosing a case starts exam by default
    const [duration, setDuration] = React.useState(0);
    const [selected, setSelected] = React.useState(null);
    const [starting, setStarting] = React.useState(false);
    const [activeResume, setActiveResume] = React.useState(null);
    const [caseReloadNonce, setCaseReloadNonce] = React.useState(0);

    const selectedBank = React.useMemo(() => banks.find(b => b.id === selectedBankId) || null, [banks, selectedBankId]);
    const progress = React.useMemo(() => (selectedBankId ? createCCSProgress(selectedBankId) : null), [selectedBankId]);
    const loadingBanksRef = React.useRef(false);

    const loadBanks = React.useCallback(async () => {
        if (loadingBanksRef.current) {
            logger.info("CCS: loadBanks skipped (already loading)", {}, LOG);
            return;
        }
        loadingBanksRef.current = true;
        setLoadingBanks(true); setError("");
        logger.info("CCS: loading banks", {}, LOG);
        try {
            // CCS is often the first tab opened after launch (or after a
            // restart), so nothing has run catalog discovery yet. Await it
            // before reading resources; a catalog failure falls back to the
            // localStorage/window snapshot below.
            try {
                if (typeof loadCatalogResources === "function") {
                    await loadCatalogResources();
                }
            } catch (err) {
                logger.warn("CCS: catalog load failed; using cached resources", { error: String(err?.message || err) }, LOG);
            }
            const all = readLocalResources().filter(isCCSResource);
            logger.info("CCS: CCS resources found", { count: all.length, ids: all.map(r => r?.id || r?.name || r?.manifest?.resourceId).filter(Boolean) }, LOG);
            const out = [];
            for (const r of all) {
                const reg = await ensureRegistered(r);
                const id = reg.id;
                if (!id) {
                    logger.warn("CCS: skipping resource without id", { resource: r?.name || r?.displayName || null }, LOG);
                    continue;
                }
                let caseCount = null;
                let systemCount = null;
                let description = r?.manifest?.description || "";
                let bankError = reg.error || "";
                const meta = await safeGetBankMeta(id);
                if (meta && typeof meta === "object") {
                    caseCount = meta?.caseCount ?? meta?.cases ?? (typeof meta?.case_count === "number" ? meta.case_count : null);
                    if (Array.isArray(meta?.systems)) systemCount = meta.systems.length;
                    else if (typeof meta?.systemCount === "number") systemCount = meta.systemCount;
                    if (!description && meta?.title) description = String(meta.title);
                }
                out.push({
                    id,
                    resource: r,
                    title: titleForResource(r),
                    caseCount,
                    systemCount,
                    description,
                    error: bankError || null
                });
            }
            out.sort((a,b) => a.title.localeCompare(b.title));
            setBanks(out);
            logger.info("CCS: banks loaded", { count: out.length }, LOG);
            if (all.length === 0) {
                logger.info("CCS: no imported CCS resources detected", { hint: "catalog/window had no CCS entries" }, LOG);
            }
        } catch (e) {
            const msg = String(e?.message || e || "Failed to load CCS resources");
            logger.error("CCS: failed to load banks", { error: msg }, LOG);
            setError(msg);
            setBanks([]);
        } finally {
            loadingBanksRef.current = false;
            setLoadingBanks(false);
        }
    }, []);

    React.useEffect(() => { loadBanks(); }, [loadBanks]);

    React.useEffect(() => {
        const onReady = () => {
            logger.info("CCS: local-resources-ready received; refreshing banks", {}, LOG);
            loadBanks();
        };
        window.addEventListener("local-resources-ready", onReady);
        window.addEventListener("mingming:local-resources-ready", onReady);
        return () => {
            window.removeEventListener("local-resources-ready", onReady);
            window.removeEventListener("mingming:local-resources-ready", onReady);
        };
    }, [loadBanks]);

    React.useEffect(() => {
        const onFocus = () => { loadBanks(); };
        window.addEventListener("focus", onFocus);
        return () => window.removeEventListener("focus", onFocus);
    }, [loadBanks]);

    const refreshResume = React.useCallback(() => {
        if (!progress) { setActiveResume(null); return; }
        try {
            setActiveResume(progress.getActive());
        } catch (err) {
            logger.warn("CCS: failed to read active resume", { bankId: selectedBankId, error: String(err?.message || err) }, LOG);
            setActiveResume(null);
        }
    }, [progress, selectedBankId]);
    React.useEffect(() => { refreshResume(); }, [refreshResume]);

    React.useEffect(() => {
        if (!selectedBankId) { setCases([]); setSystems([]); setError(""); return; }
        let alive = true;
        (async () => {
            setLoadingCases(true); setError("");
            logger.info("CCS: loading cases", { bankId: selectedBankId, attempt: caseReloadNonce }, LOG);
            try {
                const [list, sys] = await Promise.all([
                    db.getCCSCases(selectedBankId, {}),
                    typeof db.getCCSSystems === "function"
                        ? db.getCCSSystems(selectedBankId).catch((err) => {
                            logger.warn("CCS: getCCSSystems failed; continuing without systems", { bankId: selectedBankId, error: String(err?.message || err) }, LOG);
                            return [];
                        })
                        : (logger.warn("CCS: getCCSSystems missing; continuing without systems", { bankId: selectedBankId }, LOG), Promise.resolve([]))
                ]);
                if (!alive) return;
                const normalized = asArray(list?.cases || list).map(normalizeCaseSummary).filter(Boolean);
                setSystems(asArray(sys));
                setCases(normalized);
                logger.info("CCS: cases loaded", { bankId: selectedBankId, cases: normalized.length, systems: asArray(sys).length }, LOG);
                if (normalized.length === 0) {
                    logger.warn("CCS: selected resource returned no cases", { bankId: selectedBankId }, LOG);
                }
            } catch (e) {
                if (!alive) return;
                const msg = friendlyDbError(e, selectedBankId);
                logger.error("CCS: failed to load cases", { bankId: selectedBankId, error: String(e?.message || e), friendly: msg }, LOG);
                setError(msg);
                setCases([]);
                setSystems([]);
            } finally { if (alive) setLoadingCases(false); }
        })();
        return () => { alive = false; };
    }, [selectedBankId, caseReloadNonce]);

    const dq = useDebounced(caseQuery, 180);
    const filteredBanks = React.useMemo(() => {
        const needle = String(bankQuery || "").trim().toLowerCase();
        if (!needle) return banks;
        return banks.filter(b => `${b.title} ${b.description || ""} ${b.id}`.toLowerCase().includes(needle));
    }, [banks, bankQuery]);

    const filteredCases = React.useMemo(() => {
        const needle = String(dq || "").trim().toLowerCase();
        return cases.filter(c => {
            if (systemFilter && c.system !== systemFilter) return false;
            if (locFilter && c.location !== locFilter) return false;
            if (!needle) return true;
            return `${c.patientName} ${c.system} ${c.vignette} ${c.rank} ${c.id}`.toLowerCase().includes(needle);
        });
    }, [cases, dq, systemFilter, locFilter]);

    const openCase = React.useCallback(async (summary, resumeSnapshot = null) => {
        if (!selectedBankId || !summary?.id) return;
        setStarting(true); setError("");
        logger.info("CCS: opening case", { bankId: selectedBankId, caseId: summary.id, mode, duration, resume: !!resumeSnapshot }, LOG);
        try {
            const [full, ordersPayload] = await Promise.all([
                db.getCCSCase(selectedBankId, summary.id),
                db.getCCSOrders(selectedBankId)
            ]);
            if (!full || typeof full !== "object") {
                throw new Error(`Case not found: ${summary.id}`);
            }
            const orders = ordersPayload?.orders || ordersPayload || {};
            const engine = createCCSEngine({ cases: [full], orders });
            setSelected({
                caseObj: full,
                engine,
                resumeSnapshot,
                durationMinutes: resumeSnapshot?.durationMinutes ?? duration,
                learningMode: resumeSnapshot?.learningMode ?? mode
            });
            onChromeHiddenChange && onChromeHiddenChange(true);
            logger.info("CCS: case opened", { bankId: selectedBankId, caseId: summary.id }, LOG);
        } catch (e) {
            const msg = friendlyDbError(e, selectedBankId);
            logger.error("CCS: failed to open case", { bankId: selectedBankId, caseId: summary?.id, error: String(e?.message || e), friendly: msg }, LOG);
            setError(msg);
            toastApi.error(msg);
        } finally { setStarting(false); }
    }, [selectedBankId, duration, mode, onChromeHiddenChange]);

    const closeCase = React.useCallback(() => {
        logger.info("CCS: closing case workspace", { bankId: selectedBankId }, LOG);
        setSelected(null);
        onChromeHiddenChange && onChromeHiddenChange(false);
        refreshResume();
    }, [onChromeHiddenChange, refreshResume, selectedBankId]);

    const handleFinish = React.useCallback(({ caseId, score, dxOk, review, learningMode: lm, hints }) => {
        if (progress && caseId) {
            try {
                progress.recordAttempt({ caseId, score: score?.total ?? score, dxOk, review, mode: lm, learningMode: lm, hints: hints || 0, at: Date.now() });
                progress.clearActive();
            } catch (err) {
                logger.warn("CCS: failed to record attempt", { bankId: selectedBankId, caseId, error: String(err?.message || err) }, LOG);
            }
        }
        refreshResume();
    }, [progress, refreshResume, selectedBankId]);

    const handleSaveActive = React.useCallback((snapshot) => {
        if (!progress) return;
        try { progress.saveActive(snapshot); }
        catch (err) { logger.warn("CCS: failed to save active snapshot", { bankId: selectedBankId, error: String(err?.message || err) }, LOG); }
    }, [progress, selectedBankId]);

    const handleClearActive = React.useCallback(() => {
        if (!progress) return;
        try { progress.clearActive(); } catch (_) {}
        refreshResume();
    }, [progress, refreshResume]);

    // Running case
    if (selected?.caseObj && selected?.engine) {
        return jsx("div", { className: "ccs-root ccs-root-session", children:
            jsxs("div", { className: "ccs-session-shell", children: [
                jsx("div", { className: "ccs-session-topbar", children:
                    jsx("button", { type: "button", className: "ccs-btn ccs-btn-ghost", onClick: () => { if (window.confirm("Leave this case? Your in-progress state is saved.")) closeCase(); }, children: [jsx(ArrowLeftIcon,{size:14}), " Case list"] })
                }),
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
                })
            ] })
        });
    }

    // Case list for selected resource
    if (selectedBank) {
        const total = filteredCases.length;
        return jsxs("div", { className: "flex-1 min-h-0 overflow-auto", children: [
            jsx(TabPageHeader, {
                icon: jsx(BrainIcon, { className: "mm-tab-header-icon" }),
                title: selectedBank.title,
                subtitle: "Choose a case to begin the simulation",
                onBack: () => { setSelectedBankId(""); setCaseQuery(""); setSystemFilter(""); setLocFilter(""); setCases([]); setSystems([]); setError(""); },
            }),
            jsxs("div", { className: "px-4 pb-6 md:px-6", children: [
                jsx(TabSearchBar, { value: caseQuery, onChange: e => setCaseQuery(e.target.value), placeholder: "Search cases..." }),
                jsx(TabCountLine, { count: total, singular: "case", plural: "cases" }),
                jsxs("div", { className: "ccs-filters-row", children: [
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
                            jsx("option", { value: "exam", children: "Exam (realistic)" }),
                            jsx("option", { value: "practice", children: "Practice (hints)" })
                        ] })
                    ] }),
                    jsxs("label", { className: "ccs-filter", children: [
                        jsx("span", { children: "Time" }),
                        jsxs("select", { className: "ccs-select", value: String(duration), onChange: e => setDuration(Number(e.target.value) || 0), children: [
                            jsx("option", { value: "0", children: "Untimed" }),
                            jsx("option", { value: "10", children: "10 min real time" }),
                            jsx("option", { value: "20", children: "20 min real time" })
                        ] })
                    ] }),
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
                                openCase(summary, activeResume);
                            }, children: "Resume" }),
                            jsx("button", { type: "button", className: "ccs-btn", onClick: () => { if (progress) progress.clearActive(); refreshResume(); }, children: "Discard" })
                        ] })
                    ] })
                }) : null,

                error ? jsxs("div", { className: "ccs-error", role: "alert", children: [
                    jsx("div", { children: String(error) }),
                    jsx("div", { className: "ccs-error-actions", children:
                        jsx("button", { type: "button", className: "ccs-btn ccs-btn-ghost", onClick: () => { logger.info("CCS: retry cases requested", { bankId: selectedBankId }, LOG); loadBanks(); setCaseReloadNonce(n => n + 1); }, children: "Retry" })
                    })
                ] }) : null,

                loadingCases ? jsx("div", { className: "ccs-loading", children: "Loading cases..." }) : null,

                !loadingCases && !error && filteredCases.length === 0 ? jsx("div", { className: "py-8", children: jsx(TabEmptyState, { icon: jsx(BrainIcon, { size: 28 }), title: cases.length === 0 ? "No cases found" : "No matching cases", message: cases.length === 0 ? "This CCS resource has no readable cases. If the resource was just imported, try reopening it or re-importing the ZIP." : "Try a different search or filter." }) }) : null,

                jsx("div", { className: "ccs-grid", children: filteredCases.map(c => {
                    const y = yieldBadge(c.rank);
                    const row = progress ? progress.getCase(c.id) : null;
                    const best = row && (row.best ?? row.bestAssisted);
                    return jsxs("button", {
                        type: "button",
                        className: "ccs-case-card",
                        onClick: () => openCase(c),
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
                                jsxs("span", { className: "ccs-open-link", children: [jsx(PlayIcon, { size: 13 }), mode === "exam" ? " Start exam" : " Start practice"] })
                            ] })
                        ]
                    }, c.id);
                }) })
            ] })
        ] });
    }

    // Resource cards (default)
    return jsxs("div", { className: "flex-1 min-h-0 overflow-auto", children: [
        jsx(TabPageHeader, {
            icon: jsx(BrainIcon, { className: "mm-tab-header-icon" }),
            title: "CCS",
            subtitle: "Step 3 clinical case simulations",
            onBack,
        }),
        jsxs("div", { className: "px-4 pb-6 md:px-6", children: [
            jsx(TabSearchBar, { value: bankQuery, onChange: e => setBankQuery(e.target.value), placeholder: "Search CCS resources..." }),
            jsx(TabCountLine, { count: filteredBanks.length, singular: "resource", plural: "resources" }),
            error ? jsxs("div", { className: "ccs-error", role: "alert", children: [
                jsx("div", { children: String(error) }),
                jsx("div", { className: "ccs-error-actions", children:
                    jsx("button", { type: "button", className: "ccs-btn ccs-btn-ghost", onClick: () => loadBanks(), children: "Retry" })
                })
            ] }) : null,
            loadingBanks ? jsx("div", { className: "ccs-loading", children: "Loading CCS resources..." }) : null,
            !loadingBanks && filteredBanks.length === 0 ? jsx(TabEmptyState, {
                icon: jsx(BrainIcon, { size: 28 }),
                title: banks.length === 0 ? "No CCS cases imported" : "No matching resources",
                message: banks.length === 0 ? "Import a CCS case ZIP from Resources. Each resource can contain many cases." : "Try a different search.",
                action: banks.length === 0 && typeof onNavigateToResources === "function" ? jsx("button", { type: "button", className: "mm-btn-primary", onClick: onNavigateToResources, children: "Open Resources" }) : undefined
            }) : null,
            jsx("div", { className: "grid gap-4 md:grid-cols-2 xl:grid-cols-3", children:
                filteredBanks.map(bank => jsx(ResourceCard, { bank, onOpen: (b) => {
                    logger.info("CCS: resource selected", { bankId: b.id, title: b.title }, LOG);
                    setSelectedBankId(b.id);
                    setCaseQuery("");
                    setSystemFilter("");
                    setLocFilter("");
                    setError("");
                } }, bank.id))
            })
        ] })
    ] });
}
