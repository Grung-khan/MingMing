#!/usr/bin/env node
// Assert the Tauri staging tree (build/staging/tauri-web) is complete and
// uncorrupted. Run after `node scripts/prepare-tauri-build.cjs`.
//
// Path formula matches scripts/prepare-tauri-build.cjs (sourceDir/stagingDir).
// Do not diverge from prepare-tauri-build.cjs.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const sourceDir = path.join(root, 'public');
// Default matches prepare-tauri-build.cjs constant. Optional arg allows fixture tests.
const stagingDir = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(root, 'build', 'staging', 'tauri-web');

// Same list prepare-tauri-build.cjs copies (kept in sync by this assertion).
const FILES_TO_COPY = [
  'assets',
  'fonts',
  'icons',
  'images',
  'index.html',
  'manifest.json',
  'icon.png',
  'icon.ico',
  'manifest.webmanifest'
];

function fail(errors, msg) {
  errors.push(msg);
}

function listFilesRecursive(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFilesRecursive(full));
    else out.push(full);
  }
  return out;
}

function main() {
  const errors = [];
  const checks = [];

  if (!fs.existsSync(stagingDir)) {
    console.error(`[staging-check] FAIL: staging dir missing: ${stagingDir}`);
    process.exit(1);
  }
  checks.push('staging dir exists');

  // index.html present with version marker REPLACED.
  const stagingIndex = path.join(stagingDir, 'index.html');
  if (!fs.existsSync(stagingIndex)) {
    fail(errors, 'index.html missing from staging');
  } else {
    const html = fs.readFileSync(stagingIndex, 'utf8');
    if (html.includes('<!--APP_VERSION-->')) {
      fail(errors, 'index.html still contains <!--APP_VERSION--> placeholder (version not injected)');
    } else {
      checks.push('index.html version marker replaced');
    }
    if (!html.includes('window.__APP_VERSION__')) {
      fail(errors, 'index.html missing window.__APP_VERSION__ injection');
    } else {
      checks.push('index.html contains __APP_VERSION__');
    }
  }

  // Critical assets present.
  for (const rel of ['assets/index.js', 'assets/vendor.js']) {
    const p = path.join(stagingDir, rel);
    if (!fs.existsSync(p)) fail(errors, `${rel} missing from staging`);
    else checks.push(`${rel} present`);
  }

  // vendor.js must be byte-identical to source (minifier must skip the facade;
  // Terser corrupts esbuild export interop). This is the corruption tripwire.
  const srcVendor = path.join(sourceDir, 'assets', 'vendor.js');
  const stgVendor = path.join(stagingDir, 'assets', 'vendor.js');
  if (fs.existsSync(srcVendor) && fs.existsSync(stgVendor)) {
    const srcBuf = fs.readFileSync(srcVendor);
    const stgBuf = fs.readFileSync(stgVendor);
    if (!srcBuf.equals(stgBuf)) {
      fail(errors, `assets/vendor.js differs from source (${srcBuf.length} bytes src vs ${stgBuf.length} bytes staged) — minifier corruption?`);
    } else {
      checks.push(`assets/vendor.js byte-identical to source (${srcBuf.length} bytes)`);
    }
  } else if (!fs.existsSync(srcVendor)) {
    fail(errors, 'public/assets/vendor.js missing (run build-vendor first)');
  }

  // Every chunk-*.js in public/assets exists in staging/assets.
  const srcAssets = path.join(sourceDir, 'assets');
  const stgAssets = path.join(stagingDir, 'assets');
  const srcChunks = fs.existsSync(srcAssets)
    ? fs.readdirSync(srcAssets).filter((n) => /^chunk-.*\.js$/.test(n)).sort()
    : [];
  let missingChunks = 0;
  for (const name of srcChunks) {
    if (!fs.existsSync(path.join(stgAssets, name))) {
      fail(errors, `chunk missing from staging: assets/${name}`);
      missingChunks++;
    }
  }
  checks.push(`chunk-*.js present (${srcChunks.length - missingChunks}/${srcChunks.length})`);

  // Every FILES_TO_COPY item that exists in source must exist in staging.
  for (const item of FILES_TO_COPY) {
    const srcPath = path.join(sourceDir, item);
    if (!fs.existsSync(srcPath)) continue; // not present in source; prepare skips it
    const stgPath = path.join(stagingDir, item);
    if (!fs.existsSync(stgPath)) {
      fail(errors, `copied item missing from staging: ${item}`);
    } else {
      checks.push(`present: ${item}`);
    }
  }

  // Native Tauri staging must not copy web WASM payload (AGENTS.md).
  // prepare-tauri-build.cjs does not copy wasm/ or sql-wasm/ (not in FILES_TO_COPY).
  // Assert absent so a future copy-all regression is caught.
  for (const forbidden of ['wasm', 'sql-wasm']) {
    const p = path.join(stagingDir, forbidden);
    if (fs.existsSync(p)) {
      fail(errors, `${forbidden}/ must not be copied into Tauri staging (native builds ship no WASM payload)`);
    } else {
      checks.push(`absent (ok): ${forbidden}/`);
    }
  }

  // Sanity: staging assets contains a non-trivial number of JS files.
  const stagedJs = listFilesRecursive(stgAssets).filter((f) => f.endsWith('.js'));
  if (stagedJs.length < 10) {
    fail(errors, `staging assets/js suspiciously small (${stagedJs.length} files)`);
  } else {
    checks.push(`staged assets JS files: ${stagedJs.length}`);
  }

  if (errors.length) {
    console.error(`[staging-check] FAILED (${errors.length} error(s), ${checks.length} checks passed)`);
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  console.log(`[staging-check] OK (${checks.length} checks passed)`);
  for (const c of checks) console.log(`  ✓ ${c}`);
}

main();
