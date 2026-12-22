// ai-study-recommend.js - the pure half of the AI study-recommendation panel.
//
// A missed question carries reference titles from the bank's own Refs table.
// Those titles are noisy (duplicates, citation tails, "see above"), and a title
// is only useful when it can be matched to a real article in the library the
// user linked to the bank. This module normalizes and merges the titles,
// derives a library search query per title, keeps only library hits that pass
// the doc-id guard, ranks the best hit per title, and shapes the final cards.
// It also builds the bounded prompt material for asking the AI to pick the
// most relevant library article per missed topic.
//
// Pure: no DOM, no invoke, no network, no storage. Every entry point is
// defensive - bad input yields an empty/default result, never a throw.
//
// Imports: ai-article-index.js (extractQueryTerms) and ai-library-suggest.js
// (createAllowedDocIdGuard). Both are pure leaf modules.

import { extractQueryTerms } from "./ai-article-index.js";
import { createAllowedDocIdGuard } from "./ai-library-suggest.js";

// ---------------------------------------------------------------------------
// Small shared helpers
// ---------------------------------------------------------------------------

function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function idText(value) {
    if (typeof value === "string") return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (typeof value === "bigint") return String(value);
    return "";
}

function cleanText(value, max) {
    if (typeof value !== "string" && typeof value !== "number") return "";
    const text = String(value).replace(/\s+/g, " ").trim();
    if (!Number.isFinite(max) || max <= 0) return text;
    return text.length > max ? text.slice(0, max).trim() : text;
}

// A cap from caller input: default when absent/invalid, clamped to [0, max].
function resolveLimit(value, fallback, max) {
    if (value === undefined || value === null) return fallback;
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.max(0, Math.min(max, Math.trunc(number)));
}

function countOf(entry) {
    const value = Number(entry && entry.count);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 1;
}

function compareTitles(a, b) {
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
}

// ---------------------------------------------------------------------------
// Title normalization
// ---------------------------------------------------------------------------

const TITLE_MAX = 300;

// Citation tails seen on real reference titles, applied repeatedly: an entry
// can end with a year, a page range and a trailing period all at once.
const TRAILING_NOISE = [
    /\s*(?:doi|https?:\/\/doi\.org)\s*:?\s*\S+\s*$/i,
    /\s*pmid\s*:?\s*\d{1,9}\s*$/i,
    /\s*[\[(]\s*(?:updated|cited|accessed|internet|epub|published)[^)\]]*[)\]]\s*[.;]?\s*$/i,
    /\s*(?:updated|cited|accessed)\b[^.;]{0,60}[.;]?\s*$/i,
    /\s*[\[(]\s*(?:19|20)\d{2}[a-z]?\s*[)\]]\s*[.;]?\s*$/i,
    /\s*[,;]\s*(?:19|20)\d{2}[a-z]?\s*[.;]?\s*$/i,
    /\s*[.;]\s*(?:19|20)\d{2}\b[^.]{0,60}$/i,
    /\s*[.;:,]+$/,
];

// Collapse whitespace, peel citation noise off the end, then casefold a stable
// key. The display title keeps its original case; the key is only for
// comparison and dedupe.
export function normalizeRecommendationTitle(title) {
    try {
        if (typeof title !== "string") return { title: "", key: "" };
        let text = title.replace(/\s+/g, " ").trim();
        if (text.length > TITLE_MAX) text = text.slice(0, TITLE_MAX).trim();
        for (let pass = 0; pass < 6 && text; pass += 1) {
            const before = text;
            for (const pattern of TRAILING_NOISE) {
                text = text.replace(pattern, "").trim();
            }
            if (text === before) break;
        }
        text = text.replace(/\s+/g, " ").trim();
        const key = text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
        return { title: text, key };
    } catch (_) {
        return { title: "", key: "" };
    }
}

// Generic, content-free titles: a placeholder is not a study topic.
const GENERIC_TITLES = new Set([
    "see above", "see below", "see", "above", "below", "table", "figure", "fig",
    "image", "photo", "chart", "appendix", "section", "chapter", "exhibit",
    "plate", "ibid", "id", "n a", "na", "none", "null", "untitled", "reference",
    "references", "link", "here", "click here", "read more", "pdf", "abstract",
    "summary", "overview", "index", "contents", "supplement",
    "supplementary material", "supplementary", "this table", "this figure",
    "back to top",
]);

const GENERIC_PATTERN = /^(?:table|figure|fig|image|chart|appendix|exhibit|plate|section)\s*[\divx]+[a-z]?$/i;
const URL_PATTERN = /^(?:[a-z][a-z0-9+.-]*:\/\/|www\.)/i;
const BARE_DOMAIN_PATTERN = /^[\w.-]+\.[a-z]{2,}(?:\/\S*)?$/i;

function compactKey(key) {
    return String(key ?? "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

// A title worth showing or matching: not empty, not one character, not a bare
// number or URL, not a placeholder.
function isUsableTitle(title, key) {
    if (!title || !key) return false;
    const compact = compactKey(key);
    if (compact.length < 2) return false;
    if (!/[\p{L}]/u.test(compact)) return false;
    if (URL_PATTERN.test(title) || BARE_DOMAIN_PATTERN.test(title)) return false;
    if (GENERIC_TITLES.has(compact)) return false;
    if (GENERIC_PATTERN.test(compact)) return false;
    return true;
}

// ---------------------------------------------------------------------------
// Candidate hardening
// ---------------------------------------------------------------------------

const HARDEN_DEFAULT_LIMIT = 10;
const HARDEN_MAX_LIMIT = 50;

function idListOf(entry) {
    const raw = entry.questionIds ?? entry.questionId ?? entry.qId ?? entry.question_id ?? entry.qid;
    const list = Array.isArray(raw) ? raw : raw === undefined || raw === null ? [] : [raw];
    const seen = new Set();
    const ids = [];
    for (const value of list) {
        const id = idText(value);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        ids.push(id);
    }
    return ids;
}

function idSetOf(value) {
    const set = new Set();
    const list = Array.isArray(value) ? value : value instanceof Set ? [...value] : value === undefined || value === null ? [] : [value];
    for (const raw of list) {
        const id = idText(raw);
        if (id) set.add(id);
    }
    return set;
}

// Normalize, dedupe case-insensitively, merge counts, and keep only titles
// that are real and (when the entry names questions) attached to a missed one.
// Sorted by count desc then title asc, capped.
export function hardenRecommendationCandidates(input = {}) {
    try {
        const data = isRecord(input) ? input : {};
        const references = Array.isArray(data.references) ? data.references : [];
        // An omitted filter means "no question filter"; an explicit empty one
        // means every id-carrying entry is excluded.
        const hasMissedFilter = data.missedQuestionIds !== undefined && data.missedQuestionIds !== null;
        const missed = idSetOf(data.missedQuestionIds);
        const perTitleLimit = resolveLimit(data.perTitleLimit, HARDEN_DEFAULT_LIMIT, HARDEN_MAX_LIMIT);

        const merged = new Map();
        for (const raw of references) {
            const entry = typeof raw === "string" ? { title: raw } : isRecord(raw) ? raw : null;
            if (!entry) continue;

            const normalized = normalizeRecommendationTitle(entry.title ?? entry.name ?? entry.refTitle);
            if (!isUsableTitle(normalized.title, normalized.key)) continue;

            const ids = idListOf(entry);
            if (ids.length && hasMissedFilter && !ids.some((id) => missed.has(id))) continue;

            const count = countOf(entry);
            const existing = merged.get(normalized.key);
            if (existing) {
                existing.count += count;
                for (const id of ids) existing.questionIds.add(id);
            } else {
                merged.set(normalized.key, {
                    title: normalized.title,
                    key: normalized.key,
                    count,
                    questionIds: new Set(ids),
                });
            }
        }

        return [...merged.values()]
            .map((entry) => ({
                title: entry.title,
                key: entry.key,
                count: entry.count,
                questionIds: [...entry.questionIds],
            }))
            .sort((a, b) => b.count - a.count || compareTitles(a.title, b.title))
            .slice(0, perTitleLimit);
    } catch (_) {
        return [];
    }
}

// ---------------------------------------------------------------------------
// Library query
// ---------------------------------------------------------------------------

const QUERY_MAX_TERMS = 6;
const QUERY_MAX_CHARS = 160;

function capQuery(text, maxChars) {
    const value = String(text ?? "");
    if (value.length <= maxChars) return value;
    const cut = value.slice(0, maxChars);
    const boundary = cut.lastIndexOf(" ");
    return (boundary > 0 ? cut.slice(0, boundary) : cut).trim();
}

// A short search query for one recommendation title. `terms` lets a caller
// pass terms it already extracted (they are sanitized and capped the same way);
// otherwise the title is extracted with the shared query-term rules.
export function buildLibraryMatchQuery(title, options = {}) {
    try {
        const data = isRecord(options) ? options : {};
        const provided = Array.isArray(data.terms) ? data.terms : null;
        // Caller-supplied terms still go through the shared extractor, so the
        // same stopword/length/dedupe rules apply either way.
        const source = provided
            ? extractQueryTerms(provided.filter((term) => typeof term === "string").join(" ")).terms
            : extractQueryTerms(normalizeRecommendationTitle(title).title).terms;

        const seen = new Set();
        const terms = [];
        for (const raw of source) {
            if (typeof raw !== "string") continue;
            const term = raw.trim().toLowerCase();
            if (!term || term.length < 2 || seen.has(term)) continue;
            seen.add(term);
            terms.push(term);
            if (terms.length >= QUERY_MAX_TERMS) break;
        }
        return capQuery(terms.join(" "), QUERY_MAX_CHARS);
    } catch (_) {
        return "";
    }
}

// ---------------------------------------------------------------------------
// Library match merge
// ---------------------------------------------------------------------------

const SNIPPET_MAX = 240;
const MATCHED_TERM_MAX = 40;

function matchedTermsOf(entry) {
    const raw = entry && entry.matchedTerms;
    const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
    const seen = new Set();
    const terms = [];
    for (const value of list) {
        if (typeof value !== "string") continue;
        const term = value.trim().slice(0, MATCHED_TERM_MAX);
        if (!term || seen.has(term.toLowerCase())) continue;
        seen.add(term.toLowerCase());
        terms.push(term);
    }
    return terms;
}

// Accept the doc-id guard in any of the shapes callers hold it in:
//   - a predicate function
//   - a collection of allowed ids (array / Set / one id)
//   - a guard from createAllowedDocIdGuard (optionally with its library key)
//   - { items, libraryKey } to build that guard here
//   - { guard, libraryKey }
function allowedPredicate(allowedDocId) {
    if (allowedDocId === undefined || allowedDocId === null) return () => true;

    if (typeof allowedDocId === "function") {
        return (docId) => {
            try {
                return allowedDocId(docId) === true;
            } catch (_) {
                return false;
            }
        };
    }

    if (allowedDocId instanceof Set || Array.isArray(allowedDocId)) {
        const allowed = new Set();
        for (const raw of allowedDocId) {
            const id = idText(raw);
            if (id) allowed.add(id);
        }
        return (docId) => allowed.has(idText(docId));
    }

    if (isRecord(allowedDocId)) {
        if (allowedDocId.guard && typeof allowedDocId.guard.isAllowed === "function") {
            const key = allowedDocId.libraryKey;
            return (docId) => {
                try {
                    return allowedDocId.guard.isAllowed(docId, key) === true;
                } catch (_) {
                    return false;
                }
            };
        }
        if (allowedDocId.items !== undefined) {
            const guard = createAllowedDocIdGuard(allowedDocId.items, allowedDocId.libraryKey);
            const key = allowedDocId.libraryKey;
            return (docId) => {
                try {
                    return guard.isAllowed(docId, key) === true;
                } catch (_) {
                    return false;
                }
            };
        }
        if (typeof allowedDocId.isAllowed === "function") {
            const key = allowedDocId.libraryKey;
            return (docId) => {
                try {
                    return allowedDocId.isAllowed(docId, key) === true;
                } catch (_) {
                    return false;
                }
            };
        }
        return () => false;
    }

    const only = idText(allowedDocId);
    return (docId) => only !== "" && idText(docId) === only;
}

// Hits arrive as a flat array, or as a map of candidate title/key -> hits.
function flattenHits(libraryHits) {
    const out = [];
    if (Array.isArray(libraryHits)) {
        for (const raw of libraryHits) {
            if (isRecord(raw)) out.push(raw);
        }
        return out;
    }
    if (!isRecord(libraryHits)) return out;
    for (const [key, value] of Object.entries(libraryHits)) {
        const list = Array.isArray(value) ? value : [value];
        for (const raw of list) {
            const hit = typeof raw === "string" ? { title: raw } : isRecord(raw) ? { ...raw } : null;
            if (!hit) continue;
            if (!hit.forTitle && !hit.candidateTitle && !hit.query) hit.forTitle = key;
            out.push(hit);
        }
    }
    return out;
}

function toCandidate(raw) {
    const entry = typeof raw === "string" ? { title: raw } : isRecord(raw) ? raw : null;
    if (!entry) return null;
    const normalized = normalizeRecommendationTitle(entry.title ?? entry.articleTitle ?? entry.name);
    if (!isUsableTitle(normalized.title, normalized.key)) return null;
    return { title: normalized.title, key: normalized.key, count: countOf(entry) };
}

function hitTitleOf(hit) {
    return normalizeRecommendationTitle(hit.title ?? hit.articleTitle ?? hit.name ?? hit.docTitle);
}

function hitDocIdOf(hit) {
    return idText(hit.docId ?? hit.documentId ?? hit.id);
}

// Which candidate a hit belongs to: an explicit link first, then exact title,
// then title containment, then term overlap.
function candidateKeyForHit(hit, candidates) {
    const explicit = hit.forTitle ?? hit.candidateTitle ?? hit.query;
    if (explicit !== undefined && explicit !== null) {
        const key = normalizeRecommendationTitle(typeof explicit === "string" ? explicit : String(explicit)).key;
        const found = candidates.find((candidate) => candidate.key === key);
        if (found) return found.key;
    }

    const hitTitle = hitTitleOf(hit);
    if (!hitTitle.key) return "";
    const exact = candidates.find((candidate) => candidate.key === hitTitle.key);
    if (exact) return exact.key;

    let contained = null;
    for (const candidate of candidates) {
        if (hitTitle.key.startsWith(candidate.key) || candidate.key.startsWith(hitTitle.key)) {
            if (!contained || candidate.key.length > contained.key.length) contained = candidate;
        }
    }
    if (contained) return contained.key;

    const hitTerms = new Set([
        ...extractQueryTerms(hitTitle.title).terms,
        ...extractQueryTerms(cleanText(hit.snippet, SNIPPET_MAX)).terms,
    ]);
    let best = null;
    let bestShared = 0;
    for (const candidate of candidates) {
        const terms = extractQueryTerms(candidate.title).terms;
        if (!terms.length) continue;
        const shared = terms.filter((term) => hitTerms.has(term)).length;
        const enough = shared >= 2 || shared === terms.length;
        if (enough && shared > bestShared) {
            bestShared = shared;
            best = candidate;
        }
    }
    return best ? best.key : "";
}

// Exact title beats a prefix, which beats a snippet/term match.
function rankHit(hitTitleKey, candidateKey) {
    if (hitTitleKey === candidateKey) return 0;
    if (hitTitleKey.startsWith(candidateKey) || candidateKey.startsWith(hitTitleKey)) return 1;
    return 2;
}

function hitScore(hit) {
    const value = Number(hit.score);
    return Number.isFinite(value) ? value : 0;
}

// Attach the best allowed library hit to each candidate, drop unmatched
// candidates, and preserve the candidate order.
export function mergeLibraryMatches(input = {}) {
    try {
        const data = isRecord(input) ? input : {};
        const rawCandidates = Array.isArray(data.candidates) ? data.candidates : [];
        const candidates = [];
        const seenCandidates = new Set();
        for (const raw of rawCandidates) {
            const candidate = toCandidate(raw);
            if (!candidate || seenCandidates.has(candidate.key)) continue;
            seenCandidates.add(candidate.key);
            candidates.push(candidate);
        }
        if (!candidates.length) return [];

        const isAllowed = allowedPredicate(data.allowedDocId);
        const hits = flattenHits(data.libraryHits);

        const bestByKey = new Map();
        for (const hit of hits) {
            const docId = hitDocIdOf(hit);
            if (!docId || !isAllowed(docId)) continue;
            const candidateKey = candidateKeyForHit(hit, candidates);
            if (!candidateKey) continue;

            const hitTitle = hitTitleOf(hit);
            const rank = rankHit(hitTitle.key, candidateKey);
            const score = hitScore(hit);
            const current = bestByKey.get(candidateKey);
            const better = !current
                || rank < current.rank
                || (rank === current.rank && score > current.score)
                || (rank === current.rank && score === current.score && compareTitles(docId, current.docId) < 0);
            if (better) {
                bestByKey.set(candidateKey, {
                    docId,
                    articleTitle: hitTitle.title,
                    rank,
                    score,
                    snippet: cleanText(hit.snippet, SNIPPET_MAX),
                    matchedTerms: matchedTermsOf(hit),
                });
            }
        }

        const cards = [];
        for (const candidate of candidates) {
            const hit = bestByKey.get(candidate.key);
            if (!hit) continue;
            cards.push({
                title: candidate.title,
                key: candidate.key,
                count: candidate.count,
                docId: hit.docId,
                articleTitle: hit.articleTitle || candidate.title,
                rank: hit.rank,
                score: hit.score,
                snippet: hit.snippet,
                matchedTerms: hit.matchedTerms,
            });
        }
        return cards;
    } catch (_) {
        return [];
    }
}

// ---------------------------------------------------------------------------
// Final card shape
// ---------------------------------------------------------------------------

const SHAPE_DEFAULT_LIMIT = 10;
const SHAPE_MAX_LIMIT = 25;
const WHY_MAX = 240;

function whyOf(card, count) {
    const parts = [count > 1 ? `cited by ${count} missed questions` : "cited by a missed question"];
    const terms = matchedTermsOf(card);
    if (terms.length) parts.push(`matched ${terms.join(", ")}`);
    if (card.rank === 0) parts.push("exact title match");
    else if (card.rank === 1) parts.push("title prefix match");
    else if (card.rank === 2) parts.push("content match");
    return cleanText(parts.join(" \u00b7 "), WHY_MAX);
}

// The list the UI renders: one stable card per article, capped.
export function shapeStudyRecommendations(cards, options = {}) {
    try {
        const list = Array.isArray(cards) ? cards : [];
        const limit = resolveLimit(isRecord(options) ? options.limit : undefined, SHAPE_DEFAULT_LIMIT, SHAPE_MAX_LIMIT);
        const out = [];
        const seen = new Set();
        for (const raw of list) {
            if (out.length >= limit) break;
            if (!isRecord(raw)) continue;

            const title = cleanText(raw.articleTitle ?? raw.title, TITLE_MAX);
            if (!title) continue;

            const docId = idText(raw.docId ?? raw.documentId ?? raw.id);
            const articleId = docId || cleanText(raw.key ?? raw.articleId, TITLE_MAX) || title;
            if (!articleId || seen.has(articleId)) continue;
            seen.add(articleId);

            const count = countOf(raw);
            const item = { articleId, articleTitle: title, count, why: whyOf(raw, count) };
            if (docId) item.docId = docId;
            out.push(item);
        }
        return out;
    } catch (_) {
        return [];
    }
}

// ---------------------------------------------------------------------------
// Bounded AI input
// ---------------------------------------------------------------------------

const AI_MAX_TOPICS = 8;
const AI_MAX_TOPIC_CHARS = 160;
const AI_MAX_SNIPPET_CHARS = 240;
const AI_MAX_TITLES = 20;
const AI_MAX_TITLE_CHARS = 160;
const AI_MAX_REFS_PER_TOPIC = 3;
const AI_MAX_LIBRARY_NAME = 120;

// Titles ranked by shared terms with the topic text; stable. Overlapping
// titles win outright; when nothing overlaps every title stays available so a
// topic always has options.
function rankTitlesFor(query, titles) {
    const queryTerms = new Set(extractQueryTerms(query).terms);
    const scored = titles.map((title, position) => {
        const terms = extractQueryTerms(title).terms;
        const shared = terms.filter((term) => queryTerms.has(term)).length;
        return { title, position, shared };
    });
    scored.sort((a, b) => b.shared - a.shared || a.position - b.position);
    const overlapping = scored.filter((entry) => entry.shared > 0);
    return (overlapping.length ? overlapping : scored).map((entry) => entry.title);
}

// Bounded prompt material for "pick the most relevant library article per
// missed topic". No question ids, no answer, no explanation - a topic label and
// a capped stem snippet only.
export function buildAiRecommendationInput(input = {}) {
    const limits = {
        maxTopics: AI_MAX_TOPICS,
        maxSnippetChars: AI_MAX_SNIPPET_CHARS,
        maxReferencesPerTopic: AI_MAX_REFS_PER_TOPIC,
        maxTitleChars: AI_MAX_TITLE_CHARS,
    };
    try {
        const data = isRecord(input) ? input : {};
        const libraryName = cleanText(data.libraryName, AI_MAX_LIBRARY_NAME);

        const titles = [];
        const seenTitles = new Set();
        for (const raw of Array.isArray(data.referenceTitles) ? data.referenceTitles : []) {
            const normalized = normalizeRecommendationTitle(
                typeof raw === "string" ? raw : isRecord(raw) ? raw.title : "",
            );
            if (!isUsableTitle(normalized.title, normalized.key) || seenTitles.has(normalized.key)) continue;
            seenTitles.add(normalized.key);
            titles.push(normalized.title.slice(0, AI_MAX_TITLE_CHARS));
            if (titles.length >= AI_MAX_TITLES) break;
        }

        const topics = [];
        const seenTopics = new Set();
        for (const raw of Array.isArray(data.missedQuestions) ? data.missedQuestions : []) {
            if (topics.length >= AI_MAX_TOPICS) break;
            const entry = typeof raw === "string" ? { topic: raw } : isRecord(raw) ? raw : null;
            if (!entry) continue;

            const topic = cleanText(entry.topic ?? entry.system ?? entry.discipline, AI_MAX_TOPIC_CHARS);
            const snippet = cleanText(
                entry.stem ?? entry.questionText ?? entry.question ?? entry.text,
                AI_MAX_SNIPPET_CHARS,
            );
            const label = topic || cleanText(snippet, AI_MAX_TOPIC_CHARS);
            if (!label) continue;

            const key = normalizeRecommendationTitle(label).key;
            if (!key || seenTopics.has(key)) continue;
            seenTopics.add(key);

            topics.push({
                topic: label,
                snippet,
                references: rankTitlesFor(`${label} ${snippet}`, titles).slice(0, AI_MAX_REFS_PER_TOPIC),
            });
        }

        const instruction = libraryName
            ? `For each missed topic below, choose the single most relevant article from the library "${libraryName}". Reply with one line per topic as: topic -> article title.`
            : "For each missed topic below, choose the single most relevant article from the linked library. Reply with one line per topic as: topic -> article title.";

        return { instruction, libraryName, topics, limits };
    } catch (_) {
        return { instruction: "", libraryName: "", topics: [], limits };
    }
}
