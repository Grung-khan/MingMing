const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Regression: both quiz skins must share the same HTML pipeline.
test('exam answers always render through SafeHtml, never raw text', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

  assert.doesNotMatch(src, /e\.isHtml \? s\.jsx\(SafeHtml/);
  assert.doesNotMatch(src, /isHtml: e\.answer_text\.includes/);
  assert.match(src, /tag: "span",[\s\S]{0,160}className: "exam-answer-content inline"/);
});

test('exam paragraph and list typography exists in the skin css', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.css'), 'utf8');

  assert.match(css, /\.exam-quiz \.exam-question-content p,\n\.exam-quiz \.exam-explanation-content p/);
  assert.match(css, /\.exam-quiz \.exam-question-content ul,\n\.exam-quiz \.exam-question-content ol,\n\.exam-quiz \.exam-explanation-content ul,\n\.exam-quiz \.exam-explanation-content ol/);
  assert.match(css, /\.exam-quiz \.exam-question-content li,\n\.exam-quiz \.exam-explanation-content li/);
});

test('local media links are visually distinct in exam and mingming content', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.css'), 'utf8');

  assert.match(css, /\.exam-question-content/);
  assert.match(css, /\.exam-answer-content/);
  assert.match(css, /\.exam-explanation-content/);
  assert.match(css, /text-decoration-style:dotted/);
  assert.match(css, /font-style:italic/);
  assert.match(css, /\[href\*="media" i\]/);
  assert.match(css, /\[href\$="\.jpg" i\]/);
});

test('clinical workflow condition content renders through SafeHtml, never raw html', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'ClinicalWorkflow.js'), 'utf8');

  assert.doesNotMatch(src, /dangerouslySetInnerHTML/);
  assert.doesNotMatch(src, /sanitizeAnchorTags/);
  assert.match(src, /r\.jsx\(SafeHtml, \{[\s\S]{0,160}sanitizeLevel: "MEDICAL_NO_LINKS"/);
});

test('image viewer defines a no-links medical sanitize level', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'ImageViewer.js'), 'utf8');

  assert.match(src, /MEDICAL_NO_LINKS/);
  assert.match(src, /MEDICAL_NO_LINKS\s*=\s*\{[\s\S]{0,80}FORBID_TAGS: \[ "a" \]/);
});

test('reader media captions render through SafeHtml, never raw html', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'DatabaseReaderAdapter.js'), 'utf8');

  assert.doesNotMatch(src, /__html: mediaCaption\.desc/);
  assert.match(src, /n\.jsx\(ft, \{\s*html: mediaCaption\.desc/);
});
