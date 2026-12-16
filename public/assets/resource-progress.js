// ----------------------------------------------------------------
// resource-progress.js — remove every saved trace of a resource
// ----------------------------------------------------------------
// Runs only when the user permanently deletes an installed resource:
// question progress, flashcard progress, highlights, answers and session
// caches that embed the bank id. Notebook notes are user content and are
// deliberately never touched here.
//
// Exports: purgeResourceProgress
// Imports: settings-config.js, flashcardProgressService.js,
//          user-data-repository.js, logger.js
// Used by: resource-manager-screen.js
// ----------------------------------------------------------------

import { questionBankProgressService } from "./settings-config.js";
import { flashcardProgressService } from "./flashcardProgressService.js";
import { userDataRepository } from "./user-data-repository.js";
import { logger } from "./logger.js";

// Groups whose row keys carry the bank id.
const GROUPS = ["highlights", "sessions", "answers", "progress"];

// A bank id must match a whole key segment: "uworld" must not match
// "uworld-step2-2025".
function keyMatches(key, variants) {
    return variants.some(variant => {
        const escaped = String(variant).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return new RegExp(`(^|_)${escaped}(_|$)`).test(key);
    });
}

export async function purgeResourceProgress(resourceId) {
    const id = String(resourceId || "");
    if (!id) return { removedRows: 0 };
    const variants = [id, `local:${id}`];

    for (const variant of variants) {
        try {
            questionBankProgressService.resetBankProgress(variant);
        } catch (e) {
            logger.warn("Failed to reset bank progress", e, "ResourceProgress");
        }
    }

    try {
        await flashcardProgressService.clearProgressForBank(id);
    } catch (e) {
        logger.warn("Failed to clear flashcard progress", e, "ResourceProgress");
    }

    let removedRows = 0;
    for (const group of GROUPS) {
        let rows = {};
        try {
            rows = userDataRepository.snapshot(group) || {};
        } catch {
            continue;
        }
        for (const key of Object.keys(rows)) {
            if (!keyMatches(key, variants)) continue;
            try {
                userDataRepository.remove(key);
                removedRows += 1;
            } catch {}
        }
    }
    logger.info("Purged saved data for deleted resource", { resourceId: id, removedRows }, "ResourceProgress");
    return { removedRows };
}
