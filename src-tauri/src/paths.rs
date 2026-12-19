// src-tauri/src/paths.rs
// One home for the app-owned data directories.
//
// The content-database root used to be copied into lib.rs, commands.rs and
// user_data.rs, and every copy had to agree or a resource imported through one
// path was invisible to the other. The app files directory had the same
// problem. Both now live here and every caller resolves through this module.

use std::path::PathBuf;

/// The root every content database lives under: discovery, the
/// `mingming-local://` scheme, the connection pool, the ZIP import and the
/// notebook all resolve it here.
pub fn local_databases_dir() -> PathBuf {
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

/// App-owned data that lives beside the content databases (fonts, the
/// renderer's `get_app_data_path`, import temp dirs).
///
/// On Android `dirs::data_dir()` is not the app's writable storage (it can be
/// missing entirely, which made code fall back to "." - a read-only
/// filesystem), so the external files directory is used instead.
pub fn app_files_dir() -> PathBuf {
    #[cfg(target_os = "android")]
    {
        let ext = PathBuf::from("/storage/emulated/0/Android/data/com.mingming.app/files");
        let _ = std::fs::create_dir_all(&ext);
        return ext;
    }
    #[cfg(not(target_os = "android"))]
    {
        dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("MingMing")
    }
}

/// The one temp root for ZIP imports and chunked uploads. Both used to have
/// their own (`<app-files>/tmp-imports` vs `<local-databases>/tmp-imports`),
/// so a chunked upload and the importer could disagree about where the file
/// is, and neither swept the other's leftovers.
pub fn tmp_imports_dir() -> PathBuf {
    app_files_dir().join("tmp-imports")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_databases_dir_ends_with_the_shared_suffix() {
        let p = local_databases_dir();
        assert!(p.ends_with("MingMing/local-databases"), "{}", p.display());
    }

    #[test]
    fn local_databases_dir_is_stable() {
        assert_eq!(local_databases_dir(), local_databases_dir());
    }
}
