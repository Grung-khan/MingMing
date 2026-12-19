// backup.rs tests — ROADMAP §P2c item 7: the backup document is built and
// applied in Rust, and it must round-trip losslessly. The fixtures are the
// rows a real user-data store holds (canonical `qbank_*` keys, uuid-scoped
// highlight keys, per-card flashcard rows, the aggregate blob), so a
// category that stops being exported fails here rather than in the app.
//
// The group list is the plain set of migrated groups; `ns` is the page-origin
// namespace the renderer prefixes every store group with.

use mingming_lib::backup::{
    apply_import_with_notes, build_export_with_notes, match_group, normalize_key, rescope_user_key,
    BackupExportRequest, BackupImportOutcome,
};
use rusqlite::Connection;
use serde_json::{json, Map, Value};

const NS: &str = "http://localhost:5123";
const UID: &str = "11111111-2222-3333-4444-555555555555";
const OTHER_UID: &str = "99999999-8888-7777-6666-555555555555";

const GROUPS: &[&str] = &["highlights", "progress", "answers", "sessions", "flashcards", "notebook"];

fn groups() -> Vec<String> {
    GROUPS.iter().map(|g| g.to_string()).collect()
}

fn empty_store() -> Connection {
    let dir = std::env::temp_dir().join(format!(
        "mingming-backup-test-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let conn = Connection::open(dir.join("user-data.sqlite")).unwrap();
    conn.execute_batch(
        "CREATE TABLE kv (
             group_name TEXT NOT NULL,
             key        TEXT NOT NULL,
             value      TEXT NOT NULL,
             updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now')),
             PRIMARY KEY (group_name, key)
         );",
    )
    .unwrap();
    conn
}

/// A seeded store: one row family per exported category, in the keys and
/// shapes the renderer writes.
fn seeded_store() -> Connection {
    let conn = empty_store();
    let rows: Vec<(&str, String, &str)> = vec![
        (
            "highlights",
            format!("highlight_v1_{UID}_doc-1"),
            r#"{"id":"h1","text":"note","createdAt":1,"userId":"11111111-2222-3333-4444-555555555555"}"#,
        ),
        (
            "highlights",
            format!("article_highlights_{UID}_art-1"),
            r#"{"id":"ah1","text":"art"}"#,
        ),
        (
            "progress",
            format!("articleProgress_{UID}_art-1"),
            r#"{"scroll":42}"#,
        ),
        (
            "progress",
            format!("qbank_progress_{UID}_bank-1"),
            r#"{"answered":7,"correct":5}"#,
        ),
        ("progress", "mingming_question_attempts".to_string(), r#"{"q1":[1,2]}"#),
        ("progress", "mingming_diagnosis_stats".to_string(), r#"{"dx":{"a":1}}"#),
        ("progress", "MM_game_state".to_string(), r#"{"xp":11}"#),
        ("progress", "MM_user_progress".to_string(), r#"{"streak":3}"#),
        ("progress", "MM_user_progress_data".to_string(), r#"{"daily":{"1":4}}"#),
        (
            "answers",
            format!("qbank_answers_cache_{UID}_bank-1"),
            r#"{"a1":{"picked":"B"}}"#,
        ),
        (
            "flashcards",
            format!("flashcard_progress_card_{UID}_card-1"),
            r#"{"box":2,"due":10}"#,
        ),
        ("flashcards", "MM_flashcards".to_string(), r#"[{"id":"f1","front":"q"}]"#),
        ("flashcards", "MM_flashcard_decks".to_string(), r#"[{"id":"d1","name":"Deck"}]"#),
        ("flashcards", "MM_db_card_marks".to_string(), r#"{"f1":"star"}"#),
        ("sessions", "MM_interrupted_sessions".to_string(), r#"{"s1":{"at":5}}"#),
        ("notebook", "mingming_notebook".to_string(), r#"{"notes":[{"id":"n1"}]}"#),
    ];
    for (group, key, value) in rows {
        conn.execute(
            "INSERT INTO kv (group_name, key, value) VALUES (?1, ?2, ?3)",
            rusqlite::params![format!("{NS}::{group}"), key, value],
        )
        .unwrap();
    }
    conn
}

fn extras() -> Map<String, Value> {
    let mut extras = Map::new();
    extras.insert("themePreferences".to_string(), json!({"theme":"dark","soundSettings":{"volume":5}}));
    extras.insert("aiWalkthroughs".to_string(), json!({"w1":{"steps":2}}));
    extras.insert("aiChatHistory".to_string(), Value::Null);
    extras.insert("filterPresets".to_string(), json!({"p1":[1,2]}));
    extras.insert("viewerPreferences".to_string(), json!({"viewer-pref-doc-1":{"zoom":1.5}}));
    extras.insert("highlightColorIndex".to_string(), json!("2"));
    extras.insert("backupReminderEnabled".to_string(), json!("true"));
    extras
}

fn export_request(stamp: &str) -> BackupExportRequest {
    BackupExportRequest {
        version: "2.0.0".to_string(),
        stamp: stamp.to_string(),
        uid: Some(UID.to_string()),
        ns: NS.to_string(),
        extras: extras(),
        groups: groups(),
    }
}

fn text_of(value: &Value) -> String {
    serde_json::to_string(value).unwrap()
}

/// Export without a notebook: the notes category comes from the store, so
/// these tests never read the real notes.db.
fn export(conn: &Connection, stamp: &str) -> Value {
    build_export_with_notes(conn, &export_request(stamp), None).unwrap()
}

/// Import without a notebook: the notes document stays in the store.
fn import(conn: &Connection, text: &str, uid: &str) -> Result<BackupImportOutcome, String> {
    apply_import_with_notes(conn, None, text, uid, NS, &groups())
}

#[test]
fn group_routing_matches_the_renderer() {
    // Every canonical family lands in the group the JS repository assigns.
    assert_eq!(match_group("highlight_v1_x"), Some("highlights"));
    assert_eq!(match_group("article_highlights_x"), Some("highlights"));
    assert_eq!(match_group("qbank_progress_u_b"), Some("progress"));
    assert_eq!(match_group("MM_user_progress"), Some("progress"));
    assert_eq!(match_group("MM_user_progress_local"), Some("progress"));
    assert_eq!(match_group("qbank_answers_cache_u_b"), Some("answers"));
    assert_eq!(match_group("MM_interrupted_sessions"), Some("sessions"));
    assert_eq!(match_group("flashcard_progress_card_u_c"), Some("flashcards"));
    assert_eq!(match_group("MM_flashcard_decks"), Some("flashcards"));
    assert_eq!(match_group("dbFlashcardMarks"), Some("flashcards"));
    assert_eq!(match_group("mingming_notebook"), Some("notebook"));
    // Keys that belong to no group stay in the renderer's hands.
    assert_eq!(match_group("MM_theme"), None);
    assert_eq!(match_group("MM_sound_settings"), None);
    assert_eq!(match_group("userProgressData"), None);
    assert_eq!(match_group("viewer-pref-doc-1"), None);
    // normalize_key is identity (legacy key rename retired).
    assert_eq!(normalize_key("qbank_progress_u_b"), "qbank_progress_u_b");
}

#[test]
fn rescope_matches_rescopeuserkey() {
    // A key carrying a uuid has the uuid swapped out (first match only).
    assert_eq!(
        rescope_user_key(&format!("highlight_v1_{UID}_doc"), "user-2"),
        "highlight_v1_user-2_doc"
    );
    assert_eq!(
        rescope_user_key(&format!("articleProgress_{UID}_a1"), "user-2"),
        "articleProgress_user-2_a1"
    );
    // No uuid: the user id goes right after the known prefix, before the
    // `_`-separated remainder.
    // The known-prefix list wins over the generic qbank_ branch, and a
    // remainder with no `_` leaves just the prefix + user id — exactly what
    // the JS `-1 === s` branch does.
    assert_eq!(
        rescope_user_key("qbank_progress_old-uid_bank-1", "user-2"),
        "qbank_progress_user-2_bank-1"
    );
    assert_eq!(
        rescope_user_key("qbank_session_cache_old_uid_bank", "user-2"),
        "qbank_session_cache_user-2_uid_bank"
    );
    // ... and the generic qbank_ branch only sees keys the list above missed.
    assert_eq!(
        rescope_user_key("qbank_quiz_sid_old_uid", "user-2"),
        "qbank_user-2_sid_old_uid"
    );
    // A `<prefix>` with no remainder at all is just the prefix + user id.
    assert_eq!(rescope_user_key("highlight_v1_", "user-2"), "highlight_v1_user-2");
    assert_eq!(rescope_user_key("qbank_", "user-2"), "qbank_user-2");
    // Unknown keys are untouched.
    assert_eq!(rescope_user_key("MM_theme", "user-2"), "MM_theme");
    assert_eq!(rescope_user_key("viewer-pref-doc", "user-2"), "viewer-pref-doc");
}

#[test]
fn the_export_covers_every_progress_category() {
    let conn = seeded_store();
    let doc = export(&conn, "2026-10-26T00:00:00.000Z");
    let text = text_of(&doc);
    assert!(text.starts_with(r#"{"version":"2.0.0","exportDate":"#), "{text}");
    let data = doc.get("data").and_then(Value::as_object).unwrap();

    // Same keys, same order as `exportAllData()` in ui-components.js.
    let keys: Vec<&str> = data.keys().map(String::as_str).collect();
    assert_eq!(
        keys,
        vec![
            "flashcardProgress",
            "highlights",
            "articleHighlights",
            "articleProgress",
            "notes",
            "qbankProgress",
            "themePreferences",
            "aiWalkthroughs",
            "userFlashcards",
            "flashcardDecks",
            "dbFlashcardMarks",
            "userProgressData",
            "questionAttempts",
            "diagnosisStats",
            "gameState",
            "userProgress",
            "questionBankProgress",
            "interruptedSessions",
            "aiChatHistory",
            "filterPresets",
            "qbankLibraryMap",
            "qbankAppearanceMap",
            "viewerPreferences",
            "qbankSessionMaxQuestions",
            "highlightColorIndex",
            "backupReminderEnabled",
        ]
    );

    // Per-card rows win over the legacy blob, keyed by the id after the prefix.
    assert_eq!(data["flashcardProgress"]["card-1"], json!({"box":2,"due":10}));
    // Highlight rows are keyed by their full store key.
    assert_eq!(data["highlights"][format!("highlight_v1_{UID}_doc-1")]["text"], json!("note"));
    assert_eq!(
        data["articleHighlights"][format!("article_highlights_{UID}_art-1")]["text"],
        json!("art")
    );
    assert_eq!(data["articleProgress"][format!("articleProgress_{UID}_art-1")]["scroll"], json!(42));
    assert_eq!(data["notes"]["notes"][0]["id"], json!("n1"));
    // The qbank_* sweep picks up every store row of that family.
    let qbank = data["qbankProgress"].as_object().unwrap();
    assert!(qbank.contains_key(&format!("qbank_progress_{UID}_bank-1")));
    assert!(qbank.contains_key(&format!("qbank_answers_cache_{UID}_bank-1")));
    assert!(!qbank.contains_key("MM_user_progress"), "only qbank_* rows belong here");
    // themePreferences comes from extras; the two members keep their names.
    assert_eq!(data["themePreferences"]["theme"], json!("dark"));
    assert_eq!(data["themePreferences"]["soundSettings"]["volume"], json!(5));
    // Single-key categories.
    assert_eq!(data["userFlashcards"][0]["id"], json!("f1"));
    assert_eq!(data["flashcardDecks"][0]["name"], json!("Deck"));
    assert_eq!(data["dbFlashcardMarks"]["f1"], json!("star"));
    assert_eq!(data["userProgressData"]["daily"]["1"], json!(4));
    assert_eq!(data["questionAttempts"]["q1"], json!([1, 2]));
    assert_eq!(data["diagnosisStats"]["dx"]["a"], json!(1));
    assert_eq!(data["gameState"]["xp"], json!(11));
    assert_eq!(data["userProgress"]["streak"], json!(3));
    assert_eq!(data["interruptedSessions"]["s1"]["at"], json!(5));
    // No legacy blob, so questionBankProgress is the row map.
    assert_eq!(data["questionBankProgress"][format!("qbank_progress_{UID}_bank-1")]["answered"], json!(7));
    // Raw localStorage values pass through untouched.
    assert_eq!(data["filterPresets"]["p1"], json!([1, 2]));
    assert_eq!(data["highlightColorIndex"], json!("2"));
    assert_eq!(data["backupReminderEnabled"], json!("true"));
}

#[test]
fn a_backup_without_a_uid_still_exports_flashcard_rows() {
    // SEC-7: the renderer scopes flashcard progress to "anonymous" when no
    // user id is written. A caller that forgot to pass the uid must still
    // export those rows instead of silently producing an empty category.
    let conn = empty_store();
    conn.execute(
        "INSERT INTO kv (group_name, key, value) VALUES (?1, ?2, ?3)",
        rusqlite::params![
            format!("{NS}::flashcards"),
            "flashcard_progress_card_anonymous_card-9",
            r#"{"box":3,"due":42}"#
        ],
    )
    .unwrap();
    let mut request = export_request("stamp");
    request.uid = None;
    let doc = build_export_with_notes(&conn, &request, None).unwrap();
    assert_eq!(
        doc["data"]["flashcardProgress"]["card-9"],
        json!({"box":3,"due":42}),
        "anonymous card rows must be exported when uid is None"
    );
}

#[test]
fn a_backup_without_a_uid_keeps_the_legacy_blob_fallback() {
    let conn = empty_store();
    conn.execute(
        "INSERT INTO kv (group_name, key, value) VALUES (?1, ?2, ?3)",
        rusqlite::params![
            format!("{NS}::flashcards"),
            "flashcard_progress",
            r#"{"card-1":{"box":1}}"#
        ],
    )
    .unwrap();
    let mut request = export_request("stamp");
    request.uid = None;
    let doc = build_export_with_notes(&conn, &request, None).unwrap();
    assert_eq!(doc["data"]["flashcardProgress"]["card-1"], json!({"box":1}));
}

#[test]
fn an_unmigrated_group_falls_back_to_the_renderer_value() {
    // `groups: []` is the web/PWA shape: nothing is served from SQLite, so
    // every category arrives in extras and the export must echo them.
    let conn = seeded_store();
    let mut request = export_request("stamp");
    request.groups = Vec::new();
    request.extras.insert(
        "highlights".to_string(),
        json!({"highlight_v1_u_doc":{"id":"from-ls"}}),
    );
    let doc = build_export_with_notes(&conn, &request, None).unwrap();
    assert_eq!(doc["data"]["highlights"]["highlight_v1_u_doc"]["id"], json!("from-ls"));
    // Categories the renderer did not supply have no store to read from.
    assert_eq!(doc["data"]["notes"], Value::Null);
}

#[test]
fn a_legacy_progress_blob_is_wrapped_like_the_getter_did() {
    let conn = empty_store();
    conn.execute(
        "INSERT INTO kv (group_name, key, value) VALUES (?1, ?2, ?3)",
        rusqlite::params![
            format!("{NS}::progress"),
            "qbank_progress",
            r#"{"version":2,"banks":{"b1":{"answered":3}}}"#
        ],
    )
    .unwrap();
    let doc = export(&conn, "stamp");
    assert_eq!(doc["data"]["questionBankProgress"]["qbank_progress"]["version"], json!(2));
}

#[test]
fn export_import_export_is_lossless() {
    let source = seeded_store();
    let stamp = "2026-10-26T00:00:00.000Z";
    let first = export(&source, stamp);

    // Import into a fresh store, same user — the round trip a user performs
    // when they restore a backup on a reinstalled app.
    let target = empty_store();
    let outcome = import(&target, &text_of(&first), UID).unwrap();

    // Every category the document carried is reported once.
    let expected_categories = vec![
        "Flashcard Progress",
        "Highlights",
        "Article Highlights",
        "Article Progress",
        "Notes",
        "QBanks Progress",
        "Theme",
        "Sound Settings",
        "User Flashcards",
        "User Progress Data",
        "Flashcard Decks",
        "Flashcard Marks",
        "Question Attempts",
        "Diagnosis Stats",
        "Game State",
        "User Progress",
        "Question Bank Progress",
        "Interrupted Sessions",
        "Filter Presets",
        "Viewer Preferences",
        "Highlight Color",
        "Backup Reminder",
    ];
    assert_eq!(outcome.categories, expected_categories);
    // Store-backed keys merged in Rust; raw-localStorage keys came back for
    // the renderer.
    assert!(!outcome.rows.is_empty(), "the migrated rows must be written here");
    assert!(outcome
        .raw_local
        .iter()
        .any(|(k, v)| k == "MM_theme" && v == "dark"));
    assert!(outcome
        .raw_local
        .iter()
        .any(|(k, v)| k == "MM_highlight_color_index" && v == "2"));

    // Restoring the same backup a second time must be a no-op: the notes
    // restore is keyed by stable id and every merged row is idempotent.
    let again = import(&target, &text_of(&first), UID).unwrap();
    assert_eq!(again.categories, expected_categories);

    let second = export(&target, stamp);
    assert_eq!(
        text_of(&first),
        text_of(&second),
        "export → import twice → export must reproduce the same document"
    );
}

#[test]
fn importing_as_another_user_rescopes_every_key() {
    let source = seeded_store();
    let first = export(&source, "stamp");
    let target = empty_store();
    let outcome = import(&target, &text_of(&first), OTHER_UID).unwrap();

    let mut keys: Vec<&str> = outcome.rows.iter().map(|(_, k, _)| k.as_str()).collect();
    keys.sort();
    assert!(keys.contains(&format!("qbank_answers_cache_{OTHER_UID}_bank-1").as_str()));
    assert!(keys.contains(&format!("highlight_v1_{OTHER_UID}_doc-1").as_str()));
    // Article highlights are the one family the JS import never rescoped
    // (planImport(key) directly), so they keep the source spelling.
    assert!(
        !keys
            .iter()
            .any(|k| k.contains(UID) && !k.starts_with("article_highlights_")),
        "no rescoped key may keep the source user id: {keys:?}"
    );
    assert!(keys.contains(&format!("article_highlights_{UID}_art-1").as_str()));
    // A highlight object is stamped with the importing user.
    let highlight = outcome
        .rows
        .iter()
        .find(|(_, k, _)| k.starts_with("highlight_v1_"))
        .map(|(_, _, v)| v.clone())
        .unwrap();
    let parsed: Value = serde_json::from_str(&highlight).unwrap();
    assert_eq!(parsed["userId"], json!(OTHER_UID));
}

#[test]
fn session_scoped_keys_keep_their_session_id_through_rescope() {
    // The 0.13.x import bug: the uuid rule ran first, so the SESSION uuid in
    // these keys was replaced by the user id and every session collapsed onto
    // `<uid>_<uid>`. The session id must survive, whoever imports.
    let session = "014fe866-9824-41c4-a638-ef1e07268fd2";
    let answers = |uid: &str| format!("qbank_answers_cache_{uid}_{session}__2135");
    assert_eq!(rescope_user_key(&answers(UID), UID), answers(UID), "same user: identity");
    assert_eq!(
        rescope_user_key(&answers(UID), OTHER_UID),
        answers(OTHER_UID),
        "another user: only the uid segment moves"
    );
    assert_eq!(
        rescope_user_key(&answers("anonymous"), "anonymous"),
        answers("anonymous"),
        "a non-uuid uid still leaves the session id alone"
    );
    for family in ["qbank_session_qorder_", "qbank_session_time_"] {
        let key = format!("{family}{UID}_{session}");
        assert_eq!(
            rescope_user_key(&key, OTHER_UID),
            format!("{family}{OTHER_UID}_{session}"),
            "{family} lost its session id"
        );
    }
    // Session cache + progress rows stay uid-scoped, bank id intact.
    assert_eq!(
        rescope_user_key("qbank_session_cache_anonymous", "anonymous"),
        "qbank_session_cache_anonymous"
    );
    assert_eq!(
        rescope_user_key(&format!("qbank_progress_{UID}_uworld-step2-2025__2135"), OTHER_UID),
        format!("qbank_progress_{OTHER_UID}_uworld-step2-2025__2135")
    );
}

#[test]
fn a_collapsed_answer_row_is_restored_from_its_own_session_id() {
    let session = "014fe866-9824-41c4-a638-ef1e07268fd2";
    let row = |question: &str, correct: bool| {
        json!({
            "session_id": session,
            "question_id": question,
            "is_correct": correct
        })
    };
    let doc = json!({
        "version": "2.0.0",
        "data": {
            "qbankProgress": {
                // Collapsed by the buggy import: session segment is the uid.
                "qbank_answers_cache_anonymous_anonymous__2140": row("2140", true),
                // Unrecoverable shape (no session_id in the value): imported
                // as-is instead of being dropped.
                "qbank_answers_cache_anonymous_anonymous__2142": json!({"question_id": "2142"})
            }
        }
    });
    let conn = empty_store();
    let outcome = import(&conn, &text_of(&doc), UID).unwrap();
    assert_eq!(outcome.categories, vec!["QBanks Progress"]);

    let stored = |key: &str| -> Option<String> {
        conn.query_row(
            "SELECT value FROM kv WHERE group_name = ?1 AND key = ?2",
            rusqlite::params![format!("{NS}::answers"), key],
            |r| r.get(0),
        )
        .ok()
    };
    let recovered = stored(&format!("qbank_answers_cache_{UID}_{session}__2140"))
        .expect("the row must come back under its real session id");
    let parsed: Value = serde_json::from_str(&recovered).unwrap();
    assert_eq!(parsed["is_correct"], json!(true));
    assert_eq!(
        stored("qbank_answers_cache_anonymous_anonymous__2140"),
        None,
        "the collapsed duplicate must not be written"
    );
    assert!(
        stored(&format!("qbank_answers_cache_{UID}_anonymous__2142")).is_some(),
        "a row with no session_id keeps its key (rescoped) instead of vanishing"
    );
}

#[test]
fn a_recovered_row_never_overwrites_live_history() {
    let session = "014fe866-9824-41c4-a638-ef1e07268fd2";
    let conn = empty_store();
    let live_key = format!("qbank_answers_cache_{UID}_{session}__2141");
    conn.execute(
        "INSERT INTO kv (group_name, key, value) VALUES (?1, ?2, ?3)",
        rusqlite::params![
            format!("{NS}::answers"),
            live_key,
            r#"{"session_id":"014fe866-9824-41c4-a638-ef1e07268fd2","question_id":"2141","is_correct":false}"#
        ],
    )
    .unwrap();
    let doc = json!({
        "version": "2.0.0",
        "data": {
            "qbankProgress": {
                "qbank_answers_cache_anonymous_anonymous__2141": {
                    "session_id": session,
                    "question_id": "2141",
                    "is_correct": true
                }
            }
        }
    });
    import(&conn, &text_of(&doc), UID).unwrap();
    let stored: String = conn
        .query_row(
            "SELECT value FROM kv WHERE group_name = ?1 AND key = ?2",
            rusqlite::params![format!("{NS}::answers"), format!("qbank_answers_cache_{UID}_{session}__2141")],
            |r| r.get(0),
        )
        .unwrap();
    let parsed: Value = serde_json::from_str(&stored).unwrap();
    assert_eq!(parsed["is_correct"], json!(false), "the stored answer wins");
}

#[test]
fn a_backup_of_a_collapsed_store_round_trips_into_session_rows() {
    // A user whose only backup was taken AFTER a buggy import: every answer
    // row is collapsed in the file, but each row still carries session_id.
    // Importing it must rebuild the per-session rows and export them back.
    let session = "014fe866-9824-41c4-a638-ef1e07268fd2";
    let conn = empty_store();
    conn.execute(
        "INSERT INTO kv (group_name, key, value) VALUES (?1, ?2, ?3)",
        rusqlite::params![
            format!("{NS}::answers"),
            "qbank_answers_cache_anonymous_anonymous__2135",
            format!(
                r#"{{"session_id":"{session}","question_id":"2135","is_correct":true,"answered_at":"2026-10-20T12:42:45.365Z"}}"#
            )
        ],
    )
    .unwrap();
    let source = export(&conn, "stamp");
    assert!(
        source["data"]["qbankProgress"]
            .as_object()
            .unwrap()
            .contains_key("qbank_answers_cache_anonymous_anonymous__2135"),
        "the export keeps whatever the store holds"
    );

    let target = empty_store();
    import(&target, &text_of(&source), "anonymous").unwrap();
    let restored: String = target
        .query_row(
            "SELECT value FROM kv WHERE group_name = ?1 AND key = ?2",
            rusqlite::params![
                format!("{NS}::answers"),
                format!("qbank_answers_cache_anonymous_{session}__2135")
            ],
            |r| r.get(0),
        )
        .expect("the import must restore the session-scoped row");
    let parsed: Value = serde_json::from_str(&restored).unwrap();
    assert_eq!(parsed["is_correct"], json!(true));
}

#[test]
fn a_malformed_document_is_rejected_without_writing() {
    let conn = empty_store();
    assert!(import(&conn, "not json", UID).is_err());
    assert!(import(&conn, r#"{"data":{}}"#, UID).is_err());
    assert!(import(&conn, r#"{"version":"2.0.0"}"#, UID).is_err());
    let count: i64 = conn
        .query_row("SELECT COUNT(*) FROM kv", [], |r| r.get(0))
        .unwrap();
    assert_eq!(count, 0, "a rejected document must leave the store untouched");
}

#[test]
fn import_merges_instead_of_overwriting() {
    let conn = empty_store();
    conn.execute(
        "INSERT INTO kv (group_name, key, value) VALUES (?1, ?2, ?3)",
        rusqlite::params![
            format!("{NS}::progress"),
            "MM_game_state",
            r#"{"xp":1,"level":2}"#
        ],
    )
    .unwrap();
    let doc = json!({
        "version": "2.0.0",
        "data": { "gameState": {"xp": 9, "badges": ["a"]} }
    });
    let outcome = import(&conn, &text_of(&doc), UID).unwrap();
    assert_eq!(outcome.categories, vec!["Game State"]);
    let stored: String = conn
        .query_row(
            "SELECT value FROM kv WHERE group_name = ?1 AND key = ?2",
            rusqlite::params![format!("{NS}::progress"), "MM_game_state"],
            |r| r.get(0),
        )
        .unwrap();
    let merged: Value = serde_json::from_str(&stored).unwrap();
    // mergeStoreValues: object members merge, the incoming value wins per key.
    assert_eq!(merged["xp"], json!(9));
    assert_eq!(merged["level"], json!(2));
    assert_eq!(merged["badges"][0], json!("a"));
}

// ---- Notes restore inside the transaction (SEC-6) -----------------

fn temp_notes_db() -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "mingming-backup-notes-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("notes.db");
    let conn = Connection::open(&path).unwrap();
    mingming_lib::notes::init_schema(&conn).unwrap();
    path
}

fn notes_counts(path: &std::path::Path) -> (i64, i64) {
    let conn = Connection::open(path).unwrap();
    let docs = conn.query_row("SELECT COUNT(*) FROM Docs", [], |r| r.get(0)).unwrap();
    let search = conn.query_row("SELECT COUNT(*) FROM Search", [], |r| r.get(0)).unwrap();
    (docs, search)
}

#[test]
fn a_malformed_notes_document_leaves_store_and_notes_untouched() {
    let conn = empty_store();
    let notes = temp_notes_db();
    let doc = json!({
        "version": "2.0.0",
        "data": {
            "gameState": {"xp": 5},
            "notes": {"notes": "not an array"}
        }
    });
    let err = apply_import_with_notes(&conn, Some(&notes), &text_of(&doc), UID, NS, &groups())
        .unwrap_err();
    assert!(err.contains("Notes import failed"), "{err}");
    let stored: i64 = conn.query_row("SELECT COUNT(*) FROM kv", [], |r| r.get(0)).unwrap();
    assert_eq!(stored, 0, "the store must not be written when notes fail");
    assert_eq!(notes_counts(&notes), (0, 0), "the notes transaction rolled back");
}

#[test]
fn a_store_failure_rolls_the_notes_import_back() {
    let conn = empty_store();
    conn.execute_batch(
        "CREATE TRIGGER fail_insert BEFORE INSERT ON kv
         BEGIN SELECT RAISE(ABORT, 'store boom'); END;",
    )
    .unwrap();
    let notes = temp_notes_db();
    let doc = json!({
        "version": "2.0.0",
        "data": {
            "gameState": {"xp": 5},
            "notes": {"notes": [{
                "id": "note-1",
                "title": "N",
                "content": "<p>x</p>",
                "createdAt": "2026-01-01T00:00:00Z"
            }]}
        }
    });
    let err = apply_import_with_notes(&conn, Some(&notes), &text_of(&doc), UID, NS, &groups())
        .unwrap_err();
    assert!(err.contains("store boom"), "{err}");
    let stored: i64 = conn.query_row("SELECT COUNT(*) FROM kv", [], |r| r.get(0)).unwrap();
    assert_eq!(stored, 0);
    assert_eq!(notes_counts(&notes), (0, 0), "staged notes must roll back with the store");
}

#[test]
fn a_restore_commits_notes_and_store_together() {
    let conn = empty_store();
    let notes = temp_notes_db();
    let doc = json!({
        "version": "2.0.0",
        "data": {
            "gameState": {"xp": 5},
            "notes": {"notes": [{
                "id": "note-1",
                "title": "N",
                "content": "<p>x</p>",
                "createdAt": "2026-01-01T00:00:00Z",
                "topicName": "Topic"
            }]}
        }
    });
    let outcome =
        apply_import_with_notes(&conn, Some(&notes), &text_of(&doc), UID, NS, &groups()).unwrap();
    assert_eq!(outcome.categories, vec!["Notes", "Game State"]);

    let stored: String = conn
        .query_row(
            "SELECT value FROM kv WHERE group_name = ?1 AND key = ?2",
            rusqlite::params![format!("{NS}::progress"), "MM_game_state"],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(serde_json::from_str::<Value>(&stored).unwrap()["xp"], json!(5));

    let notebook = Connection::open(&notes).unwrap();
    let title: String = notebook
        .query_row("SELECT title FROM Docs WHERE id = 1", [], |r| r.get(0))
        .unwrap();
    assert_eq!(title, "N");
    let topic: String = notebook
        .query_row(
            "SELECT t.name FROM TOC t JOIN TOC n ON n.parentId = t.id WHERE n.docId = 1",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(topic, "Topic");
    assert_eq!(notes_counts(&notes), (1, 1));
}
