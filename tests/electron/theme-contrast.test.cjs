// Theme contrast matrix.
//
// Guards the accent-backed surfaces (AI chat, AI explanation actions, the AI
// tab actions) and the foreground tokens every app theme must keep readable.
// A page colour re-points --primary-foreground on the document root while a
// session is mounted, so the AI surfaces pin their accent foreground through
// --mm-exp-accent-ink. The matrix re-runs with that override applied to prove
// a page colour cannot reintroduce white-on-white (or dark-on-dark).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const registry = read(path.join('public', 'assets', 'app-themes.js'));
const css = read(path.join('public', 'assets', 'mm-ui-legacy.css'));
const indexCss = read(path.join('public', 'assets', 'index.css'));
const qbankCss = read(path.join('public', 'assets', 'qbank.css'));
const qbank = read(path.join('public', 'assets', 'qbank.js'));
const reader = read(path.join('public', 'assets', 'DatabaseReaderAdapter.js'));

const themeIds = [ ...registry.matchAll(/\bid:\s*"([a-z0-9-]+)"/g) ].map(m => m[1]);
const escapeRe = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---- colour maths ---------------------------------------------------------
function hexToRgb(value) {
    let hex = value.trim().replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    if (hex.length === 8) hex = hex.slice(0, 6);
    const n = parseInt(hex, 16);
    return [ (n >> 16) & 255, (n >> 8) & 255, n & 255 ];
}

function hslToRgb(value) {
    const m = value.match(/([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/);
    if (!m) return null;
    const h = parseFloat(m[1]) / 360, s = parseFloat(m[2]) / 100, l = parseFloat(m[3]) / 100;
    const hue = (p, q, t) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
    };
    if (s === 0) return [ l, l, l ].map(v => Math.round(v * 255));
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return [ hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3) ].map(v => Math.round(v * 255));
}

function parseColor(value) {
    if (!value) return null;
    const v = value.trim();
    if (v.startsWith('#')) return hexToRgb(v);
    const triplet = v.match(/^[\d.]+\s+[\d.]+%\s+[\d.]+%$/);
    if (triplet) return hslToRgb(v);
    const hsl = v.match(/^hsla?\(([^)]+)\)$/);
    if (hsl) return hslToRgb(hsl[1].replace(/,/g, ' '));
    const rgb = v.match(/rgba?\(([^)]+)\)/);
    if (!rgb) return null;
    const [ r, g, b ] = rgb[1].split(',').map(part => parseFloat(part.trim()));
    return [ r, g, b ];
}

function blend(fg, bg, alpha) {
    return fg.map((channel, i) => Math.round(channel * alpha + bg[i] * (1 - alpha)));
}

function luminance([ r, g, b ]) {
    const channel = value => {
        value /= 255;
        return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a, b) {
    const l1 = luminance(a), l2 = luminance(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// ---- CSS parsing ----------------------------------------------------------
function collectVars(source, selector, target) {
    const re = new RegExp(`(?:${selector})\\s*\\{([\\s\\S]*?)\\n\\s*\\}`, 'g');
    for (const block of source.matchAll(re)) {
        const clean = block[1].replace(/\/\*[\s\S]*?\*\//g, '');
        for (const token of clean.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) target[token[1]] = token[2].trim();
    }
    return target;
}

// index.css ships first, mm-ui-legacy.css patches it afterwards. Within one
// source a later block of equal specificity wins, so document order is kept.
function themeVars(id) {
    const vars = {};
    collectVars(indexCss, ':root', vars);
    collectVars(indexCss, `\\[data-theme=${id}\\]`, vars);
    collectVars(css, ':root', vars);
    collectVars(css, `(?::root)?\\[data-theme='${escapeRe(id)}'\\]`, vars);
    return vars;
}

function parseVar(value) {
    const m = value.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*([\s\S]*))?\)$/);
    return m ? { name: m[1], fallback: m[2] ? m[2].trim() : null } : null;
}

function resolveValue(vars, value, depth) {
    const ref = parseVar(value);
    if (!ref) return value;
    const inner = resolve(vars, ref.name, depth + 1);
    if (inner != null) return inner;
    return ref.fallback ? resolveValue(vars, ref.fallback, depth + 1) : null;
}

function resolve(vars, name, depth = 0) {
    if (depth > 12) return null;
    const raw = vars[name];
    if (raw == null) return null;
    return resolveValue(vars, raw, depth);
}

function color(vars, name) {
    return parseColor(resolve(vars, name));
}

// A background may be a solid colour or a gradient: return every stop so a
// gradient is judged by its worst stop, never its average.
function backgroundStops(value) {
    if (!value) return [];
    const stops = [ ...value.matchAll(/(#[0-9a-f]{3,8}|rgba?\([^)]+\)|hsl\([^)]+\))/gi) ].map(m => m[1]);
    if (!stops.length) return [];
    return stops.map(stop => {
        const alpha = stop.startsWith('#') && stop.length === 9 ? parseInt(stop.slice(7), 16) / 255 : 1;
        return { rgb: parseColor(stop), alpha };
    }).filter(stop => stop.rgb);
}

// ---- color-mix resolution -------------------------------------------------
// The digest tints are color-mix() values over transparent or over a surface,
// so a pair is judged the way the browser paints it: resolve the mix with
// premultiplied alpha, then composite a translucent result over what is
// actually behind it.
function parseMix(value) {
    const m = value.match(/^color-mix\(\s*in srgb\s*,\s*([\s\S]+?)\s+([\d.]+)%\s*,\s*([\s\S]+?)\s*\)$/);
    return m ? { a: m[1].trim(), weight: parseFloat(m[2]) / 100, b: m[3].trim() } : null;
}

function resolveColor(vars, value, depth = 0) {
    if (value == null || depth > 12) return null;
    const v = String(value).trim();
    if (/^transparent$/i.test(v)) return { rgb: [ 0, 0, 0 ], alpha: 0 };
    const mix = parseMix(v);
    if (mix) {
        const a = resolveColor(vars, mix.a, depth + 1);
        const b = resolveColor(vars, mix.b, depth + 1);
        if (!a || !b) return null;
        const wa = mix.weight, wb = 1 - mix.weight;
        const alpha = a.alpha * wa + b.alpha * wb;
        if (alpha === 0) return { rgb: [ 0, 0, 0 ], alpha: 0 };
        const rgb = a.rgb.map((channel, i) => Math.round((channel * a.alpha * wa + b.rgb[i] * b.alpha * wb) / alpha));
        return { rgb, alpha };
    }
    const ref = parseVar(v);
    if (ref) {
        const inner = resolve(vars, ref.name);
        if (inner != null) return resolveColor(vars, inner, depth + 1);
        return ref.fallback ? resolveColor(vars, ref.fallback, depth + 1) : null;
    }
    const rgb = parseColor(v);
    return rgb ? { rgb, alpha: 1 } : null;
}

// Paint a translucent colour over an opaque background.
function over(fg, bg) {
    if (!fg) return null;
    return fg.alpha >= 1 ? fg.rgb : blend(fg.rgb, bg, fg.alpha);
}

// ---- the AI surface token scope -------------------------------------------
const expBlock = css.match(/\.mm-explanation-tabs\s*\{([\s\S]*?)\n\s*\}/);
assert.ok(expBlock, 'mm-ui-legacy.css must define .mm-explanation-tabs');
const expTokens = collectVars(`.mm-explanation-tabs {${expBlock[1]}\n}`, '\\.mm-explanation-tabs', {});

function aiVars(id, overrides = {}) {
    return { ...themeVars(id), ...expTokens, ...overrides };
}

// ---- the AI digest card token scope ---------------------------------------
// The digest aliases the app palette as --mm-digest-*; chips and row rails
// override only their own tint/marker variables. Reading the declarations from
// the CSS keeps the matrix honest when a value changes.
const digestTokens = collectVars(css, '\\.mm-digest-card', {});
assert.ok(digestTokens['--mm-digest-surface'], 'mm-ui-legacy.css must define the .mm-digest-card token block');

const DIGEST_CHIP_VARIANTS = [ 'missed', 'partial', 'done', 'failed' ];
const digestChipTokens = Object.fromEntries(DIGEST_CHIP_VARIANTS.map(variant =>
    [ variant, collectVars(css, `\\.mm-digest-chip--${variant}`, {}) ]));

const DIGEST_ROW_TONES = [ 'clue', 'trap', 'rule' ];
const digestRowTokens = Object.fromEntries(DIGEST_ROW_TONES.map(tone =>
    [ tone, collectVars(css, `\\.mm-digest-row--${tone}`, {}) ]));

function digestVars(id) {
    return { ...themeVars(id), ...digestTokens };
}

// What an item actually sits on: the group tint painted over the card surface.
function digestItemBg(vars) {
    return over(resolveColor(vars, vars['--mm-digest-group-bg']), color(vars, '--mm-digest-surface'));
}

// Every accent-backed AI control: [background token, foreground token].
const ACCENT_BUTTONS = [
    [ 'Generate AI explanation', '--mm-exp-accent', '--mm-exp-accent-ink' ],
    [ 'Open AI Settings', '--mm-exp-accent', '--mm-exp-accent-ink' ],
    [ 'sent message bubble', '--mm-exp-accent', '--mm-exp-accent-ink' ],
    [ 'Send', '--mm-exp-accent', '--mm-exp-accent-ink' ],
    [ 'Auto pill (on)', '--mm-exp-accent', '--mm-exp-accent-ink' ],
];

// Text/icon controls on the AI surface (no filled accent background).
const SURFACE_BUTTONS = [
    [ 'Retry', '--mm-exp-surface', '--content-link' ],
    [ 'Regenerate', '--mm-exp-surface', '--mm-exp-muted' ],
    [ 'Copy', '--mm-exp-surface', '--mm-exp-muted' ],
    [ 'AI tab action', '--mm-exp-surface', '--mm-exp-muted' ],
    [ 'Auto pill (off)', '--mm-exp-surface', '--mm-exp-muted' ],
    [ 'composer textarea', '--mm-exp-surface', '--mm-exp-fg' ],
    [ 'composer placeholder', '--mm-exp-surface', '--mm-exp-muted' ],
    [ 'library select', '--mm-exp-surface', '--mm-exp-fg' ],
    [ 'digest Cancel', '--bg-tertiary', '--text-primary' ],
];

function checkButtons(id, overrides = {}) {
    const vars = aiVars(id, overrides);
    const failures = [];
    for (const [ label, bgToken, fgToken ] of [ ...ACCENT_BUTTONS, ...SURFACE_BUTTONS ]) {
        const fg = color(vars, fgToken);
        const stops = backgroundStops(resolve(vars, bgToken));
        assert.ok(fg, `${id} ${label}: ${fgToken} does not resolve`);
        assert.ok(stops.length, `${id} ${label}: ${bgToken} does not resolve`);
        for (const stop of stops) {
            const bg = stop.alpha < 1 ? blend(stop.rgb, color(vars, '--mm-exp-surface'), stop.alpha) : stop.rgb;
            const ratio = contrast(fg, bg);
            if (ratio < 4.5) failures.push(`${id} ${label}: ${ratio.toFixed(2)}:1`);
        }
    }
    return failures;
}

// ---- AI surface pair matrix ----------------------------------------------
// Every colour pair an AI surface paints, judged in both token scopes: the
// qbank explanation tab (.mm-explanation-tabs) and the reader pane
// (.mm-reader-ai-pane). The reader scope is also judged inside simulated page
// colour scopes: a page colour re-points --primary-foreground and --reader-*
// while an AI surface is mounted, and an accent fill must not follow them.
const readerBlock = css.match(/\.mm-reader-ai-pane\s*\{([\s\S]*?)\n\s*\}/);
assert.ok(readerBlock, 'mm-ui-legacy.css must define .mm-reader-ai-pane');
const readerTokens = collectVars(`.mm-reader-ai-pane {${readerBlock[1]}\n}`, '\\.mm-reader-ai-pane', {});

function readerVars(id, overrides = {}) {
    return { ...themeVars(id), ...readerTokens, ...overrides };
}

// page-themes.js getPageThemeCssVars() for the light 'paper' palette and a dark
// palette, truncated to the tokens the AI surfaces read, and the portal case
// where only the document-root --primary-foreground leaks into the pane.
const PAGE_LIGHT = {
    '--primary-foreground': '#f6f1e7',
    '--reader-accent-primary': '#1a56db',
    '--reader-bg-primary': '#f6f1e7',
    '--reader-bg-secondary': '#f6f1e7',
    '--reader-text-primary': '#1f1a12',
    '--reader-text-secondary': '#2a241b',
    '--reader-border-color': '#ddd3c2',
    '--bg-primary': '#f6f1e7',
    '--bg-secondary': '#f6f1e7',
    '--text-primary': '#1f1a12',
    '--text-secondary': '#2a241b',
    '--border-color': '#ddd3c2',
    '--nav-bg': '#f6f1e7',
    '--content-link': '#1a56db',
    '--content-link-hover': '#1e40af',
    '--nbme-bg': '#f6f1e7',
    '--nbme-fg': '#1f1a12',
    '--nbme-content-bg': '#f6f1e7',
    '--nbme-content-text': '#2a241b',
    '--nbme-border': '#ddd3c2'
};
const PAGE_DARK = {
    '--primary-foreground': '#17191d',
    '--reader-accent-primary': '#79b8ff',
    '--reader-bg-primary': '#17191d',
    '--reader-bg-secondary': '#17191d',
    '--reader-text-primary': '#e7e9ec',
    '--reader-text-secondary': '#d3d7dd',
    '--reader-border-color': '#343841',
    '--bg-primary': '#17191d',
    '--bg-secondary': '#17191d',
    '--text-primary': '#e7e9ec',
    '--text-secondary': '#d3d7dd',
    '--border-color': '#343841',
    '--nav-bg': '#17191d',
    '--content-link': '#79b8ff',
    '--content-link-hover': '#a8cfff',
    '--nbme-bg': '#17191d',
    '--nbme-fg': '#e7e9ec',
    '--nbme-content-bg': '#17191d',
    '--nbme-content-text': '#d3d7dd',
    '--nbme-border': '#343841'
};
const AI_CONTEXTS = [
    [ 'app', {} ],
    [ 'page-light', PAGE_LIGHT ],
    [ 'page-dark', PAGE_DARK ],
    [ 'portal', { '--primary-foreground': '#f6f1e7' } ]
];

// [ label, scopes, foreground value, background value, minimum ratio ]
// A background may be translucent: it is composited over the pane first.
// 'both' runs in the explanation and reader scopes, 'reader' only in the pane.
// Decorative-only pairs (not measured, all aria-hidden and paired with text):
// the sparkle icons (accent on pane), the spinner arcs (border + tone), the
// chip/table/card borders (separators, not state), the diagnostics icon
// circles (surface-filled glyph) and the figure placeholder.
const AI_PAIRS = [
    [ 'sent message bubble', 'both', 'var(--mm-exp-accent-ink)', 'var(--mm-exp-accent)', 4.5 ],
    [ 'Send', 'both', 'var(--mm-exp-accent-ink)', 'var(--mm-exp-accent)', 4.5 ],
    [ 'Stop', 'both', 'var(--mm-exp-accent-ink)', 'var(--mm-exp-accent)', 4.5 ],
    [ 'library power (on)', 'both', 'var(--mm-exp-accent-ink)', 'var(--mm-exp-accent)', 4.5 ],
    [ 'reader setup action', 'reader', 'var(--mm-exp-accent-ink)', 'var(--mm-exp-accent)', 4.5 ],
    [ 'assistant text on pane', 'both', 'var(--mm-exp-fg)', 'var(--bg-primary)', 4.5 ],
    [ 'assistant text on surface', 'both', 'var(--mm-exp-fg)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'muted label on pane', 'both', 'var(--mm-exp-muted)', 'var(--bg-primary)', 4.5 ],
    [ 'muted label on surface', 'both', 'var(--mm-exp-muted)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'bold emphasis on pane', 'both', 'var(--mm-exp-bold)', 'var(--bg-primary)', 4.5 ],
    [ 'bold emphasis on surface', 'both', 'var(--mm-exp-bold)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'status success on pane', 'both', 'var(--mm-exp-tone-success)', 'var(--bg-primary)', 4.5 ],
    [ 'status success on surface', 'both', 'var(--mm-exp-tone-success)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'status error on pane', 'both', 'var(--mm-exp-tone-error)', 'var(--bg-primary)', 4.5 ],
    [ 'status error on surface', 'both', 'var(--mm-exp-tone-error)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'error box on pane', 'both', 'var(--mm-exp-tone-error)', 'color-mix(in srgb, var(--incorrect) 10%, transparent)', 4.5 ],
    [ 'markdown link on pane', 'both', 'var(--content-link)', 'var(--bg-primary)', 4.5 ],
    [ 'markdown link on surface', 'both', 'var(--content-link)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'markdown link hover on surface', 'both', 'var(--content-link-hover)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'figure remote link on surface', 'both', 'var(--content-link)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'inline code on surface', 'both', 'var(--mm-exp-fg)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'table header on surface', 'both', 'var(--mm-exp-fg)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'table zebra row', 'both', 'var(--mm-exp-fg)', 'color-mix(in srgb, var(--mm-exp-surface) 65%, transparent)', 4.5 ],
    [ 'table row hover', 'both', 'var(--mm-exp-fg)', 'color-mix(in srgb, var(--mm-exp-fg) 7%, var(--bg-primary))', 4.5 ],
    [ 'blockquote on pane', 'both', 'var(--mm-exp-muted)', 'var(--bg-primary)', 4.5 ],
    [ 'quote reference line', 'both', 'var(--mm-exp-muted)', 'var(--bg-primary)', 4.5 ],
    [ 'citation chip on surface', 'both', 'var(--mm-exp-muted)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'figure caption on surface', 'both', 'var(--mm-exp-muted)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'selection chip on surface', 'both', 'var(--mm-exp-muted)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'selection remove hover', 'both', 'var(--mm-exp-fg)', 'var(--mm-exp-border)', 4.5 ],
    [ 'diagnostics summary on pane', 'both', 'var(--mm-exp-muted)', 'var(--bg-primary)', 4.5 ],
    [ 'tab action hover', 'both', 'var(--mm-exp-muted)', 'color-mix(in srgb, var(--mm-exp-fg) 10%, var(--bg-primary))', 4.5 ],
    [ 'suggestion hover', 'both', 'var(--mm-exp-muted)', 'color-mix(in srgb, var(--mm-exp-fg) 8%, var(--bg-primary))', 4.5 ],
    [ 'diagnostics group title on surface', 'both', 'var(--mm-exp-muted)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'diagnostics value on surface', 'both', 'var(--mm-exp-fg)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'composer textarea on surface', 'both', 'var(--mm-exp-fg)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'composer placeholder on surface', 'both', 'var(--mm-exp-muted)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'library select on surface', 'both', 'var(--mm-exp-fg)', 'var(--mm-exp-surface)', 4.5 ],
    [ 'library select option', 'both', 'var(--text-primary)', 'var(--nav-bg)', 4.5 ],
    [ 'verified quote highlight', 'both', 'var(--mm-ai-highlight-fg)', 'var(--mm-ai-highlight-bg)', 4.5 ],
    // Non-text: a state indicator and the focus ring need 3:1.
    [ 'diagnostics error dot', 'both', 'var(--mm-exp-tone-error)', 'var(--mm-exp-surface)', 3 ],
    [ 'focus ring on surface', 'both', 'var(--mm-exp-fg)', 'var(--mm-exp-surface)', 3 ],
    [ 'focus ring on pane', 'both', 'var(--mm-exp-fg)', 'var(--bg-primary)', 3 ]
];

function aiPairRatio(vars, fgSpec, bgSpec) {
    const fg = resolveColor(vars, fgSpec);
    const bg = resolveColor(vars, bgSpec);
    if (!fg || !bg) return null;
    const page = color(vars, '--bg-primary') || [ 0, 0, 0 ];
    const bgOpaque = bg.alpha >= 1 ? bg.rgb : blend(bg.rgb, page, bg.alpha);
    return contrast(over(fg, bgOpaque), bgOpaque);
}

function checkAiPairs(id, scope, overrides) {
    const vars = scope === 'reader' ? readerVars(id, overrides) : aiVars(id, overrides);
    const failures = [];
    for (const [ label, scopes, fgSpec, bgSpec, min ] of AI_PAIRS) {
        if (scopes !== 'both' && scopes !== scope) continue;
        const ratio = aiPairRatio(vars, fgSpec, bgSpec);
        if (ratio == null) failures.push(`${id} ${scope} ${label}: unresolved`);
        else if (ratio < min) failures.push(`${id} ${scope} ${label}: ${ratio.toFixed(2)}:1 < ${min}:1`);
    }
    return failures;
}

test('every AI surface pair keeps its ratio in every theme and page scope', () => {
    const failures = [];
    for (const id of themeIds) {
        for (const [ context, overrides ] of AI_CONTEXTS) {
            for (const scope of [ 'explanation', 'reader' ]) {
                failures.push(...checkAiPairs(id, scope, overrides).map(line => `${context} ${line}`));
            }
        }
    }
    assert.deepEqual(failures, [], `AI surface contrast failures:\n${failures.join('\n')}`);
});

test('the AI surfaces never read --primary-foreground bare', () => {
    const chatUi = read(path.join('public', 'assets', 'ai-chat-ui.js'));
    assert.deepEqual(
        [ ...chatUi.matchAll(/var\(--primary-foreground/g) ],
        [],
        'ai-chat-ui.js must use --mm-exp-accent-ink on an accent fill'
    );
    // The reader pane still inline-styles its setup action with the page token;
    // the AI CSS block pins the ink for it.
    assert.match(css, /\.mm-reader-ai-setup button \{[^}]*color: var\(--mm-exp-accent-ink\) !important/,
        'the reader setup action must be pinned to the accent ink');
    // The reader accent must stay the app accent so it keeps its theme ink.
    assert.match(readerTokens['--mm-exp-accent'] || '', /^var\(--accent-primary\)$/,
        '.mm-reader-ai-pane must not follow a page accent that has no matching ink');
});

// ---- tests ----------------------------------------------------------------
test('the registry lists every theme the CSS defines', () => {
    assert.ok(themeIds.length >= 8, `expected at least 8 themes, parsed ${themeIds.length}`);
    for (const id of themeIds) {
        assert.ok(themeVars(id)['--accent-primary'], `${id} has no palette block`);
    }
});

test('every theme defines the accent foreground tokens', () => {
    for (const id of themeIds) {
        const vars = themeVars(id);
        for (const token of [ '--primary-foreground', '--accent-foreground', '--mm-accent-ink' ]) {
            assert.ok(color(vars, token), `${id} is missing a resolvable ${token}`);
        }
    }
});

test('the accent keeps a 4.5:1 foreground in every theme', () => {
    for (const id of themeIds) {
        const vars = themeVars(id);
        const ratio = contrast(color(vars, '--accent-primary'), color(vars, '--mm-accent-ink'));
        assert.ok(ratio >= 4.5, `${id}: accent-primary vs mm-accent-ink is ${ratio.toFixed(2)}:1`);
    }
});

test('the primary and accent token pairs keep a 4.5:1 foreground', () => {
    for (const id of themeIds) {
        const vars = themeVars(id);
        const primary = contrast(color(vars, '--primary'), color(vars, '--primary-foreground'));
        assert.ok(primary >= 4.5, `${id}: primary vs primary-foreground is ${primary.toFixed(2)}:1`);
        const accent = contrast(color(vars, '--accent'), color(vars, '--accent-foreground'));
        assert.ok(accent >= 4.5, `${id}: accent vs accent-foreground is ${accent.toFixed(2)}:1`);
        // Where --primary IS the brand accent, the two must also pair directly.
        if (resolve(vars, '--primary') === resolve(vars, '--accent-primary')) {
            const ratio = contrast(color(vars, '--accent-primary'), color(vars, '--primary-foreground'));
            assert.ok(ratio >= 4.5, `${id}: accent-primary vs primary-foreground is ${ratio.toFixed(2)}:1`);
        }
    }
});

test('the AI button matrix keeps a 4.5:1 foreground in every theme', () => {
    const failures = [ ...themeIds.flatMap(id => checkButtons(id)), ...themeIds.flatMap(id => checkButtons(id, { '--primary-foreground': '#f6f1e7' })) ];
    assert.deepEqual(failures, [], `AI button contrast failures:\n${failures.join('\n')}`);
});

test('disabled AI controls are recorded but exempt from the text ratio', () => {
    // WCAG 1.4.3 exempts inactive controls. The 40% disabled state is still
    // measured so a future change that re-enables it must revisit the ratio.
    const vars = aiVars('modern-dark');
    const surface = color(vars, '--mm-exp-surface');
    const muted = color(vars, '--mm-exp-muted');
    const enabled = contrast(muted, surface);
    const disabled = contrast(blend(muted, surface, 0.4), surface);
    assert.ok(enabled >= 4.5, `the enabled tab action must read (${enabled.toFixed(2)}:1)`);
    assert.ok(disabled < enabled, 'the 40% state must not read better than the enabled one');
});

test('a gradient background is judged by every stop', () => {
    const stops = backgroundStops('linear-gradient(135deg, #1C1C1A, #F4F3EF)');
    assert.equal(stops.length, 2);
    // A gradient with a light stop cannot pass with white text just because
    // its other stop is dark.
    const dark = contrast(hexToRgb('#FFFFFF'), stops[0].rgb);
    const light = contrast(hexToRgb('#FFFFFF'), stops[1].rgb);
    assert.ok(dark >= 4.5);
    assert.ok(light < 4.5);
});

test('the AI surfaces pin their accent foreground', () => {
    assert.match(expTokens['--mm-exp-accent-ink'] || '', /^var\(--mm-accent-ink/,
        '.mm-explanation-tabs must pin --mm-exp-accent-ink to --mm-accent-ink');
    const start = qbank.indexOf('function AiTabContent(');
    const actions = qbank.indexOf('function AiTabActions(');
    assert.ok(start > 0 && actions > start, 'AiTabContent and AiTabActions must exist');
    const end = qbank.indexOf('\nfunction ', actions + 10);
    const aiRange = qbank.slice(start, end > actions ? end : qbank.length);

    assert.match(aiRange, /var\(--mm-exp-accent-ink/, 'the AI tab must use the pinned token');
    assert.doesNotMatch(aiRange, /text-white/, 'no Tailwind white text in the AI tab');
    const whiteLiterals = [ ...aiRange.matchAll(/color:\s*"([^"]+)"/g) ]
        .map(m => m[1].trim())
        .filter(value => /^(white|#fff|#ffffff)$/i.test(value));
    assert.deepEqual(whiteLiterals, [], 'no literal white foreground in the AI tab');
    // A bare --primary-foreground would follow the page colour override.
    const barePrimary = [ ...aiRange.matchAll(/color:\s*"var\(--primary-foreground/g) ];
    assert.deepEqual(barePrimary, [], 'the AI tab must not read --primary-foreground directly');
});

test('the classic light session skin keeps its blue accent readable', () => {
    // The base .nbme-quiz block is the light palette; the generic
    // non-classic block later re-points --nbme-primary at --accent-primary.
    const base = qbankCss.match(/\.nbme-quiz\s*\{([\s\S]*?)\n\s*\}/);
    assert.ok(base, 'qbank.css must define the base .nbme-quiz palette');
    const nbme = collectVars(`.nbme-quiz {${base[1]}\n}`, '\\.nbme-quiz', {});
    const ratio = contrast(color(nbme, '--nbme-primary'), color(nbme, '--nbme-primary-fg'));
    assert.ok(ratio >= 4.5, `nbme-primary vs nbme-primary-fg is ${ratio.toFixed(2)}:1`);
    assert.match(css, /:root\[data-theme='light'\] \.nbme-quiz \.mm-explanation-tabs \{\s*--mm-exp-accent-ink: var\(--nbme-primary-fg/,
        'the light session skin must keep its own accent foreground');
});

test('the reader settings controls pair the accent with the theme ink', () => {
    const start = reader.indexOf('function ReaderSettingsModal(');
    assert.ok(start > 0, 'DatabaseReaderAdapter.js must export ReaderSettingsModal');
    const end = reader.indexOf('\nfunction ', start + 10);
    const block = reader.slice(start, end > start ? end : reader.length);

    // Every selected pill / appearance / nav choice paints --accent-primary
    // inline and must name the theme ink, never a literal white.
    const accentControls = [ ...block.matchAll(/backgroundColor:\s*[^,\n]*"var\(--accent-primary[^"]*\)"([\s\S]{0,300}?)color:\s*([^,\n]+)/g) ];
    assert.ok(accentControls.length >= 6, `expected six accent-backed settings controls, found ${accentControls.length}`);
    for (const control of accentControls) {
        assert.match(control[2], /var\(--mm-accent-ink/, 'an accent-backed settings control must use --mm-accent-ink');
    }

    const literalWhite = [ ...block.matchAll(/color:\s*"?(?:white|#fff|#ffffff)"?/gi) ].map(m => m[0]);
    assert.deepEqual(literalWhite, [], 'no literal white foreground in the reader settings');
    assert.doesNotMatch(block, /text-white/, 'no Tailwind white text in the reader settings');
});

// ---- AI digest card -------------------------------------------------------
test('the AI digest primary action pairs the accent with the theme ink', () => {
    for (const id of themeIds) {
        const vars = digestVars(id);
        const ratio = contrast(color(vars, '--mm-digest-accent'), color(vars, '--mm-digest-accent-ink'));
        assert.ok(ratio >= 4.5, `${id}: digest primary is ${ratio.toFixed(2)}:1`);
    }
});

test('the AI digest group title and body stay readable on the card surfaces', () => {
    const failures = [];
    for (const id of themeIds) {
        const vars = digestVars(id);
        const surface = color(vars, '--mm-digest-surface');
        const itemBg = digestItemBg(vars);
        for (const [ label, token ] of [ [ 'group title', '--mm-digest-fg' ], [ 'group body', '--mm-digest-muted' ] ]) {
            for (const [ where, bg ] of [ [ 'card', surface ], [ 'group', itemBg ] ]) {
                const ratio = contrast(color(vars, token), bg);
                if (ratio < 4.5) failures.push(`${id} ${label} on ${where}: ${ratio.toFixed(2)}:1`);
            }
        }
    }
    assert.deepEqual(failures, [], `AI digest text contrast failures:\n${failures.join('\n')}`);
});

test('every AI digest chip keeps a 4.5:1 label on its tinted background', () => {
    const failures = [];
    for (const id of themeIds) {
        const vars = digestVars(id);
        const itemBg = digestItemBg(vars);
        for (const variant of DIGEST_CHIP_VARIANTS) {
            const chipVars = { ...vars, ...digestChipTokens[variant] };
            const fg = over(resolveColor(chipVars, 'var(--mm-digest-chip-fg)'), itemBg);
            const bg = over(resolveColor(chipVars, 'var(--mm-digest-chip-bg)'), itemBg);
            const ratio = contrast(fg, bg);
            if (ratio < 4.5) failures.push(`${id} chip --${variant}: ${ratio.toFixed(2)}:1`);
        }
    }
    assert.deepEqual(failures, [], `AI digest chip contrast failures:\n${failures.join('\n')}`);
});

test('the AI digest clue/trap/rule rails keep a 4.5:1 marker in every theme', () => {
    const failures = [];
    for (const id of themeIds) {
        const vars = digestVars(id);
        const itemBg = digestItemBg(vars);
        for (const tone of DIGEST_ROW_TONES) {
            const railVars = { ...vars, ...digestRowTokens[tone] };
            const rail = over(resolveColor(railVars, 'var(--mm-digest-rail)'), itemBg);
            const ratio = contrast(rail, itemBg);
            if (ratio < 4.5) failures.push(`${id} row --${tone}: ${ratio.toFixed(2)}:1`);
        }
    }
    assert.deepEqual(failures, [], `AI digest rail contrast failures:\n${failures.join('\n')}`);
});
