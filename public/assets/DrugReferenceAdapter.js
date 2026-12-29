// ----------------------------------------------------------------
// DrugReferenceAdapter.js — drug reference database adapter
// ----------------------------------------------------------------
// Adapter for the drug reference database. Provides field mapping,
// drug lookup, search, and caching. Extends LibraryAdapter with
// Drug-reference-specific field labels and query logic.
//
// Exports: DrugReferenceAdapter
// Imports: index.js (LibraryAdapter, logger), vendor.js
// Used by: session-services.js, database reader pipeline
// ----------------------------------------------------------------

import { LibraryAdapter } from "./index.js";
import { logger } from "./logger.js";
import { engineLoad, engineQuery } from "./session-services.js";
import { base64ToBytes } from "./helpers.js";
import { DRUG_STRUCTURE_DEFAULTS, DRUG_SEARCH_PAGE_SIZE, imageFilenameSql, chapterLabel, buildSearchQuery, buildSearchCountQuery } from "./drug-structure.js";

import "./vendor.js";

const FIELD_LABELS = {
    nam: "Drug Name",
    synlist: "Synonyms",
    geq: "Generic Available (US)",
    pro: "Pronunciation",
    ivd: "Index Terms",
    fbnlist: "Brand Names: US",
    canbnlist: "Brand Names: Canada",
    ubnlist: "Brand Names: International",
    prrlist: "Pharmacologic Category",
    spa: "Special Alerts",
    "black-box-warn": "ALERT: US Boxed Warning",
    war: "Warnings/Precautions",
    "add-pediatric-warn-info": "Warnings: Additional Pediatric Considerations",
    mst: "Medication Safety Issues",
    doa: "Dosing: Adult",
    doe: "Dosing: Older Adult",
    dop: "Dosing: Pediatric",
    dora: "Dosing: Altered Kidney Function: Adult",
    dorp: "Dosing: Altered Kidney Function: Pediatric",
    doha: "Dosing: Hepatic Impairment: Adult",
    dohp: "Dosing: Hepatic Impairment: Pediatric",
    doo: "Dosing: Obesity: Adult",
    dot: "Dosing: Adjustment for Toxicity: Adult",
    dosfc: "Dosing: Chemotherapy Regimens",
    "drug-shortages": "Drug Shortages",
    use: "Use: Labeled Indications",
    "off-label": "Use: Off-Label: Adult",
    "use-lvl-evidence": "Level of Evidence Definitions",
    "unsupported-uses-nested": "Use: Unsupported: Adult",
    uso: "Use: Off-Label",
    cpg: "Clinical Practice Guidelines",
    reg: "Regimen",
    "regimen-use": "Regimen Use",
    coi: "Contraindications",
    aor: "Administration: Oral",
    aim: "Administration: IM",
    aiv: "Administration: IV",
    adi: "Administration: Injectable Detail",
    ain: "Administration: Inhalation",
    ato: "Administration: Topical",
    aot: "Administration: Other",
    asq: "Administration: Subcutaneous",
    aet: "Administration: Endotracheal",
    aedl: "Administration: Epidural",
    aia: "Administration: Intra-arterial",
    aic: "Administration: Intracavernous",
    aidrm: "Administration: Intradermal",
    ainl: "Administration: Intranasal",
    aio: "Administration: Intraosseous",
    ait: "Administration: Intrathecal",
    avg: "Administration: Intravaginal",
    avt: "Administration: Intravitreal",
    aoc: "Administration: Ophthalmic",
    aop: "Administration: Otic",
    arct: "Administration: Rectal",
    admp: "Administration: Pediatric",
    clob: "Administration",
    str: "Preparation for Administration: Adult",
    strp: "Preparation for Administration: Pediatric",
    rfs: "Storage/Stability",
    iv_compatibility: "IV Compatibility",
    foc: "Dosage Forms: US",
    foi: "Dosage Forms Considerations",
    dinfoc: "Dosage Forms Considerations",
    "prod-avail": "Product Availability",
    uica: "Usual Infusion Concentrations: Adult",
    uicp: "Usual Infusion Concentrations: Pediatric",
    mop: "Monitoring Parameters",
    rer: "Reference Range",
    csi: "Nursing Physical Assessment/Monitoring",
    mpu: "Drug Interactions: Metabolism/Transport Effects",
    die: "Drug Interactions: Avoid Concomitant Use",
    sts: "Drug Interactions: Increased Effect/Toxicity",
    dde: "Drug Interactions: Decreased Effect",
    fee: "Food Interactions",
    cyt: "Test Interactions",
    genereqlist: "Gene Testing Required",
    generecmdlist: "Gene Testing Recommended",
    geneconsdrlist: "Gene Testing May Be Considered",
    "goilist-ext": "Genes of Interest",
    adr: "Adverse Reactions",
    arsc: "Adverse Reactions (Significant): Considerations",
    pha: "Mechanism of Action",
    phk: "Pharmacokinetics (Adult Data Unless Noted)",
    phksp: "Pharmacokinetics: Additional Considerations",
    remcmp: "REMS Components",
    "fc-rems": "REMS Programs",
    accres: "Prescribing and Access Restrictions",
    rep_considerations: "Reproductive Considerations",
    spg: "Pregnancy Considerations",
    cbr: "Breastfeeding Considerations",
    brc: "Older Adult Considerations",
    hazard: "Hazardous Drugs Handling Considerations",
    ves: "Vesicant/Extravasation Risk",
    vap: "Allergy and Idiosyncratic Reactions",
    meg: "Medication Guide and/or Vaccine Information Statement (VIS)",
    pai: "Patient Counseling Points",
    calclist: "Calculations",
    dud: "Dental Use",
    drv: "Dental: Local Anesthetic/Vasoconstrictor Precautions",
    dcf: "Dental Health Professional Considerations",
    edt: "Dental: Effects on Dental Treatment",
    eob: "Dental: Effects on Bleeding",
    dic: "Dietary Considerations",
    tia: "Additional Information",
    rftlist: "Related Information",
    thclist: "Chemotherapy Regimens",
    emp: "Oncology: Emetic Potential",
    lrvdt: "Controlled Substance",
    aptlist: "Related Drugs",
    "fda-date": "FDA Approval Date",
    pri: "Pricing",
    "internal-comment": "Internal Comment",
    sec_xr: "Cross References"
}, FIELD_SEQUENCE = {
    nam: 0,
    synlist: 1,
    pro: 2,
    fbnlist: 3,
    canbnlist: 4,
    prrlist: 5,
    "drug-shortages": 6,
    spa: 7,
    "black-box-warn": 8,
    use: 9,
    "off-label": 10,
    "use-lvl-evidence": 11,
    "unsupported-uses-nested": 12,
    uso: 13,
    cpg: 14,
    doa: 15,
    doe: 16,
    dop: 17,
    dora: 18,
    dorp: 19,
    doha: 20,
    dohp: 21,
    doo: 22,
    dot: 23,
    dosfc: 24,
    coi: 25,
    war: 26,
    "add-pediatric-warn-info": 27,
    mst: 28,
    remcmp: 29,
    "fc-rems": 30,
    accres: 31,
    meg: 32,
    aor: 33,
    aim: 34,
    aiv: 35,
    adi: 36,
    ain: 37,
    ato: 38,
    aot: 39,
    asq: 40,
    aet: 41,
    aedl: 42,
    aia: 43,
    aic: 44,
    aidrm: 45,
    ainl: 46,
    aio: 47,
    ait: 48,
    avg: 49,
    avt: 50,
    aoc: 51,
    aop: 52,
    arct: 53,
    admp: 54,
    clob: 55,
    uica: 56,
    uicp: 57,
    str: 58,
    strp: 59,
    rfs: 60,
    iv_compatibility: 61,
    foc: 62,
    foi: 63,
    dinfoc: 64,
    "prod-avail": 65,
    geq: 66,
    pha: 67,
    phk: 68,
    phksp: 69,
    mop: 70,
    csi: 71,
    rer: 72,
    mpu: 73,
    die: 74,
    sts: 75,
    dde: 76,
    fee: 77,
    cyt: 78,
    genereqlist: 79,
    generecmdlist: 80,
    geneconsdrlist: 81,
    "goilist-ext": 82,
    adr: 83,
    arsc: 84,
    hazard: 85,
    ves: 86,
    pai: 87,
    emp: 88,
    dic: 89,
    rep_considerations: 90,
    spg: 91,
    cbr: 92,
    vap: 93,
    brc: 94,
    tia: 95,
    rftlist: 96,
    thclist: 97,
    calclist: 98,
    dud: 99,
    drv: 100,
    dcf: 101,
    edt: 102,
    eob: 103,
    reg: 104,
    "regimen-use": 105,
    aptlist: 106,
    ubnlist: 107,
    "fda-date": 108,
    lrvdt: 109,
    pri: 110,
    ivd: 111,
    "internal-comment": 200
};

// viewfield maps cached per resource+viewId (drug-reference products use different view_ids).
const cachedViewFieldMaps = new Map();

class DrugReferenceAdapter extends LibraryAdapter {
    constructor(options) {
        super(options);
    }

    async _resolveDrugStructure(resource) {
        const cacheKey = this.cacheKey(resource.id, "drug-reference-structure");
        const cached = this.getCached(cacheKey);
        if (cached) return cached;
        try {
            const db = await engineLoad(resource.path);
            // Chapters with doc counts and view_id (covers the primary drug chapter, PDH/43_pdh_f, etc.)
            const result = await engineQuery(db, `
        SELECT c.id, c.title, c.view_id,
               (SELECT COUNT(*) FROM document d WHERE d.chapter_id = c.id) as doc_count
        FROM chapter c
        ORDER BY doc_count DESC, c.id
      `);
            let chapters = [];
            if (result.length && result[0].values.length) {
                chapters = result[0].values.map(row => ({ id: row[0], title: row[1], viewId: row[2], documentCount: row[3] }));
            }
            // Primary drug/listing chapter: most documents (primary drug chapter ch2, PDH ch622).
            // Prefer a chapter whose viewfield has entries if possible.
            let primary = chapters.find(c => c.documentCount > 0) || { id: DRUG_STRUCTURE_DEFAULTS.primaryChapterId, title: "", viewId: DRUG_STRUCTURE_DEFAULTS.primaryViewId, documentCount: 0 };
            // Searchable chapters: all chapters that actually have documents.
            const searchChapterIds = chapters.filter(c => c.documentCount > 0).map(c => c.id);
            const info = { chapters, primaryChapterId: primary.id, primaryViewId: primary.viewId, searchChapterIds: searchChapterIds.length ? searchChapterIds : [ ...DRUG_STRUCTURE_DEFAULTS.searchChapterIds ] };
            this.setCached(cacheKey, info);
            return info;
        } catch (error) {
            logger.warn("DrugReferenceAdapter: structure resolve failed, using defaults", error, "DrugReferenceAdapter");
            return { chapters: [], primaryChapterId: DRUG_STRUCTURE_DEFAULTS.primaryChapterId, primaryViewId: DRUG_STRUCTURE_DEFAULTS.primaryViewId, searchChapterIds: [ ...DRUG_STRUCTURE_DEFAULTS.searchChapterIds ] };
        }
    }
    async getMetadata(resource) {
        try {
            const db = await engineLoad(resource.path), docResult = await engineQuery(db, "SELECT COUNT(*) FROM document"), totalRecords = docResult[0]?.values[0]?.[0] || 0, chapterResult = await engineQuery(db, "SELECT COUNT(*) FROM chapter"), totalChapters = chapterResult[0]?.values[0]?.[0] || 0, mediaResult = await engineQuery(db, `SELECT COUNT(*) FROM media WHERE ${imageFilenameSql()}`), hasImages = (mediaResult[0]?.values[0]?.[0] || 0) > 0;
            return {
                id: resource.id,
                name: resource.name,
                type: resource.type,
                platform: resource.platform,
                totalRecords,
                totalChapters,
                hasImages,
                isLoaded: !0
            };
        } catch (error) {
            throw logger.error("DrugReferenceAdapter: Failed to get metadata", error, "DrugReferenceAdapter"), 
            error;
        }
    }
    async getChapters(resource) {
        const cacheKey = this.cacheKey(resource.id, "chapters"), cached = this.getCached(cacheKey);
        if (cached) return cached;
        try {
            const db = await engineLoad(resource.path), result = await engineQuery(db, "\n        SELECT c.id, c.title, c.view_id,\n               (SELECT COUNT(*) FROM document d WHERE d.chapter_id = c.id) as doc_count\n        FROM chapter c\n        ORDER BY c.id\n      ");
            if (!result.length || !result[0].values.length) return [];
            const chapters = result[0].values.map(row => ({
                id: row[0],
                title: row[1],
                viewId: row[2],
                documentCount: row[3]
            }));
            return this.setCached(cacheKey, chapters), chapters;
        } catch (error) {
            return logger.error("DrugReferenceAdapter: Failed to get chapters", error, "DrugReferenceAdapter"), 
            [];
        }
    }
    async getDrugsByLetter(resource, letter, chapterId = null) {
        if (chapterId == null || chapterId === DRUG_STRUCTURE_DEFAULTS.primaryChapterId) chapterId = (await this._resolveDrugStructure(resource)).primaryChapterId;
        const cacheKey = this.cacheKey(resource.id, "drugs-letter", letter, chapterId), cached = this.getCached(cacheKey);
        if (cached) return cached;
        try {
            const db = await engineLoad(resource.path);
            let query, params;
            "#" === letter ? (query = "\n          SELECT id, globalid, title, chapter_id\n          FROM document\n          WHERE chapter_id = ?\n            AND title NOT GLOB '[A-Za-z]*'\n          ORDER BY title COLLATE NOCASE\n        ", 
            params = [ chapterId ]) : (query = "\n          SELECT id, globalid, title, chapter_id\n          FROM document\n          WHERE chapter_id = ?\n            AND (title LIKE ? OR title LIKE ?)\n          ORDER BY title COLLATE NOCASE\n        ", 
            params = [ chapterId, `${letter.toUpperCase()}%`, `${letter.toLowerCase()}%` ]);
            const result = await engineQuery(db, query, params);
            if (!result.length || !result[0].values.length) return [];
            const drugs = result[0].values.map(row => ({
                id: row[0],
                globalId: row[1],
                title: row[2],
                chapterId: row[3]
            }));
            return this.setCached(cacheKey, drugs), drugs;
        } catch (error) {
            return logger.error("DrugReferenceAdapter: Failed to get drugs by letter", error, "DrugReferenceAdapter"), 
            [];
        }
    }
    async getViewFieldMap(resource, viewId = null) {
        if (viewId == null) viewId = (await this._resolveDrugStructure(resource)).primaryViewId;
        const ck = `${resource?.id || ""}:${viewId}`;
        if (cachedViewFieldMaps.has(ck)) return cachedViewFieldMaps.get(ck);
        try {
            const db = await engineLoad(resource.path), result = await engineQuery(db, "\n        SELECT fieldtype_id, label, sequence\n        FROM viewfield\n        WHERE view_id = ?\n        ORDER BY sequence\n      ", [viewId]), fieldMap = new Map;
            if (result.length && result[0].values.length) for (const row of result[0].values) {
                const fieldId = String(row[0]);
                fieldMap.set(fieldId, {
                    divId: fieldId,
                    label: row[1],
                    sequence: row[2]
                });
            }
            cachedViewFieldMaps.set(ck, fieldMap);
            return fieldMap;
        } catch (error) {
            return logger.error("DrugReferenceAdapter: Failed to get viewfield map", error, "DrugReferenceAdapter"), 
            new Map;
        }
    }
    async getDrugDetail(resource, documentId) {
        try {
            const db = await engineLoad(resource.path), docResult = await engineQuery(db, "\n        SELECT d.id, d.globalid, d.title, d.chapter_id, c.title as chapter_name\n        FROM document d\n        JOIN chapter c ON d.chapter_id = c.id\n        WHERE d.id = ?\n        LIMIT 1\n      ", [ documentId ]);
            if (!docResult.length || !docResult[0].values.length) return logger.warn("DrugReferenceAdapter: Document not found", { documentId }), null;
            const docRow = docResult[0].values[0];

            const toStr = v => {
                if (v instanceof Uint8Array || v instanceof ArrayBuffer) return (new TextDecoder).decode(v instanceof ArrayBuffer ? new Uint8Array(v) : v);
                return "string" == typeof v ? v : String(v ?? "");
            };
            const rewriteImgs = html => (html || "").replace(/src=["'](?:\.\/)?img\/([^"']+)["']/gi, 'src="drug-img:$1"');
            const labelize = t => String(t || "").replace(/[-_]/g, " ").replace(/list$/i, "").replace(/\b\w/g, c => c.toUpperCase()).trim() || t;
            const parseSections = rawHtml => {
                if (!rawHtml || 0 === rawHtml.trim().length) return [];
                const divRegex = /<div\s+(?:class="[^"]*"\s+id="([a-zA-Z0-9_-]+)"|id="([a-zA-Z0-9_-]+)"\s+class="[^"]*")[^>]*>/gi, divMatches = [];
                let match;
                for (;null !== (match = divRegex.exec(rawHtml)); ) { const divId = match[1] || match[2]; divId && divMatches.push({ divId, position: match.index }); }
                if (0 === divMatches.length) return [{ divId: "content", rawHtml }];
                const parsedSections = [];
                for (let i = 0; i < divMatches.length; i++) {
                    const startPos = divMatches[i].position, endPos = i + 1 < divMatches.length ? divMatches[i + 1].position : rawHtml.length, sectionHtml = rawHtml.substring(startPos, endPos).trim();
                    sectionHtml.length > 0 && parsedSections.push({ divId: divMatches[i].divId, rawHtml: sectionHtml });
                }
                return parsedSections;
            };

            // Fetch all fields: the drug reference assembles the whole monograph in fieldtype_id=14;
            // other drug-reference products (e.g. PDH/43_pdh_f) store each section as a separate field row.
            const fieldsResult = await engineQuery(db, "\n        SELECT id, fieldtype_id, content\n        FROM field\n        WHERE document_id = ?\n        ORDER BY fieldtype_id\n      ", [ documentId ]);
            if (!fieldsResult.length || !fieldsResult[0].values.length) return logger.warn("DrugReferenceAdapter: No content found for document", { documentId }), null;
            const fields = fieldsResult[0].values.map(r => ({ id: r[0], fieldtypeId: r[1], content: toStr(r[2]) })).filter(f => f.content && f.content.trim());

            const ft14 = fields.find(f => f.fieldtypeId === 14 || f.fieldtypeId === "14");
            const assembled = ft14 && ft14.content.length > 2000 && parseSections(ft14.content).length > 1;

            let formattedSections;
            if (assembled) {
                formattedSections = parseSections(ft14.content).map(section => ({
                    divId: section.divId,
                    label: FIELD_LABELS[section.divId] || labelize(section.divId),
                    htmlContent: rewriteImgs(section.rawHtml),
                    sequence: FIELD_SEQUENCE[section.divId] ?? 999
                })).sort((a, b) => a.sequence - b.sequence);
            } else {
                const viewFieldMap = await this.getViewFieldMap(resource);
                formattedSections = fields.map(f => {
                    const first = parseSections(f.content)[0];
                    const divId = first && first.divId && first.divId !== "content" ? first.divId : String(f.fieldtypeId);
                    const rawHtml = (first && first.divId && first.divId !== "content") ? f.content : f.content;
                    const vf = viewFieldMap.get(String(f.fieldtypeId));
                    return {
                        divId,
                        label: (vf && vf.label) || FIELD_LABELS[divId] || labelize(divId),
                        htmlContent: rewriteImgs(rawHtml),
                        sequence: (vf && vf.sequence != null) ? vf.sequence : (FIELD_SEQUENCE[divId] ?? 999)
                    };
                }).sort((a, b) => a.sequence - b.sequence);
            }

            const pro = formattedSections.find(s => "pro" === s.divId);
            const pronunciation = pro ? pro.htmlContent.replace(/<[^>]+>/g, "").trim() || void 0 : void 0;
            const globalId = docRow[1], hasAudio = await this.checkAudioExists(resource, globalId);
            return {
                documentId: docRow[0],
                globalId,
                title: docRow[2],
                chapterId: docRow[3],
                chapterName: docRow[4],
                sections: formattedSections,
                hasAudio,
                pronunciation
            };
        } catch (error) {
            return logger.error("DrugReferenceAdapter: Failed to get drug detail", error, "DrugReferenceAdapter"), 
            null;
        }
    }
    async searchPage(resource, query, { limit = DRUG_SEARCH_PAGE_SIZE, offset = 0 } = {}) {
        if (!query || query.trim().length < 2) return [];
        try {
            const db = await engineLoad(resource.path);
            const info = await this._resolveDrugStructure(resource);
            const chIds = info.searchChapterIds && info.searchChapterIds.length ? info.searchChapterIds : [ ...DRUG_STRUCTURE_DEFAULTS.searchChapterIds ];
            const { sql, params } = buildSearchQuery({ chapterIds: chIds, query, limit, offset });
            const result = await engineQuery(db, sql, params);
            if (!result.length || !result[0].values.length) return [];
            return result[0].values.map(row => ({
                id: row[0],
                title: row[1],
                snippet: "Chapter: " + chapterLabel(info.chapters, row[2]),
                type: "document",
                relevance: 1
            }));
        } catch (error) {
            return logger.error("DrugReferenceAdapter: Search page failed", error, "DrugReferenceAdapter"), [];
        }
    }
    async countSearch(resource, query) {
        if (!query || query.trim().length < 2) return 0;
        try {
            const db = await engineLoad(resource.path);
            const info = await this._resolveDrugStructure(resource);
            const chIds = info.searchChapterIds && info.searchChapterIds.length ? info.searchChapterIds : [ ...DRUG_STRUCTURE_DEFAULTS.searchChapterIds ];
            const { sql, params } = buildSearchCountQuery({ chapterIds: chIds, query });
            const result = await engineQuery(db, sql, params);
            return result[0]?.values[0]?.[0] || 0;
        } catch (error) {
            return logger.error("DrugReferenceAdapter: Search count failed", error, "DrugReferenceAdapter"), 0;
        }
    }
    async search(resource, query, limit = 50) {
        if (!query || query.trim().length < 2) return [];
        const cacheKey = this.cacheKey(resource.id, "search", query, limit), cached = this.getCached(cacheKey);
        if (cached) return cached;
        const searchResults = await this.searchPage(resource, query, { limit, offset: 0 });
        return searchResults.length ? (this.setCached(cacheKey, searchResults), searchResults) : [];
    }
    async checkAudioExists(resource, globalId) {
        try {
            const db = await engineLoad(resource.path), filename = `${globalId}.mp3`, result = await engineQuery(db, "\n        SELECT 1 FROM media WHERE filename = ? LIMIT 1\n      ", [ filename ]);
            return result.length > 0 && result[0].values.length > 0;
        } catch {
            return !1;
        }
    }
    async getMediaBlob(resource, filename) {
        try {
            const db = await engineLoad(resource.path), result = await engineQuery(db, "\n        SELECT data FROM media WHERE filename = ? LIMIT 1\n      ", [ filename ]);
            if (!result.length || !result[0].values.length) return logger.warn(`DrugReferenceAdapter: getMediaBlob: no rows for ${filename}`, null, "DrugReferenceAdapter"), 
            null;
            const data = result[0].values[0][0];
            if (data instanceof Uint8Array) return data;
            if (data instanceof ArrayBuffer) return new Uint8Array(data);
            if (Array.isArray(data)) return new Uint8Array(data);
            if ("string" == typeof data && data.length > 0) try {
                return base64ToBytes(data);
            } catch (error) {
                return logger.error("DrugReferenceAdapter: getMediaBlob: base64 decode failed", error, "DrugReferenceAdapter"), null;
            }
            if (data && "object" == typeof data && "data" in data) {
                const dataArr = data.data;
                if (Array.isArray(dataArr)) return new Uint8Array(dataArr);
            }
            return logger.warn("DrugReferenceAdapter: getMediaBlob: unhandled data type, returning null", null, "DrugReferenceAdapter"), 
            null;
        } catch (error) {
            return logger.error("DrugReferenceAdapter: Failed to load media", error, "DrugReferenceAdapter"), 
            null;
        }
    }
    async getAllDrugs(resource, chapterId = null) {
        if (chapterId == null || chapterId === DRUG_STRUCTURE_DEFAULTS.primaryChapterId) chapterId = (await this._resolveDrugStructure(resource)).primaryChapterId;
        const cacheKey = this.cacheKey(resource.id, "all-drugs", chapterId), cached = this.getCached(cacheKey);
        if (cached) return cached;
        try {
            const db = await engineLoad(resource.path), result = await engineQuery(db, "\n        SELECT id, globalid, title, chapter_id\n        FROM document\n        WHERE chapter_id = ?\n        ORDER BY title COLLATE NOCASE\n      ", [ chapterId ]);
            if (!result.length || !result[0].values.length) return [];
            const drugs = result[0].values.map(row => ({
                id: row[0],
                globalId: row[1],
                title: row[2],
                chapterId: row[3]
            }));
            return this.setCached(cacheKey, drugs), drugs;
        } catch (error) {
            return logger.error("DrugReferenceAdapter: Failed to get all drugs", error, "DrugReferenceAdapter"), 
            [];
        }
    }
}

export { DrugReferenceAdapter };
