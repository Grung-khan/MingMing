// Linked question sets — pure helpers, no imports and no DOM.
//
// UWorld-family banks (and MCC) export a shared-context group as rows that
// carry the same `parentQId`:
//   * the first item repeats the vignette (and, for questionType 6, the
//     "must be answered in sequential order" banner),
//   * every following item is only "Item N of M" + its stem, with NO vignette.
// `questionType` 6 marks the locked/sequential variant; 2/3/5 are the other
// multi-item variants; 0/1/4 are standalone.
//
// The item's position inside the set is NOT the id order and NOT the row
// order — it is written in the question HTML:
//   * UWorld:  <strong>Item 2 of 2</strong>
//   * MCC:     <h4>Question 2 of 3</h4>
// Hence `parseQuestionItemIndex`; id order is only the fallback when a bank
// ships no marker.
//
// Grouping is by `parentQId` ALONE. A group is a set only when it has two or
// more members; a parentQId that also happens to be the row's own id with no
// siblings is a standalone question (MCC exports single-question cases that
// way).

// First "Item N of M" / "Question N of M" in a question's HTML. Returns 0
// when the bank does not use the marker.
const ITEM_MARKER = /(?:item|question)\s+(\d+)\s+of\s+\d+/i;

export function parseQuestionItemIndex(html) {
    const match = ITEM_MARKER.exec(String(html ?? ""));
    return match ? Number(match[1]) || 0 : 0;
}

function idString(value) {
    return String(value);
}

function idNumber(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

// rows: [{ id, parentQId, questionType, itemIndex }] straight from
// QuestionBankAdapter.getQuestionSets (Rust `qbank_question_sets`).
//
// Returns:
//   meta        Map<id, { parentQId, questionType, itemIndex }>
//   groups      Map<groupKey, id[]>  — ordered members, size >= 2 only
//   groupOf     Map<id, groupKey>    — members of a real set only
//   ordered     id[]                 — every id whose group is a real set
export function buildLinkedSetIndex(rows) {
    const list = Array.isArray(rows) ? rows : [];
    const meta = new Map();
    const buckets = new Map();
    for (const row of list) {
        if (!row || row.id === undefined || row.id === null) continue;
        const id = idString(row.id);
        const parentQId = Number(row.parentQId) || 0;
        const questionType = Number(row.questionType) || 0;
        const itemIndex = Number(row.itemIndex) || 0;
        meta.set(id, { parentQId, questionType, itemIndex });
        if (parentQId > 0) {
            if (!buckets.has(parentQId)) buckets.set(parentQId, []);
            buckets.get(parentQId).push(id);
        }
    }
    const groups = new Map();
    const groupOf = new Map();
    const ordered = [];
    for (const [parentQId, members] of buckets) {
        if (members.length < 2) continue;
        const indexed = members.some(id => (meta.get(id)?.itemIndex || 0) > 0);
        members.sort((a, b) => {
            if (indexed) {
                const diff = (meta.get(a).itemIndex || Number.MAX_SAFE_INTEGER) - (meta.get(b).itemIndex || Number.MAX_SAFE_INTEGER);
                if (diff !== 0) return diff;
            }
            return idNumber(a) - idNumber(b);
        });
        groups.set(parentQId, members);
        for (const id of members) groupOf.set(id, parentQId);
    }
    for (const members of groups.values()) ordered.push(...members);
    return { meta, groups, groupOf, ordered };
}

// Turn an ordered id pool into SESSION UNITS. A set is one unit and always
// carries ALL of its members (even ones the filter excluded — set integrity
// wins over filtering). Everything else is a unit of one.
//
// Unit order follows the first appearance of any member in `ids`, so the
// caller's ordering (chaos shuffle / priority sort) decides where the set
// lands, never its internal order.
export function expandQuestionIdUnits(ids, index) {
    const units = [];
    const emitted = new Set();
    for (const raw of Array.isArray(ids) ? ids : []) {
        const id = idString(raw);
        const key = index?.groupOf?.get(id);
        if (key === undefined || key === null) {
            units.push([id]);
            continue;
        }
        if (emitted.has(key)) continue;
        emitted.add(key);
        units.push([...index.groups.get(key)]);
    }
    return units;
}

// Expand a session pool (filter-matched ids) with the members the filters
// excluded. Returns the flat, unit-ordered id list plus both counts so the
// setup screen can say "12 matched, 14 with linked items".
export function expandSessionPool(ids, index) {
    const matched = (Array.isArray(ids) ? ids : []).map(idString);
    const units = expandQuestionIdUnits(matched, index);
    const expanded = units.flat();
    return { units, matchedCount: matched.length, expandedCount: expanded.length, expandedIds: expanded };
}

// Deterministic session order: keep the incoming sequence, pull every set's
// members next to their first occurrence, and order the members by the item
// marker. `keyOf(item)` returns parentQId (0/undefined = standalone);
// `indexOf(item)` returns the parsed item number.
//
// The session screens used `groupByThenFlatten` (which ALSO shuffles the
// groups), so a resumed session and a QID-ordered session were re-randomised
// on every load. Chaos belongs at build time, not at load.
export function orderLinkedQuestionSets(list, keyOf, indexOf) {
    const items = Array.isArray(list) ? list : [];
    const buckets = new Map();
    const out = [];
    for (const item of items) {
        const key = keyOf ? keyOf(item) : 0;
        if (!key) {
            out.push(item);
            continue;
        }
        let bucket = buckets.get(key);
        if (!bucket) {
            bucket = [];
            buckets.set(key, bucket);
            out.push(bucket);
        }
        bucket.push(item);
    }
    for (const entry of out) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        const indexed = entry.some(item => (indexOf ? indexOf(item) : 0) > 0);
        if (!indexed) continue;
        entry.sort((a, b) => (indexOf(a) || Number.MAX_SAFE_INTEGER) - (indexOf(b) || Number.MAX_SAFE_INTEGER));
    }
    return out.flat();
}

// Grow a batch end (`start + limit`) so it never cuts a set in half. The
// session loads in batches only when a progress filter is applied client-side.
export function extendSlicePastSet(list, end, keyOf) {
    if (!Array.isArray(list) || !keyOf) return end;
    let cut = Math.max(0, Math.min(end, list.length));
    while (cut > 0 && cut < list.length) {
        const current = keyOf(list[cut]);
        if (!current || current !== keyOf(list[cut - 1])) break;
        cut += 1;
    }
    return cut;
}

// USMLE/exam blocks. Nominal sizes are honoured, except that a block runs
// over by the members of a set that straddles its end — splitting a set
// across blocks would show an item with no vignette. Returns [start, end].
export function partitionBlocksBySets(list, sizes, keyOf) {
    const items = Array.isArray(list) ? list : [];
    const blocks = [];
    let start = 0;
    for (const size of Array.isArray(sizes) ? sizes : []) {
        if (start >= items.length) break;
        const nominal = Math.max(1, Number(size) || 1);
        let end = Math.min(items.length, start + nominal);
        end = extendSlicePastSet(items, end, keyOf);
        blocks.push([start, end]);
        start = end;
    }
    if (start < items.length) {
        if (blocks.length > 0) blocks[blocks.length - 1][1] = items.length;
        else blocks.push([0, items.length]);
    }
    return blocks;
}

// Nominal USMLE/exam block sizes for `total` questions: full blocks first,
// the remainder LAST ([20, 20, …, r]). An exact multiple ends with a full
// block; total <= perBlock is a single block; total 0/invalid is [].
// `perBlock` invalid (NaN/0/negative) falls back to the default 20.
export function buildExamBlockSizes(total, perBlock = 20) {
    const count = Math.floor(Number(total));
    if (!Number.isFinite(count) || count <= 0) return [];
    let size = Math.floor(Number(perBlock));
    if (!Number.isFinite(size) || size <= 0) size = 20;
    if (count <= size) return [count];
    const sizes = new Array(Math.floor(count / size)).fill(size);
    const remainder = count % size;
    if (remainder > 0) sizes.push(remainder);
    return sizes;
}

// Time budget of one block: the 1.5-minute-per-question rule applied to the
// block TOTAL (90 s × block size), not a per-question enforcement.
// Invalid input is 0, never NaN/Infinity.
export function examBlockSeconds(blockSize, secondsPerQuestion = 90) {
    const size = Number(blockSize);
    const per = Number(secondsPerQuestion);
    if (!Number.isFinite(size) || size <= 0) return 0;
    if (!Number.isFinite(per) || per <= 0) return 0;
    return size * per;
}

// Default set key for examBlockRanges: the item's own `parentQId` when it is
// an object (session question objects carry it). 0 = standalone.
function examSetKey(item) {
    if (item && typeof item === "object") {
        const parent = Number(item.parentQId);
        return Number.isFinite(parent) && parent > 0 ? parent : 0;
    }
    return 0;
}

// The exam plan: nominal `sizes` from buildExamBlockSizes plus the ACTUAL
// `ranges` ({ start, end, size }, end exclusive) from partitionBlocksBySets,
// so a linked set is never split across blocks. `keyOf` is optional and
// defaults to the item's `parentQId`; pass the linked-set key when the items
// are not session question objects. Ranges cover every question exactly once,
// in order, and are never empty.
export function examBlockRanges(questions, perBlock = 20, keyOf) {
    const items = Array.isArray(questions) ? questions : [];
    const sizes = buildExamBlockSizes(items.length, perBlock);
    const key = typeof keyOf === "function" ? keyOf : examSetKey;
    const ranges = partitionBlocksBySets(items, sizes, key).map(([start, end]) => ({
        start,
        end,
        size: end - start,
    }));
    return { sizes, ranges };
}
