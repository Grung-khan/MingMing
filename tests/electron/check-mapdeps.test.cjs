// check-mapdeps.test.cjs — the mapDeps gate must fail, not warn, on the
// two silent-404 shapes: an index past the catalog and a call that appears
// before its catalog. It must also catch the shared catalogs drifting apart.
//
// Fixtures live in fixtures/mapdeps-tree/<case>/.

const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const ROOT = path.join(__dirname, "..", "..");
const SCRIPT = path.join(ROOT, "scripts", "check-mapdeps.cjs");
const FIXTURES = path.join(__dirname, "fixtures", "mapdeps-tree");
const { checkTree } = require(SCRIPT);

function fixture(name) {
    return path.join(FIXTURES, name);
}

test("valid catalog passes", () => {
    assert.deepEqual(checkTree(fixture("valid")), []);
});

test("out-of-range index is an error", () => {
    const problems = checkTree(fixture("out-of-range"));
    assert.equal(problems.length, 1, problems.join("\n"));
    assert.match(problems[0], /index 5 out of range \(catalog has 2 entries\)/);
});

test("missing catalog file is an error", () => {
    const problems = checkTree(fixture("missing-file"));
    assert.ok(problems.some(p => /catalog entry missing on disk -> "gone\.js"/.test(p)), problems.join("\n"));
    assert.ok(problems.some(p => /index 1 -> "gone\.js" missing on disk/.test(p)), problems.join("\n"));
});

test("two shared catalogs disagreeing names the first differing index", () => {
    const problems = checkTree(fixture("two-catalogs"));
    assert.equal(problems.length, 1, problems.join("\n"));
    assert.match(problems[0], /ui-components\.js: catalog differs from index\.js at index 1/);
});

test("call before catalog definition is an error", () => {
    const problems = checkTree(fixture("call-before-catalog"));
    assert.equal(problems.length, 1, problems.join("\n"));
    assert.match(problems[0], /call before catalog definition/);
});

test("CLI exits 1 on a failing tree", () => {
    const r = spawnSync(process.execPath, [SCRIPT, fixture("out-of-range")], {
        cwd: ROOT,
        encoding: "utf8",
    });
    assert.equal(r.status, 1, `${r.stdout || ""}${r.stderr || ""}`);
    assert.match(`${r.stdout || ""}${r.stderr || ""}`, /out of range/);
});
