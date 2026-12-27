// ai-context.js - bounded, explicit context for AI calls.
//
// Pure helpers only: no DOM, no network, no storage. The caller assembles the
// input object from the current question; this module decides what may be sent
// and how much of it fits.
//
// The budget is a hard character cap. The stem and the answer choices are
// protected: they are placed first and are only shortened when the cap cannot
// hold them. Every other section is all-or-nothing - a section that does not
// fit is omitted, never cut in half.

export const MAX_CONTEXT_CHARS = 12000;

export const CONTEXT_FIELD_DEFAULTS = Object.freeze({
    stem: true,
    choices: true,
    correctAnswer: true,
    userAnswer: true,
    explanation: true,
    labData: true,
    tables: true,
    images: true,
    attempts: true,
    notes: false,
});

// ---------------------------------------------------------------------------
// HTML -> plain text
// ---------------------------------------------------------------------------

const NAMED_ENTITIES = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
};

const ENTITY_RE = /&#(\d+);|&#x([0-9a-fA-F]+);|&(amp|lt|gt|quot|apos|nbsp);/g;

function decodeEntities(value) {
    return value.replace(ENTITY_RE, (match, decimal, hex, name) => {
        if (name) return NAMED_ENTITIES[name] ?? match;
        const code = decimal ? parseInt(decimal, 10) : parseInt(hex, 16);
        if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return match;
        try {
            return String.fromCodePoint(code);
        } catch {
            return match;
        }
    });
}

// Convert question-bank HTML into compact plain text. Block elements become
// line breaks, table cells keep their column boundary as "|", list items keep
// a bullet, and script/style bodies are removed entirely.
export function stripHtmlForAi(html) {
    if (html == null) return "";
    let text = String(html);

    // Comments and script/style bodies never reach the model.
    text = text.replace(/<!--[\s\S]*?-->/g, " ");
    text = text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");

    // Tables: a closing cell is a column boundary, a row is a new line.
    text = text.replace(/<\/(td|th)\s*>/gi, " | ");
    text = text.replace(/<tr\b[^>]*>/gi, "\n");
    text = text.replace(/<\/(tr|thead|tbody|tfoot)\s*>/gi, "\n");
    text = text.replace(/<\/?(table|caption)\b[^>]*>/gi, "\n");

    // Headings are block breaks.
    text = text.replace(/<\/?h[1-6]\b[^>]*>/gi, "\n");

    // Lists keep one bullet per item.
    text = text.replace(/<li\b[^>]*>/gi, "\n- ");
    text = text.replace(/<\/li\s*>/gi, "\n");
    text = text.replace(/<\/?(ul|ol|dl)\b[^>]*>/gi, "\n");

    // Explicit and structural line breaks.
    text = text.replace(/<br\s*\/?>/gi, "\n");
    text = text.replace(/<hr\b[^>]*>/gi, "\n");
    text = text.replace(/<\/?(p|div|section|article|blockquote|pre|figure|figcaption|header|footer|main|aside|nav)\b[^>]*>/gi, "\n");

    // Anything left that is really a tag. A leading letter or slash is
    // required so a plain comparison such as "pH < 7.4" survives.
    text = text.replace(/<[!?][^>]*>/g, "");
    text = text.replace(/<\/?[a-zA-Z][^>]*>/g, "");

    text = decodeEntities(text);

    // Collapse runs of whitespace, trim each line, drop blank lines.
    const lines = [];
    for (const raw of text.replace(/\r\n?/g, "\n").split("\n")) {
        let line = raw.replace(/[\t\f\v\u00a0 ]+/g, " ").trim();
        // A row ends with a dangling "|" from the last cell.
        line = line.replace(/^(\s*\|\s*)+/, "").replace(/(\s*\|\s*)+$/, "");
        if (line) lines.push(line);
    }
    return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Small value helpers
// ---------------------------------------------------------------------------

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function firstDefined(...values) {
    for (const value of values) {
        if (value !== undefined && value !== null && value !== "") return value;
    }
    return undefined;
}

// Render a possibly-nested value as readable text. Objects are serialized
// rather than guessed at, so no field is invented.
function textOf(value) {
    if (value == null) return "";
    if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join("\n");
    if (isPlainObject(value)) {
        try {
            return JSON.stringify(value);
        } catch {
            return "";
        }
    }
    return String(value);
}

// One line, for labels and metadata values.
function inlineText(value) {
    return textOf(value).replace(/\s+/g, " ").trim();
}

// A label/title pair collapses to "LABEL. title" without repeating text.
function labelWithText(labelValue, textValue) {
    const label = inlineText(labelValue);
    const text = inlineText(textValue);
    if (label && text) {
        if (label === text || label.includes(text)) return label;
        // A one-letter label ("A") is a prefix of many words; only trust the
        // prefix test for a real label such as "B.".
        if (label.length > 1 && text.startsWith(label)) return text;
        const clean = label.replace(/[.:;,\s]+$/, "");
        return `${clean}. ${text}`;
    }
    return label || text;
}

function answerText(value) {
    if (value == null) return "";
    if (Array.isArray(value)) return value.map(answerText).filter(Boolean).join(", ");
    if (isPlainObject(value)) {
        const direct = labelWithText(
            firstDefined(value.label, value.letter, value.choice, value.key),
            firstDefined(value.text, value.answerText, value.title),
        );
        if (direct) return direct;
        return inlineText(firstDefined(value.answer, value.value, value.selected));
    }
    return inlineText(value);
}

// ---------------------------------------------------------------------------
// Attempt history
// ---------------------------------------------------------------------------

const TIME_MS_FIELDS = ["timeSpentMs", "timeMs", "durationMs", "elapsedMs", "responseTimeMs", "timeTakenMs"];
const TIME_SECOND_FIELDS = ["seconds", "timeSeconds", "elapsedSeconds", "timeSpentSeconds"];
const TIME_PLAIN_FIELDS = ["timeSpent", "time", "duration", "elapsed"];

function formatSeconds(value) {
    const total = Math.max(0, Math.round(value));
    if (total < 60) return `${total}s`;
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    const parts = [];
    if (hours) parts.push(`${hours}h`);
    if (minutes) parts.push(`${minutes}m`);
    if (seconds || parts.length === 0) parts.push(`${seconds}s`);
    return parts.join(" ");
}

function durationText(value, unit) {
    if (value == null || value === "") return "";
    if (typeof value === "string") return value.trim();
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount <= 0) return "";
    let seconds;
    if (unit === "ms") seconds = amount / 1000;
    else if (unit === "s") seconds = amount;
    // Unknown unit: a bare 200 is 200 seconds, a bare 200000 is milliseconds.
    else seconds = amount >= 1000 ? amount / 1000 : amount;
    return formatSeconds(seconds);
}

function attemptDuration(preferred, fallback) {
    for (const owner of [preferred, fallback]) {
        if (!isPlainObject(owner)) continue;
        for (const key of TIME_MS_FIELDS) {
            if (owner[key] != null && owner[key] !== "") return durationText(owner[key], "ms");
        }
        for (const key of TIME_SECOND_FIELDS) {
            if (owner[key] != null && owner[key] !== "") return durationText(owner[key], "s");
        }
        for (const key of TIME_PLAIN_FIELDS) {
            if (owner[key] != null && owner[key] !== "") return durationText(owner[key]);
        }
    }
    return "";
}

function attemptHint(preferred, fallback) {
    for (const owner of [preferred, fallback]) {
        if (!isPlainObject(owner)) continue;
        if (owner.hintUsed || owner.usedHint || owner.hint) return true;
    }
    return false;
}

// Short, non-question text: count, last choice, elapsed time, hint use.
// Returns "" when the record holds nothing useful.
export function summarizeAttemptHistory(record) {
    if (record == null) return "";
    if (typeof record === "number") {
        return record > 0 ? `Attempts: ${record}.` : "";
    }
    if (!Array.isArray(record) && !isPlainObject(record)) return "";

    let source = isPlainObject(record) ? record : {};
    let list = Array.isArray(record) ? record : null;
    let last = null;

    if (list) {
        if (list.length === 0) return "";
        last = list[list.length - 1];
    } else {
        const nested = firstDefined(source.attempts, source.history);
        if (Array.isArray(nested)) {
            list = nested;
            if (list.length === 0) return "";
            last = list[list.length - 1];
        } else if (isPlainObject(nested)) {
            last = nested;
        }
    }

    const lastObject = isPlainObject(last) ? last : null;

    const countValue = list
        ? list.length
        : firstDefined(source.attempts, source.count, source.total, source.numAttempts, source.attemptCount);
    const countNumber = Number(countValue);
    const count = Number.isFinite(countNumber) && countNumber > 0 ? countNumber : null;

    const answerOwner = lastObject ?? source;
    const lastAnswerRaw = firstDefined(
        answerOwner.label,
        answerOwner.answer,
        answerOwner.choice,
        answerOwner.userAnswer,
        answerOwner.selectedAnswer,
        answerOwner.selected,
        answerOwner.lastAnswer,
        answerOwner.lastChoice,
        answerOwner.lastSelected,
        last,
    );
    const lastAnswer = answerText(lastAnswerRaw);

    let correct = firstDefined(source.isCorrect, source.correct, source.lastCorrect);
    if (correct === undefined && lastObject) correct = firstDefined(lastObject.isCorrect, lastObject.correct);

    let suffix = "";
    if (correct === true) suffix = " (correct)";
    else if (correct === false) suffix = " (wrong)";

    const duration = attemptDuration(lastObject, source);
    const hint = attemptHint(lastObject, source);

    const parts = [];
    if (count) parts.push(`Attempts: ${count}`);
    if (lastAnswer) parts.push(`last answer: ${lastAnswer}${suffix}`);
    if (duration) parts.push(`time: ${duration}`);
    if (hint) parts.push("hint used");
    return parts.length ? `${parts.join("; ")}.` : "";
}

// ---------------------------------------------------------------------------
// Context assembly
// ---------------------------------------------------------------------------

const SECTION_LABELS = {
    metadata: "Question metadata",
    stem: "Question stem",
    choices: "Answer choices",
    correctAnswer: "Correct answer",
    userAnswer: "Your answer",
    labData: "Laboratory data",
    tables: "Table summary",
    explanation: "Provided explanation",
    attempts: "Attempt history",
    notes: "Notes",
};

// Final reading order.
const SECTION_ORDER = [
    "metadata",
    "stem",
    "choices",
    "correctAnswer",
    "userAnswer",
    "labData",
    "tables",
    "explanation",
    "attempts",
    "notes",
];

// Budget priority after the protected pair. Metadata has no toggle of its own.
const SECTION_PRIORITY = [
    "stem",
    "choices",
    "correctAnswer",
    "userAnswer",
    "explanation",
    "labData",
    "tables",
    "metadata",
    "attempts",
    "notes",
];

const PROTECTED_SECTIONS = ["stem", "choices"];

function metadataBody(input) {
    const lines = [];
    const topic = inlineText(input.topic);
    const system = inlineText(input.system);
    const discipline = inlineText(input.discipline);
    if (topic) lines.push(`Topic: ${topic}`);
    if (system) lines.push(`System: ${system}`);
    if (discipline) lines.push(`Discipline: ${discipline}`);
    return lines.join("\n");
}

function choicesBody(input, markCorrectChoice) {
    if (!Array.isArray(input.choices)) return "";
    const lines = [];
    for (const choice of input.choices) {
        if (!choice) continue;
        const label = inlineText(firstDefined(choice.label, choice.letter));
        const text = stripHtmlForAi(textOf(firstDefined(choice.text, choice.title)));
        let line = "";
        if (label && text) line = `${label}. ${text}`;
        else if (label) line = label;
        else if (text) line = text;
        if (!line) continue;
        if (markCorrectChoice && choice.isCorrect === true) line += " (correct)";
        lines.push(line);
    }
    return lines.join("\n");
}

function userAnswerBody(input) {
    const label = answerText(input.userAnswer);
    const selected = stripHtmlForAi(textOf(input.selectedAnswerText));
    const line = labelWithText(label, selected);

    let result = "";
    if (input.isCorrect === true) result = "correct";
    else if (input.isCorrect === false) result = "incorrect";

    if (line && result) return `${line} (${result})`;
    if (line) return line;
    if (result) return `Result: ${result === "correct" ? "Correct" : "Incorrect"}`;
    return "";
}

function sectionBodies(input, markCorrectChoice) {
    return {
        metadata: metadataBody(input),
        stem: stripHtmlForAi(textOf(input.questionText)),
        choices: choicesBody(input, markCorrectChoice),
        correctAnswer: answerText(input.correctAnswer),
        userAnswer: userAnswerBody(input),
        labData: stripHtmlForAi(textOf(input.labData)),
        tables: textOf(input.tableSummary).trim(),
        explanation: stripHtmlForAi(textOf(input.explanation)),
        attempts: summarizeAttemptHistory(input.attemptHistory),
        notes: textOf(input.notes).trim(),
    };
}

function blockFor(key, body) {
    return `## ${SECTION_LABELS[key]}\n${body}`;
}

function minBlockFor(key) {
    // A heading plus one character of body.
    return blockFor(key, "x").length;
}

function truncateBlock(block, room) {
    if (room <= 0) return "";
    if (block.length <= room) return block;
    const ellipsis = "\u2026";
    if (room <= ellipsis.length) return block.slice(0, room);
    const head = block.slice(0, room - ellipsis.length).replace(/\s+$/, "");
    return `${head}${ellipsis}`;
}

// Answer-key-bearing fields a caller may carry. Independent review strips them
// inside the builder so safety does not depend on caller pre-stripping.
const ANSWER_KEY_FIELDS = Object.freeze([
    "correctAnswer",
    "correct_answer",
    "correctChoice",
    "correct_choice",
    "isCorrect",
    "userAnswer",
    "user_answer",
    "selectedAnswerText",
    "selected_answer_text",
    "explanation",
]);

function sanitizeForIndependentReview(input) {
    if (!isPlainObject(input)) return input;
    const out = {};
    for (const [key, value] of Object.entries(input)) {
        if (ANSWER_KEY_FIELDS.includes(key)) continue;
        if (key === "choices" && Array.isArray(value)) {
            out.choices = value.map(choice => {
                if (!isPlainObject(choice)) return choice;
                const c = {};
                for (const [ck, cv] of Object.entries(choice)) {
                    if (ck === "isCorrect" || ck === "is_correct") continue;
                    c[ck] = cv;
                }
                return c;
            });
            continue;
        }
        out[key] = value;
    }
    return out;
}

function planContext(input, options) {
    const settings = isPlainObject(options) ? options : {};
    // Explicit contract: independentReview true forces review mode regardless of
    // whether the caller pre-stripped answer-key fields.
    const independentReview = settings.independentReview === true;
    const sourceBase = isPlainObject(input) ? input : {};
    const source = independentReview ? sanitizeForIndependentReview(sourceBase) : sourceBase;

    const enabled = {};
    for (const key of Object.keys(CONTEXT_FIELD_DEFAULTS)) {
        enabled[key] = settings[key] !== undefined
            ? Boolean(settings[key])
            : CONTEXT_FIELD_DEFAULTS[key];
    }
    // Metadata is assembled from topic/system/discipline and has no toggle.
    enabled.metadata = true;

    // Independent review: no correct-choice marker and no correct-answer
    // section, even when the caller passes one. Defaults to today's behaviour.
    const markCorrectChoice = independentReview ? false : settings.markCorrectChoice !== false;

    const bodies = sectionBodies(source, markCorrectChoice);
    const candidates = new Set(
        SECTION_ORDER.filter((key) =>
            enabled[key] !== false &&
            Boolean(bodies[key]) &&
            (key !== "correctAnswer" || markCorrectChoice)),
    );

    const selected = new Set();
    const blocks = new Map();
    const droppedByBudget = new Set();
    const shortenedByBudget = new Set();
    let budget = MAX_CONTEXT_CHARS;

    // Protected sections first, keeping a heading's worth of room for the
    // ones that come after them.
    const protectedKeys = PROTECTED_SECTIONS.filter((key) => candidates.has(key));
    protectedKeys.forEach((key, index) => {
        const later = protectedKeys.slice(index + 1);
        const reserve = later.reduce((sum, laterKey) => sum + minBlockFor(laterKey) + 2, 0);
        const separator = selected.size ? 2 : 0;
        const room = budget - separator - reserve;
        const block = blockFor(key, bodies[key]);
        if (room <= 0) {
            droppedByBudget.add(key);
            return;
        }
        if (block.length <= room) {
            selected.add(key);
            budget -= separator + block.length;
            return;
        }
        const fitted = truncateBlock(block, room);
        if (!fitted) {
            droppedByBudget.add(key);
            return;
        }
        selected.add(key);
        blocks.set(key, fitted);
        shortenedByBudget.add(key);
        budget -= separator + fitted.length;
    });

    // Optional sections in priority order; all-or-nothing.
    for (const key of SECTION_PRIORITY) {
        if (PROTECTED_SECTIONS.includes(key)) continue;
        if (!candidates.has(key) || selected.has(key)) continue;
        const block = blockFor(key, bodies[key]);
        const separator = selected.size ? 2 : 0;
        if (block.length + separator <= budget) {
            selected.add(key);
            budget -= separator + block.length;
        } else {
            droppedByBudget.add(key);
        }
    }

    const order = SECTION_ORDER.filter((key) => selected.has(key));

    const included = {};
    for (const key of Object.keys(CONTEXT_FIELD_DEFAULTS)) included[key] = false;
    for (const key of order) {
        if (Object.prototype.hasOwnProperty.call(included, key)) included[key] = true;
    }

    const imageUrls = Array.isArray(source.imageUrls)
        ? source.imageUrls.map((url) => String(url ?? "").trim()).filter(Boolean)
        : [];
    const imagesIncluded = enabled.images && imageUrls.length > 0;

    const omittedSet = new Set();
    for (const key of Object.keys(CONTEXT_FIELD_DEFAULTS)) {
        if (!enabled[key]) omittedSet.add(key);
    }
    // A supplied correct answer is reported as omitted in independent review,
    // even though it was never a candidate.
    if (!markCorrectChoice && source.correctAnswer != null && source.correctAnswer !== "") {
        omittedSet.add("correctAnswer");
    }
    for (const key of droppedByBudget) {
        if (Object.prototype.hasOwnProperty.call(CONTEXT_FIELD_DEFAULTS, key)) omittedSet.add(key);
    }
    const omitted = Object.keys(CONTEXT_FIELD_DEFAULTS).filter((key) => omittedSet.has(key));

    return {
        source,
        enabled,
        bodies,
        blocks,
        order,
        included,
        omitted,
        truncated: droppedByBudget.size > 0 || shortenedByBudget.size > 0,
        imageUrls,
        imagesIncluded,
    };
}

function renderPlan(plan) {
    return plan.order
        .map((key) => plan.blocks.get(key) ?? blockFor(key, plan.bodies[key]))
        .join("\n\n");
}

// Build the context that would be sent for one question.
//
// input: { questionId, questionText, choices, correctAnswer, userAnswer,
//          selectedAnswerText, isCorrect, explanation, labData, tableSummary,
//          topic, system, discipline, imageUrls, attemptHistory, notes }
// options: any subset of CONTEXT_FIELD_DEFAULTS, plus:
//          `independentReview` (default false) - explicit review-mode contract.
//          When true, answer-key fields (correct answers, isCorrect flags,
//          user answer/result, explanation) are stripped inside the builder and
//          the correct-answer section/markers are omitted, even if the caller
//          did not pre-strip.
//          `markCorrectChoice` (default true) - lower-level choice marker flag;
//          ignored when independentReview is true.
export function buildAiContext(input, options) {
    const plan = planContext(input, options);
    const text = renderPlan(plan);
    return {
        text,
        charCount: text.length,
        truncated: plan.truncated,
        included: plan.included,
        omitted: plan.omitted,
        questionId: plan.source.questionId ?? null,
        hasImage: plan.imagesIncluded,
        imageUrls: plan.imagesIncluded ? plan.imageUrls.slice() : [],
    };
}

// The Settings -> AI privacy preview: one entry per visible section, in the
// same order and under the same budget as buildAiContext. A section's `text`
// is its exact slice of the final context (including the separator that
// follows it), so `chars` sums to `totalChars`.
export function buildContextPreview(input, options) {
    const plan = planContext(input, options);
    const lastKey = plan.order.length ? plan.order[plan.order.length - 1] : null;
    const sections = [];
    let totalChars = 0;

    for (const key of SECTION_ORDER) {
        if (!plan.bodies[key]) continue;

        if (plan.order.includes(key)) {
            const block = plan.blocks.get(key) ?? blockFor(key, plan.bodies[key]);
            const text = key === lastKey ? block : `${block}\n\n`;
            sections.push({
                key,
                label: SECTION_LABELS[key],
                text,
                chars: text.length,
                included: true,
            });
            totalChars += text.length;
        } else {
            sections.push({
                key,
                label: SECTION_LABELS[key],
                text: "",
                chars: 0,
                included: false,
            });
        }
    }

    return { sections, totalChars, truncated: plan.truncated };
}
