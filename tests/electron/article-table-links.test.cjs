const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

// v0.14.10 — table-reference resolution guard.
//
// An article links its tables as "table N" with either a same-document anchor
// (`#12345`) or a bare numeric id (`12345`). Those ids can be stale, can name
// an unrelated keyword span, or can point at a different table than the label
// claims. Resolution must therefore be strict: exact id AND a real table
// target, otherwise nothing opens.
//
// The helpers are deliberately DOM-free so they can be exercised here with a
// minimal fake tree.

const MOD = path.join(process.cwd(), 'public', 'assets', 'article-table-links.js');
const ADAPTER = path.join(process.cwd(), 'public', 'assets', 'DatabaseReaderAdapter.js');

// --- minimal fake element tree -------------------------------------------
function element(tagName, opts = {}) {
  const node = {
    tagName: String(tagName).toUpperCase(),
    children: opts.children || [],
    textContent: opts.text || '',
    id: opts.id || null,
    classList: opts.classes || [],
  };
  node.getAttribute = (name) => (name === 'id' ? node.id : null);
  node.querySelectorAll = (sel) => {
    const out = [];
    const wantTag = /^[a-z]+$/i.test(sel) ? sel.toUpperCase() : null;
    const wantId = sel === '[id]';
    const walk = (n) => {
      for (const child of n.children || []) {
        if (wantTag && child.tagName === wantTag) out.push(child);
        if (wantId && child.id) out.push(child);
        walk(child);
      }
    };
    walk(node);
    return out;
  };
  node.querySelector = (sel) => node.querySelectorAll(sel)[0] || null;
  return node;
}

function anchorOf(opts) {
  const kids = [];
  if (opts.icon) kids.push(element('span', { classes: ['article-icon-table'] }));
  const a = element('a', { children: kids, text: opts.text || '' });
  a.querySelector = (sel) => {
    if (sel === '.article-icon-table') {
      return kids.some((k) => k.classList.includes('article-icon-table')) ? kids[0] : null;
    }
    return null;
  };
  return a;
}

test('a "table N" anchor is recognized, other labels are not', async () => {
  const { isTableReferenceLink } = await import(pathToFileURL(MOD).href);

  assert.equal(isTableReferenceLink(anchorOf({ icon: true, text: 'table 1' })), true);
  assert.equal(isTableReferenceLink(anchorOf({ text: 'table 2' })), true);
  assert.equal(isTableReferenceLink(anchorOf({ text: '\u00a0table 3' })), true);
  assert.equal(isTableReferenceLink(anchorOf({ text: 'Table 12' })), true);

  assert.equal(isTableReferenceLink(anchorOf({ text: 'Table of contents' })), false);
  assert.equal(isTableReferenceLink(anchorOf({ text: 'figure 2' })), false);
  assert.equal(isTableReferenceLink(anchorOf({ text: 'tabular summary' })), false);
  assert.equal(isTableReferenceLink(null), false);
});

test('only a table, an image, or an unambiguous single-target wrapper is a target', async () => {
  const { isTableTargetElement } = await import(pathToFileURL(MOD).href);

  assert.equal(isTableTargetElement(element('table')), true);
  assert.equal(isTableTargetElement(element('img')), true);

  // A wrapper holding exactly one table — the common shape, including padding
  // like <br> and <p> around the table.
  const oneTable = element('div', {
    id: '31997',
    children: [
      element('br'),
      element('p', { children: [element('strong', { text: 'Antibiotic prophylaxis' })] }),
      element('table', { children: [element('tbody')] }),
    ],
  });
  assert.equal(isTableTargetElement(oneTable), true);

  // A table shipped as a bitmap.
  const oneImage = element('div', { id: 'L100432_png', children: [element('img')] });
  assert.equal(isTableTargetElement(oneImage), true);

  // A keyword span / heading is not a table target, even when its id matches.
  assert.equal(isTableTargetElement(element('span', { id: '90948', text: 'arthritis' })), false);
  assert.equal(isTableTargetElement(element('h2', { id: 'A329SH01', text: 'Pathology' })), false);

  // Ambiguity is refused rather than guessed.
  const twoTables = element('div', { children: [element('table'), element('table')] });
  assert.equal(isTableTargetElement(twoTables), false);
  const twoImages = element('div', { children: [element('img'), element('img')] });
  assert.equal(isTableTargetElement(twoImages), false);

  assert.equal(isTableTargetElement(null), false);
});

test('lookup matches the exact id and refuses stale or colliding ids', async () => {
  const { resolveTableReference } = await import(pathToFileURL(MOD).href);

  const tableDiv = element('div', { id: '36199', children: [element('table')] });
  const keywordSpan = element('span', { id: '90948', text: 'arthritis' });
  const heading = element('h2', { id: 'A329SH01', text: 'Pathology' });
  const plain = element('div', { id: '42' });
  const root = element('article', { children: [tableDiv, keywordSpan, heading, plain] });

  assert.equal(resolveTableReference(root, '36199'), tableDiv);
  assert.equal(resolveTableReference(root, '#36199'), null, 'the # prefix is stripped by the caller');
  assert.equal(resolveTableReference(root, '90948'), null, 'keyword-span collision must not resolve');
  assert.equal(resolveTableReference(root, 'A329SH01'), null, 'heading collision must not resolve');
  assert.equal(resolveTableReference(root, '42'), null, 'empty container is not a table target');
  assert.equal(resolveTableReference(root, '70520'), null, 'stale packaging id resolves to nothing');
  assert.equal(resolveTableReference(root, ''), null);
  assert.equal(resolveTableReference(null, '36199'), null);
});

test('the reader routes table links through the strict resolver', () => {
  const src = fs.readFileSync(ADAPTER, 'utf8');
  assert.match(src, /isTableReferenceLink\(/, 'adapter must classify table anchors');
  assert.match(src, /resolveTableReference\(/, 'adapter must resolve them strictly');
  // No ordinal fallback: "table N" is never mapped to the Nth <table>.
  assert.doesNotMatch(src, /querySelectorAll\(\s*["']table["']\s*\)\s*\[\s*/, 'no ordinal table indexing');
});
