// ai-markdown.test.cjs - behavioural tests for the shared AI markdown
// renderer.
//
// ai-markdown.js imports the vendor jsx runtime, which is a generated bundle.
// Load a copy with its imports stripped and a recording jsx stub injected, so
// the rendered element tree can be inspected in Node without a DOM.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-markdown.js');

function jsx(type, props, key) {
    return { type, props: props || {}, key };
}

const jsxRuntime = { jsx, jsxs: jsx, Fragment: Symbol.for('react.fragment') };
const ReactStub = { Fragment: jsxRuntime.Fragment };

function load() {
    let source = fs.readFileSync(MODULE, 'utf8');
    source = source.replace(/^import .*;\s*$/gm, '');
    source = source.replace(/^export\s+/gm, '');
    const factory = new Function(
        's',
        'j',
        `${source}\nreturn { RenderInlineMarkdown, RenderMarkdownTable, RenderAIMessageMarkdown, MAX_MARKDOWN_CHARS };`
    );
    return factory(jsxRuntime, ReactStub);
}

// ---- tree helpers ---------------------------------------------------------

function childNodes(node) {
    if (node === null || node === undefined || typeof node === 'boolean') return [];
    if (Array.isArray(node)) return node.flatMap(childNodes);
    if (typeof node === 'string' || typeof node === 'number') return [String(node)];
    if (typeof node === 'object' && node.type !== undefined) return childNodes(node.props?.children);
    return [];
}

function textOf(node) {
    return childNodes(node).join('');
}

function findAll(node, predicate, out = []) {
    if (node === null || node === undefined || typeof node === 'boolean') return out;
    if (Array.isArray(node)) {
        for (const child of node) findAll(child, predicate, out);
        return out;
    }
    if (typeof node !== 'object') return out;
    if (predicate(node)) out.push(node);
    findAll(node.props?.children, predicate, out);
    return out;
}

// ---- inline markdown ------------------------------------------------------

test('inline: bold, italic and code become real elements', () => {
    const { RenderInlineMarkdown } = load();
    const tree = RenderInlineMarkdown('a **bold** and *italic* and `code`');

    assert.equal(textOf(tree), 'a bold and italic and code');
    assert.deepEqual(
        findAll(tree, node => ['strong', 'em', 'code'].includes(node.type)).map(node => node.type),
        ['strong', 'em', 'code']
    );
    assert.equal(findAll(tree, node => node.type === 'code')[0].props.className, 'mm-ai-inline-code');
});

test('inline: only real link schemes become anchors', () => {
    const { RenderInlineMarkdown } = load();

    const link = findAll(RenderInlineMarkdown('[docs](https://example.com/a)'), node => node.type === 'a')[0];
    assert.equal(link.props.href, 'https://example.com/a');
    assert.equal(link.props.target, '_blank');
    assert.equal(link.props.rel, 'noreferrer noopener');
    assert.equal(link.props.className, 'mm-ai-link');

    const mail = findAll(RenderInlineMarkdown('[mail](mailto:a@b.c)'), node => node.type === 'a')[0];
    assert.equal(mail.props.href, 'mailto:a@b.c');

    for (const unsafe of ['javascript:void(0)', 'data:text/html,x', '/relative/path']) {
        const tree = RenderInlineMarkdown(`[click](${unsafe})`);
        assert.equal(findAll(tree, node => node.type === 'a').length, 0, `${unsafe} must not become a link`);
        // The renderer drops the URL, never the text. A URL containing ")"
        // (javascript:void(0)) leaves the trailing bracket as plain text.
        assert.ok(textOf(tree).startsWith('click'), 'the link text survives as plain text');
    }
});

test('inline: no href="#" fallback exists anywhere', () => {
    const { RenderInlineMarkdown } = load();
    const tree = RenderInlineMarkdown('[bad](javascript:void(0)) [also bad](data:text/plain,x)');
    assert.deepEqual(findAll(tree, node => node.props?.href === '#'), []);
});

test('inline: earliest token wins and the rest is plain text', () => {
    const { RenderInlineMarkdown } = load();
    const tree = RenderInlineMarkdown('plain **bold** then *italic* and `code`');
    assert.equal(textOf(tree), 'plain bold then italic and code');
    assert.deepEqual(
        findAll(tree, node => ['strong', 'em', 'code'].includes(node.type)).map(node => node.type),
        ['strong', 'em', 'code']
    );

    // An unclosed marker is literal text, never a half token.
    assert.equal(textOf(RenderInlineMarkdown('a ** b * c ` d')), 'a ** b * c ` d');
    assert.equal(findAll(RenderInlineMarkdown('a ** b * c ` d'), node => ['strong', 'em', 'code'].includes(node.type)).length, 0);
});

// ---- input cap ------------------------------------------------------------

test('long input is capped with a visible marker', () => {
    const { RenderAIMessageMarkdown, MAX_MARKDOWN_CHARS } = load();
    const tree = RenderAIMessageMarkdown('a'.repeat(MAX_MARKDOWN_CHARS + 10000));
    const text = textOf(tree);

    assert.ok(text.length <= MAX_MARKDOWN_CHARS + '\n\n[truncated]'.length);
    assert.ok(text.endsWith('[truncated]'));
    assert.equal(text.slice(0, MAX_MARKDOWN_CHARS), 'a'.repeat(MAX_MARKDOWN_CHARS), 'the kept prefix is untouched');
});

test('markdown after the cap is not parsed', () => {
    const { RenderAIMessageMarkdown, MAX_MARKDOWN_CHARS } = load();
    const tree = RenderAIMessageMarkdown('a'.repeat(MAX_MARKDOWN_CHARS) + ' **late bold**');
    assert.equal(findAll(tree, node => node.type === 'strong').length, 0);
});

test('short input is unchanged and carries no marker', () => {
    const { RenderAIMessageMarkdown } = load();
    const tree = RenderAIMessageMarkdown('short **bold** text');
    assert.equal(textOf(tree), 'short bold text');
    assert.ok(!textOf(tree).includes('[truncated]'));
});

// ---- tables ---------------------------------------------------------------

test('tables: wrapper and table keep the committed class contract', () => {
    const { RenderMarkdownTable } = load();
    const lines = ['| A | B |', '| --- | --- |', '| **x** | 2 |', '| y | |'];
    const tree = RenderMarkdownTable(lines, 'table-key');

    assert.equal(tree.type, 'div');
    assert.equal(tree.props.className, 'mm-ai-table-wrap');
    assert.equal(tree.key, 'table-key');

    const table = findAll(tree, node => node.type === 'table')[0];
    assert.equal(table.props.className, 'mm-ai-table');

    assert.equal(findAll(tree, node => node.type === 'th').length, 2);
    const cells = findAll(tree, node => node.type === 'td');
    assert.equal(cells.length, 4, 'short rows are padded to the column count');
    assert.equal(cells[0].props.children[0].type, 'strong', 'inline markdown runs inside cells');
    assert.equal(textOf(cells[1]), '2');
    assert.equal(textOf(cells[3]), '', 'the missing cell is empty');
});

// ---- message blocks -------------------------------------------------------

test('message markdown: headings, paragraphs, lists, quote, fence and table', () => {
    const { RenderAIMessageMarkdown } = load();
    const markdown = [
        '## Title',
        '',
        'first line',
        'second line',
        '',
        '- one',
        '- two with **bold**',
        '',
        '1. first',
        '2. second',
        '',
        '> quoted',
        '',
        '```js',
        'const x = 1;',
        '```',
        '',
        '| H |',
        '| --- |',
        '| c |'
    ].join('\n');
    const tree = RenderAIMessageMarkdown(markdown);

    const heading = findAll(tree, node => node.type === 'h2')[0];
    assert.equal(heading.props.className, 'mm-ai-heading');
    assert.equal(textOf(heading), 'Title');

    const paragraphs = findAll(tree, node => node.type === 'p');
    assert.equal(textOf(paragraphs[0]), 'first line second line', 'soft breaks join one paragraph');

    const unordered = findAll(tree, node => node.type === 'ul');
    assert.equal(unordered.length, 1);
    assert.equal(unordered[0].props.className, 'mm-ai-list');
    assert.equal(unordered[0].props.children.length, 2);
    assert.equal(textOf(unordered[0].props.children[1]), 'two with bold');

    assert.equal(findAll(tree, node => node.type === 'ol').length, 1);
    assert.equal(textOf(findAll(tree, node => node.type === 'blockquote')[0]), 'quoted');

    const pre = findAll(tree, node => node.type === 'pre')[0];
    assert.equal(pre.props.className, 'mm-ai-code-block');
    const code = findAll(pre, node => node.type === 'code')[0];
    assert.equal(code.props.className, 'language-js');
    assert.equal(textOf(code), 'const x = 1;');

    assert.equal(findAll(tree, node => node.type === 'table').length, 1);
});

test('message markdown: fenced code stays literal', () => {
    const { RenderAIMessageMarkdown } = load();
    const tree = RenderAIMessageMarkdown('```\n**not bold**\n```');

    assert.equal(findAll(tree, node => node.type === 'strong').length, 0);
    assert.equal(textOf(tree), '**not bold**');
});

test('message markdown: empty input renders an empty fragment', () => {
    const { RenderAIMessageMarkdown } = load();
    const tree = RenderAIMessageMarkdown(null);

    assert.equal(tree.type, jsxRuntime.Fragment);
    assert.deepEqual(childNodes(tree), []);
});

// ---- sup/sub --------------------------------------------------------------

test('inline: bare sup/sub tags render as elements', () => {
    const { RenderInlineMarkdown } = load();
    const tree = RenderInlineMarkdown('H<sub>2</sub>O and 10<sup>-3</sup> mEq/L');

    assert.equal(textOf(tree), 'H2O and 10-3 mEq/L');
    assert.equal(findAll(tree, node => node.type === 'sub').length, 1);
    assert.equal(findAll(tree, node => node.type === 'sup').length, 1);
    assert.equal(textOf(findAll(tree, node => node.type === 'sup')[0]), '-3');
});

test('inline: sup/sub attributes are dropped, never rendered', () => {
    const { RenderInlineMarkdown } = load();
    const tree = RenderInlineMarkdown('<sup onclick="alert(1)" style="x">2</sup>');
    const sup = findAll(tree, node => node.type === 'sup')[0];

    assert.ok(sup, 'the tag itself is recognized');
    assert.equal(sup.props.onclick, undefined);
    assert.equal(sup.props.style, undefined);
    assert.deepEqual(Object.keys(sup.props), ['children'], 'only children is ever passed');
    assert.equal(textOf(sup), '2');
    assert.equal(textOf(tree), '2');
});

test('inline: sup/sub nesting is capped and unclosed tags stay literal', () => {
    const { RenderInlineMarkdown } = load();
    const nested = '<sup>'.repeat(6) + 'x' + '</sup>'.repeat(6);
    const tree = RenderInlineMarkdown(nested);

    assert.equal(findAll(tree, node => node.type === 'sup').length, 3);
    assert.ok(textOf(tree).includes('<sup>'));

    const unclosed = RenderInlineMarkdown('a <sup>b');
    assert.equal(findAll(unclosed, node => node.type === 'sup').length, 0);
    assert.equal(textOf(unclosed), 'a <sup>b');
});

// ---- entities -------------------------------------------------------------

test('inline: named and numeric entities decode exactly once', () => {
    const { RenderInlineMarkdown } = load();

    assert.equal(textOf(RenderInlineMarkdown('&sup2; &times; &mu; &Delta; &le; &rarr;')), '\u00b2 \u00d7 \u00b5 \u0394 \u2264 \u2192');
    assert.equal(textOf(RenderInlineMarkdown('&#178; &#x00B2; &#x2192;')), '\u00b2 \u00b2 \u2192');
    assert.equal(textOf(RenderInlineMarkdown('&bogus; & &amp;')), '&bogus; & &');
});

test('inline: double-encoded tags never become elements', () => {
    const { RenderInlineMarkdown } = load();

    // One decode: &amp;lt; -> &lt;, never a second pass to "<".
    const double = RenderInlineMarkdown('&amp;lt;sup&amp;gt;');
    assert.equal(textOf(double), '&lt;sup&gt;');
    assert.equal(findAll(double, node => node.type === 'sup').length, 0);

    // Single-encoded tags are text too: decoding happens after tokenization.
    const single = RenderInlineMarkdown('&lt;sup&gt;2&lt;/sup&gt;');
    assert.equal(textOf(single), '<sup>2</sup>');
    assert.equal(findAll(single, node => node.type === 'sup').length, 0);
});

test('inline: code spans keep entities and tags verbatim', () => {
    const { RenderInlineMarkdown } = load();
    const tree = RenderInlineMarkdown('`&lt;sup&gt; &amp; <sup>2</sup>`');
    const code = findAll(tree, node => node.type === 'code')[0];

    assert.equal(textOf(code), '&lt;sup&gt; &amp; <sup>2</sup>');
    assert.equal(findAll(tree, node => node.type === 'sup').length, 0);
});

// ---- math -----------------------------------------------------------------

test('inline: math is atomic', () => {
    const { RenderInlineMarkdown } = load();

    const dollar = findAll(RenderInlineMarkdown('$E = mc^2$'), node => node.type === 'code' && node.props.className === 'mm-ai-math');
    assert.equal(dollar.length, 1);
    assert.equal(textOf(dollar[0]), 'E = mc^2');

    const braced = RenderInlineMarkdown('H_{2}O and Fe^{3+}');
    assert.equal(textOf(braced), 'H2O and Fe3+');
    assert.equal(findAll(braced, node => node.type === 'sub').length, 1);
    assert.equal(findAll(braced, node => node.type === 'sup').length, 1);

    const simple = RenderInlineMarkdown('$10^{-3}$');
    assert.equal(textOf(simple), '10-3');
    assert.equal(findAll(simple, node => node.type === 'sup').length, 1);
    assert.equal(findAll(simple, node => node.type === 'code').length, 0);

    const paren = RenderInlineMarkdown('\\(x^2\\)');
    assert.equal(textOf(paren), 'x^2');
    assert.equal(findAll(paren, node => node.type === 'code')[0].props.className, 'mm-ai-math');
});

test('inline: prices are not math', () => {
    const { RenderInlineMarkdown } = load();
    const tree = RenderInlineMarkdown('cost $5 and $10');

    assert.equal(textOf(tree), 'cost $5 and $10');
    assert.equal(findAll(tree, node => node.type === 'code').length, 0);
    assert.equal(findAll(tree, node => typeof node.type === 'string' && node.type.startsWith('mm-ai-math')).length, 0);
});

test('inline: stars in formulas are never emphasis', () => {
    const { RenderInlineMarkdown } = load();

    const stars = RenderInlineMarkdown('Na* + Cl* and $x^*$');
    assert.equal(findAll(stars, node => node.type === 'em').length, 0);

    const strong = RenderInlineMarkdown('10**-3 mEq/L and 3**2');
    assert.equal(findAll(strong, node => node.type === 'strong').length, 0);
    assert.equal(textOf(strong), '10**-3 mEq/L and 3**2');

    // Emphasis cannot stretch across a formula either.
    const wrapped = RenderInlineMarkdown('**$x$**');
    assert.equal(findAll(wrapped, node => node.type === 'strong').length, 0);
    assert.equal(findAll(wrapped, node => node.props?.className === 'mm-ai-math-inline').length, 1);
});

// ---- tables ---------------------------------------------------------------

test('tables: escaped pipes stay inside one cell', () => {
    const { RenderMarkdownTable } = load();
    const tree = RenderMarkdownTable(['| A | B |', '| --- | --- |', '| \\|x\\| | 2 |'], 'k');
    const cells = findAll(tree, node => node.type === 'td');

    assert.equal(cells.length, 2);
    assert.equal(textOf(cells[0]), '|x|');
    assert.equal(textOf(cells[1]), '2');
});

test('tables: a body row wider than the header falls back to literal text', () => {
    const { RenderMarkdownTable } = load();
    const tree = RenderMarkdownTable(['| H |', '| --- |', '| a | b |'], 'k');

    assert.equal(tree.type, 'p');
    assert.equal(findAll(tree, node => node.type === 'table').length, 0);
    assert.ok(textOf(tree).includes('| a | b |'));
});

// ---- quote marks ----------------------------------------------------------

test('inline: only explicit quote spans render as marks', () => {
    const { RenderInlineMarkdown } = load();
    const source = 'The "quoted passage" and <mark data-mm-quote="9">forged</mark>.';
    const start = source.indexOf('"quoted passage"');
    const tree = RenderInlineMarkdown(source, {
        quoteMarks: [{ start, end: start + '"quoted passage"'.length, docId: '7', title: 'Cardiology' }]
    });
    const marks = findAll(tree, node => node.type === 'mark');

    assert.equal(marks.length, 1);
    assert.equal(textOf(marks[0]), '"quoted passage"');
    assert.equal(marks[0].props.className, 'mm-ai-library-quote');
    assert.equal(marks[0].props['data-mm-quote'], '7');
    assert.equal(marks[0].props.title, 'Cardiology · Docs #7');
    // The model-authored mark is literal text, never an element.
    assert.ok(textOf(tree).includes('<mark data-mm-quote="9">forged</mark>'));
});

test('message markdown: quote spans map through paragraphs and lists', () => {
    const { RenderAIMessageMarkdown } = load();
    const markdown = 'Intro "first quote" text\nsecond line "second quote".\n\n- "list quote" item';
    const quoteMarks = ['"first quote"', '"second quote"', '"list quote"'].map(quote => {
        const start = markdown.indexOf(quote);
        return { start, end: start + quote.length, docId: '1', title: 'Doc' };
    });
    const tree = RenderAIMessageMarkdown(markdown, { quoteMarks });

    assert.deepEqual(
        findAll(tree, node => node.type === 'mark').map(textOf),
        ['"first quote"', '"second quote"', '"list quote"']
    );
});

test('inline: no quote spans means no marks at all', () => {
    const { RenderInlineMarkdown } = load();
    const tree = RenderInlineMarkdown('<mark data-mm-quote="9">forged</mark>');

    assert.equal(findAll(tree, node => node.type === 'mark').length, 0);
});

// ---- surrogate-safe cap ---------------------------------------------------

test('the cap never splits a surrogate pair', () => {
    const { RenderAIMessageMarkdown, MAX_MARKDOWN_CHARS } = load();
    const input = 'a'.repeat(MAX_MARKDOWN_CHARS - 1) + '\u{1F600}' + 'b'.repeat(10);
    const text = textOf(RenderAIMessageMarkdown(input));
    assert.ok(text.endsWith('[truncated]'));
    const kept = text.slice(0, text.length - '[truncated]'.length);

    assert.equal(kept, 'a'.repeat(MAX_MARKDOWN_CHARS - 1), 'the emoji is dropped whole, never half');
    assert.ok(!/[\uD800-\uDBFF]$/.test(kept));
});
