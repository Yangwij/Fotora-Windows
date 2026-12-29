let menuOpen = false; /* 菜单开着没有（光看 hidden 不够：收起动画期间还得算「开着」） */
let menuClosePromise = Promise.resolve();
let menuGrow = null; /* 长出来 / 缩回去那个动画（管大小和圆角） */
let menuFade = null; /* 单独一层很短的淡入，免得起点是一块硬邦邦的色块 */
let menuEditorOutAnim = null; /* 行内命名框退场，和原菜单行做交叉淡化 */
let menuRenameRowAnim = null; /* 原「相簿更名」一行随后淡入 */
let menuSubmenuCollapsing = false; /* 二级菜单正在收回，期间只允许悬停渐变 */
let menuAnchorBtn = null; /* 菜单是从哪颗按钮里出来的 */
let menuKind =
  "photos"; /* photos / settings / rootSwitch / style / create / album / library / photoWallPlay */
let selectionMenuItems = [];
let sidebarRailRevealTimer = 0;
let wallPlayMenuKind = "tile";
let cameraDeviceDraftId = null;
let cameraDeviceDraftActive = false;
let cameraDeviceDraftSaving = false;

function persistAlbumMenuHiddenItems() {
  try {
    localStorage.setItem(
      ALBUM_MENU_HIDDEN_ITEMS_KEY,
      JSON.stringify([...albumMenuHiddenItems]),
    );
  } catch {}
}

function syncAlbumMenuEditButton() {
  const button = $("#albumMenuBtn");
  if (!button) return;
  button.classList.toggle("is-menu-edit-mode", albumMenuEditMode);
  button.setAttribute(
    "aria-label",
    albumMenuEditMode ? "确认主菜单显示设置" : "更多显示选项",
  );
}

function endAlbumMenuEditMode({ commit = false } = {}) {
  if (commit) {
    albumMenuHiddenItems = new Set(albumMenuHiddenDraft || []);
    persistAlbumMenuHiddenItems();
    void persistPersistentSettings();
  }
  albumMenuEditMode = false;
  albumMenuHiddenDraft = null;
  syncAlbumMenuEditButton();
}

function toggleAlbumMenuChoice(row) {
  const id = row?.dataset.menuId;
  if (!albumMenuEditMode || !albumMenuHiddenDraft || !id) return;
  const hidden = !albumMenuHiddenDraft.has(id);
  if (hidden) albumMenuHiddenDraft.add(id);
  else albumMenuHiddenDraft.delete(id);
  row.classList.toggle("is-menu-hidden-choice", hidden);
  row.dataset.menuHiddenChoice = String(hidden);
}

/* 入场和按压会缩放按钮。getBoundingClientRect() 此时量到的是缩小后的外框，
   直接拿它的右边缘定位菜单会让菜单比按钮最终位置向左偏一点。
   以视觉中心为锚、以布局尺寸为宽度，既保留按钮当前所在位置，
   又不会把动画中的临时缩放带进菜单坐标。 */
function menuAnchorRect(btn) {
  const visual = btn.getBoundingClientRect();
  const width = btn.offsetWidth || visual.width;
  const height = btn.offsetHeight || visual.height;
  const centerX = visual.left + visual.width / 2;
  const centerY = visual.top + visual.height / 2;
  return {
    width,
    height,
    left: centerX - width / 2,
    right: centerX + width / 2,
    top: centerY - height / 2,
    bottom: centerY + height / 2,
  };
}

/* 摆位：返回菜单最终落在哪，同时把缩放原点定在触发按钮中心。 */
function placeMenu(btn) {
  const menu = $("#popMenu");
  const r = menuAnchorRect(btn);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  /* 顶栏里的按钮（＋ / ⋯）：菜单顶边直接贴住工具栏下面那条分隔线，
     不再在线上留 10px 的缝。底栏或别处的按钮仍按原来的间距往下展开；
     下面真装不下才翻上去（按钮贴着窗口底部时会这样） */
  const toolbarBottom = Math.ceil($(".toolbar").getBoundingClientRect().bottom);
  const inToolbar = r.bottom <= toolbarBottom;
  /* 视口高度不足时菜单会改为滚动。此时仍要从顶栏下方开始，
     否则菜单虽然可滚动，最早几行却会被 z-index 更高的工具栏盖住。 */
  const clampedTop = inToolbar ? toolbarBottom : POPOVER_EDGE_GAP;
  const belowTop = inToolbar ? toolbarBottom : r.bottom + POPOVER_EDGE_GAP;
  const upward = belowTop + menu.offsetHeight > vh - POPOVER_EDGE_GAP;
  const wantedLeft = r.right - menu.offsetWidth;
  const left = Math.min(Math.max(10, wantedLeft), vw - menu.offsetWidth - 10);
  let top = upward ? r.top - POPOVER_EDGE_GAP - menu.offsetHeight : belowTop;
  top = Math.max(
    POPOVER_EDGE_GAP,
    Math.min(top, vh - POPOVER_EDGE_GAP - menu.offsetHeight),
  );
  const maxMenuHeight = Math.max(1, vh - clampedTop - POPOVER_EDGE_GAP);
  const clamped = menu.offsetHeight > maxMenuHeight;
  menu.classList.toggle("is-viewport-clamped", clamped);
  if (clamped) {
    menu.style.maxHeight = `${maxMenuHeight}px`;
    top = clampedTop;
  } else {
    menu.style.removeProperty("max-height");
  }
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.style.transformOrigin = `${r.left + r.width / 2 - left}px ${r.top + r.height / 2 - top}px`;
  return { left, top };
}

function snapshotSettingsDraft() {
  settingsDraft = {
    hoverToolbarControls,
    showPhotoWallControls,
    showSlideshowControls,
    cruiseChoiceIndex: wallpaperCruiseChoiceIndex,
    cruiseIntervalMinutes: wallpaperCruiseIntervalMinutes,
    wallpaperCruiseSpeed,
    masonryWallCruiseDirection,
    photoWallGlassBorder,
    photoWallDefaultKind,
    defaultOpenView,
    showGlassBorder,
    defaultOriginalRatio,
    previewBlurEnabled,
    trashHoverOnly,
    showSettingsControl,
    showLibraryChevron,
    libraryTitle,
    interfaceNames: { ...interfaceNames },
    showUnfiledCard,
    hideAllAlbumsCard,
    showTimelineScrubber,
    showLibraryTimeline,
    hideLibraryTimeButtons,
    hideBackToTop,
    hideAlbumPhotoWall,
    hoverExpandSidebar,
    transparentTitlebar,
    titlebarBlur,
    windowControlsStyle,
    closeWindowBehavior,
    showViewerCropButton,
    viewerFilmstripEnabled,
    mapNetworkEnabled,
    mapTileProvider,
    showLocationSatellite,
    showLocationMapButtons,
    showLocationMapFilmstrip,
    locationFlightSpeed,
    photoLayoutMode,
    filmstripPosition,
    colorMode,
    colorTheme,
    fontTheme,
    thumbnailCornerStyle,
    viewerWheelMode,
    viewerPreviewSize,
    videoLoopEnabled,
    autoPlayNextVideoEnabled,
    showViewerFrame,
    viewerFitEnabled, keepViewerZoom, hideViewerTools,
    spatialAutoOpen, spatialAutoPlay, fullWindowPhotos,
    showViewerStepButtons,
    showViewerCounter,
    mutePreviewVideo,
    mutePreviewLivePhoto,
    autoPlayLivePhotoEnabled,
  };
}

function applySettingsDraft() {
  if (!settingsDraft) return;
  const draft = settingsDraft;
  settingsDraft = null;
  closeMenu();
  setDefaultPhotoStyle(
    draft.photoLayoutMode === "justified" || draft.photoLayoutMode === "masonry"
      ? draft.photoLayoutMode
      : draft.defaultOriginalRatio
        ? "original"
        : "square",
    { persist: false },
  );
  setFilmstripPosition(draft.filmstripPosition, { persist: false });
  setColorMode(draft.colorMode, { persist: false });
  setColorTheme(draft.colorTheme, { persist: false });
  setFontTheme(draft.fontTheme, { persist: false });
  thumbnailCornerStyle = normalizeThumbnailCornerStyle(
    draft.thumbnailCornerStyle,
  );
  document.documentElement.dataset.thumbnailCorners = thumbnailCornerStyle;
  try {
    localStorage.setItem(THUMBNAIL_CORNER_STYLE_KEY, thumbnailCornerStyle);
  } catch {}
  viewerWheelMode = normalizeViewerWheelMode(draft.viewerWheelMode);
  try {
    localStorage.setItem(VIEWER_WHEEL_MODE_KEY, viewerWheelMode);
  } catch {}
  viewerPreviewSize = normalizeViewerPreviewSize(draft.viewerPreviewSize);
  try {
    localStorage.setItem(VIEWER_PREVIEW_SIZE_KEY, viewerPreviewSize);
  } catch {}
  videoLoopEnabled = draft.videoLoopEnabled === true;
  autoPlayNextVideoEnabled = draft.autoPlayNextVideoEnabled === true;
  if (autoPlayNextVideoEnabled) videoLoopEnabled = false;
  try {
    localStorage.setItem(VIDEO_LOOP_ENABLED_KEY, String(videoLoopEnabled));
    localStorage.setItem(
      AUTO_PLAY_NEXT_VIDEO_KEY,
      String(autoPlayNextVideoEnabled),
    );
  } catch {}
  const currentViewerVideo = $("#viewerStage video");
  if (currentViewerVideo && state.items[viewerIndex]?.kind === "video") {
    currentViewerVideo.loop = videoLoopEnabled && !autoPlayNextVideoEnabled;
  }
  showViewerFrame = draft.showViewerFrame === true;
  document.documentElement.classList.toggle(
    "hide-viewer-frame",
    !showViewerFrame,
  );
  try {
    localStorage.setItem(VIEWER_FRAME_ENABLED_KEY, String(showViewerFrame));
  } catch {}
  keepViewerZoom=draft.keepViewerZoom===true;
  hideViewerTools=draft.hideViewerTools!==false;
  applySpatialSettings(draft);
  viewerFitEnabled = draft.viewerFitEnabled === true;
  try {
    localStorage.setItem(VIEWER_FIT_ENABLED_KEY, String(viewerFitEnabled));
  } catch {}
  showViewerStepButtons = draft.showViewerStepButtons === true;
  document.documentElement.classList.toggle(
    "hide-viewer-step-buttons",
    !showViewerStepButtons,
  );
  try {
    localStorage.setItem(
      SHOW_VIEWER_STEP_BUTTONS_KEY,
      String(showViewerStepButtons),
    );
  } catch {}
  showViewerCounter = draft.showViewerCounter === true;
  document.documentElement.classList.toggle(
    "hide-viewer-counter",
    !showViewerCounter,
  );
  try {
    localStorage.setItem(SHOW_VIEWER_COUNTER_KEY, String(showViewerCounter));
  } catch {}
  mutePreviewVideo = draft.mutePreviewVideo === true;
  mutePreviewLivePhoto = draft.mutePreviewLivePhoto === true;
  autoPlayLivePhotoEnabled = draft.autoPlayLivePhotoEnabled === true;
  try {
    localStorage.setItem(MUTE_PREVIEW_VIDEO_KEY, String(mutePreviewVideo));
    localStorage.setItem(
      MUTE_PREVIEW_LIVE_PHOTO_KEY,
      String(mutePreviewLivePhoto),
    );
    localStorage.setItem(
      AUTO_PLAY_LIVE_PHOTO_KEY,
      String(autoPlayLivePhotoEnabled),
    );
  } catch {}
  if (!autoPlayLivePhotoEnabled) cancelViewerLiveAutoplay();
  syncPreviewAudioPreferences();
  fitViewerImageToStage();
  fitViewerVideoToStage();

  hoverToolbarControls = draft.hoverToolbarControls;
  document.documentElement.classList.toggle(
    "toolbar-hover-controls",
    hoverToolbarControls,
  );
  try {
    localStorage.setItem(
      HOVER_TOOLBAR_CONTROLS_KEY,
      String(hoverToolbarControls),
    );
  } catch {}
  wallpaperCruiseIntervalMinutes = normalizeWallpaperCruiseIntervalMinutes(
    draft.cruiseIntervalMinutes,
    wallpaperCruiseIntervalMinutes,
  );
  try {
    localStorage.setItem(
      WALLPAPER_CRUISE_INTERVAL_MINUTES_KEY,
      String(wallpaperCruiseIntervalMinutes),
    );
  } catch {}
  commitWallpaperCruiseChoice(draft.cruiseChoiceIndex);
  wallpaperCruiseSpeed = normalizeWallpaperCruiseSpeed(
    draft.wallpaperCruiseSpeed,
  );
  try {
    localStorage.setItem(WALLPAPER_CRUISE_SPEED_KEY, wallpaperCruiseSpeed);
  } catch {}
  masonryWallCruiseDirection = normalizeMasonryWallCruiseDirection(
    draft.masonryWallCruiseDirection,
  );
  try {
    localStorage.setItem(
      MASONRY_WALL_CRUISE_DIRECTION_KEY,
      masonryWallCruiseDirection,
    );
  } catch {}
  photoWallGlassBorder = draft.photoWallGlassBorder;
  document.documentElement.classList.toggle(
    "photo-wall-glass-border",
    photoWallGlassBorder,
  );
  try {
    localStorage.setItem(
      PHOTO_WALL_GLASS_BORDER_KEY,
      String(photoWallGlassBorder),
    );
  } catch {}
  photoWallDefaultKind = normalizeWallLibraryKind(draft.photoWallDefaultKind);
  try {
    localStorage.setItem(PHOTO_WALL_DEFAULT_KIND_KEY, photoWallDefaultKind);
  } catch {}
  defaultOpenView = normalizeDefaultOpenView(draft.defaultOpenView);
  try {
    localStorage.setItem(DEFAULT_OPEN_VIEW_KEY, defaultOpenView);
  } catch {}
  showPhotoWallControls = draft.showPhotoWallControls === true;
  try {
    localStorage.setItem(
      SHOW_PHOTO_WALL_CONTROLS_KEY,
      String(showPhotoWallControls),
    );
  } catch {}
  showSlideshowControls = draft.showSlideshowControls === true;
  try {
    localStorage.setItem(
      SHOW_SLIDESHOW_CONTROLS_KEY,
      String(showSlideshowControls),
    );
  } catch {}
  window.albumSlideshow?.setControlsInitiallyVisible?.(showSlideshowControls);
  showGlassBorder = draft.showGlassBorder;
  document.documentElement.classList.toggle(
    "hide-glass-border",
    !showGlassBorder,
  );
  syncWindowCardClip();
  try {
    localStorage.setItem(SHOW_GLASS_BORDER_KEY, String(showGlassBorder));
  } catch {}
  previewBlurEnabled = draft.previewBlurEnabled === true;
  document.documentElement.classList.toggle(
    "preview-blur-enabled",
    previewBlurEnabled,
  );
  try {
    localStorage.setItem(PREVIEW_BLUR_ENABLED_KEY, String(previewBlurEnabled));
  } catch {}
  trashHoverOnly = draft.trashHoverOnly;
  document.documentElement.classList.toggle("trash-hover-only", trashHoverOnly);
  try {
    localStorage.setItem(TRASH_HOVER_ONLY_KEY, String(trashHoverOnly));
  } catch {}
  showSettingsControl = draft.showSettingsControl === true;
  document.documentElement.classList.toggle(
    "show-settings-control",
    showSettingsControl,
  );
  try {
    localStorage.setItem(
      SHOW_SETTINGS_CONTROL_KEY,
      String(showSettingsControl),
    );
  } catch {}
  const nextShowLibraryChevron = draft.showLibraryChevron === true;
  const showLibraryChevronChanged =
    showLibraryChevron !== nextShowLibraryChevron;
  showLibraryChevron = nextShowLibraryChevron;
  try {
    localStorage.setItem(SHOW_LIBRARY_CHEVRON_KEY, String(showLibraryChevron));
  } catch {}
  applyLibraryTitle(draft.libraryTitle);
  applyInterfaceNames(draft.interfaceNames);
  const nextShowUnfiledCard = draft.showUnfiledCard === true;
  const showUnfiledCardChanged = showUnfiledCard !== nextShowUnfiledCard;
  showUnfiledCard = nextShowUnfiledCard;
  try {
    localStorage.setItem(SHOW_UNFILED_CARD_KEY, String(showUnfiledCard));
  } catch {}
  const nextHideAllAlbumsCard = draft.hideAllAlbumsCard === true;
  const hideAllAlbumsCardChanged = hideAllAlbumsCard !== nextHideAllAlbumsCard;
  hideAllAlbumsCard = nextHideAllAlbumsCard;
  if (hideAllAlbumsCard) state.allAlbumsOpen = true;
  try {
    localStorage.setItem(HIDE_ALL_ALBUMS_CARD_KEY, String(hideAllAlbumsCard));
  } catch {}
  const nextHideAlbumPhotoWall = draft.hideAlbumPhotoWall === true;
  const albumNavigationVisibilityChanged =
    hideAlbumPhotoWall !== nextHideAlbumPhotoWall;
  hideAlbumPhotoWall = nextHideAlbumPhotoWall;
  try {
    localStorage.setItem(HIDE_ALBUM_PHOTO_WALL_KEY, String(hideAlbumPhotoWall));
  } catch {}
  const nextHoverExpandSidebar = draft.hoverExpandSidebar === true;
  const hoverExpandSidebarChanged =
    hoverExpandSidebar !== nextHoverExpandSidebar;
  hoverExpandSidebar = nextHoverExpandSidebar;
  document.documentElement.classList.toggle(
    "sidebar-hover-expand",
    hoverExpandSidebar,
  );
  try {
    localStorage.setItem(HOVER_EXPAND_SIDEBAR_KEY, String(hoverExpandSidebar));
  } catch {}
  if (hoverExpandSidebar) {
    closeSidebarHoverPeek({ immediate: true });
    if (sidebarRailCollapsed) syncSidebarHoverPeekMode();
    else setSidebarRailCollapsed(true);
  } else if (hoverExpandSidebarChanged) {
    closeSidebarHoverPeek({ immediate: true });
    syncSidebarHoverPeekMode();
  }
  showLibraryTimeline = draft.showLibraryTimeline === true;
  try {
    localStorage.setItem(
      SHOW_LIBRARY_TIMELINE_KEY,
      String(showLibraryTimeline),
    );
  } catch {}
  showTimelineScrubber = draft.showTimelineScrubber === true;
  try {
    localStorage.setItem(
      SHOW_TIMELINE_SCRUBBER_KEY,
      String(showTimelineScrubber),
    );
  } catch {}
  hideLibraryTimeButtons = draft.hideLibraryTimeButtons === true;
  try {
    localStorage.setItem(
      HIDE_LIBRARY_TIME_BUTTONS_KEY,
      String(hideLibraryTimeButtons),
    );
  } catch {}
  hideBackToTop = draft.hideBackToTop === true;
  try {
    localStorage.setItem(HIDE_BACK_TO_TOP_KEY, String(hideBackToTop));
  } catch {}
  syncBackToTop();
  syncLibraryTimelineModeControl();
  syncLibraryTimelineScrubber();
  ({ transparentTitlebar, titlebarBlur } = normalizeTitlebarPresentation(
    draft.transparentTitlebar,
    draft.titlebarBlur,
  ));
  document.documentElement.classList.toggle(
    "transparent-titlebar",
    transparentTitlebar,
  );
  syncLocationsMapChrome();
  try {
    localStorage.setItem(TRANSPARENT_TITLEBAR_KEY, String(transparentTitlebar));
  } catch {}
  document.documentElement.classList.toggle("blur-titlebar", titlebarBlur);
  try {
    localStorage.setItem(BLUR_TITLEBAR_KEY, String(titlebarBlur));
  } catch {}
  applyWindowControlsPresentation(draft.windowControlsStyle);
  try {
    localStorage.setItem(WINDOW_CONTROLS_STYLE_KEY, windowControlsStyle);
  } catch {}
  closeWindowBehavior = normalizeCloseWindowBehavior(draft.closeWindowBehavior);
  try {
    localStorage.setItem(CLOSE_WINDOW_BEHAVIOR_KEY, closeWindowBehavior);
  } catch {}
  showViewerCropButton = draft.showViewerCropButton === true;
  viewerFilmstripEnabled = draft.viewerFilmstripEnabled === true;
  try {
    localStorage.setItem(
      VIEWER_FILMSTRIP_ENABLED_KEY,
      String(viewerFilmstripEnabled),
    );
  } catch {}
  syncViewerFilmstrip();
  const nextMapNetworkEnabled = draft.mapNetworkEnabled === true;
  const mapNetworkChanged = mapNetworkEnabled !== nextMapNetworkEnabled;
  mapNetworkEnabled = nextMapNetworkEnabled;
  try {
    localStorage.setItem(MAP_NETWORK_ENABLED_KEY, String(mapNetworkEnabled));
  } catch {}
  const nextMapTileProvider = normalizeMapTileProvider(draft.mapTileProvider);
  const mapTileProviderChanged = mapTileProvider !== nextMapTileProvider;
  mapTileProvider = nextMapTileProvider;
  try {
    localStorage.setItem(MAP_TILE_PROVIDER_KEY, mapTileProvider);
  } catch {}
  syncLocationsMapNetwork();
  syncAlbumMapNetwork();
  if (mapTileProviderChanged) {
    syncLocationsMapTileProvider();
    syncAlbumMapTileProvider();
  }
  showLocationSatellite = draft.showLocationSatellite === true;
  try {
    localStorage.setItem(
      SHOW_LOCATION_SATELLITE_KEY,
      String(showLocationSatellite),
    );
  } catch {}
  syncLocationsMapSatellite();
  syncAlbumMapSatellite();
  showLocationMapButtons = draft.showLocationMapButtons === true;
  try {
    localStorage.setItem(
      SHOW_LOCATION_MAP_BUTTONS_KEY,
      String(showLocationMapButtons),
    );
  } catch {}
  syncLocationsMapButtons();
  showLocationMapFilmstrip = draft.showLocationMapFilmstrip === true;
  try {
    localStorage.setItem(
      SHOW_LOCATION_MAP_FILMSTRIP_KEY,
      String(showLocationMapFilmstrip),
    );
  } catch {}
  syncLocationsMapFilmstripVisibility();
  syncAlbumMapFilmstripVisibility();
  locationFlightSpeed = normalizeLocationFlightSpeed(draft.locationFlightSpeed);
  try {
    localStorage.setItem(LOCATION_FLIGHT_SPEED_KEY, locationFlightSpeed);
  } catch {}
  syncLocationsMapFlightSpeed();
  syncAlbumMapFlightSpeed();
  if (mapNetworkChanged) resetContextMapPreviewCache();
  syncViewerEditVisibility();
  void persistPersistentSettings();
  if (
    showUnfiledCardChanged ||
    hideAllAlbumsCardChanged ||
    albumNavigationVisibilityChanged ||
    showLibraryChevronChanged
  ) {
    if (!showUnfiledCard && isUnfiledAlbum(albumById(state.activeId))) {
      fallbackToAllAlbums();
    }
    render({ chrome: true });
  }
}

/* 菜单键盘导航：只收集当前真正可见、可点的行（收起的二级菜单不算）。 */
function menuFocusableRows() {
  const menu = $("#popMenu");
  if (!menu || menu.hidden) return [];
  return [...menu.querySelectorAll("button.menu-row")].filter(
    (row) =>
      !row.disabled &&
      !row.classList.contains("is-disabled") &&
      row.offsetParent !== null,
  );
}

function moveMenuFocus(direction) {
  const rows = menuFocusableRows();
  if (!rows.length) return;
  const index = rows.indexOf(document.activeElement);
  const next =
    index < 0
      ? direction > 0
        ? 0
        : rows.length - 1
      : (index + direction + rows.length) % rows.length;
  rows[next].focus({preventScroll:true});
  rows[next].scrollIntoView({block:"nearest",inline:"nearest"});
}

let pendingWallAction = null;

async function runWallAction(row, action) {
  if (pendingWallAction === row) return;
  pendingWallAction?.removeAttribute("aria-busy");
  pendingWallAction = row;
  row.setAttribute("aria-busy", "true");
  try {
    await action();
  } finally {
    row.removeAttribute("aria-busy");
    if (pendingWallAction === row) pendingWallAction = null;
  }
}

function openMenu(btn, kind = "create", { albumMenuEdit = false } = {}) {
  const menu = $("#popMenu");
  menu.style.removeProperty("will-change");
  menu.style.removeProperty("backdrop-filter");
  menu.style.removeProperty("-webkit-backdrop-filter");
  menu.style.removeProperty("--menu-glass-backdrop");
  menu.style.contentVisibility = "visible";
  menuSubmenuGeneration += 1;
  window.clearTimeout(albumSubmenuSwitchTimer);
  albumSubmenuSwitchTimer = 0;
  const interruptedFrame =
    !menu.hidden && getComputedStyle(menu).display !== "none"
      ? captureVisualFrame(menu)
      : null;
  window.clearTimeout(sidebarRailRevealTimer);
  sidebarRailRevealTimer = 0;
  menu.classList.remove("is-date-expanded");
  menuContentAnim?.cancel();
  menuContentAnim = null;
  menuSubmenuAnim?.cancel();
  menuSubmenuAnim = null;
  menuSubmenuContentAnim?.cancel();
  menuSubmenuContentAnim = null;
  menuHeadRadiusAnim?.cancel();
  menuHeadRadiusAnim = null;
  menuCardRadiusAnim?.cancel();
  menuCardRadiusAnim = null;
  menuCardSurfaceAnim?.cancel();
  menuCardSurfaceAnim = null;
  menuBorderRadiusAnim?.cancel();
  menuBorderRadiusAnim = null;
  menuGroupPaddingAnim?.cancel();
  menuGroupPaddingAnim = null;
  menuAnchorBottomRadiusAnim?.cancel();
  menuAnchorBottomRadiusAnim = null;
  menuBorderRadiusAnim?.cancel();
  menuBorderRadiusAnim = null;
  menu.classList.remove("is-submenu-collapsing");
  menu.style.removeProperty("--menu-submenu-collapse-ms");
  menu.style.removeProperty("--menu-submenu-collapse-ease");
  menuSubmenuCollapsing = false;
  menu.style.height = "";
  menu.style.removeProperty("max-height");
  menu.classList.remove("is-viewport-clamped");
  menu.classList.remove("has-submenu-expanded");
  menu.classList.remove("is-detached-settings-submenu-expanded");
  menu.classList.remove("is-root-switch-expanded");
  detachedSubmenuCleanup?.();
  detachedSubmenuCleanup = null;
  cancelAnimationFrame(rootSwitchScrollFrame);
  rootSwitchScrollFrame = 0;
  delete menu.dataset.rootSwitchBaseScroll;
  menuKind = kind;
  selectionMenuItems = kind === "photos" ? selectedItemsInViewOrder() : [];
  endAlbumMenuEditMode();
  albumMenuEditMode =
    albumMenuEdit &&
    btn.id === "albumMenuBtn" &&
    (kind === "album" || kind === "library");
  albumMenuHiddenDraft = albumMenuEditMode
    ? new Set(albumMenuHiddenItems)
    : null;
  settingsDraft = null;
  albumSubmenu = null;
  cameraDeviceDraftId = null;
  cameraDeviceDraftActive = false;
  cameraDeviceDraftSaving = false;
  extensionFilterDraft = new Set();
  document.documentElement.classList.toggle(
    "selection-menu-open",
    kind === "photos",
  );
  document.documentElement.classList.toggle(
    "create-menu-open",
    kind === "create",
  );
  document.documentElement.classList.toggle(
    "album-menu-open",
    kind === "album" ||
      kind === "library" ||
      kind === "rootSwitch" ||
      kind === "style",
  );
  renderMenu(kind);
  $("#popoverShield").hidden = false;
  menu.hidden = false;
  placeMenu(btn);

  menuOpen = true;
  menuAnchorBtn = btn;
  btn.classList.add("is-open");
  btn.setAttribute("aria-expanded", "true");
  if (btn.id === "albumMenuBtn") syncAlbumMenuEditButton();
  scheduleCornerMaterialSync();

  cancelMenuAnims();
  /* Both menus grow from the trigger's corner. Scaling leaves the authored
     squircle intact, so its continuous curvature never switches shape. */
  menu.style.overflow = "";
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  if (reducedMotion) {
    menuGrow = menu.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 120,
      easing: UI_EASE_OUT,
    });
    menuFade = null;
  } else if (interruptedFrame) {
    menuGrow = menu.animate(
      [interruptedFrame, { opacity: 1, transform: "scale(1)" }],
      { duration: 150, easing: UI_EASE_OUT },
    );
    menuFade = null;
  } else {
    /* iOS 17 主菜单"长出"：从触发按钮一角先以小尺寸＋只露顶部几行出现，
       再放大并向下铺开到完整高度，末段轻微回弹落定。高度裁切用 overflow
       隐藏实现，阴影随高度一起生长，不会在收尾时突然弹出。 */
    const openHeight = menu.getBoundingClientRect().height;
    menu.style.overflow = "hidden";
    menuGrow = menu.animate(
      [
        {
          opacity: 0,
          transform: "scale(0.5)",
          height: `${Math.round(openHeight * 0.3)}px`,
          offset: 0,
          easing: "cubic-bezier(0.32, 0.72, 0.42, 1)",
        },
        {
          opacity: 1,
          transform: "scale(1.01)",
          height: `${openHeight}px`,
          offset: 0.7,
          easing: "ease-out",
        },
        {
          opacity: 1,
          transform: "scale(1)",
          height: `${openHeight}px`,
          offset: 1,
        },
      ],
      { duration: 280 },
    );
    menuGrow.onfinish = () => {
      menu.style.overflow = "";
    };
    menuFade = null;
  }
}

function cancelMenuAnims() {
  menuGrow?.cancel();
  menuFade?.cancel();
  menuPushedRows.forEach((p) => p.anim?.cancel());
  menuEditorOutAnim?.cancel();
  menuRenameRowAnim?.cancel();
  menuGrow = null;
  menuFade = null;
  menuEditorOutAnim = null;
  menuRenameRowAnim = null;
}

function closeMenu({
  duration = 120,
  easing = UI_EASE_OUT,
  endScale = MENU_CLOSE_SCALE,
  collapseSubmenu = false,
} = {}) {
  const menu = $("#popMenu");
  if (!menuOpen) return menuClosePromise;
  cancelLayoutPreview?.();
  cancelLayoutPreview = null;
  if (pendingWallAction) {
    pendingWallAction.removeAttribute("aria-busy");
    pendingWallAction = null;
    photoWallPlaybackOpenSeq++;
  }
  menuSubmenuGeneration += 1;
  window.clearTimeout(albumSubmenuSwitchTimer);
  albumSubmenuSwitchTimer = 0;
  /* 焦点还在菜单里时，收起后归还给触发按钮，键盘不至于掉回 body。 */
  const focusReturnBtn = menu.contains(document.activeElement)
    ? menuAnchorBtn
    : null;
  if (albumMenuEditMode) endAlbumMenuEditMode();
  finishNumberingBranchMotion();
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  if (reducedMotion) duration = Math.min(duration, 120);
  const startFrame = captureVisualFrame(menu);
  const wasExpanded = menu.classList.contains("has-submenu-expanded");
  const renameEditor = wasExpanded
    ? menu.querySelector(".menu-rename-editor")
    : null;
  const expandedGroup = wasExpanded
    ? menu.querySelector(".menu-submenu-group.is-expanded")
    : null;
  const expandedSubmenu = collapseSubmenu
    ? expandedGroup?.querySelector(":scope > .menu-submenu")
    : null;
  const expandedAnchor = expandedSubmenu
    ? expandedGroup.querySelector(":scope > .menu-row")
    : null;
  const albumCard =
    expandedSubmenu?.classList.contains("is-album-submenu-card") === true;
  const albumCardRadii = albumCard ? albumCardRadiusRange(menu) : null;
  const expandedAnchorHeight = expandedAnchor?.offsetHeight || 44;
  const expandedSubmenuHeight = expandedSubmenu?.offsetHeight || 0;
  const collapsedMenuHeight = collapsedMainMenuHeight(menu);
  const renameEditorFrame = renameEditor
    ? captureVisualFrame(renameEditor)
    : null;
  const closingHeight = menu.getBoundingClientRect().height;
  const closingDuration =
    renameEditor && !reducedMotion
      ? Math.max(duration, 340)
      : albumCard && !reducedMotion
        ? Math.max(duration, ALBUM_SUBMENU_CLOSE_MS)
        : duration;
  /* iOS 17 收回：高度与缩放一起向触发按钮一角收拢。 */
  startFrame.height = `${closingHeight}px`;
  menu.style.overflow = "hidden";
  menuContentAnim?.cancel();
  menuContentAnim = null;
  menuSubmenuAnim?.cancel();
  menuSubmenuAnim = null;
  menuSubmenuContentAnim?.cancel();
  menuSubmenuContentAnim = null;
  menuHeadRadiusAnim?.cancel();
  menuHeadRadiusAnim = null;
  menuCardRadiusAnim?.cancel();
  menuCardRadiusAnim = null;
  menuCardSurfaceAnim?.cancel();
  menuCardSurfaceAnim = null;
  /* 整菜单关闭时保留当前展开高度。先把高度清零会露出一帧未展开菜单，
     看起来就是时间编辑面板退出时闪了一下。 */
  menu.style.height =
    wasExpanded && closingHeight > 0 ? `${closingHeight}px` : "";
  albumSubmenu = null;
  albumNumberingBranch = null;
  cameraDeviceDraftId = null;
  cameraDeviceDraftActive = false;
  cameraDeviceDraftSaving = false;
  menuOpen = false;
  settingsDraft = null;
  document.documentElement.classList.remove("selection-menu-open");
  document.documentElement.classList.remove("create-menu-open");
  document.documentElement.classList.remove("album-menu-open");
  menuAnchorBtn?.classList.remove("is-open");
  menuAnchorBtn?.setAttribute("aria-expanded", "false");
  menuAnchorBtn = null;
  scheduleCornerMaterialSync();

  if (renameEditor && !reducedMotion) {
    /* 保存后不要只让整张菜单淡掉。先让命名框在原位淡出，
       同时解除下面菜单行的模糊和缩小，让「相簿更名」一行自然接回来。 */
    mainMenuRows(menu).forEach((row) => {
      row.classList.remove("is-menu-receding");
    });
    renameEditor
      .closest(".menu-submenu-group")
      ?.classList.remove("is-expanded");
    renameEditor.style.pointerEvents = "none";
  }

  if (expandedSubmenu && !reducedMotion) {
    /* 点排序选项时，整张菜单开始淡出的同一帧里，展开区也快速收拢。
       先把被模糊的行恢复为可布局状态，再并行做高度、圆角和底色退场。 */
    mainMenuRows(menu).forEach((row) => {
      row.classList.remove("is-menu-receding", "is-hover-pinned");
      row.inert = false;
      row.removeAttribute("aria-hidden");
    });
    expandedGroup.classList.remove("is-expanded");
    if (albumCard) {
      expandedGroup.classList.add("is-submenu-card", "is-collapsing-card");
    }
    expandedSubmenu.style.height = `${expandedSubmenuHeight}px`;
    if (menuInlinePush) {
      for (const p of menuPushedRows) {
        p.anim?.cancel();
        p.row.style.overflow = "hidden";
        p.anim = p.row.animate(
          [
            { height: "0px", opacity: 0 },
            { height: `${p.base}px`, opacity: 1 },
          ],
          { duration: closingDuration, easing, fill: "forwards" },
        );
      }
    }
    expandedAnchor?.classList.add("is-menu-anchor-closing");
    menuSubmenuCollapsing = true;
    menu.classList.add("is-submenu-collapsing");
    menu.style.setProperty(
      "--menu-submenu-collapse-ms",
      `${albumCard ? ALBUM_SUBMENU_CLOSE_MS : closingDuration}ms`,
    );
    menu.style.setProperty(
      "--menu-submenu-collapse-ease",
      albumCard ? ALBUM_SUBMENU_CLOSE_EASING : MENU_MOTION_EASING,
    );
    startFrame.height = `${closingHeight}px`;
  }

  cancelMenuAnims();
  const closingScale = Math.min(endScale, visualScaleOf(startFrame));
  const editorOutDuration =
    renameEditor && !reducedMotion ? Math.min(200, closingDuration - 120) : 0;
  if (renameEditor && renameEditorFrame && !reducedMotion) {
    const editorEndScale = Math.min(0.985, visualScaleOf(renameEditorFrame));
    const renameRow = renameEditor
      .closest(".menu-submenu-group")
      ?.querySelector(":scope > .menu-row");
    menuEditorOutAnim = renameEditor.animate(
      [
        renameEditorFrame,
        { opacity: 0, transform: `scale(${editorEndScale})` },
      ],
      {
        duration: editorOutDuration,
        easing: "ease-out",
        fill: "forwards",
      },
    );
    if (renameRow) {
      const rowInDelay = Math.max(70, editorOutDuration - 120);
      menuRenameRowAnim = renameRow.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: Math.max(80, editorOutDuration - rowInDelay),
        delay: rowInDelay,
        easing: "ease-out",
        fill: "both",
      });
    }
  }
  if (expandedSubmenu && !reducedMotion) {
    const fromRadius = expandedAnchor
      ? getComputedStyle(expandedAnchor).borderTopLeftRadius
      : "0px";
    let albumRadiusFrames = null;
    if (albumCard) {
      menuSubmenuAnim = expandedSubmenu.animate(
        albumSubmenuHeightFrames(
          expandedSubmenuHeight,
          [],
          expandedAnchorHeight,
        ),
        {
          duration: ALBUM_SUBMENU_CLOSE_MS,
          easing: ALBUM_SUBMENU_CLOSE_EASING,
          fill: "forwards",
        },
      );
      menuSubmenuContentAnim = null;
      albumRadiusFrames = albumSubmenuRadiusFrames([], albumCardRadii, {
        reverse: true,
        keepBottomRadius:
          !expandedAnchor || menuRowsBelow(menu, expandedAnchor).length === 0,
      });
      menuCardRadiusAnim = expandedSubmenu.animate(albumRadiusFrames, {
        duration: ALBUM_SUBMENU_CLOSE_MS,
        easing: ALBUM_SUBMENU_CLOSE_EASING,
        fill: "forwards",
      });
    } else {
      menuSubmenuAnim = expandedSubmenu.animate(
        [
          { height: `${expandedSubmenuHeight}px`, opacity: 1 },
          { height: "0px", opacity: 0 },
        ],
        { duration: closingDuration, easing, fill: "forwards" },
      );
      const inner = expandedSubmenu.querySelector(".menu-submenu-inner");
      menuSubmenuContentAnim =
        inner?.animate(
          [{ transform: "translateY(0)" }, { transform: "translateY(-20px)" }],
          { duration: closingDuration, easing, fill: "forwards" },
        ) || null;
    }
    if (expandedAnchor) {
      menuHeadRadiusAnim = albumRadiusFrames
        ? expandedAnchor.animate(
            albumSubmenuHeadRadiusFrames(albumRadiusFrames),
            {
              duration: ALBUM_SUBMENU_CLOSE_MS,
              easing: ALBUM_SUBMENU_CLOSE_EASING,
              fill: "forwards",
            },
          )
        : expandedAnchor.animate(
            [
              {
                borderTopLeftRadius: fromRadius,
                borderTopRightRadius: fromRadius,
              },
              { borderTopLeftRadius: "0px", borderTopRightRadius: "0px" },
            ],
            { duration: closingDuration, easing, fill: "forwards" },
          );
    }
  }
  const closingEndFrame = {
    opacity: 0,
    transform: `scale(${closingScale})`,
    height: `${Math.round(closingHeight * 0.3)}px`,
  };
  if (expandedSubmenu)
    closingEndFrame.height = menuInlinePush
      ? `${closingHeight}px`
      : `${collapsedMenuHeight}px`;
  const closingFrames = reducedMotion
    ? [{ opacity: startFrame.opacity }, { opacity: 0 }]
    : [startFrame, closingEndFrame];
  const anim = menu.animate(
    closingFrames,
    reducedMotion
      ? {
          duration: closingDuration,
          easing,
          fill: "forwards",
        }
      : renameEditor
        ? {
            duration: closingDuration - editorOutDuration,
            delay: editorOutDuration,
            easing,
            fill: "both",
          }
        : {
            duration: closingDuration,
            easing,
            fill: "forwards",
          },
  );
  menuGrow = anim;
  let resolveClosed;
  const closed = new Promise((resolve) => {
    resolveClosed = resolve;
  });
  menuClosePromise = closed;
  const finishClose = () => {
    if (menuGrow !== anim) {
      /* 收起动画播到一半又被点开：交给新的那次管，但等待者不能悬空。 */
      resolveClosed?.();
      resolveClosed = null;
      return;
    }
    /* 先隐藏再释放动画。若在 onfinish 里让未填充的动画直接取消，
       GPU 可能在下一帧先绘回 opacity: 1 的菜单，收尾就会闪一下。 */
    menu.hidden = true;
    /* 某些 Windows 显卡驱动在「backdrop-filter + transform/height 动画」
       结束后会把菜单内容留在合成层上，形成关闭后仍浮在照片上方的残影。
       隐藏后主动撤掉滤镜和动画提升并清空节点，下一帧就会释放旧图层。 */
    menu.style.setProperty("--menu-glass-backdrop", "none");
    menu.style.setProperty("will-change", "auto");
    menu.style.contentVisibility = "hidden";
    menu.replaceChildren();
    menu.style.overflow = "";
    menuPushedRows.forEach((p) => {
      p.anim?.cancel();
      p.row.style.overflow = "";
    });
    menuPushedRows = [];
    menuInlinePush = false;
    anim.cancel();
    if (
      focusReturnBtn?.isConnected &&
      (document.activeElement === document.body ||
        document.activeElement === null)
    ) {
      focusReturnBtn.focus();
    }
    menuEditorOutAnim?.cancel();
    menuRenameRowAnim?.cancel();
    menuSubmenuAnim?.cancel();
    menuSubmenuContentAnim?.cancel();
    menuHeadRadiusAnim?.cancel();
    menuCardRadiusAnim?.cancel();
    menuCardSurfaceAnim?.cancel();
    menuGroupPaddingAnim?.cancel();
    menuAnchorBottomRadiusAnim?.cancel();
    menuEditorOutAnim = null;
    menuRenameRowAnim = null;
    menuSubmenuAnim = null;
    menuSubmenuContentAnim = null;
    menuHeadRadiusAnim = null;
    menuCardRadiusAnim = null;
    menuCardSurfaceAnim = null;
    menuGroupPaddingAnim = null;
    menuAnchorBottomRadiusAnim = null;
    expandedSubmenu?.style.removeProperty("height");
    expandedGroup?.style.removeProperty("padding-bottom");
    expandedGroup?.classList.remove(
      "is-submenu-card",
      "is-collapsing-card",
      "has-current-choice",
    );
    expandedSubmenu?.style.removeProperty("--submenu-card-top-radius");
    expandedSubmenu?.style.removeProperty("opacity");
    expandedAnchor?.style.removeProperty("--submenu-card-top-radius");
    menu.classList.remove("is-submenu-collapsing");
    menu.style.removeProperty("--menu-submenu-collapse-ms");
    menu.style.removeProperty("--menu-submenu-collapse-ease");
    menuSubmenuCollapsing = false;
    menu.classList.remove("is-date-expanded");
    menu.classList.remove("is-detached-settings-submenu-expanded");
    menu.classList.remove("is-root-switch-expanded");
    detachedSubmenuCleanup?.();
    detachedSubmenuCleanup = null;
    cancelAnimationFrame(rootSwitchScrollFrame);
    rootSwitchScrollFrame = 0;
    menu.style.height = "";
    menu.classList.remove("has-submenu-expanded");
    if (menu.dataset.rootSwitchBaseScroll != null) {
      menu.scrollTop = Number(menu.dataset.rootSwitchBaseScroll) || 0;
      delete menu.dataset.rootSwitchBaseScroll;
    }
    $("#popoverShield").hidden = true;
    menuGrow = null;
    resolveClosed?.();
    resolveClosed = null;
  };
  anim.onfinish = finishClose;
  /* 后台窗口可能暂停 WAAPI；兜底计时仍会完成隐藏与清理，
    并只在菜单真正隐藏后唤醒确认流程。 */
  window.setTimeout(finishClose, Math.max(120, closingDuration + 100));
  return closed;
}

const toggleMenu = (btn, kind) =>
  menuOpen ? closeMenu() : openMenu(btn, kind);
const albumMenuKindForCurrentView = () =>
  state.activeId === "library" ? "library" : "album";
$("#moreTopBtn").addEventListener("click", (e) => {
  e.stopPropagation();
  toggleMenu($("#moreTopBtn"), "photos");
});
$("#albumMenuBtn").addEventListener("click", (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (activeAlbumNavigationSeq) return;
  if (state.filmstrip) {
    setFilmstripMode(false);
    return;
  }
  const button = $("#albumMenuBtn");
  const kind = albumMenuKindForCurrentView();
  if (menuOpen && menuKind === kind && albumMenuEditMode) {
    endAlbumMenuEditMode({ commit: true });
    closeMenu();
    return;
  }
  toggleMenu(button, kind);
});
$("#albumMenuBtn").addEventListener("contextmenu", (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (activeAlbumNavigationSeq) return;
  const button = $("#albumMenuBtn");
  const kind = albumMenuKindForCurrentView();
  if (menuOpen && menuKind === kind && albumMenuEditMode) return;
  openMenu(button, kind, { albumMenuEdit: true });
});
$("#filmstripBtn").addEventListener("click", (e) => {
  e.stopPropagation();
  setFilmstripMode(!state.filmstrip);
});
document.addEventListener("click", (event) => {
  if (
    !event.target.closest("[data-wall-album-confirm-kind]") ||
    event.target.closest("[data-wall-album-confirm-kind]").hidden
  ) {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
  if (state.mosaicWallSelectMode) void confirmMosaicWallAlbumSelection();
  else if (state.filmrollWallSelectMode)
    void confirmFilmrollWallAlbumSelection();
  else if (state.masonryWallSelectMode) void confirmMasonryWallAlbumSelection();
  else void confirmPhotoWallAlbumSelection();
});

/* 普通菜单在窗口尺寸变化后收起，避免菜单与触发按钮错位。 */
window.addEventListener("resize", () => {
  if (menuOpen && menuAnchorBtn) placeMenu(menuAnchorBtn);
  schedulePhotoGridLayout();
  scheduleAlbumGridSpacing();
  syncLocationsMapRailState();
  syncAlbumMapRailState();
});

if (typeof ResizeObserver === "function") {
  const contentResizeObserver = new ResizeObserver(() => {
    schedulePhotoGridLayout();
    scheduleAlbumGridSpacing();
  });
  contentResizeObserver.observe($("#content"));
}

/* 点菜单外时，如果还有筛选 / 类型 / 排序的二级菜单开着，先只收回二级菜单；
   再点一次才会关闭整个三横杠弹窗。 */
function collapseMenuSubmenuFirst() {
  if (!menuOpen || !albumSubmenu) return false;
  const menu = $("#popMenu");
  if (!menu.querySelector(".menu-submenu")) return false;
  albumSubmenu = null;
  animateMenuContent(menuKind);
  return true;
}

function finishNumberingBranchMotion() {
  const motion = numberingBranchMotion;
  if (!motion) return;
  numberingBranchMotion = null;
  motion.animations.forEach((animation) => animation.cancel());
  if (motion.inner.isConnected)
    motion.inner.style.height = `${motion.innerHeight}px`;
  if (motion.layer.isConnected) {
    motion.layer.style.height = `${motion.layerHeight}px`;
    motion.layer.classList.remove("is-numbering-branch-animating");
  }
  if (!motion.collapse && motion.options?.isConnected) {
    motion.options.style.height = `${motion.optionsHeight}px`;
  }
  if (motion.menu.isConnected && menuOpen) {
    motion.menu.style.height = `${motion.menuHeight}px`;
  }
  if (motion.collapse) {
    motion.options?.remove();
    for (const row of motion.rows) {
      row.classList.remove(
        "is-numbering-branch-head",
        "is-menu-receding",
        "is-numbering-branch-covered",
        "is-hover-pinned",
      );
      row.inert = false;
      row.removeAttribute("aria-hidden");
      row.setAttribute("aria-expanded", "false");
      row.querySelector(".menu-submenu-chevron")?.classList.remove("is-open");
    }
  }
}

function refreshNumberingMenuBranch(branch) {
  const menu = $("#popMenu");
  const layer = menu.querySelector(".menu-numbering-submenu");
  const inner = layer?.querySelector(".menu-submenu-inner");
  if (!layer || !inner) return;
  if (numberingBranchMotion) return;
  finishNumberingBranchMotion();

  const rows = [...inner.querySelectorAll("[data-numbering-branch]")];
  const header = branch
    ? rows.find((row) => row.dataset.numberingBranch === branch)
    : inner.querySelector(".is-numbering-branch-head");
  const options = inner.querySelector(".menu-numbering-branch-options");
  if (!header || branch === albumNumberingBranch) {
    if (!branch && !options) return;
  }
  /* 外层卡片会随普通二级菜单缩放；分支高度必须使用不受 transform
     影响的布局值，才能沿原有节奏连续推拉。 */
  const oldInnerHeight = inner.offsetHeight;
  const oldLayerHeight = layer.offsetHeight;
  const oldMenuHeight = menu.offsetHeight;
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const fromHeadRadius = getComputedStyle(header).borderTopLeftRadius;
  const expandedHeadRadius = `${
    (Number.parseFloat(getComputedStyle(menu).borderTopLeftRadius) || 30) /
    (reducedMotion ? 1 : ALBUM_CARD_SCALE)
  }px`;
  const rootView = inner.querySelector(".menu-numbering-view");
  const baseInnerHeight = rootView?.offsetHeight || oldInnerHeight;
  const collapsing = !branch;
  let content = null;
  let newInnerHeight = baseInnerHeight;
  let optionsHeight = 0;

  if (!collapsing) {
    albumNumberingBranch = branch;
    for (const row of rows) {
      const active = row === header;
      row.classList.toggle("is-numbering-branch-head", active);
      row.classList.toggle("is-menu-receding", !active);
      row.classList.toggle(
        "is-numbering-branch-covered",
        !active && row.offsetTop > header.offsetTop,
      );
      row.inert = !active;
      row.setAttribute("aria-expanded", String(active));
      row
        .querySelector(".menu-submenu-chevron")
        ?.classList.toggle("is-open", active);
    }
    const nested = document.createElement("div");
    nested.className = "menu-numbering-branch-options";
    nested.style.top = `${header.offsetTop + header.offsetHeight}px`;
    nested.innerHTML = `<div class="menu-numbering-options-inner">${numberingBranchOptionsHTML(
      branch,
    )}</div>`;
    inner.append(nested);
    content = nested.querySelector(".menu-numbering-options-inner");
    optionsHeight = content?.offsetHeight || 0;
    newInnerHeight = Math.max(
      baseInnerHeight,
      header.offsetTop + header.offsetHeight + optionsHeight,
    );
    const availableBelow =
      window.innerHeight - layer.getBoundingClientRect().top - POPOVER_EDGE_GAP;
    if (newInnerHeight > availableBelow) {
      inner.style.maxHeight = `${Math.max(header.offsetHeight, availableBelow)}px`;
      inner.style.overflowY = "auto";
      inner.style.overscrollBehavior = "contain";
    }
    numberingBranchMotion = {
      animations: [],
      inner,
      layer,
      menu,
      options: nested,
      content,
      optionsHeight,
      rows,
      collapse: false,
      innerHeight: Math.round(newInnerHeight),
      layerHeight: 0,
      menuHeight: 0,
    };
    nested.style.height = "0px";
  } else {
    albumNumberingBranch = null;
    for (const row of rows) {
      if (!row.classList.contains("is-numbering-branch-covered")) {
        row.classList.remove("is-menu-receding");
      }
      row.inert = false;
      row.removeAttribute("aria-hidden");
    }
    header.querySelector(".menu-submenu-chevron")?.classList.remove("is-open");
    header.setAttribute("aria-expanded", "false");
    content = options?.querySelector(".menu-numbering-options-inner") || null;
    optionsHeight = content?.offsetHeight || 0;
    numberingBranchMotion = {
      animations: [],
      inner,
      layer,
      menu,
      options,
      content,
      optionsHeight,
      rows,
      collapse: true,
      innerHeight: Math.round(baseInnerHeight),
      layerHeight: 0,
      menuHeight: 0,
    };
  }

  const newLayerHeight = Math.max(
    0,
    oldLayerHeight + newInnerHeight - oldInnerHeight,
  );
  const newMenuHeight = Math.max(
    0,
    oldMenuHeight + newLayerHeight - oldLayerHeight,
  );
  numberingBranchMotion.layerHeight = Math.round(newLayerHeight);
  numberingBranchMotion.menuHeight = Math.round(newMenuHeight);

  inner.style.height = `${oldInnerHeight}px`;
  layer.style.height = `${oldLayerHeight}px`;
  menu.style.height = `${oldMenuHeight}px`;
  layer.classList.add("is-numbering-branch-animating");

  const timing = {
    duration: reducedMotion ? 1 : MENU_MOTION_DURATION_MS,
    easing: MENU_MOTION_EASING,
    fill: "forwards",
  };
  const animations = [
    inner.animate(
      [{ height: `${oldInnerHeight}px` }, { height: `${newInnerHeight}px` }],
      timing,
    ),
    layer.animate(
      [{ height: `${oldLayerHeight}px` }, { height: `${newLayerHeight}px` }],
      timing,
    ),
    menu.animate(
      [{ height: `${oldMenuHeight}px` }, { height: `${newMenuHeight}px` }],
      timing,
    ),
    header.animate(
      [
        {
          borderTopLeftRadius: fromHeadRadius,
          borderTopRightRadius: fromHeadRadius,
        },
        {
          borderTopLeftRadius: collapsing ? "0px" : expandedHeadRadius,
          borderTopRightRadius: collapsing ? "0px" : expandedHeadRadius,
        },
      ],
      timing,
    ),
  ];
  if (numberingBranchMotion.options) {
    const oldOptionsHeight = collapsing
      ? numberingBranchMotion.content?.offsetHeight || 0
      : 0;
    if (collapsing) {
      numberingBranchMotion.options.style.height = `${oldOptionsHeight}px`;
    }
    animations.push(
      numberingBranchMotion.options.animate(
        [
          { height: `${oldOptionsHeight}px` },
          {
            height: collapsing
              ? "0px"
              : `${numberingBranchMotion.content?.offsetHeight || 0}px`,
          },
        ],
        timing,
      ),
    );
  }
  if (content) {
    animations.push(
      content.animate(
        [
          {
            opacity: collapsing ? 1 : 0,
            transform: collapsing ? "translateY(0)" : "translateY(-20px)",
          },
          {
            opacity: collapsing ? 0 : 1,
            transform: collapsing ? "translateY(-20px)" : "translateY(0)",
          },
        ],
        timing,
      ),
    );
  }
  numberingBranchMotion.animations = animations;
  Promise.allSettled(animations.map((animation) => animation.finished)).then(
    () => {
      if (numberingBranchMotion?.animations === animations) {
        finishNumberingBranchMotion();
      }
    },
  );
}

$("#popMenu").addEventListener("click", (e) => {
  if (albumMenuEditMode) {
    const row = e.target.closest('[data-menu-edit-choice="true"]');
    if (row) {
      e.preventDefault();
      e.stopPropagation();
      toggleAlbumMenuChoice(row);
    }
    return;
  }
  if (menuSubmenuCollapsing) {
    e.preventDefault();
    e.stopPropagation();
    const reopeningGroup = e.target.closest("[data-submenu-back]");
    if (reopeningGroup) {
      albumSubmenu =
        reopeningGroup.closest(".menu-submenu-group")?.dataset.submenuGroup ||
        null;
      return;
    }
    const wallMode = e.target.closest("[data-photo-wall-mode]")?.dataset
      .photoWallMode;
    const menuId = e.target.closest("[data-menu-id]")?.dataset.menuId;
    if (wallMode) {
      const kind = wallPlayMenuKind;
      setTimeout(() => {
        closeMenu({ duration: 0 });
        runWallPlayMode(kind, wallMode);
      }, 280);
    } else if (menuId === "photoWall" || menuId === "map") {
      setTimeout(() => {
        if (menuId === "map") {
          openCurrentCollectionMap();
        } else if (state.activeId === "library") {
          setPhotoWall(true);
        } else {
          startCurrentPhotoWallAlbumPlayback();
        }
      }, 280);
    }
    return;
  }
  const rootSwitchMenuOpen = menuKind === "rootSwitch";
  const removeRootButton = e.target.closest("[data-remove-root]");
  if (removeRootButton && rootSwitchMenuOpen) {
    e.preventDefault();
    e.stopPropagation();
    void removeRoot(Number(removeRootButton.dataset.removeRoot));
    return;
  }
  const rootChoice = e.target.closest("[data-root-switch]");
  if (rootChoice && rootSwitchMenuOpen) {
    e.preventDefault();
    e.stopPropagation();
    const rootId = Number(rootChoice.dataset.rootSwitch);
    if (rootId === Number(state.activeRootId)) closeMenu({ duration: 120 });
    else void switchRoot(rootId);
    return;
  }
  const photoStyle =
    menuKind === "style" ||
    ((menuKind === "album" || menuKind === "library") &&
      albumSubmenu === "style")
      ? e.target.closest("[data-photo-style]")
      : null;
  if (photoStyle) {
    e.preventDefault();
    e.stopPropagation();
    applyPhotoStyle(photoStyle.dataset.photoStyle);
    return;
  }
  const photoWallMode = e.target.closest("[data-photo-wall-mode]");
  if (photoWallMode && menuKind === "photoWallPlay") {
    const mode = photoWallMode.dataset.photoWallMode;
    closeMenu({ duration: 150 });
    runWallPlayMode(wallPlayMenuKind, mode);
    return;
  }
  const albumOptions = menuKind === "album" || menuKind === "library";
  if (albumOptions && !ensureActiveLibraryFeature()) return;
  /* 展开筛选 / 类型 / 排序时，其他行被模糊并盖住了。它们视觉上已经是背景，
     点这些地方要和点弹窗外面一样：先收回二级菜单，不触发下面那一行。
     照片菜单里的时间编辑器也遵守同一规则，收回卡片但保留三点菜单。 */
  const immediateViewCommand = e.target.closest(
    '[data-menu-id="photoWall"], [data-menu-id="map"]',
  );
  if (
    albumSubmenu &&
    !immediateViewCommand &&
    !e.target.closest(".menu-submenu-group.is-expanded")
  ) {
    const nextMenuId = e.target.closest("[data-menu-id]")?.dataset.menuId;
    const nextSubmenu = nextMenuId
      ? ALBUM_MENU_SUBMENUS[nextMenuId] || null
      : null;
    if (nextSubmenu) {
      /* 快速扫过多个二级入口时只认最后一站。40ms 的尾随合并足以避开
         连续点击造成的重复重建，又不会让人感到等待。 */
      window.clearTimeout(albumSubmenuSwitchTimer);
      albumSubmenuSwitchTimer = window.setTimeout(() => {
        albumSubmenuSwitchTimer = 0;
        if (!menuOpen || !albumSubmenu || albumSubmenu === nextSubmenu) return;
        albumSubmenu = nextSubmenu;
        if (nextSubmenu === "numbering") albumNumberingBranch = null;
        renderMenu(menuKind);
        animateMenuContent(menuKind);
      }, ALBUM_SUBMENU_SWITCH_DELAY_MS);
      return;
    }
    window.clearTimeout(albumSubmenuSwitchTimer);
    albumSubmenuSwitchTimer = 0;
    albumSubmenu = null;
    animateMenuContent(menuKind);
    return;
  }
  const cameraDeviceCommit = e.target.closest("[data-camera-commit]");
  if (
    cameraDeviceCommit &&
    menuKind === "photos" &&
    albumSubmenu === "cameraDevice"
  ) {
    e.preventDefault();
    e.stopPropagation();
    if (!cameraDeviceDraftActive || cameraDeviceDraftSaving) return;
    cameraDeviceDraftSaving = true;
    syncCameraDeviceDraftUI();
    void saveSelectedCameraDevice(cameraDeviceDraftId);
    return;
  }
  const cameraDeviceRow = e.target.closest("[data-camera-device]");
  if (
    cameraDeviceRow &&
    menuKind === "photos" &&
    albumSubmenu === "cameraDevice"
  ) {
    e.preventDefault();
    e.stopPropagation();
    if (cameraDeviceDraftSaving) return;
    cameraDeviceDraftId = cameraDeviceRow.dataset.cameraDevice || null;
    cameraDeviceDraftActive = true;
    syncCameraDeviceDraftUI();
    return;
  }
  if (albumOptions && e.target.closest("[data-filter-editor]")) return;
  if (albumOptions && albumSubmenu === "extension" && e.target.closest("[data-invert]")) {
    extensionFilterDraft = new Set(availableFileExtensions().filter(key => !extensionFilterDraft.has(key)));
    syncExtensionFilterDraftUI();
    return;
  }
  const extensionConfirm = e.target.closest("[data-extension-confirm]");
  if (extensionConfirm && albumOptions && albumSubmenu === "extension") {
    e.preventDefault();
    e.stopPropagation();
    if (!extensionFilterDraft.size) return;
    const selected = new Set(extensionFilterDraft);
    closeMenu();
    applyExtensionFilter(selected);
    return;
  }
  const back = e.target.closest("[data-submenu-back]");
  const cameraDeviceBack =
    back && menuKind === "photos" && albumSubmenu === "cameraDevice";
  if (back && (albumOptions || cameraDeviceBack)) {
    if ($("#popMenu").classList.contains("is-submenu-collapsing")) {
      /* 收回途中再次点标题：把目标记回来，收回收尾时在同一帧重新展开。 */
      albumSubmenu =
        back.closest(".menu-submenu-group")?.dataset.submenuGroup || null;
      return;
    }
    if (cameraDeviceBack && cameraDeviceDraftSaving) return;
    if (cameraDeviceBack) {
      cameraDeviceDraftId = null;
      cameraDeviceDraftActive = false;
    }
    albumSubmenu = null;
    animateMenuContent(menuKind);
    return;
  }
  const filterRow = e.target.closest("[data-filter-kind]");
  if (filterRow && albumOptions) {
    const kind = filterRow.dataset.filterKind;
    closeMenu();
    if (
      kind !== "all" &&
      !state.albumItemsRaw.some((item) => item.kind === kind)
    ) {
      toast(`这个相簿里还没有${kind === "photo" ? "照片" : "视频"}`);
      return;
    }
    applyAlbumFilter(kind);
    return;
  }
  const locationRow = e.target.closest("[data-location-filter]");
  if (locationRow && albumOptions && albumSubmenu === "locationFilter") {
    e.preventDefault();
    e.stopPropagation();
    const kind = locationRow.dataset.locationFilter;
    closeMenu();
    applyLocationFilter(kind);
    return;
  }
  const typeRow = e.target.closest("[data-type-kind]");
  if (typeRow && albumOptions) {
    const kind = typeRow.dataset.typeKind;
    closeMenu();
    applyAlbumType(kind);
    return;
  }
  const allExtensionsRow = e.target.closest("[data-extension-filter-all]");
  if (allExtensionsRow && albumOptions && albumSubmenu === "extension") {
    /* 「全部」是直接生效的完成动作，不是待确认的勾选草稿：
       点击后连同三横杠菜单一起收起，并立即恢复当前可选范围内的全部项目。 */
    const allExtensions = new Set(availableFileExtensions());
    closeMenu();
    applyExtensionFilter(allExtensions);
    return;
  }
  const extensionRow = e.target.closest("[data-file-extension-filter]");
  if (extensionRow && albumOptions && albumSubmenu === "extension") {
    const key = extensionRow.dataset.fileExtensionFilter;
    if (extensionFilterDraft.has(key)) extensionFilterDraft.delete(key);
    else extensionFilterDraft.add(key);
    syncExtensionFilterDraftUI();
    return;
  }
  const numberingBranch = e.target.closest("[data-numbering-branch]");
  if (numberingBranch && albumOptions && albumSubmenu === "numbering") {
    const branch = numberingBranch.dataset.numberingBranch;
    if (albumNumberingBranch && albumNumberingBranch !== branch) return;
    refreshNumberingMenuBranch(albumNumberingBranch === branch ? null : branch);
    return;
  }
  const numberingFormat = e.target.closest("[data-numbering-format]");
  if (numberingFormat && albumOptions && albumSubmenu === "numbering") {
    closeMenu({ duration: MENU_SUBMENU_CLOSE_MS, collapseSubmenu: true });
    void beginFilenameNumbering(numberingFormat.dataset.numberingFormat);
    return;
  }
  const numberingTime = e.target.closest("[data-numbering-time]");
  if (numberingTime && albumOptions && albumSubmenu === "numbering") {
    closeMenu({ duration: MENU_SUBMENU_CLOSE_MS, collapseSubmenu: true });
    beginTimeNumbering(numberingTime.dataset.numberingTime);
    return;
  }
  const sortRow = e.target.closest("[data-sort-kind]");
  if (sortRow && albumOptions) {
    const kind = sortRow.dataset.sortKind;
    closeMenu({ duration: MENU_SUBMENU_CLOSE_MS, collapseSubmenu: true });
    applyAlbumSort(kind);
    return;
  }
  const row = e.target.closest("[data-menu]");
  if (!row) return;
  const label = row.dataset.menu;
  const menuId = row.dataset.menuId || null;
  const actionItems =
    menuKind === "photos" && selectionMenuItems.length
      ? selectionMenuItems
      : selectedItemsInViewOrder();
  if (albumOptions && menuId === "slideshow") {
    if (!ensureActiveLibraryFeature()) return;
    const slideshowItems = photoWallCandidates(state.items);
    if (!slideshowItems.length) return;
    const slideshowTitle =
      $("#viewTitle").textContent.trim() ||
      (state.activeId === "library"
        ? interfaceDisplayName("library")
        : albumDisplayName(albumById(state.activeId) || {}));
    closeMenu({ duration: 0, collapseSubmenu: true });
    window.albumSlideshow?.open({
      items: slideshowItems,
      title: slideshowTitle,
    });
    return;
  }
  if (albumOptions && menuId === "masonryWall") {
    void runWallAction(row, startCurrentMasonryWall);
    return;
  }
  if (albumOptions && menuId === "mosaicWall") {
    void runWallAction(row, startCurrentMosaicWall);
    return;
  }
  if (albumOptions && menuId === "filmrollWall") {
    void runWallAction(row, startCurrentFilmrollWall);
    return;
  }
  if (albumOptions && menuId === "photoWall") {
    if (state.activeId === "library") setPhotoWall(true);
    else startCurrentPhotoWallAlbumPlayback();
    return;
  }
  if (albumOptions && menuId === "filmstrip") {
    setFilmstripMode(!state.filmstrip);
    return;
  }
  if (albumOptions && menuId === "rating") {
    closeMenu();
    setRatingMode(!state.ratingMode);
    return;
  }
  if (menuKind === "create") {
    closeMenu();
    createAlbum(label === "新建文件夹" ? "folder" : "album");
    return;
  }
  if (albumOptions) {
    const optionsKind = menuKind;
    if (ALBUM_MENU_SUBMENUS[menuId]) {
      albumSubmenu = ALBUM_MENU_SUBMENUS[menuId];
      if (albumSubmenu === "numbering") albumNumberingBranch = null;
      animateMenuContent(menuKind);
      return;
    }
    if (optionsKind === "album" && menuId === "rename") {
      albumSubmenu = "rename";
      animateMenuContent(menuKind);
      return;
    }
    if (optionsKind === "album" && menuId === "delete") {
      closeMenu();
      deleteCurrentAlbum(Number(state.activeId));
      return;
    }
    if (menuId === "map") {
      closeMenu({ duration: 0, collapseSubmenu: true });
      openCurrentCollectionMap();
      return;
    }
    closeMenu();
    toast(`「${label}」还没做，下一步再做`);
    return;
  }
  if (label === "调整时间") {
    if (!actionItems.length) {
      closeMenu();
      toast("所选项目已变化，请重新选择");
      return;
    }
    albumSubmenu = "date";
    animateMenuContent(menuKind);
    return;
  }
  if (label === "调整设备") {
    if (!actionItems.length) {
      closeMenu();
      toast("所选项目已变化，请重新选择");
      return;
    }
    cameraDeviceDraftId = currentSharedCameraOverrideId(actionItems);
    cameraDeviceDraftActive = false;
    cameraDeviceDraftSaving = false;
    albumSubmenu = "cameraDevice";
    animateMenuContent(menuKind);
    return;
  }
  if (label === "调整位置") {
    const items = [...actionItems];
    if (!items.length) {
      closeMenu();
      toast("所选项目已变化，请重新选择");
      return;
    }
    closeMenu();
    const canUseMapView =
      state.activeId === "library" ||
      (typeof state.activeId === "number" && albumById(state.activeId));
    if (items.length >= 2 && canUseMapView) {
      openLocationAssign(items);
    } else {
      void askMetadataLocation(items);
    }
    return;
  }
  if (label === "还原评级") {
    closeMenu();
    void restoreSelectedRating(actionItems);
    return;
  }
  if (label === "还原位置" || label === "还原时间") {
    void restoreSelectedMetadata(
      label === "还原位置" ? "location" : "date",
      actionItems,
    );
    return;
  }
  if (label === "还原设备") {
    void saveSelectedCameraDevice(null, actionItems);
    return;
  }
  closeMenu();
  if (label === "加入相簿" || label === "移动到相簿") {
    if (!actionItems.length) {
      toast("所选项目已变化，请重新选择");
      return;
    }
    openCopyTargetView(label === "移动到相簿" ? "move" : "add");
    return;
  }
  if (label === "拷贝项目") {
    copySelectedItems(actionItems);
    return;
  }
  if (label === "导出项目") {
    exportSelectedItems(actionItems);
    return;
  }
  if (label === "移出相簿") {
    if (!actionItems.length) {
      toast("所选项目已变化，请重新选择");
      return;
    }
    removeSelectedFromAlbum(actionItems);
    return;
  }
  if (label === "收藏项目" || label === "取消收藏") {
    favoriteSelectedItems(actionItems);
    return;
  }
  toast(`「${label}」还没做，下一步再做`);
});

$("#popoverShield").addEventListener("click", (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (albumSubmenu === "cameraDevice") {
    closeMenu();
    return;
  }
  if (collapseMenuSubmenuFirst()) return;
  closeMenu();
});

document.addEventListener("click", (e) => {
  /* 用事件路径判断点在没点在里面：展开相簿时列表会重排，
     被点的那一行当场就从 DOM 上摘掉了，那时候 e.target.closest(...) 就查不出来了 */
  const path = e.composedPath();
  const inside = (...ids) =>
    path.some((el) => el instanceof Element && ids.includes(el.id));
  if (
    menuOpen &&
    !inside(
      "popMenu",
      "moreTopBtn",
      "createBtn",
      "albumMenuBtn",
      "selectAllBtn",
      "cancelSelBtn",
      "selectBtn",
    )
  ) {
    if (albumSubmenu === "cameraDevice") {
      closeMenu();
      return;
    }
    if (!collapseMenuSubmenuFirst()) closeMenu();
  }
});

/* 点弹窗以外的地方：只把弹窗收起来这一件事，这一下不传给底下的东西 ——
   不然点到相簿卡片上就顺手把相簿也换了，等于点一下干了两件事。
   所以这个监听挂在捕获阶段先下手，把事件截住 */
document.addEventListener(
  "click",
  (e) => {
    if (!pickerOpen) return;
    const path = e.composedPath();
    if (
      path.some(
        (el) =>
          el instanceof Element && (el.id === "picker" || el.id === "shareBtn"),
      )
    )
      return;
    e.stopPropagation();
    e.preventDefault();
    closePicker();
  },
  true,
);

function removeItemsFromCurrentCollection(items) {
  const ids = new Set(itemActionIds(items));
  if (!ids.size) return;
  const keep = (item) => !ids.has(Number(item?.id));
  state.albumItemsRaw = (state.albumItemsRaw || []).filter(keep);
  state.albumItems = (state.albumItems || []).filter(keep);
  state.items = (state.items || []).filter(keep);
  state.locationItemsRaw = (state.locationItemsRaw || []).filter(keep);
  state.albumMapItems = (state.albumMapItems || []).filter(keep);
  state.select = false;
  numberingSession = null;
  clearSelection();
  state.cursor = -1;
  state.zoomAnchorId = null;
}

function capturePhotoRemovalSnapshot() {
  return {
    albumItemsRaw: state.albumItemsRaw,
    albumItems: state.albumItems,
    items: state.items,
    locationItemsRaw: state.locationItemsRaw,
    albumMapItems: state.albumMapItems,
    select: state.select,
    selected: new Set(state.selected),
    cursor: state.cursor,
    zoomAnchorId: state.zoomAnchorId,
    numberingSession,
  };
}

function restorePhotoRemovalSnapshot(snapshot, ghosts, scrollTop) {
  cancelPhotoDeleteGhosts(ghosts);
  state.albumItemsRaw = snapshot.albumItemsRaw;
  state.albumItems = snapshot.albumItems;
  state.items = snapshot.items;
  state.locationItemsRaw = snapshot.locationItemsRaw;
  state.albumMapItems = snapshot.albumMapItems;
  state.select = snapshot.select;
  state.selected = new Set(snapshot.selected);
  state.cursor = snapshot.cursor;
  state.zoomAnchorId = snapshot.zoomAnchorId;
  numberingSession = snapshot.numberingSession;
  render();
  $("#content").scrollTop = scrollTop;
}

function commitOptimisticPhotoRemoval(
  items,
  beforeLayout,
  previousItemIds,
  scrollTop,
) {
  const ghosts = detachPhotoDeleteGhosts(beforeLayout, items);
  removeItemsFromCurrentCollection(items);
  if (
    !state.items.length ||
    hasIncompleteProgressivePhotoGrid() ||
    !document.querySelector("#content .photo-grid")
  ) {
    renderPhotoOrderingChange(beforeLayout, { scrollTop });
  } else {
    reconcileDeletedPhotoItems(beforeLayout, previousItemIds);
    $("#content").scrollTop = scrollTop;
  }
  return ghosts;
}

/* 删除选中的照片 / 视频：只改软件状态，进入最近删除，不移动磁盘文件。
   网格先连续更新，接口在后台确认；失败时才恢复原列表。 */
