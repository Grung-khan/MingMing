// ----------------------------------------------------------------
// session-services.js — Session adapter classes and helpers (Phase 2)
// ----------------------------------------------------------------
// Refactored to use Rust SQLite via dbInvoke commands instead of sql.js WASM.
// Exports: BaseSessionAdapter, TextbookAdapter,
//          ArticleDatabaseAdapter.
//          decodeHtmlEntities, processQbankHtml
// ----------------------------------------------------------------
import { logger as Xe } from "./logger.js";
import { decodeHtmlEntities } from "./html-utils.js";
import { dbInvoke } from "./db-invoke.js";
import { parseQuestionItemIndex } from "./question-sets.js";
import { classifyTocRows, normalizeTocIndex } from "./toc-classify.js";

// defineProperty helper (from bundle's top-level scope)
var e = Object.defineProperty;
var t = (t, r, s) => ((t, r, s) => r in t ? e(t, r, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: s
}) : t[r] = s)(t, "symbol" != typeof r ? r + "" : r, s);

function resolveDbId(path) {
    if (!path) return null;
    if (path.startsWith("local:")) return path;
    const name = path.split("/").pop()?.replace(/\.[^.]+$/, "") || "db";
    return `local:${name}`;
}

// engineLoad: resolve db id from path (was sql.js loadDatabase)
async function engineLoad(path) {
    return resolveDbId(path) || path;
}

// engineQuery: Rust db_query, returned in sql.js-compatible shape
// [{ columns: [...], values: [[...], ...] }] so all existing
// r[0].values parsing code keeps working unchanged.
async function engineQuery(dbId, sql, params = []) {
    const rows = await dbInvoke("db_query", { dbId, sql, params });
    if (!rows || !rows.length) return [ { columns: [], values: [] } ];
    const columns = Object.keys(rows[0]);
    const values = rows.map(r => columns.map(col => {
        const v = r[col];
        return v === undefined ? null : v;
    }));
    return [ { columns, values } ];
}

export { engineLoad, engineQuery, resolveDbId };

// The analytics pool-entry shape — buildQuestionPool's input in
// crossBankAnalysisService.js. The two distribution consumers (there and in
// qbank.js) used to fetch every question's full HTML to read these five
// fields; qbank_question_meta returns them directly, and this mapping is the
// fallback when the command is not available (ROADMAP §P2c item 1).
function questionPoolEntry(e) {
    const t = e.metadata?.correctPercentage ?? e.metadata?.answer_percent ?? null;
    return {
        question_id: String(e.id),
        answer_percent: "number" == typeof t ? t : null,
        difficulty: e.difficulty,
        discipline: e.discipline,
        system: e.system,
        topic: e.topic ?? e.title ?? null
    };
}
export { questionPoolEntry };

// ---------------------------------------------------------------------------
// BaseSessionAdapter — Base class with cache management (no engine)
// ---------------------------------------------------------------------------
export class BaseSessionAdapter {
    constructor() {
        t(this, "cache", new Map), t(this, "cacheTTL", 36e5);
    }
    clearCache(e) {
        const t = [];
        this.cache.forEach((r, s) => {
            s.startsWith(`${e}:`) && t.push(s);
        }), t.forEach(e => this.cache.delete(e));
    }
    getCached(e) {
        const t = this.cache.get(e);
        if (t) return Date.now() - t.timestamp > this.cacheTTL ? void this.cache.delete(e) : t.value;
    }
    setCached(e, t) {
        this.cache.set(e, {
            value: t,
            timestamp: Date.now()
        });
    }
    cacheKey(e, ...t) {
        return `${e}:${t.join(":")}`;
    }
    // A window of text around the query term, for a search result row.
    // Lives on the base class because both families need it: a library
    // shows a document snippet, a question bank a question snippet.
    extractSnippet(e, t, r = 200) {
        const s = e.toLowerCase(), a = t.toLowerCase(), n = s.indexOf(a);
        if (-1 === n) return e.substring(0, r) + "...";
        const o = Math.max(0, n - 50), i = Math.min(e.length, n + t.length + 150);
        let c = e.substring(o, i);
        return o > 0 && (c = "..." + c), i < e.length && (c += "..."), c;
    }
}

// ---------------------------------------------------------------------------
// Contract split (2026-10-16)
//
// The registry used to dispatch against ONE flat 15-method surface, which made
// real adapters look broken: a library adapter scored "8/15" simply for lacking
// getQuestionIds, which it should never have. The surface is really two disjoint
// contracts, so it is now declared as two base classes.
//
//   LibraryAdapter       reference content: books, medical libraries, article-parts,
//                        drug-reference, textbook.
//   QuestionBankAdapter  graded content: qbank, study-qbank, exam-qbank question banks.
//
// Only getMetadata belongs to both families. Every registry call site was audited
// (70 sites) and the split has zero leakage in either direction.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// LibraryAdapter — contract for reference content. NO shared implementation:
// ArticleDatabaseAdapter and TextbookAdapter share no byte-identical code
// (method similarity 0.11-0.53), so this base deliberately carries no bodies.
// Its value is that the registry can type-check the family boundary.
// ---------------------------------------------------------------------------
export class LibraryAdapter extends BaseSessionAdapter {
    // --- contract (document TOC + content reading) ---
    //   getMetadata(config)
    //   getDocument(config, docId)
    //   getTOC(config)
    //   getTOCChildren(config, parentId)
    //   searchTOC(config, query, offset)
    //   search(config, query, limit)
    // --- optional, ArticleDatabaseAdapter only ---
    //   getExternalGraphic(config, graphicId)
    //   findTocEntryByDocPath(config, docPath)
    //
    // drug-reference satisfies getMetadata + search and exposes its own vocabulary
    // (getChapters / getDrugsByLetter / getDrugDetail / getViewFieldMap /
    // checkAudioExists / getMediaBlob / getAllDrugs) which ArticleMode calls
    // directly. It intentionally has no getTOC/getDocument.
}

// ---------------------------------------------------------------------------
// QuestionBankAdapter — contract for graded content. Unlike LibraryAdapter this
// base DOES carry shared implementation: the five byte-identical methods that
// qbank/study-qbank/exam-qbank each used to copy-paste live here once.
// ---------------------------------------------------------------------------
export class QuestionBankAdapter extends BaseSessionAdapter {
    // --- contract (graded content) ---
    //   getMetadata(config)
    //   getQuestions(config, params)
    //   getQuestionIds(config, params)   mandatory
    //   getAnswerChoices(config, questionId)
    //   getDisciplines(config)
    //   getSystems(config, disciplineId)
    //   getTopics(config, topicId, level)
    // --- optional ---
    //   getReferences(config, docId)      capability-gated on the Refs table
    //   getQuestionCountsByCategory(config)
    //   getQuestionCategoryMap(config)

    // --- shared question-bank implementation (hoisted 2026-10-16) ---
    // These five were byte-identical in qbank/study-qbank/exam-qbank; Phase B of
    // the contract split moved them here verbatim so the study-qbank/exam-qbank clone
    // no longer exists.

    // Column introspection (2026-10-17, Phase 1).
    //
    // SQLite rejects a query at PREPARE time if it names a column that does not
    // exist ("no such column: parentQId"), so a reader that selects every
    // column it knows about cannot work against a bank that lacks some of them.
    // This resolves the real column set per database instead, which is what
    // lets the three adapters collapse into one.
    //
    // `table` is a code constant passed by the adapter (never user input), so the
    // PRAGMA literal below is not an injection surface. Results go through the
    // inherited per-database cache (1h TTL) alongside disciplines/systems/topics.
    //
    // A missing table is NOT an error - it yields an empty set, because a bank
    // legitimately may not have (say) Refs.
    async getColumns(e, t = "Questions") {
        if (!e || !e.path) return [];
        const r = this.cacheKey(e.id, "columns", t), a = this.getCached(r);
        if (a) return a;
        let o = [];
        try {
            const i = await engineLoad(e.path), l = await engineQuery(i, `PRAGMA table_info('${t}')`);
            if (l.length && l[0].values.length) o = l[0].values.map(e => e[1]).filter(Boolean);
        } catch (err) {
            Xe.warn(`[QuestionBankAdapter] column introspection failed for ${t}`, err, "SessionServices");
            o = [];
        }
        return this.setCached(r, o), o;
    }

    // True when every named column is present. A bank that is missing the whole
    // table reports false for all of its columns, which is the intended signal.
    async hasColumns(e, ...t) {
        if (0 === t.length) return true;
        const r = await this.getColumns(e, "Questions");
        return t.every(e => r.includes(e));
    }

    // One difficulty calculator for every question bank (2026-10-17, Phase 2).
    // This was
    // byte-identical in qbank and study-qbank; it now lives here so exam-qbank computes it
    // too instead of hardcoding a constant.
    //
    // Buckets follow the app's own 5-level hammer scale (qbank.js:13525-13541):
    // 1 least difficult ... 5 most difficult. `pplTaken`/`corrTaken` are the
    // per-question pass-rate pair present in every bank schema.
    //
    // exam-qbank's own statistics are placeholders (pplTaken uniformly 100, one distinct
    // corrTaken), so every exam-qbank question lands in bucket 5. That is deliberate and
    // accepted: a single bucket is indistinguishable from any other single bucket,
    // and the alternative - special-casing exam-qbank to report a constant - would be
    // asserting a difficulty the data does not support.
    calculateDifficulty(e, t) {
        if (0 === t) return 3;
        const r = e / t * 100;
        return r >= 80 ? 1 : r >= 60 ? 2 : r >= 40 ? 3 : r >= 25 ? 4 : 5;
    }

    buildCsvFieldCondition(e, t) {
        return 0 === t.length ? "1=0" : `(${t.map(t => {
            const r = Number(t);
            return Number.isFinite(r) ? `(${e} = '${r}' OR ${e} LIKE '${r},%' OR ${e} LIKE '%,${r},%' OR ${e} LIKE '%,${r}')` : "1=0";
        }).join(" OR ")})`;
    }

    csvFirstIdJoin(e, t, r) {
        return `LEFT JOIN ${t} ${e} ON CAST(${e}.id AS TEXT) = (CASE WHEN INSTR(${r}, ',') > 0 THEN SUBSTR(${r}, 1, INSTR(${r}, ',') - 1) ELSE ${r} END)`;
    }

    // -------------------------------------------------------------------------
    // Merged question reader (2026-10-17, Phase 3)
    //
    // Replaces three near-identical copies that were 96% similar (qbank,
    // study-qbank, exam-qbank). All four installed banks carry the same Questions schema,
    // verified with PRAGMA table_info, so the reader selects the intersection of
    // the columns it wants and the columns the database actually has.
    //
    // Rows are mapped BY COLUMN NAME, never by position. The old copies indexed
    // positionally (r[9], r[13]) against a hand-maintained SELECT, which is the
    // exact fragility behind the 0.13.1 serde_json preserve_order regressions:
    // adding a column to the middle silently shifted every later field. Name
    // mapping makes that class of bug unrepresentable.
    // -------------------------------------------------------------------------

    // Columns this reader knows about. Missing ones are simply not selected.
    static QB_OPTIONAL_COLUMNS = [ "pplTaken", "corrTaken", "parentQId", "questionType", "otherMedias" ];
    static QB_COLUMNS = [ "id", "question", "explanation", "corrAns", "subId", "sysId", "pplTaken", "corrTaken", "title", "mediaName", "otherMedias", "parentQId", "questionType" ];

    // Build "q.id, q.question, ..." for whichever of QB_COLUMNS exist.
    qbankSelectList(cols) {
        return QuestionBankAdapter.QB_COLUMNS.filter(e => cols.includes(e)).map(e => `q.${e}`).join(", ");
    }

    // Turn engineQuery's {columns, values} into objects keyed by column name.
    // Anything not selected is absent from the row rather than undefined-by-index.
    qbankRows(result) {
        if (!result || !result.length || !result[0].values.length) return [];
        const names = result[0].columns || [];
        return result[0].values.map(row => {
            const o = {};
            names.forEach((name, i) => o[name] = row[i]);
            return o;
        });
    }

    // Normalise a raw row into the shape adaptQuestion() expects, so a bank that
    // lacks an optional column simply omits it.
    qbankNormalise(row) {
        return {
            id: row.id,
            question: row.question || "",
            explanation: row.explanation || "",
            corrAns: row.corrAns,
            subId: row.subId,
            sysId: row.sysId,
            pplTaken: Number(row.pplTaken) || 0,
            corrTaken: Number(row.corrTaken) || 0,
            title: row.title,
            mediaName: row.mediaName,
            otherMedias: row.otherMedias,
            parentQId: Number(row.parentQId) || 0,
            questionType: Number(row.questionType) || 0,
            subjectName: row.subjectName,
            systemName: row.systemName
        };
    }

    // Media directory a bank's question text is authored against, or null when
    // its text needs no rewriting.
    //
    // This is a genuine per-platform difference, measured on the installed banks:
    // study-qbank ships its images under `media/` and its local question text carries
    // relative src= that must be prefixed; qbank and exam-qbank local text is passed
    // through untouched and imageInterceptor.js normalises the path at render
    // time instead. For non-local (bundled) databases study-qbank uses `media-e/` and
    // Media directory for src rewriting. Driven by manifest data
    // (reader.assets.mediaDir / reader.assets.localMediaDir) with generic
    // defaults (remote: "media", local: none) so no publisher name is branched.
    mediaDirFor(config, isLocal) {
        const assets = config?.manifest?.reader?.assets || config?.manifest?.assets || {};
        if (isLocal) {
            const local = assets.localMediaDir;
            return typeof local === "string" && local ? local : null;
        }
        const remote = assets.mediaDir;
        return typeof remote === "string" && remote ? remote : "media";
    }

    // Rewrite relative src= attributes to sit under `dir`. Paths that are already
    // absolute, remote, or under a known media folder are left alone.
    rewriteMediaSrc(text, dir) {
        return text ? text.replace(/src=["']([^"']+)["']/g, (m, src) => {
            if (src.startsWith("http://") || src.startsWith("https://") || src.startsWith("/databases/") || src.startsWith("media/") || src.startsWith("media-e/") || src.startsWith("media-E/")) return m;
            return src.startsWith("/") ? `src="${src}"` : `src="${dir}/${src}"`;
        }) : text;
    }

    // Turn a normalised row into the question object every session screen
    // consumes. Merged 2026-10-17 (Phase 4) from three per-bank copies.
    // `platform` is data here, not a class identity.
    adaptQuestion(e, t, r, s) {
        const o = !(!e.mediaName || !e.mediaName.trim()) || !(!e.otherMedias || !String(e.otherMedias).trim());
        const l = t.path.startsWith("local:") || !0 === t.isLocal, d = this.mediaDirFor(t, l);
        let a, n;
        if (l) a = d ? this.rewriteMediaSrc(e.question || "", d) : e.question || "", n = d ? this.rewriteMediaSrc(e.explanation || "", d) : e.explanation || "";
        else {
            const i = t.path.substring(0, t.path.lastIndexOf("/")), m = i.startsWith("/databases/") ? i : `/databases${i}`;
            a = this.rewriteMediaSrc(e.question || "", d || "media"), n = this.rewriteMediaSrc(e.explanation || "", d || "media");
        }
        return {
            id: e.id,
            platform: t.platform,
            questionBank: t.name,
            questionText: a,
            explanation: n,
            discipline: r,
            system: s,
            topic: e.title,
            difficulty: this.calculateDifficulty(e.corrTaken, e.pplTaken),
            hasImage: o,
            metadata: {
                corrTaken: e.corrTaken,
                pplTaken: e.pplTaken,
                correctPercentage: e.pplTaken > 0 ? e.corrTaken / e.pplTaken * 100 : 0,
                mediaName: e.mediaName,
                otherMedias: e.otherMedias,
                corrAns: e.corrAns,
                parentQId: e.parentQId,
                questionType: e.questionType
            }
        };
    }

    // Answer choices, merged from three copies. Two behaviour fixes ride along:
    //
    // 1. Labels are generated, not looked up. The shared 8-entry array (A-H)
    //    overflowed on real qbank data - question 4471 has 11 choices and fell
    //    through to a bare number. study-qbank's 15-entry override masked this by
    //    existing at all.
    // 2. answerPercent is always COMPUTED from pplTaken/corrTaken. The stored
    //    correctPercentage column is zero on 10381 of 10381 study-qbank rows and on
    //    both exam-qbank banks, and nothing in the repo ever writes it - so reading it
    //    meant study-qbank and exam-qbank showed no answer percentages at all even though
    //    the underlying pass-rate data is present. qbank already computed a
    //    per-answer distribution as a fallback; that formula is kept and is now
    //    the single path.
    async getAnswerChoices(e, t) {
        const r = await engineLoad(e.path), s = await engineQuery(r, "SELECT corrAns, pplTaken, corrTaken FROM Questions WHERE id = ?", [ t ]);
        if (!s.length || !s[0].values.length) return [];
        const a = s[0].values[0][0], n = s[0].values[0][1] || 0, o = s[0].values[0][2] || 0;
        const i = await engineQuery(r, "\n      SELECT id, qId, answerId, answerText, correctPercentage\n      FROM Answers\n      WHERE qId = ?\n      ORDER BY answerId\n    ", [ t ]);
        if (!i.length || !i[0].values.length) return [];
        const c = e.path.startsWith("local:") || !0 === e.isLocal;
        const u = i[0].values.map(e => e[4] || 0), m = u.reduce((e, t) => e + t, 0);
        return i[0].values.map((e, t2) => {
            const r2 = e[2] == a;
            let s2 = 0;
            if (m > 0) s2 = u[t2] / m * 100;
            else if (n > 0) {
                if (r2) s2 = o / n * 100;
                else {
                    const e2 = i[0].values.filter(e3 => e3[2] != a).length;
                    e2 > 0 && (s2 = (n - o) / n * 100 / e2);
                }
            }
            return {
                id: e[0],
                questionId: e[1],
                label: this.getAnswerLabel(e[2]),
                // Local text is passed through untouched (the interceptor
                // normalises at render). Non-local is rewritten to the bank's
                // own directory - media-e for study-qbank, media for the rest.
                text: decodeHtmlEntities(c ? e[3] || "" : this.rewriteMediaSrc(e[3] || "", this.mediaDirFor(e, false) || "media")),
                isCorrect: r2,
                answerPercent: s2
            };
        });
    }

    // Answer labels generated from the index so a bank with more than 8 choices
    // is not silently truncated (qbank ships real 11-choice questions).
    getAnswerLabel(e) {
        return e >= 1 && e <= 26 ? String.fromCharCode(64 + e) : `${e}`;
    }

    // Optional: only meaningful when the bank ships a populated Refs table.
    async getReferences(e, t) {
        try {
            const r = await engineLoad(e.path);
            // The column set belongs to Refs, not Questions - probe Refs and
            // select only the columns it really has (a bank may ship no
            // refType). A bank with no Refs table has no columns and no refs.
            const cols = await this.getColumns(e, "Refs");
            const wanted = [ "refTitle", "refLink", "refType" ], select = wanted.filter(c => cols.includes(c));
            if (!select.length) {
                // A bank with no Refs table has no columns and no refs. Log it once
                // per call so the AI diagnostics can say why nothing was supplied.
                Xe.debug("Refs table has no reference columns", {
                    dbId: e?.id,
                    columns: cols
                }, "QuestionBankAdapter");
                return [];
            }
            const s = `SELECT ${select.join(", ")} FROM Refs WHERE qId = ? ORDER BY id`, a = await engineQuery(r, s, [ t ]);
            return a.length && a[0].values.length ? a[0].values.map(e => ({
                title: cols.includes("refTitle") ? e[select.indexOf("refTitle")] || "" : "",
                link: cols.includes("refLink") ? e[select.indexOf("refLink")] || "" : "",
                type: cols.includes("refType") ? e[select.indexOf("refType")] || 0 : 0
            })) : [];
        } catch (t) {
            // Never breaks the session, but no longer silent: the AI diagnostics
            // and the console can tell an empty bank from a failed read.
            Xe.warn("Failed to read question references", {
                dbId: e?.id,
                error: t instanceof Error ? t.message : String(t)
            }, "QuestionBankAdapter");
            return [];
        }
    }

    // The question read lives in Rust (ROADMAP §P2c item 1): the SQL build,
    // the filter accumulators and the src= media rewrite all run in the
    // qbank_questions command, so the rows arrive already adapted. This JS
    // body is the fallback for a runtime whose command is missing (web/PWA,
    // dev run against an older binary).
    async getQuestions(e, t = {}) {
        try {
            const r = e.path.startsWith("local:") || !0 === e.isLocal;
            return await dbInvoke("qbank_questions", {
                dbId: resolveDbId(e.path),
                name: e.name,
                platform: e.platform,
                isLocal: r,
                // The Rust rewrite uses the same directory; a rewritten src
                // starts with it, so the two rewrites cannot stack on the
                // fallback by accident.
                mediaDir: this.mediaDirFor(e, r),
                ...t
            });
        } catch (s) {
            Xe.warn("[QuestionBankAdapter] qbank_questions unavailable — falling back to the JS reader", { error: s, path: e.path }, "SessionServices");
            return applyHtmlExportOverlay(await this.getQuestionsFallback(e, t), t && t.html);
        }
    }

    // Batched answer choices (ROADMAP §P2c item 4b). The preview and
    // session-record builds used to fire `getAnswerChoices` once per question
    // — two IPC round trips each — so a 100-question export paid 200 round
    // trips. `qbank_answer_choices` answers the whole list in two queries.
    // Returns a Map keyed by the question id the caller asked for, each value
    // an array shaped exactly like getAnswerChoices' return.
    async getAnswerChoicesBatch(e, t = []) {
        if (!Array.isArray(t) || 0 === t.length) return new Map();
        const r = e.path.startsWith("local:") || !0 === e.isLocal;
        try {
            const rows = await dbInvoke("qbank_answer_choices", {
                dbId: resolveDbId(e.path),
                questionIds: t,
                platform: e.platform,
                isLocal: r,
                mediaDir: this.mediaDirFor(e, !1),
            });
            const byNumber = new Map();
            for (const a of rows) {
                const key = Number(a.questionId);
                if (!byNumber.has(key)) byNumber.set(key, []);
                byNumber.get(key).push(a);
            }
            // Key by the id the caller ASKED for, so `map.get(question.id)`
            // keeps working even when a bank's ids are strings upstream.
            const byRequested = new Map();
            for (const id of t) byRequested.set(id, byNumber.get(Number(id)) || []);
            return byRequested;
        } catch (s) {
            Xe.warn("[QuestionBankAdapter] qbank_answer_choices unavailable — falling back to per-question reads", { error: s, path: e.path }, "SessionServices");
            // Keyed by the id the caller passed, exactly like the batched path
            // above — a numeric key here would miss a string id at the call site.
            const pairs = await Promise.all(t.map(id => this.getAnswerChoices(e, id).then(answers => [ id, answers ]).catch(error => (Xe.warn("Failed to fetch answers", { questionId: id, error }, "SessionServices"), [ id, [] ]))));
            return new Map(pairs);
        }
    }

    // The analytics read lives in Rust (ROADMAP §P2c item 1): qbank_question_
    // meta returns exactly buildQuestionPool's input per question and never
    // ships HTML across the IPC boundary. The fallback rebuilds the entries
    // from a full getQuestions() fetch the way the two consumers used to.
    async getQuestionMeta(e) {
        try {
            return await dbInvoke("qbank_question_meta", { dbId: resolveDbId(e.path) });
        } catch (t) {
            return Xe.warn("[QuestionBankAdapter] qbank_question_meta unavailable — falling back to the JS reader", { error: t, path: e.path }, "SessionServices"), (await this.getQuestionsFallback(e, {})).map(questionPoolEntry);
        }
    }

    // The linked-set index for the WHOLE bank: {id, parentQId, questionType,
    // itemIndex} per question. Whole-bank on purpose — a set is one unit, so
    // the session builder must still see the members its filters exclude.
    //
    // Grouping keys on parentQId ALONE. questionType is carried for the UI
    // (6 = locked/sequential, 2/3/5 = other multi-item variants, 0/1/4 =
    // standalone). itemIndex is the "Item N of M" (qbank) / "Question N of M"
    // (MCC) marker in the question HTML — the id order is NOT the item order.
    async getQuestionSets(e) {
        const key = this.cacheKey(e.id, "question-sets"), cached = this.getCached(key);
        if (cached) return cached;
        let rows;
        try {
            rows = await dbInvoke("qbank_question_sets", { dbId: resolveDbId(e.path) });
        } catch (t) {
            Xe.warn("[QuestionBankAdapter] qbank_question_sets unavailable — falling back to the JS reader", { error: t, path: e.path }, "SessionServices");
            rows = await this.getQuestionSetsFallback(e);
        }
        const out = Array.isArray(rows) ? rows : [];
        return this.setCached(key, out), out;
    }

    async getQuestionSetsFallback(e) {
        const dbId = await engineLoad(e.path), cols = await this.getColumns(e, "Questions");
        if (!cols.includes("id")) return [];
        const has = name => cols.includes(name), select = [ "q.id", has("parentQId") ? "q.parentQId" : null, has("questionType") ? "q.questionType" : null ].filter(Boolean).join(", "), rows = this.qbankRows(await engineQuery(dbId, `SELECT ${select} FROM Questions q`)).map(row => ({
            id: String(row.id),
            parentQId: Number(row.parentQId) || 0,
            questionType: Number(row.questionType) || 0,
            itemIndex: 0
        }));
        // Parse the marker only for set members — the HTML of a whole bank is
        // not worth moving for a field that is 0 everywhere else.
        const setIds = rows.filter(row => row.parentQId > 0).map(row => Number(row.id)).filter(id => Number.isFinite(id));
        if (setIds.length > 0 && has("question")) {
            const marks = await engineQuery(dbId, `SELECT id, question FROM Questions WHERE id IN (${setIds.map(() => "?").join(",")})`, setIds), byId = new Map();
            this.qbankRows(marks).forEach(row => byId.set(String(row.id), parseQuestionItemIndex(row.question)));
            rows.forEach(row => row.itemIndex = byId.get(row.id) || 0);
        }
        return rows;
    }

    async getQuestionsFallback(e, t = {}) {
        const r = await engineLoad(e.path);
        const cols = await this.getColumns(e, "Questions");
        if (!cols.includes("id")) {
            Xe.warn("[QuestionBankAdapter] Questions.id is missing - bank cannot be read", { path: e.path, cols }, "SessionServices");
            return [];
        }
        const o = t?.questionIds && t.questionIds.length > 0;
        const a = [], n = [];
        const i = `SELECT ${this.qbankSelectList(cols)}, s.name as subjectName, sys.name as systemName\n        FROM Questions q\n        ${this.csvFirstIdJoin("s", "Subjects", "q.subId")}\n        ${this.csvFirstIdJoin("sys", "Systems", "q.sysId")}\n        WHERE `;
        if (o) {
            const c = t.questionIds.map(() => "?").join(",");
            const l = await engineQuery(r, `${i}q.id IN (${c})`, t.questionIds.map(e => Number(e)));
            return this.qbankRows(l).map(row => {
                const u = this.qbankNormalise(row);
                return this.adaptQuestion(u, e, row.subjectName, row.systemName);
            });
        }
        let s = `${i}1=1`;
        const d = t?.disciplines && t.disciplines.length > 0, p = t?.systems && t.systems.length > 0;
        const g = t?.disciplines && t.disciplines.length > 0 ? new Set(t.disciplines) : null, y = t?.systems && t.systems.length > 0 ? new Set(t.systems) : null;
        if (d) {
            const e2 = `SELECT id FROM Subjects WHERE name IN (${t.disciplines.map(() => "?").join(",")})`, s2 = await engineQuery(r, e2, t.disciplines);
            if (!s2.length || !s2[0].values.length) return [];
            n.push(this.buildCsvFieldCondition("q.subId", s2[0].values.map(e2 => e2[0])));
        }
        if (p) {
            const e2 = `SELECT id FROM Systems WHERE name IN (${t.systems.map(() => "?").join(",")})`, s2 = await engineQuery(r, e2, t.systems);
            if (!s2.length || !s2[0].values.length) return [];
            n.push(this.buildCsvFieldCondition("q.sysId", s2[0].values.map(e2 => e2[0])));
        }
        if (t?.topics && t.topics.length > 0) n.push(`q.title IN (${t.topics.map(() => "?").join(",")})`), a.push(...t.topics);
        // Difficulty buckets only make sense where the pass-rate pair exists.
        // Guarding on the column set is what lets the reader serve a bank that
        // ships one schema and a bank that ships another.
        if (cols.includes("pplTaken") && cols.includes("corrTaken") && t?.difficulty && t.difficulty.length > 0 && t.difficulty.length < 5) {
            const e2 = [];
            t.difficulty.forEach(t2 => {
                switch (t2) {
                  case 1:
                    e2.push("(q.pplTaken > 0 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.80)");
                    break;

                  case 2:
                    e2.push("(q.pplTaken > 0 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.60 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) < 0.80)");
                    break;

                  case 3:
                    e2.push("(q.pplTaken > 0 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.40 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) < 0.60)");
                    break;

                  case 4:
                    e2.push("(q.pplTaken > 0 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.25 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) < 0.40)");
                    break;

                  case 5:
                    e2.push("(q.pplTaken > 0 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) < 0.25)");
                }
            }), e2.length > 0 && n.push(`(${e2.join(" OR ")} OR q.pplTaken = 0)`);
        }
        cols.includes("mediaName") && cols.includes("otherMedias") && t?.imagesOnly && n.push("(\n        (q.mediaName IS NOT NULL AND TRIM(q.mediaName) != '')\n        OR (q.otherMedias IS NOT NULL AND TRIM(q.otherMedias) != '')\n        OR q.question LIKE '%<img %'\n      )");
        t?.contentSearch && (n.push("(q.question LIKE ? OR q.explanation LIKE ?)"), a.push(`%${t.contentSearch}%`, `%${t.contentSearch}%`));
        n.length > 0 && (s += " AND " + n.join(" AND ")), s += ` LIMIT ${t?.limit ?? 5e3} OFFSET ${t?.offset || 0}`;
        const c = await engineQuery(r, s, a);
        return this.qbankRows(c).map(row => {
            const u = this.qbankNormalise(row);
            let e2 = row.subjectName, o2 = row.systemName;
            return g && e2 && !g.has(e2) && (e2 = t.disciplines[0]), y && o2 && !y.has(o2) && (o2 = t.systems[0]),
            this.adaptQuestion(u, e, e2, o2);
        });
    }

    // The in-bank search: the questions whose text matches a term.
    //
    // A bank ships an FTS4 `Search` table with FOUR rows per question (the
    // title, the question, the explanation, and one per answer choice).
    // `db_search` returns those rows as they are - the same question comes
    // back up to four times, and its 200-row page covers a fraction of the
    // matches. `db_search_questions` groups them by question and reports the
    // real number of matches, so the UI can say "50 of 175" instead of
    // silently showing a page.
    async search(e, t, r = 50) {
        try {
            const s = await dbInvoke("db_search_questions", {
                dbId: resolveDbId(e.path),
                query: t,
                limit: r
            });
            const n = (s?.questions || []).map(e => ({
                id: e.id,
                title: null == e.title ? "" : String(e.title),
                snippet: this.extractSnippet(null == e.content ? "" : String(e.content), t),
                type: "question",
                relevance: 1
            }));
            // The number of matches in the whole bank - the array is one page
            // of them - and the id of every match, so a caller can select
            // them all without asking again. Both ride on the array so the
            // registry's `search` keeps returning an array (the shape the
            // library search returns).
            n.total = s?.total ?? n.length;
            n.ids = Array.isArray(s?.ids) ? s.ids : [];
            return n;
        } catch (l) {
            return Xe.error("[QuestionBankAdapter] Search error", {
                error: l,
                query: t
            }), [];
        }
    }

    async getDisciplines(e) {
        const t = this.cacheKey(e.id, "disciplines"), r = this.getCached(t);
        if (r) return r;
        const s = await engineLoad(e.path), a = await engineQuery(s, "SELECT id, name FROM Subjects ORDER BY name");
        if (!a.length) return [];
        const n = a[0].values.map(e => e[1]);
        return this.setCached(t, n), n;
    }

    async getSystems(e, t) {
        // ROADMAP §P2c item 2: one Rust command now (DISTINCT over the CSV
        // strings, the first-component split in Rust) — the JS body stays as
        // the fallback for a runtime whose command is missing.
        try {
            const r = t ? Array.isArray(t) ? t : [ t ] : [];
            const s = this.cacheKey(e.id, "systems", r.join(",") || "all"), a = this.getCached(s);
            if (a) return a;
            const n = await dbInvoke("qbank_systems", { dbId: resolveDbId(e.path), subjects: r });
            return this.setCached(s, n), n;
        } catch (o) {
            return Xe.warn("[QuestionBankAdapter] qbank_systems unavailable — falling back to the JS reader", { error: o, path: e.path }, "SessionServices"), this.getSystemsFallback(e, t);
        }
    }

    async getSystemsFallback(e, t) {
        const r = t ? Array.isArray(t) ? t : [ t ] : [], s = this.cacheKey(e.id, "systems", r.join(",") || "all"), a = this.getCached(s);
        if (a) return a;
        const n = await engineLoad(e.path);
        let resolvedSubIds = null;
        if (r.length > 0) {
            const subQ = `SELECT id FROM Subjects WHERE name IN (${r.map(() => "?").join(",")})`;
            const subRes = await engineQuery(n, subQ, r);
            if (!subRes.length || !subRes[0].values.length) return [];
            resolvedSubIds = new Set(subRes[0].values.map(e => String(e[0])));
        }
        const qRes = await engineQuery(n, resolvedSubIds ? "SELECT subId, sysId FROM Questions" : "SELECT sysId FROM Questions");
        const activeSysIds = new Set();
        for (const row of (qRes[0]?.values || [])) {
            if (resolvedSubIds) {
                const subId = row[0] != null ? String(row[0]) : '';
                const firstSub = subId.includes(',') ? subId.substring(0, subId.indexOf(',')) : subId;
                if (!resolvedSubIds.has(firstSub)) continue;
            }
            const sysVal = resolvedSubIds ? row[1] : row[0];
            const val = sysVal != null ? String(sysVal) : '';
            if (!val) continue;
            const firstSys = val.includes(',') ? val.substring(0, val.indexOf(',')) : val;
            if (firstSys) activeSysIds.add(firstSys);
        }
        if (activeSysIds.size === 0) return [];
        const sysAll = await engineQuery(n, "SELECT id, name FROM Systems ORDER BY name");
        const c = (sysAll[0]?.values || []).filter(row => activeSysIds.has(String(row[0]))).map(row => row[1]);
        return this.setCached(s, c), c;
    }

    async getTopics(e, t, r) {
        const s = t ? Array.isArray(t) ? t : [ t ] : [], a = r ? Array.isArray(r) ? r : [ r ] : [], n = this.cacheKey(e.id, "topics", `sys:${s.join(",")}|disc:${a.join(",")}` || "all"), o = this.getCached(n);
        if (o) return o;
        const i = await engineLoad(e.path);
        let c = "SELECT DISTINCT title FROM Questions WHERE title IS NOT NULL AND title != ''";
        const l = [];
        if (s.length > 0) {
            const e = `SELECT id FROM Systems WHERE name IN (${s.map(() => "?").join(",")})`, t = await engineQuery(i, e, s);
            if (!t.length || !t[0].values.length) return [];
            {
                const e = t[0].values.map(e => e[0]);
                l.push(this.buildCsvFieldCondition("sysId", e));
            }
        }
        if (a.length > 0) {
            const e = `SELECT id FROM Subjects WHERE name IN (${a.map(() => "?").join(",")})`, t = await engineQuery(i, e, a);
            if (!t.length || !t[0].values.length) return [];
            {
                const e = t[0].values.map(e => e[0]);
                l.push(this.buildCsvFieldCondition("subId", e));
            }
        }
        l.length > 0 && (c += " AND " + l.join(" AND ")), c += " ORDER BY title";
        const d = await engineQuery(i, c);
        if (!d.length || !d[0].values.length) return [];
        const u = d[0].values.map(e => e[0]);
        return this.setCached(n, u), u;
    }

    // Mandatory since Phase D: previously only the qbank class implemented this and
    // study-qbank/exam-qbank fell back to getQuestions().map(q => q.id) in the registry.
    // The body is vendor-agnostic (Questions/Subjects/Systems + this.buildCsvFieldCondition),
    // and both paths were verified to return identical sets for every filter shape,
    // so all three adapters now share this one implementation.

    async getQuestionIds(e, t) {
        const r = await engineLoad(e.path);
        const cols = await this.getColumns(e, "Questions");
        // Same guards as getQuestionsFallback: a filter whose columns are
        // missing must never reach the SQL. A bank without the column simply
        // has nothing behind that filter, so it matches nothing.
        if (!cols.includes("id")) {
            Xe.warn("[QuestionBankAdapter] Questions.id is missing - bank cannot be read", { path: e.path, cols }, "SessionServices");
            return [];
        }
        let s = "SELECT q.id FROM Questions q WHERE 1=1";
        const a = [], n = [];
        if (t?.disciplines && t.disciplines.length > 0) {
            if (!cols.includes("subId")) return [];
            const e = t.disciplines.map(() => "?").join(","), s = await engineQuery(r, `SELECT id FROM Subjects WHERE name IN (${e})`, t.disciplines);
            if (!s.length || !s[0].values.length) return [];
            {
                const e = s[0].values.map(e => e[0]);
                n.push(this.buildCsvFieldCondition("q.subId", e));
            }
        }
        if (t?.systems && t.systems.length > 0) {
            if (!cols.includes("sysId")) return [];
            const e = t.systems.map(() => "?").join(","), s = await engineQuery(r, `SELECT id FROM Systems WHERE name IN (${e})`, t.systems);
            if (!s.length || !s[0].values.length) return [];
            {
                const e = s[0].values.map(e => e[0]);
                n.push(this.buildCsvFieldCondition("q.sysId", e));
            }
        }
        if (t?.topics && t.topics.length > 0) {
            if (!cols.includes("title")) return [];
            n.push(`q.title IN (${t.topics.map(() => "?").join(",")})`), a.push(...t.topics);
        }
        if (cols.includes("pplTaken") && cols.includes("corrTaken") && t?.difficulty && t.difficulty.length > 0 && t.difficulty.length < 5) {
            const e = [];
            t.difficulty.forEach(t => {
                switch (t) {
                  case 1:
                    e.push("(q.pplTaken > 0 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.80)");
                    break;

                  case 2:
                    e.push("(q.pplTaken > 0 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.60 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) < 0.80)");
                    break;

                  case 3:
                    e.push("(q.pplTaken > 0 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.40 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) < 0.60)");
                    break;

                  case 4:
                    e.push("(q.pplTaken > 0 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.25 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) < 0.40)");
                    break;

                  case 5:
                    e.push("(q.pplTaken > 0 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) < 0.25)");
                }
            }), e.length > 0 && n.push(`(${e.join(" OR ")} OR q.pplTaken = 0)`);
        }
        cols.includes("mediaName") && cols.includes("otherMedias") && t?.imagesOnly && n.push("(\n        (q.mediaName IS NOT NULL AND TRIM(q.mediaName) != '')\n        OR (q.otherMedias IS NOT NULL AND TRIM(q.otherMedias) != '')\n        OR q.question LIKE '%<img %'\n      )"),
        n.length > 0 && (s += " AND " + n.join(" AND "));
        const o = await engineQuery(r, s, a);
        return o.length && o[0].values.length ? o[0].values.map(e => e[0]) : [];
    }
    // Shared metadata. The one genuinely per-bank difference - which media
    // columns count as image-bearing - lives here as data rather than as an
    // override. Measured: study-qbank has 0 mediaName and 414 otherMedias, so the
    // base rule alone would report no images at all for that bank. qbank and
    // exam-qbank count mediaName only.

    async getMetadata(config) {
        const t = await engineLoad(config.path);
        let total = 0, hasImages = false;
        try {
            const q = await engineQuery(t, "SELECT COUNT(*) as count FROM Questions");
            total = q[0]?.values[0]?.[0] || 0;
            // Include otherMedias only when the Questions table actually has it.
            const cols = await this.getColumns(config, "Questions"), countsOther = cols.includes("otherMedias");
            const sql = countsOther
                ? "SELECT COUNT(*) as count FROM Questions WHERE (mediaName IS NOT NULL AND mediaName != '') OR (otherMedias IS NOT NULL AND otherMedias != '')"
                : "SELECT COUNT(*) as count FROM Questions WHERE mediaName IS NOT NULL AND mediaName != ''";
            const r = await engineQuery(t, sql);
            hasImages = (r[0]?.values[0]?.[0] || 0) > 0;
        } catch (e) {}
        return {
            id: config.id,
            name: config.name,
            type: config.type,
            platform: config.platform,
            totalRecords: total,
            totalQuestions: total,
            hasImages,
            isLoaded: true
        };
    }

    // --- adopted from the registry (Phase F) ---
    // These ran raw SQL inside databaseRegistry, bypassing adapter dispatch
    // entirely, even though only question banks call them. They live here now
    // so the question-bank contract owns them. Bodies are unchanged apart from
    // taking `config` instead of a dbId; dbInvoke already lives in this module,
    // so the row-object shape is identical.

    async getQuestionCountsByCategory(e) {
        // ROADMAP §P2c item 2: two GROUP BYs in Rust, one IPC round trip.
        try {
            return await dbInvoke("qbank_category_counts", { dbId: resolveDbId(e.path) });
        } catch (t) {
            return Xe.warn("[QuestionBankAdapter] qbank_category_counts unavailable — falling back to the JS reader", { error: t, path: e.path }, "SessionServices"), this.getQuestionCountsByCategoryFallback(e);
        }
    }

    async getQuestionCountsByCategoryFallback(e) {

        const result = { bySubject: {}, bySystem: {} };
        try {
            const dbIdResolved = resolveDbId(e.path) || e.id;
            const [qRes, subjRes, sysRes] = await Promise.all([
                dbInvoke("db_query", { dbId: dbIdResolved, sql: "SELECT subId, sysId FROM Questions", params: [] }),
                dbInvoke("db_query", { dbId: dbIdResolved, sql: "SELECT id, name FROM Subjects", params: [] }),
                dbInvoke("db_query", { dbId: dbIdResolved, sql: "SELECT id, name FROM Systems", params: [] })
            ]);

            const subjMap = {};
            if (subjRes.length) {
                for (const row of subjRes) {
                    if (row.id != null && row.name) subjMap[String(row.id)] = row.name;
                }
            }
            const sysMap = {};
            if (sysRes.length) {
                for (const row of sysRes) {
                    if (row.id != null && row.name) sysMap[String(row.id)] = row.name;
                }
            }

            if (qRes.length) {
                for (const row of qRes) {
                    const subId = row.subId != null ? String(row.subId) : "";
                    const sysId = row.sysId != null ? String(row.sysId) : "";
                    if (subId) {
                        const firstSub = subId.includes(",") ? subId.split(",")[0] : subId;
                        const name = subjMap[firstSub];
                        if (name) result.bySubject[name] = (result.bySubject[name] || 0) + 1;
                    }
                    if (sysId) {
                        const firstSys = sysId.includes(",") ? sysId.split(",")[0] : sysId;
                        const name = sysMap[firstSys];
                        if (name) result.bySystem[name] = (result.bySystem[name] || 0) + 1;
                    }
                }
            }
        } catch (e) {
            Xe.warn("Failed to get question counts by category", { error: e }, "SessionServices");
        }
        return result;
    }

    async getQuestionCategoryMap(e) {
        // ROADMAP §P2c item 2: the per-question names come from the same CSV
        // first-id join the reader uses; the wrapper re-shapes the rows into
        // the Map the session screens iterate.
        try {
            const rows = await dbInvoke("qbank_category_map", { dbId: resolveDbId(e.path) });
            const result = new Map();
            for (const row of rows) result.set(String(row.id), { subject: row.subject ?? null, system: row.system ?? null });
            return result;
        } catch (t) {
            return Xe.warn("[QuestionBankAdapter] qbank_category_map unavailable — falling back to the JS reader", { error: t, path: e.path }, "SessionServices"), this.getQuestionCategoryMapFallback(e);
        }
    }

    async getQuestionCategoryMapFallback(e) {

        const result = new Map();
        try {
            const dbIdResolved = resolveDbId(e.path) || e.id;
            const [qRes, subjRes, sysRes] = await Promise.all([
                dbInvoke("db_query", { dbId: resolveDbId(e.path) || e.id, sql: "SELECT id, subId, sysId FROM Questions", params: [] }),
                dbInvoke("db_query", { dbId: resolveDbId(e.path) || e.id, sql: "SELECT id, name FROM Subjects", params: [] }),
                dbInvoke("db_query", { dbId: resolveDbId(e.path) || e.id, sql: "SELECT id, name FROM Systems", params: [] })
            ]);

            const subjMap = {};
            if (subjRes.length) {
                for (const row of subjRes) {
                    if (row.id != null && row.name) subjMap[String(row.id)] = row.name;
                }
            }
            const sysMap = {};
            if (sysRes.length) {
                for (const row of sysRes) {
                    if (row.id != null && row.name) sysMap[String(row.id)] = row.name;
                }
            }

            if (qRes.length) {
                for (const row of qRes) {
                    const qId = String(row.id);
                    const subId = row.subId != null ? String(row.subId) : "";
                    const sysId = row.sysId != null ? String(row.sysId) : "";
                    let subjectName = null, systemName = null;
                    if (subId) {
                        const firstSub = subId.includes(",") ? subId.split(",")[0] : subId;
                        subjectName = subjMap[firstSub] || null;
                    }
                    if (sysId) {
                        const firstSys = sysId.includes(",") ? sysId.split(",")[0] : sysId;
                        systemName = sysMap[firstSys] || null;
                    }
                    result.set(qId, { subject: subjectName, system: systemName });
                }
            }
        } catch (e) {
            Xe.warn("Failed to get question category map", { error: e }, "SessionServices");
        }
        return result;
    }}

// ---------------------------------------------------------------------------
// TextbookAdapter — textbook adapter
// ---------------------------------------------------------------------------
export class TextbookAdapter extends LibraryAdapter {
    constructor() {
        super();
    }
    async getMetadata(e) {
        const dbId = await engineLoad(e.path);
        const table = e.schema.tables.docs || "document";
        const countSql = `SELECT COUNT(*) as count FROM ${table}`;
        const countRes = await engineQuery(dbId, countSql);
        const a = countRes[0]?.values[0]?.[0] || 0;

        let n = a;
        if (e.schema.tables.chapters) {
            try {
                const chRes = await engineQuery(dbId, `SELECT COUNT(*) as count FROM ${e.schema.tables.chapters}`);
                n = chRes[0]?.values[0]?.[0] || 0;
            } catch {
                n = a;
            }
        }

        let o = false;
        if (e.schema.tables.media) {
            try {
                const mRes = await engineQuery(dbId, `SELECT COUNT(*) as count FROM ${e.schema.tables.media}`);
                o = (mRes[0]?.values[0]?.[0] || 0) > 0;
            } catch {
                o = false;
            }
        }

        return {
            id: e.id, name: e.name, type: e.type, platform: e.platform,
            totalRecords: a, totalChapters: n, hasImages: o, isLoaded: true
        };
    }
    async getTOC(e) {
        const t = await this.getTOCPage(e);
        return t.nodes;
    }
    async getTOCPage(e, t = null, r = 200) {
        const s = this.cacheKey(e.id, "toc-root-page", t == null ? "0" : String(t)), a = this.getCached(s);
        if (a) return a;
        if ("harrisons-internal-medicine" === e.id) {
            const parts = await this.getTextbookParts(e);
            const page = { nodes: parts, nextCursor: null };
            return this.setCached(s, page), page;
        }
        try {
            const a = await engineLoad(e.path), n = e.schema.tables.docs || "document", o = e.schema.columns.docs || {}, i = o.id || "id", l = o.title || "title";
            const g = Math.max(1, Math.min(500, r));
            const q = `\n        SELECT ${i}, ${l}\n        FROM ${n}\n        WHERE ${i} > ?\n        ORDER BY ${i}\n        LIMIT ${g}\n      `;
            const res = await engineQuery(a, q, [ t || 0 ]);
            const rows = res.length && res[0]?.values?.length ? res[0].values : [];
            const nodes = rows.map(row => ({
                id: row[0],
                name: row[1] || `Chapter ${row[0]}`,
                docId: String(row[0]),
                docKey: String(row[0]),
                parentId: 0,
                leaf: 1,
                kind: "article",
                hasChildren: !1,
                isExpanded: !1
            }));
            const nextCursor = rows.length >= g ? rows[rows.length - 1][0] : null;
            const page = { nodes, nextCursor };
            return this.setCached(s, page), page;
        } catch (s) {
            throw Xe.error("[TextbookAdapter] Error loading TOC page:", s), s;
        }
    }
    async getTextbookParts(e) {
        return [ {
            id: 1,
            name: "Part 1: The Profession of Medicine",
            docId: null,
            parentId: 0,
            leaf: 0,
            isExpanded: !1
        }, {
            id: 2,
            name: "Part 2: Cardinal Manifestations and Presentation of Diseases",
            docId: null,
            parentId: 0,
            leaf: 0,
            isExpanded: !1
        }, {
            id: 3,
            name: "Part 3: Pharmacology",
            docId: null,
            parentId: 0,
            leaf: 0,
            isExpanded: !1
        }, {
            id: 4,
            name: "Part 4: Oncology and Hematology",
            docId: null,
            parentId: 0,
            leaf: 0,
            isExpanded: !1
        }, {
            id: 5,
            name: "Part 5: Infectious Diseases",
            docId: null,
            parentId: 0,
            leaf: 0,
            isExpanded: !1
        }, {
            id: 6,
            name: "Part 6: Disorders of the Cardiovascular System",
            docId: null,
            parentId: 0,
            leaf: 0,
            isExpanded: !1
        }, {
            id: 7,
            name: "Part 7: Disorders of the Respiratory System",
            docId: null,
            parentId: 0,
            leaf: 0,
            isExpanded: !1
        }, {
            id: 8,
            name: "Part 8: Critical Care Medicine",
            docId: null,
            parentId: 0,
            leaf: 0,
            isExpanded: !1
        }, {
            id: 9,
            name: "Part 9: Disorders of the Kidney and Urinary Tract",
            docId: null,
            parentId: 0,
            leaf: 0,
            isExpanded: !1
        } ];
    }
    async getTOCPaginated(e, t = 0, r = 50) {
        const s = this.cacheKey(e.id, "toc-paginated", `${t}-${r}`), a = this.getCached(s);
        if (a) return a;
        try {
            const a = await engineLoad(e.path), n = e.schema.tables.docs || "document", o = e.schema.columns.docs || {}, i = o.id || "id", c = `\n        SELECT ${i}, ${o.title || "title"}\n        FROM ${n}\n        ORDER BY ${i}\n        LIMIT ${r} OFFSET ${t}\n      `, l = await engineQuery(a, c);
            if (!l.length || !l[0]?.values?.length) return [];
            const d = l[0].values.map(e => ({
                id: e[0],
                name: e[1] || `Chapter ${e[0]}`,
                docId: String(e[0]),
                parentId: 0,
                leaf: 1,
                isExpanded: !1
            }));
            return this.setCached(s, d), d;
        } catch (n) {
            return Xe.error("[TextbookAdapter] Error loading paginated TOC:", n), [];
        }
    }
    async getTotalChapterCount(e) {
        const t = this.cacheKey(e.id, "total-chapters"), r = this.getCached(t);
        if (void 0 !== r) return r;
        try {
            const r = await engineLoad(e.path), s = `SELECT COUNT(*) as count FROM ${e.schema.tables.docs || "document"}`, a = await engineQuery(r, s), n = a[0]?.values[0]?.[0] || 0;
            return this.setCached(t, n), n;
        } catch (s) {
            return Xe.error("[TextbookAdapter] Error getting chapter count:", s), 0;
        }
    }
    async searchTOC(e, t, r = 0) {
        const q = String(t || "").trim().toLowerCase();
        if (!q) return [];
        if ("harrisons-internal-medicine" === e.id) {
            const parts = await this.getTextbookParts(e);
            return parts.filter(p => String(p.name || "").toLowerCase().includes(q));
        }
        try {
            const a = await engineLoad(e.path), n = e.schema.tables.docs || "document", o = e.schema.columns.docs || {}, i = o.id || "id", l = o.title || "title";
            const limit = Math.max(1, Math.min(200, 50 + (Number(r) || 0)));
            const sql = `
        SELECT ${i}, ${l}
        FROM ${n}
        WHERE LOWER(${l}) LIKE ?
        ORDER BY ${i}
        LIMIT ${limit}
      `;
            const res = await engineQuery(a, sql, [ `%${q}%` ]);
            if (!res.length || !res[0]?.values?.length) return [];
            return res[0].values.map(row => ({
                id: row[0],
                name: row[1] || `Chapter ${row[0]}`,
                docId: String(row[0]),
                docKey: String(row[0]),
                parentId: 0,
                leaf: 1,
                kind: "article",
                hasChildren: !1,
                isExpanded: !1
            }));
        } catch (s) {
            return Xe.error("[TextbookAdapter] Error searching TOC:", s), [];
        }
    }
    async getTOCChildren(e, t) {
        if ("harrisons-internal-medicine" !== e.id) return [];
        const r = this.cacheKey(e.id, "toc-children", t), s = this.getCached(r);
        if (s) return s;
        try {
            const s = await engineLoad(e.path), a = e.schema.tables.docs || "document", n = e.schema.columns.docs || {}, o = n.id || "id", i = n.title || "title", c = await this.getChaptersForPart(s, a, o, i, Number(t));
            return this.setCached(r, c), c;
        } catch (a) {
            return Xe.error("[TextbookAdapter] Error loading TOC children:", a), [];
        }
    }
    async getChaptersForPart(e, t, r, s, a) {
        const n = {
            1: {
                start: 1,
                end: 13
            },
            2: {
                start: 14,
                end: 126
            },
            3: {
                start: 127,
                end: 135
            },
            4: {
                start: 136,
                end: 163
            },
            5: {
                start: 164,
                end: 244
            },
            6: {
                start: 245,
                end: 310
            },
            7: {
                start: 311,
                end: 337
            },
            8: {
                start: 338,
                end: 349
            },
            9: {
                start: 350,
                end: 378
            }
        }[a];
        if (!n) return [];
        const o = `\n      SELECT ${r}, ${s}\n      FROM ${t}\n      ORDER BY ${r}\n    `, i = await engineQuery(e, o);
        if (!i.length || !i[0]?.values?.length) return [];
        const c = [];
        for (const l of i[0].values) {
            const e = l[0], t = l[1], r = t.match(/^Chapter (\d+):/i);
            if (r) {
                const s = parseInt(r[1], 10);
                s >= n.start && s <= n.end && c.push({
                    id: e,
                    name: t,
                    docId: String(e),
                    parentId: a,
                    leaf: 1,
                    isExpanded: !1,
                    chapterNum: s
                });
            }
        }
        return c.sort((e, t) => e.chapterNum - t.chapterNum), c.map(({chapterNum: e, ...t}) => t);
    }
    async getDocument(e, t) {
        const r = this.cacheKey(e.id, "doc", t, "v3"), s = this.getCached(r);
        if (s) return s;
        try {
            const s = await engineLoad(e.path), a = e.schema.tables.docs || "document", n = e.schema.tables.fields || "field", o = e.schema.columns.docs || {}, i = e.schema.columns.fields || {}, c = o.id || "id", l = o.title || "title", d = i.documentId || "document_id", u = i.fieldType || "fieldtype_id", m = i.content || "content";
            Xe.info("[TextbookAdapter] Column mappings:", {
                docIdCol: c,
                titleCol: l,
                fieldDocIdCol: d,
                fieldTypeCol: u,
                fieldDataCol: m,
                fieldsTable: n
            });
            const h = `\n        SELECT ${c}, ${l}\n        FROM ${a}\n        WHERE ${c} = ?\n      `, p = await engineQuery(s, h, [ t ]);
            if (!p.length || !p[0].values.length) return Xe.warn("[TextbookAdapter] Document not found:", t),
            null;
            const g = p[0].values[0][1], f = e.schema.fieldTypes || {
                mainContent: 885,
                resources: 882,
                relatedContent: 883
            }, y = `\n        SELECT ${m}\n        FROM ${n}\n        WHERE ${d} = ?\n        AND ${u} = ${f.mainContent}\n        LIMIT 1\n      `;
            Xe.info("[TextbookAdapter] Content query:", y), Xe.info("[TextbookAdapter] Query params:", {
                docId: t,
                mainContentType: f.mainContent
            });
            const w = await engineQuery(s, y, [ t ]);
            let v = "";
            w.length && w[0].values.length && (v = w[0].values[0][0]);
            const b = {
                id: "number" == typeof t ? t : parseInt(t),
                title: g,
                content: v
            };
            return this.setCached(r, b), b;
        } catch (a) {
            return Xe.error("[TextbookAdapter] Error loading document:", a), null;
        }
    }
    async search(e, t, r = 50) {
        try {
            const s = await engineLoad(e.path), a = e.schema.tables.docs || "document", n = e.schema.tables.fields || "field", o = e.schema.columns.docs || {}, i = e.schema.columns.fields || {}, c = o.id || "id", l = o.title || "title", d = i.documentId || "document_id", u = i.content || "data", m = i.fieldType || "indextype_id", h = `\n        SELECT DISTINCT d.${c}, d.${l}\n        FROM ${a} d\n        LEFT JOIN ${n} f ON d.${c} = f.${d}\n        WHERE (d.${l} LIKE ? OR f.${u} LIKE ?)\n        AND (f.${m} = ${(e.schema.fieldTypes || {
                mainContent: 885
            }).mainContent} OR f.${m} IS NULL)\n        LIMIT ?\n      `, p = `%${t}%`, g = await engineQuery(s, h, [ p, p, r ]);
            return g.length ? g[0].values.map(e => ({
                id: e[0],
                title: e[1],
                snippet: "",
                type: "document",
                relevance: 1
            })) : [];
        } catch (s) {
            return Xe.error("[TextbookAdapter] Search error:", s), [];
        }
    }
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// ArticleDatabaseAdapter — Article database adapter
// ---------------------------------------------------------------------------
export class ArticleDatabaseAdapter extends LibraryAdapter {
    constructor() {
        super();
        this.articleCache = new Map();
        this.maxArticleCache = 8;
        this.articleCacheTTL = 30 * 60 * 1000;
        this.currentDocId = null;
    }
    evictOldestArticle() {
        let oldestKey = null, oldestTime = Infinity;
        for (const [key, entry] of this.articleCache) {
            if (entry.timestamp < oldestTime) {
                oldestTime = entry.timestamp;
                oldestKey = key;
            }
        }
        if (oldestKey) this.articleCache.delete(oldestKey);
    }
    // The cache lives on the one adapter every library shares, so a doc id
    // alone is not a key: two libraries both number their documents from 1,
    // and the old key served library A's article inside library B for 30 min.
    // Namespacing by config id keeps them apart; a caller without an id
    // (older call sites) still gets the bare doc id key.
    articleCacheKey(configId, docId) {
        return configId ? `${configId}:${docId}` : `${docId}`;
    }
    cacheArticle(configId, docId, article) {
        if (this.articleCache.size >= this.maxArticleCache) this.evictOldestArticle();
        this.articleCache.set(this.articleCacheKey(configId, docId), { article, timestamp: Date.now() });
    }
    getCachedArticle(configId, docId) {
        const key = this.articleCacheKey(configId, docId), entry = this.articleCache.get(key);
        if (!entry) return null;
        if (Date.now() - entry.timestamp > this.articleCacheTTL) {
            this.articleCache.delete(key);
            return null;
        }
        return entry.article;
    }
    // Drop only the entries of one library - callers pass config.id.
    clearArticleCache(configId) {
        if (configId) {
            const prefix = `${configId}:`;
            for (const key of [ ...this.articleCache.keys() ]) key.startsWith(prefix) && this.articleCache.delete(key);
        } else this.articleCache.clear();
        this.currentDocId = null;
    }
    async getMetadata(e) {
        const t = await engineLoad(e.path), r = `SELECT COUNT(*) as count FROM ${e.schema.tables.docs || "Docs"}`, s = await engineQuery(t, r), a = s[0]?.values[0]?.[0] || 0, n = `SELECT COUNT(*) as count FROM ${e.schema.tables.toc || "TOC"}`, o = await engineQuery(t, n), i = o[0]?.values[0]?.[0] || 0;
        let c = !1;
        if (e.schema.tables.images) {
            const r = `SELECT COUNT(*) as count FROM ${e.schema.tables.images}`;
            try {
                const e = await engineQuery(t, r);
                c = (e[0]?.values[0]?.[0] || 0) > 0;
            } catch {
                c = !1;
            }
        }
        return {
            id: e.id,
            name: e.name,
            type: e.type,
            platform: e.platform,
            totalRecords: a,
            totalChapters: i,
            hasImages: c,
            isLoaded: !0
        };
    }
    /**
     * The normalized-TOC index for a library: which rows are branches, which
     * names resolve to a document, and which columns really exist.
     *
     * Built once per open database by the Rust `db_toc_index` command and
     * cached here. The reader must never infer any of this from `leaf` or from
     * a publisher name — see docs/.../2026-11-16-publisher-neutral-reader-plan.md §2.3.
     */
    async getTocIndex(e) {
        const key = this.cacheKey(e.id, "toc-index"), cached = this.getCached(key);
        if (cached) return cached;
        const dbId = await engineLoad(e.path);
        const raw = await dbInvoke("db_toc_index", { dbId });
        const index = normalizeTocIndex(raw);
        return this.setCached(key, index), index;
    }
    /**
     * Which real column plays each TOC role.
     *
     * The role names are ours; the column names belong to the library. Resolve
     * them from the probed column list first, then from the configured schema,
     * then from the historical default - so a library whose columns are named
     * differently still reads, without any publisher table in the code.
     */
    tocColumnMap(e, index) {
        const schemaCols = (e.schema && e.schema.columns && e.schema.columns.toc) || {};
        const real = index && Array.isArray(index.tocColumns) ? index.tocColumns : [];
        const pick = (role, fallback) => {
            const wanted = [schemaCols[role], role].filter(Boolean).map(String);
            const hit = real.find(col => wanted.some(w => String(col).toLowerCase() === w.toLowerCase()));
            return hit || schemaCols[role] || fallback;
        };
        const exact = name => real.find(col => String(col).toLowerCase() === name) || null;
        return {
            id: pick("id", "id"),
            name: pick("name", "name"),
            docId: pick("docId", "docId"),
            parentId: pick("parentId", "parentId"),
            leaf: pick("leaf", "leaf"),
            section: exact("section"),
            audience: exact("audience"),
        };
    }
    /**
     * The root of the table of contents.
     *
     * A library can have tens of thousands of top level entries: article-parts
     * has 20 676 - 28 categories and 20 648 articles. The categories are
     * the navigation and are always returned in full; the articles are
     * paged with a keyset cursor over the id.
     *
     * A category is a row without a document (docId is null or 0). The
     * `leaf` column cannot be used for this: the study-qbank and qbank
     * libraries mark their categories as leaf=1.
     */
    async getTOCPage(e, t = null, r = 200) {
        const s = this.cacheKey(e.id, "toc-root-page", t || 0), a = this.getCached(s);
        if (a) return a;
        try {
            const index = await this.getTocIndex(e);
            const cols = this.tocColumnMap(e, index);
            const n = await engineLoad(e.path), o = e.schema.tables.toc || "TOC", c = cols.id, l = cols.name, d = cols.docId, u = cols.parentId, h = cols.leaf;
            const m = cols.section;
            const f = `${c}, ${l}, ${d}, ${u}, ${h}${m ? `, ${m}` : ""}${cols.audience ? `, ${cols.audience}` : ""}`;
            const g = Math.max(1, Math.min(500, r));
            // The categories are only sent with the first page - a later page
            // continues the article list, so the caller can append it.
            const b = null === t ? await engineQuery(n, `
        SELECT ${f}
        FROM ${o}
        WHERE ${u} = 0
          AND (${d} IS NULL OR ${d} = 0)
        ORDER BY ${c}
      `) : null;
            const v = b && b.length ? b[0].values : [];
            // The articles are paged with a keyset cursor: WHERE id > ? is an
            // index seek, WHERE ... OFFSET n is a scan.
            const y = await engineQuery(n, `
        SELECT ${f}
        FROM ${o}
        WHERE ${u} = 0
          AND ${d} IS NOT NULL AND ${d} <> 0
          AND ${c} > ?
        ORDER BY ${c}
        LIMIT ${g}
      `, [ t || 0 ]);
            const x = y.length ? y[0].values : [];
            const e2 = this.mapTOCRows(e, v.concat(x), index);
            // The cursor is the last id of the page; null when the page was
            // short, which means the end of the level.
            const n2 = x.length >= g ? x[x.length - 1][0] : null;
            return this.setCached(s, {
                nodes: e2,
                nextCursor: n2
            }), {
                nodes: e2,
                nextCursor: n2
            };
        } catch (s) {
            throw Xe.error("Error loading TOC", {
                error: s,
                config: e
            }), s;
        }
    }
    async getTOC(e) {
        const t = await this.getTOCPage(e);
        return t.nodes;
    }
    /**
     * The children of one table-of-contents node.
     *
     * The old query stopped at 200 rows. The widest node that is not the
     * root holds 673 children (article-parts), so the cap was hiding 46 223
     * entries across 304 nodes for no reason - a level is at most a few
     * hundred rows. The cap is kept as a guard against a pathological
     * database, not as a page size.
     */
    async getTOCChildren(e, t) {
        const s = this.cacheKey(e.id, "toc-children", t), a = this.getCached(s);
        if (a) return a;
        const index = await this.getTocIndex(e);
        const cols = this.tocColumnMap(e, index);
        const n = await engineLoad(e.path), o = e.schema.tables.toc || "TOC", c = cols.id, l = cols.name, d = cols.docId, u = cols.parentId, h = cols.leaf;
        const m = cols.section;
        const g = `
      SELECT ${c}, ${l}, ${d}, ${u}, ${h}
      ${m ? `, ${m}` : ""}
      ${cols.audience ? `, ${cols.audience}` : ""}
      FROM ${o}
      WHERE ${u} = ?
      ORDER BY ${c}
      LIMIT 5000
    `, f = await engineQuery(n, g, [ t ]);
        if (!f.length) return [];
        const y = this.mapTOCRows(e, f[0].values, index);
        return this.setCached(s, y), y;
    }
    /**
     * Map raw table-of-contents rows to the node shape the readers expect.
     *
     * Column order is fixed by the SELECT above. The row's ROLE is derived by
     * toc-classify.js from the database index - never from `leaf` (which means
     * the opposite thing in different libraries) and never from a publisher
     * name. `docId` is kept as the raw stored value for compatibility; `docKey`
     * is the id of the document the row actually opens.
     */
    mapTOCRows(e, t, index) {
        const raw = t.map(row => ({
            id: row[0],
            name: row[1],
            docId: row[2],
            parentId: null !== row[3] && "NULL" !== row[3] ? row[3] : null,
            leaf: row[4],
            section: index && index.hasSectionColumn ? row[5] : undefined,
            audience: index && index.hasAudienceColumn ? row[index.hasSectionColumn ? 6 : 5] : undefined,
            isExpanded: !1
        }));
        return classifyTocRows(raw, index).map(node => ({
            ...node,
            // Keep the historical shape: blank/zero ids become null, the rest a string.
            docId: null == node.docId || "NULL" === node.docId || "" === node.docId || 0 === Number(node.docId) ? null : String(node.docId)
        }));
    }
    /**
     * Search the table of contents.
     *
     * The name is searched through the FTS index in Rust (toc_fts over
     * TOC(name)) and ranked by bm25, so a search finds every entry of a
     * 197 192 row table of contents instead of the first 200 in id order.
     */
    async searchTOC(e, t, r = 0) {
        const s = this.cacheKey(e.id, "toc-search", `${t}-${r}`), a = this.getCached(s);
        if (a) return a;
        const index = await this.getTocIndex(e);
        const cols = this.tocColumnMap(e, index);
        try {
            const n = await dbInvoke("db_toc_search", {
                dbId: resolveDbId(e.path),
                query: t,
                limit: 200,
                offset: r
            });
            if (!Array.isArray(n)) throw new Error("db_toc_search returned no rows array");
            const o = this.mapTOCRows(e, n.map(row => {
                const arr = [ row.id, row.name, row.docId, row.parentId, row.leaf ];
                if (cols.section) arr.push(row.section);
                if (cols.audience) arr.push(row.audience);
                return arr;
            }), index);
            return this.setCached(s, o), o;
        } catch (l) {
            // The FTS path is unavailable (no TOC table, or the index could
            // not be built) - fall back to a LIKE scan.
            const i = await engineLoad(e.path), c = e.schema.tables.toc || "TOC", b = `
      SELECT ${cols.id}, ${cols.name}, ${cols.docId}, ${cols.parentId}, ${cols.leaf}
      ${cols.section ? `, ${cols.section}` : ""}
      ${cols.audience ? `, ${cols.audience}` : ""}
      FROM ${c}
      WHERE ${cols.name} LIKE ?
      ORDER BY ${cols.id}
      LIMIT 200 OFFSET ${r}
    `, v = await engineQuery(i, b, [`%${t}%`]);
            if (!v.length) return [];
            const w = this.mapTOCRows(e, v[0].values, index);
            return this.setCached(s, w), w;
        }
    }
    async getDocument(e, t) {
        const cached = this.getCachedArticle(e?.id, t);
        if (cached) return cached;
        const r = await engineLoad(e.path), s = e.schema.tables.docs || "Docs", a = e.schema.columns.docs || {}, n = a.id || "id", o = a.title || "title", i = a.content || "doc", c = a.path, l = `\n      SELECT ${n}, ${o}, ${i}\n      ${c ? `, ${c}` : ""}\n      FROM ${s}\n      WHERE ${n} = ?\n      LIMIT 1\n    `, d = await engineQuery(r, l, [ t ]);
        let result = null;
        if (!d.length || !d[0].values.length) {
            const a = e.schema.tables.toc || "TOC", l = e.schema.columns.toc || {}, d = l.name || "name", u = `\n        SELECT d.${n}, d.${o}, d.${i}\n        ${c ? `, d.${c}` : ""}\n        FROM ${s} d\n        INNER JOIN ${a} t ON t.${l.docId || "docId"} = ?\n        WHERE d.${o} = t.${d}\n        LIMIT 1\n      `, m = await engineQuery(r, u, [ t ]);
            if (m.length && m[0].values.length) {
                Xe.info("Resolved document via TOC title fallback", {
                    originalDocId: t,
                    resolvedId: m[0].values[0][0]
                });
                const r = m[0].values[0];
                let s = String(r[2]);
                if (!this.isCompressedContent(s)) {
                    s = this.processHtmlContent(s, e);
                    result = {
                        id: "number" == typeof r[0] ? r[0] : parseInt(String(r[0])) || 0,
                        title: String(r[1]),
                        content: String(r[2]),
                        htmlContent: s,
                        path: c ? String(r[3]) : void 0
                    };
                }
            }
            if (!result) {
                try {
                    const a = await engineQuery(r, "SELECT new_id FROM DocIdMap WHERE old_id = ? LIMIT 1", [ t ]);
                    if (a.length && a[0].values.length) {
                        const l = a[0].values[0][0], d = await engineQuery(r, `SELECT ${n}, ${o}, ${i} ${c ? `, ${c}` : ""} FROM ${s} WHERE ${n} = ? LIMIT 1`, [ l ]);
                        if (d.length && d[0].values.length) {
                            Xe.info("Resolved document via DocIdMap", {
                                originalDocId: t,
                                newDocId: l
                            });
                            const r = d[0].values[0];
                            let s = String(r[2]);
                            if (!this.isCompressedContent(s)) {
                                s = this.processHtmlContent(s, e);
                                result = {
                                    id: "number" == typeof r[0] ? r[0] : parseInt(String(r[0])) || 0,
                                    title: String(r[1]),
                                    content: String(r[2]),
                                    htmlContent: s,
                                    path: c ? String(r[3]) : void 0
                                };
                            }
                        }
                    }
                } catch {}
            }
        } else {
            const u = d[0].values[0];
            let m = String(u[2]);
            if (this.isCompressedContent(m)) {
                Xe.warn("Document appears to be compressed but no HTML file found", { docId: t });
            } else {
                m = this.processHtmlContent(m, e);
                result = {
                    id: "number" == typeof u[0] ? u[0] : parseInt(String(u[0])) || 0,
                    title: String(u[1]),
                    content: String(u[2]),
                    htmlContent: m,
                    path: c ? String(u[3]) : void 0
                };
            }
        }
        if (!result) result = await this.getDocumentFromHtmlFile(e, t);
        if (result) this.cacheArticle(e?.id, t, result);
        return result;
    }
    async getGraphic(e, t) {
        const r = await this.getDocument(e, t);
        return r ? {
            id: Number(r.id),
            title: r.title,
            content: r.htmlContent || r.content
        } : null;
    }
    async getExternalGraphic(e, t) {
        try {
            const r = e.schema.tables.graphics || "Graphics", s = await engineLoad(e.path), a = `SELECT id, title, imageHtml, base64Image FROM ${r} WHERE id = ? LIMIT 1`, n = await engineQuery(s, a, [ Number(t) ]);
            if (!n || 0 === n.length || !n[0].values || 0 === n[0].values.length) return null;
            const o = n[0].values[0];
            return {
                id: Number(o[0]),
                title: String(o[1] ?? ""),
                imageHtml: o[2] ? String(o[2]) : null,
                base64Image: o[3] ? String(o[3]) : null
            };
        } catch (r) {
            return Xe.error("[ArticleDatabaseAdapter] getExternalGraphic error", { error: r, graphicId: t }, "SessionServices"), null;
        }
    }
    async getDocumentFromHtmlFile(e, t) {
        try {
            const r = await engineLoad(e.path), s = e.schema.tables.docs || "Docs", a = e.schema.columns.docs || {}, n = a.id || "id", o = a.title || "title", i = a.content || "doc", c = `\n        SELECT ${n}, ${o}, ${i}, ${a.path || "path"}\n        FROM ${s}\n        WHERE ${n} = ?\n        LIMIT 1\n      `, l = await engineQuery(r, c, [ t ]);
            if (!l.length || !l[0].values.length) {
                const a = e.schema.tables.toc || "TOC", c = e.schema.columns.toc || {}, l = c.name || "name", d = `\n          SELECT d.${n}, d.${o}, d.${i}\n          FROM ${s} d\n          INNER JOIN ${a} t ON t.${c.docId || "docId"} = ?\n          WHERE d.${o} = t.${l}\n          LIMIT 1\n        `, u = await engineQuery(r, d, [ t ]);
                if (u.length && u[0].values.length) {
                    Xe.info("Resolved document via TOC title fallback (file)", {
                        originalDocId: t,
                        resolvedId: u[0].values[0][0]
                    });
                    const r = u[0].values[0], s = String(r[1]), a = String(r[2]);
                    if (a && !this.isCompressedContent(a)) {
                        const t = this.processHtmlContent(a, e);
                        return {
                            id: "number" == typeof r[0] ? r[0] : parseInt(String(r[0])) || 0,
                            title: s,
                            content: t,
                            htmlContent: t
                        };
                    }
                }
                try {
                    const a = await engineQuery(r, "SELECT new_id FROM DocIdMap WHERE old_id = ? LIMIT 1", [ t ]);
                    if (a.length && a[0].values.length) {
                        const c = a[0].values[0][0], l = await engineQuery(r, `SELECT ${n}, ${o}, ${i} FROM ${s} WHERE ${n} = ? LIMIT 1`, [ c ]);
                        if (l.length && l[0].values.length) {
                            Xe.info("Resolved document via DocIdMap (file)", {
                                originalDocId: t,
                                newDocId: c
                            });
                            const r = l[0].values[0], s = String(r[2]);
                            if (s && !this.isCompressedContent(s)) {
                                const t = this.processHtmlContent(s, e);
                                return {
                                    id: "number" == typeof r[0] ? r[0] : parseInt(String(r[0])) || 0,
                                    title: String(r[1]),
                                    content: t,
                                    htmlContent: t
                                };
                            }
                        }
                    }
                } catch {}
                return Xe.error("Document not found in database for file fallback", {
                    docId: t
                }), null;
            }
            const d = l[0].values[0], u = String(d[1]), m = String(d[2]), h = d[3] ? String(d[3]) : void 0;
            if (m && !this.isCompressedContent(m)) {
                const r = this.processHtmlContent(m, e);
                return Xe.info("Loaded document from database doc column", {
                    docId: t
                }), {
                    id: "number" == typeof d[0] ? d[0] : parseInt(String(d[0])) || 0,
                    title: u,
                    content: r,
                    htmlContent: r,
                    path: h
                };
            }
            const p = `doc_${t}_${u.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "")}.html`, g = `${e.path.substring(0, e.path.lastIndexOf("/"))}/base/${p}`;
            try {
                const r = await fetch(g);
                if (r.ok) {
                    let s = await r.text();
                    return s = this.processHtmlContent(s, e), Xe.info("Loaded document from HTML file", {
                        docId: t
                    }), {
                        id: "number" == typeof d[0] ? d[0] : parseInt(String(d[0])) || 0,
                        title: u,
                        content: s,
                        htmlContent: s,
                        path: g
                    };
                }
            } catch {}
            return Xe.error("No readable content found for file fallback", {
                docId: t
            }), null;
        } catch (r) {
            return Xe.error("Failed to load document from file fallback", {
                docId: t,
                error: r
            }), null;
        }
    }
    isCompressedContent(e) {
        const t = e.substring(0, 200), r = /<[a-z][\s\S]*>/i.test(t);
        return /^[A-Za-z0-9+/=]{100,}$/.test(t.replace(/\s/g, "")) && !r;
    }
    processHtmlContent(e, t) {
        if (!e) return "";
        const r = t.path.startsWith("local:") ? t.path : t.path.substring(0, t.path.lastIndexOf("/"));
        e = e.replace(/&#(\d+);/g, (e, t) => String.fromCharCode(parseInt(t)));
        // Both branches below are `src` rewrites (up to five full-document scans)
        // and two `<img ... width/height>` strips. A document with no `src` and no
        // `<img>` - article-parts articles carry neither - paid all of them for nothing.
        // Tested on the document, so an image-carrying library is unaffected.
        const hasSrc = e.includes("src="), hasImg = /<img/i.test(e);
        // Asset rewrites are pattern-driven (keyed off src shapes found in the
        // content), not publisher-branched, so any schema-matching library's
        // assets resolve without naming a publisher in code. The `media/` path
        // maps to the declared media dir when provided (manifest assets.mediaDir).
        const assets = t?.manifest?.reader?.assets || t?.manifest?.assets || {};
        const mediaDir = ("string" == typeof assets.mediaDir && assets.mediaDir) || "media";
        let s = [ {
            regex: /src=["']\.\.\/Images\/([^"']+)["']/gi,
            replacement: `src="${r}/Images/$1" loading="lazy" decoding="async"`
        }, {
            regex: /src=["']Images\/([^"']+)["']/gi,
            replacement: `src="${r}/Images/$1" loading="lazy" decoding="async"`
        }, {
            regex: /src=["'](3-s2\.0-B[^"']+?)["']/gi,
            replacement: `src="${r}/base/$1" loading="lazy" decoding="async"`
        }, {
            regex: /src=["'](B\d{8}[^"']*?)["']/gi,
            replacement: (e, t) => {
                const s = t.split("?")[0].replace(/>$/, "").trim();
                return `src="${r}/base/${s}" loading="lazy" decoding="async"`;
            }
        }, {
            regex: /src=["']media\/([^"']+)["']/gi,
            replacement: `src="${r}/${mediaDir}/$1" loading="lazy" decoding="async"`
        }, {
            regex: /src=["']base\/([^"']+)["']/gi,
            replacement: `src="${r}/base/$1" loading="lazy" decoding="async"`
        }, {
            regex: /src=["']\.\.\/base\/([^"']+)["']/gi,
            replacement: `src="${r}/base/$1" loading="lazy" decoding="async"`
        }, {
            regex: /src=["'](?!http|\/|\.\.\/ |data:|loading)([^"'/\\]+\.[^"']+)["']/gi,
            replacement: `src="${r}/base/$1" loading="lazy" decoding="async"`
        } ];
        hasSrc && s.forEach(({regex: t, replacement: r}) => {
            e = e.replace(t, r);
        }), e = e.replace(/onclick=["'][^"']*print_area[^"']*["']/gi, "").replace(/onclick=["'][^"']*preview_print_area[^"']*["']/gi, ""), hasImg && (e = e.replace(/<img([^>]*)width=["'][^"']*["']([^>]*)>/gi, "<img$1$2>").replace(/<img([^>]*)height=["'][^"']*["']([^>]*)>/gi, "<img$1$2>")), e = e.replace(/style="color:\s*#[0-9a-fA-F]{3,6};?"/gi, "").replace(/style="background-color:\s*#[0-9a-fA-F]{3,6};?"/gi, "");
        return e.replace(/(<a\b[^>]*)href=["'](\d+)["']([^>]*>)/gi, '$1href="#" data-graphic-doc-id="$2"$3');
    }
    async search(e, t, r = 20) {
        // The strategy is picked in Rust: a shipped FTS Search table, a
        // plain Search table, or the FTS index over Docs. The renderer used
        // to hardcode "WHERE content MATCH ?" against the table named by the
        // schema, which silently returned nothing for a library without an
        // FTS Search table (study-qbank-library) or with a plain one (article-parts).
        try {
            const s = await dbInvoke("db_search", {
                dbId: resolveDbId(e.path),
                query: t,
                limit: r
            });
            return (s || []).map(e => ({
                id: e.id,
                title: null == e.title ? "" : String(e.title),
                snippet: this.extractSnippet(null == e.content ? "" : String(e.content), t),
                type: "document",
                relevance: 1
            }));
        } catch (l) {
            return Xe.error("Search error", {
                error: l,
                query: t
            }), [];
        }
    }
    async findTocEntryByDocPath(e, t) {
        try {
            const r = await engineLoad(e.path), s = e.schema.tables.toc || "TOC", a = e.schema.tables.docs || "Docs", n = await engineQuery(r, `SELECT d.id FROM "${s}" t\n         INNER JOIN "${a}" d ON t.docId = d.id\n         WHERE d.path LIKE ?\n         LIMIT 1`, [ `%${t}%` ]);
            return n.length && n[0].values.length ? String(n[0].values[0][0]) : null;
        } catch (r) {
            return Xe.warn("ArticleDatabaseAdapter.findTocEntryByDocPath error", {
                error: r,
                docPath: t
            }), null;
        }
    }
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
// decodeHtmlEntities is implemented in html-utils.js and re-exported here
// because index.js has always imported it from session-services.
export { decodeHtmlEntities };

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
function markQbankHtmlTableLinks(html) {
    if (!html || "string" != typeof html) return html || "";
    return html.replace(/<a\b([^>]*?)\bhref\s*=\s*(["'])([^"']+\.html?)\2([^>]*)>/gi, (whole, before, q, href, after) => {
        const lower = String(href || "").toLowerCase();
        if (/^(https?:\/\/|\/\/|mailto:|tel:|javascript:|data:|blob:|#)/i.test(lower)) return whole;
        const file = String(href).split("/").pop() || "";
        if (!file || !/\.html?$/i.test(file)) return whole;
        if (/data-qbank-html-table/i.test(whole)) return whole;
        return `<a${before} data-qbank-html-table="${file}" href=${q}${href}${q}${after}>`;
    });
}

export function processQbankHtml(e, t) {
    if (!e) return "";
    const rewritten = !t || t.startsWith("local:") || "" === t ? e : e.replace(/src=["']([^"']+)["']/g, (e, r) => r.startsWith("http://") || r.startsWith("https://") || r.startsWith("blob:") || r.startsWith("/databases/") ? e : r.startsWith("/") ? `src="${r}"` : `src="${t.startsWith("/databases/") ? t : `/databases${t}`}/media/${r}"`);
    return markQbankHtmlTableLinks(rewritten);
}

// The Show-Hint strip the session-record builds chain after
// processQbankHtml (qbank.js `.replace(button).replace(div)`).
export function stripHintControls(e) {
    return e ? e.replace(/<button[^>]*onclick="var x = document\.getElementById\('hintdiv'\);[^"]*"[^>]*>Show Hint<\/button>/gi, "").replace(/<div id="hintdiv"[^>]*>.*?<\/div>/gis, "") : e;
}

// (ROADMAP §P2c follow-up) The `html` option on qbank_questions is applied
// in Rust at query time; this is the identical overlay for the JS fallback
// reader — same functions as before the port, same order (process first,
// Show-Hint strip second), same `{questionText, explanation}` fields.
function applyHtmlExportOverlay(rows, html) {
    if (!Array.isArray(rows)) return rows;
    return rows.map(row => {
        if (!row || "object" != typeof row) return row;
        // Cross-referenced table links are marked on every path, with or
        // without the media overlay (resumed/QID reads send no `html`).
        const questionText = html ? (html.stripHint ? stripHintControls(processQbankHtml(row.questionText || "", html.dir)) : processQbankHtml(row.questionText || "", html.dir)) : markQbankHtmlTableLinks(row.questionText || "");
        const explanation = html ? processQbankHtml(row.explanation || "", html.dir) : markQbankHtmlTableLinks(row.explanation || "");
        return { ...row, questionText, explanation };
    });
}

// ---------------------------------------------------------------------------
// ---------------------------------------------------------------------------
