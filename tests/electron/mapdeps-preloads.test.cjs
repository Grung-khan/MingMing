// mapdeps-preloads.test.cjs — a dynamic import's preload list must point at
// the chunk it imports (P6-03).
//
// ui-components.js embeds a `__vite__mapDeps` catalog and passes preload index
// lists to the lazy-import helper. When the reset flow imported
// progressService.js / flashcardProgressService.js it preloaded unrelated
// chunks (shared-components.js, LexiDrugsDatabaseAdapter.js), so the reset
// code ran before its own module was fetched. This test parses the catalog
// and the import/preload pairs, and pins the two reset-flow pairs.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SOURCE = path.join(__dirname, "..", "..", "public", "assets", "ui-components.js");

function catalogOf(src) {
    const m = src.match(/m\.f \|\| \(m\.f = \[ ?([^\]]*)\]\)\)/);
    assert.ok(m, "ui-components.js has no __vite__mapDeps catalog");
    return (m[1].match(/"\.\/[^"]+"/g) || []).map(s => s.slice(1, -1)).map(s => s.replace(/^\.\//, ""));
}

function allMatches(re, src, map) {
    const out = [];
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src))) out.push(map(m));
    return out;
}

// Pair every dynamic import with the next __vite__mapDeps list, but never
// across another import (an import without a preload list must stay unpaired).
function importPreloadPairs(src) {
    const imports = allMatches(/import\(\s*["']\.\/([^"']+)["']\s*\)/g, src, m => ({ at: m.index, module: m[1] }));
    const preloads = allMatches(/__vite__mapDeps\(\[([^\]]*)\]\)/g, src, m => ({
        at: m.index,
        indices: m[1].trim().split(/,\s*/).filter(Boolean).map(Number),
    }));
    const pairs = [];
    for (let k = 0; k < imports.length; k++) {
        const imp = imports[k];
        const nextImportAt = k + 1 < imports.length ? imports[k + 1].at : Infinity;
        const preload = preloads.find(p => p.at > imp.at && p.at < nextImportAt);
        if (preload) pairs.push({ module: imp.module, indices: preload.indices });
    }
    return pairs;
}

const src = fs.readFileSync(SOURCE, "utf8");
const catalog = catalogOf(src);
const pairs = importPreloadPairs(src);

function pairFor(module) {
    const pair = pairs.find(p => p.module === module);
    assert.ok(pair, `no preload pair found for ${module}`);
    return pair;
}

test("every preloaded index resolves to a catalog entry", () => {
    assert.ok(pairs.length >= 5, `parser found only ${pairs.length} import/preload pairs`);
    for (const pair of pairs) {
        for (const i of pair.indices) {
            assert.ok(Number.isInteger(i) && i >= 0 && i < catalog.length, `${pair.module}: preload index ${i} out of range`);
        }
    }
});

// The reset flow imports these two modules; each must preload its own chunk.
const RESET_FLOW = ["progressService.js", "flashcardProgressService.js"];

test("the reset flow preloads the chunks it imports", () => {
    for (const module of RESET_FLOW) {
        const index = catalog.indexOf(module);
        assert.ok(index >= 0, `${module} is not in the catalog`);
        const { indices } = pairFor(module);
        assert.ok(indices.includes(index), `${module}: preload [${indices}] does not include its catalog index ${index}`);
    }
});

test("reset-flow preload pairs are pinned", () => {
    assert.equal(catalog.indexOf("progressService.js"), 14);
    assert.equal(catalog.indexOf("flashcardProgressService.js"), 21);
    assert.deepEqual(pairFor("progressService.js").indices, [14, 0]);
    assert.deepEqual(pairFor("flashcardProgressService.js").indices, [21, 0]);
});
