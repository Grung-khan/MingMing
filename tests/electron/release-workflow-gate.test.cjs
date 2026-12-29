const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// WHY: a pushed release tag (v*) must never build/publish artifacts from a red
// tree. The release workflow must run the same gate as CI and block every
// release job on it, so a broken master/tag cannot ship.
const RELEASE_PATH = path.join(process.cwd(), '.github', 'workflows', 'release.yml');
const GATE_PATH = path.join(process.cwd(), '.github', 'workflows', 'gate.yml');

const release = fs.readFileSync(RELEASE_PATH, 'utf8');
const gate = fs.readFileSync(GATE_PATH, 'utf8');

function jobBlock(src, name) {
  // Top-level job keys are indented exactly two spaces under `jobs:`.
  const marker = `  ${name}:\n`;
  const start = src.indexOf(marker);
  if (start === -1) return '';
  const rest = src.slice(start + marker.length);
  const next = rest.match(/\n  [a-zA-Z0-9_-]+:\n/);
  const end = next ? start + marker.length + next.index + 1 : src.length;
  return src.slice(start, end);
}

function needsOf(block) {
  // Captures `needs: gate` or `needs: [gate, linux-arm64]` (inline) or
  // a YAML list form. Returns the raw needs value/lines for simple matching.
  const m = block.match(/^    needs:\s*(.+)$/m);
  if (m) return m[1].trim();
  // list form: needs:\n      - gate\n      - linux-arm64
  const list = block.match(/^    needs:\n((?:      - .+\n)+)/m);
  return list ? list[1] : '';
}

test('release workflow has a gate job that mirrors CI gate steps', () => {
  const block = jobBlock(release, 'gate');
  assert.ok(block, 'release.yml must define a top-level gate job');
  assert.match(block, /actions\/checkout@v4/, 'gate job must checkout');
  assert.match(block, /actions\/setup-node@v4/, 'gate job must setup node');
  assert.match(block, /node-version:\s*22/, 'gate job must pin node 22');
  assert.match(block, /cache:\s*npm/, 'gate job must cache npm');
  assert.match(block, /run:\s*npm ci/, 'gate job must install deps');
  assert.match(block, /run:\s*npm run build-vendor/, 'gate job must build vendor bundles');
  assert.match(block, /run:\s*npm run gate/, 'gate job must run the gate');
  assert.doesNotMatch(block, /continue-on-error\s*:\s*true/i, 'gate job must not continue on error');
});

test('release gate job stays in lockstep with gate.yml', () => {
  // Same core commands as the canonical gate workflow, so release cannot drift.
  for (const cmd of ['npm ci', 'npm run build-vendor', 'npm run gate']) {
    assert.ok(gate.includes(cmd), `gate.yml should contain ${cmd} (test assumption)`);
    const block = jobBlock(release, 'gate');
    assert.ok(block.includes(cmd), `release gate job must contain ${cmd}`);
  }
});

test('every release build/publish job is gated', () => {
  const linux = jobBlock(release, 'linux-arm64');
  const publish = jobBlock(release, 'publish');
  assert.ok(linux, 'linux-arm64 job must exist');
  assert.ok(publish, 'publish job must exist');

  const linuxNeeds = needsOf(linux);
  assert.match(linuxNeeds, /\bgate\b/, 'linux-arm64 must need gate');

  const publishNeeds = needsOf(publish);
  assert.match(publishNeeds, /\bgate\b/, 'publish must need gate');
  assert.match(publishNeeds, /\blinux-arm64\b/, 'publish must still need linux-arm64');
});

test('pwa deployment ships alongside the release builds, gated like the rest', () => {
  const pwa = jobBlock(release, 'deploy-pwa');
  assert.ok(pwa, 'release.yml must define a deploy-pwa job');
  assert.match(needsOf(pwa), /\bgate\b/, 'deploy-pwa must need gate');
  assert.match(pwa, /targets:\s*wasm32-unknown-unknown/, 'deploy-pwa must set up the wasm32 target (prebuild:pwa runs build:wasm)');
  assert.match(pwa, /wasm-bindgen-cli --version 0\.2\.130 --locked/, 'wasm-bindgen-cli must match the Cargo.lock pin');
  assert.match(pwa, /GH_TOKEN:\s*\$\{\{\s*secrets\.ACTIONS_TOKEN\s*\}\}/, 'gh-pages push must authenticate with the release token');
  assert.match(pwa, /npm run deploy:pwa/, 'deploy-pwa must run the repo deploy script');
  assert.doesNotMatch(pwa, /continue-on-error\s*:\s*true/i, 'deploy-pwa must not continue on error');
});

test('publish job grants the built-in token contents:write for the primary repo', () => {
  const publish = jobBlock(release, 'publish');
  assert.ok(publish, 'release.yml must define a publish job');
  assert.match(publish, /permissions:\s*\n\s+contents:\s*write/, 'publish must grant contents:write so GITHUB_TOKEN can create the primary release');
  assert.match(publish, /GITHUB_TOKEN:\s*\$\{\{\s*secrets\.GITHUB_TOKEN\s*\}\}/, 'publish step must pass the built-in GITHUB_TOKEN');
  assert.match(publish, /GH_TOKEN:\s*\$\{\{\s*secrets\.ACTIONS_TOKEN\s*\}\}/, 'publish step must keep the PAT for the mirror repo');
});

test('gate is not skippable', () => {
  const block = jobBlock(release, 'gate');
  assert.ok(block, 'gate job must exist');
  // No job-level if that would bypass the gate.
  const ifLine = block.match(/^    if:\s*(.+)$/m);
  assert.equal(ifLine, null, 'gate job must not have an if: condition that could skip it');
});
