const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const screen = read(path.join('public', 'assets', 'resource-manager-screen.js'));
const progress = read(path.join('public', 'assets', 'resource-progress.js'));
const settings = read(path.join('public', 'assets', 'UserSettings.js'));
const ui = read(path.join('public', 'assets', 'ui-components.js'));
const index = read(path.join('public', 'assets', 'index.js'));
const rust = read(path.join('src-tauri', 'src', 'commands.rs'));

test('resource management is its own screen (mode 17, drawer, /resources)', () => {
  assert.match(read(path.join('public', 'assets', 'screen-modes.js')), /ResourceManagement: 17/);
  assert.match(ui, /label: "Resources"/);
  assert.match(ui, /path === "\/resources"/);
  assert.match(ui, /import\("\.\/resource-manager-screen\.js"\)/);
});

test('the import/refresh card is gone from Settings', () => {
  assert.doesNotMatch(settings, /LocalDatabaseCard/);
});

test('native deletion validates the path, refuses the notebook and closes pooled DBs', () => {
  assert.match(rust, /pub\(crate\) fn validate_resource_id/);
  assert.match(rust, /RESOURCE_PROTECTED: the notebook cannot be deleted/);
  assert.match(rust, /target == canon_base \|\| !target\.starts_with\(&canon_base\)/);
  assert.match(rust, /pool\.close\(&db_id\)/);
  assert.match(rust, /fn resource_ids_reject_traversal_and_reserved_names/);
});

test('the notebook row can never be deleted from the UI', () => {
  assert.match(screen, /const isNotebook = resource =>/);
  assert.match(screen, /notebook\s*\n?\s*\? jsx\("span", \{ className: "mm-rm-row-lock"/);
  assert.match(screen, /The notebook cannot be deleted/);
});

test('deletion warns about permanence and purges saved progress', () => {
  assert.match(screen, /This cannot be undone\./);
  assert.match(screen, /permanently removed from local-databases, together with its saved progress, highlights, answers and session data/);
  assert.match(screen, /await purgeResourceProgress\(id\)/);
  assert.match(progress, /questionBankProgressService\.resetBankProgress/);
  assert.match(progress, /flashcardProgressService\.clearProgressForBank/);
  assert.match(progress, /userDataRepository\.remove\(key\)/);
});

test('the screen shows ids, groups and real sizes', () => {
  assert.match(screen, /className: "mm-rm-row-id", children: resourceId\(resource\)/);
  for (const label of ['Notebook', 'Libraries', 'Question Banks', 'Flashcards']) {
    assert.match(screen, new RegExp(`label: "${label}"`), label);
  }
  assert.match(screen, /invokeNative\("local_resource_usage"\)/);
  assert.match(screen, /invokeNative\("delete_local_resource", \{ resourceId: id \}\)/);
});

test('the deletion outcome is reported and follow-ups cannot mask it', () => {
  assert.match(screen, /setMessage\(`Deleted \$\{name\}\. Its saved progress was removed too\.`\)/);
  assert.match(screen, /Resource deleted, but its saved data could not be fully purged/);
  const filesDelete = screen.indexOf('Failed to delete resource files');
  const success = screen.indexOf('Its saved progress was removed too.');
  assert.ok(filesDelete !== -1 && success !== -1 && filesDelete < success);
});

test('groups are ordered libraries, banks, flashcards, notebook', () => {
  const order = ['label: "Libraries"', 'label: "Question Banks"', 'label: "Flashcards"', 'label: "Notebook"']
    .map(label => screen.indexOf(label));
  assert.ok(order.every(i => i !== -1), 'every group must exist');
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});

test('the Resources screen reuses the home library icon and shows refresh state', () => {
  assert.match(screen, /label: "Libraries", icon: LibraryBookIcon/);
  assert.doesNotMatch(screen, /clearCache\(\)/, 'the native manager has no clearCache');
  assert.match(screen, /typeof unifiedResourceManager\.refreshCatalog === "function"/);
  assert.match(screen, /children: refreshing \? "Refreshing…" : "Refresh"/);
  assert.match(screen, /disabled: refreshing/);
});
