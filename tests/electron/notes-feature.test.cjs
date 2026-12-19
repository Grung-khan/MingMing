const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function read(rel) {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
}

const rust = read(path.join('src-tauri', 'src', 'notes.rs'));
const service = read(path.join('public', 'assets', 'notes-service.js'));
const editor = read(path.join('public', 'assets', 'notes-editor.js'));
const screen = read(path.join('public', 'assets', 'notebook-screen.js'));
const ui = read(path.join('public', 'assets', 'ui-components.js'));
const index = read(path.join('public', 'assets', 'index.js'));
const backup = read(path.join('src-tauri', 'src', 'backup.rs'));
const articleMode = read(path.join('public', 'assets', 'ArticleMode.js'));
const reader = read(path.join('public', 'assets', 'DatabaseReaderAdapter.js'));

test('notes.db uses the library schema the article reader understands', () => {
  assert.match(rust, /CREATE TABLE IF NOT EXISTS Docs/);
  assert.match(rust, /CREATE TABLE IF NOT EXISTS TOC/);
  assert.match(rust, /CREATE TABLE IF NOT EXISTS Search/);
  assert.match(rust, /"resourceId": "notebook"/);
  assert.match(rust, /"primaryDb": "notes.db"/);
  assert.match(rust, /"adapter": "article"/);
  assert.match(rust, /"docs": "Docs", "toc": "TOC", "search": "Search"/);
  assert.match(rust, /ON TOC\(docId\) WHERE docId IS NOT NULL/,
    'one TOC row per note keeps restore unambiguous');
});

test('legacy notes are only cleared after a verified import', () => {
  assert.match(service, /if \(Number\(imported\) < expected\)/);
  const importAt = service.indexOf('notes_import_legacy');
  const removeAt = service.indexOf('safeLocalStorage.removeItem(NOTES_LEGACY_KEY)');
  assert.ok(importAt !== -1 && removeAt !== -1 && importAt < removeAt,
    'the legacy key must be removed only after the import call');
  assert.match(service, /LS_KEYS\.NOTES_MIGRATED/);
  assert.match(service, /LS_KEYS\.NOTE_DRAFT/);
});

test('editor: compact toolbar above the title, drafts and a warn dialog', () => {
  const toolbar = editor.indexOf('mm-notes-toolbar');
  const title = editor.indexOf('mm-notes-title-row');
  assert.ok(toolbar !== -1 && title !== -1 && toolbar < title,
    'the toolbar must come before the title row');
  assert.match(editor, /writeDraft\(/);
  assert.match(editor, /readDraft\(/);
  assert.match(editor, /clearDraft\(/);
  assert.match(editor, /Unsaved changes/);
  assert.match(editor, /Keep draft/);
  assert.match(editor, /Discard/);
  assert.doesNotMatch(editor, /mm-notes-sidebar/,
    'browsing notes belongs to the Notebook tab, not the editor');
});

test('notebook screen is a lazy route with a default export', () => {
  assert.match(screen, /export function NotebookScreen/);
  assert.match(screen, /export default NotebookScreen;/,
    'React.lazy resolves the default export');
  assert.match(screen, /buildCatalogItems/);
  assert.match(screen, /initialDocId/);
  assert.match(ui, /import\("\.\/notebook-screen\.js"\)/);
});

test('Notebook is mode 16 on home and in the drawer', () => {
  assert.match(read(path.join('public', 'assets', 'screen-modes.js')), /Notebook: 16/);
  assert.match(index, /import \{ NAV_MODES as xa \} from "\.\/screen-modes\.js";/);
  assert.match(ui, /label: "Notebook"/);
  assert.match(read(path.join('public', 'assets', 'HomeScreen.js')), /id: PageType\.Notebook/);
});

test('backup reads and writes notes.db', () => {
  assert.match(backup, /crate::notes::export_notes_json_at\(path\)/);
  assert.match(backup, /crate::notes::stage_notes_import_at\(path, &text\)/);
  assert.match(backup, /crate::notes::notes_db_exists\(\)/);
  assert.match(ui, /getCachedNotesValue\(\)/);
});

test('notebook is hidden from the Libraries tab and keeps its manifest', () => {
  assert.match(articleMode, /resourceId !== "notebook"/);
  assert.match(articleMode, /path\.endsWith\(":notebook"\)/);
});

test('Add note keeps the selection formatting', () => {
  assert.match(reader, /title: "Add note"/);
  assert.match(reader, /sel\.getRangeAt\(0\)\.cloneContents\(\)/,
    'the toolbar must pass the rich HTML of the selection');
  assert.match(editor, /rich \? sanitizeHtml\(pendingContent\) : plainToHtml\(pendingContent\)/);
});

test('editor toolbar reflects the active formatting', () => {
  assert.match(editor, /queryCommandState\("bold"\)/);
  assert.match(editor, /queryCommandValue\("formatBlock"\)/);
  assert.match(editor, /active: formatState\.h1/);
  assert.match(editor, /active: formatState\.bold/);
});

test('note viewer keeps bold text and hides library chrome', () => {
  assert.match(reader, /noteViewer \? t : collapseBoldParagraphs\(t\)/,
    'whole-bold paragraphs must not be collapsed into headings in a note');
  assert.match(reader, /onBookmarkClick: noteViewer \? void 0 : onBookmarkClick/);
  assert.match(reader, /onNotebookClick: noteViewer \? void 0 :/);
  assert.match(reader, /!embeddedShell && !noteViewer && sidebarOpen/);
  assert.match(reader, /"aria-label": noteViewer \? "Notebook" : "Libraries"/,
    'the library button becomes a Notebook button in the note viewer');
  assert.match(reader, /!noteViewer && n\.jsx\("button", \{\s*onClick: onNotebookClick/,
    'the duplicate notebook action must be hidden in the note viewer');
});
