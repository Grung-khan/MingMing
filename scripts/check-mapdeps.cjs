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
//   3. the shared catalog arrays of index.js/settings-config.js/ui-components.js
//      are identical (same relative ordering) and name the first differing
//      index when they are not. qbank.js / FlashcardViewer.js keep their own
//      per-chunk local catalogs and are excluded from that comparison.
//
// Usage: node scripts/check-mapdeps.cjs [dir]   (default: public/assets)
// Exit 1 on any issue. Part of `npm run gate`.

"use strict";

const fs = require("fs");
const path = require("path");

const CATALOG_RE = /m\.f \|\| \(m\.f = \[ ?([^\]]*)\]\)\)/g;
const CALL_RE = /__vite__mapDeps\(\[([^\]]*)\]\)/g;

// Files whose catalogs must stay in lockstep. qbank.js and FlashcardViewer.js
// are deliberately absent: they are per-chunk local catalogs with their own
// (shorter) relative ordering.
const SHARED_CATALOG_FILES = ["index.js", "settings-config.js", "ui-components.js"];

function catalogEntries(raw) {
    return (raw.match(/"\.\/[^"]+"/g) || [])
        .map(s => s.slice(1, -1))
        .map(s => s.replace(/^\.\//, ""));
}

/**
 * Check one directory of precompiled modules.
 * @param {string} dir directory holding the .js modules
 * @returns {string[]} problems (empty when the tree is consistent)
 */
function checkTree(dir) {
    const problems = [];
    const err = msg => problems.push(msg);
    const files = fs.readdirSync(dir).filter(f => f.endsWith(".js")).sort();
    const catalogs = new Map(); // file -> entries | null

    for (const f of files) {
        const src = fs.readFileSync(path.join(dir, f), "utf8");

        // -- catalog arrays: `m.f || (m.f = [ "./a.js", "./b.css", ... ]))`
        let catalog = null;
        let catalogAt = -1; // offset of the first catalog array in the file
        CATALOG_RE.lastIndex = 0;
        let catMatch;
        while ((catMatch = CATALOG_RE.exec(src))) {
            if (catalogAt < 0) catalogAt = catMatch.index;
            const entries = catalogEntries(catMatch[1]);
            for (const e of entries) {
                if (!fs.existsSync(path.join(dir, e))) {
                    err(`${f}: catalog entry missing on disk -> "${e}"`);
                }
            }
            if (catalog && catalog.join("|") !== entries.join("|")) {
                err(`${f}: multiple catalog arrays that disagree (${catalog.length} vs ${entries.length} entries)`);
            }
            catalog = entries;
        }
        catalogs.set(f, catalog);

        // -- call sites: __vite__mapDeps([ a, b, ... ])
        CALL_RE.lastIndex = 0;
        let callMatch;
        while ((callMatch = CALL_RE.exec(src))) {
            const raw = callMatch[1].trim();
            const indices = raw ? raw.split(/,\s*/).map(Number).filter(n => !Number.isNaN(n)) : [];
            for (const i of indices) {
                if (!catalog || callMatch.index < catalogAt) {
                    err(`${f}: __vite__mapDeps call before catalog definition (regex miss?)`);
                    continue;
                }
                if (i < 0 || i >= catalog.length) {
                    err(`${f}: __vite__mapDeps index ${i} out of range (catalog has ${catalog.length} entries)`);
                    continue;
                }
                const file = catalog[i];
                if (!fs.existsSync(path.join(dir, file))) {
                    err(`${f}: __vite__mapDeps index ${i} -> "${file}" missing on disk`);
                }
            }
        }
    }

    // -- shared catalog consistency across the main entry modules
    const shared = SHARED_CATALOG_FILES.filter(f => catalogs.get(f));
    if (shared.length > 1) {
        const base = shared[0];
        const baseEntries = catalogs.get(base);
        for (const f of shared.slice(1)) {
            const entries = catalogs.get(f);
            const common = Math.min(baseEntries.length, entries.length);
            let i = 0;
            while (i < common && baseEntries[i] === entries[i]) i++;
            if (i < common) {
                err(`${f}: catalog differs from ${base} at index ${i} ("${entries[i]}" vs "${baseEntries[i]}")`);
            } else if (baseEntries.length !== entries.length) {
                err(`${f}: catalog length differs from ${base} at index ${i} (${entries.length} vs ${baseEntries.length} entries)`);
            }
        }
    }

    return problems;
}

module.exports = { checkTree };

if (require.main === module) {
    const dir = path.resolve(process.argv[2] || path.join("public", "assets"));
    const problems = checkTree(dir);
    for (const p of problems) console.log(`  [check-mapdeps] ${p}`);
    if (problems.length === 0) {
        console.log("[check-mapdeps] OK: all catalog entries + call indices resolve to existing files.");
    } else {
        console.log(`[check-mapdeps] ${problems.length} problem${problems.length === 1 ? "" : "s"}`);
        process.exit(1);
    }
}
