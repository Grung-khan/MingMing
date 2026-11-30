// Index bootstrap: the pre-Rust app created its query indexes every time it
// opened a content database (ensureIndexes in the old settings-config.js,
// commit 8ece45d). The Rust port lost that step - the import hook was a stub
// that logged "scheduled rebuild" and did nothing - so an imported question
// bank shipped with no idx_* index at all and every subId/sysId filter ran
// as a full table scan.
//
// These tests pin the restored behaviour against throwaway databases.

use mingming_lib::db_pool::DbPool;
use rusqlite::Connection;
use std::path::{Path, PathBuf};

fn temp_dir() -> PathBuf {
    let dir = std::env::temp_dir().join("mingming-index-bootstrap");
    std::fs::create_dir_all(&dir).expect("temp dir");
    dir
}

fn fresh_db(name: &str, schema: &str) -> PathBuf {
    let path = temp_dir().join(name);
    let _ = std::fs::remove_file(&path);
    let conn = Connection::open(&path).expect("create");
    conn.execute_batch(schema).expect("schema");
    let _ = conn.close();
    path
}

fn index_names(path: &Path) -> Vec<String> {
    let conn = Connection::open(path).expect("open");
    let names = conn
        .prepare(
            "SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%' ORDER BY name",
        )
        .expect("prepare")
        .query_map([], |r| r.get::<_, String>(0))
        .expect("query")
        .map(|r| r.expect("row"))
        .collect();
    names
}

const BANK_SCHEMA: &str = "
    CREATE TABLE Questions (id INTEGER PRIMARY KEY, question TEXT, subId INTEGER, sysId INTEGER);
    CREATE TABLE Answers (id INTEGER PRIMARY KEY, qId INTEGER);
    CREATE TABLE Subjects (id INTEGER PRIMARY KEY, name TEXT);
";

const LIBRARY_SCHEMA: &str = "
    CREATE TABLE Docs (id INTEGER, title TEXT, path TEXT, doc TEXT);
    CREATE TABLE TOC (id INTEGER, name TEXT, docId INTEGER, parentId INTEGER);
";

#[test]
fn opening_a_question_bank_creates_its_query_indexes() {
    let path = fresh_db("bank.db", BANK_SCHEMA);
    let pool = DbPool::new(4);
    pool.get_or_open("local:test-bank", &path).expect("open bank");

    assert_eq!(
        index_names(&path),
        vec![
            "idx_answers_qid",
            "idx_questions_sub",
            "idx_questions_sys",
            "idx_subjects_name",
        ],
        "a bank must get its subject/system/answer indexes on open"
    );
}

#[test]
fn opening_a_library_creates_its_content_indexes() {
    let path = fresh_db("library.db", LIBRARY_SCHEMA);
    let pool = DbPool::new(4);
    pool.get_or_open("local:test-library", &path).expect("open library");

    let names = index_names(&path);
    assert!(names.contains(&"idx_docs_id".to_string()), "Docs.id index missing: {names:?}");
    assert!(names.contains(&"idx_toc_parent".to_string()), "TOC.parentId index missing: {names:?}");
    assert!(
        names.contains(&"idx_toc_categories".to_string()),
        "the TOC category index missing: {names:?}"
    );
    // A library has no question tables - those definitions must be skipped
    // silently, not fail the open.
    assert!(!names.contains(&"idx_questions_sub".to_string()));
}

#[test]
fn the_toc_category_index_is_actually_used() {
    // The root page lists the categories (rows with no document) in full and
    // pages the articles with a keyset cursor. On a library where the root is
    // mostly articles that query must not scan the level and sort it.
    let path = fresh_db("library-plan.db", LIBRARY_SCHEMA);
    let pool = DbPool::new(4);
    pool.get_or_open("local:test-plan", &path).expect("open library");

    let conn = Connection::open(&path).expect("reopen");
    let plan: Vec<String> = conn
        .prepare(
            "EXPLAIN QUERY PLAN
             SELECT id, name, docId, parentId FROM TOC
             WHERE parentId = 0 AND (docId IS NULL OR docId = 0)
             ORDER BY id",
        )
        .expect("prepare")
        .query_map([], |r| r.get::<_, String>(3))
        .expect("plan")
        .map(|r| r.expect("row"))
        .collect();
    let plan = plan.join(" | ");
    assert!(plan.contains("idx_toc_categories"), "categories query must use the index, got: {plan}");
    assert!(!plan.contains("TEMP B-TREE"), "the index must satisfy ORDER BY id, got: {plan}");
}

#[test]
fn the_bootstrap_is_idempotent() {
    let path = fresh_db("idempotent.db", BANK_SCHEMA);
    let pool = DbPool::new(4);
    pool.get_or_open("local:test-idem", &path).expect("first open");
    let first = index_names(&path);
    // Second open through a fresh pool must not fail and must not change
    // the set of indexes.
    let pool2 = DbPool::new(4);
    pool2.get_or_open("local:test-idem", &path).expect("second open");
    assert_eq!(first, index_names(&path), "re-opening must not change the indexes");
}

#[test]
fn a_database_without_the_source_tables_still_opens() {
    // No Questions/TOC/Docs at all: every definition is skipped, the open
    // still succeeds. A content database that cannot take an index is still
    // perfectly usable, just slower.
    let path = fresh_db("bare.db", "CREATE TABLE something (id INTEGER);");
    let pool = DbPool::new(4);
    pool.get_or_open("local:test-bare", &path).expect("open bare");
    assert!(index_names(&path).is_empty());
}
