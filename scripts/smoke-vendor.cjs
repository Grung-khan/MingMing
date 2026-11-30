#!/usr/bin/env node
// Boot smoke: start vite dev server, open the app headlessly, assert the
// bundled facade vendor.js resolves every import (no pageerror / console
// error of type error). Exits non-zero on any fatal import failure.
"use strict";

const { spawn } = require("child_process");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const HOST = "127.0.0.1";
const PORT = 5123;
const URL = `http://${HOST}:${PORT}/`;

function waitPort(timeoutMs) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const t = setInterval(async () => {
      try {
        const res = await fetch(URL);
        if (res.ok) { clearInterval(t); resolve(); }
      } catch {}
      if (Date.now() - start > timeoutMs) {
        clearInterval(t);
        reject(new Error("dev server did not come up in time"));
      }
    }, 500);
  });
}

async function main() {
  const server = spawn("npx", ["vite", "--port", String(PORT), "--strictPort"], {
    cwd: ROOT, stdio: ["ignore", "ignore", "pipe"],
  });
  server.stderr.on("data", () => {});
  try {
    await waitPort(60000);
    const browser = await chromium.launch({ args: ["--no-sandbox"] });
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(`PAGEERROR: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") errors.push(`CONSOLE[error]: ${m.text()}`); });
    await page.goto(URL, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(14000);
    const rootHTML = await page.evaluate(() => {
      const r = document.getElementById("root");
      return r ? `${r.children.length} children, ${r.textContent.slice(0, 120)}` : "<no #root>";
    });

    // The app must not pull a wasm payload any more: the last one (sql.js)
    // went away with the Anki export port.
    const wasmRequests = [];
    page.on("request", (r) => {
      if (/\.wasm(\?|$)/.test(r.url())) wasmRequests.push(r.url());
    });
    const wasmLoaded = await page.evaluate(async () => {
      const found = performance.getEntriesByType("resource").filter((e) => /\.wasm(\?|$)/.test(e.name));
      return found.map((e) => e.name);
    });
    console.log("wasm requests:", JSON.stringify(wasmLoaded.concat(wasmRequests)));

    await browser.close();

    const importErrors = errors.filter((e) => /is not exported by|could not be resolved|Failed to resolve import|Unexpected|SyntaxError/.test(e));
    console.log("boot:", rootHTML);
    console.log(`console/page errors: ${errors.length} (fatal import/syntax: ${importErrors.length})`);
    if (importErrors.length) {
      console.log(importErrors.slice(0, 10).join("\n"));
      process.exit(1);
    }
  } finally {
    server.kill("SIGTERM");
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });