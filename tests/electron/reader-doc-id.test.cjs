// reader-doc-id.test.cjs - doc-id search and header label contract.
//
// DatabaseReaderAdapter.js imports the vendor runtime, so the reader cannot be
// executed under Node. The two pure helpers are extracted and executed, and
// the wiring around them is pinned by source anchors.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const ADAPTER = fs.readFileSync(path.join(ASSETS, 'DatabaseReaderAdapter.js'), 'utf8');

function between(source, start, end) {
    const from = source.indexOf(start);
    assert.ok(from >= 0, `missing start marker: ${start}`);
    const to = source.indexOf(end, from + start.length);
    assert.ok(to > from, `missing end marker: ${end}`);
    return source.slice(from, to);
}

function loadFunction(name) {
    const source = between(ADAPTER, `function ${name}`, '\n}');
    return new Function(`${source}\n}; return ${name};`)();
}

const SIDEBAR = between(ADAPTER, 'function LibraryNavigationSidebar', '\n\nSeparator.displayName');
const ARTICLE_PANE = between(ADAPTER, 'function ArticleReaderPane', 'function ReaderTopBar');
const TOP_BAR = between(ADAPTER, 'function ReaderTopBar', 'function ReaderSettingsModal');

// ---- doc-id detection ----------------------------------------------------

test('a doc-id query is bare digits, #digits or doc:digits, and nothing else', () => {
    const parseDocIdQuery = loadFunction('parseDocIdQuery');
    assert.equal(parseDocIdQuery('123'), 123);
    assert.equal(parseDocIdQuery('#123'), 123);
    assert.equal(parseDocIdQuery('doc:123'), 123);
    assert.equal(parseDocIdQuery('  #42  '), 42);
    assert.equal(parseDocIdQuery('DOC: 7'), 7);
    // Ordinary text stays a text search.
    assert.equal(parseDocIdQuery('tuberculosis'), null);
    assert.equal(parseDocIdQuery('123abc'), null);
    assert.equal(parseDocIdQuery('abc123'), null);
    assert.equal(parseDocIdQuery('doc:'), null);
    assert.equal(parseDocIdQuery('#'), null);
    assert.equal(parseDocIdQuery(''), null);
    assert.equal(parseDocIdQuery('   '), null);
    assert.equal(parseDocIdQuery(null), null);
    assert.equal(parseDocIdQuery(undefined), null);
});

// ---- header doc id -------------------------------------------------------

test('the header doc id is shown only for a real id, never a placeholder', () => {
    const readableDocId = loadFunction('readableDocId');
    assert.equal(readableDocId(42), '42');
    assert.equal(readableDocId('42'), '42');
    assert.equal(readableDocId('abc-7'), 'abc-7');
    for (const placeholder of ['', '   ', 'unknown', 'UNKNOWN', 'null', 'undefined', 'NaN', null, undefined]) {
        assert.equal(readableDocId(placeholder), '', `placeholder ${String(placeholder)} must be omitted`);
    }
});

test('the reader top bar renders a compact Doc # label, not the article title row', () => {
    // The doc id left the title row: the article header shows only the title.
    assert.doesNotMatch(ARTICLE_PANE, /Doc #/);
    assert.doesNotMatch(ARTICLE_PANE, /headerDocId/);
    // It now lives in the sticky top bar, fed by the same pure helper.
    assert.match(TOP_BAR, /docId: docId = ""/);
    assert.match(TOP_BAR, /docId && n\.jsx\("span", \{/);
    assert.match(TOP_BAR, /children: `Doc #\$\{docId\}`/);
    assert.match(TOP_BAR, /title: "Document id"/);
    assert.match(ADAPTER, /docId: readableDocId\(article && article\.id\)/);
    // Muted theme tokens, not a hard-coded colour.
    assert.match(TOP_BAR, /color: "var\(--reader-text-secondary\)"/);
});

// ---- doc-id search -------------------------------------------------------

test('a doc-id search uses getDocument on the selected library only', () => {
    // The one lookup passes this sidebar's own databaseConfig (h).
    assert.equal((SIDEBAR.match(/readerService\.getDocument\(/g) || []).length, 1);
    assert.match(SIDEBAR, /readerService\.getDocument\(h, id\)/);
    // No second library id is ever introduced for the lookup.
    assert.doesNotMatch(SIDEBAR, /getDocument\((?!h,)/);
    // Without a selected library there is no lookup at all.
    assert.match(SIDEBAR, /if \(!h\?\.id\) \{ setDocIdLookup\(\{ id: id, status: "missing", title: "" \}\); return; \}/);
    // A doc-id query does not run the text search.
    assert.match(SIDEBAR, /null !== parseDocIdQuery\(searchQuery\)\) \{ setTocSearchResults\(\[\]\); return; \}/);
    assert.match(SIDEBAR, /readerService\.searchTOC\(h, searchQuery\.trim\(\)\)/);
});

test('the search list shows a found row, a not-found message, and no empty list', () => {
    assert.match(SIDEBAR, /const docId = parseDocIdQuery\(searchQuery\);/);
    assert.match(SIDEBAR, /children: `Open document #\$\{docId\}`/);
    assert.match(SIDEBAR, /onClick: \(\) => m && m\(String\(docId\)\)/);
    assert.match(SIDEBAR, /children: `Document #\$\{docId\} not found`/);
    assert.match(SIDEBAR, /children: `Looking up document #\$\{docId\}\.\.\.`/);
});
