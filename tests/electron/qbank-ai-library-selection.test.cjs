const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Per-bank AI library selection in the three question-bank session screens:
// the shared hook, its persistence, lazy registration and the AI tab header
// controls. Source-level assertions, matching the other qbank AI tests. The
// tool session and citation wiring are a later commit.

const readQbank = () =>
  fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

const sliceBetween = (src, start, end) => {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `missing anchor: ${start}`);
  const to = src.indexOf(end, from);
  assert.ok(to > from, `missing end anchor: ${end}`);
  return src.slice(from, to);
};

const count = (src, pattern) => (src.match(pattern) || []).length;

const selectionHook = (src) =>
  sliceBetween(src, 'function useAiLibrarySelection(', '// The switch is on exactly when');
const aiTabUi = (src) =>
  sliceBetween(src, 'function AiTabContent(', '// ---- Question Display & Chat Panel ----');

test('the selection hook imports the pure helpers it composes', () => {
  const src = readQbank();

  assert.match(src, /import \{ getBankLibraryKey \} from "\.\/qbank-ai-map\.js";/);
  assert.match(
    src,
    /import \{ isAiLibraryAvailable, libraryOptionsFromResources, resolveSavedLibrary \} from "\.\/ai-library-grounding\.js";/
  );
  // The prefetch import line stays byte-identical for the prefetch wiring test.
  assert.match(src, /import \{ isBankPrefetchEnabled, setBankAiSettings \} from "\.\/qbank-ai-map\.js";/);
});

test('all three session screens mount the shared selection hook once', () => {
  const src = readQbank();

  assert.equal(
    count(src, /useAiLibrarySelection\(\{ progressKey: progressKey, bankId: bankId \}\)/g),
    3,
    'one hook per session screen'
  );

  const screens = [
    src.slice(src.indexOf('const AmbossSessionScreen'), src.indexOf('function UWorldSessionScreen')),
    src.slice(src.indexOf('function UWorldSessionScreen'), src.indexOf('function MingmingSessionScreen')),
    src.slice(src.indexOf('function MingmingSessionScreen')),
  ];
  for (const screen of screens) {
    assert.ok(screen.length > 0, 'screen slice is not empty');
    assert.match(screen, /aiLibrary = useAiLibrarySelection\(/);
    assert.match(screen, /libraryOptions: aiLibrary\.options/);
    assert.match(screen, /onSelectLibrary: aiLibrary\.chooseLibrary/);
    assert.match(screen, /onToggleLibrary: \(\) => toggleAiLibrarySelection\(aiLibrary\)/);
  }
});

test('the saved library resolves against the catalog and never auto-activates', () => {
  const hook = selectionHook(readQbank());

  // Catalog: the same accessor MedicalLibraryPanel uses.
  assert.match(hook, /rt\.getCatalog\(\)/);
  assert.match(hook, /const base = isSupported \? libraryOptionsFromResources\(catalog\) : \[\];/);
  assert.match(hook, /const \{ option, missingKey \} = resolveSavedLibrary\(/);
  assert.match(hook, /savedKey/);
  assert.match(hook, /getBankLibraryKey\(progressKey\)/);

  // A publisher match only labels the option; nothing writes a choice.
  assert.match(hook, /bankIdentity\(bankResource\)/);
  assert.match(hook, /resolveLibrarySelection\(identity\.key, listReaderLibraries\(catalog\), readLibraryMap\(\)\)/);
  assert.match(hook, /suggested: true/);
  assert.equal(count(hook, /setBankAiSettings\(/g), 1, 'the only write is the user choice');
});

test('availability is guarded: no catalog read, registration or error when unsupported', () => {
  const hook = selectionHook(readQbank());

  assert.match(hook, /const isSupported = isAiLibraryAvailable\(\);/);
  assert.match(hook, /i\.useEffect\(\(\) => \{\s*if \(!isSupported\) return;/);
  assert.match(hook, /if \(!isSupported \|\| !optionKey\) \{/);
  assert.match(hook, /const savedKey = isSupported \? libraryKey : null;/);
  assert.match(hook, /libraryKey: savedKey/);
  assert.match(hook, /missingKey: catalogReady \? missingKey : null/);
});

test('one selected library is registered lazily and failures stay in state', () => {
  const hook = selectionHook(readQbank());

  assert.match(hook, /const dbId = await ft\.registerLocalDatabase\(optionKey\);/);
  assert.match(hook, /let config = ft\.getConfig\(optionKey\);/);
  assert.match(
    hook,
    /ft\.registerDatabase\(buildReferenceLibraryConfig\(optionResource, optionKey\)\);/
  );
  assert.match(hook, /config = ft\.getConfig\(optionKey\);/);
  assert.match(hook, /setSelected\(\{\s*key: optionKey,/);
  assert.match(hook, /dbId: dbId,/);
  assert.match(hook, /config: config \|\| null/);
  assert.match(hook, /setError\("Could not open the selected library\."\)/);
  assert.match(hook, /catch \(err\)/);
  assert.match(hook, /error: error/);
});

test('choosing persists through the per-bank AI map and an empty key clears', () => {
  const hook = selectionHook(readQbank());

  assert.match(hook, /const next = typeof key === "string" \? key\.trim\(\) : "";/);
  assert.match(hook, /setBankAiSettings\(progressKey, \{ libraryKey: next \|\| null \}\)/);
  assert.match(hook, /if \(!stored\.libraryKey\) \{\s*setSelected\(null\);\s*setError\(null\);/);
  assert.match(hook, /chooseLibrary: chooseLibrary/);
});

test('the AI tab header renders the library picker, switch and captions', () => {
  const ui = aiTabUi(readQbank());

  for (const prop of [
    'libraryOptions: libraryOptions = []',
    'libraryKey: libraryKey = null',
    'libraryEnabled: libraryEnabled = !1',
    'libraryBusy: libraryBusy = !1',
    'libraryMissingKey: libraryMissingKey = null',
    'libraryError: libraryError = null',
    'onSelectLibrary: onSelectLibrary',
    'onToggleLibrary: onToggleLibrary',
  ]) {
    assert.ok(ui.includes(prop), `missing prop ${prop}`);
  }

  assert.match(ui, /children: "No library"/);
  assert.match(ui, /libraryOptions\.map\(option => s\.jsx\("option"/);
  assert.match(ui, /onChange: e => onSelectLibrary && onSelectLibrary\(e\.target\.value\)/);
  assert.match(ui, /role: "switch"/);
  assert.match(ui, /"aria-checked": !!libraryEnabled/);
  assert.match(ui, /disabled: isLoading \|\| libraryBusy,/);
  assert.match(ui, /onClick: onToggleLibrary/);
  assert.match(ui, /Saved library "\$\{libraryMissingKey\}" is not installed/);
  assert.match(ui, /children: libraryError/);
  // No disclaimer is repeated in the chat.
  assert.doesNotMatch(ui, /medical advice, diagnosis, or treatment/);
});

test('the switch is on exactly when a key is stored and its handlers persist', () => {
  const src = readQbank();
  const toggle = sliceBetween(src, 'function toggleAiLibrarySelection(', '// ---- AI explanation (manual) ----');

  assert.match(toggle, /if \(aiLibrary\.libraryKey != null\) return void aiLibrary\.chooseLibrary\(null\);/);
  assert.match(toggle, /const first = aiLibrary\.options\[0\];/);
  assert.match(toggle, /if \(first\) aiLibrary\.chooseLibrary\(first\.key\);/);

  for (const pattern of [
    /libraryEnabled: aiLibrary\.libraryKey != null/g,
    /libraryOptions: aiLibrary\.options/g,
    /libraryBusy: aiLibrary\.busy/g,
    /libraryMissingKey: aiLibrary\.missingKey/g,
    /libraryError: aiLibrary\.error/g,
  ]) {
    assert.equal(count(src, pattern), 3, `missing wiring for ${pattern}`);
  }
});
