# Fix Highlight Selection Offset & Toolbar Flicker

## Problem

Two bugs in the v3.1.7 app's highlighting system. Both affect article reading and quiz modes.

1. **Selection offset bumps ahead**: `handleHighlight` (`re` at line 5010 of DatabaseReaderAdapter) computes text position by walking the live DOM with `document.createTreeWalker`. After `<mark>` elements are inserted by previous highlights, the stored `startContainer` (a DOM node reference from the initial selection) is compared by identity against a TreeWalker that now encounters additional text nodes inside `<mark>` elements. The accumulated character offset (`d`) is wrong.

   The code then tries to recover using `indexOf` on the original plaintext (line 5042-5051), but this fails for repeated text or when the offset has drifted past the actual text boundaries.

2. **Toolbar flickers**: The `selectionchange` handler (line 4370) schedules `setTimeout(() => {...}, 100)`. When text selection completes (mouse release), the DOM emits multiple `selectionchange` events. The 100ms timeout is per-call with no debounce. The sequence is:
   - User releases mouse → `selectionchange` fires with collapsed selection → `p(false)` hides toolbar
   - Final `selectionchange` fires with valid selection → `p(true)` shows toolbar
   
   This causes a visible flash as the toolbar appears, disappears, then reappears.

## Solution: Post-bundle Patch (`fix-highlighting.js`)

A new file loaded after the bundle (pattern matches `fix_images.js`). Two independent fixes:

### Fix 1 — DOM offset via TreeWalker override (3 lines of meaningful code)

The offset bug traces to `document.createTreeWalker` walking into `<mark>` text nodes. We override `document.createTreeWalker` to filter out text nodes inside `<mark data-highlight>` elements:

```js
const orig = document.createTreeWalker.bind(document);
document.createTreeWalker = function(root, whatToShow, filter, ...rest) {
  const w = orig(root, whatToShow, filter, ...rest);
  const next = w.nextNode.bind(w);
  w.nextNode = () => {
    let n; while ((n = next()) && n.parentElement?.closest?.('mark[data-highlight]')) {}
    return n;
  };
  return w;
};
```

The `re` function's TreeWalker now skips highlighted ranges entirely. The accumulated offset matches the original section plaintext exactly. The `indexOf` fallback at line 5042 then works correctly because `d` is correct.

**Risk**: Global override affects all TreeWalker usage. The only other TreeWalker callers in the codebase are `fix_myqbanks.js` (local resource discovery using `NodeFilter.SHOW_ELEMENT`, not `SHOW_TEXT` — unaffected) and text search (which would correctly skip highlighted text). No negative impact expected.

### Fix 2 — Toolbar flicker via style undo

The toolbar's `display` style is set by `p(false)` in the `selectionchange` handler. We add a `MutationObserver` that detects premature toolbar hiding and prevents it:

```js
let toolbarHideTimer = null;
const observer = new MutationObserver(() => {
  const tb = document.querySelector('.highlighting-toolbar');
  if (!tb) return;
  const style = tb.style;
  if (style.display === 'none' || style.visibility === 'hidden') {
    const sel = window.getSelection();
    if (sel?.toString().trim() && sel.rangeCount > 0 && !sel.isCollapsed) {
      // Bundle prematurely hid toolbar — undo it
      if (toolbarHideTimer) clearTimeout(toolbarHideTimer);
      toolbarHideTimer = setTimeout(() => {
        const s2 = window.getSelection();
        if (!s2?.toString().trim() || s2.isCollapsed) {
          const tb2 = document.querySelector('.highlighting-toolbar');
          if (tb2) { tb2.style.display = 'none'; tb2.style.visibility = 'hidden'; }
        }
      }, 300);
      style.display = ''; style.visibility = '';
    }
  }
});
observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['style'] });
```

This gives the toolbar a 300ms grace period after ANY style-hide mutation. If no valid selection re-establishes within 300ms, the hide takes effect.

### CSS addition

```css
.highlighting-toolbar { transition: opacity 0.12s ease; }
```

Smooths any remaining style transitions.

## Files changed

- `public/fix-highlighting.js` — new, ~120 lines
- `public/index.html` — add `<script src="fix-highlighting.js"></script>` after the bundle script tag (e.g., after `fix_images.js`)

## Unchanged

- `public/patch.js`, `public/fix_images.js`, `public/fix_myqbanks.js`, `public/profile-db-refresh.js`
- `public/assets/*.js` — no bundle modifications
- `electron/`, `src/`, `tests/`

## Alternatives considered

1. **Intercept `localStorage.setItem` to fix offsets at persist time** — rejected because the stored `textAnchor` is itself computed from wrong offsets, making recovery unreliable.
2. **React state interception** — rejected because the bundle's minified React closures are inaccessible from outside.
3. **Temporarily unwrap `<mark>` elements before offset computation** — rejected due to visual flicker and React reconciliation issues.
4. **V5.4.1 module replacement** — rejected due to import path conflicts with the v3.1.7 module system.

## Test Plan

1. Open an article, select text → toolbar appears, no flicker
2. Pick a color → highlight renders at correct position
3. Add a second highlight adjacent to first → no offset bump
4. Overlapping highlight → rejection dialog works
5. Multiple sequential highlights → each lands correctly
6. Reload page → all highlights render at correct positions
7. Quiz mode → same tests with question text selection
8. Desktop (mouse) + Android (touch)
9. `npm run test:electron` — regression
