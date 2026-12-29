// ----------------------------------------------------------------
// reader-capabilities.js — capability resolution for content readers
// ----------------------------------------------------------------
// Reader behaviour is a property of the CONTENT FORMAT, not of the publisher
// that supplied it. A library declares the format capabilities it needs in
// `manifest.reader.capabilities`; a schema probe covers folders that predate
// manifests; a single documented legacy alias table keeps resources packaged
// before capabilities existed working exactly as they did.
//
// Resolution tiers (first hit wins per capability):
//   1. manifest.reader.capabilities   — declared by the resource author
//   2. schema probe (config.schema)   — inferred from the DB tables present
//   3. legacy alias (adapter key)     — pre-manifest compatibility only
//
// The same model covers question banks (`resolveQbankCapabilities`): a bank
// declares e.g. `learning-card-recommendations`; pre-manifest banks keep the
// behaviour they had through the legacy alias table.
//
// No publisher name is read here. The legacy alias table is keyed by ADAPTER
// KEY (a format/interface identity), and is documented as removable once no
// pre-manifest resource imports remain.
// ----------------------------------------------------------------

import { normalizeAdapterKey, normalizePlatform } from "./platform-keys.js";

/** Reader capability vocabulary (mirrored by resource_manifest.rs). */
export const READER_CAPABILITY = {
    /** Article HTML references assets through `javascript:appAction(...)` links. */
    APP_ACTION_LINKS: "app-action-links",
    /** Figures/tables live in a separate `Graphics` table, not inline. */
    EXTERNAL_GRAPHICS: "external-graphics",
    /** Heading text carries an end marker (em dash) and list items use glyph spans. */
    HTML_NORMALIZATION: "html-normalization",
    /** Reader renders full-bleed without the app sidebar/menu chrome. */
    EMBEDDED_SHELL: "embedded-shell",
    /** TOC is navigated by drilling into categories instead of a flat tree. */
    TOC_DRILLDOWN: "toc-drilldown",
    /** External links may be wrapped in a redirector (`target_url` query param). */
    EXTERNAL_REDIRECT_UNWRAP: "external-redirect-unwrap",
    /** `<img data-original="…">` is the real source, resolved under an asset dir. */
    DATA_ORIGINAL_SRC: "data-original-src",
};

/** Question-bank capability vocabulary. */
export const QBANK_CAPABILITY = {
    /** Topic recommendations from the Refs table for missed/unanswered questions. */
    REFERENCE_RECOMMENDATIONS: "reference-recommendations",
    /** Study recommendations from learning-card markers in explanations. */
    LEARNING_CARD_RECOMMENDATIONS: "learning-card-recommendations",
};

const READER_TOKENS = new Set(Object.values(READER_CAPABILITY));
const QBANK_TOKENS = new Set(Object.values(QBANK_CAPABILITY));
export const ALL_CAPABILITY_TOKENS = Object.freeze([
    ...READER_TOKENS,
    ...QBANK_TOKENS,
]);

// ------------------------------------------------------------------
// Legacy alias tables (pre-manifest resources only).
//
// Keyed by adapter key — the format/interface contract the resource opens
// with — never by publisher name. Delete an entry only when no resource
// without a manifest can still be opened by it.
// ------------------------------------------------------------------
const LEGACY_READER_CAPABILITIES = {
    "article-parts": [
        READER_CAPABILITY.APP_ACTION_LINKS,
        READER_CAPABILITY.EXTERNAL_GRAPHICS,
        READER_CAPABILITY.HTML_NORMALIZATION,
        READER_CAPABILITY.EMBEDDED_SHELL,
        READER_CAPABILITY.TOC_DRILLDOWN,
        READER_CAPABILITY.EXTERNAL_REDIRECT_UNWRAP,
    ],
};

// Question banks all open through the SAME adapter (`qbank`), so the legacy
// key here is the platform string a pre-manifest bank was discovered with.
const LEGACY_QBANK_CAPABILITIES = {
    qbank: [QBANK_CAPABILITY.REFERENCE_RECOMMENDATIONS],
    "study-qbank": [QBANK_CAPABILITY.LEARNING_CARD_RECOMMENDATIONS],
};

/** The canonical adapter identity a config opens with (key, then manifest). */
function adapterIdentity(config) {
    if (!config) return "";
    const raw = String(
        config.adapterKey || config.adapter || (config.manifest && config.manifest.adapter) || ""
    ).trim().toLowerCase();
    return raw ? normalizeAdapterKey(raw) : "";
}

/** The canonical platform string a config was discovered with. */
function platformIdentity(config) {
    const raw = String((config && config.platform) || "").trim().toLowerCase();
    return raw ? normalizePlatform(raw) : "";
}

function declaredCapabilities(manifest) {
    const raw = manifest && manifest.reader && manifest.reader.capabilities;
    return Array.isArray(raw) ? raw.filter(t => typeof t === "string") : [];
}

/**
 * Schema-probe tier: infer format capabilities from the tables a library
 * actually ships. Only unambiguous table shapes are inferred. This tier only
 * runs for a resource that declares no capability list.
 */
function probedCapabilities(config) {
    const tables = (config && config.schema && config.schema.tables) || {};
    const has = name => !!tables[name];
    const out = [];
    if (has("graphics")) {
        out.push(READER_CAPABILITY.EXTERNAL_GRAPHICS, READER_CAPABILITY.APP_ACTION_LINKS);
    }
    return out;
}

/**
 * Asset tier: `manifest.reader.assets` is a separate declaration from the
 * capability list, so `originalSrcDir` keeps implying DATA_ORIGINAL_SRC even
 * when the resource declares its capabilities explicitly.
 */
function assetCapabilities(config) {
    const assets = (config && config.manifest && config.manifest.reader && config.manifest.reader.assets) || {};
    return typeof assets.originalSrcDir === "string" && assets.originalSrcDir
        ? [READER_CAPABILITY.DATA_ORIGINAL_SRC]
        : [];
}

/**
 * A declared capability list is authoritative — even an empty one. The legacy
 * alias table only speaks for resources that declare nothing (pre-manifest
 * packaging, or a manifest that predates the capability vocabulary).
 */
function capabilitiesAreDeclared(manifest) {
    return !!(manifest && manifest.reader && Array.isArray(manifest.reader.capabilities));
}

function capabilitiesFor(config, tokens, legacyTable) {
    const caps = new Set();
    const manifest = config && config.manifest;
    const declared = declaredCapabilities(manifest);
    if (!capabilitiesAreDeclared(manifest)) {
        // Pre-manifest resources were identified by adapter key, and a legacy
        // catalog descriptor may carry only the platform string, so both are
        // consulted. This is the compat tier — it never runs for a resource
        // that declares `reader.capabilities`.
        const identity = adapterIdentity(config);
        const platform = platformIdentity(config);
        for (const t of legacyTable[identity] || []) caps.add(t);
        for (const t of legacyTable[platform] || []) caps.add(t);
        // The schema probe is inference too: a declared list (even an empty
        // one) replaces it completely.
        for (const t of probedCapabilities(config)) caps.add(t);
    }
    for (const t of assetCapabilities(config)) caps.add(t);
    for (const t of declared) {
        if (tokens.has(t)) caps.add(t);
    }
    return caps;
}

/**
 * Resolve the capabilities an article/library reader needs for this config.
 * Returns a Set-like object with `has(capability)`.
 */
export function resolveReaderCapabilities(config) {
    const caps = capabilitiesFor(config, READER_TOKENS, LEGACY_READER_CAPABILITIES);
    return {
        config,
        has: cap => caps.has(cap),
        list: () => [...caps],
    };
}

/**
 * Resolve question-bank capabilities (recommendation panels, study links).
 * Declared capabilities come first; the legacy table keys on the platform a
 * pre-manifest bank was discovered with (they all share the `qbank` adapter).
 */
export function resolveQbankCapabilities(config) {
    const caps = new Set();
    const manifest = config && config.manifest;
    if (!capabilitiesAreDeclared(manifest)) {
        const identity = adapterIdentity(config);
        const platform = platformIdentity(config);
        for (const t of LEGACY_QBANK_CAPABILITIES[platform] || []) caps.add(t);
        for (const t of LEGACY_QBANK_CAPABILITIES[identity] || []) caps.add(t);
    }
    for (const t of declaredCapabilities(manifest)) {
        if (QBANK_TOKENS.has(t)) caps.add(t);
    }
    return {
        config,
        has: cap => caps.has(cap),
        list: () => [...caps],
    };
}

/**
 * Asset directory used when a document's `<img data-original="…">` is the real
 * source. Declared as `manifest.reader.assets.originalSrcDir`; the legacy
 * textbook alias keeps pre-manifest resources rendering.
 */
export function dataOriginalDir(config) {
    const assets = (config && config.manifest && config.manifest.reader && config.manifest.reader.assets) || {};
    if (typeof assets.originalSrcDir === "string" && assets.originalSrcDir) return assets.originalSrcDir;
    // Pre-manifest descriptor: the folder only carries the platform string.
    const identity = adapterIdentity(config) || platformIdentity(config);
    return identity === "textbook" ? "Resources-E" : null;
}
