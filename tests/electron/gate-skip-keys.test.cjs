const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const gatePath = path.join(ROOT, "scripts", "gate.cjs");
const pkgPath = path.join(ROOT, "package.json");

function read(file) {
  return fs.readFileSync(file, "utf8");
}

function headerKeys(src) {
  // Header lines look like: //   6. tauri-lint: scripts/tauri-lint.cjs ...
  const keys = [];
  const re = /^\s*\/\/\s+\d+\.\s+([a-z0-9-]+):\s+/gm;
  let m;
  while ((m = re.exec(src))) keys.push(m[1]);
  return keys;
}

function codeKeys(src) {
  // run("label", "key", cmd, ...)
  const keys = new Set();
  const runRe = /\brun\(\s*"[^"]*"\s*,\s*"([^"]+)"\s*,/g;
  let m;
  while ((m = runRe.exec(src))) keys.add(m[1]);

  // manual syntax block: SKIP.has("syntax") is the guard
  const hasRe = /SKIP\.has\("([^"]+)"\)/g;
  while ((m = hasRe.exec(src))) keys.add(m[1]);

  return [...keys];
}

test("gate tauri-lint step uses canonical skip key (not misspelled taurlint)", () => {
  const src = read(gatePath);

  // Exact key present for the tauri-lint step
  assert.match(
    src,
    /run\("6\/8 Tauri runtime tripwires \(tauri-lint\)",\s*"tauri-lint",/,
    "tauri-lint step must use skip key \"tauri-lint\""
  );

  // Misspelled key must not appear anywhere
  assert.doesNotMatch(src, /\btaurlint\b/, "misspelled skip key \"taurlint\" must not appear");
  // Also guard against the header's old form
  assert.doesNotMatch(src, /\/\/\s+\d+\.\s+taurilint:/, "header must not use \"taurilint\"");
});

test("gate header skip names match actual code skip keys exactly", () => {
  const src = read(gatePath);
  const documented = headerKeys(src).sort();
  const actual = codeKeys(src).sort();

  assert.deepEqual(
    documented,
    actual,
    `header-documented keys (${documented.join(", ")}) must match code keys (${actual.join(", ")})`
  );

  // Sanity: we expect the full known set (guards against a loose parser silently returning empty)
  const expected = [
    "barrelimports",
    "exports",
    "imports",
    "mapdeps",
    "reacttypes",
    "syntax",
    "tauri-lint",
    "tests",
  ];
  assert.deepEqual(actual, expected, "gate skip key set must match the known canonical set");
});

test("package.json has no dead mock-server / legacy-server scripts", () => {
  const pkg = JSON.parse(read(pkgPath));
  const scripts = pkg.scripts || {};
  assert.equal(Object.hasOwn(scripts, "mock-server"), false, "mock-server script must be removed");
  assert.equal(Object.hasOwn(scripts, "legacy-server"), false, "legacy-server script must be removed");
});
