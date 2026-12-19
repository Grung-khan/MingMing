// gate-scripts.test.cjs — check-imports.cjs must be AST-based and able to fail.
//
// The old checker was a regex over four hardcoded files that never called
// process.exit, so the gate step could not fail. These fixtures pin the new
// behaviour: inline exports resolve by name, and a missing named export,
// file, or dynamic-import target is a failure with a file:line report.

const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const ROOT = path.join(__dirname, "..", "..");
const SCRIPT = path.join(ROOT, "scripts", "check-imports.cjs");
const FIXTURES = path.join(__dirname, "fixtures", "gate-tree");

function run(fixture) {
    const r = spawnSync(process.execPath, [SCRIPT, path.join(FIXTURES, fixture)], {
        cwd: ROOT,
        encoding: "utf8",
    });
    return { status: r.status, out: `${r.stdout || ""}${r.stderr || ""}` };
}

test("inline export imported by name passes", () => {
    const r = run("inline-export");
    assert.equal(r.status, 0, r.out);
});

test("clean tree passes", () => {
    const r = run("clean");
    assert.equal(r.status, 0, r.out);
});

test("missing named export fails", () => {
    const r = run("missing-named");
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /consumer\.js:1: "absent" is not exported by "\.\/lib\.js"/);
});

test("missing file fails", () => {
    const r = run("missing-file");
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /consumer\.js:1: cannot resolve "\.\/nowhere\.js"/);
});

test("missing dynamic-import target fails", () => {
    const r = run("missing-dynamic");
    assert.equal(r.status, 1, r.out);
    assert.match(r.out, /consumer\.js:2: cannot resolve "\.\/nowhere-dynamic\.js"/);
});
