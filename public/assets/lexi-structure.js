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
