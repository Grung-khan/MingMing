// ----------------------------------------------------------------
// ccs-adapter.js — CCS exam case bank adapter
// ----------------------------------------------------------------
// Reads a single-file CCS SQLite bank (Meta, Cases, Orders and an optional
// CasesFts index) through the shared engineQuery/dbInvoke bridge. The adapter
// validates the schema/version before handing data to the CCS screen and
// never exposes answer fields in the case-list summaries.
//
// Exports: CCSAdapter
// Imports: session-services.js (BaseSessionAdapter, engineLoad, engineQuery)
// ----------------------------------------------------------------

import { BaseSessionAdapter, engineLoad, engineQuery } from "./session-services.js";

const SCHEMA_ERROR_PREFIX = "Unsupported CCS database schema (expected mingming-ccs v1)";

const REQUIRED_TABLES = ["Meta", "Cases", "Orders"];

const REQUIRED_COLUMNS = {
    Meta: ["key", "value"],
    Cases: [
        "id", "rank", "system", "location", "start_minutes", "duration_minutes",
        "patient_name", "patient_age_years", "patient_age_days", "patient_sex",
        "diagnosis", "vignette", "search_text", "payload_json"
    ],
    Orders: [
        "id", "category", "name", "aliases", "delay_minutes", "is_iv",
        "is_invasive", "default_result", "payload_json"
    ],
};

// Only list-safe columns are selected for dashboard/search summaries. The
// diagnosis, search_text and payload_json columns (which carry the answer
// explanation, scoring key, events and management rules) are deliberately
// never read on this path.
const SUMMARY_COLUMNS = [
    "id", "rank", "system", "location", "start_minutes", "duration_minutes",
    "patient_name", "patient_age_years", "patient_age_days", "patient_sex",
    "vignette"
];
const SUMMARY_SELECT = SUMMARY_COLUMNS.join(", ");

const DEFAULT_EXAM_CASE_COUNT = 13;
const DEFAULT_EXAM_MINUTES = [10, 20];

function schemaError(detail, code = "CCS_SCHEMA_VERSION") {
    const error = new Error(`${SCHEMA_ERROR_PREFIX}${detail ? `: ${detail}` : ""}`);
    error.code = code;
    return error;
}

function rowsOf(result) {
    if (!Array.isArray(result) || !result.length) return [];
    const first = result[0] || {};
    const columns = Array.isArray(first.columns) ? first.columns : [];
    const values = Array.isArray(first.values) ? first.values : [];
    return values.map((row) => {
        const mapped = {};
        for (let i = 0; i < columns.length; i += 1) mapped[columns[i]] = row[i];
        return mapped;
    });
}

function scalarOf(result) {
    const rows = rowsOf(result);
    if (!rows.length) return undefined;
    const first = rows[0];
    const keys = Object.keys(first);
    return keys.length ? first[keys[0]] : undefined;
}

function parseJsonObject(value, label) {
    let parsed;
    try {
        parsed = JSON.parse(String(value));
    } catch (err) {
        throw schemaError(`${label} is not valid JSON (${err.message})`, "CCS_SCHEMA_JSON");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw schemaError(`${label} must be a JSON object`, "CCS_SCHEMA_FIELD");
    }
    return parsed;
}

function parseOptionalJsonArray(raw, label) {
    try {
        const parsed = JSON.parse(String(raw));
        if (!Array.isArray(parsed)) throw new Error("expected a JSON array");
        return parsed;
    } catch (err) {
        throw schemaError(`Meta.${label} is invalid (${err.message})`, "CCS_SCHEMA_FIELD");
    }
}

function asPositiveInt(value, label, code = "CCS_SCHEMA_FIELD") {
    const text = String(value ?? "").trim();
    if (!/^\d+$/.test(text)) throw schemaError(`${label} must be a non-negative integer`, code);
    return Number(text);
}

function summaryFromRow(row) {
    const system = row.system == null ? "" : String(row.system);
    const location = row.location == null ? "" : String(row.location);
    const startMinutes = row.start_minutes == null ? 0 : Number(row.start_minutes);
    const durationMinutes = row.duration_minutes == null ? 0 : Number(row.duration_minutes);
    const patientName = row.patient_name == null ? "" : String(row.patient_name);
    const patientAgeYears = row.patient_age_years == null ? 0 : Number(row.patient_age_years);
    const patientAgeDays = row.patient_age_days == null ? null : Number(row.patient_age_days);
    const patientSex = row.patient_sex == null ? "" : String(row.patient_sex);
    const vignette = row.vignette == null ? "" : String(row.vignette);
    return {
        id: String(row.id),
        rank: Number(row.rank),
        system,
        sys: system,
        location,
        loc: location,
        start_minutes: startMinutes,
        startMinutes: startMinutes,
        st: startMinutes,
        duration_minutes: durationMinutes,
        durationMinutes: durationMinutes,
        patient_name: patientName,
        patientName: patientName,
        patient_age_years: patientAgeYears,
        patientAgeYears: patientAgeYears,
        patient_age_days: patientAgeDays,
        patientAgeDays: patientAgeDays,
        patient_sex: patientSex,
        patientSex: patientSex,
        vignette,
        vig: vignette,
    };
}

export class CCSAdapter extends BaseSessionAdapter {
    async _dbId(config) {
        const dbId = await engineLoad((config && (config.path || config.id)) || "");
        if (!dbId) throw new Error("CCSAdapter: database path is required");
        return dbId;
    }

    async _validateSchema(config) {
        const dbId = await this._dbId(config);
        const key = this.cacheKey(dbId, "schema");
        const cached = this.getCached(key);
        if (cached) return cached;

        let tableRows;
        try {
            tableRows = rowsOf(await engineQuery(
                dbId,
                "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name IN ('Meta', 'Cases', 'Orders', 'CasesFts')"
            ));
        } catch (err) {
            throw schemaError(`cannot inspect tables (${err.message})`);
        }
        const tableNames = new Set(tableRows.map((row) => String(row.name)));
        const missingTables = REQUIRED_TABLES.filter((table) => !tableNames.has(table));
        if (missingTables.length) {
            throw schemaError(`missing required table(s): ${missingTables.join(", ")}`);
        }

        for (const [table, requiredColumns] of Object.entries(REQUIRED_COLUMNS)) {
            let pragmaRows;
            try {
                pragmaRows = rowsOf(await engineQuery(dbId, `PRAGMA table_info("${table}")`));
            } catch (err) {
                throw schemaError(`cannot inspect table ${table} (${err.message})`);
            }
            const columns = new Set(pragmaRows.map((row) => String(row.name)));
            const missingColumns = requiredColumns.filter((column) => !columns.has(column));
            if (missingColumns.length) {
                throw schemaError(`table ${table} is missing column(s): ${missingColumns.join(", ")}`);
            }
        }

        let metaRows;
        try {
            metaRows = rowsOf(await engineQuery(dbId, "SELECT key, value FROM Meta"));
        } catch (err) {
            throw schemaError(`cannot read Meta (${err.message})`);
        }
        const meta = {};
        for (const row of metaRows) meta[String(row.key)] = row.value == null ? "" : String(row.value);

        if (meta.format !== "mingming-ccs") {
            throw schemaError(`Meta.format must be "mingming-ccs" (found ${JSON.stringify(meta.format ?? null)})`);
        }
        if (meta.schema_version !== "1") {
            throw schemaError(`Meta.schema_version must be "1" (found ${JSON.stringify(meta.schema_version ?? null)})`);
        }

        let caseCount;
        let orderCount;
        try {
            const caseResult = await engineQuery(dbId, "SELECT COUNT(*) AS count FROM Cases");
            const orderResult = await engineQuery(dbId, "SELECT COUNT(*) AS count FROM Orders");
            caseCount = Number(scalarOf(caseResult) ?? 0);
            orderCount = Number(scalarOf(orderResult) ?? 0);
        } catch (err) {
            throw schemaError(`cannot count rows (${err.message})`);
        }

        const declaredCaseCount = asPositiveInt(meta.case_count, "Meta.case_count");
        const declaredOrderCount = asPositiveInt(meta.order_count, "Meta.order_count");
        if (declaredCaseCount !== caseCount) {
            throw schemaError(`Meta.case_count (${declaredCaseCount}) does not match Cases rows (${caseCount})`);
        }
        if (declaredOrderCount !== orderCount) {
            throw schemaError(`Meta.order_count (${declaredOrderCount}) does not match Orders rows (${orderCount})`);
        }

        let caseIdsByRank;
        try {
            caseIdsByRank = rowsOf(await engineQuery(dbId, "SELECT id FROM Cases ORDER BY rank ASC, id ASC"))
                .map((row) => String(row.id));
        } catch (err) {
            throw schemaError(`cannot read Cases ids (${err.message})`);
        }
        const validCaseIds = new Set(caseIdsByRank);

        let examCaseIds;
        if (Object.prototype.hasOwnProperty.call(meta, "exam_case_ids") && String(meta.exam_case_ids).trim() !== "") {
            const parsed = parseOptionalJsonArray(meta.exam_case_ids, "exam_case_ids");
            if (parsed.length > 20) {
                throw schemaError("Meta.exam_case_ids may list at most 20 cases", "CCS_SCHEMA_FIELD");
            }
            if (parsed.some((id) => typeof id !== "string" || !validCaseIds.has(id))) {
                throw schemaError("Meta.exam_case_ids references an unknown case id", "CCS_SCHEMA_REF");
            }
            examCaseIds = [...parsed];
        } else {
            examCaseIds = caseIdsByRank.slice(0, DEFAULT_EXAM_CASE_COUNT);
        }

        let examMinutes;
        if (Object.prototype.hasOwnProperty.call(meta, "exam_minutes") && String(meta.exam_minutes).trim() !== "") {
            const parsed = parseOptionalJsonArray(meta.exam_minutes, "exam_minutes");
            if (!parsed.length || parsed.some((value) => !Number.isInteger(value) || value <= 0)) {
                throw schemaError("Meta.exam_minutes must be a non-empty JSON array of positive integers", "CCS_SCHEMA_FIELD");
            }
            examMinutes = [...parsed];
        } else {
            examMinutes = [...DEFAULT_EXAM_MINUTES];
        }

        const info = {
            dbId,
            meta,
            format: meta.format,
            schemaVersion: meta.schema_version,
            caseCount,
            orderCount,
            caseIdsByRank,
            examCaseIds,
            examMinutes,
            hasFts: tableNames.has("CasesFts"),
        };
        this.setCached(key, info);
        return info;
    }

    _title(info, config) {
        const manifestName = config && config.manifest && typeof config.manifest.displayName === "string"
            ? config.manifest.displayName.trim()
            : "";
        if (manifestName) return manifestName;
        if (info.meta.title && String(info.meta.title).trim()) return String(info.meta.title).trim();
        if (config && config.name) return String(config.name);
        return "CCS Case Bank";
    }

    async _systemsList(info) {
        const key = this.cacheKey(info.dbId, "systems");
        const cached = this.getCached(key);
        if (cached) return cached;
        const rows = rowsOf(await engineQuery(
            info.dbId,
            "SELECT system, COUNT(*) AS count FROM Cases GROUP BY system ORDER BY system ASC"
        ));
        const list = rows.map((row) => ({
            name: String(row.system),
            count: Number(row.count) || 0,
        }));
        this.setCached(key, list);
        return list;
    }

    async getMetadata(config) {
        const info = await this._validateSchema(config);
        const systemsList = await this._systemsList(info);
        const systems = {};
        for (const entry of systemsList) systems[entry.name] = entry.count;
        return {
            title: this._title(info, config),
            caseCount: info.caseCount,
            orderCount: info.orderCount,
            systems,
            schemaVersion: info.schemaVersion,
        };
    }

    async getCCSCases(config, opts = {}) {
        const info = await this._validateSchema(config);
        const rows = rowsOf(await engineQuery(
            info.dbId,
            `SELECT ${SUMMARY_SELECT} FROM Cases ORDER BY rank ASC, id ASC`
        ));
        let cases = rows.map(summaryFromRow);

        if (opts && typeof opts === "object") {
            if (opts.system != null && String(opts.system).trim() !== "") {
                const wanted = String(opts.system).trim().toLowerCase();
                cases = cases.filter((entry) => entry.system.toLowerCase() === wanted);
            }
            if (opts.location != null && String(opts.location).trim() !== "") {
                const wanted = String(opts.location).trim().toLowerCase();
                cases = cases.filter((entry) => entry.location.toLowerCase() === wanted);
            } else if (opts.loc != null && String(opts.loc).trim() !== "") {
                const wanted = String(opts.loc).trim().toLowerCase();
                cases = cases.filter((entry) => entry.location.toLowerCase() === wanted);
            }
            const query = opts.query != null ? opts.query : opts.search;
            if (query != null && String(query).trim() !== "") {
                const needle = String(query).trim().toLowerCase();
                cases = cases.filter((entry) =>
                    entry.id.toLowerCase().includes(needle) ||
                    (entry.patientName || "").toLowerCase().includes(needle) ||
                    entry.system.toLowerCase().includes(needle) ||
                    entry.location.toLowerCase().includes(needle) ||
                    entry.vignette.toLowerCase().includes(needle)
                );
            }
            const limit = Number(opts.limit);
            if (Number.isFinite(limit) && limit > 0) cases = cases.slice(0, Math.floor(limit));
        }

        const systems = await this._systemsList(info);
        const title = this._title(info, config);
        return {
            cases,
            systems: systems.map((entry) => ({ name: entry.name, count: entry.count })),
            meta: {
                title,
                format: info.format,
                schemaVersion: info.schemaVersion,
                caseCount: info.caseCount,
                orderCount: info.orderCount,
                examCaseIds: [...info.examCaseIds],
                examMinutes: [...info.examMinutes],
                exam_case_ids: [...info.examCaseIds],
                exam_minutes: [...info.examMinutes],
            },
        };
    }

    async getCCSCase(config, caseId) {
        const info = await this._validateSchema(config);
        if (caseId == null || String(caseId).trim() === "") return null;
        const id = String(caseId);
        const rows = rowsOf(await engineQuery(
            info.dbId,
            "SELECT id, rank, payload_json FROM Cases WHERE id = ?",
            [id]
        ));
        if (!rows.length) return null;
        const row = rows[0];
        const payload = parseJsonObject(row.payload_json, `Cases(${id}).payload_json`);
        if (payload.id !== String(row.id)) {
            throw schemaError(
                `Cases(${id}).payload_json id ${JSON.stringify(payload.id ?? null)} does not match row id`,
                "CCS_SCHEMA_FIELD"
            );
        }
        if (Number(payload.rank) !== Number(row.rank)) {
            throw schemaError(
                `Cases(${id}).payload_json rank ${JSON.stringify(payload.rank ?? null)} does not match row rank`,
                "CCS_SCHEMA_FIELD"
            );
        }
        return payload;
    }

    async getCCSOrders(config) {
        const info = await this._validateSchema(config);
        const key = this.cacheKey(info.dbId, "orders");
        const cached = this.getCached(key);
        if (cached) return cached;

        const rows = rowsOf(await engineQuery(
            info.dbId,
            "SELECT id, payload_json FROM Orders ORDER BY id ASC"
        ));
        const orders = {};
        for (const row of rows) {
            const orderId = String(row.id);
            const payload = parseJsonObject(row.payload_json, `Orders(${orderId}).payload_json`);
            if (payload.id == null || String(payload.id) !== orderId) {
                throw schemaError(
                    `Orders(${orderId}).payload_json id ${JSON.stringify(payload.id ?? null)} does not match row id`,
                    "CCS_SCHEMA_FIELD"
                );
            }
            orders[orderId] = payload;
        }
        this.setCached(key, orders);
        return orders;
    }

    async getCCSSystems(config) {
        const info = await this._validateSchema(config);
        const list = await this._systemsList(info);
        const systems = {};
        for (const entry of list) systems[entry.name] = entry.count;
        return systems;
    }

    async search(config, query, limit) {
        const info = await this._validateSchema(config);
        const text = String(query ?? "").trim();
        if (!text) return [];
        const requested = Number(limit);
        const max = Number.isFinite(requested) && requested > 0
            ? Math.min(100, Math.floor(requested))
            : 100;

        let rows = [];
        if (info.hasFts) {
            const tokens = text.split(/\s+/).filter(Boolean);
            if (tokens.length) {
                const match = tokens.map((token) => `"${token.replace(/"/g, '""')}"`).join(" ");
                try {
                    rows = rowsOf(await engineQuery(
                        info.dbId,
                        `SELECT ${SUMMARY_SELECT} FROM Cases WHERE id IN (SELECT case_id FROM CasesFts WHERE CasesFts MATCH ?) ORDER BY rank ASC, id ASC LIMIT ?`,
                        [match, max]
                    ));
                } catch {
                    rows = [];
                    info.hasFts = false;
                }
            }
        }
        if (!info.hasFts) {
            const like = `%${text}%`;
            rows = rowsOf(await engineQuery(
                info.dbId,
                `SELECT ${SUMMARY_SELECT} FROM Cases WHERE system LIKE ? COLLATE NOCASE OR search_text LIKE ? COLLATE NOCASE ORDER BY rank ASC, id ASC LIMIT ?`,
                [like, like, max]
            ));
        }
        return rows.map(summaryFromRow);
    }

    async searchCCS(config, query, limit) {
        return this.search(config, query, limit);
    }
}
