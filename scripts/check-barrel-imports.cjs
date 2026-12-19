#!/usr/bin/env node
// check-barrel-imports.cjs — keep leaf modules out of the barrel import list.
//
// public/assets/index.js is the app barrel. Importing a leaf module's symbol
// through it couples every consumer to the whole barrel graph, so each leaf
// symbol has exactly one legal source: its own module.
//
// This gate parses every `import { … } from "./index.js"` in public/assets:
//   - a banned leaf symbol (logger, safeLocalStorage, …) coming through the
//     barrel is an error
//   - the total number of named imports through the barrel is recorded and
//     must not grow past the post-P7 baseline
//
// Prints `file:line: message` for every problem and exits 1 if there are any.
// Usage: node scripts/check-barrel-imports.cjs [dir]   (default: public/assets)

"use strict";

const fs = require("fs");
const path = require("path");
const { parseModule, listModules, collectDependencies } = require("./lib/module-graph.cjs");

// Leaf symbol -> the module it must be imported from.
const BANNED = new Map([
    ["logger", "./logger.js"],
    ["safeLocalStorage", "./helpers.js"],
    ["LS_KEYS", "./constants.js"],
    ["Z_LAYER", "./constants.js"],
    ["resourceEventEmitter", "./resource-event-emitter.js"],
    ["cacheService", "./cache-service.js"],
    ["toastApi", "./toast.js"],
    ["unifiedResourceManager", "./unified-resource-manager.js"],
    ["getUserId", "./platform.js"],
    ["getPlatformInfo", "./platform.js"],
    ["isElectron", "./platform.js"],
    ["getElectronAPI", "./platform.js"],
]);

// Named imports through ./index.js after the P7 barrel sweep (85). It may go
// down; a new barrel import has to be a deliberate baseline bump.
const BASELINE = 85;

function rel(file) {
    return path.relative(process.cwd(), file) || file;
}

// Scan one directory of source modules. Returns { problems, total }.
function scan(dir) {
    const problems = [];
    let total = 0;
    for (const name of listModules(dir)) {
        const file = path.join(dir, name);
        let deps;
        try {
            deps = collectDependencies(parseModule(fs.readFileSync(file, "utf8")));
        } catch (e) {
            problems.push(`${rel(file)}:1: parse error: ${e.message.split("\n")[0]}`);
            continue;
        }
        for (const dep of deps) {
            if (dep.kind !== "import" || dep.source !== "./index.js") continue;
            for (const { name: imported, line } of dep.named) {
                total += 1;
                if (BANNED.has(imported)) {
                    problems.push(`${rel(file)}:${line}: "${imported}" must be imported from ${BANNED.get(imported)}, not ./index.js`);
                }
            }
        }
    }
    if (total > BASELINE) {
        problems.push(`barrel imports grew to ${total} named imports (baseline ${BASELINE}); import leaves from their own modules`);
    }
    return { problems, total };
}

if (require.main === module) {
    const dir = path.resolve(process.argv[2] || path.join("public", "assets"));
    const { problems, total } = scan(dir);
    if (problems.length > 0) {
        for (const p of problems) console.log(p);
        console.log(`\n${problems.length} barrel import problem${problems.length === 1 ? "" : "s"}`);
        process.exit(1);
    }
    console.log(`barrel imports ok (${total}/${BASELINE} named imports through ./index.js in ${rel(dir)})`);
}

module.exports = { scan, BANNED, BASELINE };
