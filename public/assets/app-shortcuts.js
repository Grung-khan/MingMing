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
    [ "S", "Open / close reader settings (article, study and drug reference)" ]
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

// Desktop-only: a physical keyboard back key is meaningless on a phone.
// The section is declared here and filtered out on mobile by
// visibleShortcutSections(), so the reference and the installed listener
// agree on the same platform gate.
//
// Alt+← is deliberately NOT a back key: the quiz session already uses it for
// the previous question. Backspace is the shared back key, and the reader also
// accepts Q (it binds nothing else to Q; the quiz uses Q to leave the session).
export const NAVIGATION_SHORTCUTS = [
    [ "Backspace", "Go back (desktop builds)" ],
    [ "Q", "Go back in the reader (desktop builds)" ]
];

export const SHORTCUT_SECTIONS = [
    { title: "Quiz session", items: QUIZ_SHORTCUTS },
    { title: "Reader & Drug Reference", items: READER_SHORTCUTS },
    { title: "Keyboard cursor", items: KEYBOARD_CURSOR_SHORTCUTS },
    { title: "Navigation", items: NAVIGATION_SHORTCUTS, desktopOnly: !0 }
];

// Mobile runtimes: Android/iOS WebViews and iPadOS "desktop" user agents.
// `nav` is injectable so the gate is testable without a browser.
export function isMobileRuntime(nav = typeof navigator !== "undefined" ? navigator : null) {
    if (!nav) return !1;
    const ua = String(nav.userAgent || "");
    if (/Android|iPhone|iPad|iPod|Windows Phone|Mobile/i.test(ua)) return !0;
    // iPadOS 13+ reports a Mac desktop UA; the touch points give it away.
    return "MacIntel" === nav.platform && Number(nav.maxTouchPoints) > 1;
}

export function isDesktopShortcutPlatform(nav) {
    return !isMobileRuntime(nav);
}

export function visibleShortcutSections(desktop = isDesktopShortcutPlatform()) {
    return SHORTCUT_SECTIONS.filter(section => desktop || !section.desktopOnly);
}

// Desktop back shortcut. Surfaces subscribe with onAppBack(); the handler
// returns true when it navigated back, which marks the key event as handled so
// the session's plain-arrow navigation does not also run.
//
// Subscribers form a stack: the app shell is always at the bottom, and a
// session/reader that mounts later sits on top. A back press is offered to the
// newest surface first and stops at the first handler that returns true, so
// exactly one action runs. An already-handled event skips the rest.
export const APP_BACK_EVENT = "mm:app-back";

const backHandlers = [];

function runBackHandlers(event) {
    for (let i = backHandlers.length - 1; i >= 0; i--) {
        if (event.defaultPrevented) return;
        if (backHandlers[i](event) === !0) {
            event.preventDefault();
            return;
        }
    }
}

export function dispatchAppBack(detail) {
    if (typeof window === "undefined") return !1;
    const event = new CustomEvent(APP_BACK_EVENT, { cancelable: !0, detail });
    window.dispatchEvent(event);
    return event.defaultPrevented;
}

export function onAppBack(handler) {
    if (typeof window === "undefined" || typeof handler !== "function") return () => {};
    // One entry per subscription (same function twice = two entries), so the
    // returned unsubscribe removes exactly its own registration.
    const entry = event => handler(event);
    if (backHandlers.length === 0) window.addEventListener(APP_BACK_EVENT, runBackHandlers);
    backHandlers.push(entry);
    return () => {
        const index = backHandlers.indexOf(entry);
        if (index < 0) return;
        backHandlers.splice(index, 1);
        if (backHandlers.length === 0) window.removeEventListener(APP_BACK_EVENT, runBackHandlers);
    };
}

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

// Backspace/Delete on a highlight removes it (the keyboard cursor owns that
// key). That deletion outranks going back, so a back shortcut must stand down
// whenever it applies. Shared by the reader guard and its tests.
export const HIGHLIGHT_MARK_SELECTOR = "mark[data-highlight], .highlighted-text";

export function highlightDeletionAtSelection({ key, shiftKey = !1, selection, root, keyboardCaretEnabled = !0 } = {}) {
    if (!keyboardCaretEnabled || shiftKey) return !1;
    if ("Backspace" !== key && "Delete" !== key) return !1;
    if (!selection || !selection.rangeCount || !selection.isCollapsed) return !1;
    const node = selection.focusNode;
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    const mark = el && "function" == typeof el.closest ? el.closest(HIGHLIGHT_MARK_SELECTOR) : null;
    return !!mark && (!root || root.contains(mark));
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
// The same listener owns the desktop Backspace back key. Alt+← stays with the
// quiz session's previous-question shortcut and is never a back key here.
if (typeof window !== "undefined" && !window.__mmAppShortcutsInstalled) {
    window.__mmAppShortcutsInstalled = !0;
    window.addEventListener("keydown", event => {
        if (event.defaultPrevented || event.repeat) return;
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        if (isTypingTarget(event.target)) return;
        if ("Backspace" === event.key) {
            if (!isDesktopShortcutPlatform()) return;
            // The detail lets the reader guard give highlight deletion priority.
            if (dispatchAppBack({ key: event.key, shiftKey: !!event.shiftKey })) {
                event.preventDefault();
                event.stopImmediatePropagation?.();
            }
            return;
        }
        if (event.key === "s" || event.key === "S") dispatchOpenSettings();
    });
}
