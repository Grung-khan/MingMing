const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function read(rel) {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
}

const checker = read(path.join('public', 'assets', 'update-checker.js'));
const constants = read(path.join('public', 'assets', 'constants.js'));
const legacyCss = read(path.join('public', 'assets', 'mm-ui-legacy.css'));

test('update checker stores its keys in the shared LS_KEYS table', () => {
  assert.match(checker, /import \{ LS_KEYS \} from "\.\/constants\.js";/,
    'the classic-script key literals must come from the shared module');
  assert.match(constants, /UPDATE_AUTO_CHECK: "mm_update_auto_check"/);
  assert.match(constants, /UPDATE_LAST_PROMPT_DATE: "mm_update_last_prompt_date"/);
  assert.doesNotMatch(checker, /const LAST_PROMPT_DATE_KEY|const AUTO_CHECK_KEY/,
    'no second copy of the key names may live in update-checker.js');
});

test('update checker checks on every launch, not once per 24 hours', () => {
  assert.doesNotMatch(checker, /mm_update_last_check|LAST_CHECK_KEY/,
    'the 24h fetch cooldown must stay removed: every launch checks');
  assert.match(checker, /LS_KEYS\.UPDATE_LAST_PROMPT_DATE/,
    'the Ask later deferral key must be read from LS_KEYS');

  const guard = checker.indexOf('if (!manual && deferredRecently()) return;');
  const fetchAt = checker.indexOf('const latest = await fetchLatestRelease();');
  assert.notEqual(guard, -1, 'auto checks must stop only when deferred recently');
  assert.notEqual(fetchAt, -1, 'checkForUpdates must still fetch the latest release');
  assert.ok(guard < fetchAt, 'the Ask-later guard must run before the network request');
});

test('Ask later stores a timestamp so relaunches skip the check for 8 hours', () => {
  assert.match(checker, /const DEFER_MS = 8 \* 60 \* 60 \* 1000;/,
    'the deferral window must be 8 hours');
  assert.match(
    checker,
    /function markDeferred\(\)\s*\{\s*try\s*\{\s*localStorage\.setItem\(LS_KEYS\.UPDATE_LAST_PROMPT_DATE, String\(Date\.now\(\)\)\)/,
    'Ask later must persist a timestamp'
  );
  assert.match(
    checker,
    /function deferredRecently\(\)\s*\{[\s\S]*?localStorage\.getItem\(LS_KEYS\.UPDATE_LAST_PROMPT_DATE\)[\s\S]*?Date\.now\(\) - at < DEFER_MS/,
    'the guard must compare the stored timestamp against the 8-hour window'
  );
  const laterHandler = checker.slice(checker.indexOf('mm-update-later'));
  assert.match(laterHandler, /markDeferred\(\);/,
    'the Ask later button must call markDeferred');
});

test('toasts go through the mounted app Toaster, not window.toastApi', () => {
  assert.match(checker, /import \{ toastApi \} from "\.\/toast\.js";/);
  assert.match(checker, /toastApi\.message\(msg\)/);
  assert.doesNotMatch(checker, /window\.toastApi/);
  const toast = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'toast.js'), 'utf8');
  assert.match(toast, /const AppToaster = /);
  assert.match(toast, /export \{ toastApi, AppToaster \};/);
});

test('update modal is class-based and cannot be made transparent by the theme safety net', () => {
  assert.ok(checker.includes('className = "mm-update-overlay"'));
  assert.ok(checker.includes('className = "mm-update-card"'));
  assert.doesNotMatch(checker, /background\s*:\s*var\(--bg-primary/,
    'inline --bg-primary backgrounds are rewritten to transparent by mm-ui-legacy.css');

  assert.match(legacyCss, /\.mm-update-overlay\s*\{[^}]*background:\s*var\(--bg-primary\)/,
    'the overlay must paint a solid app surface');
  assert.match(legacyCss, /\.mm-update-card\s*\{[^}]*background:\s*color-mix\(in srgb, var\(--accent-primary\) 4%, var\(--bg-primary\)\)/,
    'the card surface must be opaque in every theme');
  assert.match(legacyCss, /\.mm-update-overlay\s*\{[^}]*z-index:\s*1000000/,
    'the update prompt must sit above app dialogs');
});

// ---- changelog markdown + vertical sizing contract -------------------------

// The markdown block is pure (no DOM, no imports beyond escapeHtml), so it is
// extracted from the module and exercised directly - the same pattern the
// ai-markdown tests use for the vendor-dependent renderer.
function loadMarkdownBlock() {
  const startMarker = '// ---- update-notes markdown';
  const endMarker = '// ---- end update-notes markdown';
  const start = checker.indexOf(startMarker);
  const end = checker.indexOf(endMarker);
  assert.ok(start >= 0 && end > start, 'the markdown block must keep its sentinel comments for this test');

  const htmlUtils = read(path.join('public', 'assets', 'html-utils.js')).replace(/^export\s+/gm, '');
  const escapeHtml = new Function(`${htmlUtils}\nreturn escapeHtml;`)();

  const block = checker.slice(start, end);
  return new Function(
    'escapeHtml',
    `${block}\nreturn { renderUpdateNotesMarkdown, renderInlineMarkdown, applyUpdateModalLayout, UPDATE_MODAL_MAX_HEIGHT };`
  )(escapeHtml);
}

test('release notes render as markdown instead of one plain-text blob', () => {
  const { renderUpdateNotesMarkdown } = loadMarkdownBlock();
  const html = renderUpdateNotesMarkdown([
    '## What changed',
    '',
    '- **Fixed** the `crash` on start',
    '- Added [docs](https://example.com/x)',
    '',
    '1. First',
    '2. Second',
    '',
    'A plain paragraph.'
  ].join('\n'));

  assert.match(html, /<h2 class="mm-update-md-heading">What changed<\/h2>/);
  assert.match(html, /<ul class="mm-update-md-list"><li><strong>Fixed<\/strong> the <code class="mm-update-md-code">crash<\/code> on start<\/li>/);
  assert.match(html, /<a class="mm-update-md-link" href="https:\/\/example\.com\/x" target="_blank" rel="noopener noreferrer">docs<\/a>/);
  assert.match(html, /<ol class="mm-update-md-list"><li>First<\/li><li>Second<\/li><\/ol>/);
  assert.match(html, /<p class="mm-update-md-p">/);
});

test('release notes keep code fences literal and escaped', () => {
  const { renderUpdateNotesMarkdown } = loadMarkdownBlock();
  const html = renderUpdateNotesMarkdown('```js\nconst x = "<b>";\n```');

  assert.match(html, /<pre class="mm-update-md-pre"><code class="language-js">const x = &quot;&lt;b&gt;&quot;;<\/code><\/pre>/);
  assert.doesNotMatch(html, /<b>/);
});

test('release notes render hr, blockquote and emphasis', () => {
  const { renderUpdateNotesMarkdown } = loadMarkdownBlock();

  assert.match(renderUpdateNotesMarkdown('---'), /<hr class="mm-update-md-hr">/);
  assert.match(renderUpdateNotesMarkdown('> quoted *line*'), /<blockquote class="mm-update-md-quote">quoted <em>line<\/em><\/blockquote>/);
  assert.match(renderUpdateNotesMarkdown('a **bold** and *italic*'), /a <strong>bold<\/strong> and <em>italic<\/em>/);
});

test('release notes never emit raw HTML from the release body', () => {
  const { renderUpdateNotesMarkdown } = loadMarkdownBlock();
  const html = renderUpdateNotesMarkdown('<img src=x onerror="alert(1)"> <script>alert(2)</script> **<b>x</b>**');

  assert.doesNotMatch(html, /<img|<script|<b>/i, 'release text must never become markup');
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.match(html, /<strong>&lt;b&gt;x&lt;\/b&gt;<\/strong>/);
});

test('release notes only linkify http(s) targets', () => {
  const { renderUpdateNotesMarkdown } = loadMarkdownBlock();
  const html = renderUpdateNotesMarkdown('[click](javascript:alert(1)) [ok](https://safe.example/a)');

  assert.doesNotMatch(html, /href="javascript:/i);
  assert.doesNotMatch(html, /href="data:/i);
  assert.match(html, /\[click\]\(javascript:alert\(1\)\)/, 'an unsafe target stays plain text');
  assert.match(html, /href="https:\/\/safe\.example\/a"/);
});

test('update modal caps to the viewport and scrolls only the changelog body', () => {
  const { applyUpdateModalLayout, UPDATE_MODAL_MAX_HEIGHT } = loadMarkdownBlock();
  assert.equal(UPDATE_MODAL_MAX_HEIGHT, 'min(80vh, 720px)');

  const card = { style: {} };
  const notes = { style: {} };
  const head = { style: {} };
  const actions = { style: {} };
  card.querySelector = selector => (selector === '.mm-update-head' ? head : selector === '.mm-update-actions' ? actions : null);
  applyUpdateModalLayout(card, notes);

  assert.equal(card.style.maxHeight, 'min(80vh, 720px)', 'the card must adapt to the viewport height');
  assert.equal(card.style.display, 'flex');
  assert.equal(card.style.flexDirection, 'column');
  assert.equal(card.style.overflow, 'hidden', 'the card itself must not scroll: header and actions stay visible');
  assert.equal(notes.style.flex, '1 1 auto');
  assert.equal(notes.style.minHeight, '0');
  assert.equal(notes.style.maxHeight, 'none', 'the changelog must not be pinned to the old 320px cap');
  assert.equal(notes.style.overflowY, 'auto', 'the changelog body is the scrolling region');
  assert.equal(notes.style.whiteSpace, 'normal', 'markdown HTML must not be double-spaced by pre-wrap');
  assert.equal(head.style.flexShrink, '0', 'the header must stay visible');
  assert.equal(actions.style.flexShrink, '0', 'the action buttons must stay visible');
});

test('the update modal calls the markdown renderer and the layout contract', () => {
  assert.match(checker, /renderUpdateNotesMarkdown\(notesSource\)/);
  assert.match(checker, /applyUpdateModalLayout\(card, card\.querySelector\("\.mm-update-notes"\)\)/);
  assert.doesNotMatch(checker, /escapeHtml\(latest\.body/, 'the changelog body must not be escaped as plain text anymore');
  assert.match(checker, /class="mm-update-notes mm-update-notes--md"/);
});
