// ----------------------------------------------------------------
// notebook-screen.js — Notebook home tab
// ----------------------------------------------------------------
// Lists every saved note grouped by topic/subtopic, opens a note in the
// default article reader (the notebook DB is a normal library resource),
// and hosts the compact notes editor.
//
// Exports: NotebookScreen (named + default)
// Imports: vendor.js, notes-service.js, notes-editor.js,
//          shared-components.js (tab page primitives),
//          DatabaseReaderAdapter.js (reader + catalog helpers)
// Used by: ui-components.js (lazy screen for NAV_MODES.Notebook)
// ----------------------------------------------------------------

import {
    r as React,
    b as jsxRuntime,
    ba as PlusIcon,
    bV as PencilIcon,
    aZ as TrashIcon,
    aQ as ChevronRightIcon,
    c1 as NotebookIcon,
    X as XIcon,
    B as CheckIcon,
    an as ChevronDownIcon
} from "./vendor.js";
import { logger } from "./logger.js";
import * as Notes from "./notes-service.js";
import { NotesEditor, NotesSelect } from "./notes-editor.js";
import { TabPageHeader, TabCountLine, TabSearchBar, TabEmptyState } from "./shared-components.js";
import { DatabaseReaderAdapter, buildCatalogItems, GetItemDatabaseConfig, readerService } from "./DatabaseReaderAdapter.js";

const jsx = jsxRuntime.jsx;

const formatDate = value => {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

export function NotebookScreen({ onBack }) {
    const [notes, setNotes] = React.useState([]);
    const [topics, setTopics] = React.useState([]);
    const [query, setQuery] = React.useState("");
    const [topicFilter, setTopicFilter] = React.useState("");
    const [loading, setLoading] = React.useState(true);
    const [error, setError] = React.useState("");
    const [editor, setEditor] = React.useState({ open: false, noteId: null });
    const [reader, setReader] = React.useState(null);
    const [deleteId, setDeleteId] = React.useState(null);
    const [collapsed, setCollapsed] = React.useState({});
    const refreshSeq = React.useRef(0);

    const refresh = React.useCallback(async () => {
        const token = ++refreshSeq.current;
        setLoading(true);
        setError("");
        try {
            const [rows, topicRows] = await Promise.all([
                Notes.listNotes({ query, topicId: topicFilter ? topicFilter : null }),
                Notes.listTopics()
            ]);
            if (token !== refreshSeq.current) return;
            setNotes(rows);
            setTopics(topicRows);
        } catch (e) {
            if (token !== refreshSeq.current) return;
            logger.error("Failed to load notes", e, "NotebookScreen");
            setError("Could not load notes.");
        } finally {
            if (token === refreshSeq.current) setLoading(false);
        }
    }, [query, topicFilter]);

    React.useEffect(() => {
        const timer = window.setTimeout(refresh, query ? 250 : 0);
        return () => window.clearTimeout(timer);
    }, [refresh, query]);

    const openReader = async docId => {
        try {
            const items = await buildCatalogItems();
            const item = (items || []).find(entry => {
                const path = String(entry._databaseConfig?.path || "");
                return String(entry.id) === "notebook" || entry.manifest?.resourceId === "notebook" || path.endsWith(":notebook");
            });
            const config = item && GetItemDatabaseConfig(item);
            if (!config) {
                setError("Notebook database is not available yet. Restart the desktop app.");
                return;
            }
            setReader({ config, docId, nonce: 0 });
        } catch (e) {
            logger.error("Failed to open notebook reader", e, "NotebookScreen");
            setError("Could not open the notebook reader.");
        }
    };

    const removeNote = async id => {
        try {
            await Notes.deleteNote(id);
            Notes.clearDraft(String(id));
            setDeleteId(null);
            await refresh();
        } catch (e) {
            logger.error("Failed to delete note", e, "NotebookScreen");
            setError("Could not delete the note.");
        }
    };

    // topic -> subtopic -> notes, keyed by id (two topics may share a name)
    const topicIndex = React.useMemo(() => {
        const map = new Map();
        for (const topic of topics) map.set(String(topic.id), topic);
        return map;
    }, [topics]);

    const groups = React.useMemo(() => {
        const map = new Map();
        for (const note of notes) {
            const topicId = note.topicId == null ? "" : String(note.topicId);
            const topicName = (topicId && topicIndex.get(topicId)?.name) || note.topicName || "Uncategorised";
            const subId = note.subtopicId == null ? "" : String(note.subtopicId);
            const subName = subId ? (topicIndex.get(subId)?.name || note.subtopicName || "") : "";
            if (!map.has(topicId)) map.set(topicId, { name: topicName, subs: new Map() });
            const subs = map.get(topicId).subs;
            if (!subs.has(subId)) subs.set(subId, { name: subName, notes: [] });
            subs.get(subId).notes.push(note);
        }
        return Array.from(map.entries()).map(([topicId, group]) => [
            topicId,
            group.name,
            Array.from(group.subs.entries()).map(([subId, sub]) => [subId, sub.name, sub.notes])
        ]);
    }, [notes, topicIndex]);

    const toggleSubgroup = key => setCollapsed(prev => ({ ...prev, [key]: !prev[key] }));

    const readerNote = reader ? notes.find(n => String(n.id) === String(reader.docId)) : null;

    return jsx("div", {
        className: "h-full flex flex-col overflow-hidden mm-tab-root bg-[var(--bg-primary)]",
        children: [
            jsx(TabPageHeader, {
                onBack,
                icon: jsx(NotebookIcon, { size: 20 }),
                title: "Notebook",
                subtitle: "Your personal notes",
                actions: jsx("div", {
                    className: "mm-tab-header-search-group",
                    children: [
                        jsx("div", { className: "mm-tab-header-search", children: jsx(TabSearchBar, {
                            placeholder: "Search notes...",
                            value: query,
                            onChange: e => setQuery(e.target.value)
                        }) }),
                        jsx("button", {
                            type: "button",
                            className: "mm-btn mm-btn--primary",
                            onClick: () => setEditor({ open: true, noteId: null }),
                            children: [jsx(PlusIcon, { size: 14 }), " New Note"]
                        })
                    ]
                })
            }),
            jsx("div", {
                className: "flex-1 overflow-y-auto",
                children: jsx("div", {
                    className: "max-w-6xl mx-auto py-4 md:py-8 pb-8 px-4 sm:px-6 lg:px-8",
                    children: [
                        jsx("div", { className: "mb-4 flex items-center gap-3 flex-wrap", children: [
                            jsx(TabCountLine, { count: notes.length, singular: "note", plural: "notes" }),
                            jsx("div", { className: "ml-auto", children: jsx(NotesSelect, {
                                value: topicFilter,
                                placeholder: "All topics",
                                options: [{ value: "", label: "All topics" }].concat(
                                    topics.filter(t => t.parentId == null).map(t => ({ value: t.id, label: t.name }))
                                ),
                                onChange: value => setTopicFilter(value == null ? "" : value)
                            }) })
                        ] }),
                        error && jsx("p", { className: "mm-nb-error", "aria-live": "polite", children: error }),
                        loading && notes.length === 0 && jsx("div", { className: "mm-skeleton-stack", "aria-hidden": "true", children: [0, 1, 2].map(i => jsx("div", { className: "mm-skeleton", style: { height: 42 } }, i)) }),
                        !loading && notes.length === 0 && jsx(TabEmptyState, {
                            icon: jsx(NotebookIcon, { size: 32 }),
                            title: query || topicFilter ? "No notes found" : "No notes yet",
                            message: query || topicFilter
                                ? "Try a different search or topic."
                                : "Create your first note, or highlight something in a reader and send it here.",
                            action: !query && !topicFilter && jsx("button", {
                                type: "button",
                                className: "mm-btn mm-btn--primary mt-2",
                                onClick: () => setEditor({ open: true, noteId: null }),
                                children: "Create a note"
                            })
                        }),
                        groups.map(([topicId, topicName, subs]) => jsx("section", { key: topicId || "_", className: "mm-nb-group", children: [
                            jsx("h2", { className: "mm-nb-group-title", children: topicName }),
                            subs.map(([subId, subName, rows]) => {
                                const key = `${topicId}|${subId}`;
                                const isCollapsed = !!collapsed[key];
                                return jsx("div", { key: subId || "_", className: "mm-nb-subgroup", children: [
                                    subName && jsx("h3", { className: "mm-nb-subgroup-title", children: jsx("button", {
                                        type: "button",
                                        className: "mm-nb-subgroup-toggle",
                                        "aria-expanded": !isCollapsed,
                                        onClick: () => toggleSubgroup(key),
                                        style: { display: "flex", alignItems: "center", gap: 4, padding: 0, border: 0, background: "transparent", color: "inherit", font: "inherit", cursor: "pointer" },
                                        children: [jsx(isCollapsed ? ChevronRightIcon : ChevronDownIcon, { size: 12 }), subName]
                                    }) }),
                                    !isCollapsed && rows.map(note => jsx("div", { key: String(note.id), className: "mm-nb-note", children: [
                                        jsx("button", { type: "button", className: "mm-nb-note-main", onClick: () => openReader(note.id), children: [
                                            jsx("span", { className: "mm-nb-note-title", children: note.title }),
                                            jsx("span", { className: "mm-nb-note-excerpt", children: note.excerpt || "Empty note" }),
                                            jsx("span", { className: "mm-nb-note-meta", children: [
                                                formatDate(note.updatedAt),
                                                note.tags.length > 0 ? note.tags.join(", ") : ""
                                            ].filter(Boolean).join(" · ") })
                                        ] }),
                                        jsx("div", { className: "mm-nb-note-actions", children: [
                                            jsx("button", { type: "button", className: "mm-icon-btn", title: "Open in reader", "aria-label": "Open in reader", onClick: () => openReader(note.id), children: jsx(ChevronRightIcon, { size: 16 }) }),
                                            jsx("button", { type: "button", className: "mm-icon-btn", title: "Edit note", "aria-label": "Edit note", onClick: () => setEditor({ open: true, noteId: note.id }), children: jsx(PencilIcon, { size: 15 }) }),
                                            // Confirm swaps the trigger out for Cancel/Confirm, so focus would
                                            // be lost to <body>. Land it on Cancel (the safe choice) once, on
                                            // mount only — the dataset guard stops re-renders stealing it back.
                                            deleteId === note.id
                                                ? jsx(React.Fragment, { children: [
                                                    jsx("button", { type: "button", className: "mm-icon-btn", title: "Confirm delete", "aria-label": "Confirm delete", onClick: () => removeNote(note.id), children: jsx(CheckIcon, { size: 15 }) }),
                                                    jsx("button", { type: "button", className: "mm-icon-btn", title: "Cancel", "aria-label": "Cancel", ref: el => { if (el && !el.dataset.confirmFocusDone) { el.dataset.confirmFocusDone = "1"; el.focus(); } }, onClick: () => setDeleteId(null), children: jsx(XIcon, { size: 15 }) })
                                                ] })
                                                : jsx("button", { type: "button", className: "mm-icon-btn", title: "Delete note", "aria-label": "Delete note", onClick: () => setDeleteId(note.id), children: jsx(TrashIcon, { size: 15 }) })
                                        ] })
                                    ] }))
                                ] });
                            })
                        ] }))
                    ]
                })
            }),
            jsx(NotesEditor, {
                isOpen: editor.open,
                initialNoteId: editor.noteId,
                onClose: () => {
                    setEditor({ open: false, noteId: null });
                    refresh();
                    // The reader caches documents for 30 minutes; drop the
                    // entry and remount so a saved edit is visible immediately.
                    setReader(current => {
                        if (!current) return current;
                        try { readerService.invalidateCache(current.config.id); } catch {}
                        return { ...current, nonce: current.nonce + 1 };
                    });
                }
            }),
            reader && jsx("div", { className: "mm-nb-reader", children: [
                jsx(DatabaseReaderAdapter, {
                    key: `nb-reader-${reader.docId}-${reader.nonce}`,
                    config: reader.config,
                    initialDocId: reader.docId,
                    libraryName: readerNote?.title || "Notebook",
                    noteViewer: true,
                    onBack: () => setReader(null)
                }),
                jsx("button", {
                    type: "button",
                    className: "mm-nb-reader-edit",
                    onClick: () => setEditor({ open: true, noteId: reader.docId }),
                    children: [jsx(PencilIcon, { size: 14 }), " Edit"]
                })
            ] })
        ]
    });
}

export default NotebookScreen;
