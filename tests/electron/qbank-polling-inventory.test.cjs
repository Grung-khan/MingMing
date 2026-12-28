"use strict";

// Polling inventory for public/assets/qbank.js (P2 qbank polling/loaders item).
// Every timer site in the file, classified. WHY per class:
//
// CONVERTED (duplicate mechanism, one wait):
//   Three hooks mirrored a value from the non-reactive AI settings store with
//   a private interval each (online-sources key 2s, explanation-persistence
//   1s, AI availability 3s). The store emits no change event and a same-window
//   settings write never fires the cross-document "storage" event, and the
//   settings modal does not remount the mounted screen or blur the window - so
//   an event replacement does not exist within the owned file; polling IS the
//   synchronization. The duplication was the mechanism, not the condition
//   (three different settings), so the three intervals are now one ref-counted
//   1s poller (subscribeAiSettingsPoll) with each hook's focus fast-path kept.
//   Cadence only ever tightens (2s/3s -> 1s); unchanged values bail out in
//   React exactly as before.
//
// KEEP-WITH-JUSTIFICATION (no existing event signals the condition):
//   - Walkthrough generation poll (500ms while loading): isLoading is set by
//     paths that never await the generation promise (question-change reset),
//     the AI client exposes no completion promise for an in-flight id, and the
//     poll reads fresh show/aiSteps state each tick via effect deps. Replacing
//     it needs new state refs and reaches into a client-internal promise map;
//     not provably equivalent, so untouched.
//   - Session clocks + exam block/break countdowns (1s): time passage is the
//     condition; no event exists.
//   - Periodic progress savers (15s x3 screens, 10s exam state): heartbeat
//     writes against crash/kill; unmount writes already exist as backstop.
//   - Dashboard relative-time tick (60s): wall-clock labels while idle.
//   - Bounded retry chains (highlight restore 80/250/500/1000ms with a
//     highlights-synced listener beside it; image-intercept retries at
//     100/200/500/1000ms beside MutationObservers; skin-switch restore
//     re-runs at 150/200/600ms): fixed-delay one-shot retries after a render
//     commit, not open-ended polls. No render-complete event exists for these
//     nodes; the observers that do exist already cover late DOM additions.
//
// NOT POLLING (inventoried, no action): selection/search/preset debounces,
// copied-flag resets, audio-next, tip-close and focus-after-render one-shots,
// and the resource-deleted event listener (debounced, already event-driven).
// No while+sleep retry loops exist in the file.
//
// LOADER DUPLICATION MAP (no merge - see report): AmbossSessionScreen,
// UWorldSessionScreen and MingmingSessionScreen each carry their own
// loadQuestions with the same B4 token-guard shape (monotonic
// questionLoadTokenRef + guard ref + conditional finally) but different
// filter slicing, answer-row mapping and skin state. Unification is a
// rewrite; this pass only asserts the shared guard shape stays present.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const qbankPath = path.join(__dirname, "..", "..", "public", "assets", "qbank.js");
const src = fs.readFileSync(qbankPath, "utf8");

function sliceBetween(start, end, label) {
  const a = src.indexOf(start);
  const b = src.indexOf(end, a + start.length);
  assert.ok(a >= 0, `missing start anchor: ${label}`);
  assert.ok(b > a, `missing end anchor: ${label}`);
  return src.slice(a, b);
}

function count(re) {
  return (src.match(re) || []).length;
}

const pollerSlice = sliceBetween(
  "let aiSettingsPollSubs = null, aiSettingsPollTimer = null;",
  "function useQbankOnlineSession(scopeKey) {",
  "shared AI-settings poller"
);

test("converted: one shared poller replaces the three per-hook intervals", () => {
  assert.equal((pollerSlice.match(/setInterval\(/g) || []).length, 1, "poller owns exactly one interval");
  assert.match(pollerSlice, /\}, 1000\)\);/, "poller cadence is 1000ms");
  assert.match(pollerSlice, /clearInterval\(aiSettingsPollTimer\)/, "poller clears its interval at zero subscribers");
  assert.equal(count(/const unsubscribe = subscribeAiSettingsPoll\(sync\);/g), 2, "online-key and persistence hooks subscribe via unsubscribe handle");
  assert.match(src, /return subscribeAiSettingsPoll\(\(\) => setIsAIAvailable\(geminiClient\.isAvailable\(\)\)\);/, "availability hook subscribes and returns the unsubscribe directly");
});

test("converted: old per-hook intervals and cadences are gone, focus fast-paths kept", () => {
  assert.ok(!src.includes("setInterval(sync, 2e3)"), "online-key 2s interval removed");
  assert.ok(!src.includes("setInterval(sync, 1000)"), "persistence 1s interval removed");
  assert.ok(!src.includes("availabilityTimer"), "availability 3s interval removed");
  assert.match(src, /window\.addEventListener\("focus", sync\);/, "online-key focus fast-path kept");
  assert.match(src, /globalThis\.addEventListener\?\.\("focus", sync\);/, "persistence focus fast-path kept");
  assert.equal(count(/setInterval\(/g), 12, "total interval sites: 14 before conversion, 3 merged into the shared poller");
});

test("behavioral: shared poller ref-counts, isolates throwers, and restarts after drain", () => {
  // Drive the actual helper slice from qbank.js with fake timers.
  const timers = new Map();
  const cleared = [];
  let nextId = 0;
  const fakeSetInterval = (cb, ms) => {
    const id = ++nextId;
    timers.set(id, { cb, ms });
    return id;
  };
  const fakeClearInterval = (id) => {
    cleared.push(id);
    timers.delete(id);
  };
  const factory = new Function("setInterval", "clearInterval", `${pollerSlice}\nreturn subscribeAiSettingsPoll;`);
  const subscribe = factory(fakeSetInterval, fakeClearInterval);
  const tick = () => { for (const { cb } of [...timers.values()]) cb(); };

  const store = { online: false };
  const seen = [];
  const unsubA = subscribe(() => seen.push(store.online));
  const unsubB = subscribe(() => seen.push("b"));
  assert.equal(timers.size, 1, "two subscribers share one interval");
  assert.equal([...timers.values()][0].ms, 1000, "shared cadence is 1000ms");

  tick();
  assert.deepEqual(seen, [false, "b"], "tick delivers the current setting to every subscriber");

  store.online = true;
  const unsubBoom = subscribe(() => { throw new Error("subscriber blew up"); });
  tick();
  assert.deepEqual(seen, [false, "b", true, "b"], "a throwing subscriber does not starve the others");

  unsubA();
  tick();
  assert.deepEqual(seen, [false, "b", true, "b", "b"], "unsubscribed hook stops receiving ticks");
  assert.equal(timers.size, 1, "interval survives while subscribers remain");
  assert.deepEqual(cleared, [], "no clear before the last unsubscribe");

  unsubB();
  unsubBoom();
  assert.deepEqual(cleared, [1], "last unsubscribe clears the shared interval exactly once");
  assert.equal(timers.size, 0);

  let resubscribed = 0;
  subscribe(() => { resubscribed += 1; });
  assert.equal(timers.size, 1, "a later subscriber starts a fresh interval");
  tick();
  assert.equal(resubscribed, 1, "fresh interval delivers ticks again");
});

test("kept: walkthrough generation poll still present (no promise edge exists)", () => {
  assert.match(src, /const pollTimer = setInterval\(\(\) => \{/, "walkthrough poll anchor");
  assert.match(src, /geminiClient\.isGeneratingWalkthrough\(activeQuestionIdRef\.current\)/, "poll still waits on the generating flag");
  assert.match(src, /\}, 500\);\n        return \(\) => clearInterval\(pollTimer\);/, "500ms poll with cleanup kept");
});

test("kept: clocks, periodic savers and dashboard tick still present", () => {
  assert.match(src, /setSessionSeconds\(n\), !answeredFlagRef\.current/, "elapsed clock kept");
  assert.match(src, /setBlockTimeRemaining\(t => t - 1\)/, "exam block countdown kept");
  assert.match(src, /setBreakTimeRemaining\(e => Math\.max\(0, e - 1\)\)/, "exam break countdown kept");
  assert.equal(count(/\}, 15e3\);/g), 3, "15s periodic progress saver kept in all three screens");
  assert.match(src, /It\.saveUSMLEExamState\(activeSessionId, examStateRef\.current\)/, "10s exam-state saver kept");
  assert.match(src, /setTickCounter\(e => e \+ 1\), 6e4/, "dashboard 60s relative-time tick kept");
});

test("kept: bounded retry chains and their event companions still present", () => {
  assert.match(src, /const t = \[ 80, 250, 500, 1e3 \];/, "highlight restore bounded retry kept");
  assert.match(src, /window\.addEventListener\("highlights-synced", e\)/, "highlights-synced event listener kept");
  assert.match(src, /\}, s = setTimeout\(t, 100\), r = setTimeout\(t, 500\), a = setTimeout\(t, 1e3\);/, "image-intercept bounded retries kept");
  assert.match(src, /setTimeout\(\(\) => bs\(\), 200\), setTimeout\(\(\) => bs\(\), 600\);/, "skin-switch restore re-runs kept");
  assert.ok(count(/new MutationObserver/g) >= 3, "MutationObserver image interception kept in the session screens");
});

test("loaders: shared B4 token-guard shape present in all three (no-merge pin)", () => {
  assert.equal(count(/const __qLoadTok = \+\+questionLoadTokenRef\.current;/g), 3, "one monotonic token capture per loader");
  const bumps = src.match(/questionLoadTokenRef\.current\+\+;\n\s+questionLoadGuardRef\.current = !1, loadQuestions\(\);/g) || [];
  assert.equal(bumps.length, 3, "one token-bump + guard-reset load effect per loader");
});
