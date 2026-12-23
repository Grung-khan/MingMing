// app-shortcuts.test.cjs — desktop back shortcut + inline shortcut reference.
// The module is pure ESM with no imports, so Node can load it directly; the
// global listener is exercised against a minimal window stand-in.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ASSETS = path.join(process.cwd(), "public", "assets");
const SETTINGS = path.join(ASSETS, "UserSettings.js");

// A fresh URL per import keeps module state (the installed listener) isolated.
const load = () => import(`${pathToFileURL(path.join(ASSETS, "app-shortcuts.js")).href}?t=${Math.random()}`);

if (typeof globalThis.CustomEvent === "undefined") {
    globalThis.CustomEvent = class CustomEvent {
        constructor(type, init = {}) {
            this.type = type;
            this.cancelable = init.cancelable === true;
            this.detail = init.detail;
            this.defaultPrevented = false;
        }
        preventDefault() {
            if (this.cancelable) this.defaultPrevented = true;
        }
    };
}

function installFakeWindow() {
    const listeners = new Map();
    globalThis.window = {
        __mmAppShortcutsInstalled: false,
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, new Set());
            listeners.get(type).add(fn);
        },
        removeEventListener(type, fn) {
            listeners.get(type)?.delete(fn);
        },
        dispatchEvent(event) {
            for (const fn of [ ...(listeners.get(event.type) || []) ]) fn(event);
            return !event.defaultPrevented;
        }
    };
    return globalThis.window;
}

function keydown(overrides = {}) {
    return {
        type: "keydown",
        key: "",
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        repeat: false,
        defaultPrevented: false,
        stopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopImmediatePropagation() { this.stopped = true; },
        ...overrides
    };
}

test("desktop back shortcut is declared with its binding and action", async () => {
    const { SHORTCUT_SECTIONS, NAVIGATION_SHORTCUTS } = await load();
    const section = SHORTCUT_SECTIONS.find(s => s.title === "Navigation");
    assert.ok(section, "Navigation section must exist");
    assert.equal(section.desktopOnly, true, "the section is desktop-only");
    assert.equal(section.items, NAVIGATION_SHORTCUTS);
    assert.deepEqual(NAVIGATION_SHORTCUTS[0], [ "Backspace", "Go back (desktop builds)" ]);
    assert.ok(NAVIGATION_SHORTCUTS.some(([key, action]) => key === "Q" && /reader/i.test(action)), "Q is a reader back key");
    assert.ok(!NAVIGATION_SHORTCUTS.some(([key]) => /Alt|←|ArrowLeft/.test(key)), "Alt+Left is NOT a back key: the quiz uses it for the previous question");
});

test("navigation shortcuts are absent on mobile", async () => {
    const { visibleShortcutSections, isDesktopShortcutPlatform } = await load();
    const desktop = visibleShortcutSections(true);
    const mobile = visibleShortcutSections(false);
    assert.ok(desktop.some(s => s.title === "Navigation"), "desktop lists Navigation");
    assert.ok(!mobile.some(s => s.title === "Navigation"), "mobile hides Navigation");
    assert.equal(mobile.length, desktop.length - 1);
    assert.equal(isDesktopShortcutPlatform({ userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8)" }), false);
    assert.equal(isDesktopShortcutPlatform({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" }), false);
    assert.equal(isDesktopShortcutPlatform({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)", platform: "MacIntel", maxTouchPoints: 5 }), false, "iPadOS desktop UA");
    assert.equal(isDesktopShortcutPlatform({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)" }), true);
    assert.equal(isDesktopShortcutPlatform({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" }), true);
});

test("Backspace dispatches the back event and marks the key handled", async () => {
    installFakeWindow();
    const mod = await load();
    let calls = 0;
    const off = mod.onAppBack(() => {
        calls++;
        return true;
    });
    const handled = keydown({ key: "Backspace" });
    globalThis.window.dispatchEvent(handled);
    assert.equal(calls, 1, "back handler ran once");
    assert.equal(handled.defaultPrevented, true, "handled back consumes the key");
    assert.equal(handled.stopped, true, "handled back stops anything else bound to the key");

    off();
    const unhandled = keydown({ key: "Backspace" });
    globalThis.window.dispatchEvent(unhandled);
    assert.equal(calls, 1, "unsubscribed handler is not called");
    assert.equal(unhandled.defaultPrevented, false, "nothing handled it");
});

test("Alt+Left is never a back key", async () => {
    installFakeWindow();
    const mod = await load();
    let back = 0, settings = 0;
    mod.onAppBack(() => {
        back++;
        return true;
    });
    mod.onOpenSettings(() => {
        settings++;
    });
    const event = keydown({ key: "ArrowLeft", altKey: true });
    globalThis.window.dispatchEvent(event);
    assert.equal(back, 0, "Alt+Left stays the quiz previous-question shortcut");
    assert.equal(settings, 0, "Alt+Left does not open settings either");
    assert.equal(event.defaultPrevented, false);
});

test("Backspace is ignored while typing in a field", async () => {
    installFakeWindow();
    const mod = await load();
    let calls = 0;
    mod.onAppBack(() => {
        calls++;
        return true;
    });
    const event = keydown({ key: "Backspace", target: { tagName: "INPUT", type: "text" } });
    globalThis.window.dispatchEvent(event);
    assert.equal(calls, 0);
    assert.equal(event.defaultPrevented, false);
});

test("Backspace with another modifier does not go back", async () => {
    installFakeWindow();
    const mod = await load();
    let calls = 0;
    mod.onAppBack(() => {
        calls++;
        return true;
    });
    for (const extra of [ { altKey: true }, { ctrlKey: true }, { metaKey: true } ]) {
        globalThis.window.dispatchEvent(keydown({ key: "Backspace", ...extra }));
    }
    assert.equal(calls, 0);
});

test("back handlers form a stack: the newest surface wins over the shell", async () => {
    installFakeWindow();
    const mod = await load();
    const calls = [];
    const offShell = mod.onAppBack(() => {
        calls.push("shell");
        return false;
    });
    const offSession = mod.onAppBack(() => {
        calls.push("session");
        return true;
    });

    const inSession = keydown({ key: "Backspace" });
    globalThis.window.dispatchEvent(inSession);
    assert.deepEqual(calls, [ "session" ], "the mounted session handles it; the shell does not also navigate");
    assert.equal(inSession.defaultPrevented, true, "one handler marks the key handled");

    offSession();
    calls.length = 0;
    const atRoot = keydown({ key: "Backspace" });
    globalThis.window.dispatchEvent(atRoot);
    assert.deepEqual(calls, [ "shell" ], "unsubscribed session is skipped; the shell is next");
    assert.equal(atRoot.defaultPrevented, false, "the shell reports unhandled at the root");
    offShell();
});

test("only one back action runs when several surfaces would handle it", async () => {
    installFakeWindow();
    const mod = await load();
    let older = 0;
    let newer = 0;
    mod.onAppBack(() => {
        older++;
        return true;
    });
    mod.onAppBack(() => {
        newer++;
        return true;
    });
    globalThis.window.dispatchEvent(keydown({ key: "Backspace" }));
    assert.equal(newer, 1, "the newest surface handled it");
    assert.equal(older, 0, "the older surface never also ran");
});

test("highlight deletion outranks going back only when it really applies", async () => {
    const { highlightDeletionAtSelection, HIGHLIGHT_MARK_SELECTOR } = await load();
    const mark = {
        closest(selector) {
            return selector === HIGHLIGHT_MARK_SELECTOR ? this : null;
        }
    };
    const root = { contains: node => node === mark };
    const textNode = { nodeType: 3, parentElement: mark };
    const caretInMark = { rangeCount: 1, isCollapsed: true, focusNode: textNode };
    const base = { selection: caretInMark, root, keyboardCaretEnabled: true };

    assert.equal(highlightDeletionAtSelection({ ...base, key: "Backspace" }), true, "Backspace on a highlight deletes it");
    assert.equal(highlightDeletionAtSelection({ ...base, key: "Delete" }), true, "Delete on a highlight deletes it");
    assert.equal(highlightDeletionAtSelection({ ...base, key: "Backspace", shiftKey: true }), false, "Shift+Backspace is not the deletion gesture");
    assert.equal(highlightDeletionAtSelection({ ...base, key: "q" }), false, "Q never deletes a highlight");
    assert.equal(highlightDeletionAtSelection({ ...base, key: "Backspace", keyboardCaretEnabled: false }), false, "without the keyboard cursor nothing deletes the highlight");
    assert.equal(highlightDeletionAtSelection({ ...base, key: "Backspace", selection: { ...caretInMark, isCollapsed: false } }), false, "a non-empty selection is not a highlight under the caret");
    assert.equal(highlightDeletionAtSelection({ ...base, key: "Backspace", root: { contains: () => false } }), false, "a mark outside the reader content does not win");
    assert.equal(highlightDeletionAtSelection({ ...base, key: "Backspace", selection: { rangeCount: 1, isCollapsed: true, focusNode: { nodeType: 3, parentElement: null } } }), false, "plain text has no highlight to delete");
    assert.equal(highlightDeletionAtSelection({ key: "Backspace" }), false, "no selection means no deletion");
});

test("a handler that prevents the event itself blocks older handlers", async () => {
    installFakeWindow();
    const mod = await load();
    let older = 0;
    mod.onAppBack(() => {
        older++;
        return true;
    });
    mod.onAppBack(event => {
        event.preventDefault();
        return false;
    });
    const event = new globalThis.CustomEvent(mod.APP_BACK_EVENT, { cancelable: true });
    globalThis.window.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    assert.equal(older, 0, "an already-handled event skips the rest of the stack");
});

test("the app shell subscribes back through its history hook", () => {
    const ui = fs.readFileSync(path.join(ASSETS, "ui-components.js"), "utf8");
    assert.match(ui, /import \{ onAppBack \} from "\.\/app-shortcuts\.js"/, "the shell imports the shared registry");
    assert.match(ui, /s\.useEffect\(\(\) => onAppBack\(h\), \[ h \]\)/, "the shell registers a back handler and returns the unsubscribe cleanup");
    // The handler is the history helper: go back only when there is history,
    // and report unhandled at the root so a newer surface could still run.
    const start = ui.indexOf("h = s.useCallback(() => {");
    assert.ok(start >= 0, "handleBackNavigation found");
    const body = ui.slice(start, ui.indexOf("}, [ n, o, a ]);", start));
    assert.ok(body.indexOf("if (n())") >= 0, "it checks canGoBack before navigating");
    assert.ok(body.indexOf("a(), !0") >= 0, "it calls goBack and reports handled");
    assert.ok(body.indexOf("return !1") >= 0, "it reports unhandled at the root");
});

test("settings renders every shortcut section inline instead of in a dialog", () => {
    const settings = fs.readFileSync(SETTINGS, "utf8");
    assert.match(settings, /import \{ visibleShortcutSections \} from "\.\/app-shortcuts\.js"/);
    assert.match(settings, /const AppShortcutsCard = /);
    assert.match(settings, /const sections = visibleShortcutSections\(\)/);
    assert.match(settings, /sections\.map\(section =>/);
    assert.match(settings, /section\.items\.map\(\(\[key, action\]\) =>/);
    assert.doesNotMatch(settings, /ShortcutsDialog/);
    assert.doesNotMatch(settings, /View all shortcuts/);
    assert.doesNotMatch(settings, /mm-shortcuts-overlay/);
});

test("reader back shortcut routes through the Android back guard and cleans up", () => {
    const reader = fs.readFileSync(path.join(ASSETS, "DatabaseReaderAdapter.js"), "utf8");
    assert.match(reader, /onAppBack as onAppBack[^}]*\} from "\.\/app-shortcuts\.js"/);
    assert.ok(reader.includes("const onAppBackKey = event => highlightDeletionWins(event) ? !0 : onBackPress({canGoBack: history.length > 1});"), "shortcut reuses onBackPress with the history depth");
    // Highlight deletion is checked first: when a highlight would be removed,
    // the guard reports handled without navigating anywhere.
    assert.match(reader, /const highlightDeletionWins = event => highlightDeletionAtSelection\(\{/);
    assert.match(reader, /root: contentContainerRef\.current/);
    assert.match(reader, /keyboardCaretEnabled: readKeyboardCaretEnabled\(\)/);
    // Q is a second back key, gated to desktop and never while typing.
    assert.match(reader, /window\.addEventListener\("keydown", onBackKey\)/);
    assert.match(reader, /if \("q" !== event\.key && "Q" !== event\.key\) return;/);
    assert.match(reader, /if \(!isAppShortcutDesktop\(\) \|\| isAppShortcutTypingTarget\(event\.target\)\) return;/);
    // The guard order is the Android one: AI overlay -> settings -> history -> back.
    const guard = reader.slice(reader.indexOf("const onBackPress ="), reader.indexOf("const offAppBack"));
    const ai = guard.indexOf("if (aiChatOpenRef.current)");
    const settings = guard.indexOf("if (settingsOpenRef.current)");
    const historyBack = guard.indexOf("if (canGoBackInHistory && onHistoryBack)");
    const fallback = guard.indexOf("if (!e && onBack)");
    assert.ok(ai >= 0 && ai < settings && settings < historyBack && historyBack < fallback, "guard order is AI overlay, settings, history, back");
    assert.ok(guard.includes("Promise.resolve(onHistoryBack()).finally"), "history back keeps its in-flight guard");
    // Desktop shortcut is subscribed before (outside) the Android-only setup.
    assert.ok(reader.indexOf("const offAppBack") < reader.indexOf("if (isAndroid) (async"), "no second platform gate on the shortcut");
    assert.match(reader, /return \(\) => \{ unmounted = !0; cleanup\?\.\(\); offAppBack\(\); window\.removeEventListener\("keydown", onBackKey\); \}/);
});

test("every qbank session screen subscribes onAppBack with review-first semantics", () => {
    const qbank = fs.readFileSync(path.join(ASSETS, "qbank.js"), "utf8");
    assert.match(qbank, /onAppBack as mmOnAppBack/);
    const blocks = [ ...qbank.matchAll(/i\.useEffect\(\(\) => mmOnAppBack\(\(\) => \{([\s\S]*?)\}\), \[ isReviewMode, onHome \]\)/g) ];
    assert.equal(blocks.length, 3, "one subscription per session screen (UWorld, Mingming, Amboss)");
    for (const [ whole, body ] of blocks) {
        const review = body.indexOf("if (isReviewMode) { exitReviewMode(); return !0; }");
        const home = body.indexOf("if (onHome) { onHome(); return !0; }");
        assert.ok(review >= 0, "review branch returns handled");
        assert.ok(home > review, "home branch runs only after review");
        assert.ok(body.includes("return !1;"), "unhandled back stays unhandled");
        assert.match(whole, /^i\.useEffect\(\(\) => mmOnAppBack/, "effect returns the unsubscribe cleanup");
    }
    // Both review bars call the same exit path the shortcut uses.
    assert.equal((qbank.match(/onClick: exitReviewMode/g) || []).length, 1, "Amboss review bar");
    assert.equal((qbank.match(/onBackToResults: exitReviewMode/g) || []).length, 2, "UWorld + Mingming status bars");
});
