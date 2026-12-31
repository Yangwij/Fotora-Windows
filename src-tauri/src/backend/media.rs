mod png_stream;
use super::*;
use image::{imageops::FilterType, DynamicImage};
use std::{os::windows::process::CommandExt, process::Command};
// The Rust test harness cannot parse --photo-worker. Integration runs can
// supply the matching application binary built with the same profile.
fn worker_executable() -> std::io::Result<PathBuf> {
    #[cfg(test)]
    if let Some(path) = std::env::var_os("FOTORA_TEST_WORKER") {
        return Ok(PathBuf::from(path));
    }
    std::env::current_exe()
}

// Wake as soon as FFmpeg or the isolated decoder finishes. The caller
// still checks cancellation and deadlines at the previous maximum interval.
fn wait_for_media(child: &std::process::Child, interval_ms: u32) {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::{
        Foundation::{HANDLE, WAIT_FAILED},
        System::Threading::WaitForSingleObject,
    };
    // The borrowed Child keeps the process handle valid for this wait.
    let result = unsafe { WaitForSingleObject(HANDLE(child.as_raw_handle()), interval_ms) };
    if result == WAIT_FAILED {
        thread::sleep(std::time::Duration::from_millis(u64::from(interval_ms)));
    }
}

fn capture(mut child: std::process::Child) -> Result<Vec<u8>> {
    let mut pipe = child.stdout.take().ok_or("媒体工具没有输出管道")?;
    let reader = thread::spawn(move || -> std::io::Result<Vec<u8>> {
        let mut buf = Vec::new();
        pipe.read_to_end(&mut buf)?;
        Ok(buf)
    });
    let started = std::time::Instant::now();
    while child.try_wait()?.is_none() {
        if started.elapsed().as_secs() > 90 {
            let _ = child.kill();
            let _ = child.wait();
            let _ = reader.join();
            return Err("媒体读取超时".into());
        }
        wait_for_media(&child, 25);
    }
    Ok(reader.join().map_err(|_| "媒体读取失败")??)
}
fn file(c: &Connection, id: i64) -> Result<PathBuf> {
    let path: String = c.query_row(
        "SELECT path FROM items WHERE id=? AND ignored_at=0",
        [id],
        |r| r.get(0),
    )?;
    Ok(PathBuf::from(path))
}
fn cache(c: &Connection, id: i64, variant: &str) -> Result<PathBuf> {
    Ok(cache_key(c, id, variant.starts_with("thumb-"))?.variant(variant))
}

// All sizes generated from the same decode share one metadata snapshot.
struct CacheKey(PathBuf, String);
impl CacheKey {
    fn variant(&self, suffix: &str) -> PathBuf {
        self.0.join(format!("{}-{suffix}", self.1))
    }
}

fn cache_key(c: &Connection, id: i64, thumb: bool) -> Result<CacheKey> {
    let (mtime,size,edit,poster,orientation,path):(i64,i64,i64,i64,i64,String)=c.query_row("SELECT mtime,size,coalesce(editRevision,0),coalesce(videoPosterRevision,0),coalesce(orientation,1),path FROM item_effective WHERE id=?",[id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?,r.get(5)?)))?;
    let dir = Path::new(c.path().ok_or("缺少数据库路径")?)
        .parent()
        .unwrap()
        .join(if thumb { "thumbs-v2" } else { "media" });
    fs::create_dir_all(&dir)?;
    use std::hash::{Hash, Hasher};
    let mut hash = std::hash::DefaultHasher::new();
    path.hash(&mut hash);
    Ok(CacheKey(
        dir,
        format!(
            "{id}-{mtime}-{size}-{edit}-{poster}-{orientation}-{:x}",
            hash.finish()
        ),
    ))
}
fn render(c: &Connection, id: i64, video: bool, source: bool, frame: bool) -> Result<PathBuf> {
    render_until(c, id, video, source, frame, false, &|| false)
}
fn render_until(
    c: &Connection,
    id: i64,
    video: bool,
    source: bool,
    frame: bool,
    small: bool,
    cancel: &dyn Fn() -> bool,
) -> Result<PathBuf> {
    let out = cache(
        c,
        id,
        if video {
            "video.mp4"
        } else if source {
            "source.jpg"
        } else if small {
            "thumb-poster-400.jpg"
        } else if frame {
            "poster.jpg"
        } else {
            "view.jpg"
        },
    )?;
    if out.is_file() {
        return Ok(out);
    }
    let path = file(c, id)?;
    let path = if tiff(&path) {
        tiff_preview(c, id, &path)?
    } else if raw(&path) {
        raw_preview(c, id, &path)?
    } else {
        path
    };
    let mut cmd = Command::new(root().join(FFMPEG));
    cmd.creation_flags(0x08000000)
        .args(["-y", "-nostdin", "-loglevel", "error"]);
    let mut recipe = edits::load(c, id)?.0;
    if frame {
        let poster: Option<(f64, String)> = c
            .query_row(
                "SELECT frame_time,recipe_json FROM video_posters WHERE item_id=?",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        if let Some((t, s)) = poster {
            cmd.arg("-ss").arg(t.to_string());
            recipe = serde_json::from_str(&s)?;
        }
    }
    if small {
        cmd.args(["-threads", "2"]);
    }
    cmd.arg("-i").arg(&path);
    let mut filters = if source {
        String::new()
    } else {
        edits::filters(&recipe)
    };
    if video {
        if !filters.is_empty() {
            filters.push(',')
        }
        filters.push_str("scale=trunc(iw/2)*2:trunc(ih/2)*2");
        cmd.args([
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-movflags",
            "+faststart",
        ]);
    } else {
        if small {
            if !filters.is_empty() {
                filters.push(',');
            }
            filters.push_str("scale=w='min(400,iw)':h='min(400,ih)':force_original_aspect_ratio=decrease:flags=area");
        }
        if !source && !frame && !filters.is_empty() {
            filters.push_str(",scale=2560:2560:force_original_aspect_ratio=decrease:flags=lanczos");
        }
        cmd.args(["-frames:v", "1", "-q:v", "2"]);
    }
    if !filters.is_empty() {
        cmd.arg("-vf").arg(filters);
    }
    let tmp = out.with_extension(format!(
        "{:?}.{}",
        thread::current().id(),
        if video { "mp4" } else { "jpg" }
    ));
    let mut child = cmd
        .arg(&tmp)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()?;
    let started = std::time::Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if cancel() || started.elapsed().as_secs() > if video { 3600 } else { 120 } {
            let _ = child.kill();
            let _ = child.wait();
            let _ = fs::remove_file(&tmp);
            return Err("媒体转换超时".into());
        }
        wait_for_media(&child, 25);
    };
    if !status.success() || !tmp.is_file() {
        let _ = fs::remove_file(&tmp);
        return Err("媒体转换失败".into());
    }
    if let Err(e) = fs::rename(&tmp, &out) {
        let _ = fs::remove_file(&tmp);
        if !out.is_file() {
            return Err(e.into());
        }
    }
    Ok(out)
}
pub(super) fn preview(c: &Connection, id: i64, source: bool, original: bool) -> Result<PathBuf> {
    let _request = InteractiveRead::begin();
    let path = file(c, id)?;
    let (kind, edited): (String, bool) = c.query_row(
        "SELECT kind,editRevision IS NOT NULL FROM item_effective WHERE id=?",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    if kind == "video" {
        return if edited && !source {
            render(c, id, true, false, false)
        } else {
            Ok(path)
        };
    }
    if original {
        return Ok(path);
    }
    let ext = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    if tiff(&path) && (source || !edited) {
        return tiff_preview(c, id, &path);
    }
    if raw(&path) && (source || !edited) {
        return raw_preview(c, id, &path);
    }
    if (source || !edited)
        && matches!(
            ext.as_str(),
            "jpg" | "jpeg" | "png" | "gif" | "bmp" | "webp" | "avif" | "jfif"
        )
    {
        Ok(path)
    } else {
        render(c, id, false, source, false)
    }
}
fn thumbnail(c: &Connection, id: i64, size: u32, inside: bool) -> Result<DynamicImage> {
    let (video, edited): (bool, bool) = c.query_row(
        "SELECT kind='video',editRevision IS NOT NULL FROM item_effective WHERE id=?",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    let path = if video && inside && size <= 400 {
        render_until(c, id, false, false, true, true, &|| false)
            .or_else(|_| render(c, id, false, false, true))?
    } else if video || edited {
        render(c, id, false, false, video)?
    } else {
        file(c, id)?
    };
    let from_raw = raw(&path);
    let path = if tiff(&path) {
        tiff_preview(c, id, &path)?
    } else {
        path
    };
    let path = if from_raw {
        raw_preview(c, id, &path)?
    } else {
        path
    };
    let mut img = if let Ok(Some(scaled)) = png_stream::try_thumbnail(&path, size, inside) {
        scaled
    } else {
        match image::ImageReader::open(&path)?
            .with_guessed_format()?
            .decode()
        {
            Ok(img) => img,
            Err(_) => {
                // Limit concurrent fallback decoders and their per-frame worker buffers.
                static FALLBACK: std::sync::Mutex<()> = std::sync::Mutex::new(());
                let _decoder = FALLBACK.lock().unwrap_or_else(|e| e.into_inner());
                let output = Command::new(root().join(FFMPEG))
                    .creation_flags(0x08000000)
                    .args(["-nostdin", "-loglevel", "error", "-threads", "1", "-filter_threads", "1", "-i"])
                    .arg(path)
                    .args([
                        "-frames:v",
                        "1",
                        "-f",
                        "image2pipe",
                        "-vcodec",
                        "mjpeg",
                        "-threads", "1",
                        "pipe:1",
                    ])
                    .stdout(std::process::Stdio::piped())
                    .spawn()?;
                image::load_from_memory(&capture(output)?)?
            }
        }
    };
    if !video && !edited && !from_raw {
        if let Ok(Some(o)) = c.query_row("SELECT orientation FROM items WHERE id=?", [id], |r| {
            r.get::<_, Option<u8>>(0)
        }) {
            if let Some(orientation) = image::metadata::Orientation::from_exif(o) {
                img.apply_orientation(orientation);
            }
        }
    }
    if img.width() <= size && img.height() <= size {
        return Ok(img);
    }
    Ok(if inside {
        img.thumbnail(size, size)
    } else {
        img.resize_to_fill(size, size, FilterType::Triangle)
    })
}
fn jpeg(img: DynamicImage) -> Result<Option<Reply>> {
    let mut buf = vec![];
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut buf, 88)
        .encode_image(&img.into_rgb8())?;
    Ok(Some(Reply::Bytes(buf, "image/jpeg".into())))
}

// Run untrusted, memory-intensive image decoders out of process. Cache only
// complete JPEGs under the existing thumbnail eviction budget.
fn native_photo(c: &Connection, id: i64, path: &Path, size: u32) -> Result<PathBuf> {
    static RAW: std::sync::Mutex<()> = std::sync::Mutex::new(());
    static JPEG: [std::sync::Mutex<()>; 2] = [const { std::sync::Mutex::new(()) }; 2];
    let dest = cache(c, id, &format!("thumb-native-v1-{size}.jpg"))?;
    if valid_thumb(&dest) {
        return Ok(dest);
    }
    let lock = if size == 0 {
        &RAW
    } else {
        &JPEG[id as usize % 2]
    };
    let _guard = lock.lock().unwrap_or_else(|e| e.into_inner());
    if valid_thumb(&dest) {
        return Ok(dest);
    }
    let child = Command::new(worker_executable()?)
        .creation_flags(0x08000000)
        .arg("--photo-worker")
        .arg(path)
        .arg(size.to_string())
        .env("OMP_NUM_THREADS", "4")
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()?;
    let bytes = capture(child)?;
    if !bytes.starts_with(&[255, 216]) || !bytes.ends_with(&[255, 217]) {
        return Err("preview failed".into());
    }
    let tmp = dest.with_extension(format!("{}.tmp", std::process::id()));
    let result = fs::write(&tmp, bytes).and_then(|_| fs::rename(&tmp, &dest));
    if let Err(e) = result {
        let _ = fs::remove_file(tmp);
        return Err(e.into());
    }
    Ok(dest)
}

fn screen_photo(c: &Connection, id: i64, size: u32) -> Result<PathBuf> {
    let _request = InteractiveRead::begin();
    let path = file(c, id)?;
    let edited: bool = c.query_row(
        "SELECT EXISTS(SELECT 1 FROM item_edits WHERE item_id=?)",
        [id],
        |r| r.get(0),
    )?;
    let ext = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase();
    if !edited
        && ((size == 0 && raw(&path))
            || (matches!(size, 1600 | 2560 | 3840)
                && matches!(ext.as_str(), "jpg" | "jpeg" | "jfif")))
    {
        if let Ok(dest) = native_photo(c, id, &path, size) {
            return Ok(dest);
        }
    }
    preview(c, id, false, false)
}

// Keep edited playback on the recipe-aware path. For untouched sources,
// reuse AVC packets where possible, then try GPU conversion before software.
fn fast_video(c: &Connection, id: i64, remux: bool, cancel: &dyn Fn() -> bool) -> Result<PathBuf> {
    let (codec,edited):(String,bool)=c.query_row("SELECT coalesce(codec,''), editRevision IS NOT NULL FROM item_effective WHERE id=? AND kind='video'",[id],|r|Ok((r.get(0)?,r.get(1)?)))?;
    if edited
        || (remux
            && !matches!(
                codec.to_ascii_lowercase().as_str(),
                "avc1" | "h264" | "h.264" | "avc"
            ))
    {
        return Err("ineligible".into());
    }
    let out = cache(c, id, if remux { "avc-copy.mp4" } else { "avc-gpu.mp4" })?;
    if out.is_file() {
        return Ok(out);
    }
    static SLOTS: [std::sync::Mutex<()>; 2] = [const { std::sync::Mutex::new(()) }; 2];
    let _slot = SLOTS[id as usize % 2]
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    if out.is_file() {
        return Ok(out);
    }
    let src = file(c, id)?;
    let tmp = out.with_extension(format!("{}.part.mp4", std::process::id()));
    let mut cmd = Command::new(root().join(FFMPEG));
    cmd.creation_flags(0x08000000)
        .args(["-nostdin", "-y", "-v", "error"]);
    if !remux {
        cmd.args(["-hwaccel", "cuda"]);
    }
    cmd.arg("-i").arg(src).args([
        "-map",
        "0:V:0",
        "-map",
        "0:a:0?",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
    ]);
    if remux {
        cmd.args(["-c:v", "copy"]);
    } else {
        cmd.args([
            "-vf",
            "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p",
            "-c:v",
            "h264_nvenc",
            "-preset",
            "p4",
            "-cq",
            "20",
            "-b:v",
            "0",
        ]);
    }
    let mut child = cmd.arg(&tmp).stderr(std::process::Stdio::null()).spawn()?;
    let start = std::time::Instant::now();
    loop {
        if let Some(status) = child.try_wait()? {
            if status.success()
                && fs::metadata(&tmp).is_ok_and(|m| m.len() > 0)
                && fs::rename(&tmp, &out).is_ok()
            {
                return Ok(out);
            }
            break;
        }
        if cancel() || start.elapsed().as_secs() > 3600 {
            let _ = child.kill();
            let _ = child.wait();
            break;
        }
        wait_for_media(&child, 30);
    }
    let _ = fs::remove_file(tmp);
    Err("video conversion failed".into())
}

// Only the current viewer owns a compatibility conversion. Polling is cheap
// and the HTTP threads stay available for navigation and range requests.
#[derive(Default)]
pub(super) struct Playback(std::sync::Mutex<Option<Conversion>>);
struct Conversion {
    token: String,
    cancel: Arc<std::sync::atomic::AtomicBool>,
    worker: Option<thread::JoinHandle<Option<&'static str>>>,
    engine: Option<&'static str>,
}
impl Drop for Conversion {
    fn drop(&mut self) {
        self.cancel.store(true, AtomicOrdering::Relaxed);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}
impl Playback {
    fn poll(&self, c: &Connection, id: i64, url: &Url) -> Result<V> {
        let skip = param(url, "skip");
        let token = format!("{}-{id}-{skip}", param(url, "session"));
        let mut slot = self.0.lock().unwrap_or_else(|e| e.into_inner());
        if slot.as_ref().is_none_or(|job| job.token != token) {
            let db = c.path().ok_or("missing database")?.to_owned();
            drop(slot.take());
            let cancel = Arc::new(std::sync::atomic::AtomicBool::new(false));
            let stop = cancel.clone();
            let worker = thread::spawn(move || {
                let conn = Connection::open(db).ok()?;
                let cancelled = || stop.load(AtomicOrdering::Relaxed);
                for mode in ["copy", "gpu"] {
                    if cancelled() {
                        return None;
                    }
                    if skip == "gpu" || (skip == "copy" && mode == "copy") {
                        continue;
                    }
                    if fast_video(&conn, id, mode == "copy", &cancelled).is_ok() {
                        return Some(mode);
                    }
                }
                if cancelled() {
                    return None;
                }
                render_until(&conn, id, true, false, false, false, &cancelled)
                    .ok()
                    .map(|_| "compatible")
            });
            *slot = Some(Conversion {
                token,
                cancel,
                worker: Some(worker),
                engine: None,
            });
        }
        let job = slot.as_mut().unwrap();
        if job.worker.as_ref().is_some_and(|w| !w.is_finished()) {
            return Ok(json!({"status":"working"}));
        }
        if let Some(worker) = job.worker.take() {
            job.engine = worker.join().unwrap_or(None);
        }
        Ok(match job.engine {
            Some(mode) => {
                json!({"status":"ready","engine":mode,"url":format!("/api/video/{mode}/{id}")})
            }
            None => json!({"status":"failed"}),
        })
    }
}

pub(super) fn handle(
    c: &Connection,
    p: &[&str],
    url: &Url,
    method: &str,
    playback: &Playback,
) -> Result<Option<Reply>> {
    let size = param(url, "size")
        .parse::<u32>()
        .unwrap_or(400)
        .clamp(1, 4096);
    let size = if p.first() == Some(&"thumb")
        && !matches!(size, 48 | 128 | 192 | 200 | 400 | 600 | 800 | 1600)
    {
        400
    } else {
        size
    };
    match (method, p) {
        ("GET", ["screen", id]) => Ok(Some(Reply::File(screen_photo(c, id.parse()?, size)?))),
        ("GET", ["develop", id]) => Ok(Some(Reply::File(screen_photo(c, id.parse()?, 0)?))),
        ("POST", ["video", "cancel", session]) => {
            let mut slot = playback.0.lock().unwrap_or_else(|e| e.into_inner());
            if slot
                .as_ref()
                .is_some_and(|job| job.token.starts_with(&format!("{session}-")))
            {
                drop(slot.take())
            }
            Ok(Some(Reply::Json(json!({"ok":true}), 200)))
        }
        ("GET", ["video", mode @ ("copy" | "gpu"), id]) => {
            let id = id.parse()?;
            let _:String=c.query_row("SELECT path FROM items WHERE id=? AND ignored_at=0 AND kind='video' AND NOT EXISTS(SELECT 1 FROM item_edits WHERE item_id=items.id)",[id],|r|r.get(0))?;
            Ok(Some(Reply::File(cache(
                c,
                id,
                if *mode == "copy" {
                    "avc-copy.mp4"
                } else {
                    "avc-gpu.mp4"
                },
            )?)))
        }
        ("GET", ["opening", id]) => Ok(Some(Reply::File(render(
            c,
            id.parse()?,
            false,
            false,
            true,
        )?))),
        ("GET", ["file" | "view", id]) => Ok(Some(Reply::File(preview(
            c,
            id.parse()?,
            false,
            p[0] == "file",
        )?))),
        ("GET", ["edit", "source" | "video-source", id]) => {
            Ok(Some(Reply::File(preview(c, id.parse()?, true, false)?)))
        }
        ("GET", ["video", "compatibility" | "compatible", id]) => {
            if p[1] == "compatibility" && param(url, "engine") == "auto" {
                return Ok(Some(Reply::Json(playback.poll(c, id.parse()?, url)?, 200)));
            }
            let path = render(c, id.parse()?, true, false, false)?;
            if p[1] == "compatible" {
                Ok(Some(Reply::File(path)))
            } else {
                Ok(Some(Reply::Json(
                    json!({"status":"ready","url":format!("/api/video/compatible/{id}")}),
                    200,
                )))
            }
        }
        ("GET", ["thumb", id]) => Ok(Some(Reply::File(cached(
            c,
            id.parse()?,
            size,
            param(url, "fit") == "inside" || size >= 1600,
        )?))),
        ("GET", [wall, "thumb", id]) if wall.ends_with("-wall") => {
            let id = id.parse()?;
            let v = walls::crop(c, wall, id)?;
            use std::hash::{DefaultHasher, Hash, Hasher};
            let mut hash = DefaultHasher::new();
            v.to_string().hash(&mut hash);
            if *wall == "photo-wall" && param(url, "fit") == "motion" {
                // The wall clips the fitted preview to a centered square. Only
                // manual crops need another decode and encode on the server.
                thread_local! {
                    static DECODER: std::cell::RefCell<GalleryDecoder> = Default::default();
                }
                let _request = InteractiveRead::begin();
                let key = cache_key(c, id, true)?;
                let preview = key.variant(&format!("thumb-wall-192-{:x}.jpg", hash.finish()));
                if !v.is_null() && valid_thumb(&preview) {
                    return Ok(Some(Reply::File(preview)));
                }
                if v.is_null() {
                    // Avoid blocking the interactive request on disk writes.
                    // The background gallery job persists its own variants.
                    for side in [400, 192] {
                        let path = key.variant(&format!("thumb-{side}-true.jpg"));
                        if valid_thumb(&path) {
                            return Ok(Some(Reply::File(path)));
                        }
                    }
                    if let Some(source) = gallery_jpeg(c, id)? {
                        // Below one megapixel, WebView can decode the original
                        // without waiting for a second JPEG encode.
                        let small = c.query_row(
                            "SELECT size BETWEEN 1 AND 524288 AND width > 0 AND height > 0
                             AND width * height <= 1048576 FROM items WHERE id=?",
                            [id],
                            |r| r.get::<_, Option<bool>>(0),
                        )?;
                        if small == Some(true) && source.is_file() {
                            return Ok(Some(Reply::File(source)));
                        }
                        let result = DECODER.with(|cell| {
                            let mut decoder = cell.borrow_mut();
                            let result = decoder.decode(&source);
                            if result.is_err() {
                                *decoder = GalleryDecoder::default();
                            }
                            result
                        });
                        if let Ok(bytes) = result {
                            return Ok(Some(Reply::Bytes(bytes, "image/jpeg".into())));
                        }
                    }
                }
                let detail = cached_variant(c, id, 400, true, &key)?;
                if v.is_null() {
                    return Ok(Some(Reply::File(detail)));
                }
                store_jpeg(&preview, walls::apply(image::open(detail)?, &v, 192))?;
                return Ok(Some(Reply::File(preview)));
            }
            let path = cache(c, id, &format!("{wall}-{size}-{:x}.jpg", hash.finish()))?;
            if !path.is_file() {
                let img = thumbnail(c, id, 4096, true)?;
                store_jpeg(&path, walls::apply(img, &v, size))?;
            }
            Ok(Some(Reply::File(path)))
        }
        ("GET", ["thumbs", "atlas"]) => {
            let ids = param(url, "ids")
                .split(',')
                .filter_map(|i| i.parse().ok())
                .take(256)
                .collect::<Vec<i64>>();
            if ids.is_empty() {
                return Err("空列表".into());
            }
            let cols = param(url, "cols").parse::<u32>().unwrap_or(8).clamp(1, 12);
            let cell = param(url, "cell")
                .parse::<u32>()
                .unwrap_or(64)
                .clamp(48, 96);
            let mut atlas = DynamicImage::new_rgb8(cols * cell, cols * cell);
            for (index, id) in ids
                .into_iter()
                .take(64.min((cols * cols) as usize))
                .enumerate()
            {
                if let Ok(img) = cached(c, id, cell, false).and_then(|p| Ok(image::open(p)?)) {
                    let img = img.resize_to_fill(cell, cell, FilterType::Triangle);
                    let i = index as u32;
                    image::imageops::replace(
                        &mut atlas,
                        &img,
                        (i % cols * cell) as i64,
                        (i / cols * cell) as i64,
                    );
                }
            }
            jpeg(atlas)
        }
        ("POST", ["open", id]) => {
            let path = file(c, id.parse()?)?.canonicalize()?;
            if library::kind(&path).is_none() || !path.is_file() {
                return Err("无效的媒体文件".into());
            }
            Command::new(
                PathBuf::from(std::env::var_os("SystemRoot").ok_or("找不到系统目录")?)
                    .join("explorer.exe"),
            )
            .arg(path)
            .spawn()?;
            Ok(Some(Reply::Json(json!({"ok":true}), 200)))
        }
        ("POST", ["reveal", id]) => {
            let path = file(c, id.parse()?)?;
            Command::new("explorer.exe")
                .arg("/select,")
                .arg(path)
                .spawn()?;
            Ok(Some(Reply::Json(json!({"ok":true}), 200)))
        }
        _ => Ok(None),
    }
}

// Manage only generated thumbnails, leaving legacy and offline previews alone.
pub(super) fn trim_thumbnails(dir: &Path, budget: u64, stop: &std::sync::atomic::AtomicBool) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut total = 0u64;
    let mut files = Vec::new();
    for entry in entries.flatten() {
        if stop.load(std::sync::atomic::Ordering::Relaxed) {
            return;
        }
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if !name.contains("-thumb-") || !name.ends_with(".jpg") {
            continue;
        }
        let Ok(meta) = entry.metadata() else { continue };
        if !meta.is_file() {
            continue;
        }
        total += meta.len();
        files.push((
            meta.modified().unwrap_or(UNIX_EPOCH),
            meta.len(),
            entry.path(),
        ));
    }
    if total <= budget {
        return;
    }
    files.sort_unstable_by_key(|f| f.0);
    for (_, size, path) in files {
        if total <= budget * 9 / 10 || stop.load(std::sync::atomic::Ordering::Relaxed) {
            break;
        }
        if fs::remove_file(path).is_ok() {
            total -= size;
        }
    }
}
fn valid_thumb(path: &Path) -> bool {
    let Ok(mut file) = fs::File::open(path) else {
        return false;
    };
    let mut magic = [0; 2];
    file.read_exact(&mut magic).is_ok()
        && magic == [255, 216]
        && file.seek(SeekFrom::End(-2)).is_ok()
        && file.read_exact(&mut magic).is_ok()
        && magic == [255, 217]
}
#[derive(Default)]
pub(super) struct GalleryDecoder(Option<std::process::Child>, Option<std::sync::mpsc::Sender<TileRequest>>);
impl Drop for GalleryDecoder {
    fn drop(&mut self) {
        if let Some(mut child) = self.0.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}
impl GalleryDecoder {
    fn decode(&mut self, path: &Path) -> Result<Vec<u8>> {
        use std::io::Write;
        if self.0.is_none() {
            self.0 = Some(
                Command::new(worker_executable()?)
                    .creation_flags(0x08000000)
                    .args(["--photo-worker", "--gallery"])
                    .stdin(std::process::Stdio::piped())
                    .stdout(std::process::Stdio::piped())
                    .spawn()?,
            );
        }
        let child = self.0.as_mut().unwrap();
        writeln!(
            child.stdin.as_mut().unwrap(),
            "{}",
            serde_json::to_string(path)?
        )?;
        let pipe = child.stdout.as_mut().unwrap();
        let mut header = [0; 4];
        pipe.read_exact(&mut header)?;
        let len = u32::from_le_bytes(header) as usize;
        if !(4..=4_194_304).contains(&len) {
            return Err("invalid gallery image".into());
        }
        let mut bytes = vec![0; len];
        pipe.read_exact(&mut bytes)?;
        if !bytes.starts_with(&[255, 216]) || !bytes.ends_with(&[255, 217]) {
            return Err("invalid JPEG".into());
        }
        Ok(bytes)
    }
}

fn gallery_jpeg(c: &Connection, id: i64) -> Result<Option<PathBuf>> {
    let source = file(c, id)?;
    let ext = source
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default();
    let eligible = (ext.eq_ignore_ascii_case("jpg") || ext.eq_ignore_ascii_case("jpeg"))
        && c.query_row(
            "SELECT editRevision IS NULL AND kind='photo' FROM item_effective WHERE id=?",
            [id],
            |r| r.get::<_, bool>(0),
        )?;
    Ok(eligible.then_some(source))
}

// Gallery detail, small fitted tiles and square atlas cells share one decode.
pub(super) fn warm_gallery(c: &Connection, id: i64, decoder: &mut GalleryDecoder) -> Result<()> {
    let key = cache_key(c, id, true)?;
    let detail = key.variant("thumb-400-true.jpg");
    if !valid_thumb(&detail) {
        if let Some(source) = gallery_jpeg(c, id)? {
            let _lock = THUMB_LOCKS[id as usize % 64]
                .lock()
                .unwrap_or_else(|e| e.into_inner());
            if !valid_thumb(&detail) {
                match decoder.decode(&source) {
                    Ok(bytes) => {
                        let tmp =
                            detail.with_extension(format!("{:?}.tmp", thread::current().id()));
                        if fs::write(&tmp, bytes)
                            .and_then(|_| fs::rename(&tmp, &detail))
                            .is_err()
                        {
                            let _ = fs::remove_file(tmp);
                        }
                    }
                    Err(_) => *decoder = GalleryDecoder::default(),
                }
            }
        }
    }
    let detail = cached_variant(c, id, 400, true, &key)?;
    let square = key.variant("thumb-48-false.jpg");
    let fitted = key.variant("thumb-48-true.jpg");
    let grid = key.variant("thumb-192-true.jpg");
    let (square_ok, fitted_ok, grid_ok) = (
        valid_thumb(&square),
        valid_thumb(&fitted),
        valid_thumb(&grid),
    );
    if square_ok && fitted_ok && grid_ok {
        return Ok(());
    }
    decoder.tiles(image::open(detail)?, &grid, &square, &fitted, (square_ok, fitted_ok, grid_ok))
}
// The background queue has one producer. Offload the 192px tile while it
// builds the two 48px variants. Wait for both before reporting completion.
type TileRequest = (
    Arc<DynamicImage>,
    PathBuf,
    std::sync::mpsc::Sender<std::result::Result<(), String>>,
);
fn grid_tile(img: &DynamicImage, grid: &Path) -> Result<()> {
    let scaled = if img.width().max(img.height()) > 192 {
        img.thumbnail(192, 192)
    } else {
        img.clone()
    };
    store_jpeg(grid, scaled)
}
fn small_tiles(
    img: &DynamicImage,
    square: &Path,
    fitted: &Path,
    square_ok: bool,
    fitted_ok: bool,
) -> Result<()> {
    if !square_ok {
        store_jpeg(square, img.resize_to_fill(48, 48, FilterType::Triangle))?;
    }
    if !fitted_ok {
        store_jpeg(fitted, img.thumbnail(48, 48))?;
    }
    Ok(())
}
impl GalleryDecoder {
    fn tiles(
        &mut self,
        img: DynamicImage,
        grid: &Path,
        square: &Path,
        fitted: &Path,
        ready: (bool, bool, bool),
    ) -> Result<()> {
        let (square_ok, fitted_ok, grid_ok) = ready;
        if grid_ok
            || square_ok
            || busy()
            || thread::available_parallelism().map_or(true, |n| n.get() < 4)
        {
            if !grid_ok {
                grid_tile(&img, grid)?;
            }
            return small_tiles(&img, square, fitted, square_ok, fitted_ok);
        }
        if self.1.is_none() {
            let (tx, rx) = std::sync::mpsc::channel::<TileRequest>();
            if thread::Builder::new()
                .name("fotora-grid".into())
                .spawn(move || {
                    for (img, path, done) in rx {
                        let _ = done.send(grid_tile(&img, &path).map_err(|e| e.to_string()));
                    }
                })
                .is_ok()
            {
                self.1 = Some(tx);
            }
        }
        let img = Arc::new(img);
        let (done, wait) = std::sync::mpsc::channel();
        let sent = self
            .1
            .as_ref()
            .is_some_and(|q| q.send((img.clone(), grid.to_owned(), done)).is_ok());
        let small = small_tiles(&img, square, fitted, square_ok, fitted_ok);
        if !sent || !matches!(wait.recv(), Ok(Ok(()))) {
            self.1 = None;
            grid_tile(&img, grid)?;
        }
        small
    }
}
use std::sync::atomic::{AtomicUsize, Ordering as AtomicOrdering};
static READERS: AtomicUsize = AtomicUsize::new(0);
struct InteractiveRead;
impl InteractiveRead {
    fn begin() -> Self {
        READERS.fetch_add(1, AtomicOrdering::Relaxed);
        Self
    }
}
impl Drop for InteractiveRead {
    fn drop(&mut self) {
        READERS.fetch_sub(1, AtomicOrdering::Relaxed);
    }
}
pub(super) fn busy() -> bool {
    READERS.load(AtomicOrdering::Relaxed) > 0
}

pub(super) fn cached(c: &Connection, id: i64, size: u32, inside: bool) -> Result<PathBuf> {
    let _request = InteractiveRead::begin();
    cached_variant(c, id, size, inside, &cache_key(c, id, true)?)
}

static THUMB_LOCKS: [std::sync::Mutex<()>; 64] = [const { std::sync::Mutex::new(()) }; 64];
fn cached_variant(
    c: &Connection,
    id: i64,
    size: u32,
    inside: bool,
    key: &CacheKey,
) -> Result<PathBuf> {
    let path = key.variant(&format!("thumb-{size}-{inside}.jpg"));
    if valid_thumb(&path) {
        return Ok(path);
    }
    // Coalesce racing gallery, map and warm-up requests without retaining
    // an unbounded map of file locks.
    let _guard = THUMB_LOCKS[id as usize % THUMB_LOCKS.len()]
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    if valid_thumb(&path) {
        return Ok(path);
    }
    // Map and filmstrip requests can reuse the gallery's larger fitted images.
    if inside && size <= 200 {
        for larger in [400, 600, 800, 1600] {
            let candidate = key.variant(&format!("thumb-{larger}-true.jpg"));
            if let Ok(img) = image::open(candidate) {
                let img = if img.width().max(img.height()) > size {
                    img.thumbnail(size, size)
                } else {
                    img
                };
                store_jpeg(&path, img)?;
                return Ok(path);
            }
        }
    }
    store_jpeg(&path, thumbnail(c, id, size, inside)?)?;
    Ok(path)
}

fn store_jpeg(path: &Path, img: DynamicImage) -> Result<()> {
    store_encoded_jpeg(path, img, 88)
}

fn store_encoded_jpeg(path: &Path, img: DynamicImage, quality: u8) -> Result<()> {
    let temp = path.with_extension(format!("{:?}.tmp", thread::current().id()));
    let f = fs::File::create(&temp)?;
    use std::io::Write;
    let mut writer = std::io::BufWriter::new(f);
    let result = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut writer, quality)
        .encode_image(&img.into_rgb8())
        .map_err(std::io::Error::other)
        .and_then(|_| writer.flush());
    drop(writer);
    if let Err(e) = result {
        let _ = fs::remove_file(&temp);
        return Err(e.into());
    }
    if let Err(e) = fs::rename(&temp, &path) {
        let _ = fs::remove_file(&temp);
        if !path.exists() {
            return Err(e.into());
        }
    }
    Ok(())
}
pub(super) fn prefetch(c: &Connection, b: &V) -> Result<V> {
    let size = b["size"].as_u64().unwrap_or(400).clamp(1, 4096) as u32;
    let mut requested = 0;
    let mut warmed = 0;
    for id in b["ids"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(V::as_i64)
        .take(64)
    {
        requested += 1;
        if cached(c, id, size, b["fit"] != "cover").is_ok() {
            warmed += 1
        }
    }
    Ok(json!({"requested":requested,"warmed":warmed,"failed":requested-warmed,"cancelled":0}))
}

pub(super) fn raw(path: &Path) -> bool {
    let ext = path
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    library::kind(path) == Some("photo")
        && !"jpg jpeg jfif png webp gif bmp avif heic heif tif tiff"
            .split_whitespace()
            .any(|s| s == ext)
}
fn raw_preview(c: &Connection, id: i64, path: &Path) -> Result<PathBuf> {
    let dest = cache(c, id, "raw-preview.jpg")?;
    if dest.is_file() {
        return Ok(dest);
    }
    // A viewer and the thumbnail queue may ask for the same uncached RAW.
    static LOCKS: [std::sync::Mutex<()>; 64] = [const { std::sync::Mutex::new(()) }; 64];
    let _guard = LOCKS[id as usize % LOCKS.len()].lock().unwrap_or_else(|e| e.into_inner());
    if dest.is_file() {
        return Ok(dest);
    }
    let mut img = if let Some(img) = raw_jpeg::embedded(path) {
        img
    } else if let Some(img) = exif_preview(path)? {
        img
    } else {
        return native_photo(c, id, path, 0);
    };
    let orientation: Option<u8> =
        c.query_row("SELECT orientation FROM items WHERE id=?", [id], |r| {
            r.get(0)
        })?;
    if let Some(o) = orientation.and_then(image::metadata::Orientation::from_exif) {
        img.apply_orientation(o)
    }
    store_encoded_jpeg(&dest, img, 92)?;
    Ok(dest)
}

fn exif_preview(path: &Path) -> Result<Option<DynamicImage>> {
    use std::{io::Write, process::Stdio};
    let mut best = None;
    let tags = [
        "-JpgFromRaw",
        "-OtherImage",
        "-PreviewImage",
        "-ThumbnailImage",
    ];
    let candidates = (|| -> Result<Vec<Vec<u8>>> {
        use base64::Engine;
        let mut args = vec!["-charset", "filename=UTF8", "-json", "-b"];
        args.extend(tags);
        let records = exif_session::query(&args, std::iter::once(path.to_owned()), || false)?;
        let record = records.first().ok_or("RAW metadata missing")?;
        let mut images = Vec::new();
        for tag in tags {
            if let Some(value) = record[&tag[1..]].as_str() {
                let data = value
                    .strip_prefix("base64:")
                    .ok_or("RAW preview encoding")?;
                images.push(base64::engine::general_purpose::STANDARD.decode(data)?);
            }
        }
        Ok(images)
    })();
    let candidates = candidates.or_else(|_| -> Result<Vec<Vec<u8>>> {
        let mut images = Vec::new();
        for tag in tags {
            let mut child = Command::new(root().join("vendor/exiftool/exiftool.exe"))
                .creation_flags(0x08000000)
                .args(["-charset", "filename=UTF8", "-b", tag, "-@", "-"])
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .spawn()?;
            writeln!(child.stdin.take().unwrap(), "{}", path.display())?;
            images.push(capture(child)?);
        }
        Ok(images)
    })?;
    for bytes in candidates {
        let Some(start) = bytes.windows(3).position(|s| s == [255, 216, 255]) else {
            continue;
        };
        let data = &bytes[start..];
        if data.len() < 1024 {
            continue;
        }
        let reader =
            image::ImageReader::with_format(std::io::Cursor::new(data), image::ImageFormat::Jpeg);
        if let Ok((w, h)) = reader.into_dimensions() {
            let score = (u64::from(w) * u64::from(h), data.len());
            if best.as_ref().is_none_or(|(s, _)| score > *s) {
                best = Some((score, (bytes, start)));
            }
        }
    }
    let Some((_, (bytes, start))) = best else {
        return Ok(None);
    };
    Ok(Some(image::load_from_memory(&bytes[start..])?))
}


fn tiff(path: &Path) -> bool {
    matches!(
        path.extension()
            .unwrap_or_default()
            .to_string_lossy()
            .to_lowercase()
            .as_str(),
        "tif" | "tiff"
    )
}
fn tiff_preview(c: &Connection, id: i64, path: &Path) -> Result<PathBuf> {
    let dest = cache(c, id, "tiff.jpg")?;
    if dest.is_file() {
        return Ok(dest);
    }
    let img = decode_wic(path).or_else(|_| image::open(path))?;
    store_encoded_jpeg(&dest, img, 92)?;
    Ok(dest)
}
fn decode_wic(path: &Path) -> Result<DynamicImage> {
    use std::os::windows::ffi::OsStrExt;
    use windows::Win32::{Foundation::GENERIC_READ, Graphics::Imaging::*, System::Com::*};
    struct Com;
    impl Drop for Com {
        fn drop(&mut self) {
            unsafe { CoUninitialize() }
        }
    }
    let name = path
        .as_os_str()
        .encode_wide()
        .chain(Some(0))
        .collect::<Vec<_>>();
    // All COM objects are local to this worker and drop before the apartment guard.
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
        let _guard = Com;
        let factory: IWICImagingFactory =
            CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
        let decoder = factory.CreateDecoderFromFilename(
            windows::core::PCWSTR(name.as_ptr()),
            None,
            GENERIC_READ,
            WICDecodeMetadataCacheOnDemand,
        )?;
        let frame = decoder.GetFrame(0)?;
        let src = WICConvertBitmapSource(&GUID_WICPixelFormat24bppRGB, &frame)?;
        let (mut w, mut h) = (0, 0);
        src.GetSize(&mut w, &mut h)?;
        let count = w
            .checked_mul(h)
            .filter(|n| *n > 0 && *n <= 150_000_000)
            .ok_or("无效图片尺寸")?;
        let mut buf = vec![0; count as usize * 3];
        src.CopyPixels(std::ptr::null(), w * 3, &mut buf)?;
        Ok(DynamicImage::ImageRgb8(
            image::RgbImage::from_raw(w, h, buf).ok_or("无效像素数据")?,
        ))
    }
}
pub(super) fn refresh_thumb(c: &Connection, id: i64, size: u32) -> Result<bool> {
    let path = cache(c, id, &format!("thumb-{size}-false.jpg"))?;
    let removed = match fs::remove_file(path) {
        Ok(()) => true,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => false,
        Err(e) => return Err(e.into()),
    };
    cached(c, id, size, false)?;
    Ok(removed)
}

#[test]
fn trim_only_generated_thumbnails() {
    let dir = std::env::temp_dir().join(format!("fotora-budget-{}-{}", std::process::id(), now()));
    fs::create_dir(&dir).unwrap();
    let keep = dir.join("sample.jpg");
    let cached = dir.join("1-2-thumb-400-true.jpg");
    fs::write(&keep, [0; 128]).unwrap();
    fs::write(&cached, [0; 128]).unwrap();
    trim_thumbnails(&dir, 100, &std::sync::atomic::AtomicBool::new(false));
    assert!(keep.exists() && !cached.exists());
    fs::remove_file(keep).unwrap();
    fs::remove_dir(dir).unwrap();
}

#[test]
fn viewer_video_paths() {
    let dir = std::env::temp_dir().join(format!("fotora-video-{}-{}", std::process::id(), now()));
    fs::create_dir(&dir).unwrap();
    let src = dir.join("fixture.mkv");
    let exe = root().join(FFMPEG);
    assert!(Command::new(&exe)
        .args([
            "-nostdin",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "testsrc2=s=640x480:r=12",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=700",
            "-t",
            "1",
            "-c:v",
            "libx264",
            "-c:a",
            "pcm_s16le"
        ])
        .arg(&src)
        .status()
        .unwrap()
        .success());
    let c = Connection::open(dir.join("test.db")).unwrap();
    c.execute_batch(include_str!("../schema.sql")).unwrap();
    c.execute("INSERT INTO items(id,root_id,album_id,path,name,kind,size,mtime,codec) VALUES(1,1,1,?,'fixture.mkv','video',1,1,'avc1')",[src.to_str().unwrap()]).unwrap();
    let queue = Playback::default();
    let url =
        Url::parse("http://127.0.0.1/api/video/compatibility/1?engine=auto&session=test").unwrap();
    let _ = queue.poll(&c, 1, &url).unwrap();
    let reply = handle(&c, &["video", "cancel", "test"], &url, "POST", &queue).unwrap();
    assert!(reply.is_some() && queue.0.lock().unwrap().is_none());
    let copy = fast_video(&c, 1, true, &|| false).unwrap();
    assert_eq!(copy, fast_video(&c, 1, true, &|| false).unwrap());
    let mut files = vec![copy];
    if let Ok(gpu) = fast_video(&c, 1, false, &|| false) {
        println!("GPU_ENCODE_OK");
        files.push(gpu);
    }
    files.push(render(&c, 1, true, false, false).unwrap());
    for path in files {
        assert!(Command::new(&exe)
            .args(["-v", "error", "-xerror", "-i"])
            .arg(path)
            .args(["-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"])
            .status()
            .unwrap()
            .success());
    }
    drop(c);
    fs::remove_dir_all(dir).unwrap();
}

pub(super) fn budget(dir: &Path) -> u64 {
    fs::read_to_string(dir.join("thumbnail-limit"))
        .ok()
        .and_then(|v| v.parse().ok())
        .filter(|v| matches!(v, 1 | 2 | 4 | 8 | 16 | 32))
        .unwrap_or(4)
}

pub(super) fn storage(c: &Connection, b: &V, jobs: &jobs::Imports) -> Result<V> {
    static LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _guard = LOCK
        .try_lock()
        .map_err(|_| "缓存统计正在进行，请稍后再试")?;
    let db = Path::new(c.path().ok_or("缺少数据库路径")?);
    let dir = db.parent().ok_or("缺少缓存路径")?;
    let action = b["action"].as_str().unwrap_or("");
    let root = library::active(c)?;
    if action == "limit" {
        let limit = b["limit"]
            .as_u64()
            .filter(|v| matches!(v, 1 | 2 | 4 | 8 | 16 | 32))
            .ok_or("无效容量")?;
        fs::write(dir.join("thumbnail-limit"), limit.to_string())?;
        trim_thumbnails(
            &dir.join("thumbs-v2"),
            limit << 30,
            &std::sync::atomic::AtomicBool::new(false),
        );
    }
    let rebuild = action == "rebuild";
    if rebuild
        && (root == 0
            || b["rootId"] != root
            || !c
                .query_row(
                    "SELECT path FROM roots WHERE id=? AND import_id IS NULL",
                    [root],
                    |r| r.get::<_, String>(0),
                )
                .is_ok_and(|p| Path::new(&p).is_dir()))
    {
        return Err("请先打开可用图库".into());
    }
    let mut keys = std::collections::HashMap::new();
    if rebuild || action == "clean" {
        use std::hash::{Hash, Hasher};
        let mut stmt=c.prepare("SELECT id,root_id,mtime,size,coalesce(editRevision,0),coalesce(videoPosterRevision,0),coalesce(orientation,1),path FROM item_effective")?;
        let mut rows = stmt.query([])?;
        while let Some(r) = rows.next()? {
            let mut hash = std::hash::DefaultHasher::new();
            r.get::<_, String>(7)?.hash(&mut hash);
            let n = |i: usize| r.get::<_, i64>(i);
            keys.insert(
                n(0)?,
                (
                    n(1)?,
                    format!(
                        "{}-{}-{}-{}-{}-{}-{:x}-thumb-",
                        n(0)?,
                        n(2)?,
                        n(3)?,
                        n(4)?,
                        n(5)?,
                        n(6)?,
                        hash.finish()
                    ),
                ),
            );
        }
    }
    let (mut thumbs, mut posters, mut other, mut removed, mut locked) =
        (0u64, 0u64, 0u64, 0u64, 0u64);
    for folder in ["thumbs-v2", "media"] {
        let path = dir.join(folder);
        use std::os::windows::fs::MetadataExt;
        match fs::symlink_metadata(&path) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Ok(m) if m.is_dir() && m.file_attributes() & 0x400 == 0 => (),
            _ => return Err("Invalid cache directory".into()),
        }
        for e in fs::read_dir(path)? {
            let e = e?;
            if !e.file_type()?.is_file() {
                continue;
            }
            let Ok(meta) = e.metadata() else { continue };
            let name = e.file_name();
            let name = name.to_string_lossy();
            if folder == "thumbs-v2" && name.contains("-thumb-") && name.ends_with(".jpg") {
                if let Some(id) = name.split('-').next().and_then(|s| s.parse::<i64>().ok()) {
                    let key = keys.get(&id);
                    if action == "clearThumbs" || (rebuild && key.is_some_and(|(rid, _)| *rid == root))
                        || (action == "clean" && key.is_none_or(|(_, k)| !name.starts_with(k)))
                    {
                        if fs::remove_file(e.path()).is_ok() {
                            removed += 1;
                            continue;
                        } else {
                            locked += 1
                        }
                    }
                }
                thumbs += meta.len();
            } else if folder == "media" {
                let Some(group) = media_cache_group(&name) else { continue };
                if action == group {
                    if fs::remove_file(e.path()).is_ok() {
                        removed += 1;
                        continue;
                    }
                    locked += 1;
                }
                if group == "clearPosters" {
                    posters += meta.len();
                } else {
                    other += meta.len();
                }
            }
        }
    }
    if rebuild {
        jobs.rebuild(c, root)?
    }
    let (spatial_bytes, spatial_count, cleared, busy) = sharp::storage(dir, action == "clearSpatial")?;
    removed += cleared;
    locked += busy;
    let database = [
        db.to_owned(),
        db.with_extension("db-wal"),
        db.with_extension("db-shm"),
    ]
    .iter()
    .filter_map(|p| p.metadata().ok())
    .map(|m| m.len())
    .sum::<u64>();
    Ok(
        json!({"spatialBytes":spatial_bytes,"spatialCount":spatial_count,"database":database,"thumbs":thumbs,"posters":posters,"other":other,"limit":budget(dir),"removed":removed,"locked":locked,"rootId":root}),
    )
}

fn media_cache_group(name: &str) -> Option<&'static str> {
    let (id, rest) = name.split_once('-')?;
    id.parse::<u64>().ok()?;
    if rest.ends_with("-poster.jpg") {
        Some("clearPosters")
    } else if ["-video.mp4", "-avc-copy.mp4", "-avc-gpu.mp4", "-source.jpg",
               "-view.jpg", "-raw-preview.jpg", "-tiff.jpg"].iter().any(|s| rest.ends_with(s))
        || (rest.contains("-wall-") && rest.ends_with(".jpg")) {
        Some("clearPreviews")
    } else {
        None
    }
}

#[test]
fn cache_groups() {
    assert_eq!(media_cache_group("1-2-poster.jpg"), Some("clearPosters"));
    assert_eq!(media_cache_group("1-2-avc-gpu.mp4"), Some("clearPreviews"));
    for name in ["sample.jpg","1-2-avc-gpu.123.part.mp4","1-2-notes.txt"] {
        assert_eq!(media_cache_group(name), None);
    }
}
