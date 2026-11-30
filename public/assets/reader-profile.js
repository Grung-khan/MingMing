// reader-profile.js — publisher-agnostic reader capability resolver.
//
// A library declares its own markup capabilities in manifest.reader.markup.
// This module resolves that declaration into a safe, runtime-usable profile:
// selectors are compiled once (querySelector in try/catch) and a bad selector
// disables that profile with a debug log — never throws into the reader.
//
// Resolution tiers for capabilities: manifest → schema/content probe → absent.
// No publisher names enter this module; the manifest is data supplied by the
// library author.
//
// Roles map to neutral classes applied only while a mode is active:
//   emphasis -> mm-mark-emphasis
//   suppress -> mm-mark-suppress
// Removing the class restores natural display.

import { logger as Xe } from "./logger.js";

const LOG = "reader-profile";
const ROLE_CLASS = { emphasis: "mm-mark-emphasis", suppress: "mm-mark-suppress" };

function asArray(v) { return Array.isArray(v) ? v : []; }

function compileSelector(selector) {
    if (typeof selector !== "string" || selector.length === 0 || selector.length > 120) return null;
    try {
        // Compile check in a detached context; result unused.
        if (typeof document !== "undefined" && document.createElement) {
            document.createElement("div").querySelector(selector);
        }
        return selector;
    } catch (e) {
        Xe.debug("reader-profile: bad selector disabled", { selector, error: String(e && e.message || e) }, LOG);
        return null;
    }
}

function compileRules(rules) {
    const out = [];
    for (const rule of asArray(rules)) {
        const role = rule && rule.role;
        const cls = ROLE_CLASS[role];
        if (!cls) continue;
        const selectors = asArray(rule.selectors).map(compileSelector).filter(Boolean);
        if (selectors.length === 0) continue;
        out.push({ role, cls, selectors });
    }
    return out;
}

function compileToggle(toggle) {
    if (!toggle || typeof toggle !== "object") return null;
    const id = typeof toggle.id === "string" ? toggle.id : null;
    const label = typeof toggle.label === "string" ? toggle.label : id;
    const type = toggle.type;
    if (!id || !label || (type !== "boolean" && type !== "enum")) return null;

    if (type === "boolean") {
        const on = toggle.on && typeof toggle.on === "object" ? toggle.on : {};
        const rules = compileRules(on.rules);
        return {
            id,
            label,
            type: "boolean",
            default: toggle.default === true,
            on: { label: typeof on.label === "string" ? on.label : label, rules }
        };
    }

    const options = [];
    for (const opt of asArray(toggle.options)) {
        if (!opt || typeof opt !== "object") continue;
        const value = typeof opt.value === "string" ? opt.value : null;
        const olabel = typeof opt.label === "string" ? opt.label : value;
        if (!value || !olabel) continue;
        options.push({ value, label: olabel, rules: compileRules(opt.rules) });
    }
    if (options.length === 0) return null;
    const def = typeof toggle.default === "string" ? toggle.default : options[0].value;
    return { id, label, type: "enum", default: options.some(o => o.value === def) ? def : options[0].value, options };
}

function compileDecoration(dec) {
    if (!dec || typeof dec !== "object") return null;
    const selectors = asArray(dec.selectors).map(compileSelector).filter(Boolean);
    if (selectors.length === 0) return null;
    const out = { selectors };
    if (typeof dec.promoteParent === "string") out.promoteParent = dec.promoteParent;
    if (typeof dec.container === "string") out.container = dec.container;
    return out;
}

function compileDecorations(decorations) {
    if (!decorations || typeof decorations !== "object") return null;
    const out = {};
    if (decorations.callout) {
        const c = compileDecoration(decorations.callout);
        if (c) out.callout = c;
    }
    if (decorations.inlineGroup) {
        const g = compileDecoration(decorations.inlineGroup);
        if (g) out.inlineGroup = g;
    }
    return Object.keys(out).length ? out : null;
}

function normalizeSections(sections) {
    if (!sections || typeof sections !== "object") return { collapsible: "auto" };
    const c = sections.collapsible;
    if (c === true || c === false || c === "auto") return { collapsible: c };
    return { collapsible: "auto" };
}

/**
 * Resolve manifest.reader.markup into a compiled profile, or null when absent.
 * Selector compilation runs once here; a bad selector drops that rule, never throws.
 */
export function resolveReaderProfile(manifest) {
    const reader = manifest && typeof manifest === "object" ? manifest.reader : null;
    const markup = reader && typeof reader === "object" ? reader.markup : null;
    if (!markup || typeof markup !== "object") {
        return { markup: null, toggles: [], decorations: null, sections: { collapsible: "auto" }, hasToggles: false };
    }
    const toggles = asArray(markup.toggles).map(compileToggle).filter(Boolean).filter(t => {
        // Drop toggles that have no usable effect.
        if (t.type === "boolean") return t.on.rules.length > 0;
        return t.options.some(o => o.rules.length > 0);
    });
    const decorations = compileDecorations(markup.decorations);
    const sections = normalizeSections(markup.sections);
    return {
        markup: true,
        toggles,
        decorations,
        sections,
        hasToggles: toggles.length > 0,
    };
}

function activeRulesForToggle(toggle, value) {
    if (!toggle) return [];
    if (toggle.type === "boolean") return value ? toggle.on.rules : [];
    const opt = asArray(toggle.options).find(o => o.value === value);
    return opt ? asArray(opt.rules) : [];
}

/**
 * Remove all role classes previously applied by this profile within root.
 */
export function clearReaderMarkup(root) {
    if (!root || !root.querySelectorAll) return;
    for (const cls of Object.values(ROLE_CLASS)) {
        for (const el of root.querySelectorAll("." + cls)) el.classList.remove(cls);
    }
}

/**
 * Apply markup for the given toggle state: clears previous role classes, then
 * applies classes for every active rule. Emphasis/suppress exist only while
 * active; toggling off restores natural display.
 *
 * state: { [toggleId]: boolean | string }
 */
export function applyReaderMarkup(root, profile, state) {
    if (!root || !root.querySelectorAll) return;
    clearReaderMarkup(root);
    if (!profile || !profile.hasToggles) return;
    const s = state && typeof state === "object" ? state : {};
    for (const toggle of profile.toggles) {
        const value = Object.prototype.hasOwnProperty.call(s, toggle.id) ? s[toggle.id] : toggle.default;
        for (const rule of activeRulesForToggle(toggle, value)) {
            for (const sel of rule.selectors) {
                try {
                    for (const el of root.querySelectorAll(sel)) el.classList.add(rule.cls);
                } catch (_) {
                    // compile-time guard should have caught this; never throw into reader
                }
            }
        }
    }
}

/** Default state object for a profile's toggles. */
export function defaultToggleState(profile) {
    const out = {};
    if (!profile) return out;
    for (const t of asArray(profile.toggles)) out[t.id] = t.default;
    return out;
}

export { ROLE_CLASS };
