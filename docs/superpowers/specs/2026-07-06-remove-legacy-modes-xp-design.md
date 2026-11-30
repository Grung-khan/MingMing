# Remove Legacy Modes + XP System

**Date:** 2026-07-06
**Status:** Approved
**Approach:** File-by-file surgical removal (aggressive)

## Scope

Remove three dead modes and the entire XP/scoring system:
- **QuickFire** (GameMode value 1) — session quiz mode, no longer used
- **ClinicalCases** (GameMode value 2) — clinical case mode, no longer used
- **Lectures** (GameMode value 15) — lecture video mode, already fully dead
- **XP/scoring system** — ScoringCalculator, combo multipliers, daily multipliers, level rewards, score reconciliation, quickFireStats, clinicalCaseStats, XP UI display

## What Stays

- `xa.SessionSetup` (value 5) — entry point for qbank sessions
- `questionAttemptsService` — shared per-question tracking
- `crossBankAnalysisService` — shared cross-bank analytics
- `LexiDrugsDatabaseAdapter` — Lexi drugs library
- Library, QBank, Flashcards, Articles, Analytics, Profile modes

## What Goes

### GameMode Enum Keys
- `QuickFire: 1`, `ClinicalCase: 2`, `Lectures: 15`

### XP/Scoring System
- `ScoringCalculator` class (`$o`) — `calculateBaseScore`, `calculateSimpleScore`
- `recordQuickfireSession`, `recordClinicalSession` methods
- `quickFireStats`, `clinicalCaseStats` objects everywhere
- Combo multiplier system (`getComboMultiplier`, `newCombo`, `maxComboMultiplier`)
- Daily multiplier system (`getDailyMultiplier`, `lastDailyMultiplierUpdate`)
- Level rewards system (`LEVEL_REWARDS`, `getProgressiveTier`)
- Score reconciliation events
- XP/score display in UI

### Mode-Specific Code
- Sidebar "QuickFire" button
- `QuickFireDatabaseAdapter`, `ClinicalCasesDatabaseAdapter` registrations
- `QUICKFIRE_DATABASES`, `CLINICAL_CASES_DATABASES` arrays
- `lectureVideoProgress` localStorage
- Mode branches in `SessionSetup.js`, `SessionSetupWrapper.js`
- Mode branches in `DatabaseReaderAdapter.js`
- Clinical stats display in `AnalyticsPage.js`
- Mode-specific resource paths in `imageInterceptor.js`
- `NON_QBANK_REGEX` references to quickfire/clinical-cases

### Constants
- Tutorial keys: `TUTORIAL_QUICKFIRE_SEEN`
- Storage keys: `COMPLETED_CLINICAL_CASES`, `CLINICAL_CASE_USAGE`, `CLINICAL_CASE_PROGRESS`, `CLINICAL_CASE_STATS`

### Config/Stubs
- Vite stubs for `QuickFireMode.js`, `ClinicalCaseMode.js`, `LecturesMode.js`, `QuickFireDatabaseAdapter.js`
- `__vite__mapDeps` entries for removed modules
- ` settings-config.js` database adapter registrations

## Removal Order (File-by-File)

| # | File | What to Remove | Est. Lines |
|---|------|----------------|------------|
| 1 | `constants.js` | Mode-specific storage keys, tutorial keys | ~15 |
| 2 | `settings-config.js` | XP system, mode adapters, database arrays, `getClinicalCases()` | ~150 |
| 3 | `progressService.js` | quickfire/clinical DB fields, localStorage cleanup | ~10 |
| 4 | `ui-components.js` | Stats, XP, mode branches, sidebar entry, ScoringCalculator | ~150 |
| 5 | `index.js` | Lazy imports, GameMode keys, mapDeps | ~20 |
| 6 | `SessionSetup.js` | Mode branches | ~10 |
| 7 | `SessionSetupWrapper.js` | Mode branches, labels | ~15 |
| 8 | `DatabaseReaderAdapter.js` | Lectures branch | ~5 |
| 9 | `AnalyticsPage.js` | Clinical stats display | ~20 |
| 10 | `imageInterceptor.js` | Mode-specific resource paths | ~10 |
| 11 | `crossBankAnalysisService.js` | NON_QBANK_REGEX references | ~5 |
| 12 | `qbank.js` | Mode references | ~5 |
| 13 | `vite.config.js` | Stubs | ~5 |
| 14 | `unified-resource-manager.js` | mapDeps entries | ~5 |

**Total:** ~425 lines

## Safety Notes

1. `xa.SessionSetup` (value 5) must NOT be removed — it's the active session launcher
2. `questionAttemptsService` is shared — keep it
3. `crossBankAnalysisService` is shared — keep it, only clean regex
4. `LexiDrugsDatabaseAdapter` is NOT lectures-related — keep it
5. Sidebar "QuickFire" button removed entirely (user confirmed: qbank/flashcards have own buttons)
6. XP fields in state objects removed aggressively (no stubs returning 0)
7. `__vite__mapDeps` index remapping needed after entries removed

## Verification

After each file:
1. Syntax check: `node --input-type=module -e "import('file:///D:/MingMing/public/assets/<file>.js').catch(e => console.log('Error:', e.message))"`
2. Grep for orphaned references to removed symbols
3. Commit with descriptive message

After all files:
1. Run `npm run test:electron`
2. Manual smoke test: navigate to QBank, Flashcards, Articles modes
