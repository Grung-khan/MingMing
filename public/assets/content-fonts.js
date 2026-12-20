// content-fonts.js — user-imported fonts for article/quiz content only.
// ----------------------------------------------------------------
// No fonts ship with the app. Native builds store bytes under
// <app-data>/MingMing/fonts/<id>/ via Rust commands. Web/PWA stores them in
// IndexedDB through __PWA_DB_STORE__. The renderer injects @font-face rules
// with blob URLs; content-fonts.css scopes where the family is applied.
//
// Storage shape (LS_KEYS.CONTENT_FONT):
//   { fonts: [{ id, family, enabled, files: [...] }], activeId: <id> }
// Old single-font shape is migrated on read.

import { LS_KEYS } from "./constants.js";
import { logger } from "./logger.js";

const FORMATS = ["woff2", "woff", "ttf", "otf"];
const MAX_FILE = 20 * 1024 * 1024;
const MAX_FONT = 60 * 1024 * 1024; // per-family total
const MAX_TOTAL = 240 * 1024 * 1024; // all stored fonts

let styleEl = null;
let urls = [];

function readStore() {
    let raw;
    try { raw = localStorage.getItem(LS_KEYS.CONTENT_FONT); } catch (_) { return { fonts: [], activeId: null }; }
    if (!raw) return { fonts: [], activeId: null };
    let parsed;
    try { parsed = JSON.parse(raw); } catch (_) { return { fonts: [], activeId: null }; }
    if (!parsed || typeof parsed !== "object") return { fonts: [], activeId: null };
    // Migrate the old single-font shape.
    if (Array.isArray(parsed.fonts)) {
        return { fonts: parsed.fonts.filter(Boolean), activeId: parsed.activeId || null };
    }
    if (parsed.id) {
        const migrated = { fonts: [parsed], activeId: parsed.enabled === false ? null : parsed.id };
        writeStore(migrated);
        return migrated;
    }
    return { fonts: [], activeId: null };
}

function writeStore(store) {
    try {
        localStorage.setItem(LS_KEYS.CONTENT_FONT, JSON.stringify(store)); // failure is logged in the catch
        return true;
    } catch (error) {
        logger.error("Failed to save the content font settings", error, "ContentFonts");
        return false; // failure is reported to the caller
    }
}

function sanitizeId(value) {
    return String(value || "")
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || `font-${Date.now()}`;
}

function formatOf(name) {
    const ext = String(name || "").split(".").pop().toLowerCase();
    return FORMATS.includes(ext) ? ext : null;
}

function roleFromName(name) {
    const n = String(name || "").toLowerCase();
    if (/bold.*italic|italic.*bold|bi\b|bolditalic/.test(n)) return "bolditalic";
    if (/italic|ital/.test(n)) return "italic";
    if (/bold|bld/.test(n)) return "bold";
    return "regular";
}

function faceMeta(role) {
    if (role === "bold") return { weight: "700", style: "normal" };
    if (role === "italic") return { weight: "400", style: "italic" };
    if (role === "bolditalic") return { weight: "700", style: "italic" };
    return { weight: "400", style: "normal" };
}

// Weight hint from the file name. Imported families are normalised to the
// 400-700 range below, so a "Light" or "Black" file cannot make the whole
// reader thin or heavy.
function weightFromName(name) {
    const n = String(name || "").toLowerCase();
    if (/thin|hairline/.test(n)) return 100;
    if (/extra-?light|ultra-?light/.test(n)) return 200;
    if (/semi-?bold|demi-?bold|\bdemi\b/.test(n)) return 600;
    if (/extra-?bold|ultra-?bold/.test(n)) return 800;
    if (/black|heavy/.test(n)) return 900;
    if (/\blight\b/.test(n)) return 300;
    if (/\bmedium\b/.test(n)) return 500;
    if (/\bbold\b|\bbld\b/.test(n)) return 700;
    return 400;
}

function faceWeight(file) {
    if (file && typeof file.sourceWeight === "number") return file.sourceWeight;
    return file && (file.role === "bold" || file.role === "bolditalic") ? 700 : 400;
}

// Build @font-face rules for one family, normalised to exactly 400 (regular)
// and 700 (bold) per style. A single face is declared as the 400-700 range so
// the browser uses it everywhere instead of synthesising extra-bold text.
async function buildFaceRules(font, family, urls) {
    const faces = [];
    for (const file of font.files || []) {
        try {
            const bytes = await readBytes(font, file);
            const url = makeUrl(bytes, file.format);
            urls.push(url);
            const fmt = file.format === "ttf" ? "truetype" : file.format === "otf" ? "opentype" : file.format;
            faces.push({ file, url, fmt });
        } catch (e) {
            logger.warn("[content-fonts] failed to load face", file.name, e);
        }
    }
    const rules = [];
    for (const style of ["normal", "italic"]) {
        const group = faces.filter(face => (face.file.style === "italic" ? "italic" : "normal") === style);
        if (!group.length) continue;
        const nearest = target => group.reduce((best, face) =>
            Math.abs(faceWeight(face.file) - target) < Math.abs(faceWeight(best.file) - target) ? face : best, group[0]);
        const regular = nearest(400), bold = nearest(700);
        const rule = (face, weight) => `@font-face{font-family:"${family}";src:url("${face.url}") format("${face.fmt}");font-weight:${weight};font-style:${style};font-display:swap;}`;
        if (bold === regular) rules.push(rule(regular, "400 700"));
        else rules.push(rule(regular, 400), rule(bold, 700));
    }
    return rules;
}

function tauriInvoke(cmd, args) {
    const w = typeof window !== "undefined" ? window.__TAURI__ : null;
    const invoke = w && (w.core?.invoke || w.invoke);
    if (!invoke) throw new Error("Tauri invoke unavailable");
    return invoke.call(w.core || w, cmd, args);
}

function isNative() {
    return !!(typeof window !== "undefined" && window.__TAURI__);
}

// --- web IndexedDB ---------------------------------------------------------

function webStore() {
    if (typeof window === "undefined" || !window.__PWA_DB_STORE__) throw new Error("Browser storage unavailable");
    return window.__PWA_DB_STORE__;
}

async function webWriteBytes(key, bytes) {
    await webStore().put(key, new Blob([bytes], { type: "application/octet-stream" }));
}

async function webReadBytes(key) {
    const blob = await webStore().get(key);
    if (!blob) throw new Error(`font file missing: ${key}`);
    return new Uint8Array(await blob.arrayBuffer());
}

async function webDeletePrefix(prefix) {
    for (const key of await webStore().keys()) {
        if (String(key).startsWith(prefix)) {
            try { await webStore().remove(key); } catch (_) {}
        }
    }
}

// --- bytes I/O --------------------------------------------------------------

async function readBytes(font, file) {
    if (isNative()) {
        const buf = await tauriInvoke("read_font_file", { id: font.id, name: file.name });
        return new Uint8Array(buf);
    }
    return webReadBytes(`font:${font.id}:${file.name}`);
}

function makeUrl(bytes, format) {
    const mime = { woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf" }[format] || "application/octet-stream";
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

function notify() {
    window.dispatchEvent(new CustomEvent("mm-content-font-changed", {
        detail: { fonts: listFonts(), activeId: currentFont()?.id || null },
    }));
}

// --- public API -------------------------------------------------------------

export function listFonts() {
    return readStore().fonts;
}

export function currentFont() {
    const store = readStore();
    return store.fonts.find(f => f.id === store.activeId) || null;
}

export async function importFonts(files, familyName) {
    const list = Array.from(files || []).filter(Boolean);
    if (!list.length) throw new Error("Select at least one font file.");
    const total = list.reduce((n, f) => n + (f.size || 0), 0);
    if (total > MAX_FONT) throw new Error("Font files exceed 60 MB total.");
    const store = readStore();
    const storedTotal = store.fonts.reduce((n, f) => n + (f.files || []).reduce((m, x) => m + (x.size || 0), 0), 0);
    if (storedTotal + total > MAX_TOTAL) throw new Error("Total imported font storage exceeds 240 MB.");

    const baseId = sanitizeId(familyName || list[0]?.name || "content-font").replace(/-?\d+$/, "");
    let id = baseId || "content-font";
    let n = 1;
    while (store.fonts.some(f => f.id === id)) { id = `${baseId}-${++n}`; }

    const filesMeta = [];
    for (const f of list) {
        const format = formatOf(f.name);
        if (!format) throw new Error(`Unsupported font: ${f.name}. Use .woff2/.woff/.ttf/.otf.`);
        if (f.size > MAX_FILE) throw new Error(`${f.name} exceeds 20 MB.`);
        const role = roleFromName(f.name);
        const name = `${role}.${format}`;
        const bytes = new Uint8Array(await f.arrayBuffer());
        if (isNative()) await tauriInvoke("write_font_file", { id, name, data: Array.from(bytes) });
        else await webWriteBytes(`font:${id}:${name}`, bytes);
        const meta = faceMeta(role);
        filesMeta.push({ role, name, format, weight: meta.weight, style: meta.style, sourceWeight: weightFromName(f.name), size: f.size });
    }
    const font = {
        id,
        family: String(familyName || list[0]?.name || id).replace(/\.[^.]+$/, "").trim() || id,
        enabled: true,
        files: filesMeta,
    };
    store.fonts.push(font);
    store.activeId = id;
    writeStore(store);
    await applyContentFont();
    notify();
    return font;
}

export async function deleteFont(id) {
    const store = readStore();
    const targetId = id || store.activeId;
    if (!targetId) return;
    const font = store.fonts.find(f => f.id === targetId);
    if (!font) return;
    try {
        if (isNative()) await tauriInvoke("delete_font_files", { id: targetId });
        else await webDeletePrefix(`font:${targetId}:`);
    } catch (e) {
        logger.warn("[content-fonts] delete failed", targetId, e);
    }
    store.fonts = store.fonts.filter(f => f.id !== targetId);
    // Removing the active font returns content to the app's default font; do
    // not silently fall back to another imported font.
    if (store.activeId === targetId) store.activeId = null;
    writeStore(store);
    await applyContentFont();
    notify();
}

export async function setFontEnabled(id, enabled) {
    // Back-compat: setFontEnabled(boolean) toggles the active font.
    if (typeof id === "boolean") { enabled = id; id = readStore().activeId; }
    const store = readStore();
    const font = store.fonts.find(f => f.id === id);
    if (!font) return;
    font.enabled = !!enabled;
    if (font.enabled) store.activeId = font.id;
    // Disabling the active font means "give me the default font back", not
    // "switch to the next imported font".
    else if (store.activeId === font.id) store.activeId = null;
    writeStore(store);
    await applyContentFont();
    notify();
}

export async function selectFont(id) {
    const store = readStore();
    if (!store.fonts.some(f => f.id === id)) return;
    store.activeId = id;
    const font = store.fonts.find(f => f.id === id);
    if (font) font.enabled = true;
    writeStore(store);
    await applyContentFont();
    notify();
}

// Rebuild @font-face rules from stored bytes. Blob URLs are revoked first so
// repeated applies never leak memory. Only the active font is injected —
// selecting another font swaps the family at runtime without needing reload.
export async function applyContentFont() {
    for (const url of urls) {
        try { URL.revokeObjectURL(url); } catch (_) {}
    }
    urls = [];
    const font = currentFont();
    const root = document.documentElement;
    if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = "mm-content-font-face";
        document.head.appendChild(styleEl);
    }
    styleEl.textContent = "";
    root.classList.remove("mm-content-font");
    root.style.removeProperty("--mm-content-font-family");
    if (!font || !font.enabled || !Array.isArray(font.files) || !font.files.length) return;

    const rules = await buildFaceRules(font, "MMUserContentFont", urls);
    if (!rules.length) return;
    styleEl.textContent = rules.join("\n");
    root.style.setProperty("--mm-content-font-family", `"MMUserContentFont", Georgia, serif`);
    root.classList.add("mm-content-font");
}

export async function applyContentFontOnBoot() {
    try { await applyContentFont(); } catch (e) { logger.warn("[content-fonts] boot apply failed", e); }
}

// --- settings preview faces -----------------------------------------------
// Preview faces are intentionally separate from the active content face: the
// settings card can show every imported font without changing what the reader
// actually uses. Only the active font gets the MMUserContentFont family.
const previewFaces = new Map(); // font id -> { family, urls }
let previewStyleEl = null;

export async function getFontPreviewFamily(id) {
    const font = readStore().fonts.find(f => f.id === id);
    if (!font || !Array.isArray(font.files) || !font.files.length) return null;
    const cached = previewFaces.get(id);
    if (cached) return cached.family;
    const family = `MMPreview_${String(id).replace(/[^A-Za-z0-9_-]/g, "_")}`;
    const urls = [];
    const rules = await buildFaceRules(font, family, urls);
    if (!rules.length) {
        for (const url of urls) { try { URL.revokeObjectURL(url); } catch (_) {} }
        return null;
    }
    if (!previewStyleEl) {
        previewStyleEl = document.createElement("style");
        previewStyleEl.id = "mm-font-preview-face";
        document.head.appendChild(previewStyleEl);
    }
    previewStyleEl.textContent = [previewStyleEl.textContent, ...rules].filter(Boolean).join("\n");
    previewFaces.set(id, { family, urls });
    return family;
}

export function releaseFontPreviews() {
    for (const { urls } of previewFaces.values()) {
        for (const url of urls) { try { URL.revokeObjectURL(url); } catch (_) {} }
    }
    previewFaces.clear();
    if (previewStyleEl) previewStyleEl.textContent = "";
}
