const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const sourceDir = path.join(root, 'public');
const stagingDir = path.join(root, 'build', 'staging', 'tauri-web');

// Files and directories to copy - only those that actually exist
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

function getExistingFiles(baseDir, files) {
  const existing = [];
  for (const item of files) {
    const fullPath = path.join(baseDir, item);
    if (fs.existsSync(fullPath)) {
      existing.push(item);
    }
  }
  return existing;
}

async function prepareTauriBuild() {
  console.log('Preparing Tauri build staging directory...');

  // Rebuild the vendor facade from package.json deps (public/assets/vendor.js
  // is gitignored and regenerated, never hand-edited).
  require(path.join(root, 'scripts', 'build-vendor.cjs'));
  console.log('  Rebuilt vendor.js facade');

  // Clean and recreate staging directory
  if (fs.existsSync(stagingDir)) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
  fs.mkdirSync(stagingDir, { recursive: true });

  // Copy existing files
  const existingFiles = getExistingFiles(sourceDir, FILES_TO_COPY);

  for (const item of existingFiles) {
    const srcPath = path.join(sourceDir, item);
    const dstPath = path.join(stagingDir, item);

    if (fs.existsSync(srcPath)) {
      if (fs.statSync(srcPath).isDirectory()) {
        copyDir(srcPath, dstPath);
        console.log(`  Copied directory: ${item}`);
      } else {
        fs.mkdirSync(path.dirname(dstPath), { recursive: true });
        fs.copyFileSync(srcPath, dstPath);
        console.log(`  Copied: ${item}`);
      }
    }
  }

  // Inject version with platform suffix into staging index.html
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const targetTriple = (process.env.TAURI_ENV_TARGET_TRIPLE || process.env.TAURI_ENV_PLATFORM || process.platform).toLowerCase();
  let platformSuffix;
  if (targetTriple.includes('android')) {
    platformSuffix = 'android';
  } else if (targetTriple.includes('windows')) {
    platformSuffix = 'win';
  } else if (targetTriple.includes('darwin') || targetTriple.includes('macos') || targetTriple.includes('apple')) {
    platformSuffix = 'mac';
  } else if (targetTriple.includes('ios')) {
    platformSuffix = 'ios';
  } else {
    platformSuffix = 'linux';
  }
  const displayVersion = `${pkg.version}-${platformSuffix}`;
  const stagingIndex = path.join(stagingDir, 'index.html');
  if (fs.existsSync(stagingIndex)) {
    let html = fs.readFileSync(stagingIndex, 'utf8');
    html = html.replace('<!--APP_VERSION-->', `<script>window.__APP_VERSION__ = ${JSON.stringify(displayVersion)};</script>`);
    fs.writeFileSync(stagingIndex, html, 'utf8');
    console.log(`  Injected v${displayVersion} into index.html`);
  }

  // Minify JS assets in staging
  console.log('[tauri-prep] Minifying JS assets...');
  const { minifyForRelease } = require(path.join(root, 'scripts', 'minify-for-release.cjs'));
  await minifyForRelease([path.join(stagingDir, 'assets')]);

  console.log(`Tauri staging ready at: ${stagingDir}`);
  console.log(`Size: ${getDirSize(stagingDir)}MB`);
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  const entries = fs.readdirSync(src, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);

    if (entry.isDirectory()) {
      copyDir(srcPath, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function getDirSize(dir) {
  let total = 0;
  if (fs.existsSync(dir)) {
    const files = fs.readdirSync(dir);
    for (const file of files) {
      const filePath = path.join(dir, file);
      const stat = fs.statSync(filePath);
      if (stat.isFile()) total += stat.size;
      else total += getDirSize(filePath);
    }
  }
  return total > 0 ? (total / 1024 / 1024).toFixed(2) : '0.00';
}

prepareTauriBuild().catch(err => {
  console.error('Failed to prepare Tauri build:', err);
  process.exit(1);
});