// ----------------------------------------------------------------
// lexi-structure.js — structure defaults for the drug-reference library
// ----------------------------------------------------------------
// One source for the fallback chapter/view ids and for the chapter label.
// The adapter resolves the real structure from the database; these values
// only cover a database whose structure cannot be inspected.
//
// Exports: DRUG_STRUCTURE_DEFAULTS, IMAGE_EXTENSIONS, imageFilenameSql,
//          chapterLabel
// Used by: LexiDrugsDatabaseAdapter.js
// ----------------------------------------------------------------

/** Fallback structure used when the database cannot be inspected. */
export const DRUG_STRUCTURE_DEFAULTS = Object.freeze({
    primaryChapterId: 2,
    primaryViewId: 22731,
    searchChapterIds: Object.freeze([ 2, 3, 5 ])
});

/** Media rows are filenames, so an image is recognised by its extension. */
export const IMAGE_EXTENSIONS = Object.freeze([
    "jpg", "jpeg", "png", "gif", "webp", "svg", "bmp", "avif", "tif", "tiff"
]);

/** SQL predicate matching every image extension in a filename column. */
export function imageFilenameSql(column = "filename") {
    return IMAGE_EXTENSIONS.map(ext => `lower(${column}) LIKE '%.${ext}'`).join(" OR ");
}

/** Human label for a chapter id, resolved from the real chapter list. */
export function chapterLabel(chapters, chapterId) {
    const chapter = (chapters || []).find(c => Number(c.id) === Number(chapterId));
    return chapter?.title || `Chapter ${chapterId}`;
}

/** Page size shared by the search UI and the adapter. */
export const DRUG_SEARCH_PAGE_SIZE = 50;

const searchChaptersClause = chapterIds => (chapterIds || []).map(() => "?").join(", ");

/** Paged search over document titles and index terms. Pure: sql + params. */
export function buildSearchQuery({ chapterIds, query, limit = DRUG_SEARCH_PAGE_SIZE, offset = 0 }) {
    const term = String(query || "").trim(), contains = `%${term}%`, prefix = `${term}%`;
    return {
        sql: `
        SELECT DISTINCT d.id, d.title, d.chapter_id
        FROM document d
        LEFT JOIN indexitem_document iid ON d.id = iid.document_id
        LEFT JOIN indexitem ii ON iid.indexitem_id = ii.id
        WHERE d.chapter_id IN (${searchChaptersClause(chapterIds)})
          AND (d.title LIKE ? OR ii.name LIKE ?)
        ORDER BY
          CASE WHEN d.title LIKE ? THEN 0 ELSE 1 END,
          d.title COLLATE NOCASE
        LIMIT ? OFFSET ?
      `,
        params: [ ...(chapterIds || []), contains, contains, prefix, limit, offset ]
    };
}

/** Total matches for the same predicate; DISTINCT because the join fans out. */
export function buildSearchCountQuery({ chapterIds, query }) {
    const contains = `%${String(query || "").trim()}%`;
    return {
        sql: `
        SELECT COUNT(DISTINCT d.id)
        FROM document d
        LEFT JOIN indexitem_document iid ON d.id = iid.document_id
        LEFT JOIN indexitem ii ON iid.indexitem_id = ii.id
        WHERE d.chapter_id IN (${searchChaptersClause(chapterIds)})
          AND (d.title LIKE ? OR ii.name LIKE ?)
      `,
        params: [ ...(chapterIds || []), contains, contains ]
    };
}
