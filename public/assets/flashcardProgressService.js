// ----------------------------------------------------------------
// flashcardProgressService.js — Flashcard progress tracking (local only)
// ----------------------------------------------------------------
// Implements spaced-repetition scheduling for flashcards using a
// modified SM-2 algorithm. Tracks ease factors, learning intervals,
// review history, and progress persistence per user via localStorage.
//
// Exports: S (FlashcardScheduler), a (FlashcardProgressModule),
//          f (flashcardProgressService)
// Imports: vendor.js (lazy), index.js (storage, logger)
// Used by: FlashcardModeWrapper.js, qbank.js, FlashcardViewer.js
// ----------------------------------------------------------------

var defineProperty = Object.defineProperty, defineHiddenProperty = (obj, prop, value) => ((obj, prop, value) => prop in obj ? defineProperty(obj, prop, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: value
}) : obj[prop] = value)(obj, "symbol" != typeof prop ? prop + "" : prop, value);

import { safeLocalStorage as storage } from "./helpers.js";
import { logger } from "./logger.js";
import { getProgressScopeId, getAllUserIds } from "./platform.js";
import { migrateKey, planCardRowMigrations } from "./flashcardProgressMigration.js";
import { userDataRepository as dataRepo } from "./user-data-repository.js";
import { keyMatchesAnySegment } from "./progress-keys.js";
import { LS_KEYS } from "./constants.js";

const LEARNING_DELAYS = [ 1, 10 ], RELEARNING_DELAYS = [ 10 ], DEFAULT_EASE_FACTOR = 2.5;

function minutesToDays(minutes) {
    return minutes / 1440;
}

class FlashcardScheduler {
    static resolveLearningStep(card) {
        return void 0 !== card.learning_step && card.learning_step >= 0 ? Math.min(card.learning_step, LEARNING_DELAYS.length - 1) : Math.min(Math.max(0, card.repetitions || 0), LEARNING_DELAYS.length - 1);
    }
    static resolveRelearningStep(card) {
        return void 0 !== card.relearning_step && card.relearning_step >= 0 ? Math.min(card.relearning_step, RELEARNING_DELAYS.length - 1) : Math.min(Math.max(0, card.repetitions || 0), RELEARNING_DELAYS.length - 1);
    }
    static getHardDelay(step, delays) {
        return 0 === step ? delays.length >= 2 ? (delays[0] + delays[1]) / 2 : 1.5 * delays[0] : delays[Math.min(step, delays.length - 1)];
    }
    static calculateReviewInterval(intervalDays, easeFactor, rating, lastReview) {
        const minInterval = Math.max(1, intervalDays);
        let overdueDays = 0;
        if (lastReview) {
            const daysSinceReview = (Date.now() - new Date(lastReview).getTime()) / 864e5;
            overdueDays = Math.max(0, daysSinceReview - minInterval);
        }
        const hardInterval = Math.max(minInterval + 1, Math.round(1.2 * (minInterval + .25 * overdueDays))), goodInterval = Math.max(hardInterval + 1, Math.round((minInterval + .5 * overdueDays) * easeFactor)), easyInterval = Math.max(goodInterval + 1, Math.round((minInterval + overdueDays) * easeFactor * 1.3));
        switch (rating) {
          case 2:
            return hardInterval;

          case 3:
            return goodInterval;

          case 4:
            return easyInterval;

          default:
            return minInterval;
        }
    }
    static updateEaseFactor(currentEase, rating) {
        return 1 === rating ? Math.max(1.3, currentEase - .2) : 2 === rating ? Math.max(1.3, currentEase - .15) : 4 === rating ? currentEase + .15 : currentEase;
    }
    static reviewCard(card, rating) {
        const currentState = card.state || "new", currentEase = card.ease_factor || DEFAULT_EASE_FACTOR, currentInterval = card.interval_days || 0, currentRepetitions = card.repetitions || 0, currentLapses = card.lapses || 0;
        let newState = currentState, newEase = currentEase, newInterval = currentInterval, newRepetitions = currentRepetitions, newLapses = currentLapses, newLearningStep = -1, newRelearningStep = -1, originalInterval = card.original_interval ?? currentInterval;
        if ("new" === currentState) if (newEase = DEFAULT_EASE_FACTOR, originalInterval = 0, 1 === rating) newState = "learning", newLearningStep = 0, newInterval = minutesToDays(LEARNING_DELAYS[0]), 
        newRepetitions = 0; else if (2 === rating) newState = "learning", newLearningStep = 0, newInterval = minutesToDays(this.getHardDelay(0, LEARNING_DELAYS)), 
        newRepetitions = 0; else if (3 === rating) {
            const step = Math.min(1, LEARNING_DELAYS.length - 1);
            newState = "learning", newLearningStep = step, newInterval = minutesToDays(LEARNING_DELAYS[step]), newRepetitions = step;
        } else 4 === rating && (newState = "review", newInterval = 4, newRepetitions = 1); else if ("learning" === currentState) {
            const step = this.resolveLearningStep(card);
            if (1 === rating) newState = "learning", newLearningStep = 0, newInterval = minutesToDays(LEARNING_DELAYS[0]), newRepetitions = 0; else if (2 === rating) newState = "learning", 
            newLearningStep = step, newInterval = minutesToDays(this.getHardDelay(step, LEARNING_DELAYS)), newRepetitions = step; else if (3 === rating) {
                const nextStep = step + 1;
                nextStep >= LEARNING_DELAYS.length ? (newState = "review", newInterval = 1, newRepetitions = 1, newEase = DEFAULT_EASE_FACTOR, newLearningStep = -1) : (newState = "learning", newLearningStep = nextStep, 
                newInterval = minutesToDays(LEARNING_DELAYS[nextStep]), newRepetitions = nextStep);
            } else 4 === rating && (newState = "review", newInterval = 4, newRepetitions = 1, newEase = DEFAULT_EASE_FACTOR, newLearningStep = -1);
        } else if ("review" === currentState) newEase = this.updateEaseFactor(currentEase, rating), 1 === rating ? (newState = "relearning", 
        newRelearningStep = 0, newInterval = minutesToDays(RELEARNING_DELAYS[0]), originalInterval = currentInterval, newRepetitions = 0, newLapses = currentLapses + 1) : (newState = "review", newInterval = this.calculateReviewInterval(currentInterval, newEase, rating, card.last_review || null), 
        newRepetitions = currentRepetitions + 1); else if ("relearning" === currentState) {
            const step = this.resolveRelearningStep(card);
            if (1 === rating) newState = "relearning", newRelearningStep = 0, newInterval = minutesToDays(RELEARNING_DELAYS[0]), newRepetitions = 0; else if (2 === rating) newState = "relearning", 
            newRelearningStep = step, newInterval = minutesToDays(this.getHardDelay(step, RELEARNING_DELAYS)), newRepetitions = step; else if (3 === rating) {
                const nextStep = step + 1;
                nextStep >= RELEARNING_DELAYS.length ? (newState = "review", newInterval = Math.max(1, Math.round(.7 * originalInterval)), newRepetitions = currentRepetitions + 1, newRelearningStep = -1) : (newState = "relearning", 
                newRelearningStep = nextStep, newInterval = minutesToDays(RELEARNING_DELAYS[nextStep]), newRepetitions = nextStep);
            } else if (4 === rating) {
                newState = "review";
                const calculatedInterval = Math.max(1, Math.round(.7 * originalInterval));
                newInterval = Math.max(4, calculatedInterval), newRepetitions = currentRepetitions + 1, newRelearningStep = -1, newEase = this.updateEaseFactor(currentEase, rating);
            }
        }
        const nextReview = new Date;
        return nextReview.setMinutes(nextReview.getMinutes() + 24 * newInterval * 60), {
            state: newState,
            ease_factor: newEase,
            interval_days: newInterval,
            repetitions: newRepetitions,
            next_review: nextReview,
            lapses: newLapses,
            learning_step: newLearningStep,
            relearning_step: newRelearningStep,
            original_interval: originalInterval
        };
    }
    static formatInterval(intervalDays) {
        return intervalDays < 1 / 24 / 60 ? "<1m" : intervalDays < 1 / 24 ? `${Math.round(24 * intervalDays * 60)}m` : intervalDays < 1 ? `${Math.round(24 * intervalDays)}h` : intervalDays < 30 ? `${Math.round(intervalDays)}d` : intervalDays < 365 ? `${Math.round(intervalDays / 30)}mo` : `${(intervalDays / 365).toFixed(1)}y`;
    }
    static getIntervalPreviews(card) {
        const previews = {
            again: "",
            hard: "",
            good: "",
            easy: ""
        };
        for (const rating of [ 1, 2, 3, 4 ]) {
            const result = this.reviewCard(card, rating), formatted = this.formatInterval(result.interval_days);
            switch (rating) {
              case 1:
                previews.again = formatted;
                break;

              case 2:
                previews.hard = formatted;
                break;

              case 3:
                previews.good = formatted;
                break;

              case 4:
                previews.easy = formatted;
            }
        }
        return previews;
    }
}

// ROADMAP §P2c item 8: one row per card instead of one parsed +
// re-stringified blob per review. The legacy blob (scoped
// flashcard_progress_<uid>, or the unscoped flashcard_progress) is lifted
// into these rows once and then removed; it is read to fill in cards the
// rows do not have, and backup import keeps writing it — the next
// getAllProgress migrates it.
const PROGRESS_KEY = LS_KEYS.FLASHCARD_PROGRESS, CARD_ROW_PREFIX = LS_KEYS.FLASHCARD_PROGRESS_CARD, flashcardProgressService = new class {
    constructor() {
        defineHiddenProperty(this, "userId", null), 
        defineHiddenProperty(this, "schedulerColumnsAvailable", null);
    }
    resolveUserId() {
        // The scope always comes from the resolver - never a per-call local
        // id. getProgressScopeId falls back to "anonymous", the same value
        // qbank and backup.rs use, so every store agrees on one scope.
        const userId = getProgressScopeId() || "anonymous";
        return this.userId = userId, userId;
    }
    getScopedKey(key) {
        return `${key}_${this.resolveUserId()}`;
    }
    cardRowsScopedPrefix() {
        return `${this.getScopedKey(CARD_ROW_PREFIX)}_`;
    }
    cardRowKey(cardId) {
        return `${this.cardRowsScopedPrefix()}${cardId}`;
    }
    /**
     * Copy a legacy key to its scoped name, verify the copy, then drop the
     * legacy key. The scoped value wins when both exist.
     */
    migrateToScopedKey(key) {
        const userId = this.resolveUserId();
        if (!userId) return "absent";
        return migrateKey(dataRepo, key, `${key}_${userId}`);
    }
    /**
     * The first read (or an explicit setUserId) moves every legacy row onto
     * the scope: unscoped card rows become `<prefix>_<scope>_<card>`, and
     * the legacy blob becomes `<blob>_<scope>`. Each move is
     * copy -> verify -> delete; nothing is removed before its target is
     * readable.
     */
    migrateProgress() {
        const scope = this.resolveUserId();
        const entries = storage.entriesWithPrefix(`${CARD_ROW_PREFIX}_`) || {};
        const knownScopes = getAllUserIds();
        for (const plan of planCardRowMigrations(entries, scope, CARD_ROW_PREFIX, knownScopes)) {
            migrateKey(dataRepo, plan.fromKey, plan.toKey);
        }
        this.migrateToScopedKey(PROGRESS_KEY);
    }
    setUserId() {
        // The resolver is authoritative; a caller-supplied id is not written
        // anywhere, so using it here would create a scope no backup reads.
        this.resolveUserId();
        this.migrateProgress();
    }
    getCardProgress(cardId, progressSnapshot) {
        try {
            // A caller that reads many cards passes one snapshot so the whole
            // store is not rebuilt per card.
            return (progressSnapshot || this.getAllProgress())[cardId] || null;
        } catch (error) {
            return logger.error("[FlashcardProgressService] Error getting card progress:", error), null;
        }
    }
    getAllProgress() {
        try {
            // §P2c item 8: the rows are the format. On the Tauri backend the
            // snapshot arrives parsed from Rust; the per-row JSON.parse only
            // runs on the web/PWA fallback. Empty or non-object rows are
            // skipped exactly like the old whole-blob parse skipped junk.
            this.migrateProgress();
            const scopedPrefix = this.cardRowsScopedPrefix();
            const all = {};
            const parsedRows = typeof storage.entriesWithPrefixParsed === "function"
                ? storage.entriesWithPrefixParsed(scopedPrefix)
                : null;
            const absorb = (cardId, row) => {
                // The blob parse admitted anything JSON offered; a row is
                // only dropped when there is no object at all.
                if (row && "object" == typeof row) all[cardId] = row;
            };
            if (parsedRows) {
                for (const [cardId, row] of Object.entries(parsedRows)) absorb(cardId, row);
            } else {
                for (const [cardId, raw] of Object.entries(storage.entriesWithPrefix(scopedPrefix))) {
                    try {
                        absorb(cardId, JSON.parse(raw));
                    } catch {
                        continue;
                    }
                }
            }
            // Legacy blob: a card with a row keeps it (the row wins), the
            // blob only fills in the cards the rows do not have, every
            // filled card is lifted into a row and verified, and only then
            // is that blob removed. The scoped blob is read first, so it
            // wins over the unscoped one; a blob whose cards did not all
            // verify stays on disk.
            const rowCards = new Set(Object.keys(all));
            for (const blobKey of [ this.getScopedKey(PROGRESS_KEY), PROGRESS_KEY ]) {
                const raw = dataRepo.get(blobKey);
                if (null == raw) continue;
                let legacy;
                try {
                    legacy = JSON.parse(raw);
                } catch {
                    continue;
                }
                if (!legacy || "object" != typeof legacy || Array.isArray(legacy)) continue;
                let lifted = 0, verified = !0;
                for (const [cardId, row] of Object.entries(legacy)) {
                    if (rowCards.has(cardId)) continue;
                    if (!(cardId in all)) absorb(cardId, row);
                    const rowKey = this.cardRowKey(cardId);
                    try {
                        dataRepo.put(rowKey, JSON.stringify(row));
                    } catch {
                        verified = !1;
                        break;
                    }
                    if (null === dataRepo.get(rowKey)) {
                        verified = !1;
                        break;
                    }
                    rowCards.add(cardId), lifted += 1;
                }
                verified && dataRepo.remove(blobKey); // best-effort cache: the rows already win
                logger.info("[FlashcardProgressService] legacy progress blob lifted to one row per card:", {
                    cards: lifted,
                    removed: verified
                });
            }
            return all;
        } catch (error) {
            return logger.error("[FlashcardProgressService] Error loading progress:", error), {};
        }
    }
    saveCardProgress(cardId, progress) {
        try {
            // §P2c item 8: one row per write, no whole-map rotation.
            if (dataRepo.put(this.cardRowKey(cardId), JSON.stringify(progress))) return !0;
            return logger.error("[FlashcardProgressService] Progress NOT saved (storage rejected the write):", {
                cardId
            }), !1;
        } catch (error) {
            return logger.error("[FlashcardProgressService] Error saving progress:", error), !1;
        }
    }
    reviewCard(cardId, deckId, rating) {
        try {
            let progress = this.getCardProgress(cardId);
            progress || (progress = {
                id: `progress_${cardId}`,
                card_id: cardId,
                user_id: this.resolveUserId(),
                state: "new",
                ease_factor: 2.5,
                interval_days: 0,
                repetitions: 0,
                last_review: null,
                next_review: null,
                lapses: 0,
                created_at: (new Date).toISOString(),
                updated_at: (new Date).toISOString()
            });
            const result = FlashcardScheduler.reviewCard(progress, rating), updatedProgress = {
                ...progress,
                user_id: this.resolveUserId(),
                state: result.state,
                ease_factor: result.ease_factor,
                interval_days: result.interval_days,
                repetitions: result.repetitions,
                last_review: (new Date).toISOString(),
                next_review: result.next_review.toISOString(),
                lapses: result.lapses,
                updated_at: (new Date).toISOString(),
                learning_step: result.learning_step,
                relearning_step: result.relearning_step,
                original_interval: result.original_interval
            };
            const saved = this.saveCardProgress(cardId, updatedProgress);
            return logger.info("[FlashcardProgressService] Card reviewed:", {
                cardId,
                rating,
                state: result.state,
                nextReview: result.next_review,
                persisted: saved
            }), updatedProgress;
        } catch (error) {
            throw logger.error("[FlashcardProgressService] Error reviewing card:", error), error;
        }
    }
    getDeckStats(cardIds, progressSnapshot) {
        const allProgress = progressSnapshot || this.getAllProgress(), now = Date.now();
        let newCount = 0, learningCount = 0, dueCount = 0, totalReview = 0, lastStudied = null;
        return cardIds.forEach(cardId => {
            const progress = allProgress[cardId];
            progress && "new" !== progress.state ? "learning" === progress.state || "relearning" === progress.state ? learningCount++ : "review" === progress.state && (totalReview++, 
            (!progress.next_review || new Date(progress.next_review).getTime() <= now) && dueCount++) : newCount++, progress?.last_review && (!lastStudied || progress.last_review > lastStudied) && (lastStudied = progress.last_review);
        }), {
            new: newCount,
            learning: learningCount,
            review: dueCount,
            total: cardIds.length,
            totalReview,
            lastStudied
        };
    }
    getCategorisedCards(cardIds, newLimit = 20, progressSnapshot) {
        const allProgress = progressSnapshot || this.getAllProgress(), now = Date.now(), learningCards = [], reviewCards = [], newCards = [];
        for (const cardId of cardIds) {
            const progress = allProgress[cardId];
            if (progress && "new" !== progress.state) {
                if ("learning" === progress.state || "relearning" === progress.state) {
                    const dueAt = progress.next_review ? new Date(progress.next_review).getTime() : now;
                    learningCards.push({
                        cardId,
                        dueAt
                    });
                    continue;
                }
                if ("review" === progress.state) {
                    if (!progress.next_review) continue;
                    if (new Date(progress.next_review).getTime() > now) continue;
                    reviewCards.push(cardId);
                }
            } else newCards.push(cardId);
        }
        return learningCards.sort((a, b) => a.dueAt - b.dueAt), {
            learning: learningCards,
            review: reviewCards,
            newCards: newCards.slice(0, Math.max(0, newLimit))
        };
    }
    async resetCardProgress(cardId) {
        try {
            // getAllProgress first so a legacy blob gets lifted before the
            // row disappears — otherwise the reset card would resurface out
            // of the blob.
            this.getAllProgress();
            const removed = dataRepo.remove(this.cardRowKey(cardId));
            removed ? logger.info("[FlashcardProgressService] Card progress reset:", cardId) : logger.error("[FlashcardProgressService] Card progress NOT reset (storage rejected the delete):", {
                cardId
            });
        } catch (error) {
            logger.error("[FlashcardProgressService] Error resetting progress:", error);
        }
    }
    async clearProgressForBank(resourceId) {
        try {
            const id = String(resourceId || "");
            if (!id) return;
            // Card ids are "<bank>_<card>" (or "<local bank>_<card>"); the
            // bank id must match a whole segment, never a prefix of a longer
            // bank id. No platform string is involved: the row key already
            // carries the id the card was stored under.
            const variants = [ id, `local:${id}` ];
            const keysToRemove = [];
            for (const cardId of Object.keys(this.getAllProgress())) {
                if (keyMatchesAnySegment(cardId, variants)) keysToRemove.push(this.cardRowKey(cardId));
            }
            let ok = !0;
            for (const key of keysToRemove) ok = dataRepo.remove(key) && ok;
            ok ? logger.info("[FlashcardProgressService] Bank progress cleared", {
                resourceId: id,
                count: keysToRemove.length
            }) : logger.error("[FlashcardProgressService] Bank progress NOT fully cleared (storage rejected a delete)", {
                resourceId: id,
                count: keysToRemove.length
            });
        } catch (error) {
            logger.error("[FlashcardProgressService] Error clearing bank progress:", error);
        }
    }
    async clearProgressForCards(cardIds) {
        try {
            const ids = Array.isArray(cardIds) ? cardIds.filter(Boolean) : [];
            if (0 === ids.length) return;
            // getAllProgress first so a legacy blob gets lifted before the
            // rows disappear - otherwise the cleared cards would resurface
            // out of the blob on the next read.
            this.getAllProgress();
            let ok = !0;
            for (const cardId of ids) ok = dataRepo.remove(this.cardRowKey(cardId)) && ok;
            ok ? logger.info("[FlashcardProgressService] Card progress cleared", {
                count: ids.length
            }) : logger.error("[FlashcardProgressService] Card progress NOT fully cleared (storage rejected a delete)", {
                count: ids.length
            });
        } catch (error) {
            logger.error("[FlashcardProgressService] Error clearing card progress:", error);
        }
    }
    async clearAllProgress() {
        try {
            // getAllProgress lifts any legacy blob first, then every row
            // goes; the blob keys themselves are removed too (a later backup
            // import writes them anew and the next getAllProgress migrates
            // them).
            const scopedPrefix = this.cardRowsScopedPrefix();
            let ok = !0;
            for (const cardId of Object.keys(this.getAllProgress())) ok = dataRepo.remove(scopedPrefix + cardId) && ok;
            ok = dataRepo.remove(this.getScopedKey(PROGRESS_KEY)) && ok;
            ok = dataRepo.remove(PROGRESS_KEY) && ok;
            ok ? logger.info("[FlashcardProgressService] All progress cleared") : logger.error("[FlashcardProgressService] Progress NOT fully cleared (storage rejected a delete)");
        } catch (error) {
            logger.error("[FlashcardProgressService] Error clearing progress:", error);
        }
    }
};

const FlashcardProgressModule = Object.freeze(Object.defineProperty({
    __proto__: null,
    flashcardProgressService
}, Symbol.toStringTag, {
    value: "Module"
}));

export { FlashcardScheduler, FlashcardProgressModule, flashcardProgressService, CARD_ROW_PREFIX };
