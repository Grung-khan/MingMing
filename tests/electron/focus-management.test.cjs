// focus-management.test.cjs -- P2 focus item (docs/CODE_REVIEW_2026-12-27,
// "P2 — UI / accessibility / themes", focus bullet):
//   1. dialogs restore focus to the previously focused element on close
//   2. the focus trap is stack-aware: only the TOP overlay handles Esc/Tab
//   3. moving between About views moves focus into the new view
//   4. ErrorBoundary honours the props its wrapper (Hs) passes
//      (mode/modeName/onReset) and has no dead "/" route
//
// Method (repo precedent: ai-settings-import-guard.test.cjs lifts a helper
// out of its module and runs it for real):
//   - useFocusTrap and ErrorBoundary are lifted from ui-components.js source
//     and executed against stub document/React objects. Their logic has no
//     other module dependencies, so this is behavioral, not string matching.
//   - AboutModal itself CANNOT be mounted headlessly: importing
//     ui-components.js executes top-level browser work (vendor/ReactDOM
//     mount against #root) and the repo has no jsdom/ReactDOM harness.
//     Sub-claim 3 is therefore covered by source-contract anchors on the
//     exact wiring (refs + [view] effect + tabIndex -1 title), with the
//     runtime behaviour of the trap it relies on proven behaviorally above.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const UI = fs.readFileSync(path.join(process.cwd(), "public", "assets", "ui-components.js"), "utf8");

// ---------------------------------------------------------------------------
// 1+2. useFocusTrap: stack-aware Esc/Tab, focus saved on open, restored on
// close.
// ---------------------------------------------------------------------------

function makeTrapHarness() {
  const handlers = [];
  const inDoc = new Set();
  const focusLog = [];
  const document = {
    activeElement: null,
    contains: el => inDoc.has(el),
    addEventListener: (type, fn) => handlers.push(fn),
    removeEventListener: (type, fn) => {
      const i = handlers.indexOf(fn);
      if (i !== -1) handlers.splice(i, 1);
    },
  };
  const el = name => {
    const node = {
      name, disabled: false, offsetParent: {},
      focus() { focusLog.push(node); document.activeElement = node; },
    };
    inDoc.add(node);
    return node;
  };
  const rootEl = (name, focusables) => ({
    name,
    contains: n => focusables.includes(n),
    querySelectorAll: () => focusables.slice(),
  });
  const react = {
    useEffect(fn) { this.cleanup = fn(); },
  };
  const dispatchKey = (key, shiftKey = false) => {
    const ev = { key, shiftKey, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    for (const fn of handlers.slice()) fn(ev);
    return ev;
  };
  return { document, el, rootEl, react, focusLog, dispatchKey };
}

function liftUseFocusTrap(harness) {
  const start = UI.indexOf("const focusTrapStack = [];")
  const end = UI.indexOf("const AboutModal = ", start);
  assert.ok(start !== -1 && end > start, "focusTrapStack + useFocusTrap block must exist");
  const src = UI.slice(start, end);
  assert.match(src, /document\.activeElement/, "trap must capture the previously focused element");
  assert.match(src, /focusTrapStack\.push\(entry\)/, "trap must register on the stack");
  return new Function("s", "document", `${src}; return useFocusTrap;`)(harness.react, harness.document);
}

test("only the top trap handles Esc/Tab; close restores focus down the stack", () => {
  const h = makeTrapHarness();
  const useFocusTrap = liftUseFocusTrap(h);

  const opener = h.el("opener");
  const lowerFirst = h.el("lower-first"), aboutBtn = h.el("about-btn"), lowerLast = h.el("lower-last");
  const upperFirst = h.el("upper-first"), upperLast = h.el("upper-last");
  const lowerRoot = h.rootEl("drawer", [lowerFirst, aboutBtn, lowerLast]);
  const upperRoot = h.rootEl("about", [upperFirst, upperLast]);

  let lowerCloses = 0, upperCloses = 0;
  h.document.activeElement = opener;
  useFocusTrap({ current: lowerRoot }, () => { lowerCloses++; }, true);
  const lowerCleanup = h.react.cleanup;
  assert.equal(h.document.activeElement, lowerFirst, "opening a dialog still moves focus into it");

  // User tabs to the trigger inside the lower overlay, then opens the upper one.
  h.document.activeElement = aboutBtn;
  useFocusTrap({ current: upperRoot }, () => { upperCloses++; }, true);
  const upperCleanup = h.react.cleanup;
  assert.equal(h.document.activeElement, upperFirst, "nested dialog takes focus on open");

  // Esc: only the top overlay closes (pre-fix both handlers fired).
  h.dispatchKey("Escape");
  assert.equal(upperCloses, 1);
  assert.equal(lowerCloses, 0, "lower overlay must not receive Esc while covered");

  // Tab with focus on the LOWER overlay's last element: lower handler is
  // inert while covered, so nothing wraps and nothing steals focus.
  h.document.activeElement = lowerLast;
  h.focusLog.length = 0;
  h.dispatchKey("Tab");
  assert.equal(h.focusLog.length, 0, "covered trap must not wrap Tab");
  assert.equal(h.document.activeElement, lowerLast);

  // Tab on the TOP overlay's last element wraps within the top overlay only.
  h.document.activeElement = upperLast;
  h.dispatchKey("Tab");
  assert.equal(h.document.activeElement, upperFirst);
  assert.deepEqual(h.focusLog, [upperFirst]);

  // Closing the top overlay restores focus to its trigger in the lower one.
  upperCleanup();
  assert.equal(h.document.activeElement, aboutBtn, "close restores the pre-open element");

  // Now the lower overlay is top again: Esc reaches it, and its close
  // restores focus to the original opener outside both overlays.
  h.dispatchKey("Escape");
  assert.equal(lowerCloses, 1);
  assert.equal(upperCloses, 1, "closed top overlay stays inert");
  lowerCleanup();
  assert.equal(h.document.activeElement, opener, "bottom close restores the first opener");
});

test("restore is skipped when the saved element left the document", () => {
  const h = makeTrapHarness();
  const useFocusTrap = liftUseFocusTrap(h);
  const ghost = h.el("ghost-opener");
  const first = h.el("first");
  const root = h.rootEl("dialog", [first]);

  h.document.activeElement = ghost;
  useFocusTrap({ current: root }, () => {}, true);
  const cleanup = h.react.cleanup;
  assert.equal(h.document.activeElement, first);

  // Opener unmounts while the dialog is open (e.g. its view was replaced).
  // document.contains is strand-aware in the harness via the inDoc set.
  const savedContains = h.document.contains;
  h.document.contains = () => false;
  h.focusLog.length = 0;
  cleanup();
  h.document.contains = savedContains;
  assert.deepEqual(h.focusLog, [], "must not focus a detached element");
});

test("restore is skipped when the saved element was inside the dialog itself", () => {
  // Effect re-runs (onClose identity change) capture an element that is
  // already inside the trap; restoring to it on cleanup would park focus
  // inside a closing dialog.
  const h = makeTrapHarness();
  const useFocusTrap = liftUseFocusTrap(h);
  const first = h.el("first"), last = h.el("last");
  const root = h.rootEl("dialog", [first, last]);

  h.document.activeElement = last;
  useFocusTrap({ current: root }, () => {}, true);
  const cleanup = h.react.cleanup;
  h.focusLog.length = 0;
  cleanup();
  assert.deepEqual(h.focusLog, [], "saved element inside the root must not be restored to");
});

// ---------------------------------------------------------------------------
// 3. About view changes move focus (source contract; see header for why a
// full mount is infeasible here).
// ---------------------------------------------------------------------------

test("About moves focus into the new view on view change, not on mount", () => {
  const start = UI.indexOf("const AboutModal = ");
  const end = UI.indexOf("const AppSidebar = s.memo(", start);
  assert.ok(start !== -1 && end > start, "AboutModal block must exist");
  const about = UI.slice(start, end);

  assert.match(about, /const viewTitleRef = s\.useRef\(null\);/);
  assert.match(about, /const closeButtonRef = s\.useRef\(null\);/);
  assert.match(about, /const prevViewRef = s\.useRef\(view\);/, "mount render must be distinguishable from a view change");

  // Sub-view title carries the tabIndex -1 heading pattern (same idiom as
  // the reader AI dialogs) so it can receive programmatic focus without
  // entering the trap's tab order.
  assert.match(about, /a\.jsx\("span", \{ ref: viewTitleRef, tabIndex: -1, className: "mm-about2-title"/);
  assert.match(about, /ref: closeButtonRef,\s*\n\s*className: "mm-about2-close"/, "main view focus target is its first control");

  const effectAt = about.indexOf("s.useEffect(() => {\n        if (prevViewRef.current === view) return;");
  assert.ok(effectAt !== -1, "view-change focus effect must exist");
  const effect = about.slice(effectAt, about.indexOf("}, [view]);", effectAt));
  assert.match(effect, /view === "main" \? closeButtonRef\.current : viewTitleRef\.current/);
  assert.match(effect, /target\.focus\(\)/);
});

test("all three trap call sites keep the stack-aware wiring", () => {
  assert.match(UI, /useFocusTrap\(modalRef, onClose\)/, "About");
  assert.match(UI, /useFocusTrap\(sbRef, n, r\)/, "sidebar drawer");
  assert.match(UI, /useFocusTrap\(dialogRef, requestClose, isOpen\)/, "import modal");
});

// ---------------------------------------------------------------------------
// 4. ErrorBoundary: Hs props (mode/modeName/onReset) are honoured.
// ---------------------------------------------------------------------------

function makeBoundaryHarness() {
  const start = UI.indexOf("const defineField = (obj, name, fn)");
  const end = UI.indexOf("// ---- Hs (ModeWrapper) ----", start);
  assert.ok(start !== -1 && end > start, "ErrorBoundary block must exist");
  const src = UI.slice(start, end);

  const ttCalls = [];
  let reloads = 0;
  class ComponentStub {
    constructor(props) { this.props = props || {}; }
    setState(patch) { Object.assign(this.state, patch); }
  }
  const jsx = (type, props) => ({ type, props: props || {} });
  const ErrorBoundary = new Function(
    "s", "a", "Xe", "tt", "window",
    `${src}; return ErrorBoundary;`
  )(
    { Component: ComponentStub },
    { jsx, jsxs: jsx },
    { error() {} },
    (...args) => ttCalls.push(args),
    { location: { href: "__unset__", reload() { reloads++; } } }
  );
  return { ErrorBoundary, ttCalls, getReloads: () => reloads, src };
}

function walk(node, out = []) {
  if (!node || typeof node !== "object") return out;
  out.push(node);
  const c = node.props && node.props.children;
  for (const child of Array.isArray(c) ? c : [c]) walk(child, out);
  return out;
}
const textOf = node => {
  const c = node.props.children;
  return Array.isArray(c) ? c.map(x => (typeof x === "string" ? x : "")).join("") : String(c);
};

test("Hs still passes mode/modeName/onReset into ErrorBoundary", () => {
  assert.match(UI, /const Hs = \(\{children: e, modeName: t, onReset: r, enableSound: s = !0\}\) => a\.jsx\(ErrorBoundary, \{/);
  assert.match(UI, /mode: "game", modeName: t, onReset: r, enableSound: s, children: e/);
});

test("fallback copy uses modeName when present, generic copy otherwise", () => {
  const { ErrorBoundary } = makeBoundaryHarness();

  const named = new ErrorBoundary({ mode: "game", modeName: "Study Mode", children: null });
  named.state = ErrorBoundary.getDerivedStateFromError(new Error("boom"));
  const namedNodes = walk(named.render());
  const h2 = namedNodes.find(n => n.type === "h2");
  const p = namedNodes.find(n => n.type === "p");
  assert.equal(textOf(h2), "Study Mode Error");
  assert.match(textOf(p), /issue loading Study Mode/, "body copy must name the failing mode");

  const root = new ErrorBoundary({ children: null });
  root.state = ErrorBoundary.getDerivedStateFromError(new Error("boom"));
  const rootNodes = walk(root.render());
  assert.equal(textOf(rootNodes.find(n => n.type === "h2")), "Something went wrong");
  assert.match(textOf(rootNodes.find(n => n.type === "p")), /unexpected error/);
});

test("Go Home honours onReset, else reloads in place (no dead '/' route)", () => {
  const { ErrorBoundary, getReloads, src } = makeBoundaryHarness();
  assert.doesNotMatch(src, /location\.href = "\/"/, "href='/' escapes the PWA subpath to the domain root");
  assert.match(src, /window\.location\.reload\(\)/);

  let resets = 0;
  const inst = new ErrorBoundary({ mode: "game", modeName: "Study Mode", onReset: () => { resets++; }, children: null });
  inst.state = ErrorBoundary.getDerivedStateFromError(new Error("boom"));
  const buttons = walk(inst.render()).filter(n => n.type === "button");
  const goHome = buttons.find(b => textOf(b) === "Go Home");
  const tryAgain = buttons.find(b => textOf(b) === "Try Again");
  assert.ok(goHome && tryAgain, "both fallback actions must render");

  tryAgain.props.onClick();
  assert.equal(inst.state.hasError, false, "Try Again resets the boundary");

  inst.state = ErrorBoundary.getDerivedStateFromError(new Error("boom"));
  const reloadsBefore = getReloads();
  goHome.props.onClick();
  assert.equal(resets, 1, "Go Home must invoke the wrapper's onReset escape");
  assert.equal(getReloads(), reloadsBefore, "with onReset present there is no full reload");
  assert.equal(inst.state.hasError, false);

  // Root boundary (no onReset): reload the current URL instead of "/".
  const rootInst = new ErrorBoundary({ children: null });
  rootInst.state = ErrorBoundary.getDerivedStateFromError(new Error("boom"));
  const rootGoHome = walk(rootInst.render()).find(n => n.type === "button" && textOf(n) === "Go Home");
  const before = getReloads();
  rootGoHome.props.onClick();
  assert.equal(getReloads(), before + 1, "root Go Home reloads the current (subpath-safe) URL");
});

test("componentDidCatch tags game-mode errors with the mode name", () => {
  const { ErrorBoundary, ttCalls } = makeBoundaryHarness();

  const named = new ErrorBoundary({ mode: "game", modeName: "Study Mode", children: null });
  named.componentDidCatch(new Error("boom"), { componentStack: "stack" });
  assert.equal(ttCalls[0][1], "GameMode-Study Mode");
  assert.equal(ttCalls[0][2].componentStack, "stack");
  assert.equal(named.state.errorInfo.componentStack, "stack");

  const root = new ErrorBoundary({ children: null });
  root.componentDidCatch(new Error("boom"), { componentStack: "stack" });
  assert.equal(ttCalls[1][1], "ErrorBoundary");
});
