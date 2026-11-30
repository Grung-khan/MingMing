const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'reader-profile.js');

async function load() { return await import(MODULE); }

function stubDoc(valid = true) {
  return {
    createElement() {
      return {
        querySelector(sel) {
          if (!valid || sel === '[[bad') throw new Error('invalid selector');
          return null;
        },
        querySelectorAll() { return []; },
      };
    }
  };
}

function makeRoot() {
  // Minimal DOM-like root for apply/clear tests.
  const elements = [];
  return {
    elements,
    querySelectorAll(sel) {
      if (sel === '.mm-mark-emphasis' || sel === '.mm-mark-suppress') {
        const cls = sel.slice(1);
        return elements.filter(el => el.classList._set.has(cls));
      }
      // very small matcher: [data-x] and .cls selectors used in tests
      if (sel.startsWith('.')) {
        const cls = sel.slice(1);
        return elements.filter(el => el.classList._set.has(cls) || el._attrs.class === cls);
      }
      if (/^\[data-(\w+)\]$/.test(sel)) {
        const attr = sel.slice(1, -1);
        return elements.filter(el => el._attrs[attr] !== undefined);
      }
      return [];
    }
  };
}

function el(attrs = {}) {
  const classes = new Set();
  return {
    _attrs: attrs,
    classList: {
      _set: classes,
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); },
    }
  };
}

test('no reader block -> empty profile, no toggles', async () => {
  global.document = stubDoc();
  const { resolveReaderProfile } = await load();
  const p = resolveReaderProfile({});
  assert.equal(p.hasToggles, false);
  assert.deepEqual(p.toggles, []);
  assert.equal(p.sections.collapsible, 'auto');
  const p2 = resolveReaderProfile({ reader: { markup: { toggles: [] } } });
  assert.equal(p2.hasToggles, false);
});

test('valid boolean toggle compiles and applies emphasis only while active', async () => {
  global.document = stubDoc();
  const { resolveReaderProfile, applyReaderMarkup, clearReaderMarkup, defaultToggleState } = await load();
  const manifest = {
    reader: { markup: { toggles: [
      { id: 'condense', label: 'High-yield', type: 'boolean', default: false,
        on: { label: 'On', rules: [{ role: 'emphasis', selectors: ['[data-hl]'] }, { role: 'suppress', selectors: ['.detail'] }] } }
    ] } }
  };
  const profile = resolveReaderProfile(manifest);
  assert.equal(profile.hasToggles, true);
  assert.deepEqual(defaultToggleState(profile), { condense: false });

  const root = makeRoot();
  const a = el({ 'data-hl': '1' });
  const b = el({ class: 'detail' });
  root.elements.push(a, b);

  applyReaderMarkup(root, profile, { condense: true });
  assert.equal(a.classList.contains('mm-mark-emphasis'), true);
  assert.equal(b.classList.contains('mm-mark-suppress'), true);

  // toggle off -> classes removed, natural display restored
  applyReaderMarkup(root, profile, { condense: false });
  assert.equal(a.classList.contains('mm-mark-emphasis'), false);
  assert.equal(b.classList.contains('mm-mark-suppress'), false);

  clearReaderMarkup(root); // idempotent
  assert.equal(a.classList.contains('mm-mark-emphasis'), false);
});

test('enum toggle applies selected option rules', async () => {
  global.document = stubDoc();
  const { resolveReaderProfile, applyReaderMarkup } = await load();
  const manifest = { reader: { markup: { toggles: [
    { id: 'exam', label: 'Exam', type: 'enum', default: 'off', options: [
      { value: 'off', label: 'Off', rules: [] },
      { value: 'a', label: 'A', rules: [{ role: 'emphasis', selectors: ['[data-a]'] }] },
    ] }
  ] } } };
  const profile = resolveReaderProfile(manifest);
  const root = makeRoot();
  const a = el({ 'data-a': '1' }); root.elements.push(a);
  applyReaderMarkup(root, profile, { exam: 'a' });
  assert.equal(a.classList.contains('mm-mark-emphasis'), true);
  applyReaderMarkup(root, profile, { exam: 'off' });
  assert.equal(a.classList.contains('mm-mark-emphasis'), false);
});

test('bad selector disables rule/profile gracefully (never throws)', async () => {
  // compile guard: document.createElement().querySelector throws for bad selector
  global.document = stubDoc(true);
  const { resolveReaderProfile } = await load();
  const manifest = { reader: { markup: { toggles: [
    { id: 'x', label: 'X', type: 'boolean', default: false,
      on: { rules: [{ role: 'emphasis', selectors: ['[[bad', '[data-ok]'] }] } }
  ] } } };
  const profile = resolveReaderProfile(manifest);
  // [[bad dropped, [data-ok] survives -> toggle still usable
  assert.equal(profile.hasToggles, true);
  assert.deepEqual(profile.toggles[0].on.rules[0].selectors, ['[data-ok]']);

  // all selectors bad -> toggle dropped (no usable effect)
  const manifest2 = { reader: { markup: { toggles: [
    { id: 'y', label: 'Y', type: 'boolean', default: false,
      on: { rules: [{ role: 'emphasis', selectors: ['[[bad'] }] } }
  ] } } };
  const profile2 = resolveReaderProfile(manifest2);
  assert.equal(profile2.hasToggles, false);
});

test('sections.collapsible defaults to auto and accepts explicit values', async () => {
  global.document = stubDoc();
  const { resolveReaderProfile } = await load();
  assert.equal(resolveReaderProfile({}).sections.collapsible, 'auto');
  assert.equal(resolveReaderProfile({ reader: { markup: { sections: { collapsible: false } } } }).sections.collapsible, false);
  assert.equal(resolveReaderProfile({ reader: { markup: { sections: { collapsible: true } } } }).sections.collapsible, true);
});
