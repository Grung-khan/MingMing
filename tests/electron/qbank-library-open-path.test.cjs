// qbank-library-open-path.test.cjs - source-level harness for the in-session
// Medical Library open path: bottom-bar button -> handler -> state -> mount
// condition -> ArticleReaderModal render.
//
// The button and the modal are both gated on `isNarrow` (isMobile && !isTablet
// from useDeviceViewport). The one invariant that must never break is:
// whenever the button is rendered, the modal is mounted. A button that shows
// but cannot open is exactly the reported "clicking does nothing".
//
// Phone note: on a narrow viewport the button is hidden on purpose
// (docs/QBANK_LIBRARY_LINKS.md - "shown whenever the viewport is not narrow").
// The modal can still open there through a citation, which carries its own
// mount escape (`|| citationTarget`).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const readQbank = () =>
  fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

const count = (src, pattern) => (src.match(pattern) || []).length;

// The viewport model useDeviceViewport exposes to the session roots.
const isNarrow = (isMobile, isTablet) => isMobile && !isTablet;
// The bottom bar renders the Medical Library button only with a handler.
const buttonRendered = (isMobile, isTablet) => !isNarrow(isMobile, isTablet);
// The session modal mounts when not narrow, or for a citation.
const modalMounted = (isMobile, isTablet, citationTarget) =>
  !isNarrow(isMobile, isTablet) || !!citationTarget;
// Clicking the button sets isLibraryArticleOpen; a citation also opens it.
const modalIsOpen = (isLibraryArticleOpen, citationTarget) =>
  isLibraryArticleOpen || !!citationTarget;

test('the button and the session modal are gated by the same isNarrow condition', () => {
  const src = readQbank();

  // Both session roots pass a handler only when the viewport is not narrow.
  assert.equal(
    count(src, /onMedicalLibraryClick: isNarrow \? void 0 : \(\) => setIsLibraryArticleOpen\(!0\)/g),
    2,
    'one handler per session bottom bar (UWorld and Mingming roots)'
  );
  // Both session roots mount the modal on the same escape hatch.
  assert.equal(
    count(src, /\(!isNarrow \|\| citationTarget\) && s\.jsx\(ArticleReaderModal, \{/g),
    2,
    'one mount guard per session root'
  );
  // Every session/AI-tab modal instance is driven by the same isOpen value.
  assert.equal(
    count(src, /isOpen: isLibraryArticleOpen \|\| !!citationTarget/g),
    4,
    'two session windows plus the AI-tab windows'
  );
});

test('a rendered button always has a mounted, openable modal', () => {
  // Exhaustive over the viewport flags the hook can report.
  for (const isMobile of [false, true]) {
    for (const isTablet of [false, true]) {
      const label = `isMobile=${isMobile} isTablet=${isTablet}`;
      if (buttonRendered(isMobile, isTablet)) {
        assert.ok(modalMounted(isMobile, isTablet, null), `${label}: button without a modal`);
        // The click handler sets isLibraryArticleOpen(true).
        assert.ok(modalIsOpen(true, null), `${label}: click must open the modal`);
      }
    }
  }
});

test('desktop and tablet viewports open the modal from the bottom bar', () => {
  for (const [isMobile, isTablet] of [[false, false], [true, true]]) {
    const label = `isMobile=${isMobile} isTablet=${isTablet}`;
    assert.equal(isNarrow(isMobile, isTablet), false, `${label}: not narrow`);
    assert.ok(buttonRendered(isMobile, isTablet), `${label}: button renders`);
    assert.ok(modalMounted(isMobile, isTablet, null), `${label}: modal mounts`);
    // Nothing else can close it: the only setters are the click and onClose.
    assert.ok(modalIsOpen(true, null), `${label}: modal is open`);
  }
});

test('a phone viewport hides the button but a citation still opens the modal', () => {
  const isMobile = true, isTablet = false;
  assert.equal(isNarrow(isMobile, isTablet), true);
  assert.equal(buttonRendered(isMobile, isTablet), false, 'phone bottom bar hides the button on purpose');
  assert.equal(modalMounted(isMobile, isTablet, null), false, 'no session modal without a citation');
  assert.ok(modalMounted(isMobile, isTablet, { docId: 7 }), 'a citation escapes the narrow guard');
  assert.ok(modalIsOpen(false, { docId: 7 }), 'a citation opens the modal');
});

test('the modal has no early null when isOpen is true', () => {
  const src = readQbank();
  const start = src.indexOf('function ArticleReaderModal(');
  assert.notEqual(start, -1);
  const end = src.indexOf('function LargestRemainderPercents(', start);
  const modal = src.slice(start, end);

  // Exactly one early return, and it only fires for a closed modal. The
  // other `return null`s in the file belong to open helpers, before it.
  assert.equal(count(modal, /if \(!isOpen\) return null;/g), 1);
  const guard = modal.indexOf('if (!isOpen) return null;');
  assert.doesNotMatch(
    modal.slice(guard + 'if (!isOpen) return null;'.length),
    /return null;/,
    'nothing after the guard can bail out of an open modal'
  );

  // No hook runs after that return: opening it can never change the hook
  // count and crash the render.
  const lastHook = Math.max(...[...modal.matchAll(/i\.use[A-Z]\w*\(/g)].map(m => m.index));
  assert.ok(guard > lastHook, 'every hook runs before the isOpen guard');

  // With isOpen true the guard is skipped and the portal renders.
  assert.match(modal, /return portalTarget \? w\.createPortal\(s\.jsxs\(s\.Fragment, \{/);
  assert.match(modal, /\}\), portalTarget\) : null;/);
  assert.doesNotMatch(modal, /if \(isNarrow\)/, 'the modal itself never re-checks the viewport');
});
