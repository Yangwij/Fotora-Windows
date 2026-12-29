use super::*;
use std::collections::{HashMap, VecDeque};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    mpsc, Mutex,
};

#[derive(Default)]
pub(crate) struct Imports(
    Mutex<Option<Job>>,
    Mutex<Option<Warm>>,
    pub(super) media::Playback,
);
struct Job {
    id: i64,
    token: String,
    scan: Arc<Mutex<V>>,
    cancel: Arc<AtomicBool>,
    decision: mpsc::Sender<bool>,
    worker: Option<thread::JoinHandle<std::result::Result<(), String>>>,
}
impl Drop for Job {
    fn drop(&mut self) {
        self.cancel.store(true, Ordering::Release);
        let _ = self.decision.send(false);
        if let Some(w) = self.worker.take() {
            let _ = w.join();
        }
    }
}
pub(super) struct Pending {
    pub(super) provisional: std::cell::Cell<Option<(i64, i64)>>,
    pub(super) processed: std::cell::Cell<usize>,
    initial: mpsc::Sender<V>,
    decision: mpsc::Receiver<bool>,
    scan: Arc<Mutex<V>>,
    pub(super) cancel: Arc<AtomicBool>,
}
impl Pending {
    pub(super) fn start(&self, id: i64, name: &str, path: &str, new: bool) -> Result<()> {
        *self.scan.lock().unwrap() = json!({"running":true,"phase":"scanning","rootId":id,"rootPath":path,"metadataReady":false});
        self.initial
            .send(json!({"root":{"id":id,"name":name,"path":path},"created":new}))?;
        Ok(())
    }
    pub(super) fn progress(&self, count: usize, end: i64) {
        let mut scan = self.scan.lock().unwrap();
        scan["endId"] = json!(end);
        if self.processed.get() == count {
            scan["readyId"] = json!(end);
        }
        scan["scanned"] = json!(count);
        scan["processed"] = json!(self.processed.get());
        scan["browsable"] = json!(count > 0);
    }
    pub(super) fn check(&self) -> Result<()> {
        if self.cancel.load(Ordering::Acquire) {
            return Err("已取消导入".into());
        }
        Ok(())
    }
    pub(super) fn commit(&self, id: i64, n: usize, stats: V) -> Result<()> {
        self.check()?;
        let mut scan = self.scan.lock().unwrap();
        let end = scan["endId"].as_i64().unwrap_or(0);
        *scan = json!({"summary":stats,"endId":end,"running":false,"rootId":id,"phase":"done","scanned":n,"total":n,"finishedAt":now(),"browsable":true,"browsableAt":now(),"metadataReady":true});
        drop(scan);
        if !self
            .decision
            .recv_timeout(std::time::Duration::from_secs(300))?
        {
            return Err("已取消导入".into());
        }
        Ok(())
    }
}
impl Imports {
    pub(super) fn route(
        &self,
        c: &Connection,
        p: &[&str],
        u: &Url,
        m: &str,
        b: &V,
    ) -> Result<Option<V>> {
        if p == ["thumbs", "atlas", "warm"] && matches!(m, "GET" | "POST") {
            let id = library::active(c)?;
            if id == 0 || b["rootId"].as_i64().is_some_and(|r| r != id) {
                return Err("只能预热当前图库".into());
            }
            if m == "POST" {
                self.schedule(c, id)?;
            }
            let job = self
                .1
                .lock()
                .unwrap()
                .as_ref()
                .and_then(|w| w.queue.lock().unwrap().status.get(&id).cloned());
            return Ok(Some(json!({"job":job,"ok":true})));
        }
        if m == "GET" && p == ["scan"] {
            let guard = self.0.lock().unwrap();
            if let Some(job) = guard.as_ref() {
                if param(u, "rootId").parse::<i64>().ok() == Some(job.id) {
                    return Ok(Some(job.scan.lock().unwrap().clone()));
                }
            }
            return Ok(None);
        }
        if m != "POST" {
            return Ok(None);
        }
        if p == ["roots"] && b["background"] == true {
            let mut guard = self.0.lock().unwrap();
            if guard
                .as_ref()
                .is_some_and(|j| j.worker.as_ref().is_some_and(|w| !w.is_finished()))
            {
                return Err("已有导入任务".into());
            }
            let target = b["path"].as_str().ok_or("缺少路径")?.to_owned();
            let mut db = Connection::open(c.path().ok_or("找不到数据库")?)?;
            let token = format!("{}-{}", std::process::id(), now());
            let (initial, rx) = mpsc::channel();
            let (decision, ack) = mpsc::channel();
            let scan = Arc::new(Mutex::new(V::Null));
            let cancel = Arc::new(AtomicBool::new(false));
            let task = Pending {
                provisional: Default::default(),
                processed: Default::default(),
                initial,
                decision: ack,
                scan: scan.clone(),
                cancel: cancel.clone(),
            };
            let worker = thread::spawn(move || {
                let mut r = library::import(&mut db, &target, Some(&task))
                    .map(|_| ())
                    .map_err(|e| e.to_string());
                if r.is_err() {
                    if let Some((id, previous)) = task.provisional.get() {
                        if let Err(e) = library::discard_import(&mut db, id, previous) {
                            r = Err(format!("清理失败：{e}"));
                        }
                    }
                }
                if let Err(reason) = &r {
                    *task.scan.lock().unwrap() = json!({"running":false,"phase":"error","message":reason,"finishedAt":now()});
                }
                r
            });
            let Ok(mut response) = rx.recv() else {
                return Err(worker
                    .join()
                    .map_err(|_| "扫描异常")?
                    .err()
                    .unwrap_or("无法导入".into())
                    .into());
            };
            let id = response["root"]["id"].as_i64().unwrap();
            response["background"] = json!(true);
            response["importId"] = json!(token);
            *guard = Some(Job {
                id,
                token,
                scan,
                cancel,
                decision,
                worker: Some(worker),
            });
            response["state"] = library::state(c)?;
            return Ok(Some(response));
        }
        if matches!(p, ["imports", "complete" | "cancel"]) {
            let mut guard = self.0.lock().unwrap();
            let job = guard.as_ref().ok_or("没有导入任务")?;
            if b["importId"] != job.token {
                return Err("导入任务不匹配".into());
            }
            let mut job = guard.take().unwrap();
            let complete = p[1] == "complete";
            job.cancel.store(!complete, Ordering::Release);
            let _ = job.decision.send(complete);
            let result = job.worker.take().unwrap().join().map_err(|_| "导入异常")?;
            if complete || result.as_ref().is_err_and(|e| e.starts_with("清理失败")) {
                result?;
            }
            if complete {
                if let Err(err) = self.schedule(c, job.id) {
                    eprintln!("缩略图任务启动失败: {err}");
                }
            }
            return Ok(Some(
                json!({"ok":true,"canceled":!complete,"state":library::state(c)?}),
            ));
        }
        Ok(None)
    }
}

impl Imports {
    // Called on successful import even if the WebView is minimized or showing
    // another collection. A revision change queues at most one job per root.
    pub(super) fn rebuild(&self, c: &Connection, id: i64) -> Result<()> {
        if let Some(w) = self.1.lock().unwrap().as_ref() {
            w.queue.lock().unwrap().status.remove(&id);
        }
        self.schedule(c, id)
    }
    pub(super) fn schedule(&self, c: &Connection, id: i64) -> Result<()> {
        let added: Option<i64> = c
            .query_row(
                "SELECT added_at FROM roots WHERE id=? AND import_id IS NULL",
                [id],
                |r| r.get(0),
            )
            .optional()?;
        let Some(added) = added else { return Ok(()) };
        let signature = format!("{id}-{added}-{}", library::revision(c)?);
        let mut slot = self.1.lock().unwrap();
        if slot
            .as_ref()
            .is_none_or(|w| w.worker.as_ref().is_none_or(|t| t.is_finished()))
        {
            *slot = Some(Warm::start(c)?);
        }
        let warm = slot.as_ref().unwrap();
        let mut queue = warm.queue.lock().unwrap();
        if queue
            .status
            .get(&id)
            .is_some_and(|s| s["signature"] == signature && s["status"] != "error")
        {
            return Ok(());
        }
        let total:i64=c.query_row("SELECT count(*) FROM items WHERE root_id=? AND ignored_at=0 AND deleted_at IS NULL AND hidden_at IS NULL AND live_photo_id IS NULL",[id],|r|r.get(0))?;
        queue.status.insert(id,json!({"scope":format!("root:{id}"),"signature":signature,"status":"running","totalPages":(total+63)/64,"processedPages":0,"completedPages":0,"failedPages":0,"processedItems":0,"failedItems":0,"totalItems":total,"canceled":false}));
        queue.jobs.retain(|j| j.id != id);
        queue.jobs.push_front(Page {
            id,
            added,
            signature,
            after: 0,
        });
        warm.worker.as_ref().unwrap().thread().unpark();
        Ok(())
    }
}

struct Page {
    id: i64,
    added: i64,
    signature: String,
    after: i64,
}
#[derive(Default)]
struct Queue {
    jobs: VecDeque<Page>,
    status: HashMap<i64, V>,
}
struct Warm {
    queue: Arc<Mutex<Queue>>,
    stop: Arc<AtomicBool>,
    worker: Option<thread::JoinHandle<()>>,
}
impl Drop for Warm {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(t) = self.worker.take() {
            t.thread().unpark();
            let _ = t.join();
        }
    }
}
impl Warm {
    fn start(c: &Connection) -> Result<Self> {
        let conn = Connection::open(c.path().ok_or("找不到数据库")?)?;
        let queue = Arc::new(Mutex::new(Queue::default()));
        let stop = Arc::new(AtomicBool::new(false));
        let (tasks, cancel) = (queue.clone(), stop.clone());
        let worker = thread::spawn(move || {
            let mut decoder = media::GalleryDecoder::default();
            while !cancel.load(Ordering::Acquire) {
                let next = tasks.lock().unwrap().jobs.pop_front();
                let Some(mut page) = next else {
                    decoder = media::GalleryDecoder::default();
                    thread::park();
                    continue;
                };
                // Drop the statement and its read snapshot before decoding.
                let ids = (|| -> rusqlite::Result<Vec<i64>> {
                    let mut stmt=conn.prepare_cached("SELECT i.id FROM items i JOIN roots r ON r.id=i.root_id WHERE i.root_id=? AND r.added_at=? AND i.id>? AND i.ignored_at=0 AND i.deleted_at IS NULL AND i.hidden_at IS NULL AND i.live_photo_id IS NULL ORDER BY i.id LIMIT 64")?;
                    let rows =
                        stmt.query_map(params![page.id, page.added, page.after], |r| r.get(0))?;
                    rows.collect()
                })();
                let mut failed = 0;
                if let Ok(ids) = &ids {
                    for &item in ids {
                        if cancel.load(Ordering::Acquire) {
                            return;
                        }
                        // Yield briefly to viewer requests without starving background work.
                        for _ in 0..5 {
                            if !media::busy() {
                                break;
                            }
                            thread::sleep(std::time::Duration::from_millis(6));
                            if cancel.load(Ordering::Acquire) {
                                return;
                            }
                        }
                        if media::warm_gallery(&conn, item, &mut decoder).is_err() {
                            failed += 1;
                        }
                        page.after = item;
                        // One background decoder, with a gap for interactive reads.
                        thread::sleep(std::time::Duration::from_millis(3));
                    }
                }
                let mut q = tasks.lock().unwrap();
                let Some(job) = q.status.get_mut(&page.id) else {
                    continue;
                };
                if job["signature"] != page.signature {
                    continue;
                }
                let ids = match ids {
                    Ok(ids) => ids,
                    Err(e) => {
                        job["status"] = json!("error");
                        job["message"] = json!(e.to_string());
                        continue;
                    }
                };
                if !ids.is_empty() {
                    let field = if failed > 0 {
                        "failedPages"
                    } else {
                        "completedPages"
                    };
                    for (key, inc) in [
                        ("processedPages", 1),
                        (field, 1),
                        ("processedItems", ids.len()),
                        ("failedItems", failed),
                    ] {
                        job[key] = json!(job[key].as_u64().unwrap_or(0) + inc as u64);
                    }
                }
                if ids.len() == 64 {
                    q.jobs.push_back(page);
                } else {
                    job["status"] = json!(if job["failedItems"] == 0 {
                        "done"
                    } else {
                        "partial"
                    });
                }
            }
        });
        Ok(Self {
            queue,
            stop,
            worker: Some(worker),
        })
    }
}
