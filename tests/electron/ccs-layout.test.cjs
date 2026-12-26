const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('path');

const SCREEN_PATH = path.join(process.cwd(), 'public', 'assets', 'ccs-screen.js');
const VIEW_PATH = path.join(process.cwd(), 'public', 'assets', 'ccs-case-view.js');
const CSS_PATH = path.join(process.cwd(), 'public', 'assets', 'ccs.css');
const SCREEN = fs.readFileSync(SCREEN_PATH, 'utf8');
const VIEW = fs.readFileSync(VIEW_PATH, 'utf8');
const CSS = fs.readFileSync(CSS_PATH, 'utf8');

// Source-grep assertions for the CCS Phase 0 layout fixes. Formatting-tolerant
// (regexes / index ordering) so reflow does not break them. Synthetic strings only.
function sliceBetween(src, startMarker, endMarker, label) {
  const start = src.indexOf(startMarker);
  assert.ok(start >= 0, `${label || startMarker} not found`);
  const end = src.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `${endMarker} not found after ${startMarker}`);
  return src.slice(start, end);
}

test('no ccs-session-topbar strip remains in screen or css', () => {
  assert.doesNotMatch(SCREEN, /ccs-session-topbar/, 'screen: session topbar strip removed');
  assert.doesNotMatch(CSS, /ccs-session-topbar/, 'css: session topbar rules removed');
});

test('session shell height uses 100dvh and keeps the debrief rule', () => {
  assert.match(CSS, /\.ccs-session-shell[^\n]*100dvh/, 'shell height is 100dvh');
  assert.match(CSS, /\.ccs-session-shell\s*>\s*\.ccs-debrief/, 'debrief child rule kept');
});

test('End Case Now button lives once, inside the workspace header', () => {
  const buttonLabels = VIEW.match(/" End Case Now"/g) || [];
  assert.equal(buttonLabels.length, 1, 'button label " End Case Now" appears exactly once');
  const headIdx = VIEW.indexOf('ccs-ws-head');
  const endIdx = VIEW.indexOf('End Case Now');
  const actionBarIdx = VIEW.indexOf('ccs-action-bar');
  assert.ok(headIdx >= 0, 'ws-head marker found');
  assert.ok(endIdx >= 0, 'End Case Now found');
  assert.ok(actionBarIdx >= 0, 'action-bar marker found');
  assert.ok(headIdx < endIdx, 'End Case Now is after the ws-head start');
  assert.ok(endIdx < actionBarIdx, 'End Case Now is before the action bar (inside ws-head region)');
  const headerSlice = sliceBetween(VIEW, 'const header =', 'const nav =', 'header block');
  assert.match(headerSlice, /phase\s*===\s*"run"/, 'header End button gated on run phase');
  assert.match(headerSlice, /onClick:\s*requestEnd/, 'header End button calls requestEnd');
  assert.match(headerSlice, /ccs-btn-danger-subtle/, 'header End button reuses danger-subtle style');
});

test('no ccs-ws-foot footer remains in the case view or css', () => {
  assert.doesNotMatch(VIEW, /ccs-ws-foot/, 'case-view: footer element removed');
  assert.doesNotMatch(CSS, /ccs-ws-foot/, 'css: footer rules removed');
});

test('.ccs-mono is defined and applied to patient detail surfaces', () => {
  assert.match(CSS, /\.ccs-mono\s*\{[^}]*ui-monospace/, '.ccs-mono defined with ui-monospace stack');
  assert.match(VIEW, /ccs-summary-box[^"]*ccs-mono/, 'patient summary box is monospace');
  assert.match(VIEW, /ccs-status-bar[^"]*ccs-mono/, 'bottom status bar is monospace');
  assert.match(VIEW, /ccs-intake-meta[^"]*ccs-mono/, 'intake meta is monospace');
  assert.doesNotMatch(VIEW, /"ccs-intake-meta"/, 'no bare intake-meta class left without ccs-mono');
  assert.doesNotMatch(VIEW, /"ccs-summary-box"/, 'no bare summary-box class left without ccs-mono');
  assert.doesNotMatch(VIEW, /"ccs-status-bar"/, 'no bare status-bar class left without ccs-mono');
});

test('vital tables are monospace (intake, renderVitalTable cards, trend)', () => {
  const intakeSlice = sliceBetween(VIEW, 'function IntakeModals', 'export { IntakeModals }', 'intake block');
  assert.match(intakeSlice, /ccs-vital-table[^"]*ccs-mono/, 'intake vitals table is monospace');
  const vitalsSlice = sliceBetween(VIEW, 'chartTab === "vitals"', 'chartTab === "tx"', 'vitals tab');
  assert.match(vitalsSlice, /ccs-vitals-card[^"]*ccs-mono/, 'renderVitalTable wrapper is monospace');
  assert.match(vitalsSlice, /ccs-table-wrap[^"]*ccs-mono/, 'vitals trend table wrapper is monospace');
});

test('normalizeCaseSummary keeps patient age/sex fields', () => {
  const normSlice = sliceBetween(SCREEN, 'function normalizeCaseSummary', 'function friendlyDbError', 'normalizeCaseSummary');
  assert.match(normSlice, /patientAgeYears/, 'patientAgeYears field present');
  assert.match(normSlice, /patient_age_years\s*\?\?\s*c\.patientAgeYears/, 'patient_age_years camel fallback present');
  assert.match(normSlice, /patientAgeDays/, 'patientAgeDays field present');
  assert.match(normSlice, /patient_age_days\s*\?\?\s*c\.patientAgeDays/, 'patient_age_days camel fallback present');
  assert.match(normSlice, /patientSex/, 'patientSex field present');
  assert.match(normSlice, /patient_sex\s*\?\?\s*c\.patientSex/, 'patient_sex camel fallback present');
});

test('case cards: no yield badge, no New pill, no bold name heading', () => {
  assert.doesNotMatch(SCREEN, /yieldBadge/, 'yieldBadge helper removed');
  assert.doesNotMatch(SCREEN, /ccs-yield/, 'yield pill class gone from screen');
  assert.doesNotMatch(CSS, /\.ccs-yield(?![\w-])/, 'yield css rules removed');
  assert.doesNotMatch(SCREEN, /children:\s*"New"/, 'no "New" pill in card JSX');
  assert.doesNotMatch(SCREEN, /ccs-case-name/, 'bold name heading gone from screen');
  assert.doesNotMatch(CSS, /ccs-case-name/, 'ccs-case-name css rule removed');
});

test('case cards: patient line sits below the vignette, score pill only when attempted', () => {
  const cardSlice = sliceBetween(SCREEN, 'filteredCases.map', 'ccs-case-footer', 'case card block');
  const vigIdx = cardSlice.indexOf('ccs-case-vig');
  const patientIdx = cardSlice.indexOf('ccs-case-patient');
  assert.ok(vigIdx >= 0, 'vignette present in card block');
  assert.ok(patientIdx >= 0, 'patient line present in card block');
  assert.ok(vigIdx < patientIdx, 'patient line renders below vignette');
  assert.match(cardSlice, /ccs-case-patient[^"]*ccs-mono/, 'patient line uses ccs-mono');
  assert.match(cardSlice, /displayScoreForRow/, 'score pill gated on displayScoreForRow');
  assert.match(cardSlice, /ccs-case-rank/, 'rank pill kept');
});

test('case card css: patient line rule present, card min-height reduced', () => {
  assert.match(CSS, /\.ccs-case-patient\s*\{[^}]*font-size:\s*12px[^}]*font-weight:\s*400/, 'patient line is small and non-bold');
  assert.match(CSS, /\.ccs-case-card\{[^}]*min-height:\s*150px/, 'card min-height is 150px');
  assert.doesNotMatch(CSS, /\.ccs-case-card\{[^}]*min-height:\s*190px/, 'old 190px min-height gone');
});

test('session root cancels legacy main 1rem top padding strip', () => {
  assert.match(CSS, /\.ccs-root-session\{[^}]*padding:\s*0[^}]*margin-top:\s*-1rem/, 'ccs-root-session cancels the 1rem strip');
});

test('case content is monospace: .ccs-fmt and .ccs-table carry the mono stack', () => {
  assert.match(CSS, /\.ccs-fmt\{[^}]*font-family:[^}]*ui-monospace/, '.ccs-fmt is monospace');
  assert.match(CSS, /\.ccs-table\{[^}]*font-family:[^}]*ui-monospace/, '.ccs-table is monospace');
});

test('header timer/clock/location cluster is gone from case view and css', () => {
  for (const dead of ['ccs-timer-group', 'ccs-timer-line', 'ccs-clock-line', 'ccs-location-pill']) {
    assert.doesNotMatch(VIEW, new RegExp(dead), `${dead} gone from case-view JS`);
    assert.doesNotMatch(CSS, new RegExp(`\\.${dead}(?![\\w-])`), `.${dead} gone from css`);
  }
});

test('Change Location nav label is dynamic with the short location name', () => {
  assert.match(VIEW, /office:\s*"Office"/, 'short map: office');
  assert.match(VIEW, /ed:\s*"ED"/, 'short map: ed');
  assert.match(VIEW, /ward:\s*"Ward"/, 'short map: ward');
  assert.match(VIEW, /icu:\s*"ICU"/, 'short map: icu');
  assert.match(VIEW, /home:\s*"Home"/, 'short map: home');
  assert.match(VIEW, /locShort\s*=\s*locShortMap\[st\.loc\]\s*\|\|\s*engine\.LOCATIONS\[st\.loc\]\s*\|\|\s*st\.loc/, 'short label falls back to LOCATIONS then raw loc');
  const navSlice = sliceBetween(VIEW, 'const nav =', 'const interrupt =', 'nav block');
  assert.match(navSlice, /label:\s*`Change Location · \$\{locShort\}`/, 'nav location label interpolates locShort');
  assert.doesNotMatch(navSlice, /label:\s*"Change Location"/, 'no static Change Location nav label');
});

test('Obtain Results nav label interpolates the simulated clock (clockText)', () => {
  const navSlice = sliceBetween(VIEW, 'const nav =', 'const interrupt =', 'nav block');
  assert.match(navSlice, /label:\s*`Obtain Results or See Patient Later · \$\{clockText\}`/, 'results label interpolates clockText');
  assert.doesNotMatch(navSlice, /label:\s*"Obtain Results or See Patient Later"/, 'no static results nav label');
  assert.match(VIEW, /const clockText\s*=\s*engine\.clock\(st\)/, 'clockText is engine.clock(st), computed before header/nav');
  const clockIdx = VIEW.indexOf('const clockText');
  const navIdx = VIEW.indexOf('const nav =');
  assert.ok(clockIdx >= 0 && navIdx > clockIdx, 'clockText is in scope before the nav definition');
});

test('bottom status bar: left simulated clockText, right real Elapsed (+Remaining when timed), after body before dialogs', () => {
  const statusSlice = sliceBetween(VIEW, 'const statusBar', 'const finalBanner', 'status bar block');
  assert.match(statusSlice, /"ccs-status-bar ccs-mono"/, 'status bar footer carries mono class');
  assert.match(statusSlice, /ccs-status-clock[^}]*clockText/, 'left span shows simulated clockText');
  assert.match(statusSlice, /ccs-status-elapsed/, 'right span is the elapsed span');
  assert.match(statusSlice, /Elapsed \$\{formatClockSeconds\(elapsedSec\)\}/, 'right span shows Elapsed real time');
  assert.match(statusSlice, /Remaining \$\{formatClockSeconds\(remainingSec\)\}/, 'timed cases append Remaining');
  assert.match(statusSlice, /st\.durationMinutes/, 'Remaining gated on durationMinutes');
  assert.match(statusSlice, /remainingSec\s*<=\s*120/, 'warn gated on remaining <= 120');
  assert.match(statusSlice, /is-warn/, 'warn class applied to right span');
  assert.match(VIEW, /elapsedSec\s*=\s*st\.startedAt\s*\?\s*Math\.max\(0,\s*\(nowMs\s*-\s*st\.startedAt\)\s*\/\s*1000\)\s*:\s*0/, 'elapsedSec derived from startedAt/nowMs');
  const wsBodyIdx = VIEW.indexOf('ccs-ws-body');
  const statusIdx = VIEW.indexOf('ccs-status-bar');
  const dialogIdx = VIEW.indexOf('peOpen ? jsx(PEDialog');
  assert.ok(wsBodyIdx >= 0, 'ws-body marker found');
  assert.ok(statusIdx > wsBodyIdx, 'status bar is after the ws-body render in source');
  assert.ok(dialogIdx > statusIdx, 'status bar is before the dialogs in source');
  const returnIdx = VIEW.indexOf('statusBar,');
  assert.ok(returnIdx > dialogIdx - 2000, 'statusBar referenced in workspace return children');
});

test('nav icons: Stethoscope / ClipboardList / FlaskConical / MapPin, no Check or Clock in nav', () => {
  assert.match(VIEW, /z as StethoscopeIcon/, 'vendor import: z as StethoscopeIcon');
  assert.match(VIEW, /by as ClipboardListIcon/, 'vendor import: by as ClipboardListIcon');
  assert.match(VIEW, /aT as FlaskConicalIcon/, 'vendor import: aT as FlaskConicalIcon');
  const navSlice = sliceBetween(VIEW, 'const nav =', 'const interrupt =', 'nav block');
  assert.match(navSlice, /StethoscopeIcon/, 'PE nav uses StethoscopeIcon');
  assert.match(navSlice, /ClipboardListIcon/, 'orders nav uses ClipboardListIcon');
  assert.match(navSlice, /FlaskConicalIcon/, 'results nav uses FlaskConicalIcon');
  assert.match(navSlice, /MapPinIcon/, 'location nav keeps MapPinIcon');
  assert.doesNotMatch(navSlice, /CheckIcon/, 'no CheckIcon in nav block');
  assert.doesNotMatch(navSlice, /ClockIcon/, 'no ClockIcon in nav block');
  assert.doesNotMatch(VIEW, /as CheckIcon/, 'CheckIcon import removed (unused)');
  assert.doesNotMatch(VIEW, /as ClockIcon/, 'ClockIcon import removed (unused)');
});

test('single viewport desktop: ws-body hidden overflow, chart fills, panel scrolls internally', () => {
  assert.match(CSS, /\.ccs-ws-body\{[^}]*grid-template-rows:\s*minmax\(0,\s*1fr\)[^}]*overflow:\s*hidden/, 'ws-body overflow hidden with minmax row');
  assert.match(CSS, /\.ccs-ws-main\{[^}]*display:\s*flex/, 'ws-main is a flex container');
  assert.match(CSS, /\.ccs-chart\{[^}]*display:\s*flex[^}]*flex-direction:\s*column[^}]*min-height:\s*0/, 'chart fills as flex column');
  assert.match(CSS, /\.ccs-tabpanel\{[^}]*flex:\s*1 1 auto[^}]*min-height:\s*0[^}]*display:\s*flex/, 'tabpanel flexes with min-height 0');
  assert.match(CSS, /\.ccs-chart-panel\{[^}]*flex:\s*1 1 auto[^}]*overflow:\s*auto/, 'chart panel scrolls internally');
  assert.match(CSS, /\.ccs-chart-panel\s*>\s*\.ccs-table-wrap\{[^}]*max-height:\s*none/, 'table wrap height cap removed');
  assert.match(CSS, /\.ccs-ws-side\{[^}]*overflow-y:\s*auto/, 'side column scrolls internally');
  assert.match(CSS, /\.ccs-ws-body\{overflow-y:\s*auto/, 'stacked layout at <=900px may scroll internally');
  assert.match(CSS, /\.ccs-status-bar\{[^}]*flex:\s*0 0 auto[^}]*justify-content:\s*space-between/, 'status bar css present');
  assert.match(CSS, /\.ccs-status-elapsed\.is-warn\{[^}]*color:\s*#c08a1a/, 'status warn css present');
});
