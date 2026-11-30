// export-coverage.cjs — export → consumer map for public/assets modules
// -----------------------------------------------------------------------
// For each module in public/assets/*.js, report every exported name and
// how many sibling modules import it. Exports with zero consumers are
// candidates for dead-code removal — but only HINTS: consumers may exist
// outside this directory (index.html inline scripts, classic scripts,
// dev-only chunk URLs). Verify with `--babel` (binding-level check) or
// grep before deleting anything.
//
// Usage:
//   node scripts/export-coverage.cjs [--all] [--min N] [--module index.js]
//     --all       print every export (default: only zero-consumer + <N)
//     --min N     only include exports with fewer than N consumers (default 2)
//     --module f  restrict to one module
//     --output cs|tsv    change report format
//
// Exit code always 0 (reporting only). Green = healthy signal.

const fs = require("fs");
const path = require("path");
const parser = require("@babel/parser");

const dir = "public/assets";
const args = process.argv.slice(2);
const SHOW_ALL = args.includes("--all");
const MIN = (() => {
    const i = args.indexOf("--min");
    return i >= 0 ? parseInt(args[i + 1], 10) : 2;
})();
const ONLY = (() => {
    const i = args.indexOf("--module");
    return i >= 0 ? args[i + 1] : null;
})();

const files = fs.readdirSync(dir)
    .filter(f => f.endsWith(".js") && (!ONLY || f === ONLY))
    .sort();

function parse(src, f) {
    try {
        return parser.parse(src, { sourceType: "module", plugins: ["jsx"] });
    } catch (e) {
        console.log(`PARSE FAIL ${f}: ${e.message.slice(0, 80)}`);
        return null;
    }
}

// ---- 1. export surface: file -> Map(publicAlias -> localRef) ----
const exportsByModule = {};
const reexportsByModule = {};
for (const f of files) {
    const ast = parse(fs.readFileSync(path.join(dir, f), "utf8"), f);
    if (!ast) continue;
    const names = new Map();
    const reexports = new Map();
    for (const st of ast.program.body) {
        if (st.type === "ExportNamedDeclaration") {
            if (st.source) {
                // re-export: `export { x as y } from "./m"`
                for (const sp of st.specifiers || []) {
                    const alias = sp.exported.name || sp.exported.value;
                    reexports.set(alias, { from: st.source.value, name: sp.local ? (sp.local.name || sp.local.value) : alias });
                }
            } else if (st.specifiers) {
                for (const sp of st.specifiers) {
                    const alias = sp.exported.name || sp.exported.value;
                    const local = sp.local ? (sp.local.name || sp.local.value) : alias;
                    names.set(alias, local);
                }
            }
            if (st.declaration && st.declaration.id) names.set(st.declaration.id.name, st.declaration.id.name);
        }
        if (st.type === "ExportDefaultDeclaration") names.set("default", "default");
        if (st.type === "ExportAllDeclaration") reexports.set("*", { from: st.source.value, name: "*" });
    }
    exportsByModule[f] = names;
    reexportsByModule[f] = reexports;
}

// ---- 2. module -> consumer counts ----
const consumersByModule = {}; // file -> Map(alias -> { count, files:Set })
const nsConsumersByModule = {}; // file -> Set(consumerFile) for namespace imports

for (const f of files) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    if (!consumersByModule[f]) consumersByModule[f] = {};

    // named imports (+ node-style regex like check-exports.cjs)
    const re = /import\s*\{([^}]+)\}\s*(?:,\s*)?from\s*["']\.\/([^"']+)["']/g;
    let m;
    while ((m = re.exec(src))) {
        const target = m[2];
        if (!exportsByModule[target]) continue;
        for (let clause of m[1].split(",")) {
            clause = clause.trim();
            if (!clause || clause.startsWith("type ")) continue;
            const parts = clause.split(/\s+as\s+/).map(s => s.trim());
            const publicName = parts[0].replace(/^type\s+/, "");
            if (!publicName) continue;
            record(target, publicName, f);
        }
    }

    // default imports
    const reDef = /import\s+([A-Za-z_$][\w$]*)\s+from\s*["']\.\/([^"']+)["']/g;
    while ((m = reDef.exec(src))) {
        record(m[2], "default", f);
    }

    // namespace imports -> consumes every export of target
    const reNs = /import\s*\*\s*as\s+([A-Za-z_$][\w$]*)\s*from\s*["']\.\/([^"']+)["']/g;
    while ((m = reNs.exec(src))) {
        const target = m[2];
        if (!exportsByModule[target]) continue;
        (nsConsumersByModule[target] ||= new Set()).add(f);
        if (!consumersByModule[target]) consumersByModule[target] = {};
        for (const alias of exportsByModule[target].keys()) record(target, alias, f);
    }

    // dynamic imports -> consume the whole module (default + all names)
    const reDyn = /\bimport\(\s*["']\.\/([^"']+)["']/g;
    while ((m = reDyn.exec(src))) {
        const target = m[1];
        if (!exportsByModule[target]) continue;
        if (!consumersByModule[target]) consumersByModule[target] = {};
        for (const alias of exportsByModule[target].keys()) record(target, alias, f);
        record(target, "default", f);
    }

    // re-export passthrough: `export { y } from "./target"` makes f a consumer
    for (const [alias, info] of reexportsByModule[f].entries()) {
        if (info.from && info.from.startsWith("./")) {
            const target = info.from.replace(/^\.\//, "");
            if (exportsByModule[target] && alias !== "*") record(target, alias, f);
        }
    }
}

function record(target, alias, consumerFile) {
    if (!consumersByModule[target]) consumersByModule[target] = {};
    const entry = consumersByModule[target][alias] ||= { count: 0, files: new Set() };
    entry.count++;
    entry.files.add(consumerFile);
}

// ---- 3. report ----
let zeroTotal = 0;
for (const f of files) {
    const exports = exportsByModule[f];
    if (!exports || exports.size === 0) continue;
    const consumers = consumersByModule[f] || {};
    const rows = [...exports.entries()]
        .map(([alias, local]) => ({
            alias, local,
            count: (consumers[alias] || { count: 0 }).count,
            ns: (nsConsumersByModule[f] || new Set()).size > 0,
        }))
        .sort((a, b) => a.count - b.count || String(a.alias).localeCompare(String(b.alias)));
    const low = rows.filter(r => r.count < MIN || r.count === 0);
    const shown = SHOW_ALL ? rows : low;
    if (shown.length === 0) continue;
    console.log(`\n=== ${f} (${exports.size} exports) ===`);
    const maxName = Math.max(...rows.map(r => r.alias.length), 4);
    const maxLocal = Math.max(...rows.map(r => r.local.length), 5);
    for (const r of rows) {
        const flag = r.count === 0 ? " [ZERO]" : r.count < MIN ? " [low]" : "";
        if (!SHOW_ALL && !flag) continue;
        console.log(`  ${String(r.alias).padEnd(maxName)}  <- ${String(r.local).padEnd(maxLocal)}  ${r.count} consumer${r.count === 1 ? "" : "s"}${r.ns ? " (ns-imported)" : ""}${flag}`);
    }
    if (!SHOW_ALL) {
        const z = rows.filter(r => r.count === 0).length;
        zeroTotal += z;
        if (z > 0) console.log(`  -> ${z} ZERO-consumer export${z === 1 ? "" : "s"} (verify before deleting — outside-dir consumers possible)`);
    }
}
if (!SHOW_ALL) console.log(`\n${zeroTotal} zero-consumer export${zeroTotal === 1 ? "" : "s"} across module graph.`);
else console.log("\nfull export table done.");