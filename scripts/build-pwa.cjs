#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const { minify } = require('terser');
const { Jimp } = require('jimp');
const { generateSW } = require('workbox-build');

process.env.MM_BUILD_SUFFIX = process.env.MM_BUILD_SUFFIX || 'pwa';
const SRC = path.join(__dirname, '..', 'public');
const DEST = path.join(__dirname, '..', 'dist', 'pwa');
const PWA_ICON_SIZES = [72, 96, 128, 192, 256, 512];
const MANIFEST_ICON_SIZES = [96, 128, 192, 256, 512];

const DEVTOOLS_DETECTION_SOURCE = `(function(){
  if(location.search.includes('inspect')||location.hash.includes('inspect'))return;
  document.addEventListener('contextmenu',function(e){e.preventDefault()});
  document.addEventListener('keydown',function(e){
    if(e.key==='F12'||(e.ctrlKey&&e.shiftKey&&['I','J','C'].includes(e.key.toUpperCase()))||(e.ctrlKey&&e.key==='U')){
      e.preventDefault();return false
    }
  });
  var dc=(function(){}.constructor('debugger'));
  setInterval(function(){dc()},500);
  function detect(){
    var t=performance.now();dc();
    if(performance.now()-t>100)window.location.replace('about:blank')
  }
  function checkSize(){
    var w=window.outerWidth-window.innerWidth,h=window.outerHeight-window.innerHeight;
    if(w>160&&h>160)window.location.replace('about:blank')
  }
  setInterval(checkSize,1000);
  setInterval(detect,2000);
})();`;

async function main() {
  if (fs.existsSync(DEST)) {
    fs.rmSync(DEST, { recursive: true });
  }
  fs.mkdirSync(DEST, { recursive: true });

  copyDir(SRC, DEST, (rel) => rel.startsWith('local-databases' + path.sep));

  // Inject app version into index.html
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const suffix = process.env.MM_BUILD_SUFFIX || '';
  const displayVersion = suffix ? `${pkg.version}-${suffix}` : pkg.version;
  const indexPath = path.join(DEST, 'index.html');
  if (fs.existsSync(indexPath)) {
    let html = fs.readFileSync(indexPath, 'utf8');
    html = html.replace('<!--APP_VERSION-->', `<script>window.__APP_VERSION__ = ${JSON.stringify(displayVersion)};</script>`);
    // PWA-only devtools guard (was previously prepended to assets/patch.js)
    html = html.replace('</head>', `<script>${DEVTOOLS_DETECTION_SOURCE}</script></head>`);
    fs.writeFileSync(indexPath, html, 'utf8');
    console.log('[VERSION] Injected v' + displayVersion + ' into index.html');
  }

  // Version manifest for voluntary web update checks. The app fetches this
  // (cache-busted) and offers a reload when the deployed version is newer.
  fs.writeFileSync(path.join(DEST, 'version.json'), JSON.stringify({
    version: displayVersion,
    coreVersion: pkg.version,
    builtAt: new Date().toISOString(),
  }, null, 2));

  // Minify all JS files in the build output
  const jsFiles = [];
  collectJsFiles(DEST, jsFiles);

  const skipped = [];
  for (const filePath of jsFiles) {
    if (isPreMinifiedArtifact(filePath)) {
      skipped.push(filePath);
      continue;
    }
    let content = fs.readFileSync(filePath, 'utf8');
    const relPath = path.relative(DEST, filePath);

    const originalLength = content.length;
    const result = await minify(content, {
      compress: { passes: 2, drop_console: false },
      mangle: true,
      output: { comments: false },
    });
    if (result.code) {
      fs.writeFileSync(filePath, result.code, 'utf8');
      console.log('[MINIFY] ' + relPath + ' (' + originalLength + ' -> ' + result.code.length + ' chars)');
    } else if (result.error) {
      throw new Error('Minification failed for ' + relPath + ': ' + result.error.message);
    }
  }
  if (skipped.length) {
    console.log('[build-pwa] Skipped ' + skipped.length + ' pre-minified artifacts (Terser corrupts esbuild export interop):');
    for (const f of skipped) console.log('  - ' + path.relative(DEST, f));
  }

  // Generate proper PNG icons from icon.png
  const iconSrc = path.join(DEST, 'icon.png');
  if (fs.existsSync(iconSrc)) {
    const img = await Jimp.read(iconSrc);
    for (const size of PWA_ICON_SIZES) {
      const resized = img.clone().resize({ w: size, h: size });
      const png = await resized.getBuffer('image/png');
      const outPath = path.join(DEST, 'icons', 'icon-' + size + 'x' + size + '.png');
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, png);
    }
    console.log('[ICONS] Generated ' + PWA_ICON_SIZES.length + ' PNG icons from icon.png');
  }

  // Update manifest.json to use PNG icons instead of SVGs
  const manifestPath = path.join(DEST, 'manifest.json');
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifest.icons = MANIFEST_ICON_SIZES.map(s => ({
      src: './icons/icon-' + s + 'x' + s + '.png',
      sizes: s + 'x' + s,
      type: 'image/png',
      purpose: 'any maskable',
    }));
    manifest.icons.push({
      src: './icons/icon-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    });
    delete manifest.shortcuts;
    delete manifest.screenshots;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
    console.log('[MANIFEST] Updated manifest.json with PNG icons (removed shortcuts/screenshots)');

    // Also update manifest.webmanifest if it exists
    const webmanifestPath = path.join(DEST, 'manifest.webmanifest');
    if (fs.existsSync(webmanifestPath)) {
      const wm = JSON.parse(fs.readFileSync(webmanifestPath, 'utf8'));
      wm.icons = manifest.icons;
      wm.start_url = './';
      wm.scope = './';
      delete wm.shortcuts;
      delete wm.screenshots;
      fs.writeFileSync(webmanifestPath, JSON.stringify(wm), 'utf8');
      console.log('[MANIFEST] Updated manifest.webmanifest (relative paths)');
    }
  }

  const workboxResult = await generateSW({
    swDest: path.join(DEST, 'sw.js'),
    globDirectory: DEST,
    globPatterns: ['**/*.{html,js,css,svg,png,ico,json,webmanifest,xml,mjs,wasm}'],
    globIgnores: ['local-databases/**', 'version.json'],
    skipWaiting: true,
    clientsClaim: true,
    navigateFallback: 'index.html',
    runtimeCaching: [
      {
        urlPattern: /\/api\//,
        handler: 'NetworkOnly',
      },
    ],
  });

  // Workbox precaches the app shell but has no route for imported resources.
  // <img src> icon/media requests bypass window.fetch (and its bootstrap
  // interceptor), so the SW must serve `/local-databases/<id>/<file>` from the
  // same IndexedDB blob store the web importer writes to.
  const swPath = path.join(DEST, 'sw.js');
  const LOCAL_DB_HANDLER = `
/* Imported PWA assets: serve <app-base>/local-databases/<id>/<file> from the
   browser DB store. Dev has a static-file fallback; the deployed PWA needs
   this because no local-databases files ship with the site. */
self.addEventListener('fetch', function (event) {
  try {
    var req = event.request;
    if (!req || req.method !== 'GET') return;
    var u = new URL(req.url);
    if (u.origin !== self.location.origin) return;
    var marker = '/local-databases/';
    var i = u.pathname.indexOf(marker);
    if (i < 0) return;
    var key = decodeURIComponent(u.pathname.slice(i + marker.length));
    if (!key || key.indexOf('..') >= 0) return;
    event.respondWith((async function () {
      try {
        var db = await new Promise(function (resolve, reject) {
          var r = indexedDB.open('MingMingPWADB', 1);
          r.onupgradeneeded = function () { try { r.result.createObjectStore('databaseFiles'); } catch (_) {} };
          r.onsuccess = function () { resolve(r.result); };
          r.onerror = function () { reject(r.error); };
        });
        var blob = await new Promise(function (resolve, reject) {
          var tx = db.transaction('databaseFiles', 'readonly');
          var q = tx.objectStore('databaseFiles').get(key);
          q.onsuccess = function () { resolve(q.result); };
          q.onerror = function () { reject(q.error); };
        });
        db.close();
        if (blob) {
          var ext = (key.split('.').pop() || '').toLowerCase();
          var mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp', ico: 'image/x-icon', json: 'application/json', xml: 'text/xml', css: 'text/css', js: 'text/javascript', html: 'text/html' }[ext] || 'application/octet-stream';
          return new Response(blob, { status: 200, headers: { 'Content-Type': mime } });
        }
      } catch (_) {}
      return fetch(req);
    })());
  } catch (_) {}
});
`;
  fs.appendFileSync(swPath, LOCAL_DB_HANDLER);

  console.log('[SW] Service worker generated: ' + workboxResult.count + ' files precached, ' + workboxResult.size + ' bytes');
  console.log('[DONE] PWA build ready at ' + DEST);
}

function copyDir(src, dest, excludeFn) {
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const relPath = path.relative(SRC, srcPath);
    if (excludeFn && excludeFn(relPath)) continue;
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath, excludeFn);
    } else if (entry.isFile()) {
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

// Predicate duplicated from scripts/minify-for-release.cjs (source of truth for
// the skip rule). minify-for-release.cjs currently exports only minifyForRelease
// and matches vendor.js exactly; we widen here to cover vendor*.js and generated
// chunk-*.js as required by the PWA build (T2). Keep in sync if the canonical
// predicate changes.
function isPreMinifiedArtifact(file) {
  const base = path.basename(file);
  if (/^vendor.*\.js$/i.test(base)) return true;
  if (/^chunk-.*\.js$/i.test(base)) return true;
  return false;
}

function collectJsFiles(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectJsFiles(fullPath, out);
    } else if (entry.isFile() && entry.name.endsWith('.js') && entry.name !== 'sw.js') {
      out.push(fullPath);
    }
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error('[FAIL] Build script error:', err.message || err);
    process.exit(1);
  });
}

module.exports = { isPreMinifiedArtifact, collectJsFiles };
