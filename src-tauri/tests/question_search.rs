// question_search.rs — the in-bank search must return one row per QUESTION.
//
// A question bank stores four Search rows per question: the title, the
// question, the explanation, and one per answer choice. `db_search` (the
// library search) returns those rows as they are, so the same question comes
// back up to four times and a 200-row page covers a fraction of the matches.
//
// The bank search groups by question and reports the real number of matches,
// so the UI can say "42 of 318" instead of silently showing a page.
//
// These tests run against the installed banks; a bank that is not installed is
// skipped.

use mingming_lib::db_commands::search_questions_database;
use mingming_lib::db_pool::DbPool;

fn installed(id: &str) -> bool {
    mingming_lib::db_commands::resolve_path_for_test(id).map(|p| p.is_file()).unwrap_or(false)
}

#[test]
fn a_bank_search_returns_one_row_per_question() {
    let pool = DbPool::new(4);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let res = search_questions_database(&pool, id, "sepsis", 50).unwrap();
    println!(
        "{id}: {} questions, {} matches",
        res.questions.len(),
        res.total
    );
    assert!(!res.questions.is_empty(), "{id}: the search returned nothing");
    assert!(res.total > 0, "{id}: the match count must be reported");

    // One row per question - no duplicate ids.
    let mut ids: Vec<i64> = res
        .questions
        .iter()
        .map(|q| q["id"].as_i64().unwrap_or(0))
        .collect();
    let before = ids.len();
    ids.sort_unstable();
    ids.dedup();
    assert_eq!(before, ids.len(), "{id}: the same question came back twice");

    // The id is a question id, the title is the topic, the content is the
    // text the snippet is built from.
    for q in &res.questions {
        assert!(q["id"].as_i64().unwrap_or(0) > 0, "{id}: a row needs an id");
        assert!(q["title"].is_string(), "{id}: a row needs a title");
        assert!(q["content"].is_string(), "{id}: a row needs content");
    }
}

#[test]
fn a_bank_search_counts_every_match_not_just_the_page() {
    let pool = DbPool::new(4);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let full = search_questions_database(&pool, id, "sepsis", 200).unwrap();
    let page = search_questions_database(&pool, id, "sepsis", 5).unwrap();
    assert_eq!(page.total, full.total, "the match count must not depend on the page size");
    assert_eq!(page.questions.len(), 5, "the page must hold the requested rows");
    assert!(page.total > page.questions.len() as u64, "the bank has more matches than the page");
}

#[test]
fn a_bank_search_survives_fts_syntax_characters() {
    // A user typing a quote or a dash must not blow up the whole query.
    let pool = DbPool::new(4);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    for query in ["sepsis", "\"sepsis", "sepsis - shock", "AND OR NOT", "a*b", "sepsis OR"] {
        let res = search_questions_database(&pool, id, query, 10).unwrap();
        println!("{id}: {query:?} -> {} questions", res.questions.len());
    }
}

#[test]
fn a_bank_that_keeps_the_question_in_the_type_column_still_searches() {
    // Some banks ship the FTS table with the question text in the `type`
    // column and the explanation in `content` - not the 0/1/2 convention.
    // Filtering on `type` there matched nothing, and matching only the
    // `content` column could never find a word that only appears in the
    // question.
    let pool = DbPool::new(4);
    let id = "local:kmu-2nd-year-pulseprep";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let res = search_questions_database(&pool, id, "nerves", 20).unwrap();
    println!(
        "{id}: {} questions, {} matches",
        res.questions.len(),
        res.total
    );
    assert!(
        !res.questions.is_empty(),
        "{id}: the search returned nothing - the type column is text here"
    );
    assert!(res.total > 0, "{id}: the match count must be reported");
}

#[test]
fn a_bank_without_a_search_table_returns_nothing_instead_of_failing() {
    let pool = DbPool::new(4);
    for id in ["local:amboss-library", "local:drug-reference-2024"] {
        if !installed(id) {
            continue;
        }
        let res = search_questions_database(&pool, id, "sepsis", 10).unwrap();
        assert!(
            res.questions.is_empty(),
            "{id}: a library has no questions, so nothing may match"
        );
    }
}
