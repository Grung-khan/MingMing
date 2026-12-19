// ----------------------------------------------------------------
// subjectDatabaseUtils.js — Subject database lookup utilities
// ----------------------------------------------------------------
// Maps subject names (Micro, Pharma, Pathology, etc.) to resource
// IDs and finds available resources for a given subject and game
// mode via the resource manager.
//
// Exports: a (getSubjectResourceIds), g (findAvailableSubjectResource)
// Imports: index.js (resourceManager, logger)
// Used by: SessionSetup.js, subject-based study modes
// ----------------------------------------------------------------

import { localResourceLoader as resourceManager } from "./index.js";
import { logger } from "./logger.js";

function getSubjectResourceIds(subjectName, gameMode) {
    const resourceId = `${gameMode}-${{
        Micro: "microbiology",
        Pharma: "pharmacology",
        Pathology: "pathology",
        Physiology: "physiology",
        Biochemistry: "biochemistry",
        Embryology: "embryology",
        Anatomy: "anatomy",
        microbiology: "microbiology",
        pharmacology: "pharmacology",
        pathology: "pathology",
        physiology: "physiology",
        biochemistry: "biochemistry",
        embryology: "embryology",
        anatomy: "anatomy"
    }[subjectName] || subjectName.toLowerCase().replace(/\s+/g, "-")}`;
    return [ resourceId, `${resourceId}-demo` ];
}

async function findAvailableSubjectResource(subjectName, gameMode) {
    try {
        const candidateIds = getSubjectResourceIds(subjectName, gameMode);
        for (const id of candidateIds) if (await resourceManager.isResourceAvailable(id)) return id;
        return null;
    } catch (error) {
        return logger.warn("No local subject resource found", {
            subject: subjectName,
            gameMode: gameMode,
            error: error
        }, "SubjectDatabaseUtils"), null;
    }
}

export { getSubjectResourceIds, findAvailableSubjectResource };
