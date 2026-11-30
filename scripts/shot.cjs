#!/usr/bin/env node
// Dev aid: screenshot the Libraries screen so visual regressions can be
// inspected without a full interactive session.
"use strict";

const { spawn } = require("child_process");
const path = require("path");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const URL = "http://localhost:5123/";
const OUT = process.argv[2] || "/tmp/mm-shot";

function waitPort(timeoutMs) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const t = setInterval(async () => {
      try { const r = await fetch(URL); if (r.ok) { clearInterval(t); resolve(); } } catch {}
      if (Date.now() - start > timeoutMs) { clearInterval(t); reject(new Error("server down")); }
    }, 500);
  });
}

async function main() {
  const server = spawn("npx", ["vite", "--port", "5123", "--strictPort"], { cwd: ROOT, stdio: ["ignore", "ignore", "pipe"] });
  server.stderr.on("data", () => {});
  try {
    await waitPort(60000);
    const browser = await chromium.launch({ args: ["--no-sandbox"] });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(URL, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(9000);

    // find Libraries nav
    const gotoTab = async (label) => {
      await page.keyboard.press("Escape").catch(() => {});
      await page.waitForTimeout(300);
      const closeBtns = await page.locator('[data-slot="dialog-close"], [data-slot="sheet-close"], [aria-label="Close"]').count();
      for (let i = 0; i < closeBtns && i < 4; i++) {
        await page.locator('[data-slot="dialog-close"], [data-slot="sheet-close"], [aria-label="Close"]').nth(i).click({ timeout: 1500 }).catch(() => {});
      }
      await page.waitForTimeout(500);
      const h = page.locator(`text="${label}"`).first();
      if (await h.count() === 0) return false;
      await h.click({ timeout: 3000 }).catch(() => {});
      await page.waitForTimeout(3000);
      return true;
    };
    let clicked = false;
    for (const label of ["Libraries", "Library"]) {
      if (await gotoTab(label)) { clicked = true; console.log("clicked tab:", label); break; }
    }

    // locate stray text
    const gridInfo = await page.evaluate(() => {
      const grid = document.querySelector(".mm-tab-grid-library");
      if (!grid) return { grid: false, showing: null, cards: 0 };
      return {
        grid: true,
        showing: document.body.textContent.match(/Showing\s+\d+\s+librar(?:y|ies)/)?.[0] || null,
        cards: grid.querySelectorAll(".mm-tab-card").length,
        cardsBg: [...grid.querySelectorAll(".mm-tab-card")].map(e => getComputedStyle(e).backgroundColor)
      };
    });
    console.log("library grid:", JSON.stringify(gridInfo));

    const gridCard = await page.locator(".mm-tab-card").count();
    if (gridCard > 0) {
      await page.locator(".mm-tab-card").first().click({ timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(4000);
      const readerInfo = await page.evaluate(() => {
        const cards = [...document.querySelectorAll(".article-reader-container, .mm-reader, [data-slot=dialog-content], [data-slot=sheet-content]")];
        const out = [];
        for (const el of cards) {
          const r = el.getBoundingClientRect();
          out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 55)} bg=${getComputedStyle(el).backgroundColor} [${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}]`);
        }
        const bgSurfaces = [...document.querySelectorAll(".mm-tab-card, .bg-background, .bg-white, .article-reader-container")].slice(0, 20).map(el => {
          const r = el.getBoundingClientRect();
          return `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} bg=${getComputedStyle(el).backgroundColor} [${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}]`;
        });
        return { reader: out, surfaces: bgSurfaces };
      });
      console.log("=== reader after open ===\n" + JSON.stringify(readerInfo, null, 1));
      await page.screenshot({ path: `${OUT}-reader.png` });
    }

    const stray = await page.evaluate(() => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const found = [];
      let n;
      while ((n = walker.nextNode())) {
        if (n.textContent && /(data-slot|onOpenChange)/.test(n.textContent)) {
          found.push({ text: n.textContent.slice(0, 80), parent: n.parentElement ? n.parentElement.className.slice(0, 80) : "" });
        }
      }
      return found;
    });
    console.log("stray text nodes:", JSON.stringify(stray.slice(0, 6), null, 1));

    const strayHtml = await page.evaluate(() => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) {
        if (n.textContent && /(data-slot|onOpenChange)/.test(n.textContent)) {
          const el = n.parentElement;
          const chain = [];
          let e = el;
          for (let i = 0; i < 8 && e; i++, e = e.parentElement) {
            const r = e.getBoundingClientRect();
            chain.push(`${e.tagName.toLowerCase()}.${String(e.className).toString().slice(0, 40)} [${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}]`);
          }
          return { html: el ? el.outerHTML.slice(0, 400) : "n/a", chain };
        }
      }
      return { html: "<none>", chain: [] };
    });

    const cards = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll(".mm-tab-card, .article-reader-container, [data-slot=sheet-content], [data-slot=dialog-content]")) {
        const bg = getComputedStyle(el).backgroundColor;
        const r = el.getBoundingClientRect();
        out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 50)} bg=${bg} [${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}]`);
      }
      return out;
    });
    console.log("card/reader bgs:", cards.join("\n") || "(none)");

    const transparent = await page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll("*")) {
        const bg = getComputedStyle(el).backgroundColor;
        if (/rgba\(0, 0, 0, 0\)|transparent/.test(bg)) {
          if (!el.className || String(el.className).length === 0) continue;
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.width < 800 && r.height > 0 && r.height < 800) {
            out.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} bg=${bg} [${Math.round(r.x)},${Math.round(r.y)}]`);
          }
        }
        if (out.length > 14) break;
      }
      return out;
    });
    console.log("transparent-bg elements:", transparent.join("\n"));

    console.log("=== stray element ===\n" + JSON.stringify(strayHtml, null, 1));

    const fiber = await page.evaluate(() => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = walker.nextNode())) {
        if (n.textContent && /(data-slot|onOpenChange)/.test(n.textContent)) {
          const el = n.parentElement;
          const fk = Object.keys(el).filter(k => k.startsWith("__reactFiber") || k.startsWith("__reactInternalInstance"));
          let fiber = fk.length ? el[fk[0]] : null;
          const chain = [];
          let depth = 0;
          while (fiber && depth < 25) {
            const t = fiber.elementType;
            let name = "?";
            if (typeof t === "string") name = t;
            else if (t && t.displayName) name = t.displayName;
            else if (t && t.name) name = t.name;
            else if (t && t.render && t.render.name) name = t.render.name + "(render)";
            chain.push(`${name} :: tag=${fiber.tag}`);
            fiber = fiber.return;
            depth++;
          }
          return { text: n.textContent, chain };
        }
      }
      return "no stray";
    });
    console.log("=== stray fiber chain ===\n" + JSON.stringify(fiber, null, 1));

    await page.screenshot({ path: `${OUT}.png` });
    const bodyInfo = await page.evaluate(() => {
      const styles = getComputedStyle(document.body);
      return { bodyBg: styles.backgroundColor, bodyClass: document.body.className };
    });
    console.log("body:", JSON.stringify(bodyInfo));
    console.log("pageerrors:", errors.length);
    await browser.close();
  } finally {
    server.kill("SIGTERM");
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });