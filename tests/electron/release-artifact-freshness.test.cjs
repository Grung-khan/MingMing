// release-artifact-freshness.test.cjs - a release must never publish a
// binary that was built before the code it claims to contain.
//
// This is not hypothetical. The published v0.13.5 Android APK was built
// 33 minutes BEFORE the import fix it was supposed to carry. A second,
// correct build was made minutes later and staged into dist-electron/, but
// the staging step SKIPPED the copy because the destination already existed
// - so the release published the older file. On Android the bank importer
// kept underscores and runs of dashes while the renderer collapsed them, so
// every bank whose name was not already canonical ("KMU___final__year",
// "KMU---final---year") was written to a folder the app then asked for by a
// different name: "content db not found". Linux was unaffected because its
// artifacts happened to be rebuilt after the fix.
//
// Two rules are pinned here:
//   1. staging always refreshes the copy from the current build, and
//   2. the release refuses to publish an artifact older than the app source.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function read(relativePath) {
  return fs.readFileSync(path.join(process.cwd(), relativePath), 'utf8');
}

test('staging always refreshes the copy from the current build', () => {
  const src = read('scripts/create-release.cjs');

  assert.doesNotMatch(
    src,
    /if\s*\(\s*!fs\.existsSync\(dest\)\s*\)/,
    'staging must not skip the copy when the destination exists - that is how a stale artifact reached the v0.13.5 release'
  );
  assert.doesNotMatch(
    src,
    /Already staged/,
    'the "Already staged" branch is where the stale copy was kept'
  );
  assert.match(
    src,
    /fs\.copyFileSync\(src,\s*dest\)/,
    'staging must copy the current build over the staged file'
  );
});

test('the release refuses to publish an artifact older than the app source', () => {
  const src = read('scripts/create-release.cjs');

  assert.match(
    src,
    /function assertArtifactsAreFresh/,
    'the release must check that artifacts are newer than the source'
  );
  assert.match(
    src,
    /assertArtifactsAreFresh\(\)/,
    'the freshness check must actually run before publishing'
  );
  assert.match(
    src,
    /process\.exit\(1\)/,
    'a stale artifact must stop the release, not warn and continue'
  );
});

test('the freshness check reads the build output, not the staged copy', () => {
  const src = read('scripts/create-release.cjs');

  // Staging copies the file, and a copy gets the CURRENT mtime - so checking
  // the staged copy can never fail. The check has to look at the build
  // output in target/ that the copy was made from.
  assert.match(
    src,
    /stagedSources\.push\(\{\s*dest,\s*src\s*\}\)/,
    'staging must remember the source path of every artifact it copies'
  );
  assert.match(
    src,
    /fs\.statSync\(src\)\.mtimeMs\s*<\s*newest/,
    'the staleness comparison must use the SOURCE path, not the staged copy'
  );
  assert.doesNotMatch(
    src,
    /fs\.statSync\(dest\)\.mtimeMs\s*<\s*newest/,
    'comparing the staged copy is useless - copying gives it the current mtime'
  );
});

test('the freshness check covers the source that goes into the binary', () => {
  const src = read('scripts/create-release.cjs');

  for (const p of ['src-tauri/src', 'src-tauri/Cargo.toml', 'public']) {
    assert.ok(
      src.includes(`'${p}'`),
      `the freshness check must watch ${p} - a change there changes the binary`
    );
  }
  assert.match(
    src,
    /git ls-files/,
    'the freshness check must only consider tracked files - generated ones (vendor.js) are rewritten by every build'
  );
});

test('releases publish to the code repo primarily, mirror best-effort', () => {
  const src = read('scripts/create-release.cjs');
  const upd = read('public/assets/update-service.js');

  assert.match(src, /PRIMARY_RELEASE_REPO = 'Grung-khan\/MingMing'/, 'primary release target must be the code repo');
  assert.match(src, /MIRROR_RELEASE_REPO = 'Grung-khan\/MingMing-releases'/, 'the distribution repo stays as mirror');
  assert.match(src, /function publishToRepo\(/, 'publishing must be per-repo so one failure cannot sink the other');
  assert.match(src, /if \(!ok && i > 0\)/, 'mirror failure must warn and continue, not fail the release');
  assert.match(src, /if \(primaryFailed\)[\s\S]*?process\.exit\(1\)/, 'only a primary failure may fail the release');
  assert.match(src, /process\.env\.GITHUB_TOKEN \|\| process\.env\.GH_TOKEN/, 'primary publish must prefer the built-in GITHUB_TOKEN (the PAT is scoped to the distribution repos and 403s here)');

  // The update lookup itself is primary-only: a single code-repo URL, no mirror fallback.
  assert.match(upd, /"https:\/\/api\.github\.com\/repos\/Grung-khan\/MingMing\/releases\/latest"/, 'update lookup must use the code-repo latest URL');
  assert.equal((upd.match(/api\.github\.com\/repos\/Grung-khan\//g) || []).length, 1, 'update lookup must have exactly one release endpoint');
  assert.doesNotMatch(upd, /MingMing-releases/, 'update lookup must not fall back to the distribution repo');
});

test('an existing release is updated, not skipped', () => {
  const src = read('scripts/create-release.cjs');

  assert.match(
    src,
    /gh release upload/,
    're-running the release for an existing tag must replace the stale assets'
  );
  assert.match(
    src,
    /--clobber/,
    'the uploaded assets must overwrite the existing ones'
  );
});
