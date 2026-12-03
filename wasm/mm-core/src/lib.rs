//! Pure logic shared by the native Tauri crate and the browser WASM crate.
//!
//! Nothing in here may touch `std::fs`, Tauri, rusqlite, or any OS API — the
//! same source is compiled for `wasm32-unknown-unknown` for the PWA.

use serde_json::Value;

/// A query ready for the SQL engine: parameterized SQL plus JSON params.
/// The native side binds these into rusqlite; the web side passes them to
/// sqlite-wasm through a wasm-bindgen import. Keeping envelope construction
/// here means the SQL/params contract is identical on both targets.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct QueryEnvelope {
    pub sql: String,
    pub params: Vec<Value>,
}

impl QueryEnvelope {
    pub fn new(sql: impl Into<String>, params: Vec<Value>) -> Self {
        Self { sql: sql.into(), params }
    }
}

/// Parse a JSON array of parameters (the shape `dbInvoke` sends as
/// `req.params`) into a typed envelope. Invalid JSON is an empty param list,
/// matching the tolerant behaviour of the existing JS helpers.
pub fn query_envelope(sql: &str, params_json: &str) -> QueryEnvelope {
    let params = serde_json::from_str::<Vec<Value>>(params_json).unwrap_or_default();
    QueryEnvelope::new(sql, params)
}

/// Reader difficulty buckets 1 (easiest) … 5 (hardest); 3 when no data.
/// Mirrors `qbank.rs::calculate_difficulty`.
pub fn calculate_difficulty(corr_taken: f64, ppl_taken: f64) -> i64 {
    if ppl_taken == 0.0 {
        return 3;
    }
    let r = corr_taken / ppl_taken * 100.0;
    if r >= 80.0 { 1 } else if r >= 60.0 { 2 } else if r >= 40.0 { 3 } else if r >= 25.0 { 4 } else { 5 }
}

/// Pass rate percent; 0 with no data. Mirrors `qbank.rs::correct_percentage`.
pub fn correct_percentage(corr_taken: f64, ppl_taken: f64) -> f64 {
    if ppl_taken > 0.0 { corr_taken / ppl_taken * 100.0 } else { 0.0 }
}

/// Escape a user query for SQLite FTS5 `MATCH`. Mirrors `quote_fts_query`.
pub fn quote_fts_query(input: &str) -> String {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return "\"\"".to_string();
    }
    // Quote each token; double embedded quotes. Safe subset, no operator passthrough.
    trimmed.split_whitespace().map(|tok| {
        let escaped = tok.replace('"', "\"\"");
        format!("\"{escaped}\"")
    }).collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn envelope_keeps_params_and_sql() {
        let e = query_envelope("SELECT ? AS x", r#"["abc",2,null]"#);
        assert_eq!(e.sql, "SELECT ? AS x");
        assert_eq!(e.params.len(), 3);
        assert_eq!(e.params[0], Value::String("abc".into()));
    }

    #[test]
    fn malformed_params_fall_back_to_empty() {
        let e = query_envelope("SELECT 1", "not-json");
        assert!(e.params.is_empty());
    }
}
