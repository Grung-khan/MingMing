// ----------------------------------------------------------------
// resource-manager-screen.js — installed resources & storage
// ----------------------------------------------------------------
// One place to import, refresh, inspect and delete installed resources.
// Groups: Notebook, Libraries, Question Banks, Flashcards, Unknown / Other. Shows real
// on-disk usage on Tauri (browser storage estimates on the web) and
// permanently deletes a resource plus its saved progress after a warning.
//
// Exports: ResourceManagerScreen (named + default)
// Imports: vendor.js, logger.js, unified-resource-manager.js,
//          wasm-runtime.js, ui-components.js, shared-components.js,
//          resource-progress.js
// Used by: ui-components.js (lazy screen for NAV_MODES.ResourceManagement)
// ----------------------------------------------------------------

import {
    r as React,
    b as jsxRuntime,
    bh as DatabaseIcon,
    az as HardDriveIcon,
    am as DownloadIcon,
    y as RefreshIcon,
    aY as LockIcon,
    aZ as TrashIcon,
    X as XIcon,
    aQ as ChevronRightIcon,
    c1 as NotebookIcon,
    aN as LayersIcon,
    aK as BrainIcon,
    a7 as AlertIcon
} from "./vendor.js";
import { logger } from "./logger.js";
import { LS_KEYS } from "./constants.js";
import { unifiedResourceManager, readImportedResources, writeImportedResources } from "./unified-resource-manager.js";
import { deleteDatabaseFile, storageBreakdown } from "./wasm-runtime.js";
import { ImportProgressModal } from "./ui-components.js";
import { TabPageHeader, TabSearchBar, TabCountLine, TabEmptyState, LibraryBookIcon } from "./shared-components.js";
import { purgeResourceProgress } from "./resource-progress.js";
import { ADAPTER_KEY, normalizeAdapterKey } from "./platform-keys.js";

const jsx = jsxRuntime.jsx;
const jsxs = jsxRuntime.jsxs;
const NOTEBOOK_ID = "notebook";

const invokeNative = (command, args) => {
    const tauri = typeof window !== "undefined" ? window.__TAURI__ : null;
    const invoke = tauri && (tauri.core?.invoke || tauri.invoke);
    return invoke ? invoke.call(tauri.core || tauri, command, args) : Promise.reject(new Error("native only"));
};
const isNative = () => {
    const tauri = typeof window !== "undefined" ? window.__TAURI__ : null;
    return !!(tauri && (tauri.core?.invoke || tauri.invoke));
};

const formatBytes = bytes => {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    const units = ["KB", "MB", "GB", "TB"];
    let value = n / 1024, unit = 0;
    while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
    return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
};

const resourceId = resource => String(resource?.id || resource?.resourceId || "");
const isNotebook = resource => resourceId(resource).toLowerCase() === NOTEBOOK_ID || resource?.manifest?.resourceId === NOTEBOOK_ID;
const resourceType = resource => String(resource?.manifest?.type || resource?.type || "").toLowerCase();
const resourceAdapter = resource => String(resource?.manifest?.adapter || resource?.adapter || "").toLowerCase();
const isLibrary = resource => ["library", "book", "libraries"].includes(resourceType(resource)) || [ADAPTER_KEY.ARTICLE, ADAPTER_KEY.ARTICLE_PARTS, ADAPTER_KEY.DRUG_REFERENCE, ADAPTER_KEY.TEXTBOOK].includes(normalizeAdapterKey(resourceAdapter(resource)));
const isCCS = resource => resourceType(resource) === "ccs" || resourceAdapter(resource) === "ccs";

const GROUPS = [
    { id: "libraries", label: "Libraries", icon: LibraryBookIcon, match: r => !isNotebook(r) && isLibrary(r) },
    { id: "banks", label: "Question Banks", icon: BrainIcon, match: r => !isNotebook(r) && resourceType(r) === "qbank" },
    { id: "ccs", label: "CCS Cases", icon: BrainIcon, match: r => !isNotebook(r) && isCCS(r) },
    { id: "flashcards", label: "Flashcards", icon: LayersIcon, match: r => !isNotebook(r) && (resourceType(r) === "flashcard" || resourceAdapter(r) === "flashcard") },
    { id: "notebook", label: "Notebook", icon: NotebookIcon, match: isNotebook },
    { id: "other", label: "Unknown / Other", icon: AlertIcon, match: () => true }
];

const groupFor = resource => {
    const hit = GROUPS.find(g => g.match(resource));
    if (hit) return hit.id;
    return "other";
};

function ResourceRow({ resource, usage, onDetails, onDelete, integrity }) {
    const notebook = isNotebook(resource);
    const name = resource.display_name || resource.name || resourceId(resource);
    const publisher = resource.manifest?.publisher || resource.author || "";
    const version = resource.manifest?.version || resource.version || "";
    const bytes = usage?.bytes;
    const sizeLabel = bytes == null ? "…" : (usage?.estimated ? "~" : "") + formatBytes(bytes);
    return jsx("div", {
        className: "mm-rm-row",
        children: [
            jsx("span", { className: "mm-rm-row-icon", children: jsx(DatabaseIcon, { size: 16 }) }),
            jsxs("div", { className: "mm-rm-row-main", children: [
                jsx("div", { className: "mm-rm-row-name", children: name }),
                jsxs("div", { className: "mm-rm-row-meta", children: [
                    jsx("span", { className: "mm-rm-row-id", children: resourceId(resource) }),
                    publisher && jsx("span", { children: publisher }),
                    version && jsx("span", { children: `v${version}` }),
                    notebook && jsx("span", { className: "mm-rm-row-protected", children: "protected" }),
                    integrity && jsx("span", { className: "mm-rm-row-badge mm-rm-row-badge--" + integrity.level, children: integrity.label })
                ] })
            ] }),
            jsx("span", { className: "mm-rm-row-size", children: sizeLabel }),
            jsx("button", { type: "button", className: "mm-icon-btn", title: "Details", "aria-label": `Details for ${name}`, onClick: () => onDetails(resource), children: jsx(ChevronRightIcon, { size: 16 }) }),
            notebook
                ? jsx("span", { className: "mm-rm-row-lock", title: "The notebook cannot be deleted", children: jsx(LockIcon, { size: 14 }) })
                : jsx("button", { type: "button", className: "mm-icon-btn mm-rm-danger", title: "Delete resource", "aria-label": `Delete ${name}`, onClick: () => onDelete(resource), children: jsx(TrashIcon, { size: 15 }) })
        ]
    });
}

function ResourceDetailsModal({ resource, usage, onClose }) {
    const manifest = resource.manifest || {};
    const rows = [
        ["Resource id", resourceId(resource)],
        ["Type", resourceType(resource) || "unknown"],
        ["Adapter", resourceAdapter(resource) || "unknown"],
        ["Publisher", manifest.publisher || resource.author || "—"],
        ["Version", manifest.version || resource.version || "—"],
        ["Storage", usage?.bytes == null ? "unknown" : formatBytes(usage.bytes)],
        ["Files", usage?.files == null ? "unknown" : String(usage.files)],
        ["Primary DB", resource.localFile || manifest.primaryDb || "—"],
        ["Path", resource.storage_path || "—"]
    ];
    return jsx("div", {
        className: "mm-settings-modal-overlay",
        onMouseDown: e => { if (e.target === e.currentTarget) onClose(); },
        children: jsxs("div", {
            className: "mm-settings-modal",
            role: "dialog",
            "aria-modal": "true",
            "aria-label": "Resource details",
            children: [
                jsxs("div", { className: "mm-settings-modal-head", children: [
                    jsxs("div", { children: [
                        jsx("h3", { children: resource.display_name || resource.name || resourceId(resource) }),
                        jsx("p", { children: "Installed resource details" })
                    ] }),
                    jsx("button", { type: "button", className: "mm-icon-btn", onClick: onClose, "aria-label": "Close", children: jsx(XIcon, { size: 16 }) })
                ] }),
                jsxs("div", { className: "mm-settings-modal-body", children: [
                    jsx("div", { className: "mm-rm-details", children: rows.map(([label, value]) => jsxs("div", { className: "mm-rm-detail-row", children: [
                        jsx("span", { children: label }),
                        jsx("code", { children: value })
                    ] }, label)) }),
                    Object.keys(manifest).length > 0 && jsxs("div", { className: "mm-rm-manifest", children: [
                        jsx("div", { className: "mm-rm-section-title", children: "manifest.json" }),
                        jsx("pre", { children: JSON.stringify(manifest, null, 2) })
                    ] })
                ] }),
                jsx("div", { className: "mm-settings-modal-foot", children: jsx("button", { type: "button", className: "mm-btn mm-btn--primary", onClick: onClose, children: "Done" }) })
            ]
        })
    });
}

function DeleteResourceDialog({ resource, usage, onCancel, onConfirm, busy }) {
    const name = resource.display_name || resource.name || resourceId(resource);
    return jsx("div", {
        className: "mm-settings-modal-overlay",
        onMouseDown: e => { if (e.target === e.currentTarget && !busy) onCancel(); },
        children: jsxs("div", {
            className: "mm-settings-modal mm-rm-confirm",
            role: "alertdialog",
            "aria-modal": "true",
            "aria-label": "Delete resource",
            children: [
                jsxs("div", { className: "mm-settings-modal-head", children: [
                    jsxs("div", { children: [
                        jsx("h3", { children: "Delete resource?" }),
                        jsx("p", { children: "This cannot be undone." })
                    ] }),
                    jsx(AlertIcon, { size: 18 })
                ] }),
                jsxs("div", { className: "mm-settings-modal-body", children: [
                    jsx("p", { className: "mm-rm-confirm-name", children: name }),
                    jsxs("div", { className: "mm-rm-details", children: [
                        ["Resource id", resourceId(resource)],
                        ["Storage", usage?.bytes == null ? "unknown" : formatBytes(usage.bytes)],
                        ["Path", resource.storage_path || "local-databases/" + resourceId(resource)]
                    ].map(([label, value]) => jsxs("div", { className: "mm-rm-detail-row", children: [
                        jsx("span", { children: label }),
                        jsx("code", { children: value })
                    ] }, label)) }),
                    jsx("p", { className: "mm-rm-warning", children: "The resource files are permanently removed from local-databases, together with its saved progress, highlights, answers and session data. Re-importing the original package brings the content back, but not that saved data." })
                ] }),
                jsxs("div", { className: "mm-settings-modal-foot", children: [
                    jsx("button", { type: "button", className: "mm-btn", disabled: busy, onClick: onCancel, children: "Cancel" }),
                    jsx("button", { type: "button", className: "mm-btn mm-rm-delete-btn", disabled: busy, onClick: onConfirm, children: busy ? "Deleting…" : "Delete permanently" })
                ] })
            ]
        })
    });
}

// Conservative health badge: missing manifest or no files at all.
function integrityOf(resource) {
    if (isNotebook(resource)) return null;
    if (!resource.manifest) return { level: "warn", label: "no manifest" };
    const files = Array.isArray(resource.files) ? resource.files : [];
    if (files.length === 0) return { level: "bad", label: "no files" };
    return { level: "ok", label: "ok" };
}

export function ResourceManagerScreen({ onBack }) {
    const [resources, setResources] = React.useState([]);
    const [usage, setUsage] = React.useState({});
    const [loading, setLoading] = React.useState(true);
    const [query, setQuery] = React.useState("");
    const [sortBy, setSortBy] = React.useState("name");
    const [message, setMessage] = React.useState("");
    const [details, setDetails] = React.useState(null);
    const [deleteTarget, setDeleteTarget] = React.useState(null);
    const [deleting, setDeleting] = React.useState(false);
    const [importing, setImporting] = React.useState(false);
    const [importProgress, setImportProgress] = React.useState(null);
    const [usageVersion, setUsageVersion] = React.useState(0);
    const [refreshing, setRefreshing] = React.useState(false);
    const abortRef = React.useRef(null);

    const loadResources = React.useCallback(async () => {
        setLoading(true);
        try {
            const catalog = await unifiedResourceManager.getCatalog();
            setResources(Array.isArray(catalog) ? catalog : []);
        } catch (e) {
            logger.error("Failed to load the resource catalog", e, "ResourceManager");
            setResources([]);
        } finally {
            setLoading(false);
        }
    }, []);

    React.useEffect(() => { loadResources(); }, [loadResources]);

    React.useEffect(() => {
        let alive = true;
        (async () => {
            try {
                let next = {};
                if (isNative()) {
                    const rows = await invokeNative("local_resource_usage");
                    for (const row of rows || []) next[String(row.id)] = { bytes: Number(row.bytes) || 0, files: Number(row.files) || 0 };
                } else {
                    const breakdown = await storageBreakdown();
                    for (const [id, bytes] of Object.entries(breakdown || {})) next[String(id)] = { bytes: Number(bytes) || 0, files: null };
                }
                if (alive) setUsage(next);
            } catch (e) {
                logger.warn("Failed to read resource usage", e, "ResourceManager");
            }
        })();
        return () => { alive = false; };
    }, [usageVersion, resources.length]);

    // Native sizes come from the filesystem; elsewhere fall back to the size
    // the package declared, marked with "~".
    const usageFor = React.useCallback(resource => {
        const measured = usage[resourceId(resource)];
        if (measured && measured.bytes != null) return measured;
        const declared = Number(resource.manifest?.sizeBytes || resource.sizeBytes);
        return Number.isFinite(declared) && declared > 0 ? { bytes: declared, files: null, estimated: true } : undefined;
    }, [usage]);

    const refresh = async () => {
        if (refreshing) return;
        setRefreshing(true);
        try {
            localStorage.removeItem("mingming_qbank_metadata_cache"); // best-effort cache
            localStorage.removeItem(LS_KEYS.RESOURCE_CATALOG_CACHE); // best-effort cache
            if (isNative()) localStorage.removeItem("MM_imported_resources_catalog"); // best-effort cache
            for (const key of Object.keys(localStorage)) {
                if (key.startsWith("resource_catalog_cache_")) localStorage.removeItem(key); // best-effort cache
                if (key.startsWith(LS_KEYS.resourceManifest(""))) localStorage.removeItem(key); // best-effort cache
            }
            try {
                if (window.__MM_CATALOG__ && window.__MM_CATALOG__.resetCatalogCache) window.__MM_CATALOG__.resetCatalogCache();
            } catch (e) { logger.warn("Catalog cache reset failed", e, "ResourceManager"); }
            try {
                if (typeof unifiedResourceManager.refreshCatalog === "function") await unifiedResourceManager.refreshCatalog();
            } catch (e) { logger.warn("Catalog refresh failed", e, "ResourceManager"); }
            await loadResources();
            setUsageVersion(v => v + 1);
        } catch (e) {
            logger.error("Refresh failed", e, "ResourceManager");
        } finally {
            setRefreshing(false);
        }
    };

    const importZip = async () => {
        setImporting(true);
        setMessage("Starting import…");
        const controller = new AbortController();
        abortRef.current = controller;
        const progressCb = state => {
            setImportProgress(state);
            if (state.detail) { setMessage(state.detail); return; }
            if (state.phase === "importing") setMessage("Importing…");
            else if (state.phase === "scanning") setMessage("Scanning…");
            else if (state.phase === "reading") setMessage("Reading file…");
            else if (state.phase === "parsing") setMessage("Parsing archive…");
            else if (state.phase === "extracting") setMessage("Extracting files…");
            else if (state.phase === "registering") setMessage("Registering resource…");
            else if (state.phase === "copying") {
                const pct = state.total > 0 ? Math.round(state.done / state.total * 100) : 0;
                setMessage(`Copying ${state.done}/${state.total} — ${pct}%`);
            }
        };
        try {
            const result = await unifiedResourceManager.importDatabaseZipFromPicker(progressCb, { signal: controller.signal });
            if (result && result.cancelled) {
                setImportProgress(null);
                setMessage("Import cancelled.");
                return;
            }
            const count = result && result.count ? result.count : 0;
            setImportProgress({ phase: "done", detail: count > 0 ? `Imported ${count} resource(s)` : "No resources imported" });
            setMessage(count > 0 ? `Imported ${count} resource(s).` : "No resources imported.");
            if (count > 0) {
                    await loadResources();
                setUsageVersion(v => v + 1);
            }
        } catch (e) {
            logger.error("ZIP import failed", e, "ResourceManager");
            const raw = e && e.message ? e.message : "Failed to import ZIP package.";
            let text = raw;
            if (raw.includes("USER_CANCELLED")) text = "Import cancelled.";
            if (raw.includes("ZIP_STRUCTURE_INVALID")) text = "Invalid ZIP structure. The ZIP must contain one top-level folder.";
            if (raw.includes("NO_DATABASE_FILE_FOUND")) text = "No .db/.sqlite/.sqlite3/.bin file found in the ZIP.";
            setImportProgress({ phase: "error", detail: text });
            setMessage(text);
        } finally {
            abortRef.current = null;
            setImporting(false);
        }
    };

    const abortImport = () => {
        if (abortRef.current) {
            abortRef.current.abort();
            abortRef.current = null;
        }
        setImportProgress({ phase: "error", detail: "Import cancelled." });
        setImporting(false);
    };

    const confirmDelete = async () => {
        if (!deleteTarget) return;
        const id = resourceId(deleteTarget);
        const name = deleteTarget.display_name || deleteTarget.name || id;
        setDeleting(true);
        try {
            if (isNative()) {
                await invokeNative("delete_local_resource", { resourceId: id });
            } else {
                await unifiedResourceManager.deleteResource(id);
                try { await deleteDatabaseFile(id); } catch (e) { logger.warn("Could not delete the browser database file", e, "ResourceManager"); }
                try {
                    writeImportedResources(readImportedResources().filter(x => String(x && (x.id || x.resourceId)) !== id));
                } catch (e) { logger.warn("Could not update the imported-resource list", e, "ResourceManager"); }
            }
        } catch (e) {
            logger.error("Failed to delete resource files", e, "ResourceManager");
            setMessage(`Could not delete ${name}: ${e && e.message || e}`);
            setDeleting(false);
            return;
        }
        // The files are gone. Everything below is best effort and must not
        // turn a successful deletion into an error.
        try {
            await purgeResourceProgress(id);
        } catch (e) {
            logger.warn("Resource deleted, but its saved data could not be fully purged", e, "ResourceManager");
        }
        try { localStorage.removeItem(LS_KEYS.RESOURCE_CATALOG_CACHE); } catch (_) {} // best-effort cache
        setMessage(`Deleted ${name}. Its saved progress was removed too.`);
        setDeleteTarget(null);
        setDeleting(false);
        await loadResources();
        setUsageVersion(v => v + 1);
    };

    const visible = React.useMemo(() => {
        const q = query.trim().toLowerCase();
        let list = resources.filter(resource => {
            if (!q) return true;
            const hay = [resource.display_name, resource.name, resourceId(resource), resource.manifest?.publisher, resource.manifest?.adapter, resourceType(resource)].join(" ").toLowerCase();
            return hay.includes(q);
        });
        const size = resource => usage[resourceId(resource)]?.bytes ?? -1;
        list = [...list].sort((a, b) => sortBy === "size"
            ? size(b) - size(a)
            : String(a.display_name || a.name || resourceId(a)).localeCompare(String(b.display_name || b.name || resourceId(b))));
        return list;
    }, [resources, query, sortBy, usage]);

    const groups = React.useMemo(() => GROUPS.map(group => {
        const rows = visible.filter(r => groupFor(r) === group.id);
        const bytes = rows.reduce((sum, r) => sum + (usageFor(r)?.bytes || 0), 0);
        return { ...group, rows, bytes };
    }), [visible, usageFor]);

    const totalBytes = resources.reduce((sum, r) => sum + (usageFor(r)?.bytes || 0), 0);
    const hasSizes = resources.some(r => usageFor(r)?.bytes != null);

    return jsx("div", {
        className: "h-full flex flex-col overflow-hidden mm-tab-root bg-[var(--bg-primary)]",
        children: [
            jsx(TabPageHeader, {
                onBack,
                icon: jsx(DatabaseIcon, { size: 20 }),
                title: "Resources",
                subtitle: "Installed content & storage",
                actions: jsxs("div", { className: "mm-tab-header-search-group", children: [
                    jsx("div", { className: "mm-tab-header-search", children: jsx(TabSearchBar, { placeholder: "Search resources...", value: query, onChange: e => setQuery(e.target.value) }) }),
                    jsxs("button", { type: "button", className: "mm-btn", onClick: refresh, disabled: refreshing, children: [jsx(RefreshIcon, { size: 14, className: refreshing ? "mm-rm-spin" : undefined }), jsx("span", { className: "mm-label-collapse", children: refreshing ? "Refreshing…" : "Refresh" })] }),
                    jsxs("button", { type: "button", className: "mm-btn mm-btn--primary", onClick: importZip, disabled: importing, children: [jsx(DownloadIcon, { size: 14 }), jsx("span", { className: "mm-label-collapse", children: importing ? "Importing…" : "Import" })] })
                ] })
            }),
            jsx("div", { className: "flex-1 overflow-y-auto", children: jsxs("div", { className: "max-w-6xl mx-auto py-4 md:py-8 pb-8 px-4 sm:px-6 lg:px-8", children: [
                jsxs("div", { className: "mm-rm-summary", children: [
                    jsxs("div", { className: "mm-rm-total", children: [
                        jsx(HardDriveIcon, { size: 18 }),
                        jsx("span", { children: hasSizes ? formatBytes(totalBytes) : "Storage unavailable" }),
                        jsx("small", { children: `${resources.length} resource${resources.length === 1 ? "" : "s"}` })
                    ] }),
                    jsx("div", { className: "mm-rm-group-totals", children: groups.map(group => jsxs("span", { className: "mm-rm-group-total", children: [
                        jsx(group.icon, { size: 13 }),
                        jsx("span", { className: "mm-label-collapse", children: group.label }),
                        jsx("b", { children: formatBytes(group.bytes) })
                    ] }, group.id)) })
                ] }),
                jsxs("div", { className: "mm-rm-toolbar-row", children: [
                    jsx(TabCountLine, { count: visible.length, singular: "resource", plural: "resources" }),
                    jsxs("div", { className: "mm-rm-sort", children: [
                        jsx("span", { children: "Sort" }),
                        jsx("button", { type: "button", className: "mm-rm-sort-btn" + (sortBy === "name" ? " is-active" : ""), onClick: () => setSortBy("name"), children: "Name" }),
                        jsx("button", { type: "button", className: "mm-rm-sort-btn" + (sortBy === "size" ? " is-active" : ""), onClick: () => setSortBy("size"), children: "Size" })
                    ] })
                ] }),
                message && jsx("p", { className: "mm-rm-message", children: message }),
                loading && jsx("div", { className: "mm-skeleton-stack", "aria-hidden": "true", children: [0, 1, 2].map(i => jsx("div", { className: "mm-skeleton", style: { height: 46 } }, i)) }),
                !loading && visible.length === 0 && jsx(TabEmptyState, {
                    icon: jsx(DatabaseIcon, { size: 32 }),
                    title: query ? "No resources found" : "No resources installed",
                    message: query ? "Try a different search." : "Import a database ZIP to get started.",
                    action: !query && jsx("button", { type: "button", className: "mm-btn mm-btn--primary mt-2", onClick: importZip, children: "Import a resource" })
                }),
                !loading && groups.filter(g => g.rows.length > 0).map(group => jsxs("section", { className: "mm-rm-group", children: [
                    jsxs("h2", { className: "mm-rm-group-title", children: [
                        jsx(group.icon, { size: 14 }),
                        jsx("span", { children: group.label }),
                        jsx("em", { children: group.rows.length }),
                        jsx("b", { children: formatBytes(group.bytes) })
                    ] }),
                    jsx("div", { className: "mm-rm-rows", children: group.rows.map(resource => jsx(ResourceRow, {
                        resource,
                        usage: usageFor(resource),
                        integrity: integrityOf(resource),
                        onDetails: setDetails,
                        onDelete: setDeleteTarget
                    }, resourceId(resource))) })
                ] }, group.id))
            ] }) }),
            details && jsx(ResourceDetailsModal, { resource: details, usage: usageFor(details), onClose: () => setDetails(null) }),
            deleteTarget && jsx(DeleteResourceDialog, {
                resource: deleteTarget,
                usage: usageFor(deleteTarget),
                busy: deleting,
                onCancel: () => setDeleteTarget(null),
                onConfirm: confirmDelete
            }),
            jsx(ImportProgressModal, {
                isOpen: !!importProgress,
                phase: importProgress && importProgress.phase,
                detail: importProgress && importProgress.detail,
                done: importProgress && importProgress.done,
                total: importProgress && importProgress.total,
                currentFile: importProgress && importProgress.fileName,
                resourceName: null,
                onAbort: abortImport,
                onClose: () => setImportProgress(null)
            })
        ]
    });
}

export default ResourceManagerScreen;
