// ai-labels-terminology.test.cjs - the AI surfaces name the answer and the
// explanation by what the app has ("marked", "provided"), never as "official".
//
// Source contract over the AI modules this change owns. The prompt registry is
// included because its guardrails are sent verbatim.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ASSETS = path.join(process.cwd(), 'public', 'assets');

// "Official answer" / "Official explanation" / "Official context", any case.
const OFFICIAL_LABEL = /\bOfficial (?:answer|explanation|context)\b/i;

const MODULES = [
    'qbank.js',
    'ai-prompt-registry.js',
    'reader-ai-pane.js',
    'DatabaseReaderAdapter.js',
    'ai-context.js',
    'ai-diagnostics.js',
    'UserSettings.js'
];

test('the AI surfaces carry no "Official answer/explanation/context" label', () => {
    for (const name of MODULES) {
        const source = fs.readFileSync(path.join(ASSETS, name), 'utf8');
        const match = source.match(OFFICIAL_LABEL);
        assert.equal(match, null, `${name} still says "${match && match[0]}"`);
    }
});
