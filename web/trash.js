async function trashSelected(
  itemsOverride = null,
  { beforeLayout: providedBeforeLayout = null } = {},
) {
  const items = Array.isArray(itemsOverride) ? itemsOverride : selectedItems();
  if (!items.length) return;
  const ids = itemActionIds(items);
  if (!ids.length) return;
  const beforeLayout = providedBeforeLayout || capturePhotoLayout();
  const previousItemIds = state.items.map((item) => Number(item.id));
  const scrollTop = $("#content").scrollTop;
  const snapshot = capturePhotoRemovalSnapshot();

  /* 接口先出发，视觉更新紧接着在同一帧完成，等待网络不会再拖住补位。 */
  const request = api("/api/items/trash", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
  quietUntil = Date.now() + 5000;
  let ghosts = [];
  try {
    // 先让目标照片离开网格；其他照片从同一批旧坐标开始向前补位。
    ghosts = commitOptimisticPhotoRemoval(
      items,
      beforeLayout,
      previousItemIds,
      scrollTop,
    );
    const res = await request;
    applyState(res.state);
    const failedCount = Array.isArray(res.failed) ? res.failed.length : 0;
    const trashedCount = Number(res.trashed) || 0;

    /* 单项删除正常不会有部分失败；批量时只有这次确实全部移除，
       才继续复用当前 DOM，否则从服务端最终列表做一次静默校准。 */
    if (failedCount || trashedCount < ids.length) {
      await reloadActiveCollection();
      render({ holdReveal: true });
      $("#content").scrollTop = scrollTop;
      revealRightContent();
    } else {
      rebaseRenderedContentViewAfterMetadataUpdate();
      renderSidebar();
      syncToolbarForState();
      syncSelectionBar();
      syncBackToTop();
    }
    if (state.activeId === "favorites" && state.favoriteCount === 0) {
      await navigateFromEmptyFavorites();
    }
    await flushPendingUpdate();
    lastRev = (await api("/api/revision")).rev;
  } catch (err) {
    restorePhotoRemovalSnapshot(snapshot, ghosts, scrollTop);
    alert(err.message);
  } finally {
    state.busy = "";
    renderStatus();
  }
}

$("#trashSelBtn").addEventListener("click", trashSelected);

/* 「最近删除」底栏：没选任何东西时操作全部，选了就只操作选中的那些 */
function trashActionItems() {
  return trashSelectionIsEmpty() ? state.items.slice() : selectedItems();
}

function trashActionAlbumIds() {
  return trashSelectionIsEmpty()
    ? state.trashAlbums.map((album) => album.id)
    : selectedTrashAlbumIds();
}

function trashBulkCountText(items, albumIds) {
  const parts = [];
  if (items.length)
    parts.push(`${formatCount(items.length)} ${selectionUnit(items)}`);
  if (albumIds.length) {
    parts.push(
      uiLanguageIsEnglish()
        ? `${formatCount(albumIds.length)} ${albumIds.length === 1 ? "album" : "albums"}`
        : `${formatCount(albumIds.length)} 个相簿`,
    );
  }
  return parts.join(uiLanguageIsEnglish() ? " and " : "和");
}

function trashResultText(restoredItems, restoredAlbums, items) {
  const parts = [];
  if (restoredItems) {
    parts.push(
      `${restoredItems} ${
        items.length
          ? selectionUnit(items)
          : uiLanguageIsEnglish()
            ? restoredItems === 1
              ? "item"
              : "items"
            : "个项目"
      }`,
    );
  }
  if (restoredAlbums) {
    parts.push(
      uiLanguageIsEnglish()
        ? `${restoredAlbums} ${restoredAlbums === 1 ? "album" : "albums"}`
        : `${restoredAlbums} 个相簿`,
    );
  }
  return parts.join(uiLanguageIsEnglish() ? ", " : "、");
}

function captureTrashRemovalSnapshot() {
  return {
    photo: capturePhotoRemovalSnapshot(),
    trashAlbums: state.trashAlbums,
    selectedTrashAlbums: new Set(state.selectedTrashAlbums),
    trashCount: state.trashCount,
    favoriteCount: state.favoriteCount,
  };
}

function restoreTrashRemovalSnapshot(snapshot, ghosts, scrollTop) {
  state.trashAlbums = snapshot.trashAlbums;
  state.selectedTrashAlbums = snapshot.selectedTrashAlbums;
  state.trashCount = snapshot.trashCount;
  state.favoriteCount = snapshot.favoriteCount;
  restorePhotoRemovalSnapshot(snapshot.photo, ghosts, scrollTop);
}

const trashAlbumRestorePreviews = new Map();

function beginTrashAlbumRestorePreview(albumIds) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const startedAt = performance.now();
  for (const rawId of albumIds || []) {
    const id = Number(rawId);
    if (trashAlbumRestorePreviews.has(id)) continue;
    const card = document.querySelector(
      `#content .trash-album-card[data-trash-album="${id}"]`,
    );
    if (!card) continue;
    card.classList.add("is-restoring");
    const animation = card.animate(
      [
        { opacity: 1, scale: "1" },
        { opacity: 0.72, scale: "0.965", offset: 0.36 },
        { opacity: 0, scale: "0.88" },
      ],
      {
        duration: ALBUM_EXIT_MS,
        easing: "cubic-bezier(0.32, 0.72, 0.42, 1)",
        fill: "both",
      },
    );
    trashAlbumRestorePreviews.set(id, { card, animation, startedAt });
  }
}

function cancelTrashAlbumRestorePreview(albumIds = null) {
  const wanted = albumIds == null ? null : new Set(albumIds.map(Number));
  for (const [id, entry] of trashAlbumRestorePreviews) {
    if (wanted && !wanted.has(id)) continue;
    entry.animation.cancel();
    entry.card.classList.remove("is-restoring");
    trashAlbumRestorePreviews.delete(id);
  }
}

function detachTrashAlbumRestoreTargets(albumIds) {
  const wanted = new Set((albumIds || []).map(Number));
  for (const id of wanted) {
    const entry = trashAlbumRestorePreviews.get(id);
    if (!entry) continue;
    const { card, animation } = entry;
    const rect = card.getBoundingClientRect();
    card.classList.add("deletion-ghost");
    card.style.left = `${rect.left}px`;
    card.style.top = `${rect.top}px`;
    card.style.width = `${card.offsetWidth}px`;
    card.style.height = `${card.offsetHeight}px`;
    document.body.appendChild(card);
    animation.finished.then(
      () => card.remove(),
      () => card.remove(),
    );
    trashAlbumRestorePreviews.delete(id);
  }
}

function captureTrashAlbumCardLayout() {
  const map = new Map();
  for (const card of document.querySelectorAll(
    "#content .trash-album-card[data-trash-album]",
  )) {
    const rect = card.getBoundingClientRect();
    map.set(Number(card.dataset.trashAlbum), {
      left: rect.left,
      top: rect.top,
    });
  }
  return map;
}

function animateTrashAlbumCardReflow(before) {
  if (
    !before.size ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  for (const card of document.querySelectorAll(
    "#content .trash-album-card[data-trash-album]",
  )) {
    const old = before.get(Number(card.dataset.trashAlbum));
    if (!old) continue;
    const rect = card.getBoundingClientRect();
    const dx = old.left - rect.left;
    const dy = old.top - rect.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    card.animate(
      [
        { transform: `translate3d(${dx}px, ${dy}px, 0)` },
        { transform: "translate3d(0, 0, 0)" },
      ],
      {
        duration: ALBUM_REFLOW_MS,
        easing: "cubic-bezier(0.22, 0.72, 0.24, 1)",
      },
    );
  }
}

async function performTrashRestore(items, albumIds) {
  const beforeAlbums = captureTrashAlbumCardLayout();
  const beforePhotos = capturePhotoLayout();
  const previousItemIds = state.items.map((item) => Number(item.id));
  const scrollTop = $("#content").scrollTop;
  const snapshot = captureTrashRemovalSnapshot();
  quietUntil = Date.now() + 5000;
  const request = api("/api/trash/restore", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ids: itemActionIds(items),
      albumIds,
    }),
  });
  let ghosts = [];
  try {
    /* 照片先按普通相簿删除的路径离场并补位；请求同时在后台进行。
       只有这样，恢复一张照片时不会把整片网格拆掉再重建。 */
    if (items.length) {
      ghosts = commitOptimisticPhotoRemoval(
        items,
        beforePhotos,
        previousItemIds,
        scrollTop,
      );
      syncToolbarForState();
      syncSelectionBar();
      syncBackToTop();
    }
    beginTrashAlbumRestorePreview(albumIds);
    const res = await request;
    const failedAlbumIds = new Set(
      (res.failedAlbums || [])
        .map((album) => Number(album.id))
        .filter(Number.isInteger),
    );
    cancelTrashAlbumRestorePreview([...failedAlbumIds]);
    const restoredAlbumIds = albumIds.filter(
      (id) => !failedAlbumIds.has(Number(id)),
    );
    applyState(res.state);
    state.select = false;
    clearSelection();
    await loadTrash();
    const photoFailed = Array.isArray(res.failed) ? res.failed.length : 0;
    const allPhotosRestored =
      !items.length ||
      (!photoFailed && Number(res.restored || 0) >= items.length);
    const needsRender = albumIds.length > 0 || !allPhotosRestored;
    if (needsRender) {
      detachTrashAlbumRestoreTargets(restoredAlbumIds);
      render();
      $("#content").scrollTop = scrollTop;
      preservePhotoTileNodesAfterRender(beforePhotos);
      animatePhotoReflow(beforePhotos);
      animateTrashAlbumCardReflow(beforeAlbums);
    } else {
      /* 只恢复照片时，优化后的 DOM 已经是最终结构。保留这组节点，
        只刷新外壳和内容缓存，避免服务端返回后再整片重绘一次。 */
      rebaseRenderedContentViewAfterMetadataUpdate();
      renderSidebar();
      syncToolbarForState();
      syncSelectionBar();
      syncBackToTop();
    }
    const failed = (res.failed?.length || 0) + (res.failedAlbums?.length || 0);
    const what = trashResultText(
      res.restored || 0,
      res.restoredAlbums || 0,
      items,
    );
    if (uiLanguageIsEnglish()) {
      const reason = res.failureReason ? `: ${uiText(res.failureReason)}` : "";
      toast(
        `${what ? `Restored ${what}` : "No items were restored."}` +
          (failed ? `. ${failed} could not be restored${reason}` : ""),
      );
    } else {
      toast(
        `${what ? `已恢复 ${what}` : "没有项目被恢复"}` +
          (failed
            ? `，有 ${failed} 个没能恢复${res.failureReason ? `：${res.failureReason}` : ""}`
            : ""),
      );
    }
    lastRev = (await api("/api/revision")).rev;
  } catch (err) {
    cancelTrashAlbumRestorePreview();
    restoreTrashRemovalSnapshot(snapshot, ghosts, scrollTop);
    alert(err.message);
  } finally {
    state.busy = "";
    renderStatus();
  }
}

async function restoreTrashSelected() {
  const items = trashActionItems();
  const albumIds = trashActionAlbumIds();
  if (!items.length && !albumIds.length) return;
  await performTrashRestore(items, albumIds);
}

async function performTrashDelete(items, albumIds) {
  const beforeLayout = capturePhotoLayout();
  const previousItemIds = state.items.map((item) => Number(item.id));
  const scrollTop = $("#content").scrollTop;
  const snapshot = captureTrashRemovalSnapshot();
  quietUntil = Date.now() + 5000;
  const request = api("/api/trash/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ids: itemActionIds(items),
      albumIds,
    }),
  });
  let ghosts = [];
  try {
    if (items.length) {
      ghosts = commitOptimisticPhotoRemoval(
        items,
        beforeLayout,
        previousItemIds,
        scrollTop,
      );
      syncToolbarForState();
      syncSelectionBar();
      syncBackToTop();
    }
    const res = await request;
    applyState(res.state);
    state.select = false;
    clearSelection();
    await loadTrash();
    const photoFailed = Array.isArray(res.failed) ? res.failed.length : 0;
    const allPhotosDeleted =
      !items.length ||
      (!photoFailed && Number(res.deleted || 0) >= items.length);
    const needsRender = albumIds.length > 0 || !allPhotosDeleted;
    if (needsRender) {
      render();
      $("#content").scrollTop = scrollTop;
      preservePhotoTileNodesAfterRender(beforeLayout);
      animatePhotoReflow(beforeLayout);
    } else {
      rebaseRenderedContentViewAfterMetadataUpdate();
      renderSidebar();
      syncToolbarForState();
      syncSelectionBar();
      syncBackToTop();
    }
    const failed = (res.failed?.length || 0) + (res.failedAlbums?.length || 0);
    const what = trashResultText(
      res.deleted || 0,
      res.deletedAlbums || 0,
      items,
    );
    if (uiLanguageIsEnglish()) {
      const reason = res.failureReason ? `: ${uiText(res.failureReason)}` : "";
      toast(
        `${what ? `Permanently deleted ${what}` : "No items were deleted."}` +
          (failed ? `. ${failed} remain in Recently Deleted${reason}` : ""),
      );
    } else {
      toast(
        `${what ? `已删除 ${what}` : "没有项目被删除"}` +
          (failed
            ? `，有 ${failed} 个仍保留在最近删除${res.failureReason ? `：${res.failureReason}` : ""}`
            : ""),
      );
    }
    lastRev = (await api("/api/revision")).rev;
  } catch (err) {
    restoreTrashRemovalSnapshot(snapshot, ghosts, scrollTop);
    alert(err.message);
  } finally {
    state.busy = "";
    renderStatus();
  }
}

async function deleteTrashSelected() {
  const items = trashActionItems();
  const albumIds = trashActionAlbumIds();
  if (!items.length && !albumIds.length) return;
  const hasAlbums = albumIds.length > 0;
  const hasBoth = items.length > 0 && hasAlbums;
  const videoCount = items.filter((item) => item.kind === "video").length;
  const photoCount = items.length - videoCount;
  const mediaTitle =
    photoCount && videoCount
      ? "彻底删除这些项目？"
      : videoCount
        ? items.length === 1
          ? "彻底删除这个视频？"
          : "彻底删除这些视频？"
        : items.length === 1
          ? "彻底删除这张照片？"
          : "彻底删除这些照片？";
  const ok = await askConfirm($("#trashDelSelBtn"), {
    title: hasBoth
      ? "彻底删除这些项目？"
      : hasAlbums
        ? albumIds.length > 1
          ? "彻底删除这些相簿？"
          : "彻底删除这个相簿？"
        : mediaTitle,
    message: "彻底删除后无法恢复，但磁盘文件会保留。",
    note: "",
    actionText: "确定",
  });
  if (!ok) return;
  await performTrashDelete(items, albumIds);
}

$("#trashRestoreSelBtn").addEventListener("click", restoreTrashSelected);
$("#trashDelSelBtn").addEventListener("click", deleteTrashSelected);

$("#editBtn").addEventListener("click", toggleEditMode);
$("#renameAlbumBtn").addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || event.isPrimary === false) return;
  event.preventDefault();
  event.stopPropagation();
  if (titleRenameOpen) submitTitleRename();
  else openTitleRename();
  titleRenameClickGuardUntil = performance.now() + 450;
});
$("#renameAlbumBtn").addEventListener("click", () => {
  if (performance.now() < titleRenameClickGuardUntil) return;
  if (titleRenameOpen) submitTitleRename();
  else openTitleRename();
});
$("#titleRenameInput").addEventListener("input", () => {
  if (!titleRenameOpen) return;
  fitTitleNameWidth($("#titleRenameInput").value);
});
$("#titleRenameInput").addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  event.preventDefault();
  event.stopPropagation();
  closeTitleRename();
});
$("#titleRenameForm").addEventListener("submit", (event) => {
  event.preventDefault();
  submitTitleRename();
});
document.addEventListener(
  "pointerdown",
  (event) => {
    if (!titleRenameOpen) return;
    if (event.target.closest("#toolbarTitleGroup")) return;
    closeTitleRename();
  },
  true,
);

/* 新建相簿 / 文件夹的名称输入。用应用自己的居中卡片，文案里的名词跟着
   菜单项变化；输入为空时「存储」保持不可用。 */
let nameDialogOpen = false;
let nameDialogDone = null;
let nameDialogAnims = [];

function updateNameSubmitState() {
  $("#nameSubmit").disabled = !$("#nameInput").value.trim();
}

function askAlbumName({ title, message, value = "" }) {
  const dialog = $("#nameDialog");
  const card = $("#nameCard");
  const dim = dialog.querySelector(".name-dim");
  const input = $("#nameInput");

  if (nameDialogOpen) closeNameDialog(null);
  $("#nameTitle").textContent = uiText(title);
  $("#nameMessage").textContent = uiText(message);
  input.value = value;
  updateNameSubmitState();
  dialog.hidden = false;
  nameDialogOpen = true;

  nameDialogAnims.forEach((anim) => anim.cancel());
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  nameDialogAnims = [
    card.animate(
      reducedMotion
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: "scale(0.92)" },
            { opacity: 1, transform: "scale(1.004)", offset: 0.72 },
            { opacity: 1, transform: "scale(1)" },
          ],
      {
        duration: reducedMotion ? DIALOG_REDUCED_MS : 190,
        easing: "cubic-bezier(0.32, 0.72, 0.42, 1)",
      },
    ),
    dim.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: reducedMotion ? DIALOG_REDUCED_MS : 190,
      easing: "ease-out",
    }),
  ];

  requestAnimationFrame(() => {
    if (!nameDialogOpen) return;
    input.focus({ preventScroll: true });
    if (value) input.select();
  });
  return new Promise((resolve) => {
    nameDialogDone = resolve;
  });
}

function askNewAlbumName(kind = "album") {
  const noun = kind === "folder" ? "文件夹" : "相簿";
  return askAlbumName({
    title: `新建${noun}`,
    message: `请为此${noun}输入名称。`,
  });
}

function closeNameDialog(value) {
  if (!nameDialogOpen) return;
  nameDialogOpen = false;
  const card = $("#nameCard");
  const dialog = $("#nameDialog");
  const dim = dialog.querySelector(".name-dim");
  const done = nameDialogDone;
  nameDialogDone = null;

  nameDialogAnims = animateDialogPairOut(card, dim, nameDialogAnims);
  const out = nameDialogAnims[0];
  out.onfinish = () => {
    if (nameDialogOpen) return;
    nameDialogAnims.forEach((anim) => anim.cancel());
    nameDialogAnims = [];
    dialog.hidden = true;
  };

  if (done) done(value);
}

$("#nameInput").addEventListener("input", updateNameSubmitState);
$("#nameForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = $("#nameInput").value.trim();
  if (name) closeNameDialog(name);
});
$("#nameCancel").addEventListener("click", () => closeNameDialog(null));
$("#nameDialog").addEventListener("click", (e) => {
  if (e.target.closest("#nameCard")) return;
  e.stopPropagation();
  closeNameDialog(null);
});

/* 位置信息编辑：只保存到“照片”覆盖层，不写回磁盘原文件。 */
let metadataLocationOpen = false;
let metadataLocationDone = null;
let metadataLocationAnims = [];
let metadataLocationItems = [];
let metadataMapRevealed = false;
let metadataMapInitTimer = 0;
let metadataMapConfirming = false;
let metadataLocationReadOnly = false;
let metadataMapMode = "";
let metadataLocationSearchQuery = "";

const metadataMapFrame = $("#metadataLocationMapFrame");

function metadataMapPoints(items) {
  const seen = new Set();
  const points = [];
  for (const item of items) {
    const lat = item?.gps_lat == null ? NaN : Number(item.gps_lat);
    const lon = item?.gps_lon == null ? NaN : Number(item.gps_lon);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    )
      continue;
    const key = `${lat.toFixed(7)},${lon.toFixed(7)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    points.push({
      lat,
      lon,
      label: String(item?.location_name || "").trim(),
    });
  }
  return points;
}

function metadataMapCoordinateText(lat, lon) {
  const latText = `${Math.abs(lat).toFixed(4)}°${lat < 0 ? "S" : "N"}`;
  const lonText = `${Math.abs(lon).toFixed(4)}°${lon < 0 ? "W" : "E"}`;
  return `${latText}  ${lonText}`;
}

function metadataMapSummary(points) {
  if (points.length === 1) {
    return metadataMapCoordinateText(points[0].lat, points[0].lon);
  }
  if (points.length > 1) return `${points.length} 个不同位置`;
  return "可以搜索或直接点击地图";
}

function postToMetadataMap(message) {
  const target = metadataMapFrame?.contentWindow;
  if (!target) return false;
  target.postMessage(message, window.location.origin);
  return true;
}

function syncMetadataMap(items = metadataLocationItems) {
  const points = metadataMapPoints(items);
  $("#metadataLocationMapCoords").textContent = metadataMapSummary(points);
  postToMetadataMap({
    type: "metadata-map:set-network",
    enabled: mapNetworkEnabled,
  });
  postToMetadataMap({
    type: "metadata-map:set-tile-provider",
    provider: mapTileProvider,
  });
  postToMetadataMap({
    type: "metadata-map:set-location",
    payload: { points },
  });
}

function syncMetadataMapSearch() {
  postToMetadataMap({
    type: "metadata-map:set-search-query",
    query: metadataLocationSearchQuery,
  });
}

function requestMetadataMapStatus() {
  postToMetadataMap({ type: "metadata-map:hello" });
}

function revealMetadataMap() {
  window.clearTimeout(metadataMapInitTimer);
  metadataMapInitTimer = 0;
  metadataMapRevealed = true;
  const card = $("#metadataLocationCard");
  const loading = $("#metadataLocationMapLoading");
  card.classList.remove("has-map-error");
  card.classList.add("has-map-first-frame");
  loading.classList.add("is-settled");
  loading.setAttribute("aria-hidden", "true");
  $("#metadataLocationMapRetry").hidden = true;
}

function failMetadataMap(message = "") {
  window.clearTimeout(metadataMapInitTimer);
  metadataMapInitTimer = 0;
  metadataMapRevealed = false;
  const card = $("#metadataLocationCard");
  const loading = $("#metadataLocationMapLoading");
  card.classList.remove("has-map-first-frame");
  card.classList.add("has-map-error");
  loading.classList.remove("is-settled");
  loading.removeAttribute("aria-hidden");
  $("#metadataLocationMapStatus").textContent = "地图暂时无法显示";
  $("#metadataLocationMapCoords").textContent =
    message || "可以稍后重试，或继续使用离线世界底图";
  $("#metadataLocationMapRetry").hidden = false;
}

function metadataMapSrc(mode, items) {
  const params = new URLSearchParams({
    mode,
    network: mapNetworkEnabled ? "1" : "0",
    provider: mapTileProvider,
  });
  if (mode === "view") {
    const points = metadataMapPoints(items);
    if (points.length === 1) {
      params.set("lat", String(points[0].lat));
      params.set("lon", String(points[0].lon));
    }
  }
  return `/map/index.html?${params.toString()}`;
}

function prepareMetadataMap(items) {
  window.clearTimeout(metadataMapInitTimer);
  const card = $("#metadataLocationCard");
  const loading = $("#metadataLocationMapLoading");
  const points = metadataMapPoints(items);
  $("#metadataLocationMapCoords").textContent = metadataMapSummary(points);
  $("#metadataLocationMapRetry").hidden = true;
  card.classList.remove("has-map-error");
  const nextMode = metadataLocationReadOnly ? "view" : "edit";
  if (metadataMapMode !== nextMode || !metadataMapFrame.getAttribute("src")) {
    metadataMapMode = nextMode;
    metadataMapRevealed = false;
    metadataMapFrame.src = metadataMapSrc(nextMode, items);
  }
  if (metadataMapRevealed) {
    card.classList.add("has-map-first-frame");
    loading.classList.add("is-settled");
    loading.setAttribute("aria-hidden", "true");
  } else {
    card.classList.remove("has-map-first-frame");
    loading.classList.remove("is-settled");
    loading.removeAttribute("aria-hidden");
    $("#metadataLocationMapStatus").textContent = "正在定位";
    metadataMapInitTimer = window.setTimeout(() => {
      failMetadataMap("地图加载时间较长，可以重试或继续使用离线底图");
    }, 4800);
  }

  requestAnimationFrame(() => {
    requestMetadataMapStatus();
    syncMetadataMap(items);
    syncMetadataMapSearch();
  });
}

function retryMetadataMap() {
  metadataMapRevealed = false;
  const card = $("#metadataLocationCard");
  const loading = $("#metadataLocationMapLoading");
  card.classList.remove("has-map-first-frame", "has-map-error");
  loading.classList.remove("is-settled");
  loading.removeAttribute("aria-hidden");
  $("#metadataLocationMapStatus").textContent = "正在定位";
  $("#metadataLocationMapCoords").textContent = metadataMapSummary(
    metadataMapPoints(metadataLocationItems),
  );
  $("#metadataLocationMapRetry").hidden = true;
  metadataMapFrame.src =
    metadataMapSrc(metadataMapMode || "edit", metadataLocationItems) +
    `&retry=${Date.now()}`;
  window.clearTimeout(metadataMapInitTimer);
  metadataMapInitTimer = window.setTimeout(() => {
    failMetadataMap("仍无法载入地图，请稍后重试");
  }, 4800);
}

metadataMapFrame?.addEventListener("load", () => {
  requestMetadataMapStatus();
  if (metadataLocationOpen) {
    syncMetadataMap();
  }
});

window.addEventListener("message", (event) => {
  if (
    event.origin !== window.location.origin ||
    event.source !== metadataMapFrame?.contentWindow
  )
    return;
  const message = event.data;
  if (!message || typeof message.type !== "string") return;
  if (message.type === "metadata-map:ready") {
    if (metadataLocationOpen) {
      syncMetadataMap();
    }
    return;
  }
  if (message.type === "metadata-map:first-frame") {
    revealMetadataMap();
    return;
  }
  if (message.type === "metadata-map:error") {
    failMetadataMap(String(message.message || "地图载入失败"));
    return;
  }
  if (message.type === "metadata-map:cancel") {
    closeMetadataLocation(null);
    return;
  }
  if (message.type === "metadata-map:confirm") {
    if (metadataLocationReadOnly) return;
    void saveMetadataMapLocation(
      message.lat,
      message.lon,
      message.locationName,
    );
    return;
  }
  if (message.type === "metadata-map:search-query-changed") {
    if (!metadataLocationOpen) return;
    /* 搜索内容不保留：退出调整位置后再进入应是空白搜索栏。 */
    return;
  }
  if (message.type !== "metadata-map:location-change" || !metadataLocationOpen)
    return;
  const lat = Number(message.lat);
  const lon = Number(message.lon);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  )
    return;
  $("#metadataLocationMapCoords").textContent = metadataMapCoordinateText(
    lat,
    lon,
  );
});

$("#metadataLocationMapRetry").addEventListener("click", retryMetadataMap);
document.addEventListener(
  "keydown",
  (event) => {
    if (
      event.key !== "Escape" ||
      !metadataLocationOpen ||
      metadataMapConfirming
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    closeMetadataLocation(null);
  },
  true,
);

function askMetadataLocation(items, { readOnly = false } = {}) {
  const dialog = $("#metadataLocationDialog");
  const card = $("#metadataLocationCard");
  const dim = dialog.querySelector(".name-dim");
  const picked = Array.isArray(items) ? items.filter(Boolean) : [];
  const list = picked.filter(
    (item) => item.kind === "photo" || item.kind === "video",
  );
  if (!list.length) {
    toast("没有可调整位置的项目");
    return Promise.resolve(null);
  }
  if (metadataLocationOpen) closeMetadataLocation(null);

  metadataLocationReadOnly = Boolean(readOnly);
  const allVideos = list.every((item) => item.kind === "video");
  const allPhotos = list.every((item) => item.kind === "photo");
  const locationType = allVideos ? "视频" : allPhotos ? "照片" : "项目";
  if (uiLanguageIsEnglish()) {
    const singleType = allVideos ? "Video" : allPhotos ? "Photo" : "Item";
    $("#metadataLocationTitle").textContent = readOnly
      ? `${singleType} Location`
      : list.length > 1
        ? `Adjust Location for ${list.length} ${selectionUnit(list)}`
        : `Adjust ${singleType} Location`;
  } else {
    $("#metadataLocationTitle").textContent = readOnly
      ? `${locationType}位置`
      : list.length > 1
        ? `调整 ${list.length} ${selectionUnit(list)}的位置`
        : `调整${locationType}位置`;
  }
  $("#metadataLocationMessage").textContent = readOnly
    ? "只读查看照片在地图上的位置。"
    : "在地图上选择位置。点击打勾后只保存到“照片”，不会修改磁盘原文件。";
  metadataLocationItems = [...list];
  metadataMapConfirming = false;
  document.documentElement.classList.add("metadata-location-open");
  dialog.hidden = false;
  metadataLocationOpen = true;
  prepareMetadataMap(metadataLocationItems);

  metadataLocationAnims.forEach((anim) => anim.cancel());
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  metadataLocationAnims = [
    card.animate(
      reducedMotion
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: "scale(0.92)" },
            { opacity: 1, transform: "scale(1.004)", offset: 0.72 },
            { opacity: 1, transform: "scale(1)" },
          ],
      {
        duration: reducedMotion ? DIALOG_REDUCED_MS : 190,
        easing: "cubic-bezier(0.32, 0.72, 0.42, 1)",
      },
    ),
    dim.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: reducedMotion ? DIALOG_REDUCED_MS : 190,
      easing: "ease-out",
    }),
  ];
  requestAnimationFrame(() => {
    if (metadataLocationOpen) {
      metadataMapFrame.focus({ preventScroll: true });
    }
  });
  return new Promise((resolve) => {
    metadataLocationDone = resolve;
  });
}

function closeMetadataLocation(value) {
  if (!metadataLocationOpen) return;
  if (metadataMapConfirming) return;
  metadataLocationOpen = false;
  document.documentElement.classList.remove("metadata-location-open");
  const card = $("#metadataLocationCard");
  const dialog = $("#metadataLocationDialog");
  const dim = dialog.querySelector(".name-dim");
  const done = metadataLocationDone;
  metadataLocationDone = null;
  metadataLocationItems = [];
  metadataMapConfirming = false;
  metadataLocationReadOnly = false;
  metadataLocationSearchQuery = "";
  postToMetadataMap({
    type: "metadata-map:set-search-query",
    query: "",
  });
  metadataLocationAnims = animateDialogPairOut(
    card,
    dim,
    metadataLocationAnims,
  );
  const out = metadataLocationAnims[0];
  out.onfinish = () => {
    if (metadataLocationOpen) return;
    metadataLocationAnims.forEach((anim) => anim.cancel());
    metadataLocationAnims = [];
    dialog.hidden = true;
  };
  if (done) done(value);
}

async function saveMetadataMapLocation(rawLat, rawLon, rawLocationName = "") {
  if (
    !metadataLocationOpen ||
    metadataMapConfirming ||
    metadataLocationReadOnly
  )
    return false;
  const lat = Number(rawLat);
  const lon = Number(rawLon);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    postToMetadataMap({ type: "metadata-map:confirm-failed" });
    return false;
  }
  const items = [...metadataLocationItems];
  const ids = [
    ...new Set(
      items
        .map((item) => Number(item.id))
        .filter((id) => Number.isInteger(id) && id > 0),
    ),
  ];
  if (!ids.length) {
    postToMetadataMap({ type: "metadata-map:confirm-failed" });
    return false;
  }
  const locationName = String(rawLocationName || "")
    .trim()
    .slice(0, 200);

  const beforeLayout = capturePhotoLayout();
  const scrollTop = $("#content").scrollTop;
  metadataMapConfirming = true;
  const wasSelecting = state.select;
  quietUntil = Date.now() + 4000;
  try {
    const res = await api("/api/items/location", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ids,
        lat,
        lon,
        locationName,
      }),
    });
    applyState(res.state);
    const changed = new Set(res.ids || []);
    patchItemsById([...changed], (item) => {
      item.gps_lat = lat;
      item.gps_lon = lon;
      item.location_name = locationName;
      item.gpsLatOverride = lat;
      item.gpsLonOverride = lon;
      item.locationNameOverride = locationName || null;
      item.gpsCleared = 0;
    });
    /* 位置只改变"地点"视图的成员；其它视图原地刷新单张。 */
    if (wasSelecting) {
      if (state.activeId === "locations") {
        await reloadActiveCollection();
        state.copyTarget = false;
        state.copyTargetParentId = null;
        contextAddToAlbumPending = false;
        state.select = false;
        numberingSession = null;
        clearSelection();
        state.cursor = -1;
        renderPhotoOrderingChange(beforeLayout, { scrollTop });
      } else {
        rebaseRenderedContentViewAfterMetadataUpdate();
        state.cursor = -1;
        await exitSelection({ reuseGrid: true });
      }
    } else if (state.activeId === "locations") {
      await reloadActiveCollection();
      renderPhotoOrderingChange(beforeLayout, { scrollTop });
      for (const id of ids) refreshOpenItemInfo(id);
    } else {
      refreshItemsInPlace(ids, { replaceTiles: false });
    }
    if (wasSelecting || state.activeId === "locations") {
      for (const id of changed) refreshOpenItemInfo(id);
    }
    try {
      lastRev = (await api("/api/revision")).rev;
    } catch {}
    metadataMapConfirming = false;
    closeMetadataLocation(null);
    const failed = Array.isArray(res.failed) ? res.failed.length : 0;
    toast(
      failed
        ? `已更新 ${ids.length - failed} 张照片位置，${failed} 张失败`
        : "已更新位置",
    );
    return true;
  } catch (err) {
    postToMetadataMap({ type: "metadata-map:confirm-failed" });
    alert(uiText(`保存照片位置失败：${err.message}`));
    return false;
  } finally {
    metadataMapConfirming = false;
  }
}

$("#metadataLocationDialog").addEventListener("click", (event) => {
  if (event.target.closest("#metadataLocationCard")) return;
  event.stopPropagation();
  closeMetadataLocation(null);
});

/* 从「＋」菜单里新建软件相簿；只写软件数据，不创建磁盘文件夹。 */
async function createAlbum(kind = "album") {
  const isAll = state.activeId === "all";
  const album = isAll ? null : albumById(state.activeId);
  const root = isAll ? activeRootEntry() : null;
  if (!album && !root) return;
  const name = await askNewAlbumName(kind);
  if (name === null) return;
  try {
    const endpoint = isAll
      ? `/api/roots/${root.id}/create`
      : `/api/albums/${album.id}/create`;
    const res = await api(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, kind }),
    });

    /* 新建会让服务端换封面版本号。先把新版本的封面解码好，再换 DOM，
       否则整页封面会先空一帧，看起来像闪了一下。 */
    const created =
      res.state.albums.find((item) => item.id === Number(res.album?.id)) ||
      res.state.albums.find(
        (item) =>
          item.path.toLowerCase() === String(res.folder || "").toLowerCase(),
      );
    const beforeCards = captureAlbumCardLayout();
    const scrollTop = $("#content").scrollTop;
    await preloadCoverThumbs(res.state);
    await animateEditModeOutForCreate();

    applyState(res.state);
    if (album) await loadAlbum(album.id, { quiet: true });
    state.busy = "";
    state.edit = false;
    /* 这次界面更新已经包含了自己刚建出来的相簿，记下版本号，
       免得两秒后的自动刷新又整页重绘一次。 */
    try {
      lastRev = (await api("/api/revision")).rev;
    } catch {}
    /* 新建文件夹仍然留在当前层；新建相簿则直接进入刚建好的空相簿。 */
    if (kind === "album" && created) {
      if (album) state.expanded.add(album.id);
      await select(String(created.id));
      return;
    }
    render();
    $("#content").scrollTop = scrollTop;
    animateAlbumCardReflow(beforeCards, created?.id);
  } catch (err) {
    alert(err.message);
  } finally {
    state.busy = "";
    renderStatus();
  }
}

