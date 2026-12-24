const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const SRC_PATH = path.join(process.cwd(), 'public', 'assets', 'session-services.js');
const LEXI_PATH = path.join(process.cwd(), 'public', 'assets', 'LexiDrugsDatabaseAdapter.js');

const src = fs.readFileSync(SRC_PATH, 'utf8');

// Resolve which class a method body actually lives on, walking the prototype chain.
function parseClasses(code) {
  const starts = Array.from(code.matchAll(/export class (\w+)(?: extends (\w+))?\s*\{/g))
    .map((m) => ({ name: m[1], extends: m[2] || null, start: m.index }));
  starts.forEach((c, i) => { c.end = i + 1 < starts.length ? starts[i + 1].start : code.length; });
  const out = {};
  for (const c of starts) {
    const own = new Set();
    for (const m of Array.from(code.slice(c.start, c.end).matchAll(/\n    (?:async )?(\w+)\s*\(/g))) {
      if (m[1] !== 'constructor') own.add(m[1]);
    }
    out[c.name] = { extends: c.extends, own, body: code.slice(c.start, c.end) };
  }
  return out;
}

// Extract a single method body (brace-matched) from a class body.
function methodBody(classBody, name) {
  const m = new RegExp('\\n    (?:async )?' + name + '\\(([^)]*)\\)\\s*\\{').exec(classBody);
  if (!m) return '';
  let i = m.index + m[0].length - 1, d = 0;
  while (i < classBody.length) {
    if (classBody[i] === '{') d += 1;
    else if (classBody[i] === '}') { d -= 1; if (d === 0) break; }
    i += 1;
  }
  return classBody.slice(m.index, i + 1);
}

const classes = parseClasses(src);
const lexiSrc = fs.readFileSync(LEXI_PATH, 'utf8');

function effective(name) {
  const set = new Set();
  let cur = name;
  const guard = new Set();
  while (cur && classes[cur] && !guard.has(cur)) {
    guard.add(cur);
    classes[cur].own.forEach((m) => set.add(m));
    cur = classes[cur].extends;
  }
  return set;
}

test('adapter class hierarchy is split into Library and QuestionBank contracts', () => {
  // Base + two contract bases exist and are exported.
  for (const name of ['BaseSessionAdapter', 'LibraryAdapter', 'QuestionBankAdapter']) {
    assert.ok(classes[name], `${name} must be exported from session-services.js`);
  }
  assert.equal(classes.LibraryAdapter.extends, 'BaseSessionAdapter');
  assert.equal(classes.QuestionBankAdapter.extends, 'BaseSessionAdapter');

  // Library family: article content (serves UpToDate + all generic libraries),
  // AccessMedicine, and Lexi-Drugs.
  assert.equal(classes.ArticleDatabaseAdapter.extends, 'LibraryAdapter');
  assert.equal(classes.AccessMedicineAdapter.extends, 'LibraryAdapter');

  // Question-bank family: ONE class. The three per-bank classes were deleted on
  // 2026-10-17 - platform is data, not a class identity.
  for (const gone of ['UworldAdapter', 'AmbossAdapter', 'NbmeAdapter']) {
    assert.equal(classes[gone], undefined,
      `${gone} must be deleted - all question banks share QuestionBankAdapter`);
  }

  // Lexi-Drugs is library content and belongs in the library contract.
  assert.match(
    lexiSrc,
    /class LexiDrugsDatabaseAdapter extends (LibraryAdapter|BaseAdapter)/,
    'LexiDrugsDatabaseAdapter must extend the library adapter'
  );
});

test('no contract method leaks between the library and question-bank families', () => {
  const library = effective('ArticleDatabaseAdapter');
  const qbank = effective('QuestionBankAdapter');

  // getMetadata and search are the methods both families implement.
  // getMetadata: both kinds of content can be counted.
  // search: both kinds of content can be searched - a library searches its
  // documents, a question bank its questions (db_search_questions, one row
  // per question, because a bank stores four Search rows per question).
  // processHtmlContent used to be shared too; it is now library-only. The
  // question-bank reader rewrites media paths through rewriteMediaSrc instead,
  // so a leftover copy on it would be dead code inviting another per-bank fork.
  const expectedShared = ['getMetadata', 'search'];
  // BaseSessionAdapter's cache surface is shared by both families BY DESIGN, so
  // exclude it - it is infrastructure, not contract.
  const base = effective('BaseSessionAdapter');
  const overlap = [...library].filter((m) => qbank.has(m) && !base.has(m)).sort();
  assert.deepEqual(overlap, expectedShared,
    `only getMetadata/search may exist in both families; found: ${overlap}`);

  // The real invariant: a library-only capability must never be a question-bank
  // capability, and vice versa. This is what stops the misleading 8/15 scoring.
  const libraryOnly = ['getDocument', 'getTOC', 'getTOCChildren', 'searchTOC'];
  for (const m of libraryOnly) {
    assert.equal(library.has(m), true, `library family must provide ${m}`);
    assert.equal(qbank.has(m), false, `question-bank family must NOT provide ${m}`);
  }
  const qbankOnly = ['getQuestions', 'getQuestionIds', 'getAnswerChoices', 'getDisciplines', 'getSystems', 'getTopics'];
  for (const m of qbankOnly) {
    assert.equal(qbank.has(m), true, `question-bank family must provide ${m}`);
    assert.equal(library.has(m), false, `library family must NOT provide ${m}`);
  }
});

test('every question-bank method is owned by the merged reader exactly once', () => {
  // These were byte-identical in UWorld/Amboss/Nbme. They live on the shared
  // base exactly once and no subclass shadows any of them.
  const exclusive = ['buildCsvFieldCondition', 'csvFirstIdJoin', 'getDisciplines', 'getSystems', 'getTopics',
    'getQuestions', 'getQuestionIds', 'getAnswerChoices', 'adaptQuestion', 'getAnswerLabel',
    'getColumns', 'getReferences', 'calculateDifficulty'];
  for (const method of exclusive) {
    const owners = Object.keys(classes).filter((c) => classes[c].own.has(method));
    assert.deepEqual(owners, ['QuestionBankAdapter'],
      `${method} must be owned by QuestionBankAdapter exactly once; found: ${owners.join(', ')}`);
  }
  // getMetadata is the documented exception: both families implement it, with
  // their own meaning. It must never be silently inherited from one to the other.
  const mdOwners = Object.keys(classes).filter((c) => classes[c].own.has('getMetadata'));
  assert.ok(mdOwners.includes('QuestionBankAdapter'), 'the qbank reader must implement getMetadata');
  for (const base of ['BaseSessionAdapter', 'LibraryAdapter']) {
    assert.ok(!mdOwners.includes(base),
      `${base} must not implement getMetadata - each family owns it independently`);
  }
});

test('getQuestionIds and getQuestions are shared by every question bank', () => {
  // Phase 3 of docs/superpowers/specs/2026-10-17-question-bank-reader-plan.md.
  // NBME used to keep a private getQuestionIds shim that delegated to its own
  // getQuestions, because that method had no difficulty filter while UWorld and
  // AMBOSS did. Merging getQuestions retired the reason for the shim, so all
  // three banks now share both methods and neither is overridden anywhere.
  assert.ok(classes.QuestionBankAdapter.own.has('getQuestionIds'),
    'getQuestionIds must live on QuestionBankAdapter');
  assert.ok(classes.QuestionBankAdapter.own.has('getQuestions'),
    'getQuestions must live on QuestionBankAdapter');

  // The difficulty filter is now shared too, guarded on the pass-rate columns
  // existing rather than on which adapter is reading the bank. The query body
  // itself lives in Rust (qbank_questions, ROADMAP §P2c item 1) and the JS
  // reader is the fallback, so the anchors follow the body that changed.
  const qb = methodBody(classes.QuestionBankAdapter.body, 'getQuestions');
  assert.match(qb, /qbank_questions/, 'the question read is served by the Rust command');
  const fb = methodBody(classes.QuestionBankAdapter.body, 'getQuestionsFallback');
  assert.match(fb, /difficulty/, 'the merged reader must keep the difficulty filter');
  assert.match(fb, /pplTaken/, 'the difficulty filter must stay guarded on pplTaken/corrTaken');

  // Rows are mapped by column NAME. Positional indexing (r[9], r[13]) against a
  // hand-written SELECT is what caused the 0.13.1 preserve_order regressions.
  assert.doesNotMatch(fb, /\br\[\d+\]/,
    'getQuestions must not index rows positionally - map by column name instead');
  assert.match(fb, /qbankRows|qbankSelectList/,
    'the merged reader needs its column-intersection helpers');
});

test('registry reports cross-family misuse with family + bank, not a generic message', () => {
  const keys = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'platform-keys.js'), 'utf8');
  // Lexi-Drugs is library content per the user's decision.
  assert.match(keys, /\[ADAPTER_KEY\.LEXI_DRUGS\]: ADAPTER_FAMILY\.LIBRARY/,
    'lexi-drugs must be a library-family adapter');

  // getTOC is library-only, getQuestionIds is question-bank-only.
  assert.match(keys, /getTOC: \[ADAPTER_FAMILY\.LIBRARY\]/);
  assert.match(keys, /getQuestionIds: \[ADAPTER_FAMILY\.QUESTION_BANK\]/);
  assert.match(keys, /getMetadata: \[ADAPTER_FAMILY\.LIBRARY, ADAPTER_FAMILY\.QUESTION_BANK, ADAPTER_FAMILY\.CCS\]/);

  const sc = fs.readFileSync(SRC_PATH.replace('session-services.js', 'settings-config.js'), 'utf8');
  assert.match(sc, /function resolveAdapter\(dbId, requiredMethod\)/,
    'registry must route through resolveAdapter');
  assert.match(sc, /does not implement \$\{requiredMethod\} - \$\{detail\}/,
    'the error must name the family-level reason, not just "Adapter does not support"');
  // The generic string must be gone from every dispatch path.
  assert.equal(/throw new Error\("Adapter does not support/.test(sc), false,
    'no registry method may still throw the old generic message');
  // Every adapter call must still receive config first.
  const calls = Array.from(sc.matchAll(/return await adapter\.(\w+)\(([^)]*)\);/g));
  const bad = calls.filter(([, , args]) => !args.startsWith('config'));
  assert.deepEqual(bad, [], `adapter calls missing config first arg: ${bad.map((b) => b[0]).join(', ')}`);
});

test('question-bank analytics belong to QuestionBankAdapter, not the registry', () => {
  // Phase F: these used to run raw SQL inside databaseRegistry, bypassing adapter
  // dispatch, despite being question-bank-only.
  for (const m of ['getQuestionCountsByCategory', 'getQuestionCategoryMap']) {
    assert.ok(classes.QuestionBankAdapter.own.has(m), `${m} must live on QuestionBankAdapter`);
    assert.equal(classes.LibraryAdapter.own.has(m), false, `${m} must not be a library capability`);
  }
  // The registry must delegate, not query.
  const sc = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'settings-config.js'), 'utf8');
  for (const m of ['getQuestionCountsByCategory', 'getQuestionCategoryMap']) {
    assert.match(sc, new RegExp(`resolveAdapter\\(dbId, "${m}"\\)`),
      `registry ${m} must route through resolveAdapter`);
    assert.match(sc, new RegExp(`return await adapter\.${m}\\(config\\)`),
      `registry ${m} must delegate to the adapter`);
  }
});

test('the registry routes every question-bank key to the merged reader', () => {
  // Phase 6 of docs/superpowers/specs/2026-10-17-question-bank-reader-plan.md.
  // Distinct instances, one class: separate instances keep one bank's cached
  // column map from ever being read for another.
  const cfg = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'settings-config.js'), 'utf8');
  for (const key of ['UWORLD', 'AMBOSS', 'NBME']) {
    assert.match(cfg, new RegExp(`adapters\\.set\\(ADAPTER_KEY\\.${key}, new Pn\\(\\)\\)`),
      `ADAPTER_KEY.${key} must be served by QuestionBankAdapter`);
  }
  assert.doesNotMatch(cfg, /AmbossAdapter|NbmeAdapter|UworldAdapter/,
    'settings-config must not reference the deleted per-bank classes');
});
