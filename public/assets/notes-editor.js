// ----------------------------------------------------------------
// notes-editor.js — Notebook editor (notes.db backed)
// ----------------------------------------------------------------
// Compact editor: toolbar above the title, topic/subtopic + tags, explicit
// Save/Cancel with per-note drafts and a warn-before-losing-draft dialog.
// Browsing notes belongs to the Notebook tab, not here.
//
// Exports: NotesEditor, NotesSelect
// Imports: vendor.js, logger.js, notes-service.js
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
    an as ChevronDownIcon,
    aZ as TrashIcon,
    h1 as H1Icon,
    h2 as H2Icon,
    h3 as H3Icon,
    lnk as LinkIcon,
    quo as QuoteIcon,
    cd as CodeIcon,
    un as UndoIcon,
    rdo as RedoIcon,
    mor as MoreIcon
} from "./vendor.js";
import { logger } from "./logger.js";
import * as Notes from "./notes-service.js";

const jsx = jsxRuntime.jsx;

const sanitizeHtml = html => DOMPurify.sanitize(String(html || ""), { USE_PROFILES: { html: true } });

const escapeHtml = text => String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// Only web and mail targets may become links. A bare host gets https://,
// and script-capable schemes (javascript:, data:, vbscript:, …) are rejected.
const normalizeLinkUrl = value => {
    const raw = String(value || "").trim();
    if (!raw) return null;
    if (/^(javascript|data|vbscript):/i.test(raw)) return null;
    if (/^https?:/i.test(raw) || /^mailto:/i.test(raw)) return raw;
    if (/^\/\//.test(raw)) return `https:${raw}`;
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return null;
    return `https://${raw}`;
};

const plainToHtml = text => String(text || "")
    .split(/\n+/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => `<p>${escapeHtml(line)}</p>`)
    .join("") || "<p><br></p>";

const isNative = () => Notes.isNotesNativeAvailable();
const asId = value => (value == null || value === "" ? null : isNative() ? Number(value) : value);
const sameId = (a, b) => a != null && b != null && String(a) === String(b);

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

// Themed dropdown. A native <select> popup renders white-on-white in dark mode
// on WebKitGTK, so every notes dropdown uses this list instead.
export function NotesSelect({ value, options, onChange, placeholder = "None", disabled = false, title }) {
    const [open, setOpen] = React.useState(false);
    const wrapRef = React.useRef(null);
    React.useEffect(() => {
        if (!open) return;
        const onDown = e => {
            if (!wrapRef.current?.contains(e.target)) setOpen(false);
        };
        document.addEventListener("pointerdown", onDown, true);
        return () => document.removeEventListener("pointerdown", onDown, true);
    }, [open]);
    const current = (options || []).find(o => String(o.value) === String(value ?? ""));
    return jsx("div", {
        className: "mm-notes-select",
        ref: wrapRef,
        children: [
            jsx("button", {
                type: "button",
                className: "mm-notes-select-btn",
                disabled,
                title: title || (current ? current.label : placeholder),
                "aria-haspopup": "listbox",
                "aria-expanded": open,
                onClick: () => setOpen(v => !v),
                onKeyDown: e => {
                    if (e.key === "Escape" && open) {
                        e.preventDefault();
                        e.stopPropagation();
                        setOpen(false);
                    }
                },
                children: [
                    jsx("span", { children: current ? current.label : placeholder }),
                    jsx(ChevronDownIcon, { size: 12 })
                ]
            }),
            open && jsx("div", {
                className: "mm-notes-select-menu",
                role: "listbox",
                onKeyDown: e => {
                    if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        setOpen(false);
                    }
                },
                children: (options || []).map(o => jsx("button", {
                    key: String(o.value),
                    type: "button",
                    role: "option",
                    "aria-selected": String(o.value) === String(value ?? ""),
                    className: "mm-notes-select-option" + (String(o.value) === String(value ?? "") ? " is-active" : ""),
                    onClick: () => {
                        onChange(o.value);
                        setOpen(false);
                    },
                    children: o.label
                }))
            })
        ]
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
    const [tagInput, setTagInput] = React.useState("");
    const [confirmAction, setConfirmAction] = React.useState(null);
    const [saving, setSaving] = React.useState(false);
    const [status, setStatus] = React.useState("");
    const [showInsert, setShowInsert] = React.useState(null);
    const [insertUrl, setInsertUrl] = React.useState("");
    const [showMore, setShowMore] = React.useState(false);
    const [topicDraft, setTopicDraft] = React.useState(null);
    const [formatState, setFormatState] = React.useState({});
    const editorRef = React.useRef(null);
    const panelRef = React.useRef(null);
    const titleRef = React.useRef(null);
    const fileInputRef = React.useRef(null);
    const readFormatStateRef = React.useRef(null);
    const formRef = React.useRef(form);
    formRef.current = form;
    // Guards async note loads: a slow getNote must not overwrite a later one.
    const loadSeqRef = React.useRef(0);
    const draftWarnedRef = React.useRef(false);

    const dirty = snapshot(form) !== baseline;

    // A new note's draft belongs to the context it was written in. One shared
    // "new" key used to leak a question's draft into another question.
    const newDraftKey = `new:${contextType}:${contextId == null ? "" : String(contextId)}`;
    const draftKeyFor = id => (id == null ? newDraftKey : String(id));

    // Persist the form to the draft store; a quota failure is surfaced once.
    const persistDraft = () => {
        const ok = Notes.writeDraft(draftKeyFor(noteId), { ...formRef.current, noteId, contextType, contextId, contextTitle });
        if (!ok && !draftWarnedRef.current) {
            draftWarnedRef.current = true;
            setStatus("Draft not saved: storage is full");
        }
        return ok;
    };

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
        const token = ++loadSeqRef.current;
        if (id == null) {
            const next = emptyForm();
            const draft = Notes.readDraft(newDraftKey);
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
            if (token !== loadSeqRef.current || !note) return;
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
            const draft = Notes.readDraft(String(note.id));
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
            if (token === loadSeqRef.current) logger.error("Failed to load note", e, "NotesEditor");
        }
    }, [newDraftKey]);

    // Move focus into the dialog when it opens.
    React.useEffect(() => {
        if (!isOpen) return;
        const timer = window.setTimeout(() => titleRef.current?.focus(), 0);
        return () => window.clearTimeout(timer);
    }, [isOpen]);

    React.useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        // A pending selection fills the editor from its own effect; loading the
        // initial note afterwards would race it and wipe the content.
        const pendingAtOpen = !!pendingContent;
        (async () => {
            await refreshTopics();
            if (cancelled || pendingAtOpen) return;
            await loadNote(initialNoteId);
        })();
        return () => { cancelled = true; };
    }, [isOpen, initialNoteId, refreshTopics, loadNote]);

    // A selection sent from the reader becomes a new note draft.
    React.useEffect(() => {
        if (!isOpen || !pendingContent) return;
        const rich = /<[a-z][\s\S]*>/i.test(String(pendingContent || ""));
        const next = { ...emptyForm(), content: rich ? sanitizeHtml(pendingContent) : plainToHtml(pendingContent), title: "" };
        loadSeqRef.current += 1;
        setNoteId(null);
        setForm(next);
        setBaseline(snapshot(emptyForm()));
        setStatus("From selection");
        if (editorRef.current) editorRef.current.innerHTML = next.content;
        onClearPending?.();
        readFormatStateRef.current?.();
    }, [isOpen, pendingContent, onClearPending]);

    // Draft autosave (debounced).
    React.useEffect(() => {
        if (!isOpen || !dirty) return;
        const timer = window.setTimeout(() => { persistDraft(); }, 400);
        return () => window.clearTimeout(timer);
    }, [isOpen, dirty, form, noteId, contextType, contextId, contextTitle]);

    // A "Saved" badge must not survive the next edit.
    React.useEffect(() => {
        if (dirty && status === "Saved") setStatus("");
    }, [dirty, status]);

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

    // Keep the toolbar in sync with the formatting at the caret, so the
    // active style (bold, italic, H1, …) is visible while editing.
    const readFormatState = React.useCallback(() => {
        const ed = editorRef.current;
        const sel = window.getSelection();
        if (!ed || !sel || !sel.rangeCount || !ed.contains(sel.anchorNode)) return;
        try {
            const block = String(document.queryCommandValue("formatBlock") || "").toLowerCase().replace(/[<>]/g, "");
            setFormatState({
                bold: document.queryCommandState("bold"),
                italic: document.queryCommandState("italic"),
                underline: document.queryCommandState("underline"),
                strike: document.queryCommandState("strikeThrough"),
                ul: document.queryCommandState("insertUnorderedList"),
                ol: document.queryCommandState("insertOrderedList"),
                h1: block === "h1",
                h2: block === "h2",
                h3: block === "h3",
                quote: block === "blockquote",
                code: block === "pre"
            });
        } catch {}
    }, []);
    readFormatStateRef.current = readFormatState;

    React.useEffect(() => {
        if (!isOpen) return;
        document.addEventListener("selectionchange", readFormatState);
        document.addEventListener("keyup", readFormatState);
        return () => {
            document.removeEventListener("selectionchange", readFormatState);
            document.removeEventListener("keyup", readFormatState);
        };
    }, [isOpen, readFormatState]);

    const exec = (command, value = null) => {
        editorRef.current?.focus();
        try { document.execCommand(command, false, value); } catch (e) { logger.warn("Editor command failed", e, "NotesEditor"); }
        syncFromEditor();
        readFormatState();
    };

    const insertLink = () => {
        const url = normalizeLinkUrl(insertUrl);
        if (!url) {
            setStatus("Only http(s) and mailto links can be inserted");
            return;
        }
        exec("createLink", url);
        setInsertUrl("");
        setShowInsert(null);
    };

    const readImageFile = file => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = reject;
        reader.readAsDataURL(file);
    });

    // Images come from disk or the clipboard, not a URL box. They are stored
    // inline as data URLs so a note (and its backup) stays self-contained.
    const insertImageFiles = async files => {
        const images = Array.from(files || []).filter(file => /^image\//.test(file.type || ""));
        if (!images.length) return;
        for (const file of images) {
            try {
                const dataUrl = await readImageFile(file);
                if (!dataUrl) continue;
                editorRef.current?.focus();
                document.execCommand("insertImage", false, dataUrl);
            } catch (e) {
                logger.warn("Failed to read pasted image", e, "NotesEditor");
            }
        }
        syncFromEditor();
    };

    const onEditorPaste = event => {
        const files = [];
        for (const item of Array.from(event.clipboardData?.items || [])) {
            if (item.kind !== "file" || !/^image\//.test(item.type || "")) continue;
            const file = item.getAsFile();
            if (file) files.push(file);
        }
        if (!files.length) return;
        event.preventDefault();
        insertImageFiles(files);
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
            Notes.clearDraft(draftKeyFor(noteId));
            if (id != null) Notes.clearDraft(String(id));
            setNoteId(id ?? null);
            const next = { ...formRef.current, title: fields.title, content };
            setForm(next);
            setBaseline(snapshot(next));
            setStatus("Saved");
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
        Notes.clearDraft(draftKeyFor(noteId));
        const run = confirmAction?.run;
        setConfirmAction(null);
        setBaseline(snapshot(formRef.current));
        if (run) run(); else onClose?.();
    };

    const keepDraftAndRun = () => {
        // Persist synchronously: closing clears the pending autosave timer.
        // If the draft cannot be stored, keep the editor open instead of
        // silently losing the edit.
        if (!persistDraft()) {
            setConfirmAction(null);
            return;
        }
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

    // Deleting is destructive and has no undo, so it always asks first,
    // even when the form is clean.
    const requestDelete = () => {
        if (noteId == null || saving) return;
        const id = noteId;
        setConfirmAction({
            kind: "delete",
            run: async () => {
                try {
                    await Notes.deleteNote(id);
                    Notes.clearDraft(String(id));
                    await loadNote(null);
                } catch (e) {
                    logger.error("Failed to delete note", e, "NotesEditor");
                }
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
    const subTopics = topics.filter(t => sameId(t.parentId, form.topicId));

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

    // Escape unwinds one layer at a time; Tab stays inside the dialog.
    const onPanelKeyDown = e => {
        if (e.key === "Escape") {
            if (showInsert) {
                e.preventDefault();
                e.stopPropagation();
                setShowInsert(null);
                titleRef.current?.focus();
                return;
            }
            if (topicDraft) {
                e.preventDefault();
                e.stopPropagation();
                setTopicDraft(null);
                titleRef.current?.focus();
                return;
            }
            if (confirmAction) {
                e.preventDefault();
                e.stopPropagation();
                setConfirmAction(null);
                return;
            }
            if (!saving) {
                e.preventDefault();
                guard(closeNow);
            }
            return;
        }
        if (e.key !== "Tab") return;
        const panel = panelRef.current;
        if (!panel) return;
        const focusable = Array.from(panel.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])'))
            .filter(el => el.getClientRects().length > 0);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (e.shiftKey && (active === first || !panel.contains(active))) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && (active === last || !panel.contains(active))) {
            e.preventDefault();
            first.focus();
        }
    };

    if (!isOpen) return null;

    return jsx("div", {
        className: "mm-notes-overlay",
        onKeyDown: onPanelKeyDown,
        onMouseDown: e => { if (e.target === e.currentTarget) guard(closeNow); },
        children: jsx("div", {
            className: "mm-notes-panel",
            ref: panelRef,
            role: "dialog",
            "aria-modal": "true",
            "aria-labelledby": "mm-notes-dialog-title",
            children: [
                jsx("h2", { id: "mm-notes-dialog-title", className: "sr-only", children: "Note editor" }),
                jsx("section", { className: "mm-notes-main", children: [
                    jsx("div", { className: "mm-notes-toolbar", children: [
                        jsx(ToolButton, { title: "Heading 1", active: formatState.h1, onClick: () => exec("formatBlock", "<h1>"), children: jsx(H1Icon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Heading 2", active: formatState.h2, onClick: () => exec("formatBlock", "<h2>"), children: jsx(H2Icon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Heading 3", active: formatState.h3, onClick: () => exec("formatBlock", "<h3>"), children: jsx(H3Icon, { size: 15 }) }),
                        jsx("span", { className: "mm-notes-toolbar-sep" }),
                        jsx(ToolButton, { title: "Bold", active: formatState.bold, onClick: () => exec("bold"), children: jsx(BoldIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Italic", active: formatState.italic, onClick: () => exec("italic"), children: jsx(ItalicIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Underline", active: formatState.underline, onClick: () => exec("underline"), children: jsx(UnderlineIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Strikethrough", active: formatState.strike, onClick: () => exec("strikeThrough"), children: jsx(StrikeIcon, { size: 15 }) }),
                        jsx("span", { className: "mm-notes-toolbar-sep" }),
                        jsx(ToolButton, { title: "Bulleted list", active: formatState.ul, onClick: () => exec("insertUnorderedList"), children: jsx(ListIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Numbered list", active: formatState.ol, onClick: () => exec("insertOrderedList"), children: jsx(ListOrderedIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Quote", active: formatState.quote, onClick: () => exec("formatBlock", "<blockquote>"), children: jsx(QuoteIcon, { size: 15 }) }),
                        jsx("span", { className: "mm-notes-toolbar-sep" }),
                        jsx(ToolButton, { title: "Insert link", active: showInsert === "link", onClick: () => { setShowInsert(v => v === "link" ? null : "link"); setInsertUrl(""); }, children: jsx(LinkIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Insert image (file or paste)", onClick: () => fileInputRef.current?.click(), children: jsx(ImageIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Insert table", onClick: () => exec("insertHTML", "<table><thead><tr><th>Header</th><th>Header</th></tr></thead><tbody><tr><td>&nbsp;</td><td>&nbsp;</td></tr><tr><td>&nbsp;</td><td>&nbsp;</td></tr></tbody></table><p><br></p>"), children: jsx(TableIcon, { size: 15 }) }),
                        jsx(ToolButton, { title: "Inline code", active: formatState.code, onClick: () => exec("formatBlock", "<pre>"), children: jsx(CodeIcon, { size: 15 }) }),
                        jsx("span", { className: "mm-notes-toolbar-spacer" }),
                        jsx("button", { type: "button", className: "mm-btn", disabled: saving, onClick: () => guard(closeNow), children: "Cancel" }),
                        jsx("button", { type: "button", className: "mm-btn mm-btn--primary", disabled: saving, onClick: async () => { const id = await doSave(); if (id != null) setStatus("Saved"); }, children: saving ? "Saving…" : "Save" })
                    ] }),
                    showInsert && jsx("div", { className: "mm-notes-insert-row", children: [
                        jsx("input", {
                            autoFocus: true,
                            value: insertUrl,
                            placeholder: "https://example.com",
                            onChange: e => setInsertUrl(e.target.value),
                            onKeyDown: e => {
                                if (e.key === "Enter") {
                                    e.preventDefault();
                                    insertLink();
                                }
                            }
                        }),
                        jsx("button", { type: "button", className: "mm-btn mm-btn--primary", onClick: insertLink, children: "Insert" }),
                        jsx("button", { type: "button", className: "mm-btn", onClick: () => setShowInsert(null), children: "Close" })
                    ] }),
                    jsx("div", { className: "mm-notes-title-row", children: [
                        jsx("input", {
                            ref: titleRef,
                            className: "mm-notes-title",
                            value: form.title,
                            placeholder: "Untitled Note",
                            onChange: e => setField("title", e.target.value)
                        }),
                        status && jsx("span", { className: "mm-notes-status", children: status }),
                        noteId != null && jsx("button", { type: "button", className: "mm-icon-btn", title: "Delete note", "aria-label": "Delete note", onClick: requestDelete, children: jsx(TrashIcon, { size: 16 }) })
                    ] }),
                    jsx("div", { className: "mm-notes-meta-row", children: [
                        jsx("span", { className: "mm-notes-select-wrap", children: [
                            jsx("span", { children: "Topic" }),
                            jsx(NotesSelect, {
                                value: form.topicId,
                                placeholder: "None",
                                options: [{ value: "", label: "None" }].concat(rootTopics.map(t => ({ value: t.id, label: t.name }))),
                                onChange: value => setForm(prev => ({ ...prev, topicId: value || null, subtopicId: null }))
                            }),
                            jsx("button", { type: "button", className: "mm-icon-btn", title: "New topic", onClick: () => setTopicDraft({ parent: null, name: "" }), children: jsx(PlusIcon, { size: 13 }) })
                        ] }),
                        jsx("span", { className: "mm-notes-select-wrap", children: [
                            jsx("span", { children: "Subtopic" }),
                            jsx(NotesSelect, {
                                value: form.subtopicId,
                                placeholder: "None",
                                disabled: !form.topicId,
                                options: [{ value: "", label: "None" }].concat(subTopics.map(t => ({ value: t.id, label: t.name }))),
                                onChange: value => setField("subtopicId", value || null)
                            }),
                            jsx("button", { type: "button", className: "mm-icon-btn", title: "New subtopic", disabled: !form.topicId, onClick: () => setTopicDraft({ parent: form.topicId, name: "" }), children: jsx(PlusIcon, { size: 13 }) })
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
                        jsx("button", { type: "button", className: "mm-icon-btn", title: "Add tag", onClick: addTag, children: jsx(PlusIcon, { size: 13 }) })
                    ] }),
                    topicDraft && jsx("div", { className: "mm-notes-topic-row", children: [
                        jsx("span", { children: topicDraft.parent ? "New subtopic" : "New topic" }),
                        jsx("input", {
                            autoFocus: true,
                            value: topicDraft.name,
                            onChange: e => setTopicDraft(prev => ({ ...prev, name: e.target.value })),
                            onKeyDown: e => {
                                if (e.key === "Enter") { e.preventDefault(); createTopicInline(topicDraft.parent); }
                            }
                        }),
                        jsx("button", { type: "button", className: "mm-btn mm-btn--primary", onClick: () => createTopicInline(topicDraft.parent), children: "Create" }),
                        jsx("button", { type: "button", className: "mm-btn", onClick: () => setTopicDraft(null), children: "Cancel" })
                    ] }),
                    jsx("input", {
                        ref: fileInputRef,
                        type: "file",
                        accept: "image/*",
                        multiple: true,
                        style: { display: "none" },
                        onChange: e => {
                            insertImageFiles(e.target.files);
                            e.target.value = "";
                        }
                    }),
                    jsx("div", {
                        ref: editorRef,
                        className: "mm-notes-body",
                        contentEditable: true,
                        suppressContentEditableWarning: true,
                        spellCheck: true,
                        role: "textbox",
                        "aria-multiline": "true",
                        "aria-label": "Note content",
                        onInput: syncFromEditor,
                        onPaste: onEditorPaste,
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
                        jsx("button", { type: "button", className: "mm-btn", onClick: () => setShowMore(v => !v), children: jsx(MoreIcon, { size: 14 }) }),
                        showMore && jsx("div", { className: "mm-notes-more", children: [
                            jsx("button", { type: "button", onClick: () => { exec("undo"); setShowMore(false); }, children: [jsx(UndoIcon, { size: 13 }), " Undo"] }),
                            jsx("button", { type: "button", onClick: () => { exec("redo"); setShowMore(false); }, children: [jsx(RedoIcon, { size: 13 }), " Redo"] }),
                            jsx("button", { type: "button", onClick: () => { exec("removeFormat"); setShowMore(false); }, children: "Clear formatting" })
                        ] })
                    ] })
                ] }),
                confirmAction && jsx("div", { className: "mm-notes-confirm", children: jsx("div", { className: "mm-notes-confirm-card", children: [
                    jsx("h3", { children: confirmAction.kind === "delete" ? "Delete note" : "Unsaved changes" }),
                    jsx("p", { children: confirmAction.kind === "delete"
                        ? "Delete this note? This cannot be undone."
                        : "This note has edits that are not saved. What do you want to do?" }),
                    jsx("div", { className: "mm-notes-confirm-actions", children: confirmAction.kind === "delete"
                        ? [
                            jsx("button", { type: "button", className: "mm-btn", onClick: () => setConfirmAction(null), children: "Cancel" }),
                            jsx("button", { type: "button", className: "mm-btn mm-btn--primary", onClick: () => { const run = confirmAction.run; setConfirmAction(null); if (run) run(); }, children: "Delete" })
                        ]
                        : [
                            jsx("button", { type: "button", className: "mm-btn", onClick: () => setConfirmAction(null), children: "Keep editing" }),
                            jsx("button", { type: "button", className: "mm-btn", onClick: discardAndRun, children: "Discard" }),
                            jsx("button", { type: "button", className: "mm-btn", onClick: keepDraftAndRun, children: "Keep draft" }),
                            jsx("button", { type: "button", className: "mm-btn mm-btn--primary", onClick: saveAndRun, children: "Save" })
                        ] })
                ] }) })
            ]
        })
    });
}
