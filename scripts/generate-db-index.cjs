#!/usr/bin/env node
/**
 * Generates a static index.json for local-databases/
 * Replaces the Express dynamic endpoint so the app works without a server.
 */
const fs = require('fs');
const path = require('path');

const DB_DIR = path.join(__dirname, '..', 'public', 'local-databases');

const SKIP_DIRS = new Set([
  'medium', 'large', 'small', 'thumb', 'thumbs',
  'thumbnail', 'thumbnails', 'images', 'image',
  'assets', 'modules',
]);

function titleFromId(id) {
  return String(id || '')
    .replace(/[_]+/g, '-')
    .split('-')
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function walkDatabaseFiles(root, current, depth) {
  if (depth > 4) return [];
  let entries = [];
  try {
    entries = fs.readdirSync(current, { withFileTypes: true });
  } catch {
    return [];
  }

  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(current, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name.toLowerCase())) continue;
      files.push(...walkDatabaseFiles(root, fullPath, depth + 1));
    } else if (entry.isFile()) {
      const rel = path.relative(root, fullPath).replace(/\\/g, '/');
      if (/\.(db|sqlite|sqlite3|bin)$/i.test(rel) && !/(-wal|-shm)$/i.test(rel)) {
        files.push(rel);
      }
    }
    if (files.length >= 25) break;
  }
  return files;
}

function discoverResources() {
  if (!fs.existsSync(DB_DIR)) return [];

  const dirs = fs.readdirSync(DB_DIR, { withFileTypes: true })
    .filter(entry => entry.isDirectory());

  return dirs.map(entry => {
    const id = entry.name;
    const dir = path.join(DB_DIR, id);
    const dbFiles = walkDatabaseFiles(dir, dir, 0);
    if (dbFiles.length === 0) return null;

    const candidates =
      dbFiles.filter(f => /\.(db|sqlite|sqlite3)$/i.test(f) && !/(search|fts|index|shm|wal)/i.test(f));

    let primary;
    if (candidates.length > 1) {
      // prefer smaller DB when multiple exist (compact vs full)
      const sized = candidates.map(f => ({ f, s: fs.statSync(path.join(dir, f)).size })).sort((a, b) => a.s - b.s);
      primary = sized[0].f;
    } else {
      primary = candidates[0] || dbFiles.find(f => /\.(db|sqlite|sqlite3)$/i.test(f)) || dbFiles[0];
    }

    const stat = fs.statSync(path.join(dir, primary));

    let metadata = {};
    try {
      const metaPath = path.join(dir, 'metadata.json');
      if (fs.existsSync(metaPath)) metadata = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch {}

    // v0.15: carry the resource's manifest.json verbatim when present so the
    // catalog has the real display copy (name/description/publisher/icon/
    // version/tags) without extra round-trips.
    let manifest = null;
    try {
      const mfPath = path.join(dir, 'manifest.json');
      if (fs.existsSync(mfPath)) manifest = JSON.parse(fs.readFileSync(mfPath, 'utf8'));
    } catch {}

    // Manifest is authoritative. No manifest => qbank adapter (no name-based library/flashcard fallback).
    const type = manifest && manifest.type ? String(manifest.type).toLowerCase() : 'qbank';
    const name = (manifest && manifest.displayName) || metadata.display_name || metadata.name || titleFromId(id);
    // `adapter` and `platform` are different vocabularies: routing reads the
    // adapter, `platform` is optional display metadata. Mirrors
    // src-tauri/src/commands.rs::list_local_databases and vite.config.js.
    const adapter = (manifest && manifest.adapter) || null;
    const platform = manifest ? (manifest.platform || 'other') : 'uworld';
    const outFiles = (manifest && manifest.files) || metadata.files || dbFiles;
    const tags = (manifest && manifest.tags) || metadata.tags || [platform, type, 'local'].filter(Boolean);

    return {
      id,
      resourceId: id,
      name,
      display_name: name,
      category: type === 'qbank' ? 'question-banks' : type === 'library' ? 'libraries' : type === 'flashcard' ? 'flashcards' : type === 'ccs' ? 'ccs-cases' : type,
      type,
      platform,
      adapter,
      version: (manifest && manifest.version) || metadata.version || 'local',
      size: stat.size,
      size_bytes: stat.size,
      storage_path: `local-databases/${id}/${primary}`,
      remoteUrl: `local-databases/${id}/${primary}`,
      files: outFiles,
      localDir: id,
      localFile: metadata.localFile || primary,
      tags,
      isDownloaded: true,
      downloaded: true,
      installed: true,
      downloadStatus: 'downloaded',
      status: 'downloaded',
      ...(manifest ? { manifest } : {}),
    };
  }).filter(Boolean);
}

const resources = discoverResources();
const output = {
  resources,
  generatedAt: new Date().toISOString(),
};

const outPath = path.join(DB_DIR, 'index.json');
fs.writeFileSync(outPath, JSON.stringify(output, null, 2));
console.log(`Generated ${outPath}`);
console.log(`  ${resources.length} resources indexed`);
resources.forEach(r => console.log(`  - ${r.id} (${r.type}, ${r.platform}): ${r.files.length} file(s)`));
