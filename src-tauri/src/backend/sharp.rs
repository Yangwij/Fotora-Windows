use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::{
    io::{self, Read, Write},
    os::windows::process::CommandExt,
    path::Path,
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::{Arc, Mutex},
};

use std::fs;
const CONFIG: &str = "sharp-root.json";
pub fn configured(dir: &Path) -> Option<PathBuf> {
    serde_json::from_slice(&fs::read(dir.join(CONFIG)).ok()?).ok()
}
fn verify(root: &Path) -> Result<(), String> {
    let manifest = if fs::metadata(root.join("sharp/utils/vis.py")).is_ok_and(|m| m.len() == 2555) {
        include_str!("original.tsv")
    } else {
        include_str!("files.tsv")
    };
    for row in manifest.lines() {
        let mut parts = row.split('\t');
        let hash = parts.next().unwrap();
        let size = parts.next().unwrap().parse::<u64>().unwrap();
        let name = parts.next().unwrap();
        let mut f = fs::File::open(root.join(name))
            .map_err(|_| format!("缺少文件 {name}，请选择解压后的 SHARP 根目录"))?;
        let mut h = Sha256::new();
        let mut buf = [0u8; 65536];
        if f.metadata().map_err(|e| e.to_string())?.len() != size {
            return Err(format!("大小错误 {name}"));
        }
        loop {
            let n = f.read(&mut buf).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            h.update(&buf[..n]);
        }
        if h.finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
            != hash
        {
            return Err(format!("文件校验失败 {name}"));
        }
    }
    Ok(())
}
pub fn setup(dir: &Path, action: &str) -> Result<serde_json::Value, String> {
    if action == "sharpSelect" {
        if let Some(root) = rfd::FileDialog::new()
            .set_title("选择可信的 SHARP 根目录")
            .pick_folder()
        {
            verify(&root)?;
            if !driver_installed() {
                return Err("未检测到 NVIDIA CUDA 驱动".into());
            }
            cancel(None);
            fs::write(
                dir.join("sharp-new.tmp"),
                serde_json::to_vec(&root).unwrap(),
            )
            .and_then(|_| fs::rename(dir.join("sharp-new.tmp"), dir.join(CONFIG)))
            .map_err(|e| e.to_string())?;
        }
    } else if action == "sharpDisable" {
        cancel(None);
        if dir.join(CONFIG).exists() {
            fs::remove_file(dir.join(CONFIG)).map_err(|e| e.to_string())?;
        }
    }
    let root = configured(dir);
    let enabled = root.as_ref().is_some_and(|p| {
        [
            "sharp.pt",
            "python.exe",
            "worker.py",
            "gsplat_cuda.pyd",
            "packages/torch/lib/torch_cuda.dll",
        ]
        .iter()
        .all(|n| p.join(n).is_file())
            && driver_installed()
    });
    Ok(serde_json::json!({"enabled":enabled,"path":root}))
}
pub(super) fn storage(root: &Path, clear: bool) -> super::Result<(u64, u64, u64, u64)> {
    use std::os::windows::fs::MetadataExt;
    let guard = ACTIVE.lock().unwrap();
    let mut stats = (0, 0, 0, 0);
    let mut dirs = vec![root.join("sharp-cache")];
    while let Some(d) = dirs.pop() {
        if !d.exists() || fs::symlink_metadata(&d)?.file_attributes() & 0x400 != 0 {
            continue;
        }
        for entry in fs::read_dir(d)? {
            let p = entry?.path();
            let m = fs::symlink_metadata(&p)?;
            if m.file_attributes() & 0x400 != 0 {
                continue;
            }
            if m.is_dir() {
                dirs.push(p);
                continue;
            }
            if clear {
                if guard.is_none() && fs::remove_file(&p).is_ok() {
                    stats.2 += 1;
                    continue;
                }
                stats.3 += 1
            }
            stats.0 += m.len();
            stats.1 += 1;
        }
    }
    Ok(stats)
}
// Status runs on every app launch. Only the disposable render process should
// initialize CUDA, so browsing never starts a driver session on Fotora's behalf.
fn driver_installed() -> bool {
    std::env::var_os("SystemRoot")
        .is_some_and(|root| Path::new(&root).join("System32/nvcuda.dll").is_file())
}
struct Session {
    id: String,
    child: Child,
    pipes: Arc<Mutex<(ChildStdin, ChildStdout)>>,
}
static ACTIVE: Mutex<Option<Session>> = Mutex::new(None);

pub fn cancel(id: Option<&str>) {
    let mut slot = ACTIVE.lock().unwrap();
    if slot.as_ref().is_some_and(|s| id.is_none_or(|k| k == s.id)) {
        if let Some(mut s) = slot.take() {
            let _ = s.child.kill();
            let _ = s.child.wait();
        }
    }
}

pub fn frame(
    lab: &Path,
    dir: &Path,
    id: &str,
    photo: Option<&Path>,
    packet: &[u8],
) -> io::Result<Vec<u8>> {
    let invalid = || io::Error::other("Invalid SHARP request");
    if id.len() != 36
        || !id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
        || !matches!(packet.len(), 16 | 20 | 28)
    {
        return Err(invalid());
    }
    let mut camera = [0u8; 28];
    camera[..packet.len()].copy_from_slice(packet);
    let z = f32::from_le_bytes(camera[16..20].try_into().unwrap());
    if !(0.0..=1.0).contains(&z) {
        return Err(invalid());
    }
    for start in [0, 4, 20, 24] {
        let v = f32::from_le_bytes(camera[start..start + 4].try_into().unwrap());
        if !(-1.0..=1.0).contains(&v) {
            return Err(invalid());
        }
    }
    let w = u32::from_le_bytes(packet[8..12].try_into().unwrap());
    let h = u32::from_le_bytes(packet[12..16].try_into().unwrap());
    if !(1..=1920).contains(&w) || !(1..=1920).contains(&h) {
        return Err(invalid());
    }
    let pipes = {
        let mut slot = ACTIVE.lock().unwrap();
        if let Some(file) = photo {
            if slot.is_some() {
                return Err(io::Error::other("SHARP busy"));
            }
            let model = lab.join("sharp.pt");
            let cache = dir.join("data/sharp-cache");
            fs::create_dir_all(&cache)?;
            let mut child = Command::new(lab.join("python.exe"))
                // Keep previously verified external packages read-only and compatible.
                .args(["-I", "-B", "-c", include_str!("sharp_worker.py")])
                .envs(
                    [
                        "TEMP",
                        "TMP",
                        "CUDA_CACHE_PATH",
                        "TORCH_HOME",
                        "MPLCONFIGDIR",
                        "XDG_CACHE_HOME",
                        "NUMBA_CACHE_DIR",
                        "TORCH_EXTENSIONS_DIR",
                    ]
                    .map(|k| (k, &cache)),
                )
                .arg(std::process::id().to_string())
                .arg(file)
                .arg(model)
                .current_dir(lab)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .creation_flags(0x08000000)
                .spawn()?;
            let pipes = Arc::new(Mutex::new((
                child.stdin.take().unwrap(),
                child.stdout.take().unwrap(),
            )));
            *slot = Some(Session {
                id: id.into(),
                child,
                pipes,
            });
        }
        slot.as_ref()
            .filter(|s| s.id == id)
            .ok_or_else(invalid)?
            .pipes
            .clone()
    };
    // The separate child lock lets cancellation interrupt even the first blocking read.
    let mut io = pipes.try_lock().map_err(|_| invalid())?;
    let mut data = vec![0; (w * h * 4) as usize];
    if let Err(e) =
        io.0.write_all(&camera)
            .and_then(|_| io.1.read_exact(&mut data))
    {
        cancel(Some(id));
        return Err(e);
    }
    Ok(data)
}
