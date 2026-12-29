use serde_json::{json, Value};
use std::{fs, io, path::Path};

fn entries(path: &Path) -> io::Result<Vec<Value>> {
    fs::read_dir(path)?
        .map(|entry| {
            let entry = entry?;
            let kind = entry.file_type()?;
            let name = entry
                .file_name()
                .into_string()
                .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "Invalid filename"))?;
            Ok(json!([name, kind.is_file(), kind.is_dir()]))
        })
        .collect()
}

pub fn respond(line: &str) -> Option<Value> {
    let (id, dir): (u64, String) = serde_json::from_str(line.strip_prefix("FOTORA_READ=")?).ok()?;
    Some(match entries(Path::new(&dir)) {
        Ok(entries) => json!({ "id": id, "entries": entries }),
        Err(error) => json!({ "id": id, "error": error.to_string() }),
    })
}

#[test]
fn missing_is_not_empty() {
    let reply = respond(r#"FOTORA_READ=[7,"missing:/invalid"]"#).unwrap();
    assert_eq!(reply["id"], 7);
    assert!(reply["error"].is_string());
    assert!(reply.get("entries").is_none());
}

#[test]
fn lists_files_and_directories() {
    let rows = entries(Path::new(env!("CARGO_MANIFEST_DIR"))).unwrap();
    assert!(rows.contains(&json!(["src", false, true])));
    assert!(rows.contains(&json!(["Cargo.toml", true, false])));
}
