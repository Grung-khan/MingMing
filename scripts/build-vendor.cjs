#!/usr/bin/env node
// Rebuild public/assets/vendor.js (and vendor-heavy.js) as esbuild bundles of
// thin ESM facades over package.json deps.
//
// The legacy vendor.js was a 3.6MB precompiled blob of ~20 npm packages with
// minified export aliases. App modules import `{ alias as local } from
// "./vendor.js"` (or "./vendor-heavy.js"). This script reconstructs exactly
// the consumed aliases from real package.json dependencies so the repo ships
// no vendored blob.
//
// Splitting: the jsPDF + recharts stacks (~1 MB) are consumed only by the
// lazy qbank screen. They live in vendor-heavy.js, which is fetched only when
// qbank.js loads, and react (shared by both) is hoisted into a shared chunk.
//
// Sources of truth:
//   - public/assets/*.js  -> union of consumed aliases (static + dynamic)
//   - scripts/vendor-icons.json  -> alias -> lucide icon tag (from legacy)
//   - scripts/vendor-map.json    -> alias -> npm export mapping
//   - scripts/vendor-stubs.js    -> dead capacitor-era platform stubs
//
// Gates: zero unresolved aliases, exports cover every consumer import,
// node_modules must hold all mapped packages.
"use strict";

const fs = require("fs");
const path = require("path");
const parser = require("@babel/parser");
const esbuild = require("esbuild");

const ROOT = path.join(__dirname, "..");
const ASSETS = path.join(ROOT, "public", "assets");
const BUILD_DIR = path.join(ROOT, ".vendor-build");
const CORE_OUT = path.join(ASSETS, "vendor.js");
const HEAVY_OUT = path.join(ASSETS, "vendor-heavy.js");

// jsPDF + recharts stacks: consumed only by qbank.js, kept out of the boot path.
const HEAVY_ALIASES = new Set(["bs", "bH", "bI", "bJ", "bK", "bL", "bM", "bN", "bO", "bP", "bQ"]);

const VENDOR_ALIAS_RE = /import\s*\{([^}]*)\}\s*from\s*["']\.\/vendor\.js["']/g;
const VENDOR_HEAVY_ALIAS_RE = /import\s*\{([^}]*)\}\s*from\s*["']\.\/vendor-heavy\.js["']/g;
const DYNAMIC_RE = (file) => new RegExp(`import\\(\\s*["']\\.\\/${file}["']\\s*\\)[\\s\\S]{0,120}?=>\\s*[A-Za-z_$][\\w$]*\\.\\s*([A-Za-z_$][\\w$]*)`, "g");

function collectConsumed() {
  const core = new Set();
  const heavy = new Set();
  const sites = {};
  const mark = (alias, where) => {
    (sites[alias] ||= new Set()).add(where);
  };
  const add = (alias, source) => {
    if (HEAVY_ALIASES.has(alias)) heavy.add(alias); else core.add(alias);
    mark(alias, source);
  };
  for (const f of fs.readdirSync(ASSETS)) {
    if (!f.endsWith(".js") || f === "vendor.js" || f === "vendor-heavy.js") continue;
    const text = fs.readFileSync(path.join(ASSETS, f), "utf8");
    let m;
    VENDOR_ALIAS_RE.lastIndex = 0;
    while ((m = VENDOR_ALIAS_RE.exec(text))) {
      for (const part of m[1].split(",")) {
        const inner = part.match(/([A-Za-z_$][\w$]*)\s*(?:as\s+([A-Za-z_$][\w$]*))?/);
        if (inner) add(inner[1], f);
      }
    }
    VENDOR_HEAVY_ALIAS_RE.lastIndex = 0;
    while ((m = VENDOR_HEAVY_ALIAS_RE.exec(text))) {
      for (const part of m[1].split(",")) {
        const inner = part.match(/([A-Za-z_$][\w$]*)\s*(?:as\s+([A-Za-z_$][\w$]*))?/);
        if (inner) add(inner[1], f);
      }
    }
    for (const file of ["vendor.js", "vendor-heavy.js"]) {
      const re = DYNAMIC_RE(file);
      let mm;
      while ((mm = re.exec(text))) add(mm[1], `${f} (dynamic)`);
    }
  }
  return { core, heavy, sites };
}

function iconsTag(alias) {
  return ICONS[alias] || null;
}

function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function lucideComponent(tag) {
  return tag.split("-").map(capitalize).join("");
}

const ICONS = JSON.parse(fs.readFileSync(path.join(__dirname, "vendor-icons.json"), "utf8"));
const MAP = JSON.parse(fs.readFileSync(path.join(__dirname, "vendor-map.json"), "utf8"));

// flatten map
const SPECS = {};
for (const group of Object.values(MAP)) Object.assign(SPECS, group);

const kindSort = { builtin: 0, enum: 1, stub: 2, icon: 3, default: 4, namespace: 5, named: 6 };

function entryFor(alias) {
  const spec = SPECS[alias];
  if (!spec) {
    const tag = iconsTag(alias);
    if (tag) return { kind: "icon", tag, line: `import { ${lucideComponent(tag)} as __${alias} } from "lucide-react";\nexport const ${alias} = __${alias};` };
    return null;
  }
  const local = `__v${alias.replace(/[^A-Za-z0-9_$]/g, "_")}`;
  switch (spec.kind) {
    case "builtin":
      return { kind: "builtin", line: `const ${alias} = (dep, deps) => dep();\nexport { ${alias} };` };
    case "enum":
      return { kind: "enum", line: `import { cachedCapacitorEnums as ${local} } from "../scripts/vendor-stubs.js";\nexport const ${alias} = ${local}[${spec.index}];` };
    case "stub":
      return { kind: "stub", line: `import { ${spec.stub} as ${local} } from "../scripts/vendor-stubs.js";\nexport const ${alias} = ${local};` };
    case "default":
      return { kind: "default", line: `import ${local} from "${spec.pkg}";\nexport const ${alias} = ${local};` };
    case "namespace":
      return { kind: "namespace", line: `import * as ${local} from "${spec.pkg}";\nexport const ${alias} = ${local};` };
    case "named":
      return { kind: "named", line: `import { ${spec.export} as ${local} } from "${spec.pkg}";\nexport const ${alias} = ${local};` };
  }
  return null;
}

function buildEntry(aliases) {
  const entries = new Map();
  const gaps = [];
  for (const alias of [...aliases].sort()) {
    const e = entryFor(alias);
    if (!e) { gaps.push(alias); continue; }
    entries.set(alias, e);
  }
  if (gaps.length) {
    console.error(`UNRESOLVED ALIASES (${gaps.length}): ${gaps.join(" ")}`);
    process.exit(1);
  }
  const header = `// GENERATED by scripts/build-vendor.cjs. Do not edit directly.\n// Legacy vendored blob replaced by an esbuild facade over package.json deps.\n// Alias layout: see scripts/vendor-icons.json + scripts/vendor-map.json.\n`;
  const body = [...entries.values()].map((e) => e.line).join("\n");
  return { header, body, entries };
}

function parseExports(filePath) {
  const src = fs.readFileSync(filePath, "utf8");
  const ast = parser.parse(src, { sourceType: "module" });
  const names = new Set();
  for (const node of ast.program.body) {
    if (node.type !== "ExportNamedDeclaration") continue;
    for (const s of node.specifiers || []) if (s.exported && s.exported.name) names.add(s.exported.name);
  }
  return names;
}

function main() {
  const { core: coreAliases, heavy: heavyAliases, sites } = collectConsumed();
  console.error(`consumed aliases: ${coreAliases.size} core + ${heavyAliases.size} heavy`);

  const core = buildEntry(coreAliases);
  const heavy = heavyAliases.size ? buildEntry(heavyAliases) : null;

  fs.mkdirSync(BUILD_DIR, { recursive: true });
  const coreEntry = path.join(BUILD_DIR, "vendor.js");
  const heavyEntry = path.join(BUILD_DIR, "vendor-heavy.js");
  fs.writeFileSync(coreEntry, `${core.header}\n${core.body}\n`);
  if (heavy) fs.writeFileSync(heavyEntry, `${heavy.header}\n${heavy.body}\n`);
  else if (fs.existsSync(heavyEntry)) fs.unlinkSync(heavyEntry);

  // clean stale outputs so removed aliases do not linger as dead chunks
  for (const name of fs.readdirSync(ASSETS)) {
    if (/^vendor(-heavy)?\.js$/.test(name) || /^chunk-.*\.js$/.test(name)) {
      try { fs.unlinkSync(path.join(ASSETS, name)); } catch (_) {}
    }
  }

  const entryPoints = [coreEntry];
  if (heavy) entryPoints.push(heavyEntry);

  esbuild.buildSync({
    entryPoints,
    outdir: ASSETS,
    bundle: true,
    splitting: true,
    format: "esm",
    target: "es2020",
    minify: true,
    legalComments: "none",
    logLevel: "silent",
  });

  if (!fs.existsSync(CORE_OUT)) {
    console.error("vendor.js was not produced");
    process.exit(1);
  }
  const coreExported = parseExports(CORE_OUT);
  const missingCore = [...coreAliases].filter((a) => !coreExported.has(a));
  if (missingCore.length) {
    console.error("EXPORT GAP in vendor.js:", missingCore.join(" "));
    process.exit(1);
  }
  // heavy aliases must not leak into the boot bundle
  const leaked = [...heavyAliases].filter((a) => coreExported.has(a));
  if (leaked.length) {
    console.error("HEAVY ALIAS LEAKED INTO vendor.js:", leaked.join(" "));
    process.exit(1);
  }

  if (heavyAliases.size) {
    if (!fs.existsSync(HEAVY_OUT)) {
      console.error("vendor-heavy.js was not produced");
      process.exit(1);
    }
    const heavyExported = parseExports(HEAVY_OUT);
    const missingHeavy = [...heavyAliases].filter((a) => !heavyExported.has(a));
    if (missingHeavy.length) {
      console.error("EXPORT GAP in vendor-heavy.js:", missingHeavy.join(" "));
      process.exit(1);
    }
  }

  const kinds = {};
  for (const e of core.entries.values()) kinds[e.kind] = (kinds[e.kind] || 0) + 1;
  if (heavy) for (const e of heavy.entries.values()) kinds[e.kind] = (kinds[e.kind] || 0) + 1;
  console.log(`ok: public/assets/vendor.js (${(fs.statSync(CORE_OUT).size / 1024).toFixed(0)} KiB) + vendor-heavy.js (${heavyAliases.size ? (fs.statSync(HEAVY_OUT).size / 1024).toFixed(0) : 0} KiB), ${coreExported.size + (heavyAliases.size ? parseExports(HEAVY_OUT).size : 0)} exports`);
  console.log(`    kinds: ${JSON.stringify(kinds)}`);
  console.log(`    boot aliases: ${coreAliases.size}, lazy aliases: ${heavyAliases.size}`);
}

main();
