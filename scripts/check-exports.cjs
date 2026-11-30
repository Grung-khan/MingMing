const fs = require("fs");
const path = require("path");
const parser = require("@babel/parser");

const dir = "public/assets";

function declaredNames(pattern) {
    const out = [];
    const walk = (n) => {
        if (!n) return;
        if (n.type === "Identifier") return out.push(n.name);
        if (n.type === "ObjectPattern") for (const p of n.properties) walk(p.value ?? p.argument ?? p);
        if (n.type === "ArrayPattern") for (const el of n.elements) walk(el);
        if (n.type === "RestElement") walk(n.argument);
        if (n.type === "AssignmentPattern") walk(n.left);
    };
    walk(pattern);
    return out;
}

const files = fs.readdirSync(dir).filter(f => f.endsWith(".js"));

// 1. public export names per module
const exportsByModule = {};
for (const f of files) {
    const src = fs.readFileSync(path.join(dir, f), "utf8");
    let ast;
    try { ast = parser.parse(src, { sourceType: "module", plugins: ["jsx"] }); }
    catch (e) { console.log(`PARSE FAIL ${f}: ${e.message.slice(0,80)}`); continue; }
    const names = new Set();
    for (const st of ast.program.body) {
        if (st.type === "ExportNamedDeclaration" && st.specifiers)
            for (const sp of st.specifiers) {
                if (sp.exported) names.add(sp.exported.name || sp.exported.value);
            }
        if (st.declaration && st.declaration.id) names.add(st.declaration.id.name);
        // `const A = 1, B = 2` — every declared name is public
        if (st.declaration?.type === "VariableDeclaration")
            for (const d of st.declaration.declarations) {
                for (const n of declaredNames(d.id)) names.add(n);
            }
        if (st.type === "ExportDefaultDeclaration") names.add("default");
        if (st.type === "ExportAllDeclaration") names.add("*");
    }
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
            if (!exportsByModule[target].has(publicName) && !exportsByModule[target].has("default")) {
                console.log(`BROKEN: ${f} imports { ${clause} } from ./${target} — exporter lacks public name "${publicName}"`);
                bad++;
            }
        }
    }
}
console.log(bad === 0 ? "ALL IMPORTS OK" : `${bad} broken import clauses`);
if (bad > 0) process.exit(1);
