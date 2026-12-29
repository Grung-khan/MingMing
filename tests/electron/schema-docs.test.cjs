// schema-docs.test.cjs — the database schema docs are published in this repo
// under schema/ (they used to live only in the distribution repo, which is
// DMCA-blocked, leaving packagers with nowhere to look).
//
// Pins: every schema file exists, the README links the local folder (not the
// blocked repo), and no publisher brand names appear in the published prose.
// Literal routing tokens/filenames that packages must use verbatim (adapter
// values, db filenames, code paths) are exempt by design — see AGENTS.md.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SCHEMA_DIR = path.join(process.cwd(), 'schema');

const EXPECTED_FILES = [
  'README.md',
  'schema-qbank.md',
  'schema-article.md',
  'schema-supplemental-article.md',
  'schema-drug-reference.md',
  'schema-clinical-workflow.md',
  'schema-flashcard.md',
  'schema-ccs.md',
  'manifest-template.json',
];

test('all schema docs are published in the code repo', () => {
  for (const file of EXPECTED_FILES) {
    const full = path.join(SCHEMA_DIR, file);
    assert.ok(fs.existsSync(full), `schema/${file} must exist`);
    assert.ok(fs.statSync(full).size > 0, `schema/${file} must not be empty`);
  }
});

test('manifest template is valid JSON with routing fields', () => {
  const tpl = JSON.parse(fs.readFileSync(path.join(SCHEMA_DIR, 'manifest-template.json'), 'utf8'));
  assert.equal(tpl.type, 'qbank');
  assert.equal(tpl.adapter, 'qbank');
  assert.ok(tpl.primaryDb, 'template must declare primaryDb');
});

test('README links the local schema folder, not the blocked repo', () => {
  const readme = fs.readFileSync(path.join(process.cwd(), 'README.md'), 'utf8');
  assert.match(readme, /\[Database schema docs\]\(schema\/\)/, 'README must link the in-repo schema folder');
  assert.doesNotMatch(readme, /MingMing-releases\/tree\/master\/docs/, 'README must not link schema docs in the blocked repo');
});

test('schema docs teach the canonical adapter values (legacy accepted on read)', () => {
  const read = (file) => fs.readFileSync(path.join(SCHEMA_DIR, file), 'utf8');
  const clinical = read('schema-clinical-workflow.md');
  assert.match(clinical, /`adapter: "clinical-workflow"`/, 'clinical-workflow schema must teach the canonical adapter value');
  assert.match(clinical, /legacy `visualdx` also accepted/, 'clinical-workflow schema must note legacy acceptance');
  const drug = read('schema-drug-reference.md');
  assert.match(drug, /`drug-reference`/, 'drug-reference schema must teach the canonical adapter value');
  assert.match(drug, /legacy `lexi-drugs` also accepted/, 'drug-reference schema must note legacy acceptance');
  const supplemental = read('schema-supplemental-article.md');
  assert.match(supplemental, /`article-parts`/, 'supplemental-article schema must teach the canonical adapter value');
  assert.match(supplemental, /legacy\s+`uptodate` also accepted/, 'supplemental-article schema must note legacy acceptance');
});

test('published schema prose carries no publisher brand names', () => {
  // Literal legacy routing tokens (e.g. `amboss`, `visualdx`) appear only as
  // backticked accepted-on-read adapter/appearance values — exempt by design.
  // Strip those inline-code tokens, then ban remaining brand prose.
  const brandRe = /amboss|uworld|lexicomp|\bnbme\b|uptodate|visualdx|access-medicine|lexi-drugs/i;
  for (const file of EXPECTED_FILES) {
    const raw = fs.readFileSync(path.join(SCHEMA_DIR, file), 'utf8');
    const text = raw.replace(/`[^`]*`/g, ''); // exempt literal routing tokens/filenames in code spans
    assert.doesNotMatch(text, brandRe, `schema/${file} must use generalized terms, not publisher brands`);
  }
});
