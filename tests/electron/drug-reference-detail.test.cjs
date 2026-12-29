// drug-reference-detail.test.cjs -- behavioural tests for DrugReferenceAdapter.
//
// The adapter is a plain ES module: it imports the library base class from the
// app barrel (stubbed through the module hook) and runs its SQL through
// session-services' engineQuery -> dbInvoke -> window.__TAURI__.core.invoke.
// Routing that invoke to a real SQLite database (node:sqlite) means the SQL the
// adapter sends is executed for real, against a fixture built with exactly the
// columns it reads:
//
//   chapter(id, view_id, title)
//   document(id, globalid, chapter_id, title)
//   field(id, fieldtype_id, document_id, content)
//   viewfield(id, view_id, fieldtype_id, label, sequence)
//   media(id, filename, filesize, data)
//
// When a real drug-reference library is installed it is additionally queried READ-ONLY
// with the same expectations; that test skips when the library is absent.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { register } = require('node:module');
const { DatabaseSync } = require('node:sqlite');

const FIXTURES = path.join(__dirname, 'fixtures');
const FIXTURE_DB = path.join(FIXTURES, 'drug-reference.db');
const ADAPTER_URL = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'DrugReferenceAdapter.js')).href;
// Real on-disk folder keeps its legacy name (folder ids are unchanged values); absent-guard skips when not installed.
const REAL_DIR = path.join(os.homedir(), '.local', 'share', 'MingMing', 'local-databases', 'lexi-drugs-multinational');

process.env.MM_TEST_STUBS = JSON.stringify({
  './index.js': 'drug-index-stub.mjs',
  './vendor.js': 'vendor-stub.mjs',
});
register(pathToFileURL(path.join(FIXTURES, 'module-hook.mjs')));

const fixtureDb = new DatabaseSync(FIXTURE_DB, { readOnly: true });
test.after(() => fixtureDb.close());

function makeLocalStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key: i => [...map.keys()][i] ?? null,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
  };
}

// The renderer's Tauri bridge: db_query is answered by the given SQLite
// database. The ud_* commands only exist because helpers.js imports the
// user-data repository at module load; they are inert here.
function installEnv(db) {
  globalThis.localStorage = makeLocalStorage();
  globalThis.window = {
    __TAURI__: {
      core: {
        invoke: async (cmd, args) => {
          if (cmd === 'db_query') {
            const { sql, params } = args.req;
            const stmt = db.prepare(sql);
            return params && params.length ? stmt.all(...params) : stmt.all();
          }
          if (cmd === 'ud_migration_state') return true;
          if (cmd === 'ud_get_all') return [];
          if (cmd === 'ud_mark_migrated') return;
          if (cmd === 'ud_put_many') return 0;
          throw new Error(`unexpected command: ${cmd}`);
        },
      },
    },
  };
}

let adapterModule;
function loadAdapter() {
  adapterModule ||= import(ADAPTER_URL);
  return adapterModule;
}

const fixtureResource = {
  id: 'drug-fixture',
  path: 'local:drug-fixture',
  name: 'Drug Reference (fixture)',
  type: 'library',
  platform: 'drug-reference',
};

test('split fields are assembled in viewfield order with their labels', async () => {
  installEnv(fixtureDb);
  const { DrugReferenceAdapter } = await loadAdapter();
  const adapter = new DrugReferenceAdapter();

  const detail = await adapter.getDrugDetail(fixtureResource, 100);

  assert.ok(detail, 'the document exists');
  assert.equal(detail.documentId, 100);
  assert.equal(detail.title, 'Aspirin');
  assert.equal(detail.chapterName, 'Drug Reference');
  // Fieldtype ids are 10, 11, 12, 13; viewfield sequences put them in this
  // order: 12 (pro) -> 10 -> 11 -> 13.
  assert.deepEqual(detail.sections.map(s => s.divId), ['pro', '10', '11', '13']);
  assert.deepEqual(
    detail.sections.map(s => s.label),
    ['Pronunciation', 'Dosing: Adult', 'Contraindications', 'Additional Information'],
  );
  assert.equal(detail.pronunciation, 'AS-pir-in', 'the pro section is reduced to plain pronunciation');
  const images = detail.sections.find(s => s.divId === '13');
  assert.match(images.htmlContent, /src="drug-img:aspirin\.png"/, 'relative image sources are rewritten');
  assert.equal(detail.hasAudio, true, 'media holds 9001.mp3');
});

test('a missing document and a document without fields return null', async () => {
  installEnv(fixtureDb);
  const { DrugReferenceAdapter } = await loadAdapter();
  const adapter = new DrugReferenceAdapter();

  assert.equal(await adapter.getDrugDetail(fixtureResource, 999), null, 'no document row');
  assert.equal(await adapter.getDrugDetail(fixtureResource, 102), null, 'no field rows');
});

test('a media blob decodes to bytes and a missing file does not throw', async () => {
  installEnv(fixtureDb);
  const { DrugReferenceAdapter } = await loadAdapter();
  const adapter = new DrugReferenceAdapter();

  const bytes = await adapter.getMediaBlob(fixtureResource, 'aspirin.png');
  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual([...bytes], [0x89, 0x50, 0x4e, 0x47]);

  const missing = await adapter.getMediaBlob(fixtureResource, 'does-not-exist.png');
  assert.equal(missing, null);
});

test('a drug with no media has no audio and no media rows', async () => {
  installEnv(fixtureDb);
  const { DrugReferenceAdapter } = await loadAdapter();
  const adapter = new DrugReferenceAdapter();

  const detail = await adapter.getDrugDetail(fixtureResource, 101);

  assert.ok(detail);
  assert.equal(detail.hasAudio, false, 'no 9002.mp3 row');
  assert.equal(await adapter.getMediaBlob(fixtureResource, '9002.mp3'), null);
});

function realLibraryFile() {
  if (!fs.existsSync(REAL_DIR)) return null;
  const file = fs.readdirSync(REAL_DIR).find(name => name.endsWith('.sqlite'));
  return file ? path.join(REAL_DIR, file) : null;
}

test('the same expectations hold against a real drug-reference library (read-only)', async t => {
  const file = realLibraryFile();
  if (!file) return t.skip('no drug-reference library installed');

  const db = new DatabaseSync(file, { readOnly: true });
  try {
    installEnv(db);
    const { DrugReferenceAdapter } = await loadAdapter();
    const adapter = new DrugReferenceAdapter();
    const resource = { id: 'drug-real', path: `local:${path.basename(file, '.sqlite')}`, name: 'Drug Reference', type: 'library', platform: 'drug-reference' };

    const { documentId } = db.prepare('SELECT document_id AS documentId FROM field ORDER BY document_id LIMIT 1').get();
    const detail = await adapter.getDrugDetail(resource, documentId);
    assert.ok(detail, 'a real document with fields parses');
    assert.ok(detail.sections.length > 0);
    for (let i = 1; i < detail.sections.length; i++) {
      assert.ok(detail.sections[i - 1].sequence <= detail.sections[i].sequence, 'sections stay ordered');
    }
    for (const section of detail.sections) {
      assert.equal(typeof section.label, 'string');
      assert.ok(section.label.length > 0);
    }

    assert.equal(await adapter.getDrugDetail(resource, 2147483000), null, 'a missing document returns null');

    const media = db.prepare('SELECT filename FROM media WHERE data IS NOT NULL LIMIT 1').get();
    if (media) {
      const bytes = await adapter.getMediaBlob(resource, media.filename);
      assert.ok(bytes instanceof Uint8Array && bytes.length > 0, 'a real media blob decodes');
    }
    assert.equal(await adapter.getMediaBlob(resource, `missing-${Date.now()}.png`), null);
  } finally {
    db.close();
  }
});
