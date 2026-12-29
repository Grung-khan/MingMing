const __vite__mapDeps = (i, m = __vite__mapDeps, d = m.f || (m.f = [ "./crossBankAnalysisService.js", "./index.js", "./vendor.js", "./index.css" ])) => i.map(i => d[i]);

// ----------------------------------------------------------------
// qbankSessionService.js — local session management for the QBanks screens
//
// Manages CRUD operations for qbank sessions via localStorage (session
// records, answers, question order, session time, USMLE exam state,
// progress/stats caches, EPC-impact cache) and the scoped-key migration
// from the legacy unscoped keys. The persisted `qbank_*` storage keys
// are NOT renamed here — they are load-bearing (see ROADMAP §P3): backups
// and existing installs still carry them, and the repository's
// normalizeKey remaps them at the storage boundary.
//
// Exports: qbankSessionService, parseExamScope, getLatestEpc, saveSessionEpcImpact
// Imports: index.js (storage, logger, getUserId), user-data-repository.js
// Used by: crossBankAnalysisService.js, qbank.js, ui-components.js (reset)
// ----------------------------------------------------------------

var e = Object.defineProperty, t = (t, s, r) => ((t, s, r) => s in t ? e(t, s, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: r
}) : t[s] = r)(t, "symbol" != typeof s ? s + "" : s, r);

import { safeLocalStorage as i } from "./helpers.js";
import { logger as n } from "./logger.js";
import { getUserId as c, getProgressScopeId } from "./platform.js";
// retry-on-import helper — the vendor `_` builtin (defined in vendor-map.json).
import { _ as retryImport } from "./vendor.js";
import { userDataRepository as UdRepo } from "./user-data-repository.js";
import { groupAnswerRows, wipeQbankDataKeys } from "./qbank-session-core.js";
import { normalizePlatform as normalizePlatformKey } from "./platform-keys.js";

const l = "epcPersistenceService";

function u() {
    return c();
}

function S(e) {
    return `qbank_session_epc_impact_cache_${e}`;
}

function m(e) {
    try {
        const t = i.getItem(S(e));
        if (!t) return {};
        const s = JSON.parse(t);
        return s && "object" == typeof s ? s : {};
    } catch {
        return {};
    }
}

function _(e) {
    const t = u();
    if (!t || 0 === e.length) return new Map;
    const s = m(t), r = new Map;
    for (const i of e) {
        const e = s[i], o = e && "object" == typeof e ? e.value : e;
        "number" == typeof o && Number.isFinite(o) && r.set(i, o);
    }
    return r;
}

function epcScope(e, t) {
    // getLatestEpc has been called as (examType, scope) and as (scope).
    const s = [ t, e ].find(e => e && "object" == typeof e && !Array.isArray(e) && ("questionBank" in e || "platform" in e));
    if (!s) return null;
    const r = String(s.questionBank ?? "").trim();
    return {
        questionBank: r,
        platform: String(s.platform ?? "").trim().toLowerCase()
    };
}

async function getLatestEpc(e, t) {
    // Local-only: the newest cached impact for this bank, never another one.
    const s = u();
    if (!s) return null;
    const r = epcScope(e, t);
    if (!r || !r.questionBank) return null;
    const examType = "string" == typeof e ? e.trim() : "";
    try {
        let best = null;
        for (const record of Object.values(m(s))) {
            // Legacy entries are bare numbers: they carry no bank, so they
            // can never be attributed to a scope.
            if (!record || "object" != typeof record || Array.isArray(record)) continue;
            if (String(record.bank ?? "") !== r.questionBank) continue;
            if (r.platform && record.platform && String(record.platform).toLowerCase() !== r.platform) continue;
            if (examType && record.examType && String(record.examType) !== examType) continue;
            if (!best || Number(record.at) > Number(best.at)) best = record;
        }
        return best ? { epc_value: best.value, question_bank: best.bank } : null;
    } catch {
        return null;
    }
}

async function saveSessionEpcImpact(e, t, s, r, a) {
    const c = u();
    if (!c || !e) return;
    const d = Math.round(100 * (a - r)) / 100, cache = m(c);
    cache[e] = {
        value: d,
        bank: s && s.questionBank ? String(s.questionBank) : null,
        platform: s && s.platform ? String(s.platform).toLowerCase() : null,
        examType: t ? String(t) : null,
        at: Date.now()
    };
    try {
        i.setItem(S(c), JSON.stringify(cache)) || n.warn("Failed to cache session EPC impact locally", {
            userId: c
        }, l);
    } catch (t) {
        n.warn("Failed to cache session EPC impact locally", {
            userId: c
        }, l);
    }
}

function parseExamScope(e, t, s) {
    const r = String(e ?? "").trim().toLowerCase(), i = String(t ?? "").replace(/^local:/i, "").trim();
    return r && i ? {
        platform: r,
        questionBank: i,
        bankName: s?.trim() || i
    } : null;
}

const QbankSessionService = class QbankSessionServiceImpl {
    constructor() {
        t(this, "SESSION_CACHE_KEY", "qbank_session_cache"), t(this, "ANSWERS_CACHE_KEY", "qbank_answers_cache"),
        t(this, "ACTIVE_SESSIONS_KEY", "qbank_active_sessions"), t(this, "PROGRESS_CACHE_KEY", "qbank_progress_cache"),
        t(this, "STATS_CACHE_KEY", "qbank_stats_cache"), t(this, "PENDING_ANSWERS_KEY", "qbank_pending_answers"),
        t(this, "PENDING_PROGRESS_KEY", "qbank_pending_progress"), t(this, "QUESTION_ORDER_KEY", "qbank_session_qorder"),
        t(this, "SCOPED_MIGRATION_MARKER_BASE", "qbank_scoped_migration_done"), t(this, "activeSessionId", null),
        t(this, "pendingAnswers", new Map), t(this, "syncInProgress", !1), t(this, "sessionSyncPromises", new Map),
        t(this, "resetInProgress", !1), this.migrateAndCleanupLegacyStorage(), this.loadPendingAnswers();
    }
    getStorageScopeUserId() {
        return getProgressScopeId();
    }
    getLocalUserIdFallback() {
        return c();
    }
    scopedKey(e) {
        return `${e}_${this.getStorageScopeUserId()}`;
    }
    scopedCompositeKey(e, t) {
        return `${this.scopedKey(e)}_${t}`;
    }
    getMigrationMarkerKey() {
        return `${this.SCOPED_MIGRATION_MARKER_BASE}_${this.getStorageScopeUserId()}`;
    }
    // Legacy unscoped storage is MERGED into the scoped keys before it is
    // removed: the scoped value wins per key, the legacy one only fills the
    // gaps. Removing first (the old behaviour) lost every key the scoped
    // blob did not carry. A legacy key is dropped only after its merged
    // write succeeded, and the marker is only set when all of them did.
    mergeObjectBlob(e, t) {
        try {
            const s = JSON.parse(e), r = JSON.parse(t);
            if (!s || "object" != typeof s || Array.isArray(s) || !r || "object" != typeof r || Array.isArray(r)) return null;
            return JSON.stringify({
                ...r,
                ...s
            });
        } catch {
            return null;
        }
    }
    mergeActiveSessions(e, t) {
        try {
            const s = JSON.parse(e), r = JSON.parse(t);
            if (!Array.isArray(s) || !Array.isArray(r)) return null;
            const o = new Map;
            for (const e of r) e && e.id && o.set(e.id, e);
            for (const e of s) e && e.id && o.set(e.id, e);
            return JSON.stringify([ ...o.values() ]);
        } catch {
            return null;
        }
    }
    mergeAnswersBlob(e, t) {
        try {
            const s = JSON.parse(e), r = JSON.parse(t);
            if (!s || "object" != typeof s || Array.isArray(s) || !r || "object" != typeof r || Array.isArray(r)) return null;
            const o = {
                ...r,
                ...s
            };
            for (const [e, t] of Object.entries(s)) {
                const s = r[e];
                if (!Array.isArray(t) || !Array.isArray(s)) continue;
                const a = new Map;
                for (const e of s) e && null != e.question_id && a.set(String(e.question_id), e);
                for (const e of t) {
                    if (!e || null == e.question_id) continue;
                    const t = String(e.question_id), s = a.get(t);
                    (!s || String(e.answered_at || "") >= String(s.answered_at || "")) && a.set(t, e);
                }
                o[e] = [ ...a.values() ];
            }
            return JSON.stringify(o);
        } catch {
            return null;
        }
    }
    mergeSuffixValue(e, t, s) {
        // e = scoped (destination), t = legacy, s = base key. Objects merge
        // with the destination winning per top-level key; a non-object JSON
        // value keeps the destination. An unparseable side returns null so
        // the caller leaves the legacy key alone.
        try {
            const r = JSON.parse(e), o = JSON.parse(t);
            if (r && "object" == typeof r && !Array.isArray(r) && o && "object" == typeof o && !Array.isArray(o)) {
                const n = {
                    ...o,
                    ...r
                };
                if (s === this.PROGRESS_CACHE_KEY) {
                    const a = o.questions && "object" == typeof o.questions ? o.questions : {}, c = r.questions && "object" == typeof r.questions ? r.questions : {};
                    n.questions = {
                        ...a,
                        ...c
                    };
                }
                return JSON.stringify(n);
            }
            return e;
        } catch {
            return null;
        }
    }
    migrateAndCleanupLegacyStorage() {
        try {
            const e = this.getMigrationMarkerKey();
            if ("1" === i.getItem(e)) return;
            let ok = !0;
            const mergeKey = (e, t) => {
                const s = i.getItem(this.scopedKey(e)), r = i.getItem(e);
                if (null === r) return;
                const o = null === s ? r : t(s, r);
                if (null === o) {
                    ok = !1;
                    return;
                }
                i.setItem(this.scopedKey(e), o) ? i.removeItem(e) : ok = !1;
            };
            mergeKey(this.SESSION_CACHE_KEY, (e, t) => this.mergeObjectBlob(e, t));
            mergeKey(this.PENDING_ANSWERS_KEY, (e, t) => this.mergeObjectBlob(e, t));
            mergeKey(this.PENDING_PROGRESS_KEY, (e, t) => this.mergeObjectBlob(e, t));
            mergeKey(this.ACTIVE_SESSIONS_KEY, (e, t) => this.mergeActiveSessions(e, t));
            mergeKey(this.ANSWERS_CACHE_KEY, (e, t) => this.mergeAnswersBlob(e, t));
            if ("undefined" != typeof localStorage) {
                const baseKeys = [ this.PROGRESS_CACHE_KEY, this.STATS_CACHE_KEY, "qbank_session_time" ], stored = Object.keys(localStorage);
                for (const key of stored) for (const base of baseKeys) {
                    const legacyPrefix = `${base}_`;
                    if (!key.startsWith(legacyPrefix)) continue;
                    const scopedPrefix = `${this.scopedKey(base)}_`;
                    if (key.startsWith(scopedPrefix)) continue;
                    const suffix = key.slice(legacyPrefix.length);
                    if (!suffix) continue;
                    const legacy = i.getItem(key);
                    if (null === legacy) continue;
                    const target = `${scopedPrefix}${suffix}`, scoped = i.getItem(target);
                    const merged = null === scoped ? legacy : this.mergeSuffixValue(scoped, legacy, base);
                    if (null === merged) {
                        ok = !1;
                        continue;
                    }
                    i.setItem(target, merged) ? i.removeItem(key) : ok = !1;
                }
            }
            ok && i.setItem(e, "1");
        } catch (e) {
            n.warn("Failed to migrate legacy session storage keys", e, "qbankSessionService");
        }
    }
    // ROADMAP §P2c follow-up: one row per answer. The answers cache used to
    // be ONE blob per user ({sessionId: [answer...]}) that every answer
    // fully parsed and fully rewrote — O(history) JSON churn per answer,
    // with no debounce. The rows are keyed
    //   qbank_answers_cache_<uid>_<sessionId>__<questionId>
    // The separator is "__" because a session id is a UUID (no "_"), so a
    // prefix scan per session is one index seek and the suffix IS the
    // question id. Backup rescope (ui-components.js rescopeUserKey) cuts at
    // the first "_" after qbank_answers_cache_ and keeps the rest, so the
    // session/question suffix survives a user-id replacement.
    answersRowScopedPrefix() {
        return `${this.scopedKey(this.ANSWERS_CACHE_KEY)}_`;
    }
    sessionAnswersPrefix(e) {
        return `${this.answersRowScopedPrefix()}${e}__`;
    }
    answerRowKey(e, t) {
        return `${this.sessionAnswersPrefix(e)}${t}`;
    }
    liftAnswersBlob() {
        // Absorb the legacy blob into rows once, then drop it — the same
        // migration the flashcard progress rows went through. Rows written
        // first win; the blob only fills what the rows do not have.
        try {
            const t = this.readScoped(this.ANSWERS_CACHE_KEY);
            if (!t) return;
            const s = JSON.parse(t);
            if (!s || "object" != typeof s || Array.isArray(s)) return;
            let r = 0, ok = !0;
            for (const [t, a] of Object.entries(s)) if (Array.isArray(a)) for (const s of a) {
                if (!s || "object" != typeof s || null == s.question_id) continue;
                const a = this.answerRowKey(t, s.question_id);
                if (null !== i.getItem(a)) continue;
                i.setItem(a, JSON.stringify(s)) ? r += 1 : ok = !1;
            }
            if (ok) {
                i.removeItem(this.scopedKey(this.ANSWERS_CACHE_KEY)), i.removeItem(this.ANSWERS_CACHE_KEY); // best-effort cache
            } else {
                // The blob is the only copy of the rows that did not land:
                // keep it until a later read can finish the lift.
                n.error("Legacy answers blob kept: some rows could not be written", {
                    written: r
                }, "qbankSessionService");
            }
            r > 0 && n.info("Answers blob lifted to one row per answer", {
                answers: r
            }, "qbankSessionService");
        } catch (t) {
            n.warn("Failed to lift legacy answers blob", t, "qbankSessionService");
        }
    }
    readScoped(e) {
        const t = this.scopedKey(e), s = i.getItem(t);
        if (null !== s) return s;
        const r = i.getItem(e);
        // best-effort cache: the legacy key stays readable if this copy fails
        return null !== r && i.setItem(t, r), r;
    }
    writeScoped(e, t) {
        // Same-value skip: callers stringify whole blobs on every update, and
        // rewriting identical content is pure churn (and a spurious failure
        // surface). An unchanged value reports success without a write.
        const s = this.scopedKey(e);
        return i.getItem(s) === t ? !0 : i.setItem(s, t);
    }
    removeScoped(e) {
        const t = i.removeItem(this.scopedKey(e)), s = i.removeItem(e);
        return t && s;
    }
    readScopedComposite(e, t) {
        const s = this.scopedCompositeKey(e, t), r = i.getItem(s);
        if (null !== r) return r;
        const o = i.getItem(`${e}_${t}`);
        // best-effort cache: the legacy key stays readable if this copy fails
        return null !== o && i.setItem(s, o), o;
    }
    writeScopedComposite(e, t, s) {
        // Same-value skip, as in writeScoped.
        const r = this.scopedCompositeKey(e, t);
        return i.getItem(r) === s ? !0 : i.setItem(r, s);
    }
    extractErrorMessage(e) {
        if (e instanceof Error) return e.message;
        if (null !== e && "object" == typeof e) {
            const t = e;
            if ("string" == typeof t.message) {
                const e = "string" == typeof t.details ? ` (${t.details})` : "", s = "string" == typeof t.code ? ` [${t.code}]` : "";
                return `${t.message}${e}${s}`;
            }
            return JSON.stringify(e);
        }
        return String(e);
    }
    isValidUUID(e) {
        return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(e);
    }
    async startSession(e) {
        const t = crypto.randomUUID(), s = (new Date).toISOString(), r = {
            id: t,
            user_id: "",
            title: e.title,
            platform: e.platform,
            question_bank: e.questionBank,
            mode: e.mode,
            question_count: e.questionCount,
            current_question: 0,
            disciplines: e.filters.disciplines || [],
            systems: e.filters.systems || [],
            topics: e.filters.topics || [],
            difficulty_levels: e.filters.difficulty || [ 1, 2, 3, 4, 5 ],
            marked_only: e.filters.markedOnly || !1,
            images_only: e.filters.imagesOnly || !1,
            statuses: e.filters.statuses || [ "not-answered", "answered-incorrect", "answered-correct" ],
            started_at: s,
            last_active_at: s,
            is_active: !0
        };
        return this.cacheSessionToLocalStorage(r) && n.info("Session saved to localStorage", {
            sessionId: t
        }, "qbankSessionService"), this.activeSessionId = t, t;
    }
    async recordAnswer(e, t, s, r, i, a = !1, c = !1, l = !1, u, S) {
        const _ = {
            session_id: e,
            question_id: t,
            selected_answer_key: s || void 0,
            correct_answer_key: r || void 0,
            is_correct: !l && s === r,
            is_marked: a,
            is_omitted: l,
            used_hint: c,
            subject: u || void 0,
            system: S || void 0,
            time_spent: Math.round(i),
            answered_at: (new Date).toISOString()
        };
        this.cacheAnswerToLocalStorage(e, _);
    }
    async completeSession(e, t) {
        const s = this.getSessionFromLocalStorage(e);
        if (s) {
            s.completed_at = (new Date).toISOString(), s.is_active = !1, void 0 !== t && (s.elapsed_time = t),
            this.cacheSessionToLocalStorage(s);
            const r = `${s.platform}_${s.question_bank}`;
            this.invalidateProgressCache(r);
        }
        if (this.activeSessionId = null, s) try {
            const {triggerEPCRecalculation: triggerRecalc} = await retryImport(() => import("./crossBankAnalysisService.js"), __vite__mapDeps([ 0, 1, 2, 3 ]), import.meta.url);
            await triggerRecalc(s.question_bank, s.question_bank, s.platform, e);
        } catch (err) {
            n.error("EPC recalculation after session completion failed", err, "qbankSessionService");
        }
    }
    async resumeSession(e) {
        const t = this.getSessionFromLocalStorage(e), s = this.getAnswersFromLocalStorage(e);
        t && this.updateSessionFieldInLocalStorage(e, {});
        return t ? (this.activeSessionId = e, n.info("Resumed session from localStorage", {
            sessionId: e,
            answeredCount: s.length
        }, "qbankSessionService"), {
            session: t,
            answers: s
        }) : null;
    }
    async updateCurrentQuestion(e, t, s) {
        // Elapsed time has ONE writer: the qbank_session_time row. The
        // patch field is routed there by updateSessionFieldInLocalStorage
        // and never lands in the blob. It used to be merged into the blob
        // as well, and the two copies diverged when completeSession
        // updated only the blob. Readers fall back from a legacy blob
        // elapsed_time to the row.
        const r = {
            current_question: t
        };
        void 0 !== s && (r.elapsed_time = s), this.updateSessionFieldInLocalStorage(e, r);
    }
    saveSessionTime(e, t) {
        // Only the time row. This row is the sole post-migration copy of
        // elapsed_time; updateSessionFieldInLocalStorage strips any legacy
        // blob copy (migrating its value here first) on the next blob write.
        try {
            this.writeScopedComposite("qbank_session_time", e, String(t)) || n.warn("Failed to save session time", {
                sessionId: e
            }, "qbankSessionService");
        } catch {}
    }
    getSessionTime(e) {
        try {
            const t = this.readScopedComposite("qbank_session_time", e);
            return t && parseInt(t, 10) || 0;
        } catch {
            return 0;
        }
    }
    updateSessionFieldInLocalStorage(e, t) {
        try {
            const s = this.readScoped(this.SESSION_CACHE_KEY);
            if (!s) return;
            const r = JSON.parse(s), cur = r[e];
            if (!cur) return;
            // elapsed_time and usmle_exam_state live in their scoped rows,
            // never in the blob. A legacy blob copy is migrated on this
            // write and then dropped: elapsed migrates blob-first (the blob
            // was the authoritative copy readers preferred, and
            // completeSession updated only it), while the exam state
            // migrates only when no row exists yet (the row was written
            // first and readers preferred it, so a stale blob copy must
            // never overwrite a newer row).
            const patch = {
                ...t
            }, explicitElapsed = patch.elapsed_time, explicitUsmle = patch.usmle_exam_state;
            delete patch.elapsed_time, delete patch.usmle_exam_state;
            // Pre-write side values: a changed explicit elapsed/exam value
            // is a real change (the 15s heartbeat tick on the same
            // question), so it must still bump last_active_at below even
            // when every patch field is unchanged.
            const sideBefore = void 0 !== explicitElapsed ? this.getSessionTime(e) : null;
            const usmleBefore = void 0 !== explicitUsmle ? this.readScopedComposite("usmle_exam_state", e) : null;
            let migrated = !1;
            if (void 0 !== cur.elapsed_time) {
                // An explicit patch value (written below) wins over the
                // legacy blob copy; without one, the blob value migrates.
                void 0 === explicitElapsed && this.saveSessionTime(e, cur.elapsed_time);
                delete cur.elapsed_time, migrated = !0;
            }
            void 0 !== explicitElapsed && this.saveSessionTime(e, explicitElapsed);
            if (void 0 !== cur.usmle_exam_state) {
                const u = cur.usmle_exam_state;
                delete cur.usmle_exam_state, migrated = !0;
                void 0 === explicitUsmle && null === this.readScopedComposite("usmle_exam_state", e) && this.writeScopedComposite("usmle_exam_state", e, "string" == typeof u ? u : JSON.stringify(u));
            }
            void 0 !== explicitUsmle && this.writeScopedComposite("usmle_exam_state", e, "string" == typeof explicitUsmle ? explicitUsmle : JSON.stringify(explicitUsmle));
            const keys = Object.keys(patch);
            const sideChanged = void 0 !== explicitElapsed && String(explicitElapsed) !== String(sideBefore) || void 0 !== explicitUsmle && ("string" == typeof explicitUsmle ? explicitUsmle : JSON.stringify(explicitUsmle)) !== usmleBefore;
            // Dirty check: a patch whose values are all already stored — and
            // whose side-row values did not move — must not rewrite the blob
            // (nor bump last_active_at). An empty patch with no side values
            // is the explicit resume touch and always falls through; a
            // changed elapsed still bumps last_active_at (heartbeat) but
            // lands only in the time row.
            if (!migrated && !sideChanged && (keys.length > 0 ? !keys.some(k => JSON.stringify(cur[k]) !== JSON.stringify(patch[k])) : void 0 !== explicitElapsed || void 0 !== explicitUsmle)) return;
            r[e] = {
                ...cur,
                ...patch,
                // Quick Resume: the last time this session was touched.
                last_active_at: (new Date).toISOString()
            }, this.writeScoped(this.SESSION_CACHE_KEY, JSON.stringify(r)) || n.warn("Failed to update session field", {
                sessionId: e
            }, "qbankSessionService");
        } catch {}
    }
    async getAllSessions(e, t) {
        const r = this.getSessionsFromLocalStorage(e, t);
        const i = _(r.filter(e => e.completed_at && e.id).map(e => e.id));
        // QB-14: one answer scan for the whole list (it used to run a prefix
        // scan per session), then the exact per-session fallback order:
        // rows -> pending map -> pending blob -> [].
        const grouped = this.answersGroupedBySession();
        const pending = Array.from(this.pendingAnswers.values());
        const pendingBlob = (() => {
            try {
                const e = this.readScoped(this.PENDING_ANSWERS_KEY);
                return e ? Object.values(JSON.parse(e)) : [];
            } catch {
                return [];
            }
        })();
        const answersFor = (id) => {
            const rows = grouped.get(id);
            if (rows && rows.length > 0) return rows;
            const a = pending.filter(t => t.session_id === id);
            if (a.length > 0) return a;
            const s = pendingBlob.filter(t => t.session_id === id);
            return s.length > 0 ? s : [];
        };
        return r.map(e => {
            const t = e.id ? answersFor(e.id) : [], s = t.filter(e => !e.is_omitted), r = s.length;
            return {
                ...e,
                answered_count: r > 0 ? r : e.completed_at ? e.question_count || (e.current_question ?? -1) + 1 : 0,
                correct_count: s.filter(e => e.is_correct).length,
                total_time: (() => {
                    const s = e.elapsed_time || 0;
                    if (s > 0) return s;
                    const r = e.id ? this.getSessionTime(e.id) : 0;
                    return r > 0 ? r : t.reduce((e, t) => e + (t.time_spent || 0), 0);
                })(),
                epc_delta: e.id ? i.get(e.id) ?? null : null
            };
        });
    }
    answersGroupedBySession() {
        // One prefix scan for the whole history list. The legacy blob is
        // lifted once, the rows are grouped by the session-id segment before
        // "__", and each group is sorted once by answered_at.
        this.liftAnswersBlob();
        const e = this.answersRowScopedPrefix(), t = "function" == typeof i.entriesWithPrefixParsed ? i.entriesWithPrefixParsed(e) : null;
        const s = groupAnswerRows(t || i.entriesWithPrefix(e) || {});
        for (const e of s.values()) e.sort((e, t) => String(e.answered_at || "").localeCompare(String(t.answered_at || "")));
        return s;
    }
    getSessionsFromLocalStorage(e, t) {
        try {
            const s = this.readScoped(this.SESSION_CACHE_KEY);
            if (!s) return [];
            const map = JSON.parse(s);
            // One-time lazy normalization: rewrite legacy platform values
            // (e.g. "uworld"/"amboss"/"nbme") to canonical keys so stored data
            // stays consistent after the brand rename. No-op once clean.
            let changed = !1;
            for (const [id, rec] of Object.entries(map)) {
                if (!rec || "object" != typeof rec) continue;
                const canon = normalizePlatformKey(rec.platform);
                if (rec.platform && canon && rec.platform !== canon) {
                    map[id] = { ...rec, platform: canon };
                    changed = !0;
                }
            }
            if (changed) this.writeScoped(this.SESSION_CACHE_KEY, JSON.stringify(map));
            let r = Object.values(map);
            if (e) {
                const want = normalizePlatformKey(e);
                r = r.filter(t => normalizePlatformKey(t.platform) === want);
            }
            if (t) {
                let e = r.filter(e => e.question_bank === t);
                if (0 === e.length) {
                    const s = t.replace(/-(?:\d{4}|v\d+[\w.]*)$/i, "");
                    s !== t && (e = r.filter(e => (e.question_bank || "").replace(/-(?:\d{4}|v\d+[\w.]*)$/i, "") === s));
                }
                r = e;
            }
            return r.sort((e, t) => new Date(t.started_at || 0).getTime() - new Date(e.started_at || 0).getTime());
        } catch (s) {
            return [];
        }
    }
    async migrateSessionsToBankId(e, t, s) {
        try {
            const r = this.readScoped(this.SESSION_CACHE_KEY);
            if (r) {
                const i = JSON.parse(r), o = s.toLowerCase();
                let changed = !1;
                const wantPlatform = normalizePlatformKey(e);
                for (const [s, r] of Object.entries(i)) if (normalizePlatformKey(r.platform) === wantPlatform && r.question_bank !== t) {
                    const e = (r.question_bank || "").toLowerCase();
                    e !== o && e.match(/^[a-z0-9][-a-z0-9]*$/) || (i[s] = {
                        ...r,
                        question_bank: t
                    }, changed = !0);
                }
                changed && !this.writeScoped(this.SESSION_CACHE_KEY, JSON.stringify(i)) && n.warn("Failed to migrate session bank ids", void 0, "qbankSessionService");
            }
        } catch {}
    }
    async deleteSession(e) {
        return this.activeSessionId === e && (this.activeSessionId = null), this.removeSessionFromLocalStorage(e),
        this.removeAnswersFromLocalStorage(e), !0;
    }
    async renameSession(e, t) {
        const s = t.trim();
        if (!s) return !1;
        const r = this.getSessionFromLocalStorage(e);
        return r && (r.title = s, this.cacheSessionToLocalStorage(r)), !0;
    }
    async deleteAllSessions(e, t) {
        const s = this.getSessionsFromLocalStorage(e, t).map(e => e.id).filter(Boolean);
        for (const o of s) this.activeSessionId === o && (this.activeSessionId = null),
        this.removeSessionFromLocalStorage(o);
        return !0;
    }
    async abandonSession(e) {
        const t = this.getSessionFromLocalStorage(e);
        t && (t.is_active = !1, this.cacheSessionToLocalStorage(t)),
        this.activeSessionId === e && (this.activeSessionId = null), this.removeSessionFromLocalStorage(e);
    }
    cacheSessionToLocalStorage(e) {
        try {
            const t = this.readScoped(this.SESSION_CACHE_KEY), s = t ? JSON.parse(t) : {};
            if (!e.id) return !1;
            // elapsed_time / usmle_exam_state are stripped into their scoped
            // rows (the sole copies); the blob record never carries them.
            // A record read back from a legacy blob migrates its values the
            // same way updateSessionFieldInLocalStorage does.
            const rec = {
                ...e
            };
            if (rec.platform) rec.platform = normalizePlatformKey(rec.platform);
            if (void 0 !== rec.elapsed_time) {
                this.saveSessionTime(rec.id, rec.elapsed_time), delete rec.elapsed_time;
            }
            if (void 0 !== rec.usmle_exam_state) {
                const u = rec.usmle_exam_state;
                delete rec.usmle_exam_state;
                null === this.readScopedComposite("usmle_exam_state", rec.id) && this.writeScopedComposite("usmle_exam_state", rec.id, "string" == typeof u ? u : JSON.stringify(u));
            }
            // Unchanged record: skip the whole-blob rewrite.
            if (s[e.id] && JSON.stringify(s[e.id]) === JSON.stringify(rec)) return !0;
            s[e.id] = rec;
            if (!this.writeScoped(this.SESSION_CACHE_KEY, JSON.stringify(s))) return n.error("Session NOT saved (storage rejected the write)", {
                sessionId: e.id
            }, "qbankSessionService"), !1;
            return n.info("Cached session to localStorage", {
                sessionId: e.id
            }, "qbankSessionService"), !0;
        } catch (t) {
            return n.warn("Failed to cache session to localStorage", t, "qbankSessionService"), !1;
        }
    }
    getSessionFromLocalStorage(e) {
        try {
            const t = this.readScoped(this.SESSION_CACHE_KEY), rec = t && JSON.parse(t)[e] || null;
            if (rec && rec.platform) rec.platform = normalizePlatformKey(rec.platform);
            // Read-through: elapsed_time lives in the time row now, so a
            // record without the legacy blob field reports the row value.
            // A legacy blob field, when present, is left alone — it was the
            // copy readers preferred and may be newer than the row.
            if (rec && void 0 === rec.elapsed_time) {
                const row = this.getSessionTime(e);
                row > 0 && (rec.elapsed_time = row);
            }
            return rec;
        } catch (t) {
            return n.warn("Failed to get session from localStorage", t, "qbankSessionService"),
            null;
        }
    }
    cacheAnswerToLocalStorage(e, t) {
        try {
            // One row per answer — no whole-blob parse/rewrite. An identical
            // row is not rewritten.
            this.liftAnswersBlob();
            const key = this.answerRowKey(e, t.question_id), val = JSON.stringify(t);
            i.getItem(key) !== val && (i.setItem(key, val) || n.error("Answer NOT saved (storage rejected the write)", {
                sessionId: e,
                questionId: t.question_id
            }, "qbankSessionService"));
        } catch (s) {
            n.warn("Failed to cache answer to localStorage", s, "qbankSessionService");
        }
    }
    getAnswersFromLocalStorage(e) {
        try {
            this.liftAnswersBlob();
            // §P2c follow-up: per-session prefix scan; the Rust-parsed
            // snapshot skips the per-row JSON.parse when it is available.
            const prefix = this.sessionAnswersPrefix(e);
            const parsed = "function" == typeof i.entriesWithPrefixParsed ? i.entriesWithPrefixParsed(prefix) : null;
            const s = [];
            const absorb = (e) => {
                e && "object" == typeof e && !Array.isArray(e) && s.push(e);
            };
            if (parsed) for (const e of Object.values(parsed)) absorb(e); else for (const t of Object.values(i.entriesWithPrefix(prefix) || {})) {
                try {
                    absorb(JSON.parse(t));
                } catch {}
            }
            if (s.length > 0) return s.sort((e, t) => String(e.answered_at || "").localeCompare(String(t.answered_at || "")));
            const a = Array.from(this.pendingAnswers.values()).filter(t => t.session_id === e);
            if (a.length > 0) return a;
            const c = this.readScoped(this.PENDING_ANSWERS_KEY);
            if (c) {
                const t = JSON.parse(c), s = Object.values(t).filter(t => t.session_id === e);
                if (s.length > 0) return s;
            }
            return [];
        } catch (t) {
            return n.warn("Failed to get answers from localStorage", t, "qbankSessionService"),
            [];
        }
    }
    upsertAnswerFieldInLocalStorage(e, t, s) {
        try {
            this.liftAnswersBlob();
            const r = this.answerRowKey(e, t);
            let a = null;
            const c = i.getItem(r);
            if (null !== c) try {
                a = JSON.parse(c);
            } catch {}
            const l = a && "object" == typeof a && !Array.isArray(a) ? {
                ...a,
                ...s
            } : {
                session_id: e,
                question_id: t,
                is_marked: !1,
                is_correct: !1,
                is_omitted: !0,
                used_hint: !1,
                time_spent: 0,
                answered_at: (new Date).toISOString(),
                ...s
            };
            // Same-value skip: re-applying the stored values (e.g. a repeated
            // mark toggle at the same value) must not rewrite the row.
            const serialized = JSON.stringify(l);
            c !== serialized && (i.setItem(r, serialized) || n.error("Answer update NOT saved (storage rejected the write)", {
                sessionId: e,
                questionId: t
            }, "qbankSessionService"));
        } catch (r) {
            n.warn("Failed to upsert answer field in localStorage", r, "qbankSessionService");
        }
    }
    removeSessionFromLocalStorage(e) {
        try {
            const t = this.readScoped(this.SESSION_CACHE_KEY);
            if (t) {
                const s = JSON.parse(t);
                delete s[e], this.writeScoped(this.SESSION_CACHE_KEY, JSON.stringify(s)) || n.warn("Failed to remove session row", {
                    sessionId: e
                }, "qbankSessionService");
            }
            const s = this.readScoped(this.ACTIVE_SESSIONS_KEY);
            if (s) {
                const t = JSON.parse(s).filter(t => t.id !== e);
                this.writeScoped(this.ACTIVE_SESSIONS_KEY, JSON.stringify(t)) || n.warn("Failed to remove active session row", {
                    sessionId: e
                }, "qbankSessionService");
            }
            this.removeAnswersFromLocalStorage(e);
            this.cleanupSessionArtifacts(e);
            n.info("Removed session from localStorage cache", {
                sessionId: e
            }, "qbankSessionService");
        } catch (t) {
            n.warn("Failed to remove session from localStorage", t, "qbankSessionService");
        }
    }
    removeAnswersFromLocalStorage(e) {
        try {
            // Absorb the blob first so its answers become removable rows,
            // then drop every row of this session in one prefix scan.
            this.liftAnswersBlob();
            const t = this.sessionAnswersPrefix(e);
            let ok = !0;
            for (const s of Object.keys(i.entriesWithPrefix(t) || {})) ok = i.removeItem(t + s) && ok;
            ok || n.warn("Some answer rows could not be removed", {
                sessionId: e
            }, "qbankSessionService");
        } catch {}
    }
    removePendingAnswersForSession(e) {
        try {
            let changed = !1;
            for (const [k, v] of this.pendingAnswers) if (v && v.session_id === e) {
                this.pendingAnswers.delete(k), changed = !0;
            }
            if (changed) {
                this.savePendingAnswers();
                return;
            }
            const raw = this.readScoped(this.PENDING_ANSWERS_KEY);
            if (!raw) return;
            const obj = JSON.parse(raw);
            let dirty = !1;
            for (const [k, v] of Object.entries(obj)) if (v && v.session_id === e) {
                delete obj[k], dirty = !0;
            }
            if (dirty) this.writeScoped(this.PENDING_ANSWERS_KEY, JSON.stringify(obj)) || n.warn("Failed to rewrite pending answers for session", {
                sessionId: e
            }, "qbankSessionService");
        } catch (t) {
            n.warn("Failed to remove pending answers for session", t, "qbankSessionService");
        }
    }
    cleanupSessionArtifacts(e) {
        // Every per-session key family this service writes (satellite keys;
        // session-cache/active-list rows are managed by the caller).
        i.removeItem(this.scopedCompositeKey(this.QUESTION_ORDER_KEY, e));
        i.removeItem(this.scopedCompositeKey("qbank_session_time", e));
        i.removeItem(this.scopedCompositeKey("usmle_exam_state", e));
        this.removePendingAnswersForSession(e);
    }
    removeAnswerRowsForSessionsWhere(e) {
        // Per-bank reset used to rewrite the answers blob, dropping every
        // session whose id matched; same predicate over the row keys now —
        // the session id is the key segment before "__".
        try {
            this.liftAnswersBlob();
            const t = this.answersRowScopedPrefix();
            for (const s of Object.keys(i.entriesWithPrefix(t) || {})) {
                const r = s.split("__")[0];
                try {
                    e(r) && i.removeItem(t + s);
                } catch {}
            }
        } catch (t) {
            n.warn("Failed to remove answer rows for matching sessions", t, "qbankSessionService");
        }
    }
    getCachedSessions(e, t) {
        try {
            const s = this.readScoped(this.SESSION_CACHE_KEY);
            if (!s) return [];
            const r = JSON.parse(s);
            let i = Object.values(r);
            return e && (i = i.filter(t => normalizePlatformKey(t.platform) === normalizePlatformKey(e))), t && (i = i.filter(e => e.question_bank === t)),
            i = i.filter(e => e.is_active && !e.completed_at), i;
        } catch (s) {
            return n.warn("Failed to get cached sessions", s, "qbankSessionService"), [];
        }
    }
    getAllCachedSessionsForSync() {
        try {
            const e = this.readScoped(this.SESSION_CACHE_KEY);
            if (!e) return [];
            const t = JSON.parse(e);
            return Object.values(t);
        } catch (e) {
            return n.warn("Failed to get cached sessions for sync", e, "qbankSessionService"),
            [];
        }
    }
    savePendingAnswers() {
        try {
            const e = {};
            this.pendingAnswers.forEach((t, s) => {
                e[s] = t;
            }), this.writeScoped(this.PENDING_ANSWERS_KEY, JSON.stringify(e)) || n.error("Pending answers NOT saved (storage rejected the write)", {
                count: this.pendingAnswers.size
            }, "qbankSessionService");
        } catch {}
    }
    loadPendingAnswers() {
        try {
            const e = this.readScoped(this.PENDING_ANSWERS_KEY);
            if (!e) return;
            const t = JSON.parse(e);
            for (const [s, r] of Object.entries(t)) this.pendingAnswers.set(s, r);
        } catch {}
    }
    getPendingAnswerCount() {
        return this.pendingAnswers.size;
    }
    saveSessionQuestionOrder(e, t) {
        try {
            const s = this.writeScopedComposite(this.QUESTION_ORDER_KEY, e, JSON.stringify(t));
            this.updateSessionFieldInLocalStorage(e, {
                question_ids: t
            }), s || n.error("Session question order NOT saved (storage rejected the write)", {
                sessionId: e
            }, "qbankSessionService");
        } catch (s) {
            n.warn("Failed to save session question order", s, "qbankSessionService");
        }
    }
    loadSessionQuestionOrder(e) {
        try {
            const t = this.readScopedComposite(this.QUESTION_ORDER_KEY, e);
            if (t) return JSON.parse(t);
            const s = this.getSessionFromLocalStorage(e);
            if (s?.question_ids && s.question_ids.length > 0) return s.question_ids;
            const r = `${this.QUESTION_ORDER_KEY}_${e}`, i = localStorage.getItem(r);
            if (i) {
                const t = JSON.parse(i);
                return this.writeScopedComposite(this.QUESTION_ORDER_KEY, e, i), t;
            }
            return null;
        } catch (t) {
            return n.warn("Failed to load session question order", t, "qbankSessionService"),
            null;
        }
    }
    async loadSessionQuestionOrderAsync(e) {
        return this.loadSessionQuestionOrder(e);
    }
    async clearAllLocalData() {
        this.resetInProgress = !0;
        try {
            n.info("clearAllLocalData: wiping all local session and in-memory state", {}, "qbankSessionService"),
            this.activeSessionId = null, this.pendingAnswers.clear(), this.syncInProgress = !1;
            // Wipe DATA only. The old loop matched every key containing "qbank"
            // or "question_bank", which also deleted the qbank preferences
            // (appearance map, library map, quiz settings, filter presets,
            // session max questions). shouldWipeQbankKey knows the data families.
            let t = 0;
            try {
                t = wipeQbankDataKeys(localStorage);
            } catch (error) {
                n.error("clearAllLocalData: qbank key wipe failed", error, "qbankSessionService");
            }
            // ROADMAP — Reset Progress: awaited wipe (see clearGroupsForReset in
            // the repository). These three groups are also covered by the big
            // wipe later in the reset flow; this call keeps the qbank-local
            // state (sessions, pending answers, caches) dropped before anything
            // below reads it.
            try { await UdRepo.clearGroupsForReset([ "progress", "answers", "sessions" ]); } catch (error) { n.error("clearAllLocalData: repository wipe failed", error, "qbankSessionService"); }
            n.info(`clearAllLocalData: removed ${t} localStorage keys`, {}, "qbankSessionService");
        } finally {
            // Every exit clears the flag. It used to stay true forever after
            // this call, wedging any later reset that consulted it.
            this.resetInProgress = !1;
        }
    }
    saveUSMLEExamState(e, t) {
        try {
            // The scoped usmle_exam_state row is the ONLY copy. The blob used
            // to carry a second copy, and every exam save rewrote the whole
            // session blob to maintain it. loadUSMLEExamState still falls
            // back to a legacy blob copy when no row exists, and the blob
            // helpers above strip (and migrate) that copy on their next write.
            this.writeScopedComposite("usmle_exam_state", e, JSON.stringify(t)) || n.error("USMLE exam state NOT saved (storage rejected the write)", {
                sessionId: e
            }, "qbankSessionService");
        } catch {}
    }
    loadUSMLEExamState(e) {
        try {
            const t = this.readScopedComposite("usmle_exam_state", e);
            if (t) return JSON.parse(t);
        } catch {}
        const t = this.getSessionFromLocalStorage(e);
        if (t?.usmle_exam_state) try {
            return JSON.parse(t.usmle_exam_state);
        } catch {}
        return null;
    }
    async deleteProgressForBank(e, t) {
        this.invalidateProgressCache(`${e}_${t}`), "other" !== e && this.invalidateProgressCache(`other_${t}`);
    }
    async deleteSessionsForBank(e, t) {
        const s = "other" !== e ? [ e, "other" ] : [ e ];
        try {
            const raw = this.readScoped(this.SESSION_CACHE_KEY);
            if (raw) {
                const cache = JSON.parse(raw);
                const platformSet = new Set(s.map(p => normalizePlatformKey(p)));
                const toDelete = [];
                for (const [id, sess] of Object.entries(cache)) if (platformSet.has(normalizePlatformKey(sess.platform)) && sess.question_bank === t) toDelete.push(id);
                if (toDelete.length > 0) {
                    for (const id of toDelete) {
                        this.removeAnswersFromLocalStorage(id);
                        this.cleanupSessionArtifacts(id);
                        delete cache[id];
                    }
                    this.writeScoped(this.SESSION_CACHE_KEY, JSON.stringify(cache)) || n.warn("Failed to rewrite sessions for bank", {
                        bankId: t
                    }, "qbankSessionService");
                    const activeRaw = this.readScoped(this.ACTIVE_SESSIONS_KEY);
                    if (activeRaw) {
                        const removed = new Set(toDelete);
                        const next = JSON.parse(activeRaw).filter(sess => !removed.has(sess.id));
                        this.writeScoped(this.ACTIVE_SESSIONS_KEY, JSON.stringify(next)) || n.warn("Failed to rewrite active sessions for bank", {
                            bankId: t
                        }, "qbankSessionService");
                    }
                    if (this.activeSessionId && toDelete.includes(this.activeSessionId)) this.activeSessionId = null;
                }
            }
        } catch (err) {
            n.warn("Failed to delete sessions for bank", err, "qbankSessionService");
        }
    }
    invalidateProgressCache(e) {
        if (e) try {
            const t = this.scopedCompositeKey(this.PROGRESS_CACHE_KEY, e);
            i.removeItem(t), i.removeItem(`${this.PROGRESS_CACHE_KEY}_${e}`); // best-effort cache
            const s = this.scopedCompositeKey(this.STATS_CACHE_KEY, e);
            i.removeItem(s), i.removeItem(`${this.STATS_CACHE_KEY}_${e}`); // best-effort cache
        } catch {}
    }
    async getProgress(e, t) {
        const s = `${e}_${t}`;
        return this.getProgressFromCache(s);
    }
    getProgressFromCache(e) {
        try {
            const t = this.readScopedComposite(this.PROGRESS_CACHE_KEY, e);
            return t ? JSON.parse(t) : null;
        } catch {
            return null;
        }
    }
    saveProgressToCache(e, t) {
        try {
            this.writeScopedComposite(this.PROGRESS_CACHE_KEY, e, JSON.stringify(t)), i.setItem(`${this.PROGRESS_CACHE_KEY}_ts_${e}`, String(Date.now())); // best-effort cache
        } catch {}
    }
    async getStats(e, t) {
        const s = `${e}_${t}`, r = this.getProgressFromCache(s);
        if (r) {
            const e = r.totalCorrect, t = r.totalIncorrect, i = e + t, o = Object.values(r.questions).reduce((e, t) => e + (t.timeSpent || 0), 0), n = new Set(Object.values(r.questions).map(e => e.lastAttempt).filter(e => Boolean(e)).map(e => e.split("T")[0])), a = Math.floor(o / 3600), c = Math.floor(o % 3600 / 60), d = {
                totalSeen: r.usedQuestions || Object.keys(r.questions).length,
                seenPercentage: 0,
                correct: e,
                correctPercentage: i > 0 ? Number((e / i * 100).toFixed(1)) : 0,
                incorrect: t,
                incorrectPercentage: i > 0 ? Number((t / i * 100).toFixed(1)) : 0,
                attempted: i,
                attemptedPercentage: 0,
                averageScore: i > 0 ? Number((e / i * 100).toFixed(1)) : 0,
                totalStudyTime: a > 0 ? `${a}h ${c}m` : `${c}m`,
                streak: n.size
            };
            return this.saveStatsToCache(s, d), d;
        }
        return this.getStatsFromCache(s);
    }
    getStatsFromCache(e) {
        try {
            const t = this.readScopedComposite(this.STATS_CACHE_KEY, e);
            return t ? JSON.parse(t) : null;
        } catch {
            return null;
        }
    }
    saveStatsToCache(e, t) {
        try {
            this.writeScopedComposite(this.STATS_CACHE_KEY, e, JSON.stringify(t)); // best-effort cache
        } catch {}
    }
    async getActiveSessions(e, t, s) {
        return this.getActiveSessionsFromLocalStorage(e, t);
    }
    getActiveSessionsFromLocalStorage(e, t) {
        try {
            const s = this.readScoped(this.ACTIVE_SESSIONS_KEY);
            if (s) return JSON.parse(s).filter(s => !(e && s.platform !== e || t && s.question_bank !== t));
            const r = this.readScoped(this.SESSION_CACHE_KEY);
            if (r) return Object.values(JSON.parse(r)).filter(s => !(!s.is_active || s.completed_at || e && s.platform !== e || t && s.question_bank !== t));
        } catch {}
        return [];
    }
    async toggleMark(e, t, s) {
        this.upsertAnswerFieldInLocalStorage(e, t, {
            is_marked: s
        });
    }
    getActiveSessionId() {
        return this.activeSessionId;
    }
    setActiveSessionId(e) {
        this.activeSessionId = e;
    }
};

t(QbankSessionService, "PROGRESS_CACHE_TTL_MS", 3e5);

const qbankSessionService = new QbankSessionService;

export { parseExamScope, getLatestEpc, saveSessionEpcImpact, qbankSessionService };
