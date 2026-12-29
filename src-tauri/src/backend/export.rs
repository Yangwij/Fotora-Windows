use super::*;
use clipboard_win::{formats, Clipboard, Setter};
use std::io::Cursor;
use std::sync::atomic::{AtomicI64, Ordering};
static EXPORT: AtomicI64 = AtomicI64::new(0);
struct ExportGuard;
impl Drop for ExportGuard {
    fn drop(&mut self) {
        EXPORT.store(0, Ordering::Release);
    }
}
fn prepared(c: &Connection, id: i64) -> Result<(PathBuf, String, bool)> {
    let (name,video,edited):(String,bool,bool)=c.query_row("SELECT effective_name,kind='video',editRevision IS NOT NULL FROM item_effective WHERE id=? AND ignored_at=0 AND deleted_at IS NULL",[id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?)))?;
    let original = media::preview(c, id, true, true)?;
    let raw = media::raw(&original);
    let file = if raw {
        original
    } else {
        media::preview(c, id, false, !edited)?
    };
    let mut target = PathBuf::from(Path::new(&name).file_name().ok_or("文件名无效")?);
    if raw {
        target.set_extension("dng");
    } else if edited {
        target.set_extension(if video { "mp4" } else { "jpg" });
    }
    Ok((file, target.to_string_lossy().into_owned(), video))
}
fn copy_unique(source: &Path, folder: &Path, name: &str) -> Result<()> {
    let path = folder.join(name);
    let stem = path.file_stem().ok_or("缺少文件名")?.to_string_lossy();
    let ext = path.extension().unwrap_or_default().to_string_lossy();
    let mut input = fs::File::open(source)?;
    for i in 0..10000 {
        let out = if i == 0 {
            path.clone()
        } else {
            folder.join(format!("{stem} ({i}).{ext}"))
        };
        match fs::File::create_new(&out) {
            Ok(mut output) => {
                if let Err(e) = std::io::copy(&mut input, &mut output) {
                    drop(output);
                    let _ = fs::remove_file(out);
                    return Err(e.into());
                }
                return Ok(());
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.into()),
        }
    }
    Err("目标同名文件过多".into())
}
pub(crate) fn run(w: &tauri::WebviewWindow, dir: &Path, action: &str, args: V) -> Result<V> {
    if action == "cancelExport" {
        let id = args.as_str().ok_or("无效的任务")?.parse::<i64>()?;
        return Ok(
            json!({"ok":id>0&&EXPORT.compare_exchange(id,-1,Ordering::AcqRel,Ordering::Acquire).is_ok()}),
        );
    }
    let c = Connection::open(dir.join("data/library-v2.db"))?;
    let mut seen = std::collections::HashSet::new();
    let ids = serde_json::from_value::<Vec<i64>>(args)?
        .into_iter()
        .filter(|id| seen.insert(*id))
        .collect::<Vec<_>>();
    if ids.is_empty() {
        return Err("没有选中项目".into());
    }
    if action == "copyItems" {
        let files = ids
            .iter()
            .map(|id| prepared(&c, *id))
            .collect::<Result<Vec<_>>>()?;
        let bitmap = if files.len() == 1 && !files[0].2 {
            let mut bmp = Cursor::new(vec![]);
            let img = media::preview(&c, ids[0], false, false)?;
            image::open(img)
                .and_then(|img| img.to_rgb8().write_to(&mut bmp, image::ImageFormat::Bmp))
                .ok()
                .map(|_| bmp.into_inner())
        } else {
            None
        };
        let _clipboard = Clipboard::new_attempts(10).map_err(|e| e.to_string())?;
        if let Some(bytes) = bitmap {
            formats::Bitmap
                .write_clipboard(&bytes)
                .map_err(|e| e.to_string())?;
        } else {
            let paths = files
                .iter()
                .map(|f| f.0.to_string_lossy().into_owned())
                .collect::<Vec<_>>();
            formats::FileList
                .write_clipboard(&paths[..])
                .map_err(|e| e.to_string())?;
        }
        return Ok(json!({"ok":true,"count":files.len()}));
    }
    let token = now();
    EXPORT
        .compare_exchange(0, token, Ordering::AcqRel, Ordering::Acquire)
        .map_err(|_| "正在导出")?;
    let _guard = ExportGuard;
    let Some(folder) = rfd::FileDialog::new()
        .set_title("选择导出位置")
        .pick_folder()
    else {
        return Ok(json!({"canceled":true}));
    };
    let total = ids.len();
    let mut skipped = 0;
    let mut failed = vec![];
    let mut count = 0;
    let progress = |phase: &str, n: usize| {
        let data = json!({"phase":phase,"exportId":token.to_string(),"completed":n,"total":total});
        let _ = w.eval(format!(
            "window.dispatchEvent(new CustomEvent('fotora-export',{{detail:{data}}}))"
        ));
    };
    let mut dng = DngWorker::default();
    for (index, id) in ids.into_iter().enumerate() {
        if EXPORT.load(Ordering::Acquire) != token {
            break;
        }
        progress("exporting", index);
        match export_one(&c, id, &folder, &mut dng) {
            Ok(true) => count += 1,
            Ok(false) => skipped += 1,
            Err(e) => failed.push(json!({"id":id,"reason":e.to_string()})),
        }
    }
    progress("finished", count);
    Ok(
        json!({"ok":true,"canceled":EXPORT.load(Ordering::Acquire)!=token,"count":count,"failed":failed,"skipped":skipped}),
    )
}
#[test]
fn export_preserves_existing_files() {
    let dir = std::env::temp_dir().join(format!("fotora-export-{}-{}", std::process::id(), now()));
    fs::create_dir(&dir).unwrap();
    fs::write(dir.join("source.jpg"), b"new").unwrap();
    fs::write(dir.join("photo.jpg"), b"original").unwrap();
    copy_unique(&dir.join("source.jpg"), &dir, "photo.jpg").unwrap();
    assert_eq!(fs::read(dir.join("photo.jpg")).unwrap(), b"original");
    assert_eq!(fs::read(dir.join("photo (1).jpg")).unwrap(), b"new");
    fs::remove_dir_all(dir).unwrap();
}

struct Stage(PathBuf);
impl Drop for Stage {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}
// Keep rawler isolated from the desktop process. One worker belongs to a
// single export operation and exits when the request pipe closes.
#[derive(Default)]
struct DngWorker(Option<std::process::Child>);
impl Drop for DngWorker {
    fn drop(&mut self) {
        if let Some(mut child) = self.0.take() {
            drop(child.stdin.take());
            let _ = child.wait();
        }
    }
}
impl DngWorker {
    fn convert(&mut self, src: &Path, dest: &Path) -> Result<()> {
        use std::{
            io::Write,
            os::windows::process::CommandExt,
            process::{Command, Stdio},
        };
        if self.0.is_none() {
            self.0 = Some(
                Command::new(root().join("vendor/dnglab/fotora-dng.exe"))
                    .creation_flags(0x08000000)
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped())
                    .stderr(Stdio::null())
                    .spawn()?,
            );
        }
        let child = self.0.as_mut().unwrap();
        let input = child.stdin.as_mut().unwrap();
        writeln!(input, "{}", serde_json::to_string(&[src, dest])?)?;
        let mut ack = [0; 3];
        child.stdout.as_mut().unwrap().read_exact(&mut ack)?;
        if ack != *b"OK\n" || dest.metadata()?.len() == 0 {
            return Err("DNG conversion failed".into());
        }
        Ok(())
    }
}

fn export_one(c: &Connection, id: i64, folder: &Path, dng: &mut DngWorker) -> Result<bool> {
    use std::{
        io::Write,
        os::windows::process::CommandExt,
        process::{Command, Stdio},
    };
    let (source, name, video) = prepared(c, id)?;
    let original = media::preview(c, id, true, true)?;
    if source == original
        && folder.join(&name).canonicalize().ok() == Some(original.canonicalize()?)
    {
        return Ok(false);
    }
    let mut args = Vec::<String>::new();
    let raw = media::raw(&source);
    if source != original {
        args.extend([
            "-TagsFromFile".into(),
            original.to_string_lossy().into_owned(),
            "-EXIF:all".into(),
            "-XMP:all".into(),
            "-Orientation#=1".into(),
        ]);
    }
    let mut stmt=c.prepare("SELECT strftime('%Y:%m:%d %H:%M:%S',taken_at_override/1000,'unixepoch','localtime'),gps_lat_override,gps_lon_override,gps_cleared,location_name_override,camera_override FROM item_metadata_overrides WHERE item_id=?")?;
    let mut rows = stmt.query([id])?;
    if let Some(row) = rows.next()? {
        if let Some(t) = row.get::<_, Option<String>>(0)? {
            let keys: &[&str] = if video {
                &[
                    "QuickTime:CreateDate",
                    "QuickTime:ModifyDate",
                    "MediaCreateDate",
                    "TrackCreateDate",
                    "XMP:CreateDate",
                    "XMP:ModifyDate",
                ]
            } else {
                &["DateTimeOriginal", "CreateDate", "ModifyDate"]
            };
            for k in keys {
                args.push(format!("-{k}={t}"))
            }
        }
        if let (Some(lat), Some(lon)) =
            (row.get::<_, Option<f64>>(1)?, row.get::<_, Option<f64>>(2)?)
        {
            args.extend([
                format!("-GPSLatitude={}", lat.abs()),
                format!("-GPSLongitude={}", lon.abs()),
                format!("-GPSLatitudeRef={}", if lat < 0. { "S" } else { "N" }),
                format!("-GPSLongitudeRef={}", if lon < 0. { "W" } else { "E" }),
            ]);
        } else if row.get::<_, bool>(3)? {
            args.extend([
                "-GPS:all=".into(),
                "-XMP:GPSLatitude=".into(),
                "-XMP:GPSLongitude=".into(),
            ]);
        }
        if let Some(loc) = row.get::<_, Option<String>>(4)? {
            args.push(format!("-XMP:Location={}", loc.replace(['\r', '\n'], " ")))
        }
        let camera = match row.get::<_, Option<String>>(5)?.as_deref() {
            Some("sony-a7m4") => Some(("SONY", "ILCE-7M4", "FE 24-105mm F4 G OSS")),
            Some("ricoh-gr-iii") => {
                Some(("RICOH IMAGING COMPANY, LTD.", "RICOH GR III", "18.3mm F2.8"))
            }
            Some("fujifilm-x-t5") => Some(("FUJIFILM", "X-T5", "XF16-80mmF4 R OIS WR")),
            Some("nikon-z5-ii") => {
                Some(("NIKON CORPORATION", "NIKON Z5_2", "NIKKOR Z 24-120mm f/4 S"))
            }
            _ => None,
        };
        if let Some((make, model, lens)) = camera {
            args.extend([
                format!("-EXIF:Make={make}"),
                format!("-EXIF:Model={model}"),
                format!("-EXIF:LensModel={lens}"),
                format!("-XMP-tiff:Make={make}"),
                format!("-XMP-tiff:Model={model}"),
                format!("-XMP-aux:Lens={lens}"),
            ]);
        }
    }
    if raw || !args.is_empty() {
        let ext = Path::new(&name)
            .extension()
            .ok_or("无扩展名")?
            .to_string_lossy();
        let path = folder.join(format!(
            ".fotora-export-{}-{id}-{}.{ext}",
            std::process::id(),
            now()
        ));
        let output = fs::File::create_new(&path)?;
        let tmp = Stage(path);
        if raw {
            drop(output);
            if dng.convert(&source, &tmp.0).is_err() {
                *dng = DngWorker::default();
                let result = Command::new(root().join("vendor/dnglab/dnglab.exe"))
                    .creation_flags(0x08000000)
                    .arg("convert")
                    .arg(&source)
                    .arg(&tmp.0)
                    .arg("-f")
                    .output()?;
                if !result.status.success() || tmp.0.metadata()?.len() == 0 {
                    return Err("RAW 转 DNG 失败".into());
                }
            }
        } else {
            let mut output = output;
            std::io::copy(&mut fs::File::open(&source)?, &mut output)?;
        }
        if !args.is_empty() {
            let mut cmd = Command::new(root().join("vendor/exiftool/exiftool.exe"))
                .creation_flags(0x08000000)
                .args([
                    "-charset",
                    "filename=UTF8",
                    "-overwrite_original",
                    "-@",
                    "-",
                ])
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()?;
            let mut input = cmd.stdin.take().unwrap();
            for arg in args {
                writeln!(input, "{arg}")?;
            }
            writeln!(input, "{}", tmp.0.display())?;
            drop(input);
            let result = cmd.wait_with_output()?;
            if !result.status.success() {
                return Err("无法写入导出副本的元数据".into());
            }
        }
        copy_unique(&tmp.0, folder, &name)?;
    } else {
        copy_unique(&source, folder, &name)?;
    }
    let companion: Option<i64> =
        c.query_row("SELECT live_video_id FROM items WHERE id=?", [id], |r| {
            r.get(0)
        })?;
    if let Some(vid) = companion.filter(|_| !video) {
        export_one(c, vid, folder, dng)?;
    }
    Ok(true)
}
#[test]
fn metadata_copy() {
    let dir = std::env::temp_dir().join(format!("fotora-copy-{}-{}", std::process::id(), now()));
    let out = dir.join("out");
    fs::create_dir_all(&out).unwrap();
    let path = dir.join("照片.jpg");
    image::RgbImage::new(160, 100).save(&path).unwrap();
    let before = fs::read(&path).unwrap();
    let c = Connection::open_in_memory().unwrap();
    c.execute_batch(include_str!("../schema.sql")).unwrap();
    c.execute("INSERT INTO items(id,root_id,album_id,path,name,kind,size,mtime) VALUES(1,1,1,?,'照片.jpg','photo',1,1)",[path.to_str()]).unwrap();
    c.execute_batch("INSERT INTO item_metadata_overrides(item_id,taken_at_override,camera_override,updated_at) VALUES(1,1700000000000,'sony-a7m4',1)").unwrap();
    assert!(export_one(&c, 1, &out, &mut DngWorker::default()).unwrap());
    assert_eq!(before, fs::read(path).unwrap());
    let copy = fs::read(out.join("照片.jpg")).unwrap();
    assert!(copy.windows(8).any(|w| w == b"ILCE-7M4"));
    fs::remove_dir_all(dir).unwrap();
}
