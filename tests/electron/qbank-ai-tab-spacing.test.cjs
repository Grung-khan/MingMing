const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (file) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');
const qbank = () => read('public/assets/qbank.js');
const styles = () => read('public/assets/mm-ui-legacy.css');

// First matching rule block for a selector. Good enough for the flat rules in
// mm-ui-legacy.css and keeps the anchors independent of formatting.
const rule = (source, selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = source.match(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`));
  assert.ok(match, `missing CSS rule ${selector}`);
  return match[1];
};

test('the split-pane wrapper adds no horizontal padding', () => {
  const src = qbank();

  assert.ok(
    !src.includes('px-4 sm:px-6 md:px-8 py-0 h-full flex flex-col min-h-0'),
    'the explanation split-pane wrapper must not pad horizontally'
  );
  assert.ok(src.includes('className: "py-0 h-full flex flex-col min-h-0"'));
  // The question column keeps its own gutter; only the explanation pane lost it.
  assert.ok(src.includes('max-w-4xl mx-auto px-4 sm:px-6 md:px-8 py-4 sm:py-6 md:py-8 space-y-4'));
});

test('exactly one content pad of 16px', () => {
  const css = styles();
  const src = qbank();

  assert.match(rule(css, '.mm-explanation-tabs'), /--mm-exp-pad: 16px;/);
  assert.match(rule(css, '.mm-explanation-tabs--pane'), /--mm-exp-pad: 16px;/);
  assert.match(rule(css, '.mm-explanation-tabs-bar'), /padding-inline: var\(--mm-exp-pad\);/);
  assert.ok(!src.includes('"--mm-exp-pad": "0px"'), 'pane mode must not override the pad to zero');
});

test('the thread owns the scrollbar and each content row owns the pad', () => {
  const css = styles();
  const thread = rule(css, '.mm-ai-thread');

  assert.match(thread, /padding-inline: 0;/);
  assert.match(thread, /overflow-x: hidden;/);
  assert.match(thread, /min-width: 0;/);
  assert.doesNotMatch(thread, /padding-inline: var\(--mm-exp-pad\)/);

  const rows = rule(css, '.mm-ai-thread > *');
  assert.match(rows, /padding-inline: var\(--mm-exp-pad/);
  assert.match(rows, /min-width: 0;/);
});

test('the composer keeps the content pad and clips sideways overflow', () => {
  const css = styles();
  const src = qbank();
  const composer = rule(css, '.mm-ai-composer');

  assert.match(composer, /overflow-x: hidden;/);
  assert.match(composer, /min-width: 0;/);
  // The strip inherits the pane; it never paints its own surface.
  assert.match(composer, /background: transparent;/);
  assert.match(rule(css, '.mm-ai-composer-row'), /min-width: 0;/);
  assert.match(rule(css, '.mm-ai-composer-field'), /transition: border-color/);
  assert.match(rule(css, '.mm-ai-composer-field:focus-within'), /border-color: var\(--mm-exp-accent\);/);

  const start = src.indexOf('"mm-ai-composer flex');
  assert.ok(start >= 0, 'composer mount exists');
  const mount = src.slice(start, src.indexOf('mm-ai-composer-row', start));
  assert.match(mount, /paddingInline: "var\(--mm-exp-pad\)"/);
  assert.doesNotMatch(mount, /backgroundColor: "var\(--mm-exp-surface\)"/, 'the strip paints no surface');
  assert.match(src, /mm-ai-composer-field[^"]*rounded-lg border[\s\S]{0,200}backgroundColor: "var\(--mm-exp-surface\)"/, 'the field is the elevated surface');
});

test('the Explanation tab content uses the same pad as the AI tab', () => {
  const src = qbank();
  const review = src.slice(src.indexOf('function ReviewExplanationPanel('), src.indexOf('function ReviewItemStatusBar('));

  assert.match(
    review,
    /explanation: s\.jsx\("div", \{\s*className: "space-y-3",\s*style: \{\s*userSelect: "text",\s*paddingInline: "var\(--mm-exp-pad\)"/,
    'the DB explanation wrapper carries the shared pad'
  );

  const nbme = src.slice(src.indexOf('function NbmeExplanationPanel('), src.indexOf('function QuestionStemAndChoices('));
  assert.match(nbme, /className: "py-6 leading-relaxed"/);
  assert.match(nbme, /paddingInline: "var\(--mm-exp-pad, 24px\)"/, 'the plain NBME fallback keeps its 24px gutter');
});

test('every flex chain in the AI tab can shrink', () => {
  const src = qbank();

  assert.match(src, /mm-ai-thread min-h-0 space-y-2 py-2 min-w-0/);
  assert.match(src, /className: "flex justify-end min-w-0"/);
  assert.match(src, /className: "mm-ai-composer flex flex-col gap-1 py-1\.5 flex-shrink-0"/);
  assert.match(src, /className: "mm-ai-msg max-w-\[90%\] min-w-0 break-words"/);
});

test('tables and code keep their own horizontal scrollers', () => {
  const css = styles();

  assert.match(rule(css, '.mm-ai-table-wrap'), /overflow-x: auto;/);
  assert.match(rule(css, '.mm-ai-markdown pre'), /overflow-x: auto;/);
  // Prose still breaks long tokens instead of scrolling the thread.
  assert.match(rule(css, '.mm-ai-markdown'), /overflow-wrap: anywhere;/);
});
