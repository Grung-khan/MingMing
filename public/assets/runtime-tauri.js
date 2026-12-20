// ----------------------------------------------------------------
// runtime-tauri.js — Tauri runtime bridge implementation
// ----------------------------------------------------------------
// Wraps @tauri-apps/api invoke calls into the abstract runtime interface.
// Mirrors the Electron IPC handler signatures.
//
// Exports: createTauriRuntime
// ----------------------------------------------------------------

let _invoke = null;
let _desktopUxInstalled = false;

// Surfaces where the native context menu must stay available: editable fields
// and text the user reads (explanations, AI answers, reader/article bodies).
// The app-chrome guard below still suppresses the menu everywhere else.
const CONTEXT_MENU_ALLOW_SELECTOR = [
    'textarea',
    'input',
    '[contenteditable]',
    '.nbme-explanation-content',
    '.uworld-explanation-content',
    '.amboss-explanation-content',
    '.mm-ai-markdown',
    '.mm-ai-msg',
    '.mm-ai-explanation',
    '.reader-content',
    '.article-content',
].join(', ');

/**
 * True when the context menu should be left to the browser/webview.
 * `target` is an EventTarget and may be a text node (or null), so resolve to
 * the nearest Element first; anything unresolvable falls back to the guard.
 */
export function shouldAllowContextMenu(target) {
    if (!target) return false;
    let el = target;
    if (el.nodeType === 3 || typeof el.closest !== 'function') {
        el = el.parentElement || el.parentNode;
    }
    if (!el || typeof el.closest !== 'function') return false;
    return !!el.closest(CONTEXT_MENU_ALLOW_SELECTOR);
}

function ensureInvoke() {
    if (!_invoke) {
        _invoke = window.__TAURI__.core.invoke;
    }
    return _invoke;
}

function installDesktopUx() {
    // Merged from legacy patch.js (2026-08-26): desktop-only UX guards.
    if (_desktopUxInstalled || typeof document === 'undefined') return;
    _desktopUxInstalled = true;
    document.addEventListener('contextmenu', function(e) {
        if (!shouldAllowContextMenu(e.target)) e.preventDefault();
    });
    document.addEventListener('keydown', function(e) {
        if (e.key === 'F11') {
            e.preventDefault();
            if (document.fullscreenElement) {
                document.exitFullscreen();
            } else {
                document.documentElement.requestFullscreen();
            }
        }
    });
}

export function createTauriRuntime() {
    installDesktopUx();
    return {
        name: 'tauri',
        isElectron: false,

        // Content-DB queries go through the Rust DbPool via the shared
        // dbInvoke helper (./db-invoke.js), not through this bridge.

        // File operations
        // Media reads return RAW bytes (ROADMAP §P2c item 5): the command
        // answers with tauri::ipc::Response, so the invoke promise resolves
        // an ArrayBuffer — no base64 string of the whole file. The JSON
        // shape ({buffer: <base64>, size, path, encoding}) remains the
        // consumers' fallback for older binaries.
        async readLocalDbFile(relPath) {
            const invoke = await ensureInvoke();
            return await invoke('read_local_db_file', { relPath });
        },
        async readBundledFile(relPath) {
            const invoke = await ensureInvoke();
            return await invoke('read_bundled_file', { relPath });
        },
        async listLocalDatabases() {
            const invoke = await ensureInvoke();
            return await invoke('list_local_databases');
        },

        // App operations
        async importDatabaseZip() {
            const invoke = await ensureInvoke();
            return await invoke('import_database_zip');
        },
        async openExternalUrl(url) {
            const invoke = await ensureInvoke();
            return await invoke('open_external_url', { url });
        },
        async getAppDataPath() {
            const invoke = await ensureInvoke();
            return await invoke('get_app_data_path');
        },
        async readFile(path) {
            const invoke = await ensureInvoke();
            return await invoke('read_file', { path });
        },
        async listFiles(dir) {
            const invoke = await ensureInvoke();
            return await invoke('list_files', { dir });
        },
        async getMachineId() {
            const invoke = await ensureInvoke();
            return await invoke('get_machine_id');
        },
        async setCachedUserId() { return; },

        // URL helpers
        getLocalDbBaseUrl() {
            return 'mingming-local://';
        },
        getAssetUrl(path) {
            return `mingming-local://${path.replace(/^\.?\/+/, '')}`;
        },

        // Exports / downloads
        //
        // Only Android has a real downloads bridge: `window.MingMingFileSystem`
        // is injected by the Kotlin FileSystemBridge and writes into the public
        // Downloads folder. The flag exists because `saveToDownloads` itself is
        // present on every platform (it throws when the bridge is missing) - a
        // `if (rt.saveToDownloads)` test therefore passes on desktop and the
        // export dies inside the call.
        get hasDownloadsBridge() {
            return !!window.MingMingFileSystem?.saveToDownloads;
        },
        // Desktop: native save dialog + Rust write. There is no download
        // handler in the webview (vendored wry registers one only when a
        // `download_started_handler` is set, which the app never sets), so a
        // blob `<a download>` is a silent no-op on WebKitGTK.
        get hasSaveDialog() {
            return !!window.__TAURI__?.dialog?.save;
        },
        async saveToDownloads(filename, data) {
            // FileSystemBridge injected as window.MingMingFileSystem
            const bridge = window.MingMingFileSystem;
            if (!bridge?.saveToDownloads) throw new Error('saveToDownloads not available');
            const result = JSON.parse(bridge.saveToDownloads(filename, data));
            if (result.error) throw new Error(result.error);
            return result;
        },
        /**
         * Write a text export where the user says. Returns null when the save
         * dialog was cancelled - that is not a failure, and the caller must not
         * fall through to a blob download, which cannot work on desktop.
         */
        async saveTextFile(defaultName, text, options) {
            const path = await pickSavePath(defaultName, options);
            if (!path) return null;
            const invoke = await ensureInvoke();
            return await invoke('write_text_file', { path, text });
        },
        /**
         * Same, for a binary export (the Anki `.apkg`). The deck already
         * arrives base64-encoded from `export_anki`, so it is written as a
         * string rather than a JSON array of every byte.
         */
        async saveBase64File(defaultName, base64, options) {
            const path = await pickSavePath(defaultName, options);
            if (!path) return null;
            const invoke = await ensureInvoke();
            return await invoke('write_base64_file', { path, data: base64 });
        },
    };
}

/**
 * Native save dialog. Returns the chosen path, or null when the user
 * cancelled. Throws when the dialog plugin is not available, so the caller can
 * fall back instead of claiming a save that never happened.
 */
async function pickSavePath(defaultName, options) {
    const dialog = window.__TAURI__?.dialog;
    if (!dialog?.save) throw new Error('save dialog not available');
    return await dialog.save({
        defaultPath: defaultName,
        filters: (options && options.filters) || [ { name: 'JSON', extensions: [ 'json' ] } ]
    });
}
