// highlight-anchor.js — stable text anchors for DOM highlights.
//
// A DOM Range's start/end offsets are relative to their containers, so they
// do not survive a re-render that splits or merges text nodes. Resolving a
// highlight by `textContent.indexOf(text)` instead lands on the first copy of
// a repeated phrase. This module stores global character offsets in a reading
// root plus a short prefix/suffix, and resolves them back to a DOM range.

// `skipMarks` is only for wrapping: never nest a new mark inside an existing
// one. Offset arithmetic must NOT skip marks: a mark keeps its text in the
// DOM, and anchors are computed with marks present but resolved after they
// were unwrapped. Skipping them made the stored offset short by the length of
// every earlier highlight, which landed the restore on another occurrence of
// the same phrase.
//
// One walker serves every offset computation. `skipSelector` is an optional
// compatibility escape hatch (e.g. "script,style") for callers that must keep
// an older skip list; the default counts every non-empty text node.
export function textNodeEntries(root, { skipSelector = null } = {}) {
    if (!root) return [];
    const entries = [];
    let total = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let node;
    while ((node = walker.nextNode())) {
        const length = node.nodeValue ? node.nodeValue.length : 0;
        if (!length) continue;
        if (skipSelector && node.parentElement?.closest?.(skipSelector)) continue;
        entries.push({ node, globalStart: total, length });
        total += length;
    }
    return entries;
}

function textNodesIn(root, skipMarks = false) {
    const nodes = [];
    for (const { node } of textNodeEntries(root)) {
        if (skipMarks && node.parentElement?.closest?.('mark[data-highlight="true"]')) continue;
        nodes.push(node);
    }
    return nodes;
}

function norm(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
}

export function globalOffsetOf(root, node, offset) {
    if (!root || !node) return null;
    let total = 0;
    for (const text of textNodesIn(root)) {
        if (text === node) return total + Math.max(0, Math.min(offset, text.nodeValue.length));
        total += text.nodeValue.length;
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
        const children = Array.from(node.childNodes);
        for (let i = 0; i < Math.min(offset, children.length); i++) total += (children[i].textContent || "").length;
        return total;
    }
    return null;
}

export function anchorForRange(root, range) {
    const full = root ? root.textContent || "" : "";
    const start = globalOffsetOf(root, range.startContainer, range.startOffset);
    const end = globalOffsetOf(root, range.endContainer, range.endOffset);
    if (start == null || end == null || end <= start) return null;
    return {
        globalStart: start,
        globalEnd: end,
        prefix: full.slice(Math.max(0, start - 40), start),
        suffix: full.slice(end, end + 40),
    };
}

export function resolveHighlightAnchor(root, record) {
    if (!root || !record) return null;
    const full = root.textContent || "";
    if (typeof record.globalStart === "number" && typeof record.globalEnd === "number") {
        const start = Math.max(0, Math.min(record.globalStart, full.length));
        const end = Math.max(start, Math.min(record.globalEnd, full.length));
        if (end > start && norm(full.slice(start, end)) === norm(record.text)) {
            return { start, end };
        }
    }
    const text = String(record.text || "");
    if (!text) return null;
    const hits = [];
    let at = 0;
    while ((at = full.indexOf(text, at)) !== -1) { hits.push(at); at++; }
    if (!hits.length) return null;
    if (hits.length === 1 || (!record.prefix && !record.suffix && typeof record.globalStart !== "number")) {
        return { start: hits[0], end: hits[0] + text.length };
    }
    const prefix = String(record.prefix || ""), suffix = String(record.suffix || "");
    let best = hits[0], bestScore = -1;
    for (const hit of hits) {
        const before = full.slice(Math.max(0, hit - 60), hit);
        const after = full.slice(hit + text.length, hit + text.length + 60);
        let score = 0, k = 0;
        while (k < prefix.length && before[before.length - 1 - k] === prefix[prefix.length - 1 - k]) k++;
        score += k;
        k = 0;
        while (k < suffix.length && after[k] === suffix[k]) k++;
        score += k;
        if (typeof record.globalStart === "number") score += 1 / (1 + Math.abs(hit - record.globalStart));
        if (score > bestScore) { bestScore = score; best = hit; }
    }
    return { start: best, end: best + text.length };
}

export function wrapHighlightRange(root, start, end, color, index, createMark) {
    if (!root || !createMark || !(end > start)) return [];
    const marks = [];
    let at = 0;
    // Walk ALL text nodes so `at` stays in the same absolute coordinate space
    // as the stored offsets; only skip wrapping inside an existing mark.
    for (const node of textNodesIn(root)) {
        const length = node.nodeValue.length, hi = at + length;
        if (end <= at || start >= hi) { at = hi; continue; }
        if (node.parentElement?.closest?.('mark[data-highlight="true"]')) { at = hi; continue; }
        try {
            const range = document.createRange();
            range.setStart(node, Math.max(0, start - at));
            range.setEnd(node, Math.min(length, end - at));
            const mark = createMark(color);
            mark.setAttribute("data-range-idx", String(index));
            mark.appendChild(range.extractContents());
            range.insertNode(mark);
            marks.push(mark);
        } catch {}
        at = hi;
    }
    return marks;
}
