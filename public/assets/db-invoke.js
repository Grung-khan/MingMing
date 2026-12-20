// Shared Tauri invoke helper for the Rust content-DB commands.
//
// Tauri 2.x passes command arguments as a single object. Rust commands that
// take a struct parameter (named `req`) must receive `{ req: {...} }`, and
// struct fields are snake_case. Commands that take bare parameters
// (db_close → `db_id`; db_list → none) are sent
// flat. Keeping every caller on this one helper prevents the arg-shape drift
// that silently broke db_query/db_register in settings-config.js and
// ArticleMode.js.

const REQ_COMMANDS = new Set(["db_query", "db_exec", "db_register", "db_search", "db_search_questions", "db_toc_search", "db_toc_index", "db_ai_search", "db_ai_toc_search", "db_ai_toc_children", "db_ai_read_document", "qbank_question_meta", "qbank_questions", "qbank_systems", "qbank_category_counts", "qbank_category_map", "qbank_answer_choices", "qbank_question_sets"]);

function toSnakeArgs(args) {
    const out = {};
    for (const [key, value] of Object.entries(args || {})) {
        out[key.replace(/[A-Z]/g, letter => "_" + letter.toLowerCase())] = value;
    }
    return out;
}

let wasmFallback = null;

async function getWasmFallback() {
    if (!wasmFallback) {
        const mod = await import("./wasm-runtime.js");
        wasmFallback = mod.wasmInvoke;
    }
    return wasmFallback;
}

export async function dbInvoke(cmd, args = {}) {
    const w = typeof window !== "undefined" ? window.__TAURI__ : null;
    const invoke = w && (w.core?.invoke || w.invoke) ? (w.core?.invoke || w.invoke).bind(w.core || w) : null;
    const snakeArgs = toSnakeArgs(args);
    // Browser/PWA (including `npm run dev`): route through the WASM DB worker.
    // Native Tauri keeps the exact same command names and argument shapes.
    if (!invoke) return await (await getWasmFallback())(cmd, args);
    return await invoke(cmd, REQ_COMMANDS.has(cmd) ? { req: snakeArgs } : snakeArgs);
}
