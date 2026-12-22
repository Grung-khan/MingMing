// ai-digest-note.test.cjs - the wrong-answer digest as a note.
//
// Covers the pure formatter (digestToNote / digestToPlainText): well-formed
// HTML for a normal digest, escaping of model text, empty and malformed
// groups, the size cap, and the Settings -> AI auto-save switch.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('node:url');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const MODULE = path.join(ASSETS, 'ai-block-digest.js');
const CONSTANTS = path.join(ASSETS, 'constants.js');
const SETTINGS_SRC = fs.readFileSync(path.join(ASSETS, 'UserSettings.js'), 'utf8');
const CONSTANTS_SRC = fs.readFileSync(CONSTANTS, 'utf8');

let loaded = null;
function load() {
  if (!loaded) loaded = import(pathToFileURL(MODULE).href);
  return loaded;
}

function item(overrides = {}) {
  return {
    questionId: '3',
    label: 'Q3',
    topic: '',
    clue: '',
    trap: '',
    rule: '',
    extra: '',
    complete: true,
    ...overrides,
  };
}

function group(overrides = {}) {
  return { groupKey: 'cardio', label: 'Cardiology', items: [item()], ...overrides };
}

function count(html, tag) {
  return (html.match(new RegExp(`<${tag}[ >]`, 'g')) || []).length;
}

function countClose(html, tag) {
  return (html.match(new RegExp(`</${tag}>`, 'g')) || []).length;
}

// ---- normal digest ---------------------------------------------------------

test('digestToNote: one h2 per group, an intro line and a labelled nested list', async () => {
  const { digestToNote } = await load();
  const note = digestToNote({
    title: 'Step 2 misses',
    system: 'Cardiology',
    groups: [
      group({
        items: [
          item({ topic: 'Hypertension', clue: 'Renal artery', trap: 'White coat', rule: 'Measure twice' }),
          item({ label: 'Q4', clue: 'Only a clue' }),
        ],
      }),
      group({ groupKey: 'renal', label: 'Renal', items: [item({ label: 'Q7', rule: 'Check potassium' })] }),
    ],
  });

  assert.equal(note.title, 'Step 2 misses');
  assert.match(note.content, /^<p>Wrong-answer digest of missed questions in Cardiology\.<\/p>/);
  assert.equal(count(note.content, 'h2'), 2);
  assert.match(note.content, /<h2>Cardiology<\/h2><ul>/);
  assert.match(note.content, /<h2>Renal<\/h2><ul>/);
  assert.match(
    note.content,
    /<li><b>Q3<\/b> Hypertension<ul><li><b>Clue:<\/b> Renal artery<\/li><li><b>Trap:<\/b> White coat<\/li><li><b>Rule:<\/b> Measure twice<\/li><\/ul><\/li>/
  );
  assert.match(note.content, /<li><b>Q7<\/b><ul><li><b>Rule:<\/b> Check potassium<\/li><\/ul><\/li>/);
  assert.equal(count(note.content, 'ul'), countClose(note.content, 'ul'), 'lists are balanced');
  assert.equal(count(note.content, 'li'), countClose(note.content, 'li'), 'items are balanced');
});

test('digestToNote: defaults the title and accepts raw group text', async () => {
  const { digestToNote } = await load();
  const note = digestToNote({
    groups: [{ label: 'Renal', text: 'Q 1\nClue: sodium\nTrap: potassium\nRule: check both', questionIds: ['1'] }],
  });

  assert.equal(note.title, 'Wrong-answer digest');
  assert.match(note.content, /<h2>Renal<\/h2>/);
  assert.match(note.content, /<li><b>Q1<\/b><ul><li><b>Clue:<\/b> sodium<\/li><li><b>Trap:<\/b> potassium<\/li><li><b>Rule:<\/b> check both<\/li><\/ul><\/li>/);
});

// ---- escaping --------------------------------------------------------------

test('digestToNote: escapes every piece of model text, including labels', async () => {
  const { digestToNote } = await load();
  const hostile = `<script>alert("x")</script> & 'quote' <img src=x onerror=alert(1)>`;
  const note = digestToNote({
    title: hostile,
    system: hostile,
    groups: [{ label: hostile, items: [item({ topic: hostile, clue: hostile, trap: hostile, rule: hostile, extra: hostile })] }],
  });

  assert.doesNotMatch(note.content, /<(script|img|iframe|style|a)\b/i);
  assert.match(note.content, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt; &amp; &#39;quote&#39; &lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(note.content, /<h2>&lt;script&gt;/);
  // The title is plain text, not HTML: it is kept verbatim (and bounded).
  assert.equal(note.title, hostile);
});

test('digestToNote: keeps line breaks inside a field as <br>, never raw newlines in tags', async () => {
  const { digestToNote } = await load();
  const note = digestToNote({ groups: [group({ items: [item({ clue: 'first line\nsecond line' })] })] });

  assert.match(note.content, /<b>Clue:<\/b> first line<br>second line/);
});

// ---- empty and malformed ---------------------------------------------------

test('digestToNote: every shape of empty or malformed input is skipped, never thrown', async () => {
  const { digestToNote } = await load();
  const garbage = [
    undefined,
    null,
    'x',
    5,
    true,
    [],
    { groups: 'not a list' },
    { groups: [null, 'x', 7, {}, [], { label: 'Empty', items: [] }] },
    { groups: [{ label: 'Failed', error: 'model unavailable', items: [item()] }] },
    { groups: [{ label: 'Bad status', status: 'failed', text: 'Q 1\nClue: c' }] },
    { groups: [{ label: 'Empty items', items: [{}] }] },
  ];

  for (const input of garbage) {
    assert.doesNotThrow(() => digestToNote(input), `threw for ${JSON.stringify(input)}`);
  }

  const note = digestToNote({ groups: [null, {}, { label: 'Empty', items: [] }, { label: 'Blank item', items: [{}] }] });
  assert.equal(note.title, 'Wrong-answer digest');
  assert.match(note.content, /No digest details were available/);
  assert.doesNotMatch(note.content, /<h2><\/h2>|<ul><\/ul>|<li><\/li>|<p><\/p>/);
});

// ---- size cap --------------------------------------------------------------

test('digestToNote: caps the content and marks truncation with well-formed HTML', async () => {
  const { digestToNote, DIGEST_NOTE_LIMITS } = await load();
  const groups = [];
  for (let g = 0; g < 12; g += 1) {
    groups.push({
      label: `System ${g}`,
      items: Array.from({ length: 20 }, (_, index) =>
        item({
          label: `Q${index + 1}`,
          topic: 'topic',
          clue: 'c'.repeat(1200),
          trap: 't'.repeat(1200),
          rule: 'r'.repeat(1200),
          extra: 'e'.repeat(1200),
        })
      ),
    });
  }

  const note = digestToNote({ groups });
  assert.equal(DIGEST_NOTE_LIMITS.maxContentChars, 20000);
  assert.ok(note.content.length <= 20000, `content is ${note.content.length} chars`);
  assert.match(note.content, /digest truncated to fit the note size limit/);
  assert.match(note.content, />$/, 'the truncated note ends on a complete element');
  assert.equal(count(note.content, 'ul'), countClose(note.content, 'ul'));
  assert.equal(count(note.content, 'li'), countClose(note.content, 'li'));
  assert.equal(count(note.content, 'h2'), countClose(note.content, 'h2'));
});

test('digestToNote: a single oversized group is capped too', async () => {
  const { digestToNote, DIGEST_NOTE_LIMITS } = await load();
  const items = Array.from({ length: 20 }, (_, index) =>
    item({ label: `Q${index + 1}`, clue: 'c'.repeat(1200), trap: 't'.repeat(1200), rule: 'r'.repeat(1200) })
  );
  const note = digestToNote({ groups: [{ label: 'Huge', items }] });

  assert.ok(note.content.length < DIGEST_NOTE_LIMITS.maxContentChars);
  assert.match(note.content, /more questions were truncated/);
  assert.equal(count(note.content, 'li'), countClose(note.content, 'li'));
});

// ---- plain text ------------------------------------------------------------

test('digestToPlainText: readable lines for the Copy action and bounded output', async () => {
  const { digestToPlainText } = await load();
  const text = digestToPlainText({
    title: 'Step 2 misses',
    system: 'Cardiology',
    groups: [group({ items: [item({ topic: 'Hypertension', clue: 'Renal artery', rule: 'Measure twice' })] })],
  });

  assert.match(text, /^Step 2 misses/);
  assert.match(text, /Wrong-answer digest of missed questions in Cardiology\./);
  assert.match(text, /Cardiology\n- Q3 Hypertension\n {2}Clue: Renal artery\n {2}Rule: Measure twice/);
  assert.doesNotMatch(text, /<[a-z/]/i);

  const long = digestToPlainText({
    groups: [
      {
        label: 'Huge',
        items: Array.from({ length: 20 }, () => item({ clue: 'c'.repeat(1200) })),
      },
    ],
  });
  assert.ok(long.length <= 20000);
  assert.match(long, /\[truncated\]$/);
});

test('digestToPlainText: garbage yields a bounded string, never throws', async () => {
  const { digestToPlainText } = await load();
  for (const input of [undefined, null, 'x', 5, { groups: 'x' }, { groups: [null, {}, { items: [] }] }]) {
    assert.doesNotThrow(() => digestToPlainText(input));
    assert.equal(typeof digestToPlainText(input), 'string');
  }
});

// ---- the setting -----------------------------------------------------------

test('LS_KEYS declares one auto-save key, off by default', async () => {
  const { LS_KEYS } = await import(pathToFileURL(CONSTANTS).href);
  assert.equal(LS_KEYS.autoSaveDigest, 'mm_ai_autosave_digest');
  assert.match(CONSTANTS_SRC, /autoSaveDigest: "mm_ai_autosave_digest"/);
  // Absent means off: only the stored "1" turns it on.
  assert.match(SETTINGS_SRC, /X\.getItem\(ae\.autoSaveDigest\) === "1"/);
  assert.match(SETTINGS_SRC, /X\.setItem\(ae\.autoSaveDigest, "1"\)/);
  assert.match(SETTINGS_SRC, /X\.removeItem\(ae\.autoSaveDigest\)/);
  // The stored string lives only in constants.js.
  assert.doesNotMatch(SETTINGS_SRC, /mm_ai_autosave_digest/);
});

test('the Settings -> AI row is a labelled switch with no On/Off text', () => {
  assert.match(SETTINGS_SRC, /htmlFor: "ai-setting-auto-save-digest"/);
  assert.match(SETTINGS_SRC, /id: "ai-setting-auto-save-digest"/);
  assert.match(SETTINGS_SRC, /"aria-label": "Save AI digests to notes"/);
  assert.match(SETTINGS_SRC, /checked: autoSaveDigest,/);
  assert.match(SETTINGS_SRC, /children: "Save AI digests to notes"/);
  assert.ok(
    SETTINGS_SRC.includes('Every wrong-answer digest is saved as a note when it finishes generating.'),
    'the description is rendered'
  );
  assert.doesNotMatch(SETTINGS_SRC, /autoSaveDigest \? "On"|autoSaveDigest \? "Off"|children: autoSaveDigest/);
});
