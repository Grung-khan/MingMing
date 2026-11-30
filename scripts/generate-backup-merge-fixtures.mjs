#!/usr/bin/env node
// ----------------------------------------------------------------
// generate-backup-merge-fixtures.mjs — parity fixtures for the Rust
// backup-import merge (src-tauri/src/user_data.rs § ROADMAP P2c item 7).
//
// Copies the CANONICAL mergeStoreValues / importOrMergeValue from
// ui-components.js verbatim, runs representative cases, and prints the
// Rust fixture rows to paste into src-tauri/tests/user_data.rs `fixtures()`.
//
// Usage: node scripts/generate-backup-merge-fixtures.mjs > /tmp/fixture-rows.txt
// ----------------------------------------------------------------

function mergeStoreValues(current, incoming) {
    const isObj = (v) => v && "object" == typeof v && !Array.isArray(v);
    if (isObj(current) && isObj(incoming)) {
        const out = { ...current };
        for (const [k, v] of Object.entries(incoming)) {
            out[k] = k in out ? mergeStoreValues(out[k], v) : v;
        }
        return out;
    }
    if (Array.isArray(current) && Array.isArray(incoming)) {
        const idOf = (x) => x && "object" == typeof x ? (x.id ?? x._id ?? x.cardId) : undefined;
        if (current.length && incoming.every((x) => x && "object" == typeof x) && incoming.some((x) => idOf(x) !== undefined)) {
            const m = new Map();
            for (const x of current) m.set(idOf(x), x);
            for (const x of incoming) m.set(idOf(x), x);
            return [...m.values()];
        }
        const seen = new Set(), out = [];
        for (const x of [...current, ...incoming]) {
            const k = JSON.stringify(x);
            seen.has(k) || (seen.add(k), out.push(x));
        }
        return out;
    }
    return incoming;
}

// importOrMergeValue(e, t) with the current row text handed in directly.
function importOrMergeRow(currentText, t) {
    if (null === currentText) return JSON.stringify(t);
    try {
        return JSON.stringify(mergeStoreValues(JSON.parse(currentText), t));
    } catch {
        return JSON.stringify(t);
    }
}

const cases = [
    // [label, currentText (or null), incoming]
    ["no current row", null, { a: 1, list: [ { id: "x", n: 1 } ] }],
    ["unparseable current text", "not json at all", { a: 1 }],
    ["both objects deep merge", JSON.stringify({ a: { visited: true, count: 3 }, b: "keep" }), { a: { count: 9, lastId: "q1" } }],
    ["object wins over array", JSON.stringify([1, 2]), { asObject: true }],
    ["array merge by id", JSON.stringify([ { id: "a", v: 1 }, { id: "b", v: 2 } ]), [ { id: "b", v: 20 }, { id: "c", v: 3 } ]],
    ["array merge by cardId", JSON.stringify([ { cardId: 5, v: 1 }, { cardId: 6, v: 2 } ]), [ { cardId: 6, v: 20 }, { cardId: 7, v: 30 } ]],
    ["fallback _id then id order", JSON.stringify([ { _id: null, id: "a", v: 1 } ]), [ { id: "a", v: 9 } ]],
    ["null id falls through to cardId", JSON.stringify([ { id: null, cardId: "k", v: 1 } ]), [ { cardId: "k", v: 4 }, { id: null, cardId: "k2", v: 2 } ]],
    ["mixed id-less members collapse (undefined key)", JSON.stringify([ { no: "id1" }, { no: "id2" }, { id: 1, v: 1 } ]), [ { no: "id3" }, { id: 1, v: 9 }, { id: 2, v: 2 } ]],
    ["current empty -> dedupe = incoming copy", "[]", [ { x: 1 }, { x: 1 }, { y: 2 } ]],
    ["dedupe scalar arrays", JSON.stringify([1, 2, 3]), [3, 4, "1", 1]],
    ["dedupe ordered objects", JSON.stringify([ { a: 1, b: 2 } ]), [ { b: 2, a: 1 }, { a: 1, b: 2 } ]],
    ["answer history mixture", JSON.stringify([ { generatedAt: "t1", isCorrect: true }, { generatedAt: "t2", isCorrect: false } ]), [ { generatedAt: "t3", isCorrect: true }, { generatedAt: "t1", isCorrect: true } ]],
    ["nested arrays inside objects", JSON.stringify({ hist: [ { id: "h1", s: 1 } ], meta: { keep: true } }), { hist: [ { id: "h2", s: 2 }, { id: "h1", s: 5 } ], extra: [ 7, 7 ] }],
    ["string overwrite", JSON.stringify("old text"), { s: 1 }],
    ["number overwrite", JSON.stringify(42), { s: 1 }],
    ["arrays of arrays (no ids)", JSON.stringify([ [1], [2] ]), [ [2], [3] ]],
];

for (const [label, cur, inc] of cases) {
    const expected = importOrMergeRow(cur, inc);
    console.log(`        Fixture {`);
    console.log(`            label: ${JSON.stringify(label)},`);
    console.log(`            current_text: ${cur === null ? "None" : "Some(" + JSON.stringify(cur) + ")"},`);
    console.log(`            incoming: ${JSON.stringify(JSON.stringify(inc))},`);
    console.log(`            expected: ${JSON.stringify(expected)},`);
    console.log(`        },`);
}
