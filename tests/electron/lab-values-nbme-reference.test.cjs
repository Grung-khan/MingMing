const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function readQbankSource() {
  return fs.readFileSync(
    path.join(process.cwd(), 'public', 'assets', 'qbank.js'),
    'utf8'
  );
}

function sliceBetween(src, start, end) {
  const startIndex = src.indexOf(start);
  const endIndex = src.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `expected source to include ${start}`);
  assert.notEqual(endIndex, -1, `expected source to include ${end}`);
  return src.slice(startIndex, endIndex);
}

test('lab values use official NBME reference ranges and SI intervals', () => {
  const src = readQbankSource();

  const requiredSnippets = [
    'test: "Sodium (Na+)"',
    'reference: "136–146 mEq/L"',
    'si: "136–146 mmol/L"',
    'test: "Chloride (Cl–)"',
    'reference: "95–105 mEq/L"',
    'test: "Urea nitrogen"',
    'reference: "7–18 mg/dL"',
    'si: "2.5–6.4 mmol/L"',
    'test: "Proteins, total"',
    'reference: "6.0–7.8 g/dL"',
    'si: "60–78 g/L"',
    'test: "Lipase"',
    'reference: "13–60 U/L"',
    'test: "Ferritin"',
    'reference: "Male: 20–250 ng/mL\\nFemale: 10–120 ng/mL"',
    'test: "Po2"',
    'reference: "75–105 mm Hg"',
    'si: "10.0–14.0 kPa"',
    'test: "Cell count"',
    'si: "0–5 × 10⁶/L"',
    'test: "Hematocrit"',
    'reference: "Male: 41%–53%\\nFemale: 36%–46%"',
    'test: "Partial thromboplastin time (PTT/aPTT) (activated)"',
    'reference: "25–40 seconds"',
    'test: "Oxalate"',
    'reference: "8–40 μg/mL"',
    'si: "90–445 μmol/L"',
    'test: "BODY MASS INDEX (BMI)"',
    'reference: "Adult: 19–25 kg/m²"',
  ];

  for (const snippet of requiredSnippets) {
    assert.ok(src.includes(snippet), `expected qbank bundle to include ${snippet}`);
  }
});

test('lab values expose each NBME top-level heading as its own tab', () => {
  const src = readQbankSource();

  const requiredTabs = [
    'id: "serum"',
    'name: "Serum"',
    'id: "gases-arterial-blood"',
    'name: "Gases (Arterial Blood)"',
    'id: "csf"',
    'name: "CSF"',
    'id: "hematologic"',
    'name: "Hematologic"',
    'id: "urine"',
    'name: "Urine"',
    'id: "bmi"',
    'name: "BMI"',
  ];

  for (const snippet of requiredTabs) {
    assert.ok(src.includes(snippet), `expected lab values tabs to include ${snippet}`);
  }

  assert.doesNotMatch(src, /id: "urine-bmi"|name: "Urine & BMI"/);
  assert.doesNotMatch(src, /name: "Arterial Blood"/);
});

test('lab values modal exposes runtime markers and content-pane tabs', () => {
  const src = readQbankSource();
  const modalSource = sliceBetween(src, 'function LabValuesModal({onClose: e})', 'function ArticleReaderModal({isOpen: isOpen');

  assert.ok(
    modalSource.includes('"data-mm-lab-values-modal": "nbme-tabs"'),
    'modal should expose a stable marker for runtime DOM tests'
  );
  assert.ok(
    modalSource.includes('"data-mm-lab-values-tabs": "true"'),
    'tab strip should expose a stable marker for runtime DOM tests'
  );
  assert.ok(
    modalSource.includes('"data-mm-lab-values-tab-panel": displayTab.id'),
    'active tab panel should expose the selected heading id'
  );

  const contentStart = modalSource.indexOf('className: "overflow-y-auto p-4 flex-1"');
  const tabsInContent = modalSource.indexOf('"data-mm-lab-values-tabs": "true"', contentStart);
  const headingInContent = modalSource.indexOf('children: displayTab.name', contentStart);

  assert.ok(contentStart >= 0, 'expected modal to have a scrollable content pane');
  assert.ok(tabsInContent > contentStart, 'expected tabs inside the scrollable content pane');
  assert.ok(headingInContent > tabsInContent, 'expected tabs to render before the active heading');
});

test('lab values include non-serum NBME headings without combining sections', () => {
  const src = readQbankSource();

  const gasesSource = sliceBetween(src, 'pa = [', '], ga = [');
  assert.match(gasesSource, /test: "Po2"[\s\S]*reference: "75–105 mm Hg"[\s\S]*si: "10\.0–14\.0 kPa"/);
  assert.match(gasesSource, /test: "Pco2"[\s\S]*reference: "33–45 mm Hg"[\s\S]*si: "4\.4–5\.9 kPa"/);
  assert.match(gasesSource, /test: "pH"[\s\S]*reference: "7\.35–7\.45"[\s\S]*si: "\[H\+\] 36–44 nmol\/L"/);

  const csfSource = sliceBetween(src, 'ga = [', '], fa = [');
  for (const snippet of [
    'test: "Cell count"',
    'test: "Chloride"',
    'test: "Gamma globulin"',
    'test: "Glucose"',
    'test: "Pressure"',
    'test: "Proteins, total"',
  ]) {
    assert.ok(csfSource.includes(snippet), `expected CSF data to include ${snippet}`);
  }

  const hematologicSource = sliceBetween(src, 'fa = [', '], ba = [');
  for (const snippet of [
    'section: "Complete Blood Count"',
    'section: "Coagulation"',
    'section: "Other, Hematologic"',
    'test: "Hemoglobin A1c"',
  ]) {
    assert.ok(hematologicSource.includes(snippet), `expected hematologic data to include ${snippet}`);
  }

  const urineSource = sliceBetween(src, 'ba = [', '], bmiLabs = [');
  for (const snippet of [
    'test: "Calcium"',
    'test: "Osmolality"',
    'test: "Oxalate"',
    'test: "Proteins, total"',
  ]) {
    assert.ok(urineSource.includes(snippet), `expected urine data to include ${snippet}`);
  }
  assert.doesNotMatch(urineSource, /BODY MASS INDEX/);

  const bmiSource = sliceBetween(src, 'bmiLabs = [', 'function LabValuesModal');
  assert.match(bmiSource, /test: "BODY MASS INDEX \(BMI\)"[\s\S]*reference: "Adult: 19–25 kg\/m²"/);
});

test('lab values no longer use nonstandard simplified data or duplicate white modal', () => {
  const src = readQbankSource();
  const labDataSource = src.slice(src.indexOf('const ha = ['), src.indexOf('function LabValuesModal('));

  assert.doesNotMatch(
    labDataSource,
    /136-145 mEq\/L|98-106 mEq\/L|7-20 mg\/dL|7-56 U\/L|44-147 U\/L|GGT|Free T3|Testosterone/,
    'the themed lab data should not retain old non-NBME values'
  );

  assert.doesNotMatch(
    src,
    /isLabValuesOpen && s\.jsx\("div", \{\s*className: "fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center p-4"/,
    'older inline white lab values modal should be removed in favor of the shared themed modal'
  );

  assert.match(
    src,
    /isLabValuesOpen && s\.jsx\(LabValuesModal, \{\s*onClose: \(\) => setIsLabValuesOpen\(!1\)\s*\}\)/,
    'older lab-values entry path should route to the shared themed modal'
  );
});
