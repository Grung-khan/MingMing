// tauri-lint.cjs — static tripwires for Tauri-only runtime rules
// -----------------------------------------------------------------------
// Renderer JS runs in two realities that behave differently:
//   1. Tauri/WebView2 (packaged) — custom `mingming-local://` scheme works
//      for img/link tags but NOT inside fetch()/XHR (WebView2 limitation);
//      dev-only Vite middleware routes do NOT exist in frontendDist.
//   2. Vite dev (localhost:5123) — scheme fetch similarly unusable; the
//      /api/* middleware IS present.
//
// The app routes around this via runtime-bridge interceptors that rewrite
// to `http://mingming-local.localhost/`. This linter flags code that would
// bypass those guards:
//   C1: fetch()/XMLHttpRequest/new Request() called with a literal
//       `mingming-local://` URL (breaks on WebView2 AND in dev).
//   C2: renderer modules referencing a dev-only middleware route that is
//       NOT copied into staged frontendDist — works in dev, 404s in packaged
//       builds. The list is intentionally empty today; add a route here when
//       Vite starts serving something the packaged app cannot.
//
// Exit 1 on any finding. Part of `npm run gate`. This is a *tripwire*:
// today it should be clean; if it starts firing you've likely reintroduced
// one of the guard-bypass patterns.

const fs = require("fs");
const path = require("path");

const DIR = "public/assets";
const DEV_ONLY_ROUTES = [];

let problems = 0;
function err(msg) { console.log(`  [tauri-lint] ${msg}`); problems++; }

const files = fs.readdirSync(DIR).filter(f => f.endsWith(".js")).sort();

for (const f of files) {
    const src = fs.readFileSync(path.join(DIR, f), "utf8");
    const lines = src.split("\n");

    // ---- C1: literal custom scheme inside fetch/XHR/Request ----
    const callers = /fetch\(|XMLHttpRequest\.open\(|new Request\(/;
    const schemeRe = /mingming-local:\/\//;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.includes("mingming-local://")) continue;
        // scheme ORIGIN use: only report when produced into a network call
        if (!callers.test(line) && !/URL\(["'`]?mingming-local:\/\//.test(line)) continue;
        err(`${f}:${i + 1} — literal mingming-local:// passed to fetch/XHR/Request; must go through the http://mingming-local.localhost rewrite (runtime-bridge)`);
    }

    // ---- C2: dev-only middleware routes referenced in shipped renderer ----
    for (const { route, why } of DEV_ONLY_ROUTES) {
        if (src.includes(route)) {
            const lineNo = lines.findIndex(l => l.includes(route)) + 1;
            err(`${f}:${lineNo} — dev-only route "${route}" referenced (${why})`);
        }
    }
}

if (problems === 0) {
    console.log("[tauri-lint] OK: no custom-scheme fetch, no dev-only route refs in renderer.");
} else {
    console.log(`[tauri-lint] ${problems} finding${problems === 1 ? "" : "s"}`);
    process.exit(1);
}