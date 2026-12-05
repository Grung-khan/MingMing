// content-fonts.js — user-imported fonts for article/quiz content only.
// ----------------------------------------------------------------
// No fonts ship with the app. Native builds store bytes under
// <app-data>/MingMing/fonts/<id>/ via Rust commands. Web/PWA stores them in
// IndexedDB through __PWA_DB_STORE__. The renderer injects @font-face rules
// with blob URLs; content-fonts.css scopes where the family is applied.

import { LS_KEYS } from "./constants.js";
import { logger } from "./logger.js";

const FORMATS = ["woff2", "woff", "ttf", "otf"];
const ROLES = ["regular", "bold", "italic", "bolditalic"];
const MAX_FILE = 20 * 1024 * 1024;
const MAX_TOTAL = 60 * 1024 * 1024;

let styleEl = null;
let urls = [];

function readPref() {
    try {
        const raw = localStorage.getItem(LS_KEYS.CONTENT_FONT);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : null;
    } catch (_) {
        return null;
    }
}

function writePref(pref) {
    try {
        if (pref) localStorage.setItem(LS_KEYS.CONTENT_FONT, JSON.stringify(pref));
        else localStorage.removeItem(LS_KEYS.CONTENT_FONT);
    } catch (_) {}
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
    const buf = await blob.arrayBuffer();
    return new Uint8Array(buf);
}

async function webDeletePrefix(prefix) {
    const keys = await webStore().keys();
    for (const key of keys) {
        if (String(key).startsWith(prefix)) {
            try { await webStore().remove(key); } catch (_) {}
        }
    }
}

// --- bytes I/O --------------------------------------------------------------

async function readBytes(pref, file) {
    if (isNative()) {
        const buf = await tauriInvoke("read_font_file", { id: pref.id, name: file.name });
        // Tauri ipc::Response resolves to ArrayBuffer.
        return new Uint8Array(buf);
    }
    return webReadBytes(`font:${pref.id}:${file.name}`);
}

function makeUrl(bytes, format) {
    const mime = {
        woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf"
    }[format] || "application/octet-stream";
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

// --- public API -------------------------------------------------------------

export function listFonts() {
    const pref = readPref();
    return pref ? [pref] : [];
}

export function currentFont() {
    return readPref();
}

// Import a set of font files as one family. Files with the same role replace
// the old one. Returns the stored preference.
export async function importFonts(files, familyName) {
    const list = Array.from(files || []).filter(Boolean);
    if (!list.length) throw new Error("Select at least one font file.");
    const total = list.reduce((n, f) => n + (f.size || 0), 0);
    if (total > MAX_TOTAL) throw new Error("Font files exceed 60 MB total.");

    const existing = readPref() || {};
    const id = sanitizeId(existing.id || familyName || list[0]?.name || "content-font");
    const filesMeta = [];
    for (const f of list) {
        const format = formatOf(f.name);
        if (!format) throw new Error(`Unsupported font: ${f.name}. Use .woff2/.woff/.ttf/.otf.`);
        if (f.size > MAX_FILE) throw new Error(`${f.name} exceeds 20 MB.`);
        const role = roleFromName(f.name);
        const name = `${role}.${format}`;
        const bytes = new Uint8Array(await f.arrayBuffer());
        if (isNative()) {
            await tauriInvoke("write_font_file", { id, name, data: Array.from(bytes) });
        } else {
            await webWriteBytes(`font:${id}:${name}`, bytes);
        }
        const meta = faceMeta(role);
        filesMeta.push({ role, name, format, weight: meta.weight, style: meta.style });
    }
    const pref = {
        id,
        family: String(familyName || existing.family || id).trim() || id,
        enabled: true,
        files: filesMeta,
    };
    writePref(pref);
    await applyContentFont();
    window.dispatchEvent(new CustomEvent("mm-content-font-changed", { detail: pref }));
    return pref;
}

export async function deleteFont() {
    const pref = readPref();
    if (!pref) return;
    try {
        if (isNative()) await tauriInvoke("delete_font_files", { id: pref.id });
        else await webDeletePrefix(`font:${pref.id}:`);
    } catch (e) {
        logger.warn("[content-fonts] delete failed", e);
    }
    writePref(null);
    applyContentFont();
    window.dispatchEvent(new CustomEvent("mm-content-font-changed", { detail: null }));
}

export async function setFontEnabled(enabled) {
    const pref = readPref();
    if (!pref) return;
    pref.enabled = !!enabled;
    writePref(pref);
    await applyContentFont();
    window.dispatchEvent(new CustomEvent("mm-content-font-changed", { detail: pref }));
}

// Rebuild @font-face rules from stored bytes. Blob URLs are revoked first so
// repeated applies (import/enable/disable/boot) never leak memory.
export async function applyContentFont() {
    for (const url of urls) {
        try { URL.revokeObjectURL(url); } catch (_) {}
    }
    urls = [];
    const pref = readPref();
    const root = document.documentElement;
    if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = "mm-content-font-face";
        document.head.appendChild(styleEl);
    }
    styleEl.textContent = "";
    root.classList.remove("mm-content-font");
    root.style.removeProperty("--mm-content-font-family");
    if (!pref || !pref.enabled || !Array.isArray(pref.files) || !pref.files.length) return;

    const rules = [];
    for (const file of pref.files) {
        try {
            const bytes = await readBytes(pref, file);
            const url = makeUrl(bytes, file.format);
            urls.push(url);
            const meta = faceMeta(file.role);
            rules.push(
                `@font-face{font-family:"MMUserContentFont";src:url("${url}") format("${file.format === "ttf" ? "truetype" : file.format === "otf" ? "opentype" : file.format}");font-weight:${meta.weight};font-style:${meta.style};font-display:swap;}`
            );
        } catch (e) {
            logger.warn("[content-fonts] failed to load face", file.name, e);
        }
    }
    if (!rules.length) return;
    styleEl.textContent = rules.join("\n");
    root.style.setProperty("--mm-content-font-family", `"MMUserContentFont", Georgia, serif`);
    root.classList.add("mm-content-font");
}

export async function applyContentFontOnBoot() {
    try { await applyContentFont(); } catch (e) { logger.warn("[content-fonts] boot apply failed", e); }
}
