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

test('only a verified inline quote is wrapped in a mark', () => {
    const src = annotationBody();

    // The mark branch is guarded by verified && !blockquote && single line.
    assert.match(src, /if \(segment\.verified && !blockquote && !segment\.text\.includes\("\\n"\)\) \{/);
    assert.match(src, /parts\.push\(`<mark data-mm-quote="\$\{escapeQuoteAttribute\(docId\)\}" data-mm-quote-title="\$\{escapeQuoteAttribute\(title\)\}">\$\{segment\.text\}<\/mark>`\);/);
    assert.match(src, /marked \+= 1;/);

    // Every other quote keeps its original text - no mark is added.
    assert.match(src, /parts\.push\(segment\.text\);/);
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

test('RenderInlineMarkdown renders <mark data-mm-quote> as a highlighted mark', () => {
    const src = between(readQbank(), 'function RenderInlineMarkdown(', 'function IsBulletLine(');

    assert.ok(src.includes('[ "quote", rest.match(/<mark\\b([^>]*)>([\\s\\S]*?)<\\/mark>/) ]'));
    assert.match(src, /else if \("quote" === hit\.type\) \{/);
    assert.match(src, /className: "mm-ai-library-quote"/);
    assert.match(src, /"data-mm-quote": docId \|\| void 0/);
    assert.match(src, /title: quoteTitle \? `\$\{quoteTitle\} · Docs #\$\{docId\}` : docId \? `Docs #\$\{docId\}` : void 0/);
    // The mark body and attributes are data, never re-parsed as markdown.
    assert.match(src, /children: hit\.match\[2\]/);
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
    const hook = between(qbank, 'const quote = librarySession ?', 'const seedId');

    assert.ok(qbank.includes('import { annotateLibraryQuotes } from "./ai-quote-highlight.js";'));
    assert.match(hook, /librarySession \? buildLibraryQuoteAnnotation\(result\.text \?\? "", librarySession\.getIndexedSources\(\[/);
    assert.match(hook, /\.\.\.citations\.map\(citation => citation\.docId\),/);
    assert.match(hook, /\.\.\.librarySession\.getRetrievedDocs\(\)\.map\(doc => doc\.docId\)/);
    // The annotation goes through the owned helper, not a hand-rolled matcher.
    assert.match(annotationBody(), /annotateLibraryQuotes\(text, sourceList\)/);
});

test('without a session or sources the answer renders unchanged', () => {
    const qbank = readQbank();
    const src = annotationBody();

    assert.match(src, /if \(!text \|\| sourceList\.length === 0\) return null;/);
    assert.match(src, /if \(!annotation\.segments\.length\) return null;/);
    assert.match(between(qbank, 'function quoteAnnotationForMessage(', 'function QuoteReferenceLines('), /if \(typeof quoteSources !== "function" \|\| !message \|\| "assistant" !== message\.role\) return null;/);
    assert.ok(qbank.includes('explanationQuote ? RenderAIMessageMarkdown(explanationQuote.markdown) : RenderAIMessageMarkdown(explanationText)'));
    assert.ok(qbank.includes('messageQuotes.has(message.id) ? RenderAIMessageMarkdown(messageQuotes.get(message.id).markdown) : RenderAIMessageMarkdown(message.content)'));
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
    assert.match(history, /const \{ citations: citations, toolActivity: toolActivity, \.\.\.rest \} = message;/);
    assert.match(history, /if \(!\("quote" in rest\) && !\("quoteLines" in rest\)\) return rest;/);
    assert.match(history, /const \{ quote: quote, quoteLines: quoteLines, \.\.\.plain \} = rest;/);
    assert.match(history, /if \("string" == typeof plain\.content\) plain\.content = stripQuoteDecorations\(plain\.content\);/);
    // The saved shape is the plain role/content/timestamp message.
    assert.match(history, /return plain;/);
});
