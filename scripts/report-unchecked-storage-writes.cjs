#!/usr/bin/env node
/**
 * Inventory of storage writes whose return value is discarded.
 *
 * `safeLocalStorage.setItem/setJSON/removeItem` return a boolean and raw
 * `localStorage.setItem` throws on failure. A call used as a bare statement
 * (or inside a comma expression) loses that signal, so a quota/read-only
 * failure becomes a silent data-loss event.
 *
 * Scanned sources: public/assets/*.js. Aliases of safeLocalStorage imported
 * from helpers.js (e.g. `safeLocalStorage as at`, or the barrel export) are
 * resolved per file, so `at.setItem(...)` is counted too.
 *
 * Usage: node scripts/report-unchecked-storage-writes.cjs [--json]
 * Exported: findUncheckedStorageWrites(root) -> entries[]
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const WRITE_METHODS = new Set(["setItem", "setJSON", "removeItem"]);

// Tokens that mean the call's value is consumed by the surrounding code.
const VALUE_OPERATORS = [
  "&&", "||", "??", "?", ":", "===", "!==", "==", "!=", ".", "+",
];

function safeStorageAliases(source) {
  const aliases = new Set();
  const importRe = /import\s*\{([^}]*)\}\s*from\s*["'](?:\.\/helpers\.js|\.\/index\.js)["']/g;
  let m;
  while ((m = importRe.exec(source))) {
    for (const part of m[1].split(",")) {
      const spec = part.trim();
      if (!spec) continue;
      const asMatch = /^safeLocalStorage\s+as\s+([A-Za-z_$][\w$]*)$/.exec(spec);
      if (asMatch) aliases.add(asMatch[1]);
      else if (spec === "safeLocalStorage") aliases.add("safeLocalStorage");
    }
  }
  return aliases;
}

/** Mark every character that is real code (not string/template/comment content). */
function codeMask(source) {
  const mask = new Uint8Array(source.length);
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < source.length && source[i] !== quote) {
        if (source[i] === "\\") i += 1;
        i += 1;
      }
      i += 1;
    } else if (ch === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") i += 1;
    } else if (ch === "/" && source[i + 1] === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
      i += 2;
    } else {
      mask[i] = 1;
      i += 1;
    }
  }
  return mask;
}

function lineAt(source, index) {
  let line = 1;
  for (let i = 0; i < index && i < source.length; i += 1) {
    if (source[i] === "\n") line += 1;
  }
  return line;
}

/** Index of the matching `)` for the `(` at `open`. String/comment aware enough. */
function matchingParen(source, open) {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < source.length && source[i] !== quote) {
        if (source[i] === "\\") i += 1;
        i += 1;
      }
    } else if (ch === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") i += 1;
    } else if (ch === "/" && source[i + 1] === "*") {
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i += 1;
      i += 1;
    } else if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Start index of the statement containing `index` (after a `;`, `{` or `}` at depth 0). */
function statementStart(source, index) {
  let depth = 0;
  for (let i = index - 1; i >= 0; i -= 1) {
    const ch = source[i];
    if (ch === ")") depth += 1;
    else if (ch === "(") {
      if (depth === 0) {
        // An `if (`/`while (`/`for (` opener is part of the statement, not
        // a grouping boundary: the call may be the condition itself.
        const before = source.slice(Math.max(0, i - 8), i).match(/(?:if|while|for|switch)\s*$/);
        if (before) continue;
        return i + 1;
      }
      depth -= 1;
    } else if (depth === 0 && (ch === ";" || ch === "{" || ch === "}")) {
      return i + 1;
    }
  }
  return 0;
}

function isValueConsumed(source, callStart, callEnd) {
  const prefix = source.slice(statementStart(source, callStart), callStart);
  const trimmedPrefix = prefix.replace(/\s+$/, "");
  if (/(?:^|\W)(?:return|await|void|typeof|delete|yield)$/.test(trimmedPrefix)) return true;
  if (/=$/.test(trimmedPrefix) && !/[=!<>]=$/.test(trimmedPrefix) && !/=>$/.test(trimmedPrefix)) return true;
  if (/[!+\-*%&|^~]$/.test(trimmedPrefix)) return true;
  if (/(?:&&|\|\||\?\?|\?|:)$/.test(trimmedPrefix)) return true;
  if (/(?:if|while|for)\s*\([^()]*$/.test(trimmedPrefix)) return true;

  let j = callEnd + 1;
  while (j < source.length && /\s/.test(source[j])) j += 1;
  const rest = source.slice(j, j + 3);
  if (rest.startsWith(".")) return true;
  for (const op of VALUE_OPERATORS) {
    if (rest.startsWith(op)) return true;
  }
  return false;
}

function findUncheckedStorageWrites(root) {
  const dir = path.join(root || process.cwd(), "public", "assets");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".js")).sort();
  const entries = [];
  for (const file of files) {
    const full = path.join(dir, file);
    const source = fs.readFileSync(full, "utf8");
    const mask = codeMask(source);
    const aliases = safeStorageAliases(source);
    const receivers = ["localStorage", "window.localStorage", ...aliases];
    const escaped = receivers
      .sort((a, b) => b.length - a.length)
      .map((r) => r.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("|");
    const callRe = new RegExp(`(${escaped})\\.(${[...WRITE_METHODS].join("|")})\\s*\\(`, "g");
    let m;
    while ((m = callRe.exec(source))) {
      if (!mask[m.index]) continue;
      const open = m.index + m[0].length - 1;
      const close = matchingParen(source, open);
      if (close < 0) continue;
      if (isValueConsumed(source, m.index, close)) continue;
      const line = lineAt(source, m.index);
      // A `// best-effort ...` (or `// failure is logged`) marker on the
      // call's line (or the line above) is the documented opt-out.
      const lines = source.split("\n");
      const own = lines[line - 1] || "";
      const above = lines[line - 2] || "";
      const optOut = /best-effort|failure is (?:logged|reported)/i;
      if (optOut.test(own) || /^\s*\/\/.*(?:best-effort|failure is (?:logged|reported))/i.test(above)) continue;
      entries.push({
        file: `public/assets/${file}`,
        line,
        column: m.index - source.lastIndexOf("\n", m.index - 1),
        method: `${m[1]}.${m[2]}`,
        snippet: source.slice(m.index, Math.min(close + 1, m.index + 120)).replace(/\s+/g, " "),
      });
    }
  }
  return entries;
}

function formatReport(entries) {
  const byFile = new Map();
  for (const entry of entries) {
    if (!byFile.has(entry.file)) byFile.set(entry.file, []);
    byFile.get(entry.file).push(entry);
  }
  const lines = [];
  for (const [file, items] of [...byFile.entries()].sort()) {
    lines.push(`${file} (${items.length})`);
    for (const item of items) lines.push(`  ${item.line}:${item.column}  ${item.method}  ${item.snippet}`);
  }
  lines.push(`total: ${entries.length} discarded write(s) across ${byFile.size} module(s)`);
  return lines.join("\n");
}

module.exports = { findUncheckedStorageWrites, formatReport, safeStorageAliases };

if (require.main === module) {
  const entries = findUncheckedStorageWrites(process.cwd());
  if (process.argv.includes("--json")) console.log(JSON.stringify(entries, null, 2));
  else console.log(formatReport(entries));
}
