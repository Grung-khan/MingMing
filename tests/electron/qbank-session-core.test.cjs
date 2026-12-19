// qbank-session-core.test.cjs -- the pure session rules.
//
// These helpers decide which questions a session loads, in what order, and
// which storage keys a reset wipes. The tests pin the invariants the screens
// rely on, above all: a linked set is never split.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const MOD = path.join(process.cwd(), "public", "assets", "qbank-session-core.js");

async function load() {
    return import(pathToFileURL(MOD).href);
}

test("orderRowsByIds follows the requested order, skipping unknown ids", async () => {
    const { orderRowsByIds } = await load();
    const rows = [ { id: 3, name: "c" }, { id: 1, name: "a" }, { id: 2, name: "b" }, { id: 99, name: "extra" } ];

    // Mixed numeric/string ids: 1 and "1" are the same question.
    const ordered = orderRowsByIds(rows, [ "2", 1, 3 ]);
    assert.deepEqual(ordered.map(row => row.id), [ 2, 1, 3, 99 ]);

    // A requested id with no row is skipped, not invented.
    assert.deepEqual(orderRowsByIds(rows, [ 42, 1 ]).map(row => row.id), [ 1, 3, 2, 99 ]);

    // Extra rows keep their input order at the end.
    assert.deepEqual(orderRowsByIds(rows, []).map(row => row.id), [ 3, 1, 2, 99 ]);

    // A repeated id keeps its first position.
    assert.deepEqual(orderRowsByIds(rows, [ 2, 2, 1 ]).map(row => row.id), [ 2, 1, 3, 99 ]);

    assert.deepEqual(orderRowsByIds(undefined, [ 1 ]), []);
    assert.deepEqual(orderRowsByIds(rows, undefined).map(row => row.id), [ 3, 1, 2, 99 ]);
});

test("batchIds never ends a batch inside a linked set", async () => {
    const { batchIds } = await load();
    const ids = Array.from({ length: 250 }, (_, i) => i + 1);
    // A 10-member set occupies indices 95..104 (ids 96..105), so the first
    // nominal batch [0,100) straddles it.
    const keyOf = id => id >= 96 && id <= 105 ? 42 : 0;

    const first = batchIds(ids, 0, 100, keyOf);
    const second = batchIds(ids, 105, 100, keyOf);
    const third = batchIds(ids, 205, 100, keyOf);

    assert.equal(first.length, 105, "first batch grows past the set");
    assert.equal(first[first.length - 1], 105, "set is whole at the end of the batch");
    assert.deepEqual(second, ids.slice(105, 205));
    assert.deepEqual(third, ids.slice(205, 250));

    // The batches tile the order exactly: no gap, no duplicate.
    const union = [ ...first, ...second, ...third ];
    assert.equal(union.length, 250);
    assert.equal(new Set(union).size, 250);
    assert.deepEqual(union, ids);

    // Without a keyOf this is a plain slice.
    assert.deepEqual(batchIds(ids, 10, 5), [ 11, 12, 13, 14, 15 ]);
    // Past the end / empty batch.
    assert.deepEqual(batchIds(ids, 300, 10, keyOf), []);
    assert.deepEqual(batchIds(ids, 0, 0, keyOf), []);
    assert.deepEqual(batchIds(undefined, 0, 10, keyOf), []);
});

test("mergeRequestedOrder appends without duplicates, preserving order", async () => {
    const { mergeRequestedOrder } = await load();

    assert.deepEqual(mergeRequestedOrder([ "a", "b" ], [ "b", "c", "a", "d" ]), [ "a", "b", "c", "d" ]);
    // The first value wins, so a numeric id is not replaced by its string form.
    assert.deepEqual(mergeRequestedOrder([ 1, 2 ], [ "2", 3 ]), [ 1, 2, 3 ]);
    assert.deepEqual(mergeRequestedOrder(undefined, [ 4, 5 ]), [ 4, 5 ]);
    assert.deepEqual(mergeRequestedOrder([ 4, 5 ], undefined), [ 4, 5 ]);
    assert.deepEqual(mergeRequestedOrder([], []), []);
});

test("filterRowsByProgress reproduces the marked/status filter", async () => {
    const { filterRowsByProgress } = await load();
    const rows = [ { id: 1 }, { id: 2 }, { id: 3 }, { id: 4 } ];
    const progress = {
        1: { marked: true, attempts: 1, correct: true, usedHint: false },
        2: { marked: false, attempts: 2, correct: false },
        3: { marked: true, attempts: 1, correct: true, usedHint: true },
        // 4 has no progress row at all.
    };
    const progressFor = row => progress[row.id];
    const ids = result => result.map(row => row.id);

    assert.deepEqual(ids(filterRowsByProgress(rows, { markedOnly: true }, progressFor)), [ 1, 3 ]);
    assert.deepEqual(ids(filterRowsByProgress(rows, { statuses: [ "answered-correct" ] }, progressFor)), [ 1, 3 ]);
    assert.deepEqual(ids(filterRowsByProgress(rows, { statuses: [ "answered-incorrect" ] }, progressFor)), [ 2 ]);
    assert.deepEqual(ids(filterRowsByProgress(rows, { statuses: [ "answered-hints" ] }, progressFor)), [ 3 ]);
    assert.deepEqual(ids(filterRowsByProgress(rows, { statuses: [ "not-answered" ] }, progressFor)), [ 4 ]);

    // Any named status matches, and marked narrows on top of it.
    assert.deepEqual(ids(filterRowsByProgress(rows, { statuses: [ "answered-incorrect", "answered-hints" ] }, progressFor)), [ 2, 3 ]);
    assert.deepEqual(ids(filterRowsByProgress(rows, { markedOnly: true, statuses: [ "answered-hints" ] }, progressFor)), [ 3 ]);

    // All four statuses (or none) is "everything", exactly like the screens.
    assert.deepEqual(ids(filterRowsByProgress(rows, { statuses: [ "not-answered", "answered-incorrect", "answered-correct", "answered-hints" ] }, progressFor)), [ 1, 2, 3, 4 ]);
    assert.deepEqual(ids(filterRowsByProgress(rows, { statuses: [] }, progressFor)), [ 1, 2, 3, 4 ]);

    // No progress function: nothing is marked and nothing is "not answered".
    assert.deepEqual(ids(filterRowsByProgress(rows, { statuses: [ "not-answered" ] })), [ 1, 2, 3, 4 ]);
    assert.deepEqual(filterRowsByProgress(undefined, { markedOnly: true }, progressFor), []);
});

test("progressBankKey prefers the bank name, then the id as a string", async () => {
    const { progressBankKey } = await load();

    assert.equal(progressBankKey({ questionBankName: "UWorld Step 2", bankId: 7 }), "UWorld Step 2");
    assert.equal(progressBankKey({ questionBankName: "", bankId: 7 }), "7");
    assert.equal(progressBankKey({ questionBankName: null, bankId: 0 }), "0");
    assert.equal(progressBankKey({ bankId: "uworld-step2-2025" }), "uworld-step2-2025");
    assert.equal(progressBankKey({}), "");
    assert.equal(progressBankKey(), "");
});

test("parseQidList splits on commas/whitespace, keeps positive integers once", async () => {
    const { parseQidList } = await load();

    assert.deepEqual(parseQidList("1, 2 3\n4,2\t5"), [ 1, 2, 3, 4, 5 ]);
    assert.deepEqual(parseQidList("007, 7, 8"), [ 7, 8 ]);
    // Not whole positive integers.
    assert.deepEqual(parseQidList("abc, -1, 0, 1.5, 12abc, 7"), [ 7 ]);
    assert.deepEqual(parseQidList("   "), []);
    assert.deepEqual(parseQidList(""), []);
    assert.deepEqual(parseQidList(null), []);
    assert.deepEqual(parseQidList(undefined), []);
});

test("validQidList keeps only ids the bank has, preserving order and type", async () => {
    const { validQidList } = await load();

    // The bank may report numbers or strings.
    assert.deepEqual(validQidList([ 1, 2, 3 ], [ 1, "3", 5 ]), [ 1, 3 ]);
    assert.deepEqual(validQidList([ "2", 9 ], new Set([ 2 ])), [ "2" ]);
    assert.deepEqual(validQidList([ 1, 2 ], []), []);
    assert.deepEqual(validQidList([ 1, 2 ], undefined), []);
    assert.deepEqual(validQidList(undefined, [ 1 ]), []);
});

test("normalizeFilterPreset always returns a full, safe shape", async () => {
    const { normalizeFilterPreset } = await load();
    const defaults = {
        disciplines: [],
        systems: [],
        topics: [],
        difficulties: [ 1, 2, 3, 4, 5 ],
        statuses: [ "not-answered", "answered-incorrect", "answered-correct", "answered-hints" ],
        markedOnly: false,
        imagesOnly: false,
        mode: "study",
        questionCount: 40,
        qids: "",
    };

    assert.deepEqual(normalizeFilterPreset({}), defaults);

    // A partial preset fills the rest with defaults and never throws.
    assert.deepEqual(normalizeFilterPreset({
        disciplines: [ "Cardiology" ],
        statuses: [ "answered-correct" ],
        difficulties: [ 2, 2, 9, "3" ],
        mode: "usmle",
        questionCount: "12",
        markedOnly: true,
        qids: "1,2",
    }), {
        ...defaults,
        disciplines: [ "Cardiology" ],
        difficulties: [ 2, 3 ],
        statuses: [ "answered-correct" ],
        mode: "usmle",
        questionCount: 12,
        markedOnly: true,
        qids: "1,2",
    });

    // Unknown enums and wrong types fall back, they are not passed through.
    assert.deepEqual(normalizeFilterPreset({
        mode: "exam",
        statuses: [ "bogus" ],
        difficulties: [ 0, 6, "x" ],
        markedOnly: "yes",
        imagesOnly: 1,
        questionCount: -5,
        qids: 42,
    }), defaults);

    for (const raw of [ null, undefined, [], 42, "nope" ]) {
        assert.doesNotThrow(() => normalizeFilterPreset(raw));
        assert.deepEqual(normalizeFilterPreset(raw), defaults);
    }
});

test("orderingMissingKey names the first dimension with nothing selected", async () => {
    const { orderingMissingKey } = await load();
    const base = {
        orderActive: true,
        selectedDisciplines: [ "A" ],
        selectedSystems: [ "B" ],
        selectedTopics: [ "C" ],
        topicFilterEnabled: false,
        orderPriorities: [ "subject", "system" ],
    };

    assert.equal(orderingMissingKey(null), null);
    // Chaos mode (ordering inactive) never complains.
    assert.equal(orderingMissingKey({ ...base, orderActive: false, selectedDisciplines: [] }), null);
    assert.equal(orderingMissingKey({ ...base, selectedDisciplines: [] }), "Subject");
    assert.equal(orderingMissingKey({ ...base, selectedSystems: [] }), "System");
    // Topic filter off: empty topics are fine.
    assert.equal(orderingMissingKey({ ...base, selectedTopics: [] }), null);
    // Topic filter on but Topic is not an ordering key: still fine.
    assert.equal(orderingMissingKey({ ...base, selectedTopics: [], topicFilterEnabled: true, orderPriorities: [ "subject" ] }), null);
    // Topic filter on and Topic active: a topic is required.
    assert.equal(orderingMissingKey({ ...base, selectedTopics: [], topicFilterEnabled: true, orderPriorities: [ "subject", "topic" ] }), "Topic");
    assert.equal(orderingMissingKey({ ...base, topicFilterEnabled: true, orderPriorities: [ "topic" ] }), null);
    // Legacy call without a priority list: an enabled topic filter counts as active.
    assert.equal(orderingMissingKey({ ...base, selectedTopics: [], topicFilterEnabled: true, orderPriorities: undefined }), "Topic");
    // An explicitly empty priority list means Topic is not active.
    assert.equal(orderingMissingKey({ ...base, selectedTopics: [], topicFilterEnabled: true, orderPriorities: [] }), null);
});

test("shouldWipeQbankKey wipes data families, preserves preferences", async () => {
    const { shouldWipeQbankKey } = await load();
    const dataPrefixes = [
        "qbank_session_cache_",
        "qbank_answers_cache_",
        "qbank_active_sessions_",
        "qbank_progress_cache_",
        "qbank_stats_cache_",
        "qbank_pending_answers_",
        "qbank_pending_progress_",
        "qbank_session_qorder_",
        "qbank_session_time_",
        "qbank_progress_",
        "qbank_scoped_migration_done_",
        "qbank_session_epc_impact_cache_",
        "qbank_subject_stats_",
        "qbank_quiz_sid_",
    ];
    for (const prefix of dataPrefixes) {
        assert.equal(shouldWipeQbankKey(`${prefix}anonymous_uworld-step2-2025`), true, prefix);
    }
    // The bare family key is legacy data too.
    assert.equal(shouldWipeQbankKey("qbank_session_cache"), true);
    assert.equal(shouldWipeQbankKey("qbank_progress"), true);

    const preserved = [
        "MM_qbank_filter_presets",
        "MM_qbank_library_map",
        "MM_qbank_appearance_map",
        "MM_qbank_session_max_questions",
        "MM_qbank_quiz_settings",
        "mingming_token",
        "highlight_v1_abc",
        "articleProgress_ch1",
        "qbank",
        "qbank_preferences",
        "qbank_progressx",
        "",
        null,
        undefined,
    ];
    for (const key of preserved) {
        assert.equal(shouldWipeQbankKey(key), false, String(key));
    }
});

test("groupAnswerRows groups answer rows by session in one pass", async () => {
    const { groupAnswerRows } = await load();
    const entries = [
        [ "s1__q1", JSON.stringify({ question_id: "q1", answered_at: "1" }) ],
        [ "s1__q2", JSON.stringify({ question_id: "q2", answered_at: "2" }) ],
        [ "s2__q9", JSON.stringify({ question_id: "q9" }) ],
        [ "s1__q3", JSON.stringify({ question_id: "q3" }) ],
        [ "no-separator", JSON.stringify({ question_id: "x" }) ],
        [ "__leading", JSON.stringify({ question_id: "x" }) ],
        [ "s2__q8", "not json" ],
        [ "s2__q7", JSON.stringify([ { question_id: "x" } ]) ],
        [ "s2__q6", JSON.stringify(null) ],
    ];

    const grouped = groupAnswerRows(entries);
    assert.deepEqual([ ...grouped.keys() ], [ "s1", "s2" ]);
    assert.deepEqual(grouped.get("s1").map(answer => answer.question_id), [ "q1", "q2", "q3" ]);
    assert.deepEqual(grouped.get("s2").map(answer => answer.question_id), [ "q9" ]);

    // A plain object of rows works the same.
    const fromObject = groupAnswerRows({ "s3__q1": JSON.stringify({ question_id: "q1" }) });
    assert.deepEqual(fromObject.get("s3").map(answer => answer.question_id), [ "q1" ]);

    // A custom parse can reject rows; a throwing parse is contained.
    const parsed = groupAnswerRows(entries, (raw, key) => key === "s1__q1" ? { id: raw } : null);
    assert.equal(parsed.size, 1);
    assert.deepEqual(parsed.get("s1"), [ { id: entries[0][1] } ]);
    assert.doesNotThrow(() => groupAnswerRows(entries, () => {
        throw new Error("bad row");
    }));

    assert.equal(groupAnswerRows(undefined).size, 0);
    assert.equal(groupAnswerRows([]).size, 0);
});

test("hasScorableAnswers keeps an all-omitted session", async () => {
    const { hasScorableAnswers } = await load();
    assert.equal(hasScorableAnswers(0, 0, 0), false, "an empty session has nothing to record");
    assert.equal(hasScorableAnswers(0, 0, 10), true, "every question omitted is still a 0% result");
    assert.equal(hasScorableAnswers(1, 0, 0), true);
    assert.equal(hasScorableAnswers(0, 1, 0), true);
    assert.equal(hasScorableAnswers(2, 1, 3), true);
});

test("resolveStoredAnswer maps an option id or key to the canonical key", async () => {
    const { answerKeys, resolveStoredAnswer } = await load();
    const options = [
        { id: 41, answer_key: "A", label: "A" },
        { id: "42", answer_key: "B", label: "B. option text" },
        { id: 43, label: "C" },
        { id: 44, answer_key: 7 },
        { id: 45 },
        null,
    ];

    const { byId, byKey } = answerKeys(options);
    assert.equal(byId.get("41"), "A");
    assert.equal(byId.get("42"), "B");
    assert.equal(byId.get("43"), "C", "a missing answer_key falls back to the label");
    assert.equal(byId.get("44"), "7", "a numeric key is stringified");
    assert.equal(byId.has("45"), false, "an option with no key is not mapped");
    assert.equal(byKey.get("A"), "41");
    assert.equal(byKey.get("B"), "42");

    // An option id (what Amboss stores) becomes the answer key.
    assert.equal(resolveStoredAnswer(options, 41), "A");
    assert.equal(resolveStoredAnswer(options, "42"), "B");
    // An answer key (what NBME and MingMing store) passes through.
    assert.equal(resolveStoredAnswer(options, "B"), "B");
    // Unknown values never lose the user's answer.
    assert.equal(resolveStoredAnswer(options, "Z"), "Z");
    assert.equal(resolveStoredAnswer(options, 999), "999");
    assert.equal(resolveStoredAnswer(options, undefined), undefined);
    assert.equal(resolveStoredAnswer(options, null), null);
    assert.equal(resolveStoredAnswer(options, ""), "");
    assert.equal(resolveStoredAnswer(undefined, "A"), "A");
});

test("requested-id paging tiles the full order and restores each page", async () => {
    const { batchIds, orderRowsByIds } = await load();
    const ids = Array.from({ length: 250 }, (_, i) => i + 1);
    // A 10-member set straddles the first nominal page boundary.
    const keyOf = id => id >= 96 && id <= 105 ? 42 : 0;
    // The DB returns an id batch in arbitrary order (no ORDER BY on the IN query).
    const fetchRows = batch => [ ...batch ].reverse().map(id => ({ id }));

    let offset = 0;
    const pages = [];
    const seen = [];
    while (offset < ids.length) {
        const batch = batchIds(ids, offset, 100, keyOf);
        if (batch.length === 0) break;
        const rows = orderRowsByIds(fetchRows(batch), batch);
        assert.deepEqual(rows.map(row => row.id), batch, "each page is restored to the requested order");
        pages.push(batch);
        seen.push(...batch);
        offset += batch.length;
    }

    assert.equal(pages.length, 3);
    // Disjoint and complete: no id repeats, no id is unreachable.
    assert.deepEqual(seen, ids);
    assert.equal(new Set(seen).size, ids.length);
    assert.equal(pages[0].length, 105, "the set is whole at the page boundary");
});

test("the three session skins share the batched fetch pipeline", () => {
    const source = fs.readFileSync(path.join(process.cwd(), "public", "assets", "qbank.js"), "utf8");

    // Amboss, NBME/UWorld and MingMing each call the one shared pipeline.
    assert.equal((source.match(/\n\s+requestedBatch = await fetchSessionQuestionBatch\(\{/g) || []).length, 3);
    // Every skin pages the requested order instead of re-fetching it all.
    assert.equal((source.match(/\n\s+const setKey = await sessionSetKeyFor\(/g) || []).length, 3);
    // The outer-boolean comparator (QB-2) is gone; order comes from the helper.
    assert.equal(source.includes("_o.get(String(b.id))"), false);
    assert.equal(source.includes("orderRowsByIds"), true);
    // Preview asks for the one question in each skin.
    assert.equal((source.match(/\n\s+questionIds: \[ previewId \],?/g) || []).length, 3);
});
