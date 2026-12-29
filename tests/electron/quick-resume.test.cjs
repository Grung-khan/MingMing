const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const quick = read(path.join('public', 'assets', 'quick-resume.js'));
const home = read(path.join('public', 'assets', 'HomeScreen.js'));
const ui = read(path.join('public', 'assets', 'ui-components.js'));
const qbank = read(path.join('public', 'assets', 'qbank.js'));
const articleMode = read(path.join('public', 'assets', 'ArticleMode.js'));
const sessionService = read(path.join('public', 'assets', 'qbankSessionService.js'));
const legacyCss = read(path.join('public', 'assets', 'mm-ui-legacy.css'));
const dra = read(path.join('public', 'assets', 'DatabaseReaderAdapter.js'));

test('the window is five hours and ended sessions are excluded', () => {
  assert.match(quick, /QUICK_RESUME_WINDOW_MS = 5 \* 60 \* 60 \* 1000/);
  assert.match(quick, /qbankSessionService\.getActiveSessions\(\)/,
    'getActiveSessions already filters completed sessions');
  assert.match(quick, /at - item\.stamp <= QUICK_RESUME_WINDOW_MS/);
  assert.match(quick, /last_active_at \|\| item\.started_at/);
});

test('the session read waits for the boot-time user-data migration', () => {
  assert.match(quick, /import \{ repositoryReady \} from "\.\/user-data-repository\.js"/);
  assert.match(quick, /await Promise\.race\(\[ repositoryReady, new Promise\(resolve => setTimeout\(resolve, 3000\)\) \]\)/);
});

test('only article/article-parts libraries qualify (legacy uptodate accepted via normalizeAdapterKey)', () => {
  assert.match(quick, /normalizeAdapterKey\(adapter\) === ADAPTER_KEY\.ARTICLE \|\| normalizeAdapterKey\(adapter\) === ADAPTER_KEY\.ARTICLE_PARTS/);
  assert.match(quick, /allowed/);
});

test('items are dismissible until newer activity', () => {
  assert.match(quick, /export function dismissQuickResume/);
  assert.match(quick, /skip\.session !== String\(top\.stamp\)/);
  assert.match(quick, /skip\.article !== String\(record\.at\)/);
});

test('sessions are stamped with their last activity', () => {
  assert.match(sessionService, /last_active_at: s,/);
  assert.match(sessionService, /last_active_at: \(new Date\)\.toISOString\(\)/);
});

test('opening an article records its title and time', () => {
  assert.match(dra, /De\.setItem\(ze\.QUICK_RESUME_ARTICLE, JSON\.stringify\(\{/);
  assert.match(dra, /title: quickResumeTitle/);
  assert.match(dra, /adapter: quickResumeAdapter/);
  assert.match(dra, /at: Date\.now\(\)/);
});

test('Home renders one compact Continue card with both actions and a dismiss', () => {
  assert.match(home, /className: "mm-quick-resume"/);
  assert.match(home, /className: "mm-qr-list"/);
  assert.doesNotMatch(home, /mm-qr-kicker/, 'no "CONTINUE" label row taking space');
  assert.doesNotMatch(home, /"Resume session"|"Continue reading"/, 'no label line inside the sub-buttons');
  assert.match(home, /mm-qr-dismiss/);
  assert.match(home, /dismissQuickResume\("session", resume\.session\.stamp\)/);
  assert.match(home, /onQuickResume && onQuickResume\(item\)/);
});

test('the sub-buttons stay side by side (flex row, equal shares; stack <=640px)', () => {
  const homeCss = read(path.join('public', 'assets', 'homescreen.css'));
  assert.match(homeCss, /\.mm-qr-list\s*\{[^}]*display:flex/);
  assert.match(homeCss, /\.mm-qr-item\s*\{[^}]*flex:1 1 0/);
  assert.doesNotMatch(homeCss, /grid-auto-flow/);
  assert.doesNotMatch(legacyCss, /\.mm-qr-list\s*\{[^}]*display:grid/);
});

test('Quick Resume hands the target to the right screen', () => {
  assert.match(ui, /const \[quickResume, setQuickResume\] = s\.useState\(null\)/);
  assert.match(ui, /m\("article" === target\.kind \? NAV_MODES\.ArticleReview : NAV_MODES\.Qbanks\)/);
  assert.match(ui, /initialResume: quickResume && "session" === quickResume\.kind/);
  assert.match(ui, /initialLibraryId: quickResume && "article" === quickResume\.kind/);
  assert.match(qbank, /if \(!initialResume \|\| quickResumeStarted\.current\) return;/);
  assert.match(qbank, /await It\.resumeSession\(initialResume\.id\)/);
  assert.match(articleMode, /if \(quickResumeOpened\.current \|\| !initialLibraryId \|\| !D\.length\) return;/);
});
