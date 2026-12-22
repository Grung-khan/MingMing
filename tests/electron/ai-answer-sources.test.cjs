// ai-answer-sources.test.cjs - behavioural tests for the reference material
// built from what a tool session actually retrieved (local and online).
//
// The module has no DOM, storage or network, so each test supplies plain
// objects and inspects the returned values.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-answer-sources.js');
let loaded = null;

function load() {
    if (!loaded) loaded = import(pathToFileURL(MODULE).href);
    return loaded;
}

test('limits are frozen and sane', async () => {
    const { ANSWER_SOURCE_LIMITS } = await load();
    assert.ok(Object.isFrozen(ANSWER_SOURCE_LIMITS));
    assert.equal(ANSWER_SOURCE_LIMITS.maxLines, 4);
    assert.equal(ANSWER_SOURCE_LIMITS.titleMax, 120);
});

test('collectRetrieved normalizes, dedupes and keeps order', async () => {
    const { collectRetrieved } = await load();
    const out = collectRetrieved([
        { docId: '12', title: 'Harrison', read: true },
        { docId: 'pmid:99', source: 'online', title: 'Trial', pmid: '99', read: true },
        { docId: '12', read: false, title: '' },
        'junk',
        null,
    ]);
    assert.equal(out.length, 2);
    assert.deepEqual(out.map(e => e.docId), ['12', 'pmid:99']);
    assert.equal(out[0].read, true, 'a later read flag merges in');
    assert.equal(out[0].source, 'local');
    assert.equal(out[1].source, 'online');
    assert.equal(out[1].pmcid, '');
});

test('collectRetrieved tolerates non-array input', async () => {
    const { collectRetrieved } = await load();
    assert.deepEqual(collectRetrieved(undefined), []);
    assert.deepEqual(collectRetrieved('nope'), []);
});

test('quoteSourceIds puts retrieved ids first, then citations, deduped', async () => {
    const { quoteSourceIds } = await load();
    const ids = quoteSourceIds(
        [{ docId: '7' }, { docId: 'pmid:1' }],
        [{ docId: 'pmid:1' }, '8', { id: '7' }, ''],
    );
    assert.deepEqual(ids, ['7', 'pmid:1', '8']);
});

test('mergeIndexedSources merges sessions, longest text wins, bad sessions skipped', async () => {
    const { mergeIndexedSources } = await load();
    const local = { getIndexedSources: ids => ids.map(id => ({ docId: id, title: '', text: 'short' })) };
    const online = {
        getIndexedSources: () => [
            { docId: 'pmid:1', title: 'Abstract', text: 'a much longer abstract text' },
        ],
    };
    const broken = { getIndexedSources: () => { throw new Error('boom'); } };
    const out = mergeIndexedSources([local, online, broken, null, {}], ['7', 'pmid:1']);
    assert.equal(out.length, 2);
    assert.equal(out.find(e => e.docId === '7').text, 'short');
    const abstract = out.find(e => e.docId === 'pmid:1');
    assert.equal(abstract.text, 'a much longer abstract text');
    assert.equal(abstract.title, 'Abstract');
});

test('mergeIndexedSources tolerates malformed input', async () => {
    const { mergeIndexedSources } = await load();
    assert.deepEqual(mergeIndexedSources(undefined, undefined), []);
    assert.deepEqual(mergeIndexedSources([{ getIndexedSources: () => 'nope' }], ['1']), []);
});

test('buildConsultedLines lists read sources only, local and online', async () => {
    const { buildConsultedLines } = await load();
    const lines = buildConsultedLines([
        { docId: '12', title: 'Harrison', read: true },
        { docId: '13', title: 'Unread', read: false },
        { docId: 'pmid:99', source: 'online', title: 'Trial', pmid: '99', read: true },
    ]);
    assert.deepEqual(lines, [
        'Consulted: Harrison - Docs #12',
        'Consulted: Trial - PubMed PMID 99',
    ]);
});

test('buildConsultedLines names PMC over PMID and survives a bare id', async () => {
    const { buildConsultedLines } = await load();
    const lines = buildConsultedLines([
        { docId: 'PMC5', source: 'online', pmcid: 'PMC5', pmid: '9', read: true },
        { docId: 'pmid:9', source: 'online', read: true },
    ]);
    assert.deepEqual(lines, ['Consulted: PMC PMC5', 'Consulted: PubMed pmid:9']);
});

test('buildConsultedLines is silent when the answer already has references', async () => {
    const { buildConsultedLines } = await load();
    const retrieved = [{ docId: '12', title: 'Harrison', read: true }];
    assert.deepEqual(buildConsultedLines(retrieved, { hasReference: true }), []);
    assert.equal(buildConsultedLines(retrieved).length, 1);
});

test('buildConsultedLines caps, truncates titles and tolerates bad options', async () => {
    const { buildConsultedLines, ANSWER_SOURCE_LIMITS } = await load();
    const retrieved = Array.from({ length: 10 }, (_, i) => ({ docId: String(i), title: 'T'.repeat(200), read: true }));
    assert.equal(buildConsultedLines(retrieved).length, ANSWER_SOURCE_LIMITS.maxLines);
    assert.equal(buildConsultedLines(retrieved, { limit: 2 }).length, 2);
    assert.equal(buildConsultedLines(retrieved, { limit: 0 }).length, 0);
    const long = buildConsultedLines(retrieved, { limit: 1 })[0];
    assert.ok(long.length < 200);
    assert.ok(long.includes('\u2026'));
    assert.deepEqual(buildConsultedLines(retrieved, 'bad'), buildConsultedLines(retrieved));
});

test('buildConsultedLines skips entries with no label', async () => {
    const { buildConsultedLines } = await load();
    assert.deepEqual(buildConsultedLines([{ read: true }, { docId: '', read: true }]), []);
});
