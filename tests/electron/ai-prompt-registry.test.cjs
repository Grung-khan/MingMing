// ai-prompt-registry.test.cjs -- behavioural tests for the user-editable
// AI prompt registry.
//
// The registry imports helpers.js, which reads localStorage lazily, so the
// module boots in Node with a small localStorage stub. The stub is replaced
// per test; the module reads the global on every call.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const MODULE_URL = pathToFileURL(path.join(ASSETS, 'ai-prompt-registry.js')).href;
const CONSTANTS_URL = pathToFileURL(path.join(ASSETS, 'constants.js')).href;

function makeLocalStorage() {
  const map = new Map();
  return {
    _map: map,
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
  };
}

function freshStorage() {
  const storage = makeLocalStorage();
  globalThis.localStorage = storage;
  return storage;
}

let modulePromise = null;
function load() {
  if (!modulePromise) modulePromise = import(MODULE_URL);
  return modulePromise;
}

let constantsPromise = null;
function loadConstants() {
  if (!constantsPromise) constantsPromise = import(CONSTANTS_URL);
  return constantsPromise;
}

test('defaults are returned when storage is empty', async () => {
  freshStorage();
  const { PROMPT_IDS, PROMPT_DEFINITIONS, getPromptTemplate, getAllPromptTemplates, readPromptOverrides } = await load();
  for (const id of Object.values(PROMPT_IDS)) {
    assert.equal(getPromptTemplate(id), PROMPT_DEFINITIONS[id].defaultTemplate);
  }
  assert.deepEqual(getAllPromptTemplates(), {
    [PROMPT_IDS.CHAT_SYSTEM]: PROMPT_DEFINITIONS[PROMPT_IDS.CHAT_SYSTEM].defaultTemplate,
    [PROMPT_IDS.EXPLANATION_STYLE]: PROMPT_DEFINITIONS[PROMPT_IDS.EXPLANATION_STYLE].defaultTemplate,
  });
  assert.deepEqual(readPromptOverrides(), { version: 1, prompts: {} });
});

test('corrupt or malformed storage falls back to defaults without throwing', async () => {
  const storage = freshStorage();
  const { PROMPT_IDS, PROMPT_DEFINITIONS, getPromptTemplate, readPromptOverrides } = await load();
  const { LS_KEYS } = await loadConstants();

  storage.setItem(LS_KEYS.AI_PROMPTS, '{not valid json');
  assert.deepEqual(readPromptOverrides(), { version: 1, prompts: {} });
  assert.equal(getPromptTemplate(PROMPT_IDS.CHAT_SYSTEM), PROMPT_DEFINITIONS[PROMPT_IDS.CHAT_SYSTEM].defaultTemplate);

  storage.setItem(LS_KEYS.AI_PROMPTS, JSON.stringify({
    version: 1,
    prompts: {
      'unknown.id': { template: 'ignored' },
      [PROMPT_IDS.CHAT_SYSTEM]: { template: 42 },
      [PROMPT_IDS.EXPLANATION_STYLE]: { template: '   ' },
    },
  }));
  assert.deepEqual(readPromptOverrides(), { version: 1, prompts: {} });

  storage.setItem(LS_KEYS.AI_PROMPTS, JSON.stringify(['not', 'an', 'object']));
  assert.deepEqual(readPromptOverrides(), { version: 1, prompts: {} });
});

test('an override is saved, read back, and reset', async () => {
  freshStorage();
  const { PROMPT_IDS, PROMPT_DEFINITIONS, savePromptTemplate, getPromptTemplate, readPromptOverrides, resetPromptTemplate } = await load();
  const id = PROMPT_IDS.CHAT_SYSTEM;
  const custom = `${PROMPT_DEFINITIONS[id].defaultTemplate}\n\nExtra rule: keep answers short.`;

  assert.deepEqual(savePromptTemplate(id, custom), { ok: true });
  assert.equal(getPromptTemplate(id), custom);
  const overrides = readPromptOverrides();
  assert.equal(overrides.prompts[id].template, custom);
  assert.ok(overrides.prompts[id].updatedAt > 0);

  assert.equal(resetPromptTemplate(id), true);
  assert.equal(getPromptTemplate(id), PROMPT_DEFINITIONS[id].defaultTemplate);
  assert.deepEqual(readPromptOverrides().prompts, {});
  assert.equal(resetPromptTemplate(id), false, 'resetting with no override reports false');
});

test('saving an unchanged default stores no override', async () => {
  const storage = freshStorage();
  const { PROMPT_IDS, PROMPT_DEFINITIONS, savePromptTemplate, readPromptOverrides } = await load();
  const { LS_KEYS } = await loadConstants();
  const id = PROMPT_IDS.EXPLANATION_STYLE;

  assert.deepEqual(savePromptTemplate(id, PROMPT_DEFINITIONS[id].defaultTemplate), { ok: true });
  assert.deepEqual(readPromptOverrides().prompts, {});
  assert.equal(storage.getItem(LS_KEYS.AI_PROMPTS), null, 'no empty override blob is left behind');
});

test('saving the default removes an existing override', async () => {
  freshStorage();
  const { PROMPT_IDS, PROMPT_DEFINITIONS, savePromptTemplate, readPromptOverrides } = await load();
  const id = PROMPT_IDS.CHAT_SYSTEM;
  const custom = `${PROMPT_DEFINITIONS[id].defaultTemplate}\n\nExtra rule.`;

  assert.deepEqual(savePromptTemplate(id, custom), { ok: true });
  assert.deepEqual(savePromptTemplate(id, PROMPT_DEFINITIONS[id].defaultTemplate), { ok: true });
  assert.deepEqual(readPromptOverrides().prompts, {});
});

test('validation rejects unknown variables, missing required variables, and empty templates', async () => {
  freshStorage();
  const { PROMPT_IDS, PROMPT_DEFINITIONS, validatePromptTemplate } = await load();
  const id = PROMPT_IDS.CHAT_SYSTEM;

  const valid = validatePromptTemplate(id, PROMPT_DEFINITIONS[id].defaultTemplate);
  assert.deepEqual(valid, { ok: true, errors: [], unknownVariables: [], missingVariables: [] });

  const empty = validatePromptTemplate(id, '   ');
  assert.equal(empty.ok, false);
  assert.ok(empty.errors.some((e) => /empty/i.test(e)));

  const unknown = validatePromptTemplate(id, '{{latest_user_message}} {{bogus}}');
  assert.equal(unknown.ok, false);
  assert.deepEqual(unknown.unknownVariables, ['bogus']);
  assert.deepEqual(unknown.missingVariables, []);

  const missing = validatePromptTemplate(id, 'Hello {{question_context}}');
  assert.equal(missing.ok, false);
  assert.deepEqual(missing.missingVariables, ['latest_user_message']);

  const malformed = validatePromptTemplate(id, '{{latest_user_message}} {{broken');
  assert.equal(malformed.ok, false);
  assert.ok(malformed.errors.some((e) => /malformed/i.test(e)));
});

test('save refuses invalid templates and non-editable ids', async () => {
  freshStorage();
  const { PROMPT_IDS, savePromptTemplate, readPromptOverrides } = await load();

  const invalid = savePromptTemplate(PROMPT_IDS.CHAT_SYSTEM, '{{not_a_real_variable}}');
  assert.equal(invalid.ok, false);
  assert.equal(typeof invalid.error, 'string');
  assert.deepEqual(readPromptOverrides().prompts, {});

  const unknownId = savePromptTemplate('nope', 'text');
  assert.equal(unknownId.ok, false);
});

test('render substitutes values and turns missing values into empty strings', async () => {
  freshStorage();
  const { renderPromptTemplate } = await load();

  assert.equal(renderPromptTemplate('A {{x}} B {{y}}', { x: 'one' }), 'A one B ');
  assert.equal(renderPromptTemplate('{{x}}', { x: 0 }), '0');
  assert.equal(renderPromptTemplate('{{x}}', { x: null }), '');
  assert.equal(renderPromptTemplate('{{x}}', {}), '');
  assert.equal(renderPromptTemplate('{{ spaced }}', { spaced: 'ok' }), 'ok');
  assert.equal(renderPromptTemplate('{{ broken', { broken: 'never' }), '{{ broken');
  assert.equal(renderPromptTemplate('{{constructor}}', {}), '', 'no inherited values leak in');
  assert.equal(renderPromptTemplate('{{x}}', null), '');
});

test('promptHash is stable and changes with the template', async () => {
  freshStorage();
  const { PROMPT_IDS, PROMPT_DEFINITIONS, promptHash, getPromptTemplate } = await load();
  const id = PROMPT_IDS.CHAT_SYSTEM;

  const hash = promptHash(id);
  assert.match(hash, /^[0-9a-f]{8}$/);
  assert.equal(hash, promptHash(id));
  assert.equal(hash, promptHash(id, PROMPT_DEFINITIONS[id].defaultTemplate));
  assert.equal(hash, promptHash(id, getPromptTemplate(id)));
  assert.notEqual(hash, promptHash(id, 'different template'));
  assert.notEqual(
    promptHash(PROMPT_IDS.CHAT_SYSTEM, 'same'),
    promptHash(PROMPT_IDS.EXPLANATION_STYLE, 'same'),
    'the id is part of the digest'
  );
});

test('the storage key is exactly LS_KEYS.AI_PROMPTS', async () => {
  const storage = freshStorage();
  const { PROMPT_IDS, PROMPT_DEFINITIONS, savePromptTemplate, resetAllPromptTemplates } = await load();
  const { LS_KEYS } = await loadConstants();
  const id = PROMPT_IDS.CHAT_SYSTEM;
  const custom = `${PROMPT_DEFINITIONS[id].defaultTemplate}\n\nExtra rule.`;

  assert.deepEqual(savePromptTemplate(id, custom), { ok: true });
  assert.deepEqual([...storage._map.keys()], [LS_KEYS.AI_PROMPTS]);
  const stored = JSON.parse(storage.getItem(LS_KEYS.AI_PROMPTS));
  assert.equal(stored.version, 1);
  assert.equal(stored.prompts[id].template, custom);

  resetAllPromptTemplates();
  assert.equal(storage.getItem(LS_KEYS.AI_PROMPTS), null);
});

test('a failed storage write is reported, not thrown', async () => {
  const storage = freshStorage();
  storage.setItem = () => {
    throw new Error('quota exceeded');
  };
  const { PROMPT_IDS, PROMPT_DEFINITIONS, savePromptTemplate } = await load();
  const id = PROMPT_IDS.CHAT_SYSTEM;
  const custom = `${PROMPT_DEFINITIONS[id].defaultTemplate}\n\nExtra rule.`;

  const result = savePromptTemplate(id, custom);
  assert.equal(result.ok, false);
  assert.equal(typeof result.error, 'string');
});

test('composeChatSystemPrompt renders the template and always appends the guardrails', async () => {
  freshStorage();
  const { PROMPT_IDS, CHAT_GUARDRAILS, getPromptTemplate, renderPromptTemplate, composeChatSystemPrompt } = await load();
  const values = {
    question_context: 'Stem text',
    mode_instructions: 'Explain simply.',
    library_context: '',
    latest_user_message: 'Why is this the answer?',
  };
  const composed = composeChatSystemPrompt(values);

  assert.equal(
    composed,
    `${renderPromptTemplate(getPromptTemplate(PROMPT_IDS.CHAT_SYSTEM), values)}\n\n${CHAT_GUARDRAILS}`
  );
  assert.equal(typeof CHAT_GUARDRAILS, 'string');
  assert.ok(CHAT_GUARDRAILS.trim().length > 0);
  assert.ok(composed.includes('Why is this the answer?'));
  assert.ok(composed.endsWith(CHAT_GUARDRAILS));
});

test('a user override cannot remove the guardrails', async () => {
  freshStorage();
  const { PROMPT_IDS, CHAT_GUARDRAILS, savePromptTemplate, composeChatSystemPrompt, resetAllPromptTemplates } = await load();
  const override = 'You are a terse helper. {{latest_user_message}}';

  assert.deepEqual(savePromptTemplate(PROMPT_IDS.CHAT_SYSTEM, override), { ok: true });
  const composed = composeChatSystemPrompt({ latest_user_message: 'hello' });
  assert.ok(composed.startsWith('You are a terse helper. hello'));
  assert.ok(composed.endsWith(`\n\n${CHAT_GUARDRAILS}`));

  resetAllPromptTemplates();
});

test('the chat template variables validate and compose leaves no declared token behind', async () => {
  freshStorage();
  const { PROMPT_IDS, PROMPT_DEFINITIONS, validatePromptTemplate, composeChatSystemPrompt } = await load();
  const id = PROMPT_IDS.CHAT_SYSTEM;

  assert.deepEqual(validatePromptTemplate(id, PROMPT_DEFINITIONS[id].defaultTemplate), {
    ok: true,
    errors: [],
    unknownVariables: [],
    missingVariables: [],
  });

  const composed = composeChatSystemPrompt({ latest_user_message: 'only the required value' });
  assert.doesNotMatch(composed, /\{\{\s*(question_context|mode_instructions|library_context|latest_user_message)\s*\}\}/);
});

test('the explanation style asks for library citations by title, library and doc id', async () => {
  freshStorage();
  const { PROMPT_IDS, PROMPT_DEFINITIONS, validatePromptTemplate } = await load();
  const id = PROMPT_IDS.EXPLANATION_STYLE;
  const template = PROMPT_DEFINITIONS[id].defaultTemplate;

  assert.match(template, /Title - <library name from the grounding hint> - Docs #<id>/);
  assert.deepEqual(validatePromptTemplate(id, template), {
    ok: true,
    errors: [],
    unknownVariables: [],
    missingVariables: [],
  });
  assert.deepEqual(
    PROMPT_DEFINITIONS[id].variables.map((variable) => variable.name),
    ['question', 'options', 'correct_answer', 'references', 'user_message'],
    'no new template variable was added'
  );
});

test('the explanation style uses one canonical local reference form', async () => {
  freshStorage();
  const { PROMPT_IDS, PROMPT_DEFINITIONS } = await load();
  const template = PROMPT_DEFINITIONS[PROMPT_IDS.EXPLANATION_STYLE].defaultTemplate;

  assert.doesNotMatch(template, /Doc ID:/, 'the template never uses the "Doc ID:" variant');
  assert.match(template, /Docs #<id>/);
  assert.match(template, /\[pmid:<id>\]/, 'the online PubMed form is kept');
  assert.match(template, /\[pmcid:<id>\]/, 'the online PMC form is kept');
});

test('chat mode snippets are internal, complete and frozen', async () => {
  const { CHAT_MODE_SNIPPETS, chatModeSnippet } = await load();
  assert.ok(Object.isFrozen(CHAT_MODE_SNIPPETS));
  const modes = [
    'explain',
    'explain-simple',
    'socratic',
    'compare',
    'next-step',
    'image-interpretation',
    'high-yield-recall',
    'open-discussion',
    'no-context',
  ];
  for (const id of modes) {
    assert.equal(typeof CHAT_MODE_SNIPPETS[id], 'string', id);
    assert.ok(CHAT_MODE_SNIPPETS[id].length > 0, id);
  }
  assert.equal(chatModeSnippet('socratic'), CHAT_MODE_SNIPPETS.socratic);
  assert.equal(chatModeSnippet('not-a-mode'), '');
});

test('reader mode snippets exist, stay internal and are never editable', async () => {
  const { CHAT_MODE_SNIPPETS, chatModeSnippet, EDITABLE_PROMPT_IDS, savePromptTemplate } = await load();
  const modes = [
    'reader-summarize',
    'reader-explain-selection',
    'reader-find-related',
    'reader-define',
    'reader-quiz',
  ];
  for (const id of modes) {
    assert.equal(typeof CHAT_MODE_SNIPPETS[id], 'string', id);
    assert.ok(CHAT_MODE_SNIPPETS[id].length > 0, id);
    assert.equal(chatModeSnippet(id), CHAT_MODE_SNIPPETS[id]);
    assert.ok(!EDITABLE_PROMPT_IDS.includes(id), `${id} must not be editable`);
  }
  freshStorage();
  assert.equal(savePromptTemplate('reader-quiz', 'override attempt').ok, false);
});

test('digest.system is internal, non-editable and immune to stored overrides', async () => {
  const storage = freshStorage();
  const {
    INTERNAL_PROMPTS,
    getInternalPrompt,
    EDITABLE_PROMPT_IDS,
    PROMPT_IDS,
    PROMPT_DEFINITIONS,
    getAllPromptTemplates,
    savePromptTemplate,
  } = await load();
  const id = 'digest.system';

  assert.ok(Object.isFrozen(INTERNAL_PROMPTS));
  assert.equal(typeof INTERNAL_PROMPTS[id], 'string');
  assert.ok(INTERNAL_PROMPTS[id].length > 0);
  assert.equal(getInternalPrompt(id), INTERNAL_PROMPTS[id]);
  assert.equal(getInternalPrompt('not-a-prompt'), '');

  assert.ok(!EDITABLE_PROMPT_IDS.includes(id), 'digest.system must not be editable');
  assert.ok(!Object.values(PROMPT_IDS).includes(id), 'digest.system is not a user prompt id');
  assert.equal(PROMPT_DEFINITIONS[id], undefined, 'digest.system has no editable definition');
  assert.equal(getAllPromptTemplates()[id], undefined);
  assert.equal(savePromptTemplate(id, 'override attempt').ok, false);

  // Even a hand-written override in storage cannot change the internal text.
  const { LS_KEYS } = await loadConstants();
  storage.setItem(LS_KEYS.AI_PROMPTS, JSON.stringify({
    version: 1,
    prompts: { [id]: { template: 'hijacked', updatedAt: 1 } },
  }));
  assert.equal(getInternalPrompt(id), INTERNAL_PROMPTS[id]);
});

test('flashcard.missed is internal, non-editable and immune to stored overrides', async () => {
  const storage = freshStorage();
  const {
    INTERNAL_PROMPTS,
    getInternalPrompt,
    EDITABLE_PROMPT_IDS,
    PROMPT_IDS,
    PROMPT_DEFINITIONS,
    getAllPromptTemplates,
    savePromptTemplate,
  } = await load();
  const id = 'flashcard.missed';

  assert.ok(Object.isFrozen(INTERNAL_PROMPTS));
  assert.equal(typeof INTERNAL_PROMPTS[id], 'string');
  assert.ok(INTERNAL_PROMPTS[id].length > 0);
  assert.match(INTERNAL_PROMPTS[id], /front/i);
  assert.match(INTERNAL_PROMPTS[id], /back/i);
  assert.match(INTERNAL_PROMPTS[id], /\{"front"/);
  assert.equal(getInternalPrompt(id), INTERNAL_PROMPTS[id]);

  assert.ok(!EDITABLE_PROMPT_IDS.includes(id), 'flashcard.missed must not be editable');
  assert.ok(!Object.values(PROMPT_IDS).includes(id), 'flashcard.missed is not a user prompt id');
  assert.equal(PROMPT_DEFINITIONS[id], undefined, 'flashcard.missed has no editable definition');
  assert.equal(getAllPromptTemplates()[id], undefined);
  assert.equal(savePromptTemplate(id, 'override attempt').ok, false);

  // A hand-written override in storage cannot change the internal text.
  const { LS_KEYS } = await loadConstants();
  storage.setItem(LS_KEYS.AI_PROMPTS, JSON.stringify({
    version: 1,
    prompts: { [id]: { template: 'hijacked', updatedAt: 1 } },
  }));
  assert.equal(getInternalPrompt(id), INTERNAL_PROMPTS[id]);
});

test('the figure rule is internal: in the guardrails, never a template variable', async () => {
  freshStorage();
  const { FIGURE_GROUNDING_RULE, CHAT_GUARDRAILS, PROMPT_IDS, PROMPT_DEFINITIONS } = await load();

  assert.equal(
    FIGURE_GROUNDING_RULE,
    'If a captioned figure would clarify the answer, call search_figures and then read_figure; never describe an image you did not read.',
  );
  assert.ok(CHAT_GUARDRAILS.includes(FIGURE_GROUNDING_RULE), 'the chat guardrails carry the rule');

  // The rule is not part of an editable template, so an override can neither
  // remove it (guardrails are appended) nor turn it into a variable.
  for (const id of Object.values(PROMPT_IDS)) {
    const template = PROMPT_DEFINITIONS[id].defaultTemplate;
    assert.ok(!template.includes('search_figures'), `${id} does not carry the rule`);
    assert.ok(!template.includes('{{figure'), `${id} gained no figure variable`);
  }
});
