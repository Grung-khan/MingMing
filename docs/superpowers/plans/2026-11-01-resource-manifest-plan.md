# v0.15 — Resource Manifests (plan, awaiting approval)

**Status:** DRAFT 2026-11-01 — plan + manifest schema for user approval before
any implementation.
**Decision scope:** what `manifest.json` looks like, where it lives, who reads
it, and what the app is allowed to guess once it exists.

## 0. Mandate (user, 2026-11-01)

1. Every resource ZIP ships a `manifest.json` **inside its folder**, beside
   the `.db` file.
2. The manifest carries everything the app needs: display name, type/category,
   publisher (→ default skin + card attribution), version/year, packaging timestamp, size, display
   tags (especially exam/board tags).
   - *Amended 2026-11-01:* sha256 and every integrity/verification check are
     REMOVED by user decision — the distribution repo explicitly states the
     user is solely responsible for what they import; MingMing ships the app,
     never the resource. No checksum gate, no published hash list, no
     `ZIP_CHECKSUM_MISMATCH`.
3. **No more guessing.** If a resource's manifest matches a known adapter, it
   is catalogued under that tab and opened with that adapter's interface.
4. The current name-sniffing recognition stays as **fallback** — never deleted
   while legacy resources import. (Hardcoded manifests / name sniffing get
   removed only once every shipped resource carries a manifest.)
5. The manifest style must be approved first; then manifests are authored for
   each installed library in `local-databases/`.

## 1. Audit recap (full report 2026-10-31)

Today the app "derives a manifest" three times and stores none of them:

| Stage | Inference point | What it answers |
|---|---|---|
| Rust import | `infer_resource_type` + `infer_platform` (commands.rs :152/:175) | type/category, platform (per-folder, ephemeral JSON) |
| JS normalise | `buildImportedResource` (unified-resource-manager :226) | type, platform, tags, legacy `isDownloaded/installed` flags — the only persisted write |
| Launch | `adapterKeyFor` + `registerLocalDatabase` (settings-config :148/:235) | adapter key, appearance skin, schema-descriptor guess |

Gaps (now documented in ROADMAP §v0.15): FlashcardViewer legacy-manifest-only
recognition, db_register stem mismatch vs resource id, Rust `usmlerx` platform
string + JS silent override, library-type name filter long tail.

## 2. Manifest file

- **Name:** `manifest.json` (exact, lowercase) at the **root of the resource
  folder** — the single top-level folder the ZIP importer already requires.
- **Encoding:** UTF-8 JSON, pretty-printed (2-space), ≤ ~4 KB. The Rust
  importer reads it during extraction; it also stays on disk after promote so
  discovery/`generate-db-index` can read it without re-zipping.
- **encoding.json untouched:** runtime copy files (assets) are not part of a
  resource manifest — only the content DB payload is.
- **schemaVersion1 is gated**: unknown fields are preserved by `metaFormat`
  clause; unknown fields on schema-upgrade are future-compat via `schemaVersion`
  bump + read-ahead consumers.

## 3. Proposed schema (APPROVAL REQUIRED)

> **Amendment 2026-11-01:** `company` and `author` are merged into one field,
> `publisher`. The schema keeps neither of the old names; `publisher` drives
> both the qbank skin and the card attribution line.

```json
{
  "manifestVersion": 1,

  "resourceId": "uworld-step2-2025",
  "displayName": "UWorld Step 2 CK 2025",
  "type": "qbank",
  "publisher": "UWorld Inc.",
  "adapter": "qbank",
  "version": "2025.1",
  "packagedAt": "2025-09-14T08:30:00Z",
  "sizeBytes": 1048576000,
  "tags": ["USMLE", "Step 2 CK", "Board Prep"],

  "primaryDb": "uworldSTEP2-2025.db",
  "files": ["uworldSTEP2-2025.db", "media/", "base/"],

  "description": "USMLE Step 2 CK question bank, 2025 edition.",
  "searchDb": null,
  "icon": "icon.png",
  "metaScheme": {}
}
```

### Field rules

| Field | Required | Rule |
|---|---|---|
| `manifestVersion` | yes | `1` only; importer rejects unknown major versions with `ZIP_MANIFEST_SCHEMA_UNSUPPORTED` |
| `resourceId` | yes | **must equal the ZIP's top-level folder name** (case-insensitive compare after `safe_resource_id`); mismatch = `ZIP_MANIFEST_ID_MISMATCH`, importer stops |
| `displayName` | yes | verbatim UI string everywhere (landing card, browser, session header); overrides `titleFromId` |
| `type` | yes | one of `qbank` \| `library` \| `flashcard`; chooses the landing tab AND the adapter family |
| `publisher` | yes | free string; **the single attribution field** (amendment 2026-11-01: it replaced the old `company` + `author` pair — neither is in the schema any more). **Decides the qbank skin** via the `publisher→appearance` table in `platform-keys.js`; an unknown publisher keeps today's default (NBME skin for qbanks). Rendered verbatim as the card attribution line. Does NOT decide library UI — see `adapter` |
| `adapter` | yes | one of `qbank` \| `article` \| `uptodate` \| `lexi-drugs` \| `flashcard` \| `visualdx`. **Approved 2026-11-01: explicit adapter wins.** The registry enforces the type↔adapter pairing and throws a clear error on mismatch. Library opening UI is decided HERE, not by `publisher`: `article` = the general library adapter (today's uworld/amboss TOC+docs reader), `uptodate` = the article-family adapter with the UpToDate UI mode (part lists, audience filter, graphics db), `lexi-drugs` = drug-reference UI. The `uptodate` key is new: today it rides inside the article adapter via `platform === "uptodate"` branches — manifest routing needs it as a first-class key (same/derived `ArticleDatabaseAdapter` instance). `qbank` faces the QuestionBankAdapter; its skin comes from `publisher`. `access-medicine` stays reserved (retained-dead adapter) |
| `version` | yes | free string, displayed as "2025.1" / year |
| `packagedAt` | yes | ISO-8601 UTC; packaging timestamp (new info — no current code produces it) |
| `sizeBytes` | yes | total size of the folder payload; display/info only — **no verification** (see amendment, §0.2) |
| `tags` | yes | array of display strings; **exam/board tags are first-class here** — rendered verbatim on the landing card (replaces today's hardcoded chip/sniff-derived tags) |
| `primaryDb` | yes | file name of the main SQLite DB; **db_register prefers it verbatim, fixing the stem-mismatch gap** |
| `files` | no | inventory; importer may log surprises but enforces nothing |
| `description` | no | display-only (browser sub-label) |
| `searchDb` | no | secondary DB for `db_search`-style FTS (visualdx-core ships `fcontentsearch.db` this way today) |
| `icon` | no | file name shipped in the folder → served via `mingming-local://` |
| `metaScheme` | no | reserved forward-compat bag — importer copies verbatim into the catalog entry |

### Adapter vocabulary — exact words (per type)

The manifest `adapter` value IS the registry key. Concrete classes serving each:

| word | class | status |
|---|---|---|
| `qbank` | `QuestionBankAdapter` (session-services.js) — any vendor | NEW key. Legacy `uworld`/`amboss`/`nbme` keys (three separate class instances so cached column maps never cross banks) stay registered as fallback; the new `qbank` row gets its own instance with per-dbId column-map caching |
| `article` | `ArticleDatabaseAdapter` — the general library reader (TOC+docs) | existing key |
| `uptodate` | `ArticleDatabaseAdapter` in UpToDate mode (part lists, audience filter, `getUpToDateGraphic`) | NEW first-class key; today these branches ride inside the article adapter behind `platform === "uptodate"` |
| `lexi-drugs` | `LexiDrugsDatabaseAdapter` | existing key |
| `visualdx` | VisualDX data service (`VisualdxDataCache`, ArticleMode.js) — bespoke, keeps bypassing the registry | recognition/routing only |
| `flashcard` | `FlashcardDatabaseAdapter` (FlashcardViewer.js) — keeps its deliberate registry bypass internally | NEW key |
| `access-medicine` | `AccessMedicineAdapter` | reserved (retained-dead) |

### sha256 — REMOVED by decision (2026-11-01)

Cut entirely from the schema and from the authored manifests: no integrity or
verification gate anywhere — not import-time, not post-install, no published
hash list, no `ZIP_CHECKSUM_MISMATCH`. Reason on record: the distribution
repo explicitly states that importing resources is entirely the user's
responsibility; MingMing ships the app, never the resource. Any future
provenance/integrity feature would be a separate, user-approved decision —
this plan deliberately contains none.

### Adapter = explicit, pairing-checked (approved 2026-11-01)

`adapter` is **explicit** in the manifest (mandate #3, approved 2026-11-01).
We still keep the type↔adapter pairing check (a `type:"library"` manifest
claiming `adapter:"qbank"` is a bug, not a routing choice). Skin split
(approved): **qbanks** get their skin from `publisher`; **libraries** get their
opening UI from `adapter` — the general article adapter, the uptodate adapter,
or the lexi adapter, exactly three choices — and their skin when any is needed
comes from the adapter itself, never the publisher. `platform-keys.js` stays the
one copy of the vendor→skin map.

## 4. Contract of the six consumers (what changes)

| Consumer | Today | With v0.15 |
|---|---|---|
| Rust `import_database_zip_from_path` | `infer_resource_type`/`infer_platform` guesses, ephemeral result JSON | reads `manifest.json` from the extracted top folder, validates (required fields, id↔folder — no checksum gate), returns `{manifest, id, primaryDb, files…}` |
| `buildImportedResource` (manager) | re-derives type/platform, writes catalog entry with guessed tags | copies the manifest verbatim into the catalog entry (`resource.manifest`), legacy flags still stamped for UI filters |
| `loadCatalogResources` (settings-config) | merges catalog.json + index.json + imported | also reads `manifest.json` files off disk at discovery (`resource.manifest`), same merge |
| Landing pages | name-sniff filtering per tab | tab = manifest.type; chips/tags = manifest.tags; displayName verbatim |
| `adapterKeyFor` | order-sensitive name-sniff (audit §3) | **manifest-first**: read `resource.manifest.adapter`; name-sniff becomes fallback for catalog entries with no manifest |
| `registerLocalDatabase` / `resolve_path` | guessed schema, stem-derived db_id | schema/primaryDb straight from manifest; guessed schema only when manifest is absent |

## 5. Fallback rule (mandate #4)

Every consumer keeps the exact current code path when `resource.manifest` is
absent (legacy resources / bundled resources without a manifest). The order is
always: **manifest → hardcoded → name-sniff**. Nothing is deleted until every
shipped resource carries a manifest (scheduled after adoption settles).

## 6. Implementation order (after approval)

1. **Rust contract** — manifest validation + `import-*` error kinds + return
   shape (commands.rs); unit tests with a fixture zip.
2. **JS normalise + catalog** — `buildImportedResource` copies through, gate
   flags via catalog entry (offline era); `loadCatalogResources` reads
   on-disk manifest.json for already-installed folders.
3. **Adapter routing** — `adapterKeyFor` manifest-first + family-pairing
   assert; `publisher` drives the qbank skin via the vendor→skin table in
   platform-keys.js; library UI = the adapter key (`article` / `uptodate` /
   `lexi-drugs`).
4. **Stem mismatch fix** — `db_register` takes `primaryDb`; `resolve_path`
   branch 0 consults the manifest before the heuristic.
5. **UI surfaces** — displayName/tags/version/packagedAt/icon rendering on
   the three tab landing pages + library browser sub-label.
6. **Author manifests** (approval-gated): write `manifest.json` into each
   installed folder under `local-databases/` (see §7).
7. **Move v0.15 ROADMAP gaps to done**; leave name-sniffing fallback pieces in
   place until section 5 is 100% manifest-covered.

## 7. Authoring manifests for installed folders (post-approval) — **DONE 2026-11-01**

22 `manifest.json` files written into the production data dir
(`~/.local/share/MingMing/local-databases/`): every folder verified against
required fields + `resourceId`==folder + primaryDb present; sizeBytes and
packagedAt computed from the live files. Bundled fixtures in
`public/local-databases/` intentionally NOT authored. Note: the `VisualDX`
stray file (4 KB, one-page empty SQLite, no tables) is a failed-import
artifact — skipped, recommend removal. v0.15 code must read these at
discovery (`loadCatalogResources` picks up on-disk manifest.json) — no other
code change is needed for the authored manifests to surface.

Applied to the production data dir (`dirs::data_dir()/MingMing/local-databases/`,
Linux: `~/.local/share/MingMing/local-databases/`), not the bundled
`public/local-databases/` (those three folders are test fixtures and stay
un-authored). One `manifest.json` per folder, fields authored by hand +
`sizeBytes`/`packagedAt` computed from the live files. v0.15 code (from step 2
onward) picks them up at discovery with zero code changes needed beyond
`loadCatalogResources` reading disk.

22 installed resources at audit time (2026-11-01): amboss-* ×4,
emedici ×1, fcps-* ×2, kmu-* ×4, lexi-drugs ×1, mcc ×1, mksap ×1, nbme-* ×2,
prometricmcq ×1, step2-flashcards-demo ×1, uptodate ×1, uworld-* ×2,
VisualDX ×1, visualdx-core ×1 (+ `tmp-imports/` ignored).

## 8. Known non-goals

- Do NOT delete `platformFromName` / `adapterKeyFor` name-sniffing in v0.15 —
  fallback only.
- Do NOT reroute VisualDX off its bespoke service in v0.15 (it gets a manifest
  like everyone else; its adapter choice stays).
- Do NOT touch the IndexedDB legacy manifest stores (`MM` `resource_manifests`)
  — they exist only as fallback recognition and stay dead-but-harmless until a
  dedicated retirement pass.
- Do NOT invent per-resource appearance overrides in v0.15 — publisher→skin only.
