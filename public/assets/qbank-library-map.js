// ----------------------------------------------------------------
// qbank-library-map.js — link a question-bank publisher to a reference library
// ----------------------------------------------------------------
// The question-bank session shows a Library button that opens the reference
// article for the current topic. Which library is "the" reference library is a
// user fact, not a code fact: the app ships no publisher→library pairing, and
// a user may own several libraries (textbook, article-parts, drug-reference, …)
// or none.
//
// So the pairing is a stored user preference: question-bank identity (the
// manifest `publisher`, or the bank name when a bank declares none) →
// reference-library resource id. Everything here is pure data handling; the
// DOM/registry work happens in the caller.
//
// Resolution order when a bank opens the reader:
//   1. explicit mapping          (what the user chose)
//   2. suggestion                (library publisher matches the bank identity)
//   3. single installed library  (unambiguous, so use it)
//   4. null                      (caller explains it must be mapped)
//
// Imports: constants.js (LS_KEYS), platform-keys.js (PLATFORM) — both leaf
// modules. No DOM, no services, so this is directly testable.
// ----------------------------------------------------------------

import { LS_KEYS } from "./constants.js";
import { ADAPTER_KEY, PLATFORM, normalizeAdapterKey, normalizePlatform } from "./platform-keys.js";

const STORAGE_KEY = LS_KEYS.QBANK_LIBRARY_MAP;

/** Reader adapters that can serve a reference article (legacy values normalise on read). */
const READER_ADAPTERS = new Set([ADAPTER_KEY.ARTICLE, ADAPTER_KEY.ARTICLE_PARTS]);

/** Non-reader library platforms (own browser/workflow, not the article reader). */
const NON_READER_PLATFORMS = new Set([
    PLATFORM.DRUG_REFERENCE,
    PLATFORM.CLINICAL_WORKFLOW,
    PLATFORM.TEXTBOOK,
]);

/** Collapse case/whitespace so "ExampleBank", "examplebank" and " ExampleBank " are one key. */
export function normalizePublisherName(value) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim().toLowerCase();
}

/**
 * The identity a bank is mapped by: its manifest publisher, or (for a bank that
 * declares none) its display name, so every installed bank is mappable.
 */
export function bankIdentity(resource) {
    const manifest = resource && resource.manifest && typeof resource.manifest === "object" ? resource.manifest : {};
    const publisher = String(manifest.publisher || resource?.publisher || "").trim();
    if (publisher) return { label: publisher, key: normalizePublisherName(publisher), declared: true };
    const name = String(manifest.displayName || resource?.name || resource?.displayName || resource?.id || "").trim();
    return { label: name, key: normalizePublisherName(name), declared: false };
}

/** Read the stored map. Malformed or foreign data reads as empty, never throws. */
export function readLibraryMap() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
        const out = {};
        for (const [key, entry] of Object.entries(parsed)) {
            if (!entry || typeof entry !== "object") continue;
            const libraryId = String(entry.libraryId || "").trim();
            const normalized = normalizePublisherName(key);
            if (!normalized || !libraryId) continue;
            out[normalized] = { publisher: String(entry.publisher || ""), libraryId };
        }
        return out;
    } catch (_) {
        return {};
    }
}

/** Persist the map. Returns true when it was written. */
export function writeLibraryMap(map) {
    try {
        const next = map && typeof map === "object" ? map : {};
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); // failure is reported to the caller
        return true;
    } catch (_) {
        return false; // failure is reported to the caller
    }
}

/** Point one bank identity at a library (`label` is the display spelling). */
export function setLibraryLink(label, libraryId) {
    const key = normalizePublisherName(label);
    const id = String(libraryId || "").trim();
    if (!key || !id) return false;
    const map = readLibraryMap();
    map[key] = { publisher: String(label || "").trim(), libraryId: id };
    return writeLibraryMap(map);
}

/** Remove one bank identity's link. */
export function clearLibraryLink(label) {
    const key = normalizePublisherName(label);
    if (!key) return false;
    const map = readLibraryMap();
    if (!(key in map)) return false;
    delete map[key];
    return writeLibraryMap(map);
}

/**
 * True when a resource is a reference library served by the article reader.
 * Drug-reference / clinical-workflow / textbook libraries are their own browser
 * workflows, not reference articles, so they are not offered as a topic source.
 */
export function isReaderLibrary(resource) {
    if (!resource) return false;
    const manifest = resource.manifest && typeof resource.manifest === "object" ? resource.manifest : null;
    const type = String(manifest?.type || resource.type || "").toLowerCase();
    if (type !== "library" && type !== "book") return false;
    const rawAdapter = String(manifest?.adapter || resource.adapter || "").trim().toLowerCase();
    if (rawAdapter) return READER_ADAPTERS.has(normalizeAdapterKey(rawAdapter));
    // No adapter declared (pre-manifest folder): a library platform is the
    // routing signal, exactly like settings-config.adapterKeyFor().
    const platform = normalizePlatform(String(resource.platform || "").trim().toLowerCase());
    return !NON_READER_PLATFORMS.has(platform);
}

/** Fresh list of reader libraries from a resource catalog. */
export function listReaderLibraries(resources) {
    const seen = new Set();
    const out = [];
    for (const resource of Array.isArray(resources) ? resources : []) {
        if (!isReaderLibrary(resource)) continue;
        const id = String(resource.id || resource.resourceId || "").trim();
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push({
            id,
            name: String(resource.manifest?.displayName || resource.displayName || resource.name || id),
            publisher: String(resource.manifest?.publisher || resource.publisher || ""),
        });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Installed banks grouped by identity — the rows the Preferences screen shows.
 * Banks with a manifest publisher group under it; banks without one group under
 * their own name so they stay mappable.
 */
export function listQbankIdentities(resources) {
    const byKey = new Map();
    for (const resource of Array.isArray(resources) ? resources : []) {
        const manifest = resource && resource.manifest && typeof resource.manifest === "object" ? resource.manifest : null;
        const type = String(manifest?.type || resource?.type || "").toLowerCase();
        if (type !== "qbank") continue;
        const identity = bankIdentity(resource);
        if (!identity.key) continue;
        const row = byKey.get(identity.key) || { key: identity.key, label: identity.label, declared: identity.declared, bankNames: [] };
        const name = String(manifest?.displayName || resource?.displayName || resource?.name || resource?.id || "");
        if (name) row.bankNames.push(name);
        byKey.set(identity.key, row);
    }
    return Array.from(byKey.values()).sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Best guess for a bank identity: a library published by the same publisher, or
 * one whose name contains the identity (e.g. "ExampleBank" → "ExampleBank
 * Step 1 Library"). A guess is only ever a default; the stored mapping always
 * wins.
 */
export function suggestLibraryFor(identity, libraries) {
    const key = normalizePublisherName(identity);
    if (!key) return null;
    const pool = Array.isArray(libraries) ? libraries : [];
    const exact = pool.find(library => normalizePublisherName(library.publisher) === key);
    if (exact) return exact;
    const byName = pool.find(library => {
        const name = normalizePublisherName(library.name);
        return name === key || name.startsWith(key + " ") || name.includes(" " + key + " ");
    });
    return byName || null;
}

/**
 * The library a bank should open, plus why. `source` is "mapped" (user choice),
 * "suggested" (publisher match), "only" (the sole installed library) or null.
 */
export function resolveLibrarySelection(identity, libraries, map) {
    const pool = Array.isArray(libraries) ? libraries : [];
    const stored = map && typeof map === "object" ? map : readLibraryMap();
    const key = normalizePublisherName(identity);
    const entry = key ? stored[key] : null;
    if (entry && entry.libraryId) {
        const mapped = pool.find(library => String(library.id) === String(entry.libraryId));
        if (mapped) return { library: mapped, source: "mapped" };
    }
    const suggested = suggestLibraryFor(key, pool);
    if (suggested) return { library: suggested, source: "suggested" };
    if (pool.length === 1) return { library: pool[0], source: "only" };
    return { library: null, source: null };
}
