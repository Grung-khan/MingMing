const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// TOC classification guards.
//
// Four measured libraries describe their table of contents in four
// incompatible dialects, and none of it is visible in the column set:
//
//   * `leaf` is inverted in one of them (categories leaf=1, articles leaf=0);
//   * `section` is an in-document anchor id, not a section;
//   * `docId` is stale — one library ships 6 930 article rows whose docId names
//     only 1 390 documents, the rest joining by title, 434 joining nothing.
//
// These fixtures pin the derived rule (anchor / group / article / unavailable)
// and, above all, pin that `leaf` is never consulted.
// See docs/superpowers/plans/2026-11-16-publisher-neutral-reader-plan.md §1/§2.3.

const MODULE = path.join(process.cwd(), 'public', 'assets', 'toc-classify.js');

async function load() {
  return await import(MODULE);
}

const TOC_COLUMNS = ['id', 'name', 'docId', 'section', 'parentId', 'leaf'];

test('inverted leaf: branches are rows with children, articles resolve by title', async () => {
  const { classifyTocRows } = await load();
  const rows = [
    { id: 1, name: 'Basic sciences', docId: 0, parentId: 0, leaf: 1, section: '' },
    { id: 2, name: 'Anatomy', docId: 0, parentId: 1, leaf: 1, section: '' },
    // stale docId: names no document, but the title resolves uniquely
    { id: 3, name: 'Terms', docId: 99, parentId: 2, leaf: 0, section: '' },
    // stale docId AND no title match: the library does not ship this document
    { id: 4, name: 'Missing topic', docId: 98, parentId: 2, leaf: 0, section: '' },
  ];
  const index = {
    tocColumns: TOC_COLUMNS,
    docsColumns: ['id', 'title', 'path', 'doc'],
    parents: [0, 1, 2],
    branchParents: [0, 1, 2],
    docIds: [5],
    titles: [['Terms', 5]],
  };
  const out = classifyTocRows(rows, index);
  assert.deepEqual(out.map(r => r.kind), ['group', 'group', 'article', 'unavailable']);
  assert.equal(out[2].docKey, '5', 'a stale docId must resolve through a unique title');
  assert.equal(out[3].docKey, null, 'an unresolvable row must never invent a document');
});

test('anchors: a document row whose only children are anchors stays an article', async () => {
  const { classifyTocRows, isExpandableTocRow, opensDocument } = await load();
  const rows = [
    { id: 1, name: 'Allergy', docId: 0, parentId: 0, leaf: 1, section: '' },
    { id: 2, name: 'Rhinitis', docId: 7, parentId: 1, leaf: 1, section: '' },
    { id: 3, name: 'Introduction', docId: 7, parentId: 2, leaf: 0, section: 'A1' },
    { id: 4, name: 'Pathophysiology', docId: 7, parentId: 2, leaf: 0, section: 'A2' },
  ];
  const index = {
    tocColumns: TOC_COLUMNS,
    parents: [0, 1, 2],
    branchParents: [0, 1],
    docIds: [7],
    titles: [],
  };
  const out = classifyTocRows(rows, index);
  assert.deepEqual(out.map(r => r.kind), ['group', 'article', 'anchor', 'anchor']);
  assert.equal(out[1].hasChildren, true, 'the article keeps its anchor children');
  assert.equal(isExpandableTocRow(out[1]), true);
  assert.equal(opensDocument(out[1]), true);
  assert.equal(opensDocument(out[0]), false, 'a group opens nothing');
});

test('a library with no section column can never produce anchors', async () => {
  const { classifyTocRows } = await load();
  const rows = [
    { id: 1, name: 'Head', docId: 0, parentId: 0, leaf: 1, section: 'A1' },
    { id: 2, name: 'Skull', docId: 11, parentId: 1, leaf: 1, section: 'A2' },
  ];
  const index = {
    tocColumns: ['id', 'name', 'docId', 'parentId', 'leaf'],
    parents: [1],
    branchParents: [1],
    docIds: [11],
    titles: [],
  };
  const out = classifyTocRows(rows, index);
  assert.deepEqual(out.map(r => r.kind), ['group', 'article'], 'section values must be ignored when the column does not exist');
});

test('an ambiguous document title is never guessed', async () => {
  const { classifyTocRows } = await load();
  const rows = [{ id: 1, name: 'Tuberculosis', docId: 0, parentId: 0, leaf: 0, section: '' }];
  // db_toc_index omits titles that map to more than one document.
  const index = { tocColumns: TOC_COLUMNS, parents: [], branchParents: [], docIds: [4, 9], titles: [] };
  const out = classifyTocRows(rows, index);
  assert.equal(out[0].kind, 'unavailable');
  assert.equal(out[0].docKey, null);
});

test('leaf is never consulted: flipping it changes nothing', async () => {
  const { classifyTocRows } = await load();
  const index = {
    tocColumns: TOC_COLUMNS,
    parents: [0, 1],
    branchParents: [0],
    docIds: [3],
    titles: [],
  };
  const base = [
    { id: 1, name: 'Root', docId: 0, parentId: 0, section: '' },
    { id: 2, name: 'Leaf', docId: 3, parentId: 1, section: '' },
  ];
  const flipped = base.map(r => ({ ...r, leaf: r.id === 1 ? 0 : 1 }));
  const original = base.map(r => ({ ...r, leaf: r.id === 1 ? 1 : 0 }));
  assert.deepEqual(
    classifyTocRows(original, index).map(r => r.kind),
    classifyTocRows(flipped, index).map(r => r.kind),
  );
});

test('anchor section values: "1" and blank are absent, anything else is an anchor', async () => {
  const { isAnchorSection } = await load();
  for (const absent of [null, undefined, '', '  ', '1', 1]) assert.equal(isAnchorSection(absent), false, `"${absent}" is not an anchor`);
  for (const present of ['A1', 'A17SH01', 'sec-2', '  A1 ']) assert.equal(isAnchorSection(present), true, `"${present}" is an anchor`);
});

test('the reader maps TOC rows through the classifier, not through leaf', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'session-services.js'), 'utf8');
  assert.match(src, /import \{ classifyTocRows, normalizeTocIndex \} from "\.\/toc-classify\.js";/);
  assert.match(src, /mapTOCRows\(e, t, index\)/, 'mapTOCRows must receive the database index');
  assert.match(src, /classifyTocRows\(raw, index\)/);
  assert.doesNotMatch(src, /"amboss" === e\.platform && 0 === Number/, 'the publisher-keyed docId hack must be gone');
  assert.doesNotMatch(src, /mapTOCRows\(e, t\)/, 'no caller may map TOC rows without the index');
  assert.match(src, /async getTocIndex\(e\)/, 'the index must be built once per open database');
  assert.match(src, /tocColumnMap\(e, index\)/, 'TOC column roles must come from the probed column list');
});
