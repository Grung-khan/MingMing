# Step 3 CCS exam adapter — implementation plan

**Status:** DRAFT 2026-12-24 — plan + schema for approval. No code changed yet.
**Goal:** Make MingMing able to import a single-file CCS case bank, show it in a
dedicated CCS tab, and run a USMLE Step 3 CCS-style examination whose interface
and scoring logic match the computer-based case simulation format used by the
official USMLE Step 3 practice software (`starttest.com/custom/usmle/?stpf3`).

**Non-goals (v1):** no network/clock sync, no AI chat integration, no
Procedural/3D "virtual patient" bridge, no shipping or bundling third-party case
content, no change to existing qbank/library/flashcard flows.

---

## 0. Scope and rights guardrail

1. The repository ships **code, schema and docs only**. It never ships CCS case
   data or order content.
2. The JSON material under `/home/abrarahmad/Projects/ccs-research` is research
   input. The research notes state the source content is
   `© 2026 Project IMG · All rights reserved` with no redistribution licence.
   Do not commit it, do not copy it into `tests/`, `public/local-databases/`,
   or any release artifact.
3. The packager accepts a user-provided path (inside or outside the repo) and
   writes a local SQLite resource. Tests use small synthetic, author-owned
   fixtures committed under `tests/fixtures/ccs/` with original placeholder
   text.
4. Implementation is a **native reimplementation** of the documented CCS
   state machine and work-flow; the offline mirror app is a behaviour
   reference, not code to paste. No mirror JS/CSS/HTML files enter MingMing.

---

## 1. Parity contract (what "same interface and logic" means)

The official Step 3 CCS practice interface has four top-level case actions,
a simulated patient clock separate from the real countdown, free-text order
entry, an EMR chart, a final-diagnosis phase, and a debrief. The adapter must
provide all of it:

| Area | Required behaviour |
|---|---|
| Case library | Search/filter by system, location and priority; case cards show vignette, system, setting, rank/best score; diagnosis hidden until the debrief |
| Intake | Three sequential modals: case introduction (location + clock + vignette), initial vital signs, initial history |
| Case workspace | Four actions: `Interval Hx / PE`, `Write Orders / Review Chart`, `Obtain Results / See Patient Later`, `Change Location` |
| Physical exam | 15 body-system toggles with minute costs; interval/follow-up history (2 min); findings returned in a dialog and logged |
| Orders | Free-text multi-line entry; alias matching (case-insensitive substring/token scoring, top matches); verification list; med route/administration qualifiers; duplicate/unavailable rejection; pending/active cancellation |
| Order catalogue | 620 catalog-shaped orders in 8 categories: `L` lab, `I` imaging, `P` procedure, `M` medication, `C` consult, `N` nursing, `X` counseling, `F` disposition; aliases, delay, IV/invasive flags, default result, optional equivalents/administration profile |
| Chart | Tabs: Order Sheet, Progress Notes, Vital Signs, Lab Reports, Imaging, Other Tests, Treatment Record; unread-result badge; marking a report viewed records `seenAt` for scoring |
| Clock | Simulated patient clock advances by H&P minutes, move cost, result delays and explicit "see patient later" choices (next result / in N units / at day+time / as needed); timed real countdown with last-2-minute final-orders phase; patient updates interrupt the clock unless forced |
| Location | `office`, `ed`, `ward`, `icu`, `home` with move matrix and costs; hospital-only IV/invasive orders; home no consults; unsafe discharge penalties |
| Final phase | "Case is ending" banner; final orders/cancellations without more clock time; diagnosis entry; submit & score |
| Debrief | Score ring, diagnosis match, item groups with on-time/late/missed/done, penalties, safety review, other orders, next-attempt priorities, patient update timeline, response-pathway prerequisites, unread/pending/unavailable/active lists, teaching points/clinical review/references, retry/next/list |
| Practice vs exam mode | Practice: optional 3-level study help, attempt marked assisted, untimed/10/20-minute durations. Exam: no hints and no inter-case feedback; fixed case sequence; debrief/summary only after the last case |
| Persistence | Per-case best unassisted score, completion, attempt history; resumable in-progress case; exam run state |

Style/theme note: the EMR chrome uses MingMing theme tokens (`--bg-primary`,
`--text-primary`, `--border-color`, `--accent-primary`) so all app themes and
light/dark work. The layout/flow matches the official CCS practice software;
the visual skin is native MingMing, not copied CSS.

---

## 2. Architecture overview

```
Resources tab / ZIP import
        │ manifest.json (type=ccs, adapter=ccs, primaryDb=ccs.db)
        ▼
Rust manifest validation + folder discovery ──► resource catalog entry
        │                                              │
        ▼                                              ▼
CCSAdapter (ccs-adapter.js) ◄── dbInvoke/db_query ◄── ccs.db (one SQLite file: Cases, Orders, Meta)
        │  getCCSCases / getCCSCase / getCCSOrders
        ▼
CCS screen (cs-screen.js React) ── ccs-engine.js (pure state machine)
        │                              │
        │                              └─ score()/review()/advance()/order()/exam()/move()
        ▼
ccs-progress.js (scoped localStorage: per-case rows, active snapshot, exam run)
```

- **Data** stays read-only in the imported SQLite file; the adapter only issues
  `SELECT`s through `dbInvoke` via `engineQuery` (never direct SQL from UI).
- **Engine** is a DOM-free, deterministic JS module. No React imports; usable
  from UI and Node tests identically.
- **UI** is a lazily loaded React screen (`ccs-screen.js` + `ccs.css`) wired to
  a new `NAV_MODES.CCS` tab. It consumes the adapter + engine, never raw SQLite
  rows.
- **Progress** uses the existing scoped localStorage pattern and backup/reset
  integration; it is never written into the content DB.

---

## 3. CCS database schema v1 (single file, many cases)

One imported folder contains:

```
<resourceId>/
  manifest.json
  ccs.db              # canonical case bank (SQLite 3)
```

`ccs.db` is the source of truth for all cases and the shared order catalogue.
`schema_version` lives in `Meta`; version 1 is this document.

### 3.1 SQL DDL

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

-- Optional but recommended for fast case search; adapter falls back to LIKE.
CREATE VIRTUAL TABLE CasesFts USING fts5(
  case_id UNINDEXED,
  search_text,
  tokenize = 'unicode61'
);
```

**Required `Meta` rows:**

| key | value |
|---|---|
| `schema_version` | `"1"` |
| `format` | `"mingming-ccs"` |
| `case_count` | decimal integer matching `COUNT(*) FROM Cases` |
| `order_count` | decimal integer matching `COUNT(*) FROM Orders` |

**Optional `Meta` rows:**

| key | value |
|---|---|
| `title` | display fallback; manifest `displayName` wins |
| `exam_case_ids` | JSON array of case ids in exam order (max 20); absent → first 13 by `rank` |
| `exam_minutes` | JSON array of allowed real-time minutes (e.g. `[10, 20]`); absent → `[10, 20]` |
| `created_at`, `generator` | informational |

`payload_json` is the canonical CCS object (the same shape the CCS engine
consumes); indexed columns are a read model derived from it. The packager
must set both columns and payload consistently; the runtime validates the
payload and rejects a mismatching `id`/`rank`/required field.

### 3.2 Canonical case payload fields

Required fields (all 205 observed reference cases have them):

| Field | Type | Meaning / validation |
|---|---|---|
| `id` | string slug | matches `Cases.id`, non-empty, unique |
| `rank` | integer ≥ 1 | unique within bank; dashboard order |
| `sys` | string | system label (Cardiology, Pulmonology, …) |
| `loc` | `"ed"` \| `"office"` | starting location |
| `st` | integer minutes | start clock offset from midnight (e.g. 500 = 08:20) |
| `pt` | `[name, age, sex]` | patient identity; `age` integer years |
| `vig` | string | vignette |
| `v` | 5 strings | initial vitals `[T, HR, BP, RR, SpO2]`; trailing `!` marks abnormal |
| `hx` | string | initial history |
| `px` | object string→string | case-specific physical-exam finding by system id |
| `r` | object orderId→string or variant[] | result text; variant objects are `{x, ...condition}`; see 3.4 |
| `k` | `[orderGroup, targetMinutes, weight, label][]` | key management actions |
| `pe` | space-separated system ids | required physical exam items (2 pts each) |
| `x` | space-separated order groups | required counseling items (2 pts each) |
| `ok` | space-separated order groups | orders explicitly allowed/not penalised |
| `bad` | `[orderGroup, penalty, message, condition?][]` | harmful orders; optional condition object |
| `dest` | `[location, targetMinutes, weight, eventIndex?] \| null` | required destination move; optional stability event gate |
| `unsafe` | space-separated locations | unsafe disposition locations (8-pt penalty) |
| `ev` | event[] | timed patient events; see 3.4 |
| `end` | integer | case end minute on simulated clock |
| `dx` | string | diagnosis shown in debrief |
| `dxk` | pipe-separated keywords | diagnosis keyword matching (`a|b|c`) |
| `tp` | string | teaching points |

Optional fields (present in reference corpus; preserve and score where the
engine supports them):

| Field | Type | Notes |
|---|---|---|
| `reassessment` | `{test, system, reviewOptional?}` | after `responseEvent`: result seen + repeat exam of system + interval history |
| `responseEvent` | integer | index into `ev` for post-treatment response milestone |
| `responseCore` | string[] or string[][] | order groups required for response pathway; `review()` statuses |
| `clinicalReview` | `{reasoning, differential, endpoint}` | debrief "Understand this case" |
| `hintSteps` | string[] (3) | practice-only hints |
| `pxAfter` | system → variant[] | conditional repeat-exam findings |
| `seq` | `[firstGroup, secondGroup, message, penalty?][]` | sequencing penalties |
| `resultBefore` | `{test, treatment, afterEvent?, message, penalty?}[]` | result-review-before-treatment penalty |
| `serialTests` | orderId[] | repeat serial tests after event index 2 all-group |
| `monitoringRules` | `{ids, after[], delay, label, w?}[]` | serial monitoring points |
| `repeatRules` | `{id, count, gap, w?, label, afterEvent?}[]` | repeat-treatment points |
| `repeatPenalties` | `{id, count, gap, w?, label, afterEvent?}[]` | over-repeat penalties |
| `combinationRules` | `{groups[], minimum, alternative?, w?, label}[]` | combination management points |
| `expectedRoutes` | `{orderId: route[]}` | med route mismatch penalty (4 each) |
| `stopRules` | `{id, why}[]` | home-med stopping points |
| `stopOrderMap` | `{orderId: id \| id[]}` | ordering one stops another active med; adds completed action |
| `initialMeds` | `{id, route, administration}[]` | pre-existing active meds at case start |
| `dischargeAfter` | integer event index | discharge-home before milestone penalty (8) |
| `pef` | string | peak-flow special result |
| `vx` | string | extra vital row text |
| `ageDays` | integer | infant age days for display |
| `focused` | boolean | if true, unmodeled PE systems say "not modeled" instead of default normal text |
| `modelNote`, `expanded` | string / boolean | teaching/debrief metadata |
| `clinicalSources` | `{title, url}[]`, `clinicalReviewed` | debrief references |
| `furtherReading` | `{title, url}[]` | debrief further reading |
| `followupTeaching`, `responseTeaching` | strings | debrief teaching paragraphs |
| `caseCoverage` | object of booleans | authoring metadata (`history`, `examination`, `results`, `management`, `trajectory`, `clinicalReview`, `hints`) |
| `hintSteps`, `contentVersion`, `auditVersion` | strings/array | informational; preserve |

Unknown keys must be rejected by the validator with the field name and case
id; future fields require a `schema_version` bump. `null` is allowed only for
`dest`; omission is preferred elsewhere.

### 3.3 Order catalogue payload fields

Each `Orders` row has `payload_json` with:

| Field | Type | Column mapping |
|---|---|---|
| `id` | string slug | `Orders.id` |
| `c` | `L/I/P/M/C/N/X/F` | `category` |
| `n` | display name | `name` |
| `al` | lowercase alias string | `aliases` |
| `d` | delay minutes ≥ 0 | `delay_minutes` |
| `iv` | boolean | `is_iv` (0/1) |
| `inv` | boolean | `is_invasive` (0/1) |
| `def` | default result text | `default_result` |
| `equivalents` | string[] optional | order-id aliases expanded transitively |
| `administration` | `{routes: string[], fluid: boolean, defaultType: "once"\|"continuous"}` optional | med route/administration profile |

Valid routes: `EP IA IM IN IV OP OT PO RE SL SQ TP VA`. The reference
catalogue uses `IN`, `IV`, `IM`, `SQ`, `PO`, `SL`, `TP`, `RE` for `routes`.
`fluid: true` requires continuous administration. `iv: true` is rejected in
`office`/`home`; consult category `C` is rejected at `home`.

### 3.4 Condition grammar (results, events, rules)

Conditions are JSON objects; all present keys are AND-ed.

Common result-variant keys: `x` (output text, required), `t` (minimum elapsed
minutes), `af` (after order group arrives / completed), `dt` (minutes after
`af`/anchor), `un` (unless order group placed by time), `afterEvent` (index
into `ev`), `all` (every group completed), `ifActive` (order group active),
`requiresSequence`, `requiresReviewedSequence`, `ifn` (order must be placed),
`unlessAll`, `unlessEvent`, `unlessRepeat`, `repeat`, `startedBy`,
`unlessStartedBy`, `beforeElapsed`.

Event objects in `ev` use `at` (minute), `af` + `dt`, `all` + `dt`,
`afterEvent` + `dt`, `un`/`ifn` gating, `v` (5-element vitals update; empty
string = unchanged; `!` abnormal), `vx` (extra vitals text), `m` (patient
update message), `crit` (boolean critical banner), `quiet` (boolean no
interrupt), plus the same condition keys for alternate timing.

Validation rules:

1. `Meta.format === "mingming-ccs"`, `Meta.schema_version === "1"`, required
   tables/columns present, `Meta.case_count`/`order_count` match row counts.
2. Every `case.id`/`rank` unique and valid; `payload_json` parses and passes
   the strict v1 validator; payload `id` equals row `id` and `rank` equals row
   `rank`.
3. Every order group id referenced by `r`, `k`, `x`, `ok`, `bad`, `ev` gates,
   `seq`, `resultBefore`, `monitoringRules`, `serialTests`, `repeatRules`,
   `repeatPenalties`, `combinationRules`, `expectedRoutes`, `stopRules`,
   `stopOrderMap`, `initialMeds`, and `pef` resolves to an `Orders` row
   (except engine literals `vs`, `pef`, `home_*` may be order rows too).
4. Every `pxAfter` system key and `pe`/`reassessment.system` token is one of
   the 15 engine PE system ids: `gen skin heent neck lymph chest cv breast abd
   gu rectal ext msk neuro psych`.
5. Event indices (`responseEvent`, `dischargeAfter`, `afterEvent`,
   `requiresReviewedSequence.afterEvent`, `dest[3]`) are in range for `ev`;
   `caseCount` fields and nonnegative numbers are bounded.
6. Unknown categories, routes, locations, or payload keys → export/import
   rejection with `CCS_SCHEMA_*` code, never a silent drop.

### 3.5 Manifest example

```json
{
  "manifestVersion": 1,
  "resourceId": "ccs-core",
  "displayName": "CCS Case Bank",
  "type": "ccs",
  "publisher": "Local",
  "adapter": "ccs",
  "version": "1",
  "packagedAt": "2026-12-24T00:00:00Z",
  "sizeBytes": 123456,
  "tags": ["USMLE Step 3", "CCS"],
  "primaryDb": "ccs.db",
  "description": "Imported CCS case bank."
}
```

`sizeBytes`/`packagedAt` are informational (no checksum/verification gate per
existing manifest policy). `resourceId` must equal the ZIP top-level folder
name, as with every resource today. No manifest `publisher`-based skin routing
is added; the CCS tab owns its UI.

---

## 4. Packager / validation tool

New `scripts/build-ccs-db.cjs` (Node 22 `node:sqlite` `DatabaseSync`, no new
dependencies; package is `"type": "module"`, so a `.cjs` script like existing
tools):

```
node scripts/build-ccs-db.cjs \
  --cases <dir-of-json | cases.json> \
  --orders <orders.json> \
  --id <resource-id> \
  --name "<Display Name>" \
  --out <output-folder> \
  [--font? no] [--exam-case-ids id1,id2,...] [--exam-minutes 10,20]
```

- Reads per-case JSON files (sorted by `rank`), or an aggregate array
  (`cases.json`), plus an orders object/array. Rejects duplicate ids/ranks.
- Validates all rules in §3.4 before writing. Exit non-zero with a list of
  errors (file/case id/field), never writes a partial DB.
- Writes `<out>/<id>/ccs.db` using a temporary file then atomic rename; builds
  `Meta`, `Cases`, `Orders`, optional `CasesFts`.
- Writes `<out>/<id>/manifest.json` with computed `sizeBytes`, current UTC
  `packagedAt`, `type: "ccs"`, `adapter: "ccs"`, `primaryDb: "ccs.db"`, tags.
- Prints counts (cases, systems, locations, orders) and instructs the user to
  zip the folder for Resources → Import.
- Optional `--refresh-manifest` mode updates `manifest.json` metadata from the
  DB without rewriting cases.
- Tests run against synthetic fixtures only; the real `/ccs-research` path is
  neither referenced nor read by tests or build scripts.

Shared validator: `scripts/ccs-schema.cjs` (or `public/assets/ccs-schema.js`
if the adapter also needs browser validation). Export
`validateCcsCase(caseObject, orderMap)`, `validateCcsOrder`,
`validateCcsPayload`, and error constructors with stable codes
`CCS_SCHEMA_VERSION`, `CCS_SCHEMA_FIELD`, `CCS_SCHEMA_REF`, `CCS_SCHEMA_JSON`.

---

## 5. Import, manifest, adapter and tab integration

### 5.1 New vocabulary

| Concept | Value | Where |
|---|---|---|
| `DB_TYPE` | `ccs: "ccs"` | `public/assets/platform-keys.js` |
| `ADAPTER_KEY` | `CCS: "ccs"` | `platform-keys.js` |
| `ADAPTER_FAMILY` | `CCS: "ccs"` | `platform-keys.js` |
| `MANIFEST_TYPES` (Rust) | add `"ccs"` | `src-tauri/src/resource_manifest.rs` |
| `MANIFEST_ADAPTERS` (Rust) | add `"ccs"` | `resource_manifest.rs` |
| manifest type↔adapter | `("ccs","ccs") => true` | `check_type_adapter_pairing` |
| category/catalog | `"ccs-cases"` | Rust discovery/import + JS catalog paths |
| `NAV_MODES` | `CCS: 18` | `public/assets/screen-modes.js` |

No legacy name-sniff fallback is added for CCS: a CCS resource must carry a
manifest with `"type":"ccs","adapter":"ccs"`. Without a manifest the existing
qbank fallback remains untouched.

### 5.2 Rust + discovery

- `src-tauri/src/resource_manifest.rs`: extend type/adapter arrays, pairing
  check, unit tests for accept/ccs mismatch rejection.
- `src-tauri/src/commands.rs`: `list_local_databases` maps manifest
  `type:"ccs"` → `category:"ccs-cases"`, `type:"ccs"`; import mapping same;
  no other import changes (ZIP extraction/validation generic).
- Audit every discovery/catalog path and keep them in lockstep:
  `src-tauri/src/commands.rs`, `vite.config.js` dev index, 
  `scripts/generate-db-index.cjs`, `public/assets/unified-resource-manager.js`,
  and the Android discovery bridge if it duplicates category mapping (grep
  for existing `"flashcards"`/`"question-banks"` pairings).
- `public/assets/unified-resource-manager.js`: `buildImportedResource` must
  preserve `type:"ccs"`, category `"ccs-cases"`, manifest verbatim, adapter
  `"ccs"`, platform fallback `"other"`; `resourceType` returns `"ccs"` when
  manifest type is ccs. Browser/PWA ZIP import uses `manifest.primaryDb` as
  it already does.

### 5.3 Adapter registry and service

New `public/assets/ccs-adapter.js`:

```
export class CCSAdapter extends BaseSessionAdapter {
  async getMetadata(config)          // {title, caseCount, orderCount, systems, schemaVersion}
  async getCCSCases(config, opts)    // {cases: summary[], systems: {name,count}[], meta}
  async getCCSCase(config, caseId)   // validated full canonical case object
  async getCCSOrders(config)         // {orderId: canonicalOrder}, cached per dbId
  async getCCSSystems(config)        // {name: count}
  async search(config, query, limit) // case summaries matching vignette/system/diagnosis? (diagnosis only in practice? see below)
}
```

- All DB access through `engineLoad`/`engineQuery` from `session-services.js`
  (which wrap `dbInvoke("db_query", …)`); never hand-roll `invoke` in UI.
- `getCCSCases` returns only list fields; must **not** expose `dx`, `dxk`,
  `tp`, `clinicalReview`, `r`, `k`, `bad`, `ev` in the dashboard payload.
  `getCCSCase` returns full payload for the active case; kept in RAM only for
  the current case. `getCCSOrders` fetched once and cached for 1h per dbId.
- Validate schema version/format/tables at `getMetadata`; throw/render a
  clear "Unsupported CCS database schema (expected mingming-ccs v1)" error
  on mismatch, missing tables, bad JSON, or invalid case refs.
- Search: use `CasesFts` if present, else `LIKE` over `search_text`/`system`;
  limit 100, order by rank. Dashboard filtering by system/location/priority
  can be SQL or in-memory over the summary list (small: hundreds of cases).
- Register in `settings-config.js`:
  - `adapterKeyFor`: `if (manifestAdapter === "ccs") return ADAPTER_KEY.CCS;`
  - `initialize()`: lazy import `CSAdapter` (correct name: `CCSAdapter`) and
    `adapters.set(ADAPTER_KEY.CCS, new CCSAdapter())`
  - `MANIFEST_TYPE_TO_DB_TYPE.ccs = DB_TYPE.CCS`
  - config `type: DB_TYPE.CCS`; keep `adapterKey: "ccs"`; `schema` is derived
    from the CCS schema/`Meta`, not the qbank column guess.
- Add CCS methods to the unified database service facade (exported `qn`):
  `getCCSCases(dbId, opts)`, `getCCSCase(dbId, id)`, `getCCSOrders(dbId)`,
  `getCCSSystems(dbId)`, `searchCCS(dbId, query, limit)`, each resolving via
  `resolveAdapter(dbId, method)`. Add corresponding `FAMILY_BY_METHOD` entries
  in `platform-keys.js` (family `ccs`), and include `getMetadata`/`search`.
- `session-services.js` must not import the new adapter (no cycle); only
  `settings-config.js` registers it. Update exports/imports and run
  `node scripts/check-exports.cjs`.
- Resource manager screen (`resource-manager-screen.js`) and Home/Resources
  counts: show a `CCS Cases` group/category for `type:"ccs"` imported
  resources; import button stays the existing Resources import flow.

### 5.4 Dedicated tab and routing

- `public/assets/screen-modes.js`: `NAV_MODES.CCS = 18`.
- `public/assets/HomeScreen.js`: add "CCS" card after Qbanks (new icon from
  vendor available icon map; label/description "Step 3 clinical case
  simulations").
- `public/assets/ui-components.js`:
  - sidebar/drawer nav includes `CCS` (`NAV_MODES.CCS`) in the same list as
    Qbanks/Flashcards;
  - router `case NAV_MODES.CCS` lazy renders new `ccs-screen.js` inside
    `FeatureWrapper`/mode wrapper, passing `onBack`, `onChromeHiddenChange`;
  - deep link `/ccs` → `NAV_MODES.CCS`;
  - screen-change/reset handling and home navigation consistent with other
    tabs; hide app chrome during an active case session via
    `onChromeHiddenChange` (like qbank sessions).
- `public/assets/index.js`: lazy import + `__vite__mapDeps` catalog entry for
  `ccs-screen.js`/`ccs.css` (follow `scripts/check-mapdeps.cjs` rules; run
  the gate). No new `vendor.js` dependency is expected; if a new package is
  added, `npm run build-vendor` is mandatory.

### 5.5 Resource discovery/empty state

`ccs-screen.js` discovers installed ccs resources by reading
`window.__LOCAL_RESOURCES__` / catalog and confirming `manifest.type === "ccs"`
(or `adapter === "ccs"`), then registers each via
`unifiedDatabaseService.registerLocalDatabase(name)` for the adapter. If
multiple banks exist, show a bank picker row; if one, open straight to its
dashboard; if none, show an empty state with "Import a CCS bank from
Resources" and a button routing to `NAV_MODES.ResourceManagement`.

---

## 6. Engine port (`public/assets/ccs-engine.js`)

Pure ES module, no DOM/React/localStorage; deterministic functions over a
plain state object. Reimplement the rules in §1/§3.4 exactly; export both a
factory (`createCCSEngine({cases, orders, peDefs, constants})`) and named
helpers for tests.

### 6.1 Constants exported

- `LOCATIONS = {office:"Office · Outpatient clinic", ed:"Emergency Dept",
  ward:"Hospital · Inpatient Ward", icu:"Hospital · ICU", home:"Home"}`
- `MOVES` matrix (any location → any other except same; costs
  `office:30, ed:30, ward:30, icu:20, home:60`)
- `PE_SYSTEMS`: 15 entries `[id, label, minutes, defaultText]` in the exact
  order and minute costs (`gen 1, skin 1, heent 2, neck 1, lymph 1, chest 2,
  cv 2, breast 3, abd 3, gu 5, rectal 3, ext 1, msk 2, neuro 5, psych 3`)
- `CATEGORY_LABELS = {L:"Lab", I:"Diagnostic", P:"Procedure", M:"Therapy",
  C:"Consult", N:"Nursing", X:"Counseling", F:"Disposition"}`
- `ROUTES` map for med qualifier UI (`EP, IA, IM, IN, IV, OP, OT, PO, RE, SL,
  SQ, TP, VA` with labels)
- `MOVE_COST`, `FINAL_PHASE_MINUTES = 120`

### 6.2 State and actions

`start(caseObj)` state:

```
{
  c: caseObj, t: 0, loc: case.loc, orders: [], pe: {}, log: [], v: vitalsObj,
  extraV: null, examHistory: [], historyReviews: [], fired: {},
  moves: [{t:0, to:case.loc}], status: "", phase: "run", dx: "",
  interrupt: null, completedActions: [],
  learningMode: "exam"|"practice", hints: 0, hintOpen: false,
  startedAt: epochMs|null, durationMinutes: 0|10|20,
  realDeadline: epochMs, finalDeadline: epochMs
}
```

Actions (all mutate/return pure results; UI drives React state from returned
deep-cloned/immutable snapshot or reducer, not direct mutation):

| Function | Behaviour |
|---|---|
| `searchOrders(q, location)` | trim/lowercase; ≥3 chars; token AND over aliases; score token at start=3/space boundary=2/mid=1; top 12 sorted by score then name; returns order objects |
| `alts(idOrPipe)` | expand `a|b` plus `orders[id].equivalents` transitively for equivalence matching |
| `canOrder(state, id)` | unknown order; `iv && loc in {office,home}`; consult `C` at home; returns error string or `""` |
| `order(state, id, opts)` | validate; require route/administration when profile exists; route in allowed list; once/continuous; fluid requires continuous; IV route not office/home; stopOrderMap stops active meds and records completed action; duplicate pending/active rejected ("Already ordered — result pending."); push rec `{id, at, ready: at+delay, x:false, seen:false, route, administration, effective}`; route mismatch vs `expectedRoutes` marks `effective:false` + `routeIssue`; immediate result if delay 0; log order; reject if phase done |
| `cancel(state, recOrIndex)` | reject if done/cancelled/stopped; pending not ready → `x=true`, log cancel; active M/N continuous → `stoppedAt=t`, log discontinued, process stopOrderMap reverse actions |
| `reveal(state, rec)` | sets result text (route-mismatch placeholder; else `resultText`); logs result for L/I/P/C or case-specific `r`; marks nothing as seen yet |
| `resultText(state, id, at)` | case `r[id]` or equivalent; string or evaluated variant array (last matching variant wins); fallback `vs` vitals string; `pef` text; L/I unmodeled disclaimer; else `orders[id].def` |
| `exam(state, systems[])` | for each valid PE system: cost += minutes; text = px[system] or focused disclaimer or default; apply `pxAfter` matching variants; record first-exam time per system; push examHistory; log; `advance(state, cost, force=true)`; returns `[label,text][]` |
| `intervalHx(state)` | log interval history/status/hx2 default; `historyReviews.push(t)`; `advance(state, 2, true)` |
| `advance(state, mins, force=false)` | target=min(end, t+mins); loop: next event in (t,target]; reveal results due ≤ stopAt; set t=stopAt; fire event, set interrupt unless quiet; if interrupt && !force break; when t≥end → phase `"final"`, log ending message |
| `advanceToNextResult(state)` | next pending result ready or next event/end; advance by max(1, delta) |
| `nextResultTime(state)` | min ready among pending orders or null |
| `move(state, to)` | reject unless phase run and allowed; set loc, push moves, log, `advance(MOVE_COST[to], true)`, home log; returns error/ok |
| `endNow(state)` | run→final, log user ended |
| `finish(state, dx)` | set dx/phase done, log, return `score(state)` |
| `score(state)` | see 6.3 |
| `review(state)` | only done; see 6.4 |
| `clock(state, t?)` | `"Day D HH:MM"` from `st + (t??state.t)` |
| `vitalsString(state)` | "T … · HR … · BP … · RR … · SpO2 … [· extra]" |
| `dxMatch(dx, caseObj)` | lowercase; `dxk` or `dx` split `|`; every word >2 chars must be substring of entered diagnosis (or exact short phrase match) |

Timed-case helpers (pure, UI calls on interval tick, not stored in engine):
`remainingSeconds`, `enterFinalPhase` (when countdown ≤120s in run),
`expireFinalPhase` (finish with current diagnosis at 0), duration 0 = untimed.

### 6.3 Scoring (`score`)

Exact rubric parity with §1:

- **Key actions (`k`)**: `placedAt` = earliest non-cancelled, effective,
  non-preexisting order/action in alias group. Possible += weight; missed 0;
  placed ≤ target full weight (`on time`); later half (`late`). Item group
  `Management`.
- **Combination rules**: count groups placed; pass if count ≥ minimum or
  alternative placed; weight default 4; group `Management`.
- **Physical exam (`pe`)**: 2 each; done if `state.pe[system] != null`.
- **Counseling (`x`)**: 2 each; placed.
- **Destination (`dest`)**: required move time; 0 if not moved; full by
  target, half late; if stability event index present and not fired ≤ arrival
  → 0 + 5 penalty "Moved before stable"; item group `Location`.
- **Unsafe/early discharge**: each move to `unsafe` → 8 penalty; `home` before
  `dischargeAfter` event fired → 8 penalty.
- **Sequence (`seq`)**: if second placed and first missing or first + gap >
  second → penalty (default 3).
- **Result-before-treatment (`resultBefore`)**: treatment placed without a
  seen matching test result before it (respect optional afterEvent) → penalty.
- **Bad orders (`bad`)**: if any non-cancelled matching order placed (and
  optional condition true) → penalty; also excluded from invasive penalty.
- **Unindicated invasive**: first 3 non-cancelled `inv` orders not in key/ok/
  bad groups → 2 penalty each.
- **Reassessment**: only if `responseEvent` fired? Always add test-seen item,
  reviewed `reassessment.test`, `seen=true`; follow-up checks (repeat exam of
  `reassessment.system` at/after response event; interval history at/after
  response event) only count when response event fired; `reviewOptional`
  removes test item; 4 points each.
- **Monitoring rules**: order in group placed ≥ anchor `groupTime(after) +
  delay` and `seen`; weight default 3.
- **Repeat rules**: `repeatTime` requires count occurrences of alias group
  after optional event anchor separated by ≥ gap; weight default 4; items only
  if `afterEvent` absent or fired.
- **Repeat penalties**: if repeatTime matches → penalty default 4.
- **Serial tests**: each id, variant last `dt` delay, anchor
  `groupTime(c.ev[2].all)` (reference behaviour; guard missing/short `ev`
  safely), order placed ≥ anchor+delay and seen; 3 points.
- **Route issues**: each non-cancelled order with `routeIssue` → 4 penalty.
- **Stop rules**: home med stopped via `stoppedAt != null`; 4 points each.
- **Total**: `pts = possible ? round(100*earned/possible) : 0`; penalty sum;
  `total = clamp(0, 100, pts - penalty)`; return
  `{total, base: pts, penalty, items, pen, dxOk}`.
- Item shape `{grp, label, st, at?, by?, w, got}` with statuses matching UI
  tags: `on time|late|missed|done|not done|too early (not yet stable)`.
- `pen` entries `[message, points]`.

Edge-case rule: reproduce reference behaviour for `serialTests` event anchor;
add guards so malformed cases cannot throw. Document any divergence in tests.

### 6.4 Review (`review`)

Return:
- `priorities`: top 5 items with `got < w`, sorted by lost points desc then
  target time; includes group/label/st/at/by/w/got.
- `updates`: log entries of kind `update`/`crit`.
- `unread`: non-cancelled L/I results with text and `!seen`; `pending`:
  results without text; `unavailable`: text contains "not modeled".
- `active`: non-cancelled continuous orders without `stoppedAt`.
- `response`: `{reached: fired[responseEvent]!=null, requirements:[{label,
  status, ready}], explanation}` where requirements from `responseCore`
  (or `ev[responseEvent].all`), statuses `completed|pending|not ordered|
  route mismatch|discontinued|cancelled`, explanation chosen from the three
  reference branches.

### 6.5 Engine tests

`tests/electron/ccs-engine.test.cjs` with synthetic fixture cases covering:
vitals/clock, canOrder location rules, med route/administration validation,
duplicate rejection, delayed result, advance/interrupt/fired events, PE cost
and `pxAfter`, interval history, location costs/home, final phase, each
scoring item (on-time/late/missed, combination, seq, resultBefore, bad,
invasive, reassessment, monitoring, repeat/repeatPenalty, serial test,
stopRule/stopOrderMap, route mismatch, dest/stability, unsafe/dischargeAfter),
diagnosis match, review statuses. Include deterministic step-by-step
expectations (not snapshot-only) and no dependency on `ccs-research`.

---

## 7. UI plan (`ccs-screen.js` + `ccs.css`)

One lazy-loaded React module tree; split components inside or into
`ccs-case-view.js` if the file grows past the qbank split threshold. Use
React hooks and existing UI primitives (`ConfirmationModal`, toast, theme
tokens); modals are accessible dialogs (role dialog, focus trap, Esc close
where non-destructive) and mobile-responsive.

### 7.1 Dashboard

- Header: bank title (manifest displayName), case/system counts, installed
  bank picker if >1.
- Hero/controls: mode select Practice / Exam; format 10 / 20 / Untimed;
  completion/score summary (completed, best unassisted average, must-know
  #1–25 progress only if rank tiers used; label as practice priorities, not
  exam frequency); search input; sort (rank / popular? v1: rank + completion);
  location filter (All/Office/Emergency); system filter; must-know checkbox
  (rank ≤ 25); Random case button.
- Case cards: rank, priority stars/badge, location tag, system, vignette
  excerpt, best score or New; click opens case. No diagnosis/scoring
  internals in card.
- Resume banner if an active case snapshot exists (continue or discard).
- Empty state if no CCS bank installed (route to Resources).

### 7.2 Pre-case intake

For a selected case: sequential modals:
1. Case Introduction — clock/location + vignette;
2. Initial vital signs — T, HR, BP (split systolic/diastolic), RR, SpO2,
   extra `vx`; abnormal `!` highlighted;
3. Initial history — `hx`.

Then workspace. Back to library confirms discarding an in-progress case if
orders/history/clock > 0. Practice help indicator visible only in practice
mode.

### 7.3 Case workspace (starttest parity)

- Header: back-to-library, title "Computer-based Case Simulation", reverse
  color toggle + text size A buttons (optional, mirror parity), real timer
  line ("Maximum allotted real time … / untimed" + countdown + final-orders
  timer), simulated elapsed clock.
- Top action bar (4 buttons, with notifications):
  1. `Interval Hx or PE` → PE panel with 15 checkboxes + minute labels +
     interval history toggle, OK/Clear; confirm modal showing total minutes
     and resulting clock; then findings modal (formatted `{…}` highlights,
     newlines) and log entries.
  2. `Write Orders or Review Chart` → Chart view with 7 tabs; default Order
     Sheet; unread result badge.
  3. `Obtain Results or See Patient Later` → Reevaluate dialog: calendar
     day/time, "in N minutes/hours/days/weeks", "with next available result",
     "call/see me as needed" (+/− validation); run advance, show interrupts
     and new-result panel.
  4. `Change Location` → inpatient/outpatient tiles, disabled current/invalid,
     confirm for home discharge; move cost advances clock.
- Patient update banner: noncritical vs critical styling, clock time,
  dismiss; interrupts clock until dismissed unless forced advance continues.
- Order flow: free-text textarea placeholder `enter your orders here… (one
  per line)`, split on newline/comma/semicolon, min 3 chars; for each line
  search matches; Verification modal shows line, ranked candidate list
  (click selects; Confirm Orders / Cancel / Broaden Search), no match
  message; if selection has administration profile → qualifier modal route +
  once/continuous (no once for fluid, explanatory copy); place order, toast
  success/error, proceed to next queued line. Keep a compact quick-pick
  category browser optional but free-text is primary. Add cancel pending or
  discontinue active treatment from Order Sheet (confirm; only pending or
  continuous M/N can cancel/stop).
- Chart tabs:
  - Order Sheet: table Order / Route / Frequency / Order Time / Report Time
    (cancelable rows clickable; cancelled/discontinued dimmed).
  - Progress Notes: log table Note/Time/Details all entries.
  - Vital Signs: current clock + vital table with abnormal highlights and
    extra vitals.
  - Lab Reports / Imaging / Other Tests: classification by category `L` vs
    name regex for imaging (`IMG` list from mirror: x-ray, CT, MRI, US,
    echo, etc.; use order category `I` for imaging and non-L/I/P etc. mapping),
    results sorted newest first, bold highlight `{…}`, timestamp; **mark
    `seen=true` and `seenAt=state.t` when tab renders visible results**;
    pending count hint.
  - Treatment Record: M/N/X/F orders with route, administration, time,
    status (Cancelled/Discontinued/Given once/Active).
- Final phase banner: "The case is ending" + text, diagnosis input
  (optional reflection) + Submit & score; no clock advances; orders/cancels
  still allowed. Timed: when countdown ≤120s in run enter final phase; countdown
  0 => finish with entered diagnosis. Exit Case button confirms end now.
- Practice help panel: button cycles hint level 1–3 showing `hintSteps` or
  generic guidance; confirms switching from exam to practice; marks attempt
  assisted (hints > 0); hidden/disabled in exam mode. Not part of exam.
- Styling: dense EMR desktop layout, scrollable chart pane, responsive single
  column on mobile, safe-area paddings, all themes, reduced-motion friendly,
  no horizontal overflow at 360px.

### 7.4 Debrief/report

Matches §1: score ring color bands (≥80 green, ≥60 amber, else red); attempt
label (practice no hints / assisted N hints / exam unassisted); diagnosis +
dxOk badge; base % and penalty; item groups with status; penalties list;
debrief groups (completed on target / missed / late); safety review; other
orders collapsible; "Your next-attempt priorities" from review; "What
happened to your patient"; response requirement list/explanation; close the
loop (unread/pending/unavailable/active); teaching points + reassessment and
response teaching + clinical review sections + references/further reading;
timeline collapsible; Retry / Next case / Case list.

### 7.5 Exam mode

- Dashboard starts a run from `Meta.exam_case_ids` or first 13 by rank;
  duration choice 10/20 from `Meta.exam_minutes`; confirm start (new attempt
  replaces old).
- Runner shows "Case N of 13" progress; no hints; after each finish, capture
  score/dx/summary and immediately show next-case intro, **no debrief between
  cases**; interruption prompt allows restart current case from beginning.
- After last case: summary with average score, per-case rows, expandable
  debriefs (stored locally), return to dashboard. Exam run state persisted so
  reload resumes; finishing/discarding updates attempt history.

---

## 8. Progress, persistence and backup

New `public/assets/ccs-progress.js` (scoped localStorage like qbank progress;
keys in `LS_KEYS` in `constants.js` — no key literals in feature modules):

- Per-case row key:
  `<scoped key>_<userId>_<bankId>__<caseId>` (same `_`/`__` separator rules
  as existing progress so backup rescope keeps bank identity). Value:
  `{best, bestAssisted?, completed:true, attempts: n, lastAt, mode, hints}`.
  Best score only from unassisted attempts; completed includes assisted.
- Bank meta row:
  `<scoped key>_<userId>_<bankId>`: `{completed, attempts, systems:{...},
  bestAverage, updatedAt}`. Use `safeLocalStorage.entriesWithPrefix` for
  enumeration, `getProgressScopeId()` for user scope.
- Active case snapshot:
  `<scoped key>_<userId>_<bankId>__active` storing `{caseId, stateJson,
  durationMinutes, learningMode, realRemainingSec, savedAt}`; debounce/throttle
  saves (e.g. on action + visibilitychange), clear on finish/discard; cap
  storage failure gracefully (toast/warn, continue in RAM).
- Exam run:
  `<scoped key>_<userId>_<bankId>__exam` storing `{attemptId, ids[], index,
  durationMinutes, results:{caseId:{score,dx,dxOk,debriefJson,at}},
  currentCaseState?}`; clear after summary dismissed.
- Register new LS keys in `constants.js` and include CCS keys in
  `ui-components.js` backup export (`getQbankProgress`/backup plan) and
  reset/clear paths so user backups include CCS progress and reset clears it.
  Existing backup format gains an optional `ccsProgress` bag; old backups
  restore unchanged (missing key = no-op).
- Quick resume (optional v1.1): add to `quick-resume.js` only if time; v1
  resume banner on CCS dashboard is sufficient.

---

## 9. Implementation phases and file ownership

One concern per phase; every commit needs `npm run gate` green and author
`GulRungKhan <gulrungkhan@mingming.app>`; stage only that phase's files.

### Phase 0 — Schema, validator and packager

Files: `docs/superpowers/plans/2026-12-24-ccs-exam-adapter-plan.md` (this),
new `scripts/ccs-schema.cjs`, `scripts/build-ccs-db.cjs`,
`tests/fixtures/ccs/` synthetic fixtures,
`tests/electron/ccs-schema.test.cjs`.

Acceptance:
- `node scripts/build-ccs-db.cjs --cases tests/fixtures/ccs/cases.json
  --orders tests/fixtures/ccs/orders.json --id ccs-fixture --out /tmp/ccs-out`
  creates `ccs-fixture/ccs.db` + valid `manifest.json`.
- Invalid cases (dup rank/id, unknown order ref, bad schema version, unknown
  payload key, out-of-range event index) fail with readable errors and no
  output DB.
- Unit tests pass.

### Phase 1 — Manifest vocabulary, discovery and adapter plumbing

Files: `src-tauri/src/resource_manifest.rs`,
`src-tauri/src/commands.rs`, `vite.config.js`,
`scripts/generate-db-index.cjs`, `public/assets/platform-keys.js`,
`public/assets/unified-resource-manager.js`,
`public/assets/ccs-adapter.js`, `public/assets/settings-config.js`,
`public/assets/session-services.js` only if helper export needed,
resource-manager UI category labels, tests for manifest + adapter.

Acceptance:
- Manifest `type:"ccs", adapter:"ccs"` validates in Rust and JS; mismatched
  pairing rejects with existing `ZIP_MANIFEST_INVALID`.
- Imported ZIP appears under `ccs-cases` category with manifest intact and
  `adapter:"ccs"`.
- `registerLocalDatabase` config gets `type:"ccs"`, `adapterKey:"ccs"`.
- `CCSAdapter` reads fixture DB via mocked/real dbQuery; returns summaries
  without hidden answer fields, full case with orders, caches orders, rejects
  bad schema with clear error.
- `node scripts/check-exports.cjs` and `check-imports.cjs` pass.

### Phase 2 — Engine port + tests

Files: `public/assets/ccs-engine.js`,
`tests/electron/ccs-engine.test.cjs` (synthetic fixtures only).

Acceptance:
- §6.2–6.4 functions implemented, no DOM/localStorage imports.
- All engine tests pass; cases from reference corpus can be loaded manually
  in dev parity harness (not shipped) without engine exceptions, and parity
  checks match reference outcomes for representative cases (in-line, not
  committed).

### Phase 3 — CCS tab, dashboard, case workspace (practice)

Files: `public/assets/screen-modes.js`, `HomeScreen.js`,
`ui-components.js`, `index.js`, `public/assets/ccs-screen.js`,
`public/assets/ccs-case-view.js` (if split), `public/assets/ccs.css`,
`public/assets/ccs-progress.js`, `constants.js`, `ui-components.js` backup,
tests/Playwright script.

Acceptance:
- Home card + sidebar tab + `/ccs` deep link reach CCS screen; empty state
  routes to Resources when no bank.
- Dashboard filters/search/random/resume work; opening a case runs intake →
  workspace → final diagnosis → debrief with full parity checklist §7.1–7.4.
- Clock countdown/timed final phase, free-text orders, PE, chart tabs, seen
  timestamps, location moves, patient updates, help practice-only, progress
  rows and active snapshot persist; reload resumes/discards correctly.
- Playwright MCP sweep at desktop wide + 360px mobile with a temporary
  fixture bank: no console errors, no overflow, all tabs/actions reachable,
  theme toggles pass.

### Phase 4 — Exam mode, summary and debrief storage

Files: `ccs-screen.js`/`ccs-case-view.js` additions,
`ccs-progress.js`, tests.

Acceptance:
- Exam run uses `Meta.exam_case_ids`/default first-13, 10/20 min, no hints /
  no inter-case feedback, per-case capture, summary + expandable debriefs at
  end, resume after reload, discard/restart works.
- Practice vs exam state labels and scoring best-score rules verified.

### Phase 5 — Verification, docs and release gate

- Run `npm run gate` (all 8 steps); run Rust tests for manifest module;
  build synthetic fixture zip and verify Tauri import + discovery + opening
  in `tauri:dev` (Playwright cannot exercise Tauri ZIP import; note manual
  verification).
- Update `docs/ADAPTER_AND_SESSION_MODE_AUDIT.md` (new family/adapter keys,
  family-by-method), `docs/SUPPORTED_FORMATS.md` (CCS schema/packager pointer),
  `docs/ADAPTER_SYSTEM.md`, `CHANGELOG.md` under unreleased.
- No case content added to repo; `git status` and packaged build contain only
  code/docs/fixtures.

---

## 10. Risks and decisions

| Risk | Mitigation |
|---|---|
| Schema drift between payload JSON and indexed columns | Packager derives columns from validated payload; adapter cross-checks id/rank/counts; schema_version gate; tests assert parity |
| Engine parity misses a rule | Port §6 rules with tests for every rule; run manual parity harness over reference corpus without committing it; log known edge quirks |
| Copyrighted content leaks into repo/release | Strict rights guardrail §0; synthetic fixtures only; no `ccs-research` path in tests/build; review staged files |
| Adding a new adapter family breaks existing qbank/library routing | Manifest `adapter` explicit; no change to legacy fallback; parity tests for existing adapter routing; run full gate |
| Discovery paths drift (Rust/JS/dev/Android) | Update all catalog mappings together (grep existing `"flashcards"` mappings); add parity test for manifest types/adapters |
| Large loss if localStorage resume fails | Snapshot guarded try/catch; warn and continue RAM; keep finished progress rows separate and resilient |
| Timed exam timer drift on tab sleep | Compute remaining from absolute deadline; on wake clamp to 0 and enter final/finish; test visibilitychange |
| `serialTests` reference anchor quirk | Preserve reference behaviour for parity; guard malformed events; document in engine test comments |
| Free-text order entry matching surprises | Match reference token scoring and alias expansion exactly; show verification list before confirm; tests for aliases/equivalents |

**Open choices with recommended defaults** (can be adjusted before Phase 3):
- Exam case count/ids: default first 13 ranked cases, overridable via
  `Meta.exam_case_ids`; recommended.
- Multi-bank: show bank picker within CCS tab; recommended.
- Active-case resume: one active case per bank, prompt on dashboard; recommended.
- Reverse-color/text-size toggles: include for parity (optional); CSS only.
- Rank tiers (#1–25 must-know, #26–80 high-yield, #81+ good-to-know): keep as
  optional display derived from rank, clearly labelled practice priority not
  exam frequency; recommended.

---

## 11. Final acceptance checklist

- [ ] `scripts/build-ccs-db.cjs` turns a directory/aggregate of CCS JSON +
  orders JSON into one `ccs.db` + `manifest.json`; validates every schema rule.
- [ ] ZIP folder imports through normal Resources import; appears under CCS
  category and dedicated CCS tab; no manifest → no CCS route.
- [ ] `CCSAdapter` is registered under `ADAPTER_KEY.CCS` with family `ccs`;
  all DB access via `dbInvoke`; metadata/list methods never leak answer fields.
- [ ] Engine matches §6 scoring/review/state behavior; tests pass.
- [ ] UI reaches StartTest parity checklist: case library, intake, 4-action
  EMR, free-text orders with verification/qualifiers, 7 chart tabs, clock
  advance/calendar/next-result, location moves, patient update interrupts,
  final diagnosis phase, debrief, practice hints, exam mode + summary.
- [ ] Progress rows, active snapshot, exam run, backup export and reset work;
  all new storage keys in `LS_KEYS`.
- [ ] `npm run gate` passes (all 8 steps), Rust manifest tests pass, Playwright
  sweep desktop/mobile passes, manual Tauri import/open verified.
- [ ] No third-party case data or mirrored app files in the working tree,
  commits or release artifacts.

---

*Plan version 1.0 — 2026-12-24. Supersedes the earlier research draft; derives
the content schema from the 205-case reference corpus structure and the
UCSS/CCS workflow rules, but ships only MingMing-native code and synthetic
fixtures.*
