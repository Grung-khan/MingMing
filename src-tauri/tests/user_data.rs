// user_data.rs tests — the ud_get_all parse flag (ROADMAP §P2c item 4):
// parsed rows arrive as JSON values, unparseable rows keep their raw text so
// the consumer's skip logic (a value that is not an object) stays identical
// to the old per-row JSON.parse/try/continue loop.

use mingming_lib::user_data::get_all_for_test;
use rusqlite::Connection;
use serde_json::Value;

fn store() -> Connection {
    let dir = std::env::temp_dir().join(format!(
        "mingming-ud-test-{}",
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
    conn.execute_batch(
        "INSERT INTO kv (group_name, key, value) VALUES
            ('g', 'k1', '{\"a\":1,\"answerHistory\":[{\"x\":2}]}'),
            ('g', 'k2', 'not json at all'),
            ('g', 'k3', '\"a bare string\"'),
            ('g', 'k4', '42')",
    )
    .unwrap();
    conn
}

#[test]
fn parsed_rows_arrive_as_values_and_bad_rows_stay_text() {
    let conn = store();
    let rows = get_all_for_test(&conn, "g", Some(true)).unwrap();
    let mut by_key = std::collections::BTreeMap::new();
    for row in rows {
        let pair = row.as_array().unwrap();
        by_key.insert(pair[0].as_str().unwrap().to_string(), pair[1].clone());
    }
    assert_eq!(
        by_key["k1"].get("answerHistory").unwrap()[0]["x"],
        Value::from(2),
        "the parsed row is an object, not text"
    );
    // A row whose text does not parse keeps the raw text — the consumer
    // skips it, exactly like the old try/JSON.parse/continue loop did.
    assert_eq!(by_key["k2"], Value::from("not json at all"));
    // A row that parses to a non-object is skipped by the consumer either
    // way: the parsed value is itself a string, and the loop only admits
    // objects (typeof check) — same outcome as the old parse+skip.
    assert!(by_key["k3"].is_string());
    assert_eq!(by_key["k4"], Value::from(42));
}

#[test]
fn the_plain_read_still_returns_text() {
    let conn = store();
    let rows = get_all_for_test(&conn, "g", None).unwrap();
    for row in &rows {
        let pair = row.as_array().unwrap();
        assert!(pair[1].is_string(), "the default read must stay text");
    }
    // And the migrateGroup consumer compares localStorage text to these raw
    // values — the shape it has always used.
    let first = rows[0].as_array().unwrap();
    assert_eq!(first[1].as_str().unwrap(), "{\"a\":1,\"answerHistory\":[{\"x\":2}]}");
}
// ROADMAP §P2c item 7 — the backup import merge, ported from
// ui-components.js importOrMergeValue/mergeStoreValues. Fixtures below are
// GENERATED from the canonical JS implementation (steps: copy mergeStoreValues
// + importOrMergeValue verbatim into a node script, run representative
// cases, embed the output). The Rust port must reproduce the output text
// byte-for-byte, key order included.

struct Fixture {
    label: &'static str,
    current_text: Option<&'static str>,
    incoming: &'static str,
    expected: &'static str,
}

fn fixtures() -> Vec<Fixture> {
    vec![
        Fixture {
            label: "no current row",
            current_text: None,
            incoming: "{\"a\":1,\"list\":[{\"id\":\"x\",\"n\":1}]}",
            expected: "{\"a\":1,\"list\":[{\"id\":\"x\",\"n\":1}]}",
        },
        Fixture {
            label: "unparseable current text",
            current_text: Some("not json at all"),
            incoming: "{\"a\":1}",
            expected: "{\"a\":1}",
        },
        Fixture {
            label: "both objects deep merge",
            current_text: Some("{\"a\":{\"visited\":true,\"count\":3},\"b\":\"keep\"}"),
            incoming: "{\"a\":{\"count\":9,\"lastId\":\"q1\"}}",
            expected: "{\"a\":{\"visited\":true,\"count\":9,\"lastId\":\"q1\"},\"b\":\"keep\"}",
        },
        Fixture {
            label: "object wins over array",
            current_text: Some("[1,2]"),
            incoming: "{\"asObject\":true}",
            expected: "{\"asObject\":true}",
        },
        Fixture {
            label: "array merge by id",
            current_text: Some("[{\"id\":\"a\",\"v\":1},{\"id\":\"b\",\"v\":2}]"),
            incoming: "[{\"id\":\"b\",\"v\":20},{\"id\":\"c\",\"v\":3}]",
            expected: "[{\"id\":\"a\",\"v\":1},{\"id\":\"b\",\"v\":20},{\"id\":\"c\",\"v\":3}]",
        },
        Fixture {
            label: "array merge by cardId",
            current_text: Some("[{\"cardId\":5,\"v\":1},{\"cardId\":6,\"v\":2}]"),
            incoming: "[{\"cardId\":6,\"v\":20},{\"cardId\":7,\"v\":30}]",
            expected: "[{\"cardId\":5,\"v\":1},{\"cardId\":6,\"v\":20},{\"cardId\":7,\"v\":30}]",
        },
        Fixture {
            label: "fallback _id then id order",
            current_text: Some("[{\"_id\":null,\"id\":\"a\",\"v\":1}]"),
            incoming: "[{\"id\":\"a\",\"v\":9}]",
            expected: "[{\"id\":\"a\",\"v\":9}]",
        },
        Fixture {
            label: "null id falls through to cardId",
            current_text: Some("[{\"id\":null,\"cardId\":\"k\",\"v\":1}]"),
            incoming: "[{\"cardId\":\"k\",\"v\":4},{\"id\":null,\"cardId\":\"k2\",\"v\":2}]",
            expected: "[{\"cardId\":\"k\",\"v\":4},{\"id\":null,\"cardId\":\"k2\",\"v\":2}]",
        },
        Fixture {
            label: "mixed id-less members collapse (undefined key)",
            current_text: Some("[{\"no\":\"id1\"},{\"no\":\"id2\"},{\"id\":1,\"v\":1}]"),
            incoming: "[{\"no\":\"id3\"},{\"id\":1,\"v\":9},{\"id\":2,\"v\":2}]",
            expected: "[{\"no\":\"id3\"},{\"id\":1,\"v\":9},{\"id\":2,\"v\":2}]",
        },
        Fixture {
            label: "current empty -> dedupe = incoming copy",
            current_text: Some("[]"),
            incoming: "[{\"x\":1},{\"x\":1},{\"y\":2}]",
            expected: "[{\"x\":1},{\"y\":2}]",
        },
        Fixture {
            label: "dedupe scalar arrays",
            current_text: Some("[1,2,3]"),
            incoming: "[3,4,\"1\",1]",
            expected: "[1,2,3,4,\"1\"]",
        },
        Fixture {
            label: "dedupe ordered objects",
            current_text: Some("[{\"a\":1,\"b\":2}]"),
            incoming: "[{\"b\":2,\"a\":1},{\"a\":1,\"b\":2}]",
            expected: "[{\"a\":1,\"b\":2},{\"b\":2,\"a\":1}]",
        },
        Fixture {
            label: "answer history mixture",
            current_text: Some("[{\"generatedAt\":\"t1\",\"isCorrect\":true},{\"generatedAt\":\"t2\",\"isCorrect\":false}]"),
            incoming: "[{\"generatedAt\":\"t3\",\"isCorrect\":true},{\"generatedAt\":\"t1\",\"isCorrect\":true}]",
            expected: "[{\"generatedAt\":\"t1\",\"isCorrect\":true},{\"generatedAt\":\"t2\",\"isCorrect\":false},{\"generatedAt\":\"t3\",\"isCorrect\":true}]",
        },
        Fixture {
            label: "nested arrays inside objects",
            current_text: Some("{\"hist\":[{\"id\":\"h1\",\"s\":1}],\"meta\":{\"keep\":true}}"),
            incoming: "{\"hist\":[{\"id\":\"h2\",\"s\":2},{\"id\":\"h1\",\"s\":5}],\"extra\":[7,7]}",
            expected: "{\"hist\":[{\"id\":\"h1\",\"s\":5},{\"id\":\"h2\",\"s\":2}],\"meta\":{\"keep\":true},\"extra\":[7,7]}",
        },
        Fixture {
            label: "string overwrite",
            current_text: Some("\"old text\""),
            incoming: "{\"s\":1}",
            expected: "{\"s\":1}",
        },
        Fixture {
            label: "number overwrite",
            current_text: Some("42"),
            incoming: "{\"s\":1}",
            expected: "{\"s\":1}",
        },
        Fixture {
            label: "arrays of arrays (no ids)",
            current_text: Some("[[1],[2]]"),
            incoming: "[[2],[3]]",
            expected: "[[1],[2],[3]]",
        },
    ]
}

#[test]
fn backup_import_merges_match_the_js_merge_store_values() {
    for f in fixtures() {
        let incoming: Value = serde_json::from_str(f.incoming)
            .unwrap_or_else(|e| panic!("fixture {} incoming: {e}", f.label));
        let got = mingming_lib::user_data::import_or_merge_row(f.current_text, &incoming);
        assert_eq!(
            got, f.expected,
            "fixture '{}' diverges from the JS mergeStoreValues output",
            f.label
        );
    }
}

#[test]
fn backup_import_rows_write_and_read_all_in_one_transaction() {
    let dir = std::env::temp_dir().join(format!(
        "mingming-ud-backup-{}",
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

    // One of each: existing row merged, missing row written as-is,
    // unparseable existing row overwritten.
    conn.execute_batch(
        "INSERT INTO kv (group_name, key, value) VALUES
            ('http://app::progress', 'qbank_progress_u1_bank1',
             '{\"subjects\":{\"cardio\":{\"seen\":3}},\"bankName\":\"kept\"}'),
            ('http://app::progress', 'qbank_progress_u1_bank2', 'not json')",
    )
    .unwrap();

    let result = mingming_lib::user_data::backup_import_rows(
        &conn,
        &[
            (
                "http://app::progress".to_string(),
                "qbank_progress_u1_bank1".to_string(),
                serde_json::json!({ "subjects": { "cardio": { "answered": 17 } } }),
            ),
            (
                "http://app::progress".to_string(),
                "qbank_progress_u1_bank3".to_string(),
                serde_json::json!({ "bankName": "new bank" }),
            ),
            (
                "http://app::progress".to_string(),
                "qbank_progress_u1_bank2".to_string(),
                serde_json::json!({ "bankName": "replaced" }),
            ),
        ],
    )
    .unwrap();

    assert_eq!(result.len(), 3);
    assert_eq!(
        result[0].2,
        "{\"subjects\":{\"cardio\":{\"seen\":3,\"answered\":17}},\"bankName\":\"kept\"}"
    );
    assert_eq!(result[1].2, "{\"bankName\":\"new bank\"}");
    assert_eq!(result[2].2, "{\"bankName\":\"replaced\"}");

    // The rows really are in the store (an error above would have rolled
    // everything back, so all three together proves the transaction ran).
    let mut stmt = conn
        .prepare("SELECT value FROM kv WHERE group_name = 'http://app::progress' ORDER BY key")
        .unwrap();
    let values: Vec<String> = stmt
        .query_map([], |row| row.get(0))
        .unwrap()
        .collect::<Result<Vec<_>, _>>()
        .unwrap();
    assert_eq!(values.len(), 3);
}

// ROADMAP — the Reset Progress wipe: whole groups deleted in one
// transaction, other groups untouched, per-group counts reported.
#[test]
fn clear_group_rows_wipes_only_the_named_groups() {
    let dir = std::env::temp_dir().join(format!(
        "mingming-ud-clear-{}",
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

    let mut stmt = conn
        .prepare("INSERT INTO kv (group_name, key, value) VALUES (?1, ?2, ?3)")
        .unwrap();
    for (group, keys) in [
        ("http://app::progress", vec!["qbank_progress_u1_bank1", "qbank_progress_u1_bank1__q1"]),
        ("http://app::flashcards", vec!["flashcard_progress_u1"]),
        ("http://app::highlights", vec!["hl_u1_doc1"]),
    ] {
        for key in keys {
            stmt.execute((group, key, "{}")).unwrap();
        }
    }

    let counts = mingming_lib::user_data::clear_group_rows(
        &conn,
        &[
            "http://app::progress".to_string(),
            "http://app::flashcards".to_string(),
        ],
    )
    .unwrap();
    assert_eq!(
        counts,
        vec![
            ("http://app::progress".to_string(), 2),
            ("http://app::flashcards".to_string(), 1),
        ]
    );

    // The named groups are empty...
    for group in [ "http://app::progress", "http://app::flashcards" ] {
        let mut stmt = conn
            .prepare("SELECT COUNT(*) FROM kv WHERE group_name = ?1")
            .unwrap();
        let n: i64 = stmt.query_row([group], |r| r.get(0)).unwrap();
        assert_eq!(n, 0, "{} should be wiped", group);
    }
    // ...and the untouched group keeps every row.
    let mut stmt = conn
        .prepare("SELECT COUNT(*) FROM kv WHERE group_name = 'http://app::highlights'")
        .unwrap();
    let n: i64 = stmt.query_row([], |r| r.get(0)).unwrap();
    assert_eq!(n, 1);
}
