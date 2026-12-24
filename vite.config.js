import { defineConfig } from 'vite';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
import { legacyPlatformFromName } from './public/assets/platform-keys.js';

const PKG = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8'));
const TAURI_PLATFORM = process.env.TAURI_ENV_PLATFORM || '';
const TAURI_SUFFIX = TAURI_PLATFORM ? (TAURI_PLATFORM.includes('windows') ? 'win' : TAURI_PLATFORM.includes('darwin') ? 'mac' : 'linux') : '';
const APP_VERSION = TAURI_SUFFIX ? `${PKG.version}-${TAURI_SUFFIX}` : `${PKG.version}-dev`;

const PUBLIC = path.resolve(import.meta.dirname, 'public');
const DB_DIR = path.join(PUBLIC, 'local-databases');

const SKIP_DIRS = new Set([
  'medium', 'large', 'small', 'thumb', 'thumbs',
  'thumbnail', 'thumbnails', 'images', 'image',
  'assets', 'modules',
]);

function titleFromId(id) {
  return String(id || '').replace(/[_]+/g, '-').split('-').filter(Boolean).map(part => part.charAt(0).toUpperCase() + part.slice(1)).join(' ');
}

function walkDatabaseFiles(root, current, depth) {
  if (depth > 4) return [];
  let entries = [];
  try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { return []; }
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(current, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name.toLowerCase())) continue;
      files.push(...walkDatabaseFiles(root, fullPath, depth + 1));
    } else if (entry.isFile()) {
      const rel = path.relative(root, fullPath).replace(/\\/g, '/');
      if (/\.(db|sqlite|sqlite3|bin)$/i.test(rel) && !/(-wal|-shm)$/i.test(rel)) files.push(rel);
    }
    if (files.length >= 25) break;
  }
  return files;
}

function discoverResources() {
  if (!fs.existsSync(DB_DIR)) return [];
  return fs.readdirSync(DB_DIR, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => {
      const id = entry.name;
      const dir = path.join(DB_DIR, id);
      const dbFiles = walkDatabaseFiles(dir, dir, 0);
      if (dbFiles.length === 0) return null;
      const candidates = dbFiles.filter(f => /\.(db|sqlite|sqlite3)$/i.test(f) && !/(search|fts|index|shm|wal)/i.test(f));
      let primary;
      if (candidates.length > 1) {
        const sized = candidates.map(f => ({ f, s: fs.statSync(path.join(dir, f)).size })).sort((a, b) => a.s - b.s);
        primary = sized[0].f;
      } else {
        primary = candidates[0] || dbFiles.find(f => /\.(db|sqlite|sqlite3)$/i.test(f)) || dbFiles[0];
      }
      const stat = fs.statSync(path.join(dir, primary));
      let metadata = {};
      try { const metaPath = path.join(dir, 'metadata.json'); if (fs.existsSync(metaPath)) metadata = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch {}
      // v0.15: if the resource ships a manifest.json, carry it verbatim so the
      // dev catalog has the real display copy (name/description/publisher/icon)
      // without extra round-trips.
      let manifest = null;
      try { const mfPath = path.join(dir, 'manifest.json'); if (fs.existsSync(mfPath)) manifest = JSON.parse(fs.readFileSync(mfPath, 'utf8')); } catch {}
      // Manifest is authoritative. No manifest => qbank adapter (no name-based library/flashcard fallback).
      const type = manifest && manifest.type ? String(manifest.type).toLowerCase() : 'qbank';
      const name = (manifest && manifest.displayName) || metadata.display_name || metadata.name || titleFromId(id);
      // `adapter` and `platform` are different vocabularies. `platform` is
      // optional display metadata, never the adapter key — folding the two
      // together is what killed every platform-keyed reader gate.
      const adapter = (manifest && manifest.adapter) || null;
      // A declared resource never has its publisher guessed. `platform` is
      // optional display metadata; "other" is the honest default. The legacy
      // name-sniffing branch is only for folders that ship no manifest.
      const platform = manifest ? (manifest.platform || 'other') : legacyPlatformFromName(id, 'qbank');
      const displayVersion = (manifest && manifest.version) || metadata.version || 'local';
      const outFiles = (manifest && manifest.files) || metadata.files || dbFiles;
      const tags = (manifest && manifest.tags) || metadata.tags || [platform, type, 'local'].filter(Boolean);
      return {
        id, resourceId: id, name, display_name: name,
        category: type === 'qbank' ? 'question-banks' : type === 'library' ? 'libraries' : type === 'flashcard' ? 'flashcards' : type === 'ccs' ? 'ccs-cases' : type,
        type, platform, adapter, version: displayVersion,
        size: stat.size, size_bytes: stat.size,
        storage_path: `local-databases/${id}/${primary}`,
        remoteUrl: `local-databases/${id}/${primary}`,
        files: outFiles, localDir: id, localFile: metadata.localFile || primary,
        tags,
        isDownloaded: true, downloaded: true, installed: true,
        downloadStatus: 'downloaded', status: 'downloaded',
        ...(manifest ? { manifest } : {}),
      };
    }).filter(Boolean);
}

const MIME = {
  '.js': 'application/javascript',
  '.mjs': 'application/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.json': 'application/json',
  '.html': 'text/html',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.db': 'application/octet-stream',
  '.sqlite': 'application/octet-stream',
  '.bin': 'application/octet-stream',
};

const STUB_FILES = {};

function serveStatic(req, res, next) {
  let urlPath = req.url.split('?')[0];
  let ext = path.extname(urlPath).toLowerCase();

  if (STUB_FILES[urlPath]) {
    res.setHeader('Content-Type', 'application/javascript');
    res.setHeader('Access-Control-Allow-Origin', '*');
    return res.end(STUB_FILES[urlPath]);
  }

  // v0.15 dev: serve real resource files (manifest, icon.png, media) from the
  // OS data dir (the same location the Tauri backend reads from). In dev the
  // OS data dir is a faithful mirror of what the packaged app reads.
  const fileMatch = urlPath.match(/^\/local-databases\/([^/]+)\/(.+)$/);
  if (fileMatch) {
    const fileDir = path.join(os.homedir(), '.local', 'share', 'MingMing', 'local-databases', fileMatch[1]);
    const filePath = path.join(fileDir, fileMatch[2]);
    let data = null;
    try { data = fs.readFileSync(filePath); } catch {}
    if (data !== null) {
      const mime = MIME[ext] || 'application/octet-stream';
      res.setHeader('Content-Type', mime);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-cache');
      return res.end(data);
    }
    // Dev: report a real 404 (no transparent GIF masquerade) so the app can
    // distinguish "missing file" from "no network".
    res.statusCode = 404;
    res.setHeader('Access-Control-Allow-Origin', '*');
    return res.end('{"error":"not found"}');
  }

  // Dynamic index: re-scan local-databases on each request
  if (urlPath === '/local-databases/index.json') {
    const resources = discoverResources();
    const body = JSON.stringify({ resources, generatedAt: new Date().toISOString() });
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(body);
    return;
  }

  // Map bare path to index.html
  if (!ext || urlPath === '/') {
    urlPath = urlPath === '/' ? '/index.html' : urlPath + '/index.html';
    ext = '.html';
  }

  // Inject app version into index.html
  if (urlPath === '/index.html' || urlPath.endsWith('/index.html')) {
    const filePath = path.join(PUBLIC, urlPath);
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      let html = fs.readFileSync(filePath, 'utf8');
      html = html.replace('<!--APP_VERSION-->', `<script>window.__APP_VERSION__ = ${JSON.stringify(APP_VERSION)};window.__MM_DEV__ = true;</script>`);
      res.setHeader('Content-Type', 'text/html');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      return res.end(html);
    }
  }

  const filePath = path.join(PUBLIC, urlPath);
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    return fs.createReadStream(filePath).pipe(res);
  }

  // Silent transparent GIF for any missing image file (stops 404 console noise)
  const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg', '.ico']);
  if (IMAGE_EXTS.has(ext)) {
    const TRANSPARENT_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
    res.setHeader('Content-Type', 'image/gif');
    res.setHeader('Content-Length', TRANSPARENT_GIF.length);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.end(TRANSPARENT_GIF);
  }

  next();
}

export default defineConfig({
  server: {
    host: true,
    port: 5123,
    watch: {
      ignored: ['**/local-databases/**', '**/src-tauri/**'],
    },
    middlewareMode: false,
  },
  preview: {
    host: true,
    port: 5123,
  },
  optimizeDeps: {
    entries: [],
  },
  plugins: [
    {
      name: 'serve-precompiled',
      configureServer(server) {
        server.middlewares.use(serveStatic);
        // SPA fallback: serve index.html for non-asset routes
        server.middlewares.use((req, res, next) => {
          // /local-databases/<id>/<file> is served from the OS data dir by
          // serveStatic (above), so only the SPA fallback remains here.
          const url = (req.url || '').split('?')[0];
          // Skip API routes, assets, and files with extensions
          if (url.startsWith('/api/') || 
              url.startsWith('/assets/') || 
              url.startsWith('/icons/') || 
              url.startsWith('/local-databases/') ||
              url.match(/\.[a-z0-9]+$/i)) {
            return next();
          }
          // Serve index.html for SPA routes
          req.url = '/';
          next();
        });
      },
    },
  ],
});
