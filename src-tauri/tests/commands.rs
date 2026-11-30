// commands.rs tests — save_pasted_image's processing half
// (ROADMAP §P2c item 10). The contract: jpeg/png re-encode only when the
// long edge exceeds the 1600 cap, the result must be SMALLER than the
// source or the original bytes are kept, and other formats pass through
// unchanged.

use mingming_lib::commands::process_pasted_image_bytes;
use serde_json::Value;
use std::path::Path;

fn out_dir() -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "mingming-pasted-test-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    ));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn image_bytes(width: u32, height: u32, format: image::ImageFormat) -> Vec<u8> {
    let img = image::RgbImage::from_fn(width, height, |x, y| {
        let v = ((x as u32 + y as u32) % 256) as u8;
        image::Rgb([v, v, v])
    });
    let dynamic = image::DynamicImage::ImageRgb8(img);
    let mut cursor = std::io::Cursor::new(Vec::new());
    dynamic.write_to(&mut cursor, format).unwrap();
    cursor.into_inner()
}

fn url_of(result: &Value) -> &str {
    result
        .get("url")
        .and_then(Value::as_str)
        .unwrap_or_default()
}

#[test]
fn oversized_jpeg_is_downscaled_and_smaller() {
    // A flat 3000x2000 JPEG noisy gradients compress enough that a resized
    // re-encode stays below the source size.
    let bytes = image_bytes(3000, 2000, image::ImageFormat::Jpeg);
    let dir = out_dir();
    let result = process_pasted_image_bytes(bytes.clone(), "jpg", Path::new(&dir), "a.jpg").unwrap();
    assert_eq!(result["resized"], Value::from(true));
    let w = result["width"].as_u64().unwrap();
    let h = result["height"].as_u64().unwrap();
    assert!(w.max(h) <= 1600, "long edge must be capped: {}x{}", w, h);
    let size = result["size"].as_u64().unwrap() as usize;
    assert!(size < bytes.len(), "re-encode must be smaller");
    let url = url_of(&result);
    assert_eq!(url, "mingming-local://attachments/a.jpg");
    let stored = std::fs::read(dir.join("a.jpg")).unwrap();
    assert_eq!(stored.len(), size);
}

#[test]
fn small_png_passes_through_unresized() {
    let bytes = image_bytes(100, 100, image::ImageFormat::Png);
    let dir = out_dir();
    let result =
        process_pasted_image_bytes(bytes.clone(), "png", Path::new(&dir), "b.png").unwrap();
    assert_eq!(result["resized"], Value::from(false));
    assert_eq!(result["width"], Value::from(100));
    assert_eq!(
        std::fs::read(dir.join("b.png")).unwrap(),
        bytes,
        "pass-through keeps the original bytes byte-for-byte"
    );
}

#[test]
fn gif_and_undecodable_payloads_stay_unchanged() {
    let dir = out_dir();
    // GIF is written unchanged (animations must survive).
    let bytes = vec![71u8, 73, 70, 56, 57, 97, 0, 1];
    let result =
        process_pasted_image_bytes(bytes.clone(), "gif", Path::new(&dir), "c.gif").unwrap();
    assert_eq!(result["resized"], Value::from(false));
    assert_eq!(
        std::fs::read(dir.join("c.gif")).unwrap(),
        bytes,
        "a non-reencodable format passes through unchanged"
    );
    // A jpeg-sounding extension with undecodable content also passes
    // through — the decoder failure is not an error for the caller.
    let bytes = vec![1u8, 2, 3, 4, 5];
    let result =
        process_pasted_image_bytes(bytes.clone(), "jpg", Path::new(&dir), "d.jpg").unwrap();
    assert_eq!(result["resized"], Value::from(false));
    assert_eq!(std::fs::read(dir.join("d.jpg")).unwrap(), bytes);
}

#[test]
fn empty_payload_is_an_error() {
    let dir = out_dir();
    assert!(process_pasted_image_bytes(Vec::new(), "jpg", Path::new(&dir), "e.jpg").is_err());
}

// --- write_text_file (desktop export save) -------------------------------

#[test]
fn write_text_file_writes_exact_utf8_bytes_and_report_the_size() {
    use mingming_lib::commands::write_text_file_plain;

    let dir = out_dir();
    let path = dir.join("nested").join("backup.json");
    // The save dialog can hand back a path in a directory that does not exist
    // yet, so the command creates it rather than failing the export.
    let text = "{\"note\":\"café — ünïcode ✓\"}\n";
    let result = write_text_file_plain(path.to_str().unwrap(), text).unwrap();

    assert_eq!(std::fs::read(&path).unwrap(), text.as_bytes());
    assert_eq!(
        result["size"],
        Value::from(text.len() as u64),
        "size is the byte length, not the char count"
    );
    assert_eq!(result["path"], Value::from(path.to_string_lossy().to_string()));
}

#[test]
fn write_text_file_reports_an_unwritable_path_instead_of_panicking() {
    use mingming_lib::commands::write_text_file_plain;

    // A directory cannot be overwritten by a file write.
    let dir = out_dir();
    let target = dir.join("a-directory");
    std::fs::create_dir_all(&target).unwrap();
    let error = write_text_file_plain(target.to_str().unwrap(), "x").unwrap_err();
    assert!(error.contains("write "), "unexpected error: {error}");
}

// --- write_base64_file (Anki .apkg save) ---------------------------------

#[test]
fn write_base64_file_decodes_the_deck_and_writes_the_bytes() {
    use base64::Engine;
    use mingming_lib::commands::write_base64_file_plain;

    let dir = out_dir();
    let path = dir.join("deck.apkg");
    // A zip local-header prefix plus bytes no text round trip would keep.
    let payload: Vec<u8> = vec![ 0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0x10, 0x80 ];
    let encoded = base64::engine::general_purpose::STANDARD.encode(&payload);

    let result = write_base64_file_plain(path.to_str().unwrap(), &encoded).unwrap();
    assert_eq!(std::fs::read(&path).unwrap(), payload, "bytes must survive exactly");
    assert_eq!(result["size"], Value::from(payload.len() as u64));
}

#[test]
fn write_base64_file_rejects_a_corrupt_payload_without_writing() {
    use mingming_lib::commands::write_base64_file_plain;

    let dir = out_dir();
    let path = dir.join("broken.apkg");
    let error = write_base64_file_plain(path.to_str().unwrap(), "not base64!!").unwrap_err();
    assert!(error.contains("decode base64"), "unexpected error: {error}");
    assert!(!path.exists(), "a decode failure must not leave a truncated file behind");
}
