// ai-missed-flashcards-ui.test.cjs - the missed-question flashcard feature as
// wired into the qbank results screen and the shared flashcard deck store.
//
// The pure helpers are exercised directly. The batch orchestration is
// extracted from qbank.js and driven with fake AI/parse/save functions, so its
// sequential, abortable and failure-isolated behaviour is tested for real.
// The deck write path is extracted from FlashcardViewer.js and driven with a
// fake deck/card store. The remaining assertions are source-level wiring
// checks (the app modules themselves cannot be imported under Node).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const read = (...parts) => fs.readFileSync(path.join(process.cwd(), ...parts), 'utf8');
const readQbank = () => read('public', 'assets', 'qbank.js');
const readViewer = () => read('public', 'assets', 'FlashcardViewer.js');

const sliceBetween = (src, start, end) => {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `missing anchor: ${start}`);
  const to = src.indexOf(end, from + start.length);
  assert.ok(to > from, `missing end anchor: ${end}`);
  return src.slice(from, to);
};

const MISSED_MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-missed-flashcards.js');
let missed = null;
const loadMissed = () => {
  if (!missed) missed = import(pathToFileURL(MISSED_MODULE).href);
  return missed;
};

// Run a marked block of source in a tiny sandbox and return one binding from it.
function loadBlock(source, startMarker, endMarker, expression, globals = {}) {
  const block = sliceBetween(source, startMarker, endMarker);
  const context = { ...globals, result: null };
  vm.runInNewContext(`${block}\nresult = ${expression};`, context);
  return context.result;
}

// ---- selection from a real session result set -----------------------------

test('a session result set selects only wrong answered rows', async () => {
  const { selectMissedQuestions } = await loadMissed();
  const rows = [
    { questionId: 'q-1', isCorrect: false, omitted: false },
    { questionId: 'q-2', isCorrect: true, omitted: false },
    { questionId: 'q-3', isCorrect: null, omitted: true },
    { questionId: 'q-1', isCorrect: false, omitted: false },
  ];
  const result = selectMissedQuestions(rows, new Set(), { maxCards: 20 });
  assert.deepEqual(result.selected.map((row) => row.questionId), ['q-1']);
  assert.equal(result.skippedOmitted, 1);
  assert.equal(result.total, 1);
  assert.equal(result.capped, false);
});

test('saved cards are skipped and the cap is MISSED_CARD_LIMITS.maxCards', async () => {
  const { selectMissedQuestions, MISSED_CARD_LIMITS } = await loadMissed();
  const saved = selectMissedQuestions([{ questionId: 'q-1', isCorrect: false }], new Set(['q-1']));
  assert.deepEqual(saved.selected, []);
  assert.equal(saved.skippedAlreadySaved, 1);

  const rows = Array.from({ length: MISSED_CARD_LIMITS.maxCards + 4 }, (_, index) => ({
    questionId: `q-${index}`,
    isCorrect: false,
  }));
  const capped = selectMissedQuestions(rows, new Set(), { maxCards: MISSED_CARD_LIMITS.maxCards });
  assert.equal(capped.selected.length, MISSED_CARD_LIMITS.maxCards);
  assert.equal(capped.capped, true);
});

test('card metadata carries the AI/Missed/system/session tags', async () => {
  const { cardMetadata } = await loadMissed();
  const meta = cardMetadata({ question: { id: 'q-9' }, system: 'Cardiology', bankKey: 'bank-a' });
  const date = new Date(meta.createdAt).toISOString().slice(0, 10);
  assert.deepEqual(meta.tags, ['AI', 'Missed', 'Cardiology', `Session ${date}`]);
  assert.equal(meta.questionId, 'q-9');
  assert.equal(meta.bankKey, 'bank-a');
});

// ---- batch orchestration (extracted from qbank.js) -----------------------

const loadBatch = () =>
  loadBlock(readQbank(), '// missed-card-batch:start', '// missed-card-batch:end', 'runMissedCardBatch');

const okCard = { ok: true, front: 'F', back: 'B', error: '' };

test('the batch is sequential: one request at a time, in input order', async () => {
  const run = loadBatch();
  const seen = [];
  const progress = [];
  let active = 0;
  let maxActive = 0;

  const result = await run({
    items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    generate: async (item) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      seen.push(item.id);
      await Promise.resolve();
      active -= 1;
      return 'raw';
    },
    parse: () => okCard,
    save: () => true,
    signal: new AbortController().signal,
    onProgress: (current, total) => progress.push([current, total]),
  });

  assert.deepEqual(seen, ['a', 'b', 'c']);
  assert.equal(maxActive, 1, 'two requests ran at once');
  assert.deepEqual({ ...result }, { total: 3, saved: 3, failed: 0, stopped: false });
  assert.deepEqual(progress, [[1, 3], [2, 3], [3, 3]]);
});

test('the batch is abortable: no new request starts after Stop', async () => {
  const run = loadBatch();
  const controller = new AbortController();
  let calls = 0;

  const result = await run({
    items: [1, 2, 3],
    generate: async () => {
      calls += 1;
      if (calls === 1) controller.abort();
      return 'raw';
    },
    parse: () => okCard,
    save: () => true,
    signal: controller.signal,
  });

  assert.equal(calls, 1);
  assert.equal(result.stopped, true);
});

test('a failed parse is never saved and never stops the batch', async () => {
  const run = loadBatch();
  const saved = [];
  let parses = 0;

  const result = await run({
    items: ['first', 'second'],
    generate: async () => 'raw',
    parse: () => (++parses === 1 ? { ok: false, front: '', back: '', error: 'bad' } : okCard),
    save: (item, card) => {
      saved.push([item, card]);
      return true;
    },
  });

  assert.deepEqual(saved.map(([item]) => item), ['second']);
  assert.equal(result.saved, 1);
  assert.equal(result.failed, 1);
});

test('a failed request is counted and the next card still runs', async () => {
  const run = loadBatch();
  const result = await run({
    items: [1, 2],
    generate: async (item) => {
      if (item === 1) throw new Error('boom');
      return 'raw';
    },
    parse: () => okCard,
    save: () => true,
  });

  assert.deepEqual({ ...result }, { total: 2, saved: 1, failed: 1, stopped: false });
});

test('a rejected card write is counted as failed, not saved', async () => {
  const run = loadBatch();
  const result = await run({
    items: [1],
    generate: async () => 'raw',
    parse: () => okCard,
    save: () => null,
  });

  assert.equal(result.saved, 0);
  assert.equal(result.failed, 1);
});

// ---- shared deck/card write path (extracted from FlashcardViewer.js) ------

const loadDeckHelpers = () => {
  const store = { decks: [], cards: [] };
  const helpers = loadBlock(
    readViewer(),
    '// ai-missed-deck:start',
    '// ai-missed-deck:end',
    '{ ensureAiMissedDeck, saveAiMissedFlashcard }',
    {
      readNotebookCategories: () => store.decks.slice(),
      addNotebookCategory: (deck) => store.decks.unshift(deck),
      readDeckCategories: () => store.cards.slice(),
      addDeckCategory: (card) => store.cards.unshift(card),
      findCategoryById: (id) => store.cards.find((card) => card.id === id),
    }
  );
  return { ...helpers, store };
};

test('the AI deck is created once and reused', () => {
  const { ensureAiMissedDeck, store } = loadDeckHelpers();
  const first = ensureAiMissedDeck();
  assert.equal(first.name, 'AI - Missed questions');
  assert.equal(store.decks.length, 1);

  const second = ensureAiMissedDeck();
  assert.equal(second.id, first.id);
  assert.equal(store.decks.length, 1);
});

test('a saved AI card lands in the AI deck with its metadata and tags', () => {
  const { saveAiMissedFlashcard, store } = loadDeckHelpers();
  const metadata = {
    id: 'card-1',
    tags: ['AI', 'Missed', 'Cardiology'],
    questionId: 'q-1',
    bankKey: 'bank-a',
    createdAt: 123,
  };

  const saved = saveAiMissedFlashcard({ front: '<b>Front</b>', back: 'Back', metadata });

  assert.equal(saved.card.id, 'card-1');
  assert.equal(store.cards.length, 1);
  const card = store.cards[0];
  assert.equal(card.deckId, saved.deck.id);
  assert.equal(card.frontHtml, '<b>Front</b>');
  assert.equal(card.backHtml, 'Back');
  assert.deepEqual(card.tags, ['AI', 'Missed', 'Cardiology']);
  assert.equal(card.questionId, 'q-1');
});

test('the deck appears in the viewer list and cards keep their tags', () => {
  const viewer = readViewer();
  // getUserDecks() lists every deck in the shared store, so the AI deck shows
  // up beside the manual ones without special-casing.
  assert.match(viewer, /getUserDecks\(\) \{[\s\S]*?o\.getItem\("flashcardDecks"\)/);
  assert.match(viewer, /getUserFlashcardsByDeck\([\s\S]*?o\.getItem\("flashcards"\)/);
  assert.match(viewer, /tags: Array\.isArray\(t\.tags\) \? t\.tags : \[\]/);
  assert.match(viewer, /ensureAiMissedDeck, saveAiMissedFlashcard/);
});

// ---- qbank wiring --------------------------------------------------------

test('qbank selects missed cards with the shared helpers and the saved keys', () => {
  const qbank = readQbank();
  assert.match(qbank, /selectMissedQuestions, buildMissedCardInput, parseMissedCardResponse, cardMetadata, MISSED_CARD_LIMITS[\s\S]*?from "\.\/ai-missed-flashcards\.js"/);
  assert.match(qbank, /readDeckCategories as readFlashcardDeckCategories, saveAiMissedFlashcard[\s\S]*?from "\.\/FlashcardViewer\.js"/);

  const plan = sliceBetween(qbank, 'const planMissedCards = () => {', 'const stopMissedCards = () => {');
  assert.match(plan, /selectMissedQuestions\(missedQuestionRows\(questions\), savedMissedQuestionIds\(bankKey\)/);
  assert.match(plan, /maxCards: MISSED_CARD_LIMITS\.maxCards/);
});

test('qbank reads saved keys from the real flashcard deck store', () => {
  const saved = sliceBetween(readQbank(), 'function savedMissedQuestionIds(', 'const MISSED_CARD_PROMPT_HASH');
  assert.match(saved, /readFlashcardDeckCategories\(\)/);
  assert.match(saved, /card\?\.questionId/);
  assert.match(saved, /card\?\.bankKey/);
});

test('each card uses the bounded input and the flashcard.missed prompt', () => {
  const qbank = readQbank();
  const generate = sliceBetween(qbank, 'generate: (row, options) => {', 'parse: parseMissedCardResponse,');
  assert.match(generate, /buildMissedCardInput\(\{/);
  assert.match(generate, /questionId: row\.questionId/);
  assert.match(generate, /contextText: detail\?\.stem/);
  assert.match(generate, /explanation: detail\?\.explanation/);
  assert.match(generate, /getInternalPrompt\("flashcard\.missed"\)/);
  assert.match(generate, /signal: options\.signal/);
  assert.doesNotMatch(generate, /question: row\.question\b/, 'the whole question object is never sent');
});

test('a card is saved only through cardMetadata and the shared write path', () => {
  const qbank = readQbank();
  const save = sliceBetween(qbank, 'save: (row, card) => {', 'missedCardAbortRef.current = null;');
  assert.match(save, /cardMetadata\(\{/);
  assert.match(save, /bankKey: bankKey/);
  assert.match(save, /sessionId: sessionId/);
  assert.match(save, /promptHash: MISSED_CARD_PROMPT_HASH/);
  assert.match(save, /saveAiMissedFlashcard\(\{ front: card\.front, back: card\.back, metadata: metadata \}\)/);
});

test('the batch is confirmed, shows progress, can be stopped and is toasted', () => {
  const qbank = readQbank();
  assert.match(qbank, /s\.jsx\(Ps, \{/);
  const modal = sliceBetween(qbank, 'isOpen: !!missedCardConfirm', 'onCancel:');
  assert.match(modal, /onConfirm: makeMissedCards/);
  assert.match(modal, /missedCardConfirm\.selected\.length/);

  const card = sliceBetween(qbank, 'children: "AI flashcards from missed questions"', 'className: "rounded-lg shadow-sm"');
  assert.match(card, /role: "progressbar"/);
  assert.match(card, /missedCardRunning \? stopMissedCards : planMissedCards/);
  assert.match(card, /children: missedCardRunning \? "Stop" : "Make AI flashcards"/);
  assert.match(qbank, /const stopMissedCards = \(\) => \{\n        missedCardAbortRef\.current\?\.abort\(\);/);

  const run = sliceBetween(qbank, 'const makeMissedCards = async () => {', 'return s.jsxs("div", {');
  assert.match(run, /it\.success\(`AI flashcards: \$\{summary\}`\)/);
  assert.match(run, /it\.info\(`AI flashcards stopped: \$\{summary\}`\)/);
});
