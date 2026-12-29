use super::*;
use std::io::{Read, Write};
use std::net::TcpStream;

struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!(
            "fotora-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&dir).unwrap();
        Self(dir)
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}
fn request(port: u16, method: &str, path: &str, body: Value, extra: &str) -> (String, Vec<u8>) {
    let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
    s.set_read_timeout(Some(std::time::Duration::from_secs(30)))
        .unwrap();
    let data = if body.is_null() {
        String::new()
    } else {
        body.to_string()
    };
    write!(s,"{method} {path} HTTP/1.0\r\nHost: 127.0.0.1:{port}\r\nOrigin: http://127.0.0.1:{port}\r\nConnection: close\r\nContent-Type: application/json\r\n{extra}Content-Length: {}\r\n\r\n{data}",data.len()).unwrap();
    let mut bytes = vec![];
    s.read_to_end(&mut bytes).unwrap();
    let end = bytes.windows(4).position(|w| w == b"\r\n\r\n").unwrap();
    (
        String::from_utf8_lossy(&bytes[..end]).into_owned(),
        bytes[end + 4..].to_vec(),
    )
}
fn api(port: u16, m: &str, p: &str, v: Value) -> Value {
    let (h, b) = request(port, m, p, v, "");
    assert!(
        h.contains(" 200 "),
        "{p} {h} {}",
        String::from_utf8_lossy(&b)
    );
    serde_json::from_slice(&b).unwrap()
}
#[test]
fn cached_map_and_wall_without_original() {
    let dir = Fixture::new();
    let album = dir.0.join("album");
    fs::create_dir_all(&album).unwrap();
    let photo = album.join("sample.jpg");
    image::RgbImage::new(960, 480).save(&photo).unwrap();
    let (_srv, port) = launch(&dir.0).unwrap();
    api(port, "POST", "/api/roots", json!({"path":album}));
    let fetch = |url| {
        let (_, bytes) = request(port, "GET", url, Value::Null, "");
        image::load_from_memory(&bytes).unwrap()
    };
    assert_eq!(fetch("/api/thumb/1?size=400&fit=inside").width(), 400);
    let thumbnail = fs::read_dir(dir.0.join("data/thumbs-v2"))
        .unwrap()
        .flatten()
        .find(|e| {
            e.file_name()
                .to_string_lossy()
                .ends_with("thumb-400-true.jpg")
        })
        .unwrap()
        .path();
    fs::write(&thumbnail, b"broken").unwrap();
    assert_eq!(fetch("/api/thumb/1?size=400&fit=inside").width(), 400);
    let wall = "/api/photo-wall/thumb/1?size=128";
    assert_eq!(fetch(wall).width(), 128);
    fs::rename(&photo, dir.0.join("offline.jpg")).unwrap();
    assert_eq!(fetch(wall).width(), 128);
    let motion = fetch("/api/photo-wall/thumb/1?size=192&fit=motion");
    assert_eq!((motion.width(), motion.height()), (400, 200));
    api(
        port,
        "POST",
        "/api/photo-wall/crop",
        json!({"itemId":1,"x":0.8,"y":0.5,"size":1}),
    );
    let cropped = fetch("/api/photo-wall/thumb/1?size=192&fit=motion");
    assert_eq!((cropped.width(), cropped.height()), (192, 192));
    let map = fetch("/api/thumb/1?size=200&fit=inside");
    assert_eq!((map.width(), map.height()), (200, 100));
}

#[test]
fn lifecycle() {
    let dir = Fixture::new();
    let root = dir.0.join("测试 图库");
    let album = root.join("春天");
    fs::create_dir_all(&album).unwrap();
    let path = album.join("一.jpg");
    image::RgbImage::new(100, 50).save(&path).unwrap();
    let (srv, port) = launch(&dir.0).unwrap();
    let get = |p: &str| api(port, "GET", p, Value::Null);
    let post = |p, b| api(port, "POST", p, b);
    let imported = post("/api/roots", json!({"path":root,"background":true}));
    assert_eq!(imported["background"], true);
    let imported = post(
        "/api/imports/complete",
        json!({"importId":imported["importId"]}),
    );
    assert_eq!(imported["state"]["roots"][0]["itemCount"], 1);
    let warm = post("/api/thumbs/atlas/warm", json!({"rootId":1}));
    assert_eq!(warm["job"]["totalPages"], 1);
    let items = get("/api/library/items");
    let item = &items["items"][0];
    assert_eq!(
        PathBuf::from(item["path"].as_str().unwrap())
            .canonicalize()
            .unwrap(),
        path.canonicalize().unwrap()
    );
    assert_eq!(item["width"], 100);
    assert_eq!(get("/api/albums/2/items")["items"][0]["id"], 1);
    assert_eq!(get("/api/walls/albums")["photoWall"][0]["photoCount"], 1);
    assert_eq!(
        post("/api/items/favorite", json!({"ids":[1],"favorite":true}))["state"]["favoriteCount"],
        1
    );
    post("/api/items/rating", json!({"ids":[1],"rating":4}));
    assert_eq!(get("/api/favorites/items")["items"][0]["rating"], 4);
    let (_, bytes) = request(port, "GET", "/api/thumb/1?size=48", Value::Null, "");
    assert_eq!(image::load_from_memory(&bytes).unwrap().width(), 48);
    let (h, b) = request(
        port,
        "GET",
        "/api/file/1",
        Value::Null,
        "Range: bytes=0-9\r\n",
    );
    assert!(h.contains(" 206 "));
    assert_eq!(b, fs::read(&path).unwrap()[..10]);
    let original = fs::read(&path).unwrap();
    post("/api/items/trash", json!({"ids":[1]}));
    assert_eq!(get("/api/state")["trashCount"], 1);
    post("/api/undo", json!({}));
    assert_eq!(get("/api/state")["trashCount"], 0);
    post(
        "/api/items/location",
        json!({"ids":[1],"lat":30.5,"lon":120.4}),
    );
    assert_eq!(get("/api/locations/stream")["items"][0]["gps_lat"], 30.5);
    post("/api/undo", json!({}));
    assert_eq!(get("/api/locations/stream")["items"], json!([]));
    api(
        port,
        "PUT",
        "/api/edit/1",
        json!({"recipe":{"geometry":{"quarterTurns":1}}}),
    );
    let (_, edited) = request(port, "GET", "/api/view/1", Value::Null, "");
    assert_eq!(image::load_from_memory(&edited).unwrap().width(), 1280);
    api(port, "DELETE", "/api/edit/1", Value::Null);
    assert_eq!(original, fs::read(&path).unwrap());
    post(
        "/api/masonry-wall/crop",
        json!({"itemId":1,"ratioKey":"9:16"}),
    );
    assert_eq!(
        get("/api/masonry-wall/photos?albums=2")["items"][0]["masonryCrop"]["ratioKey"],
        "9:16"
    );
    for kind in ["masonry", "filmroll", "mosaic", "photo"] {
        let full = get(&format!("/api/{kind}-wall/photos?albums=2"));
        let batch = get(&format!(
            "/api/library/batch?after=0&end=1&wall={kind}-wall"
        ));
        assert_eq!(
            full["items"][0], batch["items"][0],
            "{kind} batch must preserve crops"
        );
    }
    let (_, data) = request(
        port,
        "GET",
        "/api/masonry-wall/thumb/1?size=18",
        Value::Null,
        "",
    );
    assert_eq!(image::load_from_memory(&data).unwrap().height(), 32);
    drop(srv);
    let (_srv, port) = launch(&dir.0).unwrap();
    assert_eq!(
        api(port, "GET", "/api/favorites/items", Value::Null)["items"][0]["rating"],
        4
    );
}
#[test]
fn local_only() {
    let dir = Fixture::new();
    let (_srv, port) = launch(&dir.0).unwrap();
    for (path, extra) in [
        ("/api/state", "Origin: https://example.org\r\n"),
        ("/api/state", "Sec-Fetch-Site: cross-site\r\n"),
        ("/%2e%2e%5cpackage.json", ""),
    ] {
        let (h, _) = request(port, "GET", path, Value::Null, extra);
        assert!(!h.contains(" 200 "));
    }
}

#[test]
fn cancel_rolls_back() {
    let dir = Fixture::new();
    let root = dir.0.join("图库");
    fs::create_dir_all(&root).unwrap();
    let (_srv, port) = launch(&dir.0).unwrap();
    let task = api(
        port,
        "POST",
        "/api/roots",
        json!({"path":root,"background":true}),
    );
    let result = api(
        port,
        "POST",
        "/api/imports/cancel",
        json!({"importId":task["importId"]}),
    );
    assert_eq!(result["state"]["roots"], json!([]));
}

#[test]
#[ignore = "Requires the original Node backend for comparison only"]
fn parity() {
    let fixture = Fixture::new();
    let (_service, port) = launch(&fixture.0).unwrap();
    let status = std::process::Command::new("node")
        .arg("parity.cjs")
        .arg(port.to_string())
        .arg(&fixture.0)
        .status()
        .unwrap();
    assert!(status.success());
}

#[test]
fn numbered_swap_and_conflict() {
    let dir = Fixture::new();
    let root = dir.0.join("编号");
    fs::create_dir(&root).unwrap();
    let a = root.join("a.jpg");
    let b = root.join("b.jpg");
    image::RgbImage::new(40, 30).save(&a).unwrap();
    image::RgbImage::new(90, 60).save(&b).unwrap();
    let (first, second) = (fs::read(&a).unwrap(), fs::read(&b).unwrap());
    let (_service, port) = launch(&dir.0).unwrap();
    api(port, "POST", "/api/roots", json!({"path":root}));
    let route = "/api/items/rename-numbered";
    let (head, _) = request(
        port,
        "POST",
        route,
        json!({"entries":[{"id":1,"baseName":"b"},{"id":2,"baseName":"b"}]}),
        "",
    );
    assert!(head.contains(" 400 "));
    assert_eq!(fs::read(&a).unwrap(), first);
    api(
        port,
        "POST",
        route,
        json!({"entries":[{"id":1,"baseName":"b"},{"id":2,"baseName":"a"}]}),
    );
    assert_eq!(fs::read(&a).unwrap(), second);
    assert_eq!(fs::read(&b).unwrap(), first);
}
#[test]
fn refresh_tracks_offline_library() {
    let dir = Fixture::new();
    let root = dir.0.join("photos");
    fs::create_dir(&root).unwrap();
    let (_service, port) = launch(&dir.0).unwrap();
    api(port, "POST", "/api/roots", json!({"path":root}));
    let refresh = || api(port, "POST", "/api/covers/refresh", json!({}));
    assert_eq!(refresh()["changed"], false);
    image::RgbImage::new(64, 80)
        .save(root.join("new.jpg"))
        .unwrap();
    let result = refresh();
    assert_eq!(result["state"]["roots"][0]["itemCount"], 1);
    assert_eq!(refresh()["changed"], false);
    let forced = api(port, "POST", "/api/covers/refresh?force=1", json!({}));
    assert_eq!(forced["warmed"], 2);
    fs::rename(&root, dir.0.join("away")).unwrap();
    let offline = refresh();
    assert_eq!(offline["failures"].as_array().unwrap().len(), 1);
    assert_eq!(offline["state"]["roots"][0]["itemCount"], 1);
}

#[test]
fn progressive_import() {
    let dir = Fixture::new();
    let root = dir.0.join("中文 图库");
    let sample = dir.0.join("sample.jpg");
    image::RgbImage::new(160, 90).save(&sample).unwrap();
    let folders = if std::env::var_os("FOTORA_LARGE_TEST").is_some() {
        80
    } else {
        8
    };
    for i in 0..folders {
        let folder = root.join(format!("相册 {i}"));
        fs::create_dir_all(&folder).unwrap();
        for j in 0..128 {
            fs::copy(&sample, folder.join(format!("{j}.jpg"))).unwrap();
        }
    }
    let (_srv, port) = launch(&dir.0).unwrap();
    let start = std::time::Instant::now();
    let job = api(
        port,
        "POST",
        "/api/roots",
        json!({"path":root,"background":true}),
    );
    let mut visible = false;
    loop {
        let scan = api(port, "GET", "/api/scan?rootId=1", Value::Null);
        if scan["running"] != true {
            assert_eq!(scan["phase"], "done", "{scan}");
            break;
        }
        if !visible
            && api(port, "GET", "/api/state", Value::Null)["roots"][0]["itemCount"]
                .as_i64()
                .unwrap_or(0)
                > 0
        {
            visible = true;
            eprintln!("visible {:?}", start.elapsed());
        }
        assert!(start.elapsed().as_secs() < 120);
        std::thread::sleep(std::time::Duration::from_millis(40));
    }
    let result = api(
        port,
        "POST",
        "/api/imports/complete",
        json!({"importId":job["importId"]}),
    );
    eprintln!("total {:?} progressive={visible}", start.elapsed());
    assert_eq!(result["state"]["roots"][0]["itemCount"], folders * 128);
    for pass in ["cold", "warm"] {
        let start = std::time::Instant::now();
        for id in 1..=32 {
            let (h, b) = request(
                port,
                "GET",
                &format!("/api/thumb/{id}?size=128&fit=inside"),
                Value::Null,
                "",
            );
            assert!(h.contains(" 200 ") && b.starts_with(&[255, 216]));
        }
        eprintln!("{pass} 32 thumbnails {:?}", start.elapsed());
    }
    assert!(visible);
    let db = rusqlite::Connection::open(dir.0.join("data/library-v2.db")).unwrap();
    db.execute_batch("UPDATE items SET gps_lat=31.2,gps_lon=121.4,taken_at=id WHERE id<=513;")
        .unwrap();
    let mut cursor = 0;
    for count in [250, 250, 13] {
        let page = api(
            port,
            "GET",
            &format!("/api/locations/stream?after={cursor}&limit=250"),
            Value::Null,
        );
        let list = page["items"].as_array().unwrap();
        assert_eq!(list.len(), count);
        assert_eq!(list[0]["id"], cursor + 1);
        cursor += count;
        assert_eq!(page["nextAfter"], cursor);
        assert_eq!(page["complete"], cursor == 513);
    }
}

#[test]
fn cancel_after_publish_preserves_previous_root() {
    let dir = Fixture::new();
    let original = dir.0.join("original");
    let root = dir.0.join("new");
    fs::create_dir_all(&original).unwrap();
    fs::create_dir_all(&root).unwrap();
    let sample = original.join("sample.jpg");
    image::RgbImage::new(120, 60).save(&sample).unwrap();
    for i in 0..130 {
        fs::copy(&sample, root.join(format!("{i}.jpg"))).unwrap();
    }
    let (_srv, port) = launch(&dir.0).unwrap();
    api(port, "POST", "/api/roots", json!({"path":original}));
    let job = api(
        port,
        "POST",
        "/api/roots",
        json!({"path":root,"background":true}),
    );
    let start = std::time::Instant::now();
    while api(port, "GET", "/api/scan?rootId=2", Value::Null)["browsable"] != true {
        assert!(start.elapsed().as_secs() < 20);
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    let batch = api(
        port,
        "GET",
        "/api/library/batch?after=1&end=65",
        Value::Null,
    );
    assert_eq!(batch["items"].as_array().unwrap().len(), 64);
    assert_eq!(
        api(port, "GET", "/api/locations/stream", Value::Null)["complete"],
        false
    );
    let db = rusqlite::Connection::open(dir.0.join("data/library-v2.db")).unwrap();
    db.busy_timeout(std::time::Duration::from_millis(300))
        .unwrap();
    db.execute("UPDATE items SET rating=5 WHERE id=1", [])
        .unwrap();
    let response = api(
        port,
        "POST",
        "/api/imports/cancel",
        json!({"importId":job["importId"]}),
    );
    assert_eq!(response["state"]["activeRootId"], 1);
    assert_eq!(response["state"]["roots"].as_array().unwrap().len(), 1);
    assert_eq!(
        api(port, "GET", "/api/library/items", Value::Null)["items"][0]["rating"],
        5
    );
    for table in ["items", "albums", "directory_snapshots"] {
        let n: i64 = db
            .query_row(
                &format!("SELECT count(*) FROM {table} WHERE root_id=2"),
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(n, 0);
    }
    assert_eq!(fs::read_dir(root).unwrap().count(), 130);
}

#[test]
fn interrupted_import_resumes_pending_metadata() {
    let dir = Fixture::new();
    let root = dir.0.join("resume");
    fs::create_dir_all(&root).unwrap();
    image::RgbImage::new(81, 40)
        .save(root.join("one.jpg"))
        .unwrap();
    fs::write(root.join("broken.jpg"), b"invalid").unwrap();
    {
        let (_srv, port) = launch(&dir.0).unwrap();
        api(port, "POST", "/api/roots", json!({"path":root}));
        let db = rusqlite::Connection::open(dir.0.join("data/library-v2.db")).unwrap();
        db.execute_batch("UPDATE roots SET snapshot_at=NULL,import_id='native-pending'; UPDATE items SET width=NULL,meta_state='pending',rating=4").unwrap();
    }
    let (_srv, port) = launch(&dir.0).unwrap();
    assert_eq!(
        api(port, "GET", "/api/state", Value::Null)["scan"]["phase"],
        "interrupted"
    );
    api(port, "POST", "/api/roots", json!({"path":root}));
    let result = api(port, "GET", "/api/library/items", Value::Null);
    let items = result["items"].as_array().unwrap();
    assert_eq!(items.len(), 2);
    assert!(items.iter().any(|i| i["width"] == 81 && i["rating"] == 4));
}

#[test]
fn completed_import_warms_unseen_pages_without_a_webview() {
    let dir = Fixture::new();
    let root = dir.0.join("离屏 图库");
    fs::create_dir_all(&root).unwrap();
    let sample = dir.0.join("sample.jpg");
    image::RgbImage::new(480, 240).save(&sample).unwrap();
    for n in 0..129 {
        fs::copy(&sample, root.join(format!("{n:03}.jpg"))).unwrap();
    }
    let (_srv, port) = launch(&dir.0).unwrap();
    let job = api(
        port,
        "POST",
        "/api/roots",
        json!({"path":root,"background":true}),
    );
    api(
        port,
        "POST",
        "/api/imports/complete",
        json!({"importId":job["importId"]}),
    );
    let start = std::time::Instant::now();
    // No thumbnail, gallery or POST warm request. Only observe worker progress.
    loop {
        let info = api(port, "GET", "/api/thumbs/atlas/warm", Value::Null);
        let status = &info["job"];
        if status["status"] != "running" {
            assert_eq!(status["status"], "done", "{info}");
            assert_eq!(status["completedPages"], 3);
            assert_eq!(status["processedItems"], 129);
            assert_eq!(status["failedItems"], 0);
            break;
        }
        assert!(start.elapsed().as_secs() < 45, "{info}");
        std::thread::sleep(std::time::Duration::from_millis(80));
    }
    let files: Vec<_> = fs::read_dir(dir.0.join("data/thumbs-v2"))
        .unwrap()
        .flatten()
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect();
    for suffix in ["48-true", "48-false", "192-true", "400-true"] {
        assert_eq!(
            files
                .iter()
                .filter(|f| f.ends_with(&format!("-thumb-{suffix}.jpg")))
                .count(),
            129
        );
    }
    eprintln!("unseen 129 photos, 516 cache entries {:?}", start.elapsed());
    fs::rename(&root, dir.0.join("offline")).unwrap();
    let (_, bytes) = request(
        port,
        "GET",
        "/api/thumb/129?size=192&fit=inside",
        Value::Null,
        "",
    );
    assert_eq!(image::load_from_memory(&bytes).unwrap().width(), 192);
}

#[test]
fn display_sizes_fit_the_work_area() {
    for width in [1024, 1280, 1366, 1536, 1920, 2560, 3440, 3840] {
        for height in [480, 672, 720, 728, 912, 1020, 1380, 2064] {
            for scale in [1., 1.25, 1.5, 1.75, 2., 2.25, 2.5] {
                let (x, y) = initial_size(width, height, scale);
                assert!(x <= 1534. && y <= 951.);
                assert!(x * scale <= width as f64 && y * scale <= height as f64);
            }
        }
    }
}

#[test]
fn polish_workflows() {
    let dir = Fixture::new();
    let root = dir.0.join("图库");
    let folder = root.join("山水");
    fs::create_dir_all(&folder).unwrap();
    image::RgbImage::new(160, 100)
        .save(folder.join("a.jpg"))
        .unwrap();
    let (_srv, port) = launch(&dir.0).unwrap();
    let post = |p, b| api(port, "POST", p, b);
    let get = |p| api(port, "GET", p, Value::Null);
    let job = post("/api/roots", json!({"path":root,"background":true}));
    for _ in 0..300 {
        let scan = get("/api/scan?rootId=1");
        if scan["running"] == false {
            assert_eq!(
                scan["summary"],
                json!({"photos":1,"videos":0,"existing":0,"failed":[]})
            );
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(30));
    }
    post("/api/imports/complete", json!({"importId":job["importId"]}));
    let change = post("/api/albums/2/remove-items", json!({"ids":[1]}));
    assert_eq!(change["changed"], 1);
    assert_eq!(get("/api/albums/2/items")["items"], json!([]));
    let rev = change["operationRevision"].as_i64().unwrap();
    assert!(
        !request(port, "POST", "/api/undo", json!({"revision":rev-1}), "")
            .0
            .contains(" 200 ")
    );
    post("/api/undo", json!({"revision":rev}));
    assert_eq!(get("/api/albums/2/items")["items"][0]["id"], 1);
    let stats = get("/api/storage");
    assert_eq!(stats["limit"], 4);
    assert!(stats["database"].as_u64().unwrap() > 0);
    assert_eq!(
        post("/api/storage", json!({"action":"limit","limit":2}))["limit"],
        2
    );
    let thumbs = dir.0.join("data/thumbs-v2");
    fs::create_dir_all(&thumbs).unwrap();
    fs::write(thumbs.join("1-stale-thumb-48.jpg"), b"obsolete").unwrap();
    fs::write(thumbs.join("unrelated.jpg"), b"safe").unwrap();
    let cleaned = post("/api/storage", json!({"action":"clean"}));
    assert_eq!(cleaned["removed"], 1);
    assert!(thumbs.join("unrelated.jpg").exists());
    post("/api/storage", json!({"action":"rebuild","rootId":1}));
    let moved = dir.0.join("移动后");
    fs::rename(&root, &moved).unwrap();
    post(
        "/api/roots/relocate",
        json!({"id":1,"old":get("/api/state")["roots"][0]["path"],"path":moved}),
    );
    assert_eq!(
        get("/api/albums/2/items")["items"][0]["path"],
        json!(moved
            .join("山水/a.jpg")
            .canonicalize()
            .unwrap()
            .to_str()
            .unwrap()
            .trim_start_matches(r"\\?\"))
    );
}

#[test]
fn cache_cleanup_is_selective() {
    let dir = Fixture::new();
    let (_srv, port) = launch(&dir.0).unwrap();
    let root = dir.0.join("data");
    let files = [
        ("clearPosters", "media/1-2-poster.jpg"),
        ("clearPreviews", "media/1-2-avc-copy.mp4"),
        ("clearThumbs", "thumbs-v2/1-2-thumb-48.jpg"),
    ];
    for (_, name) in files {
        let path = root.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, b"cache").unwrap();
    }
    let keep = root.join("media/unrelated.jpg");
    fs::write(&keep, b"keep").unwrap();
    for (i, (action, _)) in files.iter().enumerate() {
        let stats = api(port, "POST", "/api/storage", json!({"action":action}));
        assert_eq!(stats["removed"], 1);
        for (j, (_, name)) in files.iter().enumerate() {
            assert_eq!(root.join(name).exists(), j > i);
        }
        assert!(keep.exists());
    }
}

#[test]
fn mislabelled_jpeg_is_reported_and_can_be_repaired() {
    let dir = Fixture::new();
    let root = dir.0.join("import-retry");
    fs::create_dir(&root).unwrap();
    let broken = root.join("broken.jpg");
    fs::write(&broken, b"not a photo").unwrap();
    image::RgbImage::new(30, 20).save(root.join("good.jpg")).unwrap();
    let (_srv, port) = launch(&dir.0).unwrap();
    let post = |path, body| api(port, "POST", path, body);
    let job = post("/api/roots", json!({"path":root,"background":true}));
    let id = job["root"]["id"].as_i64().unwrap();
    let start = std::time::Instant::now();
    let failed = loop {
        let scan = api(port, "GET", &format!("/api/scan?rootId={id}"), Value::Null);
        if scan["running"] == false {
            break scan["summary"]["failed"].clone();
        }
        assert!(start.elapsed().as_secs() < 20);
        std::thread::sleep(std::time::Duration::from_millis(40));
    };
    post("/api/imports/complete", json!({"importId":job["importId"]}));
    assert_eq!(failed.as_array().unwrap().len(), 1);
    assert_eq!(failed[0]["name"], "broken.jpg");
    let retry = || post("/api/metadata/retry", json!({"rootId":id,"ids":[failed[0]["id"]]}));
    assert_eq!(retry()["failed"], failed);
    image::RgbImage::new(73, 41).save(&broken).unwrap();
    assert_eq!(retry()["failed"], json!([]));
    let items = api(port, "GET", "/api/library/items", Value::Null);
    assert_eq!(items["items"].as_array().unwrap().len(), 2);
    assert!(items["items"].as_array().unwrap().iter().any(|i|
        i["id"] == failed[0]["id"] && i["width"] == 73 && i["height"] == 41));
}
