// ----------------------------------------------------------------
// notes-editor.js — Notebook editor (notes.db backed)
// ----------------------------------------------------------------
// Compact editor: toolbar above the title, collapsible notes sidebar,
// topic/subtopic + tags, explicit Save/Cancel with per-note drafts and a
// warn-before-losing-draft dialog. Works with notes.db on Tauri and with
// the legacy JSON store in the browser (see notes-service.js).
//
// Exports: NotesEditor
// Imports: vendor.js, constants.js, logger.js, notes-service.js
// Used by: notebook-screen.js, qbank.js, DatabaseReaderAdapter.js
// ----------------------------------------------------------------

import {
    r as React,
    b as jsxRuntime,
    cO as DOMPurify,
    cl as BoldIcon,
    cm as ItalicIcon,
    cn as UnderlineIcon,
    cv as StrikeIcon,
    co as ListIcon,
    bB as ListOrderedIcon,
    a$ as ImageIcon,
    cw as TableIcon,
    ba as PlusIcon,
    aZ as TrashIcon,
    b2 as SearchIcon,
    aa as MenuIcon,
    h1 as H1Icon,
    h2 as H2Icon,
    h3 as H3Icon,
    lnk as LinkIcon,
    quo as QuoteIcon,
    cd as CodeIcon,
    un as UndoIcon,
    rdo as RedoIcon,
    mor as MoreIcon,
    plc as PanelCloseIcon
} from "./vendor.js";
import { LS_KEYS } from "./constants.js";
import { logger } from "./logger.js";
import * as Notes from "./notes-service.js";

const jsx = jsxRuntime.jsx;

const sanitizeHtml = html => DOMPurify.sanitize(String(html || ""), { USE_PROFILES: { html: true } });

const escapeHtml = text => String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const plainToHtml = text => String(text || "")
    .split(/\n+/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => `<p>${escapeHtml(line)}</p>`)
    .join("") || "<p><br></p>";

const isNative = () => Notes.isNotesNativeAvailable();
const asId = value => (value == null || value === "" ? null : isNative() ? Number(value) : value);

function emptyForm() {
    return { title: "", content: "", tags: [], topicId: null, subtopicId: null };
}

function snapshot(form) {
    return JSON.stringify({
        title: form.title,
        content: form.content,
        tags: form.tags,
        topicId: form.topicId,
        subtopicId: form.subtopicId
    });
}

function SidebarToggle({ collapsed, onClick }) {
    return jsx("button", {
        type: "button",
        className: "mm-notes-icon-btn",
        title: collapsed ? "Show notes list" : "Hide notes list",
        "aria-label": collapsed ? "Show notes list" : "Hide notes list",
        onClick,
        children: collapsed ? jsx(MenuIcon, { size: 16 }) : jsx(PanelCloseIcon, { size: 16 })
    });
}

function ToolButton({ label, title, onClick, active, children }) {
    return jsx("button", {
        type: "button",
        className: "mm-notes-tool" + (active ? " is-active" : ""),
        title: title || label,
        "aria-label": title || label,
        onMouseDown: e => e.preventDefault(),
        onClick,
        children
    });
}

export function NotesEditor({
    isOpen = false,
    onClose,
    pendingContent = null,
    onClearPending,
    contextType = "general",
    contextId,
    contextTitle,
    initialNoteId = null
}) {
    const [form, setForm] = React.useState(emptyForm);
    const [noteId, setNoteId] = React.useState(null);
    const [baseline, setBaseline] = React.useState(snapshot(emptyForm()));
    const [topics, setTopics] = React.useState([]);
    const [list, setList] = React.useState([]);
    const [query, setQuery] = React.useState("");
    const [tagInput, setTagInput] = React.useState("");
    const [sidebarCollapsed, setSidebarCollapsed] = React.useState(() => {
        try { return window.localStorage.getItem(LS_KEYS.NOTES_SIDEBAR_COLLAPSED) === "1"; } catch { return false; }
    });
    const [confirmAction, setConfirmAction] = React.useState(null);
    const [saving, setSaving] = React.useState(false);
    const [status, setStatus] = React.useState("");
    const [showInsert, setShowInsert] = React.useState(null);
    const [insertUrl, setInsertUrl] = React.useState("");
    const [showMore, setShowMore] = React.useState(false);
    const [topicDraft, setTopicDraft] = React.useState(null);
    const editorRef = React.useRef(null);
    const formRef = React.useRef(form);
    formRef.current = form;

    const dirty = snapshot(form) !== baseline;

    const refreshList = React.useCallback(async () => {
        try {
            setList(await Notes.listNotes({ query, topicId: null }));
        } catch (e) {
            logger.warn("Failed to list notes", e, "NotesEditor");
            setList([]);
        }
    }, [query]);

    const refreshTopics = React.useCallback(async () => {
        try {
            setTopics(await Notes.listTopics());
        } catch (e) {
            logger.warn("Failed to list note topics", e, "NotesEditor");
            setTopics([]);
        }
    }, []);

    // Load a note (or start a new one) into the editor.
    const loadNote = React.useCallback(async id => {
        if (id == null) {
            const next = emptyForm();
            const draft = Notes.readDraft("new");
            if (draft) {
                next.title = draft.title || "";
                next.content = draft.content || "";
                next.tags = Array.isArray(draft.tags) ? draft.tags : [];
                next.topicId = draft.topicId ?? null;
                next.subtopicId = draft.subtopicId ?? null;
            }
            setNoteId(null);
            setForm(next);
            setBaseline(snapshot(emptyForm()));
            setStatus(draft ? "Draft restored" : "");
            if (editorRef.current) editorRef.current.innerHTML = sanitizeHtml(next.content);
            return;
        }
        try {
            const note = await Notes.getNote(id);
            if (!note) return;
            const next = {
                title: note.title || "",
                content: note.content || "",
                tags: Array.isArray(note.tags) ? note.tags : [],
                topicId: note.topicId ?? null,
                subtopicId: note.subtopicId ?? null
            };
            setNoteId(note.id);
            setForm(next);
            setBaseline(snapshot(next));
            setStatus("");
            if (editorRef.current) editorRef.current.innerHTML = sanitizeHtml(next.content);
            // Restore a draft if it is newer than what the DB returned.
            const draft = Notes.readDraft(note.id);
            if (draft && (!draft.updatedAt || draft.updatedAt > Date.parse(note.updatedAt || 0))) {
                const restored = {
                    title: draft.title ?? next.title,
                    content: draft.content ?? next.content,
                    tags: Array.isArray(draft.tags) ? draft.tags : next.tags,
                    topicId: draft.topicId ?? next.topicId,
                    subtopicId: draft.subtopicId ?? next.subtopicId
                };
                setForm(restored);
                setStatus("Draft restored");
                if (editorRef.current) editorRef.current.innerHTML = sanitizeHtml(restored.content);
            }
        } catch (e) {
            logger.error("Failed to load note", e, "NotesEditor");
        }
    }, []);

    // Open: load topics + list, then the requested note or a blank one.
    React.useEffect(() => {
        if (!isOpen) return;
        // A pending selection fills the editor from its own effect; loading the
        // initial note afterwards would race it and wipe the content.
        const pendingAtOpen = !!pendingContent;
        let cancelled = false;
        (async () => {
            await refreshTopics();
            if (cancelled) return;
            await refreshList();
            if (cancelled || pendingAtOpen) return;
            await loadNote(initialNoteId);
        })();
        return () => { cancelled = true; };
    }, [isOpen, initialNoteId, refreshTopics, refreshList, loadNote]);

    // A selection sent from the reader becomes a new note draft.
    React.useEffect(() => {
        if (!isOpen || !pendingContent) return;
        const next = { ...emptyForm(), content: plainToHtml(pendingContent), title: "" };
        setNoteId(null);
        setForm(next);
        setBaseline(snapshot(emptyForm()));
        setStatus("From selection");
        if (editorRef.current) editorRef.current.innerHTML = next.content;
        onClearPending?.();
    }, [isOpen, pendingContent, onClearPending]);

    // Draft autosave (debounced).
    React.useEffect(() => {
        if (!isOpen || !dirty) return;
        const key = noteId == null ? "new" : String(noteId);
        const timer = window.setTimeout(() => {
            Notes.writeDraft(key, { ...formRef.current, noteId, contextType, contextId, contextTitle });
        }, 400);
        return () => window.clearTimeout(timer);
    }, [isOpen, dirty, form, noteId, contextType, contextId, contextTitle]);

    // Warn on a real window unload while there are unsaved edits.
    React.useEffect(() => {
        if (!isOpen || !dirty) return;
        const onBeforeUnload = e => {
            e.preventDefault();
            e.returnValue = "";
        };
        window.addEventListener("beforeunload", onBeforeUnload);
        return () => window.removeEventListener("beforeunload", onBeforeUnload);
    }, [isOpen, dirty]);

    const setField = (key, value) => setForm(prev => ({ ...prev, [key]: value }));

    const syncFromEditor = () => {
        if (editorRef.current) setField("content", editorRef.current.innerHTML);
    };

    const exec = (command, value = null) => {
        editorRef.current?.focus();
        try { document.execCommand(command, false, value); } catch (e) { logger.warn("Editor command failed", e, "NotesEditor"); }
        syncFromEditor();
    };

    const doSave = async () => {
        if (saving) return null;
        setSaving(true);
        try {
            const content = sanitizeHtml(formRef.current.content || editorRef.current?.innerHTML || "");
            const fields = {
                title: (formRef.current.title || "").trim() || "Untitled Note",
                content,
                tags: formRef.current.tags,
                topicId: asId(formRef.current.topicId),
                subtopicId: asId(formRef.current.subtopicId),
                contextType: contextType || "general",
                contextId: contextId == null ? null : String(contextId),
                contextTitle: contextTitle || null
            };
            const saved = noteId == null
                ? await Notes.createNote(fields)
                : await Notes.updateNote(noteId, fields);
            const id = saved?.id ?? noteId;
            Notes.clearDraft(noteId == null ? "new" : String(noteId));
            if (id != null) Notes.clearDraft(String(id));
            setNoteId(id ?? null);
            const next = { ...formRef.current, title: fields.title, content };
            setForm(next);
            setBaseline(snapshot(next));
            setStatus("Saved");
            await refreshList();
            return id;
        } catch (e) {
            logger.error("Failed to save note", e, "NotesEditor");
            setStatus("Save failed");
            return null;
        } finally {
            setSaving(false);
        }
    };

    // Run an action, first asking what to do with unsaved edits.
    const guard = action => {
        if (!dirty) return action();
        setConfirmAction({ run: action });
    };

    const closeNow = () => {
        setConfirmAction(null);
        onClose?.();
    };

    const discardAndRun = () => {
        Notes.clearDraft(noteId == null ? "new" : String(noteId));
        const run = confirmAction?.run;
        setConfirmAction(null);
        setBaseline(snapshot(formRef.current));
        if (run) run(); else onClose?.();
    };

    const keepDraftAndRun = () => {
        const run = confirmAction?.run;
        setConfirmAction(null);
        setBaseline(snapshot(formRef.current));
        if (run) run(); else onClose?.();
    };

    const saveAndRun = async () => {
        const run = confirmAction?.run;
        const id = await doSave();
        setConfirmAction(null);
        if (id != null && run) run();
        else if (id != null) onClose?.();
    };

    const selectNote = id => guard(() => { loadNote(id); });

    const newNote = () => guard(() => { loadNote(null); setStatus(""); });

    const deleteCurrent = async () => {
        if (noteId == null) return;
        guard(async () => {
            try {
                await Notes.deleteNote(noteId);
                Notes.clearDraft(String(noteId));
                await loadNote(null);
                await refreshList();
            } catch (e) {
                logger.error("Failed to delete note", e, "NotesEditor");
            }
        });
    };

    const addTag = () => {
        const tag = tagInput.trim();
        if (!tag) return;
        setForm(prev => prev.tags.includes(tag) ? prev : { ...prev, tags: [...prev.tags, tag] });
        setTagInput("");
    };

    const removeTag = tag => setForm(prev => ({ ...prev, tags: prev.tags.filter(t => t !== tag) }));

    const rootTopics = topics.filter(t => t.parentId == null);
    const subTopics = topics.filter(t => t.parentId === form.topicId);

    const createTopicInline = async parent => {
        const name = (topicDraft?.name || "").trim();
        if (!name) return;
        try {
            const id = await Notes.createTopic(name, parent ? asId(parent) : null);
            await refreshTopics();
            if (parent) setField("subtopicId", id);
            else setForm(prev => ({ ...prev, topicId: id, subtopicId: null }));
        } catch (e) {
            logger.error("Failed to create topic", e, "NotesEditor");
        }
        setTopicDraft(null);
    };

    if (!isOpen) return null;

    const sidebar = !sidebarCollapsed && jsx("aside", {
        className: "mm-notes-sidebar",
        children: [
            jsx("div", { className: "mm-notes-side-head", children: [
                jsx("span", { className: "mm-notes-side-title", children: "Notes" }),
                jsx("button", { type: "button", className: "mm-notes-icon-btn", title: "New note", "aria-label": "New note", onClick: newNote, children: jsx(PlusIcon, { size: 16 }) })
            ] }),
            jsx("div", { className: "mm-notes-search", children: [
                jsx(SearchIcon, { size: 14 }),
                jsx("input", {
                    value: query,
                    placeholder: "Search notes",
                    onChange: e => setQuery(e.target.value),
                    onKeyDown: e => { if (e.key === "Enter") refreshList(); }
                })
            ] }),
            jsx("div", { className: "mm-notes-list", children: list.length === 0
                ? jsx("p", { className: "mm-notes-empty", children: "No notes yet." })
                : list.map(note => jsx("button", {
                    key: String(note.id),
                    type: "button",
                    className: "mm-notes-list-item" + (String(note.id) === String(noteId) ? " is-active" : ""),
                    onClick: () => selectNote(note.id),
                    children: [
                        jsx("span", { className: "mm-notes-list-title", children: note.title || "Untitled Note" }),
                        jsx("span", { className: "mm-notes-list-meta", children: [note.topicName, note.subtopicName].filter(Boolean).join(" · ") || "No topic" }),
                        Notes.readDraft(String(note.id)) ? jsx("span", { className: "mm-notes-draft-dot", title: "Draft" }) : null
                    ]
                }))
            })
        ]
    });

    return jsx("div", {
        className: "mm-notes-overlay",
        onMouseDown: e => { if (e.target === e.currentTarget) guard(closeNow); },
        children: jsx("div", {
            className: "mm-notes-panel" + (sidebarCollapsed ? " is-collapsed" : ""),
            children: [
                sidebar,
                jsx("section", { className: "mm-notes-main", children: [
                    jsx("div", { className: "mm-notes-toolbar", children: [
                        jsx(SidebarToggle, {
                            collapsed: sidebarCollapsed,
                            onClick: () => {
                                const next = !sidebarCollapsed;
                                setSidebarCollapsed(next);
                                try { window.localStorage.setItem(LS_KEYS.NOTES_SIDEBAR_COLLAPSED, next ? "1" : "0"); } catch {}
                            }
                        }),
                        jsx("span", { className: "mm-notes-toolbar-sep" }),
                        jsx(ToolButton, { title: "Heading 1", onClick: () => exec("formatBlock", "<h1>"), children: jsx(H1Icon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Heading 2", onClick: () => exec("formatBlock", "<h2>"), children: jsx(H2Icon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Heading 3", onClick: () => exec("formatBlock", "<h3>"), children: jsx(H3Icon, { size: 15 }) }),
                        jsx("span", { className: "mm-notes-toolbar-sep" }),
                        jsx(ToolButton, { title: "Bold", onClick: () => exec("bold"), children: jsx(BoldIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Italic", onClick: () => exec("italic"), children: jsx(ItalicIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Underline", onClick: () => exec("underline"), children: jsx(UnderlineIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Strikethrough", onClick: () => exec("strikeThrough"), children: jsx(StrikeIcon, { size: 15 }) }),
                        jsx("span", { className: "mm-notes-toolbar-sep" }),
                        jsx(ToolButton, { title: "Bulleted list", onClick: () => exec("insertUnorderedList"), children: jsx(ListIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Numbered list", onClick: () => exec("insertOrderedList"), children: jsx(ListOrderedIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Quote", onClick: () => exec("formatBlock", "<blockquote>"), children: jsx(QuoteIcon, { size: 15 }) }),
                        jsx("span", { className: "mm-notes-toolbar-sep" }),
                        jsx(ToolButton, { title: "Insert link", active: showInsert === "link", onClick: () => { setShowInsert(v => v === "link" ? null : "link"); setInsertUrl(""); }, children: jsx(LinkIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Insert image URL", active: showInsert === "image", onClick: () => { setShowInsert(v => v === "image" ? null : "image"); setInsertUrl(""); }, children: jsx(ImageIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Insert table", onClick: () => exec("insertHTML", "<table><thead><tr><th>Header</th><th>Header</th></tr></thead><tbody><tr><td>&nbsp;</td><td>&nbsp;</td></tr><tr><td>&nbsp;</td><td>&nbsp;</td></tr></tbody></table><p><br></p>"), children: jsx(TableIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Inline code", onClick: () => exec("formatBlock", "<pre>"), children: jsx(CodeIcon, { size: 15 }) }),
                        jsx("span", { className: "mm-notes-toolbar-spacer" }),
                        jsx("button", { type: "button", className: "mm-notes-btn", disabled: saving, onClick: () => guard(closeNow), children: "Cancel" }),
                        jsx("button", { type: "button", className: "mm-notes-btn is-primary", disabled: saving, onClick: async () => { const id = await doSave(); if (id != null) setStatus("Saved"); }, children: saving ? "Saving…" : "Save" })
                    ] }),
                    showInsert && jsx("div", { className: "mm-notes-insert-row", children: [
                        jsx("input", {
                            autoFocus: true,
                            value: insertUrl,
                            placeholder: showInsert === "link" ? "https://example.com" : "https://example.com/image.png",
                            onChange: e => setInsertUrl(e.target.value),
                            onKeyDown: e => {
                                if (e.key === "Enter") {
                                    e.preventDefault();
                                    if (showInsert === "link" && insertUrl.trim()) exec("createLink", insertUrl.trim());
                                    if (showInsert === "image" && insertUrl.trim()) exec("insertImage", insertUrl.trim());
                                    setShowInsert(null);
                                }
                                if (e.key === "Escape") setShowInsert(null);
                            }
                        }),
                        jsx("button", { type: "button", className: "mm-notes-btn is-primary", onClick: () => {
                            if (showInsert === "link" && insertUrl.trim()) exec("createLink", insertUrl.trim());
                            if (showInsert === "image" && insertUrl.trim()) exec("insertImage", insertUrl.trim());
                            setShowInsert(null);
                        }, children: "Insert" }),
                        jsx("button", { type: "button", className: "mm-notes-btn", onClick: () => setShowInsert(null), children: "Close" })
                    ] }),
                    jsx("div", { className: "mm-notes-title-row", children: [
                        jsx("input", {
                            className: "mm-notes-title",
                            value: form.title,
                            placeholder: "Untitled Note",
                            onChange: e => setField("title", e.target.value)
                        }),
                        status && jsx("span", { className: "mm-notes-status", children: status }),
                        noteId != null && jsx("button", { type: "button", className: "mm-notes-icon-btn", title: "Delete note", "aria-label": "Delete note", onClick: deleteCurrent, children: jsx(TrashIcon, { size: 16 }) })
                    ] }),
                    jsx("div", { className: "mm-notes-meta-row", children: [
                        jsx("label", { className: "mm-notes-select-wrap", children: [
                            jsx("span", { children: "Topic" }),
                            jsx("select", {
                                value: form.topicId == null ? "" : String(form.topicId),
                                onChange: e => setForm(prev => ({ ...prev, topicId: e.target.value || null, subtopicId: null })),
                                children: [jsx("option", { value: "", children: "None" })].concat(rootTopics.map(t => jsx("option", { key: t.id, value: String(t.id), children: t.name })))
                            }),
                            jsx("button", { type: "button", className: "mm-notes-icon-btn", title: "New topic", onClick: () => setTopicDraft({ parent: null, name: "" }), children: jsx(PlusIcon, { size: 13 }) })
                        ] }),
                        jsx("label", { className: "mm-notes-select-wrap", children: [
                            jsx("span", { children: "Subtopic" }),
                            jsx("select", {
                                value: form.subtopicId == null ? "" : String(form.subtopicId),
                                disabled: !form.topicId,
                                onChange: e => setField("subtopicId", e.target.value || null),
                                children: [jsx("option", { value: "", children: "None" })].concat(subTopics.map(t => jsx("option", { key: t.id, value: String(t.id), children: t.name })))
                            }),
                            jsx("button", { type: "button", className: "mm-notes-icon-btn", title: "New subtopic", disabled: !form.topicId, onClick: () => setTopicDraft({ parent: form.topicId, name: "" }), children: jsx(PlusIcon, { size: 13 }) })
                        ] }),
                        jsx("span", { className: "mm-notes-toolbar-spacer" }),
                        jsx("div", { className: "mm-notes-tags", children: form.tags.map(tag => jsx("span", { key: tag, className: "mm-notes-tag", children: [
                            tag,
                            jsx("button", { type: "button", title: "Remove tag", onClick: () => removeTag(tag), children: "×" })
                        ] })) }),
                        jsx("input", {
                            className: "mm-notes-tag-input",
                            value: tagInput,
                            placeholder: "Add tag",
                            onChange: e => setTagInput(e.target.value),
                            onKeyDown: e => { if (e.key === "Enter") { e.preventDefault(); addTag(); } }
                        }),
                        jsx("button", { type: "button", className: "mm-notes-icon-btn", title: "Add tag", onClick: addTag, children: jsx(PlusIcon, { size: 13 }) })
                    ] }),
                    topicDraft && jsx("div", { className: "mm-notes-topic-row", children: [
                        jsx("span", { children: topicDraft.parent ? "New subtopic" : "New topic" }),
                        jsx("input", {
                            autoFocus: true,
                            value: topicDraft.name,
                            onChange: e => setTopicDraft(prev => ({ ...prev, name: e.target.value })),
                            onKeyDown: e => {
                                if (e.key === "Enter") { e.preventDefault(); createTopicInline(topicDraft.parent); }
                                if (e.key === "Escape") setTopicDraft(null);
                            }
                        }),
                        jsx("button", { type: "button", className: "mm-notes-btn is-primary", onClick: () => createTopicInline(topicDraft.parent), children: "Create" }),
                        jsx("button", { type: "button", className: "mm-notes-btn", onClick: () => setTopicDraft(null), children: "Cancel" })
                    ] }),
                    jsx("div", {
                        ref: editorRef,
                        className: "mm-notes-body",
                        contentEditable: true,
                        suppressContentEditableWarning: true,
                        spellCheck: true,
                        onInput: syncFromEditor,
                        onKeyDown: e => {
                            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                                e.preventDefault();
                                doSave();
                            }
                        },
                        "data-placeholder": "Write your note…"
                    }),
                    jsx("div", { className: "mm-notes-footer", children: [
                        jsx("span", { children: dirty ? "Unsaved changes" : "All changes saved" }),
                        jsx("span", { className: "mm-notes-toolbar-spacer" }),
                        jsx("button", { type: "button", className: "mm-notes-btn", onClick: () => setShowMore(v => !v), children: jsx(MoreIcon, { size: 14 }) }),
                        showMore && jsx("div", { className: "mm-notes-more", children: [
                            jsx("button", { type: "button", onClick: () => { exec("undo"); setShowMore(false); }, children: [jsx(UndoIcon, { size: 13 }), " Undo"] }),
                            jsx("button", { type: "button", onClick: () => { exec("redo"); setShowMore(false); }, children: [jsx(RedoIcon, { size: 13 }), " Redo"] }),
                            jsx("button", { type: "button", onClick: () => { exec("removeFormat"); setShowMore(false); }, children: "Clear formatting" })
                        ] })
                    ] })
                ] }),
                confirmAction && jsx("div", { className: "mm-notes-confirm", children: jsx("div", { className: "mm-notes-confirm-card", children: [
                    jsx("h3", { children: "Unsaved changes" }),
                    jsx("p", { children: "This note has edits that are not saved. What do you want to do?" }),
                    jsx("div", { className: "mm-notes-confirm-actions", children: [
                        jsx("button", { type: "button", className: "mm-notes-btn", onClick: () => setConfirmAction(null), children: "Keep editing" }),
                        jsx("button", { type: "button", className: "mm-notes-btn", onClick: discardAndRun, children: "Discard" }),
                        jsx("button", { type: "button", className: "mm-notes-btn", onClick: keepDraftAndRun, children: "Keep draft" }),
                        jsx("button", { type: "button", className: "mm-notes-btn is-primary", onClick: saveAndRun, children: "Save" })
                    ] })
                ] }) })
            ]
        })
    });
}
