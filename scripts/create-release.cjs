#!/usr/bin/env node
'use strict';

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
// Primary target is the code repo itself; MingMing-releases is a best-effort
// mirror (it may be unavailable — e.g. DMCA-blocked — without failing the
// release). Override with a comma-separated MM_RELEASE_REPO list.
const PRIMARY_RELEASE_REPO = 'Grung-khan/MingMing';
const MIRROR_RELEASE_REPO = 'Grung-khan/MingMing-releases';
const RELEASE_REPOS = process.env.MM_RELEASE_REPO
  ? process.env.MM_RELEASE_REPO.split(',').map(s => s.trim()).filter(Boolean)
  : [PRIMARY_RELEASE_REPO, MIRROR_RELEASE_REPO];
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version;
const tag = `v${version}`;

// --- Build staging dir for renamed artifacts ---
const distDir = path.join(ROOT, 'dist-electron');
if (!fs.existsSync(distDir)) fs.mkdirSync(distDir, { recursive: true });

// Helper: copy and rename a file, returns destination path or null.
//
// The copy is ALWAYS refreshed from the source. It used to be skipped when the
// destination already existed, and that shipped a release that did not
// contain the code it was supposed to: the v0.13.5 Android APK was built
// 33 minutes before the fix it was meant to carry, then a second, correct
// build was staged into `dist-electron/` - but the stale copy was kept
// because the destination existed, and the release published the stale file.
// A staging directory that keeps the older of two builds is a trap, so the
// newest build always wins.
//
// Returns the staged path, and records the SOURCE path: the freshness check
// below has to look at the build output, not at the copy - copying gives
// the staged file a fresh mtime, which would hide a stale build.
const stagedSources = [];

function stageArtifact(src, destName) {
  if (!fs.existsSync(src)) return null;
  const dest = path.join(distDir, destName);
  const wasStale = fs.existsSync(dest) && !sameBytes(src, dest);
  fs.copyFileSync(src, dest);
  stagedSources.push({ dest, src });
  console.log(wasStale ? `  Staged: ${destName} (replaced a stale copy)` : `  Staged: ${destName}`);
  return dest;
}

// True when two files have identical contents.
function sameBytes(a, b) {
  const sa = fs.statSync(a);
  const sb = fs.statSync(b);
  if (sa.size !== sb.size) return false;
  const ba = fs.readFileSync(a);
  const bb = fs.readFileSync(b);
  return ba.equals(bb);
}

// The release must not ship a binary that was built before the code it
// claims to contain. Every artifact has to be newer than the newest change
// to the sources that go into it, otherwise the release is publishing a
// build of older code - which is exactly how the v0.13.5 Android APK ended
// up without the import fix.
const APP_SOURCE_PATHS = [
  'src-tauri/src',
  'src-tauri/Cargo.toml',
  'src-tauri/Cargo.lock',
  'src-tauri/tauri.conf.json',
  'src-tauri/build.rs',
  'src-tauri/vendor',
  'src-tauri/gen/android/app/src',
  'public',
];

// Newest mtime over the tracked files that make up the app.
function newestAppSourceMtime() {
  let files;
  try {
    files = execSync(`git ls-files -- ${APP_SOURCE_PATHS.join(' ')}`, { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] })
      .toString().trim().split('\n').filter(Boolean);
  } catch (_) {
    return null;
  }
  let newest = 0;
  for (const rel of files) {
    try {
      const m = fs.statSync(path.join(ROOT, rel)).mtimeMs;
      if (m > newest) newest = m;
    } catch (_) {}
  }
  return newest ? newest : null;
}

// Fail the release when an artifact predates the source it was built from.
//
// The BUILD OUTPUT is checked, not the staged copy: staging copies the file
// and a copy gets the current mtime, which would hide a stale build. This is
// the check that would have caught the v0.13.5 Android APK, which was built
// 33 minutes before the import fix it was supposed to carry.
function assertArtifactsAreFresh() {
  const newest = newestAppSourceMtime();
  if (!newest) return;
  const stale = stagedSources.filter(({ src }) => {
    try {
      return fs.statSync(src).mtimeMs < newest;
    } catch (_) {
      return false;
    }
  });
  if (!stale.length) return;
  console.error('\nRefusing to publish: these artifacts are older than the app source:');
  for (const { src } of stale) {
    console.error(`  ${path.basename(src)}  (built ${fs.statSync(src).mtime.toISOString()})`);
    console.error(`      ${path.relative(ROOT, src)}`);
  }
  console.error(`\nApp source was last changed ${new Date(newest).toISOString()}.`);
  console.error('Rebuild the artifacts (npm run tauri:build:linux / :win / :android:build) and run this again.');
  process.exit(1);
}

// --- 1. Tauri Windows EXE ---
const tauriWinSrc = path.join(ROOT, 'src-tauri', 'target', 'x86_64-pc-windows-msvc', 'release', 'bundle', 'nsis', `MingMing_${version}_x64-setup.exe`);
const tauriWin = stageArtifact(tauriWinSrc, `MingMing_${version}_x64-setup.exe`);

// --- 2. Tauri Android APK ---
const tauriApkSrc = path.join(ROOT, 'src-tauri', 'gen', 'android', 'app', 'build', 'outputs', 'apk', 'universal', 'release', 'app-universal-release.apk');
const tauriApk = stageArtifact(tauriApkSrc, `MingMing-${version}.apk`);

// --- 3. Linux DEB ---
const tauriDebSrc = path.join(ROOT, 'src-tauri', 'target', 'release', 'bundle', 'deb', `MingMing_${version}_amd64.deb`);
const tauriDeb = stageArtifact(tauriDebSrc, `MingMing_${version}_amd64.deb`);

// --- 4. Linux RPM ---
const tauriRpmSrc = path.join(ROOT, 'src-tauri', 'target', 'release', 'bundle', 'rpm', `MingMing-${version}-1.x86_64.rpm`);
const tauriRpm = stageArtifact(tauriRpmSrc, `MingMing-${version}-1.x86_64.rpm`);

// --- 5. Linux DEB (arm64) ---
// Built by the linux-arm64 job and downloaded into the aarch64 target dir.
const tauriDebArmSrc = path.join(ROOT, 'src-tauri', 'target', 'aarch64-unknown-linux-gnu', 'release', 'bundle', 'deb', `MingMing_${version}_arm64.deb`);
const tauriDebArm = stageArtifact(tauriDebArmSrc, `MingMing_${version}_arm64.deb`);

// --- 6. Linux RPM (arm64) ---
const tauriRpmArmSrc = path.join(ROOT, 'src-tauri', 'target', 'aarch64-unknown-linux-gnu', 'release', 'bundle', 'rpm', `MingMing-${version}-1.aarch64.rpm`);
const tauriRpmArm = stageArtifact(tauriRpmArmSrc, `MingMing-${version}-1.aarch64.rpm`);

// --- Check we have at least something ---
const artifacts = [tauriWin, tauriApk, tauriDeb, tauriRpm, tauriDebArm, tauriRpmArm].filter(Boolean);
if (artifacts.length === 0) {
  console.error('No build artifacts found.');
  console.error('Expected:');
  console.error(`  Windows: src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/MingMing_${version}_x64-setup.exe`);
  console.error(`  Android: src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk`);
  console.error(`  Linux DEB: src-tauri/target/release/bundle/deb/MingMing_${version}_amd64.deb`);
  console.error(`  Linux RPM: src-tauri/target/release/bundle/rpm/MingMing-${version}-1.x86_64.rpm`);
  console.error(`  Linux DEB (arm64, optional): src-tauri/target/aarch64-unknown-linux-gnu/release/bundle/deb/MingMing_${version}_arm64.deb`);
  console.error(`  Linux RPM (arm64, optional): src-tauri/target/aarch64-unknown-linux-gnu/release/bundle/rpm/MingMing-${version}-1.aarch64.rpm`);
  process.exit(1);
}

// --- Nothing may ship that predates the source it was built from ---
assertArtifactsAreFresh();

// --- Tag on code repo ---
let tagExists = false;
try {
  execSync(`git rev-parse ${tag}`, { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
  tagExists = true;
} catch (_) {}

if (!tagExists) {
  console.log(`Creating tag ${tag} on code repo...`);
  execSync(`git tag ${tag}`, { cwd: ROOT, stdio: 'inherit' });
  execSync(`git push origin ${tag}`, { cwd: ROOT, stdio: 'inherit' });
} else {
  console.log(`Tag ${tag} already exists on code repo.`);
}

// --- Release notes: extract this version's section from CHANGELOG.md ---
function changelogSection(ver) {
  try {
    const txt = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
    const re = new RegExp(
      `## \\[${ver.replace(/\./g, '\\.')}\\][^\\n]*\\n([\\s\\S]*?)(?=\\n## \\[|$)`
    );
    const m = txt.match(re);
    return m ? `MingMing v${ver}\n\n${m[1].trim()}\n` : null;
  } catch (_) {
    return null;
  }
}

// --- Create GitHub Release ---
const title = `MingMing ${tag}`;
const notes = changelogSection(version) || `Release ${tag}`;
const notesPath = path.join(distDir, `release-notes-${tag}.md`);
fs.writeFileSync(notesPath, notes);
const assetArgs = artifacts.map(a => `"${a}"`).join(' ');

console.log(`\nCreating GitHub Release ${tag} on: ${RELEASE_REPOS.join(', ')}`);
console.log(`Assets:`);
artifacts.forEach(a => console.log(`  ${path.basename(a)}`));
console.log('');

// Publish to one repo. Returns true on success. A mirror repo needs the tag
// pushed first (gh would otherwise anchor the release at its default branch),
// so push it best-effort; a blocked mirror fails there and is skipped by the
// caller instead of failing the whole release.
function publishToRepo(repo, isPrimary) {
  // The primary repo is this repo, so its built-in GITHUB_TOKEN (contents:
  // write) works there; the mirror is another repo and needs the PAT in
  // GH_TOKEN. A PAT scoped to the distribution repos gets a 403 on this
  // repo ("Resource not accessible by personal access token"), hence the
  // per-repo token pick. Locally both env vars are usually unset and gh
  // falls back to its stored credentials.
  const token = isPrimary
    ? (process.env.GITHUB_TOKEN || process.env.GH_TOKEN)
    : (process.env.GH_TOKEN || process.env.GITHUB_TOKEN);
  const ghEnv = token ? { ...process.env, GH_TOKEN: token, GITHUB_TOKEN: token } : process.env;
  if (!isPrimary) {
    const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
    const url = token
      ? `https://x-access-token:${token}@github.com/${repo}.git`
      : `https://github.com/${repo}.git`;
    try {
      execSync(`git push "${url}" ${tag}`, { cwd: ROOT, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (_) {
      console.error(`Warning: could not push tag ${tag} to ${repo} (mirror unavailable?).`);
      return false;
    }
  }

  let releaseExists = false;
  try {
    execSync(`gh release view ${tag} --repo ${repo}`, { cwd: ROOT, env: ghEnv, stdio: ['pipe', 'pipe', 'pipe'] });
    releaseExists = true;
  } catch (_) {}

  try {
    if (releaseExists) {
      // The release exists but its assets may be stale - replace them. This is
      // how a bad release gets fixed: re-upload the correct binaries over the
      // wrong ones instead of publishing a new version nobody needs.
      console.log(`Release ${tag} already exists on ${repo} - replacing its assets.\n`);
      execSync(`gh release upload ${tag} ${assetArgs} --repo ${repo} --clobber`, { cwd: ROOT, env: ghEnv, stdio: 'inherit' });
      execSync(`gh release edit ${tag} --repo ${repo} --title "${title}" --notes-file "${notesPath}"`, { cwd: ROOT, env: ghEnv, stdio: 'inherit' });
      console.log(`\nRelease updated: https://github.com/${repo}/releases/tag/${tag}`);
    } else {
      const cmd = `gh release create ${tag} ${assetArgs} --repo ${repo} --title "${title}" --notes-file "${notesPath}"`;
      execSync(cmd, { cwd: ROOT, env: ghEnv, stdio: 'inherit' });
      console.log(`\nRelease created: https://github.com/${repo}/releases/tag/${tag}`);
    }
    return true;
  } catch (e) {
    console.error(`Failed to publish release on ${repo}.`);
    return false;
  }
}

let primaryFailed = false;
for (let i = 0; i < RELEASE_REPOS.length; i++) {
  const ok = publishToRepo(RELEASE_REPOS[i], i === 0);
  if (!ok && i === 0) primaryFailed = true;
  if (!ok && i > 0) console.error(`Warning: mirror ${RELEASE_REPOS[i]} skipped (best-effort).`);
}
if (primaryFailed) {
  console.error('Failed to create release on the primary repo.');
  process.exit(1);
}
