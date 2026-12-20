// flashcard-progress.test.cjs - behavioural tests for the flashcard SM-2
// scheduler and the progress API that wraps it.
//
// FlashcardScheduler.reviewCard() is pure: (card, rating) -> next card state.
// These tests pin the transitions so a refactor cannot silently change the
// schedule - new-card ratings, learning steps, review interval growth, lapse
// reset, the ease floor - plus formatInterval's unit boundaries.
//
// flashcardProgressService.js is loaded through the shared harness
// (module-hook.mjs, with the browser-only app barrel mapped to
// index-stub.mjs) so the same module graph the app boots resolves in Node.
// No Tauri bridge is present, so the user-data repository stays on raw
// localStorage - the fake below is the whole store.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { register } = require('node:module');

const FIXTURES = path.join(__dirname, 'fixtures');
const ASSETS = path.join(process.cwd(), 'public', 'assets');

process.env.MM_TEST_STUBS = JSON.stringify({ './index.js': 'index-stub.mjs' });
register(pathToFileURL(path.join(FIXTURES, 'module-hook.mjs')));

// --- fake browser --------------------------------------------------------

function makeLocalStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    get length() {
      return map.size;
    },
    key(i) {
      return [...map.keys()][i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    keys() {
      return [...map.keys()];
    },
  };
}

function installGlobals(ls) {
  const loc = { origin: 'test://app', protocol: 'http:', hostname: 'localhost', port: '80', pathname: '/' };
  globalThis.window = {
    location: loc,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
    matchMedia: () => ({ matches: false, addEventListener: () => {}, addListener: () => {} }),
  };
  globalThis.location = loc;
  globalThis.localStorage = ls;
}

const MIN = 1 / 1440; // one minute, in days

function close(actual, expected, label) {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    `${label}: expected ${expected} days, got ${actual}`
  );
}

// --- module under test ---------------------------------------------------

let Scheduler;
let service;

test.before(async () => {
  installGlobals(makeLocalStorage());
  const mod = await import(pathToFileURL(path.join(ASSETS, 'flashcardProgressService.js')).href);
  Scheduler = mod.FlashcardScheduler;
  service = mod.flashcardProgressService;
});

test.beforeEach(() => {
  installGlobals(makeLocalStorage());
});

// --- new card ------------------------------------------------------------

test('a new card rated again starts learning at the first step', () => {
  const result = Scheduler.reviewCard({}, 1);
  assert.equal(result.state, 'learning');
  assert.equal(result.learning_step, 0);
  assert.equal(result.repetitions, 0);
  assert.equal(result.ease_factor, 2.5);
  close(result.interval_days, MIN, 'again on a new card is the 1-minute step');
});

test('a new card rated hard starts learning at half the first step', () => {
  const result = Scheduler.reviewCard({}, 2);
  assert.equal(result.state, 'learning');
  assert.equal(result.learning_step, 0);
  // The hard delay at step 0 is the mean of the learning delays: (1 + 10) / 2.
  close(result.interval_days, (5.5 * MIN), 'hard on a new card is 5.5 minutes');
});

test('a new card rated good jumps to the second learning step', () => {
  const result = Scheduler.reviewCard({}, 3);
  assert.equal(result.state, 'learning');
  assert.equal(result.learning_step, 1);
  assert.equal(result.repetitions, 1);
  close(result.interval_days, 10 * MIN, 'good on a new card is the 10-minute step');
});

test('a new card rated easy graduates straight to review', () => {
  const result = Scheduler.reviewCard({}, 4);
  assert.equal(result.state, 'review');
  assert.equal(result.interval_days, 4);
  assert.equal(result.repetitions, 1);
});

// --- learning steps ------------------------------------------------------

test('good advances a learning card one step', () => {
  const result = Scheduler.reviewCard({ state: 'learning', learning_step: 0, repetitions: 0 }, 3);
  assert.equal(result.state, 'learning');
  assert.equal(result.learning_step, 1);
  close(result.interval_days, 10 * MIN, 'the next learning step');
});

test('good on the last learning step graduates the card', () => {
  const result = Scheduler.reviewCard({ state: 'learning', learning_step: 1, repetitions: 1 }, 3);
  assert.equal(result.state, 'review');
  assert.equal(result.learning_step, -1);
  assert.equal(result.interval_days, 1);
  assert.equal(result.repetitions, 1);
});

test('again resets a learning card to the first step', () => {
  const result = Scheduler.reviewCard({ state: 'learning', learning_step: 1, repetitions: 1 }, 1);
  assert.equal(result.state, 'learning');
  assert.equal(result.learning_step, 0);
  assert.equal(result.repetitions, 0);
  close(result.interval_days, MIN, 'again restarts the 1-minute step');
});

test('hard keeps the learning card on its step with the hard delay', () => {
  const onStep0 = Scheduler.reviewCard({ state: 'learning', learning_step: 0, repetitions: 0 }, 2);
  assert.equal(onStep0.learning_step, 0);
  close(onStep0.interval_days, 5.5 * MIN, 'hard at step 0');

  const onStep1 = Scheduler.reviewCard({ state: 'learning', learning_step: 1, repetitions: 1 }, 2);
  assert.equal(onStep1.learning_step, 1);
  close(onStep1.interval_days, 10 * MIN, 'hard at step 1 is the 10-minute delay');
});

// --- review interval growth ---------------------------------------------

test('a review card grows its interval by rating', () => {
  const card = { state: 'review', interval_days: 10, ease_factor: 2.5, repetitions: 3 };

  const hard = Scheduler.reviewCard(card, 2);
  const good = Scheduler.reviewCard(card, 3);
  const easy = Scheduler.reviewCard(card, 4);

  assert.equal(hard.interval_days, 12);
  assert.equal(good.interval_days, 25);
  assert.equal(easy.interval_days, 34);
  assert.ok(hard.interval_days < good.interval_days && good.interval_days < easy.interval_days);
  assert.equal(hard.repetitions, 4);
});

test('an overdue review grows more than an on-time one', () => {
  const onTime = Scheduler.reviewCard(
    { state: 'review', interval_days: 10, ease_factor: 2.5, repetitions: 3 },
    3
  );
  const overdue = Scheduler.reviewCard(
    {
      state: 'review',
      interval_days: 10,
      ease_factor: 2.5,
      repetitions: 3,
      last_review: new Date(Date.now() - 20 * 864e5).toISOString(),
    },
    3
  );
  assert.ok(overdue.interval_days > onTime.interval_days, 'overdue days must lengthen the interval');
});

// --- lapse reset ---------------------------------------------------------

test('again on a review card is a lapse: relearning, one more lapse, original interval kept', () => {
  const result = Scheduler.reviewCard(
    { state: 'review', interval_days: 10, ease_factor: 2.5, repetitions: 4, lapses: 1 },
    1
  );
  assert.equal(result.state, 'relearning');
  assert.equal(result.relearning_step, 0);
  assert.equal(result.lapses, 2);
  assert.equal(result.repetitions, 0);
  assert.equal(result.original_interval, 10);
  assert.equal(result.ease_factor, 2.3);
  close(result.interval_days, 10 * MIN, 'relearning starts at the 10-minute delay');
});

test('good on the relearning step returns to review at 70% of the original interval', () => {
  const result = Scheduler.reviewCard(
    { state: 'relearning', relearning_step: 0, original_interval: 10, repetitions: 0, ease_factor: 2.5 },
    3
  );
  assert.equal(result.state, 'review');
  assert.equal(result.interval_days, 7);
  assert.equal(result.repetitions, 1);
});

// --- ease floor ----------------------------------------------------------

test('the ease factor never drops below 1.3', () => {
  assert.equal(Scheduler.updateEaseFactor(1.3, 1), 1.3);
  assert.equal(Scheduler.updateEaseFactor(1.4, 2), 1.3);
  assert.equal(Scheduler.updateEaseFactor(1.35, 1), 1.3);
});

test('the ease factor moves by rating', () => {
  assert.equal(Scheduler.updateEaseFactor(2.5, 1), 2.3);
  assert.equal(Scheduler.updateEaseFactor(2.5, 2), 2.35);
  assert.equal(Scheduler.updateEaseFactor(2.5, 3), 2.5);
  assert.equal(Scheduler.updateEaseFactor(2.5, 4), 2.65);
});

// --- formatInterval boundaries ------------------------------------------

test('formatInterval picks the unit at each boundary', () => {
  assert.equal(Scheduler.formatInterval(0), '<1m');
  assert.equal(Scheduler.formatInterval(0.5 * MIN), '<1m');
  assert.equal(Scheduler.formatInterval(MIN), '1m');
  assert.equal(Scheduler.formatInterval(30 * MIN), '30m');
  assert.equal(Scheduler.formatInterval(0.25), '6h');
  assert.equal(Scheduler.formatInterval(1), '1d');
  assert.equal(Scheduler.formatInterval(29), '29d');
  assert.equal(Scheduler.formatInterval(30), '1mo');
  assert.equal(Scheduler.formatInterval(364), '12mo');
  assert.equal(Scheduler.formatInterval(365), '1.0y');
  assert.equal(Scheduler.formatInterval(547.5), '1.5y');
});

test('formatInterval switches from minutes to hours at one hour', () => {
  const justUnderAnHour = 1 / 24 - 1e-6;
  assert.ok(Scheduler.formatInterval(justUnderAnHour).endsWith('m'));
  assert.equal(Scheduler.formatInterval(1 / 24), '1h');
});

// --- progress API --------------------------------------------------------

test('the progress API stores one row per card under the single resolver scope', () => {
  const stored = service.reviewCard('card-1', 'deck-a', 3);
  assert.equal(stored.card_id, 'card-1');
  assert.equal(stored.state, 'learning');
  assert.equal(stored.user_id, 'anonymous');
  assert.ok(stored.last_review, 'the review time is stamped');
  assert.ok(stored.next_review, 'the next review is scheduled');

  const all = service.getAllProgress();
  assert.deepEqual(Object.keys(all), ['card-1']);
  assert.equal(service.getCardProgress('card-1').interval_days, stored.interval_days);

  // getProgressScopeId() falls back to "anonymous": the row is scoped by it.
  const keys = globalThis.localStorage.keys();
  assert.ok(keys.includes('flashcard_progress_card_anonymous_card-1'), `unexpected rows: ${keys}`);
});

test('the progress scope is the resolver id, never a second local id', () => {
  globalThis.localStorage.setItem('MM_user_id', 'user-1');
  // A stale legacy id must not open a second scope.
  globalThis.localStorage.setItem('mm_user_id', 'legacy-2');

  service.reviewCard('card-2', 'deck-a', 3);

  const keys = globalThis.localStorage.keys();
  assert.ok(keys.includes('flashcard_progress_card_user-1_card-2'), `the canonical id must scope the row: ${keys}`);
  assert.ok(!keys.some((k) => k.includes('legacy-2')), `no row may be scoped to the legacy id: ${keys}`);
});

test('a second review of the same card updates its row instead of adding one', () => {
  service.reviewCard('card-3', 'deck-a', 4);
  const first = service.getCardProgress('card-3');
  service.reviewCard('card-3', 'deck-a', 3);
  const second = service.getCardProgress('card-3');

  assert.equal(globalThis.localStorage.keys().filter((k) => k.includes('card-3')).length, 1);
  assert.ok(second.interval_days > first.interval_days, 'a review must grow the interval');
});

test('a rejected progress write is reported, not swallowed', async () => {
  const { logger } = await import(pathToFileURL(path.join(ASSETS, 'logger.js')).href);
  const errors = [];
  const originalError = logger.error;
  logger.error = (message, data) => errors.push({ message, data });
  const originalSet = globalThis.localStorage.setItem;
  globalThis.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  let saved;
  try {
    saved = service.saveCardProgress('card-quota', { state: 'review' });
  } finally {
    globalThis.localStorage.setItem = originalSet;
    logger.error = originalError;
  }
  assert.equal(saved, false, 'a rejected write must not be reported as saved');
  assert.ok(errors.length > 0, 'the failure must be logged');
  assert.equal(service.getCardProgress('card-quota'), null, 'nothing may be read back as saved');
});

test('a successful progress write still returns true', () => {
  assert.equal(service.saveCardProgress('card-ok', { state: 'learning' }), true);
  assert.equal(service.getCardProgress('card-ok').state, 'learning');
});
