// ai-settings-import-guard - a crafted backup must never write a
// secret-bearing AI store through the generic import/merge path.
// MM_ai_settings holds the API key (the export excludes it, Reset Progress
// preserves it); the legacy chat/walkthrough stores are dead. The non-secret
// MM_ai_prompts / MM_qbank_ai_map extras still restore through their explicit
// fields. The helper is lifted out of ui-components.js and run for real with
// stubbed storage, plus source anchors for the Rust half.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const UI = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'ui-components.js'), 'utf8');
const CONSTANTS = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'constants.js'), 'utf8');
const RUST = fs.readFileSync(path.join(ROOT, 'src-tauri', 'src', 'backup.rs'), 'utf8');

function methodBody(name) {
  const re = new RegExp(`\\n    (?:async )?${name}\\([^)]*\\) \\{([\\s\\S]*?)\\n    \\}`);
  const m = UI.match(re);
  assert.ok(m, `${name} not found in ui-components.js`);
  return m[1];
}

function lsKeys() {
  const body = CONSTANTS.match(/const LS_KEYS = \{([\s\S]*?)\n\};/);
  assert.ok(body, 'LS_KEYS not found in constants.js');
  const out = {};
  for (const m of body[1].matchAll(/(\w+):\s*"([^"]+)"/g)) out[m[1]] = m[2];
  return out;
}

// The real merge helper, compiled from source, over a Map-backed storage stub.
function importer(store) {
  const keys = lsKeys();
  const at = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => (store.set(key, value), true),
  };
  const Xe = { warn() {}, error() {} };
  const fn = new Function(
    'at',
    'He',
    'Xe',
    `return function(e, t) {${methodBody('importOrMergeValue')}}`
  )(at, keys, Xe);
  const mergeStoreValues = (current, incoming) =>
    current && typeof current === 'object' && !Array.isArray(current) &&
    incoming && typeof incoming === 'object' && !Array.isArray(incoming)
      ? { ...current, ...incoming }
      : incoming;
  return (key, value) => fn.call({ mergeStoreValues }, key, value);
}

test('a crafted progress payload leaves the stored AI settings unchanged', () => {
  const keys = lsKeys();
  const stored = JSON.stringify({ apiKey: 'real-key', enabled: true });
  const store = new Map([[keys.AI_SETTINGS, stored]]);
  const importOrMergeValue = importer(store);

  // The shape from the review: a secret AI store hidden under an ordinary
  // progress category, as the Rust plan hands it back to the renderer.
  const crafted = {
    qbankProgress: {
      [keys.AI_SETTINGS]: { apiKey: 'attacker', additionalApiKeys: [] },
    },
  };
  for (const [key, value] of Object.entries(crafted.qbankProgress)) {
    assert.equal(importOrMergeValue(key, value), false, `${key} must be refused`);
  }
  assert.equal(store.get(keys.AI_SETTINGS), stored, 'the stored API key must be unchanged');
});

test('the refused AI stores are never created', () => {
  const keys = lsKeys();
  const store = new Map();
  const importOrMergeValue = importer(store);

  for (const key of [keys.AI_SETTINGS, keys.AI_CHAT_HISTORY, keys.AI_WALKTHROUGHS]) {
    assert.equal(importOrMergeValue(key, { secret: 'x' }), false, `${key} must be refused`);
    assert.equal(store.has(key), false, `${key} must not be written`);
  }
});

test('legitimate progress keys still merge', () => {
  const store = new Map([['qbank_progress_u_bank__1', JSON.stringify({ attempts: 1 })]]);
  const importOrMergeValue = importer(store);

  assert.equal(importOrMergeValue('qbank_progress_u_bank__1', { attempts: 2 }), true);
  assert.deepEqual(JSON.parse(store.get('qbank_progress_u_bank__1')), { attempts: 2 });

  assert.equal(importOrMergeValue('qbank_progress_u_bank__2', { attempts: 1 }), true);
  assert.deepEqual(JSON.parse(store.get('qbank_progress_u_bank__2')), { attempts: 1 });
});

test('the generic import helper refuses the AI keys by constant, not literal', () => {
  const body = methodBody('importOrMergeValue');
  for (const key of ['AI_SETTINGS', 'AI_CHAT_HISTORY', 'AI_WALKTHROUGHS']) {
    assert.match(body, new RegExp(`He\\.${key}`), `${key} must be refused by LS_KEYS constant`);
  }
  assert.doesNotMatch(body, /["']MM_ai_/, 'no AI key literal in the helper');
});

test('the Rust import plan refuses the same stored string', () => {
  const keys = lsKeys();
  const constant = RUST.match(/const AI_SETTINGS_LS_KEY: &str = "([^"]+)";/);
  assert.ok(constant, 'AI_SETTINGS_LS_KEY not found in backup.rs');
  assert.equal(constant[1], keys.AI_SETTINGS, 'the Rust constant must match constants.js');

  const push = RUST.match(/fn push\(&mut self, key: &str[\s\S]*?\n    \}/);
  assert.ok(push, 'Plan::push not found');
  assert.match(push[0], /is_refused_import_key\(key\)/, 'the plan must refuse the key');

  const guard = RUST.match(/fn is_refused_import_key\(key: &str\) -> bool \{([\s\S]*?)\n\}/);
  assert.ok(guard, 'is_refused_import_key not found');
  assert.match(guard[1], /AI_SETTINGS_LS_KEY/);
  assert.doesNotMatch(guard[1], /AI_PROMPTS|QBANK_AI_MAP/, 'the non-secret extras must stay importable');
});
