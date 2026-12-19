const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

const assetUrl = rel => pathToFileURL(path.join(process.cwd(), 'public', 'assets', rel)).href;
const moduleUrl = assetUrl('highlight-word.js');
const load = async () => (await import(moduleUrl)).expandRangeToWord;

const text = 'First alpha beta paragraph.';
const span = r => text.slice(r.start, r.end);

const SETTINGS_KEY = 'MM_qbank_quiz_settings';

// The prefs modules read localStorage at call time, so each test can install a
// fresh in-memory store on the globals they share.
function installStorage(initial) {
  const data = new Map(Object.entries(initial || {}));
  const storage = {
    getItem: key => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: key => { data.delete(key); },
    clear: () => data.clear()
  };
  globalThis.localStorage = storage;
  globalThis.window = { localStorage: storage };
  return storage;
}

test('one word-character definition covers unicode letters, numbers and underscore', async () => {
  const { isWordChar } = await import(moduleUrl);
  for (const ch of ['a', '9', '_', 'é', '日']) {
    assert.equal(isWordChar(ch), true, `${JSON.stringify(ch)} is a word character`);
  }
  for (const ch of ['-', ' ']) {
    assert.equal(isWordChar(ch), false, `${JSON.stringify(ch)} is a separator`);
  }
});

test('a boundary already on a word start does not pull in that word', async () => {
  const expand = await load();
  // caret sits just before "alpha": selection is "First "
  assert.equal(span(expand(text, 0, 6)), 'First ');
  // caret sits just before "beta": selection is "First alpha "
  assert.equal(span(expand(text, 0, 12)), 'First alpha ');
});

test('a boundary already on a word end does not pull in the previous word', async () => {
  const expand = await load();
  // selection starts exactly where "alpha" ends and stops before "paragraph"
  assert.equal(span(expand(text, 11, 16)), ' beta');
});

test('boundaries inside a word still expand to the whole word', async () => {
  const expand = await load();
  assert.equal(span(expand(text, 2, 8)), 'First alpha');
  assert.equal(span(expand(text, 6, 9)), 'alpha');
});

test('a whole word selected exactly is left unchanged', async () => {
  const expand = await load();
  assert.equal(span(expand(text, 6, 11)), 'alpha');
});

test('quiz settings read-modify-write keeps both preferences', async () => {
  const storage = installStorage();
  const { updateQuizSettings } = await import(assetUrl('qbank-session-prefs.js'));
  updateQuizSettings({ prefA: 1 });
  updateQuizSettings({ prefB: 2 });
  assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_KEY)), { prefA: 1, prefB: 2 });
});

test('a migrated pref writer preserves keys it does not own', async () => {
  const storage = installStorage({ [SETTINGS_KEY]: JSON.stringify({ pageTheme: 'dark' }) });
  const { writeHighlightFullWords } = await import(moduleUrl);
  writeHighlightFullWords(true);
  assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_KEY)), { pageTheme: 'dark', highlightFullWords: true });
});

test('corrupt quiz settings neither throw nor block a write', async () => {
  const storage = installStorage({ [SETTINGS_KEY]: '{not json' });
  const { readQuizSettings, updateQuizSettings } = await import(assetUrl('qbank-session-prefs.js'));
  assert.deepEqual(readQuizSettings(), {});
  assert.doesNotThrow(() => updateQuizSettings({ a: 1 }));
  assert.deepEqual(JSON.parse(storage.getItem(SETTINGS_KEY)), { a: 1 });
});
