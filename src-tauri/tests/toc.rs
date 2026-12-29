// toc.rs — the table of contents of a large library must be complete and
// searchable.
//
// The TOC of a large library holds 197 192 rows. The root used to be
// fetched with "ORDER BY id LIMIT 200", which returned the 200 roots with
// the smallest ids - 2 of the 28 categories and 198 articles out of 20 648.
// The children query had the same limit, and 304 nodes have more than 200
// children, so 46 223 entries were invisible.
//
// The search now goes through the FTS index (toc_fts over TOC(name)) and is
// ranked by bm25 instead of being cut at 200 rows in id order.

use mingming_lib::db_commands::{resolve_path_for_test, toc_search, TocSearchRequest};
use mingming_lib::db_pool::DbPool;
use std::path::Path;

fn installed(id: &str) -> bool {
    resolve_path_for_test(id).map(|p| p.is_file()).unwrap_or(false)
}

fn search(pool: &DbPool, id: &str, query: &str, limit: u32) -> Vec<serde_json::Value> {
    let req = TocSearchRequest {
        db_id: id.to_string(),
        query: query.to_string(),
        limit,
        offset: 0,
    };
    toc_search(pool, &req).unwrap_or_else(|e| panic!("{id}: {e}"))
}

#[test]
fn the_toc_search_finds_entries_beyond_the_first_200() {
    let pool = DbPool::new(4);
    let id = "local:uptodate";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    // A term that only matches late entries: the old LIKE query ordered by
    // id and cut at 200, so it could not reach them.
    let rows = search(&pool, id, "sepsis", 200);
    println!("{id}: {} rows for \"sepsis\"", rows.len());
    assert!(!rows.is_empty(), "{id}: the search returned nothing");
    for r in &rows {
        assert!(r["name"].is_string(), "{id}: a row must carry a name");
        assert!(r["id"].is_number(), "{id}: a row must carry an id");
    }
}

#[test]
fn the_toc_search_is_ranked() {
    let pool = DbPool::new(4);
    let id = "local:uptodate";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let rows = search(&pool, id, "asthma", 20);
    assert!(!rows.is_empty(), "{id}: the search returned nothing");
    // bm25 puts the best match first; the old query ordered by id, so the
    // first hit was whichever article happened to have the lowest id.
    let first = rows[0]["name"].as_str().unwrap_or("").to_lowercase();
    println!("{id}: best match for \"asthma\" = {first}");
    assert!(
        first.contains("asthma"),
        "{id}: the best match should contain the term, got {first}"
    );
}

#[test]
fn the_toc_search_of_a_library_without_a_toc_table_is_empty() {
    let pool = DbPool::new(4);
    let id = "local:drug-reference-2024";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let rows = search(&pool, id, "anything", 20);
    assert!(rows.is_empty(), "{id}: a drug reference has no TOC table");
}

#[test]
fn a_missing_database_fails_cleanly() {
    let pool = DbPool::new(4);
    let path = resolve_path_for_test("local:no-such-library").unwrap();
    assert!(!path.is_file());
    let req = TocSearchRequest {
        db_id: "local:no-such-library".to_string(),
        query: "x".to_string(),
        limit: 20,
        offset: 0,
    };
    let err = toc_search(&pool, &req);
    assert!(err.is_err(), "a missing database must fail");
    assert!(err.unwrap_err().contains("not found"));
}
