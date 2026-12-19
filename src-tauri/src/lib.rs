mod anki;
pub mod backup;
pub mod commands;
pub mod db_commands;
pub mod db_pool;
pub mod notes;
pub mod qbank;
pub mod resource_manifest;
pub mod user_data;

use db_pool::DbPool;
use percent_encoding::percent_decode_str;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::Manager;
use user_data::UserDataState;

pub(crate) fn resolve_local_databases_dir() -> std::path::PathBuf {
    // 1. Internal storage (Rust import_database_zip stores here)
    let primary = dirs::data_dir()
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("MingMing")
        .join("local-databases");
    if primary.exists() {
        return primary;
    }
    // 2. Also check data_local_dir (some Android versions differ)
    if let Some(local) = dirs::data_local_dir() {
        let local_path = local.join("MingMing").join("local-databases");
        if local_path.exists() {
            return local_path;
        }
    }
    // 3. Android: prefer external files dir (user-visible, matches Kotlin bridge)
    #[cfg(target_os = "android")]
    {
        let candidates = [
            "/storage/emulated/0/Android/data/com.mingming.app/files/local-databases",
            "/sdcard/Android/data/com.mingming.app/files/local-databases",
        ];
        for c in &candidates {
            let p = std::path::PathBuf::from(c);
            if p.exists() {
                return p;
            }
        }
        if let Some(home) = dirs::home_dir() {
            let ext = home.join("Android/data/com.mingming.app/files/local-databases");
            if ext.exists() {
                return ext;
            }
        }
        // Default: create external (dirs::data_dir() returns .local/share on Android — wrong)
        let external = std::path::PathBuf::from(
            "/storage/emulated/0/Android/data/com.mingming.app/files/local-databases",
        );
        let _ = std::fs::create_dir_all(&external);
        return external;
    }
    #[cfg(not(target_os = "android"))]
    primary
}

/// The paths a custom-scheme URI may refer to, relative to the
/// local-databases root.
///
/// WebKitGTK keeps the resource dir in the URI authority
/// (mingming-local://<dir>/<file>), while Windows/Android remap through
/// http://mingming-local.localhost/ and keep the dir in the path. Both
/// forms have to resolve, so both are tried.
fn local_uri_candidates(host: &str, path: &str) -> Vec<String> {
    let path = path.trim_start_matches('/');
    let mut out = Vec::new();
    let host_lower = host.to_ascii_lowercase();
    if !host.is_empty()
        && !host_lower.eq("mingming-local")
        && !host_lower.starts_with("mingming-local.localhost")
        && !host_lower.starts_with("localhost")
    {
        out.push(format!("{}/{}", host, path));
    }
    out.push(path.to_string());
    out
}

/// A URI path may only name a resource *inside* the local-databases root.
///
/// The path arrives percent-decoded from the webview, so it is untrusted:
/// `..` segments would escape the root and a leading `/` would jump to the
/// filesystem root. Only `Normal` components survive; `CurDir` is dropped and
/// anything that could change the root is rejected outright.
fn sanitize_rel_path(decoded: &str) -> Option<PathBuf> {
    let mut out = PathBuf::new();
    for component in Path::new(decoded).components() {
        match component {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    if out.as_os_str().is_empty() {
        None
    } else {
        Some(out)
    }
}

/// Resolve `rel` under `base_real` (already canonicalized) and accept it only
/// when it is a regular file that still lives inside the root. A symlink in
/// the root pointing elsewhere resolves to its target, which fails the
/// containment check.
fn confined_file(base_real: &Path, rel: &Path) -> Option<PathBuf> {
    let real = base_real.join(rel).canonicalize().ok()?;
    if real.is_file() && real.starts_with(base_real) {
        Some(real)
    } else {
        None
    }
}

fn serve_local_file(
    _ctx: tauri::UriSchemeContext<'_, tauri::Wry>,
    request: tauri::http::Request<Vec<u8>>,
) -> tauri::http::Response<Vec<u8>> {
    // Handle CORS preflight
    if *request.method() == tauri::http::Method::OPTIONS {
        return tauri::http::Response::builder()
            .status(204)
            .header("Access-Control-Allow-Origin", "*")
            .header("Access-Control-Allow-Methods", "GET, OPTIONS")
            .header("Access-Control-Allow-Headers", "*")
            .body(Vec::new())
            .unwrap();
    }

    let uri = request.uri();
    let host = uri.host().unwrap_or("").to_string();
    let path = uri.path();
    let rel_candidates = local_uri_candidates(&host, path);

    let base_dir = resolve_local_databases_dir();
    let base_real = base_dir
        .canonicalize()
        .unwrap_or_else(|_| base_dir.clone());
    for rel in rel_candidates {
        let decoded = percent_decode_str(&rel).decode_utf8_lossy().into_owned();
        let Some(sanitized) = sanitize_rel_path(&decoded) else {
            continue;
        };
        let Some(file_path) = confined_file(&base_real, &sanitized) else {
            continue;
        };
        let data = match std::fs::read(&file_path) {
            Ok(d) => d,
            Err(_) => {
                return tauri::http::Response::builder()
                    .status(500)
                    .header("Access-Control-Allow-Origin", "*")
                    .body(Vec::new())
                    .unwrap();
            }
        };

        let ext = file_path.extension().and_then(|e| e.to_str()).unwrap_or("");
        let mime = match ext {
            "db" | "sqlite" | "sqlite3" | "bin" => "application/octet-stream",
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "gif" => "image/gif",
            "svg" => "image/svg+xml",
            "webp" => "image/webp",
            "ico" => "image/x-icon",
            "mp4" => "video/mp4",
            "woff2" => "font/woff2",
            "ttf" => "font/ttf",
            "json" => "application/json",
            _ => "application/octet-stream",
        };

        return tauri::http::Response::builder()
            .header("Content-Type", mime)
            .header("Content-Length", data.len())
            .header("Access-Control-Allow-Origin", "*")
            .body(data)
            .unwrap();
    }
    tauri::http::Response::builder()
        .status(404)
        .header("Access-Control-Allow-Origin", "*")
        .body(Vec::new())
        .unwrap()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(UserDataState(Mutex::new(None), Mutex::new(None)))
        .manage(std::sync::Arc::new(DbPool::new(4)))
        .register_uri_scheme_protocol("mingming-local", serve_local_file)
        .invoke_handler(tauri::generate_handler![
            commands::read_local_db_file,
            commands::read_bundled_file,
            commands::list_local_databases,
            commands::local_resource_usage,
            commands::delete_local_resource,
            commands::open_external_url,
            commands::get_app_data_path,
            commands::read_file,
            commands::list_files,
            commands::write_text_file,
            commands::write_base64_file,
            commands::write_font_file,
            commands::read_font_file,
            commands::list_font_files,
            commands::delete_font_files,
            commands::get_machine_id,
            commands::import_database_zip,
            commands::import_database_zip_from_path,
            commands::write_zip_chunk,
            commands::finalize_zip_chunks,
            commands::remove_temp_file,
            user_data::ud_get_all,
            user_data::ud_put_many,
            user_data::ud_delete_many,
            user_data::ud_backup_import,
            backup::ud_backup_export,
            backup::ud_backup_import_json,
            user_data::ud_clear_groups,
            commands::save_pasted_image,
            user_data::ud_migration_state,
            user_data::ud_mark_migrated,
            user_data::ud_info,
            db_commands::db_query,
            db_commands::db_exec,
            db_commands::db_register,
            db_commands::db_close,
            db_commands::db_list,
            db_commands::db_search,
            db_commands::db_search_questions,
            db_commands::db_toc_search,
            db_commands::db_toc_index,
            notes::notes_list_topics,
            notes::notes_create_topic,
            notes::notes_rename_topic,
            notes::notes_delete_topic,
            notes::notes_list,
            notes::notes_get,
            notes::notes_create,
            notes::notes_update,
            notes::notes_delete,
            notes::notes_move,
            notes::notes_import_legacy,
            notes::notes_export_json,
            qbank::qbank_question_meta,
            qbank::qbank_questions,
            qbank::qbank_systems,
            qbank::qbank_category_counts,
            qbank::qbank_category_map,
            qbank::qbank_answer_choices,
            qbank::qbank_question_sets,
            anki::export_anki,
        ])
        .setup(|app| {
            user_data::init_user_data(app);
            // The notebook is a normal library resource; it must exist before
            // the renderer discovers local-databases.
            if let Err(e) = notes::ensure_notebook_resource() {
                eprintln!("notebook bootstrap failed: {e}");
            }
            #[cfg(not(target_os = "android"))]
            {
                if let Some(window) = app.get_webview_window("main") {
                    if let Some(monitor) = window
                        .available_monitors()
                        .ok()
                        .and_then(|m| m.into_iter().next())
                    {
                        let size = monitor.size();
                        let w = (size.width as f64 * 0.55) as u32;
                        let h = (size.height as f64 * 0.6) as u32;
                        let _ = window.set_size(tauri::LogicalSize::new(w, h));
                        let _ = window.center();
                    }
                }
            }
            // Intercept external http/https link clicks — open in system browser
            if let Some(window) = app.get_webview_window("main") {
                let script = r#"
                    document.addEventListener('click', function(e) {
                        var el = e.target;
                        while (el && el.tagName !== 'A') el = el.parentElement;
                        if (!el) return;
                        var href = el.getAttribute('href') || '';
                        if (/^https?:\/\//i.test(href)) {
                            e.preventDefault();
                            e.stopPropagation();
                            if (window.__TAURI__ && window.__TAURI__.core) {
                                window.__TAURI__.core.invoke('open_external_url', { url: href });
                            }
                        }
                    }, true);
                    // Also intercept window.open() for http/https
                    var _origOpen = window.open;
                    window.open = function(url) {
                        if (url && /^https?:\/\//i.test(url)) {
                            if (window.__TAURI__ && window.__TAURI__.core) {
                                window.__TAURI__.core.invoke('open_external_url', { url: url });
                            }
                            return null;
                        }
                        return _origOpen.apply(this, arguments);
                    };
                "#;
                let _ = window.eval(script);
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod uri_tests {
    use super::{confined_file, local_uri_candidates, sanitize_rel_path};
    use std::path::PathBuf;

    /// The renderer builds mingming-local://<resource dir>/<folder>/<file>.
    /// On WebKitGTK the dir is the authority, so it has to be part of the
    /// resolved path.
    #[test]
    fn authority_form_resolves_to_dir_and_path() {
        let c = local_uri_candidates("uworld-step2-2025", "/media/x.jpg");
        assert_eq!(c[0], "uworld-step2-2025/media/x.jpg");
    }

    /// On Windows and Android the scheme is rewritten to
    /// http://mingming-local.localhost/<dir>/<file>, so the dir is in the
    /// path and the authority must be ignored.
    #[test]
    fn rewritten_form_resolves_to_path_only() {
        let c = local_uri_candidates("mingming-local.localhost", "/uworld-step2-2025/media/x.jpg");
        assert_eq!(c, vec!["uworld-step2-2025/media/x.jpg".to_string()]);
    }

    #[test]
    fn an_empty_authority_does_not_produce_a_leading_slash() {
        let c = local_uri_candidates("", "/media/x.jpg");
        assert_eq!(c, vec!["media/x.jpg".to_string()]);
    }

    #[test]
    fn sanitize_rejects_paths_that_escape_the_root() {
        assert_eq!(sanitize_rel_path("../x"), None);
        assert_eq!(sanitize_rel_path("a/../../x"), None);
        assert_eq!(sanitize_rel_path("/etc/passwd"), None);
        assert_eq!(sanitize_rel_path(""), None);
        assert_eq!(sanitize_rel_path("./."), None);
    }

    #[test]
    fn sanitize_drops_cur_dir_components() {
        assert_eq!(sanitize_rel_path("a/./b"), Some(PathBuf::from("a/b")));
        assert_eq!(
            sanitize_rel_path("uworld/media/x.jpg"),
            Some(PathBuf::from("uworld/media/x.jpg"))
        );
    }

    #[cfg(unix)]
    #[test]
    fn symlink_escaping_the_root_is_rejected() {
        let base = std::env::temp_dir().join(format!("mm-confine-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let root = base.join("root");
        let outside = base.join("outside");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("secret.txt"), b"secret").unwrap();
        std::fs::write(root.join("inside.txt"), b"inside").unwrap();
        std::os::unix::fs::symlink(outside.join("secret.txt"), root.join("link.txt")).unwrap();

        let root_real = root.canonicalize().unwrap();
        assert_eq!(confined_file(&root_real, &PathBuf::from("inside.txt")), Some(root_real.join("inside.txt")));
        assert_eq!(confined_file(&root_real, &PathBuf::from("link.txt")), None);
        assert_eq!(confined_file(&root_real, &PathBuf::from("missing.txt")), None);

        let _ = std::fs::remove_dir_all(&base);
    }
}
