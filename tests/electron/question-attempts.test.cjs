// question-attempts.test.cjs -- the attempts service must key every lookup by
// the same hashed id it stores. getNewQuestionIds used to compare the raw id
// against a map keyed by hashToId(id), so a recorded question still counted as
// new.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE_URL = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'questionAttemptsService.js')).href;
const ID_UTILS_URL = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'idUtils.js')).href;

function makeLocalStorage() {
  const map = new Map();
  return {
    map,
    get length() {
      return map.size;
    },
    key(i) {
      return [...map.keys()][i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

test('a recorded question is no longer new', async () => {
  const ls = makeLocalStorage();
  globalThis.localStorage = ls;
  const { questionAttemptsService } = await import(`${MODULE_URL}?boot=${Math.random()}`);
  const { hashToId } = await import(ID_UTILS_URL);

  await questionAttemptsService.recordAttempt('q1', true);
  assert.deepEqual(questionAttemptsService.getNewQuestionIds(['q1', 'q2']), ['q2']);

  // The stored key is the hashed id, shared by every other method.
  const stored = JSON.parse(ls.getItem('mingming_question_attempts'));
  assert.deepEqual(Object.keys(stored), [String(hashToId('q1'))]);
  assert.equal(questionAttemptsService.isNewQuestion('q1'), false);
  assert.equal(questionAttemptsService.isNewQuestion('q2'), true);
});
