const fs = require("fs");
const path = require("path");
const { parseModule, exportSurface } = require("./lib/module-graph.cjs");

const dir = "public/assets";

const files = fs.readdirSync(dir).filter(f => f.endsWith(".js"));

// 1. public export names per module
const exportsByModule = {};
for (const f of files) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    let ast;
    try { ast = parseModule(src); }
    catch (e) { console.log(`PARSE FAIL ${f}: ${e.message.slice(0,80)}`); continue; }
    const { names, hasStar } = exportSurface(ast);
    if (hasStar) names.add("*");
    exportsByModule[f] = names;
}

// 2. scan imports
let bad = 0;
for (const f of files) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    const re = /import\s*\{([^}]+)\}\s*from\s*["']\.\/([^"']+)["']/g;
    let m;
    while ((m = re.exec(src))) {
        const target = m[2].replace(/^\.\//, "");
        if (!exportsByModule[target]) continue;
        for (let clause of m[1].split(",")) {
            clause = clause.trim();
            if (!clause || clause.startsWith("type ")) continue;
            const parts = clause.split(/\s+as\s+/).map(s => s.trim());
            // imported name = LEFT side (public name in exporter); local = right
            const publicName = parts[0].replace(/^type\s+/, "");
            if (!publicName) continue;
            if (!exportsByModule[target].has(publicName) && !exportsByModule[target].has("default") && !exportsByModule[target].has("*")) {
                console.log(`BROKEN: ${f} imports { ${clause} } from ./${target} — exporter lacks public name "${publicName}"`);
                bad++;
            }
        }
    }
}
console.log(bad === 0 ? "ALL IMPORTS OK" : `${bad} broken import clauses`);
if (bad > 0) process.exit(1);
