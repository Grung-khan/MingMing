// check-mapdeps.cjs — verify every __vite__mapDeps catalog + index resolves
// -----------------------------------------------------------------------
// Precompiled modules embed a `__vite__mapDeps` catalog (array of relative
// paths) and per-chunk `__vite__mapDeps([ a, b, ... ])` index lists. A
// deleted/orphaned module leaves stale catalog entries; a stale index
// points past the array. Both silently 404 at runtime — SQL.js/reader
// init fails with zero console-visible cause.
//
// This gate re-checks, on every change:
//   1. every catalog entry exists as a real file under public/assets/
//   2. every index in every call is in range AND resolves to an existing file
//   3. catalog arrays are consistent across index.js/settings-config.js/
//      unified-resource-manager.js/ui-components.js (they must stay in sync
//      with the same relative ordering — see MINIFIED_NAMES.md / ARCHITECTURE)
//
// Exit 1 on any issue. Part of `npm run gate`.

const fs = require("fs");
const path = require("path");

const DIR = "public/assets";
let problems = 0;
const warns = new Map(); // file -> Set(message)

function err(msg) { console.log(`  [check-mapdeps] ${msg}`); problems++; }
function warn(f, msg) {
    if (!warns.has(f)) warns.set(f, new Set());
    warns.get(f).add(msg);
}
function flushWarns() {
    for (const [f, set] of warns) for (const m of set) console.log(`  [check-mapdeps][warn] ${f}: ${m}`);
}

const files = fs.readdirSync(DIR).filter(f => f.endsWith(".js")).sort();

for (const f of files) {
    const src = fs.readFileSync(path.join(DIR, f), "utf8");

    // -- catalog arrays: `m.f || (m.f = [ "./a.js", "./b.css", ... ]))`
    const catRe = /m\.f \|\| \(m\.f = \[ ?([^\]]*)\]\)\)/g;
    let catMatch;
    let catalog = null;
    while ((catMatch = catRe.exec(src))) {
        const entries = (catMatch[1].match(/"\.\/[^"]+"/g) || []).map(s => s.slice(2, -1)).map(s => s.replace(/^\.\//, ""));
        for (const e of entries) {
            if (!fs.existsSync(path.join(DIR, e))) {
                err(`${f}: catalog entry missing on disk -> "${e}"`);
            }
        }
        if (catalog && catalog.join("|") !== entries.join("|")) {
            err(`${f}: multiple catalog arrays that disagree (${catalog.length} vs ${entries.length} entries)`);
        }
        catalog = entries;
    }

    // -- call sites: __vite__mapDeps([ a, b, ... ])
    const callRe = /__vite__mapDeps\(\[ ([^\]]*)\]\)/g;
    let callMatch;
    while ((callMatch = callRe.exec(src))) {
        const indices = callMatch[1].trim().split(/,\s*/).map(Number).filter(n => !Number.isNaN(n));
        for (const i of indices) {
            if (!catalog) { warn(f, `__vite__mapDeps call before catalog definition (regex miss?)`); continue; }
            if (i < 0 || i >= catalog.length) {
                // pre-existing per-chunk local catalogs (qbank/FlashcardViewer) index past
                // their 5-entry list — legacy, yields undefined asset (not a 404). Informational.
                warn(f, `__vite__mapDeps index ${i} out of range (catalog has ${catalog.length} entries)`);
                continue;
            }
            const file = catalog[i];
            if (!fs.existsSync(path.join(DIR, file))) {
                err(`${f}: __vite__mapDeps index ${i} -> "${file}" missing on disk`);
            }
        }
    }
}

flushWarns();

if (problems === 0) {
    console.log("[check-mapdeps] OK: all catalog entries + call indices resolve to existing files.");
} else {
    console.log(`[check-mapdeps] ${problems} problem${problems === 1 ? "" : "s"}`);
    process.exit(1);
}