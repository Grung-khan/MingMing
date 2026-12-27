// ccs-tab-conventions.test.cjs -- CCS tab landing pages follow the shared tab
// layout conventions: standard content padding, count-line spacing, the shared
// card grid/card classes, and shared card internals.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (...p) => fs.readFileSync(path.join(process.cwd(), ...p), "utf8");

const SCREEN = read("public", "assets", "ccs-screen.js");
const CCS_CSS = read("public", "assets", "ccs.css");
const LEGACY_CSS = read("public", "assets", "mm-ui-legacy.css");

const STANDARD_CONTAINER = "max-w-6xl mx-auto py-4 md:py-8 pb-8 px-4 sm:px-6 lg:px-8";
const SCROLL_STYLE = 'className: "flex-1 overflow-y-auto", style: { WebkitOverflowScrolling: "touch", overscrollBehavior: "contain" }';

test("all CCS tab views use the standard content wrapper and scroll styles", () => {
  const containers = SCREEN.split(STANDARD_CONTAINER).length - 1;
  assert.equal(containers, 3, "resource list, case list and exam summary share the tab container");
  assert.doesNotMatch(SCREEN, /max-w-6xl mx-auto px-4 py-6 md:px-6/, "old tight CCS container is gone");
  assert.equal(SCREEN.split(SCROLL_STYLE).length - 1, 3, "all three scroll regions get touch/overscroll containment");
});

test("CCS count lines keep the shared gap before content", () => {
  assert.match(
    SCREEN,
    /jsx\("div", \{ className: "mb-6", children: jsx\(TabCountLine, \{ count: total, singular: "case", plural: "cases" \}\) \}\),/,
    "case list count line is spaced like the other tabs",
  );
  assert.match(
    SCREEN,
    /jsx\("div", \{ className: "mb-6", children: jsx\(TabCountLine, \{ count: filteredBanks\.length, singular: "resource", plural: "resources" \}\) \}\),/,
    "resource list count line is spaced like the other tabs",
  );
});

test("CCS case list uses the shared card grid and card classes", () => {
  assert.match(SCREEN, /jsx\("div", \{ className: "mm-tab-grid", children: filteredCases\.map/);
  assert.match(SCREEN, /className: "mm-tab-card ccs-case-card"/);
  assert.match(SCREEN, /className: "mm-tab-card-top ccs-case-card-top"/);
  assert.match(SCREEN, /className: "mm-tab-card-footer ccs-case-footer"/);
  assert.doesNotMatch(SCREEN, /className: "ccs-grid"/);
  assert.doesNotMatch(CCS_CSS, /\.ccs-grid\{/);

  const rule = CCS_CSS.match(/\.ccs-case-card\{[^}]*\}/);
  assert.ok(rule, ".ccs-case-card modifier exists");
  assert.match(rule[0], /min-height:\s*150px/);
  assert.doesNotMatch(CCS_CSS, /\.ccs-case-card:hover/, "shared .mm-tab-card owns hover styling");
  for (const forbidden of [/border:/, /background:/, /border-radius:/, /box-shadow:/, /transition:/]) {
    assert.doesNotMatch(rule[0], forbidden, "shared .mm-tab-card owns card chrome");
  }
});

test("CCS resource cards use shared footer, fallback and badge conventions", () => {
  const start = SCREEN.indexOf("function ResourceCard(");
  const end = SCREEN.indexOf("function ExamSummary(", start);
  assert.ok(start >= 0 && end > start, "ResourceCard block found");
  const card = SCREEN.slice(start, end);

  assert.doesNotMatch(card, /style:\s*\{/, "resource card has no inline layout overrides");
  assert.match(card, /className: "mm-tab-card-footer", children: \[/);
  assert.match(card, /className: "mm-tab-card-info mm-tab-card-info--end"/);
  assert.match(card, /mm-fallback-icon/);
  assert.doesNotMatch(card, /mm-tab-card-icon--fallback/);
  assert.match(card, /className: "mm-tab-card-badges mm-badge-ccs"/);

  assert.match(LEGACY_CSS, /\.mm-tab-card-info--end\s*\{/);
  assert.match(LEGACY_CSS, /\.mm-badge-ccs\s+\.mm-tab-badge\s*\{/);
});

test("CCS empty state is not wrapped in extra page padding", () => {
  assert.doesNotMatch(SCREEN, /className: "py-8", children: jsx\(TabEmptyState/);
});
