// ----------------------------------------------------------------
// ccs-progress.js — scoped CCS progress / active case / exam storage
// ----------------------------------------------------------------
// Same scoping and separator rules as qbank progress:
//   per-case row : ccs_progress_<scope>_<bankId>__<caseId>
//   bank meta    : ccs_progress_<scope>_<bankId>
//   active case  : ccs_active_<scope>_<bankId>
//   exam run     : ccs_exam_<scope>_<bankId>
// The `__` separator keeps the bank id intact when a backup rescopes the
// leading user id (ui-components rescopeUserKey).
//
// Exports: createCCSProgress, getCCSStorageKeys, getAllCCSProgress,
//          displayScoreForRow
// Imports: constants.js (LS_KEYS), helpers.js (safeLocalStorage),
//          platform.js (getProgressScopeId), logger.js
// Used by: ccs-screen.js, tests
// ----------------------------------------------------------------

import { LS_KEYS } from "./constants.js";
import { safeLocalStorage as at } from "./helpers.js";
import { getProgressScopeId } from "./platform.js";
import { logger } from "./logger.js";

const ROW_SEP = "__";
const ACTIVE_SUFFIX = "active";
const EXAM_SUFFIX = "exam";

function normalizeBankId(bankId) {
    return String(bankId || "ccs").trim() || "ccs";
}

function scopeId() {
    try {
        return getProgressScopeId() || "anonymous";
    } catch (_) {
        return "anonymous";
    }
}

/**
 * The four storage keys for a bank (scoped to the current user).
 * Exported so tests and the backup rescope can verify the layout.
 */
export function getCCSStorageKeys(bankId, scope) {
    const bank = normalizeBankId(bankId);
    const user = scope || scopeId();
    const meta = `${LS_KEYS.CCS_PROGRESS}_${user}_${bank}`;
    return {
        scope: user,
        bankId: bank,
        meta,
        rowPrefix: `${meta}${ROW_SEP}`,
        caseKey: caseId => `${meta}${ROW_SEP}${caseId}`,
        active: `${LS_KEYS.CCS_ACTIVE}_${user}_${bank}`,
        exam: `${LS_KEYS.CCS_EXAM}_${user}_${bank}`
    };
}

function readJson(key, fallback = null) {
    try {
        const raw = at.getItem(key);
        if (raw == null || raw === "") return fallback;
        const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
        return parsed == null ? fallback : parsed;
    } catch (err) {
        logger.warn("CCS progress: unreadable value ignored", { key, error: String(err) }, "CCSProgress");
        return fallback;
    }
}

function writeJson(key, value) {
    try {
        const ok = at.setJSON ? at.setJSON(key, value) : at.setItem(key, JSON.stringify(value));
        if (ok === false) {
            logger.warn("CCS progress: storage write failed", { key }, "CCSProgress");
            return false;
        }
        return true;
    } catch (err) {
        logger.warn("CCS progress: storage write failed", { key, error: String(err) }, "CCSProgress");
        return false;
    }
}

function removeKey(key) {
    try {
        return at.removeItem(key) !== false;
    } catch (_) {
        return false;
    }
}

// safeLocalStorage.entriesWithPrefix only sees migrated user-data groups; CCS
// keys stay on raw localStorage, so fall back to a direct scan when needed.
function rawEntriesWithPrefix(prefix) {
    const out = {};
    try {
        const store = typeof window !== "undefined" ? window.localStorage : null;
        if (!store) return out;
        for (let i = 0; i < store.length; i += 1) {
            const key = store.key(i);
            if (!key || !key.startsWith(prefix)) continue;
            const value = store.getItem(key);
            if (value != null) out[key.slice(prefix.length)] = value;
        }
    } catch (_) {}
    return out;
}

function entriesWithPrefix(prefix) {
    let entries = {};
    try {
        entries = at.entriesWithPrefix ? at.entriesWithPrefix(prefix) : {};
    } catch (_) {
        entries = {};
    }
    if (entries && Object.keys(entries).length > 0) return entries;
    return rawEntriesWithPrefix(prefix);
}

/**
 * Everything CCS stores, keyed by storage key, parsed. Used by backup export
 * and tests (the rendering app reads typed slices through createCCSProgress).
 */
export function getAllCCSProgress() {
    const out = {};
    const bases = [ LS_KEYS.CCS_PROGRESS, LS_KEYS.CCS_ACTIVE, LS_KEYS.CCS_EXAM ];
    const store = typeof window !== "undefined" ? window.localStorage : null;
    if (!store) return out;
    try {
        for (let i = 0; i < store.length; i += 1) {
            const key = store.key(i);
            if (!key) continue;
            if (!bases.some(base => key === base || key.startsWith(base + "_"))) continue;
            const raw = store.getItem(key);
            if (raw == null || raw === "") continue;
            try {
                out[key] = JSON.parse(raw);
            } catch (_) {
                out[key] = raw;
            }
        }
    } catch (err) {
        logger.warn("CCS progress: export scan failed", err, "CCSProgress");
    }
    return out;
}

function recomputeMeta(rows, previous) {
    let completed = 0;
    let attempts = 0;
    let bestSum = 0;
    let bestCount = 0;
    const systems = {};
    for (const row of Object.values(rows)) {
        if (!row || typeof row !== "object") continue;
        const rowAttempts = Number(row.attempts) || 0;
        attempts += rowAttempts;
        if (row.completed) completed += 1;
        if (typeof row.best === "number" && Number.isFinite(row.best)) {
            bestSum += row.best;
            bestCount += 1;
        }
        if (row.system) {
            const sys = systems[row.system] || (systems[row.system] = { completed: 0, attempts: 0, bestSum: 0, bestCount: 0 });
            sys.attempts += rowAttempts;
            if (row.completed) sys.completed += 1;
            if (typeof row.best === "number" && Number.isFinite(row.best)) {
                sys.bestSum += row.best;
                sys.bestCount += 1;
            }
        }
    }
    for (const sys of Object.values(systems)) {
        sys.bestAverage = sys.bestCount ? Math.round(sys.bestSum / sys.bestCount) : null;
        delete sys.bestSum;
        delete sys.bestCount;
    }
    return {
        completed,
        attempts,
        bestAverage: bestCount ? Math.round(bestSum / bestCount) : null,
        systems,
        updatedAt: Date.now(),
        ...(previous && typeof previous === "object" ? {} : {})
    };
}

/**
 * The score to display for a case row. An unassisted best (hints === 0) wins;
 * only when none exists does the assisted best show, flagged `assisted` so
 * callers label it instead of silently mixing the two. Null when the row
 * carries no usable finite score.
 */
export function displayScoreForRow(row) {
    if (!row || typeof row !== "object" || Array.isArray(row)) return null;
    if (typeof row.best === "number" && Number.isFinite(row.best)) {
        return { score: row.best, assisted: false };
    }
    if (typeof row.bestAssisted === "number" && Number.isFinite(row.bestAssisted)) {
        return { score: row.bestAssisted, assisted: true };
    }
    return null;
}

/**
 * Scoped CCS persistence for one bank. All methods are synchronous and
 * tolerate absent/corrupt storage (returning null/false instead of throwing).
 */
export function createCCSProgress(bankId, scope) {
    const keys = getCCSStorageKeys(bankId, scope);

    function getMeta() {
        const stored = readJson(keys.meta, null);
        if (stored && typeof stored === "object" && !Array.isArray(stored)) return stored;
        return recomputeMeta(listCases(), null);
    }

    function listCaseRows() {
        const entries = entriesWithPrefix(keys.rowPrefix);
        const rows = {};
        for (const [suffix, raw] of Object.entries(entries)) {
            if (!suffix || suffix.startsWith("_")) continue;
            try {
                const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
                if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) rows[suffix] = parsed;
            } catch (_) {}
        }
        return rows;
    }

    function listCases() {
        return listCaseRows();
    }

    function getCase(caseId) {
        if (!caseId) return null;
        const value = readJson(keys.caseKey(caseId), null);
        return value && typeof value === "object" && !Array.isArray(value) ? value : null;
    }

    function recordAttempt(attempt) {
        const caseId = attempt && attempt.caseId;
        if (!caseId) return { row: null, meta: getMeta() };
        const now = Number(attempt.at) || Date.now();
        const score = Number(attempt.score);
        const hints = Math.max(0, Number(attempt.hints) || 0);
        const mode = attempt.mode === "exam" ? "exam" : "practice";
        const existing = getCase(caseId) || {};
        const row = {
            ...existing,
            completed: true,
            attempts: (Number(existing.attempts) || 0) + 1,
            lastAt: now,
            mode,
            hints,
            system: attempt.system || existing.system
        };
        if (attempt.dxOk != null) row.dxOk = !!attempt.dxOk;
        if (mode === "exam") row.examAttempts = (Number(existing.examAttempts) || 0) + 1;
        if (hints === 0 && Number.isFinite(score)) {
            row.best = typeof existing.best === "number" && Number.isFinite(existing.best)
                ? Math.max(existing.best, score)
                : Math.round(score);
        } else if (Number.isFinite(score)) {
            row.bestAssisted = typeof existing.bestAssisted === "number" && Number.isFinite(existing.bestAssisted)
                ? Math.max(existing.bestAssisted, Math.round(score))
                : Math.round(score);
        }
        const savedRow = writeJson(keys.caseKey(caseId), row);
        const rows = listCaseRows();
        rows[caseId] = row;
        const meta = recomputeMeta(rows, getMeta());
        const savedMeta = writeJson(keys.meta, meta) && savedRow;
        return { row, meta, saved: !!savedMeta };
    }

    function getActive() {
        const value = readJson(keys.active, null);
        if (!value || typeof value !== "object" || Array.isArray(value)) return null;
        if (!value.caseId) return null;
        return value;
    }

    function saveActive(snapshot) {
        // Invariant (B6): the UI must confirm before opening a DIFFERENT case while an
        // active run exists, because this single per-bank key is overwritten by the
        // newly mounted case workspace's autosave. The open-path guard lives in
        // ccs-screen.js (confirmCaseOpenAllowed/openCase); do not call saveActive for
        // a different case without that guard having run.
        if (!snapshot || typeof snapshot !== "object") return false;
        return writeJson(keys.active, snapshot);
    }

    function clearActive() {
        return removeKey(keys.active);
    }

    function getExam() {
        const value = readJson(keys.exam, null);
        if (!value || typeof value !== "object" || Array.isArray(value)) return null;
        if (!Array.isArray(value.ids) || value.ids.length === 0) return null;
        return value;
    }

    function saveExam(run) {
        if (!run || typeof run !== "object") return false;
        return writeJson(keys.exam, run);
    }

    function clearExam() {
        return removeKey(keys.exam);
    }

    function clearAll() {
        let ok = true;
        for (const caseId of Object.keys(listCaseRows())) ok = removeKey(keys.caseKey(caseId)) && ok;
        ok = removeKey(keys.meta) && ok;
        ok = removeKey(keys.active) && ok;
        ok = removeKey(keys.exam) && ok;
        return ok;
    }

    return {
        keys,
        getMeta,
        listCases,
        getCase,
        recordAttempt,
        getActive,
        saveActive,
        clearActive,
        getExam,
        saveExam,
        clearExam,
        clearAll
    };
}

export default createCCSProgress;
