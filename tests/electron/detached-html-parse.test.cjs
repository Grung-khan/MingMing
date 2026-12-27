// detached-html-parse.test.cjs — HTML parsing for extraction must not trigger
// network side effects.
//
// WHY: assigning untrusted HTML to `document.createElement("div").innerHTML`
// causes the browser to fetch subresources (<img src/srcset>, etc.) during the
// parse. That is a network side effect from content that was only meant to be
// read. `new DOMParser().parseFromString(html, "text/html")` builds an inert
// document (no browsing context) that never fetches subresources, while
// selectors, attributes and textContent still work identically. Rendering into
// live, displayed DOM is intentional and is NOT converted here.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const A = (...p) => path.join(process.cwd(), 'public', 'assets', ...p);
const read = f => fs.readFileSync(f, 'utf8');

const qbank = read(A('qbank.js'));
const dbra = read(A('DatabaseReaderAdapter.js'));

function windowAround(haystack, anchor, before, after, label) {
  const i = haystack.indexOf(anchor);
  assert.ok(i >= 0, `anchor not found for ${label}: ${anchor.slice(0, 80)}`);
  return haystack.slice(Math.max(0, i - before), i + after);
}

function assertInertParse(haystack, anchor, before, after, label) {
  const s = windowAround(haystack, anchor, before, after, label);
  assert.match(s, /new DOMParser\(\)\.parseFromString\(/, `${label} must parse with DOMParser (inert)`);
  assert.doesNotMatch(s, /document\.createElement\("div"\)/, `${label} must not create a detached div for parsing`);
  // The old dangerous pattern: create a div then assign .innerHTML = <html>.
  assert.doesNotMatch(s, /createElement\("div"\);\s*[\s\S]{0,40}\.innerHTML\s*=/, `${label} must not assign innerHTML on a detached div`);
}

// Each case: source, unique anchor, look-back chars, look-ahead chars, label.
// Window must cover both the DOMParser parse and the helper's extraction logic.
const CASES = [
  { src: () => qbank, anchor: 'function htmlToPlainText(e) {', before: 0, after: 220,
    label: 'qbank.htmlToPlainText' },
  { src: () => qbank, anchor: 'function extractHtmlTableSummary(e) {', before: 0, after: 520,
    label: 'qbank.extractHtmlTableSummary table-summary parse' },
  { src: () => qbank, anchor: 'r = e.imageUrls ?? function(e) {', before: 0, after: 320,
    label: 'qbank.extractHtmlTableSummary image-url parse' },
  { src: () => qbank, anchor: 'const c = function(e) {', before: 0, after: 420,
    label: 'qbank.walkthroughPdf table parse' },
  { src: () => qbank, anchor: 't.querySelectorAll("figure").forEach(e => e.remove()),', before: 260, after: 200,
    label: 'qbank.walkthroughPdf question-text strip parse' },
  { src: () => qbank, anchor: 'let t = e.replace(/<img[^>]*>/gi, "");', before: 0, after: 320,
    label: 'qbank.walkthroughPdf answer-choice strip parse' },
  { src: () => qbank, anchor: 'const i = n.querySelector("img");', before: 260, after: 160,
    label: 'qbank.referenced-graphic lookup parse' },
  { src: () => qbank, anchor: 'const o = n.querySelectorAll("img");', before: 260, after: 160,
    label: 'qbank.flashcard question-image extraction parse' },
  { src: () => qbank, anchor: 'const d = i.querySelectorAll("img");', before: 260, after: 160,
    label: 'qbank.flashcard explanation-image extraction parse' },
  { src: () => dbra, anchor: 'if (maxLength && function(e) {', before: 0, after: 260,
    label: 'dbra.NotebookRichEditor length-measure parse' },
  { src: () => dbra, anchor: "if (!I?.questionText) return;", before: 0, after: 260,
    label: 'dbra.NotebookRichEditor questionText image-src parse' },
  { src: () => dbra, anchor: 'function probeCollapsibleSections(html) {', before: 0, after: 320,
    label: 'dbra.probeCollapsibleSections parse' },
  { src: () => dbra, anchor: 'const o = n.textContent || "", s = articleHighlightsStore.createTextAnchor(o, a.startOffset, a.endOffset);', before: 260, after: 40,
    label: 'dbra.syncHighlights text-anchor parse' },
  { src: () => dbra, anchor: 'const rewriteLocalImages = r.useCallback(e => {', before: 0, after: 420,
    label: 'dbra.rewriteLocalImages parse' },
  { src: () => dbra, anchor: 'const n = function(e, capable) {', before: 0, after: 320,
    label: 'dbra.prepareSectionHtml collapsible-section parse' },
  { src: () => dbra, anchor: 'const a = collapseBoldParagraphs(o), s = new DOMParser()', before: 0, after: 220,
    label: 'dbra.highlight-range text matching parse' },
];

for (const c of CASES) {
  test(`${c.label} uses inert DOMParser parsing (no detached innerHTML fetch)`, () => {
    assertInertParse(c.src(), c.anchor, c.before, c.after, c.label);
  });
}

test('qbank.js has no detached-div innerHTML parse sites left', () => {
  // Any remaining createElement("div") in qbank.js would be suspicious; the
  // known non-parse createElements are mark/style nodes only.
  assert.doesNotMatch(qbank, /document\.createElement\("div"\)/, 'qbank.js should not create detached divs (parse sites were converted)');
});

test('DatabaseReaderAdapter.js converted parse sites do not use detached-div innerHTML', () => {
  // DBRA still has legitimate createElement("div") for DOM construction (table
  // wrappers, section bodies) and a live-editor render sink; assert the
  // specific dangerous pattern (create a div then assign .innerHTML = <html>)
  // is gone from the converted helpers by checking each anchor window above.
  // This test guards the two render sinks we intentionally left alone.
  const editorSync = windowAround(dbra, 'if (t && value !== lastValueRef.current) {', 0, 260, 'dbra editor sync render sink');
  assert.match(editorSync, /t\.innerHTML = gt\(value \|\| "", "BASIC"\)/, 'live editor sync must remain a render sink');
  const editorRestore = windowAround(dbra, 'lastHtmlRef.current, void function(e) {', 120, 160, 'dbra editor restore render sink');
  assert.match(editorRestore, /e\.innerHTML = lastHtmlRef\.current/, 'live editor restore must remain a render sink');
});
