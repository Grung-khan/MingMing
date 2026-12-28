// ----------------------------------------------------------------
// backup.rs — the backup document itself, built and applied in Rust
// (ROADMAP §P2c item 7).
// ----------------------------------------------------------------
// What used to happen in ui-components.js `dataExportService`:
//
//   export: ~16 per-category getters re-parsed store rows in the renderer,
//           assembled a multi-MB object tree, then `JSON.stringify`'d it.
//   import: `File.text()` → `JSON.parse` of the whole document in the
//           renderer → a per-key rescope/route walk → thousands of
//           individual read/merge/write cycles.
//
// Now: `ud_backup_export` reads the migrated user-data groups once, fills
// every store-backed category with the same rules the getters used, and
// serializes the whole document here. `ud_backup_import_json` parses the
// document, ports `rescopeUserKey` and the `planImport` routing, and merges
// every migrated-group key in ONE transaction; the renderer only gets back
// the raw-localStorage writes and the merged rows it must mirror into its
// caches.
//
// The external shape of the backup file is unchanged: the same
// `{version, exportDate, data:{...}}` object, the same category names, the
// same category order. `tests/backup.rs` proves it round-trips: export →
// import into an empty store → export again yields the same document.
//
// Group routing is NOT re-invented here: GROUP_PREFIXES mirrors
// user-data-repository.js, and tests/electron/backup-parity.test.cjs fails
// if the two lists ever drift. The merge itself is
// `user_data::merge_store_values`, the same code the per-key import used.
// ----------------------------------------------------------------

use std::collections::BTreeMap;
use std::path::Path;

use regex::Regex;
use rusqlite::{params, Connection};
use serde::Serialize;
use serde_json::{Map, Value};
use tauri::State;

use crate::user_data::{backup_import_rows_all, with_conn, UserDataState};

/// Ported from `GROUP_PREFIXES` in user-data-repository.js. Keys are matched
/// Keys are matched as-is.
/// Declaration order is load-bearing: a key matching two groups belongs to
/// the first one, exactly like `Object.entries(GROUP_PREFIXES)`.
pub const GROUP_PREFIXES: &[(&str, &[&str])] = &[
    ("highlights", &["highlight_v1_", "article_highlights_"]),
    (
        "progress",
        &[
            "qbank_progress",
            "MM_user_progress",
            "mingming_question_attempts",
            "mingming_diagnosis_stats",
            "MM_game_state",
            "MM_analytics_",
            "articleProgress_",
        ],
    ),
    (
        "answers",
        &["qbank_answers_cache", "qbank_pending_answers", "qbank_pending_progress"],
    ),
    (
        "sessions",
        &[
            "qbank_session_",
            "usmle_exam_state",
            "qbank_active_sessions",
            "qbank_stats_cache",
            "qbank_subject_stats",
            "qbank_quiz_sid",
            "MM_interrupted_sessions",
        ],
    ),
    (
        "flashcards",
        &["flashcard", "MM_flashcard", "dbFlashcardMarks", "MM_db_card_marks"],
    ),
    ("notebook", &["mingming_notebook"]),
];

/// The AI settings localStorage key - `LS_KEYS.AI_SETTINGS` in
/// `public/assets/constants.js`. It holds the Gemini API key: the export
/// excludes it and Reset Progress preserves it, so an import must never write
/// it, even when a crafted document hides it under a progress or viewer key.
/// Rust cannot import the JS constant; this string must match `constants.js`.
pub const AI_SETTINGS_LS_KEY: &str = "MM_ai_settings";

/// Whether the generic import path must refuse this key. Only the AI settings
/// store is secret: `MM_ai_prompts` / `MM_qbank_ai_map` are non-secret and are
/// restored through the explicit extras fields, so they stay importable.
fn is_refused_import_key(key: &str) -> bool {
    key == AI_SETTINGS_LS_KEY
}

/// Identity at the storage boundary (legacy key rename retired).
pub fn normalize_key(key: &str) -> String {
    key.to_string()
}

/// `groupFor` — which user-data group owns this key, if any.
pub fn match_group(key: &str) -> Option<&'static str> {
    let normalized = normalize_key(key);
    GROUP_PREFIXES
        .iter()
        .find(|(_, prefixes)| prefixes.iter().any(|p| normalized.starts_with(p)))
        .map(|(group, _)| *group)
}

/// Prefixes `rescopeUserKey` rewrites when the key carries no uuid.
const RESCOPE_PREFIXES: &[&str] = &[
    "qbank_session_cache_",
    "qbank_answers_cache_",
    "qbank_active_sessions_",
    "qbank_progress_cache_",
    "qbank_stats_cache_",
    "qbank_pending_answers_",
    "qbank_pending_progress_",
    "qbank_session_qorder_",
    "qbank_session_time_",
    "usmle_exam_state_",
    "qbank_progress_",
    "qbank_scoped_migration_done_",
    "qbank_session_epc_impact_cache_",
    "qbank_subject_stats_",
    "highlight_v1_",
    "articleProgress_",
];

/// The uuid shape a session id, user id or highlight owner carries.
pub(crate) fn uuid_regex() -> &'static Regex {
    static UUID: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    UUID.get_or_init(|| {
        Regex::new(r"(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}").unwrap()
    })
}

/// The known prefix families: the user id is the first `_`-separated segment
/// after the prefix, so everything behind it (a session uuid, a bank id, a
/// question id) is preserved. `None` when no prefix matches.
fn rescope_by_prefix(key: &str, uid: &str) -> Option<String> {
    for prefix in RESCOPE_PREFIXES.iter().copied() {
        if let Some(rest) = key.strip_prefix(prefix) {
            return Some(match rest.find('_') {
                Some(idx) => format!("{prefix}{uid}{}", &rest[idx..]),
                None => format!("{prefix}{uid}"),
            });
        }
    }
    None
}

/// Port of `dataExportService.rescopeUserKey` (ui-components.js).
///
/// The known prefixes run FIRST, before the uuid rule. Session-scoped keys
/// embed a session uuid after the user id
/// (`qbank_answers_cache_<uid>_<sessionUuid>__<questionId>`,
/// `qbank_session_qorder_<uid>_<sessionUuid>`,
/// `qbank_session_time_<uid>_<sessionUuid>`); replacing the first uuid in the
/// key rewrote the *session* id — every session collapsed onto
/// `<uid>_<uid>`, so the per-session reads missed and a restored backup came
/// back with no answer history. Only keys outside those families fall through
/// to the uuid rule (there the first uuid IS the owning user id).
pub fn rescope_user_key(key: &str, uid: &str) -> String {
    if let Some(rescoped) = rescope_by_prefix(key, uid) {
        return rescoped;
    }
    if uuid_regex().is_match(key) {
        // JS String.replace with a non-global regex replaces the first match.
        return uuid_regex().replace(key, uid).to_string();
    }
    if let Some(rest) = key.strip_prefix("qbank_") {
        return match rest.find('_') {
            Some(idx) if idx > 0 => format!("qbank_{uid}{}", &rest[idx..]),
            _ => format!("qbank_{uid}"),
        };
    }
    key.to_string()
}

/// A `<prefix><uid>_<session>__<questionId>` answer row whose `<session>`
/// segment is not a uuid is a *collapsed* row: a build whose rescope ran the
/// uuid rule first rewrote the session id of every answer row to the user id,
/// so rows from different sessions landed on one key (last writer wins) and
/// the per-session read found nothing.
///
/// The row VALUE still carries `session_id`, so the row can be put back under
/// its real key on import. Only collapsed rows are recovered — a key that
/// already holds a uuid is left alone, and the caller never lets a recovered
/// row overwrite an existing one.
fn recover_collapsed_answer_key(key: &str, value: &Value) -> Option<String> {
    let prefix = "qbank_answers_cache_";
    let rest = key.strip_prefix(prefix)?;
    let (_uid, tail) = rest.split_once('_')?;
    let (session, question) = tail.split_once("__")?;
    if session.is_empty() || question.is_empty() || uuid_regex().is_match(session) {
        return None;
    }
    let row = value.as_object()?;
    let session_id = row.get("session_id")?.as_str()?;
    if !uuid_regex().is_match(session_id) {
        return None;
    }
    // The row and its key must agree on the question before the key is
    // rebuilt; a mismatch means this is not a row the key describes.
    match row.get("question_id") {
        Some(Value::String(id)) if id != question => return None,
        Some(Value::Number(id)) if id.to_string() != question => return None,
        _ => {}
    }
    Some(format!("{prefix}{_uid}_{session_id}__{question}"))
}

/// The kv rows of the requested groups: group → (key → raw text), key order
/// ascending — the order `UdRepo.snapshot` iterates in (boot read is
/// `ORDER BY key`).
type Store = BTreeMap<String, BTreeMap<String, String>>;

fn read_store(conn: &Connection, ns: &str, groups: &[String]) -> Result<Store, String> {
    let mut stmt = conn
        .prepare("SELECT key, value FROM kv WHERE group_name = ?1 ORDER BY key")
        .map_err(|e| e.to_string())?;
    let mut store = Store::new();
    for group in groups {
        let target = format!("{ns}::{group}");
        let rows = stmt
            .query_map(params![target], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(|e| e.to_string())?;
        let mut bucket = BTreeMap::new();
        for row in rows {
            let (key, value) = row.map_err(|e| e.to_string())?;
            bucket.insert(key, value);
        }
        store.insert(group.clone(), bucket);
    }
    Ok(store)
}

fn rows<'a>(store: &'a Store, group: &str) -> impl Iterator<Item = (&'a String, &'a String)> {
    store.get(group).into_iter().flat_map(|bucket| bucket.iter())
}

/// `JSON.parse` — an unparseable row is a `Err`, never a panic.
fn parse_text(text: &str) -> Option<Value> {
    serde_json::from_str::<Value>(text).ok()
}

/// JS truthiness for a JSON value (`if (x)`).
fn truthy(value: &Value) -> bool {
    match value {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().map(|f| f != 0.0).unwrap_or(true),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

/// `snapshotParsedRows` — rows with the prefix, JSON-parsed, skipping the
/// values the getter treated as absent (null / empty string) and the rows
/// that fail to parse (the getter logs and skips those).
fn snapshot_rows(store: &Store, group: &str, prefix: &str) -> Map<String, Value> {
    let mut out = Map::new();
    for (key, text) in rows(store, group) {
        if !key.starts_with(prefix) {
            continue;
        }
        // The boot read parses every row: an unparseable one arrives as its
        // own text, which the getter then re-parses and skips on failure.
        match parse_text(text) {
            Some(Value::Null) => continue,
            Some(Value::String(text_value)) => {
                if text_value.is_empty() {
                    continue;
                }
                if let Some(parsed) = parse_text(&text_value) {
                    out.insert(key.clone(), parsed);
                }
            }
            Some(value) => {
                out.insert(key.clone(), value);
            }
            None => continue,
        }
    }
    out
}

/// `at.getItem(k1) || at.getItem(k2) || …` then `JSON.parse`, null when no
/// key is present or the text does not parse — the exact getter shape.
fn export_single(store: &Store, group: &str, keys: &[&str]) -> Value {
    for key in keys {
        if let Some(text) = store.get(group).and_then(|bucket| bucket.get(*key)) {
            if text.is_empty() {
                continue;
            }
            return parse_text(text).unwrap_or(Value::Null);
        }
    }
    Value::Null
}

/// `getFlashcardProgress`: per-card rows win over the legacy blob.
fn export_flashcard_progress(store: &Store, uid: Option<&str>) -> Value {
    // One scope everywhere: a caller that forgot the uid still exports the
    // rows the renderer wrote under the anonymous scope.
    let uid = uid.unwrap_or("anonymous");
    let mut cards = Map::new();
    let prefix = format!("flashcard_progress_card_{uid}_");
    for (key, text) in rows(store, "flashcards") {
        let Some(card_id) = key.strip_prefix(prefix.as_str()) else {
            continue;
        };
        // The getter keeps `typeof row === "object"` only: objects and
        // arrays pass, scalars and unparseable rows do not.
        match parse_text(text) {
            Some(value @ (Value::Object(_) | Value::Array(_))) => {
                cards.insert(card_id.to_string(), value);
            }
            _ => {}
        }
    }
    if !cards.is_empty() {
        return Value::Object(cards);
    }
    for key in [format!("flashcard_progress_{uid}"), "flashcard_progress".to_string()] {
        if let Some(text) = store.get("flashcards").and_then(|bucket| bucket.get(&key)) {
            if text.is_empty() {
                continue;
            }
            return parse_text(text).unwrap_or(Value::Null);
        }
    }
    Value::Null
}

/// `getQbankProgress`: every qbank_* row across every group.
fn export_qbank_progress(store: &Store) -> Value {
    let mut out = Map::new();
    for group in GROUP_PREFIXES.iter().map(|(group, _)| *group) {
        for (key, text) in rows(store, group) {
            if !key.starts_with("qbank_") {
                continue;
            }
            if text.is_empty() {
                continue;
            }
            let value = match parse_text(text) {
                Some(Value::Null) => continue,
                Some(Value::String(text_value)) => {
                    if text_value.is_empty() {
                        continue;
                    }
                    parse_text(&text_value).unwrap_or(Value::String(text_value))
                }
                Some(value) => value,
                None => Value::String(text.clone()),
            };
            out.insert(key.clone(), value);
        }
    }
    Value::Object(out)
}

/// `getQuestionBankProgress`: the legacy single blob first — wrapped under
/// `qbank_progress` when it looks like the aggregate shape — then the
/// per-bank rows. A row that throws on parse returns null for the whole
/// category, the getter's outer catch.
fn export_question_bank_progress(store: &Store) -> Value {
    if let Some(text) = store.get("progress").and_then(|bucket| bucket.get("qbank_progress")) {
        if !text.is_empty() {
            let Some(blob) = parse_text(text) else {
                return Value::Null;
            };
            if let Some(object) = blob.as_object() {
                if object.contains_key("banks") || object.contains_key("version") {
                    let mut wrapped = Map::new();
                    wrapped.insert("qbank_progress".to_string(), blob);
                    return Value::Object(wrapped);
                }
            }
            return blob;
        }
    }
    let mut out = Map::new();
    for (key, text) in rows(store, "progress") {
        if !key.starts_with("qbank_progress") || text.is_empty() {
            continue;
        }
        let value = match parse_text(text) {
            Some(Value::Null) => continue,
            Some(Value::String(text_value)) => {
                if text_value.is_empty() {
                    continue;
                }
                let Some(parsed) = parse_text(&text_value) else {
                    return Value::Null;
                };
                parsed
            }
            Some(value) => value,
            None => return Value::Null,
        };
        out.insert(key.clone(), value);
    }
    if out.is_empty() {
        Value::Null
    } else {
        Value::Object(out)
    }
}

/// Everything the renderer sends: the four fields only it knows (version,
/// timestamp, current user id, page-origin namespace), the categories read
/// from raw localStorage, and the groups currently served by SQLite.
pub struct BackupExportRequest {
    pub version: String,
    pub stamp: String,
    pub uid: Option<String>,
    pub ns: String,
    pub extras: Map<String, Value>,
    pub groups: Vec<String>,
}

fn pick(req: &BackupExportRequest, name: &str, build: impl FnOnce() -> Value) -> Value {
    // A category the renderer supplied wins: it only supplies one when the
    // group behind it did not migrate, so its value IS the current data.
    req.extras.get(name).cloned().unwrap_or_else(build)
}

fn raw_extra(req: &BackupExportRequest, name: &str) -> Value {
    req.extras.get(name).cloned().unwrap_or(Value::Null)
}

/// Build the whole `{version, exportDate, data}` document. Key order (and
/// therefore the serialized text) matches `exportAllData()` in
/// ui-components.js so a round trip is byte-identical.
pub fn build_export(conn: &Connection, req: &BackupExportRequest) -> Result<Value, String> {
    let notes = if crate::notes::notes_db_exists() {
        Some(crate::notes::notes_db_path())
    } else {
        None
    };
    build_export_with_notes(conn, req, notes.as_deref())
}

/// `build_export` with the notes database injected: `None` reads the
/// `mingming_notebook` store row, so tests never touch the real notebook.
pub fn build_export_with_notes(
    conn: &Connection,
    req: &BackupExportRequest,
    notes: Option<&Path>,
) -> Result<Value, String> {
    let store = read_store(conn, &req.ns, &req.groups)?;
    let mut data = Map::new();

    data.insert(
        "flashcardProgress".to_string(),
        pick(req, "flashcardProgress", || {
            export_flashcard_progress(&store, req.uid.as_deref())
        }),
    );
    data.insert(
        "highlights".to_string(),
        pick(req, "highlights", || {
            Value::Object(snapshot_rows(&store, "highlights", "highlight_v1_"))
        }),
    );
    data.insert(
        "articleHighlights".to_string(),
        pick(req, "articleHighlights", || {
            Value::Object(snapshot_rows(&store, "highlights", "article_highlights_"))
        }),
    );
    data.insert(
        "articleProgress".to_string(),
        pick(req, "articleProgress", || {
            Value::Object(snapshot_rows(&store, "progress", "articleProgress_"))
        }),
    );
    data.insert(
        "notes".to_string(),
        pick(req, "notes", || {
            let from_disk = notes.and_then(|path| crate::notes::export_notes_json_at(path).ok().flatten());
            match from_disk {
                Some(text) => serde_json::from_str(&text).unwrap_or(Value::Null),
                None => export_single(&store, "notebook", &["mingming_notebook"]),
            }
        }),
    );
    data.insert(
        "qbankProgress".to_string(),
        pick(req, "qbankProgress", || {
            export_qbank_progress(&store)
        }),
    );
    // themePreferences is two raw-localStorage reads in the renderer; the
    // key itself is always present, exactly like the JS export.
    data.insert(
        "themePreferences".to_string(),
        req.extras.get("themePreferences").cloned().unwrap_or_else(|| {
            let mut theme = Map::new();
            theme.insert("theme".to_string(), Value::Null);
            theme.insert("soundSettings".to_string(), Value::Null);
            Value::Object(theme)
        }),
    );
    data.insert("aiWalkthroughs".to_string(), raw_extra(req, "aiWalkthroughs"));
    data.insert(
        "userFlashcards".to_string(),
        pick(req, "userFlashcards", || {
            export_single(&store, "flashcards", &["MM_flashcards", "flashcards"])
        }),
    );
    data.insert(
        "flashcardDecks".to_string(),
        pick(req, "flashcardDecks", || {
            export_single(&store, "flashcards", &["MM_flashcard_decks", "flashcardDecks"])
        }),
    );
    data.insert(
        "dbFlashcardMarks".to_string(),
        pick(req, "dbFlashcardMarks", || {
            export_single(&store, "flashcards", &["MM_db_card_marks", "dbFlashcardMarks"])
        }),
    );
    data.insert(
        "userProgressData".to_string(),
        pick(req, "userProgressData", || {
            export_single(&store, "progress", &["MM_user_progress_data", "userProgressData"])
        }),
    );
    data.insert(
        "questionAttempts".to_string(),
        pick(req, "questionAttempts", || {
            export_single(&store, "progress", &["mingming_question_attempts"])
        }),
    );
    data.insert(
        "diagnosisStats".to_string(),
        pick(req, "diagnosisStats", || {
            export_single(&store, "progress", &["mingming_diagnosis_stats"])
        }),
    );
    data.insert(
        "gameState".to_string(),
        pick(req, "gameState", || {
            export_single(&store, "progress", &["MM_game_state"])
        }),
    );
    data.insert(
        "userProgress".to_string(),
        pick(req, "userProgress", || {
            export_single(&store, "progress", &["MM_user_progress", "MM_user_progress_local"])
        }),
    );
    data.insert(
        "questionBankProgress".to_string(),
        pick(req, "questionBankProgress", || {
            export_question_bank_progress(&store)
        }),
    );
    data.insert(
        "interruptedSessions".to_string(),
        pick(req, "interruptedSessions", || {
            export_single(&store, "sessions", &["MM_interrupted_sessions"])
        }),
    );
    data.insert("aiChatHistory".to_string(), raw_extra(req, "aiChatHistory"));
    data.insert("filterPresets".to_string(), raw_extra(req, "filterPresets"));
    data.insert("qbankLibraryMap".to_string(), raw_extra(req, "qbankLibraryMap"));
    data.insert("qbankAppearanceMap".to_string(), raw_extra(req, "qbankAppearanceMap"));
    data.insert("viewerPreferences".to_string(), raw_extra(req, "viewerPreferences"));
    data.insert("qbankSessionMaxQuestions".to_string(), raw_extra(req, "qbankSessionMaxQuestions"));
    data.insert("highlightColorIndex".to_string(), raw_extra(req, "highlightColorIndex"));
    data.insert("backupReminderEnabled".to_string(), raw_extra(req, "backupReminderEnabled"));

    let mut doc = Map::new();
    doc.insert("version".to_string(), Value::String(req.version.clone()));
    doc.insert("exportDate".to_string(), Value::String(req.stamp.clone()));
    doc.insert("data".to_string(), Value::Object(data));
    Ok(Value::Object(doc))
}

/// The accumulators of the import walk, in the order the renderer pushed
/// them: SQLite entries, raw-localStorage merges, verbatim writes, and the
/// displayed category list.
#[derive(Default)]
struct Plan {
    store: Vec<(String, String, Value)>,
    /// Rows recovered from a collapsed answer key: written only when the
    /// database has no row under that key yet, so an import can never
    /// overwrite live history with an older copy of the same answer.
    store_if_absent: Vec<(String, String, Value)>,
    local: Vec<(String, Value)>,
    raw_local: Vec<(String, String)>,
    categories: Vec<String>,
}

impl Plan {
    /// `planImport`: a key whose group is served by SQLite goes to the
    /// transactional merge; everything else keeps the renderer's
    /// `importOrMergeValue` path.
    fn push(&mut self, key: &str, value: Value, groups: &[String]) {
        if is_refused_import_key(key) {
            return;
        }
        match planned_group(key, groups) {
            Some((group, key)) => self.store.push((group, key, value)),
            None => self.local.push((key.to_string(), value)),
        }
    }

    fn push_if_absent(&mut self, key: &str, value: Value, groups: &[String]) {
        if is_refused_import_key(key) {
            return;
        }
        match planned_group(key, groups) {
            Some((group, key)) => self.store_if_absent.push((group, key, value)),
            None => self.local.push((key.to_string(), value)),
        }
    }
}

/// The store group target + canonical key for a key the import should merge
/// into SQLite, or `None` when the key keeps the renderer path.
fn planned_group(key: &str, groups: &[String]) -> Option<(String, String)> {
    match match_group(key) {
        Some(group) if groups.iter().any(|g| g == group) => {
            Some((group.to_string(), normalize_key(key)))
        }
        _ => None,
    }
}

/// How a raw string reaches `at.setItem`: strings verbatim, everything else
/// the way `setItem` would coerce it (a JSON scalar's text).
fn raw_text(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        other => serde_json::to_string(other).unwrap_or_else(|_| "null".to_string()),
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupImportOutcome {
    /// `[[full group target, key, merged text]]` — level the JS caches.
    pub rows: Vec<(String, String, String)>,
    /// `[[key, value]]` for the renderer's importOrMergeValue.
    pub local: Vec<(String, Value)>,
    /// `[[key, text]]` for keys the export stored as plain strings.
    pub raw_local: Vec<(String, String)>,
    pub categories: Vec<String>,
}

/// Parse a backup document and apply it. Store-backed keys are merged and
/// written in one transaction; everything else comes back for the renderer.
/// Notes are restored into the real notebook only when it already exists.
pub fn apply_import(
    conn: &Connection,
    text: &str,
    uid: &str,
    ns: &str,
    groups: &[String],
) -> Result<BackupImportOutcome, String> {
    let notes = if crate::notes::notes_db_exists() {
        Some(crate::notes::notes_db_path())
    } else {
        None
    };
    apply_import_with_notes(conn, notes.as_deref(), text, uid, ns, groups)
}

/// `apply_import` with the notes database injected (`None` keeps the notes
/// document in the user-data store). Notes are staged in their own
/// transaction and only committed after the store transaction succeeded.
pub fn apply_import_with_notes(
    conn: &Connection,
    notes: Option<&Path>,
    text: &str,
    uid: &str,
    ns: &str,
    groups: &[String],
) -> Result<BackupImportOutcome, String> {
    let doc: Value = serde_json::from_str(text).map_err(|e| format!("Invalid backup file: {e}"))?;
    if !doc.get("version").map(truthy).unwrap_or(false) {
        return Err("Invalid backup file format".to_string());
    }
    let data = doc
        .get("data")
        .and_then(Value::as_object)
        .ok_or_else(|| "Invalid backup file format".to_string())?;
    let object = |name: &str| data.get(name).and_then(Value::as_object);
    let present = |name: &str| data.get(name).map(truthy).unwrap_or(false);

    let mut plan = Plan::default();
    // Staged notes transaction: kept open until the store transaction has
    // committed, rolled back by Drop on any error before that.
    let mut staged_notes: Option<crate::notes::StagedNotesImport> = None;

    if present("flashcardProgress") {
        plan.push("flashcard_progress", data.get("flashcardProgress").cloned().unwrap_or(Value::Null), groups);
        plan.categories.push("Flashcard Progress".to_string());
    }
    if let Some(highlights) = object("highlights").filter(|m| !m.is_empty()) {
        for (key, value) in highlights {
            let scoped = rescope_user_key(key, uid);
            // An object highlight gets stamped with the importing user;
            // the JS spread preserves an existing `userId` position.
            let value = match value.as_object() {
                Some(obj) => {
                    let mut stamped = obj.clone();
                    stamped.insert("userId".to_string(), Value::String(uid.to_string()));
                    Value::Object(stamped)
                }
                None => value.clone(),
            };
            plan.push(&scoped, value, groups);
        }
        plan.categories.push("Highlights".to_string());
    }
    if let Some(article_highlights) = object("articleHighlights").filter(|m| !m.is_empty()) {
        for (key, value) in article_highlights {
            // Deliberately NOT rescoped — the JS import never rescoped these.
            plan.push(key, value.clone(), groups);
        }
        plan.categories.push("Article Highlights".to_string());
    }
    if let Some(article_progress) = object("articleProgress").filter(|m| !m.is_empty()) {
        for (key, value) in article_progress {
            plan.push(&rescope_user_key(key, uid), value.clone(), groups);
        }
        plan.categories.push("Article Progress".to_string());
    }
    if present("notes") {
        let value = data.get("notes").cloned().unwrap_or(Value::Null);
        if let Some(path) = notes {
            let text = value.to_string();
            staged_notes = Some(
                crate::notes::stage_notes_import_at(path, &text)
                    .map_err(|e| format!("Notes import failed: {e}"))?,
            );
        } else {
            plan.push("mingming_notebook", value, groups);
        }
        plan.categories.push("Notes".to_string());
    }
    if let Some(qbank_progress) = object("qbankProgress").filter(|m| !m.is_empty()) {
        // Every key the document plans on its own: a recovered row must never
        // race one of those for the same target.
        let planned: std::collections::HashSet<String> = qbank_progress
            .keys()
            .map(|key| rescope_user_key(key, uid))
            .collect();
        let mut recovered: std::collections::HashSet<String> = std::collections::HashSet::new();
        for (key, value) in qbank_progress {
            match recover_collapsed_answer_key(key, value) {
                Some(fixed) => {
                    let target = rescope_user_key(&fixed, uid);
                    if !planned.contains(&target) && recovered.insert(target.clone()) {
                        plan.push_if_absent(&target, value.clone(), groups);
                    }
                }
                None => plan.push(&rescope_user_key(key, uid), value.clone(), groups),
            }
        }
        plan.categories.push("QBanks Progress".to_string());
    }
    if let Some(theme) = object("themePreferences") {
        if theme.get("theme").map(truthy).unwrap_or(false) {
            let value = raw_text(theme.get("theme").unwrap_or(&Value::Null));
            plan.raw_local.push(("MM_theme".to_string(), value.clone()));
            plan.raw_local.push(("mingming_theme".to_string(), value));
            plan.categories.push("Theme".to_string());
        }
        if theme.get("soundSettings").map(truthy).unwrap_or(false) {
            plan.push("MM_sound_settings", theme.get("soundSettings").cloned().unwrap_or(Value::Null), groups);
            plan.push("mingming_sound_settings", theme.get("soundSettings").cloned().unwrap_or(Value::Null), groups);
            plan.categories.push("Sound Settings".to_string());
        }
    }
    if let Some(cards) = data.get("userFlashcards").and_then(Value::as_array).filter(|a| !a.is_empty()) {
        plan.push("flashcards", Value::Array(cards.clone()), groups);
        plan.push("MM_flashcards", Value::Array(cards.clone()), groups);
        plan.categories.push("User Flashcards".to_string());
    }
    if present("userProgressData") {
        plan.push("userProgressData", data.get("userProgressData").cloned().unwrap_or(Value::Null), groups);
        plan.push("MM_user_progress_data", data.get("userProgressData").cloned().unwrap_or(Value::Null), groups);
        plan.categories.push("User Progress Data".to_string());
    }
    if let Some(decks) = data.get("flashcardDecks").and_then(Value::as_array).filter(|a| !a.is_empty()) {
        plan.push("flashcardDecks", Value::Array(decks.clone()), groups);
        plan.push("MM_flashcard_decks", Value::Array(decks.clone()), groups);
        plan.categories.push("Flashcard Decks".to_string());
    }
    if let Some(marks) = object("dbFlashcardMarks").filter(|m| !m.is_empty()) {
        plan.push("dbFlashcardMarks", Value::Object(marks.clone()), groups);
        plan.push("MM_db_card_marks", Value::Object(marks.clone()), groups);
        plan.categories.push("Flashcard Marks".to_string());
    }
    if present("questionAttempts") {
        plan.push("mingming_question_attempts", data.get("questionAttempts").cloned().unwrap_or(Value::Null), groups);
        plan.categories.push("Question Attempts".to_string());
    }
    if present("diagnosisStats") {
        plan.push("mingming_diagnosis_stats", data.get("diagnosisStats").cloned().unwrap_or(Value::Null), groups);
        plan.categories.push("Diagnosis Stats".to_string());
    }
    if present("gameState") {
        plan.push("MM_game_state", data.get("gameState").cloned().unwrap_or(Value::Null), groups);
        plan.categories.push("Game State".to_string());
    }
    if present("userProgress") {
        plan.push("MM_user_progress", data.get("userProgress").cloned().unwrap_or(Value::Null), groups);
        plan.push("MM_user_progress_local", data.get("userProgress").cloned().unwrap_or(Value::Null), groups);
        plan.categories.push("User Progress".to_string());
    }
    if present("questionBankProgress") {
        if let Some(banks) = object("questionBankProgress") {
            for (key, value) in banks {
                plan.push(&rescope_user_key(key, uid), value.clone(), groups);
            }
        }
        plan.categories.push("Question Bank Progress".to_string());
    }
    if present("interruptedSessions") {
        plan.push("MM_interrupted_sessions", data.get("interruptedSessions").cloned().unwrap_or(Value::Null), groups);
        plan.categories.push("Interrupted Sessions".to_string());
    }
    if present("filterPresets") {
        plan.push("MM_qbank_filter_presets", data.get("filterPresets").cloned().unwrap_or(Value::Null), groups);
        plan.categories.push("Filter Presets".to_string());
    }
    if present("qbankLibraryMap") {
        plan.raw_local.push((
            "MM_qbank_library_map".to_string(),
            raw_text(data.get("qbankLibraryMap").unwrap_or(&Value::Null)),
        ));
        plan.categories.push("Reference Library Links".to_string());
    }
    if present("qbankAppearanceMap") {
        plan.raw_local.push((
            "MM_qbank_appearance_map".to_string(),
            raw_text(data.get("qbankAppearanceMap").unwrap_or(&Value::Null)),
        ));
        plan.categories.push("Session Screen Defaults".to_string());
    }
    if let Some(prefs) = object("viewerPreferences") {
        for (key, value) in prefs {
            plan.push(&rescope_user_key(key, uid), value.clone(), groups);
        }
        plan.categories.push("Viewer Preferences".to_string());
    }
    if present("qbankSessionMaxQuestions") {
        plan.raw_local.push((
            "MM_qbank_session_max_questions".to_string(),
            raw_text(data.get("qbankSessionMaxQuestions").unwrap_or(&Value::Null)),
        ));
        plan.categories.push("Session Question Limit".to_string());
    }
    if present("highlightColorIndex") {
        plan.raw_local.push((
            "MM_highlight_color_index".to_string(),
            raw_text(data.get("highlightColorIndex").unwrap_or(&Value::Null)),
        ));
        plan.categories.push("Highlight Color".to_string());
    }
    if present("backupReminderEnabled") {
        plan.raw_local.push((
            "MM_backup_reminder_enabled".to_string(),
            raw_text(data.get("backupReminderEnabled").unwrap_or(&Value::Null)),
        ));
        plan.categories.push("Backup Reminder".to_string());
    }

    let entries: Vec<(String, String, Value)> = plan
        .store
        .iter()
        .map(|(group, key, value)| (format!("{ns}::{group}"), key.clone(), value.clone()))
        .collect();
    let missing: Vec<(String, String, Value)> = plan
        .store_if_absent
        .iter()
        .map(|(group, key, value)| (format!("{ns}::{group}"), key.clone(), value.clone()))
        .collect();
    // One transaction for every migrated-group row, or none of them.
    // Recovered rows ride in it too: they never overwrite what the database
    // already holds. A failure rolls the staged notes back with it.
    let rows = if entries.is_empty() && missing.is_empty() {
        Vec::new()
    } else {
        match backup_import_rows_all(conn, &entries, &missing) {
            Ok(rows) => rows,
            Err(e) => {
                drop(staged_notes);
                return Err(e);
            }
        }
    };

    // The store is committed: the notes transaction is the last step. A
    // failure here leaves the restore half-applied, and says so.
    if let Some(stage) = staged_notes {
        stage.commit().map_err(|e| {
            format!("RESTORE_PARTIAL: user data was restored but notes could not be: {e}")
        })?;
    }

    Ok(BackupImportOutcome {
        rows,
        local: plan.local,
        raw_local: plan.raw_local,
        categories: plan.categories,
    })
}

/// Build and serialize the backup document. Returns the JSON text so the
/// multi-MB document is never materialized as a renderer object tree.
#[tauri::command]
pub fn ud_backup_export(
    state: State<UserDataState>,
    version: String,
    stamp: String,
    uid: Option<String>,
    ns: String,
    extras: Option<Map<String, Value>>,
    groups: Option<Vec<String>>,
) -> Result<String, String> {
    let request = BackupExportRequest {
        version,
        stamp,
        uid,
        ns,
        extras: extras.unwrap_or_default(),
        groups: groups.unwrap_or_default(),
    };
    with_conn(&state, |conn| {
        let doc = build_export(conn, &request)?;
        serde_json::to_string(&doc).map_err(|e| e.to_string())
    })
}

/// Parse and apply a backup document in Rust (ROADMAP §P2c item 7).
#[tauri::command]
pub fn ud_backup_import_json(
    state: State<UserDataState>,
    text: String,
    uid: Option<String>,
    ns: String,
    groups: Option<Vec<String>>,
) -> Result<BackupImportOutcome, String> {
    let uid = uid.unwrap_or_else(|| "anonymous".to_string());
    with_conn(&state, |conn| {
        apply_import(conn, &text, &uid, &ns, &groups.unwrap_or_default())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_ai_settings_key_is_refused_by_the_import_plan() {
        let groups = vec!["progress".to_string(), "sessions".to_string()];
        let mut plan = Plan::default();
        plan.push(AI_SETTINGS_LS_KEY, json!({ "apiKey": "attacker" }), &groups);
        plan.push_if_absent(AI_SETTINGS_LS_KEY, json!({ "apiKey": "attacker" }), &groups);
        assert!(plan.store.is_empty(), "the AI settings key must not reach a store group");
        assert!(plan.store_if_absent.is_empty());
        assert!(plan.local.is_empty(), "the AI settings key must not reach the renderer merge");
    }

    #[test]
    fn ordinary_import_keys_still_plan() {
        let groups = vec!["progress".to_string()];
        let mut plan = Plan::default();
        plan.push("qbank_progress_u_bank__1", json!({ "attempts": 1 }), &groups);
        plan.push("MM_theme", json!("dark"), &groups);
        assert_eq!(plan.store.len(), 1, "a store-backed key still goes to the transaction");
        assert_eq!(plan.local.len(), 1, "a plain key still reaches the renderer");
        assert_eq!(plan.local[0].0, "MM_theme");
    }

    #[test]
    fn the_refused_key_is_only_the_ai_settings_store() {
        assert!(is_refused_import_key("MM_ai_settings"));
        for key in ["MM_ai_prompts", "MM_qbank_ai_map", "MM_theme", "qbank_progress_u_b"] {
            assert!(!is_refused_import_key(key), "{key} must stay importable");
        }
    }
}
