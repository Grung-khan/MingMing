const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const readQbank = () =>
  fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

const sliceBetween = (src, start, end) => {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `missing anchor: ${start}`);
  const to = src.indexOf(end, from);
  assert.ok(to > from, `missing end anchor: ${end}`);
  return src.slice(from, to);
};

const explanationHook = (src) =>
  sliceBetween(src, 'function aiExplanationIdleState(', 'const aiWalkthroughHighlightClass');

// The request callback only: reads made here apply to the next generation
// without a session remount.
const runBody = (hook) =>
  sliceBetween(hook, 'const run = i.useCallback(async (force, externalSignal) => {', 'const generate = i.useCallback');

test('concise explanations setting is read at request time', () => {
  const hook = explanationHook(readQbank());
  const run = runBody(hook);

  assert.match(
    run,
    /const conciseExplanation = geminiClient\.getSettings\(\)\.conciseExplanations === true;/
  );
  // Never captured at mount: no state or ref holds the setting.
  assert.doesNotMatch(hook, /(?:useState|useRef)\([^)]*conciseExplanations/);
});

test('length override is appended only when concise mode is on', () => {
  const hook = explanationHook(readQbank());
  const run = runBody(hook);

  assert.match(
    run,
    /const lengthOverride = conciseExplanation \? `\\n\\n\$\{AI_CONCISE_EXPLANATION_OVERRIDE\}` : "";/
  );
  assert.match(
    run,
    /const prompt = \(groundingHint \? `\$\{renderedPrompt\}\\n\\n\$\{groundingHint\}` : renderedPrompt\) \+ lengthOverride \+ figureRule;/
  );
  // The exact requested directive, word for word.
  assert.ok(
    hook.includes(
      'LENGTH OVERRIDE (applies over the template): Target 120-180 words of prose. Keep the same section order, third-person tone and mechanism-first method. Compress each section, but keep the correct-option rationale, one short clause per distractor, the bold educational objective and the References section. Skip the quick-reference table unless it is essential.'
    ),
    'override text matches the requested directive'
  );
});

test('the standard prompt is unchanged when concise mode is off', () => {
  const hook = explanationHook(readQbank());
  const run = runBody(hook);

  // The pre-existing prompt expression survives; the concise override is a
  // suffix that is empty when the mode is off, and the figure rule is a fixed
  // suffix, so only concise mode changes the value between modes.
  assert.match(
    run,
    /\(groundingHint \? `\$\{renderedPrompt\}\\n\\n\$\{groundingHint\}` : renderedPrompt\) \+ lengthOverride \+ figureRule;/
  );
  assert.match(run, /const lengthOverride = conciseExplanation \? [^;]+ : "";/);
});

test('the editable explanation template is not modified', () => {
  const hook = explanationHook(readQbank());
  const run = runBody(hook);

  assert.match(run, /const template = getPromptTemplate\(PROMPT_IDS\.EXPLANATION_STYLE\);/);
  const render = sliceBetween(run, 'const renderedPrompt = renderPromptTemplate(template, {', 'user_message: ""');
  assert.doesNotMatch(render, /AI_CONCISE_EXPLANATION_OVERRIDE|LENGTH OVERRIDE|concise/i);
});

test('concise mode is part of the mode hash and adds no request', () => {
  const hook = explanationHook(readQbank());
  const run = runBody(hook);

  // Concise mode shapes the answer, so it changes identity on purpose; the
  // rendered prompt text and references do not.
  assert.match(
    run,
    /const modeSignature = modeHash\(\{\s*independentReview: independentReview,\s*conciseExplanations: conciseExplanation,\s*sendImages: sendImages\s*\}\);/
  );
  const keyBlock = sliceBetween(run, 'const key = cacheKey({', '});');
  assert.doesNotMatch(keyBlock, /lengthOverride|referencesSignature|libraryKey|grounding|renderedPrompt|prompt \+/);

  // One request per run, whatever the mode.
  assert.equal((run.match(/generateChatResponseDetailed\(/g) || []).length, 1);
});
