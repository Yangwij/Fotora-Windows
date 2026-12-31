use std::{
    fs,
    io::Write,
    path::Path,
    sync::Mutex,
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use webview2_com::{Microsoft::Web::WebView2::Win32::*, ProcessFailedEventHandler};

// Fixed event names only. No paths, image bytes, or window titles.
pub fn log(dir: &Path, event: &str) {
    static LOCK: Mutex<()> = Mutex::new(());
    let Ok(_guard) = LOCK.lock() else { return };
    let path = dir.join("viewer-health.log");
    if fs::metadata(&path).is_ok_and(|m| m.len() >= 256 * 1024) {
        let _ = fs::rename(&path, dir.join("viewer-health.old.log"));
    }
    if let Ok(mut file) = fs::OpenOptions::new().create(true).append(true).open(path) {
        let ts = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis();
        let _ = writeln!(file, "{ts} {} {event}", std::process::id());
    }
}

pub fn observe(window: &tauri::WebviewWindow, dir: std::path::PathBuf) {
    let handle = window.clone();
    let _ = window.with_webview(move |view| unsafe {
        let Ok(core) = view.controller().CoreWebView2() else {
            return;
        };
        let mut token = 0;
        let last_restart = Mutex::new(None::<Instant>);
        let folder = dir.clone();
        let handler = ProcessFailedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
            args.ProcessFailedKind(&mut kind)?;
            let event = match kind {
                COREWEBVIEW2_PROCESS_FAILED_KIND_GPU_PROCESS_EXITED => "gpu-exited",
                COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => "renderer-exited",
                COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE => {
                    "renderer-unresponsive"
                }
                COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => "browser-exited",
                _ => "other-process-exited",
            };
            log(&folder, event);
            if event == "renderer-exited" || event == "browser-exited" {
                crate::backend::sharp::cancel(None);
            }
            if event == "renderer-exited" {
                // A dead renderer has no remaining JS state. Never reload a slow, live editor.
                if let Ok(mut last) = last_restart.lock() {
                    if last.is_none_or(|t| t.elapsed().as_secs() >= 60) {
                        *last = Some(Instant::now());
                        let w = handle.clone();
                        let _ = handle.run_on_main_thread(move || {
                            let _ = w.reload();
                        });
                    }
                }
            } else if event == "gpu-exited" {
                let _ = handle.eval("window.dispatchEvent(new Event('fotora-gpu-reset'))");
            }
            Ok(())
        }));
        if core.add_ProcessFailed(&handler, &mut token).is_err() {
            log(&dir, "monitor-unavailable");
        }
    });
}
