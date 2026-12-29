async function loadAlbum(albumId, { request = null } = {}) {
  /* 相簿内容来自本地索引，切换相簿时静默读取，不占底栏、不推挤内容。 */
  const cached = request ? null : cachedCollectionData("album", albumId);
  const data =
    cached ||
    (await (request || api(`/api/albums/${albumId}/items?limit=100000`)));
  if (!cached) cacheCollectionData("album", albumId, data);
  state.album = data.album;
  state.albumItemsRaw = Array.isArray(data.items) ? data.items : [];
  state.albumItems = sortLibraryAlbumItems();
  state.items = visibleAlbumItems();
  state.busy = "";
}

async function loadLibrary() {
  const seq = navSelectionSeq;
  const root = state.activeRootId;
  const cached = cachedCollectionData("library");
  const data = cached || (await api("/api/library/items"));
  if (seq !== navSelectionSeq || root !== state.activeRootId) return;
  if (!cached) cacheCollectionData("library", "", data);
  state.album = null;
  state.albumItemsRaw = Array.isArray(data.items) ? data.items : [];
  state.albumItems = sortLibraryAlbumItems();
  state.items = visibleAlbumItems();
  state.busy = "";
}

async function loadFavorites() {
  const data = await api("/api/favorites/items");
  state.album = null;
  state.albumItemsRaw = Array.isArray(data.items) ? data.items : [];
  state.albumItems = sortAlbumItems(state.albumItemsRaw, state.itemSort);
  state.items = visibleAlbumItems();
  state.busy = "";
}

async function loadPhotoWallAlbums() {
  state.wallLibraryKind = normalizeWallLibraryKind(state.wallLibraryKind);
  mosaicWallDataCache.clear();
  mosaicWallDataRequests.clear();
  mosaicWallWarmQueue = [];
  mosaicWallWarmThumbs.clear();
  const data = await api("/api/walls/albums");
  state.photoWallAlbums = Array.isArray(data.photoWall) ? data.photoWall : [];
  state.masonryWallAlbums = Array.isArray(data.masonry) ? data.masonry : [];
  state.filmrollWallAlbums = Array.isArray(data.filmroll) ? data.filmroll : [];
  state.mosaicWallAlbums = Array.isArray(data.mosaic) ? data.mosaic : [];
  state.photoWallAlbumId = null;
  state.masonryWallAlbumId = null;
  state.filmrollWallAlbumId = null;
  state.mosaicWallAlbumId = null;
  state.album = null;
  state.albumItemsRaw = [];
  state.albumItems = [];
  state.items = [];
  state.busy = "";
}

async function openPhotoWallAlbum(albumId) {
  const nextId = Number(albumId);
  setWallLibraryKind("tile");
  const seq = ++photoWallAlbumOpenSeq;
  const request = api(`/api/albums/${nextId}/items?limit=100000`);
  request.catch(() => {});
  const contentExitFade = beginContentExitFade();
  const contentExit = beginAlbumContentExit(nextId);
  let data;
  try {
    data = await request;
  } catch (err) {
    cancelContentExitFade(contentExitFade);
    cancelAlbumContentExit(contentExit);
    alert(err.message);
    return;
  }
  if (seq !== photoWallAlbumOpenSeq) {
    cancelContentExitFade(contentExitFade);
    cancelAlbumContentExit(contentExit);
    return;
  }
  state.photoWallAlbumId = nextId;
  state.masonryWallAlbumId = null;
  state.filmrollWallAlbumId = null;
  state.mosaicWallAlbumId = null;
  state.album = albumById(nextId);
  state.albumItemsRaw = Array.isArray(data.items) ? data.items : [];
  state.albumItems = state.albumItemsRaw.filter(isPhotoWallCandidate);
  state.items = state.albumItems;
  closeMenu();
  if (contentExit) {
    playContentExitFade(contentExitFade);
    render({ chrome: false, holdReveal: true });
    $("#content").scrollTop = 0;
    const dissolved = await finishAlbumContentExit(contentExit);
    if (!dissolved || seq !== photoWallAlbumOpenSeq) {
      cancelContentExitFade(contentExitFade);
      cancelAlbumContentExit(contentExit);
      return;
    }
    cancelAlbumContentExit(contentExit);
    flushPendingUpdate();
    syncToolbarForState();
    return;
  }
  $("#content").scrollTop = 0;
  playContentExitFade(contentExitFade);
  render({ holdReveal: true });
  /* 照片墙资料库里的相簿和普通相簿共用同一段照片入场：先占好格子、
     等首屏缩略图就绪，再按距离错峰落入，不再在读取完成后整片弹出。 */
  revealRightContent();
}

async function openMasonryWallAlbum(albumId) {
  const nextId = Number(albumId);
  setWallLibraryKind("masonry");
  const seq = ++photoWallAlbumOpenSeq;
  const request = api(`/api/masonry-wall/photos?albums=${nextId}`);
  request.catch(() => {});
  const contentExitFade = beginContentExitFade();
  const contentExit = beginAlbumContentExit(nextId);
  let data;
  try {
    data = await request;
  } catch (err) {
    cancelContentExitFade(contentExitFade);
    cancelAlbumContentExit(contentExit);
    alert(err.message);
    return;
  }
  if (seq !== photoWallAlbumOpenSeq) {
    cancelContentExitFade(contentExitFade);
    cancelAlbumContentExit(contentExit);
    return;
  }
  state.photoWallAlbumId = null;
  state.masonryWallAlbumId = nextId;
  state.filmrollWallAlbumId = null;
  state.mosaicWallAlbumId = null;
  state.album = albumById(nextId);
  state.albumItemsRaw = Array.isArray(data.items) ? data.items : [];
  state.albumItems = state.albumItemsRaw.filter(isPhotoWallCandidate);
  state.items = state.albumItems;
  closeMenu();
  if (contentExit) {
    playContentExitFade(contentExitFade);
    render({ chrome: false, holdReveal: true });
    $("#content").scrollTop = 0;
    const dissolved = await finishAlbumContentExit(contentExit);
    if (!dissolved || seq !== photoWallAlbumOpenSeq) {
      cancelContentExitFade(contentExitFade);
      cancelAlbumContentExit(contentExit);
      return;
    }
    cancelAlbumContentExit(contentExit);
    flushPendingUpdate();
    return;
  }
  $("#content").scrollTop = 0;
  playContentExitFade(contentExitFade);
  render({ holdReveal: true });
  revealRightContent();
}

async function openFilmrollWallAlbum(albumId) {
  const nextId = Number(albumId);
  setWallLibraryKind("filmroll");
  const seq = ++photoWallAlbumOpenSeq;
  const request = api(`/api/filmroll-wall/photos?albums=${nextId}`);
  request.catch(() => {});
  const contentExitFade = beginContentExitFade();
  const contentExit = beginAlbumContentExit(nextId);
  let data;
  try {
    data = await request;
  } catch (err) {
    cancelContentExitFade(contentExitFade);
    cancelAlbumContentExit(contentExit);
    alert(err.message);
    return;
  }
  if (seq !== photoWallAlbumOpenSeq) {
    cancelContentExitFade(contentExitFade);
    cancelAlbumContentExit(contentExit);
    return;
  }
  state.photoWallAlbumId = null;
  state.masonryWallAlbumId = null;
  state.filmrollWallAlbumId = nextId;
  state.mosaicWallAlbumId = null;
  state.album = albumById(nextId);
  state.albumItemsRaw = Array.isArray(data.items) ? data.items : [];
  state.albumItems = state.albumItemsRaw.filter(
    (item) => item.kind === "photo",
  );
  state.items = state.albumItems;
  closeMenu();
  syncToolbarForState();
  if (contentExit) {
    playContentExitFade(contentExitFade);
    render({ chrome: false, holdReveal: true });
    $("#content").scrollTop = 0;
    const dissolved = await finishAlbumContentExit(contentExit);
    if (!dissolved || seq !== photoWallAlbumOpenSeq) {
      cancelContentExitFade(contentExitFade);
      cancelAlbumContentExit(contentExit);
      return;
    }
    cancelAlbumContentExit(contentExit);
    flushPendingUpdate();
    return;
  }
  $("#content").scrollTop = 0;
  playContentExitFade(contentExitFade);
  render({ holdReveal: true });
  revealRightContent();
}

async function openMosaicWallAlbum(albumId) {
  const nextId = Number(albumId);
  setWallLibraryKind("mosaic");
  const seq = ++photoWallAlbumOpenSeq;
  const request = loadMosaicWallData([nextId]);
  request.catch(() => {});
  const contentExitFade = beginContentExitFade();
  const contentExit = beginAlbumContentExit(nextId);
  let data;
  try {
    data = await request;
  } catch (err) {
    cancelContentExitFade(contentExitFade);
    cancelAlbumContentExit(contentExit);
    alert(err.message);
    return;
  }
  if (seq !== photoWallAlbumOpenSeq) {
    cancelContentExitFade(contentExitFade);
    cancelAlbumContentExit(contentExit);
    return;
  }
  state.photoWallAlbumId = null;
  state.masonryWallAlbumId = null;
  state.filmrollWallAlbumId = null;
  state.mosaicWallAlbumId = nextId;
  state.album = albumById(nextId);
  state.albumItemsRaw = Array.isArray(data.items) ? data.items : [];
  state.albumItems = state.albumItemsRaw.filter(
    (item) => item.kind === "photo",
  );
  state.items = state.albumItems;
  closeMenu();
  syncToolbarForState();
  if (contentExit) {
    playContentExitFade(contentExitFade);
    render({ chrome: false, holdReveal: true });
    $("#content").scrollTop = 0;
    const dissolved = await finishAlbumContentExit(contentExit);
    if (!dissolved || seq !== photoWallAlbumOpenSeq) {
      cancelContentExitFade(contentExitFade);
      cancelAlbumContentExit(contentExit);
      return;
    }
    cancelAlbumContentExit(contentExit);
    flushPendingUpdate();
    return;
  }
  $("#content").scrollTop = 0;
  playContentExitFade(contentExitFade);
  render({ holdReveal: true });
  revealRightContent();
}

function closePhotoWallAlbum() {
  closeMasonryCropPopup();
  state.photoWallAlbumId = null;
  state.masonryWallAlbumId = null;
  state.filmrollWallAlbumId = null;
  state.mosaicWallAlbumId = null;
  state.album = null;
  state.albumItemsRaw = [];
  state.albumItems = [];
  state.items = [];
  $("#content").scrollTop = 0;
  render({ holdReveal: true });
  /* 和从别处点击「所有相簿」使用同一段入场：资料库相簿先占位，
     再按首屏距离错峰落下、淡入，而不是在退场后整片直接出现。 */
  revealRightContent();
}

function closeMasonryWallAlbum() {
  closePhotoWallAlbum();
}

function closeFilmrollWallAlbum() {
  closePhotoWallAlbum();
}

function closeMosaicWallAlbum() {
  closePhotoWallAlbum();
}

async function reloadActiveCollection() {
  if (state.activeId === "library") return loadLibrary();
  if (state.activeId === "locations") {
    const keptIds = new Set(state.items.map((item) => Number(item.id)));
    await loadLocationItems({ force: true });
    if (state.locationSubview === "group") {
      state.items = sortedLocationItems().filter((item) =>
        keptIds.has(Number(item.id)),
      );
    } else {
      state.items = sortedLocationItems();
    }
    return;
  }
  if (state.activeId === "favorites") {
    await loadFavorites();
    return navigateFromEmptyFavorites();
  }
  if (state.activeId === "photoWall") return loadPhotoWallAlbums();
  if (state.activeId !== "all" && state.activeId !== "trash") {
    return loadAlbum(state.activeId);
  }
  return false;
}

function updateAlbumItems(mutate, { crossfade = false } = {}) {
  const contentCrossfade = crossfade ? beginContentCrossfade() : null;
  const update = () => {
    mutate();
    if (
      state.activeId === "library" ||
      (Number.isInteger(state.activeId) && state.libraryTimelineMode !== "all")
    ) {
      state.albumItems = sortLibraryAlbumItems();
    }
    state.items = visibleAlbumItems();
    state.cursor = -1;
    clearSelection();
    playContentCrossfade(contentCrossfade, { fallbackDelayMs: 0 });
    render({ holdReveal: crossfade });
    $("#content").scrollTop = 0;
    if (crossfade) revealRightContent();
    /* 排序 / 筛选切换会复用内容缓存；缓存里的虚拟网格可能保留旧窗口
       宽度算出的列数。下一帧按当前宽度重算，避免右侧整列留白。 */
    photoGridLastWidth = -1;
    schedulePhotoGridLayout();
    if (crossfade && !state.items.length) {
      startPhotoContentCrossfadeHandoff(contentCrossfade);
    }
  };

  if (
    typeof document.startViewTransition === "function" &&
    !crossfade &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    document.startViewTransition(update);
  } else {
    update();
  }
}

function applyAlbumFilter(kind) {
  if (!ALBUM_FILTERS.some(([value]) => value === kind)) return;
  if (state.filterKind === kind) return;
  updateAlbumItems(
    () => {
      state.filterKind = kind;
    },
    { crossfade: true },
  );
}

function applyLocationFilter(kind) {
  if (kind !== "all" && !LOCATION_FILTERS.some(([value]) => value === kind)) {
    return;
  }
  if (state.locationFilter === kind) return;
  updateAlbumItems(
    () => {
      state.locationFilter = kind;
      state.extensionFilter = null;
    },
    { crossfade: true },
  );
}

function applyAlbumType(kind) {
  if (!availableAlbumTypes().some(([value]) => value === kind)) return;
  if (state.typeKind === kind) return;
  updateAlbumItems(
    () => {
      state.typeKind = kind;
    },
    { crossfade: true },
  );
}

function applyExtensionFilter(selected) {
  const choices = availableFileExtensions();
  const allSelected =
    choices.length > 0 && choices.every((key) => selected.has(key));
  updateAlbumItems(
    () => {
      state.extensionFilter = allSelected ? null : new Set(selected);
    },
    { crossfade: true },
  );
}

function applyAlbumSort(kind) {
  if (!ALBUM_SORTS.some(([value]) => value === kind)) return;
  if (state.itemSort === kind) return;
  updateAlbumItems(
    () => {
      state.itemSort = kind;
      persistItemSort(kind);
      state.albumItems = sortAlbumItems(state.albumItemsRaw, kind);
    },
    { crossfade: true },
  );
}

function cycleAlbumTimeSortShortcut() {
  if (
    !timelineGroupingViewActive() ||
    state.libraryTimelineMode !== "all" ||
    state.photoWall ||
    state.filmstrip ||
    state.copyTarget ||
    !document.querySelector("#content .photo-grid")
  ) {
    return false;
  }
  applyAlbumSort(state.itemSort === "newest" ? "oldest" : "newest");
  return true;
}

/* 与 Folia 的 PosterWall / LatticePoster 入场波一致：
   从左上角按格距每格约 30ms 出发，最晚 340ms。
   弹簧参数为 stiffness 360、damping 24；Framer 在这组阈值下的
   位置收尾约 583ms，缩放约 400ms，透明度约 240ms。 */
const ALBUM_PHOTO_REVEAL_MS = 583;
const ALBUM_PHOTO_REVEAL_WAIT_MS = 80;
const PHOTO_WALL_SCALE_MS = 400;
const PHOTO_WALL_OPACITY_MS = 240;
const PHOTO_WALL_ENTRANCE_LIFT = 68;

const PHOTO_WALL_BACKDROP_MS = 520;
const PHOTO_WALL_BACKDROP_RESTORE_DELAY_MS = 100;
/* 子应用会把超大首屏的入场延迟压到 900ms 以内；
   退出倒序沿用同一范围，淡出和缩退同步在 240ms 内完成； */
const PHOTO_WALL_EXIT_MAX_DELAY_MS = 600;
const PHOTO_WALL_EXIT_MOTION_MS = 200;
const PHOTO_WALL_EXIT_BUFFER_MS = 100;
const PHOTO_WALL_EXIT_FALLBACK_MS =
  PHOTO_WALL_EXIT_MAX_DELAY_MS +
  PHOTO_WALL_EXIT_MOTION_MS +
  PHOTO_WALL_EXIT_BUFFER_MS;

function moveNodePreservingState(parent, node, before = null) {
  /* Chromium 的 moveBefore 会保留节点现有渲染状态；remove + append
     则会让已经显示出来的 fixed 按钮重建合成层，退场时闪跳一帧。 */
  if (typeof parent.moveBefore === "function") {
    parent.moveBefore(node, before);
  } else {
    parent.insertBefore(node, before);
  }
}

function detachSidebarRailForPhotoWall() {
  const button = $("#sidebarRailBtn");
  const app = $(".app");
  if (!button || !app || photoWallSidebarRailMarker || !app.contains(button))
    return;
  const marker = document.createComment("photo-wall-sidebar-rail-origin");
  button.before(marker);
  moveNodePreservingState(document.body, button);
  photoWallSidebarRailMarker = marker;
}

function restoreSidebarRailAfterPhotoWall() {
  const marker = photoWallSidebarRailMarker;
  const button = $("#sidebarRailBtn");
  photoWallSidebarRailMarker = null;
  if (!marker?.isConnected) return;
  if (button) moveNodePreservingState(marker.parentNode, button, marker);
  marker.remove();
}

function preparePhotoWallBackdrop() {
  const app = $(".app");
  if (!app || photoWallDomFrozen) return;
  photoWallDomFrozen = true;
  photoWallAppWasInert = app.inert;
  photoWallAppAriaHidden = app.getAttribute("aria-hidden");
  detachSidebarRailForPhotoWall();
  app.inert = true;
  app.setAttribute("aria-hidden", "true");
  document.body.classList.add("photo-wall-active");
  app.classList.add("photo-wall-backdrop-animating");
  /* 先让缩放 / 模糊的起始态生效，再在下一帧落到目标态。 */
  void app.offsetWidth;
  requestAnimationFrame(() => {
    if (photoWallDomFrozen) app.classList.add("photo-wall-backdrop");
  });
}

async function restorePhotoWallBackdrop({ immediate = false } = {}) {
  const app = $(".app");
  if (!app) return;
  app.classList.add("photo-wall-backdrop-restoring");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (immediate || reduced) {
    app.classList.remove(
      "photo-wall-backdrop",
      "photo-wall-backdrop-animating",
      "photo-wall-backdrop-restoring",
    );
    return;
  }
  /* 先让照片开始反向退场，背景保持原模糊度，再启动清晰化。 */
  await new Promise((resolve) =>
    setTimeout(resolve, PHOTO_WALL_BACKDROP_RESTORE_DELAY_MS),
  );
  void app.offsetWidth;
  app.classList.remove("photo-wall-backdrop");
  await new Promise((resolve) =>
    setTimeout(resolve, PHOTO_WALL_BACKDROP_MS + 30),
  );
}

function releasePhotoWallBackdrop() {
  const app = $(".app");
  if (app) {
    app.classList.remove(
      "photo-wall-backdrop",
      "photo-wall-backdrop-animating",
      "photo-wall-backdrop-restoring",
    );
    app.inert = photoWallAppWasInert;
    if (photoWallAppAriaHidden == null) app.removeAttribute("aria-hidden");
    else app.setAttribute("aria-hidden", photoWallAppAriaHidden);
  }
  document.body.classList.remove("photo-wall-active", "photo-wall-exiting");
  restoreSidebarRailAfterPhotoWall();
  photoWallDomFrozen = false;
  photoWallAppAriaHidden = null;
}

function waitForPhotoWallExitAnimation() {
  if (!photoWallFrame?.contentWindow || !photoWallReady) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let timer = 0;
    const finish = () => {
      clearTimeout(timer);
      if (photoWallExitResolver === finish) photoWallExitResolver = null;
      resolve();
    };
    photoWallExitResolver = finish;
    photoWallFrame.contentWindow.postMessage(
      { type: "photo-wall:exit-animation" },
      window.location.origin,
    );
    timer = setTimeout(
      finish,
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 0
        : PHOTO_WALL_EXIT_FALLBACK_MS,
    );
  });
}

function leavePhotoWallMode() {
  if (photoWallExitPromise) return photoWallExitPromise;
  /* 子应用已经挂载时，即使状态切换期间 photoWall 标志暂时落回 false，
     也必须完成退场并卸载 iframe，避免留下无法关闭的透明墙层。 */
  if (
    photoWallTransition === "exiting" ||
    (!state.photoWall && !photoWallFrame)
  )
    return Promise.resolve();
  const task = (async () => {
    clearPhotoWallEnterTimeout();
    clearPhotoWallLoadWatchdog();
    clearPhotoWallPendingEntry();
    hidePhotoWallLoading({ immediate: true });
    photoWallPlaybackOpenSeq += 1;
    const cancellingEntry = photoWallTransition === "entering";
    document.body.classList.add("photo-wall-exiting");
    photoWallTransition = "exiting";
    photoWallFrame?.classList.add("is-exiting");
    const childExit = cancellingEntry || window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? Promise.resolve() : waitForPhotoWallExitAnimation();
    const backdropExit = restorePhotoWallBackdrop({
      immediate: cancellingEntry,
    });
    // Only the wall knows when its final tile has faded. The background
    // runs independently; waitForPhotoWallExitAnimation has its own timeout.
    await childExit;
    unmountPhotoWallApp();
    /* 墙面已经退净，原页面继续以少量模糊停留，再完成最后一段清晰化。 */
    await backdropExit;
    releasePhotoWallBackdrop();
    const needsDeferredRender = pendingRenderAfterPhotoWall;
    pendingRenderAfterPhotoWall = false;
    state.photoWall = false;
    state.photoWallPlayback = null;
    photoWallTransition = "idle";
    resumeContextMapPrewarmIfPossible();
    snapshotCurrentView();
    void flushPendingUpdate();
    scheduleOrdinarySurfaceRecovery({ force: needsDeferredRender });
  })();
  const tracked = task.finally(() => {
    if (photoWallExitPromise === tracked) photoWallExitPromise = null;
  });
  photoWallExitPromise = tracked;
  return tracked;
}

async function launchPhotoWallPlayback(playback) {
  if (!playback || !ensureActiveLibraryFeature()) return false;
  const launchSeq = ++photoWallLaunchSeq;
  if (state.photoWall || photoWallTransition !== "idle") {
    await leavePhotoWallMode();
  }
  if (launchSeq !== photoWallLaunchSeq) return false;
  if (state.photoWall || photoWallTransition !== "idle") return false;
  state.photoWallPlayback = playback;
  setPhotoWall(true);
  return state.photoWall === true;
}

function setPhotoWall(enabled) {
  if (!enabled) {
    void leavePhotoWallMode();
    return;
  }
  if (!ensureActiveLibraryFeature()) return;
  if (state.photoWall || photoWallTransition !== "idle") return;
  pendingRenderAfterPhotoWall = false;
  document.body.classList.remove("photo-wall-exiting");
  state.filmstrip = false;
  if (!state.photoWallPlayback) {
    const photos = photoWallCandidates();
    if (!photos.length) {
      clearPhotoWallPendingEntry();
      closeMenu();
      toast("这个相簿里还没有可显示的照片");
      return;
    }
    const album = state.album;
    state.photoWallPlayback = {
      mode: "photos",
      albums: album
        ? [
            {
              id: album.id,
              displayName: albumDisplayName(album),
              photoCount: photos.length,
            },
          ]
        : [],
      photos,
      seed: randomPhotoWallSeed(),
      currentAlbumId: null,
    };
  }

  rememberPhotoWallPendingEntry("wall");
  setContextMapPrewarmSuspended(true);
  thumbClearDecodePool();
  state.photoWall = true;
  snapshotCurrentView();
  state.edit = false;
  state.select = false;
  clearSelection();
  closeMenu({ duration: 0, endScale: 1 });
  $("#popMenu").hidden = true;
  photoWallTransition = "entering";
  photoWallInitRetryAttempted = false;
  showPhotoWallLoading({ delay: PHOTO_WALL_LOADING_DELAY_MS });
  armPhotoWallEnterTimeout();
  armPhotoWallLoadWatchdog();
  preparePhotoWallBackdrop();
  mountPhotoWallApp();
}

function startCurrentPhotoWallAlbumPlayback() {
  if (!ensureActiveLibraryFeature()) return false;
  const albumId = Number(state.photoWallAlbumId ?? state.activeId);
  if (!Number.isInteger(albumId)) return false;
  const album =
    state.photoWallAlbums.find((entry) => entry.id === albumId) ||
    (state.album?.id === albumId ? state.album : albumById(albumId));
  const photos = photoWallCandidates(
    state.albumItems.length ? state.albumItems : state.items,
  );
  if (!photos.length) {
    closeMenu();
    toast("这个相簿里还没有可显示的照片");
    return false;
  }

  /* 单相簿播放使用的是进入相簿时已经读到的照片，不再请求"全部照片"
     或重新打开播放方式菜单。退出照片墙后仍停留在当前相簿网格。 */
  photoWallPlaybackOpenSeq += 1;
  const playback = {
    mode: "photos",
    albums: album ? [album] : [],
    photos,
    basePhotos: photos,
    seed: randomPhotoWallSeed(),
    currentAlbumId: null,
  };
  /* 错落磁贴使用 photo-wall 缩略图；这里若顺手预热嵌合拼图的 1000px
     图片，会在导入大相簿后额外排队上千张无关解码，放大渲染进程内存峰值。 */
  closeMenu({ duration: 0 });
  void launchPhotoWallPlayback(playback);
  return true;
}

function randomPhotoWallSeed() {
  try {
    const words = new Uint32Array(1);
    crypto.getRandomValues(words);
    return words[0] || Date.now();
  } catch {
    return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
  }
}

async function startCurrentMasonryWall() {
  if (!ensureActiveLibraryFeature()) return false;
  const libraryMode = state.activeId === "library";
  const album = libraryMode ? null : albumById(state.activeId);
  if (!libraryMode && (!album || kidsOf(album.id).length)) return false;
  const requestSeq = ++photoWallPlaybackOpenSeq;
  const viewSeq = navSelectionSeq;
  let photos = [];
  try {
    photos = album
      ? (await api(`/api/masonry-wall/photos?albums=${album.id}`)).items || []
      : (await api("/api/masonry-wall/photos")).items || [];
    if (requestSeq !== photoWallPlaybackOpenSeq || viewSeq !== navSelectionSeq)
      return false;
    photos = photos.filter((item) => item.kind === "photo");
  } catch (err) {
    if (requestSeq !== photoWallPlaybackOpenSeq) return false;
    closeMenu();
    alert(err.message);
    return false;
  }
  if (!photos.length) {
    closeMenu();
    toast("这个相簿里还没有可显示的照片");
    return false;
  }

  const playback = {
    wallKind: "masonry",
    mode: "masonry",
    albumId: album?.id ?? null,
    albums: album ? [album] : [],
    photos,
    basePhotos: photos,
    seed: randomPhotoWallSeed(),
    currentAlbumId: null,
  };
  closeMenu({ duration: 0 });
  return launchPhotoWallPlayback(playback);
}

async function startCurrentFilmrollWall() {
  if (!ensureActiveLibraryFeature()) return false;
  const libraryMode = state.activeId === "library";
  const album = libraryMode ? null : albumById(state.activeId);
  if (!libraryMode && (!album || kidsOf(album.id).length)) return false;
  const requestSeq = ++photoWallPlaybackOpenSeq;
  const viewSeq = navSelectionSeq;
  let photos = [];
  try {
    photos = album
      ? (await api(`/api/filmroll-wall/photos?albums=${album.id}`)).items || []
      : (await api("/api/filmroll-wall/photos")).items || [];
    if (requestSeq !== photoWallPlaybackOpenSeq || viewSeq !== navSelectionSeq)
      return false;
    photos = photos.filter((item) => item.kind === "photo");
  } catch (err) {
    if (requestSeq !== photoWallPlaybackOpenSeq) return false;
    closeMenu();
    alert(err.message);
    return false;
  }
  if (!photos.length) {
    closeMenu();
    toast("这个相簿里还没有可显示的照片");
    return false;
  }
  const playback = {
    wallKind: "filmroll",
    mode: "photowall",
    albumId: album?.id ?? null,
    albums: album ? [album] : [],
    photos,
    basePhotos: photos,
    seed: randomPhotoWallSeed(),
    currentAlbumId: null,
  };
  closeMenu({ duration: 0 });
  return launchPhotoWallPlayback(playback);
}

async function startCurrentMosaicWall() {
  if (!ensureActiveLibraryFeature()) return false;
  const libraryMode = state.activeId === "library";
  const album = libraryMode ? null : albumById(state.activeId);
  if (!libraryMode && (!album || kidsOf(album.id).length)) return false;
  const requestSeq = ++photoWallPlaybackOpenSeq;
  const viewSeq = navSelectionSeq;
  let photos = [];
  try {
    photos = [...((await loadMosaicWallData(album ? [album.id] : null)).items || [])];
    if (requestSeq !== photoWallPlaybackOpenSeq || viewSeq !== navSelectionSeq)
      return false;
    photos = photos.filter((item) => item.kind === "photo");
  } catch (err) {
    if (requestSeq !== photoWallPlaybackOpenSeq) return false;
    closeMenu();
    alert(err.message);
    return false;
  }
  if (!photos.length) {
    closeMenu();
    toast("这个相簿里还没有可显示的照片");
    return false;
  }
  const playback = {
    wallKind: "mosaic",
    mode: "photowall",
    albumId: album?.id ?? null,
    albums: album ? [album] : [],
    photos,
    basePhotos: photos,
    seed: mosaicWallSeedFor(album ? [album.id] : null),
    currentAlbumId: null,
  };
  closeMenu({ duration: 0 });
  return launchPhotoWallPlayback(playback);
}

function photoWallKindForShortcutKey(key) {
  const index = Number(key) - 1;
  return Number.isInteger(index) && index >= 0 && index < WALL_KIND_ORDER.length
    ? WALL_KIND_ORDER[index]
    : null;
}

function photoWallShortcutAllowed() {
  return Boolean(
    timelineGroupingViewActive() &&
    state.items.length > 0 &&
    !state.photoWall &&
    !state.filmstrip &&
    !state.albumMapOpen &&
    !state.copyTarget &&
    !state.select &&
    !state.edit &&
    !state.ratingMode &&
    !photoEditorOpen &&
    $("#viewer")?.hidden,
  );
}

function launchCurrentCollectionPhotoWall(kind) {
  if (!photoWallShortcutAllowed()) return false;
  if (kind === "tile") {
    if (state.activeId === "library") {
      setPhotoWall(true);
    } else {
      void startCurrentPhotoWallAlbumPlayback();
    }
    return true;
  }
  if (kind === "mosaic") {
    void startCurrentMosaicWall();
    return true;
  }
  if (kind === "masonry") {
    void startCurrentMasonryWall();
    return true;
  }
  if (kind === "filmroll") {
    void startCurrentFilmrollWall();
    return true;
  }
  return false;
}

/* 普通照片网格的上 / 下拖动。与照片墙共用 Folia 的松手惯性参数，
   但这里移动的是内容区的 scrollTop，照片之间不会改变位置。 */
function cancelAlbumGridDragScroll() {
  if (albumGridDragScroll.frame)
    cancelAnimationFrame(albumGridDragScroll.frame);
  albumGridDragScroll.frame = 0;
  albumGridDragScroll.inertia = null;
  if (albumGridDrag) {
    albumGridDrag.content.classList.remove("is-drag-scrolling");
    try {
      albumGridDrag.content.releasePointerCapture(albumGridDrag.pointerId);
    } catch {}
    albumGridDrag = null;
  }
}

function stepAlbumGridDragInertia(timestamp) {
  albumGridDragScroll.frame = 0;
  const content = $("#content");
  const inertia = albumGridDragScroll.inertia;
  if (!content || state.photoWall || !inertia) return;
  const elapsed = Math.max(0, timestamp - inertia.startedAt);
  const remaining =
    -inertia.amplitude * Math.exp(-elapsed / PHOTO_WALL_INERTIA.timeConstant);
  const requested =
    inertia.originScroll + (inertia.amplitude + remaining) * inertia.direction;
  content.scrollTop = requested;
  const actual = content.scrollTop;
  if (
    Math.abs(actual - requested) > 0.5 ||
    Math.abs(remaining) <= PHOTO_WALL_INERTIA.restDelta
  ) {
    albumGridDragScroll.inertia = null;
    content.classList.remove("is-drag-scrolling");
    return;
  }
  albumGridDragScroll.frame = requestAnimationFrame(stepAlbumGridDragInertia);
}

function startAlbumGridDragInertia(velocityY) {
  const speed = Math.abs(velocityY);
  if (speed < PHOTO_WALL_INERTIA.minSpeed) return;
  cancelAlbumGridDragScroll();
  const content = $("#content");
  if (!content) return;
  const velocity = Math.min(speed, PHOTO_WALL_INERTIA.maxSpeed);
  albumGridDragScroll.inertia = {
    originScroll: content.scrollTop,
    amplitude: velocity * PHOTO_WALL_INERTIA.power,
    direction: Math.sign(velocityY),
    startedAt: performance.now(),
  };
  content.classList.add("is-drag-scrolling");
  albumGridDragScroll.frame = requestAnimationFrame(stepAlbumGridDragInertia);
}

function beginAlbumGridDrag(event) {
  if (
    state.photoWall ||
    state.select ||
    state.copyTarget ||
    !$("#viewer").hidden ||
    !event.isPrimary ||
    (event.pointerType === "mouse" && event.button !== 0) ||
    event.target.closest("button, a, input, textarea, select")
  )
    return;
  /* 命中整块照片网格，而不是只认照片本体：
     项目之间 3px 的间隙、图片加载前的空格也都能开始拖拽。 */
  const grid = event.target.closest?.("#content .photo-grid");
  if (!grid) return;
  const content = $("#content");
  if (!content || content.scrollHeight <= content.clientHeight + 1) return;
  cancelAlbumWheelScroll();
  cancelAlbumGridDragScroll();
  albumGridDrag = {
    pointerId: event.pointerId,
    content,
    startY: event.clientY,
    lastY: event.clientY,
    lastTime: event.timeStamp,
    originScroll: content.scrollTop,
    velocityY: 0,
    moved: false,
  };
}

function moveAlbumGridDrag(event) {
  const drag = albumGridDrag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  if (event.pointerType === "mouse" && (event.buttons & 1) === 0) {
    finishAlbumGridDrag(event, false);
    return;
  }
  const dy = event.clientY - drag.startY;
  if (!drag.moved && Math.abs(dy) <= 7) return;
  drag.moved = true;
  drag.content.classList.add("is-drag-scrolling");
  try {
    drag.content.setPointerCapture(event.pointerId);
  } catch {}
  event.preventDefault();
  const requested = drag.originScroll - dy;
  const before = drag.content.scrollTop;
  drag.content.scrollTop = requested;
  const actual = drag.content.scrollTop;
  const elapsed = event.timeStamp - drag.lastTime;
  if (elapsed > 0) {
    drag.velocityY =
      Math.abs(actual - before) > 0.5
        ? (-(event.clientY - drag.lastY) / elapsed) * 1000
        : 0;
  }
  drag.lastY = event.clientY;
  drag.lastTime = event.timeStamp;
}

function finishAlbumGridDrag(event, coast = true) {
  const drag = albumGridDrag;
  if (!drag || (event?.pointerId != null && event.pointerId !== drag.pointerId))
    return;
  albumGridDrag = null;
  drag.content.classList.remove("is-drag-scrolling");
  try {
    drag.content.releasePointerCapture(drag.pointerId);
  } catch {}
  if (!drag.moved) return;
  albumGridDragClickGuardUntil = performance.now() + 280;
  const stale = event
    ? event.timeStamp - drag.lastTime > PHOTO_WALL_INERTIA.staleReleaseMs
    : false;
  if (
    coast &&
    !stale &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    startAlbumGridDragInertia(drag.velocityY);
  }
}

function cancelAlbumWheelScroll() {
  albumWheelScroll.velocity = 0;
  albumWheelScroll.remainder = 0;
  if (albumWheelScroll.frame) cancelAnimationFrame(albumWheelScroll.frame);
  albumWheelScroll.pending = 0;
  albumWheelScroll.frame = 0;
  albumWheelScroll.lastTime = null;
}

function classifyAlbumWheel(event) {
  const sameGesture =
    event.timeStamp - albumWheelScroll.lastEventTime <=
    ALBUM_WHEEL_SMOOTHING.gestureGapMs;
  albumWheelScroll.lastEventTime = event.timeStamp;
  if (!sameGesture) albumWheelScroll.gesture = null;
  if (event.deltaMode !== 0) {
    albumWheelScroll.gesture = "wheel";
    return "wheel";
  }
  const x = Math.abs(event.deltaX);
  const y = Math.abs(event.deltaY);
  const singleAxis = (x === 0) !== (y === 0);
  // 同一串滚轮末尾的小增量仍接在当前轨迹上。
  if (x === 0 && y > 0 && albumWheelScroll.gesture === "wheel" &&
      albumWheelScroll.frame) return "wheel";
  if (
    !singleAxis ||
    Math.max(x, y) < ALBUM_WHEEL_SMOOTHING.minNotchPx ||
    albumWheelScroll.gesture === "trackpad"
  ) {
    albumWheelScroll.gesture = "trackpad";
    return "trackpad";
  }
  albumWheelScroll.gesture = "wheel";
  return "wheel";
}

function stepAlbumWheelScroll(timestamp) {
  albumWheelScroll.frame = 0;
  const content = $("#content");
  if (!content || state.photoWall || viewerBlocksGalleryWheel()) {
    cancelAlbumWheelScroll();
    return;
  }
  const motion = albumWheelScroll;
  const dt = motion.lastTime == null
    ? 1000 / 60
    : Math.min(32, Math.max(0, timestamp - motion.lastTime));
  motion.lastTime = timestamp;

  // 临界阻尼的解析解。滚轮只改变目标，下一帧继承当前速度，
  // 让连续刻度之间平顺衔接，长帧也不会一次跳过大片照片。
  const tau = 52;
  const decay = Math.exp(-dt / tau);
  const slope = motion.pending / tau - motion.velocity;
  let remaining = (motion.pending + slope * dt) * decay;
  motion.velocity = (motion.velocity + slope * dt / tau) * decay;
  if (Math.abs(remaining) < ALBUM_WHEEL_SMOOTHING.restDistancePx) remaining = 0;

  // WebView 的 scrollTop 会按设备像素取整，余数带到下一帧。
  const before = content.scrollTop;
  const step = motion.pending - remaining + motion.remainder;
  const max = content.scrollHeight - content.clientHeight;
  content.scrollTop = before + step;
  const after = content.scrollTop;
  motion.remainder = step - (after - before);
  motion.pending = remaining;
  if (!remaining || (remaining < 0 && after <= 0) ||
      (remaining > 0 && after >= max - 0.5)) {
    cancelAlbumWheelScroll();
    return;
  }
  albumWheelScroll.frame = requestAnimationFrame(stepAlbumWheelScroll);
}

function smoothAlbumWheelScroll(event) {
  if (
    event.defaultPrevented ||
    event.ctrlKey ||
    event.metaKey ||
    state.photoWall ||
    state.copyTarget ||
    viewerBlocksGalleryWheel()
  )
    return;
  const content = $("#content");
  if (
    !content ||
    !content.contains(event.target) ||
    !content.querySelector(".photo-grid, .album-grid")
  )
    return;
  cancelAlbumGridDragScroll();

  const source = classifyAlbumWheel(event);
  if (source === "trackpad") {
    // 触控板交给原生惯性，避免一次性补齐旧滚轮的剩余位移。
    cancelAlbumWheelScroll();
    return;
  }
  if (event.shiftKey && !event.deltaX) return;
  const unit =
    event.deltaMode === 1
      ? ALBUM_WHEEL_SMOOTHING.lineHeightPx
      : event.deltaMode === 2
        ? content.clientHeight
        : 1;
  const delta = event.deltaY * unit;
  if (!Number.isFinite(delta) || Math.abs(delta) < 0.1) return;
  if (content.scrollHeight <= content.clientHeight + 1) return;

  event.preventDefault();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    cancelAlbumWheelScroll();
    content.scrollTop += delta;
    return;
  }

  queueAlbumWheelDelta(delta);
}

function queueAlbumWheelDelta(delta) {
  if (albumWheelScroll.pending * delta < 0) cancelAlbumWheelScroll();
  albumWheelScroll.pending += delta;
  if (!albumWheelScroll.frame) {
    albumWheelScroll.lastTime = null;
    albumWheelScroll.frame = requestAnimationFrame(stepAlbumWheelScroll);
  }
}

/* Sample Framer Motion's under-damped spring (360/24) into WAAPI keyframes.
   The returned progress starts at 0, overshoots slightly, and ends exactly at 1. */
function photoEntranceSpringFrames(durationMs, steps = 28) {
  const stiffness = 360;
  const damping = 24;
  const undamped = Math.sqrt(stiffness);
  const dampingRatio = damping / (2 * undamped);
  const damped = undamped * Math.sqrt(1 - dampingRatio ** 2);
  const decay = dampingRatio * undamped;
  const frames = [];
  for (let step = 0; step <= steps; step += 1) {
    const offset = step / steps;
    const t = (durationMs * offset) / 1000;
    const envelope = Math.exp(-decay * t);
    const progress =
      offset === 0
        ? 0
        : offset === 1
          ? 1
          : 1 -
            envelope *
              ((decay / damped) * Math.sin(damped * t) + Math.cos(damped * t));
    frames.push({ offset, progress });
  }
  return frames;
}

/* 右侧内容里的相簿卡片使用与照片相同的入场波：
   从左上到右下逐格出现，位置、缩放和透明度使用同一组弹簧参数。 */
const ALBUM_CARD_REVEAL_MS = 583;
const ALBUM_CARD_OPACITY_MS = 240;
const ALBUM_CARD_STAGGER_MS = 30;
const ALBUM_CARD_MAX_DELAY_MS = 340;
const ALBUM_CARD_ENTRANCE_LIFT = 68;
let albumCardRevealSeq = 0;
let albumCardRevealAnims = [];

function cancelAlbumCardReveal() {
  albumCardRevealSeq += 1;
  albumCardRevealAnims.forEach((animation) => animation.cancel());
  albumCardRevealAnims = [];
}

function revealAlbumCards() {
  cancelAlbumCardReveal();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const content = $("#content");
  if (!content) return;
  const cards = [...content.querySelectorAll(".album-card")].filter((card) => {
    if (!card.getClientRects().length) return false;
    const rect = card.getBoundingClientRect();
    return rect.bottom > -200 && rect.top < window.innerHeight + 200;
  });
  if (!cards.length) return;

  const seq = albumCardRevealSeq;
  const contentRect = content.getBoundingClientRect();
  const firstRect = cards[0].getBoundingClientRect();
  const pitch = Math.max(1, firstRect.width + 26);
  const motionFrames = photoEntranceSpringFrames(ALBUM_CARD_REVEAL_MS).map(
    ({ offset, progress }) => ({
      offset,
      transform: `translate3d(0, ${(
        -ALBUM_CARD_ENTRANCE_LIFT *
        (1 - progress)
      ).toFixed(2)}px, 0) scale(${(0.88 + 0.12 * progress).toFixed(4)})`,
    }),
  );

  for (const card of cards) {
    const rect = card.getBoundingClientRect();
    const distance =
      Math.max(0, rect.left - contentRect.left) +
      Math.max(0, rect.top - contentRect.top);
    const delay = Math.min(
      ALBUM_CARD_MAX_DELAY_MS,
      Math.round((distance / pitch) * ALBUM_CARD_STAGGER_MS),
    );
    const opacity = card.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: ALBUM_CARD_OPACITY_MS,
      delay,
      easing: "ease-out",
      fill: "both",
    });
    const motion = card.animate(motionFrames, {
      duration: ALBUM_CARD_REVEAL_MS,
      delay,
      easing: "linear",
      fill: "both",
    });
    albumCardRevealAnims.push(opacity, motion);
    /* 入场结束后保留 WAAPI 的最终帧，不在这里取消。最后一帧的 translate /
       scale 与取消后的普通文档绘制来自不同合成路径；二者直接切换会让已经
       落定的相簿卡片在末帧轻微跳一下。下一次 render 或重新入场时，
       cancelAlbumCardReveal() 会在替换内容前统一清理这些动画。 */
  }
  startContentCrossfadeFade(contentCrossfadeMotion, ".album-card");
}

const CONTENT_REVEAL_PENDING_CLASS = "is-content-reveal-pending";
const CONTENT_CROSSFADE_FADE_MS = 220;
const CONTENT_CROSSFADE_MAX_DELAY_MS = 340;
const CONTENT_CROSSFADE_FALLBACK_DELAY_MS = 240;
const CONTENT_CROSSFADE_MAX_LIFETIME_MS = 5000;
const CONTENT_EXIT_FADE_MS = 260;
let contentRevealPending = false;
let contentCrossfadeMotion = null;
let contentExitFadeMotion = null;

function holdContentReveal() {
  contentRevealPending = true;
  $("#content")?.classList.add(CONTENT_REVEAL_PENDING_CLASS);
}

function releaseContentReveal() {
  contentRevealPending = false;
  $("#content")?.classList.remove(CONTENT_REVEAL_PENDING_CLASS);
}

function cancelContentCrossfade(motion = contentCrossfadeMotion) {
  if (!motion) return;
  clearTimeout(motion.fallbackTimer);
  clearTimeout(motion.cleanupTimer);
  motion.animations?.forEach((animation) => animation.cancel());
  motion.snapshot?.remove();
  $("#content")?.classList.remove("is-content-crossfade-active");
  if (contentCrossfadeMotion === motion) contentCrossfadeMotion = null;
}

function cloneContentSnapshot(content) {
  const snapshot = content.cloneNode(true);
  snapshot.removeAttribute("id");
  snapshot.classList.remove(CONTENT_REVEAL_PENDING_CLASS);
  snapshot.classList.add("content-crossfade-snapshot");
  snapshot.setAttribute("aria-hidden", "true");
  snapshot.inert = true;
  snapshot
    .querySelectorAll("[id]")
    .forEach((node) => node.removeAttribute("id"));
  snapshot.querySelectorAll("video").forEach((video) => {
    video.removeAttribute("autoplay");
    video.pause();
  });
  return snapshot;
}

function cancelContentExitFade(motion = contentExitFadeMotion) {
  if (!motion) return;
  motion.animation?.cancel();
  motion.snapshot?.remove();
  if (contentExitFadeMotion === motion) contentExitFadeMotion = null;
}

function beginContentExitFade() {
  cancelContentExitFade();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return null;
  }
  const content = $("#content");
  if (!content?.firstElementChild || !content.closest(".main")) return null;
  const motion = {
    snapshot: cloneContentSnapshot(content),
    scrollTop: content.scrollTop,
    scrollLeft: content.scrollLeft,
    animation: null,
  };
  contentExitFadeMotion = motion;
  return motion;
}

function animateContentCrossfadeElement(motion, element, delay) {
  if (!motion || contentCrossfadeMotion !== motion || !element?.isConnected)
    return null;
  const animation = element.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: CONTENT_CROSSFADE_FADE_MS,
    delay,
    easing: "ease-out",
    fill: "both",
  });
  motion.pendingFades += 1;
  motion.animations.add(animation);
  animation.finished
    .catch(() => {})
    .finally(() => {
      motion.animations.delete(animation);
      motion.pendingFades = Math.max(0, motion.pendingFades - 1);
      finishContentCrossfadeIfSettled(motion);
    });
  return animation;
}

const CONTENT_CROSSFADE_WAVE_ANGLE = Math.PI / 6;

/* 波源放在左上外侧约 30° 对角线上。画布内看到的是向右下推进的
   弧形波前；距离相同时一起淡化，右下角保持最后到达。 */
function contentCrossfadeWaveForRects(rects, viewportRect) {
  const centers = rects.map((rect) => ({
    x: rect.left + rect.width / 2,
    y: rect.top + rect.height / 2,
  }));
  if (!centers.length) {
    return {
      sourceX: viewportRect.left,
      sourceY: viewportRect.top,
      minDistance: 0,
      maxDistance: 1,
    };
  }
  const minX = Math.min(...centers.map((center) => center.x));
  const minY = Math.min(...centers.map((center) => center.y));
  const sourceDistance = Math.max(
    1,
    Math.hypot(viewportRect.width, viewportRect.height),
  );
  const sourceX =
    minX - Math.cos(CONTENT_CROSSFADE_WAVE_ANGLE) * sourceDistance;
  const sourceY =
    minY - Math.sin(CONTENT_CROSSFADE_WAVE_ANGLE) * sourceDistance;
  let minDistance = Infinity;
  let maxDistance = 1;
  for (const center of centers) {
    const distance = Math.hypot(center.x - sourceX, center.y - sourceY);
    minDistance = Math.min(minDistance, distance);
    maxDistance = Math.max(maxDistance, distance);
  }
  return {
    sourceX,
    sourceY,
    minDistance,
    maxDistance,
  };
}

function contentCrossfadeDelayForRect(rect, wave) {
  const distance = Math.hypot(
    rect.left + rect.width / 2 - wave.sourceX,
    rect.top + rect.height / 2 - wave.sourceY,
  );
  const range = Math.max(1, wave.maxDistance - wave.minDistance);
  const progress = Math.min(
    1,
    Math.max(0, (distance - wave.minDistance) / range),
  );
  return Math.round(progress * CONTENT_CROSSFADE_MAX_DELAY_MS);
}

function finishContentCrossfadeIfSettled(motion) {
  if (
    !motion ||
    contentCrossfadeMotion !== motion ||
    !motion.started ||
    motion.pendingFades
  )
    return;
  cancelContentCrossfade(motion);
}

/* 新内容仍按原来的时机和动画入场；旧内容只额外保留一层静态快照，
   在同一时刻淡出，覆盖读取和首屏缩略图等待期间可能出现的空白。 */
function beginContentCrossfade() {
  cancelContentCrossfade();
  if (
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    state.photoWall ||
    state.albumMapOpen ||
    photoWallDomFrozen
  ) {
    return null;
  }
  const content = $("#content");
  if (!content?.firstElementChild || !content.closest(".main")) return null;
  const snapshot = cloneContentSnapshot(content);
  const motion = {
    snapshot,
    scrollTop: content.scrollTop,
    scrollLeft: content.scrollLeft,
    animations: new Set(),
    startedGroups: new Set(),
    started: false,
    pendingFades: 0,
    fallbackTimer: 0,
    cleanupTimer: 0,
  };
  contentCrossfadeMotion = motion;
  return motion;
}

function startContentCrossfadeFade(motion, selector) {
  if (
    !motion ||
    contentCrossfadeMotion !== motion ||
    motion.startedGroups.has(selector)
  )
    return false;
  motion.startedGroups.add(selector);
  const snapshot = motion.snapshot;
  if (!snapshot?.isConnected) return false;
  const snapshotRect = snapshot.getBoundingClientRect();
  const elements = [...snapshot.querySelectorAll(selector)]
    .map((element) => ({ element, rect: element.getBoundingClientRect() }))
    .filter(
      ({ rect }) =>
        rect.width > 0 &&
        rect.height > 0 &&
        rect.bottom >= snapshotRect.top &&
        rect.top <= snapshotRect.bottom,
    );
  if (!elements.length) return false;
  motion.started = true;
  const wave = contentCrossfadeWaveForRects(
    elements.map(({ rect }) => rect),
    snapshotRect,
  );
  for (const { element, rect } of elements) {
    const delay = contentCrossfadeDelayForRect(rect, wave);
    animateContentCrossfadeElement(motion, element, delay);
  }
  return true;
}

function startPhotoContentCrossfadeHandoff(motion) {
  const groupKey = "photo-grid";
  if (
    !motion ||
    contentCrossfadeMotion !== motion ||
    motion.startedGroups.has(groupKey)
  )
    return;
  motion.startedGroups.add(groupKey);
  const snapshot = motion.snapshot;
  if (!snapshot?.isConnected) return;
  const snapshotRect = snapshot.getBoundingClientRect();
  const oldTiles = [...snapshot.querySelectorAll(".photo-grid .tile")]
    .filter((tile) => {
      const rect = tile.getBoundingClientRect();
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        rect.bottom >= snapshotRect.top &&
        rect.top <= snapshotRect.bottom
      );
    })
    .sort((first, second) => {
      const a = first.getBoundingClientRect();
      const b = second.getBoundingClientRect();
      return Math.abs(a.top - b.top) > 2 ? a.top - b.top : a.left - b.left;
    });
  if (!oldTiles.length) {
    startContentCrossfadeFade(motion, ":scope > *");
    return;
  }
  const tileRects = oldTiles.map((tile) => tile.getBoundingClientRect());
  const wave = contentCrossfadeWaveForRects(tileRects, snapshotRect);
  motion.started = true;
  for (let index = 0; index < oldTiles.length; index += 1) {
    animateContentCrossfadeElement(
      motion,
      oldTiles[index],
      contentCrossfadeDelayForRect(tileRects[index], wave),
    );
  }
}

function playContentCrossfade(
  motion,
  { fallbackDelayMs = CONTENT_CROSSFADE_FALLBACK_DELAY_MS, zIndex = 1 } = {},
) {
  if (!motion || contentCrossfadeMotion !== motion) return;
  const content = $("#content");
  const main = content?.closest(".main");
  if (!content || !main || !(motion.snapshot instanceof HTMLElement)) {
    cancelContentCrossfade(motion);
    return;
  }
  const contentRect = content.getBoundingClientRect();
  const mainRect = main.getBoundingClientRect();
  const computed = getComputedStyle(content);
  const snapshot = motion.snapshot;
  snapshot.style.position = "absolute";
  snapshot.style.left = `${contentRect.left - mainRect.left}px`;
  snapshot.style.top = `${contentRect.top - mainRect.top}px`;
  snapshot.style.width = `${contentRect.width}px`;
  snapshot.style.height = `${contentRect.height}px`;
  snapshot.style.padding = computed.padding;
  snapshot.style.zIndex = String(zIndex);
  snapshot.style.overflow = "hidden";
  snapshot.style.pointerEvents = "none";
  snapshot.style.transform = "none";
  snapshot.style.viewTransitionName = "none";
  snapshot.style.contain = "layout paint style";
  main.append(snapshot);
  snapshot.scrollTop = motion.scrollTop;
  snapshot.scrollLeft = motion.scrollLeft;
  if (fallbackDelayMs > 0) {
    motion.fallbackTimer = window.setTimeout(() => {
      if (!motion.started) startContentCrossfadeFade(motion, ":scope > *");
    }, fallbackDelayMs);
  }
  motion.cleanupTimer = window.setTimeout(() => {
    cancelContentCrossfade(motion);
  }, CONTENT_CROSSFADE_MAX_LIFETIME_MS);
}

function playContentExitFade(motion, { zIndex = 3 } = {}) {
  if (!motion || contentExitFadeMotion !== motion) return;
  const content = $("#content");
  const main = content?.closest(".main");
  if (!content || !main) {
    cancelContentExitFade(motion);
    return;
  }
  const contentRect = content.getBoundingClientRect();
  const mainRect = main.getBoundingClientRect();
  const computed = getComputedStyle(content);
  const snapshot = motion.snapshot;
  snapshot.style.position = "absolute";
  snapshot.style.left = `${contentRect.left - mainRect.left}px`;
  snapshot.style.top = `${contentRect.top - mainRect.top}px`;
  snapshot.style.width = `${contentRect.width}px`;
  snapshot.style.height = `${contentRect.height}px`;
  snapshot.style.padding = computed.padding;
  snapshot.style.zIndex = String(zIndex);
  snapshot.style.overflow = "hidden";
  snapshot.style.pointerEvents = "none";
  snapshot.style.transform = "none";
  snapshot.style.viewTransitionName = "none";
  snapshot.style.contain = "layout paint style";
  main.append(snapshot);
  snapshot.scrollTop = motion.scrollTop;
  snapshot.scrollLeft = motion.scrollLeft;
  const animation = snapshot.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: CONTENT_EXIT_FADE_MS,
    easing: "ease-out",
    fill: "both",
  });
  motion.animation = animation;
  animation.finished
    .catch(() => {})
    .finally(() => {
      snapshot.remove();
      if (contentExitFadeMotion === motion) contentExitFadeMotion = null;
    });
}

function revealRightContent({ animateEntrance = true } = {}) {
  syncVirtualPhotoGridWindowNow();
  if (!animateEntrance) {
    cancelAlbumCardReveal();
    clearPhotoRevealVisuals([...$("#content").querySelectorAll(".photo-grid")]);
    if (contentRevealPending) releaseContentReveal();
    return;
  }
  revealAlbumCards();
  /* revealAlbumPhotos() 会在第一个 await 前同步把首屏照片设为透明，
     所以同一帧内可以撤掉待入场遮罩，不会露出未加动画的照片。 */
  void revealAlbumPhotos();
  if (contentRevealPending) releaseContentReveal();
}

function clearPhotoRevealVisuals(grids) {
  for (const grid of grids) {
    for (const animation of grid.getAnimations({ subtree: true })) {
      try {
        animation.cancel();
      } catch {}
    }
    grid.classList.remove("is-album-revealing");
    for (const shot of grid.querySelectorAll(".shot")) {
      shot.style.removeProperty("opacity");
    }
  }
}

async function revealAlbumPhotos() {
  const grids = [...$("#content").querySelectorAll(".photo-grid")];
  if (!grids.length || !state.items.length) return;
  clearPhotoRevealVisuals(grids);
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const motionDuration = ALBUM_PHOTO_REVEAL_MS;

  /* 只处理首屏附近的照片；下面还没看到的照片不必同时跑几十条入场动画。
     这里不能按固定张数截断：全屏时一屏可能超过 40 张，截断后右下角会
     直接以清晰状态出现，和左侧正在解析的照片对不上。 */
  const tiles = grids
    .flatMap((grid) => [...grid.querySelectorAll(".tile")])
    .filter((tile) => {
      const rect = tile.getBoundingClientRect();
      return rect.bottom > -200 && rect.top < window.innerHeight + 200;
    });
  const shotPairs = tiles
    .map((tile) => ({ tile, shot: tile.querySelector(".shot") }))
    .filter(({ shot }) => shot);
  if (!shotPairs.length) return;
  const shots = shotPairs.map(({ shot }) => shot);

  grids.forEach((grid) => grid.classList.add("is-album-revealing"));
  shots.forEach((shot) => {
    shot.style.opacity = "0";
  });
  /* 首屏有多少张就等多少张（最多等 160ms），全屏时不会出现右半边照片
     已经开始动画、左半边却还只有灰色占位块的情况。 */
  const firstImages = shotPairs
    .map(({ tile }) => tile.querySelector("img"))
    .filter(Boolean);
  await Promise.race([
    Promise.all(
      firstImages.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise((resolve) => {
          img.addEventListener("load", resolve, { once: true });
          img.addEventListener("error", resolve, { once: true });
        });
      }),
    ),
    new Promise((resolve) => setTimeout(resolve, ALBUM_PHOTO_REVEAL_WAIT_MS)),
  ]);
  if (!grids.every((grid) => grid.isConnected)) return;

  /* 照片已先设为透明，下面的尺寸读取也会同步完成布局；这里直接建立
     入场动画，不再故意等待两个动画帧，切换和动画在同一帧开始。 */
  let maxDelay = 0;
  const viewportRect = $("#content").getBoundingClientRect();
  const tileRects = shotPairs.map(({ tile }) => tile.getBoundingClientRect());
  const crossfadeWave = contentCrossfadeWaveForRects(tileRects, viewportRect);
  const liftFrames = photoEntranceSpringFrames(motionDuration).map(
    ({ offset, progress }) => ({
      offset,
      transform: `translate3d(0, ${(-PHOTO_WALL_ENTRANCE_LIFT * (1 - progress)).toFixed(2)}px, 0)`,
    }),
  );
  const scaleFrames = photoEntranceSpringFrames(PHOTO_WALL_SCALE_MS).map(
    ({ offset, progress }) => ({
      offset,
      transform: `scale(${(0.88 + 0.12 * progress).toFixed(4)})`,
    }),
  );
  shots.forEach((shot, index) => {
    const rect = tileRects[index];
    const tile = shotPairs[index].tile;
    const delay = contentCrossfadeDelayForRect(rect, crossfadeWave);
    maxDelay = Math.max(maxDelay, delay);
    shot.style.opacity = "";
    const opacity = shot.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: PHOTO_WALL_OPACITY_MS,
      delay,
      easing: "ease-out",
      fill: "both",
    });
    const lift = shot.animate(liftFrames, {
      duration: motionDuration,
      delay,
      easing: "linear",
      fill: "both",
    });
    const crop = tile.querySelector(".crop");
    const scale = crop?.animate(scaleFrames, {
      duration: PHOTO_WALL_SCALE_MS,
      delay,
      easing: "linear",
      fill: "both",
    });
    Promise.allSettled(
      [opacity.finished, lift.finished, scale?.finished].filter(Boolean),
    )
      .then(() =>
        requestAnimationFrame(() => {
          opacity.cancel();
          lift.cancel();
          scale?.cancel();
        }),
      )
      .catch(() => {});
  });
  startPhotoContentCrossfadeHandoff(contentCrossfadeMotion);
  setTimeout(
    () => grids.forEach((grid) => grid.classList.remove("is-album-revealing")),
    motionDuration + maxDelay + 30,
  );
}

/* 「最近删除」不是相簿，列表从 /api/trash 拿 */
async function loadTrash() {
  /* 读完再铺列表：点开「最近删除」时不摆底下那条「正在读取…」，
     免得本地索引还没来得及返回时，底边先闪一下又把画面顶起来 */
  const data = await api("/api/trash");
  const compareDeletedAt = (a, b) => {
    const aDeleted = Number(a.deleted_at ?? a.deletedAt ?? 0);
    const bDeleted = Number(b.deleted_at ?? b.deletedAt ?? 0);
    return bDeleted - aDeleted || Number(b.id) - Number(a.id);
  };
  state.items = [...(data.items || [])].sort(compareDeletedAt);
  state.trashAlbums = [...(data.albums || [])].sort(compareDeletedAt);
  state.trashCount = data.count || 0;
  state.busy = "";
}

/* ------------------------- 键盘 Tab 停靠点 ------------------------- */

const tileAt = (index) => {
  const existing = document.querySelector(
    `.photo-grid .tile[data-index="${Number(index)}"]`,
  );
  return existing || ensureVirtualPhotoTile(Number(index));
};

let galleryTabStopTile = null;

/* Tab 进来时只停到当前这一张，不在几百张照片里逐格停留。
   这里只维护 tabIndex，不绘制应用级焦点框，也不主动调用 focus()。 */
function syncGalleryTabStops() {
  const previous = galleryTabStopTile?.isConnected
    ? galleryTabStopTile
    : document.querySelector('.photo-grid .tile[data-index][tabindex="0"]');
  const current =
    state.cursor >= 0
      ? tileAt(state.cursor)
      : document.querySelector(".photo-grid .tile[data-index]");
  if (previous === current) {
    galleryTabStopTile = current;
    return;
  }
  if (previous) previous.tabIndex = -1;
  if (current) current.tabIndex = 0;
  galleryTabStopTile = current;
}

function hasGridItems() {
  if (state.activeId === "trash") {
    return state.items.length > 0 || state.trashAlbums.length > 0;
  }
  if (state.activeId === "locations") {
    return state.locationSubview !== "map" && state.items.length > 0;
  }
  if (state.activeId === "library") return state.items.length > 0;
  if (state.activeId === "favorites") return state.items.length > 0;
  if (!state.items.length) return false;
  return !!albumById(state.activeId);
}

let navSelectionSeq = 0;
let activeAlbumNavigationSeq = 0;
const NAV_SELECTION_EXIT_MS = 180;
let pendingSidebarDestination = null;
let pendingRootSwitchId = null;
let albumContentExitMotion = null;
let photoWallAlbumOpenSeq = 0;

function cancelAlbumContentExit(motion = albumContentExitMotion) {
  if (!motion) return;
  clearTimeout(motion.holdTimer);
  motion.animations.forEach((animation) => {
    try {
      animation.cancel();
    } catch {}
  });
  if (albumContentExitMotion === motion) albumContentExitMotion = null;
}

function beginAlbumContentExit(targetId) {
  if (
    typeof targetId !== "number" ||
    !Number.isFinite(targetId) ||
    targetId === state.activeId ||
    photoWallDomFrozen ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    cancelAlbumContentExit();
    return null;
  }
  const content = $("#content");
  if (!content || !content.firstElementChild) return null;
  cancelAlbumContentExit();
  const motion = {
    targetId,
    content,
    animations: [],
  };
  motion.startedAt = performance.now();
  albumContentExitMotion = motion;
  return motion;
}

async function finishAlbumContentExit(motion) {
  if (
    !motion ||
    albumContentExitMotion !== motion ||
    !motion.content.isConnected
  ) {
    return false;
  }

  renderSidebar();
  syncSidebarModalBlur();
  const ctx = toolbarContext();
  syncToolbarForState(ctx);
  syncSelectionBar();
  syncSelbar();
  renderStatus();
  applySettledAlbumHover();

  revealRightContent();
  return albumContentExitMotion === motion;
}

/* 切换相簿前，让旧的选中行按悬浮动画的相反方向缩回去；
   先退场再重绘，避免整行高亮和阴影瞬间被替换掉。 */
function animateActiveSidebarRowOut() {
  const row = document.querySelector(
    `#sidebarList .nav-item[data-id="${String(state.activeId)}"]`,
  );
  if (!row?.classList.contains("is-active")) return Promise.resolve();
  row.classList.remove("is-active");
  return new Promise((resolve) => {
    setTimeout(resolve, NAV_SELECTION_EXIT_MS);
  });
}

const ALBUM_VIEW_PRELOAD_LIMIT = 48;

function preloadAlbumViewThumbnails(items) {
  const first = $("#content")?.scrollTop > 0 ? galleryViewportIndexRange()?.first ?? 0 : 0;
  const urls = items
    .slice(first, first + ALBUM_VIEW_PRELOAD_LIMIT)
    .map((item) => itemThumbUrl(item, galleryThumbSizeForZoom(), "inside"));
  if (!urls.length) return;
  void preloadImageUrls(urls, {
    timeout: 1200,
    concurrency: 8,
  }).catch(() => {});
}

async function selectAlbumWithContentHandoff(
  nextId,
  seq,
  contentCrossfade = null,
  contentExitFade = null,
) {
  // 侧栏退场与相簿读取并行，右侧无需等待退场结束。
  void animateActiveSidebarRowOut();
  const cached = cachedCollectionData("album", nextId);
  const request = cached
    ? Promise.resolve(cached)
    : api(`/api/albums/${nextId}/items?limit=100000`);
  request.catch(() => {});
  const contentExit = beginAlbumContentExit(nextId);
  let data;
  try {
    data = await request;
  } catch (err) {
    cancelContentCrossfade(contentCrossfade);
    cancelContentExitFade(contentExitFade);
    cancelAlbumContentExit(contentExit);
    state.busy = "";
    renderStatus();
    alert(err.message);
    return;
  }
  if (seq !== navSelectionSeq) {
    cancelContentCrossfade(contentCrossfade);
    cancelContentExitFade(contentExitFade);
    cancelAlbumContentExit(contentExit);
    return;
  }

  if (state.activeId !== nextId) {
    resetTransientAlbumFilters();
    state.albumItems = [];
    state.albumItemsRaw = [];
    resetGalleryZoomForViewChange();
  }
  state.activeId = nextId;
  state.albumMapOpen = false;
  state.albumMapAssignMode = false;
  state.albumMapItems = [];
  state.albumMapReturnFilmstrip = null;
  state.photoWall = false;
  state.photoWallAlbumId = null;
  state.masonryWallAlbumId = null;
  state.filmrollWallAlbumId = null;
  state.mosaicWallAlbumId = null;
  state.photoWallPlayback = null;
  state.photoWallSelectedAlbums.clear();
  state.photoWallSelectMode = null;
  state.masonryWallSelectedAlbums.clear();
  state.masonryWallSelectMode = null;
  state.filmrollWallSelectedAlbums.clear();
  state.filmrollWallSelectMode = null;
  state.mosaicWallSelectedAlbums.clear();
  state.mosaicWallSelectMode = null;
  photoWallAlbumConfirmBusy = false;
  state.copyTarget = false;
  state.copyTargetParentId = null;
  contextAddToAlbumPending = false;
  state.select = false;
  state.edit = false;
  clearSelection();
  state.cursor = -1;
  state.zoomAnchorId = null;
  closeMenu();
  await loadAlbum(nextId, { request: Promise.resolve(data) });
  if (seq !== navSelectionSeq) {
    cancelContentCrossfade(contentCrossfade);
    cancelContentExitFade(contentExitFade);
    cancelAlbumContentExit(contentExit);
    return;
  }

  // 复用已排序的可见列表，缩略图在切换期间后台加载。
  playContentCrossfade(contentCrossfade, { fallbackDelayMs: 0 });
  playContentExitFade(contentExitFade);
  render({ chrome: false, holdReveal: true });
  restoreCollectionScroll(nextId);
  preloadAlbumViewThumbnails(state.items);
  const dissolved = contentExit
    ? await finishAlbumContentExit(contentExit)
    : true;
  if (!dissolved || seq !== navSelectionSeq) {
    cancelContentCrossfade(contentCrossfade);
    cancelContentExitFade(contentExitFade);
    cancelAlbumContentExit(contentExit);
    return;
  }
  rememberActiveView();
  cancelAlbumContentExit(contentExit);
  if (!contentExit) {
    render({ holdReveal: true });
    revealRightContent();
    restoreCollectionScroll(nextId);
  }
  flushPendingUpdate();
  syncToolbarForState();
  scheduleOrdinarySurfaceRecovery();
}

async function select(id) {
  /* 相簿切换开始后立刻收起旧菜单。否则菜单会跨过 180ms 的旧行退场和
     缩略图预加载，在这段时间里仍可操作，并与新相簿的渲染争用同一批
     合成层。 */
  if (menuOpen) closeMenu();
  cancelAlbumWheelScroll();
  rememberCollectionScroll();
  const seq = ++navSelectionSeq;
  /* 进来的 id 是 dataset / data-* 里读出来的字符串，先统一成数字，
     照片墙入口等固定栏目仍保留字符串。 */
  const nextId =
    id === "all" ||
    id === "trash" ||
    id === "library" ||
    id === "favorites" ||
    id === "photoWall" ||
    id === "locations"
      ? id
      : Number(id);
  if (
    (nextId === "photoWall" ||
      nextId === "locations" ||
      nextId === "favorites" ||
      nextId === "trash" ||
      Number.isInteger(nextId)) &&
    !ensureActiveLibraryFeature()
  ) {
    return false;
  }
  if (nextId === "locations" && nextId !== state.activeId) {
    locationsMapEntryFade = beginMapEntryFade();
  }
  if (nextId === "library") {
    libraryTimelineRepeatScrollEdge = "bottom";
  }
  const targetAlbum =
    typeof nextId === "number" && Number.isFinite(nextId)
      ? albumById(nextId)
      : null;
  const targetChildren = targetAlbum ? kidsOf(targetAlbum.id) : [];
  const targetIsPhotoAlbum =
    !!targetAlbum &&
    Number(targetAlbum.childCount || 0) === 0 &&
    targetChildren.length === 0 &&
    Number(targetAlbum.count || 0) > 0;
  const targetIsAlbumGrid =
    !!targetAlbum &&
    (Number(targetAlbum.childCount || 0) > 0 || targetChildren.length > 0);
  const contentCrossfade =
    nextId !== state.activeId &&
    (nextId === "library" ||
      nextId === "favorites" ||
      nextId === "photoWall" ||
      targetIsPhotoAlbum)
      ? beginContentCrossfade()
      : null;
  const contentExitFade =
    !contentCrossfade &&
    nextId !== state.activeId &&
    (nextId === "all" || targetIsAlbumGrid)
      ? beginContentExitFade()
      : null;
  if (nextId === "photoWall") {
    rememberPhotoWallPendingEntry("library");
    showPhotoWallLoading({
      delay: PHOTO_WALL_LIBRARY_LOADING_DELAY_MS,
    });
  } else if (!state.photoWall) {
    clearPhotoWallPendingEntry();
    hidePhotoWallLoading({ immediate: true });
  }
  if (typeof nextId === "number" && Number.isFinite(nextId)) {
    activeAlbumNavigationSeq = seq;
    return selectAlbumWithContentHandoff(
      nextId,
      seq,
      contentCrossfade,
      contentExitFade,
    ).finally(() => {
      if (activeAlbumNavigationSeq === seq) activeAlbumNavigationSeq = 0;
    });
  }
  if (nextId === "locations") beginLocationsMapLoading();
  await animateActiveSidebarRowOut();
  if (seq !== navSelectionSeq) {
    cancelContentCrossfade(contentCrossfade);
    cancelContentExitFade(contentExitFade);
    if (nextId === "photoWall") {
      clearPhotoWallPendingEntry();
      hidePhotoWallLoading({ immediate: true });
    }
    setLocationsMapBusy("");
    return;
  }

  if (state.activeId !== nextId) {
    if (nextId === "photoWall") {
      state.wallLibraryKind = normalizeWallLibraryKind(photoWallDefaultKind);
    }
    resetTransientAlbumFilters();
    state.albumItems = [];
    state.albumItemsRaw = [];
    /* 档位只属于这一次打开的相簿；切走或退出后再进来重新从标准档开始。 */
    resetGalleryZoomForViewChange();
  }
  state.activeId = nextId;
  state.albumMapOpen = false;
  state.albumMapAssignMode = false;
  state.albumMapItems = [];
  state.albumMapReturnFilmstrip = null;
  state.photoWall = false;
  state.photoWallAlbumId = null;
  state.masonryWallAlbumId = null;
  state.filmrollWallAlbumId = null;
  state.mosaicWallAlbumId = null;
  state.photoWallPlayback = null;
  state.photoWallSelectedAlbums.clear();
  state.photoWallSelectMode = null;
  state.masonryWallSelectedAlbums.clear();
  state.masonryWallSelectMode = null;
  state.filmrollWallSelectedAlbums.clear();
  state.filmrollWallSelectMode = null;
  state.mosaicWallSelectedAlbums.clear();
  state.mosaicWallSelectMode = null;
  photoWallAlbumConfirmBusy = false;
  state.copyTarget = false;
  state.copyTargetParentId = null;
  contextAddToAlbumPending = false;
  state.select = false;
  /* 换相簿时退出编辑模式，免得把「编辑中」的状态带到下一个相簿里 */
  state.edit = false;
  clearSelection();
  state.cursor = -1;
  state.zoomAnchorId = null;
  closeMenu();
  if (nextId === "all") {
    state.items = [];
    state.album = null;
    state.photoWallAlbums = [];
    state.masonryWallAlbums = [];
    state.filmrollWallAlbums = [];
    state.mosaicWallAlbums = [];
    state.photoWallAlbumId = null;
    state.masonryWallAlbumId = null;
    state.filmrollWallAlbumId = null;
    state.mosaicWallAlbumId = null;
    state.mosaicWallAlbumId = null;
  } else if (nextId === "locations") {
    state.album = null;
    state.locationSubview = "map";
    try {
      await loadLocationItems();
      state.items = sortedLocationItems();
      setLocationsMapLoading(
        `正在准备 ${state.items.length.toLocaleString("zh-CN")} 张照片的位置…`,
      );
    } catch (err) {
      if (seq !== navSelectionSeq) {
        cancelContentCrossfade(contentCrossfade);
        cancelContentExitFade(contentExitFade);
        setLocationsMapBusy("");
        return;
      }
      state.items = [];
      toast(`地点信息暂时无法读取，地图仍可查看：${err.message}`);
    }
  } else if (nextId === "library") {
    try {
      await loadLibrary();
    } catch (err) {
      cancelContentCrossfade(contentCrossfade);
      cancelContentExitFade(contentExitFade);
      state.busy = "";
      renderStatus();
      alert(err.message);
      return;
    }
  } else if (nextId === "photoWall") {
    try {
      await loadPhotoWallAlbums();
    } catch (err) {
      cancelContentCrossfade(contentCrossfade);
      cancelContentExitFade(contentExitFade);
      clearPhotoWallPendingEntry();
      hidePhotoWallLoading({ immediate: true });
      state.busy = "";
      renderStatus();
      alert(err.message);
      return;
    }
  } else if (nextId === "favorites") {
    try {
      await loadFavorites();
    } catch (err) {
      cancelContentCrossfade(contentCrossfade);
      cancelContentExitFade(contentExitFade);
      state.busy = "";
      renderStatus();
      alert(err.message);
      return;
    }
  } else if (nextId === "trash") {
    state.album = null;
    try {
      await loadTrash();
    } catch (err) {
      cancelContentCrossfade(contentCrossfade);
      cancelContentExitFade(contentExitFade);
      state.busy = "";
      renderStatus();
      alert(err.message);
      return;
    }
  }
  if (seq !== navSelectionSeq) {
    cancelContentCrossfade(contentCrossfade);
    cancelContentExitFade(contentExitFade);
    setLocationsMapBusy("");
    return;
  }
  rememberActiveView();
  playContentCrossfade(contentCrossfade);
  playContentExitFade(contentExitFade);
  render({ holdReveal: true });
  restoreCollectionScroll(nextId);
  revealRightContent();
  if (nextId === "photoWall") clearPhotoWallPendingEntry();
  if (nextId === "photoWall") hidePhotoWallLoading();
  flushPendingUpdate();
  scheduleOrdinarySurfaceRecovery();
}

let emptyFavoritesNavigation = null;

/* 最后一个收藏消失时，走与点击「图库」完全相同的导航路径：
   等旧行退场、读取图库、更新选中态，再正常渲染。 */
async function navigateFromEmptyFavorites() {
  if (state.activeId !== "favorites" || state.favoriteCount > 0) return false;
  if (!emptyFavoritesNavigation) {
    emptyFavoritesNavigation = select("library").finally(() => {
      emptyFavoritesNavigation = null;
    });
  }
  await emptyFavoritesNavigation;
  return state.activeId === "library";
}

/* ---------------------- 长按相簿拖动排序 ---------------------- */

/* iOS 主屏幕的手感：先轻轻按住，约半秒后图标抬起来；拖动时其余图标
   用磁吸式的位移让位，松手后抬起的图标再落回新位置。只在同一层相簿
   之间排序，不会顺手改变文件夹的父子关系。 */
const ALBUM_HOLD_MS = 480;
const ALBUM_HOLD_MOVE_PX = 8;
const ALBUM_SETTLE_MS = 220;
const ALBUM_SCROLL_EDGE = 54;
const SIDEBAR_DRAG_SCROLL_THRESHOLD_PX = 7;

let albumGesture = null;
let albumSettling = null;
let albumClickGuardUntil = 0;
let albumOrderSaveSeq = 0;
let albumScrollFrame = 0;
let settledHoverAlbumId = null;
let settledHoverKind = null;
let sidebarDragScroll = null;
let sidebarDragScrollFrame = 0;
let sidebarDragScrollInertia = null;
let sidebarDragScrollClickGuardUntil = 0;

const albumSiblings = (album) =>
  state.albums
    .filter(
      (item) =>
        item.rootId === album.rootId && item.parentId === album.parentId,
    )
    .sort(compareAlbumOrder);

const albumItemSelector = (kind, id) =>
  kind === "card"
    ? `#content .album-card[data-album="${id}"]`
    : `#sidebarList .nav-item[data-id="${id}"]`;

function clearAlbumPress(gesture = albumGesture) {
  if (!gesture) return;
  clearTimeout(gesture.holdTimer);
  gesture.sourceEl.classList.remove("is-holding");
}

// 右侧网格用真实布局留出空位。动画只负责从上一帧平滑过渡到新位置。
function layoutAlbumCards(gesture) {
  const { elements, cardLayout, sourceId } = gesture;
  const before = new Map();
  for (const [id, el] of elements) {
    if (id !== sourceId) before.set(el, el.getBoundingClientRect());
  }
  for (const animation of cardLayout.animations) animation.cancel();
  cardLayout.animations = [];
  let index = 0;
  for (const id of gesture.order) {
    const el = elements.get(id);
    if (el) el.style.order = cardLayout.positions[index++];
  }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const [el, rect] of before) {
    const next = el.getBoundingClientRect();
    const dx = rect.left - next.left;
    const dy = rect.top - next.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    cardLayout.animations.push(el.animate(
      [{ translate: `${dx}px ${dy}px` }, { translate: "0px 0px" }],
      { duration: 220, easing: "cubic-bezier(0.22, 0.72, 0.24, 1)" },
    ));
  }
}

function setSortTransforms(gesture) {
  if (gesture.kind === "card") return layoutAlbumCards(gesture);
  const { order, sourceId, baseRects } = gesture;
  for (const item of gesture.siblings) {
    if (item.id === sourceId) continue;
    const el = gesture.elements.get(item.id);
    if (!el) continue;
    const newIndex = order.findIndex((id) => id === item.id);
    const from = baseRects.get(item.id);
    /* 目标槽位取“原来站在这个位置的那张相簿”。用 order[newIndex] 会拿到
       正在移动的这一张自己，位移永远是 0 —— 看起来就像其他相簿直到松手才动。 */
    const to = baseRects.get(gesture.originalOrder[newIndex]);
    if (!from || !to) continue;
    const dx = to.left - from.left;
    const dy = to.top - from.top;
    el.classList.add("is-sort-shifting");
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
  }
}

function albumOrderForTarget(gesture, targetIndex) {
  const ids = gesture.slotIds;
  const sourceIndex = gesture.sourceIndex;
  if (sourceIndex < 0) return ids;
  const next = [...ids];
  const [moved] = next.splice(sourceIndex, 1);
  next.splice(Math.max(0, Math.min(targetIndex, next.length)), 0, moved);
  let visible = 0;
  return gesture.originalOrder.map((id) =>
    gesture.baseRects.has(id) ? next[visible++] : id,
  );
}

function albumTargetIndex(gesture, x, y) {
  const rects = gesture.slots;
  if (!rects.length) return 0;

  if (gesture.kind === "nav") {
    let index = 0;
    for (let i = 0; i < rects.length - 1; i += 1) {
      const from = rects[i];
      const to = rects[i + 1];
      const boundary =
        (from.top + from.height / 2 + to.top + to.height / 2) / 2;
      if (y > boundary) index = i + 1;
      else break;
    }
    return Math.max(0, Math.min(index, rects.length - 1));
  }

  /* 卡片会换行：先找指针最接近的那一行，再看横向落在第几个中心点。 */
  const rows = [];
  rects.forEach((rect, index) => {
    const row = rows.find((item) => Math.abs(item.top - rect.top) < 3);
    if (row) {
      row.rects.push(rect);
      row.end = index + 1;
    } else {
      rows.push({ top: rect.top, start: index, end: index + 1, rects: [rect] });
    }
  });
  let row = rows[0];
  let best = Infinity;
  for (const candidate of rows) {
    const first = candidate.rects[0];
    const distance =
      y < first.top ? first.top - y : y > first.bottom ? y - first.bottom : 0;
    if (distance < best) {
      best = distance;
      row = candidate;
    }
  }
  let index = row.start;
  for (let i = 0; i < row.rects.length - 1; i += 1) {
    const from = row.rects[i];
    const to = row.rects[i + 1];
    const boundary = (from.left + from.width / 2 + to.left + to.width / 2) / 2;
    if (x > boundary) index = row.start + i + 1;
    else break;
  }
  return Math.max(0, Math.min(index, rects.length - 1));
}

function moveAlbumGhost(gesture, x, y) {
  const host = gesture.kind === "card" ? $("#content") : $("#sidebarList");
  const hostRect = host.getBoundingClientRect();
  const pad = gesture.kind === "card" ? 8 : 4;
  const bounds = {
    left: hostRect.left + pad,
    top: hostRect.top + pad,
    right: hostRect.right - pad,
    bottom: hostRect.bottom - pad,
  };

  let left = x - gesture.offsetX;
  let top = y - gesture.offsetY;
  gesture.ghost.style.left = `${left}px`;
  gesture.ghost.style.top = `${top}px`;

  /* 浮层整体（包括放大后的外框）不能越过右侧相簿区。指针可以移出去，
     卡片会贴在区域边缘，不会盖到工具栏或左侧相簿栏。 */
  const rect = gesture.ghost.getBoundingClientRect();
  if (rect.left < bounds.left) left += bounds.left - rect.left;
  if (rect.right > bounds.right) left -= rect.right - bounds.right;
  if (rect.top < bounds.top) top += bounds.top - rect.top;
  if (rect.bottom > bounds.bottom) top -= rect.bottom - bounds.bottom;
  gesture.ghost.style.left = `${left}px`;
  gesture.ghost.style.top = `${top}px`;
}

function stopAlbumEdgeScroll() {
  if (albumScrollFrame) cancelAnimationFrame(albumScrollFrame);
  albumScrollFrame = 0;
  if (albumGesture) albumGesture.scrollDirection = 0;
}

function setAlbumEdgeScroll(gesture, x, y) {
  const host = gesture.kind === "card" ? $("#content") : $("#sidebarList");
  const rect = host.getBoundingClientRect();
  const max = host.scrollHeight - host.clientHeight;
  let direction = 0;
  if (y > rect.bottom - ALBUM_SCROLL_EDGE && host.scrollTop < max - 0.5)
    direction = 1;
  else if (y < rect.top + ALBUM_SCROLL_EDGE && host.scrollTop > 0.5)
    direction = -1;

  gesture.scrollHost = host;
  gesture.scrollDirection = direction;
  if (direction && !albumScrollFrame) {
    albumScrollFrame = requestAnimationFrame(runAlbumEdgeScroll);
  }
}

function runAlbumEdgeScroll() {
  albumScrollFrame = 0;
  const gesture = albumGesture;
  if (!gesture?.drag || !gesture.scrollDirection) return;

  const host = gesture.scrollHost;
  const rect = host.getBoundingClientRect();
  const distance =
    gesture.scrollDirection > 0
      ? rect.bottom - gesture.lastY
      : gesture.lastY - rect.top;
  const intensity = Math.max(
    0,
    Math.min(1, (ALBUM_SCROLL_EDGE - distance) / ALBUM_SCROLL_EDGE),
  );
  const speed = 3 + Math.round(intensity * 11);
  const before = host.scrollTop;
  const max = host.scrollHeight - host.clientHeight;
  host.scrollTop = Math.max(
    0,
    Math.min(max, before + gesture.scrollDirection * speed),
  );
  const delta = host.scrollTop - before;

  if (delta) {
    /* 列表自己向上滚了多少，记录的槽位也要跟着上移同样的距离，
       否则目标判断仍停留在旧位置，看起来就会把上面的相簿往回压。 */
    for (const slot of gesture.baseRects.values()) {
      slot.top -= delta;
      slot.bottom -= delta;
    }
    updateAlbumTarget(gesture);
  }

  const canContinue =
    gesture.scrollDirection > 0
      ? host.scrollTop < max - 0.5
      : host.scrollTop > 0.5;
  if (canContinue) albumScrollFrame = requestAnimationFrame(runAlbumEdgeScroll);
  else gesture.scrollDirection = 0;
}

function createAlbumGhost(gesture) {
  const source = gesture.sourceEl;
  const rect = source.getBoundingClientRect();
  const ghost = source.cloneNode(true);
  ghost.removeAttribute("data-album");
  ghost.removeAttribute("data-id");
  ghost.removeAttribute("aria-expanded");
  ghost.classList.remove("is-active", "is-holding", "is-drag-source", "open");
  ghost.classList.add("album-drag-ghost");
  ghost.setAttribute("aria-hidden", "true");
  ghost.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  Object.assign(ghost.style, {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  });
  document.body.append(ghost);

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    return ghost;
  /* 整张卡片（封面 + 名称）作为一个整体抬起，不能只放大封面再另铺一块标题底，
     否则拖动时会像封面下面还拖着一块东西。 */
  gesture.ghostScale = gesture.kind === "card" ? 1.065 : 1.035;
  ghost.animate(
    [{ transform: "scale(1)" }, { transform: `scale(${gesture.ghostScale})` }],
    {
      duration: 170,
      easing: "cubic-bezier(0.18, 0.86, 0.24, 1)",
      fill: "forwards",
    },
  );
  return ghost;
}

function beginAlbumDrag(gesture) {
  if (!gesture.sourceEl.isConnected) return cancelAlbumPress(gesture);
  clearAlbumPress(gesture);

  const sourceRect = gesture.sourceEl.getBoundingClientRect();
  gesture.baseRects = new Map();
  gesture.elements = new Map();
  for (const item of gesture.siblings) {
    const el = document.querySelector(albumItemSelector(gesture.kind, item.id));
    if (!el) continue;
    gesture.elements.set(item.id, el);
    const rect = el.getBoundingClientRect();
    gesture.baseRects.set(item.id, {
      left: rect.left,
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    });
  }
  /* 根目录的「未归档」可能因为没有直属照片而不显示在侧栏，
     但它仍属于同一排序层，保存顺序时必须一起带上。只要当前拖动的
     相簿和至少一个可见同层相簿拿到了位置，就可以继续拖动。 */
  if (!gesture.baseRects.has(gesture.sourceId) || gesture.baseRects.size < 2) {
    return cancelAlbumPress(gesture);
  }

  // 隐藏的同层相簿保留在保存列表中，不占用可见格子。
  if (gesture.kind === "card") {
    const cards = Array.from(gesture.sourceEl.parentElement.children);
    // 同一网格可能还有其他根目录的卡片，保留它们的原位。
    gesture.cardLayout = {
      original: cards.map((el) => [el, el.style.order]),
      positions: Array.from(gesture.elements.values(), (el) => cards.indexOf(el)),
      animations: [],
    };
    cards.forEach((el, index) => { el.style.order = index; });
  }
  gesture.slots = [...gesture.baseRects.values()];
  gesture.drag = true;
  gesture.order = gesture.siblings.map((a) => a.id);
  gesture.originalOrder = [...gesture.order];
  gesture.slotIds = [...gesture.baseRects.keys()];
  gesture.sourceIndex = gesture.slotIds.indexOf(gesture.sourceId);
  gesture.targetIndex = gesture.sourceIndex;
  gesture.offsetX = gesture.startX - sourceRect.left;
  gesture.offsetY = gesture.startY - sourceRect.top;
  gesture.sourceEl.classList.add("is-drag-source");
  gesture.sourceEl.setAttribute("aria-grabbed", "true");
  document.body.classList.add("album-sorting");
  $("#content").classList.add("album-sorting");
  albumClickGuardUntil = performance.now() + 1200;
  try {
    gesture.sourceEl.setPointerCapture(gesture.pointerId);
  } catch {}

  gesture.ghost = createAlbumGhost(gesture);
  moveAlbumGhost(gesture, gesture.lastX, gesture.lastY);
}

function cancelAlbumPress(gesture = albumGesture) {
  if (!gesture) return;
  clearAlbumPress(gesture);
  if (gesture.drag) return finishAlbumDrag(gesture, false);
  if (albumGesture === gesture) albumGesture = null;
}

function cleanupAlbumDrag(gesture) {
  stopAlbumEdgeScroll();
  gesture.scrollDirection = 0;
  if (albumSettling === gesture) albumSettling = null;
  clearTimeout(gesture.holdTimer);
  gesture.ghost?.remove();
  document.body.classList.remove("album-sorting");
  $("#content").classList.remove("album-sorting");
  if (gesture.cardLayout) {
    for (const animation of gesture.cardLayout.animations) animation.cancel();
    for (const [el, order] of gesture.cardLayout.original) el.style.order = order;
  } else for (const el of gesture.elements?.values() || []) {
    el.classList.remove("is-sort-shifting");
    el.style.transform = "";
  }
  gesture.sourceEl?.classList.remove("is-holding", "is-drag-source");
  gesture.sourceEl?.removeAttribute("aria-grabbed");
}

/* 松手时鼠标通常还停在刚放下的相簿上，因此继续保持悬浮状态。
   每次重绘都重新套用，等鼠标真正离开后才解除。 */
function applySettledAlbumHover() {
  if (settledHoverAlbumId == null) return;
  const id = Number(settledHoverAlbumId);
  document.querySelector(albumItemSelector(settledHoverKind, id))
    ?.classList.add("settle-hover");
}

function releaseSettledAlbumHover() {
  if (settledHoverAlbumId == null) return;
  const id = Number(settledHoverAlbumId);
  document
    .querySelector(`#content .album-card[data-album="${id}"]`)
    ?.classList.remove("settle-hover");
  document
    .querySelector(`#sidebarList .nav-item[data-id="${id}"]`)
    ?.classList.remove("settle-hover");
  settledHoverAlbumId = null;
}

function settleHoverAfterAlbumDrag(gesture, keepHover) {
  if (!keepHover) {
    releaseSettledAlbumHover();
    return;
  }
  settledHoverKind = gesture.kind;
  settledHoverAlbumId = Number(gesture.sourceId);
  applySettledAlbumHover();
}

document.addEventListener(
  "pointermove",
  (event) => {
    if (settledHoverAlbumId == null) return;
    const id = Number(settledHoverAlbumId);
    const targets = [
      document.querySelector(`#content .album-card[data-album="${id}"]`),
      document.querySelector(`#sidebarList .nav-item[data-id="${id}"]`),
    ].filter(Boolean);
    if (!targets.length) return;
    const inside = targets.some((el) => {
      const rect = el.getBoundingClientRect();
      return (
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom
      );
    });
    if (!inside) releaseSettledAlbumHover();
  },
  true,
);

// 保留已加载的封面和展开的子树。拖动侧已经预览了新顺序，另一侧补上位移动画。
function commitAlbumLayout(kind, gesture, order) {
  const source = document.querySelector(albumItemSelector(kind, gesture.sourceId));
  if (!source) return;
  const parent = source.parentElement;
  const rows = new Map();
  for (const el of parent.children) {
    const id = kind === "card" ? el.dataset.album : el.dataset.id;
    if (id) rows.set(Number(id), el);
  }
  const visible = order.filter(id => rows.has(id));
  if (visible.length < 2) return;
  const group = el => kind === "nav" &&
    el.nextElementSibling?.dataset.childrenOf === el.dataset.id
    ? el.nextElementSibling : null;
  const before = new Map();
  if (kind !== gesture.kind && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    for (const id of visible) {
      const row = rows.get(id);
      before.set(row, row.getBoundingClientRect());
      const children = group(row);
      if (children) before.set(children, children.getBoundingClientRect());
    }
  }
  const index = visible.indexOf(gesture.sourceId);
  const prev = rows.get(visible[index - 1]);
  const anchor = prev ? (group(prev) || prev).nextSibling : rows.get(visible[1]);
  if (anchor === source) return;
  const children = group(source);
  parent.insertBefore(source, anchor);
  if (children) parent.insertBefore(children, anchor);
  for (const [el, from] of before) {
    const to = el.getBoundingClientRect();
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    const frames = [
      { translate: `${dx}px ${dy}px` },
      { translate: "0px 0px" },
    ];
    // 主卡片跨过让位的邻居时保持在最上层，动画结束自动恢复层级。
    if (el === source) {
      for (const frame of frames) {
        frame.zIndex = "10";
        if (kind === "nav") frame.backgroundColor = "var(--sidebar-bg)";
      }
    }
    el.animate(frames, {
      duration: 260,
      easing: "cubic-bezier(0.22, 0.72, 0.24, 1)",
    });
  }
}

function applyAlbumOrder(gesture, order) {
  const previous = gesture.siblings.map((album) => ({
    id: album.id,
    sortOrder: album.sortOrder,
  }));
  const seq = ++albumOrderSaveSeq;
  order.forEach((id, index) => {
    const album = albumById(id);
    if (album) album.sortOrder = index;
  });
  commitAlbumLayout("nav", gesture, order);
  commitAlbumLayout("card", gesture, order);
  api("/api/albums/order", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids: order }),
  })
    .then((data) => {
      if (seq !== albumOrderSaveSeq || !data.state) return;
      // 排序已在两侧就地完成，避免轮询再次刷新同一版本。
      applyState(data.state);
      lastRev = state.revision;
    })
    .catch((err) => {
      if (seq !== albumOrderSaveSeq) return;
      for (const item of previous) {
        const album = albumById(item.id);
        if (album) album.sortOrder = item.sortOrder;
      }
      render();
      alert(uiText(`相簿顺序没能保存：${err.message}`));
    });
}

function finishAlbumDrag(gesture = albumGesture, commit = true) {
  if (!gesture || !gesture.drag) return;
  if (albumGesture === gesture) albumGesture = null;
  stopAlbumEdgeScroll();
  gesture.scrollDirection = 0;
  albumSettling = gesture;
  albumClickGuardUntil = performance.now() + 500;
  /* 从这里开始，重绘后的相簿直接以悬浮状态接管，避免落位后再放大一次。 */
  settledHoverKind = gesture.kind;
  settledHoverAlbumId = Number(gesture.sourceId);
  clearAlbumPress(gesture);

  const order = commit ? gesture.order : gesture.originalOrder;
  const targetSlotId =
    gesture.slotIds[commit ? gesture.targetIndex : gesture.sourceIndex];
  const targetRect =
    gesture.baseRects.get(targetSlotId) ||
    gesture.sourceEl.getBoundingClientRect();
  const pointerPadding = 1;
  const keepSettledHover =
    gesture.lastX >= targetRect.left - pointerPadding &&
    gesture.lastX <= targetRect.right + pointerPadding &&
    gesture.lastY >= targetRect.top - pointerPadding &&
    gesture.lastY <= targetRect.bottom + pointerPadding;
  const ghostRect = gesture.ghost.getBoundingClientRect();
  /* 放大后的卡片左上角会向外扩。如果拿左上角去对目标槽位，原地松手也会
     被拉回去一小段。对齐两张卡片的中心，原地长按就只会缩回，不会位移。 */
  const dx =
    targetRect.left +
    targetRect.width / 2 -
    (ghostRect.left + ghostRect.width / 2);
  const dy =
    targetRect.top +
    targetRect.height / 2 -
    (ghostRect.top + ghostRect.height / 2);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const settle = () => {
    cleanupAlbumDrag(gesture);
    if (commit && order.join(",") !== gesture.originalOrder.join(",")) {
      applyAlbumOrder(gesture, order);
    }
    settleHoverAfterAlbumDrag(gesture, keepSettledHover);
  };

  if (reduced) return settle();
  const rootStyle = getComputedStyle(document.documentElement);
  const hoverCoverScale =
    parseFloat(rootStyle.getPropertyValue("--hover-zoom-cover")) || 1.02;
  const hoverNavScale =
    parseFloat(rootStyle.getPropertyValue("--hover-zoom-nav-row")) || 1.01;
  const hoverScale =
    keepSettledHover && gesture.kind !== "card" ? hoverNavScale : 1;
  const anim = gesture.ghost.animate(
    [
      { transform: `translate3d(0, 0, 0) scale(${gesture.ghostScale})` },
      { transform: `translate3d(${dx}px, ${dy}px, 0) scale(${hoverScale})` },
    ],
    {
      duration: ALBUM_SETTLE_MS,
      easing: "cubic-bezier(0.2, 0.82, 0.22, 1)",
      fill: "forwards",
    },
  );
  const cover =
    keepSettledHover && gesture.kind === "card"
      ? gesture.ghost.querySelector(".cover")
      : null;
  const coverAnim = cover?.animate(
    [{ transform: "scale(1)" }, { transform: `scale(${hoverCoverScale})` }],
    {
      duration: ALBUM_SETTLE_MS,
      easing: "cubic-bezier(0.2, 0.82, 0.22, 1)",
      fill: "forwards",
    },
  );
  let done = false;
  const once = () => {
    if (done) return;
    done = true;
    settle();
  };
  Promise.all(
    [anim, coverAnim]
      .filter(Boolean)
      .map((motion) => motion.finished.catch(() => {})),
  ).then(once);
}

function updateAlbumDrag(gesture, event) {
  gesture.lastX = event.clientX;
  gesture.lastY = event.clientY;
  moveAlbumGhost(gesture, event.clientX, event.clientY);
  setAlbumEdgeScroll(gesture, event.clientX, event.clientY);
  updateAlbumTarget(gesture);
}

function updateAlbumTarget(gesture) {
  // 网格按指针命中原始槽位，避免抓取偏移、抖动和边缘限位影响让位。
  // 侧栏仍按浮动行的中心排序。
  const x = gesture.lastX;
  let y = gesture.lastY;
  if (gesture.kind === "nav") {
    const rect = gesture.ghost.getBoundingClientRect();
    y = rect.top + rect.height / 2;
  }
  const target = albumTargetIndex(gesture, x, y);
  if (target === gesture.targetIndex) return;
  gesture.targetIndex = target;
  gesture.order = albumOrderForTarget(gesture, target);
  setSortTransforms(gesture);
}

function startAlbumPress(event) {
  if (albumGesture || albumSettling || !event.isPrimary) return;
  if (event.pointerType === "mouse" && event.button !== 0) return;
  const sidebarRow = event.target.closest("#sidebarList .nav-item[data-id]");
  const control = event.target.closest("button, input, textarea, select");
  const draggableChevron =
    control?.matches(".nav-chevron") &&
    sidebarRow &&
    sidebarRow.dataset.id !== "all" &&
    control.closest(".nav-item") === sidebarRow;
  if (control && !draggableChevron) return;

  let sourceEl = null;
  let kind = "";
  let album = null;
  const card = event.target.closest("#content .album-card[data-album]");
  if (card && !state.select) {
    sourceEl = card;
    kind = "card";
    album = albumById(card.dataset.album);
  } else {
    if (sidebarRow && sidebarRow.dataset.id !== "all") {
      sourceEl = sidebarRow;
      kind = "nav";
      album = albumById(sidebarRow.dataset.id);
    }
  }
  if (!album) return;
  /* 「未归档」是根文件夹直属内容的固定入口，不参与拖动排序。 */
  if (album.isRoot) return;

  const siblings = albumSiblings(album);
  if (siblings.length < 2) return;
  const gesture = {
    kind,
    sourceEl,
    sourceId: album.id,
    siblings,
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    lastX: event.clientX,
    lastY: event.clientY,
    drag: false,
    /* 编辑模式里卡片已经在抖，等于已经“抬起来”了：不用再等长按，
       指针一移动就直接进入拖拽。 */
    directDrag: state.edit && kind === "card",
    holdTimer: null,
  };
  albumGesture = gesture;
  if (gesture.directDrag) return;
  gesture.holdTimer = setTimeout(
    () => {
      if (albumGesture !== gesture) return;
      gesture.holdTimer = setTimeout(() => beginAlbumDrag(gesture), 90);
      sourceEl.classList.add("is-holding");
    },
    Math.max(0, ALBUM_HOLD_MS - 90),
  );
}

document.addEventListener("pointerdown", startAlbumPress, true);

document.addEventListener(
  "pointermove",
  (event) => {
    const gesture = albumGesture;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (event.pointerType === "mouse" && (event.buttons & 1) === 0) {
      finishAlbumDrag(gesture, false);
      return;
    }
    if (!gesture.drag) {
      const moved =
        Math.hypot(
          event.clientX - gesture.startX,
          event.clientY - gesture.startY,
        ) > ALBUM_HOLD_MOVE_PX;
      if (!moved) return;
      if (!gesture.directDrag) return cancelAlbumPress(gesture);
      event.preventDefault();
      beginAlbumDrag(gesture);
      if (gesture.drag) updateAlbumDrag(gesture, event);
      return;
    }
    event.preventDefault();
    updateAlbumDrag(gesture, event);
  },
  { passive: false },
);

document.addEventListener("pointerup", (event) => {
  const gesture = albumGesture;
  if (!gesture || gesture.pointerId !== event.pointerId) return;
  if (gesture.drag) finishAlbumDrag(gesture, true);
  else cancelAlbumPress(gesture);
});

document.addEventListener("pointercancel", (event) => {
  const gesture = albumGesture;
  if (!gesture || gesture.pointerId !== event.pointerId) return;
  if (gesture.drag) finishAlbumDrag(gesture, false);
  else cancelAlbumPress(gesture);
});

document.addEventListener("lostpointercapture", (event) => {
  const gesture = albumGesture;
  if (!gesture || !gesture.drag || gesture.pointerId !== event.pointerId)
    return;
  finishAlbumDrag(gesture, true);
});

window.addEventListener("blur", () => {
  if (albumGesture?.drag) finishAlbumDrag(albumGesture, false);
  else if (albumGesture) cancelAlbumPress(albumGesture);
});

/* 相簿栏除了滚轮，也可以像抓一张长纸一样按住左键上下拖动。
   短距离仍交给点击；长按则继续由上面的相簿排序手势接管。 */
function stopSidebarDragScrollInertia() {
  if (sidebarDragScrollFrame) cancelAnimationFrame(sidebarDragScrollFrame);
  sidebarDragScrollFrame = 0;
  sidebarDragScrollInertia = null;
  $("#sidebarList").classList.remove("is-drag-scrolling");
}

function stepSidebarDragScrollInertia(timestamp) {
  sidebarDragScrollFrame = 0;
  const inertia = sidebarDragScrollInertia;
  const list = $("#sidebarList");
  if (!inertia || !list) return;

  const elapsed = Math.max(0, timestamp - inertia.startedAt);
  const remaining =
    -inertia.amplitude * Math.exp(-elapsed / PHOTO_WALL_INERTIA.timeConstant);
  const requested =
    inertia.originScroll + (inertia.amplitude + remaining) * inertia.direction;
  list.scrollTop = requested;
  const actual = list.scrollTop;

  if (
    Math.abs(actual - requested) > 0.5 ||
    Math.abs(remaining) <= PHOTO_WALL_INERTIA.restDelta
  ) {
    sidebarDragScrollInertia = null;
    list.classList.remove("is-drag-scrolling");
    return;
  }
  sidebarDragScrollFrame = requestAnimationFrame(stepSidebarDragScrollInertia);
}

function startSidebarDragScrollInertia(velocityY) {
  const speed = Math.abs(velocityY);
  if (speed < PHOTO_WALL_INERTIA.minSpeed) return;
  stopSidebarDragScrollInertia();
  const list = $("#sidebarList");
  if (!list) return;

  sidebarDragScrollInertia = {
    originScroll: list.scrollTop,
    amplitude:
      Math.min(speed, PHOTO_WALL_INERTIA.maxSpeed) * PHOTO_WALL_INERTIA.power,
    direction: Math.sign(velocityY),
    startedAt: performance.now(),
  };
  list.classList.add("is-drag-scrolling");
  sidebarDragScrollFrame = requestAnimationFrame(stepSidebarDragScrollInertia);
}

function cancelSidebarDragScroll() {
  stopSidebarDragScrollInertia();
  if (!sidebarDragScroll) return;
  const drag = sidebarDragScroll;
  sidebarDragScroll = null;
  drag.list.classList.remove("is-drag-scrolling");
  try {
    drag.list.releasePointerCapture(drag.pointerId);
  } catch {}
}

function beginSidebarDragScroll(event) {
  if (
    !event.isPrimary ||
    event.pointerType !== "mouse" ||
    event.button !== 0 ||
    albumSettling ||
    event.target.closest("button, a, input, textarea, select")
  )
    return;
  const list = event.currentTarget;
  if (!list || list.scrollHeight <= list.clientHeight + 1) return;

  stopSidebarDragScrollInertia();
  sidebarDragScroll = {
    pointerId: event.pointerId,
    list,
    startX: event.clientX,
    startY: event.clientY,
    lastY: event.clientY,
    lastTime: event.timeStamp,
    originScroll: list.scrollTop,
    velocityY: 0,
    moved: false,
  };
}

function moveSidebarDragScroll(event) {
  const drag = sidebarDragScroll;
  if (!drag || drag.pointerId !== event.pointerId) return;
  if ((event.buttons & 1) === 0) {
    finishSidebarDragScroll(event, false);
    return;
  }

  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  if (!drag.moved) {
    /* 长按后已经进入排序时，拖动的是相簿本身，不再滚动列表。 */
    if (albumGesture?.pointerId === event.pointerId && albumGesture.drag) {
      sidebarDragScroll = null;
      return;
    }
    if (
      Math.abs(dy) <= SIDEBAR_DRAG_SCROLL_THRESHOLD_PX ||
      Math.abs(dy) < Math.abs(dx)
    )
      return;

    /* 快速上下拖动会在长按计时结束前接管；相簿排序仍由真正长按触发。 */
    if (albumGesture?.pointerId === event.pointerId) {
      cancelAlbumPress(albumGesture);
    }
    drag.moved = true;
    drag.list.classList.add("is-drag-scrolling");
    try {
      drag.list.setPointerCapture(event.pointerId);
    } catch {}
  }

  event.preventDefault();
  const before = drag.list.scrollTop;
  drag.list.scrollTop = drag.originScroll - dy;
  const actual = drag.list.scrollTop;
  const elapsed = event.timeStamp - drag.lastTime;
  if (elapsed > 0) {
    drag.velocityY =
      Math.abs(actual - before) > 0.5
        ? (-(event.clientY - drag.lastY) / elapsed) * 1000
        : 0;
  }
  drag.lastY = event.clientY;
  drag.lastTime = event.timeStamp;
}

function finishSidebarDragScroll(event, coast = true) {
  const drag = sidebarDragScroll;
  if (!drag || (event?.pointerId != null && event.pointerId !== drag.pointerId))
    return;
  sidebarDragScroll = null;
  drag.list.classList.remove("is-drag-scrolling");
  try {
    drag.list.releasePointerCapture(drag.pointerId);
  } catch {}
  if (!drag.moved) return;

  sidebarDragScrollClickGuardUntil = performance.now() + 280;
  const stale = event
    ? event.timeStamp - drag.lastTime > PHOTO_WALL_INERTIA.staleReleaseMs
    : false;
  if (
    coast &&
    !stale &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    startSidebarDragScrollInertia(drag.velocityY);
  }
}

$("#sidebarList").addEventListener("pointerdown", beginSidebarDragScroll);
$("#sidebarList").addEventListener("pointermove", moveSidebarDragScroll, {
  passive: false,
});
$("#sidebarList").addEventListener("pointerup", (event) =>
  finishSidebarDragScroll(event, true),
);
$("#sidebarList").addEventListener("pointercancel", (event) =>
  finishSidebarDragScroll(event, false),
);
$("#sidebarList").addEventListener("lostpointercapture", (event) => {
  finishSidebarDragScroll(event, false);
});
$("#sidebarList").addEventListener("wheel", stopSidebarDragScrollInertia, {
  passive: true,
});
window.addEventListener("blur", cancelSidebarDragScroll);
$("#sidebarList").addEventListener("scroll", scheduleTrashCardOverlapCheck, {
  passive: true,
});
window.addEventListener("resize", scheduleTrashCardOverlapCheck);

function syncSidebarHoverYield(hoveredRow) {
  const list = $("#sidebarList");
  const rows = [...list.querySelectorAll(".nav-item[data-id]")];
  const active = rows.find((row) => row.classList.contains("is-active"));

  for (const row of rows) row.classList.remove("is-hover-yielding");
  if (!active || !hoveredRow || hoveredRow === active) return;

  const activeIndex = rows.indexOf(active);
  const hoveredIndex = rows.indexOf(hoveredRow);
  if (Math.abs(activeIndex - hoveredIndex) === 1) {
    active.classList.add("is-hover-yielding");
  }
}

$("#sidebarList").addEventListener("pointerover", (e) => {
  syncSidebarHoverYield(e.target.closest(".nav-item[data-id]"));
});
$("#sidebarList").addEventListener("pointerleave", (event) => {
  syncSidebarHoverYield(null);
  /* 悬浮记忆只用于指针移向收起按钮后播放侧栏退场；
     移到项目区或其他区域时应立刻清除，避免旧行跨页面残留阴影。 */
  const goingToRailButton =
    event.relatedTarget instanceof Element &&
    Boolean(event.relatedTarget.closest("#sidebarRailBtn"));
  if (!goingToRailButton) {
    railRememberedHoverId = null;
    applySidebarRailHoverMemory();
  }
});

function isCurrentSidebarDestination(id) {
  return state.activeId != null && String(state.activeId) === String(id);
}

$("#sidebarList").addEventListener("focusin", (event) => {
  const item = event.target.closest?.(SIDEBAR_TREE_ITEM_SELECTOR);
  if (item) setSidebarRovingItem(item);
});

$("#sidebarList").addEventListener("click", (e) => {
  const now = performance.now();
  if (now < albumClickGuardUntil || now < sidebarDragScrollClickGuardUntil)
    return;
  const treeItem = e.target.closest(SIDEBAR_TREE_ITEM_SELECTOR);
  if (treeItem) {
    setSidebarRovingItem(treeItem);
    if (e.detail !== 0) treeItem.blur();
  }
  if (e.target.closest("[data-library-toggle]")) {
    return toggleLibraryPicker();
  }
  if (
    state.libraryPickerOpen &&
    e.target.closest('.nav-item[data-id="library"]')
  ) {
    return toggleLibraryPicker();
  }
  if (e.target.closest("[data-sidebar-library-import]")) {
    if (menuOpen) closeMenu({ duration: 120 });
    return void pickFolder();
  }
  const rootChoice = e.target.closest("[data-sidebar-root-choice]");
  if (rootChoice) {
    if (rootChoice.getAttribute("aria-disabled") === "true") {
      return toast("这个根目录暂时无法访问");
    }
    const rootId = Number(rootChoice.dataset.sidebarRootChoice);
    if (menuOpen) closeMenu({ duration: 120 });
    const libraryRow = $('#sidebarList .nav-item[data-id="library"]');
    if (libraryRow) setSidebarRovingItem(libraryRow);
    const pointerNavigation = e.detail !== 0;
    const libraryClosing =
      pointerNavigation && state.libraryPickerOpen
        ? toggleLibraryPicker()
        : Promise.resolve(false);
    if (rootId === Number(state.activeRootId)) return;
    if (pendingRootSwitchId === rootId) return;
    pendingRootSwitchId = rootId;
    const performSwitch = () => {
      if (pendingRootSwitchId !== rootId) return false;
      const switching = switchRoot(rootId);
      void switching
        .catch(() => {})
        .finally(() => {
          if (pendingRootSwitchId === rootId) pendingRootSwitchId = null;
        });
      return switching;
    };
    const sidebarClosing =
      sidebarHoverPeekOpen && pointerNavigation
        ? dismissSidebarHoverPeekBeforeNavigation()
        : Promise.resolve();
    return void Promise.all([libraryClosing, sidebarClosing]).then(
      performSwitch,
    );
  }
  if (e.target.closest("[data-all-toggle]")) {
    return toggleAllAlbums();
  }
  const toggle = e.target.closest("[data-toggle]");
  if (toggle) {
    return toggleSidebarGroup(Number(toggle.dataset.toggle));
  }
  const row = e.target.closest(".nav-item");
  if (row) {
    /* 指针在悬停浮层里选中目标后立即收回；键盘用户继续留在列表里，
       这样切换相簿后还能用方向键继续浏览。箭头展开分支已在上方独立返回，
       因此展开 / 收起子相簿不会触发退场。 */
    const pointerClosing = sidebarHoverPeekOpen && e.detail !== 0;
    const closingForNavigation = pointerClosing
      ? dismissSidebarHoverPeekBeforeNavigation()
      : null;
    /* 当前视图已经完整打开时，重复点同一入口不应重新读取、清空筛选或
       播放相簿切换动画。程序内部需要刷新时仍直接调用 select()。 */
    const destination = row.dataset.id;
    if (
      isCurrentSidebarDestination(destination) ||
      pendingSidebarDestination === destination
    ) {
      return;
    }
    /* 菜单开着时，侧栏相簿行仍是一步完成的导航出口：
       先收起整个菜单（包括展开中的筛选 / 类型 / 排序），再切换相簿。 */
    if (menuOpen) closeMenu();
    const performNavigation = () => {
      if (pendingSidebarDestination === destination) return;
      pendingSidebarDestination = destination;
      const navigation = select(destination);
      void navigation
        .catch(() => {})
        .finally(() => {
          if (pendingSidebarDestination === destination) {
            pendingSidebarDestination = null;
          }
        });
    };
    if (pointerClosing && !/^\d+$/.test(destination)) {
      return void closingForNavigation.then(performNavigation);
    }
    return void performNavigation();
  }
});

function collapseLibraryPickerFromOutsideClick(event) {
  if (!state.libraryPickerOpen) return;
  if (!(event.target instanceof Element)) return;
  if (
    event.target.closest('.nav-item[data-id="library"], .nav-library-picker')
  ) {
    return;
  }
  /* 捕获阶段先启动与箭头相同的收起动画，再让原点击继续；
     若等点击处理结束后再收，后续重绘可能直接替换掉动画节点。 */
  void toggleLibraryPicker();
}
document.addEventListener("click", collapseLibraryPickerFromOutsideClick, true);

/* 图库管理入口已经移入展开列表；右键路径仍打开移除确认。 */
$("#sidebarList").addEventListener("contextmenu", (event) => {
  const rootChoice = event.target.closest("[data-sidebar-root-choice]");
  if (rootChoice) {
    event.preventDefault();
    if (menuOpen) closeMenu({ duration: 120 });
    void removeRoot(Number(rootChoice.dataset.sidebarRootChoice));
    return;
  }
  const libraryRow = event.target.closest(
    '#sidebarList .nav-item[data-id="library"]',
  );
  if (!libraryRow) return;
  event.preventDefault();
  if (menuOpen) closeMenu({ duration: 120 });
  toggleLibraryPicker();
});

function goBack() {
  if (isAlbumMapView()) {
    closeAlbumMap();
    return;
  }
  if (state.photoWall) {
    setPhotoWall(false);
    return;
  }
  if (state.activeId === "locations") {
    if (state.locationSubview !== "map") return returnToLocationsMap();
    return select("all");
  }
  if (state.activeId === "photoWall") {
    /* 从单相簿返回资料库时走与侧栏「照片墙」入口相同的导航：
       重新读取叶子相簿，并经过相同的旧行退场、首屏错峰载入。
       这样不会用一次同步重绘跳过资料库的载入节奏。 */
    if (
      state.photoWallAlbumId ||
      state.masonryWallAlbumId ||
      state.filmrollWallAlbumId ||
      state.mosaicWallAlbumId
    ) {
      void select("photoWall");
    } else select("library");
    return;
  }
  /* 「最近删除」也在顶栏有「‹ 所有相簿」，点了回所有相簿 */
  const album =
    state.activeId === "all" || state.activeId === "trash"
      ? null
      : albumById(state.activeId);
  if (!album) return select("all");
  select(album.parentId ? String(album.parentId) : "all");
}

/* Esc 不离开浏览根层；目标若是「所有相簿」，保持当前位置。
   真正的返回按钮和 Alt+← 仍可按各自原有规则返回。 */
function escapeWouldReturnToAllAlbums() {
  if (isAlbumMapView() || state.photoWall) return false;
  if (state.activeId === "locations") return state.locationSubview === "map";
  if (state.activeId === "photoWall") return false;
  if (state.activeId === "trash") return true;
  if (state.activeId === "all" || state.activeId === "library") return true;
  const album = albumById(state.activeId);
  return !album || !album.parentId;
}

$("#backBtn").addEventListener("click", () => {
  if (state.copyTarget) backCopyTargetLevel();
  else goBack();
});

$("#libraryTimelineModes").addEventListener("click", (event) => {
  const button = event.target.closest("[data-library-timeline-mode]");
  if (!button) return;
  setLibraryTimelineMode(button.dataset.libraryTimelineMode);
});

$("#locationBackBtn").addEventListener("click", () => {
  returnToLocationsMap();
});

/* 左下角那颗「最近删除」 */
$("#trashNavBtn").addEventListener("click", (event) => {
  if ($("#trashNavBtn").getAttribute("aria-disabled") === "true") return;
  const pointerClosing = sidebarHoverPeekOpen && event.detail !== 0;
  const closingForNavigation = pointerClosing
    ? dismissSidebarHoverPeekBeforeNavigation()
    : null;
  if (isCurrentSidebarDestination("trash")) return;
  if (menuOpen) closeMenu();
  if (pointerClosing) {
    return void closingForNavigation.then(() => select("trash"));
  }
  select("trash");
});

