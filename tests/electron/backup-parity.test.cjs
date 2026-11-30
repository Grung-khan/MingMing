// backup-parity — the Rust backup document (src-tauri/src/backup.rs) mirrors
// two lists that live in the renderer: the user-data group prefixes
// (user-data-repository.js) and the rescope prefixes (ui-components.js
// rescopeUserKey). A Rust copy that drifts would silently drop a category
// from the backup, or route a key to the wrong store. These assertions read
// both sides from source, so the drift fails the gate instead of the app.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const REPO = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'user-data-repository.js'), 'utf8');
const UI = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'ui-components.js'), 'utf8');
const RUST = fs.readFileSync(path.join(ROOT, 'src-tauri', 'src', 'backup.rs'), 'utf8');

function jsGroupPrefixes() {
  const body = REPO.match(/const GROUP_PREFIXES = \{([\s\S]*?)\n\};/);
  assert.ok(body, 'GROUP_PREFIXES not found in user-data-repository.js');
  const out = {};
  const groupRe = /(\w+):\s*\[([\s\S]*?)\]/g;
  let m;
  while ((m = groupRe.exec(body[1]))) {
    out[m[1]] = [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  }
  return out;
}

function rustGroupPrefixes() {
  const body = RUST.match(/pub const GROUP_PREFIXES: &\[\(&str, &\[&str\]\)\] = &\[([\s\S]*?)\n\];/);
  assert.ok(body, 'GROUP_PREFIXES not found in src-tauri/src/backup.rs');
  const out = {};
  // Each group is `("name", &["a", "b"])`, possibly with the array on its
  // own lines.
  const groupRe = /\(\s*"(\w+)",\s*&\[([\s\S]*?)\]\s*,?\s*\)/g;
  let m;
  while ((m = groupRe.exec(body[1]))) {
    out[m[1]] = [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  }
  return out;
}

function jsRescopePrefixes() {
  const fn = UI.match(/rescopeUserKey\(e, t\) \{([\s\S]*?)\n    \}/);
  assert.ok(fn, 'rescopeUserKey not found in ui-components.js');
  const body = fn[1].match(/const \w = \[([\s\S]*?)\];/);
  assert.ok(body, 'rescopeUserKey prefix list not found in ui-components.js');
  return [...body[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

function rustRescopePrefixes() {
  const body = RUST.match(/const RESCOPE_PREFIXES: &\[&str\] = &\[([\s\S]*?)\n\];/);
  assert.ok(body, 'RESCOPE_PREFIXES not found in src-tauri/src/backup.rs');
  return [...body[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

test('the Rust group prefixes and their order match the repository', () => {
  const js = jsGroupPrefixes();
  const rust = rustGroupPrefixes();
  assert.deepEqual(Object.keys(js), Object.keys(rust), 'group names and order');
  for (const group of Object.keys(js)) {
    assert.deepEqual(rust[group], js[group], `prefixes of the "${group}" group`);
  }
});

test('the Rust rescope prefixes match rescopeUserKey', () => {
  assert.deepEqual(rustRescopePrefixes(), jsRescopePrefixes());
});

// The rescope itself, lifted out of the minified class and run for real. It
// is a pure function (regex + string slicing over its two arguments), so the
// extracted method body can be compiled as-is. This is the mirror of the Rust
// `rescope_matches_rescopeuserkey` / `session_scoped_keys_*` tests: the two
// implementations must agree on every family, because one writes the rows and
// the other reads them back.
function rescope() {
  const fn = UI.match(/rescopeUserKey\(e, t\) \{[\s\S]*?\n    \}/);
  assert.ok(fn, 'rescopeUserKey not found in ui-components.js');
  return new Function(`return function ${fn[0]}`)();
}

test('rescopeUserKey keeps session ids and only moves the user id', () => {
  const rescopeUserKey = rescope();
  const session = '014fe866-9824-41c4-a638-ef1e07268fd2';
  const uidA = '11111111-2222-3333-4444-555555555555';
  const uidB = '99999999-8888-7777-6666-555555555555';
  const answers = (uid) => `qbank_answers_cache_${uid}_${session}__2135`;

  // The bug being guarded: the session id must never be replaced.
  assert.equal(rescopeUserKey(answers('anonymous'), 'anonymous'), answers('anonymous'));
  assert.equal(rescopeUserKey(answers(uidA), uidB), answers(uidB));
  for (const family of ['qbank_session_qorder_', 'qbank_session_time_']) {
    assert.equal(
      rescopeUserKey(`${family}${uidA}_${session}`, uidB),
      `${family}${uidB}_${session}`,
      `${family} lost its session id`
    );
  }
  assert.equal(
    rescopeUserKey(`qbank_answers_cache_${uidA}_${session}__7`, uidB),
    `qbank_answers_cache_${uidB}_${session}__7`
  );
  // Keys outside the session families still rescope as before.
  assert.equal(rescopeUserKey(`highlight_v1_${uidA}_doc`, 'user-2'), 'highlight_v1_user-2_doc');
  assert.equal(
    rescopeUserKey(`qbank_progress_${uidA}_uworld-step2-2025__2135`, uidB),
    `qbank_progress_${uidB}_uworld-step2-2025__2135`
  );
  assert.equal(rescopeUserKey('qbank_session_cache_anonymous', 'anonymous'), 'qbank_session_cache_anonymous');
  assert.equal(rescopeUserKey('MM_theme', uidB), 'MM_theme');
});

test('every exported category is declared on both sides', () => {
  // The Rust builder inserts every category `exportAllData()` writes, and
  // the renderer's fallback table covers the store-backed ones.
  const exportFn = UI.match(/exportAllData\(stamp\) \{([\s\S]*?)Xe\.info\("Data exported successfully"/);
  assert.ok(exportFn, 'exportAllData not found in ui-components.js');
  const jsCategories = [...exportFn[1].matchAll(/(\w+): this\.get\w+\(\)/g)].map((m) => m[1]);
  for (const category of jsCategories) {
    assert.ok(RUST.includes(`"${category}".to_string()`), `backup.rs is missing the ${category} category`);
  }
  const storeCategories = [...UI.matchAll(/^\s{4}(\w+): \[ "/gm)].map((m) => m[1]);
  assert.ok(storeCategories.length >= 16, 'the backup fallback table lost categories');
  for (const category of storeCategories) {
    assert.ok(jsCategories.includes(category), `${category} has no export getter`);
  }
});

test('the Rust import does not write a category the export never emits', () => {
  // Both sides list category names once, in the order the user sees them.
  const jsNames = [
    'Flashcard Progress',
    'Highlights',
    'Article Highlights',
    'Article Progress',
    'Notes',
    'QBanks Progress',
    'Theme',
    'Sound Settings',
    'User Flashcards',
    'User Progress Data',
    'Flashcard Decks',
    'Flashcard Marks',
    'Question Attempts',
    'Diagnosis Stats',
    'Game State',
    'User Progress',
    'Question Bank Progress',
    'Interrupted Sessions',
    'Filter Presets',
    'Reference Library Links',
    'Session Screen Defaults',
    'Viewer Preferences',
    'Session Question Limit',
    'Highlight Color',
    'Backup Reminder',
  ];
  const rustNames = [...RUST.matchAll(/categories\.push\("([^"]+)"\.to_string\(\)\)/g)].map((m) => m[1]);
  assert.deepEqual(rustNames, jsNames);
  for (const name of jsNames) {
    assert.ok(UI.includes(`s.push("${name}")`), `the renderer import lost the "${name}" category`);
  }
});

test('the backup commands are registered and reachable from the renderer', () => {
  const LIB = fs.readFileSync(path.join(ROOT, 'src-tauri', 'src', 'lib.rs'), 'utf8');
  for (const command of ['ud_backup_export', 'ud_backup_import_json']) {
    assert.ok(LIB.includes(`backup::${command},`), `${command} is not in generate_handler!`);
    assert.ok(UI.includes(`invoke("${command}"`), `${command} is never invoked by the renderer`);
  }
  // The two arguments the renderer invents (the Rust side cannot derive
  // them): the export timestamp and the page-origin namespace.
  const exportCall = UI.match(/invoke\("ud_backup_export", \{([\s\S]*?)\n                \}\);/);
  const importCall = UI.match(/invoke\("ud_backup_import_json", \{([\s\S]*?)\n                \}\);/);
  assert.ok(exportCall, 'the export call shape changed');
  assert.ok(importCall, 'the import call shape changed');
  for (const key of ['version', 'stamp', 'uid', 'ns', 'extras', 'groups']) {
    assert.ok(exportCall[1].includes(`${key}:`) || exportCall[1].includes(`${key},`), `export call lost ${key}`);
  }
  for (const key of ['text', 'uid', 'ns', 'groups']) {
    assert.ok(importCall[1].includes(`${key}:`) || importCall[1].includes(`${key},`), `import call lost ${key}`);
  }
  for (const field of ['stamp: String', 'ns: String', 'extras:', 'groups:']) {
    assert.ok(RUST.includes(field), `ud_backup_export lost the ${field} argument`);
  }
});
