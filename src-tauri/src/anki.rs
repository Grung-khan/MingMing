// ----------------------------------------------------------------
// anki.rs — Anki .apkg export
// ----------------------------------------------------------------
//
// The last sql.js consumer in the app: the flashcard export built an Anki
// collection with the WASM SQLite build and zipped it in JS. The collection
// is built in Rust (rusqlite) and zipped with the `zip` crate, so the app
// ships no wasm and no JSZip.
//
// The schema and the JSON blobs are the ones the renderer produced, byte
// for byte: Anki reads the `col` row's models/decks/dconf JSON, so those
// have to keep the same shape.

use base64::Engine;
use rusqlite::Connection;
use serde::Deserialize;
use serde_json::json;
use std::io::{Cursor, Write};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::command;
use zip::write::FileOptions;
use zip::CompressionMethod;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnkiCard {
    #[serde(default)]
    pub front_html: String,
    #[serde(default)]
    pub back_html: String,
    #[serde(default)]
    pub tags: Vec<String>,
}

/// Anki separates the fields of a note with U+001F.
const FIELD_SEPARATOR: char = '\u{1f}';

fn epoch_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// The renderer's `Z()`: a millisecond timestamp with a counter, so every id
/// inside one export is unique and increasing.
struct IdGen {
    base: i64,
    counter: i64,
}

impl IdGen {
    fn new() -> Self {
        IdGen {
            base: epoch_secs() * 1000,
            counter: 0,
        }
    }
    fn next(&mut self) -> i64 {
        self.counter += 1;
        self.base + self.counter
    }
}

/// Remove HTML tags and trim - the renderer's `replace(/<[^>]*>/g, "").trim()`.
///
/// The regex only matches a `<` that has a closing `>`, so an unterminated
/// `<` stays in the text.
fn strip_html(s: &str) -> String {
    let chars: Vec<char> = s.chars().collect();
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '<' {
            if let Some(offset) = chars[i + 1..].iter().position(|c| *c == '>') {
                i += offset + 2;
                continue;
            }
        }
        out.push(chars[i]);
        i += 1;
    }
    out.trim().to_string()
}

/// Anki's note checksum: a Java-style 31 bit hash over the first field with
/// the HTML removed. Anki recomputes it on import, so a mismatch only
/// marks the note as changed - but it should still match the renderer.
fn anki_checksum(field: &str) -> i64 {
    let stripped = strip_html(field);
    let mut t: i32 = 0;
    // charCodeAt works on UTF-16 code units, so surrogate pairs count as two.
    for unit in stripped.encode_utf16() {
        t = t.wrapping_shl(5).wrapping_sub(t).wrapping_add(unit as i32);
        t |= 0;
    }
    (t as i64).abs()
}

/// A 10 character random guid, like the renderer's `re()`.
fn random_guid() -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let mut hasher = RandomState::new().build_hasher();
    hasher.write_u64(epoch_secs() as u64);
    let mut state = hasher.finish() | 1;
    const ALPHABET: &[u8] = b"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let mut out = String::with_capacity(10);
    for _ in 0..10 {
        // xorshift64
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        out.push(ALPHABET[(state % ALPHABET.len() as u64) as usize] as char);
    }
    out
}

/// The Anki collection schema (schema version 11).
const SCHEMA: &[&str] = &[
    "
    CREATE TABLE col (
      id              integer primary key,
      crt             integer not null,
      mod             integer not null,
      scm             integer not null,
      ver             integer not null,
      dty             integer not null,
      usn             integer not null,
      ls              integer not null,
      conf            text not null,
      models          text not null,
      decks           text not null,
      dconf           text not null,
      tags            text not null
    );
  ",
    "
    CREATE TABLE notes (
      id              integer primary key,
      guid            text not null,
      mid             integer not null,
      mod             integer not null,
      usn             integer not null,
      tags            text not null,
      flds            text not null,
      sfld            text not null,
      csum            integer not null,
      flags           integer not null,
      data            text not null
    );
  ",
    "
    CREATE TABLE cards (
      id              integer primary key,
      nid             integer not null,
      did             integer not null,
      ord             integer not null,
      mod             integer not null,
      usn             integer not null,
      type            integer not null,
      queue           integer not null,
      due             integer not null,
      ivl             integer not null,
      factor          integer not null,
      reps            integer not null,
      lapses          integer not null,
      left            integer not null,
      odue            integer not null,
      odid            integer not null,
      flags           integer not null,
      data            text not null
    );
  ",
    "
    CREATE TABLE revlog (
      id              integer primary key,
      cid             integer not null,
      usn             integer not null,
      ease            integer not null,
      ivl             integer not null,
      lastIvl         integer not null,
      factor          integer not null,
      time            integer not null,
      type            integer not null
    );
  ",
    "
    CREATE TABLE graves (
      usn             integer not null,
      oid             integer not null,
      type            integer not null
    );
  ",
    "CREATE INDEX ix_notes_usn ON notes (usn);",
    "CREATE INDEX ix_cards_usn ON cards (usn);",
    "CREATE INDEX ix_revlog_usn ON revlog (usn);",
    "CREATE INDEX ix_cards_nid ON cards (nid);",
    "CREATE INDEX ix_cards_sched ON cards (did, queue, due);",
    "CREATE INDEX ix_revlog_cid ON revlog (cid);",
    "CREATE INDEX ix_notes_csum ON notes (csum);",
];

fn models_json(model_id: i64, deck_id: i64, mod_time: i64) -> String {
    let field = |name: &str, ord: i64| {
        json!({
            "name": name,
            "ord": ord,
            "sticky": false,
            "rtl": false,
            "font": "Arial",
            "size": 20,
            "description": "",
            "plainText": false,
            "collapsed": false,
            "excludeFromSearch": false,
        })
    };
    let value = json!({
        "id": model_id,
        "name": "MingMing Basic",
        "type": 0,
        "mod": mod_time,
        "usn": -1,
        "sortf": 0,
        "did": deck_id,
        "tmpls": [{
            "name": "Card 1",
            "ord": 0,
            "qfmt": "{{Front}}",
            "afmt": "{{FrontSide}}<hr id=\"answer\">{{Back}}",
            "bqfmt": "",
            "bafmt": "",
            "did": null,
            "bfont": "",
            "bsize": 0,
        }],
        "flds": [field("Front", 0), field("Back", 1), field("Tags", 2)],
        "css": ".card {\n  font-family: arial;\n  font-size: 20px;\n  text-align: center;\n  color: black;\n  background-color: white;\n}\nimg {\n  max-width: 100%;\n  height: auto;\n}",
        "latexPre": "\\documentclass[12pt]{article}\n\\special{papersize=3in,5in}\n\\usepackage{amssymb,amsmath}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0in}\n\\begin{document}\n",
        "latexPost": "\\end{document}",
        "latexsvg": false,
        "req": [[0, "any", [0]]],
        "vers": [],
        "tags": [],
    });
    json!({ model_id.to_string(): value }).to_string()
}

fn decks_json(deck_id: i64, deck_name: &str, mod_time: i64) -> String {
    let value = json!({
        "id": deck_id,
        "name": deck_name,
        "mod": mod_time,
        "usn": -1,
        "lrnToday": [0, 0],
        "revToday": [0, 0],
        "newToday": [0, 0],
        "timeToday": [0, 0],
        "collapsed": false,
        "browserCollapsed": false,
        "desc": "",
        "dyn": 0,
        "conf": 1,
        "extendNew": 0,
        "extendRev": 0,
    });
    json!({ deck_id.to_string(): value }).to_string()
}

fn conf_json(model_id: i64) -> String {
    json!({
        "activeDecks": [1],
        "curDeck": 1,
        "newSpread": 0,
        "collapseTime": 1200,
        "timeLim": 0,
        "estTimes": true,
        "dueCounts": true,
        "curModel": model_id,
        "nextPos": 1,
        "sortType": "noteFld",
        "sortBackwards": false,
        "addToCur": true,
    })
    .to_string()
}

fn dconf_json(deck_id: i64, mod_time: i64) -> String {
    let value = json!({
        "id": deck_id,
        "mod": mod_time,
        "name": "Default",
        "usn": -1,
        "maxTaken": 60,
        "autoplay": true,
        "timer": 0,
        "replayq": true,
        "new": {
            "bury": true,
            "delays": [1, 10],
            "initialFactor": 2500,
            "ints": [1, 4, 0],
            "order": 1,
            "perDay": 20,
        },
        "rev": {
            "bury": true,
            "ease4": 1.3,
            "ivlFct": 1,
            "maxIvl": 36500,
            "perDay": 200,
            "hardFactor": 1.2,
        },
        "lapse": {
            "delays": [10],
            "leechAction": 0,
            "leechFails": 8,
            "minInt": 1,
            "mult": 0,
        },
        "dyn": false,
    });
    json!({ deck_id.to_string(): value }).to_string()
}

/// Build the Anki collection and return the bytes of the .apkg.
pub fn build_apkg(deck_name: &str, cards: &[AnkiCard]) -> Result<Vec<u8>, String> {
    // The collection is built on disk and only needed until it is zipped;
    // the guard removes it on every path, including a failed build.
    let temp = TempCollection::new()?;

    let collection = build_collection(temp.path(), deck_name, cards)?;

    let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
    let options = FileOptions::default().compression_method(CompressionMethod::Deflated);
    zip.start_file("collection.anki21", options)
        .map_err(|e| e.to_string())?;
    zip.write_all(&collection).map_err(|e| e.to_string())?;
    zip.start_file("media", options).map_err(|e| e.to_string())?;
    zip.write_all(b"{}").map_err(|e| e.to_string())?;
    let cursor = zip.finish().map_err(|e| e.to_string())?;
    Ok(cursor.into_inner())
}

/// One collection build's temp file, removed on drop.
struct TempCollection {
    path: std::path::PathBuf,
}

static TEMP_SEQ: AtomicU64 = AtomicU64::new(0);

/// Reserve a unique temp collection path.
///
/// The old name was pid + whole seconds: two exports in the same second
/// (a retry, two windows, threads sharing the clock) opened the same
/// SQLite file and corrupted each other. Nanoseconds + pid + a process
/// counter make a collision vanishingly unlikely, and create_new makes
/// the claim atomic - if it still exists, the next sequence value retries.
fn unique_temp_path() -> std::io::Result<std::path::PathBuf> {
    let dir = std::env::temp_dir();
    for _ in 0..100 {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let seq = TEMP_SEQ.fetch_add(1, Ordering::Relaxed);
        let path = dir.join(format!(
            "mingming-anki-{}-{}-{}.anki",
            std::process::id(),
            nanos,
            seq
        ));
        match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&path)
        {
            Ok(_) => return Ok(path),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e),
        }
    }
    Err(std::io::Error::new(
        std::io::ErrorKind::AlreadyExists,
        "could not reserve a temp collection path",
    ))
}

impl TempCollection {
    fn new() -> Result<Self, String> {
        let path = unique_temp_path().map_err(|e| format!("temp collection: {e}"))?;
        Ok(Self { path })
    }

    fn path(&self) -> &std::path::Path {
        &self.path
    }
}

impl Drop for TempCollection {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

fn build_collection(path: &std::path::Path, deck_name: &str, cards: &[AnkiCard]) -> Result<Vec<u8>, String> {
    let conn = Connection::open(path).map_err(|e| format!("open collection: {e}"))?;
    for stmt in SCHEMA {
        conn.execute_batch(stmt).map_err(|e| format!("schema: {e}"))?;
    }

    let mut ids = IdGen::new();
    let deck_id = ids.next();
    let model_id = ids.next();
    let now = epoch_secs();
    let created = now;

    let conf = conf_json(model_id);
    let models = models_json(model_id, deck_id, now);
    let decks = decks_json(deck_id, deck_name, now);
    let dconf = dconf_json(1, now);

    conn.execute(
        "INSERT INTO col VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        rusqlite::params![
            1,
            created,
            1000 * created,
            1000 * created,
            11,
            0,
            0,
            0,
            conf,
            models,
            decks,
            dconf,
            "{}",
        ],
    )
    .map_err(|e| format!("col: {e}"))?;

    let mod_time = epoch_secs();
    let mut due = 0i64;
    for card in cards {
        let note_id = ids.next();
        let card_id = ids.next();
        let guid = random_guid();
        let front = &card.front_html;
        let back = &card.back_html;
        let tags = if card.tags.is_empty() {
            String::new()
        } else {
            format!(" {} ", card.tags.join(" "))
        };
        let fields = format!(
            "{front}{sep}{back}{sep}{tags}",
            sep = FIELD_SEPARATOR
        );
        let sort_field = strip_html(front);
        let checksum = anki_checksum(front);

        conn.execute(
            "INSERT INTO notes VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rusqlite::params![
                note_id,
                guid,
                model_id,
                mod_time,
                -1,
                tags,
                fields,
                sort_field,
                checksum,
                0,
                "",
            ],
        )
        .map_err(|e| format!("note: {e}"))?;

        due += 1;
        conn.execute(
            "INSERT INTO cards VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            rusqlite::params![
                card_id,
                note_id,
                deck_id,
                0,
                mod_time,
                -1,
                0,
                0,
                due,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                "",
            ],
        )
        .map_err(|e| format!("card: {e}"))?;
    }

    conn.close().map_err(|(_, e)| format!("close: {e}"))?;
    std::fs::read(path).map_err(|e| format!("read collection: {e}"))
}

/// The arguments of the export, as one struct.
///
/// A struct parameter is deserialized by serde, so the field names match
/// exactly - a bare parameter is matched by Tauri, which has its own
/// camelCase/snake_case rules. The struct form removes the ambiguity.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportAnkiRequest {
    pub deck_name: String,
    pub cards: Vec<AnkiCard>,
}

/// Export a deck as an Anki .apkg. Returns the file bytes base64 encoded.
#[command]
pub async fn export_anki(req: ExportAnkiRequest) -> Result<String, String> {
    let bytes = tauri::async_runtime::spawn_blocking(move || build_apkg(&req.deck_name, &req.cards))
        .await
        .map_err(|e| format!("export_anki task failed: {e}"))??;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_html_tags_like_the_regex() {
        assert_eq!(strip_html("<p>Hello <b>world</b></p>"), "Hello world");
        assert_eq!(strip_html("no tags"), "no tags");
        // an unterminated "<" is not a tag
        assert_eq!(strip_html("a < b"), "a < b");
        assert_eq!(strip_html("  <i>x</i>  "), "x");
    }

    #[test]
    fn checksum_is_the_java_style_hash() {
        // Reference values from the renderer's se() implementation.
        assert_eq!(anki_checksum("Hello"), 69609650);
        assert_eq!(anki_checksum(""), 0);
        // the tags are removed before hashing
        assert_eq!(anki_checksum("<b>Hello</b>"), anki_checksum("Hello"));
    }

    #[test]
    fn ids_increase_and_are_unique() {
        let mut ids = IdGen::new();
        let a = ids.next();
        let b = ids.next();
        assert!(b > a);
        assert_eq!(b - a, 1);
    }

    #[test]
    fn temp_collection_paths_are_unique_and_created() {
        let mut seen = std::collections::HashSet::new();
        for _ in 0..100 {
            let temp = TempCollection::new().unwrap();
            assert!(temp.path().is_file(), "{}", temp.path().display());
            assert!(
                seen.insert(temp.path().to_path_buf()),
                "duplicate {}",
                temp.path().display()
            );
        }
    }

    #[test]
    fn dropping_the_temp_collection_removes_it() {
        let path = {
            let temp = TempCollection::new().unwrap();
            let path = temp.path().to_path_buf();
            assert!(path.is_file());
            path
        };
        assert!(!path.exists(), "{} survived the drop", path.display());
    }

    #[test]
    fn builds_a_readable_collection() {
        let cards = vec![AnkiCard {
            front_html: "<p>Front</p>".to_string(),
            back_html: "<p>Back</p>".to_string(),
            tags: vec!["tag-a".to_string(), "tag-b".to_string()],
        }];
        let path = std::env::temp_dir().join(format!("mingming-anki-test-{}.anki", std::process::id()));
        let bytes = build_collection(&path, "MingMing - test", &cards).expect("collection");
        let _ = std::fs::remove_file(&path);
        assert!(!bytes.is_empty());

        // The collection must be a real SQLite file with the Anki tables.
        let dir = std::env::temp_dir().join(format!("mingming-anki-check-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let copy = dir.join("collection.anki21");
        std::fs::write(&copy, &bytes).unwrap();
        let conn = Connection::open(&copy).unwrap();
        let notes: i64 = conn
            .query_row("SELECT COUNT(*) FROM notes", [], |r| r.get(0))
            .unwrap();
        let cards_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM cards", [], |r| r.get(0))
            .unwrap();
        assert_eq!(notes, 1);
        assert_eq!(cards_count, 1);
        let flds: String = conn
            .query_row("SELECT flds FROM notes", [], |r| r.get(0))
            .unwrap();
        assert_eq!(flds, "<p>Front</p>\u{1f}<p>Back</p>\u{1f} tag-a tag-b ");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_apkg_is_a_zip_with_the_collection_and_media() {
        let cards = vec![AnkiCard {
            front_html: "F".to_string(),
            back_html: "B".to_string(),
            tags: vec![],
        }];
        let bytes = build_apkg("MingMing - test", &cards).expect("apkg");
        let cursor = Cursor::new(bytes);
        let mut archive = zip::ZipArchive::new(cursor).expect("zip");
        let names: Vec<String> = archive.file_names().map(|n| n.to_string()).collect();
        assert!(names.contains(&"collection.anki21".to_string()));
        assert!(names.contains(&"media".to_string()));
    }
}
