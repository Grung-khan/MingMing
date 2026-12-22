// qbank-missed-cards-progress.test.cjs - the missed-question flashcard batch
// as a screen-independent run.
//
// The batch runner and the module store are extracted from qbank.js and driven
// with fake AI/parse/save functions, so re-attaching, stopping and per-card
// failure isolation are tested for real. The remaining assertions are
// source-level checks on the one-progress-display UI contract.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const readQbank = () =>
  fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

const sliceBetween = (src, start, end) => {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `missing anchor: ${start}`);
  const to = src.indexOf(end, from + start.length);
  assert.ok(to > from, `missing end anchor: ${end}`);
  return src.slice(from, to);
};

const count = (src, pattern) => (src.match(pattern) || []).length;

// Batch runner + module store in one sandbox, the same scope they share in
// qbank.js. AbortController is a platform global, supplied by the host.
function loadStore() {
  const source = readQbank();
  const batch = sliceBetween(source, '// missed-card-batch:start', '// missed-card-batch:end');
  const store = sliceBetween(source, '// missed-card-store:start', '// missed-card-store:end');
  const context = { AbortController, result: null };
  vm.runInNewContext(
    `${batch}\n${store}\nresult = { startMissedCardRun, getMissedCardRun, subscribeMissedCardRun, stopMissedCardRun, missedCardSnapshot, missedCardRuns };`,
    context
  );
  return context.result;
}

const okCard = { ok: true, front: 'F', back: 'B', error: '' };

const waitFor = async (predicate) => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail('condition never became true');
};

// ---- UI contract ----------------------------------------------------------

test('the card shows exactly one progress display: the bar and its one label', () => {
  const qbank = readQbank();
  const card = sliceBetween(
    qbank,
    'children: "AI flashcards from missed questions"',
    'className: "rounded-lg shadow-sm"'
  );

  assert.equal(count(card, /role: "progressbar"/g), 1, 'one progressbar');
  assert.equal(count(card, /mm-digest-progress-label/g), 1, 'one progress label');
  // The old header counter and the old footer "Generating n of m" line are gone.
  assert.doesNotMatch(card, /missedCardState\.current, "\/", missedCardState\.total/);
  assert.doesNotMatch(card, /Generating \$\{missedCardState\.current\}/);
  assert.match(
    card,
    /MISSED_CARD_STEP_LABELS\[missedCardState\.step\] \|\| "Working", " · card ", missedCardState\.current, " of ", missedCardState\.total/
  );
});

test('the card is a verbose run log of step, question label and outcome', () => {
  const qbank = readQbank();
  const card = sliceBetween(
    qbank,
    'children: "AI flashcards from missed questions"',
    'className: "rounded-lg shadow-sm"'
  );

  assert.match(card, /className: "mm-missed-card-log"/);
  assert.match(card, /role: "log"/);
  assert.match(card, /missedCardState\.log\.map\(\(entry, index\) =>/);
  assert.match(card, /className: `mm-missed-card-log-line mm-missed-card-log-line--\$\{entry\.step\}`/);
  assert.match(card, /className: "mm-missed-card-log-step"/);
  assert.match(card, /className: "mm-missed-card-log-label"/);
  assert.match(card, /className: "mm-missed-card-log-message"/);
});

test('the screen re-attaches to the module store and never aborts on unmount', () => {
  const qbank = readQbank();

  assert.match(qbank, /const \[missedCardState, setMissedCardState\] = i\.useState\(\(\) => missedCardSnapshot\(getMissedCardRun\(sessionId\)\)\)/);
  assert.match(qbank, /return subscribeMissedCardRun\(sessionId, snapshot => setMissedCardState\(snapshot\)\)/);

  const hr = sliceBetween(qbank, 'function Hr(', 'function qbankHtmlTableTarget(');
  assert.doesNotMatch(hr, /missedCardAbortRef/);
  assert.doesNotMatch(hr, /\(\) => missedCard\w*\.abort/);
});

// ---- store behaviour ------------------------------------------------------

test('step transitions are logged: selecting, generating, parsing, saving, saved, done', async () => {
  const store = loadStore();
  const run = store.getMissedCardRun('s-steps');
  const snapshots = [];
  store.subscribeMissedCardRun('s-steps', (snapshot) => snapshots.push(snapshot));

  const result = await store.startMissedCardRun({
    sessionId: 's-steps',
    items: [{ questionId: 'q-1', system: 'Cardiology', topic: 'Heart failure' }],
    generate: async () => 'raw',
    parse: () => okCard,
    save: () => true,
  });

  assert.deepEqual(Array.from(run.log, (entry) => entry.step), [
    'selecting',
    'generating',
    'parsing',
    'saving',
    'saved',
    'done',
  ]);
  // Verbose: the question is named by system/topic, never by its stem.
  assert.equal(run.log.find((entry) => entry.step === 'generating').label, 'Cardiology · Heart failure');
  assert.equal(run.status, 'done');
  assert.deepEqual({ ...result }, { total: 1, saved: 1, failed: 0, stopped: false, skipped: 0 });
  assert.ok(snapshots.some((snapshot) => 'parsing' === snapshot.step), 'subscribers saw the parsing step');
});

test('one failed card is recorded with its reason and the batch continues', async () => {
  const store = loadStore();
  const run = store.getMissedCardRun('s-fail');

  const result = await store.startMissedCardRun({
    sessionId: 's-fail',
    items: [
      { questionId: 'q-1', system: 'Cardiology', topic: 'Heart failure' },
      { questionId: 'q-2', system: 'Nephrology', topic: 'AKI' },
    ],
    generate: async (row) => {
      if (row.questionId === 'q-1') throw new Error('boom');
      return 'raw';
    },
    parse: () => okCard,
    save: () => true,
  });

  assert.equal(run.outcomes.length, 2);
  assert.deepEqual({ ...run.outcomes[0] }, {
    questionId: 'q-1',
    label: 'Cardiology · Heart failure',
    status: 'failed',
    reason: 'boom',
  });
  assert.deepEqual({ ...run.outcomes[1] }, {
    questionId: 'q-2',
    label: 'Nephrology · AKI',
    status: 'saved',
    reason: '',
  });
  assert.ok(run.log.some((entry) => 'failed' === entry.step && 'boom' === entry.message));
  assert.deepEqual({ ...result }, { total: 2, saved: 1, failed: 1, stopped: false, skipped: 0 });
});

test('re-mounting re-attaches to the live run without starting a second one', async () => {
  const store = loadStore();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let calls = 0;
  const generate = async () => {
    calls += 1;
    await gate;
    return 'raw';
  };

  const first = store.startMissedCardRun({
    sessionId: 's-remount',
    items: [{ questionId: 'q-1', system: 'Cardiology' }],
    generate,
    parse: () => okCard,
    save: () => true,
  });

  // The screen unmounts (no listener) and mounts again: it reads the store.
  const snapshots = [];
  const unsubscribe = store.subscribeMissedCardRun('s-remount', (snapshot) => snapshots.push(snapshot));
  assert.equal(store.missedCardSnapshot(store.getMissedCardRun('s-remount')).running, true);

  // Returning never starts a new run: the second call joins the same promise.
  const second = store.startMissedCardRun({
    sessionId: 's-remount',
    items: [{ questionId: 'q-1', system: 'Cardiology' }],
    generate: async () => {
      throw new Error('a second run must never start');
    },
    parse: () => okCard,
    save: () => true,
  });
  assert.equal(second, first);
  assert.equal(calls, 1);

  release();
  await first;
  unsubscribe();

  assert.equal(calls, 1);
  assert.ok(snapshots.some((snapshot) => snapshot.running), 'the re-attached view saw the running state');
  assert.equal(snapshots.at(-1).status, 'done');
});

test('Stop works from a re-attached view and reports skipped cards', async () => {
  const store = loadStore();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let calls = 0;

  const promise = store.startMissedCardRun({
    sessionId: 's-stop',
    items: [
      { questionId: 'q-1', system: 'Cardiology' },
      { questionId: 'q-2', system: 'Nephrology' },
      { questionId: 'q-3', system: 'Pulmonology' },
    ],
    generate: async () => {
      calls += 1;
      if (calls > 1) await gate;
      return 'raw';
    },
    parse: () => okCard,
    save: () => true,
  });

  await waitFor(() => calls === 2);
  // A fresh mount subscribes, then the user presses Stop in that view.
  const snapshots = [];
  const unsubscribe = store.subscribeMissedCardRun('s-stop', (snapshot) => snapshots.push(snapshot));
  store.stopMissedCardRun('s-stop');
  release();
  const result = await promise;
  unsubscribe();

  assert.equal(result.stopped, true);
  assert.equal(calls, 2, 'no third request started after Stop');
  const run = store.getMissedCardRun('s-stop');
  assert.equal(run.status, 'stopped');
  assert.equal(run.saved, 1);
  assert.equal(run.failed, 0);
  assert.equal(run.skipped, 2);
  assert.ok(snapshots.some((snapshot) => 'stopped' === snapshot.step));
});

test('a run is keyed by session id: another session has its own state', async () => {
  const store = loadStore();
  await store.startMissedCardRun({
    sessionId: 'session-a',
    items: [{ questionId: 'q-1' }],
    generate: async () => 'raw',
    parse: () => okCard,
    save: () => true,
  });

  const other = store.missedCardSnapshot(store.getMissedCardRun('session-b'));
  assert.equal(other.status, 'idle');
  assert.equal(other.total, 0);
  assert.equal(other.log.length, 0);
});
