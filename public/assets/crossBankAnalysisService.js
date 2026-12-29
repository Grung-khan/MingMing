// ----------------------------------------------------------------
// crossBankAnalysisService.js — Cross-bank analytics
// ----------------------------------------------------------------
// Analyzes and compares question bank performance across multiple banks.
// Computes EPC scores, pass probability, subject breakdowns, and exam-type
// detection for unified analytics.
//
// Exam type is declared data first: a resource manifest's `tags` (exam/board
// tags are first-class there) decide Step 1 / Step 2. Only a resource without a
// manifest falls back to recognizing the exam name in the bank id/name — that
// is the legacy pre-manifest path, not a publisher identity check.
//
// Exports: a (thetaToScore), b (computePassProbability), c (computeEPC),
//          d (detectExamType), e, f, g, h, i, j, k, l, m, n, o, p, q,
//          r (CrossBankAnalysisModule), s (isQBankForAnalysis)
// Imports: index.js (logger, questionBankProgressService, databaseService),
//          qbankSessionService.js (parseExamScope, EPC helpers)
// Used by: qbank.js
// ----------------------------------------------------------------

import { questionBankProgressService as questionBankProgressService, unifiedDatabaseService as databaseService } from "./index.js";
import { logger as logger } from "./logger.js";

import { parseExamScope, getLatestEpc, saveSessionEpcImpact } from "./qbankSessionService.js";
import { PLATFORM, normalizePlatform } from "./platform-keys.js";

const EXAM_DISPLAY_NAMES = {
    usmle: "USMLE",
    study: "Study",
    exam: "Exam",
    qbank: "QBank",
    ck: "CK",
    plab: "PLAB",
    ukmla: "UKMLA",
    demo: "Demo"
}, STEP1_REGEX = /\bstep[\s_-]*1\b/i, STEP2_REGEX = /\bstep[\s_-]*2\b/i, CBSSA_REGEX = /\b(cbssa|comprehensive basic science|basic science self[\s_-]*assessment|basic[\s_-]*science)\b/i, CCSSA_REGEX = /\b(ccssa|comprehensive clinical science|clinical science self[\s_-]*assessment|clinical[\s_-]*science)\b/i, EXAM_FORM_REGEX = /\b(?:nbme|exam)\w*[\s_-]*(?:form[\s_-]*)?(\d+)\b/i, STEP1_FORMS = new Set([ 25, 26, 27, 28, 29, 30, 31, 32, 33 ]), STEP2_FORMS = new Set([ 9, 10, 11, 12, 13, 14, 15, 16 ]), NON_QBANK_REGEX = /\b(flashcards?|library|article|reader|video|lecture|anki)\b/i;

function normalizeBankId(value) {
    return null == value ? "" : String(value).replace(/^local:/i, "").trim().toLowerCase();
}

function buildSearchText(resource) {
    return [ resource.bankId, resource.bankName, resource.dbPath, resource.platform ].map(normalizeBankId).filter(Boolean).join(" ");
}

/** Exam/board tags the resource declares about itself (manifest first). */
function declaredExamTags(resource) {
    if (!resource) return "";
    const mf = resource.manifest && "object" == typeof resource.manifest ? resource.manifest : null;
    const declared = mf && Array.isArray(mf.tags) ? mf.tags : [];
    const local = Array.isArray(resource.tags) ? resource.tags : [];
    return [ ...declared, ...local ].map(normalizeBankId).filter(Boolean).join(" ");
}

function matchesExamPattern(resource, pattern) {
    const identifiers = function(r) {
        return [ r.bankId, r.bankName, r.dbPath ].map(normalizeBankId).filter(Boolean);
    }(resource);
    return 0 !== identifiers.length && !!identifiers.some(id => pattern.test(id)) && !identifiers.some(id => NON_QBANK_REGEX.test(id));
}

function matchesPlatformPattern(resource, pattern) {
    const searchText = buildSearchText(resource);
    return !!searchText && !!pattern.test(searchText) && !NON_QBANK_REGEX.test(searchText);
}

function isStep1Bank(resource) {
    return matchesExamPattern(resource, STEP1_REGEX);
}

function isStep2Bank(resource) {
    return matchesExamPattern(resource, STEP2_REGEX);
}

function detectExamType(resource) {
    // Declared exam tags win (manifest.tags is the canonical place for them).
    const declared = declaredExamTags(resource);
    if (declared) {
        if (STEP1_REGEX.test(declared) || CBSSA_REGEX.test(declared)) return "step1";
        if (STEP2_REGEX.test(declared) || CCSSA_REGEX.test(declared)) return "step2";
    }
    if (isStep1Bank(resource) || matchesPlatformPattern(resource, CBSSA_REGEX)) return "step1";
    if (isStep2Bank(resource) || matchesPlatformPattern(resource, CCSSA_REGEX)) return "step2";
    const searchText = buildSearchText(resource);
    if (searchText && (searchText.includes("nbme") || normalizePlatform(resource.platform) === PLATFORM.EXAM_QBANK)) {
        const formMatch = EXAM_FORM_REGEX.exec(searchText);
        if (formMatch) {
            const formNumber = parseInt(formMatch[1], 10);
            if (STEP1_FORMS.has(formNumber)) return "step1";
            if (STEP2_FORMS.has(formNumber)) return "step2";
        }
    }
    return null;
}

function isQBankForAnalysis(resource) {
    return null !== detectExamType(resource);
}

function formatBankName(value, opts) {
    const verbatim = opts?.verbatim === true;
    if (null == value) return "Question Bank";
    const trimmed = String(value).replace(/^local:/i, "").trim();
    if (!trimmed) return "Question Bank";
    if (verbatim) return trimmed;
    const words = trimmed.replace(/[_-]+/g, " ").replace(/\bstep\s*(\d)\b/gi, "Step $1").split(/\s+/).filter(Boolean);
    return 0 === words.length ? "Question Bank" : words.map(word => {
        const lower = word.toLowerCase();
        return EXAM_DISPLAY_NAMES[lower] ? EXAM_DISPLAY_NAMES[lower] : /^step\d+$/i.test(word) ? word.replace(/^step(\d+)$/i, "Step $1") : /^[ivx]+$/i.test(word) ? word.toUpperCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    }).join(" ");
}

const SYSTEM_KEYWORDS_STEP1 = {
    "Biostatistics & Epidemiology": [ "biostatistics", "epidemiology", "statistics", "study design", "clinical trial", "evidence-based", "screening", "prevalence", "incidence" ],
    "Communication & Social Science": [ "communication", "social science", "ethics", "patient-physician", "health care delivery", "health policy", "informed consent", "cultural competency" ],
    "Cardiovascular System": [ "cardiovascular", "cardiac", "heart", "vascular", "cardiology", "hypertension", "atherosclerosis" ],
    "Gastrointestinal System": [ "gastrointestinal", "gi", "liver", "hepatic", "pancreas", "gastroenterology", "digestive", "intestinal", "esophageal", "biliary", "nutrition" ],
    "Reproductive & Endocrine Systems": [ "reproductive", "reproduction", "endocrine", "obstetrics", "gynecology", "pregnancy", "fertility", "thyroid", "adrenal", "pituitary", "diabetes", "gonadal" ],
    "Respiratory and Renal/Urinary Systems": [ "respiratory", "pulmonary", "renal", "urinary", "kidney", "lung", "nephrology", "urology" ],
    "Behavioral Health & Nervous Systems/Special Senses": [ "nervous", "neuro", "psychiatry", "behavioral", "psychology", "ophthalmology", "otolaryngology", "ear", "eye", "special senses", "brain", "spinal" ],
    "Blood & Lymphoreticular/Immune Systems": [ "blood", "hematology", "lymph", "immune", "immunology", "hematopoietic", "coagulation", "anemia", "leukemia", "lymphoma" ],
    "Musculoskeletal, Skin & Subcutaneous Tissue": [ "musculoskeletal", "skin", "dermatology", "orthopedic", "bone", "joint", "connective tissue", "rheumatology", "subcutaneous" ],
    "Human Development & Aging": [ "human development", "aging", "well-patient", "growth", "developmental", "pediatric development", "geriatric", "neonatal" ],
    "Multisystem Processes & Disorders": [ "multisystem", "general principles", "general", "poisoning", "environmental" ]
};

// ROADMAP §P2c item 9: the keyword tables below are static, and a qbank
// pool repeats the same handful of system/discipline/subject strings
// thousands of times (qbank-step2-2025: 138 distinct values across
// 4 089 questions — ~1.8 M substring scans per session setup before this).
// Each classifier is memoized per distinct input; the output is whatever
// the tables would have returned, first call included.
function memoizeClassifier(fn) {
    const cache = new Map();
    return (arg) => {
        if (!arg) return fn(arg);
        const cached = cache.get(arg);
        if (cached !== undefined) return cached;
        const result = fn(arg);
        cache.set(arg, result);
        return result;
    };
}

function classifySystemStep1Impl(system) {
    if (!system) return "Multisystem Processes & Disorders";
    const lower = system.toLowerCase();
    for (const [category, keywords] of Object.entries(SYSTEM_KEYWORDS_STEP1)) if (keywords.some(kw => lower.includes(kw))) return category;
    return "Multisystem Processes & Disorders";
}
const classifySystemStep1 = memoizeClassifier(classifySystemStep1Impl);

const SYSTEM_KEYWORDS_STEP2 = {
    "Cardiovascular System": [ "cardiovascular", "cardiac", "heart", "coronary", "cardiology", "hypertension", "arrhythmia", "valvular", "aortic", "peripheral artery", "myopericardial", "syncope" ],
    "Respiratory & Pulmonary": [ "pulmonary", "respiratory", "critical care", "lung disease", "obstructive and restrictive", "pulmonary infection", "pulmonary vascular", "mediastinal" ],
    "Gastrointestinal & Nutrition": [ "gastrointestinal", "gastroesophageal", "intestinal", "colorectal", "hepatic", "biliary", "pancreatic disorder", "nutrition", "gi tract", "liver" ],
    "Renal & Urinary Systems": [ "renal", "urinary", "kidney", "nephro", "electrolyte", "acid-base", "nephrolithiasis", "hematuria", "urinary incontinence", "urinary tract obstruction", "glomerular", "renal and male reproductive" ],
    "Endocrine, Diabetes & Metabolism": [ "endocrine", "diabetes", "thyroid", "adrenal", "pituitary", "metabolism", "metaboli", "parathyroid", "reproductive endocrinology", "endocrine tumor" ],
    "Nervous System & Special Senses": [ "nervous system", "neurology", "neuro", "cerebrovascular", "seizure", "epilepsy", "headache", "dementia", "demyelinating", "spinal cord", "peripheral nerve", "ophthalmology", "disorders of the eye", "ear, nose & throat", "ear, nose", "ent)", "special senses", "hydrocephalus", "traumatic brain", "sleep disorder" ],
    "Musculoskeletal, Skin & Connective Tissue": [ "rheumatology", "orthopedic", "dermatology", "skin", "subcutaneous", "musculoskeletal", "bone", "joint", "arthritis", "spondyloarthropath", "connective tissue", "vasculitid", "sports", "inflammatory dermat", "epidermal", "back pain", "soft tissue injur" ],
    "Hematology & Oncology": [ "hematology", "oncology", "blood cell disorder", "red blood cell", "white blood cell", "hemostasis", "thrombosis", "platelet", "plasma cell", "transfusion", "lymphoreticular", "blood & lymph" ],
    "Reproductive System & Pregnancy": [ "reproductive", "pregnancy", "childbirth", "puerperium", "obstetric", "gynecol", "breast", "contraception", "menstrual", "genital tract", "genitourinary tract infection" ],
    "Infectious Diseases": [ "infectious disease", "bacterial infection", "viral infection", "fungal infection", "parasitic", "helminthic", "hiv and sexually", "sexually transmitted", "antimicrobial", "infection control" ],
    "Psychiatric & Behavioral": [ "psychiatric", "behavioral health", "behavioral & substance", "anxiety", "mood disorder", "psychotic", "substance use", "eating disorder", "personality", "somatoform", "neurodevelopmental", "neurocognitive", "psychiatry" ],
    "Biostatistics & Epidemiology": [ "biostatistics", "epidemiology", "study design", "probability and principles", "measures and distribution" ],
    "Social Sciences, Ethics & Patient Safety": [ "social science", "ethics", "legal", "patient safety", "communication and interpersonal", "healthcare policy", "quality improvement", "jurisprudence", "system based-practice", "health economics" ],
    "Multisystem & General Principles": [ "general principles", "multisystem", "miscellaneous (multisystem)", "poisoning", "environmental", "toxicology", "allergy & immunology", "immune deficien", "anaphylaxis", "transplant medicine", "immune system" ]
};

function classifySystemStep2Impl(system) {
    if (!system) return "Multisystem & General Principles";
    const lower = system.toLowerCase();
    for (const [category, keywords] of Object.entries(SYSTEM_KEYWORDS_STEP2)) if (keywords.some(kw => lower.includes(kw))) return category;
    return "Multisystem & General Principles";
}
const classifySystemStep2 = memoizeClassifier(classifySystemStep2Impl);

const DISCIPLINE_KEYWORDS = {
    "Family Medicine": [ "family medicine", "primary care", "general practice" ],
    "Emergency Medicine": [ "emergency medicine", "emergency", "urgent care", "acute care" ],
    "Preventive Medicine": [ "preventive medicine", "occupational medicine", "public health", "community medicine", "epidemiology", "biostatistics", "screening", "health economics", "ethics", "legal", "communication", "professionalism", "patient safety", "systems-based practice", "health maintenance", "disease prevention", "surveillance", "pmch" ],
    Neurology: [ "neurology", "neurologic", "nervous system", "special senses" ],
    Dermatology: [ "dermatology", "dermatologic", "skin and subcutaneous" ],
    "Obstetrics & Gynecology": [ "obstetrics", "gynecology", "ob/gyn", "ob-gyn", "obgyn", "female reproductive", "pregnancy", "childbirth", "puerperium" ],
    Pediatrics: [ "pediatrics", "paediatrics", "neonatology" ],
    Psychiatry: [ "psychiatry", "psychotherapy", "behavioral science", "behavioral health", "child and adolescent psychiatry" ],
    Surgery: [ "surgery", "surgical", "anesthesiology", "orthopedics", "urology", "proctology", "radiology", "trauma surgery" ],
    "Internal Medicine": [ "internal medicine", "medicine", "cardiology", "gastroenterology", "endocrinology", "pulmonology", "nephrology", "hematology", "rheumatology", "infectious disease", "critical care", "geriatrics", "aging", "oncology", "clinical pharmacology", "clinical pathology", "allergy and immunology", "palliative medicine", "pain medicine" ]
};

function classifyDisciplineImpl(discipline) {
    if (!discipline) return "Internal Medicine";
    const lower = discipline.toLowerCase();
    for (const [category, keywords] of Object.entries(DISCIPLINE_KEYWORDS)) if (keywords.some(kw => lower.includes(kw))) return category;
    return "Internal Medicine";
}
const classifyDiscipline = memoizeClassifier(classifyDisciplineImpl);

const SUBJECT_KEYWORDS = {
    Pathology: [ "pathology", "pathophysiology", "disease process", "laboratory medicine" ],
    Physiology: [ "physiology", "physiologic", "normal function", "cardiology", "nephrology", "pulmonology", "gastroenterology", "neurology", "hematology", "endocrinology", "gynecolog", "obstetric", "neonatology", "critical care" ],
    "Gross Anatomy & Embryology": [ "anatomy", "embryology", "anatomic", "histology and anatomy" ],
    Microbiology: [ "microbiology", "bacteriology", "virology", "parasitology", "mycology", "infectious" ],
    Pharmacology: [ "pharmacology", "drug", "pharmacodynamic", "pharmacokinetic", "anesthesiology" ],
    "Behavioral Sciences": [ "behavioral", "psychiatry", "psychology", "biostatistics", "epidemiology", "ethics", "communication", "family medicine", "geriatric", "aging", "public health", "social science", "quantitative" ],
    "Biochemistry & Nutrition": [ "biochemistry", "nutrition", "metabolic", "metabolism" ],
    "Histology & Cell Biology": [ "histology", "cell biology", "cellular", "molecular biology" ],
    Immunology: [ "immunology", "immune response", "hypersensitivity", "autoimmune", "rheumatology" ],
    Genetics: [ "genetics", "genetic", "genomic", "chromosomal", "inheritance" ]
};

function classifySubjectImpl(subject) {
    if (!subject) return "Pathology";
    const lower = subject.toLowerCase();
    for (const [category, keywords] of Object.entries(SUBJECT_KEYWORDS)) if (keywords.some(kw => lower.includes(kw))) return category;
    const capitalized = subject.charAt(0).toUpperCase() + subject.slice(1).toLowerCase();
    return Object.keys(SUBJECT_KEYWORDS).includes(capitalized) ? capitalized : "Pathology";
}
const classifySubject = memoizeClassifier(classifySubjectImpl);

function aggregateByCategory(items, classifier) {
    const buckets = {};
    for (const item of items) {
        const category = classifier(item);
        buckets[category] || (buckets[category] = {
            total: 0,
            correct: 0
        }), buckets[category].total++, !0 === item.isCorrect && buckets[category].correct++;
    }
    return Object.entries(buckets).map(([category, {total, correct}]) => ({
        category,
        total,
        correct,
        percentage: total > 0 ? Math.round(correct / total * 100) : 0
    })).sort((a, b) => b.total - a.total);
}

function distributeQuestionsBySystem(questions, totalNeeded, targets, classifier = classifySystemStep1) {
    const buckets = new Map, excess = [];
    for (const q of questions) {
        const system = classifier(q.system);
        targets.some(t => t.label === system) ? (buckets.has(system) || buckets.set(system, []), buckets.get(system).push(q)) : excess.push(q);
    }
    const shuffle = arr => {
        const copy = [ ...arr ];
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [copy[i], copy[j]] = [ copy[j], copy[i] ];
        }
        return copy;
    };
    for (const [system, qs] of buckets) buckets.set(system, shuffle(qs));
    const totalTargetPct = targets.reduce((sum, t) => sum + t.targetPct, 0), allocations = targets.map(t => ({
        label: t.label,
        target: Math.round(t.targetPct / totalTargetPct * totalNeeded),
        available: buckets.get(t.label)?.length ?? 0
    }));
    let assigned = allocations.reduce((sum, a) => sum + a.target, 0);
    for (;assigned < totalNeeded; ) allocations.reduce((best, a) => a.available > a.target && a.target >= (best?.target ?? 0) ? a : best).target++, 
    assigned++;
    for (;assigned > totalNeeded; ) allocations.reduce((worst, a) => a.target > worst.target ? a : worst).target--, assigned--;
    const selected = [];
    let shortfall = 0;
    for (const alloc of allocations) {
        const pool = buckets.get(alloc.label) || [], take = Math.min(alloc.target, pool.length);
        selected.push(...pool.slice(0, take)), shortfall += alloc.target - take;
    }
    if (shortfall > 0) {
        const remaining = [];
        for (const alloc of allocations) {
            const pool = buckets.get(alloc.label) || [], take = Math.min(alloc.target, pool.length);
            pool.length > take && remaining.push(...pool.slice(take));
        }
        const shuffled = shuffle([ ...remaining, ...excess ]);
        selected.push(...shuffled.slice(0, shortfall));
    }
    return shuffle(selected);
}

const DIFFICULTY_TO_BETA = {
    1: -2,
    2: -1,
    3: 0,
    4: 1,
    5: 2
}, STEP1_SUBJECT_WEIGHTS = [ {
    subject: "Biochemistry & Nutrition",
    weight: .14
}, {
    subject: "Physiology",
    weight: .13
}, {
    subject: "Pharmacology",
    weight: .13
}, {
    subject: "Pathology",
    weight: .13
}, {
    subject: "Microbiology",
    weight: .11
}, {
    subject: "Gross Anatomy & Embryology",
    weight: .13
}, {
    subject: "Behavioral Sciences",
    weight: .12
}, {
    subject: "Histology & Cell Biology",
    weight: .05
}, {
    subject: "Immunology",
    weight: .06
}, {
    subject: "Genetics",
    weight: .05
} ], STEP2_SUBJECT_WEIGHTS = [ {
    subject: "Internal Medicine",
    weight: .25
}, {
    subject: "Surgery",
    weight: .14
}, {
    subject: "Pediatrics",
    weight: .12
}, {
    subject: "Obstetrics & Gynecology",
    weight: .11
}, {
    subject: "Psychiatry",
    weight: .1
}, {
    subject: "Preventive Medicine",
    weight: .08
}, {
    subject: "Emergency Medicine",
    weight: .07
}, {
    subject: "Family Medicine",
    weight: .06
}, {
    subject: "Neurology",
    weight: .04
}, {
    subject: "Dermatology",
    weight: .03
} ], SCORE_CONVERSION = {
    step1: {
        slope: 2,
        intercept: 110,
        passingScore: 196
    },
    step2: {
        slope: 2,
        intercept: 105,
        passingScore: 218
    }
};

function logisticFunction(theta, beta) {
    return 1 / (1 + Math.exp(beta - theta));
}

function percentToLogit(percent) {
    const clamped = Math.min(Math.max(percent / 100, .01), .99);
    return -Math.log(clamped / (1 - clamped));
}

function difficultyToBeta(difficulty) {
    return DIFFICULTY_TO_BETA[Math.round(difficulty)] ?? 0;
}

function timeDecay(timestamp, now) {
    const daysSince = (now - new Date(timestamp).getTime()) / 864e5;
    return daysSince < 0 ? 1 : Math.pow(2, -daysSince / 30);
}

function estimateTheta(attempts) {
    if (0 === attempts.length) return {
        theta: 0,
        standardError: 999
    };
    const now = Date.now();
    let theta = 0;
    for (let iter = 0; iter < 50; iter++) {
        let gradient = 0, information = 0;
        for (const attempt of attempts) {
            const prob = logisticFunction(theta, attempt.beta), decay = timeDecay(attempt.timestamp, now);
            gradient += decay * ((attempt.isCorrect ? 1 : 0) - prob), information += decay * prob * (1 - prob);
        }
        if (information < 1e-10) break;
        const delta = gradient / information;
        if (theta += delta, theta = Math.max(-4, Math.min(4, theta)), Math.abs(delta) < .001) break;
    }
    let information = 0;
    for (const attempt of attempts) {
        const prob = logisticFunction(theta, attempt.beta);
        information += timeDecay(attempt.timestamp, now) * prob * (1 - prob);
    }
    return {
        theta,
        standardError: information > 0 ? 1 / Math.sqrt(information) : 999
    };
}

function computeWeightedScore(theta, questionPool, subjectWeights, examType) {
    if (0 === questionPool.length) return 0;
    if (!subjectWeights || 0 === subjectWeights.length) {
        let sum = 0;
        for (const q of questionPool) sum += logisticFunction(theta, q.beta);
        return sum / questionPool.length * 100;
    }
    const weightMap = new Map;
    for (const sw of subjectWeights) weightMap.set(sw.subject.toLowerCase(), sw.weight);
    const classifier = examType ? "step2" === examType ? classifyDiscipline : classifySubject : s => s ?? "", subjectBuckets = new Map;
    for (const q of questionPool) {
        const prob = logisticFunction(theta, q.beta), subject = classifier(q.subject), bucket = subjectBuckets.get(subject) ?? {
            sum: 0,
            count: 0
        };
        bucket.sum += prob, bucket.count++, subjectBuckets.set(subject, bucket);
    }
    let weightedSum = 0, totalWeight = 0;
    for (const [subject, {sum, count}] of subjectBuckets) {
        const avgProb = sum / count, weight = weightMap.get(subject.toLowerCase()) ?? 0;
        weight > 0 && (weightedSum += weight * avgProb, totalWeight += weight);
    }
    if (0 === totalWeight) {
        let sum = 0;
        for (const q of questionPool) sum += logisticFunction(theta, q.beta);
        return sum / questionPool.length * 100;
    }
    return weightedSum / totalWeight * 100;
}

function computeEPC(attempts, questionPool, examType) {
    const isUnlocked = attempts.length >= 40, {theta, standardError} = estimateTheta(attempts), subjectWeights = function(type) {
        return "step1" === type ? STEP1_SUBJECT_WEIGHTS : STEP2_SUBJECT_WEIGHTS;
    }(examType), epc = computeWeightedScore(theta, questionPool, subjectWeights, examType);
    return {
        epc: Math.round(100 * epc) / 100,
        theta: Math.round(1e3 * theta) / 1e3,
        standardError: Math.round(1e3 * standardError) / 1e3,
        questionsAnswered: attempts.length,
        isUnlocked
    };
}

function thetaToScore(theta, standardError, examType) {
    const {slope, intercept, passingScore} = SCORE_CONVERSION[examType], rawScore = Math.round(slope * theta + intercept), margin = Math.max(25 * standardError, 1), rangeLow = Math.round(slope * (theta - standardError) + intercept), rangeHigh = Math.round(slope * (theta + standardError) + intercept);
    return {
        score: Math.max(1, rawScore),
        rangeLow: Math.max(1, rangeLow),
        rangeHigh: Math.max(1, rangeHigh)
    };
}

function computePassProbability(theta, standardError, examType) {
    const {slope, intercept, passingScore} = SCORE_CONVERSION[examType], zScore = (theta - (passingScore - intercept) / slope) / Math.max(25 * standardError, 1), rawProb = Math.round(100 / (1 + Math.exp(-1.7 * zScore))), probability = Math.max(0, Math.min(100, rawProb));
    let color, label;
    return probability < 50 ? (color = "red", label = "Additional preparation strongly recommended") : probability <= 90 ? (color = "yellow", 
    label = "Consider further studying before the exam") : (color = "green", label = "You're very likely to pass — excellent preparation!"), 
    {
        probability,
        color,
        label
    };
}

function computeSubjectEPC(attempts, questionPool) {
    const attemptBuckets = new Map, questionBuckets = new Map;
    for (const a of attempts) {
        const subject = a.subject || "Other";
        attemptBuckets.has(subject) || attemptBuckets.set(subject, []), attemptBuckets.get(subject)?.push(a);
    }
    for (const q of questionPool) {
        const subject = q.subject || "Other";
        questionBuckets.has(subject) || questionBuckets.set(subject, []), questionBuckets.get(subject)?.push(q);
    }
    const results = [], allSubjects = new Set([ ...attemptBuckets.keys(), ...questionBuckets.keys() ]);
    for (const subject of allSubjects) {
        const subjectAttempts = attemptBuckets.get(subject) || [], subjectQuestions = questionBuckets.get(subject) || [];
        if (0 === subjectQuestions.length || 0 === subjectAttempts.length) continue;
        const {theta} = estimateTheta(subjectAttempts), epc = computeWeightedScore(theta, subjectQuestions);
        results.push({
            subject,
            epc: Math.round(100 * epc) / 100,
            questionsAnswered: subjectAttempts.length,
            totalQuestions: subjectQuestions.length,
            theta
        });
    }
    return results.sort((a, b) => b.questionsAnswered - a.questionsAnswered);
}

function buildAttemptSequence(progressData, questionMeta) {
    const attempts = [];
    for (const [questionId, data] of Object.entries(progressData)) {
        const history = data.answerHistory;
        if (!history || 0 === history.length) continue;
        const lastAttempt = history[history.length - 1], meta = questionMeta.get(questionId) ?? {
            beta: 0
        };
        attempts.push({
            questionId,
            isCorrect: lastAttempt.isCorrect,
            timestamp: lastAttempt.timestamp,
            beta: meta.beta,
            subject: meta.subject,
            system: meta.system
        });
    }
    return attempts;
}

const MIN_QUESTIONS_CONFIG = {
    MIN_QUESTIONS: 40
}, SERVICE_TAG = "crossBankAnalysisService";

function normalizeId(value) {
    return null == value ? "" : String(value).replace(/^local:/i, "").trim().toLowerCase();
}

function expandBankIdVariants(bankId) {
    const trimmed = String(bankId).trim();
    if (!trimmed) return [];
    const withoutPrefix = trimmed.replace(/^local:/i, "");
    return Array.from(new Set([ trimmed, withoutPrefix, `local:${withoutPrefix}` ]));
}

function loadProgressForBanks(bankIds) {
    try {
        // ROADMAP §P2c item 3: the parsed store, no stringify → parse round trip.
        const exported = questionBankProgressService.exportProgressParsed(), idSet = new Set(bankIds.map(normalizeId).filter(Boolean));
        return Object.entries(exported.banks ?? {}).filter(([id]) => idSet.has(normalizeId(id))).map(([id, progress]) => ({
            bankId: id,
            progress
        }));
    } catch (error) {
        return logger.error("Failed to parse progress for per-bank analysis", error, SERVICE_TAG), [];
    }
}

function buildQuestionPool(questions) {
    const pool = [], meta = new Map;
    for (const q of questions) {
        let beta;
        beta = null != q.answer_percent && q.answer_percent > 0 && q.answer_percent < 100 ? percentToLogit(q.answer_percent) : null != q.difficulty && q.difficulty >= 1 && q.difficulty <= 5 ? difficultyToBeta(q.difficulty) : 0;
        const entry = {
            questionId: q.question_id,
            beta,
            subject: q.discipline,
            system: q.system
        };
        pool.push(entry), meta.set(q.question_id, {
            beta,
            subject: q.discipline,
            system: q.system
        });
    }
    return {
        pool,
        meta
    };
}

async function triggerEPCRecalculation(bankId, bankName, platform, sessionId) {
    try {
        const allVariants = Array.from(new Set([ ...expandBankIdVariants(bankId), ...platform ? [ `${platform.toLowerCase()}_${String(bankId).replace(/^local:/i, "").trim()}`, `local:${platform.toLowerCase()}_${String(bankId).replace(/^local:/i, "").trim()}` ] : [] ])), progressEntries = loadProgressForBanks(allVariants), resolvedName = progressEntries.find(e => !e.bankId.startsWith("local:"))?.progress.bankName ?? progressEntries[0]?.progress.bankName ?? bankName, registeredConfig = (() => {
            try { return databaseService.getConfig ? databaseService.getConfig(bankId) : null; } catch (_) { return null; }
        })(), examScope = {
            bankId,
            bankName: resolvedName,
            platform,
            manifest: registeredConfig && registeredConfig.manifest,
            tags: registeredConfig && registeredConfig.manifest && registeredConfig.manifest.tags
        };
        if (!isQBankForAnalysis(examScope)) return;
        const examType = detectExamType(examScope);
        if (!examType) return;
        const scope = parseExamScope(platform, bankId, resolvedName);
        if (!scope) return;
        allVariants.push(`${scope.platform}_${scope.questionBank}`, `local:${scope.platform}_${scope.questionBank}`);
        const {pool, meta} = await async function(ids) {
            const dbId = function(ids) {
                const idSet = new Set(ids.map(normalizeId).filter(Boolean));
                for (const dbId of databaseService.getDatabaseIds()) {
                    const config = databaseService.getConfig(dbId);
                    if (idSet.has(normalizeId(dbId))) return dbId;
                    if (config && idSet.has(normalizeId(config.path))) return dbId;
                }
                return null;
            }(ids);
            if (!dbId) return buildQuestionPool([]);
            try {
                // ROADMAP §P2c item 1: the meta read is one Rust command now —
                // buildQuestionPool's input shape, no per-row HTML.
                return buildQuestionPool(await databaseService.getQuestionMeta(dbId));
            } catch (error) {
                return logger.error(`Failed to load questions from DB ${dbId}`, error, SERVICE_TAG), buildQuestionPool([]);
            }
        }(allVariants), attempts = function(ids, questionMeta) {
            const merged = {};
            for (const {progress} of loadProgressForBanks(ids)) for (const [qId, data] of Object.entries(progress.questions)) {
                const existing = merged[qId];
                if (existing) {
                    const lastTs = existing.answerHistory[existing.answerHistory.length - 1]?.timestamp ?? "";
                    (data.answerHistory[data.answerHistory.length - 1]?.timestamp ?? "") > lastTs && (merged[qId] = data);
                } else merged[qId] = data;
            }
            if (!questionMeta) {
                questionMeta = new Map;
                for (const qId of Object.keys(merged)) questionMeta.set(qId, {
                    beta: 0
                });
            }
            return buildAttemptSequence(merged, questionMeta);
        }(allVariants, meta.size > 0 ? meta : void 0);
        if (0 === attempts.length) return;
        const effectivePool = pool.length > 0 ? pool : attempts.map(a => ({
            questionId: a.questionId,
            beta: a.beta,
            subject: a.subject,
            system: a.system
        })), previousEpc = await getLatestEpc(examType, scope), result = computeEPC(attempts, effectivePool, examType);
        // saveEpcSnapshot was a no-op stub ("EPC snapshot persistence was
        // remote-only") — the call was observably identical to nothing.
        if (sessionId) {
            const prevValue = previousEpc ? Number(previousEpc.epc_value) : result.epc;
            await saveSessionEpcImpact(sessionId, examType, scope, prevValue, result.epc);
        }
        logger.info(`Per-bank EPC recalculated after session: ${result.epc.toFixed(1)}%`, {
            bankId,
            bankName: resolvedName,
            platform,
            examType,
            questionsAnswered: result.questionsAnswered,
            sessionId
        }, SERVICE_TAG);
    } catch (error) {
        logger.warn("Per-bank EPC recalculation failed (non-blocking)", {
            bankId,
            bankName,
            platform,
            sessionId,
            error
        }, SERVICE_TAG);
    }
}

const crossBankAnalysisService = {
    buildQuestionPool,
    triggerEPCRecalculation
}, CrossBankAnalysisModule = Object.freeze(Object.defineProperty({
    __proto__: null,
    buildQuestionPool,
    crossBankAnalysisService,
    triggerEPCRecalculation
}, Symbol.toStringTag, {
    value: "Module"
}));

export { thetaToScore, computePassProbability, computeEPC, detectExamType, MIN_QUESTIONS_CONFIG, computeSubjectEPC, buildQuestionPool, aggregateByCategory, classifySystemStep1, classifyDiscipline, classifySubject, distributeQuestionsBySystem, classifySystemStep2, isStep1Bank, isStep2Bank, buildAttemptSequence, formatBankName, CrossBankAnalysisModule, isQBankForAnalysis, triggerEPCRecalculation };
