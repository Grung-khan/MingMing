// ----------------------------------------------------------------
// qbank-appearance-map.js — default session screen (skin) per qbank identity
// ----------------------------------------------------------------
// A question bank opens in one of three session skins (study, exam, MingMing).
// Which skin a bank should use is a user preference, not hardcoded: banks
// that historically opened in a study or exam skin are not forced into them,
// and a user can point any bank identity at any skin.
//
// The preference is keyed by qbank identity — the manifest `publisher`, or the
// bank name when none is declared — the same identity `qbank-library-map.js`
// uses, so the Preferences rows line up.
//
// Resolution for a bank:
//   1. the resource manifest declares `appearance`  → that skin (authoritative)
//   2. the user chose a skin for this publisher     → that skin
//   3. nothing chosen                               → MingMing (the default)
//
// `manifest.appearance` is a resource-level declaration (library author intent)
// and wins over a publisher-wide preference. The hardcoded publisher→skin map is
// intentionally gone: unchosen means MingMing for everyone.
//
// Imports: constants.js (LS_KEYS), platform-keys.js (APPEARANCE, isAppearance),
//          qbank-library-map.js (identity helpers). All leaf/pure modules.
// ----------------------------------------------------------------

import { LS_KEYS } from "./constants.js";
import { APPEARANCE, isAppearance, normalizeAppearance } from "./platform-keys.js";
import { normalizePublisherName, bankIdentity, listQbankIdentities } from "./qbank-library-map.js";

export { bankIdentity, listQbankIdentities, normalizePublisherName };

const STORAGE_KEY = LS_KEYS.QBANK_APPEARANCE_MAP;

export const DEFAULT_APPEARANCE = APPEARANCE.MINGMING;

export const APPEARANCE_OPTIONS = [
    { value: APPEARANCE.MINGMING, label: "MingMing" },
    { value: APPEARANCE.EXAM, label: "Exam" },
    { value: APPEARANCE.STUDY, label: "Study" },
];

/** Read the stored map. Malformed or foreign data reads as empty, never throws. Stored legacy appearance values migrate to canonical on read. */
export function readAppearanceMap() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
        const out = {};
        for (const [key, entry] of Object.entries(parsed)) {
            if (!entry || typeof entry !== "object") continue;
            const appearance = normalizeAppearance(String(entry.appearance || "").trim().toLowerCase());
            const normalized = normalizePublisherName(key);
            if (!normalized || !isAppearance(appearance)) continue;
            out[normalized] = { publisher: String(entry.publisher || ""), appearance };
        }
        return out;
    } catch (_) {
        return {};
    }
}

/** Persist the map. Returns true when it was written. */
export function writeAppearanceMap(map) {
    try {
        const next = map && typeof map === "object" ? map : {};
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); // failure is reported to the caller
        return true;
    } catch (_) {
        return false; // failure is reported to the caller
    }
}

/** Point one bank identity at a session skin (`label` is the display spelling). Legacy values are stored canonical. */
export function setAppearanceLink(label, appearance) {
    const key = normalizePublisherName(label);
    const value = normalizeAppearance(String(appearance || "").trim().toLowerCase());
    if (!key || !isAppearance(value)) return false;
    const map = readAppearanceMap();
    map[key] = { publisher: String(label || "").trim(), appearance: value };
    return writeAppearanceMap(map);
}

/** Remove one bank identity's explicit choice (it falls back to MingMing). */
export function clearAppearanceLink(label) {
    const key = normalizePublisherName(label);
    if (!key) return false;
    const map = readAppearanceMap();
    if (!(key in map)) return false;
    delete map[key];
    return writeAppearanceMap(map);
}

/** The user-chosen skin for an identity, or null when none is chosen. Legacy stored values resolve canonical. */
export function resolveAppearanceChoice(identity, map) {
    const stored = map && typeof map === "object" ? map : readAppearanceMap();
    const key = normalizePublisherName(identity);
    const entry = key ? stored[key] : null;
    if (entry && isAppearance(entry.appearance)) return normalizeAppearance(entry.appearance);
    return null;
}
