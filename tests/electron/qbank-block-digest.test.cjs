// qbank-block-digest.test.cjs - source-level wiring tests for the
// wrong-answer digest card on the results screen.
//
// The digest maths is covered behaviourally in ai-block-digest.test.cjs.
// Here we guard the qbank.js wiring: the card only renders when there are
// missed questions, it never calls the AI on its own, requests run one at a
// time with a cancel signal, one failed group never stops the rest, and the
// merged summary goes through the shared AI markdown renderer.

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

const hrSource = (src) => sliceBetween(src, 'function Hr(', 'function qbankHtmlTableTarget(');
const lookupSource = (src) =>
  sliceBetween(src, 'function buildBlockDigestLookup(', 'function Hr(');

const count = (src, pattern) => (src.match(pattern) || []).length;

test('the digest module and the internal prompt accessor are imported', () => {
  const src = readQbank();

  assert.match(
    src,
    /import \{ groupIncorrectAnswers, buildDigestPayloads, summarizeDigestResults, parseDigestGroupMarkdown, digestToNote \} from "\.\/ai-block-digest\.js";/
  );
  assert.match(
    src,
    /import \{ chatModeSnippet, composeChatSystemPrompt, getInternalPrompt, FIGURE_GROUNDING_RULE \} from "\.\/ai-prompt-registry\.js";/
  );
});

test('the results card renders only when a question was answered incorrectly', () => {
  const hr = hrSource(readQbank());

  assert.match(hr, /const hasIncorrectAnswers = questions\.some\(question => !1 === question\.isCorrect\)/);
  assert.match(hr, /hasIncorrectAnswers && s\.jsxs\("div", \{/);
  assert.match(hr, /children: "AI digest of missed questions"/);

  // Placement: inside the results body, after the score/settings grid and
  // before the per-question table. The existing layout is otherwise intact.
  const card = hr.indexOf('AI digest of missed questions');
  assert.ok(card > hr.indexOf('children: "Your Score"'), 'card sits below the score grid');
  assert.ok(card < hr.indexOf('Copy QIDs'), 'card sits above the question table');
});

test('the card shows the group and request counts and never auto-generates', () => {
  const hr = hrSource(readQbank());

  assert.match(hr, /digestGroups\.length, " group\(s\) · ", digestGroups\.length, " AI request\(s\)"/);
  assert.match(hr, /"running" === digestState\.status \? cancelBlockDigest : runBlockDigest/);

  // runBlockDigest is defined once and referenced only by the button.
  assert.equal(count(hr, /runBlockDigest/g), 2, 'definition + onClick, no automatic caller');
  assert.doesNotMatch(hr, /i\.useEffect\([^)]*runBlockDigest/);
});

test('the unavailable state is a one-line settings link, not a silent card', () => {
  const hr = hrSource(readQbank());

  assert.match(hr, /const digestAIAvailable = geminiClient\.isAvailable\(\)/);
  assert.match(hr, /!digestAIAvailable && s\.jsxs\("p", \{/);
  assert.match(hr, /children: \[ "Add your Gemini API key in ", s\.jsx\("button", \{/);
  assert.match(hr, /onClick: \(\) => openPreferenceSettings\("ai"\)/);
  assert.match(hr, /children: "Settings → AI"/);
});

test('requests run sequentially, one group at a time, with an abort signal', () => {
  const hr = hrSource(readQbank());

  assert.match(hr, /const \{ payloads \} = buildDigestPayloads\(digestGroups, digestLookup\)/);
  assert.match(hr, /const controller = new AbortController;/);
  assert.match(hr, /for \(let index = 0; index < payloads\.length; index \+= 1\) \{/);
  assert.match(hr, /if \(controller\.signal\.aborted\) break;/);
  assert.match(
    hr,
    /await geminiClient\.generateChatResponse\(`\$\{getInternalPrompt\("digest\.system"\)\}\\n\\n\$\{payload\.text\}`, \[\], \{ maxOutputTokens: 2048, signal: controller\.signal \}\)/
  );
  assert.match(hr, /setDigestState\(state => \(\{ \.\.\.state, current: index \+ 1 \}\)\)/);
  assert.match(hr, /children: \[ s\.jsx\("span", \{\s*className: "w-3 h-3 animate-spin",\s*"aria-hidden": "true"\s*\}\), digestState\.current, "\/", digestState\.total \]/);

  const loop = hr.indexOf('for (let index = 0; index < payloads.length; index += 1)');
  assert.ok(hr.indexOf('await geminiClient.generateChatResponse') > loop, 'the await is inside the loop');

  assert.match(hr, /const cancelBlockDigest = \(\) => \{\s*digestAbortRef\.current\?\.abort\(\);/);
  assert.match(hr, /i\.useEffect\(\(\) => \(\) => digestAbortRef\.current\?\.abort\(\), \[\]\)/);
});

test('one failing group is recorded and the loop continues', () => {
  const hr = hrSource(readQbank());

  const loop = hr.slice(hr.indexOf('for (let index = 0; index < payloads.length; index += 1)'));
  assert.match(loop, /try \{[\s\S]*?\} catch \(error\) \{/);
  assert.match(loop, /results\.push\(\{ groupKey: payload\.groupKey, label: payload\.label, error: controller\.signal\.aborted \? "Cancelled" : error, questionIds: payload\.includedQuestionIds \}\)/);
  assert.doesNotMatch(loop, /throw error/, 'a group error is never rethrown');
});

test('the digest renders structured groups from the parsed markdown and stays in local state', () => {
  const hr = hrSource(readQbank());

  assert.match(hr, /text: summarizeDigestResults\(results\)/);
  assert.match(hr, /const \[digestState, setDigestState\] = i\.useState\(\{ status: "idle", text: "", results: \[\], current: 0, total: 0, error: null \}\)/);
  assert.match(hr, /digestState\.results\.map\(\(result, groupIndex\) => \{/);
  assert.match(hr, /parseDigestGroupMarkdown\(result\.text, \{\s*includedQuestionIds: result\.questionIds \|\| \[\]\s*\}\)/);
  assert.match(hr, /className: "mm-digest-group"/);
  assert.match(hr, /className: "mm-digest-group-body"/);

  // No persistence: the digest lives only in this screen's state.
  assert.doesNotMatch(hr, /localStorage|setJSON|IndexedDB/);
});

test('the card emits the documented markup contract for each state', () => {
  const hr = hrSource(readQbank());

  // Card shell and run-state modifiers.
  assert.match(hr, /className: `mm-digest-card mb-4 md:mb-8\$\{digestRunning \? " is-running" : ""\}\$\{digestPartial \? " is-partial" : ""\}\$\{digestErrored \? " is-error" : ""\}`/);
  assert.match(hr, /className: "mm-digest-head"/);
  assert.match(hr, /className: "mm-digest-title"/);
  assert.match(hr, /className: "mm-digest-sub"/);
  assert.match(hr, /className: "mm-digest-actions"/);
  assert.match(hr, /className: "mm-digest-footer"/);

  // Progress track/fill/label while the run is going.
  assert.match(hr, /className: "mm-digest-progress-track"/);
  assert.match(hr, /className: "mm-digest-progress-fill"/);
  assert.match(hr, /"--mm-digest-progress": `\$\{digestProgress\}%`/);
  assert.match(hr, /className: "mm-digest-progress-label"/);

  // Group shell: details + summary head, title, count, actions and body.
  assert.match(hr, /s\.jsxs\("details", \{\s*className: "mm-digest-group",\s*open: true/);
  assert.match(hr, /className: "mm-digest-group-head"/);
  assert.match(hr, /className: "mm-digest-group-title"/);
  assert.match(hr, /className: "mm-digest-group-count"/);
  assert.match(hr, /className: "mm-digest-group-actions"/);

  // Item rows carry the clue/trap/rule rails.
  assert.match(hr, /className: "mm-digest-row mm-digest-row--clue"/);
  assert.match(hr, /className: "mm-digest-row mm-digest-row--trap"/);
  assert.match(hr, /className: "mm-digest-row mm-digest-row--rule"/);
  assert.match(hr, /className: "mm-digest-row-label"/);
  assert.match(hr, /className: "mm-digest-row-body"/);

  // Chips: failed/done on groups, done/partial/missed on items.
  assert.match(hr, /groupFailed \? "mm-digest-chip--failed" : "mm-digest-chip--done"/);
  assert.match(hr, /const itemKind = item\.complete \? "done" : \(item\.clue \|\| item\.trap \|\| item\.rule \|\| item\.extra\) \? "partial" : "missed"/);
  assert.match(hr, /className: `mm-digest-chip mm-digest-chip--\$\{itemKind\}`/);

  // The primary action lives in the footer.
  assert.match(hr, /className: "mm-digest-primary"/);
});

test('the card has exactly one digest heading', () => {
  const hr = hrSource(readQbank());

  assert.equal(count(hr, /AI digest of missed questions/g), 1, 'one h2-equivalent title');
  assert.match(hr, /s\.jsx\("h2", \{\s*className: "mm-digest-title"/);
  assert.doesNotMatch(hr, /## Wrong-answer digest/);
  assert.doesNotMatch(hr, /RenderAIMessageMarkdown\(digestState\.text\)/);
});

test('the rendered digest is bounded by a scroll container', () => {
  const hr = hrSource(readQbank());

  assert.match(hr, /maxHeight: "60vh"/);
  assert.match(hr, /overflowY: "auto"/);
  assert.match(hr, /overscrollBehavior: "contain"/);
});

test('a Copy action copies the plain digest text and each group', () => {
  const hr = hrSource(readQbank());

  assert.match(hr, /const copyDigestText = async \(text, copyKey = "digest"\) => \{/);
  assert.match(hr, /await navigator\.clipboard\.writeText\(value\)/);
  assert.match(hr, /onClick: \(\) => copyDigestText\(digestState\.text\)/);
  assert.match(hr, /children: "digest" === digestCopied \? "Copied" : "Copy"/);
  assert.match(hr, /copyDigestText\(groupFailed \? `\$\{result\.label \|\| result\.groupKey\}: \$\{groupErrorText\}` : result\.text, `group-\$\{groupIndex\}`\)/);
});

test('manual Save to notes builds the note and calls createNote with the digest context', () => {
  const hr = hrSource(readQbank());
  const save = sliceBetween(hr, 'const saveDigestNote', 'i.useEffect(() => () => digestAbortRef');

  assert.match(save, /const note = digestToNote\(\{\s*groups: groups,\s*title: title,\s*system: system\s*\}\)/);
  assert.match(hr, /digestHasNoteContent && s\.jsx\("button", \{[\s\S]*?onClick: \(\) => saveDigestNote\(\),[\s\S]*?children: "Save to notes"/);

  const create = sliceBetween(save, 'await Notes.createNote({', 'if (auto) setDigestSaveNotice');
  assert.match(create, /title: note\.title/);
  assert.match(create, /content: note\.content/);
  assert.match(create, /tags: \[ "AI", "Digest" \]/);
  assert.match(create, /topicId: null/);
  assert.match(create, /subtopicId: null/);
  assert.match(create, /contextType: "digest"/);
  assert.match(create, /contextId: String\(sessionId \|\| ""\)/);
  assert.match(create, /contextTitle: title/);
  assert.doesNotMatch(create, /content: digestState\.text/, 'never stores the markdown summary');

  assert.match(save, /else it\.success\("Saved to notes"\)/);
});

test('auto-save is off by default and only runs for a completed digest', () => {
  const hr = hrSource(readQbank());

  // The key is read, never written, at save time; absent means off.
  assert.equal(count(hr, /Ze\.autoSaveDigest/g), 1);
  assert.match(hr, /if \("1" !== safeLocalStorage\.getItem\(Ze\.autoSaveDigest\)\) return;/);

  // Only a finished run qualifies: running and aborted (cancelled) runs never reach the save.
  assert.match(hr, /if \("done" !== digestState\.status \|\| 0 === digestState\.results\.length\) return;/);
  assert.match(hr, /status: controller\.signal\.aborted \? "cancelled" : "done"/);
});

test('auto-save runs once per run keyed by the results identity', () => {
  const hr = hrSource(readQbank());

  assert.match(hr, /const digestAutoSaveRef = i\.useRef\(null\)/);
  assert.match(hr, /if \(digestAutoSaveRef\.current === digestState\.results\) return;/);
  assert.match(hr, /digestAutoSaveRef\.current = digestState\.results;/);
  assert.match(hr, /saveDigestNote\(\{ auto: true \}\)/);
  assert.match(hr, /\}, \[ digestState\.status, digestState\.results \]\)/);
});

test('a failure-only run is never saved', () => {
  const hr = hrSource(readQbank());

  assert.match(hr, /if \(digestState\.results\.every\(result => result\.error\)\) return;/);
  assert.match(hr, /const digestHasNoteContent = digestState\.results\.some\(result => !result\.error && String\(result\.text \|\| ""\)\.trim\(\)\)/);
  assert.match(hr, /digestState\.results\.filter\(result => !result\.error\)\.map\(result => \(\{/);
});

test('auto-save shows a quiet footer line instead of a toast', () => {
  const hr = hrSource(readQbank());
  const save = sliceBetween(hr, 'const saveDigestNote', 'i.useEffect(() => () => digestAbortRef');

  assert.match(save, /if \(auto\) setDigestSaveNotice\("Saved to notes"\);\s*else it\.success\("Saved to notes"\)/);
  assert.match(hr, /digestSaveNotice && s\.jsx\("span", \{\s*role: "status",\s*children: digestSaveNotice\s*\}\)/);
});

test('empty formatted content is skipped with a reason', () => {
  const hr = hrSource(readQbank());
  const save = sliceBetween(hr, 'const saveDigestNote', 'i.useEffect(() => () => digestAbortRef');

  assert.match(save, /if \(!note\.content\) \{/);
  assert.match(save, /setDigestSaveNotice\("Not saved: the digest was empty\."\)/);
  assert.match(save, /it\.error\("Could not save the note: the digest was empty\."\)/);
});

test('a save error is caught and leaves the card usable', () => {
  const hr = hrSource(readQbank());
  const save = sliceBetween(hr, 'const saveDigestNote', 'i.useEffect(() => () => digestAbortRef');

  assert.match(save, /const saveDigestNote = async \(\{ auto = false \} = \{\}\) => \{\s*try \{/);
  assert.match(save, /await Notes\.createNote\(/);
  assert.match(save, /catch \(error\) \{/);
  assert.match(save, /it\.error\("Could not save the note\."\)/);
  assert.match(save, /return false;/);
  assert.doesNotMatch(save, /throw error/);
  assert.doesNotMatch(save, /setDigestState/, 'a failed save never clears the digest');
});

test('the lookup reads stem, explanation, correct answer and the chosen answer', () => {
  const lookup = lookupSource(readQbank());

  assert.match(lookup, /stem: question\.question_text \|\| question\.stem \|\| ""/);
  assert.match(lookup, /explanation: question\.explanation \|\| ""/);
  assert.match(lookup, /correctAnswer: correctOption\?\.answer_text \|\| correctOption\?\.text \|\| question\.correct_answer \|\| ""/);
  assert.match(lookup, /chosenAnswer: chosenOption\?\.answer_text \|\| chosenOption\?\.text \|\| \(null == selected \? "" : String\(selected\)\)/);
});

test('the running counter is a polite live region and the error is an alert', () => {
  const hr = hrSource(readQbank());

  assert.match(hr, /"aria-busy": "running" === digestState\.status/);
  assert.match(hr, /role: "status",\s*"aria-live": "polite"/);
  assert.match(hr, /className: "w-3 h-3 animate-spin"/);

  const error = sliceBetween(hr, 'digestState.error && s.jsx("p", {', 'digestState.results.length > 0 &&');
  assert.match(error, /role: "alert"/);
  assert.match(error, /color: "var\(--incorrect\)"/);
  assert.doesNotMatch(error, /#ef4444/, 'the hard-coded red is gone');
});

test('all three session results screens pass the digest lookup', () => {
  const src = readQbank();

  assert.equal(
    count(src, /digestLookup: buildBlockDigestLookup\(questions, answersByQuestionId, selectedAnswerByIndex\)/g),
    3,
    'one per session screen (three appearances, three results screens)'
  );
});
