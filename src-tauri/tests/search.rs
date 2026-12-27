// search.rs — the content-database search must work on every library kind.
//
// The renderer used to hardcode `WHERE <content> MATCH ?` against the table
// named by the schema. That is only valid on an FTS virtual table, so:
//
//   - uworld-library (shipped FTS4 `Search`)  -> worked
//   - uptodate       (plain `Search` table)   -> "unable to use function MATCH"
//   - amboss-library (no `Search` table)      -> "no such table: Search"
//
// The two failures were swallowed by the adapter and surfaced as an empty
// result list, so library search silently returned nothing.
//
// The strategy now lives in Rust. These tests run it against the installed
// libraries; a library that is not installed is skipped.

use mingming_lib::db_commands::search_database;
use mingming_lib::db_pool::DbPool;
use std::path::Path;

fn installed(id: &str) -> bool {
    mingming_lib::db_commands::resolve_path_for_test(id).map(|p| p.is_file()).unwrap_or(false)
}

fn search(pool: &DbPool, id: &str, query: &str) -> Vec<serde_json::Value> {
    search_database(pool, id, query, 20).unwrap_or_else(|e| panic!("{id}: {e}"))
}

#[test]
fn a_library_with_a_shipped_fts_search_table_finds_rows() {
    let pool = DbPool::new(4);
    for id in ["local:uworld-library", "local:amboss-library"] {
        if !installed(id) {
            eprintln!("skip {id} (not installed)");
            continue;
        }
        let rows = search(&pool, id, "sepsis");
        println!("{id}: {} rows for \"sepsis\"", rows.len());
        assert!(!rows.is_empty(), "{id}: the search returned nothing");
        let first = &rows[0];
        assert!(first["title"].is_string(), "{id}: the row must carry a title");
        assert!(
            first["content"].is_string(),
            "{id}: the row must carry the content to build the snippet from"
        );
    }
}

#[test]
fn a_library_with_a_plain_search_table_finds_rows() {
    // uptodate ships a plain Search table (id, text, content, contentId).
    // MATCH is not valid on it, so this used to fail.
    let pool = DbPool::new(4);
    let id = "local:uptodate";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let rows = search(&pool, id, "sepsis");
    println!("{id}: {} rows for \"sepsis\"", rows.len());
    assert!(!rows.is_empty(), "{id}: the search returned nothing");
}

#[test]
fn a_library_without_a_search_table_finds_rows_through_the_docs_index() {
    // amboss-library has no Search table at all - the FTS index over Docs
    // is built on demand.
    let pool = DbPool::new(4);
    let id = "local:amboss-library";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let rows = search(&pool, id, "sepsis");
    println!("{id}: {} rows for \"sepsis\"", rows.len());
    assert!(!rows.is_empty(), "{id}: the search returned nothing");
}

#[test]
fn a_query_with_fts_syntax_characters_does_not_fail_the_search() {
    // A user typing a quote or a dash must not blow up the whole query.
    let pool = DbPool::new(4);
    for id in ["local:uworld-library", "local:uptodate"] {
        if !installed(id) {
            continue;
        }
        for query in ["sepsis", "\"sepsis", "sepsis - shock", "AND OR NOT", "a*b"] {
            let rows = search(&pool, id, query);
            println!("{id}: {query:?} -> {} rows", rows.len());
        }
    }
}

#[test]
fn a_question_bank_search_finds_questions() {
    // Every bank ships an FTS4 Search index over the question text.
    let pool = DbPool::new(4);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let rows = search(&pool, id, "sepsis");
    println!("{id}: {} rows for \"sepsis\"", rows.len());
    assert!(!rows.is_empty(), "{id}: the search returned nothing");
    // The content id must be a question id, so the caller can open it.
    assert!(
        rows[0]["id"].as_i64().unwrap_or(0) > 0,
        "{id}: the row must carry the content id"
    );
}

#[test]
fn searching_a_database_that_is_not_installed_fails_cleanly() {
    let pool = DbPool::new(4);
    let path = mingming_lib::db_commands::resolve_path_for_test("local:no-such-library").unwrap();
    assert!(!path.is_file());
    let err = search_database(&pool, "local:no-such-library", "x", 20);
    assert!(err.is_err(), "a missing database must fail");
    assert!(err.unwrap_err().contains("not found"));
}
