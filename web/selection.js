function openGalleryViewer(index) {
  if (!Number.isInteger(index) || !state.items[index]) return;
  state.cursor = index;
  syncGalleryTabStops();
  const item = state.items[index];
  if (item) state.zoomAnchorId = item.id;
  return openViewer(
    index,
    state.activeId === "photoWall" ? { cropEntry: "viewer" } : undefined,
  );
}

$("#content").addEventListener("click", (e) => {
  const filmstripStep = e.target.closest("[data-filmstrip-step]");
  if (filmstripStep && state.filmstrip) {
    e.preventDefault();
    e.stopPropagation();
    if (!filmstripStep.disabled) {
      stepFilmstrip(Number(filmstripStep.dataset.filmstripStep));
    }
    return;
  }
  const filmstripRatingStar = e.target.closest(
    "[data-filmstrip-rating] [data-viewer-rating]",
  );
  if (filmstripRatingStar && state.filmstrip) {
    e.preventDefault();
    e.stopPropagation();
    void saveFilmstripRating(Number(filmstripRatingStar.dataset.viewerRating));
    return;
  }
  if (performance.now() < albumClickGuardUntil) return;
  if (!state.photoWall && performance.now() < albumGridDragClickGuardUntil)
    return;
  if (
    performance.now() < filmstripStripClickGuardUntil &&
    e.target.closest("[data-filmstrip-strip]")
  ) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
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
  const filmstripThumb = e.target.closest("[data-filmstrip-thumb]");
  if (filmstripThumb && state.filmstrip) {
    activateFilmstripThumbnail(Number(filmstripThumb.dataset.filmstripThumb));
    return;
  }
  if (state.activeId === "photoWall" && !state.photoWall) {
    const styleCancel = e.target.closest("[data-wall-selection-cancel-kind]");
    if (styleCancel) {
      e.preventDefault();
      e.stopPropagation();
      const kind = normalizeWallLibraryKind(
        styleCancel.dataset.wallSelectionCancelKind,
      );
      if (kind === "mosaic") cancelMosaicWallAlbumSelection();
      else if (kind === "filmroll") cancelFilmrollWallAlbumSelection();
      else if (kind === "masonry") cancelMasonryWallAlbumSelection();
      else cancelPhotoWallAlbumSelection();
      return;
    }
    const styleToggle = e.target.closest("[data-wall-library-toggle-kind]");
    if (styleToggle) {
      e.preventDefault();
      const requestedKind = styleToggle.dataset.wallLibraryToggleKind;
      const kind = normalizeWallLibraryKind(requestedKind);
      if (anyWallSelectionActive()) cancelActiveWallAlbumSelection();
      setWallLibraryKind(kind, { resetScroll: true, animate: false });
      styleToggle.focus({ preventScroll: true });
      return;
    }
    const styleAction = e.target.closest("[data-wall-play-kind]");
    if (styleAction) {
      e.preventDefault();
      e.stopPropagation();
      const requestedKind = styleAction.dataset.wallPlayKind;
      const kind = normalizeWallLibraryKind(requestedKind);
      const mode = styleAction.dataset.wallPlayMode;
      const wasSelecting = wallSelectModeForKind(kind);
      if (mode.endsWith("-some") && wasSelecting === mode) {
        if (kind === "mosaic") cancelMosaicWallAlbumSelection();
        else if (kind === "filmroll") cancelFilmrollWallAlbumSelection();
        else if (kind === "masonry") cancelMasonryWallAlbumSelection();
        else cancelPhotoWallAlbumSelection();
        return;
      }
      if (anyWallSelectionActive()) cancelActiveWallAlbumSelection();
      setWallLibraryKind(kind, { resetScroll: true, animate: false });
      runWallPlayMode(kind, mode);
      return;
    }
    const mosaicAlbum = e.target.closest(
      ".photo-wall-library-card[data-mosaic-wall-album]",
    );
    if (mosaicAlbum) {
      if (
        state.photoWallSelectMode ||
        state.masonryWallSelectMode ||
        state.filmrollWallSelectMode
      )
        return;
      if (mosaicWallAlbumSelectionActive()) {
        toggleMosaicWallAlbumSelected(
          Number(mosaicAlbum.dataset.mosaicWallAlbum),
        );
      } else {
        void openMosaicWallAlbum(Number(mosaicAlbum.dataset.mosaicWallAlbum));
      }
      return;
    }
    const libraryAlbum = e.target.closest(
      ".photo-wall-library-card[data-photo-wall-album]",
    );
    if (libraryAlbum) {
      if (
        state.masonryWallSelectMode ||
        state.filmrollWallSelectMode ||
        state.mosaicWallSelectMode
      )
        return;
      if (photoWallAlbumSelectionActive()) {
        togglePhotoWallAlbumSelected(
          Number(libraryAlbum.dataset.photoWallAlbum),
        );
      } else {
        void openPhotoWallAlbum(Number(libraryAlbum.dataset.photoWallAlbum));
      }
      return;
    }
    const masonryAlbum = e.target.closest(
      ".photo-wall-library-card[data-masonry-wall-album]",
    );
    if (masonryAlbum) {
      if (
        state.photoWallSelectMode ||
        state.filmrollWallSelectMode ||
        state.mosaicWallSelectMode
      )
        return;
      if (masonryWallAlbumSelectionActive()) {
        toggleMasonryWallAlbumSelected(
          Number(masonryAlbum.dataset.masonryWallAlbum),
        );
      } else {
        void openMasonryWallAlbum(
          Number(masonryAlbum.dataset.masonryWallAlbum),
        );
      }
      return;
    }
    const filmrollAlbum = e.target.closest(
      ".photo-wall-library-card[data-filmroll-wall-album]",
    );
    if (filmrollAlbum) {
      if (
        state.photoWallSelectMode ||
        state.masonryWallSelectMode ||
        state.mosaicWallSelectMode
      )
        return;
      if (filmrollWallAlbumSelectionActive()) {
        toggleFilmrollWallAlbumSelected(
          Number(filmrollAlbum.dataset.filmrollWallAlbum),
        );
      } else {
        void openFilmrollWallAlbum(
          Number(filmrollAlbum.dataset.filmrollWallAlbum),
        );
      }
      return;
    }
  }
  if (state.copyTarget) {
    const target = e.target.closest("#content .album-card[data-album]");
    if (target) {
      const album = albumById(Number(target.dataset.album));
      if (album?.childCount > 0) openCopyTargetGroup(album.id);
      else if (copyTargetMode === "move")
        moveSelectedTo(Number(target.dataset.album));
      else addSelectedToAlbum(Number(target.dataset.album));
    }
    return;
  }
  if (e.target.closest("#welcomePick")) return pickFolder();
  const emptyAdd = e.target.closest("#emptyAddItems");
  if (emptyAdd) return openLibraryPicker(Number(emptyAdd.dataset.addItems));
  const emptyCreate = e.target.closest("#emptyCreateAlbum");
  if (emptyCreate) return createAlbum("album");
  /* 编辑模式：只有红减号有反应，点卡片不跳转 */
  const del = e.target.closest("[data-del]");
  if (del) {
    const id = Number(del.dataset.del);
    animateDeleteMark(id, del);
    return del.hasAttribute("data-del-unfiled")
      ? trashUnfiledAlbum(id)
      : trashAlbum(id);
  }
  if (state.edit) return;
  const trashAlbumCard = e.target.closest("[data-trash-album]");
  if (trashAlbumCard) {
    if (!state.select) return;
    return toggleTrashAlbumSelected(
      Number(trashAlbumCard.dataset.trashAlbum),
      trashAlbumCard,
    );
  }
  const card = e.target.closest(".album-card");
  if (card) return select(card.dataset.album);
  const tileRetry = e.target.closest(".tile-retry");
  if (tileRetry) {
    retryFailedGalleryTile(tileRetry.closest(".tile"));
    return;
  }
  const tile = e.target.closest(".tile");
  if (tile) {
    const index = Number(tile.dataset.index);
    state.cursor = index;
    syncGalleryTabStops();
    const item = state.items[index];
    if (item) state.zoomAnchorId = item.id;
    /* 选择模式下点照片 = 勾选/取消勾选 */
    if (state.select) {
      /* pointerdown 已经处理过这一次点按，避免 pointerup 后的 click 再反向切换 */
      if (selectionClickGuardUntil > performance.now()) return;
      return toggleSelected(index, tile);
    }
    return openGalleryViewer(index);
  }
});

function toggleSelected(index, tileEl) {
  if (!numberingAllowsItem(state.items[index])) {
    toast("编号只处理照片和视频");
    return;
  }
  if (state.selected.has(index)) state.selected.delete(index);
  else state.selected.add(index);
  const on = state.selected.has(index);
  tileEl.classList.toggle("is-selected", on);
  tileEl.setAttribute("aria-pressed", String(on));
  refreshNumberingBadges();
  syncNumberingTileOrder();
  syncSelbar();
}

/* 勾号 SVG 是角标里永久保留的节点；编号只控制独立序号层的显隐，
   不再用 innerHTML / textContent 覆盖勾号，避免任何照片出现空角标。 */
function syncTileCheckMark(tile, ordinal = 0) {
  const badge = tile?.querySelector(".tile-check");
  if (!badge) return;
  const numbered = Boolean(ordinal);
  badge.classList.toggle("is-numbering", numbered);
  if (!badge.querySelector("svg")) {
    badge.insertAdjacentHTML("afterbegin", ICON_CHECK);
  }
  let number = badge.querySelector(".tile-check-number");
  if (!number) {
    number = document.createElement("span");
    number.className = "tile-check-number";
    badge.append(number);
  }
  const value = numbered ? String(ordinal) : "";
  if (number.textContent !== value) number.textContent = value;
}

/* 选择态复用缓存视图（不重建网格，避免整片图片重载闪动）后，把缓存里
   可能过期的勾选类按当前 state.selected 统一刷新一遍。仅改类，不动布局。 */
function syncGridSelectionClasses() {
  const ordinals = new Map(
    numberingSession
      ? [...state.selected].map((index, position) => [index, position + 1])
      : [],
  );
  for (const tile of document.querySelectorAll(
    "#content .photo-grid .tile[data-index]",
  )) {
    const index = Number(tile.dataset.index);
    const on = state.selected.has(index);
    tile.classList.toggle("is-selected", on);
    tile.setAttribute("aria-pressed", String(on));
    syncTileCheckMark(tile, ordinals.get(index) || 0);
  }
}

function toggleTrashAlbumSelected(albumId, cardEl) {
  if (state.selectedTrashAlbums.has(albumId))
    state.selectedTrashAlbums.delete(albumId);
  else state.selectedTrashAlbums.add(albumId);
  const on = state.selectedTrashAlbums.has(albumId);
  cardEl.classList.toggle("is-selected", on);
  cardEl.setAttribute("aria-pressed", String(on));
  syncSelbar();
}

/* ---------------------- 选择模式：按住滑过多选 ---------------------- */

/* 图片默认会被浏览器当成可拖拽对象。选择模式下按住移动时，这会先触发
   原生图片拖拽，出现截图里那种「照片被拎走」的残影。这里统一改成刷选：
   按下第一张就定下这次是「选中」还是「取消」，之后经过的每一张都用
   同一个状态涂抹。快速划过时按像素补采样，避免跳格漏选。 */
const SELECT_SWEEP_SAMPLE_PX = 10;
const SELECT_CLICK_GRACE_MS = 80;
let photoSelectGesture = null;
let selectionClickGuardUntil = 0;

function setTileSelected(index, selected) {
  if (!numberingAllowsItem(state.items[index])) return false;
  const tile = document.querySelector(
    `.photo-grid .tile[data-index="${index}"]`,
  );
  if (!tile) return false;
  const already = state.selected.has(index);
  if (already === selected) return false;
  if (selected) state.selected.add(index);
  else state.selected.delete(index);
  tile.classList.toggle("is-selected", selected);
  tile.setAttribute("aria-pressed", String(selected));
  refreshNumberingBadges();
  if (!photoSelectGesture) syncNumberingTileOrder();
  return true;
}

function paintSelectionAtPoint(x, y, gesture) {
  const tile = document
    .elementFromPoint(x, y)
    ?.closest(".photo-grid .tile[data-index]");
  if (!tile) return false;
  const index = Number(tile.dataset.index);
  if (!Number.isInteger(index) || gesture.visited.has(index)) return false;
  gesture.visited.add(index);
  return setTileSelected(index, gesture.selecting);
}

function extendSelectionSweep(gesture, x, y) {
  const dx = x - gesture.x;
  const dy = y - gesture.y;
  const steps = Math.max(
    1,
    Math.ceil(Math.hypot(dx, dy) / SELECT_SWEEP_SAMPLE_PX),
  );
  let changed = false;
  for (let step = 1; step <= steps; step += 1) {
    const t = step / steps;
    changed =
      paintSelectionAtPoint(gesture.x + dx * t, gesture.y + dy * t, gesture) ||
      changed;
  }
  gesture.x = x;
  gesture.y = y;
  if (changed) syncSelbar();
}

function finishSelectionSweep(pointerId) {
  const gesture = photoSelectGesture;
  if (!gesture || (pointerId != null && gesture.pointerId !== pointerId))
    return;
  const content = $("#content");
  if (content.hasPointerCapture?.(gesture.pointerId)) {
    content.releasePointerCapture(gesture.pointerId);
  }
  photoSelectGesture = null;
  selectionClickGuardUntil = performance.now() + SELECT_CLICK_GRACE_MS;
  syncNumberingTileOrder();
}

$("#content").addEventListener("pointerdown", (e) => {
  if (
    !state.select ||
    galleryGridActionLocked() ||
    !e.isPrimary ||
    (e.pointerType === "mouse" && e.button !== 0)
  )
    return;
  if (e.target.closest(".tile-retry")) return;
  const tile = e.target.closest(".photo-grid .tile[data-index]");
  if (!tile) return;
  const index = Number(tile.dataset.index);
  if (!Number.isInteger(index)) return;

  const selecting = !state.selected.has(index);
  photoSelectGesture = {
    pointerId: e.pointerId,
    selecting,
    x: e.clientX,
    y: e.clientY,
    visited: new Set([index]),
  };
  setTileSelected(index, selecting);
  syncSelbar();
  /* 指针移出照片、移出窗口时也继续收到 move / up */
  try {
    $("#content").setPointerCapture(e.pointerId);
  } catch {}
});

/* 桌面端也保留 Apple 照片的按住预览：按住 LIVE 卡片直接打开实况，
   松手不触发普通点击，短按仍然只打开静态照片。 */
$("#content").addEventListener("pointermove", (e) => {
  const gesture = photoSelectGesture;
  if (!gesture || gesture.pointerId !== e.pointerId) return;
  if (e.pointerType === "mouse" && (e.buttons & 1) === 0) {
    finishSelectionSweep(e.pointerId);
    return;
  }
  extendSelectionSweep(gesture, e.clientX, e.clientY);
});

$("#content").addEventListener("pointerup", (e) =>
  finishSelectionSweep(e.pointerId),
);
$("#content").addEventListener("pointercancel", (e) =>
  finishSelectionSweep(e.pointerId),
);
$("#content").addEventListener("lostpointercapture", (e) =>
  finishSelectionSweep(e.pointerId),
);

$("#content").addEventListener("pointerdown", beginAlbumGridDrag);
$("#content").addEventListener("pointermove", moveAlbumGridDrag, {
  passive: false,
});
$("#content").addEventListener("pointerup", (event) =>
  finishAlbumGridDrag(event, true),
);
$("#content").addEventListener("pointercancel", (event) =>
  finishAlbumGridDrag(event, false),
);
$("#content").addEventListener("lostpointercapture", (event) =>
  finishAlbumGridDrag(event, false),
);
$("#content").addEventListener("wheel", smoothAlbumWheelScroll, {
  passive: false,
});
$("#content").addEventListener("pointerdown", () => {
  cancelAlbumWheelScroll();
  if (!albumGridDrag) cancelAlbumGridDragScroll();
});
$("#content").addEventListener("keydown", () => cancelAlbumWheelScroll(), true);
window.addEventListener("blur", () => {
  cancelAlbumWheelScroll();
  cancelAlbumGridDragScroll();
});

/* 双保险：即便浏览器仍尝试启动图片拖拽，也不让它留下拖拽残影 */
$("#content").addEventListener("dragstart", (e) => {
  if (e.target.closest(".photo-grid")) e.preventDefault();
});

/* ---------------------- 删除 / 移动后的补位动画 ---------------------- */

/* 先把视口附近那些照片的屏幕位置记下来；列表重排后，再让留下来的照片
   从原来的位置滑到新位置。直接重排会让后面的照片瞬间跳到前面，
   这里用 FLIP 做成 iPadOS 相册那种连续补位。 */
const PHOTO_REFLOW_MS = 320;

function capturePhotoLayout() {
  const map = new Map();
  const margin = 240;
  for (const tile of document.querySelectorAll("#content .tile[data-index]")) {
    const item = state.items[Number(tile.dataset.index)];
    if (!item) continue;
    const r = tile.getBoundingClientRect();
    if (r.bottom < -margin || r.top > window.innerHeight + margin) continue;
    map.set(Number(item.id), {
      tile,
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
    });
  }
  return map;
}

const PHOTO_DELETE_GHOST_MS = 140;
const PHOTO_DELETE_GHOST_REDUCED_MS = 80;

/* 删除目标从网格中提起后单独退场；留下来的照片同一帧开始 FLIP。
   目标节点带着已经解码好的缩略图进入固定层，不会先空一帧再消失。 */
function detachPhotoDeleteGhosts(before, items) {
  if (!before?.size || !items?.length) return [];
  const ids = new Set(itemActionIds(items));
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const ghosts = [];
  for (const id of ids) {
    const entry = before.get(id);
    const tile = entry?.tile;
    if (!entry || !tile?.isConnected) continue;
    const ghost = document.createElement("div");
    /* 带上当前档位，删除动画的替身才能继承对的圆角：无缝档（1/2/3）
       圆角是 0，跟方方正正铺满的网格一致，不会闪出一个圆角的 ghost。 */
    ghost.className = `photo-grid gallery-square gallery-zoom-${clampGalleryZoom(
      state.photoZoom,
    )} photo-delete-ghost`;
    ghost.setAttribute("aria-hidden", "true");
    ghost.style.left = `${entry.left}px`;
    ghost.style.top = `${entry.top}px`;
    ghost.style.width = `${entry.width}px`;
    ghost.style.height = `${entry.height}px`;
    (tile.getAnimations?.({ subtree: true }) || []).forEach((animation) =>
      animation.cancel(),
    );
    tile.classList.remove(
      "is-selected",
      "is-hover-pinned",
      "is-context-origin",
    );
    tile.style.position = "absolute";
    tile.style.left = "0px";
    tile.style.top = "0px";
    tile.style.width = "100%";
    tile.style.height = "100%";
    tile.style.margin = "0";
    tile.style.transform = "none";
    tile.style.transition = "none";
    tile.remove();
    ghost.append(tile);
    document.body.append(ghost);
    const easing =
      getComputedStyle(tile).getPropertyValue("--ease-out").trim() ||
      "cubic-bezier(0.23, 1, 0.32, 1)";
    const animation = ghost.animate(
      reducedMotion
        ? [{ opacity: 1 }, { opacity: 0 }]
        : [
            { opacity: 1, transform: "scale(1)" },
            { opacity: 0, transform: "scale(0.96)" },
          ],
      {
        duration: reducedMotion
          ? PHOTO_DELETE_GHOST_REDUCED_MS
          : PHOTO_DELETE_GHOST_MS,
        easing,
        fill: "forwards",
      },
    );
    ghosts.push({ ghost, animation });
    animation.finished.then(
      () => ghost.remove(),
      () => ghost.remove(),
    );
  }
  return ghosts;
}

function cancelPhotoDeleteGhosts(ghosts) {
  for (const entry of ghosts || []) {
    entry.animation?.cancel();
    entry.ghost?.remove();
  }
}

/* 重排期间复用原来的缩略图节点。照片 URL 没变，但节点一旦重建，
   浏览器仍可能先画一格底色；这里把已解码的 img 连同加载状态一起搬到
   新槽位，只让位置和尺寸发生动画。 */
function preservePhotoTileNodesAfterRender(before) {
  if (!before?.size) return false;
  let preserved = false;
  for (const fresh of document.querySelectorAll("#content .tile[data-index]")) {
    const item = state.items[Number(fresh.dataset.index)];
    const previous = item && before.get(Number(item.id));
    const tile = previous?.tile;
    if (!item || !tile || tile === fresh) continue;
    (tile.getAnimations?.({ subtree: true }) || []).forEach((animation) =>
      animation.cancel(),
    );
    const mediaClasses = [
      "is-media-ready",
      "failed",
      "failed-video",
      "is-load-failed",
      "is-thumb-retrying",
    ].filter((name) => tile.classList.contains(name));
    for (const name of fresh.getAttributeNames()) {
      tile.setAttribute(name, fresh.getAttribute(name));
    }
    tile.style.cssText = fresh.style.cssText;
    for (const name of mediaClasses) tile.classList.add(name);
    const previousCheck = tile.querySelector(".tile-check");
    const freshCheck = fresh.querySelector(".tile-check");
    if (previousCheck && freshCheck) {
      const freshOrdinal = Number(
        freshCheck.querySelector(".tile-check-number")?.textContent,
      );
      syncTileCheckMark(
        tile,
        Number.isInteger(freshOrdinal) ? freshOrdinal : 0,
      );
    }
    fresh.replaceWith(tile);
    preserved = true;
  }
  if (preserved) observeGalleryImageTiles(photoLayoutGrids());
  return preserved;
}

/* 删除只减少成员，不改变其余项目的相对顺序。直接在现有 DOM 上换索引，
   避免为了补位重建整片网格；虚拟网格的索引窗口也同步收缩到新集合。 */
function reconcileDeletedPhotoItems(before, previousItemIds) {
  if (!before?.size || !previousItemIds?.length) return false;
  const currentIndexById = new Map(
    state.items.map((item, index) => [Number(item.id), index]),
  );
  for (const grid of photoLayoutGrids()) {
    const rawIndices = grid.dataset.windowIndices;
    if (rawIndices != null) {
      const nextIndices = rawIndices
        .split(",")
        .map((value) => previousItemIds[Number(value)])
        .map((id) => currentIndexById.get(Number(id)))
        .filter(Number.isInteger);
      grid.dataset.windowIndices = nextIndices.join(",");
    }
    for (const tile of [
      ...grid.querySelectorAll(":scope > .tile[data-index]"),
    ]) {
      const previousIndex = Number(tile.dataset.index);
      const itemId = previousItemIds[previousIndex];
      const nextIndex = currentIndexById.get(Number(itemId));
      if (!Number.isInteger(nextIndex)) {
        tile.remove();
        continue;
      }
      const item = state.items[nextIndex];
      tile.dataset.index = String(nextIndex);
      tile.tabIndex =
        state.cursor === nextIndex || (state.cursor < 0 && nextIndex === 0)
          ? 0
          : -1;
      tile.setAttribute("aria-label", galleryTileAriaLabel(item, nextIndex));
      tile.removeAttribute("aria-pressed");
      tile.classList.remove(
        "is-selected",
        "is-numbering",
        "is-hover-pinned",
        "is-context-origin",
      );
      if (tile.querySelector(".tile-check")) {
        syncTileCheckMark(tile, 0);
      }
    }
    if (rawIndices != null && !grid.dataset.windowIndices) {
      const section = grid.closest(".library-timeline-group");
      (section || grid).remove();
    }
  }
  applyPhotoGridLayouts();
  animatePhotoReflow(before);
  rebaseRenderedContentViewAfterMetadataUpdate();
  syncGridSelectionClasses();
  renderSidebar();
  return true;
}

function animatePhotoReflow(before) {
  if (
    !before.size ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  const margin = 240;
  for (const tile of document.querySelectorAll("#content .tile[data-index]")) {
    const item = state.items[Number(tile.dataset.index)];
    const old = item && before.get(Number(item.id));
    if (!old) continue;
    const now = tile.getBoundingClientRect();
    if (now.bottom < -margin || now.top > window.innerHeight + margin) continue;
    const dx = old.left - now.left;
    const dy = old.top - now.top;
    const sx = old.width ? old.width / now.width : 1;
    const sy = old.height ? old.height / now.height : 1;
    if (
      Math.abs(dx) < 0.5 &&
      Math.abs(dy) < 0.5 &&
      Math.abs(sx - 1) < 0.002 &&
      Math.abs(sy - 1) < 0.002
    )
      continue;
    tile.animate(
      [
        {
          transformOrigin: "0 0",
          transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`,
        },
        {
          transformOrigin: "0 0",
          transform: "translate3d(0, 0, 0) scale(1, 1)",
        },
      ],
      {
        duration: PHOTO_REFLOW_MS,
        easing: "cubic-bezier(0.22, 0.72, 0.24, 1)",
      },
    );
  }
}

/* 排序变化需要重建分区结构，但不该重新下载或重新解码已经显示的照片。
   先渲染新结构，再把旧节点送回各自的新槽位，最后按旧坐标做统一 FLIP。 */
function renderPhotoOrderingChange(before, { scrollTop = null } = {}) {
  const previousViewKey = renderedContentView?.key;
  render();
  if (previousViewKey && previousViewKey !== renderedContentView?.key) {
    contentViewCache.delete(previousViewKey);
  }
  if (Number.isFinite(scrollTop)) $("#content").scrollTop = scrollTop;
  preservePhotoTileNodesAfterRender(before);
  animatePhotoReflow(before);
}

/* 新建相簿后，列数或卡片宽度可能会变。先把旧位置记下来，界面换完再让
   留下来的卡片从原位滑到新位置，避免整排卡片瞬间跳一下。 */
const ALBUM_REFLOW_MS = 300;
const ALBUM_EXIT_MS = 280;
const SIDEBAR_REFLOW_MS = 220;
const ALBUM_RESTORE_MS = 320;

function captureAlbumCardLayout() {
  const map = new Map();
  for (const card of document.querySelectorAll(
    "#content .album-card[data-album]",
  )) {
    const id = Number(card.dataset.album);
    const rect = card.getBoundingClientRect();
    map.set(id, {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    });
  }
  return map;
}

function animateAlbumCardReflow(before, createdId = null) {
  if (
    !before.size ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  for (const card of document.querySelectorAll(
    "#content .album-card[data-album]",
  )) {
    const id = Number(card.dataset.album);
    const old = before.get(id);
    if (!old) {
      if (id !== createdId) continue;
      card.animate(
        [
          { opacity: 0, transform: "scale(0.96)" },
          { opacity: 1, transform: "scale(1)" },
        ],
        {
          duration: 220,
          easing: "cubic-bezier(0.22, 0.72, 0.24, 1)",
        },
      );
      continue;
    }

    const now = card.getBoundingClientRect();
    const dx = old.left - now.left;
    const dy = old.top - now.top;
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

function captureSidebarAlbumLayout() {
  const map = new Map();
  for (const row of document.querySelectorAll(
    "#sidebarList .nav-item[data-id]",
  )) {
    const id = Number(row.dataset.id);
    /* 「图库」「收藏」「所有相簿」不是可补位的相簿行；
       它们的文本 ID 会转成 NaN，不能混进按数字 ID 记录的 Map。 */
    if (!Number.isInteger(id)) continue;
    const rect = row.getBoundingClientRect();
    map.set(id, { left: rect.left, top: rect.top });
  }
  return map;
}

function animateSidebarReflow(before, duration = ALBUM_REFLOW_MS) {
  if (
    !before.size ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  for (const row of document.querySelectorAll(
    "#sidebarList .nav-item[data-id]",
  )) {
    const id = Number(row.dataset.id);
    if (!Number.isInteger(id)) continue;
    const old = before.get(id);
    if (!old) continue;
    const now = row.getBoundingClientRect();
    const dx = old.left - now.left;
    const dy = old.top - now.top;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
    row.animate(
      [
        { transform: `translate3d(${dx}px, ${dy}px, 0)` },
        { transform: "translate3d(0, 0, 0)" },
      ],
      {
        duration,
        easing: "cubic-bezier(0.22, 0.72, 0.24, 1)",
      },
    );
  }
}

function albumDeleteTargets(albumId) {
  return [
    document.querySelector(
      `#content .album-card[data-album="${Number(albumId)}"]`,
    ),
    document.querySelector(
      `#sidebarList .nav-item[data-id="${Number(albumId)}"]`,
    ),
  ].filter(Boolean);
}

function markAlbumDeleting(albumId) {
  for (const el of albumDeleteTargets(albumId)) el.classList.add("is-deleting");
}

const albumDeletePreviews = new Map();
const albumDeletePreviewByElement = new WeakMap();

/* 点击后立即给相簿和侧栏行一个轻微缩小 / 淡出，作为删除请求期间的反馈。
   动画先停在可观看到的状态；服务端确认后再接力到完整离场。 */
function beginAlbumDeletePreview(albumId) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const entries = [];
  const startedAt = performance.now();
  for (const el of albumDeleteTargets(albumId)) {
    const animation = el.animate(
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
    const entry = { el, animation, startedAt };
    entries.push(entry);
    albumDeletePreviewByElement.set(el, entry);
  }
  if (entries.length) albumDeletePreviews.set(albumId, entries);
}

function restoreAlbumDeletePreview(albumId) {
  for (const entry of albumDeletePreviews.get(albumId) || []) {
    entry.animation.cancel();
    albumDeletePreviewByElement.delete(entry.el);
  }
  albumDeletePreviews.delete(albumId);
}

function takeAlbumDeletePreview(el) {
  const entry = albumDeletePreviewByElement.get(el);
  if (!entry) return { opacity: 1, scale: 1, remaining: ALBUM_EXIT_MS };
  const style = getComputedStyle(el);
  const opacity = Math.max(0, Math.min(1, Number(style.opacity) || 0));
  const scale = Math.max(0.8, Math.min(1, Number.parseFloat(style.scale) || 1));
  const remaining = Math.max(
    80,
    ALBUM_EXIT_MS - (performance.now() - entry.startedAt),
  );
  entry.animation.cancel();
  albumDeletePreviewByElement.delete(el);
  return { opacity, scale, remaining };
}

const deleteMarkGhosts = new Map();

/* 点击红减号后不等接口返回，先复制一颗按钮到独立图层做缩小淡出。
   原按钮立刻藏起来，但保留在卡片里；删除失败时再把原按钮恢复。 */
function animateDeleteMark(albumId, mark) {
  if (!mark || mark.closest(".deletion-ghost")) return;
  const rect = mark.getBoundingClientRect();
  mark.style.visibility = "hidden";
  mark.setAttribute("aria-hidden", "true");
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const ghost = mark.cloneNode(true);
  ghost.classList.add("delete-mark-ghost");
  ghost.removeAttribute("data-del");
  ghost.removeAttribute("data-del-unfiled");
  ghost.setAttribute("aria-hidden", "true");
  ghost.tabIndex = -1;
  ghost.style.left = `${rect.left}px`;
  ghost.style.top = `${rect.top}px`;
  ghost.style.width = `${rect.width}px`;
  ghost.style.height = `${rect.height}px`;
  document.body.appendChild(ghost);

  const animations = deleteMarkGhosts.get(albumId) || [];
  const animation = ghost.animate(
    [
      { opacity: 1, transform: "scale(1)", filter: "blur(0px)" },
      {
        opacity: 0.72,
        transform: "scale(0.82)",
        filter: "blur(0.2px)",
        offset: 0.58,
      },
      { opacity: 0, transform: "scale(0.52)", filter: "blur(0.6px)" },
    ],
    {
      duration: 180,
      easing: "cubic-bezier(0.32, 0.72, 0.42, 1)",
      fill: "both",
    },
  );
  animations.push({ ghost, animation });
  deleteMarkGhosts.set(albumId, animations);
  animation.finished.then(
    () => {
      ghost.remove();
      const current = deleteMarkGhosts.get(albumId);
      if (!current) return;
      const remaining = current.filter(
        (entry) => entry.animation !== animation,
      );
      if (remaining.length) deleteMarkGhosts.set(albumId, remaining);
      else deleteMarkGhosts.delete(albumId);
    },
    () => ghost.remove(),
  );
}

function restoreDeleteMarks(albumId) {
  for (const entry of deleteMarkGhosts.get(albumId) || []) {
    entry.animation.cancel();
    entry.ghost.remove();
  }
  deleteMarkGhosts.delete(albumId);
  for (const el of albumDeleteTargets(albumId)) {
    const mark = el.querySelector(".card-minus");
    if (!mark) continue;
    mark.style.visibility = "";
    mark.removeAttribute("aria-hidden");
  }
}

function clearAlbumDeleting(albumId) {
  for (const el of albumDeleteTargets(albumId))
    el.classList.remove("is-deleting");
  restoreAlbumDeletePreview(albumId);
  restoreDeleteMarks(albumId);
}

/* 从列表里摘下来的卡片 / 侧栏行本体会被挂到 body 上做离场层。
   这样新网格已经排好、后面的卡片开始补位时，旧的这一张还能在
   原来的位置缩小淡出，不会出现“先凭空消失、再补位”的空档。 */
function detachAlbumDeleteTargets(albumId) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return [];
  return albumDeleteTargets(albumId).map((el) => {
    const rect = el.getBoundingClientRect();
    el.classList.add("deletion-ghost");
    el.style.left = `${rect.left}px`;
    el.style.top = `${rect.top}px`;
    /* 预览可能已经缩过；固定层要写未缩放的盒尺寸，
       否则接力后会在已有的 scale 上再缩一次。 */
    el.style.width = `${el.offsetWidth}px`;
    el.style.height = `${el.offsetHeight}px`;
    document.body.appendChild(el);
    return el;
  });
}

function animateAlbumDeleteTargets(targets) {
  if (!targets.length) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    targets.forEach((el) => el.remove());
    return;
  }
  for (const el of targets) {
    const from = takeAlbumDeletePreview(el);
    const duration = from.remaining;
    el.style.transformOrigin = "50% 50%";
    const fade = el.animate([{ opacity: from.opacity }, { opacity: 0 }], {
      duration,
      easing: "cubic-bezier(0.32, 0.72, 0.42, 1)",
      fill: "forwards",
    });
    const recede = el.animate(
      [
        {
          scale: `${from.scale}`,
          filter: "blur(0px) brightness(1)",
        },
        {
          scale: "0.88",
          filter: "blur(1.2px) brightness(1.035)",
        },
      ],
      {
        duration,
        easing: "cubic-bezier(0.32, 0.72, 0.42, 1)",
        fill: "forwards",
      },
    );
    recede.onfinish = () => {
      fade.cancel();
      el.remove();
    };
  }
}

function animateRestoredAlbum(restoredIds, beforeCards, beforeSidebar) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const ids = new Set(restoredIds.map(Number));
  if (!ids.size) return;

  /* 后面的相簿先从删除后的位置滑开，给恢复项腾出原来的槽位。 */
  animateAlbumCardReflow(beforeCards);
  animateSidebarReflow(beforeSidebar);

  const timing = {
    duration: ALBUM_RESTORE_MS,
    easing: "cubic-bezier(0.22, 0.72, 0.24, 1)",
  };
  for (const card of document.querySelectorAll(
    "#content .album-card[data-album]",
  )) {
    if (!ids.has(Number(card.dataset.album))) continue;
    card.animate(
      [
        { opacity: 0, transform: "scale(0.98)" },
        { opacity: 1, transform: "scale(1)" },
      ],
      timing,
    );
  }
  for (const row of document.querySelectorAll(
    "#sidebarList .nav-item[data-id]",
  )) {
    if (!ids.has(Number(row.dataset.id))) continue;
    row.animate([{ opacity: 0 }, { opacity: 1 }], timing);
  }
}

const EDIT_MARK_FADE_MS = 120;
let editExitSeq = 0;

/* 让页面上原本那颗红减号自己淡掉；等它暗完再重绘，
   避免复制出来的淡出层悬在新画面上，看起来像残影。 */
function fadeEditMarksOut(
  marks = [...document.querySelectorAll("#content .card-minus")],
) {
  $("#content").classList.add("edit-leaving");
  if (
    !marks.length ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return Promise.resolve();
  }
  return Promise.all(
    marks.map(
      (mark) =>
        new Promise((resolve) => {
          const anim = mark.animate([{ opacity: 1 }, { opacity: 0 }], {
            id: "edit-mark-fade",
            duration: EDIT_MARK_FADE_MS,
            easing: "ease-out",
            fill: "forwards",
          });
          anim.finished.then(resolve, resolve);
        }),
    ),
  );
}

// 所有相簿的卡片已有删除按钮，切换编辑时保留封面、滚动位置和排序动画。
function syncAllAlbumsEditMode() {
  const content = $("#content");
  if (
    state.activeId !== "all" || state.select || state.copyTarget ||
    photoWallDomFrozen || !content.querySelector(".all-albums-grid")
  ) return false;

  if (state.edit) {
    closeMenu();
    cancelAlbumWheelScroll();
    cancelAlbumGridDragScroll();
  }
  content.classList.toggle("edit-mode", state.edit);
  content.classList.remove("edit-leaving");
  // 淡出动画会保留最后一帧，快速重新进入时也要清除。
  for (const mark of content.querySelectorAll(".card-minus")) {
    for (const animation of mark.getAnimations()) {
      if (animation.id === "edit-mark-fade") animation.cancel();
    }
  }
  document.documentElement.classList.toggle("toolbar-editing", state.edit);
  if (state.edit) syncToolbarForState();
  return true;
}

function beginEditExit() {
  const seq = ++editExitSeq;
  const marks = [...document.querySelectorAll("#content .card-minus")];
  state.edit = false;
  closeMenu();
  const faded = fadeEditMarksOut(marks);
  /* 顶栏立刻开始退场；内容等红点暗完再退出编辑，两边同时开始、同时结束。 */
  syncToolbarForState();
  faded.then(() => {
    if (seq === editExitSeq && !syncAllAlbumsEditMode()) render();
  });
}

function setEditMode(next) {
  if (next === state.edit) return;
  if (next) {
    editExitSeq += 1;
    state.edit = true;
    if (!syncAllAlbumsEditMode()) render();
  } else {
    beginEditExit();
  }
}

function toggleEditMode() {
  setEditMode(!state.edit);
}

/* 新建成功要退出编辑：先让卡片上的红减号原地淡掉，再换整页。 */
function animateEditModeOutForCreate() {
  if (!state.edit) return Promise.resolve();
  return fadeEditMarksOut();
}

/* ------------------------- 选择模式底栏 ------------------------- */

/* 选了哪些：state.selected 里存的是「在 state.items 里的序号」 */
const selectedItems = () =>
  [...state.selected].map((i) => state.items[i]).filter(Boolean);

/* 菜单动作按网格位置排序，而不是按点击先后。这样无论先从哪一张开始，
   同一组多选照片都会得到相同的初始时间、位置顺序和操作结果。 */
const selectedItemsInViewOrder = () =>
  [...state.selected]
    .filter((index) => {
      const value = Number(index);
      return (
        Number.isInteger(value) && value >= 0 && value < state.items.length
      );
    })
    .sort((first, second) => Number(first) - Number(second))
    .map((index) => state.items[Number(index)]);

/* 选中的照片写进系统剪贴板。单张照片在安装版里是图片数据，
   多选和视频是 Windows 文件列表；浏览器预览只留一张照片的图片写法。 */
let copyInFlight = false;

async function copyImageWithBrowser(item) {
  const res = await fetch(viewItemUrl(item));
  if (!res.ok) throw new Error("这张照片读不出来");
  const bitmap = await createImageBitmap(await res.blob());
  try {
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("浏览器没法准备这张照片");
    ctx.drawImage(bitmap, 0, 0);
    const png = await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("照片转换失败"));
      }, "image/png");
    });
    if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
      throw new Error("当前环境不支持写入剪贴板");
    }
    await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
  } finally {
    bitmap.close?.();
  }
}

async function copySelectedItems(itemsOverride = null) {
  const items = Array.isArray(itemsOverride)
    ? itemsOverride
    : selectedItemsInViewOrder();
  if (!items.length) {
    toast("所选项目已变化，请重新选择");
    return;
  }
  if (copyInFlight) {
    toast("正在拷贝上一组项目，请稍候");
    return;
  }
  const menuClosed = closeMenu();
  copyInFlight = true;
  try {
    let result;
    if (window.albumWindow?.copyItems) {
      result = await window.albumWindow.copyItems(itemActionIds(items));
      if (!result?.ok) throw new Error(result?.error || "写入剪贴板失败");
    } else {
      if (items.length !== 1 || items[0].kind === "video") {
        throw new Error("浏览器预览里只能复制一张照片");
      }
      await copyImageWithBrowser(items[0]);
      result = { ok: true, count: 1, photos: 1, videos: 0 };
    }
    /* 复制完成后明确回执；和删除一样，写完就退出多选。 */
    const copiedCount = Number(result?.count) || items.length;
    toast(
      copiedCount === 1 ? "已拷贝 1 个项目" : `已拷贝 ${copiedCount} 个项目`,
    );
    await menuClosed;
    await exitSelection({ reuseGrid: true });
  } catch (err) {
    toast(`复制失败：${err?.message || err}`);
  } finally {
    copyInFlight = false;
  }
}

