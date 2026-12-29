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

test('published schema prose carries no publisher brand names', () => {
  const brandRe = /amboss|uworld|lexicomp|\bnbme\b/i;
  for (const file of EXPECTED_FILES) {
    const text = fs.readFileSync(path.join(SCHEMA_DIR, file), 'utf8');
    assert.doesNotMatch(text, brandRe, `schema/${file} must use generalized terms, not publisher brands`);
  }
});
