#!/usr/bin/env node
// check-imports.cjs — AST-based module import validity.
//
// Every public/assets/*.js source file (generated bundles excluded) is parsed
// with @babel/parser and every static dependency is checked:
//   - relative specifiers must resolve to an existing file (.js appended when
//     the specifier is extensionless)
//   - named imports / `export … from` names must exist in the target surface
//     (unless the target re-exports `export *`, or is the generated vendor
//     facade, whose path is still validated)
//   - literal dynamic import("./x.js") targets must exist
//
// Prints `file:line: message` for every problem and exits 1 if there are any.
// Usage: node scripts/check-imports.cjs [dir]   (default: public/assets)

"use strict";

const fs = require("fs");
const path = require("path");
const {
    parseModule,
    listModules,
    isRelative,
    resolveRelative,
    isGeneratedBundle,
    exportSurface,
    collectDependencies,
} = require("./lib/module-graph.cjs");

const dir = path.resolve(process.argv[2] || path.join("public", "assets"));
const problems = [];

function rel(file) {
    return path.relative(process.cwd(), file) || file;
}

function problem(file, line, message) {
    problems.push(`${rel(file)}:${line}: ${message}`);
}

// First pass: parse every source module and compute its public surface.
const modules = new Map(); // absolute path -> { surface } | { error }
for (const name of listModules(dir)) {
    const file = path.join(dir, name);
    try {
        modules.set(file, { surface: exportSurface(parseModule(fs.readFileSync(file, "utf8"))) });
    } catch (e) {
        modules.set(file, { error: e.message });
        problem(file, 1, `parse error: ${e.message.split("\n")[0]}`);
    }
}

// Second pass: validate every dependency of every parsed module.
for (const [file, mod] of modules) {
    if (mod.error) continue;
    let deps;
    try {
        deps = collectDependencies(parseModule(fs.readFileSync(file, "utf8")));
    } catch (e) {
        problem(file, 1, `parse error: ${e.message.split("\n")[0]}`);
        continue;
    }
    for (const dep of deps) {
        if (!isRelative(dep.source)) continue; // bare specifier: not ours to resolve
        const target = resolveRelative(file, dep.source);
        if (!fs.existsSync(target)) {
            // Generated at build time (build:wasm / build-vendor), absent in a
            // fresh checkout: not a source error.
            const relTarget = path.relative(process.cwd(), target).split(path.sep).join("/");
            const generated = relTarget.startsWith("public/wasm/") || relTarget === "public/assets/vendor.js" || relTarget === "public/assets/vendor-heavy.js";
            if (generated) continue;
            problem(file, dep.line, `cannot resolve "${dep.source}" (missing ${rel(target)})`);
            continue;
        }
        const isVendor = path.basename(target) === "vendor.js";
        const targetMod = modules.get(target);
        // Named validation only when the target is a parsed source module;
        // generated bundles (vendor facade, chunks) are opaque by design.
        if (isVendor || !targetMod || targetMod.error || isGeneratedBundle(target)) continue;
        const { names, hasStar } = targetMod.surface;
        if (hasStar) continue;
        for (const { name, line } of dep.named) {
            if (!names.has(name)) {
                problem(file, line, `"${name}" is not exported by "${dep.source}"`);
            }
        }
        if (dep.hasDefault && !names.has("default")) {
            problem(file, dep.line, `"${dep.source}" has no default export`);
        }
    }
}

if (problems.length > 0) {
    for (const p of problems) console.log(p);
    console.log(`\n${problems.length} import problem${problems.length === 1 ? "" : "s"}`);
    process.exit(1);
}
console.log(`imports ok (${modules.size} modules in ${rel(dir)})`);
