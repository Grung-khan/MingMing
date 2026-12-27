#!/usr/bin/env node
'use strict';

/**
 * CCS schema v1 — shared validator, read-model derivation and DDL.
 *
 * This module owns the single-file, many-cases CCS database contract.
 *
 * Schema summary
 * --------------
 * PRAGMA user_version = 1
 *
 * Meta(key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID
 *   Required keys: schema_version ("1"), format ("mingming-ccs"),
 *   case_count (decimal COUNT(*) of Cases), order_count (decimal COUNT(*) of
 *   Orders). Optional: title, exam_case_ids (JSON array, max 20 ids in exam
 *   order), exam_minutes (JSON array of positive real-time minutes), created_at,
 *   generator.
 *
 * Cases
 *   One row per canonical case payload. Indexed columns are a read model
 *   derived from payload_json:
 *     id                <- id
 *     rank              <- rank (unique, > 0)
 *     system            <- sys
 *     location          <- loc ('office' | 'ed')
 *     start_minutes     <- st (simulated clock offset from midnight)
 *     duration_minutes  <- end (case end minute on the simulated elapsed clock)
 *     patient_name      <- pt[0]
 *     patient_age_years <- pt[1]
 *     patient_age_days  <- ageDays (nullable; omitted -> NULL)
 *     patient_sex       <- pt[2] ('M' | 'F' | 'O')
 *     diagnosis         <- dx
 *     vignette          <- vig
 *     search_text       <- deriveSearchText(payload) (see below)
 *     payload_json      <- canonical CCS case object (JSON text)
 *
 * Orders
 *   Shared catalogue. Indexed columns derived from payload_json:
 *     id <- id, category <- c, name <- n, aliases <- al, delay_minutes <- d,
 *     is_iv <- iv (0/1), is_invasive <- inv (0/1), default_result <- def.
 *
 * CasesFts (optional FTS5 virtual table over case_id + search_text)
 *   Built by the packager for fast case search; the validator checks it when it
 *   is present, and the adapter may fall back to LIKE when it is absent.
 *
 * Canonical case payload grammar (strict v1)
 * ------------------------------------------
 * Required keys: id, rank, sys, loc, st, pt, vig, v, hx, px, r, k, pe, x, ok,
 *   bad, ev, end, dx, dxk, tp.
 * Optional keys: dest (array or null), unsafe, reassessment, responseEvent,
 *   responseCore, clinicalReview, hintSteps, pxAfter, seq, resultBefore,
 *   serialTests, monitoringRules, repeatRules, repeatPenalties,
 *   combinationRules, expectedRoutes, stopRules, stopOrderMap, initialMeds,
 *   dischargeAfter, pef, vx, ageDays, focused, modelNote, expanded,
 *   clinicalSources, clinicalReviewed, furtherReading, followupTeaching,
 *   responseTeaching, caseCoverage, contentVersion, auditVersion.
 * Unknown keys, unknown fields in orders/conditions/variants/events, wrong
 * types or out-of-range references are rejected with a CCS_SCHEMA_* code.
 *
 * Grounding notes from the 205-case / 620-order reference field inventory:
 *   - `dest` is absent in many authored cases and may be null; it is optional
 *     here (null allowed). `unsafe` is also optional (empty/absent = none).
 *   - Result variant arrays in the reference corpus can contain plain strings
 *     (unconditional text) as well as `{ x, ...condition }` objects; both are
 *     accepted. Unknown keys inside variant objects are still rejected.
 *   - Event `v` arrays appear as either 4 or 5 vital strings in the reference
 *     corpus; both lengths are accepted (initial `v` requires 5).
 *   - `un2` and the `seq` fifth element (`gap`) exist in the reference corpus
 *     and are part of the v1 grammar even though omitted from the short plan
 *     summary table.
 *   - A few infant reference cases store fractional `pt[1]` years alongside
 *     `ageDays`; the validator accepts non-negative finite age numbers while
 *     the SQL column stays declared INTEGER (SQLite numeric affinity preserves
 *     both integers and fractional values). Negative/non-numeric ages reject.
 *   - Order groups are ids, optionally with `|` alternatives. Space-separated
 *     lists (`pe`, `x`, `ok`, `unsafe`) contain individual group expressions.
 *   - `vs`, `pef`, and `home_*` are engine literals; they resolve to Orders rows
 *     when present and are not required to have one.
 *   - `deriveSearchText` deliberately indexes system, location, patient name,
 *     vignette and history, but not diagnosis/dxk, so the dashboard cannot leak
 *     the debrief diagnosis through search.
 *
 * Stable error codes:
 *   CCS_SCHEMA_VERSION — schema version/format/user_version/table/column
 *                        mismatch or unsupported schema
 *   CCS_SCHEMA_FIELD   — missing/unknown/wrong-typed payload, order, condition,
 *                        manifest, duplicate id/rank, invalid grammar
 *   CCS_SCHEMA_REF     — unknown order group, PE system, event index, exam case
 *                        id, or other cross-reference
 *   CCS_SCHEMA_JSON    — malformed JSON / payload_json
 */

const fs = require('node:fs');

const CCS_DB_SCHEMA_VERSION = 1;
const CCS_FORMAT = 'mingming-ccs';

const CCS_SCHEMA_VERSION = 'CCS_SCHEMA_VERSION';
const CCS_SCHEMA_FIELD = 'CCS_SCHEMA_FIELD';
const CCS_SCHEMA_REF = 'CCS_SCHEMA_REF';
const CCS_SCHEMA_JSON = 'CCS_SCHEMA_JSON';

const CCS_ERROR_CODES = Object.freeze({
  VERSION: CCS_SCHEMA_VERSION,
  FIELD: CCS_SCHEMA_FIELD,
  REF: CCS_SCHEMA_REF,
  JSON: CCS_SCHEMA_JSON,
});

const CCS_LOCATIONS = Object.freeze(['office', 'ed', 'ward', 'icu', 'home']);
const CCS_START_LOCATIONS = Object.freeze(['office', 'ed']);
const CCS_PATIENT_SEXES = Object.freeze(['M', 'F', 'O']);
const CCS_ROUTES = Object.freeze([
  'EP', 'IA', 'IM', 'IN', 'IV', 'OP', 'OT', 'PO', 'RE', 'SL', 'SQ', 'TP', 'VA',
]);
const CCS_ROUTE_SET = new Set(CCS_ROUTES);
const CCS_LOCATION_SET = new Set(CCS_LOCATIONS);
const CCS_START_LOCATION_SET = new Set(CCS_START_LOCATIONS);
const CCS_PE_SYSTEMS = Object.freeze([
  'gen', 'skin', 'heent', 'neck', 'lymph', 'chest', 'cv', 'breast', 'abd',
  'gu', 'rectal', 'ext', 'msk', 'neuro', 'psych',
]);
const CCS_PE_SYSTEM_SET = new Set(CCS_PE_SYSTEMS);
const CCS_CATEGORIES = Object.freeze({
  L: 'Lab',
  I: 'Diagnostic',
  P: 'Procedure',
  M: 'Therapy',
  C: 'Consult',
  N: 'Nursing',
  X: 'Counseling',
  F: 'Disposition',
});
const CCS_CATEGORY_SET = new Set(Object.keys(CCS_CATEGORIES));
const CCS_CASE_COVERAGE_KEYS = Object.freeze([
  'history', 'examination', 'results', 'management', 'trajectory',
  'clinicalReview', 'hints',
]);

const CCS_CASE_REQUIRED_FIELDS = Object.freeze([
  'id', 'rank', 'sys', 'loc', 'st', 'pt', 'vig', 'v', 'hx', 'px', 'r', 'k',
  'pe', 'x', 'ok', 'bad', 'ev', 'end', 'dx', 'dxk', 'tp',
]);
const CCS_CASE_OPTIONAL_FIELDS = Object.freeze([
  'dest', 'unsafe', 'reassessment', 'responseEvent', 'responseCore',
  'clinicalReview', 'hintSteps', 'pxAfter', 'seq', 'resultBefore',
  'serialTests', 'monitoringRules', 'repeatRules', 'repeatPenalties',
  'combinationRules', 'expectedRoutes', 'stopRules', 'stopOrderMap',
  'initialMeds', 'dischargeAfter', 'pef', 'vx', 'ageDays', 'focused',
  'modelNote', 'expanded', 'clinicalSources', 'clinicalReviewed',
  'furtherReading', 'followupTeaching', 'responseTeaching', 'caseCoverage',
  'contentVersion', 'auditVersion',
]);
const ALLOWED_CASE_FIELDS = new Set([
  ...CCS_CASE_REQUIRED_FIELDS,
  ...CCS_CASE_OPTIONAL_FIELDS,
]);

const ORDER_REQUIRED_FIELDS = Object.freeze([
  'id', 'c', 'n', 'al', 'd', 'iv', 'inv', 'def',
]);
const ALLOWED_ORDER_FIELDS = new Set([
  ...ORDER_REQUIRED_FIELDS,
  'equivalents', 'administration',
]);

const CONDITION_KEYS = Object.freeze([
  't', 'af', 'dt', 'un', 'un2', 'afterEvent', 'all', 'ifActive',
  'requiresSequence', 'requiresReviewedSequence', 'ifn', 'unlessAll',
  'unlessEvent', 'unlessRepeat', 'repeat', 'startedBy', 'unlessStartedBy',
  'beforeElapsed',
]);
const VARIANT_KEYS = Object.freeze(['x', ...CONDITION_KEYS]);
const EVENT_KEYS = Object.freeze([
  ...CONDITION_KEYS, 'at', 'v', 'vx', 'm', 'crit', 'quiet',
]);

const META_REQUIRED_KEYS = Object.freeze([
  'schema_version', 'format', 'case_count', 'order_count',
]);
const META_OPTIONAL_KEYS = Object.freeze([
  'title', 'exam_case_ids', 'exam_minutes', 'created_at', 'generator',
]);
const ALLOWED_META_KEYS = new Set([
  ...META_REQUIRED_KEYS,
  ...META_OPTIONAL_KEYS,
]);

const CCS_SCHEMA_SQL = `
PRAGMA user_version = 1;

CREATE TABLE Meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE Cases (
  id                TEXT PRIMARY KEY,
  rank              INTEGER NOT NULL UNIQUE CHECK (rank > 0),
  system            TEXT NOT NULL,
  location          TEXT NOT NULL CHECK (location IN ('office', 'ed')),
  start_minutes     INTEGER NOT NULL DEFAULT 480 CHECK (start_minutes >= 0),
  duration_minutes  INTEGER NOT NULL CHECK (duration_minutes > 0),
  patient_name      TEXT NOT NULL,
  patient_age_years INTEGER NOT NULL CHECK (patient_age_years >= 0),
  patient_age_days  INTEGER CHECK (patient_age_days IS NULL OR patient_age_days >= 0),
  patient_sex       TEXT NOT NULL CHECK (patient_sex IN ('M', 'F', 'O')),
  diagnosis         TEXT NOT NULL,
  vignette          TEXT NOT NULL,
  search_text       TEXT NOT NULL,
  payload_json      TEXT NOT NULL CHECK (json_valid(payload_json))
);

CREATE INDEX idx_cases_rank ON Cases(rank);
CREATE INDEX idx_cases_system ON Cases(system);
CREATE INDEX idx_cases_location ON Cases(location);

CREATE TABLE Orders (
  id                TEXT PRIMARY KEY,
  category          TEXT NOT NULL CHECK (category IN ('L', 'I', 'P', 'M', 'C', 'N', 'X', 'F')),
  name              TEXT NOT NULL,
  aliases           TEXT NOT NULL DEFAULT '',
  delay_minutes     INTEGER NOT NULL DEFAULT 0 CHECK (delay_minutes >= 0),
  is_iv             INTEGER NOT NULL DEFAULT 0 CHECK (is_iv IN (0, 1)),
  is_invasive       INTEGER NOT NULL DEFAULT 0 CHECK (is_invasive IN (0, 1)),
  default_result    TEXT NOT NULL DEFAULT '',
  payload_json      TEXT NOT NULL CHECK (json_valid(payload_json))
);

CREATE INDEX idx_orders_category ON Orders(category);
`;

const CCS_CASES_FTS_SQL = `
CREATE VIRTUAL TABLE CasesFts USING fts5(
  case_id UNINDEXED,
  search_text,
  tokenize = 'unicode61'
);
`;

const CASE_COLUMNS = Object.freeze([
  'id', 'rank', 'system', 'location', 'start_minutes', 'duration_minutes',
  'patient_name', 'patient_age_years', 'patient_age_days', 'patient_sex',
  'diagnosis', 'vignette', 'search_text', 'payload_json',
]);
const ORDER_COLUMNS = Object.freeze([
  'id', 'category', 'name', 'aliases', 'delay_minutes', 'is_iv', 'is_invasive',
  'default_result', 'payload_json',
]);
const META_COLUMNS = Object.freeze(['key', 'value']);

/* ------------------------------------------------------------------ errors */

function ccsError(code, message, details = {}) {
  return { code, message, ...details };
}

class CcsSchemaError extends Error {
  constructor(errors) {
    const list = Array.isArray(errors) ? errors.slice() : [errors];
    const text = list
      .map((e) => {
        const loc = e.path ? `${e.path}: ` : '';
        return `${e.code || CCS_SCHEMA_FIELD}: ${loc}${e.message}`;
      })
      .join('\n');
    super(text || `${CCS_SCHEMA_FIELD}: invalid CCS schema`);
    this.name = 'CcsSchemaError';
    this.code = (list[0] && list[0].code) || CCS_SCHEMA_FIELD;
    this.errors = list;
  }
}

function createCcsSchemaError(errors) {
  return new CcsSchemaError(errors);
}

function schemaVersionError(message, details = {}) {
  return ccsError(CCS_SCHEMA_VERSION, message, details);
}
function schemaFieldError(message, details = {}) {
  return ccsError(CCS_SCHEMA_FIELD, message, details);
}
function schemaRefError(message, details = {}) {
  return ccsError(CCS_SCHEMA_REF, message, details);
}
function schemaJsonError(message, details = {}) {
  return ccsError(CCS_SCHEMA_JSON, message, details);
}

function throwIfErrors(errors) {
  if (errors && errors.length) throw new CcsSchemaError(errors);
}

function fail(code, message, details = {}) {
  throw new CcsSchemaError([ccsError(code, message, details)]);
}

/* -------------------------------------------------------------- type utils */

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function isString(value) {
  return typeof value === 'string';
}
function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}
function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}
function isNonNegNumber(value) {
  return isFiniteNumber(value) && value >= 0;
}
function isInteger(value) {
  return isFiniteNumber(value) && Number.isInteger(value);
}
function isNonNegInteger(value) {
  return isInteger(value) && value >= 0;
}
function isSlug(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value);
}
function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function makeEnv(options = {}) {
  const env = {
    errors: options.errors || [],
    orderIds: options.orderIds || null,
    caseId: options.caseId || null,
    orderId: options.orderId || null,
    basePath: options.basePath || '',
  };
  env.add = (code, relPath, message, extra = {}) => {
    const path = relPath
      ? (env.basePath ? `${env.basePath}.${relPath}` : relPath)
      : env.basePath;
    const item = { code, path, message };
    if (env.caseId) item.caseId = env.caseId;
    if (env.orderId) item.orderId = env.orderId;
    Object.assign(item, extra);
    env.errors.push(item);
  };
  return env;
}

/* ------------------------------------------------------------ lookup utils */

function normalizeOrderLookup(value) {
  if (!value) return null;
  if (value instanceof Map) return new Set(value.keys());
  if (value instanceof Set) return new Set(value);
  if (Array.isArray(value)) {
    const ids = new Set();
    for (const item of value) {
      if (typeof item === 'string') ids.add(item);
      else if (isPlainObject(item) && isString(item.id)) ids.add(item.id);
    }
    return ids;
  }
  if (isPlainObject(value)) {
    const ids = new Set();
    for (const [key, val] of Object.entries(value)) {
      if (typeof val === 'string') ids.add(val);
      else if (isPlainObject(val) && isString(val.id)) ids.add(val.id);
      else ids.add(key);
    }
    return ids;
  }
  return null;
}

function orderIdsFromOptions(optionsOrMap) {
  if (!optionsOrMap) return null;
  if (optionsOrMap instanceof Map || optionsOrMap instanceof Set || Array.isArray(optionsOrMap)) {
    return normalizeOrderLookup(optionsOrMap);
  }
  if (isPlainObject(optionsOrMap)) {
    if ('orderMap' in optionsOrMap || 'orders' in optionsOrMap || 'orderIds' in optionsOrMap) {
      return normalizeOrderLookup(
        optionsOrMap.orderMap || optionsOrMap.orders || optionsOrMap.orderIds
      );
    }
    const keys = Object.keys(optionsOrMap);
    const optionKeys = new Set(['checkRefs', 'evLength', 'meta']);
    if (keys.length > 0 && keys.every((k) => optionKeys.has(k))) return null;
    // A raw plain object order map keyed by order id.
    return normalizeOrderLookup(optionsOrMap);
  }
  return null;
}

function isExemptOrderLiteral(token) {
  return token === 'vs' || token === 'pef' || token.startsWith('home_');
}

function isValidGroupToken(token) {
  return typeof token === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(token);
}

function checkOrderGroupExpr(env, value, path, opts = {}) {
  const {
    label = 'order group',
    single = false,
    allowExempt = true,
    allowEmpty = false,
  } = opts;
  if (typeof value !== 'string') {
    env.add(CCS_SCHEMA_FIELD, path, `${label} must be a non-empty string`);
    return;
  }
  if (value.trim() === '') {
    if (!allowEmpty) env.add(CCS_SCHEMA_FIELD, path, `${label} must be a non-empty string`);
    return;
  }
  if (/\s/.test(value)) {
    env.add(CCS_SCHEMA_FIELD, path, `${label} "${value}" must not contain whitespace; use "|" for alternatives`);
    return;
  }
  const parts = single ? [value] : value.split('|');
  if (parts.some((p) => !p)) {
    env.add(CCS_SCHEMA_FIELD, path, `${label} "${value}" has an empty alternative`);
    return;
  }
  const seen = new Set();
  for (const part of parts) {
    if (!isValidGroupToken(part)) {
      env.add(CCS_SCHEMA_FIELD, path, `${label} contains invalid id "${part}"`);
      continue;
    }
    if (seen.has(part)) continue;
    seen.add(part);
    if (env.orderIds && !env.orderIds.has(part) && !(allowExempt && isExemptOrderLiteral(part))) {
      env.add(CCS_SCHEMA_REF, path, `${label} references unknown order id "${part}"`);
    }
  }
}

function checkGroupExprArray(env, value, path, opts = {}) {
  const { label = 'order group list', allowEmpty = false } = opts;
  if (!Array.isArray(value)) {
    env.add(CCS_SCHEMA_FIELD, path, `${label} must be an array of order group strings`);
    return;
  }
  if (!allowEmpty && value.length === 0) {
    env.add(CCS_SCHEMA_FIELD, path, `${label} must not be empty`);
    return;
  }
  value.forEach((item, i) => {
    checkOrderGroupExpr(env, item, `${path}[${i}]`, { label: `${label} entry` });
  });
}

function checkGroupListString(env, value, path, opts = {}) {
  const { label = 'order group list' } = opts;
  if (typeof value !== 'string') {
    env.add(CCS_SCHEMA_FIELD, path, `${label} must be a space-separated string`);
    return;
  }
  const trimmed = value.trim();
  if (!trimmed) return;
  trimmed.split(/\s+/).forEach((token, i) => {
    checkOrderGroupExpr(env, token, `${path}[${i}]`, { label: `${label} entry` });
  });
}

function checkPeSystem(env, value, path, label = 'physical-exam system') {
  if (typeof value !== 'string' || !CCS_PE_SYSTEM_SET.has(value)) {
    env.add(
      CCS_SCHEMA_REF,
      path,
      `unknown ${label} "${String(value)}" (expected one of: ${CCS_PE_SYSTEMS.join(' ')})`
    );
    return false;
  }
  return true;
}

function checkPeListString(env, value, path, label = 'physical-exam list') {
  if (typeof value !== 'string') {
    env.add(CCS_SCHEMA_FIELD, path, `${label} must be a space-separated string`);
    return;
  }
  const trimmed = value.trim();
  if (!trimmed) return;
  trimmed.split(/\s+/).forEach((token, i) => {
    checkPeSystem(env, token, `${path}[${i}]`, `${label} entry`);
  });
}

function checkEventIndex(env, value, path, evLength, label = 'event index') {
  if (!isInteger(value)) {
    env.add(CCS_SCHEMA_FIELD, path, `${label} must be an integer`);
    return;
  }
  if (value < 0 || value >= evLength) {
    env.add(
      CCS_SCHEMA_REF,
      path,
      `${label} ${value} is out of range for ev (length ${evLength})`
    );
  }
}

function checkRoute(env, value, path, label = 'route') {
  if (typeof value !== 'string' || !CCS_ROUTE_SET.has(value)) {
    env.add(
      CCS_SCHEMA_FIELD,
      path,
      `unknown ${label} "${String(value)}" (expected one of: ${CCS_ROUTES.join(' ')})`
    );
  }
}

/* ------------------------------------------------------------- read model */

/**
 * Deterministic search_text derivation for Cases.search_text / CasesFts.
 * Deliberately excludes dx/dxk so search cannot reveal the debrief diagnosis.
 * Includes case id so id searches work on newly built indexes (adapter also
 * matches id directly for banks built before this field was included).
 */
function deriveSearchText(payload) {
  if (!isPlainObject(payload)) return '';
  const parts = [];
  if (isInteger(payload.id)) parts.push(String(payload.id));
  if (isString(payload.sys)) parts.push(payload.sys);
  if (isString(payload.loc)) parts.push(payload.loc);
  if (Array.isArray(payload.pt) && isString(payload.pt[0])) parts.push(payload.pt[0]);
  if (isString(payload.vig)) parts.push(payload.vig);
  if (isString(payload.hx)) parts.push(payload.hx);
  return parts
    .join(' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function deriveCaseColumns(payload) {
  return {
    id: payload.id,
    rank: payload.rank,
    system: payload.sys,
    location: payload.loc,
    start_minutes: payload.st,
    duration_minutes: payload.end,
    patient_name: payload.pt[0],
    patient_age_years: payload.pt[1],
    patient_age_days: payload.ageDays === undefined ? null : payload.ageDays,
    patient_sex: payload.pt[2],
    diagnosis: payload.dx,
    vignette: payload.vig,
    search_text: deriveSearchText(payload),
  };
}

function deriveOrderColumns(order) {
  return {
    id: order.id,
    category: order.c,
    name: order.n,
    aliases: order.al,
    delay_minutes: order.d,
    is_iv: order.iv ? 1 : 0,
    is_invasive: order.inv ? 1 : 0,
    default_result: order.def,
  };
}

/* ----------------------------------------------------------- order grammar */

function validateAdminProfile(env, admin, path) {
  if (!isPlainObject(admin)) {
    env.add(CCS_SCHEMA_FIELD, path, 'administration must be an object');
    return;
  }
  const allowed = new Set(['routes', 'fluid', 'defaultType']);
  for (const key of Object.keys(admin)) {
    if (!allowed.has(key)) {
      env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `unknown administration field "${key}"`);
    }
  }
  if (!Array.isArray(admin.routes) || admin.routes.length === 0) {
    env.add(CCS_SCHEMA_FIELD, `${path}.routes`, 'administration.routes must be a non-empty array of routes');
  } else {
    const seen = new Set();
    admin.routes.forEach((route, i) => {
      checkRoute(env, route, `${path}.routes[${i}]`, 'administration route');
      if (seen.has(route)) {
        env.add(CCS_SCHEMA_FIELD, `${path}.routes[${i}]`, `duplicate administration route "${route}"`);
      }
      seen.add(route);
    });
  }
  if (hasOwn(admin, 'fluid') && typeof admin.fluid !== 'boolean') {
    env.add(CCS_SCHEMA_FIELD, `${path}.fluid`, 'administration.fluid must be a boolean when present');
  }
  if (admin.defaultType !== 'once' && admin.defaultType !== 'continuous') {
    env.add(
      CCS_SCHEMA_FIELD,
      `${path}.defaultType`,
      'administration.defaultType must be "once" or "continuous"'
    );
  }
  if (admin.fluid === true && admin.defaultType !== 'continuous') {
    env.add(
      CCS_SCHEMA_FIELD,
      `${path}.defaultType`,
      'fluid administration requires defaultType "continuous"'
    );
  }
}

function validateOrderInto(order, env, basePath) {
  const previousBase = env.basePath;
  const previousOrderId = env.orderId;
  env.basePath = basePath;
  try {
    if (!isPlainObject(order)) {
      env.add(CCS_SCHEMA_FIELD, '', 'order must be a JSON object');
      return;
    }
    env.orderId = isString(order.id) && order.id ? order.id : null;

    for (const key of Object.keys(order)) {
      if (!ALLOWED_ORDER_FIELDS.has(key)) {
        env.add(CCS_SCHEMA_FIELD, key, `unknown order field "${key}"`);
      }
    }
    for (const field of ORDER_REQUIRED_FIELDS) {
      if (!hasOwn(order, field)) {
        env.add(CCS_SCHEMA_FIELD, field, `missing required order field "${field}"`);
      }
    }

    if (hasOwn(order, 'id')) {
      if (!isSlug(order.id)) env.add(CCS_SCHEMA_FIELD, 'id', 'order id must be a non-empty slug');
    }
    if (hasOwn(order, 'c')) {
      if (!isString(order.c) || !CCS_CATEGORY_SET.has(order.c)) {
        env.add(
          CCS_SCHEMA_FIELD,
          'c',
          `unknown order category "${String(order.c)}" (expected one of: ${Object.keys(CCS_CATEGORIES).join(' ')})`
        );
      }
    }
    if (hasOwn(order, 'n') && !isNonEmptyString(order.n)) {
      env.add(CCS_SCHEMA_FIELD, 'n', 'order name must be a non-empty string');
    }
    if (hasOwn(order, 'al') && typeof order.al !== 'string') {
      env.add(CCS_SCHEMA_FIELD, 'al', 'order aliases must be a string');
    }
    if (hasOwn(order, 'd')) {
      if (!isNonNegInteger(order.d)) {
        env.add(CCS_SCHEMA_FIELD, 'd', 'order delay d must be a non-negative integer');
      }
    }
    if (hasOwn(order, 'iv') && typeof order.iv !== 'boolean') {
      env.add(CCS_SCHEMA_FIELD, 'iv', 'order iv flag must be a boolean');
    }
    if (hasOwn(order, 'inv') && typeof order.inv !== 'boolean') {
      env.add(CCS_SCHEMA_FIELD, 'inv', 'order inv flag must be a boolean');
    }
    if (hasOwn(order, 'def') && typeof order.def !== 'string') {
      env.add(CCS_SCHEMA_FIELD, 'def', 'order default result def must be a string');
    }
    if (hasOwn(order, 'equivalents')) {
      if (!Array.isArray(order.equivalents)) {
        env.add(CCS_SCHEMA_FIELD, 'equivalents', 'order equivalents must be an array of order ids');
      } else {
        const seen = new Set();
        order.equivalents.forEach((eq, i) => {
          checkOrderGroupExpr(env, eq, `equivalents[${i}]`, {
            label: 'equivalent order id',
            single: true,
            allowExempt: false,
          });
          if (seen.has(eq)) {
            env.add(CCS_SCHEMA_FIELD, `equivalents[${i}]`, `duplicate equivalent order id "${eq}"`);
          }
          seen.add(eq);
          if (isString(order.id) && eq === order.id) {
            env.add(CCS_SCHEMA_FIELD, `equivalents[${i}]`, 'order cannot list itself as an equivalent');
          }
        });
      }
    }
    if (hasOwn(order, 'administration')) {
      validateAdminProfile(env, order.administration, 'administration');
    }
  } finally {
    env.basePath = previousBase;
    env.orderId = previousOrderId;
  }
}

/* -------------------------------------------------------- condition grammar */

function validateRepeatCondition(env, value, path, evLength, label) {
  if (!isPlainObject(value)) {
    env.add(CCS_SCHEMA_FIELD, path, `${label} must be an object`);
    return;
  }
  const allowed = new Set(['id', 'count', 'gap', 'afterEvent']);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `unknown ${label} field "${key}"`);
  }
  if (!hasOwn(value, 'id')) env.add(CCS_SCHEMA_FIELD, `${path}.id`, `${label} requires id`);
  else checkOrderGroupExpr(env, value.id, `${path}.id`, { label: `${label} id` });
  if (!hasOwn(value, 'count')) env.add(CCS_SCHEMA_FIELD, `${path}.count`, `${label} requires count`);
  else if (!isInteger(value.count) || value.count < 1) {
    env.add(CCS_SCHEMA_FIELD, `${path}.count`, `${label} count must be an integer >= 1`);
  }
  if (hasOwn(value, 'gap') && !isNonNegNumber(value.gap)) {
    env.add(CCS_SCHEMA_FIELD, `${path}.gap`, `${label} gap must be a non-negative number`);
  }
  if (hasOwn(value, 'afterEvent')) {
    checkEventIndex(env, value.afterEvent, `${path}.afterEvent`, evLength, `${label} afterEvent`);
  }
}

function validateStartedBy(env, value, path, label) {
  if (!isPlainObject(value)) {
    env.add(CCS_SCHEMA_FIELD, path, `${label} must be an object`);
    return;
  }
  const allowed = new Set(['id', 'time']);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `unknown ${label} field "${key}"`);
  }
  if (!hasOwn(value, 'id')) env.add(CCS_SCHEMA_FIELD, `${path}.id`, `${label} requires id`);
  else checkOrderGroupExpr(env, value.id, `${path}.id`, { label: `${label} id` });
  if (!hasOwn(value, 'time')) env.add(CCS_SCHEMA_FIELD, `${path}.time`, `${label} requires time`);
  else if (!isNonNegNumber(value.time)) {
    env.add(CCS_SCHEMA_FIELD, `${path}.time`, `${label} time must be a non-negative number`);
  }
}

function validateSequenceCondition(env, value, path) {
  if (!isPlainObject(value)) {
    env.add(CCS_SCHEMA_FIELD, path, 'requiresSequence must be an object');
    return;
  }
  const allowed = new Set(['first', 'second', 'gap']);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `unknown requiresSequence field "${key}"`);
  }
  if (!hasOwn(value, 'first')) env.add(CCS_SCHEMA_FIELD, `${path}.first`, 'requiresSequence requires first');
  else checkOrderGroupExpr(env, value.first, `${path}.first`, { label: 'requiresSequence first' });
  if (!hasOwn(value, 'second')) env.add(CCS_SCHEMA_FIELD, `${path}.second`, 'requiresSequence requires second');
  else checkOrderGroupExpr(env, value.second, `${path}.second`, { label: 'requiresSequence second' });
  if (hasOwn(value, 'gap') && !isNonNegNumber(value.gap)) {
    env.add(CCS_SCHEMA_FIELD, `${path}.gap`, 'requiresSequence gap must be a non-negative number');
  }
}

function validateReviewedSequenceCondition(env, value, path, evLength) {
  if (!isPlainObject(value)) {
    env.add(CCS_SCHEMA_FIELD, path, 'requiresReviewedSequence must be an object');
    return;
  }
  const allowed = new Set(['test', 'treatment', 'afterEvent']);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `unknown requiresReviewedSequence field "${key}"`);
    }
  }
  if (!hasOwn(value, 'test')) env.add(CCS_SCHEMA_FIELD, `${path}.test`, 'requiresReviewedSequence requires test');
  else checkOrderGroupExpr(env, value.test, `${path}.test`, { label: 'requiresReviewedSequence test' });
  if (!hasOwn(value, 'treatment')) {
    env.add(CCS_SCHEMA_FIELD, `${path}.treatment`, 'requiresReviewedSequence requires treatment');
  } else {
    checkOrderGroupExpr(env, value.treatment, `${path}.treatment`, {
      label: 'requiresReviewedSequence treatment',
    });
  }
  if (hasOwn(value, 'afterEvent')) {
    checkEventIndex(
      env,
      value.afterEvent,
      `${path}.afterEvent`,
      evLength,
      'requiresReviewedSequence afterEvent'
    );
  }
}

function validateBeforeElapsed(env, value, path) {
  if (!isPlainObject(value)) {
    env.add(CCS_SCHEMA_FIELD, path, 'beforeElapsed must be an object');
    return;
  }
  const allowed = new Set(['id', 'minutes']);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `unknown beforeElapsed field "${key}"`);
  }
  if (!hasOwn(value, 'id')) env.add(CCS_SCHEMA_FIELD, `${path}.id`, 'beforeElapsed requires id');
  else checkOrderGroupExpr(env, value.id, `${path}.id`, { label: 'beforeElapsed id' });
  if (!hasOwn(value, 'minutes')) env.add(CCS_SCHEMA_FIELD, `${path}.minutes`, 'beforeElapsed requires minutes');
  else if (!isNonNegNumber(value.minutes)) {
    env.add(CCS_SCHEMA_FIELD, `${path}.minutes`, 'beforeElapsed minutes must be a non-negative number');
  }
}

function validateConditionFields(env, obj, path, allowedKeys, evLength) {
  const allowed = new Set(allowedKeys);
  for (const key of Object.keys(obj)) {
    const keyPath = `${path}.${key}`;
    if (!allowed.has(key)) {
      env.add(CCS_SCHEMA_FIELD, keyPath, `unknown condition field "${key}"`);
      continue;
    }
    const value = obj[key];
    switch (key) {
      case 'x':
      case 'vx':
      case 'm':
        if (typeof value !== 'string') {
          env.add(CCS_SCHEMA_FIELD, keyPath, `${key} must be a string`);
        }
        break;
      case 't':
      case 'dt':
      case 'at':
        if (!isNonNegNumber(value)) {
          env.add(CCS_SCHEMA_FIELD, keyPath, `${key} must be a non-negative number`);
        }
        break;
      case 'af':
      case 'un':
      case 'ifn':
      case 'ifActive':
        checkOrderGroupExpr(env, value, keyPath, { label: key });
        break;
      case 'un2':
        if (value !== null) {
          checkOrderGroupExpr(env, value, keyPath, { label: 'un2' });
        }
        break;
      case 'all':
      case 'unlessAll':
        checkGroupExprArray(env, value, keyPath, { label: key });
        break;
      case 'afterEvent':
      case 'unlessEvent':
        checkEventIndex(env, value, keyPath, evLength, key);
        break;
      case 'repeat':
      case 'unlessRepeat':
        validateRepeatCondition(env, value, keyPath, evLength, key);
        break;
      case 'startedBy':
      case 'unlessStartedBy':
        validateStartedBy(env, value, keyPath, key);
        break;
      case 'requiresSequence':
        validateSequenceCondition(env, value, keyPath);
        break;
      case 'requiresReviewedSequence':
        validateReviewedSequenceCondition(env, value, keyPath, evLength);
        break;
      case 'beforeElapsed':
        validateBeforeElapsed(env, value, keyPath);
        break;
      case 'v':
        if (!Array.isArray(value) || (value.length !== 4 && value.length !== 5) ||
            value.some((x) => typeof x !== 'string')) {
          env.add(
            CCS_SCHEMA_FIELD,
            keyPath,
            'event vitals v must be an array of 4 or 5 strings'
          );
        }
        break;
      case 'crit':
      case 'quiet':
        if (typeof value !== 'boolean') {
          env.add(CCS_SCHEMA_FIELD, keyPath, `${key} must be a boolean`);
        }
        break;
      default:
        break;
    }
  }
}

/* ------------------------------------------------------------ case grammar */

function validateVariant(env, variant, path, evLength) {
  if (typeof variant === 'string') return;
  if (!isPlainObject(variant)) {
    env.add(CCS_SCHEMA_FIELD, path, 'result variant must be a string or object');
    return;
  }
  validateConditionFields(env, variant, path, VARIANT_KEYS, evLength);
  if (!hasOwn(variant, 'x')) {
    env.add(CCS_SCHEMA_FIELD, `${path}.x`, 'result variant requires "x" output text');
  }
}

function validateVariantArray(env, value, path, evLength) {
  if (!Array.isArray(value)) {
    env.add(CCS_SCHEMA_FIELD, path, 'result variants must be an array');
    return;
  }
  if (value.length === 0) {
    env.add(CCS_SCHEMA_FIELD, path, 'result variants must not be empty');
    return;
  }
  value.forEach((variant, i) => validateVariant(env, variant, `${path}[${i}]`, evLength));
}

function validateEvent(env, event, path, evLength) {
  if (!isPlainObject(event)) {
    env.add(CCS_SCHEMA_FIELD, path, 'event must be an object');
    return;
  }
  validateConditionFields(env, event, path, EVENT_KEYS, evLength);
  const hasTrigger = ['at', 'af', 'all', 'afterEvent', 'repeat'].some((k) => hasOwn(event, k));
  if (!hasTrigger) {
    env.add(
      CCS_SCHEMA_FIELD,
      path,
      'event must define a timing trigger (at, af, all, afterEvent, or repeat)'
    );
  }
}

function validateRepeatRule(env, rule, path, evLength, label) {
  if (!isPlainObject(rule)) {
    env.add(CCS_SCHEMA_FIELD, path, `${label} must be an object`);
    return;
  }
  const allowed = new Set(['id', 'count', 'gap', 'w', 'label', 'afterEvent']);
  for (const key of Object.keys(rule)) {
    if (!allowed.has(key)) env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `unknown ${label} field "${key}"`);
  }
  if (!hasOwn(rule, 'id')) env.add(CCS_SCHEMA_FIELD, `${path}.id`, `${label} requires id`);
  else checkOrderGroupExpr(env, rule.id, `${path}.id`, { label: `${label} id` });
  if (!hasOwn(rule, 'count')) env.add(CCS_SCHEMA_FIELD, `${path}.count`, `${label} requires count`);
  else if (!isInteger(rule.count) || rule.count < 1) {
    env.add(CCS_SCHEMA_FIELD, `${path}.count`, `${label} count must be an integer >= 1`);
  }
  if (hasOwn(rule, 'gap') && !isNonNegNumber(rule.gap)) {
    env.add(CCS_SCHEMA_FIELD, `${path}.gap`, `${label} gap must be a non-negative number`);
  }
  if (hasOwn(rule, 'w') && (!isFiniteNumber(rule.w) || rule.w <= 0)) {
    env.add(CCS_SCHEMA_FIELD, `${path}.w`, `${label} w must be a positive number`);
  }
  if (!hasOwn(rule, 'label')) env.add(CCS_SCHEMA_FIELD, `${path}.label`, `${label} requires label`);
  else if (typeof rule.label !== 'string') {
    env.add(CCS_SCHEMA_FIELD, `${path}.label`, `${label} label must be a string`);
  }
  if (hasOwn(rule, 'afterEvent')) {
    checkEventIndex(env, rule.afterEvent, `${path}.afterEvent`, evLength, `${label} afterEvent`);
  }
}

function validateCaseInto(payload, env, basePath) {
  const previousBase = env.basePath;
  const previousCaseId = env.caseId;
  const previousOrderId = env.orderId;
  env.basePath = basePath;
  env.orderId = null;
  try {
    if (!isPlainObject(payload)) {
      env.add(CCS_SCHEMA_FIELD, '', 'case must be a JSON object');
      return;
    }
    if (isString(payload.id) && payload.id) env.caseId = payload.id;

    for (const key of Object.keys(payload)) {
      if (!ALLOWED_CASE_FIELDS.has(key)) {
        env.add(CCS_SCHEMA_FIELD, key, `unknown payload field "${key}"`);
      }
    }
    for (const field of CCS_CASE_REQUIRED_FIELDS) {
      if (!hasOwn(payload, field)) {
        env.add(CCS_SCHEMA_FIELD, field, `missing required payload field "${field}"`);
      }
    }

    const evLength = Array.isArray(payload.ev) ? payload.ev.length : 0;

    if (hasOwn(payload, 'id')) {
      if (!isSlug(payload.id)) {
        env.add(CCS_SCHEMA_FIELD, 'id', 'case id must be a non-empty slug');
      }
    }
    if (hasOwn(payload, 'rank')) {
      if (!isInteger(payload.rank) || payload.rank < 1) {
        env.add(CCS_SCHEMA_FIELD, 'rank', 'rank must be an integer >= 1');
      }
    }
    if (hasOwn(payload, 'sys') && !isNonEmptyString(payload.sys)) {
      env.add(CCS_SCHEMA_FIELD, 'sys', 'system sys must be a non-empty string');
    }
    if (hasOwn(payload, 'loc')) {
      if (!isString(payload.loc) || !CCS_START_LOCATION_SET.has(payload.loc)) {
        env.add(CCS_SCHEMA_FIELD, 'loc', 'loc must be "office" or "ed"');
      }
    }
    if (hasOwn(payload, 'st') && !isNonNegInteger(payload.st)) {
      env.add(CCS_SCHEMA_FIELD, 'st', 'start clock st must be a non-negative integer minute');
    }
    if (hasOwn(payload, 'end') && (!isInteger(payload.end) || payload.end <= 0)) {
      env.add(CCS_SCHEMA_FIELD, 'end', 'case end must be a positive integer minute');
    }
    if (hasOwn(payload, 'pt')) {
      if (!Array.isArray(payload.pt) || payload.pt.length !== 3) {
        env.add(CCS_SCHEMA_FIELD, 'pt', 'patient pt must be [name, ageYears, sex]');
      } else {
        if (!isNonEmptyString(payload.pt[0])) {
          env.add(CCS_SCHEMA_FIELD, 'pt[0]', 'patient name must be a non-empty string');
        }
        if (!isNonNegNumber(payload.pt[1])) {
          env.add(CCS_SCHEMA_FIELD, 'pt[1]', 'patient age years must be a non-negative number');
        }
        if (!isString(payload.pt[2]) || !CCS_PATIENT_SEXES.includes(payload.pt[2])) {
          env.add(CCS_SCHEMA_FIELD, 'pt[2]', 'patient sex must be "M", "F", or "O"');
        }
      }
    }
    for (const field of ['vig', 'hx', 'dx', 'dxk', 'tp']) {
      if (hasOwn(payload, field) && typeof payload[field] !== 'string') {
        env.add(CCS_SCHEMA_FIELD, field, `${field} must be a string`);
      }
    }
    if (hasOwn(payload, 'vig') && isString(payload.vig) && !payload.vig.trim()) {
      env.add(CCS_SCHEMA_FIELD, 'vig', 'vignette vig must not be empty');
    }
    if (hasOwn(payload, 'dx') && isString(payload.dx) && !payload.dx.trim()) {
      env.add(CCS_SCHEMA_FIELD, 'dx', 'diagnosis dx must not be empty');
    }
    if (hasOwn(payload, 'v')) {
      if (!Array.isArray(payload.v) || payload.v.length !== 5 ||
          payload.v.some((x) => typeof x !== 'string')) {
        env.add(CCS_SCHEMA_FIELD, 'v', 'initial vitals v must be an array of 5 strings');
      }
    }
    if (hasOwn(payload, 'px')) {
      if (!isPlainObject(payload.px)) {
        env.add(CCS_SCHEMA_FIELD, 'px', 'physical exam px must be an object');
      } else {
        for (const [system, finding] of Object.entries(payload.px)) {
          checkPeSystem(env, system, `px.${system}`, 'px physical-exam system');
          if (typeof finding !== 'string') {
            env.add(CCS_SCHEMA_FIELD, `px.${system}`, 'physical exam finding must be a string');
          }
        }
      }
    }
    if (hasOwn(payload, 'r')) {
      if (!isPlainObject(payload.r)) {
        env.add(CCS_SCHEMA_FIELD, 'r', 'results r must be an object keyed by order id');
      } else {
        for (const [orderId, result] of Object.entries(payload.r)) {
          checkOrderGroupExpr(env, orderId, `r.${orderId}`, {
            label: 'r order key',
            single: true,
          });
          if (typeof result === 'string') continue;
          if (Array.isArray(result)) validateVariantArray(env, result, `r.${orderId}`, evLength);
          else env.add(CCS_SCHEMA_FIELD, `r.${orderId}`, 'result must be a string or variant array');
        }
      }
    }
    if (hasOwn(payload, 'k')) {
      if (!Array.isArray(payload.k)) {
        env.add(CCS_SCHEMA_FIELD, 'k', 'key actions k must be an array');
      } else {
        payload.k.forEach((row, i) => {
          const rowPath = `k[${i}]`;
          if (!Array.isArray(row) || row.length !== 4) {
            env.add(CCS_SCHEMA_FIELD, rowPath, 'key action must be [orderGroup, targetMinutes, weight, label]');
            return;
          }
          checkOrderGroupExpr(env, row[0], `${rowPath}[0]`, { label: 'key action order group' });
          if (!isNonNegNumber(row[1])) {
            env.add(CCS_SCHEMA_FIELD, `${rowPath}[1]`, 'key action targetMinutes must be a non-negative number');
          }
          if (!isFiniteNumber(row[2]) || row[2] <= 0) {
            env.add(CCS_SCHEMA_FIELD, `${rowPath}[2]`, 'key action weight must be a positive number');
          }
          if (typeof row[3] !== 'string') {
            env.add(CCS_SCHEMA_FIELD, `${rowPath}[3]`, 'key action label must be a string');
          }
        });
      }
    }
    if (hasOwn(payload, 'pe')) {
      checkPeListString(env, payload.pe, 'pe', 'required physical-exam list pe');
    }
    if (hasOwn(payload, 'x')) {
      checkGroupListString(env, payload.x, 'x', { label: 'counseling x' });
    }
    if (hasOwn(payload, 'ok')) {
      checkGroupListString(env, payload.ok, 'ok', { label: 'allowed orders ok' });
    }
    if (hasOwn(payload, 'bad')) {
      if (!Array.isArray(payload.bad)) {
        env.add(CCS_SCHEMA_FIELD, 'bad', 'bad orders must be an array');
      } else {
        payload.bad.forEach((row, i) => {
          const rowPath = `bad[${i}]`;
          if (!Array.isArray(row) || (row.length !== 3 && row.length !== 4)) {
            env.add(CCS_SCHEMA_FIELD, rowPath, 'bad order must be [orderGroup, penalty, message, condition?]');
            return;
          }
          checkOrderGroupExpr(env, row[0], `${rowPath}[0]`, { label: 'bad order group' });
          if (!isNonNegNumber(row[1])) {
            env.add(CCS_SCHEMA_FIELD, `${rowPath}[1]`, 'bad order penalty must be a non-negative number');
          }
          if (typeof row[2] !== 'string') {
            env.add(CCS_SCHEMA_FIELD, `${rowPath}[2]`, 'bad order message must be a string');
          }
          if (row.length === 4) {
            if (!isPlainObject(row[3])) {
              env.add(CCS_SCHEMA_FIELD, `${rowPath}[3]`, 'bad order condition must be an object');
            } else {
              validateConditionFields(env, row[3], `${rowPath}[3]`, CONDITION_KEYS, evLength);
            }
          }
        });
      }
    }
    if (hasOwn(payload, 'ev')) {
      if (!Array.isArray(payload.ev)) {
        env.add(CCS_SCHEMA_FIELD, 'ev', 'events ev must be an array');
      } else {
        payload.ev.forEach((event, i) => validateEvent(env, event, `ev[${i}]`, evLength));
      }
    }
    if (hasOwn(payload, 'dest') && payload.dest !== undefined && payload.dest !== null) {
      const dest = payload.dest;
      if (!Array.isArray(dest) || (dest.length !== 3 && dest.length !== 4)) {
        env.add(CCS_SCHEMA_FIELD, 'dest', 'dest must be null or [location, targetMinutes, weight, eventIndex?]');
      } else {
        if (!isString(dest[0]) || !CCS_LOCATION_SET.has(dest[0])) {
          env.add(
            CCS_SCHEMA_FIELD,
            'dest[0]',
            `dest location "${String(dest[0])}" is not one of: ${CCS_LOCATIONS.join(' ')}`
          );
        }
        if (!isNonNegNumber(dest[1])) {
          env.add(CCS_SCHEMA_FIELD, 'dest[1]', 'dest targetMinutes must be a non-negative number');
        }
        if (!isFiniteNumber(dest[2]) || dest[2] <= 0) {
          env.add(CCS_SCHEMA_FIELD, 'dest[2]', 'dest weight must be a positive number');
        }
        if (dest.length === 4) {
          checkEventIndex(env, dest[3], 'dest[3]', evLength, 'dest stability event index');
        }
      }
    }
    if (hasOwn(payload, 'unsafe') && typeof payload.unsafe !== 'string') {
      env.add(CCS_SCHEMA_FIELD, 'unsafe', 'unsafe must be a space-separated string of locations');
    } else if (hasOwn(payload, 'unsafe')) {
      const trimmed = payload.unsafe.trim();
      if (trimmed) {
        trimmed.split(/\s+/).forEach((loc, i) => {
          if (!CCS_LOCATION_SET.has(loc)) {
            env.add(
              CCS_SCHEMA_FIELD,
              `unsafe[${i}]`,
              `unknown unsafe location "${loc}" (expected one of: ${CCS_LOCATIONS.join(' ')})`
            );
          }
        });
      }
    }
    if (hasOwn(payload, 'reassessment')) {
      const r = payload.reassessment;
      if (!isPlainObject(r)) {
        env.add(CCS_SCHEMA_FIELD, 'reassessment', 'reassessment must be an object');
      } else {
        const allowed = new Set(['test', 'system', 'reviewOptional']);
        for (const key of Object.keys(r)) {
          if (!allowed.has(key)) {
            env.add(CCS_SCHEMA_FIELD, `reassessment.${key}`, `unknown reassessment field "${key}"`);
          }
        }
        if (!hasOwn(r, 'test')) env.add(CCS_SCHEMA_FIELD, 'reassessment.test', 'reassessment requires test');
        else checkOrderGroupExpr(env, r.test, 'reassessment.test', { label: 'reassessment test' });
        if (!hasOwn(r, 'system')) env.add(CCS_SCHEMA_FIELD, 'reassessment.system', 'reassessment requires system');
        else checkPeSystem(env, r.system, 'reassessment.system', 'reassessment system');
        if (hasOwn(r, 'reviewOptional') && typeof r.reviewOptional !== 'boolean') {
          env.add(CCS_SCHEMA_FIELD, 'reassessment.reviewOptional', 'reassessment.reviewOptional must be a boolean');
        }
      }
    }
    if (hasOwn(payload, 'responseEvent')) {
      checkEventIndex(env, payload.responseEvent, 'responseEvent', evLength, 'responseEvent');
    }
    if (hasOwn(payload, 'responseCore')) {
      const core = payload.responseCore;
      if (!Array.isArray(core) || core.length === 0) {
        env.add(CCS_SCHEMA_FIELD, 'responseCore', 'responseCore must be a non-empty array of order groups');
      } else {
        core.forEach((item, i) => {
          if (typeof item === 'string') {
            checkOrderGroupExpr(env, item, `responseCore[${i}]`, { label: 'responseCore entry' });
          } else if (Array.isArray(item) && item.length > 0) {
            item.forEach((sub, j) => {
              checkOrderGroupExpr(env, sub, `responseCore[${i}][${j}]`, {
                label: 'responseCore group entry',
              });
            });
          } else {
            env.add(
              CCS_SCHEMA_FIELD,
              `responseCore[${i}]`,
              'responseCore entry must be an order group string or array of group strings'
            );
          }
        });
      }
    }
    if (hasOwn(payload, 'clinicalReview')) {
      const cr = payload.clinicalReview;
      if (!isPlainObject(cr)) {
        env.add(CCS_SCHEMA_FIELD, 'clinicalReview', 'clinicalReview must be an object');
      } else {
        const allowed = new Set(['reasoning', 'differential', 'endpoint']);
        for (const key of Object.keys(cr)) {
          if (!allowed.has(key)) {
            env.add(CCS_SCHEMA_FIELD, `clinicalReview.${key}`, `unknown clinicalReview field "${key}"`);
          }
        }
        for (const key of ['reasoning', 'differential', 'endpoint']) {
          if (!hasOwn(cr, key)) env.add(CCS_SCHEMA_FIELD, `clinicalReview.${key}`, `clinicalReview requires ${key}`);
          else if (typeof cr[key] !== 'string') {
            env.add(CCS_SCHEMA_FIELD, `clinicalReview.${key}`, `clinicalReview.${key} must be a string`);
          }
        }
      }
    }
    if (hasOwn(payload, 'hintSteps')) {
      if (!Array.isArray(payload.hintSteps) || payload.hintSteps.length !== 3 ||
          payload.hintSteps.some((x) => typeof x !== 'string')) {
        env.add(CCS_SCHEMA_FIELD, 'hintSteps', 'hintSteps must be an array of exactly 3 strings');
      }
    }
    if (hasOwn(payload, 'pxAfter')) {
      if (!isPlainObject(payload.pxAfter)) {
        env.add(CCS_SCHEMA_FIELD, 'pxAfter', 'pxAfter must be an object keyed by PE system');
      } else {
        for (const [system, variants] of Object.entries(payload.pxAfter)) {
          checkPeSystem(env, system, `pxAfter.${system}`, 'pxAfter system');
          validateVariantArray(env, variants, `pxAfter.${system}`, evLength);
        }
      }
    }
    if (hasOwn(payload, 'seq')) {
      if (!Array.isArray(payload.seq)) {
        env.add(CCS_SCHEMA_FIELD, 'seq', 'seq must be an array');
      } else {
        payload.seq.forEach((row, i) => {
          const rowPath = `seq[${i}]`;
          if (!Array.isArray(row) || row.length < 3 || row.length > 5) {
            env.add(
              CCS_SCHEMA_FIELD,
              rowPath,
              'sequence rule must be [firstGroup, secondGroup, message, penalty?, gap?]'
            );
            return;
          }
          checkOrderGroupExpr(env, row[0], `${rowPath}[0]`, { label: 'seq first group' });
          checkOrderGroupExpr(env, row[1], `${rowPath}[1]`, { label: 'seq second group' });
          if (typeof row[2] !== 'string') {
            env.add(CCS_SCHEMA_FIELD, `${rowPath}[2]`, 'seq message must be a string');
          }
          if (row.length >= 4 && !isNonNegNumber(row[3])) {
            env.add(CCS_SCHEMA_FIELD, `${rowPath}[3]`, 'seq penalty must be a non-negative number');
          }
          if (row.length >= 5 && !isNonNegNumber(row[4])) {
            env.add(CCS_SCHEMA_FIELD, `${rowPath}[4]`, 'seq gap must be a non-negative number');
          }
        });
      }
    }
    if (hasOwn(payload, 'resultBefore')) {
      if (!Array.isArray(payload.resultBefore)) {
        env.add(CCS_SCHEMA_FIELD, 'resultBefore', 'resultBefore must be an array');
      } else {
        payload.resultBefore.forEach((rule, i) => {
          const path = `resultBefore[${i}]`;
          if (!isPlainObject(rule)) {
            env.add(CCS_SCHEMA_FIELD, path, 'resultBefore rule must be an object');
            return;
          }
          const allowed = new Set(['test', 'treatment', 'message', 'penalty', 'afterEvent']);
          for (const key of Object.keys(rule)) {
            if (!allowed.has(key)) env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `unknown resultBefore field "${key}"`);
          }
          for (const key of ['test', 'treatment', 'message']) {
            if (!hasOwn(rule, key)) env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `resultBefore requires ${key}`);
          }
          if (hasOwn(rule, 'test')) checkOrderGroupExpr(env, rule.test, `${path}.test`, { label: 'resultBefore test' });
          if (hasOwn(rule, 'treatment')) {
            checkOrderGroupExpr(env, rule.treatment, `${path}.treatment`, { label: 'resultBefore treatment' });
          }
          if (hasOwn(rule, 'message') && typeof rule.message !== 'string') {
            env.add(CCS_SCHEMA_FIELD, `${path}.message`, 'resultBefore message must be a string');
          }
          if (hasOwn(rule, 'penalty') && !isNonNegNumber(rule.penalty)) {
            env.add(CCS_SCHEMA_FIELD, `${path}.penalty`, 'resultBefore penalty must be a non-negative number');
          }
          if (hasOwn(rule, 'afterEvent')) {
            checkEventIndex(env, rule.afterEvent, `${path}.afterEvent`, evLength, 'resultBefore afterEvent');
          }
        });
      }
    }
    if (hasOwn(payload, 'serialTests')) {
      if (!Array.isArray(payload.serialTests)) {
        env.add(CCS_SCHEMA_FIELD, 'serialTests', 'serialTests must be an array of order ids');
      } else {
        payload.serialTests.forEach((id, i) => {
          checkOrderGroupExpr(env, id, `serialTests[${i}]`, {
            label: 'serialTests order id',
            single: true,
          });
        });
      }
    }
    if (hasOwn(payload, 'monitoringRules')) {
      if (!Array.isArray(payload.monitoringRules)) {
        env.add(CCS_SCHEMA_FIELD, 'monitoringRules', 'monitoringRules must be an array');
      } else {
        payload.monitoringRules.forEach((rule, i) => {
          const path = `monitoringRules[${i}]`;
          if (!isPlainObject(rule)) {
            env.add(CCS_SCHEMA_FIELD, path, 'monitoring rule must be an object');
            return;
          }
          const allowed = new Set(['ids', 'after', 'delay', 'label', 'w']);
          for (const key of Object.keys(rule)) {
            if (!allowed.has(key)) env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `unknown monitoringRules field "${key}"`);
          }
          if (!hasOwn(rule, 'ids')) env.add(CCS_SCHEMA_FIELD, `${path}.ids`, 'monitoring rule requires ids');
          else checkOrderGroupExpr(env, rule.ids, `${path}.ids`, { label: 'monitoring ids' });
          if (!hasOwn(rule, 'after')) env.add(CCS_SCHEMA_FIELD, `${path}.after`, 'monitoring rule requires after');
          else checkGroupExprArray(env, rule.after, `${path}.after`, { label: 'monitoring after' });
          if (!hasOwn(rule, 'delay')) env.add(CCS_SCHEMA_FIELD, `${path}.delay`, 'monitoring rule requires delay');
          else if (!isNonNegNumber(rule.delay)) {
            env.add(CCS_SCHEMA_FIELD, `${path}.delay`, 'monitoring delay must be a non-negative number');
          }
          if (!hasOwn(rule, 'label')) env.add(CCS_SCHEMA_FIELD, `${path}.label`, 'monitoring rule requires label');
          else if (typeof rule.label !== 'string') {
            env.add(CCS_SCHEMA_FIELD, `${path}.label`, 'monitoring label must be a string');
          }
          if (hasOwn(rule, 'w') && (!isFiniteNumber(rule.w) || rule.w <= 0)) {
            env.add(CCS_SCHEMA_FIELD, `${path}.w`, 'monitoring w must be a positive number');
          }
        });
      }
    }
    if (hasOwn(payload, 'repeatRules')) {
      if (!Array.isArray(payload.repeatRules)) {
        env.add(CCS_SCHEMA_FIELD, 'repeatRules', 'repeatRules must be an array');
      } else {
        payload.repeatRules.forEach((rule, i) => {
          validateRepeatRule(env, rule, `repeatRules[${i}]`, evLength, 'repeatRules');
        });
      }
    }
    if (hasOwn(payload, 'repeatPenalties')) {
      if (!Array.isArray(payload.repeatPenalties)) {
        env.add(CCS_SCHEMA_FIELD, 'repeatPenalties', 'repeatPenalties must be an array');
      } else {
        payload.repeatPenalties.forEach((rule, i) => {
          validateRepeatRule(env, rule, `repeatPenalties[${i}]`, evLength, 'repeatPenalties');
        });
      }
    }
    if (hasOwn(payload, 'combinationRules')) {
      if (!Array.isArray(payload.combinationRules)) {
        env.add(CCS_SCHEMA_FIELD, 'combinationRules', 'combinationRules must be an array');
      } else {
        payload.combinationRules.forEach((rule, i) => {
          const path = `combinationRules[${i}]`;
          if (!isPlainObject(rule)) {
            env.add(CCS_SCHEMA_FIELD, path, 'combination rule must be an object');
            return;
          }
          const allowed = new Set(['groups', 'minimum', 'alternative', 'w', 'label']);
          for (const key of Object.keys(rule)) {
            if (!allowed.has(key)) env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `unknown combinationRules field "${key}"`);
          }
          if (!hasOwn(rule, 'groups')) env.add(CCS_SCHEMA_FIELD, `${path}.groups`, 'combination rule requires groups');
          else checkGroupExprArray(env, rule.groups, `${path}.groups`, { label: 'combination groups' });
          if (!hasOwn(rule, 'minimum')) env.add(CCS_SCHEMA_FIELD, `${path}.minimum`, 'combination rule requires minimum');
          else if (!isInteger(rule.minimum) || rule.minimum < 1) {
            env.add(CCS_SCHEMA_FIELD, `${path}.minimum`, 'combination minimum must be an integer >= 1');
          }
          if (hasOwn(rule, 'alternative')) {
            checkOrderGroupExpr(env, rule.alternative, `${path}.alternative`, { label: 'combination alternative' });
          }
          if (hasOwn(rule, 'w') && (!isFiniteNumber(rule.w) || rule.w <= 0)) {
            env.add(CCS_SCHEMA_FIELD, `${path}.w`, 'combination w must be a positive number');
          }
          if (!hasOwn(rule, 'label')) env.add(CCS_SCHEMA_FIELD, `${path}.label`, 'combination rule requires label');
          else if (typeof rule.label !== 'string') {
            env.add(CCS_SCHEMA_FIELD, `${path}.label`, 'combination label must be a string');
          }
        });
      }
    }
    if (hasOwn(payload, 'expectedRoutes')) {
      if (!isPlainObject(payload.expectedRoutes)) {
        env.add(CCS_SCHEMA_FIELD, 'expectedRoutes', 'expectedRoutes must be an object');
      } else {
        for (const [orderId, routes] of Object.entries(payload.expectedRoutes)) {
          checkOrderGroupExpr(env, orderId, `expectedRoutes.${orderId}`, {
            label: 'expectedRoutes order key',
            single: true,
          });
          if (!Array.isArray(routes) || routes.length === 0) {
            env.add(
              CCS_SCHEMA_FIELD,
              `expectedRoutes.${orderId}`,
              'expectedRoutes value must be a non-empty array of routes'
            );
          } else {
            routes.forEach((route, i) => {
              checkRoute(env, route, `expectedRoutes.${orderId}[${i}]`, 'expected route');
            });
          }
        }
      }
    }
    if (hasOwn(payload, 'stopRules')) {
      if (!Array.isArray(payload.stopRules)) {
        env.add(CCS_SCHEMA_FIELD, 'stopRules', 'stopRules must be an array');
      } else {
        payload.stopRules.forEach((rule, i) => {
          const path = `stopRules[${i}]`;
          if (!isPlainObject(rule)) {
            env.add(CCS_SCHEMA_FIELD, path, 'stop rule must be an object');
            return;
          }
          const allowed = new Set(['id', 'why']);
          for (const key of Object.keys(rule)) {
            if (!allowed.has(key)) env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `unknown stopRules field "${key}"`);
          }
          if (!hasOwn(rule, 'id')) env.add(CCS_SCHEMA_FIELD, `${path}.id`, 'stop rule requires id');
          else checkOrderGroupExpr(env, rule.id, `${path}.id`, { label: 'stopRules id' });
          if (!hasOwn(rule, 'why')) env.add(CCS_SCHEMA_FIELD, `${path}.why`, 'stop rule requires why');
          else if (typeof rule.why !== 'string') {
            env.add(CCS_SCHEMA_FIELD, `${path}.why`, 'stop rule why must be a string');
          }
        });
      }
    }
    if (hasOwn(payload, 'stopOrderMap')) {
      if (!isPlainObject(payload.stopOrderMap)) {
        env.add(CCS_SCHEMA_FIELD, 'stopOrderMap', 'stopOrderMap must be an object');
      } else {
        for (const [orderId, stopped] of Object.entries(payload.stopOrderMap)) {
          checkOrderGroupExpr(env, orderId, `stopOrderMap.${orderId}`, {
            label: 'stopOrderMap order key',
            single: true,
          });
          if (typeof stopped === 'string') {
            checkOrderGroupExpr(env, stopped, `stopOrderMap.${orderId}`, {
              label: 'stopOrderMap stopped order',
              single: true,
            });
          } else if (Array.isArray(stopped) && stopped.length > 0) {
            stopped.forEach((id, i) => {
              checkOrderGroupExpr(env, id, `stopOrderMap.${orderId}[${i}]`, {
                label: 'stopOrderMap stopped order',
                single: true,
              });
            });
          } else {
            env.add(
              CCS_SCHEMA_FIELD,
              `stopOrderMap.${orderId}`,
              'stopOrderMap value must be an order id or non-empty array of order ids'
            );
          }
        }
      }
    }
    if (hasOwn(payload, 'initialMeds')) {
      if (!Array.isArray(payload.initialMeds)) {
        env.add(CCS_SCHEMA_FIELD, 'initialMeds', 'initialMeds must be an array');
      } else {
        payload.initialMeds.forEach((med, i) => {
          const path = `initialMeds[${i}]`;
          if (!isPlainObject(med)) {
            env.add(CCS_SCHEMA_FIELD, path, 'initialMed must be an object');
            return;
          }
          const allowed = new Set(['id', 'route', 'administration']);
          for (const key of Object.keys(med)) {
            if (!allowed.has(key)) env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `unknown initialMeds field "${key}"`);
          }
          if (!hasOwn(med, 'id')) env.add(CCS_SCHEMA_FIELD, `${path}.id`, 'initialMed requires id');
          else checkOrderGroupExpr(env, med.id, `${path}.id`, { label: 'initialMed id', single: true });
          if (!hasOwn(med, 'route')) env.add(CCS_SCHEMA_FIELD, `${path}.route`, 'initialMed requires route');
          else checkRoute(env, med.route, `${path}.route`, 'initialMed route');
          if (!hasOwn(med, 'administration')) {
            env.add(CCS_SCHEMA_FIELD, `${path}.administration`, 'initialMed requires administration');
          } else if (med.administration !== 'once' && med.administration !== 'continuous') {
            env.add(
              CCS_SCHEMA_FIELD,
              `${path}.administration`,
              'initialMed administration must be "once" or "continuous"'
            );
          }
        });
      }
    }
    if (hasOwn(payload, 'dischargeAfter')) {
      checkEventIndex(env, payload.dischargeAfter, 'dischargeAfter', evLength, 'dischargeAfter');
    }
    if (hasOwn(payload, 'pef') && typeof payload.pef !== 'string') {
      env.add(CCS_SCHEMA_FIELD, 'pef', 'pef must be a string');
    }
    if (hasOwn(payload, 'vx') && typeof payload.vx !== 'string') {
      env.add(CCS_SCHEMA_FIELD, 'vx', 'vx must be a string');
    }
    if (hasOwn(payload, 'ageDays') && !isNonNegInteger(payload.ageDays)) {
      env.add(CCS_SCHEMA_FIELD, 'ageDays', 'ageDays must be a non-negative integer');
    }
    for (const field of ['focused', 'expanded']) {
      if (hasOwn(payload, field) && typeof payload[field] !== 'boolean') {
        env.add(CCS_SCHEMA_FIELD, field, `${field} must be a boolean`);
      }
    }
    for (const field of [
      'modelNote', 'clinicalReviewed', 'followupTeaching', 'responseTeaching',
      'contentVersion', 'auditVersion',
    ]) {
      if (hasOwn(payload, field) && typeof payload[field] !== 'string') {
        env.add(CCS_SCHEMA_FIELD, field, `${field} must be a string`);
      }
    }
    for (const field of ['clinicalSources', 'furtherReading']) {
      if (!hasOwn(payload, field)) continue;
      const list = payload[field];
      if (!Array.isArray(list)) {
        env.add(CCS_SCHEMA_FIELD, field, `${field} must be an array of {title, url}`);
      } else {
        list.forEach((item, i) => {
          const path = `${field}[${i}]`;
          if (!isPlainObject(item)) {
            env.add(CCS_SCHEMA_FIELD, path, `${field} entry must be an object`);
            return;
          }
          const allowed = new Set(['title', 'url']);
          for (const key of Object.keys(item)) {
            if (!allowed.has(key)) env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `unknown ${field} field "${key}"`);
          }
          for (const key of ['title', 'url']) {
            if (!hasOwn(item, key)) env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `${field} entry requires ${key}`);
            else if (typeof item[key] !== 'string') {
              env.add(CCS_SCHEMA_FIELD, `${path}.${key}`, `${field} ${key} must be a string`);
            }
          }
        });
      }
    }
    if (hasOwn(payload, 'caseCoverage')) {
      const cov = payload.caseCoverage;
      if (!isPlainObject(cov)) {
        env.add(CCS_SCHEMA_FIELD, 'caseCoverage', 'caseCoverage must be an object of booleans');
      } else {
        const allowed = new Set(CCS_CASE_COVERAGE_KEYS);
        for (const [key, value] of Object.entries(cov)) {
          if (!allowed.has(key)) {
            env.add(CCS_SCHEMA_FIELD, `caseCoverage.${key}`, `unknown caseCoverage field "${key}"`);
          } else if (typeof value !== 'boolean') {
            env.add(CCS_SCHEMA_FIELD, `caseCoverage.${key}`, `caseCoverage.${key} must be a boolean`);
          }
        }
      }
    }
  } finally {
    env.basePath = previousBase;
    env.caseId = previousCaseId;
    env.orderId = previousOrderId;
  }
}

/* ------------------------------------------------------------- public APIs */

function validateCcsOrder(order, optionsOrOrderIds) {
  const orderIds = orderIdsFromOptions(optionsOrOrderIds);
  const env = makeEnv({ orderIds });
  const base = isPlainObject(order) && isString(order.id) && order.id
    ? `orders.${order.id}`
    : 'order';
  validateOrderInto(order, env, base);
  throwIfErrors(env.errors);
  return order;
}

function validateCcsPayload(payload, optionsOrOrderMap) {
  const orderIds = orderIdsFromOptions(optionsOrOrderMap);
  const env = makeEnv({ orderIds });
  const base = isPlainObject(payload) && isString(payload.id) && payload.id
    ? `cases.${payload.id}`
    : 'case';
  validateCaseInto(payload, env, base);
  throwIfErrors(env.errors);
  return payload;
}

function validateCcsCase(caseObject, orderMap, options = {}) {
  let orderIds = orderIdsFromOptions(orderMap);
  if (!orderIds && options) {
    orderIds = orderIdsFromOptions(options.orderIds || options.orders || options.orderMap || options);
  }
  const env = makeEnv({ orderIds });
  const base = isPlainObject(caseObject) && isString(caseObject.id) && caseObject.id
    ? `cases.${caseObject.id}`
    : 'case';
  validateCaseInto(caseObject, env, base);
  throwIfErrors(env.errors);
  return caseObject;
}

function collectionToArray(value, kind) {
  if (Array.isArray(value)) return value;
  if (isPlainObject(value)) {
    if (Array.isArray(value[kind])) return value[kind];
    if (kind === 'cases' && value.id !== undefined && value.rank !== undefined) return [value];
    if (kind === 'orders' && value.id !== undefined && value.c !== undefined) return [value];
    return Object.values(value);
  }
  return null;
}

function validateMetaInput(meta, validCaseIds, env) {
  if (!isPlainObject(meta)) {
    env.add(CCS_SCHEMA_FIELD, 'meta', 'meta must be an object when provided');
    return;
  }
  const allowed = new Set(['title', 'examCaseIds', 'exam_case_ids', 'examMinutes', 'exam_minutes']);
  for (const key of Object.keys(meta)) {
    if (!allowed.has(key)) {
      env.add(CCS_SCHEMA_FIELD, `meta.${key}`, `unknown meta option "${key}"`);
    }
  }
  if (hasOwn(meta, 'title')) {
    if (!isNonEmptyString(meta.title)) {
      env.add(CCS_SCHEMA_FIELD, 'meta.title', 'meta.title must be a non-empty string');
    }
  }
  const examIds = hasOwn(meta, 'examCaseIds') ? meta.examCaseIds : meta.exam_case_ids;
  if (examIds !== undefined) {
    if (!Array.isArray(examIds)) {
      env.add(CCS_SCHEMA_FIELD, 'meta.examCaseIds', 'meta.examCaseIds must be an array of case ids');
    } else if (examIds.length === 0 || examIds.length > 20) {
      env.add(CCS_SCHEMA_FIELD, 'meta.examCaseIds', 'meta.examCaseIds must contain 1..20 case ids');
    } else {
      const seen = new Set();
      examIds.forEach((id, i) => {
        if (typeof id !== 'string' || !id.trim()) {
          env.add(CCS_SCHEMA_FIELD, `meta.examCaseIds[${i}]`, 'exam case id must be a non-empty string');
          return;
        }
        if (seen.has(id)) {
          env.add(CCS_SCHEMA_FIELD, `meta.examCaseIds[${i}]`, `duplicate exam case id "${id}"`);
        }
        seen.add(id);
        if (!validCaseIds.has(id)) {
          env.add(CCS_SCHEMA_REF, `meta.examCaseIds[${i}]`, `unknown exam case id "${id}"`);
        }
      });
    }
  }
  const examMinutes = hasOwn(meta, 'examMinutes') ? meta.examMinutes : meta.exam_minutes;
  if (examMinutes !== undefined) {
    if (!Array.isArray(examMinutes) || examMinutes.length === 0) {
      env.add(CCS_SCHEMA_FIELD, 'meta.examMinutes', 'meta.examMinutes must be a non-empty array of positive minutes');
    } else {
      const seen = new Set();
      examMinutes.forEach((minutes, i) => {
        if (!isInteger(minutes) || minutes <= 0 || minutes > 1440) {
          env.add(CCS_SCHEMA_FIELD, `meta.examMinutes[${i}]`, 'exam minutes must be an integer between 1 and 1440');
        } else if (seen.has(minutes)) {
          env.add(CCS_SCHEMA_FIELD, `meta.examMinutes[${i}]`, `duplicate exam minutes ${minutes}`);
        }
        seen.add(minutes);
      });
    }
  }
}

function validateCcsDataset(input) {
  if (!isPlainObject(input)) {
    throw new CcsSchemaError([
      ccsError(CCS_SCHEMA_FIELD, 'dataset must be an object with {cases, orders}'),
    ]);
  }
  const env = makeEnv();
  const rawCases = collectionToArray(input.cases, 'cases');
  const rawOrders = collectionToArray(input.orders, 'orders');
  const cases = rawCases || [];
  const orders = rawOrders || [];
  if (!rawCases) {
    env.add(CCS_SCHEMA_FIELD, 'cases', 'cases must be an array or object collection');
  } else if (rawCases.length === 0) {
    env.add(CCS_SCHEMA_FIELD, 'cases', 'at least one CCS case is required');
  }
  if (!rawOrders) {
    env.add(CCS_SCHEMA_FIELD, 'orders', 'orders must be an array or object collection');
  }

  const orderIds = new Set();
  for (const order of orders) {
    if (isPlainObject(order) && isString(order.id) && order.id) orderIds.add(order.id);
  }
  env.orderIds = orderIds;

  const seenOrderIds = new Map();
  orders.forEach((order, index) => {
    const id = isPlainObject(order) && isString(order.id) ? order.id : '';
    const base = id ? `orders.${id}` : `orders[${index}]`;
    if (id) {
      if (seenOrderIds.has(id)) {
        env.orderId = id;
        env.add(
          CCS_SCHEMA_FIELD,
          `${base}.id`,
          `duplicate order id "${id}" (first at index ${seenOrderIds.get(id)})`
        );
      } else {
        seenOrderIds.set(id, index);
      }
    }
    validateOrderInto(order, env, base);
  });

  const seenCaseIds = new Map();
  const seenRanks = new Map();
  for (let index = 0; index < cases.length; index += 1) {
    const c = cases[index];
    const id = isPlainObject(c) && isString(c.id) && c.id ? c.id : '';
    const base = id ? `cases.${id}` : `cases[${index}]`;
    env.caseId = id || `#${index}`;
    if (id) {
      if (seenCaseIds.has(id)) {
        env.add(
          CCS_SCHEMA_FIELD,
          `${base}.id`,
          `duplicate case id "${id}" (first at index ${seenCaseIds.get(id)})`
        );
      } else {
        seenCaseIds.set(id, index);
      }
    }
    if (isPlainObject(c) && hasOwn(c, 'rank')) {
      const rank = c.rank;
      if (isInteger(rank)) {
        if (seenRanks.has(rank)) {
          env.add(
            CCS_SCHEMA_FIELD,
            `${base}.rank`,
            `duplicate case rank ${rank} for case "${id || `#${index}`}" (first at index ${seenRanks.get(rank)})`
          );
        } else {
          seenRanks.set(rank, index);
        }
      }
    }
    validateCaseInto(c, env, base);
  }

  if (input.meta !== undefined) {
    validateMetaInput(input.meta, new Set(seenCaseIds.keys()), env);
  }

  throwIfErrors(env.errors);
  return { cases, orders, meta: input.meta || {} };
}

/* ---------------------------------------------------------- manifest guard */

const ALLOWED_MANIFEST_KEYS = new Set([
  'manifestVersion', 'resourceId', 'displayName', 'type', 'publisher',
  'adapter', 'version', 'packagedAt', 'sizeBytes', 'tags', 'primaryDb',
  'description',
]);

function validateCcsManifest(manifest, options = {}) {
  const errors = [];
  const add = (code, path, message) => errors.push({ code, path: `manifest.${path}`, message });
  if (!isPlainObject(manifest)) {
    throw new CcsSchemaError([ccsError(CCS_SCHEMA_FIELD, 'manifest must be a JSON object', { path: 'manifest' })]);
  }
  for (const key of Object.keys(manifest)) {
    if (!ALLOWED_MANIFEST_KEYS.has(key)) {
      add(CCS_SCHEMA_FIELD, key, `unknown manifest field "${key}"`);
    }
  }
  if (manifest.manifestVersion !== 1) {
    add(CCS_SCHEMA_FIELD, 'manifestVersion', 'manifestVersion must be 1');
  }
  const type = manifest.type;
  const adapter = manifest.adapter;
  if (type !== 'ccs' || adapter !== 'ccs') {
    const pairingMessage = `invalid manifest type/adapter pairing: expected type "ccs" with adapter "ccs" (got type "${String(type)}", adapter "${String(adapter)}")`;
    if (type !== 'ccs') add(CCS_SCHEMA_FIELD, 'type', pairingMessage);
    if (adapter !== 'ccs') add(CCS_SCHEMA_FIELD, 'adapter', pairingMessage);
  }
  if (manifest.primaryDb !== 'ccs.db') {
    add(CCS_SCHEMA_FIELD, 'primaryDb', 'primaryDb must be "ccs.db"');
  }
  if (!isSlug(manifest.resourceId)) {
    add(CCS_SCHEMA_FIELD, 'resourceId', 'resourceId must be a non-empty folder-safe slug');
  } else if (options.resourceId && manifest.resourceId !== options.resourceId) {
    add(
      CCS_SCHEMA_FIELD,
      'resourceId',
      `resourceId "${manifest.resourceId}" must match requested id "${options.resourceId}"`
    );
  }
  if (!isNonEmptyString(manifest.displayName)) {
    add(CCS_SCHEMA_FIELD, 'displayName', 'displayName must be a non-empty string');
  }
  if (typeof manifest.version !== 'string' || !manifest.version.trim()) {
    add(CCS_SCHEMA_FIELD, 'version', 'version must be a non-empty string');
  }
  if (typeof manifest.packagedAt !== 'string' || Number.isNaN(Date.parse(manifest.packagedAt))) {
    add(CCS_SCHEMA_FIELD, 'packagedAt', 'packagedAt must be an ISO date string');
  }
  if (!isNonNegInteger(manifest.sizeBytes)) {
    add(CCS_SCHEMA_FIELD, 'sizeBytes', 'sizeBytes must be a non-negative integer');
  }
  if (hasOwn(manifest, 'publisher') && typeof manifest.publisher !== 'string') {
    add(CCS_SCHEMA_FIELD, 'publisher', 'publisher must be a string when present');
  }
  if (hasOwn(manifest, 'description') && typeof manifest.description !== 'string') {
    add(CCS_SCHEMA_FIELD, 'description', 'description must be a string when present');
  }
  if (hasOwn(manifest, 'tags')) {
    if (!Array.isArray(manifest.tags) || manifest.tags.some((t) => typeof t !== 'string')) {
      add(CCS_SCHEMA_FIELD, 'tags', 'tags must be an array of strings');
    }
  }
  throwIfErrors(errors);
  return manifest;
}

/* ---------------------------------------------------------- database check */

function readTableColumns(db, table) {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all();
  return new Set(rows.map((row) => row.name));
}

function tableExists(db, name) {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
  return Boolean(row);
}

function parseMetaCount(value) {
  return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : null;
}

function validateCcsDatabase(source) {
  const { DatabaseSync } = require('node:sqlite');
  let db;
  let owned = false;
  if (typeof source === 'string') {
    db = new DatabaseSync(source, { readOnly: true });
    owned = true;
  } else {
    db = source;
  }
  try {
    const errors = [];
    const add = (code, path, message, extra = {}) => {
      errors.push({ code, path, message, ...extra });
    };

    const userVersionRow = db.prepare('PRAGMA user_version').get();
    const userVersion = userVersionRow ? userVersionRow.user_version : 0;
    if (userVersion !== CCS_DB_SCHEMA_VERSION) {
      add(
        CCS_SCHEMA_VERSION,
        'PRAGMA user_version',
        `unsupported CCS database user_version ${String(userVersion)} (expected ${CCS_DB_SCHEMA_VERSION})`
      );
    }

    const requiredTables = {
      Meta: META_COLUMNS,
      Cases: CASE_COLUMNS,
      Orders: ORDER_COLUMNS,
    };
    let structuralFailure = false;
    for (const [table, columns] of Object.entries(requiredTables)) {
      if (!tableExists(db, table)) {
        add(CCS_SCHEMA_VERSION, table, `required table ${table} is missing`);
        structuralFailure = true;
        continue;
      }
      const actual = readTableColumns(db, table);
      for (const column of columns) {
        if (!actual.has(column)) {
          add(CCS_SCHEMA_VERSION, `${table}.${column}`, `required column ${table}.${column} is missing`);
          structuralFailure = true;
        }
      }
    }
    if (structuralFailure) throw new CcsSchemaError(errors);

    const metaRows = db.prepare('SELECT key, value FROM Meta').all();
    const metaMap = {};
    for (const row of metaRows) {
      if (!ALLOWED_META_KEYS.has(row.key)) {
        add(CCS_SCHEMA_FIELD, `Meta.${row.key}`, `unknown Meta key "${row.key}"`);
      }
      metaMap[row.key] = row.value;
    }
    for (const key of META_REQUIRED_KEYS) {
      if (!hasOwn(metaMap, key)) {
        add(CCS_SCHEMA_FIELD, `Meta.${key}`, `required Meta row "${key}" is missing`);
      }
    }
    if (metaMap.schema_version !== String(CCS_DB_SCHEMA_VERSION)) {
      add(
        CCS_SCHEMA_VERSION,
        'Meta.schema_version',
        `unsupported schema_version "${String(metaMap.schema_version)}" (expected "${CCS_DB_SCHEMA_VERSION}")`
      );
    }
    if (metaMap.format !== CCS_FORMAT) {
      add(
        CCS_SCHEMA_VERSION,
        'Meta.format',
        `unsupported format "${String(metaMap.format)}" (expected "${CCS_FORMAT}")`
      );
    }

    const rawOrders = db
      .prepare(
        `SELECT id, category, name, aliases, delay_minutes, is_iv, is_invasive,
                default_result, payload_json
         FROM Orders ORDER BY id`
      )
      .all();
    const rawCases = db
      .prepare(
        `SELECT id, rank, system, location, start_minutes, duration_minutes,
                patient_name, patient_age_years, patient_age_days, patient_sex,
                diagnosis, vignette, search_text, payload_json
         FROM Cases ORDER BY rank`
      )
      .all();

    if (metaMap.case_count !== undefined) {
      const parsed = parseMetaCount(metaMap.case_count);
      if (parsed === null || parsed !== rawCases.length) {
        add(
          CCS_SCHEMA_FIELD,
          'Meta.case_count',
          `Meta.case_count "${String(metaMap.case_count)}" does not match Cases row count ${rawCases.length}`
        );
      }
    }
    if (metaMap.order_count !== undefined) {
      const parsed = parseMetaCount(metaMap.order_count);
      if (parsed === null || parsed !== rawOrders.length) {
        add(
          CCS_SCHEMA_FIELD,
          'Meta.order_count',
          `Meta.order_count "${String(metaMap.order_count)}" does not match Orders row count ${rawOrders.length}`
        );
      }
    }

    const orderPayloads = [];
    for (const row of rawOrders) {
      let payload;
      try {
        payload = JSON.parse(row.payload_json);
      } catch (error) {
        add(
          CCS_SCHEMA_JSON,
          `Orders.${row.id}.payload_json`,
          `invalid JSON in Orders.${row.id}.payload_json: ${error.message}`,
          { orderId: row.id }
        );
        continue;
      }
      orderPayloads.push(payload);
      if (isPlainObject(payload)) {
        const checks = [
          ['id', payload.id, row.id],
          ['c', payload.c, row.category],
          ['n', payload.n, row.name],
          ['al', payload.al, row.aliases],
          ['d', payload.d, row.delay_minutes],
          ['iv', payload.iv ? 1 : 0, row.is_iv],
          ['inv', payload.inv ? 1 : 0, row.is_invasive],
          ['def', payload.def, row.default_result],
        ];
        for (const [field, expected, actual] of checks) {
          if (expected !== actual) {
            add(
              CCS_SCHEMA_FIELD,
              `Orders.${row.id}.${field}`,
              `Orders column "${field}" does not match payload field ("${String(actual)}" vs "${String(expected)}")`,
              { orderId: row.id }
            );
          }
        }
      }
    }

    const casePayloads = [];
    for (const row of rawCases) {
      let payload;
      try {
        payload = JSON.parse(row.payload_json);
      } catch (error) {
        add(
          CCS_SCHEMA_JSON,
          `Cases.${row.id}.payload_json`,
          `invalid JSON in Cases.${row.id}.payload_json: ${error.message}`,
          { caseId: row.id }
        );
        continue;
      }
      casePayloads.push(payload);
      if (isPlainObject(payload)) {
        const pt = Array.isArray(payload.pt) ? payload.pt : [];
        const checks = [
          ['id', payload.id, row.id],
          ['rank', payload.rank, row.rank],
          ['sys', payload.sys, row.system],
          ['loc', payload.loc, row.location],
          ['st', payload.st, row.start_minutes],
          ['end', payload.end, row.duration_minutes],
          ['pt[0]', pt[0], row.patient_name],
          ['pt[1]', pt[1], row.patient_age_years],
          ['ageDays', payload.ageDays === undefined ? null : payload.ageDays, row.patient_age_days],
          ['pt[2]', pt[2], row.patient_sex],
          ['dx', payload.dx, row.diagnosis],
          ['vig', payload.vig, row.vignette],
        ];
        for (const [field, expected, actual] of checks) {
          if (expected !== actual) {
            add(
              CCS_SCHEMA_FIELD,
              `Cases.${row.id}.${field}`,
              `Cases column for "${field}" does not match payload value ("${String(actual)}" vs "${String(expected)}")`,
              { caseId: row.id }
            );
          }
        }
        const expectedSearch = deriveSearchText(payload);
        if (expectedSearch !== row.search_text) {
          add(
            CCS_SCHEMA_FIELD,
            `Cases.${row.id}.search_text`,
            'Cases.search_text does not match the derived search text for payload_json',
            { caseId: row.id }
          );
        }
      }
    }

    const metaForDataset = {};
    if (hasOwn(metaMap, 'title')) {
      metaForDataset.title = metaMap.title;
    }
    let parsedExamIds;
    if (hasOwn(metaMap, 'exam_case_ids')) {
      try {
        parsedExamIds = JSON.parse(metaMap.exam_case_ids);
      } catch (error) {
        add(CCS_SCHEMA_JSON, 'Meta.exam_case_ids', `invalid JSON in Meta.exam_case_ids: ${error.message}`);
      }
      if (parsedExamIds !== undefined) metaForDataset.examCaseIds = parsedExamIds;
    }
    let parsedExamMinutes;
    if (hasOwn(metaMap, 'exam_minutes')) {
      try {
        parsedExamMinutes = JSON.parse(metaMap.exam_minutes);
      } catch (error) {
        add(CCS_SCHEMA_JSON, 'Meta.exam_minutes', `invalid JSON in Meta.exam_minutes: ${error.message}`);
      }
      if (parsedExamMinutes !== undefined) metaForDataset.examMinutes = parsedExamMinutes;
    }
    for (const key of ['created_at', 'generator']) {
      if (hasOwn(metaMap, key) && typeof metaMap[key] !== 'string') {
        add(CCS_SCHEMA_FIELD, `Meta.${key}`, `Meta.${key} must be a string`);
      }
    }

    try {
      validateCcsDataset({
        cases: casePayloads,
        orders: orderPayloads,
        meta: metaForDataset,
      });
    } catch (error) {
      if (error instanceof CcsSchemaError) errors.push(...error.errors);
      else throw error;
    }

    if (tableExists(db, 'CasesFts')) {
      try {
        const ftsRows = db.prepare('SELECT case_id, search_text FROM CasesFts').all();
        const ftsIds = new Set();
        const caseSearchById = new Map(rawCases.map((row) => [row.id, row.search_text]));
        let duplicate = false;
        for (const row of ftsRows) {
          if (ftsIds.has(row.case_id)) duplicate = true;
          ftsIds.add(row.case_id);
          if (caseSearchById.has(row.case_id) && caseSearchById.get(row.case_id) !== row.search_text) {
            add(
              CCS_SCHEMA_FIELD,
              `CasesFts.${row.case_id}.search_text`,
              'CasesFts.search_text does not match Cases.search_text',
              { caseId: row.case_id }
            );
          }
        }
        const expectedIds = new Set(rawCases.map((row) => row.id));
        if (ftsRows.length !== rawCases.length || duplicate || ftsIds.size !== expectedIds.size ||
            [...expectedIds].some((id) => !ftsIds.has(id))) {
          add(
            CCS_SCHEMA_FIELD,
            'CasesFts',
            'CasesFts rows do not match Cases ids/count'
          );
        }
      } catch (error) {
        add(CCS_SCHEMA_FIELD, 'CasesFts', `CasesFts cannot be queried: ${error.message}`);
      }
    }

    throwIfErrors(errors);

    return {
      schemaVersion: CCS_DB_SCHEMA_VERSION,
      format: CCS_FORMAT,
      meta: {
        title: metaMap.title,
        examCaseIds: parsedExamIds === undefined ? null : parsedExamIds,
        examMinutes: parsedExamMinutes === undefined ? null : parsedExamMinutes,
        createdAt: metaMap.created_at,
        generator: metaMap.generator,
        raw: metaMap,
      },
      cases: casePayloads,
      orders: orderPayloads,
    };
  } finally {
    if (owned) db.close();
  }
}

module.exports = {
  // error codes / constructors
  CCS_SCHEMA_VERSION,
  CCS_SCHEMA_FIELD,
  CCS_SCHEMA_REF,
  CCS_SCHEMA_JSON,
  CCS_ERROR_CODES,
  CcsSchemaError,
  createCcsSchemaError,
  ccsError,
  schemaVersionError,
  schemaFieldError,
  schemaRefError,
  schemaJsonError,
  ccsVersionError: schemaVersionError,
  ccsFieldError: schemaFieldError,
  ccsRefError: schemaRefError,
  ccsJsonError: schemaJsonError,

  // schema constants
  CCS_DB_SCHEMA_VERSION,
  CCS_FORMAT,
  CCS_LOCATIONS,
  CCS_START_LOCATIONS,
  CCS_PATIENT_SEXES,
  CCS_ROUTES,
  CCS_PE_SYSTEMS,
  CCS_CATEGORIES,
  CCS_CASE_COVERAGE_KEYS,
  CCS_CASE_REQUIRED_FIELDS,
  CCS_CASE_OPTIONAL_FIELDS,
  CONDITION_KEYS,
  VARIANT_KEYS,
  EVENT_KEYS,
  META_REQUIRED_KEYS,
  META_OPTIONAL_KEYS,
  CCS_SCHEMA_SQL,
  CCS_CASES_FTS_SQL,

  // read model / DDL helpers
  deriveSearchText,
  deriveCaseColumns,
  deriveOrderColumns,

  // validators
  validateCcsOrder,
  validateCcsPayload,
  validateCcsCase,
  validateCcsDataset,
  validateCcsManifest,
  validateCcsDatabase,
};
