// qbank-session-back-shortcuts.test.cjs -- Q and Backspace are the session back keys.
//
// In each of the three session screens Q leaves the session (Home) and, in
// review mode, returns to the results exactly like the review bar's Back
// button. Backspace is the desktop back key with the same action, guarded so it
// never fires while typing, while the "G then number" buffer is active, or on a
// phone. Alt+Left / the arrow keys stay previous-question navigation.
//
// qbank.js cannot be imported in Node (it loads the vendor facade), so the
// source is anchored and the Backspace guard expression itself is extracted
// and evaluated against fake key/runtime state.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const QBANK = path.join(process.cwd(), "public", "assets", "qbank.js");
const source = fs.readFileSync(QBANK, "utf8");
const count = regex => (source.match(regex) || []).length;

// Every `mmOnAppBack(() => { ... })` body, brace-matched, in file order.
function extractAppBackHandlers() {
    const marker = "mmOnAppBack(() => {";
    const bodies = [];
    let index = -1;
    while ((index = source.indexOf(marker, index + 1)) >= 0) {
        let depth = 0;
        let i = index + marker.length - 1;
        for (; i < source.length; i++) {
            if (source[i] === "{") depth++;
            else if (source[i] === "}" && --depth === 0) break;
        }
        bodies.push(source.slice(index + marker.length, i));
    }
    return bodies;
}

function runAppBack(body, { buffer = null, review = false, home = true } = {}) {
    const calls = [];
    const sandbox = {
        mmGetGoToBuffer: () => buffer,
        isReviewMode: review,
        exitReviewMode: () => calls.push("exit"),
        onHome: home ? () => calls.push("home") : undefined,
    };
    // eslint-disable-next-line no-new-func
    const handled = new Function("sandbox", `with (sandbox) { return (() => {${body}\n})(); }`)(sandbox);
    return { handled, calls };
}

// One Q handler per session screen: screen A uses an if, B and C a switch.
const qMarkers = [ ...source.matchAll(/if \("Q" === s\)|case "q":/g) ].map(match => match.index);
const regions = qMarkers.map(index => source.slice(index, index + 900));

function extractBackspaceGuard(region) {
    // Screens B/C: `case "Backspace": ... if (<guard>) {`
    const switchGuard = region.match(/if \((null === mmGetGoToBuffer\(\)[\s\S]*?)\) \{/);
    if (switchGuard) return switchGuard[1];
    // Screen A: `if (<guard>) return e.preventDefault(), ...`
    const inlineGuard = region.match(/if \(("Backspace" === e\.key[\s\S]*?)\) return e\.preventDefault/);
    return inlineGuard ? inlineGuard[1] : null;
}

function guardPasses(expression, { key = "Backspace", buffer = null, mobile = false, altKey = false, ctrlKey = false, metaKey = false } = {}) {
    const sandbox = {
        e: { key, altKey, ctrlKey, metaKey },
        mmGetGoToBuffer: () => buffer,
        mmIsDesktopShortcutPlatform: () => !mobile,
    };
    // eslint-disable-next-line no-new-func
    return new Function("sandbox", `with (sandbox) { return (${expression}); }`)(sandbox);
}

test("three session screens handle Q and Backspace", () => {
    assert.equal(qMarkers.length, 3, "one Q handler per session screen");
    assert.equal(count(/case "Backspace":/g), 2, "the two switch screens");
    assert.equal(count(/"Backspace" === e\.key/g), 1, "the if-chain screen");
    assert.equal(count(/mmIsDesktopShortcutPlatform\(\)/g), 3, "desktop gate in every screen");
});

for (const [ screen, region ] of regions.entries()) {
    test(`session screen ${screen + 1}: Q and Backspace share the review-aware back action`, () => {
        // Q keeps leaving the session, but in review it goes back to results.
        assert.match(region, /isReviewMode \? exitReviewMode\(\) : onHome\?\.\(\)/);
        assert.equal((region.match(/exitReviewMode\(\) : onHome\?\.\(\)/g) || []).length, 2, "Q and Backspace do the same thing");
        assert.match(region, /Backspace/);
    });

    test(`session screen ${screen + 1}: Backspace is gated by typing, buffer, modifiers and mobile`, () => {
        const expression = extractBackspaceGuard(region);
        assert.ok(expression, "the Backspace guard is present");
        assert.match(expression, /null === mmGetGoToBuffer\(\)/);
        assert.match(expression, /!e\.altKey && !e\.ctrlKey && !e\.metaKey/);
        assert.match(expression, /mmIsDesktopShortcutPlatform\(\)/);

        assert.equal(guardPasses(expression), true, "plain desktop Backspace goes back");
        assert.equal(guardPasses(expression, { buffer: "1" }), false, "the go-to buffer owns the key");
        assert.equal(guardPasses(expression, { mobile: true }), false, "no back key on a phone");
        assert.equal(guardPasses(expression, { altKey: true }), false, "Alt+Left stays previous question");
        assert.equal(guardPasses(expression, { ctrlKey: true }), false);
        assert.equal(guardPasses(expression, { metaKey: true }), false);
        // Only the if-chain screen spells the key in the guard; the switch
        // screens are already inside `case "Backspace"`.
        if (expression.includes("e.key")) assert.equal(guardPasses(expression, { key: "a" }), false, "answer letters are never swallowed");
    });
}

test("typing targets are ignored before any back key runs", () => {
    // Screen A checks tag/contentEditable inline; B and C check input/textarea.
    assert.equal(count(/if \("INPUT" === t\.tagName \|\| "TEXTAREA" === t\.tagName \|\| t\.isContentEditable\) return;/g), 1);
    assert.equal(count(/if \(e\.target instanceof HTMLTextAreaElement\) return;/g), 2);
    assert.equal(count(/if \(e\.target instanceof HTMLInputElement\) \{/g), 2);
});

test("Alt+Left and the arrow keys still navigate to the previous question", () => {
    assert.equal(count(/case "ArrowLeft":/g), 2);
    assert.equal((source.match(/case "ArrowLeft":\s*\n\s*e\.preventDefault\(\), goToPrevQuestion\(\);/g) || []).length, 2);
    assert.match(source, /"ArrowLeft" === e\.key \|\| "ArrowUp" === e\.key \? \(e\.preventDefault\(\), \s*\n\s*void goToPrevQuestion\(\)\)/);
    // Backspace was not aliased onto previous-question navigation.
    assert.doesNotMatch(source, /"ArrowLeft" === e\.key && e\.altKey/);
    assert.doesNotMatch(source, /case "Backspace":[\s\S]{0,80}goToPrevQuestion/);
});

test("answer-letter shortcuts are untouched", () => {
    assert.equal(count(/mmAnswerIndexForKey\(e\.key\)/g), 3, "one answer dispatch per session screen");
});

test("the session app-back handler defers to the go-to buffer", () => {
    const handlers = extractAppBackHandlers();
    assert.equal(handlers.length, 3, "one app-back subscription per session screen");
    for (const body of handlers) {
        // The "G then number" buffer owns Backspace: back is consumed, no action.
        assert.deepEqual(runAppBack(body, { buffer: "12", review: true }), { handled: true, calls: [] });
        assert.deepEqual(runAppBack(body, { buffer: "12" }), { handled: true, calls: [] });
        // Review goes back to the results, a plain session goes home.
        assert.deepEqual(runAppBack(body, { review: true }), { handled: true, calls: [ "exit" ] });
        assert.deepEqual(runAppBack(body), { handled: true, calls: [ "home" ] });
        // Nothing to leave: not handled, so another surface may take the key.
        assert.deepEqual(runAppBack(body, { home: false }), { handled: false, calls: [] });
    }
});
