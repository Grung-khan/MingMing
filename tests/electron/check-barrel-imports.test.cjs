// check-barrel-imports.test.cjs — the barrel-import gate's three verdicts.
//
// Fixtures are throwaway directories: a banned leaf symbol through the
// barrel exits 1, a clean import set exits 0, and a named-import count above
// the recorded baseline exits 1.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', '..', 'scripts', 'check-barrel-imports.cjs');
const { BASELINE } = require(SCRIPT);

function fixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'barrel-imports-'));
  for (const [name, source] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), source);
  }
  return dir;
}

function run(dir) {
  return spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });
}

test('a banned leaf symbol through the barrel exits 1', () => {
  const dir = fixture({ 'app.js': 'import { logger, cn } from "./index.js";\n' });
  try {
    const r = run(dir);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /"logger" must be imported from \.\/logger\.js, not \.\/index\.js/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a clean import set exits 0', () => {
  const dir = fixture({ 'app.js': 'import { logger } from "./logger.js";\nimport { cn } from "./index.js";\n' });
  try {
    const r = run(dir);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /barrel imports ok \(1\/\d+ named imports/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a named-import count above the baseline exits 1', () => {
  const names = Array.from({ length: BASELINE + 1 }, (_, i) => `s${i}`).join(', ');
  const dir = fixture({ 'app.js': `import { ${names} } from "./index.js";\n` });
  try {
    const r = run(dir);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, new RegExp(`barrel imports grew to ${BASELINE + 1} named imports \\(baseline ${BASELINE}\\)`));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
