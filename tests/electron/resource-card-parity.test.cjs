const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Regression guard: the three landing tabs (Libraries / Qbanks / Flashcards)
// render resource cards with the same body — description under the name, a
// footer divider, and the publisher under the divider (user decision
// 2026-11-01). The library card (ArticleMode.js `We`) is the reference.

const read = (...p) => fs.readFileSync(path.join(process.cwd(), ...p), 'utf8');

test('qbank cards render description, footer divider and publisher', () => {
  const src = read('public', 'assets', 'qbank.js');
  // Card body: desc paragraph + footer/info block, same classes as the library card.
  assert.match(src, /className: "mm-tab-card-desc",\s*\r?\n\s*children: e\.description/);
  assert.match(src, /className: "mm-tab-card-footer",\s*\r?\n\s*children: \[ s\.jsx\("div", \{\s*\r?\n\s*className: "mm-tab-card-info",\s*\r?\n\s*children: e\.publisher/);
  // Data: both loadBanks builders carry the manifest publisher.
  const publisherSites = src.match(/publisher:\s*\(/g) || [];
  assert.equal(publisherSites.length, 2, 'both bank-object builders must carry the manifest publisher');
});

test('flashcard tab renders resource cards built from installed resources', () => {
  const src = read('public', 'assets', 'FlashcardModeWrapper.js');
  // My Decks is the only static tab — no hardcoded UWorld decks; cards come
  // from the installed flashcard resources.
  assert.match(src, /const MYDECKS_TAB = \{/);
  assert.doesNotMatch(src, /UWorld Ready Deck/);
  // Cards are built at runtime from the installed flashcard resources.
  assert.match(src, /discoverFlashcardResources\(\)/);
  assert.match(read('public', 'assets', 'flashcard-resources.js'), /"flashcard" !== type/);
  assert.match(src, /const resourceCards = /);
  assert.match(src, /MYDECKS_TAB, \.\.\.resourceCards/);
  // The resource cards carry the manifest publisher for the footer slot.
  assert.match(src, /publisher: \(mf && mf\.publisher\) \|\| ""/);
  // Card body: footer/info block after the description paragraph.
  assert.match(src, /className: "mm-tab-card-desc",\s*\r?\n\s*children: e\.description\s*\r?\n\s*\}\), a\.jsxs\("div", \{\s*\r?\n\s*className: "mm-tab-card-footer"/);
  assert.match(src, /className: "mm-tab-card-info",\s*\r?\n\s*children: e\.publisher/);
});

test('the three card renderers share the library-card class set', () => {
  const library = read('public', 'assets', 'ArticleMode.js');
  const qbank = read('public', 'assets', 'qbank.js');
  const flashcards = read('public', 'assets', 'FlashcardModeWrapper.js');
  for (const cls of ['mm-tab-card-desc', 'mm-tab-card-footer', 'mm-tab-card-info']) {
    assert.ok(library.includes(cls), `library card uses ${cls}`);
    assert.ok(qbank.includes(cls), `qbank card uses ${cls}`);
    assert.ok(flashcards.includes(cls), `flashcard card uses ${cls}`);
  }
});
