// context-menu-guard — the desktop guard must not kill copy/paste menus.
//
// The global `contextmenu` handler used to call preventDefault() everywhere,
// so right-click (and the native copy menu) was dead in explanation text, AI
// answers, textareas and inputs. `shouldAllowContextMenu(target)` is the pure
// decision: true for text-entry/text-reading surfaces, false for app chrome.
//
// No jsdom here: a tiny fake element implements only `closest` against the
// simple selector list the helper passes (tag, `.class`, `[attr]`).

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const ASSETS = path.join(process.cwd(), 'public', 'assets');

class FakeElement {
  constructor(tag, { classes = [], attrs = [], parent = null } = {}) {
    this.nodeType = 1;
    this.tagName = tag.toUpperCase();
    this.classes = new Set(classes);
    this.attrs = new Set(attrs);
    this.parentElement = parent;
  }

  matches(selector) {
    const s = selector.trim();
    if (s.startsWith('.')) return this.classes.has(s.slice(1));
    const attr = s.match(/^\[([\w-]+)\]$/);
    if (attr) return this.attrs.has(attr[1]);
    return this.tagName === s.toUpperCase();
  }

  closest(selector) {
    const parts = selector.split(',').map((p) => p.trim()).filter(Boolean);
    let el = this;
    while (el) {
      if (parts.some((p) => el.matches(p))) return el;
      el = el.parentElement || null;
    }
    return null;
  }
}

function textNode(parent) {
  return { nodeType: 3, parentElement: parent, parentNode: parent };
}

const ALLOWED_CLASSES = [
  'nbme-explanation-content',
  'uworld-explanation-content',
  'amboss-explanation-content',
  'mm-ai-markdown',
  'mm-ai-msg',
  'mm-ai-explanation',
  'reader-content',
  'article-content',
];

let shouldAllowContextMenu;

test.before(async () => {
  ({ shouldAllowContextMenu } = await import(
    'file://' + path.join(ASSETS, 'runtime-tauri.js')
  ));
});

test('textarea and input keep the native menu', () => {
  assert.equal(shouldAllowContextMenu(new FakeElement('textarea')), true);
  assert.equal(shouldAllowContextMenu(new FakeElement('input')), true);
});

test('contenteditable keeps the native menu', () => {
  assert.equal(
    shouldAllowContextMenu(new FakeElement('div', { attrs: [ 'contenteditable' ] })),
    true
  );
});

test('every text-reading surface keeps the native menu', () => {
  for (const cls of ALLOWED_CLASSES) {
    assert.equal(
      shouldAllowContextMenu(new FakeElement('div', { classes: [ cls ] })),
      true,
      `.${cls} should allow the context menu`
    );
  }
});

test('nested children of a reading surface keep the native menu', () => {
  for (const cls of ALLOWED_CLASSES) {
    const surface = new FakeElement('div', { classes: [ cls ] });
    const paragraph = new FakeElement('p', { parent: surface });
    const span = new FakeElement('span', { parent: paragraph });
    assert.equal(shouldAllowContextMenu(span), true, `child of .${cls}`);
  }
});

test('a text node resolves to its element parent', () => {
  const ai = new FakeElement('div', { classes: [ 'mm-ai-markdown' ] });
  assert.equal(shouldAllowContextMenu(textNode(ai)), true);

  const chrome = new FakeElement('div');
  assert.equal(shouldAllowContextMenu(textNode(chrome)), false);
});

test('app chrome is still guarded', () => {
  assert.equal(shouldAllowContextMenu(new FakeElement('div')), false);
  assert.equal(shouldAllowContextMenu(new FakeElement('button')), false);
});

test('a missing or invalid target falls back to the guard', () => {
  assert.equal(shouldAllowContextMenu(null), false);
  assert.equal(shouldAllowContextMenu(undefined), false);
  assert.equal(shouldAllowContextMenu({}), false);
  assert.equal(shouldAllowContextMenu({ nodeType: 3 }), false);
});
