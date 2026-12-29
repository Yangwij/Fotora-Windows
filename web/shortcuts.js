let shortcutsOpen = false;

function openShortcuts() {
  if (shortcutsOpen) return;
  shortcutsOpen = true;
  const layer = $("#shortcuts");
  const card = layer.querySelector(".shortcuts-card");
  layer.setAttribute("aria-hidden", "false");
  card.setAttribute("aria-modal", "true");
  layer.hidden = false;
  layer.style.left = "";
  layer.style.top = "";
}

function closeShortcuts() {
  if (!shortcutsOpen) return;
  shortcutsOpen = false;
  const layer = $("#shortcuts");
  layer.hidden = true;
  layer.setAttribute("aria-hidden", "true");
  layer.querySelector(".shortcuts-card")?.setAttribute("aria-modal", "true");
  layer.style.left = "";
  layer.style.top = "";
  layer.style.removeProperty("--shortcuts-docked-width");
  layer.style.removeProperty("--shortcuts-docked-max-height");
}

let toggleWindowPending = false;

async function toggleAppWindow() {
  if (toggleWindowPending) return;
  toggleWindowPending = true;
  document.dispatchEvent(new CustomEvent("album:fullscreen-will-change"));
  let fullscreen = false;
  try {
    const res = await fetch("/api/window/toggle", { method: "POST" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    const data = await res.json().catch(() => ({}));
    fullscreen = data.state === "fullscreen";
    document.documentElement.classList.toggle("is-fullscreen", fullscreen);
  } catch (err) {
    console.warn("切换窗口模式失败", err);
  } finally {
    document.dispatchEvent(
      new CustomEvent("album:fullscreen-changed", {
        detail: { fullscreen },
      }),
    );
    toggleWindowPending = false;
  }
}

$("#shortcuts").addEventListener("click", (e) => {
  if (e.target.closest("[data-shortcuts-close]")) closeShortcuts();
});

function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

function isActivationControl(target) {
  return (
    target instanceof Element &&
    !!target.closest(
      'button, a[href], input, textarea, select, [contenteditable="true"]',
    )
  );
}

/* Esc 是“退出”动作，不把上一次鼠标点击留下的焦点带进新界面。
   等当前 keydown 的所有处理完成后检查它确实被应用消费，再移走焦点；
   这样弹窗恢复焦点、选择模式重绘等同步动作也不会重新留下系统描边。 */
document.addEventListener(
  "keydown",
  (event) => {
    if (event.key !== "Escape" || event.repeat) return;
    setTimeout(() => {
      if (!event.defaultPrevented) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        active !== document.body &&
        active !== document.documentElement
      ) {
        active.blur();
      }
    }, 0);
  },
  true,
);

function handleViewerKey(e, target) {
  const key = e.key;
  const video = $("#viewerStage video");

  if (target instanceof Element && target.closest("#videoControls")) return;

  /* 照片查看器与图库空格入口使用同一套开合语义：再按一次空格退出。 */
  if (key === " " && !e.repeat && state.items[viewerIndex]?.kind === "photo") {
    e.preventDefault();
    if (!$("#viewerStage").classList.contains("spatial-active")) {
      closeViewerWithBackgroundAnimation();
    }
    return;
  }

  /* 时间卡片自己会处理滚轮和回车；其余按键不能穿透去翻照片。 */
  if (viewerDateOpen) {
    if (key === "Escape") {
      e.preventDefault();
      closeViewerDate();
      return;
    }
    return;
  }

  if (viewerInfoOpen) {
    if (key === "Escape") {
      e.preventDefault();
      closeViewerInfo({ immediate: true });
      return;
    }
    return;
  }

  if (photoWallCropSession) {
    if (key === "Escape") {
      e.preventDefault();
      closeViewer();
      return;
    }
    if (
      (key === "ArrowLeft" || key === "ArrowRight") &&
      !photoWallCropConfirmed
    ) {
      e.preventDefault();
      return;
    }
    if (["ArrowUp", "ArrowDown", "z", "Z", "+", "=", "-"].includes(key)) {
      e.preventDefault();
      return;
    }
  }

  if (key === "Escape") {
    e.preventDefault();
    /* 信息面板开着的时候先收面板，再按一次才退出查看器 */
    if ($("#viewer").classList.contains("show-info")) {
      setViewerInfo(false);
    } else {
      /* 与点击查看器空白处共用同一条带动画退出路径。 */
      closeViewerWithBackgroundAnimation();
    }
    return;
  }
  if (key.toLowerCase() === "v" && !e.ctrlKey && !e.metaKey && !e.altKey &&
      !e.shiftKey && !e.isComposing && !photoEditorOpen && !photoWallCropSession &&
      !target.closest?.("input, textarea, select, [contenteditable]") &&
      state.items[viewerIndex]?.kind === "photo") {
    e.preventDefault();
    if (e.repeat) return;
    const spatial = $("#spaceToggle");
    if (!spatial || spatial.hidden) return;
    spatial.click();
    return;
  }
  if (
    state.ratingMode &&
    !photoWallCropSession &&
    !e.repeat &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    /^[0-5]$/.test(key) &&
    state.items[viewerIndex]?.kind === "photo"
  ) {
    e.preventDefault();
    void saveViewerRating(Number(key), { pop: false });
    return;
  }
  if (key === "?") {
    e.preventDefault();
    openShortcuts();
    return;
  }
  if (
    key === "ArrowUp" ||
    key === "ArrowDown" ||
    key === "w" ||
    key === "W" ||
    key === "s" ||
    key === "S"
  ) {
    e.preventDefault();
    if (!e.repeat) {
      rotateViewer(key === "ArrowUp" || key === "w" || key === "W" ? 90 : -90);
    }
    return;
  }
  if (key === "ArrowLeft") {
    e.preventDefault();
    viewerKeyStep(e,-1);
    return;
  }
  if (key === "ArrowRight") {
    e.preventDefault();
    viewerKeyStep(e,1);
    return;
  }
  if (key === "a" || key === "A") {
    e.preventDefault();
    viewerKeyStep(e,-1);
    return;
  }
  if (key === "d" || key === "D") {
    e.preventDefault();
    viewerKeyStep(e,1);
    return;
  }
  if (key === "Home") {
    e.preventDefault();
    showViewerAt(0);
    return;
  }
  if (key === "End") {
    e.preventDefault();
    showViewerAt(state.items.length - 1);
    return;
  }
  if (
    (key === "z" || key === "Z") &&
    !e.repeat &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey
  ) {
    e.preventDefault();
    toggleViewerFavorite();
    return;
  }
  if (key === "+" || key === "=") {
    e.preventDefault();
    setViewerZoom(viewerZoom * 1.5);
    return;
  }
  if (key === "-" || key === "_") {
    e.preventDefault();
    setViewerZoom(viewerZoom / 1.5);
    return;
  }
  if (key === "0") {
    e.preventDefault();
    resetViewerZoom();
    return;
  }
  if (key === " " && video && !(target instanceof HTMLVideoElement)) {
    e.preventDefault();
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  }
}

function tileUnderPointer() {
  if (!Number.isFinite(lastPointerX) || !Number.isFinite(lastPointerY))
    return null;
  const node = document.elementFromPoint(lastPointerX, lastPointerY);
  return node instanceof Element
    ? node.closest("#content .photo-grid .tile[data-index]")
    : null;
}

document.addEventListener("keydown", (e) => {
  if(e.target.closest?.(".ft-failures,#actionStack"))return;
  const target = e.target;
  const key = e.key;
  const primary = e.ctrlKey || e.metaKey;

  /* 安装版由 window-controls.js 处理窗口快捷键；浏览器预览只保留全屏切换。 */
  if (primary && !e.altKey && !e.shiftKey && key === "0") {
    if (window.albumWindow) return;
    e.preventDefault();
    if (!e.repeat) toggleAppWindow();
    return;
  }
  if (nameDialogOpen) {
    if (key === "Escape") {
      e.preventDefault();
      closeNameDialog(null);
    }
    return;
  }
  if (metadataLocationOpen) {
    if (key === "Escape") {
      e.preventDefault();
      closeMetadataLocation(null);
    }
    return;
  }
  if (libraryPickerOpen) {
    if (key === "Escape") {
      e.preventDefault();
      closeLibraryPicker();
    } else if (key === "Tab") {
      const focusable = [
        ...$("#libraryPickerCard").querySelectorAll(
          'button:not(:disabled), [tabindex="0"]',
        ),
      ];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;
      if (
        e.shiftKey &&
        (current === first || !$("#libraryPickerCard").contains(current))
      ) {
        e.preventDefault();
        last?.focus();
      } else if (
        !e.shiftKey &&
        (current === last || !$("#libraryPickerCard").contains(current))
      ) {
        e.preventDefault();
        first?.focus();
      }
    }
    return;
  }
  if (isTypingTarget(target)) return;

  if (contextDateOpen) {
    if (key === "Escape") {
      e.preventDefault();
      closeContextDate();
    }
    return;
  }

  if (contextMenuOpen) {
    if (key === "Escape") {
      e.preventDefault();
      closeItemContextMenu(false);
    } else if (
      key === " " &&
      !e.repeat &&
      $("#contextMenu").dataset.contextMode === "preview"
    ) {
      e.preventDefault();
      closeItemContextMenu(false);
    }
    return;
  }

  if (key === "Escape" && albumGesture) {
    e.preventDefault();
    cancelAlbumPress(albumGesture);
    return;
  }

  /* 有面板开着时，键盘先交给最上面那一层；不会顺手操作底下的照片 */
  if (askOpen) {
    if (key === "Escape") {
      e.preventDefault();
      askClose(false);
    } else if (key === "Tab") {
      const focusable = [
        ...$("#askCard").querySelectorAll(
          "button:not(:disabled):not([hidden])",
        ),
      ];
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;
      if (
        e.shiftKey &&
        (current === first || !$("#askCard").contains(current))
      ) {
        e.preventDefault();
        last.focus();
      } else if (
        !e.shiftKey &&
        (current === last || !$("#askCard").contains(current))
      ) {
        e.preventDefault();
        first.focus();
      }
    }
    return;
  }
  if (shortcutsOpen) {
    if (key === "Escape" || key === "?") {
      e.preventDefault();
      closeShortcuts();
    }
    return;
  }
  if (pickerOpen) {
    if (key === "Escape") {
      e.preventDefault();
      closePicker();
    }
    return;
  }
  if (e.altKey && !primary && !e.shiftKey && key.toLowerCase() === "d") {
    e.preventDefault();
    if (!e.repeat) {
      if (menuOpen) closeMenu({ duration: 120 });
      void pickFolder();
    }
    return;
  }
  if (!e.shiftKey && e.altKey && !primary && key.toLowerCase() === "q") {
    e.preventDefault();
    if (!e.repeat) {
      if (photoEditorOpen) toast("请先完成或取消照片编辑");
      else void switchToNextRoot();
    }
    return;
  }
  if (menuOpen) {
    if (key === "Escape") {
      e.preventDefault();
      closeMenu();
    } else if (key === "ArrowDown" || key === "ArrowUp") {
      const typing =
        e.target instanceof Element &&
        e.target.closest("input, select, textarea, [contenteditable='true']");
      if (!typing) {
        e.preventDefault();
        moveMenuFocus(key === "ArrowDown" ? 1 : -1);
      }
    }
    return;
  }
  if (anyWallSelectionActive() && key === "Escape") {
    e.preventDefault();
    if (state.filmrollWallSelectMode) cancelFilmrollWallAlbumSelection();
    else if (state.masonryWallSelectMode) cancelMasonryWallAlbumSelection();
    else cancelPhotoWallAlbumSelection();
    return;
  }
  if (state.copyTarget && key === "Escape") {
    e.preventDefault();
    closeCopyTargetView();
    return;
  }

  if (primary && !e.altKey && !e.shiftKey && key.toLowerCase() === "c") {
    if (state.select && !state.copyTarget && state.selected.size > 0) {
      e.preventDefault();
      if (!e.repeat) copySelectedItems();
      return;
    }
  }

  /* 撤销优先于查看器 / 网格：撤完再回到刷新后的列表 */
  if (primary && !e.altKey && !e.shiftKey && key.toLowerCase() === "z") {
    e.preventDefault();
    undoLast();
    return;
  }

  /* 焦点在按钮 / 链接上时，空格和回车是它们在用，别抢去打开照片 */
  if ((key === " " || key === "Enter") && isActivationControl(target)) return;

  if (!$("#viewer").hidden) {
    if ($("#viewer").classList.contains("is-closing")) return;
    handleViewerKey(e, target);
    return;
  }

  if (key === "?") {
    e.preventDefault();
    openShortcuts();
    return;
  }

  if (state.filmstrip && !state.select) {
    if (key === "Escape") {
      e.preventDefault();
      setFilmstripMode(false);
      return;
    }
    if (
      state.ratingMode &&
      !e.repeat &&
      !primary &&
      !e.altKey &&
      !e.shiftKey &&
      /^[0-5]$/.test(key) &&
      filmstripCurrentItem()?.kind === "photo"
    ) {
      e.preventDefault();
      void saveFilmstripRating(Number(key), { pop: false });
      return;
    }
    if (key === "Home" || key === "End") {
      e.preventDefault();
      if (key === "Home") setFilmstripIndex(0);
      else setFilmstripIndex(state.items.length - 1);
      return;
    }
    if (
      key === "ArrowUp" ||
      key === "ArrowDown" ||
      key === "w" ||
      key === "W" ||
      key === "s" ||
      key === "S"
    ) {
      e.preventDefault();
      if (!e.repeat) {
        rotateFilmstripMedia(
          key === "ArrowUp" || key === "w" || key === "W" ? 90 : -90,
        );
      }
      return;
    }
    if (key === "ArrowLeft" || key === "ArrowRight") {
      e.preventDefault();
      stepFilmstrip(key === "ArrowLeft" ? -1 : 1);
      return;
    }
  }

  /* Esc 从最里面一层往外退：多选 → 编辑 → 逐档放大至标准 → 相簿层级内返回。
     任何会落到「所有相簿」的返回都不执行；返回按钮仍照常工作。 */
  if (key === "Escape") {
    if (state.select) {
      e.preventDefault();
      exitSelection();
    } else if (state.edit) {
      e.preventDefault();
      setEditMode(false);
    } else if (e.repeat) {
      e.preventDefault();
    } else if (
      !primary && !e.altKey && !e.shiftKey &&
      canZoomGallery() && $("#content")?.querySelector(".photo-grid") &&
      (galleryZoomTarget < GALLERY_STANDARD_ZOOM ||
        state.photoZoom < GALLERY_STANDARD_ZOOM || galleryZoomBusy)
    ) {
      e.preventDefault();
      if (galleryWheelPreviewActive) {
        clearGalleryWheelZoomPreview();
        galleryZoomTarget = state.photoZoom;
      }
      if (galleryZoomTarget >= GALLERY_STANDARD_ZOOM) return;
      const content = $("#content");
      const tile = target.closest?.("#content .photo-grid .tile[data-index]") || tileUnderPointer();
      cancelAlbumWheelScroll();
      requestGalleryZoom(1, galleryZoomFocusFromTile(tile) || {
        x: content.clientWidth / 2,
        y: content.clientHeight / 2,
      });
    } else if (
      !state.photoWall &&
      (state.activeId === "library" ||
        (state.activeId === "photoWall" &&
          !state.photoWallAlbumId &&
          !state.masonryWallAlbumId &&
          !state.filmrollWallAlbumId &&
          !state.mosaicWallAlbumId))
    ) {
      e.preventDefault();
    } else if (state.activeId !== "all") {
      e.preventDefault();
      if (!escapeWouldReturnToAllAlbums()) goBack();
    }
    return;
  }

  if (primary && !e.altKey) {
    if (key.toLowerCase() !== "a") return;
    if (!hasGridItems()) return;
    e.preventDefault();

    if (e.shiftKey) return;
    enterSelection({ selectAll: true });
    return;
  }

  if (primary || e.altKey) return;

  const targetTrashAlbum =
    target instanceof Element
      ? target.closest(".trash-album-card[data-trash-album]")
      : null;
  if (targetTrashAlbum && state.select && (key === " " || key === "Enter")) {
    e.preventDefault();
    toggleTrashAlbumSelected(
      Number(targetTrashAlbum.dataset.trashAlbum),
      targetTrashAlbum,
    );
    return;
  }
  if (key === "Home" || key === "End") {
    if (!state.items.length) return;
    e.preventDefault();
    state.cursor = key === "Home" ? 0 : state.items.length - 1;
    tileAt(state.cursor).scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
    scheduleVirtualPhotoGridWindow();
    syncGalleryTabStops();
    return;
  }

  if (key === " " || key === "Enter") {
    const focusedTile =
      target instanceof Element
        ? target.closest("#content .photo-grid .tile[data-index]")
        : null;
    const galleryTile = focusedTile || tileUnderPointer();
    if (galleryTile && canZoomGallery() && galleryGridActionLocked()) {
      e.preventDefault();
      if (state.photoZoom < GALLERY_STANDARD_ZOOM) {
        requestGalleryZoom(1, galleryZoomFocusFromTile(galleryTile));
      }
      return;
    }
  }

  /* 鼠标所在的照片或视频按空格打开同一个查看器；选择模式中空格仍只负责勾选。 */
  if (key === " " && !state.select && !e.repeat) {
    const hoveredTile = tileUnderPointer();
    if (hoveredTile) {
      e.preventDefault();
      openGalleryViewer(Number(hoveredTile.dataset.index));
      return;
    }
  }

  if (key === " " || key === "Enter") {
    if (!state.select || !state.items.length) {
      if (!state.select) e.preventDefault();
      return;
    }
    e.preventDefault();
    if (state.cursor < 0 || state.cursor >= state.items.length) {
      state.cursor = 0;
    }
    setTileSelected(state.cursor, !state.selected.has(state.cursor));
    syncSelbar();
    return;
  }

  if (key === "Delete") {
    if (
      !state.select ||
      (state.selected.size === 0 && state.selectedTrashAlbums.size === 0)
    )
      return;
    e.preventDefault();
    if (state.activeId === "trash") deleteTrashSelected();
    else trashSelected();
    return;
  }

  if (key === "s" || key === "S") {
    if (state.select || !hasGridItems()) return;
    e.preventDefault();
    enterSelection();
    return;
  }

  if (key === "r" || key === "R") {
    e.preventDefault();
    if (!e.repeat) cyclePhotoStyle({ animate: true });
    return;
  }

  if ((key === "t" || key === "T") && !e.repeat) {
    e.preventDefault();
    cycleAlbumTimeSortShortcut();
    return;
  }

  const photoWallKind = photoWallKindForShortcutKey(key);
  if (!e.repeat && !e.shiftKey && photoWallKind) {
    if (launchCurrentCollectionPhotoWall(photoWallKind)) {
      e.preventDefault();
    }
    return;
  }
});

/* ------------------------------ 启动 ------------------------------ */

localStorage.removeItem("album-sidebar-collapsed");
/* 清掉旧版本留下的长期相簿记录，避免升级后仍跨软件启动恢复。 */
localStorage.removeItem(ACTIVE_VIEW_KEY);

/* 每次启动按设置里的“默认打开”恢复视图；默认打开「图库」。
   没有根目录时必须停留在「图库」展示导入提示；相簿被删掉或读取失败时
   才退回「所有相簿」。 */
