use crate::db_pool::DbPool;
use crate::paths::{app_files_dir, local_databases_dir, tmp_imports_dir};
use serde_json::{json, Value};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{Emitter, State};

/// The id a resource is stored under.
///
/// This MUST produce exactly what the renderer's `sanitizeResourceId`
/// (unified-resource-manager.js) produces: the id is the name of the folder
/// the bank is written to, and the renderer looks the database up by that
/// id. The two used to disagree - this one kept underscores, the JS turned
/// them into dashes - so a bank imported as `kmu_2nd_year_pulseprep` was
/// stored in a folder the app then asked for as `kmu-2nd-year-pulseprep`,
/// and could not be opened.
pub fn safe_resource_id_for_test(value: &str) -> String {
    safe_resource_id(value)
}

fn safe_resource_id(value: &str) -> String {
    let lowered = value.to_lowercase();
    // Strip a trailing archive/database extension, like the JS does.
    let stem = lowered
        .strip_suffix(".zip")
        .or_else(|| lowered.strip_suffix(".sqlite3"))
        .or_else(|| lowered.strip_suffix(".sqlite"))
        .or_else(|| lowered.strip_suffix(".db"))
        .or_else(|| lowered.strip_suffix(".bin"))
        .unwrap_or(&lowered);
    // Every run of characters that is not a letter or a digit becomes one
    // dash - the same rule the JS applies with its `[^a-z0-9]+` replace.
    let mut cleaned = String::new();
    let mut prev_dash = false;
    for c in stem.chars() {
        if c.is_ascii_alphanumeric() {
            cleaned.push(c);
            prev_dash = false;
        } else if !prev_dash {
            cleaned.push('-');
            prev_dash = true;
        }
    }
    let trimmed = cleaned.trim_matches('-');
    if trimmed.is_empty() {
        format!(
            "imported-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis()
        )
    } else {
        trimmed.to_string()
    }
}

fn pick_primary_db(files: &[String]) -> Option<String> {
    let db_candidates: Vec<&String> = files
        .iter()
        .filter(|f| {
            let lower = f.to_lowercase();
            (lower.ends_with(".db") || lower.ends_with(".sqlite") || lower.ends_with(".sqlite3"))
                && !lower.ends_with("-wal")
                && !lower.ends_with("-shm")
        })
        .collect();
    if let Some(first) = db_candidates.first() {
        return Some(first.to_string());
    }
    files
        .iter()
        .find(|f| f.to_lowercase().ends_with(".bin"))
        .cloned()
}

/// Hard caps for one ZIP extraction. A content ZIP is a database plus media,
/// so the byte caps are generous - they exist to stop a decompression bomb
/// (a few KB of ZIP expanding to terabytes), not to police real imports.
#[derive(Debug, Clone, Copy)]
pub struct ExtractLimits {
    pub max_entries: usize,
    pub max_entry_bytes: u64,
    pub max_total_bytes: u64,
}

impl Default for ExtractLimits {
    fn default() -> Self {
        Self {
            max_entries: 100_000,
            max_entry_bytes: 4 * 1024 * 1024 * 1024,
            max_total_bytes: 8 * 1024 * 1024 * 1024,
        }
    }
}

/// Max total bytes accepted by the chunked ZIP upload (write_zip_chunk).
/// Kept in sync with ExtractLimits::default().max_total_bytes so the upload
/// and the extractor enforce the same ceiling.
pub const MAX_CHUNK_UPLOAD_BYTES: u64 = 8 * 1024 * 1024 * 1024;

/// The one ZIP extractor: both import commands and the tests go through it.
///
/// - every entry path is reduced by `sanitize_rel_path` (ParentDir, RootDir
///   and Prefix are rejected, never silently re-rooted);
/// - `__MACOSX` and dot entries are skipped (metadata, not content);
/// - reads are capped by `limits` through `Read::take`, so a lying entry
///   header cannot write more than the cap: an entry is read to at most
///   cap+1 bytes and one byte over fails the extraction with ZIP_TOO_LARGE.
///
/// `on_entry` is called with the cleaned relative name after each entry.
fn extract_zip_safe<R: std::io::Read + std::io::Seek>(
    archive: &mut zip::ZipArchive<R>,
    dest: &Path,
    limits: ExtractLimits,
    mut on_entry: impl FnMut(&str),
) -> Result<(), String> {
    if archive.len() > limits.max_entries {
        return Err(format!(
            "ZIP_TOO_LARGE: {} entries (max {})",
            archive.len(),
            limits.max_entries
        ));
    }
    let mut total: u64 = 0;
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("entry read: {}", e))?;
        // The raw name, not mangled_name(): the sanitizer below is the one
        // place that decides what a path may contain, and mangled_name would
        // already have silently dropped the `..` this wants to reject.
        let path_str = entry.name().replace('\\', "/");

        if path_str.is_empty() {
            continue;
        }

        let clean: String = path_str
            .chars()
            .filter(|c| {
                *c != '\0'
                    && *c != ':'
                    && *c != '<'
                    && *c != '>'
                    && *c != '"'
                    && *c != '|'
                    && *c != '?'
                    && *c != '*'
            })
            .collect();

        let cleaned = clean.trim_start_matches('/');
        if cleaned.is_empty() {
            continue;
        }

        // Reject traversal before the metadata skips: `../evil` must be an
        // error, not silently skipped as a dot entry.
        let Some(rel) = crate::sanitize_rel_path(cleaned) else {
            return Err(format!("ZIP_PATH_INVALID: {}", cleaned));
        };

        if cleaned.starts_with("__MACOSX") || cleaned.starts_with('.') {
            continue;
        }

        let out_path = dest.join(&rel);

        if entry.is_dir() {
            fs::create_dir_all(&out_path).map_err(|e| format!("dir create {}: {}", cleaned, e))?;
        } else {
            let cap = limits
                .max_entry_bytes
                .min(limits.max_total_bytes.saturating_sub(total));
            if entry.size() > cap {
                return Err(format!(
                    "ZIP_TOO_LARGE: {} declares {} bytes (cap {})",
                    cleaned,
                    entry.size(),
                    cap
                ));
            }
            let mut buf = Vec::with_capacity(entry.size().min(1 << 20) as usize);
            (&mut entry)
                .take(cap + 1)
                .read_to_end(&mut buf)
                .map_err(|e| format!("read {}: {}", cleaned, e))?;
            if buf.len() as u64 > cap {
                return Err(format!(
                    "ZIP_TOO_LARGE: {} exceeds the extraction cap ({} bytes)",
                    cleaned, cap
                ));
            }
            total += buf.len() as u64;
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("parent create {}: {}", cleaned, e))?;
            }
            fs::write(&out_path, &buf).map_err(|e| format!("write {}: {}", cleaned, e))?;
        }
        on_entry(cleaned);
    }
    Ok(())
}

/// Every file under `root`, as paths relative to `root` with `/`
/// separators.
///
/// The root is passed down on purpose: stripping the *current* directory
/// (the old behaviour) returned a bare file name inside a nested folder, so
/// `root/a/b/x.db` listed as `x.db` and the manifest's primaryDb check
/// could never see a file in a subfolder.
fn list_files_recursive(root: &Path, current: &Path) -> Vec<String> {
    let mut out = Vec::new();
    if let Ok(entries) = fs::read_dir(current) {
        for entry in entries.flatten() {
            let full = current.join(entry.file_name());
            if full.is_dir() {
                out.extend(list_files_recursive(root, &full));
            } else if full.is_file() {
                if let Ok(rel) = full.strip_prefix(root) {
                    out.push(rel.to_string_lossy().replace('\\', "/"));
                }
            }
        }
    }
    out
}

fn title_from_id(id: &str) -> String {    id.replace('_', "-")
        .split('-')
        .filter(|s| !s.is_empty())
        .map(|part| {
            let mut chars = part.chars();
            match chars.next() {
                None => String::new(),
                Some(first) => {
                    let upper: String = first.to_uppercase().collect();
                    upper + chars.as_str()
                }
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Read a content-db file by path relative to the local-databases root.
///
/// Confinement: `rel` is sanitized (no `..` / absolute / prefix components)
/// and the resolved real path must be a regular file inside the canonicalized
/// root. Symlink escapes are rejected. This is the only renderer-facing read
/// for content-db bytes (2026-12 security pass).
pub fn read_local_db_file_at(base: &Path, rel: &str) -> Result<Vec<u8>, String> {
    let base_real = base.canonicalize().unwrap_or_else(|_| base.to_path_buf());
    let sanitized = crate::sanitize_rel_path(rel)
        .ok_or_else(|| format!("LOCAL_DB_PATH_INVALID: {rel}"))?;
    let file_path = crate::confined_file(&base_real, &sanitized)
        .ok_or_else(|| format!("LOCAL_DB_PATH_INVALID: {rel}"))?;
    fs::read(&file_path).map_err(|e| e.to_string())
}

/// ROADMAP §P2c item 5: return the file's RAW bytes over the IPC channel
/// (`tauri::ipc::Response`) — the invoke promise in the renderer resolves
/// an ArrayBuffer directly. The old return carried one base64 string of the
/// whole file plus its atob/per-char copy in JS; media reads now allocate
/// once. Consumers detect the old JSON shape ({buffer, size, path,
/// encoding}) as a fallback, so an older renderer against a newer binary
/// (and vice versa) still decodes.
#[tauri::command]
pub async fn read_local_db_file(rel_path: String) -> Result<tauri::ipc::Response, String> {
    let data = read_local_db_file_at(&local_databases_dir(), &rel_path)?;
    Ok(tauri::ipc::Response::new(data))
}

/// A chunk file name is a single plain file name: the renderer sends
/// `<timestamp>.zip`. Anything that could name a path (separators, `..`,
/// hidden names) is rejected, never silently re-rooted - a chunk upload must
/// not be able to write outside the import temp root.
fn sanitize_chunk_filename(filename: &str) -> Result<String, String> {
    if filename.is_empty()
        || filename.starts_with('.')
        || filename.contains('/')
        || filename.contains('\\')
        || filename.contains('\0')
    {
        return Err(format!("TEMP_FILE_NAME_INVALID: {filename}"));
    }
    Ok(filename.to_string())
}

fn write_zip_chunk_at(data: &str, filename: &str, root: &Path, max_total: u64) -> Result<(), String> {
    use base64::Engine;
    use std::io::Write;

    let filename = sanitize_chunk_filename(filename)?;
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|e| format!("Base64 decode error: {}", e))?;

    fs::create_dir_all(root).map_err(|e| e.to_string())?;
    let path = root.join(&filename);

    let existing = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let next = existing.saturating_add(decoded.len() as u64);
    if next > max_total {
        let _ = fs::remove_file(&path);
        return Err(format!(
            "ZIP_TOO_LARGE: {} bytes exceeds cap {} bytes",
            next, max_total
        ));
    }

    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|e| e.to_string())?;

    file.write_all(&decoded).map_err(|e| e.to_string())?;
    Ok(())
}

fn finalize_zip_chunks_at(filename: &str, root: &Path) -> Result<String, String> {
    let filename = sanitize_chunk_filename(filename)?;
    let path = root.join(&filename);
    if !path.exists() {
        return Err("TEMP_FILE_NOT_FOUND".to_string());
    }
    Ok(path.to_string_lossy().to_string())
}

fn remove_zip_chunks_at(filename: &str, root: &Path) -> Result<(), String> {
    let filename = sanitize_chunk_filename(filename)?;
    let path = root.join(&filename);
    if path.exists() {
        fs::remove_file(&path).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub async fn write_zip_chunk(data: String, filename: String) -> Result<(), String> {
    write_zip_chunk_at(&data, &filename, &tmp_imports_dir(), MAX_CHUNK_UPLOAD_BYTES)
}

#[tauri::command]
pub async fn finalize_zip_chunks(filename: String) -> Result<String, String> {
    finalize_zip_chunks_at(&filename, &tmp_imports_dir())
}

/// Drop the uploaded chunks of one import by name. The renderer passes only a
/// sanitized filename (never a raw path). 2026-12 security pass.
#[tauri::command]
pub async fn remove_zip_chunks(filename: String) -> Result<(), String> {
    remove_zip_chunks_at(&filename, &tmp_imports_dir())
}

/// Remove everything in the import temp root older than `max_age`: an
/// abandoned chunk upload or a crashed import would otherwise stay forever.
/// Invoked at startup from lib.rs setup (renderer command removed, 2026-12).
pub fn cleanup_tmp_imports(max_age: std::time::Duration) {
    let root = tmp_imports_dir();
    let Ok(entries) = fs::read_dir(&root) else {
        return;
    };
    let now = std::time::SystemTime::now();
    for entry in entries.flatten() {
        let Ok(meta) = entry.metadata() else { continue };
        let age = meta
            .modified()
            .ok()
            .and_then(|m| now.duration_since(m).ok())
            .unwrap_or_default();
        if age < max_age {
            continue;
        }
        let path = entry.path();
        if meta.is_dir() {
            let _ = fs::remove_dir_all(&path);
        } else {
            let _ = fs::remove_file(&path);
        }
    }
}


// ---------------------------------------------------------------------------
// User-imported content fonts. No font binaries ship with the app; users
// supply their own files. Bytes are written under <app-data>/MingMing/fonts/
// with sanitized ids/names. Renderer reads them back raw and turns them into
// blob URLs for @font-face.
// ---------------------------------------------------------------------------
fn get_fonts_dir() -> PathBuf {
    app_files_dir().join("fonts")
}

fn safe_font_component(value: &str) -> Result<String, String> {
    let clean: String = value
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' {
                c
            } else {
                '-'
            }
        })
        .collect();
    let clean = clean.trim_matches(|c| c == '-' || c == '_' || c == '.').to_string();
    if clean.is_empty() || clean == "." || clean == ".." {
        Err("invalid font name".to_string())
    } else {
        Ok(clean)
    }
}

#[tauri::command]
pub async fn write_font_file(id: String, name: String, data: Vec<u8>) -> Result<Value, String> {
    let id = safe_font_component(&id)?;
    let name = safe_font_component(&name)?;
    let path = get_fonts_dir().join(id).join(name);
    write_bytes_to_path(&path.to_string_lossy(), &data)
}

#[tauri::command]
pub async fn read_font_file(id: String, name: String) -> Result<tauri::ipc::Response, String> {
    let id = safe_font_component(&id)?;
    let name = safe_font_component(&name)?;
    let path = get_fonts_dir().join(id).join(name);
    let data = fs::read(&path).map_err(|e| format!("read font: {e}"))?;
    Ok(tauri::ipc::Response::new(data))
}

#[tauri::command]
pub async fn list_font_files(id: String) -> Result<Value, String> {
    let id = safe_font_component(&id)?;
    let dir = get_fonts_dir().join(id);
    let mut names = Vec::new();
    if dir.exists() {
        for entry in fs::read_dir(&dir).map_err(|e| e.to_string())? {
            if let Ok(entry) = entry {
                if entry.path().is_file() {
                    names.push(entry.file_name().to_string_lossy().to_string());
                }
            }
        }
    }
    names.sort();
    Ok(json!(names))
}

#[tauri::command]
pub async fn delete_font_files(id: String) -> Result<(), String> {
    let id = safe_font_component(&id)?;
    let dir = get_fonts_dir().join(id);
    if dir.exists() {
        fs::remove_dir_all(&dir).map_err(|e| format!("delete font: {e}"))?;
    }
    Ok(())
}

/// Read a bundled app file by path relative to the app's bundled `public/`
/// root. Confined like read_local_db_file_at: sanitized rel, canonicalized
/// base, real path must be a regular file inside the root (no symlink escape,
/// no `..`). 2026-12 security pass.
pub fn read_bundled_file_at(base: &Path, rel: &str) -> Result<Vec<u8>, String> {
    let base_real = base.canonicalize().unwrap_or_else(|_| base.to_path_buf());
    let sanitized = crate::sanitize_rel_path(rel)
        .ok_or_else(|| format!("BUNDLED_PATH_INVALID: {rel}"))?;
    let file_path = crate::confined_file(&base_real, &sanitized)
        .ok_or_else(|| format!("BUNDLED_PATH_INVALID: {rel}"))?;
    fs::read(&file_path).map_err(|e| e.to_string())
}

/// Roadmap §P2c item 5 — raw bytes, see read_local_db_file.
#[tauri::command]
pub async fn read_bundled_file(rel_path: String) -> Result<tauri::ipc::Response, String> {
    let base = std::env::current_exe()
        .map_err(|e| e.to_string())?
        .parent()
        .unwrap_or(std::path::Path::new("."))
        .join("public");
    let data = read_bundled_file_at(&base, &rel_path)?;
    Ok(tauri::ipc::Response::new(data))
}

#[tauri::command]
pub async fn list_local_databases() -> Result<Value, String> {
    let db_base = local_databases_dir();
    let mut resources = Vec::new();
    let skip_dirs: &[&str] = &["tmp-imports", "__macosx", ".DS_Store"];

    if db_base.exists() {
        if let Ok(entries) = fs::read_dir(&db_base) {
            for entry in entries.flatten() {
                if let Ok(ft) = entry.file_type() {
                    if ft.is_dir() {
                        let id = entry.file_name().to_string_lossy().to_string();

                        // Skip temp dirs, hidden dirs, macOS metadata
                        if id.starts_with('.') || skip_dirs.contains(&id.to_lowercase().as_str()) {
                            continue;
                        }

                        let dir_path = entry.path();

                        // Manifest is authoritative when present. Read it before the
                        // DB scan so a declared resource (e.g. CCS) is still
                        // discovered even if file scanning misses the DB.
                        let manifest = fs::read(dir_path.join(crate::resource_manifest::MANIFEST_FILE))
                            .ok()
                            .and_then(|raw| serde_json::from_slice::<Value>(&raw).ok());

                        // Scan for db files recursively (max depth 4)
                        let mut db_files: Vec<String> = Vec::new();
                        scan_db_files(&dir_path, &dir_path, &mut db_files, 0, 4);

                        // If the manifest declares a primaryDb, trust it even when
                        // the scan did not return it (defensive for nested/odd
                        // layouts). This also makes manifest-only folders
                        // discoverable.
                        if let Some(m) = &manifest {
                            if let Some(pd) = m["primaryDb"].as_str() {
                                let pd = pd.trim();
                                if !pd.is_empty() && !db_files.iter().any(|f| f == pd) {
                                    let pd_path = dir_path.join(pd);
                                    if pd_path.is_file() || db_files.is_empty() {
                                        db_files.push(pd.to_string());
                                    }
                                }
                            }
                        }

                        // Skip dirs with no database files and no manifest.
                        if db_files.is_empty() && manifest.is_none() {
                            continue;
                        }

                        let primary = manifest
                            .as_ref()
                            .and_then(|m| m["primaryDb"].as_str())
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(str::to_string)
                            .or_else(|| {
                                db_files
                                    .iter()
                                    .find(|f| {
                                        let lower = f.to_lowercase();
                                        (lower.ends_with(".db")
                                            || lower.ends_with(".sqlite")
                                            || lower.ends_with(".sqlite3"))
                                            && !lower.contains("search")
                                            && !lower.contains("fts")
                                            && !lower.contains("index")
                                            && !lower.contains("shm")
                                            && !lower.contains("wal")
                                    })
                                    .cloned()
                            })
                            .or_else(|| db_files.first().cloned())
                            .unwrap_or_else(|| format!("{}.db", id));

                        let storage_path = format!("local-databases/{}/{}", id, primary);
                        let name = title_from_id(&id);

                        resources.push(json!({
                            "id": id,
                            "resourceId": id,
                            "name": name,
                            "display_name": name,
                            "category": "question-banks",
                            "type": "qbank",
                            // No manifest => no declared platform. Discovery must
                            // not guess a vendor: the renderer resolves routing
                            // from the adapter and treats platform as optional
                            // display metadata.
                            "platform": "other",
                            "version": "local",
                            "storage_path": storage_path,
                            "remoteUrl": storage_path,
                            "files": db_files,
                            "localDir": id,
                            "localFile": primary,
                            "isDownloaded": true,
                            "downloaded": true,
                            "installed": true,
                            "downloadStatus": "downloaded",
                            "status": "downloaded",
                        }));
                        if let Some(m) = &manifest {
                            let last = resources.last_mut().expect("just pushed");
                            last["manifest"] = m.clone();
                            // Manifest is authoritative for identity/routing.
                            if let Some(ty) = m["type"].as_str() {
                                last["type"] = json!(ty);
                                match ty {
                                    "library" => { last["category"] = json!("libraries"); }
                                    "qbank" => { last["category"] = json!("question-banks"); }
                                    "flashcard" => { last["category"] = json!("flashcards"); }
                                    "ccs" => { last["category"] = json!("ccs-cases"); }
                                    _ => { /* keep declared type; category falls back */ }
                                }
                            }
                            // `adapter` and `platform` are DIFFERENT vocabularies
                            // (ADAPTER_KEY vs PLATFORM) and must not be written to
                            // the same field. Folding the adapter into `platform`
                            // is what made every platform-keyed presentation gate
                            // dead (isAmboss, isUpToDate, qbank statuses, media
                            // dirs).
                            // `platform` is optional metadata; routing reads the
                            // adapter.
                            if let Some(ad) = m["adapter"].as_str() {
                                last["adapter"] = json!(ad);
                            }
                            last["platform"] = json!(m["platform"].as_str().unwrap_or("other"));
                            if let Some(dn) = m["displayName"].as_str() {
                                last["name"] = json!(dn);
                                last["display_name"] = json!(dn);
                            }
                            if let Some(v) = m["version"].as_str() {
                                last["version"] = json!(v);
                            }
                            if let Some(pd) = m["primaryDb"].as_str() {
                                last["localFile"] = json!(pd);
                                last["storage_path"] = json!(format!("local-databases/{}/{}", id, pd));
                                last["remoteUrl"] = json!(format!("local-databases/{}/{}", id, pd));
                            }
                        }
                    }
                }
            }
        } else {
            // An unreadable base dir is a failure, not an empty catalog: the
            // renderer prunes persisted entries from an empty successful scan.
            return Err(format!(
                "LIST_LOCAL_DATABASES_FAILED: cannot read {}",
                db_base.display()
            ));
        }
    }

    Ok(json!({ "resources": resources }))
}

fn scan_db_files(
    root: &std::path::Path,
    dir: &std::path::Path,
    files: &mut Vec<String>,
    depth: u32,
    max_depth: u32,
) {
    if depth > max_depth {
        return;
    }
    let skip_dirs: &[&str] = &[
        "medium",
        "large",
        "small",
        "thumb",
        "thumbs",
        "thumbnail",
        "thumbnails",
        "images",
        "image",
        "assets",
        "modules",
    ];
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if let Ok(ft) = entry.file_type() {
                if ft.is_dir() {
                    if skip_dirs.contains(&name.to_lowercase().as_str()) {
                        continue;
                    }
                    scan_db_files(root, &entry.path(), files, depth + 1, max_depth);
                } else if ft.is_file() {
                    let lower = name.to_lowercase();
                    if (lower.ends_with(".db")
                        || lower.ends_with(".sqlite")
                        || lower.ends_with(".sqlite3")
                        || lower.ends_with(".bin"))
                        && !lower.ends_with("-wal")
                        && !lower.ends_with("-shm")
                    {
                        let path_buf = entry.path();
                        let rel = path_buf
                            .strip_prefix(root)
                            .unwrap_or(path_buf.as_path())
                            .to_string_lossy()
                            .replace('\\', "/");
                        files.push(rel);
                    }
                }
            }
        }
    }
}

/// True only for http/https URLs with no control characters. Used to confine
/// open_external_url so the renderer cannot ask the OS to open file:/javascript:/
/// data:/... targets (2026-12 security pass).
pub fn is_allowed_external_url(url: &str) -> bool {
    let trimmed = url.trim_matches(|c: char| c.is_ascii_whitespace());
    if trimmed.is_empty() {
        return false;
    }
    if trimmed.bytes().any(|b| b < 0x20) {
        return false;
    }
    let Some((scheme, _)) = trimmed.split_once(':') else {
        return false;
    };
    matches!(scheme.to_ascii_lowercase().as_str(), "http" | "https")
}

#[tauri::command]
pub async fn open_external_url(url: String, app: tauri::AppHandle) -> Result<Value, String> {
    if !is_allowed_external_url(&url) {
        return Err(format!("URL scheme not allowed: {}", url.trim()));
    }
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url(&url, None::<&str>)
        .map_err(|e| e.to_string())?;
    Ok(json!({ "ok": true, "url": url }))
}

#[tauri::command]
pub async fn get_app_data_path() -> Result<Value, String> {
    // Match Electron's app.getPath('userData') which returns %APPDATA%/MingMing.
    // On Android this resolves to the app's external files directory.
    Ok(json!(app_files_dir().to_string_lossy()))
}

/// Save an export (backup JSON, Anki `.apkg`) to a path the user picked in the
/// native save dialog.
///
/// The renderer cannot download a file on its own: the webview has no download
/// handler, because vendored wry only registers one when the app sets a
/// `download_started_handler` (`webkitgtk/web_context.rs`), and the app sets
/// none. An `<a download>` click on a blob URL is therefore a silent no-op on
/// WebKitGTK - the export appeared to succeed and no file was written. The
/// dialog picks the destination, these commands write it.
fn write_bytes_to_path(path: &str, bytes: &[u8]) -> Result<Value, String> {
    let p = PathBuf::from(path);
    if let Some(parent) = p.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("create {}: {}", parent.display(), e))?;
        }
    }
    fs::write(&p, bytes).map_err(|e| format!("write {}: {}", p.display(), e))?;
    Ok(json!({
        "path": p.to_string_lossy(),
        "size": bytes.len()
    }))
}

/// Test face for `write_text_file`; the command is a thin async wrapper.
pub fn write_text_file_plain(path: &str, text: &str) -> Result<Value, String> {
    write_bytes_to_path(path, text.as_bytes())
}

/// Test face for `write_base64_file`. The Anki deck already reaches the
/// renderer base64-encoded (`export_anki`), so it travels on as a string
/// instead of a JSON number array of every byte.
pub fn write_base64_file_plain(path: &str, data: &str) -> Result<Value, String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.trim())
        .map_err(|e| format!("decode base64: {e}"))?;
    write_bytes_to_path(path, &bytes)
}

#[tauri::command]
pub async fn write_text_file(path: String, text: String) -> Result<Value, String> {
    write_text_file_plain(&path, &text)
}

#[tauri::command]
pub async fn write_base64_file(path: String, data: String) -> Result<Value, String> {
    write_base64_file_plain(&path, &data)
}

#[tauri::command]
pub async fn get_machine_id() -> Result<Value, String> {
    let hostname = hostname::get()
        .map(|h| h.to_string_lossy().to_string())
        .unwrap_or_else(|_| "unknown".to_string());
    Ok(json!(hostname))
}

/// Where the previous bank is parked while a replacement is promoted. The
/// leading dot keeps `list_local_databases` (and the resource scanners) from
/// treating it as a resource.
fn backup_path_for(final_root: &Path) -> PathBuf {
    let name = final_root
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "resource".to_string());
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    final_root
        .parent()
        .unwrap_or_else(|| Path::new("."))
        .join(format!(".{}.__backup__{}", name, ms))
}

/// Move `extracted` into `final_root`, never destroying the bank already
/// there on a failed promotion.
///
/// An existing bank is renamed to a hidden backup first, then the new folder
/// is renamed into place. Only a successful promotion removes the backup; a
/// failed one restores it, and if even the restore fails the error says where
/// the previous bank is kept.
fn promote_extracted_dir(extracted: &Path, final_root: &Path) -> Result<(), String> {
    if !final_root.exists() {
        return fs::rename(extracted, final_root)
            .map_err(|e| format!("PROMOTE_FAILED: {}: {}", final_root.display(), e));
    }

    let backup = backup_path_for(final_root);
    fs::rename(final_root, &backup).map_err(|e| {
        format!(
            "PROMOTE_FAILED: could not move the existing bank to {}: {}",
            backup.display(),
            e
        )
    })?;

    if let Err(promote_err) = fs::rename(extracted, final_root) {
        return Err(match fs::rename(&backup, final_root) {
            Ok(()) => format!("PROMOTE_FAILED: {}: {}", final_root.display(), promote_err),
            Err(restore_err) => format!(
                "PROMOTE_FAILED: {}: {}; restoring the previous bank failed too ({}), it is kept at {}",
                final_root.display(),
                promote_err,
                restore_err,
                backup.display()
            ),
        });
    }

    if let Err(e) = fs::remove_dir_all(&backup) {
        eprintln!(
            "import: promoted {} but could not remove backup {}: {}",
            final_root.display(),
            backup.display(),
            e
        );
    }
    Ok(())
}

/// Shared tail of both ZIP import commands: read the optional manifest,
/// validate it, decide type/primaryDb (manifest wins, name-sniff fallback),
/// promote the extracted folder into local-databases/, and return the
/// resource JSON including the verbatim manifest when one ships.
fn finalize_import(
    temp_dir: &std::path::Path,
    db_base: &std::path::Path,
    window: Option<&tauri::Window>,
) -> Result<Value, String> {
    let entries: Vec<_> = fs::read_dir(temp_dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().map(|t| t.is_dir()).unwrap_or(false))
        .collect();

    if entries.len() != 1 {
        return Err("ZIP_STRUCTURE_INVALID: Expected exactly one top-level folder".to_string());
    }

    let top_dir = &entries[0];
    let top_name = top_dir.file_name().to_string_lossy().to_string();
    let resource_id = safe_resource_id(&top_name);
    let extracted_dir = temp_dir.join(&top_name);

    // v0.15: a shipped manifest.json is authoritative when present. There is
    // no fallback *for a manifest that exists but fails* — a packaging bug
    // stops the import with a ZIP_MANIFEST_* error. Its absence falls back to
    // the legacy name-sniffing path below, unchanged.
    let manifest_path = extracted_dir.join(crate::resource_manifest::MANIFEST_FILE);
    let manifest: Option<Value> = if manifest_path.is_file() {
        let raw =
            fs::read(&manifest_path).map_err(|e| format!("ZIP_MANIFEST_READ_FAILED: {}", e))?;
        let value: Value = serde_json::from_slice(&raw)
            .map_err(|e| format!("ZIP_MANIFEST_INVALID: not valid JSON: {}", e))?;
        // NOTE: primaryDb existence is checked against the scanned file list
        // in the re-validation below (validate_manifest_value with all_files) -
        // an empty inventory cannot prove primaryDb exists, so the first pass
        // here only parses.
        Some(value)
    } else {
        None
    };

    let mut all_files = list_files_recursive(&extracted_dir, &extracted_dir);

    let fallback_primary = pick_primary_db(&all_files)
        .ok_or_else(|| "NO_DATABASE_FILE_FOUND".to_string())?;

    // Re-validate primaryDb against the real file list, then let the
    // manifest decide type/primary instead of the name sniffs.
    if let Some(m) = &manifest {
        crate::resource_manifest::validate_manifest_value(m, &top_name, &all_files)?;
    }
    let (resource_type, local_file, category) = match &manifest {
        Some(m) => {
            let ty = m["type"].as_str().unwrap_or_default().to_string();
            let pd = m["primaryDb"].as_str().unwrap_or_default().to_string();
            let cat = match ty.as_str() {
                "qbank" => "question-banks",
                "library" => "libraries",
                "flashcard" => "flashcards",
                "ccs" => "ccs-cases",
                _ => "question-banks",
            }
            .to_string();
            (ty, pd, cat)
        }
        None => {
            // No manifest => qbank adapter fallback (no name-based library/flashcard inference).
            ("qbank".to_string(), fallback_primary, "question-banks".to_string())
        }
    };
    // The manifest itself is routing metadata, not content: it stays on disk
    // after promote (discovery reads it) but is not listed in files.
    all_files.retain(|f| f != crate::resource_manifest::MANIFEST_FILE);

    if let Some(w) = window {
        let _ = w.emit(
            "import-progress",
            json!({
                "phase": "promoting",
                "detail": "Moving files to final location..."
            }),
        );
    }

    let final_root = db_base.join(&resource_id);
    promote_extracted_dir(&extracted_dir, &final_root)?;

    if let Some(w) = window {
        let _ = w.emit(
            "import-progress",
            json!({
                "phase": "done",
                "detail": "Import complete"
            }),
        );
    }

    let mut resource = json!({
        "id": resource_id,
        "resourceId": resource_id,
        "type": resource_type,
        "category": category,
        "localDir": resource_id,
        "localFile": local_file,
        "files": all_files,
    });
    if let Some(m) = &manifest {
        resource["manifest"] = m.clone();
    }
    Ok(resource)
}

/// Owns an import temp directory: it is removed on drop, whether the import
/// succeeded, failed, or returned early (invalid ZIP, empty ZIP, cancel).
/// The old code deleted the directory by hand on each path it remembered -
/// and leaked it on the ones it did not (INVALID_ZIP, EMPTY_ZIP, a
/// `?` before the cleanup).
struct TempDir {
    path: PathBuf,
}

static IMPORT_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

impl TempDir {
    fn create_in(root: &Path) -> Result<Self, String> {
        fs::create_dir_all(root).map_err(|e| e.to_string())?;
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let seq = IMPORT_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let path = root.join(format!("zip-{}-{}-{}", std::process::id(), stamp, seq));
        fs::create_dir_all(&path).map_err(|e| e.to_string())?;
        Ok(Self { path })
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

/// Shared body of both ZIP import commands: extract into a guarded temp dir,
/// then promote. The guard removes the temp dir however this returns.
fn import_zip_into(
    zip_data: &[u8],
    db_base: &Path,
    tmp_root: &Path,
    window: Option<&tauri::Window>,
) -> Result<Value, String> {
    fs::create_dir_all(db_base).map_err(|e| e.to_string())?;
    let temp = TempDir::create_in(tmp_root)?;

    {
        let cursor = std::io::Cursor::new(zip_data);
        let mut archive =
            zip::ZipArchive::new(cursor).map_err(|e| format!("INVALID_ZIP: {}", e))?;

        if archive.len() == 0 {
            return Err("EMPTY_ZIP".to_string());
        }

        let total_entries = archive.len() as u32;
        if let Some(w) = window {
            let _ = w.emit(
                "import-progress",
                json!({
                    "phase": "extracting",
                    "detail": "Extracting ZIP archive...",
                    "done": 0,
                    "total": total_entries
                }),
            );
        }

        let mut done: u32 = 0;
        let mut on_entry = |cleaned: &str| {
            done += 1;
            if let Some(w) = window {
                let _ = w.emit(
                    "import-progress",
                    json!({
                        "phase": "extracting",
                        "done": done,
                        "total": total_entries,
                        "fileName": cleaned
                    }),
                );
            }
        };
        extract_zip_safe(&mut archive, temp.path(), ExtractLimits::default(), &mut on_entry)
            .map_err(|e| format!("EXTRACTION_FAILED: {}", e))?;
    }

    if let Some(w) = window {
        let _ = w.emit(
            "import-progress",
            json!({
                "phase": "validating",
                "detail": "Validating database structure..."
            }),
        );
    }

    let resource = finalize_import(temp.path(), db_base, window)?;
    Ok(json!({ "resources": [resource], "count": 1 }))
}

#[tauri::command]
pub async fn import_database_zip(zip_data: Vec<u8>) -> Result<Value, String> {
    import_zip_into(&zip_data, &local_databases_dir(), &tmp_imports_dir(), None)
}

#[tauri::command]
pub async fn import_database_zip_from_path(
    zip_path: String,
    window: tauri::Window,
) -> Result<Value, String> {
    // Mobile dialogs may hand back URIs: Android content:// URIs are
    // resolved by the renderer's Kotlin bridge before this command runs,
    // and a bare file:// URI (iOS-style responses) still maps to a plain
    // path here.
    let zip_path = zip_path
        .strip_prefix("file://")
        .map(str::to_string)
        .unwrap_or(zip_path);
    let path = PathBuf::from(&zip_path);
    if !path.exists() {
        return Err("ZIP_FILE_NOT_FOUND".to_string());
    }

    let zip_data = fs::read(&path).map_err(|e| format!("READ_FAILED: {}", e))?;
    import_zip_into(&zip_data, &local_databases_dir(), &tmp_imports_dir(), Some(&window))
}

// ROADMAP §P2c item 10: pasted/inserted images used to cross as data URLs —
// ~1.37x the file size base64 inside the persisted note/flashcard HTML,
// straight against the 5 MiB WebKit quota. The renderer now hands the file
// to this command: decode, downscale anything whose long edge exceeds the
// cap, write the picture under local-databases/attachments/ (the
// mingming-local scheme serves that root natively) and give back the URL.

const MAX_PASTED_LONG_EDGE: u32 = 1600;

static PASTED_SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

fn write_pasted_image_plain(
    bytes: &[u8],
    out_dir: &Path,
    name: &str,
    width: u32,
    height: u32,
    resized: bool,
) -> Result<Value, String> {
    let path = out_dir.join(name);
    fs::write(&path, bytes).map_err(|e| e.to_string())?;
    Ok(json!({
        "url": format!("mingming-local://attachments/{}", name),
        "size": bytes.len(),
        "width": width,
        "height": height,
        "resized": resized
    }))
}

/// Test face for `save_pasted_image`'s processing half; the command wraps
/// this in spawn_blocking with a base64 decode.
pub fn process_pasted_image_bytes(
    bytes: Vec<u8>,
    ext: &str,
    out_dir: &Path,
    name: &str,
) -> Result<Value, String> {
    if bytes.is_empty() {
        return Err("empty image payload".to_string());
    }
    if matches!(ext, "jpg" | "jpeg" | "png") {
        // A re-encode only happens when something is actually too big; when
        // the encode comes out larger than the source (small file, or PNG
        // alpha that would suffer) the original bytes are kept.
        if let Ok(img) = image::load_from_memory(&bytes) {
            let (w, h) = (img.width(), img.height());
            if w.max(h) > MAX_PASTED_LONG_EDGE {
                let scale = MAX_PASTED_LONG_EDGE as f32 / w.max(h) as f32;
                let resized = img.resize(
                    (w as f32 * scale) as u32,
                    (h as f32 * scale) as u32,
                    image::imageops::FilterType::Lanczos3,
                );
                let format = if ext == "png" {
                    image::ImageFormat::Png
                } else {
                    image::ImageFormat::Jpeg
                };
                let mut encoded = std::io::Cursor::new(Vec::new());
                if resized.write_to(&mut encoded, format).is_ok() {
                    let encoded = encoded.into_inner();
                    if encoded.len() < bytes.len() {
                        return write_pasted_image_plain(
                            &encoded,
                            out_dir,
                            name,
                            resized.width(),
                            resized.height(),
                            true,
                        );
                    }
                }
            }
            return write_pasted_image_plain(&bytes, out_dir, name, w, h, false);
        }
    }
    // Anything else (animated GIF, webp, svg...) is written unchanged with
    // unknown dimensions.
    write_pasted_image_plain(&bytes, out_dir, name, 0, 0, false)
}

#[tauri::command]
pub async fn save_pasted_image(data: String, ext: String) -> Result<Value, String> {
    use base64::Engine;

    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&data)
        .map_err(|e| format!("Base64 decode error: {}", e))?;
    let ext: String = ext
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(5)
        .collect::<String>()
        .to_lowercase();
    let ext = if ext.is_empty() {
        "jpg".to_string()
    } else {
        ext
    };
    let out_dir = local_databases_dir().join("attachments");
    fs::create_dir_all(&out_dir).map_err(|e| e.to_string())?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let seq = PASTED_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let name = format!("pasted-{}-{}.{}", stamp, seq, ext);

    // Decode/encode is CPU-bound; keep it off the async runtime.
    let handle = tauri::async_runtime::spawn_blocking(move || {
        process_pasted_image_bytes(bytes, &ext, &out_dir, &name)
    });
    handle.await.map_err(|e| e.to_string())?
}


// ---- Resource management ----------------------------------------

/// Recursive size of a folder (symlinks are skipped, never followed).
fn dir_usage(path: &Path) -> (u64, u64) {
    let mut bytes = 0u64;
    let mut files = 0u64;
    let mut stack = vec![path.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            // DirEntry::metadata does not traverse symlinks.
            let Ok(meta) = entry.metadata() else { continue };
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                stack.push(entry.path());
            } else if meta.is_file() {
                bytes += meta.len();
                files += 1;
            }
        }
    }
    (bytes, files)
}

pub(crate) fn validate_resource_id(id: &str) -> Result<(), String> {
    let id = id.trim();
    if id.is_empty() || id == "." || id == ".." {
        return Err("RESOURCE_ID_INVALID: empty or relative".into());
    }
    if id.starts_with('.') {
        return Err("RESOURCE_ID_INVALID: hidden names are not resources".into());
    }
    if id.contains('/') || id.contains('\\') || id.contains('\0') {
        return Err("RESOURCE_ID_INVALID: must be a single folder name".into());
    }
    if id.eq_ignore_ascii_case("tmp-imports") || id.eq_ignore_ascii_case("__macosx") {
        return Err("RESOURCE_ID_INVALID: reserved folder".into());
    }
    if id.eq_ignore_ascii_case("notebook") {
        return Err("RESOURCE_PROTECTED: the notebook cannot be deleted".into());
    }
    Ok(())
}

fn resolve_deletable_target(base: &Path, id: &str) -> Result<PathBuf, String> {
    validate_resource_id(id)?;
    let canon_base = base
        .canonicalize()
        .map_err(|e| format!("local-databases: {e}"))?;
    let target = base
        .join(id)
        .canonicalize()
        .map_err(|e| format!("resource not found: {e}"))?;
    if target == canon_base || !target.starts_with(&canon_base) {
        return Err("RESOURCE_PATH_INVALID: outside local-databases".into());
    }
    Ok(target)
}

/// Real on-disk usage per resource folder (db + media + journals).
#[tauri::command]
pub async fn local_resource_usage() -> Result<Value, String> {
    let db_base = local_databases_dir();
    let mut out = Vec::new();
    if let Ok(entries) = fs::read_dir(&db_base) {
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else { continue };
            if !ft.is_dir() {
                continue;
            }
            let id = entry.file_name().to_string_lossy().to_string();
            if id.starts_with('.')
                || id.eq_ignore_ascii_case("tmp-imports")
                || id.eq_ignore_ascii_case("__macosx")
            {
                continue;
            }
            let (bytes, files) = dir_usage(&entry.path());
            out.push(json!({ "id": id, "bytes": bytes, "files": files }));
        }
    }
    Ok(Value::Array(out))
}

/// Permanently delete one resource folder. The notebook is always refused.
#[tauri::command]
pub async fn delete_local_resource(
    pool: State<'_, Arc<DbPool>>,
    resource_id: String,
) -> Result<Value, String> {
    let base = local_databases_dir();
    let target = resolve_deletable_target(&base, &resource_id)?;
    // Close pooled connections under the folder first: Windows refuses to
    // delete open files.
    for db_id in pool.list() {
        if let Some(path) = pool.known_path(&db_id) {
            let resolved = path.canonicalize().unwrap_or(path);
            if resolved.starts_with(&target) {
                pool.close(&db_id);
            }
        }
    }
    let (bytes, files) = dir_usage(&target);
    fs::remove_dir_all(&target).map_err(|e| format!("delete failed: {e}"))?;
    Ok(json!({ "id": resource_id, "freedBytes": bytes, "files": files }))
}

#[cfg(test)]
mod resource_tests {
    use super::*;

    #[test]
    fn resource_ids_reject_traversal_and_reserved_names() {
        for bad in ["", ".", "..", "../etc", "a/b", "a\\b", ".hidden", "tmp-imports", "__MACOSX", "notebook", "Notebook"] {
            assert!(validate_resource_id(bad).is_err(), "{bad} should be rejected");
        }
        for good in ["uworld-step2-2025", "notebook-copy", "my_resource"] {
            assert!(validate_resource_id(good).is_ok(), "{good} should be allowed");
        }
    }

    #[test]
    fn deletable_target_stays_inside_the_root() {
        let base = std::env::temp_dir().join(format!("mm-res-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("bank-a")).unwrap();
        let inside = resolve_deletable_target(&base, "bank-a").unwrap();
        assert!(inside.ends_with("bank-a"));
        assert!(resolve_deletable_target(&base, "../").is_err());
        assert!(resolve_deletable_target(&base, "missing").is_err());
        let _ = fs::remove_dir_all(&base);
    }

    fn backup_siblings(dir: &Path) -> Vec<String> {
        fs::read_dir(dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .filter(|n| n.contains("__backup__"))
            .collect()
    }

    #[test]
    fn promote_replaces_the_existing_bank_and_leaves_no_backup() {
        let base = std::env::temp_dir().join(format!("mm-promote-ok-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let extracted = base.join("tmp-imports").join("bank-a");
        fs::create_dir_all(&extracted).unwrap();
        fs::write(extracted.join("new.db"), b"new").unwrap();
        let final_root = base.join("local-databases").join("bank-a");
        fs::create_dir_all(&final_root).unwrap();
        fs::write(final_root.join("old.db"), b"old").unwrap();

        promote_extracted_dir(&extracted, &final_root).unwrap();

        assert!(final_root.join("new.db").is_file());
        assert!(!final_root.join("old.db").exists());
        assert!(!extracted.exists());
        assert!(backup_siblings(&final_root.parent().unwrap()).is_empty());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn failed_promote_keeps_the_previous_bank() {
        let base = std::env::temp_dir().join(format!("mm-promote-fail-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let final_root = base.join("local-databases").join("bank-a");
        fs::create_dir_all(&final_root).unwrap();
        fs::write(final_root.join("marker.db"), b"kept").unwrap();
        // The extracted folder never exists, so the promotion rename fails.
        let extracted = base.join("tmp-imports").join("bank-a");

        let err = promote_extracted_dir(&extracted, &final_root).unwrap_err();

        assert!(err.contains("PROMOTE_FAILED"), "{err}");
        assert!(final_root.join("marker.db").is_file());
        assert!(backup_siblings(&final_root.parent().unwrap()).is_empty());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn backup_of_a_bank_is_hidden() {
        let base = std::env::temp_dir().join("mm-backup-name");
        let backup = backup_path_for(&base.join("bank-a"));
        let name = backup.file_name().unwrap().to_string_lossy().into_owned();
        assert!(name.starts_with('.'), "{name}");
        assert!(name.contains("bank-a"), "{name}");
        assert_eq!(backup.parent().unwrap(), base.as_path());
    }
}

#[cfg(test)]
mod import_tests {
    use super::*;
    use std::io::Write;

    fn scratch(tag: &str) -> (PathBuf, PathBuf) {
        let base = std::env::temp_dir().join(format!("mm-import-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let db = base.join("local-databases");
        let tmp = base.join("tmp-imports");
        fs::create_dir_all(&db).unwrap();
        fs::create_dir_all(&tmp).unwrap();
        (db, tmp)
    }

    fn entries(dir: &Path) -> Vec<String> {
        let mut out: Vec<String> = fs::read_dir(dir)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        out.sort();
        out
    }

    fn make_zip(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let options = zip::write::FileOptions::default();
        for (name, data) in files {
            zip.start_file(*name, options).unwrap();
            zip.write_all(data).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn invalid_zip_leaves_nothing_behind() {
        let (db, tmp) = scratch("invalid");
        let err = import_zip_into(b"definitely not a zip", &db, &tmp, None).unwrap_err();
        assert!(err.starts_with("INVALID_ZIP"), "{err}");
        assert!(entries(&tmp).is_empty(), "{:?}", entries(&tmp));
        assert!(entries(&db).is_empty(), "{:?}", entries(&db));
        let _ = fs::remove_dir_all(db.parent().unwrap());
    }

    #[test]
    fn empty_zip_leaves_nothing_behind() {
        let (db, tmp) = scratch("empty");
        let empty = make_zip(&[]);
        let err = import_zip_into(&empty, &db, &tmp, None).unwrap_err();
        assert_eq!(err, "EMPTY_ZIP");
        assert!(entries(&tmp).is_empty(), "{:?}", entries(&tmp));
        let _ = fs::remove_dir_all(db.parent().unwrap());
    }

    /// Two whole imports: the temp root ends empty both times, and the second
    /// import replaces the first without leaving a backup folder.
    #[test]
    fn two_imports_leave_nothing_behind() {
        let (db, tmp) = scratch("twice");
        let zip = make_zip(&[("bank-a/bank-a.db", b"not really sqlite")]);
        import_zip_into(&zip, &db, &tmp, None).unwrap();
        import_zip_into(&zip, &db, &tmp, None).unwrap();
        assert!(entries(&tmp).is_empty(), "{:?}", entries(&tmp));
        assert!(db.join("bank-a").join("bank-a.db").is_file());
        assert!(
            entries(&db).iter().all(|n| !n.contains("__backup__")),
            "{:?}",
            entries(&db)
        );
        let _ = fs::remove_dir_all(db.parent().unwrap());
    }

    #[test]
    fn chunk_round_trip_appends_and_removes() {
        let (_, tmp) = scratch("chunks");
        let root = tmp.join("chunks");
        // "hello" then " world", base64, appended into one file.
        write_zip_chunk_at("aGVsbG8=", "upload.zip", &root, MAX_CHUNK_UPLOAD_BYTES).unwrap();
        write_zip_chunk_at("IHdvcmxk", "upload.zip", &root, MAX_CHUNK_UPLOAD_BYTES).unwrap();
        let path = finalize_zip_chunks_at("upload.zip", &root).unwrap();
        assert_eq!(fs::read_to_string(path).unwrap(), "hello world");
        remove_zip_chunks_at("upload.zip", &root).unwrap();
        assert!(!root.join("upload.zip").exists());
        let _ = fs::remove_dir_all(tmp.parent().unwrap());
    }

    #[test]
    fn chunk_filename_cannot_escape_the_temp_root() {
        let (_, tmp) = scratch("traversal");
        let root = tmp.join("chunks");
        assert!(write_zip_chunk_at("aGVsbG8=", "../../evil", &root, MAX_CHUNK_UPLOAD_BYTES).is_err());
        assert!(finalize_zip_chunks_at("../evil", &root).is_err());
        assert!(remove_zip_chunks_at("..\\evil", &root).is_err());
        assert!(!tmp.parent().unwrap().join("evil").exists());
        let _ = fs::remove_dir_all(tmp.parent().unwrap());
    }

    fn extract_with(
        limits: ExtractLimits,
        zip: &[u8],
        dest: &Path,
    ) -> Result<Vec<String>, String> {
        let mut archive = zip::ZipArchive::new(std::io::Cursor::new(zip)).unwrap();
        let mut seen = Vec::new();
        extract_zip_safe(&mut archive, dest, limits, |name| seen.push(name.to_string()))?;
        Ok(seen)
    }

    /// A 1 MB entry against a 512 KB cap fails with ZIP_TOO_LARGE and writes
    /// nothing - the cap is checked while reading, not trusted from the file.
    #[test]
    fn oversized_entry_fails_and_leaves_no_tree() {
        let (db, tmp) = scratch("oversized");
        let dest = tmp.join("out");
        fs::create_dir_all(&dest).unwrap();
        let big = vec![0u8; 1024 * 1024];
        let zip = make_zip(&[("bank/big.db", &big)]);
        let limits = ExtractLimits {
            max_entries: 100,
            max_entry_bytes: 512 * 1024,
            max_total_bytes: 8 * 1024 * 1024,
        };
        let err = extract_with(limits, &zip, &dest).unwrap_err();
        assert!(err.starts_with("ZIP_TOO_LARGE"), "{err}");
        assert!(entries(&dest).is_empty(), "{:?}", entries(&dest));
        let _ = fs::remove_dir_all(db.parent().unwrap());
    }

    #[test]
    fn traversal_entry_is_rejected() {
        let (db, tmp) = scratch("traversal-zip");
        let dest = tmp.join("out");
        fs::create_dir_all(&dest).unwrap();
        let zip = make_zip(&[("../evil.db", b"x")]);
        let err = extract_with(ExtractLimits::default(), &zip, &dest).unwrap_err();
        assert!(err.contains("ZIP_PATH_INVALID"), "{err}");
        assert!(!db.parent().unwrap().join("evil.db").exists());
        assert!(entries(&dest).is_empty(), "{:?}", entries(&dest));
        let _ = fs::remove_dir_all(db.parent().unwrap());
    }

    /// Recursive listings are relative to the ROOT, not to the folder they
    /// are standing in.
    #[test]
    fn recursive_listing_keeps_the_root_prefix() {
        let (db, tmp) = scratch("listing");
        let root = tmp.join("root");
        fs::create_dir_all(root.join("a/b")).unwrap();
        fs::write(root.join("a/b/x.db"), b"x").unwrap();
        let mut scanned = Vec::new();
        scan_db_files(&root, &root, &mut scanned, 0, 4);
        assert_eq!(scanned, vec!["a/b/x.db"]);
        assert_eq!(list_files_recursive(&root, &root), vec!["a/b/x.db"]);
        let _ = fs::remove_dir_all(db.parent().unwrap());
    }

    #[test]
    fn normal_zip_extracts_the_same_file_list() {
        let (db, tmp) = scratch("normal");
        let dest = tmp.join("out");
        fs::create_dir_all(&dest).unwrap();
        let zip = make_zip(&[
            ("bank/a.db", b"a"),
            ("bank/media/x.png", b"x"),
            ("__MACOSX/._a.db", b"junk"),
        ]);
        let seen = extract_with(ExtractLimits::default(), &zip, &dest).unwrap();
        assert_eq!(seen, vec!["bank/a.db", "bank/media/x.png"]);
        assert_eq!(fs::read(dest.join("bank/a.db")).unwrap(), b"a");
        assert_eq!(fs::read(dest.join("bank/media/x.png")).unwrap(), b"x");
        assert!(!dest.join("__MACOSX").exists());
        let _ = fs::remove_dir_all(db.parent().unwrap());
    }
}

#[cfg(test)]
mod fs_security_tests {
    use super::*;
    use std::fs;

    fn scratch(tag: &str) -> PathBuf {
        let base = std::env::temp_dir().join(format!("mm-fssec-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        base
    }

    #[test]
    fn read_local_db_file_at_confines_to_base() {
        let base = scratch("local");
        let nested = base.join("bank-a/media");
        fs::create_dir_all(&nested).unwrap();
        fs::write(nested.join("x.jpg"), b"img-bytes").unwrap();

        let got = read_local_db_file_at(&base, "bank-a/media/x.jpg").unwrap();
        assert_eq!(got, b"img-bytes");

        for bad in ["../x", "a/../../x", "/etc/passwd", ""] {
            let err = read_local_db_file_at(&base, bad).unwrap_err();
            assert!(err.contains("LOCAL_DB_PATH_INVALID"), "{bad}: {err}");
        }

        let _ = fs::remove_dir_all(base);
    }

    #[cfg(unix)]
    #[test]
    fn read_local_db_file_at_rejects_symlink_escape() {
        let base = scratch("local-sym");
        let outside = scratch("local-sym-out");
        fs::create_dir_all(base.join("bank-a")).unwrap();
        fs::write(outside.join("secret.txt"), b"secret").unwrap();
        std::os::unix::fs::symlink(outside.join("secret.txt"), base.join("bank-a/link.txt")).unwrap();

        let err = read_local_db_file_at(&base, "bank-a/link.txt").unwrap_err();
        assert!(err.contains("LOCAL_DB_PATH_INVALID"), "{err}");

        let _ = fs::remove_dir_all(base);
        let _ = fs::remove_dir_all(outside);
    }

    #[test]
    fn read_bundled_file_at_confines_to_public_root() {
        let base = scratch("bundled");
        let nested = base.join("assets/img");
        fs::create_dir_all(&nested).unwrap();
        fs::write(nested.join("logo.png"), b"png").unwrap();

        let got = read_bundled_file_at(&base, "assets/img/logo.png").unwrap();
        assert_eq!(got, b"png");

        for bad in ["../x", "a/../../x", "/etc/passwd", ""] {
            let err = read_bundled_file_at(&base, bad).unwrap_err();
            assert!(err.contains("BUNDLED_PATH_INVALID"), "{bad}: {err}");
        }

        let _ = fs::remove_dir_all(base);
    }

    #[cfg(unix)]
    #[test]
    fn read_bundled_file_at_rejects_symlink_escape() {
        let base = scratch("bundled-sym");
        let outside = scratch("bundled-sym-out");
        fs::create_dir_all(&base).unwrap();
        fs::write(outside.join("secret.txt"), b"secret").unwrap();
        std::os::unix::fs::symlink(outside.join("secret.txt"), base.join("leak.txt")).unwrap();

        let err = read_bundled_file_at(&base, "leak.txt").unwrap_err();
        assert!(err.contains("BUNDLED_PATH_INVALID"), "{err}");

        let _ = fs::remove_dir_all(base);
        let _ = fs::remove_dir_all(outside);
    }

    #[test]
    fn write_zip_chunk_enforces_total_cap() {
        let root = scratch("chunk-cap");
        // "hello" (5 bytes) fits under cap 8.
        write_zip_chunk_at("aGVsbG8=", "upload.zip", &root, 8).unwrap();
        assert!(root.join("upload.zip").is_file());
        // " world" would push total to 11 > 8, must fail and remove partial.
        let err = write_zip_chunk_at("IHdvcmxk", "upload.zip", &root, 8).unwrap_err();
        assert!(err.contains("ZIP_TOO_LARGE"), "{err}");
        assert!(!root.join("upload.zip").exists(), "partial file should be removed");

        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn is_allowed_external_url_accepts_only_http_https() {
        assert!(is_allowed_external_url("https://x"));
        assert!(is_allowed_external_url("HTTP://X"));
        // trimmed leading/trailing ASCII whitespace is OK
        assert!(is_allowed_external_url("  https://example.com  "));

        for bad in [
            "javascript:alert(1)",
            "file:///etc/passwd",
            "data:text/html,x",
            "mingming-local://x",
            "content://x",
            "mailto:a@b",
            "no-scheme",
            "",
            " https://x\nok",
        ] {
            assert!(!is_allowed_external_url(bad), "should reject: {bad:?}");
        }
    }
}
