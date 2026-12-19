// ----------------------------------------------------------------
// flashcardProgressMigration.js — Scope migration planners
// ----------------------------------------------------------------
// Pure helpers for moving flashcard progress onto the one progress
// scope (platform.js getProgressScopeId). The stores are anything with
// get/put/remove, so flashcardProgressService passes the user-data
// repository and the tests pass a plain map.
//
// The order is load-bearing: a value is written to the target, read
// back, and only a verified target lets the source be removed. A failed
// write or a failed read-back keeps the source row, so progress is
// never lost to a migration.
//
// Exports: migrateKey, planCardRowMigrations
// Imports: none
// Used by: flashcardProgressService.js, progress-storage tests
// ----------------------------------------------------------------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Copy `fromKey` to `toKey` only when the target is absent, verify the
 * value can be read back from the target, then remove the source.
 * Returns "absent" (no source), "migrated" (copied + removed),
 * "target-wins" (target already existed; it is untouched and the source
 * is removed) or "kept" (the write did not verify; both rows stay).
 */
function migrateKey(store, fromKey, toKey) {
    const source = store.get(fromKey);
    if (null == source) return "absent";
    const existing = store.get(toKey);
    if (null == existing) {
        store.put(toKey, source);
        if (store.get(toKey) !== source) return "kept";
    }
    store.remove(fromKey);
    return null == existing ? "migrated" : "target-wins";
}

/**
 * One plan per unscoped `flashcard_progress_card_<card>` row: the same
 * card id under `<prefix>_<scope>_`. Rows that already carry a scope are
 * skipped - the current scope, every known user id, and a uuid-looking
 * first segment (a scope written by an older build).
 */
function planCardRowMigrations(entries, scope, prefix, knownScopes = []) {
    const scopes = [scope, ...knownScopes].filter(Boolean);
    const plans = [];
    for (const [suffix, value] of Object.entries(entries || {})) {
        if (!suffix) continue;
        const head = suffix.split("_")[0];
        if (UUID_RE.test(head) || scopes.some((known) => suffix.startsWith(`${known}_`))) continue;
        plans.push({
            fromKey: `${prefix}_${suffix}`,
            toKey: `${prefix}_${scope}_${suffix}`,
            value
        });
    }
    return plans;
}

export { migrateKey, planCardRowMigrations };
