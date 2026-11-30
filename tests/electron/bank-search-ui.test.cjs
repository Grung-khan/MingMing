// bank-search-ui.test.cjs — the bank screen's text search must reach the
// whole bank.
//
// The "Filter Questions" tab of a bank has had a "Search questions..." field
// for a long time, and it was broken in a way nobody could see: the list it
// filtered holds 500 questions (LIMIT 500) and the filter was a substring
// match over their question text. So 3 589 of uworld-step2-2025's 4 089
// questions could never be found, and only the question stem was searched -
// never the topic, never the explanation.
//
// Every bank ships an FTS4 index over the question, the topic and the
// explanation. The field now goes through it (db_search_questions), so the
// search covers the whole bank.
//
// The screen is React and cannot be mounted in Node, so this is a
// source-level test — the same kind the rest of this suite is.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const QBANK = path.join(process.cwd(), 'public', 'assets', 'qbank.js');
const read = () => fs.readFileSync(QBANK, 'utf8');

test('the Filter Questions search goes through the bank search command', () => {
  const src = read();
  assert.match(src, /placeholder: "Search questions\.\.\."/,
    'the search field must still be there');

  // The field's value is the term the effect searches for.
  assert.match(src, /const term = questionSearchTerm\.trim\(\)/,
    'the search effect must read the field');

  // The search itself goes through the registry (which routes to
  // db_search_questions), and the matching questions are then loaded by id.
  assert.match(src, /ft\.search\(bankInfo\.id, term, \d+\)/,
    'the search must go through the registry search command');
  assert.match(src, /ft\.getQuestions\(bankInfo\.id, \{ questionIds: ids \}\)/,
    'the matching questions must be loaded by id');

  // It must not be the old client-side-only filter any more.
  const filter = src.indexOf('searchResult ? !0 : "" === questionSearchTerm');
  assert.ok(filter > -1,
    'the client-side substring match must be the fallback, not the search');
});

test('a short term falls back to the client-side filter instead of searching', () => {
  const src = read();
  assert.match(src, /if \(term\.length < 3\) return void \(setSearchResult\(null\)/,
    'a term shorter than three characters must not search');
});

test('the loaded list is still capped, and the search is what lifts the cap', () => {
  const src = read();
  // The browse list itself still loads 500 questions - that is the list the
  // subject/system/topic filters apply to.
  assert.match(src, /limit: 500/,
    'the browse list keeps its own limit');
  // The search path takes the ids the FTS index returned, which is the whole
  // bank, not the loaded page.
  assert.match(src, /const ids = \(res\?\.ids \|\| \[\]\)\.slice\(0, \d+\)/,
    'the search must use the ids the index returned');
});

test('the search says how many matches there are', () => {
  const src = read();
  assert.match(src, /total: res\?\.total \?\? ids\.length/,
    'the true match count must be kept');
  assert.match(src, /match\$\{1 === searchResult\.rows\.length \? "" : "es"\}/,
    'the UI must report the match count');
});
