use super::*;
use std::{io::BufReader, sync::Mutex};

struct Preview {
    path: PathBuf,
    modified: SystemTime,
    bytes: u64,
    source: (u32, u32),
    pixels: DynamicImage,
}

// Keep only the last reduced RGB image, never the original raster. Serializing
// large PNG reads also coalesces different sizes requested by map and gallery.
static LAST: Mutex<Option<Preview>> = Mutex::new(None);
const EDGE: u32 = 2400;

pub(super) fn try_thumbnail(path: &Path, size: u32, inside: bool) -> Result<Option<DynamicImage>> {
    if size == 0
        || size > 4096
        || !path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("png"))
    {
        return Ok(None);
    }
    let file = fs::File::open(path)?;
    let meta = file.metadata()?;
    let modified = meta.modified()?;
    let mut decoder = png::Decoder::new(BufReader::with_capacity(65536, file));
    let info = decoder.read_header_info()?;
    let (w, h) = (info.width, info.height);
    if w as u64 * (h as u64) < 32_000_000
        || w.max(h) > 65535
        || info.interlaced
        || info.bit_depth != png::BitDepth::Eight
        || !matches!(info.color_type, png::ColorType::Rgb | png::ColorType::Rgba)
    {
        return Ok(None);
    }
    let span = if inside { w.max(h) } else { w.min(h) };
    if span <= size {
        return Ok(None);
    }
    let scale = |n: u32| ((n as u64 * size as u64 + span as u64 / 2) / span as u64).max(1) as u32;
    let (tw, th) = (scale(w), scale(h));
    let edge = EDGE.max(tw.max(th));
    if edge > 4096 {
        return Ok(None);
    }
    let mut slot = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(p) = slot.as_ref().filter(|p| {
        p.path == path
            && p.modified == modified
            && p.bytes == meta.len()
            && p.source == (w, h)
            && p.pixels.width() >= tw
            && p.pixels.height() >= th
    }) {
        return Ok(Some(fit(&p.pixels, tw, th, size, inside)));
    }
    let mut reader = decoder.read_info()?;
    if reader.info().animation_control.is_some() {
        return Ok(None);
    }
    let pixels = reduce(&mut reader, edge)?;
    let result = fit(&pixels, tw, th, size, inside);
    if edge == EDGE {
        *slot = Some(Preview {
            path: path.to_owned(),
            modified,
            bytes: meta.len(),
            source: (w, h),
            pixels,
        });
    }
    Ok(Some(result))
}

fn fit(img: &DynamicImage, w: u32, h: u32, size: u32, inside: bool) -> DynamicImage {
    let resized = img.resize_exact(w, h, FilterType::Lanczos3);
    if inside {
        resized
    } else {
        resized.crop_imm((w - size) / 2, (h - size) / 2, size, size)
    }
}

// Area average every source pixel exactly once. Like the existing JPEG
// encoder, preserve RGB channels without blending alpha onto a background.
fn reduce<R: std::io::BufRead + Seek>(
    reader: &mut png::Reader<R>,
    edge: u32,
) -> Result<DynamicImage> {
    let info = reader.info();
    let (w, h) = (info.width as usize, info.height as usize);
    let channels = info.color_type.samples();
    let max = w.max(h);
    let scaled = |n: usize| ((n * edge as usize + max / 2) / max).clamp(1, n);
    let (ow, oh) = (scaled(w), scaled(h));
    let ends: Vec<_> = (1..=ow).map(|i| (i * w + ow / 2) / ow).collect();
    let mut sums = vec![[0u32; 3]; ow];
    let mut output = Vec::with_capacity(ow * oh * 3);
    let mut top = 0;
    for y in 1..=oh {
        let bottom = (y * h + oh / 2) / oh;
        sums.fill([0; 3]);
        for _ in top..bottom {
            let row = reader.next_row()?.ok_or("incomplete PNG")?;
            let mut left = 0;
            for (&end, sum) in ends.iter().zip(&mut sums) {
                let mut rgb = *sum;
                for pixel in row.data()[left * channels..end * channels].chunks_exact(channels) {
                    for i in 0..3 {
                        rgb[i] += pixel[i] as u32;
                    }
                }
                *sum = rgb;
                left = end;
            }
        }
        let mut left = 0;
        for (&end, sum) in ends.iter().zip(&sums) {
            let n = ((bottom - top) * (end - left)) as u32;
            for v in sum {
                output.push(((v + n / 2) / n) as u8);
            }
            left = end;
        }
        top = bottom;
    }
    reader.finish()?;
    Ok(DynamicImage::ImageRgb8(
        image::RgbImage::from_raw(ow as u32, oh as u32, output).ok_or("invalid PNG dimensions")?,
    ))
}
