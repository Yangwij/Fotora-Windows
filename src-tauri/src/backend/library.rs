#[path = "menu.rs"]
mod menu;
use super::*;
use std::collections::{HashMap, HashSet};
use std::os::windows::{fs::MetadataExt, process::CommandExt};
use std::process::Command;

fn rows(c: &Connection, sql: &str, args: impl rusqlite::Params) -> Result<Vec<V>> {
    let mut stmt = c.prepare_cached(sql)?;
    let names: Vec<_> = stmt.column_names().into_iter().map(String::from).collect();
    let mut result = vec![];
    let mut rs = stmt.query(args)?;
    while let Some(row) = rs.next()? {
        let mut v = json!({});
        for (i, k) in names.iter().enumerate() {
            use rusqlite::types::ValueRef::*;
            v[k] = match row.get_ref(i)? {
                Integer(n) => json!(n),
                Real(n) => json!(n),
                Text(t) => json!(std::str::from_utf8(t)?),
                _ => V::Null,
            };
        }
        result.push(v);
    }
    Ok(result)
}
fn one(c: &Connection, sql: &str, args: impl rusqlite::Params) -> Result<V> {
    rows(c, sql, args)?.pop().ok_or_else(|| "找不到项目".into())
}
fn num(c: &Connection, sql: &str, args: impl rusqlite::Params) -> Result<i64> {
    Ok(c.prepare_cached(sql)?.query_row(args, |r| r.get(0))?)
}
pub(super) fn active(c: &Connection) -> Result<i64> {
    num(c,"SELECT coalesce((select id from roots where id=(select value from meta where key='active_root_id')),min(id),0) from roots",[])
}
pub(super) fn revision(c: &Connection) -> Result<i64> {
    num(
        c,
        "SELECT coalesce((select cast(value as integer) from meta where key='revision'),0)",
        [],
    )
}
pub(super) fn bump(c: &Connection) -> Result<()> {
    c.execute(
        "INSERT INTO meta VALUES('revision','1') ON CONFLICT(key) DO UPDATE SET value=value+1",
        [],
    )?;
    Ok(())
}
pub(super) fn kind(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_lowercase();
    if "jpg jpeg jfif png webp gif bmp avif heic heif tif tiff nef nrw dng cr2 cr3 crw arw srf sr2 raf orf rw2 raw rwl pef srw 3fr fff iiq mos mef x3f kdc dcr mrw erf bay cap dcs ptx".split_whitespace().any(|e|e==ext){Some("photo")}
 else if "mp4 mov m4v avi mkv wmv flv webm 3gp mpg mpeg mts m2ts ts braw crm rmf r3d ari".split_whitespace().any(|e|e==ext){Some("video")}else{None}
}
// Only handle JPEGs whose headers cannot carry any other imported fields.
// Never infer missing metadata on an unknown marker or a truncated segment.
fn plain_jpeg(path: &Path) -> Option<V> {
    use std::io::BufReader;
    let ext = path.extension()?.to_str()?;
    if !["jpg", "jpeg", "jfif"]
        .iter()
        .any(|e| ext.eq_ignore_ascii_case(e))
    {
        return None;
    }
    let mut input = BufReader::new(fs::File::open(path).ok()?);
    let mut soi = [0; 2];
    input.read_exact(&mut soi).ok()?;
    if soi != [255, 216] {
        return None;
    }
    let mut dimensions = None;
    let mut total = 2;
    let mut buf = [0; 4096];
    for _ in 0..64 {
        let mut hdr = [0; 4];
        input.read_exact(&mut hdr).ok()?;
        if hdr[0] != 255 {
            return None;
        }
        let len = usize::from(u16::from_be_bytes([hdr[2], hdr[3]])).checked_sub(2)?;
        total += 4 + len;
        if total > 65536 || hdr[1] == 0xe1 {
            return None;
        }
        let data = buf.get_mut(..len)?;
        input.read_exact(data).ok()?;
        match hdr[1] {
            0xe0 if data.starts_with(b"JFIF\0") && len >= 14 => (),
            0xe2 if data.starts_with(b"ICC_PROFILE\0") => (),
            // One Photoshop IPTC block with only the instructions field.
            0xed if data.starts_with(b"Photoshop 3.0\x008BIM\x04\x04\0\0")
                && len >= 31
                && u32::from_be_bytes(data[22..26].try_into().ok()?) as usize == len - 26
                && data[26..29] == [28, 2, 40]
                && usize::from(u16::from_be_bytes([data[29], data[30]])) + 31 <= len
                && len - 31 - usize::from(u16::from_be_bytes([data[29], data[30]])) <= 1 =>
            {
                ()
            }
            0xdb | 0xc4 | 0xdd if len > 0 => (),
            0xc0 | 0xc2
                if dimensions.is_none()
                    && len >= 9
                    && data[0] == 8
                    && matches!(data[5], 1 | 3)
                    && len == 6 + 3 * usize::from(data[5]) =>
            {
                let h = u16::from_be_bytes([data[1], data[2]]);
                let w = u16::from_be_bytes([data[3], data[4]]);
                if h == 0 || w == 0 {
                    return None;
                }
                dimensions = Some((w, h));
            }
            0xda if len >= 6 && len == 4 + 2 * usize::from(data[0]) => {
                let (w, h) = dimensions?;
                let mut start = [0; 2];
                input.read_exact(&mut start).ok()?;
                return Some(
                    json!({"SourceFile":path.to_str()?.replace('\\',"/"),"ImageWidth":w,"ImageHeight":h}),
                );
            }
            _ => return None,
        }
    }
    None
}

fn read_metadata(batch: &[(i64, PathBuf)], cancelled: impl Fn() -> bool) -> Result<Vec<V>> {
    let mut native = Vec::with_capacity(batch.len());
    let mut other = Vec::new();
    for item in batch {
        if cancelled() {
            return Err("已取消导入".into());
        }
        let row = plain_jpeg(&item.1);
        if row.is_none() {
            other.push(item.clone());
        }
        native.push(row);
    }
    if other.is_empty() {
        return Ok(native.into_iter().flatten().collect());
    }
    let rows = tool_metadata(&other, &cancelled)?;
    if rows.len() != other.len() {
        // The database matches by SourceFile even when a file vanished.
        return Ok(rows
            .into_iter()
            .chain(native.into_iter().flatten())
            .collect());
    }
    let mut rows = rows.into_iter();
    Ok(native
        .into_iter()
        .filter_map(|v| v.or_else(|| rows.next()))
        .collect())
}

fn tool_metadata(batch: &[(i64, PathBuf)], cancelled: impl Fn() -> bool) -> Result<Vec<V>> {
    let args = &[
        "-charset",
        "filename=UTF8",
        "-json",
        "-n",
        "-d",
        "%s",
        "-Error",
        "-FileType",
        "-ImageWidth",
        "-ImageHeight",
        "-Orientation",
        "-Model",
        "-LensModel",
        "-DateTimeOriginal",
        "-CreateDate",
        "-ISO",
        "-FNumber",
        "-ExposureTime",
        "-FocalLength",
        "-GPSLatitude",
        "-GPSLongitude",
        "-Duration",
        "-VideoFrameRate",
        "-CompressorID",
        "-ContentIdentifier",
    ];
    match exif_session::query(args, batch.iter().map(|(_, p)| p.clone()), &cancelled) {
        Ok(rows) if rows.len() == batch.len() => return Ok(rows),
        _ if cancelled() => return Err("已取消导入".into()),
        _ => {} // Retry with the original isolated invocation.
    }
    let mut child = Command::new(root().join("vendor/exiftool/exiftool.exe"))
        .creation_flags(0x08000000)
        .args(args)
        .args(["-@", "-"])
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .spawn()?;
    use std::io::Write;
    let mut input = child.stdin.take().unwrap();
    // Drain stdout while feeding long paths to avoid filling both pipes.
    let output = thread::scope(|scope| -> Result<_> {
        let writer = scope.spawn(move || -> std::io::Result<()> {
            for (_, path) in batch {
                writeln!(input, "{}", path.display())?;
            }
            Ok(())
        });
        let mut stdout = child.stdout.take().unwrap();
        let reader = scope.spawn(move || -> std::io::Result<Vec<u8>> {
            let mut bytes = Vec::new();
            stdout.read_to_end(&mut bytes)?;
            Ok(bytes)
        });
        let start = std::time::Instant::now();
        while child.try_wait()?.is_none() {
            if start.elapsed().as_secs() > 90 || cancelled() {
                let _ = child.kill();
                let _ = child.wait();
                if cancelled() {
                    return Err("已取消导入".into());
                }
                return Err("ExifTool 超时".into());
            }
            thread::sleep(std::time::Duration::from_millis(20));
        }
        let output = reader.join().map_err(|_| "ExifTool 输出失败")??;
        writer.join().map_err(|_| "ExifTool 输入失败")??;
        Ok(output)
    })?;
    let entries: Vec<V> = serde_json::from_slice(&output)?;
    Ok(entries)
}
fn metadata(c: &Connection, files: &[(i64, PathBuf)], job: Option<&jobs::Pending>) -> Result<()> {
    for batch in files.chunks(512) {
        if let Some(j) = job {
            j.check()?;
        }
        let cancel = job.map(|j| &j.cancel);
        let cancelled =
            || cancel.is_some_and(|flag| flag.load(std::sync::atomic::Ordering::Acquire));
        let workers = thread::available_parallelism()
            .map_or(1, usize::from)
            .min(4)
            .min(batch.len().div_ceil(16));
        let entries = thread::scope(|scope| -> Result<Vec<V>> {
            let tasks: Vec<_> = batch
                .chunks(batch.len().div_ceil(workers))
                .map(|part| {
                    scope.spawn(move || read_metadata(part, cancelled).map_err(|e| e.to_string()))
                })
                .collect();
            let mut rows = Vec::with_capacity(batch.len());
            for task in tasks {
                rows.extend(task.join().map_err(|_| "元数据线程失败")??);
            }
            Ok(rows)
        })?;
        if let Some(j) = job {
            j.check()?;
        }
        let ids: HashMap<&Path, i64> = batch.iter().map(|(id, p)| (p.as_path(), *id)).collect();
        let mut update=c.prepare_cached("UPDATE items SET width=?,height=?,orientation=?,camera=?,lens=?,taken_at=coalesce(?,mtime),iso=?,f_number=?,exposure=?,focal=?,gps_lat=?,gps_lon=?,duration=?,fps=?,codec=?,content_id=?,meta_state='done' WHERE id=?")?;
        for item in entries {
            let Some(source) = item["SourceFile"].as_str() else {
                continue;
            };
            let Some(id) = ids.get(Path::new(source)) else {
                continue;
            };
            // ExifTool can identify a mislabeled image as plain text without
            // reporting an Error. Leave it pending so it can be retried.
            if item["Error"].is_string() || item["FileType"] == "TXT" {
                continue;
            }
            let n = |k: &str| item[k].as_f64().or_else(|| item[k].as_str()?.parse().ok());
            let date = n("DateTimeOriginal")
                .or_else(|| n("CreateDate"))
                .map(|v| (v * 1000.) as i64);
            let (mut w, mut h) = (n("ImageWidth"), n("ImageHeight"));
            if n("Orientation").unwrap_or(1.) >= 5. {
                std::mem::swap(&mut w, &mut h)
            }
            update.execute(params![
                w,
                h,
                n("Orientation"),
                item["Model"].as_str(),
                item["LensModel"].as_str(),
                date,
                n("ISO"),
                n("FNumber"),
                n("ExposureTime"),
                n("FocalLength"),
                n("GPSLatitude"),
                n("GPSLongitude"),
                n("Duration"),
                n("VideoFrameRate"),
                item["CompressorID"].as_str(),
                item["ContentIdentifier"].as_str(),
                id
            ])?;
        }
    }
    Ok(())
}
fn walk(
    c: &Connection,
    dir: &Path,
    rid: i64,
    parent: Option<i64>,
    depth: i64,
    changed: &mut Vec<(i64, PathBuf)>,
    job: Option<&jobs::Pending>,
) -> Result<()> {
    let name = dir.file_name().and_then(|s| s.to_str()).unwrap_or("图库");
    let full = dir.to_str().ok_or("路径编码错误")?;
    c.execute("INSERT OR IGNORE INTO albums(root_id,parent_id,path,name,depth,sort_key,source_path,kind) VALUES(?,?,?,?,?,?,?,?)",params![rid,parent,full,name,depth,name,full,if depth==0{"unfiled"}else{"album"}])?;
    let aid = num(
        c,
        "SELECT id FROM albums WHERE path=? AND root_id=?",
        params![full, rid],
    )?;
    c.execute(
        "INSERT OR REPLACE INTO directory_snapshots VALUES(?,?,?,?,?)",
        params![rid, full, "imported", aid, now()],
    )?;
    let entries = fs::read_dir(dir)?;
    let mut entries = entries.peekable();
    while entries.peek().is_some() {
        let mut chunk = entries
            .by_ref()
            .take(512)
            .collect::<std::io::Result<Vec<_>>>()?;
        chunk.sort_by_cached_key(|e| e.file_name());
        for entry in chunk {
            if let Some(j) = job {
                j.check()?;
            }
            let path = entry.path();
            let name = entry
                .file_name()
                .into_string()
                .map_err(|_| "路径编码错误")?;
            if name.starts_with('.')
                || matches!(name.as_str(), "$RECYCLE.BIN" | "System Volume Information")
            {
                continue;
            }
            let m = match entry.metadata() {
                Ok(m) => m,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                Err(e) => return Err(e.into()),
            };
            if m.file_attributes() & 0x400 != 0 {
                continue;
            }
            if m.is_dir() {
                if let Some(data) = c
                    .path()
                    .and_then(|p| Path::new(p).parent())
                    .and_then(Path::parent)
                {
                    if path == data {
                        continue;
                    }
                }
                let child = path.to_str().ok_or("无效路径")?;
                if num(c,"SELECT count(*) FROM roots WHERE id=? AND snapshot_at IS NOT NULL",[rid])?>0 &&
 num(c,"SELECT count(*) FROM directory_snapshots WHERE root_id=? AND path=? AND status='imported'",params![rid,child])?==0{
 c.execute("INSERT OR IGNORE INTO directory_snapshots VALUES(?,?,'pending',NULL,?)",params![rid,child,now()])?;
 continue
 }
                if depth > 0 {
                    c.execute("UPDATE albums SET kind='folder' WHERE id=?", [aid])?;
                }
                walk(
                    c,
                    &path,
                    rid,
                    if depth == 0 { None } else { Some(aid) },
                    depth + 1,
                    changed,
                    job,
                )?;
                continue;
            }
            let Some(k) = kind(&path) else { continue };
            let file = path.to_str().ok_or("路径编码错误")?;
            let modified = m
                .modified()?
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as i64;
            let previous: Option<(i64, i64, i64)> = c
            .query_row(
                "SELECT id,size,CASE WHEN meta_state='pending' THEN -1 ELSE mtime END FROM items WHERE path=?",
                [file],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
            let id = if let Some((id, size, t)) = previous {
                c.execute(
                    "UPDATE items SET ignored_at=0 WHERE id=? AND deleted_at IS NULL",
                    [id],
                )?;
                if size == m.len() as i64 && t == modified {
                    continue;
                }
                c.execute(
                    "UPDATE items SET size=?,mtime=?,meta_state='pending' WHERE id=?",
                    params![m.len(), modified, id],
                )?;
                id
            } else {
                c.execute("INSERT INTO items(root_id,album_id,path,name,kind,size,mtime,added_seq) VALUES(?,?,?,?,?,?,?,(select coalesce(max(id),0)+1 from items))",params![rid,aid,file,name,k,m.len(),modified])?;
                let id = c.last_insert_rowid();
                if depth > 0 {
                    c.execute(
                        "INSERT INTO item_albums VALUES(?,?,?,?)",
                        params![id, aid, id, now()],
                    )?;
                }
                id
            };
            changed.push((id, path));
            if let Some(j) = job.filter(|j| j.provisional.get().is_some()) {
                let n = changed.len();
                if n == 64 || n - j.processed.get() >= 512 {
                    publish(c, changed, j)?;
                }
            }
        }
    }
    Ok(())
}
fn pending(c: &Connection, id: i64) -> Result<bool> {
    Ok(num(
        c,
        "SELECT count(*) FROM roots WHERE id=? AND import_id='native-pending'",
        [id],
    )? > 0)
}
fn remove_root(tx: &Connection, rid: i64) -> Result<()> {
    for table in [
        "item_albums",
        "item_metadata_overrides",
        "item_edits",
        "video_posters",
        "photo_wall_crops",
        "masonry_wall_crops",
        "filmroll_wall_crops",
        "mosaic_wall_crops",
    ] {
        tx.execute(
            &format!("DELETE FROM {table} WHERE item_id IN (SELECT id FROM items WHERE root_id=?)"),
            [rid],
        )?;
    }
    for table in ["items", "albums", "directory_snapshots", "trashed_albums"] {
        tx.execute(&format!("DELETE FROM {table} WHERE root_id=?"), [rid])?;
    }
    tx.execute("DELETE FROM roots WHERE id=?", [rid])?;
    Ok(())
}
pub(super) fn discard_import(c: &mut Connection, id: i64, previous: i64) -> Result<()> {
    let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    if pending(&tx, id)? {
        if active(&tx)? == id {
            tx.execute(
                "INSERT OR REPLACE INTO meta VALUES('active_root_id',?)",
                [previous],
            )?;
        }
        remove_root(&tx, id)?;
        bump(&tx)?;
    }
    tx.commit()?;
    Ok(())
}

// Only new roots can publish before confirmation. Release the writer
// before ExifTool starts, keeping the final transaction for confirmation.
fn publish(c: &Connection, files: &[(i64, PathBuf)], j: &jobs::Pending) -> Result<()> {
    j.check()?;
    bump(c)?;
    c.execute_batch("COMMIT; BEGIN DEFERRED")?;
    j.progress(files.len(), files.last().map_or(0, |f| f.0));
    metadata(c, &files[j.processed.get()..], Some(j))?;
    bump(c)?;
    c.execute_batch("COMMIT; BEGIN DEFERRED")?;
    j.processed.set(files.len());
    j.progress(files.len(), files.last().map_or(0, |f| f.0));
    Ok(())
}
pub(super) fn import(c: &mut Connection, target: &str, job: Option<&jobs::Pending>) -> Result<V> {
    let path = Path::new(target);
    if !path.is_absolute() || !path.is_dir() {
        return Err("目录不存在".into());
    }
    let abs = path.canonicalize()?;
    let location = abs
        .to_str()
        .ok_or("目录编码错误")?
        .strip_prefix(r"\\?\")
        .unwrap_or(target);
    let path = Path::new(location);
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(location);
    let _lock = if job.is_some() {
        let file = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(false)
            .open(Path::new(c.path().ok_or("数据库路径错误")?).with_file_name("import.lock"))?;
        file.try_lock().map_err(|_| "另一个窗口正在导入")?;
        Some(file)
    } else {
        None
    };
    let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let mut existing = None;
    for old in rows(&tx, "SELECT * FROM roots", [])? {
        let a = old["path"].as_str().unwrap().to_lowercase();
        let b = location.to_lowercase();
        if a == b {
            if old["import_id"] == "native-pending" {
                return Err("此图库正在导入".into());
            }
            existing = old["id"].as_i64();
            break;
        }
        if Path::new(&a).starts_with(&b) || Path::new(&b).starts_with(&a) {
            return Err("图库目录重叠".into());
        }
    }
    let previous = active(&tx)?;
    let id = if let Some(id) = existing {
        id
    } else {
        tx.execute(
            "INSERT INTO roots(path,name,added_at) VALUES(?,?,?)",
            params![location, name, now()],
        )?;
        tx.last_insert_rowid()
    };
    if let Some(j) = job {
        if existing.is_none() {
            tx.execute(
                "UPDATE roots SET import_id='native-pending' WHERE id=?",
                [id],
            )?;
            tx.execute(
                "INSERT OR REPLACE INTO meta VALUES('active_root_id',?)",
                [id],
            )?;
            j.provisional.set(Some((id, previous)));
        }
        j.start(id, name, location, existing.is_none())?;
    }
    let prior_max = num(&tx, "SELECT coalesce(max(id),0) FROM items", [])?;
    let mut changed = vec![];
    tx.execute(
        "UPDATE items SET ignored_at=? WHERE root_id=? AND deleted_at IS NULL",
        params![now(), id],
    )?;
    walk(&tx, path, id, None, 0, &mut changed, job)?;
    let progressive = job.filter(|j| j.provisional.get().is_some());
    if let Some(j) = progressive {
        publish(&tx, &changed, j)?;
    } else {
        metadata(&tx, &changed, job)?;
    }
    if let Some(j) = job {
        let mut stats=one(&tx,"SELECT count(CASE WHEN id>? AND kind<>'video' THEN 1 END) photos,count(CASE WHEN id>? AND kind='video' THEN 1 END) videos,count(CASE WHEN id<=? THEN 1 END) existing FROM items WHERE root_id=? AND ignored_at=0 AND deleted_at IS NULL",params![prior_max,prior_max,prior_max,id])?;
        stats["failed"]=json!(rows(&tx,"SELECT id,name FROM items WHERE root_id=? AND ignored_at=0 AND deleted_at IS NULL AND meta_state='pending'",[id])?);
        j.commit(id, changed.len(), stats)?;
    }
    if progressive.is_some() {
        tx.execute("UPDATE roots SET import_id=import_id WHERE id=?", [id])?;
    }
    pair_live(&tx, id)?;
    tx.execute("DELETE FROM meta WHERE key='native_undo'", [])?;
    tx.execute(
        "UPDATE roots SET snapshot_at=?,import_id=NULL WHERE id=?",
        params![now(), id],
    )?;
    if progressive.is_none() {
        tx.execute(
            "INSERT OR REPLACE INTO meta VALUES('active_root_id',?)",
            [id],
        )?;
    }
    bump(&tx)?;
    tx.commit()?;
    Ok(
        json!({"root":one(c,"SELECT * FROM roots WHERE id=?",[id])?,"created":existing.is_none(),"result":{"scanned":changed.len()},"state":state(c)?}),
    )
}
fn scan(c: &Connection, id: i64) -> Result<V> {
    let pending = pending(c, id)?;
    let interrupted = num(
        c,
        "SELECT count(*) FROM roots WHERE id=? AND import_id='native-interrupted'",
        [id],
    )? > 0;
    let count = num(
        c,
        "SELECT count(*) FROM items WHERE root_id=? AND ignored_at=0",
        [id],
    )?;
    Ok(
        json!({"running":false,"rootId":id,"phase":if interrupted{"interrupted"}else{""},"scanned":count,"total":count,"browsable":id>0,"metadataReady":!pending,"metadataRunning":pending,"finishedAt":now()}),
    )
}
fn tree(c: &Connection, id: i64) -> Result<Vec<V>> {
    let mut nodes = rows(c, include_str!("album_tree.sql"), [id])?;
    let mut counts = HashMap::new();
    for node in &nodes {
        if let Some(parent) = node["parentId"].as_i64() {
            *counts.entry(parent).or_insert(0usize) += 1;
        }
    }
    let mut covers = HashMap::<i64, Vec<i64>>::new();
    for node in &mut nodes {
        let aid = node["id"].as_i64().unwrap();
        node["childCount"] = json!(counts.get(&aid).copied().unwrap_or_default());
        let unfiled = node["kind"] == "unfiled";
        let encoded = node.as_object_mut().unwrap().remove("coverList").unwrap();
        let mut ids: Vec<i64> = serde_json::from_str(encoded.as_str().unwrap_or("[]"))?;
        let custom = !ids.is_empty() && node["custom"].as_i64() == ids.first().copied();
        if custom {
            ids.truncate(1)
        }
        node["coverCustom"] = json!(custom);
        node["isUnfiled"] = json!(unfiled);
        node["isRoot"] = json!(unfiled);
        node["coverVersions"] = json!({});
        covers.insert(aid, ids);
    }
    let mut children: HashMap<i64, Vec<i64>> = HashMap::new();
    for node in nodes.iter_mut().rev() {
        let id = node["id"].as_i64().unwrap();
        let mut ids = covers.remove(&id).unwrap_or_default();
        if ids.is_empty() {
            ids = children.remove(&id).unwrap_or_default();
            ids.reverse();
            ids.truncate(4)
        }
        if let Some(parent) = node["parentId"].as_i64() {
            children.entry(parent).or_default().extend(ids.iter().rev())
        }
        node["coverIds"] = json!(ids);
    }
    Ok(nodes)
}
pub(super) fn state(c: &Connection) -> Result<V> {
    let id = active(c)?;
    let nodes = tree(c, id)?;
    // Read all active-library counters in one pass, including trash.
    let (total, fav, trash): (i64, i64, i64) = c.query_row(
        "SELECT count(*) FILTER (WHERE deleted_at IS NULL),
                count(*) FILTER (WHERE deleted_at IS NULL AND favorite_at IS NOT NULL),
                count(*) FILTER (WHERE deleted_at IS NOT NULL)
         FROM items WHERE root_id=? AND ignored_at=0
           AND (deleted_at IS NOT NULL OR (hidden_at IS NULL AND live_photo_id IS NULL))",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    let mut roots = rows(
        c,
        "SELECT id,path,name,added_at addedAt,
         CASE WHEN id=? THEN ? ELSE
           (SELECT count(*) FROM items WHERE root_id=r.id AND deleted_at IS NULL
            AND ignored_at=0 AND live_photo_id IS NULL AND hidden_at IS NULL)
         END itemCount FROM roots r ORDER BY id",
        [id, total],
    )?;
    for r in &mut roots {
        r["available"] = json!(Path::new(r["path"].as_str().unwrap()).is_dir());
        r["albums"] = if r["id"] == id {
            V::Array(
                nodes
                    .iter()
                    .filter(|n| n["parentId"].is_null())
                    .cloned()
                    .collect(),
            )
        } else {
            V::Array(Vec::new())
        };
    }
    let rev = revision(c)?;
    let mut result = json!({
        "activeRootId": (id > 0).then_some(id),
        "favoriteCount": fav, "trashCount": trash,
        "revision": rev, "coverEpoch": rev,
        "folderPrompts": prompts(c,id)?,
        "scan": if id > 0 { scan(c,id)? } else { V::Null }
    });
    result["roots"] = V::Array(roots);
    result["albums"] = V::Array(nodes);
    Ok(result)
}
fn items(c: &Connection, id: i64, cond: &str, limit: i64, offset: i64) -> Result<Vec<V>> {
    let sql = include_str!("../items.sql").replace(
        "AND i.root_id = ?",
        &format!("AND i.root_id = ? AND ({cond})"),
    );
    let sql = if cond.starts_with("i.id>") {
        format!("{} ORDER BY i.id", sql.split_once("ORDER BY").unwrap().0)
    } else {
        sql
    };
    let mut result = rows(
        c,
        &format!("{sql} LIMIT ? OFFSET ?"),
        params![id, limit, offset],
    )?;
    for v in &mut result {
        let ext = Path::new(v["path"].as_str().unwrap())
            .extension()
            .unwrap_or_default()
            .to_string_lossy()
            .to_lowercase();
        v["ext"] = json!(format!(".{ext}"));
        v["original"] = json!(matches!(
            ext.as_str(),
            "jpg" | "jpeg" | "jfif" | "webp" | "gif" | "png" | "bmp" | "avif"
        ));
    }
    Ok(result)
}
fn wall_catalog(c: &Connection, id: i64) -> Result<V> {
    let mut albums = vec![];
    let mut names = HashSet::new();
    for mut a in tree(c, id)? {
        if a["childCount"] != 0 {
            continue;
        }
        let aid = a["id"].as_i64().unwrap();
        let list=rows(c,"SELECT i.id,i.name,i.mtime,i.size,i.editRevision,count(*) over() n FROM item_effective i WHERE i.kind='photo' AND i.deleted_at IS NULL AND i.hidden_at IS NULL AND i.ignored_at=0 AND i.id IN (SELECT item_id FROM item_albums WHERE album_id=?1 UNION ALL SELECT u.id FROM items u WHERE u.album_id=?1 AND EXISTS(SELECT 1 FROM albums WHERE id=?1 AND kind='unfiled') AND NOT EXISTS(SELECT 1 FROM item_albums WHERE item_id=u.id)) ORDER BY i.id=?2 DESC,i.effective_taken_at DESC,i.name LIMIT 1",params![aid,a["custom"].as_i64()])?;
        let Some(v) = list.first() else { continue };
        let mut name = a["name"].as_str().unwrap().to_owned();
        let mut n = 2;
        while !names.insert(name.to_lowercase()) {
            name = format!("{} {n}", a["name"].as_str().unwrap());
            n += 1;
        }
        a["displayName"] = json!(name);
        for (key, col) in [
            ("photoCount", "n"),
            ("coverItemId", "id"),
            ("coverName", "name"),
            ("coverMtime", "mtime"),
            ("coverSize", "size"),
            ("coverEditRevision", "editRevision"),
        ] {
            a[key] = v[col].clone()
        }
        albums.push(a);
    }
    let mut catalog = json!({});
    for (key, wall) in [
        ("photoWall", "photo-wall"),
        ("masonry", "masonry-wall"),
        ("mosaic", "mosaic-wall"),
        ("filmroll", "filmroll-wall"),
    ] {
        for a in &mut albums {
            a["coverCrop"] = walls::crop(c, wall, a["coverItemId"].as_i64().unwrap())?;
        }
        catalog[key] = json!(albums);
    }
    Ok(catalog)
}
fn membership(aid: i64) -> String {
    format!("(i.id IN(SELECT item_id FROM item_albums WHERE album_id={aid}) OR (i.album_id={aid} AND EXISTS(SELECT 1 FROM albums WHERE id={aid} AND kind='unfiled') AND NOT EXISTS(SELECT 1 FROM item_albums WHERE item_id=i.id)))")
}
pub(super) fn handle(c: &mut Connection, p: &[&str], url: &Url, method: &str, b: &V) -> Result<V> {
    let id = active(c)?;
    let number = |key: &str, default: i64| param(url, key).parse::<i64>().unwrap_or(default);
    match (method, p) {
        ("POST", ["menu", "counts"]) => Ok(menu::counts(b)),
        ("POST", ["menu", "sequence"]) => menu::sequence(b),
        ("GET" | "PUT" | "DELETE", ["edit", item]) => edits::edit(c, item.parse()?, method, b),
        ("POST", [wall, "crop"]) if wall.ends_with("-wall") => walls::save(c, wall, b),
        ("POST", ["thumbs", "prefetch"]) => media::prefetch(c, b),
        ("POST", ["covers", "refresh"]) => refresh_covers(c, id, param(url, "force") == "1"),
        ("GET", ["state"]) => state(c),
        ("POST", ["metadata", "retry"]) => {
            let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
            if b["rootId"] != id {
                return Err("请先切换到对应图库".into());
            }
            let mut batch = vec![];
            for entry in b["ids"].as_array().ok_or("缺少项目")? {
                let key = entry.as_i64().ok_or("项目无效")?;
                if let Some(path)=tx.query_row("SELECT path FROM items WHERE id=? AND root_id=? AND meta_state='pending' AND ignored_at=0 AND deleted_at IS NULL",[key,id],|r|r.get::<_,String>(0)).optional()?{batch.push((key,PathBuf::from(path)))}
            }
            metadata(&tx, &batch, None)?;
            pair_live(&tx, id)?;
            let failed=rows(&tx,"SELECT id,name FROM items WHERE root_id=? AND ignored_at=0 AND deleted_at IS NULL AND meta_state='pending'",[id])?;
            bump(&tx)?;
            tx.commit()?;
            Ok(json!({"failed":failed}))
        }
        ("POST", ["roots", "relocate"]) => relocate(c, b),
        ("GET", ["revision"]) => {
            Ok(json!({"rev":revision(c)?,"rootId":(id>0).then_some(id),"scanning":false}))
        }
        ("GET", ["scan"]) => scan(c, number("rootId", id)),
        ("GET", ["library", "batch"]) => {
            let after = number("after", 0).max(0);
            let end = number("end", 0);
            let mut batch = items(c, id, &format!("i.id>{after} AND i.id<={end}"), -1, 0)?;
            let wall = param(url, "wall");
            if !wall.is_empty() {
                walls::attach(c, &wall, &mut batch)?;
            }
            Ok(json!({"items":batch}))
        }
        ("GET", ["library" | "locations" | "favorites", "items"]) => Ok(
            json!({"items":items(c,id,if p[0]=="favorites"{"i.favorite_at IS NOT NULL"}else{"1"},-1,0)?}),
        ),
        ("GET", ["locations", "stream"]) => {
            let after = number("after", 0);
            let limit = number("limit", 250).clamp(1, 500);
            let mut list=items(c,id,&format!("i.id>{after} AND i.effective_gps_lat IS NOT NULL AND i.effective_gps_lon IS NOT NULL"),limit+1,0)?;
            let complete = list.len() <= limit as usize && !pending(c, id)?;
            list.sort_by_key(|i| i["id"].as_i64());
            list.truncate(limit as usize);
            Ok(
                json!({"nextAfter":list.last().and_then(|v|v["id"].as_i64()).unwrap_or(after),"items":list,"complete":complete}),
            )
        }
        ("GET", ["albums", a, "items"]) => {
            let aid = a.parse::<i64>()?;
            let album = one(
                c,
                "SELECT id,name,path FROM albums WHERE id=? AND root_id=?",
                [aid, id],
            )?;
            Ok(
                json!({"album":album,"items":items(c,id,&membership(aid),number("limit",1000).clamp(1,100000),number("offset",0).max(0))?}),
            )
        }
        ("GET", ["albums", a]) => Ok(
            json!({"album":one(c,"SELECT * FROM albums WHERE id=? AND root_id=?",[a.parse::<i64>()?,id])?}),
        ),
        ("GET", ["walls", "albums"]) => wall_catalog(c, id),
        ("GET", [wall, "albums"]) if wall.ends_with("-wall") => Ok(
            json!({"albums":wall_catalog(c,id)?[if *wall=="photo-wall"{"photoWall"}else{wall.trim_end_matches("-wall")}]}),
        ),
        ("GET", [wall, "photos"]) if wall.ends_with("-wall") => {
            let ids = param(url, "albums")
                .split(',')
                .filter_map(|s| s.parse::<i64>().ok())
                .map(membership)
                .collect::<Vec<_>>();
            let cond = if ids.is_empty() {
                "1".to_string()
            } else {
                ids.join(" OR ")
            };
            let mut photos = items(c, id, &format!("i.kind='photo' AND ({cond})"), -1, 0)?;
            walls::attach(c, wall, &mut photos)?;
            Ok(json!({"items":photos}))
        }
        ("POST", ["roots", rid, "folders", action @ ("import" | "dismiss")]) => {
            if rid.parse::<i64>()? != id {
                return Err("图库已切换".into());
            }
            let path = b["path"].as_str().ok_or("缺少文件夹路径")?;
            let tx = c.transaction()?;
            let status = if *action == "import" {
                "imported"
            } else {
                "dismissed"
            };
            if tx.execute("UPDATE directory_snapshots SET status=? WHERE root_id=? AND path=? AND status='pending'",params![status,id,path])?!=1{return Err("没有这个待处理的文件夹".into())}
            if *action == "import" {
                let root: String =
                    tx.query_row("SELECT path FROM roots WHERE id=?", [id], |r| r.get(0))?;
                let folder = Path::new(path);
                let parent = folder.parent().ok_or("无效目录")?;
                if !folder
                    .canonicalize()?
                    .starts_with(Path::new(&root).canonicalize()?)
                {
                    return Err("目录已改变".into());
                }
                let aid = if parent == Path::new(&root) {
                    None
                } else {
                    Some(num(
                        &tx,
                        "SELECT id FROM albums WHERE path=? AND root_id=?",
                        params![parent.to_str(), id],
                    )?)
                };
                let mut changed = vec![];
                tx.execute("UPDATE roots SET snapshot_at=NULL WHERE id=?", [id])?;
                walk(
                    &tx,
                    folder,
                    id,
                    aid,
                    folder.strip_prefix(&root)?.components().count() as i64,
                    &mut changed,
                    None,
                )?;
                metadata(&tx, &changed, None)?;
                pair_live(&tx, id)?;
                tx.execute("UPDATE roots SET snapshot_at=? WHERE id=?", [now(), id])?;
            }
            bump(&tx)?;
            tx.commit()?;
            Ok(json!({"result":{"ok":true},"state":state(c)?}))
        }
        ("POST", ["items", "rename-numbered"]) => {
            let mut result = rename::batch(c, id, b)?;
            result["state"] = state(c)?;
            Ok(result)
        }
        ("POST", ["pick-folder"]) => Ok(json!({"path":rfd::FileDialog::new().pick_folder()})),
        ("POST", ["roots"]) => import(c, b["path"].as_str().ok_or("缺少路径")?, None),
        ("POST", ["roots", a, "activate"]) => {
            let path: String = c.query_row(
                "SELECT path FROM roots WHERE id=?",
                [a.parse::<i64>()?],
                |r| r.get(0),
            )?;
            import(c, &path, None)
        }
        ("GET", ["trash"]) => Ok(
            json!({"items":rows(c,"SELECT *,deleted_at deletedAt,deleted_from deletedFrom FROM items WHERE root_id=? AND ignored_at=0 AND deleted_at IS NOT NULL ORDER BY deleted_at DESC",[id])?,"albums":[]}),
        ),
        ("GET", ["undo"]) => undo_info(c, id),
        ("POST", _) | ("DELETE", _) => mutate(c, id, p, b, method),
        _ => Err(format!("尚未支持 {}", url.path()).into()),
    }
}
fn mutate(c: &mut Connection, id: i64, p: &[&str], b: &V, method: &str) -> Result<V> {
    let tx = c.transaction()?;
    let mut result = json!({"ok":true});
    let mut changes = vec![];
    let stamp = now();
    let mut seen = HashSet::new();
    let ids = b["ids"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(V::as_i64)
        .filter(|id| seen.insert(*id))
        .collect::<Vec<_>>();
    if method == "DELETE" && !matches!(p, ["roots", _]) {
        return Err("无效操作".into());
    }
    if p != ["undo"] {
        tx.execute("DELETE FROM meta WHERE key='native_undo'", [])?;
        if matches!(p, ["albums", _, "remove-items"])
            || matches!(
                p,
                [
                    "items",
                    "trash" | "add-to-album" | "move" | "location" | "restore-location"
                ]
            )
        {
            let mut before = vec![];
            for item in &ids {
                if num(
                    &tx,
                    "SELECT count(*) FROM items WHERE id=? AND root_id=? AND deleted_at IS NULL",
                    [*item, id],
                )? == 0
                {
                    continue;
                }
                let snapshot = match p {
                    ["items", "location" | "restore-location"] => {
                        let loc = rows(&tx, "SELECT gps_lat_override,gps_lon_override,gps_cleared,location_name_override FROM item_metadata_overrides WHERE item_id=?", [*item])?.pop();
                        json!({"id":item,"location":loc})
                    }
                    ["items", "trash"] => json!({"id":item}),
                    _ => {
                        let memberships = rows(&tx, "SELECT * FROM item_albums WHERE item_id=?", [*item])?;
                        json!({"id":item,"memberships":memberships})
                    }
                };
                before.push(snapshot);
            }
            let action = *p.last().unwrap();
            let label = match action {
                "trash" => "删除项目",
                "move" => "移动项目",
                "remove-items" => "移出相簿",
                "add-to-album" => "添加到相簿",
                _ => "调整位置",
            };
            let kind = match action {
                "trash" => "trash-items",
                "move" | "remove-items" => "move-items",
                other => other,
            };
            tx.execute(
                "INSERT INTO meta VALUES('native_undo',?)",
                [json!({"kind":kind,"root":id,"label":label,"before":before}).to_string()],
            )?;
        }
    }
    match p {
        ["undo"] => {
            if b["revision"]
                .as_i64()
                .is_some_and(|v| Some(v) != revision(&tx).ok())
            {
                return Err("图库已更新，撤销已过期".into());
            }
            let op = undo_data(&tx, id)?.ok_or("没有可撤销的操作")?;
            if op["kind"] == "dissolve-album" {
                let album = op["album"].as_i64().ok_or("缺少相簿")?;
                tx.execute(
                    "UPDATE albums SET hidden_at=NULL WHERE id=? AND root_id=?",
                    [album, id],
                )?;
                for d in op["descendants"].as_array().ok_or("无效相簿")? {
                    tx.execute(
                        "UPDATE albums SET parent_id=?,depth=?,sort_order=? WHERE id=?",
                        params![
                            d["parent_id"].as_i64(),
                            d["depth"].as_i64(),
                            d["sort_order"].as_i64(),
                            d["id"].as_i64()
                        ],
                    )?;
                }
                for r in op["members"].as_array().ok_or("无效项目")? {
                    tx.execute(
                        "INSERT OR IGNORE INTO item_albums VALUES(?,?,?,?)",
                        params![
                            r["item_id"].as_i64(),
                            album,
                            r["added_seq"].as_i64(),
                            r["added_at"].as_i64()
                        ],
                    )?;
                }
            }
            for row in op["before"].as_array().ok_or("无效撤销记录")? {
                let item = row["id"].as_i64().ok_or("缺少项目")?;
                match op["kind"].as_str() {
                    Some("trash-items") => {
                        tx.execute(
                            "UPDATE items SET deleted_at=NULL WHERE id=? AND root_id=?",
                            [item, id],
                        )?;
                    }
                    Some("add-to-album" | "move-items") => {
                        tx.execute("DELETE FROM item_albums WHERE item_id=?", [item])?;
                        for r in row["memberships"].as_array().ok_or("缺少相簿记录")? {
                            tx.execute(
                                "INSERT INTO item_albums VALUES(?,?,?,?)",
                                params![
                                    item,
                                    r["album_id"].as_i64(),
                                    r["added_seq"].as_i64(),
                                    r["added_at"].as_i64()
                                ],
                            )?;
                        }
                    }
                    _ => {
                        let loc = &row["location"];
                        if loc.is_null() {
                            tx.execute(
                                "DELETE FROM item_metadata_overrides WHERE item_id=?",
                                [item],
                            )?;
                            continue;
                        }

                        let coordinate = |key: &str| loc[key].as_f64();
                        tx.execute("UPDATE item_metadata_overrides SET gps_lat_override=?,gps_lon_override=?,gps_cleared=?,location_name_override=?,updated_at=? WHERE item_id=?",params![coordinate("gps_lat_override"),coordinate("gps_lon_override"),loc["gps_cleared"].as_i64().unwrap_or(0),loc["location_name_override"].as_str(),stamp,item])?;
                    }
                }
            }
            tx.execute("DELETE FROM meta WHERE key='native_undo'", [])?;
            result = json!({"undone":true,"kind":op["kind"],"label":op["label"],"result":{},"warning":"","canUndo":false});
        }
        ["items", "trash"] | ["trash", "restore" | "delete"] => {
            for item in ids {
                let changed=match p[1]{
         "trash"=>tx.execute("UPDATE items SET deleted_at=? WHERE id=? AND root_id=? AND deleted_at IS NULL AND ignored_at=0",[stamp,item,id])?,
         "restore"=>tx.execute("UPDATE items SET deleted_at=NULL WHERE id=? AND root_id=? AND deleted_at IS NOT NULL AND ignored_at=0",[item,id])?,
         _=>tx.execute("UPDATE items SET ignored_at=? WHERE id=? AND root_id=? AND deleted_at IS NOT NULL AND ignored_at=0",[stamp,item,id])?};
                if changed > 0 {
                    changes.push(item)
                }
            }
            let key = match p[1] {
                "trash" => "trashed",
                "restore" => "restored",
                _ => "deleted",
            };
            result = json!({(key):changes.len(),"ids":changes,"failed":[],"failedAlbums":[],"restoredAlbums":0,"deletedAlbums":0});
        }
        ["albums", a, "trash"] => {
            let aid = a.parse::<i64>()?;
            let album=one(&tx,"SELECT * FROM albums WHERE id=? AND root_id=? AND hidden_at IS NULL AND kind!='unfiled'",[aid,id])?;
            let parent = album["parent_id"].as_i64();
            let members = rows(&tx, "SELECT * FROM item_albums WHERE album_id=?", [aid])?;
            let children = rows(
                &tx,
                "SELECT id FROM albums WHERE parent_id=? ORDER BY sort_order,sort_key",
                [aid],
            )?;
            let descendants=rows(&tx,"WITH RECURSIVE sub(id) AS (SELECT id FROM albums WHERE parent_id=? UNION ALL SELECT a.id FROM albums a JOIN sub s ON a.parent_id=s.id) SELECT id,parent_id,depth,sort_order FROM albums WHERE id IN sub",[aid])?;
            let promoted: Vec<_> = children.iter().map(|r| r["id"].clone()).collect();
            let undo = json!({"root":id,"kind":"dissolve-album","label":format!("解散相簿「{}」",album["name"].as_str().unwrap()),"album":aid,"members":members,"descendants":descendants,"before":[]});
            tx.execute(
                "INSERT OR REPLACE INTO meta VALUES('native_undo',?)",
                [undo.to_string()],
            )?;
            tx.execute("UPDATE albums SET hidden_at=? WHERE id=?", [stamp, aid])?;
            tx.execute("DELETE FROM item_albums WHERE album_id=?", [aid])?;
            for d in descendants {
                tx.execute(
                    "UPDATE albums SET depth=depth-1 WHERE id=?",
                    params![d["id"].as_i64()],
                )?;
            }
            tx.execute(
                "UPDATE albums SET parent_id=? WHERE parent_id=?",
                params![parent, aid],
            )?;
            result["dissolved"] =
                json!({"albumId":aid,"rootId":id,"name":album["name"],"promoted":promoted});
        }
        ["albums", "order"] => {
            let mut seen = HashSet::new();
            for (order, item) in ids.iter().enumerate() {
                if !seen.insert(item)||tx.execute("UPDATE albums SET sort_order=? WHERE id=? AND root_id=? AND hidden_at IS NULL",[order as i64,*item,id])?!=1{return Err("无效的相簿顺序".into())}
            }
            result["ids"] = json!(ids);
        }
        ["items", "date" | "restore-date" | "number-times" | "camera" | "location" | "restore-location"] =>
        {
            let dates = b["dates"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|v| Some((v["id"].as_i64()?, v["takenAt"].as_i64()?)))
                .collect::<HashMap<_, _>>();
            let targets = if p[1] == "number-times" {
                dates.keys().copied().collect()
            } else {
                ids
            };
            for item in targets {
                if num(
                    &tx,
                    "SELECT count(*) FROM items WHERE id=? AND root_id=? AND deleted_at IS NULL",
                    [item, id],
                )? == 0
                {
                    continue;
                }
                tx.prepare_cached("INSERT INTO item_metadata_overrides(item_id,updated_at) VALUES(?,?) ON CONFLICT(item_id) DO UPDATE SET updated_at=excluded.updated_at")?.execute([item,stamp])?;
                match p[1] {
                    "date"=>{
 let timestamp=b["takenAt"].as_i64().ok_or("拍摄时间无效")?;
 tx.prepare_cached("UPDATE item_metadata_overrides SET taken_at_override=? WHERE item_id=?")?.execute([timestamp,item])?;
 }
 "restore-date"=>{
 if tx.prepare_cached("UPDATE item_metadata_overrides SET taken_at_override=NULL WHERE item_id=? AND taken_at_override IS NOT NULL")?.execute([item])?==0{continue}
 }
                    "number-times" => {
                        tx.prepare_cached("UPDATE item_metadata_overrides SET taken_at_override=? WHERE item_id=?")?.execute([dates[&item],item])?;
                    }
                    "camera" => {
                        let camera = match b["deviceId"].as_str() {
                            None | Some("") => None,
                            Some("sony-a7m5") => Some("sony-a7m4"),
                            Some(
                                s
                                @ ("sony-a7m4" | "ricoh-gr-iii" | "fujifilm-x-t5" | "nikon-z5-ii"),
                            ) => Some(s),
                            _ => return Err("不支持此设备".into()),
                        };
                        tx.prepare_cached("UPDATE item_metadata_overrides SET camera_override=? WHERE item_id=?")?.execute(
                            params![camera, item],
                        )?;
                    }
                    _ => {
                        let source = if p[1] == "location" { b } else { &V::Null };
                        let lat = source["lat"].as_f64();
                        let lon = source["lon"].as_f64();
                        if lat.is_some() != lon.is_some()
                            || lat.unwrap_or(0.).abs() > 90.
                            || lon.unwrap_or(0.).abs() > 180.
                        {
                            return Err("坐标超出范围".into());
                        }
                        let name = source["locationName"]
                            .as_str()
                            .map(str::trim)
                            .filter(|s| !s.is_empty());
                        tx.prepare_cached("UPDATE item_metadata_overrides SET gps_lat_override=?,gps_lon_override=?,gps_cleared=?,location_name_override=? WHERE item_id=?")?.execute(params![lat,lon,lat.is_none()&&name.is_some(),name,item])?;
                    }
                }
                changes.push(item);
            }
            if changes.is_empty() {
                return Err("没有可修改的项目".into());
            }
            result = json!({"ids":changes,"changed":changes.len(),"failed":[],"scope":"album"});
            if p[1] == "date" {
                result["takenAt"] = b["takenAt"].clone();
            }
        }
        ["roots", r] if method == "DELETE" => {
            let rid = r.parse::<i64>()?;
            if pending(&tx, rid)? {
                return Err("请先完成或取消导入".into());
            }
            remove_root(&tx, rid)?;
        }
        ["roots" | "albums", a, "create"] => {
            let aid = a.parse::<i64>()?;
            let name = b["name"].as_str().unwrap_or("").trim();
            if name.is_empty() {
                return Err("名称不能为空".into());
            }
            let (parent, depth) = if p[0] == "roots" && aid == id {
                (None, 1)
            } else if p[0] == "albums" {
                let d = num(
                    &tx,
                    "SELECT depth FROM albums WHERE id=? AND root_id=? AND kind='folder'",
                    [aid, id],
                )?;
                (Some(aid), d + 1)
            } else {
                return Err("找不到图库".into());
            };
            let kind = if b["kind"] == "folder" {
                "folder"
            } else {
                "album"
            };
            let path = format!(
                "virtual://{id}/{stamp}/{}",
                num(&tx, "SELECT coalesce(max(id),0)+1 FROM albums", [])?
            );
            tx.prepare_cached("INSERT INTO albums(root_id,parent_id,name,depth,kind,path,sort_key) VALUES(?,?,?,?,?,?,?)")?.execute(params![id,parent,name,depth,kind,path,name])?;
            result["album"] = json!({"id":tx.last_insert_rowid(),"name":name,"path":path});
            result["folder"] = json!(path);
        }
        ["albums", a, "rename"] => {
            let aid = a.parse::<i64>()?;
            let name = b["name"].as_str().unwrap_or("").trim();
            if name.is_empty() {
                return Err("名称不能为空".into());
            }
            tx.prepare_cached("UPDATE albums SET name=?,sort_key=? WHERE root_id=? AND id=?")?.execute(
                params![name, name, id, aid],
            )?;
            result["album"] = one(
                &tx,
                "SELECT id,name,path FROM albums WHERE id=? AND root_id=?",
                [aid, id],
            )?;
        }
        ["albums", a, "cover"] => {
            let aid = a.parse::<i64>()?;
            let item = b["itemId"].as_i64().ok_or("缺少项目")?;
            if tx.prepare_cached("UPDATE albums SET cover_item_id=? WHERE id=? AND root_id=? AND EXISTS(SELECT 1 FROM item_albums WHERE album_id=? AND item_id=?)")?.execute([item,aid,id,aid,item])?==0{return Err("项目不属于此相簿".into())}
            result["result"] = json!({"itemId":item});
        }

        ["items", "favorite" | "rating" | "move" | "add-to-album"]
        | ["albums", _, "remove-items"] => {
            let rating = b["rating"].as_i64().unwrap_or(0).clamp(0, 5);
            let fav = b["favorite"] != false;
            for item in ids {
                if num(
                    &tx,
                    "SELECT count(*) FROM items WHERE id=? AND root_id=? AND deleted_at IS NULL",
                    [item, id],
                )? == 0
                {
                    continue;
                }
                let n=match p{
 ["items","rating"]=>tx.prepare_cached("UPDATE items SET rating=? WHERE id=? AND rating<>?")?.execute([rating,item,rating])?,
 ["items","favorite"]=>tx.prepare_cached("UPDATE items SET favorite_at=? WHERE id=? AND (favorite_at IS NOT NULL)<>?")?.execute(params![fav.then_some(stamp),item,fav])?,
 ["albums",a,"remove-items"]=>tx.prepare_cached("DELETE FROM item_albums WHERE album_id=? AND item_id=?")?.execute([a.parse::<i64>()?,item])?,
 _=>{
 let aid=b["albumId"].as_i64().ok_or("缺少相簿")?;
 if result["album"].is_null() {
     result["album"]=one(&tx,"SELECT id,name FROM albums WHERE id=? AND root_id=? AND kind='album'",[aid,id])?;
 }
 let mut removed=0; if p[1]=="move"{
 let source=b["sourceAlbumId"].as_i64().ok_or("缺少来源相簿")?;
 if source==aid{continue}
 removed=tx.prepare_cached("DELETE FROM item_albums WHERE item_id=? AND album_id=?")?.execute([item,source])?;
 }
 removed+tx.prepare_cached("INSERT OR IGNORE INTO item_albums VALUES(?,?,?,?)")?.execute([item,aid,stamp,stamp])?
 }};
                if n > 0 {
                    changes.push(item)
                }
            }
            result["ids"] = json!(changes);
            result["changed"] = json!(changes.len());
            if p[1] == "rating" {
                result["rating"] = json!(rating)
            }
            if p[1] == "favorite" {
                result["favorite"] = json!(fav)
            }
            let key = if p[0] == "albums" {
                "removed"
            } else if p[1] == "move" {
                "moved"
            } else {
                "added"
            };
            result["result"] = json!({(key):changes.len(),"items":changes.iter().map(|id|json!({"id":id})).collect::<Vec<_>>()});
        }
        _ => return Err(format!("尚未支持 {}", p.join("/")).into()),
    }
    bump(&tx)?;
    result["operationRevision"] = json!(revision(&tx)?);
    tx.commit()?;
    result["state"] = state(c)?;
    Ok(result)
}

fn undo_data(c: &Connection, id: i64) -> Result<Option<V>> {
    let s: Option<String> = c
        .query_row("SELECT value FROM meta WHERE key='native_undo'", [], |r| {
            r.get(0)
        })
        .optional()?;
    Ok(s.and_then(|s| serde_json::from_str::<V>(&s).ok())
        .filter(|op| op["root"] == id))
}
fn undo_info(c: &Connection, id: i64) -> Result<V> {
    let data = undo_data(c, id)?;
    Ok(
        json!({"count":usize::from(data.is_some()),"label":data.and_then(|v|v["label"].as_str().map(String::from)).unwrap_or_default()}),
    )
}

fn prompts(c: &Connection, id: i64) -> Result<Vec<V>> {
    let mut list=rows(c,"SELECT root_id rootId,path FROM directory_snapshots WHERE root_id=? AND status='pending' ORDER BY path",[id])?;
    list.retain_mut(|v| {
        let p = PathBuf::from(v["path"].as_str().unwrap());
        v["name"] = json!(p.file_name().unwrap_or_default().to_string_lossy());
        p.is_dir()
    });
    Ok(list)
}
pub(super) fn watch(path: PathBuf, stop: Arc<std::sync::atomic::AtomicBool>) {
    use notify::{RecursiveMode, Watcher};
    use std::time::{Duration, Instant};
    let Ok(mut c) = Connection::open(&path) else {
        return;
    };
    let (send, rx) = std::sync::mpsc::sync_channel(1);
    let data = path.parent().unwrap().parent().unwrap().to_owned();
    let Ok(mut watcher) =
        notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
            if let Ok(event) = event {
                if !event.kind.is_access() && event.paths.iter().any(|p| !p.starts_with(&data)) {
                    let _ = send.try_send(());
                }
            }
        })
    else {
        return;
    };
    let mut watched = None::<PathBuf>;
    let mut dirty = None;
    while !stop.load(std::sync::atomic::Ordering::Acquire) {
        if rx.recv_timeout(Duration::from_millis(300)).is_ok() {
            dirty = Some(Instant::now());
        }
        let Ok(id) = active(&c) else { continue };
        let current = c
            .query_row(
                "SELECT path FROM roots WHERE id=? AND import_id IS NULL",
                [id],
                |r| r.get::<_, String>(0),
            )
            .ok()
            .map(PathBuf::from);
        if current != watched {
            if let Some(old) = watched.take() {
                let _ = watcher.unwatch(&old);
            }
            if let Some(target) = current {
                if watcher.watch(&target, RecursiveMode::Recursive).is_ok() {
                    watched = Some(target);
                }
            }
            dirty = None;
        }
        if dirty.is_some_and(|t: Instant| t.elapsed() > Duration::from_millis(600)) {
            if let Some(target) = &watched {
                if rescan(&mut c, id, target).is_err() {
                    dirty = Some(Instant::now());
                    continue;
                }
            }
            dirty = None;
        }
    }
}

fn pair_live(c: &Connection, rid: i64) -> Result<()> {
    let all=rows(c,"SELECT id,kind,content_id,path,duration,taken_at FROM items WHERE root_id=? AND deleted_at IS NULL AND ignored_at=0 ORDER BY id",[rid])?;
    let mut content: HashMap<String, Vec<&V>> = HashMap::new();
    let mut stems: HashMap<String, Vec<&V>> = HashMap::new();
    let stem = |row: &V| {
        Path::new(row["path"].as_str().unwrap())
            .with_extension("")
            .to_string_lossy()
            .to_lowercase()
    };
    let key = |row: &V| {
        row["content_id"]
            .as_str()
            .unwrap_or("")
            .trim()
            .to_lowercase()
    };
    for v in all.iter().filter(|e| e["kind"] == "video") {
        if !key(v).is_empty() {
            content.entry(key(v)).or_default().push(v);
        }
        stems.entry(stem(v)).or_default().push(v);
    }
    c.execute("UPDATE items SET live_video_id=NULL,live_photo_id=NULL WHERE root_id=? AND deleted_at IS NULL",[rid])?;
    let mut used = HashSet::new();
    for photo in all.iter().filter(|e| e["kind"] == "photo") {
        let k = key(photo);
        let matched = content.get(&k);
        let Some(candidates) = matched.or_else(|| stems.get(&stem(photo))) else {
            continue;
        };
        let time = photo["taken_at"].as_i64().unwrap_or(0);
        let video = candidates
            .iter()
            .filter(|v| {
                let t = v["taken_at"].as_i64().unwrap_or(0);
                let valid = if !k.is_empty() && !key(v).is_empty() {
                    key(v) == k
                } else {
                    v["duration"].as_f64().unwrap_or(0.) <= 10.
                        && (t == 0 || time == 0 || time.abs_diff(t) <= 30000)
                };
                valid && !used.contains(&v["id"].as_i64().unwrap())
            })
            .min_by_key(|v| time.abs_diff(v["taken_at"].as_i64().unwrap_or(0)));
        if let Some(v) = video {
            let (pid, vid) = (photo["id"].as_i64().unwrap(), v["id"].as_i64().unwrap());
            used.insert(vid);
            c.execute("UPDATE items SET live_video_id=? WHERE id=?", [vid, pid])?;
            c.execute("UPDATE items SET live_photo_id=? WHERE id=?", [pid, vid])?;
        }
    }
    Ok(())
}

fn rescan(c: &mut Connection, id: i64, target: &Path) -> Result<bool> {
    let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let path: String = tx.query_row("SELECT path FROM roots WHERE id=?", [id], |r| r.get(0))?;
    if Path::new(&path) != target {
        return Err("图库已切换".into());
    }
    let snapshot = || -> Result<(i64, i64)> {
        Ok((num(&tx,"SELECT count(*) FROM items WHERE root_id=? AND deleted_at IS NULL AND ignored_at=0",[id])?,num(&tx,"SELECT count(*) FROM directory_snapshots WHERE root_id=? AND status='pending'",[id])?))
    };
    let before = snapshot()?;
    let stamp = now();
    tx.execute(
        "UPDATE items SET ignored_at=? WHERE root_id=? AND deleted_at IS NULL AND ignored_at=0",
        [stamp, id],
    )?;
    let mut changed = vec![];
    walk(&tx, target, id, None, 0, &mut changed, None)?;
    let removed = num(
        &tx,
        "SELECT count(*) FROM items WHERE root_id=? AND ignored_at=? AND deleted_at IS NULL",
        [id, stamp],
    )?;
    if changed.is_empty() && removed == 0 && before == snapshot()? {
        return Ok(false);
    }
    metadata(&tx, &changed, None)?;
    pair_live(&tx, id)?;
    bump(&tx)?;
    tx.commit()?;
    Ok(true)
}
fn refresh_covers(c: &mut Connection, id: i64, force: bool) -> Result<V> {
    let mut changed = false;
    let mut scans = vec![];
    let mut failures = vec![];
    for r in rows(c, "SELECT id,path FROM roots WHERE import_id IS NULL", [])? {
        let rid = r["id"].as_i64().unwrap();
        match rescan(c, rid, Path::new(r["path"].as_str().unwrap())) {
            Ok(updated) => {
                changed |= rid == id && updated;
                scans.push(json!({"rootId":rid,"changed":updated}));
            }
            Err(e) => failures.push(json!({"rootId":rid,"path":r["path"],"error":e.to_string()})),
        }
    }
    let mut ids = HashSet::new();
    let mut warmed = 0;
    let mut cleared = 0;
    if changed || force {
        for album in tree(c, id)? {
            ids.extend(
                album["coverIds"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(V::as_i64),
            );
        }
        for item in &ids {
            for size in [200, 400] {
                if let Ok(removed) = media::refresh_thumb(c, *item, size) {
                    warmed += 1;
                    cleared += usize::from(removed);
                }
            }
        }
        if !changed {
            bump(c)?;
        }
    }
    Ok(
        json!({"changed":changed||force,"scans":scans,"failures":failures,"covers":ids.len(),"cleared":cleared,"warmed":warmed,"state":state(c)?}),
    )
}

// Relink a moved folder without changing file contents or album identifiers.
fn relocate(c: &mut Connection, b: &V) -> Result<V> {
    let id = b["id"].as_i64().ok_or("缺少图库")?;
    let dest = Path::new(b["path"].as_str().ok_or("缺少目录")?).canonicalize()?;
    let raw = dest.to_str().ok_or("无效目录")?;
    let new = raw.strip_prefix(r"\\?\").unwrap_or(raw);
    if !Path::new(new).is_absolute() || !dest.is_dir() {
        return Err("目录不可用".into());
    }
    let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let old: String = tx.query_row(
        "SELECT path FROM roots WHERE id=? AND coalesce(import_id,'')!='native-pending'",
        [id],
        |r| r.get(0),
    )?;
    if Path::new(&old).is_dir() || b["old"] != old {
        return Err("原目录状态已变化，请重新检测".into());
    }
    for other in rows(&tx, "SELECT path FROM roots WHERE id<>?", [id])? {
        let a = other["path"].as_str().unwrap().to_lowercase();
        let d = new.to_lowercase();
        if Path::new(&a).starts_with(&d) || Path::new(&d).starts_with(&a) {
            return Err("图库目录重叠".into());
        }
    }
    let sample=rows(&tx,"SELECT path,size FROM items WHERE root_id=? AND deleted_at IS NULL AND ignored_at=0 LIMIT 24",[id])?;
    if !sample.is_empty()
        && !sample.iter().any(|v| {
            let Some(rel) = Path::new(v["path"].as_str().unwrap())
                .strip_prefix(&old)
                .ok()
            else {
                return false;
            };
            dest.join(rel)
                .metadata()
                .is_ok_and(|m| m.is_file() && Some(m.len()) == v["size"].as_u64())
        })
    {
        return Err("未找到匹配的原文件，请选择原图库对应的目录".into());
    }
    for (table, col) in [
        ("items", "path"),
        ("albums", "path"),
        ("albums", "source_path"),
        ("directory_snapshots", "path"),
        ("trashed_albums", "original_path"),
        ("trashed_albums", "trash_path"),
    ] {
        let sql = format!(
            r"UPDATE {table} SET {col}=?1||substr({col},length(?2)+1) WHERE root_id=?3 AND ({col}=?2 OR substr({col},1,length(?2)+1)=?2||'\')"
        );
        tx.execute(&sql, params![new, old, id])?;
    }
    tx.execute("UPDATE roots SET path=? WHERE id=?", params![new, id])?;
    tx.execute("DELETE FROM meta WHERE key='native_undo'", [])?;
    bump(&tx)?;
    tx.commit()?;
    state(c)
}

#[test]
fn selection_batch_actions() -> Result<()> {
    let mut c = Connection::open_in_memory()?;
    c.execute_batch(include_str!("../schema.sql"))?;
    c.execute_batch("INSERT INTO roots(id,path,name,added_at) VALUES(1,'.','test',1);
        INSERT INTO albums(id,root_id,path,name,depth,sort_key,kind) VALUES(2,1,'a','a',0,'a','album');
        INSERT INTO items(id,root_id,album_id,path,name,kind,size,mtime)
        VALUES(1,1,1,'1.jpg','1.jpg','photo',1,1),(2,1,1,'2.jpg','2.jpg','photo',1,1),
        (3,2,1,'3.jpg','3.jpg','photo',1,1),(4,1,1,'4.jpg','4.jpg','photo',1,1);
        UPDATE items SET deleted_at=1 WHERE id=4;")?;
    let apply = |db: &mut Connection, action: &str, mut b: V| {
        b["ids"] = json!([1,2,1,3,4,999]);
        mutate(db, 1, &["items",action], &b, "POST")
    };
    let album = apply(&mut c,"add-to-album",json!({"albumId":2}))?;
    assert_eq!(album["changed"],2);
    mutate(&mut c,1,&["undo"],&json!({}),"POST")?;
    assert_eq!(num(&c,"SELECT count(*) FROM item_albums",[])?,0);
    for (favorite,n) in [(true,2),(true,0),(false,2)] {
        assert_eq!(apply(&mut c,"favorite",json!({"favorite":favorite}))?["changed"],n);
    }
    assert_eq!(apply(&mut c,"date",json!({"takenAt":1700000000000_i64}))?["changed"],2);
    assert!(apply(&mut c,"location",json!({"lat":91,"lon":1})).is_err());
    apply(&mut c,"location",json!({"lat":30.5,"lon":120.25}))?;
    assert_eq!(num(&c,"SELECT count(*) FROM item_metadata_overrides WHERE gps_lat_override=30.5 AND gps_lon_override=120.25",[])?,2);
    mutate(&mut c,1,&["undo"],&json!({}),"POST")?;
    assert!(apply(&mut c,"camera",json!({"deviceId":"unknown"})).is_err());
    apply(&mut c,"camera",json!({"deviceId":"sony-a7m4"}))?;
    assert_eq!(num(&c,"SELECT count(*) FROM item_metadata_overrides WHERE gps_lat_override IS NULL AND gps_lon_override IS NULL AND taken_at_override=1700000000000 AND camera_override='sony-a7m4'",[])?,2);
    Ok(())
}
