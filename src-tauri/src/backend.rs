use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value as V};
use std::{
    fs,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::Arc,
    thread,
    time::{SystemTime, UNIX_EPOCH},
};
use tiny_http::{Header, Request, Response, Server};
use url::Url;
mod edits;
pub(crate) mod export;
mod jobs;
mod library;
mod media;
mod exif_session;
mod raw_jpeg;
mod rename;
mod walls;
pub(crate) mod sharp;
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
pub struct Service(
    Arc<Server>,
    Vec<thread::JoinHandle<()>>,
    Arc<std::sync::atomic::AtomicBool>,
);
impl Drop for Service {
    fn drop(&mut self) {
        sharp::cancel(None);
        self.2.store(true, std::sync::atomic::Ordering::Release);
        for _ in &self.1 {
            self.0.unblock();
        }
        for t in self.1.drain(..) {
            let _ = t.join();
        }
    }
}
fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}
static RESOURCES: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();
pub(crate) const FFMPEG: &str = "vendor/engines/ffmpeg.exe";
pub(crate) fn root() -> PathBuf {
    RESOURCES
        .get_or_init(|| {
            #[cfg(test)]
            return Path::new(env!("CARGO_MANIFEST_DIR"))
                .parent()
                .unwrap()
                .to_owned();
            #[cfg(not(test))]
            {
                let exe = std::env::current_exe().expect("无法定位程序");
                let dir = exe.parent().unwrap();
                if dir.join("web/index.html").is_file() {
                    return dir.to_owned();
                }
                if let Some(target) = dir.parent().filter(|p| p.ends_with("target")) {
                    if let Some(project) = target
                        .parent()
                        .filter(|p| p.ends_with("src-tauri"))
                        .and_then(Path::parent)
                    {
                        return project.to_owned();
                    }
                }
                dir.to_owned()
            }
        })
        .clone()
}
pub fn launch(dir: &Path) -> Result<(Service, u16)> {
    let data = dir.join("data");
    fs::create_dir_all(&data)?;
    let db = data.join("library-v2.db");
    let c = Connection::open(&db)?;
    c.execute_batch("PRAGMA journal_mode=WAL;")?;
    if !c.table_exists(None, "roots")? {
        c.execute_batch(concat!("BEGIN;", include_str!("schema.sql"), "COMMIT;"))?;
    }
    if c.query_row(
        "SELECT count(*) FROM pragma_table_info('roots') WHERE name='import_id'",
        [],
        |r| r.get::<_, i64>(0),
    )? == 0
    {
        c.execute_batch("BEGIN IMMEDIATE; ALTER TABLE roots ADD COLUMN import_id TEXT; COMMIT;")?;
    }
    // A process lock distinguishes an interrupted import from another live window.
    let lock = fs::OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .open(data.join("import.lock"))?;
    if lock.try_lock().is_ok() {
        c.execute(
            "UPDATE roots SET import_id='native-interrupted' WHERE import_id='native-pending'",
            [],
        )?;
    }
    drop(lock);
    c.execute_batch("UPDATE albums SET kind=CASE WHEN EXISTS(SELECT 1 FROM albums b WHERE b.parent_id=albums.id) THEN 'folder' ELSE 'album' END WHERE depth>0 AND kind='unfiled'; UPDATE items SET taken_at=mtime WHERE taken_at IS NULL AND meta_state='done'; DELETE FROM meta WHERE key='native_undo';")?;
    let server = Arc::new(Server::http("127.0.0.1:0").map_err(std::io::Error::other)?);
    let port = server.server_addr().to_ip().unwrap().port();
    let stop = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let mut workers = vec![];
    let cache_stop = stop.clone();
    workers.push(thread::spawn(move || {
        let mut next = std::time::Instant::now() + std::time::Duration::from_secs(30);
        while !cache_stop.load(std::sync::atomic::Ordering::Relaxed) {
            if std::time::Instant::now() >= next {
                media::trim_thumbnails(
                    &data.join("thumbs-v2"),
                    media::budget(&data) * 1024 * 1024 * 1024,
                    &cache_stop,
                );
                next = std::time::Instant::now() + std::time::Duration::from_secs(300);
            }
            thread::sleep(std::time::Duration::from_millis(250));
        }
    }));
    let imports = Arc::new(jobs::Imports::default());
    // Reserve request handlers for navigation, scan progress and cancellation.
    let (images, rx) = std::sync::mpsc::sync_channel::<Request>(48);
    let rx = Arc::new(std::sync::Mutex::new(rx));
    let decoders = thread::available_parallelism().map_or(2, |n| (n.get() / 2).clamp(2, 4));
    for _ in 0..decoders {
        let (queue, jobs, done) = (rx.clone(), imports.clone(), stop.clone());
        let mut conn = Connection::open(&db)?;
        workers.push(thread::spawn(move || {
            while !done.load(std::sync::atomic::Ordering::Acquire) {
                let next = queue.lock().unwrap().recv();
                let Ok(mut req) = next else { break };
                let answer = route(&mut conn, &mut req, port, &jobs)
                    .unwrap_or_else(|e| Reply::Json(json!({"error":e.to_string()}), 400));
                let _ = send(req, answer);
            }
        }));
    }
    for _ in 0..4 {
        let images = images.clone();
        let jobs = imports.clone();
        let (srv, path, done) = (server.clone(), db.clone(), stop.clone());
        let mut conn = Connection::open(path)?;
        workers.push(thread::spawn(move || {
            while !done.load(std::sync::atomic::Ordering::Acquire) {
                let Ok(mut req) = srv.recv() else { break };
                let url = req.url();
                if url.starts_with("/api/screen/")
                    || url.starts_with("/api/develop/")
                    || url.starts_with("/api/thumb/")
                    || url.starts_with("/api/thumbs/atlas?")
                    || url.starts_with("/api/thumbs/prefetch")
                    || url.contains("-wall/thumb/")
                {
                    match images.try_send(req) {
                        Ok(()) => continue,
                        Err(std::sync::mpsc::TrySendError::Full(r))
                        | Err(std::sync::mpsc::TrySendError::Disconnected(r)) => req = r,
                    }
                }
                let answer = route(&mut conn, &mut req, port, &jobs)
                    .unwrap_or_else(|e| Reply::Json(json!({"error":e.to_string()}), 400));
                let _ = send(req, answer);
            }
        }));
    }
    let done = stop.clone();
    workers.push(thread::spawn(move || library::watch(db, done)));
    Ok((Service(server, workers, stop), port))
}
enum Reply {
    Json(V, u16),
    File(PathBuf),
    Bytes(Vec<u8>, String),
}
fn header(k: &str, v: &str) -> Header {
    Header::from_bytes(k, v).unwrap()
}
fn send(req: Request, r: Reply) -> std::io::Result<()> {
    match r {
        Reply::Json(v, status) => req.respond(
            Response::from_string(v.to_string())
                .with_status_code(status)
                .with_header(header("Content-Type", "application/json; charset=utf-8"))
                .with_header(header("Cache-Control", "no-store")),
        ),
        Reply::Bytes(data, mime) => {
            req.respond(
                Response::from_data(data)
                    .with_header(header("Content-Type", &mime))
                    .with_header(header("Cache-Control", "no-store")),
            )
        }
        Reply::File(path) => {
            let Ok(mut f) = fs::File::open(&path) else {
                return req.respond(Response::empty(404));
            };
            let len = f.metadata()?.len();
            let mime = mime_guess::from_path(path).first_or_octet_stream();
            let mut start = 0;
            let mut end = len.saturating_sub(1);
            let mut code = 200;
            if let Some((a, b)) = req
                .headers()
                .iter()
                .find(|h| h.field.equiv("Range"))
                .and_then(|h| h.value.as_str().strip_prefix("bytes="))
                .and_then(|r| r.split_once('-'))
            {
                start = if a.is_empty() {
                    len.saturating_sub(b.parse().unwrap_or(0))
                } else {
                    a.parse().unwrap_or(len)
                };
                if !a.is_empty() {
                    end = end.min(b.parse().unwrap_or(end));
                }
                if start > end || start >= len {
                    return req.respond(
                        Response::empty(416)
                            .with_header(header("Content-Range", &format!("bytes */{len}"))),
                    );
                }
                code = 206;
                f.seek(SeekFrom::Start(start))?;
            }
            let n = if len == 0 { 0 } else { end - start + 1 };
            let mut res = Response::new(
                tiny_http::StatusCode(code),
                vec![
                    header("Content-Type", mime.as_ref()),
                    header("Accept-Ranges", "bytes"),
                    header("X-Content-Type-Options", "nosniff"),
                ],
                f.take(n),
                Some(n as usize),
                None,
            );
            if code == 206 {
                res.add_header(header(
                    "Content-Range",
                    &format!("bytes {start}-{end}/{len}"),
                ));
            }
            req.respond(res.with_chunked_threshold(usize::MAX))
        }
    }
}
fn param(u: &Url, k: &str) -> String {
    u.query_pairs()
        .find(|(key, _)| key == k)
        .map(|p| p.1.into_owned())
        .unwrap_or_default()
}
fn route(c: &mut Connection, req: &mut Request, port: u16, jobs: &jobs::Imports) -> Result<Reply> {
    let origin = format!("http://127.0.0.1:{port}");
    let host = format!("127.0.0.1:{port}");
    if !req
        .headers()
        .iter()
        .any(|h| h.field.equiv("Host") && h.value.as_str() == host)
        || req.headers().iter().any(|h| {
            (h.field.equiv("Origin") && h.value.as_str() != origin)
                || (h.field.equiv("Sec-Fetch-Site") && h.value.as_str() == "cross-site")
        })
    {
        return Ok(Reply::Json(json!({"error":"Forbidden"}), 403));
    }
    let url = Url::parse(&origin)?.join(req.url())?;
    let path = url.path();
    let method = req.method().as_str().to_owned();
    if method != "GET"
        && !req
            .headers()
            .iter()
            .any(|h| h.field.equiv("Origin") && h.value.as_str() == origin)
    {
        return Ok(Reply::Json(json!({"error":"Forbidden"}), 403));
    }

    if !path.starts_with("/api/") {
        let web = root().join("web").canonicalize()?;
        let rel =
            percent_encoding::percent_decode_str(path.trim_start_matches('/')).decode_utf8()?;
        let file = web
            .join(if rel.is_empty() { "index.html" } else { &rel })
            .canonicalize()?;
        if !file.starts_with(web) || !file.is_file() {
            return Err("Invalid path".into());
        }
        return Ok(Reply::File(file));
    }
    let mut bytes = vec![];
    req.as_reader()
        .take(16 * 1024 * 1024 + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() > 16 * 1024 * 1024 {
        return Err("Request too large".into());
    }
    if path.starts_with("/api/sharp/") {
        
        let dir = Path::new(c.path().ok_or("Missing database path")?)
            .parent().and_then(Path::parent).ok_or("Missing data directory")?;
        if method != "POST" {return Err("SHARP unavailable".into());}
        if let Some(id) = path.strip_prefix("/api/sharp/cancel/") {
            sharp::cancel(Some(id));
            return Ok(Reply::Json(json!({"ok":true}), 200));
        }
        let (id, photo) = if let Some(id) = path.strip_prefix("/api/sharp/run/") {
            let item: i64 = param(&url, "item").parse()?;
            let file:String=c.query_row("SELECT path FROM items WHERE id=? AND kind='photo' AND deleted_at IS NULL AND ignored_at=0",[item],|r|r.get(0))?;
            (id, Some(PathBuf::from(file)))
        } else if let Some(id) = path.strip_prefix("/api/sharp/frame/") {
            (id, None)
        } else {
            return Err("Unknown SHARP request".into());
        };
        let lab=sharp::configured(dir).ok_or("SHARP disabled")?;
        let data = sharp::frame(&lab, dir, id, photo.as_deref(), &bytes)?;
        return Ok(Reply::Bytes(data, "application/octet-stream".into()));
    }

    let body = if bytes.is_empty() {
        V::Null
    } else {
        serde_json::from_slice(&bytes)?
    };
    let p: Vec<_> = path[5..].split('/').collect();
    if method == "POST" && path == "/api/window/toggle" {
        let w = crate::WINDOW.get().ok_or("窗口未就绪")?;
        let maximized = !w.is_maximized()?;
        if maximized {
            w.maximize()?
        } else {
            w.unmaximize()?
        }
        return Ok(Reply::Json(json!({"ok":true,"maximized":maximized}), 200));
    }
    if path == "/api/storage" && (method == "GET" || method == "POST") {
        return Ok(Reply::Json(
            media::storage(c, if method == "GET" { &V::Null } else { &body }, jobs)?,
            200,
        ));
    }
    if let Some(v) = jobs.route(c, &p, &url, &method, &body)? {
        return Ok(Reply::Json(v, 200));
    }
    if let Some(reply) = media::handle(c, &p, &url, &method, &jobs.2)? {
        return Ok(reply);
    }
    let response = library::handle(c, &p, &url, &method, &body)?;
    if method == "POST" && p == ["roots"] {
        if let Some(id) = response["root"]["id"].as_i64() {
            if let Err(e) = jobs.schedule(c, id) {
                eprintln!("缩略图任务启动失败: {e}");
            }
        }
    }
    Ok(Reply::Json(response, 200))
}
