/**
 * Deletion-discipline guard for the orphan-scripts cleanup slice.
 *
 * Rule (AGENTS.md "Deletion Discipline"): prove a candidate is dead before
 * deleting it — grep the whole repo for filename refs, package.json scripts,
 * workflow refs, AGENTS/README/RELEASE refs, and refs from other scripts.
 * Delete only when there are ZERO references anywhere (incl. docs). For a
 * referenced candidate, do not edit the referrer; report it for the owner.
 *
 * This slice (2026-12-28): none of the six candidates was provably dead under
 * that rule, so NOTHING was deleted. The test anchors the evidence so a future
 * cleanup can only delete a candidate after its referrers are removed by their
 * owners.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function exists(rel) {
  return fs.existsSync(path.join(ROOT, rel));
}

// Runtime/build surfaces that would make a candidate "live". A live reference
// in any of these means the candidate is NOT dead. (docs/ refs are checked
// separately below as the reason these were kept.)
function runtimeReferrers(name, selfRel) {
  const hits = [];
  const pkg = JSON.parse(read('package.json'));
  const scripts = pkg.scripts || {};
  for (const [k, v] of Object.entries(scripts)) {
    if (k.includes(name) || String(v).includes(name)) hits.push(`package.json scripts.${k}`);
  }
  const scanFiles = [];
  for (const dir of ['.github/workflows', 'scripts']) {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) continue;
    for (const f of fs.readdirSync(abs)) {
      if (!/\.(cjs|mjs|js|yml|yaml|sh)$/i.test(f)) continue;
      if (f === 'dead-scripts.test.cjs') continue; // this test
      const rel = path.join(dir, f);
      if (rel === selfRel) continue; // self-reference is not a referrer
      scanFiles.push(rel);
    }
  }
  for (const rel of ['AGENTS.md', 'README.md', 'RELEASE.md', 'src-tauri/tauri.conf.json']) {
    if (exists(rel)) scanFiles.push(rel);
  }
  for (const rel of scanFiles) {
    if (read(rel).includes(name)) hits.push(rel);
  }
  return hits;
}

const CANDIDATES = [
  {
    name: 'dump-bindings.cjs',
    rel: 'scripts/dump-bindings.cjs',
    tracked: false,
    expectedRuntimeRefs: [], // no runtime referrers
    // Kept: untracked+gitignored local scratch tool; ref'd by .gitignore and
    // local audit docs. No runtime referrers.
    refAnchors: [
      { rel: '.gitignore', needle: 'scripts/dump-bindings.cjs' },
      { rel: 'docs/OPEN_SOURCE_READINESS_AUDIT.md', needle: 'scripts/dump-bindings.cjs' },
    ],
  },
  {
    name: 'extract-vendor-map.cjs',
    rel: 'scripts/extract-vendor-map.cjs',
    tracked: false,
    expectedRuntimeRefs: [],
    refAnchors: [
      { rel: '.gitignore', needle: 'scripts/extract-vendor-map.cjs' },
    ],
  },
  {
    name: 'interior-rename.cjs',
    rel: 'scripts/interior-rename.cjs',
    tracked: false,
    expectedRuntimeRefs: [],
    refAnchors: [
      { rel: '.gitignore', needle: 'scripts/interior-rename.cjs' },
      { rel: 'docs/OPEN_SOURCE_READINESS_AUDIT.md', needle: 'scripts/interior-rename.cjs' },
    ],
  },
  {
    name: 'rename-symbol.cjs',
    rel: 'scripts/rename-symbol.cjs',
    tracked: false,
    // REFERENCED by another candidate script (comment/name mention). Not dead.
    expectedRuntimeRefs: ['scripts/interior-rename.cjs'],
    refAnchors: [
      { rel: '.gitignore', needle: 'scripts/rename-symbol.cjs' },
      { rel: 'scripts/interior-rename.cjs', needle: 'rename-symbol.cjs' },
    ],
  },
  {
    name: 'shot.cjs',
    rel: 'scripts/shot.cjs',
    tracked: true,
    expectedRuntimeRefs: [],
    refAnchors: [
      { rel: 'docs/CODE_REVIEW_2026-12-27_FINDINGS_AND_FIX_PLAN.md', needle: 'shot' },
      { rel: 'docs/OPEN_SOURCE_READINESS_AUDIT.md', needle: 'scripts/shot.cjs' },
    ],
  },
  {
    name: 'installer.nsh',
    rel: 'build/installer.nsh',
    tracked: true,
    expectedRuntimeRefs: [],
    refAnchors: [
      { rel: 'docs/CODE_REVIEW_2026-12-27_FINDINGS_AND_FIX_PLAN.md', needle: 'build/installer.nsh' },
    ],
  },
];

for (const c of CANDIDATES) {
  test(`${c.name}: runtime/build referrers match evidence (no untracked runtime refs)`, () => {
    const hits = runtimeReferrers(c.name, c.rel);
    // Some expected referrers are themselves gitignored local scratch files
    // (e.g. interior-rename.cjs) that do not exist in a clean/CI checkout.
    // Only referrers present in THIS checkout count as locked evidence.
    const expected = c.expectedRuntimeRefs.filter((r) => exists(r));
    assert.deepEqual(hits, expected,
      `${c.name} runtime referrers changed — re-audit before deleting.\nactual: ${hits.join(', ') || '(none)'}\nexpected: ${expected.join(', ') || '(none)'}`);
  });

  test(`${c.name}: kept (not proven dead) — referrer anchor still present`, () => {
    // None of these candidates was deleted in this slice. A candidate is dead
    // only with ZERO references anywhere incl. docs. These still have a
    // .gitignore, local-only-doc, or script referrer this agent must not edit.
    if (c.tracked) {
      // Tracked file: must still exist on disk (we did not delete it).
      assert.ok(exists(c.rel), `${c.rel} should still exist (tracked candidate kept)`);
    } else if (!exists(c.rel)) {
      // Untracked+gitignored local scratch tool absent in this checkout
      // (e.g. CI): there is nothing on disk to lock. Its tracked .gitignore
      // anchor below is still verified when present.
    }
    // Referrer anchors lock only when the referrer file exists in this
    // checkout: docs/ is local-only+gitignored and scratch referrers are
    // gitignored, so a clean CI checkout legitimately lacks them. When a
    // referrer DOES exist, it must still mention the candidate.
    const presentAnchors = c.refAnchors.filter((a) => exists(a.rel));
    for (const a of presentAnchors) {
      assert.match(read(a.rel), new RegExp(a.needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
        `referrer anchor ${a.rel} no longer mentions ${a.needle}; re-audit before deleting ${c.name}`);
    }
    // On a workstation where the scratch file exists, at least the tracked
    // .gitignore anchor must be there (guards accidental anchor removal).
    if (!c.tracked && exists(c.rel)) {
      assert.ok(presentAnchors.length > 0, `no live ref anchors for ${c.name}; re-audit (may now be deletable)`);
    }
  });
}

test('installer.nsh is not wired as a Tauri NSIS hook (would be live if hooked)', () => {
  const conf = JSON.parse(read('src-tauri/tauri.conf.json'));
  const bundle = conf.bundle || {};
  const nsis = (bundle.windows && bundle.windows.nsis) || bundle.nsis || {};
  const hooked = JSON.stringify(nsis).includes('installer.nsh') || JSON.stringify(bundle).includes('installer.nsh');
  assert.equal(hooked, false, 'installer.nsh is referenced by tauri bundle config — not dead');
});
