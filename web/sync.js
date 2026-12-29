let lastRev = null;
let pendingUpdate = false;
let pendingUpdateFlushTimer = 0;
let pendingUpdateFlushRunning = false;
let pendingImportedRootActivation = null;
const POLL_MS = 2000;
const PENDING_UPDATE_RETRY_MS = 250;

function hasVisibleDialogSurface() {
  return [...document.querySelectorAll('[role="dialog"]')].some(
    (dialog) =>
      !dialog.hidden &&
      dialog.getAttribute("aria-hidden") !== "true" &&
      dialog.getClientRects().length > 0,
  );
}

/* 所有会占用当前照片集合的交互都走这一扇门。新增查看模式时只要接入这里，
   外部扫描、封面刷新和新图库激活就都不会在用户操作中途替换 DOM。 */
function shouldDeferLiveRefresh(importPreview = false) {
  return Boolean(
    (!importPreview && state.rootImport) ||
    menuOpen ||
    pickerOpen ||
    contextMenuOpen ||
    state.libraryPickerOpen ||
    state.select ||
    state.copyTarget ||
    state.edit ||
    state.filmstrip ||
    state.photoWall ||
    photoWallTransition !== "idle" ||
    state.activeId === "photoWall" ||
    state.albumMapOpen ||
    (state.activeId === "locations" && state.locationSubview === "map") ||
    photoEditorOpen ||
    !$("#viewer").hidden ||
    galleryZoomBusy ||
    document.documentElement.classList.contains("gallery-is-scrolling") ||
    albumGesture ||
    albumSettling ||
    window.albumSlideshow?.isOpen() ||
    hasVisibleDialogSurface(),
  );
}

function schedulePendingUpdateFlush(delay = PENDING_UPDATE_RETRY_MS) {
  if (
    pendingUpdateFlushTimer ||
    (!pendingUpdate && !pendingImportedRootActivation)
  ) {
    return;
  }
  pendingUpdateFlushTimer = window.setTimeout(() => {
    pendingUpdateFlushTimer = 0;
    void flushPendingUpdate();
  }, delay);
}

function markPendingExternalUpdate() {
  pendingUpdate = true;
  schedulePendingUpdateFlush();
}

async function pollRevision() {
  let info;
  try {
    info = await api("/api/revision");
  } catch {
    return; /* 服务没起来就先不管，下一轮再说 */
  }
  if (lastRev === null) {
    lastRev = info.rev;
    if (
      state.activeId === "locations" &&
      state.locationItemsRevision === null
    ) {
      state.locationItemsRevision = info.rev;
    }
    if (pendingUpdate || pendingImportedRootActivation) {
      void flushPendingUpdate();
    }
    return;
  }
  if (info.rev !== lastRev) {
    lastRev = info.rev;
    markPendingExternalUpdate();
  }
  if (pendingUpdate || pendingImportedRootActivation) {
    await flushPendingUpdate();
  }
}

async function applyExternalUpdate({ force = false } = {}) {
  if (!force && shouldDeferLiveRefresh()) {
    markPendingExternalUpdate();
    return false;
  }
  const scrollTop = $("#content").scrollTop;
  const photoAnchor =
    state.activeId === "library" ||
    (Number.isInteger(state.activeId) && albumById(state.activeId))
      ? libraryTimelineAnchorSnapshot()
      : null;
  state.busy = "文件夹有更新，正在刷新…";
  renderStatus();
  try {
    const data = await api("/api/state");
    await preloadChangedCoverThumbs(state.albums, data);
    if (shouldDeferLiveRefresh()) {
      markPendingExternalUpdate();
      return false;
    }
    applyState(data);
    if (state.activeId === "locations") {
      await reloadActiveCollection();
    } else if (state.activeId === "trash") {
      await loadTrash();
    } else if (state.activeId === "library") {
      await loadLibrary();
    } else if (state.activeId === "photoWall") {
      await loadPhotoWallAlbums();
    } else if (state.activeId === "favorites") {
      await loadFavorites();
    } else if (state.activeId !== "all" && albumById(state.activeId)) {
      await loadAlbum(state.activeId);
    } else if (state.activeId !== "all") {
      /* 当前这个相簿在磁盘上被删掉了 */
      fallbackToAllAlbums();
    }
    if (shouldDeferLiveRefresh()) {
      markPendingExternalUpdate();
      return false;
    }
  } catch {
    /* 读失败就保持原样，等下一轮 */
    pendingUpdate = true;
    return false;
  } finally {
    state.busy = "";
  }
  render();
  $("#content").scrollTop = scrollTop; /* 别把人家的浏览位置顶回去 */
  if (photoAnchor) scrollToLibraryTimelineAnchor(photoAnchor);
  void promptFolderImports();
  return true;
}

async function flushPendingUpdate() {
  if (
    pendingUpdateFlushRunning ||
    (!pendingUpdate && !pendingImportedRootActivation)
  ) {
    return false;
  }
  if (shouldDeferLiveRefresh()) {
    schedulePendingUpdateFlush();
    return false;
  }
  pendingUpdateFlushRunning = true;
  try {
    if (pendingImportedRootActivation) {
      const activated = await flushPendingRootImport();
      if (!activated) return false;
    }
    if (!pendingUpdate) return true;
    pendingUpdate = false;
    const applied = await applyExternalUpdate({ force: true });
    if (!applied) pendingUpdate = true;
    return applied;
  } finally {
    pendingUpdateFlushRunning = false;
    if (pendingUpdate || pendingImportedRootActivation) {
      schedulePendingUpdateFlush();
    }
  }
}

let undoing = false;

async function undoLast(revision) {
  if (undoing) return;
  undoing = true;
  if (!$("#viewer").hidden) closeViewer();
  closeMenu();
  hidePickerNow();
  /* 撤销完全静默：状态条出现会让内容区高度先缩再长，产生一次跳闪。 */
  state.busy = "";
  renderStatus();
  quietUntil = Date.now() + 4000;
  const beforeCards = captureAlbumCardLayout();
  const beforeSidebar = captureSidebarAlbumLayout();
  const contentScrollTop = $("#content").scrollTop;
  const sidebarScrollTop = $("#sidebarList").scrollTop;

  try {
    const res = await api("/api/undo", { method: "POST",body:JSON.stringify({revision}) });
    $("#notice-undo")?.remove();
    toast(tr("已撤销","Undone"),2000);
    /* 先把恢复后的封面解码好，再替换 DOM；否则新卡片会先空一帧。 */
    await preloadCoverThumbs(res.state);
    applyState(res.state);

    /* 撤销可能把当前相簿整个收掉（比如撤销新建），那就回「所有相簿」 */
    state.select = false;
    clearSelection();
    state.cursor = -1;
    if (state.activeId === "locations") {
      await reloadActiveCollection();
    } else if (state.activeId === "trash") {
      await loadTrash();
    } else if (state.activeId === "library") {
      await loadLibrary();
    } else if (state.activeId === "favorites") {
      await loadFavorites();
    } else if (state.activeId !== "all" && albumById(state.activeId)) {
      await loadAlbum(state.activeId);
    } else if (state.activeId !== "all") {
      fallbackToAllAlbums();
    }

    if (res.kind === "location") {
      locationAssignTarget = null;
      const refreshed = new Map(
        [...state.items, ...state.albumItemsRaw, ...state.locationItemsRaw].map(
          (item) => [Number(item.id), item],
        ),
      );
      state.albumMapItems = state.albumMapItems.map(
        (item) => refreshed.get(Number(item.id)) || item,
      );
    }
    state.busy = "";
    render();
    $("#content").scrollTop = contentScrollTop;
    $("#sidebarList").scrollTop = sidebarScrollTop;
    if (res.kind === "trash-album") {
      const restoredPaths = new Set(
        (res.result?.items || [])
          .map((item) => String(item.path || "").toLowerCase())
          .filter(Boolean),
      );
      const restoredIds = state.albums
        .filter((album) => restoredPaths.has(String(album.path).toLowerCase()))
        .map((album) => album.id);
      animateRestoredAlbum(restoredIds, beforeCards, beforeSidebar);
    }
    lastRev = (await api("/api/revision")).rev;
  } catch (err) {
    state.busy = "";
    renderStatus();
    toast(err.message);
  } finally {
    undoing = false;
  }
}

async function removeRoot(rootId, { confirmRemoval = true } = {}) {
  const root = state.roots.find((r) => r.id === rootId);
  if (!root) return false;
  if (confirmRemoval) {
    const confirmed = await askConfirm($("#sidebarOptionsBtn"), {
      title: `移除图库“${root.name || root.path}”？`,
      message: root.path,
      note: tr("磁盘原文件会保留。图库索引、相簿、收藏、评分、编辑和最近删除记录会永久清除，无法撤销。","Original files stay on disk. The index, albums, favorites, ratings, edits and Recently Deleted records will be permanently removed."),
      actionText: "移除",
      wide:true,
      centered: true,
    });
    if (!confirmed) return false;
  }
  const removedActive = Number(rootId) === Number(state.activeRootId);
  closeMenu({ duration: 0, endScale: 1 });
  state.busy = `正在移除 ${root.name || root.path}`;
  renderStatus();
  try {
    const res = await api(`/api/roots/${rootId}`, { method: "DELETE" });
    state.select = false;
    clearSelection();
    applyState(res.state);
    invalidateLocationItems();
    if (!state.roots.length) {
      resetGalleryZoomForViewChange();
      state.activeId = "library";
      state.album = null;
      state.items = [];
      state.albumItems = [];
      state.albumItemsRaw = [];
      state.trashAlbums = [];
      state.folderPrompts = [];
      state.expanded.clear();
      state.selected.clear();
      state.selectedTrashAlbums.clear();
      state.photoWall = false;
      state.photoWallPlayback = null;
      state.photoWallAlbumId = null;
      state.photoWallSelectMode = null;
      state.copyTarget = false;
      state.copyTargetParentId = null;
      state.edit = false;
      state.select = false;
      rememberActiveView();
    } else if (removedActive) {
      resetGalleryZoomForViewChange();
      state.activeId = "library";
      state.album = null;
      state.items = [];
      state.albumItems = [];
      state.albumItemsRaw = [];
      state.expanded.clear();
      state.photoWall = false;
      state.photoWallPlayback = null;
      state.copyTarget = false;
      state.copyTargetParentId = null;
      resetPhotoWallLibraryState();
      await loadLibrary();
      rememberActiveView();
    } else if (state.activeId !== "all" && !albumById(state.activeId)) {
      fallbackToAllAlbums();
    }
    lastRev = Number(res.state.revision) || 0;
    state.busy = "";
    render();
    return true;
  } catch (err) {
    state.busy = "";
    renderStatus();
    toast(err.message);
    return false;
  }
}

/* ------------------------------ 查看器 ------------------------------ */

function formatSize(bytes) {
  if (!bytes) return "";
  const mb = bytes / 1024 / 1024;
  return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

function formatDate(ms) {
  if (!ms) return "没有拍摄时间";
  const d = new Date(ms);
  if (uiLanguageIsEnglish()) return EN_DATE_TIME_FORMAT.format(d);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function formatInfoDate(ms) {
  if (!ms) return "没有拍摄时间";
  const d = new Date(ms);
  if (uiLanguageIsEnglish()) {
    const date = EN_LONG_DATE_FORMAT.format(d);
    const time = d.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    return `${date} ${time}`;
  }
  const p = (n) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ` +
    `${MENU_WEEKDAYS[d.getDay()]} ${p(d.getHours())}:${p(d.getMinutes())}`
  );
}

function infoHTML(item) {
  const params = [
    item.focal ? `${Math.round(item.focal)}mm` : "",
    item.f_number ? `f/${item.f_number}` : "",
    item.exposure ? `1/${Math.round(1 / item.exposure)}s` : "",
    item.iso ? `ISO ${item.iso}` : "",
  ]
    .filter(Boolean)
    .join("  ");
  const rows = [
    ["日期", formatDate(item.taken_at)],
    ["尺寸", item.width && item.height ? `${item.width} × ${item.height}` : ""],
    ["相机", cameraDisplayName(item.camera) || ""],
    ["镜头", item.lens || ""],
    ["参数", params],
    ["实况", isLivePhoto(item) ? "照片 + 伴随视频" : ""],
    ["大小", formatSize(item.size)],
    ["文件", item.path],
  ].filter(([, v]) => v);
  return rows
    .map(
      ([k, v]) =>
        `<div class="info-row"><span>${k}</span><b>${esc(v)}</b></div>`,
    )
    .join("");
}

