// ----------------------------------------------------------------
// quick-resume.js — "continue where you left off" data
// ----------------------------------------------------------------
// One Home card can offer the most recent resumable qbank session and/or
// the last article read. Only activity from the last five hours counts.
// Ended sessions are excluded; only article / article-parts libraries qualify.
//
// Exports: QUICK_RESUME_WINDOW_MS, readQuickResume, dismissQuickResume
// Imports: constants.js, qbankSessionService.js, logger.js
// Used by: HomeScreen.js
// ----------------------------------------------------------------

import { LS_KEYS } from "./constants.js";
import { qbankSessionService } from "./qbankSessionService.js";
import { repositoryReady } from "./user-data-repository.js";
import { logger } from "./logger.js";
import { ADAPTER_KEY, normalizeAdapterKey } from "./platform-keys.js";

export const QUICK_RESUME_WINDOW_MS = 5 * 60 * 60 * 1000;

const readJSON = (key, fallback) => {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch {
        return fallback;
    }
};
const writeJSON = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {} // best-effort UI preference
};

const dismissed = () => readJSON(LS_KEYS.QUICK_RESUME_DISMISSED, {}) || {};

const relative = stamp => {
    const minutes = Math.max(0, Math.round((Date.now() - stamp) / 60000));
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes}m ago`;
    return `${Math.round(minutes / 60)}h ago`;
};

export async function readQuickResume() {
    // Sessions live in the user-data repository on Tauri. At boot the
    // repository migrates them out of localStorage asynchronously, so a
    // read before it finishes sees nothing and the card vanishes after a
    // restart. Wait for it (with a cap so a stuck init cannot hide the
    // article entry too).
    try {
        await Promise.race([ repositoryReady, new Promise(resolve => setTimeout(resolve, 3000)) ]);
    } catch (error) {
        logger.warn("Quick Resume could not wait for user data", error, "QuickResume");
    }
    const at = Date.now();
    const skip = dismissed();
    let session = null;
    let article = null;

    try {
        const sessions = await qbankSessionService.getActiveSessions();
        const recent = (sessions || [])
            .map(item => ({ ...item, stamp: Date.parse(item.last_active_at || item.started_at || 0) || 0 }))
            .filter(item => item.stamp && at - item.stamp <= QUICK_RESUME_WINDOW_MS)
            .sort((a, b) => b.stamp - a.stamp);
        const top = recent[0];
        if (top && skip.session !== String(top.stamp)) {
            session = {
                kind: "session",
                id: top.id,
                bankId: top.question_bank || "",
                title: top.title || "Study session",
                bank: top.question_bank || "",
                answered: Number(top.current_question) || 0,
                total: Number(top.question_count) || 0,
                stamp: top.stamp,
                ago: relative(top.stamp)
            };
        }
    } catch (error) {
        logger.warn("Quick Resume could not read sessions", error, "QuickResume");
    }

    const record = readJSON(LS_KEYS.QUICK_RESUME_ARTICLE, null);
    if (record && record.at && at - record.at <= QUICK_RESUME_WINDOW_MS) {
        const adapter = String(record.adapter || "").toLowerCase();
        // Article and article-parts libraries only; drug-reference and
        // clinical-workflow resources are excluded.
        const allowed = !adapter || normalizeAdapterKey(adapter) === ADAPTER_KEY.ARTICLE || normalizeAdapterKey(adapter) === ADAPTER_KEY.ARTICLE_PARTS;
        if (allowed && skip.article !== String(record.at)) {
            article = {
                kind: "article",
                databaseId: record.databaseId,
                docId: record.docId,
                title: record.title || "Last article",
                library: record.libraryName || record.databaseId,
                stamp: record.at,
                ago: relative(record.at)
            };
        }
    }

    return { session, article };
}

export function dismissQuickResume(kind, stamp) {
    if (!kind || stamp == null) return;
    writeJSON(LS_KEYS.QUICK_RESUME_DISMISSED, { ...dismissed(), [kind]: String(stamp) });
}
