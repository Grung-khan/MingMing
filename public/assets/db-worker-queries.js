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
//          searchQuestions, tocSearch, tocIndex, aiSearchRows,
//          aiTocSearchRows, tocChildrenRows, readDocumentRows, qbankSystems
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

// ---------------------------------------------------------------------------
// AI library reads (ports of ai_library.rs) and qbank_systems (qbank.rs).
// Same rule as above: fixed SQL shapes, real column names discovered from
// PRAGMA, caller values always bound as params.
// ---------------------------------------------------------------------------

function quoteIdent(name) {
    return `"${String(name).replace(/"/g, '""')}"`;
}

function firstColumn(columns, candidates) {
    for (const candidate of candidates) {
        const hit = columnNamed(columns, candidate);
        if (hit) return hit;
    }
    return null;
}

function missingColumnError(table, role, candidates) {
    return new Error(`${table} has no ${role} column (tried: ${candidates.join(", ")})`);
}

const DOC_ID_COLUMNS = ["id"];
const DOC_TITLE_COLUMNS = ["title", "name"];
const DOC_CONTENT_COLUMNS = ["content", "doc", "text", "body"];

function docsRoleColumns(db) {
    const columns = tableColumns(db, "Docs");
    if (!columns.length) throw new Error("Docs table missing");
    const id = firstColumn(columns, DOC_ID_COLUMNS);
    if (!id) throw missingColumnError("Docs", "id", DOC_ID_COLUMNS);
    const title = firstColumn(columns, DOC_TITLE_COLUMNS);
    if (!title) throw missingColumnError("Docs", "title", DOC_TITLE_COLUMNS);
    const content = firstColumn(columns, DOC_CONTENT_COLUMNS);
    if (!content) throw missingColumnError("Docs", "content", DOC_CONTENT_COLUMNS);
    return { id, title, content };
}

// Bounded LIKE scan over Docs for a library with no usable search index
// (ai_library.rs text_scan_rows): excerpt around the first match, capped.
const AI_TEXT_SCAN_MAX_DOCS = 20000;
const AI_TEXT_SCAN_LIMIT_MAX = 20;

function aiTextScanRows(db, query, limit) {
    if (!objectExists(db, "Docs")) {
        return { available: false, results: [], reason: "search index not available" };
    }
    const count = num(firstValue(select(db, 'SELECT COUNT(*) AS n FROM "Docs"')[0]), 0);
    if (count > AI_TEXT_SCAN_MAX_DOCS) {
        return {
            available: false,
            results: [],
            reason: `search index not available and the library is too large for a text scan (${count} documents)`,
        };
    }
    const cols = docsRoleColumns(db);
    const lim = Math.min(AI_TEXT_SCAN_LIMIT_MAX, Math.max(1, num(limit, 20)));
    const pattern = `%${escapeLike(query)}%`;
    const sql = `SELECT ${quoteIdent(cols.id)} AS id, ${quoteIdent(cols.title)} AS title,
            CASE WHEN pos > 0 THEN substr(content, max(1, pos - 200), 1200) ELSE substr(content, 1, 400) END AS content
         FROM (
             SELECT ${quoteIdent(cols.id)} AS id, ${quoteIdent(cols.title)} AS title, ${quoteIdent(cols.content)} AS content,
                    instr(lower(${quoteIdent(cols.content)}), lower(?)) AS pos
             FROM "Docs"
             WHERE ${quoteIdent(cols.content)} LIKE ? ESCAPE '\\'
             LIMIT ?
         )`;
    const rows = select(db, sql, [query, pattern, lim]).map((row) => ({ id: row.id, title: row.title, content: row.content }));
    return { available: true, results: rows, reason: "text scan" };
}

export function aiSearchRows(db, query, limit) {
    if (objectExists(db, "Search") || objectExists(db, "docs_fts")) {
        return { available: true, results: searchRows(db, query, limit) };
    }
    return aiTextScanRows(db, query, limit);
}

export function aiTocSearchRows(db, query, limit, offset) {
    if (!objectExists(db, "TOC")) throw new Error("TOC table missing");
    return tocSearch(db, query, limit, offset);
}

export function tocChildrenRows(db, parentId, limit) {
    const columns = tableColumns(db, "TOC");
    if (!columns.length) throw new Error("TOC table missing");
    const id = columnNamed(columns, "id");
    if (!id) throw new Error("TOC has no id column");
    const name = columnNamed(columns, "name");
    if (!name) throw new Error("TOC has no name column");
    const parent = columnNamed(columns, "parentId");
    if (!parent) throw new Error("TOC has no parentId column");
    const doc = columnNamed(columns, "docId");
    const leaf = columnNamed(columns, "leaf");
    const lim = Math.min(1000, Math.max(1, num(limit, 500)));
    let selectList = `${quoteIdent(id)} AS id, ${quoteIdent(name)} AS name, ${quoteIdent(parent)} AS parentId`;
    if (doc) selectList += `, ${quoteIdent(doc)} AS docId`;
    if (leaf) selectList += `, ${quoteIdent(leaf)} AS leaf`;
    const sql = `SELECT ${selectList} FROM "TOC" WHERE ${quoteIdent(parent)} = ? ORDER BY ${quoteIdent(id)} LIMIT ?`;
    return select(db, sql, [parentId, lim]);
}

function validateDocId(docId) {
    const trimmed = String(docId ?? "").trim();
    const isInteger = /^[+-]?\d+$/.test(trimmed);
    if (!trimmed || (isInteger && Number(trimmed) <= 0)) {
        throw new Error(`invalid doc id: ${trimmed} (use a document id from the library results)`);
    }
    return trimmed;
}

export function readDocumentRows(db, docId) {
    const id = validateDocId(docId);
    const cols = docsRoleColumns(db);
    const sql = `SELECT ${quoteIdent(cols.id)} AS id, ${quoteIdent(cols.title)} AS title, ${quoteIdent(cols.content)} AS content FROM "Docs" WHERE ${quoteIdent(cols.id)} = ? LIMIT 1`;
    const rows = select(db, sql, [id]);
    if (!rows.length) throw new Error(`document not found: ${id}`);
    return { id: rows[0].id, title: rows[0].title, content: rows[0].content };
}

// qbank_systems port (qbank.rs systems() / the JS getSystemsFallback):
// subject names resolve through Subjects, then only systems some question
// of those subjects actually carries (first CSV component) are returned,
// in Systems ORDER BY name.
// Rust resolve_filter_ids keeps only ids that parse as i64 (to_i64):
// numeric ids normalize ("007" -> "7"), anything else is dropped, so a
// TEXT subject id can never match a Questions.subId first component.
function integerIdText(value) {
    if (typeof value === "number") return Number.isInteger(value) ? String(value) : null;
    if (typeof value === "bigint") return value.toString();
    if (typeof value === "string") {
        const trimmed = value.trim();
        return /^[+-]?\d+$/.test(trimmed) ? String(Number(trimmed)) : null;
    }
    return null;
}

export function qbankSystems(db, subjects) {
    try {
        const wanted = (Array.isArray(subjects) ? subjects : []).map(String);
        let resolved = null;
        if (wanted.length) {
            const placeholders = wanted.map(() => "?").join(",");
            const rows = select(db, `SELECT id FROM Subjects WHERE name IN (${placeholders})`, wanted);
            resolved = new Set();
            for (const row of rows) {
                const id = integerIdText(firstValue(row));
                if (id !== null) resolved.add(id);
            }
            if (!resolved.size) return [];
        }
        const rows = resolved
            ? select(db, "SELECT subId, sysId FROM Questions")
            : select(db, "SELECT sysId FROM Questions");
        const active = new Set();
        for (const row of rows) {
            if (resolved) {
                const firstSub = String(row.subId ?? "").split(",")[0];
                if (!resolved.has(firstSub)) continue;
            }
            const firstSys = String(row.sysId ?? "").split(",")[0];
            if (firstSys) active.add(firstSys);
        }
        if (!active.size) return [];
        const names = [];
        for (const row of select(db, "SELECT id, name FROM Systems ORDER BY name")) {
            const key = String(row.id ?? "");
            // Rust pushes "" for a missing/non-string name (as_str().unwrap_or_default()).
            if (active.delete(key)) names.push(typeof row.name === "string" ? row.name : "");
        }
        return names;
    } catch {
        return [];
    }
}
