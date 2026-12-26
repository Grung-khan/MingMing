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
  assert.match(VIEW, /ccs-clock-line[^"]*ccs-mono/, 'header clock line is monospace');
  assert.match(VIEW, /ccs-intake-meta[^"]*ccs-mono/, 'intake meta is monospace');
  assert.doesNotMatch(VIEW, /"ccs-intake-meta"/, 'no bare intake-meta class left without ccs-mono');
  assert.doesNotMatch(VIEW, /"ccs-summary-box"/, 'no bare summary-box class left without ccs-mono');
  assert.doesNotMatch(VIEW, /"ccs-clock-line"/, 'no bare clock-line class left without ccs-mono');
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
