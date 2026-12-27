// app-sidebar-scroll.test.cjs -- AppSidebar stays usable on short landscape
// screens: header, secondary links and footer stay fixed while the nav list
// scrolls, instead of pushing the footer off-screen with no way to reach it.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const UI = fs.readFileSync(path.join(process.cwd(), "public", "assets", "ui-components.js"), "utf8");
const CSS = fs.readFileSync(path.join(process.cwd(), "public", "assets", "mm-ui-legacy.css"), "utf8");

const start = UI.indexOf("const AppSidebar = s.memo(");
const end = UI.indexOf("// ---- ErrorBoundary", start);
assert.ok(start >= 0 && end > start, "AppSidebar component must exist");
const sidebar = UI.slice(start, end);

function cssRule(selector) {
  const at = CSS.indexOf(selector + " {");
  assert.ok(at >= 0, `missing CSS rule: ${selector}`);
  const close = CSS.indexOf("}", at);
  assert.ok(close > at, `unterminated CSS rule: ${selector}`);
  return CSS.slice(at, close);
}

test("AppSidebar nav is the only scrolling region between fixed header and footer", () => {
  const rule = cssRule(".mm-app-sidebar nav");
  assert.match(rule, /min-height:\s*0;/);
  assert.match(rule, /overflow-y:\s*auto;/);
  assert.match(rule, /overscroll-behavior:\s*contain;/);
  assert.match(rule, /flex:\s*1 1 0%;/);

  const fixed = cssRule(".mm-app-sidebar > :not(nav)");
  assert.match(fixed, /flex-shrink:\s*0;/);

  const sidebarRule = cssRule(".mm-app-sidebar");
  assert.match(sidebarRule, /overflow:\s*hidden;/);
  assert.match(sidebarRule, /display:\s*flex;/);
  assert.match(sidebarRule, /flex-direction:\s*column;/);
});

test("AppSidebar sizing adapts to viewport height before scrolling is needed", () => {
  for (const selector of [
    ".mm-app-sidebar > div:first-child",
    ".mm-app-sidebar h2",
    ".mm-app-sidebar > .mm-nav-group",
    ".mm-app-sidebar nav .mm-nav-group > button",
    ".mm-app-sidebar > .mm-nav-group button",
    ".mm-app-sidebar-footer",
  ]) {
    assert.match(cssRule(selector), /clamp\(/, `${selector} must scale with viewport height`);
  }
  const navButtons = cssRule(".mm-app-sidebar nav .mm-nav-group > button");
  assert.match(navButtons, /padding-top:\s*clamp\(6px,1\.45vh,12px\);/);
  assert.match(navButtons, /padding-bottom:\s*clamp\(6px,1\.45vh,12px\);/);
  assert.match(navButtons, /line-height:\s*1\.25;/);
  const navRule = cssRule(".mm-app-sidebar nav");
  assert.match(navRule, /padding:\s*clamp\(6px,1\.4vh,12px\) 16px;/);
});

test("AppSidebar nav wrapper can grow past the viewport instead of clipping", () => {
  assert.match(sidebar, /a\.jsx\("nav", \{\s*className: "flex-1 px-4 py-3"/);
  assert.match(sidebar, /className: "flex min-h-full flex-col space-y-1\.5"/);
  assert.doesNotMatch(sidebar, /className: "flex h-full flex-col space-y-1\.5"/);
  // Footer stays outside the scrolling nav so its credit is always visible.
  assert.match(sidebar, /className: "mm-app-sidebar-footer mt-auto p-4 text-center"/);
});
