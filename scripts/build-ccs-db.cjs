#!/usr/bin/env node
'use strict';

/**
 * build-ccs-db.cjs — package CCS JSON cases + orders into one <id>/ccs.db +
 * manifest.json folder for Resources → Import.
 *
 * Usage:
 *   node scripts/build-ccs-db.cjs \
 *     --cases <dir-of-json | cases.json> \
 *     --orders <orders.json> \
 *     --id <resource-id> \
 *     --name "<Display Name>" \
 *     --out <output-folder> \
 *     [--exam-case-ids id1,id2,...] [--exam-minutes 10,20]
 *
 *   node scripts/build-ccs-db.cjs --refresh-manifest --out <output-folder> --id <resource-id> [--name "<Display Name>"]
 *
 * Input shapes:
 *   --cases  directory of per-case .json files, or an aggregate array (or
 *            { cases: [...] } / object keyed by id). Cases are ordered by rank.
 *   --orders array, or object keyed by id, or { orders: [...] }.
 *
 * Properties:
 *   - Uses Node's built-in node:sqlite DatabaseSync (no extra npm deps).
 *   - Validates every schema/grammar/cross-reference rule from
 *     scripts/ccs-schema.cjs BEFORE creating any output directory or file.
 *   - On validation failure exits non-zero with a list of readable errors and
 *     writes no DB/manifest (existing output, if any, is left untouched).
 *   - Builds into a temporary file, verifies the finished DB through the
 *     schema validator, then atomically renames ccs.db and manifest.json into
 *     place. Writes Meta, Cases, Orders and the optional/recommended CasesFts.
 *   - --refresh-manifest re-reads the existing manifest, enforces the
 *     type:"ccs"/adapter:"ccs" pairing guard, validates the DB, and updates
 *     sizeBytes/packagedAt without touching ccs.db.
 */

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const schema = require('./ccs-schema.cjs');

const GENERATOR = 'MingMing build-ccs-db v1';
const DEFAULT_TAGS = ['USMLE Step 3', 'CCS'];
const DEFAULT_DESCRIPTION = 'Imported CCS case bank.';

function cliError(message, details = {}) {
  return new schema.CcsSchemaError([
    schema.ccsError(schema.CCS_SCHEMA_FIELD, message, details),
  ]);
}

function parseCliArgs(argv) {
  const args = {
    help: false,
    refreshManifest: false,
  };
  const valueFlags = {
    '--cases': 'cases',
    '--orders': 'orders',
    '--id': 'id',
    '--name': 'name',
    '--out': 'out',
    '--exam-case-ids': 'examCaseIds',
    '--exam-minutes': 'examMinutes',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const raw = argv[i];
    if (raw === '--help' || raw === '-h') {
      args.help = true;
      continue;
    }
    if (raw === '--refresh-manifest') {
      args.refreshManifest = true;
      continue;
    }
    let flag = raw;
    let value;
    const eq = raw.indexOf('=');
    if (eq > 0) {
      flag = raw.slice(0, eq);
      value = raw.slice(eq + 1);
    }
    const key = valueFlags[flag];
    if (!key) {
      throw cliError(`unknown argument "${raw}"`);
    }
    if (value === undefined) {
      if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) {
        throw cliError(`missing value for ${flag}`);
      }
      value = argv[i + 1];
      i += 1;
    }
    args[key] = value;
  }
  return args;
}

function requireArg(args, key, flag) {
  if (typeof args[key] !== 'string' || !args[key].trim()) {
    throw cliError(`missing required argument ${flag}`);
  }
  return args[key];
}

function parseIdList(raw) {
  const ids = String(raw)
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!ids.length) throw cliError('--exam-case-ids must contain at least one case id');
  return ids;
}

function parseMinutesList(raw) {
  const parts = String(raw)
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) throw cliError('--exam-minutes must contain at least one integer');
  const minutes = parts.map((part) => {
    if (!/^\d+$/.test(part)) {
      throw cliError(`--exam-minutes values must be positive integers (got "${part}")`);
    }
    return Number(part);
  });
  return minutes;
}

function readJsonFile(filePath, label) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch (error) {
    throw cliError(`${label} path does not exist: ${filePath}`);
  }
  if (!stat.isFile()) throw cliError(`${label} path is not a file: ${filePath}`);
  const text = fs.readFileSync(filePath, 'utf8');
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new schema.CcsSchemaError([
      schema.schemaJsonError(`invalid JSON in ${filePath}: ${error.message}`, { path: filePath }),
    ]);
  }
}

function sortCasesByRank(items) {
  return items
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => {
      const ra = a.entry.data && typeof a.entry.data === 'object' ? a.entry.data.rank : undefined;
      const rb = b.entry.data && typeof b.entry.data === 'object' ? b.entry.data.rank : undefined;
      const aFinite = typeof ra === 'number' && Number.isFinite(ra);
      const bFinite = typeof rb === 'number' && Number.isFinite(rb);
      if (aFinite && bFinite) return ra - rb || a.index - b.index;
      if (aFinite) return -1;
      if (bFinite) return 1;
      return a.index - b.index;
    })
    .map(({ entry }) => entry);
}

function loadCases(casesPath) {
  const resolved = path.resolve(casesPath);
  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch {
    throw cliError(`--cases path does not exist: ${casesPath}`);
  }
  const records = [];
  if (stat.isDirectory()) {
    const files = fs
      .readdirSync(resolved, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.json'))
      .map((entry) => entry.name)
      .sort();
    if (!files.length) {
      throw cliError(`--cases directory contains no .json case files: ${casesPath}`);
    }
    for (const file of files) {
      const fullPath = path.join(resolved, file);
      const parsed = readJsonFile(fullPath, 'case');
      if (Array.isArray(parsed)) {
        for (const item of parsed) records.push({ data: item, source: fullPath });
      } else if (parsed && typeof parsed === 'object' && parsed.cases !== undefined) {
        const items = Array.isArray(parsed.cases) ? parsed.cases : Object.values(parsed.cases || {});
        for (const item of items) records.push({ data: item, source: fullPath });
      } else {
        records.push({ data: parsed, source: fullPath });
      }
    }
  } else if (stat.isFile()) {
    const parsed = readJsonFile(resolved, 'cases');
    if (Array.isArray(parsed)) {
      for (const item of parsed) records.push({ data: item, source: resolved });
    } else if (parsed && typeof parsed === 'object' && parsed.cases !== undefined) {
      const items = Array.isArray(parsed.cases) ? parsed.cases : Object.values(parsed.cases || {});
      for (const item of items) records.push({ data: item, source: resolved });
    } else if (parsed && typeof parsed === 'object' && parsed.id !== undefined && parsed.rank !== undefined) {
      records.push({ data: parsed, source: resolved });
    } else if (parsed && typeof parsed === 'object') {
      for (const item of Object.values(parsed)) records.push({ data: item, source: resolved });
    } else {
      throw cliError(`--cases file must contain a JSON array/object of cases: ${casesPath}`);
    }
  } else {
    throw cliError(`--cases path must be a file or directory: ${casesPath}`);
  }

  const sorted = sortCasesByRank(records);
  const sourcesById = new Map();
  for (const record of sorted) {
    if (record.data && typeof record.data === 'object' && typeof record.data.id === 'string' && record.data.id) {
      if (!sourcesById.has(record.data.id)) sourcesById.set(record.data.id, record.source);
    }
  }
  return {
    cases: sorted.map((record) => record.data),
    sourcesById,
    casesPath: resolved,
  };
}

function loadOrders(ordersPath) {
  const resolved = path.resolve(ordersPath);
  const parsed = readJsonFile(resolved, 'orders');
  let orders;
  if (Array.isArray(parsed)) {
    orders = parsed;
  } else if (parsed && typeof parsed === 'object' && parsed.orders !== undefined) {
    orders = Array.isArray(parsed.orders) ? parsed.orders : Object.values(parsed.orders || {});
  } else if (parsed && typeof parsed === 'object') {
    orders = Object.values(parsed);
  } else {
    throw cliError(`--orders file must contain a JSON array/object of orders: ${ordersPath}`);
  }
  return {
    orders,
    ordersPath: resolved,
  };
}

function annotateErrors(error, sourcesById, casesPath, ordersPath) {
  if (!(error instanceof schema.CcsSchemaError)) return error;
  for (const item of error.errors) {
    if (item.caseId && sourcesById.has(item.caseId)) {
      item.source = sourcesById.get(item.caseId);
    } else if (item.orderId || (item.path && item.path.startsWith('orders'))) {
      item.source = ordersPath;
    } else if (item.path && (item.path.startsWith('cases') || item.path.startsWith('meta'))) {
      item.source = casesPath;
    }
  }
  return error;
}

function normalizeId(rawId) {
  const id = String(rawId || '').trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id) || id === '.' || id === '..') {
    throw cliError(
      `--id must be a folder-safe resource id (letters, digits, . _ -; got "${rawId}")`
    );
  }
  return id;
}

function resolveOutput(outDir, id) {
  const root = path.resolve(outDir);
  const targetDir = path.join(root, id);
  return {
    root,
    targetDir,
    dbPath: path.join(targetDir, 'ccs.db'),
    manifestPath: path.join(targetDir, 'manifest.json'),
  };
}

function summarize(cases, orders) {
  const systems = new Set();
  const locations = new Set();
  const categories = {};
  for (const c of cases) {
    systems.add(c.sys);
    locations.add(c.loc);
  }
  for (const o of orders) {
    categories[o.c] = (categories[o.c] || 0) + 1;
  }
  return {
    cases: cases.length,
    orders: orders.length,
    systems: systems.size,
    locations: locations.size,
    categories,
  };
}

function buildCcsDb(options) {
  const {
    casesPath,
    ordersPath,
    id: rawId,
    name,
    outDir,
    examCaseIds,
    examMinutes,
  } = options || {};
  const id = normalizeId(rawId);
  if (typeof name !== 'string' || !name.trim()) {
    throw cliError('--name must be a non-empty display name');
  }
  if (typeof outDir !== 'string' || !outDir.trim()) {
    throw cliError('--out output folder is required');
  }
  if (typeof casesPath !== 'string' || !casesPath.trim()) {
    throw cliError('--cases path is required');
  }
  if (typeof ordersPath !== 'string' || !ordersPath.trim()) {
    throw cliError('--orders path is required');
  }

  const loadedCases = loadCases(casesPath);
  const loadedOrders = loadOrders(ordersPath);
  const meta = { title: name };
  if (examCaseIds !== undefined) meta.examCaseIds = examCaseIds;
  if (examMinutes !== undefined) meta.examMinutes = examMinutes;

  let validated;
  try {
    validated = schema.validateCcsDataset({
      cases: loadedCases.cases,
      orders: loadedOrders.orders,
      meta,
    });
  } catch (error) {
    annotateErrors(error, loadedCases.sourcesById, loadedCases.casesPath, loadedOrders.ordersPath);
    throw error;
  }

  const cases = validated.cases.slice().sort((a, b) => a.rank - b.rank);
  const orders = validated.orders.slice();
  const paths = resolveOutput(outDir, id);
  const packagedAt = new Date().toISOString();
  const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const tempDbPath = path.join(paths.targetDir, `.ccs-${stamp}.tmp.db`);
  const tempManifestPath = path.join(paths.targetDir, `.manifest-${stamp}.tmp`);
  const targetExisted = fs.existsSync(paths.targetDir);
  let createdTargetDir = false;

  // Validation has passed; only now is any output directory/file touched.
  fs.mkdirSync(paths.root, { recursive: true });
  if (!targetExisted) {
    fs.mkdirSync(paths.targetDir, { recursive: true });
    createdTargetDir = true;
  }

  let db = null;
  try {
    db = new DatabaseSync(tempDbPath);
    db.exec(schema.CCS_SCHEMA_SQL);
    db.exec(schema.CCS_CASES_FTS_SQL);

    db.exec('BEGIN IMMEDIATE');
    try {
      const insertMeta = db.prepare('INSERT INTO Meta (key, value) VALUES (?, ?)');
      const metaRows = [
        ['schema_version', String(schema.CCS_DB_SCHEMA_VERSION)],
        ['format', schema.CCS_FORMAT],
        ['case_count', String(cases.length)],
        ['order_count', String(orders.length)],
        ['title', name],
        ['created_at', packagedAt],
        ['generator', GENERATOR],
      ];
      if (examCaseIds !== undefined) metaRows.push(['exam_case_ids', JSON.stringify(examCaseIds)]);
      if (examMinutes !== undefined) metaRows.push(['exam_minutes', JSON.stringify(examMinutes)]);
      for (const [key, value] of metaRows) insertMeta.run(key, value);

      const insertCase = db.prepare(
        `INSERT INTO Cases (
           id, rank, system, location, start_minutes, duration_minutes,
           patient_name, patient_age_years, patient_age_days, patient_sex,
           diagnosis, vignette, search_text, payload_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const insertFts = db.prepare('INSERT INTO CasesFts (case_id, search_text) VALUES (?, ?)');
      for (const payload of cases) {
        const cols = schema.deriveCaseColumns(payload);
        insertCase.run(
          cols.id,
          cols.rank,
          cols.system,
          cols.location,
          cols.start_minutes,
          cols.duration_minutes,
          cols.patient_name,
          cols.patient_age_years,
          cols.patient_age_days,
          cols.patient_sex,
          cols.diagnosis,
          cols.vignette,
          cols.search_text,
          JSON.stringify(payload)
        );
        insertFts.run(cols.id, cols.search_text);
      }

      const insertOrder = db.prepare(
        `INSERT INTO Orders (
           id, category, name, aliases, delay_minutes, is_iv, is_invasive,
           default_result, payload_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const order of orders) {
        const cols = schema.deriveOrderColumns(order);
        insertOrder.run(
          cols.id,
          cols.category,
          cols.name,
          cols.aliases,
          cols.delay_minutes,
          cols.is_iv,
          cols.is_invasive,
          cols.default_result,
          JSON.stringify(order)
        );
      }
      db.exec('COMMIT');
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback failure; temp DB is discarded below
      }
      throw error;
    }
    db.close();
    db = null;

    // Verify the on-disk temporary database before promoting it.
    schema.validateCcsDatabase(tempDbPath);

    const sizeBytes = fs.statSync(tempDbPath).size;
    const manifest = {
      manifestVersion: 1,
      resourceId: id,
      displayName: name,
      type: 'ccs',
      publisher: 'Local',
      adapter: 'ccs',
      version: '1',
      packagedAt,
      sizeBytes,
      tags: DEFAULT_TAGS.slice(),
      primaryDb: 'ccs.db',
      description: DEFAULT_DESCRIPTION,
    };
    schema.validateCcsManifest(manifest, { resourceId: id });
    fs.writeFileSync(tempManifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

    fs.renameSync(tempDbPath, paths.dbPath);
    fs.renameSync(tempManifestPath, paths.manifestPath);

    return {
      id,
      outDir: paths.targetDir,
      dbPath: paths.dbPath,
      manifestPath: paths.manifestPath,
      manifest,
      counts: summarize(cases, orders),
    };
  } catch (error) {
    if (db) {
      try {
        db.close();
      } catch {
        // ignore close failure during cleanup
      }
    }
    try {
      fs.rmSync(tempDbPath, { force: true });
    } catch {
      // ignore cleanup failure
    }
    try {
      fs.rmSync(tempManifestPath, { force: true });
    } catch {
      // ignore cleanup failure
    }
    if (createdTargetDir) {
      try {
        const entries = fs.readdirSync(paths.targetDir);
        if (entries.length === 0) fs.rmdirSync(paths.targetDir);
      } catch {
        // ignore cleanup failure
      }
    }
    throw error;
  }
}

function refreshManifest(options) {
  const { outDir, id: rawId, name } = options || {};
  const id = normalizeId(rawId);
  if (typeof outDir !== 'string' || !outDir.trim()) {
    throw cliError('--out output folder is required');
  }
  const paths = resolveOutput(outDir, id);
  if (!fs.existsSync(paths.manifestPath)) {
    throw cliError(`cannot refresh manifest: ${paths.manifestPath} does not exist`);
  }
  if (!fs.existsSync(paths.dbPath)) {
    throw cliError(`cannot refresh manifest: ${paths.dbPath} does not exist`);
  }
  const existing = readJsonFile(paths.manifestPath, 'manifest');

  // Guard the critical pairing/envelope fields before repairing metadata.
  const pairingValid =
    existing !== null &&
    typeof existing === 'object' &&
    !Array.isArray(existing) &&
    existing.manifestVersion === 1 &&
    existing.type === 'ccs' &&
    existing.adapter === 'ccs' &&
    existing.primaryDb === 'ccs.db' &&
    existing.resourceId === id;
  if (!pairingValid) {
    schema.validateCcsManifest(existing, { resourceId: id });
    throw new Error('refreshManifest: unreachable invalid pairing');
  }

  const validatedDb = schema.validateCcsDatabase(paths.dbPath);
  if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
    throw cliError('--name must be non-empty when provided');
  }
  const existingTags =
    Array.isArray(existing.tags) &&
    existing.tags.length > 0 &&
    existing.tags.every((tag) => typeof tag === 'string')
      ? existing.tags.slice()
      : DEFAULT_TAGS.slice();
  const updated = {
    ...existing,
    manifestVersion: 1,
    resourceId: id,
    displayName: name && name.trim()
      ? name
      : (validatedDb.meta.title || (typeof existing.displayName === 'string' && existing.displayName.trim()) || id),
    type: 'ccs',
    publisher: typeof existing.publisher === 'string' ? existing.publisher : 'Local',
    adapter: 'ccs',
    version: typeof existing.version === 'string' && existing.version.trim() ? existing.version : '1',
    packagedAt: new Date().toISOString(),
    sizeBytes: fs.statSync(paths.dbPath).size,
    tags: existingTags,
    primaryDb: 'ccs.db',
    description: typeof existing.description === 'string' && existing.description
      ? existing.description
      : DEFAULT_DESCRIPTION,
  };
  schema.validateCcsManifest(updated, { resourceId: id });

  const stamp = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  const tempManifestPath = path.join(paths.targetDir, `.manifest-${stamp}.tmp`);
  try {
    fs.writeFileSync(tempManifestPath, `${JSON.stringify(updated, null, 2)}\n`, 'utf8');
    fs.renameSync(tempManifestPath, paths.manifestPath);
  } catch (error) {
    try {
      fs.rmSync(tempManifestPath, { force: true });
    } catch {
      // ignore cleanup failure
    }
    throw error;
  }
  return {
    id,
    outDir: paths.targetDir,
    dbPath: paths.dbPath,
    manifestPath: paths.manifestPath,
    manifest: updated,
    counts: summarize(validatedDb.cases, validatedDb.orders),
  };
}

function formatError(err) {
  const parts = [];
  if (err.source) parts.push(err.source);
  if (err.caseId) parts.push(`case ${err.caseId}`);
  if (err.orderId) parts.push(`order ${err.orderId}`);
  const location = parts.length ? ` (${parts.join(', ')})` : '';
  const pathText = err.path ? ` ${err.path}` : '';
  return `${err.code || schema.CCS_SCHEMA_FIELD}${location}${pathText}: ${err.message}`;
}

function printUsage(stream = console.log) {
  stream(
    [
      'Usage:',
      '  node scripts/build-ccs-db.cjs --cases <dir|json> --orders <json> --id <resource-id> [--name "<Display Name>"] --out <output-folder> [--exam-case-ids id1,id2,...] [--exam-minutes 10,20]',
      '  node scripts/build-ccs-db.cjs --refresh-manifest --out <output-folder> --id <resource-id> [--name "<Display Name>"]',
    ].join('\n')
  );
}

function printBuildSummary(result) {
  const { counts } = result;
  const categories = Object.entries(counts.categories)
    .map(([key, count]) => `${key}:${count}`)
    .join(' ');
  console.log(`Built CCS bank "${result.id}" at ${result.outDir}`);
  console.log(
    `  cases: ${counts.cases} (systems: ${counts.systems}, locations: ${counts.locations})`
  );
  console.log(`  orders: ${counts.orders} (${categories})`);
  console.log(`  db: ${result.dbPath} (${result.manifest.sizeBytes} bytes)`);
  console.log(`  manifest: ${result.manifestPath}`);
  console.log(
    `Zip the folder "${result.id}" and import it via Resources → Import.`
  );
}

function main(argv) {
  try {
    const args = parseCliArgs(argv);
    if (args.help) {
      printUsage();
      return 0;
    }
    if (args.refreshManifest) {
      const outDir = requireArg(args, 'out', '--out');
      const id = requireArg(args, 'id', '--id');
      const result = refreshManifest({ outDir, id, name: args.name });
      console.log(`Refreshed manifest for "${result.id}" at ${result.manifestPath}`);
      console.log(
        `  cases: ${result.counts.cases}, orders: ${result.counts.orders}, sizeBytes: ${result.manifest.sizeBytes}`
      );
      return 0;
    }
    const casesPath = requireArg(args, 'cases', '--cases');
    const ordersPath = requireArg(args, 'orders', '--orders');
    const id = requireArg(args, 'id', '--id');
    const name = args.name !== undefined ? args.name : id;
    const outDir = requireArg(args, 'out', '--out');
    const examCaseIds = args.examCaseIds !== undefined
      ? parseIdList(args.examCaseIds)
      : undefined;
    const examMinutes = args.examMinutes !== undefined
      ? parseMinutesList(args.examMinutes)
      : undefined;
    const result = buildCcsDb({
      casesPath,
      ordersPath,
      id,
      name,
      outDir,
      examCaseIds,
      examMinutes,
    });
    printBuildSummary(result);
    return 0;
  } catch (error) {
    if (error instanceof schema.CcsSchemaError) {
      console.error('CCS packaging failed:');
      for (const item of error.errors) {
        console.error(`  ${formatError(item)}`);
      }
    } else {
      console.error(`CCS packaging failed: ${error && error.message ? error.message : String(error)}`);
    }
    return 1;
  }
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  parseCliArgs,
  loadCases,
  loadOrders,
  buildCcsDb,
  refreshManifest,
  formatError,
  main,
  validateCcsManifest: schema.validateCcsManifest,
  validateCcsDatabase: schema.validateCcsDatabase,
};
