let viewerIndex = -1;
let viewerOpenedItemId = null;
let viewerFilmstripMode = "default"; /* default / group / hidden */
let viewerMapRestoreItems = null;
let hoverPinRelease = null;
const VIEWER_MIN_ZOOM = 0.25;
const VIEWER_MAX_ZOOM = 5;
const VIEWER_REDUCED_CLOSE_MS = 80;
let viewerZoom = 1;
let viewerRotation = 0;
let viewerPanX = 0;
let viewerPanY = 0;
let viewerStageSize = null;
let viewerResizeFrom = null;
let viewerResizeFrame = 0;
let viewerDrag = null;
let viewerDragged = false;
let viewerMorphClone = null;
let photoWallCropSession = false;
let photoWallCropEntry = "viewer";
let photoWallCropConfirmed = false;
let photoWallCropDrag = null;
let photoWallCropFrameState = { x: 0.5, y: 0.5, size: 1 };
let photoWallCropOriginalState = { x: 0.5, y: 0.5, size: 1 };
let photoWallCropImageRect = null;
let photoWallCropPositionFrame = 0;
let photoWallCropConfirmAnim = null;
let viewerVideoTimers = [];
let viewerLiveButtonFrame = 0;
let viewerLivePlaceTimer = 0;
let viewerLiveRevealTimer = 0;
let viewerLivePlayRequest = 0;
let viewerLiveSource = null;
let viewerLiveHoverTimer = 0;
let viewerLiveLeaveTimer = 0;
let viewerLiveAutoplayTimer = 0;
let videoControlsVideo = null;
let videoControlsFrame = 0;
let videoControlsFollowFrame = 0;
let videoControlsHideTimer = 0;
let videoCursorIdleTimer = 0;
let videoControlsHeld = false;
let videoClickToggleTimer = 0;
let videoPointerLast = null;
let videoCursorActivated = false;
const videoPosterPrefetch = new Set();
let viewerDateOpen = false;
let viewerDateAnim = null;
let viewerDateDrag = null;
let viewerInfoOpen = false;
let viewerInfoAnim = null;
let viewerInfoDrag = null;

function updateViewerInfoPopover(item = state.items[viewerIndex]) {
  if (!item) return;
  const isVideo = item.kind === "video";
  const dot = item.name.lastIndexOf(".");
  const extension =
    dot > 0
      ? item.name.slice(dot + 1).toUpperCase()
      : String(item.kind || "文件").toUpperCase();
  const rawCodec = String(item.codec || "").trim();
  const codec = /^avc1?$|^h264$/i.test(rawCodec)
    ? "H.264"
    : /^hvc1$|^hev1$|^hevc$/i.test(rawCodec)
      ? "HEVC"
      : rawCodec;
  const baseFormat =
    isVideo && codec && !/^\d+$/.test(codec) ? codec : extension;
  const format = baseFormat;
  const hasSize = item.width > 0 && item.height > 0;
  const megapixels = hasSize
    ? `${((item.width * item.height) / 1e6).toFixed(1).replace(/\.0$/, "")} MP`
    : "- MP";
  const dimensions = hasSize ? `${item.width} × ${item.height}` : "-";
  const size = formatSize(item.size) || "-";
  const maxEdge = hasSize ? Math.max(item.width, item.height) : 0;
  const videoResolution =
    maxEdge >= 2160
      ? "4K"
      : maxEdge >= 1440
        ? "1440p"
        : maxEdge >= 1080
          ? "1080p"
          : "-";
  const duration = Number(item.duration);
  const durationText =
    Number.isFinite(duration) && duration > 0
      ? `${String(Math.floor(duration / 60)).padStart(2, "0")}:` +
        `${String(Math.floor(duration % 60)).padStart(2, "0")}`
      : "";
  const optical = [
    item.focal ? `${Math.round(item.focal)} mm` : "",
    item.f_number ? `f/${item.f_number}` : "",
  ]
    .filter(Boolean)
    .join(" ");
  const lensText = item.lens || "无镜头信息";
  const specs = isVideo
    ? [
        Number(item.fps) > 0
          ? `${Number(item.fps)
              .toFixed(2)
              .replace(/\.?0+$/, "")} FPS`
          : "",
        durationText,
      ]
    : [
        item.iso ? `ISO ${item.iso}` : "",
        item.focal ? `${Math.round(item.focal)} mm` : "",
        item.f_number ? `f/${item.f_number}` : "",
        item.exposure ? `1/${Math.round(1 / item.exposure)} s` : "",
      ].filter(Boolean);
  $("#viewerInfoDate").textContent = formatInfoDate(itemTime(item));
  $("#viewerInfoName").textContent = fileNameStem(item.name) || "未命名项目";
  const diskPath = String(item.path || "").trim();
  const pathNode = $("#viewerInfoPath");
  pathNode.textContent = diskPath || "磁盘路径不可用";
  pathNode.dataset.itemId = diskPath ? String(item.id) : "";
  pathNode.disabled = !diskPath;
  pathNode.setAttribute(
    "aria-label",
    diskPath
      ? `在文件资源管理器中显示 ${item.name || "项目"}`
      : "磁盘路径不可用",
  );
  pathNode.classList.toggle("is-empty", !diskPath);
  $("#viewerInfoCamera").textContent =
    cameraDisplayName(item.camera) || "无相机信息";
  $("#viewerInfoLens").textContent = optical
    ? `${lensText} — ${optical}`
    : lensText;
  $("#viewerInfoFormat").textContent = format;
  const liveIcon = $("#viewerInfoLiveIcon");
  liveIcon.hidden = !isLivePhoto(item);
  const liveMotion = $("#viewerPhoto .viewer-live-video");
  liveIcon.classList.toggle(
    "is-breathing",
    isLivePhoto(item) &&
      !!liveMotion &&
      !liveMotion.paused &&
      !liveMotion.ended,
  );
  liveIcon.innerHTML = liveIcon.hidden ? "" : livePhotoGlyphHTML();
  $("#viewerInfoVideoIcon").hidden = !isVideo;
  const summary = (
    isVideo
      ? [videoResolution, dimensions, size]
      : [megapixels, dimensions, size]
  ).filter((value) => value && value !== "-");
  const summaryNode = $("#viewerInfoSummary");
  summaryNode.textContent = summary.join(" · ");
  summaryNode.hidden = summary.length === 0;
  const specsNode = $("#viewerInfoSpecs");
  specsNode.classList.toggle("is-video", isVideo);
  specsNode.hidden = specs.length === 0;
  specsNode.style.setProperty(
    "--viewer-spec-count",
    String(Math.max(1, specs.length)),
  );
  specsNode.innerHTML = specs
    .map((value) => `<span class="viewer-info-spec">${esc(value)}</span>`)
    .join("");
  const hasLocation =
    item.gps_lat != null &&
    item.gps_lon != null &&
    Number.isFinite(Number(item.gps_lat)) &&
    Number.isFinite(Number(item.gps_lon));
  renderViewerInfoMap(item);
  const locationButton = $("#viewerInfoLocation");
  const locationName = String(item.location_name || "").trim();
  locationButton.hidden = false;
  locationButton.textContent = uiLanguageIsEnglish()
    ? locationName
      ? `Location: ${locationName}`
      : hasLocation
        ? "Adjust Location…"
        : "Add Location…"
    : locationName
      ? `位置：${locationName}`
      : hasLocation
        ? "调整位置…"
        : "添加位置…";
  locationButton.setAttribute(
    "aria-description",
    item.locationNameOverride != null ||
      item.gpsLatOverride != null ||
      item.gpsLonOverride != null
      ? "该位置仅保存在“照片”中，磁盘原文件未被修改"
      : "位置来自磁盘 EXIF；点击可调整",
  );
}

function renderViewerInfoMap(item) {
  const holder = $("#viewerInfoMap");
  if (!holder) return;
  const location = contextMapLocation(item);
  const key = contextMapPreviewKey(item);
  const previousKey = holder.dataset.viewerMapPreviewKey || "";
  holder.dataset.viewerMapItemId = location ? String(item.id) : "";
  holder.dataset.viewerMapPreviewKey = key;
  holder.classList.toggle("has-map", Boolean(location));
  holder.hidden = !location;
  if (!location) {
    holder.replaceChildren();
    return;
  }

  let image = holder.querySelector(".context-info-map-image");
  if (!image) {
    image = document.createElement("img");
    image.className = "context-info-map-image";
    image.alt = "";
    image.draggable = false;
    holder.prepend(image);
  }
  if (!holder.querySelector(".context-info-map-pin")) {
    const pin = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    pin.classList.add("context-info-map-pin");
    pin.setAttribute("viewBox", "0 0 26 36");
    pin.setAttribute("aria-hidden", "true");
    pin.innerHTML = window.AlbumMapPinIcon.innerHTML("context-info-map-pin");
    holder.append(pin);
  }

  if (previousKey === key && image.getAttribute("src")) return;
  const reveal = (src) => {
    if (!src || holder.dataset.viewerMapPreviewKey !== key) return;
    if (!image.getAttribute("src")) {
      image.src = src;
      image.classList.add("is-ready");
      return;
    }
    const next = new Image();
    next.decoding = "async";
    const apply = () => {
      if (holder.dataset.viewerMapPreviewKey !== key) return;
      image.src = src;
      image.classList.add("is-ready");
    };
    next.onload = apply;
    next.src = src;
  };
  const cached = contextMapPreviewCache.get(key);
  if (cached) {
    reveal(cached);
    return;
  }
  void enqueueContextMapPreview(item, { priority: true }).then(reveal);
}

function itemForInfoRefresh(itemId) {
  const id = Number(itemId);
  if (!Number.isInteger(id)) return null;
  return [
    ...state.items,
    ...state.albumItemsRaw,
    ...state.albumItems,
    ...state.locationItemsRaw,
  ].find((item) => Number(item?.id) === id);
}

function contextInfoMapPinNode() {
  const pin = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  pin.classList.add("context-info-map-pin");
  pin.setAttribute("viewBox", "0 0 26 36");
  pin.setAttribute("aria-hidden", "true");
  pin.innerHTML = window.AlbumMapPinIcon.innerHTML("context-info-map-pin");
  return pin;
}

function createContextInfoMapFooter(item, lat, lon) {
  const footer = document.createElement("div");
  footer.className = "context-info-map-footer";
  footer.dataset.contextLocationAdjust = "";
  footer.setAttribute("aria-label", "调整项目位置");
  const label = document.createElement("span");
  label.className = "context-info-map-label";
  label.textContent =
    String(item.location_name || "").trim() ||
    metadataMapCoordinateText(lat, lon);
  const chevron = document.createElementNS("http://www.w3.org/2000/svg", "svg");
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
  return footer;
}

/* 地图换了坐标时先让旧画面留在原位，等新预览可绘制后再替换，
   避免信息卡中间先空出一块再重新出现。 */
function syncContextInfoMap(item, holder) {
  if (!holder) return;
  const location = contextMapLocation(item);
  holder.hidden = false;
  holder.classList.toggle("has-map", Boolean(location));
  holder.classList.toggle("has-context-location-add", !location);
  if (!location) {
    delete holder.dataset.contextMapItemId;
    delete holder.dataset.contextMapPreviewKey;
    if (!holder.querySelector(".context-info-location-add")) {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "context-info-location-add";
      add.dataset.contextLocationAdd = "";
      add.textContent = uiLanguageIsEnglish() ? "Add Location…" : "添加位置…";
      holder.replaceChildren(add);
    }
    return;
  }

  const key = contextMapPreviewKey(item);
  const keyChanged = holder.dataset.contextMapPreviewKey !== key;
  holder.dataset.contextMapItemId = String(item.id);
  holder.dataset.contextMapPreviewKey = key;
  let image = holder.querySelector(".context-info-map-image");
  let footer = holder.querySelector(".context-info-map-footer");
  if (!image || !footer || holder.querySelector(".context-info-location-add")) {
    image = document.createElement("img");
    image.className = "context-info-map-image";
    image.alt = "";
    image.draggable = false;
    footer = createContextInfoMapFooter(
      item,
      Number(item.gps_lat),
      Number(item.gps_lon),
    );
    holder.replaceChildren(image, contextInfoMapPinNode(), footer);
  } else {
    footer.querySelector(".context-info-map-label").textContent =
      String(item.location_name || "").trim() ||
      metadataMapCoordinateText(Number(item.gps_lat), Number(item.gps_lon));
  }

  if (!keyChanged && image.getAttribute("src")) {
    image.classList.add("is-ready");
    return;
  }
  const reveal = (src) => {
    if (!src || holder.dataset.contextMapPreviewKey !== key) return;
    const next = new Image();
    next.decoding = "async";
    const apply = () => {
      if (holder.dataset.contextMapPreviewKey !== key) return;
      image.src = src;
      image.classList.add("is-ready");
    };
    next.onload = apply;
    next.src = src;
  };
  const cached = contextMapPreviewCache.get(key);
  if (cached) {
    reveal(cached);
    return;
  }
  void enqueueContextMapPreview(item, { priority: true }).then(reveal);
}

function syncContextItemInfo(item) {
  const menu = $("#contextMenu");
  const view = menu?.querySelector(".context-detail-view");
  if (!contextMenuOpen || !view || !menu.classList.contains("is-item-detail")) {
    return false;
  }
  updateViewerInfoPopover(item);
  const copyText = (selector, source) => {
    const target = view.querySelector(selector);
    if (!target || !source) return;
    if (target.textContent !== source.textContent) {
      target.textContent = source.textContent;
    }
  };
  copyText(".viewer-info-date", $("#viewerInfoDate"));
  copyText(".viewer-info-file-name", $("#viewerInfoName"));
  copyText(".viewer-info-device-head strong", $("#viewerInfoCamera"));
  copyText(".viewer-info-format", $("#viewerInfoFormat"));
  copyText(".viewer-info-lens", $("#viewerInfoLens"));
  copyText(".viewer-info-summary", $("#viewerInfoSummary"));

  const sourcePath = $("#viewerInfoPath");
  const targetPath = view.querySelector(".viewer-info-path");
  if (targetPath && sourcePath) {
    targetPath.textContent = sourcePath.textContent;
    targetPath.dataset.itemId = sourcePath.dataset.itemId || "";
    targetPath.disabled = sourcePath.disabled;
    targetPath.className = sourcePath.className;
    targetPath.setAttribute(
      "aria-label",
      sourcePath.getAttribute("aria-label") || "",
    );
  }

  const sourceSpecs = $("#viewerInfoSpecs");
  const targetSpecs = view.querySelector(".viewer-info-specs");
  if (targetSpecs && sourceSpecs) {
    targetSpecs.className = sourceSpecs.className;
    targetSpecs.innerHTML = sourceSpecs.innerHTML;
  }

  const sourceLive = $("#viewerInfoLiveIcon");
  const targetLive = view.querySelector(".viewer-info-live-icon");
  if (targetLive && sourceLive) {
    targetLive.hidden = sourceLive.hidden;
    targetLive.className = sourceLive.className;
    targetLive.innerHTML = sourceLive.innerHTML;
  }
  const sourceVideo = $("#viewerInfoVideoIcon");
  const targetVideo = view.querySelector(".viewer-info-video-icon");
  if (targetVideo && sourceVideo) targetVideo.hidden = sourceVideo.hidden;

  syncContextInfoMap(item, view.querySelector(".viewer-info-map"));
  clampContextDetailPosition();
  return true;
}

function refreshOpenItemInfo(itemId) {
  const item = itemForInfoRefresh(itemId);
  if (!item) return;

  const shown = state.items[viewerIndex];
  if (shown && Number(shown.id) === Number(item.id)) {
    $("#viewerInfo").innerHTML = infoHTML(item);
    updateViewerInfoPopover(item);
  }

  const menu = $("#contextMenu");
  if (
    contextMenuOpen &&
    menu.classList.contains("is-item-detail") &&
    Number(state.items[contextItemIndex]?.id) === Number(item.id)
  ) {
    syncContextItemInfo(item);
  }
}

function closeViewerInfo({ immediate = false } = {}) {
  if (!viewerInfoOpen) return;
  viewerInfoOpen = false;
  syncViewerEditVisibility();
  const popup = $("#viewerInfoPopover");
  const startFrame = captureVisualFrame(popup);
  popup
    .getAnimations({ subtree: true })
    .forEach((animation) => animation.cancel());
  viewerInfoAnim = null;
  if (immediate) {
    popup.hidden = true;
    popup.classList.remove("is-closing", "is-dragging");
    scheduleVideoCursorIdleHide();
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
      duration: reducedMotion ? DIALOG_REDUCED_MS : 150,
      easing: UI_EASE_OUT,
    },
  );
  viewerInfoAnim = anim;
  anim.onfinish = () => {
    if (viewerInfoOpen || viewerInfoAnim !== anim) return;
    popup.hidden = true;
    popup.classList.remove("is-closing", "is-dragging");
    viewerInfoAnim = null;
    scheduleVideoCursorIdleHide();
  };
}

function openViewerInfo() {
  const item = state.items[viewerIndex];
  if (
    !item ||
    $("#viewer").hidden ||
    $("#viewer").classList.contains("is-closing")
  )
    return;
  closeViewerDate({ immediate: true });
  closeViewerInfo({ immediate: true });
  setViewerInfo(false);
  const popup = $("#viewerInfoPopover");
  popup.style.left = "";
  popup.style.top = "";
  popup.style.right = "";
  updateViewerInfoPopover(item);
  popup.hidden = false;
  viewerInfoOpen = true;
  syncViewerEditVisibility();
  clearVideoCursorIdleTimer();
  $("#viewer").classList.remove("video-cursor-hidden");
  popup.classList.remove("is-closing");
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  viewerInfoAnim = popup.animate(
    reducedMotion
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [
          { opacity: 0, transform: "scale(0.96) translateY(-3px)" },
          { opacity: 1, transform: "scale(1) translateY(0)" },
        ],
    { duration: reducedMotion ? 120 : 200, easing: UI_EASE_OUT },
  );
  popup.focus({ preventScroll: true });
}

function closeViewerDate({ immediate = false } = {}) {
  if (!viewerDateOpen) return;
  viewerDateOpen = false;
  syncViewerEditVisibility();
  const popup = $("#viewerDatePopover");
  const startFrame = captureVisualFrame(popup);
  popup
    .getAnimations({ subtree: true })
    .forEach((animation) => animation.cancel());
  viewerDateAnim = null;
  if (immediate) {
    popup.hidden = true;
    popup.innerHTML = "";
    popup.classList.remove("menu-date-editor", "is-closing");
    scheduleVideoCursorIdleHide();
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
  viewerDateAnim = anim;
  anim.onfinish = () => {
    if (viewerDateOpen || viewerDateAnim !== anim) return;
    popup.hidden = true;
    popup.innerHTML = "";
    popup.classList.remove("menu-date-editor", "is-closing");
    viewerDateAnim = null;
    scheduleVideoCursorIdleHide();
  };
}

function openViewerDate({ anchorRect = null } = {}) {
  const item = state.items[viewerIndex];
  if (
    !item ||
    $("#viewer").hidden ||
    $("#viewer").classList.contains("is-closing")
  )
    return;
  closeViewerDate({ immediate: true });
  const previousPopup = $("#viewerDatePopover");
  const popup = previousPopup.cloneNode(false);
  previousPopup.replaceWith(popup);
  popup.style.left = "";
  popup.style.top = "";
  popup.style.right = "";
  popup.classList.add("menu-date-editor");
  popup.innerHTML = menuDateEditorHTML(itemTime(item), { showHint: false });
  popup.hidden = false;
  if (anchorRect) {
    const viewerRect = $("#viewer").getBoundingClientRect();
    popup.style.right = "auto";
    popup.style.left = "0px";
    popup.style.top = "0px";
    const popupRect = popup.getBoundingClientRect();
    const inset = 14;
    const infoPopup = $("#viewerInfoPopover");
    const infoRect = !infoPopup.hidden
      ? infoPopup.getBoundingClientRect()
      : null;
    let left = infoRect
      ? infoRect.left - viewerRect.left + (infoRect.width - popupRect.width) / 2
      : anchorRect.right - viewerRect.left - popupRect.width;
    let top = infoRect
      ? infoRect.top - viewerRect.top
      : anchorRect.bottom - viewerRect.top + 10;
    if (top + popupRect.height > viewerRect.height - inset) {
      top = anchorRect.top - viewerRect.top - popupRect.height - 10;
    }
    left = Math.min(
      Math.max(inset, left),
      Math.max(inset, viewerRect.width - popupRect.width - inset),
    );
    top = Math.min(
      Math.max(inset, top),
      Math.max(inset, viewerRect.height - popupRect.height - inset),
    );
    popup.style.left = `${left}px`;
    popup.style.top = `${top}px`;
    popup.style.transformOrigin =
      `${anchorRect.left + anchorRect.width / 2 - viewerRect.left - left}px ` +
      `${anchorRect.top + anchorRect.height / 2 - viewerRect.top - top}px`;
  } else {
    popup.style.transformOrigin = "100% 0";
  }
  viewerDateOpen = true;
  syncViewerEditVisibility();
  clearVideoCursorIdleTimer();
  $("#viewer").classList.remove("video-cursor-hidden");
  bindDateEditorControls(popup, {
    items: [item],
    save: async (ms, items) => {
      const ok = await saveViewerItemDate(ms, items[0]);
      if (ok) closeViewerDate();
      return ok;
    },
    onClose: () => closeViewerDate(),
    onDismiss: () => closeViewerDate(),
    showSavingStatus: false,
  });
  bindViewerDateDrag();
  popup.classList.remove("is-closing");
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  viewerDateAnim = popup.animate(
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

function clampViewerDatePosition() {
  const popup = $("#viewerDatePopover");
  if (!viewerDateOpen || !popup.style.left) return;
  const viewer = $("#viewer");
  const inset = 14;
  const maxLeft = Math.max(
    inset,
    viewer.clientWidth - popup.offsetWidth - inset,
  );
  const maxTop = Math.max(
    inset,
    viewer.clientHeight - popup.offsetHeight - inset,
  );
  popup.style.left = `${Math.min(Math.max(inset, parseFloat(popup.style.left) || inset), maxLeft)}px`;
  popup.style.top = `${Math.min(Math.max(inset, parseFloat(popup.style.top) || inset), maxTop)}px`;
  popup.style.right = "auto";
}

function endViewerDateDrag(event) {
  const drag = viewerDateDrag;
  if (!drag || (event.pointerId != null && event.pointerId !== drag.pointerId))
    return;
  viewerDateDrag = null;
  $("#viewerDatePopover").classList.remove("is-dragging");
  try {
    drag.handle.releasePointerCapture(drag.pointerId);
  } catch {}
  clampViewerDatePosition();
}

function bindViewerDateDrag() {
  const popup = $("#viewerDatePopover");
  popup.addEventListener("pointerdown", (event) => {
    const handle = event.target.closest?.(".menu-date-head");
    if (
      !handle ||
      event.button !== 0 ||
      event.isPrimary === false ||
      event.target.closest("button, input, textarea, select, .menu-date-year")
    )
      return;
    const viewer = $("#viewer");
    const viewerRect = viewer.getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();
    viewerDateDrag = {
      pointerId: event.pointerId,
      handle,
      startX: event.clientX,
      startY: event.clientY,
      left: popupRect.left - viewerRect.left,
      top: popupRect.top - viewerRect.top,
    };
    popup.style.left = `${viewerDateDrag.left}px`;
    popup.style.top = `${viewerDateDrag.top}px`;
    popup.style.right = "auto";
    popup.classList.add("is-dragging");
    try {
      handle.setPointerCapture(event.pointerId);
    } catch {}
    event.preventDefault();
    event.stopPropagation();
  });
  popup.addEventListener("pointermove", (event) => {
    const drag = viewerDateDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const left = drag.left + event.clientX - drag.startX;
    const top = drag.top + event.clientY - drag.startY;
    popup.style.left = `${left}px`;
    popup.style.top = `${top}px`;
    clampViewerDatePosition();
    event.preventDefault();
  });
  popup.addEventListener("pointerup", endViewerDateDrag);
  popup.addEventListener("pointercancel", endViewerDateDrag);
  popup.addEventListener("lostpointercapture", endViewerDateDrag, true);
}

function clampViewerInfoPosition() {
  const popup = $("#viewerInfoPopover");
  if (!viewerInfoOpen || !popup.style.left) return;
  const viewer = $("#viewer");
  const inset = 14;
  const maxLeft = Math.max(
    inset,
    viewer.clientWidth - popup.offsetWidth - inset,
  );
  const maxTop = Math.max(
    inset,
    viewer.clientHeight - popup.offsetHeight - inset,
  );
  popup.style.left = `${Math.min(Math.max(inset, parseFloat(popup.style.left) || inset), maxLeft)}px`;
  popup.style.top = `${Math.min(Math.max(inset, parseFloat(popup.style.top) || inset), maxTop)}px`;
  popup.style.right = "auto";
}

function endViewerInfoDrag(event) {
  const drag = viewerInfoDrag;
  if (!drag || (event.pointerId != null && event.pointerId !== drag.pointerId))
    return;
  viewerInfoDrag = null;
  $("#viewerInfoPopover").classList.remove("is-dragging");
  try {
    drag.handle.releasePointerCapture(drag.pointerId);
  } catch {}
  clampViewerInfoPosition();
  /* 拖拽结束的位置才是松手位置：仍压着信息卡就不显示视频控件，
     落到卡片外的视频画面里才立即恢复。 */
  if (event.type === "pointerup") {
    updateVideoControlsForPointer(event.clientX, event.clientY);
  }
}

function bindViewerInfoDrag() {
  const popup = $("#viewerInfoPopover");
  popup.addEventListener("pointerdown", (event) => {
    const handle = event.target.closest?.(".viewer-info-head");
    if (
      !handle ||
      event.button !== 0 ||
      event.isPrimary === false ||
      event.target.closest("button, input, textarea, select")
    )
      return;
    const viewer = $("#viewer");
    const viewerRect = viewer.getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();
    viewerInfoDrag = {
      pointerId: event.pointerId,
      handle,
      startX: event.clientX,
      startY: event.clientY,
      left: popupRect.left - viewerRect.left,
      top: popupRect.top - viewerRect.top,
    };
    popup.style.left = `${viewerInfoDrag.left}px`;
    popup.style.top = `${viewerInfoDrag.top}px`;
    popup.style.right = "auto";
    popup.classList.add("is-dragging");
    if (videoControlsVideo) hideVideoControls();
    try {
      handle.setPointerCapture(event.pointerId);
    } catch {}
    event.preventDefault();
    event.stopPropagation();
  });
  popup.addEventListener("pointermove", (event) => {
    const drag = viewerInfoDrag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    popup.style.left = `${drag.left + event.clientX - drag.startX}px`;
    popup.style.top = `${drag.top + event.clientY - drag.startY}px`;
    clampViewerInfoPosition();
    event.preventDefault();
  });
  popup.addEventListener("pointerup", endViewerInfoDrag);
  popup.addEventListener("pointercancel", endViewerInfoDrag);
  popup.addEventListener("lostpointercapture", endViewerInfoDrag, true);
}

bindViewerInfoDrag();

$("#viewerInfoAdjust").addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  const anchorRect = event.currentTarget.getBoundingClientRect();
  openViewerDate({ anchorRect });
});
$("#viewerInfoLocation").addEventListener("click", async (event) => {
  event.preventDefault();
  event.stopPropagation();
  const item = state.items[viewerIndex];
  if (!item) return;
  await askMetadataLocation([item]);
});
const VIDEO_SINGLE_CLICK_DELAY = 200;
const VIEWER_ENTER_MS = 360;
const VIEWER_RETURN_MS = 300;
/* 等封面飞入结束再接入视频源。解码器如果和第一帧飞行动画同时初始化，
   会在点击后 0.1 秒左右抢一次合成，表现为打开瞬间掉一帧。 */
const VIDEO_SOURCE_DELAY = VIEWER_ENTER_MS;
const VIDEO_CONTROLS_IDLE_MS = 2000;
let viewerCloseClone = null;
let viewerCloseTimer = null;
let lastPointerX = 0;
let lastPointerY = 0;

function rememberViewerPointer(e) {
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
}
document.addEventListener("pointermove", rememberViewerPointer, {
  passive: true,
});
document.addEventListener("pointerdown", rememberViewerPointer, {
  passive: true,
});

/* RAW 由接口判定是否带内嵌预览；其余动画/多帧格式在服务端检查后隐藏入口。
   这里只排除无需发请求的 GIF。 */
const NON_EDITABLE_PHOTO_EXT = new Set([".gif"]);
const extensionOfPath = (value) => {
  const match = /(?:^|[\\/])([^\\/]+)$/.exec(String(value || ""));
  const name = match ? match[1] : String(value || "");
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
};
let viewerEditEligible = false;
let viewerEditCheckToken = 0;
let photoEditorOpen = false;
const viewerEditRecipes = new Map();

function viewerEditMaybeAvailable(item) {
  if (!item) return false;
  if (item.kind === "video") return true;
  if (item.kind !== "photo") return false;
  return !NON_EDITABLE_PHOTO_EXT.has(
    String(item.ext || extensionOfPath(item.path)).toLowerCase(),
  );
}

function syncViewerEditVisibility() {
  const zone = $("#viewerEditZone");
  const button = $("#viewerEditButton");
  if (!zone || !button) return;
  button.hidden = !showViewerCropButton || !viewerEditEligible;
  const hasTools = !button.hidden || state.items[viewerIndex]?.kind === "photo";
  const available = !$("#viewer").hidden && !photoEditorOpen &&
    !viewerInfoOpen && !viewerDateOpen;
  const spatialActive = $("#viewerStage").classList.contains("spatial-active");
  syncCornerButton($("#viewerExitZone"), $("#exitFullPhoto"),
    available && !$("#viewerExitZone").inert &&
      ((sharpModeEnabled && fullWindowPhotos) || spatialActive) &&
      state.items[viewerIndex]?.kind === "photo", spatialActive);
  button.setAttribute("aria-label",
    state.items[viewerIndex]?.kind === "video" ? "裁剪视频" : "裁剪照片");
  syncCornerButton(zone, button, available && hasTools);
}

function syncCornerButton(zone, button, available, persistent = false) {
  zone.classList.toggle("is-persistent", persistent && available);
  const visible = available && (persistent || button.matches(":focus-visible") || pointerNearCorner(zone));
  zone.classList.toggle("is-visible", visible);
  button.tabIndex = visible ? 0 : -1;
  button.setAttribute("aria-hidden", String(!visible));
}

function pointerNearCorner(zone) {
  const rect = zone.getBoundingClientRect();
  if (zone.id === "viewerEditZone") return nearViewerTools(zone, rect);
  return lastPointerX >= rect.left - 12 &&
    lastPointerX <= rect.right + 12 &&
    lastPointerY >= rect.top - 12 &&
    lastPointerY <= rect.bottom + 12;
}

function nearViewerTools(zone, rect = zone.getBoundingClientRect()) {
  // Cover the toolbar before expansion. Keep it visible across small pointer reversals.
  const staying = zone.classList.contains("is-visible");
  const width = Math.max(rect.width + 12, Math.min(248, innerWidth * .45)) + (staying ? 32 : 0);
  const height = Math.max(rect.height + 12, Math.min(112, innerHeight * .25)) + (staying ? 20 : 0);
  return lastPointerX >= rect.right - width && lastPointerX <= rect.right + 12 &&
    lastPointerY >= rect.top - 12 && lastPointerY <= rect.top + height;
}

async function refreshViewerEditButton(item = state.items[viewerIndex]) {
  const token = ++viewerEditCheckToken;
  viewerEditEligible = viewerEditMaybeAvailable(item);
  syncViewerEditVisibility();
  if (!viewerEditEligible) return;
  try {
    const response = await fetch(`/api/edit/${item.id}`, { cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    if (
      token !== viewerEditCheckToken ||
      state.items[viewerIndex]?.id !== item.id
    )
      return;
    viewerEditEligible = response.ok && payload.editable === true;
    if (response.ok && payload.recipe) {
      viewerEditRecipes.set(Number(item.id), payload.recipe);
      item.editRecipe = payload.recipe;
      if (
        item.kind === "video" &&
        state.items[viewerIndex]?.id === item.id &&
        !photoEditorOpen
      ) {
        const video = $("#viewerStage > video");
        if (video) {
          fitViewerVideoToStage(video);
          if (videoControlsVideo && !$("#videoControls").hidden) {
            placeVideoControls(video);
          }
        }
      }
    }
    syncViewerEditVisibility();
  } catch {
    if (token === viewerEditCheckToken) {
      viewerEditEligible = false;
      syncViewerEditVisibility();
    }
  }
}

async function waitForViewerImageReady(image) {
  if (!image) return null;
  if (image.complete && !image.naturalWidth) {
    throw new Error("最终预览加载失败");
  }
  if (!image.complete) {
    await new Promise((resolve, reject) => {
      const finish = () => {
        image.removeEventListener("load", finish);
        image.removeEventListener("error", fail);
        resolve();
      };
      const fail = () => {
        image.removeEventListener("load", finish);
        image.removeEventListener("error", fail);
        reject(new Error("最终预览加载失败"));
      };
      image.addEventListener("load", finish, { once: true });
      image.addEventListener("error", fail, { once: true });
    });
  }
  await image.decode?.().catch(() => {});
  await new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(resolve)),
  );
  return image.isConnected && image.getBoundingClientRect().width > 0
    ? rectSnapshot(image.getBoundingClientRect())
    : null;
}

async function refreshViewerAfterEdit(
  item,
  { reload = true, recipe = null } = {},
) {
  if (!item) return;
  if (recipe) {
    viewerEditRecipes.set(Number(item.id), recipe);
    item.editRecipe = recipe;
  }
  for (const album of state.albums) {
    if (Array.isArray(album.coverIds) && album.coverIds.includes(item.id)) {
      if (!album.coverVersions || typeof album.coverVersions !== "object") {
        album.coverVersions = {};
      }
      album.coverVersions[item.id] = itemThumbVersion(item);
    }
  }
  for (const album of state.photoWallAlbums) {
    if (Number(album.coverItemId) === Number(item.id)) {
      album.coverEditRevision = Number(item.editRevision) || 0;
    }
  }
  const itemIndex = state.items.findIndex(
    (entry) => Number(entry.id) === Number(item.id),
  );
  const currentTile = itemIndex >= 0 ? tileAt(itemIndex) : null;
  const tileImage = currentTile?.querySelector("img");
  if (tileImage) tileImage.src = itemThumbUrl(item, 600, "inside");
  let viewerRect = null;
  if (state.items[viewerIndex]?.id === item.id) {
    const viewerVideo = $("#viewerStage > video");
    const viewerImage = $("#viewerPhoto > img");
    if (viewerVideo) {
      viewerRect = null;
    } else if (viewerImage) {
      viewerImage.src = viewItemUrl(item);
      viewerRect = await waitForViewerImageReady(viewerImage);
    }
  }
  const thumbPath = `/api/thumb/${item.id}`;
  const wallPath = `/api/photo-wall/thumb/${item.id}`;
  document.querySelectorAll("img[src]").forEach((img) => {
    let pathname = "";
    try {
      pathname = new URL(img.getAttribute("src"), location.href).pathname;
    } catch {}
    if (pathname === thumbPath) {
      const parsed = new URL(img.src, location.href);
      img.src = itemThumbUrl(
        item,
        Number(parsed.searchParams.get("size")) || 400,
        parsed.searchParams.get("fit") || "inside",
      );
    } else if (pathname === wallPath) {
      const parsed = new URL(img.src, location.href);
      img.src = photoWallThumbUrl(
        item,
        Number(parsed.searchParams.get("size")) || 600,
      );
    }
  });
  if (state.items[viewerIndex]?.id === item.id && reload && !photoEditorOpen) {
    showViewerItem({ autoplay: false });
  }
  rebaseRenderedContentViewAfterMetadataUpdate();
  refreshViewerEditButton(item);
  return viewerRect;
}

async function openPhotoEditor() {
  const item = state.items[viewerIndex];
  if (
    !item ||
    !viewerEditEligible ||
    photoEditorOpen ||
    !window.PhotoEditor?.open
  )
    return;
  const viewerImage = $("#viewerPhoto > img");
  const imageRect = viewerImage?.getBoundingClientRect();
  const viewerVideo = $("#viewerStage > video");
  const previewTime =
    viewerVideo && Number.isFinite(viewerVideo.currentTime)
      ? viewerVideo.currentTime
      : null;
  if (viewerVideo && !viewerVideo.paused) viewerVideo.pause();
  const stageRect = $("#viewerStage").getBoundingClientRect();
  const transition =
    viewerImage && imageRect?.width > 0 && imageRect?.height > 0
      ? {
          src: viewerImage.currentSrc || viewerImage.src,
          rect: {
            left: imageRect.left,
            top: imageRect.top,
            width: imageRect.width,
            height: imageRect.height,
          },
          clipRect: {
            left: stageRect.left,
            top: stageRect.top,
            right: stageRect.right,
            bottom: stageRect.bottom,
          },
        }
      : null;
  photoEditorOpen = true;
  stopLiveMotion();
  syncViewerEditVisibility();
  syncViewerFilmstrip();
  syncViewerRating();
  closeViewerInfo({ immediate: true });
  closeViewerDate({ immediate: true });
  try {
    await window.PhotoEditor.open(item, {
      transition,
      previewTime,
      onBeforeExit: () => {
        const surface = viewerZoomSurface();
        if (surface) surface.style.transition = "none";
        viewerRotation = 0;
        resetViewerZoom();
        scheduleViewerLiveButtonPosition();
        if (surface) {
          requestAnimationFrame(() =>
            surface.style.removeProperty("transition"),
          );
        }
      },
      onSaved: async ({ item: changedItem, recipe }) => {
        const rect = await refreshViewerAfterEdit(changedItem, {
          reload: false,
          recipe,
        });
        const stageRect = $("#viewerStage").getBoundingClientRect();
        return {
          rect,
          clipRect: {
            left: stageRect.left,
            top: stageRect.top,
            right: stageRect.right,
            bottom: stageRect.bottom,
          },
        };
      },
      onExit: ({ action, item: changedItem }) => {
        photoEditorOpen = false;
        syncViewerFilmstrip();
        syncViewerRating();
        scheduleViewerLiveButtonPosition();
        syncViewerEditVisibility();
        if (
          action === "done" &&
          changedItem.kind === "video" &&
          state.items[viewerIndex]?.id === changedItem.id
        ) {
          requestAnimationFrame(() => {
            if (!$("#viewer").hidden) showViewerItem({ autoplay: false });
          });
        }
      },
    });
  } catch (err) {
    photoEditorOpen = false;
    viewerEditEligible = false;
    syncViewerEditVisibility();
    syncViewerRating();
    toast(err?.message || "这个项目暂时不能编辑");
  }
}

$("#viewerEditButton")?.addEventListener("click", (event) => {
  event.preventDefault();
  event.stopPropagation();
  void openPhotoEditor();
});
$("#exitFullPhoto").addEventListener("focus", syncViewerEditVisibility);
$("#exitFullPhoto").addEventListener("blur", () => requestAnimationFrame(syncViewerEditVisibility));
$("#viewerEditButton")?.addEventListener("focus", syncViewerEditVisibility);
$("#viewerEditButton")?.addEventListener("blur", () => {
  requestAnimationFrame(syncViewerEditVisibility);
});
document.addEventListener(
  "pointermove",
  () => {
    if ($("#viewer").hidden) return;
    syncViewerEditVisibility();
  },
  { passive: true },
);
document.addEventListener(
  "pointerdown",
  () => {
    if ($("#viewer").hidden) return;
    syncViewerEditVisibility();
  },
  { passive: true },
);

function pointerOverTileRect(tile) {
  if (!tile?.isConnected) return false;
  const rect = tile.getBoundingClientRect();
  return (
    lastPointerX >= rect.left &&
    lastPointerX <= rect.right &&
    lastPointerY >= rect.top &&
    lastPointerY <= rect.bottom
  );
}

function finishViewerCloseHover(tile, itemId) {
  if (!tile?.isConnected || itemId == null) {
    clearPinnedHover();
    return;
  }
  if (pointerOverTileRect(tile)) pinTileHover(tile, itemId);
  else clearPinnedHover();
}

/* 退出查看器时鼠标往往还停在右下角的 ✕ 上，并不在照片上。
   先让刚才那张照片沿用悬停样式；鼠标一动就撤掉，
   之后仍由浏览器正常的 :hover 决定哪一张浮起来。 */
function clearPinnedHover() {
  state.hoverPinId = null;
  document.body.classList.remove("viewer-hover-pinned");
  document
    .querySelectorAll(".photo-grid .tile.is-hover-pinned")
    .forEach((tile) => {
      tile.classList.remove("is-hover-pinned");
    });
  if (hoverPinRelease) {
    document.removeEventListener("pointermove", hoverPinRelease, true);
    document.removeEventListener("pointerdown", hoverPinRelease, true);
    hoverPinRelease = null;
  }
}

/* 退出飞行（照片缩回自己格子）的实时状态，null 表示当前没有飞行层。
   声明放在这里，是为了让 clearViewerSourceTile 能在它前面就判断飞行中。 */
let viewerReturnFlight = null;

function clearViewerSourceTile() {
  /* 飞行途中原格子必须一直藏着，交给 syncViewerReturnSourceTile 逐帧维护。
     查看器 220ms 隐藏定时器也会调到这里，照单执行会闪出一帧「双图」。 */
  if (viewerReturnFlight) return;
  document
    .querySelectorAll(".photo-grid .tile.is-viewer-source")
    .forEach((tile) => tile.classList.remove("is-viewer-source"));
}

/* 从打开查看器的那一刻就把悬停样式挂到照片上，而不是等退出后再挂。
   这样查看期间状态一直存在，退出时不会重新播一遍阴影过渡。
   查看器里翻到别的照片时，也跟着把这一张换过去。 */
function setPinnedHover(itemId) {
  if (itemId == null) return;
  state.hoverPinId = itemId;
  document.body.classList.add("viewer-hover-pinned");
  clearViewerSourceTile();
  document
    .querySelectorAll(".photo-grid .tile.is-hover-pinned")
    .forEach((tile) => {
      const index = Number(tile.dataset.index);
      if (state.items[index]?.id !== itemId)
        tile.classList.remove("is-hover-pinned");
    });
  const tile = tileAt(viewerIndex);
  if (tile && state.items[viewerIndex]?.id === itemId) {
    tile.classList.add("is-hover-pinned");
    tile.classList.add("is-viewer-source");
  }
}

function armPinnedHoverRelease() {
  if (hoverPinRelease) return;
  hoverPinRelease = () => clearPinnedHover();
  document.addEventListener("pointermove", hoverPinRelease, true);
  document.addEventListener("pointerdown", hoverPinRelease, true);
}

function viewerZoomSurface() {
  return $("#viewerPhoto") || $("#viewerStage video");
}

function viewerPanContent(surface = viewerZoomSurface()) {
  if (!surface) return null;
  if (surface.matches("video")) return surface;
  return (
    surface.querySelector(
      "img:not(.viewer-photo-poster):not(.viewer-live-video)",
    ) ||
    surface.querySelector("img") ||
    surface
  );
}

function viewerPanLimits(surface = viewerZoomSurface()) {
  const stage = $("#viewerStage");
  const content = viewerPanContent(surface);
  if (!stage || !surface || !content) return { x: 0, y: 0 };
  const stageRect = stage.getBoundingClientRect();
  const scale = viewerZoom * viewerRotationFit(surface);
  const crop = surface.matches("video") ? viewerVideoCrop(content) : null;
  let width = content.offsetWidth * (crop?.w || 1) * scale;
  let height = content.offsetHeight * (crop?.h || 1) * scale;
  if (Math.abs(viewerRotation % 180) === 90) {
    [width, height] = [height, width];
  }
  return {
    x: Math.max(0, (width - stageRect.width) / 2),
    y: Math.max(0, (height - stageRect.height) / 2),
  };
}

function rubberBandViewerPan(value, limit) {
  const max = Math.max(0, Number(limit) || 0);
  const position = Number(value) || 0;
  if (position > max) return max + (position - max) * 0.22;
  if (position < -max) return -max + (position + max) * 0.22;
  return position;
}

function clampViewerPanToBounds(surface = viewerZoomSurface()) {
  const limits = viewerPanLimits(surface);
  viewerPanX = Math.max(-limits.x, Math.min(limits.x, viewerPanX));
  viewerPanY = Math.max(-limits.y, Math.min(limits.y, viewerPanY));
}

/* 横图转成竖图后，原来的显示尺寸已经装不进舞台。
   这里只在 90° / 270° 时补一个适配缩放，避免画面上下或左右被裁掉。 */
function viewerRotationFit(surface = viewerZoomSurface()) {
  if (!surface || viewerRotation % 180 === 0) return 1;
  /* 照片的缩放作用在铺满舞台的外层，旋转适配要按里面真正有画面的
     图片尺寸来算；拿外层尺寸会把四周留白也算进去，画面会缩得过小。 */
  const content = surface.matches("video")
    ? surface
    : surface.querySelector("img") || surface;
  const crop = content.matches("video") ? viewerVideoCrop(content) : null;
  const width = content.offsetWidth * (crop?.w || 1);
  const height = content.offsetHeight * (crop?.h || 1);
  const stage = $("#viewerStage").getBoundingClientRect();
  if (!width || !height || !stage.width || !stage.height) return 1;
  return Math.min(1, stage.width / height, stage.height / width);
}

// Keep the compositor hint only while the user is manipulating a photo.
let zoomLayerTimer = 0;
let zoomLayer = null;
function releaseZoomLayer() {
  clearTimeout(zoomLayerTimer);
  if (zoomLayer) zoomLayer.style.removeProperty("will-change");
  zoomLayer = null;
}

function applyViewerZoom() {
  const stage = $("#viewerStage");
  const surface = viewerZoomSurface();
  if (!surface) {
    stage.classList.remove("is-zoomed");
    return;
  }
  stage.classList.toggle("is-zoomed", viewerZoom > 1.001);
  if (viewerZoom > 1.001) requestViewerDetail();
  /* 保留连续角度，不要每圈归零。否则 270° → 0° 会被 CSS 当成
     反方向转 270°，第四次按键看起来就会倒转一圈。 */
  const rotation = viewerRotation;
  const scale = viewerZoom * viewerRotationFit(surface);
  const transform = [];
  if (viewerPanX !== 0 || viewerPanY !== 0) {
    transform.push(`translate3d(${viewerPanX}px, ${viewerPanY}px, 0)`);
  }
  if (rotation !== 0) transform.push(`rotate(${rotation}deg)`);
  if (Math.abs(scale - 1) > 0.0001) transform.push(`scale(${scale})`);
  if (surface !== zoomLayer) releaseZoomLayer();
  if (surface.classList.contains("viewer-photo") && (transform.length || zoomLayer)) {
    zoomLayer = surface;
    surface.style.willChange = "transform";
    clearTimeout(zoomLayerTimer);
    zoomLayerTimer = setTimeout(releaseZoomLayer, 350);
  }
  surface.style.transform = transform.join(" ");
  if (videoControlsVideo && !$("#videoControls").hidden) {
    placeVideoControls();
    followVideoControls(videoControlsVideo);
  }
  scheduleViewerLiveButtonPosition();
}

function resetViewerZoom() {
  releaseZoomLayer();
  viewerZoom = 1;
  viewerPanX = 0;
  viewerPanY = 0;
  viewerDrag = null;
  const surface = viewerZoomSurface();
  if (surface) {
    surface.classList.remove("is-panning");
    surface.style.transform = "";
  }
  $("#viewerStage").classList.remove("is-zoomed");
  applyViewerZoom();
}

function rememberViewerStageSize() {
  const rect = $("#viewerStage").getBoundingClientRect();
  viewerStageSize =
    rect.width > 0 && rect.height > 0
      ? { width: rect.width, height: rect.height }
      : null;
}

/* 查看器里已经放大并拖动过时，窗口尺寸变了要按比例挪回原来的画面位置；
   否则照片虽然还是同一个缩放倍数，眼前看到的内容会突然偏掉。 */
function preserveViewerPanOnResize() {
  const rect = $("#viewerStage").getBoundingClientRect();
  if (!rect.width || !rect.height) {
    viewerStageSize = null;
    return;
  }
  const previous = viewerStageSize;
  viewerStageSize = { width: rect.width, height: rect.height };
  if (!previous || viewerZoom <= 1.001) return;
  const ratio = Math.min(
    rect.width / previous.width,
    rect.height / previous.height,
  );
  if (!Number.isFinite(ratio) || ratio <= 0 || Math.abs(ratio - 1) < 0.001)
    return;
  viewerPanX *= ratio;
  viewerPanY *= ratio;
  clampViewerPanToBounds();
  applyViewerZoom();
}

function viewerResizeSurface() {
  const stage = $("#viewerStage");
  return stage.querySelector(".viewer-photo img, video");
}

/* 全屏切换时照片的布局尺寸会从窗口尺寸直接换成屏幕尺寸。
   先记住旧画面，切换后让它从旧尺寸平滑长到新尺寸，避免硬跳一格。 */
document.addEventListener("album:fullscreen-will-change", () => {
  if (viewerResizeFrame) cancelAnimationFrame(viewerResizeFrame);
  viewerResizeFrame = 0;
  const surface = viewerResizeSurface();
  const rect = surface?.getBoundingClientRect();
  viewerResizeFrom =
    rect && rect.width > 0 && rect.height > 0
      ? {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
          surface,
        }
      : null;
});

document.addEventListener("album:fullscreen-changed", () => {
  const from = viewerResizeFrom;
  viewerResizeFrom = null;
  if (!from || !from.surface.isConnected || $("#viewer").hidden) return;
  if (viewerResizeFrame) cancelAnimationFrame(viewerResizeFrame);
  /* 原生窗口事件可能早于渲染器完成新尺寸布局一拍到达；
     等两帧再量终点，避免把旧尺寸当成新尺寸而跳过接续动画。 */
  viewerResizeFrame = requestAnimationFrame(() => {
    viewerResizeFrame = requestAnimationFrame(() => {
      viewerResizeFrame = 0;
      if (!from.surface.isConnected || $("#viewer").hidden) return;
      fitViewerImageToStage();
      fitViewerVideoToStage();
      const rect = from.surface.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const reduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      if (reduced) return;
      const scaleX = from.width / rect.width;
      const scaleY = from.height / rect.height;
      if (Math.abs(scaleX - 1) < 0.001 && Math.abs(scaleY - 1) < 0.001) return;
      from.surface.animate(
        [
          {
            transform: `translate(${from.x - rect.x}px, ${from.y - rect.y}px) scale(${scaleX}, ${scaleY})`,
            transformOrigin: "left top",
          },
          {
            transform: "translate(0, 0) scale(1)",
            transformOrigin: "left top",
          },
        ],
        {
          duration: 180,
          easing: "cubic-bezier(0.22, 0.72, 0.24, 1)",
        },
      );
    });
  });
});

function setViewerZoom(value) {
  if (!viewerZoomSurface()) return;
  /* 所有项目都可以在适配尺寸基础上继续缩小，最小到 25%。
     地图查看器和普通查看器共用这条范围，避免同类操作表现不一致。 */
  viewerZoom = Math.max(VIEWER_MIN_ZOOM, Math.min(VIEWER_MAX_ZOOM, value));
  if (viewerZoom <= 1) {
    viewerPanX = 0;
    viewerPanY = 0;
  } else {
    clampViewerPanToBounds();
  }
  applyViewerZoom();
}

function rotateViewer(delta) {
  const surface = viewerZoomSurface();
  if (!surface) return;
  viewerRotation += delta;
  viewerPanX = 0;
  viewerPanY = 0;
  viewerDrag?.surface?.classList.remove("is-panning");
  viewerDrag = null;
  applyViewerZoom();
}

function rectSnapshot(rect) {
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
  };
}

/* 照片视口就是查看器舞台的完整内容框。按原始宽高取 contain 尺寸；
   只有启用「等比适配」时才允许超过原始像素尺寸，让较长的一维贴住舞台。 */
function viewerContainBox(
  sourceWidth,
  sourceHeight,
  containerWidth,
  containerHeight,
  { allowUpscale = true, cover = false } = {},
) {
  if (
    ![sourceWidth, sourceHeight, containerWidth, containerHeight].every(
      (value) => Number.isFinite(value) && value > 0,
    )
  )
    return null;
  let scale = (cover ? Math.max : Math.min)(
    containerWidth / sourceWidth,
    containerHeight / sourceHeight,
  );
  if (!cover && !allowUpscale) scale = Math.min(1, scale);
  const width = sourceWidth * scale;
  const height = sourceHeight * scale;
  return {
    left: (containerWidth - width) / 2,
    top: (containerHeight - height) / 2,
    width,
    height,
  };
}

/* 占位缩略图与原图共用同一个等比落位：原图已经写出尺寸就照抄，
   其次用占位图自己解码出的宽高（缩略图已按 EXIF 方向转正，比元数据
   更可靠），最后才按拍摄元数据先算，窗口缩放时也能跟着舞台重排。 */
function fitViewerPosterToStage(poster, item) {
  if (!poster?.isConnected) return;
  const stage = $("#viewerStage")?.getBoundingClientRect();
  if (!stage?.width || !stage?.height) return;
  const photo = poster.closest(".viewer-photo");
  const full = photo?.querySelector(":scope > img:not(.viewer-photo-poster)");
  let width = Number.parseFloat(full?.style.width || "");
  let height = Number.parseFloat(full?.style.height || "");
  let left;
  let top;
  if (width > 0 && height > 0) {
    left = (stage.width - width) / 2;
    top = (stage.height - height) / 2;
  } else {
    const sourceWidth =
      poster.naturalWidth > 0 ? poster.naturalWidth : Number(item?.width);
    const sourceHeight =
      poster.naturalHeight > 0 ? poster.naturalHeight : Number(item?.height);
    const box = viewerContainBox(
      sourceWidth,
      sourceHeight,
      stage.width,
      stage.height,
      { allowUpscale: viewerFitEnabled, cover: (sharpModeEnabled && fullWindowPhotos) && state.items[viewerIndex]?.kind === "photo" },
    );
    if (!box) {
      poster.style.visibility = "hidden";
      return;
    }
    width = box.width;
    height = box.height;
    left = box.left;
    top = box.top;
  }
  poster.style.visibility = "";
  poster.style.left = `${left}px`;
  poster.style.top = `${top}px`;
  poster.style.width = `${width}px`;
  poster.style.height = `${height}px`;
}

function fitViewerImageToStage(image = $("#viewerPhoto > img")) {
  if (!image?.matches?.("img") || !image.isConnected) return null;
  if (!image.naturalWidth || !image.naturalHeight) {
    fitViewerPosterToStage(
      image.closest(".viewer-photo")?.querySelector(".viewer-photo-poster"),
      state.items[viewerIndex],
    );
    return null;
  }
  const stage = $("#viewerStage").getBoundingClientRect();
  if (!stage.width || !stage.height) return null;
  const box = viewerContainBox(
    image.naturalWidth,
    image.naturalHeight,
    stage.width,
    stage.height,
    { allowUpscale: viewerFitEnabled, cover: (sharpModeEnabled && fullWindowPhotos) && state.items[viewerIndex]?.kind === "photo" },
  );
  if (!box) return null;
  /* 启用等比适配后显式写出最大展示尺寸；关闭时仍允许大图等比缩小，
     但不会把低分辨率原图强制放大到舞台边缘。 */
  image.style.width = `${box.width}px`;
  image.style.height = `${box.height}px`;
  image.style.removeProperty("position");
  image.style.removeProperty("left");
  const poster = image
    .closest(".viewer-photo")
    ?.querySelector(".viewer-photo-poster");
  if (poster) {
    poster.style.visibility = "";
    poster.style.left = `${(stage.width - box.width) / 2}px`;
    poster.style.top = `${(stage.height - box.height) / 2}px`;
    poster.style.width = image.style.width;
    poster.style.height = image.style.height;
  }
  return box;
}

function viewerVideoCrop(video = $("#viewerStage > video")) {
  /* 能直接解码原视频时，在查看器里按编辑参数裁出可见区域即可。
     原文件保持只读，也不会为了看一眼裁剪区域先编码整段视频。 */
  if (video?.dataset.viewerVideoSource !== "original-crop") {
    return { x: 0, y: 0, w: 1, h: 1 };
  }
  const item = state.items[viewerIndex];
  const recipe = item?.editRecipe || viewerEditRecipes.get(Number(item?.id));
  const crop = recipe?.geometry?.crop;
  if (!crop) return { x: 0, y: 0, w: 1, h: 1 };
  const x = Math.min(1, Math.max(0, Number(crop.x) || 0));
  const y = Math.min(1, Math.max(0, Number(crop.y) || 0));
  return {
    x,
    y,
    w: Math.min(1 - x, Math.max(0.02, Number(crop.w) || 1)),
    h: Math.min(1 - y, Math.max(0.02, Number(crop.h) || 1)),
  };
}

function fitViewerVideoToStage(video = $("#viewerStage > video")) {
  if (
    !video?.matches?.("video") ||
    !video.isConnected ||
    !video.videoWidth ||
    !video.videoHeight
  )
    return null;
  const stage = $("#viewerStage").getBoundingClientRect();
  if (!stage.width || !stage.height) return null;
  const crop = viewerVideoCrop(video);
  const cropWidth = Math.max(2, video.videoWidth * crop.w);
  const cropHeight = Math.max(2, video.videoHeight * crop.h);
  const box = viewerContainBox(
    cropWidth,
    cropHeight,
    stage.width,
    stage.height,
  );
  if (!box) return null;
  const videoWidth = box.width / crop.w;
  const videoHeight = box.height / crop.h;
  const hasClientCrop =
    crop.x > 0.0005 || crop.y > 0.0005 || crop.w < 0.9995 || crop.h < 0.9995;
  video.style.position = "absolute";
  /* 查看器的通用样式把视频限制在舞台 100% 内。裁剪显示需要先把完整
     源视频铺到可比舞台更大的画布上，再由 clip-path 截出居中区域。 */
  video.style.maxWidth = hasClientCrop ? "none" : "";
  video.style.maxHeight = hasClientCrop ? "none" : "";
  video.style.width = `${videoWidth}px`;
  video.style.height = `${videoHeight}px`;
  video.style.left = `${box.left - crop.x * videoWidth}px`;
  video.style.top = `${box.top - crop.y * videoHeight}px`;
  video.style.objectFit = "fill";
  video.style.clipPath = hasClientCrop
    ? `inset(${crop.y * 100}% ${(1 - crop.x - crop.w) * 100}% ` +
      `${(1 - crop.y - crop.h) * 100}% ${crop.x * 100}%)`
    : "none";
  video.style.transformOrigin =
    `${(crop.x + crop.w / 2) * videoWidth}px ` +
    `${(crop.y + crop.h / 2) * videoHeight}px`;
  return {
    left: stage.left + box.left,
    top: stage.top + box.top,
    width: box.width,
    height: box.height,
  };
}

function viewerVideoVisibleRect(video = $("#viewerStage > video")) {
  if (!video?.isConnected) return null;
  const stage = $("#viewerStage").getBoundingClientRect();
  const rect = video.getBoundingClientRect();
  const crop = viewerVideoCrop(video);
  const left = Math.max(stage.left, rect.left + rect.width * crop.x);
  const top = Math.max(stage.top, rect.top + rect.height * crop.y);
  const right = Math.min(
    stage.right,
    rect.left + rect.width * (crop.x + crop.w),
  );
  const bottom = Math.min(
    stage.bottom,
    rect.top + rect.height * (crop.y + crop.h),
  );
  if (right - left < 1 || bottom - top < 1) return null;
  return { left, top, right, bottom };
}

function tileMorphRect(tile, { unpressed = false } = {}) {
  if (!tile) return null;
  const img = tile.querySelector("img");
  const source = isOriginalRatio() && img && img.naturalWidth ? img : tile;
  const rect = source.getBoundingClientRect();
  if (!unpressed) return rectSnapshot(rect);
  /* 右键触发 contextmenu 时缩略图仍处于 :active 的 0.97 按压态。
     预览几何动画改用未缩放的布局尺寸，避免展开前再缩一下、
     收回后又从 97% 跳回 100%。 */
  const width = source.offsetWidth || rect.width;
  const height = source.offsetHeight || rect.height;
  return {
    left: rect.left + (rect.width - width) / 2,
    top: rect.top + (rect.height - height) / 2,
    width,
    height,
  };
}

function centerContentTile(tile) {
  const content = $("#content");
  if (!tile?.isConnected || !content) return;
  const tileRect = tile.getBoundingClientRect();
  const contentRect = content.getBoundingClientRect();
  if (!tileRect.width || !tileRect.height || !contentRect.height) return;
  const tileCenter = tileRect.top + tileRect.height / 2;
  const contentCenter = contentRect.top + contentRect.height / 2;
  content.scrollTop += tileCenter - contentCenter;
}

function contentTileIsVisible(tile) {
  const content = $("#content");
  if (!tile?.isConnected || !content) return false;
  const tileRect = tile.getBoundingClientRect();
  const contentRect = content.getBoundingClientRect();
  if (!tileRect.width || !tileRect.height || !contentRect.height) return false;
  const centerX = tileRect.left + tileRect.width / 2;
  const centerY = tileRect.top + tileRect.height / 2;
  return (
    centerX >= contentRect.left &&
    centerX <= contentRect.right &&
    centerY >= contentRect.top &&
    centerY <= contentRect.bottom
  );
}

function viewerPhotoTargetRect(item, tile) {
  $("#viewerStage").dataset.mediaKind = item.kind;
  const stage = $("#viewerStage").getBoundingClientRect();
  const img = tile?.querySelector("img");
  /* 裁剪后的视频缩略图已经带有最终画面比例。优先使用它，
     避免进场时先按磁盘原视频的宽高铺开，再跳成裁剪后的尺寸。 */
  const knownVideoSize =
    item.kind === "video" && item.width > 0 && item.height > 0;
  const thumbnailVideoSize =
    item.kind === "video" && img?.naturalWidth > 0 && img?.naturalHeight > 0;
  /* 缩略图已经按 EXIF 方向转正，宽高比就是浏览器里最终看到的比例。
     元数据在 HEIC / RAW 和少数带镜像方向位的照片上不一定和实际显示一致，
     拿它来算落点会让过渡层在最后一刻露出尺寸差。 */
  const sourceWidth =
    (thumbnailVideoSize
      ? img.naturalWidth
      : knownVideoSize
        ? item.width
        : img?.naturalWidth) || (item.width > 0 ? item.width : stage.width);
  const sourceHeight =
    (thumbnailVideoSize
      ? img.naturalHeight
      : knownVideoSize
        ? item.height
        : img?.naturalHeight) || (item.height > 0 ? item.height : stage.height);
  /* 视频始终使用舞台内的最大等比尺寸；照片是否允许放大由「等比适配」控制。 */
  const box = viewerContainBox(
    sourceWidth,
    sourceHeight,
    stage.width,
    stage.height,
    { allowUpscale: item.kind === "video" || viewerFitEnabled, cover: (sharpModeEnabled && fullWindowPhotos) && item.kind === "photo" },
  );
  const width = box?.width || stage.width;
  const height = box?.height || stage.height;
  return {
    left: stage.left + (box?.left ?? (stage.width - width) / 2),
    top: stage.top + (box?.top ?? (stage.height - height) / 2),
    width,
    height,
  };
}

function morphRectMatches(rect, target, epsilon = 0.75) {
  return (
    !!rect &&
    Math.abs(rect.left - target.left) <= epsilon &&
    Math.abs(rect.top - target.top) <= epsilon &&
    Math.abs(rect.width - target.width) <= epsilon &&
    Math.abs(rect.height - target.height) <= epsilon
  );
}

function createMorphClone(
  src,
  rect,
  back = false,
  fullSrc = "",
  sourceImg = null,
) {
  const clone = document.createElement("div");
  clone.className = `viewer-zoom-clone${back ? " is-back" : ""}`;
  clone.style.left = `${rect.left}px`;
  clone.style.top = `${rect.top}px`;
  clone.style.width = `${rect.width}px`;
  clone.style.height = `${rect.height}px`;
  if (src instanceof HTMLCanvasElement) {
    src.dataset.returnFrame = "true";
    src.className = "";
    src.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none";
    clone.appendChild(src);
    return clone;
  }
  /* 格子里已经画出来的缩略图优先复用：同一张解码结果可以直接上屏，
     不必等新 <img> 再解码一帧，短画面打开时不会先闪一条空底。 */
  const img =
    sourceImg?.complete && sourceImg.naturalWidth
      ? sourceImg.cloneNode(false)
      : document.createElement("img");
  if (!img.getAttribute("src")) img.src = src;
  /* 格子里的 onerror 只负责处理网格占位；交接层失败时应保留背景、
     由下一帧换图，不能去引用一个已经不存在的 .tile。 */
  img.removeAttribute("onerror");
  img.loading = "eager";
  img.decoding = "sync";
  img.alt = "";
  img.draggable = false;
  clone.appendChild(img);
  if (fullSrc) {
    const full = document.createElement("img");
    full.className = "morph-full";
    full.src = fullSrc;
    full.loading = "eager";
    full.decoding = "sync";
    full.alt = "";
    full.draggable = false;
    clone.appendChild(full);
    const showFull = () => {
      full.style.opacity = "1";
    };
    if (full.complete && full.naturalWidth) showFull();
    else full.addEventListener("load", showFull, { once: true });
    /* 原图偶尔加载失败时别让飞行动画一直等它；撤掉这层后，
       600px 缩略图仍能顶着，原图就绪后再交接。 */
    full.addEventListener("error", () => full.remove(), { once: true });
  }
  return clone;
}

/* 放大、旋转或拖动后的查看器画面需要连裁切、缩放和角度一起带走。
   外层从查看器舞台缩到格子，内层同时把 rotate / translate / scale 归零。 */
function createViewerStateCloseClone(stage, targetRect) {
  const stageRect = stage.getBoundingClientRect();
  const sourcePhoto = stage.querySelector(".viewer-photo");
  if (!sourcePhoto || !stageRect.width || !stageRect.height) return null;
  const wrapper = document.createElement("div");
  wrapper.className = "viewer-state-close";
  wrapper.style.left = `${stageRect.left}px`;
  wrapper.style.top = `${stageRect.top}px`;
  wrapper.style.width = `${stageRect.width}px`;
  wrapper.style.height = `${stageRect.height}px`;
  const photo = sourcePhoto.cloneNode(true);
  photo.removeAttribute("id");
  const transform = getComputedStyle(sourcePhoto).transform;
  photo.style.transform = transform;
  const targetImage = document.createElement("img");
  targetImage.className = "viewer-state-target";
  targetImage.src =
    photo.querySelector("img")?.currentSrc ||
    photo.querySelector("img")?.src ||
    "";
  targetImage.alt = "";
  targetImage.draggable = false;
  wrapper.append(photo, targetImage);
  document.body.append(wrapper);
  void wrapper.offsetWidth;
  return {
    wrapper,
    photo,
    targetImage,
    targetRect: rectSnapshot(targetRect),
    stageRect: rectSnapshot(stageRect),
  };
}

/* 视频退出不能直接克隆 <video>：媒体源释放后会黑屏，旋转后的
   getBoundingClientRect() 也只是外接矩形，拿它抓帧会把画面拉变形。
   这里抓未旋转的布局画面，再在退出层里复现查看器的 transform。 */
function createViewerVideoStateCloseClone(
  stage,
  video,
  targetRect,
  snapshotFrame,
  item,
) {
  const stageRect = stage.getBoundingClientRect();
  const width = video.offsetWidth;
  const height = video.offsetHeight;
  if (!stageRect.width || !stageRect.height || !width || !height || !item)
    return null;
  const wrapper = document.createElement("div");
  wrapper.className = "viewer-state-close is-video-state-back";
  wrapper.style.left = `${stageRect.left}px`;
  wrapper.style.top = `${stageRect.top}px`;
  wrapper.style.width = `${stageRect.width}px`;
  wrapper.style.height = `${stageRect.height}px`;
  const photo = document.createElement("div");
  photo.className = "viewer-photo";
  photo.style.transform = getComputedStyle(video).transform;
  const snapshot = snapshotFrame || document.createElement("img");
  snapshot.className = "viewer-state-frame";
  if (snapshotFrame) snapshot.dataset.returnFrame = "true";
  else snapshot.src = openingPosterUrl(item);
  snapshot.alt = "";
  snapshot.draggable = false;
  snapshot.style.width = `${width}px`;
  snapshot.style.height = `${height}px`;
  photo.appendChild(snapshot);
  const targetImage = document.createElement("img");
  targetImage.className = "viewer-state-target";
  targetImage.src = itemThumbUrl(item, 600, "inside");
  targetImage.alt = "";
  targetImage.draggable = false;
  wrapper.append(photo, targetImage);
  addVideoChrome(wrapper, item);
  document.body.append(wrapper);
  void wrapper.offsetWidth;
  return {
    wrapper,
    photo,
    snapshot,
    targetImage,
    targetRect: rectSnapshot(targetRect),
    stageRect: rectSnapshot(stageRect),
  };
}

// The spring crosses the target before settling. Keep the cover until rest.
function viewerOpenSettled(clone, painted, goal) {
  return morphRectMatches(painted, goal) && !clone.getAnimations().some(
    a => ["width", "height", "left", "top"].includes(a.transitionProperty),
  );
}

function placeMorphClone(clone, rect) {
  clone.style.left = `${rect.left}px`;
  clone.style.top = `${rect.top}px`;
  clone.style.width = `${rect.width}px`;
  clone.style.height = `${rect.height}px`;
}

function clearViewerVideoTimers() {
  for (const id of viewerVideoTimers) clearTimeout(id);
  viewerVideoTimers = [];
}

/* 离开视频时把媒体源也断掉。只 pause() 或移除 <video> 元素时，
   浏览器和本地服务可能还保留着视频请求，Windows 会因此锁住原文件。 */
function releaseViewerVideo(video) {
  if (!video) return;
  const session = video.dataset.conversion;
  if (session) {
    delete video.dataset.conversion;
    void api("/api/video/cancel/" + session, {method:"POST"}).catch(() => {});
  }
  clearPendingVideoToggle();
  hideVideoControls();
  try {
    video.pause();
    video.removeAttribute("src");
    video.load();
  } catch {}
}

function viewerOriginalVideoUrl(item) {
  const version =
    `${Number(item?.mtime) || 0}-${Number(item?.size) || 0}-` +
    `${Number(item?.editRevision) || 0}`;
  return `/api/edit/video-source/${item.id}?v=${version}`;
}

async function loadViewerVideoSource(
  video,
  item,
  { editedPreview = false, sourceOverride = "" } = {},
) {
  if (!video?.isConnected || !item) return false;
  const hasEdit = !sourceOverride && Number(item.editRevision) > 0;
  if (hasEdit && !editedPreview && !item.editRecipe) {
    await refreshViewerEditButton(item);
    if (!video.isConnected || state.items[viewerIndex]?.id !== item.id) {
      return false;
    }
    /* 拿不到裁剪参数时不能把原视频当成未裁剪视频播放。 */
    if (!item.editRecipe) editedPreview = true;
  }
  const sourceMode = sourceOverride
    ? "compatible"
    : hasEdit && !editedPreview
      ? "original-crop"
      : "direct";
  const src =
    sourceOverride ||
    (sourceMode === "original-crop"
      ? viewerOriginalVideoUrl(item)
      : fileUrl(item));
  if (video.getAttribute("src") === src) {
    if (video.readyState >= 1 && video.videoWidth > 0) {
      fitViewerVideoToStage(video);
      applyViewerZoom();
      return true;
    }
    return false;
  }
  video.dataset.viewerVideoSource = sourceMode;
  const fit = () => {
    if (!video.isConnected || video.getAttribute("src") !== src) return;
    fitViewerVideoToStage(video);
    applyViewerZoom();
  };
  const ready = await new Promise((resolve) => {
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      video.removeEventListener("loadedmetadata", onMetadata);
      video.removeEventListener("error", onError);
      resolve(ok);
    };
    const onMetadata = () => finish(true);
    const onError = () => finish(false);
    video.addEventListener("loadedmetadata", onMetadata, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.preload = "auto";
    video.setAttribute("src", src);
    video.load();
  });
  if (
    ready &&
    video.isConnected &&
    video.getAttribute("src") === src &&
    state.items[viewerIndex]?.id === item.id
  ) {
    fit();
    return true;
  }
  return false;
}

async function loadCompatibleViewerVideo(
  video,
  item,
  stage,
  { autoplay = true } = {},
) {
  if (!video?.isConnected || !item || !stage) return false;
  const session = video.dataset.conversion = crypto.randomUUID?.() || Date.now().toString(36);
  video.classList.add("is-video-waiting");
  try {
    while (
      video.isConnected &&
      stage.isConnected &&
      state.items[viewerIndex]?.id === item.id
    ) {
      if (session !== video.dataset.conversion) return false;
      const skip = video.dataset.compatibilityEngine || "";
      const result = await api(`/api/video/compatibility/${item.id}?engine=auto&skip=${skip}&session=${session}`);
      if (session !== video.dataset.conversion) return false;
      if (
        !video.isConnected ||
        !stage.isConnected ||
        state.items[viewerIndex]?.id !== item.id
      ) {
        return false;
      }
      if (result.status === "failed") {
        throw new Error("这个视频暂时无法生成兼容预览");
      }
      if (result.status === "ready" && result.url) {
        video.dataset.compatibilityEngine = result.engine || "software";
        const loaded = await loadViewerVideoSource(video, item, {
          sourceOverride: result.url,
        });
        if (
          !loaded ||
          !video.isConnected ||
          state.items[viewerIndex]?.id !== item.id
        ) {
          return false;
        }
        const cover = stage.querySelector(".viewer-video-cover");
        if (autoplay) {
          revealViewerVideoWhenPlaying(video, cover);
        } else {
          video.classList.remove("is-video-waiting");
          cover?.remove();
        }
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 180));
    }
  } catch (err) {
    if (session !== video.dataset.conversion) return false;
    if (
      video.isConnected &&
      stage.isConnected &&
      state.items[viewerIndex]?.id === item.id
    ) {
      hideVideoControls();
      resetVideoCursorState();
      clearViewerMorph();
      stage.innerHTML = `<div class="viewer-fallback">
        <p>这个视频暂时无法播放</p>
        <button class="primary-btn" onclick="openInSystem(${item.id})">用系统播放器打开</button>
      </div>`;
    }
  }
  return false;
}

function formatPlaybackTime(seconds, roundUp = false) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return "0:00";
  const whole = roundUp ? Math.ceil(value) : Math.floor(value);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function placeVideoControls(video = videoControlsVideo) {
  const controls = $("#videoControls");
  if (controls.hidden || !video?.isConnected) return;
  const visible = viewerVideoVisibleRect(video);
  if (!visible) return;
  const { left, right, top, bottom } = visible;
  const height = Math.min(46, bottom - top);
  controls.style.left = `${Math.round(left)}px`;
  controls.style.width = `${Math.round(right - left)}px`;
  controls.style.top = `${Math.round(bottom - height)}px`;
  controls.style.height = `${Math.round(height)}px`;
}

/* 视频的 transform 有 0.38s 过渡，而控件是独立定位层。
   过渡期间逐帧读取视频当前可见边缘，进度条才不会先跳到终点。 */
function stopVideoControlsFollow() {
  if (!videoControlsFollowFrame) return;
  cancelAnimationFrame(videoControlsFollowFrame);
  videoControlsFollowFrame = 0;
}

function followVideoControls(video, duration = 460) {
  if (!video || video !== videoControlsVideo) return;
  stopVideoControlsFollow();
  const deadline = performance.now() + duration;
  const tick = () => {
    videoControlsFollowFrame = 0;
    if (
      !videoControlsVideo ||
      videoControlsVideo !== video ||
      $("#videoControls").hidden ||
      !video.isConnected
    )
      return;
    placeVideoControls(video);
    if (performance.now() >= deadline) return;
    videoControlsFollowFrame = requestAnimationFrame(tick);
  };
  videoControlsFollowFrame = requestAnimationFrame(tick);
}

function syncVideoControls(video = videoControlsVideo) {
  if (!video || video !== videoControlsVideo || !video.isConnected) return;
  const duration = Number.isFinite(video.duration) ? video.duration : 0;
  const current = Math.min(
    Number(video.currentTime) || 0,
    duration || Infinity,
  );
  const seek = $("#videoSeek");
  $("#videoTime").textContent =
    `${formatPlaybackTime(current)} / ${formatPlaybackTime(duration, true)}`;
  seek.max = String(duration || 0);
  seek.disabled = !duration;
  if (document.activeElement !== seek) seek.value = String(current);
  placeVideoControls(video);
}

function bindVideoControls(video) {
  video.controls = false;
  video.disablePictureInPicture = true;
  video.disableRemotePlayback = true;
  for (const eventName of [
    "loadedmetadata",
    "durationchange",
    "timeupdate",
    "play",
    "pause",
    "seeked",
  ]) {
    video.addEventListener(eventName, () => syncVideoControls(video));
  }
  video.addEventListener("ended", () => {
    if (
      !autoPlayNextVideoEnabled ||
      $("#viewer").hidden ||
      $("#viewer").classList.contains("is-closing") ||
      video !== $("#viewerStage video")
    ) {
      return;
    }
    const nextIndex = state.items.findIndex(
      (item, index) => index > viewerIndex && item?.kind === "video",
    );
    if (nextIndex >= 0) showViewerAt(nextIndex);
  });
  /* 这里只绑定事件。进度条尚未显示时，videoControlsVideo 必须保持 null，
     否则第一次鼠标移动会误判成“已经显示”，永远不会真正打开控件。 */
  if (videoControlsVideo === video) syncVideoControls(video);
}

function clearVideoControlsHideTimer() {
  if (!videoControlsHideTimer) return;
  clearTimeout(videoControlsHideTimer);
  videoControlsHideTimer = 0;
}

function scheduleVideoControlsHide(delay = VIDEO_CONTROLS_IDLE_MS) {
  clearVideoControlsHideTimer();
  if (videoControlsHeld) return;
  videoControlsHideTimer = setTimeout(() => {
    videoControlsHideTimer = 0;
    if (!videoControlsHeld) hideVideoControls();
  }, delay);
}

function clearVideoCursorIdleTimer() {
  if (!videoCursorIdleTimer) return;
  clearTimeout(videoCursorIdleTimer);
  videoCursorIdleTimer = 0;
}

function scheduleVideoCursorIdleHide() {
  clearVideoCursorIdleTimer();
  const viewer = $("#viewer");
  if (viewerDateOpen || viewerInfoOpen) {
    viewer.classList.remove("video-cursor-hidden");
    return;
  }
  if (
    viewer.hidden ||
    viewer.classList.contains("is-closing") ||
    videoControlsVideo
  )
    return;
  videoCursorIdleTimer = setTimeout(() => {
    videoCursorIdleTimer = 0;
    if (!videoControlsVideo && !viewer.hidden) {
      viewer.classList.add("video-cursor-hidden");
    }
  }, VIDEO_CONTROLS_IDLE_MS);
}

function resetVideoCursorState() {
  clearVideoCursorIdleTimer();
  videoCursorActivated = false;
  $("#viewer").classList.remove("video-cursor-hidden");
}

function hideVideoControls() {
  clearVideoControlsHideTimer();
  clearVideoCursorIdleTimer();
  videoControlsHeld = false;
  stopVideoControlsFollow();
  if (videoControlsFrame) {
    cancelAnimationFrame(videoControlsFrame);
    videoControlsFrame = 0;
  }
  videoControlsVideo = null;
  const controls = $("#videoControls");
  controls.hidden = true;
  const viewer = $("#viewer");
  if (
    videoCursorActivated &&
    !viewerDateOpen &&
    !viewerInfoOpen &&
    !viewer.hidden &&
    !viewer.classList.contains("is-closing")
  ) {
    viewer.classList.add("video-cursor-hidden");
  }
}

function showVideoControls(video, hideAfter = VIDEO_CONTROLS_IDLE_MS) {
  if (!video?.isConnected) return;
  clearVideoCursorIdleTimer();
  videoCursorActivated = true;
  $("#viewer").classList.remove("video-cursor-hidden");
  videoControlsVideo = video;
  $("#videoControls").hidden = false;
  syncVideoControls(video);
  if (videoControlsFrame) cancelAnimationFrame(videoControlsFrame);
  videoControlsFrame = requestAnimationFrame(() => {
    videoControlsFrame = 0;
    syncVideoControls(video);
  });
  scheduleVideoControlsHide(hideAfter);
}

function viewerVideoAtPoint(clientX, clientY) {
  const viewer = $("#viewer");
  if (viewer.hidden || viewer.classList.contains("is-closing")) return null;
  if (state.items[viewerIndex]?.kind !== "video") return null;
  /* 信息卡是视频上方的可交互层。鼠标压在卡片上时不能穿透到视频，
     即使卡片当前正好盖在视频画面内。 */
  if (viewerInfoOpen) {
    const popup = $("#viewerInfoPopover");
    const popupRect = popup.getBoundingClientRect();
    const overInfo =
      !popup.hidden &&
      clientX >= popupRect.left &&
      clientX <= popupRect.right &&
      clientY >= popupRect.top &&
      clientY <= popupRect.bottom;
    if (overInfo) return null;
  }
  const video = $("#viewerStage video");
  if (
    !video?.isConnected ||
    video.classList.contains("is-video-waiting") ||
    viewerMorphClone
  ) {
    return null;
  }
  const visible = viewerVideoVisibleRect(video);
  if (!visible) return null;
  const { left, top, right, bottom } = visible;
  const inside =
    clientX >= left && clientX <= right && clientY >= top && clientY <= bottom;
  return inside ? video : null;
}

function updateVideoControlsForPointer(clientX, clientY) {
  if (videoControlsHeld) return;
  /* 拖信息卡期间只处理卡片位移。鼠标即使经过视频，也仍被卡片捕获，
     不能因此唤出进度条。 */
  if (viewerInfoDrag) {
    if (videoControlsVideo) hideVideoControls();
    return;
  }
  const video = viewerVideoAtPoint(clientX, clientY);
  if (!video) {
    if (videoControlsVideo) hideVideoControls();
    return;
  }
  if (videoControlsVideo !== video) showVideoControls(video);
  else scheduleVideoControlsHide();
}

function toggleVideoPlayback(video) {
  if (!video?.isConnected) return;
  if (video.paused) {
    playViewerVideo(video);
  } else {
    video.pause();
  }
}

function makeViewerVideoAudible(video) {
  if (!video) return;
  video.muted = false;
  video.volume = 1;
}

function clearPendingVideoToggle() {
  if (!videoClickToggleTimer) return;
  clearTimeout(videoClickToggleTimer);
  videoClickToggleTimer = 0;
}

function scheduleVideoPlaybackToggle(video) {
  clearPendingVideoToggle();
  const paused = video.paused;
  videoClickToggleTimer = setTimeout(() => {
    videoClickToggleTimer = 0;
    if (!video.isConnected || video.paused !== paused) return;
    toggleVideoPlayback(video);
  }, VIDEO_SINGLE_CLICK_DELAY);
}

function playViewerVideo(video) {
  if (!video?.isConnected) return;
  makeViewerVideoAudible(video);
  const attempt = video.play();
  if (!attempt?.catch) return;
  attempt.catch(() => {});
}

function restartViewerVideoWithAudio(video) {
  if (!video?.isConnected) return;
  try {
    video.pause();
    video.currentTime = 0;
  } catch {}
  makeViewerVideoAudible(video);
  video.play().catch(() => {});
}

function setLiveInfoBreathing(root, playing) {
  root?.querySelectorAll?.(".viewer-info-live-icon").forEach((icon) => {
    icon.classList.toggle("is-breathing", playing);
  });
}

function setViewerLivePlaying(playing) {
  const button = $("#viewerLiveButton");
  const photo = $("#viewerPhoto");
  const video = photo?.querySelector(".viewer-live-video");
  button?.classList.toggle("is-playing", playing);
  button?.setAttribute("aria-pressed", String(playing));
  button?.setAttribute(
    "aria-label",
    playing ? "停止播放实况照片" : "播放实况照片",
  );
  photo?.classList.toggle("is-live-playing", playing);
  video?.classList.toggle("is-playing", playing);
  $("#viewerInfoLiveIcon")?.classList.toggle("is-breathing", playing);
}

function cancelViewerLiveAutoplay() {
  if (!viewerLiveAutoplayTimer) return;
  clearTimeout(viewerLiveAutoplayTimer);
  viewerLiveAutoplayTimer = 0;
}

/* 只在从网格左键进入查看器时排一次。等照片真正落位后再启动，
   避免实况视频在原图飞入过程中先于静态画面出现。 */
function scheduleViewerLiveAutoplay(itemId, { delay = 180 } = {}) {
  cancelViewerLiveAutoplay();
  if (!autoPlayLivePhotoEnabled) return;
  const targetId = Number(itemId);
  const image = $("#viewerPhoto > img");
  const start = () => {
    if (
      !image?.isConnected ||
      $("#viewerStage").classList.contains("spatial-active") ||
      !Number.isInteger(targetId) ||
      Number(state.items[viewerIndex]?.id) !== targetId
    ) {
      return;
    }
    viewerLiveAutoplayTimer = setTimeout(
      () => {
        viewerLiveAutoplayTimer = 0;
        const item = state.items[viewerIndex];
        const viewer = $("#viewer");
        const video = $("#viewerPhoto .viewer-live-video");
        const loadedImage = $("#viewerPhoto > img");
        if (
          Number(item?.id) !== targetId ||
          !isLivePhoto(item) ||
          viewer.hidden ||
          viewer.classList.contains("is-closing") ||
          !video?.isConnected ||
          !video.paused ||
          !loadedImage?.complete ||
          !loadedImage.naturalWidth ||
          loadedImage.offsetWidth < 1
        ) {
          return;
        }
        playLiveMotion("auto");
      },
      Math.max(0, Number(delay) || 0),
    );
  };
  if (image?.complete && image.naturalWidth > 0) start();
  else image?.addEventListener("load", start, { once: true });
}

function stopLiveMotion({ reveal = true } = {}) {
  cancelViewerLiveAutoplay();
  viewerLiveSource = null;
  viewerLivePlayRequest += 1;
  if (viewerLiveHoverTimer) {
    clearTimeout(viewerLiveHoverTimer);
    viewerLiveHoverTimer = 0;
  }
  if (viewerLiveLeaveTimer) {
    clearTimeout(viewerLiveLeaveTimer);
    viewerLiveLeaveTimer = 0;
  }
  const video = $("#viewerPhoto .viewer-live-video");
  if (!video) {
    setViewerLivePlaying(false);
    return;
  }
  video.pause();
  video.muted = true;
  setViewerLivePlaying(false);
  if (reveal) {
    const image = $("#viewerPhoto img");
    if (image) image.style.removeProperty("opacity");
  }
}

function waitForViewerLiveFrame(video, request) {
  return new Promise((resolve) => {
    if (!video?.isConnected) {
      resolve(false);
      return;
    }
    let settled = false;
    let frameHandle = null;
    let fallbackFrame = 0;
    const live = () =>
      request === viewerLivePlayRequest && video.isConnected && !video.paused;
    const finish = (ready) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (fallbackFrame) cancelAnimationFrame(fallbackFrame);
      if (frameHandle != null && video.cancelVideoFrameCallback) {
        try {
          video.cancelVideoFrameCallback(frameHandle);
        } catch {}
      }
      video.removeEventListener("playing", onPlaying);
      resolve(ready && live());
    };
    const onPlaying = () => {
      if (!live()) return finish(false);
      requestAnimationFrame(() => {
        fallbackFrame = requestAnimationFrame(() => finish(live()));
      });
    };
    if (typeof video.requestVideoFrameCallback === "function") {
      frameHandle = video.requestVideoFrameCallback(() => {
        frameHandle = null;
        finish(live());
      });
    } else {
      video.addEventListener("playing", onPlaying, { once: true });
    }
    const timer = setTimeout(() => finish(false), 1800);
  });
}

function playLiveMotion(source) {
  if ($("#viewerStage").classList.contains("spatial-active")) return;
  const item = state.items[viewerIndex];
  const video = $("#viewerPhoto .viewer-live-video");
  if (!item || !isLivePhoto(item) || !video?.isConnected) return;
  placeViewerLiveVideo();
  viewerLiveSource = source;
  const request = ++viewerLivePlayRequest;
  const beginCrossfade = () => {
    if (request !== viewerLivePlayRequest || !video.isConnected || video.paused)
      return;
    setViewerLivePlaying(true);
    /* 首帧已经可以显示时再开声音，不让音轨先于动态画面出现。 */
    makeViewerVideoAudible(video);
  };
  video.pause();
  video.muted = true;
  video.volume = 1;
  try {
    video.currentTime = 0;
  } catch {}
  /* 首帧回调必须在 play() 之前排好，避免视频已经出画而错过交接点。 */
  const firstFrame = waitForViewerLiveFrame(video, request);
  const attempt = video.play();
  let waiting = false;
  const waitForHandoff = () => {
    if (waiting) return;
    waiting = true;
    firstFrame.then((ready) => {
      if (ready) {
        beginCrossfade();
      } else if (request === viewerLivePlayRequest) {
        stopLiveMotion();
        toast("这段实况视频暂时没有可显示的画面");
      }
    });
  };
  if (!attempt?.catch) {
    waitForHandoff();
    return;
  }
  attempt.then(waitForHandoff).catch(() => {
    if (request !== viewerLivePlayRequest || !video.isConnected) return;
    stopLiveMotion();
    toast("这段实况视频暂时无法播放");
  });
}

function placeViewerLiveButton() {
  const button = $("#viewerLiveButton");
  if (!button?.isConnected || button.hidden) return;
  const image = $("#viewerPhoto img");
  if (!image?.isConnected || image.offsetWidth < 1 || image.offsetHeight < 1)
    return;
  /* 标记和照片处在同一个变换层里。使用未受 transform 影响的布局坐标，
     缩放、拖动和旋转就会由外层统一带动，舞台边缘也自然负责裁切。 */
  const inset = 8;
  button.style.left = `${image.offsetLeft + image.offsetWidth - inset - button.offsetWidth}px`;
  button.style.right = "auto";
  button.style.top = `${image.offsetTop + inset}px`;
}

function placeViewerLiveVideo() {
  const image = $("#viewerPhoto img");
  const video = $("#viewerPhoto .viewer-live-video");
  if (
    !image?.isConnected ||
    !video?.isConnected ||
    image.offsetWidth < 1 ||
    image.offsetHeight < 1
  )
    return;
  /* 静态图按自身尺寸居中，不再强制铺满查看器。视频使用同一组布局坐标，
     播放时只替换画面内容，不改变打开项目后的显示大小和位置。 */
  video.style.left = `${image.offsetLeft}px`;
  video.style.top = `${image.offsetTop}px`;
  video.style.width = `${image.offsetWidth}px`;
  video.style.height = `${image.offsetHeight}px`;
  video.style.objectFit = "fill";
  video.style.transform = "";
  video.style.transformOrigin = "center center";
  const item = state.items[viewerIndex];
  const recipe = item?.editRecipe || viewerEditRecipes.get(Number(item?.id));
  const crop = recipe?.geometry?.crop;
  if (
    crop &&
    (crop.x > 0.0005 || crop.y > 0.0005 || crop.w < 0.9995 || crop.h < 0.9995)
  ) {
    const width = image.offsetWidth / Math.max(0.02, crop.w);
    const height = image.offsetHeight / Math.max(0.02, crop.h);
    video.style.width = `${width}px`;
    video.style.height = `${height}px`;
    video.style.left = `${image.offsetLeft - crop.x * width}px`;
    video.style.top = `${image.offsetTop - crop.y * height}px`;
  }
  if (recipe?.geometry?.mirrorX) {
    video.style.transform = "scaleX(-1)";
  }
}

function scheduleViewerLiveButtonPosition() {
  if (viewerLiveButtonFrame) return;
  viewerLiveButtonFrame = requestAnimationFrame(() => {
    viewerLiveButtonFrame = 0;
    placeViewerLiveVideo();
    placeViewerLiveButton();
  });
}



function viewerLiveMarkHTML() {
  return `<span class="viewer-live-mark" aria-hidden="true">
    ${livePhotoGlyphHTML()}
  </span>`;
}

/* 翻页 / 键盘打开视频时没有共享元素封面，用一张封面图先顶住，
   等视频真的播过开场黑帧再淡出。飞入路径由 startVideoFlight 自己接管。 */
function revealViewerVideoWhenPlaying(video, cover) {
  const started = performance.now();
  let done = false;
  let coverPainted = !cover;
  const coverImg = cover?.querySelector("img");
  if (coverImg) {
    if (coverImg.complete && coverImg.naturalWidth) coverPainted = true;
    else {
      coverImg.addEventListener(
        "load",
        () => {
          coverPainted = true;
        },
        { once: true },
      );
      coverImg.addEventListener(
        "error",
        () => {
          coverPainted = true;
        },
        { once: true },
      );
    }
  }
  const finish = () => {
    if (done || !video.isConnected) return;
    done = true;
    video.classList.remove("is-video-waiting");
    /* 先让视频在封面下面完整露出来，等它真的画上一帧再淡封面。
       直接同时改两层透明度，中间会透出背后的磨砂，看着像闪一下。 */
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        scheduleVideoCursorIdleHide();
        /* 封面退场时从同一媒体时间点同时开始画面和声音。 */
        restartViewerVideoWithAudio(video);
        if (!cover?.isConnected) return;
        cover.classList.add("is-arrived");
        setTimeout(() => cover.remove(), 240);
      }),
    );
  };
  const tick = () => {
    if (done || !video.isConnected) return;
    if (
      (video.readyState >= 2 && coverPainted) ||
      performance.now() - started > 2200
    ) {
      finish();
      return;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function clearViewerMorph() {
  viewerMorphClone?.remove();
  viewerMorphClone = null;
  clearViewerVideoTimers();
  const stage = $("#viewerStage");
  stage.classList.remove("is-morphing");
  /* 封面层被强行打断（按 X 看信息、翻页等）时，让底下等着的视频直接露面，
     别留下一个透明的空位。 */
  const video = stage.querySelector("video");
  if (video?.classList.contains("is-video-waiting")) {
    video.classList.remove("is-video-waiting");
    playViewerVideo(video);
  }
}

function removeViewerReturnLayer(layer) {
  if (!layer) return;
  layer.remove();
  for (const canvas of layer.querySelectorAll("canvas[data-return-frame]")) canvas.width = 0;
}

function cancelViewerClose() {
  if (viewerCloseTimer) {
    clearTimeout(viewerCloseTimer);
    viewerCloseTimer = null;
  }
  cancelViewerReturnFlight();
  const viewer = $("#viewer");
  if (!viewer.hidden) document.body.classList.add("viewer-open");
  viewer.classList.remove("is-closing", "is-video-closing");
  viewer.style.removeProperty("--video-close-fade");
  document.body.classList.remove("viewer-returning");
  removeViewerReturnLayer(viewerCloseClone);
  viewerCloseClone = null;
}

let viewerFilmstripScrollFrame = 0;

function viewerFilmstripThumbHTML(item, index) {
  const selected = index === viewerIndex;
  const duration = item.kind === "video" ? formatDuration(item.duration) : "";
  const aspect = photoAspect(item).toFixed(4);
  return `<button class="filmstrip-thumb viewer-filmstrip-thumb${
    selected ? " is-current" : ""
  }" type="button"
    data-viewer-filmstrip-thumb="${index}"
    style="--filmstrip-thumb-ar:${aspect}"
    aria-label="${esc(item.name || `项目 ${index + 1}`)}"
    aria-current="${selected ? "true" : "false"}"
    tabindex="${selected ? 0 : -1}">
    <img src="${itemThumbUrl(item, 240, "inside")}" alt="" loading="lazy"
      draggable="false">
    ${duration ? `<span class="filmstrip-thumb-duration">${duration}</span>` : ""}
  </button>`;
}

/* 大图库的查看器胶片栏只渲染当前项附近的一段窗口，前后用占位撑出
   完整滚动宽度；关闭查看器时整条清空，避免几千个缩略图节点常驻内存。 */
const VIEWER_FILMSTRIP_VIRTUAL_THRESHOLD = 160;
const VIEWER_FILMSTRIP_WINDOW_BEFORE = 50;
const VIEWER_FILMSTRIP_WINDOW_AFTER = 70;
const VIEWER_FILMSTRIP_THUMB_HEIGHT = 46;
const VIEWER_FILMSTRIP_GAP = 4;
let viewerFilmstripModel = null;
let viewerFilmstripWindowFrame = 0;

function viewerFilmstripThumbWidth(item) {
  return Math.max(
    32,
    Math.min(72, photoAspect(item) * VIEWER_FILMSTRIP_THUMB_HEIGHT),
  );
}

function viewerFilmstripVirtualModel() {
  const items = state.items;
  const signature = `${items.length}:${items[0]?.id ?? ""}:${
    items[items.length - 1]?.id ?? ""
  }`;
  if (viewerFilmstripModel?.signature === signature)
    return viewerFilmstripModel;
  const widths = new Array(items.length);
  const prefixes = new Array(items.length + 1);
  prefixes[0] = 0;
  for (let index = 0; index < items.length; index += 1) {
    widths[index] = viewerFilmstripThumbWidth(items[index]);
    prefixes[index + 1] =
      prefixes[index] +
      widths[index] +
      (index < items.length - 1 ? VIEWER_FILMSTRIP_GAP : 0);
  }
  viewerFilmstripModel = {
    signature,
    widths,
    prefixes,
    totalWidth: prefixes[items.length] || 0,
    indexAtScroll(scrollLeft) {
      let low = 0;
      let high = prefixes.length - 1;
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (prefixes[middle] <= scrollLeft) low = middle;
        else high = middle - 1;
      }
      return Math.max(0, Math.min(items.length - 1, low));
    },
  };
  return viewerFilmstripModel;
}

function renderViewerFilmstripWindow(
  centerIndex,
  { resetScroll = false } = {},
) {
  const track = $("#viewerFilmstripTrack");
  if (!track) return;
  const items = state.items;
  const virtual = items.length > VIEWER_FILMSTRIP_VIRTUAL_THRESHOLD;
  let start = 0;
  let end = items.length;
  let model = null;
  if (virtual) {
    model = viewerFilmstripVirtualModel();
    const center = Math.max(0, Math.min(items.length - 1, centerIndex));
    start = Math.max(0, center - VIEWER_FILMSTRIP_WINDOW_BEFORE);
    end = Math.min(items.length, center + VIEWER_FILMSTRIP_WINDOW_AFTER + 1);
  }
  const keepLeft = track.scrollLeft;
  track.innerHTML = items
    .slice(start, end)
    .map((item, offset) => viewerFilmstripThumbHTML(item, start + offset))
    .join("");
  track.dataset.windowRange = `${start}:${end}`;
  if (virtual && model) {
    track.style.setProperty(
      "--viewer-filmstrip-spacer-before",
      `${model.prefixes[start]}px`,
    );
    track.style.setProperty(
      "--viewer-filmstrip-spacer-after",
      `${model.totalWidth - model.prefixes[end]}px`,
    );
  } else {
    track.style.removeProperty("--viewer-filmstrip-spacer-before");
    track.style.removeProperty("--viewer-filmstrip-spacer-after");
  }
  track.scrollLeft = resetScroll ? 0 : keepLeft;
}

function clearViewerFilmstrip() {
  const track = $("#viewerFilmstripTrack");
  if (!track) return;
  cancelAnimationFrame(viewerFilmstripWindowFrame);
  viewerFilmstripWindowFrame = 0;
  track.innerHTML = "";
  delete track.dataset.itemsSignature;
  delete track.dataset.windowRange;
  track.style.removeProperty("--viewer-filmstrip-spacer-before");
  track.style.removeProperty("--viewer-filmstrip-spacer-after");
  track.scrollLeft = 0;
  viewerFilmstripModel = null;
}

function scrollViewerFilmstripSelection({
  behavior = "smooth",
  immediate = false,
} = {}) {
  const track = $("#viewerFilmstripTrack");
  const thumb = track?.querySelector(".viewer-filmstrip-thumb.is-current");
  if (!track || !thumb) return;
  track.classList.toggle("is-short", track.scrollWidth <= track.clientWidth);
  if (track.scrollWidth <= track.clientWidth) return;
  const model =
    state.items.length > VIEWER_FILMSTRIP_VIRTUAL_THRESHOLD
      ? viewerFilmstripVirtualModel()
      : null;
  const left = model
    ? model.prefixes[viewerIndex] +
      2 -
      (track.clientWidth - model.widths[viewerIndex]) / 2
    : thumb.offsetLeft - (track.clientWidth - thumb.offsetWidth) / 2;
  if (immediate) {
    const previousBehavior = track.style.scrollBehavior;
    track.style.scrollBehavior = "auto";
    track.scrollLeft = Math.max(0, left);
    void track.offsetWidth;
    track.style.scrollBehavior = previousBehavior;
    return;
  }
  track.scrollTo({
    left: Math.max(0, left),
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "auto"
      : behavior,
  });
}

function scheduleViewerFilmstripSelectionScroll(options = {}) {
  cancelAnimationFrame(viewerFilmstripScrollFrame);
  viewerFilmstripScrollFrame = requestAnimationFrame(() => {
    viewerFilmstripScrollFrame = 0;
    scrollViewerFilmstripSelection(options);
  });
}

function syncViewerFilmstrip({
  scroll = false,
  resetScroll = false,
  instant = false,
} = {}) {
  const viewer = $("#viewer");
  const bar = $("#viewerFilmstrip");
  const track = $("#viewerFilmstripTrack");
  if (!viewer || !bar || !track) return;
  const filmstripEnabled =
    viewerFilmstripMode === "group" ||
    (viewerFilmstripMode !== "hidden" && viewerFilmstripEnabled);
  const visible =
    filmstripEnabled &&
    !state.ratingMode &&
    !viewer.hidden &&
    !viewer.classList.contains("is-closing") &&
    !photoEditorOpen &&
    !photoWallCropSession &&
    state.items.length > 0;
  bar.hidden = !visible;
  if (!visible) {
    cancelAnimationFrame(viewerFilmstripScrollFrame);
    viewerFilmstripScrollFrame = 0;
    if (viewer.hidden) clearViewerFilmstrip();
    return;
  }

  const first = state.items[0];
  const last = state.items[state.items.length - 1];
  const signature = `${state.items.length}:${first?.id ?? ""}:${last?.id ?? ""}`;
  if (track.dataset.itemsSignature !== signature) {
    track.dataset.itemsSignature = signature;
    renderViewerFilmstripWindow(viewerIndex, { resetScroll });
    if (instant) scrollViewerFilmstripSelection({ immediate: true });
    else scheduleViewerFilmstripSelectionScroll({ behavior: "auto" });
    return;
  }

  const thumbs = track.querySelectorAll(".viewer-filmstrip-thumb");
  let currentPresent = false;
  thumbs.forEach((thumb) => {
    const selected = Number(thumb.dataset.viewerFilmstripThumb) === viewerIndex;
    if (selected) currentPresent = true;
    thumb.classList.toggle("is-current", selected);
    thumb.setAttribute("aria-current", selected ? "true" : "false");
    thumb.tabIndex = selected ? 0 : -1;
  });
  if (!currentPresent) renderViewerFilmstripWindow(viewerIndex);
  if (resetScroll) {
    track.scrollLeft = 0;
    scheduleViewerFilmstripSelectionScroll({ behavior: "auto" });
  } else if (scroll) {
    if (instant) {
      cancelAnimationFrame(viewerFilmstripScrollFrame);
      viewerFilmstripScrollFrame = 0;
      scrollViewerFilmstripSelection({ immediate: true });
    } else {
      scheduleViewerFilmstripSelectionScroll();
    }
  }
}

function openViewer(index, options = {}) {
  if (!state.items.length) return;
  clearViewerPhotoSwitchLayers();
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const openingItem = state.items[index];
  photoWallCropSession =
    state.activeId === "photoWall" &&
    !state.photoWall &&
    openingItem?.kind === "photo";
  photoWallCropEntry = options.cropEntry || "viewer";
  photoWallCropConfirmed = false;
  cancelViewerClose();
  clearPinnedHover();
  clearViewerMorph();
  viewerWarmDirection = 1;
  viewerIndex = index;
  viewerOpenedItemId = openingItem?.id == null ? null : Number(openingItem.id);
  state.cursor = index;
  const item = state.items[index];
  if (item) state.zoomAnchorId = item.id;
  const tile = tileAt(index);
  const startRect = tileMorphRect(tile);
  const flightRect =
    !reducedMotion && startRect && startRect.width > 0 ? startRect : null;
  const thumbImg = tile?.querySelector("img");
  const thumbSrc =
    thumbImg?.currentSrc || thumbImg?.src || itemThumbUrl(item, 600, "inside");
  const viewer = $("#viewer");
  /* 相册开场动画的 fill: both 会在格子上留下一层带滤镜的合成结果。
     开始放大前把它收掉，避免查看器首帧还叠着原位置的旧画面。 */
  tile
    ?.querySelector(".shot")
    ?.getAnimations()
    .forEach((animation) => animation.cancel());
  document.body.classList.add("viewer-open");
  $("#viewerExitZone").inert = false;
  viewer.hidden = false;
  requestAnimationFrame(() => {
    if (!viewer.hidden) viewer.focus({ preventScroll: true });
  });
  /* 视频要等封面飞到落点附近再起播，所以这里先别自动播放 */
  const autoplay = !(item.kind === "video" && flightRect);
  showViewerItem({
    autoplay,
    deferVideoSource: !autoplay,
    liveDuringMorph: !!flightRect,
    autoplayLivePhoto: autoPlayLivePhotoEnabled,
    instantFilmstrip: true,
  });
  rememberViewerStageSize();
  viewer.classList.toggle("has-multi", state.items.length > 1);
  viewer.classList.remove("is-opening");
  void viewer.offsetWidth;
  viewer.classList.add("is-opening");
  setTimeout(() => viewer.classList.remove("is-opening"), VIEWER_ENTER_MS);

  if (flightRect && item.kind !== "video") {
    const stage = $("#viewerStage");
    const targetRect = viewerPhotoTargetRect(item, tile);
    stage.classList.add("is-morphing");
    const actualImg = $("#viewerPhoto img");
    const fullSrc = actualImg?.src || "";
    const clone = createMorphClone(
      thumbSrc,
      startRect,
      false,
      fullSrc,
      thumbImg,
    );
    if (isLivePhoto(item)) {
      const liveMark = document.createElement("span");
      liveMark.className = "viewer-live-button viewer-live-flight-mark";
      liveMark.innerHTML = viewerLiveMarkHTML();
      clone.appendChild(liveMark);
    }
    viewerMorphClone = clone;
    viewer.appendChild(clone);
    const morphFull = clone.querySelector(".morph-full");
    void clone.offsetWidth;
    /* 首帧就要守规矩：过渡层一挂上先按内容区裁好，不给滚出内容区的
       格子留一帧骑上工具栏 / 标题栏的空档。 */
    applyViewerOpenClip(clone, clone.getBoundingClientRect(), 0);
    placeMorphClone(clone, targetRect);
    clone.style.borderRadius = "0px";
    /* CSS 过渡和 setTimeout 是两个独立的时钟：过渡实际会在样式提交后的下一帧
       才开始，固定等 380ms 时经常还差最后一小段。那一下会露出过渡层和原图之间
       的一圈错位。这里改成逐帧等它真的落到目标位置，再把画面交给原图。 */
    let goal = targetRect;
    let syncedToImage = false;
    let stableFrames = 0;
    const started = performance.now();
    const reveal = () => {
      if (viewerMorphClone !== clone) return;
      /* 交接这一刻起画面交给舞台里的原图，它本来就被查看器裁着；
         过渡层若还挂着进场裁切，撤层时会看见上沿跳一下。 */
      clone.style.clipPath = "";
      /* 放大已经完成。先停用入场样式，避免解除遮挡时重新触发照片淡入。 */
      viewer.classList.remove("is-opening");
      stage.classList.remove("is-morphing");
      /* 先让真正的原图在同一位置画出来，两帧后再撤掉过渡层。
         这时两层尺寸已经完全一致，直接交接不会有残影；再做透明度淡出
         反而会让浏览器在中途按低分辨率重绘原图，看起来像柔焦闪一下。 */
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (viewerMorphClone !== clone) return;
          clone.remove();
          viewerMorphClone = null;
        });
      });
    };
    const tick = () => {
      if (viewerMorphClone !== clone) return;
      const ready =
        !!actualImg && actualImg.complete && actualImg.naturalWidth > 0;
      /* 过渡层里除了 600px 缩略图，还叠了一张原图；原图没接上就撤层，
         会先露出缩略图的柔焦，再变清楚，看起来就是最后闪一下。
         两层都就绪后再交接。 */
      const fullReady =
        !morphFull ||
        !morphFull.isConnected ||
        (morphFull.complete &&
          morphFull.naturalWidth > 0 &&
          morphFull.style.opacity === "1" &&
          getComputedStyle(morphFull).opacity === "1");
      if (ready && !syncedToImage) {
        const rect = actualImg.getBoundingClientRect();
        if (rect.width > 0) {
          const exact = rectSnapshot(rect);
          if (!morphRectMatches(exact, targetRect, 1)) {
            goal = exact;
            placeMorphClone(clone, goal);
          }
          syncedToImage = true;
        }
      }
      const painted = clone.getBoundingClientRect();
      applyViewerOpenClip(clone, painted, performance.now() - started);
      const settled = viewerOpenSettled(clone, painted, goal);
      stableFrames = settled ? stableFrames + 1 : 0;
      if (
        (ready && fullReady && stableFrames >= 2) ||
        performance.now() - started > 2500
      ) {
        reveal();
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  if (flightRect && item.kind === "video") {
    startVideoFlight(item, tile, flightRect, thumbSrc);
  }
}

function hidePhotoWallCrop() {
  photoWallCropSession = false;
  photoWallCropDrag = null;
  photoWallCropImageRect = null;
  photoWallCropConfirmed = false;
  photoWallCropConfirmAnim?.cancel();
  photoWallCropConfirmAnim = null;
  if (photoWallCropPositionFrame) {
    cancelAnimationFrame(photoWallCropPositionFrame);
    photoWallCropPositionFrame = 0;
  }
  const layer = $("#photoWallCropLayer");
  const frame = $("#photoWallCropFrame");
  layer?.setAttribute("hidden", "");
  layer?.setAttribute("aria-hidden", "true");
  frame?.classList.remove("is-visible", "is-confirming");
  $("#viewer").classList.remove("is-photo-wall-cropping");
}

function hidePhotoWallCropLater() {
  /* 等共享元素放大交接完成后再撤掉裁剪框，避免退出时先露出一个空框。 */
  const frame = $("#photoWallCropFrame");
  frame?.classList.remove("is-visible");
  $("#photoWallCropLayer")?.setAttribute("aria-hidden", "true");
  setTimeout(hidePhotoWallCrop, 240);
}

function layoutPhotoWallCropFrame() {
  photoWallCropPositionFrame = 0;
  if (!photoWallCropSession) return;
  const image = $("#viewerPhoto > img");
  const layer = $("#photoWallCropLayer");
  const frame = $("#photoWallCropFrame");
  if (!image || !layer || !frame || image.hidden) return;
  const imageRect = image.getBoundingClientRect();
  const layerRect = layer.getBoundingClientRect();
  if (
    imageRect.width < 2 ||
    imageRect.height < 2 ||
    layerRect.width < 2 ||
    layerRect.height < 2
  )
    return;
  const width = Math.min(imageRect.width, imageRect.height);
  const side = Math.min(
    width,
    Math.max(width * 0.5, width * photoWallCropFrameState.size),
  );
  const leftLimit = imageRect.left - layerRect.left;
  const topLimit = imageRect.top - layerRect.top;
  let centerX = leftLimit + photoWallCropFrameState.x * imageRect.width;
  let centerY = topLimit + photoWallCropFrameState.y * imageRect.height;
  centerX = Math.min(
    leftLimit + imageRect.width - side / 2,
    Math.max(leftLimit + side / 2, centerX),
  );
  centerY = Math.min(
    topLimit + imageRect.height - side / 2,
    Math.max(topLimit + side / 2, centerY),
  );
  const left = centerX - side / 2;
  const top = centerY - side / 2;
  frame.style.left = `${left}px`;
  frame.style.top = `${top}px`;
  frame.style.width = `${side}px`;
  frame.style.height = `${side}px`;
  photoWallCropFrameState = {
    ...photoWallCropFrameState,
    x: (centerX - leftLimit) / imageRect.width,
    y: (centerY - topLimit) / imageRect.height,
    size: side / width,
  };
  photoWallCropImageRect = {
    left: leftLimit,
    top: topLimit,
    width: imageRect.width,
    height: imageRect.height,
  };
}

function schedulePhotoWallCropLayout() {
  if (!photoWallCropSession) return;
  if (photoWallCropPositionFrame)
    cancelAnimationFrame(photoWallCropPositionFrame);
  photoWallCropPositionFrame = requestAnimationFrame(() => {
    layoutPhotoWallCropFrame();
    requestAnimationFrame(layoutPhotoWallCropFrame);
  });
}

function animateCropConfirmation(frame) {
  if (!frame) return null;
  const left = frame.offsetLeft;
  const top = frame.offsetTop;
  const width = frame.offsetWidth;
  const height = frame.offsetHeight;
  const barWidth = Math.min(44, Math.max(30, width * 0.24));
  const barHeight = 3;
  const targetLeft = left + (width - barWidth) / 2;
  const targetTop = top + (height - barHeight) / 2;
  const dotWidth = 18;
  const dotLeft = left + (width - dotWidth) / 2;
  frame.classList.add("is-confirming");
  return frame.animate(
    [
      {
        left: `${left}px`,
        top: `${top}px`,
        width: `${width}px`,
        height: `${height}px`,
        opacity: 1,
        borderRadius: "0px",
        offset: 0,
      },
      {
        left: `${targetLeft}px`,
        top: `${targetTop}px`,
        width: `${barWidth}px`,
        height: `${barHeight}px`,
        opacity: 0.9,
        borderRadius: "2px",
        offset: 0.62,
      },
      {
        left: `${dotLeft}px`,
        top: `${targetTop}px`,
        width: `${dotWidth}px`,
        height: "2px",
        opacity: 0.65,
        borderRadius: "1px",
        offset: 0.8,
      },
      {
        left: `${dotLeft}px`,
        top: `${targetTop}px`,
        width: `${dotWidth}px`,
        height: "2px",
        opacity: 0,
        borderRadius: "1px",
        offset: 1,
      },
    ],
    {
      duration: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? 1
        : 460,
      easing: "cubic-bezier(0.22, 0.72, 0.24, 1)",
      fill: "forwards",
    },
  );
}

function showPhotoWallCrop(item) {
  if (!photoWallCropSession || item?.kind !== "photo") {
    hidePhotoWallCrop();
    return;
  }
  photoWallCropConfirmed = false;
  photoWallCropConfirmAnim?.cancel();
  photoWallCropConfirmAnim = null;
  photoWallCropFrameState = photoWallCropForItem(item);
  photoWallCropOriginalState = { ...photoWallCropFrameState };
  const layer = $("#photoWallCropLayer");
  const frame = $("#photoWallCropFrame");
  $("#viewer").classList.add("is-photo-wall-cropping");
  layer.hidden = false;
  layer.setAttribute("aria-hidden", "false");
  frame.classList.remove("is-visible", "is-confirming");
  const image = $("#viewerPhoto > img");
  const reveal = () => {
    schedulePhotoWallCropLayout();
    setTimeout(() => {
      if (photoWallCropSession && $("#viewerPhoto > img") === image) {
        schedulePhotoWallCropLayout();
        frame.classList.add("is-visible");
      }
    }, 360);
  };
  if (image?.complete && image.naturalWidth > 0) reveal();
  else image?.addEventListener("load", reveal, { once: true });
}

async function savePhotoWallCrop(confirmation = null) {
  const item = state.items[viewerIndex];
  if (!item || item.kind !== "photo") return;
  try {
    const request = api("/api/photo-wall/crop", {
      method: "POST",
      body: JSON.stringify({
        itemId: item.id,
        x: photoWallCropFrameState.x,
        y: photoWallCropFrameState.y,
        size: photoWallCropFrameState.size,
      }),
    });
    const [result] = await Promise.all([
      request,
      confirmation?.finished.catch(() => {}),
    ]);
    item.photoWallCropX = result.crop.x;
    item.photoWallCropY = result.crop.y;
    item.photoWallCropSize = result.crop.size;
    item.photoWallCropUpdatedAt = result.crop.updatedAt;
    const tile = tileAt(viewerIndex);
    const image = tile?.querySelector("img");
    if (image) image.src = photoWallThumbUrl(item, 800);
    for (const album of state.photoWallAlbums) {
      if (album.coverItemId === item.id) {
        album.coverCrop = result.crop;
        const cardImage = document.querySelector(
          `.photo-wall-library-card[data-photo-wall-album="${album.id}"] img`,
        );
        if (cardImage) cardImage.src = photoWallAlbumCoverUrl(album, 400);
      }
    }
    photoWallCropConfirmed = true;
    photoWallCropFrameState = { ...result.crop };
    photoWallCropOriginalState = { ...result.crop };
    if (photoWallCropEntry === "context") {
      closeViewer();
    } else {
      const layer = $("#photoWallCropLayer");
      const frame = $("#photoWallCropFrame");
      photoWallCropConfirmAnim?.cancel();
      photoWallCropConfirmAnim = null;
      frame?.classList.remove("is-visible", "is-confirming");
      if (layer) layer.hidden = true;
      layer?.setAttribute("aria-hidden", "true");
    }
  } catch (err) {
    photoWallCropConfirmAnim?.cancel();
    photoWallCropConfirmAnim = null;
    const frame = $("#photoWallCropFrame");
    frame?.classList.remove("is-confirming");
    frame?.classList.add("is-visible");
    layoutPhotoWallCropFrame();
    alert(err.message);
  }
}

const photoWallCropFrameEl = $("#photoWallCropFrame");
const photoWallCropLayerEl = $("#photoWallCropLayer");

photoWallCropFrameEl?.addEventListener("click", (event) => {
  event.stopPropagation();
});

photoWallCropLayerEl?.addEventListener("click", (event) => {
  if (!photoWallCropSession) return;
  if (event.target.closest("#photoWallCropFrame")) return;
  const image = photoWallCropImageRect;
  const layerRect = photoWallCropLayerEl.getBoundingClientRect();
  const x = event.clientX - layerRect.left;
  const y = event.clientY - layerRect.top;
  if (
    !image ||
    x < image.left ||
    y < image.top ||
    x > image.left + image.width ||
    y > image.top + image.height
  ) {
    event.stopPropagation();
    closeViewer();
    return;
  }
  event.stopPropagation();
});

photoWallCropFrameEl?.addEventListener("pointerdown", (event) => {
  if (
    !photoWallCropSession ||
    event.button !== 0 ||
    photoWallCropFrameEl.classList.contains("is-confirming") ||
    event.target.closest(".photo-wall-crop-action")
  )
    return;
  event.preventDefault();
  const image = $("#viewerPhoto > img");
  if (!image) return;
  const rect = image.getBoundingClientRect();
  const layerRect = photoWallCropLayerEl.getBoundingClientRect();
  photoWallCropDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    x: photoWallCropFrameState.x,
    y: photoWallCropFrameState.y,
    imageLeft: rect.left - layerRect.left,
    imageTop: rect.top - layerRect.top,
    imageWidth: rect.width,
    imageHeight: rect.height,
    side:
      parseFloat(photoWallCropFrameEl.style.width) ||
      Math.min(rect.width, rect.height),
  };
  event.currentTarget.setPointerCapture?.(event.pointerId);
  photoWallCropFrameEl.classList.add("is-dragging");
});

photoWallCropFrameEl?.addEventListener("pointermove", (event) => {
  const drag = photoWallCropDrag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  const half = drag.side / 2;
  const x = Math.min(
    (drag.imageWidth - half) / drag.imageWidth,
    Math.max(half / drag.imageWidth, drag.x + dx / drag.imageWidth),
  );
  const y = Math.min(
    (drag.imageHeight - half) / drag.imageHeight,
    Math.max(half / drag.imageHeight, drag.y + dy / drag.imageHeight),
  );
  photoWallCropFrameState = { ...photoWallCropFrameState, x, y };
  photoWallCropConfirmed = false;
  layoutPhotoWallCropFrame();
});

const endPhotoWallCropDrag = (event) => {
  if (!photoWallCropDrag || photoWallCropDrag.pointerId !== event.pointerId)
    return;
  try {
    photoWallCropFrameEl.releasePointerCapture?.(event.pointerId);
  } catch {}
  photoWallCropDrag = null;
  photoWallCropFrameEl.classList.remove("is-dragging");
};
photoWallCropFrameEl?.addEventListener("pointerup", endPhotoWallCropDrag);
photoWallCropFrameEl?.addEventListener("pointercancel", endPhotoWallCropDrag);

photoWallCropLayerEl?.addEventListener(
  "wheel",
  (event) => {
    if (!photoWallCropSession || !photoWallCropImageRect) return;
    const layerRect = photoWallCropLayerEl.getBoundingClientRect();
    const x = event.clientX - layerRect.left;
    const y = event.clientY - layerRect.top;
    const image = photoWallCropImageRect;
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
    const current = photoWallCropFrameState.size * shortEdge;
    const next = Math.min(
      shortEdge,
      Math.max(shortEdge * 0.5, current * Math.exp(-event.deltaY * 0.0015)),
    );
    photoWallCropFrameState = {
      ...photoWallCropFrameState,
      size: next / shortEdge,
    };
    photoWallCropConfirmed = false;
    layoutPhotoWallCropFrame();
  },
  { passive: false },
);

$("#photoWallCropReset")?.addEventListener("click", (event) => {
  event.stopPropagation();
  photoWallCropFrameState = { x: 0.5, y: 0.5, size: 1 };
  photoWallCropConfirmed = false;
  layoutPhotoWallCropFrame();
});
$("#photoWallCropCurrent")?.addEventListener("click", (event) => {
  event.stopPropagation();
  photoWallCropFrameState = { ...photoWallCropOriginalState };
  photoWallCropConfirmed = false;
  layoutPhotoWallCropFrame();
});
$("#photoWallCropConfirm")?.addEventListener("click", (event) => {
  event.stopPropagation();
  photoWallCropConfirmAnim = animateCropConfirmation(photoWallCropFrameEl);
  void savePhotoWallCrop(photoWallCropConfirmAnim);
});
$("#photoWallCropCancel")?.addEventListener("click", (event) => {
  event.stopPropagation();
  closeViewer();
});
window.addEventListener("resize", schedulePhotoWallCropLayout);

function viewerRatingHTML(item) {
  if (item?.kind !== "photo") return "";
  const rating = normalizeItemRating(item.rating);
  return Array.from({ length: 5 }, (_, index) => {
    const value = index + 1;
    return `<button class="viewer-rating-star${value <= rating ? " is-filled" : ""}"
          type="button" data-viewer-rating="${value}"
          aria-label="设为 ${value} 星" aria-pressed="${value <= rating}">${ICON_STAR}</button>`;
  }).join("");
}

function syncViewerRating(
  item = state.items[viewerIndex],
  { pop = false } = {},
) {
  const rating = $("#viewerRating");
  if (!rating) return;
  const enabled =
    state.ratingMode &&
    item?.kind === "photo" &&
    !photoEditorOpen &&
    !photoWallCropSession;
  if (!syncRatingControlMode(rating, enabled)) {
    rating.innerHTML = "";
    delete rating.dataset.ratingSignature;
    return;
  }
  const value = normalizeItemRating(item.rating);
  const signature = `${item.id}:${value}`;
  if (rating.dataset.ratingSignature !== signature) {
    rating.innerHTML = viewerRatingHTML(item);
    rating.dataset.ratingSignature = signature;
  }
  rating.setAttribute("aria-label", `照片分类评级，当前 ${value} 星`);
  for (const button of rating.querySelectorAll("[data-viewer-rating]")) {
    const filled = Number(button.dataset.viewerRating) <= value;
    button.classList.toggle("is-filled", filled);
    button.setAttribute("aria-pressed", String(filled));
  }
  if (pop) {
    bounceRatingStar(rating, value);
  }
}

function updateRatingTile(tile, item) {
  if (!tile || !item) return;
  const rating = state.ratingMode ? normalizeItemRating(item.rating) : 0;
  tile.classList.toggle("has-rating", rating > 0);
  const shot = tile.querySelector(".shot");
  if (!shot) return;
  let badge = shot.querySelector(".tile-rating");
  if (!rating) {
    badge?.remove();
    return;
  }
  if (!badge) {
    badge = document.createElement("span");
    badge.className = "tile-rating";
    badge.setAttribute("role", "img");
    shot.insertBefore(badge, shot.querySelector(".tile-check"));
  }
  badge.innerHTML = ratingStarsMarkup(rating);
  badge.setAttribute("aria-label", `评分 ${rating} 星`);
}

function syncRatingTile(item, index = viewerIndex) {
  updateRatingTile(tileAt(index), item);
}

function syncRenderedRatingTiles() {
  for (const tile of document.querySelectorAll(
    "#content .photo-grid .tile[data-index]",
  )) {
    updateRatingTile(tile, state.items[Number(tile.dataset.index)]);
  }
}

async function saveFilmstripRating(value, { pop = true } = {}) {
  if (ratingInFlight) return;
  const index = filmstripCurrentIndex();
  const item = state.items[index];
  if (!state.filmstrip || !state.ratingMode || item?.kind !== "photo") {
    return;
  }
  const nextRating = normalizeItemRating(value);
  const previousRating = normalizeItemRating(item.rating);
  ratingInFlight = true;
  applyRatingState([item.id], nextRating);
  syncFilmstripRating(item, { pop });
  try {
    const savedRating = await saveItemRating([item.id], nextRating);
    applyRatingState([item.id], savedRating);
    if (filmstripCurrentItem()?.id === item.id) {
      syncFilmstripRating(item);
    }
  } catch (err) {
    applyRatingState([item.id], previousRating);
    if (filmstripCurrentItem()?.id === item.id) {
      syncFilmstripRating(item);
    }
    alert(err.message);
  } finally {
    ratingInFlight = false;
  }
}

async function saveViewerRating(value, { pop = true } = {}) {
  if (ratingInFlight) return;
  const item = state.items[viewerIndex];
  const viewer = $("#viewer");
  if (
    !item ||
    item.kind !== "photo" ||
    viewer.hidden ||
    viewer.classList.contains("is-closing")
  )
    return;
  const nextRating = normalizeItemRating(value);
  const previousRating = normalizeItemRating(item.rating);
  ratingInFlight = true;
  applyRatingState([item.id], nextRating);
  syncViewerRating(item, { pop });
  syncRatingTile(item);
  try {
    const savedRating = await saveItemRating([item.id], nextRating);
    applyRatingState([item.id], savedRating);
    syncViewerRating(item);
    syncRatingTile(item);
  } catch (err) {
    applyRatingState([item.id], previousRating);
    syncViewerRating(item);
    syncRatingTile(item);
    alert(err.message);
  } finally {
    ratingInFlight = false;
  }
}

function bindViewerRating(container) {
  if (!container || container.dataset.bound === "true") return;
  container.dataset.bound = "true";
  container.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
  });
  container.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const button = event.target.closest("[data-viewer-rating]");
    if (!button) return;
    void saveViewerRating(Number(button.dataset.viewerRating));
  });
  container.addEventListener("dblclick", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  container.addEventListener(
    "wheel",
    (event) => {
      event.stopPropagation();
    },
    { passive: true },
  );
  container.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
}

bindViewerRating($("#viewerRating"));

function bindViewerStepButton(button) {
  if (!button || button.dataset.bound === "true") return;
  button.dataset.bound = "true";
  button.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
  });
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    stepViewer(Number(button.dataset.viewerStep));
  });
  button.addEventListener("dblclick", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
}

for (const button of document.querySelectorAll("[data-viewer-step]")) {
  bindViewerStepButton(button);
}

/* ---------------------- 查看器大图缓存 ---------------------- */
/* 网格缩略图已经有磁盘、HTTP 和解码池三层缓存；查看器的大图原来仍走
   no-cache，并会在每次翻页时重新建 <img>。这里补上同一套生命周期：
   当前照片前后各留两张，在空闲时提前请求并真正 decode；同时按机器内存
   保留最近看过的完整节点。返回已看过的照片时直接把节点接回舞台，
   不重新请求、不重新解码，也不会再闪一次加载圈。 */
const VIEWER_IMAGE_CACHE_BASE_MB = 256;
const VIEWER_IMAGE_CACHE_MIN_MB = 96;
const VIEWER_IMAGE_CACHE_MAX_MB = 512;
const VIEWER_IMAGE_CACHE_MAX_ENTRIES = 12;
const VIEWER_IMAGE_WARM_RADIUS = 2;
const VIEWER_IMAGE_WARM_CONCURRENCY = 2;
const VIEWER_IMAGE_WARM_DELAY_MS = 80;
const VIEWER_IMAGE_WARM_TIMEOUT_MS = 15000;
const viewerImageCache = new Map();
const viewerImageWarmJobs = new Map();
let viewerImageCacheBytes = 0;
let viewerActiveImageKey = "";
let viewerImageWarmQueue = [];
let viewerImageWarmTimer = 0;

function viewerImageCacheBudgetBytes() {
  const memoryGb = Number(navigator.deviceMemory) || 8;
  const scale = Math.min(2, Math.max(0.5, memoryGb / 8));
  return (
    Math.min(
      VIEWER_IMAGE_CACHE_MAX_MB,
      Math.max(
        VIEWER_IMAGE_CACHE_MIN_MB,
        Math.round(VIEWER_IMAGE_CACHE_BASE_MB * scale),
      ),
    ) *
    1024 *
    1024
  );
}

const VIEWER_IMAGE_CACHE_BUDGET = viewerImageCacheBudgetBytes();

const viewerImageBytes = (img) =>
  (img?.naturalWidth || 0) * (img?.naturalHeight || 0) * 4;

function discardViewerImage(img) {
  if (!img) return;
  img.onload = null;
  img.onerror = null;
  img.removeAttribute("src");
}

function trimViewerImageCache(budget = VIEWER_IMAGE_CACHE_BUDGET) {
  const satisfied = () =>
    viewerImageCacheBytes <= budget &&
    viewerImageCache.size <= VIEWER_IMAGE_CACHE_MAX_ENTRIES;
  while (!satisfied()) {
    let victimKey = "";
    for (const [key, entry] of viewerImageCache) {
      if (entry.inUse || key === viewerActiveImageKey) continue;
      victimKey = key;
      break;
    }
    if (!victimKey) break;
    const entry = viewerImageCache.get(victimKey);
    viewerImageCache.delete(victimKey);
    viewerImageCacheBytes = Math.max(
      0,
      viewerImageCacheBytes - (Number(entry?.bytes) || 0),
    );
    discardViewerImage(entry?.img);
  }
}

function keepViewerImage(url, img) {
  if (
    !url ||
    url.startsWith("data:") ||
    !(img?.naturalWidth > 0 && img?.naturalHeight > 0)
  ) {
    return false;
  }
  const bytes = viewerImageBytes(img);
  const previous = viewerImageCache.get(url);
  if (previous) {
    viewerImageCache.delete(url);
    viewerImageCacheBytes = Math.max(
      0,
      viewerImageCacheBytes - (Number(previous.bytes) || 0),
    );
    if (previous.img !== img) discardViewerImage(previous.img);
  }
  img.onload = null;
  img.onerror = null;
  viewerImageCache.set(url, { img, bytes, inUse: false });
  viewerImageCacheBytes += bytes;
  trimViewerImageCache();
  return viewerImageCache.has(url);
}

function takeViewerImage(url) {
  const entry = url ? viewerImageCache.get(url) : null;
  if (
    !entry?.img ||
    !entry.img.complete ||
    !entry.img.naturalWidth ||
    !entry.img.naturalHeight
  ) {
    if (entry) {
      viewerImageCache.delete(url);
      viewerImageCacheBytes = Math.max(
        0,
        viewerImageCacheBytes - (Number(entry.bytes) || 0),
      );
      discardViewerImage(entry.img);
    }
    return null;
  }
  viewerImageCache.delete(url);
  viewerImageCache.set(url, entry);
  entry.inUse = true;
  viewerActiveImageKey = url;
  return entry.img;
}

function registerViewerImage(url, img) {
  if (!url || !img) return null;
  let entry = viewerImageCache.get(url);
  if (entry && entry.img !== img) {
    viewerImageCache.delete(url);
    viewerImageCacheBytes = Math.max(
      0,
      viewerImageCacheBytes - (Number(entry.bytes) || 0),
    );
    if (!entry.inUse) discardViewerImage(entry.img);
    entry = null;
  }
  if (!entry) {
    entry = { img, bytes: viewerImageBytes(img), inUse: true };
    viewerImageCache.set(url, entry);
    viewerImageCacheBytes += entry.bytes;
  } else {
    viewerImageCache.delete(url);
    viewerImageCache.set(url, entry);
    entry.inUse = true;
  }
  viewerActiveImageKey = url;
  trimViewerImageCache();
  return img;
}

function syncActiveViewerImageBytes(img) {
  const entry = viewerActiveImageKey
    ? viewerImageCache.get(viewerActiveImageKey)
    : null;
  if (!entry || entry.img !== img) return;
  const bytes = viewerImageBytes(img);
  if (bytes === entry.bytes) return;
  viewerImageCacheBytes = Math.max(
    0,
    viewerImageCacheBytes - (Number(entry.bytes) || 0) + bytes,
  );
  entry.bytes = bytes;
  trimViewerImageCache();
}

function releaseActiveViewerImage({ trim = true } = {}) {
  const entry = viewerActiveImageKey
    ? viewerImageCache.get(viewerActiveImageKey)
    : null;
  if (entry) entry.inUse = false;
  viewerActiveImageKey = "";
  if (trim) trimViewerImageCache();
}

let viewerWarmDirection = 1;

function viewerWarmLimit() {
  const item = state.items[viewerIndex];
  const bytes = Number(item?.width) * Number(item?.height) * 4;
  return state.rootImport || VIEWER_IMAGE_CACHE_BUDGET <= 128 * 1024 ** 2 ||
    bytes > VIEWER_IMAGE_CACHE_BUDGET / 3 ? 1 : VIEWER_IMAGE_WARM_CONCURRENCY;
}

function viewerImageWarmTargets() {
  const targets = [];
  const seen = new Set(viewerActiveImageKey ? [viewerActiveImageKey] : []);
  const radius = viewerWarmLimit() === 1 ? 1 : VIEWER_IMAGE_WARM_RADIUS;
  for (let distance = 1; distance <= radius; distance += 1) {
    for (const direction of [viewerWarmDirection, -viewerWarmDirection]) {
      const index = viewerIndex + direction * distance;
      if (index < 0 || index >= state.items.length) continue;
      const item = state.items[index];
      if (!item || item.kind === "video") continue;
      // Avoid decoding speculative frames that cannot fit in the cache.
      if (Number(item.width) * Number(item.height) * 4 > VIEWER_IMAGE_CACHE_BUDGET && viewerScreenUrl(item) === viewItemUrl(item)) continue;
      const url = viewerScreenUrl(item);
      if (seen.has(url)) continue;
      seen.add(url);
      targets.push(url);
    }
  }
  return targets;
}

function cancelViewerImageWarmJob(job) {
  if (!job || job.cancelled) return;
  job.cancelled = true;
  clearTimeout(job.timer);
  viewerImageWarmJobs.delete(job.url);
  discardViewerImage(job.img);
}

function stopViewerImageWarm() {
  clearTimeout(viewerImageWarmTimer);
  viewerImageWarmTimer = 0;
  viewerImageWarmQueue.length = 0;
  for (const job of [...viewerImageWarmJobs.values()]) {
    cancelViewerImageWarmJob(job);
  }
}

function pumpViewerImageWarm() {
  if (
    $("#viewer")?.hidden ||
    $("#viewer")?.classList.contains("is-closing") ||
    document.hidden
  ) {
    stopViewerImageWarm();
    return;
  }
  while (
    viewerImageWarmJobs.size < viewerWarmLimit() &&
    viewerImageWarmQueue.length
  ) {
    const url = viewerImageWarmQueue.shift();
    if (
      !url ||
      url === viewerActiveImageKey ||
      viewerImageCache.has(url) ||
      viewerImageWarmJobs.has(url)
    ) {
      continue;
    }
    const img = new Image();
    img.decoding = "async";
    img.fetchPriority = "low";
    const job = {
      url,
      img,
      cancelled: false,
      timer: 0,
    };
    const finish = () => {
      if (job.cancelled) return;
      clearTimeout(job.timer);
      viewerImageWarmJobs.delete(url);
      pumpViewerImageWarm();
    };
    img.onload = () => {
      const decoded =
        typeof img.decode === "function"
          ? img.decode().catch(() => {})
          : Promise.resolve();
      decoded.then(() => {
        if (job.cancelled || !viewerImageWarmTargets().includes(url)) {
          finish();
          return;
        }
        keepViewerImage(url, img);
        finish();
      });
    };
    img.onerror = finish;
    job.timer = window.setTimeout(() => {
      cancelViewerImageWarmJob(job);
      pumpViewerImageWarm();
    }, VIEWER_IMAGE_WARM_TIMEOUT_MS);
    viewerImageWarmJobs.set(url, job);
    img.src = url;
  }
}

function retargetViewerImageWarm() {
  viewerImageWarmTimer = 0;
  if ($("#viewer")?.hidden || $("#viewer")?.classList.contains("is-closing")) {
    stopViewerImageWarm();
    return;
  }
  const targets = viewerImageWarmTargets();
  const desired = new Set(targets);
  for (const job of [...viewerImageWarmJobs.values()]) {
    if (!desired.has(job.url)) cancelViewerImageWarmJob(job);
  }
  viewerImageWarmQueue = targets.filter(
    (url) => !viewerImageCache.has(url) && !viewerImageWarmJobs.has(url),
  );
  pumpViewerImageWarm();
}

function scheduleViewerImageWarm(delay = VIEWER_IMAGE_WARM_DELAY_MS) {
  if (viewerImageWarmTimer) return;
  viewerImageWarmTimer = window.setTimeout(
    retargetViewerImageWarm,
    Math.max(0, Number(delay) || 0),
  );
}

/* 查看器可能通过底部胶片直接跳到很远的一张。关闭时会落到那一格，
   所以停留稍久后把返回位置附近的 L0、标准网格图和已解码节点也备好。
   这样从大图缩回网格时，落点照片已经在 DOM 池里，不会先闪一块骨架。 */
const VIEWER_RETURN_GRID_RADIUS = 8;
const VIEWER_RETURN_GRID_DELAY_MS = 140;
let viewerReturnGridWarmTimer = 0;
let viewerReturnGridWarmSeq = 0;

function stopViewerReturnGridWarm() {
  clearTimeout(viewerReturnGridWarmTimer);
  viewerReturnGridWarmTimer = 0;
  viewerReturnGridWarmSeq += 1;
}

async function warmViewerReturnGrid(seq) {
  if (
    seq !== viewerReturnGridWarmSeq ||
    $("#viewer")?.hidden ||
    !canZoomGallery()
  ) {
    return;
  }
  const center = viewerIndex;
  const first = Math.max(0, center - VIEWER_RETURN_GRID_RADIUS);
  const last = Math.min(
    state.items.length - 1,
    center + VIEWER_RETURN_GRID_RADIUS,
  );
  const items = state.items.slice(first, last + 1);
  if (!items.length) return;
  const orderedItems = [
    state.items[center],
    ...items.filter((item) => item?.id !== state.items[center]?.id),
  ].filter(Boolean);
  const size = galleryThumbSizeForZoom();
  const standardUrls = orderedItems.map((item) =>
    itemThumbUrl(item, size, "inside"),
  );
  const lowResUrls = orderedItems.map((item) => thumbLowResUrl(item));
  await Promise.all([
    preloadGalleryAtlasPagesForItems(items),
    preloadImageUrls(standardUrls, {
      timeout: 4000,
      concurrency: 4,
      onLoaded: (img, url) => thumbPoolKeep(url, img),
    }),
    preloadImageUrls(lowResUrls, {
      timeout: 4000,
      concurrency: 4,
      onLoaded: (img, url) => thumbLowResKeep(url, img),
    }),
  ]).catch(() => {});
}

function scheduleViewerReturnGridWarm(delay = VIEWER_RETURN_GRID_DELAY_MS) {
  stopViewerReturnGridWarm();
  const seq = viewerReturnGridWarmSeq;
  viewerReturnGridWarmTimer = window.setTimeout(
    () => {
      viewerReturnGridWarmTimer = 0;
      void warmViewerReturnGrid(seq);
    },
    Math.max(0, Number(delay) || 0),
  );
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stopViewerImageWarm();
    stopViewerReturnGridWarm();
    trimViewerImageCache(Math.floor(VIEWER_IMAGE_CACHE_BUDGET / 4));
    return;
  }
  if (!$("#viewer")?.hidden) {
    scheduleViewerImageWarm(0);
    scheduleViewerReturnGridWarm(0);
  }
});

function showViewerItem(opts = {}) {
  wakeViewerTools();
  const item = state.items[viewerIndex];
  if (!item) return;
  releaseActiveViewerImage({ trim: false });
  cancelViewerLiveAutoplay();
  stopLiveMotion();
  if (viewerDateOpen) closeViewerDate({ immediate: true });
  if (viewerInfoOpen) closeViewerInfo({ immediate: true });
  const stage = $("#viewerStage");
  stage.dataset.mediaKind = item.kind;
  resetVideoCursorState();
  hideVideoControls();
  clearViewerVideoTimers();
  releaseViewerVideo(stage.querySelector("video"));
  if (item.kind === "video") {
    /* 视频一插进来就藏在封面下面。飞行打开时由 startVideoFlight 接管；
       翻页或键盘打开时用一张封面图顶住，等播过开场黑帧再交接。 */
    const cover = `<div class="viewer-photo viewer-video-cover">
      <img src="${openingPosterUrl(item)}" alt="" draggable="false"></div>`;
    stage.innerHTML = `<video class="is-video-waiting" preload="none"
      playsinline disablepictureinpicture disableremoteplayback
      controlslist="nodownload noplaybackrate noremoteplayback"></video>${cover}`;
    const video = stage.querySelector("video");
    video.loop = videoLoopEnabled && !autoPlayNextVideoEnabled;
    bindVideoControls(video);
    video.addEventListener("error", () => {
      if (
        !video.isConnected ||
        !stage.isConnected ||
        state.items[viewerIndex]?.id !== item.id
      ) {
        return;
      }
      if (
        video.dataset.viewerVideoSource === "original-crop" &&
        Number(item.editRevision) > 0
      ) {
        video.classList.add("is-video-waiting");
        void loadViewerVideoSource(video, item, { editedPreview: true }).then(
          (loaded) => {
            if (!loaded || !video.isConnected) return;
            stage.querySelector(".viewer-video-cover")?.remove();
            playViewerVideo(video);
          },
        );
        return;
      }
      if (
        video.dataset.viewerVideoSource !== "compatible" &&
        video.dataset.compatibilityAttempted !== String(item.id)
      ) {
        video.dataset.compatibilityAttempted = String(item.id);
        void loadCompatibleViewerVideo(video, item, stage, {
          autoplay: true,
        });
        return;
      }
      if (video.dataset.viewerVideoSource === "compatible") {
        if (["copy", "gpu"].includes(video.dataset.compatibilityEngine)) {
          void loadCompatibleViewerVideo(video, item, stage, { autoplay: true });
          return;
        }
        hideVideoControls();
        resetVideoCursorState();
        clearViewerMorph();
        stage.innerHTML = `<div class="viewer-fallback">
          <p>这个视频暂时无法播放</p>
          <button class="primary-btn" onclick="openInSystem(${item.id})">用系统播放器打开</button>
        </div>`;
      }
    });
    const beginVideo = async () => {
      const loaded = await loadViewerVideoSource(video, item);
      if (
        !loaded ||
        !video.isConnected ||
        state.items[viewerIndex]?.id !== item.id
      )
        return;
      if (opts.autoplay !== false) {
        revealViewerVideoWhenPlaying(
          video,
          stage.querySelector(".viewer-video-cover"),
        );
      }
    };
    if (opts.deferVideoSource !== true) void beginVideo();
    if (opts.autoplay === false && !opts.deferVideoSource) {
      const coverNode = stage.querySelector(".viewer-video-cover");
      video.addEventListener(
        "loadeddata",
        () => {
          if (!video.isConnected || state.items[viewerIndex]?.id !== item.id)
            return;
          video.classList.remove("is-video-waiting");
          coverNode?.remove();
        },
        { once: true },
      );
    }
  } else {
    const liveVideo = liveVideoId(item);
    const liveButton = liveVideo
      ? `<button class="viewer-live-button"
      id="viewerLiveButton" type="button" aria-label="播放实况照片"
      aria-pressed="false">${viewerLiveMarkHTML()}</button>`
      : "";
    /* 原图还在解码时，先用网格同款 600px 缩略图顶住画面：它通常已经
       在浏览器缓存里，落位尺寸按元数据先算好，原图就绪后再交叉淡出。
       这样翻页 / 键盘打开都不会先露一块空白舞台。 */
    stage.innerHTML = `<div class="viewer-photo" id="viewerPhoto">
      <img src="${viewerScreenUrl(item)}" alt="" decoding="async" fetchpriority="high">
      <img class="viewer-photo-poster" src="${itemThumbUrl(item, 600, "inside")}"
        alt="" aria-hidden="true" draggable="false">
      <span class="viewer-photo-loading" aria-hidden="true">${curveLoaderMarkup("circle", "fotora-curve-loader--compact")}</span>
      <button class="viewer-photo-retry" type="button" hidden>${esc(uiText("加载失败，点击重试"))}</button>
      ${
        liveVideo
          ? `<video class="viewer-live-video" src="${fileUrl(liveVideo)}"
        preload="auto" playsinline disablepictureinpicture disableremoteplayback></video>`
          : ""
      }
      ${liveButton}
    </div>`;
    hydrateCircleCurveLoaders();
    bindViewerLiveButton(stage.querySelector("#viewerLiveButton"));
    const motion = stage.querySelector(".viewer-live-video");
    if (motion) {
      /* 打开静态图时就把伴生视频装进缓存，悬停后只等首帧绘制，不临时整段加载。 */
      motion.load();
      motion.addEventListener("ended", () => stopLiveMotion());
      motion.addEventListener(
        "error",
        () => {
          stopLiveMotion();
          toast("这段实况视频的编码暂时无法播放");
        },
        { once: true },
      );
    }
    let image = stage.querySelector("#viewerPhoto > img");
    const cachedImage = takeViewerImage(viewerScreenUrl(item));
    if (cachedImage) {
      cachedImage.alt = "";
      cachedImage.draggable = false;
      cachedImage.decoding = "async";
      image.replaceWith(cachedImage);
      image = cachedImage;
    } else {
      registerViewerImage(viewerScreenUrl(item), image);
    }
    const poster = stage.querySelector(".viewer-photo-poster");
    const loadingMark = stage.querySelector(".viewer-photo-loading");
    const retryBtn = stage.querySelector(".viewer-photo-retry");
    fitViewerPosterToStage(poster, item);
    const stillCurrent = () =>
      !!image?.isConnected && state.items[viewerIndex]?.id === item.id;
    const fullDecoded = () =>
      !!image && image.complete && image.naturalWidth > 0;
    const posterDecoded = () =>
      !!poster &&
      poster.isConnected &&
      poster.complete &&
      poster.naturalWidth > 0;
    const syncViewerPhotoLoadState = () => {
      if (!stillCurrent()) return;
      const ready = fullDecoded();
      if (ready) syncActiveViewerImageBytes(image);
      if (ready && viewerZoom > 1.001) requestViewerDetail();
      loadingMark.hidden = ready || posterDecoded();
      if (!ready) return;
      retryBtn.hidden = true;
      if (poster.isConnected && !poster.classList.contains("is-hidden")) {
        poster.classList.add("is-hidden");
        window.setTimeout(() => {
          if (poster.isConnected && fullDecoded()) poster.remove();
        }, 320);
      }
    };
    poster.addEventListener("load", () => {
      /* 占位图解码后用自己转正过的宽高比再落一次位，修正元数据估位。 */
      if (stillCurrent() && !fullDecoded())
        fitViewerPosterToStage(poster, item);
      syncViewerPhotoLoadState();
    });
    poster.addEventListener("error", () => {
      if (poster.isConnected) poster.remove();
      syncViewerPhotoLoadState();
    });
    /* 单张读取失败只影响这一张：留住缩略图兜底，给出重试入口，
       不把错误冒泡成整窗异常。 */
    image.addEventListener("error", () => {
      if (!stillCurrent()) return;
      if (image.getAttribute("src")?.includes("/api/screen/")) {
        image.src = viewItemUrl(item);
        return;
      }
      loadingMark.hidden = true;
      retryBtn.hidden = false;
    });
    retryBtn.addEventListener("click", () => {
      if (!stillCurrent()) return;
      retryBtn.hidden = true;
      loadingMark.hidden = false;
      const attempt = Number(image.dataset.viewerRetryAttempt || 0) + 1;
      image.dataset.viewerRetryAttempt = String(attempt);
      const retryUrl = new URL(viewItemUrl(item), window.location.href);
      retryUrl.searchParams.set("retry", String(attempt));
      image.src = retryUrl.href;
    });
    const fitImage = () => {
      if (!stillCurrent()) return;
      fitViewerImageToStage(image);
      scheduleViewerLiveButtonPosition();
    };
    if (fullDecoded()) {
      fitImage();
      syncViewerPhotoLoadState();
    } else {
      image?.addEventListener(
        "load",
        () => {
          fitImage();
          syncViewerPhotoLoadState();
        },
        { once: true },
      );
    }
    syncViewerPhotoLoadState();
  }
  const liveButton = stage.querySelector("#viewerLiveButton");
  if (liveButton) {
    liveButton.hidden = !isLivePhoto(item);
    liveButton.classList.remove("is-visible");
    liveButton.classList.remove("is-playing");
    liveButton.setAttribute("aria-pressed", "false");
    liveButton.setAttribute("aria-label", "播放实况照片");
  }
  if (viewerLivePlaceTimer) {
    clearTimeout(viewerLivePlaceTimer);
    viewerLivePlaceTimer = 0;
  }
  if (viewerLiveRevealTimer) {
    clearTimeout(viewerLiveRevealTimer);
    viewerLiveRevealTimer = 0;
  }
  if (liveButton && !liveButton.hidden) {
    const image = $("#viewerPhoto img");
    image?.addEventListener("load", scheduleViewerLiveButtonPosition, {
      once: true,
    });
    scheduleViewerLiveButtonPosition();
    /* 共享元素飞入结束后图片的实际落点才稳定，再补一次精确定位。 */
    const itemId = item.id;
    viewerLivePlaceTimer = setTimeout(() => {
      viewerLivePlaceTimer = 0;
      if (state.items[viewerIndex]?.id === itemId)
        scheduleViewerLiveButtonPosition();
    }, 430);
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (opts.liveDuringMorph && !reduced) {
      /* 真正的标记在飞行层下面同步就位，等共享元素交接时它已经完全显现。 */
      liveButton.classList.add("is-visible", "is-entry-synced");
    } else {
      viewerLiveRevealTimer = setTimeout(
        () => {
          viewerLiveRevealTimer = 0;
          if (
            state.items[viewerIndex]?.id !== itemId ||
            !liveButton.isConnected
          )
            return;
          placeViewerLiveButton();
          requestAnimationFrame(() => {
            if (liveButton.isConnected && !liveButton.hidden) {
              liveButton.classList.add("is-visible");
            }
          });
        },
        reduced ? 0 : 180,
      );
    }
  }
  if (opts.autoplayLivePhoto === true && isLivePhoto(item)) {
    scheduleViewerLiveAutoplay(item.id, {
      delay: opts.liveDuringMorph ? 430 : 180,
    });
  }
  $("#viewerTitle").textContent = item.name;
  $("#viewerInfo").innerHTML = infoHTML(item);
  if (viewerInfoOpen) updateViewerInfoPopover(item);
  $("#viewerCounter").textContent = `${viewerIndex + 1}/${state.items.length}`;
  syncViewerFavorite(item);
  syncViewerRating(item);
  $("#viewer").classList.toggle("has-multi", state.items.length > 1);
  viewerRotation = 0;
  resetViewerZoom();
  setPinnedHover(item.id);
  syncViewerFilmstrip({
    scroll: true,
    instant: opts.instantFilmstrip === true,
  });
  if (viewerMapRestoreItems) {
    if (viewerMapContext === "locations") syncLocationsMapSelection(item.id);
    else if (viewerMapContext === "album") syncAlbumMapSelection(item.id);
  }
  if (photoWallCropSession && item.kind === "photo") {
    showPhotoWallCrop(item);
  }
  void refreshViewerEditButton(item);
  trimViewerImageCache();
  scheduleViewerImageWarm();
  scheduleViewerReturnGridWarm();
}

/* 视频封面层上的两样小东西：底部暗角和时长；不再生成播放三角。
   进场时先原样贴住卡片，再快速淡掉；退场时反过来，落回卡片前淡回来。 */
function addVideoChrome(clone, item) {
  const scrim = document.createElement("span");
  scrim.className = "flight-scrim";
  clone.appendChild(scrim);

  const duration = formatDuration(item.duration);
  if (duration) {
    const time = document.createElement("span");
    time.className = "tile-badge flight-chrome";
    time.textContent = duration;
    clone.appendChild(time);
  }
}

/* 退出瞬间把当前视频帧抓成快照。退出时用它直接缩回卡片，
   避免「当前帧 → 封面」的交叉淡化在点击那一刻闪一下。 */
function captureVideoFrame(video) {
  try {
    if (
      !video ||
      video.readyState < 2 ||
      !video.videoWidth ||
      !video.videoHeight
    )
      return "";
    const crop = viewerVideoCrop(video);
    /* offsetWidth / offsetHeight 不包含 CSS transform，正是退出层要复现的
       视频画面尺寸。旋转 90° 时 getBoundingClientRect() 的宽高已经互换，
       用它做画布会让抓到的画面横纵比例错误。 */
    const sourceWidth = Math.max(1, Math.round(video.offsetWidth * crop.w));
    const sourceHeight = Math.max(1, Math.round(video.offsetHeight * crop.h));
    /* 只用于缩回动画，不必保留 4K 尺寸；限制长边峰值，降低画布内存占用。 */
    const limit = Math.min(1, 1600 / Math.max(sourceWidth, sourceHeight));
    const width = Math.max(1, Math.round(sourceWidth * limit));
    const height = Math.max(1, Math.round(sourceHeight * limit));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    /* 快照只保留查看器真正显示的裁剪区域，退场时不会先闪出完整视频。 */
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    const sourceCropX = video.videoWidth * crop.x;
    const sourceCropY = video.videoHeight * crop.y;
    const sourceCropWidth = video.videoWidth * crop.w;
    const sourceCropHeight = video.videoHeight * crop.h;
    ctx.drawImage(
      video,
      sourceCropX,
      sourceCropY,
      sourceCropWidth,
      sourceCropHeight,
      0,
      0,
      width,
      height,
    );
    return canvas;
  } catch {
    return "";
  }
}

/* 视频的进场：封面层照照片那套从缩略图飞到落点，真正的 <video> 在底下
   安静地加载；飞到约 3/4 路程时起播，等首帧真的画出来再让封面淡出。
   这样飞行途中看不到黑块，落位时也不会「点完愣一下」才动。 */
function startVideoFlight(item, tile, startRect, thumbSrc) {
  const viewer = $("#viewer");
  const stage = $("#viewerStage");
  const video = stage.querySelector("video");
  if (!video) return;

  const targetRect = viewerPhotoTargetRect(item, tile);
  stage.classList.add("is-morphing");
  video.classList.add("is-video-waiting");

  /* 落点处用视频真正开始播放的那一帧当封面；还没回来时 600 缩略图先顶着。
     两张图内容一致，交接时不会从 1 秒处的封面跳到开场画面。 */
  const clone = createMorphClone(
    thumbSrc,
    startRect,
    false,
    openingPosterUrl(item),
    tile?.querySelector("img"),
  );
  const openingPoster = clone.querySelector(".morph-full");
  clone.classList.add("is-video-flight");
  addVideoChrome(clone, item);
  viewerMorphClone = clone;
  viewer.appendChild(clone);
  void clone.offsetWidth;
  /* 与照片进场同一条规矩：封面层挂上就先裁好，再启动放大。 */
  applyViewerOpenClip(clone, clone.getBoundingClientRect(), 0);
  /* 先让「还在缩略图原位」的这一帧真正画出来，下一帧再启动放大。
     否则首帧偶尔会已经落在半路上，看起来像从卡片直接跳到了大图。 */
  requestAnimationFrame(() => {
    if (viewerMorphClone !== clone) return;
    placeMorphClone(clone, targetRect);
    clone.style.borderRadius = "0px";
  });

  /* 先让封面独自飞完，再装入视频源并起播，避开首帧解码和合成动画抢线程。 */
  viewerVideoTimers.push(
    setTimeout(() => {
      if (viewerMorphClone !== clone) return;
      void loadViewerVideoSource(video, item);
    }, VIDEO_SOURCE_DELAY),
  );

  let goal = targetRect;
  let synced = false;
  let stableFrames = 0;
  let bufferingShown = false;
  let openingReadyAt = 0;
  const started = performance.now();
  if (!openingPoster || openingPoster.complete) {
    openingReadyAt = performance.now();
  } else {
    const markOpeningReady = () => {
      openingReadyAt = performance.now();
    };
    openingPoster.addEventListener("load", markOpeningReady, { once: true });
    openingPoster.addEventListener("error", markOpeningReady, { once: true });
  }

  const reveal = () => {
    if (viewerMorphClone !== clone) return;
    /* 交接后画面交给舞台里的 <video>，过渡层不该再带着裁切撤场。 */
    clone.style.clipPath = "";
    stage.querySelector(".viewer-video-cover")?.remove();
    stage.classList.remove("is-morphing");
    video.classList.remove("is-video-waiting");
    /* 视频先在仍然不透明的封面下面露出来；确认画上一帧后，
       再单独把封面淡掉。这样既不会在终点提前看到播放器，也不会闪白。 */
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (viewerMorphClone !== clone) return;
        /* 新加载的视频已停在首帧，直接播放，避免在封面淡出时再次寻址。 */
        playViewerVideo(video);
        clone.classList.add("is-video-arrived");
        setTimeout(() => {
          if (viewerMorphClone !== clone) return;
          clone.remove();
          viewerMorphClone = null;
          scheduleVideoCursorIdleHide();
        }, 220);
      }),
    );
  };

  const tick = () => {
    if (viewerMorphClone !== clone) return;
    /* 以真正视频元素的落点为准：封面层和它差一点点都会在交接时露边 */
    if (!synced) {
      const rect = video.getBoundingClientRect();
      if (rect.width > 0 && video.readyState >= 1) {
        const exact = rectSnapshot(rect);
        if (!morphRectMatches(exact, targetRect, 1)) {
          goal = exact;
          placeMorphClone(clone, goal);
        }
        synced = true;
      }
    }
    const painted = clone.getBoundingClientRect();
    applyViewerOpenClip(clone, painted, performance.now() - started);
    const settled = viewerOpenSettled(clone, painted, goal);
    stableFrames = settled ? stableFrames + 1 : 0;
    const elapsed = performance.now() - started;
    /* 封面落稳、首帧可用后才交接。 */
    const openingPainted =
      openingReadyAt > 0 && performance.now() - openingReadyAt > 90;
    if (stableFrames >= 2 && video.readyState >= 2 && openingPainted) {
      reveal();
      return;
    }
    /* 已经落位但视频还没出画：封面继续顶着，过一会儿给个加载提示 */
    if (stableFrames >= 2 && elapsed > 900 && !bufferingShown) {
      bufferingShown = true;
      const loader = document.createElement("span");
      loader.className = "viewer-buffer-loader";
      loader.setAttribute("aria-hidden", "true");
      loader.innerHTML = curveLoaderMarkup("circle");
      clone.appendChild(loader);
      hydrateCircleCurveLoaders();
      clone.classList.add("is-video-buffering");
    }
    /* 编码不支持等极端情况别一直卡着封面，交还原生控件让用户看到反馈 */
    if (elapsed > 2400) {
      reveal();
      return;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function flashViewerSwitch() {
  const viewer = $("#viewer");
  viewer.classList.remove("is-switching");
  void viewer.offsetWidth;
  viewer.classList.add("is-switching");
  setTimeout(() => viewer.classList.remove("is-switching"), 260);
}

const VIEWER_PHOTO_SWITCH_MS = 145;
const VIEWER_REDUCED_PHOTO_SWITCH_MS = 80;
const VIEWER_PHOTO_SWITCH_EASING = "cubic-bezier(0.22, 0.72, 0.24, 1)";

function captureViewerPhotoSwitchLayer(nextItem) {
  const currentItem = state.items[viewerIndex];
  if (currentItem?.kind !== "photo" || nextItem?.kind !== "photo") return null;
  const photo = $("#viewerPhoto");
  const stage = $("#viewerStage");
  if (!photo || !stage) return null;
  const stageRect = stage.getBoundingClientRect();
  if (stageRect.width < 1 || stageRect.height < 1) return null;
  const layer = photo.cloneNode(true);
  layer.removeAttribute("id");
  layer
    .querySelectorAll(
      ".viewer-live-video, .viewer-live-button, .viewer-photo-loading, .viewer-photo-retry",
    )
    .forEach((node) => node.remove());
  layer.classList.add("viewer-photo-switch-out");
  layer.classList.remove("is-live-playing", "is-panning");
  layer.style.position = "fixed";
  layer.style.left = `${stageRect.left}px`;
  layer.style.top = `${stageRect.top}px`;
  layer.style.width = `${stageRect.width}px`;
  layer.style.height = `${stageRect.height}px`;
  layer.style.margin = "0";
  const currentStyle = getComputedStyle(photo);
  layer.style.opacity = currentStyle.opacity;
  layer.style.transform = currentStyle.transform;
  layer.style.transformOrigin = currentStyle.transformOrigin;
  layer.style.transition = "none";
  $("#viewer").appendChild(layer);
  return layer;
}

function clearViewerPhotoSwitchLayers() {
  clearViewerSwitchHold();
  document
    .querySelectorAll(".viewer-photo-switch-out")
    .forEach((layer) => layer.remove());
}

function ensureContentTileRendered(index) {
  const existing = tileAt(index);
  if (existing) return existing;
  const batch = progressivePhotoGridBatch;
  if (!batch) return null;
  for (const spec of batch.grids) {
    const position = spec.entries.findIndex(
      (entry) => entry.index === Number(index),
    );
    if (position < 0) continue;
    while (spec.next <= position) {
      if (!appendProgressivePhotoGridChunk(spec)) return null;
    }
    return tileAt(index);
  }
  return null;
}

/* 翻页时新图还没解码完，就先留住旧画面：等原图或占位缩略图任一能画了
   再交叉淡化，最多等 700ms，坏图也不会把上一张永远冻住。快速连按方向键
   时，上一次等待会被干净取消，不叠层、不闪空。 */
const VIEWER_SWITCH_HOLD_MAX_MS = 700;
let viewerSwitchHold = null;

function clearViewerSwitchHold() {
  if (!viewerSwitchHold) return;
  clearTimeout(viewerSwitchHold.timer);
  viewerSwitchHold.cleanup();
  viewerSwitchHold = null;
}

function viewerPhotoVisualReady(photo) {
  if (!photo) return false;
  const full = photo.querySelector(":scope > img:not(.viewer-photo-poster)");
  if (full?.complete && full.naturalWidth > 0) return true;
  const poster = photo.querySelector(".viewer-photo-poster");
  return !!poster && poster.complete && poster.naturalWidth > 0;
}

function runViewerSwitchCrossfade(outgoing, incoming) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const duration = reduced
    ? VIEWER_REDUCED_PHOTO_SWITCH_MS
    : VIEWER_PHOTO_SWITCH_MS;
  const startOpacity = Number(getComputedStyle(outgoing).opacity);
  const outgoingAnimation = outgoing.animate(
    [
      { opacity: Number.isFinite(startOpacity) ? startOpacity : 1 },
      { opacity: 0 },
    ],
    {
      duration,
      easing: VIEWER_PHOTO_SWITCH_EASING,
      fill: "forwards",
    },
  );
  const incomingAnimation = incoming.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration,
    easing: VIEWER_PHOTO_SWITCH_EASING,
    fill: "both",
  });
  Promise.allSettled([
    outgoingAnimation.finished,
    incomingAnimation.finished,
  ]).then(() => {
    outgoing.remove();
    incomingAnimation.cancel();
  });
}

function crossfadeViewerPhotoSwitch(outgoing) {
  const incoming = $("#viewerPhoto");
  if (!outgoing) return false;
  if (!incoming) {
    outgoing.remove();
    return false;
  }
  if (viewerPhotoVisualReady(incoming)) {
    runViewerSwitchCrossfade(outgoing, incoming);
    return true;
  }
  const itemId = state.items[viewerIndex]?.id;
  const full = incoming.querySelector(":scope > img:not(.viewer-photo-poster)");
  const poster = incoming.querySelector(".viewer-photo-poster");
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    clearViewerSwitchHold();
    if (!outgoing.isConnected) return;
    if (
      state.items[viewerIndex]?.id !== itemId ||
      $("#viewerPhoto") !== incoming
    ) {
      outgoing.remove();
      return;
    }
    runViewerSwitchCrossfade(outgoing, incoming);
  };
  const onMaybeReady = () => {
    if (viewerPhotoVisualReady(incoming)) finish();
  };
  full?.addEventListener("load", onMaybeReady);
  full?.addEventListener("error", finish);
  poster?.addEventListener("load", onMaybeReady);
  poster?.addEventListener("error", onMaybeReady);
  const timer = window.setTimeout(finish, VIEWER_SWITCH_HOLD_MAX_MS);
  viewerSwitchHold = {
    timer,
    cleanup: () => {
      full?.removeEventListener("load", onMaybeReady);
      full?.removeEventListener("error", finish);
      poster?.removeEventListener("load", onMaybeReady);
      poster?.removeEventListener("error", onMaybeReady);
    },
  };
  return true;
}

function transitionViewerItem(next, { anchorZoom = false } = {}) {
  cancelViewerSteps();
  if(next===0 || next===state.items.length-1)viewerEdge(next);
  else $("#viewer .ft-edge")?.remove();
  $("#viewer").classList.remove("is-switching");
  clearViewerPhotoSwitchLayers();
  const outgoing = captureViewerPhotoSwitchLayer(state.items[next]);
  clearViewerMorph();
  viewerWarmDirection = next === viewerIndex - 1 || (viewerIndex === 0 && next > 1) ? -1 : 1;
  viewerIndex = next;
  state.cursor = next;
  const item = state.items[next];
  if (anchorZoom && item) state.zoomAnchorId = item.id;
  const scale=keepViewerZoom && item?.kind==="photo" && $("#viewerPhoto") ? viewerZoom : 1;
  showViewerItem();
  if(scale!==1)setViewerZoom(scale);
  if (!crossfadeViewerPhotoSwitch(outgoing)) flashViewerSwitch();
}

function stepViewer(delta) {
  const count = state.items.length;
  if(count<2){viewerEdge(0);return}
  const current = viewerIndex >= 0 && viewerIndex < count ? viewerIndex : 0;
  const next = (current + delta + count) % count;

  transitionViewerItem(next);
}

function syncViewerFavorite(item = state.items[viewerIndex]) {
  const el = $("#viewerFavorite");
  if (!el) return;
  el.hidden = !item?.favorite;
  if (item?.favorite && !el.firstElementChild)
    el.innerHTML = ICON_FAVORITE_LINE;
}

/* 大图里改了收藏，背后的网格也立刻换掉这颗爱心；不用整页重绘，
   以免破坏正在播放的视频和查看器位置。 */
function syncFavoriteTile(item, index = viewerIndex) {
  const tile = tileAt(index);
  if (!tile) return;
  tile.classList.toggle("is-favorite", !!item.favorite);
  const shot = tile.querySelector(".shot");
  if (!shot) return;
  let heart = shot.querySelector(".tile-heart");
  if (!item.favorite) {
    heart?.remove();
    return;
  }
  if (heart) return;
  heart = document.createElement("span");
  heart.className = "tile-heart";
  heart.innerHTML = ICON_FAVORITES;
  shot.insertBefore(heart, shot.querySelector(".tile-check"));
}

let viewerNeedsFavoritesRefresh = false;
async function refreshFavoritesAfterViewer() {
  if (!viewerNeedsFavoritesRefresh) return;
  viewerNeedsFavoritesRefresh = false;
  try {
    await loadFavorites();
    if (await navigateFromEmptyFavorites()) return;
    render();
  } catch {}
}

async function toggleViewerFavorite() {
  if (favoriteInFlight) return;
  const item = state.items[viewerIndex];
  const viewer = $("#viewer");
  if (!item || viewer.hidden || viewer.classList.contains("is-closing")) return;
  const makeFavorite = !item.favorite;
  favoriteInFlight = true;
  try {
    const changed = await saveFavorite([item.id], makeFavorite);
    syncViewerFavorite(item);
    syncFavoriteTile(item);
    if (state.activeId === "favorites" && !makeFavorite && changed.size) {
      viewerNeedsFavoritesRefresh = true;
    }
  } catch (err) {
    alert(err.message);
  } finally {
    favoriteInFlight = false;
  }
}

function showViewerAt(index) {
  if (index < 0 || index >= state.items.length) return;
  transitionViewerItem(index, { anchorZoom: true });
  if (state.filmstrip) syncFilmstripView();
}

/* ------------------ 退出飞行：照片一路跟着自己的格子 ------------------
   缩回动画的终点，是点关闭那一刻量到的格子位置。可飞行途中图库照样能滚
   （前 220ms 查看器还盖在上面，由它把滚轮转发下去；之后交还原生滚动），
   格子一移动，飞行层就会落在早已不存在的旧位置上。

   这里不去重设过渡终点：left/top 的过渡一旦改终点就会按整段 0.4s 重新
   计时，每帧改一次就永远追不上滚动。改成保留原有缓动不动，另加一层不参与
   过渡的 transform 补偿格子的实时位移——补偿是逐帧精确的，滚多快都跟得住，
   缓动曲线和落位手感也一点没变。 */
const VIEWER_RETURN_SETTLE_FRAMES = 2;
/* 落位后飞行层还要淡出约 150ms。这段时间继续跟着格子平移，
   否则残影会钉在旧位置，滚动时看起来像拖了一条尾巴。 */
const VIEWER_RETURN_LINGER_MS = 170;
/* 追不上时的兜底：超过这个时长就不再等缓动，直接按当前状态收尾。 */
const VIEWER_RETURN_DEADLINE_MS = 900;

/* 查看器淡出的 220ms 里它仍铺满窗口、会吃掉滚轮。
   正在关闭时不再拦，图库那套滚轮平滑照常工作。 */
function viewerBlocksGalleryWheel() {
  const viewer = $("#viewer");
  return !!viewer && !viewer.hidden && !viewer.classList.contains("is-closing");
}

/* 格子被虚拟列表回收时，仍能按布局盒算出它此刻该在屏幕的哪个位置。 */
/* 和图库 CSS 一致：只有原始比例网格在格子内居中留白。
   img 即使还未解码，也已由 --ar 决定尺寸。虚拟格子用相同的 contain 规则。 */
function viewerReturnMediaRect(grid, box, item, tile = null) {
  if (!grid?.matches(".original:not(.gallery-square):not(.photo-layout-justified):not(.photo-layout-masonry)"))
    return rectSnapshot(box);
  const image = tile?.querySelector(".crop > img");
  const rect = image?.getBoundingClientRect();
  if (rect?.width > 0 && rect.height > 0) return rectSnapshot(rect);
  const aspect = Number(tile?.style.getPropertyValue("--ar")) ||
    Number(item?.width) / Number(item?.height);
  const fit = viewerContainBox(aspect, 1, box.width, box.height);
  if (!fit) return rectSnapshot(box);
  return { ...fit, left: box.left + fit.left, top: box.top + fit.top };
}

function viewerReturnLayoutRect(index) {
  try {
    const found = virtualPhotoLayoutForIndex(index);
    if (!found) return null;
    const gridRect = found.grid.getBoundingClientRect();
    return viewerReturnMediaRect(found.grid, {
      left: gridRect.left + found.box.x,
      top: gridRect.top + found.box.y,
      width: found.box.width,
      height: found.box.height,
    }, state.items[index]);
  } catch {
    return null;
  }
}

/* 目标认 itemId，不认下标：飞行途中列表若被重新排序，同一张照片的下标会变，
   认 id 才能一直跟着它自己那一格。 */
function createViewerReturnTarget(item, index) {
  const itemId = item?.id == null ? null : Number(item.id);
  const fallbackIndex = Number(index);
  /* 大图库有几万项，逐帧全表找下标太贵；先信上一次的下标，
     只有那张照片真的换了位置（列表重排）才重新扫一遍。 */
  let cachedIndex = fallbackIndex;
  const target = {
    itemId,
    /* 最近一次量到的格子节点，同一帧里其它步骤直接复用，省一次 DOM 查询。 */
    node: null,
    index() {
      if (itemId == null) return fallbackIndex;
      if (Number(state.items[cachedIndex]?.id) === itemId) return cachedIndex;
      const found = state.items.findIndex((it) => Number(it?.id) === itemId);
      cachedIndex = found >= 0 ? found : fallbackIndex;
      return cachedIndex;
    },
    tile() {
      const node = document.querySelector(
        `.photo-grid .tile[data-index="${target.index()}"]`,
      );
      target.node = node;
      return node;
    },
    /* 优先量真实格子（等比布局下要量内层 img 才算得准）；
       量不到再退回布局盒。全程只读，不会顺手把格子造出来。 */
    resolve() {
      const node = target.tile();
      if (node) {
        const crop = node.querySelector(".crop") || node;
        const box = crop.getBoundingClientRect();
        if (box.width > 0 && box.height > 0)
          return viewerReturnMediaRect(node.closest(".photo-grid"), box, item, node);
      }
      return viewerReturnLayoutRect(target.index());
    },
  };
  return target;
}

/* 飞行途中虚拟列表会回收并重建格子，重建出来的那张不带 is-viewer-source，
   于是会在飞行层下面提前露出来，变成两张图。每帧把它补回去。 */
function syncViewerReturnSourceTile(target) {
  const tile = target?.node || target?.tile?.();
  if (!tile || tile.classList.contains("is-viewer-source")) return;
  document
    .querySelectorAll(".photo-grid .tile.is-viewer-source")
    .forEach((other) => other.classList.remove("is-viewer-source"));
  tile.classList.add("is-viewer-source");
}

function applyViewerReturnOffset(flight, rect, { resize = true } = {}) {
  const base = flight.base;
  const layer = flight.layer;
  if (!base || !rect) return;
  const dx = rect.left - base.left;
  const dy = rect.top - base.top;
  if (resize) {
    /* 尺寸变了（切布局、窗口缩放）没法用位移补偿，
       只能重设一次终点，让原有缓动自己追过去。 */
    if (Math.abs(rect.width - base.width) > 0.25 || Math.abs(rect.height - base.height) > 0.25) {
      flight.base = rect;
      layer.style.transform = "";
      flight.place(layer, rect);
      return;
    }
  }
  if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
    if (layer.style.transform) layer.style.transform = "";
    return;
  }
  const offset = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0)`;
  if (flight.lastOffset !== offset || !layer.style.transform) {
    layer.style.transform = offset;
    flight.lastOffset = offset;
  }
}

/* 飞回的照片要和图库格子守同一条规矩：只在内容区里露脸。
   飞行层挂在 body 上、position: fixed，逃出了 .main 的 overflow 裁切，
   目标格子一旦被滚到内容区外，照片就会骑在工具栏 / 标题栏上面，
   看起来像飞出窗口。这里按 #content 的可见范围逐帧裁切：格子从工具栏
   下面滑出去消失，照片也跟着从同一条边滑出去被盖住。
   开场交接的 220ms 里查看器还铺满窗口，大图本来就可能压到内容区上沿，
   那一段不裁；交接完成、或目标格子已经出界时才开始裁。 */
const VIEWER_RETURN_CLIP_AFTER_MS = 220;

function viewerReturnClipInset(flight, painted, targetRect, elapsed) {
  const content = $("#content");
  if (!content) return "";
  const box = content.getBoundingClientRect();
  const targetOut =
    !targetRect ||
    targetRect.top < box.top - 1 ||
    targetRect.top + targetRect.height > box.bottom + 1 ||
    targetRect.left < box.left - 1 ||
    targetRect.left + targetRect.width > box.right + 1;
  if (!flight.clipped && !targetOut && elapsed < VIEWER_RETURN_CLIP_AFTER_MS)
    return "";
  flight.clipped = true;
  /* inset 相对元素自身边框盒、并跟随它的 transform 一起变换，
     所以直接用含补偿的实际位置往回量四边即可。 */
  const top = Math.max(0, box.top - painted.top);
  const right = Math.max(0, painted.right - box.right);
  const bottom = Math.max(0, painted.bottom - box.bottom);
  const left = Math.max(0, box.left - painted.left);
  if (top < 0.5 && right < 0.5 && bottom < 0.5 && left < 0.5) return "";
  return `inset(${top.toFixed(1)}px ${right.toFixed(1)}px ${bottom.toFixed(1)}px ${left.toFixed(1)}px)`;
}

/* 返回层高于整个图库。只在它盖住按钮的部分绘制副本，跟随窗口坐标，
   让收缩中的照片从按钮下方经过。副本随返回层一起淡出、销毁。 */
function finishReturnToolbar(flight) {
  for (const animation of flight.toolbarFades || []) animation.cancel();
  flight.toolbarFades = null;
  if (flight.toolbarCopy) flight.toolbarCopy.style.opacity = "1";
}

function updateReturnToolbar(flight, painted, elapsed) {
  if (flight.toolbarCopy === undefined) {
    flight.toolbarCopy = null;
    if (!document.documentElement.classList.contains("transparent-titlebar") ||
        matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const bar = document.querySelector(".main > .toolbar");
    if (!bar || getComputedStyle(bar).visibility !== "visible") return;
    const bounds = bar.getBoundingClientRect();
    if (!bounds.height) return;
    flight.toolbarFades = [];
    const overlay = document.createElement("div");
    overlay.inert = true;
    overlay.setAttribute("aria-hidden", "true");
    overlay.style.cssText = "position:absolute;inset:0;pointer-events:none;z-index:5";
    const controls = document.querySelectorAll(
      ".sidebar-rail-is-collapsed #sidebarRailBtn, #toolbarLeftZone .library-time-modes, #toolbarRightZone button",
    );
    for (const control of controls) {
      const rect = control.getBoundingClientRect();
      const style = getComputedStyle(control);
      if (!rect.width || !rect.height || style.visibility !== "visible" ||
          Number(style.opacity) === 0) continue;
      const copy = control.cloneNode(true);
      // 保留图标的状态样式，避免副本与真实按钮共用 DOM id。
      if (control.id) copy.dataset.returnControl = control.id;
      copy.removeAttribute("id");
      copy.querySelectorAll("[id]").forEach(node => node.removeAttribute("id"));
      for (const prop of ["background", "backdrop-filter", "box-shadow", "color",
        "border", "border-radius", "font", "padding", "display", "opacity"]) {
        copy.style.setProperty(prop, style.getPropertyValue(prop));
      }
      Object.assign(copy.style, {
        position: "absolute", left: rect.left + "px", top: rect.top + "px",
        width: rect.width + "px", height: rect.height + "px", margin: "0",
        transform: "none", transition: "none", pointerEvents: "none",
      });
      overlay.appendChild(copy);
      // 真实按钮和照片内的部分使用相同透明度，避免照片边缘把按钮切成两半。
      const fade = control.animate(
        [{ opacity: 0 }, { opacity: Number(style.opacity) }],
        { duration: 1000, fill: "both" },
      );
      fade.pause();
      flight.toolbarFades.push(fade);
    }
    if (!overlay.childElementCount) return;
    flight.layer.appendChild(overlay);
    flight.toolbarCopy = overlay;
  }
  const overlay = flight.toolbarCopy;
  if (!overlay) return;
  if (flight.toolbarFades) {
    // 跟随照片实际缩小的幅度，时间下限兼顾尺寸相近的照片和掉帧。
    const start = flight.toolbarStart ??= Math.hypot(painted.width, painted.height);
    const end = Math.hypot(flight.rect.width, flight.rect.height);
    const size = Math.hypot(painted.width, painted.height);
    const shrink = start > end + 8 ? (start - size) / (start - end) : 0;
    const time = Math.min(1, Math.max(0, (elapsed - 55) / 205));
    const motion = Math.min(1, Math.max(0, (shrink - 0.35) / 0.65));
    // 快速缩回时也要给背景留出淡出的时间。
    const t = time + 0.35 * time * Math.max(0, motion - time);
    const opacity = Math.max(flight.toolbarOpacity || 0, t * t * (3 - 2 * t));
    flight.toolbarOpacity = opacity;
    overlay.style.opacity = String(opacity);
    for (const fade of flight.toolbarFades) fade.currentTime = opacity * 1000;
    if (t === 1) finishReturnToolbar(flight);
  }
  overlay.style.transform = `translate3d(${-painted.left}px,${-painted.top}px,0)`;
}

function applyViewerReturnClip(flight, painted, targetRect, elapsed) {
  const clip = viewerReturnClipInset(flight, painted, targetRect, elapsed);
  if (flight.layer.style.clipPath !== clip) flight.layer.style.clipPath = clip;
  updateReturnToolbar(flight, painted, elapsed);
}

/* 点开照片的进场和飞回守同一条规矩，只是方向相反：开场那 200ms 磨砂
   还没铺满，工具栏 / 标题栏仍露在外面，而过渡层是 position: fixed，
   不吃 .viewer 的 overflow 裁切——被滚到内容区外的格子会带着照片
   直接骑上标题栏。这里把可见范围从 #content 逐帧插值到 #viewer：
   磨砂淡入期间裁切边跟着一起退到查看器自己的边框，之后照片铺满舞台
   也不会越过窗口控制带；边界是连续移动的，交接不会跳一下。 */
const VIEWER_OPEN_CLIP_HANDOFF_MS = 200;

function viewerOpenClipInset(painted, elapsed) {
  const viewer = $("#viewer");
  if (!viewer) return "";
  const v = viewer.getBoundingClientRect();
  const box = { top: v.top, right: v.right, bottom: v.bottom, left: v.left };
  const c = elapsed < VIEWER_OPEN_CLIP_HANDOFF_MS
    ? $("#content")?.getBoundingClientRect()
    : null;
  /* 内容区不在或没尺寸（地图、照片墙之类）时只守查看器边框。 */
  if (c && c.width > 1 && c.height > 1) {
    const raw = elapsed / VIEWER_OPEN_CLIP_HANDOFF_MS;
    const t = raw <= 0 ? 0 : raw >= 1 ? 1 : raw;
    /* 前慢后快：磨砂还半透明时裁切边尽量贴着内容区，等磨砂盖住
       图库，边界也正好退到查看器边框，两者同一节奏到位。 */
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    box.top = c.top + (v.top - c.top) * e;
    box.right = c.right + (v.right - c.right) * e;
    box.bottom = c.bottom + (v.bottom - c.bottom) * e;
    box.left = c.left + (v.left - c.left) * e;
  }
  const top = Math.max(0, box.top - painted.top);
  const right = Math.max(0, painted.right - box.right);
  const bottom = Math.max(0, painted.bottom - box.bottom);
  const left = Math.max(0, box.left - painted.left);
  if (top < 0.5 && right < 0.5 && bottom < 0.5 && left < 0.5) return "";
  return `inset(${top.toFixed(1)}px ${right.toFixed(1)}px ${bottom.toFixed(1)}px ${left.toFixed(1)}px)`;
}

function applyViewerOpenClip(layer, painted, elapsed) {
  const clip = viewerOpenClipInset(painted, elapsed);
  if (layer.style.clipPath !== clip) layer.style.clipPath = clip;
}

function cancelViewerReturnFlight() {
  const flight = viewerReturnFlight;
  if (!flight) return;
  flight.done = true;
  finishReturnToolbar(flight);
  flight.notified = true;
  if (flight.frame) cancelAnimationFrame(flight.frame);
  if (flight.failsafe) clearTimeout(flight.failsafe);
  flight.frame = 0;
  flight.failsafe = 0;
  flight.layer.style.transform = "";
  viewerReturnFlight = null;
  releaseViewerReturnSourceHold();
}

/* 解除「原格子先藏着」的状态。飞行途中 clearViewerSourceTile 会被跳过，
   所以这里临时把飞行状态摘下来再清，清完立刻放回去。 */
function releaseViewerReturnSourceHold() {
  const active = viewerReturnFlight;
  viewerReturnFlight = null;
  document.body.classList.remove("viewer-returning");
  clearViewerSourceTile();
  viewerReturnFlight = active;
}

function finishViewerReturnFlight(flight, arrived) {
  if (!flight || flight.done) return;
  flight.done = true;
  finishReturnToolbar(flight);
  if (flight.frame) cancelAnimationFrame(flight.frame);
  if (flight.failsafe) clearTimeout(flight.failsafe);
  flight.frame = 0;
  flight.failsafe = 0;
  /* 先把原格子还回来，再通知调用方收尾：两者在同一帧交换，
     不会出现飞行层已经淡出、格子还没露面的空档。 */
  releaseViewerReturnSourceHold();
  if (viewerReturnFlight === flight) viewerReturnFlight = null;
  if (flight.notified) return;
  flight.notified = true;
  flight.onFinish?.(arrived, flight.rect, flight.target?.tile?.() || null);
}

function tickViewerReturnFlight(flight) {
  flight.frame = 0;
  if (flight.done) return;
  if (!flight.layer.isConnected) {
    finishViewerReturnFlight(flight, false);
    return;
  }
  const now = performance.now();
  const next = () => {
    flight.frame = requestAnimationFrame(() => tickViewerReturnFlight(flight));
  };
  if (flight.lingerUntil) {
    /* 已经在淡出：只跟着格子平移，不再判定落位。 */
    const rect = flight.target?.resolve?.() || null;
    if (rect) {
      flight.rect = rect;
      applyViewerReturnOffset(flight, rect, { resize: false });
      applyViewerReturnClip(
        flight,
        flight.layer.getBoundingClientRect(),
        rect,
        now - flight.startedAt,
      );
    }
    if (now >= flight.lingerUntil) finishViewerReturnFlight(flight, true);
    else next();
    return;
  }
  const rect = flight.target?.resolve?.() || null;
  if (!rect) {
    /* 照片已经从列表里消失（删除、换相簿），没有可落的位置：就地淡出。 */
    finishViewerReturnFlight(flight, false);
    return;
  }
  flight.rect = rect;
  syncViewerReturnSourceTile(flight.target);
  applyViewerReturnOffset(flight, rect);
  flight.onFrame?.(now - flight.startedAt, rect);
  /* getBoundingClientRect 含 transform，所以这里比的就是「补偿后的实际位置」
     和「格子此刻的位置」，滚动中也能判定是否已经追上。 */
  const painted = flight.layer.getBoundingClientRect();
  applyViewerReturnClip(flight, painted, rect, now - flight.startedAt);
  const aligned = morphRectMatches(painted, rect);
  const settled = aligned && (!flight.extraSettled || flight.extraSettled());
  flight.stableFrames = settled ? flight.stableFrames + 1 : 0;
  if (flight.stableFrames >= VIEWER_RETURN_SETTLE_FRAMES) {
    if (flight.lingerMs > 0) {
      flight.lingerUntil = now + flight.lingerMs;
      finishReturnToolbar(flight);
      flight.stableFrames = 0;
      flight.notified = true;
      releaseViewerReturnSourceHold();
      flight.onFinish?.(true, rect, flight.target?.tile?.() || null);
      next();
      return;
    }
    finishViewerReturnFlight(flight, true);
    return;
  }
  if (now - flight.startedAt > flight.deadlineMs) {
    finishViewerReturnFlight(flight, false);
    return;
  }
  next();
}

function beginViewerReturnFlight({
  layer,
  target,
  place = placeMorphClone,
  prepare = null,
  deadlineMs = VIEWER_RETURN_DEADLINE_MS,
  lingerMs = 0,
  onFrame = null,
  extraSettled = null,
  onFinish,
}) {
  cancelViewerReturnFlight();
  const initial = target?.resolve?.() || null;
  if (!layer || !initial) {
    /* 连终点都找不到，飞行不成立：把「原格子先藏着」的状态一并解除，
       否则 body 上的 viewer-returning 会一直挂着，格子再也不露面。 */
    releaseViewerReturnSourceHold();
    onFinish?.(false, null, null);
    return null;
  }
  const flight = {
    layer,
    target,
    place,
    onFrame,
    extraSettled,
    onFinish,
    base: initial,
    rect: initial,
    frame: 0,
    failsafe: 0,
    startedAt: performance.now(),
    deadlineMs,
    lingerMs,
    lingerUntil: 0,
    stableFrames: 0,
    done: false,
    notified: false,
    clipped: false,
  };
  viewerReturnFlight = flight;
  const crop = target.node?.querySelector(".crop");
  layer.style.borderRadius = crop ? getComputedStyle(crop).borderRadius : "var(--thumbnail-radius)";
  prepare?.(layer, initial);
  place(layer, initial);
  document.body.classList.add("viewer-returning");
  flight.failsafe = setTimeout(
    () => finishViewerReturnFlight(flight, false),
    deadlineMs + lingerMs + 240,
  );
  flight.frame = requestAnimationFrame(() => tickViewerReturnFlight(flight));
  return flight;
}

/* 关闭动画期间，滚轮仍要能翻阅图库。查看器淡出的 220ms 里它铺满窗口，
   滚轮会打在它身上；这里在捕获阶段接住，转交图库那套滚轮平滑，
   顺手挡掉舞台的缩放 / 翻页，免得一边滚一边切照片。 */
$("#viewer").addEventListener(
  "wheel",
  (event) => {
    if (!viewerReturnFlight) return;
    if (event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    if (state.photoWall || state.copyTarget || isAlbumMapView()) return;
    const content = $("#content");
    if (!content || !content.querySelector(".photo-grid")) return;
    if (content.scrollHeight <= content.clientHeight + 1) return;
    event.preventDefault();
    event.stopPropagation();
    cancelAlbumGridDragScroll();
    if (classifyAlbumWheel(event) === "trackpad") {
      cancelAlbumWheelScroll();
      content.scrollTop += event.deltaY;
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
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      cancelAlbumWheelScroll();
      content.scrollTop += delta;
      return;
    }
    queueAlbumWheelDelta(delta);
  },
  { passive: false, capture: true },
);

function closeViewerWithBackgroundAnimation() {
  closeViewer();
}

let viewerCacheIdleTimer = 0;
function closeViewer({ immediate = false } = {}) {
  cancelViewerSteps();
  $("#viewer .ft-edge")?.remove();
  clearTimeout(viewerIdleTimer);
  $("#viewer").classList.remove("ft-quiet");
  if (photoEditorOpen) return;
  const viewer = $("#viewer");
  if (viewer.hidden || viewer.classList.contains("is-closing")) return;
  $("#viewerExitZone").inert = true;
  syncCornerButton($("#viewerExitZone"), $("#exitFullPhoto"), false);
  stopViewerImageWarm();
  stopViewerReturnGridWarm();
  releaseActiveViewerImage({ trim: false });
  clearTimeout(viewerCacheIdleTimer);
  viewerCacheIdleTimer = setTimeout(() => {
    if (viewer.hidden && !photoEditorOpen && !viewerActiveImageKey)
      trimViewerImageCache(Math.min(64 * 1024 * 1024, VIEWER_IMAGE_CACHE_BUDGET));
  }, 30000);
  scheduleOrdinarySurfaceRecovery({ delay: 320 });
  const openedItemId = viewerOpenedItemId;
  viewerOpenedItemId = null;
  $("#viewerFilmstrip").hidden = true;
  clearViewerFilmstrip();
  viewerEditEligible = false;
  viewerEditCheckToken += 1;
  syncViewerEditVisibility();
  if (photoWallCropSession) hidePhotoWallCropLater();
  stopLiveMotion();
  releaseViewerVideo($("#viewerPhoto .viewer-live-video"));
  closeViewerDate({ immediate: true });
  closeViewerInfo({ immediate: true });
  resetVideoCursorState();
  const lastItem = state.items[viewerIndex];
  const switchedItem =
    !viewerMapContext &&
    openedItemId != null &&
    lastItem?.id != null &&
    Number(lastItem.id) !== openedItemId;
  const tile = switchedItem
    ? ensureContentTileRendered(viewerIndex)
    : tileAt(viewerIndex);
  if (switchedItem && !contentTileIsVisible(tile)) centerContentTile(tile);
  if (immediate) {
    cancelViewerClose();
    clearViewerMorph();
    releaseViewerVideo($("#viewerStage video"));
    $("#viewerStage").innerHTML = "";
    resetViewerZoom();
    viewer.hidden = true;
    finishAlbumMapViewerContext();
    document.body.classList.remove("viewer-open", "viewer-returning");
    clearViewerSourceTile();
    viewer.classList.remove(
      "show-info",
      "is-opening",
      "is-switching",
      "is-closing",
      "is-video-closing",
      "has-multi",
    );
    viewer.style.removeProperty("--video-close-fade");
    void refreshFavoritesAfterViewer();
    return;
  }
  // Only the active renderer can hand off its canvas. A fading canvas already
  // belongs to the manual exit animation and will release itself.
  const canvas = $("#viewerStage.sharp-active #viewerPhoto canvas.sharp-cuda:first-of-type");
  const sharpFrame = canvas?.width && canvas.height && canvas.getClientRects().length ? canvas : null;
  const image = $("#viewerPhoto img:not(.viewer-photo-poster)") || $("#viewerPhoto img");
  const video = $("#viewerStage video");
  const activeMorph = viewerMorphClone;
  const morphImage = activeMorph?.querySelector("img");
  /* 终点不再钉死在这一个矩形上：整个飞行过程都按 itemId 实时重算，
     滚动把格子推到哪儿，照片就跟着落到哪儿。 */
  const returnTarget = createViewerReturnTarget(lastItem, viewerIndex);
  const targetRect = returnTarget.resolve();
  /* 原图还没解码完时，用占位缩略图完成缩回飞行，关闭不退化成硬切。 */
  const posterImage = $("#viewerPhoto .viewer-photo-poster");
  const visualImage =
    image && image.naturalWidth > 0 ? image : posterImage || image;
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;

  if (reducedMotion) {
    cancelViewerClose();
    clearViewerMorph();
    clearViewerPhotoSwitchLayers();
    releaseViewerVideo(video);
    $("#viewerStage").innerHTML = "";
    resetViewerZoom();
    viewer.classList.remove("show-info", "is-opening", "is-switching");
    viewer.classList.add("is-closing");
    syncGalleryTabStops();
    flushPendingUpdate();
    viewerCloseTimer = setTimeout(() => {
      viewer.hidden = true;
      finishAlbumMapViewerContext();
      document.body.classList.remove("viewer-open", "viewer-returning");
      clearViewerSourceTile();
      finishViewerCloseHover(tile, lastItem?.id);
      viewer.classList.remove(
        "is-closing",
        "is-video-closing",
        "is-opening",
        "is-switching",
        "has-multi",
      );
      viewer.style.removeProperty("--video-close-fade");
      viewerCloseTimer = null;
      refreshFavoritesAfterViewer();
    }, VIEWER_REDUCED_CLOSE_MS);
    return;
  }

  /* 视频已经落位：先暂停并抓当前帧快照，用快照直接缩回缩略图。
     不在点击瞬间切封面，避免两层画面交叉时闪一下。 */
  if (lastItem?.kind === "video" && video && !activeMorph) {
    const fromRect = rectSnapshot(video.getBoundingClientRect());
    const hasVideoTransform =
      viewerZoom > 1.001 ||
      viewerRotation % 360 !== 0 ||
      Math.abs(viewerPanX) > 0.01 ||
      Math.abs(viewerPanY) > 0.01;
    const canFly =
      !hasVideoTransform &&
      fromRect.width > 0 &&
      !!targetRect &&
      targetRect.width > 0;
    clearViewerVideoTimers();
    video.pause();
    /* 优先用当前帧快照直接缩回；抓不到时再退回封面交叉淡化。 */
    const snapshotFrame = (canFly || (hasVideoTransform && targetRect?.width > 0)) && captureVideoFrame(video);
    const stateClose =
      hasVideoTransform && targetRect?.width > 0
        ? createViewerVideoStateCloseClone(
            $("#viewerStage"),
            video,
            targetRect,
            snapshotFrame,
            lastItem,
          )
        : null;
    if (!stateClose && !canFly) releaseViewerVideo(video);
    const handoffMs = snapshotFrame ? 0 : 80;
    const morphMs = VIEWER_RETURN_MS;
    const closeFadeMs = handoffMs + morphMs;
    viewer.classList.remove("show-info", "is-opening", "is-switching");
    viewer.classList.add("is-closing", "is-video-closing");
    viewer.style.setProperty("--video-close-fade", `${closeFadeMs}ms`);
    syncGalleryTabStops();
    flushPendingUpdate();
    if (stateClose) {
      finishViewerCloseHover(tile, lastItem.id);
      viewerCloseClone = stateClose.wrapper;
      const started = performance.now();
      let targetRevealed = false;
      const beginClose = () => {
        if (viewerCloseClone !== stateClose.wrapper) return;
        /* 快照已经上屏后再撤掉真实播放器，避免两套图层交接时闪白。 */
        releaseViewerVideo(video);
        $("#viewerStage").innerHTML = "";
        resetViewerZoom();
        requestAnimationFrame(() => {
          if (viewerCloseClone !== stateClose.wrapper) return;
          beginViewerReturnFlight({
            layer: stateClose.wrapper,
            target: returnTarget,
            deadlineMs: 1000,
            prepare: () => {
              stateClose.photo.style.transform = "none";
            },
            onFrame: () => {
              if (!targetRevealed && performance.now() - started >= 220) {
                targetRevealed = true;
                stateClose.targetImage.style.opacity = "1";
              }
            },
            /* 外层缩回格子的同时，内层还要把旋转 / 缩放 / 平移归零，
               两件事都走完才算落位。 */
            extraSettled: () => {
              const transform = getComputedStyle(stateClose.photo).transform;
              return (
                transform === "none" || transform === "matrix(1, 0, 0, 1, 0, 0)"
              );
            },
            onFinish: finishStateClose,
          });
        });
      };
      const finishStateClose = () => {
        if (viewerCloseClone !== stateClose.wrapper) return;
        if (viewerCloseTimer) {
          clearTimeout(viewerCloseTimer);
          viewerCloseTimer = null;
        }
        removeViewerReturnLayer(stateClose.wrapper);
        viewerCloseClone = null;
        viewer.hidden = true;
        finishAlbumMapViewerContext();
        document.body.classList.remove("viewer-open");
        clearViewerSourceTile();
        viewer.classList.remove("is-closing", "is-video-closing", "has-multi");
        viewer.style.removeProperty("--video-close-fade");
        refreshFavoritesAfterViewer();
      };
      viewerCloseTimer = setTimeout(finishStateClose, 1400);
      const startWhenPainted = () => {
        if (!stateClose.snapshot.isConnected) return;
        beginClose();
      };
      if (snapshotFrame || stateClose.snapshot.complete) {
        requestAnimationFrame(startWhenPainted);
      } else {
        stateClose.snapshot.addEventListener("load", startWhenPainted, {
          once: true,
        });
        stateClose.snapshot.addEventListener("error", startWhenPainted, {
          once: true,
        });
      }
      return;
    }
    resetViewerZoom();
    viewerCloseTimer = setTimeout(() => {
      viewer.hidden = true;
      finishAlbumMapViewerContext();
      document.body.classList.remove("viewer-open");
      clearViewerSourceTile();
      finishViewerCloseHover(tile, lastItem?.id);
      viewer.classList.remove("is-closing", "is-video-closing", "has-multi");
      viewer.style.removeProperty("--video-close-fade");
      viewerCloseTimer = null;
      refreshFavoritesAfterViewer();
    }, closeFadeMs + 80);
    if (canFly) {
      const clone = createMorphClone(
        snapshotFrame || itemThumbUrl(lastItem, 600, "inside"),
        fromRect,
        true,
        snapshotFrame ? "" : itemThumbUrl(lastItem, 1600, "inside"),
      );
      clone.classList.add("is-video-back");
      addVideoChrome(clone, lastItem);
      if (!snapshotFrame) clone.style.opacity = "0";
      document.body.appendChild(clone);
      viewerCloseClone = clone;
      void clone.offsetWidth;

      let shrinkStarted = false;
      const startShrink = () => {
        if (shrinkStarted || viewerCloseClone !== clone) return;
        shrinkStarted = true;
        releaseViewerVideo(video);
        $("#viewerStage").innerHTML = "";
        /* 当前帧快照从视频原位缩回缩略图；落位后淡出，露出真正的卡片封面。 */
        const arrive = () => {
          clone.classList.add("is-arrived");
          setTimeout(() => {
            removeViewerReturnLayer(clone);
            if (viewerCloseClone === clone) viewerCloseClone = null;
          }, 150);
        };
        beginViewerReturnFlight({
          layer: clone,
          target: returnTarget,
          deadlineMs: 1000,
          lingerMs: VIEWER_RETURN_LINGER_MS,
          onFinish: arrive,
        });
      };

      if (snapshotFrame) {
        requestAnimationFrame(startShrink);
      } else {
        /* 快照抓取失败时退回原来的冻帧 → 封面交叉淡化。 */
        clone.style.opacity = "1";
        video.style.transition = `opacity ${handoffMs}ms linear`;
        video.style.opacity = "0";
        setTimeout(startShrink, handoffMs);
      }
    } else {
      $("#viewerStage").innerHTML = "";
    }
    return;
  }

  const fromRect = activeMorph
    ? rectSnapshot(activeMorph.getBoundingClientRect())
    : visualImage
      ? rectSnapshot(visualImage.getBoundingClientRect())
      : null;
  const canMorph =
    viewerRotation % 360 === 0 &&
    !!lastItem &&
    viewerZoom <= 1.001 &&
    !!fromRect &&
    fromRect.width > 0 &&
    !!targetRect &&
    targetRect.width > 0;
  const morphSrc =
    lastItem?.kind === "video"
      ? itemThumbUrl(lastItem, 1600, "inside")
      : activeMorph
        ? morphImage?.src
        : visualImage
          ? visualImage.currentSrc || visualImage.src
          : "";
  const hasViewerTransform =
    viewerZoom > 1.001 ||
    viewerRotation % 360 !== 0 ||
    Math.abs(viewerPanX) > 0.01 ||
    Math.abs(viewerPanY) > 0.01;
  const stateMorph =
    !canMorph &&
    hasViewerTransform &&
    !!visualImage &&
    !!targetRect &&
    targetRect.width > 0;
  const keepStageUntilHidden = !canMorph && !stateMorph;
  /* 原格子要一直藏到飞回的过渡层真正落到它的位置。
     查看器背景 220ms 就会退完，但照片收缩约 380ms 才结束；
     如果那时直接恢复原格子，最后几十毫秒会有两张图叠在原位置。 */
  const holdSourceForFlight = canMorph && !!morphSrc;
  if (holdSourceForFlight) document.body.classList.add("viewer-returning");
  if (stateMorph || keepStageUntilHidden) {
    /* 原格子仍被 viewer-open 遮住，此时先把退出后的悬停状态定下来，
       避免它真正现身时再播放一次亮度 / 阴影过渡。 */
    finishViewerCloseHover(tile, lastItem?.id);
  }
  const stateClose = stateMorph
    ? createViewerStateCloseClone($("#viewerStage"), targetRect)
    : null;
  if (lastItem?.kind === "video") releaseViewerVideo(video);
  clearViewerMorph();
  viewer.classList.remove("show-info", "is-opening", "is-switching");
  viewer.classList.add("is-closing");
  if (stateClose) {
    stateClose.photo.querySelectorAll("canvas.sharp-cuda").forEach(node => node.remove());
    if (sharpFrame) {
      sharpFrame.dataset.returnFrame = "true";
      sharpFrame.style.animation = "none";
      stateClose.photo.append(sharpFrame);
    }
    viewerCloseClone = stateClose.wrapper;
    $("#viewerStage").innerHTML = "";
    resetViewerZoom();
    syncGalleryTabStops();
    flushPendingUpdate();
    const started = performance.now();
    let targetRevealed = false;
    const finishStateClose = () => {
      if (viewerCloseClone !== stateClose.wrapper) return;
      if (viewerCloseTimer) {
        clearTimeout(viewerCloseTimer);
        viewerCloseTimer = null;
      }
      removeViewerReturnLayer(stateClose.wrapper);
      viewerCloseClone = null;
      viewer.hidden = true;
      finishAlbumMapViewerContext();
      document.body.classList.remove("viewer-open");
      clearViewerSourceTile();
      viewer.classList.remove("is-closing", "has-multi");
      refreshFavoritesAfterViewer();
    };
    viewerCloseTimer = setTimeout(finishStateClose, 1200);
    requestAnimationFrame(() => {
      if (viewerCloseClone !== stateClose.wrapper) return;
      beginViewerReturnFlight({
        layer: stateClose.wrapper,
        target: returnTarget,
        prepare: () => {
          stateClose.photo.style.transform = "none";
        },
        onFrame: () => {
          if (!targetRevealed && performance.now() - started >= 220) {
            targetRevealed = true;
            stateClose.targetImage.style.opacity = "1";
          }
        },
        /* 外层缩回格子的同时，内层还要把旋转 / 缩放 / 平移归零，
           两件事都走完才算落位。 */
        extraSettled: () => {
          const transform = getComputedStyle(stateClose.photo).transform;
          return (
            transform === "none" || transform === "matrix(1, 0, 0, 1, 0, 0)"
          );
        },
        onFinish: finishStateClose,
      });
    });
    return;
  }
  if (keepStageUntilHidden && sharpFrame) sharpFrame.dataset.returnFrame = 'true';
  if (!keepStageUntilHidden) {
    $("#viewerStage").innerHTML = "";
    resetViewerZoom();
  }
  syncGalleryTabStops();
  flushPendingUpdate();
  /* 背景用 0.2s 淡出；查看器等这段走完再隐藏，收缩层继续留在页面上。 */
  viewerCloseTimer = setTimeout(() => {
    viewer.hidden = true;
    finishAlbumMapViewerContext();
    if (keepStageUntilHidden) {
      if (sharpFrame) {
        sharpFrame.remove();
        sharpFrame.width = 0;
      }
      resetViewerZoom();
    }
    document.body.classList.remove("viewer-open");
    if (!holdSourceForFlight) clearViewerSourceTile();
    if (!keepStageUntilHidden) finishViewerCloseHover(tile, lastItem?.id);
    viewer.classList.remove("is-closing", "has-multi");
    viewerCloseTimer = null;
    refreshFavoritesAfterViewer();
  }, 220);
  if (canMorph && morphSrc) {
    const clone = createMorphClone((!activeMorph && sharpFrame) || morphSrc, fromRect, true);
    document.body.appendChild(clone);
    viewerCloseClone = clone;
    void clone.offsetWidth;
    /* 和打开时一样，等它真的缩回缩略图的位置再淡出。
       否则 280ms 就开始透明时，过渡层还在半路上，最后会跳一下。 */
    const arrive = () => {
      clone.classList.add("is-arrived");
      setTimeout(() => {
        removeViewerReturnLayer(clone);
        if (viewerCloseClone === clone) viewerCloseClone = null;
      }, 150);
    };
    /* 飞行层和目标格子逐像素重合的那一刻，原格子由飞行控制器在同一帧还回来，
       不会在照片仍在半路时提前露出下面的缩略图。 */
    beginViewerReturnFlight({
      layer: clone,
      target: returnTarget,
      lingerMs: VIEWER_RETURN_LINGER_MS,
      onFinish: arrive,
    });
  }
}

function setViewerInfo(open) {
  if (open) {
    closeViewerDate();
    closeViewerInfo();
  }
  $("#viewer").classList.toggle("show-info", open);
}

/* 应用窗口按固定像素排版：225px 相簿卡片、固定侧栏和顶栏。
   Chromium 默认会把 Ctrl + 滚轮当成整页缩放，触控板捏合也会带 ctrlKey；
   整页缩放会让这套版式偏离设计尺寸，所以在窗口捕获阶段一律截住。
   查看器的照片缩放不受影响，仍由下面的 viewerStage 监听处理。 */
window.addEventListener(
  "wheel",
  (e) => {
    if (e.ctrlKey || e.metaKey) e.preventDefault();
  },
  { passive: false, capture: true },
);

/* 滚轮缩放；拖动画布；双击已放大的画面恢复原始大小。 */
let viewerWheelSwitchLockedUntil = 0;
$("#viewerStage").addEventListener(
  "wheel",
  (e) => {
    if (!viewerZoomSurface()) return;
    e.preventDefault();
    const switchWithWheel =
      viewerWheelMode === "navigate"
        ? !e.ctrlKey
        : viewerWheelMode === "zoom-navigate" && e.ctrlKey;
    if (switchWithWheel) {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const now = performance.now();
      if (now < viewerWheelSwitchLockedUntil) return;
      if (state.items.length < 2) return;
      viewerWheelSwitchLockedUntil = now + 140;
      stepViewer(e.deltaY > 0 ? 1 : -1);
      return;
    }
    setViewerZoom(viewerZoom * (e.deltaY < 0 ? 1.12 : 0.89));
  },
  { passive: false },
);

$("#viewerStage").addEventListener("pointerdown", (e) => {
  if (e.target.closest(".viewer-live-button")) return;
  const surface = e.target.closest(".viewer-photo, video");
  if (!surface || viewerZoom <= 1 || e.button !== 0) return;
  e.preventDefault();
  viewerDragged = false;
  viewerDrag = {
    pointerId: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    panX: viewerPanX,
    panY: viewerPanY,
    surface,
    captureEl: e.target.closest("img, video") || surface,
  };
  surface.classList.add("is-panning");
  try {
    viewerDrag.captureEl.setPointerCapture(e.pointerId);
  } catch {}
});

$("#viewerStage").addEventListener("pointermove", (e) => {
  const drag = viewerDrag;
  if (!drag || drag.pointerId !== e.pointerId) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 3) viewerDragged = true;
  const limits = viewerPanLimits(drag.surface);
  viewerPanX = rubberBandViewerPan(drag.panX + dx, limits.x);
  viewerPanY = rubberBandViewerPan(drag.panY + dy, limits.y);
  applyViewerZoom();
});

function endViewerDrag(e) {
  const drag = viewerDrag;
  if (!drag || (e.pointerId != null && e.pointerId !== drag.pointerId)) return;
  clampViewerPanToBounds(drag.surface);
  drag.surface?.classList.remove("is-panning");
  try {
    drag.captureEl?.releasePointerCapture(drag.pointerId);
  } catch {}
  viewerDrag = null;
  applyViewerZoom();
  if (viewerDragged)
    setTimeout(() => {
      viewerDragged = false;
    }, 0);
}
$("#viewerStage").addEventListener("pointerup", endViewerDrag);
$("#viewerStage").addEventListener("pointercancel", endViewerDrag);
$("#viewerStage").addEventListener("lostpointercapture", endViewerDrag);

$("#viewerStage").addEventListener("dblclick", (e) => {
  if (e.target.closest(".viewer-live-button")) return;
  const video = e.target.closest("video:not(.viewer-live-video)");
  if (
    e.target.closest("#videoControls") ||
    (!video && !e.target.closest(".viewer-photo"))
  )
    return;
  e.preventDefault();
  clearPendingVideoToggle();
  if (video && viewerZoom < 0.999) {
    setViewerZoom(1);
    return;
  }
  /* 照片双击恢复打开时的大小与位置（缩放+平移一并复位），与视频双击一致；
     无论放大还是缩小偏离了初始态，都平滑回到刚打开的样子。 */
  if (
    !video &&
    (Math.abs(viewerZoom - 1) > 0.001 ||
      Math.abs(viewerPanX) > 0.01 ||
      Math.abs(viewerPanY) > 0.01)
  ) {
    resetViewerZoom();
    applyViewerZoom();
  } else if (!video) {
    const rect=viewerZoomSurface().getBoundingClientRect();
    viewerPanX=rect.left+rect.width/2-e.clientX;
    viewerPanY=rect.top+rect.height/2-e.clientY;
    setViewerZoom(2);
  }
});

let viewerFilmstripDrag = null;
let viewerFilmstripClickGuardUntil = 0;

$("#viewerFilmstrip").addEventListener("click", (event) => {
  if (performance.now() < viewerFilmstripClickGuardUntil) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  const thumb = event.target.closest("[data-viewer-filmstrip-thumb]");
  if (!thumb) {
    event.stopPropagation();
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  showViewerAt(Number(thumb.dataset.viewerFilmstripThumb));
});

const viewerFilmstripTrack = $("#viewerFilmstripTrack");

/* 拖动 / 惯性滚动接近窗口边缘时补渲染一段，保持滚动宽度不变。 */
viewerFilmstripTrack.addEventListener(
  "scroll",
  () => {
    if (viewerFilmstripWindowFrame) return;
    viewerFilmstripWindowFrame = requestAnimationFrame(() => {
      viewerFilmstripWindowFrame = 0;
      const track = viewerFilmstripTrack;
      if ($("#viewer").hidden) return;
      if (state.items.length <= VIEWER_FILMSTRIP_VIRTUAL_THRESHOLD) return;
      const range = (track.dataset.windowRange || "").split(":").map(Number);
      if (range.length !== 2 || !Number.isFinite(range[0])) return;
      const model = viewerFilmstripVirtualModel();
      const center = model.indexAtScroll(
        track.scrollLeft + track.clientWidth / 2,
      );
      if (center > range[0] + 12 && center < range[1] - 12) return;
      renderViewerFilmstripWindow(center);
    });
  },
  { passive: true },
);

viewerFilmstripTrack.addEventListener("pointerdown", (event) => {
  if (
    (event.button != null && event.button !== 0) ||
    !event.target.closest(".viewer-filmstrip-thumb")
  )
    return;
  stopHorizontalFilmstripWheelMotion(viewerFilmstripTrack);
  stopHorizontalFilmstripScrollMotion(viewerFilmstripTrack);
  const scrollBehavior = viewerFilmstripTrack.style.scrollBehavior;
  viewerFilmstripTrack.style.scrollBehavior = "auto";
  viewerFilmstripDrag = {
    pointerId: event.pointerId,
    startX: event.clientX,
    startY: event.clientY,
    scrollLeft: viewerFilmstripTrack.scrollLeft,
    scrollBehavior,
    lastX: event.clientX,
    lastTime: performance.now(),
    velocity: 0,
    moved: false,
  };
});

viewerFilmstripTrack.addEventListener("pointermove", (event) => {
  const drag = viewerFilmstripDrag;
  if (!drag || event.pointerId !== drag.pointerId) return;
  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  const now = performance.now();
  const elapsed = now - drag.lastTime;
  if (elapsed > 0) {
    const sample =
      (-(event.clientX - drag.lastX) / Math.max(1, elapsed)) * 1000;
    drag.velocity += (sample - drag.velocity) * 0.55;
  }
  drag.lastX = event.clientX;
  drag.lastTime = now;
  if (!drag.moved && Math.abs(dx) > 5 && Math.abs(dx) > Math.abs(dy)) {
    drag.moved = true;
    viewerFilmstripTrack.classList.add("is-dragging");
    try {
      viewerFilmstripTrack.setPointerCapture(event.pointerId);
    } catch {}
  }
  if (!drag.moved) return;
  event.preventDefault();
  const before = viewerFilmstripTrack.scrollLeft;
  viewerFilmstripTrack.scrollLeft = drag.scrollLeft - dx;
  if (Math.abs(viewerFilmstripTrack.scrollLeft - before) < 0.01) {
    drag.velocity = 0;
  }
});

function endViewerFilmstripDrag(event) {
  const drag = viewerFilmstripDrag;
  if (!drag || (event.pointerId != null && event.pointerId !== drag.pointerId))
    return;
  viewerFilmstripDrag = null;
  viewerFilmstripTrack.classList.remove("is-dragging");
  viewerFilmstripTrack.style.scrollBehavior = drag.scrollBehavior;
  try {
    viewerFilmstripTrack.releasePointerCapture?.(drag.pointerId);
  } catch {}
  if (drag.moved) {
    const now = performance.now();
    const stale = now - drag.lastTime > PHOTO_WALL_INERTIA.staleReleaseMs;
    viewerFilmstripClickGuardUntil =
      now + (event.type === "pointercancel" || stale ? 180 : 280);
    startHorizontalFilmstripScrollInertia(
      viewerFilmstripTrack,
      stale || event.type === "pointercancel" ? 0 : drag.velocity,
      drag.scrollBehavior,
    );
  } else {
    viewerFilmstripTrack.style.scrollBehavior = drag.scrollBehavior;
  }
}

document.addEventListener("pointerup", endViewerFilmstripDrag);
document.addEventListener("pointercancel", endViewerFilmstripDrag);
viewerFilmstripTrack.addEventListener(
  "lostpointercapture",
  endViewerFilmstripDrag,
);

viewerFilmstripTrack.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    event.stopPropagation();
    const track = event.currentTarget;
    const delta =
      Math.abs(event.deltaX) > Math.abs(event.deltaY)
        ? event.deltaX
        : event.deltaY;
    const unit =
      event.deltaMode === 1
        ? ALBUM_WHEEL_SMOOTHING.lineHeightPx
        : event.deltaMode === 2
          ? track.clientWidth
          : 1;
    scrollHorizontalFilmstripByWheel(track, delta * unit);
  },
  { passive: false },
);

$("#videoControls").addEventListener("click", (e) => e.stopPropagation());
$("#videoControls").addEventListener("pointerdown", () => {
  videoControlsHeld = true;
  clearVideoControlsHideTimer();
});
$("#videoSeek").addEventListener("input", () => {
  const video = videoControlsVideo;
  if (!video?.isConnected || !Number.isFinite(video.duration)) return;
  video.currentTime = Number($("#videoSeek").value) || 0;
});
window.addEventListener("resize", () => {
  fitViewerImageToStage();
  fitViewerVideoToStage();
  preserveViewerPanOnResize();
  scheduleViewerLiveButtonPosition();
  scrollViewerFilmstripSelection({ behavior: "auto" });
  if (viewerDateOpen) clampViewerDatePosition();
  if (viewerInfoOpen) clampViewerInfoPosition();
  if (videoControlsVideo && !$("#videoControls").hidden) syncVideoControls();
});
document.addEventListener(
  "pointermove",
  (e) => {
    /* 窗口尺寸变化、视频展开等布局变化可能补发同坐标的 pointermove；
     只有坐标真的发生了变化，才算用户实际移动了鼠标。 */
    if (
      videoPointerLast &&
      videoPointerLast.x === e.clientX &&
      videoPointerLast.y === e.clientY
    )
      return;
    videoPointerLast = { x: e.clientX, y: e.clientY };
    clearVideoCursorIdleTimer();
    $("#viewer").classList.remove("video-cursor-hidden");
    updateVideoControlsForPointer(e.clientX, e.clientY);
    scheduleVideoCursorIdleHide();
  },
  { passive: true },
);
document.addEventListener("pointerup", (e) => {
  if (!videoControlsHeld) return;
  videoControlsHeld = false;
  updateVideoControlsForPointer(e.clientX, e.clientY);
});
document.addEventListener("pointercancel", () => {
  if (!videoControlsHeld) return;
  videoControlsHeld = false;
  if (videoControlsVideo) scheduleVideoControlsHide();
});
$("#viewer").addEventListener("pointerleave", () => {
  // Showing the top-right controls can change pointer targets without a click.
  if (viewerLiveSource === "hover") stopLiveMotion();
  if (videoControlsVideo) hideVideoControls();
  $("#viewerEditZone")?.classList.remove("is-visible");
  if (!$("#viewerExitZone").classList.contains("is-persistent"))
    $("#viewerExitZone").classList.remove("is-visible");
});
window.addEventListener("blur", () => {
  stopLiveMotion();
  if (videoControlsVideo) hideVideoControls();
  $("#viewerEditZone")?.classList.remove("is-visible");
  if (!$("#viewerExitZone").classList.contains("is-persistent"))
    $("#viewerExitZone").classList.remove("is-visible");
});

// 使用系统双击计数，只有两次都点中同一处空白才退出空间照片。
let spatialBackgroundTarget = null;
document.addEventListener("click", (event) => {
  if (event.detail !== 2) spatialBackgroundTarget = null;
}, true);

function handleViewerBackgroundClick(event) {
  if ($("#viewerStage").classList.contains("spatial-active")) {
    if (event.target.closest("button, input, select, textarea, a, [role=button], .viewer-edit-zone")) return;
    const previous = spatialBackgroundTarget;
    spatialBackgroundTarget = event.detail === 1 ? event.target : null;
    if (event.detail !== 2 || previous !== event.target) return;
  }
  closeViewerWithBackgroundAnimation();
}
$("#viewerStage").addEventListener("click", handleViewerStageClick);
function handleViewerStageClick(e) {
  if (viewerTopDragging || performance.now() < viewerTopClickSuppressedUntil) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  if (viewerDragged) {
    viewerDragged = false;
    return;
  }
  if (viewerDateOpen) {
    closeViewerDate();
    return;
  }
  if (viewerInfoOpen) {
    closeViewerInfo();
    return;
  }
  const video = e.target.closest("video");
  if (video) {
    setViewerInfo(false);
    if (e.detail > 1) clearPendingVideoToggle();
    else scheduleVideoPlaybackToggle(video);
    return;
  }
  if (e.target.closest("img, video, .viewer-photo")) {
    const liveVideo = e.target
      .closest(".viewer-photo")
      ?.querySelector(".viewer-live-video");
    if (liveVideo && !liveVideo.paused) {
      stopLiveMotion();
      return;
    }
    setViewerInfo(false);
    return;
  }
  if ($("#viewer").classList.contains("show-info")) {
    setViewerInfo(false);
    return;
  }
  handleViewerBackgroundClick(e);
}

function bindViewerLiveButton(button) {
  if (!button || button.dataset.bound === "true") return;
  button.dataset.bound = "true";
  button.addEventListener("pointerenter", (e) => {
    if (e.pointerType === "touch") return;
    if (viewerLiveLeaveTimer) {
      clearTimeout(viewerLiveLeaveTimer);
      viewerLiveLeaveTimer = 0;
    }
    const video = $("#viewerPhoto .viewer-live-video");
    if (video && !video.paused) return;
    if (viewerLiveHoverTimer) clearTimeout(viewerLiveHoverTimer);
    viewerLiveHoverTimer = setTimeout(() => {
      viewerLiveHoverTimer = 0;
      if (!button.isConnected || !button.matches(":hover")) return;
      if (viewerLiveSource === "auto" || !$("#viewerPhoto .viewer-live-video")?.paused) return;
      playLiveMotion("hover");
    }, 320);
  });
  button.addEventListener("pointerleave", () => {
    if (viewerLiveHoverTimer) {
      clearTimeout(viewerLiveHoverTimer);
      viewerLiveHoverTimer = 0;
    }
    if (viewerLiveSource !== "hover") return;
    const request = viewerLivePlayRequest;
    if (viewerLiveLeaveTimer) clearTimeout(viewerLiveLeaveTimer);
    viewerLiveLeaveTimer = setTimeout(() => {
      viewerLiveLeaveTimer = 0;
      if (request !== viewerLivePlayRequest || viewerLiveSource !== "hover" ||
          !button.isConnected || button.matches(":hover")) return;
      stopLiveMotion();
    }, 260);
  });
  button.addEventListener(
    "wheel",
    (event) => {
      /* LIVE 是独立覆盖控件。滚轮停在按钮上时不再冒泡给查看器，
       避免按钮命中区把本应停留在控件上的滚轮解释成项目缩放。 */
      event.stopPropagation();
    },
    { passive: true },
  );
  button.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
}

let viewerTopDragging = false;
let viewerTopClickSuppressedUntil = 0;

/* 原生拖动区会吞掉单击。这里用同一套识别同时支持：
   单击、双击最大化、按住拖动窗口。查看器顶部、窗口控制栏和整个顶栏共用。
   全屏或最大化里第一次产生拖动位移时先恢复普通窗口，再接着拖动。 */
function bindWindowDragSurface(
  surface,
  {
    onDragStart,
    onDragEnd,
    onSurfaceClick,
    exitMaximized = false,
    isIgnoredTarget = () => false,
  } = {},
) {
  if (!surface) return;
  const isFullscreen = () =>
    document.documentElement.classList.contains("is-fullscreen");
  const isMaximized = () =>
    document.documentElement.classList.contains("is-maximized");
  const toggleFullscreenForDrag = async () => {
    if (!window.albumWindow?.toggleFullscreen) {
      await toggleAppWindow();
      return !isFullscreen();
    }
    document.dispatchEvent(new CustomEvent("album:fullscreen-will-change"));
    let fullscreen = isFullscreen();
    try {
      const result = await window.albumWindow.toggleFullscreen();
      fullscreen = Boolean(result && result.fullscreen);
      document.documentElement.classList.toggle("is-fullscreen", fullscreen);
    } finally {
      document.dispatchEvent(
        new CustomEvent("album:fullscreen-changed", {
          detail: { fullscreen },
        }),
      );
    }
    return fullscreen;
  };
  const restoreMaximizedForDrag = async () => {
    if (!window.albumWindow?.toggleMaximize) return false;
    try {
      let maximized = isMaximized();
      const nativeMaximized = await Promise.resolve(
        window.albumWindow.isMaximized?.(),
      ).catch(() => null);
      if (typeof nativeMaximized === "boolean") maximized = nativeMaximized;
      document.documentElement.classList.toggle("is-maximized", maximized);
      if (!maximized) return true;
      const result = await window.albumWindow.toggleMaximize();
      maximized = Boolean(result && result.maximized);
      document.documentElement.classList.toggle("is-maximized", maximized);
      return !maximized;
    } catch {
      return false;
    }
  };
  let press = null;
  let dragging = false;
  let suppressedUntil = 0;

  const resetPress = () => {
    if (press?.frame) cancelAnimationFrame(press.frame);
    press = null;
    dragging = false;
    setWindowDragState(false);
  };
  const endPress = (e) => {
    if (!press) return;
    const wasDragging = dragging;
    resetPress();
    window.albumWindow?.endWindowMove?.();
    try {
      surface.releasePointerCapture(e.pointerId);
    } catch {}
    if (!wasDragging) return;
    suppressedUntil = performance.now() + 350;
    onDragEnd?.();
    e.stopPropagation();
    e.preventDefault();
  };

  surface.addEventListener("pointerdown", (e) => {
    if (e.target.closest?.("#sidebarRailBtn")) return;
    if (e.button !== 0 || isIgnoredTarget(e.target)) return;
    e.stopPropagation();
    const fullscreen = isFullscreen();
    const next = {
      x: e.screenX,
      y: e.screenY,
      pos: null,
      pending: null,
      frame: 0,
      fullscreen,
      maximized: exitMaximized && !fullscreen && isMaximized(),
      exitingFullscreen: false,
      exitingMaximized: false,
      lastX: e.screenX,
      lastY: e.screenY,
    };
    press = next;
    dragging = false;
    if (!next.fullscreen && !next.maximized)
      window.albumWindow?.beginWindowMove?.();
    if (window.albumWindow?.getWindowPosition) {
      window.albumWindow
        .getWindowPosition()
        .then(([x, y]) => {
          next.pos = [x, y];
        })
        .catch(() => {});
    }
    try {
      surface.setPointerCapture(e.pointerId);
    } catch {}
  });

  const continueMoveAfterWindowFit = async (activePress) => {
    if (press !== activePress || !dragging) return;
    window.albumWindow?.beginWindowMove?.();
    const position = await Promise.resolve(
      window.albumWindow?.getWindowPosition?.(),
    ).catch(() => null);
    if (press !== activePress || !dragging || !Array.isArray(position)) return;
    activePress.pos = position;
    activePress.pending = [
      position[0] + activePress.lastX - activePress.x,
      position[1] + activePress.lastY - activePress.y,
    ];
    if (activePress.frame) return;
    activePress.frame = requestAnimationFrame(() => {
      activePress.frame = 0;
      if (press !== activePress || !dragging || !activePress.pending) return;
      window.albumWindow?.moveWindow?.(
        activePress.pending[0],
        activePress.pending[1],
      );
    });
  };

  surface.addEventListener("pointermove", (e) => {
    if (!press || e.buttons === 0) return;
    press.lastX = e.screenX;
    press.lastY = e.screenY;
    if (!dragging) {
      if (Math.hypot(e.screenX - press.x, e.screenY - press.y) < 4) return;
      dragging = true;
      setWindowDragState(true);
      onDragStart?.();
      if (press.fullscreen) {
        press.exitingFullscreen = true;
        const activePress = press;
        void toggleFullscreenForDrag().then(async (fullscreen) => {
          if (fullscreen) return;
          const restored = await restoreMaximizedForDrag();
          if (restored) void continueMoveAfterWindowFit(activePress);
        });
        return;
      }
      if (press.maximized) {
        press.exitingMaximized = true;
        const activePress = press;
        void restoreMaximizedForDrag().then((restored) => {
          if (restored) void continueMoveAfterWindowFit(activePress);
        });
        return;
      }
    }
    if (press.exitingFullscreen || press.exitingMaximized) return;
    if (!window.albumWindow?.moveWindow) return;
    if (!press.pos || !window.albumWindow?.moveWindow) return;
    press.pending = [
      press.pos[0] + e.screenX - press.x,
      press.pos[1] + e.screenY - press.y,
    ];
    if (press.frame) return;
    press.frame = requestAnimationFrame(() => {
      press.frame = 0;
      if (press === null || !dragging || !press.pending) return;
      window.albumWindow.moveWindow(press.pending[0], press.pending[1]);
    });
  });

  /* 窗口移动时 pointer capture 可能丢失，所以在 document 捕获阶段也收一次。 */
  document.addEventListener("pointerup", endPress, true);
  document.addEventListener("pointercancel", endPress, true);
  window.addEventListener("blur", () => {
    if (!press) return;
    const wasDragging = dragging;
    resetPress();
    window.albumWindow?.endWindowMove?.();
    if (wasDragging) {
      suppressedUntil = performance.now() + 350;
      onDragEnd?.();
    }
  });

  surface.addEventListener("click", (e) => {
    if (e.target.closest?.("#sidebarRailBtn")) return;
    if (isIgnoredTarget(e.target)) return;
    e.stopPropagation();
    if (dragging || performance.now() < suppressedUntil) {
      e.preventDefault();
      return;
    }
    onSurfaceClick?.(e);
  });

  surface.addEventListener("dblclick", (e) => {
    if (onSurfaceClick) return;
    if (e.target.closest?.("#sidebarRailBtn")) return;
    if (isIgnoredTarget(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
    if (state.photoWall) return;
    if (isFullscreen()) return;
    if (window.albumWindow?.toggleMaximize) window.albumWindow.toggleMaximize();
    else toggleAppWindow();
  });
}

bindWindowDragSurface($("#viewerTopClose"), {
  onSurfaceClick: handleViewerStageClick,
  onDragStart: () => {
    viewerTopDragging = true;
  },
  onDragEnd: () => {
    viewerTopDragging = false;
    viewerTopClickSuppressedUntil = performance.now() + 350;
  },
});

const isToolbarControl = (target) =>
  target instanceof Element &&
  !!target.closest(
    'button, a[href], input, textarea, select, [contenteditable="true"]',
  );

bindWindowDragSurface($("#windowControls"), {
  exitMaximized: true,
  isIgnoredTarget: isToolbarControl,
});

bindWindowDragSurface($("#windowTopGrab"), {
  exitMaximized: true,
});

bindWindowDragSurface($(".toolbar"), {
  exitMaximized: true,
  isIgnoredTarget: isToolbarControl,
});

$("#viewer").addEventListener("click", (e) => {
  if (viewerTopDragging || performance.now() < viewerTopClickSuppressedUntil) {
    e.preventDefault();
    e.stopPropagation();
    return;
  }
  if (
    e.target.closest(
      ".viewer-stage, .viewer-filmstrip, .viewer-meta, .viewer-panel, " +
        ".viewer-date-popover, .viewer-info-popover",
    )
  ) {
    return;
  }
  handleViewerBackgroundClick(e);
});

$("#viewer").addEventListener("contextmenu", (event) => {
  const viewer = $("#viewer");
  if (viewer.hidden || viewer.classList.contains("is-closing")) return;
  event.preventDefault();
  event.stopPropagation();
  if (photoWallCropSession) return;
  if (
    event.target instanceof Element &&
    event.target.closest("#viewerInfoPopover")
  )
    return;
  if (!viewerInfoOpen) openViewerInfo();
});

/* 查看器四周那圈 Acrylic 玻璃边在 .viewer 外面，不属于任何可见的内容层。
   记下按下时的位置，只有从玻璃边开始、也在玻璃边结束的点击才退出，
   免得把照片拖到边上松手当成一次“点外面”。 */
let viewerBorderPress = false;
document.addEventListener(
  "pointerdown",
  (e) => {
    const viewer = $("#viewer");
    if (viewer.hidden || viewer.classList.contains("is-closing")) {
      viewerBorderPress = false;
      return;
    }
    if (e.target instanceof Element && e.target.closest(".photo-editor, #windowControls, #windowTopGrab, .toolbar")) {
      viewerBorderPress = false;
      return;
    }
    viewerBorderPress = !(
      e.target instanceof Element && e.target.closest("#viewer")
    );
  },
  true,
);
document.addEventListener("click", (e) => {
  const fromBorder = viewerBorderPress;
  viewerBorderPress = false;
  if (!fromBorder) return;
  const viewer = $("#viewer");
  if (viewer.hidden || viewer.classList.contains("is-closing")) return;
  if (e.target instanceof Element && e.target.closest(".photo-editor, #windowControls, #windowTopGrab, .toolbar")) return;
  if (e.target instanceof Element && e.target.closest("#viewer")) return;
  handleViewerBackgroundClick(e);
});

/* ------------------------- 项目右键 / Ctrl 右键菜单 ------------------------- */
