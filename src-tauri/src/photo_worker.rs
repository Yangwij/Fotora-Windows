//! One-shot native decoders. No foreign pointer survives the worker process.
use libloading::Library;
use std::{
    ffi::{c_char, c_int, c_void, CString},
    io::Write,
    os::windows::ffi::OsStrExt,
    path::Path,
};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
type Ptr = *mut c_void;

pub fn run() -> Result<()> {
    if std::env::args_os().nth(2).as_deref() == Some(std::ffi::OsStr::new("--gallery")) {
        return gallery();
    }
    let mut args = std::env::args_os().skip(2);
    let name = args.next().ok_or("missing file")?;
    let path = Path::new(&name);
    let size: i32 = args
        .next()
        .ok_or("missing size")?
        .to_string_lossy()
        .parse()?;
    let dir = crate::backend::root().join("vendor/engines");
    if !path.is_absolute() || !path.is_file() {
        return Err("invalid input".into());
    }
    // Only load our bundled x64 libraries and their local/system dependencies.
    unsafe {
        // OpenMP and GLib can keep pool threads alive. Let Windows unload
        // the DLLs after terminating those threads at process exit.
        let load = |file: &str| -> Result<&'static Library> {
            Ok(Box::leak(Box::new(
                libloading::os::windows::Library::load_with_flags(dir.join(file), 0x1100)?.into(),
            )))
        };
        match size {
            0 => develop(load("raw_r.dll")?, path),
            1600 | 2560 | 3840 => scaled(load("vips.dll")?, path, size, false),
            _ => Err("invalid size".into()),
        }
    }
}

// The C variadic lists below use GObject integer/string arguments and a NULL terminator.
unsafe fn scaled(lib: &Library, path: &Path, size: i32, framed: bool) -> Result<()> {
    let init = lib.get::<unsafe extern "C" fn(*const c_char) -> c_int>(b"vips_init")?;
    if init(c"fotora".as_ptr()) != 0 {
        return Err("vips init".into());
    }
    lib.get::<unsafe extern "C" fn(i32)>(b"vips_concurrency_set")?(3);
    lib.get::<unsafe extern "C" fn(i32)>(b"vips_cache_set_max")?(0);
    let thumbnail = lib.get::<unsafe extern "C" fn(*const c_char, *mut Ptr, c_int, ...) -> c_int>(
        b"vips_thumbnail",
    )?;
    let save = lib.get::<unsafe extern "C" fn(Ptr, *mut Ptr, *mut usize, ...) -> c_int>(
        b"vips_jpegsave_buffer",
    )?;
    let file = CString::new(path.to_str().ok_or("invalid file name")?)?;
    let mut image = std::ptr::null_mut();
    let end = std::ptr::null::<c_char>();
    if thumbnail(
        file.as_ptr(),
        &mut image,
        size,
        c"height".as_ptr(),
        size,
        c"size".as_ptr(),
        2i32,
        c"export_profile".as_ptr(),
        c"srgb".as_ptr(),
        end,
    ) != 0
        || image.is_null()
    {
        return Err("thumbnail".into());
    }
    let mut buf = std::ptr::null_mut();
    let mut len = 0;
    if save(
        image,
        &mut buf,
        &mut len,
        c"Q".as_ptr(),
        if framed { 88i32 } else { 92i32 },
        end,
    ) != 0
        || buf.is_null()
        || len > 64 << 20
    {
        return Err("jpeg".into());
    }
    if framed {
        std::io::stdout().write_all(&(len as u32).to_le_bytes())?;
    }
    std::io::stdout()
        .lock()
        .write_all(std::slice::from_raw_parts(buf.cast::<u8>(), len))?;
    lib.get::<unsafe extern "C" fn(Ptr)>(b"g_free")?(buf);
    lib.get::<unsafe extern "C" fn(Ptr)>(b"g_object_unref")?(image);
    Ok(())
}

#[repr(C)]
struct Bitmap {
    kind: i32,
    height: u16,
    width: u16,
    colors: u16,
    bits: u16,
    len: u32,
    data: [u8; 1],
}
unsafe fn develop(lib: &Library, path: &Path) -> Result<()> {
    let ctx = lib.get::<unsafe extern "C" fn(u32) -> Ptr>(b"libraw_init")?(0);
    if ctx.is_null() {
        return Err("libraw init".into());
    }
    let name: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    if lib.get::<unsafe extern "C" fn(Ptr, *const u16) -> i32>(b"libraw_open_wfile")?(
        ctx,
        name.as_ptr(),
    ) != 0
    {
        return Err("raw open".into());
    }
    for op in ["libraw_unpack", "libraw_dcraw_process"] {
        if lib.get::<unsafe extern "C" fn(Ptr) -> i32>(op.as_bytes())?(ctx) != 0 {
            return Err(op.into());
        }
    }
    let mut err = 0;
    let ptr = lib.get::<unsafe extern "C" fn(Ptr, *mut i32) -> *mut Bitmap>(
        b"libraw_dcraw_make_mem_image",
    )?(ctx, &mut err);
    if err != 0 || ptr.is_null() {
        return Err("raw bitmap".into());
    }
    let b = &*ptr;
    let (w, h) = (b.width as u32, b.height as u32);
    if b.kind != 2
        || b.bits != 8
        || b.colors != 3
        || w.checked_mul(h).and_then(|n| n.checked_mul(3)) != Some(b.len)
        || b.len > 600_000_000
    {
        return Err("invalid bitmap".into());
    }
    let pixels =
        std::slice::from_raw_parts(std::ptr::addr_of!((*ptr).data).cast::<u8>(), b.len as usize);
    image::codecs::jpeg::JpegEncoder::new_with_quality(
        std::io::BufWriter::new(std::io::stdout().lock()),
        95,
    )
    .encode(pixels, w, h, image::ExtendedColorType::Rgb8)?;
    std::io::stdout().flush()?;
    lib.get::<unsafe extern "C" fn(*mut Bitmap)>(b"libraw_dcraw_clear_mem")?(ptr);
    lib.get::<unsafe extern "C" fn(Ptr)>(b"libraw_close")?(ctx);
    Ok(())
}

fn gallery() -> Result<()> {
    // One isolated decoder per active warm-up queue. A stalled native decoder must
    // never block shutdown or prevent the parent from falling back.
    let (tick, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || loop {
        match rx.recv_timeout(std::time::Duration::from_secs(30)) {
            Ok(()) => (),
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => std::process::exit(2),
            Err(_) => break,
        }
    });
    unsafe {
        let dll = crate::backend::root().join("vendor/engines/vips.dll");
        let lib: &'static Library = Box::leak(Box::new(
            libloading::os::windows::Library::load_with_flags(dll, 0x1100)?.into(),
        ));
        for line in std::io::stdin().lines() {
            let path: std::path::PathBuf = serde_json::from_str(&line?)?;
            tick.send(())?;
            scaled(lib, &path, 400, true)?;
            std::io::stdout().flush()?;
        }
    }
    Ok(())
}
