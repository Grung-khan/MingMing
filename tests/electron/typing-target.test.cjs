// typing-target.test.cjs — one isTypingTarget for shortcuts and the caret.
// app-shortcuts.js is canonical; keyboard-caret.js imports it.
const test = require("node:test");
const assert = require("node:assert");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ASSETS = path.join(process.cwd(), "public", "assets");
const CANONICAL_SELECTOR = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";

// Minimal Element stand-in: enough for `instanceof Element` and a closest()
// that walks the ancestor chain like the browser does.
const seenSelectors = [];
class FakeElement {
    constructor(tagName, attrs = {}, parent = null) {
        this.tagName = tagName.toUpperCase();
        this.type = attrs.type;
        this.isContentEditable = attrs.isContentEditable === true;
        this.parentElement = parent;
        this.nodeType = 1;
        this.attrs = attrs;
    }
    getAttribute(name) {
        return this.attrs[name] ?? null;
    }
    closest(selector) {
        seenSelectors.push(selector);
        const matches = (el, part) => {
            if (part === "input") return el.tagName === "INPUT";
            if (part === "textarea") return el.tagName === "TEXTAREA";
            if (part === "select") return el.tagName === "SELECT";
            if (part === "[contenteditable]:not([contenteditable='false'])") {
                const value = el.getAttribute("contenteditable");
                return value !== null && value !== "false";
            }
            return false;
        };
        const parts = selector.split(",").map(s => s.trim());
        for (let node = this; node; node = node.parentElement) {
            if (parts.some(part => matches(node, part))) return node;
        }
        return null;
    }
}

async function loadIsTypingTarget() {
    globalThis.Element = FakeElement;
    const url = pathToFileURL(path.join(ASSETS, "app-shortcuts.js")).href;
    const mod = await import(`${url}?t=${Math.random()}`);
    return mod.isTypingTarget;
}

const cases = [
    ["text input", new FakeElement("INPUT", { type: "text" }), true],
    ["checkbox", new FakeElement("INPUT", { type: "checkbox" }), true],
    ["radio", new FakeElement("INPUT", { type: "radio" }), true],
    ["textarea", new FakeElement("TEXTAREA"), true],
    ["select", new FakeElement("SELECT"), true],
    ["contenteditable div", new FakeElement("DIV", { contenteditable: "true" }), true],
    ["span inside contenteditable", new FakeElement("SPAN", {}, new FakeElement("DIV", { contenteditable: "true" })), true],
    ["button", new FakeElement("BUTTON"), false],
    ["plain div", new FakeElement("DIV"), false]
];

for (const [name, target, expected] of cases) {
    test(`${name} is ${expected ? "" : "not "}a typing target`, async () => {
        const isTypingTarget = await loadIsTypingTarget();
        seenSelectors.length = 0;
        assert.equal(isTypingTarget(target), expected);
        assert.deepEqual(seenSelectors, [CANONICAL_SELECTOR], "the shared selector is the one closest() sees");
    });
}

test("null is not a typing target", async () => {
    const isTypingTarget = await loadIsTypingTarget();
    assert.equal(isTypingTarget(null), false);
    assert.equal(isTypingTarget(undefined), false);
});

test("non-Element shapes keep the tag/type fallbacks", async () => {
    const isTypingTarget = await loadIsTypingTarget();
    assert.equal(isTypingTarget({ tagName: "INPUT", type: "text" }), true);
    assert.equal(isTypingTarget({ tagName: "INPUT", type: "checkbox" }), false);
    assert.equal(isTypingTarget({ tagName: "TEXTAREA" }), true);
    assert.equal(isTypingTarget({ tagName: "SELECT" }), true);
    assert.equal(isTypingTarget({ tagName: "BUTTON" }), false);
    assert.equal(isTypingTarget({ isContentEditable: true }), true);
});

test("keyboard-caret imports the shared helper and keeps no local copy", () => {
    const fs = require("node:fs");
    const src = fs.readFileSync(path.join(ASSETS, "keyboard-caret.js"), "utf8");
    assert.match(src, /import \{ isTypingTarget \} from "\.\/app-shortcuts\.js"/);
    assert.equal((src.match(/function isTypingTarget\(/g) || []).length, 0, "no local isTypingTarget may remain");
});
