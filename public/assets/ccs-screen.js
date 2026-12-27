// ----------------------------------------------------------------
// ccs-screen.js — CCS home tab (resource cards + case list + runner)
// ----------------------------------------------------------------
// Dedicated tab for Step 3 CCS clinical case simulations.
// Style matches other tab pages: TabPageHeader/Search/Count/EmptyState.
// Flow: resource cards -> case list for selected resource -> case workspace.
//
// Exports: default (CCSScreen)
// ----------------------------------------------------------------

import { r as React, b as jsxRuntime, be as PlayIcon, aK as BrainIcon, bh as DatabaseIcon, aQ as ChevronRightIcon, z as StethoscopeIcon } from "./vendor.js";
import { NAV_MODES } from "./screen-modes.js";
import { toastApi } from "./toast.js";
import { logger } from "./logger.js";
import { safeLocalStorage as at } from "./helpers.js";
import { unifiedDatabaseService as db, loadCatalogResources } from "./settings-config.js";
import { TabPageHeader, TabSearchBar, TabCountLine, TabEmptyState } from "./shared-components.js";
import createCCSEngine, { LOCATIONS, clock } from "./ccs-engine.js";
import CaseWorkspace, { CaseDebrief } from "./ccs-case-view.js";
import { createCCSProgress, displayScoreForRow } from "./ccs-progress.js";

const jsx = jsxRuntime.jsx;
const jsxs = jsxRuntime.jsxs;
const LOG = "CCS";

const APP_BASE_URL = (() => {
    try { return new URL("../", import.meta.url).href; } catch (_) { return "./"; }
})();

function buildIconUrl(resourceId, iconPath) {
    if (!resourceId || !iconPath) return null;
    if (window.__TAURI__) {
        const raw = `mingming-local://${String(resourceId)}/${String(iconPath)}`;
        const needsWorkaround = /Windows|Android/i.test(navigator.userAgent) || (window.__APP_VERSION__ || "").match(/-win|-android/);
        return needsWorkaround ? raw.replace(/^mingming-local:\/\//, "http://mingming-local.localhost/") : raw;
    }
    return `${APP_BASE_URL}local-databases/${String(resourceId)}/${String(iconPath)}`;
}

function buildManifestBadges(version, tags) {
    const out = [];
    const v = version && !["local", "offline", "unknown", "n/a", ""].includes(String(version).toLowerCase()) ? version : null;
    if (v) out.push(jsx("span", { className: "mm-tab-badge", children: v }, "v"));
    for (const t of (Array.isArray(tags) ? tags : [])) {
        if (!t) continue;
        out.push(jsx("span", { className: "mm-tab-badge", children: String(t) }, `t:${t}`));
    }
    return out;
}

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

function normalizeSystems(raw) {
    let entries = [];
    if (Array.isArray(raw)) entries = raw;
    else if (raw && typeof raw === "object") {
        entries = Object.keys(raw).map(name => ({ name, count: raw[name] }));
    }
    const out = [];
    for (const entry of entries) {
        if (entry == null) continue;
        const name = typeof entry === "string" ? entry : String(entry.system ?? entry.name ?? "").trim();
        if (!name) continue;
        const countNum = Number(typeof entry === "object" ? entry.count : NaN);
        out.push({ system: name, count: Number.isFinite(countNum) ? countNum : 0 });
    }
    return out;
}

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
function normalizeCaseSummary(c) {
    if (!c || typeof c !== "object") return null;
    const ageYears = c.patient_age_years ?? c.patientAgeYears;
    const ageDays = c.patient_age_days ?? c.patientAgeDays;
    return {
        id: String(c.id || ""),
        rank: Number(c.rank) || 0,
        system: systemLabel(c),
        location: String(c.location || c.loc || ""),
        locationLabel: locationLabel(c),
        patientName: caseTitle(c),
        patientAgeYears: ageYears == null || ageYears === "" ? null : Number(ageYears),
        patientAgeDays: ageDays == null || ageDays === "" ? null : Number(ageDays),
        patientSex: String(c.patient_sex ?? c.patientSex ?? ""),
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
    const [iconFailed, setIconFailed] = React.useState(false);
    const badges = buildManifestBadges(bank.version, bank.tags);
    const count = bank.caseCount;
    const systemsLabel = bank.systemCount != null ? `${bank.systemCount} system${bank.systemCount === 1 ? "" : "s"}` : null;
    const casesLabel = count != null ? `${count} case${count === 1 ? "" : "s"}` : null;
    const countLabel = [systemsLabel, casesLabel].filter(Boolean).join(" · ") || "Case count unavailable";
    const showIcon = !!bank.iconUrl && !iconFailed;
    return jsxs("div", {
        className: "mm-tab-card",
        onClick: () => onOpen(bank),
        role: "button",
        tabIndex: 0,
        onKeyDown: (e) => {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(bank); }
        },
        children: [
            jsxs("div", { className: "mm-tab-card-top", children: [
                jsx("div", { className: "mm-tab-card-icon", children: showIcon
                    ? jsx("img", { src: bank.iconUrl, alt: "", loading: "lazy", "data-no-intercept": "true", onError: () => setIconFailed(true) })
                    : jsx(DatabaseIcon, { size: 20, className: "mm-fallback-icon" }) }),
                jsx("h3", { className: "mm-tab-card-title", children: bank.title }),
                badges.length > 0 ? jsx("div", { className: "mm-tab-card-badges mm-badge-ccs", children: badges }) : null
            ] }),
            jsx("p", { className: "mm-tab-card-desc", children: bank.description || "Clinical case simulations. Open to choose a case." }),
            jsxs("div", { className: "mm-tab-card-footer", children: [
                jsx("div", { className: "mm-tab-card-info", children: bank.publisher || "Local resource" }),
                jsx("div", { className: "mm-tab-card-info mm-tab-card-info--end", children: countLabel })
            ] }),
            bank.error ? jsx("p", { className: "ccs-resource-error", children: bank.error }) : null
        ]
    });
}

function ExamSummary({ cases, examRun, onClose }) {
    const rows = (examRun.ids || []).map((id, index) => ({
        id,
        index,
        summary: cases.find(c => c.id === id) || null,
        result: examRun.results && examRun.results[id] ? examRun.results[id] : null
    }));
    const scored = rows.filter(r => {
        if (!r.result) return false;
        const sc = r.result.score;
        const n = sc && typeof sc === "object" ? Number(sc.total) : Number(sc);
        return Number.isFinite(n);
    });
    const average = scored.length
        ? Math.round(scored.reduce((sum, r) => {
            const sc = r.result.score;
            return sum + (sc && typeof sc === "object" ? Number(sc.total) || 0 : Number(sc) || 0);
        }, 0) / scored.length)
        : 0;
    const band = average >= 80 ? "is-good" : average >= 60 ? "is-mid" : "is-low";
    return jsxs("div", { className: "h-full flex flex-col overflow-hidden mm-tab-root bg-[var(--bg-primary)]", children: [
        jsx(TabPageHeader, {
            icon: jsx(StethoscopeIcon, { size: 20 }),
            title: "Exam summary",
            subtitle: `${scored.length} of ${rows.length} cases completed`,
            onBack: onClose
        }),
        jsx("div", { className: "flex-1 overflow-y-auto", style: { WebkitOverflowScrolling: "touch", overscrollBehavior: "contain" }, children: jsxs("div", { className: "max-w-6xl mx-auto py-4 md:py-8 pb-8 px-4 sm:px-6 lg:px-8", children: [
            jsxs("div", { className: "ccs-exam-summary-head", children: [
                jsx("div", { className: `ccs-score-ring ${band}`, children: jsxs("div", { children: [jsx("strong", { children: average }), jsx("span", { children: "average" })] }) }),
                jsxs("div", { children: [
                    jsx("h2", { className: "ccs-exam-summary-title", children: "Exam complete" }),
                    jsx("p", { className: "ccs-muted", children: `${examRun.durationMinutes || 10} min per case · Expand a case for its debrief.` })
                ] }),
                jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", onClick: onClose, children: "Return to case list" })
            ] }),
            jsx("div", { className: "ccs-exam-results", children: rows.map(row => {
                const res = row.result;
                const sc = res ? res.score : null;
                const total = sc && typeof sc === "object" ? Number(sc.total) || 0 : Number(sc) || 0;
                const caseObj = res && res.caseObj ? res.caseObj : {
                    id: row.id,
                    rank: row.summary?.rank,
                    sys: row.summary?.system || "",
                    pt: row.summary ? [row.summary.patientName] : [],
                    dx: "",
                    tp: ""
                };
                const resultState = res && res.state ? res.state : { dx: res?.dx || "", log: [] };
                // Static engine shim: clock + the display names captured when
                // the case finished. CaseDebrief guards every engine use, so a
                // missing name falls back to the raw order id.
                const O = {};
                if (res && res.orderNames && typeof res.orderNames === "object") {
                    for (const [id, n] of Object.entries(res.orderNames)) O[id] = { n };
                }
                const shim = { clock, O };
                return jsxs("details", {
                    className: "ccs-exam-result",
                    children: [
                        jsx("summary", { className: "ccs-exam-result-summary", children: [
                            jsx("span", { className: "ccs-exam-result-rank", children: `Case ${row.index + 1}` }),
                            jsx("strong", { children: row.summary?.patientName || (Array.isArray(caseObj.pt) ? caseObj.pt[0] : caseObj.pt) || row.id }),
                            jsx("span", { className: "ccs-muted ccs-small", children: row.summary?.system || caseObj.sys || "" }),
                            res ? jsx("span", { className: "ccs-score-pill", children: `${total}%` }) : jsx("span", { className: "ccs-score-pill is-new", children: "Not completed" }),
                            res && res.dxOk != null ? jsx("span", { className: `ccs-status-chip ${res.dxOk ? "is-done" : "is-missed"}`, children: res.dxOk ? "Dx match" : "Dx miss" }) : null
                        ] }),
                        res
                            ? jsx(CaseDebrief, {
                                embedded: true,
                                engine: shim,
                                caseObj,
                                state: resultState,
                                score: sc && typeof sc === "object" ? sc : { total, base: total, penalty: 0, items: [], pen: [], dxOk: !!res.dxOk },
                                review: res.review || null,
                                mode: "exam",
                                hints: 0
                            })
                            : jsx("p", { className: "ccs-muted ccs-small", children: "This case was not completed." })
                    ]
                }, row.id);
            }) })
        ] }) })
    ] });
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
    const [debrief, setDebrief] = React.useState(null);
    const [starting, setStarting] = React.useState(false);
    const [activeResume, setActiveResume] = React.useState(null);
    const [caseReloadNonce, setCaseReloadNonce] = React.useState(0);
    const [examMeta, setExamMeta] = React.useState({ ids: [], minutes: [] });
    const [examRun, setExamRun] = React.useState(null);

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
                    else if (meta?.systems && typeof meta.systems === "object") systemCount = Object.keys(meta.systems).length;
                    else if (typeof meta?.systemCount === "number") systemCount = meta.systemCount;
                    if (!description && meta?.title) description = String(meta.title);
                }
                const manifest = (r && r.manifest && typeof r.manifest === "object") ? r.manifest : {};
                out.push({
                    id,
                    resource: r,
                    title: titleForResource(r),
                    caseCount,
                    systemCount,
                    description: description || manifest.description || "",
                    publisher: String(manifest.publisher || r?.publisher || ""),
                    version: manifest.version || null,
                    tags: Array.isArray(manifest.tags) ? manifest.tags : [],
                    iconUrl: buildIconUrl(r?.resourceId || r?.id || id, manifest.icon),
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
    // The case workspace saves its active snapshot in its unmount cleanup;
    // read the snapshot only after the workspace has unmounted.
    React.useEffect(() => { if (!selected) refreshResume(); }, [selected, refreshResume]);
    React.useEffect(() => {
        if (!progress) { setExamRun(null); return; }
        try {
            const run = progress.getExam();
            if (!run) { setExamRun(null); return; }
            const ids = Array.isArray(run.ids) ? run.ids.map(String) : [];
            if (!ids.length) { setExamRun(null); return; }
            const idx = Math.max(0, Math.min(ids.length, Number(run.index) || 0));
            setExamRun({
                ...run,
                attemptId: run.attemptId || `exam-${Date.now()}`,
                ids,
                index: idx,
                durationMinutes: [10, 20].includes(Number(run.durationMinutes)) ? Number(run.durationMinutes) : 10,
                results: run.results && typeof run.results === "object" ? run.results : {}
            });
        } catch (err) {
            logger.warn("CCS: failed to read exam run", { bankId: selectedBankId, error: String(err?.message || err) }, LOG);
            setExamRun(null);
        }
    }, [progress, selectedBankId]);

    React.useEffect(() => {
        if (!selectedBankId) { setCases([]); setSystems([]); setExamMeta({ ids: [], minutes: [] }); setError(""); return; }
        let alive = true;
        (async () => {
            setLoadingCases(true); setError("");
            logger.info("CCS: loading cases", { bankId: selectedBankId, attempt: caseReloadNonce }, LOG);
            try {
                const list = await db.getCCSCases(selectedBankId, {});
                if (!alive) return;
                const normalized = asArray(list?.cases || list).map(normalizeCaseSummary).filter(Boolean);
                let systemList = normalizeSystems(list?.systems);
                if (!systemList.length) {
                    const counts = new Map();
                    for (const c of normalized) {
                        if (!c.system) continue;
                        counts.set(c.system, (counts.get(c.system) || 0) + 1);
                    }
                    systemList = [...counts.entries()]
                        .map(([system, count]) => ({ system, count }))
                        .sort((a, b) => a.system.localeCompare(b.system));
                }
                const meta = list && typeof list === "object" && list.meta && typeof list.meta === "object" ? list.meta : {};
                const rawExamIds = Array.isArray(meta.examCaseIds) ? meta.examCaseIds : Array.isArray(meta.exam_case_ids) ? meta.exam_case_ids : [];
                const rawExamMinutes = Array.isArray(meta.examMinutes) ? meta.examMinutes : Array.isArray(meta.exam_minutes) ? meta.exam_minutes : [];
                setExamMeta({
                    ids: rawExamIds.map(String).filter(Boolean),
                    minutes: rawExamMinutes.map(Number).filter(n => n === 10 || n === 20)
                });
                setSystems(systemList);
                setCases(normalized);
                logger.info("CCS: cases loaded", { bankId: selectedBankId, cases: normalized.length, systems: systemList.length }, LOG);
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

    // Sanitize a stored exam run against the loaded case list: if the run's
    // current case id is no longer in this bank, advance to the next id that
    // is present (persisting the correction), or mark the run complete when
    // no remaining id is present so the summary route takes over instead of
    // stranding the user on a missing case. B7: never silently drop — surface
    // the missing id and record it skipped so the run stays explainable/resumable.
    // Runs only once after the corrected run is set: the new index is either
    // present or complete.
    React.useEffect(() => {
        if (!progress || !examRun || loadingCases || !cases.length) return;
        const ids = Array.isArray(examRun.ids) ? examRun.ids.map(String) : [];
        if (!ids.length) return;
        const index = Math.max(0, Number(examRun.index) || 0);
        if (index >= ids.length) return;
        const validIds = new Set(cases.map(c => String(c.id)));
        if (validIds.has(ids[index])) return;
        let nextIndex = ids.length;
        for (let i = index + 1; i < ids.length; i += 1) {
            if (validIds.has(ids[i])) { nextIndex = i; break; }
        }
        const missingId = ids[index];
        const corrected = {
            ...examRun,
            ids,
            index: nextIndex,
            skippedCaseIds: [...(Array.isArray(examRun.skippedCaseIds) ? examRun.skippedCaseIds : []), String(missingId)]
        };
        logger.warn("CCS: exam run index pointed at a missing case; advancing", { bankId: selectedBankId, from: missingId, toIndex: nextIndex }, LOG);
        toastApi.error(`Case "${String(missingId)}" is missing from this resource and was skipped.`);
        try { progress.saveExam(corrected); } catch (err) { logger.warn("CCS: failed to persist corrected exam run", { bankId: selectedBankId, error: String(err?.message || err) }, LOG); }
        setExamRun(corrected);
    }, [progress, examRun, cases, loadingCases, selectedBankId]);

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

    // B6 guard: one active snapshot key exists per bank. Opening a DIFFERENT case
    // while a case/exam run is active would let the new case's autosave overwrite
    // that snapshot. Confirm before opening a different case; never prompt when the
    // target is the same case that is already active (resume/reopen-same).
    const confirmCaseOpenAllowed = React.useCallback((targetCaseId, { examManaged = false } = {}) => {
        const target = String(targetCaseId || "");
        if (!target) return true;
        const active = progress ? progress.getActive() : activeResume;
        const activeCaseId = active?.caseId ? String(active.caseId) : "";
        // Same case that is active must never prompt.
        if (activeCaseId && target === activeCaseId) return true;

        const examInProgress = !!(examRun && Array.isArray(examRun.ids) && Number(examRun.index) >= 0 && Number(examRun.index) < examRun.ids.length);

        // Exam-managed transitions (start/resume/next inside an exam run) own their
        // own confirmation UX. Skip here to avoid a double prompt; startExamRun
        // confirms exam replacement before clearing the active snapshot.
        if (examManaged && examInProgress) return true;

        // No active run to protect.
        if (!activeCaseId && !examInProgress) return true;

        const message = examInProgress
            ? "An exam run is in progress. Opening this case will replace your current run progress. Continue?"
            : "A case is already in progress. Opening a different case will replace your saved progress. Continue?";
        if (typeof window !== "undefined" && typeof window.confirm === "function") {
            return window.confirm(message);
        }
        // No confirm surface available: fail closed to avoid silent snapshot loss.
        return false;
    }, [progress, activeResume, examRun]);

    const openCase = React.useCallback(async (summary, resumeSnapshot = null, examRunContext = null) => {
        if (!selectedBankId || !summary?.id) return;
        const isExamContext = examRunContext && typeof examRunContext === "object";
        // Guard must run before any state change / mount that could autosave over
        // the active snapshot (CaseWorkspace receives onSaveActive).
        if (!confirmCaseOpenAllowed(summary.id, { examManaged: isExamContext })) {
            logger.info("CCS: case open blocked by active-run guard", { bankId: selectedBankId, targetCaseId: summary.id, activeCaseId: (progress ? progress.getActive() : activeResume)?.caseId || null }, LOG);
            return;
        }
        setStarting(true); setError("");
        const effectiveMode = isExamContext ? "exam" : (resumeSnapshot?.learningMode ?? mode);
        const effectiveDuration = isExamContext
            ? ([10, 20].includes(Number(examRunContext.durationMinutes)) ? Number(examRunContext.durationMinutes) : (resumeSnapshot?.durationMinutes ?? duration))
            : (resumeSnapshot?.durationMinutes ?? duration);
        logger.info("CCS: opening case", { bankId: selectedBankId, caseId: summary.id, mode: effectiveMode, duration: effectiveDuration, resume: !!resumeSnapshot, examRun: !!isExamContext }, LOG);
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
            setDebrief(null);
            setSelected({
                caseObj: full,
                engine,
                resumeSnapshot,
                durationMinutes: effectiveDuration,
                learningMode: effectiveMode,
                examRun: isExamContext ? examRunContext : null
            });
            onChromeHiddenChange && onChromeHiddenChange(true);
            logger.info("CCS: case opened", { bankId: selectedBankId, caseId: summary.id }, LOG);
        } catch (e) {
            const msg = friendlyDbError(e, selectedBankId);
            logger.error("CCS: failed to open case", { bankId: selectedBankId, caseId: summary?.id, error: String(e?.message || e), friendly: msg }, LOG);
            setError(msg);
            toastApi.error(msg);
        } finally { setStarting(false); }
    }, [selectedBankId, duration, mode, onChromeHiddenChange, confirmCaseOpenAllowed, progress, activeResume]);

    const closeCase = React.useCallback(() => {
        logger.info("CCS: closing case workspace", { bankId: selectedBankId }, LOG);
        setDebrief(null);
        setSelected(null);
        onChromeHiddenChange && onChromeHiddenChange(false);
    }, [onChromeHiddenChange, selectedBankId]);

    const completeSelectedCase = React.useCallback((payload = {}) => {
        if (!selected || !selected.caseObj) return;
        const caseObj = selected.caseObj;
        const caseId = caseObj.id;
        const rawScore = payload.score;
        const scoreNum = rawScore && typeof rawScore === "object"
            ? Number(rawScore.total) || 0
            : Number(rawScore) || 0;
        const lm = payload.learningMode === "exam" || payload.learningMode === "practice"
            ? payload.learningMode
            : (payload.state && payload.state.learningMode === "exam" ? "exam" : selected.learningMode === "exam" ? "exam" : "practice");
        const hints = Math.max(0, Number(payload.hints ?? payload.state?.hints) || 0);
        const dxOk = payload.dxOk != null ? !!payload.dxOk : !!(rawScore && typeof rawScore === "object" && rawScore.dxOk);
        const system = payload.system || caseObj.sys || caseObj.system || "";
        const now = Date.now();
        if (progress && caseId) {
            try {
                progress.recordAttempt({
                    caseId,
                    score: scoreNum,
                    dxOk,
                    review: payload.review,
                    mode: lm,
                    learningMode: lm,
                    hints,
                    system,
                    at: now
                });
                progress.clearActive();
            } catch (err) {
                logger.warn("CCS: failed to record attempt", { bankId: selectedBankId, caseId, error: String(err?.message || err) }, LOG);
            }
        }
        const examContext = selected.examRun;
        if (examContext && Array.isArray(examContext.ids)) {
            const caseMeta = {
                id: caseObj.id,
                rank: caseObj.rank,
                sys: caseObj.sys || caseObj.system || "",
                pt: Array.isArray(caseObj.pt) ? caseObj.pt : [],
                dx: caseObj.dx || "",
                tp: caseObj.tp || "",
                clinicalReview: caseObj.clinicalReview || null,
                furtherReading: Array.isArray(caseObj.furtherReading) ? caseObj.furtherReading : []
            };
            // The summary debrief has no live engine: carry the display names of
            // every order the close-the-loop lists reference, and the case's
            // clock start (never an answer field), so times and names render.
            const eng = selected.engine;
            const rev = payload.review && typeof payload.review === "object" ? payload.review : {};
            // Stored review stays lean: the close-the-loop lists are kept as
            // plain order id strings (CaseDebrief's orderList resolves ids
            // through the saved orderNames), not full order objects.
            const toIdList = (list) => (Array.isArray(list) ? list : [])
                .map((entry) => {
                    if (entry == null) return "";
                    if (typeof entry === "string") return entry;
                    return entry.id != null ? String(entry.id) : "";
                })
                .filter(Boolean);
            const trimmedReview = payload.review && typeof payload.review === "object" ? {
                priorities: Array.isArray(rev.priorities) ? rev.priorities : [],
                updates: Array.isArray(rev.updates) ? rev.updates : [],
                response: rev.response && typeof rev.response === "object" ? rev.response : null,
                unread: toIdList(rev.unread),
                pending: toIdList(rev.pending),
                unavailable: toIdList(rev.unavailable),
                active: toIdList(rev.active)
            } : null;
            const orderNames = {};
            const collectNames = (list) => {
                for (const o of (Array.isArray(list) ? list : [])) {
                    const id = o && o.id ? String(o.id) : String(o);
                    if (!(id in orderNames) && eng && eng.O && eng.O[id] && eng.O[id].n) orderNames[id] = eng.O[id].n;
                }
            };
            collectNames(rev.unread);
            collectNames(rev.pending);
            collectNames(rev.unavailable);
            collectNames(rev.active);
            const resultEntry = {
                score: rawScore && typeof rawScore === "object" ? rawScore : { total: scoreNum, base: scoreNum, penalty: 0, items: [], pen: [], dxOk },
                dxOk,
                dx: payload.state?.dx || payload.dx || "",
                at: now,
                review: trimmedReview,
                state: {
                    dx: payload.state?.dx || payload.dx || "",
                    log: (Array.isArray(payload.state?.log) ? payload.state.log : []).slice(-200),
                    t: payload.state?.t || 0,
                    c: { id: caseId, st: Number(caseObj.st) || 480 }
                },
                caseObj: caseMeta,
                orderNames
            };
            const run = {
                ...examContext,
                results: { ...(examContext.results || {}), [caseId]: resultEntry }
            };
            // B7: scan ahead for the next case that is actually present. Missing ids
            // (stale/partial case list) must NOT silently complete the run and drop
            // the remaining cases. Surface the miss, record it as skipped, and keep the
            // run resumable by advancing to the next valid case. Only end the run when
            // there is genuinely no next case left (or every remaining id is missing,
            // in which case the error was already surfaced).
            const startIndex = Math.max(0, Number(run.index) || 0) + 1;
            let nextIndex = -1;
            const missingIds = [];
            for (let i = startIndex; i < run.ids.length; i += 1) {
                if (cases.some(c => c.id === run.ids[i])) { nextIndex = i; break; }
                missingIds.push(String(run.ids[i]));
            }
            if (missingIds.length) {
                const msg = missingIds.length === 1
                    ? `Case "${missingIds[0]}" is missing from this resource and was skipped.`
                    : `${missingIds.length} exam cases are missing from this resource and were skipped.`;
                logger.warn("CCS: exam run skipped missing case(s)", { bankId: selectedBankId, missingIds, nextIndex }, LOG);
                toastApi.error(msg);
                run.skippedCaseIds = [...(Array.isArray(run.skippedCaseIds) ? run.skippedCaseIds : []), ...missingIds];
            }
            if (nextIndex >= 0) {
                run.index = nextIndex;
                if (progress) {
                    try { progress.saveExam(run); } catch (_) {}
                }
                setExamRun(run);
                setDebrief(null);
                const nextSummary = cases.find(c => c.id === run.ids[nextIndex]);
                if (nextSummary) {
                    openCase(nextSummary, null, run);
                    return;
                }
                // Found a valid index but the summary object is unexpectedly absent:
                // surface instead of silently completing the run.
                logger.warn("CCS: exam run next case summary missing after scan", { bankId: selectedBankId, caseId: run.ids[nextIndex], index: nextIndex }, LOG);
                toastApi.error("The next exam case could not be opened. The exam run was saved and can be resumed.");
            }
            // No valid next case: either the exam is genuinely finished (no missing ids)
            // or every remaining id was missing (error already surfaced above). End the run.
            run.index = run.ids.length;
            if (progress) {
                try { progress.saveExam(run); } catch (_) {}
            }
            setExamRun(run);
            setDebrief(null);
            setSelected(null);
            onChromeHiddenChange && onChromeHiddenChange(false);
            refreshResume();
            return;
        }
        setDebrief({
            ...payload,
            caseId,
            caseObj,
            engine: selected.engine,
            score: rawScore && typeof rawScore === "object" ? rawScore : { total: scoreNum, base: scoreNum, penalty: 0, items: [], pen: [], dxOk },
            review: payload.review || null,
            learningMode: lm,
            hints,
            dxOk,
            system
        });
        refreshResume();
    }, [selected, progress, selectedBankId, cases, openCase, onChromeHiddenChange, refreshResume]);

    React.useEffect(() => {
        // Single-case debrief is only valid for the case it belongs to.
        if (debrief && selected && debrief.caseId !== selected.caseObj?.id) setDebrief(null);
    }, [debrief, selected]);

    const handleSaveActive = React.useCallback((snapshot) => {
        if (!progress) return false;
        try { return progress.saveActive(snapshot) !== false; }
        catch (err) {
            logger.warn("CCS: failed to save active snapshot", { bankId: selectedBankId, error: String(err?.message || err) }, LOG);
            return false;
        }
    }, [progress, selectedBankId]);

    const handleClearActive = React.useCallback(() => {
        if (!progress) return;
        try { progress.clearActive(); } catch (_) {}
        refreshResume();
    }, [progress, refreshResume]);

    const examRunIds = React.useMemo(() => {
        const valid = new Set(cases.map(c => c.id));
        const configured = (examMeta.ids || []).filter(id => valid.has(id));
        if (configured.length) return configured;
        return cases.slice()
            .sort((a, b) => (Number(a.rank) || 0) - (Number(b.rank) || 0))
            .slice(0, 13)
            .map(c => c.id);
    }, [cases, examMeta.ids]);

    const examDuration = React.useMemo(() => {
        if (duration === 10 || duration === 20) return duration;
        const allowed = (examMeta.minutes || []).filter(n => n === 10 || n === 20);
        return allowed.length ? allowed[0] : 10;
    }, [duration, examMeta.minutes]);

    const startExamRun = React.useCallback(() => {
        if (!progress || starting || !examRunIds.length) {
            if (!examRunIds.length) toastApi.error("No cases are available for an exam run.");
            return;
        }
        if (examRun && examRun.index < examRun.ids.length) {
            if (typeof window !== "undefined" && typeof window.confirm === "function") {
                if (!window.confirm("Start a new exam run? Your in-progress exam will be replaced.")) return;
            }
        } else if (examRun && Object.keys(examRun.results || {}).length > 0) {
            // Completed exam run: summary/debrief is visible — never destroy without user action.
            if (typeof window !== "undefined" && typeof window.confirm === "function") {
                if (!window.confirm("Start a new exam run? Your completed exam summary will be replaced.")) return;
            } else {
                return; // fail closed: no confirm surface
            }
        } else {
            // No exam run in progress, but a single-case active snapshot would be
            // destroyed by this exam start (it clears the active key below). Guard
            // before clearing so the snapshot is not lost without confirmation.
            const active = progress.getActive();
            const activeCaseId = active?.caseId ? String(active.caseId) : "";
            if (activeCaseId) {
                if (typeof window !== "undefined" && typeof window.confirm === "function") {
                    if (!window.confirm("A case is already in progress. Starting an exam run will replace your saved progress. Continue?")) return;
                } else {
                    return; // fail closed: no confirm surface
                }
            }
        }
        const run = {
            attemptId: `exam-${Date.now()}`,
            ids: examRunIds.slice(),
            index: 0,
            durationMinutes: examDuration,
            results: {},
            startedAt: Date.now()
        };
        try { progress.saveExam(run); progress.clearActive(); } catch (err) { logger.warn("CCS: failed to save exam run", { error: String(err?.message || err) }, LOG); }
        setActiveResume(null);
        setExamRun(run);
        const first = cases.find(c => c.id === run.ids[0]);
        if (first) openCase(first, null, run);
    }, [progress, starting, examRunIds, examDuration, examRun, cases, openCase]);

    const resumeExamRun = React.useCallback(() => {
        if (!examRun || !Array.isArray(examRun.ids) || examRun.index >= examRun.ids.length) return;
        const caseId = examRun.ids[examRun.index];
        const summary = cases.find(c => c.id === caseId);
        if (!summary) {
            toastApi.error("The current exam case is missing from this resource.");
            return;
        }
        const snap = activeResume && activeResume.caseId === caseId ? activeResume : null;
        openCase(summary, snap, examRun);
    }, [examRun, cases, activeResume, openCase]);

    const discardExamRun = React.useCallback(() => {
        if (progress) {
            try { progress.clearExam(); } catch (_) {}
        }
        setExamRun(null);
    }, [progress]);

    // Completed single case debrief
    if (selected?.caseObj && debrief) {
        const currentId = selected.caseObj.id;
        const currentIndex = cases.findIndex(c => c.id === currentId);
        const nextSummary = currentIndex >= 0 ? cases[currentIndex + 1] || null : null;
        return jsx(CaseDebrief, {
            engine: debrief.engine,
            caseObj: debrief.caseObj,
            state: debrief.state,
            score: debrief.score,
            review: debrief.review,
            mode: debrief.learningMode,
            hints: debrief.hints,
            onRetry: () => {
                const summary = cases.find(c => c.id === currentId);
                if (summary) openCase(summary, null, null);
            },
            onNext: nextSummary ? () => openCase(nextSummary, null, null) : null,
            onClose: () => {
                setDebrief(null);
                setSelected(null);
                onChromeHiddenChange && onChromeHiddenChange(false);
                refreshResume();
            }
        });
    }

    // Running case
    if (selected?.caseObj && selected?.engine) {
        const activeExamRun = selected.examRun && typeof selected.examRun === "object" ? selected.examRun : null;
        return jsx("div", { className: "ccs-root ccs-root-session", children:
            jsxs("div", { className: "ccs-session-shell", children: [
                jsx(CaseWorkspace, {
                    key: `${selected.caseObj.id}:${selected.resumeSnapshot?.savedAt || "new"}:${activeExamRun?.attemptId || "single"}:${activeExamRun?.index ?? 0}`,
                    engine: selected.engine,
                    caseObj: selected.caseObj,
                    restoreSnapshot: selected.resumeSnapshot || null,
                    durationMinutes: selected.durationMinutes,
                    learningMode: selected.learningMode,
                    isExamRun: !!activeExamRun,
                    examIndex: activeExamRun ? Math.max(0, Number(activeExamRun.index) || 0) : 0,
                    examTotal: activeExamRun && Array.isArray(activeExamRun.ids) ? activeExamRun.ids.length : 0,
                    onSaveActive: handleSaveActive,
                    onClearActive: handleClearActive,
                    onFinish: completeSelectedCase,
                    onExitPractice: closeCase,
                    onExitExamToDashboard: closeCase
                })
            ] })
        });
    }

    // Case list for selected resource
    if (selectedBank) {
        if (examRun && Array.isArray(examRun.ids) && examRun.ids.length && examRun.index >= examRun.ids.length) {
            return jsx(ExamSummary, {
                cases,
                examRun,
                onClose: () => {
                    discardExamRun();
                    setCaseQuery("");
                    setSystemFilter("");
                    setLocFilter("");
                    setError("");
                }
            });
        }
        const total = filteredCases.length;
        return jsxs("div", { className: "h-full flex flex-col overflow-hidden mm-tab-root bg-[var(--bg-primary)]", children: [
            jsx(TabPageHeader, {
                icon: selectedBank.iconUrl
                    ? jsx("img", { src: selectedBank.iconUrl, alt: "", "data-no-intercept": "true", style: { width: 20, height: 20, objectFit: "contain", borderRadius: 4 } })
                    : jsx(StethoscopeIcon, { size: 20 }),
                title: selectedBank.title,
                subtitle: "Choose a case to begin the simulation",
                onBack: () => { setLoadingCases(false); setSelectedBankId(""); setCaseQuery(""); setSystemFilter(""); setLocFilter(""); setCases([]); setSystems([]); setExamMeta({ ids: [], minutes: [] }); setExamRun(null); setError(""); },
                actions: jsx("div", { className: "mm-tab-header-search", children:
                    jsx(TabSearchBar, { value: caseQuery, onChange: e => setCaseQuery(e.target.value), placeholder: "Search cases..." })
                })
            }),
            jsx("div", { className: "flex-1 overflow-y-auto", style: { WebkitOverflowScrolling: "touch", overscrollBehavior: "contain" }, children: jsxs("div", { className: "max-w-6xl mx-auto py-4 md:py-8 pb-8 px-4 sm:px-6 lg:px-8", children: [
                jsx("div", { className: "mb-6", children: jsx(TabCountLine, { count: total, singular: "case", plural: "cases" }) }),
                jsxs("div", { className: "ccs-filters-row", children: [
                    jsxs("label", { className: "ccs-filter", children: [
                        jsx("span", { children: "System" }),
                        jsxs("select", { className: "ccs-select", value: systemFilter, onChange: e => setSystemFilter(e.target.value), children: [
                            jsx("option", { value: "", children: "All systems" }),
                            (systems.length ? systems : normalizeSystems([...new Set(cases.map(c=>c.system).filter(Boolean))].sort())).map(s => jsx("option", { value: s.system, children: `${s.system}${s.count ? ` (${s.count})` : ""}` }, s.system))
                        ] })
                    ] }),
                    jsxs("label", { className: "ccs-filter", children: [
                        jsx("span", { children: "Location" }),
                        jsxs("select", { className: "ccs-select", value: locFilter, onChange: e => setLocFilter(e.target.value), children: [
                            jsx("option", { value: "", children: "All locations" }),
                            ...Object.keys(LOCATIONS).map(loc => jsx("option", { value: loc, children: LOCATIONS[loc] }, loc))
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

                mode === "exam" ? jsxs("div", { className: "ccs-exam-bar", children: [
                    examRun && Array.isArray(examRun.ids) && examRun.index < examRun.ids.length
                        ? jsxs("div", { className: "ccs-exam-run", children: [
                            jsxs("div", { children: [
                                jsx("strong", { children: `Exam run in progress · Case ${examRun.index + 1} of ${examRun.ids.length}` }),
                                jsx("div", { className: "ccs-muted ccs-small", children: `${examRun.durationMinutes || 10} min per case · no hints, no inter-case debrief` })
                            ] }),
                            jsxs("div", { className: "ccs-resume-actions", children: [
                                jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", disabled: starting, onClick: resumeExamRun, children: "Resume Exam" }),
                                jsx("button", { type: "button", className: "ccs-btn", onClick: discardExamRun, children: "Discard" })
                            ] })
                        ] })
                        : null,
                    jsxs("div", { className: "ccs-exam-start-row", children: [
                        jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", disabled: starting || !examRunIds.length, onClick: startExamRun, children: `Start exam run (${examRunIds.length} cases · ${examDuration} min each)` }),
                        jsx("span", { className: "ccs-muted ccs-small", children: "Full simulation: fixed case order, no hints, summary after the last case." })
                    ] })
                ] }) : null,

                activeResume && activeResume.caseId ? jsx("div", { className: "ccs-resume", children:
                    jsxs("div", { className: "ccs-resume-inner", children: [
                        jsxs("div", { children: [
                            jsx("div", { className: "ccs-resume-title", children: "Case in progress" }),
                            jsx("div", { className: "ccs-muted ccs-small", children: `Resume ${activeResume.caseId}${activeResume.savedAt ? ` · saved ${new Date(activeResume.savedAt).toLocaleString()}` : ""}` })
                        ] }),
                        jsxs("div", { className: "ccs-resume-actions", children: [
                            jsx("button", { type: "button", className: "ccs-btn ccs-btn-primary", disabled: starting, onClick: () => {
                                const summary = cases.find(c => c.id === activeResume.caseId) || { id: activeResume.caseId };
                                const examContext = examRun && Array.isArray(examRun.ids) && examRun.ids[examRun.index] === activeResume.caseId ? examRun : null;
                                openCase(summary, activeResume, examContext);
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

                !loadingCases && !error && filteredCases.length === 0 ? jsx(TabEmptyState, { icon: jsx(StethoscopeIcon, { size: 28 }), title: cases.length === 0 ? "No cases found" : "No matching cases", message: cases.length === 0 ? "This CCS resource has no readable cases. If the resource was just imported, try reopening it or re-importing the ZIP." : "Try a different search or filter." }) : null,

                jsx("div", { className: "mm-tab-grid", children: filteredCases.map(c => {
                    const row = progress ? progress.getCase(c.id) : null;
                    const display = displayScoreForRow(row);
                    const hasRealName = !!c.patientName && !/^Case(\s|$)/.test(String(c.patientName).trim());
                    const agePart = c.patientAgeYears ? `${c.patientAgeYears}y` : (c.patientAgeDays != null ? `${c.patientAgeDays}d` : "");
                    const patientParts = [];
                    if (hasRealName) patientParts.push(c.patientName);
                    if (agePart) patientParts.push(agePart);
                    if (c.patientSex) patientParts.push(String(c.patientSex));
                    const patientLine = patientParts.join(" · ");
                    return jsxs("button", {
                        type: "button",
                        className: "mm-tab-card ccs-case-card",
                        onClick: () => openCase(c),
                        disabled: starting,
                        children: [
                            jsxs("div", { className: "mm-tab-card-top ccs-case-card-top", children: [
                                jsx("span", { className: "ccs-case-rank", children: `#${c.rank || "—"}` }),
                                display ? jsx("span", { className: "ccs-score-pill", ...(display.assisted ? { title: "Best score with hints (assisted)" } : {}), children: display.assisted ? `${display.score}% assisted` : `${display.score}%` }) : null
                            ] }),
                            jsxs("div", { className: "ccs-case-meta", children: [
                                jsx("span", { className: "ccs-pill", children: c.locationLabel }),
                                jsx("span", { className: "ccs-pill", children: c.system || "General" })
                            ] }),
                            jsx("div", { className: "ccs-case-vig", children: c.vignette || "No vignette." }),
                            patientLine ? jsx("div", { className: "ccs-case-patient ccs-mono", children: patientLine }) : null,
                            jsxs("div", { className: "mm-tab-card-footer ccs-case-footer", children: [
                                jsx("span", { className: "ccs-muted ccs-small", children: c.durationMinutes ? `${c.durationMinutes} min sim` : "Simulation" }),
                                jsxs("span", { className: "ccs-open-link", children: [jsx(PlayIcon, { size: 13 }), mode === "exam" ? " Start exam" : " Start practice"] })
                            ] })
                        ]
                    }, c.id);
                }) })
            ] }) })
        ] });
    }

    // Resource cards (default)
    return jsxs("div", { className: "h-full flex flex-col overflow-hidden mm-tab-root bg-[var(--bg-primary)]", children: [
        jsx(TabPageHeader, {
            icon: jsx(StethoscopeIcon, { size: 20 }),
            title: "Clinical Case Simulations",
            subtitle: "USMLE Step 3 Style CCS Exams",
            onBack,
            actions: jsx("div", { className: "mm-tab-header-search", children:
                jsx(TabSearchBar, { value: bankQuery, onChange: e => setBankQuery(e.target.value), placeholder: "Search CCS resources..." })
            })
        }),
        jsx("div", { className: "flex-1 overflow-y-auto", style: { WebkitOverflowScrolling: "touch", overscrollBehavior: "contain" }, children: jsxs("div", { className: "max-w-6xl mx-auto py-4 md:py-8 pb-8 px-4 sm:px-6 lg:px-8", children: [
            jsx("div", { className: "mb-6", children: jsx(TabCountLine, { count: filteredBanks.length, singular: "resource", plural: "resources" }) }),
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
                action: banks.length === 0 && typeof onNavigateToResources === "function" ? jsx("button", { type: "button", className: "mm-btn mm-btn--primary", onClick: onNavigateToResources, children: "Open Resources" }) : undefined
            }) : null,
            jsx("div", { className: "mm-tab-grid mm-tab-grid-library", children:
                filteredBanks.map(bank => jsx(ResourceCard, { bank, onOpen: (b) => {
                    logger.info("CCS: resource selected", { bankId: b.id, title: b.title }, LOG);
                    setLoadingCases(true);
                    setSelectedBankId(b.id);
                    setCaseQuery("");
                    setSystemFilter("");
                    setLocFilter("");
                    setError("");
                } }, bank.id))
            })
        ] }) })
    ] });
}
