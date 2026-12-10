// ----------------------------------------------------------------
// notebook-screen.js — Notebook home tab
// ----------------------------------------------------------------
// Lists every saved note grouped by topic/subtopic, opens a note in the
// default article reader (the notebook DB is a normal library resource),
// and hosts the compact notes editor.
//
// Exports: NotebookScreen
// Imports: vendor.js, notes-service.js, notes-editor.js,
//          DatabaseReaderAdapter.js (reader + catalog helpers)
// Used by: ui-components.js (lazy screen for NAV_MODES.Notebook)
// ----------------------------------------------------------------

import {
    r as React,
    b as jsxRuntime,
    aX as ArrowLeftIcon,
    ba as PlusIcon,
    b2 as SearchIcon,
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
import { NotesEditor } from "./notes-editor.js";
import { DatabaseReaderAdapter, buildCatalogItems, GetItemDatabaseConfig } from "./DatabaseReaderAdapter.js";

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

    const refresh = React.useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const [rows, topicRows] = await Promise.all([
                Notes.listNotes({ query, topicId: topicFilter ? topicFilter : null }),
                Notes.listTopics()
            ]);
            setNotes(rows);
            setTopics(topicRows);
        } catch (e) {
            logger.error("Failed to load notes", e, "NotebookScreen");
            setError("Could not load notes.");
        } finally {
            setLoading(false);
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

    const topicName = id => topics.find(t => String(t.id) === String(id))?.name || "";

    // topic -> subtopic -> notes
    const groups = React.useMemo(() => {
        const map = new Map();
        for (const note of notes) {
            const topic = note.topicName || "Uncategorised";
            const sub = note.subtopicName || "";
            if (!map.has(topic)) map.set(topic, new Map());
            const subs = map.get(topic);
            if (!subs.has(sub)) subs.set(sub, []);
            subs.get(sub).push(note);
        }
        return Array.from(map.entries()).map(([topic, subs]) => [topic, Array.from(subs.entries())]);
    }, [notes]);

    return jsx("div", {
        className: "mm-nb-screen",
        children: [
            jsx("header", { className: "mm-nb-header", children: [
                onBack && jsx("button", { type: "button", className: "mm-notes-icon-btn", title: "Back", "aria-label": "Back", onClick: onBack, children: jsx(ArrowLeftIcon, { size: 18 }) }),
                jsx("h1", { className: "mm-nb-title", children: [jsx(NotebookIcon, { size: 20 }), " Notebook"] }),
                jsx("button", { type: "button", className: "mm-notes-btn is-primary", onClick: () => setEditor({ open: true, noteId: null }), children: [jsx(PlusIcon, { size: 14 }), " New Note"] })
            ] }),
            jsx("div", { className: "mm-nb-toolbar", children: [
                jsx("div", { className: "mm-notes-search", children: [
                    jsx(SearchIcon, { size: 14 }),
                    jsx("input", {
                        value: query,
                        placeholder: "Search notes, tags, topics",
                        onChange: e => setQuery(e.target.value)
                    })
                ] }),
                jsx("select", {
                    className: "mm-nb-filter",
                    value: topicFilter,
                    onChange: e => setTopicFilter(e.target.value),
                    children: [jsx("option", { value: "", children: "All topics" })].concat(
                        topics.filter(t => t.parentId == null).map(t => jsx("option", { key: t.id, value: String(t.id), children: t.name }))
                    )
                })
            ] }),
            jsx("div", { className: "mm-nb-body", children: [
                error && jsx("p", { className: "mm-nb-error", children: error }),
                loading && notes.length === 0 && jsx("p", { className: "mm-notes-empty", children: "Loading notes…" }),
                !loading && notes.length === 0 && jsx("div", { className: "mm-nb-empty", children: [
                    jsx(NotebookIcon, { size: 36 }),
                    jsx("h2", { children: "No notes yet" }),
                    jsx("p", { children: "Create your first note, or highlight something in a reader and send it here." }),
                    jsx("button", { type: "button", className: "mm-notes-btn is-primary", onClick: () => setEditor({ open: true, noteId: null }), children: "Create a note" })
                ] }),
                groups.map(([topic, subs]) => jsx("section", { key: topic, className: "mm-nb-group", children: [
                    jsx("h2", { className: "mm-nb-group-title", children: topic }),
                    subs.map(([sub, rows]) => jsx("div", { key: sub || "_", className: "mm-nb-subgroup", children: [
                        sub && jsx("h3", { className: "mm-nb-subgroup-title", children: [jsx(ChevronDownIcon, { size: 12 }), sub] }),
                        rows.map(note => jsx("div", { key: String(note.id), className: "mm-nb-note", children: [
                            jsx("button", { type: "button", className: "mm-nb-note-main", onClick: () => openReader(note.id), children: [
                                jsx("span", { className: "mm-nb-note-title", children: note.title }),
                                jsx("span", { className: "mm-nb-note-excerpt", children: note.excerpt || "Empty note" }),
                                jsx("span", { className: "mm-nb-note-meta", children: [
                                    formatDate(note.updatedAt),
                                    note.tags.length > 0 ? note.tags.join(", ") : ""
                                ].filter(Boolean).join(" · ") })
                            ] }),
                            jsx("div", { className: "mm-nb-note-actions", children: [
                                jsx("button", { type: "button", className: "mm-notes-icon-btn", title: "Open in reader", "aria-label": "Open in reader", onClick: () => openReader(note.id), children: jsx(ChevronRightIcon, { size: 16 }) }),
                                jsx("button", { type: "button", className: "mm-notes-icon-btn", title: "Edit note", "aria-label": "Edit note", onClick: () => setEditor({ open: true, noteId: note.id }), children: jsx(PencilIcon, { size: 15 }) }),
                                deleteId === note.id
                                    ? jsx(React.Fragment, { children: [
                                        jsx("button", { type: "button", className: "mm-notes-icon-btn", title: "Confirm delete", "aria-label": "Confirm delete", onClick: () => removeNote(note.id), children: jsx(CheckIcon, { size: 15 }) }),
                                        jsx("button", { type: "button", className: "mm-notes-icon-btn", title: "Cancel", "aria-label": "Cancel", onClick: () => setDeleteId(null), children: jsx(XIcon, { size: 15 }) })
                                    ] })
                                    : jsx("button", { type: "button", className: "mm-notes-icon-btn", title: "Delete note", "aria-label": "Delete note", onClick: () => setDeleteId(note.id), children: jsx(TrashIcon, { size: 15 }) })
                            ] })
                        ] }))
                    ] }))
                ] }))
            ] }),
            jsx(NotesEditor, {
                isOpen: editor.open,
                initialNoteId: editor.noteId,
                onClose: () => {
                    setEditor({ open: false, noteId: null });
                    refresh();
                    // Remount the reader so a saved edit is visible immediately.
                    setReader(current => current ? { ...current, nonce: current.nonce + 1 } : current);
                }
            }),
            reader && jsx("div", { className: "mm-nb-reader", children: [
                jsx(DatabaseReaderAdapter, {
                    key: `nb-reader-${reader.docId}-${reader.nonce}`,
                    config: reader.config,
                    initialDocId: reader.docId,
                    libraryName: "My Notebook",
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
