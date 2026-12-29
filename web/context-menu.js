
let contextItemIndex = -1;
let contextTile = null;
let contextCloseTimer = null;
let contextSourceAnim = null;
let contextMenuAnim = null;
let contextCloseWaiters = [];
let contextSourceStart = null;
let contextSourceTarget = null;
let contextMenuTargetPlacement = null;
let contextMenuStartPlacement = null;
let pendingContextDateOrderRefresh = null;
let contextMotionToken = 0;
let contextSourceImg = null;
let contextSourceVideo = null;
let contextPointerX = 0;
let contextPointerY = 0;
let contextCropSession = false;
let contextCropDrag = null;
let contextCropSaving = false;
let contextCropPositionFrame = 0;
let contextCropCloseAnim = null;
let contextCropFrameState = { x: 0.5, y: 0.5, size: 1 };
let contextCropOriginalState = { x: 0.5, y: 0.5, size: 1 };
let contextCropConfirmAnim = null;
let contextCropImageRect = null;

function trackContextPointer(e) {
  if (!contextMenuOpen && !contextCloseTimer) return;
  contextPointerX = e.clientX;
  contextPointerY = e.clientY;
}

document.addEventListener("pointermove", trackContextPointer, {
  passive: true,
});
document.addEventListener("pointerdown", trackContextPointer, {
  passive: true,
});

const CONTEXT_PREVIEW_MOTION_MS = 400;
const CONTEXT_RETURN_MS = 300;
const CONTEXT_PREVIEW_EASING = "cubic-bezier(0.28, 0.12, 0.24, 1)";

// One damped response for every edge of the photo and its companion.
// Taper the residual displacement to zero so the last frame settles at rest.
function contextPreviewProgress(t, opening) {
  const decay = opening ? 6.5 : 7.2;
  const phase = 5.1 * t;
  const displacement = opening
    ? Math.cos(phase) + (decay / 5.1) * Math.sin(phase)
    : 1 + decay * t;
  const tail = Math.min(1, (1 - t) / 0.3);
  return 1 - Math.exp(-decay * t) * displacement * tail * tail * (3 - 2 * tail);
}

function animateContextPreview(source, from, to, base, duration, opening, cardOpacity = null) {
  const frames = [];
  const media = [];
  const steps = duration ? 60 : 1;
  for (let i = 0; i <= steps; i++) {
    const progress = contextPreviewProgress(i / steps, opening);
    const mix = key => from[key] + (to[key] - from[key]) * progress;
    const x = mix("width") / base.width;
    const y = mix("height") / base.height;
    const cover = Math.max(x, y);
    const dx = mix("left") - base.left;
    const dy = mix("top") - base.top;
    frames.push({
      transform: `translate3d(${dx}px, ${dy}px, 0) scale(${x}, ${y})`,
    });
    if (cardOpacity !== null) {
      frames[i].opacity = opening ? Math.min(1, progress) : cardOpacity * (1 - progress);
      continue;
    }
    media.push({ transform: `scale(${cover / x}, ${cover / y})` });
  }
  const timing = { duration, fill: "both" };
  const motion = source.animate(frames, timing);
  if (cardOpacity !== null) return motion;
  const children = Array.from(source.children, node => node.animate(media, timing));
  motion.oncancel = () => children.forEach(anim => anim.cancel());
  return motion;
}
const CONTEXT_BACKDROP_BLUR_MAX_ITEMS = 1200;
const CONTEXT_MENU_STANDARD_WIDTH = 208;
const CONTEXT_MENU_ENGLISH_WIDTH = 248;

function invalidateContextMotion() {
  contextMotionToken += 1;
}

function resolveContextCloseWaiters() {
  const waiters = contextCloseWaiters;
  contextCloseWaiters = [];
  for (const resolve of waiters) resolve();
}

function waitForContextClose() {
  return new Promise((resolve) => contextCloseWaiters.push(resolve));
}

/* 预览框自身会从缩略图的方形逐步展开成照片原始比例。图片始终按
   object-fit: cover 铺满当前预览框，由外框尺寸变化完成裁切过渡；不能
   跟着外框做非等比 transform，否则横竖缩放比例不同会把照片压扁。 */
function layoutContextSourceImage() {
  const img = contextSourceImg;
  const source = $("#contextSource");
  if (!img?.isConnected || !source) return;
  img.style.width = "100%";
  img.style.height = "100%";
  img.style.objectFit = "cover";
  img.style.transform = "none";
}

/* 信息卡要和照片使用同一个整体缩放进度，而不是各自按宽度算一个比例。
   两个方向缩放比的几何平均值对应整体面积变化，卡片只做等比缩放。 */
function contextDetailCompanionScale(startRect, targetRect) {
  const scaleX =
    Number(startRect?.width) / Math.max(1, Number(targetRect?.width) || 1);
  const scaleY =
    Number(startRect?.height) / Math.max(1, Number(targetRect?.height) || 1);
  if (!Number.isFinite(scaleX) || !Number.isFinite(scaleY)) return 0.92;
  return Math.min(0.96, Math.max(0.05, Math.sqrt(scaleX * scaleY)));
}

/* 从最终摆位反推卡片位于照片哪一侧。上下摆位在原摆位函数中不带 side，
   因此在动画开始前单独判定，后续进入和退出都锁定同一侧。 */
function contextDetailPlacementSide(photoRect, cardRect, preferredSide = "") {
  if (cardRect?.side === "left" || cardRect?.side === "right") {
    return cardRect.side;
  }
  const photoRight = photoRect.left + photoRect.width;
  const photoBottom = photoRect.top + photoRect.height;
  const cardRight = cardRect.left + cardRect.width;
  const cardBottom = cardRect.top + cardRect.height;
  if (cardRect.top >= photoBottom - 0.5) return "bottom";
  if (cardBottom <= photoRect.top + 0.5) return "top";
  if (cardRect.left >= photoRight - 0.5) return "right";
  if (cardRight <= photoRect.left + 0.5) return "left";
  /* 极宽 / 极高的项目在窄空间里可能让卡片与照片重叠。此时仍按两张
     卡片的中心偏移选择主方向，确保展开和收回都有稳定的跟随侧。 */
  const photoCenterX = photoRect.left + photoRect.width / 2;
  const photoCenterY = photoRect.top + photoRect.height / 2;
  const cardCenterX = cardRect.left + cardRect.width / 2;
  const cardCenterY = cardRect.top + cardRect.height / 2;
  const dx = cardCenterX - photoCenterX;
  const dy = cardCenterY - photoCenterY;
  if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 0.5) {
    return dx < 0 ? "left" : "right";
  }
  if (Math.abs(dy) > 0.5) return dy < 0 ? "top" : "bottom";
  return preferredSide === "left" || preferredSide === "right"
    ? preferredSide
    : "right";
}

/* 卡片起始画面由照片起始矩形推导：保持固定间距和同一侧，并按与照片
   相同的整体比例缩放。这样两张卡片共享首尾几何关系，缩放过程不会漂移。 */
function contextDetailCardStartPlacement(
  photoRect,
  targetPhotoRect,
  cardRect,
  side,
  scale,
) {
  const cardWidth = Number(cardRect.width) * scale;
  const cardHeight = Number(cardRect.height) * scale;
  const photoCenterX = photoRect.left + photoRect.width / 2;
  const targetPhotoCenterX = targetPhotoRect.left + targetPhotoRect.width / 2;
  const cardCenterX = cardRect.left + cardRect.width / 2;
  const leftCenter =
    photoCenterX + (cardCenterX - targetPhotoCenterX) * scale - cardWidth / 2;
  const alignedTop =
    photoRect.top + (cardRect.top - targetPhotoRect.top) * scale;
  if (side === "right") {
    return {
      left: photoRect.left + photoRect.width + CONTEXT_DETAIL_GAP,
      top: alignedTop,
    };
  }
  if (side === "left") {
    return {
      left:
        photoRect.left - CONTEXT_DETAIL_GAP - Number(cardRect.width) * scale,
      top: alignedTop,
    };
  }
  if (side === "bottom") {
    return {
      left: leftCenter,
      top: photoRect.top + photoRect.height + CONTEXT_DETAIL_GAP,
    };
  }
  if (side === "top") {
    return {
      left: leftCenter,
      top: photoRect.top - CONTEXT_DETAIL_GAP - Number(cardRect.height) * scale,
    };
  }
  return null;
}

function hideContextCrop() {
  contextCropSession = false;
  contextCropDrag = null;
  contextCropImageRect = null;
  contextCropConfirmAnim?.cancel();
  contextCropConfirmAnim = null;
  contextCropCloseAnim?.cancel();
  contextCropCloseAnim = null;
  if (contextCropPositionFrame) {
    cancelAnimationFrame(contextCropPositionFrame);
    contextCropPositionFrame = 0;
  }
  $("#contextCropLayer")?.setAttribute("hidden", "");
  $("#contextCropLayer")?.setAttribute("aria-hidden", "true");
  $("#contextCropFrame")?.classList.remove(
    "is-visible",
    "is-dragging",
    "is-confirming",
  );
}

function animateContextCropClose(target) {
  const scene = $("#contextScene");
  const frame = $("#contextCropFrame");
  if (!contextCropSession || !scene || !frame || !target) return null;
  const sceneRect = scene.getBoundingClientRect();
  const liveRect = frame.getBoundingClientRect();
  const shortEdge = Math.min(target.width, target.height);
  const targetSide = shortEdge * contextCropFrameState.size;
  const targetLeft =
    target.left + contextCropFrameState.x * target.width - targetSide / 2;
  const targetTop =
    target.top + contextCropFrameState.y * target.height - targetSide / 2;
  contextCropCloseAnim?.cancel();
  contextCropCloseAnim = frame.animate(
    [
      {
        left: `${liveRect.left - sceneRect.left}px`,
        top: `${liveRect.top - sceneRect.top}px`,
        width: `${liveRect.width}px`,
        height: `${liveRect.height}px`,
        opacity: 1,
      },
      {
        left: `${targetLeft}px`,
        top: `${targetTop}px`,
        width: `${targetSide}px`,
        height: `${targetSide}px`,
        opacity: 0,
      },
    ],
    {
      duration: 380,
      easing: "cubic-bezier(0.4, 0, 0.2, 1)",
      fill: "forwards",
    },
  );
  return contextCropCloseAnim;
}

function layoutContextCropFrame() {
  contextCropPositionFrame = 0;
  if (!contextCropSession) return;
  const scene = $("#contextScene");
  const source = $("#contextSource");
  const frame = $("#contextCropFrame");
  if (!scene || !source || !frame) return;
  const sceneRect = scene.getBoundingClientRect();
  const sourceRect = source.getBoundingClientRect();
  if (sourceRect.width < 2 || sourceRect.height < 2) return;

  const imageRect = {
    left: sourceRect.left - sceneRect.left,
    top: sourceRect.top - sceneRect.top,
    width: sourceRect.width,
    height: sourceRect.height,
  };
  const shortEdge = Math.min(imageRect.width, imageRect.height);
  const side = Math.min(
    shortEdge,
    Math.max(shortEdge * 0.5, shortEdge * contextCropFrameState.size),
  );
  let centerX = imageRect.left + contextCropFrameState.x * imageRect.width;
  let centerY = imageRect.top + contextCropFrameState.y * imageRect.height;
  centerX = Math.min(
    imageRect.left + imageRect.width - side / 2,
    Math.max(imageRect.left + side / 2, centerX),
  );
  centerY = Math.min(
    imageRect.top + imageRect.height - side / 2,
    Math.max(imageRect.top + side / 2, centerY),
  );

  frame.style.left = `${centerX - side / 2}px`;
  frame.style.top = `${centerY - side / 2}px`;
  frame.style.width = `${side}px`;
  frame.style.height = `${side}px`;
  contextCropFrameState = {
    x: (centerX - imageRect.left) / imageRect.width,
    y: (centerY - imageRect.top) / imageRect.height,
    size: side / shortEdge,
  };
  contextCropImageRect = imageRect;
}

function showContextCrop(item) {
  if (!contextMenuOpen || !item || item.kind !== "photo") return;
  contextCropSession = true;
  contextCropConfirmAnim?.cancel();
  contextCropConfirmAnim = null;
  contextCropFrameState = photoWallCropForItem(item);
  contextCropOriginalState = { ...contextCropFrameState };
  const layer = $("#contextCropLayer");
  const frame = $("#contextCropFrame");
  if (!layer || !frame) return;
  layer.hidden = false;
  layer.setAttribute("aria-hidden", "false");
  frame.classList.remove("is-visible", "is-confirming");
  requestAnimationFrame(() => {
    if (!contextCropSession) return;
    layoutContextCropFrame();
    requestAnimationFrame(() => {
      if (!contextCropSession) return;
      layoutContextCropFrame();
      frame.classList.add("is-visible");
    });
  });
}

function updateContextCropVisuals(item, crop) {
  item.photoWallCropX = crop.x;
  item.photoWallCropY = crop.y;
  item.photoWallCropSize = crop.size;
  item.photoWallCropUpdatedAt = crop.updatedAt;
  const image = contextTile?.querySelector("img");
  if (image) image.src = photoWallThumbUrl(item, 800);
  for (const album of state.photoWallAlbums) {
    if (album.coverItemId !== item.id) continue;
    album.coverCrop = crop;
    const cardImage = document.querySelector(
      `.photo-wall-library-card[data-photo-wall-album="${album.id}"] img`,
    );
    if (cardImage) cardImage.src = photoWallAlbumCoverUrl(album, 400);
  }
}

async function saveContextCrop(confirmation = null) {
  const item = state.items[contextItemIndex];
  if (!item || item.kind !== "photo" || contextCropSaving) return;
  contextCropSaving = true;
  try {
    const request = api("/api/photo-wall/crop", {
      method: "POST",
      body: JSON.stringify({
        itemId: item.id,
        x: contextCropFrameState.x,
        y: contextCropFrameState.y,
        size: contextCropFrameState.size,
      }),
    });
    const [result] = await Promise.all([
      request,
      confirmation?.finished.catch(() => {}),
    ]);
    updateContextCropVisuals(item, result.crop);
    closeItemContextMenu();
  } catch (err) {
    contextCropConfirmAnim?.cancel();
    contextCropConfirmAnim = null;
    const frame = $("#contextCropFrame");
    frame?.classList.remove("is-confirming");
    frame?.classList.add("is-visible");
    layoutContextCropFrame();
    alert(err.message);
  } finally {
    contextCropSaving = false;
  }
}

let contextAddToAlbumPending = false;

function contextMenuRows(item) {
  const activeAlbum =
    typeof state.activeId === "number" ? albumById(state.activeId) : null;
  const unfiled = isUnfiledAlbum(activeAlbum);
  const rows = [
    [
      item.favorite ? "取消收藏" : "收藏项目",
      item.favorite ? "favFilled" : "fav",
      "favorite",
    ],
    ["拷贝项目", "copy", "copy"],
    ["显示图库", "allItems", "show-library"],
  ];
  if (activeAlbum && !unfiled) rows.push(["设为封面", "photo", "cover"]);
  rows.push(
    unfiled
      ? ["移动到相簿", "move", "add-album"]
      : ["加入相簿", "album", "add-album"],
  );
  if (activeAlbum && !unfiled) rows.push(["移出相簿", "remove", "remove"]);
  const restoreRows = [
    ["还原时间", "restoreDate", "restore-date"],
    ["还原位置", "restoreLocation", "restore-location"],
    ["还原设备", "restoreCamera", "restore-camera"],
  ].filter(([, , action]) => {
    if (action === "restore-location") return hasRestorableLocation(item);
    if (action === "restore-camera") return hasRestorableCamera(item);
    return hasRestorableDate(item);
  });
  const deleteLabel = item?.kind === "video" ? "删除视频" : "删除照片";
  const rowHTML = (entries) =>
    entries
      .map(
        ([label, icon, action]) =>
          `<button class="context-row" role="menuitem" tabindex="-1" data-context-action="${action}">
      <span>${label}</span>${MENU_ICONS[icon]}
    </button>`,
      )
      .join("");
  return (
    rowHTML(rows) +
    (restoreRows.length
      ? `<div class="context-separator" role="separator"></div>${rowHTML(restoreRows)}`
      : "") +
    `
    <div class="context-separator" role="separator"></div>
    <button class="context-row danger" role="menuitem" tabindex="-1" data-context-action="delete">
      <span>${deleteLabel}</span>${MENU_ICONS.remove}
    </button>`
  );
}

let contextDetailOpen = false;
let contextDetailAnim = null;
let contextDetailContentAnim = null;
let contextDetailRevealAnims = [];
let contextDetailDrag = null;
let contextDateOpen = false;
let contextDateAnim = null;
let contextDateDrag = null;
const CONTEXT_DETAIL_GAP = 20;
const CONTEXT_DETAIL_EDGE = 20;
const CONTEXT_INFO_CARD_WIDTH = 320;
const CONTEXT_ACTION_RADIUS = 24;
const CONTEXT_INFO_RADIUS = 24;

const CONTEXT_MAP_PREVIEW_WIDTH = 324;
const CONTEXT_MAP_PREVIEW_HEIGHT = 176;
const CONTEXT_MAP_PREVIEW_CACHE_LIMIT = 64;
const contextMapPreviewCache = new Map();
const contextMapPreviewTasks = new Map();
const contextMapPrewarmQueue = [];
const contextMapPrewarmFrameWaiters = new Set();
let contextMapPrewarmRunning = false;
let contextMapPrewarmFrameReady = false;
let contextMapPrewarmSuspended = false;
let contextMapPrewarmRequestSeq = 0;
let contextMapPrewarmRequest = null;
let contextMapPreviewScheduleTimer = 0;

function contextMapLocation(item) {
  if (!item) return null;
  const rawLat = item.gps_lat;
  const rawLon = item.gps_lon;
  /* Number(null) 和 Number("") 都是 0。如果不先排除空值，无 GPS 的
     项目会被误认为位于 (0, 0)，修改时间后的原地刷新就会显示定位针。 */
  if (
    rawLat == null ||
    rawLon == null ||
    String(rawLat).trim() === "" ||
    String(rawLon).trim() === ""
  ) {
    return null;
  }
  const lat = Number(rawLat);
  const lon = Number(rawLon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

function contextMapPreviewKey(item) {
  const location = contextMapLocation(item);
  if (!location) return "";
  return [
    Number(item.id),
    location.lat.toFixed(6),
    location.lon.toFixed(6),
    mapNetworkEnabled ? "network" : "offline",
  ].join(":");
}

function contextMapPrewarmFrame() {
  return $("#contextMapPrewarmFrame");
}

function releaseContextMapPrewarmWork() {
  window.clearTimeout(contextMapPreviewScheduleTimer);
  contextMapPreviewScheduleTimer = 0;
  contextMapPrewarmQueue.length = 0;
  for (const task of contextMapPreviewTasks.values()) task.resolve("");
  contextMapPreviewTasks.clear();
  contextMapPrewarmRequest?.finish(false);
  contextMapPrewarmRequest = null;
  contextMapPrewarmFrameReady = false;
  for (const resolve of contextMapPrewarmFrameWaiters) resolve(false);
  contextMapPrewarmFrameWaiters.clear();
}

function setContextMapPrewarmSuspended(suspended) {
  const next = suspended === true;
  if (contextMapPrewarmSuspended === next) return;
  contextMapPrewarmSuspended = next;
  releaseContextMapPrewarmWork();
  const frame = contextMapPrewarmFrame();
  if (!frame) return;
  if (next) {
    frame.loading = "lazy";
    frame.src = "about:blank";
    return;
  }
  frame.loading = "eager";
  frame.src =
    "/map/index.html" +
    `?mode=preview&network=${mapNetworkEnabled ? "1" : "0"}` +
    `&revision=${Date.now()}`;
  scheduleVisibleContextMapPreviews();
}

function resumeContextMapPrewarmIfPossible() {
  if (state.albumMapOpen) return;
  if (state.activeId === "locations" && state.locationSubview === "map") return;
  setContextMapPrewarmSuspended(false);
}

function markContextMapPrewarmFrameReady() {
  contextMapPrewarmFrameReady = true;
  for (const resolve of contextMapPrewarmFrameWaiters) resolve(true);
  contextMapPrewarmFrameWaiters.clear();
  queueMicrotask(runContextMapPrewarmQueue);
}

function waitForContextMapPrewarmFrame() {
  if (contextMapPrewarmFrameReady) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (ready) => {
      if (settled) return;
      settled = true;
      contextMapPrewarmFrameWaiters.delete(finish);
      window.clearTimeout(timer);
      resolve(ready);
    };
    const timer = window.setTimeout(() => finish(false), 4500);
    contextMapPrewarmFrameWaiters.add(finish);
  });
}

function ensureContextMapPrewarmFrame() {
  if (contextMapPrewarmSuspended) return null;
  const frame = contextMapPrewarmFrame();
  if (!frame) return null;
  const src = frame.getAttribute("src");
  if (!src || src === "about:blank") {
    contextMapPrewarmFrameReady = false;
    frame.loading = "eager";
    frame.src =
      "/map/index.html" +
      `?mode=preview&network=${mapNetworkEnabled ? "1" : "0"}`;
  }
  return frame;
}

function rememberContextMapPreview(key, src) {
  if (!key || !src) return;
  if (contextMapPreviewCache.has(key)) contextMapPreviewCache.delete(key);
  contextMapPreviewCache.set(key, src);
  while (contextMapPreviewCache.size > CONTEXT_MAP_PREVIEW_CACHE_LIMIT) {
    contextMapPreviewCache.delete(contextMapPreviewCache.keys().next().value);
  }
}

function settleContextMapPreviewTask(task, src = "") {
  if (!task || contextMapPreviewTasks.get(task.key) !== task) return;
  if (src) rememberContextMapPreview(task.key, src);
  contextMapPreviewTasks.delete(task.key);
  task.resolve(src || "");
}

function enqueueContextMapPreview(item, { priority = false } = {}) {
  const key = contextMapPreviewKey(item);
  if (!key) return Promise.resolve("");
  const cached = contextMapPreviewCache.get(key);
  if (cached) {
    rememberContextMapPreview(key, cached);
    return Promise.resolve(cached);
  }
  const existing = contextMapPreviewTasks.get(key);
  if (existing) {
    if (priority) {
      const index = contextMapPrewarmQueue.indexOf(existing);
      if (index > 0) {
        contextMapPrewarmQueue.splice(index, 1);
        contextMapPrewarmQueue.unshift(existing);
      }
    }
    return existing.promise;
  }
  const location = contextMapLocation(item);
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  const task = {
    key,
    itemId: Number(item.id),
    lat: location.lat,
    lon: location.lon,
    resolve,
    promise,
  };
  contextMapPreviewTasks.set(key, task);
  if (priority) contextMapPrewarmQueue.unshift(task);
  else contextMapPrewarmQueue.push(task);
  queueMicrotask(runContextMapPrewarmQueue);
  return promise;
}

function composeContextMapPreview(canvas) {
  const snapshot = document.createElement("canvas");
  snapshot.width = CONTEXT_MAP_PREVIEW_WIDTH;
  snapshot.height = CONTEXT_MAP_PREVIEW_HEIGHT;
  const context = snapshot.getContext("2d");
  const scale = Math.max(
    snapshot.width / canvas.width,
    snapshot.height / canvas.height,
  );
  const width = canvas.width * scale;
  const height = canvas.height * scale;
  context.drawImage(
    canvas,
    (snapshot.width - width) / 2,
    (snapshot.height - height) / 2,
    width,
    height,
  );
  return snapshot.toDataURL("image/png");
}

async function captureContextMapPreview(frame, task) {
  const requestId = `context-map-${++contextMapPrewarmRequestSeq}`;
  const positioned = await new Promise((resolve) => {
    let settled = false;
    const finish = (ready) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      contextMapPrewarmRequest = null;
      resolve(ready);
    };
    const timer = window.setTimeout(() => finish(false), 4500);
    contextMapPrewarmRequest = { requestId, finish };
    frame.contentWindow.postMessage(
      {
        type: "metadata-map:set-preview-point",
        requestId,
        lat: task.lat,
        lon: task.lon,
      },
      window.location.origin,
    );
  });
  if (!positioned || !frame.isConnected) return "";
  try {
    const canvas = frame.contentDocument?.querySelector(".maplibregl-canvas");
    if (!canvas || canvas.width <= 1 || canvas.height <= 1) return "";
    return composeContextMapPreview(canvas);
  } catch {
    return "";
  }
}

async function runContextMapPrewarmQueue() {
  if (contextMapPrewarmRunning || !contextMapPrewarmQueue.length) return;
  contextMapPrewarmRunning = true;
  try {
    while (contextMapPrewarmQueue.length) {
      const frame = ensureContextMapPrewarmFrame();
      if (!frame || !(await waitForContextMapPrewarmFrame())) break;
      const task = contextMapPrewarmQueue.shift();
      if (contextMapPreviewTasks.get(task.key) !== task) continue;
      const src = await captureContextMapPreview(frame, task);
      settleContextMapPreviewTask(task, src);
    }
  } finally {
    contextMapPrewarmRunning = false;
    if (contextMapPrewarmQueue.length && contextMapPrewarmFrameReady) {
      window.setTimeout(runContextMapPrewarmQueue, 0);
    }
  }
}

function resetContextMapPreviewCache() {
  for (const task of contextMapPreviewTasks.values()) task.resolve("");
  contextMapPreviewTasks.clear();
  contextMapPrewarmQueue.length = 0;
  contextMapPreviewCache.clear();
  contextMapPrewarmRequest?.finish(false);
  contextMapPrewarmRequest = null;
  contextMapPrewarmFrameReady = false;
  for (const resolve of contextMapPrewarmFrameWaiters) resolve(false);
  contextMapPrewarmFrameWaiters.clear();
  const frame = contextMapPrewarmFrame();
  if (frame) {
    frame.src = contextMapPrewarmSuspended
      ? "about:blank"
      : "/map/index.html" +
        `?mode=preview&network=${mapNetworkEnabled ? "1" : "0"}` +
        `&revision=${Date.now()}`;
  }
  scheduleVisibleContextMapPreviews();
}

function setContextMapPreviewImage(holder, src) {
  if (!holder?.isConnected || !src) return;
  const image = holder.querySelector(".context-info-map-image");
  if (!image) return;
  image.src = src;
  image.classList.add("is-ready");
}

function bindContextMapPreview(root) {
  const holder = root?.querySelector("[data-context-location-preview]");
  if (!holder) return;
  const itemId = Number(holder.dataset.contextMapItemId);
  const item = state.items.find((entry) => Number(entry.id) === itemId);
  const key = contextMapPreviewKey(item);
  if (!key) return;
  holder.dataset.contextMapPreviewKey = key;
  const cached = contextMapPreviewCache.get(key);
  if (cached) {
    setContextMapPreviewImage(holder, cached);
    return;
  }
  void enqueueContextMapPreview(item, { priority: true }).then((src) => {
    if (holder.dataset.contextMapPreviewKey !== key) return;
    setContextMapPreviewImage(holder, src);
  });
}

function scheduleVisibleContextMapPreviews() {
  window.clearTimeout(contextMapPreviewScheduleTimer);
  if (contextMapPrewarmSuspended) return;
  contextMapPreviewScheduleTimer = window.setTimeout(() => {
    const content = $("#content");
    if (!content || state.copyTarget) return;
    const contentRect = content.getBoundingClientRect();
    const centerY = contentRect.top + contentRect.height / 2;
    const candidates = [
      ...content.querySelectorAll(".photo-grid .tile[data-index]"),
    ]
      .map((tile) => {
        const item = state.items[Number(tile.dataset.index)];
        if (!contextMapLocation(item)) return null;
        const rect = tile.getBoundingClientRect();
        if (rect.bottom < contentRect.top || rect.top > contentRect.bottom)
          return null;
        return {
          item,
          distance: Math.abs(rect.top + rect.height / 2 - centerY),
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 24);
    for (const { item } of candidates) void enqueueContextMapPreview(item);
  }, 0);
}

async function waitForContextMapPreviewBeforeOpen(item) {
  if (!contextMapLocation(item)) return;
  const key = contextMapPreviewKey(item);
  if (contextMapPreviewCache.has(key)) return;
  await Promise.race([
    enqueueContextMapPreview(item, { priority: true }),
    new Promise((resolve) => window.setTimeout(resolve, 1800)),
  ]);
}

window.addEventListener("message", (event) => {
  const frame = contextMapPrewarmFrame();
  if (
    !frame ||
    event.origin !== window.location.origin ||
    event.source !== frame.contentWindow
  )
    return;
  const message = event.data || {};
  if (message.type === "metadata-map:ready") {
    markContextMapPrewarmFrameReady();
    return;
  }
  if (
    message.type === "metadata-map:preview-ready" &&
    message.requestId === contextMapPrewarmRequest?.requestId
  ) {
    contextMapPrewarmRequest.finish(true);
  }
});

function contextItemInfoHTML(item) {
  updateViewerInfoPopover(item);
  const view = document.createElement("div");
  view.className = "context-detail-view";
  const hasLocation =
    item.gps_lat != null &&
    item.gps_lon != null &&
    Number.isFinite(Number(item.gps_lat)) &&
    Number.isFinite(Number(item.gps_lon));
  for (const source of [...$("#viewerInfoPopover").children]) {
    if (source.classList.contains("viewer-info-location")) continue;
    const clone = source.cloneNode(true);
    if (clone.id) clone.removeAttribute("id");
    clone
      .querySelectorAll("[id]")
      .forEach((node) => node.removeAttribute("id"));
    const adjust = clone.querySelector(".viewer-info-adjust");
    if (adjust) adjust.dataset.contextDetailAdjust = "";
    if (clone.classList.contains("viewer-info-map") && !hasLocation) {
      clone.hidden = false;
      clone.classList.add("has-context-location-add");
      const addLocation = document.createElement("button");
      addLocation.type = "button";
      addLocation.className = "context-info-location-add";
      addLocation.dataset.contextLocationAdd = "";
      addLocation.textContent = uiLanguageIsEnglish()
        ? "Add Location…"
        : "添加位置…";
      clone.replaceChildren(addLocation);
    }
    if (clone.classList.contains("viewer-info-map") && hasLocation) {
      clone.hidden = false;
      clone.classList.add("has-map");
      clone.dataset.contextLocationPreview = "";
      clone.tabIndex = 0;
      clone.setAttribute("role", "button");
      clone.setAttribute("aria-label", "查看项目位置地图");
      const lat = Number(item.gps_lat);
      const lon = Number(item.gps_lon);
      const image = document.createElement("img");
      image.className = "context-info-map-image";
      image.alt = "";
      image.draggable = false;
      const previewKey = contextMapPreviewKey(item);
      clone.dataset.contextMapItemId = String(item.id);
      clone.dataset.contextMapPreviewKey = previewKey;
      const cachedPreview = contextMapPreviewCache.get(previewKey);
      if (cachedPreview) {
        image.src = cachedPreview;
        image.classList.add("is-ready");
      }
      const pin = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      pin.classList.add("context-info-map-pin");
      pin.setAttribute("viewBox", "0 0 26 36");
      pin.setAttribute("aria-hidden", "true");
      pin.innerHTML = window.AlbumMapPinIcon.innerHTML("context-info-map-pin");
      const footer = document.createElement("div");
      footer.className = "context-info-map-footer";
      footer.dataset.contextLocationAdjust = "";
      footer.setAttribute("aria-label", "调整项目位置");
      const label = document.createElement("span");
      label.className = "context-info-map-label";
      label.textContent =
        String(item.location_name || "").trim() ||
        metadataMapCoordinateText(lat, lon);
      const chevron = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "svg",
      );
      chevron.classList.add("context-info-map-chevron");
      chevron.setAttribute("viewBox", "0 0 8 14");
      chevron.setAttribute("aria-hidden", "true");
      const chevronPath = document.createElementNS(
        "http://www.w3.org/2000/svg",
        "path",
      );
      chevronPath.setAttribute("d", "m1 1 6 6-6 6");
      chevron.append(chevronPath);
      const adjust = document.createElement("button");
      adjust.type = "button";
      adjust.className = "context-info-map-adjust";
      adjust.dataset.contextLocationAdjust = "";
      adjust.textContent = "调整";
      footer.append(label, chevron, adjust);
      clone.replaceChildren(image, pin, footer);
    }
    view.append(clone);
  }
  const liveMotion = contextSourceVideo;
  if (
    isLivePhoto(item) &&
    liveMotion &&
    !liveMotion.paused &&
    !liveMotion.ended
  ) {
    setLiveInfoBreathing(view, true);
  }
  return view.outerHTML;
}

function bindContextDetailAdjustButton(root = $("#contextMenu")) {
  const button = root?.querySelector?.(
    ".context-detail-view [data-context-detail-adjust]",
  );
  if (!button || button.dataset.dateAdjustBound === "true") return;
  button.dataset.dateAdjustBound = "true";
  button.addEventListener("pointerdown", (event) => {
    /* “调整”是文字按钮，不属于信息卡顶部的拖动区域。 */
    event.stopPropagation();
  });
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openContextDate({ anchorRect: button.getBoundingClientRect() });
  });
}

function closeContextDate({ immediate = false } = {}) {
  const popup = $("#contextDatePopover");
  if (!contextDateOpen) {
    popup.hidden = true;
    return;
  }
  contextDateOpen = false;
  contextDateDrag = null;
  const startFrame = captureVisualFrame(popup);
  popup
    .getAnimations({ subtree: true })
    .forEach((animation) => animation.cancel());
  contextDateAnim = null;
  const finish = () => {
    if (contextDateOpen) return;
    popup.hidden = true;
    popup.innerHTML = "";
    popup.classList.remove("menu-date-editor", "is-closing", "is-dragging");
  };
  if (immediate) {
    finish();
    return;
  }
  popup.classList.add("is-closing");
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const endScale = Math.min(0.97, visualScaleOf(startFrame));
  const anim = popup.animate(
    [
      startFrame,
      reducedMotion
        ? { opacity: 0, transform: startFrame.transform }
        : { opacity: 0, transform: `scale(${endScale})` },
    ],
    {
      duration: reducedMotion ? DIALOG_REDUCED_MS : VIEWER_DATE_CLOSE_MS,
      easing: UI_EASE_OUT,
    },
  );
  contextDateAnim = anim;
  anim.onfinish = () => {
    if (contextDateOpen || contextDateAnim !== anim) return;
    contextDateAnim = null;
    finish();
  };
}

async function saveContextItemDate(ms, item) {
  if (!item) return false;
  const editedId = item.id;
  const scrollTop = $("#content").scrollTop;
  const pendingActiveId = state.activeId;
  const pendingRootKey = activeRootCacheKey();
  quietUntil = Date.now() + 6000;
  state.busy = "正在写入拍摄时间…";
  renderStatus();
  try {
    const res = await api("/api/items/date", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: itemActionIds([item]), takenAt: ms }),
    });
    applyState(res.state);
    closeContextDate({ immediate: true });
    const changed = new Set(res.ids?.length ? res.ids : [editedId]);
    patchItemsById([...changed], (entry) => {
      entry.taken_at = ms;
    });
    pendingContextDateOrderRefresh =
      changed.size && dateMetadataChangesCurrentOrder()
        ? {
            activeId: pendingActiveId,
            rootKey: pendingRootKey,
          }
        : null;
    const nextIndex = state.items.findIndex((entry) => entry.id === editedId);
    if (nextIndex >= 0) {
      state.cursor = nextIndex;
      state.zoomAnchorId = editedId;
      contextItemIndex = nextIndex;
    }
    state.select = false;
    state.selected.clear();
    refreshItemsInPlace([...changed], { replaceTiles: false });
    if (contextMenuOpen) {
      const shown = state.items[contextItemIndex];
      const nextTile = document.querySelector(
        `.photo-grid .tile[data-index="${contextItemIndex}"]`,
      );
      if (shown && nextTile) {
        contextTile = nextTile;
        nextTile.classList.add("is-context-origin");
        const sceneRect = $("#contextScene").getBoundingClientRect();
        const nextRect =
          tileMorphRect(nextTile) || nextTile.getBoundingClientRect();
        contextSourceStart = {
          left: nextRect.left - sceneRect.left,
          top: nextRect.top - sceneRect.top,
          width: nextRect.width,
          height: nextRect.height,
        };
      }
    }
    $("#content").scrollTop = scrollTop;
    lastRev = (await api("/api/revision")).rev;
    return !(res.failed || []).length;
  } catch (err) {
    alert(err.message);
    return false;
  } finally {
    state.busy = "";
    renderStatus();
  }
}

function openContextDate({ anchorRect = null } = {}) {
  const item = state.items[contextItemIndex];
  const menu = $("#contextMenu");
  const scene = $("#contextScene");
  if (
    !item ||
    scene.hidden ||
    scene.classList.contains("is-closing") ||
    !menu.classList.contains("is-item-detail")
  )
    return;
  closeContextDate({ immediate: true });
  const popup = $("#contextDatePopover");
  const anchor =
    anchorRect ??
    menu.querySelector(".viewer-info-adjust")?.getBoundingClientRect();
  if (!anchor) return;
  popup.style.left = "";
  popup.style.top = "";
  popup.style.right = "";
  popup.classList.add("menu-date-editor");
  popup.innerHTML = menuDateEditorHTML(itemTime(item), { showHint: false });
  popup.hidden = false;

  const sceneRect = $("#contextScene").getBoundingClientRect();
  const contentRect = $("#content").getBoundingClientRect();
  popup.style.left = "0px";
  popup.style.top = "0px";
  popup.style.right = "auto";
  const popupRect = popup.getBoundingClientRect();
  const inset = 14;
  const contentLeft = contentRect.left - sceneRect.left;
  const contentTop = contentRect.top - sceneRect.top;
  const contentRight = contentRect.right - sceneRect.left;
  const contentBottom = contentRect.bottom - sceneRect.top;
  const menuRect = menu.getBoundingClientRect();
  let left =
    menuRect.left - sceneRect.left + (menuRect.width - popupRect.width) / 2;
  /* 时间窗口替换信息卡时沿用信息卡顶边，不从“调整”按钮下方再展开，
     避免画面出现一次不必要的向下跳位。 */
  const infoTop = menuRect.top - sceneRect.top;
  let top = infoTop;
  if (top + popupRect.height > contentBottom - inset) {
    top = contentBottom - inset - popupRect.height;
  }
  left = Math.min(
    Math.max(contentLeft + inset, left),
    Math.max(contentLeft + inset, contentRight - inset - popupRect.width),
  );
  top = Math.min(
    Math.max(contentTop + inset, top),
    Math.max(contentTop + inset, contentBottom - inset - popupRect.height),
  );
  popup.style.left = `${left}px`;
  popup.style.top = `${top}px`;
  popup.style.transformOrigin =
    `${anchor.left + anchor.width / 2 - sceneRect.left - left}px ` +
    `${anchor.top + anchor.height / 2 - sceneRect.top - top}px`;
  contextDateOpen = true;
  bindDateEditorControls(popup, {
    items: [item],
    save: async (nextMs, items) => {
      const ok = await saveContextItemDate(nextMs, items[0]);
      return ok;
    },
    onClose: () => closeContextDate(),
    onDismiss: () => closeContextDate(),
    showSavingStatus: false,
  });
  popup.classList.remove("is-closing", "is-dragging");
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  contextDateAnim = popup.animate(
    reducedMotion
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [
          { opacity: 0, transform: "scale(0.92) translateY(-4px)" },
          { opacity: 1, transform: "scale(1.005)", offset: 0.72 },
          { opacity: 1, transform: "scale(1)" },
        ],
    {
      duration: reducedMotion ? DIALOG_REDUCED_MS : 210,
      easing: "cubic-bezier(0.32, 0.72, 0.42, 1)",
    },
  );
  revealMenuDate(popup);
}

function clampContextDatePosition() {
  const popup = $("#contextDatePopover");
  if (!contextDateOpen || !popup.style.left) return;
  const sceneRect = $("#contextScene").getBoundingClientRect();
  const contentRect = $("#content").getBoundingClientRect();
  const inset = 14;
  const minLeft = contentRect.left - sceneRect.left + inset;
  const minTop = contentRect.top - sceneRect.top + inset;
  const maxLeft = Math.max(
    minLeft,
    contentRect.right - sceneRect.left - inset - popup.offsetWidth,
  );
  const maxTop = Math.max(
    minTop,
    contentRect.bottom - sceneRect.top - inset - popup.offsetHeight,
  );
  popup.style.left = `${Math.min(
    Math.max(minLeft, parseFloat(popup.style.left) || minLeft),
    maxLeft,
  )}px`;
  popup.style.top = `${Math.min(
    Math.max(minTop, parseFloat(popup.style.top) || minTop),
    maxTop,
  )}px`;
  popup.style.right = "auto";
}

function endContextDateDrag(event) {
  const drag = contextDateDrag;
  if (!drag || (event.pointerId != null && event.pointerId !== drag.pointerId))
    return;
  contextDateDrag = null;
  $("#contextDatePopover").classList.remove("is-dragging");
  try {
    drag.handle.releasePointerCapture(drag.pointerId);
  } catch {}
  clampContextDatePosition();
}

function bindContextDateDrag() {
  const popup = $("#contextDatePopover");
  popup.addEventListener("pointerdown", (event) => {
    const handle = event.target.closest?.(".menu-date-head");
    if (
      !handle ||
      event.button !== 0 ||
      event.isPrimary === false ||
      event.target.closest("button, input, textarea, select, .menu-date-year")
    )
      return;
    const sceneRect = $("#contextScene").getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();
    contextDateDrag = {
      pointerId: event.pointerId,
      handle,
      startX: event.clientX,
      startY: event.clientY,
      left: popupRect.left - sceneRect.left,
      top: popupRect.top - sceneRect.top,
    };
    popup.style.left = `${contextDateDrag.left}px`;
    popup.style.top = `${contextDateDrag.top}px`;
    popup.style.right = "auto";
    popup.classList.add("is-dragging");
    try {
      handle.setPointerCapture(event.pointerId);
    } catch {}
    event.preventDefault();
    event.stopPropagation();
  });
  popup.addEventListener("pointermove", (event) => {
    const drag = contextDateDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    popup.style.left = `${drag.left + event.clientX - drag.startX}px`;
    popup.style.top = `${drag.top + event.clientY - drag.startY}px`;
    clampContextDatePosition();
    event.preventDefault();
  });
  popup.addEventListener("pointerup", endContextDateDrag);
  popup.addEventListener("pointercancel", endContextDateDrag);
  popup.addEventListener("lostpointercapture", endContextDateDrag, true);
}

bindContextDateDrag();

/* 信息卡初次展开时和放大的项目是同一浮层里的两个对象：卡片可以左右并排，
   也可以在空间不足时改到项目上方 / 下方，但初始位置不能压住项目。
   横向并排时与项目边缘保持和普通操作菜单相同的 20px 间距。
   展开后由用户拖动时可自由经过项目，只受项目区边界限制。 */
function placeContextDetailCard(
  sourceRect,
  cardWidth,
  cardHeight,
  contentRect,
  sceneRect,
  { preferredSide = "" } = {},
) {
  const gap = CONTEXT_DETAIL_GAP;
  const edge = CONTEXT_DETAIL_EDGE;
  const contentLeft = contentRect.left - sceneRect.left;
  const contentRight = contentRect.right - sceneRect.left;
  const contentTop = contentRect.top - sceneRect.top;
  const contentBottom = contentRect.bottom - sceneRect.top;
  const source = {
    left: sourceRect.left - sceneRect.left,
    top: sourceRect.top - sceneRect.top,
    right: sourceRect.right - sceneRect.left,
    bottom: sourceRect.bottom - sceneRect.top,
  };
  const minLeft = contentLeft + edge;
  const maxLeft = Math.max(minLeft, contentRight - edge - cardWidth);
  const minTop = contentTop + edge;
  const maxTop = Math.max(minTop, contentBottom - edge - cardHeight);
  const clampLeft = (left) => Math.min(Math.max(left, minLeft), maxLeft);
  const clampTop = (top) => Math.min(Math.max(top, minTop), maxTop);
  const sourceCenterX = (source.left + source.right) / 2;
  const sourceCenterY = (source.top + source.bottom) / 2;
  const contentCenterX = (contentLeft + contentRight) / 2;
  const contentCenterY = (contentTop + contentBottom) / 2;

  const horizontal = (side) => {
    const left =
      side === "right" ? source.right + gap : source.left - gap - cardWidth;
    return {
      side,
      left,
      top: clampTop(source.top),
      fits: left >= minLeft && left <= maxLeft,
    };
  };
  const vertical = (side) => {
    const top =
      side === "bottom" ? source.bottom + gap : source.top - gap - cardHeight;
    return {
      side: "",
      left: clampLeft(sourceCenterX - cardWidth / 2),
      top,
      fits: top >= minTop && top <= maxTop,
    };
  };

  const preferred =
    preferredSide === "left" || preferredSide === "right" ? preferredSide : "";
  const sideCandidates = [
    horizontal(preferred === "left" ? "left" : "right"),
    horizontal(preferred === "left" ? "right" : "left"),
    vertical(sourceCenterY < contentCenterY ? "bottom" : "top"),
    vertical(sourceCenterY < contentCenterY ? "top" : "bottom"),
  ];

  const preferredHorizontal =
    preferred || (sourceCenterX < contentCenterX ? "right" : "left");
  const first = horizontal(preferredHorizontal);
  const second = horizontal(preferredHorizontal === "right" ? "left" : "right");
  if (first.fits) return first;
  if (second.fits) return second;

  const fits = sideCandidates.filter((candidate) => candidate.fits);
  if (!fits.length) {
    /* 极窄窗口下也优先保留卡片尺寸；卡片已经限制在内容区内时，
       最后一项只是兜底，不会越过项目区边界。 */
    return {
      side: "",
      left: clampLeft(sourceCenterX - cardWidth / 2),
      top: clampTop(sourceCenterY - cardHeight / 2),
    };
  }
  return fits[0];
}

function clearContextDetailContentMotion() {
  contextDetailContentAnim?.cancel();
  contextDetailContentAnim = null;
  contextDetailRevealAnims.forEach((anim) => anim.cancel());
  contextDetailRevealAnims = [];
  $("#contextScene")
    .querySelectorAll(".context-detail-content-layer")
    .forEach((node) => node.remove());
  const view = $("#contextMenu").querySelector(".context-detail-view");
  if (!view) return;
  view.style.opacity = "";
  view.style.transform = "";
  view.style.filter = "";
}

/* 详细不是一个居中的新弹窗，而是在操作菜单原位置向下展开：
   外层菜单从当前尺寸长到项目信息卡，旧菜单画面短暂盖住内容切换。 */
function expandContextDetail(item) {
  if (!contextMenuOpen || !item || contextDetailOpen) return;
  const scene = $("#contextScene");
  const menu = $("#contextMenu");
  scene.classList.toggle("is-video-preview", item.kind === "video");
  const sceneRect = scene.getBoundingClientRect();
  const contentRect = $("#content").getBoundingClientRect();
  const oldRect = menu.getBoundingClientRect();
  const margin = 20;

  const oldMenuSource = menu.cloneNode(true);
  oldMenuSource.removeAttribute("id");
  oldMenuSource
    .querySelectorAll("[id]")
    .forEach((node) => node.removeAttribute("id"));
  oldMenuSource.setAttribute("aria-hidden", "true");

  menu.classList.add("is-item-detail");
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-label", "项目详细");
  menu.style.height = "";
  menu.innerHTML = contextItemInfoHTML(item);
  bindContextMapPreview(menu);
  bindContextDetailAdjustButton(menu);
  const targetWidth = Math.min(
    CONTEXT_INFO_CARD_WIDTH,
    Math.max(250, contentRect.width - margin * 2),
  );
  menu.style.width = `${targetWidth}px`;
  menu.style.left = "0px";
  menu.style.top = "0px";
  const targetHeight = Math.min(
    menu.getBoundingClientRect().height,
    contentRect.height - margin * 2,
  );

  const oldLeft = oldRect.left - sceneRect.left;
  const oldTop = oldRect.top - sceneRect.top;
  const detailSource = $("#contextSource").getBoundingClientRect();
  /* 详细卡片与项目并排显示；靠近项目的一边始终留出 20px。
     优先延续普通菜单原来的方向，空间不足时自动改到另一边。 */
  const detailPlacement = placeContextDetailCard(
    detailSource,
    targetWidth,
    targetHeight,
    contentRect,
    sceneRect,
    { preferredSide: menu.dataset.contextSide },
  );
  const targetLeft = detailPlacement.left;
  const targetTop = detailPlacement.top;
  menu.dataset.contextSide = detailPlacement.side;

  menu.style.left = `${targetLeft}px`;
  menu.style.top = `${targetTop}px`;
  menu.style.height = `${targetHeight}px`;
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  if (reducedMotion) {
    const reducedTiming = {
      duration: DIALOG_REDUCED_MS,
      easing: UI_EASE_OUT,
    };
    contextDetailAnim = menu.animate(
      [{ opacity: 0.72 }, { opacity: 1 }],
      reducedTiming,
    );
    const view = menu.querySelector(".context-detail-view");
    contextDetailContentAnim = view.animate(
      [{ opacity: 0.72 }, { opacity: 1 }],
      reducedTiming,
    );
    contextDetailAnim.finished.then(
      () => {
        if (!contextDetailOpen) return;
        clearContextDetailContentMotion();
      },
      () => {},
    );
    contextDetailOpen = true;
    menu.focus({ preventScroll: true });
    return;
  }
  const fromTransform =
    `translate3d(${oldLeft - targetLeft}px, ` +
    `${oldTop - targetTop}px, 0) ` +
    `scale(${oldRect.width / targetWidth}, ${oldRect.height / targetHeight})`;
  const toTransform = "translate3d(0, 0, 0) scale(1, 1)";
  const detailExpandMs = MENU_DATE_OPEN_MS;
  const detailTiming = {
    duration: detailExpandMs,
    easing: MENU_DATE_OPEN_EASING,
  };
  const frameFrames = [
    {
      transformOrigin: "0 0",
      transform: fromTransform,
      borderRadius: `${CONTEXT_ACTION_RADIUS}px`,
    },
    {
      transformOrigin: "0 0",
      transform: toTransform,
      borderRadius: `${CONTEXT_INFO_RADIUS}px`,
    },
  ];
  const oldContent = oldMenuSource.cloneNode(true);
  oldContent.removeAttribute("id");
  oldContent
    .querySelectorAll("[id]")
    .forEach((node) => node.removeAttribute("id"));
  oldContent.classList.add("context-detail-content-layer");
  oldContent.setAttribute("aria-hidden", "true");
  oldContent.style.left = `${targetLeft}px`;
  oldContent.style.top = `${targetTop}px`;
  oldContent.style.width = `${targetWidth}px`;
  oldContent.style.height = `${targetHeight}px`;
  oldContent.style.transform = fromTransform;
  scene.append(oldContent);
  oldContent.animate(frameFrames, { ...detailTiming, fill: "forwards" });
  /* 日期窗口展开时，原菜单行在原位轻微缩小并模糊退后；
     信息内容从略上方、稍小和低透明度浮出，内部区块随后依次显现。 */
  [...oldContent.querySelectorAll(".context-row, .context-separator")].forEach(
    (node, index) => {
      node.animate(
        [
          { opacity: 1, transform: "scale(1)", filter: "blur(0px)" },
          { opacity: 0, transform: "scale(0.97)", filter: "blur(2px)" },
        ],
        {
          duration: 210,
          delay: index * 4,
          easing: MENU_DATE_OPEN_EASING,
          fill: "forwards",
        },
      );
    },
  );
  contextDetailAnim = menu.animate([...frameFrames], detailTiming);
  const view = menu.querySelector(".context-detail-view");
  view.style.transformOrigin = "50% 0";
  contextDetailContentAnim = view.animate(
    [
      {
        opacity: 0.18,
        transform: "translateY(-12px) scale(0.985)",
      },
      {
        opacity: 1,
        transform: "translateY(0) scale(1)",
      },
    ],
    { ...detailTiming, fill: "forwards" },
  );
  contextDetailRevealAnims = [...view.children].map((node, index) => {
    const delay = Math.round(detailExpandMs * (0.12 + index * 0.055));
    return node.animate(
      [
        { opacity: 0, transform: "translateY(9px)", filter: "blur(2px)" },
        { opacity: 1, transform: "translateY(0)", filter: "blur(0px)" },
      ],
      {
        duration: detailExpandMs - delay,
        delay,
        easing: "cubic-bezier(0.2, 0.72, 0.26, 1)",
        fill: "both",
      },
    );
  });
  contextDetailAnim.finished.then(
    () => {
      if (!contextDetailOpen) return;
      clearContextDetailContentMotion();
    },
    () => {},
  );
  /* 详情展开后不再需要逐帧跟随项目边缘。 */
  contextDetailOpen = true;
  menu.focus({ preventScroll: true });
}

async function applyPendingContextDateOrderRefresh() {
  if (contextMenuOpen) return;
  const pending = pendingContextDateOrderRefresh;
  if (!pending) return;
  pendingContextDateOrderRefresh = null;
  const content = $("#content");
  if (!content) return;
  /* 先把刚移除的背景类落到计算样式，确保恢复缩放对应的 transition
     已经创建，再等待它结束。 */
  content.getBoundingClientRect();
  /* 关闭信息卡会把照片区从 0.985 恢复到 1。必须等这层缩放结束再读取
     旧坐标，否则排序 FLIP 会把背景恢复的位移误当成照片换位，产生抖动。 */
  const layoutAnimations = content.getAnimations();
  if (layoutAnimations.length) {
    await Promise.allSettled(
      layoutAnimations.map((animation) => animation.finished),
    );
  }
  if (contextMenuOpen) {
    pendingContextDateOrderRefresh = pending;
    return;
  }
  if (
    state.activeId !== pending.activeId ||
    activeRootCacheKey() !== pending.rootKey ||
    !dateMetadataChangesCurrentOrder() ||
    !content.isConnected
  ) {
    return;
  }
  const beforeLayout = capturePhotoLayout();
  const scrollTop = content.scrollTop;
  if (!resortActiveCollectionForNewCaptureTime()) return;
  renderPhotoOrderingChange(beforeLayout, {
    scrollTop,
  });
}

function resetContextMenuDom() {
  hideContextCrop();
  if (contextDateOpen) closeContextDate({ immediate: true });
  if (contextCloseTimer) {
    clearTimeout(contextCloseTimer);
    contextCloseTimer = null;
  }
  contextSourceAnim?.cancel();
  contextMenuAnim?.cancel();
  invalidateContextMotion();
  contextSourceImg = null;
  contextSourceVideo = null;
  contextSourceAnim = null;
  contextMenuAnim = null;
  contextDetailAnim?.cancel();
  contextDetailAnim = null;
  clearContextDetailContentMotion();
  contextDetailDrag = null;
  contextDetailOpen = false;
  contextSourceStart = null;
  contextSourceTarget = null;
  contextMenuTargetPlacement = null;
  contextMenuStartPlacement = null;
  $(".main").classList.remove("is-context-background");
  $(".main").classList.remove("is-context-backdrop-cheap");
  document.documentElement.classList.remove("context-preview-open");
  contextTile?.classList.remove("is-context-origin");
  contextTile = null;
  contextItemIndex = -1;
  const scene = $("#contextScene");
  scene.hidden = true;
  scene.classList.remove("is-video-preview");
  scene.classList.remove("is-closing");
  $("#contextSource").innerHTML = "";
  $("#contextSource").className = "context-source";
  $("#contextSource").removeAttribute("style");
  $("#contextMenu").innerHTML = "";
  $("#contextMenu").removeAttribute("style");
  $("#contextMenu").hidden = false;
  $("#contextMenu").removeAttribute("data-context-side");
  $("#contextMenu").removeAttribute("data-context-mode");
  $("#contextMenu").classList.remove("is-item-detail", "is-dragging");
  $("#contextMenu").setAttribute("role", "menu");
  $("#contextMenu").setAttribute("aria-label", "项目操作");
  const datePopup = $("#contextDatePopover");
  datePopup.hidden = true;
  datePopup.innerHTML = "";
  datePopup.removeAttribute("style");
  datePopup.classList.remove("menu-date-editor", "is-closing", "is-dragging");
  resolveContextCloseWaiters();
  /* 正常退出、减少动态的即时退出，以及快速改开另一张信息卡都会经过这里。
     等本次调用栈结束后再归位：如果新信息卡已经打开就继续等待，避免在
     卡片展开期间替换它下方仍被引用的照片格。 */
  queueMicrotask(() => {
    if (!contextMenuOpen) applyPendingContextDateOrderRefresh();
  });
}

function pinTileHover(tile, itemId) {
  if (!tile?.isConnected || itemId == null) return;
  clearPinnedHover();
  state.hoverPinId = itemId;
  tile.classList.add("is-hover-pinned");
  armPinnedHoverRelease();
}

function contextPointerOverTile(tile) {
  if (!tile?.isConnected) return false;
  const hit = document.elementFromPoint(contextPointerX, contextPointerY);
  return !!hit && (hit === tile || tile.contains(hit));
}

function closeItemContextMenu(immediate = false, { keepShadow = false } = {}) {
  if (!contextMenuOpen) {
    if (immediate) resetContextMenuDom();
    return Promise.resolve();
  }
  const menu = $("#contextMenu");
  const closeMotionDuration =
    menu.dataset.contextMode === "crop" ? 160 : CONTEXT_RETURN_MS;
  const closingCrop = contextCropSession;
  contextMenuOpen = false;
  const closeTile = contextTile;
  const closeItemId = state.items[contextItemIndex]?.id;
  if (!keepShadow) clearPinnedHover();
  const scene = $("#contextScene");
  const source = $("#contextSource");
  $(".main").classList.remove("is-context-background");
  if (immediate) {
    contextSourceVideo?.pause();
    resetContextMenuDom();
    if (keepShadow && contextPointerOverTile(closeTile)) {
      pinTileHover(closeTile, closeItemId);
    }
    return Promise.resolve();
  }

  const start = contextSourceStart;
  if (!start) {
    resetContextMenuDom();
    return Promise.resolve();
  }
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  if (reducedMotion) {
    contextSourceVideo?.pause();
    resetContextMenuDom();
    if (keepShadow && contextPointerOverTile(closeTile)) {
      pinTileHover(closeTile, closeItemId);
    }
    return Promise.resolve();
  }
  if (closingCrop) animateContextCropClose(start);
  scene.classList.add("is-closing");
  const sceneRect = scene.getBoundingClientRect();
  const live = source.getBoundingClientRect();
  const target = contextSourceTarget || {
    left: source.offsetLeft,
    top: source.offsetTop,
    width: source.offsetWidth,
    height: source.offsetHeight,
  };
  const liveSource = {
    left: live.left - sceneRect.left,
    top: live.top - sceneRect.top,
    width: live.width,
    height: live.height,
  };
  contextSourceVideo?.pause();
  /* 菜单可能在展开途中就被点中：先记住它此刻的透明度和缩放，再从这一帧
     直接倒放，避免取消动画时先跳回完整尺寸再收。 */
  const menuLiveStyle = getComputedStyle(menu);
  const fromMenuOpacity = Number(menuLiveStyle.opacity);
  const menuRect = menu.getBoundingClientRect();
  const closingDetail =
    contextDetailOpen || menu.classList.contains("is-item-detail");
  if (closingDetail) {
    contextDetailAnim?.cancel();
    contextDetailAnim = null;
    clearContextDetailContentMotion();
  }
  contextSourceAnim?.cancel();
  contextMenuAnim?.cancel();
  menu.style.opacity = String(fromMenuOpacity);
  menu.style.transform = "none";
  if (menu.dataset.contextMode === "crop") {
    contextSourceAnim = source.animate(
      [
        {
          left: `${liveSource.left}px`,
          top: `${liveSource.top}px`,
          width: `${liveSource.width}px`,
          height: `${liveSource.height}px`,
        },
        {
          left: `${start.left}px`,
          top: `${start.top}px`,
          width: `${start.width}px`,
          height: `${start.height}px`,
        },
      ],
      {
        duration: closeMotionDuration,
        easing: CONTEXT_PREVIEW_EASING,
        fill: "forwards",
      },
    );
  } else {
    contextSourceAnim = animateContextPreview(
      source, liveSource, start, target, closeMotionDuration, false,
    );
  }
  if (
    !closingCrop &&
    menu.style.visibility !== "hidden" &&
    menu.style.display !== "none"
  ) {
    const menuBase = contextMenuTargetPlacement || {
      left: menu.offsetLeft,
      top: menu.offsetTop,
      width: menu.offsetWidth,
      height: menu.offsetHeight,
    };
    const menuLive = {
      left: menuRect.left - sceneRect.left,
      top: menuRect.top - sceneRect.top,
      width: menuRect.width,
      height: menuRect.height,
    };
    menu.style.left = `${menuBase.left}px`;
    menu.style.top = `${menuBase.top}px`;
    menu.style.width = `${menuBase.width}px`;
    menu.style.height = `${menuBase.height}px`;
    menu.style.transformOrigin = "0 0";
    contextMenuAnim = animateContextPreview(
      menu, menuLive, contextMenuStartPlacement || menuLive, menuBase,
      closeMotionDuration, false, fromMenuOpacity,
    );
  }

  const closed = waitForContextClose();
  let closeFinalized = false;
  const finalizeClose = () => {
    if (closeFinalized || contextMenuOpen) return;
    closeFinalized = true;
    if (contextCloseTimer) {
      clearTimeout(contextCloseTimer);
      contextCloseTimer = null;
    }
    layoutContextSourceImage();
    closeTile?.classList.remove("is-context-origin");
    resetContextMenuDom();
    if (keepShadow && contextPointerOverTile(closeTile)) {
      pinTileHover(closeTile, closeItemId);
    } else {
      closeTile?.classList.remove("is-hover-pinned");
    }
  };
  /* WAAPI 的 finished 晚于最后一帧落位；再等一个绘制帧，确保预览层已经
     与缩略图逐像素重合，才在同一帧隐藏飞行层并显还原图。固定计时器只作
     为后台窗口未触发 onfinish 时的兜底，避免在动画仍差几像素时提前交接。 */
  const finalizeAfterPaint = () => requestAnimationFrame(finalizeClose);
  contextSourceAnim.onfinish = finalizeAfterPaint;
  contextCloseTimer = setTimeout(finalizeAfterPaint, closeMotionDuration + 250);
  return closed;
}

function openItemContextMenu(
  index,
  tile,
  { mode = "actions", keyboard = false } = {},
) {
  if (contextMenuOpen) closeItemContextMenu(true);
  else if (contextCloseTimer) resetContextMenuDom();
  const item = state.items[index];
  if (!item || !tile?.isConnected) return;
  const contextCropMode = mode === "crop";
  const contextPreviewOnly = mode === "preview";
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const previewMotionDuration = keyboard || reducedMotion ? 0
    : contextCropMode ? 160 : CONTEXT_PREVIEW_MOTION_MS;
  closeMenu();
  hidePickerNow();
  clearPinnedHover();

  const scene = $("#contextScene");
  const source = $("#contextSource");
  const menu = $("#contextMenu");
  scene.hidden = false;
  scene.classList.toggle(
    "is-video-preview",
    mode === "details" && item.kind === "video",
  );
  const sceneRect = scene.getBoundingClientRect();
  const tileRect = tile.getBoundingClientRect();
  if (tileRect.width <= 0 || tileRect.height <= 0) {
    resetContextMenuDom();
    return;
  }

  const contentRect = $("#content").getBoundingClientRect();
  const contentLeft = contentRect.left - sceneRect.left;
  const contentRight = contentRect.right - sceneRect.left;
  const contentTop = contentRect.top - sceneRect.top;
  const contentBottom = contentRect.bottom - sceneRect.top;
  const contentMargin = 20;
  const availableWidth = Math.max(
    120,
    contentRight - contentLeft - contentMargin * 2,
  );

  menu.innerHTML =
    contextCropMode || contextPreviewOnly ? "" : contextMenuRows(item);
  const menuCssWidth = Math.min(
    uiLanguageIsEnglish()
      ? CONTEXT_MENU_ENGLISH_WIDTH
      : CONTEXT_MENU_STANDARD_WIDTH,
    availableWidth,
  );
  menu.style.width = `${menuCssWidth}px`;
  menu.style.left = "0px";
  menu.style.top = "0px";
  const menuWidth = menu.offsetWidth;
  const menuHeight =
    contextCropMode || contextPreviewOnly ? 0 : menu.offsetHeight;
  const img = tile.querySelector("img");
  /* 照片墙格子的缩略图本身就是按裁剪参数生成的正方形，不能拿它的
     自然尺寸计算浮层比例，否则右键裁剪会把已经裁过的画面再当成原图。 */
  let aspect =
    contextCropMode && item.width && item.height ? item.width / item.height : 0;
  if (!aspect && img?.naturalWidth && img?.naturalHeight) {
    aspect = img.naturalWidth / img.naturalHeight;
  }
  if (!aspect && item.width && item.height) aspect = item.width / item.height;
  if (!aspect) aspect = 1;
  /* 预览最终始终是照片原始比例；正方形网格只决定它从多大的方形格子起步。 */
  const previewAspect = aspect;
  const startRect = tileMorphRect(tile, { unpressed: true }) || tileRect;
  const start = {
    left: startRect.left - sceneRect.left,
    top: startRect.top - sceneRect.top,
    width: startRect.width,
    height: startRect.height,
  };

  const minTop = Math.max(12, contentTop + 8);
  const gap = 20;
  /* 所有项目使用同一个前移比例；不按各自宽高比单独设定放大上限。 */
  const previewForwardScale = 1.22;
  const centralSquare =
    Math.min(tileRect.width, tileRect.height) * previewForwardScale;
  /* 两种视图共用同一个终点尺寸：先放大中间正方形，再展开被挡住的部分。 */
  let width;
  let height;
  if (previewAspect >= 1) {
    height = centralSquare;
    width = height * previewAspect;
  } else {
    width = centralSquare;
    height = width / previewAspect;
  }
  if (width > availableWidth) {
    width = availableWidth;
    height = width / previewAspect;
  }
  const previewMaxHeight = Math.max(140, contentBottom - contentTop - 24);
  if (height > previewMaxHeight) {
    height = previewMaxHeight;
    width = height * previewAspect;
  }
  /* 当前右键/空格预览尺寸作为「小」的基准；中、大档在此基础上
     整体放大，再按项目区可用宽高封顶，不会撑出内容区。 */
  const previewMagnification = contextCropMode ? 1 : viewerPreviewScale();
  if (previewMagnification > 1) {
    width *= previewMagnification;
    height *= previewMagnification;
    if (width > availableWidth) {
      width = availableWidth;
      height = width / previewAspect;
    }
    if (height > previewMaxHeight) {
      height = previewMaxHeight;
      width = height * previewAspect;
    }
  }

  const centerX = start.left + start.width / 2;
  const centerY = start.top + start.height / 2;
  const minLeft = contentLeft + contentMargin;
  const maxLeft = Math.max(minLeft, contentRight - width - contentMargin);
  const desiredTop = centerY - height / 2;
  const belowTop = contentBottom - menuHeight - gap - height - 12;
  const canFitBelow = belowTop >= minTop;
  const contentAvailableHeight = Math.max(120, contentBottom - contentTop - 24);
  const needsSideLayout = !canFitBelow;
  let sideMenu = null;
  let targetTop;
  let target;
  if (needsSideLayout) {
    /* 内容和菜单竖着放不下时，不把预览搬到中间：保留它原本会落到的大致位置，
       只按左右余量选择一条侧边并适度收窄，让菜单贴着放大后的项目。 */
    const rightCenterLimit = contentRight - contentMargin - gap - menuWidth;
    const leftCenterLimit = contentLeft + contentMargin + gap + menuWidth;
    const rightWidthCapacity = Math.max(0, (rightCenterLimit - centerX) * 2);
    const leftWidthCapacity = Math.max(0, (centerX - leftCenterLimit) * 2);
    const originalRight = start.left + start.width;
    const originalLeft = start.left;
    const canUseRightAtOriginal =
      originalRight + gap + menuWidth <= contentRight - contentMargin;
    const canUseLeftAtOriginal =
      originalLeft - gap - menuWidth >= contentLeft + contentMargin;
    const contentCenterX = (contentLeft + contentRight) / 2;
    let useRight = centerX < contentCenterX;
    if (useRight && !canUseRightAtOriginal && canUseLeftAtOriginal)
      useRight = false;
    else if (!useRight && !canUseLeftAtOriginal && canUseRightAtOriginal)
      useRight = true;
    const sideWidthCapacity = Math.max(
      80,
      useRight ? rightWidthCapacity : leftWidthCapacity,
    );
    if (width > sideWidthCapacity) {
      width = sideWidthCapacity;
      height = width / previewAspect;
    }
    if (height > contentAvailableHeight) {
      height = contentAvailableHeight;
      width = height * previewAspect;
    }
    let previewLeft = Math.max(
      contentLeft + contentMargin,
      Math.min(centerX - width / 2, contentRight - contentMargin - width),
    );
    const sideTargetTop = Math.max(
      minTop,
      Math.min(desiredTop, contentBottom - contentMargin - height),
    );
    let rightMenuLeft = previewLeft + width + gap;
    let leftMenuLeft = previewLeft - gap - menuWidth;
    let rightFits = rightMenuLeft + menuWidth <= contentRight - contentMargin;
    let leftFits = leftMenuLeft >= contentLeft + contentMargin;
    const menuOnRight = useRight ? rightFits : !leftFits && rightFits;
    /* 窄窗口中的右侧项目可能同时放不下预览和菜单。先保持所选侧边，
       等比收窄预览，让“照片 + 间距 + 菜单”整体落在内容边界内。 */
    if (!leftFits && !rightFits) {
      const sideGroupWidth = menuWidth + gap;
      width = Math.max(
        80,
        Math.min(
          width,
          contentRight - contentLeft - contentMargin * 2 - sideGroupWidth,
        ),
      );
      height = width / previewAspect;
      previewLeft = menuOnRight
        ? contentLeft + contentMargin
        : contentLeft + contentMargin + sideGroupWidth;
      rightFits =
        previewLeft + width + gap + menuWidth <= contentRight - contentMargin;
      leftFits = previewLeft - gap - menuWidth >= contentLeft + contentMargin;
      rightMenuLeft = previewLeft + width + gap;
      leftMenuLeft = previewLeft - gap - menuWidth;
    }
    const menuLeft = menuOnRight ? rightMenuLeft : leftMenuLeft;
    target = { left: previewLeft, top: sideTargetTop, width, height };
    sideMenu = { side: menuOnRight ? "right" : "left", left: menuLeft };
  } else if (canFitBelow) {
    targetTop = Math.min(Math.max(minTop, desiredTop), belowTop);
    target = {
      left: Math.max(minLeft, Math.min(centerX - width / 2, maxLeft)),
      top: targetTop,
      width,
      height,
    };
  } else {
    /* 菜单放下方会越界时，项目保持同样大小，改为整体上移并把菜单放到上方。 */
    targetTop = Math.max(
      minTop,
      Math.min(desiredTop, contentBottom - height - 12),
    );
    if (targetTop - gap - menuHeight < minTop) {
      targetTop = Math.min(
        contentBottom - height - 12,
        minTop + menuHeight + gap,
      );
    }
    target = {
      left: Math.max(minLeft, Math.min(centerX - width / 2, maxLeft)),
      top: targetTop,
      width,
      height,
    };
  }

  if (mode === "details" || contextPreviewOnly) {
    /* 信息卡从项目侧面展开，不再需要给下方菜单留位置。项目自身的尺寸
       足以从原格子顶边向下展开时，保持这条顶边不动，让放大只向下长；
       只有贴近内容区底边时才向上收，避免无谓地把项目搬到画面中部。 */
    const preferredDownwardTop = Math.max(minTop, start.top);
    const downwardLimit = contentBottom - 12 - target.height;
    target.top = Math.min(preferredDownwardTop, downwardLimit);
  }

  contextSourceTarget = { ...target };
  source.className = "context-source";
  source.style.left = `${target.left}px`;
  source.style.top = `${target.top}px`;
  source.style.width = `${target.width}px`;
  source.style.height = `${target.height}px`;
  source.style.borderRadius = "7px";
  source.style.transformOrigin = "0 0";
  source.style.transform = "none";
  source.innerHTML = "";
  contextSourceImg = null;
  contextSourceVideo = null;
  let startContextVideo = null;
  if (item.kind === "video") {
    const video = document.createElement("video");
    video.className = "context-source-video";
    video.src = fileUrl(item);
    video.poster = openingPosterUrl(item);
    video.loop = true;
    video.playsInline = true;
    video.preload = "auto";
    applyPreviewAudioPreference(video);
    video.disablePictureInPicture = true;
    video.setAttribute("disablepictureinpicture", "");
    video.setAttribute("disableremoteplayback", "");
    source.append(video);
    contextSourceVideo = video;
    startContextVideo = () => {
      if (!contextMenuOpen || !video.isConnected) return;
      applyPreviewAudioPreference(video);
      video.play().catch(() => {});
    };
    video.addEventListener("loadeddata", () => {
      if (
        contextMenuOpen &&
        contextSourceVideo === video &&
        contextSourceAnim?.playState === "finished"
      ) {
        startContextVideo();
      }
    });
  } else {
    /* 网格图只负责预览展开时的即时占位。最终画面统一走查看器的大图接口：
       普通格式直接给原图，RAW / HEIC 等无法直接显示的格式由服务端转换。 */
    const thumbnailSrc =
      img?.currentSrc || img?.src || itemThumbUrl(item, 1600, "inside");
    const previewFallback = document.createElement("img");
    previewFallback.className = "context-source-fallback";
    previewFallback.src = thumbnailSrc;
    previewFallback.alt = "";
    previewFallback.draggable = false;
    previewFallback.decoding = "async";
    source.append(previewFallback);
    const sourceImg = document.createElement("img");
    sourceImg.className = "context-source-image";
    sourceImg.src = contextCropMode
      ? itemThumbUrl(item, 1600, "inside")
      : viewItemUrl(item);
    sourceImg.alt = "";
    sourceImg.draggable = false;
    sourceImg.loading = "eager";
    sourceImg.decoding = "async";
    sourceImg.fetchPriority = "high";
    sourceImg.style.position = "absolute";
    sourceImg.style.inset = "0";
    sourceImg.style.margin = "auto";
    sourceImg.style.objectFit = "fill";
    sourceImg.style.transformOrigin = "50% 50%";
    sourceImg.style.opacity = "0";
    source.append(sourceImg);
    contextSourceImg = sourceImg;
    let highQualityRevealed = false;
    const revealHighQuality = async () => {
      if (
        highQualityRevealed ||
        !sourceImg.isConnected ||
        contextSourceImg !== sourceImg
      )
        return;
      highQualityRevealed = true;
      /* 先等大图完成解码和实际绘制，再撤掉缩略图层。两层不能同时做
         半透明交叉，否则交叉过程中会短暂透出背景，看起来闪一下。 */
      await sourceImg.decode?.().catch(() => {});
      if (
        !sourceImg.isConnected ||
        contextSourceImg !== sourceImg ||
        !contextMenuOpen
      )
        return;
      layoutContextSourceImage();
      sourceImg.style.opacity = "1";
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      if (
        sourceImg.isConnected &&
        contextSourceImg === sourceImg &&
        contextMenuOpen
      ) {
        previewFallback.style.opacity = "0";
        previewFallback.remove();
      }
    };
    sourceImg.addEventListener("load", revealHighQuality, { once: true });
    if (sourceImg.complete && sourceImg.naturalWidth > 0) {
      void revealHighQuality();
    }
    layoutContextSourceImage();
    /* 照片墙资料库右键只抬起静态封面用于裁剪，不启动实况伴生视频。 */
    const liveVideo = contextCropMode ? 0 : liveVideoId(item);
    if (liveVideo) {
      const video = document.createElement("video");
      video.className = "context-source-video context-source-live-video";
      video.src = fileUrl(liveVideo);
      video.loop = false;
      video.playsInline = true;
      video.preload = "auto";
      video.disablePictureInPicture = true;
      video.setAttribute("disablepictureinpicture", "");
      video.setAttribute("disableremoteplayback", "");
      const revealContextLive = () => {
        if (contextSourceVideo !== video) return;
        video.classList.add("is-playing");
        applyPreviewAudioPreference(video, { live: true });
        setLiveInfoBreathing($("#contextMenu"), true);
      };
      const waitForContextLiveFrame = () => {
        if (typeof video.requestVideoFrameCallback === "function") {
          video.requestVideoFrameCallback(() => revealContextLive());
          return;
        }
        video.addEventListener(
          "playing",
          () => {
            requestAnimationFrame(() =>
              requestAnimationFrame(revealContextLive),
            );
          },
          { once: true },
        );
      };
      video.addEventListener("ended", () => {
        if (contextSourceVideo !== video) return;
        video.classList.remove("is-playing");
        video.muted = true;
        setLiveInfoBreathing($("#contextMenu"), false);
      });
      source.append(video);
      contextSourceVideo = video;
      startContextVideo = () => {
        if (
          !contextMenuOpen ||
          contextSourceVideo !== video ||
          !video.isConnected
        )
          return;
        if (!video.paused) return;
        /* 右键实况预览同样等首帧就绪后再和声音一起交接。 */
        video.muted = true;
        video.volume = 1;
        waitForContextLiveFrame();
        video.play().catch(() => {});
      };
      video.addEventListener("loadeddata", () => {
        if (
          contextMenuOpen &&
          contextSourceVideo === video &&
          contextSourceAnim?.playState === "finished"
        ) {
          startContextVideo();
        }
      });
    }
  }

  const menuOnTop = !sideMenu && !canFitBelow;
  menu.dataset.contextSide = sideMenu?.side || "";
  menu.dataset.contextMode = mode;
  menu.style.transformOrigin = sideMenu
    ? sideMenu.side === "right"
      ? "0 0"
      : "100% 0"
    : menuOnTop
      ? "50% 100%"
      : "50% 0";
  const renderedContextItemCount = $("#content").querySelectorAll(
    ".photo-grid .tile[data-index]",
  ).length;
  $(".main").classList.toggle(
    "is-context-backdrop-cheap",
    !contextCropMode &&
      renderedContextItemCount > CONTEXT_BACKDROP_BLUR_MAX_ITEMS,
  );
  /* 照片墙资料库右键只抬起当前照片做裁剪，其它照片保持清晰。 */
  if (!contextCropMode) $(".main").classList.add("is-context-background");
  tile.classList.add("is-context-origin");
  contextItemIndex = index;
  contextTile = tile;
  contextMenuOpen = true;
  document.documentElement.classList.add("context-preview-open");
  contextSourceStart = start;
  let finalMenuWidth = menuWidth;
  if (mode === "details") {
    /* 单击右键直接把信息卡作为浮层内容，沿用操作菜单的缩放入场；
       卡片在项目空间较宽的一侧跟随项目的实时边缘，并与项目保持间距。 */
    menu.classList.add("is-item-detail");
    menu.setAttribute("role", "dialog");
    menu.setAttribute("aria-label", "项目详细");
    menu.innerHTML = contextItemInfoHTML(item);
    bindContextMapPreview(menu);
    bindContextDetailAdjustButton(menu);
    finalMenuWidth = Math.min(
      CONTEXT_INFO_CARD_WIDTH,
      Math.max(250, availableWidth),
    );
    menu.style.width = `${finalMenuWidth}px`;
    menu.style.height = "";
    const infoHeight = Math.min(
      menu.getBoundingClientRect().height,
      Math.max(1, contentBottom - contentTop - CONTEXT_DETAIL_EDGE * 2),
    );
    menu.style.height = `${infoHeight}px`;
    /* 信息卡保持固定尺寸；放大后的预览必须给它让出横向空间。 */
    const detailPreviewWidthLimit = Math.max(
      140,
      contentRight -
        contentLeft -
        contentMargin * 2 -
        finalMenuWidth -
        CONTEXT_DETAIL_GAP,
    );
    if (target.width > detailPreviewWidthLimit) {
      target.width = detailPreviewWidthLimit;
      target.height = target.width / previewAspect;
    }
    const infoPreferredSide =
      target.left + target.width / 2 < (contentLeft + contentRight) / 2
        ? "right"
        : "left";
    /* 放大后可能刚好占满“照片 + 间距 + 信息卡”的总宽度；此时把照片
       贴近对应侧边缘，而不是让信息卡退回照片中央。 */
    if (infoPreferredSide === "right") {
      const maxSourceLeft =
        contentRight -
        contentMargin -
        finalMenuWidth -
        CONTEXT_DETAIL_GAP -
        target.width;
      target.left = Math.max(
        contentLeft + contentMargin,
        Math.min(target.left, maxSourceLeft),
      );
    } else {
      const minSourceLeft =
        contentLeft + contentMargin + finalMenuWidth + CONTEXT_DETAIL_GAP;
      target.left = Math.min(
        contentRight - contentMargin - target.width,
        Math.max(target.left, minSourceLeft),
      );
    }
    const infoPlacementFor = (box) =>
      placeContextDetailCard(
        {
          left: sceneRect.left + box.left,
          top: sceneRect.top + box.top,
          right: sceneRect.left + box.left + box.width,
          bottom: sceneRect.top + box.top + box.height,
        },
        finalMenuWidth,
        infoHeight,
        contentRect,
        sceneRect,
        { preferredSide: infoPreferredSide },
      );
    let targetInfoPlacement = infoPlacementFor(target);
    /* 并排时项目和卡片共用顶边。若卡片较高、只能贴到内容区底边，
       项目跟着卡片的顶边一起上移，避免只剩底边对齐而出现明显错层。 */
    if (targetInfoPlacement.side && targetInfoPlacement.top < target.top) {
      target.top = targetInfoPlacement.top;
      targetInfoPlacement = infoPlacementFor(target);
    }
    const startInfoPlacement = infoPlacementFor(start);
    const detailSide = contextDetailPlacementSide(
      target,
      targetInfoPlacement,
      infoPreferredSide,
    );
    const detailStartScale = contextDetailCompanionScale(start, target);
    const detailStartPlacement = contextDetailCardStartPlacement(
      start,
      target,
      { ...targetInfoPlacement, width: finalMenuWidth, height: infoHeight },
      detailSide,
      detailStartScale,
    );
    contextMenuTargetPlacement = {
      ...targetInfoPlacement,
      width: finalMenuWidth,
      height: infoHeight,
    };
    contextMenuStartPlacement = {
      ...(detailStartPlacement || startInfoPlacement),
      width: finalMenuWidth * detailStartScale,
      height: infoHeight * detailStartScale,
      scale: detailStartScale,
    };
    menu.dataset.contextSide = detailSide;
  } else if (!contextCropMode && !contextPreviewOnly) {
    /* Ctrl + 右键操作菜单与信息卡使用同一套定位和跟随规则：
       贴在同一侧，保持固定间距，并按照片相同的整体比例缩放。 */
    const actionPreferredSide =
      sideMenu?.side ||
      (target.left + target.width / 2 < (contentLeft + contentRight) / 2
        ? "right"
        : "left");
    const placeActionMenu = (box) =>
      placeContextDetailCard(
        {
          left: sceneRect.left + box.left,
          top: sceneRect.top + box.top,
          right: sceneRect.left + box.left + box.width,
          bottom: sceneRect.top + box.top + box.height,
        },
        menuWidth,
        menuHeight,
        contentRect,
        sceneRect,
        { preferredSide: actionPreferredSide },
      );
    let actionTargetPlacement = placeActionMenu(target);
    /* 与信息卡一致：并排时两者共用顶边；卡片因底边限制上移时，
       照片也同步上移，放大过程中不会先分开再咬合。 */
    if (actionTargetPlacement.side && actionTargetPlacement.top < target.top) {
      target.top = actionTargetPlacement.top;
      actionTargetPlacement = placeActionMenu(target);
    }
    const actionSide = contextDetailPlacementSide(
      target,
      actionTargetPlacement,
      actionPreferredSide,
    );
    const actionStartScale = contextDetailCompanionScale(start, target);
    const actionStartPlacement = contextDetailCardStartPlacement(
      start,
      target,
      {
        ...actionTargetPlacement,
        width: menuWidth,
        height: menuHeight,
      },
      actionSide,
      actionStartScale,
    );
    contextMenuTargetPlacement = {
      ...actionTargetPlacement,
      width: menuWidth,
      height: menuHeight,
    };
    contextMenuStartPlacement = {
      ...(actionStartPlacement || actionTargetPlacement),
      width: menuWidth * actionStartScale,
      height: menuHeight * actionStartScale,
      scale: actionStartScale,
    };
    menu.dataset.contextSide = actionSide;
  }

  contextSourceTarget = { ...target };
  source.style.left = `${target.left}px`;
  source.style.top = `${target.top}px`;
  source.style.width = `${target.width}px`;
  source.style.height = `${target.height}px`;
  source.style.transform = "none";
  layoutContextSourceImage();

  if (contextCropMode) {
    contextSourceAnim = source.animate(
      [
        {
          left: `${start.left}px`,
          top: `${start.top}px`,
          width: `${start.width}px`,
          height: `${start.height}px`,
        },
        {
          left: `${target.left}px`,
          top: `${target.top}px`,
          width: `${target.width}px`,
          height: `${target.height}px`,
        },
      ],
      {
        duration: previewMotionDuration,
        easing: CONTEXT_PREVIEW_EASING,
        fill: "forwards",
      },
    );
  } else {
    contextSourceAnim = animateContextPreview(
      source, start, target, target, previewMotionDuration, true,
    );
  }
  contextSourceAnim.finished.then(
    () => {
      startContextVideo?.();
    },
    () => {},
  );
  if (contextPreviewOnly) {
    menu.style.visibility = "hidden";
    menu.style.pointerEvents = "none";
    menu.style.opacity = "0";
  } else if (contextCropMode) {
    menu.style.display = "none";
  } else {
    menu.style.left = `${contextMenuTargetPlacement.left}px`;
    menu.style.top = `${contextMenuTargetPlacement.top}px`;
    menu.style.width = `${finalMenuWidth}px`;
    menu.style.transformOrigin = "0 0";
    menu.style.transform = "none";
    menu.style.opacity = "0";
    contextMenuAnim = reducedMotion
      ? menu.animate([{ opacity: 0 }, { opacity: 1 }], {
          duration: DIALOG_REDUCED_MS,
          fill: "both",
        })
      : animateContextPreview(
          menu, contextMenuStartPlacement, contextMenuTargetPlacement,
          contextMenuTargetPlacement, previewMotionDuration, true, 0,
        );
  }

  const finalizeMenu = () => {
    if (!contextMenuOpen) return;
    layoutContextSourceImage();
    contextMenuAnim?.cancel();
    contextMenuAnim = null;
    if (contextCropMode) {
      menu.style.display = "none";
      if (!contextCropSession) showContextCrop(item);
      return;
    }
    menu.style.width = `${finalMenuWidth}px`;
    menu.style.opacity = contextPreviewOnly ? "0" : "1";
    menu.style.transform = "none";
  };
  const finalizeToken = ++contextMotionToken;
  setTimeout(() => {
    if (contextMotionToken === finalizeToken) finalizeMenu();
  }, previewMotionDuration + 50);
}

function prepareContextSelection(index) {
  state.select = true;
  state.copyTarget = false;
  state.copyTargetParentId = null;
  state.selected = new Set([index]);
  state.selectedTrashAlbums.clear();
  state.cursor = index;
}

function syncAlbumCoverThumbnail(albumId) {
  const album = albumById(Number(albumId));
  const coverId = album?.coverIds?.[0];
  if (!album || coverId == null) return false;
  const image = document.querySelector(
    `#sidebarList .nav-item[data-id="${album.id}"] .thumb img`,
  );
  if (!image) return false;
  const nextUrl = coverThumbUrl(coverId, 200, album.coverVersions?.[coverId]);
  if (image.getAttribute("src") !== nextUrl) image.src = nextUrl;
  return true;
}

async function setItemAsAlbumCover(item) {
  const albumId = typeof state.activeId === "number" ? state.activeId : null;
  const album = albumId ? albumById(albumId) : null;
  if (!album || !item) return;
  const beforeAlbums = state.albums;
  try {
    const res = await api(`/api/albums/${albumId}/cover`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemId: item.id }),
    });
    await preloadChangedCoverThumbs(beforeAlbums, res.state);
    applyState(res.state);
    /* 封面变化不影响当前照片集合；只换侧栏缩略图，避免整片网格重建。 */
    syncAlbumCoverThumbnail(albumId);
    rebaseRenderedContentViewAfterMetadataUpdate();
    syncToolbarForState();
    try {
      lastRev = (await api("/api/revision")).rev;
    } catch {}
  } catch (err) {
    alert(err.message);
  }
}

function beginImmediateContextRemoval() {
  const content = $("#content");
  content.classList.add("is-context-item-removal-snap");
  closeItemContextMenu(true);
  const beforeLayout = capturePhotoLayout();
  content.classList.remove("is-context-item-removal-snap");
  return beforeLayout;
}

async function runContextAction(action) {
  const index = contextItemIndex;
  const item = state.items[index];
  if (!item) {
    closeItemContextMenu(true);
    return;
  }
  const moveMode = isUnfiledAlbum(albumById(state.activeId));
  if (action === "details") {
    expandContextDetail(item);
    return;
  }
  if (action === "delete") {
    const beforeLayout = beginImmediateContextRemoval();
    void trashSelected([item], { beforeLayout });
    return;
  }
  if (action === "remove") {
    const albumId = typeof state.activeId === "number" ? state.activeId : null;
    if (!albumId) {
      closeItemContextMenu(true);
      return;
    }
    const beforeLayout = beginImmediateContextRemoval();
    void removeSelectedFromAlbum([item], { albumId, beforeLayout });
    return;
  }

  /* 所有会改变背景内容或进入下一层界面的动作，都等预览完整落回缩略图。
     否则菜单还在收回时，底下的网格已经重绘或进入补位，会在动画中段
     突然换画面。删除和移出相簿单独走上面的即时交接路径。 */
  await closeItemContextMenu(false);

  if (action === "show-library") {
    void showItemInLibrary(item.id);
    return;
  }
  if (action === "favorite") {
    void favoriteItems([item]);
    return;
  }
  if (action === "add-album") {
    contextAddToAlbumPending = true;
    prepareContextSelection(index);
    openCopyTargetView(moveMode ? "move" : "add");
    return;
  }
  if (action === "cover") {
    void setItemAsAlbumCover(item);
    return;
  }
  if (action === "copy") {
    prepareContextSelection(index);
    copySelectedItems();
    return;
  }
  if (action === "restore-location") {
    void restoreSelectedMetadata("location", [item]);
    return;
  }
  if (action === "restore-camera") {
    void saveSelectedCameraDevice(null, [item]);
    return;
  }
  if (action === "restore-date") {
    void restoreSelectedMetadata("date", [item]);
    return;
  }
}

async function ensureProgressiveTileRendered(index) {
  let tile = tileAt(index);
  if (tile) return tile;
  let passes = 0;
  while (!tile && progressivePhotoGridBatch && passes < 1000) {
    const next = nextProgressiveGridSpec();
    if (!next) break;
    appendProgressivePhotoGridChunk(next.spec);
    tile = tileAt(index);
    passes += 1;
    if (!tile && passes % 4 === 0) {
      await new Promise(requestAnimationFrame);
    }
  }
  return tile;
}

async function showItemInLibrary(itemId) {
  const targetId = Number(itemId);
  if (!Number.isInteger(targetId)) return;

  resetTransientAlbumFilters();
  state.zoomAnchorId = targetId;

  await select("library");
  if (state.activeId !== "library") return;
  /* 图库切换会在下一帧恢复上一次的滚动位置。必须等这次恢复结束后
     再定位目标，否则旧 scrollTop 会把刚设置的定位滚动覆盖掉。 */
  await new Promise(requestAnimationFrame);
  await new Promise(requestAnimationFrame);

  const index = state.items.findIndex((entry) => Number(entry.id) === targetId);
  if (index < 0) {
    toast("图库中找不到这个项目");
    return;
  }

  state.cursor = index;
  const tile = await ensureProgressiveTileRendered(index);
  if (!tile?.isConnected) {
    toast("图库中找不到这个项目");
    return;
  }

  await new Promise(requestAnimationFrame);
  const content = $("#content");
  const tileRect = tile.getBoundingClientRect();
  const contentRect = content.getBoundingClientRect();
  const targetTop =
    content.scrollTop +
    tileRect.top -
    contentRect.top -
    (content.clientHeight - tileRect.height) / 2;
  content.scrollTo({
    top: Math.max(0, targetTop),
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : "smooth",
  });

  tile.classList.remove("is-library-located");
  void tile.offsetWidth;
  tile.classList.add("is-library-located");
  window.setTimeout(() => {
    tile.classList.remove("is-library-located");
  }, 1800);
  syncGalleryTabStops();
}

function clampContextDetailPosition() {
  const menu = $("#contextMenu");
  if (!contextMenuOpen || !menu.classList.contains("is-item-detail")) return;
  const sceneRect = $("#contextScene").getBoundingClientRect();
  const contentRect = $("#content").getBoundingClientRect();
  const inset = 8;
  const minLeft = contentRect.left - sceneRect.left + inset;
  const minTop = contentRect.top - sceneRect.top + inset;
  const maxLeft = Math.max(
    minLeft,
    contentRect.right - sceneRect.left - inset - menu.offsetWidth,
  );
  const maxTop = Math.max(
    minTop,
    contentRect.bottom - sceneRect.top - inset - menu.offsetHeight,
  );
  menu.style.left = `${Math.min(
    Math.max(minLeft, parseFloat(menu.style.left) || minLeft),
    maxLeft,
  )}px`;
  menu.style.top = `${Math.min(
    Math.max(minTop, parseFloat(menu.style.top) || minTop),
    maxTop,
  )}px`;
}

function endContextDetailDrag(event) {
  const drag = contextDetailDrag;
  if (!drag || (event.pointerId != null && event.pointerId !== drag.pointerId))
    return;
  contextDetailDrag = null;
  $("#contextMenu").classList.remove("is-dragging");
  try {
    drag.handle.releasePointerCapture(drag.pointerId);
  } catch {}
  clampContextDetailPosition();
}

$("#contextMenu").addEventListener("pointerdown", (event) => {
  if (
    !contextMenuOpen ||
    !$("#contextMenu").classList.contains("is-item-detail")
  )
    return;
  const handle = event.target.closest?.(
    ".context-detail-view .viewer-info-head",
  );
  if (
    !handle ||
    event.button !== 0 ||
    event.isPrimary === false ||
    event.target.closest("button, a, input, textarea, select")
  )
    return;
  const menu = $("#contextMenu");
  const sceneRect = $("#contextScene").getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  contextDetailAnim?.cancel();
  contextDetailAnim = null;
  clearContextDetailContentMotion();
  contextDetailDrag = {
    pointerId: event.pointerId,
    handle,
    startX: event.clientX,
    startY: event.clientY,
    left: menuRect.left - sceneRect.left,
    top: menuRect.top - sceneRect.top,
  };
  menu.style.left = `${contextDetailDrag.left}px`;
  menu.style.top = `${contextDetailDrag.top}px`;
  menu.classList.add("is-dragging");
  try {
    handle.setPointerCapture(event.pointerId);
  } catch {}
  event.preventDefault();
  event.stopPropagation();
});

$("#contextMenu").addEventListener("pointermove", (event) => {
  const drag = contextDetailDrag;
  if (!drag || event.pointerId !== drag.pointerId) return;
  const menu = $("#contextMenu");
  menu.style.left = `${drag.left + event.clientX - drag.startX}px`;
  menu.style.top = `${drag.top + event.clientY - drag.startY}px`;
  clampContextDetailPosition();
  event.preventDefault();
});

$("#contextMenu").addEventListener("pointerup", endContextDetailDrag);
$("#contextMenu").addEventListener("pointercancel", endContextDetailDrag);
$("#contextMenu").addEventListener(
  "lostpointercapture",
  endContextDetailDrag,
  true,
);

const contextCropLayerEl = $("#contextCropLayer");
const contextCropFrameEl = $("#contextCropFrame");

contextCropLayerEl?.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  if (!contextCropSession || !contextCropImageRect) return;
  const sceneRect = $("#contextScene").getBoundingClientRect();
  const x = event.clientX - sceneRect.left;
  const y = event.clientY - sceneRect.top;
  const image = contextCropImageRect;
  const overPhoto =
    x >= image.left &&
    x <= image.left + image.width &&
    y >= image.top &&
    y <= image.top + image.height;
  if (!overPhoto) closeItemContextMenu();
});

contextCropFrameEl?.addEventListener("pointerdown", (event) => {
  if (
    !contextCropSession ||
    event.button !== 0 ||
    contextCropFrameEl.classList.contains("is-confirming") ||
    event.target.closest(".photo-wall-crop-action")
  )
    return;
  event.preventDefault();
  event.stopPropagation();
  const image = contextCropImageRect;
  if (!image) return;
  contextCropDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    x: contextCropFrameState.x,
    y: contextCropFrameState.y,
    side:
      parseFloat(contextCropFrameEl.style.width) ||
      Math.min(image.width, image.height),
    image,
  };
  contextCropFrameEl.setPointerCapture?.(event.pointerId);
  contextCropFrameEl.classList.add("is-dragging");
});

contextCropFrameEl?.addEventListener("pointermove", (event) => {
  const drag = contextCropDrag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  const half = drag.side / 2;
  const x = Math.min(
    (drag.image.width - half) / drag.image.width,
    Math.max(half / drag.image.width, drag.x + dx / drag.image.width),
  );
  const y = Math.min(
    (drag.image.height - half) / drag.image.height,
    Math.max(half / drag.image.height, drag.y + dy / drag.image.height),
  );
  contextCropFrameState = { ...contextCropFrameState, x, y };
  layoutContextCropFrame();
});

const endContextCropDrag = (event) => {
  if (!contextCropDrag || contextCropDrag.pointerId !== event.pointerId) return;
  try {
    contextCropFrameEl.releasePointerCapture?.(event.pointerId);
  } catch {}
  contextCropDrag = null;
  contextCropFrameEl.classList.remove("is-dragging");
};

contextCropFrameEl?.addEventListener("pointerup", endContextCropDrag);
contextCropFrameEl?.addEventListener("pointercancel", endContextCropDrag);
contextCropFrameEl?.addEventListener("lostpointercapture", endContextCropDrag);

contextCropLayerEl?.addEventListener(
  "wheel",
  (event) => {
    if (!contextCropSession || !contextCropImageRect) return;
    const image = contextCropImageRect;
    const sceneRect = $("#contextScene").getBoundingClientRect();
    const x = event.clientX - sceneRect.left;
    const y = event.clientY - sceneRect.top;
    if (
      x < image.left ||
      y < image.top ||
      x > image.left + image.width ||
      y > image.top + image.height
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    const shortEdge = Math.min(image.width, image.height);
    const current = contextCropFrameState.size * shortEdge;
    const next = Math.min(
      shortEdge,
      Math.max(shortEdge * 0.5, current * Math.exp(-event.deltaY * 0.0015)),
    );
    contextCropFrameState = {
      ...contextCropFrameState,
      size: next / shortEdge,
    };
    layoutContextCropFrame();
  },
  { passive: false },
);

$("#contextCropReset")?.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  contextCropFrameState = { x: 0.5, y: 0.5, size: 1 };
  layoutContextCropFrame();
});
$("#contextCropCurrent")?.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  contextCropFrameState = { ...contextCropOriginalState };
  layoutContextCropFrame();
});
$("#contextCropConfirm")?.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  contextCropConfirmAnim = animateCropConfirmation(contextCropFrameEl);
  void saveContextCrop(contextCropConfirmAnim);
});
$("#contextCropCancel")?.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  closeItemContextMenu(event.detail === 0);
});

$("#contextMenu").addEventListener("click", (e) => {
  const locationEdit = e.target.closest(
    "[data-context-location-add], [data-context-location-adjust]",
  );
  if (locationEdit) {
    e.preventDefault();
    e.stopPropagation();
    const item = state.items[contextItemIndex];
    closeItemContextMenu(true);
    requestAnimationFrame(() => {
      if (item) void askMetadataLocation([item]);
    });
    return;
  }
  const locationPreview = e.target.closest("[data-context-location-preview]");
  if (locationPreview) {
    e.preventDefault();
    e.stopPropagation();
    const item = state.items[contextItemIndex];
    closeItemContextMenu(true);
    requestAnimationFrame(() => {
      if (item) void askMetadataLocation([item], { readOnly: true });
    });
    return;
  }
  const path = e.target.closest(".viewer-info-path");
  if (path) {
    e.preventDefault();
    e.stopPropagation();
    revealItemInDisk(path.dataset.itemId);
    return;
  }
  const adjust = e.target.closest("[data-context-detail-adjust]");
  if (adjust) {
    e.preventDefault();
    e.stopPropagation();
    openContextDate({ anchorRect: adjust.getBoundingClientRect() });
    return;
  }
  const row = e.target.closest("[data-context-action]");
  if (!row) return;
  e.preventDefault();
  e.stopPropagation();
  void runContextAction(row.dataset.contextAction);
});

$("#contextSource").addEventListener("click", (e) => {
  if (!contextMenuOpen) return;
  e.preventDefault();
  e.stopPropagation();
  const rect = contextTile?.getBoundingClientRect();
  const overTile =
    !!rect &&
    e.clientX >= rect.left &&
    e.clientX <= rect.right &&
    e.clientY >= rect.top &&
    e.clientY <= rect.bottom;
  closeItemContextMenu(false, { keepShadow: overTile });
});

$("#contextScene").addEventListener("click", (e) => {
  if (contextDateOpen) {
    if (e.target.closest("#contextDatePopover")) return;
    closeContextDate();
    return;
  }
  if (e.target.closest("#contextMenu, #contextSource")) return;
  closeItemContextMenu(false, { keepShadow: false });
});
$("#contextScene").addEventListener("contextmenu", (e) => {
  e.preventDefault();
  e.stopPropagation();
});
document.addEventListener(
  "contextmenu",
  (e) => {
    if (!contextMenuOpen) return;
    e.preventDefault();
    e.stopPropagation();
  },
  true,
);

// Let Fotora's own handlers run first. Keep native editing menus in text fields.
document.addEventListener("contextmenu", (event) => {
  const target = event.target;
  if (event.defaultPrevented || target.isContentEditable ||
      target.closest?.("input, textarea, select")) return;
  event.preventDefault();
});

function canOpenItemContext(tile) {
  return (
    !!tile &&
    !galleryGridActionLocked() &&
    !state.select &&
    !state.copyTarget &&
    state.activeId !== "trash" &&
    state.activeId !== "photoWall" &&
    !state.photoWall &&
    $("#viewer").hidden
  );
}

$("#content").addEventListener("contextmenu", async (e) => {
  const galleryGrid =
    e.target instanceof Element
      ? e.target.closest("#content .photo-grid")
      : null;
  if (galleryGrid && canZoomGallery() && galleryGridActionLocked()) {
    e.preventDefault();
    e.stopPropagation();
    if (state.photoZoom < GALLERY_STANDARD_ZOOM) {
      requestGalleryZoom(1, galleryZoomFocusFromEvent(e, { anchorItem: true }));
    }
    return;
  }
  if (
    state.activeId === "photoWall" &&
    !state.photoWall &&
    state.mosaicWallAlbumId
  ) {
    const mosaicTile = e.target.closest(
      ".mosaic-wall-library-tile[data-index]",
    );
    if (mosaicTile) {
      e.preventDefault();
      e.stopPropagation();
      openWallCropPopup(
        "mosaic",
        Number(mosaicTile.dataset.index),
        e.clientX,
        e.clientY,
      );
      return;
    }
  }
  if (
    state.activeId === "photoWall" &&
    !state.photoWall &&
    state.masonryWallAlbumId
  ) {
    const masonryTile = e.target.closest(
      ".masonry-wall-library-tile[data-index]",
    );
    if (masonryTile) {
      e.preventDefault();
      e.stopPropagation();
      openMasonryCropPopup(
        Number(masonryTile.dataset.index),
        masonryTile,
        e.clientX,
        e.clientY,
      );
      return;
    }
  }
  if (
    state.activeId === "photoWall" &&
    !state.photoWall &&
    state.filmrollWallAlbumId
  ) {
    const filmrollTile = e.target.closest(
      ".filmroll-wall-library-tile[data-index]",
    );
    if (filmrollTile) {
      e.preventDefault();
      e.stopPropagation();
      openFilmrollCropPopup(
        Number(filmrollTile.dataset.index),
        filmrollTile,
        e.clientX,
        e.clientY,
      );
      return;
    }
  }
  if (
    photoWallAlbumSelectionActive() &&
    e.target.closest(".photo-wall-library-card[data-photo-wall-album]")
  ) {
    e.preventDefault();
    return;
  }
  const tile = e.target.closest(".photo-grid .tile[data-index]");
  if (!tile) return;
  const menuModifier = e.ctrlKey || e.metaKey;
  const keyboardOpen = e.button === 0;
  if (state.activeId === "photoWall" && !state.photoWall) {
    e.preventDefault();
    if (
      contextMenuOpen ||
      state.select ||
      state.copyTarget ||
      !$("#viewer").hidden
    )
      return;
    contextPointerX = e.clientX;
    contextPointerY = e.clientY;
    if (menuModifier) {
      /* 照片墙资料库只提供右键裁剪，不开放项目操作菜单。 */
      return;
    }
    /* 右键只在当前照片网格上抬起照片并出现正方形裁剪框；不进入查看器，
       也不显示详细参数卡。需要放大裁剪时仍由左键打开查看器。 */
    openItemContextMenu(Number(tile.dataset.index), tile, { mode: "crop" });
    return;
  }
  /* 普通右键打开信息卡；Ctrl + 右键打开项目操作菜单。 */
  e.preventDefault();
  if (contextMenuOpen || !canOpenItemContext(tile)) {
    return;
  }
  const tileRect = tile.getBoundingClientRect();
  contextPointerX = keyboardOpen
    ? tileRect.left + tileRect.width / 2
    : e.clientX;
  contextPointerY = keyboardOpen
    ? tileRect.top + tileRect.height / 2
    : e.clientY;
  const index = Number(tile.dataset.index);
  const mode = menuModifier ? "actions" : "details";
  if (mode === "details" && !keyboardOpen) {
    await waitForContextMapPreviewBeforeOpen(state.items[index]);
  }
  if (
    !tile.isConnected ||
    contextMenuOpen ||
    state.copyTarget ||
    !canOpenItemContext(tile)
  )
    return;
  openItemContextMenu(index, tile, { mode, keyboard: keyboardOpen });
});
document.addEventListener("pointerdown", (e) => {
  if (wallCropPopup && !wallCropPopup.contains(e.target)) {
    closeWallCropPopup();
  }
});
document.addEventListener("click", (e) => {
  if (!wallCropPopup?.contains(e.target)) return;
  const choice = e.target.closest("[data-wall-ratio-choice]");
  if (!choice || choice.disabled) return;
  e.preventDefault();
  e.stopPropagation();
  void applyWallCropChoice(choice.dataset.wallRatioChoice);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && wallCropPopup) {
    e.preventDefault();
    closeWallCropPopup();
  }
});
let galleryContentScrollFrame = 0;
let galleryContentScrollEndTimer = 0;

function handleGalleryContentScroll() {
  const root = document.documentElement;
  root.classList.add("gallery-is-scrolling");
  clearTimeout(galleryContentScrollEndTimer);
  galleryContentScrollEndTimer = setTimeout(() => {
    galleryContentScrollEndTimer = 0;
    root.classList.remove("gallery-is-scrolling");
    /* 小档滚动中故意延后的高清层，在停下后补一次可见区扫描。 */
    scheduleVisibleGalleryImageSweep();
    if (canZoomGallery()) {
      rememberThumbDecodeViewport();
      queueGalleryAtlasWarm(state.items, { retarget: true });
      if (thumbPrefetchAlive()) {
        retargetThumbPrefetch({ settled: true });
        if (!thumbPrefetchInFlight) scheduleThumbPrefetch(0);
      }
    }
  }, 110);
  if (galleryContentScrollFrame) return;
  galleryContentScrollFrame = requestAnimationFrame(() => {
    galleryContentScrollFrame = 0;
    /* 先定方向再同步虚拟窗口：窗口要知道该往哪一侧多留缓冲。 */
    noteGalleryScrollDirection();
    scheduleProgressivePhotoGridFill();
    /* 滚动事件一帧可能触发几十次。虚拟窗口在同一帧只同步一次，
       不再额外排到下一帧，也不在每个事件里重复关闭浮层。 */
    if (!photoGridLayoutSuspended) syncVirtualPhotoGridWindowNow();
    closeWallCropPopup();
    if (contextMenuOpen) closeItemContextMenu(true);
    scheduleVisibleContextMapPreviews();
    syncBackToTop();
    noteThumbPrefetchScroll();
  });
}

$("#content").addEventListener("scroll", handleGalleryContentScroll, {
  passive: true,
});
window.addEventListener("resize", () => {
  if (contextMenuOpen) closeItemContextMenu(true);
});

/* ---------------------- 回到顶部 ---------------------- */
/* 滚过约一屏后右下角弹簧浮现；点击用 easeInOutCubic 按距离平滑滚回顶。
   选择模式 / 照片墙 / 查看器打开时不出现，避免和底栏 / 浮层打架。
   导入没跑完时也不出现：底栏右下角站着「取消」，两个控件不该抢同一个位置。 */
let backToTopFrame = 0;
let backToTopScrollAnim = 0;

/* 导入从「选好文件夹」到「完成 / 取消落定」整段都算进行中，
   和导出互斥检查用的是同一条判断。 */
function rootImportRunning() {
  return Boolean(state.rootImport) || rootImportInProgress;
}

function syncBackToTop() {
  if (backToTopFrame) return;
  backToTopFrame = requestAnimationFrame(() => {
    backToTopFrame = 0;
    const btn = $("#backToTop");
    const content = $("#content");
    if (!btn || !content) return;
    const show =
      content.scrollTop > content.clientHeight * 0.9 &&
      !state.select &&
      !state.photoWall &&
      $("#viewer").hidden &&
      !state.albumMapOpen &&
      state.activeId !== "locations" &&
      !rootImportRunning() &&
      (!hideBackToTop || backToTopMouseNear);
    btn.classList.toggle("is-visible", show);
    btn.setAttribute("aria-hidden", String(!show));
    btn.tabIndex = show ? 0 : -1;
  });
}

/* 「显示返回顶部按钮」关闭时，改为鼠标靠近右下角才浮现。 */
let backToTopMouseNear = false;
window.addEventListener("pointermove", (e) => {
  if (!hideBackToTop) return;
  const near = innerWidth - e.clientX < 180 && innerHeight - e.clientY < 180;
  if (near !== backToTopMouseNear) {
    backToTopMouseNear = near;
    syncBackToTop();
  }
});
window.addEventListener("pointerout", (e) => {
  if (!hideBackToTop || e.relatedTarget) return;
  if (backToTopMouseNear) {
    backToTopMouseNear = false;
    syncBackToTop();
  }
});

/* 顶栏和选择底栏的左右控件各自感知鼠标距离。两组状态完全独立：
   靠近左侧只改变左侧，靠近右侧只改变右侧；鼠标回到中间内容区后恢复。 */
const CORNER_MATERIAL_ENTER_REACH_PX = 4;
const CORNER_MATERIAL_EXIT_REACH_PX = 28;
const CORNER_MATERIAL_EXIT_DELAY_MS = 110;
const CORNER_MATERIAL_PADDING_PX = 42;
// 横向预留移向按钮的空间，纵向少占第一排照片。离开阈值稍宽，避免边缘闪烁。
const toolbarEnter = { horizontal: 40, vertical: 20 };
const toolbarStay = { horizontal: 52, vertical: 30 };
const cornerMaterialClasses = Object.freeze({
  toolbarLeft: "toolbar-left-material-near",
  toolbarRight: "toolbar-right-material-near",
  selectionLeft: "selection-left-material-near",
  selectionRight: "selection-right-material-near",
});
const cornerMaterialState = {
  toolbarLeft: false,
  toolbarRight: false,
  selectionLeft: false,
  selectionRight: false,
};
const cornerMaterialExitTimers = {
  toolbarLeft: 0,
  toolbarRight: 0,
  selectionLeft: 0,
  selectionRight: 0,
};
let cornerMaterialPointerX = Number.NaN;
let cornerMaterialPointerY = Number.NaN;
let cornerMaterialFrame = 0;

function pointerWithinCornerMaterialReach(
  x,
  y,
  rect,
  reach = CORNER_MATERIAL_ENTER_REACH_PX,
) {
  return (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    Boolean(rect) &&
    rect.width > 0 &&
    rect.height > 0 &&
    x >= rect.left - reach &&
    x <= rect.right + reach &&
    y >= rect.top - reach &&
    y <= rect.bottom + reach
  );
}

function pointerWithinSidebarHoverSurface(x, y) {
  if (!hoverExpandSidebar || !sidebarRailCollapsed) return false;
  return [$("#sidebar"), $("#sidebarHoverEdge")].some((surface) =>
    pointerWithinCornerMaterialReach(x, y, surface?.getBoundingClientRect(), 0),
  );
}

function cornerMaterialRect(left, top, right, bottom) {
  return {
    left,
    top,
    right,
    bottom,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

// 从可见按钮组延伸到内容区顶角，留白和按钮间隙都属于同一组。
function nearToolbarGroup(key, controls, bounds) {
  const x = cornerMaterialPointerX;
  const y = cornerMaterialPointerY;
  if (!pointerWithinCornerMaterialReach(x, y, bounds, 0)) return false;
  const isLeft = key === "toolbarLeft";
  const reach = cornerMaterialState[key] ? toolbarStay : toolbarEnter;
  let inner = isLeft ? -Infinity : Infinity;
  let bottom = -Infinity;
  for (const control of controls) {
    if (!control || control.closest("[hidden]")) continue;
    const rect = control.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    const style = getComputedStyle(control);
    if (style.visibility !== "visible" || style.opacity === "0") continue;
    inner = isLeft ? Math.max(inner, rect.right) : Math.min(inner, rect.left);
    bottom = Math.max(bottom, rect.bottom);
  }
  const dx = Math.max(0, isLeft ? x - inner : inner - x);
  const dy = Math.max(0, y - bottom);
  return (dx / reach.horizontal) ** 2 + (dy / reach.vertical) ** 2 <= 1;
}

// 仅接管落在图库上的主键点按。真实按钮、菜单、滚轮和滚动条仍走原生路径。
function toolbarFallbackHit(event) {
  const content = event.target.closest?.("#content");
  if (!content || !document.documentElement.classList.contains("transparent-titlebar"))
    return null;
  const x = event.clientX;
  const y = event.clientY;
  const main = $(".main").getBoundingClientRect();
  if (y < main.top || y > $(".toolbar").getBoundingClientRect().bottom + 6 ||
      x < main.left || x > main.right) return null;
  if (event.target === content &&
      x >= content.getBoundingClientRect().left + content.clientWidth) return null;

  const timeline = $("#libraryTimelineModes").getBoundingClientRect();
  let protectedEdge = false;
  let nearest = null;
  let best = Infinity;
  for (const button of document.querySelectorAll(
    "#libraryTimelineModes button, #toolbarRightZone > :is(.pill-btn, #moreTopBtn, #createBtn)",
  )) {
    const rect = button.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    const style = getComputedStyle(button);
    if (style.visibility !== "visible" || style.opacity === "0" ||
        style.pointerEvents === "none") continue;
    const dx = Math.max(rect.left - x, 0, x - rect.right);
    const dy = Math.max(rect.top - y, 0, y - rect.bottom);
    const left = button.closest("#libraryTimelineModes");
    const group = left ? timeline : rect;
    if (y <= group.bottom + 6 && (left ? x <= group.right : x >= group.left))
      protectedEdge = true;
    const distance = dx * dx + dy * dy;
    // 时间分组有独立外框，从外框向外扩展，再按按钮实际位置分配间隙。
    if (pointerWithinCornerMaterialReach(x, y, group, 6) && distance < best) {
      nearest = button;
      best = distance;
    }
  }
  return nearest || (protectedEdge ? content : null);
}

let toolbarPress = null;
window.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  toolbarPress = toolbarFallbackHit(event);
  if (!toolbarPress) return;
  // 避免图库在按下时已经开始框选或拖动。
  event.preventDefault();
  event.stopPropagation();
}, true);
window.addEventListener("pointercancel", () => { toolbarPress = null; }, true);
window.addEventListener("click", (event) => {
  if (event.button !== 0 || !event.detail) return;
  const pressed = toolbarPress;
  toolbarPress = null;
  const hit = toolbarFallbackHit(event);
  if (!hit && !(pressed && event.target.closest?.("#content"))) return;
  event.preventDefault();
  event.stopPropagation();
  if (hit && hit === pressed && hit.matches("button:not([aria-disabled=true])"))
    hit.click();
}, true);
window.addEventListener("dblclick", (event) => {
  if (event.button !== 0 || !toolbarFallbackHit(event)) return;
  event.preventDefault();
  event.stopPropagation();
}, true);

function cornerMaterialLayoutAnchor(root, selector, originRect) {
  if (!root || !originRect) return null;
  const controls = [...root.querySelectorAll(selector)].filter(
    (element) =>
      !element.hidden &&
      !element.closest("[hidden]") &&
      element.offsetWidth > 0 &&
      element.offsetHeight > 0,
  );
  if (!controls.length) return null;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const control of controls) {
    left = Math.min(left, control.offsetLeft);
    top = Math.min(top, control.offsetTop);
    right = Math.max(right, control.offsetLeft + control.offsetWidth);
    bottom = Math.max(bottom, control.offsetTop + control.offsetHeight);
  }
  return cornerMaterialRect(
    originRect.left + left,
    originRect.top + top,
    originRect.left + right,
    originRect.top + bottom,
  );
}

function expandCornerMaterialZone(
  anchor,
  bounds,
  padding = CORNER_MATERIAL_PADDING_PX,
) {
  if (!anchor || !bounds) return null;
  return cornerMaterialRect(
    Math.max(bounds.left, anchor.left - padding),
    Math.max(bounds.top, anchor.top - padding),
    Math.min(bounds.right, anchor.right + padding),
    Math.min(bounds.bottom, anchor.bottom + padding),
  );
}

let mapRailMaterialDoc = null;
let mapRailMaterialObserver = null;
let mapRailMaterialSatellite = null;
let mapRailMaterialSignature = "";

function activeMapMaterialDocument() {
  if (isAlbumMapView()) return albumMapFrame()?.contentDocument || null;
  if (state.activeId === "locations" && state.locationSubview === "map") {
    return locationsMapFrame()?.contentDocument || null;
  }
  return null;
}

function stopMapRailMaterialSync() {
  mapRailMaterialObserver?.disconnect();
  mapRailMaterialObserver = null;
  mapRailMaterialDoc = null;
  mapRailMaterialSatellite = null;
  mapRailMaterialSignature = "";
  const rail = $("#sidebarRailBtn");
  if (rail) {
    for (const property of [
      "--map-rail-control-background",
      "--map-rail-control-backdrop",
      "--map-rail-control-shadow",
      "--map-rail-control-color",
    ]) {
      rail.style.removeProperty(property);
    }
  }
  document.documentElement.classList.remove("map-satellite-control-material");
}

function visibleMapMaterialReference(doc) {
  const controls = [
    ...doc.querySelectorAll(
      ".globe-type-toggle, .globe-compass-button, .globe-close-button",
    ),
  ].filter((control) => {
    if (control.hidden || control.closest("[hidden]")) return false;
    const rect = control.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
  return controls.find((control) => !control.matches(":hover")) || controls[0];
}

function syncMapRailMaterial(doc = activeMapMaterialDocument()) {
  const rail = $("#sidebarRailBtn");
  if (!doc?.documentElement || !doc.body) {
    stopMapRailMaterialSync();
    return;
  }
  if (doc !== mapRailMaterialDoc) {
    mapRailMaterialObserver?.disconnect();
    mapRailMaterialDoc = doc;
    mapRailMaterialSatellite = null;
    mapRailMaterialSignature = "";
    if (typeof MutationObserver === "function") {
      mapRailMaterialObserver = new MutationObserver(() => {
        if (mapRailMaterialDoc === doc) syncMapRailMaterial(doc);
      });
      mapRailMaterialObserver.observe(doc.body, {
        attributes: true,
        attributeFilter: ["class"],
      });
    }
  }
  const satellite = doc.body.classList.contains("is-satellite");
  if (satellite !== mapRailMaterialSatellite) {
    mapRailMaterialSatellite = satellite;
    document.documentElement.classList.toggle(
      "map-satellite-control-material",
      satellite,
    );
  }
  const reference = visibleMapMaterialReference(doc);
  if (!rail || !reference) return;
  const style = getComputedStyle(reference);
  const values = {
    "--map-rail-control-background": style.backgroundColor,
    "--map-rail-control-backdrop":
      style.backdropFilter || style.webkitBackdropFilter || "none",
    "--map-rail-control-shadow": style.boxShadow,
    "--map-rail-control-color": style.color,
  };
  const signature = [satellite, ...Object.values(values)].join("|");
  if (signature === mapRailMaterialSignature) return;
  mapRailMaterialSignature = signature;
  for (const [property, value] of Object.entries(values)) {
    if (value) rail.style.setProperty(property, value);
    else rail.style.removeProperty(property);
  }
}

function cornerMaterialHitZones() {
  const main = $(".main");
  const selectionBar = $("#selbar");
  const mainRect = main?.getBoundingClientRect();
  const viewportHeight =
    document.documentElement.clientHeight || window.innerHeight || 0;
  if (!mainRect || mainRect.width <= 0) return null;

  const mainLeft = Math.max(0, mainRect.left);
  const mainRight = Math.min(document.documentElement.clientWidth || window.innerWidth, mainRect.right);
  const mainWidth = Math.max(0, mainRight - mainLeft);
  if (mainWidth <= 0) return null;

  const mainTop = Math.max(0, mainRect.top);
  const mainBottom = Math.min(viewportHeight, mainRect.bottom);
  const selectionHeight = selectionBar?.offsetHeight || 44;
  const selectionLayoutRect = cornerMaterialRect(
    mainLeft,
    Math.max(mainTop, mainBottom - selectionHeight),
    mainRight,
    mainBottom,
  );
  const bottomBounds = cornerMaterialRect(
    mainLeft,
    Math.max(mainTop, mainBottom - selectionHeight - 70),
    mainRight,
    mainBottom,
  );
  const selectionLeftAnchor = cornerMaterialLayoutAnchor(
    selectionBar,
    ":scope > :is(#shareBtn, #trashDelSelBtn):not([hidden])",
    selectionLayoutRect,
  );
  const selectionRightAnchor = cornerMaterialLayoutAnchor(
    selectionBar,
    ":scope > :is(#trashSelBtn, #trashRestoreSelBtn, #numberingDoneBtn):not([hidden])",
    selectionLayoutRect,
  );

  return {
    toolbar: cornerMaterialRect(mainLeft, mainTop, mainRight, mainBottom),
    selectionLeft: expandCornerMaterialZone(selectionLeftAnchor, bottomBounds),
    selectionRight: expandCornerMaterialZone(
      selectionRightAnchor,
      bottomBounds,
    ),
  };
}

function commitCornerMaterialState(key, nextActive) {
  const className = cornerMaterialClasses[key];
  if (nextActive) {
    window.clearTimeout(cornerMaterialExitTimers[key]);
    cornerMaterialExitTimers[key] = 0;
    if (cornerMaterialState[key]) return;
    cornerMaterialState[key] = true;
    document.documentElement.classList.add(className);
    return;
  }
  if (!cornerMaterialState[key] || cornerMaterialExitTimers[key]) return;
  /* 离开稳定范围后再等一个很短的时间；期间重新靠近会直接取消恢复。 */
  cornerMaterialExitTimers[key] = window.setTimeout(() => {
    cornerMaterialExitTimers[key] = 0;
    if (cornerMaterialState[key] === false) return;
    cornerMaterialState[key] = false;
    document.documentElement.classList.remove(className);
  }, CORNER_MATERIAL_EXIT_DELAY_MS);
}

function applyCornerMaterialState() {
  cornerMaterialFrame = 0;
  const materialEnabled = document.documentElement.classList.contains(
    "transparent-titlebar",
  );
  if (!materialEnabled) {
    for (const key of Object.keys(cornerMaterialClasses)) {
      window.clearTimeout(cornerMaterialExitTimers[key]);
      cornerMaterialExitTimers[key] = 0;
      cornerMaterialState[key] = false;
      document.documentElement.classList.remove(cornerMaterialClasses[key]);
    }
    return;
  }
  const selectionBar = $("#selbar");
  const selectionVisible =
    Boolean(selectionBar) &&
    !selectionBar.hidden &&
    !selectionBar.classList.contains("is-collapsed");
  const menuPinsRightTop =
    menuOpen && Boolean(menuAnchorBtn?.closest("#toolbarRightZone"));
  const pickerPinsSelectionLeft = Boolean($("#picker")) && !$("#picker").hidden;
  const hasPointer =
    Number.isFinite(cornerMaterialPointerX) &&
    Number.isFinite(cornerMaterialPointerY);
  const pointerOverSidebar = pointerWithinSidebarHoverSurface(
    cornerMaterialPointerX,
    cornerMaterialPointerY,
  );
  const zones = cornerMaterialHitZones();
  const leftControls = [$("#backBtn"), $("#libraryTimelineModes")];
  if (sidebarRailCollapsed) leftControls.push($("#sidebarRailBtn .sidebar-rail-visual"));
  const rightControls = document.querySelectorAll(
    "#toolbarRightZone > :is(.pill-btn, #moreTopBtn, #createBtn)",
  );
  const selectionLeftReach = cornerMaterialState.selectionLeft
    ? CORNER_MATERIAL_EXIT_REACH_PX
    : CORNER_MATERIAL_ENTER_REACH_PX;
  const selectionRightReach = cornerMaterialState.selectionRight
    ? CORNER_MATERIAL_EXIT_REACH_PX
    : CORNER_MATERIAL_ENTER_REACH_PX;
  const nextState = {
    toolbarLeft: !pointerOverSidebar &&
      nearToolbarGroup("toolbarLeft", leftControls, zones?.toolbar),
    toolbarRight: menuPinsRightTop ||
      nearToolbarGroup("toolbarRight", rightControls, zones?.toolbar),
    selectionLeft:
      selectionVisible &&
      (pickerPinsSelectionLeft ||
        (hasPointer &&
          pointerWithinCornerMaterialReach(
            cornerMaterialPointerX,
            cornerMaterialPointerY,
            zones?.selectionLeft,
            selectionLeftReach,
          ))),
    selectionRight:
      selectionVisible &&
      hasPointer &&
      pointerWithinCornerMaterialReach(
        cornerMaterialPointerX,
        cornerMaterialPointerY,
        zones?.selectionRight,
        selectionRightReach,
      ),
  };
  for (const key of Object.keys(nextState)) {
    const nextActive = nextState[key] === true;
    commitCornerMaterialState(key, nextActive);
  }
}

function scheduleCornerMaterialSync() {
  if (cornerMaterialFrame) return;
  cornerMaterialFrame = requestAnimationFrame(applyCornerMaterialState);
}

window.addEventListener(
  "pointermove",
  (event) => {
    if (event.pointerType === "touch") return;
    cornerMaterialPointerX = event.clientX;
    cornerMaterialPointerY = event.clientY;
    scheduleCornerMaterialSync();
  },
  { passive: true, capture: true },
);
window.addEventListener("pointerout", (event) => {
  if (event.relatedTarget) return;
  cornerMaterialPointerX = Number.NaN;
  cornerMaterialPointerY = Number.NaN;
  scheduleCornerMaterialSync();
});
window.addEventListener("blur", () => {
  cornerMaterialPointerX = Number.NaN;
  cornerMaterialPointerY = Number.NaN;
  scheduleCornerMaterialSync();
});
window.addEventListener("resize", scheduleCornerMaterialSync, {
  passive: true,
});

function scrollContentToTop() {
  const content = $("#content");
  if (!content) return;
  if (backToTopScrollAnim) cancelAnimationFrame(backToTopScrollAnim);
  const start = content.scrollTop;
  if (start <= 0) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    content.scrollTop = 0;
    return;
  }
  const duration = Math.max(320, Math.min(620, start * 0.35));
  const t0 = performance.now();
  const ease = (t) =>
    t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  const step = (now) => {
    const t = Math.min(1, (now - t0) / duration);
    content.scrollTop = start * (1 - ease(t));
    if (t < 1) {
      backToTopScrollAnim = requestAnimationFrame(step);
    } else {
      backToTopScrollAnim = 0;
    }
  };
  backToTopScrollAnim = requestAnimationFrame(step);
}

$("#backToTop").addEventListener("click", scrollContentToTop);

/* 浏览器放不了的视频，丢给系统默认播放器 */
window.openInSystem = async (id) => {
  try {
    await api(`/api/open/${id}`, { method: "POST" });
  } catch (err) {
    alert(err.message);
  }
};

/* 文件路径本身是透明按钮：悬停时才显现，点击后让资源管理器定位到该项目。 */
async function revealItemInDisk(id) {
  const itemId = Number(id);
  if (!Number.isInteger(itemId) || itemId <= 0) return;
  try {
    await api(`/api/reveal/${itemId}`, { method: "POST" });
  } catch (err) {
    alert(err.message);
  }
}

$("#viewerInfoPath").addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  revealItemInDisk(event.currentTarget.dataset.itemId);
});

/* 鼠标停到视频卡片上时先把 1600 封面取回来：点开时封面层会铺满整块画面，
   提前拿到大图，飞行的最后一段就不会发虚。 */
document.addEventListener("pointerover", (e) => {
  if (!(e.target instanceof Element)) return;
  if (galleryGridActionLocked()) return;
  const photoTile = e.target.closest(".photo-grid .tile:not(.is-video)");
  if (photoTile) {
    const photo = state.items[Number(photoTile.dataset.index)];
    if (contextMapLocation(photo)) void enqueueContextMapPreview(photo);
  }
  const tile = e.target.closest(".photo-grid .tile.is-video");
  if (!tile) return;
  const item = state.items[Number(tile.dataset.index)];
  if (!item || item.kind !== "video") return;
  const key = `${thumbVersion()}:${item.id}`;
  if (videoPosterPrefetch.has(key)) return;
  videoPosterPrefetch.add(key);
  const img = new Image();
  img.decoding = "async";
  img.src = openingPosterUrl(item);
});

/* ------------------------------ 快捷键 ------------------------------ */

