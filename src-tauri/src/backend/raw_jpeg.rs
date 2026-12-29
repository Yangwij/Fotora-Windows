use super::*;

// Only accept an unambiguous TIFF thumbnail. Never scan RAW sensor data
// for JPEG magic or guess offsets inside proprietary maker notes.
pub(super) fn embedded(path: &Path) -> Option<image::DynamicImage> {
    let mut file = fs::File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    let mut header = [0; 8];
    file.read_exact(&mut header).ok()?;
    // Fuji RAF stores the primary JPEG range in its big-endian header.
    if &header == b"FUJIFILM" {
        let mut rest = [0; 104];
        file.read_exact(&mut rest).ok()?;
        if &rest[..8] != b"CCD-RAW " || rest[64..72] != [0; 8] {
            return None;
        }
        let offset = u32::from_be_bytes(rest[76..80].try_into().ok()?);
        let size = u32::from_be_bytes(rest[80..84].try_into().ok()?);
        if offset & 0x8000 != 0 {
            return None;
        }
        return decode(file, len, offset.into(), size);
    }
    let le = match &header[..4] {
        b"II*\0" => true,
        b"MM\0*" => false,
        _ => return None,
    };
    let word = |b: &[u8]| {
        let a = [b[0], b[1]];
        if le {
            u16::from_le_bytes(a)
        } else {
            u16::from_be_bytes(a)
        }
    };
    let long = |b: &[u8]| {
        let a = [b[0], b[1], b[2], b[3]];
        if le {
            u32::from_le_bytes(a)
        } else {
            u32::from_be_bytes(a)
        }
    };
    let mut next = long(&header[4..]);
    let mut offset = None;
    let mut size = None;
    let mut jpeg = false;
    for index in 0..2 {
        if next < 8 {
            return None;
        }
        file.seek(SeekFrom::Start(next.into())).ok()?;
        let mut count = [0; 2];
        file.read_exact(&mut count).ok()?;
        let count = word(&count) as usize;
        if count == 0 || count > 1024 {
            return None;
        }
        let mut table = vec![0; 12 * count + 4];
        file.read_exact(&mut table).ok()?;
        next = long(&table[12 * count..]);
        for entry in table.chunks_exact(12) {
            let tag = word(entry);
            match tag {
                // SubIFDs, EXIF (including maker notes), private data and tiles
                // can contain higher-resolution alternatives.
                330 | 34665 | 37500 | 50740 | 324 | 325 | 700 | 34377 => return None,
                273 | 279 if index == 1 => return None,
                259 => {
                    if word(&entry[2..]) != 3 || long(&entry[4..]) != 1 {
                        return None;
                    }
                    let compression = word(&entry[8..]);
                    if index == 0 && compression != 1 {
                        return None;
                    }
                    if index == 1 {
                        jpeg = compression == 6;
                    }
                }
                513 | 514 => {
                    if index != 1 || word(&entry[2..]) != 4 || long(&entry[4..]) != 1 {
                        return None;
                    }
                    let field = if tag == 513 { &mut offset } else { &mut size };
                    if field.replace(long(&entry[8..])).is_some() {
                        return None;
                    }
                }
                _ => {}
            }
        }
    }
    let (offset, size) = (u64::from(offset?), size?);
    if !jpeg || next != 0 {
        return None;
    }
    decode(file, len, offset, size)
}

fn decode(mut file: fs::File, len: u64, offset: u64, size: u32) -> Option<image::DynamicImage> {
    if !(1024..=32 * 1024 * 1024).contains(&size)
        || offset < file.stream_position().ok()?
        || offset + u64::from(size) > len
    {
        return None;
    }
    file.seek(SeekFrom::Start(offset)).ok()?;
    let mut bytes = vec![0; size as usize];
    file.read_exact(&mut bytes).ok()?;
    if !bytes.starts_with(&[255, 216, 255]) || !bytes.ends_with(&[255, 217]) {
        return None;
    }
    let (w, h) =
        image::ImageReader::with_format(std::io::Cursor::new(&bytes), image::ImageFormat::Jpeg)
            .into_dimensions()
            .ok()?;
    if u64::from(w) * u64::from(h) > 64_000_000 {
        return None;
    }
    image::load_from_memory_with_format(&bytes, image::ImageFormat::Jpeg).ok()
}
