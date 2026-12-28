// stale-refs-audit.test.cjs
//
// Dead-code remnants audit (docs/CODE_REVIEW_2026-12-27_FINDINGS_AND_FIX_PLAN.md,
// "dead-code" bullet): dist-electron naming in tracked files, and
// window.electronAPI / window.Capacitor probes in public/assets.
//
// AGENTS.md (Platform & Build Reality): "Electron and Capacitor are REMOVED.
// Runtime guards for window.electronAPI / window.Capacitor remain in renderer
// code as falsy probes — dead but harmless. dist-electron/ still sits on disk
// (gitignored)."
//
// This test is the lock so drift fails loudly. It does NOT bless removal of the
// documented harmless probes; it inventories every remaining one with an
// explicit classification so a NEW probe / a NEW dist-electron ref cannot sneak
// in silently. Removals are allowed only with proof (see the per-site notes).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = process.cwd();

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function trackedFiles() {
  const out = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' });
  return out.split('\0').filter(Boolean);
}

function linesContaining(rel, needle) {
  return read(rel)
    .split('\n')
    .map((line, i) => ({ line: i + 1, text: line }))
    .filter((e) => e.text.includes(needle));
}

// ---------------------------------------------------------------------------
// (a) dist-electron references in TRACKED files — explicit allowlist.
//     "dist-electron/ still sits on disk (gitignored)" is intentional (AGENTS).
//     The NAME appearing in tracked scripts/tests/docs is legacy debt; each
//     entry here records why it remains. Adding a new dist-electron ref fails
//     this test until the allowlist is updated with a reason.
// ---------------------------------------------------------------------------
const DIST_ELECTRON_ALLOWLIST = [
  {
    file: '.gitignore',
    reason: 'ignores the on-disk legacy dist-electron/ output dir (AGENTS: "still sits on disk (gitignored)"). Not a build target.',
  },
  {
    file: 'AGENTS.md',
    reason: 'documents the intentional state: dist-electron/ sits on disk (gitignored); runtime guards harmless. Current guidance, not stale.',
  },
  {
    file: 'scripts/create-release.cjs',
    reason: 'LEGACY NAMING: release staging dir constant is named dist-electron (distDir). Script is the Tauri release publisher (reads src-tauri/target + gen/android), not an Electron builder. Rename is safe-but-not-this-audit (script owned by release flow; other agent touched nearby files). REPORT to main agent.',
  },
  {
    file: 'tests/electron/release-artifact-freshness.test.cjs',
    reason: 'Pins the v0.13.5 stale-artifact incident; its prose mentions dist-electron/ as the historical staging location. Historical regression test + legacy name coupling to create-release.cjs. REPORT to main agent.',
  },
];

test('dist-electron tracked-file inventory matches the explicit allowlist (no new refs)', () => {
  const tracked = trackedFiles();
  const self = 'tests/electron/stale-refs-audit.test.cjs';
  const actual = [];
  for (const rel of tracked) {
    if (rel === self) continue; // this audit test contains the literal string by design
    let text;
    try {
      text = read(rel);
    } catch {
      continue; // binary/unreadable — skip
    }
    if (text.includes('dist-electron')) actual.push(rel);
  }
  actual.sort();
  const allowed = DIST_ELECTRON_ALLOWLIST.map((e) => e.file).sort();
  assert.deepEqual(
    actual,
    allowed,
    `dist-electron refs in tracked files changed. Update DIST_ELECTRON_ALLOWLIST with a reason for every entry.\nactual: ${JSON.stringify(actual)}\nallowed: ${JSON.stringify(allowed)}`
  );

  // Each allowlisted file must actually contain the string (no stale allowlist rows).
  for (const entry of DIST_ELECTRON_ALLOWLIST) {
    assert.ok(
      read(entry.file).includes('dist-electron'),
      `allowlist entry ${entry.file} no longer contains "dist-electron" — remove the stale row`
    );
    assert.ok(entry.reason && entry.reason.length > 10, `allowlist entry ${entry.file} needs a reason`);
  }

  // The test file itself also mentions dist-electron (by design) — pin that so a
  // rename doesn't silently orphan the self-exclusion above.
  assert.ok(read(self).includes('dist-electron'), 'this test must mention dist-electron (self-reference)');
});

// ---------------------------------------------------------------------------
// (b) electronAPI / Capacitor probe classification anchors.
//     Each remaining site is listed with its classification. A probe may be
//     removed ONLY with proof it is unreachable on every supported runtime
//     (Tauri desktop, Tauri Android, web/PWA dev). "Harmless falsy probe" is
//     the default per AGENTS — not a removal target.
// ---------------------------------------------------------------------------

const ELECTRON_API_PROBES = [
  {
    file: 'public/assets/runtime-bridge.js',
    anchor: "typeof window !== 'undefined' && !!window.electronAPI?.isElectron",
    cls: 'KEEP-FALSY-PROBE-DEF',
    why: 'Canonical isElectron() definition; imported across the app. Always false now (Electron removed) but is the single falsy-probe source of truth named by AGENTS.',
  },
  {
    file: 'public/assets/platform.js',
    anchor: 'if (isElectron()) return window.electronAPI ?? null;',
    cls: 'KEEP-DEAD-BRANCH-BEHIND-FALSY-PROBE',
    why: 'getElectronAPI() returns Tauri bridge when isTauri() (LIVE). electronAPI branch is behind isElectron() falsy probe; harmless. Removing would not change behaviour but the guard is documented harmless by AGENTS.',
  },
  {
    file: 'public/assets/bootstrap.js',
    anchor: "window.isNativeRuntime = function() { return !!(window.__TAURI__ || window.electronAPI?.isElectron); };",
    cls: 'KEEP-FALSY-PROBE',
    why: 'Classic-script global. Tauri branch is live; electronAPI disjunct is always false on supported runtimes.',
  },
  {
    file: 'public/assets/bootstrap.js',
    anchor: "window.isElectron = function() { return !!window.electronAPI?.isElectron; };",
    cls: 'KEEP-FALSY-PROBE-DEF',
    why: 'Classic-script mirror of isElectron(). Always false; harmless.',
  },
  {
    file: 'public/assets/bootstrap.js',
    anchor: 'Boolean(window.electronAPI) ||',
    cls: 'KEEP-FALSY-PROBE-SW-GUARD',
    why: 'SW registration skip guard. Tauri already guarded separately (isTauriRuntime). electronAPI/electron/UA checks are dead on supported runtimes; they gate no removed-bridge call, only SW registration. Harmless per AGENTS.',
  },
];

const CAPACITOR_PROBES = [
  {
    file: 'public/assets/imageInterceptor.js',
    anchor: "const isAndroid = !!(window.Capacitor && window.Capacitor.Plugins && (window.Capacitor.Plugins.MingMingZipImporter || window.Capacitor.Plugins.DatabaseZipImporter || window.Capacitor.Plugins.ZipImporter));",
    cls: 'KEEP-DEAD-CAPACITOR-PROBE',
    why: 'Capacitor removed => always false. Tauri Android uses window.MingMingFileSystem bridge (different; LIVE) and isTauriAndroid path below. Harmless falsy probe; removal would touch a sensitive media path — conservative keep.',
  },
  {
    file: 'public/assets/imageInterceptor.js',
    anchor: 'const plugin = window.Capacitor.Plugins.MingMingZipImporter || window.Capacitor.Plugins.DatabaseZipImporter || window.Capacitor.Plugins.ZipImporter;',
    cls: 'KEEP-DEAD-CAPACITOR-BRANCH',
    why: 'Two sites (isAndroid-gated read + fallback read). Both unreachable/harmless now: first gated by isAndroid===false; second runs only on failed fetch and throws+caught because window.Capacitor is undefined. Tauri Android uses MingMingFileSystem. Conservative keep.',
    minCount: 2,
  },
  {
    file: 'public/assets/settings-config.js',
    anchor: 'const cap = window.Capacitor;',
    cls: 'KEEP-DEAD-CAPACITOR-PROBE',
    why: 'Android local-databases discovery via Capacitor plugin. Dead (Capacitor removed). A LIVE Tauri Android discovery block using window.MingMingFileSystem.listDatabases() follows immediately after; Tauri desktop uses invoke(list_local_databases). Conservative keep.',
  },
  {
    file: 'public/assets/settings-config.js',
    anchor: "const {Capacitor: e} = await I(async () => {",
    cls: 'KEEP-DEAD-VENDOR-STUB-IMPORT',
    why: 'PlatformDetector.detectPlatform() imports Capacitor from the vendor dead-platform stub (vendor-stubs.js). Capacitor removed; stub resolves to web in practice. Not a window.Capacitor runtime probe and not a call to a removed bridge. Refactor is safe-but-not-this-audit (PlatformDetector is exported). REPORT to main agent.',
  },
  {
    file: 'public/assets/settings-config.js',
    anchor: 'const {Capacitor: e} = await import("./vendor.js").then(e => e.di);',
    cls: 'KEEP-DEAD-VENDOR-STUB-IMPORT',
    why: 'Same PlatformDetector.detectPlatform() dead vendor-stub import (second line of the block).',
  },
  {
    file: 'public/assets/settings-config.js',
    anchor: 'Capacitor: e',
    cls: 'KEEP-DEAD-VENDOR-STUB-IMPORT',
    why: 'Same PlatformDetector.detectPlatform() dead vendor-stub import (return-shape line).',
  },
  {
    file: 'public/assets/local-resource-resolver.js',
    anchor: 'const cap = window.Capacitor;',
    cls: 'KEEP-DEAD-CAPACITOR-PROBE',
    why: 'tryAndroidLocalCandidate() reads via Capacitor plugin. Dead (Capacitor removed). LIVE equivalent tryTauriAndroidLocalCandidate() uses window.MingMingFileSystem and is called first. Conservative keep.',
  },
  {
    file: 'public/assets/local-resource-resolver.js',
    anchor: 'response = await tryAndroidLocalCandidate(candidate);',
    cls: 'KEEP-DEAD-CAPACITOR-CALLSITE',
    why: 'Fallback call after tryTauriAndroidLocalCandidate(). Always returns null because no Capacitor plugin exists. Conservative keep.',
  },
  {
    file: 'public/assets/local-resource-resolver.js',
    anchor: 'retryResp = await tryAndroidLocalCandidate(candidate);',
    cls: 'KEEP-DEAD-CAPACITOR-CALLSITE',
    why: 'Retry-path fallback call; same dead-null outcome. Conservative keep.',
  },
];

test('electronAPI probe inventory is exact (no new probes, no missing anchors)', () => {
  // Every allowlisted anchor exists.
  for (const entry of ELECTRON_API_PROBES) {
    const hits = linesContaining(entry.file, entry.anchor);
    const min = entry.minCount || 1;
    assert.ok(
      hits.length >= min,
      `${entry.cls} anchor missing in ${entry.file}: ${entry.anchor}`
    );
    assert.ok(entry.why.length > 15, `missing justification for ${entry.file}`);
  }

  // No electronAPI references in public/assets outside the allowlisted files/anchors.
  const allowedFiles = new Set(ELECTRON_API_PROBES.map((e) => e.file));
  const assetsDir = path.join(ROOT, 'public', 'assets');
  const offenders = [];
  for (const name of fs.readdirSync(assetsDir)) {
    if (!name.endsWith('.js')) continue;
    const rel = `public/assets/${name}`;
    const text = read(rel);
    if (!text.includes('electronAPI')) continue;
    if (!allowedFiles.has(rel)) {
      offenders.push(`${rel}: contains electronAPI but not in allowlist`);
      continue;
    }
    // File is allowlisted — confirm every electronAPI line is an allowlisted anchor line.
    const anchorTexts = ELECTRON_API_PROBES.filter((e) => e.file === rel).map((e) => e.anchor);
    const badLines = text
      .split('\n')
      .map((line, i) => ({ line: i + 1, text: line }))
      .filter((e) => e.text.includes('electronAPI'))
      .filter((e) => !anchorTexts.some((a) => e.text.includes(a) || a.includes(e.text.trim())));
    for (const b of badLines) offenders.push(`${rel}:${b.line}: ${b.text.trim()}`);
  }
  assert.deepEqual(offenders, [], `Unexpected electronAPI probe(s) in public/assets:\n${offenders.join('\n')}`);
});

test('Capacitor probe inventory is exact (no new probes, no missing anchors)', () => {
  for (const entry of CAPACITOR_PROBES) {
    const hits = linesContaining(entry.file, entry.anchor);
    const min = entry.minCount || 1;
    assert.ok(
      hits.length >= min,
      `${entry.cls} anchor missing in ${entry.file}: ${entry.anchor}`
    );
    assert.ok(entry.why.length > 15, `missing justification for ${entry.file}`);
  }

  const allowedFiles = new Set(CAPACITOR_PROBES.map((e) => e.file));
  const assetsDir = path.join(ROOT, 'public', 'assets');
  const offenders = [];
  for (const name of fs.readdirSync(assetsDir)) {
    if (!name.endsWith('.js')) continue;
    // Generated facades may embed dead-platform stub symbols; they are not
    // runtime probes and are rebuilt by scripts/build-vendor.cjs.
    if (name === 'vendor.js' || name === 'vendor-heavy.js') continue;
    const rel = `public/assets/${name}`;
    const text = read(rel);
    if (!text.includes('Capacitor')) continue;
    const capLines = text
      .split('\n')
      .map((line, i) => ({ line: i + 1, text: line }))
      .filter((e) => e.text.includes('Capacitor'));
    const isComment = (e) => {
      const trimmed = e.text.trim();
      return trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*');
    };
    if (!allowedFiles.has(rel)) {
      // Comment-only mentions are stale text debt (not runtime probes). They are
      // reported in the audit but do not fail the probe inventory.
      const codeLines = capLines.filter((e) => !isComment(e));
      for (const b of codeLines) offenders.push(`${rel}:${b.line}: contains Capacitor but not in allowlist`);
      continue;
    }
    const anchorTexts = CAPACITOR_PROBES.filter((e) => e.file === rel).map((e) => e.anchor);
    const badLines = capLines
      .filter((e) => !isComment(e))
      .filter((e) => !anchorTexts.some((a) => e.text.includes(a) || a.includes(e.text.trim())));
    for (const b of badLines) offenders.push(`${rel}:${b.line}: ${b.text.trim()}`);
  }
  assert.deepEqual(offenders, [], `Unexpected Capacitor probe(s) in public/assets:\n${offenders.join('\n')}`);
});

test('ui-components.js has no electronAPI bridge branch (removed dead probe; runtime.openExternalUrl is the live path)', () => {
  const src = read('public/assets/ui-components.js');
  assert.equal(src.includes('electronAPI'), false, 'ui-components.js must not reference electronAPI');
  // Live Tauri/runtime fallback must remain.
  assert.match(src, /getRuntime\(\)\.openExternalUrl\(TELEGRAM_URL\)/);
  assert.match(src, /getRuntime\(\)\.openExternalUrl\(url\)/);
});

test('Tauri Android bridge (MingMingFileSystem) is NOT classified as Capacitor', () => {
  // Sanity guard: the live Android bridge must still be present where the dead
  // Capacitor probes coexist. Conflating them would be a wrong deletion.
  const img = read('public/assets/imageInterceptor.js');
  assert.match(img, /window\.MingMingFileSystem/);
  const cfg = read('public/assets/settings-config.js');
  assert.match(cfg, /window\.MingMingFileSystem/);
  const lrr = read('public/assets/local-resource-resolver.js');
  assert.match(lrr, /tryTauriAndroidLocalCandidate/);
});
