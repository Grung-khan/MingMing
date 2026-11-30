const { minify } = require('terser');
const fs = require('fs');
const path = require('path');

async function minifyForRelease(dirs) {
  const pkgPath = path.join(__dirname, '..', 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const suffix = process.env.MM_BUILD_SUFFIX || '';
  const version = suffix ? `${pkg.version || '0.0.0'}-${suffix}` : (pkg.version || '0.0.0');

  const files = [];
  for (const dir of dirs) {
    collectFiles(dir, files);
    // Inject version into index.html in this directory
    injectVersion(dir, version);
  }
  const skipped = [];
  for (const file of files) {
    if (isPreMinifiedArtifact(file)) {
      skipped.push(file);
      continue;
    }
    const input = fs.readFileSync(file, 'utf8');
    const result = await minify(input, {
      compress: { passes: 2, drop_console: false },
      mangle: true,
      output: { comments: false }
    });
    if (result.code) {
      fs.writeFileSync(file, result.code, 'utf8');
    } else if (result.error) {
      throw new Error(`Minification failed for ${file}: ${result.error.message}`);
    }
  }
  if (skipped.length) {
    console.log(`[minify-for-release] Skipped ${skipped.length} pre-minified artifacts (Terser corrupts esbuild/emscripten export interop):`);
    for (const f of skipped) console.log(`  - ${path.relative(path.join(__dirname, '..', 'build'), f)}`);
  }
}

function isPreMinifiedArtifact(file) {
  const base = path.basename(file);
  const normalized = file.split(path.sep).join('/');
  if (base === 'vendor.js') return true;
  return false;
}

function injectVersion(dir, version) {
  const htmlPath = path.join(dir, 'index.html');
  if (!fs.existsSync(htmlPath)) return;
  let html = fs.readFileSync(htmlPath, 'utf8');
  const placeholder = '<!--APP_VERSION-->';
  if (!html.includes(placeholder)) return;
  html = html.replace(placeholder, `<script>window.__APP_VERSION__ = ${JSON.stringify(version)};</script>`);
  fs.writeFileSync(htmlPath, html, 'utf8');
}

function collectFiles(dir, accumulator) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(fullPath, accumulator);
    } else if (/\.(js|cjs)$/i.test(entry.name)) {
      accumulator.push(fullPath);
    }
  }
}

if (require.main === module) {
  const dirs = process.argv.slice(2);
  if (dirs.length === 0) {
    console.error('Usage: node scripts/minify-for-release.cjs <dir1> [dir2 ...]');
    process.exit(1);
  }
  minifyForRelease(dirs).catch(err => {
    console.error('Minification failed:', err);
    process.exit(1);
  });
}

module.exports = { minifyForRelease };
