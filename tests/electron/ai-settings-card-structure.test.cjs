const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const parser = require('@babel/parser');

// Structure guard for Settings -> AI. A SettingsCard must never render inside
// another SettingsCard (the explanation settings used to sit in a subcard of
// the AI features card), and the Connection / Grounding & privacy headings are
// sibling sections, not one section inside the other.

const SETTINGS_PATH = path.join(process.cwd(), 'public', 'assets', 'UserSettings.js');
const source = fs.readFileSync(SETTINGS_PATH, 'utf8');
const ast = parser.parse(source, { sourceType: 'module', plugins: ['jsx'] });

const callTarget = node => {
  if (!node || node.type !== 'CallExpression') return null;
  const callee = node.callee;
  if (callee.type !== 'MemberExpression') return null;
  const first = node.arguments[0];
  if (!first) return null;
  if (first.type === 'Identifier') return first.name;
  if (first.type === 'StringLiteral') return first.value;
  return null;
};

const findPanel = node => {
  if (!node || typeof node !== 'object') return null;
  if (node.type === 'FunctionDeclaration' && node.id && node.id.name === 'AiSettingsPanel') return node;
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'range') continue;
    const value = node[key];
    if (Array.isArray(value)) {
      for (const child of value) {
        const found = findPanel(child);
        if (found) return found;
      }
    } else if (value && typeof value === 'object' && value.type) {
      const found = findPanel(value);
      if (found) return found;
    }
  }
  return null;
};

const panel = findPanel(ast.program);
assert.ok(panel, 'AiSettingsPanel is declared in UserSettings.js');

const cards = [];
const sections = [];
const walk = (node, cardDepth = 0, sectionDepth = 0) => {
  if (!node || typeof node !== 'object') return;
  const target = callTarget(node);
  let nextCardDepth = cardDepth;
  let nextSectionDepth = sectionDepth;
  if (target === 'SettingsCard') {
    cards.push({ line: node.loc.start.line, depth: cardDepth });
    nextCardDepth = cardDepth + 1;
  }
  if (target === 'section') {
    sections.push({ line: node.loc.start.line, depth: sectionDepth });
    nextSectionDepth = sectionDepth + 1;
  }
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'range') continue;
    const value = node[key];
    if (Array.isArray(value)) value.forEach(child => walk(child, nextCardDepth, nextSectionDepth));
    else if (value && typeof value === 'object' && value.type) walk(value, nextCardDepth, nextSectionDepth);
  }
};
walk(panel);

test('no AI settings card renders inside another settings card', () => {
  assert.ok(cards.length >= 3, `expected several cards, found ${cards.length}`);
  const nested = cards.filter(card => card.depth > 0);
  assert.deepEqual(
    nested.map(card => `line ${card.line}`),
    [],
    'SettingsCard calls are nested: ' + JSON.stringify(nested)
  );
});

test('Connection and Grounding & privacy are sibling sections', () => {
  assert.equal(sections.length, 2, 'the AI features card keeps two subsections');
  assert.deepEqual(sections.map(section => section.depth), [0, 0], 'neither section sits inside the other');
});

test('the explanation settings are split across top-level cards', () => {
  for (const title of ['"AI explanations"', '"Saved AI output"']) {
    assert.ok(source.includes(`title: ${title}`), `${title} card is rendered`);
  }
});
