// notes-service-write-failure.test.cjs -- behavioural tests for the legacy
// notebook fallback (web/dev, no Tauri notes.db).
//
// A storage write that is rejected must be reported: createNote/updateNote
// reject (the editor turns that into "Save failed"), restoreNotes returns 0
// instead of the number of notes it did not store, and the failure is logged.
// Before, safeLocalStorage's boolean was discarded and the callers returned as
// if the note had been saved.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { register } = require('node:module');

const FIXTURES = path.join(__dirname, 'fixtures');
const ASSETS = path.join(process.cwd(), 'public', 'assets');

process.env.MM_TEST_STUBS = JSON.stringify({ './index.js': 'index-stub.mjs' });
register(pathToFileURL(path.join(FIXTURES, 'module-hook.mjs')));

const makeLocalStorage = () => {
  const data = new Map();
  const state = { failWrites: false };
  const storage = {
    get length() {
      return data.size;
    },
    key(i) {
      return [...data.keys()][i] ?? null;
    },
    getItem(k) {
      return data.has(k) ? data.get(k) : null;
    },
    setItem(k, v) {
      if (state.failWrites) throw new Error('QuotaExceededError');
      data.set(k, String(v));
    },
    removeItem(k) {
      data.delete(k);
    },
    clear() {
      data.clear();
    },
  };
  return { storage, state };
};

const { storage: ls, state } = makeLocalStorage();
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.localStorage = ls;

let Notes;
let logger;
let errors;
let originalError;

test.before(async () => {
  ({ logger } = await import(pathToFileURL(path.join(ASSETS, 'logger.js')).href));
  Notes = await import(`${pathToFileURL(path.join(ASSETS, 'notes-service.js')).href}?case=write-failure`);
});

test.beforeEach(() => {
  ls.clear();
  state.failWrites = false;
  errors = [];
  originalError = logger.error;
  logger.error = (message, data, context) => errors.push({ message, context });
});

test.afterEach(() => {
  logger.error = originalError;
  state.failWrites = false;
});

test('createNote rejects when storage rejects the write', async () => {
  state.failWrites = true;
  await assert.rejects(() => Notes.createNote({ title: 'Lost?', content: 'x' }), /could not be saved/);
  assert.ok(
    errors.some((e) => e.context === 'NotesService'),
    'the failure must be logged with its context'
  );
});

test('updateNote rejects when storage rejects the write', async () => {
  const created = await Notes.createNote({ title: 'Kept', content: 'a' });
  state.failWrites = true;
  await assert.rejects(() => Notes.updateNote(created.id, { title: 'Changed', content: 'b' }), /could not be updated/);
  state.failWrites = false;
  const reread = await Notes.getNote(created.id);
  assert.equal(reread.title, 'Kept', 'the stored note must not pretend the update landed');
});

test('restoreNotes reports 0 restored when the write is rejected', async () => {
  state.failWrites = true;
  const count = await Notes.restoreNotes({ notes: [{ id: 'n1', title: 'a', children: [] }], version: 1 });
  assert.equal(count, 0, 'a rejected restore must not report the notes as restored');
});

test('a successful write still works', async () => {
  const created = await Notes.createNote({ title: 'Fine', content: 'ok' });
  assert.ok(created && created.id, 'the note must be created');
  const reread = await Notes.getNote(created.id);
  assert.equal(reread.title, 'Fine');
});
