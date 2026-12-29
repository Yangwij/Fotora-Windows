function recoveryAlbumIds(snapshot, fallback = null) {
  const ids = Array.isArray(snapshot?.photoWallPlayback?.albumIds)
    ? snapshot.photoWallPlayback.albumIds
    : [];
  const valid = ids.map(Number).filter((id) => Number.isInteger(id) && id > 0);
  if (valid.length) return [...new Set(valid)];
  const fallbackId = Number(fallback);
  return Number.isInteger(fallbackId) && fallbackId > 0 ? [fallbackId] : null;
}

async function restorePhotoWallFromRecovery(snapshot) {
  const playback = snapshot?.photoWallPlayback;
  if (!playback) return false;
  const wallKind = ["tile", "masonry", "filmroll", "mosaic"].includes(
    playback.wallKind,
  )
    ? playback.wallKind
    : "tile";
  const activeId = snapshot.activeId;
  const albumIds = recoveryAlbumIds(snapshot);
  const selectionMode = albumIds?.length
    ? playback.mode === "albums"
      ? "albums-some"
      : "photos-some"
    : playback.mode === "albums"
      ? "albums-all"
      : "photos-all";

  if (activeId === "photoWall") {
    await loadPhotoWallAlbums();
    if (wallKind === "masonry") {
      return startMasonryWallPlayback(selectionMode, albumIds);
    }
    if (wallKind === "filmroll") {
      return startFilmrollWallPlayback(selectionMode, albumIds);
    }
    if (wallKind === "mosaic") {
      return startMosaicWallPlayback(selectionMode, albumIds);
    }
    return startPhotoWallPlayback(selectionMode, albumIds);
  }

  if (Number.isInteger(Number(activeId)) && albumById(activeId)) {
    if (wallKind === "masonry") return startCurrentMasonryWall();
    if (wallKind === "filmroll") return startCurrentFilmrollWall();
    if (wallKind === "mosaic") return startCurrentMosaicWall();
    return startCurrentPhotoWallAlbumPlayback();
  }

  if (activeId === "library") {
    if (wallKind === "masonry") return startCurrentMasonryWall();
    if (wallKind === "filmroll") return startCurrentFilmrollWall();
    if (wallKind === "mosaic") return startCurrentMosaicWall();
    setPhotoWall(true);
    return state.photoWall === true;
  }
  return false;
}

function restoreSlideshowFromRecovery(snapshot) {
  const saved = snapshot?.slideshow;
  if (!saved?.active) return false;
  const items = photoWallCandidates(state.items);
  if (!items.length) return false;
  const currentPhotoId = Number(saved.currentPhotoId);
  return (
    window.albumSlideshow?.open?.({
      items,
      title: saved.title || "幻灯片",
      startPhotoId:
        Number.isInteger(currentPhotoId) && currentPhotoId > 0
          ? currentPhotoId
          : null,
      startPaused: true,
    }) === true
  );
}

async function restoreRecoveredPresentation() {
  const snapshot = pendingRecoverySnapshot;
  pendingRecoverySnapshot = null;
  if (!snapshot) {
    if (recoveryPlaybackSuppressed) {
      setTimeout(
        () => toast(uiText("上次播放视图未能稳定恢复，已安全返回")),
        180,
      );
    }
    recoveryPlaybackSuppressed = false;
    return false;
  }
  if (snapshot.photoWallPlayback) {
    try {
      return await restorePhotoWallFromRecovery(snapshot);
    } catch {
      return false;
    }
  }
  if (snapshot.slideshow?.active) {
    try {
      return restoreSlideshowFromRecovery(snapshot);
    } catch {
      return false;
    }
  }
  return false;
}

async function restoreActiveView() {
  /* 渲染进程崩溃恢复重载：回到崩溃前视图，不掉回默认图库。 */
  const recoveryParams = new URLSearchParams(location.search);
  const recover = recoveryParams.get("fotora_recover") === "1";
  const recoveryAttempt = Math.max(
    1,
    Number(recoveryParams.get("fotora_recover_attempt")) || 1,
  );
  const recoveryReason = String(
    recoveryParams.get("fotora_recover_reason") || "",
  );
  if (recover) {
    recoveryPlaybackSuppressed =
      recoveryAttempt > 1 || recoveryReason === "oom";
    pendingRecoverySnapshot = null;
    try {
      history.replaceState(null, "", location.pathname + location.hash);
    } catch {}
    const snap = readLastViewSnapshot();
    if (
      recoveryPlaybackSuppressed &&
      (snap?.photoWallPlayback || snap?.slideshow)
    ) {
      recoveryPlaybackSuppressed = true;
    } else {
      pendingRecoverySnapshot = snap || null;
    }
    clearPhotoWallPendingEntry();
    if (snap && snap.activeId && state.roots.length) {
      state.locationSubview = snap.locationSubview || state.locationSubview;
      state.albumMapOpen = false;
      state.albumMapAssignMode = false;
      state.albumMapItems = [];
      state.albumMapReturnFilmstrip = null;
      state.activeId = snap.activeId;
      let restoredCollection = false;
      try {
        if (snap.activeId === "library") {
          await loadLibrary();
          restoredCollection = true;
        } else if (snap.activeId === "photoWall") {
          await loadPhotoWallAlbums();
        } else if (snap.activeId === "favorites") {
          await loadFavorites();
        } else if (snap.activeId === "trash") {
          await loadTrash();
        } else if (snap.activeId !== "all" && albumById(snap.activeId)) {
          await loadAlbum(snap.activeId);
          restoredCollection = true;
        } else if (snap.activeId !== "all" && snap.activeId !== "locations") {
          state.activeId = "library";
          await loadLibrary();
          restoredCollection = true;
        }
        if (restoredCollection) restoreAlbumMapFromSnapshot(snap);
      } catch {
        state.activeId = "library";
        try {
          await loadLibrary();
        } catch {}
      }
      return;
    }
  }
  if (!state.roots.length) {
    state.activeId = "library";
    try {
      await loadLibrary();
    } catch {
      state.busy = "";
      fallbackToAllAlbums();
    }
    return;
  }

  const saved = normalizeDefaultOpenView(defaultOpenView);
  if (!saved) {
    state.activeId = "library";
    try {
      await loadLibrary();
    } catch {
      state.busy = "";
      fallbackToAllAlbums();
    }
    return;
  }

  if (saved === "all") {
    state.activeId = "all";
    return;
  }

  if (saved === "library") {
    state.activeId = "library";
    try {
      await loadLibrary();
    } catch {
      state.busy = "";
      fallbackToAllAlbums();
    }
    return;
  }

  if (saved === "locations") {
    state.activeId = "locations";
    state.locationSubview = "map";
    try {
      await loadLocationItems();
      state.items = sortedLocationItems();
    } catch {
      state.busy = "";
      fallbackToAllAlbums();
    }
    return;
  }

  if (saved === "photoWall") {
    state.activeId = "photoWall";
    state.wallLibraryKind = normalizeWallLibraryKind(photoWallDefaultKind);
    try {
      await loadPhotoWallAlbums();
    } catch {
      state.busy = "";
      fallbackToAllAlbums();
    }
    return;
  }

  if (saved === "favorites") {
    state.activeId = "favorites";
    try {
      await loadFavorites();
    } catch {
      state.busy = "";
      fallbackToAllAlbums();
    }
    return;
  }

  if (saved === "trash") {
    state.activeId = "trash";
    try {
      await loadTrash();
    } catch {
      state.busy = "";
      fallbackToAllAlbums();
    }
    return;
  }

  const id = Number(saved);
  if (!Number.isInteger(id) || !albumById(id)) {
    fallbackToAllAlbums();
    return;
  }

  state.activeId = id;
  try {
    await loadAlbum(id);
  } catch {
    state.busy = "";
    fallbackToAllAlbums();
  }
}

/* 打开时先让上次的封面显示出来。等这些图真的上了屏，再去后台清缓存、重扫，
   免得启动阶段先摆一排空白格。 */
function waitForVisibleCoverImages(timeout = 1200) {
  const imgs = [
    ...document.querySelectorAll(
      ".album-card img, .nav-item img, .photo-grid .tile img",
    ),
  ].filter((img) => {
    if (img.complete) return false;
    const rect = img.getBoundingClientRect();
    return (
      rect.bottom > 0 &&
      rect.top < window.innerHeight &&
      rect.right > 0 &&
      rect.left < window.innerWidth
    );
  });
  if (!imgs.length) return Promise.resolve();
  return new Promise((resolve) => {
    let left = imgs.length;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const one = () => {
      if (--left <= 0) finish();
    };
    for (const img of imgs) {
      img.addEventListener("load", one, { once: true });
      img.addEventListener("error", one, { once: true });
    }
    setTimeout(finish, timeout);
  });
}

let startupCoverSyncStarted = false;
async function syncCoversAfterOpen() {
  if (startupCoverSyncStarted) return;
  startupCoverSyncStarted = true;
  if (state.rootImport || !activeLibraryIsBrowsable()) return;
  let applied = false;
  try {
    const res = await api("/api/covers/refresh", { method: "POST" });
    if (!res.changed) return;
    /* 用户已经开始交互时先记下，退出当前界面后由统一刷新器接手。 */
    if (shouldDeferLiveRefresh()) {
      markPendingExternalUpdate();
      return;
    }
    applied = await applyExternalUpdate();
  } catch {
    /* 后台检查失败就保持上次的封面，下次打开再试。 */
  } finally {
    if (applied) {
      try {
        lastRev = (await api("/api/revision")).rev;
      } catch {}
    }
  }
}

let startupScreenDismissed = false;
function setStartupStatus(message) {
  if (startupScreenDismissed) return;
  const status = $("#startupScreen .startup-copy");
  if (status) status.textContent = message;
}

function dismissStartupScreen({ immediate = false } = {}) {
  if (startupScreenDismissed) return;
  startupScreenDismissed = true;
  const screen = $("#startupScreen");
  if (!screen) return;
  if (immediate) {
    screen.hidden = true;
    return;
  }
  screen.classList.add("is-leaving");
  setTimeout(() => {
    screen.hidden = true;
  }, 110);
}

function showWindowWithInterface() {
  document.documentElement.classList.remove("app-initializing");
  document.documentElement.classList.remove("app-recovering");
  dismissStartupScreen({ immediate: true });
  window.albumWindow?.showWhenReady?.();
  progressivePhotoGridReady = true;
  setTimeout(scheduleProgressivePhotoGridFill, 120);
}

async function handleUnavailableRoots() {
  const unavailable = state.roots.filter((root) => root.available === false);
  for (const root of unavailable) offlineNotice(root);
}

/* 白色内容卡不能再靠 `inset(... round ...)` 表达连续曲率：
   按当前窗口尺寸生成一条超椭圆裁切路径，窗口一变就重算。
   外层玻璃仍由 DWM 裁切，这条路径只负责窗口内部的内容卡。 */
function continuousCardPath(
  width,
  height,
  insetX,
  insetTop,
  insetBottom,
  radius,
) {
  const x = insetX;
  const y = insetTop;
  const w = Math.max(1, width - insetX * 2);
  const bottom = Math.max(y + 1, height - insetBottom);
  const h = bottom - y;
  const r = Math.min(radius, w / 2, h / 2);
  const exponent = 4.5;
  const steps = 16;

  const corner = (cx, cy, from, to) => {
    let points = "";
    for (let i = 1; i <= steps; i += 1) {
      const angle = from + (to - from) * (i / steps);
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const px =
        cx + r * Math.sign(cos) * Math.pow(Math.abs(cos), 2 / exponent);
      const py =
        cy + r * Math.sign(sin) * Math.pow(Math.abs(sin), 2 / exponent);
      points += ` L ${px.toFixed(2)} ${py.toFixed(2)}`;
    }
    return points;
  };

  let d = `M ${(x + r).toFixed(2)} ${y.toFixed(2)}`;
  d += ` L ${(x + w - r).toFixed(2)} ${y.toFixed(2)}`;
  d += corner(x + w - r, y + r, -Math.PI / 2, 0);
  d += ` L ${(x + w).toFixed(2)} ${(y + h - r).toFixed(2)}`;
  d += corner(x + w - r, y + h - r, 0, Math.PI / 2);
  d += ` L ${(x + r).toFixed(2)} ${(y + h).toFixed(2)}`;
  d += corner(x + r, y + h - r, Math.PI / 2, Math.PI);
  d += ` L ${x.toFixed(2)} ${(y + r).toFixed(2)}`;
  d += corner(x + r, y + r, -Math.PI, -Math.PI / 2);
  return d + " Z";
}

let windowCardClipFrame = 0;
function syncWindowCardClip() {
  const path = document.getElementById("windowCardClipPath");
  const app = document.querySelector(".app");
  if (!path || !app) return;
  const root = getComputedStyle(document.documentElement);
  const readPixels = (property, fallback) => {
    const value = parseFloat(root.getPropertyValue(property));
    return Number.isFinite(value) ? value : fallback;
  };
  const insetX = readPixels("--window-frame", 6);
  const insetTop = readPixels("--app-frame-top", 6);
  const insetBottom = readPixels("--app-frame-bottom", 6);
  const radius = readPixels("--window-card-radius", 8);
  path.setAttribute(
    "d",
    continuousCardPath(
      app.clientWidth,
      app.clientHeight,
      insetX,
      insetTop,
      insetBottom,
      radius,
    ),
  );
  app.style.clipPath = "url(#windowCardClip)";
}

function scheduleWindowCardClip() {
  if (windowCardClipFrame) return;
  windowCardClipFrame = requestAnimationFrame(() => {
    windowCardClipFrame = 0;
    syncWindowCardClip();
  });
}

syncWindowCardClip();
window.addEventListener("resize", scheduleWindowCardClip);

(async function boot() {
  try {
    hydrateCurveLoaders();
  } catch (error) {
    console.error("[Fotora curve loader]", error);
    document.documentElement.dataset.curveLoaderError = String(
      error?.stack || error,
    );
  }
  setStartupStatus("正在读取图库…");
  try {
    await refreshState();
  } catch (err) {
    $("#content").innerHTML = renderEmpty(
      "连不上本地服务：" +
        esc(err.message) +
        "<br><br>先在项目目录运行 npm start",
    );
    showWindowWithInterface();
    return;
  }
  await hydratePersistentSettings();
  void persistPersistentSettings();
  setStartupStatus("正在整理照片…");
  await restoreActiveView();
  setStartupStatus("正在准备首屏…");
  render();
  restoreCollectionScroll();
  await restoreRecoveredPresentation();
  const storedSidebarRailCollapsed = readSidebarRailCollapsed();
  if (
    hoverExpandSidebar ||
    (storedSidebarRailCollapsed ?? state.roots.length === 0)
  ) {
    setSidebarRailCollapsed(true, { animate: false });
  } else {
    syncSidebarHoverPeekMode();
  }
  await resumePendingPhotoWallEntry();
  /* 先让完成后的界面提交一帧，再同时显示原生窗口和内容。
     封面继续在后台补齐，占位底色不会露成空白窗口。 */
  requestAnimationFrame(() => {
    requestAnimationFrame(showWindowWithInterface);
  });
  await handleUnavailableRoots();
  void promptFolderImports();
  /* 盯着磁盘的变化：服务端扫完会把版本号 +1，这里轮询到就自动刷新 */
  await pollRevision().catch(() => {});
  setInterval(pollRevision, POLL_MS);
  setTimeout(async () => {
    await waitForVisibleCoverImages();
    if (hasIncompleteProgressivePhotoGrid()) return;
    if (typeof requestIdleCallback === "function") {
      await new Promise((resolve) =>
        requestIdleCallback(resolve, { timeout: 1800 }),
      );
    } else {
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    await syncCoversAfterOpen();
  }, 1200);
})();
