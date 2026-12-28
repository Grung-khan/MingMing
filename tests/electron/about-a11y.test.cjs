// about-a11y.test.cjs -- P2 About/a11y item (docs/CODE_REVIEW_2026-12-27,
// "P2 — UI / accessibility / themes", About/a11y bullet). Builds on the
// focus-management commit (focus trap stack + restore + About view-change
// focus); this file covers the labeling/semantics/overlay-bookkeeping
// half only:
//   1. About dialog labelledby its visible title (brand / sub-view title)
//   2. :focus-visible rings for About + Notebook controls (mm-ui-legacy.css)
//   3. About overlay layer stays tied to Z_LAYER.importModal (CSS has no
//      layer variables; constants.js documents CSS-owned literals)
//   4. Sidebar nav item for the active mode carries aria-current
//   5. Dynamic regions announce politely (update status, doc loading,
//      notebook error); the About toast keeps role="status"
//   6. Notebook delete-confirm lands focus on Cancel when it appears
//   7. Overlay scroll lock is ref-counted (behavioral, lifted helper)
//
// Method (repo precedent: focus-management.test.cjs):
//   - acquireScrollLock/releaseScrollLock are lifted from ui-components.js
//     and executed against a stub document — behavioral, not string match.
//   - The components themselves cannot mount headlessly (ui-components.js
//     runs top-level browser work at import; no jsdom harness in repo), so
//     1/4/5/6 are source-contract anchors on the exact wiring, like the
//     About view-change anchors in focus-management.test.cjs.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const UI = fs.readFileSync(path.join(process.cwd(), "public", "assets", "ui-components.js"), "utf8");
const CSS = fs.readFileSync(path.join(process.cwd(), "public", "assets", "mm-ui-legacy.css"), "utf8");
const NB = fs.readFileSync(path.join(process.cwd(), "public", "assets", "notebook-screen.js"), "utf8");
const CONSTANTS = fs.readFileSync(path.join(process.cwd(), "public", "assets", "constants.js"), "utf8");

const aboutStart = UI.indexOf("const AboutModal = ");
const sidebarStart = UI.indexOf("const AppSidebar = s.memo(", aboutStart);
assert.ok(aboutStart !== -1 && sidebarStart > aboutStart, "AboutModal/AppSidebar blocks must exist");
const about = UI.slice(aboutStart, sidebarStart);

// ---------------------------------------------------------------------------
// 1. About dialog: aria-labelledby -> visible title id, per view.
// ---------------------------------------------------------------------------

test("About dialog is labelledby its title, not a static aria-label", () => {
  assert.match(about, /"aria-labelledby": view === "main" \? "mm-about2-brand-title" : "mm-about2-view-title"/);
  assert.doesNotMatch(about, /"aria-label": "About MingMing"/, "static label would name sub-views wrongly");
  // Both referenced ids exist on the elements that carry the visible text.
  assert.match(about, /className: "mm-about2-brand", id: "mm-about2-brand-title"/, "main-view title id on the brand");
  assert.match(about, /className: "mm-about2-title", id: "mm-about2-view-title", children: viewTitle/, "sub-view title id on the focused span");
});

test("the other dialog surfaces keep their labelledby wiring", () => {
  assert.match(UI, /"aria-labelledby": "mm-sidebar-title"/, "sidebar drawer");
  assert.match(UI, /id: "mm-sidebar-title"/, "sidebar title element carries the id");
  assert.match(UI, /"aria-labelledby": "mm-import-progress-title"/, "import modal");
  assert.match(UI, /id: "mm-import-progress-title"/, "import title element carries the id");
});

// ---------------------------------------------------------------------------
// 7. Ref-counted scroll lock (behavioral).
// ---------------------------------------------------------------------------

function liftScrollLock(doc) {
  const start = UI.indexOf("// Ref-counted scroll lock for overlays.");
  const end = UI.indexOf("const AboutModal = ", start);
  assert.ok(start !== -1 && end > start, "scroll lock helper block must exist before AboutModal");
  const src = UI.slice(start, end);
  return new Function("document", `${src}; return { acquireScrollLock, releaseScrollLock };`)(doc);
}

function makeScrollDoc() {
  return {
    documentElement: { style: { overflow: "visible-doc" } },
    body: { style: { overflow: "visible-body" } },
  };
}

test("scroll lock: first acquire hides, last release restores previous values", () => {
  const doc = makeScrollDoc();
  const { acquireScrollLock, releaseScrollLock } = liftScrollLock(doc);
  const a = {}, b = {};

  acquireScrollLock(a);
  assert.equal(doc.body.style.overflow, "hidden");
  assert.equal(doc.documentElement.style.overflow, "hidden");

  acquireScrollLock(b);
  releaseScrollLock(a);
  assert.equal(doc.body.style.overflow, "hidden", "closing About over an open drawer must not unlock");

  releaseScrollLock(b);
  assert.equal(doc.body.style.overflow, "visible-body", "zero holders restore the pre-lock body value");
  assert.equal(doc.documentElement.style.overflow, "visible-doc", "zero holders restore the pre-lock documentElement value");
});

test("scroll lock: double release and unknown tokens are no-ops; re-acquire after zero re-locks", () => {
  const doc = makeScrollDoc();
  const { acquireScrollLock, releaseScrollLock } = liftScrollLock(doc);
  const a = {}, b = {};

  acquireScrollLock(a);
  acquireScrollLock(b);
  releaseScrollLock(a);
  releaseScrollLock(a); // same overlay released twice (unmount + StrictMode cleanup)
  assert.equal(doc.body.style.overflow, "hidden", "double release must not unlock while b is held");

  releaseScrollLock({}); // never acquired
  releaseScrollLock(b);
  assert.equal(doc.body.style.overflow, "visible-body");

  acquireScrollLock(a); // fresh cycle after zero re-saves and re-hides
  assert.equal(doc.body.style.overflow, "hidden");
  releaseScrollLock(a);
  assert.equal(doc.body.style.overflow, "visible-body");
});

test("scroll lock is wired into About, the sidebar drawer and the import modal", () => {
  const sidebarEnd = UI.indexOf("// ---- ErrorBoundary", sidebarStart);
  const sidebar = UI.slice(sidebarStart, sidebarEnd);
  const importStart = UI.indexOf("const ImportProgressModal = ");
  assert.ok(importStart !== -1, "import modal block must exist");
  const importModal = UI.slice(importStart, importStart + 1200);

  // About: unconditional mount effect with a per-run token.
  assert.match(about, /acquireScrollLock\(token\)/, "About acquires the lock");
  assert.match(about, /return \(\) => releaseScrollLock\(token\);/, "About releases on unmount");
  // Sidebar: gated on the open flag.
  assert.match(sidebar, /if \(!r\) return;\s*\n\s*const token = \{\};\s*\n\s*acquireScrollLock\(token\);/, "drawer acquires while open");
  assert.match(sidebar, /\[r\]\)/, "drawer lock effect keys on isOpen");
  // Import: gated on isOpen.
  assert.match(importModal, /if \(!isOpen\) return;\s*\n\s*const token = \{\};\s*\n\s*acquireScrollLock\(token\);/, "import modal acquires while open");
});

// ---------------------------------------------------------------------------
// 4. aria-current on the active sidebar nav item.
// ---------------------------------------------------------------------------

test("active sidebar nav item carries aria-current=page, inactive none", () => {
  // UserSettings precedent: "page" for the active settings nav section.
  assert.match(UI, /"aria-current": e === r \? "page" : void 0/, "active mode gets aria-current, others omit it");
});

// ---------------------------------------------------------------------------
// 5. aria-live on dynamic regions found; existing status idiom untouched.
// ---------------------------------------------------------------------------

test("About update status and doc loading announce politely; toast keeps role=status", () => {
  assert.match(about, /className: "mm-about2-update", "aria-live": "polite"/, "update result text changes are announced");
  assert.match(about, /className: "mm-about2-muted", "aria-live": "polite", children: "Loading…"/, "doc loading text is announced");
  assert.match(about, /className: "mm-about2-toast", role: "status"/, "pre-existing toast idiom (implicit polite) preserved");
});

test("notebook error announces politely", () => {
  assert.match(NB, /className: "mm-nb-error", "aria-live": "polite", children: error/);
});

// ---------------------------------------------------------------------------
// 6. Notebook delete-confirm: initial focus lands on Cancel.
// ---------------------------------------------------------------------------

test("delete-confirm moves focus to Cancel on mount, guarded against re-render steal", () => {
  assert.match(NB, /"aria-label": "Cancel", ref: el => \{ if \(el && !el\.dataset\.confirmFocusDone\) \{ el\.dataset\.confirmFocusDone = "1"; el\.focus\(\); \} \}/,
    "callback ref focuses Cancel once; dataset guard prevents later re-renders yanking focus back");
  assert.match(NB, /"aria-label": "Confirm delete"/, "confirm action itself is unchanged");
});

// ---------------------------------------------------------------------------
// 2. :focus-visible rings for About + Notebook controls.
// ---------------------------------------------------------------------------

test("focus-visible rule covers the About and Notebook controls with the shared ring", () => {
  const at = CSS.indexOf(".mm-tab-header-back:focus-visible,");
  assert.ok(at !== -1, "shared focus-visible rule must exist");
  const rule = CSS.slice(at, CSS.indexOf("}", at));
  for (const sel of [
    ".mm-about2-close:focus-visible",
    ".mm-about2-btn:focus-visible",
    ".mm-about2-mini-btn:focus-visible",
    ".mm-about2-back:focus-visible",
    ".mm-about2-inline-btn:focus-visible",
    ".mm-about2-version-row select:focus-visible",
    ".mm-nb-note-main:focus-visible",
    ".mm-icon-btn:focus-visible",
    ".mm-nb-reader-edit:focus-visible",
    ".mm-nb-subgroup-toggle:focus-visible",
  ]) {
    assert.ok(rule.includes(sel), `missing ${sel} in the shared focus-visible rule`);
  }
  assert.match(rule, /outline:2px solid var\(--accent-primary\)/, "same ring language as the pre-existing controls");
  assert.match(rule, /outline-offset:2px/);
});

// ---------------------------------------------------------------------------
// 3. About overlay layer parity with the JS token (no CSS var system).
// ---------------------------------------------------------------------------

test("About overlay z-index in CSS equals Z_LAYER.importModal in constants.js", () => {
  const token = CONSTANTS.match(/importModal:\s*(\d+)/);
  assert.ok(token, "Z_LAYER.importModal must exist");
  const overlay = CSS.match(/\.mm-about2-overlay \{[^}]*z-index:\s*(\d+);/);
  assert.ok(overlay, ".mm-about2-overlay must declare a z-index");
  assert.equal(overlay[1], token[1], "CSS literal must stay in sync with the JS layer token");
  assert.doesNotMatch(CSS, /--z-|z-index:\s*var\(/, "no CSS layer-variable system exists to adopt (documented in the overlay comment)");
});
