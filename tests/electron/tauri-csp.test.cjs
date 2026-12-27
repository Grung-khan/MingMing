/**
 * tauri-csp.test.cjs — CSP policy guard for the Tauri desktop/mobile shell.
 *
 * Rationale (Tauri v2, https://v2.tauri.app/security/csp/):
 * - CSP is enabled via tauri.conf.json `app.security.csp`. When set, Tauri
 *   appends nonces/hashes to the relevant CSP attributes automatically for its
 *   own bundled code/assets at compile time ("At compile time, Tauri appends
 *   its nonces and hashes to the relevant CSP attributes automatically to
 *   bundled code and assets..."; "Tauri adds nonces and hashes to
 *   `style-src` and `script-src`."). The inline theme-init script in
 *   public/index.html is our own, so its sha256 hash is pinned here.
 * - When a directive lists a nonce or a hash, browsers ignore
 *   `'unsafe-inline'` in it. Inline styles are used throughout the UI, so
 *   `dangerousDisableAssetCspModification` is set to ["style-src"] to keep
 *   style-src's 'unsafe-inline' effective while leaving script-src modified by
 *   Tauri (so Tauri's own injected scripts remain allowed).
 * - IPC on Windows WebView2 requires `http://ipc.localhost` in connect-src;
 *   other platforms use the `ipc:` scheme. The CSP doc example includes both:
 *   `"connect-src": "ipc: http://ipc.localhost"`.
 * - The custom media scheme `mingming-local://` is used for local content;
 *   WebView2 rewrites those fetches to `http://mingming-local.localhost/`, so
 *   both the scheme and the rewrite origin must be allowed.
 * - Network endpoints the app reaches (all user-initiated/opt-in or the
 *   startup update check): generativelanguage.googleapis.com (AI),
 *   api.github.com (update check), eutils.ncbi.nlm.nih.gov (opt-in online
 *   sources). No other external origins.
 * - devCsp is set separately so the Vite dev server/HMR works in dev while the
 *   production CSP has no localhost allowances. Config reference
 *   (https://v2.tauri.app/reference/config/#csp): "If `devCsp` is not
 *   specified, this value is also injected on dev." Setting devCsp means the
 *   main csp applies to the built app only.
 *
 * If this test fails on the hash, the inline theme-init script in
 * public/index.html changed — recompute the sha256 (base64) of the exact bytes
 * between the first <script> and its </script> and update app.security.csp and
 * app.security.devCsp.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = process.cwd();
const TAURI_CONF = path.join(ROOT, 'src-tauri', 'tauri.conf.json');
const INDEX_HTML = path.join(ROOT, 'public', 'index.html');

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function firstInlineScript(html) {
  const marker = '<script>';
  const start = html.indexOf(marker);
  assert.notEqual(start, -1, 'public/index.html must contain an inline <script>');
  const contentStart = start + marker.length;
  const end = html.indexOf('</script>', contentStart);
  assert.notEqual(end, -1, 'public/index.html inline <script> must close');
  return html.slice(contentStart, end);
}

function sha256Base64(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('base64');
}

function directive(csp, name) {
  const parts = csp.split(';').map((s) => s.trim()).filter(Boolean);
  const hit = parts.find((p) => p === name || p.startsWith(name + ' '));
  return hit || null;
}

function assertEssentialSources(csp, label) {
  for (const name of ['default-src', 'script-src', 'style-src', 'img-src', 'media-src', 'font-src', 'connect-src', 'worker-src', 'object-src', 'base-uri']) {
    assert.ok(directive(csp, name), `${label}: missing directive: ${name}`);
  }

  const script = directive(csp, 'script-src');
  assert.match(script, /(^|\s)'self'(\s|$)/, `${label}: script-src must allow 'self'`);
  assert.doesNotMatch(script, /'unsafe-inline'/, `${label}: script-src must not allow 'unsafe-inline'`);
  assert.match(script, /'sha256-[A-Za-z0-9+/=]+'/, `${label}: script-src must pin a sha256 hash`);

  const style = directive(csp, 'style-src');
  assert.match(style, /(^|\s)'self'(\s|$)/, `${label}: style-src must allow 'self'`);
  assert.match(style, /'unsafe-inline'/, `${label}: style-src must allow 'unsafe-inline'`);

  for (const name of ['img-src', 'media-src', 'font-src']) {
    const d = directive(csp, name);
    assert.match(d, /(^|\s)data:(\s|$)/, `${label}: ${name} must allow data:`);
    assert.match(d, /(^|\s)blob:(\s|$)/, `${label}: ${name} must allow blob:`);
    assert.match(d, /(^|\s)mingming-local:(\s|$)/, `${label}: ${name} must allow mingming-local:`);
    assert.match(d, /http:\/\/mingming-local\.localhost/, `${label}: ${name} must allow WebView2 rewrite origin`);
  }

  const connect = directive(csp, 'connect-src');
  assert.match(connect, /(^|\s)'self'(\s|$)/, `${label}: connect-src must allow 'self'`);
  assert.match(connect, /(^|\s)ipc:(\s|$)/, `${label}: connect-src must allow ipc: (Tauri IPC)`);
  assert.match(connect, /http:\/\/ipc\.localhost/, `${label}: connect-src must allow http://ipc.localhost (Tauri IPC on Windows WebView2)`);
  assert.match(connect, /(^|\s)mingming-local:(\s|$)/, `${label}: connect-src must allow mingming-local:`);
  assert.match(connect, /http:\/\/mingming-local\.localhost/, `${label}: connect-src must allow WebView2 rewrite origin`);
  for (const host of [
    'https://generativelanguage.googleapis.com',
    'https://api.github.com',
    'https://eutils.ncbi.nlm.nih.gov',
  ]) {
    assert.ok(connect.includes(host), `${label}: connect-src missing allowed endpoint: ${host}`);
  }

  const worker = directive(csp, 'worker-src');
  assert.match(worker, /(^|\s)'self'(\s|$)/, `${label}: worker-src must allow 'self'`);
  assert.match(worker, /(^|\s)blob:(\s|$)/, `${label}: worker-src must allow blob:`);

  assert.match(directive(csp, 'object-src'), /(^|\s)'none'(\s|$)/, `${label}: object-src must be 'none'`);
  assert.match(directive(csp, 'base-uri'), /(^|\s)'self'(\s|$)/, `${label}: base-uri must be 'self'`);
}

test('production CSP is present and pins the inline theme script hash', () => {
  const conf = readJson(TAURI_CONF);
  const csp = conf?.app?.security?.csp;
  assert.equal(typeof csp, 'string', 'app.security.csp must be a string');
  assert.ok(csp.trim().length > 0, 'app.security.csp must not be empty');
  assert.doesNotMatch(csp, /localhost:5123/, 'production csp must not contain localhost:5123 (dev origins belong in devCsp)');

  const html = fs.readFileSync(INDEX_HTML, 'utf8');
  const script = firstInlineScript(html);
  const expected = `'sha256-${sha256Base64(script)}'`;
  assert.ok(
    csp.includes(expected),
    `CSP script-src hash mismatch. Expected ${expected} from public/index.html's first inline <script>. ` +
      'If the theme-init script changed, recompute sha256 (base64) of the exact bytes between <script> and </script> and update app.security.csp and app.security.devCsp.'
  );
});

test('production CSP contains required directives and sources', () => {
  const conf = readJson(TAURI_CONF);
  assertEssentialSources(conf.app.security.csp, 'csp');
});

test('devCsp exists for Vite dev/HMR and keeps the same essential sources', () => {
  const conf = readJson(TAURI_CONF);
  const devCsp = conf?.app?.security?.devCsp;
  assert.equal(typeof devCsp, 'string', 'app.security.devCsp must be a string');
  assert.ok(devCsp.trim().length > 0, 'app.security.devCsp must not be empty');

  assertEssentialSources(devCsp, 'devCsp');

  const connect = directive(devCsp, 'connect-src');
  assert.match(connect, /(^|\s)http:\/\/localhost:5123(\s|$)/, 'devCsp connect-src must allow Vite dev server origin');
  assert.match(connect, /(^|\s)ws:\/\/localhost:5123(\s|$)/, 'devCsp connect-src must allow Vite HMR websocket');
});

test('style-src CSP modification is disabled so unsafe-inline survives', () => {
  const conf = readJson(TAURI_CONF);
  const mod = conf?.app?.security?.dangerousDisableAssetCspModification;
  assert.deepEqual(
    mod,
    ['style-src'],
    "dangerousDisableAssetCspModification must be [\"style-src\"] so Tauri does not inject nonces/hashes into style-src (which would make browsers ignore 'unsafe-inline' needed for UI styles); script-src stays Tauri-managed so injected app scripts are hashed"
  );
});
