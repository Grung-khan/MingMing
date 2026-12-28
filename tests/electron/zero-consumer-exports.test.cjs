const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const ASSETS = path.join(ROOT, 'public', 'assets');
const SELF = path.relative(ROOT, __filename).replace(/\\/g, '/');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function walk(dir, out = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === '.git' || ent.name === 'node_modules' || ent.name === 'target' || ent.name === 'dist' || ent.name === 'build' || ent.name === 'graphify-out') continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

function isGenerated(rel) {
  const base = path.basename(rel);
  if (base === 'vendor.js' || base === 'vendor-heavy.js') return true;
  if (/^chunk-vendor.*\.js$/.test(base)) return true;
  if (rel.startsWith('public/wasm/')) return true;
  return false;
}

function refs(name) {
  const re = new RegExp('\\b' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b');
  const hits = [];
  for (const full of walk(ROOT)) {
    const rel = path.relative(ROOT, full).replace(/\\/g, '/');
    if (rel === SELF) continue;
    if (isGenerated(rel)) continue;
    if (!/\.(js|cjs|mjs|ts|html|json|yml|yaml)$/.test(rel)) continue;
    let text;
    try { text = fs.readFileSync(full, 'utf8'); } catch { continue; }
    if (re.test(text)) hits.push(rel);
  }
  return hits.sort();
}

// Each entry: export name removed from a module. The name must not appear as an
// exported symbol in that module, and must have zero repo-wide references
// (excluding this test and generated vendor/chunks).
const REMOVED_EXPORTS = [
  { file: 'public/assets/version-utils.js', name: 'parseVersion' },
  { file: 'public/assets/update-service.js', name: 'RELEASE_API' },
  { file: 'public/assets/user-data-repository.js', name: 'initUserDataRepository' },
  { file: 'public/assets/reader-profile.js', name: 'ROLE_CLASS' },
  { file: 'public/assets/content-fonts.js', name: 'applyContentFont' },
  { file: 'public/assets/app-themes.js', name: 'getAppTheme' },
  { file: 'public/assets/app-themes.js', name: 'normalizeAppTheme' },
];

test('removed zero-consumer exports are absent from their source modules', () => {
  for (const { file, name } of REMOVED_EXPORTS) {
    const src = read(file);
    const exportRe = new RegExp('export\\s*\\{[^}]*\\b' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b[^}]*\\}');
    assert.doesNotMatch(src, exportRe, `${file} still exports ${name}`);
    // Also no "export ... name" direct form
    const directRe = new RegExp('export\\s+(?:async\\s+)?(?:function|const|let|var|class)\\s+' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b');
    assert.doesNotMatch(src, directRe, `${file} still directly exports ${name}`);
  }
});

test('removed zero-consumer export names have no references outside their defining module', () => {
  for (const { name, file } of REMOVED_EXPORTS) {
    const hits = refs(name).filter(h => h !== file);
    assert.deepEqual(hits, [], `${name} (removed from ${file}) still referenced outside ${file}: ${hits.join(', ')}`);
  }
});

test('files that kept internal use still define the symbol locally', () => {
  // These symbols were un-exported but remain used inside their defining module.
  const stillInternal = [
    { file: 'public/assets/version-utils.js', name: 'parseVersion' },
    { file: 'public/assets/update-service.js', name: 'RELEASE_API' },
    { file: 'public/assets/user-data-repository.js', name: 'initUserDataRepository' },
    { file: 'public/assets/content-fonts.js', name: 'applyContentFont' },
    { file: 'public/assets/app-themes.js', name: 'getAppTheme' },
  ];
  for (const { file, name } of stillInternal) {
    const src = read(file);
    const defRe = new RegExp('\\b(?:function|const|let|var)\\s+' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b');
    assert.match(src, defRe, `${file} should still define ${name} for internal use`);
  }
});
