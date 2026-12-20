const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function readQbankSource() {
  return fs.readFileSync(
    path.join(process.cwd(), 'public', 'assets', 'qbank.js'),
    'utf8'
  );
}

function countOccurrences(src, snippet) {
  return src.split(snippet).length - 1;
}

test('ArticleReaderModal accepts initialDocId and libraryConfig', () => {
  const src = readQbankSource();

  assert.match(
    src,
    /function ArticleReaderModal\(\{isOpen: isOpen, onClose: onClose, initialArticleTitle: initialArticleTitle, initialDocId: initialDocId, libraryConfig: libraryConfig, bankPath: bankPath\}\)/
  );
});

test('a supplied libraryConfig is used directly and skips the linked-library lookup', () => {
  const src = readQbankSource();
  const branchStart = src.indexOf('if (libraryConfig) {');
  assert.notEqual(branchStart, -1, 'expected a libraryConfig branch in the resolution effect');
  const branchEnd = src.indexOf('const resolved = await resolveReferenceLibrary(bankPath);', branchStart);
  assert.notEqual(branchEnd, -1, 'expected the linked-library lookup after the branch');
  const branch = src.slice(branchStart, branchEnd);

  assert.match(branch, /ft\.getConfig\(libraryId\)/, 'should check whether the library is already registered');
  assert.match(branch, /ft\.registerDatabase\(libraryConfig\)/, 'should register the supplied config when needed');
  assert.match(branch, /setLibraryDbId\(libraryId\)/, 'should set the db id to the supplied config id');
  assert.match(branch, /libraryName: libraryConfig\.name \|\| libraryId/, 'should report the library name');
  assert.match(branch, /return void/, 'should return before resolveReferenceLibrary runs');
});

test('initialDocId opens the exact document by id, never by title search', () => {
  const src = readQbankSource();

  // Title path is skipped whenever a doc id was requested.
  const titleStart = src.indexOf('libraryDbId && !initialDocId && initialArticleTitle');
  assert.notEqual(titleStart, -1, 'title open must be guarded by !initialDocId');
  const titleEffect = src.slice(
    titleStart,
    src.indexOf('}, [ libraryDbId, initialDocId, initialArticleTitle, tocEntries, remapLibraryAssetPrefix ]', titleStart)
  );
  assert.match(titleEffect, /ft\.search\(libraryDbId, initialArticleTitle/, 'title path keeps its search');

  // Direct path reads the doc id and performs no search.
  const docStart = src.indexOf('lastInitialDocIdRef.current === initialDocId');
  assert.notEqual(docStart, -1, 'expected a once-per-doc-id ref guard');
  const docEffect = src.slice(
    docStart,
    src.indexOf('}, [ isOpen, libraryDbId, initialDocId, remapLibraryAssetPrefix ]', docStart)
  );
  assert.match(docEffect, /ft\.getDocument\(libraryDbId, initialDocId\)/);
  assert.doesNotMatch(docEffect, /ft\.search\(/, 'must not search by title when initialDocId is supplied');
  assert.match(docEffect, /setCurrentArticle\(\{/, 'should reuse the title path state update');
});

test('the doc-id guard resets on close and on id change', () => {
  const src = readQbankSource();

  assert.match(src, /lastInitialDocIdRef\.current = null;\s*\}, \[ initialDocId \]\)/);
  assert.match(src, /isOpen \|\| \(lastInitialTitleRef\.current = null, lastInitialDocIdRef\.current = null\)/);
});

test('citation chips are buttons wired to onOpenCitation', () => {
  const src = readQbankSource();

  assert.match(src, /onToggleLibrary: onToggleLibrary, onOpenCitation: onOpenCitation, className: className/);
  assert.match(src, /message\.citations\.map\(citation => s\.jsx\("button", \{/);
  assert.match(src, /disabled: !onOpenCitation/);
  assert.match(src, /onClick: onOpenCitation \? \(\) => onOpenCitation\(citation\.docId\) : void 0/);

  // Label and tooltip are unchanged.
  assert.ok(
    src.includes('children: citation.title ? `Docs #${citation.docId} · ${citation.title}` : `Docs #${citation.docId}`')
  );
  assert.ok(
    src.includes('title: citation.title ? `Retrieved document: ${citation.title}` : `Retrieved document ${citation.docId}`')
  );
});

test('every AI tab mount gets onOpenCitation and every citation target comes from the selected library', () => {
  const src = readQbankSource();

  assert.equal(countOccurrences(src, 'onOpenCitation: openCitation'), 3, 'all three session screens pass the handler');
  assert.equal(countOccurrences(src, 'openCitation = i.useCallback'), 3, 'all three session screens define it');
  assert.equal(
    countOccurrences(src, 'const config = aiLibrary.selected?.config;'),
    3,
    'the config must come from the selected library, never from model text'
  );
  assert.equal(
    countOccurrences(src, '[citationTarget, setCitationTarget] = i.useState(null)'),
    3,
    'each session screen owns a citation target'
  );
  assert.equal(
    countOccurrences(src, 'setCitationTarget(null);\n    }, [ aiLibrary.libraryKey ]);'),
    3,
    'a library change clears the citation target'
  );
});

test('ArticleReaderModal mounts receive the citation target and clear it on close', () => {
  const src = readQbankSource();

  assert.equal(countOccurrences(src, 'initialDocId: citationTarget?.docId'), 6);
  assert.equal(countOccurrences(src, 'libraryConfig: citationTarget?.config'), 6);
  assert.equal(
    countOccurrences(src, 'setIsLibraryArticleOpen(!1), setCitationTarget(null);'),
    2,
    'session reader mounts clear the target on close'
  );
  assert.equal(
    countOccurrences(src, 'setIsLibraryArticleOpen(!1), setLibraryArticleTitle(void 0), setCitationTarget(null);'),
    2,
    'results reader mounts clear the target on close'
  );
  assert.equal(
    countOccurrences(src, 'onClose: () => setCitationTarget(null)'),
    2,
    'the Amboss reader mounts clear the target on close'
  );
});
