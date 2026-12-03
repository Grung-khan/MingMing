use serde_json::Value;
use wasm_bindgen::prelude::*;

/// The worker installs `globalThis.__mmSqliteQuery(sql, params)`. The Rust
/// side only decides the SQL + params; sqlite-wasm executes it in the worker.
#[wasm_bindgen(inline_js = r#"
export function mmJsQuery(sql, paramsJson) {
    const fn = globalThis.__mmSqliteQuery;
    if (typeof fn !== "function") throw new Error("mm-sqlite-query-unavailable");
    return fn(sql, paramsJson);
}
"#)]
extern "C" {
    fn mmJsQuery(sql: &str, params_json: &str) -> String;
}

#[wasm_bindgen]
pub fn ping() -> String {
    "mm-web-core".to_string()
}

/// Execute a parameterized query through the worker's sqlite-wasm bridge.
/// Returns the rows JSON string verbatim so the renderer sees the same row
/// shape as the native `db_query` command.
#[wasm_bindgen]
pub fn query(sql: &str, params_json: &str) -> Result<String, JsValue> {
    let envelope = mm_core::query_envelope(sql, params_json);
    let params = serde_json::to_string(&envelope.params)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;
    Ok(mmJsQuery(&envelope.sql, &params))
}

#[wasm_bindgen]
pub fn calculate_difficulty(corr_taken: f64, ppl_taken: f64) -> i64 {
    mm_core::calculate_difficulty(corr_taken, ppl_taken)
}

#[wasm_bindgen]
pub fn correct_percentage(corr_taken: f64, ppl_taken: f64) -> f64 {
    mm_core::correct_percentage(corr_taken, ppl_taken)
}

#[wasm_bindgen]
pub fn quote_fts_query(input: &str) -> String {
    mm_core::quote_fts_query(input)
}

#[wasm_bindgen]
pub fn parse_params(params_json: &str) -> Result<usize, JsValue> {
    let parsed: Vec<Value> = serde_json::from_str(params_json)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;
    Ok(parsed.len())
}
