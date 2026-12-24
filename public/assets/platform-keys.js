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
// `if (platform === "amboss") return "mingming"` branch. One function now.
//
// Naming rules (please read before renaming anything):
//
//  * PLATFORM  = the content vendor / data source. This is a DATA-layer concept
//                and appears in database file names and resource ids, so these
//                strings are load-bearing on disk — do not "tidy" them.
//  * APPEARANCE = the quiz UI skin shown to the user. This is a PRESENTATION
//                concept and is named after what the UI looks like, not which
//                bank supplies the questions. UWorld and NBME banks both render
//                with the NBME-style UI (that is the whole point: the skin is
//                modelled on NBME exams), so APPEARANCE has "nbme" and NOT
//                "uworld". That is deliberate, not an inconsistency.
//  * ADAPTER_KEY = the session-services adapter registry key. Distinct from both
//                PLATFORM and APPEARANCE; it is a code-level lookup.
//  * DB_TYPE = what kind of content the config describes; drives adapter
//                selection ahead of platform (libraries always use the article
//                adapter so they get getTOC).
//
// Imports nothing on purpose: every consumer (qbank.js, settings-config.js, …)
// can import this without creating a cycle.
// ----------------------------------------------------------------

/** Content vendor / data source. Appears in DB paths + resource ids. */
export const PLATFORM = {
    AMBOSS: "amboss",
    NBME: "nbme",
    UWORLD: "uworld",
    ACCESS_MEDICINE: "access-medicine",
    LEXI_DRUGS: "lexi-drugs",
    UPTODATE: "uptodate",
    VISUALDX: "visualdx",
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
    ACCESS_MEDICINE: "access-medicine",
    UWORLD: "uworld",
    AMBOSS: "amboss",
    NBME: "nbme",
    LEXI_DRUGS: "lexi-drugs",
    /** v0.15 manifest vocabulary: QBANK serves every vendor via the manifest. */
    QBANK: "qbank",
    /** Article-family reader with the UpToDate UI mode (parts, audience, Graphics db). */
    UPTODATE: "uptodate",
    /** Flashcards: FlashcardDatabaseAdapter, registry key added for manifest routing. */
    FLASHCARD: "flashcard",
    /** CCS clinical case simulations: CCSAdapter, manifest type/adapter "ccs". */
    CCS: "ccs",
};

/**
 * Quiz UI skins. Named for what the UI resembles, not for the bank platform.
 * There is deliberately no UWorld skin — UWorld banks reuse the NBME skin.
 */
export const APPEARANCE = {
    AMBOSS: "amboss",
    NBME: "nbme",
    MINGMING: "mingming",
};

/** True when the type means "reference content" (article adapter handles it). */
export function isLibraryType(type) {
    return type === DB_TYPE.LIBRARY || type === DB_TYPE.BOOK;
}

/**
 * The canonical resolver: what platform is this resource, and what kind of
 * content is it?
 *
 * Five modules used to answer these questions with their own substring
 * matchers, and they had drifted:
 *
 *   | name contains   | registerLocalDatabase | platformFromId | vite.config |
 *   |-----------------|-----------------------|---------------|-------------|
 *   | uptodate        | uptodate              | other         | other       |
 *   | usmlerx         | uworld                | usmlerx       | usmlerx     |
 *   | unrecognised    | uworld                | other         | other       |
 *
 * An imported UpToDate folder was therefore recorded as platform "other" by
 * the resource manager while the registry called it "uptodate" - two
 * components disagreeing about the same folder, which is the same
 * metadata/selection mismatch shape that caused the 0.13.1 regressions.
 *
 * The default depends on the TYPE, and that is the whole point:
 *
 *   - a LIBRARY we do not recognise stays "other" - there is no default
 *     library reader, and the "uworld" default is not valid for libraries
 *     (that is what mis-routed Lexi);
 *   - a QUESTION BANK we do not recognise is "uworld" - UWorld's question
 *     schema is the de-facto standard for the banks we ship (PassMedicine,
 *     BoardVitals, USMLE-Rx, ...).
 *
 * `type` is the DB_TYPE of the resource. Pass the best known type; the
 * resolver falls back to the name when it is not given.
 */
export function legacyPlatformFromName(name, type) {
    const v = String(name || "").toLowerCase();
    if (v.includes("uptodate")) return PLATFORM.UPTODATE;
    if (v.includes("lexi")) return PLATFORM.LEXI_DRUGS;
    if (v.includes("visualdx")) return PLATFORM.VISUALDX;
    if (v.includes("amboss")) return PLATFORM.AMBOSS;
    if (v.includes("nbme")) return PLATFORM.NBME;
    // USMLE-Rx and the other generic banks ship a UWorld-schema question
    // set, so they read through the UWorld adapter. The old "usmlerx"
    // platform string was not a PLATFORM value and had no adapter row.
    if (v.includes("uworld") || v.includes("usmlerx") || v.includes("passmedicine") || v.includes("boardvitals")) return PLATFORM.UWORLD;
    return isLibraryType(type) ? PLATFORM.OTHER : PLATFORM.UWORLD;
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
    if (v.includes("library") || v.includes("lexi") || v.includes("visualdx") || v.includes("uptodate") || v.includes("radref") || v.includes("textbook")) return DB_TYPE.LIBRARY;
    return DB_TYPE.QUESTION_BANK;
}

/**
 * @deprecated Legacy alias — the pre-manifest fallback only.
 */
export const dbTypeFromName = legacyDbTypeFromName;

/**
 * Resolve the quiz UI skin for a content platform.
 *
 * Publisher/platform no longer hardcode a skin: the user chooses a default per
 * publisher in Preferences, and unchosen defaults to the MingMing skin. So this
 * is the baseline default — MingMing for everyone. `appearanceForBank` in
 * qbank.js applies the preference (and a manifest-declared `appearance`, when a
 * resource ships one) on top of this.
 */
export function appearanceForPlatform(_platform) {
    return APPEARANCE.MINGMING;
}

/** All appearance values, for validating user-supplied overrides. */
export function isAppearance(value) {
    return value === APPEARANCE.AMBOSS || value === APPEARANCE.NBME || value === APPEARANCE.MINGMING;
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
    if (m && isAppearance(m.appearance)) return m.appearance;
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

/** Which contract a registry key belongs to. Lexi-Drugs is library content. */
const FAMILY_BY_KEY = {
    [ADAPTER_KEY.ARTICLE]: ADAPTER_FAMILY.LIBRARY,
    [ADAPTER_KEY.ACCESS_MEDICINE]: ADAPTER_FAMILY.LIBRARY,
    [ADAPTER_KEY.LEXI_DRUGS]: ADAPTER_FAMILY.LIBRARY,
    [ADAPTER_KEY.UWORLD]: ADAPTER_FAMILY.QUESTION_BANK,
    [ADAPTER_KEY.AMBOSS]: ADAPTER_FAMILY.QUESTION_BANK,
    [ADAPTER_KEY.NBME]: ADAPTER_FAMILY.QUESTION_BANK,
    /** v0.15 manifest keys. uptodate/lexi/visualdx are library content. */
    [ADAPTER_KEY.QBANK]: ADAPTER_FAMILY.QUESTION_BANK,
    [ADAPTER_KEY.UPTODATE]: ADAPTER_FAMILY.LIBRARY,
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

/** vocabularies the manifest `adapter` / `type` fields may use (Rust mirrors this). */
export const MANIFEST_ADAPTER_KEYS = [
    ADAPTER_KEY.QBANK,
    ADAPTER_KEY.ARTICLE,
    ADAPTER_KEY.UPTODATE,
    ADAPTER_KEY.LEXI_DRUGS,
    "visualdx",
    ADAPTER_KEY.FLASHCARD,
    ADAPTER_KEY.ACCESS_MEDICINE,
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
