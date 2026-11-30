// qbank-pdf-export.test.cjs — the walkthrough PDF must actually reach disk.
//
// The button used to end with `a.save(g)` (jsPDF -> FileSaver shim -> a blob
// `<a download>` + synthetic click). On desktop that is a silent no-op: the
// vendored wry registers a download handler only when a
// `download_started_handler` is set, and the app sets none. The Android branch
// above it went through `window.Capacitor`, which has been dead since Capacitor
// was removed, so it never ran either.
//
// The save now mirrors the Anki `.apkg` path: base64 out of jsPDF, the Android
// FileSystemBridge writes it to Downloads, desktop uses the native save dialog
// plus the Rust `write_base64_file` command, and the blob anchor survives only
// as the web/PWA fallback.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const A = (...p) => path.join(ROOT, 'public', 'assets', ...p);
const read = f => fs.readFileSync(f, 'utf8');

const qbank = read(A('qbank.js'));
const libRs = read(path.join(ROOT, 'src-tauri', 'src', 'lib.rs'));

// The PDF button: from the export-an-overview handler to the toast that
// follows it. Anchored on the toast text so a moved block fails loudly.
const start = qbank.indexOf('const g = s ? `AI-Overview-${s}.pdf`');
const end = qbank.indexOf('it.success("PDF exported successfully")', start);
const body = start !== -1 && end > start ? qbank.slice(start, end) : '';

test('the PDF export handler is still where this test expects it', () => {
  assert.ok(start !== -1 && end > start, 'the AI overview PDF save block moved - update this test');
  assert.ok(body.length > 400, 'PDF save block not found');
});

test('the dead Capacitor branch is gone', () => {
  assert.doesNotMatch(body, /window\.Capacitor/,
    'the Capacitor plugin call has been dead since Capacitor was removed');
  assert.doesNotMatch(body, /MingMingExport/,
    'the Capacitor export plugin no longer exists');
});

test('the bytes come out of jsPDF as base64', () => {
  assert.match(body, /\.output\("datauristring",\s*\{\s*filename:\s*g\s*\}\)\.split\(","\)\[1\]/,
    'the PDF must be rendered to a base64 string, which every platform can write');
  assert.doesNotMatch(body, /\.output\("blob"/, 'a Blob cannot be handed to the native save path');
});

test('each platform saves through its own real writer', () => {
  // Android: the Kotlin FileSystemBridge (same flag the backup uses).
  assert.match(body, /rt\?\.name === "tauri" && rt\.hasDownloadsBridge/,
    'the Android branch must test hasDownloadsBridge, not the method presence');
  assert.match(body, /rt\.saveToDownloads\(g, base64\)/,
    'Android must save to Downloads through the bridge');

  // Desktop: native save dialog + Rust write, exactly like the Anki deck.
  assert.match(body, /rt\?\.name === "tauri" && rt\.hasSaveDialog/,
    'desktop must branch on the save-dialog capability');
  assert.match(body, /rt\.saveBase64File\(g, base64,\s*\{/,
    'desktop must save through the dialog + write_base64_file');
  assert.match(body, /extensions:\s*\[\s*"pdf"\s*\]/,
    'the dialog must filter for .pdf so the file keeps its extension');
  assert.match(libRs, /commands::write_base64_file/, 'write_base64_file must be registered in generate_handler!');

  // Web/PWA: the blob anchor stays, as the last resort.
  assert.match(body, /return a\.save\(g\), !0;/,
    'the web/PWA download fallback must stay');
});

test('a cancelled desktop save reports nothing and writes no toast', () => {
  assert.match(body, /if \(!saved\) return at\.info\("PDF export cancelled"/,
    'cancel is not an error and must not claim a save');
  // The handler returns true/false and the toast is gated on that value: the
  // inner function is awaited, so `await … || it.success(…)` only fires on true.
  assert.match(qbank.slice(end - 40, end + 60), /\|\| it\.success\("PDF exported successfully"\)/,
    'the success toast must be gated on the save result');
  assert.match(qbank, /await \(async function\(\{\s*questionText:/,
    'the inner function must be awaited for the result to reach the toast');
});
