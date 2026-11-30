// export-save-path — desktop exports must go through a real file write.
//
// The 2026-10-26 bug: exporting the backup on Linux logged
//   [DataExportService] Tauri saveToDownloads failed, falling through to download
//   Error: saveToDownloads not available
// and then wrote nothing. Two things were wrong:
//   * `saveToDownloads` exists on every platform (it throws when the Android
//     bridge is absent), so `if (rt.saveToDownloads)` passed on desktop, and
//   * the blob `<a download>` fallback is a silent no-op on WebKitGTK, because
//     the vendored wry registers a download handler only when a
//     `download_started_handler` is set - the app sets none.
// Desktop now saves through the native save dialog + the Rust `write_text_file`
// command. These tests drive the real runtime module with `__TAURI__` stubs.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const ASSETS = path.join(ROOT, 'public', 'assets');

// runtime-tauri.js caches the first invoke it sees, so one mutable stub serves
// every test in this file.
const invokeCalls = [];
let invokeResult = { path: '/tmp/backup.json', size: 42 };
let dialogResult = null;
let dialogOptions = null;

function installStubs() {
  const g = globalThis;
  g.window = g;
  g.document = {
    addEventListener() {},
    fullscreenElement: null,
    documentElement: { requestFullscreen() {} },
  };
  g.__TAURI__ = {
    core: {
      async invoke(command, args) {
        invokeCalls.push([ command, args ]);
        return invokeResult;
      },
    },
    dialog: {
      async save(options) {
        dialogOptions = options;
        return dialogResult;
      },
    },
  };
}

async function runtime() {
  installStubs();
  const mod = await import("file://" + path.join(ASSETS, "runtime-tauri.js"));
  return mod.createTauriRuntime();
}

test('the download capability is a flag, not the method\'s presence', async () => {
  const rt = await runtime();

  // Desktop: no Kotlin bridge injected.
  assert.equal(rt.hasDownloadsBridge, false);
  assert.equal(rt.hasSaveDialog, true);
  await assert.rejects(
    () => rt.saveToDownloads("x.json", "e30="),
    /saveToDownloads not available/,
    'the method still exists on desktop - it must throw, and callers must ask the flag'
  );

  // Android: FileSystemBridge present.
  globalThis.MingMingFileSystem = {
    saveToDownloads() { return JSON.stringify({ uri: "content://downloads/x.json" }); },
  };
  assert.equal(rt.hasDownloadsBridge, true);
  const saved = await rt.saveToDownloads("x.json", "e30=");
  assert.equal(saved.uri, "content://downloads/x.json");
  delete globalThis.MingMingFileSystem;

  // No dialog plugin registered (webview/headless): no save path claimed.
  delete globalThis.__TAURI__.dialog;
  assert.equal(rt.hasSaveDialog, false);
});

test('saveTextFile writes the export where the dialog points', async () => {
  const rt = await runtime();
  dialogResult = "/home/user/Downloads/MingMing-2026-10-26.json";
  invokeCalls.length = 0;

  const text = "{\"userSettings\":{}}";
  const result = await rt.saveTextFile("MingMing-2026-10-26.json", text);

  assert.deepEqual(invokeCalls, [
    [ "write_text_file", { path: "/home/user/Downloads/MingMing-2026-10-26.json", text } ],
  ]);
  assert.equal(result.path, "/tmp/backup.json", "the Rust result is returned to the caller");
  assert.equal(dialogOptions.defaultPath, "MingMing-2026-10-26.json");
  assert.deepEqual(dialogOptions.filters, [ { name: "JSON", extensions: [ "json" ] } ]);
});

test('a cancelled dialog is not a failure and writes nothing', async () => {
  const rt = await runtime();
  dialogResult = null;
  invokeCalls.length = 0;

  const result = await rt.saveTextFile("MingMing-2026-10-26.json", "{}");

  assert.equal(result, null);
  assert.deepEqual(invokeCalls, [], "cancel must not write or fall through to a blob");
});

test('saveBase64File saves a binary export the same way (Anki .apkg)', async () => {
  const rt = await runtime();
  dialogResult = "/home/user/Downloads/deck.apkg";
  invokeCalls.length = 0;

  const saved = await rt.saveBase64File("deck.apkg", "UEsDBAoAAAAA", {
    filters: [ { name: "Anki deck", extensions: [ "apkg" ] } ],
  });

  assert.deepEqual(invokeCalls, [
    [ "write_base64_file", { path: "/home/user/Downloads/deck.apkg", data: "UEsDBAoAAAAA" } ],
  ]);
  assert.equal(saved.path, "/tmp/backup.json");
  assert.deepEqual(dialogOptions.filters, [ { name: "Anki deck", extensions: [ "apkg" ] } ]);

  // Cancel is the same contract: null, no write.
  dialogResult = null;
  invokeCalls.length = 0;
  assert.equal(await rt.saveBase64File("deck.apkg", "UEsDBAoAAAAA"), null);
  assert.deepEqual(invokeCalls, []);
});

test('downloadExport branches on the capability flags and keeps a web fallback', () => {
  const SRC = fs.readFileSync(path.join(ASSETS, "ui-components.js"), "utf8");
  const start = SRC.indexOf("async downloadExport(e) {");
  assert.ok(start !== -1, "downloadExport moved - update this test");
  const body = SRC.slice(start, SRC.indexOf("\n    async importData(e)", start));
  assert.ok(body.length > 400, "downloadExport body not found");

  // The capability, never `rt.saveToDownloads` (which is defined everywhere).
  assert.match(body, /rt\?\.name === 'tauri' && rt\.hasDownloadsBridge/,
    "the Android branch must test hasDownloadsBridge");
  assert.doesNotMatch(body, /rt\?\.saveToDownloads/,
    "testing the method itself is what sent desktop exports through a failing call");
  assert.match(body, /rt\?\.name === 'tauri' && rt\.hasSaveDialog/,
    "desktop must branch on the save-dialog capability");
  assert.match(body, /rt\.saveTextFile\(t, r\)/,
    "desktop must save through the dialog + Rust write");
  // Cancel returns before the blob path.
  assert.match(body, /if \(!saved\) return void Xe\.info\("Data export cancelled"/);
  // Web/PWA still has the blob download.
  assert.match(body, /URL\.createObjectURL\(a\)/,
    "the web/PWA download fallback must stay");

  // The Rust half is registered and the dialog permission set permits save.
  const LIB = fs.readFileSync(path.join(ROOT, "src-tauri", "src", "lib.rs"), "utf8");
  assert.match(LIB, /commands::write_text_file,/, "write_text_file must be in generate_handler!");
  const CAP = fs.readFileSync(path.join(ROOT, "src-tauri", "capabilities", "default.json"), "utf8");
  assert.match(CAP, /"dialog:default"/, "dialog:default includes allow-save");
});
