// ----------------------------------------------------------------
// toc-classify.js — normalized table-of-contents classification
// ----------------------------------------------------------------
// A library's `TOC` table describes a tree, but it does so in at least four
// incompatible dialects that no column set reveals:
//
//   * `leaf` means the opposite thing in different libraries — one measured
//     library marks its CATEGORIES leaf=1 and its ARTICLES leaf=0, every
//     other one does the opposite.
//   * `section` is not a section: it is an in-document anchor id, present only
//     on rows that jump inside a document. One library ships 16 027 of them.
//   * `docId` is frequently stale. A measured library ships 6 930 article rows
//     whose docId names only 1 390 real documents; 5 540 of them join to
//     `Docs` by TITLE instead, and 434 join to nothing at all.
//
// So the row's role is DERIVED, never read off a column:
//
//   anchor       has an in-document anchor id          (jumps inside a doc)
//   group        has at least one non-anchor child     (expands, opens nothing)
//   article      resolves to a document                (opens that document)
//   unavailable  neither                               (this library does not
//                                                       ship the document)
//
// `resolveTocDocKey` tries `docId` first and falls back to an unambiguous
// title match, which is what makes the stale-id library navigable.
//
// This module is pure: no DOM, no database, no adapter. The index it consumes
// is built once per open database by the Rust `db_toc_index` command.
// See docs/superpowers/plans/2026-11-16-publisher-neutral-reader-plan.md §2.3.

export const TOC_KIND = {
    ANCHOR: "anchor",
    GROUP: "group",
    ARTICLE: "article",
    UNAVAILABLE: "unavailable",
};

/**
 * Is this `section` value an in-document anchor id?
 *
 * `1` is treated as absent on purpose: the published column set has been seen
 * holding a literal 1 as a "no anchor" marker, and the reader has always read
 * it that way. Integer 1 and text "1" must both count as absent.
 */
export function isAnchorSection(value) {
    if (value === null || value === undefined) return false;
    const text = String(value).trim();
    return text !== "" && text !== "1";
}

function toKeySet(values) {
    if (values instanceof Set) return values;
    return new Set((Array.isArray(values) ? values : []).map(value => String(value)));
}

/**
 * Normalize the shape returned by `db_toc_index` into lookup structures.
 * Accepts an already-normalized index so callers can cache the result.
 */
export function normalizeTocIndex(raw) {
    if (raw && raw.__normalized === true) return raw;
    const source = raw || {};
    const titles = new Map();
    for (const pair of Array.isArray(source.titles) ? source.titles : []) {
        if (Array.isArray(pair) && pair.length >= 2 && pair[0] !== null && pair[0] !== undefined) {
            titles.set(String(pair[0]), String(pair[1]));
        }
    }
    const index = {
        __normalized: true,
        tocColumns: Array.isArray(source.tocColumns) ? source.tocColumns : [],
        docsColumns: Array.isArray(source.docsColumns) ? source.docsColumns : [],
        parents: toKeySet(source.parents),
        branchParents: toKeySet(source.branchParents),
        docIds: toKeySet(source.docIds),
        titles,
    };
    index.hasSectionColumn = index.tocColumns.some(name => String(name).toLowerCase() === "section");
    index.hasAudienceColumn = index.tocColumns.some(name => String(name).toLowerCase() === "audience");
    return index;
}

function isBlankDocId(docId) {
    if (docId === null || docId === undefined) return true;
    const text = String(docId).trim();
    return text === "" || text === "0" || text === "null" || text === "NULL";
}

/**
 * The document a row opens, or null.
 *
 * `docId` wins when it names a real `Docs.id`. Otherwise the row name is
 * matched against document titles — but only when that title maps to exactly
 * ONE document, so an ambiguous name never sends the reader to the wrong page.
 */
export function resolveTocDocKey(row, index) {
    const docId = row && row.docId;
    if (!isBlankDocId(docId)) {
        const key = String(docId);
        if (index.docIds.has(key)) return key;
    }
    const name = row && row.name;
    if (name === null || name === undefined) return null;
    const byTitle = index.titles.get(String(name));
    return byTitle === undefined ? null : byTitle;
}

/**
 * Classify one TOC row. Returns a new object: the input row is never mutated,
 * because reader state (isExpanded, children) is attached to the same object.
 */
export function classifyTocRow(row, index) {
    const id = String(row.id);
    const section = index.hasSectionColumn ? row.section : undefined;
    const anchor = isAnchorSection(section);
    const docKey = anchor ? null : resolveTocDocKey(row, index);
    const hasChildren = index.parents.has(id);
    let kind;
    if (anchor) kind = TOC_KIND.ANCHOR;
    else if (index.branchParents.has(id)) kind = TOC_KIND.GROUP;
    else if (docKey !== null) kind = TOC_KIND.ARTICLE;
    else kind = TOC_KIND.UNAVAILABLE;
    return { ...row, docKey, kind, hasChildren };
}

/** Classify a page of TOC rows. */
export function classifyTocRows(rows, rawIndex) {
    const index = normalizeTocIndex(rawIndex);
    return (Array.isArray(rows) ? rows : []).map(row => classifyTocRow(row, index));
}

/** Can this row be expanded in place (it has children to reveal)? */
export function isExpandableTocRow(row) {
    return Boolean(row) && (row.kind === TOC_KIND.GROUP || (row.hasChildren && row.kind === TOC_KIND.ARTICLE));
}

/** Does clicking this row open a document? */
export function opensDocument(row) {
    return Boolean(row) && row.kind !== TOC_KIND.GROUP && row.kind !== TOC_KIND.ANCHOR && Boolean(row.docKey);
}
