use super::*;
const LIMIT: u64 = 5_000_000_000;
static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
pub(super) fn handle(c: &Connection, key: &str, method: &str, bytes: Vec<u8>) -> Result<Reply> {
    if key.len() != 64 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid depth key".into());
    }
    let _guard = LOCK.lock().map_err(|_| "cache lock")?;
    let dir = Path::new(c.path().ok_or("Missing database path")?).with_file_name("spatial-v1");
    fs::create_dir_all(&dir)?;
    let path = dir.join(format!("{key}.depth"));
    if method == "GET" {
        if let Ok(file) = fs::File::options().read(true).write(true).open(&path) {
            let _ = file.set_modified(SystemTime::now());
            return Ok(Reply::Bytes(
                fs::read(path)?,
                "application/octet-stream".into(),
            ));
        }
        return Ok(Reply::Json(V::Null, 404));
    }
    if method != "POST" || bytes.len() < 6 {
        return Err("Invalid depth data".into());
    }
    let w = u16::from_le_bytes([bytes[0], bytes[1]]) as usize;
    let h = u16::from_le_bytes([bytes[2], bytes[3]]) as usize;
    if w.max(h) > 2048 || w * h * 2 + 4 != bytes.len() {
        return Err("Invalid depth size".into());
    }
    prune(&dir, LIMIT - bytes.len() as u64)?;
    let tmp = dir.join("pending.tmp");
    fs::write(&tmp, bytes)?;
    fs::rename(tmp, path)?;
    Ok(Reply::Json(json!(true), 200))
}
fn prune(dir: &Path, budget: u64) -> Result<()> {
    let mut files = vec![];
    let mut total = 0;
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.extension().and_then(|s| s.to_str()) != Some("depth") {
            continue;
        }
        let m = path.metadata()?;
        total += m.len();
        files.push((m.modified()?, path, m.len()));
    }
    files.sort_unstable();
    for (_, path, len) in files {
        if total <= budget {
            break;
        }
        fs::remove_file(path)?;
        total -= len;
    }
    Ok(())
}
#[test]
fn cache_limit() -> Result<()> {
    let dir = std::env::temp_dir().join(format!("fotora-depth-test-{}", std::process::id()));
    fs::create_dir(&dir)?;
    fs::write(dir.join("a.depth"), [0; 8])?;
    fs::write(dir.join("b.depth"), [0; 4])?;
    fs::File::options()
        .write(true)
        .open(dir.join("a.depth"))?
        .set_modified(UNIX_EPOCH + std::time::Duration::from_secs(100))?;
    prune(&dir, 4)?;
    assert!(!dir.join("a.depth").exists() && dir.join("b.depth").exists());
    fs::remove_file(dir.join("b.depth"))?;
    fs::remove_dir(dir)?;
    Ok(())
}

pub(super) fn storage(root: &Path, clear: bool) -> Result<(u64, u64, u64, u64)> {
    let _guard = LOCK.lock().map_err(|_| "cache lock")?;
    let dir = root.join("spatial-v1");
    let meta = match fs::symlink_metadata(&dir) {
        Ok(meta) => meta,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((0, 0, 0, 0)),
        Err(e) => return Err(e.into()),
    };
    use std::os::windows::fs::MetadataExt;
    if !meta.is_dir() || meta.file_attributes() & 0x400 != 0 {
        return Err("Invalid spatial cache directory".into());
    }
    let (mut bytes, mut count, mut removed, mut locked) = (0, 0, 0, 0);
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let name = entry.file_name();
        let Some(key) = name.to_str().and_then(|n| n.strip_suffix(".depth")) else {
            continue;
        };
        if key.len() != 64
            || !key.bytes().all(|b| b.is_ascii_hexdigit())
            || !entry.file_type()?.is_file()
        {
            continue;
        }
        let size = entry.metadata()?.len();
        if clear {
            match fs::remove_file(entry.path()) {
                Ok(()) => {
                    removed += 1;
                    continue;
                }
                Err(_) => locked += 1,
            }
        }
        bytes += size;
        count += 1;
    }
    Ok((bytes, count, removed, locked))
}

#[test]
fn spatial_storage_is_scoped() -> Result<()> {
    let root = std::env::temp_dir().join(format!("fotora-space-{}", std::process::id()));
    fs::create_dir(&root)?;
    assert_eq!(storage(&root, false)?, (0, 0, 0, 0));
    let dir = root.join("spatial-v1");
    fs::create_dir(&dir)?;
    fs::write(dir.join(format!("{}.depth", "a".repeat(64))), [0; 16])?;
    fs::write(dir.join("other.depth"), [1; 8])?;
    assert_eq!(storage(&root, false)?, (16, 1, 0, 0));
    assert_eq!(storage(&root, true)?, (0, 0, 1, 0));
    assert_eq!(storage(&root, true)?, (0, 0, 0, 0));
    fs::remove_file(dir.join("other.depth"))?;
    fs::remove_dir(dir)?;
    fs::remove_dir(root)?;
    Ok(())
}
