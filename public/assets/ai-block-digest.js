// ai-block-digest.js - pure logic for the wrong-answer block digest.
//
// No AI calls, no storage, no DOM. The caller supplies already-answered
// question records and a lookup function; this module decides how they are
// grouped, how much text each group may carry, and how the result is rendered.
//
// Every entry point is defensive: malformed input is skipped or yields an
// empty result, never an exception.

import { stripHtmlForAi } from "./ai-context.js";

export const DIGEST_LIMITS = Object.freeze({
    maxGroups: 8,
    maxQuestionsPerGroup: 6,
    maxGroupChars: 6000,
    maxTotalChars: 24000,
});

const SUMMARY_MAX_CHARS = 12000;
const STEM_MAX_CHARS = 300;
const EXPLANATION_MAX_CHARS = 600;
const ERROR_MAX_CHARS = 200;
const TRUNCATION_MARKER = "...";
const SUMMARY_TRUNCATION_MARKER = "\n\n[truncated]";

const LIMIT_KEYS = ["maxGroups", "maxQuestionsPerGroup", "maxGroupChars", "maxTotalChars"];

// ---------------------------------------------------------------------------
// Value helpers
// ---------------------------------------------------------------------------

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function textOf(value) {
    if (value == null) return "";
    return String(value).trim();
}

// A finite, non-negative, whole limit. Anything else falls back.
function limitOf(value, fallback) {
    const number = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(number) || number < 0) return fallback;
    return Math.floor(number);
}

function normalizeLimits(limits) {
    const source = isPlainObject(limits) ? limits : {};
    const merged = {};
    for (const key of LIMIT_KEYS) {
        merged[key] = limitOf(source[key], DIGEST_LIMITS[key]);
    }
    return merged;
}

function compareLabels(a, b) {
    if (a === b) return 0;
    return a < b ? -1 : 1;
}

// Cut to at most `max` characters, marker included.
function truncateText(text, max, marker = TRUNCATION_MARKER) {
    const value = textOf(text);
    if (max <= 0) return "";
    if (value.length <= max) return value;
    if (max <= marker.length) return value.slice(0, max);
    return `${value.slice(0, max - marker.length).trimEnd()}${marker}`;
}

function shortError(error) {
    const raw = isPlainObject(error) || error instanceof Error
        ? textOf(error.message || error.error || "")
        : textOf(error);
    return truncateText(raw.replace(/\s+/g, " "), ERROR_MAX_CHARS);
}

// ---------------------------------------------------------------------------
// Grouping
// ---------------------------------------------------------------------------

// Decide whether one record is a wrong, answered question worth digesting.
function usableRecord(record) {
    if (!isPlainObject(record)) return null;
    const id = record.questionId;
    if (id == null) return null;
    if (typeof id === "number" && !Number.isFinite(id)) return null;
    if (textOf(id) === "") return null;
    if (!record.answered) return null;
    if (record.isCorrect) return null;
    return {
        id,
        dedupeKey: String(id),
        system: textOf(record.system),
        discipline: textOf(record.discipline),
        topic: textOf(record.topic),
    };
}

export function groupIncorrectAnswers(records, limits) {
    const rows = Array.isArray(records) ? records : [];
    const caps = normalizeLimits(limits);
    const groups = new Map();

    for (const record of rows) {
        const row = usableRecord(record);
        if (!row) continue;

        const key = row.system || row.discipline || "Other";
        let group = groups.get(key);
        if (!group) {
            group = { key, label: key, ids: [], seen: new Set(), topics: new Map() };
            groups.set(key, group);
        }

        if (!group.seen.has(row.dedupeKey)) {
            group.seen.add(row.dedupeKey);
            group.ids.push(row.id);
            // Topic counts describe unique questions, so a repeated row must
            // not inflate them.
            if (row.topic) {
                group.topics.set(row.topic, (group.topics.get(row.topic) || 0) + 1);
            }
        }
    }

    const sorted = [...groups.values()].sort((a, b) => {
        if (b.ids.length !== a.ids.length) return b.ids.length - a.ids.length;
        return compareLabels(a.label, b.label);
    });

    return sorted.slice(0, caps.maxGroups).map((group) => ({
        key: group.key,
        label: group.label,
        questionIds: group.ids.slice(0, caps.maxQuestionsPerGroup),
        topicCounts: [...group.topics.entries()]
            .map(([topic, count]) => ({ topic, count }))
            .sort((a, b) => (b.count - a.count) || compareLabels(a.topic, b.topic)),
    }));
}

// ---------------------------------------------------------------------------
// Per-group context
// ---------------------------------------------------------------------------

function lookupQuestion(questionLookup, questionId) {
    if (typeof questionLookup !== "function") return null;
    try {
        const question = questionLookup(questionId);
        return isPlainObject(question) ? question : null;
    } catch {
        return null;
    }
}

function questionBlock(questionId, question) {
    const stem = truncateText(stripHtmlForAi(question.stem), STEM_MAX_CHARS);
    const correct = truncateText(stripHtmlForAi(question.correctAnswer), STEM_MAX_CHARS);
    const chosen = truncateText(stripHtmlForAi(question.chosenAnswer), STEM_MAX_CHARS);
    const explanation = truncateText(stripHtmlForAi(question.explanation), EXPLANATION_MAX_CHARS);

    const lines = [`Q ${textOf(questionId)}`];
    if (stem) lines.push(`Stem: ${stem}`);
    if (correct) lines.push(`Correct answer: ${correct}`);
    if (chosen) lines.push(`Your answer: ${chosen}`);
    if (explanation) lines.push(`Explanation: ${explanation}`);

    // Nothing to say about this question: do not pad the digest with an id.
    if (lines.length === 1) return "";
    return lines.join("\n");
}

export function buildDigestContext(group, questionLookup, options) {
    const caps = normalizeLimits(options);
    const safeGroup = isPlainObject(group) ? group : {};
    const groupKey = textOf(safeGroup.key);
    const label = textOf(safeGroup.label) || groupKey;
    const ids = (Array.isArray(safeGroup.questionIds) ? safeGroup.questionIds : [])
        .slice(0, caps.maxQuestionsPerGroup);

    const blocks = [];
    const includedQuestionIds = [];
    let charCount = 0;
    let truncated = false;

    for (const id of ids) {
        const question = lookupQuestion(questionLookup, id);
        if (!question) continue;

        const block = questionBlock(id, question);
        if (!block) continue;

        const next = blocks.length === 0 ? block : `${blocks.join("\n\n")}\n\n${block}`;
        if (next.length > caps.maxGroupChars) {
            truncated = true;
            break;
        }

        blocks.push(block);
        includedQuestionIds.push(id);
        charCount = next.length;
    }

    const text = blocks.join("\n\n");
    return {
        groupKey,
        label,
        text,
        charCount: text.length,
        truncated,
        includedQuestionIds,
    };
}

// ---------------------------------------------------------------------------
// Whole payload
// ---------------------------------------------------------------------------

export function buildDigestPayloads(groups, questionLookup, limits) {
    const caps = normalizeLimits(limits);
    const list = Array.isArray(groups) ? groups : [];
    const payloads = [];
    let totalChars = 0;
    let droppedGroups = 0;

    for (const group of list) {
        const remaining = caps.maxTotalChars - totalChars;
        if (remaining <= 0) {
            droppedGroups += 1;
            continue;
        }

        const context = buildDigestContext(group, questionLookup, {
            ...caps,
            maxGroupChars: Math.min(caps.maxGroupChars, remaining),
        });

        if (context.charCount <= 0) {
            droppedGroups += 1;
            continue;
        }

        payloads.push(context);
        totalChars += context.charCount;
    }

    return { payloads, totalChars, droppedGroups };
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

export function summarizeDigestResults(results) {
    const list = Array.isArray(results) ? results : [];
    const sections = [];
    const failed = [];

    for (const result of list) {
        if (!isPlainObject(result)) continue;
        const label = textOf(result.label) || textOf(result.groupKey) || "Untitled group";

        if (result.error) {
            const message = shortError(result.error);
            failed.push(message ? `- ${label}: ${message}` : `- ${label}`);
            continue;
        }

        const text = textOf(result.text);
        if (!text) continue;
        sections.push(`### ${label}\n${text}`);
    }

    if (sections.length === 0 && failed.length === 0) return "";

    const parts = ["## Wrong-answer digest", ...sections];
    if (failed.length > 0) {
        parts.push(["### Not generated", ...failed].join("\n"));
    }

    return truncateText(parts.join("\n\n"), SUMMARY_MAX_CHARS, SUMMARY_TRUNCATION_MARKER);
}

// ---------------------------------------------------------------------------
// Cache key
// ---------------------------------------------------------------------------

export function digestCacheKey(parts) {
    if (!isPlainObject(parts)) return "";
    const values = [parts.bankKey, parts.groupKey, parts.promptHash, parts.model].map(textOf);
    if (values.some((value) => value === "")) return "";
    return values.join("::");
}
