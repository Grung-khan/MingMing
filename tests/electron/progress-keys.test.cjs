// progress-keys.test.cjs — the one id-segment matcher progress stores share.
//
// Progress rows join ids with "_" (bank, user, card). A substring test would
// let "uworld" match "uworld-step2-2025", which is exactly the bug that made
// clearProgressForBank miss rows (or clear the wrong bank's).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function load() {
  const url = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'progress-keys.js')).href;
  return import(`${url}?t=${Math.random()}`);
}

test('a variant matches a whole key segment only', async () => {
  const { keyMatchesAnySegment } = await load();
  assert.equal(keyMatchesAnySegment('flashcard_progress_card_anon_uworld_12', [ 'uworld' ]), true,
    'the bank id is a middle segment');
  assert.equal(keyMatchesAnySegment('flashcard_progress_card_anon_uworld-step2-2025_12', [ 'uworld' ]), false,
    'a shorter bank id must not match a longer one');
  assert.equal(keyMatchesAnySegment('uworld_12', [ 'uworld' ]), true, 'a leading segment matches');
  assert.equal(keyMatchesAnySegment('anon_uworld', [ 'uworld' ]), true, 'a trailing segment matches');
  assert.equal(keyMatchesAnySegment('uworldx_12', [ 'uworld' ]), false);
});

test('any of the variants may match, and empty variants never do', async () => {
  const { keyMatchesAnySegment } = await load();
  assert.equal(keyMatchesAnySegment('rows_local:step2_4', [ 'step2', 'local:step2' ]), true);
  assert.equal(keyMatchesAnySegment('rows_step2_4', [ 'step2', 'local:step2' ]), true);
  assert.equal(keyMatchesAnySegment('rows_other_4', [ 'step2', 'local:step2' ]), false);
  assert.equal(keyMatchesAnySegment('anything', [ '', null, undefined ]), false,
    'an empty variant must not match every key');
  assert.equal(keyMatchesAnySegment('', [ 'uworld' ]), false);
});

test('regex metacharacters in an id are literal', async () => {
  const { keyMatchesAnySegment } = await load();
  assert.equal(keyMatchesAnySegment('rows_a.b_1', [ 'a.b' ]), true);
  assert.equal(keyMatchesAnySegment('rows_axb_1', [ 'a.b' ]), false);
});
