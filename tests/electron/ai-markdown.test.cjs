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
