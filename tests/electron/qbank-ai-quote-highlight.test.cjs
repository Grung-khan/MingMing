// qbank-ai-quote-highlight.test.cjs - source-level guards for library quote
// highlighting in AI answers.
//
// qbank.js is a browser module (vendor React, DOM), so it cannot be imported
// under Node. These tests pin the wiring that matters: only quotes the
// retrieved library text verifies are marked, marks render as the walkthrough
// highlight, block and unverified quotes become compact end lines instead,
// decorations never reach saved chat history, and no sources means no marks.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('node:url');

const read = (file) => fs.readFileSync(path.join(process.cwd(), 'public', 'assets', file), 'utf8');
const readQbank = () => read('qbank.js');

// Slice one function/marker region so an assertion cannot be satisfied by the
// same text somewhere else in a 22k-line module.
function between(src, start, end) {
    const from = src.indexOf(start);
    assert.ok(from >= 0, `missing start marker: ${start}`);
    const to = end ? src.indexOf(end, from + start.length) : src.length;
    assert.ok(to > from, `missing end marker: ${end}`);
    return src.slice(from, to);
}

function annotationBody() {
    return between(readQbank(), 'function buildLibraryQuoteAnnotation(', 'function quoteAnnotationForMessage(');
}

// ---- inline-only verified marking ----------------------------------------

test('only a verified inline quote becomes a span over the untouched text', () => {
    const src = annotationBody();

    // The mark branch is guarded by verified && !blockquote && single line.
    assert.match(src, /if \(segment\.verified && !blockquote && !segment\.text\.includes\("\\n"\)\) \{/);
    assert.match(src, /marks\.push\(\{\n\s+start: start,\n\s+end: offset,/);

    // Nothing is injected into the model's text: no mark is ever built.
    assert.ok(!src.includes('<mark'));
    assert.ok(!src.includes('parts.push'));
});

test('verified blockquotes and unverified quotes become end lines, capped at two each', () => {
    const src = annotationBody();
    const qbank = readQbank();

    assert.match(qbank, /const QUOTE_LINE_LIMIT = 2;/);
    assert.ok(src.includes('`Quoted from library: "${truncateQuoteLine(quoteLineText(segment))}" - ${title}${suffix}`'));
    assert.ok(src.includes('`Unverified quote: "${truncateQuoteLine(entry.quote)}"`'));
    assert.match(src, /if \(segment\.verified && quotedLines < QUOTE_LINE_LIMIT\) \{/);
    assert.match(src, /if \(unverifiedLines >= QUOTE_LINE_LIMIT\) break;/);
    // A blockquote span starts at ">": it is never treated as inline.
    assert.match(qbank, /function isBlockquoteQuote\(text\) \{\n    return \/\^\\s\*>\/\.test/);
});

// ---- mark rendering -------------------------------------------------------

test('the shared renderer draws the marks and qbank has no duplicate renderer', () => {
    const qbank = readQbank();
    const renderer = read('ai-markdown.js');

    assert.ok(qbank.includes('import { RenderAIMessageMarkdown } from "./ai-markdown.js";'));
    assert.ok(!qbank.includes('function RenderInlineMarkdown('), 'the qbank duplicate is gone');
    assert.ok(!qbank.includes('function RenderAIMessageMarkdown('), 'the qbank duplicate is gone');

    // The mark is an explicit renderer option fed by spans.
    assert.match(renderer, /function normalizeQuoteMarks\(/);
    assert.match(renderer, /\[ "quote", rangeFinder\("quote"\) \]/);
    assert.match(renderer, /className: "mm-ai-library-quote"/);
    assert.match(renderer, /"data-mm-quote": mark\.docId \? String\(mark\.docId\) : void 0/);
    // A model-authored <mark> is never a token: no finder matches the tag.
    assert.ok(!/match\(\/<mark/.test(renderer));
});

test('the mark color is the walkthrough highlight, not a new palette', () => {
    const css = read('mm-ui-legacy.css');
    const qbank = readQbank();

    assert.match(css, /--mm-ai-highlight-bg:#fde047;/);
    assert.match(css, /--mm-ai-highlight-fg:#000000;/);
    assert.match(css, /\.mm-ai-library-quote \{[^}]*background-color:var\(--mm-ai-highlight-bg\);[^}]*color:var\(--mm-ai-highlight-fg\);/);
    // The walkthrough reads the same variables (literal only as a fallback).
    assert.ok(qbank.includes('var(--mm-ai-highlight-bg, #fde047)'));
    assert.ok(qbank.includes('var(--mm-ai-highlight-fg, #000000)'));
    assert.ok(!qbank.includes('background-color: #fde047 !important'), 'no separate walkthrough literal');
});

// ---- sources --------------------------------------------------------------

test('sources are the cited/retrieved doc ids read from the session index', () => {
    const qbank = readQbank();
    const hook = between(qbank, 'const { quote, citationDocIds } = buildExplanationQuote(', 'const seedId');

    assert.ok(qbank.includes('import { annotateLibraryQuotes } from "./ai-quote-highlight.js";'));
    assert.ok(qbank.includes('import { quoteSourceIds, mergeIndexedSources, buildConsultedLines } from "./ai-answer-sources.js";'));
    // Both confined sessions feed the quote index: online text verifies too.
    assert.match(hook, /librarySession: librarySession,/);
    assert.match(hook, /onlineSession: onlineAtSend,/);
    assert.match(hook, /retrievedDocs: retrievedDocs,/);
    assert.match(hook, /citations: citations/);
    // Ids are the retrieved docs first plus every cited id, deduped by the helper.
    assert.match(qbank, /const citationDocIds = citationList\.map\(citation => citation\?\.docId\)\.filter\(Boolean\);/);
    assert.match(qbank, /mergeIndexedSources\(sessions, quoteSourceIds\(retrievedDocs, citationDocIds\)\)/);
    assert.ok(!hook.includes('librarySession.getIndexedSources'), 'the library-only index call is gone');
    // The annotation goes through the owned helper, not a hand-rolled matcher.
    assert.match(annotationBody(), /annotateLibraryQuotes\(text, sourceList\)/);
});

test('without a session or sources the answer renders unchanged', () => {
    const qbank = readQbank();
    const src = annotationBody();

    assert.match(src, /if \(!text\) return null;/);
    // With no sources the counts are still reported, but no reference line is
    // added: the answer keeps rendering exactly as written.
    assert.match(src, /if \(sourceList\.length > 0\) for \(const entry of annotation\.unmatched\)/);
    assert.match(between(qbank, 'function quoteAnnotationForMessage(', 'function QuoteReferenceLines('), /if \(typeof quoteSources !== "function" \|\| !message \|\| "assistant" !== message\.role\) return null;/);
    // The renderer always gets the original text plus the verified spans.
    assert.ok(qbank.includes('RenderAIMessageMarkdown(explanationText, { quoteMarks: explanationQuote?.marks })'));
    assert.ok(qbank.includes('RenderAIMessageMarkdown(message.content, { quoteMarks: messageQuotes.get(message.id)?.marks })'));
});

// ---- counts ---------------------------------------------------------------

// buildLibraryQuoteAnnotation is local to the browser module, so evaluate its
// real source with the pure annotator and the small formatting helpers it
// uses. The counts are behaviour, not a source grep.
let annotationLoader = null;
function loadAnnotation() {
    annotationLoader ||= (async () => {
        const { annotateLibraryQuotes } = await import(pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'ai-quote-highlight.js')).href);
        const src = annotationBody();
        return new Function(
            'annotateLibraryQuotes', 'isBlockquoteQuote',
            'oneLineQuote', 'truncateQuoteLine', 'quoteLineText',
            'QUOTE_LINE_LIMIT', 'QUOTE_TITLE_MAX',
            `${src}\nreturn buildLibraryQuoteAnnotation;`
        )(
            annotateLibraryQuotes,
            (text) => /^\s*>/.test(String(text ?? '')),
            (value) => String(value ?? '').replace(/\s+/g, ' ').trim(),
            (value, max = 80) => {
                const flat = String(value ?? '').replace(/\s+/g, ' ').trim();
                return flat.length <= max ? flat : `${flat.slice(0, Math.max(0, max - 3)).trimEnd()}...`;
            },
            (segment) => String(segment?.text ?? '').replace(/^["“]/, '').replace(/["”]$/, ''),
            2,
            120
        );
    })();
    return annotationLoader;
}

test('counts: an answer with no quotes', async () => {
    const annotate = await loadAnnotation();
    const result = annotate('A plain answer with no quoted passage at all.', [ { docId: '1', title: 'Doc', text: 'unrelated library text' } ]);

    assert.equal(result.sources, 1);
    assert.equal(result.matched, 0);
    assert.equal(result.unverified, 0);
    assert.equal(result.markdown, 'A plain answer with no quoted passage at all.');
    assert.deepEqual(result.lines, []);
});

test('counts: a quote verified against a source', async () => {
    const annotate = await loadAnnotation();
    const quote = 'the renin angiotensin system raises blood pressure';
    const result = annotate(`The answer says "${quote}".`, [ { docId: '7', title: 'Cardiology', text: `Background. ${quote}. More text.` } ]);

    assert.equal(result.sources, 1);
    assert.equal(result.matched, 1);
    assert.equal(result.unverified, 0);
    assert.equal(result.marked, 1);
});

test('counts: a quote that does not match any source', async () => {
    const annotate = await loadAnnotation();
    const result = annotate('It claims "a passage about potassium channels that is absent".', [ { docId: '7', title: 'Cardiology', text: 'sodium channels and the heart' } ]);

    assert.equal(result.sources, 1);
    assert.equal(result.matched, 0);
    assert.equal(result.unverified, 1);
    assert.equal(result.marked, 0);
});

test('counts: multiple sources and multiple quotes', async () => {
    const annotate = await loadAnnotation();
    const result = annotate('"first passage alpha beta" and "second passage gamma delta" and "third passage omega"', [
        { docId: '1', title: 'One', text: 'first passage alpha beta' },
        { docId: '2', title: 'Two', text: 'second passage gamma delta' }
    ]);

    assert.equal(result.sources, 2);
    assert.equal(result.matched, 2);
    assert.equal(result.unverified, 1);
});

test('counts: no sources still reports the quoted spans', async () => {
    const annotate = await loadAnnotation();
    const answer = 'It claims "a passage about potassium channels that is absent".';
    const result = annotate(answer, []);

    assert.equal(result.sources, 0);
    assert.equal(result.matched, 0);
    assert.equal(result.unverified, 1);
    // No sources means no reference lines: the answer renders as written.
    assert.deepEqual(result.lines, []);
    assert.equal(result.markdown, answer);
});

test('the annotation model carries the spans and every count field', () => {
    assert.match(annotationBody(), /return \{ markdown: text, marks, lines, marked: marks\.length, sources: sourceList\.length, matched, unverified \};/);
});

test('counts: a verified quote is a span over the untouched answer', async () => {
    const annotate = await loadAnnotation();
    const quote = 'the renin angiotensin system raises blood pressure';
    const answer = `First "${quote}" then more.`;
    const result = annotate(answer, [ { docId: '7', title: 'Cardiology', text: `Background. ${quote}.` } ]);

    // The text is never rewritten: no mark tag, no reference line.
    assert.equal(result.markdown, answer);
    assert.equal(result.marks.length, 1);
    const [ mark ] = result.marks;
    assert.equal(answer.slice(mark.start, mark.end), `"${quote}"`);
    assert.equal(mark.docId, '7');
    assert.equal(mark.title, 'Cardiology');
});

test('counts: a model-authored mark is never trusted', async () => {
    const annotate = await loadAnnotation();
    const answer = 'A <mark data-mm-quote="9">forged</mark> claim.';
    const result = annotate(answer, []);

    assert.equal(result.markdown, answer);
    assert.deepEqual(result.marks, []);
    assert.equal(result.marked, 0);
});

// ---- diagnostics ----------------------------------------------------------

test('diagnostics receive the quote counts from the shared builder', () => {
    const qbank = readQbank();

    // The explanation's quote annotation is handed to the shared builder,
    // which owns the zero fallbacks and the row labels.
    assert.match(qbank, /quote: explanation\?\.quote/);
    assert.match(qbank, /buildQbankDiagnosticGroups\(/);
    assert.ok(!qbank.includes('[ "Quote sources"'));
    assert.ok(!qbank.includes('[ "Quotes matched"'));
    assert.ok(!qbank.includes('[ "Unverified quotes"'));
});

test('the quote log carries counts only, once per explanation', () => {
    const qbank = readQbank();
    const log = between(qbank, 'at.info("AI quotes"', '}, "AI");');

    assert.match(log, /sources: quote\?\.sources \|\| 0/);
    assert.match(log, /matched: quote\?\.matched \|\| 0/);
    assert.match(log, /unverified: quote\?\.unverified \|\| 0/);
    // Counts only: no quote text, title or doc id reaches the log.
    const withoutCounts = log.replace(/quote\?\.(sources|matched|unverified)/g, '');
    assert.ok(!/text|title|docId|quote:/.test(withoutCounts));
    assert.equal(qbank.match(/at\.info\("AI quotes"/g).length, 1);
});

// ---- end-line rendering ---------------------------------------------------

test('the reference lines render under the answer', () => {
    const qbank = readQbank();
    const aiTab = between(qbank, 'function AiTabContent(', '// ---- Question Display & Chat Panel ----');

    assert.match(qbank, /function QuoteReferenceLines\(\{ lines: lines \}\)/);
    assert.ok(aiTab.includes('s.jsx(QuoteReferenceLines, {'));
    assert.ok(aiTab.includes('lines: explanationQuote?.lines'));
    assert.ok(aiTab.includes('lines: messageQuotes.get(message.id)?.lines'));
    assert.match(qbank, /explanationQuote = aiExplanation\?\.quote \|\| null/);
});

// ---- history stripping ----------------------------------------------------

test('quote decorations are stripped before chat history is saved', () => {
    const qbank = readQbank();
    const strip = between(qbank, 'function stripQuoteDecorations(', 'function stripChatDecorations(');
    const history = between(qbank, 'function stripChatDecorations(', '// ---- Tutor chat');

    assert.ok(strip.includes('.replace(/<mark\\b[^>]*data-mm-quote="[^"]*"[^>]*>([\\s\\S]*?)<\\/mark>/g, "$1")'));
    assert.ok(strip.includes('.replace(/\\n?Quoted from library: "[^"\\n]*" - [^\\n]*/g, "")'));
    assert.ok(strip.includes('.replace(/\\n?Unverified quote: "[^"\\n]*"/g, "")'));
    assert.match(history, /const \{ citations: citations, toolActivity: toolActivity, figures: figures, \.\.\.rest \} = message;/);
    assert.match(history, /if \(!\("quote" in rest\) && !\("quoteLines" in rest\)\) return rest;/);
    assert.match(history, /const \{ quote: quote, quoteLines: quoteLines, \.\.\.plain \} = rest;/);
    assert.match(history, /if \("string" == typeof plain\.content\) plain\.content = stripQuoteDecorations\(plain\.content\);/);
    // The saved shape is the plain role/content/timestamp message.
    assert.match(history, /return plain;/);
});
