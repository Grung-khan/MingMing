// ai-settings-backup-reset - the AI stores are user data: a reset must keep
// them and a backup must carry the non-secret ones. MM_ai_settings holds the
// API key, so it is preserved on reset but NEVER exported or imported; the
// prompt overrides and the per-bank AI map are both backed up and restored.
// Source anchors plus two small pure checks extracted from the service.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const UI = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'ui-components.js'), 'utf8');
const CONSTANTS = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'constants.js'), 'utf8');

function methodBody(name) {
  const re = new RegExp(`\\n    (?:async )?${name}\\([^)]*\\) \\{([\\s\\S]*?)\\n    \\}`);
  const m = UI.match(re);
  assert.ok(m, `${name} not found in ui-components.js`);
  return m[1];
}

test('Reset Progress preserves the AI stores', () => {
  const m = UI.match(/new Set\(\[ He\.MIGRATION_COMPLETE, He\.FIRST_LAUNCH, He\.RESET_EPOCH([^\]]*)\]\)/);
  assert.ok(m, 'the reset preserved-key set changed shape');
  for (const key of ['He.AI_SETTINGS', 'He.AI_PROMPTS', 'He.QBANK_AI_MAP']) {
    assert.ok(m[1].includes(key), `${key} is not preserved across Reset Progress`);
  }
});

test('the backup export carries prompts and the bank AI map, never AI settings', () => {
  const extras = methodBody('getAiBackupExtras');
  assert.match(extras, /He\.AI_PROMPTS/, 'prompt overrides must be exported');
  assert.match(extras, /He\.QBANK_AI_MAP/, 'per-bank AI preferences must be exported');
  assert.doesNotMatch(extras, /AI_SETTINGS|apiKey|additionalApiKeys/, 'the API key must never be exported');

  const exportAll = methodBody('exportAllData');
  assert.match(exportAll, /\.\.\.this\.getAiBackupExtras\(\)/, 'the renderer export must include the AI extras');
  assert.doesNotMatch(exportAll, /AI_SETTINGS|apiKey|additionalApiKeys/);
  // The walkthrough/chat keys are purged at boot (geminiService.js) and were
  // exported as dead data.
  assert.doesNotMatch(exportAll, /aiWalkthroughs|aiChatHistory|getAIWalkthroughs|getAiChatHistory/);

  const exportExtras = methodBody('exportExtras');
  assert.doesNotMatch(exportExtras, /AI_SETTINGS|apiKey|additionalApiKeys|aiWalkthroughs|aiChatHistory/);

  // ud_backup_export ignores unknown extras, so the document it returns is
  // where the AI fields are appended.
  assert.match(methodBody('exportAllDataJson'), /this\.injectAiExtras\(text\)/);
});

test('the backup import restores prompts and the bank AI map, never AI settings', () => {
  const restore = methodBody('restoreAiBackupExtras');
  assert.match(restore, /He\.AI_PROMPTS/);
  assert.match(restore, /He\.QBANK_AI_MAP/);
  assert.doesNotMatch(restore, /AI_SETTINGS|apiKey|additionalApiKeys/);

  const fromText = methodBody('restoreAiExtrasFromText');
  assert.doesNotMatch(fromText, /AI_SETTINGS|apiKey|additionalApiKeys/);
  assert.match(methodBody('importData'), /this\.restoreAiExtrasFromText\(t\)/);

  const renderer = methodBody('importDataInRenderer');
  assert.match(renderer, /this\.restoreAiBackupExtras\(d\)/);
  assert.doesNotMatch(renderer, /d\.aiWalkthroughs|d\.aiChatHistory/);
});

test('malformed AI values are skipped and AI settings are never written', () => {
  const He = { AI_PROMPTS: 'MM_ai_prompts', QBANK_AI_MAP: 'MM_qbank_ai_map' };
  const saved = [];
  const at = { setJSON: (key, value) => (saved.push([key, value]), true) };
  const restoreJsonStore = new Function(
    'at',
    'Xe',
    `return function(e, t) {${methodBody('restoreJsonStore')}}`
  )(at, { warn() {} });
  const restore = new Function(
    'He',
    `return function(e) {${methodBody('restoreAiBackupExtras')}}`
  )(He);

  const prompts = { version: 1, prompts: { 'chat.system': 'tutor' } };
  restore.call({ restoreJsonStore }, {
    aiPrompts: prompts,
    qbankAiMap: ['not', 'an', 'object'],
    aiSettings: { apiKey: 'secret', additionalApiKeys: ['k'] },
  });

  assert.deepEqual(saved, [['MM_ai_prompts', prompts]], 'only the valid prompt object is written');
});

function injectFn() {
  return new Function('Xe', `return function(text) {${methodBody('injectAiExtras')}}`)({ warn() {} });
}

test('injectAiExtras merges the AI fields into a Rust-shaped document', () => {
  const doc = JSON.stringify({
    version: '2.0.0',
    exportDate: '2026-12-20T00:00:00.000Z',
    data: {
      flashcardProgress: null,
      highlights: {},
      notes: null,
      qbankProgress: {},
      themePreferences: { theme: 'dark', soundSettings: null },
      userFlashcards: null,
      questionAttempts: null,
      interruptedSessions: null,
      filterPresets: null,
      qbankLibraryMap: null,
      viewerPreferences: null,
      qbankSessionMaxQuestions: '20',
      highlightColorIndex: '1',
      backupReminderEnabled: 'true',
    },
  });
  const inject = injectFn();
  const extras = { aiPrompts: { version: 1, prompts: { 'chat.system': 'tutor' } }, qbankAiMap: { bank: { prefetch: true } } };
  const parsed = JSON.parse(inject.call({ getAiBackupExtras: () => extras }, doc));

  assert.deepEqual(parsed.data.aiPrompts, extras.aiPrompts);
  assert.deepEqual(parsed.data.qbankAiMap, extras.qbankAiMap);
  assert.equal(parsed.version, '2.0.0');
  assert.deepEqual(parsed.data.themePreferences, { theme: 'dark', soundSettings: null }, 'Rust fields untouched');
  assert.equal(parsed.data.backupReminderEnabled, 'true');

  assert.equal(inject.call({ getAiBackupExtras: () => ({}) }, doc), doc, 'nothing to add leaves the document alone');
});

test('injectAiExtras returns malformed text unchanged', () => {
  const inject = injectFn();
  const extras = { aiPrompts: { version: 1 } };
  for (const text of ['not json', '', '{"version":"2', '[1,2,3]', 'null']) {
    assert.equal(inject.call({ getAiBackupExtras: () => extras }, text), text, `unchanged: ${text}`);
  }
  assert.equal(inject.call({ getAiBackupExtras: () => extras }, null), null);
});

test('injectAiExtras never overwrites AI fields already in the document', () => {
  const doc = '{"version":"2.0.0","data":{"aiPrompts":{"version":9},"qbankAiMap":{"old":true}}}';
  const out = injectFn().call(
    { getAiBackupExtras: () => ({ aiPrompts: { version: 1 }, qbankAiMap: { bank: { prefetch: true } } }) },
    doc
  );

  const parsed = JSON.parse(out);
  assert.deepEqual(parsed.data.aiPrompts, { version: 9 });
  assert.deepEqual(parsed.data.qbankAiMap, { old: true });
});

test('no MM_ai_ key literal is duplicated outside constants.js', () => {
  assert.doesNotMatch(UI, /["']MM_ai_/, 'ui-components.js must use LS_KEYS, not AI key literals');
  for (const key of ['AI_SETTINGS', 'AI_PROMPTS', 'QBANK_AI_MAP']) {
    assert.match(CONSTANTS, new RegExp(`${key}: "MM_`), `${key} must stay declared in constants.js`);
  }
});
