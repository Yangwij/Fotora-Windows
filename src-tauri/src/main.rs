#![cfg_attr(not(test), windows_subsystem = "windows")]

mod backend;
mod viewer_health;
mod photo_worker;
use backend::launch;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
const RESTORE_KEYS: [&str; 2] = ["Ctrl+3", "Alt+W"];
fn restore_window(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = fit_window(&w, false, 0.);
        let _ = w.set_focus();
    }
    app.remove_tray_by_id("fotora");
    for key in RESTORE_KEYS {
        if app.global_shortcut().is_registered(key) {
            let _ = app.global_shortcut().unregister(key);
        }
    }
}
fn register_restore(app: &tauri::AppHandle) {
    for key in RESTORE_KEYS {
        let _ = app.global_shortcut().on_shortcut(key, |app, _, event| {
            if event.state == ShortcutState::Pressed {
                restore_window(app);
            }
        });
    }
}
static WINDOW: std::sync::OnceLock<WebviewWindow> = std::sync::OnceLock::new();
use serde_json::{json, Value};
use std::{fs, io, path::PathBuf};
use tauri::Manager;
use tauri::{LogicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
// Keep monitor origins in physical pixels, including negative coordinates.
fn initial_size(width: u32, height: u32, scale: f64) -> (f64, f64) {
    let fit = |px: u32, preferred: f64| ((px as f64 / scale) - 16.).floor().max(1.).min(preferred);
    (fit(width, 1534.), fit(height, 951.))
}
fn fit_window(w: &WebviewWindow, initial: bool, delta: f64) -> tauri::Result<()> {
    if w.is_fullscreen()? || w.is_maximized()? || w.is_minimized()? {
        return Ok(());
    }
    let Some(m) = (if initial {
        w.primary_monitor()?
    } else {
        w.current_monitor()?
    })
    .or(w.primary_monitor()?) else {
        return Ok(());
    };
    let area = m.work_area();
    let scale = m.scale_factor();
    let (aw, ah) = (area.size.width, area.size.height);
    if aw == 0 || ah == 0 {
        return Ok(());
    }
    let (width, height) = initial_size(aw, ah, scale);
    let min = tauri::PhysicalSize::new(
        (640. * scale).round().min(aw as f64) as u32,
        (400. * scale).round().min(ah as f64) as u32,
    );
    w.set_min_size(Some(min))?;
    let size = w.inner_size()?;
    let pos = w.outer_position()?;
    let target = if initial {
        tauri::PhysicalSize::new(
            (width * scale).round() as u32,
            (height * scale).round() as u32,
        )
    } else {
        tauri::PhysicalSize::new(
            size.width,
            (size.height as f64 + delta * scale).round() as u32,
        )
    };
    let target = tauri::PhysicalSize::new(
        target.width.clamp(min.width, aw),
        target.height.clamp(min.height, ah),
    );
    let (left, top) = (area.position.x, area.position.y);
    let (dx, dy) = ((aw - target.width) as i32, (ah - target.height) as i32);
    let next = if initial {
        tauri::PhysicalPosition::new(left + dx / 2, top + dy / 2)
    } else {
        tauri::PhysicalPosition::new(
            pos.x.clamp(left, left + dx),
            (pos.y
                + if delta == 0. {
                    0
                } else {
                    size.height as i32 - target.height as i32
                })
            .clamp(top, top + dy),
        )
    };
    if size != target {
        w.set_size(target)?;
    }
    if pos != next {
        w.set_position(next)?;
    }
    Ok(())
}
struct Preview {
    controls: std::sync::Mutex<bool>,
    shown: std::sync::atomic::AtomicBool,
    origin: String,
    directory: PathBuf,
}

#[tauri::command]
async fn desktop(
    window: WebviewWindow,
    state: tauri::State<'_, Preview>,
    action: String,
    args: Value,
) -> Result<Value, String> {
    if matches!(
        action.as_str(),
        "sharpSelect" | "sharpDisable" | "sharpStatus" | "copyItems" | "exportItems" | "cancelExport"
    ) {
        if window
            .url()
            .map_err(|e| e.to_string())?
            .origin()
            .ascii_serialization()
            != state.origin
        {
            return Err("Unexpected origin".into());
        }
        let directory = state.directory.clone();
        return tauri::async_runtime::spawn_blocking(move || {
            if action.starts_with("sharp"){return backend::sharp::setup(&directory,&action);}
            backend::export::run(&window, &directory, &action, args).map_err(|e| e.to_string())
        })
        .await
        .map_err(|e| e.to_string())?;
    }
    handle(&window, &state, &action, args).map_err(|err| err.to_string())
}

fn handle(
    w: &WebviewWindow,
    state: &Preview,
    action: &str,
    args: Value,
) -> Result<Value, Box<dyn std::error::Error>> {
    if w.url()?.origin().ascii_serialization() != state.origin {
        return Err("Unexpected origin".into());
    }
    let settings = state.directory.join("preferences.json");
    match action {
        "viewerHealth" => {
            if let Some(code) = args.as_str().filter(|s| s.len() <= 48 && s.bytes().all(|b| b.is_ascii_lowercase() || b == b'-')) {
                viewer_health::log(&state.directory, code);
            }
        }
        "sharpCursor" => {
            let cursor = w.cursor_position()?;
            let monitor = w.current_monitor()?.ok_or("No current monitor")?;
            let origin = monitor.position();
            let size = monitor.size();
            return Ok(serde_json::json!([
                (cursor.x - origin.x as f64) / size.width.max(1) as f64,
                (cursor.y - origin.y as f64) / size.height.max(1) as f64
            ]));
        }
        "fitDisplay" => {
            if !(std::env::args().any(|a| a == "--smoke-test")
                && std::env::args().any(|a| a == "--display-probe"))
            {
                fit_window(w, false, 0.)?;
            }
        }
        "controls" => {
            let hidden = args == "hidden";
            let mut previous = state.controls.lock().map_err(|_| "控件状态异常")?;
            if hidden != *previous && !w.is_maximized()? && !w.is_fullscreen()? {
                fit_window(w, false, if hidden { -32. } else { 32. })?;
            }
            *previous = hidden;
        }
        "ready" => {
            if !state.shown.swap(true, std::sync::atomic::Ordering::AcqRel) {
                w.show()?;
                w.set_focus()?;
            }
        }
        "minimize" => w.minimize()?,
        "close" => w.close()?,
        "clear" => {
            fs::write(state.directory.join("clear-on-start"), b"1")?;
            w.app_handle().exit(0);
        }
        "displayProbe" if std::env::args().any(|a| a == "--smoke-test") => {
            if !std::env::args().any(|a| a == "--display-probe") {
                return Ok(Value::Null);
            }
            let [width, height, scale]: [f64; 3] = serde_json::from_value(args)?;
            let (x, y) = initial_size(width as u32, height as u32, scale);
            let physical_width = (x * scale).round() as u32;
            let physical_height = (y * scale).round() as u32;
            w.set_min_size(Some(tauri::PhysicalSize::new(1u32, 1u32)))?;
            w.set_size(tauri::PhysicalSize::new(physical_width, physical_height))?;
            w.set_zoom(scale / w.scale_factor()?)?;
            return Ok(json!([x, y]));
        }
        "smokeFixture" if std::env::args().any(|arg| arg == "--smoke-test") => {
            if !std::env::args().any(|arg| arg == "--import-probe") {
                return Ok(Value::Null);
            }
            let root = state.directory.join("测试 图库");
            if std::env::args().any(|arg| arg == "--media-probe") {
                use std::os::windows::process::CommandExt;
                fs::create_dir_all(&root)?;
                let ffmpeg = backend::root().join(backend::FFMPEG);
                let fixtures = [
                    (
                        "large.jpg",
                        "testsrc2=s=8000x5000:r=1",
                        ["-frames:v", "1", "-q:v", "3"],
                    ),
                    (
                        "direct.mp4",
                        "testsrc2=s=640x480:r=24",
                        ["-t", "4", "-c:v", "libx264"],
                    ),
                    (
                        "legacy.avi",
                        "testsrc2=s=640x480:r=24",
                        ["-t", "4", "-c:v", "mpeg4"],
                    ),
                ];
                for (name, input, args) in fixtures {
                    let status = std::process::Command::new(&ffmpeg)
                        .creation_flags(0x08000000)
                        .args(["-v", "error", "-nostdin", "-f", "lavfi", "-i", input])
                        .args(args)
                        .arg(root.join(name))
                        .status()?;
                    if !status.success() {
                        return Err("media fixture failed".into());
                    }
                }
                return Ok(json!({"path":root,"media":true}));
            }
            if std::env::args().any(|arg| arg == "--experience-probe") {
                for i in 0..2 {
                    let folder = root.join(format!("QA{i}"));
                    fs::create_dir_all(&folder)?;
                    for j in 0..14 {
                        image::RgbImage::from_pixel(960,640,image::Rgb([50+i*100,60+j*10,180]))
                            .save(folder.join(format!("{j}.jpg")))?;
                    }
                }
                fs::write(root.join("broken.jpg"),b"not a photo")?;
                return Ok(json!({"path":root,"experience":true}));
            }
            let sample = state.directory.join("sample.jpg");
            let drag = std::env::args().any(|a| a == "--drag-probe");
            let (width, height) = if drag { (1280, 720) } else { (160, 90) };
            image::RgbImage::from_pixel(width, height, image::Rgb([50u8, 140, 200]))
                .save(&sample)?;
            if std::env::args().any(|arg| arg == "--gps-probe") {
                use std::os::windows::process::CommandExt;
                let tool = backend::root().join("vendor/exiftool/exiftool.exe");
                let status = std::process::Command::new(tool)
                    .creation_flags(0x08000000)
                    .args([
                        "-overwrite_original",
                        "-GPSLatitude=31.23",
                        "-GPSLongitude=121.47",
                        "-GPSLatitudeRef=N",
                        "-GPSLongitudeRef=E",
                    ])
                    .arg(&sample)
                    .status()?;
                if !status.success() {
                    return Err("GPS fixture failed".into());
                }
            }
            let folders = if std::env::args().any(|a| a.starts_with("--wall-probe=")) {
                16
            } else {
                8
            };
            for i in 0..folders {
                let folder = root.join(format!("相册 {i}"));
                fs::create_dir_all(&folder)?;
                for j in 0..128 {
                    fs::copy(&sample, folder.join(format!("{j}.jpg")))?;
                }
            }
            let wall =
                std::env::args().find_map(|a| a.strip_prefix("--wall-probe=").map(str::to_owned));
            let cycles = std::env::args()
                .find_map(|a| a.strip_prefix("--cycles=")?.parse::<usize>().ok())
                .unwrap_or(0)
                .min(500);
            return Ok(
                json!({"path":root,"wall":wall,"cycles":cycles,"drag":drag,"count":folders*128,"manual":std::env::args().any(|a|a=="--manual-probe")}),
            );
        }
        "fixtureMove" if std::env::args().any(|a| a=="--smoke-test") && std::env::args().any(|a| a=="--experience-probe")=>{
            let original=state.directory.join("测试 图库");
            let moved=state.directory.join("新位置");
            // A background thumbnail reader can still be closing the last
            // fixture file on Windows. Retry only transient sharing failures.
            for attempt in 0..40 {
                match fs::rename(&original, &moved) {
                    Ok(()) => break,
                    Err(e) if attempt < 39 && matches!(e.raw_os_error(), Some(5 | 32)) => {
                        std::thread::sleep(std::time::Duration::from_millis(100));
                    }
                    Err(e) => return Err(e.into()),
                }
            }
            return Ok(json!({"path":moved}));
        }
        "smoke" if std::env::args().any(|arg| arg == "--smoke-test") => {
            println!("FOTORA_SMOKE={args}");
            w.close()?;
        }
        "maximized" => return Ok(json!(w.is_maximized()?)),
        "fullscreen" => return Ok(json!(w.is_fullscreen()?)),
        "toggleMaximize" => {
            let maximized = !w.is_maximized()?;
            if maximized {
                w.maximize()?
            } else {
                w.unmaximize()?
            }
            return Ok(json!({"ok":true,"maximized": maximized}));
        }
        "toggleFullscreen" => {
            let fullscreen = !w.is_fullscreen()?;
            w.set_fullscreen(fullscreen)?;
            return Ok(json!({"fullscreen": fullscreen}));
        }
        "position" => {
            let p = w.outer_position()?.to_logical::<f64>(w.scale_factor()?);
            return Ok(json!([p.x, p.y]));
        }
        "move" => {
            let [x, y]: [f64; 2] = serde_json::from_value(args)?;
            w.set_position(LogicalPosition::new(x, y))?;
        }
        "directory" => return Ok(json!(state.directory)),
        "settings" => {
            return match fs::read(settings) {
                Ok(bytes) => Ok(serde_json::from_slice(&bytes)?),
                Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(json!({})),
                Err(e) => Err(e.into()),
            }
        }
        "save" if args.is_object() => {
            let tmp = settings.with_extension("tmp");
            fs::write(&tmp, serde_json::to_vec_pretty(&args)?)?;
            fs::rename(tmp, settings)?;
        }
        _ => return Err("Unknown desktop action".into()),
    }
    Ok(json!({"ok": true}))
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    if std::env::args_os().nth(1).as_deref() == Some(std::ffi::OsStr::new("--photo-worker")) {
        return photo_worker::run();
    }
    let result = run();
    if let Err(error) = &result {
        if !std::env::args().any(|a| a == "--smoke-test") {
            rfd::MessageDialog::new()
                .set_title("Fotora 启动失败")
                .set_description(format!(
                    "{}\n\n请检查程序资源、Windows WebView2 Runtime 和本地数据目录的访问权限。",
                    error
                ))
                .show();
        }
    }
    result
}

fn webview2_installed() -> bool {
    // Query the WebView2 loader directly, independent of registry view and install scope.
    !cfg!(target_os = "windows")
        || tauri::webview_version().is_ok_and(|version| !version.trim().is_empty())
}

fn ensure_webview2() -> Result<(), Box<dyn std::error::Error>> {
    if webview2_installed() {
        return Ok(());
    }
    // This build never attempts to install dependencies over the network.
    Err("此电脑缺少 Microsoft Edge WebView2 Runtime。请使用离线安装包安装后重启 Fotora。".into())
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    ensure_webview2()?;
    let base = backend::root();
    let missing: Vec<_> = [
        "web/index.html",
        "web/styles.css",
        "web/app.js",
        "web/window-controls.js",
        "web/photo-wall/index.html",
        "web/photo-wall/import-stream.js",
        backend::FFMPEG,
        "vendor/exiftool/exiftool.exe",
        "vendor/dnglab/dnglab.exe",
    ]
    .into_iter()
    .filter(|p| !base.join(p).is_file())
    .collect();
    if !missing.is_empty() {
        let reason = format!(
            "资源目录 {} 缺少 {}。请保留完整的 web、assets、vendor 目录，和程序一起复制。",
            base.display(),
            missing.join("、")
        );
        return Err(reason.into());
    }
    let smoke = std::env::args().any(|arg| arg == "--smoke-test");
    if smoke {
        println!("FOTORA_RESOURCES={}", base.display());
    }
    let directory = if smoke {
        std::env::temp_dir().join(format!(
            "fotora-smoke-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)?
                .as_nanos()
        ))
    } else {
        PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("Missing LOCALAPPDATA")?)
            .join("Fotora Base")
    };
    let marker = directory.join("clear-on-start");
    if marker.is_file() {
        let data = directory.join("data");
        for file in [
            directory.join("preferences.json"),
            data.join("library-v2.db"),
            data.join("library-v2.db-wal"),
            data.join("library-v2.db-shm"),
        ] {
            if file.is_file() {
                fs::remove_file(file)?;
            }
        }
        let cache = data.join("media");
        if cache.is_dir() && !cache.is_symlink() && !data.is_symlink() {
            for entry in fs::read_dir(cache)? {
                let entry = entry?;
                let name = entry.file_name();
                let name = name.to_string_lossy();
                if entry.file_type()?.is_file()
                    && name
                        .split('-')
                        .take(5)
                        .filter(|s| s.parse::<i64>().is_ok())
                        .count()
                        == 5
                    && (name.ends_with(".jpg") || name.ends_with(".mp4"))
                {
                    fs::remove_file(entry.path())?;
                }
            }
        }
        fs::remove_file(marker)?;
    }
    let (_service, port) = launch(&directory)?;
    let origin = format!("http://127.0.0.1:{port}");
    let mut context = tauri::generate_context!();
    context.config_mut().build.dev_url = Some(origin.parse()?);
    context.config_mut().build.frontend_dist =
        Some(tauri::utils::config::FrontendDist::Url(origin.parse()?));

    let code = tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(Preview {
            directory,
            controls: std::sync::Mutex::new(false),
            shown: std::sync::atomic::AtomicBool::new(
                smoke && !std::env::args().any(|a| a == "--manual-probe"),
            ),
            origin: origin.clone(),
        })
        .invoke_handler(tauri::generate_handler![desktop])
        .setup(move |app| {
            let (width, height) = app
                .primary_monitor()?
                .map(|m| {
                    initial_size(
                        m.work_area().size.width,
                        m.work_area().size.height,
                        m.scale_factor(),
                    )
                })
                .unwrap_or((900., 600.));
            let window =
                WebviewWindowBuilder::new(app, "main", WebviewUrl::External(origin.parse()?))
                    .title("Fotora")
                    .inner_size(width, height)
                    .center()
                    .decorations(false)
                    .visible(false)
                    .initialization_script(if smoke {
                        concat!(
                            include_str!("../layout-probe.js"),
                            "\n",
                            include_str!("../smoke.js"),"\n",include_str!("../experience.js")
                        )
                    } else {
                        ""
                    })
                    .on_navigation(move |url| url.origin().ascii_serialization() == origin)
                    .initialization_script(include_str!("../bridge.js"))
                    .build()?;
            fit_window(&window, true, 0.)?;
            let _ = WINDOW.set(window.clone());
            viewer_health::observe(&window, app.state::<Preview>().directory.clone());
            if !smoke {
                let fallback = window.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(30));
                    if !fallback
                        .state::<Preview>()
                        .shown
                        .swap(true, std::sync::atomic::Ordering::AcqRel)
                    {
                        let _ = fallback.show();
                    }
                });
                let _ = app
                    .global_shortcut()
                    .on_shortcut("Ctrl+1", |app, _, event| {
                        if event.state != ShortcutState::Pressed {
                            return;
                        }
                        if let Some(w) = app.get_webview_window("main") {
                            if w.is_minimized().unwrap_or(false) || !w.is_visible().unwrap_or(true)
                            {
                                restore_window(app)
                            } else {
                                let _ = w.minimize();
                            }
                        }
                    });
                let app_handle = app.handle().clone();
                let prefs = app.state::<Preview>().directory.join("preferences.json");
                let main = window.clone();
                window.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        let tray = fs::read(&prefs)
                            .ok()
                            .and_then(|v| serde_json::from_slice::<Value>(&v).ok())
                            .is_some_and(|v| v["closeWindowBehavior"] == "tray");
                        if !tray {
                            return;
                        }
                        if app_handle.tray_by_id("fotora").is_none() {
                            let Some(icon) = app_handle.default_window_icon() else {
                                return;
                            };
                            let built = tauri::tray::TrayIconBuilder::with_id("fotora")
                                .icon(icon.clone())
                                .tooltip("Fotora")
                                .on_tray_icon_event(|tray, event| {
                                    if let tauri::tray::TrayIconEvent::Click {
                                        button_state: tauri::tray::MouseButtonState::Up,
                                        ..
                                    } = event
                                    {
                                        restore_window(tray.app_handle());
                                    }
                                })
                                .build(&app_handle);
                            if built.is_err() {
                                return;
                            }
                        }
                        if main.hide().is_ok() {
                            register_restore(&app_handle);
                            api.prevent_close();
                        }
                    }
                });
            }
            Ok(())
        })
        .build(context)?
        .run_return(|_, _| {});
    if code != 0 {
        return Err(format!("Exit {code}").into());
    }
    Ok(())
}

#[cfg(test)]
mod tests;
