use super::*;
fn val(v: &V, lo: f64, hi: f64, d: f64) -> f64 {
    v.as_f64().unwrap_or(d).clamp(lo, hi)
}
fn normalize(v: &V, geometry_only: bool) -> V {
    let mut a = json!({});
    for k in "exposure highlights shadows contrast brightness blackPoint saturation vibrance temperature tint sharpness clarity noiseReduction vignette".split_whitespace(){
 let limit=if k=="exposure"{2.}else{1.};
 a[k]=json!(if geometry_only{0.}else{val(&v["adjustments"][k],-limit,limit,0.)});
 }
    let g = &v["geometry"];
    let crop = &g["crop"];
    let x = val(&crop["x"], 0., 0.98, 0.);
    let y = val(&crop["y"], 0., 0.98, 0.);
    json!({"version":1,"adjustments":a,"geometry":{
 "quarterTurns":val(&g["quarterTurns"],0.,3.,0.).round() as i64,"mirrorX":g["mirrorX"]==true,
 "angle":val(&g["angle"],-45.,45.,0.),"perspectiveH":val(&g["perspectiveH"],-1.,1.,0.),"perspectiveV":val(&g["perspectiveV"],-1.,1.,0.),
 "aspect":g["aspect"].as_str().unwrap_or("free").chars().take(24).collect::<String>(),
 "crop":{"x":x,"y":y,"w":val(&crop["w"],0.02,(1.-x).max(0.02),1.),"h":val(&crop["h"],0.02,(1.-y).max(0.02),1.)}}})
}
// Match the original per-channel colorbalance LUT (FFmpeg f22fcd4483).
// Truncate and clamp after shadows, then evaluate midtones on that result.
// lutrgb evaluates once per channel value, independent of frame count.
fn balance_channel(shadow: f64, mid: f64) -> String {
    if shadow == 0. && mid == 0. {
        return "val".into();
    }
    format!(
        concat!(
            "st(0,0.333*maxval);st(1,(maxval+1)*0.25);st(2,0.7*maxval);",
            "st(3,clip(trunc(val+({})*(clip((ld(0)-val)/ld(1)+0.5,0,1)*ld(2))),0,maxval));",
            "clip(trunc(ld(3)+({})*(clip((ld(3)-ld(0))/ld(1)+0.5,0,1)*",
            "clip((maxval-(ld(3)+ld(0)))/ld(1)+0.5,0,1)*ld(2))),0,maxval)"
        ),
        shadow, mid
    )
}

pub(super) fn filters(recipe: &V) -> String {
    let g = &recipe["geometry"];
    let mut f = vec![];
    for _ in 0..g["quarterTurns"].as_i64().unwrap_or(0) {
        f.push("transpose=2".to_string())
    }
    if g["mirrorX"] == true {
        f.push("hflip".into())
    }
    let r = g["angle"].as_f64().unwrap_or(0.).to_radians();
    if r.abs() > 0.00001745 {
        f.push(format!(
            "rotate={r:.8}:ow=rotw({r:.8}):oh=roth({r:.8}):fillcolor=black"
        ))
    }
    let tangent = |k: &str| (g[k].as_f64().unwrap_or(0.) * std::f64::consts::FRAC_PI_6).tan();
    let (h, v) = (tangent("perspectiveH"), tangent("perspectiveV"));
    if h.abs() + v.abs() > 0.001 {
        let mut expr = String::from("perspective=sense=destination:interpolation=cubic");
        let corners = [(-0.5, -0.5), (0.5, -0.5), (-0.5, 0.5), (0.5, 0.5)].map(|(x, y)| {
            let d = (1. - h * x - v * y).max(0.08);
            (x / d, y / d)
        });
        let scale = 0.5
            / corners
                .iter()
                .fold(0.5_f64, |m, (x, y)| m.max(x.abs()).max(y.abs()));
        for (i, (x, y)) in corners.iter().enumerate() {
            expr += &format!(
                ":x{i}=W*{:.8}:y{i}=H*{:.8}",
                x * scale + 0.5,
                y * scale + 0.5
            )
        }
        f.push(expr)
    }
    let [x, y, w, h] = ["x", "y", "w", "h"].map(|k| g["crop"][k].as_f64().unwrap());
    if x > 0.0005 || y > 0.0005 || w < 0.9995 || h < 0.9995 {
        f.push(format!(
            "crop=trunc(iw*{w}/2)*2:trunc(ih*{h}/2)*2:trunc(iw*{x}/2)*2:trunc(ih*{y}/2)*2"
        ))
    }
    let a = |k: &str| recipe["adjustments"][k].as_f64().unwrap_or(0.);
    let e = a("exposure");
    let b = (a("brightness") * 0.34 + e * 0.22).clamp(-0.9, 0.9);
    if b.abs() + e.abs() + a("contrast").abs() + a("saturation").abs() > 0.0001 {
        // Legacy eq received limited-range YUV even for full-range JPEG inputs.
        f.push("scale=out_range=tv".into());
        f.push(format!(
            "eq=brightness={b}:contrast={}:saturation={}:gamma={}",
            1. + a("contrast") * 0.9,
            (1. + a("saturation") * 1.6).max(0.),
            2f64.powf(-e * 0.42)
        ))
    }
    let before_rgb = f.len();
    if a("blackPoint").abs() + a("shadows").abs() + a("highlights").abs() > 0.0001 {
        f.push(format!(
            "curves=master='{:.4}/0 0.25/{:.4} 0.5/0.5 0.75/{:.4} 1/1'",
            (a("blackPoint") * 0.13).clamp(-0.12, 0.12),
            0.25 + a("shadows") * 0.105,
            0.75 + a("highlights") * 0.1
        ))
    }
    let t = a("temperature");
    if t.abs() + a("tint").abs() > 0.0001 {
        f.push(format!(
            "lutrgb=r='{}':g='{}':b='{}'",
            balance_channel(t * 0.16, t * 0.05),
            balance_channel(0., a("tint") * 0.13),
            balance_channel(-t * 0.16, -t * 0.05),
        ))
    }
    if a("vibrance").abs() > 0.0001 {
        // FFmpeg 7.1 calls the original saturation weighting "alternate".
        f.push(format!("vibrance=intensity={}:alternate=1", a("vibrance")))
    }
    let n = a("noiseReduction");
    if f.len() > before_rgb && (n > 0. || a("sharpness") > 0. || a("clarity") > 0.) {
        // Preserve the old RGB-to-YUV conversion before denoising or sharpening.
        f.push("scale=out_range=tv".into());
    }
    if n > 0. {
        f.push(format!(
            "hqdn3d={}:{}:{}:{}",
            n * 2.2,
            n * 1.7,
            n * 3.2,
            n * 2.4
        ))
    }
    for (k, s, m) in [("sharpness", 5, 1.35), ("clarity", 9, 0.62)] {
        if a(k) > 0. {
            f.push(format!("unsharp={s}:{s}:{}:{s}:{s}:0", a(k) * m))
        }
    }
    let v = a("vignette");
    if v.abs() > 0.0001 {
        f.push(format!(
            "vignette=angle=PI/{}",
            6.2 - v * if v > 0. { 3.1 } else { 4. }
        ))
    }
    f.join(",")
}
pub(super) fn load(c: &Connection, id: i64) -> Result<(V, i64)> {
    let row: Option<(String, i64)> = c
        .query_row(
            "SELECT recipe_json,revision FROM item_edits WHERE item_id=?",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?;
    match row {
        Some((s, t)) => Ok((normalize(&serde_json::from_str(&s)?, false), t)),
        None => Ok((normalize(&V::Null, false), 0)),
    }
}
pub(super) fn edit(c: &mut Connection, id: i64, m: &str, b: &V) -> Result<V> {
    let (kind, path, duration): (String, String, Option<f64>) = c.query_row(
        "SELECT kind,path,duration FROM items WHERE id=? AND deleted_at IS NULL",
        [id],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    let ext = Path::new(&path)
        .extension()
        .unwrap_or_default()
        .to_string_lossy()
        .to_lowercase();
    let geo = kind == "video"
        || !"jpg jpeg jfif png webp bmp heic heif tif tiff avif gif"
            .split_whitespace()
            .any(|s| s == ext);
    if m != "GET" {
        let tx = c.transaction()?;
        let t = now();
        let recipe = normalize(b.get("recipe").unwrap_or(b), geo);
        if m == "DELETE" || filters(&recipe).is_empty() {
            tx.execute("DELETE FROM item_edits WHERE item_id=?", [id])?;
        } else {
            tx.execute(
                "INSERT OR REPLACE INTO item_edits VALUES(?,?,?,?)",
                params![id, recipe.to_string(), t, t],
            )?;
        }
        if kind == "video" && b.get("videoPoster").is_some() {
            let poster = &b["videoPoster"];
            if poster.is_null() {
                tx.execute("DELETE FROM video_posters WHERE item_id=?", [id])?;
            } else {
                let frame = val(
                    &poster["frameTime"],
                    0.,
                    (duration.unwrap_or(86400.) - 0.02).max(0.),
                    0.,
                );
                tx.execute(
                    "INSERT OR REPLACE INTO video_posters VALUES(?,?,?,?,?)",
                    params![
                        id,
                        frame,
                        normalize(&poster["recipe"], true).to_string(),
                        t,
                        t
                    ],
                )?;
            }
        }
        super::library::bump(&tx)?;
        tx.commit()?;
    }
    let (recipe, t) = load(c, id)?;
    let poster: Option<(f64, String, i64)> = c
        .query_row(
            "SELECT frame_time,recipe_json,revision FROM video_posters WHERE item_id=?",
            [id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()?;
    let poster = match poster {
        Some((frame, s, rev)) => {
            json!({"frameTime":frame,"recipe":serde_json::from_str::<V>(&s)?,"revision":rev,"updatedAt":rev})
        }
        None => V::Null,
    };
    Ok(
        json!({"editable":true,"editingMode":if geo{"crop"}else{"full"},"itemId":id,"recipe":recipe,"revision":t,"updatedAt":t,"videoPoster":poster}),
    )
}

#[test]
fn legacy_edit_colors() {
    use std::io::Write;
    use std::process::{Command, Stdio};
    // RGB24 reference outputs captured from f22fcd4483 before retiring it.
    let pixels: Vec<u8> = (0..=255u8)
        .flat_map(|i| [i, 255 - i, i.wrapping_mul(73)])
        .collect();
    for (temperature, tint, vibrance, expected) in [
        (1., -1., 0., 5562932657679227942u64),
        (0., 0., 0.7, 10742298873460793375),
        (0., 0., -0.7, 11960603380093740871),
        (-1., 1., 0.5, 15284237963842717830),
    ] {
        let recipe = normalize(
            &json!({"adjustments":{
                "temperature":temperature, "tint":tint, "vibrance":vibrance
            }}),
            false,
        );
        let mut child = Command::new(root().join(FFMPEG))
            .args([
                "-v",
                "error",
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-s",
                "16x16",
                "-i",
                "pipe:0",
                "-vf",
                &filters(&recipe),
                "-pix_fmt",
                "rgb24",
                "-f",
                "rawvideo",
                "pipe:1",
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        child.stdin.take().unwrap().write_all(&pixels).unwrap();
        let output = child.wait_with_output().unwrap();
        assert!(output.status.success());
        assert_eq!(output.stdout.len(), pixels.len());
        let checksum = output
            .stdout
            .iter()
            .fold(0u64, |h, &v| h.wrapping_mul(257).wrapping_add(v as u64));
        assert_eq!(checksum, expected, "{recipe}");
    }
}
