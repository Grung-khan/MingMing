// ----------------------------------------------------------------
// version-utils.js — one semantic-ish version comparison
// ----------------------------------------------------------------
// Moved out of update-checker.js so the PWA updater, the About modal
// and the release check all compare versions the same way.
//
// Exports: parseVersion, isNewer
// Imports: none (leaf module)
// ----------------------------------------------------------------

function parseVersion(v) {
    return String(v || "")
        .replace(/^v/i, "")
        .split("-")[0]
        .split(".")
        .map(function (x) { return parseInt(x, 10) || 0; });
}

function isNewer(latest, current) {
    const a = parseVersion(latest);
    const b = parseVersion(current);
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) {
        const x = a[i] || 0;
        const y = b[i] || 0;
        if (x > y) return true;
        if (x < y) return false;
    }
    return false;
}

export { parseVersion, isNewer };
