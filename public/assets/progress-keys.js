// ----------------------------------------------------------------
// progress-keys.js — match a stored key against id segments
// ----------------------------------------------------------------
// Progress stores build row keys by joining ids with "_" (a bank id, a
// user id, a card id). A plain substring test is wrong there: the bank
// "uworld" must not match "uworld-step2-2025". This leaf keeps the one
// segment matcher every progress store shares.
//
// Exports: keyMatchesAnySegment
// Imports: none
// Used by: resource-progress.js, flashcardProgressService.js
// ----------------------------------------------------------------

// True when one of the variants is a whole "_"-separated segment of the key.
// "local:" ids are passed as variants where the store may hold either form.
export function keyMatchesAnySegment(key, variants) {
    const value = String(key ?? "");
    if (!value) return false;
    const list = Array.isArray(variants) ? variants : [ variants ];
    return list.some(variant => {
        if (null === variant || void 0 === variant || "" === variant) return false;
        const escaped = String(variant).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`(^|_)${escaped}(_|$)`).test(value);
    });
}
