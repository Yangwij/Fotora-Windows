use super::*;

fn table(wall: &str) -> Result<&'static str> {
    match wall {
        "masonry-wall" => Ok("masonry_wall_crops"),
        "filmroll-wall" => Ok("filmroll_wall_crops"),
        "mosaic-wall" => Ok("mosaic_wall_crops"),
        _ => Err("未知照片墙".into()),
    }
}
fn ratios(wall: &str) -> &'static str {
    if wall == "mosaic-wall" {
        "9:16 3:5 2:3 5:7 3:4 4:5 1:1 5:4 4:3 7:5 3:2 5:3 16:9"
    } else {
        "9:16 2:3 3:4 1:1 4:3 3:2 16:9"
    }
}
pub(super) fn crop(c: &Connection, wall: &str, id: i64) -> Result<V> {
    if wall == "photo-wall" {
        let row=c.query_row("SELECT crop_x,crop_y,crop_size,updated_at FROM photo_wall_crops WHERE item_id=?",[id],|r|Ok(json!({"x":r.get::<_,f64>(0)?,"y":r.get::<_,f64>(1)?,"size":r.get::<_,f64>(2)?,"updatedAt":r.get::<_,i64>(3)?}))).optional()?;
        return Ok(row.unwrap_or(V::Null));
    }
    let (source,manual,time):(f64,Option<String>,i64)=c.query_row(&format!("SELECT coalesce(i.width*1.0/nullif(i.height,0),1),w.ratio_key,coalesce(w.updated_at,0) FROM items i LEFT JOIN {} w ON w.item_id=i.id WHERE i.id=?",table(wall)?),[id],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?)))?;
    ratio_crop(wall, source, manual, time)
}
fn ratio_crop(wall: &str, source: f64, manual: Option<String>, time: i64) -> Result<V> {
    let mut best = -1.;
    let mut value = V::Null;
    for key in ratios(wall).split_whitespace() {
        let (w, h) = key.split_once(':').unwrap();
        let w = w.parse::<i64>()?;
        let h = h.parse::<i64>()?;
        let aspect = w as f64 / h as f64;
        let score = if manual.as_deref() == Some(key) {
            2.
        } else {
            (source / aspect).min(aspect / source)
        };
        if score > best + 1e-9 {
            best = score;
            value = json!({"ratioKey":key,"aspect":aspect,"width":w,"height":h,"anchor":if key=="9:16"{"bottom"}else{"center"},"span":if matches!(key,"9:16"|"2:3"){2}else{3},"automatic":manual.is_none(),"updatedAt":time});
        }
    }
    Ok(value)
}
pub(super) fn save(c: &Connection, wall: &str, b: &V) -> Result<V> {
    let id = b["itemId"].as_i64().ok_or("缺少照片")?;
    c.query_row(
        "SELECT id FROM items WHERE id=? AND kind='photo' AND deleted_at IS NULL",
        [id],
        |_| Ok(()),
    )?;
    if wall == "photo-wall" {
        let v = |k: &str| b[k].as_f64().unwrap_or(0.5).clamp(0., 1.);
        c.execute(
            "INSERT OR REPLACE INTO photo_wall_crops VALUES(?,?,?,?,?)",
            params![
                id,
                v("x"),
                v("y"),
                b["size"].as_f64().unwrap_or(1.).clamp(0.5, 1.),
                now()
            ],
        )?;
    } else {
        let table = table(wall)?;
        let key = b["ratioKey"]
            .as_str()
            .or_else(|| b["ratio"].as_str())
            .unwrap_or("");
        if b["automatic"] == true || !ratios(wall).split_whitespace().any(|s| s == key) {
            c.execute(&format!("DELETE FROM {table} WHERE item_id=?"), [id])?;
        } else {
            c.execute(
                &format!("INSERT OR REPLACE INTO {table} VALUES(?,?,?)"),
                params![id, key, now()],
            )?;
        }
    }
    Ok(json!({"crop":crop(c,wall,id)?}))
}
pub(super) fn apply(img: image::DynamicImage, v: &V, size: u32) -> image::DynamicImage {
    let (w, h) = (img.width() as f64, img.height() as f64);
    let aspect = v["aspect"].as_f64().unwrap_or(1.);
    let scale = v["size"].as_f64().unwrap_or(1.);
    let cw = (w.min(h * aspect) * scale).round().max(1.);
    let ch = (h.min(w / aspect) * scale).round().max(1.);
    let x = (w * v["x"].as_f64().unwrap_or(0.5) - cw / 2.)
        .clamp(0., w - cw)
        .round();
    let y = if v["anchor"] == "bottom" {
        h - ch
    } else {
        (h * v["y"].as_f64().unwrap_or(0.5) - ch / 2.)
            .clamp(0., h - ch)
            .round()
    };
    img.crop_imm(x as u32, y as u32, cw as u32, ch as u32)
        .thumbnail(size, (size as f64 / aspect).round().max(1.) as u32)
}

// Fetch crop overrides once for the ID range instead of preparing a join per photo.
pub(super) fn attach(c: &Connection, wall: &str, photos: &mut [V]) -> Result<()> {
    if photos.is_empty() {
        return Ok(());
    }
    let ids = photos.iter().filter_map(|v| v["id"].as_i64());
    let range = [ids.clone().min().unwrap(), ids.max().unwrap()];
    if wall == "photo-wall" {
        let mut q=c.prepare_cached("SELECT item_id,crop_x,crop_y,crop_size,updated_at FROM photo_wall_crops WHERE item_id BETWEEN ? AND ?")?;
        let crops = q
            .query_map(range, |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    (
                        r.get::<_, f64>(1)?,
                        r.get::<_, f64>(2)?,
                        r.get::<_, f64>(3)?,
                        r.get::<_, i64>(4)?,
                    ),
                ))
            })?
            .collect::<rusqlite::Result<std::collections::HashMap<_, _>>>()?;
        for photo in photos {
            let crop = crops.get(&photo["id"].as_i64().unwrap());
            photo["photoWallCropX"] = json!(crop.map(|c| c.0));
            photo["photoWallCropY"] = json!(crop.map(|c| c.1));
            photo["photoWallCropSize"] = json!(crop.map(|c| c.2));
            photo["photoWallCropUpdatedAt"] = json!(crop.map(|c| c.3));
        }
    } else {
        let mut q = c.prepare_cached(&format!(
            "SELECT item_id,ratio_key,updated_at FROM {} WHERE item_id BETWEEN ? AND ?",
            table(wall)?
        ))?;
        let crops = q
            .query_map(range, |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    (r.get::<_, String>(1)?, r.get::<_, i64>(2)?),
                ))
            })?
            .collect::<rusqlite::Result<std::collections::HashMap<_, _>>>()?;
        let key = format!("{}Crop", wall.trim_end_matches("-wall"));
        for photo in photos {
            let source = photo["width"]
                .as_f64()
                .zip(photo["height"].as_f64())
                .filter(|(_, h)| *h > 0.)
                .map_or(1., |(w, h)| w / h);
            let crop = crops.get(&photo["id"].as_i64().unwrap());
            photo[&key] = ratio_crop(
                wall,
                source,
                crop.map(|v| v.0.clone()),
                crop.map_or(0, |v| v.1),
            )?;
        }
    }
    Ok(())
}
