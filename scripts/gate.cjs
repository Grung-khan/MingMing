// gate.cjs — one-command full pre-commit gate
// -----------------------------------------------------------------------
// Runs every cheap static gate in dependency order so a single
// `npm run gate` replaces the manual sequence I previously re-ran by hand.
//
// Order matters: syntax → export contract → cross-module imports →
// mapDeps integrity → Tauri runtime tripwires → unit tests.
//
// Steps (skip any with `--skip <step1,step2>`):
//   1. syntax:    node --check every public/assets/*.js + root IIFEs
//   2. exports:   scripts/check-exports.cjs     (named import contract)
//   3. imports:   scripts/check-imports.cjs     (module import validity)
//   4. mapdeps:   scripts/check-mapdeps.cjs     (catalog/index exist-check)
//   5. taurilint: scripts/tauri-lint.cjs        (scheme/dev-route tripwires)
//   6. reacttypes: scripts/check-react-types.cjs (jsx-type/tdz/unref guard)
//   7. tests:     npm run test:electron         (node:test suite in tests/electron/)
//
// Exit 1 if any step fails. Does NOT build/stage — use
// `node scripts/prepare-tauri-build.cjs` after for the full packaged path.

const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
const skipIdx = args.indexOf("--skip");
const SKIP = new Set(skipIdx >= 0 ? args[skipIdx + 1].split(",").map(s => s.trim()) : []);

const results = [];
function run(label, key, cmd, argsArr, opts = {}) {
    if (SKIP.has(key)) { results.push({ label, ok: "skip" }); console.log(`\n— ${label} [skipped]`); return; }
    console.log(`\n— ${label} —`);
    const r = spawnSync(cmd, argsArr, { stdio: "inherit", ...opts });
    results.push({ label, ok: r.status === 0 ? true : false });
}

// 1. syntax check every .js under public/ (assets + root classic scripts)
if (!SKIP.has("syntax")) {
    console.log("\n— 1/7 syntax (node --check) —");
    const targets = fs.readdirSync(path.join("public", "assets")).filter(f => f.endsWith(".js")).map(f => path.join("public", "assets", f))
        .concat(fs.readdirSync("public").filter(f => f.endsWith(".js")).map(f => path.join("public", f)));
    let bad = 0;
    for (const f of targets) {
        const r = spawnSync(process.execPath, ["--check", f], { stdio: "ignore" });
        if (r.status !== 0) { bad++; console.log(`  SYNTAX FAIL: ${f}`); }
    }
    console.log(bad === 0 ? `  ok (${targets.length} files)` : `  ${bad} file(s) failed syntax`);
    results.push({ label: "syntax", ok: bad === 0 });
} else { results.push({ label: "syntax", ok: "skip" }); }

run("2/7 export contracts (check-exports)", "exports", process.execPath, ["scripts/check-exports.cjs"]);
run("3/7 module imports (check-imports)", "imports", process.execPath, ["scripts/check-imports.cjs"]);
run("4/7 mapDeps integrity (check-mapdeps)", "mapdeps", process.execPath, ["scripts/check-mapdeps.cjs"]);
run("5/7 Tauri runtime tripwires (tauri-lint)", "taurlint", process.execPath, ["scripts/tauri-lint.cjs"]);
run("6/7 React-shape guard (react-types)", "reacttypes", process.execPath, ["scripts/check-react-types.cjs"]);
run("7/7 unit tests (test:electron)", "tests", "npm", ["run", "test:electron"]);

console.log("\n═══════════ GATE SUMMARY ═══════════");
let nf = 0;
for (const r of results) {
    const mark = r.ok === true ? "PASS" : r.ok === "skip" ? "skip" : "FAIL";
    if (r.ok === false) nf++;
    console.log(`  ${mark.padEnd(4)} ${r.label}`);
}
if (nf === 0 && results.some(r => r.ok !== false)) {
    console.log(nf === 0 && results.every(r => r.ok === true) ? "ALL GATES PASS" : "ALL GATES PASS (with skips)");
    process.exit(0);
} else {
    console.log(`${nf} gate${nf === 1 ? "" : "s"} failing`);
    process.exit(1);
}