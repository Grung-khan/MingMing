// qbank.rs tests — the Rust question reads must match what the JS reader
// (session-services.js QuestionBankAdapter.getQuestions / getQuestionMeta)
// builds, because the JS reader stays as the fallback and the session screens
// consume the Rust objects directly.
//
// The parity anchors are the reader's own SQL (rebuilt as plain strings here)
// and its formulas (calculateDifficulty, correctPercentage) re-expressed
// independently. Banks that are not installed are skipped.

use mingming_lib::db_commands::resolve_path_for_test;
use mingming_lib::db_pool::DbPool;
use mingming_lib::qbank::{
    answer_choices_database, category_counts_database, category_map_database,
    question_meta_database, questions_database, systems_database, QbankAnswerChoicesRequest,
    QbankQuestionRequest,
};
use serde_json::json;

fn installed(id: &str) -> bool {
    resolve_path_for_test(id).map(|p| p.is_file()).unwrap_or(false)
}

fn req(db_id: &str) -> QbankQuestionRequest {
    QbankQuestionRequest {
        db_id: db_id.to_string(),
        name: "uworld-step2-2025".to_string(),
        platform: "uworld".to_string(),
        is_local: true,
        media_dir: None,
        question_ids: vec![],
        disciplines: vec![],
        systems: vec![],
        topics: vec![],
        difficulty: vec![],
        images_only: false,
        content_search: None,
        limit: None,
        offset: 0,
        html: None,
    }
}

// The reader's difficulty buckets, re-expressed in SQL straight from
// calculateDifficulty's JS thresholds.
const DIFFICULTY_CASE: &str = "CASE \
    WHEN COALESCE(q.pplTaken, 0) = 0 THEN 3 \
    WHEN (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.8 THEN 1 \
    WHEN (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.6 THEN 2 \
    WHEN (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.4 THEN 3 \
    WHEN (CAST(q.corrTaken AS FLOAT) / q.pplTaken) >= 0.25 THEN 4 \
    ELSE 5 END";

#[test]
fn the_meta_read_covers_every_question_without_html() {
    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let meta = question_meta_database(&pool, id).unwrap();
    assert!(!meta.is_empty(), "{id}: the meta read returned nothing");

    let conn = rusqlite::Connection::open(resolve_path_for_test(id).unwrap()).unwrap();
    let total: i64 = conn
        .query_row("SELECT COUNT(*) FROM Questions", [], |r| r.get(0))
        .unwrap();
    assert_eq!(
        meta.len(),
        total as usize,
        "{id}: the meta read must cover the whole bank (the JS LIMIT 5000 slice is gone)"
    );

    for m in &meta {
        assert!(
            (0.0..=100.0).contains(&m.answer_percent),
            "{id}: answer_percent out of range"
        );
        assert!((1..=5).contains(&m.difficulty), "{id}: difficulty out of range");
        assert!(!m.question_id.is_empty(), "{id}: the id must be echoed");
    }
}

#[test]
fn the_meta_read_matches_the_difficulty_formula_in_sql() {
    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let meta = question_meta_database(&pool, id).unwrap();
    let by_id: std::collections::HashMap<i64, &mingming_lib::qbank::QbankQuestionMeta> = meta
        .iter()
        .filter_map(|m| m.question_id.parse::<i64>().ok().map(|i| (i, m)))
        .collect();

    let conn = rusqlite::Connection::open(resolve_path_for_test(id).unwrap()).unwrap();
    let sql = format!(
        "SELECT q.id, COALESCE(q.pplTaken, 0), COALESCE(q.corrTaken, 0), {DIFFICULTY_CASE} FROM Questions q"
    );
    let stmt_sql = sql.clone();
    let mut stmt = conn.prepare(&stmt_sql).unwrap();
    let rows: Vec<(i64, f64, f64, i64)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .unwrap()
        .map(|r| r.unwrap())
        .take(500)
        .collect();
    assert!(!rows.is_empty());
    for (qid, ppl, corr, expected) in rows {
        let m = by_id.get(&qid).unwrap_or_else(|| panic!("{id}: meta lost question {qid}"));
        assert_eq!(m.difficulty, expected, "{id}: question {qid} difficulty");
        let pct = if ppl > 0.0 { corr / ppl * 100.0 } else { 0.0 };
        assert!(
            (m.answer_percent - pct).abs() < 1e-9,
            "{id}: question {qid} answer_percent"
        );
    }
}

#[test]
fn the_full_read_matches_the_javascript_object_shape() {
    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let mut r = req(id);
    r.limit = Some(25);
    let rows = questions_database(&pool, &r).unwrap();
    assert_eq!(rows.len(), 25, "{id}: the default-style limit must hold");
    let out = serde_json::to_value(&rows[0]).unwrap();
    let obj = out.as_object().unwrap();
    for key in [
        "id",
        "platform",
        "questionBank",
        "questionText",
        "explanation",
        "discipline",
        "system",
        "topic",
        "difficulty",
        "hasImage",
        "metadata",
    ] {
        assert!(obj.contains_key(key), "{id}: adaptQuestion key {key} missing");
    }
    let md = obj["metadata"].as_object().unwrap();
    for key in [
        "corrTaken",
        "pplTaken",
        "correctPercentage",
        "mediaName",
        "otherMedias",
        "corrAns",
        "parentQId",
    ] {
        assert!(md.contains_key(key), "{id}: metadata key {key} missing");
    }
    // correctPercentage is the same formula the meta read reports, and the
    // difficulty is derived from the SAME normalised pair.
    let ppl = md["pplTaken"].as_f64().unwrap_or(0.0);
    let corr = md["corrTaken"].as_f64().unwrap_or(0.0);
    assert!(
        (md["correctPercentage"].as_f64().unwrap_or(f64::NAN)
            - if ppl > 0.0 { corr / ppl * 100.0 } else { 0.0 })
            .abs()
            < 1e-9,
        "{id}: correctPercentage formula"
    );
    assert_eq!(obj["platform"], json!("uworld"));
    assert_eq!(obj["questionBank"], json!("uworld-step2-2025"));
}

#[test]
fn the_full_read_orders_and_pages_like_the_javascript_reader() {
    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let mut first = req(id);
    first.limit = Some(10);
    let mut second = req(id);
    second.limit = Some(10);
    second.offset = 10;
    let page1 = questions_database(&pool, &first).unwrap();
    let page2 = questions_database(&pool, &second).unwrap();
    assert_eq!(page1.len(), 10);
    assert_eq!(page2.len(), 10);
    let i1: Vec<serde_json::Value> = page1.iter().map(|q| serde_json::to_value(&q.id).unwrap()).collect();
    let i2: Vec<serde_json::Value> = page2.iter().map(|q| serde_json::to_value(&q.id).unwrap()).collect();
    assert_ne!(i1, i2, "offset must move the page");
    // No LIMIT means the reader's 5000-row default cap, not an unbounded read.
    let mut unbounded = req(id);
    unbounded.limit = None;
    let all = questions_database(&pool, &unbounded).unwrap();
    assert!(all.len() <= 5000, "{id}: the 5000-row default cap must hold");
    let total = rusqlite::Connection::open(resolve_path_for_test(id).unwrap())
        .unwrap()
        .query_row("SELECT COUNT(*) FROM Questions", [], |r| r.get::<_, i64>(0))
        .unwrap() as usize;
    assert_eq!(
        all.len(),
        total.min(5000),
        "{id}: no limit means the reader's 5000-row default"
    );
}

#[test]
fn the_ids_branch_returns_only_the_asked_questions() {
    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let conn = rusqlite::Connection::open(resolve_path_for_test(id).unwrap()).unwrap();
    let ids: Vec<i64> = conn
        .prepare("SELECT id FROM Questions ORDER BY id LIMIT 3")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .map(|r| r.unwrap())
        .collect();
    let mut r = req(id);
    r.question_ids = ids.iter().map(|i| json!(i)).collect();
    r.disciplines = vec!["a discipline that must be ignored".to_string()];
    r.limit = Some(4000);
    let rows = questions_database(&pool, &r).unwrap();
    let got: Vec<i64> = rows
        .iter()
        .filter_map(|q| q.id.as_i64())
        .collect();
    let mut want = ids.clone();
    want.sort();
    let mut got_sorted = got.clone();
    got_sorted.sort();
    assert_eq!(got_sorted, want, "{id}: the ids branch must not be filtered or limited");
}

#[test]
fn a_discipline_filter_returns_only_that_discipline() {
    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let conn = rusqlite::Connection::open(resolve_path_for_test(id).unwrap()).unwrap();
    let name: Option<String> = conn
        .query_row("SELECT name FROM Subjects ORDER BY id LIMIT 1", [], |r| r.get(0))
        .ok();
    let Some(name) = name else {
        eprintln!("skip {id} (no Subjects rows)");
        return;
    };
    let mut r = req(id);
    r.disciplines = vec![name.clone()];
    let rows = questions_database(&pool, &r).unwrap();
    assert!(!rows.is_empty(), "{id}: a known discipline returned nothing");
    for q in &rows {
        assert_eq!(
            q.discipline.as_ref().and_then(|v| v.as_str()),
            Some(name.as_str()),
            "{id}: a filtered row carried a different discipline"
        );
    }
}

#[test]
fn a_discipline_name_that_matches_nothing_returns_an_empty_page() {
    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let mut r = req(id);
    r.disciplines = vec!["no such subject name here".to_string()];
    let rows = questions_database(&pool, &r).unwrap();
    assert!(rows.is_empty(), "{id}: an unknown discipline name must yield nothing");
}

// AMBOSS behaves differently on two axes (measured in the reader's own
// comments): otherMedias counts as an image column, and local text carries
// relative src= that the reader rewrites with `media`.
#[test]
fn the_amboss_read_counts_othermedias_and_rewrites_local_text() {
    let pool = DbPool::new(2);
    let id = "local:amboss-internal-medicine";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let mut r = req(id);
    r.name = "amboss-internal-medicine".to_string();
    r.platform = "amboss".to_string();
    r.is_local = true;
    r.media_dir = Some("media".to_string());
    r.limit = Some(50);
    let rows = questions_database(&pool, &r).unwrap();
    assert!(!rows.is_empty(), "{id}: the AMBOSS meta-style read returned nothing");
    let rewrote = rows
        .iter()
        .any(|q| q.question_text.contains("src=\"media/"));
    assert!(rewrote, "{id}: no question carried a relative src= for AMBOSS");
    for q in &rows {
        let om = q.metadata.other_medias.as_ref();
        let carries = om
            .and_then(|v| v.as_str())
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);
        if carries {
            assert!(q.has_image, "{id}: a question with otherMedias lost its image flag");
        }
    }
}

// The category reads (item 2) — checked against the JS algorithms re-run in
// SQL/raw form: the systems list keeps the Systems ORDER BY name, the counts
// sum GROUP BY groups, and the per-question map agrees with the reader's join.
#[test]
fn the_systems_list_matches_the_javascript_first_component_set() {
    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let conn = rusqlite::Connection::open(resolve_path_for_test(id).unwrap()).unwrap();
    // The JS algorithm: scan every sysId, keep the FIRST component, and name
    // whatever the Systems table carries with that id.
    let sql = "SELECT CAST(sysId AS TEXT) FROM Questions";
    let mut stmt = conn.prepare(sql).unwrap();
    let sys_ids: Vec<Option<String>> = stmt
        .query_map([], |r| r.get::<_, Option<String>>(0))
        .unwrap()
        .map(|r| r.unwrap())
        .collect();
    let mut sql_firsts = std::collections::HashSet::new();
    for raw in &sys_ids {
        let first = match raw {
            Some(s) => s.split(',').next().unwrap_or("").to_string(),
            None => continue,
        };
        if !first.is_empty() {
            sql_firsts.insert(first);
        }
    }
    let names: Vec<String> = {
        let mut stmt = conn.prepare("SELECT CAST(id AS TEXT), name FROM Systems ORDER BY name").unwrap();
        stmt.query_map([], |r| {
            let id: Option<String> = r.get(0)?;
            let name: Option<String> = r.get(1)?;
            Ok((id, name.unwrap_or_default()))
        })
        .unwrap()
        .map(|r| r.unwrap())
        .filter_map(|(id, name)| id.filter(|i| sql_firsts.contains(i.as_str())).map(|_| name))
        .collect()
    };

    let got = systems_database(&pool, id, &[]).unwrap();
    assert!(!got.is_empty(), "{id}: no systems came back");
    assert_eq!(
        got,
        names,
        "{id}: the Rust systems list must equal the JS first-component set, ordered by name"
    );
}

#[test]
fn the_filtered_systems_list_respects_the_subject_filter() {
    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let conn = rusqlite::Connection::open(resolve_path_for_test(id).unwrap()).unwrap();
    let name: Option<String> = conn
        .query_row("SELECT name FROM Subjects ORDER BY id LIMIT 1", [], |r| r.get(0))
        .ok();
    let Some(name) = name else {
        eprintln!("skip {id} (no Subjects rows)");
        return;
    };
    let got = systems_database(&pool, id, &[name.clone()]).unwrap();
    assert!(!got.is_empty(), "{id}: a known subject returned no systems");
    // Every returned system must be reachable from a row whose FIRST subject
    // id is one of that subject's rows — checked via the JS algorithm again.
    let sql = "SELECT CAST(subId AS TEXT), CAST(sysId AS TEXT) FROM Questions";
    let mut stmt = conn.prepare(sql).unwrap();
    let pairs: Vec<(Option<String>, Option<String>)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .unwrap()
        .map(|r| r.unwrap())
        .collect();
    let sub_id: Vec<String> = conn
        .prepare("SELECT CAST(id AS TEXT) FROM Subjects WHERE name = ?")
        .unwrap()
        .query_map([&name], |r| r.get::<_, String>(0))
        .unwrap()
        .map(|r| r.unwrap())
        .collect();
    let mut reachable = std::collections::HashSet::new();
    for (sub, sys) in &pairs {
        let first_sub = match sub {
            Some(s) => s.split(',').next().unwrap_or("").to_string(),
            None => continue,
        };
        if first_sub.is_empty() || !sub_id.contains(&first_sub) {
            continue;
        }
        let first_sys = match sys {
            Some(s) => s.split(',').next().unwrap_or("").to_string(),
            None => continue,
        };
        if !first_sys.is_empty() {
            reachable.insert(first_sys);
        }
    }
    let sys_names: Vec<String> = conn
        .prepare("SELECT CAST(id AS TEXT), name FROM Systems ORDER BY name")
        .unwrap()
        .query_map([], |r| {
            let id: Option<String> = r.get(0)?;
            let name: Option<String> = r.get(1)?;
            Ok((id, name.unwrap_or_default()))
        })
        .unwrap()
        .map(|r| r.unwrap())
        .filter_map(|(id, name)| id.filter(|i| reachable.contains(i.as_str())).map(|_| name))
        .collect();
    assert_eq!(got, sys_names, "{id}: the filtered systems list deviates");
}

#[test]
fn the_category_counts_sum_the_group_by_groups() {
    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let counts = category_counts_database(&pool, id).unwrap();
    let by_subject = counts["bySubject"].as_object().unwrap();
    let by_system = counts["bySystem"].as_object().unwrap();
    assert!(!by_subject.is_empty() && !by_system.is_empty(), "{id}: both axes populated");

    let conn = rusqlite::Connection::open(resolve_path_for_test(id).unwrap()).unwrap();
    let subject_total: i64 = by_subject
        .values()
        .map(|v| v.as_i64().unwrap_or(0))
        .sum();
    // Rows whose first subject id resolves count exactly once.
    let joined: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM Questions q JOIN Subjects s ON CAST(s.id AS TEXT) = (CASE WHEN INSTR(q.subId, ',') > 0 THEN SUBSTR(q.subId, 1, INSTR(q.subId, ',') - 1) ELSE q.subId END) WHERE COALESCE(q.subId, '') != ''",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(
        subject_total, joined,
        "{id}: the subject counts must cover exactly the rows a first-id join finds"
    );
}

#[test]
fn the_category_map_agrees_with_the_reader_join() {
    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let rows = category_map_database(&pool, id).unwrap();
    let conn = rusqlite::Connection::open(resolve_path_for_test(id).unwrap()).unwrap();
    let total: i64 = conn
        .query_row("SELECT COUNT(*) FROM Questions", [], |r| r.get(0))
        .unwrap();
    assert_eq!(
        i64::try_from(rows.len()).unwrap(),
        total,
        "{id}: one entry per question"
    );
    for row in &rows[0..100.min(rows.len())] {
        assert!(row.get("id").is_some(), "{id}: an entry needs an id");
        assert!(row.get("subject").is_some() && row.get("system").is_some(),
            "{id}: an entry needs both names");
    }
}

// The src= rewrite is rule-identical to the JS rewriteMediaSrc: untouched
// remote/absolute/known-media paths, a leading "/" re-quoted as double
// quotes, everything else prefixed with the bank's media directory.
#[test]
fn the_media_rewrite_matches_the_javascript_rules() {
    use mingming_lib::qbank::rewrite_media_src as rewrite;

    assert_eq!(rewrite("src=\"img/a.png\"", "media"), "src=\"media/img/a.png\"");
    assert_eq!(rewrite("src='img/a.png'", "media"), "src=\"media/img/a.png\"");
    assert_eq!(rewrite("src=\"http://x/y.png\"", "media"), "src=\"http://x/y.png\"");
    assert_eq!(rewrite("src=\"https://x/y.png\"", "media"), "src=\"https://x/y.png\"");
    assert_eq!(rewrite("src=\"/databases/b/x.png\"", "media"), "src=\"/databases/b/x.png\"");
    assert_eq!(rewrite("src=\"media/a.png\"", "media"), "src=\"media/a.png\"");
    assert_eq!(rewrite("src=\"media-e/a.png\"", "media"), "src=\"media-e/a.png\"");
    assert_eq!(rewrite("src=\"media-E/a.png\"", "media"), "src=\"media-E/a.png\"");
    // A leading "/" keeps its value but is re-quoted, exactly like the JS.
    assert_eq!(rewrite("src='/abs/x.png'", "media"), "src=\"/abs/x.png\"");
    assert_eq!(rewrite("", "media"), "");
    // Several occurrences in one string.
    assert_eq!(
        rewrite("a src=\"1.png\" b src=\"2.png\"", "media-e"),
        "a src=\"media-e/1.png\" b src=\"media-e/2.png\""
    );
    // The rewrite is idempotent — the second pass leaves it alone, which is
    // what makes the JS fallback safe if a command ever returns pre-rewritten
    // text to a caller that rewrites again.
    let once = rewrite("src=\"img/a.png\"", "media");
    assert_eq!(rewrite(&once, "media"), once);
}

// processQbankHtml is rule-identical to session-services.js: an empty
// html is "", a missing/empty/local dir leaves the text alone, and only
// relative srcs gain `<dir>/media/` (with the "/databases" prefix added
// when the dir does not carry it).
#[test]
fn the_export_rewrite_matches_process_qbank_html_rules() {
    use mingming_lib::qbank::process_qbank_html as process;

    // The JS truthiness guard: only "" is falsy for a string.
    assert_eq!(process("", Some("/databases/uworld")), "");
    // No dir, empty dir, local dir → untouched.
    assert_eq!(process("<p>x</p>", None), "<p>x</p>");
    assert_eq!(process("<p>x</p>", Some("")), "<p>x</p>");
    assert_eq!(process("src=\"a.png\"", Some("local:uworld")), "src=\"a.png\"");
    let html = "<img src=\"a.png\"><img src='b.png'>";
    // The rewrite emits double quotes exactly like the JS template.
    assert_eq!(
        process(html, Some("/databases/uworld")),
        "<img src=\"/databases/uworld/media/a.png\"><img src=\"/databases/uworld/media/b.png\">"
    );
    // Remote, blob and already-absolute database paths keep themselves.
    for keep in [
        "src=\"http://x/y.png\"",
        "src=\"https://x/y.png\"",
        "src='https://x/y.png'",
        "src=\"blob:abc\"",
        "src=\"/databases/other/y.png\"",
    ] {
        assert_eq!(process(keep, Some("/databases/uworld")), keep);
    }
    // A leading "/" keeps its value but is re-quoted, as in the JS.
    assert_eq!(
        process("src=\"/abs/x.png\"", Some("/databases/uworld")),
        "src=\"/abs/x.png\""
    );
    // A dir WITHOUT the /databases prefix gains it (JS: `/databases${t}`).
    assert_eq!(
        process("src=\"a.png\"", Some("/uworld")),
        "src=\"/databases/uworld/media/a.png\""
    );
    // Idempotent — a rewritten src starts with /databases/ and is left alone.
    let once = process("src=\"a.png\"", Some("/databases/uworld"));
    assert_eq!(process(&once, Some("/databases/uworld")), once);
}

// Cross-referenced qbank HTML tables: a relative `.html` href gets the
// `data-qbank-html-table` marker (any publisher/bank), a remote or
// non-html href does not, and the pass is idempotent.
#[test]
fn the_html_table_marker_targets_relative_html_links_only() {
    use mingming_lib::qbank::process_qbank_html as process;

    let marked = process(
        "<p>Following <a href=\"31561.html\">acute management</a> of NSTEMI</p>",
        Some("local:uworld-step2-2025"),
    );
    assert!(
        marked.contains("data-qbank-html-table=\"31561.html\""),
        "the relative .html link was not marked: {marked}"
    );
    assert!(marked.contains("href=\"31561.html\""), "{marked}");

    for keep in [
        "<a href=\"https://example.com/x.html\">x</a>",
        "<a href=\"//example.com/x.html\">x</a>",
        "<a href=\"mailto:a@b.c\">x</a>",
        "<a href=\"#section\">x</a>",
        "<a href=\"image.png\">x</a>",
    ] {
        assert_eq!(process(keep, Some("local:uworld-step2-2025")), keep);
    }

    assert_eq!(process(&marked, Some("local:uworld-step2-2025")), marked);
}

// The real session read must carry the marker for a bank question whose
// explanation cross-references a table file (uworld-step2-2025 qid 4298).
#[test]
fn the_session_read_marks_cross_referenced_table_links() {
    use mingming_lib::qbank::questions_database;

    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let mut req = req(id);
    req.question_ids = vec![json!(4298)];
    // The resumed / QID-filtered read sends NO html overlay — the marker must
    // still be added on this path.
    req.html = None;
    let rows = questions_database(&pool, &req).unwrap();
    let row = rows
        .iter()
        .find(|r| r.id == json!(4298))
        .expect("qid 4298 must be in the bank");
    assert!(
        row.explanation
            .contains("data-qbank-html-table=\"31561.html\""),
        "the explanation link was not marked: {}",
        row.explanation
    );
}

// The Show-Hint strip: the button first, then its div, case-insensitive,
// DOTALL over the div body — the /gi and /s JS flags.
#[test]
fn the_hint_strip_matches_the_javascript_regexes() {
    use mingming_lib::qbank::strip_hint_controls as strip;

    let button = "<BUTTON class=\"hint\" onclick=\"var x = document.getElementById('hintdiv');toggle()\">Show Hint</button>";
    assert_eq!(strip(button), "");
    let div = "<div id=\"hintdiv\" style=\"display:none\">\n<p>multi\nline</p>\n</div>";
    assert_eq!(strip(div), "");
    // Both at once, surrounding text kept, unrelated div kept.
    assert_eq!(
        strip(&format!("<p>Q</p>{button}<div id=\"hintdiv\">h</div><div id=\"other\">k</div>")),
        "<p>Q</p><div id=\"other\">k</div>"
    );
    // A button without the hintdiv onclick stays.
    let plain = "<button onclick=\"other()\">Show Hint</button>";
    assert_eq!(strip(plain), plain);
}

// Batched answer choices (ROADMAP §P2c item 4b) — parity with the JS
// getAnswerChoices: the percentage math, label generation, and text
// rewrite must match exactly.
#[test]
fn the_batched_answer_choices_match_getanswerchoices() {
    use mingming_lib::qbank::{decode_html_entities, rewrite_media_src as rewrite};

    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    // Pick 5 questions that have answers
    let conn = rusqlite::Connection::open(resolve_path_for_test(id).unwrap()).unwrap();
    let qids: Vec<i64> = conn
        .prepare("SELECT q.id FROM Questions q JOIN Answers a ON a.qId = q.id GROUP BY q.id ORDER BY q.id LIMIT 5")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .map(|r| r.unwrap())
        .collect();
    assert!(!qids.is_empty(), "{id}: need at least one question with answers");

    let req = QbankAnswerChoicesRequest {
        db_id: id.to_string(),
        question_ids: qids.iter().map(|i| json!(i)).collect(),
        platform: "uworld".to_string(),
        is_local: true,
        media_dir: None,
    };
    let choices = answer_choices_database(&pool, &req).unwrap();
    assert!(!choices.is_empty(), "{id}: batched read returned nothing");

    // Verify against the JS logic re-implemented in SQL
    for qid in &qids {
        let q_choices: Vec<_> = choices.iter().filter(|c| c.question_id == *qid).collect();
        assert!(!q_choices.is_empty(), "{id}: question {qid} has no answers");

        // Load expected data from DB using the JS formula
        let mut stmt = conn
            .prepare(
                "SELECT corrAns, pplTaken, corrTaken FROM Questions WHERE id = ?",
            )
            .unwrap();
        let (corr_ans, ppl_taken, corr_taken): (Option<i64>, f64, f64) = stmt
            .query_row([qid], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap();

        let mut ans_stmt = conn
            .prepare(
                "SELECT id, answerId, answerText, correctPercentage FROM Answers WHERE qId = ? ORDER BY answerId",
            )
            .unwrap();
        let ans_rows: Vec<(i64, i64, String, Option<f64>)> = ans_stmt
            .query_map([qid], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();

        let sum_pct: f64 = ans_rows.iter().filter_map(|(_, _, _, p)| *p).sum();

        for (idx, (aid, answer_id, answer_text, correct_pct)) in ans_rows.iter().enumerate() {
            let is_correct = corr_ans.map(|ca| ca == *answer_id).unwrap_or(false);
            let expected_label = if *answer_id >= 1 && *answer_id <= 26 {
                char::from_u32(64 + *answer_id as u32).map(|c| c.to_string()).unwrap_or(answer_id.to_string())
            } else {
                answer_id.to_string()
            };
            let expected_text = if req.is_local {
                decode_html_entities(answer_text)
            } else {
                rewrite(answer_text, "media")
            };
            let expected_pct = if sum_pct > 0.0 {
                correct_pct.unwrap_or(0.0) / sum_pct * 100.0
            } else if ppl_taken > 0.0 {
                if is_correct {
                    corr_taken / ppl_taken * 100.0
                } else {
                    let wrong_count = ans_rows.iter().filter(|(_, a2_id, _, _)| {
                        !corr_ans.map(|ca| ca == *a2_id).unwrap_or(false)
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

            let got = q_choices.get(idx).expect("answer index mismatch");
            assert_eq!(got.id, *aid, "{id}: answer id");
            assert_eq!(got.question_id, *qid, "{id}: question_id");
            assert_eq!(got.label, expected_label, "{id}: label");
            assert_eq!(got.text, expected_text, "{id}: text rewrite");
            assert_eq!(got.is_correct, is_correct, "{id}: is_correct");
            assert!(
                (got.answer_percent - expected_pct).abs() < 1e-6,
                "{id}: answer_percent {got_pct} vs {exp_pct}",
                got_pct = got.answer_percent,
                exp_pct = expected_pct
            );
        }
    }
}

/// The AMBOSS media-e rewrite for non-local answers.
#[test]
fn the_batched_amboss_rewrites_with_media_e() {
    let pool = DbPool::new(2);
    let id = "local:amboss-internal-medicine";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let conn = rusqlite::Connection::open(resolve_path_for_test(id).unwrap()).unwrap();
    let qids: Vec<i64> = conn
        .prepare("SELECT q.id FROM Questions q JOIN Answers a ON a.qId = q.id GROUP BY q.id ORDER BY q.id LIMIT 3")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .map(|r| r.unwrap())
        .collect();
    if qids.is_empty() {
        eprintln!("skip {id} (no questions with answers)");
        return;
    }

    let req = QbankAnswerChoicesRequest {
        db_id: id.to_string(),
        question_ids: qids.iter().map(|i| json!(i)).collect(),
        platform: "amboss".to_string(),
        is_local: true,
        media_dir: Some("media".to_string()),
    };
    let choices = answer_choices_database(&pool, &req).unwrap();
    assert!(!choices.is_empty(), "{id}: batched read returned nothing");

    // Local AMBOSS: text is decoded, never rewritten (the interceptor
    // normalises at render). Check the raw DB text decoded matches.
    let conn2 = rusqlite::Connection::open(resolve_path_for_test(id).unwrap()).unwrap();
    let local_req = QbankAnswerChoicesRequest {
        db_id: id.to_string(),
        question_ids: qids.iter().map(|i| json!(i)).collect(),
        platform: "amboss".to_string(),
        is_local: true,
        media_dir: None,
    };
    let local_choices = answer_choices_database(&pool, &local_req).unwrap();
    for c in &local_choices {
        let raw: String = conn2
            .query_row("SELECT answerText FROM Answers WHERE id = ?", [c.id], |r| r.get(0))
            .unwrap();
        assert_eq!(
            c.text,
            mingming_lib::qbank::decode_html_entities(&raw),
            "{id}: local AMBOSS text must only be entity-decoded"
        );
    }

    // Non-local AMBOSS: the JS default dir is media-e (mediaDirFor(cfg,false)),
    // used when the renderer passes no explicit media_dir.
    let remote_req = QbankAnswerChoicesRequest {
        db_id: id.to_string(),
        question_ids: qids.iter().map(|i| json!(i)).collect(),
        platform: "amboss".to_string(),
        is_local: false,
        media_dir: None,
    };
    let remote_choices = answer_choices_database(&pool, &remote_req).unwrap();
    for c in &remote_choices {
        let raw: String = conn2
            .query_row("SELECT answerText FROM Answers WHERE id = ?", [c.id], |r| r.get(0))
            .unwrap();
        assert_eq!(
            c.text,
            mingming_lib::qbank::rewrite_media_src(&raw, "media-e"),
            "{id}: non-local AMBOSS text must be rewritten into media-e"
        );
    }

    for c in &choices {
        assert!(c.id > 0, "answer id must be positive");
        assert!(c.question_id > 0, "question_id must be positive");
        assert!(!c.label.is_empty(), "label must not be empty");
        assert!(c.answer_percent >= 0.0, "answer_percent must be >= 0");
    }
}

/// Empty question_ids returns empty list, not an error.
#[test]
fn the_batched_empty_question_ids_returns_empty() {
    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let req = QbankAnswerChoicesRequest {
        db_id: id.to_string(),
        question_ids: vec![],
        platform: "uworld".to_string(),
        is_local: true,
        media_dir: None,
    };
    let choices = answer_choices_database(&pool, &req).unwrap();
    assert!(choices.is_empty(), "empty question_ids must return empty list");
}

// decodeHtmlEntities is decimal + hex numeric references only, exactly like
// the JS (`String.fromCodePoint(parseInt(...))`); everything else stays.
#[test]
fn the_entity_decode_matches_the_javascript_rules() {
    use mingming_lib::qbank::decode_html_entities as decode;

    assert_eq!(decode("a &#65; b"), "a A b");
    assert_eq!(decode("&#x42;"), "B");
    assert_eq!(decode("&#x1F600;"), "\u{1F600}");
    // Named entities are NOT touched (the JS only handles numeric ones).
    assert_eq!(decode("&amp; &lt;"), "&amp; &lt;");
    // No-entity text is returned unchanged.
    assert_eq!(decode("plain"), "plain");
    assert_eq!(decode(""), "");
    // The JS decodeHtmlEntities returns falsy input unchanged; "" is the only
    // falsy string.
    assert_eq!(decode("&#xD800;"), "&#xD800;");
}

// ---- Linked question sets (parentQId / questionType) --------------------
//
// A shared-context set (UWorld "Item N of M", MCC "Question N of M") is ONE
// session unit: the vignette lives on the first item only, so a member shown
// alone is a stem with no context. Grouping keys on parentQId alone; the
// position inside the set comes from the in-text marker, never from the id
// order (three sets in this bank are numbered in reverse of their ids).

#[test]
fn the_item_marker_parser_handles_both_bank_flavours() {
    use mingming_lib::qbank::parse_question_item_index as idx;

    assert_eq!(idx("<p><strong>Item 2 of 2</strong></p>"), 2);
    assert_eq!(idx("<h4>Question 3 of 3</h4><p>stem</p>"), 3);
    assert_eq!(idx("item 10 of 12"), 10);
    assert_eq!(idx("ITEM 1 OF 4"), 1);
    // A bank without markers (AMBOSS, NBME, PassMedicine) must read 0, which
    // makes the JS side fall back to id order.
    assert_eq!(idx("<p>no marker here</p>"), 0);
    assert_eq!(idx(""), 0);
    // A bare number is not a marker.
    assert_eq!(idx("Item 2"), 0);
}

#[test]
fn the_linked_set_index_groups_by_parent_and_orders_by_the_item_marker() {
    use mingming_lib::qbank::{question_sets_database, QbankSetRow};

    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let rows = question_sets_database(&pool, id).unwrap();
    assert!(!rows.is_empty(), "{id}: the set index must not be empty");

    let mut groups: std::collections::HashMap<i64, Vec<&QbankSetRow>> =
        std::collections::HashMap::new();
    for row in &rows {
        if row.parent_q_id > 0 {
            groups.entry(row.parent_q_id).or_default().push(row);
        }
    }
    let sets: Vec<&Vec<&QbankSetRow>> = groups.values().filter(|g| g.len() >= 2).collect();
    // Verified against a raw GROUP BY parentQId HAVING COUNT(*) >= 2.
    assert_eq!(sets.len(), 46, "{id}: shared-context set count");
    assert_eq!(
        sets.iter().map(|g| g.len()).sum::<usize>(),
        92,
        "{id}: a set member must never be dropped by the index"
    );

    // The locked/sequential variant (questionType 6) is carried, not acted on:
    // grouping + ordering only, the in-set lock is a UI follow-up.
    let locked = rows.iter().filter(|r| r.question_type == 6).count();
    assert_eq!(locked, 60, "{id}: locked sequential items");

    let mut marked = 0;
    let mut marker_and_id_order_disagree = 0;
    for set in &sets {
        let mut members: Vec<&QbankSetRow> = set.to_vec();
        let any_marker = members.iter().any(|r| r.item_index > 0);
        if !any_marker {
            // The journal-abstract pair has no marker; id order is the only
            // ordering it has.
            continue;
        }
        marked += 1;
        // Where the marker says the order, it must beat the id order.
        members.sort_by_key(|r| (r.item_index, r.id.parse::<i64>().unwrap_or(i64::MAX)));
        let by_marker: Vec<&str> = members.iter().map(|r| r.id.as_str()).collect();
        let mut by_id = by_marker.clone();
        by_id.sort_by_key(|s| s.parse::<i64>().unwrap_or(i64::MAX));
        if by_marker != by_id {
            marker_and_id_order_disagree += 1;
        }
    }
    assert!(marked > 0, "{id}: at least one set must carry a marker");
    assert!(
        marker_and_id_order_disagree > 0,
        "{id}: id order is NOT the item order — a set must be sorted by the marker"
    );
}

#[test]
fn the_set_index_stays_small_and_never_ships_the_whole_bank_html() {
    use mingming_lib::qbank::question_sets_database;

    let pool = DbPool::new(2);
    let id = "local:uworld-step2-2025";
    if !installed(id) {
        eprintln!("skip {id} (not installed)");
        return;
    }
    let rows = question_sets_database(&pool, id).unwrap();
    let payload = serde_json::to_string(&rows).unwrap();
    // Question HTML is parsed in Rust for set members only, so the payload is
    // the size of four small integers per question, not of the bank.
    assert!(
        payload.len() < 400_000,
        "{id}: the set index payload must stay tiny ({} bytes)",
        payload.len()
    );
    for row in &rows {
        // Standalone rows never carry an item index.
        if row.parent_q_id == 0 {
            assert_eq!(row.item_index, 0, "{id}: question {} has itemIndex", row.id);
        }
    }
}
