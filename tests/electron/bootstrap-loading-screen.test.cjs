const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('index.html shows approved branded loading screen before app bundle boots', () => {
  const indexPath = path.join(process.cwd(), 'public', 'index.html');
  const indexSrc = fs.readFileSync(indexPath, 'utf8');
  const legacyCssSrc = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'mm-ui-legacy.css'), 'utf8');

  assert.match(
    indexSrc,
    /<div id="root">[\s\S]*?<div id="mm-boot-loader"/,
    'boot loader should be initial #root content before React mounts'
  );

  assert.match(
    indexSrc,
    /<img src="\.\/icon\.png"[\s\S]*?alt="MingMing icon"[\s\S]*?object-fit:\s*cover/,
    'boot loader should render public/icon.png full-bleed inside the squircle frame'
  );

  assert.match(
    indexSrc,
    /<span class="mm-boot-wordmark-orange">Ming<\/span><span class="mm-boot-wordmark-dark">Ming<\/span>/,
    'wordmark should split MingMing into orange and dark halves'
  );

  assert.match(
    indexSrc,
    /Getting your study resources ready/,
    'boot loader should use the approved startup message'
  );

  assert.match(
    legacyCssSrc,
    /#mm-boot-loader[\s\S]*?min-height:\s*100vh[\s\S]*?background:\s*var\(--bg-primary\)[\s\S]*?color:\s*var\(--text-primary\)/,
    'boot loader should cover the startup viewport painted from the saved theme tokens'
  );

  assert.doesNotMatch(
    legacyCssSrc,
    /#mm-boot-loader[\s\S]*?background:\s*linear-gradient\(135deg,#fff8f1/,
    'boot loader must not hard-code the old cream gradient'
  );

  assert.doesNotMatch(
    indexSrc,
    /MutationObserver[\s\S]*?mm-boot-loader[\s\S]*?remove\(\)/,
    'boot loader should not need custom JavaScript removal; React replaces #root content'
  );
});
