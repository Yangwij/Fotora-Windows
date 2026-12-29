const ROOT_IMPORT_POLL_MS = 180;

// A preview may update the current collection, but must never navigate
// back over a menu action, viewer, map, or slideshow.
const wallImportCursors = new WeakMap();
async function appendWallBatch(ctx, end) {
  const playback = state.photoWallPlayback;
  const frame = photoWallFrame;
  if (!end || !playback?.photos || !frame || !state.photoWall ||
      photoWallTransition === "exiting" || state.activeRootId !== ctx.rootId ||
      (state.activeId !== "library" && !Number.isInteger(state.activeId))) return;
  const album = state.activeId;
  const after = wallImportCursors.get(playback) || 0;
  if (after >= end) return;
  const kind = playback.wallKind || 'photo';
  const data = await api('/api/library/batch?after=' + after + '&end=' + end +
    '&wall=' + encodeURIComponent(kind + '-wall'));
  if (playback !== state.photoWallPlayback || frame !== photoWallFrame ||
      photoWallTransition === "exiting" || state.activeId !== album ||
      ctx.cancelled || state.activeRootId !== ctx.rootId) return;
  const photos = data.items.filter(item => item.kind === "photo" && item.rootId === ctx.rootId &&
    (album === "library" || item.albumId === album));
  wallImportCursors.set(playback, end);
  if (!photos.length) return;
  const index = new Map(playback.photos.map((photo, i) => [photo.id, i]));
  const delta = [];
  for (const item of photos) {
    const i = index.get(item.id);
    if (i === undefined) {
      playback.photos.push(item);
      delta.push(item);
    } else if (playback.photos[i].metaState === "pending") {
      const updated = {...playback.photos[i], ...item};
      playback.photos[i] = updated;
      delta.push(updated);
    }
  }
  if (delta.length && photoWallReady && frame.contentWindow) {
    const payload = photoWallAppPayload({...playback, photos: delta});
    frame.contentWindow.postMessage({type:"photo-wall:append",
      seed: playback.seed, items: payload.items}, location.origin);
  }
}

async function refreshImportPreview(ctx, scan) {
  if (!ctx.created || ctx.canceling) return;
  if (state.photoWall) return appendWallBatch(ctx, scan.readyId);
  if (window.albumSlideshow?.isOpen() && state.activeRootId === ctx.rootId &&
      state.activeId === "library" && ctx.slidesEnd !== scan.endId) {
    const generation = window.albumSlideshow.generation();
    const batch = await api('/api/library/batch?after=' + (ctx.slidesEnd || 0) + '&end=' + scan.endId);
    if (generation === window.albumSlideshow.generation() && !ctx.canceling &&
        state.activeRootId === ctx.rootId && state.activeId === "library") {
      window.albumSlideshow.append(photoWallCandidates(batch.items));
      ctx.slidesEnd = scan.endId;
    }
    return;
  }
  if (shouldDeferLiveRefresh(true)) return;
  const first = !ctx.preview;
  if (first && ctx.navigation !== navSelectionSeq) return;
  if (!first && (state.activeRootId !== ctx.rootId || state.activeId !== "library")) return;
  const key = [scan.scanned, scan.processed].join("/");
  if (key === ctx.key || performance.now() < ctx.nextRefresh) return;
  const seq = navSelectionSeq;
  const after = first ? 0 : ctx.confirmedId || 0;
  const [snapshot, collection] = await Promise.all([
    api("/api/state"), api('/api/library/batch?after=' + after + '&end=' + scan.endId),
  ]);
  if (seq !== navSelectionSeq || ctx.canceling || state.rootImport !== ctx ||
      shouldDeferLiveRefresh(true) || snapshot.activeRootId !== ctx.rootId ||
      collection.items.some(item => item.rootId !== ctx.rootId)) return;
  const anchor = !first && libraryTimelineAnchorSnapshot();
  const top = first ? 0 : $("#content").scrollTop;
  if (first) {
    clearSelection();
    resetPhotoWallLibraryState();
    invalidateLocationItems();
    state.activeId = "library";
    state.album = null;
    navSelectionSeq++;
  }
  applyState(snapshot);
  lastRev = snapshot.revision;
  mergeImportBatch(ctx, collection.items, first);
  ctx.confirmedId = scan.readyId || 0;
  state.items = visibleAlbumItems();
  ctx.preview = true;
  ctx.key = key;
  ctx.nextRefresh = performance.now() + 950;
  render();
  $("#content").scrollTop = top;
  if (anchor) scrollToLibraryTimelineAnchor(anchor);
}

const importCountFormat = new Intl.NumberFormat("en-US");
function formatImportProgress(scan) {
  const counts = importCountFormat.format(scan.processed ?? 0) + " / " +
    importCountFormat.format(scan.scanned);
  return tr("正在导入 " + counts + " 项", "Importing " + counts + " items");
}

async function waitForRootImport(
  rootId,
  requestedAt,
  statusText,
  importContext = null,
) {
  const cancelledError = () => {
    const error = new Error("已取消导入");
    error.code = "ROOT_IMPORT_CANCELLED";
    return error;
  };
  while (true) {
    if (importContext?.cancelled) throw cancelledError();
    const scan = await api(`/api/scan?rootId=${encodeURIComponent(rootId)}`);
    if (importContext?.canceling) await importContext.cancelPromise;
    if (importContext?.cancelled) throw cancelledError();
    if (scan.running) {
      if (scan.browsable && importContext) {
        try {
          await refreshImportPreview(importContext, scan);
        } catch (error) {
          if (!importContext.warned) toast(error.message);
          importContext.warned = true;
        }
      }
      if (!importContext?.canceling) {
        state.busy = scan.scanned
          ? formatImportProgress(scan)
          : statusText;
        renderStatus();
      }
    } else if (
      scan.browsable === true &&
      Number(scan.browsableAt) >= Number(requestedAt)
    ) {
      return {
        rootId,
        importId: importContext?.importId || null,
        browsable: true,
        summary:scan.summary,
        endId: scan.endId,
        metadataReady: scan.metadataReady === true,
      };
    } else if (
      scan.phase === "done" &&
      Number(scan.finishedAt) >= Number(requestedAt)
    ) {
      await new Promise((resolve) =>
        window.setTimeout(resolve, ROOT_IMPORT_POLL_MS),
      );
      return {
        rootId,
        importId: importContext?.importId || null,
      };
    } else if (
      scan.phase === "error" &&
      Number(scan.finishedAt) >= Number(requestedAt)
    ) {
      throw new Error(scan.message || "导入图库失败");
    } else if (scan.phase === "canceled") {
      if (importContext?.cancelPromise) await importContext.cancelPromise;
      throw cancelledError();
    }
    await new Promise((resolve) =>
      window.setTimeout(resolve, ROOT_IMPORT_POLL_MS),
    );
  }
}

let rootImportInProgress = false;

async function cancelRootImport() {
  const importContext = state.rootImport;
  if (!importContext || importContext.canceling) return;
  importContext.canceling = true;
  state.busy = `正在取消导入 ${importContext.path}`;
  renderStatus();
  importContext.cancelPromise = api("/api/imports/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ importId: importContext.importId }),
  }).then(
    (result) => {
      importContext.cancelResult = result;
      importContext.cancelled = true;
      return result;
    },
    (error) => {
      importContext.cancelError = error;
      return null;
    },
  );
  const result = await importContext.cancelPromise;
  if (
    !result &&
    state.rootImport === importContext &&
    !importContext.cancelled
  ) {
    importContext.canceling = false;
    state.busy = `正在导入 ${importContext.path}`;
    renderStatus();
    toast(`取消导入失败：${importContext.cancelError?.message || "请重试"}`);
  }
}

async function applyImportedRootState(finalState, importContext = null) {
  // The library opens on photos. Album cards request their own covers on demand.
  if (shouldDeferLiveRefresh()) {
    state.busy = "";
    markPendingExternalUpdate();
    return;
  }
  applyState(finalState);
  resetPhotoWallLibraryState();
  invalidateLocationItems();
  /* 换了图库，档位回到标准档：下一次浏览从默认大小开始。 */
  resetGalleryZoomForViewChange();
  navSelectionSeq += 1;
  state.activeId = "library";
  lastRev = Number(finalState.revision) || lastRev;
  const ready = await prepareLibraryFirstScreen();
  if (!ready) {
    if (state.rootImport === importContext) state.rootImport = null;
    return;
  }
  rememberActiveView();
  state.rootImport = null;
  state.busy = "";
  render();
}

function queueImportedRootActivation(importContext) {
  pendingImportedRootActivation = {
    importContext,
    activatedState: null,
  };
  state.rootImport = null;
  const deferred = shouldDeferLiveRefresh();
  state.busy = deferred ? "" : "图库导入完成，正在打开…";
  renderStatus();

  schedulePendingUpdateFlush(0);
}

async function flushPendingRootImport() {
  const pending = pendingImportedRootActivation;
  if (!pending) return true;
  if (shouldDeferLiveRefresh()) {
    schedulePendingUpdateFlush();
    return false;
  }
  try {
    let finalState = pending.activatedState;
    if (!finalState) {
      const completed = await api("/api/imports/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          importId: pending.importContext.importId,
          rootId: pending.importContext.rootId,
        }),
      });
      finalState = completed.state || (await api("/api/state"));
      pending.activatedState = finalState;
    }
    if (shouldDeferLiveRefresh()) {
      schedulePendingUpdateFlush();
      return false;
    }
    pendingImportedRootActivation = null;
    await applyImportedRootState(finalState, pending.importContext);
    importReport(pending.importContext);
    return true;
  } catch (err) {
    pending.activatedState = null;
    pendingUpdateFlushTimer && window.clearTimeout(pendingUpdateFlushTimer);
    pendingUpdateFlushTimer = window.setTimeout(() => {
      pendingUpdateFlushTimer = 0;
      void flushPendingUpdate();
    }, POLL_MS);
    console.error("[图库导入切换失败]", err.message || String(err));
    return false;
  }
}

async function pickFolder(resumePath = "") {
  if (rootImportInProgress) {
    toast("正在导入图库，请等待当前任务完成");
    return;
  }
  if (pendingImportedRootActivation) {
    toast(
      uiLanguageIsEnglish()
        ? "The imported library is waiting to open after you leave the current view."
        : "新图库已导入，退出当前界面后会生效",
    );
    return;
  }
  if (exportInFlight || state.exportTask) {
    toast("正在导出项目，请等待当前任务完成");
    return;
  }
  rootImportInProgress = true;
  try {
    const picked = resumePath ? {path:resumePath} : await api("/api/pick-folder", { method: "POST" });
    if (!picked.path) return;
    /* 首次导入没有旧图库时，主窗口仍然可以立即进入应用外壳。
       扫描与提交在后台继续，底部保留取消入口，不再把整个界面藏在启动遮罩后面。 */
    showWindowWithInterface();
    /* 选定文件夹后立即收起图库列表，不等导入完成；
       取消选择文件夹则不改变展开状态。 */
    if (state.libraryPickerOpen) void toggleLibraryPicker();
    state.busy = tr("正在导入…", "Importing…");
    renderStatus();
    const requestedAt = Date.now();
    const navigation = navSelectionSeq;
    const res = await api("/api/roots", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: picked.path, background: true }),
    });
    const importContext = {
      navigation, created: res.created, nextRefresh: 0,
      importId: res.importId,
      rootId: Number(res.root?.id),
      path: picked.path,
      canceling: false,
      cancelled: false,
      cancelPromise: null,
      cancelResult: null,
      cancelError: null,
    };
    if (res.background) {
      state.rootImport = importContext;
      renderStatus();
    }
    if (res.background) {
      const finishedScan = await waitForRootImport(
        res.root.id,
        requestedAt,
        tr("正在导入…", "Importing…"),
        importContext,
      );
      importContext.summary=finishedScan.summary;
      if (importContext.created) {
        importContext.canceling = true;
        const completed = await api("/api/imports/complete", {
          method: "POST", body: JSON.stringify({ importId: res.importId }),
        });
        importReport(importContext);
        state.rootImport = null;
        state.busy = "";
        renderStatus();
        if (state.photoWall) {
          void appendWallBatch(importContext, finishedScan.endId).catch(error => toast(error.message));
        }
        if (!importContext.preview && navigation === navSelectionSeq &&
            !shouldDeferLiveRefresh() && completed.state.activeRootId === importContext.rootId) {
          await applyImportedRootState(completed.state);
        } else {
          markPendingExternalUpdate();
        }
        return;
      }
      queueImportedRootActivation(importContext);
      await flushPendingUpdate();
      return;
    }
    await applyImportedRootState(res.state);
  } catch (err) {
    const importContext = state.rootImport;
    state.busy = "";
    state.rootImport = null;
    if (err?.code === "ROOT_IMPORT_CANCELLED") {
      const cancelledState = importContext?.cancelResult?.state;
      if (cancelledState) {
        if (importContext.preview && state.activeRootId === importContext.rootId) {
          navSelectionSeq++;
          state.activeId = "library";
          state.album = null;
          state.items = state.albumItems = state.albumItemsRaw = [];
          clearSelection();
          resetPhotoWallLibraryState();
        }
        applyState(cancelledState);
        invalidateLocationItems();
        lastRev = Number(cancelledState.revision) || 0;
        rememberActiveView();
        render();
        markPendingExternalUpdate();
        toast("已取消导入图库");
      } else {
        renderStatus();
        toast(
          `取消导入失败：${importContext?.cancelError?.message || err.message}`,
        );
      }
      return;
    }
    renderStatus();
    markPendingExternalUpdate();
    alert(err.message);
  } finally {
    rootImportInProgress = false;
  }
}

async function switchRoot(rootId) {
  if (Number(rootId) === Number(state.activeRootId)) return true;
  const root = state.roots.find((entry) => Number(entry.id) === Number(rootId));
  if (!root) return false;
  if (root.available === false) {
    toast("这个根目录暂时无法访问");
    return false;
  }
  const contentCrossfade = beginContentCrossfade();
  closeMenu({ duration: 120 });
  state.busy = `正在切换到 ${root.name || root.path}`;
  renderStatus();
  try {
    const res = await api(`/api/roots/${root.id}/activate`, { method: "POST" });
    state.select = false;
    clearSelection();
    state.cursor = -1;
    state.photoWall = false;
    state.photoWallPlayback = null;
    state.copyTarget = false;
    state.copyTargetParentId = null;
    state.edit = false;
    await preloadCoverThumbs(res.state);
    applyState(res.state);
    resetPhotoWallLibraryState();
    invalidateLocationItems();
    resetGalleryZoomForViewChange();
    state.activeId = "library";
    state.album = null;
    state.items = [];
    state.albumItems = [];
    state.albumItemsRaw = [];
    state.expanded.clear();
    /* 新根目录从自己的 revision 开始取列表，避免仍以旧图库的版本号建缓存。 */
    lastRev = Number(res.state.revision) || 0;
    await prepareLibraryFirstScreen();
    await loadLibrary();
    rememberActiveView();
    state.busy = "";
    playContentCrossfade(contentCrossfade);
    render();
    startContentCrossfadeFade(
      contentCrossfade,
      ".photo-grid .tile, .album-card",
    );
    void promptFolderImports();
    return true;
  } catch (err) {
    cancelContentCrossfade(contentCrossfade);
    state.busy = "";
    renderStatus();
    toast(err.message);
    return false;
  }
}

async function switchToNextRoot() {
  const roots = state.roots.filter((root) => root.available !== false);
  if (!roots.length) {
    toast("未导入文件夹");
    return false;
  }
  if (roots.length === 1) {
    toast("只有一个可用图库");
    return false;
  }
  const currentIndex = roots.findIndex(
    (root) => Number(root.id) === Number(state.activeRootId),
  );
  const next = roots[(currentIndex + 1) % roots.length];
  return switchRoot(next.id);
}

/* ------------------- 自动更新（磁盘一变，界面自己刷） ------------------- */

