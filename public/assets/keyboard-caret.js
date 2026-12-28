// ----------------------------------------------------------------
// keyboard-caret.js — read-only keyboard cursor for reading surfaces
// ----------------------------------------------------------------
// Settings → Preferences → "Keyboard cursor" mounts a small overlay caret
// over the article reader and every question-bank skin. The caret is a
// normal DOM selection, so native clipboard copy, highlight storage and the
// existing selection toolbar keep working unchanged.
//
// Keys: arrows = character / line (word / line when "Highlight full words"
// is on — no Ctrl needed), Ctrl+arrows = word / paragraph,
// Home/End = line start/end, Ctrl+Home/End = content start/end,
// Shift = extend selection, Enter = highlight with the default colour,
// "Select to highlight" auto-highlights a keyboard selection on Shift keyup,
// Esc = clear selection. Alt+arrows are deliberately left alone so the
// question-bank screens keep their previous/next-question shortcuts.
//
// Exports: initKeyboardCaret, focusCaretOnExplanation,
//          readKeyboardCaretEnabled, writeKeyboardCaretEnabled,
//          readSelectToHighlight, writeSelectToHighlight,
//          readMulticolorCaret, writeMulticolorCaret
// Used by: index.js (init once), UserSettings.js (Preferences card)
// ----------------------------------------------------------------

import { LS_KEYS } from "./constants.js";
import { isWordChar, readHighlightFullWords } from "./highlight-word.js";
import { readQuizSettings, updateQuizSettings } from "./qbank-session-prefs.js";
import { isTypingTarget } from "./app-shortcuts.js";

const PREF_STORE_KEY = LS_KEYS.QBANK_QUIZ_SETTINGS;

// Reading surfaces. Keep this in sync with the highlight selector list in
// qbank.js `collectRangeTextNodes` — a caret is only placed where a
// highlight can be created.
const CONTENT_SELECTOR = [
    ".article-content-area",
    ".uworld-question-content",
    ".uworld-answer-content",
    ".uworld-explanation-content",
    ".nbme-question-content",
    ".nbme-answer-content",
    ".nbme-explanation-content",
    ".amboss-question-content",
    ".amboss-explanation-content",
    ".explanation-content",
    ".prose"
].join(", ");

const FORM_CONTROL_SELECTOR = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";

// Widgets that own their own arrow-key behaviour. When one of these has
// focus, the caret must not steal the keys.
const WIDGET_SELECTOR = [
    FORM_CONTROL_SELECTOR,
    "[role='menu']",
    "[role='menubar']",
    "[role='listbox']",
    "[role='tablist']",
    "[role='radiogroup']",
    "[role='separator']",
    "[role='slider']",
    "[role='spinbutton']",
    "[role='textbox']",
    "[role='combobox']"
].join(", ");

// Real modal layers that own the screen. Overlapping chrome (sticky headers,
// floating toolbars, the scrollbar gutter) is deliberately not in this list.
const MODAL_LAYER_SELECTOR = "[aria-modal='true'], [role='dialog'], .mm-about-overlay.mm-open, .mm-update-overlay";

const NAV_KEYS = new Set([
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "ArrowDown",
    "Home",
    "End",
    "PageUp",
    "PageDown"
]);

let started = false;
let caretEl = null;
let anchor = null;
let goalX = null;
let overlayFrame = 0;
let movingTimer = 0;
let mutationTimer = 0;
let placementTimer = 0;
let pointerDown = false;
let observer = null;
let keyboardSelecting = false;
let shiftHeld = false;
let blinkOn = true;
let blinkTimer = 0;
let caretColorIndex = 0;
let restoreGeneration = 0;

// Distinct, readable colours for the optional multicolor blink. The first is
// always the shared bold-text token, so the default caret still matches text.
const CARET_COLORS = [
    "var(--content-bold, #a6530d)",
    "#0d9488",
    "#2563eb",
    "#7c3aed",
    "#e11d48",
    "#16a34a"
];

// ---- Preference -------------------------------------------------

export function readKeyboardCaretEnabled() {
    return readQuizSettings().keyboardCaret === true;
}

export function writeKeyboardCaretEnabled(value) {
    updateQuizSettings({ keyboardCaret: !!value });
    invalidatePrefCache();
}

export function readSelectToHighlight() {
    return readQuizSettings().selectToHighlight === true;
}

export function writeSelectToHighlight(value) {
    updateQuizSettings({ selectToHighlight: !!value });
    invalidatePrefCache();
}

export function readMulticolorCaret() {
    return readQuizSettings().multicolorCaret === true;
}

export function writeMulticolorCaret(value) {
    updateQuizSettings({ multicolorCaret: !!value });
    invalidatePrefCache();
}

// updateOverlay runs on every scroll frame, and each preference read parses
// the whole settings blob. A short cache keeps scrolling cheap while a toggle
// still lands immediately: every writer and both preference listeners
// invalidate it.
const PREF_CACHE_MS = 250;
let prefCache = null;

function cachedPrefs() {
    const now = Date.now();
    if (prefCache && now - prefCache.at < PREF_CACHE_MS) return prefCache;
    prefCache = {
        at: now,
        enabled: readKeyboardCaretEnabled(),
        selectToHighlight: readSelectToHighlight(),
        multicolor: readMulticolorCaret()
    };
    return prefCache;
}

function invalidatePrefCache() {
    prefCache = null;
}

function isEnabled() {
    return cachedPrefs().enabled;
}

// ---- Content roots ----------------------------------------------

function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest("[aria-hidden='true'], [inert]")) return false;
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
    return el.getClientRects().length > 0;
}

function getRoots() {
    if (typeof document === "undefined" || !document.body) return [];
    const found = Array.from(document.querySelectorAll(CONTENT_SELECTOR));
    const roots = [];
    for (const el of found) {
        if (!isVisible(el)) continue;
        // querySelectorAll returns document order, so a parent is seen first.
        // Nested matches (`.prose` inside a question-content wrapper) collapse
        // into the outer root, which is the one that scrolls as a unit.
        if (roots.some(root => root.contains(el))) continue;
        roots.push(el);
    }
    return roots;
}

function rootFor(node) {
    if (!node) return null;
    const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
    if (!el || !el.isConnected || typeof el.closest !== "function") return null;
    return el.closest(CONTENT_SELECTOR);
}

function nodeElement(node) {
    if (!node) return null;
    return node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
}

// ---- Cursor geometry --------------------------------------------

function clampOffset(node, offset) {
    if (!node) return 0;
    const max = node.nodeType === Node.TEXT_NODE ? (node.nodeValue || "").length : node.childNodes.length;
    return Math.max(0, Math.min(Number(offset) || 0, max));
}

function selectionRect(selection) {
    try {
        const range = selection.getRangeAt(0).cloneRange();
        let rect = range.getBoundingClientRect();
        if (!rect || (0 === rect.width && 0 === rect.height)) {
            const rects = range.getClientRects();
            if (rects && rects.length) rect = rects[rects.length - 1];
        }
        return rect && rect.height ? rect : null;
    } catch {
        return null;
    }
}

// Collapsed rect for the caret end only. `selectionRect` measures the whole
// selection, which is the wrong box while Shift+Arrow is extending: the caret
// sits at the focus end, not at the bounding box edge.
//
// WebKitGTK can report an empty rect for a collapsed range at a node boundary,
// so fall back to the rect of a one-character probe, then to the element box.
function caretRect(selection) {
    if (!selection || !selection.focusNode) return null;
    const node = selection.focusNode;
    const offset = clampOffset(node, selection.focusOffset);
    try {
        const range = document.createRange();
        range.setStart(node, offset);
        range.collapse(true);
        let rect = range.getBoundingClientRect();
        if (rect && rect.height) return rect;
        const rects = range.getClientRects();
        if (rects) for (const r of rects) if (r && r.height) return r;

        if (node.nodeType === Node.TEXT_NODE && node.nodeValue) {
            const start = Math.max(0, offset - 1);
            const end = Math.min(node.nodeValue.length, offset + 1);
            if (end > start) {
                const probe = document.createRange();
                probe.setStart(node, start);
                probe.setEnd(node, end);
                rect = probe.getBoundingClientRect();
                if (rect && rect.height) return rect;
                const probes = probe.getClientRects();
                if (probes) for (const r of probes) if (r && r.height) return r;
            }
        }

        const el = nodeElement(node);
        if (el) {
            const box = el.getBoundingClientRect();
            if (box && box.height) {
                const height = Math.min(box.height, 24);
                return { left: box.left, top: box.top, right: box.left + 1, bottom: box.top + height, width: 1, height };
            }
        }
        return null;
    } catch {
        return null;
    }
}

function samePosition(nodeA, offsetA, nodeB, offsetB) {
    return nodeA === nodeB && clampOffset(nodeA, offsetA) === clampOffset(nodeB, offsetB);
}

function scrollParentFor(el) {
    let node = el;
    while (node && node !== document.body && node !== document.documentElement) {
        const style = window.getComputedStyle(node);
        if (/(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 2) return node;
        node = node.parentElement;
    }
    return null;
}

function visibleBox(el) {
    const rect = el.getBoundingClientRect();
    const scroller = scrollParentFor(el);
    const bounds = scroller
        ? scroller.getBoundingClientRect()
        : { top: 0, left: 0, right: window.innerWidth, bottom: window.innerHeight };
    const top = Math.max(rect.top, bounds.top, 0);
    const left = Math.max(rect.left, bounds.left, 0);
    const bottom = Math.min(rect.bottom, bounds.bottom, window.innerHeight);
    const right = Math.min(rect.right, bounds.right, window.innerWidth);
    if (bottom - top < 8 || right - left < 8) return null;
    return { top, left, right, bottom, width: right - left, height: bottom - top };
}

function caretRangeFromPoint(x, y) {
    if (typeof document.caretRangeFromPoint === "function") {
        return document.caretRangeFromPoint(x, y) || null;
    }
    if (typeof document.caretPositionFromPoint === "function") {
        const position = document.caretPositionFromPoint(x, y);
        if (!position || !position.offsetNode) return null;
        const range = document.createRange();
        range.setStart(position.offsetNode, position.offset);
        range.collapse(true);
        return range;
    }
    return null;
}

function firstCaretInRoot(root, atEnd) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
            if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
            const parent = node.parentElement;
            if (!parent || parent.closest("script, style, noscript, [aria-hidden='true']")) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
        }
    });
    let first = null;
    let last = null;
    while (walker.nextNode()) {
        if (!first) first = walker.currentNode;
        last = walker.currentNode;
    }
    const node = atEnd ? last : first;
    if (!node) return null;
    return { node, offset: atEnd ? (node.nodeValue || "").length : 0 };
}

function placeAtPoint(x, y) {
    const range = caretRangeFromPoint(x, y);
    if (!range) return null;
    return { node: range.startContainer, offset: range.startOffset };
}

// Map a DOM position to a character offset within its reading root, and back.
// Highlight rendering wraps/unwraps marks and splits text nodes; a plain saved
// node/offset can survive but point at the wrong character. The text offset is
// stable across those rebuilds, so the caret returns to the exact same place.
function textOffsetOf(root, node, offset) {
    if (!root || !node) return null;
    // One exact definition for both text and element positions: the length of
    // the text the range from the root start to the caret covers. (The old
    // walker double-counted when `node` was an element: it added the root
    // total AND the children prefix.)
    try {
        const prefix = document.createRange();
        prefix.selectNodeContents(root);
        prefix.setEnd(node, clampOffset(node, offset));
        return prefix.toString().length;
    } catch {
        return null;
    }
}

function pointAtTextOffset(root, wanted) {
    if (!root || wanted == null) return null;
    let total = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
    let text;
    while ((text = walker.nextNode())) {
        const length = text.nodeValue ? text.nodeValue.length : 0;
        if (total + length >= wanted) {
            return { node: text, offset: Math.max(0, Math.min(length, wanted - total)) };
        }
        total += length;
    }
    return null;
}

// `Selection.modify(..., "word")` stops at the *end* of a word when moving
// forward on some engines and at the start on others. Word moves therefore
// compute the next/previous word start directly over the root's text: every
// jump lands at a word start, so consecutive moves read start → start → start.
// The word-character definition is shared with highlight expansion
// (`isWordChar` in highlight-word.js) so the caret and the highlighter always
// agree on what a word is.

// Block-level elements start a new word: raw textContent concatenates cells and
// paragraphs with no separator ("FooBar"), so a word move could merge the end
// of one table cell with the start of the next and skip a whole row.
const BLOCK_SELECTOR = "p, div, li, td, th, tr, h1, h2, h3, h4, h5, h6, blockquote, pre, section, article, table, ul, ol";

function blockKeyOf(node) {
    const el = node && node.parentElement;
    if (!el || typeof el.closest !== "function") return null;
    return el.closest(BLOCK_SELECTOR);
}

// Text inside these never reaches the reading stream: scripts and templates
// carry code, and hidden / aria-hidden / inert subtrees are not on screen.
const SKIPPED_TEXT_CONTAINER = "script, style, noscript, template, [aria-hidden='true'], [inert], [hidden]";

// The root text as one string, with a virtual space between blocks, plus the
// mapping back to real text nodes.
function rootTextIndex(root) {
    // Text AND elements: an image (or a rule/media element) between two text
    // nodes is a word boundary even though it contributes no text.
    const styleCache = new Map();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
        acceptNode(node) {
            const el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
            if (!el || el.closest(SKIPPED_TEXT_CONTAINER)) return NodeFilter.FILTER_REJECT;
            // Rejecting an element prunes its whole subtree, so a display:none
            // container never contributes text. visibility is inherited, so
            // checking the node's own computed style covers its ancestors.
            let style = styleCache.get(el);
            if (!style) {
                style = window.getComputedStyle(el);
                styleCache.set(el, style);
            }
            if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") {
                return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_ACCEPT;
        }
    });
    const spans = [];
    let stream = "", previousBlock = null, pendingBreak = false, node;
    while ((node = walker.nextNode())) {
        if (node.nodeType === Node.ELEMENT_NODE) {
            if (/^(IMG|BR|HR|VIDEO|AUDIO|IFRAME|SVG)$/.test(node.tagName)) pendingBreak = true;
            continue;
        }
        if (!node.nodeValue) continue;
        const block = blockKeyOf(node);
        if (previousBlock !== null && (block !== previousBlock || pendingBreak)) stream += " ";
        pendingBreak = false;
        const start = stream.length;
        stream += node.nodeValue;
        spans.push({ node, start, end: stream.length });
        previousBlock = block;
    }
    return { stream, spans };
}

function streamIndexForRealOffset(spans, at) {
    let real = 0;
    for (let i = 0; i < spans.length; i++) {
        const span = spans[i], length = span.node.nodeValue.length;
        // A boundary exactly between two blocks belongs to the START of the
        // next one, otherwise a forward word move from a cell/paragraph start
        // has nothing to move to.
        if (at === real + length && i + 1 < spans.length) return spans[i + 1].start;
        if (at < real + length) return span.start + (at - real);
        real += length;
    }
    const last = spans[spans.length - 1];
    return last ? last.end : 0;
}

function pointAtStream(spans, index) {
    for (let i = 0; i < spans.length; i++) {
        const span = spans[i];
        if (index < span.end) return { node: span.node, offset: Math.max(0, Math.min(index - span.start, span.node.nodeValue.length)) };
        if (index === span.end) {
            // No virtual separator: a boundary between two nodes belongs to the
            // start of the next one, or the caret sticks at the previous end.
            const next = spans[i + 1];
            if (next && next.start === span.end) return { node: next.node, offset: 0 };
            return { node: span.node, offset: span.node.nodeValue.length };
        }
    }
    const last = spans[spans.length - 1];
    return last ? { node: last.node, offset: last.node.nodeValue.length } : null;
}

function nextWordCaret(root, direction) {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || !root) return null;
    const at = textOffsetOf(root, selection.focusNode, selection.focusOffset);
    if (at == null) return null;
    const { stream, spans } = rootTextIndex(root);
    if (!spans.length) return null;
    // A text-node position maps exactly. Only an element position (offset
    // between children) belongs to the start of the next child.
    const focusNode = selection.focusNode;
    const streamAt = focusNode.nodeType === Node.TEXT_NODE
        ? (() => {
            const span = spans.find(s => s.node === focusNode);
            return span ? span.start + Math.min(selection.focusOffset, focusNode.nodeValue.length) : streamIndexForRealOffset(spans, at);
        })()
        : streamIndexForRealOffset(spans, at);
    let i = Math.max(0, Math.min(streamAt, stream.length));
    if (direction > 0) {
        while (i < stream.length && isWordChar(stream[i])) i += 1;
        while (i < stream.length && !isWordChar(stream[i])) i += 1;
    } else {
        while (i > 0 && !isWordChar(stream[i - 1])) i -= 1;
        while (i > 0 && isWordChar(stream[i - 1])) i -= 1;
    }
    return pointAtStream(spans, i);
}

// ---- Selection helpers ------------------------------------------

function setCaret(node, offset, extend) {
    if (!node) return false;
    const selection = window.getSelection();
    if (!selection) return false;
    const focusOffset = clampOffset(node, offset);
    if (extend) {
        if (!anchor) anchor = { node, offset: focusOffset };
        const baseOffset = clampOffset(anchor.node, anchor.offset);
        selection.setBaseAndExtent(anchor.node, baseOffset, node, focusOffset);
    } else {
        selection.setBaseAndExtent(node, focusOffset, node, focusOffset);
        anchor = { node, offset: focusOffset };
    }
    // Paint synchronously as well: WebKitGTK can delay requestAnimationFrame
    // while the compositor is busy, and a caret that appears a frame late on
    // every key press reads as "invisible".
    updateOverlay();
    scheduleOverlay();
    return true;
}

function collapseSelection(selection, toStart) {
    if (!selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    const node = toStart ? range.startContainer : range.endContainer;
    const offset = toStart ? range.startOffset : range.endOffset;
    setCaret(node, offset, false);
}

// A text editor owns its own selection and insertion point. The caret must
// never call setBaseAndExtent while one is focused: WebKitGTK keeps reporting
// document.activeElement as the editor but drops its insertion focus, so
// keydowns still arrive and nothing gets typed (AI chat, notes, flashcards).
function editingSurfaceHasFocus() {
    const active = document.activeElement;
    if (!active || active === document.body || active === document.documentElement) return false;
    return isTypingTarget(active) || hasOwnedWidgetFocus();
}

// Narrower check for caret placement after a screen action (submit): a focused
// button or tab must not block it, only a real text editor.
function textEditorHasFocus() {
    const active = document.activeElement;
    if (!active || active === document.body || active === document.documentElement) return false;
    return isTypingTarget(active);
}

// ---- Media / link targeting -------------------------------------

// When the caret lands on a hyperlink or next to an image, that element is
// treated as one unit: it is outlined, selected, and Enter activates it.
let mediaTarget = null;

function clearMediaTarget() {
    if (mediaTarget) mediaTarget.classList.remove("mm-caret-media");
    mediaTarget = null;
}

function setMediaTarget(el) {
    clearMediaTarget();
    if (!el) return;
    // Outline only. Selecting the element would leave a live selection that
    // the app turns into a highlight (and it traps arrow movement).
    mediaTarget = el;
    el.classList.add("mm-caret-media");
    scheduleOverlay();
}

function adjacentImage(node, offset) {
    const candidates = [];
    if (node.nodeType === Node.TEXT_NODE) {
        const value = node.nodeValue || "";
        // A caret in the whitespace right beside an image still counts as on it.
        if (node.previousSibling && !value.slice(0, offset).trim()) candidates.push(node.previousSibling);
        if (node.nextSibling && !value.slice(offset).trim()) candidates.push(node.nextSibling);
    } else {
        const children = node.childNodes;
        if (offset > 0) candidates.push(children[offset - 1]);
        if (offset < children.length) candidates.push(children[offset]);
    }
    for (const candidate of candidates) {
        const el = candidate.nodeType === Node.ELEMENT_NODE ? candidate : candidate.parentElement;
        if (!el) continue;
        if (el.tagName === "IMG") return el;
        const img = el.querySelector?.("img");
        if (img && !(el.textContent || "").trim()) return img;
    }
    return null;
}

// The caret sits at an insertion point, so the image beside it is found by
// probing just left/right of the caret box. Only an actual IMG (or an element
// inside one) is accepted - never a paragraph that merely contains an image.
function imageNearCaret(rect) {
    if (!rect || typeof document.elementFromPoint !== "function") return null;
    const y = Math.max(1, Math.min(window.innerHeight - 1, rect.top + Math.max(2, rect.height / 2)));
    for (const dx of [-2, 2, -8, 8]) {
        const x = Math.max(1, Math.min(window.innerWidth - 1, rect.left + dx));
        const el = document.elementFromPoint(x, y);
        if (!el) continue;
        if (el.tagName === "IMG") return el;
        const img = el.closest?.("img");
        if (img) return img;
    }
    return null;
}

// Whatever the current selection should activate: the outlined target, the
// link the caret is in, or an image beside it. Used by Enter so a stale/cleared
// outline can never fall through to the highlight path.
function mediaElementAtSelection() {
    if (mediaTarget) return mediaTarget;
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return null;
    const el = nodeElement(selection.focusNode);
    if (!el || !rootFor(el)) return null;
    const link = el.closest?.("a[href]");
    if (link && rootFor(link)) return link;
    return imageNearCaret(caretRect(selection)) || adjacentImage(selection.focusNode, selection.focusOffset);
}

function syncMediaTarget() {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return clearMediaTarget();
    const el = nodeElement(selection.focusNode);
    if (!el || !rootFor(el)) return clearMediaTarget();
    const link = el.closest?.("a[href]");
    if (link && rootFor(link)) {
        if (mediaTarget !== link) setMediaTarget(link);
        return;
    }
    const image = imageNearCaret(caretRect(selection)) || adjacentImage(selection.focusNode, selection.focusOffset);
    if (image) {
        if (mediaTarget !== image) setMediaTarget(image);
        return;
    }
    clearMediaTarget();
}

function activateMediaTarget() {
    if (!mediaTarget) return false;
    const target = mediaTarget;
    clearMediaTarget();
    try {
        target.click();
    } catch {}
    return true;
}

// A modal layer above the content means the reading surface is not what the
// user is interacting with; placing a caret there would only be hidden by the
// overlay one frame later.
function modalLayerOver(root) {
    for (const layer of document.querySelectorAll(MODAL_LAYER_SELECTOR)) {
        if (!isVisible(layer)) continue;
        if (layer === root || layer.contains(root) || root.contains(layer)) continue;
        return true;
    }
    return false;
}

function placeInitialCaret() {
    if (editingSurfaceHasFocus()) return false;
    const selection = window.getSelection();
    if (selection && selection.rangeCount && rootFor(selection.focusNode)) return true;
    const roots = getRoots();
    for (const root of roots) {
        const box = visibleBox(root);
        if (!box) continue;
        if (modalLayerOver(root)) continue;
        const point = placeAtPoint(
            box.left + Math.min(28, Math.max(8, box.width * 0.06)),
            box.top + Math.min(26, Math.max(10, box.height * 0.25))
        );
        if (point && root.contains(point.node)) {
            return setCaret(point.node, point.offset, false);
        }
        const first = firstCaretInRoot(root, false);
        if (first) return setCaret(first.node, first.offset, false);
    }
    return false;
}

function ensureCaret() {
    const selection = window.getSelection();
    if (selection && selection.rangeCount && rootFor(selection.focusNode)) return true;
    return placeInitialCaret();
}

// ---- Movement ---------------------------------------------------

function restoreRange(range) {
    if (!range) return;
    const selection = window.getSelection();
    if (!selection) return;
    try {
        selection.removeAllRanges();
        selection.addRange(range);
    } catch {}
    scheduleOverlay();
}

function moveLine(direction, extend) {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return false;
    const rect = caretRect(selection);
    if (!rect) return false;
    const root = rootFor(selection.focusNode);
    if (!root) return false;

    if (null == goalX) goalX = rect.left;
    const lineHeight = Math.max(rect.height || 0, 12);
    const step = Math.max(lineHeight * 1.05, 14);
    const x = Math.max(1, Math.min(goalX + 0.5, window.innerWidth - 2));
    const edge = direction > 0 ? rect.bottom : rect.top;

    for (let i = 0; i < 5; i++) {
        const y = edge + direction * (2 + i * step);
        if (y < 0 || y > window.innerHeight) break;
        const point = placeAtPoint(x, y);
        // Stay inside the surface the caret is already in. Cross-surface
        // movement only happens below, on purpose, at the last line.
        if (!point || !root.contains(point.node)) continue;
        if (samePosition(point.node, point.offset, selection.focusNode, selection.focusOffset)) continue;
        const hit = caretRangeFromPoint(x, y)?.getBoundingClientRect();
        if (!hit || !hit.height) continue;
        if (direction > 0 && hit.top <= rect.top + 1) continue;
        if (direction < 0 && hit.bottom >= rect.bottom - 1) continue;
        return setCaret(point.node, point.offset, extend);
    }

    // End of this root: continue in the next reading surface (stem →
    // explanation, or the next pane in DOM order).
    const roots = getRoots();
    const index = roots.indexOf(root);
    const nextRoot = roots[index + direction];
    if (!nextRoot) return false;
    const point = firstCaretInRoot(nextRoot, direction < 0);
    if (!point) return false;
    return setCaret(point.node, point.offset, extend);
}

function movePage(direction, extend) {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return false;
    const rect = caretRect(selection);
    if (!rect) return false;
    const root = rootFor(selection.focusNode);
    if (!root) return false;
    const scroller = scrollParentFor(root);
    const height = (scroller ? scroller.clientHeight : window.innerHeight) * 0.8;
    const x = Math.max(1, Math.min((null == goalX ? rect.left : goalX) + 0.5, window.innerWidth - 2));
    const point = placeAtPoint(x, rect.top + direction * height);
    if (point && root.contains(point.node)) return setCaret(point.node, point.offset, extend);

    const roots = getRoots();
    const index = roots.indexOf(root);
    const nextRoot = roots[index + direction];
    if (!nextRoot) return false;
    const edge = firstCaretInRoot(nextRoot, direction < 0);
    return edge ? setCaret(edge.node, edge.offset, extend) : false;
}

function moveToEdge(selection, toEnd, extend) {
    const root = rootFor(selection.focusNode);
    if (!root) return false;
    const point = firstCaretInRoot(root, toEnd);
    return point ? setCaret(point.node, point.offset, extend) : false;
}

function moveVertical(direction, extend) {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return false;
    const popped = moveLine(direction, extend);
    if (!popped) return false;
    ensureCaretVisible();
    markMoving();
    return true;
}

// ---- Overlay ----------------------------------------------------

function ensureCaretEl() {
    if (caretEl && caretEl.isConnected) return caretEl;
    if (!document.body) return null;
    caretEl = document.createElement("div");
    caretEl.className = "mm-keyboard-caret";
    caretEl.setAttribute("aria-hidden", "true");
    // Critical geometry/colour is inline so a stale cached stylesheet (or a
    // theme override) can never make the caret zero-width or transparent.
    const style = caretEl.style;
    style.position = "fixed";
    // Slim text-like bar: no glow, just a soft rounded cap.
    style.width = "2px";
    style.minWidth = "2px";
    style.borderRadius = "1px";
    style.backgroundColor = "var(--content-bold, #a6530d)";
    style.boxShadow = "none";
    style.pointerEvents = "none";
    // The session/reader UI is a full-screen portal at z-9998/9999, so the
    // caret must clear that to sit over the body text at all. It stays below
    // the note editor (10020) and the update/about overlays. Anything that
    // still covers its point (top/bottom bars, modals) is handled by
    // caretIsCovered, which hides it rather than letting it float on top.
    style.zIndex = "10000";
    // Hidden with `display`, not `opacity`. WebKitGTK can leave an
    // opacity-animated fixed overlay composited at 0 and never repaint it;
    // a display flip forces a real layout/paint on every engine.
    style.display = "none";
    style.margin = "0";
    style.padding = "0";
    document.body.appendChild(caretEl);
    return caretEl;
}

function scheduleOverlay() {
    if (overlayFrame) return;
    overlayFrame = window.requestAnimationFrame(() => {
        overlayFrame = 0;
        updateOverlay();
    });
}

function applyCaretColor(el) {
    if (!el) return;
    const palette = cachedPrefs().multicolor ? CARET_COLORS : [ CARET_COLORS[0] ];
    el.style.backgroundColor = palette[caretColorIndex % palette.length];
}

function showOverlay(el) {
    el.classList.add("is-visible");
    // Blink with `display`, never `opacity`: an animated opacity on a fixed
    // overlay stuck at 0 on WebKitGTK and made the caret disappear. A display
    // flip is a real layout change and repaints reliably on every engine.
    applyCaretColor(el);
    el.style.display = blinkOn ? "block" : "none";
}

function startBlink() {
    if (blinkTimer) return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    blinkTimer = window.setInterval(() => {
        // Holding Shift while extending/highlighting keeps the caret solid —
        // a blinking caret during a selection gesture is distracting.
        if (shiftHeld || keyboardSelecting) {
            blinkOn = true;
            if (caretEl && caretEl.classList.contains("is-visible")) {
                caretEl.style.display = "block";
                applyCaretColor(caretEl);
            }
            return;
        }
        blinkOn = !blinkOn;
        if (caretEl && caretEl.classList.contains("is-visible")) {
            if (blinkOn && cachedPrefs().multicolor) caretColorIndex = (caretColorIndex + 1) % CARET_COLORS.length;
            caretEl.style.display = blinkOn ? "block" : "none";
            if (blinkOn) applyCaretColor(caretEl);
        }
    }, 540);
}

function updateOverlay() {
    const el = ensureCaretEl();
    if (!el) return;
    const bail = reason => {
        el.dataset.mmCaretReason = reason;
        el.style.display = "none";
        el.classList.remove("is-visible", "is-moving");
    };
    if (!isEnabled()) return bail("disabled");
    // The editor draws its own (blinking) caret. Painting ours on top while it
    // is focused shows two carets, one of them in the multicolor palette.
    if (editingSurfaceHasFocus()) return bail("editing-surface");
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return bail("no-selection");
    const root = rootFor(selection.focusNode);
    if (!root) return bail("no-root");
    // Position at the caret (focus) end: works whether the selection is
    // collapsed (blinking cursor) or extended (show where Shift stopped).
    const rect = caretRect(selection);
    if (!rect) return bail("no-rect");
    if (rect.bottom <= 0 || rect.top >= window.innerHeight || rect.right <= 0 || rect.left >= window.innerWidth) {
        return bail("offscreen");
    }
    // A dialog/backdrop above the content owns the screen; never draw the
    // caret through it.
    if (caretIsCovered(root, rect)) return bail("covered");
    el.dataset.mmCaretReason = "visible";
    const lineHeight = rect.height || 16;
    const inset = Math.min(3, Math.max(1, Math.round(lineHeight * 0.12)));
    el.style.left = `${Math.round(rect.left) - 1}px`;
    el.style.top = `${Math.round(rect.top) + inset}px`;
    el.style.height = `${Math.max(10, Math.round(lineHeight) - inset * 2)}px`;
    showOverlay(el);
}

function hideOverlay() {
    if (!caretEl) return;
    caretEl.style.display = "none";
    caretEl.classList.remove("is-visible");
}

function markMoving() {
    const el = ensureCaretEl();
    if (!el) return;
    // Any movement resurrects the caret at full opacity immediately; the
    // blink restarts from its visible phase rather than waiting up to 540ms.
    blinkOn = true;
    if (el.classList.contains("is-visible")) {
        applyCaretColor(el);
        el.style.display = "block";
    }
    el.classList.add("is-moving");
    window.clearTimeout(movingTimer);
    movingTimer = window.setTimeout(() => {
        if (caretEl) caretEl.classList.remove("is-moving");
    }, 480);
}

function ensureCaretVisible() {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return;
    const rect = selectionRect(selection);
    const node = nodeElement(selection.focusNode);
    if (!rect || !node) return;
    const scroller = scrollParentFor(node);
    if (scroller) {
        const box = scroller.getBoundingClientRect();
        const margin = Math.min(64, Math.max(16, box.height * 0.18));
        if (rect.top < box.top + margin) {
            scroller.scrollTop -= box.top + margin - rect.top;
        } else if (rect.bottom > box.bottom - margin) {
            scroller.scrollTop += rect.bottom - (box.bottom - margin);
        }
    } else {
        const margin = Math.min(72, Math.max(24, window.innerHeight * 0.12));
        if (rect.top < margin) {
            window.scrollBy(0, rect.top - margin);
        } else if (rect.bottom > window.innerHeight - margin) {
            window.scrollBy(0, rect.bottom - (window.innerHeight - margin));
        }
    }
    scheduleOverlay();
}

// ---- Highlight request ------------------------------------------

function autoHighlightEnabled() {
    try {
        if (readQuizSettings().autoHighlight) return true;
        const reader = JSON.parse(window.localStorage.getItem(LS_KEYS.READER_SETTINGS) || "{}");
        return !!(reader && reader.autoHighlight);
    } catch {
        return false;
    }
}

function cancelHighlightRestore() {
    restoreGeneration += 1;
}

// Re-apply the restore a few frames later: the screens clear the selection and
// rebuild marks asynchronously, so a single early restore can land in a text
// node that is about to be replaced. Key/pointer input aborts the retries.
function beginHighlightRestore(root, textOffset, savedNode, savedOffset) {
    const generation = ++restoreGeneration;
    const attempt = step => {
        if (generation !== restoreGeneration || !isEnabled()) return;
        const selection = window.getSelection();
        if (selection && !selection.isCollapsed && selection.rangeCount && rootFor(selection.focusNode)) return;
        const point = root && root.isConnected ? pointAtTextOffset(root, textOffset) : null;
        if (point) setCaret(point.node, point.offset, false);
        else if (savedNode && savedNode.isConnected && rootFor(savedNode)) {
            setCaret(savedNode, clampOffset(savedNode, savedOffset), false);
        }
        if (step < 3) window.setTimeout(() => attempt(step + 1), step === 0 ? 70 : 140);
    };
    requestAnimationFrame(() => requestAnimationFrame(() => attempt(0)));
}

function highlightMarkAtCaret() {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return null;
    const node = selection.focusNode;
    const el = node && (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement);
    return el?.closest?.("mark[data-highlight], .highlighted-text") || null;
}

// "Select to highlight" is scoped to selections made by the caret keys: a
// mouse selection already has the screens' own toolbar / autoHighlight flow.
// The highlight fires on Shift keyup — i.e. when the user stops extending and
// releases the modifier — not on a timer while the selection is still moving.
function cancelSelectToHighlight() {
    keyboardSelecting = false;
}

function finishKeyboardSelection() {
    if (!keyboardSelecting) return;
    cancelSelectToHighlight();
    if (!isEnabled() || !cachedPrefs().selectToHighlight) return;
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed) return;
    const root = rootFor(selection.focusNode);
    if (!root) return;
    const rect = caretRect(selection);
    if (rect && rect.bottom > 0 && rect.top < window.innerHeight && caretIsCovered(root, rect)) return;
    requestHighlight();
}

function requestHighlight() {
    cancelSelectToHighlight();
    cancelHighlightRestore();
    keyboardSelecting = false;
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0).cloneRange();
    // Remember the document-order end as a character offset in the reading
    // root. Marks are rebuilt after highlighting, so node identity is not
    // reliable; the text offset is.
    const root = rootFor(range.endContainer);
    const savedTextOffset = root ? textOffsetOf(root, range.endContainer, range.endOffset) : null;
    const savedNode = range.endContainer;
    const savedOffset = range.endOffset;
    const detail = { handled: false };
    let attempts = 0;
    let autoTried = false;

    const finish = () => beginHighlightRestore(root, savedTextOffset, savedNode, savedOffset);

    // Every screen already listens to `selectionchange` and opens its toolbar
    // when the selection is non-empty, so a keyboard selection gets the
    // toolbar on its own after the screen's 100–150 ms debounce. Wait for the
    // real component, then ask it to apply the default colour.
    const tick = () => {
        const current = window.getSelection();
        if (!current || !current.rangeCount || current.isCollapsed) {
            finish();
            return;
        }
        if (document.querySelector(".highlighting-toolbar")) {
            window.dispatchEvent(new CustomEvent("mm:default-highlight", { detail }));
            if (detail.handled) finish();
            return;
        }
        if (!autoTried && autoHighlightEnabled()) {
            // Auto-highlight never opens the toolbar; it runs from the screens'
            // mouseup handler, which checks the live selection.
            autoTried = true;
            document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window }));
            window.setTimeout(finish, 120);
            return;
        }
        if (++attempts > 16) {
            finish();
            return;
        }
        window.setTimeout(tick, 40);
    };

    tick();
}

function requestHighlightRemoval() {
    cancelSelectToHighlight();
    cancelHighlightRestore();
    keyboardSelecting = false;
    const mark = highlightMarkAtCaret();
    if (!mark) return false;
    const selection = window.getSelection();
    const savedNode = selection?.focusNode || null;
    const savedOffset = selection?.focusOffset || 0;
    const root = rootFor(savedNode);
    const savedTextOffset = root ? textOffsetOf(root, savedNode, savedOffset) : null;
    mark.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
    beginHighlightRestore(root, savedTextOffset, savedNode, savedOffset);
    return true;
}

// ---- Key handling -----------------------------------------------

function hasOwnedWidgetFocus() {
    const active = document.activeElement;
    if (!active || active === document.body || active === document.documentElement) return false;
    if (typeof active.closest !== "function") return false;
    if (active.closest(WIDGET_SELECTOR)) return true;
    if (active.closest("[role='dialog'], [aria-modal='true']")) return true;
    return false;
}

// Only a real modal layer hides the caret. Overlapping chrome (sticky headers,
// floating toolbars, a scrollbar gutter) must not, because the caret can sit at
// the edge of a scroll pane and still be perfectly usable.
function caretIsCovered(root, rect) {
    if (!root) return true;
    // Probe the caret's own point: whatever is on top there decides. This
    // covers sticky top/bottom bars, modals and any other overlay without
    // hardcoding their z-index values. `elementFromPoint` (not
    // `elementsFromPoint`) is right — the latter also returns the content
    // *behind* a translucent backdrop, which would defeat the check.
    if (rect && typeof document.elementFromPoint === "function") {
        const x = Math.min(window.innerWidth - 1, Math.max(1, rect.left + 1));
        const y = Math.min(window.innerHeight - 1, Math.max(1, rect.top + Math.max(1, rect.height / 2)));
        const top = document.elementFromPoint(x, y);
        if (!top) return false;
        return !(top === root || root.contains(top) || top === caretEl);
    }
    // No hit-testing available: fall back to the dialog-layer check.
    for (const layer of document.querySelectorAll(MODAL_LAYER_SELECTOR)) {
        if (!isVisible(layer)) continue;
        if (layer === root || layer.contains(root) || root.contains(layer)) continue;
        return true;
    }
    return false;
}

function moveCaretCore(event) {
    const key = event.key;
    const shift = event.shiftKey;
    const ctrl = event.ctrlKey;
    const selection = window.getSelection();
    if (!selection) return;

    if (NAV_KEYS.has(key)) {
        if (!ensureCaret()) return;
        const current = window.getSelection();
        if (!current || !current.rangeCount) return;
        const rect = caretRect(current);
        const root = rootFor(current.focusNode);
        // While a keyboard selection is being extended, an arrow key must never
        // fall through to the screen's question navigation (that is what
        // dropped the selection and jumped to the start of the question).
        const ownKeys = () => {
            event.preventDefault();
            event.stopImmediatePropagation();
        };
        if (!root) return;
        if (!rect) {
            if (shift) ownKeys();
            return;
        }
        const onScreen = rect.bottom > 0 && rect.top < window.innerHeight;
        if (onScreen && caretIsCovered(root, rect)) {
            if (shift) ownKeys();
            return;
        }

        event.preventDefault();
        event.stopImmediatePropagation();

        if (key !== "ArrowLeft" && key !== "ArrowRight") clearMediaTarget();

        if (!shift && !current.isCollapsed) {
            const toStart = key === "ArrowLeft" || key === "ArrowUp" || key === "Home" || key === "PageUp";
            collapseSelection(current, toStart);
            goalX = null;
            markMoving();
            return;
        }

        if (key === "ArrowLeft" || key === "ArrowRight") {
            goalX = null;
            // With "Highlight full words" on, plain arrows already move by
            // word — no Ctrl needed. Ctrl always forces word granularity.
            const granularity = readHighlightFullWords() || ctrl ? "word" : "character";
            if (moveGranularity(granularity, key === "ArrowLeft" ? -1 : 1, shift)) {
                ensureCaretVisible();
                markMoving();
            }
            return;
        }

        if (key === "ArrowUp" || key === "ArrowDown") {
            if (ctrl) {
                if (moveGranularity("paragraph", key === "ArrowUp" ? -1 : 1, shift)) {
                    goalX = null;
                    ensureCaretVisible();
                    markMoving();
                }
                return;
            }
            moveVertical(key === "ArrowUp" ? -1 : 1, shift);
            return;
        }

        if (key === "Home" || key === "End") {
            goalX = null;
            if (ctrl) {
                moveToEdge(current, key === "End", shift);
            } else {
                moveGranularity("lineboundary", key === "Home" ? -1 : 1, shift);
            }
            ensureCaretVisible();
            markMoving();
            return;
        }

        if (key === "PageUp" || key === "PageDown") {
            movePage(key === "PageUp" ? -1 : 1, shift);
            ensureCaretVisible();
            markMoving();
        }
    }
}

// Tracks whether the current selection is being extended by caret keys, so
// Shift keyup can apply "select to highlight" exactly once per gesture.
function moveCaret(event) {
    moveCaretCore(event);
    if (!event.defaultPrevented) return;
    if (!event.shiftKey) syncMediaTarget();
    cancelSelectToHighlight();
    const selection = window.getSelection();
    if (event.shiftKey && selection && selection.rangeCount && !selection.isCollapsed && rootFor(selection.focusNode)) {
        keyboardSelecting = true;
    }
}

function moveGranularity(granularity, direction, extend) {
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount) return false;
    const originRoot = rootFor(selection.focusNode);
    if (!originRoot) return false;
    const before = selection.getRangeAt(0).cloneRange();
    if (!extend) {
        selection.collapse(selection.focusNode, selection.focusOffset);
        anchor = { node: selection.focusNode, offset: selection.focusOffset };
    } else if (!anchor) {
        anchor = { node: selection.anchorNode, offset: selection.anchorOffset };
    }
    try {
        if (granularity === "word") {
            const target = nextWordCaret(originRoot, direction);
            if (!target) return false;
            setCaret(target.node, target.offset, extend);
        } else {
            selection.modify(extend ? "extend" : "move", direction < 0 ? "backward" : "forward", granularity);
        }
    } catch {
        restoreRange(extend ? before : null);
        return false;
    }
    // Word/character movement that leaves the surface is reverted: the caret
    // belongs to one pane at a time (line movement is the only cross-pane
    // path, and it is explicit).
    if (!originRoot.contains(selection.focusNode)) {
        if (extend) {
            restoreRange(before);
        } else {
            const collapsed = document.createRange();
            collapsed.setStart(before.startContainer, before.startOffset);
            collapsed.collapse(true);
            restoreRange(collapsed);
            anchor = { node: before.startContainer, offset: before.startOffset };
        }
        return false;
    }
    if (!extend) anchor = { node: selection.focusNode, offset: selection.focusOffset };
    scheduleOverlay();
    return true;
}

function onKeyDown(event) {
    if (!isEnabled()) return;
    if (event.key === "Shift") shiftHeld = true;
    cancelHighlightRestore();
    if (event.defaultPrevented || event.isComposing) return;
    if (event.altKey || event.metaKey) return;
    if (isTypingTarget(event.target) || hasOwnedWidgetFocus()) return;

    if (event.key === "Enter") {
        const media = mediaElementAtSelection();
        if (media) {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (mediaTarget !== media) {
                clearMediaTarget();
                mediaTarget = media;
            }
            activateMediaTarget();
            return;
        }
        const selection = window.getSelection();
        if (!selection || !selection.rangeCount || selection.isCollapsed) return;
        const root = rootFor(selection.focusNode);
        if (!root) return;
        const rect = caretRect(selection);
        const onScreen = rect && rect.bottom > 0 && rect.top < window.innerHeight;
        if (rect && onScreen && caretIsCovered(root, rect)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        cancelSelectToHighlight();
        keyboardSelecting = false;
        requestHighlight();
        return;
    }

    if (event.key === "Escape") {
        clearMediaTarget();
        cancelSelectToHighlight();
        keyboardSelecting = false;
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0 || selection.isCollapsed || !rootFor(selection.focusNode)) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        collapseSelection(selection, false);
        markMoving();
        return;
    }

    if ((event.key === "Backspace" || event.key === "Delete") && !event.ctrlKey && !event.shiftKey) {
        const selection = window.getSelection();
        if (selection && selection.isCollapsed && rootFor(selection.focusNode) && highlightMarkAtCaret()) {
            event.preventDefault();
            event.stopImmediatePropagation();
            requestHighlightRemoval();
            return;
        }
    }

    if (NAV_KEYS.has(event.key)) moveCaret(event);
}

// Releasing Shift is the commit gesture for "select to highlight". Listening
// in capture keeps it ahead of the screens' bubble handlers; the event is not
// prevented or stopped, so nothing else loses its keyup.
function onKeyUp(event) {
    if (!isEnabled() || event.key !== "Shift") return;
    shiftHeld = false;
    blinkOn = true;
    if (caretEl && caretEl.classList.contains("is-visible")) caretEl.style.display = "block";
    if (!keyboardSelecting) return;
    if (isTypingTarget(event.target) || hasOwnedWidgetFocus()) return;
    finishKeyboardSelection();
}

// ---- Lifecycle --------------------------------------------------

let tracking = false;
let booted = false;

function schedulePlacement(delay) {
    window.clearTimeout(placementTimer);
    placementTimer = window.setTimeout(() => {
        if (!isEnabled() || editingSurfaceHasFocus()) {
            hideOverlay();
            return;
        }
        const selection = window.getSelection();
        if (!selection || !selection.rangeCount || !rootFor(selection.focusNode)) {
            placeInitialCaret();
        }
        scheduleOverlay();
    }, delay == null ? 180 : delay);
}

function syncFromPointer() {
    cancelSelectToHighlight();
    cancelHighlightRestore();
    keyboardSelecting = false;
    // A click starts a new gesture: the sticky goal column and the extend
    // anchor from the previous keyboard run must never leak into it.
    goalX = null;
    const selection = window.getSelection();
    if (!selection || !selection.rangeCount || !rootFor(selection.focusNode)) return;
    anchor = selection.isCollapsed
        ? { node: selection.focusNode, offset: selection.focusOffset }
        : { node: selection.anchorNode, offset: selection.anchorOffset };
    scheduleOverlay();
}

function onSelectionChange() {
    if (!isEnabled()) return;
    const selection = window.getSelection();
    // A collapsed selection is the caret itself: keep the extend anchor on it
    // so Shift+Arrow after a mouse click or a screen change extends from where
    // the caret actually is. goalX is left alone — vertical movement sets it.
    if (selection && selection.rangeCount && selection.isCollapsed) {
        cancelSelectToHighlight();
        keyboardSelecting = false;
        if (rootFor(selection.focusNode)) {
            anchor = { node: selection.focusNode, offset: selection.focusOffset };
        }
    }
    scheduleOverlay();
}

function onMutation() {
    if (!isEnabled()) return;
    window.clearTimeout(mutationTimer);
    mutationTimer = window.setTimeout(() => {
        if (pointerDown) return;
        if (editingSurfaceHasFocus()) {
            hideOverlay();
            return;
        }
        const selection = window.getSelection();
        const inside = selection && selection.rangeCount && rootFor(selection.focusNode);
        // A screen change or a re-render detaches the caret's node, which makes
        // `rootFor` fail. Only then is a full content-root scan worth doing.
        if (!inside) schedulePlacement(0);
        else scheduleOverlay();
    }, 180);
}

function clearTimers() {
    window.clearTimeout(movingTimer);
    movingTimer = 0;
    window.clearTimeout(mutationTimer);
    mutationTimer = 0;
    window.clearTimeout(placementTimer);
    placementTimer = 0;
    if (overlayFrame) {
        window.cancelAnimationFrame(overlayFrame);
        overlayFrame = 0;
    }
}

function stopBlink() {
    if (blinkTimer) {
        window.clearInterval(blinkTimer);
        blinkTimer = 0;
    }
    blinkOn = true;
}

function clearTransientState() {
    pointerDown = false;
    shiftHeld = false;
    keyboardSelecting = false;
    cancelSelectToHighlight();
    cancelHighlightRestore();
    goalX = null;
    anchor = null;
}

function removeCaretEl() {
    if (caretEl) {
        try { caretEl.remove(); } catch {}
        caretEl = null;
    }
}

function onPointerDown() {
    clearMediaTarget();
    pointerDown = true;
    shiftHeld = false;
    cancelSelectToHighlight();
    cancelHighlightRestore();
    keyboardSelecting = false;
}

function onPointerUp() {
    pointerDown = false;
    syncFromPointer();
}

function onPointerCancel() {
    pointerDown = false;
}

function onMouseUp() {
    pointerDown = false;
    syncFromPointer();
}

function onWindowBlur() {
    pointerDown = false;
    // The Shift keyup never arrives once the window loses focus mid-gesture.
    // Reset it here so the caret cannot stay solid / "selecting" forever, and
    // drop the pending select-to-highlight before it can fire on a stale
    // selection.
    shiftHeld = false;
    cancelSelectToHighlight();
    keyboardSelecting = false;
    // Do not hide on blur: WebKitGTK/Tauri reports spurious blurs and
    // DevTools focus also blurs the webview. visibilitychange covers the
    // real "tab hidden" case; a stale caret is harmless and the next
    // selection/scroll/focus event repaints it.
}

function onWindowFocus() {
    if (isEnabled()) schedulePlacement(0);
    else hideOverlay();
}

function onVisibilityChange() {
    if (document.hidden) hideOverlay();
    else if (isEnabled()) schedulePlacement(0);
}

function onStorage(event) {
    if (event.key !== PREF_STORE_KEY) return;
    invalidatePrefCache();
    shiftHeld = false;
    cancelSelectToHighlight();
    cancelHighlightRestore();
    keyboardSelecting = false;
    if (isEnabled()) startTracking();
    else disableKeyboardCaret();
}

function onPrefChanged() {
    invalidatePrefCache();
    shiftHeld = false;
    cancelSelectToHighlight();
    cancelHighlightRestore();
    keyboardSelecting = false;
    if (isEnabled()) startTracking();
    else disableKeyboardCaret();
}

function stopTracking() {
    if (!tracking) {
        hideOverlay();
        clearMediaTarget();
        clearTimers();
        stopBlink();
        return;
    }
    tracking = false;
    if (observer) {
        try { observer.disconnect(); } catch {}
        observer = null;
    }
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("keyup", onKeyUp, true);
    document.removeEventListener("selectionchange", onSelectionChange);
    document.removeEventListener("scroll", scheduleOverlay, true);
    window.removeEventListener("resize", scheduleOverlay);
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("pointerup", onPointerUp, true);
    document.removeEventListener("pointercancel", onPointerCancel, true);
    document.removeEventListener("mouseup", onMouseUp, true);
    window.removeEventListener("blur", onWindowBlur);
    clearMediaTarget();
    clearTransientState();
    clearTimers();
    stopBlink();
    hideOverlay();
}

function startTracking() {
    if (!started || !booted) return;
    if (!isEnabled()) {
        disableKeyboardCaret();
        return;
    }
    if (tracking) {
        schedulePlacement(0);
        return;
    }
    tracking = true;
    ensureCaretEl();
    startBlink();
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    document.addEventListener("selectionchange", onSelectionChange);
    document.addEventListener("scroll", scheduleOverlay, true);
    window.addEventListener("resize", scheduleOverlay);
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointerup", onPointerUp, true);
    document.addEventListener("pointercancel", onPointerCancel, true);
    document.addEventListener("mouseup", onMouseUp, true);
    window.addEventListener("blur", onWindowBlur);
    if (document.body && typeof MutationObserver === "function") {
        observer = new MutationObserver(onMutation);
        observer.observe(document.body, { childList: true, subtree: true });
    }
    schedulePlacement(0);
}

function boot() {
    if (booted || typeof document === "undefined") return;
    booted = true;
    window.addEventListener("focus", onWindowFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("storage", onStorage);
    window.addEventListener("mm-keyboard-caret-changed", onPrefChanged);
    if (isEnabled()) startTracking();
}

function onDomContentLoaded() {
    document.removeEventListener("DOMContentLoaded", onDomContentLoaded);
    if (!started || booted) return;
    boot();
}

// After submitting an answer the quiz screen focuses the explanation. Put the
// caret at the start of the first paragraph of the first visible explanation
// root (document order), falling back to its first non-empty text node.
export function focusCaretOnExplanation() {
    if (!isEnabled() || typeof document === "undefined" || textEditorHasFocus()) return false;
    const roots = getRoots().filter(root =>
        /explanation/i.test(root.className || "") || !!root.closest("[class*='explanation']"));
    for (const root of roots) {
        if (!visibleBox(root)) continue;
        const para = Array.from(root.querySelectorAll("p, li")).find(isVisible) || root;
        const first = firstCaretInRoot(para, false);
        if (first) {
            setCaret(first.node, first.offset, false);
            anchor = { node: first.node, offset: first.offset };
            goalX = null;
            ensureCaretVisible();
            markMoving();
            return true;
        }
    }
    return false;
}

// Submit re-renders the screen, so the explanation is not in the DOM yet when
// the event fires. Retry across a few frames until its roots exist.
function scheduleExplanationFocus() {
    const generation = restoreGeneration;
    let attempts = 0;
    const tick = () => {
        if (generation !== restoreGeneration) return;
        if (focusCaretOnExplanation()) return;
        // The explanation can arrive late (async content), so keep trying for
        // a few seconds instead of half a second.
        if (++attempts < 30) window.setTimeout(tick, 100);
    };
    window.setTimeout(tick, 60);
}

export function initKeyboardCaret() {
    if (started || typeof window === "undefined" || typeof document === "undefined") return;
    started = true;
    if (document.body) boot();
    else document.addEventListener("DOMContentLoaded", onDomContentLoaded, { once: true });
    window.addEventListener("mm:focus-caret-on-explanation", scheduleExplanationFocus);
}

export function disableKeyboardCaret() {
    if (!started) return;
    restoreGeneration += 1;
    stopTracking();
}

export function destroyKeyboardCaret() {
    if (typeof window === "undefined" || typeof document === "undefined") {
        started = false;
        booted = false;
        tracking = false;
        return;
    }
    if (!started && !booted && !tracking) return;
    document.removeEventListener("DOMContentLoaded", onDomContentLoaded);
    window.removeEventListener("mm:focus-caret-on-explanation", scheduleExplanationFocus);
    if (booted) {
        window.removeEventListener("focus", onWindowFocus);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        window.removeEventListener("storage", onStorage);
        window.removeEventListener("mm-keyboard-caret-changed", onPrefChanged);
    }
    stopTracking();
    removeCaretEl();
    prefCache = null;
    restoreGeneration += 1;
    started = false;
    booted = false;
    tracking = false;
}
