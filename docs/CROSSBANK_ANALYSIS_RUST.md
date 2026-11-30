# crossBankAnalysisService — Classification Optimization (P2c item 9 / deferred)

Status: PARKED 2026-10-26 — the cross-bank analysis *feature* is not reachable
from the UI as of now, so the Rust port is scheduled together with the
`AccessMedicineAdapter` implementation pass (ROADMAP §P4 "revive cross-bank
analysis"). Revive the feature first, port the classifier second.

## Problem
`public/assets/crossBankAnalysisService.js:128` does ~450 substring scans per question (~1.8M scans/session setup for uworld-step2-2025, 4 089 questions vs 138 distinct system values).

## Rust path
- Build `HashMap<String, Vec<String>>` from static keyword tables (one per system value).
- At query time: resolve question's `sysId` once, then `map.get(value)` instead of scanning all keywords.
- Expected reduction: ~1.8M substring scans → ~4 089 hash lookups.

## Blocker / reason deferred
- Keyword tables are embedded in JS, not yet extracted to Rust.
- Classification output is only consumed by analytics (not the bank screen), so this is not user-visible latency.
- Will be handled in a separate pass after flashcard progress completes.
