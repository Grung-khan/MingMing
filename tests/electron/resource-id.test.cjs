// resource-id.test.cjs — the renderer must sanitize a resource name exactly
// the way the importer does.
//
// The importer writes a bank into a folder named after the zip's own top
// folder, and the renderer then asks for it under a sanitized id. When the
// two disagree the database cannot be found and the bank does not open: the
// importer kept underscores ("kmu_2nd_year_pulseprep") while the renderer
// turned them into dashes ("kmu-2nd-year-pulseprep").
//
// The rule is pinned here; src-tauri/tests/resource_paths.rs pins the same
// table on the Rust side, so if one side drifts the other test fails.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const read = f => fs.readFileSync(f, 'utf8');

test('the renderer sanitizes a resource id with the one rule', () => {
  const src = read(path.join(ASSETS, 'unified-resource-manager.js'));
  const lines = src.split('\n');
  const at = lines.findIndex(l => l.includes('function sanitizeResourceId'));
  assert.ok(at > -1, 'sanitizeResourceId must exist');
  // The body is the next line.
  const line = lines.slice(at, at + 2).join('\n');

  // Lowercase.
  assert.match(line, /\.toLowerCase\(\)/, 'the id must be lowercased');
  // A trailing archive or database extension is dropped, so "bank.db" and
  // "bank" are the same resource.
  assert.match(line, /\.\(zip\|db\|sqlite\|sqlite3\|bin\)\$/i,
    'an archive or database extension must be stripped');
  // Every run of anything else becomes ONE dash - not one per character,
  // which is what the Rust did before (it kept underscores and mapped each
  // character separately, so the two never agreed).
  assert.match(line, /replace\(\/\[\^a-z0-9\]\+\/g, "-"\)/,
    'a run of non-alphanumerics must become exactly one dash');
  // No leading or trailing dash.
  assert.match(line, /replace\(\/\^\-\+\|\-\+\$\/g, ""\)/,
    'the id must not start or end with a dash');
});

test('the same rule is used everywhere an id is derived from a name', () => {
  // The Electron-era filesystem discovery normalised ids with its own copy
  // of the rule; it must not drift from the canonical one.
  const settings = read(path.join(ASSETS, 'settings-config.js'));
  const norm = settings.split('\n').find(l => l.includes('const normId'));
  assert.ok(norm, 'the discovery path must normalise ids');
  assert.match(norm, /\[\^a-z0-9\]\+/,
    'the discovery path must use the same one-dash-per-run rule');
});

test('the Rust side pins the same table', () => {
  // The Rust test asserts these exact input/output pairs. If the renderer
  // changes its rule, this file and src-tauri/tests/resource_paths.rs have
  // to change together.
  const rust = read(path.join(process.cwd(), 'src-tauri', 'tests', 'resource_paths.rs'));
  for (const [input, output] of [
    ['KMU_2nd_Year_PulsePrep', 'kmu-2nd-year-pulseprep'],
    ['uworld-step2-2025', 'uworld-step2-2025'],
    ['My Bank', 'my-bank'],
    ['Bank (2024)', 'bank-2024'],
    ['bank.db', 'bank'],
  ]) {
    assert.ok(
      rust.includes(`("${input}", "${output}")`),
      `the Rust test must pin ${input} -> ${output}`
    );
  }
});
