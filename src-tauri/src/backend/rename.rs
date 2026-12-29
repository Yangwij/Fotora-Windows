use super::*;
use std::{collections::HashSet, os::windows::ffi::OsStrExt};
#[link(name = "kernel32")]
extern "system" {
    fn MoveFileW(from: *const u16, to: *const u16) -> i32;
}
// MoveFileW fails instead of overwriting a name created between preflight and commit.
fn move_file(from: &Path, to: &Path) -> std::io::Result<()> {
    let wide = |p: &Path| {
        p.as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect::<Vec<_>>()
    };
    let (src, dst) = (wide(from), wide(to));
    if unsafe { MoveFileW(src.as_ptr(), dst.as_ptr()) } == 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(())
}
struct Journal(Vec<(PathBuf, PathBuf)>);
impl Journal {
    fn stage(&mut self, src: &Path, dst: &Path) -> Result<()> {
        move_file(src, dst)?;
        self.0.push((src.to_owned(), dst.to_owned()));
        Ok(())
    }
}
impl Drop for Journal {
    fn drop(&mut self) {
        for (from, to) in self.0.iter().rev() {
            if let Err(e) = move_file(to, from) {
                eprintln!("无法恢复 {} 至 {}: {e}", to.display(), from.display());
            }
        }
    }
}
fn key(p: &Path) -> String {
    p.to_string_lossy().to_lowercase()
}
pub(super) fn batch(c: &mut Connection, rid: i64, b: &V) -> Result<V> {
    let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let mut plan = vec![];
    let mut sources = HashSet::new();
    let mut targets = HashSet::new();
    let stamp = now();
    for e in b["entries"].as_array().ok_or("缺少编号列表")? {
        let id = e["id"].as_i64().ok_or("找不到照片")?;
        let name = e["baseName"].as_str().unwrap_or("").trim();
        if name.is_empty()
            || name.ends_with('.')
            || name.encode_utf16().count() > 180
            || name
                .chars()
                .any(|s| s.is_control() || "<>:\"/\\|?*".contains(s))
        {
            return Err("无效的文件名".into());
        }
        let live:Option<i64>=tx.query_row("SELECT live_video_id FROM items WHERE id=? AND root_id=? AND deleted_at IS NULL AND ignored_at=0",[id,rid],|r|r.get(0))?;
        for item in std::iter::once(id).chain(live) {
            let path: String = tx.query_row(
                "SELECT path FROM items WHERE id=? AND root_id=?",
                [item, rid],
                |r| r.get(0),
            )?;
            let src = PathBuf::from(&path);
            if !src.is_file() || fs::symlink_metadata(&src)?.is_symlink() {
                return Err("找不到原文件".into());
            }
            if !sources.insert(key(&src)) {
                continue;
            }
            let ext = src.extension().ok_or("没有扩展名")?.to_string_lossy();
            let dst = src.with_file_name(format!("{name}.{ext}"));
            if !targets.insert(key(&dst)) {
                return Err("编号后出现重复文件名".into());
            }
            let tmp = src.with_file_name(format!(".fotora-{stamp}-{item}.stage"));
            plan.push((item, src, tmp, dst));
        }
    }
    if plan.is_empty() {
        return Err("没有可改名的文件".into());
    }
    let mut journal = Journal(vec![]);
    let mut backups = vec![];
    for (id, src, tmp, _) in &plan {
        journal.stage(src, tmp)?;
        tx.execute(
            "UPDATE items SET path=? WHERE id=?",
            params![tmp.to_str(), id],
        )?;
    }
    for (id, _, _, dst) in &plan {
        if dst.exists() {
            if !dst.is_file() || fs::symlink_metadata(dst)?.is_symlink() {
                return Err("目标不是普通文件".into());
            }
            let backup = dst.with_file_name(format!(".fotora-{stamp}-{id}.backup"));
            journal.stage(dst, &backup)?;
            backups.push(backup);
        }
        let old: Option<i64> = tx
            .query_row(
                "SELECT id FROM items WHERE path=? COLLATE NOCASE",
                [dst.to_str()],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(old) = old {
            for table in [
                "item_albums",
                "item_metadata_overrides",
                "item_edits",
                "video_posters",
                "photo_wall_crops",
                "masonry_wall_crops",
                "filmroll_wall_crops",
                "mosaic_wall_crops",
            ] {
                tx.execute(&format!("DELETE FROM {table} WHERE item_id=?"), [old])?;
            }
            tx.execute(
                "UPDATE albums SET cover_item_id=NULL WHERE cover_item_id=?",
                [old],
            )?;
            tx.execute(
                "UPDATE items SET live_video_id=NULL WHERE live_video_id=?",
                [old],
            )?;
            tx.execute(
                "UPDATE items SET live_photo_id=NULL WHERE live_photo_id=?",
                [old],
            )?;
            tx.execute("DELETE FROM items WHERE id=?", [old])?;
        }
    }
    let mut items = vec![];
    for (id, src, tmp, dst) in &plan {
        journal.stage(tmp, dst)?;
        tx.execute(
            "UPDATE items SET path=?,name=? WHERE id=?",
            params![dst.to_str(), dst.file_name().and_then(|v| v.to_str()), id],
        )?;
        tx.execute(
            "UPDATE item_metadata_overrides SET name_override=NULL WHERE item_id=?",
            [id],
        )?;
        items.push(json!({"id":id,"from":src,"to":dst}));
    }
    tx.execute("DELETE FROM meta WHERE key='native_undo'", [])?;
    library::bump(&tx)?;
    tx.commit()?;
    journal.0.clear();
    for backup in &backups {
        let _ = fs::remove_file(backup);
    }
    Ok(json!({"renamed":items.len(),"replaced":backups.len(),"items":items}))
}
