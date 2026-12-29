use rawler::dng::convert::{convert_raw_file, ConvertParams};
use std::{
    fs::OpenOptions,
    io::{self, BufRead, BufWriter, Write},
    path::PathBuf,
};

fn convert([src, dest]: [PathBuf; 2]) -> Result<(), Box<dyn std::error::Error>> {
    let file = OpenOptions::new().write(true).open(&dest)?;
    if file.metadata()?.len() != 0
        || !dest
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .starts_with(".fotora-export-")
    {
        return Err("invalid staging file".into());
    }
    let mut out = BufWriter::new(file);
    let params = ConvertParams {
        software: "DNGLab 0.8.0".into(),
        ..Default::default()
    };
    convert_raw_file(&src, &mut out, &params)?;
    out.flush()?;
    Ok(())
}
fn main() -> io::Result<()> {
    for line in io::stdin().lock().lines() {
        let paths = serde_json::from_str(&line?)?;
        if convert(paths).is_err() {
            break;
        }
        writeln!(io::stdout(), "OK")?;
        io::stdout().flush()?;
    }
    Ok(())
}
