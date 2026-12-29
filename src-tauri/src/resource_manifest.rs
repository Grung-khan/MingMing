//! resource_manifest.rs — v0.15 resource manifests (manifest.json inside the
//! resource folder, beside the .db file).
//!
//! Rule set:
//! - The manifest is OPTIONAL. A folder without one imports exactly as the
//!   pre-v0.15 name-sniffing pipeline did — the fallback mandate.
//! - A folder WITH one must satisfy the schema: required fields present,
//!   `manifestVersion` major == 1, `resourceId` equal to the folder name
//!   (canonical compare via safe_resource_id), `primaryDb` naming a file
//!   that actually exists in the folder, and the type/adapter vocabulary
//!   known to this build. Anything else is a packaging bug: the import
//!   STOPS with a ZIP_MANIFEST_* error — never silently ignored, never a
//!   guessing fallback for a manifest that lied.
//! - NO integrity/verification checks of any kind (sha256 etc. removed by
//!   decision 2026-11-01: MingMing ships the app, never the resource).

use serde_json::{json, Value};

/// Manifest vocabulary this build understands. New words require an adapter
/// row + registry changes — see the plan §1 table.
pub const MANIFEST_TYPES: [&str; 4] = ["qbank", "library", "flashcard", "ccs"];
/// Canonical schema adapters plus the legacy aliases accepted on read for
/// pre-rename resources. Mirrors `MANIFEST_ADAPTER_KEYS` in platform-keys.js
/// (the legacy aliases normalise to their canonical member).
pub const MANIFEST_ADAPTERS: [&str; 17] = [
    "qbank",
    "study-qbank",
    "exam-qbank",
    "article",
    "article-parts",
    "drug-reference",
    "clinical-workflow",
    "textbook",
    "flashcard",
    "ccs",
    // legacy aliases accepted on read
    "amboss",
    "nbme",
    "uworld",
    "access-medicine",
    "lexi-drugs",
    "uptodate",
    "visualdx",
];

/// Legacy manifest adapter alias -> canonical adapter group.
fn canonical_adapter(adapter: &str) -> &str {
    match adapter {
        "amboss" => "study-qbank",
        "nbme" => "exam-qbank",
        "uworld" => "qbank",
        "access-medicine" => "textbook",
        "lexi-drugs" => "drug-reference",
        "uptodate" => "article-parts",
        "visualdx" => "clinical-workflow",
        other => other,
    }
}

/// Fields that MUST be present (any value valid at this layer; vocabulary/
/// identity checks below). Display-only optional fields live outside.
pub const REQUIRED_FIELDS: [&str; 11] = [
    "manifestVersion",
    "resourceId",
    "displayName",
    "type",
    // v0.15 amendment 2026-11-01: `publisher` is the ONE attribution field —
    // it replaces both `company` (skin routing) and `author` (card line).
    "publisher",
    "adapter",
    "version",
    "packagedAt",
    "sizeBytes",
    "tags",
    "primaryDb",
];

/// Parse + validate a manifest against a resource folder and its file list.
/// Returns the parsed manifest Value (verbatim, preserve_order) on success.
pub fn validate_manifest(raw: &[u8], folder_id: &str, files: &[String]) -> Result<Value, String> {
    let value: Value = serde_json::from_slice(raw)
        .map_err(|e| format!("ZIP_MANIFEST_INVALID: not valid JSON: {}", e))?;
    validate_manifest_value(&value, folder_id, files)
}

/// Basic pairing sanity between type and adapter. Deliberately permissive at
/// the Rust layer (the adapter contract also enforces families in JS); this
/// only rejects outright nonsense classes.
pub fn check_type_adapter_pairing(manifest: &Value) -> Result<(), String> {
    let ty = manifest["type"].as_str().unwrap_or_default();
    let ad = canonical_adapter(manifest["adapter"].as_str().unwrap_or_default());
    let ok = match (ty, ad) {
        ("qbank", "qbank" | "study-qbank" | "exam-qbank") => true,
        ("flashcard", "flashcard") => true,
        ("ccs", "ccs") => true,
        ("library", val) => matches!(
            val,
            "article" | "article-parts" | "drug-reference" | "clinical-workflow" | "textbook"
        ),
        _ => false,
    };
    if ok {
        Ok(())
    } else {
        Err(format!(
            "ZIP_MANIFEST_INVALID: type/adapter mismatch (\"{}\" may not open with adapter \"{}\")",
            ty, ad
        ))
    }
}

pub fn validate_manifest_value(
    value: &Value,
    folder_id: &str,
    files: &[String],
) -> Result<Value, String> {
    if !value.is_object() {
        return Err("ZIP_MANIFEST_INVALID: manifest must be a JSON object".into());
    }

    let version = value["manifestVersion"]
        .as_u64()
        .ok_or("ZIP_MANIFEST_SCHEMA_UNSUPPORTED: manifestVersion must be an integer")?;
    if version != 1 {
        return Err(format!(
            "ZIP_MANIFEST_SCHEMA_UNSUPPORTED: manifestVersion {} not supported by this build",
            version
        ));
    }

    for field in REQUIRED_FIELDS {
        let missing = match &value[field] {
            Value::Null => true,
            Value::String(s) => s.trim().is_empty(),
            Value::Array(a) => a.is_empty(),
            Value::Number(n) => n.as_u64().is_none() && n.as_f64().is_none(),
            Value::Bool(_) => false,
            Value::Object(_) => false,
        };
        if missing {
            return Err(format!(
                "ZIP_MANIFEST_INVALID: missing required field \"{}\"",
                field
            ));
        }
    }

    // Identity: manifest.resourceId must equal the top-level folder (compare
    // the same canonical form imports use, so "My_QBank" and "my-qbank" meet).
    let declared = value["resourceId"].as_str().unwrap_or_default().trim();
    let (c_declared, c_folder) = (normalize_id(declared), normalize_id(folder_id));
    if c_declared != c_folder {
        return Err(format!(
            "ZIP_MANIFEST_ID_MISMATCH: manifest declares \"{}\" but the ZIP's top-level folder is \"{}\"",
            declared, folder_id
        ));
    }

    // Vocabulary.
    let ty = value["type"].as_str().unwrap_or_default();
    if !MANIFEST_TYPES.contains(&ty) {
        return Err(format!(
            "ZIP_MANIFEST_INVALID: unknown type \"{}\" (known: {})",
            ty,
            MANIFEST_TYPES.join(", ")
        ));
    }
    let adapter = value["adapter"].as_str().unwrap_or_default();
    if !MANIFEST_ADAPTERS.contains(&adapter) {
        return Err(format!(
            "ZIP_MANIFEST_INVALID: unknown adapter \"{}\" (known: {})",
            adapter,
            MANIFEST_ADAPTERS.join(", ")
        ));
    }
    check_type_adapter_pairing(value)?;

    if !value["tags"].is_array() {
        return Err("ZIP_MANIFEST_INVALID: \"tags\" must be an array".into());
    }
    if value["sizeBytes"].as_f64().is_none() {
        return Err("ZIP_MANIFEST_INVALID: \"sizeBytes\" must be a number".into());
    }

    // primaryDb must name a real file in the folder and must not be a
    // directory name, and not the manifest itself.
    let primary = value["primaryDb"].as_str().unwrap_or_default();
    if primary == "manifest.json" || !files.iter().any(|f| f == primary) {
        return Err(format!(
            "ZIP_MANIFEST_DB_MISSING: primaryDb \"{}\" not found among the folder's files",
            primary
        ));
    }

    // Optional UI skin. A resource declares the interface it wants to be read
    // in; without it the renderer applies the user preference/default. Legacy
    // skin aliases are normalised to their canonical skin group.
    if let Some(appearance) = value.get("appearance") {
        if !appearance.is_null() {
            let a = appearance.as_str().ok_or(
                "ZIP_MANIFEST_INVALID: \"appearance\" must be a string",
            )?;
            if !APPEARANCES.contains(&canonical_appearance(a)) {
                return Err(format!(
                    "ZIP_MANIFEST_INVALID: appearance \"{}\" is not known (known: {})",
                    a,
                    APPEARANCES.join(", ")
                ));
            }
        }
    }

    if let Some(reader) = value.get("reader") {
        if !reader.is_null() {
            validate_reader_block(reader)?;
        }
    }
    Ok(value.clone())
}

fn reader_invalid(msg: &str) -> String {
    format!("ZIP_MANIFEST_INVALID: reader: {}", msg)
}

fn valid_toggle_id(id: &str) -> bool {
    let bytes = id.as_bytes();
    !bytes.is_empty()
        && bytes.len() <= 24
        && bytes
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'-')
}

/// Session-screen skins a resource may declare (`manifest.appearance`).
/// Mirrors `APPEARANCE` in `public/assets/platform-keys.js`, plus the legacy
/// skin aliases accepted on read and normalised to their canonical skin group.
/// A skin is a presentation choice, never a routing decision.
pub const APPEARANCES: [&str; 5] = ["mingming", "study", "exam", "amboss", "nbme"];

/// Legacy manifest skin alias -> canonical appearance group.
fn canonical_appearance(appearance: &str) -> &str {
    match appearance {
        "amboss" => "study",
        "nbme" => "exam",
        other => other,
    }
}

/// Format/behaviour capabilities a reader may declare. Mirrors
/// `public/assets/reader-capabilities.js` (READER_CAPABILITY / QBANK_CAPABILITY).
/// A capability names a content FORMAT, never a publisher.
pub const READER_CAPABILITIES: [&str; 9] = [
    "app-action-links",
    "external-graphics",
    "html-normalization",
    "embedded-shell",
    "toc-drilldown",
    "external-redirect-unwrap",
    "data-original-src",
    "reference-recommendations",
    "learning-card-recommendations",
];

fn validate_capabilities(capabilities: &Value) -> Result<(), String> {
    let arr = capabilities
        .as_array()
        .ok_or_else(|| reader_invalid("capabilities must be an array"))?;
    if arr.len() > 12 {
        return Err(reader_invalid("capabilities must not exceed 12"));
    }
    for (i, cap) in arr.iter().enumerate() {
        let s = cap.as_str().ok_or_else(|| {
            reader_invalid(&format!("capabilities[{}] must be a string", i))
        })?;
        if !READER_CAPABILITIES.contains(&s) {
            return Err(reader_invalid(&format!(
                "capabilities[{}] \"{}\" is not a known capability (known: {})",
                i,
                s,
                READER_CAPABILITIES.join(", ")
            )));
        }
    }
    Ok(())
}

fn validate_assets(assets: &Value) -> Result<(), String> {
    if !assets.is_object() {
        return Err(reader_invalid("assets must be an object"));
    }
    for key in ["mediaDir", "localMediaDir", "originalSrcDir"] {
        if let Some(v) = assets.get(key) {
            let s = v.as_str().ok_or_else(|| {
                reader_invalid(&format!("assets.{} must be a string", key))
            })?;
            if s.len() > 120 {
                return Err(reader_invalid(&format!("assets.{} must not exceed 120 chars", key)));
            }
        }
    }
    Ok(())
}

/// Table and column names from a manifest are interpolated into SQL (they
/// cannot be bound as parameters), so only plain identifiers are accepted.
fn valid_sql_identifier(value: &str) -> bool {
    let mut chars = value.chars();
    match chars.next() {
        Some(c) if c.is_ascii_alphabetic() || c == '_' => {}
        _ => return false,
    }
    chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

fn schema_identifier(value: &Value, ctx: &str) -> Result<(), String> {
    let s = value
        .as_str()
        .ok_or_else(|| reader_invalid(&format!("{} must be a string", ctx)))?;
    if !valid_sql_identifier(s) {
        return Err(reader_invalid(&format!(
            "{} \"{}\" is not a valid SQL identifier",
            ctx, s
        )));
    }
    Ok(())
}

fn validate_schema(schema: &Value) -> Result<(), String> {
    let tables = schema
        .get("tables")
        .and_then(|t| t.as_object())
        .ok_or_else(|| reader_invalid("schema.tables must be an object"))?;
    for (key, value) in tables {
        schema_identifier(value, &format!("schema.tables.{}", key))?;
    }
    if let Some(columns) = schema.get("columns") {
        let columns = columns
            .as_object()
            .ok_or_else(|| reader_invalid("schema.columns must be an object"))?;
        for (table, table_columns) in columns {
            let table_columns = table_columns.as_object().ok_or_else(|| {
                reader_invalid(&format!("schema.columns.{} must be an object", table))
            })?;
            for (key, value) in table_columns {
                schema_identifier(
                    value,
                    &format!("schema.columns.{}.{}", table, key),
                )?;
            }
        }
    }
    if let Some(field_types) = schema.get("fieldTypes") {
        let field_types = field_types
            .as_object()
            .ok_or_else(|| reader_invalid("schema.fieldTypes must be an object"))?;
        for (key, value) in field_types {
            let integral = value.is_number()
                && value
                    .as_f64()
                    .map(|n| n.is_finite() && n.fract() == 0.0)
                    .unwrap_or(false);
            if !integral {
                return Err(reader_invalid(&format!(
                    "schema.fieldTypes.{} must be an integer",
                    key
                )));
            }
        }
    }
    Ok(())
}

fn validate_reader_block(reader: &Value) -> Result<(), String> {
    if !reader.is_object() {
        return Err(reader_invalid("must be an object"));
    }
    let raw = serde_json::to_string(reader).map_err(|_| reader_invalid("could not be measured"))?;
    if raw.len() > 4096 {
        return Err(reader_invalid("block exceeds 4 KB"));
    }

    if let Some(capabilities) = reader.get("capabilities") {
        validate_capabilities(capabilities)?;
    }
    if let Some(assets) = reader.get("assets") {
        validate_assets(assets)?;
    }
    if let Some(schema) = reader.get("schema") {
        if !schema.is_object() {
            return Err(reader_invalid("schema must be an object"));
        }
        if !schema.get("tables").map(|t| t.is_object()).unwrap_or(false) {
            return Err(reader_invalid("schema.tables must be an object"));
        }
        validate_schema(schema)?;
    }

    if let Some(markup) = reader.get("markup") {
        if !markup.is_object() {
            return Err(reader_invalid("markup must be an object"));
        }
        if let Some(toggles) = markup.get("toggles") {
            let arr = toggles
                .as_array()
                .ok_or_else(|| reader_invalid("markup.toggles must be an array"))?;
            if arr.len() > 4 {
                return Err(reader_invalid("toggles must not exceed 4"));
            }
            for (i, t) in arr.iter().enumerate() {
                validate_toggle(t, i)?;
            }
        }
        if let Some(decorations) = markup.get("decorations") {
            validate_decorations(decorations)?;
        }
        if let Some(sections) = markup.get("sections") {
            validate_sections(sections)?;
        }
    }
    Ok(())
}

fn validate_toggle(toggle: &Value, index: usize) -> Result<(), String> {
    if !toggle.is_object() {
        return Err(reader_invalid(&format!("toggle[{}] must be an object", index)));
    }
    let id = toggle["id"]
        .as_str()
        .ok_or_else(|| reader_invalid(&format!("toggle[{}].id must be a string", index)))?;
    if !valid_toggle_id(id) {
        return Err(reader_invalid(&format!(
            "toggle[{}].id must match ^[a-z0-9-]{{1,24}}$",
            index
        )));
    }
    if !toggle["label"].is_string() {
        return Err(reader_invalid(&format!(
            "toggle[{}].label must be a string",
            index
        )));
    }
    let ttype = toggle["type"]
        .as_str()
        .ok_or_else(|| reader_invalid(&format!("toggle[{}].type must be a string", index)))?;
    match ttype {
        "boolean" => {
            let on = toggle
                .get("on")
                .ok_or_else(|| reader_invalid(&format!("toggle[{}].on is required for boolean toggles", index)))?;
            if !on.is_object() {
                return Err(reader_invalid(&format!("toggle[{}].on must be an object", index)));
            }
            if let Some(label) = on.get("label") {
                if !label.is_string() {
                    return Err(reader_invalid(&format!("toggle[{}].on.label must be a string", index)));
                }
            }
            validate_rules(on.get("rules"), &format!("toggle[{}].on", index))?;
        }
        "enum" => {
            let options = toggle["options"]
                .as_array()
                .ok_or_else(|| reader_invalid(&format!("toggle[{}].options must be an array for enum toggles", index)))?;
            if options.len() > 6 {
                return Err(reader_invalid(&format!("toggle[{}].options must not exceed 6", index)));
            }
            for (j, opt) in options.iter().enumerate() {
                if !opt.is_object() {
                    return Err(reader_invalid(&format!("toggle[{}].options[{}] must be an object", index, j)));
                }
                if !opt["value"].is_string() {
                    return Err(reader_invalid(&format!("toggle[{}].options[{}].value must be a string", index, j)));
                }
                if !opt["label"].is_string() {
                    return Err(reader_invalid(&format!("toggle[{}].options[{}].label must be a string", index, j)));
                }
                validate_rules(opt.get("rules"), &format!("toggle[{}].options[{}]", index, j))?;
            }
        }
        _ => {
            return Err(reader_invalid(&format!(
                "toggle[{}].type must be \"boolean\" or \"enum\"",
                index
            )));
        }
    }
    Ok(())
}

fn validate_rules(rules: Option<&Value>, ctx: &str) -> Result<(), String> {
    let Some(rules) = rules else { return Ok(()); };
    let arr = rules
        .as_array()
        .ok_or_else(|| reader_invalid(&format!("{}.rules must be an array", ctx)))?;
    for (k, rule) in arr.iter().enumerate() {
        if !rule.is_object() {
            return Err(reader_invalid(&format!("{}.rules[{}] must be an object", ctx, k)));
        }
        let role = rule["role"]
            .as_str()
            .ok_or_else(|| reader_invalid(&format!("{}.rules[{}].role must be a string", ctx, k)))?;
        if role != "emphasis" && role != "suppress" {
            return Err(reader_invalid(&format!(
                "{}.rules[{}].role must be \"emphasis\" or \"suppress\"",
                ctx, k
            )));
        }
        let selectors = rule["selectors"]
            .as_array()
            .ok_or_else(|| reader_invalid(&format!("{}.rules[{}].selectors must be an array", ctx, k)))?;
        if selectors.len() > 8 {
            return Err(reader_invalid(&format!("{}.rules[{}].selectors must not exceed 8", ctx, k)));
        }
        for (sidx, sel) in selectors.iter().enumerate() {
            let s = sel.as_str().ok_or_else(|| {
                reader_invalid(&format!("{}.rules[{}].selectors[{}] must be a string", ctx, k, sidx))
            })?;
            if s.len() > 120 {
                return Err(reader_invalid(&format!(
                    "{}.rules[{}].selectors[{}] must not exceed 120 chars",
                    ctx, k, sidx
                )));
            }
        }
    }
    Ok(())
}

fn validate_decorations(decorations: &Value) -> Result<(), String> {
    if !decorations.is_object() {
        return Err(reader_invalid("markup.decorations must be an object"));
    }
    for (name, expected) in [("callout", "promoteParent"), ("inlineGroup", "container")] {
        if let Some(dec) = decorations.get(name) {
            if !dec.is_object() {
                return Err(reader_invalid(&format!("markup.decorations.{} must be an object", name)));
            }
            let selectors = dec["selectors"].as_array().ok_or_else(|| {
                reader_invalid(&format!("markup.decorations.{}.selectors must be an array", name))
            })?;
            if selectors.len() > 8 {
                return Err(reader_invalid(&format!(
                    "markup.decorations.{}.selectors must not exceed 8",
                    name
                )));
            }
            for (i, sel) in selectors.iter().enumerate() {
                let s = sel.as_str().ok_or_else(|| {
                    reader_invalid(&format!("markup.decorations.{}.selectors[{}] must be a string", name, i))
                })?;
                if s.len() > 120 {
                    return Err(reader_invalid(&format!(
                        "markup.decorations.{}.selectors[{}] must not exceed 120 chars",
                        name, i
                    )));
                }
            }
            if let Some(v) = dec.get(expected) {
                if !v.is_string() {
                    return Err(reader_invalid(&format!(
                        "markup.decorations.{}.{} must be a string",
                        name, expected
                    )));
                }
            }
        }
    }
    Ok(())
}

fn validate_sections(sections: &Value) -> Result<(), String> {
    if !sections.is_object() {
        return Err(reader_invalid("markup.sections must be an object"));
    }
    if let Some(c) = sections.get("collapsible") {
        let ok = c.as_bool().is_some() || c.as_str() == Some("auto");
        if !ok {
            return Err(reader_invalid(
                "markup.sections.collapsible must be \"auto\", true, or false",
            ));
        }
    }
    Ok(())
}


/// Consistent canonical id comparison: lowercase + letters/digits only
/// (dashes and underscores compare equal).
fn normalize_id(value: &str) -> String {
    value
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        .collect()
}

/// The exact file name inside the resource folder.
pub const MANIFEST_FILE: &str = "manifest.json";

/// The varying parts of a manifest the app generates for itself (the
/// notebook) instead of receiving in a ZIP.
pub struct SyntheticManifest<'a> {
    pub resource_id: &'a str,
    pub display_name: &'a str,
    pub resource_type: &'a str,
    pub adapter: &'a str,
    pub version: &'a str,
    pub packaged_at: &'a str,
    pub size_bytes: u64,
    pub tags: &'a [&'a str],
    pub primary_db: &'a str,
    pub description: &'a str,
    pub icon: &'a str,
}

/// Build a manifest for a resource the app creates itself.
///
/// It fills every REQUIRED_FIELDS entry plus the display-only
/// description/icon, so an app-made resource goes through the same
/// `validate_manifest_value` gate as a shipped ZIP - the gate is never
/// relaxed for it. The caller adds the optional blocks (reader schema, ...)
/// it needs.
pub fn synthetic_manifest(spec: &SyntheticManifest<'_>) -> Value {
    json!({
        "manifestVersion": 1,
        "resourceId": spec.resource_id,
        "displayName": spec.display_name,
        "type": spec.resource_type,
        // The one attribution field: the app made this resource.
        "publisher": "MingMing",
        "adapter": spec.adapter,
        "version": spec.version,
        "packagedAt": spec.packaged_at,
        "sizeBytes": spec.size_bytes,
        "tags": spec.tags,
        "primaryDb": spec.primary_db,
        "description": spec.description,
        "icon": spec.icon,
    })
}

/// Lenient folder lookup: the folder's optional manifest.json -> primaryDb
/// file name, when the file actually exists in that folder. Discovery uses
/// this (a broken/missing manifest means "no manifest"); register/resolve use
/// it as the manifest-first primaryDb override.
pub fn primary_db_for_folder(folder: &std::path::Path) -> Option<String> {
    let path = folder.join(MANIFEST_FILE);
    let raw = std::fs::read(&path).ok()?;
    let value: Value = serde_json::from_slice(&raw).ok()?;
    let primary = value["primaryDb"].as_str()?.trim().to_string();
    if primary.is_empty() || primary == MANIFEST_FILE {
        return None;
    }
    if !folder.join(&primary).is_file() {
        return None;
    }
    Some(primary)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base(id: &str, primary: &str) -> String {
        format!(
            r#"{{"manifestVersion":1,"resourceId":"{}","displayName":"X","type":"qbank","publisher":"C","adapter":"qbank","version":"2025","packagedAt":"2025-09-14T08:30:00Z","sizeBytes":10,"tags":["T"],"primaryDb":"{}"}}"#,
            id, primary
        )
    }

    #[test]
    fn accepts_a_valid_manifest() {
        let m = validate_manifest(
            base("my-qbank", "my-qbank.db").as_bytes(),
            "my-qbank",
            &["my-qbank.db".into()],
        )
        .unwrap();
        assert_eq!(m["displayName"].as_str().unwrap(), "X");
        assert_eq!(m["publisher"].as_str().unwrap(), "C");
    }

    #[test]
    fn id_folder_canonicalized() {
        // Underscores/dashes/case all compare equal.
        validate_manifest(
            base("KMU_Block_2", "a.db").as_bytes(),
            "kmu-block-2",
            &["a.db".into()],
        )
        .unwrap();
    }

    #[test]
    fn id_mismatch_stops() {
        let e = validate_manifest(
            base("other-bank", "a.db").as_bytes(),
            "my-bank",
            &["a.db".into()],
        )
        .unwrap_err();
        assert!(e.starts_with("ZIP_MANIFEST_ID_MISMATCH"), "{e}");
    }

    #[test]
    fn missing_field_lists_it() {
        let bad = base("a", "a.db").replace("\"publisher\":\"C\",", "");
        let e = validate_manifest(bad.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("missing required field \"publisher\""), "{e}");
    }

    #[test]
    fn unknown_adapter_rejected() {
        let bad = base("a", "a.db").replace("\"adapter\":\"qbank\"", "\"adapter\":\"weird\"");
        let e = validate_manifest(bad.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("unknown adapter"), "{e}");
    }

    #[test]
    fn pairing_library_qbank_rejected() {
        let bad = base("a", "a.db").replace("\"type\":\"qbank\"", "\"type\":\"library\"");
        let e = validate_manifest(bad.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("mismatch"), "{e}");
    }

    #[test]
    fn legacy_adapter_aliases_pair_as_canonical_group() {
        for (ty, legacy, canonical_for_validation) in [
            ("qbank", "amboss", "study-qbank"),
            ("qbank", "nbme", "exam-qbank"),
            ("qbank", "uworld", "qbank"),
            ("library", "uptodate", "article-parts"),
            ("library", "lexi-drugs", "drug-reference"),
            ("library", "visualdx", "clinical-workflow"),
            ("library", "access-medicine", "textbook"),
        ] {
            let raw = base("a", "a.db")
                .replace("\"type\":\"qbank\"", &format!("\"type\":\"{}\"", ty))
                .replace("\"adapter\":\"qbank\"", &format!("\"adapter\":\"{}\"", legacy));
            validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap_or_else(|e| {
                panic!("legacy adapter {} should validate: {}", legacy, e)
            });
            assert_eq!(canonical_adapter(legacy), canonical_for_validation);
        }
        // Canonical pairings are accepted too.
        let raw = base("a", "a.db")
            .replace("\"type\":\"qbank\"", "\"type\":\"library\"")
            .replace("\"adapter\":\"qbank\"", "\"adapter\":\"article-parts\"");
        validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap();
        // Mismatched legacy pairing still fails.
        let bad = base("a", "a.db")
            .replace("\"type\":\"qbank\"", "\"type\":\"library\"")
            .replace("\"adapter\":\"qbank\"", "\"adapter\":\"amboss\"");
        let e = validate_manifest(bad.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("mismatch"), "{e}");
    }

    #[test]
    fn ccs_manifest_accepted() {
        let raw = r#"{"manifestVersion":1,"resourceId":"ccs-core","displayName":"CCS Case Bank","type":"ccs","publisher":"Local","adapter":"ccs","version":"1","packagedAt":"2026-12-24T00:00:00Z","sizeBytes":123456,"tags":["USMLE Step 3","CCS"],"primaryDb":"ccs.db","description":"Imported CCS case bank."}"#;
        let m = validate_manifest(raw.as_bytes(), "ccs-core", &["ccs.db".into()]).unwrap();
        assert_eq!(m["type"].as_str().unwrap(), "ccs");
        assert_eq!(m["adapter"].as_str().unwrap(), "ccs");
        assert_eq!(m["primaryDb"].as_str().unwrap(), "ccs.db");
    }

    #[test]
    fn ccs_type_adapter_mismatches_rejected() {
        // ccs type with a non-ccs adapter
        let bad_adapter = base("a", "a.db")
            .replace("\"type\":\"qbank\"", "\"type\":\"ccs\"");
        let e = validate_manifest(bad_adapter.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("mismatch"), "{e}");

        // ccs adapter with a non-ccs type
        let bad_type = base("a", "a.db")
            .replace("\"adapter\":\"qbank\"", "\"adapter\":\"ccs\"");
        let e = validate_manifest(bad_type.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("mismatch"), "{e}");
    }

    #[test]
    fn primary_db_must_exist() {
        let e = validate_manifest(base("a", "ghost.db").as_bytes(), "a", &[]).unwrap_err();
        assert!(e.starts_with("ZIP_MANIFEST_DB_MISSING"), "{e}");
    }

    #[test]
    fn manifest_file_itself_not_primary() {
        let e = validate_manifest(
            base("a", "manifest.json").as_bytes(),
            "a",
            &["manifest.json".into()],
        )
        .unwrap_err();
        assert!(e.starts_with("ZIP_MANIFEST_DB_MISSING"), "{e}");
    }

    #[test]
    fn unsupported_major_version_rejected() {
        let bad = base("a", "a.db").replace("\"manifestVersion\":1", "\"manifestVersion\":2");
        let e = validate_manifest(bad.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.starts_with("ZIP_MANIFEST_SCHEMA_UNSUPPORTED"), "{e}");
    }

    #[test]
    fn broken_json_is_invalid() {
        let e = validate_manifest(b"{not json", "a", &[]).unwrap_err();
        assert!(e.starts_with("ZIP_MANIFEST_INVALID"), "{e}");
    }

    #[test]
    fn size_bytes_must_be_number() {
        let bad = base("a", "a.db").replace("\"sizeBytes\":10", "\"sizeBytes\":\"big\"");
        let e = validate_manifest(bad.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("sizeBytes"), "{e}");
    }

    #[test]
    fn optional_fields_survive() {
        // `publisher` replaced both `company` and `author`; unknown extra keys
        // still ride through verbatim (the manifest is returned as-is).
        let raw = format!(
            r#"{},"searchDb":null,"icon":"icon.png","metaScheme":{{}}}}"#,
            base("a", "a.db").trim_end_matches('}')
        );
        let m = validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap();
        assert_eq!(m["icon"].as_str().unwrap(), "icon.png");
        assert!(m.get("sha256").is_none());
    }

    #[test]
    fn synthetic_manifest_fills_every_required_field() {
        let m = synthetic_manifest(&SyntheticManifest {
            resource_id: "notebook",
            display_name: "My Notebook",
            resource_type: "library",
            adapter: "article",
            version: "1",
            packaged_at: "2026-01-01T00:00:00Z",
            size_bytes: 7,
            tags: &["notes"],
            primary_db: "notes.db",
            description: "notes",
            icon: "icon.png",
        });
        for field in REQUIRED_FIELDS {
            assert!(!m[field].is_null(), "missing {field}");
        }
        assert_eq!(m["manifestVersion"], json!(1));
        assert_eq!(m["description"], json!("notes"));
        assert_eq!(m["icon"], json!("icon.png"));
        validate_manifest_value(&m, "notebook", &["notes.db".into()]).unwrap();
    }

    #[test]
    fn folder_lookup_happy_path() {
        let dir = std::env::temp_dir().join(format!("mm-manifest-test-{}", std::process::id()));
        let dir = dir.with_file_name(format!("mm-manifest-happy-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("manifest.json"),
            format!(
                r#"{{"manifestVersion":1,"resourceId":"kmu-block-2","displayName":"KM U Block 2","type":"qbank","publisher":"KMU","adapter":"qbank","version":"2025","packagedAt":"2025-09-14T08:30:00Z","sizeBytes":10,"tags":["USMLE"],"primaryDb":"kmu-block-2.db"}}"#,
            ),
        )
        .unwrap();
        std::fs::write(dir.join("kmu-block-2.db"), b"not-really-sqlite").unwrap();
        let primary = primary_db_for_folder(&dir).unwrap();
        assert_eq!(primary, "kmu-block-2.db");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn folder_lookup_missing_db_is_none() {
        let dir = std::env::temp_dir().join(format!("mm-manifest-test-{}", std::process::id()));
        let dir = dir.with_file_name(format!("mm-manifest-missing-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(
            dir.join("manifest.json"),
            r#"{"manifestVersion":1,"resourceId":"x","displayName":"X","type":"qbank","publisher":"C","adapter":"qbank","version":"2025","packagedAt":"2025-09-14T08:30:00Z","sizeBytes":10,"tags":["T"],"primaryDb":"ghost.db"}"#,
        )
        .unwrap();
        assert!(primary_db_for_folder(&dir).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn folder_lookup_no_manifest_is_none() {
        let dir = std::env::temp_dir().join(format!("mm-manifest-test-{}", std::process::id()));
        let dir = dir.with_file_name(format!("mm-manifest-empty-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let _ = std::fs::create_dir_all(&dir);
        assert!(primary_db_for_folder(&dir).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn base_with_reader(reader_json: &str) -> String {
        let b = base("a", "a.db");
        format!("{},\"reader\":{}}}", b.trim_end_matches('}'), reader_json)
    }

    #[test]
    fn reader_block_optional_and_valid_accepted() {
        let raw = base_with_reader(r#"{"markup":{"toggles":[{"id":"condense","label":"High-yield","type":"boolean","default":false,"on":{"label":"On","rules":[{"role":"emphasis","selectors":["[class*='hl-']"]},{"role":"suppress","selectors":["[class*='detail']"]}]}}],"decorations":{"inlineGroup":{"selectors":["span[data-type='image']"],"container":"p"}},"sections":{"collapsible":"auto"}}}"#);
        let m = validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap();
        assert!(m.get("reader").is_some());
    }

    #[test]
    fn reader_unknown_role_rejected() {
        let raw = base_with_reader(r#"{"markup":{"toggles":[{"id":"x","label":"X","type":"boolean","default":false,"on":{"rules":[{"role":"highlight","selectors":[".a"]}]}}]}}"#);
        let e = validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.starts_with("ZIP_MANIFEST_INVALID: reader:"), "{e}");
        assert!(e.contains("emphasis"), "{e}");
    }

    #[test]
    fn reader_bad_id_rejected() {
        let raw = base_with_reader(r#"{"markup":{"toggles":[{"id":"Bad_ID","label":"X","type":"boolean","default":false,"on":{"rules":[]}}]}}"#);
        let e = validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("id"), "{e}");
    }

    #[test]
    fn reader_too_many_selectors_rejected() {
        let sels = (0..9).map(|i| format!("\".s{}\"", i)).collect::<Vec<_>>().join(",");
        let raw = base_with_reader(&format!(r#"{{"markup":{{"toggles":[{{"id":"x","label":"X","type":"boolean","default":false,"on":{{"rules":[{{"role":"emphasis","selectors":[{}]}}]}}}}]}}}}"#, sels));
        let e = validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("selectors"), "{e}");
    }

    #[test]
    fn reader_enum_too_many_options_rejected() {
        let opts = (0..7).map(|i| format!(r#"{{"value":"v{}","label":"V{}","rules":[]}}"#, i, i)).collect::<Vec<_>>().join(",");
        let raw = base_with_reader(&format!(r#"{{"markup":{{"toggles":[{{"id":"x","label":"X","type":"enum","default":"v0","options":[{}]}}]}}}}"#, opts));
        let e = validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("options"), "{e}");
    }

    #[test]
    fn reader_oversized_rejected() {
        let pad = "a".repeat(4200);
        let raw = base_with_reader(&format!(r#"{{"markup":{{"toggles":[],"pad":"{}"}}}}"#, pad));
        let e = validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("4 KB"), "{e}");
    }

    #[test]
    fn reader_bad_sections_collapsible_rejected() {
        let raw = base_with_reader(r#"{"markup":{"sections":{"collapsible":"maybe"}}}"#);
        let e = validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("collapsible"), "{e}");
    }

    #[test]
    fn appearance_accepted_and_validated() {
        for appearance in ["study", "exam", "mingming", "nbme", "amboss"] {
            let ok = base("a", "a.db").replace(
                "\"tags\":[\"T\"],",
                &format!("\"tags\":[\"T\"],\"appearance\":\"{}\",", appearance),
            );
            validate_manifest(ok.as_bytes(), "a", &["a.db".into()]).unwrap();
        }
        let bad = base("a", "a.db").replace(
            "\"tags\":[\"T\"],",
            "\"tags\":[\"T\"],\"appearance\":\"publisher-skin\",",
        );
        let e = validate_manifest(bad.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("appearance"), "{e}");
    }

    #[test]
    fn reader_capabilities_accepted() {
        let raw = base_with_reader(
            r#"{"capabilities":["app-action-links","external-graphics"],"assets":{"mediaDir":"media","originalSrcDir":"Resources-E"}}"#,
        );
        validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap();
    }

    #[test]
    fn reader_unknown_capability_rejected() {
        let raw = base_with_reader(r#"{"capabilities":["publisher-magic"]}"#);
        let e = validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("not a known capability"), "{e}");
    }

    #[test]
    fn reader_schema_accepts_plain_identifiers() {
        let raw = base_with_reader(
            r#"{"schema":{"tables":{"toc":"TOC","docs":"Docs"},"columns":{"docs":{"id":"id","content":"doc"}},"fieldTypes":{"mainContent":885}}}"#,
        );
        validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap();
    }

    #[test]
    fn reader_schema_table_injection_rejected() {
        let raw =
            base_with_reader(r#"{"schema":{"tables":{"toc":"TOC; DROP TABLE Docs"}}}"#);
        let e = validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("not a valid SQL identifier"), "{e}");
        assert!(e.contains("schema.tables.toc"), "{e}");
    }

    #[test]
    fn reader_schema_column_injection_rejected() {
        let raw = base_with_reader(
            r#"{"schema":{"tables":{"docs":"Docs"},"columns":{"docs":{"content":"doc) UNION SELECT 1 --"}}}}"#,
        );
        let e = validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("not a valid SQL identifier"), "{e}");
        assert!(e.contains("schema.columns.docs.content"), "{e}");
    }

    #[test]
    fn reader_schema_non_integer_field_type_rejected() {
        let raw = base_with_reader(
            r#"{"schema":{"tables":{"docs":"Docs"},"fieldTypes":{"mainContent":885.5}}}"#,
        );
        let e = validate_manifest(raw.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("schema.fieldTypes.mainContent"), "{e}");
        assert!(e.contains("integer"), "{e}");
        let stringy = base_with_reader(
            r#"{"schema":{"tables":{"docs":"Docs"},"fieldTypes":{"mainContent":"885"}}}"#,
        );
        let e = validate_manifest(stringy.as_bytes(), "a", &["a.db".into()]).unwrap_err();
        assert!(e.contains("integer"), "{e}");
    }
}

