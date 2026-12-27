// ai-online-tools.test.cjs - behavioural tests for the confined online-source
// tool executor.
//
// The module is pure apart from the injected `invoke`, so a fake invoke records
// exactly what would cross the Tauri boundary. These tests cover confinement
// (fixed command and op shapes, no URL, no host), the read-after-search gate,
// the budgets, provenance, JATS normalization, the passage cache and the
// citation helper.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-online-tools.js');
let loaded = null;

function load() {
    if (!loaded) loaded = import(pathToFileURL(MODULE).href);
    return loaded;
}

// Records every (command, args) pair and answers from `handlers` by op.
function fakeInvoke(handlers = {}) {
    const calls = [];
    const invoke = async (command, args) => {
        calls.push({ command, args });
        if (command !== 'ncbi_request') throw new Error(`unexpected command: ${command}`);
        const op = args && args.req ? args.req.op : undefined;
        const handler = handlers[op];
        if (handler === undefined) throw new Error(`unexpected op: ${op}`);
        return typeof handler === 'function' ? handler(args.req, calls) : handler;
    };
    invoke.calls = calls;
    return invoke;
}

function ok(body) {
    return { status: 200, body, truncated: false, cached: false };
}

const PUBMED_SUMMARY = JSON.stringify({
    result: {
        uids: ['111', '222'],
        '111': {
            uid: '111',
            title: 'Heart <i>failure</i> review',
            fulljournalname: 'Cardiology Today',
            pubdate: '2021 Mar',
            authors: [{ name: 'A One' }, { name: 'B Two' }, { name: 'C Three' }, { name: 'D Four' }],
            articleids: [
                { idtype: 'doi', value: '10.1000/x' },
                { idtype: 'pmc', value: 'PMC555' },
            ],
        },
        '222': {
            uid: '222',
            title: 'Second article',
            source: 'J',
            pubdate: '2019',
            authors: [{ name: 'E Five' }],
            articleids: [],
        },
    },
});

const PMC_ESEARCH = JSON.stringify({ esearchresult: { idlist: ['333'] } });

const JATS = `<?xml version="1.0" encoding="UTF-8"?>
<article>
  <front>
    <article-title>Heart &amp; Lung Study</article-title>
    <abstract><p>Heart failure outcomes in 100 patients.</p></abstract>
  </front>
  <body>
    <sec>
      <title>Methods</title>
      <p>We studied heart failure carefully.</p>
      <table-wrap>
        <table>
          <tr><th>Group</th><th>N</th></tr>
          <tr><td>A</td><td>50</td></tr>
        </table>
      </table-wrap>
    </sec>
  </body>
</article>`;

function defaultHandlers() {
    return {
        pubmed_search: ok(PUBMED_SUMMARY),
        pubmed_abstract: ok('The abstract <b>text</b>.\nSecond line.'),
        pmc_search: ok(PMC_ESEARCH),
        pmc_fulltext: ok(JATS),
    };
}

async function sessionWith(handlers = defaultHandlers(), limits) {
    const { createOnlineToolSession } = await load();
    const invoke = fakeInvoke(handlers);
    const session = createOnlineToolSession({ invoke, limits });
    return { session, invoke };
}

// ---- declarations ---------------------------------------------------------

test('declarations: exactly seven tools, data arguments only', async () => {
    const { buildOnlineToolDeclarations, ONLINE_TOOL_LIMITS } = await load();
    const declarations = buildOnlineToolDeclarations();

    assert.deepEqual(declarations.map((d) => d.name), [
        'search_pubmed',
        'read_pubmed_abstract',
        'search_pmc',
        'read_pmc_article',
        'outline_pmc_article',
        'search_pmc_passage',
        'read_pmc_passage',
    ]);
    assert.equal(declarations.length, 7);

    assert.deepEqual(ONLINE_TOOL_LIMITS, {
        maxNetworkCalls: 12,
        maxCalls: 10,
        maxTotalChars: 40000,
        maxArticleChars: 20000,
    });
    assert.ok(Object.isFrozen(ONLINE_TOOL_LIMITS));

    const forbidden = ['host', 'url', 'uri', 'db_id', 'dbId', 'path', 'sql', 'file', 'database'];
    for (const declaration of declarations) {
        assert.equal(declaration.parameters.type, 'OBJECT');
        assert.ok(Array.isArray(declaration.parameters.required));

        const keys = [];
        (function walk(node) {
            if (!node || typeof node !== 'object') return;
            for (const [key, value] of Object.entries(node)) {
                keys.push(key);
                walk(value);
            }
        })(declaration);

        for (const key of forbidden) {
            assert.ok(!keys.includes(key), `${declaration.name} leaks ${key}`);
        }
    }

    const byName = Object.fromEntries(declarations.map((d) => [d.name, d]));
    assert.deepEqual(Object.keys(byName.search_pubmed.parameters.properties), ['query', 'limit']);
    assert.deepEqual(Object.keys(byName.read_pubmed_abstract.parameters.properties), ['pmid']);
    assert.deepEqual(Object.keys(byName.search_pmc.parameters.properties), ['query', 'limit']);
    assert.deepEqual(Object.keys(byName.read_pmc_article.parameters.properties), ['pmcid']);
    assert.deepEqual(Object.keys(byName.outline_pmc_article.parameters.properties), ['pmcid']);
    assert.deepEqual(Object.keys(byName.search_pmc_passage.parameters.properties), [
        'pmcid',
        'query',
        'limit',
    ]);
    assert.deepEqual(Object.keys(byName.read_pmc_passage.parameters.properties), [
        'pmcid',
        'passage_id',
        'context',
    ]);
});

// ---- query derivation -----------------------------------------------------

test('deriveOnlineQuery: lowercase, stopwords and short tokens dropped', async () => {
    const { deriveOnlineQuery } = await load();
    assert.equal(
        deriveOnlineQuery('The patient with Heart Failure and the Lung'),
        'heart failure lung',
    );
    assert.equal(deriveOnlineQuery('a b cd ef heart'), 'heart');
    assert.equal(deriveOnlineQuery('heart heart failure HEART'), 'heart failure');
    assert.equal(deriveOnlineQuery(''), '');
    assert.equal(deriveOnlineQuery(null), '');
});

test('deriveOnlineQuery: at most eight terms and at most 160 characters', async () => {
    const { deriveOnlineQuery } = await load();

    const eight = deriveOnlineQuery(
        'alpha bravo charlie delta echo foxtrot golf hotel india juliet',
    );
    assert.equal(eight, 'alpha bravo charlie delta echo foxtrot golf hotel');

    // Eight distinct 30-character tokens would join to 247 characters.
    const long = Array.from({ length: 8 }, (_, i) => `${String.fromCharCode(97 + i).repeat(29)}${i}`).join(' ');
    const capped = deriveOnlineQuery(long);
    assert.ok(capped.length <= 160, `length ${capped.length}`);
    assert.ok(!capped.endsWith(' '));
    // Never a half token: the cut lands on a term boundary.
    for (const term of capped.split(' ')) assert.equal(term.length, 30);
});

test('search queries are derived to content terms before the invoke', async () => {
    const { deriveOnlineQuery } = await load();
    const { session, invoke } = await sessionWith(defaultHandlers(), { maxNetworkCalls: 8 });

    const vignette = [
        'A 54-year-old patient with heart failure and the following findings:',
        ...Array.from({ length: 80 }, () => 'the patient is stable and the exam is normal'),
    ].join(' ');
    assert.ok(vignette.length >= 2000, `vignette ${vignette.length}`);

    const derived = deriveOnlineQuery(vignette);
    assert.ok(derived.length > 0 && derived.length <= 160, `derived ${derived.length}`);
    assert.notEqual(derived, vignette);

    const pubmed = await session.execute('search_pubmed', { query: vignette });
    assert.equal(pubmed.ok, true);
    assert.equal(
        invoke.calls[0].args.req.term,
        derived,
        'the invoke receives the derived term string, not the original text',
    );

    const pmc = await session.execute('search_pmc', { query: vignette });
    assert.equal(pmc.ok, true);
    assert.equal(invoke.calls[1].args.req.term, derived);
});

test('a query with no content terms is rejected before the invoke', async () => {
    const { session, invoke } = await sessionWith();
    const result = await session.execute('search_pubmed', { query: 'the and of with a patient' });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'invalid_args');
    assert.equal(invoke.calls.length, 0);
    assert.equal(session.calls, 0);
});

// ---- invoke shape ---------------------------------------------------------

test('every invoke is ncbi_request with a fixed op shape and no URL', async () => {
    // Four upstream requests: two for the PubMed search plus two reads.
    const { session, invoke } = await sessionWith(defaultHandlers(), { maxNetworkCalls: 8 });

    await session.execute('search_pubmed', { query: 'heart failure' });
    await session.execute('read_pubmed_abstract', { pmid: '111' });
    await session.execute('search_pmc', { query: 'heart failure' });
    await session.execute('read_pmc_article', { pmcid: 'PMC333' });

    assert.deepEqual(
        invoke.calls.map((call) => call.command),
        ['ncbi_request', 'ncbi_request', 'ncbi_request', 'ncbi_request'],
    );

    const reqs = invoke.calls.map((call) => call.args.req);
    assert.deepEqual(reqs.map((req) => req.op), [
        'pubmed_search',
        'pubmed_abstract',
        'pmc_search',
        'pmc_fulltext',
    ]);
    assert.deepEqual(reqs[0], { op: 'pubmed_search', term: 'heart failure', retmax: 5 });
    assert.deepEqual(reqs[1], { op: 'pubmed_abstract', id: '111' });
    assert.deepEqual(reqs[2], { op: 'pmc_search', term: 'heart failure', retmax: 5 });
    assert.deepEqual(reqs[3], { op: 'pmc_fulltext', pmcid: 'PMC333' });

    const allowed = new Set(['op', 'term', 'retmax', 'id', 'ids', 'pmcid']);
    for (const call of invoke.calls) {
        assert.deepEqual(Object.keys(call.args), ['req']);
        for (const key of Object.keys(call.args.req)) assert.ok(allowed.has(key), key);
        assert.doesNotMatch(JSON.stringify(call.args), /https?:\/\//);
        assert.equal(call.args.req.host, undefined);
        assert.equal(call.args.req.url, undefined);
        assert.equal(call.args.req.db_id, undefined);
        assert.equal(call.args.req.path, undefined);
        assert.equal(call.args.req.sql, undefined);
    }
});

test('host, url, db_id, path and sql arguments are rejected before any invoke', async () => {
    const { session, invoke } = await sessionWith();

    for (const key of ['host', 'url', 'db_id', 'path', 'sql']) {
        const result = await session.execute('search_pubmed', { query: 'x', [key]: 'evil' });
        assert.equal(result.ok, false, key);
        assert.equal(result.code, 'forbidden_arg', key);
    }
    assert.equal(invoke.calls.length, 0);
    assert.equal(session.calls, 0);
    assert.equal(session.networkCalls, 0);
});

// ---- read after search ----------------------------------------------------

test('read before search is rejected without a network call', async () => {
    const { session, invoke } = await sessionWith();

    const abstract = await session.execute('read_pubmed_abstract', { pmid: '111' });
    assert.equal(abstract.ok, false);
    assert.equal(abstract.code, 'id_not_searched');

    const article = await session.execute('read_pmc_article', { pmcid: 'PMC333' });
    assert.equal(article.ok, false);
    assert.equal(article.code, 'id_not_searched');

    const outline = await session.execute('outline_pmc_article', { pmcid: 'PMC333' });
    assert.equal(outline.ok, false);
    assert.equal(outline.code, 'article_not_loaded');

    assert.equal(invoke.calls.length, 0);
    assert.equal(session.networkCalls, 0);
});

test('an id not returned by the search cannot be read', async () => {
    const { session } = await sessionWith();
    await session.execute('search_pubmed', { query: 'heart' });

    const result = await session.execute('read_pubmed_abstract', { pmid: '999' });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'id_not_searched');
});

// ---- budgets --------------------------------------------------------------

test('network budget: a PubMed search costs two calls and is refused when it cannot fit', async () => {
    const { session, invoke } = await sessionWith(defaultHandlers(), { maxNetworkCalls: 1 });

    const refused = await session.execute('search_pubmed', { query: 'heart' });
    assert.equal(refused.ok, false);
    assert.equal(refused.code, 'budget_exhausted');
    assert.equal(invoke.calls.length, 0);

    // One request still fits.
    const pmc = await session.execute('search_pmc', { query: 'heart' });
    assert.equal(pmc.ok, true);
    assert.equal(session.networkCalls, 1);

    const after = await session.execute('search_pmc', { query: 'lung' });
    assert.equal(after.ok, false);
    assert.equal(after.code, 'budget_exhausted');
    assert.equal(invoke.calls.length, 1);
});

test('network budget: six PubMed searches exhaust the default twelve', async () => {
    const { session } = await sessionWith();
    for (const query of ['heart', 'lung', 'kidney', 'liver', 'brain', 'skin']) {
        assert.equal((await session.execute('search_pubmed', { query })).ok, true);
    }
    assert.equal(session.networkCalls, 12);

    const seventh = await session.execute('search_pubmed', { query: 'bone' });
    assert.equal(seventh.ok, false);
    assert.equal(seventh.code, 'budget_exhausted');
});

test('call budget: maxCalls counts model-facing calls', async () => {
    const { session } = await sessionWith(defaultHandlers(), { maxCalls: 1 });

    assert.equal((await session.execute('search_pubmed', { query: 'heart' })).ok, true);
    const second = await session.execute('search_pmc', { query: 'heart' });
    assert.equal(second.ok, false);
    assert.equal(second.code, 'budget_exhausted');
    assert.equal(session.calls, 1);
    assert.equal(session.isExhausted(), true);
    assert.equal(session.canCall('search_pmc'), false);
});

test('character budget: abstract text is cut to what is left', async () => {
    const handlers = {
        pubmed_search: ok(
            JSON.stringify({ result: { uids: ['111'], '111': { uid: '111', title: 'Hi' } } }),
        ),
        pubmed_abstract: ok('abcdefghijklmnopqrstuvwxyz'),
    };
    // The search row is charged at its serialized size (not title length), so
    // measure that charge with a generous budget first, then size the real
    // session's budget to leave exactly 18 chars for the abstract.
    const probe = await sessionWith(handlers, { maxTotalChars: 100000 });
    await probe.session.execute('search_pubmed', { query: 'heart' });
    const charged = probe.session.chars;
    assert.ok(charged > 2, 'search row charged serialized size, not just the title');

    const { session } = await sessionWith(handlers, { maxTotalChars: charged + 18 });

    await session.execute('search_pubmed', { query: 'heart' });
    const result = await session.execute('read_pubmed_abstract', { pmid: '111' });
    assert.equal(result.ok, true);
    assert.equal(result.data.charCount, 18);
    assert.equal(result.data.truncated, true);
    assert.match(result.data.text, /^<untrusted_source/);
    assert.ok(result.data.text.includes('abcdefghijklmnopqr'));
    assert.ok(!result.data.text.includes('abcdefghijklmnopqrs'));
    assert.equal(session.chars, charged + 18);
});

test('article cap: maxArticleChars caps one abstract', async () => {
    const { session } = await sessionWith(defaultHandlers(), { maxArticleChars: 5 });
    await session.execute('search_pubmed', { query: 'heart' });
    const result = await session.execute('read_pubmed_abstract', { pmid: '111' });
    assert.equal(result.ok, true);
    assert.equal(result.data.charCount, 5);
    assert.equal(result.data.truncated, true);
});

// ---- provenance -----------------------------------------------------------

test('provenance is unique, ordered and its URL is built from the id', async () => {
    const { session } = await sessionWith(defaultHandlers(), { maxNetworkCalls: 8 });

    await session.execute('search_pubmed', { query: 'heart' });
    await session.execute('read_pubmed_abstract', { pmid: '111' });
    await session.execute('search_pubmed', { query: 'heart again' });
    await session.execute('search_pmc', { query: 'heart' });
    await session.execute('read_pmc_article', { pmcid: 'PMC333' });

    const docs = session.getRetrievedDocs();
    assert.deepEqual(docs.map((doc) => doc.docId), ['111', '222', 'PMC333']);
    assert.deepEqual(docs.map((doc) => doc.kind), ['pubmed', 'pubmed', 'pmc']);
    for (const doc of docs) assert.equal(doc.source, 'online');

    assert.equal(docs[0].pmid, '111');
    assert.equal(docs[0].title, 'Heart failure review');
    assert.equal(docs[0].url, 'https://pubmed.ncbi.nlm.nih.gov/111/');

    assert.equal(docs[2].pmcid, 'PMC333');
    assert.equal(docs[2].title, 'Heart & Lung Study');
    assert.equal(docs[2].url, 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC333/');

    // A copy: mutating it does not touch the session.
    docs[0].title = 'changed';
    assert.equal(session.getRetrievedDocs()[0].title, 'Heart failure review');
});

// ---- JATS -----------------------------------------------------------------

test('normalizeJatsToText: sections, table and entities become plain text', async () => {
    const { normalizeJatsToText } = await load();
    const text = normalizeJatsToText(JATS);

    assert.ok(text.includes('Heart & Lung Study'), text);
    assert.ok(text.includes('Heart failure outcomes in 100 patients.'), text);
    assert.ok(text.includes('Methods'), text);
    assert.ok(text.includes('We studied heart failure carefully.'), text);
    assert.ok(text.includes('Group'), text);
    assert.ok(text.includes('50'), text);
    assert.ok(text.includes('|'), 'table cells separated');
    assert.ok(!text.includes('<'), 'no tags survive');
    assert.ok(!text.includes('&amp;'), 'entities decoded');
});

test('normalizeJatsToText: bad input yields an empty string and output is capped', async () => {
    const { normalizeJatsToText } = await load();
    assert.equal(normalizeJatsToText(''), '');
    assert.equal(normalizeJatsToText(null), '');
    assert.equal(normalizeJatsToText(42), '');

    const long = `<p>${'word '.repeat(500)}</p>`;
    const capped = normalizeJatsToText(long, 100);
    assert.equal(capped.length, 100);
});

test('a long PMC article returns an outline, a 2k preview and a hint', async () => {
    const paragraphs = Array.from(
        { length: 40 },
        () => `<p>${'heart failure evidence '.repeat(20)}</p>`,
    ).join('');
    const longJats = `<article><front><article-title>Long Study</article-title></front><body><sec><title>Section One</title>${paragraphs}</sec></body></article>`;

    const { session } = await sessionWith({
        ...defaultHandlers(),
        pmc_fulltext: ok(longJats),
    });

    await session.execute('search_pmc', { query: 'heart' });
    const result = await session.execute('read_pmc_article', { pmcid: 'PMC333' });
    assert.equal(result.ok, true);
    assert.equal(result.data.truncated, true);
    const inner = result.data.text
        .replace(/^<untrusted_source[^>]*>\n/, '')
        .replace(/\n<\/untrusted_source>$/, '');
    assert.ok(inner.length <= 2000, `preview ${inner.length}`);
    assert.match(result.data.hint, /read_pmc_passage/);
    assert.ok(result.data.outline.chars > 8000);
    assert.ok(result.data.outline.passages >= 1);
    assert.ok(inner.includes('Section One'), 'preview keeps the section title');
});

// ---- passage tools use the cache ------------------------------------------

test('passage tools use the cached index and make no second network call', async () => {
    // The passage sequence is longer than the default six model-facing calls.
    const { session, invoke } = await sessionWith(defaultHandlers(), { maxCalls: 10 });

    await session.execute('search_pmc', { query: 'heart' });
    const read = await session.execute('read_pmc_article', { pmcid: 'PMC333' });
    assert.equal(read.ok, true);
    const invokesAfterRead = invoke.calls.length;
    assert.equal(invokesAfterRead, 2);
    assert.equal(session.networkCalls, 2);

    const again = await session.execute('read_pmc_article', { pmcid: 'PMC333' });
    assert.equal(again.ok, true);

    const outline = await session.execute('outline_pmc_article', { pmcid: 'PMC333' });
    assert.equal(outline.ok, true);
    assert.equal(outline.data.passages >= 1, true);

    const search = await session.execute('search_pmc_passage', {
        pmcid: 'PMC333',
        query: 'heart',
    });
    assert.equal(search.ok, true);
    assert.ok(search.data.matches.length >= 1);
    assert.match(search.data.matches[0].text, /^<untrusted_source/);

    const passage = await session.execute('read_pmc_passage', {
        pmcid: 'PMC333',
        passage_id: search.data.matches[0].passageId,
    });
    assert.equal(passage.ok, true);
    assert.match(passage.data.text, /^<untrusted_source/);

    const unknown = await session.execute('read_pmc_passage', {
        pmcid: 'PMC333',
        passage_id: 'p999',
    });
    assert.equal(unknown.ok, false);
    assert.equal(unknown.code, 'unknown_passage');

    // Nothing after the first read reached the transport.
    assert.equal(invoke.calls.length, invokesAfterRead);
    assert.equal(session.networkCalls, 2);
});

// ---- indexed sources ------------------------------------------------------

test('search results are retrieved but not read, so they have no source text', async () => {
    const { session } = await sessionWith();

    await session.execute('search_pubmed', { query: 'heart' });
    const docs = session.getRetrievedDocs();
    assert.deepEqual(docs.map((doc) => doc.docId), ['111', '222']);
    for (const doc of docs) assert.equal(doc.read, false);
    assert.deepEqual(session.getIndexedSources(['111', '222']), []);
});

test('read tools fill the source map: abstract, article and passage', async () => {
    const { session } = await sessionWith(defaultHandlers(), { maxCalls: 10 });
    const byId = () =>
        Object.fromEntries(session.getRetrievedDocs().map((doc) => [doc.docId, doc]));

    await session.execute('search_pubmed', { query: 'heart' });
    const abstract = await session.execute('read_pubmed_abstract', { pmid: '111' });
    assert.equal(abstract.ok, true);
    assert.equal(byId()['111'].read, true);
    assert.equal(byId()['222'].read, false, 'an unread search hit stays unread');

    const abstractSources = session.getIndexedSources(['111']);
    assert.equal(abstractSources.length, 1);
    assert.equal(abstractSources[0].docId, '111');
    assert.equal(abstractSources[0].title, 'Heart failure review');
    assert.ok(abstractSources[0].text.includes('The abstract text'));

    await session.execute('search_pmc', { query: 'heart' });
    const article = await session.execute('read_pmc_article', { pmcid: 'PMC333' });
    assert.equal(article.ok, true);
    assert.equal(byId()['PMC333'].read, true);

    const articleSources = session.getIndexedSources(['PMC333']);
    assert.equal(articleSources.length, 1);
    assert.ok(articleSources[0].text.includes('We studied heart failure carefully.'));

    const search = await session.execute('search_pmc_passage', {
        pmcid: 'PMC333',
        query: 'carefully',
    });
    assert.equal(search.ok, true);
    assert.ok(search.data.matches.length >= 1);

    // A passage search is still a search hit: it does not change the read flag
    // or the stored source.
    const beforePassage = session.getIndexedSources(['PMC333'])[0].text;
    const passage = await session.execute('read_pmc_passage', {
        pmcid: 'PMC333',
        passage_id: search.data.matches[0].passageId,
    });
    assert.equal(passage.ok, true);
    assert.equal(byId()['PMC333'].read, true);
    const afterPassage = session.getIndexedSources(['PMC333']);
    assert.equal(afterPassage.length, 1);
    assert.equal(afterPassage[0].docId, 'PMC333');
    assert.ok(afterPassage[0].text.length >= beforePassage.length);
});

test('getIndexedSources respects per-doc and total caps; options only lower', async () => {
    const { session } = await sessionWith(defaultHandlers());

    await session.execute('search_pmc', { query: 'heart' });
    await session.execute('read_pmc_article', { pmcid: 'PMC333' });

    const full = session.getIndexedSources(['PMC333'])[0].text;
    assert.ok(full.length > 20);

    assert.equal(session.getIndexedSources(['PMC333'], { maxDocChars: 5 })[0].text.length, 5);
    assert.equal(session.getIndexedSources(['PMC333'], { maxTotalChars: 3 })[0].text.length, 3);

    // A raised or invalid option is clamped to the hard bound.
    const raised = session.getIndexedSources(['PMC333'], { maxDocChars: 10_000_000 });
    assert.equal(raised[0].text.length, Math.min(full.length, 60000));
    const invalid = session.getIndexedSources(['PMC333'], { maxDocChars: -1 });
    assert.equal(invalid[0].text.length, full.length);
});

test('stored source text is capped per document', async () => {
    const longJats = `<article><front><article-title>Long</article-title></front><body><p>${'heart failure '.repeat(6000)}</p></body></article>`;
    const { session } = await sessionWith({ ...defaultHandlers(), pmc_fulltext: ok(longJats) });

    await session.execute('search_pmc', { query: 'heart' });
    assert.equal((await session.execute('read_pmc_article', { pmcid: 'PMC333' })).ok, true);

    const [source] = session.getIndexedSources(['PMC333']);
    assert.equal(source.text.length, 60000);
});

test('the total cap keeps the newest documents and trims the oldest', async () => {
    const big = (label) =>
        `<article><front><article-title>${label}</article-title></front><body><p>${`${label} text `.repeat(6000)}</p></body></article>`;
    const { session } = await sessionWith(
        {
            ...defaultHandlers(),
            pmc_search: ok(JSON.stringify({ esearchresult: { idlist: ['333', '444'] } })),
            pmc_fulltext: (req) => ok(req.pmcid === 'PMC333' ? big('alpha') : big('bravo')),
        },
        { maxCalls: 10 },
    );

    await session.execute('search_pmc', { query: 'heart' });
    assert.equal((await session.execute('read_pmc_article', { pmcid: 'PMC333' })).ok, true);
    assert.equal((await session.execute('read_pmc_article', { pmcid: 'PMC444' })).ok, true);

    const first = session.getIndexedSources(['PMC333'])[0];
    const second = session.getIndexedSources(['PMC444'])[0];
    assert.equal(second.text.length, 60000, 'the newest document is kept whole');
    assert.equal(first.text.length, 40000, 'the oldest is trimmed to the total cap');
    assert.equal(first.text.length + second.text.length, 100000);
});

test('getIndexedSources never invokes the source again', async () => {
    const { session, invoke } = await sessionWith(defaultHandlers());

    await session.execute('search_pmc', { query: 'heart' });
    await session.execute('read_pmc_article', { pmcid: 'PMC333' });

    const before = invoke.calls.length;
    session.getIndexedSources(['PMC333']);
    assert.equal(invoke.calls.length, before);
});

test('reset clears the source map and read flags', async () => {
    const { session } = await sessionWith(defaultHandlers());

    await session.execute('search_pubmed', { query: 'heart' });
    await session.execute('read_pubmed_abstract', { pmid: '111' });
    assert.equal(session.getIndexedSources(['111']).length, 1);

    session.reset();
    assert.deepEqual(session.getRetrievedDocs(), []);
    assert.deepEqual(session.getIndexedSources(['111']), []);

    // A fresh retrieval starts unread again.
    await session.execute('search_pubmed', { query: 'heart' });
    for (const doc of session.getRetrievedDocs()) assert.equal(doc.read, false);
});

test('getIndexedSources ignores malformed ids and ids never retrieved', async () => {
    const { session } = await sessionWith(defaultHandlers());

    await session.execute('search_pubmed', { query: 'heart' });
    await session.execute('read_pubmed_abstract', { pmid: '111' });

    const bad = ['', null, undefined, '999', 'not-an-id', 'PMC1234567890', 0, -1, {}];
    assert.deepEqual(session.getIndexedSources(bad), []);
    assert.deepEqual(session.getIndexedSources('111'), []);
    assert.deepEqual(
        session.getIndexedSources(['111', '111', 'PMC111']).map((source) => source.docId),
        ['111'],
        'ids are deduped',
    );
});

// ---- citations ------------------------------------------------------------

test('extractOnlineCitedIds: every form, deduped and in text order', async () => {
    const { extractOnlineCitedIds } = await load();

    assert.deepEqual(extractOnlineCitedIds('[pmid:123]'), [{ kind: 'pmid', id: '123' }]);
    assert.deepEqual(extractOnlineCitedIds('PMID 456'), [{ kind: 'pmid', id: '456' }]);
    assert.deepEqual(extractOnlineCitedIds('PubMed 789'), [{ kind: 'pmid', id: '789' }]);
    assert.deepEqual(extractOnlineCitedIds('[pmcid:PMC111]'), [{ kind: 'pmcid', id: 'PMC111' }]);
    assert.deepEqual(extractOnlineCitedIds('PMCID PMC222'), [{ kind: 'pmcid', id: 'PMC222' }]);
    assert.deepEqual(extractOnlineCitedIds('PMC333'), [{ kind: 'pmcid', id: 'PMC333' }]);

    assert.deepEqual(
        extractOnlineCitedIds('PMC333, then [pmid:123], then PMID 123 again, and PMCID pmc444'),
        [
            { kind: 'pmcid', id: 'PMC333' },
            { kind: 'pmid', id: '123' },
            { kind: 'pmcid', id: 'PMC444' },
        ],
    );
});

test('extractOnlineCitedIds: negatives', async () => {
    const { extractOnlineCitedIds } = await load();
    assert.deepEqual(extractOnlineCitedIds('PMID abc'), []);
    assert.deepEqual(extractOnlineCitedIds('PMC'), []);
    assert.deepEqual(extractOnlineCitedIds('PMC1234567890'), []);
    assert.deepEqual(extractOnlineCitedIds('PMID 1234567890'), []);
    assert.deepEqual(extractOnlineCitedIds('(choice 123)'), []);
    assert.deepEqual(extractOnlineCitedIds(''), []);
    assert.deepEqual(extractOnlineCitedIds(null), []);
});

// ---- errors ---------------------------------------------------------------

test('errors are coded and short, never a URL or a body', async () => {
    const handlers = {
        ...defaultHandlers(),
        pmc_search: () => {
            throw new Error('ncbi_http_429');
        },
    };
    const { session } = await sessionWith(handlers);

    const result = await session.execute('search_pmc', { query: 'heart' });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'ncbi_http_429');
    assert.equal(result.reason, 'ncbi_http_429');
    assert.ok(result.reason.length <= 200);
    assert.doesNotMatch(JSON.stringify(result), /https?:\/\//);

    const unknown = await session.execute('delete_everything', {});
    assert.equal(unknown.ok, false);
    assert.equal(unknown.code, 'unknown_tool');

    const badId = await session.execute('read_pubmed_abstract', { pmid: 'not-an-id' });
    assert.equal(badId.ok, false);
    assert.equal(badId.code, 'invalid_id');
    assert.ok(badId.reason.length <= 200);
});

// ---- opt-in logging -------------------------------------------------------

function collectingLogger() {
    const entries = [];
    return {
        entries,
        info: (event, data, tag) => entries.push({ level: 'info', event, data, tag }),
        warn: (event, data, tag) => entries.push({ level: 'warn', event, data, tag }),
    };
}

test('an injected logger gets op/status/bytes/cached, never the query or text', async () => {
    const { createOnlineToolSession } = await load();
    const logger = collectingLogger();
    const invoke = fakeInvoke(defaultHandlers());
    const session = createOnlineToolSession({ invoke, logger });

    await session.execute('search_pubmed', { query: 'heart failure' });

    assert.equal(logger.entries.length, 1);
    const entry = logger.entries[0];
    assert.equal(entry.level, 'info');
    assert.equal(entry.event, 'AI online request');
    assert.deepEqual(entry.data, {
        op: 'pubmed_search',
        status: 200,
        bytes: PUBMED_SUMMARY.length,
        cached: false,
    });
    assert.equal(entry.tag, 'AI');

    const serialized = JSON.stringify(logger.entries);
    assert.ok(!serialized.includes('heart failure'), 'the query text is never logged');
    assert.ok(!serialized.includes('Heart'), 'no upstream text is logged');
});

test('a cached response is logged as cached', async () => {
    const { createOnlineToolSession } = await load();
    const logger = collectingLogger();
    const invoke = async () => ({ status: 200, body: 'cached body', truncated: false, cached: true });
    const session = createOnlineToolSession({ invoke, logger });

    await session.execute('search_pmc', { query: 'heart' });
    assert.equal(logger.entries[0].data.cached, true);
    assert.equal(logger.entries[0].data.bytes, 'cached body'.length);
});

test('a failed online request logs its op and fixed code only', async () => {
    const { createOnlineToolSession } = await load();
    const logger = collectingLogger();
    const invoke = fakeInvoke({
        ...defaultHandlers(),
        pmc_search: () => {
            throw new Error('ncbi_http_429');
        },
    });
    const session = createOnlineToolSession({ invoke, logger });

    const result = await session.execute('search_pmc', { query: 'heart failure' });

    assert.equal(result.ok, false);
    assert.equal(result.code, 'ncbi_http_429');
    assert.equal(logger.entries.length, 1);
    assert.equal(logger.entries[0].level, 'warn');
    assert.equal(logger.entries[0].event, 'AI online request failed');
    assert.deepEqual(logger.entries[0].data, { op: 'pmc_search', code: 'ncbi_http_429' });
    assert.ok(!JSON.stringify(logger.entries).includes('heart failure'));
});

test('a logger that throws never fails a tool call', async () => {
    const { createOnlineToolSession } = await load();
    const invoke = fakeInvoke(defaultHandlers());
    const session = createOnlineToolSession({
        invoke,
        logger: {
            info() {
                throw new Error('logger boom');
            },
        },
    });
    const result = await session.execute('search_pubmed', { query: 'heart' });
    assert.equal(result.ok, true);
});

test('without a logger nothing is logged', async () => {
    const { createOnlineToolSession } = await load();
    const invoke = fakeInvoke(defaultHandlers());
    const session = createOnlineToolSession({ invoke });
    const result = await session.execute('search_pubmed', { query: 'heart' });
    assert.equal(result.ok, true);
});
