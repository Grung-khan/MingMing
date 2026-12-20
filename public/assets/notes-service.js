// ----------------------------------------------------------------
// notes-service.js — Notebook data access
// ----------------------------------------------------------------
// Native (Tauri): notes live in local-databases/notebook/notes.db through
// the Rust notes_* commands. The article reader opens the same file as a
// normal library resource.
//
// Web/dev fallback: the legacy mingming_notebook JSON keeps the editor
// usable when no Tauri runtime exists (the reader part needs the desktop
// app).
//
// Also owns: one-time legacy migration, per-note drafts, backup adapter.
//
// Exports: isNotesNativeAvailable, initNotes, migrateLegacyNotesOnce,
//          listTopics, createTopic, renameTopic, deleteTopic,
//          listNotes, getNote, createNote, updateNote, deleteNote, moveNote,
//          notesForBackup, restoreNotes,
//          readDraft, writeDraft, clearDraft, listDrafts,
//          NOTES_LEGACY_KEY
// Imports: constants.js, helpers.js, logger.js, user-data-repository.js
// Used by: notes-editor.js, notebook-screen.js, qbank.js, ui-components.js
// ----------------------------------------------------------------

import { LS_KEYS } from "./constants.js";
import { safeLocalStorage } from "./helpers.js";
import { logger } from "./logger.js";
import { repositoryReady } from "./user-data-repository.js";

export const NOTES_LEGACY_KEY = "mingming_notebook";

function getInvoke() {
    const t = typeof window !== "undefined" ? window.__TAURI__ : null;
    return t && (t.core?.invoke || t.invoke) ? (t.core?.invoke || t.invoke).bind(t.core || t) : null;
}

export function isNotesNativeAvailable() {
    return !!getInvoke();
}

async function call(command, args = {}) {
    const invoke = getInvoke();
    if (!invoke) throw new Error("notes storage needs the desktop app");
    return invoke(command, args);
}

// ---- Legacy JSON fallback --------------------------------------

function readLegacyValue() {
    try {
        const raw = safeLocalStorage.getItem(NOTES_LEGACY_KEY);
        if (!raw) return { notes: [], version: 1 };
        const parsed = JSON.parse(raw);
        return parsed && Array.isArray(parsed.notes) ? parsed : { notes: [], version: 1 };
    } catch (e) {
        logger.warn("Failed to read legacy notebook", e, "NotesService");
        return { notes: [], version: 1 };
    }
}

function writeLegacyValue(value) {
    try {
        if (safeLocalStorage.setItem(NOTES_LEGACY_KEY, JSON.stringify(value))) return true;
        logger.error("Failed to write legacy notebook: storage rejected the write", null, "NotesService");
        return false;
    } catch (e) {
        logger.error("Failed to write legacy notebook", e, "NotesService");
        return false;
    }
}

function legacyTopics(notes) {
    const names = new Map();
    const walk = (list, parent) => {
        for (const note of list || []) {
            const name = note.categoryId;
            if (name && !names.has(name)) names.set(name, { id: name, name, parentId: parent, noteCount: 0 });
            if (name) names.get(name).noteCount += 1;
            walk(note.children, name || parent);
        }
    };
    walk(notes, null);
    return Array.from(names.values());
}

function legacyListNotes(query, topicId) {
    const q = String(query || "").trim().toLowerCase();
    const out = [];
    const walk = (list, topic, subtopic) => {
        for (const note of list || []) {
            const plain = String(note.content || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
            const tags = Array.isArray(note.tags) ? note.tags : [];
            const noteTopic = note.categoryId || topic || null;
            const okTopic = !topicId || noteTopic === topicId || subtopic === topicId;
            const hay = `${note.title || ""} ${plain}`.toLowerCase();
            if (okTopic && (!q || hay.includes(q))) {
                out.push({
                    id: note.id,
                    title: note.title || "Untitled Note",
                    tags,
                    topicId: noteTopic,
                    topicName: noteTopic,
                    subtopicId: subtopic || null,
                    subtopicName: subtopic || null,
                    createdAt: note.createdAt || "",
                    updatedAt: note.updatedAt || "",
                    excerpt: plain.slice(0, 160)
                });
            }
            walk(note.children, noteTopic, subtopic);
        }
    };
    walk(readLegacyValue().notes, null, null);
    return out;
}

// ---- Topics ----------------------------------------------------

export async function listTopics() {
    if (isNotesNativeAvailable()) return call("notes_list_topics");
    return legacyTopics(readLegacyValue().notes);
}

export async function createTopic(name, parentId = null) {
    if (!isNotesNativeAvailable()) return String(name || "").trim();
    const result = await call("notes_create_topic", { name, parentId });
    await refreshNotesCache();
    return result;
}

export async function renameTopic(id, name) {
    if (isNotesNativeAvailable()) {
        const result = await call("notes_rename_topic", { id, name });
        await refreshNotesCache();
        return result;
    }
    const value = readLegacyValue();
    const walk = list => {
        for (const note of list || []) {
            if (note.categoryId === id) note.categoryId = name;
            walk(note.children);
        }
    };
    walk(value.notes);
    return writeLegacyValue(value);
}

export async function deleteTopic(id) {
    if (isNotesNativeAvailable()) {
        const result = await call("notes_delete_topic", { id });
        await refreshNotesCache();
        return result;
    }
    const value = readLegacyValue();
    const walk = list => {
        for (const note of list || []) {
            if (note.categoryId === id) note.categoryId = null;
            walk(note.children);
        }
    };
    walk(value.notes);
    return writeLegacyValue(value);
}

// ---- Notes -----------------------------------------------------

export async function listNotes({ query = "", topicId = null } = {}) {
    if (isNotesNativeAvailable()) return call("notes_list", { query, topicId });
    return legacyListNotes(query, topicId);
}

export async function getNote(id) {
    if (isNotesNativeAvailable()) return call("notes_get", { id });
    const find = list => {
        for (const note of list || []) {
            if (String(note.id) === String(id)) {
                return {
                    id: note.id,
                    title: note.title || "Untitled Note",
                    content: note.content || "",
                    tags: note.tags || [],
                    topicId: note.categoryId || null,
                    topicName: note.categoryId || null,
                    subtopicId: null,
                    subtopicName: null,
                    contextType: note.contextType || null,
                    contextId: note.contextId || null,
                    contextTitle: note.contextTitle || null,
                    createdAt: note.createdAt || "",
                    updatedAt: note.updatedAt || ""
                };
            }
            const child = find(note.children);
            if (child) return child;
        }
        return null;
    };
    return find(readLegacyValue().notes);
}

function legacyFields(fields) {
    return {
        title: fields.title || "Untitled Note",
        content: fields.content || "",
        tags: Array.isArray(fields.tags) ? fields.tags : [],
        categoryId: fields.subtopicId || fields.topicId || undefined,
        contextType: fields.contextType || "general",
        contextId: fields.contextId || undefined,
        contextTitle: fields.contextTitle || undefined
    };
}

export async function createNote(fields) {
    if (isNotesNativeAvailable()) {
        const saved = await call("notes_create", { fields });
        refreshNotesCache();
        return saved;
    }
    const value = readLegacyValue();
    const now = new Date().toISOString();
    const note = {
        id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        ...legacyFields(fields),
        children: [],
        createdAt: now,
        updatedAt: now
    };
    value.notes.push(note);
    if (!writeLegacyValue(value)) throw new Error("note could not be saved: storage rejected the write");
    return getNote(note.id);
}

export async function updateNote(id, fields) {
    if (isNotesNativeAvailable()) {
        const saved = await call("notes_update", { id, fields });
        refreshNotesCache();
        return saved;
    }
    const value = readLegacyValue();
    const patch = legacyFields(fields);
    const walk = list => {
        for (const note of list || []) {
            if (String(note.id) === String(id)) {
                // Assign only real values: an undefined field used to wipe the
                // note's topic when the editor sent an empty selection.
                for (const [key, val] of Object.entries(patch)) {
                    if (val !== undefined) note[key] = val;
                }
                note.updatedAt = new Date().toISOString();
                return true;
            }
            if (walk(note.children)) return true;
        }
        return false;
    };
    walk(value.notes);
    if (!writeLegacyValue(value)) throw new Error("note could not be updated: storage rejected the write");
    return getNote(id);
}

export async function deleteNote(id) {
    if (isNotesNativeAvailable()) {
        const result = await call("notes_delete", { id });
        refreshNotesCache();
        return result;
    }
    const value = readLegacyValue();
    // Keep the recursive result: the old filter walked children but threw the
    // pruned subtrees away, so a nested note (or its descendants) survived.
    const walk = list => {
        const kept = [];
        for (const note of list || []) {
            if (String(note.id) === String(id)) continue;
            note.children = walk(note.children);
            kept.push(note);
        }
        return kept;
    };
    value.notes = walk(value.notes);
    return writeLegacyValue(value);
}

export async function moveNote(id, parentId) {
    if (isNotesNativeAvailable()) {
        const result = await call("notes_move", { id, parentId });
        await refreshNotesCache();
        return result;
    }
    const value = readLegacyValue();
    const walk = list => {
        for (const note of list || []) {
            if (String(note.id) === String(id)) {
                note.categoryId = parentId || undefined;
                return true;
            }
            if (walk(note.children)) return true;
        }
        return false;
    };
    walk(value.notes);
    return writeLegacyValue(value);
}

// ---- Legacy migration -----------------------------------------

function countLegacyNotes(value) {
    let count = 0;
    const walk = list => {
        for (const note of list || []) {
            count += 1;
            walk(note.children);
        }
    };
    walk(value.notes);
    return count;
}

function markMigrated() {
    try {
        window.localStorage.setItem(LS_KEYS.NOTES_MIGRATED, "1"); // failure is logged in the catch
    } catch (e) {
        // A lost marker only means the (verified, idempotent) migration runs
        // again next boot; the legacy notes are still the source until then.
        logger.warn("Could not persist the notes migration marker", e, "NotesService");
    }
}

export async function migrateLegacyNotesOnce() {
    if (!isNotesNativeAvailable()) return { migrated: 0, skipped: true };
    try {
        await repositoryReady;
    } catch {}
    try {
        if (window.localStorage.getItem(LS_KEYS.NOTES_MIGRATED) === "1") return { migrated: 0, skipped: true };
        const raw = safeLocalStorage.getItem(NOTES_LEGACY_KEY);
        if (!raw) {
            markMigrated();
            return { migrated: 0 };
        }
        const value = JSON.parse(raw);
        const expected = countLegacyNotes(value);
        if (!expected) {
            markMigrated();
            return { migrated: 0 };
        }
        const imported = await call("notes_import_legacy", { notesJson: raw });
        if (Number(imported) < expected) {
            throw new Error(`legacy import incomplete: ${imported}/${expected}`);
        }
        // Only after a verified import: the DB is now the source of truth.
        safeLocalStorage.removeItem(NOTES_LEGACY_KEY); // best-effort cleanup: the marker stops a re-import
        markMigrated();
        logger.info(`Migrated ${imported} notes into notes.db`, null, "NotesService");
        return { migrated: Number(imported) };
    } catch (e) {
        logger.error("Notebook migration failed; legacy notes kept", e, "NotesService");
        return { migrated: 0, error: String(e && e.message || e) };
    }
}

// Synchronous cache for the renderer backup fallback: the backup builder is
// synchronous, but notes.db can only be read through async commands.
let cachedNotesValue = null;

async function refreshNotesCache() {
    if (!isNotesNativeAvailable()) {
        cachedNotesValue = null;
        return null;
    }
    try {
        cachedNotesValue = JSON.parse(await call("notes_export_json"));
    } catch (e) {
        logger.warn("Failed to cache notes for backup", e, "NotesService");
    }
    return cachedNotesValue;
}

export function getCachedNotesValue() {
    return cachedNotesValue;
}

export async function initNotes() {
    const result = await migrateLegacyNotesOnce();
    await refreshNotesCache();
    return result;
}

// ---- Drafts ----------------------------------------------------

export function readDraft(id) {
    try {
        const raw = window.localStorage.getItem(LS_KEYS.NOTE_DRAFT(id));
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

export function writeDraft(id, draft) {
    try {
        window.localStorage.setItem(LS_KEYS.NOTE_DRAFT(id), JSON.stringify({ ...draft, updatedAt: Date.now() })); // failure is reported to the caller
        return true; // failure is reported to the caller
    } catch {
        return false;
    }
}

export function clearDraft(id) {
    try {
        window.localStorage.removeItem(LS_KEYS.NOTE_DRAFT(id)); // best-effort cache
    } catch {}
}

export function listDrafts() {
    const out = new Map();
    try {
        const prefix = LS_KEYS.NOTE_DRAFT("");
        for (let i = 0; i < window.localStorage.length; i++) {
            const key = window.localStorage.key(i);
            if (!key || !key.startsWith(prefix)) continue;
            const id = key.slice(prefix.length);
            try {
                out.set(id, JSON.parse(window.localStorage.getItem(key)));
            } catch {}
        }
    } catch {}
    return out;
}

// ---- Backup adapter -------------------------------------------

export async function notesForBackup() {
    if (isNotesNativeAvailable()) {
        const value = await refreshNotesCache();
        return value || { notes: [], version: 1 };
    }
    return readLegacyValue();
}

export async function restoreNotes(value) {
    if (!value) return 0;
    if (isNotesNativeAvailable()) {
        const count = await call("notes_import_legacy", { notesJson: JSON.stringify(value) });
        refreshNotesCache();
        return count;
    }
    if (!writeLegacyValue(value)) return 0;
    return countLegacyNotes(value);
}
