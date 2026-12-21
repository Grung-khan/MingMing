// qbank-ai-autoscroll.test.cjs - the question-bank AI thread follows a new
// answer instead of leaving the reader where the previous one ended.
//
// qbank.js imports the real vendor facade at load time, so the effect is
// extracted from source and run against fake refs and a fake thread node:
// source anchors prove the wiring, the extracted effect proves the rules.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const QBANK = path.join(process.cwd(), 'public', 'assets', 'qbank.js');
const readQbank = () => fs.readFileSync(QBANK, 'utf8');

function sliceBetween(src, start, end) {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `missing anchor: ${start}`);
  const to = src.indexOf(end, from + start.length);
  assert.ok(to > from, `missing end anchor: ${end}`);
  return src.slice(from, to);
}

const aiTab = (src) => sliceBetween(src, 'function AiTabContent(', 'function AiTabActions(');
const autoScroll = (src) =>
  sliceBetween(
    src,
    '// Auto-scroll only when the thread actually grew.',
    '}, [ messages.length, messages[messages.length - 1]?.content ]);'
  );

// ---- extract the effect --------------------------------------------------

function loadAutoScroll() {
  const effect = autoScroll(readQbank());
  const body = effect.match(/i\.useEffect\(\(\) => \{([\s\S]*)\n    $/);
  assert.ok(body, 'the auto-scroll effect is present');
  // eslint-disable-next-line no-new-func
  return new Function(
    'messages',
    'messageListRef',
    'nearBottomRef',
    'previousMessageCountRef',
    'previousAssistantLengthRef',
    body[1]
  );
}

// ---- fake thread ---------------------------------------------------------

function makeThread({ clientHeight = 400, scrollHeight = 1000, scrollTop = 0 } = {}) {
  const rows = new Map();
  return {
    clientHeight,
    scrollHeight,
    scrollTop,
    scrollToCalls: [],
    scrollTo(options) {
      this.scrollToCalls.push(options);
      this.scrollTop = options.top;
    },
    row(id) {
      if (!rows.has(id)) {
        rows.set(id, {
          id,
          scrollIntoViewCalls: [],
          getAttribute(name) {
            return name === 'data-message-id' ? id : null;
          },
          scrollIntoView(options) {
            this.scrollIntoViewCalls.push(options);
          },
        });
      }
      return rows.get(id);
    },
    querySelectorAll() {
      return [ ...rows.values() ];
    },
  };
}

function createRunner(options) {
  const run = loadAutoScroll();
  const thread = makeThread(options);
  const nearBottomRef = { current: false };
  const previousMessageCountRef = { current: null };
  const previousAssistantLengthRef = { current: null };
  return {
    thread,
    render(messages) {
      for (const message of messages) {
        if (message?.kind !== 'ai-explanation') thread.row(message.id);
      }
      // Mount: the count ref starts at the mounted length, exactly as
      // `useRef(messages.length)` does in the component.
      if (previousMessageCountRef.current === null) previousMessageCountRef.current = messages.length;
      run(
        messages,
        { current: thread },
        nearBottomRef,
        previousMessageCountRef,
        previousAssistantLengthRef
      );
    },
  };
}

const assistant = (id, content) => ({ id, role: 'assistant', content });
const user = (id, content) => ({ id, role: 'user', content });

// ---- behaviour -----------------------------------------------------------

test('a new assistant answer is scrolled into view at its start', () => {
  const runner = createRunner();
  runner.render([]);
  runner.render([ assistant('a1', 'hello') ]);

  assert.deepEqual(runner.thread.row('a1').scrollIntoViewCalls, [
    { block: 'start', inline: 'nearest', behavior: 'smooth' },
  ]);
  assert.equal(runner.thread.scrollToCalls.length, 0, 'the thread is not pushed to the bottom');
});

test('a new user message scrolls the thread to the bottom', () => {
  const runner = createRunner();
  runner.render([]);
  runner.render([ user('u1', 'question') ]);

  assert.deepEqual(runner.thread.scrollToCalls, [ { top: 1000, behavior: 'smooth' } ]);
  assert.equal(runner.thread.scrollTop, 1000);
  assert.equal(runner.thread.row('u1').scrollIntoViewCalls.length, 0);
});

test('a hidden (zero-height) panel is left alone', () => {
  const runner = createRunner({ clientHeight: 0 });
  runner.render([]);
  runner.render([ assistant('a1', 'hello') ]);

  assert.equal(runner.thread.row('a1').scrollIntoViewCalls.length, 0);
  assert.equal(runner.thread.scrollToCalls.length, 0);
  assert.equal(runner.thread.scrollTop, 0);
});

test('the seeded ai-explanation is never a scroll target', () => {
  const runner = createRunner();
  runner.render([]);
  runner.render([
    { id: 'seed', role: 'assistant', kind: 'ai-explanation', content: 'seeded' },
  ]);

  assert.equal(runner.thread.row('seed').scrollIntoViewCalls.length, 0);
});

test('streaming growth follows only a reader near the bottom', () => {
  // 1000 - 550 - 400 = 50px from the bottom: still following.
  const near = createRunner({ scrollTop: 550 });
  near.render([ assistant('a1', 'x') ]);
  near.thread.row('a1').scrollIntoViewCalls.length = 0;
  near.render([ assistant('a1', 'xx') ]);
  assert.deepEqual(near.thread.scrollToCalls, [ { top: 1000, behavior: 'smooth' } ]);

  // 1000 - 0 - 400 = 600px from the bottom: the reader scrolled away.
  const far = createRunner({ scrollTop: 0 });
  far.render([ assistant('a1', 'x') ]);
  far.thread.row('a1').scrollIntoViewCalls.length = 0;
  far.render([ assistant('a1', 'xx') ]);
  assert.equal(far.thread.scrollToCalls.length, 0, 'a reader who scrolled away is never yanked');
  assert.equal(far.thread.row('a1').scrollIntoViewCalls.length, 0);
});

test('reduced motion makes every move instant', () => {
  const previous = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: true });
  try {
    const runner = createRunner();
    runner.render([]);
    runner.render([ assistant('a1', 'hi') ]);
    assert.equal(runner.thread.row('a1').scrollIntoViewCalls[0].behavior, 'auto');

    runner.render([ assistant('a1', 'hi'), user('u1', 'next') ]);
    assert.equal(runner.thread.scrollToCalls.at(-1).behavior, 'auto');
  } finally {
    if (previous === undefined) delete globalThis.matchMedia;
    else globalThis.matchMedia = previous;
  }
});

// ---- source anchors ------------------------------------------------------

test('source: rows are addressable and the follow rules are wired', () => {
  const src = readQbank();
  const ui = aiTab(src);
  const effect = autoScroll(src);

  // Both rendered row kinds carry the stable id; the seeded explanation is
  // filtered out before either branch.
  assert.equal((ui.match(/"data-message-id": message\.id/g) || []).length, 2);
  assert.match(ui, /"ai-explanation" === message\?\.kind \? null/);

  // New assistant answer -> its row at the start.
  assert.match(effect, /countGrew && "assistant" === newest\?\.role && "ai-explanation" !== newest\?\.kind/);
  assert.match(effect, /querySelectorAll\("\[data-message-id\]"\)/);
  assert.match(effect, /String\(newest\.id\)/);
  assert.match(effect, /block: "start"/);

  // New user message -> bottom.
  assert.match(effect, /if \(countGrew\) \{/);
  assert.match(effect, /top: el\.scrollHeight/);

  // Hidden panel -> no-op, and the guard runs before any scroll call.
  const guard = effect.indexOf('if (!el || el.clientHeight === 0) return;');
  assert.ok(guard >= 0, 'zero-height guard kept');
  assert.ok(guard < effect.indexOf('scrollIntoView'), 'guard precedes the row scroll');
  assert.ok(guard < effect.indexOf('el.scrollTo'), 'guard precedes the bottom scroll');

  // Streaming -> only within 80px of the bottom.
  assert.match(
    effect,
    /contentGrew = !countGrew && "assistant" === newest\?\.role && null !== previousContentLength && newestContentLength > previousContentLength/
  );
  assert.match(effect, /distanceFromBottom < 80 && \(el\.scrollTo/);

  // Reduced motion.
  assert.match(effect, /prefers-reduced-motion: reduce/);
  assert.match(effect, /"auto" : "smooth"/);

  // Scrolling only moves the viewport: focus stays with the composer.
  assert.doesNotMatch(ui, /\.focus\(/);
});
