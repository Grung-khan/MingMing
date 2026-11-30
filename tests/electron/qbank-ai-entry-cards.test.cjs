const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');

test('qbank dashboard does not render AI Questions or Guess the Diagnosis entry cards', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'public', 'assets', 'qbank.js'),
    'utf8'
  );

  assert.doesNotMatch(
    src,
    /\(r \|\| n\) && s\.jsxs\("div", \{\s*className: "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-8"/,
    'qbank dashboard should not conditionally render the AI entry-card grid'
  );

  assert.doesNotMatch(
    src,
    /!1 && s\.jsxs\("div", \{\s*className: "grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-8"/,
    'qbank dashboard AI entry-card grid should be fully removed'
  );
});
