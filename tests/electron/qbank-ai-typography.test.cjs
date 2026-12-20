// qbank-ai-typography.test.cjs -- AI explanation/chat must read like the DB
// explanation: token-driven typography, real markdown blocks, selectable text,
// and highlighting that never corrupts the persisted DB explanation ranges.
//
// The renderer lives inside the large qbank module (it needs the whole vendor
// graph to import), so these are source-contract assertions in the same style
// as the rest of the qbank AI suite.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = (file) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');
const readQbank = () => read(path.join('public', 'assets', 'qbank.js'));
const readCss = () => read(path.join('public', 'assets', 'mm-ui-legacy.css'));

const markdownSource = () => {
  const src = readQbank();
  const start = src.indexOf('function RenderInlineMarkdown(');
  const end = src.indexOf('// ---- Explanation | AI tabs ----');
  assert.ok(start > -1 && end > start, 'markdown renderer block is present');
  return src.slice(start, end);
};

test('AI markdown typography is driven by the explanation tokens', () => {
  const css = readCss();
  const start = css.indexOf('.mm-ai-markdown {');
  assert.ok(start > -1, '.mm-ai-markdown rule exists');
  const rule = css.slice(start, css.indexOf('}', start));

  assert.match(rule, /font-family: var\(--mm-exp-font\)/);
  assert.match(rule, /font-size: var\(--mm-exp-size\)/);
  assert.match(rule, /line-height: var\(--mm-exp-line\)/);
  assert.match(rule, /color: var\(--mm-exp-fg\)/);
  assert.match(rule, /font-weight: 400/);
  assert.match(rule, /overflow-wrap: anywhere/);
  assert.match(rule, /-webkit-font-smoothing: antialiased/);

  const tabs = css.slice(css.indexOf('.mm-explanation-tabs {'), css.indexOf('}', css.indexOf('.mm-explanation-tabs {')));
  assert.match(tabs, /--mm-exp-font:/, 'the pane defines the family token');
  assert.match(tabs, /--mm-exp-size:/, 'the pane defines the size token');
  assert.match(tabs, /--mm-exp-line:/, 'the pane defines the line-height token');
});

test('AI prose, messages and explanation opt back into selection', () => {
  const css = readCss();
  const group = css.slice(css.indexOf('.mm-ai-markdown,\n.mm-ai-msg,\n.mm-ai-explanation {'));
  const rule = group.slice(0, group.indexOf('}'));

  assert.match(rule, /-webkit-user-select: text/);
  assert.match(rule, /user-select: text/);
  assert.match(rule, /-webkit-touch-callout: default/, 'coarse-pointer callout suppression must be undone');
});

test('the markdown renderer carries no hardcoded text sizes or accent headings', () => {
  const src = markdownSource();

  assert.doesNotMatch(src, /text-\[13px\]/);
  assert.doesNotMatch(src, /text-\[13\.5px\]/);
  assert.doesNotMatch(src, /text-\[15px\]/);
  assert.doesNotMatch(src, /text-\[12\.5px\]/);
  assert.doesNotMatch(src, /var\(--text-accent\)/);
  // Headings are real elements, not styled paragraphs.
  assert.match(src, /const HeadingTag = `h\$\{Math\.min\(headingLevel, 6\)\}`/);
  assert.match(src, /s\.jsx\(HeadingTag, \{/);
});

test('lists, quotes, code fences and links render as real markdown blocks', () => {
  const src = markdownSource();
  const css = readCss();

  assert.match(src, /function IsNumberedLine\(e\) \{\s*return \/\^\\s\*\\d\+\[\.\)\]\\s\+\/\.test\(e\);/);
  assert.match(src, /"ul" === pendingList\.type \? "ul" : "ol"/);
  assert.match(src, /s\.jsx\("blockquote", \{/);
  assert.match(src, /s\.jsx\("pre", \{/);
  assert.match(src, /className: language \? `language-\$\{language\}` : void 0/);
  assert.match(src, /rest\.match\(\/\\\[\(\[\^\\\]\]\+\)\\\]\\\(\(\[\^\)\\s\]\+\)\\\)\//);
  assert.match(src, /\/\^\(https\?:\|mailto:\)\/i\.test\(hit\.match\[2\]\)/, 'untrusted URLs are scheme-checked');

  assert.match(css, /\.mm-ai-markdown ul \{\s*list-style-type: disc;/);
  assert.match(css, /\.mm-ai-markdown ol \{\s*list-style-type: decimal;/);
  assert.match(css, /\.mm-ai-markdown li::marker/);
  assert.match(css, /\.mm-ai-markdown pre \{/);
});

test('tables keep a border, scroll horizontally and stripe with CSS', () => {
  const src = markdownSource();
  const css = readCss();

  assert.match(src, /className: "mm-ai-table-wrap"/);
  assert.match(src, /className: "mm-ai-table"/);
  assert.ok(!src.includes('odd:bg-transparent'), 'the dead Tailwind zebra classes are gone');
  assert.match(css, /\.mm-ai-table-wrap \{[^}]*overflow-x: auto;/s);
  assert.match(css, /\.mm-ai-table-wrap \{[^}]*border: 1px solid var\(--mm-exp-border\);/s);
  assert.match(css, /\.mm-ai-table tbody tr:nth-child\(even\)/);
});

test('AI text joins every highlight allowlist the DB explanation uses', () => {
  const src = readQbank();

  assert.match(
    src,
    /\.amboss-explanation-content, \.explanation-content, \.prose, \.mm-ai-markdown"\)\) continue;/,
    'collectRangeTextNodes accepts AI text'
  );
  assert.match(src, /\.amboss-explanation-content, \.mm-ai-markdown", o = a\.closest\(n\)/);
  assert.match(src, /\.nbme-explanation-content, \.mm-ai-markdown", t = \(\) =>/);
  assert.match(src, /\.uworld-explanation-content, \.mm-ai-markdown", t = \(\) =>/);
});

test('AI highlights are ephemeral and never touch the per-question store', () => {
  const src = readQbank();

  assert.ok(
    src.includes('const isAiSelection = u.some(({node: s}) => !!s.parentElement?.closest?.(".mm-ai-markdown"));'),
    'a selection is scoped to AI text when any collected node sits inside the markdown root'
  );
  assert.ok(src.includes('const anchor = isAiSelection ? null : anchorForRange(contentRef.current, anchorRange);'));
  assert.ok(src.includes('if (isAiSelection) x.forEach(mark => mark.setAttribute("data-highlight-ephemeral", "true")); else {'));
  assert.ok(
    src.indexOf('if (isAiMark) return;') > -1 &&
      src.indexOf('if (isAiMark) return;') < src.indexOf('const u = Zs.loadHighlights'),
    'clicking an AI mark must not splice a stored range'
  );

  // The only addHighlight call in applyHighlight sits in the non-AI branch.
  const apply = src.slice(src.indexOf('applyHighlight = i.useCallback'), src.indexOf('restoreHighlights = i.useCallback'));
  const addCalls = apply.match(/Zs\.addHighlight\(/g) || [];
  assert.equal(addCalls.length, 1);
  assert.ok(apply.indexOf('isAiSelection') < apply.indexOf('Zs.addHighlight('));
});

test('each AI chat message gets a Copy action', () => {
  const src = readQbank();

  assert.match(src, /copyMessage = i\.useCallback\(async message => \{/);
  assert.match(src, /navigator\.clipboard\.writeText\(message\.content \|\| ""\)/);
  assert.match(src, /"aria-label": "Copy AI answer"/);
  assert.match(src, /onClick: \(\) => copyMessage\(message\)/);
  assert.match(src, /copiedMessageId === message\.id \? "Copied" : "Copy"/);
});
