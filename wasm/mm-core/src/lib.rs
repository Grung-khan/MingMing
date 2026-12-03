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
