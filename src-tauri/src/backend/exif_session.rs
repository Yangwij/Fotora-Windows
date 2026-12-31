use super::*;
use std::{
    io::{BufRead, BufReader, Write},
    os::windows::process::CommandExt,
    process::{Child, Command, Stdio},
    sync::{mpsc, Mutex},
    time::{Duration, Instant},
};

// Only read-only JSON queries use this pool. Exports always run separately.
struct Session {
    child: Arc<Mutex<Child>>,
    input: mpsc::Sender<(Vec<u8>, mpsc::Sender<Vec<u8>>)>,
}
static IDLE: Mutex<Vec<Session>> = Mutex::new(Vec::new());

// ExifTool can keep polling stdin after EOF. A private Windows job also
// reaps the helper if Fotora crashes or exits without unwinding Rust.
fn attach(child: &Child) -> Result<std::os::windows::io::OwnedHandle> {
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle};
    use windows::Win32::{Foundation::HANDLE, System::JobObjects::*};
    unsafe {
        let job = CreateJobObjectW(None, None)?;
        let owner = OwnedHandle::from_raw_handle(job.0);
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            std::mem::size_of_val(&limits) as u32,
        )?;
        AssignProcessToJobObject(job, HANDLE(child.as_raw_handle()))?;
        Ok(owner)
    }
}

fn start() -> Result<Session> {
    let mut child = Command::new(root().join("vendor/exiftool/exiftool.exe"))
        .creation_flags(0x08000000)
        .args(["-stay_open", "True", "-@", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;
    let job = attach(&child).inspect_err(|_| {
        let _ = child.kill();
        let _ = child.wait();
    })?;
    let mut stdin = child.stdin.take().unwrap();
    let mut stdout = BufReader::new(child.stdout.take().unwrap());
    let child = Arc::new(Mutex::new(child));
    let handle = child.clone();
    let (input, requests) = mpsc::channel::<(Vec<u8>, mpsc::Sender<Vec<u8>>)>();
    thread::spawn(move || {
        'session: while let Ok((args, reply)) = requests.recv_timeout(Duration::from_secs(30)) {
            if stdin.write_all(&args).and_then(|_| stdin.flush()).is_err() {
                break;
            }
            let mut output = Vec::new();
            loop {
                let pos = output.len();
                if stdout.read_until(b'\n', &mut output).unwrap_or(0) == 0 {
                    break 'session;
                }
                if matches!(&output[pos..], b"{ready1}\n" | b"{ready1}\r\n") {
                    output.truncate(pos);
                    let _ = reply.send(output);
                    break;
                }
            }
        }
        drop(requests);
        drop(job);
        drop(stdin);
        let _ = handle.lock().unwrap().wait();
    });
    Ok(Session { child, input })
}

pub(super) fn query(
    args: &[&str],
    paths: impl Iterator<Item = PathBuf>,
    cancelled: impl Fn() -> bool,
) -> Result<Vec<V>> {
    let mut request = Vec::new();
    for arg in args {
        writeln!(request, "{arg}")?;
    }
    for path in paths {
        let name = path.to_str().ok_or("非 UTF-8 路径")?;
        if !path.is_absolute() || name.contains(['\r', '\n']) {
            return Err("不支持的路径".into());
        }
        writeln!(request, "{name}")?;
    }
    writeln!(request, "-execute1")?;
    let (reply, output) = mpsc::channel();
    let session = loop {
        if cancelled() {
            return Err("已取消导入".into());
        }
        let idle = IDLE.lock().unwrap().pop();
        let fresh = idle.is_none();
        let worker = match idle {
            Some(s) => s,
            None => start()?,
        };
        match worker.input.send((request, reply.clone())) {
            Ok(()) => break worker,
            Err(_) if fresh => return Err("ExifTool 启动失败".into()),
            Err(e) => (request, _) = e.0,
        }
    };
    drop(reply);
    let started = Instant::now();
    loop {
        if cancelled() || started.elapsed() >= Duration::from_secs(90) {
            let _ = session.child.lock().unwrap().kill();
            return Err("ExifTool 请求已取消或超时".into());
        }
        match output.recv_timeout(Duration::from_millis(20)) {
            Ok(bytes) => {
                let rows = serde_json::from_slice(&bytes)?;
                let mut idle = IDLE.lock().unwrap();
                if idle.len() < 4 {
                    idle.push(session);
                }
                return Ok(rows);
            }
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            Err(_) => return Err("ExifTool 输出中断".into()),
        }
    }
}


// Each export owns its writer. Never send write commands to the import pool.
#[derive(Default)]
pub(super) struct ExportWriter(Option<Session>);

impl ExportWriter {
    pub(super) fn write(&mut self, args: &[String], path: &Path) -> Result<()> {
        let name = path.to_str().ok_or("非 UTF-8 导出路径")?;
        if !path.is_absolute() || name.contains(['\r', '\n', '\0'])
            || args.iter().any(|a| a.contains(['\r', '\n', '\0']))
        {
            return Err("导出参数无效".into());
        }
        let mut request = b"-charset\nfilename=UTF8\n-overwrite_original\n-echo3\nstatus=${status}\n".to_vec();
        for arg in args {
            writeln!(request, "{arg}")?;
        }
        writeln!(request, "{name}\n-execute1")?;
        let (reply, output) = mpsc::channel();
        // An idle session may have expired during a long RAW conversion.
        let session = match self.0.take() {
            Some(s) => match s.input.send((request, reply)) {
                Ok(()) => s,
                Err(e) => {
                    let fresh = start()?;
                    fresh.input.send(e.0).map_err(|_| "ExifTool 启动失败")?;
                    fresh
                }
            },
            None => {
                let fresh = start()?;
                fresh.input.send((request, reply)).map_err(|_| "ExifTool 启动失败")?;
                fresh
            }
        };
        // A ready marker only indicates completion. Check this command's exit status.
        match output.recv_timeout(Duration::from_secs(90)) {
            Ok(bytes) => {
                self.0 = Some(session);
                if String::from_utf8_lossy(&bytes).lines().last() != Some("status=0") {
                    return Err("无法写入导出副本的元数据".into());
                }
                Ok(())
            }
            Err(_) => {
                let mut child = session.child.lock().unwrap();
                let _ = child.kill();
                let _ = child.wait();
                Err("ExifTool 写入中断或超时".into())
            }
        }
    }
}

#[test]
fn export_reuses_writer_across_file_errors() -> Result<()> {
    let dir = std::env::temp_dir().join(format!("fotora-writer-{}-{}", std::process::id(), now()));
    fs::create_dir(&dir)?;
    let mut writer = ExportWriter::default();
    let args = ["-EXIF:Model=QA".to_owned()];
    let pid = |w: &ExportWriter| w.0.as_ref().unwrap().child.lock().unwrap().id();
    let path = dir.join("测试 1.jpg");
    image::RgbImage::new(32, 32).save(&path)?;
    writer.write(&args, &path)?;
    let first = pid(&writer);
    assert!(writer.write(&args, &dir.join("missing.jpg")).is_err());
    assert!(writer.write(&["-Model=x\n-execute1".into()], &path).is_err());
    writer.write(&["-EXIF:Model=SECOND".into()], &path)?;
    assert_eq!(first, pid(&writer));
    assert!(fs::read(&path)?.windows(6).any(|w| w == b"SECOND"));
    fs::remove_file(path)?;
    fs::remove_dir(dir)?;
    Ok(())
}
