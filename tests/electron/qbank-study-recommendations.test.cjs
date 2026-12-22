// qbank-study-recommendations.test.cjs - wiring tests for the study
// recommendation panel in qbank.js.
//
// qbank.js is a browser module, so this suite asserts its source contract the
// same way the other qbank tests do: the shared builder, the library priority,
// the doc-id guard, the docId open path, the empty state, the AI picks request
// and the bounded AI input.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('node:url');

const QBANK = path.join(process.cwd(), 'public', 'assets', 'qbank.js');

function readQbankSource() {
    return fs.readFileSync(QBANK, 'utf8');
}

function countOccurrences(src, snippet) {
    return src.split(snippet).length - 1;
}

function sliceBetween(src, startMarker, endMarker) {
    const start = src.indexOf(startMarker);
    assert.notEqual(start, -1, `expected ${startMarker} in qbank.js`);
    const end = src.indexOf(endMarker, start);
    assert.notEqual(end, -1, `expected ${endMarker} after ${startMarker}`);
    return src.slice(start, end);
}

// ---- shared builder --------------------------------------------------------

test('one shared builder drives both session roots', () => {
    const src = readQbankSource();

    assert.equal(countOccurrences(src, 'function buildStudyRecommendations('), 1);
    assert.equal(countOccurrences(src, 'await buildStudyRecommendations({'), 2, 'both roots call the shared builder');
    assert.equal(countOccurrences(src, 'setStudyRecommendations(outcome.items)'), 2);
    assert.equal(countOccurrences(src, 'setStudyRecommendationInfo({'), 4, 'reset + result in each root');

    // The two duplicated inline blocks (and their old log line) are gone.
    assert.equal(src.includes('Built UWorld study recommendations'), false);
    assert.equal(src.includes('No UWorld study recommendations found'), false);
});

// ---- library source priority ----------------------------------------------

test('library resolution prefers the per-bank AI library, then the reference library', () => {
    const src = readQbankSource();
    const resolver = sliceBetween(
        src,
        'async function resolveStudyRecommendationLibrary(',
        'async function buildStudyRecommendations('
    );

    const aiMap = resolver.indexOf('getBankLibraryKey(progressKey)');
    const reference = resolver.indexOf('resolveReferenceLibrary(bankPath)');
    assert.notEqual(aiMap, -1, 'reads the per-bank AI library key');
    assert.notEqual(reference, -1, 'falls back to the reference library');
    assert.ok(aiMap < reference, 'the AI map is consulted before the reference mapping');

    assert.match(resolver, /source: "ai-map"/);
    assert.match(resolver, /source: "reference"/);
    assert.doesNotMatch(resolver, /resolveDbId|bankDbId/, 'the bank itself is never a library candidate');
});

test('the builder logs which library was used, with its key and source', () => {
    const src = readQbankSource();
    const builder = sliceBetween(src, 'async function buildStudyRecommendations(', 'function openPreferenceSettings(');

    assert.match(builder, /at\.info\("Resolved study recommendation library",\s*\{\s*libraryKey: library\.libraryKey,\s*source: library\.source\s*\}/);
});

// ---- guard -----------------------------------------------------------------

test('only guarded doc ids can reach the displayed cards', async () => {
    const src = readQbankSource();
    const builder = sliceBetween(src, 'async function buildStudyRecommendations(', 'function openPreferenceSettings(');

    assert.match(builder, /createAllowedDocIdGuard\(hits, library\.libraryKey\)/);
    assert.match(builder, /allowedDocId: \{\s*guard: guard,\s*libraryKey: library\.libraryKey\s*\}/);
    assert.match(builder, /mergeLibraryMatches\(\{/);
    assert.match(builder, /shapeStudyRecommendations\(cards, \{/);

    // The guard the wiring relies on refuses an unknown doc id and a changed
    // library key.
    const { createAllowedDocIdGuard } = await import(
        pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'ai-library-suggest.js')).href
    );
    const guard = createAllowedDocIdGuard([{ docId: 'd1' }], 'lib-a');
    assert.equal(guard.isAllowed('d1', 'lib-a'), true);
    assert.equal(guard.isAllowed('d2', 'lib-a'), false, 'a hit outside the snapshot is refused');
    assert.equal(guard.isAllowed('d1', 'lib-b'), false, 'a hit from another library is refused');
});

// ---- docId open path -------------------------------------------------------

test('opening a recommendation targets its exact docId, not a title search', () => {
    const src = readQbankSource();

    assert.equal(countOccurrences(src, 'setCitationTarget(target)'), 2, 'both roots open the target');

    const handlerStart = src.indexOf('onArticleClick: studyRecommendations.length > 0 ? (e, t) => {');
    assert.notEqual(handlerStart, -1);
    const handler = src.slice(handlerStart, handlerStart + 600);
    assert.match(handler, /recommendation\?\.docId && studyRecommendationLibraryConfig/);
    assert.match(handler, /docId: recommendation\.docId/);
    assert.match(handler, /config: studyRecommendationLibraryConfig/);

    // ArticleReaderModal already prefers the doc id over the title search.
    assert.ok(src.includes('libraryDbId && !initialDocId && initialArticleTitle'));
    assert.ok(src.includes('ft.getDocument(libraryDbId, initialDocId)'));
});

// ---- empty state -----------------------------------------------------------

test('an empty or failed match is quiet and never blocks the results screen', () => {
    const src = readQbankSource();

    assert.ok(src.includes('No related articles found in ${library.libraryName}'));
    assert.ok(src.includes('No library linked for study recommendations'));
    assert.ok(src.includes('children: studyRecommendationMessage'), 'Hr renders the quiet line');

    // The build runs after the results are shown, in a detached async block.
    const firstBlock = sliceBetween(src, 'setStudyRecommendations([]), setStudyRecommendationInfo({', 'setShowResults(!0);');
    assert.match(firstBlock, /\(async \(\) => \{/);
    assert.doesNotMatch(firstBlock, /^\s*await buildStudyRecommendations/m, 'the results screen does not await the build');
});

// ---- AI picks --------------------------------------------------------------

test('AI picks ranks matched candidates with one abortable request', () => {
    const src = readQbankSource();
    const hook = sliceBetween(src, 'function useAiStudyPicks(', 'function toggleAiLibrarySelection(');

    assert.equal(countOccurrences(src, 'aiStudyPicks = useAiStudyPicks({'), 2, 'both roots own the picker');
    assert.match(hook, /buildAiRecommendationInput\(\{/);
    assert.match(hook, /geminiClient\.generateChatResponse\(prompt, \[\], \{/);
    assert.match(hook, /signal: controller\.signal/);
    assert.match(hook, /new AbortController/);
    assert.match(hook, /controller\.abort\(\)/);
    assert.match(hook, /status: "error"/);
    assert.match(hook, /normalizeRecommendationTitle\(/);

    // One request at a time, and the picks reorder the matched list.
    assert.match(hook, /if \(controllerRef\.current \|\| !latest\.recommendations\.length\) return;/);
    assert.match(hook, /order: \[ \.\.\.picked,/);

    // Inline error and the AI badge in the section.
    assert.ok(src.includes('aiPicks?.error'));
    assert.ok(src.includes('children: aiPicks.error'));
    assert.ok(src.includes('aiPickedIds.includes(e.articleId)'));
    assert.ok(src.includes('children: "AI"'));
    assert.ok(src.includes('orderedStudyRecommendations.map'));
});

// ---- no marked-answer leak -------------------------------------------------

test('the AI input carries no marked answer, question id or correct answer', () => {
    const src = readQbankSource();
    const builder = sliceBetween(src, 'async function buildStudyRecommendations(', 'function openPreferenceSettings(');
    const topicsStart = builder.indexOf('topics.push({');
    assert.notEqual(topicsStart, -1);
    const topics = builder.slice(topicsStart, builder.indexOf('});', topicsStart));

    for (const key of ['topic:', 'system:', 'discipline:', 'stem:']) {
        assert.ok(topics.includes(key), `topics carry ${key}`);
    }
    assert.doesNotMatch(topics, /marked|selectedAnswer|correct_answer|questionId/);

    const hook = sliceBetween(src, 'function useAiStudyPicks(', 'function toggleAiLibrarySelection(');
    assert.doesNotMatch(hook, /markedQuestionIndexes|selectedAnswerByIndex|correct_answer/);
    assert.match(hook, /missedQuestions: latest\.topics/);
});
