// Integration test: the Phase 2 content-DB path must open and query every
// installed library through the same code the renderer invokes.
//
// Libraries not installed on this machine are skipped.

use mingming_lib::db_commands::resolve_path_for_test;
use mingming_lib::db_pool::DbPool;
use std::path::Path;

fn installed(id: &str) -> bool {
    resolve_path_for_test(id).map(|p| p.is_file()).unwrap_or(false)
}

async fn query_rows(
    pool: &DbPool,
    db_id: &str,
    sql: &str,
) -> Result<Vec<serde_json::Value>, String> {
    let path = resolve_path_for_test(db_id)?;
    query_rows_at(pool, db_id, &path, sql).await
}

async fn query_rows_at(
    pool: &DbPool,
    db_id: &str,
    path: &Path,
    sql: &str,
) -> Result<Vec<serde_json::Value>, String> {
    let conn = pool.get_or_open(db_id, path)?;
    let conn = conn.lock().map_err(|_| "lock poisoned".to_string())?;
    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
    let mut out = Vec::new();
    let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
    while let Some(row) = rows.next().map_err(|e| e.to_string())? {
        let mut map = serde_json::Map::new();
        for (i, name) in names.iter().enumerate() {
            use rusqlite::types::ValueRef;
            let v = match row.get_ref(i).map_err(|e| e.to_string())? {
                ValueRef::Null => serde_json::Value::Null,
                ValueRef::Integer(n) => serde_json::Value::from(n),
                ValueRef::Real(f) => serde_json::Value::from(f),
                ValueRef::Text(t) => serde_json::Value::from(String::from_utf8_lossy(t).to_string()),
                ValueRef::Blob(b) => serde_json::Value::from(b.len() as u64),
            };
            map.insert(name.clone(), v);
        }
        out.push(serde_json::Value::Object(map));
    }
    Ok(out)
}

#[tokio::test]
async fn question_banks_query_through_pool() {
    let pool = DbPool::new(4);

    for id in ["local:uworld-step2-2025"] {
        if !installed(id) {
            eprintln!("skip {id} (not installed)");
            continue;
        }
        let rows = query_rows(&pool, id, "SELECT COUNT(*) AS n FROM Questions")
            .await
            .unwrap_or_else(|e| panic!("{id}: {e}"));
        assert_eq!(rows.len(), 1, "{id}: expected one row");
        assert!(rows[0]["n"].as_u64().unwrap() > 0, "{id}: zero questions");
        println!("{id}: {} questions", rows[0]["n"]);
    }
}

#[tokio::test]
async fn article_libraries_query_through_pool() {
    let pool = DbPool::new(4);

    // A study library also answers article-style queries.
    if installed("local:amboss-library") {
        for (table, label) in [("Docs", "docs"), ("TOC", "toc")] {
            let rows = query_rows(&pool, "local:amboss-library", &format!("SELECT COUNT(*) AS n FROM {table}"))
                .await
                .expect("study table");
            println!("study-library: {} {label}", rows[0]["n"]);
        }
    }

    if installed("local:uptodate") {
        let rows = query_rows(&pool, "local:uptodate", "SELECT COUNT(*) AS n FROM Docs")
            .await
            .expect("uptodate Docs");
        println!("uptodate: {} docs", rows[0]["n"]);
    }

    if installed("local:drug-reference-2024") {
        let rows = query_rows(&pool, "local:drug-reference-2024", "SELECT COUNT(*) AS n FROM document")
            .await
            .expect("drug reference documents");
        println!("drug-reference-2024: {} documents", rows[0]["n"]);
    }
}

#[tokio::test]
async fn clinical_workflow_registers_both_databases() {
    let pool = DbPool::new(4);
    let base = mingming_lib::paths::local_databases_dir().join("visualdx-core");
    if !base.is_dir() {
        eprintln!("skip visualdx-core (not installed)");
        return;
    }
    // Mirror what ArticleMode does: explicit paths, explicit ids.
    pool.register_path("local:clinical-workflow", &base.join("VisualDX.db"));
    pool.register_path("local:fcontentsearch", &base.join("fcontentsearch.db"));

    let dx = query_rows_at(
        &pool,
        "local:clinical-workflow",
        &base.join("VisualDX.db"),
        "SELECT COUNT(*) AS n FROM Diagnoses",
    )
    .await
    .expect("clinical workflow Diagnoses");
    assert!(dx[0]["n"].as_u64().unwrap() > 0, "clinical workflow: no diagnoses");
    println!("clinical workflow: {} diagnoses", dx[0]["n"]);

    // FTS table in the search DB (built at import time)
    let fts = query_rows_at(
        &pool,
        "local:fcontentsearch",
        &base.join("fcontentsearch.db"),
        "SELECT COUNT(*) AS n FROM Search",
    )
    .await
    .expect("fcontentsearch Search");
    println!("fcontentsearch: {} search rows", fts[0]["n"]);
}

#[tokio::test]
async fn pool_evicts_beyond_capacity() {
    let pool = DbPool::new(1);
    let base = mingming_lib::paths::local_databases_dir();
    if !base.join("uworld-step2-2025").is_dir() || !base.join("amboss-library").is_dir() {
        eprintln!("skip eviction test (needs two libraries)");
        return;
    }
    assert_eq!(pool.list().len(), 0);
    let _ = query_rows(&pool, "local:uworld-step2-2025", "SELECT 1 AS ok").await;
    assert_eq!(pool.list(), vec!["local:uworld-step2-2025".to_string()]);
    let _ = query_rows(&pool, "local:amboss-library", "SELECT 1 AS ok").await;
    assert_eq!(pool.list(), vec!["local:amboss-library".to_string()]);
        // a missing content db is refused (never created)
    let err = query_rows(&pool, "local:no-such-bank", "SELECT 1 AS ok").await;
    assert!(err.is_err(), "missing content db must fail");
    assert!(err.unwrap_err().contains("not found"));
}

// Regression: the renderer reconstructs positional column order from
// Object.keys(rows[0]). serde_json::Map must preserve SELECT order, otherwise
// the qbank row-map (mediaName at index 9) reads the wrong column.
#[tokio::test]
async fn query_preserves_select_column_order() {
    let pool = DbPool::new(4);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let rows = query_rows(
        &pool,
        id,
        "SELECT q.id, q.question, q.explanation, q.corrAns, q.subId, q.sysId, \
         q.pplTaken, q.corrTaken, q.title, q.mediaName, q.otherMedias \
         FROM Questions q LIMIT 1",
    )
    .await
    .expect("query");
    let keys: Vec<String> = match &rows[0] {
        serde_json::Value::Object(m) => m.keys().cloned().collect(),
        _ => panic!("expected object row"),
    };
    let expected = vec![
        "id", "question", "explanation", "corrAns", "subId", "sysId", "pplTaken",
        "corrTaken", "title", "mediaName", "otherMedias",
    ];
    assert_eq!(keys, expected, "column order must match SELECT order");
    // mediaName (index 9) must be a string/null, never an integer
    assert!(
        rows[0]["mediaName"].is_string() || rows[0]["mediaName"].is_null(),
        "mediaName must be string/null, got {:?}",
        rows[0]["mediaName"]
    );
}
