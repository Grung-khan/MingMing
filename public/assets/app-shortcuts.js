// ----------------------------------------------------------------
// app-shortcuts.js — shared keyboard shortcuts for quiz and reader surfaces
// ----------------------------------------------------------------
// The registry below is the single vocabulary used by the Preferences
// "Keyboard shortcuts" card. The helpers are imported by the session screens
// and readers so the displayed shortcuts and the implemented ones cannot drift.
// ----------------------------------------------------------------

export const QUIZ_SHORTCUTS = [
    [ "A – L", "Select answer choice A–L (or 1–9)" ],
    [ "Enter", "Submit the selected answer" ],
    [ "S", "Open / close session settings" ],
    [ "P", "Pause / resume the timer" ],
    [ "G, then no. + Enter", "Jump to a question by its navigation-bar number" ],
    [ "← / →", "Previous / next question" ],
    [ "M", "Mark / unmark the current question" ],
    [ "Q", "Leave the session view (Home; session stays saved)" ]
];

export const READER_SHORTCUTS = [
    [ "S", "Open / close reader settings (article, AMBOSS and Lexi)" ]
];

export const KEYBOARD_CURSOR_SHORTCUTS = [
    [ "Arrows", "Character / line (word with Highlight full words)" ],
    [ "Shift + Arrows", "Select" ],
    [ "Ctrl + ←/→", "Word (always)" ],
    [ "Ctrl + ↑/↓", "Paragraph" ],
    [ "Home / End", "Line start / end" ],
    [ "Enter", "Highlight selection" ],
    [ "Backspace / Delete", "Remove highlight under cursor" ],
    [ "Esc", "Clear selection" ],
    [ "Alt + ←/→", "Previous / next question" ]
];

export const SHORTCUT_SECTIONS = [
    { title: "Quiz session", items: QUIZ_SHORTCUTS },
    { title: "Reader & Lexi", items: READER_SHORTCUTS },
    { title: "Keyboard cursor", items: KEYBOARD_CURSOR_SHORTCUTS }
];

// Ignore shortcuts while typing in a field or an editable content region.
// Canonical definition: keyboard-caret.js imports this one. On a real Element
// the whole ancestor chain is checked, so a span inside a contenteditable div
// counts; non-Element shapes (plain objects in tests/embeds) fall back to the
// tag/type checks below.
export function isTypingTarget(target) {
    if (!target) return !1;
    if (typeof Element !== "undefined" && target instanceof Element && typeof target.closest === "function") {
        return !!target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false'])");
    }
    if (target.isContentEditable) return !0;
    const tag = target.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT") return !0;
    if (tag === "INPUT") {
        const type = (target.type || "").toLowerCase();
        return [ "text", "search", "email", "password", "url", "tel", "number" ].includes(type);
    }
    return !1;
}

// A–L (letters) or 1–9 (digits) map to answer positions 0…11.
export function answerIndexForKey(key) {
    if (typeof key !== "string" || key.length !== 1) return -1;
    const upper = key.toUpperCase();
    const letter = "ABCDEFGHIJKL".indexOf(upper);
    if (letter >= 0) return letter;
    const digit = "123456789".indexOf(key);
    return digit;
}

// Every screen listens for this event and opens its own settings surface.
export const OPEN_SETTINGS_EVENT = "mm:open-app-settings";

export function dispatchOpenSettings() {
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT));
}

// Plain listener factory — callers use it inside useEffect and return it as
// the cleanup function. Keeps this module free of a React dependency.
export function onOpenSettings(handler) {
    if (typeof window === "undefined") return () => {};
    const listener = () => handler();
    window.addEventListener(OPEN_SETTINGS_EVENT, listener);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, listener);
}

// Small non-React hint for the "G then number" jump. Styling lives in
// mm-ui-legacy.css (.mm-goto-hint) so the theme can style it; no inline
// var(--bg-primary) that the theme safety net would paint transparent.
export function showGoToHint(value) {
    if (typeof document === "undefined") return;
    let el = document.getElementById("mm-goto-hint");
    if (!el) {
        el = document.createElement("div");
        el.id = "mm-goto-hint";
        el.className = "mm-goto-hint";
        el.setAttribute("role", "status");
        el.setAttribute("aria-live", "polite");
        el.innerHTML = '<span class="mm-goto-hint__label">Go to question</span><span class="mm-goto-hint__value"></span><span class="mm-goto-hint__keys"></span>';
        document.body.appendChild(el);
    }
    const typed = String(value || "").replace(/[^0-9]/g, "");
    const valueEl = el.querySelector(".mm-goto-hint__value"), keysEl = el.querySelector(".mm-goto-hint__keys");
    if (valueEl) {
        valueEl.textContent = typed || "…";
        valueEl.classList.toggle("mm-goto-hint__value--empty", !typed);
    }
    if (keysEl) keysEl.textContent = typed ? "Enter to jump · Esc to cancel" : "Type a number · Enter to jump · Esc to cancel";
}

export function hideGoToHint() {
    if (typeof document !== "undefined") document.getElementById("mm-goto-hint")?.remove();
}

// Only one quiz screen is mounted at a time, so the "G then number" buffer can
// live here instead of adding React state to three minified session screens.
let pendingGoTo = null, goToTimer = null;
export function getGoToBuffer() {
    return pendingGoTo;
}
export function setGoToBuffer(value) {
    if (goToTimer) clearTimeout(goToTimer), goToTimer = null;
    pendingGoTo = value;
    if (value === null) hideGoToHint();
    else {
        showGoToHint(value);
        // Never let a half-typed "G" swallow the next keystrokes.
        goToTimer = setTimeout(() => {
            pendingGoTo = null, goToTimer = null, hideGoToHint();
        }, 3000);
    }
}

// One global S listener dispatches the event above. Surfaces do not need their
// own S handler; they only listen for the event and open their own settings.
if (typeof window !== "undefined" && !window.__mmAppShortcutsInstalled) {
    window.__mmAppShortcutsInstalled = !0;
    window.addEventListener("keydown", event => {
        if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
        if (isTypingTarget(event.target)) return;
        if (event.key === "s" || event.key === "S") dispatchOpenSettings();
    });
}
