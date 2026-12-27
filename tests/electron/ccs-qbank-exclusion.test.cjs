// ccs-qbank-exclusion.test.cjs -- CCS case resources belong to the CCS tab and
// must not appear in the Qbanks tab resource list.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const read = (...p) => fs.readFileSync(path.join(process.cwd(), ...p), "utf8");

const QBANK = read("public", "assets", "qbank.js");
const CCS_SCREEN = read("public", "assets", "ccs-screen.js");

function qbankCCSClassifier() {
  const start = QBANK.indexOf("const isCCSManifest =");
  assert.ok(start >= 0, "isCCSManifest classifier present in qbank.js");
  const end = QBANK.indexOf("\n", start);
  const declaration = QBANK.slice(start, end);
  return new Function("Pdb", "Pad", `${declaration}; return isCCSManifest;`)(
    { CCS: "ccs" },
    { CCS: "ccs" },
  );
}

test("Qbanks manifest classifier recognizes CCS resources", () => {
  const isCCS = qbankCCSClassifier();
  assert.equal(isCCS(null), false);
  assert.equal(isCCS({ type: "qbank", adapter: "qbank" }), false);
  assert.equal(isCCS({ type: "library", adapter: "article" }), false);
  assert.equal(isCCS({ type: "ccs", adapter: "qbank" }), true);
  assert.equal(isCCS({ type: "qbank", adapter: "ccs" }), true);
  assert.equal(isCCS({ type: "CCS", adapter: "CCS" }), true);
  assert.equal(isCCS({ category: "ccs-cases" }), true);
  assert.equal(isCCS({ is_ccs: true }), true);
});

test("both Qbanks bank-list builders skip CCS resources", () => {
  assert.match(QBANK, /DB_TYPE as Pdb, ADAPTER_KEY as Pad/, "uses canonical platform keys");
  const start = QBANK.indexOf("loadBanks = i.useCallback");
  const end = QBANK.indexOf("}, [ user?.id ]);", start);
  assert.ok(start >= 0 && end > start, "loadBanks block found");
  const loadBanks = QBANK.slice(start, end);

  assert.match(
    loadBanks,
    /return !isLibraryManifest\(mf\) && !isFlashcardManifest\(mf\) && !isCCSManifest\(mf\) && !isCCSManifest\(e\);/,
    "downloaded-resource filter excludes CCS manifests",
  );
  assert.match(
    loadBanks,
    /if \(isLibraryManifest\(mf2chk\) \|\| isFlashcardManifest\(mf2chk\) \|\| isCCSManifest\(mf2chk\) \|\| isCCSManifest\(e\)\) continue;/,
    "fallback bank builder excludes CCS manifests",
  );
});

test("CCS tab still selects CCS resources for its own list", () => {
  assert.match(CCS_SCREEN, /const all = readLocalResources\(\)\.filter\(isCCSResource\);/);
  assert.match(CCS_SCREEN, /t === "ccs" \|\| a === "ccs" \|\| mt === "ccs" \|\| cat === "ccs-cases"/);
});
