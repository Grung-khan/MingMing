// src-tauri/src/qbank.rs
// Question-bank reads in Rust (ROADMAP §P2c item 1).
//
// Two commands:
//   qbank_question_meta — the analytics read. Returns
//     { question_id, answer_percent, difficulty, discipline, system } per
//     question, which is exactly what buildQuestionPool (crossBankAnalysis-
//     Service.js) consumes. The old path fetched every row's question+explanation
//     HTML across the IPC boundary just to read those aggregate fields.
//   qbank_questions — the full session read: the same SQL the renderer's
//     QuestionBankAdapter.getQuestions built (CSV first-component name
//     resolution + filter accumulators + media rewrite), with the `src=`
//     rewrite done here instead of a per-row JS regex.
//
// Both are faithful ports. The JS reader (session-services.js) stays in place
// as the fallback for a runtime whose command is missing, so the SQL and the
// adaptQuestion object shape must match it exactly:
//
// - A missing optional column is not selected; the JS normalise() then reads
//   undefined and defaults it (Number(undefined) || 0 → 0, undefined → dropped
//   from the JSON). Here the key is absent from the row map and the JSON too.
// - The questionIds branch binds the ids and applies NO other filter and NO
//   limit — same as the reader's early return.
// - The filter branch always appends LIMIT ?? 5000 OFFSET || 0 — same.
//
// One deliberate divergence, in qbank_question_meta only: no LIMIT. The meta
// read feeds a distribution over the whole bank; the JS LIMIT 5000 silently
// truncated a large bank to 5000 rows for it.

use crate::db_commands::{json_params_to_rusqlite, resolve_path_with, value_ref_to_json};
use crate::db_pool::DbPool;
use regex::Regex;
use rusqlite::{params_from_iter, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Number, Value};
use std::collections::HashMap;
use std::sync::{Arc, OnceLock};
use tauri::{command, State};

/// The select-list columns the JS reader uses, in order. Optional columns are
/// dropped when the bank's schema does not carry them.
const QB_COLUMNS: [&str; 13] = [
    "id",
    "question",
    "explanation",
    "corrAns",
    "subId",
    "sysId",
    "pplTaken",
    "corrTaken",
    "title",
    "mediaName",
    "otherMedias",
    "parentQId",
    // Set variant: 6 = locked/sequential, 2/3/5 = other multi-item variants,
    // 0/1/4 = standalone. Carried for the linked-set UI; the grouping itself
    // keys on parentQId only.
    "questionType",
];

#[derive(Debug, Deserialize)]
pub struct QbankMetaRequest {
    pub db_id: String,
}

/// getSystems' request. `subjects` is the discipline filter the two call
/// sites pass: a list of SUBJECT names whose systems are wanted.
#[derive(Debug, Deserialize)]
pub struct QbankSystemsRequest {
    pub db_id: String,
    #[serde(default)]
    pub subjects: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct QbankQuestionRequest {
    pub db_id: String,
    /// Bank name, echoed into every row's `questionBank`.
    #[serde(default)]
    pub name: String,
    /// Platform key ("qbank" | "exam-qbank" | "study-qbank" | ...), lowercased. Data
    /// only: it is echoed back on every row and never branches behaviour.
    #[serde(default)]
    pub platform: String,
    /// `path.startsWith("local:") || isLocal === true` in the renderer.
    #[serde(default)]
    pub is_local: bool,
    /// When set, relative src= in the question/explanation HTML is prefixed
    /// with this directory (`media`, `media-e`). Absent = pass through.
    /// The renderer computes it with mediaDirFor(); Rust never guesses.
    #[serde(default)]
    pub media_dir: Option<String>,
    #[serde(default)]
    pub question_ids: Vec<Value>,
    #[serde(default)]
    pub disciplines: Vec<String>,
    #[serde(default)]
    pub systems: Vec<String>,
    #[serde(default)]
    pub topics: Vec<String>,
    #[serde(default)]
    pub difficulty: Vec<i64>,
    #[serde(default)]
    pub images_only: bool,
    #[serde(default)]
    pub content_search: Option<String>,
    #[serde(default)]
    pub limit: Option<u32>,
    #[serde(default)]
    pub offset: u32,
    /// The HTML overlay the session-record builds (preview + session start)
    /// used to apply in JS after this command returned: `processQbankHtml`
    /// on question and explanation, plus the Show-Hint strip on the question
    /// when `stripHint` is set. Absent = no overlay (the render path).
    #[serde(default)]
    pub html: Option<HtmlExportOptions>,
}

/// The overlay options above. `rename_all = "camelCase"` on purpose:
/// `db-invoke.js` snake-cases only the TOP-level argument keys, so the
/// nested object arrives as `{dir, stripHint}` from the renderer.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct HtmlExportOptions {
    /// `processQbankHtml`'s dir — the db path's directory. Absent, empty
    /// or `local:*` = no rewrite (the JS condition, unchanged).
    pub dir: Option<String>,
    /// Strip the Show-Hint button + div from the QUESTION after the rewrite.
    pub strip_hint: bool,
}

/// One entry of the analytics read. The keys are snake_case on purpose — the
/// analytics build exactly this object (`question_id: String(q.id), ...`).
#[derive(Debug, Serialize)]
pub struct QbankQuestionMeta {
    pub question_id: String,
    /// Pass rate in percent, computed from pplTaken/corrTaken; 0 with no data.
    pub answer_percent: f64,
    pub difficulty: i64,
    pub discipline: Option<Value>,
    pub system: Option<Value>,
    pub topic: Option<Value>,
}

/// The full question object every session screen consumes. Keys match
/// adaptQuestion() byte for byte — the renderer consumes these objects
/// directly on the Rust path.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QbankQuestion {
    pub id: Value,
    pub platform: String,
    pub question_bank: String,
    pub question_text: String,
    pub explanation: String,
    pub discipline: Option<Value>,
    pub system: Option<Value>,
    pub topic: Option<Value>,
    pub difficulty: i64,
    pub has_image: bool,
    pub metadata: QbankQuestionMetadata,
}

/// `qbank_question_sets` request. Whole-bank read, no filters: the linked-set
/// index is a property of the bank, and the session builder needs members the
/// filters excluded.
#[derive(Debug, Deserialize)]
pub struct QbankSetsRequest {
    pub db_id: String,
}

/// One row of the linked-set index. Deliberately tiny — only the set columns
/// and the parsed item marker, never the HTML.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QbankSetRow {
    /// String like the other reads (`QbankQuestionMeta.question_id`): a bank
    /// id is an integer, but the renderer compares ids as strings.
    pub id: String,
    /// Shared context id. 0 = standalone. NOT the item 1 id: some exported
    /// banks reference a parent row that does not exist in `Questions`.
    pub parent_q_id: i64,
    /// 0/1/4 standalone, 2/3/5 multi-item, 6 locked/sequential.
    pub question_type: i64,
    /// 1-based position inside the set, parsed from an `Item N of M` or
    /// `Question N of M` marker; 0 when the bank ships no marker.
    pub item_index: i64,
}

/// Batched answer choices request — replaces the per-question IPC storm
/// in the preview/session-record flows (ROADMAP §P2c item 4b).
#[derive(Debug, Deserialize)]
pub struct QbankAnswerChoicesRequest {
    pub db_id: String,
    /// Question IDs to fetch answers for. Empty = no results.
    #[serde(default)]
    pub question_ids: Vec<Value>,
    /// Platform key ("qbank" | "exam-qbank" | "study-qbank" | ...). Data only: the media
    /// directory is computed by the renderer and passed in `media_dir`.
    #[serde(default)]
    pub platform: String,
    /// `path.startsWith("local:") || isLocal === true` in the renderer.
    #[serde(default)]
    pub is_local: bool,
    /// The bank's media directory for non-local text rewrite. Computed by
    /// the renderer (mediaDirFor()), never guessed here.
    #[serde(default)]
    pub media_dir: Option<String>,
}

/// One answer choice in the batched response. Shape matches the JS
/// getAnswerChoices return value: id, label, text, isCorrect, answerPercent.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QbankAnswerChoice {
    pub id: i64,
    pub question_id: i64,
    pub label: String,
    pub text: String,
    pub is_correct: bool,
    pub answer_percent: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QbankQuestionMetadata {
    /// Always a number — JS `Number(row.x) || 0` defaults null to 0.
    pub corr_taken: Number,
    pub ppl_taken: Number,
    pub correct_percentage: f64,
    pub media_name: Option<Value>,
    pub other_medias: Option<Value>,
    pub corr_ans: Option<Value>,
    /// JS `Number(row.parentQId) || 0` — 0 even when the column is missing.
    /// Every row of a shared-context set carries the same value; item 1 is
    /// NOT reliably the row whose id equals it (the parent row is missing on
    /// some exported banks).
    pub parent_q_id: Number,
    /// JS `Number(row.questionType) || 0`. 6 is the locked/sequential set
    /// variant ("items must be answered in sequential order"); 2/3/5 are the
    /// other multi-item variants; 0/1/4 are standalone.
    pub question_type: Number,
}

fn to_i64(v: &Value) -> Option<i64> {
    match v {
        Value::Number(n) => n.as_i64(),
        Value::String(s) => s.trim().parse::<i64>().ok(),
        _ => None,
    }
}

fn to_f64(v: Option<&Value>, default: f64) -> f64 {
    match v {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(default),
        Some(Value::String(s)) => s.trim().parse::<f64>().unwrap_or(default),
        _ => default,
    }
}

/// JS `Number(row.x) || 0`, keeping integer-ness so the JSON matches Number
/// (3, not 3.0). `null`/missing → the default.
fn js_number(v: Option<&Value>, default: i64) -> Number {
    let n = match v {
        Some(Value::Number(n)) => n.clone(),
        Some(Value::String(s)) => match s.trim().parse::<f64>() {
            Ok(f) => Number::from_f64(f).unwrap_or_else(|| Number::from(default)),
            Err(_) => Number::from(default),
        },
        _ => Number::from(default),
    };
    match n.as_i64() {
        Some(i) => Number::from(i),
        None => n,
    }
}

/// `js_number` narrowed to an i64 — the set columns are small integers and the
/// renderer's `Number(x) || 0` cannot produce anything else meaningful.
fn js_integer(v: Option<&Value>, default: i64) -> i64 {
    js_number(v, default).as_i64().unwrap_or(default)
}

/// The reader's difficulty buckets (calculateDifficulty): 1 least difficult …
/// 5 most difficult, 3 with no data.
fn calculate_difficulty(corr_taken: f64, ppl_taken: f64) -> i64 {
    if ppl_taken == 0.0 {
        return 3;
    }
    let r = corr_taken / ppl_taken * 100.0;
    if r >= 80.0 {
        1
    } else if r >= 60.0 {
        2
    } else if r >= 40.0 {
        3
    } else if r >= 25.0 {
        4
    } else {
        5
    }
}

/// JS `e.pplTaken > 0 ? e.corrTaken / e.pplTaken * 100 : 0`.
fn correct_percentage(corr_taken: f64, ppl_taken: f64) -> f64 {
    if ppl_taken > 0.0 {
        corr_taken / ppl_taken * 100.0
    } else {
        0.0
    }
}

/// The `(field = 'N' OR field LIKE 'N,%' OR field LIKE '%,N,%' OR field LIKE '%,N')`
/// condition the reader builds over resolved CSV ids. The ids are integers, so
/// string-embedding them is as safe here as the JS number cast is.
fn csv_field_condition(field: &str, ids: &[i64]) -> String {
    if ids.is_empty() {
        return "1=0".to_string();
    }
    let parts: Vec<String> = ids
        .iter()
        .map(|id| {
            format!(
                "({field} = '{id}' OR {field} LIKE '{id},%' OR {field} LIKE '%,{id},%' OR {field} LIKE '%,{id}')"
            )
        })
        .collect();
    format!("({})", parts.join(" OR "))
}

/// Subject/system name lookups keyed by the string form of the row id.
///
/// This is the JS reader's `subjMap`/`sysMap`: flat reads and hash lookups.
/// It replaces the CSV first-id JOIN, whose ON clause is an expression over
/// the question row (`CAST(sys.id AS TEXT) = CASE … INSTR …`) — SQLite cannot
/// index that, so it rescanned every Systems row once per question. On emedici
/// (4 899 questions × 3 685 systems) that was 11.6 s; these reads are 0.08 s.
fn name_maps(
    conn: &Connection,
) -> Result<(HashMap<String, String>, HashMap<String, String>), String> {
    fn load(conn: &Connection, table: &str) -> Result<HashMap<String, String>, String> {
        let sql = format!("SELECT id, name FROM {table}");
        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
        let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
        let mut map = HashMap::new();
        while let Some(row) = rows.next().map_err(|e| e.to_string())? {
            let id = value_ref_to_json(row.get_ref(0).map_err(|e| e.to_string())?);
            let name = value_ref_to_json(row.get_ref(1).map_err(|e| e.to_string())?);
            // JS: `if (row.id != null && row.name)` — a null id or a falsy
            // name never enters the map.
            if id.is_null() || !truthy(&name) {
                continue;
            }
            let key = match &id {
                Value::String(s) => s.clone(),
                other => other.to_string(),
            };
            let label = match &name {
                Value::String(s) => s.clone(),
                other => other.to_string(),
            };
            map.insert(key, label);
        }
        Ok(map)
    }
    Ok((load(conn, "Subjects")?, load(conn, "Systems")?))
}

/// The name a CSV id column resolves to: its first component looked up in the
/// map. An empty component and a miss both answer None, like the JS reader's
/// `if (subId) … subjMap[first] || null`.
fn resolve_name(map: &HashMap<String, String>, v: Option<&Value>) -> Option<Value> {
    let first = csv_first_component(v);
    if first.is_empty() {
        return None;
    }
    map.get(&first).map(|n| json!(n.clone()))
}

/// The reader's select list: `q.<col>` for the intersection of QB_COLUMNS and
/// the bank's real schema.
fn qb_select_list(cols: &[String]) -> String {
    QB_COLUMNS
        .iter()
        .filter(|c| cols.iter().any(|x| x == *c))
        .map(|c| format!("q.{c}"))
        .collect::<Vec<_>>()
        .join(", ")
}

fn has_col(cols: &[String], name: &str) -> bool {
    cols.iter().any(|c| c == name)
}

fn question_columns(conn: &Connection) -> Result<Vec<String>, String> {
    let mut stmt = conn
        .prepare("PRAGMA table_info(Questions)")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|e| e.to_string())?;
    let mut cols = Vec::new();
    for row in rows {
        cols.push(row.map_err(|e| e.to_string())?);
    }
    Ok(cols)
}

fn media_src_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r#"src=["']([^"']+)["']"#).unwrap())
}

/// The renderer's rewriteMediaSrc, rule for rule:
/// - remote, absolute (/…) and known-media paths stay untouched,
/// - a leading "/" keeps the value (re-quoted as double quotes, exactly like
///   the JS returns `src="${src}"`),
/// - anything else gains the bank's media directory.
///
/// the renderer can skip its own rewrite on this path because a rewritten value
/// starts with the directory and is left alone next time (idempotent).
/// public so the parity tests in tests/qbank.rs can drive it directly.
pub fn rewrite_media_src(html: &str, dir: &str) -> String {
    media_src_regex()
        .replace_all(html, |caps: &regex::Captures| {
            let whole = caps.get(0).unwrap().as_str();
            let src = caps.get(1).unwrap().as_str();
            if src.starts_with("http://")
                || src.starts_with("https://")
                || src.starts_with("/databases/")
                || src.starts_with("media/")
                || src.starts_with("media-e/")
                || src.starts_with("media-E/")
            {
                return whole.to_string();
            }
            if src.starts_with('/') {
                return format!("src=\"{src}\"");
            }
            format!("src=\"{dir}/{src}\"")
        })
        .into_owned()
}

fn anchor_tag_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    // The regex crate has NO backreferences, so the anchor tag and its href
    // are matched in two steps: the tag first, then the href inside it.
    RE.get_or_init(|| Regex::new(r"(?i)<a\b[^>]*>").unwrap())
}

fn href_attr_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r#"(?i)\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))"#).unwrap())
}

/// A local `.html`/`.htm` href: relative, no scheme, not an anchor.
fn is_local_html_href(href: &str) -> bool {
    let lower = href.to_ascii_lowercase();
    if lower.is_empty()
        || lower.starts_with("http://")
        || lower.starts_with("https://")
        || lower.starts_with("//")
        || lower.starts_with("mailto:")
        || lower.starts_with("tel:")
        || lower.starts_with("javascript:")
        || lower.starts_with("data:")
        || lower.starts_with("blob:")
        || lower.starts_with("#")
    {
        return false;
    }
    let path = lower.split(['?', '#']).next().unwrap_or(&lower);
    path.ends_with(".html") || path.ends_with(".htm")
}

/// Mark local qbank HTML table links so the renderer can open them in a modal.
/// Matches relative `.html` hrefs (any publisher/bank) and adds
/// `data-qbank-html-table="<filename>"` with the filename taken from the href.
fn mark_qbank_html_table_links(html: &str) -> String {
    anchor_tag_regex()
        .replace_all(html, |caps: &regex::Captures| {
            let tag = caps.get(0).unwrap().as_str();
            if tag.to_ascii_lowercase().contains("data-qbank-html-table") {
                return tag.to_string();
            }
            let href = match href_attr_regex().captures(tag) {
                Some(c) => c
                    .get(1)
                    .or_else(|| c.get(2))
                    .or_else(|| c.get(3))
                    .map(|m| m.as_str())
                    .unwrap_or(""),
                None => return tag.to_string(),
            };
            if !is_local_html_href(href) {
                return tag.to_string();
            }
            let path = href.split(['?', '#']).next().unwrap_or(href);
            let file = path.rsplit('/').next().unwrap_or(path);
            if file.is_empty() {
                return tag.to_string();
            }
            // Keep the original tag untouched; just add the marker after `<a`.
            format!(
                "<a data-qbank-html-table=\"{}\"{}",
                file,
                &tag[2..]
            )
        })
        .into_owned()
}

/// `processQbankHtml(text, dir)` (session-services.js), rule for rule:
/// an empty html is `""` (JS `e ? ... : ""`), a dir that is absent, empty
/// or `local:*` leaves the text alone for media rewriting but still marks
/// local html-table links, remote/blob//databases srcs keep themselves, a
/// leading "/" keeps its value re-quoted as double quotes, everything else
/// gains `<dir>/media/` where dir itself gains the "/databases" prefix it
/// does not carry.
pub fn process_qbank_html(html: &str, dir: Option<&str>) -> String {
    if html.is_empty() {
        return String::new();
    }
    let rewritten = match dir {
        Some(d) if !d.is_empty() && !d.starts_with("local:") => media_src_regex()
            .replace_all(html, |caps: &regex::Captures| {
                let whole = caps.get(0).unwrap().as_str();
                let src = caps.get(1).unwrap().as_str();
                if src.starts_with("http://")
                    || src.starts_with("https://")
                    || src.starts_with("blob:")
                    || src.starts_with("/databases/")
                {
                    return whole.to_string();
                }
                if src.starts_with('/') {
                    return format!("src=\"{src}\"");
                }
                let t = d;
                let prefix = if t.starts_with("/databases/") {
                    t.to_string()
                } else {
                    format!("/databases{t}")
                };
                format!("src=\"{prefix}/media/{src}\"")
            })
            .into_owned(),
        _ => html.to_string(),
    };
    mark_qbank_html_table_links(&rewritten)
}

/// `decodeHtmlEntities(text)` (session-services.js): numeric character
/// references only — `&#NNN;` decimal and `&#xHHH;` hex — mapped to their
/// codepoint. An invalid codepoint makes the JS throw; here it is left as
/// the original entity, which is the only sane non-panicking choice.
pub fn decode_html_entities(text: &str) -> String {
    static DEC: OnceLock<Regex> = OnceLock::new();
    static HEX: OnceLock<Regex> = OnceLock::new();
    let dec = DEC.get_or_init(|| Regex::new(r"&#(\d+);").unwrap());
    let hex = HEX.get_or_init(|| Regex::new(r"&#x([0-9a-fA-F]+);").unwrap());
    let with_dec = dec.replace_all(text, |caps: &regex::Captures| {
        let digits = caps.get(1).unwrap().as_str();
        digits
            .parse::<u32>()
            .ok()
            .and_then(char::from_u32)
            .map(|c| c.to_string())
            .unwrap_or_else(|| caps.get(0).unwrap().as_str().to_string())
    });
    hex.replace_all(&with_dec, |caps: &regex::Captures| {
        let digits = caps.get(1).unwrap().as_str();
        u32::from_str_radix(digits, 16)
            .ok()
            .and_then(char::from_u32)
            .map(|c| c.to_string())
            .unwrap_or_else(|| caps.get(0).unwrap().as_str().to_string())
    })
    .into_owned()
}

/// `parseQuestionItemIndex` mirror. The first "Item N of M" / "Question N of M"
/// marker in the question HTML; 0 when the bank does not use one. The marker —
/// not the id and not the row order — is the authoritative position inside a
/// linked set.
pub fn parse_question_item_index(html: &str) -> i64 {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"(?i)(?:item|question)\s+(\d+)\s+of\s+\d+").unwrap());
    re.captures(html)
        .and_then(|caps| caps.get(1))
        .and_then(|m| m.as_str().parse::<i64>().ok())
        .unwrap_or(0)
}

/// The Show-Hint controls the session-record builds strip from a question:
/// first the button, then its div, in that order (the JS chains
/// `.replace(button, "").replace(div, "")`), both case-insensitive with a
/// DOTALL div body — the `/gi` and `/s` JS flags.
pub fn strip_hint_controls(html: &str) -> String {
    static BUTTON: OnceLock<Regex> = OnceLock::new();
    static DIV: OnceLock<Regex> = OnceLock::new();
    let button = BUTTON.get_or_init(|| {
        Regex::new(
            r#"(?i)<button[^>]*onclick="var x = document\.getElementById\('hintdiv'\);[^"]*"[^>]*>Show Hint</button>"#,
        )
        .unwrap()
    });
    let div = DIV
        .get_or_init(|| Regex::new(r#"(?is)<div id="hintdiv"[^>]*>.*?</div>"#).unwrap());
    let out = button.replace_all(html, "");
    div.replace_all(&out, "").into_owned()
}

/// `value_ref_to_json` with a size guard is not needed — these are short
/// columns; the row map is built BY COLUMN NAME, never by position.
fn row_map(names: &[String], row: &rusqlite::Row<'_>) -> rusqlite::Result<Map<String, Value>> {
    let mut map: Map<String, Value> = Map::new();
    for (i, name) in names.iter().enumerate() {
        map.insert(name.clone(), value_ref_to_json(row.get_ref(i)?));
    }
    Ok(map)
}

/// The blocking half of qbank_question_meta.
fn meta_rows(pool: &DbPool, req: &QbankMetaRequest) -> Result<Vec<QbankQuestionMeta>, String> {
    let path = resolve_path_with(pool, &req.db_id)?;
    pool.with_conn(&req.db_id, &path, |conn| {
        let cols = question_columns(conn)?;
        if !has_col(&cols, "id") {
            return Ok(vec![]);
        }
        // The meta read needs the id, the pass-rate pair and the two names. A bank
        // without the pair defaults the same way Number(undefined) || 0 does
        // (difficulty 3, answer_percent 0).
        let has_sub = has_col(&cols, "subId");
        let has_sys = has_col(&cols, "sysId");
        let mut select = String::from("SELECT q.id");
        let take_ppl = has_col(&cols, "pplTaken");
        let take_corr = has_col(&cols, "corrTaken");
        let take_title = has_col(&cols, "title");
        if take_ppl {
            select.push_str(", q.pplTaken");
        }
        if take_corr {
            select.push_str(", q.corrTaken");
        }
        if take_title {
            select.push_str(", q.title");
        }
        if has_sub {
            select.push_str(", q.subId");
        }
        if has_sys {
            select.push_str(", q.sysId");
        }
        select.push_str(" FROM Questions q");

        let (subjects, systems) = name_maps(conn)?;

        let mut stmt = conn.prepare(&select).map_err(|e| e.to_string())?;
        let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
        let rows = stmt
            .query_map([], |row| row_map(&names, row))
            .map_err(|e| e.to_string())?;

        let mut out = Vec::new();
        for row in rows {
            let map = row.map_err(|e| e.to_string())?;
            let ppl = to_f64(map.get("pplTaken"), 0.0);
            let corr = to_f64(map.get("corrTaken"), 0.0);
            let question_id = match map.get("id") {
                Some(Value::String(s)) => s.clone(),
                Some(Value::Null) | None => String::from("null"),
                Some(other) => other.to_string(),
            };
            let discipline = if has_sub {
                resolve_name(&subjects, map.get("subId"))
            } else {
                None
            };
            let system = if has_sys {
                resolve_name(&systems, map.get("sysId"))
            } else {
                None
            };
            out.push(QbankQuestionMeta {
                question_id,
                answer_percent: correct_percentage(corr, ppl),
                difficulty: calculate_difficulty(corr, ppl),
                discipline,
                system,
                topic: map.get("title").cloned(),
            });
        }
        Ok(out)
    })
}

// Test entry points — the commands need a Tauri State; the tests drive the

// blocking halves directly through these faces (same pattern as
// db_commands::search_questions_database).
pub fn question_meta_database(
    pool: &DbPool,
    db_id: &str,
) -> Result<Vec<QbankQuestionMeta>, String> {
    meta_rows(pool, &QbankMetaRequest { db_id: db_id.to_string() })
}

/// getSystems' blocking half through a test face.
pub fn systems_database(
    pool: &DbPool,
    db_id: &str,
    subjects: &[String],
) -> Result<Vec<String>, String> {
    systems(
        pool,
        &QbankSystemsRequest {
            db_id: db_id.to_string(),
            subjects: subjects.to_vec(),
        },
    )
}

/// getQuestionCountsByCategory's blocking half through a test face.
pub fn category_counts_database(pool: &DbPool, db_id: &str) -> Result<Value, String> {
    category_counts(pool, db_id)
}

/// getQuestionCategoryMap's blocking half through a test face.
pub fn category_map_database(pool: &DbPool, db_id: &str) -> Result<Vec<Value>, String> {
    category_map(pool, db_id)
}

pub fn questions_database(
    pool: &DbPool,
    req: &QbankQuestionRequest,
) -> Result<Vec<QbankQuestion>, String> {
    question_rows(pool, req)
}

#[command]
pub async fn qbank_question_meta(
    pool: State<'_, Arc<DbPool>>,
    req: QbankMetaRequest,
) -> Result<Vec<QbankQuestionMeta>, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || meta_rows(&pool, &req))
        .await
        .map_err(|e| format!("qbank_question_meta task failed: {e}"))?
}

/// The linked-set index: one small row per question, no HTML, no filters.
///
/// Grouping keys on `parentQId` ALONE; `questionType` rides along only so the
/// UI can tell a locked/sequential set (6) from the other multi-item variants
/// (2/3/5). The item position is the `Item N of M` / `Question N of M` marker
/// in the question HTML — never the id order (several banks number a set in
/// reverse) and never the row order.
fn set_rows(pool: &DbPool, req: &QbankSetsRequest) -> Result<Vec<QbankSetRow>, String> {
    let path = resolve_path_with(pool, &req.db_id)?;
    pool.with_conn(&req.db_id, &path, |conn| {
        let cols = question_columns(conn)?;
        if !has_col(&cols, "id") {
            return Ok(vec![]);
        }
        let has_parent = has_col(&cols, "parentQId");
        let has_type = has_col(&cols, "questionType");
        let has_question = has_col(&cols, "question");
        // questionType is a property of the set variant and is meaningless for a
        // bare question, but it rides along anyway: a bank that stores type 6 on
        // the vignette row only still marks the set as locked.
        let mut select = String::from("SELECT q.id");
        if has_parent {
            select.push_str(", q.parentQId");
        }
        if has_type {
            select.push_str(", q.questionType");
        }
        // Only a set member needs its marker parsed. Reading the question HTML of
        // a whole 4k-question bank would move tens of MB across the lock for a
        // field that is 0 everywhere else.
        if has_parent && has_question {
            select.push_str(", CASE WHEN q.parentQId > 0 THEN q.question ELSE NULL END AS setQuestion");
        }
        select.push_str(" FROM Questions q");

        let mut stmt = conn.prepare(&select).map_err(|e| e.to_string())?;
        let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
        let rows = stmt
            .query_map([], |row| row_map(&names, row))
            .map_err(|e| e.to_string())?;

        let mut out = Vec::new();
        for row in rows {
            let map = row.map_err(|e| e.to_string())?;
            let id = match map.get("id") {
                Some(Value::String(s)) => s.clone(),
                Some(Value::Null) | None => String::from("0"),
                Some(other) => other.to_string(),
            };
            let item_index = match map.get("setQuestion") {
                Some(Value::String(html)) => parse_question_item_index(html),
                _ => 0,
            };
            out.push(QbankSetRow {
                id,
                parent_q_id: js_integer(map.get("parentQId"), 0),
                question_type: js_integer(map.get("questionType"), 0),
                item_index,
            });
        }
        Ok(out)
    })
}

/// Test face for the linked-set index.
pub fn question_sets_database(
    pool: &DbPool,
    db_id: &str,
) -> Result<Vec<QbankSetRow>, String> {
    set_rows(pool, &QbankSetsRequest { db_id: db_id.to_string() })
}

#[command]
pub async fn qbank_question_sets(
    pool: State<'_, Arc<DbPool>>,
    req: QbankSetsRequest,
) -> Result<Vec<QbankSetRow>, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || set_rows(&pool, &req))
        .await
        .map_err(|e| format!("qbank_question_sets task failed: {e}"))?
}

/// Resolve a filter name list to the SUBJECT/SYSTEM ids its rows carry.
/// JS: `SELECT id FROM Subjects WHERE name IN (...)` — empty result → the
/// reader returns an empty page.
fn resolve_filter_ids(
    conn: &Connection,
    table: &str,
    names: &[String],
) -> Result<Vec<i64>, String> {
    let sql = format!(
        "SELECT id FROM {table} WHERE name IN ({})",
        names.iter().map(|_| "?").collect::<Vec<_>>().join(",")
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let mut rows = stmt
        .query(params_from_iter(names.iter()))
        .map_err(|e| e.to_string())?;
    let mut ids = Vec::new();
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let v = row.get_ref(0).map_err(|e| e.to_string())?;
        if let Some(id) = to_i64(&value_ref_to_json(v)) {
            ids.push(id);
        }
    }
    Ok(ids)
}

/// The blocking half of qbank_questions — the full session read.
fn question_rows(
    pool: &DbPool,
    req: &QbankQuestionRequest,
) -> Result<Vec<QbankQuestion>, String> {
    let path = resolve_path_with(pool, &req.db_id)?;
    pool.with_conn(&req.db_id, &path, |conn| {
        let cols = question_columns(conn)?;
        if !has_col(&cols, "id") {
            return Ok(vec![]);
        }

        let has_sub = has_col(&cols, "subId");
        let has_sys = has_col(&cols, "sysId");

        let wants_ids = !req.question_ids.is_empty();
        let mut sql = format!(
            "SELECT {} FROM Questions q WHERE ",
            qb_select_list(&cols),
        );
        let mut params: Vec<Value> = Vec::new();

        if wants_ids {
            // The ids branch: `q.id IN (...)` with the ids cast numerically.
            // Number("nope") is NaN and NaN never matches, so a null param is the
            // same result. No filters, no limit — the reader's early return.
            sql.push_str(&format!(
                "q.id IN ({})",
                req.question_ids
                    .iter()
                    .map(|_| "?")
                    .collect::<Vec<_>>()
                    .join(","),
            ));
            for id in &req.question_ids {
                params.push(match to_i64(id) {
                    Some(i) => json!(i),
                    None => Value::Null,
                });
            }
        } else {
            sql.push_str("1=1");
            // Where-fragment accumulators, reader order: disciplines, systems,
            // topics, difficulty buckets, imagesOnly, content search.
            if !req.disciplines.is_empty() {
                let ids = resolve_filter_ids(conn, "Subjects", &req.disciplines)?;
                if ids.is_empty() {
                    return Ok(vec![]);
                }
                sql.push_str(" AND ");
                sql.push_str(&csv_field_condition("q.subId", &ids));
            }
            if !req.systems.is_empty() {
                let ids = resolve_filter_ids(conn, "Systems", &req.systems)?;
                if ids.is_empty() {
                    return Ok(vec![]);
                }
                sql.push_str(" AND ");
                sql.push_str(&csv_field_condition("q.sysId", &ids));
            }
            if !req.topics.is_empty() {
                sql.push_str(&format!(
                    " AND q.title IN ({})",
                    req.topics.iter().map(|_| "?").collect::<Vec<_>>().join(","),
                ));
                params.extend(req.topics.iter().map(|t| json!(t)));
            }
            // Difficulty buckets only make sense where the pass-rate pair exists.
            // The JS switch ignores anything outside 1..5, and the fragment drops
            // out when no bucket survived.
            if has_col(&cols, "pplTaken")
                && has_col(&cols, "corrTaken")
                && !req.difficulty.is_empty()
                && req.difficulty.len() < 5
            {
                let mut buckets: Vec<String> = Vec::new();
                for d in &req.difficulty {
                    match d {
                        1 => buckets.push("(q.pplTaken > 0 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.80)".to_string()),
                        2 => buckets.push("(q.pplTaken > 0 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.60 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) < 0.80)".to_string()),
                        3 => buckets.push("(q.pplTaken > 0 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.40 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) < 0.60)".to_string()),
                        4 => buckets.push("(q.pplTaken > 0 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.25 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) < 0.40)".to_string()),
                        5 => buckets.push("(q.pplTaken > 0 AND (CAST(q.corrTaken AS FLOAT) / q.pplTaken) < 0.25)".to_string()),
                        _ => {}
                    }
                }
                if !buckets.is_empty() {
                    sql.push_str(&format!(
                        " AND ({} OR q.pplTaken = 0)",
                        buckets.join(" OR ")
                    ));
                }
            }
            if has_col(&cols, "mediaName") && has_col(&cols, "otherMedias") && req.images_only {
                sql.push_str(" AND (\n        (q.mediaName IS NOT NULL AND TRIM(q.mediaName) != '')\n        OR (q.otherMedias IS NOT NULL AND TRIM(q.otherMedias) != '')\n        OR q.question LIKE '%<img %'\n      )");
            }
            if let Some(term) = req.content_search.as_deref().filter(|t| !t.is_empty()) {
                sql.push_str(" AND (q.question LIKE ? OR q.explanation LIKE ?)");
                params.push(json!(format!("%{term}%")));
                params.push(json!(format!("%{term}%")));
            }
            // JS: `LIMIT ${t?.limit ?? 5e3} OFFSET ${t?.offset || 0}` — always
            // appended on the filter branch.
            sql.push_str(&format!(
                " LIMIT {} OFFSET {}",
                req.limit.unwrap_or(5000),
                req.offset
            ));
        }

        let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
        let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
        let bound = json_params_to_rusqlite(params);
        let rows = stmt
            .query_map(params_from_iter(bound), |row| row_map(&names, row))
            .map_err(|e| e.to_string())?;

        // The media directory the adapt step rewrites with — mediaDirFor(),
        // computed by the renderer, never guessed here. Local banks are passed
        // through (None).
        let dir = req.media_dir.as_deref();

        // Names come from the two flat lookups, not from a join: the join predicate
        // is a function of the question row, so SQLite rescanned every Systems row
        // per question (see name_maps).
        let (subjects, systems) = name_maps(conn)?;

        let mut out = Vec::new();
        for row in rows {
            let map: Map<String, Value> = row.map_err(|e| e.to_string())?;
            let subject = if has_sub {
                resolve_name(&subjects, map.get("subId"))
            } else {
                None
            };
            let system = if has_sys {
                resolve_name(&systems, map.get("sysId"))
            } else {
                None
            };
            let (discipline, sys) = if wants_ids {
                // The ids branch has no filter fallback — the resolved name wins.
                (subject, system)
            } else {
                (
                    fallback_to_filter(subject, &req.disciplines),
                    fallback_to_filter(system, &req.systems),
                )
            };
            out.push(adapt_question(&map, req, discipline, sys, dir));
        }
        Ok(out)
    })
}

/// JS `g && e2 && !g.has(e2) && (e2 = t.disciplines[0])` — fall back to the
/// filter's first value only when the joined name is truthy and outside the
/// set. Null keeps null, an empty string keeps itself.
fn fallback_to_filter(name: Option<Value>, filter: &[String]) -> Option<Value> {
    if filter.is_empty() {
        return name;
    }
    match name {
        Some(Value::String(s)) if !s.is_empty() && !filter.contains(&s) => {
            Some(json!(filter[0].clone()))
        }
        // JS truthiness: 0/false/null/"" keep themselves, the rest falls back.
        Some(ref n) if truthy(n) => Some(json!(filter[0].clone())),
        other => other,
    }
}

fn truthy(v: &Value) -> bool {
    match v {
        Value::String(s) => !s.is_empty(),
        Value::Number(n) => n.as_f64().map(|f| f != 0.0).unwrap_or(false),
        Value::Bool(b) => *b,
        Value::Null => false,
        _ => true,
    }
}

/// One `adaptQuestion(u, config, subjectName, systemName)` result.
fn adapt_question(
    map: &Map<String, Value>,
    req: &QbankQuestionRequest,
    discipline: Option<Value>,
    system: Option<Value>,
    dir: Option<&str>,
) -> QbankQuestion {
    let question = map.get("question").and_then(|v| v.as_str()).unwrap_or("");
    let explanation = map
        .get("explanation")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let mut question_text = match dir {
        Some(d) => rewrite_media_src(question, d),
        None => question.to_string(),
    };
    let mut explanation = match dir {
        Some(d) => rewrite_media_src(explanation, d),
        None => explanation.to_string(),
    };
    // The session-record overlay, in the JS order: processQbankHtml first,
    // the Show-Hint strip second (qbank.js chains them the same way).
    if let Some(h) = req.html.as_ref() {
        question_text = process_qbank_html(&question_text, h.dir.as_deref());
        explanation = process_qbank_html(&explanation, h.dir.as_deref());
        if h.strip_hint {
            question_text = strip_hint_controls(&question_text);
        }
    }
    // Cross-referenced table links are marked on EVERY read path — a resumed
    // session or a QID-filtered fetch sends no `html` overlay, and the link
    // must still open its table. Idempotent.
    question_text = mark_qbank_html_table_links(&question_text);
    explanation = mark_qbank_html_table_links(&explanation);
    // hasImage: either media column non-blank. This mirrors the renderer
    // (session-services.js normaliseRow) — the media column a bank populates
    // is a format fact, not a publisher fact. `otherMedias` is absent from the
    // row map for banks that do not ship the column.
    let has_image = nonblank(map.get("mediaName")) || nonblank(map.get("otherMedias"));
    let ppl = js_number(map.get("pplTaken"), 0);
    let corr = js_number(map.get("corrTaken"), 0);
    let ppl_f = ppl.as_f64().unwrap_or(0.0);
    let corr_f = corr.as_f64().unwrap_or(0.0);
    QbankQuestion {
        id: map.get("id").cloned().unwrap_or(Value::Null),
        platform: req.platform.clone(),
        question_bank: req.name.clone(),
        question_text,
        explanation,
        discipline,
        system,
        // A missing title column drops the key, exactly like the JS selects
        // from a row that does not carry it.
        topic: map.get("title").cloned(),
        difficulty: calculate_difficulty(corr_f, ppl_f),
        has_image,
        metadata: QbankQuestionMetadata {
            corr_taken: corr,
            ppl_taken: ppl,
            correct_percentage: correct_percentage(corr_f, ppl_f),
            media_name: map.get("mediaName").cloned(),
            other_medias: map.get("otherMedias").cloned(),
            corr_ans: map.get("corrAns").cloned(),
            parent_q_id: js_number(map.get("parentQId"), 0),
            question_type: js_number(map.get("questionType"), 0),
        },
    }
}

/// JS `!e.x || !e.x.trim()` inverted: the value is truthy AND, if a string,
/// not blank. (A numeric mediaName would make the JS reader throw — treat it
/// as image-bearing.)
fn nonblank(v: Option<&Value>) -> bool {
    match v {
        Some(Value::String(s)) => !s.trim().is_empty(),
        Some(Value::Number(_)) => true,
        _ => false,
    }
}

#[command]
pub async fn qbank_questions(
    pool: State<'_, Arc<DbPool>>,
    req: QbankQuestionRequest,
) -> Result<Vec<QbankQuestion>, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || question_rows(&pool, &req))
        .await
        .map_err(|e| format!("qbank_questions task failed: {e}"))?
}

// ---------------------------------------------------------------------------
// The category reads (ROADMAP §P2c item 2). The renderer shipped whole tables
// (SELECT sysId FROM Questions, 4 089 rows) to dedupe in a JS loop; SQL already
// knows these one-liners: DISTINCT over the CSV strings and GROUP BY for the
// counts. The per-question names come from two flat reads + hash lookups
// (name_maps), never a join — see the note there.
// ---------------------------------------------------------------------------

/// The FIRST component of a comma-separated CSV id list, as the reader's JS
/// computes it ("1,2,3" → "1", "1" → "1").
fn csv_first_component(v: Option<&Value>) -> String {
    let s = match v {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Null) | None => String::new(),
        Some(other) => other.to_string(),
    };
    match s.find(',') {
        Some(i) => s[..i].to_string(),
        None => s,
    }
}

/// The blocking half of qbank_systems — getSystems in Rust. Returns the names
/// of every system whose id is the FIRST component of some carried sysId
/// (optionally restricted to the systems of the named subjects). Faithful to
/// getSystems: a subject name matching no Subject bails with an empty page,
/// the name list keeps the Systems table's ORDER BY name.
fn systems(pool: &DbPool, req: &QbankSystemsRequest) -> Result<Vec<String>, String> {
    let path = resolve_path_with(pool, &req.db_id)?;
    pool.with_conn(&req.db_id, &path, |conn| {

        let filtered = !req.subjects.is_empty();
        let resolved: Vec<String> = if filtered {
            let ids = resolve_filter_ids(conn, "Subjects", &req.subjects)?;
            if ids.is_empty() {
                return Ok(vec![]);
            }
            ids.iter().map(|i| i.to_string()).collect()
        } else {
            Vec::new()
        };

        // DISTINCT over the raw CSV strings — the values may still be lists, and
        // the first component is what the JS set collects, so the split stays
        // here; the shipping of 4 089 raw rows does not.
        let sql = if filtered {
            "SELECT DISTINCT subId, sysId FROM Questions"
        } else {
            "SELECT DISTINCT sysId FROM Questions"
        };
        let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
        let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
        let mut active: std::collections::BTreeSet<String> = std::collections::BTreeSet::new();
        while let Some(row) = rows.next().map_err(|e| e.to_string())? {
            if filtered {
                let v = value_ref_to_json(row.get_ref(0).map_err(|e| e.to_string())?);
                let first_sub = csv_first_component(Some(&v));
                if !resolved.iter().any(|id| id == &first_sub) {
                    continue;
                }
            }
            let col = if filtered { 1 } else { 0 };
            let v = value_ref_to_json(row.get_ref(col).map_err(|e| e.to_string())?);
            let first_sys = csv_first_component(Some(&v));
            if !first_sys.is_empty() {
                active.insert(first_sys);
            }
        }
        if active.is_empty() {
            return Ok(vec![]);
        }

        let mut stmt = conn
            .prepare("SELECT id, name FROM Systems ORDER BY name")
            .map_err(|e| e.to_string())?;
        let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
        let mut names = Vec::new();
        while let Some(row) = rows.next().map_err(|e| e.to_string())? {
            let id = value_ref_to_json(row.get_ref(0).map_err(|e| e.to_string())?);
            if let Some(id_str) = match &id {
                Value::String(s) => Some(s.clone()),
                Value::Number(_) => Some(id.to_string()),
                _ => None,
            } {
                if active.remove(&id_str) {
                    names.push(
                        value_ref_to_json(row.get_ref(1).map_err(|e| e.to_string())?)
                            .as_str()
                            .map(|s| s.to_string())
                            .unwrap_or_default(),
                    );
                }
            }
        }
        Ok(names)
    })
}

#[command]
pub async fn qbank_systems(
    pool: State<'_, Arc<DbPool>>,
    req: QbankSystemsRequest,
) -> Result<Vec<String>, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || systems(&pool, &req))
        .await
        .map_err(|e| format!("qbank_systems task failed: {e}"))?
}

/// The blocking half of qbank_category_counts — getQuestionCountsByCategory.
/// One GROUP BY per axis; a CSV id whose resolved name is missing counts
/// nowhere, exactly like the JS loop's `if (name)` skip. The key order of the
/// emitted JS objects follows first-seen order.
fn category_counts(pool: &DbPool, db_id: &str) -> Result<Value, String> {
    let path = resolve_path_with(pool, db_id)?;
    pool.with_conn(db_id, &path, |conn| {
        let mut by_subject: Map<String, Value> = Map::new();
        let mut by_system: Map<String, Value> = Map::new();

        let mut stmt = conn
            .prepare("SELECT id, name FROM Subjects")
            .map_err(|e| e.to_string())?;
        let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
        let mut subj_map: std::collections::HashMap<String, String> = std::collections::HashMap::new();
        while let Some(row) = rows.next().map_err(|e| e.to_string())? {
            let id = value_ref_to_json(row.get_ref(0).map_err(|e| e.to_string())?);
            let name = value_ref_to_json(row.get_ref(1).map_err(|e| e.to_string())?);
            if id.is_null() || name.is_null() {
                continue;
            }
            let key = match (&id, &name) {
                (Value::String(s), Value::String(n)) => (s.clone(), n.clone()),
                _ => (id.to_string(), name.to_string()),
            };
            subj_map.insert(key.0, key.1);
        }

        let mut stmt = conn
            .prepare("SELECT id, name FROM Systems")
            .map_err(|e| e.to_string())?;
        let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
        let mut sys_map: std::collections::HashMap<String, String> = std::collections::HashMap::new();
        while let Some(row) = rows.next().map_err(|e| e.to_string())? {
            let id = value_ref_to_json(row.get_ref(0).map_err(|e| e.to_string())?);
            let name = value_ref_to_json(row.get_ref(1).map_err(|e| e.to_string())?);
            if id.is_null() || name.is_null() {
                continue;
            }
            let key = match (&id, &name) {
                (Value::String(s), Value::String(n)) => (s.clone(), n.clone()),
                _ => (id.to_string(), name.to_string()),
            };
            sys_map.insert(key.0, key.1);
        }

        let mut stmt = conn
            .prepare("SELECT subId, COUNT(*) FROM Questions GROUP BY subId ORDER BY MIN(rowid)")
            .map_err(|e| e.to_string())?;
        let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
        while let Some(row) = rows.next().map_err(|e| e.to_string())? {
            let sub = value_ref_to_json(row.get_ref(0).map_err(|e| e.to_string())?);
            let count = row.get::<_, i64>(1).map_err(|e| e.to_string())?;
            let first = csv_first_component(Some(&sub));
            if first.is_empty() {
                continue;
            }
            if let Some(name) = subj_map.get(&first) {
                let slot = by_subject.entry(name.clone()).or_insert(json!(0));
                *slot = json!(slot.as_i64().unwrap_or(0) + count);
            }
        }

        let mut stmt = conn
            .prepare("SELECT sysId, COUNT(*) FROM Questions GROUP BY sysId ORDER BY MIN(rowid)")
            .map_err(|e| e.to_string())?;
        let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
        while let Some(row) = rows.next().map_err(|e| e.to_string())? {
            let sys = value_ref_to_json(row.get_ref(0).map_err(|e| e.to_string())?);
            let count = row.get::<_, i64>(1).map_err(|e| e.to_string())?;
            let first = csv_first_component(Some(&sys));
            if first.is_empty() {
                continue;
            }
            if let Some(name) = sys_map.get(&first) {
                let slot = by_system.entry(name.clone()).or_insert(json!(0));
                *slot = json!(slot.as_i64().unwrap_or(0) + count);
            }
        }

        Ok(json!({
            "bySubject": Value::Object(by_subject),
            "bySystem": Value::Object(by_system),
        }))
    })
}

#[command]
pub async fn qbank_category_counts(
    pool: State<'_, Arc<DbPool>>,
    req: QbankMetaRequest,
) -> Result<Value, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || category_counts(&pool, &req.db_id))
        .await
        .map_err(|e| format!("qbank_category_counts task failed: {e}"))?
}

/// The blocking half of qbank_category_map — getQuestionCategoryMap: one
/// { id, subject, system } per question, names resolved from the first CSV
/// component through the same flat maps the question reader uses.
fn category_map(pool: &DbPool, db_id: &str) -> Result<Vec<Value>, String> {
    let path = resolve_path_with(pool, db_id)?;
    pool.with_conn(db_id, &path, |conn| {
        let cols = question_columns(conn)?;
        let mut select = String::from("SELECT id");
        let has_sub = has_col(&cols, "subId");
        let has_sys = has_col(&cols, "sysId");
        if has_sub {
            select.push_str(", subId");
        }
        if has_sys {
            select.push_str(", sysId");
        }
        select.push_str(" FROM Questions");

        let (subjects, systems) = name_maps(conn)?;

        let mut stmt = conn.prepare(&select).map_err(|e| e.to_string())?;
        let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
        let rows = stmt
            .query_map([], |row| row_map(&names, row))
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for row in rows {
            let map: Map<String, Value> = row.map_err(|e| e.to_string())?;
            let subject = if has_sub {
                resolve_name(&subjects, map.get("subId"))
            } else {
                None
            };
            let system = if has_sys {
                resolve_name(&systems, map.get("sysId"))
            } else {
                None
            };
            out.push(json!({
                "id": map.get("id").cloned().unwrap_or(Value::Null),
                "subject": subject.unwrap_or(Value::Null),
                "system": system.unwrap_or(Value::Null),
            }));
        }
        Ok(out)
    })
}

#[command]
pub async fn qbank_category_map(
    pool: State<'_, Arc<DbPool>>,
    req: QbankMetaRequest,
) -> Result<Vec<Value>, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || category_map(&pool, &req.db_id))
        .await
        .map_err(|e| format!("qbank_category_map task failed: {e}"))?
}

/// The blocking half of qbank_answer_choices — fetches ALL answers for
/// the given question IDs in a single query. Replicates the JS
/// getAnswerChoices percentage math exactly:
/// - If answer-level correctPercentage sums to > 0, use those percents.
/// - Else if question-level pplTaken > 0: correct = corrTaken/pplTaken*100,
///   incorrect share the remainder equally.
/// - Text rewrite for non-local: media-e for study-qbank banks, media for others.
fn answer_choices_rows(
    pool: &DbPool,
    req: &QbankAnswerChoicesRequest,
) -> Result<Vec<QbankAnswerChoice>, String> {
    let path = resolve_path_with(pool, &req.db_id)?;
    pool.with_conn(&req.db_id, &path, |conn| {

        if req.question_ids.is_empty() {
            return Ok(vec![]);
        }

        // Build IN clause for question IDs
        let placeholders = req.question_ids.iter().map(|_| "?").collect::<Vec<_>>().join(",");
        let mut id_params: Vec<Value> = Vec::new();
        for id in &req.question_ids {
            id_params.push(match to_i64(id) {
                Some(i) => json!(i),
                None => Value::Null,
            });
        }

        // First, get question-level stats (corrAns, pplTaken, corrTaken) for all questions
        let q_sql = format!(
            "SELECT id, corrAns, pplTaken, corrTaken FROM Questions WHERE id IN ({})",
            placeholders
        );
        let mut q_stmt = conn.prepare(&q_sql).map_err(|e| e.to_string())?;
        let q_names: Vec<String> = q_stmt.column_names().iter().map(|s| s.to_string()).collect();
        let q_bound = json_params_to_rusqlite(id_params.clone());
        let q_rows = q_stmt
            .query_map(params_from_iter(q_bound), |row| row_map(&q_names, row))
            .map_err(|e| e.to_string())?;

        let mut question_stats: HashMap<i64, (Option<i64>, f64, f64)> = HashMap::new();
        for row in q_rows {
            let map = row.map_err(|e| e.to_string())?;
            let qid = match map.get("id") {
                Some(Value::Number(n)) => n.as_i64().unwrap_or(0),
                Some(Value::String(s)) => s.trim().parse::<i64>().unwrap_or(0),
                _ => 0,
            };
            if qid == 0 {
                continue;
            }
            let corr_ans = map.get("corrAns").and_then(|v| to_i64(v));
            let ppl = to_f64(map.get("pplTaken"), 0.0);
            let corr = to_f64(map.get("corrTaken"), 0.0);
            question_stats.insert(qid, (corr_ans, ppl, corr));
        }

        // Now fetch all answers for these questions
        let a_sql = format!(
            "SELECT id, qId, answerId, answerText, correctPercentage FROM Answers WHERE qId IN ({}) ORDER BY qId, answerId",
            placeholders
        );
        let mut a_stmt = conn.prepare(&a_sql).map_err(|e| e.to_string())?;
        let a_names: Vec<String> = a_stmt.column_names().iter().map(|s| s.to_string()).collect();
        let a_bound = json_params_to_rusqlite(id_params);
        let a_rows = a_stmt
            .query_map(params_from_iter(a_bound), |row| row_map(&a_names, row))
            .map_err(|e| e.to_string())?;

        // Group answers by question_id
        let mut answers_by_qid: HashMap<i64, Vec<Map<String, Value>>> = HashMap::new();
        for row in a_rows {
            let map = row.map_err(|e| e.to_string())?;
            let qid = match map.get("qId") {
                Some(Value::Number(n)) => n.as_i64().unwrap_or(0),
                Some(Value::String(s)) => s.trim().parse::<i64>().unwrap_or(0),
                _ => 0,
            };
            if qid == 0 {
                continue;
            }
            answers_by_qid.entry(qid).or_default().push(map);
        }

        // Text treatment, JS getAnswerChoices exactly: a LOCAL bank decodes HTML
        // entities and is never rewritten; a non-local one rewrites relative
        // src= into mediaDirFor(config, false) || "media". The renderer always
        // passes media_dir; "media" is only the generic fallback.
        let media_dir = if req.is_local {
            None
        } else {
            Some(req.media_dir.clone().unwrap_or_else(|| "media".to_string()))
        };

        // Build output
        let mut out = Vec::new();
        for (qid, answers) in answers_by_qid {
            // JS bails with [] when the Questions read came back empty: an answer
            // group without its question row is dropped, not emitted with zeros.
            let (corr_ans, ppl_taken, corr_taken) = match question_stats.get(&qid) {
                Some(stats) => *stats,
                None => continue,
            };

            // Sum of answer-level correctPercentage
            let sum_pct: f64 = answers.iter().filter_map(|a| {
                match a.get("correctPercentage") {
                    Some(Value::Number(n)) => n.as_f64(),
                    Some(Value::String(s)) => s.trim().parse::<f64>().ok(),
                    _ => None,
                }
            }).sum();

            for a in &answers {
                let aid = match a.get("id") {
                    Some(Value::Number(n)) => n.as_i64().unwrap_or(0),
                    Some(Value::String(s)) => s.trim().parse::<i64>().unwrap_or(0),
                    _ => 0,
                };
                let answer_id = match a.get("answerId") {
                    Some(Value::Number(n)) => n.as_i64().unwrap_or(0),
                    Some(Value::String(s)) => s.trim().parse::<i64>().unwrap_or(0),
                    _ => 0,
                };
                let is_correct = corr_ans.map(|ca| ca == answer_id).unwrap_or(false);

                // JS label: 1..26 → A..Z, else the number as string
                let label = if answer_id >= 1 && answer_id <= 26 {
                    char::from_u32(64 + answer_id as u32).map(|c| c.to_string()).unwrap_or(answer_id.to_string())
                } else {
                    answer_id.to_string()
                };

                let raw_text = a
                    .get("answerText")
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let text = match media_dir.as_deref() {
                    Some(dir) => rewrite_media_src(raw_text, dir),
                    None => decode_html_entities(raw_text),
                };

                let answer_percent = if sum_pct > 0.0 {
                    // Use answer-level correctPercentage
                    match a.get("correctPercentage") {
                        Some(Value::Number(n)) => (n.as_f64().unwrap_or(0.0) / sum_pct) * 100.0,
                        Some(Value::String(s)) => s.trim().parse::<f64>().unwrap_or(0.0) / sum_pct * 100.0,
                        _ => 0.0,
                    }
                } else if ppl_taken > 0.0 {
                    if is_correct {
                        corr_taken / ppl_taken * 100.0
                    } else {
                        let wrong_count = answers.iter().filter(|a2| {
                            let a2_id = match a2.get("answerId") {
                                Some(Value::Number(n)) => n.as_i64().unwrap_or(0),
                                Some(Value::String(s)) => s.trim().parse::<i64>().unwrap_or(0),
                                _ => 0,
                            };
                            !corr_ans.map(|ca| ca == a2_id).unwrap_or(false)
                        }).count() as f64;
                        if wrong_count > 0.0 {
                            (ppl_taken - corr_taken) / ppl_taken * 100.0 / wrong_count
                        } else {
                            0.0
                        }
                    }
                } else {
                    0.0
                };

                out.push(QbankAnswerChoice {
                    id: aid,
                    question_id: qid,
                    label,
                    text,
                    is_correct,
                    answer_percent,
                });
            }
        }

        Ok(out)
    })
}

/// Test face for the batched answer choices read.
pub fn answer_choices_database(
    pool: &DbPool,
    req: &QbankAnswerChoicesRequest,
) -> Result<Vec<QbankAnswerChoice>, String> {
    answer_choices_rows(pool, req)
}

#[command]
pub async fn qbank_answer_choices(
    pool: State<'_, Arc<DbPool>>,
    req: QbankAnswerChoicesRequest,
) -> Result<Vec<QbankAnswerChoice>, String> {
    let pool = pool.inner().clone();
    tauri::async_runtime::spawn_blocking(move || answer_choices_rows(&pool, &req))
        .await
        .map_err(|e| format!("qbank_answer_choices task failed: {e}"))?
}
