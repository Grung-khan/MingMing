// resource_paths.rs — a resource id and the folder it is stored under must
// be the same string.
//
// The importer wrote a bank into a folder named after the zip's own top
// folder ("KMU_2nd_Year_PulsePrep" -> "kmu_2nd_year_pulseprep"), while the
// renderer asked for it under a sanitized id ("kmu-2nd-year-pulseprep").
// The database could not be found, and the bank would not open.
//
// Two things are pinned here:
//   1. the importer and the renderer sanitize a name the SAME way;
//   2. the resolver finds a folder whose name differs from the id only in
//      its separators, so a bank imported before the fix still opens.

use mingming_lib::db_commands::resolve_path_for_test;
use mingming_lib::db_pool::DbPool;

fn installed(id: &str) -> bool {
    mingming_lib::db_commands::resolve_path_for_test(id)
        .map(|p| p.is_file())
        .unwrap_or(false)
}

/// The same expectations as tests/electron/resource-id.test.cjs - if the two
/// sides drift apart, one of the two tests fails.
const NAMES: &[(&str, &str)] = &[
    ("KMU_2nd_Year_PulsePrep", "kmu-2nd-year-pulseprep"),
    ("uworld-step2-2025", "uworld-step2-2025"),
    ("My Bank", "my-bank"),
    ("Bank (2024)", "bank-2024"),
    ("bank.db", "bank"),
];

#[test]
fn the_importer_sanitizes_a_name_the_same_way_the_renderer_does() {
    for (input, want) in NAMES {
        assert_eq!(
            mingming_lib::commands::safe_resource_id_for_test(input),
            *want,
            "{input:?} must sanitize to {want:?}"
        );
    }
}

#[test]
fn a_folder_whose_name_differs_only_in_separators_is_still_found() {
    // The bank that broke: imported before the two sanitizers were made to
    // agree, so the folder is underscored and the id is dashed.
    let base = mingming_lib::db_commands::resolve_path_for_test("local:__nothing__")
        .unwrap_or_else(|e| panic!("resolve base: {e}"));
    let base = base.parent().unwrap().to_path_buf();
    let underscored = base.join("kmu_2nd_year_pulseprep");
    if !underscored.is_dir() {
        eprintln!("skip (the underscored folder is not installed)");
        return;
    }
    let resolved = resolve_path_for_test("local:kmu-2nd-year-pulseprep")
        .unwrap_or_else(|e| panic!("resolve: {e}"));
    assert!(
        resolved.is_file(),
        "the resolver must find the folder whose name differs only in separators: got {}",
        resolved.display()
    );
}

#[test]
fn a_bank_that_is_installed_still_resolves_by_its_exact_id() {
    for id in [
        "local:uworld-step2-2025",
        "local:uptodate",
        "local:uworld-library",
    ] {
        if !installed(id) {
            eprintln!("skip {id} (not installed)");
            continue;
        }
        let p = resolve_path_for_test(id).unwrap_or_else(|e| panic!("{id}: {e}"));
        assert!(p.is_file(), "{id} must resolve to a file: {}", p.display());
    }
}

#[test]
fn a_database_that_is_not_installed_fails_cleanly() {
    let pool = DbPool::new(2);
    assert!(!installed("local:no-such-bank"));
    let _ = pool;
}
