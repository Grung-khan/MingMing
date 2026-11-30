// ----------------------------------------------------------------
// idUtils.js — ID generation and hashing utilities
// ----------------------------------------------------------------
// Provides hashToId which converts a string or number to a numeric
// ID. Numbers pass through; strings are hashed via a simple
// deterministic hash function (djb2 variant).
//
// Exports: hashToId
// Imports: none
// Used by: session services, data pipelines
// ----------------------------------------------------------------

function hashToId(value) {
    if ("number" == typeof value) return value;
    const numericValue = Number(value);
    if (!isNaN(numericValue) && String(numericValue) === String(value).trim()) return numericValue;
    let hash = 0;
    for (let i = 0; i < value.length; i++) hash = (hash << 5) - hash + value.charCodeAt(i), hash &= hash;
    return Math.abs(hash);
}

export { hashToId };
