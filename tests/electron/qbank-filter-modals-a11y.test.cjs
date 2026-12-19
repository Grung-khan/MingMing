const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');

const readQbank = () => fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

// Slice one modal component out of the source so an assertion cannot be
// satisfied by a different modal.
function modalSource(name, nextName) {
  const src = readQbank();
  const start = src.indexOf(`function ${name}(`);
  const end = src.indexOf(`function ${nextName}(`, start + 1);
  assert.ok(start >= 0, `${name} must exist`);
  assert.ok(end > start, `${nextName} must follow ${name}`);
  return src.slice(start, end);
}

const difficulty = () => modalSource('DifficultyFilterModal', 'FlowingFilterLabel');
const filterList = () => modalSource('FilterListModal', 'StatusFilterModal');
const status = () => modalSource('StatusFilterModal', 'SessionSetupScreen');

test('useDialogA11y traps focus, closes on Escape and restores the opener', () => {
  const src = readQbank();
  const start = src.indexOf('function useDialogA11y(');
  assert.ok(start >= 0, 'the local hook must be defined');
  const hook = src.slice(start, src.indexOf('function DifficultyFilterModal(', start));

  assert.match(hook, /i\.useRef\(null\)/, 'the panel ref is the hook return value');
  assert.match(hook, /document\.addEventListener\("keydown", onKey\)/, 'key handling is document-wide while open');
  assert.match(hook, /"Escape" === ev\.key/, 'Escape is handled');
  assert.match(hook, /closeRef\.current && closeRef\.current\(\)/, 'Escape calls onClose');
  assert.match(hook, /"Tab" !== ev\.key/, 'Tab is the trap key');
  assert.match(hook, /ev\.shiftKey && active === first/, 'Shift+Tab wraps from the first focusable');
  assert.match(hook, /!ev\.shiftKey && active === last/, 'Tab wraps from the last focusable');
  assert.match(hook, /opener && opener\.focus && opener\.focus\(\)/, 'focus returns to the opener on close');
  assert.match(hook, /if \(!isOpen\) return;/, 'a closed dialog is not trapped');
});

test('all three filter modals carry dialog semantics tied to their title', () => {
  for (const [name, src] of [ [ 'DifficultyFilterModal', difficulty() ], [ 'FilterListModal', filterList() ], [ 'StatusFilterModal', status() ] ]) {
    assert.match(src, /const titleId = i\.useId\(\), panelRef = useDialogA11y\(isOpen, onClose\);/, `${name} must use the hook and a unique title id`);
    assert.match(src, /ref: panelRef/, `${name} must attach the panel ref`);
    assert.match(src, /tabIndex: -1/, `${name} panel must be focusable as a fallback`);
    assert.match(src, /role: "dialog"/, `${name} must expose the dialog role`);
    assert.match(src, /"aria-modal": "true"/, `${name} must be modal`);
    assert.match(src, /"aria-labelledby": titleId/, `${name} must be labelled by its title`);
    assert.match(src, /id: titleId/, `${name} title must carry the id`);
  }
});

test('difficulty and status rows are keyboard-operable checkboxes', () => {
  for (const [name, src] of [ [ 'DifficultyFilterModal', difficulty() ], [ 'StatusFilterModal', status() ] ]) {
    assert.match(src, /role: "checkbox"/, `${name} rows must expose a checkbox role`);
    assert.match(src, /"aria-checked": a/, `${name} rows must expose the checked state`);
    assert.match(src, /tabIndex: 0/, `${name} rows must be tabbable`);
    assert.match(src, /onKeyDown: ev => \{/, `${name} rows must handle keys`);
    assert.match(src, /"Enter" !== ev\.key && " " !== ev\.key/, `${name} rows toggle on Enter and Space`);
    assert.match(src, /"aria-label": "Select all/, `${name} select-all control needs a name`);
  }
});

test('list rows keep their button element and report checked and mixed states', () => {
  const src = filterList();

  assert.match(src, /onClick: \(\) => onToggle\(name\),\s*role: "checkbox",\s*"aria-checked": t,/, 'item buttons keep <button> and gain checkbox state');
  assert.match(src, /"aria-checked": allSelected \? !0 : someSelected \? "mixed" : !1/, 'a partially selected group is mixed');
  assert.match(src, /"aria-label": "Select all"/, 'the header select-all control needs a name');
  assert.match(src, /"aria-label": "Search " \+ title/, 'the search input needs a name');
});
