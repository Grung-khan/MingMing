const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const GATE_YML = path.join(ROOT, '.github', 'workflows', 'gate.yml');
const CHECK = path.join(ROOT, 'scripts', 'check-staging.cjs');
const PREPARE = path.join(ROOT, 'scripts', 'prepare-tauri-build.cjs');
const PUBLIC = path.join(ROOT, 'public');

function read(p) {
  return fs.readFileSync(p, 'utf8');
}

function runCheck(stagingDir) {
  return spawnSync(process.execPath, [CHECK, stagingDir], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 30000,
  });
}

function copyFile(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function writeFile(p, content) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

function sourceChunkNames() {
  const assets = path.join(PUBLIC, 'assets');
  return fs.readdirSync(assets).filter((n) => /^chunk-.*\.js$/.test(n)).sort();
}

function filesToCopy() {
  return [
    'assets',
    'fonts',
    'icons',
    'images',
    'index.html',
    'manifest.json',
    'icon.png',
    'icon.ico',
    'manifest.webmanifest',
  ];
}

function makePassingFixture(tmpBase) {
  const staging = path.join(tmpBase, 'staging');
  fs.mkdirSync(staging, { recursive: true });

  // FILES_TO_COPY items that exist in source must exist in staging.
  for (const item of filesToCopy()) {
    const src = path.join(PUBLIC, item);
    if (!fs.existsSync(src)) continue;
    const dst = path.join(staging, item);
    const stat = fs.statSync(src);
    if (stat.isDirectory()) {
      fs.mkdirSync(dst, { recursive: true });
    } else {
      copyFile(src, dst);
    }
  }

  // assets: vendor must be byte-identical to source; index.js must exist;
  // every source chunk-*.js must exist. Copy all source JS for realism.
  const srcAssets = path.join(PUBLIC, 'assets');
  const dstAssets = path.join(staging, 'assets');
  fs.mkdirSync(dstAssets, { recursive: true });
  for (const name of fs.readdirSync(srcAssets)) {
    const src = path.join(srcAssets, name);
    if (fs.statSync(src).isFile() && name.endsWith('.js')) {
      copyFile(src, path.join(dstAssets, name));
    }
  }
  // Sanity: vendor is byte-identical (real copy).
  assert(fs.readFileSync(path.join(srcAssets, 'vendor.js')).equals(fs.readFileSync(path.join(dstAssets, 'vendor.js'))));

  // index.html: version marker replaced (as prepare-tauri-build.cjs does).
  // Do this AFTER the FILES_TO_COPY loop so the injected version wins.
  const srcIndex = read(path.join(PUBLIC, 'index.html'));
  assert(srcIndex.includes('<!--APP_VERSION-->'), 'source index.html must contain version marker');
  const injected = srcIndex.replace(
    '<!--APP_VERSION-->',
    '<script>window.__APP_VERSION__ = "0.0.0-test";</script>',
  );
  writeFile(path.join(staging, 'index.html'), injected);

  return staging;
}

test('gate.yml defines pwa/staging/smoke/wasm jobs with expected commands', () => {
  const yml = read(GATE_YML);
  // Job names
  for (const job of ['  gate:', '  pwa:', '  staging:', '  smoke:', '  wasm:']) {
    assert.match(yml, new RegExp('^' + job.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*$', 'm'), `missing job ${job.trim()}`);
  }
  // Core commands / evidence anchors
  assert.match(yml, /run:\s*npm run build:pwa\b/);
  assert.match(yml, /run:\s*node scripts\/prepare-tauri-build\.cjs\b/);
  assert.match(yml, /run:\s*node scripts\/check-staging\.cjs\b/);
  assert.match(yml, /run:\s*npx playwright install --with-deps chromium\b/);
  assert.match(yml, /run:\s*npm run smoke:vendor\b/);
  assert.match(yml, /run:\s*npm run build:wasm\b/);
  // wasm toolchain evidence (target + pinned wasm-bindgen version)
  assert.match(yml, /wasm32-unknown-unknown/);
  assert.match(yml, /wasm-bindgen-cli --version 0\.2\.130 --locked/);
});

test('gate.yml keeps same triggers and concurrency group as before', () => {
  const yml = read(GATE_YML);
  assert.match(yml, /push:\s*\n\s*branches:\s*\[master\]/);
  assert.match(yml, /pull_request:/);
  assert.match(yml, /group:\s*gate-\$\{\{\s*github\.ref\s*\}\}/);
  assert.match(yml, /cancel-in-progress:\s*true/);
});

test('check-staging passes on a valid synthetic staging fixture', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-staging-pass-'));
  try {
    const staging = makePassingFixture(tmp);
    const r = runCheck(staging);
    assert.equal(r.status, 0, `expected pass\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`);
    assert.match(r.stdout, /\[staging-check\] OK/);
    assert.match(r.stdout, /vendor\.js byte-identical/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('check-staging FAILS when vendor.js differs from source (corruption tripwire)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-staging-vendor-'));
  try {
    const staging = makePassingFixture(tmp);
    // Corrupt staged vendor (simulate terser mangling the esbuild facade).
    fs.writeFileSync(path.join(staging, 'assets', 'vendor.js'), 'export{}//corrupted\n');
    const r = runCheck(staging);
    assert.notEqual(r.status, 0, 'corrupted vendor must fail the check');
    const out = r.stdout + r.stderr;
    assert.match(out, /vendor\.js differs from source/);
    assert.match(out, /minifier corruption/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('check-staging FAILS when version marker is still present', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-staging-ver-'));
  try {
    const staging = makePassingFixture(tmp);
    const indexPath = path.join(staging, 'index.html');
    const html = fs.readFileSync(indexPath, 'utf8').replace(
      '<script>window.__APP_VERSION__ = "0.0.0-test";</script>',
      '<!--APP_VERSION-->',
    );
    fs.writeFileSync(indexPath, html);
    const r = runCheck(staging);
    assert.notEqual(r.status, 0);
    assert.match(r.stdout + r.stderr, /<!--APP_VERSION-->|version not injected/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('check-staging FAILS when a source chunk is missing from staging', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-staging-chunk-'));
  try {
    const staging = makePassingFixture(tmp);
    const chunks = sourceChunkNames();
    assert(chunks.length > 0, 'repo must have chunk-*.js files for this test to be meaningful');
    fs.rmSync(path.join(staging, 'assets', chunks[0]));
    const r = runCheck(staging);
    assert.notEqual(r.status, 0);
    assert.match(r.stdout + r.stderr, /chunk missing from staging/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('check-staging FAILS when web WASM payload is copied into staging', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-staging-wasm-'));
  try {
    const staging = makePassingFixture(tmp);
    fs.mkdirSync(path.join(staging, 'wasm'), { recursive: true });
    fs.writeFileSync(path.join(staging, 'wasm', 'sqlite3.wasm'), 'nope');
    const r = runCheck(staging);
    assert.notEqual(r.status, 0);
    assert.match(r.stdout + r.stderr, /wasm\/ must not be copied/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('check-staging default path matches prepare-tauri-build.cjs constant', () => {
  const prep = read(PREPARE);
  const check = read(CHECK);
  const prepConst = prep.match(/const stagingDir = path\.join\(root, 'build', 'staging', 'tauri-web'\);/);
  const checkConst = check.match(/path\.join\(root, 'build', 'staging', 'tauri-web'\)/);
  assert(prepConst, 'prepare-tauri-build.cjs stagingDir constant shape changed');
  assert(checkConst, 'check-staging.cjs must use the same stagingDir path formula');
});
