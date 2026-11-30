# VisualDX resource schema (adapter requirements)

Status: **current** (matches `public/assets/VisualDxWorkflow.js`).

VisualDX is a **library workflow** resource (`manifest.type = "library"`, `manifest.adapter = "visualdx"`). It is **not** served by the generic article/library adapter and has **no registry adapter row** — by design. `VisualDxWorkflow.js` opens its databases and reads folder assets directly.

## Folder layout

```
<resourceId>/                      (e.g. visualdx-core)
  manifest.json
  icon.png                         # optional (manifest.icon)
  VisualDX.db                      # primary clinical DB (manifest.primaryDb)
  fcontentsearch.db                # FTS content index (manifest.searchDb, optional)
  focusAreaList.json
  modules/
    <moduleId>.json                # one per workflow module
  BodyLocation/
    <bodyLocationType>/
      info.js
  Icons/
    ...                            # imageName / mouseoverImageName targets
  Medium/
    <imageId>.jpg                  # condition/example images (Images.imageId)
  *.json                           # additional configs shipped by the package
```

- Assets/configs are read from disk via the `local:` fetch bridge (`local:<resourceId>/<relative path>`), not from the IndexedDB resource store.
- DB paths passed to registration are **folder-relative** to the local-databases root (e.g. `visualdx-core/VisualDX.db`). `db_register` requires `schema: {}`.
- `fcontentsearch.db` is registered separately; in a multi-DB folder the manifest `primaryDb` must not redirect an explicitly named registration to the wrong file.

## Primary database: `VisualDX.db`

Registered as `db_id: "VisualDX"`. Required tables/columns queried by the workflow:

| Table | Columns used | Purpose |
|---|---|---|
| `Diagnoses` | `id, dName, severityLevel, defaultModule` | diagnosis list/metadata |
| `Modules` | `id, shortName, longName, authors, desc, category1, category2` | module info |
| `DiagnosesModules` | `id, diagnosisId, moduleId` (+ `imageCount` in schema) | resolve `(diagnosisId, moduleId)` → `diagnosesModulesId` |
| `DiagnosesModulesFindings` | `diagnosesModulesId, moduleId, findingId, images, diagnosisTitle, severity, sort` | differential (`WHERE moduleId=? AND findingId IN (...) GROUP BY diagnosesModulesId`, ordered by `matchCount DESC, severity ASC, sort ASC`) and per-category finding lookup |
| `Findings` | `id, shortName` (+ `longName, leaf, parentId, children, supportedModules` in schema) | finding display names and category picker (`DISTINCT f.id, f.shortName` joined to `DiagnosesModulesFindings` by module/range) |
| `Documents` | `diagnosesModulesId, fieldId, doc` | condition content sections, ordered by `fieldId` |
| `Images` | `diagnosesModulesId, imageId, copyRight` | condition gallery; `imageId` → `Medium/<imageId>.jpg` |
| `DiagnosesSearch` | FTS (`id, dName, dNameSearch`) | diagnosis name search (`dName MATCH ?`) |

`diagnosesModulesId` is the key linking `DiagnosesModules`, `DiagnosesModulesFindings`, `Documents`, and `Images` (and search `URL` references `diagnosisId-moduleId`).

Observed `Documents.fieldId` labels in shipped content: 1 ICD codes, 2 Synopsis, 3 Look For, 4 Diagnostic Pearls, 5 Differential Diagnosis & Pitfalls, 6 Best Tests, 7 Management Pearls, 8 Therapy, 9 References, 10 Associated Findings, 11 Associated Medications.

## Search database: `fcontentsearch.db` (optional)

Registered as `db_id: "fcontentsearch"` when present. Expected table:

| Table | Columns used | Purpose |
|---|---|---|
| `Search` (FTS4/porter) | `Text, SubText, URL, content` | content search (`content MATCH ?`); `URL` parsed as `diagnosisId-moduleId` |

## Config files

- **`focusAreaList.json`** — focus/workflow entry points; selects the `moduleId` (and body-location type where applicable).
- **`modules/<moduleId>.json`** — per-module questionnaire config (id matches `Modules.id`). Keys: `visualFindingIconImageList`, `distributionFindingIconImageList`, `keyQuestionList`. Finding entries carry `findingId`, `imageName`/`mouseoverImageName` (under `Icons/`), optional `imageId`s, and optional `childIcons[]`; key questions carry finding choices. Loader accepts legacy `var/let/const = …;` wrappers but canonical form is plain `.json`.
- **`BodyLocation/<bodyLocationType>/info.js`** — body-location map/config for the selected type (JSON-like; loader tolerates wrappers/trailing commas).

## Assets

- **`Icons/...`** — finding/distribution icons referenced by module/body configs.
- **`Medium/<imageId>.jpg`** — condition images referenced by `Images.imageId` (the file set must cover referenced ids).

## Notes

- The workflow depends on these table/column names and paths; renamed/missing queried columns or tables will fail to render (queries are awaited and mapped in `VisualDxWorkflow.js`).
- Category finding id ranges are defined in code and must align with shipped `Findings.id` ranges.
- `manifest.json` lists the folder’s files and declares `primaryDb`/`searchDb`; `manifestIconUrl` serves `manifest.icon` for the library card.
