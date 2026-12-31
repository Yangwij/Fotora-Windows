const GALLERY_WHEEL_GESTURE_IDLE_MS = 90;
/* 触控板捏合会发来一串很小的 ctrl+wheel 增量，鼠标滚轮则是一格较大的增量。
   手势期间都只累计视觉缩放；停下后才提交到最近的一档。 */
const galleryWheelIsPinch = (event) =>
  event.deltaMode === 0 &&
  Math.abs(event.deltaY) < ALBUM_WHEEL_SMOOTHING.minNotchPx;
const GALLERY_ZOOM_MS = 190;
const GALLERY_ZOOM_REDUCED_MS = 90;
/* 浏览界面只使用网格缩略图。标准档及以上的细节层固定为 400px，
   查看器和编辑器才加载真正的大图。 */
const GALLERY_DETAIL_MIN = GALLERY_STANDARD_ZOOM;
let galleryImageWindowObserver = null;
let galleryImageWindowRoot = null;
let galleryImageWindowMargin = "";
let galleryImageWindowObserved = new WeakSet();
let galleryLabelRefreshTimer = 0;
let galleryLabelRefreshUsesIdle = false;

function resetGalleryZoomForViewChange() {
  state.photoZoom = GALLERY_STANDARD_ZOOM;
  galleryZoomTarget = GALLERY_STANDARD_ZOOM;
  galleryZoomPending = 0;
  galleryZoomFocusPoint = null;
  galleryWheelPreviewLog = 0;
  galleryWheelPreviewBaseLevel = GALLERY_STANDARD_ZOOM;
  galleryWheelPreviewFocus = null;
  clearTimeout(galleryWheelSettleTimer);
  clearTimeout(galleryWheelCommitTimer);
  clearTimeout(galleryWheelMouseUnlockTimer);
  galleryWheelSettleTimer = 0;
  galleryWheelCommitTimer = 0;
  galleryWheelMouseUnlockTimer = 0;
  galleryWheelMouseLocked = false;
  galleryWheelMouseDirection = 0;
  galleryWheelMouseLastAt = 0;
  cancelGalleryLabelRefresh();
  clearGalleryWheelZoomPreview();
  cancelGalleryZoomMotion();
  syncGalleryGridInteractionState();
}

function galleryImageWindowMarginForZoom(level = state.photoZoom) {
  if (level <= 2) return "180px 0px";
  if (level === 3) return "260px 0px";
  return "420px 0px";
}

function scheduleGalleryLabelRefresh() {
  if (galleryLabelRefreshTimer) return;
  const refresh = () => {
    galleryLabelRefreshTimer = 0;
    syncGalleryGridInteractionState({ refreshLabels: true });
  };
  if (typeof requestIdleCallback === "function") {
    galleryLabelRefreshUsesIdle = true;
    galleryLabelRefreshTimer = requestIdleCallback(refresh, { timeout: 300 });
  } else {
    galleryLabelRefreshUsesIdle = false;
    galleryLabelRefreshTimer = setTimeout(refresh, 200);
  }
}

function cancelGalleryLabelRefresh() {
  if (!galleryLabelRefreshTimer) return;
  if (galleryLabelRefreshUsesIdle && typeof cancelIdleCallback === "function") {
    cancelIdleCallback(galleryLabelRefreshTimer);
  } else {
    clearTimeout(galleryLabelRefreshTimer);
  }
  galleryLabelRefreshTimer = 0;
  galleryLabelRefreshUsesIdle = false;
}

function galleryTileThumbSrc(tile) {
  const item = state.items[Number(tile?.dataset.index)];
  if (!item) return "";
  return itemThumbUrl(item, galleryThumbSizeForZoom(), "inside");
}

function restoreGalleryImageQuality(grid, level = state.photoZoom) {
  if (!grid) return;
  const targetSize = String(galleryThumbSizeForZoom());
  for (const tile of grid.querySelectorAll(".tile[data-index]")) {
    const item = state.items[Number(tile.dataset.index)];
    const desiredDetail = galleryQualitySrc(item, level);
    tile.querySelectorAll(".gallery-full-overlay").forEach((overlay) => {
      if (
        !desiredDetail ||
        overlay.dataset.galleryQualitySrc !== desiredDetail
      ) {
        overlay.remove();
      }
    });
    const img = tile.querySelector(
      ".crop > img:not(.gallery-full-overlay):not(.gallery-thumb-l0)",
    );
    if (!img) continue;
    delete img.dataset.thumbSrc;
    delete img.dataset.galleryQualitySrc;
    img.dataset.galleryThumbSize = targetSize;
    /* 只记录新档位所需尺寸，不在这里逐个改 src。换档动画期间继续使用
       已解码的旧资源；动画结束后再由可见区扫描按需升级或降级。 */
    img.loading = "lazy";
  }
}

function loadGalleryWindowImage(tile) {
  if (!tile?.isConnected) return;
  const img = tile.querySelector(".crop > img");
  const src = galleryTileThumbSrc(tile);
  if (!img || !src) return;
  /* 最小三档一屏格子很多。滚动期间只让已经显示的网格图和 L0 参与合成，
     新进入窗口的格子等滚动停稳后再取网格图，避免解码和滚动抢帧。 */
  if (
    state.photoZoom < GALLERY_STANDARD_ZOOM &&
    document.documentElement.classList.contains("gallery-is-scrolling") &&
    img.getAttribute("src") !== src
  ) {
    return;
  }
  delete img.dataset.galleryWindowUnloaded;
  img.dataset.galleryThumbSize = String(galleryThumbSizeForZoom());
  img.loading = "eager";
  img.fetchPriority = "high";
  if (img.getAttribute("src") !== src) {
    img.dataset.galleryThumbRetrySource = src;
    img.dataset.galleryThumbRetryAttempt = "0";
    tile.classList.remove("failed", "failed-video", "is-thumb-retrying");
    tile.classList.remove("is-load-failed");
    tile.querySelector(".tile-retry")?.remove();
    /* 换图了：新地址自己上过屏就继续免动画，没上过屏就把免动画标记摘掉，
       让骨架正常顶住这段真正的加载。 */
    tile.classList.toggle("is-thumb-warm", thumbWasPainted(src));
    img.src = src;
  }
  /* 缓存缩略图可能已经 complete，onload 不会再触发；主动补一次就绪同步，
     否则骨架灰底会盖住已解码的画面（快速滚到图库底部时尤其明显）。 */
  if (img.complete && img.naturalWidth > 0) syncTileAspect(img);
}

function resetGalleryImageWindow() {
  galleryImageWindowObserver?.disconnect();
  galleryImageWindowObserver = null;
  galleryImageWindowRoot = null;
  galleryImageWindowMargin = "";
  galleryImageWindowObserved = new WeakSet();
}

/* 48px 单元的图集解码后约 384×384×4 = 576KB。128 页覆盖约 8,000 张，
    仍控制在约 72MB；页面按跨视图 LRU 收口，切相簿再回来不用重新解码。 */
const GALLERY_ATLAS_CACHE_LIMIT = 128;
const galleryAtlasPages = new Map();
const galleryAtlasWarmQueued = new Set();
const galleryAtlasWarmQueue = [];
let galleryAtlasViewKey = "";
let galleryAtlasWarmViewKey = "";
let galleryAtlasWarmTimer = 0;
let galleryAtlasWarmActive = 0;

const galleryAtlasPageCacheKey = (viewKey, page) => `${viewKey}\0${page}`;

function galleryAtlasKeyFor(items = state.items) {
  if (!items.length) return "";
  /* 当前已渲染内容的索引已经算过整库签名，直接复用。以前每个新格子都会
     再扫一遍全库，最小档一次补齐数千格时会变成平方级开销。 */
  const viewKey =
    items === state.items && renderedContentView?.baseKey
      ? renderedContentView.baseKey
      : ordinaryContentView()?.baseKey || "";
  return [
    activeRootCacheKey(),
    state.activeId,
    lastRev,
    viewKey,
    items.length,
    items[0]?.id ?? "",
    items[items.length - 1]?.id ?? "",
  ].join(":");
}

function clearGalleryAtlasWarmQueue() {
  galleryAtlasWarmViewKey = "";
  galleryAtlasWarmQueue.length = 0;
  galleryAtlasWarmQueued.clear();
  if (galleryAtlasWarmTimer) window.clearTimeout(galleryAtlasWarmTimer);
  galleryAtlasWarmTimer = 0;
}

function trimGalleryAtlasPages() {
  while (galleryAtlasPages.size > GALLERY_ATLAS_CACHE_LIMIT) {
    const [page, entry] = galleryAtlasPages.entries().next().value;
    galleryAtlasPages.delete(page);
    entry.image?.removeAttribute("src");
  }
}

function galleryAtlasPageItems(page, items = state.items) {
  const start = page * GALLERY_ATLAS_PAGE_SIZE;
  return items.slice(start, start + GALLERY_ATLAS_PAGE_SIZE);
}

function galleryAtlasPageUrl(
  page,
  items = state.items,
  { background = false } = {},
) {
  const pageItems = galleryAtlasPageItems(page, items);
  if (!pageItems.length) return "";
  const ids = pageItems.map((item) => Number(item.id)).join(",");
  const version = galleryAtlasKeyFor(items);
  return (
    `/api/thumbs/atlas?ids=${encodeURIComponent(ids)}` +
    `&cell=${GALLERY_ATLAS_CELL_SIZE}&cols=${GALLERY_ATLAS_COLUMNS}` +
    `&format=${GALLERY_ATLAS_FORMAT_VERSION}` +
    `&v=${encodeURIComponent(version)}` +
    (background ? "&lane=background" : "")
  );
}

function applyGalleryAtlasPage(page, entry) {
  for (const layer of document.querySelectorAll(
    `.photo-grid .gallery-thumb-atlas[data-gallery-atlas-page="${page}"]`,
  )) {
    const tile = layer.closest(".tile");
    if (!tile) continue;
    layer.style.backgroundImage = `url(${JSON.stringify(entry.url)})`;
    tile.classList.add("has-thumb-atlas");
  }
}

function loadGalleryAtlasPage(
  page,
  items = state.items,
  { background = false } = {},
) {
  const key = galleryAtlasKeyFor(items);
  if (key !== galleryAtlasViewKey) {
    galleryAtlasViewKey = key;
  }
  const cacheKey = galleryAtlasPageCacheKey(key, page);
  const existing = galleryAtlasPages.get(cacheKey);
  if (existing && existing.status !== "error") return existing.promise;
  galleryAtlasPages.delete(cacheKey);
  existing?.image?.removeAttribute("src");
  const url = galleryAtlasPageUrl(page, items, { background });
  if (!url) return Promise.resolve(false);
  const image = new Image();
  image.decoding = "async";
  /* 后台图集只吃空闲带宽；若用户已经走到这页，单独的可见请求会把它提升。 */
  image.fetchPriority = background ? "low" : "high";
  const entry = {
    image,
    url,
    status: "loading",
    promise: null,
  };
  entry.promise = new Promise((resolve) => {
    let settled = false;
    const finish = (ready) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      image.onload = null;
      image.onerror = null;
      if (key !== galleryAtlasViewKey) {
        entry.status = "stale";
        galleryAtlasPages.delete(cacheKey);
        image.removeAttribute("src");
        resolve(false);
        return;
      }
      entry.status = ready ? "loaded" : "error";
      if (ready) {
        galleryAtlasPages.delete(cacheKey);
        galleryAtlasPages.set(cacheKey, entry);
        trimGalleryAtlasPages();
        applyGalleryAtlasPage(page, entry);
      } else {
        /* 失败页不留在缓存里。下次格子重建或视野回来时会重新请求，
           避免一次超时让这一整页永久退化成单张 L0。 */
        galleryAtlasPages.delete(cacheKey);
        image.removeAttribute("src");
      }
      resolve(ready);
    };
    image.onload = () => finish(image.naturalWidth > 0);
    image.onerror = () => finish(false);
    const timer = window.setTimeout(
      () => finish(false),
      GALLERY_ATLAS_TIMEOUT_MS,
    );
    image.src = url;
  });
  galleryAtlasPages.set(cacheKey, entry);
  return entry.promise;
}

function activateGalleryLowResFallback(tile) {
  if (!tile?.isConnected || tile.classList.contains("has-thumb-atlas")) {
    return;
  }
  const img = tile.querySelector("img.gallery-thumb-l0");
  const source = img?.dataset.galleryLowResSrc;
  if (!img || !source || img.getAttribute("src")) return;
  img.src = source;
}

function requestGalleryAtlasTile(tile) {
  if (!tile) return;
  const layer = tile.querySelector(".crop > .gallery-thumb-atlas");
  const page = Number(layer?.dataset.galleryAtlasPage);
  if (!Number.isInteger(page) || page < 0) return;
  const cacheKey = galleryAtlasPageCacheKey(galleryAtlasKeyFor(), page);
  const entry = galleryAtlasPages.get(cacheKey);
  if (entry?.status === "loaded") {
    layer.style.backgroundImage = entry.background ??= `url(${JSON.stringify(entry.url)})`;
    tile.classList.add("has-thumb-atlas");
    return;
  }
  // 加载完成时 applyGalleryAtlasPage 已整页更新，无需每格再注册一次回调。
  if (!entry) void loadGalleryAtlasPage(page);
  const pending = galleryAtlasPages.get(cacheKey);
  if (pending && state.photoZoom < GALLERY_STANDARD_ZOOM &&
      document.documentElement.classList.contains("gallery-is-scrolling")) {
    // 同页共用一次短暂等待。慢页仍走单张兜底，已滑出窗口的格子跳过。
    if (!pending.waitingTiles) {
      pending.waitingTiles = new Set();
      window.setTimeout(() => {
        for (const candidate of pending.waitingTiles) activateGalleryLowResFallback(candidate);
        pending.waitingTiles = null;
      }, 80);
    }
    pending.waitingTiles.add(tile);
  } else {
    activateGalleryLowResFallback(tile);
  }
}

async function preloadGalleryAtlasPagesForItems(items) {
  const source = state.items;
  const pageSet = new Set();
  const indexById = new Map(
    source.map((item, index) => [Number(item.id), index]),
  );
  for (const item of items || []) {
    const index = indexById.get(Number(item?.id));
    if (index == null) continue;
    pageSet.add(Math.floor(index / GALLERY_ATLAS_PAGE_SIZE));
  }
  if (!pageSet.size) return false;
  const results = await Promise.all(
    [...pageSet].map((page) => loadGalleryAtlasPage(page, source)),
  );
  return results.length > 0 && results.every(Boolean);
}

function galleryAtlasWarmWanted() {
  return Boolean(
    !document.hidden &&
    canZoomGallery() &&
    $("#viewer")?.hidden &&
    !state.busy &&
    !rootImportRunning() &&
    !galleryZoomBusy,
  );
}

function scheduleGalleryAtlasWarm(delay = GALLERY_ATLAS_WARM_DELAY_MS) {
  if (galleryAtlasWarmTimer) return;
  galleryAtlasWarmTimer = window.setTimeout(() => {
    galleryAtlasWarmTimer = 0;
    void pumpGalleryAtlasWarm();
  }, delay);
}

function pumpGalleryAtlasWarm() {
  if (!galleryAtlasWarmQueue.length) return;
  if (!galleryAtlasWarmWanted()) {
    scheduleGalleryAtlasWarm(GALLERY_ATLAS_WARM_IDLE_MS);
    return;
  }
  const key = galleryAtlasKeyFor();
  if (!key || key !== galleryAtlasWarmViewKey) {
    queueGalleryAtlasWarm();
    return;
  }
  while (
    galleryAtlasWarmActive < GALLERY_ATLAS_WARM_CONCURRENCY &&
    galleryAtlasWarmQueue.length
  ) {
    const page = galleryAtlasWarmQueue.shift();
    if (page == null) continue;
    galleryAtlasWarmActive += 1;
    void loadGalleryAtlasPage(page, state.items, { background: true }).finally(
      () => {
        galleryAtlasWarmActive = Math.max(0, galleryAtlasWarmActive - 1);
        galleryAtlasWarmQueued.delete(page);
        if (
          galleryAtlasWarmQueue.length &&
          galleryAtlasKeyFor() === galleryAtlasWarmViewKey
        ) {
          scheduleGalleryAtlasWarm(0);
        }
      },
    );
  }
}

function galleryAtlasWarmPageOrder(pageCount, range) {
  const pages = [];
  const seen = new Set();
  const enqueue = (page) => {
    if (
      !Number.isInteger(page) ||
      page < 0 ||
      page >= pageCount ||
      seen.has(page)
    ) {
      return;
    }
    seen.add(page);
    pages.push(page);
  };
  if (!range) {
    for (let page = 0; page < pageCount; page += 1) enqueue(page);
    return pages;
  }

  const firstPage = Math.floor(range.first / GALLERY_ATLAS_PAGE_SIZE);
  const lastPage = Math.floor(range.last / GALLERY_ATLAS_PAGE_SIZE);
  for (let page = firstPage; page <= lastPage; page += 1) enqueue(page);

  /* 后台任务也按用户当前方向排队。否则从 2023 年恢复窗口后，当前页虽然
     最先加载，接下来却会从 2026 年开始补，继续往下滚仍然遇到空白。 */
  const direction = galleryScrollTrailDirection >= 0 ? 1 : -1;
  const forwardEdge = direction > 0 ? lastPage : firstPage;
  const backwardEdge = direction > 0 ? firstPage : lastPage;
  for (let step = 1; step <= GALLERY_ATLAS_WARM_AHEAD_PAGES; step += 1) {
    enqueue(forwardEdge + direction * step);
  }
  for (let step = 1; step <= GALLERY_ATLAS_WARM_BEHIND_PAGES; step += 1) {
    enqueue(backwardEdge - direction * step);
  }

  if (direction > 0) {
    for (
      let page = lastPage + GALLERY_ATLAS_WARM_AHEAD_PAGES + 1;
      page < pageCount;
      page += 1
    ) {
      enqueue(page);
    }
    for (
      let page = firstPage - GALLERY_ATLAS_WARM_BEHIND_PAGES - 1;
      page >= 0;
      page -= 1
    ) {
      enqueue(page);
    }
  } else {
    for (
      let page = firstPage - GALLERY_ATLAS_WARM_AHEAD_PAGES - 1;
      page >= 0;
      page -= 1
    ) {
      enqueue(page);
    }
    for (
      let page = lastPage + GALLERY_ATLAS_WARM_BEHIND_PAGES + 1;
      page < pageCount;
      page += 1
    ) {
      enqueue(page);
    }
  }
  return pages;
}

function queueGalleryAtlasWarm(items = state.items, { retarget = false } = {}) {
  const key = galleryAtlasKeyFor(items);
  if (!key) return;
  if (key !== galleryAtlasWarmViewKey || retarget) {
    clearGalleryAtlasWarmQueue();
    galleryAtlasWarmViewKey = key;
  }
  const enqueue = (page) => {
    if (
      !Number.isInteger(page) ||
      page < 0 ||
      galleryAtlasWarmQueued.has(page) ||
      galleryAtlasPages.get(galleryAtlasPageCacheKey(key, page))?.status ===
        "loaded"
    ) {
      return;
    }
    galleryAtlasWarmQueued.add(page);
    galleryAtlasWarmQueue.push(page);
  };
  const range = galleryViewportIndexRange();
  const pageCount = Math.ceil(items.length / GALLERY_ATLAS_PAGE_SIZE);
  for (const page of galleryAtlasWarmPageOrder(pageCount, range)) enqueue(page);
  if (galleryAtlasWarmQueue.length) scheduleGalleryAtlasWarm(0);
}

function observeGalleryImageTile(tile) {
  requestGalleryAtlasTile(tile);
  if (!galleryImageWindowObserver || !tile) return;
  if (galleryImageWindowObserved.has(tile)) return;
  galleryImageWindowObserved.add(tile);
  galleryImageWindowObserver.observe(tile);
}

let galleryVisibleImageSweepFrame = 0;

function sweepVisibleGalleryImages(grids = photoLayoutGrids()) {
  const content = $("#content");
  if (!content) return;
  const contentRect = content.getBoundingClientRect();
  // 先批量读取位置，再更新图片，避免读写交替触发重复布局。
  const visible = [];
  for (const grid of grids) {
    for (const tile of grid.querySelectorAll(":scope > .tile[data-index]")) {
      const rect = tile.getBoundingClientRect();
      if (rect.bottom < contentRect.top || rect.top > contentRect.bottom) {
        continue;
      }
      visible.push(tile);
    }
  }
  for (const tile of visible) {
    const img = tile.querySelector(".crop > img");
    if (
      !img ||
      img.dataset.galleryWindowUnloaded === "true" ||
      img.getAttribute("src") === GALLERY_BLANK_IMAGE ||
      img.getAttribute("src") !== galleryTileThumbSrc(tile)
    ) {
      loadGalleryWindowImage(tile);
    } else {
      img.loading = "eager";
      if (
        img.complete &&
        img.naturalWidth > 0 &&
        !tile.classList.contains("is-media-ready")
      ) {
        syncTileAspect(img);
      }
    }
  }
}

function scheduleVisibleGalleryImageSweep(grids = photoLayoutGrids()) {
  if (galleryVisibleImageSweepFrame) {
    cancelAnimationFrame(galleryVisibleImageSweepFrame);
  }
  galleryVisibleImageSweepFrame = requestAnimationFrame(() => {
    galleryVisibleImageSweepFrame = 0;
    sweepVisibleGalleryImages(grids);
  });
}

function observeGalleryImageTiles(grids = photoLayoutGrids()) {
  if (!grids.length || typeof IntersectionObserver === "undefined") return;
  const root = $("#content");
  if (!root) return;
  const margin = galleryImageWindowMarginForZoom();
  if (
    !galleryImageWindowObserver ||
    galleryImageWindowRoot !== root ||
    galleryImageWindowMargin !== margin
  ) {
    resetGalleryImageWindow();
    galleryImageWindowRoot = root;
    galleryImageWindowMargin = margin;
    galleryImageWindowObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const tile = entry.target;
          if (entry.isIntersecting) loadGalleryWindowImage(tile);
        }
      },
      {
        root,
        rootMargin: margin,
        threshold: 0,
      },
    );
  }
  for (const grid of grids) {
    grid
      .querySelectorAll(":scope > .tile[data-index]")
      .forEach(observeGalleryImageTile);
  }
  /* 虚拟网格重排或滚动速度很快时，IntersectionObserver 的首轮回调可能
     晚于首帧；主动把当前真正落在内容视口里的缩略图标成 eager。 */
  scheduleVisibleGalleryImageSweep(grids);
}

function observeGalleryDetailTile(tile) {
  if (
    !tile?.isConnected ||
    state.photoZoom < GALLERY_DETAIL_MIN ||
    !galleryFullObserver
  ) {
    return;
  }
  galleryFullObserver.observe(tile);
}

/* ---------------------- 缩略图解码缓存 ---------------------- */
/* 「滑回去还要重新加载一遍」拆开是三笔开销：
   1. 虚拟网格把滑出窗口的格子整个 remove()，回来时重建节点；
   2. 重建的 <img> 要重新走一遍请求和解码，哪怕磁盘缓存和 HTTP 缓存都命中；
   3. 解码完还要重播入场动画（两帧 + 210ms 淡入），和第一次冷加载一模一样。
   第 3 笔占了体感的绝大部分，而它其实没有必要 —— 这张画面早就上过屏了。
   所以这里分三层把它省掉：已上屏标记负责关掉动画，离屏解码池负责留住解码好的
   节点，提前解码负责在用户滑到之前就把节点备好。 */

/* 解码后的位图按 宽 × 高 × 4 字节算内存。这里只管「离屏」那一份的预算：
   屏幕上活着的格子由虚拟窗口自己按行数限住，不必再算一遍。
   预算跟着机器内存走（deviceMemory 单位是 GB），8GB 及以上给满额。
   192px 网格图单张约 150KB，192MB 能跨过随机跳转再回来的几屏距离；
   不继续堆到 GB 级，因为那会明显增加回收和整窗渲染压力。 */
const THUMB_DECODE_POOL_BUDGET_BASE_MB = 192;
const THUMB_DECODE_POOL_BUDGET_MIN_MB = 96;
const THUMB_DECODE_POOL_BUDGET_MAX_MB = 256;
/* 数量上限：最小档一格才几十 KB，只按内存收口会在池子里攒下上万个节点，
   光是遍历和淘汰就够慢的。 */
const THUMB_DECODE_POOL_MAX_ENTRIES = 1800;
/* 最近两个稳定视野是随机跳转的返程锚点。只记 URL，不复制位图：
   离开视野的 <img> 进入解码池后，这些 URL 会优先躲过普通 LRU 淘汰。 */
const THUMB_DECODE_PROTECTED_VIEW_LIMIT = 2;
const thumbDecodeProtectedViews = [];
const thumbDecodeProtectedUrls = new Set();
/* 记住多少条「已经上过屏」的 URL。一条几十字节，两万条不到 2MB，
   换来的是滚回看过的区域时连一帧灰底都不闪。 */
const THUMB_PAINTED_URL_LIMIT = 20000;

function thumbDecodePoolBudgetBytes() {
  const memoryGb = Number(navigator.deviceMemory) || 8;
  const scale = Math.min(1, Math.max(0.5, memoryGb / 8));
  const mb = Math.min(
    THUMB_DECODE_POOL_BUDGET_MAX_MB,
    Math.max(
      THUMB_DECODE_POOL_BUDGET_MIN_MB,
      Math.round(THUMB_DECODE_POOL_BUDGET_BASE_MB * scale),
    ),
  );
  return mb * 1024 * 1024;
}

const THUMB_DECODE_POOL_BUDGET = thumbDecodePoolBudgetBytes();
/* url -> 离屏的 <img>。Map 的插入顺序就是 LRU 顺序：最近用到的排在最后。 */
const thumbDecodePool = new Map();
let thumbDecodePoolBytes = 0;
/* 池子里存的是哪一档尺寸。换网格档位等于换一批 URL，整池作废。 */
let thumbDecodePoolZoomSize = 0;
const thumbPaintedUrls = new Set();
const thumbPaintedOrder = [];

const thumbImageBytes = (img) =>
  (img?.naturalWidth || 0) * (img?.naturalHeight || 0) * 4;

/* 池子的键就是 <img src="..."> 的字面值，和 itemTile 生成的 URL 完全一致，
   回收和领用才对得上。currentSrc 是绝对地址，不能拿来当键。 */
const thumbImageKey = (img) => img?.getAttribute?.("src") || "";

function clearThumbDecodeProtectedViews() {
  thumbDecodeProtectedViews.length = 0;
  thumbDecodeProtectedUrls.clear();
}

/* 记住刚停稳的视野。图片还在 DOM 里时 URL 也会先记下，
   等虚拟网格把它们捐进解码池，保护就已生效。 */
function rememberThumbDecodeViewport() {
  const range = galleryViewportIndexRange();
  if (!range || !state.items.length) return;
  const size = galleryThumbSizeForZoom();
  const firstItem = state.items[range.first];
  const lastItem = state.items[range.last];
  if (!firstItem || !lastItem) return;
  const key = [
    state.activeId,
    size,
    range.first,
    range.last,
    firstItem.id,
    lastItem.id,
  ].join(":");
  const previousIndex = thumbDecodeProtectedViews.findIndex(
    (view) => view.key === key,
  );
  if (previousIndex === 0) return;
  if (previousIndex > 0) thumbDecodeProtectedViews.splice(previousIndex, 1);
  const urls = new Set();
  for (let index = range.first; index <= range.last; index += 1) {
    const item = state.items[index];
    if (item) urls.add(itemThumbUrl(item, size, "inside"));
  }
  if (!urls.size) return;
  thumbDecodeProtectedViews.unshift({ key, urls });
  while (thumbDecodeProtectedViews.length > THUMB_DECODE_PROTECTED_VIEW_LIMIT) {
    thumbDecodeProtectedViews.pop();
  }
  thumbDecodeProtectedUrls.clear();
  for (const view of thumbDecodeProtectedViews) {
    for (const url of view.urls) thumbDecodeProtectedUrls.add(url);
  }
}

function thumbRememberPainted(url) {
  if (!url || url.startsWith("data:") || thumbPaintedUrls.has(url)) return;
  thumbPaintedUrls.add(url);
  thumbPaintedOrder.push(url);
  while (thumbPaintedOrder.length > THUMB_PAINTED_URL_LIMIT) {
    thumbPaintedUrls.delete(thumbPaintedOrder.shift());
  }
}

const thumbWasPainted = (url) => !!url && thumbPaintedUrls.has(url);

/* 真正把位图丢掉：断开 src，浏览器才会释放这份解码内存。 */
function thumbDiscardPoolImage(img) {
  img.onload = null;
  img.onerror = null;
  img.removeAttribute("src");
}

function thumbPoolForget(url) {
  const img = thumbDecodePool.get(url);
  if (!img) return;
  thumbDecodePool.delete(url);
  thumbDecodePoolBytes = Math.max(
    0,
    thumbDecodePoolBytes - thumbImageBytes(img),
  );
  thumbDiscardPoolImage(img);
}

/* 收进池子。能进来的都是完整解码过的，所以顺手记成「已上屏」——
   即使之后被预算挤出去，下次再见到这张也不会重播入场动画。 */
function thumbPoolKeep(url, img) {
  if (!img || !url || url.startsWith("data:")) return;
  const bytes = thumbImageBytes(img);
  if (!bytes) return;
  thumbRememberPainted(url);
  if (thumbDecodePool.has(url)) thumbPoolForget(url);
  img.onload = null;
  img.onerror = null;
  thumbDecodePool.set(url, img);
  thumbDecodePoolBytes += bytes;
  scheduleIdleThumbTrim();
  thumbTrimDecodePool();
}

// Debounce by timestamp so scrolling does not allocate a timer per tile.
let thumbIdleTimer = 0, thumbLastUse = 0;
function scheduleIdleThumbTrim() {
  thumbLastUse = performance.now();
  if (thumbIdleTimer) return;
  function check() {
    const wait = 45000 - (performance.now() - thumbLastUse);
    if (wait > 0) {
      thumbIdleTimer = setTimeout(check, Math.ceil(wait));
      return;
    }
    thumbIdleTimer = 0;
    const target = THUMB_DECODE_POOL_BUDGET / 2;
    let batch = 48;
    for (const [url] of thumbDecodePool) {
      if (thumbDecodePoolBytes <= target) break;
      if (thumbDecodeProtectedUrls.has(url)) continue;
      thumbPoolForget(url);
      if (--batch === 0) {
        thumbIdleTimer = setTimeout(check, 50);
        break;
      }
    }
  }
  thumbIdleTimer = setTimeout(check, 45000);
}

function thumbPoolTake(url) {
  const img = url ? thumbDecodePool.get(url) : null;
  if (!img) return null;
  thumbDecodePool.delete(url);
  thumbDecodePoolBytes = Math.max(
    0,
    thumbDecodePoolBytes - thumbImageBytes(img),
  );
  return img;
}

const thumbPoolHas = (url) => !!url && thumbDecodePool.has(url);

/* 先按内存预算收，再按数量收，两个都从最旧的开始丢。
   最近两个稳定视野里的图先跳过；如果保护区域自身就超预算，
   第二遍再回收最旧的，保证内存上限仍然有效。
   Map 在迭代过程中删掉当前项是明确定义的，不用先拷一份键出来。 */
function thumbTrimDecodePool(budget = THUMB_DECODE_POOL_BUDGET) {
  const satisfied = () =>
    thumbDecodePoolBytes <= budget &&
    thumbDecodePool.size <= THUMB_DECODE_POOL_MAX_ENTRIES;
  if (satisfied()) return;
  for (const [url] of thumbDecodePool) {
    if (satisfied()) break;
    if (thumbDecodeProtectedUrls.has(url)) continue;
    thumbPoolForget(url);
  }
  for (const [url] of thumbDecodePool) {
    if (satisfied()) break;
    thumbPoolForget(url);
  }
}

function thumbClearDecodePool() {
  for (const [, img] of thumbDecodePool) thumbDiscardPoolImage(img);
  thumbDecodePool.clear();
  thumbDecodePoolBytes = 0;
  clearThumbDecodeProtectedViews();
  schedulePreviewTrim();
}

/* 四种布局共用同一张 192px 网格图，节点池也共用同一个字节预算。
   标准档及以上的 400px 细节层只是额外覆盖层，不替换网格资源。
   只有预算或数量到顶才按 LRU 淘汰，不会因为换布局或缩放整池作废。 */
function syncThumbDecodePoolZoomSize(level = state.photoZoom) {
  const size = galleryThumbSizeForZoom(level);
  if (thumbDecodePoolZoomSize === size) return;
  thumbDecodePoolZoomSize = size;
  thumbTrimDecodePool();
}

/* 格子被回收时把已经解码好的 <img> 摘下来交给池子。节点还是那张图，
   下次同一 URL 的格子直接接回去 —— 不必重新请求，也不必重新解码。 */
function donateThumbDecodeImage(tile) {
  const img = tile?.querySelector?.(".crop > img");
  if (!img || img.dataset.galleryWindowUnloaded === "true") return;
  if (!img.complete || !img.naturalWidth) return;
  const url = thumbImageKey(img);
  /* URL 和当前档位对不上（换过档、照片被编辑过）就别留了，领不回去。 */
  if (!url || url.startsWith("data:") || url !== galleryTileThumbSrc(tile)) {
    return;
  }
  img.remove();
  thumbPoolKeep(url, img);
}

/* 新建的格子里先按 URL 领一张池子里现成的图。领到的节点已经解码完成，
   插进 DOM 的那一帧画面就在，连 onload 都不用等。 */
function adoptThumbDecodeImage(tile) {
  const placeholder = tile?.querySelector?.(".crop > img");
  if (!placeholder) return null;
  const img = thumbPoolTake(
    placeholder.dataset.galleryThumbSrc || thumbImageKey(placeholder),
  );
  if (!img) return null;
  /* 池子里的节点是上一轮回收进来的，加载属性和事件都要按新格子重新接一遍：
     之后换档或重试会改 src，那时候还得靠 onload / onerror 走原来的流程。 */
  img.alt = "";
  img.draggable = false;
  img.loading = "lazy";
  img.decoding = "async";
  img.dataset.galleryThumbSize = String(galleryThumbSizeForZoom());
  delete img.dataset.galleryWindowUnloaded;
  delete img.dataset.galleryThumbRetrySource;
  delete img.dataset.galleryThumbRetryAttempt;
  delete img.dataset.galleryThumbRecovered;
  const failureClass = tile.classList.contains("is-video")
    ? "failed-video"
    : "failed";
  img.onload = () => syncTileAspect(img);
  img.onerror = () => handleGalleryThumbError(img, failureClass);
  placeholder.replaceWith(img);
  return img;
}

/* ---------------------- 缩略图后台预生成 ---------------------- */
/* 网格是虚拟化的：只有滚进可见区的格子才去要图，所以往下滑永远是在「现做」缩略图，
   看到的就是灰骨架，还容易点到没加载好的那一格。这里改成滚到哪里就先补哪里：
   以当前可见区为锚，先顺着往下一路补，再回头补上面，用户还没滑到的部分慢慢做。
   服务端有名额闸门（server/thumb-scheduler.js），可见区那一张永远优先，
   预热只吃空闲名额；滚到正在预热的格子上时，它会被提到队首立刻开工。 */
/* 一批提交多少张。服务端那边一次最多收 96 张，这里取 24：整库刚导入时
   缩略图全是冷的，批量太小就会被「提交速率」而不是「生成速率」卡住，
   往下滑还是能看到灰骨架。 */
const THUMB_PREFETCH_BATCH = 4;
/* 以可见区为锚，向下 / 向上各最多补这么多张；更远的等滚过去再排。 */
const THUMB_PREFETCH_AHEAD = 2400;
/* 一批的超时：视频抽帧慢的时候，别把整条预热卡死。
   这是纯粹的兜底 —— 一整批都是视频、又只有一份空闲名额时也能跑完，
   所以给得比较宽。 */
const THUMB_PREFETCH_TIMEOUT_MS = 45000;
/* 两批之间歇一下，别把本地服务的连接和 CPU 占满。 */
const THUMB_PREFETCH_TICK_MS = 240;
/* 暂时不该发请求（导入中 / 渐进填充中 / 查看器打开）时的巡检间隔。 */
const THUMB_PREFETCH_IDLE_MS = 1500;
/* 视野挪动超过这么多张才重排计划：小幅滚动继续按原计划补，省得来回折腾。 */
const THUMB_PREFETCH_REANCHOR_MIN = 16;
/* 挪动超过这么多张算大跳（拖滚动条 / 跳到某个日期）：在途那一批已经没意义，掐掉。 */
const THUMB_PREFETCH_JUMP_MIN = 200;
/* 大跳之后先等视野停稳这么久再补预热。拖滚动条时中间会划过一大堆无关区间，
   立刻排计划等于刚排好就作废；停稳了再补，省下来的名额都留给可见区。 */
const THUMB_PREFETCH_SETTLE_MS = 200;
/* 记住最近确认处理过的缩略图，同一张不再反复提交。 */
/* 整库预热要跑几万个键，上限太小会把刚记住的又挤出去、反复提交同一张。
   一条键几十字节，两万四千条也就 1MB 出头。 */
const THUMB_PREFETCH_WARMED_LIMIT = 24000;
/* 服务端确认落盘之后，趁空闲把这批缩略图真的下载 + 解码成离屏节点。
   并发压到 6：再高就会和可见区的请求抢连接，反而拖慢用户正在看的那一格。 */
const THUMB_DECODE_AHEAD_CONCURRENCY = 6;
/* 一次最多提前解码多少张，够滑好几屏，也免得池子被远处的图占满。 */
const THUMB_DECODE_AHEAD_LIMIT = 1800;
/* 全库文件仍可后台落盘，但真正解码只覆盖当前视野左右各约两屏。
   批量小图时一屏可能有上千格，所以半径跟着实际可见数量伸缩。 */
const THUMB_DECODE_AHEAD_VIEWPORT_RADIUS = 2;
const THUMB_DECODE_AHEAD_MIN_RADIUS = 180;
const THUMB_DECODE_AHEAD_MAX_RADIUS = 2400;
/* 滚动中不解码：解码是主线程的活儿，和滚动抢帧只会让画面更卡。
   停下来这么久之后才恢复。 */
const THUMB_DECODE_AHEAD_SCROLL_QUIET_MS = 140;
/* requestIdleCallback 的兜底超时：一直不空闲也要往前走，别把预热饿死。 */
const THUMB_DECODE_AHEAD_IDLE_TIMEOUT_MS = 400;

let thumbPrefetchPlan = [];
let thumbPrefetchCursor = 0;
let thumbPrefetchSize = 0;
let thumbPrefetchAnchor = -1;
let thumbPrefetchViewKey = "";
let thumbPrefetchTimer = 0;
let thumbPrefetchInFlight = null;
let thumbPrefetchScrollDirty = false;
let thumbPrefetchSettleUntil = 0;
const thumbPrefetchWarmed = new Set();
const thumbPrefetchWarmedOrder = [];
const thumbDecodeAheadQueue = [];
const thumbDecodeAheadQueued = new Set();
let thumbDecodeAheadInFlight = 0;
let thumbDecodeAheadScheduled = 0;
let thumbDecodeAheadUsesIdle = false;
let thumbDecodeScrollQuietUntil = 0;

const thumbPrefetchKeyOf = (item, size) =>
  `${item.id}:${size}:${itemThumbVersion(item)}`;

/* 视图身份：换图库 / 换相簿 / 换网格档位都算换了一个视图，计划要整个重排。 */
function thumbPrefetchViewKeyFor(size) {
  const items = state.items;
  if (!items.length) return "";
  return [
    state.activeId,
    items.length,
    size,
    items[0]?.id ?? "",
    items[items.length - 1]?.id ?? "",
  ].join(":");
}

/* 可见区覆盖了 state.items 里的哪一段序号。虚拟网格只渲染窗口内的 tile，
   所以直接量 DOM 就够，不用自己另算一套滚动位置。 */
function galleryViewportIndexRange() {
  const content = $("#content");
  if (!content) return null;
  const contentRect = content.getBoundingClientRect();
  let first = -1;
  let last = -1;
  for (const grid of photoLayoutGrids()) {
    const layout = virtualPhotoGridLayouts.get(grid);
    if (layout?.geometryMetrics?.monotonic && Number.isFinite(layout.gridTop)) {
      const top = content.scrollTop - layout.gridTop;
      const bottom = top + content.clientHeight;
      for (const box of virtualPhotoGridVisibleBoxes(layout, top, bottom, 0)) {
        if (box.y + box.height < top || box.y > bottom) continue;
        if (first < 0 || box.index < first) first = box.index;
        if (box.index > last) last = box.index;
      }
      continue;
    }
    for (const tile of grid.querySelectorAll(":scope > .tile[data-index]")) {
      const rect = tile.getBoundingClientRect();
      if (rect.bottom < contentRect.top || rect.top > contentRect.bottom) {
        continue;
      }
      const index = Number(tile.dataset.index);
      if (!Number.isInteger(index) || index < 0) continue;
      if (first < 0 || index < first) first = index;
      if (index > last) last = index;
    }
  }
  if (first < 0) return null;
  return { first, last };
}

/* 预生成这条线该不该活着：还在照片网格里、窗口在前台、库里有东西。
   查看器打开时它仍然活着，只是慢速巡检，等查看器一关就立刻接着补。 */
function thumbPrefetchAlive() {
  if (document.hidden) return false;
  if (!canZoomGallery()) return false;
  if ($("#content")?.hidden) return false;
  return state.items.length > 0;
}

/* 这一刻能不能真的发一批：可见区自己还在忙就先让路。 */
function thumbPrefetchReady() {
  if (!thumbPrefetchAlive()) return false;
  if (thumbPrefetchInFlight) return false;
  if (!$("#viewer")?.hidden) return false;
  if (state.busy || rootImportRunning()) return false;
  if (document.documentElement.classList.contains("gallery-is-scrolling")) {
    return false;
  }
  /* 渐进填充还在往网格里塞格子，这时候量出来的可见区不准。 */
  return !hasIncompleteProgressivePhotoGrid();
}

/* 计划顺序 = 先顺着可见区往下，再回头往上补。
   导入完图库之后人基本都是一路向下翻，所以向下那段排最前面。 */
function buildThumbPrefetchPlan(range) {
  const items = state.items;
  const plan = [];
  const downEnd = Math.min(items.length - 1, range.last + THUMB_PREFETCH_AHEAD);
  for (let index = range.last + 1; index <= downEnd; index += 1) {
    plan.push(items[index]);
  }
  const upStart = Math.max(0, range.first - THUMB_PREFETCH_AHEAD);
  for (let index = range.first - 1; index >= upStart; index -= 1) {
    plan.push(items[index]);
  }
  /* 高清 L1 只为当前附近的真实意图准备。整库持久化交给 48px L0；
     否则用户停住不动时，软件会长时间替看不见的照片生成高清缓存。 */
  return plan.filter(Boolean);
}

function rebuildThumbPrefetchPlan(range, size) {
  thumbPrefetchPlan = buildThumbPrefetchPlan(range);
  thumbPrefetchCursor = 0;
  thumbPrefetchSize = size;
  thumbPrefetchAnchor = range.first;
  thumbPrefetchViewKey = thumbPrefetchViewKeyFor(size);
}

function resetThumbPrefetchPlan(size) {
  thumbPrefetchPlan = [];
  thumbPrefetchCursor = 0;
  thumbPrefetchSize = size;
  /* 锚点 -1 = 现在量不到可见区（网格还没排好 / 内容区被藏起来），
     下一次能量到的时候整个重排。 */
  thumbPrefetchAnchor = -1;
  thumbPrefetchViewKey = thumbPrefetchViewKeyFor(size);
}

function nextThumbPrefetchBatch() {
  const ids = [];
  const keys = [];
  const items = [];
  while (
    thumbPrefetchCursor < thumbPrefetchPlan.length &&
    ids.length < THUMB_PREFETCH_BATCH
  ) {
    const item = thumbPrefetchPlan[thumbPrefetchCursor];
    thumbPrefetchCursor += 1;
    if (!item) continue;
    const key = thumbPrefetchKeyOf(item, thumbPrefetchSize);
    /* 已经处理过的跳过；确定做不出缩略图的格式也记在里面，不再一遍遍试。 */
    if (thumbPrefetchWarmed.has(key)) continue;
    ids.push(item.id);
    keys.push(key);
    items.push(item);
  }
  return { ids, keys, items };
}

function rememberThumbPrefetchWarmed(keys) {
  for (const key of keys) {
    if (thumbPrefetchWarmed.has(key)) continue;
    thumbPrefetchWarmed.add(key);
    thumbPrefetchWarmedOrder.push(key);
  }
  while (thumbPrefetchWarmedOrder.length > THUMB_PREFETCH_WARMED_LIMIT) {
    thumbPrefetchWarmed.delete(thumbPrefetchWarmedOrder.shift());
  }
}

/* ------------------- 全库低清图集服务端预热 ------------------- */
/* 浏览器隐藏后不再承担整库生成任务；这里只把当前图库交给本地服务，由服务端
   在后台按页补齐。原生服务同时生成图库细节图，离屏位图只保留在磁盘。 */
const LIBRARY_ATLAS_WARM_RETRY_MS = 5000;
let libraryAtlasWarmSignature = "";
let libraryAtlasWarmGeneration = 0;
let libraryAtlasWarmRetryTimer = 0;

function libraryAtlasWarmItems() {
  if (state.activeId !== "library") return [];
  return state.albumItems.length ? state.albumItems : state.albumItemsRaw;
}

function ensureLibraryAtlasWarm({ force = false } = {}) {
  if (state.activeId !== "library") return false;
  const rootId = Number(state.activeRootId);
  const items = libraryAtlasWarmItems();
  if (!Number.isInteger(rootId) || !items.length) return false;
  const signature = [
    activeRootCacheKey(),
    rootId,
    String(lastRev ?? ""),
    items.length,
    items[0]?.id ?? "",
    items[items.length - 1]?.id ?? "",
    GALLERY_ATLAS_CELL_SIZE,
    GALLERY_ATLAS_COLUMNS,
  ].join(":");
  if (!force && signature === libraryAtlasWarmSignature) return true;
  libraryAtlasWarmSignature = signature;
  const generation = ++libraryAtlasWarmGeneration;
  void api("/api/thumbs/atlas/warm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rootId }),
  }).catch(() => {
    if (generation !== libraryAtlasWarmGeneration) return;
    libraryAtlasWarmSignature = "";
    if (libraryAtlasWarmRetryTimer) return;
    libraryAtlasWarmRetryTimer = window.setTimeout(() => {
      libraryAtlasWarmRetryTimer = 0;
      ensureLibraryAtlasWarm({ force: true });
    }, LIBRARY_ATLAS_WARM_RETRY_MS);
  });
  return true;
}

/* ---------------------- 提前解码 ---------------------- */
/* 服务端只负责把缩略图写到磁盘上；浏览器这边还得请求一次、解码一次才有画面。
   这两步都能在用户滑到之前做完：确认落盘的那一批直接排进解码队列，
   空闲时下载并解码成离屏节点存进池子。等格子真的建出来，
   它领到的是一张已经解码好的图，插进 DOM 的那一帧画面就在了。 */

/* 这一刻该不该解码：可见区、查看器、导入和缩放动画都在抢主线程，先让路。 */
function thumbDecodeAheadWanted() {
  if (!thumbPrefetchAlive()) return false;
  if (!$("#viewer")?.hidden) return false;
  if (state.busy || rootImportRunning()) return false;
  return !galleryZoomBusy;
}

function scheduleThumbDecodeAhead(delay = 120) {
  if (thumbDecodeAheadScheduled) return;
  const run = () => {
    thumbDecodeAheadScheduled = 0;
    pumpThumbDecodeAhead();
  };
  if (typeof requestIdleCallback === "function") {
    thumbDecodeAheadUsesIdle = true;
    thumbDecodeAheadScheduled = requestIdleCallback(run, {
      timeout: THUMB_DECODE_AHEAD_IDLE_TIMEOUT_MS,
    });
  } else {
    thumbDecodeAheadUsesIdle = false;
    thumbDecodeAheadScheduled = setTimeout(run, delay);
  }
}

function stopThumbDecodeAhead() {
  thumbDecodeAheadQueue.length = 0;
  thumbDecodeAheadQueued.clear();
  if (!thumbDecodeAheadScheduled) return;
  if (thumbDecodeAheadUsesIdle && typeof cancelIdleCallback === "function") {
    cancelIdleCallback(thumbDecodeAheadScheduled);
  } else {
    clearTimeout(thumbDecodeAheadScheduled);
  }
  thumbDecodeAheadScheduled = 0;
}

/* 排一批刚确认落盘的缩略图。size 必须和网格现在用的那一档一致，
   否则解出来的 URL 和格子里要的不是同一张，白占内存。 */
function queueThumbDecodeAhead(items, size) {
  if (!items?.length || size !== galleryThumbSizeForZoom()) return;
  const range = galleryViewportIndexRange();
  if (!range) return;
  const visibleCount = Math.max(1, range.last - range.first + 1);
  const radius = Math.min(
    THUMB_DECODE_AHEAD_MAX_RADIUS,
    Math.max(
      THUMB_DECODE_AHEAD_MIN_RADIUS,
      visibleCount * THUMB_DECODE_AHEAD_VIEWPORT_RADIUS,
    ),
  );
  const first = Math.max(0, range.first - radius);
  const last = Math.min(state.items.length - 1, range.last + radius);
  for (const item of items) {
    if (!item) continue;
    const index = state.items.indexOf(item);
    if (index < first || index > last) continue;
    if (thumbDecodeAheadQueue.length >= THUMB_DECODE_AHEAD_LIMIT) break;
    const url = itemThumbUrl(item, size, "inside");
    if (thumbPoolHas(url) || thumbDecodeAheadQueued.has(url)) continue;
    thumbDecodeAheadQueued.add(url);
    thumbDecodeAheadQueue.push(url);
  }
  if (thumbDecodeAheadQueue.length) scheduleThumbDecodeAhead();
}

/* ---------------------- 全库微型预览预热 ---------------------- */
/* 标准档细节图需要 400px 才能清晰，但“不出现灰格”只需要几十像素。
   这里把 48px L0 全库空闲预热并保留已解码节点；高清请求仍然优先，
   L0 只占独立的小预算，滚到任何位置都能先画出真实照片轮廓。 */
const THUMB_LOW_RES_WARM_CONCURRENCY = 4;
const THUMB_LOW_RES_WARM_BUDGET_BYTES = 96 * 1024 * 1024;
const THUMB_LOW_RES_WARM_MAX_ENTRIES = 20000;
const THUMB_LOW_RES_WARM_TICK_MS = 90;
const THUMB_LOW_RES_WARM_SCROLL_DELAY_MS = 160;
const THUMB_LOW_RES_JUMP_PREVIEW_RADIUS = 36;
const THUMB_LOW_RES_JUMP_CONCURRENCY = 8;
const thumbLowResWarmCache = new Map();
const thumbLowResWarmQueued = new Set();
const thumbLowResWarmActiveUrls = new Set();
const thumbLowResWarmQueue = [];
let thumbLowResWarmActive = 0;
let thumbLowResWarmBytes = 0;
let thumbLowResWarmTimer = 0;
let thumbLowResWarmScheduledUsesIdle = false;
let thumbLowResWarmViewKey = "";

const thumbLowResUrl = (item) =>
  itemThumbUrl(item, GALLERY_LOW_RES_THUMB_SIZE, "inside");
const thumbLowResWarmUrl = (item) => `${thumbLowResUrl(item)}&lane=background`;
const thumbLowResCanonicalUrl = (url) => {
  if (!url) return "";
  try {
    const parsed = new URL(url, window.location.href);
    parsed.searchParams.delete("lane");
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return "";
  }
};

function thumbLowResWarmWanted() {
  return Boolean(
    !document.hidden &&
    canZoomGallery() &&
    $("#viewer")?.hidden &&
    !state.busy &&
    !rootImportRunning() &&
    !galleryZoomBusy,
  );
}

// Spread eviction across tasks and stop as soon as the gallery returns.
let previewTrimTimer = 0;
function schedulePreviewTrim() {
  clearTimeout(previewTrimTimer);
  const budget = 24 * 1024 * 1024;
  function step() {
    if (!document.hidden && !state.photoWall &&
        !document.body.classList.contains("slideshow-open")) return;
    trimThumbLowResWarmCache(budget, 48);
    if (thumbLowResWarmBytes > budget && thumbLowResWarmCache.size)
      previewTrimTimer = setTimeout(step, 50);
  }
  previewTrimTimer = setTimeout(step, 2500);
}

function trimThumbLowResWarmCache(budget = THUMB_LOW_RES_WARM_BUDGET_BYTES, batch = Infinity) {
  while (
    batch-- > 0 && thumbLowResWarmCache.size &&
    (thumbLowResWarmBytes > budget ||
      thumbLowResWarmCache.size > THUMB_LOW_RES_WARM_MAX_ENTRIES)
  ) {
    const [url, entry] = thumbLowResWarmCache.entries().next().value;
    thumbLowResWarmCache.delete(url);
    thumbLowResWarmBytes = Math.max(
      0,
      thumbLowResWarmBytes - (Number(entry?.bytes) || 0),
    );
    if (entry?.img) {
      entry.img.onload = null;
      entry.img.onerror = null;
      entry.img.removeAttribute("src");
    }
  }
}

function thumbLowResKeep(url, img) {
  if (
    !url ||
    url.startsWith("data:") ||
    !(img?.naturalWidth > 0 && img?.naturalHeight > 0)
  ) {
    return false;
  }
  const bytes = img.naturalWidth * img.naturalHeight * 4;
  const previous = thumbLowResWarmCache.get(url);
  if (previous) {
    thumbLowResWarmBytes -= Number(previous.bytes) || 0;
    if (previous.img !== img) {
      previous.img.onload = null;
      previous.img.onerror = null;
      previous.img.removeAttribute("src");
    }
  }
  thumbLowResWarmCache.delete(url);
  thumbLowResWarmCache.set(url, { img, bytes });
  thumbLowResWarmBytes += bytes;
  trimThumbLowResWarmCache();
  return thumbLowResWarmCache.has(url);
}

function thumbLowResTake(url) {
  const entry = thumbLowResWarmCache.get(url);
  if (!entry?.img) return null;
  thumbLowResWarmCache.delete(url);
  thumbLowResWarmBytes = Math.max(
    0,
    thumbLowResWarmBytes - (Number(entry.bytes) || 0),
  );
  return entry.img;
}

function donateThumbLowResImage(tile) {
  const img = tile?.querySelector?.("img.gallery-thumb-l0");
  if (!img?.complete || !img.naturalWidth) return;
  const url = thumbLowResCanonicalUrl(thumbImageKey(img));
  if (!url || url.startsWith("data:")) return;
  const item = state.items[Number(tile?.dataset?.index)];
  if (item && url !== thumbLowResUrl(item)) return;
  img.remove();
  thumbLowResKeep(url, img);
}

function adoptThumbLowResImage(tile) {
  const placeholder = tile?.querySelector?.("img.gallery-thumb-l0");
  if (!placeholder) return null;
  const img = thumbLowResTake(
    thumbImageKey(placeholder) || placeholder.dataset.galleryLowResSrc || "",
  );
  if (!img) return null;
  img.className = "gallery-thumb-l0";
  img.alt = "";
  img.setAttribute("aria-hidden", "true");
  img.draggable = false;
  img.loading = "eager";
  img.decoding = "async";
  img.fetchPriority = "high";
  img.dataset.galleryLowResSrc =
    placeholder.dataset.galleryLowResSrc || thumbImageKey(placeholder);
  img.onload = () => handleGalleryLowResLoad(img);
  img.onerror = () => handleGalleryLowResError(img);
  placeholder.replaceWith(img);
  tile.classList.add("has-thumb-l0");
  return img;
}

function scheduleThumbLowResWarm(delay = THUMB_LOW_RES_WARM_TICK_MS) {
  if (thumbLowResWarmTimer) return;
  const run = () => {
    thumbLowResWarmTimer = 0;
    pumpThumbLowResWarm();
  };
  if (typeof requestIdleCallback === "function") {
    thumbLowResWarmScheduledUsesIdle = true;
    thumbLowResWarmTimer = requestIdleCallback(run, {
      timeout: Math.max(delay, 400),
    });
  } else {
    thumbLowResWarmScheduledUsesIdle = false;
    thumbLowResWarmTimer = window.setTimeout(run, delay);
  }
}

function startThumbLowResWarm({ cacheUrl, requestUrl, urgent = false }) {
  thumbLowResWarmActive += 1;
  thumbLowResWarmActiveUrls.add(cacheUrl);
  const img = new Image();
  img.decoding = "async";
  img.fetchPriority = urgent ? "high" : "low";
  const finish = () => {
    thumbLowResWarmQueued.delete(cacheUrl);
    thumbLowResWarmActiveUrls.delete(cacheUrl);
    thumbLowResWarmActive = Math.max(0, thumbLowResWarmActive - 1);
    pumpThumbLowResWarm({ urgent });
  };
  img.onload = () => {
    const decoded =
      typeof img.decode === "function"
        ? img.decode().catch(() => {})
        : Promise.resolve();
    decoded.then(() => {
      if (!(img.naturalWidth > 0 && img.naturalHeight > 0)) {
        finish();
        return;
      }
      thumbLowResKeep(cacheUrl, img);
      finish();
    });
  };
  img.onerror = finish;
  img.src = requestUrl;
}

function pumpThumbLowResWarm({ urgent = false } = {}) {
  if (!thumbLowResWarmQueue.length) return;
  if (!thumbLowResWarmWanted()) {
    scheduleThumbLowResWarm(THUMB_PREFETCH_IDLE_MS);
    return;
  }
  if (
    !urgent &&
    document.documentElement.classList.contains("gallery-is-scrolling")
  ) {
    scheduleThumbLowResWarm(THUMB_LOW_RES_WARM_SCROLL_DELAY_MS);
    return;
  }
  const concurrency = urgent
    ? THUMB_LOW_RES_JUMP_CONCURRENCY
    : state.rootImport || navigator.deviceMemory <= 4
      ? Math.min(2, THUMB_LOW_RES_WARM_CONCURRENCY)
      : THUMB_LOW_RES_WARM_CONCURRENCY;
  while (thumbLowResWarmActive < concurrency && thumbLowResWarmQueue.length) {
    const at = urgent ? thumbLowResWarmQueue.findIndex((job) => job.urgent) : 0;
    if (at < 0) break;
    startThumbLowResWarm(thumbLowResWarmQueue.splice(at, 1)[0]);
  }
  if (thumbLowResWarmQueue.length) scheduleThumbLowResWarm();
}

/* 拖动时间轴时，目标位置在松手前就已经确定。先把它附近的一小段 48px
   预览作为前台任务起跑，等虚拟网格真正跳到那里时，浏览器直接合并/命中请求。 */
function primeThumbLowResAtRatio(ratio) {
  if (!state.items.length) return;
  const center = Math.min(
    state.items.length - 1,
    Math.max(0, Math.round(ratio * (state.items.length - 1))),
  );
  const first = Math.max(0, center - THUMB_LOW_RES_JUMP_PREVIEW_RADIUS);
  const last = Math.min(
    state.items.length - 1,
    center + THUMB_LOW_RES_JUMP_PREVIEW_RADIUS,
  );
  /* 一页图集只有一次请求，却能在首帧同时铺满 64 格。先把目标页提到
     前台，逐张 48px 请求继续作为图集尚未返回时的兜底。 */
  void preloadGalleryAtlasPagesForItems(state.items.slice(first, last + 1));
  const jobs = [];
  for (let index = first; index <= last; index += 1) {
    const item = state.items[index];
    if (!item) continue;
    const cacheUrl = thumbLowResUrl(item);
    if (
      thumbLowResWarmCache.has(cacheUrl) ||
      thumbLowResWarmActiveUrls.has(cacheUrl)
    ) {
      continue;
    }
    jobs.push({ cacheUrl, requestUrl: cacheUrl, urgent: true });
  }
  if (!jobs.length) return;
  const urls = new Set(jobs.map((job) => job.cacheUrl));
  for (let index = thumbLowResWarmQueue.length - 1; index >= 0; index -= 1) {
    const queued = thumbLowResWarmQueue[index];
    if (!queued.urgent && !urls.has(queued.cacheUrl)) continue;
    if (queued.urgent) thumbLowResWarmQueued.delete(queued.cacheUrl);
    thumbLowResWarmQueue.splice(index, 1);
  }
  for (const job of jobs) {
    thumbLowResWarmQueued.add(job.cacheUrl);
  }
  thumbLowResWarmQueue.unshift(...jobs);
  pumpThumbLowResWarm({ urgent: true });
}

function queueThumbLowResWarm(items = state.items) {
  if (!items?.length) return;
  const viewKey = thumbPrefetchViewKeyFor(GALLERY_LOW_RES_THUMB_SIZE);
  if (viewKey !== thumbLowResWarmViewKey) {
    thumbLowResWarmViewKey = viewKey;
    thumbLowResWarmQueue.length = 0;
    thumbLowResWarmQueued.clear();
    clearGalleryAtlasWarmQueue();
  }
  const range = galleryViewportIndexRange();
  const enqueue = (item) => {
    if (!item) return;
    const cacheUrl = thumbLowResUrl(item);
    if (
      thumbLowResWarmCache.has(cacheUrl) ||
      thumbLowResWarmQueued.has(cacheUrl)
    ) {
      return;
    }
    thumbLowResWarmQueued.add(cacheUrl);
    thumbLowResWarmQueue.push({
      cacheUrl,
      requestUrl: thumbLowResWarmUrl(item),
    });
  };
  /* 单张 L0 只补当前视野和短回退区；全库由小型图集页在空闲时铺满。 */
  if (range) {
    const first = Math.max(0, range.first - GALLERY_LOW_RES_FALLBACK_SPAN);
    const last = Math.min(
      items.length - 1,
      range.last + GALLERY_LOW_RES_FALLBACK_SPAN,
    );
    for (let index = first; index <= last; index += 1) {
      enqueue(items[index]);
    }
  }
  if (thumbLowResWarmQueue.length) scheduleThumbLowResWarm(0);
  queueGalleryAtlasWarm(items);
}

function startThumbDecodeAhead(url) {
  thumbDecodeAheadInFlight += 1;
  const img = new Image();
  img.decoding = "async";
  const finish = () => {
    thumbDecodeAheadInFlight = Math.max(0, thumbDecodeAheadInFlight - 1);
    pumpThumbDecodeAhead();
  };
  img.onload = () => {
    /* decode() 把位图真正准备好；解不动也不算失败，交给格子自己再走一遍。 */
    const decoded =
      typeof img.decode === "function"
        ? img.decode().catch(() => {})
        : Promise.resolve();
    decoded.then(() => {
      if (!thumbPoolHas(url)) thumbPoolKeep(url, img);
      finish();
    });
  };
  /* 取不到就不管了：真滑到那儿时格子自己会去要，
     服务端的名额闸门保证可见区那一张永远优先。 */
  img.onerror = finish;
  img.src = url;
}

function pumpThumbDecodeAhead() {
  if (document.hidden || !thumbDecodeAheadQueue.length) return;
  if (!thumbDecodeAheadWanted()) {
    /* 只是暂时让路，队列留着；查看器一关、导入一结束就接着解。 */
    scheduleThumbDecodeAhead(THUMB_PREFETCH_IDLE_MS);
    return;
  }
  const wait = thumbDecodeScrollQuietUntil - performance.now();
  if (wait > 0) {
    scheduleThumbDecodeAhead(wait);
    return;
  }
  while (
    thumbDecodeAheadInFlight < THUMB_DECODE_AHEAD_CONCURRENCY &&
    thumbDecodeAheadQueue.length
  ) {
    const url = thumbDecodeAheadQueue.shift();
    thumbDecodeAheadQueued.delete(url);
    /* 池子里已经有这张，说明格子自己先拿到了，不必重复解一遍。 */
    if (thumbPoolHas(url)) continue;
    startThumbDecodeAhead(url);
  }
  if (
    thumbDecodeAheadQueue.length &&
    thumbDecodeAheadInFlight < THUMB_DECODE_AHEAD_CONCURRENCY
  ) {
    scheduleThumbDecodeAhead();
  }
}

function cancelThumbPrefetchBatch() {
  /* 服务端收到连接断开，会把还没开工的任务丢掉，把名额让给可见区。 */
  thumbPrefetchInFlight?.controller.abort();
}

function scheduleThumbPrefetch(delay = THUMB_PREFETCH_TICK_MS) {
  clearTimeout(thumbPrefetchTimer);
  thumbPrefetchTimer = setTimeout(() => {
    thumbPrefetchTimer = 0;
    void runThumbPrefetchTick();
  }, delay);
}

/* 视野挪了以后重新瞄准：小挪动接着按原计划补，大跳动直接换一批目标。
   scrollend 后传 settled=true：不再空等一轮「视野稳定」，而是立刻服务最终位置。 */
function retargetThumbPrefetch({ settled = false } = {}) {
  const size = galleryThumbSizeForZoom();
  const key = thumbPrefetchViewKeyFor(size);
  if (!key) return;
  const range = galleryViewportIndexRange();
  if (!range) return;
  const moved =
    thumbPrefetchAnchor < 0
      ? Number.POSITIVE_INFINITY
      : Math.abs(range.first - thumbPrefetchAnchor);
  if (moved >= THUMB_PREFETCH_JUMP_MIN) {
    cancelThumbPrefetchBatch();
    /* 拖动过程中排进解码队列的中间位置已经没用了。
       清掉队列，把下面的解码名额留给最终停下来的视野。 */
    stopThumbDecodeAhead();
    thumbPrefetchSettleUntil = settled
      ? 0
      : Date.now() + THUMB_PREFETCH_SETTLE_MS;
  }
  if (
    key !== thumbPrefetchViewKey ||
    size !== thumbPrefetchSize ||
    moved >= THUMB_PREFETCH_REANCHOR_MIN
  ) {
    rebuildThumbPrefetchPlan(range, size);
  }
  if (settled) thumbPrefetchScrollDirty = false;
}

async function runThumbPrefetchTick() {
  thumbPrefetchTimer = 0;
  /* 滚动过程中视野一直在变：先按新位置重排计划，再决定发不发这一批。 */
  if (thumbPrefetchScrollDirty) {
    thumbPrefetchScrollDirty = false;
    retargetThumbPrefetch();
  }
  if (!thumbPrefetchAlive()) return;
  if (!thumbPrefetchReady()) {
    scheduleThumbPrefetch(THUMB_PREFETCH_IDLE_MS);
    return;
  }
  /* 刚大跳过（拖滚动条 / 跳到某个日期）：等视野停稳再排计划。 */
  if (Date.now() < thumbPrefetchSettleUntil) {
    scheduleThumbPrefetch(THUMB_PREFETCH_SETTLE_MS);
    return;
  }
  if (!thumbPrefetchPlan.length && thumbPrefetchAnchor < 0) {
    /* 之前量不到可见区，现在补量一次。 */
    const range = galleryViewportIndexRange();
    if (range) rebuildThumbPrefetchPlan(range, galleryThumbSizeForZoom());
  }
  const batch = nextThumbPrefetchBatch();
  if (!batch.ids.length) {
    /* 这一带都补齐了：慢速巡检，等新照片进来或者用户继续往下滚。 */
    scheduleThumbPrefetch(THUMB_PREFETCH_IDLE_MS);
    return;
  }
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    THUMB_PREFETCH_TIMEOUT_MS,
  );
  const flight = { controller };
  thumbPrefetchInFlight = flight;
  try {
    await api("/api/thumbs/prefetch", {
      method: "POST",
      body: JSON.stringify({
        ids: batch.ids,
        size: thumbPrefetchSize,
        fit: "inside",
      }),
      signal: controller.signal,
    });
    /* 服务端回了就说明这一批没被取消：生成好的、以及确定做不出来的，
       都算处理过，不再重复提交。 */
    rememberThumbPrefetchWarmed(batch.keys);
    /* 落盘的这一批接着排进提前解码，用户滑到之前就把位图备好。 */
    queueThumbDecodeAhead(batch.items, thumbPrefetchSize);
  } catch {
    /* 取消 / 超时 / 服务重启都静默：重排计划时会再试一遍。 */
  } finally {
    clearTimeout(timeout);
    if (thumbPrefetchInFlight === flight) thumbPrefetchInFlight = null;
  }
  scheduleThumbPrefetch(THUMB_PREFETCH_TICK_MS);
}

/* 滚动时只记账，真正的重排放在下一批开工前 —— 滚动事件一帧能来几十次，
   不该每次都重算一遍几千项的计划。 */
function noteThumbPrefetchScroll() {
  if (thumbIdleTimer) thumbLastUse = performance.now();
  thumbPrefetchScrollDirty = true;
  /* 滚动这段时间先别解码，见 pumpThumbDecodeAhead。 */
  thumbDecodeScrollQuietUntil =
    performance.now() + THUMB_DECODE_AHEAD_SCROLL_QUIET_MS;
  if (!thumbPrefetchTimer && !thumbPrefetchInFlight) {
    scheduleThumbPrefetch(THUMB_PREFETCH_TICK_MS);
  }
}

/* 视图落定后启动预生成：导入完成、切图库 / 相簿、换网格档位都走这里。 */
function armThumbPrefetch({ force = false } = {}) {
  if (!thumbPrefetchAlive()) return;
  const size = galleryThumbSizeForZoom();
  const key = thumbPrefetchViewKeyFor(size);
  if (force || key !== thumbPrefetchViewKey || thumbPrefetchAnchor < 0) {
    /* 切图库 / 切相簿 / 换档位：在途那一批是上一个视图的，掐掉让路。 */
    if (key !== thumbPrefetchViewKey) cancelThumbPrefetchBatch();
    const range = galleryViewportIndexRange();
    if (range) rebuildThumbPrefetchPlan(range, size);
    else resetThumbPrefetchPlan(size);
  }
  rememberThumbDecodeViewport();
  if (!thumbPrefetchTimer) scheduleThumbPrefetch(THUMB_PREFETCH_TICK_MS);
}

/* 窗口切到后台就停下：没人看着，不必占 CPU；切回来从当前视野重新排。 */
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    clearTimeout(thumbPrefetchTimer);
    thumbPrefetchTimer = 0;
    cancelThumbPrefetchBatch();
    stopThumbDecodeAhead();
    if (galleryAtlasWarmTimer) window.clearTimeout(galleryAtlasWarmTimer);
    galleryAtlasWarmTimer = 0;
    /* 没人看的时候把离屏解码池收到四分之一，内存先还给系统；
       回到前台边滚边重新攒起来，攒的过程用户是感觉不到的。 */
    thumbTrimDecodePool(Math.floor(THUMB_DECODE_POOL_BUDGET / 4));
    schedulePreviewTrim();
    return;
  }
  armThumbPrefetch({ force: true });
  queueThumbLowResWarm();
  queueGalleryAtlasWarm();
  ensureLibraryAtlasWarm();
  scheduleThumbLowResWarm(0);
  scheduleGalleryAtlasWarm(0);
});

function galleryQualitySrc(item, level = state.photoZoom) {
  if (!item || level < GALLERY_DETAIL_MIN) return "";
  return itemThumbUrl(item, GALLERY_GRID_DETAIL_SIZE, "inside");
}

function loadGalleryDetailedImage(tile) {
  if (state.photoZoom < GALLERY_DETAIL_MIN || !tile.isConnected) return;
  const baseImg = tile.querySelector(
    ".crop > img:not(.gallery-full-overlay):not(.gallery-thumb-l0)",
  );
  const item = state.items[Number(tile.dataset.index)];
  if (!baseImg || !item) return;
  const detailSrc = galleryQualitySrc(item);
  const crop = tile.querySelector(".crop");
  if (!detailSrc || !crop) return;
  const existing = tile.querySelector(".gallery-full-overlay");
  if (existing?.dataset.galleryQualitySrc === detailSrc) {
    existing.style.opacity = "1";
    return;
  }
  existing?.remove();
  const stillWanted = () => {
    if (!tile.isConnected) return false;
    const currentItem = state.items[Number(tile.dataset.index)];
    return !!currentItem && galleryQualitySrc(currentItem) === detailSrc;
  };
  /* 底层始终保留同一张网格图，细节层只叠加、不替换 src。
     即使细节图还在解码，用户看到的也是完整照片，而不是灰块。 */
  const reveal = () => {
    if (!stillWanted()) {
      overlay.remove();
      return;
    }
    overlay.style.opacity = "1";
  };
  const overlay = document.createElement("img");
  overlay.className = "gallery-full-overlay";
  overlay.alt = "";
  overlay.draggable = false;
  overlay.loading = "eager";
  overlay.decoding = "async";
  overlay.fetchPriority = "high";
  overlay.dataset.galleryQualitySrc = detailSrc;
  overlay.addEventListener("load", reveal, { once: true });
  overlay.addEventListener(
    "error",
    () => {
      overlay.remove();
    },
    { once: true },
  );
  overlay.src = detailSrc;
  crop.append(overlay);
  if (overlay.complete && overlay.naturalWidth > 0) reveal();
}

function setGalleryImageQuality(grid, level = state.photoZoom) {
  const grids = Array.isArray(grid) ? grid : grid ? [grid] : photoLayoutGrids();
  /* 换档位 = 换一档缩略图尺寸，离屏解码池里全是旧尺寸的 URL，先清掉。 */
  syncThumbDecodePoolZoomSize(level);
  if (galleryFullObserver) {
    galleryFullObserver.disconnect();
    galleryFullObserver = null;
  }
  for (const target of grids) restoreGalleryImageQuality(target, level);
  observeGalleryImageTiles(grids);
  if (grids.length) scheduleVisibleGalleryImageSweep(grids);
  /* 换网格档位 = 换一档缩略图尺寸，预生成计划要跟着重排。 */
  armThumbPrefetch();
  if (!grids.length || level < GALLERY_DETAIL_MIN) {
    return;
  }
  if (typeof IntersectionObserver === "undefined") {
    for (const target of grids) {
      target
        .querySelectorAll(".tile[data-index]")
        .forEach(loadGalleryDetailedImage);
    }
    return;
  }
  galleryFullObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) loadGalleryDetailedImage(entry.target);
      }
    },
    { root: $("#content"), rootMargin: "120px 0px" },
  );
  for (const target of grids) {
    target
      .querySelectorAll(".tile[data-index]")
      .forEach((tile) => galleryFullObserver.observe(tile));
  }
}

function applyGalleryZoomClasses(
  grid,
  level,
  { syncQuality = true, syncWindow = true, refreshLabels = false } = {},
) {
  /* 换档走的是这条就地改样式的路，不会重新 render：缓存键里的档位
     必须同步改掉，否则切走时会把当前档位的网格存成「标准档」，
     切回来复用出旧档位。 */
  rebaseRenderedContentViewZoom(level);
  const grids = grid ? [grid] : photoLayoutGrids();
  if (!grids.length) return;
  /* 换档时真实网格在旧画面快照下面完成重排。旧格子和新补格子必须在
     同一帧落到目标尺寸，不能让两者分别播放不同的裁切过渡。 */
  setPhotoGridLayoutInstant(true);
  for (const target of grids) {
    for (let n = GALLERY_ZOOM_MIN; n <= GALLERY_ZOOM_MAX; n += 1) {
      target.classList.toggle(`gallery-zoom-${n}`, n === level);
    }
    target.classList.toggle("gallery-square", level < GALLERY_STANDARD_ZOOM);
  }
  applyPhotoGridLayouts({ syncWindow });
  if (syncQuality) setGalleryImageQuality(grids, level);
  syncGalleryGridInteractionState({ refreshLabels });
}

function galleryGridActionLocked() {
  return (
    state.photoZoom < GALLERY_STANDARD_ZOOM ||
    galleryZoomBusy ||
    galleryZoomPending !== 0
  );
}

function syncGalleryGridInteractionState({ refreshLabels = false } = {}) {
  const locked = galleryGridActionLocked();
  document.documentElement.classList.toggle(
    "gallery-grid-action-locked",
    locked,
  );
  if (!refreshLabels) return;
  for (const tile of document.querySelectorAll(
    "#content .photo-grid .tile[data-index]",
  )) {
    const index = Number(tile.dataset.index);
    const item = state.items[index];
    if (item) {
      tile.setAttribute("aria-label", galleryTileAriaLabel(item, index));
    }
  }
}

function galleryZoomFocusFromEvent(event, { anchorItem = false } = {}) {
  const content = $("#content");
  if (
    !content ||
    !event ||
    !Number.isFinite(event.clientX) ||
    !Number.isFinite(event.clientY)
  ) {
    return null;
  }
  const rect = content.getBoundingClientRect();
  if (!anchorItem) {
    return {
      x: Math.max(0, Math.min(rect.width, event.clientX - rect.left)),
      y: Math.max(0, Math.min(rect.height, event.clientY - rect.top)),
    };
  }
  const targetGrid =
    event.target instanceof Element
      ? event.target.closest("#content .photo-grid")
      : null;
  if (!targetGrid) {
    return {
      x: Math.max(0, Math.min(rect.width, event.clientX - rect.left)),
      y: Math.max(0, Math.min(rect.height, event.clientY - rect.top)),
    };
  }
  let bestTile =
    event.target instanceof Element
      ? event.target.closest(".tile[data-index]")
      : null;
  if (!bestTile || !targetGrid.contains(bestTile)) bestTile = null;
  const tileHit = Boolean(bestTile);
  let bestDistance = Infinity;
  for (const tile of bestTile
    ? []
    : targetGrid.querySelectorAll(".tile[data-index]")) {
    const tileRect = tile.getBoundingClientRect();
    const dx = Math.max(
      tileRect.left - event.clientX,
      0,
      event.clientX - tileRect.right,
    );
    const dy = Math.max(
      tileRect.top - event.clientY,
      0,
      event.clientY - tileRect.bottom,
    );
    const distance = Math.hypot(dx, dy);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestTile = tile;
    }
  }
  const tileRect = bestTile?.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(rect.width, event.clientX - rect.left)),
    y: Math.max(0, Math.min(rect.height, event.clientY - rect.top)),
    index: bestTile ? Number(bestTile.dataset.index) : null,
    itemId: bestTile
      ? (state.items[Number(bestTile.dataset.index)]?.id ?? null)
      : null,
    tileHit,
    tileY:
      tileRect && tileRect.height > 0
        ? Math.max(
            0,
            Math.min(1, (event.clientY - tileRect.top) / tileRect.height),
          )
        : 0.5,
  };
}

function galleryZoomFocusFromTile(tile) {
  const content = $("#content");
  if (!tile?.isConnected || !content) return null;
  const rect = tile.getBoundingClientRect();
  const contentRect = content.getBoundingClientRect();
  return {
    x: Math.max(
      0,
      Math.min(
        content.clientWidth,
        rect.left + rect.width / 2 - contentRect.left,
      ),
    ),
    y: Math.max(
      0,
      Math.min(
        content.clientHeight,
        rect.top + rect.height / 2 - contentRect.top,
      ),
    ),
    index: Number(tile.dataset.index),
    itemId: state.items[Number(tile.dataset.index)]?.id ?? null,
    tileHit: true,
    tileY: 0.5,
  };
}

function galleryZoomFocus() {
  if (galleryZoomFocusPoint) return galleryZoomFocusPoint;
  const content = $("#content");
  return content
    ? { x: content.clientWidth / 2, y: content.clientHeight / 2 }
    : null;
}

function preserveGalleryZoomFocus(focus, before, fromLevel, toLevel) {
  const content = $("#content");
  if (!content || !focus) return;
  if (focus.index != null) {
    /* 大图库的窗口化网格以布局盒为准：目标格子可能还没渲染，
       或作为焦点格子留在 DOM 里但位置是旧的。按布局盒定位后
       立刻同步虚拟窗口，保证点中的项目一定出现在可视区域。 */
    const found = virtualPhotoLayoutForIndex(focus.index);
    if (found) {
      const tileY = Number.isFinite(focus.tileY) ? focus.tileY : 0.5;
      content.scrollTop =
        found.gridTop + found.box.y + found.box.height * tileY - focus.y;
      return;
    }
    const tile = document.querySelector(
      `#content .photo-grid .tile[data-index="${focus.index}"]`,
    );
    if (tile?.isConnected) {
      const contentRect = content.getBoundingClientRect();
      const tileRect = tile.getBoundingClientRect();
      const anchorY =
        tileRect.top +
        tileRect.height * (Number.isFinite(focus.tileY) ? focus.tileY : 0.5) -
        contentRect.top;
      content.scrollTop += anchorY - focus.y;
      return;
    }
  }
  const fromScale = GALLERY_LEVEL_SCALE[clampGalleryZoom(fromLevel)] || 1;
  const toScale = GALLERY_LEVEL_SCALE[clampGalleryZoom(toLevel)] || 1;
  const verticalRatio = toScale / fromScale;
  /* 网格按容器宽度换列，横向不会产生额外缩放。纵向使用两档格子的
     目标尺寸比，让点击区域在重排后继续落在指针附近。 */
  content.scrollTop = (before.scrollTop + focus.y) * verticalRatio - focus.y;
}

function cancelGalleryZoomMotion() {
  galleryZoomSeq += 1;
  galleryZoomTarget = state.photoZoom;
  galleryZoomPending = 0;
  galleryZoomBusy = false;
  clearTimeout(galleryWheelSettleTimer);
  clearTimeout(galleryWheelCommitTimer);
  clearTimeout(galleryWheelMouseUnlockTimer);
  galleryWheelSettleTimer = 0;
  galleryWheelCommitTimer = 0;
  galleryWheelMouseUnlockTimer = 0;
  galleryWheelMouseLocked = false;
  galleryWheelMouseDirection = 0;
  galleryWheelMouseLastAt = 0;
  galleryWheelPreviewLog = 0;
  cancelGalleryZoomCrossfade();
  clearGalleryWheelZoomPreview();
  syncGalleryGridInteractionState();
  cancelGalleryRubberBand();
  if (galleryFullObserver) {
    galleryFullObserver.disconnect();
    galleryFullObserver = null;
  }
  stopAllPhotoGridFlips();
}

async function animateGalleryZoomTo(level) {
  const seq = galleryZoomSeq;
  const grids = photoLayoutGrids();
  if (!grids.length || !canZoomGallery()) {
    state.photoZoom = level;
    setGalleryImageQuality(photoLayoutGrids(), level);
    syncGalleryGridInteractionState();
    return;
  }
  const content = $("#content");
  const focus = galleryZoomFocus();
  /* 窗口化网格只渲染视口附近的格子。滚轮的区域缩放无命中项目时，
     先在旧布局里记下指针下方的格子，重排后按同一格子定位，
     避免目标区域在大图库里跳出视口。 */
  if (focus && focus.index == null) {
    const contentRect = content.getBoundingClientRect();
    for (const grid of grids) {
      const layout = virtualPhotoGridLayouts.get(grid);
      if (!layout?.boxes.length) continue;
      const gridRect = grid.getBoundingClientRect();
      const gridTop = content.scrollTop + gridRect.top - contentRect.top;
      const px = focus.x - (gridRect.left - contentRect.left);
      const py = content.scrollTop + focus.y - gridTop;
      let best = null;
      let bestDistance = Infinity;
      // 先按纵坐标二分截取附近行。最近距离超出该带时才需要全量兜底。
      const radius = Math.max(64, virtualPhotoGridRowPitch(grid, layout));
      const nearby = virtualPhotoGridVisibleBoxes(layout, py - radius, py + radius, 0);
      const consider = (box) => {
        const dx = Math.max(box.x - px, 0, px - (box.x + box.width));
        const dy = Math.max(box.y - py, 0, py - (box.y + box.height));
        const distance = dx * dx + dy * dy;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = box;
        }
      };
      for (const box of nearby) consider(box);
      if (bestDistance > radius * radius) {
        for (const box of layout.boxes) consider(box);
      }
      if (best) {
        focus.index = best.index;
        focus.itemId = state.items[best.index]?.id ?? null;
        focus.tileY =
          best.height > 0
            ? Math.max(0, Math.min(1, (py - best.y) / best.height))
            : 0.5;
      }
      break;
    }
  }
  const before = {
    scrollTop: content.scrollTop,
  };
  const fromLevel = state.photoZoom;
  const labelsChanged =
    fromLevel < GALLERY_STANDARD_ZOOM !== level < GALLERY_STANDARD_ZOOM;
  const crossfade = beginGalleryZoomCrossfade(focus);

  state.photoZoom = level;
  applyGalleryZoomClasses(null, level, {
    syncQuality: false,
    syncWindow: false,
    refreshLabels: false,
  });
  preserveGalleryZoomFocus(focus, before, fromLevel, level);
  syncVirtualPhotoGridWindowNow();
  if (labelsChanged) scheduleGalleryLabelRefresh();

  await playGalleryZoomCrossfade(crossfade, fromLevel, level);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  if (seq === galleryZoomSeq && galleryZoomTarget === level) {
    const syncQuality = () => {
      if (seq === galleryZoomSeq && galleryZoomTarget === level) {
        setGalleryImageQuality(photoLayoutGrids(), level);
      }
    };
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(syncQuality, { timeout: 180 });
    } else {
      setTimeout(syncQuality, 0);
    }
  }
}

async function drainGalleryZoom() {
  if (galleryZoomBusy || railMotion) return;
  galleryZoomBusy = true;
  syncGalleryGridInteractionState();
  const seq = ++galleryZoomSeq;
  try {
    while (galleryZoomPending && seq === galleryZoomSeq && !railMotion) {
      const next = clampGalleryZoom(galleryZoomTarget);
      if (next === state.photoZoom) {
        galleryZoomPending = 0;
        break;
      }
      await animateGalleryZoomTo(next);
      if (seq !== galleryZoomSeq) break;
      galleryZoomPending = galleryZoomTarget - state.photoZoom;
    }
  } finally {
    if (seq === galleryZoomSeq) {
      galleryZoomBusy = false;
      syncGalleryGridInteractionState();
      flushPendingUpdate();
    }
  }
}

function requestGalleryZoom(dir, focus = null) {
  if (!dir) return;
  if (focus) {
    const previous = galleryZoomFocusPoint;
    const now = performance.now();
    const continuing =
      galleryZoomBusy ||
      galleryZoomPending !== 0 ||
      (previous &&
        now - (Number(previous.at) || 0) < GALLERY_ZOOM_ANCHOR_HOLD_MS);
    const pointerStayed =
      previous &&
      Number.isFinite(previous.x) &&
      Number.isFinite(previous.y) &&
      Math.hypot(focus.x - previous.x, focus.y - previous.y) < 24;
    /* 动画中会暂时关闭格子命中。连续手势拿不到具体格子时沿用最初
       指针下的照片，避免每一档都重新选择附近格子造成锚点漂移。 */
    if (continuing && pointerStayed && previous.index != null) {
      focus.index = previous.index;
      focus.itemId = previous.itemId;
      focus.tileY = previous.tileY;
    }
    focus.at = now;
    galleryZoomFocusPoint = focus;
  }
  const base = clampGalleryZoom(galleryZoomTarget);
  const next = clampGalleryZoom(base + Math.sign(dir));
  if (next === base) {
    if (base === state.photoZoom && !galleryZoomPending) {
      rubberBandGalleryZoom(Math.sign(dir));
    }
    return;
  }
  galleryZoomTarget = next;
  galleryZoomPending = next - state.photoZoom;
  if (!galleryZoomPending) {
    rubberBandGalleryZoom(Math.sign(dir));
    return;
  }
  drainGalleryZoom();
}

/* 推到缩放边界（最小 / 最大档）时给一下橡皮筋手感：画面朝边界方向轻微
   过冲再弹回，纯视觉缩放，不改档位、不动布局。阻尼缓动与档位模型保持不变。 */
let galleryRubberBandAnims = [];
let galleryRubberBandAt = 0;

function cancelGalleryRubberBand() {
  galleryRubberBandAnims.forEach((anim) => anim.cancel());
  galleryRubberBandAnims = [];
}

function rubberBandGalleryZoom(dir) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const now = performance.now();
  if (now - galleryRubberBandAt < 160) return; /* 狂滚轮时不抖 */
  galleryRubberBandAt = now;
  const grids = photoLayoutGrids();
  if (!grids.length) return;
  cancelGalleryRubberBand();
  const peak = dir > 0 ? 1.03 : 0.97;
  const focus = galleryZoomFocusPoint;
  for (const grid of grids) {
    let origin = "50% 50%";
    if (focus) {
      const rect = grid.getBoundingClientRect();
      origin = `${focus.x - rect.left}px ${focus.y - rect.top}px`;
    }
    grid.style.transformOrigin = origin;
    const anim = grid.animate(
      [
        { transform: "scale(1)" },
        { transform: `scale(${peak})`, offset: 0.35 },
        { transform: "scale(1)" },
      ],
      { duration: 280, easing: PHOTO_GRID_FLIP_EASE },
    );
    anim.onfinish = () => {
      grid.style.transformOrigin = "";
    };
    galleryRubberBandAnims.push(anim);
  }
}

const GALLERY_WHEEL_PREVIEW_SENSITIVITY = 0.007;
const GALLERY_WHEEL_PREVIEW_EASE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const GALLERY_WHEEL_MOUSE_LOCK_MS = 140;
const GALLERY_ZOOM_ANCHOR_HOLD_MS = 700;

function scheduleGalleryWheelMouseUnlock() {
  clearTimeout(galleryWheelMouseUnlockTimer);
  galleryWheelMouseUnlockTimer = window.setTimeout(() => {
    galleryWheelMouseUnlockTimer = 0;
    if (
      performance.now() - galleryWheelMouseLastAt >=
      GALLERY_WHEEL_MOUSE_LOCK_MS
    ) {
      galleryWheelMouseLocked = false;
      galleryWheelMouseDirection = 0;
    }
  }, GALLERY_WHEEL_MOUSE_LOCK_MS);
}

function galleryWheelPreviewTargetHosts() {
  const timeline = $("#content .library-timeline-groups");
  if (timeline) return [timeline];
  return photoLayoutGrids();
}

function galleryWheelNearestLevel(scale) {
  let best = galleryWheelPreviewBaseLevel;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let level = GALLERY_ZOOM_MIN; level <= GALLERY_ZOOM_MAX; level += 1) {
    const distance = Math.abs(GALLERY_LEVEL_SCALE[level] - scale);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = level;
    }
  }
  return best;
}

function galleryWheelAbsoluteScale() {
  const baseScale =
    GALLERY_LEVEL_SCALE[clampGalleryZoom(galleryWheelPreviewBaseLevel)];
  return baseScale * Math.exp(galleryWheelPreviewLog);
}

function cancelGalleryZoomCrossfade(motion = galleryZoomCrossfadeMotion) {
  if (!motion) return;
  if (galleryZoomCrossfadeMotion === motion) {
    galleryZoomCrossfadeMotion = null;
  }
  for (const animation of motion.animations) {
    try {
      animation.cancel();
    } catch {}
  }
  for (const target of motion.targets) {
    if (!target.host?.isConnected) continue;
    target.host.style.transformOrigin = target.origin;
    target.host.style.willChange = target.willChange;
  }
  motion.snapshot?.remove();
}

/* 手势停下时先冻结当前画面，再在同一任务里把真实 DOM 换成目标档位。
   旧层与新层各自围绕同一鼠标锚点做一次相反起点的同向缩放，最后交叉
   到同一个视觉尺寸；浏览器只需要合成 transform / opacity 两条属性。 */
function beginGalleryZoomCrossfade(focus) {
  cancelGalleryZoomCrossfade();
  const content = $("#content");
  const main = content?.closest(".main");
  if (!content?.firstElementChild || !main) return null;
  const contentRect = content.getBoundingClientRect();
  const mainRect = main.getBoundingClientRect();
  const computed = getComputedStyle(content);
  const stage = cloneContentSnapshot(content);
  const snapshot = document.createElement("div");
  snapshot.className = "gallery-zoom-crossfade-snapshot";
  snapshot.setAttribute("aria-hidden", "true");
  snapshot.inert = true;
  snapshot.style.position = "absolute";
  snapshot.style.left = `${contentRect.left - mainRect.left}px`;
  snapshot.style.top = `${contentRect.top - mainRect.top}px`;
  snapshot.style.width = `${contentRect.width}px`;
  snapshot.style.height = `${contentRect.height}px`;
  snapshot.style.zIndex = "18";
  snapshot.style.overflow = "hidden";
  snapshot.style.pointerEvents = "none";
  snapshot.style.contain = "layout paint style";
  snapshot.style.opacity = "1";
  snapshot.style.willChange = "opacity";
  stage.style.position = "absolute";
  stage.style.inset = "0";
  stage.style.width = "100%";
  stage.style.height = "100%";
  stage.style.padding = computed.padding;
  stage.style.transform = "none";
  stage.style.viewTransitionName = "none";
  stage.style.contain = "layout paint style";
  stage.style.willChange = "transform";
  const originX = focus ? focus.x : content.clientWidth / 2;
  const originY = focus ? focus.y : content.clientHeight / 2;
  stage.style.transformOrigin = `${originX.toFixed(2)}px ${originY.toFixed(
    2,
  )}px`;
  snapshot.append(stage);
  main.append(snapshot);
  stage.scrollTop = content.scrollTop;
  stage.scrollLeft = content.scrollLeft;
  const motion = {
    snapshot,
    stage,
    animations: [],
    targets: [],
    started: false,
    focus,
  };
  galleryZoomCrossfadeMotion = motion;
  return motion;
}

function playGalleryZoomCrossfade(
  motion,
  fromLevel,
  toLevel,
  previewScale = 1,
) {
  if (
    !motion ||
    galleryZoomCrossfadeMotion !== motion ||
    !motion.snapshot?.isConnected
  ) {
    if (motion) cancelGalleryZoomCrossfade(motion);
    return Promise.resolve();
  }
  const content = $("#content");
  if (!content) {
    cancelGalleryZoomCrossfade(motion);
    return Promise.resolve();
  }
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const fromScale = GALLERY_LEVEL_SCALE[clampGalleryZoom(fromLevel)] || 1;
  const toScale = GALLERY_LEVEL_SCALE[clampGalleryZoom(toLevel)] || 1;
  const relativeScale = Math.max(0.001, toScale / fromScale);
  const visualScale =
    Number.isFinite(previewScale) && previewScale > 0 ? previewScale : 1;
  const outgoingEndScale = relativeScale / visualScale;
  const incomingStartScale = visualScale / relativeScale;
  const contentRect = content.getBoundingClientRect();
  const snapshots = [motion.snapshot];
  const outgoingFrames = reducedMotion
    ? [{ opacity: 1 }, { opacity: 0 }]
    : [
        { opacity: 1, offset: 0 },
        { opacity: 1, offset: 0.58 },
        {
          opacity: 0,
          offset: 1,
        },
      ];
  const duration = reducedMotion ? GALLERY_ZOOM_REDUCED_MS : GALLERY_ZOOM_MS;
  snapshots.push(
    motion.snapshot.animate(outgoingFrames, {
      duration,
      easing: PHOTO_GRID_FLIP_EASE,
      fill: "both",
    }),
  );
  if (!reducedMotion && motion.stage) {
    snapshots.push(
      motion.stage.animate(
        [
          { transform: "scale(1)" },
          { transform: `scale(${outgoingEndScale.toFixed(6)})` },
        ],
        {
          duration,
          easing: PHOTO_GRID_FLIP_EASE,
          fill: "both",
        },
      ),
    );
  }

  const targets = galleryWheelPreviewTargetHosts();
  for (const host of targets) {
    if (!host?.isConnected) continue;
    const rect = host.getBoundingClientRect();
    const originX = `${
      Number.isFinite(motion.focus?.x)
        ? motion.focus.x + contentRect.left - rect.left
        : rect.width / 2
    }px`;
    const originY = `${
      Number.isFinite(motion.focus?.y)
        ? motion.focus.y + contentRect.top - rect.top
        : rect.height / 2
    }px`;
    const target = {
      host,
      origin: host.style.transformOrigin,
      willChange: host.style.willChange,
    };
    motion.targets.push(target);
    host.style.transformOrigin = `${originX} ${originY}`;
    host.style.willChange = "transform, opacity";
    const incomingMidScale = 1 + (incomingStartScale - 1) * 0.42;
    const incomingFrames = reducedMotion
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [
          {
            opacity: 0,
            transform: `scale(${incomingStartScale.toFixed(6)})`,
            offset: 0,
          },
          {
            opacity: 0,
            transform: `scale(${incomingMidScale.toFixed(6)})`,
            offset: 0.48,
          },
          { opacity: 1, transform: "scale(1)", offset: 1 },
        ];
    snapshots.push(
      host.animate(incomingFrames, {
        duration,
        easing: PHOTO_GRID_FLIP_EASE,
        fill: "both",
      }),
    );
  }
  motion.animations = snapshots;
  motion.started = true;
  return Promise.allSettled(
    snapshots.map((animation) => animation.finished),
  ).then(() => {
    if (galleryZoomCrossfadeMotion === motion) {
      cancelGalleryZoomCrossfade(motion);
    }
  });
}

function clearGalleryWheelZoomPreview() {
  const entries = galleryWheelPreviewHosts;
  galleryWheelPreviewHosts = [];
  galleryWheelPreviewActive = false;
  document.documentElement.classList.remove("gallery-wheel-zooming");
  for (const entry of entries) {
    entry.host.style.transition = "none";
    entry.host.style.transform = entry.transform;
    entry.host.style.transformOrigin = entry.origin;
    entry.host.style.willChange = entry.willChange;
  }
  if (entries.length) {
    requestAnimationFrame(() => {
      for (const entry of entries) {
        entry.host.style.transition = entry.transition;
        entry.host.style.willChange = entry.willChange;
      }
    });
  }
}

function beginGalleryWheelZoomPreview(focus) {
  if (galleryWheelPreviewActive) return;
  const content = $("#content");
  if (!content) return;
  const contentRect = content.getBoundingClientRect();
  const hosts = galleryWheelPreviewTargetHosts();
  galleryWheelPreviewActive = true;
  galleryWheelPreviewHosts = hosts.map((host) => {
    const rect = host.getBoundingClientRect();
    const originX = focus
      ? focus.x + contentRect.left - rect.left
      : rect.width / 2;
    const originY = focus
      ? focus.y + contentRect.top - rect.top
      : rect.height / 2;
    return {
      host,
      origin: `${originX.toFixed(2)}px ${originY.toFixed(2)}px`,
      transition: host.style.transition,
      transform: host.style.transform,
      willChange: host.style.willChange,
    };
  });
  document.documentElement.classList.add("gallery-wheel-zooming");
  for (const entry of galleryWheelPreviewHosts) {
    entry.host.style.transformOrigin = entry.origin;
    entry.host.style.willChange = "transform";
    entry.host.style.transition = `transform 48ms linear`;
  }
}

function applyGalleryWheelZoomPreview(scale, { snap = false } = {}) {
  if (!galleryWheelPreviewActive) return;
  for (const entry of galleryWheelPreviewHosts) {
    entry.host.style.transition = snap
      ? `transform 72ms ${GALLERY_WHEEL_PREVIEW_EASE}`
      : "transform 48ms linear";
    entry.host.style.transform = `scale(${scale.toFixed(5)})`;
  }
}

function updateGalleryWheelZoomPreview(event, focus) {
  if (!galleryWheelPreviewActive) {
    galleryWheelPreviewBaseLevel = state.photoZoom;
    galleryWheelPreviewLog = 0;
    galleryWheelPreviewFocus = focus;
    beginGalleryWheelZoomPreview(focus);
  }
  const unit = event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 400 : 1;
  const sensitivity = GALLERY_WHEEL_PREVIEW_SENSITIVITY * 1.7;
  galleryWheelPreviewLog += -event.deltaY * unit * sensitivity;
  const baseScale =
    GALLERY_LEVEL_SCALE[clampGalleryZoom(galleryWheelPreviewBaseLevel)];
  const minScale = GALLERY_LEVEL_SCALE[GALLERY_ZOOM_MIN] / baseScale;
  const maxScale = GALLERY_LEVEL_SCALE[GALLERY_ZOOM_MAX] / baseScale;
  const minLog = Math.log(minScale);
  const maxLog = Math.log(maxScale);
  galleryWheelPreviewLog = Math.max(
    minLog,
    Math.min(maxLog, galleryWheelPreviewLog),
  );
  const visualScale = Math.exp(galleryWheelPreviewLog);
  const target = galleryWheelNearestLevel(baseScale * visualScale);
  galleryZoomTarget = target;
  galleryZoomPending = 0;
  applyGalleryWheelZoomPreview(visualScale);
  scheduleGalleryWheelZoomCommit();
}

function scheduleGalleryWheelZoomCommit() {
  clearTimeout(galleryWheelSettleTimer);
  clearTimeout(galleryWheelCommitTimer);
  galleryWheelSettleTimer = window.setTimeout(() => {
    galleryWheelSettleTimer = 0;
    if (!galleryWheelPreviewActive) return;
    void commitGalleryWheelZoom();
  }, GALLERY_WHEEL_GESTURE_IDLE_MS);
}

async function commitGalleryWheelZoom() {
  if (!galleryWheelPreviewActive) return;
  const content = $("#content");
  const fromLevel = state.photoZoom;
  const toLevel = galleryWheelNearestLevel(galleryWheelAbsoluteScale());
  const focus = galleryWheelPreviewFocus;
  if (railMotion) {
    clearGalleryWheelZoomPreview();
    galleryZoomFocusPoint = focus;
    galleryZoomTarget = toLevel;
    galleryZoomPending = toLevel - fromLevel;
    return;
  }
  if (!content || toLevel === fromLevel) {
    galleryZoomTarget = fromLevel;
    applyGalleryWheelZoomPreview(1, { snap: true });
    galleryWheelCommitTimer = window.setTimeout(() => {
      galleryWheelCommitTimer = 0;
      if (!galleryWheelPreviewActive) return;
      clearGalleryWheelZoomPreview();
      galleryWheelPreviewLog = 0;
      galleryWheelPreviewFocus = null;
    }, 130);
    return;
  }
  const seq = ++galleryZoomSeq;
  galleryZoomBusy = true;
  galleryZoomTarget = toLevel;
  galleryZoomPending = 0;
  const before = { scrollTop: content.scrollTop };
  const previewScale = Math.exp(galleryWheelPreviewLog);
  const crossfade = beginGalleryZoomCrossfade(focus);
  clearGalleryWheelZoomPreview();
  state.photoZoom = toLevel;
  applyGalleryZoomClasses(null, toLevel, {
    syncQuality: false,
    syncWindow: false,
    refreshLabels: false,
  });
  preserveGalleryZoomFocus(focus, before, fromLevel, toLevel);
  syncVirtualPhotoGridWindowNow();
  syncGalleryGridInteractionState();
  try {
    await playGalleryZoomCrossfade(crossfade, fromLevel, toLevel, previewScale);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    if (seq !== galleryZoomSeq) return;
    setGalleryImageQuality(photoLayoutGrids(), toLevel);
  } finally {
    if (seq === galleryZoomSeq) {
      galleryZoomBusy = false;
      galleryWheelPreviewLog = 0;
      galleryWheelPreviewFocus = null;
      syncGalleryGridInteractionState();
      if (galleryZoomPending) drainGalleryZoom();
      else flushPendingUpdate();
    }
  }
}

function handleGalleryWheel(e) {
  if (!e.ctrlKey || e.metaKey || e.altKey) return;
  if (menuOpen || pickerOpen || askOpen || shortcutsOpen) return;
  if (!canZoomGallery()) return;
  const content = $("#content");
  if (!(e.target instanceof Node) || !content.contains(e.target)) return;
  if (!content.querySelector(".photo-grid")) return;

  e.preventDefault();
  e.stopPropagation();
  const pinch = galleryWheelIsPinch(e);
  const dir = -Math.sign(e.deltaY);
  if (pinch) {
    if (galleryZoomBusy || galleryZoomPending !== 0) return;
  } else {
    if (!dir) return;
    // 只从上一次实际响应开始计时，连续滚动不会延长等待时间。
    const now = performance.now();
    if (
      galleryWheelMouseLocked &&
      dir === galleryWheelMouseDirection &&
      now - galleryWheelMouseLastAt < GALLERY_WHEEL_MOUSE_LOCK_MS
    ) return;
    galleryWheelMouseDirection = dir;
    galleryWheelMouseLocked = true;
    galleryWheelMouseLastAt = now;
    scheduleGalleryWheelMouseUnlock();
  }

  cancelAlbumWheelScroll();
  cancelGalleryRubberBand();
  stopAllPhotoGridFlips();
  const focus = galleryZoomFocusFromEvent(e, { anchorItem: true });
  if (!pinch) {
    if (galleryWheelPreviewActive) clearGalleryWheelZoomPreview();
    // 反向时从当前档位开始，丢弃尚未播放的同向目标。
    if (galleryZoomBusy && (galleryZoomTarget - state.photoZoom) * dir < 0) {
      galleryZoomTarget = state.photoZoom;
      galleryZoomPending = 0;
    }
    requestGalleryZoom(dir, focus);
    return;
  }
  updateGalleryWheelZoomPreview(e, focus);
}

$("#content").addEventListener("wheel", handleGalleryWheel, { passive: false });
$("#content").addEventListener(
  "wheel",
  (event) => {
    if (
      !state.filmstrip ||
      (filmstripPosition !== "top" && filmstripPosition !== "bottom")
    )
      return;
    if (!event.target.closest("[data-filmstrip-strip]")) return;
    if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
    event.preventDefault();
    event.stopPropagation();
    const track = event.target.closest("[data-filmstrip-strip]");
    const unit =
      event.deltaMode === 1
        ? ALBUM_WHEEL_SMOOTHING.lineHeightPx
        : event.deltaMode === 2
          ? track.clientWidth
          : 1;
    scrollHorizontalFilmstripByWheel(track, event.deltaY * unit);
  },
  { passive: false },
);
$("#content").addEventListener(
  "wheel",
  (event) => {
    if (!state.filmstrip || !event.target.closest("[data-filmstrip-stage]"))
      return;
    const media = $("[data-filmstrip-media]");
    if (!media?.querySelector(".filmstrip-photo, .filmstrip-video")) return;
    event.preventDefault();
    event.stopPropagation();
    const factor = Math.exp(-event.deltaY * 0.0015);
    const next = Math.max(0.25, Math.min(8, state.filmstripZoom * factor));
    if (Math.abs(next - state.filmstripZoom) < 0.001) return;
    state.filmstripZoom = next;
    if (next <= 1) {
      state.filmstripPanX = 0;
      state.filmstripPanY = 0;
    }
    applyFilmstripMediaTransform();
  },
  { passive: false },
);

const horizontalFilmstripScrollMotions = new WeakMap();
const horizontalFilmstripWheelMotions = new WeakMap();

function stopHorizontalFilmstripScrollMotion(track) {
  const motion = horizontalFilmstripScrollMotions.get(track);
  if (!motion) return;
  if (motion.frame) cancelAnimationFrame(motion.frame);
  if (track.isConnected) track.style.scrollBehavior = motion.scrollBehavior;
  horizontalFilmstripScrollMotions.delete(track);
}

function stopHorizontalFilmstripWheelMotion(track) {
  const motion = horizontalFilmstripWheelMotions.get(track);
  if (!motion) return;
  if (motion.frame) cancelAnimationFrame(motion.frame);
  if (track.isConnected) track.style.scrollBehavior = motion.scrollBehavior;
  horizontalFilmstripWheelMotions.delete(track);
}

function scrollHorizontalFilmstripByWheel(track, delta) {
  if (!track?.isConnected || !Number.isFinite(delta) || !delta) return;
  stopHorizontalFilmstripScrollMotion(track);
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    stopHorizontalFilmstripWheelMotion(track);
    track.scrollLeft += delta;
    return;
  }

  let motion = horizontalFilmstripWheelMotions.get(track);
  if (!motion) {
    motion = {
      pending: 0,
      frame: 0,
      lastTime: null,
      scrollBehavior: track.style.scrollBehavior,
    };
    horizontalFilmstripWheelMotions.set(track, motion);
  }
  if (motion.pending * delta < 0) motion.pending = 0;
  motion.pending += delta;
  track.style.scrollBehavior = "auto";
  if (motion.frame) return;

  const step = (timestamp) => {
    if (
      horizontalFilmstripWheelMotions.get(track) !== motion ||
      !track.isConnected
    ) {
      stopHorizontalFilmstripWheelMotion(track);
      return;
    }
    motion.frame = 0;
    const elapsed =
      motion.lastTime == null
        ? 1000 / 60
        : Math.min(
            ALBUM_WHEEL_SMOOTHING.maxFrameMs,
            Math.max(0, timestamp - motion.lastTime),
          );
    motion.lastTime = timestamp;
    const factor =
      1 - Math.exp(-elapsed / ALBUM_WHEEL_SMOOTHING.timeConstantMs);
    let amount = motion.pending * factor;
    const remaining = motion.pending - amount;
    if (Math.abs(remaining) < ALBUM_WHEEL_SMOOTHING.restDistancePx) {
      amount = motion.pending;
      motion.pending = 0;
    } else {
      motion.pending = remaining;
    }

    const max = Math.max(0, track.scrollWidth - track.clientWidth);
    const before = track.scrollLeft;
    track.scrollLeft = Math.max(0, Math.min(max, before + amount));
    const blocked =
      Math.abs(track.scrollLeft - before) < 0.01 &&
      Math.sign(amount) === Math.sign(motion.pending);
    if (blocked) motion.pending = 0;
    if (motion.pending) {
      motion.frame = requestAnimationFrame(step);
      return;
    }
    stopHorizontalFilmstripWheelMotion(track);
  };

  motion.frame = requestAnimationFrame(step);
}

function startHorizontalFilmstripScrollInertia(
  track,
  velocity,
  scrollBehavior,
) {
  stopHorizontalFilmstripWheelMotion(track);
  stopHorizontalFilmstripScrollMotion(track);
  const speed = Math.abs(velocity);
  if (
    !track?.isConnected ||
    speed < PHOTO_WALL_INERTIA.minSpeed ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    if (track) track.style.scrollBehavior = scrollBehavior;
    return;
  }

  const max = Math.max(0, track.scrollWidth - track.clientWidth);
  const motion = {
    frame: 0,
    origin: track.scrollLeft,
    amplitude:
      Math.min(speed, PHOTO_WALL_INERTIA.maxSpeed) * PHOTO_WALL_INERTIA.power,
    direction: Math.sign(velocity),
    scrollBehavior,
    startedAt: null,
  };
  track.style.scrollBehavior = "auto";

  const step = (timestamp) => {
    if (
      horizontalFilmstripScrollMotions.get(track) !== motion ||
      !track.isConnected
    ) {
      stopHorizontalFilmstripScrollMotion(track);
      return;
    }
    if (motion.startedAt == null) {
      motion.startedAt = timestamp;
      motion.frame = requestAnimationFrame(step);
      return;
    }
    motion.frame = 0;
    const elapsed = Math.max(0, timestamp - motion.startedAt);
    const remaining = -motion.amplitude * Math.exp(-elapsed / 280);
    const distance = motion.amplitude + remaining;
    const before = track.scrollLeft;
    const next = Math.max(
      0,
      Math.min(max, motion.origin + distance * motion.direction),
    );
    const atEdge = Math.abs(next - before) < 0.01;
    track.scrollLeft = next;
    if (Math.abs(remaining) > PHOTO_WALL_INERTIA.restDelta && !atEdge) {
      motion.frame = requestAnimationFrame(step);
      return;
    }
    stopHorizontalFilmstripScrollMotion(track);
  };

  horizontalFilmstripScrollMotions.set(track, motion);
  motion.frame = requestAnimationFrame(step);
}

let filmstripPanDrag = null;
let filmstripStripDrag = null;
let filmstripStripClickGuardUntil = 0;
$("#content").addEventListener("pointerdown", (event) => {
  if (!state.filmstrip || !event.target.closest("[data-filmstrip-media]"))
    return;
  const media = $("[data-filmstrip-media]");
  if (!media?.querySelector(".filmstrip-photo, .filmstrip-video")) return;
  const bounds = clampFilmstripPan();
  if (bounds.x <= 0.5 && bounds.y <= 0.5) return;
  event.preventDefault();
  filmstripPanDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    panX: state.filmstripPanX,
    panY: state.filmstripPanY,
  };
  media.classList.add("is-panning");
  try {
    media.setPointerCapture(event.pointerId);
  } catch {}
});
$("#content").addEventListener("pointermove", (event) => {
  if (!filmstripPanDrag || event.pointerId !== filmstripPanDrag.pointerId)
    return;
  event.preventDefault();
  state.filmstripPanX =
    filmstripPanDrag.panX + event.clientX - filmstripPanDrag.startX;
  state.filmstripPanY =
    filmstripPanDrag.panY + event.clientY - filmstripPanDrag.startY;
  applyFilmstripMediaTransform();
});
const endFilmstripPan = (event) => {
  if (!filmstripPanDrag || event.pointerId !== filmstripPanDrag.pointerId)
    return;
  const media = $("[data-filmstrip-media]");
  media?.classList.remove("is-panning");
  try {
    media?.releasePointerCapture(event.pointerId);
  } catch {}
  filmstripPanDrag = null;
};
$("#content").addEventListener("pointerup", endFilmstripPan);
$("#content").addEventListener("pointercancel", endFilmstripPan);
$("#content").addEventListener("pointerdown", (event) => {
  if (!state.filmstrip || (event.button != null && event.button !== 0)) return;
  const strip = event.target.closest("[data-filmstrip-strip]");
  if (
    !strip ||
    strip.closest(".filmstrip-strip-wrap")?.classList.contains("is-vertical") ||
    !event.target.closest(".filmstrip-thumb")
  )
    return;
  stopHorizontalFilmstripWheelMotion(strip);
  stopHorizontalFilmstripScrollMotion(strip);
  const scrollBehavior = strip.style.scrollBehavior;
  strip.style.scrollBehavior = "auto";
  filmstripStripDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    scrollLeft: strip.scrollLeft,
    scrollBehavior,
    lastX: event.clientX,
    lastTime: performance.now(),
    velocity: 0,
    moved: false,
  };
});
$("#content").addEventListener("pointermove", (event) => {
  if (!filmstripStripDrag || event.pointerId !== filmstripStripDrag.pointerId)
    return;
  const dx = event.clientX - filmstripStripDrag.startX;
  const dy = event.clientY - filmstripStripDrag.startY;
  const now = performance.now();
  const elapsed = now - filmstripStripDrag.lastTime;
  if (elapsed > 0) {
    const sample =
      (-(event.clientX - filmstripStripDrag.lastX) / Math.max(1, elapsed)) *
      1000;
    filmstripStripDrag.velocity +=
      (sample - filmstripStripDrag.velocity) * 0.55;
  }
  filmstripStripDrag.lastX = event.clientX;
  filmstripStripDrag.lastTime = now;
  if (
    !filmstripStripDrag.moved &&
    Math.abs(dx) > 5 &&
    Math.abs(dx) > Math.abs(dy)
  ) {
    filmstripStripDrag.moved = true;
    const strip = $("[data-filmstrip-strip]");
    strip?.classList.add("is-dragging");
    try {
      strip?.setPointerCapture(event.pointerId);
    } catch {}
  }
  if (!filmstripStripDrag.moved) return;
  event.preventDefault();
  const strip = $("[data-filmstrip-strip]");
  if (!strip) return;
  const before = strip.scrollLeft;
  strip.scrollLeft = filmstripStripDrag.scrollLeft - dx;
  if (Math.abs(strip.scrollLeft - before) < 0.01) {
    filmstripStripDrag.velocity = 0;
  }
});
const endFilmstripStripDrag = (event) => {
  if (!filmstripStripDrag || event.pointerId !== filmstripStripDrag.pointerId)
    return;
  const finished = filmstripStripDrag;
  filmstripStripDrag = null;
  const strip = $("[data-filmstrip-strip]");
  strip?.classList.remove("is-dragging");
  try {
    strip?.releasePointerCapture(event.pointerId);
  } catch {}
  if (finished.moved) {
    const now = performance.now();
    const stale = now - finished.lastTime > PHOTO_WALL_INERTIA.staleReleaseMs;
    filmstripStripClickGuardUntil =
      now + (event.type === "pointercancel" || stale ? 180 : 280);
    if (strip) {
      startHorizontalFilmstripScrollInertia(
        strip,
        stale || event.type === "pointercancel" ? 0 : finished.velocity,
        finished.scrollBehavior,
      );
    }
  } else if (strip) {
    strip.style.scrollBehavior = finished.scrollBehavior;
  }
};
$("#content").addEventListener("pointerup", endFilmstripStripDrag);
$("#content").addEventListener("pointercancel", endFilmstripStripDrag);
$("#content").addEventListener("dblclick", (event) => {
  const transformed =
    Math.abs(state.filmstripZoom - 1) > 0.001 ||
    Math.abs(state.filmstripPanX) > 0.5 ||
    Math.abs(state.filmstripPanY) > 0.5;
  if (
    !state.filmstrip ||
    !transformed ||
    event.target.closest("[data-filmstrip-video-controls]") ||
    !event.target.closest("[data-filmstrip-media]")
  ) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  clearTimeout(filmstripVideoClickTimer);
  filmstripVideoClickTimer = 0;
  resetFilmstripMediaZoom();
});

/* 右上角「⋯」和「完成」左侧的「＋」共用这一张下拉菜单：
   先把它摆到按钮旁边（默认贴住工具栏那条分隔线往下展开），再让面板从按钮中心弹开。 */
