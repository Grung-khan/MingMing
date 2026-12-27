// qbank-ai-send-images.test.cjs -- source anchors for the "Send question
// images" AI setting in the question-bank request paths.
//
// geminiService owns the setting (default on). The tutor chat and the AI
// explanation must read it at request time, never at mount, and when it is off
// neither request may offer image html/urls to the transport. The transport's
// own image allowlist and size cap are out of scope here.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const QBNK = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

function sliceBetween(src, start, end) {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `missing anchor: ${start}`);
  const to = src.indexOf(end, from + start.length);
  assert.ok(to > from, `missing end anchor: ${end}`);
  return src.slice(from, to);
}

const turnBuilder = () => sliceBetween(QBNK, 'function buildQbankTurn(', 'function useAiTutorChat(');
const tutorHook = () => sliceBetween(QBNK, 'function useAiTutorChat(', 'function useAiLibrarySelection(');
const sendMessage = () =>
  sliceBetween(tutorHook(), 'const sendMessage = i.useCallback', 'const clearChat = i.useCallback');
const explanationHook = () =>
  sliceBetween(QBNK, 'function useAiExplanation(', 'const aiWalkthroughHighlightClass');
const explanationRun = () =>
  sliceBetween(explanationHook(), 'const run = i.useCallback', 'const generate = i.useCallback');

test('the chat send path reads Send question images at call time', () => {
  const hook = tutorHook();
  const send = sendMessage();

  // Exactly one read in the hook: it lives in sendMessage, not in a mount-time
  // initializer or effect.
  assert.equal((hook.match(/getSettings\(\)\.sendImages/g) || []).length, 1);
  assert.match(send, /sendImagesRef\.current = geminiClient\.getSettings\(\)\.sendImages !== false;/);
  // The callback depends on the chat method only; the setting is not a dep.
  assert.match(send, /\}, \[ chat\.sendMessage \]\);/);
  // Default on: only an explicit false disables images.
  assert.match(hook, /const sendImagesRef = i\.useRef\(!0\);/);
  assert.match(hook, /sendImages: sendImagesRef\.current/);
});

test('the explanation reads Send question images at request time', () => {
  const hook = explanationHook();
  const run = explanationRun();

  // The read is inside the run callback, and the callback has empty deps:
  // a toggle applies without remounting the hook.
  assert.match(run, /const sendImages = geminiClient\.getSettings\(\)\.sendImages !== false;/);
  assert.match(run, /\}, \[\]\);/);
  // Default on: only an explicit false disables images.
  assert.match(run, /sendImages !== false/);
});

test('the image toggle reaches the context planner', () => {
  const turn = turnBuilder();

  // The planner has no image section in its prompt text, so the toggle is
  // applied by dropping the image urls it reports: same imageUrls/hasImage
  // result as its `images: false` option.
  assert.match(turn, /sendImages = !0/);
  assert.match(turn, /if \(!sendImages\) context = \{ \.\.\.context, imageUrls: \[\] \};/);
  const gate = turn.indexOf('if (!sendImages) context =');
  const planner = turn.indexOf('buildAiContext(context, { independentReview: independentReview === !0 }).text');
  assert.ok(gate >= 0 && planner > gate, 'the gate runs before the context is built');
});

test('the chat request offers no image html or urls when images are off', () => {
  const turn = turnBuilder();

  assert.match(
    turn,
    /images: sendImages \? \{\s*questionHtml: context\.questionText,\s*imageUrls: context\.imageUrls\s*\} : \{\}/
  );
});

test('the explanation request offers no image html or urls when images are off', () => {
  const run = explanationRun();

  assert.match(
    run,
    /\.\.\.\(sendImages \? \{\s*questionHtml: questionContext\.questionText,\s*imageUrls: questionContext\.imageUrls \|\| \[\]\s*\} : \{\}\)/
  );
  // The gated spread is the only source of image options in the request.
  assert.equal((run.match(/questionHtml:/g) || []).length, 1);
  assert.equal((run.match(/imageUrls:/g) || []).length, 1);
});

test('the setting is read in exactly the two request paths', () => {
  assert.equal((QBNK.match(/getSettings\(\)\.sendImages/g) || []).length, 2);
});
