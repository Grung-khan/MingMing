// ----------------------------------------------------------------
// db-worker-queries.js -- content-DB query helpers for the PWA worker
// ----------------------------------------------------------------
// Pure ports of the Rust db_commands.rs search/TOC paths, shared by
// db-worker.js and the Node tests. Every helper takes a `db` that
// speaks the sqlite-wasm oo1 surface:
//
//   db.selectObjects(sql, params) -> array of row objects
//   db.exec(sql)                  -> run one or more statements
//
// The node:sqlite fixture wraps DatabaseSync in exactly those two
// methods, so a test exercises the same SQL the worker runs.
//
// Exports: quoteFtsQuery, escapeLike, objectExists, columnExists,
//          tableColumns, isFtsTable, ensureFtsTable, searchRows,
//          searchQuestions, tocSearch, tocIndex
// Imports: none
// ----------------------------------------------------------------

const MAX_QUESTION_IDS = 5000;

function num(value, fallback = 0) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
}

function clampLimit(limit, fallback) {
    return Math.min(200, Math.max(1, num(limit, fallback)));
}

function firstValue(row) {
    if (!row) return undefined;
    const keys = Object.keys(row);
    return keys.length ? row[keys[0]] : undefined;
}

// Integer-looking text stays text; only real numbers are emitted as numbers.
function jsonId(value) {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    return value;
}

function select(db, sql, params = []) {
    return db.selectObjects(sql, params);
}

function exec(db, sql) {
    db.exec(sql);
}

// Mirrors Rust quote_fts_query: tokens lose quotes, punctuation-only tokens
// are dropped, each remaining word becomes a prefix phrase.
export function quoteFtsQuery(query) {
    const tokens = String(query || "")
        .split(/\s+/)
        .map((token) => token.replace(/"/g, ""))
        .filter((token) => /[\p{L}\p{N}]/u.test(token))
        .map((token) => `"${token}"*`);
    return tokens.length ? tokens.join(" ") : '""';
}

// Escape a LIKE pattern (backslash first, then the wildcards).
export function escapeLike(query) {
    return String(query || "")
        .replace(/\\/g, "\\\\")
        .replace(/%/g, "\\%")
        .replace(/_/g, "\\_");
}

export function objectExists(db, name) {
    const rows = select(db, "SELECT COUNT(*) AS n FROM sqlite_master WHERE name = ? AND type IN ('table', 'index')", [name]);
    return num(firstValue(rows[0]), 0) > 0;
}

export function tableColumns(db, table) {
    try {
        const rows = select(db, `PRAGMA table_info("${String(table).replace(/"/g, '""')}")`);
        return rows.map((row) => String(row.name));
    } catch {
        return [];
    }
}

export function columnExists(db, table, column) {
    return tableColumns(db, table).includes(column);
}

// Is the table an FTS virtual table? The shipped Search table is FTS in some
// libraries and a plain table in others, and MATCH only works on the former.
export function isFtsTable(db, name) {
    try {
        const rows = select(db, "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", [name]);
        const sql = rows.length ? rows[0].sql : null;
        return typeof sql === "string" && sql.toUpperCase().includes("CREATE VIRTUAL TABLE");
    } catch {
        return false;
    }
}

function columnNamed(columns, name) {
    const wanted = String(name).toLowerCase();
    return columns.find((column) => String(column).toLowerCase() === wanted);
}

function cellText(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "bigint") return String(value);
    return null;
}

// Build one external-content FTS5 index over `table`, with the delete/update
// triggers Rust create_fts installs. Never fatal: a database that refuses the
// index keeps using the LIKE fallback.
export function ensureFtsTable(db, table, ftsTable, columns) {
    try {
        if (objectExists(db, ftsTable) || !objectExists(db, table)) return;
        const cols = columns.join(", ");
        const newVals = columns.map((c) => `new.${c}`).join(", ");
        const oldVals = columns.map((c) => `old.${c}`).join(", ");
        exec(db, "BEGIN");
        try {
            exec(db, `CREATE VIRTUAL TABLE IF NOT EXISTS "${ftsTable}" USING fts5(${cols}, content='${table}', content_rowid='rowid')`);
            exec(db, `INSERT INTO "${ftsTable}"(rowid, ${cols}) SELECT rowid, ${cols} FROM "${table}"`);
            exec(db, `CREATE TRIGGER IF NOT EXISTS "${ftsTable}_ai" AFTER INSERT ON "${table}" BEGIN
                INSERT INTO "${ftsTable}"(rowid, ${cols}) VALUES (new.rowid, ${newVals});
            END;
            CREATE TRIGGER IF NOT EXISTS "${ftsTable}_ad" AFTER DELETE ON "${table}" BEGIN
                INSERT INTO "${ftsTable}"("${ftsTable}", rowid, ${cols}) VALUES ('delete', old.rowid, ${oldVals});
            END;
            CREATE TRIGGER IF NOT EXISTS "${ftsTable}_au" AFTER UPDATE ON "${table}" BEGIN
                INSERT INTO "${ftsTable}"("${ftsTable}", rowid, ${cols}) VALUES ('delete', old.rowid, ${oldVals});
                INSERT INTO "${ftsTable}"(rowid, ${cols}) VALUES (new.rowid, ${newVals});
            END;`);
            exec(db, "COMMIT");
        } catch (error) {
            try { exec(db, "ROLLBACK"); } catch (_) {}
            throw error;
        }
    } catch (_) {
        // Index unavailable (e.g. no FTS5): the caller falls back to LIKE.
    }
}

// Search a content database for text.
//
//   1. a shipped FTS Search table -> MATCH against the content column;
//   2. a plain Search table       -> LIKE over text and content;
//   3. no Search table            -> the FTS index over Docs.
//
// Returns { id, title, content } rows.
export function searchRows(db, query, limit) {
    const lim = clampLimit(limit, 20);
    const out = [];
    if (objectExists(db, "Search")) {
        let rows;
        if (isFtsTable(db, "Search")) {
            rows = select(db, "SELECT text, contentId, content FROM Search WHERE content MATCH ? LIMIT ?", [quoteFtsQuery(query), lim]);
        } else {
            // A plain Search table: MATCH is not valid on it.
            const pattern = `%${escapeLike(query)}%`;
            rows = select(db, "SELECT text, contentId, content FROM Search WHERE text LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\' LIMIT ?", [pattern, pattern, lim]);
        }
        for (const row of rows) out.push({ id: jsonId(row.contentId), title: row.text, content: row.content });
        return out;
    }

    // No Search table: search the documents through the FTS index over Docs.
    if (objectExists(db, "Docs")) {
        ensureFtsTable(db, "Docs", "docs_fts", [ "title", "doc" ]);
        if (!objectExists(db, "docs_fts")) return out;
        const rows = select(db, "SELECT d.title, d.id, d.doc FROM docs_fts f JOIN Docs d ON d.rowid = f.rowid WHERE docs_fts MATCH ? LIMIT ?", [quoteFtsQuery(query), lim]);
        for (const row of rows) out.push({ id: jsonId(row.id), title: row.title, content: row.doc });
    }
    return out;
}

// The questions of a bank matching a text query -- one row per question.
// `type` says what a Search row holds (0 title, 1 question, 2 explanation,
// 3 answer choice); answers are left out on purpose.
export function searchQuestions(db, query, limit) {
    const lim = clampLimit(limit, 50);
    const result = { total: 0, questions: [], ids: [] };
    if (!objectExists(db, "Search")) return result;
    if (!columnExists(db, "Search", "contentId")) return result;
    const hasType = columnExists(db, "Search", "type");

    if (isFtsTable(db, "Search")) {
        // `type` only follows the 0/1/2 convention in some banks; elsewhere it
        // holds the question text itself, so only filter when it is numeric.
        let numericType = false;
        if (hasType) {
            try {
                numericType = select(db, "SELECT 1 FROM Search WHERE typeof(type) = 'integer' LIMIT 1").length > 0;
            } catch {
                numericType = false;
            }
        }
        const typeFilter = numericType ? " AND type IN (0,1,2)" : "";
        const pattern = quoteFtsQuery(query);
        const countRows = select(db, `SELECT COUNT(DISTINCT contentId) FROM Search WHERE Search MATCH ?${typeFilter}`, [pattern]);
        result.total = num(firstValue(countRows[0]), 0);
        result.ids = select(db, `SELECT contentId FROM Search WHERE Search MATCH ?${typeFilter} GROUP BY contentId ORDER BY MIN(rowid) LIMIT ?`, [pattern, MAX_QUESTION_IDS]).map(firstValue);
        result.questions = select(db, `SELECT s.contentId, s.text, s.content FROM Search s JOIN (SELECT contentId, MIN(rowid) AS first_row FROM Search WHERE Search MATCH ?${typeFilter} GROUP BY contentId) g ON s.rowid = g.first_row ORDER BY g.first_row LIMIT ?`, [pattern, lim]).map((row) => ({ id: jsonId(row.contentId), title: row.text, content: row.content }));
        return result;
    }

    // A plain Search table: MATCH is not valid on it.
    const pattern = `%${escapeLike(query)}%`;
    const countRows = select(db, "SELECT COUNT(DISTINCT contentId) FROM Search WHERE text LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\'", [pattern, pattern]);
    result.total = num(firstValue(countRows[0]), 0);
    result.ids = select(db, "SELECT contentId FROM Search WHERE text LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\' GROUP BY contentId ORDER BY MIN(rowid) LIMIT ?", [pattern, pattern, MAX_QUESTION_IDS]).map(firstValue);
    result.questions = select(db, "SELECT contentId, text, content FROM Search WHERE text LIKE ? ESCAPE '\\' OR content LIKE ? ESCAPE '\\' LIMIT ?", [pattern, pattern, lim]).map((row) => ({ id: jsonId(row.contentId), title: row.text, content: row.content }));
    return result;
}

// Search the TOC through the FTS index (ranked by bm25) with a LIKE fallback.
export function tocSearch(db, query, limit, offset) {
    const lim = clampLimit(limit, 20);
    const off = Math.max(0, num(offset, 0));
    if (!objectExists(db, "TOC")) return [];

    ensureFtsTable(db, "TOC", "toc_fts", [ "name" ]);
    if (objectExists(db, "toc_fts")) {
        const hasSection = columnExists(db, "TOC", "section");
        const hasAudience = columnExists(db, "TOC", "audience");
        let columns = "t.id, t.name, t.docId, t.parentId, t.leaf";
        if (hasSection) columns += ", t.section";
        if (hasAudience) columns += ", t.audience";
        const rows = select(db, `SELECT ${columns} FROM toc_fts f JOIN TOC t ON t.rowid = f.rowid WHERE toc_fts MATCH ? ORDER BY rank LIMIT ? OFFSET ?`, [quoteFtsQuery(query), lim, off]);
        return rows.map((row) => {
            const out = { id: row.id, name: row.name, docId: row.docId, parentId: row.parentId, leaf: row.leaf };
            if (hasSection) out.section = row.section;
            if (hasAudience) out.audience = row.audience;
            return out;
        });
    }

    // Fallback: a LIKE scan over the name.
    const pattern = `%${escapeLike(query)}%`;
    return select(db, "SELECT id, name, docId, parentId, leaf FROM TOC WHERE name LIKE ? ESCAPE '\\' ORDER BY id LIMIT ? OFFSET ?", [pattern, lim, off]);
}

function distinctParentIds(db, tocColumns, nonAnchorOnly) {
    let sql = "SELECT DISTINCT parentId FROM TOC WHERE parentId IS NOT NULL";
    if (nonAnchorOnly) {
        // A branch has at least one child that is not an in-document anchor.
        const section = columnNamed(tocColumns, "section");
        if (section) {
            sql += ` AND NOT (${section} IS NOT NULL AND TRIM(CAST(${section} AS TEXT)) <> '' AND TRIM(CAST(${section} AS TEXT)) <> '1')`;
        }
    }
    try {
        return select(db, sql).map((row) => cellText(firstValue(row))).filter((value) => value !== null);
    } catch {
        return [];
    }
}

// Build the normalized TOC index: parents, non-anchor branch parents, every
// Docs.id, and [title, id] pairs for titles that map to exactly one document.
export function tocIndex(db) {
    const tocColumns = tableColumns(db, "TOC");
    if (!tocColumns.length) {
        return { tocColumns: [], docsColumns: [], parents: [], branchParents: [], docIds: [], titles: [] };
    }
    const docsColumns = tableColumns(db, "Docs");
    const parents = distinctParentIds(db, tocColumns, false);
    const branchParents = distinctParentIds(db, tocColumns, true);
    let docIds = [];
    let titles = [];
    if (docsColumns.length) {
        try {
            docIds = select(db, "SELECT id FROM Docs ORDER BY id").map((row) => cellText(firstValue(row))).filter((value) => value !== null);
        } catch {
            docIds = [];
        }
        try {
            titles = select(db, "SELECT title, MIN(id) AS first_id FROM Docs WHERE title IS NOT NULL AND TRIM(CAST(title AS TEXT)) <> '' GROUP BY title HAVING COUNT(*) = 1")
                .map((row) => [ cellText(row.title), cellText(row.first_id) ])
                .filter((pair) => pair[0] !== null && pair[1] !== null);
        } catch {
            titles = [];
        }
    }
    return { tocColumns, docsColumns, parents, branchParents, docIds, titles };
}
