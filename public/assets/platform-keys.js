// ----------------------------------------------------------------
// platform-keys.js — canonical platform / type / adapter / appearance keys
// ----------------------------------------------------------------
// Single source of truth for the identifier strings that used to be
// duplicated across modules (and drifted).
//
// Background — the platform -> UI-appearance mapping was previously written
// inline at FOUR call sites in qbank.js (session setup state, its platform
// reset effect, the bank-detail preview, and the root router). They had already
// drifted: the preview site additionally honoured a `viewer-pref-<platform>`
// localStorage override that the live route never read, and carried a dead
// vendor-specific skin branch. One function now.
//
// Naming rules (please read before renaming anything):
//
//  * PLATFORM  = the content schema family a resource conforms to. This is a
//                DATA-layer concept. Canonical values are generic schema
//                names; persisted legacy values are accepted on read through
//                the alias table below and normalised to canonical members.
//  * APPEARANCE = the quiz UI skin shown to the user. This is a PRESENTATION
//                concept and is named after what the UI looks like, not which
//                bank supplies the questions. Every bank can render with any
//                skin by user choice, so APPEARANCE has exactly the skin
//                names ("study", "exam", "mingming").
//  * ADAPTER_KEY = the session-services adapter registry key. Distinct from both
//                PLATFORM and APPEARANCE; it is a code-level lookup.
//  * DB_TYPE = what kind of content the config describes; drives adapter
//                selection ahead of platform (libraries always use the article
//                adapter so they get getTOC).
//
// Imports nothing on purpose: every consumer (qbank.js, settings-config.js, …)
// can import this without creating a cycle.
// ----------------------------------------------------------------

/** Content schema family. Generic canonical vocabulary, persisted verbatim. */
export const PLATFORM = {
    STUDY_QBANK: "study-qbank",
    EXAM_QBANK: "exam-qbank",
    QBANK: "qbank",
    TEXTBOOK: "textbook",
    DRUG_REFERENCE: "drug-reference",
    ARTICLE_PARTS: "article-parts",
    CLINICAL_WORKFLOW: "clinical-workflow",
    OTHER: "other",
};

/** What kind of content a database config describes. */
export const DB_TYPE = {
    LIBRARY: "library",
    BOOK: "book",
    QUESTION_BANK: "question-bank",
    FLASHCARD: "flashcard",
    ARTICLE: "article",
    CCS: "ccs",
};

/** session-services.js adapter registry keys (settings-config.js adapters Map). */
export const ADAPTER_KEY = {
    ARTICLE: "article",
    TEXTBOOK: "textbook",
    QBANK: "qbank",
    STUDY_QBANK: "study-qbank",
    EXAM_QBANK: "exam-qbank",
    DRUG_REFERENCE: "drug-reference",
    /** Article-family reader (parts, audience, external-graphics db). */
    ARTICLE_PARTS: "article-parts",
    CLINICAL_WORKFLOW: "clinical-workflow",
    /** Flashcards: FlashcardDatabaseAdapter, registry key added for manifest routing. */
    FLASHCARD: "flashcard",
    /** CCS clinical case simulations: CCSAdapter, manifest type/adapter "ccs". */
    CCS: "ccs",
};

/**
 * Quiz UI skins. Named for what the UI resembles, not for the bank platform.
 * There is deliberately no generic-banks skin name — every bank can use any
 * skin by user choice, and the unchosen default is the mingming skin.
 */
export const APPEARANCE = {
    STUDY: "study",
    EXAM: "exam",
    MINGMING: "mingming",
};

/**
 * Legacy persisted values, accepted on read only. This alias table (plus the
 * folder-name sniffer patterns below) is the only place legacy brand strings
 * remain in this module; every consumer normalises through it to a canonical
 * member before comparing, keying, or persisting. Delete an entry only when
 * no persisted resource can still carry that value.
 */
export const LEGACY_VALUE_ALIASES = {
    PLATFORM: {
        amboss: PLATFORM.STUDY_QBANK,
        nbme: PLATFORM.EXAM_QBANK,
        uworld: PLATFORM.QBANK,
        "access-medicine": PLATFORM.TEXTBOOK,
        "lexi-drugs": PLATFORM.DRUG_REFERENCE,
        uptodate: PLATFORM.ARTICLE_PARTS,
        visualdx: PLATFORM.CLINICAL_WORKFLOW,
    },
    ADAPTER: {
        amboss: ADAPTER_KEY.STUDY_QBANK,
        nbme: ADAPTER_KEY.EXAM_QBANK,
        uworld: ADAPTER_KEY.QBANK,
        "access-medicine": ADAPTER_KEY.TEXTBOOK,
        "lexi-drugs": ADAPTER_KEY.DRUG_REFERENCE,
        uptodate: ADAPTER_KEY.ARTICLE_PARTS,
        visualdx: ADAPTER_KEY.CLINICAL_WORKFLOW,
    },
    APPEARANCE: {
        amboss: APPEARANCE.STUDY,
        nbme: APPEARANCE.EXAM,
    },
};

const PLATFORM_VALUES = new Set(Object.values(PLATFORM));
const ADAPTER_KEY_VALUES = new Set(Object.values(ADAPTER_KEY));
const APPEARANCE_VALUES = new Set(Object.values(APPEARANCE));

function normalizeWithAliases(value, aliases, canonicalValues) {
    if (typeof value !== "string") return value;
    const key = value.trim().toLowerCase();
    if (!key) return value;
    if (Object.prototype.hasOwnProperty.call(aliases, key)) return aliases[key];
    if (canonicalValues.has(key)) return key;
    return value;
}

/** Legacy platform value -> canonical PLATFORM member. Unknown values pass through unchanged. */
export function normalizePlatform(value) {
    return normalizeWithAliases(value, LEGACY_VALUE_ALIASES.PLATFORM, PLATFORM_VALUES);
}

/** Legacy adapter key -> canonical ADAPTER_KEY member. Unknown values pass through unchanged. */
export function normalizeAdapterKey(value) {
    return normalizeWithAliases(value, LEGACY_VALUE_ALIASES.ADAPTER, ADAPTER_KEY_VALUES);
}

/** Legacy appearance value -> canonical APPEARANCE member. Unknown values pass through unchanged. */
export function normalizeAppearance(value) {
    return normalizeWithAliases(value, LEGACY_VALUE_ALIASES.APPEARANCE, APPEARANCE_VALUES);
}

/** True when the type means "reference content" (article adapter handles it). */
export function isLibraryType(type) {
    return type === DB_TYPE.LIBRARY || type === DB_TYPE.BOOK;
}

/**
 * The canonical resolver: what platform is this resource, and what kind of
 * content is it?
 *
 * Five modules used to answer these questions with their own substring
 * matchers, and they had drifted: the same folder could be recorded under
 * one platform string by the resource manager and another by the registry —
 * the metadata/selection mismatch shape that caused the 0.13.1 regressions.
 * One resolver now, returning canonical members only. Legacy folder-name
 * substrings are kept (pre-manifest folders still carry them); canonical
 * substrings are recognised alongside them.
 *
 * The default depends on the TYPE, and that is the whole point:
 *
 *   - a LIBRARY we do not recognise stays "other" - there is no default
 *     library reader, and the "qbank" default is not valid for libraries
 *     (that is what mis-routed the drug-reference library);
 *   - a QUESTION BANK we do not recognise is "qbank" - the generic qbank
 *     schema is the de-facto standard for the banks this app can open.
 *
 * `type` is the DB_TYPE of the resource. Pass the best known type; the
 * resolver falls back to the name when it is not given.
 */
export function legacyPlatformFromName(name, type) {
    const v = String(name || "").toLowerCase();
    if (v.includes("uptodate") || v.includes("article-parts") || v.includes("articleparts")) return PLATFORM.ARTICLE_PARTS;
    if (v.includes("lexi") || v.includes("drug-reference") || v.includes("drugreference")) return PLATFORM.DRUG_REFERENCE;
    if (v.includes("visualdx") || v.includes("clinical-workflow") || v.includes("clinicalworkflow")) return PLATFORM.CLINICAL_WORKFLOW;
    if (v.includes("access-medicine") || v.includes("textbook")) return PLATFORM.TEXTBOOK;
    if (v.includes("amboss") || v.includes("study-qbank") || v.includes("studyqbank")) return PLATFORM.STUDY_QBANK;
    if (v.includes("nbme") || v.includes("exam-qbank") || v.includes("examqbank")) return PLATFORM.EXAM_QBANK;
    // The other generic banks ship a generic qbank-schema question set, so
    // they read through the generic qbank adapter.
    if (v.includes("uworld") || v.includes("usmlerx") || v.includes("passmedicine") || v.includes("boardvitals") || v.includes("qbank")) return PLATFORM.QBANK;
    return isLibraryType(type) ? PLATFORM.OTHER : PLATFORM.QBANK;
}

/**
 * @deprecated Legacy alias — kept for callers that still name-sniff a folder
 * without a manifest. New code resolves identity from the manifest; only the
 * pre-manifest fallback path may call this.
 */
export const platformFromName = legacyPlatformFromName;

/**
 * The canonical content-type resolver.
 *
 * A flashcard deck is not a question bank and not a library, and the old
 * name-based checks in the registry could not tell them apart - an imported
 * flashcard folder was registered as a question bank.
 */
export function legacyDbTypeFromName(name, type) {
    const explicit = String(type || "").toLowerCase();
    if (explicit === DB_TYPE.LIBRARY || explicit === DB_TYPE.BOOK || explicit === DB_TYPE.FLASHCARD || explicit === DB_TYPE.QUESTION_BANK) return explicit;
    const v = String(name || "").toLowerCase();
    if (v.includes("flashcard") || v.includes("deck") || v.includes("anki")) return DB_TYPE.FLASHCARD;
    if (v.includes("library") || v.includes("lexi") || v.includes("drug-reference") || v.includes("drugreference") || v.includes("visualdx") || v.includes("clinical-workflow") || v.includes("clinicalworkflow") || v.includes("uptodate") || v.includes("article-parts") || v.includes("articleparts") || v.includes("radref") || v.includes("textbook")) return DB_TYPE.LIBRARY;
    return DB_TYPE.QUESTION_BANK;
}

/**
 * @deprecated Legacy alias — the pre-manifest fallback only.
 */
export const dbTypeFromName = legacyDbTypeFromName;

/**
 * Resolve the quiz UI skin for a content platform.
 *
 * Platform no longer hardcodes a skin: the user chooses a default per bank
 * identity in Preferences, and unchosen defaults to the MingMing skin. So this
 * is the baseline default — MingMing for everyone. `appearanceForBank` in
 * qbank.js applies the preference (and a manifest-declared `appearance`, when a
 * resource ships one) on top of this.
 */
export function appearanceForPlatform(_platform) {
    return APPEARANCE.MINGMING;
}

/** All appearance values, for validating user-supplied overrides. Legacy values are accepted via normalisation. */
export function isAppearance(value) {
    return typeof value === "string" && APPEARANCE_VALUES.has(normalizeAppearance(value));
}

/**
 * @deprecated Publisher no longer hardcodes a skin. The user chooses a default
 * per publisher in Preferences; unchosen defaults to MingMing. Kept so callers
 * that still import it get the mingming default instead of a stale mapping.
 */
export function appearanceForPublisher(_publisher, _fallbackPlatform) {
    return APPEARANCE.MINGMING;
}

/**
 * The manifest-declared skin for a config, or null when the resource declares
 * none. A resource that ships `manifest.appearance` names its own skin — that is
 * authoritative. Publisher-based inference is gone (the user picks per publisher,
 * default MingMing), so a config with only a publisher returns null and the
 * caller applies the preference/default.
 */
export function appearanceForManifest(config) {
    const m = config && config.manifest;
    if (m && isAppearance(m.appearance)) return normalizeAppearance(m.appearance);
    return null;
}
/**
 * Adapter families. The registry dispatches against two disjoint contracts, so
 * a missing method can be reported precisely ("this is a question-bank adapter,
 * you asked for a library capability") instead of the old generic
 * "Adapter does not support X".
 */
export const ADAPTER_FAMILY = {
    LIBRARY: "library",
    QUESTION_BANK: "question-bank",
    CCS: "ccs",
};

/** Which contract a registry key belongs to. Drug-reference content is library content. */
const FAMILY_BY_KEY = {
    [ADAPTER_KEY.ARTICLE]: ADAPTER_FAMILY.LIBRARY,
    [ADAPTER_KEY.TEXTBOOK]: ADAPTER_FAMILY.LIBRARY,
    [ADAPTER_KEY.DRUG_REFERENCE]: ADAPTER_FAMILY.LIBRARY,
    [ADAPTER_KEY.STUDY_QBANK]: ADAPTER_FAMILY.QUESTION_BANK,
    [ADAPTER_KEY.EXAM_QBANK]: ADAPTER_FAMILY.QUESTION_BANK,
    /** Manifest vocabulary keys. article-parts/drug-reference/clinical-workflow are library content. */
    [ADAPTER_KEY.QBANK]: ADAPTER_FAMILY.QUESTION_BANK,
    [ADAPTER_KEY.ARTICLE_PARTS]: ADAPTER_FAMILY.LIBRARY,
    [ADAPTER_KEY.CLINICAL_WORKFLOW]: ADAPTER_FAMILY.LIBRARY,
    [ADAPTER_KEY.FLASHCARD]: ADAPTER_FAMILY.QUESTION_BANK,
    [ADAPTER_KEY.CCS]: ADAPTER_FAMILY.CCS,
};

/** Manifest `type` vocabulary (Rust `MANIFEST_TYPES` mirrors this). */
export const MANIFEST_TYPES = [
    "qbank",
    "library",
    "flashcard",
    "ccs",
];

/** vocabularies the manifest `adapter` / `type` fields may use (Rust mirrors this; legacy aliases are normalised on read). */
export const MANIFEST_ADAPTER_KEYS = [
    ADAPTER_KEY.QBANK,
    ADAPTER_KEY.STUDY_QBANK,
    ADAPTER_KEY.EXAM_QBANK,
    ADAPTER_KEY.ARTICLE,
    ADAPTER_KEY.ARTICLE_PARTS,
    ADAPTER_KEY.DRUG_REFERENCE,
    ADAPTER_KEY.CLINICAL_WORKFLOW,
    ADAPTER_KEY.FLASHCARD,
    ADAPTER_KEY.TEXTBOOK,
    ADAPTER_KEY.CCS,
];

export function familyForAdapterKey(key) {
    return FAMILY_BY_KEY[key] || null;
}

/**
 * Which families may implement a given adapter method. Used by the registry to
 * fail fast with an accurate message; `null` means the adapter decides.
 */
const FAMILY_BY_METHOD = {
    getMetadata: [ADAPTER_FAMILY.LIBRARY, ADAPTER_FAMILY.QUESTION_BANK, ADAPTER_FAMILY.CCS],
    // library-only
    getDocument: [ADAPTER_FAMILY.LIBRARY],
    getTOC: [ADAPTER_FAMILY.LIBRARY],
    getTOCPage: [ADAPTER_FAMILY.LIBRARY],
    getTOCChildren: [ADAPTER_FAMILY.LIBRARY],
    searchTOC: [ADAPTER_FAMILY.LIBRARY],
    // Both families can search themselves. A library searches its documents
    // (db_search over the shipped Search table); a question bank searches its
    // questions (db_search_questions - one row per question, because a bank
    // stores four Search rows per question).
    search: [ADAPTER_FAMILY.LIBRARY, ADAPTER_FAMILY.QUESTION_BANK, ADAPTER_FAMILY.CCS],
    getExternalGraphic: [ADAPTER_FAMILY.LIBRARY],
    findTocEntryByDocPath: [ADAPTER_FAMILY.LIBRARY],
    // question-bank-only
    getQuestions: [ADAPTER_FAMILY.QUESTION_BANK],
    getQuestionIds: [ADAPTER_FAMILY.QUESTION_BANK],
    getQuestionMeta: [ADAPTER_FAMILY.QUESTION_BANK],
    // The whole-bank linked-set index (parentQId / questionType / item
    // marker). A set is one unit, so this read is deliberately unfiltered.
    getQuestionSets: [ADAPTER_FAMILY.QUESTION_BANK],
    getAnswerChoices: [ADAPTER_FAMILY.QUESTION_BANK],
    getDisciplines: [ADAPTER_FAMILY.QUESTION_BANK],
    getSystems: [ADAPTER_FAMILY.QUESTION_BANK],
    getTopics: [ADAPTER_FAMILY.QUESTION_BANK],
    getReferences: [ADAPTER_FAMILY.QUESTION_BANK],
    getQuestionCountsByCategory: [ADAPTER_FAMILY.QUESTION_BANK],
    getQuestionCategoryMap: [ADAPTER_FAMILY.QUESTION_BANK],
    // Batched form of getAnswerChoices (optional on the adapter; the registry
    // falls back to the per-question read when it is missing).
    getAnswerChoicesBatch: [ADAPTER_FAMILY.QUESTION_BANK],
    // ccs-only
    getCCSCases: [ADAPTER_FAMILY.CCS],
    getCCSCase: [ADAPTER_FAMILY.CCS],
    getCCSOrders: [ADAPTER_FAMILY.CCS],
    getCCSSystems: [ADAPTER_FAMILY.CCS],
    searchCCS: [ADAPTER_FAMILY.CCS],
};

export function familiesForMethod(method) {
    return FAMILY_BY_METHOD[method] || null;
}
