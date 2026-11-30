# Adapter System (Bundle)

The unified database service (`qn` in `index.js`) uses a strategy/adapter pattern to normalize question data from different qbank platforms. Each platform gets its own adapter class, registered at init time.

## Adapter classes

All extend base class `Tn` (line 13977). The engine is set at construction via `super(e)`.

| Class | Line | Platform | Registration | `getAnswerChoices` |
|-------|------|----------|-------------|-------------------|
| `Pn` | 14285 | `amboss` | `registerAdapter("amboss", new Pn(engine))` | line 14474 |
| `Rn` | 14861 | `nbme` | `registerAdapter("nbme", new Rn(engine))` | line 15007 |
| `Ln` | 15066 | `uworld` | `registerAdapter("uworld", new Ln(engine))` | line 15296 |
| `Mn` | 14525 | `article` | `registerAdapter("article", new Mn(engine))` | N/A (article reader) |
| `Nn` | 14002 | `access-medicine` | `registerAdapter("access-medicine", new Nn(engine))` | N/A |

## Platform detection (`registerLocalDatabase`, line 15476)

When a local database is registered, its resource ID string is scanned for known platform keywords. The matching logic (line 15481):

```
quickfire → "quickfire"
clinical-cases → "clinical-cases"
uptodate → "uptodate"
uworld → "uworld"
amboss → "amboss"
nbme → "nbme"
passmedicine, passmed, canadaqbank, boardvitals, prometric, radprimer, bmj, aceqbank, amc, amedex, usmlerx, plab, ... → "uworld" (fallback)
```

This means third-party qbanks (passmedicine, CanadaQBank, USMLE-Rx, etc.) are all mapped to the **UWorld adapter** (`Ln`). They are expected to have a UWorld-compatible schema (`Questions` + `Answers` tables).

## `getAnswerChoices` pattern (the bug)

All three question-type adapters follow the same pattern:

1. Query `SELECT corrAns FROM Questions WHERE id = ?` → `a` (stored in variable `a`)
2. Query `SELECT ... answerId ... FROM Answers WHERE qId = ? ORDER BY answerId`
3. Map answers, comparing each `answerId` against `a`:

```javascript
isCorrect: e[2] === a   // strict equality — FAILS when types differ
```

### The bug

When a qbank's `corrAns` column is declared as `varchar` (text type), SQLite returns it as a JavaScript **string** (e.g. `"5"`). The `answerId` from the Answers table is always an **integer** (e.g. `5`). Strict equality `5 === "5"` is always `false`, so every question has zero correct answers. The UI fallback then defaults to marking option "A" as correct.

**Real UWorld databases** store `corrAns` as INTEGER → no issue. **Third-party qbanks** like passmedicine use VARCHAR → bug manifests.

### The fix (2026-06-26)

Changed `===` to `==` (loose equality) in all three `getAnswerChoices` methods. Loose equality coerces types: `5 == "5"` → `true`. Also fixed the companion `!==` used for answer percent distribution in the UWorld adapter.

**Changes:**

| Line | File | Before | After |
|------|------|--------|-------|
| 14485 | `Pn.getAnswerChoices` (Amboss) | `isCorrect: e[2] === a` | `isCorrect: e[2] == a` |
| 15014 | `Rn.getAnswerChoices` (NBME) | `const t = e[2] === a;` | `const t = e[2] == a;` |
| 15303 | `Ln.getAnswerChoices` (UWorld) | `const r = e[2] === a;` | `const r = e[2] == a;` |
| 15306 | `Ln.getAnswerChoices` (UWorld, percent) | `e[2] !== a` | `e[2] != a` |

All changes are in `public/assets/index.js`.

## `getAnswerLabel` mapping (line 14043 in bundle)

Both `registerLocalDatabase` and `getAnswerChoices` use a common label mapping:

```
answerId 1 → "A", 2 → "B", 3 → "C", 4 → "D", 5 → "E", 6 → "F", ...
```

This is used by `getAnswerLabel(e[2])` in each adapter's `getAnswerChoices`.
