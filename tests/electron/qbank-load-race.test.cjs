"use strict";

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

// Two major loader surfaces cited by plan: UWorld-like (~16005) and MingMing (~21469).
const uworldLoader = sliceBetween(
  "}, [ aiWalkthrough, currentQuestion, currentAnswerOptions, selectedAnswer ]), loadQuestions = async (t = 0, s = !1) => {",
  "i.useEffect(() => {\n        questionLoadTokenRef.current++;\n        questionLoadGuardRef.current = !1, loadQuestions();\n    }, [ dbPath, totalQuestions, filters ]), i.useEffect(() => {\n        questionsPerBlock || !isLoadingQuestions",
  "uworld loader + effect"
);

const mingmingLoader = sliceBetween(
  "}, [ dbPath ]), loadQuestions = async (t = 0, s = !1) => {\n        if (!questionLoadGuardRef.current) {\n            const __qLoadTok = ++questionLoadTokenRef.current;",
  "        }\n    };\n    i.useEffect(() => {",
  "mingming loader"
);

const mingmingEffect = sliceBetween(
  "    i.useEffect(() => {\n        questionLoadTokenRef.current++;\n        questionLoadGuardRef.current = !1, loadQuestions();\n    }, [ dbPath, totalQuestions, filters ]), i.useEffect(() => {\n        const payload = transientStateRef.current;\n        if (!payload || 0 === questions.length) return;\n        restoreTransientSession(payload, {\n            resolveAnswers: answers => resolveTransientAnswers(answers, questions, answersByQuestionId, answerKeyForSkin),",
  "setEliminatedAnswers: Je,",
  "mingming load effect"
);

test("UWorld loader: token guard exists and gates stale writes", () => {
  assert.match(uworldLoader, /const __qLoadTok = \+\+questionLoadTokenRef\.current;/);
  const checks = uworldLoader.match(/if \(__qLoadTok !== questionLoadTokenRef\.current\) return;/g) || [];
  assert.ok(checks.length >= 4, `expected >=4 stale checks, got ${checks.length}`);
  assert.match(uworldLoader, /finally \{\s*if \(__qLoadTok === questionLoadTokenRef\.current\) \{\s*setIsLoadingQuestions\(!1\), setIsLoadingMore\(!1\), questionLoadGuardRef\.current = !1;\s*\}\s*\}/);
});

test("MingMing loader: token guard exists and gates stale writes", () => {
  assert.match(mingmingLoader, /const __qLoadTok = \+\+questionLoadTokenRef\.current;/);
  const checks = mingmingLoader.match(/if \(__qLoadTok !== questionLoadTokenRef\.current\) return;/g) || [];
  assert.ok(checks.length >= 4, `expected >=4 stale checks, got ${checks.length}`);
  assert.match(mingmingLoader, /finally \{\s*if \(__qLoadTok === questionLoadTokenRef\.current\) \{\s*setIsLoadingQuestions\(!1\), setIsLoadingMore\(!1\), questionLoadGuardRef\.current = !1;\s*\}\s*\}/);
  // effect is before loader definition in this component (closure) — check separately
  assert.match(mingmingEffect, /questionLoadTokenRef\.current\+\+;\n\s*questionLoadGuardRef\.current = !1, loadQuestions\(\);/);
});

const ambossLoader = sliceBetween(
  "    const questionLoadGuardRef = i.useRef(!1), questionLoadTokenRef = i.useRef(0), loadQuestions = async (e = 0, t = !1) => {",
  "    }, currentQuestion = questions[currentQuestionIndex], currentAnswerOptions = currentQuestion && answersByQuestionId[currentQuestion.id] || [], selectedAnswerId = selectedAnswerByIndex[currentQuestionIndex], isAnswered = answeredByIndex[currentQuestionIndex], attemptHistory = i.useMemo(() => attemptHistoryForQuestion({",
  "amboss loader"
);

const ambossEffect = sliceBetween(
  "    }, []), i.useEffect(() => {\n        questionLoadTokenRef.current++;\n        questionLoadGuardRef.current = !1, loadQuestions();\n    }, [ dbPath, totalQuestions, filters ]), i.useEffect(() => {\n        const payload = transientStateRef.current;\n        if (!payload || 0 === questions.length) return;\n        restoreTransientSession(payload, {\n            resolveAnswers: answers => resolveTransientAnswers(answers, questions, answersByQuestionId, answerIdForSkin),",
  "setElapsedTime: value => {",
  "amboss load effect"
);

test("Amboss loader: token guard exists and gates stale writes", () => {
  assert.match(ambossLoader, /const __qLoadTok = \+\+questionLoadTokenRef\.current;/);
  const checks = ambossLoader.match(/if \(__qLoadTok !== questionLoadTokenRef\.current\) return;/g) || [];
  assert.ok(checks.length >= 4, `expected >=4 stale checks, got ${checks.length}`);
  // Amboss finally clears only isLoadingMore (original surface shape), conditionally on token.
  assert.match(ambossLoader, /finally \{\s*if \(__qLoadTok === questionLoadTokenRef\.current\) \{\s*setIsLoadingMore\(!1\), questionLoadGuardRef\.current = !1;\s*\}\s*\}/);
  assert.match(ambossEffect, /questionLoadTokenRef\.current\+\+;\n\s*questionLoadGuardRef\.current = !1, loadQuestions\(\);/);
});

test("all three question-load effects bump token before forced reload", () => {
  const bumps = src.match(/questionLoadTokenRef\.current\+\+;\n\s+questionLoadGuardRef\.current = !1, loadQuestions\(\);/g) || [];
  assert.equal(bumps.length, 3, `expected 3 token-bump+guard-reset effects, got ${bumps.length}`);
});

test("Amboss start effect resets sessionStartedRef on failure (retry possible)", () => {
  const start = src.indexOf('if (s) {\n                        setActiveSessionId(s);\n                        try {\n                            safeLocalStorage.setItem(`qbank_quiz_sid_${sessionId}`, s) || at.error("Failed to save session id", {');
  assert.ok(start >= 0, "amboss start success block anchor missing");
  // find the catch after this block
  const catchIdx = src.indexOf('} catch (s) {\n                    at.error("Failed to initialize session", {\n                        platform: "amboss",', start);
  assert.ok(catchIdx > start, "amboss start catch anchor missing");
  const catchBlock = src.slice(catchIdx, catchIdx + 260);
  assert.match(catchBlock, /sessionStartedRef\.current = !1;/);
});

test("UWorld start effect still resets sessionStartedRef on failure (regression guard)", () => {
  const idx = src.indexOf('platform: platform,\n                        error: s\n                    }), sessionStartedRef.current = !1;');
  assert.ok(idx >= 0, "uworld/mingming-style sessionStartedRef reset missing");
});

test("behavioral: stale deferred load cannot overwrite newer load (token pattern)", async () => {
  // Mirrors the fixed loader pattern: monotonic token, stale check after await, conditional finally.
  let token = 0;
  let guard = false;
  let state = "init";
  let loading = false;
  const deferred = () => { let resolve; const p = new Promise(r => { resolve = r; }); return { p, resolve }; };

  const loadQuestions = async (label, waitFor) => {
    const tok = ++token;
    if (!guard) {
      guard = true;
      loading = true;
      try {
        const data = await waitFor;
        if (tok !== token) return; // stale
        state = data;
      } finally {
        if (tok === token) { loading = false; guard = false; }
      }
    }
  };

  const first = deferred();
  const second = deferred();

  // Start first load (will hang on await).
  const p1 = loadQuestions("first", first.p);
  assert.equal(loading, true);
  assert.equal(state, "init");

  // Force a new load (like the effect does: bump token, clear guard, start).
  token++;
  guard = false;
  const p2 = loadQuestions("second", second.p);

  // Second resolves first.
  second.resolve("SECOND");
  await p2;
  assert.equal(state, "SECOND");
  assert.equal(loading, false);
  assert.equal(guard, false);

  // First resolves late — must NOT overwrite.
  first.resolve("FIRST_STALE");
  await p1;
  assert.equal(state, "SECOND");
  assert.equal(loading, false);
  assert.equal(guard, false);
});

test("behavioral: failed start resets ref so retry can run (token/ref pattern)", async () => {
  // Mirrors Amboss start effect: sessionStartedRef guards, reset on failure.
  let startedRef = false;
  let activeSessionId = null;
  const attempts = [];
  const startSession = async (shouldFail) => {
    attempts.push(shouldFail ? "fail" : "ok");
    if (shouldFail) throw new Error("boom");
    return "sid-1";
  };

  const runStartEffect = async (shouldFail) => {
    if (!startedRef) {
      startedRef = true;
      try {
        const s = await startSession(shouldFail);
        if (s) activeSessionId = s;
      } catch (_s) {
        // fixed: reset so retry is possible
        startedRef = false;
      }
    }
  };

  await runStartEffect(true);
  assert.equal(activeSessionId, null);
  assert.equal(startedRef, false); // reset on failure
  assert.deepEqual(attempts, ["fail"]);

  await runStartEffect(false);
  assert.equal(activeSessionId, "sid-1");
  assert.equal(startedRef, true);
  assert.deepEqual(attempts, ["fail", "ok"]);
});
