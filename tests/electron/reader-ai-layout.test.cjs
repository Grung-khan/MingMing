// reader-ai-layout.test.cjs - the reader AI chat shell contract.
//
// DatabaseReaderAdapter.js imports the vendor runtime, so the layout cannot be
// executed under Node. These assertions pin the structure a real Tauri session
// exercises by hand: the split/sheet/full-screen branches, the resize
// separator joined to the shared pointer effect, the top-bar gate, the
// one-library binding and the context inputs.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const ADAPTER = fs.readFileSync(path.join(ASSETS, 'DatabaseReaderAdapter.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ASSETS, 'mm-ui-legacy.css'), 'utf8');
const READER_CSS = fs.readFileSync(path.join(ASSETS, 'DatabaseReaderAdapter.css'), 'utf8');

function between(source, start, end) {
    const from = source.indexOf(start);
    assert.ok(from >= 0, `missing start marker: ${start}`);
    const to = source.indexOf(end, from + start.length);
    assert.ok(to > from, `missing end marker: ${end}`);
    return source.slice(from, to);
}

// The adapter cannot be imported under Node (vendor + DOM), but the section
// probe is a self-contained memo, so it is extracted and executed with stubs.
function loadSectionProbe() {
    const block = between(ADAPTER, 'const aiSectionText = r.useMemo(() => {', '}, [ article?.id, activeNavId ]);');
    const factory = new Function(
        'r', 'Se', 'document', 'activeNavId', 'activeNavItem', 'article', 'xt', 'contentContainerRef',
        `${block}});\nreturn aiSectionText;`
    );
    return ({ navId = '', navText = '', navLabel = '', sections = [], containers = [] } = {}) => {
        const elements = new Map();
        if (navId && navText) elements.set(navId, { textContent: navText });
        const queue = containers.map(text => ({ textContent: text }));
        const logged = [];
        const result = factory(
            { useMemo: callback => callback() },
            { info: (message, data) => logged.push({ message, data }) },
            {
                getElementById: id => elements.get(id) || null,
                querySelector: () => queue.shift() || null,
            },
            navId,
            navLabel ? { label: navLabel, level: 0 } : null,
            { id: '42', sections },
            html => String(html || '').replace(/<[^>]*>/g, ''),
            { current: null }
        );
        return { result, logged };
    };
}

function loadSanitizer() {
    const source = between(ADAPTER, 'function sanitizeRegistrationError', '\n}');
    return new Function(`${source}\n}; return sanitizeRegistrationError;`)();
}

function loadLibraryIdNormalizer() {
    const source = between(ADAPTER, 'function normalizeAiLibraryId', '\n}');
    return new Function(`${source}\n}; return normalizeAiLibraryId;`)();
}

// ---- module wiring -------------------------------------------------------

test('the reader imports the neutral chat hook and pane, never qbank', () => {
    assert.match(ADAPTER, /import \{ useReaderAiChat \} from "\.\/reader-ai-chat\.js";/);
    assert.match(ADAPTER, /import \{ ReaderAiPane \} from "\.\/reader-ai-pane\.js";/);
    assert.doesNotMatch(ADAPTER, /from "\.\/qbank\.js"/);
});

test('the AI chat width is a persisted reader setting with a 380 default', () => {
    assert.match(ADAPTER, /aiChatWidth: 380,/);
    assert.match(ADAPTER, /function readAiChatWidth\(\)/);
    // The commit path is the same MM_reader_settings object as every other
    // reader preference, and only a completed resize calls it.
    const commit = between(ADAPTER, 'const commitAiChatWidth = w =>', 'commitAiChatWidthRef.current = commitAiChatWidth;');
    assert.match(commit, /De\.setItem\(ze\.READER_SETTINGS, JSON\.stringify\(next\)\)/);
    assert.match(ADAPTER, /commitAiChatWidthRef\.current\?\.\(aiChatWidthRef\.current\)/);
    assert.match(ADAPTER, /commitAiChatWidthRef\.current\?\.\(next\)/);
});

// ---- width math ----------------------------------------------------------

test('widths clamp to article 360, chat 300 and min(640, 45% of content)', () => {
    assert.match(ADAPTER, /const aiChatMax = Math\.min\(640, Math\.round\(contentWidth \* 0\.45\)\);/);
    assert.match(ADAPTER, /const aiChatEffectiveWidth = Math\.min\(aiChatMax, Math\.max\(300, aiChatWidth\)\);/);
    assert.match(ADAPTER, /minWidth: aiChatSplit \? 360 : 0/);
    assert.match(ADAPTER, /Math\.min\(aiChatMaxRef\.current, Math\.max\(300, Math\.round\(aiChatResizeRef\.current\.startWidth \+/);
});

test('split needs desktop plus 680px; narrow desktop is a bottom sheet', () => {
    // Minimum viable split: article 360 + divider 4 + chat 300 = 664.
    assert.match(ADAPTER, /const aiChatSplit = aiChatOpen && !isMobile && contentWidth >= 680;/);
    assert.match(ADAPTER, /const aiChatSheet = aiChatOpen && !isMobile && contentWidth < 680;/);
    assert.doesNotMatch(ADAPTER, /contentWidth >= 760|contentWidth < 760/);
    assert.match(CSS, /\.mm-reader-ai-sheet \{/);
});

test('all three mounts render through the shared typography wrapper', () => {
    // Split column, desktop sheet and mobile full-screen portal all call the
    // same readerAiPane builder, so the type contract cannot drift per mount.
    assert.match(ADAPTER, /readerAiPane\(aiChatEffectiveWidth\)/);
    const sheet = between(ADAPTER, 'aiChatSheet && n.jsx("div", {', '}), aiChatOpen && isMobile');
    assert.match(sheet, /readerAiPane\("100%"\)/);
    const fullscreen = between(ADAPTER, 'aiChatOpen && isMobile && typeof document !== "undefined"', '}), document.body)');
    assert.match(fullscreen, /readerAiPane\("100%"\)/);
});

test('the AI pane follows the article typography through the shared --mm-exp-* contract', () => {
    const typography = between(ADAPTER, 'const readerAiFontFamily =', 'const readerAiPane = width =>');
    // The markdown surface reads these variables (mm-ui-legacy.css), so the
    // wrapper is the one place that decides font, size, line and palette.
    for (const anchor of [
        '"--mm-exp-pad": "16px"',
        '"--mm-exp-font": readerAiFontFamily',
        '"--mm-exp-size": `${readerSettings.fontSize}px`',
        '"--mm-exp-line": "1.7"',
        '"--mm-exp-fg": "var(--reader-text-primary, var(--text-primary))"',
        '"--mm-exp-muted": "var(--reader-text-secondary, var(--text-secondary))"',
        '"--mm-exp-border": "var(--reader-border-color, var(--border-color))"',
        '"--mm-exp-surface": "var(--reader-bg-secondary, var(--bg-secondary))"',
        '"--mm-exp-accent": "var(--reader-accent-primary, var(--accent-primary))"',
        'fontFamily: readerAiFontFamily',
        'fontSize: `${readerSettings.fontSize}px`',
    ]) {
        assert.ok(typography.includes(anchor), `wrapper is missing ${anchor}`);
    }
    // Same family source as the article: --font-sans, replaced by the user
    // content font when html.mm-content-font is active.
    assert.match(typography, /var\(--mm-content-font-family, var\(--font-sans/);
    const articleRule = between(READER_CSS, '.article-content-area {', '}');
    assert.match(articleRule, /font-family:var\(--font-sans\)/);
    assert.match(articleRule, /line-height:1\.7/);
    // The article's size is the same reader setting, applied inline.
    assert.match(ADAPTER, /fontSize: `\$\{settings\.fontSize\}px`/);
    const markdown = between(CSS, '.mm-ai-markdown {', '}');
    assert.match(markdown, /font-family: var\(--mm-exp-font\)/);
    assert.match(markdown, /font-size: var\(--mm-exp-size\)/);
    assert.match(markdown, /line-height: var\(--mm-exp-line\)/);
});

// ---- separator -----------------------------------------------------------

test('the divider reuses the separator pattern and joins the shared pointer effect', () => {
    const separator = between(ADAPTER, 'aiChatSplit && n.jsxs(n.Fragment, {', '}), readerAiPane(aiChatEffectiveWidth)');
    assert.match(separator, /role: "separator"/);
    assert.match(separator, /"aria-orientation": "vertical"/);
    assert.match(separator, /"aria-label": "Resize AI chat"/);
    assert.match(separator, /"aria-valuenow": aiChatEffectiveWidth/);
    assert.match(separator, /"aria-valuemin": 300/);
    assert.match(separator, /"aria-valuemax": aiChatMax/);
    assert.match(separator, /tabIndex: 0/);
    assert.match(separator, /onPointerDown: startAiChatResize/);
    assert.match(separator, /onKeyDown: resizeAiChatByKey/);

    // The drag is handled by the existing window pointermove/pointerup effect.
    const onMove = between(ADAPTER, 'const onMove = e => {', '}, onUp = () => {');
    assert.match(onMove, /aiChatResizeRef\.current/);
    const onUp = between(ADAPTER, '}, onUp = () => {', 'window.addEventListener("pointermove"');
    assert.match(onUp, /aiChatResizeRef\.current = null/);
    assert.match(onUp, /commitAiChatWidthRef\.current\?\.\(aiChatWidthRef\.current\)/);

    // Arrow keys: 8px, Shift 32px, and the step is persisted immediately.
    const keyHandler = between(ADAPTER, 'resizeAiChatByKey = e => {', 'r.useEffect(() => {\n        setSidebarOpen');
    assert.match(keyHandler, /"ArrowLeft" === e\.key \? 8 : "ArrowRight" === e\.key \? -8 : 0/);
    assert.match(keyHandler, /e\.shiftKey \? 4 : 1/);
    assert.match(keyHandler, /commitAiChatWidthRef\.current\?\.\(next\)/);
});

// ---- top bar -------------------------------------------------------------

test('the AI toggle lives in the top bar and is gated by the aiChatbot setting', () => {
    const topBar = between(ADAPTER, 'function ReaderTopBar(', 'const labelClassName');
    assert.match(topBar, /aiChatEnabled && n\.jsx\("button", \{/);
    assert.match(topBar, /"aria-label": "AI chat"/);
    assert.match(topBar, /"aria-pressed": !!aiChatOpen/);
    assert.match(topBar, /"aria-controls": "reader-ai-chat"/);
    assert.match(ADAPTER, /aiChatEnabled: readerSettings\.aiChatbot/);
    assert.match(ADAPTER, /onToggleAiChat: toggleAiChat/);
    // Starts closed each session and closes when the gate is switched off.
    assert.match(ADAPTER, /\[aiChatOpen, setAiChatOpen\] = r\.useState\(!1\)/);
    assert.match(ADAPTER, /if \(!readerSettings\.aiChatbot\) closeAiChat\(\)/);
});

// ---- library + context binding -------------------------------------------

test('grounding is bound to this database only, or to nothing', () => {
    // One normalized id feeds the key, the selection and the registration.
    assert.match(ADAPTER, /const aiLibraryId = normalizeAiLibraryId\(databaseConfig\);/);
    assert.match(ADAPTER, /const aiLibraryKey = aiLibraryId;/);
    assert.match(ADAPTER, /const aiLibraryName = libraryName \|\| databaseConfig\?\.name \|\| "";/);
    assert.match(ADAPTER, /const aiLibraryDbId = aiLibraryId;/);
    assert.match(ADAPTER, /selected: \{\n            key: aiLibraryKey,\n            name: aiLibraryName,\n            dbId: aiLibraryDbId\n        \},\n        busy: !1/);
    assert.match(ADAPTER, /aiChatOpen && aiLibraryKey && aiLibraryName && aiLibraryDbId && libraryRegisteredFor === aiLibraryDbId \?/);
    assert.match(ADAPTER, /library: aiLibrary,/);
    // Missing pieces fall through to null: no fallback library is substituted.
    assert.match(ADAPTER, /\} : null;\n    const aiChat = useReaderAiChat/);
});

test('the local library is registered with the pool before grounding is exposed', () => {
    const effect = between(ADAPTER, 'const [libraryRegisteredFor, setLibraryRegisteredFor] = r.useState("");', 'const aiLibrary = aiChatOpen');
    // Registration runs for the normalized id (local:<name>), gated on the
    // open chat.
    assert.match(effect, /const id = aiLibraryId;/);
    assert.match(effect, /if \(!aiChatOpen \|\| !\/\^local:\/i\.test\(id\)\) \{/);
    assert.match(effect, /const name = id\.replace\(\/\^local:\/i, ""\);/);
    // Reuses the existing index.js import pattern, not a new static import.
    assert.match(effect, /await import\("\.\/index\.js"\)/);
    assert.match(effect, /__vite__mapDeps\(\[ 0, 1, 2 \]\)/);
    assert.match(effect, /await service\.registerLocalDatabase\(name\)/);
    assert.match(effect, /if \(cancelled\) return;\s*setLibraryRegisteredFor\(id\);/);
    // Resolve and failure both log the same id-only shape: registration state,
    // which path succeeded and whether grounding is on. Never the library name
    // or path.
    assert.match(effect, /Se\.info\("AI reader library", \{ id: id, registered: !0, via: via, grounding: groundingOn\(\) \}, "MedicalLibraryViewer"\)/);
    assert.match(effect, /Se\.info\("AI reader library", \{ id: id, registered: !1, via: via, error: reason, grounding: groundingOn\(\) \}, "MedicalLibraryViewer"\)/);
    assert.match(effect, /const groundingOn = \(\) => Qe\.getSettings\(\)\.libraryGrounding === !0;/);
    // Failure only warns with the id and the sanitized reason: no throw, no
    // substitute library.
    assert.match(effect, /Se\.warn\("AI chat library registration failed", \{ id: id, via: via, error: reason \}, "MedicalLibraryViewer"\)/);
    // Closing the pane clears the id, so the next open registers again.
    assert.match(effect, /setLibraryRegisteredFor\(previous => previous \? "" : previous\)/);
    // Grounding carries the registered id only.
    const library = between(ADAPTER, 'const aiLibrary = aiChatOpen', 'const aiChat = useReaderAiChat');
    assert.doesNotMatch(library, /\|\|/);
    assert.doesNotMatch(library, /local:/);
});

test('library status is off, pending, ready or unavailable, with a retry', () => {
    assert.match(ADAPTER, /const \[libraryRegistrationAttempt, setLibraryRegistrationAttempt\] = r\.useState\(0\);/);
    assert.match(ADAPTER, /const retryLibraryRegistration = r\.useCallback\(\(\) => \{/);
    assert.match(ADAPTER, /setLibraryRegistrationAttempt\(attempt => attempt \+ 1\);/);
    // A retry clears the failure and the stale reason so it reads as pending
    // again, then re-runs the registration effect.
    const retry = between(ADAPTER, 'const retryLibraryRegistration = r.useCallback(() => {', '}, []);');
    assert.match(retry, /setLibraryRegistrationFailedFor\(""\);/);
    assert.match(retry, /setLibraryRegistrationError\(\{ id: "", reason: "" \}\);/);
    assert.match(retry, /setLibraryRegistrationAttempt\(attempt => attempt \+ 1\);/);
    assert.match(ADAPTER, /\}, \[ aiChatOpen, aiLibraryId, databaseConfig\?\.manifest\?\.primaryDb, libraryRegistrationAttempt \]\);/);

    const status = between(ADAPTER, 'const aiLibraryRegistered =', '// Read-only snapshot');
    for (const value of [ '"off"', '"ready"', '"unavailable"', '"pending"' ]) {
        assert.ok(status.includes(value), `missing status ${value}`);
    }
    assert.match(status, /aiSettings\.libraryGrounding !== !0/);
    assert.match(status, /libraryRegisteredFor === aiLibraryDbId/);
    assert.match(status, /libraryRegistrationFailedFor === aiLibraryDbId/);

    // Failure is keyed by id, so a late failure cannot label another library.
    assert.match(ADAPTER, /setLibraryRegistrationFailedFor\(id\)/);
    assert.match(ADAPTER, /setLibraryRegistrationFailedFor\(""\)/);
    // The pane never claims grounding while the library is not usable.
    assert.match(ADAPTER, /libraryGrounding: aiSettings\.libraryGrounding === !0 && !!aiLibrary/);
});

test('the hook receives the article, the active section, the TOC breadcrumb and the pinned selection', () => {
    const hook = between(ADAPTER, 'const aiChat = useReaderAiChat({', 'const aiSettings');
    assert.match(hook, /article: article,/);
    assert.match(hook, /sectionLabel: activeNavItem \? activeNavItem\.label : "",/);
    assert.match(hook, /sectionText: aiSectionText\.text,/);
    assert.match(hook, /tocPath: aiTocPath,/);
    assert.match(hook, /selectedText: pinnedSelection \? pinnedSelection\.text : ""/);
    // Section text is read from the active section element and memoized by
    // article id + active nav id, never recomputed on unrelated renders.
    assert.match(ADAPTER, /const aiSectionText = r\.useMemo\(\(\) => \{/);
    assert.match(ADAPTER, /document\.getElementById\(activeNavId\)/);
    assert.match(ADAPTER, /\}, \[ article\?\.id, activeNavId \]\);/);
});

test('section text falls back through element, heading, indexed id, then the article body', () => {
    const block = between(ADAPTER, 'const aiSectionText = r.useMemo(() => {', '}, [ article?.id, activeNavId ]);');
    // Every step is whitespace-collapsed and capped at the same 4000 chars the
    // context builder uses, so a huge article can never bloat the prompt.
    assert.match(block, /const MAX = 4000;/);
    assert.match(block, /replace\(\/\\s\+\/g, " "\)\.trim\(\)\.slice\(0, MAX\)/);
    // The four steps, in order.
    const element = block.indexOf('document.getElementById(activeNavId)');
    const heading = block.indexOf('String((sec && sec.heading) || "").trim().toLowerCase() === label');
    const byId = block.indexOf('String(sec && sec.id) === String(activeNavId)');
    const containers = block.indexOf('"main.article-reader-container"');
    assert.ok(element >= 0, 'missing the mounted element step');
    assert.ok(heading > element, 'the heading match must follow the element');
    assert.ok(byId > heading, 'the indexed-id match must follow the heading');
    assert.ok(containers > byId, 'the article body is the last resort');
    // Section HTML is stripped with the existing helper, never sent raw.
    assert.match(block, /xt\(match\.content \|\| ""\)/);
    assert.match(block, /xt\(sec\.content \|\| ""\)/);
    assert.match(block, /xt\(sub\.content \|\| ""\)/);
    // An empty result is only returned after every container was tried, so a
    // readable article never sends an empty section.
    assert.ok(containers < block.indexOf('source: "none"'), 'the empty return must come after the last fallback');
    // A short candidate never stops the chain: it is only the final fallback.
    assert.match(block, /const MIN_SECTION_CHARS = 200;/);
    assert.match(block, /const accept = \(text, source\) =>/);
    assert.match(block, /text\.length >= MIN_SECTION_CHARS \? \{ text, source \} : \(keepShort\(text, source\), null\)/);
    assert.match(block, /return shortest \|\| \{ text: "", source: "none" \};/);
});

test('the section probe names the step that supplied the text', () => {
    const block = between(ADAPTER, 'const aiSectionText = r.useMemo(() => {', '}, [ article?.id, activeNavId ]);');
    // The memo returns { text, source }; each fallback passes its own token.
    const sources = ['"nav"', '"heading"', '"indexed"', '"container"', '"none"'];
    for (const source of sources) {
        assert.ok(block.includes(source), `missing source ${source}`);
    }
    // Presence is not enough: the source tokens must follow the fallback order.
    const positions = sources.map(source => block.indexOf(source));
    for (let index = 1; index < positions.length; index++) {
        assert.ok(positions[index] > positions[index - 1], `${sources[index]} must come after ${sources[index - 1]}`);
    }
    // Wider container fallbacks before giving up: the content area, an
    // explicit content marker, then the content row the component owns.
    const selectors = between(block, 'const containers = [', '].map(selector => document.querySelector(selector));');
    for (const selector of ['"main.article-reader-container"', '".article-content-area"', '"[data-article-content]"']) {
        assert.ok(selectors.includes(selector), `missing container fallback ${selector}`);
    }
    assert.match(block, /containers\.push\(contentContainerRef\.current\)/);
});

test('the section probe logs the source and size, never the text', () => {
    const block = between(ADAPTER, 'const aiSectionText = r.useMemo(() => {', '}, [ article?.id, activeNavId ]);');
    const log = between(block, 'Se.info("AI reader section"', '"MedicalLibraryViewer");');
    for (const field of ['articleId:', 'navId:', 'label:', 'source: resolved.source', 'chars: resolved.text.length']) {
        assert.ok(log.includes(field), `missing ${field}`);
    }
    assert.doesNotMatch(log, /\btext:/);
});

test('a short nav anchor does not stop the chain; the source token names the winner', () => {
    const probe = loadSectionProbe();

    // The nav anchor holds only the heading (12 chars): the article body wins.
    const viaContainer = probe({ navId: 'A1', navText: 'Introduction', containers: [ '', 'x'.repeat(500) ] });
    assert.equal(viaContainer.result.source, 'container');
    assert.equal(viaContainer.result.text.length, 500);
    assert.deepEqual(viaContainer.logged.at(-1).data, {
        articleId: '42',
        navId: 'A1',
        label: '',
        source: 'container',
        chars: 500,
    });

    // A long heading section wins before the indexed/container steps.
    const viaHeading = probe({
        navId: 'A1',
        navText: 'Introduction',
        navLabel: 'Intro',
        sections: [ { heading: 'Intro', content: 'h'.repeat(250) } ],
    });
    assert.equal(viaHeading.result.source, 'heading');
    assert.equal(viaHeading.result.text.length, 250);

    // An indexed section is reached when nav and heading are short.
    const viaIndexed = probe({
        navId: 'A1',
        navText: 'Introduction',
        sections: [ { id: 'A1', content: 'i'.repeat(220) } ],
    });
    assert.equal(viaIndexed.result.source, 'indexed');
    assert.equal(viaIndexed.result.text.length, 220);
});

test('without a long candidate the longest short one is kept', () => {
    const probe = loadSectionProbe();

    const longest = probe({ navId: 'A1', navText: 'abc', containers: [ '', '0123456789' ] });
    assert.equal(longest.result.source, 'container');
    assert.equal(longest.result.text, '0123456789');

    // A tie keeps the first candidate in chain order.
    const tie = probe({ navId: 'A1', navText: 'abcd', containers: [ 'wxyz' ] });
    assert.equal(tie.result.source, 'nav');
    assert.equal(tie.result.text, 'abcd');

    // Exactly 200 chars is accepted at the nav step.
    const exact = probe({ navId: 'A1', navText: 'n'.repeat(200), containers: [ 'z'.repeat(500) ] });
    assert.equal(exact.result.source, 'nav');
});

test('the section probe keeps the 4000 cap and the empty result', () => {
    const probe = loadSectionProbe();

    const capped = probe({ containers: [ 'x'.repeat(5000) ] });
    assert.equal(capped.result.text.length, 4000);
    assert.equal(capped.result.source, 'container');

    assert.deepEqual(probe({}).result, { text: '', source: 'none' });
});

// ---- registration error reporting ---------------------------------------

test('registration errors are sanitized: absolute paths removed, capped at 120', () => {
    const sanitize = loadSanitizer();

    assert.equal(sanitize(new Error('failed to open /home/me/secret/lib.db: no such file')), 'failed to open <path>: no such file');
    assert.equal(sanitize('cannot read C:\\Users\\Me\\AppData\\lib.db'), 'cannot read <path>');
    assert.equal(sanitize('file:///home/me/lib.db'), '<path>');
    assert.doesNotMatch(sanitize('bad /home/me/x'), /\/home/);
    assert.equal(sanitize('x'.repeat(500)).length, 120);
    assert.equal(sanitize(null), '');
});

test('a failed service registration falls back to a direct db_register for the selected id', () => {
    const effect = between(ADAPTER, 'const [libraryRegisteredFor, setLibraryRegisteredFor] = r.useState("");', 'const aiLibrary = aiChatOpen');

    assert.ok(effect.includes('const primaryDb = databaseConfig?.manifest?.primaryDb || `${name}.db`;'));
    // Service first; the direct register only after it threw.
    const service = effect.indexOf('await service.registerLocalDatabase(name);');
    const direct = effect.indexOf('await dbInvoke("db_register", {');
    assert.ok(service >= 0, 'the service path exists');
    assert.ok(direct > service, 'the fallback runs only after the service path');

    // The path is this resource's folder + its own primary DB, never a path
    // from the model or another library.
    assert.match(effect, /path: `local-databases\/\$\{name\}\/\$\{primaryDb\}`/);
    assert.match(effect, /dbId: name/);
    assert.match(effect, /schema: \{\}/);
    assert.doesNotMatch(effect, /selectedLibraryPath|anotherLibrary/);

    // Each successful path is labelled, and a resolved direct register is a
    // success, not a failure.
    assert.match(effect, /markRegistered\("service"\)/);
    const directBlock = between(effect, 'await dbInvoke("db_register"', 'markFailed(');
    assert.match(directBlock, /markRegistered\("direct"\)/);
    assert.match(effect, /markFailed\("direct"/);
});

test('the AI library id is normalized once from the path or a bare id', () => {
    const normalize = loadLibraryIdNormalizer();

    assert.equal(normalize({ path: 'local:uworld-step1', id: 'ignored' }), 'local:uworld-step1', 'a local: path wins');
    assert.equal(normalize({ id: 'uworldstep1library-september-2026' }), 'local:uworldstep1library-september-2026');
    assert.equal(normalize({ id: 'local:already' }), 'local:already', 'an already-prefixed id is kept');
    assert.equal(normalize({ path: '/abs/path.db', id: 'bare' }), 'local:bare', 'a non-local path is never used');
    assert.equal(normalize({}), '');
    assert.equal(normalize(null), '');
});

test('the diagnostics expose the real db id and the sanitized registration reason', () => {
    const diag = between(ADAPTER, 'const aiDiagnosticGroups = buildReaderDiagnosticGroups({', '});');
    assert.match(diag, /dbId: aiLibraryDbId/);
    assert.match(diag, /aiLibraryRegistrationError/);
    const reason = between(ADAPTER, 'const aiLibraryRegistrationError =', ';');
    assert.match(reason, /libraryRegistrationError\.id === aiLibraryDbId/);
});

// ---- pane props ----------------------------------------------------------

test('ReaderAiPane receives every domain action and state', () => {
    const pane = between(ADAPTER, 'children: n.jsx(ReaderAiPane, {', '\n        })\n    });');
    for (const prop of [
        'messages: aiChat.messages',
        'isLoading: aiChat.isLoading',
        'error: aiChat.error',
        'toolActivity: aiChat.toolActivity',
        'diagnosticGroups: aiDiagnosticGroups',
        'isAIAvailable: aiChat.isAIAvailable',
        'suggestedQuestions: aiChat.suggestedQuestions',
        'onSendMessage: sendAiMessage',
        'onStop: aiChat.stop',
        'onRetry: aiChat.retry',
        'onClearChat: aiChat.clearChat',
        'onClose: closeAiChat',
        'onOpenSettings: () => dispatchOpenSettings()',
        'onOpenCitation: openAiCitation',
        'onPromptChip: question => sendAiMessage(question)',
        'onRetryLibrary: retryLibraryRegistration',
        'libraryName: aiLibraryName',
        'libraryStatus: aiLibraryStatus',
        'independentReview: aiSettings.independentReview === !0',
        'width: width',
    ]) {
        assert.ok(pane.includes(prop), `pane is missing ${prop}`);
    }
    assert.match(pane, /libraryGrounding: aiSettings\.libraryGrounding === !0 && !!aiLibrary/);
});

test('the diagnostics snapshot mirrors what the next turn will see', () => {
    const diag = between(ADAPTER, 'const aiDiagnosticGroups = buildReaderDiagnosticGroups({', '});');
    for (const field of [
        'articleId: article?.id ?? ""',
        'articleTitle: article?.title || ""',
        'sectionLabel: activeNavItem ? activeNavItem.label : ""',
        'sectionChars: aiSectionText.text.length',
        'sectionSource: aiSectionText.source',
        'libraryName: aiLibraryName',
        'libraryKey: aiLibraryKey',
        'libraryStatus: aiLibraryStatus',
        'toolsOffered: aiToolsOffered',
        'toolRounds: aiToolStats.rounds || 0',
        'maxToolRounds: aiToolStats.maxRounds || 0',
        'toolCalls: aiToolStats.calls || 0',
        'retrievedChars: aiToolStats.chars || 0',
        'librarySources: aiToolStats.sources ?? aiToolStats.docs ?? 0',
        'grounding: aiSettings.libraryGrounding === !0',
        'independentReview: aiSettings.independentReview === !0',
        'dbId: aiLibraryDbId',
        'registered: !!libraryRegisteredFor && libraryRegisteredFor === aiLibraryDbId',
        'lastAiError: aiChat.error ? String(aiChat.error) : aiLibraryRegistrationError'
    ]) {
        assert.ok(diag.includes(field), `missing ${field}`);
    }
    assert.match(ADAPTER, /import \{ buildReaderDiagnosticGroups \} from "\.\/ai-diagnostics\.js";/);
});

test('tools offered mirrors the canUseLibrary guard, not just a non-null library', () => {
    const guard = between(ADAPTER, 'const aiCanUseLibrary =', 'const aiToolsOffered');
    // The same conditions reader-ai-chat.js canUseLibrary checks.
    assert.match(guard, /!!aiLibrary\.selected\?\.dbId/);
    assert.match(guard, /!aiLibrary\.busy/);
    assert.match(guard, /aiLibrary\.libraryKey === aiLibrary\.selected\?\.key/);
    // Plus grounding, which buildReaderTurn also requires before declaring tools.
    assert.match(ADAPTER, /const aiToolsOffered = aiSettings\.libraryGrounding === !0 && aiCanUseLibrary;/);
});

test('a citation scrolls the current document and opens any other through selectArticle', () => {
    const open = between(ADAPTER, 'const openAiCitation = citation => {', 'const readerAiPane');
    assert.match(open, /String\(docId\) === String\(article\?\.id\)/);
    assert.match(open, /container\.scrollTo\(\{/);
    assert.match(open, /selectArticle\(docId\)/);
});

test('a citation opened from the sheet or the full-screen chat closes it before revealing the article', () => {
    const open = between(ADAPTER, 'const openAiCitation = citation => {', 'const readerAiPane');
    const overlay = open.indexOf('const overlayChat = aiChatSheet || (aiChatOpen && isMobile);');
    const close = open.indexOf('if (overlayChat) closeAiChat();');
    const sameDoc = open.indexOf('String(docId) === String(article?.id)');
    const select = open.indexOf('selectArticle(docId)');
    assert.ok(overlay >= 0, 'the overlay modes are not detected');
    assert.ok(close > overlay, 'the chat must close after the mode is known');
    assert.ok(sameDoc > close, 'the same-document scroll must run after the close');
    assert.ok(select > close, 'opening another document must run after the close');
    // Split keeps the chat open and its thread intact: it is not an overlay.
    assert.doesNotMatch(open, /aiChatSplit/);
});

test('the sheet and the full-screen chat have the dialog keyboard lifecycle', () => {
    const effect = between(
        ADAPTER,
        'const aiChatOverlay = aiChatSheet || (aiChatOpen && isMobile);',
        '}, [ aiChatOpen, aiChatSheet, isMobile ]);'
    );
    // Escape closes through the ref, so the handler never holds a stale close.
    assert.match(effect, /if \("Escape" === ev\.key\) \{/);
    assert.match(effect, /closeAiChatRef\.current && closeAiChatRef\.current\(\);/);
    // Focus starts in the composer, not on the close button.
    assert.match(effect, /const composer = node\.querySelector\("textarea:not\(\[disabled\]\), \[role='textbox'\]"\);/);
    assert.match(effect, /\(composer \|\| focusables\(\)\[0\] \|\| node\)\.focus\?\.\(\);/);
    // Tab is trapped: Shift+Tab from the first wraps to the last, Tab from the
    // last wraps to the first.
    assert.match(effect, /if \("Tab" !== ev\.key\) return;/);
    assert.match(effect, /ev\.shiftKey && document\.activeElement === first/);
    assert.match(effect, /!ev\.shiftKey && document\.activeElement === last && \(ev\.preventDefault\(\), first\.focus\(\)\)/);
    // Restore only on a real close, never on a split/sheet mode switch.
    assert.match(effect, /if \(aiChatOverlayRef\.current\) return;/);
    assert.match(effect, /opener && opener\.focus && opener\.focus\(\);/);
    assert.match(effect, /aiChatOpenerRef\.current = null;/);
    // The split pane is not a dialog; the sheet and the portal are.
    const sheet = between(ADAPTER, 'aiChatSheet && n.jsx("div", {', '}), aiChatOpen && isMobile');
    assert.match(sheet, /ref: aiChatDialogRef/);
    assert.match(sheet, /role: "dialog"/);
    assert.match(sheet, /tabIndex: -1/);
    const fullscreen = between(ADAPTER, 'aiChatOpen && isMobile && typeof document !== "undefined"', '}), document.body)');
    assert.match(fullscreen, /ref: aiChatDialogRef/);
    assert.match(fullscreen, /role: "dialog"/);
    assert.match(fullscreen, /tabIndex: -1/);
    const split = between(ADAPTER, 'aiChatSplit && n.jsxs(n.Fragment, {', '}), readerAiPane(aiChatEffectiveWidth)');
    assert.doesNotMatch(split, /aiChatDialogRef/);
});

// ---- responsive presentation --------------------------------------------

test('media stays mounted but hidden in split mode, so its state comes back on close', () => {
    assert.match(ADAPTER, /hidden: aiChatSplit/);
    assert.match(ADAPTER, /hidden: hidden = !1/);
    assert.match(ADAPTER, /display: hidden \? "none" : void 0/);
});

test('mobile chat is a full-screen portal above every reader layer', () => {
    assert.match(ADAPTER, /aiChatOpen && isMobile && typeof document !== "undefined" && _\.createPortal\(/);
    assert.match(ADAPTER, /className: "mm-reader-ai-fullscreen"/);
    assert.match(ADAPTER, /"aria-modal": "true"/);
    assert.match(ADAPTER, /\}\), document\.body\)/);
    const fullscreen = between(CSS, '.mm-reader-ai-fullscreen {', '}');
    assert.match(fullscreen, /z-index: 10000/);
});

test('Android back closes the AI pane before settings or navigation', () => {
    const back = between(ADAPTER, 'const onBackPress = ({canGoBack: e} = {}) => {', 'if (!sidebarOpenRef.current');
    const ai = back.indexOf('if (aiChatOpenRef.current)');
    const settings = back.indexOf('if (settingsOpenRef.current)');
    assert.ok(ai >= 0, 'the AI check is missing');
    assert.ok(settings > ai, 'the AI check must run before the settings check');
    assert.match(back, /closeAiChat\(\)/);
    assert.match(ADAPTER, /aiChatOpenRef\.current = aiChatOpen/);
});

test('the reader chat carries no medical disclaimer', () => {
    assert.doesNotMatch(ADAPTER, /medical advice|diagnosis, or treatment/i);
    assert.doesNotMatch(CSS.slice(CSS.indexOf('Reader AI pane:')), /medical advice|diagnosis, or treatment/i);
});
