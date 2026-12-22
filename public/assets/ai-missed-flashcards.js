// ai-missed-flashcards.js - pure logic for flashcards made from missed questions.
//
// No React, no storage, no network. The caller supplies already-answered
// question rows and the model response; this module decides which questions
// are eligible, what may be sent, how the card HTML is cleaned, and how the
// parsed card is capped. Every entry point is defensive: malformed input is
// skipped or yields an empty/error result, never an exception.

export const MISSED_CARD_LIMITS = Object.freeze({
    maxCards: 20,
    frontMax: 400,
    backMax: 800,
});

const CONTEXT_MAX_CHARS = 12000;
const EXPLANATION_MAX_CHARS = 4000;
const LABEL_MAX_CHARS = 500;
const SYSTEM_MAX_CHARS = 500;
const QUESTION_ID_MAX_CHARS = 200;
const TRUNCATION_MARKER = "\u2026";
const ALLOWED_CARD_TAGS = new Set(["b", "i", "br", "ul", "li"]);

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

// Cut to at most `max` characters, the ellipsis included.
function truncateText(value, max) {
    const text = textOf(value);
    if (max <= 0) return "";
    if (text.length <= max) return text;
    if (max <= TRUNCATION_MARKER.length) return text.slice(0, max);
    return `${text.slice(0, max - TRUNCATION_MARKER.length).trimEnd()}${TRUNCATION_MARKER}`;
}

function limitOf(value, fallback) {
    const number = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(number) || number < 0) return fallback;
    return Math.floor(number);
}

function savedKeySet(value) {
    if (value instanceof Set) return value;
    if (Array.isArray(value)) return new Set(value.map((entry) => textOf(entry)).filter(Boolean));
    return new Set();
}

// savedKeys normally holds question ids. A caller that works across banks may
// store the "<bank>::<id>" dedupe key instead, so both forms match.
function hasSavedKey(saved, questionId) {
    if (saved.has(questionId)) return true;
    for (const entry of saved) {
        if (textOf(entry).endsWith(`::${questionId}`)) return true;
    }
    return false;
}

// ---------------------------------------------------------------------------
// Question identity
// ---------------------------------------------------------------------------

// Stable identity for one question inside one bank. Empty when either part is
// missing, so a malformed row can never collide with a real card.
export function dedupeKey(bankKey, questionId) {
    const bank = textOf(bankKey);
    const question = textOf(questionId);
    if (!bank || !question) return "";
    return `${bank}::${question}`;
}

// ---------------------------------------------------------------------------
// Selection
// ---------------------------------------------------------------------------

// rows: [{ questionId, isCorrect, omitted }]. Only a wrong, answered, not
// omitted question is eligible. Rows are deduped by question id, saved cards
// are skipped, and the result is capped at maxCards.
// Returns { selected, skippedAlreadySaved, skippedOmitted, capped, total }:
// selected holds the original row objects in input order, total counts the
// unique missed questions seen (saved ones included), capped says the cap cut
// the list.
export function selectMissedQuestions(rows, savedKeys = new Set(), limits = {}) {
    const list = Array.isArray(rows) ? rows : [];
    const saved = savedKeySet(savedKeys);
    const maxCards = limitOf(isPlainObject(limits) ? limits.maxCards : undefined, MISSED_CARD_LIMITS.maxCards);

    const selected = [];
    const seenMissed = new Set();
    const seenOmitted = new Set();
    let skippedAlreadySaved = 0;
    let skippedOmitted = 0;
    let total = 0;

    for (const row of list) {
        if (!isPlainObject(row)) continue;
        const questionId = textOf(row.questionId);
        if (!questionId) continue;

        if (row.omitted) {
            if (!seenOmitted.has(questionId)) {
                seenOmitted.add(questionId);
                skippedOmitted += 1;
            }
            continue;
        }
        if (row.isCorrect !== false) continue;
        if (seenMissed.has(questionId)) continue;

        seenMissed.add(questionId);
        total += 1;
        if (hasSavedKey(saved, questionId)) {
            skippedAlreadySaved += 1;
            continue;
        }
        selected.push(row);
    }

    return {
        selected: selected.slice(0, maxCards),
        skippedAlreadySaved,
        skippedOmitted,
        capped: selected.length > maxCards,
        total,
    };
}

// ---------------------------------------------------------------------------
// Prompt input
// ---------------------------------------------------------------------------

// Bounded prompt material for ONE question. Only the supplied id appears as an
// id; context and explanation are cut, never allowed to grow without limit.
export function buildMissedCardInput(input = {}) {
    const source = isPlainObject(input) ? input : {};
    const questionId = truncateText(source.questionId, QUESTION_ID_MAX_CHARS);
    const system = truncateText(source.system, SYSTEM_MAX_CHARS);
    const context = truncateText(source.contextText, CONTEXT_MAX_CHARS);
    const correct = truncateText(source.correctLabel, LABEL_MAX_CHARS);
    const chosen = truncateText(source.chosenLabel, LABEL_MAX_CHARS);
    const explanation = truncateText(source.explanation, EXPLANATION_MAX_CHARS);

    const lines = [];
    if (questionId) lines.push(`Question ID: ${questionId}`);
    if (system) lines.push(`System: ${system}`);
    if (context) {
        lines.push("", "Question context:", context);
    }
    if (correct) lines.push("", `Correct answer: ${correct}`);
    if (chosen) lines.push(`Learner chose: ${chosen}`);
    if (explanation) {
        lines.push("", "Provided explanation:", explanation);
    }
    return lines.join("\n").trim();
}

// ---------------------------------------------------------------------------
// HTML safety
// ---------------------------------------------------------------------------

function escapeAngleBrackets(text) {
    return text.replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Keep only b, i, br, ul, li. Every attribute is dropped (tags are rebuilt from
// their name), a disallowed tag disappears while its text stays, and a stray
// "<" or ">" in the text is escaped.
export function sanitizeCardHtml(html) {
    const text = html == null ? "" : String(html);
    const tagPattern = /<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g;
    let output = "";
    let lastIndex = 0;
    let match;

    while ((match = tagPattern.exec(text)) !== null) {
        output += escapeAngleBrackets(text.slice(lastIndex, match.index));
        const name = match[1].toLowerCase();
        if (ALLOWED_CARD_TAGS.has(name)) {
            const closing = match[0].startsWith("</");
            if (name === "br") {
                if (!closing) output += "<br>";
            } else {
                output += closing ? `</${name}>` : `<${name}>`;
            }
        }
        lastIndex = tagPattern.lastIndex;
    }
    output += escapeAngleBrackets(text.slice(lastIndex));
    return output;
}

// ---------------------------------------------------------------------------
// Response parsing
// ---------------------------------------------------------------------------

function failedCard(error) {
    return { ok: false, front: "", back: "", error };
}

function stripCodeFences(text) {
    let value = textOf(text);
    value = value.replace(/^```[a-zA-Z0-9_-]*\s*\n?/, "");
    value = value.replace(/\n?\s*```\s*$/, "");
    return value.trim();
}

// Never throws. Takes the first "{" to the last "}", validates both sides,
// sanitizes the HTML and caps each side with a trailing ellipsis when cut.
export function parseMissedCardResponse(raw) {
    try {
        const text = raw == null ? "" : String(raw);
        if (!text.trim()) return failedCard("Empty response");

        const unfenced = stripCodeFences(text);
        const start = unfenced.indexOf("{");
        const end = unfenced.lastIndexOf("}");
        if (start === -1 || end === -1 || end <= start) return failedCard("No JSON object found");

        let parsed;
        try {
            parsed = JSON.parse(unfenced.slice(start, end + 1));
        } catch {
            return failedCard("Invalid JSON");
        }
        if (!isPlainObject(parsed)) return failedCard("Response is not a JSON object");

        const rawFront = typeof parsed.front === "string" ? parsed.front : "";
        const rawBack = typeof parsed.back === "string" ? parsed.back : "";
        if (!rawFront.trim()) return failedCard("Missing front");
        if (!rawBack.trim()) return failedCard("Missing back");

        const front = truncateText(sanitizeCardHtml(rawFront), MISSED_CARD_LIMITS.frontMax);
        const back = truncateText(sanitizeCardHtml(rawBack), MISSED_CARD_LIMITS.backMax);
        if (!front) return failedCard("Front is empty after cleaning");
        if (!back) return failedCard("Back is empty after cleaning");

        return { ok: true, front, back, error: "" };
    } catch {
        return failedCard("Could not parse response");
    }
}

// ---------------------------------------------------------------------------
// Card metadata
// ---------------------------------------------------------------------------

function questionIdOf(question) {
    if (isPlainObject(question)) {
        return textOf(question.questionId ?? question.id ?? question.qid);
    }
    return textOf(question);
}

function uniqueTags(values) {
    const tags = [];
    const seen = new Set();
    for (const value of values) {
        const tag = textOf(value);
        if (!tag) continue;
        const key = tag.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        tags.push(tag);
        if (tags.length >= 4) break;
    }
    return tags;
}

// Descriptor for a card created from a missed question-bank question. The id is
// base36 time plus random, so it never contains an underscore (the progress
// storage layout uses "_" and "__" as separators).
export function cardMetadata(input = {}) {
    const source = isPlainObject(input) ? input : {};
    const createdAt = Date.now();
    const questionId = questionIdOf(source.question);
    const system = textOf(source.system);
    const topic = textOf(source.topic);
    const discipline = textOf(source.discipline);
    const bankKey = textOf(source.bankKey);
    const sessionId = textOf(source.sessionId);
    const deckId = textOf(source.deckId);
    const promptHash = textOf(source.promptHash);

    const random = Math.random().toString(36).slice(2, 8).padEnd(6, "0");
    const id = `mm${createdAt.toString(36)}${random}`.replace(/_/g, "");
    const sessionDate = new Date(createdAt).toISOString().slice(0, 10);

    return {
        id,
        tags: uniqueTags(["AI", "Missed", system || topic, `Session ${sessionDate}`]),
        deckId,
        questionId,
        bankKey,
        sessionId,
        system,
        topic,
        discipline,
        sourceType: "qbank",
        aiGenerated: true,
        aiPromptHash: promptHash,
        createdAt,
    };
}
