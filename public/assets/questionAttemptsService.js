// ----------------------------------------------------------------
// questionAttemptsService.js — Question attempt tracking
// ----------------------------------------------------------------
// Records and retrieves individual question attempt data including
// answers, timing, and correctness. Provides analytics hooks for
// performance tracking. Local-only persistence.
//
// STORAGE_KEY ("mingming_question_attempts") belongs to the repository's
// "progress" group, so every write MUST go through safeLocalStorage
// (storage.setJSON). A raw localStorage.setItem bypasses the repository:
// the key is uploaded to SQLite once, then deleted by the next migration
// without ever being re-uploaded - the attempts silently reset on restart.
//
// Exports: default (questionAttemptsService), questionAttemptsService
// Imports: helpers.js (safeLocalStorage), logger.js (logger), idUtils.js (hashToId)
// Used by: SessionSetup.js
// ----------------------------------------------------------------

var defineProperty = Object.defineProperty, defineHiddenProperty = (obj, prop, value) => ((obj, prop, value) => prop in obj ? defineProperty(obj, prop, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: value
}) : obj[prop] = value)(obj, "symbol" != typeof prop ? prop + "" : prop, value);

import { safeLocalStorage as storage } from "./helpers.js";

import { logger } from "./logger.js";

import { hashToId } from "./idUtils.js";

const questionAttemptsService = new class {
    constructor() {
        defineHiddenProperty(this, "STORAGE_KEY", "mingming_question_attempts"), defineHiddenProperty(this, "cache", null);
    }
    getAttempts() {
        if (this.cache) return this.cache;
        try {
            const data = storage.getJSON(this.STORAGE_KEY, {});
            const valid = {};
            for (const [id, attempt] of Object.entries(data)) void 0 !== attempt.lastWasCorrect && (valid[Number(id)] = attempt);
            return this.cache = valid, Object.keys(valid).length < Object.keys(data).length && storage.setJSON(this.STORAGE_KEY, valid), 
            this.cache;
        } catch (error) {
            return logger.error("Error loading question attempts", {
                error: error
            }), {};
        }
    }
    persistAttempts(attempts) {
        this.cache = attempts;
        const saved = storage.setJSON(this.STORAGE_KEY, attempts);
        saved || logger.error("Question attempts were NOT saved (storage rejected the write)", {
            count: Object.keys(attempts || {}).length
        }, "QuestionAttempts");
        return saved;
    }
    async recordAttempt(questionId, wasCorrect) {
        const numericId = hashToId(questionId), attempts = this.getAttempts(), now = Date.now(), existing = attempts[numericId];
        attempts[numericId] = existing ? {
            ...existing,
            correct: existing.correct + (wasCorrect ? 1 : 0),
            incorrect: existing.incorrect + (wasCorrect ? 0 : 1),
            lastAttempt: now,
            lastWasCorrect: wasCorrect
        } : {
            questionId: numericId,
            correct: wasCorrect ? 1 : 0,
            incorrect: wasCorrect ? 0 : 1,
            firstAttempt: now,
            lastAttempt: now,
            lastWasCorrect: wasCorrect
        };
        try {
            return this.persistAttempts(attempts);
        } catch (error) {
            logger.error("Error recording question attempt", {
                error: error,
                questionId: questionId,
                numericId: numericId
            }, "QuestionAttempts");
            return false;
        }
    }
    hasIncorrectAttempts(questionId) {
        const id = hashToId(questionId), attempt = this.getAttempts()[id];
        return !!attempt && attempt.incorrect > 0 && !0 !== attempt.lastWasCorrect;
    }
    isNewQuestion(questionId) {
        const id = hashToId(questionId);
        return !this.getAttempts()[id];
    }
    getIncorrectQuestionIds() {
        const attempts = this.getAttempts(), incorrect = Object.values(attempts).filter(a => a.incorrect > 0 && !0 !== a.lastWasCorrect).map(a => a.questionId);
        return logger.debug("[QuestionAttempts] Getting incorrect IDs", {
            totalAttempts: Object.keys(attempts).length,
            incorrectCount: incorrect.length,
            ids: incorrect
        }), incorrect;
    }
    getNewQuestionIds(questionIds) {
        const attempts = this.getAttempts();
        return questionIds.filter(id => !attempts[hashToId(id)]);
    }
    getStats() {
        const attempts = this.getAttempts(), values = Object.values(attempts);
        return {
            total: values.length,
            correct: values.filter(a => a.correct > 0 && 0 === a.incorrect).length,
            incorrect: values.filter(a => a.incorrect > 0).length,
            new: 0
        };
    }
};

export { questionAttemptsService as default, questionAttemptsService };
