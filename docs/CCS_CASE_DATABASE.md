# CCS Case Database (Step 3 style)

Schema for MingMing's CCS case-bank adapter (`type: "ccs"`, `adapter: "ccs"`).
One SQLite file holds many cases plus a shared order catalogue. The reader is
read-only and never exposes debrief/answer fields in case-list summaries.
CCS resources appear only in the Clinical Case Simulations tab; the Qbanks tab
excludes any resource whose manifest declares `type: "ccs"` or `adapter: "ccs"`.

Authoritative implementation: `scripts/ccs-schema.cjs` (validator/DDL), 
`public/assets/ccs-adapter.js` (read path), `public/assets/ccs-engine.js` (runtime),
`src-tauri/src/resource_manifest.rs` (manifest validation).

## Manifest

Place `manifest.json` beside the primary DB in a resource folder:

```json
{
  "manifestVersion": 1,
  "resourceId": "my-ccs-bank",
  "displayName": "My CCS Cases",
  "type": "ccs",
  "publisher": "Example",
  "adapter": "ccs",
  "version": "1",
  "packagedAt": "2026-01-01T00:00:00Z",
  "sizeBytes": 123456,
  "tags": ["USMLE Step 3", "CCS"],
  "primaryDb": "ccs.db",
  "description": "Imported CCS case bank.",
  "icon": "icon.png"
}
```

Required routing fields: `type:"ccs"`, `adapter:"ccs"`, `primaryDb`. `icon` is
optional (PNG/SVG/etc. in the same folder); missing/broken icons fall back to the
default CCS icon.

## Database

- SQLite 3, single file (`primaryDb`).
- `PRAGMA user_version = 1`.
- `Meta.format` must be `mingming-ccs`.
- `Meta.schema_version` must be `"1"`.
- `case_count` / `order_count` must match actual row counts.

### DDL (v1)

```sql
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
  id             TEXT PRIMARY KEY,
  category       TEXT NOT NULL CHECK (category IN ('L','I','P','M','C','N','X','F')),
  name           TEXT NOT NULL,
  aliases        TEXT NOT NULL,
  delay_minutes  INTEGER NOT NULL CHECK (delay_minutes >= 0),
  is_iv          INTEGER NOT NULL CHECK (is_iv IN (0, 1)),
  is_invasive    INTEGER NOT NULL CHECK (is_invasive IN (0, 1)),
  default_result TEXT NOT NULL,
  payload_json   TEXT NOT NULL CHECK (json_valid(payload_json))
);

CREATE INDEX idx_orders_category ON Orders(category);
CREATE INDEX idx_orders_name ON Orders(name);
```

Optional FTS index (built by packager; adapter falls back to `LIKE` when absent):

```sql
CREATE VIRTUAL TABLE CasesFts USING fts5(
  case_id UNINDEXED,
  search_text,
  tokenize = 'unicode61 remove_diacritics 2'
);
```

### Meta keys

| Key | Required | Value |
|---|---|---|
| `schema_version` | yes | `"1"` |
| `format` | yes | `"mingming-ccs"` |
| `case_count` | yes | decimal count of `Cases` rows |
| `order_count` | yes | decimal count of `Orders` rows |
| `title` | no | bank title |
| `exam_case_ids` | no | JSON array of case ids (max 20), exam-run order |
| `exam_minutes` | no | JSON array of real-time minutes per case (`10` or `20`) |
| `created_at` | no | ISO timestamp |
| `generator` | no | packager id |

## Case payload (`Cases.payload_json`)

`payload_json` is the canonical case object. Indexed columns are derived from it.

Required fields:

| Field | Type | Notes |
|---|---|---|
| `id` | string | case id; matches `Cases.id` |
| `rank` | int > 0 | unique display/exam rank |
| `sys` | string | system label |
| `loc` | `"office"`\|`"ed"` | start location |
| `st` | int >= 0 | simulated start minutes from midnight |
| `pt` | array | `[name, ageYears, sex, ...]`; `sex` in `M/F/O` |
| `vig` | string | vignette |
| `v` | array(5) | initial vitals strings |
| `hx` | string | history |
| `px` | string\|object | initial physical exam (or per-system object) |
| `r` | object | result graph keyed by order id |
| `k` | array | scoring key items |
| `pe` | array | physical-exam system ids (`gen,skin,heent,neck,lymph,chest,cv,breast,abd,gu,rectal,ext,msk,neuro,psych`) |
| `x` | array | expected orders/groups |
| `ok` | array | acceptable/credit groups |
| `bad` | array | harmful/penalty groups |
| `ev` | array | timed/conditional events |
| `end` | int > 0 | case end minute (simulated elapsed) |
| `dx` | string | diagnosis (debrief only) |
| `dxk` | string | diagnosis keywords (`|` separated) |
| `tp` | string | teaching points |

Common optional fields (accepted by validator): `dest`, `unsafe`, `reassessment`,
`responseEvent`, `responseCore`, `clinicalReview`, `hintSteps`, `pxAfter`, `seq`,
`resultBefore`, `serialTests`, `monitoringRules`, `repeatRules`, `repeatPenalties`,
`combinationRules`, `expectedRoutes`, `stopRules`, `stopOrderMap`, `initialMeds`,
`dischargeAfter`, `pef`, `vx`, `ageDays`, `focused`, `modelNote`, `expanded`,
`clinicalSources`, `clinicalReviewed`, `furtherReading`, `followupTeaching`,
`responseTeaching`, `caseCoverage`, `contentVersion`, `auditVersion`.

Notes:
- `dest` may be omitted or `null`; `unsafe` may be omitted/empty.
- Result variants may be plain strings or condition objects with `x` plus condition keys.
- Event vital arrays (`v`) may contain 4 or 5 strings (initial `v` requires 5).
- Order groups may include alternatives with `|` (e.g. `cta|chest_ct`).
- `vs`, `pef`, and `home_*` are engine literals; they are not required as Orders rows.

## Order payload (`Orders.payload_json`)

Required fields: `id`, `c`, `n`, `al`, `d`, `iv`, `inv`, `def`.
Optional: `equivalents`, `administration`.

| Field | Notes |
|---|---|
| `id` | stable order id |
| `c` | category: `L` Lab, `I` Diagnostic, `P` Procedure, `M` Therapy, `C` Consult, `N` Nursing, `X` Counseling, `F` Disposition |
| `n` | display name |
| `al` | aliases/search text |
| `d` | delay minutes (>=0) |
| `iv` | IV flag |
| `inv` | invasive flag |
| `def` | default result text |
| `equivalents` | optional equivalent order ids |
| `administration` | optional administration mode |

## Privacy / debrief boundary

Case-list and search summaries must not expose: `diagnosis`, `dxk`, scoring/rule
fields, `payload_json`, or answer-bearing result/rule content. The adapter
selects only `SUMMARY_COLUMNS` for list/search rows; full payload is loaded only
for the case being run.

`search_text` is derived for case finding and must not leak diagnosis keywords.

## Validation

`scripts/ccs-schema.cjs` validates:
- `CCS_SCHEMA_VERSION` - wrong schema format/version/user_version/tables/columns
- `CCS_SCHEMA_FIELD` - missing/unknown/wrong-typed field, duplicate id/rank
- `CCS_SCHEMA_REF` - unknown order ref/group, PE system, event index, exam id
- `CCS_SCHEMA_JSON` - malformed JSON

Use the validator/packager when creating banks; do not hand-edit DBs without validation.
