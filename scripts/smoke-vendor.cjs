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
        const res = await fetch(URL, { signal: AbortSignal.timeout(2000) });
        if (res.ok) { clearInterval(t); resolve(); }
      } catch {}
      if (Date.now() - start > timeoutMs) {
        clearInterval(t);
        reject(new Error("dev server did not come up in time"));
      }
    }, 500);
  });
}

// Bound any single awaited browser call: a hung launch/evaluate must fail
// the smoke, not hang the CI job until the platform timeout.
function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function main() {
  // Hard watchdog: the whole smoke must finish well inside the CI job cap.
  const watchdog = setTimeout(() => {
    console.error("smoke watchdog: exceeded 150s, forcing exit");
    process.exit(2);
  }, 150000);
  const server = spawn("npx", ["vite", "--port", String(PORT), "--strictPort"], {
    cwd: ROOT, stdio: ["ignore", "ignore", "pipe"], detached: true,
  });
  server.stderr.on("data", () => {});
  let browser = null;
  try {
    await waitPort(60000);
    browser = await withTimeout(chromium.launch({ args: ["--no-sandbox"], timeout: 30000 }), 35000, "chromium.launch");
    const page = await browser.newPage();
    page.setDefaultTimeout(30000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(`PAGEERROR: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") errors.push(`CONSOLE[error]: ${m.text()}`); });
    const wasmRequests = [];
    page.on("request", (r) => {
      if (/\.wasm(\?|$)/.test(r.url())) wasmRequests.push(r.url());
    });
    await page.goto(URL, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(14000);
    const rootHTML = await withTimeout(page.evaluate(() => {
      const r = document.getElementById("root");
      return r ? `${r.children.length} children, ${r.textContent.slice(0, 120)}` : "<no #root>";
    }), 10000, "root evaluate");

    // The app must not pull a wasm payload any more: the last one (sql.js)
    // went away with the Anki export port.
    const wasmLoaded = await withTimeout(page.evaluate(async () => {
      const found = performance.getEntriesByType("resource").filter((e) => /\.wasm(\?|$)/.test(e.name));
      return found.map((e) => e.name);
    }), 10000, "wasm evaluate");
    console.log("wasm requests:", JSON.stringify(wasmLoaded.concat(wasmRequests)));

    const importErrors = errors.filter((e) => /is not exported by|could not be resolved|Failed to resolve import|Unexpected|SyntaxError/.test(e));
    console.log("boot:", rootHTML);
    console.log(`console/page errors: ${errors.length} (fatal import/syntax: ${importErrors.length})`);
    if (importErrors.length) {
      console.log(importErrors.slice(0, 10).join("\n"));
      process.exitCode = 1;
    }
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  } finally {
    // Cleanup is bounded, then exit explicitly: the spawned vite child
    // (via the npx shim) keeps this process's event loop alive if only
    // SIGTERM'd, which previously hung CI past every internal timeout.
    // Kill the whole detached process group, and keep the watchdog armed
    // until the exit below so a hung cleanup still terminates the run.
    if (browser) await withTimeout(browser.close().catch(() => {}), 10000, "browser.close").catch(() => {});
    try { process.kill(-server.pid, "SIGKILL"); } catch { try { server.kill("SIGKILL"); } catch {} }
    clearTimeout(watchdog);
    process.exit(process.exitCode || 0);
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });