let locationsMapSelectedId = null;
let albumMapSelectedId = null;
let locationsMapFilmstripPointer = { x: NaN, y: NaN };
let locationsMapFilmstripHideTimer = 0;
let albumMapFilmstripPointer = { x: NaN, y: NaN };
let albumMapFilmstripHideTimer = 0;
let locationsMapFilmstripDeferred = false;
let albumMapFilmstripDeferred = false;
let locationsMapFitCompleted = false;
let albumMapFitCompleted = false;
let locationsMapFilmstripRevealTimer = 0;
let albumMapFilmstripRevealTimer = 0;
let locationsMapEntryFade = null;
let albumMapEntryFade = null;
const MAP_ENTRY_FADE_MS = 220;
const MAP_ENTRY_FADE_REDUCED_MS = 140;
const MAP_ENTRY_FADE_SCALE = 0.96;
const MAP_ENTRY_FADE_Z_INDEX = 3;
const LOCATIONS_MAP_CHROME_HIDE_DELAY_MS = 3000;
const MAP_CONTROL_PROXIMITY_PADDING = 64;
const MAP_CONTROL_PROXIMITY_EXIT_PADDING = 96;
let locationsMapRailNear = false;
let locationAssignTarget = null;
let locationAssignSaving = false;
const locationAssignSavedIds = new Set();
let mapFilmstripClickTimer = 0;
const mapFilmstripClickGuardUntil = new Map();
const mapFilmstripVirtualState = new Map();
const MAP_FILMSTRIP_VIRTUAL_THRESHOLD = 160;
const MAP_FILMSTRIP_WINDOW_BEFORE = 50;
const MAP_FILMSTRIP_WINDOW_AFTER = 70;
const MAP_FILMSTRIP_SELECTION_SCROLL_MS = 600;
const MAP_FILMSTRIP_PROXIMITY_PADDING = 42;
const mapFilmstripScrollFrames = new Map();

function cancelMapEntryFade(motion) {
  if (!motion) return;
  motion.animations?.forEach((animation) => animation.cancel());
  motion.snapshot?.remove();
}

function beginMapEntryFade() {
  const content = $("#content");
  const main = content?.closest(".main");
  if (!content?.firstElementChild || content.hidden || !main) {
    return null;
  }
  const contentRect = content.getBoundingClientRect();
  const mainRect = main.getBoundingClientRect();
  const snapshot = document.createElement("div");
  snapshot.className = "content-crossfade-snapshot map-entry-fade-snapshot";
  snapshot.setAttribute("aria-hidden", "true");
  snapshot.inert = true;

  for (const grid of content.querySelectorAll(".photo-grid")) {
    const visibleTiles = [...grid.querySelectorAll(".tile")]
      .map((tile) => ({ tile, rect: tile.getBoundingClientRect() }))
      .filter(({ rect }) => {
        return (
          rect.width > 0 &&
          rect.height > 0 &&
          rect.right > contentRect.left &&
          rect.left < contentRect.right &&
          rect.bottom > contentRect.top &&
          rect.top < contentRect.bottom
        );
      });
    if (!visibleTiles.length) continue;

    const gridSnapshot = grid.cloneNode(false);
    gridSnapshot.removeAttribute("id");
    gridSnapshot.querySelectorAll?.("[id]").forEach((node) => {
      node.removeAttribute("id");
    });
    gridSnapshot.classList.remove("is-album-revealing");
    gridSnapshot.classList.add("map-entry-fade-grid");
    gridSnapshot.style.position = "absolute";
    gridSnapshot.style.inset = "0";
    gridSnapshot.style.display = "block";
    gridSnapshot.style.width = "100%";
    gridSnapshot.style.height = "100%";
    gridSnapshot.style.margin = "0";
    gridSnapshot.style.padding = "0";
    gridSnapshot.style.overflow = "hidden";

    for (const { tile, rect } of visibleTiles) {
      const tileSnapshot = tile.cloneNode(true);
      tileSnapshot
        .querySelectorAll("[id]")
        .forEach((node) => node.removeAttribute("id"));
      tileSnapshot.querySelectorAll("video").forEach((video) => {
        video.removeAttribute("autoplay");
        video.pause();
      });
      tileSnapshot.querySelectorAll(".shot").forEach((shot) => {
        shot.style.removeProperty("opacity");
      });
      tileSnapshot.style.position = "absolute";
      tileSnapshot.style.left = `${rect.left - contentRect.left}px`;
      tileSnapshot.style.top = `${rect.top - contentRect.top}px`;
      tileSnapshot.style.width = `${rect.width}px`;
      tileSnapshot.style.height = `${rect.height}px`;
      tileSnapshot.style.margin = "0";
      tileSnapshot.style.opacity = "1";
      tileSnapshot.style.pointerEvents = "none";
      tileSnapshot.style.transition = "none";
      gridSnapshot.append(tileSnapshot);
    }
    snapshot.append(gridSnapshot);
  }
  if (!snapshot.firstElementChild) return null;
  return {
    snapshot,
    rect: {
      left: contentRect.left - mainRect.left,
      top: contentRect.top - mainRect.top,
      width: contentRect.width,
      height: contentRect.height,
    },
    animations: [],
  };
}

function playMapEntryFade(motion) {
  if (!motion) return;
  const content = $("#content");
  const main = content?.closest(".main");
  if (!content || !main || !(motion.snapshot instanceof HTMLElement)) {
    cancelMapEntryFade(motion);
    return;
  }
  const snapshot = motion.snapshot;
  snapshot.style.position = "absolute";
  snapshot.style.left = `${motion.rect.left}px`;
  snapshot.style.top = `${motion.rect.top}px`;
  snapshot.style.width = `${motion.rect.width}px`;
  snapshot.style.height = `${motion.rect.height}px`;
  snapshot.style.zIndex = String(MAP_ENTRY_FADE_Z_INDEX);
  snapshot.style.overflow = "hidden";
  snapshot.style.pointerEvents = "none";
  snapshot.style.transform = "none";
  snapshot.style.viewTransitionName = "none";
  snapshot.style.contain = "layout paint style";
  snapshot.style.transformOrigin = "50% 42%";
  snapshot.style.willChange = "opacity, scale";
  main.append(snapshot);

  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const duration = reducedMotion
    ? MAP_ENTRY_FADE_REDUCED_MS
    : MAP_ENTRY_FADE_MS;
  const keyframes = reducedMotion
    ? [{ opacity: 1 }, { opacity: 0 }]
    : [
        { opacity: 1, scale: "1" },
        { opacity: 0, scale: String(MAP_ENTRY_FADE_SCALE) },
      ];
  const animation = snapshot.animate(keyframes, {
    duration,
    easing: UI_EASE_OUT,
    fill: "both",
  });
  motion.animations = [animation];
  animation.finished.catch(() => {}).finally(() => snapshot.remove());
}

function mapFilmstripPhotos(kind) {
  if (kind === "locations") {
    return sortAlbumItems(
      dedupeLocationItems(state.locationItemsRaw).filter((item) =>
        locationCoordinate(item),
      ),
      "oldest",
    );
  }
  if (state.albumMapAssignMode) {
    return sortAlbumItems(state.albumMapItems, "oldest");
  }
  return sortAlbumItems(
    state.albumMapItems.filter((item) => locationCoordinate(item)),
    "oldest",
  );
}

function mapFilmstripSelectedId(kind) {
  return kind === "locations" ? locationsMapSelectedId : albumMapSelectedId;
}

function setMapFilmstripSelectedId(kind, id) {
  const next = id == null ? NaN : Number(id);
  const value = Number.isInteger(next) ? next : null;
  if (kind === "locations") locationsMapSelectedId = value;
  else albumMapSelectedId = value;
  syncMapFilmstripSelection(kind);
}

function mapFilmstripElements(kind) {
  const suffix = kind === "locations" ? "locations" : "album";
  return {
    nav: $(`#${suffix}MapFilmstrip`),
    track: $(`#${suffix}MapFilmstripTrack`),
  };
}

function playMapFilmstripEntrance(nav) {
  if (!nav || nav.hidden) return;
  cancelMapFilmstripExit(nav);
  nav.classList.remove("map-filmstrip-disabled");
  nav.classList.remove("is-filmstrip-entering");
  void nav.offsetWidth;
  nav.classList.add("is-filmstrip-entering");
  const finish = (event) => {
    if (event?.target !== nav || event.animationName !== "map-filmstrip-reveal")
      return;
    nav.removeEventListener("animationend", finish);
    nav.classList.remove("is-filmstrip-entering");
  };
  nav.addEventListener("animationend", finish);
}

const mapFilmstripExitTimers = new WeakMap();

function cancelMapFilmstripExit(nav) {
  const timer = mapFilmstripExitTimers.get(nav);
  if (timer) window.clearTimeout(timer);
  mapFilmstripExitTimers.delete(nav);
  nav?.classList.remove("is-filmstrip-exiting");
}

function playMapFilmstripExit(nav, onFinished = null) {
  if (!nav || nav.hidden) {
    onFinished?.();
    return;
  }
  cancelMapFilmstripExit(nav);
  nav.classList.remove("is-filmstrip-entering");
  void nav.offsetWidth;
  nav.classList.add("is-filmstrip-exiting");
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    nav.removeEventListener("animationend", finishOnAnimation);
    const timer = mapFilmstripExitTimers.get(nav);
    if (timer) window.clearTimeout(timer);
    mapFilmstripExitTimers.delete(nav);
    nav.classList.remove("is-filmstrip-exiting");
    onFinished?.();
  };
  const timer = window.setTimeout(finish, 260);
  mapFilmstripExitTimers.set(nav, timer);
  const finishOnAnimation = (event) => {
    if (event?.target !== nav || event.animationName !== "map-filmstrip-exit")
      return;
    nav.removeEventListener("animationend", finishOnAnimation);
    finish();
  };
  nav.addEventListener("animationend", finishOnAnimation);
}

function mapFilmstripThumbHTML(item, selected, kind = "album") {
  const aspect = photoAspect(item).toFixed(4);
  const assigning = kind === "album" && state.albumMapAssignMode;
  const hasLocation = Boolean(locationCoordinate(item));
  const locationState = hasLocation ? "located" : "unlocated";
  const statusClass = assigning
    ? ` location-assign-thumb is-${locationState}`
    : "";
  const statusLabel = assigning
    ? hasLocation
      ? "，已有位置"
      : "，没有位置"
    : "";
  return `<button class="filmstrip-thumb viewer-filmstrip-thumb${
    selected ? " is-current" : ""
  }${statusClass}" type="button"
    data-map-filmstrip-item="${Number(item.id)}"
    data-location-status="${assigning ? locationState : ""}"
    style="--filmstrip-thumb-ar:${aspect}"
    aria-label="${esc((item.name || "照片") + statusLabel)}"
    aria-current="${selected ? "true" : "false"}">
    <img src="${itemThumbUrl(item, 200, "inside")}" alt="" loading="lazy"
      draggable="false">
  </button>`;
}

function mapFilmstripItemWidth(item, kind = "album") {
  const height = kind === "album" && state.albumMapAssignMode ? 76 : 56;
  const minWidth = kind === "album" && state.albumMapAssignMode ? 52 : 40;
  const maxWidth = kind === "album" && state.albumMapAssignMode ? 116 : 88;
  return Math.max(minWidth, Math.min(maxWidth, photoAspect(item) * height));
}

let mapFilmstripRevision = 0;
function mapFilmstripVirtualModel(kind, photos) {
  const previous = mapFilmstripVirtualState.get(kind);
  if (previous?.photos === photos) return previous;
  const signature = String(++mapFilmstripRevision);
  const gap = 4;
  const widths = new Array(photos.length);
  const prefixes = new Array(photos.length + 1);
  prefixes[0] = 0;
  for (let index = 0; index < photos.length; index += 1) {
    widths[index] = mapFilmstripItemWidth(photos[index], kind);
    prefixes[index + 1] =
      prefixes[index] + widths[index] + (index < photos.length - 1 ? gap : 0);
  }
  const model = {
    signature,
    photos,
    widths,
    prefixes,
    totalWidth: prefixes[photos.length] || 0,
    indexAtScroll(scrollLeft) {
      let low = 0;
      let high = prefixes.length - 1;
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (prefixes[middle] <= scrollLeft) low = middle;
        else high = middle - 1;
      }
      return Math.max(0, Math.min(photos.length - 1, low));
    },
  };
  mapFilmstripVirtualState.set(kind, model);
  return model;
}

function renderMapFilmstripWindow(
  kind,
  { centerId = null, resetScroll = false, photos = mapFilmstripPhotos(kind) } = {},
) {
  const { nav, track } = mapFilmstripElements(kind);
  if (!nav || !track) return;
  const selectedId = mapFilmstripSelectedId(kind);
  if (!photos.length) {
    nav.hidden = true;
    track.replaceChildren();
    track.style.removeProperty("--map-filmstrip-spacer-before");
    track.style.removeProperty("--map-filmstrip-spacer-after");
    delete track.dataset.windowKey;
    delete track.dataset.itemsSignature;
    mapFilmstripVirtualState.delete(kind);
    return;
  }
  const model = mapFilmstripVirtualModel(kind, photos);
  const virtual = photos.length > MAP_FILMSTRIP_VIRTUAL_THRESHOLD;
  let start = 0;
  let end = photos.length;
  let targetScrollLeft = resetScroll ? 0 : null;
  if (virtual) {
    /* 虚拟占位会扩大 track 的滚动宽度；可视宽度必须以被裁切的父容器
       为准，否则首屏会误以为整条照片栏都在视口内，把缩略图排到屏幕外。 */
    const trackWidth = track.clientWidth;
    const navWidth = nav.clientWidth;
    const measuredWidth =
      trackWidth && navWidth
        ? Math.min(trackWidth, navWidth)
        : trackWidth || navWidth;
    const viewportWidth = Math.max(1, measuredWidth || 900);
    let centerIndex =
      centerId == null
        ? -1
        : photos.findIndex((item) => Number(item.id) === Number(centerId));
    if (centerIndex < 0) {
      centerIndex = model.indexAtScroll(track.scrollLeft + viewportWidth / 2);
    }
    start = Math.max(0, centerIndex - MAP_FILMSTRIP_WINDOW_BEFORE);
    end = Math.min(photos.length, centerIndex + MAP_FILMSTRIP_WINDOW_AFTER + 1);
    if (centerId != null) {
      targetScrollLeft =
        model.prefixes[centerIndex] -
        Math.max(0, (viewportWidth - model.widths[centerIndex]) / 2);
    }
  }

  const renderKey = `${model.signature}|${start}|${end}|${selectedId}`;
  if (track.dataset.windowKey !== renderKey) {
    if (virtual) {
      const leftPadding = model.prefixes[start] || 0;
      let visibleWidth = 0;
      for (let index = start; index < end; index += 1) {
        visibleWidth += model.widths[index];
        if (index > start) visibleWidth += 4;
      }
      track.style.setProperty(
        "--map-filmstrip-spacer-before",
        `${leftPadding}px`,
      );
      track.style.setProperty(
        "--map-filmstrip-spacer-after",
        `${Math.max(0, model.totalWidth - leftPadding - visibleWidth)}px`,
      );
    } else {
      track.style.removeProperty("--map-filmstrip-spacer-before");
      track.style.removeProperty("--map-filmstrip-spacer-after");
    }
    const visibleItems = photos.slice(start, end);
    track.innerHTML = visibleItems
      .map((item) =>
        mapFilmstripThumbHTML(item, Number(item.id) === selectedId, kind),
      )
      .join("");
    track.dataset.windowKey = renderKey;
    track.dataset.itemsSignature = model.signature;
    track.dataset.virtualStart = String(start);
    track.dataset.virtualEnd = String(end);
    track.dataset.virtual = String(virtual);
  }
  // 换窗只更新缩略图，不重新执行自动隐藏。
  if (nav.hidden) {
    nav.hidden = false;
    syncMapFilmstripVisibility(kind);
  }
  requestAnimationFrame(() => {
    track.classList.toggle("is-short", track.scrollWidth <= track.clientWidth);
    if (targetScrollLeft != null) {
      track.scrollLeft = Math.max(0, targetScrollLeft);
    } else if (selectedId != null && centerId != null) {
      scrollMapFilmstripSelection(kind, { immediate: true });
    }
  });
}

function scrollMapFilmstripSelection(kind, { immediate = false } = {}) {
  const { track } = mapFilmstripElements(kind);
  const thumb = track?.querySelector(".viewer-filmstrip-thumb.is-current");
  if (!track || !thumb) return;
  track.classList.toggle("is-short", track.scrollWidth <= track.clientWidth);
  if (track.scrollWidth <= track.clientWidth) return;
  const maxLeft = Math.max(0, track.scrollWidth - track.clientWidth);
  const left = Math.max(
    0,
    Math.min(
      maxLeft,
      thumb.offsetLeft - (track.clientWidth - thumb.offsetWidth) / 2,
    ),
  );
  cancelMapFilmstripScroll(kind);
  if (
    immediate ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    Math.abs(track.scrollLeft - left) < 1
  ) {
    const previous = track.style.scrollBehavior;
    track.style.scrollBehavior = "auto";
    track.scrollLeft = left;
    void track.offsetWidth;
    track.style.scrollBehavior = previous;
    return;
  }
  const animation = {
    frame: 0,
    previousBehavior: track.style.scrollBehavior,
    from: track.scrollLeft,
    to: left,
    startedAt: performance.now(),
  };
  track.style.scrollBehavior = "auto";
  mapFilmstripScrollFrames.set(kind, animation);
  const step = (timestamp) => {
    if (mapFilmstripScrollFrames.get(kind) !== animation) return;
    if (!track.isConnected) {
      cancelMapFilmstripScroll(kind);
      return;
    }
    const progress = Math.min(
      1,
      Math.max(
        0,
        (timestamp - animation.startedAt) / MAP_FILMSTRIP_SELECTION_SCROLL_MS,
      ),
    );
    const eased = 1 - Math.pow(1 - progress, 3);
    track.scrollLeft = animation.from + (animation.to - animation.from) * eased;
    if (progress < 1) {
      animation.frame = requestAnimationFrame(step);
      return;
    }
    track.scrollLeft = animation.to;
    cancelMapFilmstripScroll(kind);
  };
  animation.frame = requestAnimationFrame(step);
}

function cancelMapFilmstripScroll(kind) {
  const animation = mapFilmstripScrollFrames.get(kind);
  if (!animation) return;
  cancelAnimationFrame(animation.frame);
  mapFilmstripScrollFrames.delete(kind);
  const { track } = mapFilmstripElements(kind);
  if (track) track.style.scrollBehavior = animation.previousBehavior;
}

function syncMapFilmstripSelection(kind) {
  const { track } = mapFilmstripElements(kind);
  if (!track) return;
  const selectedId = mapFilmstripSelectedId(kind);
  if (
    selectedId != null &&
    !track.querySelector(`[data-map-filmstrip-item="${Number(selectedId)}"]`) &&
    track.dataset.virtual === "true"
  ) {
    renderMapFilmstripWindow(kind, { centerId: selectedId });
    return;
  }
  for (const thumb of track.querySelectorAll(".viewer-filmstrip-thumb")) {
    const item = state.albumMapItems.find(
      (entry) => Number(entry.id) === Number(thumb.dataset.mapFilmstripItem),
    );
    if (kind === "album" && state.albumMapAssignMode) {
      const hasLocation = Boolean(locationCoordinate(item));
      const status = hasLocation ? "located" : "unlocated";
      thumb.classList.toggle("is-located", hasLocation);
      thumb.classList.toggle("is-unlocated", !hasLocation);
      thumb.dataset.locationStatus = status;
      thumb.setAttribute(
        "aria-label",
        `${item?.name || "照片"}，${hasLocation ? "已有位置" : "没有位置"}`,
      );
    }
    const selected = Number(thumb.dataset.mapFilmstripItem) === selectedId;
    thumb.classList.toggle("is-current", selected);
    thumb.setAttribute("aria-current", selected ? "true" : "false");
  }
  requestAnimationFrame(() => scrollMapFilmstripSelection(kind));
}

function mapFilmstripPointerFor(kind) {
  return kind === "locations"
    ? locationsMapFilmstripPointer
    : albumMapFilmstripPointer;
}

function setMapFilmstripPointer(kind, x, y) {
  if (kind === "locations") {
    locationsMapFilmstripPointer = { x, y };
  } else {
    albumMapFilmstripPointer = { x, y };
  }
}

function mapFilmstripPointerIsNear(kind) {
  const { nav } = mapFilmstripElements(kind);
  if (!nav || nav.hidden) return false;
  const { x, y } = mapFilmstripPointerFor(kind);
  const rect = nav.getBoundingClientRect();
  return (
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    rect.width > 0 &&
    rect.height > 0 &&
    x >= rect.left - MAP_FILMSTRIP_PROXIMITY_PADDING &&
    x <= rect.right + MAP_FILMSTRIP_PROXIMITY_PADDING &&
    y >= rect.top - MAP_FILMSTRIP_PROXIMITY_PADDING &&
    y <= rect.bottom + MAP_FILMSTRIP_PROXIMITY_PADDING
  );
}

function mapFilmstripHideTimerFor(kind) {
  return kind === "locations"
    ? locationsMapFilmstripHideTimer
    : albumMapFilmstripHideTimer;
}

function setMapFilmstripHideTimer(kind, timer) {
  if (kind === "locations") locationsMapFilmstripHideTimer = timer;
  else albumMapFilmstripHideTimer = timer;
}

function clearMapFilmstripHideTimer(kind) {
  window.clearTimeout(mapFilmstripHideTimerFor(kind));
  setMapFilmstripHideTimer(kind, 0);
}

const activeMapFilmstrips = new Set();

function scheduleMapFilmstripHide(kind) {
  if (activeMapFilmstrips.has(kind)) return;
  /* 总开关或地图开关任一开启时常驻显示，不排自动收起；
     否则会出现"鼠标唤出、空闲又收起"的忽显忽隐。 */
  if (mapFilmstripHideTimerFor(kind) || mapFilmstripDisplayEnabled()) return;
  const { nav } = mapFilmstripElements(kind);
  if (!nav || nav.hidden) return;
  const timer = window.setTimeout(() => {
    setMapFilmstripHideTimer(kind, 0);
    const current = mapFilmstripElements(kind).nav;
    if (
      !current ||
      current.hidden ||
      mapFilmstripDisplayEnabled() ||
      mapFilmstripPointerIsNear(kind) ||
      current.contains(document.activeElement)
    )
      return;
    setMapFilmstripRevealed(kind, false);
  }, LOCATIONS_MAP_CHROME_HIDE_DELAY_MS);
  setMapFilmstripHideTimer(kind, timer);
}

function setMapFilmstripRevealed(kind, revealed) {
  const { nav } = mapFilmstripElements(kind);
  if (!nav || nav.hidden) return;
  if (!revealed && nav.classList.contains("map-filmstrip-disabled")) {
    syncLocationAssignApplyButton();
    return;
  }
  const wasHidden = nav.getAttribute("aria-hidden") === "true";
  nav.classList.remove("is-near");
  if (revealed) {
    nav.removeAttribute("aria-hidden");
    if (wasHidden) playMapFilmstripEntrance(nav);
  } else {
    nav.setAttribute("aria-hidden", "true");
    playMapFilmstripExit(nav, () => {
      if (!mapFilmstripDisplayEnabled()) {
        nav.classList.add("map-filmstrip-disabled");
      }
      syncLocationAssignApplyButton();
    });
    syncLocationAssignApplyButton();
  }
  if (revealed) syncLocationAssignApplyButton();
}

/* 「显示照片栏」是照片栏总开关；「显示地图照片栏」可单独强制地图栏。
   任一开启即显示，保证打开总开关后地图加载完会推出照片栏。 */
function mapFilmstripDisplayEnabled() {
  return viewerFilmstripEnabled || showLocationMapFilmstrip;
}

function revealMapFilmstrip(kind) {
  if (mapFilmstripHeldForViewer(kind)) return;
  clearMapFilmstripHideTimer(kind);
  setMapFilmstripRevealed(kind, true);
}

function updateMapFilmstripProximity(
  kind,
  x = mapFilmstripPointerFor(kind).x,
  y = mapFilmstripPointerFor(kind).y,
) {
  setMapFilmstripPointer(kind, x, y);
  if (activeMapFilmstrips.has(kind)) return;
  const { nav } = mapFilmstripElements(kind);
  if (!nav || nav.hidden) return;
  if (mapFilmstripHeldForViewer(kind)) return;
  if (
    mapFilmstripDisplayEnabled() ||
    mapFilmstripPointerIsNear(kind) ||
    nav.contains(document.activeElement)
  ) {
    revealMapFilmstrip(kind);
  } else {
    scheduleMapFilmstripHide(kind);
  }
}

function syncMapFilmstripVisibility(kind, { reveal = false } = {}) {
  const { nav } = mapFilmstripElements(kind);
  if (!nav) return;
  if (mapFilmstripHeldForViewer(kind)) return;
  const wasDisabled = nav.classList.contains("map-filmstrip-disabled");
  clearMapFilmstripHideTimer(kind);
  nav.classList.remove("is-near");
  if (mapFilmstripDisplayEnabled()) {
    if (nav.hidden) {
      renderMapFilmstrip(kind);
      if (nav.hidden) return;
    }
    cancelMapFilmstripExit(nav);
    nav.classList.remove("map-filmstrip-disabled");
    nav.removeAttribute("aria-hidden");
    if (wasDisabled) playMapFilmstripEntrance(nav);
  } else {
    setMapFilmstripRevealed(kind, false);
  }
  if (
    mapFilmstripDisplayEnabled() &&
    reveal &&
    !(kind === "locations"
      ? locationsMapFilmstripDeferred
      : albumMapFilmstripDeferred)
  ) {
    revealMapFilmstrip(kind);
  }
}

function clearLocationsMapFilmstripHideTimer() {
  clearMapFilmstripHideTimer("locations");
}

function revealLocationsMapFilmstrip() {
  revealMapFilmstrip("locations");
}

function scheduleLocationsMapFilmstripHide() {
  scheduleMapFilmstripHide("locations");
}

function updateLocationsMapFilmstripProximity(
  x = locationsMapFilmstripPointer.x,
  y = locationsMapFilmstripPointer.y,
) {
  updateMapFilmstripProximity("locations", x, y);
}

function syncLocationsMapFilmstripVisibility() {
  syncMapFilmstripVisibility("locations");
}

function startLocationsMapFilmstripEntryReveal() {
  if (locationsMapFilmstripDeferred) return;
  if (!mapFilmstripDisplayEnabled()) return;
  const { nav } = mapFilmstripElements("locations");
  if (!nav || nav.hidden) return;
  revealLocationsMapFilmstrip();
  scheduleLocationsMapFilmstripHide();
}

function clearAlbumMapFilmstripHideTimer() {
  clearMapFilmstripHideTimer("album");
}

function updateAlbumMapFilmstripProximity(
  x = albumMapFilmstripPointer.x,
  y = albumMapFilmstripPointer.y,
) {
  updateMapFilmstripProximity("album", x, y);
}

function syncAlbumMapFilmstripVisibility({ reveal = false } = {}) {
  syncMapFilmstripVisibility("album", { reveal });
}

function hideLocationsMapRail() {
  const rail = $("#sidebarRailBtn");
  if (!rail) return;
  rail.classList.remove("is-near");
  rail.setAttribute("aria-hidden", "true");
}

function locationsMapRailHoverOnlyActive() {
  return (
    !showLocationMapButtons &&
    document.documentElement.classList.contains("sidebar-rail-is-collapsed") &&
    ((state.activeId === "locations" && state.locationSubview === "map") ||
      state.albumMapOpen)
  );
}

function setEmbeddedMapControlsNear(near) {
  postToLocationsMap({
    type: "locations-map:set-controls-near",
    near: near === true,
  });
  postToAlbumMap({
    type: "album-map:set-controls-near",
    near: near === true,
  });
}

function syncLocationsMapRailFromControls(near) {
  locationsMapRailNear = near === true;
  const rail = $("#sidebarRailBtn");
  if (!near && rail?.matches(":hover")) {
    locationsMapRailNear = true;
    return;
  }
  if (near && locationsMapRailHoverOnlyActive()) {
    revealLocationsMapRail();
  } else if (!near && locationsMapRailHoverOnlyActive()) {
    hideLocationsMapRail();
  }
}

function revealLocationsMapRail() {
  const rail = $("#sidebarRailBtn");
  if (!rail || !locationsMapRailHoverOnlyActive()) return;
  rail.classList.add("is-near");
  rail.setAttribute("aria-hidden", "false");
}

function updateLocationsMapRailProximity(
  x = locationsMapFilmstripPointer.x,
  y = locationsMapFilmstripPointer.y,
  { fromEmbeddedMap = false } = {},
) {
  const rail = $("#sidebarRailBtn");
  if (!rail) return;
  const active = locationsMapRailHoverOnlyActive();
  if (!active) {
    locationsMapRailNear = false;
    return;
  }
  const rect = rail.getBoundingClientRect();
  const padding = locationsMapRailNear
    ? MAP_CONTROL_PROXIMITY_EXIT_PADDING
    : MAP_CONTROL_PROXIMITY_PADDING;
  const near =
    rail.matches(":hover") ||
    (Number.isFinite(x) &&
      Number.isFinite(y) &&
      x >= rect.left - padding &&
      x <= rect.right + padding &&
      y >= rect.top - padding &&
      y <= rect.bottom + padding);
  if (near) {
    revealLocationsMapRail();
    if (!fromEmbeddedMap) setEmbeddedMapControlsNear(true);
  } else if (locationsMapRailNear || rail.classList.contains("is-near")) {
    hideLocationsMapRail();
  }
  if (!near && !fromEmbeddedMap) setEmbeddedMapControlsNear(false);
  locationsMapRailNear = near;
}

function syncLocationsMapRailVisibility({ reveal = false } = {}) {
  const rail = $("#sidebarRailBtn");
  if (!rail) return;
  const active = locationsMapRailHoverOnlyActive();
  const wasActive = document.documentElement.classList.contains(
    "locations-rail-hover-only",
  );
  document.documentElement.classList.toggle(
    "locations-rail-hover-only",
    active,
  );
  if (!active) {
    locationsMapRailNear = false;
    rail.classList.remove("is-near");
    rail.removeAttribute("aria-hidden");
    return;
  }
  if (reveal) {
    revealLocationsMapRail();
  } else if (!wasActive) {
    updateLocationsMapRailProximity();
  }
}

document.addEventListener(
  "pointermove",
  (event) => {
    if (state.activeId === "locations" && state.locationSubview === "map") {
      if (!showLocationMapFilmstrip) {
        updateLocationsMapFilmstripProximity(event.clientX, event.clientY);
      }
      if (!showLocationMapButtons) {
        updateLocationsMapRailProximity(event.clientX, event.clientY);
      }
    }
    if (!showLocationMapFilmstrip && state.albumMapOpen) {
      updateAlbumMapFilmstripProximity(event.clientX, event.clientY);
    }
    if (!showLocationMapButtons && state.albumMapOpen) {
      updateLocationsMapRailProximity(event.clientX, event.clientY);
    }
  },
  { passive: true },
);
document.documentElement.addEventListener("pointerleave", () => {
  updateLocationsMapRailProximity(NaN, NaN);
});

function renderMapFilmstrip(kind, { resetScroll = false, reveal = true } = {}) {
  const { nav, track } = mapFilmstripElements(kind);
  if (!nav || !track) return;
  nav.classList.toggle(
    "location-assign-filmstrip",
    kind === "album" && state.albumMapAssignMode,
  );
  const deferred =
    kind === "locations"
      ? locationsMapFilmstripDeferred
      : albumMapFilmstripDeferred;
  const photos = reveal && !deferred ? mapFilmstripPhotos(kind) : [];
  if (!photos.length) {
    mapFilmstripVirtualState.delete(kind);
    nav.hidden = true;
    delete nav.dataset.filmstripEntered;
    syncLocationAssignApplyButton();
    return;
  }
  renderMapFilmstripWindow(kind, {
    photos,
    centerId: mapFilmstripSelectedId(kind),
    resetScroll,
  });
  syncLocationAssignApplyButton();
}

function revealMapFilmstripAfterFlight(kind) {
  if (kind === "locations") {
    window.clearTimeout(locationsMapFilmstripRevealTimer);
    locationsMapFilmstripRevealTimer = 0;
  } else {
    window.clearTimeout(albumMapFilmstripRevealTimer);
    albumMapFilmstripRevealTimer = 0;
  }
  if (kind === "locations") {
    locationsMapFilmstripDeferred = false;
  } else {
    albumMapFilmstripDeferred = false;
  }
  renderMapFilmstrip(kind);
  const { nav } = mapFilmstripElements(kind);
  if (!nav || nav.hidden) return;
  if (!mapFilmstripDisplayEnabled()) {
    if (kind === "locations") syncLocationsMapFilmstripVisibility();
    else syncAlbumMapFilmstripVisibility();
    return;
  }
  /* 幂等：同一次显示只推一次，避免就绪与 fit-complete 双重入场。 */
  if (nav.dataset.filmstripEntered !== "1") {
    nav.dataset.filmstripEntered = "1";
    playMapFilmstripEntrance(nav);
  }
}

/* 照片栏只在「地图已定位到照片区域(fit 完成)」且「照片已到位」后推出；
   两个条件任一先满足都等另一个，避免推得太早或 fit 后照片未到而不推。 */
function attemptMapFilmstripReveal(kind) {
  const fitDone =
    kind === "locations" ? locationsMapFitCompleted : albumMapFitCompleted;
  if (!fitDone || !mapFilmstripDisplayEnabled()) return;
  const source = kind === "locations" ? state.locationItemsRaw : state.albumMapItems;
  if (!source?.some(item => (kind === "album" && state.albumMapAssignMode) || locationCoordinate(item))) return;
  revealMapFilmstripAfterFlight(kind);
}

function scheduleMapFilmstripRevealFallback(kind) {
  window.clearTimeout(
    kind === "locations"
      ? locationsMapFilmstripRevealTimer
      : albumMapFilmstripRevealTimer,
  );
  const timer = window.setTimeout(() => {
    if (kind === "locations") {
      locationsMapFilmstripRevealTimer = 0;
    } else {
      albumMapFilmstripRevealTimer = 0;
    }
    revealMapFilmstripAfterFlight(kind);
  }, 6500);
  if (kind === "locations") locationsMapFilmstripRevealTimer = timer;
  else albumMapFilmstripRevealTimer = timer;
}

function hideMapFilmstrip(kind) {
  const { nav } = mapFilmstripElements(kind);
  if (!nav) return;
  clearLocationsMapFilmstripHideTimer();
  clearAlbumMapFilmstripHideTimer();
  nav.hidden = true;
  delete nav.dataset.filmstripEntered;
  nav.classList.remove("is-near");
  nav.removeAttribute("aria-hidden");
  syncLocationAssignApplyButton();
}

function focusMapFilmstripItem(kind, id) {
  setMapFilmstripSelectedId(kind, id);
  const type =
    kind === "locations" ? "locations-map:focus-item" : "album-map:focus-item";
  if (kind === "locations") {
    postToLocationsMap({ type, id: Number(id) });
  } else {
    postToAlbumMap({ type, id: Number(id) });
  }
}

function setMapFilmstripTarget(kind, id) {
  const type =
    kind === "locations" ? "locations-map:set-target" : "album-map:set-target";
  if (kind === "locations") {
    postToLocationsMap({ type, id: Number(id) });
  } else {
    postToAlbumMap({ type, id: Number(id) });
  }
}

function openMapFilmstripItem(kind, id) {
  openMapPhotoViewer(kind, [id]);
}

function recordFilmstripMotion(samples, event) {
  const last = samples.at(-1);
  const x = event.clientX;
  if (x === last.x) return;
  const time = event.timeStamp;
  const previous = samples.at(-2);
  // 明确反向时从转折点重新测速，忽略松手前的微小抖动。
  if (previous && (x - last.x) * (last.x - previous.x) < 0) {
    if (Math.abs(x - last.x) <= 2) return;
    samples.splice(0, samples.length - 1);
  }
  if (time - last.time > PHOTO_WALL_INERTIA.staleReleaseMs) samples.length = 0;
  samples.push({ x, time });
  while (samples.length > 2 && time - samples[0].time > 70) samples.shift();
}

function filmstripReleaseVelocity(samples, time) {
  const first = samples[0];
  const last = samples.at(-1);
  const pause = Math.max(0, time - last.time);
  const fade = Math.min(1, Math.max(0, (PHOTO_WALL_INERTIA.staleReleaseMs - pause) / 50));
  return (first.x - last.x) * 1000 * fade / Math.max(12, last.time - first.time);
}

function bindMapFilmstrip(kind) {
  const { nav, track } = mapFilmstripElements(kind);
  if (!nav || !track || track.dataset.eventsBound === "true") return;
  track.dataset.eventsBound = "true";

  let drag = null;
  let dragInertia = null;
  const wheel = {
    pending: 0,
    position: null,
    frame: 0,
    lastTime: null,
  };
  let virtualWindowFrame = 0;

  track.addEventListener(
    "scroll",
    () => {
      if (track.dataset.virtual !== "true" || virtualWindowFrame) return;
      virtualWindowFrame = requestAnimationFrame(() => {
        virtualWindowFrame = 0;
        if (nav.hidden || track.dataset.virtual !== "true") return;
        const model = mapFilmstripVirtualState.get(kind);
        if (!model) return;
        // 可视区两侧仍有缓存时保留 DOM，避免每滚过一张就重建整栏。
        const left = track.scrollLeft;
        const start = Number(track.dataset.virtualStart);
        const end = Number(track.dataset.virtualEnd);
        if ((start === 0 || left >= model.prefixes[start] + 600) &&
            (end === model.photos.length ||
             left + track.clientWidth <= model.prefixes[end] - 600)) return;
        renderMapFilmstripWindow(kind, { photos: model.photos });
      });
    },
    { passive: true },
  );

  const cancelWheelMotion = () => {
    if (wheel.frame) cancelAnimationFrame(wheel.frame);
    wheel.frame = 0;
    wheel.pending = 0;
    wheel.position = null;
    wheel.lastTime = null;
  };

  const stepWheelMotion = (timestamp) => {
    wheel.frame = 0;
    if (!track.isConnected || !nav.isConnected) {
      cancelWheelMotion();
      return;
    }
    const dt =
      wheel.lastTime == null
        ? 1000 / 60
        : Math.min(
            ALBUM_WHEEL_SMOOTHING.maxFrameMs,
            Math.max(0, timestamp - wheel.lastTime),
          );
    wheel.lastTime = timestamp;
    const factor = 1 - Math.exp(-dt / ALBUM_WHEEL_SMOOTHING.timeConstantMs);
    let step = wheel.pending * factor;
    const remaining = wheel.pending - step;
    if (Math.abs(remaining) < ALBUM_WHEEL_SMOOTHING.restDistancePx) {
      step = wheel.pending;
      wheel.pending = 0;
    } else {
      wheel.pending = remaining;
    }

    // 保留小数位移，避免低速尾段被 scrollLeft 的像素取整截断。
    const max = Math.max(0, track.scrollWidth - track.clientWidth);
    wheel.position = Math.max(0, Math.min(max, (wheel.position ?? track.scrollLeft) + step));
    track.scrollLeft = wheel.position;
    if (!wheel.pending || wheel.position === 0 || wheel.position === max) {
      cancelWheelMotion();
      return;
    }
    wheel.frame = requestAnimationFrame(stepWheelMotion);
  };

  const resumeAutoHide = () => {
    if (!drag && !dragInertia && activeMapFilmstrips.delete(kind)) {
      scheduleMapFilmstripHide(kind);
    }
  };

  const cancelDragInertia = () => {
    if (dragInertia?.frame) cancelAnimationFrame(dragInertia.frame);
    if (dragInertia?.scrollBehavior != null) {
      track.style.scrollBehavior = dragInertia.scrollBehavior;
    }
    dragInertia = null;
    resumeAutoHide();
  };

  const cancelMapMotion = () => {
    cancelMapFilmstripScroll(kind);
    cancelWheelMotion();
    cancelDragInertia();
  };

  const stepDragInertia = (timestamp) => {
    const inertia = dragInertia;
    if (!inertia || !track.isConnected || !nav.isConnected) {
      cancelDragInertia();
      return;
    }
    inertia.frame = 0;
    const elapsed = Math.max(0, timestamp - inertia.startedAt);
    const remaining =
      -inertia.amplitude * Math.exp(-elapsed / PHOTO_WALL_INERTIA.timeConstant);
    const distance = inertia.amplitude + remaining;
    const max = Math.max(0, track.scrollWidth - track.clientWidth);
    const next = Math.max(
      0,
      Math.min(max, inertia.origin + distance * inertia.direction),
    );
    // 首帧可能早于松手，零位移不代表触边。
    const atEdge = inertia.direction > 0 ? next >= max : next <= 0;
    track.scrollLeft = next;
    if (Math.abs(remaining) > PHOTO_WALL_INERTIA.restDelta && !atEdge) {
      inertia.frame = requestAnimationFrame(stepDragInertia);
      return;
    }
    track.scrollLeft = Math.max(
      0,
      Math.min(max, inertia.origin + inertia.amplitude * inertia.direction),
    );
    cancelDragInertia();
  };

  const startDragInertia = (velocity, scrollBehavior) => {
    const speed = Math.abs(velocity);
    if (speed < PHOTO_WALL_INERTIA.minSpeed) return;
    track.style.scrollBehavior = "auto";
    dragInertia = {
      frame: 0,
      origin: track.scrollLeft,
      amplitude:
        Math.min(speed, PHOTO_WALL_INERTIA.maxSpeed) * PHOTO_WALL_INERTIA.power,
      direction: Math.sign(velocity),
      scrollBehavior,
      startedAt: performance.now(),
    };
    dragInertia.frame = requestAnimationFrame(stepDragInertia);
  };

  track.addEventListener("click", (event) => {
    if (performance.now() < (mapFilmstripClickGuardUntil.get(kind) || 0)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const thumb = event.target.closest("[data-map-filmstrip-item]");
    if (!thumb) return;
    const id = Number(thumb.dataset.mapFilmstripItem);
    if (!Number.isInteger(id)) return;
    if (kind === "album" && state.albumMapAssignMode) {
      event.preventDefault();
      selectLocationAssignPhoto(id);
      return;
    }
    window.clearTimeout(mapFilmstripClickTimer);
    if (event.ctrlKey) {
      mapFilmstripClickTimer = 0;
      setMapFilmstripTarget(kind, id);
      return;
    }
    mapFilmstripClickTimer = 0;
    focusMapFilmstripItem(kind, id);
  });
  track.addEventListener("dblclick", (event) => {
    if (performance.now() < (mapFilmstripClickGuardUntil.get(kind) || 0)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const thumb = event.target.closest("[data-map-filmstrip-item]");
    if (!thumb) return;
    event.preventDefault();
    if (kind === "album" && state.albumMapAssignMode) {
      selectLocationAssignPhoto(Number(thumb.dataset.mapFilmstripItem));
      return;
    }
    window.clearTimeout(mapFilmstripClickTimer);
    mapFilmstripClickTimer = 0;
    openMapFilmstripItem(kind, Number(thumb.dataset.mapFilmstripItem));
  });

  nav.addEventListener(
    "wheel",
    (event) => {
      const delta =
        Math.abs(event.deltaX) > Math.abs(event.deltaY)
          ? event.deltaX
          : event.deltaY;
      if (!delta) return;
      const unit =
        event.deltaMode === 1
          ? ALBUM_WHEEL_SMOOTHING.lineHeightPx
          : event.deltaMode === 2
            ? track.clientWidth
            : 1;
      event.preventDefault();
      event.stopPropagation();
      cancelMapFilmstripScroll(kind);
      cancelDragInertia();
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        cancelWheelMotion();
        track.scrollLeft += delta * unit * MAP_FILMSTRIP_WHEEL_MULTIPLIER;
        return;
      }
      if (wheel.pending * delta < 0) wheel.pending = 0;
      wheel.pending += delta * unit * MAP_FILMSTRIP_WHEEL_MULTIPLIER;
      if (!wheel.frame) {
        wheel.lastTime = null;
        wheel.frame = requestAnimationFrame(stepWheelMotion);
      }
    },
    { passive: false },
  );

  nav.addEventListener("pointerdown", (event) => {
    if (event.button != null && event.button !== 0) return;
    if (drag) return;
    cancelMapMotion();
    clearMapFilmstripHideTimer(kind);
    activeMapFilmstrips.add(kind);
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      scrollLeft: track.scrollLeft,
      scrollBehavior: track.style.scrollBehavior,
      samples: [{ x: event.clientX, time: event.timeStamp }],
      moved: false,
    };
    track.style.scrollBehavior = "auto";
  });

  nav.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    recordFilmstripMotion(drag.samples, event);
    if (!drag.moved && Math.hypot(dx, dy) > 5) {
      drag.moved = true;
      track.classList.add("is-dragging");
      nav.classList.add("is-dragging");
      if (track.contains(document.activeElement)) document.activeElement.blur();
      try {
        nav.setPointerCapture(event.pointerId);
      } catch {}
    }
    if (!drag.moved) return;
    event.preventDefault();
    track.scrollLeft = drag.scrollLeft - dx;
  });

  const endDrag = (event) => {
    if (
      !drag ||
      (event.pointerId != null && event.pointerId !== drag.pointerId)
    ) {
      return;
    }
    const finished = drag;
    drag = null;
    track.classList.remove("is-dragging");
    nav.classList.remove("is-dragging");
    try {
      nav.releasePointerCapture(finished.pointerId);
    } catch {}
    if (finished.moved) {
      window.clearTimeout(mapFilmstripClickTimer);
      mapFilmstripClickTimer = 0;
      mapFilmstripClickGuardUntil.set(kind, performance.now() + 180);
      if (event.type === "pointerup") {
        recordFilmstripMotion(finished.samples, event);
        track.scrollLeft = finished.scrollLeft + finished.startX - event.clientX;
        if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          startDragInertia(
            filmstripReleaseVelocity(finished.samples, event.timeStamp),
            finished.scrollBehavior,
          );
        }
      }
    }
    if (event.type === "pointerup") {
      setMapFilmstripPointer(kind, event.clientX, event.clientY);
    }
    if (!dragInertia) track.style.scrollBehavior = finished.scrollBehavior;
    resumeAutoHide();
  };

  document.addEventListener("pointerup", endDrag);
  document.addEventListener("pointercancel", endDrag);
  nav.addEventListener("lostpointercapture", (event) => {
    if (event.target === nav) endDrag(event);
  });
  window.addEventListener("blur", (event) => {
    endDrag(event);
    cancelMapMotion();
  });
  nav.addEventListener("pointerenter", () => {
    if (!showLocationMapFilmstrip) revealMapFilmstrip(kind);
  });
  nav.addEventListener("pointerleave", (event) => {
    updateMapFilmstripProximity(kind, event.clientX, event.clientY);
  });
  nav.addEventListener("focusin", () => {
    if (!showLocationMapFilmstrip) revealMapFilmstrip(kind);
  });
  nav.addEventListener("focusout", () => {
    requestAnimationFrame(() => updateMapFilmstripProximity(kind));
  });
}

let locationsLoadSeq = 0;
const LOCATION_ITEMS_RETRY_DELAYS_MS = Object.freeze([120, 320]);
let locationsMapReady = false;
let locationsMapFirstFrame = false;
let locationsMapItemsReady = false;
let locationsMapProbeTimer = 0;
let locationsMapProbeStarted = 0;
let locationsMapBusyMessage = "";
let locationsMapAutoRetries = 0;
let locationsMapDeferredInitialFit = false;
let locationsMetadataStreamTimer = 0;
let locationsMetadataStreamAfter = 0;
let locationsMetadataStreamGeneration = 0;
let locationsMetadataStreamRunning = false;

const LOCATIONS_MAP_SLOW_NOTICE_MS = 6000;
const LOCATIONS_MAP_RETRY_HINT_MS = 20000;
const MAP_AUTO_RETRY_DELAY_MS = 9000;

/* 地图 iframe 比主区域宽，侧栏展开时会盖住它的一部分。
   取景必须使用宿主与侧栏交集之外的真实可见矩形，而不是 iframe 全宽。 */
function mapViewportInsets(host, frame) {
  const none = { top: 0, right: 0, bottom: 0, left: 0 };
  if (!host || !frame) return none;
  const hostRect = host.getBoundingClientRect();
  const frameRect = frame.getBoundingClientRect();
  if (
    hostRect.width < 1 ||
    hostRect.height < 1 ||
    frameRect.width < 1 ||
    frameRect.height < 1
  ) {
    return none;
  }
  const sidebarRect = $("#sidebar")?.getBoundingClientRect();
  const sidebarCoversHost =
    sidebarRect &&
    sidebarRect.width > 1 &&
    sidebarRect.right > hostRect.left &&
    sidebarRect.left < hostRect.right &&
    sidebarRect.bottom > hostRect.top &&
    sidebarRect.top < hostRect.bottom;
  const visibleLeft = sidebarCoversHost
    ? Math.max(hostRect.left, sidebarRect.right)
    : hostRect.left;
  const insets = {
    top: Math.max(0, hostRect.top - frameRect.top),
    right: Math.max(0, frameRect.right - hostRect.right),
    bottom: Math.max(0, frameRect.bottom - hostRect.bottom),
    left: Math.max(0, visibleLeft - frameRect.left),
  };
  host.dataset.mapViewportInsets = JSON.stringify(insets);
  return insets;
}

function locationsMapFrame() {
  return $("#locationsMapFrame");
}

function postToLocationsMap(message) {
  const frame = locationsMapFrame();
  if (!locationsMapReady || !frame?.contentWindow) return false;
  frame.contentWindow.postMessage(message, window.location.origin);
  return true;
}

function syncLocationsMapViewport() {
  return postToLocationsMap({
    type: "locations-map:set-viewport-insets",
    insets: mapViewportInsets($("#locationsMapHost"), locationsMapFrame()),
  });
}

function syncLocationsMapItems() {
  const items = locationMapPayload();
  const sent = postToLocationsMap({
    type: "locations-map:set-items",
    items,
    insets: mapViewportInsets($("#locationsMapHost"), locationsMapFrame()),
  });
  if (sent) {
    locationsMapItemsReady = false;
    if (!$("#locationsMapLoading").classList.contains("is-hidden")) {
      setLocationsMapLoading(
        items.length
          ? `正在绘制 ${items.length.toLocaleString("zh-CN")} 张照片的位置…`
          : "正在准备地点地图…",
      );
    }
  }
  renderMapFilmstrip("locations");
  attemptMapFilmstripReveal("locations");
  return sent;
}

function stopLocationsMetadataStream() {
  locationsMetadataStreamGeneration += 1;
  locationsMetadataStreamRunning = false;
  window.clearTimeout(locationsMetadataStreamTimer);
  locationsMetadataStreamTimer = 0;
}

function locationsMetadataViewOpen() {
  return (
    (state.activeId === "locations" && state.locationSubview === "map") ||
    isAlbumMapView()
  );
}

function scheduleLocationsMetadataStream(delay = 450) {
  window.clearTimeout(locationsMetadataStreamTimer);
  locationsMetadataStreamTimer = window.setTimeout(
    () => void pumpLocationsMetadataStream(),
    delay,
  );
}

function appendLocationsMetadataItems(items) {
  const incoming = dedupeLocationItems(items).filter((item) =>
    locationCoordinate(item),
  );
  if (!incoming.length) return 0;
  const incomingById = new Map(incoming.map((item) => [item.id, item]));
  for (const collection of [
    state.albumItemsRaw,
    state.albumItems,
    state.albumMapItems,
    state.items,
  ]) {
    if (!Array.isArray(collection)) continue;
    for (let index = 0; index < collection.length; index += 1) {
      const update = incomingById.get(Number(collection[index]?.id));
      if (update) collection[index] = { ...collection[index], ...update };
    }
  }
  const byId = new Map(state.locationItemsRaw.map((item) => [item.id, item]));
  let changed = 0;
  for (const item of incoming) {
    const previous = byId.get(item.id);
    if (
      previous &&
      previous.gps_lat === item.gps_lat &&
      previous.gps_lon === item.gps_lon &&
      Number(previous.mtime) === Number(item.mtime) &&
      Number(previous.editRevision) === Number(item.editRevision)
    ) {
      continue;
    }
    byId.set(item.id, item);
    changed += 1;
  }
  if (!changed) return 0;
  state.locationItemsRaw = sortAlbumItems(
    dedupeLocationItems([...byId.values()]),
    "newest",
  );
  if (state.activeId === "locations" && state.locationSubview === "map") {
    state.items = sortedLocationItems();
  }
  const payload = locationMapPayload(incoming);
  if (payload.length) {
    postToLocationsMap({
      type: "locations-map:upsert-items",
      items: payload,
    });
  }
  renderMapFilmstrip("locations");
  if (state.albumMapOpen) {
    const albumIds = new Set(
      [...state.albumItemsRaw, ...state.albumMapItems].map((item) =>
        Number(item?.id),
      ),
    );
    const albumUpdates = incoming.filter((item) =>
      albumIds.has(item.id) || (state.activeId === "library" &&
        !state.albumMapAssignMode && Number(item.rootId) === state.activeRootId),
    );
    const albumPayload = albumMapPayload(albumUpdates);
    if (albumPayload.length) {
      const mapById = new Map(
        state.albumMapItems.map((item) => [item.id, item]),
      );
      for (const item of albumUpdates) mapById.set(item.id, item);
      state.albumMapItems = sortAlbumItems([...mapById.values()], "oldest");
      postToAlbumMap({
        type: "album-map:upsert-items",
        items: albumPayload,
      });
      renderMapFilmstrip("album");
    }
  }
  return changed;
}

async function pumpLocationsMetadataStream() {
  locationsMetadataStreamTimer = 0;
  if (locationsMetadataStreamRunning || !locationsMetadataViewOpen()) {
    return;
  }
  const generation = locationsMetadataStreamGeneration;
  locationsMetadataStreamRunning = true;
  try {
    const data = await api(
      `/api/locations/stream?after=${locationsMetadataStreamAfter}&limit=250`,
    );
    if (
      generation !== locationsMetadataStreamGeneration ||
      !locationsMetadataViewOpen()
    ) {
      return;
    }
    appendLocationsMetadataItems(data.items || []);
    const nextAfter = Math.max(
      locationsMetadataStreamAfter,
      Number(data.nextAfter) || 0,
    );
    const advanced = nextAfter > locationsMetadataStreamAfter;
    locationsMetadataStreamAfter = nextAfter;
    if (advanced || data.complete !== true) {
      scheduleLocationsMetadataStream(advanced ? 300 : 650);
      return;
    }
    if (state.albumMapOpen && !state.albumMapItems.length && state.scan?.metadataRunning) {
      toast(uiLanguageIsEnglish() ? "No photos with locations found" : "读取完成，没有带位置信息的照片");
    }
    state.scan = {
      ...(state.scan || {}),
      metadataRunning: false,
      metadataReady: true,
    };
  } catch {
    if (generation === locationsMetadataStreamGeneration) {
      scheduleLocationsMetadataStream(1200);
    }
  } finally {
    if (generation === locationsMetadataStreamGeneration) {
      locationsMetadataStreamRunning = false;
    }
  }
}

function startLocationsMetadataStream() {
  stopLocationsMetadataStream();
  if (state.scan?.metadataReady === true) return;
  locationsMetadataStreamAfter = 0;
  scheduleLocationsMetadataStream(0);
}

function syncLocationsMapSelection(id = null) {
  locationsMapSelectedId = id == null ? null : Number(id);
  syncMapFilmstripSelection("locations");
  return postToLocationsMap({
    type: "locations-map:set-selected",
    id: locationsMapSelectedId,
  });
}

function syncLocationsMapNetwork() {
  return postToLocationsMap({
    type: "locations-map:set-network",
    enabled: mapNetworkEnabled,
  });
}

function syncLocationsMapTileProvider() {
  return postToLocationsMap({
    type: "locations-map:set-tile-provider",
    provider: mapTileProvider,
  });
}

function syncLocationsMapSatellite() {
  return postToLocationsMap({
    type: "locations-map:set-style",
    kind: showLocationSatellite ? "satellite" : "street",
  });
}

function syncLocationsMapButtons() {
  syncLocationsMapFilmstripVisibility();
  syncLocationsMapRailVisibility();
  const sent = postToLocationsMap({
    type: "locations-map:set-controls-visible",
    visible: showLocationMapButtons,
  });
  const albumSent = syncAlbumMapButtons();
  startLocationsMapFilmstripEntryReveal();
  return sent || albumSent;
}

function syncAlbumMapButtons() {
  syncAlbumMapFilmstripVisibility();
  return postToAlbumMap({
    type: "album-map:set-controls-visible",
    visible: showLocationMapButtons,
  });
}

function syncLocationsMapFlightSpeed() {
  return postToLocationsMap({
    type: "locations-map:set-flight-speed",
    speed: locationFlightSpeed,
  });
}

function locationsMapSrc({ retry = false } = {}) {
  const frame = locationsMapFrame();
  const base = frame?.dataset.src || "/map/locations.html";
  const params = new URLSearchParams({
    satellite: showLocationSatellite ? "1" : "0",
    speed: locationFlightSpeed,
    provider: mapTileProvider,
  });
  if (retry) params.set("retry", String(Date.now()));
  return `${base}?${params}`;
}

function syncLocationsMapChrome() {
  return postToLocationsMap({
    type: "locations-map:set-chrome",
    transparentTitlebar,
  });
}

let locationsMapControlAnchorFrame = 0;
let locationsMapControlAnchorUntil = 0;

function updateLocationsMapControlAnchor() {
  const frame = locationsMapFrame();
  const doc = frame?.contentDocument;
  if (!frame || !doc?.documentElement) return;
  const frameRect = frame.getBoundingClientRect();
  if (frameRect.width < 1) {
    doc.documentElement.style.removeProperty("--locations-control-shift");
    return;
  }
  /* 用 iframe 当前右缘逐帧校正，而不是只让两类 CSS 过渡各自播放。
     这样侧栏宽度变化时，右上角控件在屏幕上的位置始终不动。 */
  const shift = window.innerWidth - frameRect.right;
  doc.documentElement.style.setProperty(
    "--locations-control-shift",
    `${shift}px`,
  );
}

function startLocationsMapControlAnchor(duration = 0) {
  locationsMapControlAnchorUntil = Math.max(
    locationsMapControlAnchorUntil,
    performance.now() + duration,
  );
  if (locationsMapControlAnchorFrame) return;
  const tick = () => {
    locationsMapControlAnchorFrame = 0;
    updateLocationsMapControlAnchor();
    if (performance.now() < locationsMapControlAnchorUntil) {
      locationsMapControlAnchorFrame = requestAnimationFrame(tick);
    }
  };
  updateLocationsMapControlAnchor();
  if (duration > 0) {
    locationsMapControlAnchorFrame = requestAnimationFrame(tick);
  }
}

function syncLocationsMapRailState(
  collapsed = document.documentElement.classList.contains(
    "sidebar-rail-is-collapsed",
  ),
) {
  const doc = locationsMapFrame()?.contentDocument;
  if (!doc?.documentElement) return;
  const sidebarWidth =
    parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue(
        "--sidebar-visible-width",
      ),
    ) || 228;
  doc.documentElement.style.setProperty(
    "--locations-expanded-rail-inset",
    `${sidebarWidth / 2}px`,
  );
  /* 右上角地图控件固定在地图右上角，不跟随相簿栏开合移动。 */
  doc.documentElement.style.removeProperty("--locations-control-side-inset");
  doc.documentElement.style.removeProperty("--globe-control-top");
  doc.documentElement.classList.toggle("locations-rail-collapsed", collapsed);
  const sidebarAnimating =
    $("#sidebar")?.classList.contains("is-rail-animating");
  startLocationsMapControlAnchor(sidebarAnimating ? NAV_MOVE_MS + 60 : 0);
}

function updateAlbumMapControlAnchor() {
  const frame = albumMapFrame();
  const host = $("#albumMapHost");
  const doc = frame?.contentDocument;
  if (!frame || !host || !doc?.documentElement) return;
  const frameRect = frame.getBoundingClientRect();
  if (frameRect.width < 1) return;

  /* iframe 比可见项目区宽，侧栏移动时不能让两套 CSS 过渡各自猜测。
     逐帧量真实右缘和宿主左缘，再把同一坐标系里的目标写回 iframe。 */
  const rootStyle = getComputedStyle(document.documentElement);
  const windowFrame =
    parseFloat(rootStyle.getPropertyValue("--window-frame")) || 0;
  const appFrameTop =
    parseFloat(rootStyle.getPropertyValue("--app-frame-top")) || 0;
  doc.documentElement.style.setProperty(
    "--album-map-control-top",
    `${appFrameTop + ALBUM_MAP_CONTROL_INSET}px`,
  );
  const rightShift = window.innerWidth - windowFrame - frameRect.right;
  doc.documentElement.style.setProperty(
    "--album-map-control-shift",
    `${rightShift}px`,
  );

  const hostRect = host.getBoundingClientRect();
  const railVisual = $(".sidebar-rail-visual");
  const railVisualRight = railVisual?.getBoundingClientRect().right || 0;
  const closeScreenLeft = Math.max(
    hostRect.left + ALBUM_MAP_CONTROL_INSET,
    railVisualRight + ALBUM_MAP_CONTROL_GAP,
  );
  doc.documentElement.style.setProperty(
    "--album-map-close-left",
    `${closeScreenLeft - frameRect.left}px`,
  );
}

function startAlbumMapControlAnchor(duration = 0) {
  albumMapControlAnchorUntil = Math.max(
    albumMapControlAnchorUntil,
    performance.now() + duration,
  );
  if (albumMapControlAnchorFrame) return;
  const tick = () => {
    albumMapControlAnchorFrame = 0;
    updateAlbumMapControlAnchor();
    if (performance.now() < albumMapControlAnchorUntil) {
      albumMapControlAnchorFrame = requestAnimationFrame(tick);
    }
  };
  updateAlbumMapControlAnchor();
  if (duration > 0) {
    albumMapControlAnchorFrame = requestAnimationFrame(tick);
  }
}

window.addEventListener("resize", () => {
  if (isAlbumMapView()) startAlbumMapControlAnchor();
  /* 窗口尺寸变化后照片栏重新居中并重判是否满屏，保证任意窗口尺寸适配。 */
  for (const kind of ["locations", "album"]) {
    const { nav } = mapFilmstripElements(kind);
    if (nav && !nav.hidden) {
      scrollMapFilmstripSelection(kind, { immediate: true });
    }
  }
  /* 查看器照片栏同样自适应：宽度变化后补渲染窗口并重新居中。 */
  const viewerBar = document.querySelector("#viewerFilmstrip");
  if (viewerBar && !viewerBar.hidden) {
    renderViewerFilmstripWindow(viewerIndex);
    scrollViewerFilmstripSelection({ immediate: true });
  }
});

/* 相簿地图的退出键和左侧相簿栏切换键同处左上角。收起相簿栏后，
   退出键保持与右侧两颗按钮相同的间距，并跟随切换键右缘。 */
function syncAlbumMapRailState(
  collapsed = document.documentElement.classList.contains(
    "sidebar-rail-is-collapsed",
  ),
  { motion = false } = {},
) {
  const doc = albumMapFrame()?.contentDocument;
  if (!doc?.documentElement) return;
  doc.documentElement.style.setProperty("--album-map-control-duration", "0ms");
  doc.documentElement.style.setProperty("--album-map-close-duration", "0ms");
  doc.documentElement.style.removeProperty("--album-map-control-right-inset");
  doc.documentElement.classList.remove("locations-rail-collapsed");
  startAlbumMapControlAnchor(motion ? NAV_MOVE_MS + 60 : 0);
}

function setLocationsMapBusy(message = "") {
  if (locationsMapBusyMessage && state.busy === locationsMapBusyMessage) {
    state.busy = "";
  }
  locationsMapBusyMessage = message;
  if (locationsMapBusyMessage) state.busy = locationsMapBusyMessage;
  renderStatus();
}

function setLocationsMapLoading(
  message,
  { error = false, retry = false } = {},
) {
  const loading = $("#locationsMapLoading");
  $("#locationsMapStatusText").textContent = message;
  loading.classList.toggle("has-error", error);
  loading.classList.remove("is-hidden");
  $("#locationsMapRetry").hidden = !(error || retry);
  if (!error) setLocationsMapBusy(message);
}

function beginLocationsMapLoading() {
  const count = state.locationItemsRaw.length;
  setLocationsMapLoading(
    count
      ? `正在准备 ${count.toLocaleString("zh-CN")} 张照片的位置…`
      : "正在读取地点照片与地图…",
  );
}

function revealLocationsMap() {
  window.clearTimeout(locationsMapProbeTimer);
  locationsMapProbeTimer = 0;
  locationsMapReady = true;
  const animateInitialFit = locationsMapDeferredInitialFit;
  locationsMapDeferredInitialFit = false;
  syncLocationsMapViewport();
  if (animateInitialFit) {
    /* 就绪消息可能重复到达；schedule 会替换旧计时器，但这里不能把它清空。 */
    postToLocationsMap({ type: "locations-map:animate-fit" });
    scheduleMapFilmstripRevealFallback("locations");
  }
  const loading = $("#locationsMapLoading");
  loading.classList.remove("has-error");
  loading.classList.add("is-hidden");
  $("#locationsMapRetry").hidden = true;
  setLocationsMapBusy("");
  syncLocationsMapNetwork();
  syncLocationsMapChrome();
  syncLocationsMapRailState();
  syncLocationsMapButtons();
  bindMapFilmstrip("locations");
  renderMapFilmstrip("locations");
  postToLocationsMap({ type: "locations-map:activate" });
  startLocationsMetadataStream();
  /* 就绪不立即推；等 fit 完成且照片到位（attempt 内部门控）。 */
  attemptMapFilmstripReveal("locations");
}

function revealLocationsMapWhenReady() {
  if (!locationsMapFirstFrame || !locationsMapItemsReady) return;
  if (state.activeId !== "locations" || state.locationSubview !== "map") return;
  revealLocationsMap();
}

function failLocationsMap(message = "地点地图暂时无法显示") {
  window.clearTimeout(locationsMapProbeTimer);
  locationsMapProbeTimer = 0;
  window.clearTimeout(locationsMapFilmstripRevealTimer);
  locationsMapFilmstripRevealTimer = 0;
  locationsMapReady = false;
  locationsMapFirstFrame = false;
  locationsMapDeferredInitialFit = false;
  setLocationsMapBusy("");
  setLocationsMapLoading(message, { error: true });
}

function probeLocationsMapFrame() {
  window.clearTimeout(locationsMapProbeTimer);
  locationsMapProbeTimer = 0;
  locationsMapProbeStarted = performance.now();
  const check = () => {
    locationsMapProbeTimer = 0;
    const frame = locationsMapFrame();
    const body = frame?.contentDocument?.body;
    if (body?.dataset.mapZoom) {
      if (!locationsMapReady) {
        locationsMapReady = true;
        if (!locationsMapItemsReady) syncLocationsMapItems();
      }
      if (body.dataset.mapFrameReady === "true") {
        locationsMapFirstFrame = true;
      }
      revealLocationsMapWhenReady();
      if (locationsMapFirstFrame) return;
    }
    const elapsed = performance.now() - locationsMapProbeStarted;
    if (
      elapsed >= MAP_AUTO_RETRY_DELAY_MS &&
      !locationsMapFirstFrame &&
      state.activeId === "locations" &&
      state.locationSubview === "map" &&
      locationsMapAutoRetries < 1
    ) {
      reloadLocationsMapFrame({ automatic: true });
      return;
    }
    if (
      elapsed >= LOCATIONS_MAP_SLOW_NOTICE_MS &&
      state.activeId === "locations" &&
      state.locationSubview === "map"
    ) {
      const retry = elapsed >= LOCATIONS_MAP_RETRY_HINT_MS;
      setLocationsMapLoading(
        retry
          ? "地图仍在载入，可以继续等待或重新载入"
          : "地图载入时间较长，正在继续载入…",
        { retry },
      );
    }
    locationsMapProbeTimer = window.setTimeout(
      check,
      elapsed < LOCATIONS_MAP_SLOW_NOTICE_MS ? 100 : 500,
    );
  };
  check();
}

function requestLocationsMapStatus() {
  const frame = locationsMapFrame();
  if (!frame?.contentWindow) return;
  frame.contentWindow.postMessage(
    { type: "locations-map:hello" },
    window.location.origin,
  );
}

function reloadLocationsMapFrame({ automatic = false } = {}) {
  const frame = locationsMapFrame();
  if (!frame) return false;
  window.clearTimeout(locationsMapProbeTimer);
  locationsMapProbeTimer = 0;
  locationsMapReady = false;
  locationsMapFirstFrame = false;
  locationsMapItemsReady = false;
  locationsMapDeferredInitialFit = true;
  restartCircleCurveLoader($("#locationsMapLoading"));
  if (automatic) locationsMapAutoRetries += 1;
  else locationsMapAutoRetries = 0;
  setLocationsMapLoading(
    automatic ? "地图首次载入未完成，正在自动恢复…" : "正在重新载入地点…",
  );
  frame.src = locationsMapSrc({ retry: true });
  probeLocationsMapFrame();
  return true;
}

function invalidateLocationItems() {
  stopLocationsMetadataStream();
  state.locationItemsRaw = [];
  state.locationItemsRevision = null;
  syncLocationsMapItems();
}

const MAP_HOST_ENTRY_MS = 180;
const MAP_HOST_ENTRY_REDUCED_MS = 140;
const MAP_HOST_EXIT_FADE_MS = 200;
const MAP_HOST_EXIT_EASE = "cubic-bezier(0.23, 1, 0.32, 1)";
let mapHostEntryMotion = null;
let mapHostExitMotion = null;

function restoreMapHostExitStyles(host) {
  for (const property of [
    "position",
    "left",
    "top",
    "width",
    "height",
    "z-index",
    "pointer-events",
  ]) {
    host.style.removeProperty(property);
  }
}

function cancelMapHostExit() {
  const motion = mapHostExitMotion;
  if (!motion) return;
  mapHostExitMotion = null;
  motion.hostAnimation?.cancel();
  restoreMapHostExitStyles(motion.host);
  motion.host.hidden = true;
}

function cancelMapHostEntry() {
  const motion = mapHostEntryMotion;
  if (!motion) return;
  mapHostEntryMotion = null;
  motion.animation?.cancel();
  motion.frame?.style.removeProperty("will-change");
}

function animateMapHostEntry(host) {
  cancelMapHostEntry();
  if (host.hidden) return;
  const frame = host.querySelector("iframe");
  if (!frame) return;
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  frame.style.willChange = "opacity";
  const animation = frame.animate([{ opacity: 0 }, { opacity: 1 }], {
    duration: reducedMotion ? MAP_HOST_ENTRY_REDUCED_MS : MAP_HOST_ENTRY_MS,
    easing: MAP_HOST_EXIT_EASE,
    fill: "both",
  });
  const motion = { frame, animation };
  mapHostEntryMotion = motion;
  animation.finished
    .catch(() => {})
    .finally(() => {
      if (mapHostEntryMotion !== motion) return;
      mapHostEntryMotion = null;
      animation.cancel();
      frame.style.removeProperty("will-change");
      if (isAlbumMapView()) startAlbumMapControlAnchor();
    });
}

function animateMapHostExit(host, { onFinish = null } = {}) {
  cancelMapHostEntry();
  const content = $("#content");
  if (!content) {
    host.hidden = true;
    onFinish?.();
    return;
  }
  content.hidden = false;
  if (
    host.hidden ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    cancelMapHostExit();
    host.hidden = true;
    onFinish?.();
    return;
  }
  if (mapHostExitMotion?.host === host) {
    if (onFinish) mapHostExitMotion.onFinish = onFinish;
    return;
  }
  cancelMapHostExit();
  const main = host.closest(".main");
  if (!main) {
    host.hidden = true;
    onFinish?.();
    return;
  }
  const hostRect = host.getBoundingClientRect();
  const mainRect = main.getBoundingClientRect();
  host.style.position = "absolute";
  host.style.left = `${hostRect.left - mainRect.left}px`;
  host.style.top = `${hostRect.top - mainRect.top}px`;
  host.style.width = `${hostRect.width}px`;
  host.style.height = `${hostRect.height}px`;
  host.style.zIndex = "4";
  host.style.pointerEvents = "none";
  const hostAnimation = host.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: MAP_HOST_EXIT_FADE_MS,
    easing: MAP_HOST_EXIT_EASE,
    fill: "both",
  });
  const motion = {
    host,
    hostAnimation,
    onFinish,
  };
  mapHostExitMotion = motion;
  hostAnimation.finished
    .catch(() => {})
    .finally(() => {
      if (mapHostExitMotion !== motion) return;
      mapHostExitMotion = null;
      hostAnimation.cancel();
      restoreMapHostExitStyles(host);
      host.hidden = true;
      motion.onFinish?.();
    });
}

function mountLocationsMap() {
  const frame = locationsMapFrame();
  if (!frame) return;
  if (!frame.getAttribute("src")) {
    locationsMapReady = false;
    locationsMapFirstFrame = false;
    locationsMapItemsReady = false;
    setLocationsMapLoading(
      state.locationItemsRaw.length
        ? `正在载入地图与 ${state.locationItemsRaw.length.toLocaleString("zh-CN")} 张照片的位置…`
        : "正在读取地点照片与地图…",
    );
    frame.src = locationsMapSrc();
    return;
  }
  if (!locationsMapFirstFrame) {
    requestLocationsMapStatus();
    probeLocationsMapFrame();
  }
  syncLocationsMapSatellite();
  syncLocationsMapButtons();
  postToLocationsMap({ type: "locations-map:activate" });
}

function showLocationsMapView() {
  const host = $("#locationsMapHost");
  const content = $("#content");
  cancelMapHostExit();
  const entering = host.hidden;
  setContextMapPrewarmSuspended(true);
  if (entering) {
    locationsMapItemsReady = false;
    locationsMapAutoRetries = 0;
    locationsMapFilmstripDeferred = true;
    locationsMapFitCompleted = false;
    locationsMapDeferredInitialFit = true;
    restartCircleCurveLoader($("#locationsMapLoading"));
  }
  if (entering) {
    playMapEntryFade(locationsMapEntryFade);
    locationsMapEntryFade = null;
  } else {
    cancelMapEntryFade(locationsMapEntryFade);
    locationsMapEntryFade = null;
  }
  host.hidden = false;
  animateMapHostEntry(host);
  content.hidden = true;
  content.classList.remove("location-grid-view");
  mountLocationsMap();
  bindMapFilmstrip("locations");
  renderMapFilmstrip("locations", { resetScroll: entering });
  if (entering) startLocationsMapFilmstripEntryReveal();
  syncLocationsMapRailVisibility({ reveal: entering });
  if (entering) {
    locationsMapSelectedId = null;
    syncMapFilmstripSelection("locations");
    postToLocationsMap({ type: "locations-map:reset-globe" });
  }
  requestAnimationFrame(() => {
    postToLocationsMap({ type: "locations-map:activate" });
  });
}

function hideLocationsMapView() {
  stopLocationsMetadataStream();
  const host = $("#locationsMapHost");
  cancelMapEntryFade(locationsMapEntryFade);
  locationsMapEntryFade = null;
  window.clearTimeout(locationsMapFilmstripRevealTimer);
  locationsMapFilmstripRevealTimer = 0;
  locationsMapDeferredInitialFit = false;
  locationsMapFilmstripDeferred = false;
  syncLocationsMapRailVisibility();
  $("#content").hidden = false;
  resumeContextMapPrewarmIfPossible();
  animateMapHostExit(host, {
    onFinish: () => hideMapFilmstrip("locations"),
  });
}

async function loadLocationItems({ force = false } = {}) {
  if (
    !force &&
    state.locationItemsRaw.length &&
    state.locationItemsRevision === lastRev
  ) {
    syncLocationsMapItems();
    return state.locationItemsRaw;
  }
  const request = ++locationsLoadSeq;
  let lastError = null;
  for (
    let attempt = 0;
    attempt <= LOCATION_ITEMS_RETRY_DELAYS_MS.length;
    attempt += 1
  ) {
    if (request !== locationsLoadSeq) return null;
    try {
      const data = await api("/api/locations/items");
      if (request !== locationsLoadSeq) return null;
      state.locationItemsRaw = sortAlbumItems(
        dedupeLocationItems(data.items || []),
        "newest",
      );
      state.locationItemsRevision = lastRev;
      if (state.activeId === "locations" && state.locationSubview === "map") {
        state.items = sortedLocationItems();
      }
      syncLocationsMapItems();
      return state.locationItemsRaw;
    } catch (error) {
      if (request !== locationsLoadSeq) return null;
      lastError = error;
      const delay = LOCATION_ITEMS_RETRY_DELAYS_MS[attempt];
      if (delay == null) break;
      await new Promise((resolve) => window.setTimeout(resolve, delay));
    }
  }
  throw lastError || new Error("地点信息暂时无法读取");
}

function renderLocationItemsView() {
  if (!state.items.length) {
    return renderEmpty("这个地点没有可显示的项目");
  }
  return progressivePhotoGridHTML(
    state.items,
    `photo-grid location-photo-grid${isOriginalRatio() ? " original" : ""}${galleryZoomClasses()}`,
  );
}

function returnToLocationsMap() {
  if (state.activeId !== "locations") return;
  locationsMapEntryFade = beginMapEntryFade();
  state.locationSubview = "map";
  state.items = sortedLocationItems();
  state.cursor = -1;
  render();
}

function handleLocationsMapMessage(event) {
  const frame = locationsMapFrame();
  if (
    event.origin !== window.location.origin ||
    event.source !== frame?.contentWindow
  )
    return;
  const message = event.data || {};
  if (message.type === "locations-map:ready") {
    locationsMapReady = true;
    syncLocationsMapSatellite();
    syncLocationsMapFlightSpeed();
    syncLocationsMapChrome();
    syncLocationsMapButtons();
    syncLocationsMapItems();
    postToLocationsMap({ type: "locations-map:activate" });
    syncMapRailMaterial(frame.contentDocument);
    return;
  }
  if (message.type === "locations-map:first-frame") {
    locationsMapFirstFrame = true;
    syncLocationsMapNetwork();
    revealLocationsMapWhenReady();
    return;
  }
  if (message.type === "locations-map:items-ready") {
    locationsMapItemsReady = true;
    revealLocationsMapWhenReady();
    return;
  }
  if (message.type === "locations-map:fit-complete") {
    locationsMapFitCompleted = true;
    if (state.activeId === "locations" && state.locationSubview === "map") {
      attemptMapFilmstripReveal("locations");
    }
    return;
  }
  if (message.type === "locations-map:escape") {
    if (!$("#viewer").hidden) {
      closeViewerWithBackgroundAnimation();
    }
    return;
  }
  if (message.type === "locations-map:undo") {
    void undoLast();
    return;
  }
  if (message.type === "locations-map:pointer") {
    const rect = frame.getBoundingClientRect();
    const x = rect.left + Number(message.pointerX);
    const y = rect.top + Number(message.pointerY);
    updateLocationsMapFilmstripProximity(x, y);
    syncLocationsMapRailFromControls(message.controlsNear === true);
    syncMapRailMaterial(frame.contentDocument);
    return;
  }
  if (message.type === "locations-map:pointer-leave") {
    updateLocationsMapFilmstripProximity(NaN, NaN);
    syncLocationsMapRailFromControls(false);
    return;
  }
  if (
    message.type === "locations-map:open-stack" ||
    message.type === "locations-map:open-group"
  ) {
    openMapPhotoViewer("locations", message.ids);
    return;
  }
  if (message.type === "locations-map:open-item") {
    openMapPhotoViewer("locations", [Number(message.id)]);
    return;
  }
  if (message.type === "locations-map:select") {
    setMapFilmstripSelectedId("locations", Number(message.id));
    return;
  }
  if (message.type === "locations-map:focus-change") {
    setMapFilmstripSelectedId("locations", Number(message.id));
    return;
  }
  if (message.type === "locations-map:error") {
    failLocationsMap();
    return;
  }
  if (message.type === "locations-map:context-lost") {
    if (locationsMapAutoRetries < 1) {
      window.setTimeout(
        () => reloadLocationsMapFrame({ automatic: true }),
        120,
      );
    }
  }
}

window.addEventListener("message", handleLocationsMapMessage);
locationsMapFrame()?.addEventListener("load", () => {
  locationsMapReady = false;
  locationsMapFirstFrame = false;
  locationsMapItemsReady = false;
  setLocationsMapLoading(
    state.locationItemsRaw.length
      ? `正在载入地图与 ${state.locationItemsRaw.length.toLocaleString("zh-CN")} 张照片的位置…`
      : "正在读取地点照片与地图…",
  );
  requestLocationsMapStatus();
  probeLocationsMapFrame();
});

$("#locationsMapRetry").addEventListener("click", () => {
  reloadLocationsMapFrame();
});

/* ------------------------------ 相簿地图 ------------------------------ */

let albumMapReady = false;
let albumMapFirstFrame = false;
let albumMapItemsReady = false;
let albumMapProbeTimer = 0;
let albumMapProbeStarted = 0;
let albumMapControlHeld = false;
let albumMapCloseGuardUntil = 0;
let albumMapAutoRetries = 0;
let albumMapEntryId = 0;
let albumMapControlAnchorFrame = 0;
let albumMapControlAnchorUntil = 0;
const ALBUM_MAP_AUTO_RETRY_DELAY_MS = 5000;
const ALBUM_MAP_ENTER_TIMEOUT_MS = 12000;
const ALBUM_MAP_CONTROL_INSET = 14;
const ALBUM_MAP_CONTROL_GAP = 8;
let albumMapDeferredInitialFit = false;

function albumMapFrame() {
  return $("#albumMapFrame");
}

function postToAlbumMap(message) {
  const frame = albumMapFrame();
  if (!albumMapReady || !frame?.contentWindow) return false;
  frame.contentWindow.postMessage(
    { ...message, entryId: albumMapEntryId },
    window.location.origin,
  );
  return true;
}

function syncAlbumMapViewport() {
  return postToAlbumMap({
    type: "album-map:set-viewport-insets",
    insets: mapViewportInsets($("#albumMapHost"), albumMapFrame()),
  });
}

function albumMapPayload(items = state.albumMapItems) {
  return items
    .filter((item) => locationCoordinate(item))
    .map((item) => {
      const coordinate = locationCoordinate(item);
      return {
        id: Number(item.id),
        lat: coordinate.lat,
        lon: coordinate.lon,
        kind: item.kind,
        width: Number(item.width) || 0,
        height: Number(item.height) || 0,
        takenAt: itemTime(item),
        name: item.name || "",
        thumbMicro: itemThumbUrl(item, 48, "cover"),
        thumb: itemThumbUrl(item, 128, "cover"),
        thumbLarge: itemThumbUrl(item, 200, "cover"),
      };
    });
}

function syncAlbumMapItems({ fit = true } = {}) {
  if (!isAlbumMapView()) return false;
  const shouldFit = fit && !albumMapDeferredInitialFit;
  const sent = postToAlbumMap({
    type: "album-map:set-items",
    items: albumMapPayload(),
    fit: shouldFit,
    deferFit: albumMapDeferredInitialFit,
    fitToken: state.albumMapFitToken,
    insets: mapViewportInsets($("#albumMapHost"), albumMapFrame()),
  });
  renderMapFilmstrip("album");
  attemptMapFilmstripReveal("album");
  return sent;
}

function syncAlbumMapNetwork() {
  return postToAlbumMap({
    type: "album-map:set-network",
    enabled: state.albumMapAssignMode ? true : mapNetworkEnabled,
  });
}

function syncAlbumMapTileProvider() {
  return postToAlbumMap({
    type: "album-map:set-tile-provider",
    provider: mapTileProvider,
  });
}

function syncAlbumMapSatellite() {
  if (state.albumMapAssignMode) return false;
  return postToAlbumMap({
    type: "album-map:set-style",
    kind: showLocationSatellite ? "satellite" : "street",
  });
}

function syncAlbumMapFlightSpeed() {
  return postToAlbumMap({
    type: "album-map:set-flight-speed",
    speed: locationFlightSpeed,
  });
}

function syncAlbumMapSelection(id = null) {
  albumMapSelectedId = id == null ? null : Number(id);
  syncMapFilmstripSelection("album");
  return postToAlbumMap({
    type: "album-map:set-selected",
    id: albumMapSelectedId,
  });
}

function validAlbumMapTarget(target) {
  const lat = Number(target?.lat);
  const lon = Number(target?.lon);
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    return null;
  }
  return { lat, lon };
}

function syncAlbumMapTarget() {
  if (!state.albumMapOpen || !state.albumMapAssignMode) return false;
  const target = validAlbumMapTarget(locationAssignTarget);
  if (!target) {
    return postToAlbumMap({ type: "album-map:clear-target" });
  }
  return postToAlbumMap({
    type: "album-map:set-target-point",
    lat: target.lat,
    lon: target.lon,
  });
}

function locationAssignSelectedItem() {
  return (
    state.albumMapItems.find(
      (item) => Number(item.id) === Number(albumMapSelectedId),
    ) || null
  );
}

function selectLocationAssignPhoto(id) {
  if (!state.albumMapAssignMode) return;
  const next = state.albumMapItems.find(
    (item) => Number(item.id) === Number(id),
  );
  if (!next) return;
  albumMapSelectedId = Number(next.id);
  syncMapFilmstripSelection("album");
  syncLocationAssignApplyButton();
  postToAlbumMap({
    type: "album-map:set-selected",
    id: albumMapSelectedId,
  });
  snapshotCurrentView();
}

function patchItemLocation(id, lat, lon) {
  const patch = (item) => {
    if (Number(item?.id) !== Number(id)) return;
    item.gps_lat = lat;
    item.gps_lon = lon;
    item.gpsLatOverride = lat;
    item.gpsLonOverride = lon;
    item.locationNameOverride = null;
    item.gpsCleared = 0;
  };
  state.items.forEach(patch);
  state.albumItemsRaw.forEach(patch);
  state.albumMapItems.forEach(patch);
  state.locationItemsRaw.forEach(patch);
}

async function applyLocationAssign() {
  if (!state.albumMapOpen || !state.albumMapAssignMode || locationAssignSaving)
    return false;
  const item = locationAssignSelectedItem();
  if (!item) return false;
  if (!locationAssignTarget) {
    toast("请先点击地图放置大头针");
    return false;
  }
  const id = Number(item.id);
  const lat = Number(locationAssignTarget.lat);
  const lon = Number(locationAssignTarget.lon);
  if (!Number.isInteger(id) || !Number.isFinite(lat) || !Number.isFinite(lon))
    return false;

  locationAssignSaving = true;
  syncLocationAssignApplyButton();
  try {
    const res = await api("/api/items/location", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [id], lat, lon }),
    });
    if (Array.isArray(res.failed) && res.failed.length) {
      throw new Error(res.failed[0]?.reason || "位置没有保存成功");
    }
    applyState(res.state);
    patchItemLocation(id, lat, lon);
    for (const changedId of Array.isArray(res.ids) && res.ids.length
      ? res.ids
      : [id]) {
      locationAssignSavedIds.add(Number(changedId));
    }
    const ordered = sortAlbumItems(state.albumMapItems, "oldest");
    const index = ordered.findIndex((entry) => Number(entry.id) === id);
    const next = ordered[Math.min(index + 1, ordered.length - 1)] || item;
    albumMapSelectedId = Number(next.id);
    syncAlbumMapItems({ fit: false });
    syncAlbumMapSelection(albumMapSelectedId);
    snapshotCurrentView();
    try {
      lastRev = (await api("/api/revision")).rev;
    } catch {}
    return true;
  } catch (error) {
    toast(`保存位置失败：${error.message}`);
    return false;
  } finally {
    locationAssignSaving = false;
    syncLocationAssignApplyButton();
  }
}

function syncLocationAssignApplyButton() {
  const button = $("#locationAssignApply");
  if (!button) return;
  const filmstrip = mapFilmstripElements("album").nav;
  const filmstripVisible = Boolean(
    filmstrip &&
    !filmstrip.hidden &&
    filmstrip.getAttribute("aria-hidden") !== "true" &&
    !filmstrip.classList.contains("map-filmstrip-disabled") &&
    !filmstrip.classList.contains("is-filmstrip-exiting"),
  );
  button.hidden =
    !state.albumMapOpen || !state.albumMapAssignMode || !filmstripVisible;
  button.disabled = locationAssignSaving;
  button.classList.toggle("is-saving", locationAssignSaving);
  button.setAttribute("aria-busy", String(locationAssignSaving));
}

function setAlbumMapLoading(message, { error = false, retry = false } = {}) {
  const loading = $("#albumMapLoading");
  if (!loading) return;
  $("#albumMapStatusText").textContent = message;
  loading.classList.toggle("has-error", error);
  loading.classList.remove("is-hidden");
  $("#albumMapRetry").hidden = !(error || retry);
}

function revealAlbumMap() {
  window.clearTimeout(albumMapProbeTimer);
  albumMapProbeTimer = 0;
  albumMapReady = true;
  const animateInitialFit = albumMapDeferredInitialFit;
  albumMapDeferredInitialFit = false;
  syncAlbumMapViewport();
  if (animateInitialFit) {
    /* 就绪消息可能重复到达；schedule 会替换旧计时器，但这里不能把它清空。 */
    postToAlbumMap({ type: "album-map:animate-fit" });
    scheduleMapFilmstripRevealFallback("album");
  }
  const loading = $("#albumMapLoading");
  loading.classList.remove("has-error");
  loading.classList.add("is-hidden");
  $("#albumMapRetry").hidden = true;
  syncAlbumMapNetwork();
  syncAlbumMapSatellite();
  syncAlbumMapFlightSpeed();
  syncAlbumMapSelection(albumMapSelectedId);
  bindMapFilmstrip("album");
  renderMapFilmstrip("album");
  syncAlbumMapFilmstripVisibility({ reveal: true });
  attemptMapFilmstripReveal("album");
  if (state.albumMapAssignMode) {
    postToAlbumMap({ type: "album-map:clear-target" });
  }
  postToAlbumMap({
    type: "album-map:set-photos-hidden",
    hidden: albumMapControlHeld,
  });
  postToAlbumMap({ type: "album-map:activate" });
  startLocationsMetadataStream();
}

function revealAlbumMapWhenReady() {
  if (!albumMapFirstFrame || !albumMapItemsReady || !isAlbumMapView()) return;
  revealAlbumMap();
}

function failAlbumMap(message = "相簿地图暂时无法显示") {
  window.clearTimeout(albumMapProbeTimer);
  albumMapProbeTimer = 0;
  window.clearTimeout(albumMapFilmstripRevealTimer);
  albumMapFilmstripRevealTimer = 0;
  albumMapReady = false;
  albumMapFirstFrame = false;
  albumMapItemsReady = false;
  albumMapDeferredInitialFit = false;
  setAlbumMapLoading(message, { error: true });
}

function requestAlbumMapStatus() {
  const frame = albumMapFrame();
  if (!frame?.contentWindow) return;
  frame.contentWindow.postMessage(
    { type: "album-map:hello", entryId: albumMapEntryId },
    window.location.origin,
  );
}

function albumMapSrc({ retry = false } = {}) {
  const frame = albumMapFrame();
  const base = frame?.dataset.src || "/map/album-map.html";
  const params = new URLSearchParams({
    entry: String(albumMapEntryId),
    satellite: showLocationSatellite ? "1" : "0",
    speed: locationFlightSpeed,
    provider: mapTileProvider,
  });
  if (state.albumMapAssignMode) params.set("mode", "assign");
  if (retry) params.set("retry", String(Date.now()));
  return `${base}?${params}`;
}

function reloadAlbumMapFrame({ automatic = false } = {}) {
  const frame = albumMapFrame();
  if (!frame) return false;
  window.clearTimeout(albumMapProbeTimer);
  albumMapProbeTimer = 0;
  albumMapEntryId += 1;
  albumMapReady = false;
  albumMapFirstFrame = false;
  albumMapItemsReady = false;
  albumMapDeferredInitialFit = true;
  restartCircleCurveLoader($("#albumMapLoading"));
  if (automatic) albumMapAutoRetries += 1;
  else albumMapAutoRetries = 0;
  setAlbumMapLoading(
    automatic
      ? "相簿地图首次载入未完成，正在自动恢复…"
      : "正在重新载入相簿地图…",
  );
  frame.src = albumMapSrc({ retry: true });
  probeAlbumMapFrame();
  return true;
}

function probeAlbumMapFrame() {
  window.clearTimeout(albumMapProbeTimer);
  albumMapProbeTimer = 0;
  albumMapProbeStarted = performance.now();
  const check = () => {
    albumMapProbeTimer = 0;
    if (!isAlbumMapView()) return;
    const body = albumMapFrame()?.contentDocument?.body;
    if (body?.dataset.mapZoom) {
      /* iframe 的首条 ready 消息可能早于父页面完成挂载。探测到真实地图后
         补齐 ready 状态，首次点击也能继续发送照片和首帧，不会留下加载层。 */
      albumMapReady = true;
      /* ready 到达但 items-ready 丢失时也要重发。只在 ready 首次到达时发送
         一次，仍会把第一次进入卡在同一个消息竞态里。 */
      if (!albumMapItemsReady) syncAlbumMapItems();
      if (body.dataset.mapFrameReady === "true") {
        albumMapFirstFrame = true;
      }
      revealAlbumMapWhenReady();
      if (albumMapFirstFrame && albumMapItemsReady) return;
    }
    const elapsed = performance.now() - albumMapProbeStarted;
    if (
      elapsed >= ALBUM_MAP_AUTO_RETRY_DELAY_MS &&
      !albumMapFirstFrame &&
      isAlbumMapView() &&
      albumMapAutoRetries < 1
    ) {
      reloadAlbumMapFrame({ automatic: true });
      return;
    }
    if (
      elapsed >= ALBUM_MAP_ENTER_TIMEOUT_MS &&
      !albumMapFirstFrame &&
      isAlbumMapView()
    ) {
      failAlbumMap("相簿地图载入超时，请重新载入");
      return;
    }
    if (elapsed >= LOCATIONS_MAP_SLOW_NOTICE_MS && isAlbumMapView()) {
      const retry = elapsed >= LOCATIONS_MAP_RETRY_HINT_MS;
      setAlbumMapLoading(
        retry
          ? "相簿地图仍在载入，可以继续等待或重新载入"
          : "相簿地图载入时间较长，正在继续载入…",
        { retry },
      );
    }
    albumMapProbeTimer = window.setTimeout(
      check,
      elapsed < LOCATIONS_MAP_SLOW_NOTICE_MS ? 100 : 500,
    );
  };
  check();
}

let albumMapReleaseTimer = 0;
function scheduleAlbumMapRelease() {
  const frame = albumMapFrame();
  if (albumMapReleaseTimer || state.albumMapOpen || !frame?.getAttribute("src")) return;
  // Keep quick returns warm, then unload WebGL and decoded tiles.
  albumMapReleaseTimer = window.setTimeout(() => {
    albumMapReleaseTimer = 0;
    if (state.albumMapOpen || isAlbumMapView()) return;
    cancelMapFilmstripScroll("album");
    mapFilmstripVirtualState.delete("album");
    const { track } = mapFilmstripElements("album");
    if (track) {
      track.replaceChildren();
      delete track.dataset.windowKey;
      delete track.dataset.itemsSignature;
      delete track.dataset.virtual;
    }
    albumMapReady = albumMapFirstFrame = albumMapItemsReady = false;
    frame.removeAttribute("src");
  }, 1500);
}

function mountAlbumMap() {
  window.clearTimeout(albumMapReleaseTimer);
  albumMapReleaseTimer = 0;
  const frame = albumMapFrame();
  if (!frame) return;
  const mode = state.albumMapAssignMode ? "assign" : "normal";
  if (!frame.getAttribute("src") || frame.dataset.mapMode !== mode) {
    albumMapReady = false;
    albumMapFirstFrame = false;
    albumMapItemsReady = false;
    setAlbumMapLoading(
      state.albumMapAssignMode ? "正在载入位置分配地图…" : "正在载入相簿地图…",
    );
    frame.dataset.mapMode = mode;
    frame.src = albumMapSrc();
    /* 从第一帧就开始探测，避免等待 load 事件时错过 iframe 已经发出的状态。 */
    probeAlbumMapFrame();
    return;
  }
  /* 复用的地图也要接收本次进入编号；旧一轮的迟到消息随后会被父页面丢弃。 */
  requestAlbumMapStatus();
  if (!albumMapFirstFrame) {
    probeAlbumMapFrame();
  }
  postToAlbumMap({ type: "album-map:activate" });
}

function showAlbumMapView() {
  const host = $("#albumMapHost");
  if (!host) return;
  const content = $("#content");
  cancelMapHostExit();
  const entering = host.hidden;
  setContextMapPrewarmSuspended(true);
  if (entering) {
    albumMapEntryId += 1;
    albumMapItemsReady = false;
    albumMapAutoRetries = 0;
    albumMapFilmstripDeferred = true;
    albumMapFitCompleted = false;
    albumMapDeferredInitialFit = true;
    restartCircleCurveLoader($("#albumMapLoading"));
    setAlbumMapLoading(
      state.albumMapAssignMode ? "正在载入位置分配地图…" : "正在载入相簿地图…",
    );
    postToAlbumMap({ type: "album-map:reset-globe" });
  }
  if (entering) {
    playMapEntryFade(albumMapEntryFade);
    albumMapEntryFade = null;
  } else {
    cancelMapEntryFade(albumMapEntryFade);
    albumMapEntryFade = null;
  }
  host.hidden = false;
  animateMapHostEntry(host);
  host.classList.toggle("is-location-assign", state.albumMapAssignMode);
  content.hidden = true;
  mountAlbumMap();
  syncAlbumMapRailState();
  bindMapFilmstrip("album");
  renderMapFilmstrip("album");
  syncLocationAssignApplyButton();
  syncAlbumMapItems();
  requestAnimationFrame(() => {
    if (!albumMapFirstFrame) {
      requestAlbumMapStatus();
      probeAlbumMapFrame();
    }
    syncAlbumMapItems();
    syncAlbumMapRailState();
    postToAlbumMap({ type: "album-map:activate" });
  });
}

function hideAlbumMapView() {
  scheduleAlbumMapRelease();
  stopLocationsMetadataStream();
  const host = $("#albumMapHost");
  cancelMapEntryFade(albumMapEntryFade);
  albumMapEntryFade = null;
  window.clearTimeout(albumMapProbeTimer);
  albumMapProbeTimer = 0;
  window.clearTimeout(albumMapFilmstripRevealTimer);
  albumMapFilmstripRevealTimer = 0;
  albumMapDeferredInitialFit = false;
  albumMapFilmstripDeferred = false;
  resumeContextMapPrewarmIfPossible();
  if (!host) {
    hideMapFilmstrip("album");
    return;
  }
  animateMapHostExit(host, {
    onFinish: () => {
      hideMapFilmstrip("album");
      syncLocationAssignApplyButton();
    },
  });
}

function openAlbumMap(
  items,
  { assignMode = false, recovered = null, quiet = false } = {},
) {
  if (!ensureActiveLibraryFeature()) return false;
  const media = sortAlbumItems(
    dedupeLocationItems(items).filter(
      (item) => item.kind === "photo" || item.kind === "video",
    ),
    "oldest",
  );
  const visibleMedia = assignMode
    ? media
    : media.filter((item) => locationCoordinate(item));
  const locationsStillPending = state.scan?.metadataRunning || media.some(
    (item) => item.metaState === "pending",
  );
  if (!visibleMedia.length && !locationsStillPending) {
    if (!quiet) {
      toast(
        state.activeId === "library"
          ? "这个图库里没有带位置信息的项目"
          : "这个相簿里没有带位置信息的项目",
      );
    }
    return false;
  }
  /* 相簿地图本身就是一个 WebGL 上下文；位置预览预热帧在主地图打开后
     立即卸载，避免冷启动时两个地图同时争用 GPU。 */
  setContextMapPrewarmSuspended(true);
  const recoveredScroll = Number(recovered?.albumMapReturnScroll);
  state.albumMapReturnScroll = Number.isFinite(recoveredScroll)
    ? Math.max(0, recoveredScroll)
    : $("#content").scrollTop;
  const recoveredFilmstrip = recovered?.albumMapReturnFilmstrip;
  state.albumMapReturnFilmstrip = recoveredFilmstrip?.enabled
    ? {
        enabled: true,
        zoom: Number(recoveredFilmstrip.zoom) || 1,
        panX: Number(recoveredFilmstrip.panX) || 0,
        panY: Number(recoveredFilmstrip.panY) || 0,
        rotation: Number(recoveredFilmstrip.rotation) || 0,
      }
    : state.filmstrip
      ? {
          enabled: true,
          zoom: state.filmstripZoom,
          panX: state.filmstripPanX,
          panY: state.filmstripPanY,
          rotation: state.filmstripRotation,
        }
      : null;
  state.albumMapAssignMode = assignMode;
  state.albumMapItems = visibleMedia;
  if (!visibleMedia.length && locationsStillPending) {
    toast(uiLanguageIsEnglish() ? "Reading photo locations…" : "正在读取照片位置…");
  }
  albumMapEntryFade = beginMapEntryFade();
  state.albumMapOpen = true;
  state.albumMapFitToken += 1;
  albumMapCloseGuardUntil = performance.now() + 700;
  const recoveredSelectedId = Number(recovered?.albumMapSelectedId);
  const canRestoreSelection =
    Number.isInteger(recoveredSelectedId) &&
    visibleMedia.some((item) => Number(item.id) === recoveredSelectedId);
  albumMapSelectedId = assignMode
    ? canRestoreSelection
      ? recoveredSelectedId
      : Number(visibleMedia[0].id)
    : null;
  locationAssignTarget = assignMode
    ? validAlbumMapTarget(recovered?.locationAssignTarget)
    : null;
  locationAssignSaving = false;
  albumMapControlHeld = false;
  state.filmstrip = false;
  state.select = false;
  state.edit = false;
  state.copyTarget = false;
  clearSelection();
  state.cursor = -1;
  render();
  return true;
}

function recoveredAlbumMapItems(ids) {
  const wanted = new Set(
    (Array.isArray(ids) ? ids : [])
      .map(Number)
      .filter((id) => Number.isInteger(id) && id > 0),
  );
  if (!wanted.size) return [];
  const byId = new Map();
  for (const collection of [
    state.albumItemsRaw,
    state.items,
    state.locationItemsRaw,
  ]) {
    for (const item of Array.isArray(collection) ? collection : []) {
      const id = Number(item?.id);
      if (wanted.has(id) && !byId.has(id)) byId.set(id, item);
    }
  }
  return [...wanted].map((id) => byId.get(id)).filter(Boolean);
}

function restoreAlbumMapFromSnapshot(snapshot) {
  if (!snapshot?.albumMapOpen) return false;
  if (snapshot.albumMapAssignMode) {
    const media = recoveredAlbumMapItems(snapshot.albumMapItemIds);
    if (!media.length) {
      state.albumMapOpen = false;
      state.albumMapAssignMode = false;
      state.albumMapItems = [];
      state.albumMapReturnFilmstrip = null;
      return false;
    }
    locationAssignSavedIds.clear();
    for (const id of Array.isArray(snapshot.locationAssignSavedIds)
      ? snapshot.locationAssignSavedIds
      : []) {
      const numeric = Number(id);
      if (Number.isInteger(numeric) && numeric > 0) {
        locationAssignSavedIds.add(numeric);
      }
    }
    return openAlbumMap(media, {
      assignMode: true,
      recovered: snapshot,
      quiet: true,
    });
  }
  const items = state.albumItemsRaw.length ? state.albumItemsRaw : state.items;
  return openAlbumMap(items, { recovered: snapshot, quiet: true });
}

function openCurrentCollectionMap() {
  if (!ensureActiveLibraryFeature()) return false;
  if (
    state.activeId !== "library" &&
    !(typeof state.activeId === "number" && albumById(state.activeId))
  ) {
    return false;
  }
  const items = state.albumItemsRaw.length ? state.albumItemsRaw : state.items;
  return openAlbumMap(items);
}

function openLocationAssign(items) {
  const media = dedupeLocationItems(items).filter(
    (item) => item.kind === "photo" || item.kind === "video",
  );
  if (media.length < 2) return false;
  locationAssignSavedIds.clear();
  return openAlbumMap(media, { assignMode: true });
}

/* 地图关闭时，照片墙通常早已退出。若初始化/退场被中断，旧冻结尾门
   仍可能阻止普通内容 render；地图本身是当前唯一主视图，此时可以安全释放。 */
function releaseStalePhotoWallFreezeForPrimarySurface() {
  const app = $(".app");
  const backdropClasses = [
    "photo-wall-backdrop",
    "photo-wall-backdrop-animating",
    "photo-wall-backdrop-restoring",
  ];
  const hasBackdropResidue =
    backdropClasses.some((name) => app?.classList.contains(name)) ||
    document.body.classList.contains("photo-wall-active") ||
    document.body.classList.contains("photo-wall-exiting");
  if (
    state.photoWall ||
    photoWallFrame ||
    photoWallTransition !== "idle" ||
    (!photoWallDomFrozen && !hasBackdropResidue)
  ) {
    return false;
  }
  pendingRenderAfterPhotoWall = false;
  releasePhotoWallBackdrop();
  return true;
}

/* 地图不是替换图库数据，而是覆盖在来源视图上。关闭时必须先恢复同一
   来源视图，不能把一次失败的缓存恢复留成空白页。 */
function restoreAlbumMapSourceSurface(content, returnScroll) {
  releaseStalePhotoWallFreezeForPrimarySurface();
  render();
  if (!content.childElementCount && !isAlbumMapView()) {
    render({ force: true });
  }
  if (!isAlbumMapView()) {
    content.scrollTop = returnScroll;
    syncVirtualPhotoGridWindowNow();
  }
  if (content.childElementCount) {
    /* 返回时直接恢复缓存里的照片；清掉可能残留的透明状态，但不重播入场。 */
    revealRightContent({ animateEntrance: false });
  } else {
    scheduleOrdinarySurfaceRecovery({ force: true });
  }
  return content.childElementCount > 0;
}

/* 调整位置会改变“已有位置 / 已有修改”的筛选归属。若当前筛选会把刚
   调整的项目排除，返回图库或相簿前统一切回“全部”，避免列表空白。 */
function revealLocationAssignSavedItemsAfterReturn() {
  if (!locationAssignSavedIds.size || state.locationFilter === "all")
    return false;
  const hidesSavedItem = [...state.albumItems, ...state.albumMapItems].some(
    (item) =>
      locationAssignSavedIds.has(Number(item?.id)) &&
      !locationFilterMatches(item),
  );
  if (!hidesSavedItem) return false;
  state.locationFilter = "all";
  return true;
}

function closeAlbumMap({ force = false } = {}) {
  if (
    !state.albumMapOpen ||
    (!force && performance.now() < albumMapCloseGuardUntil)
  )
    return;
  const returnScroll = state.albumMapReturnScroll;
  const returnFilmstrip = state.albumMapReturnFilmstrip;
  const resetLocationFilter =
    state.albumMapAssignMode && revealLocationAssignSavedItemsAfterReturn();
  state.albumMapOpen = false;
  state.albumMapAssignMode = false;
  state.albumMapItems = [];
  state.albumMapReturnFilmstrip = null;
  locationAssignSavedIds.clear();
  locationAssignTarget = null;
  locationAssignSaving = false;
  albumMapSelectedId = null;
  state.filmstrip = returnFilmstrip?.enabled === true;
  if (state.filmstrip) {
    state.filmstripZoom = Number(returnFilmstrip.zoom) || 1;
    state.filmstripPanX = Number(returnFilmstrip.panX) || 0;
    state.filmstripPanY = Number(returnFilmstrip.panY) || 0;
    state.filmstripRotation = Number(returnFilmstrip.rotation) || 0;
  }
  state.items = visibleAlbumItems();
  const content = $("#content");
  restoreAlbumMapSourceSurface(content, returnScroll);
  requestAnimationFrame(() => {
    if (!content.childElementCount && !state.albumMapOpen) {
      restoreAlbumMapSourceSurface(content, returnScroll);
    }
    resumeContextMapPrewarmIfPossible();
  });
  if (resetLocationFilter) {
    toast(
      uiLanguageIsEnglish()
        ? "Location filter changed to All so the adjusted items stay visible."
        : "已将位置筛选切换为“全部”，以显示刚调整的项目",
    );
  }
}

let viewerMapContext = null;
let mapViewerFilmstripReturn = null;

function mapFilmstripKindStillActive(kind) {
  return kind === "album"
    ? isAlbumMapView()
    : state.activeId === "locations" && state.locationSubview === "map";
}

function mapFilmstripHeldForViewer(kind) {
  return mapViewerFilmstripReturn?.kind === kind && !$("#viewer").hidden;
}

function departMapFilmstripForViewer(kind) {
  const { nav } = mapFilmstripElements(kind);
  const wasVisible =
    !!nav &&
    !nav.hidden &&
    !nav.classList.contains("map-filmstrip-disabled") &&
    nav.getAttribute("aria-hidden") !== "true";
  const shouldReturn = wasVisible || mapFilmstripDisplayEnabled();
  if (!nav || !shouldReturn) {
    mapViewerFilmstripReturn = null;
    return;
  }
  const motion = { kind, nav, shouldReturn };
  mapViewerFilmstripReturn = motion;
  if (kind === "locations") clearLocationsMapFilmstripHideTimer();
  else clearAlbumMapFilmstripHideTimer();
  cancelMapFilmstripExit(nav);
  nav.classList.remove("map-filmstrip-disabled", "is-near");
  nav.classList.add("is-viewer-departing");
  nav.setAttribute("aria-hidden", "true");
  playMapFilmstripExit(nav, () => {
    if (mapViewerFilmstripReturn !== motion) return;
    nav.classList.remove("is-viewer-departing");
    if ($("#viewer").hidden) return;
    nav.classList.add("map-filmstrip-disabled");
    syncLocationAssignApplyButton();
  });
}

function returnMapFilmstripAfterViewer(kind) {
  const motion = mapViewerFilmstripReturn;
  if (!motion || motion.kind !== kind) return;
  mapViewerFilmstripReturn = null;
  const { nav } = motion;
  if (!nav?.isConnected) return;
  cancelMapFilmstripExit(nav);
  nav.classList.remove("is-viewer-departing");
  if (!motion.shouldReturn || !mapFilmstripKindStillActive(kind)) {
    nav.classList.add("map-filmstrip-disabled");
    syncLocationAssignApplyButton();
    return;
  }
  nav.classList.remove("map-filmstrip-disabled");
  nav.removeAttribute("aria-hidden");
  playMapFilmstripEntrance(nav);
  if (!mapFilmstripDisplayEnabled()) scheduleMapFilmstripHide(kind);
  syncLocationAssignApplyButton();
}

function openMapPhotoViewer(kind, ids) {
  const wanted = new Set(
    (Array.isArray(ids) ? ids : [])
      .map((id) => Number(id))
      .filter((id) => Number.isInteger(id)),
  );
  if (!wanted.size) return;
  const source = mapFilmstripPhotos(kind);
  const byId = new Map(source.map((item) => [Number(item.id), item]));
  const group = [...wanted].map((id) => byId.get(id)).filter(Boolean);
  if (!group.length) return;

  viewerMapRestoreItems = state.items;
  viewerMapContext = kind;
  departMapFilmstripForViewer(kind);
  $("#viewer").classList.add("is-map-photo-viewer");
  state.items = group;
  viewerFilmstripMode = group.length > 1 ? "group" : "hidden";
  viewerIndex = 0;
  state.cursor = 0;
  setMapFilmstripSelectedId(kind, group[0].id);
  openViewer(0, { instantFilmstrip: true });
  if (kind === "locations") syncLocationsMapSelection(group[0].id);
  else syncAlbumMapSelection(group[0].id);
}

function finishAlbumMapViewerContext() {
  $("#viewer").classList.remove("is-map-photo-viewer");
  if (!viewerMapRestoreItems) return;
  const kind = viewerMapContext;
  state.items = viewerMapRestoreItems;
  viewerMapRestoreItems = null;
  viewerMapContext = null;
  viewerFilmstripMode = "default";
  viewerIndex = -1;
  state.cursor = -1;
  syncViewerFilmstrip();
  if (kind === "locations") syncLocationsMapSelection();
  else if (kind === "album") syncAlbumMapSelection();
  returnMapFilmstripAfterViewer(kind);
}

function handleAlbumMapMessage(event) {
  const frame = albumMapFrame();
  if (
    event.origin !== window.location.origin ||
    event.source !== frame?.contentWindow
  )
    return;
  const message = event.data || {};
  if (Number(message.entryId) !== albumMapEntryId) return;
  if (message.type === "album-map:pointer") {
    const rect = frame.getBoundingClientRect();
    const x = rect.left + Number(message.pointerX);
    const y = rect.top + Number(message.pointerY);
    syncLocationsMapRailFromControls(message.controlsNear === true);
    updateAlbumMapFilmstripProximity(x, y);
    syncMapRailMaterial(frame.contentDocument);
    return;
  }
  if (message.type === "album-map:pointer-leave") {
    syncLocationsMapRailFromControls(false);
    updateAlbumMapFilmstripProximity(NaN, NaN);
    return;
  }
  if (message.type === "album-map:ready") {
    albumMapReady = true;
    syncAlbumMapButtons();
    syncAlbumMapItems();
    syncAlbumMapSatellite();
    syncAlbumMapFlightSpeed();
    syncAlbumMapSelection(albumMapSelectedId);
    syncAlbumMapTarget();
    postToAlbumMap({
      type: "album-map:set-photos-hidden",
      hidden: albumMapControlHeld,
    });
    postToAlbumMap({ type: "album-map:activate" });
    syncMapRailMaterial(frame.contentDocument);
    return;
  }
  if (message.type === "album-map:first-frame") {
    albumMapFirstFrame = true;
    syncAlbumMapNetwork();
    revealAlbumMapWhenReady();
    return;
  }
  if (message.type === "album-map:items-ready") {
    albumMapItemsReady = true;
    revealAlbumMapWhenReady();
    return;
  }
  if (message.type === "album-map:fit-complete") {
    albumMapFitCompleted = true;
    if (isAlbumMapView()) attemptMapFilmstripReveal("album");
    return;
  }
  if (message.type === "album-map:escape") {
    if (!$("#viewer").hidden) {
      closeViewerWithBackgroundAnimation();
    } else if (state.albumMapOpen && !state.albumMapAssignMode) {
      closeAlbumMap();
    }
    return;
  }
  if (message.type === "album-map:undo") {
    void undoLast();
    return;
  }
  if (message.type === "album-map:open-stack") {
    if (state.albumMapAssignMode) return;
    openMapPhotoViewer("album", message.ids);
    return;
  }
  if (message.type === "album-map:open-item") {
    if (state.albumMapAssignMode) return;
    openMapPhotoViewer("album", [message.id]);
    return;
  }
  if (message.type === "album-map:select") {
    if (state.albumMapAssignMode) selectLocationAssignPhoto(message.id);
    else setMapFilmstripSelectedId("album", Number(message.id));
    return;
  }
  if (message.type === "album-map:focus-change") {
    setMapFilmstripSelectedId("album", Number(message.id));
    return;
  }
  if (message.type === "album-map:target-change") {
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
    locationAssignTarget = { lat, lon };
    snapshotCurrentView();
    syncMapFilmstripSelection("album");
    syncLocationAssignApplyButton();
    return;
  }
  if (message.type === "album-map:control-state") {
    if (state.albumMapAssignMode) {
      albumMapControlHeld = message.held === true;
    }
    return;
  }
  if (message.type === "album-map:apply-location") {
    void applyLocationAssign();
    return;
  }
  if (message.type === "album-map:apply-without-target") {
    toast("请先点击地图放置大头针");
    return;
  }
  if (message.type === "album-map:cancel") {
    closeAlbumMap({ force: message.closeButton === true });
    return;
  }
  if (message.type === "album-map:error") {
    failAlbumMap();
    return;
  }
  if (message.type === "album-map:context-lost") {
    if (albumMapAutoRetries < 1) {
      window.setTimeout(() => reloadAlbumMapFrame({ automatic: true }), 120);
    }
  }
}

window.addEventListener("message", handleAlbumMapMessage);
window.addEventListener("blur", () => {
  albumMapControlHeld = false;
  if (!state.albumMapOpen || !state.albumMapAssignMode) return;
  postToAlbumMap({
    type: "album-map:set-photos-hidden",
    hidden: false,
  });
});
window.addEventListener("keydown", (event) => {
  if (
    event.key !== "Control" ||
    event.repeat ||
    !state.albumMapOpen ||
    !state.albumMapAssignMode
  )
    return;
  albumMapControlHeld = true;
  postToAlbumMap({ type: "album-map:set-photos-hidden", hidden: true });
});
window.addEventListener("keyup", (event) => {
  if (
    event.key !== "Control" ||
    !state.albumMapOpen ||
    !state.albumMapAssignMode
  )
    return;
  albumMapControlHeld = false;
  postToAlbumMap({ type: "album-map:set-photos-hidden", hidden: false });
});
$("#locationAssignApply").addEventListener("click", () => {
  void applyLocationAssign();
});
albumMapFrame()?.addEventListener("load", () => {
  if (!albumMapFrame()?.getAttribute("src")) return;
  syncAlbumMapRailState();
  /* load 只代表文档导航结束，不能清空此前已经收到的 ready / 首帧。
     否则第一次进入会在 ready 后再次归零，只能依赖第二轮消息恢复。 */
  requestAlbumMapStatus();
  probeAlbumMapFrame();
});

$("#albumMapRetry").addEventListener("click", () => {
  reloadAlbumMapFrame();
});

function renderPhotoWallView() {
  return '<div class="photo-wall-subapp-underlay" aria-hidden="true"></div>';
}

function photoWallAppPayload(playback = state.photoWallPlayback) {
  const masonryMode =
    playback?.wallKind === "masonry" || playback?.mode === "masonry";
  const filmrollMode = playback?.wallKind === "filmroll";
  const mosaicMode = playback?.wallKind === "mosaic";
  const wallKind = mosaicMode
    ? "mosaic"
    : filmrollMode
      ? "filmroll"
      : masonryMode
        ? "masonry"
        : "tile";
  const albumMode =
    !masonryMode &&
    !filmrollMode &&
    !mosaicMode &&
    playback?.mode === "albums" &&
    !playback.currentAlbumId;
  const albums = playback?.albums || wallAlbumsForKind(wallKind);
  const photoItems =
    playback?.mode === "photos" || filmrollMode || mosaicMode
      ? playback.photos
      : masonryMode || filmrollMode
        ? playback?.photos || []
        : playback?.currentAlbumId
          ? playback.photos
          : [];
  const items = albumMode
    ? albums.map((album) => ({
        id: album.id,
        albumId: album.id,
        kind: "album",
        title: album.displayName,
        count: album.photoCount,
        src: mosaicMode
          ? mosaicWallAlbumCoverUrl(album, 1200)
          : filmrollMode
            ? filmrollWallAlbumCoverUrl(album, 900)
            : masonryMode
              ? masonryWallAlbumCoverUrl(album, 700)
              : photoWallAlbumCoverUrl(album, 600),
        large: mosaicMode
          ? mosaicWallAlbumCoverUrl(album, 2200)
          : filmrollMode
            ? filmrollWallAlbumCoverUrl(album, 1800)
            : masonryMode
              ? masonryWallAlbumCoverUrl(album, 1400)
              : photoWallAlbumCoverUrl(album, 1200),
        ratioKey: mosaicMode
          ? album.coverCrop?.ratioKey || "1:1"
          : filmrollMode
            ? album.coverCrop?.ratioKey || "1:1"
            : masonryMode
              ? "3:4"
              : null,
        aspect: mosaicMode
          ? album.coverCrop?.aspect || 1
          : filmrollMode
            ? album.coverCrop?.aspect || 1
            : masonryMode
              ? 3 / 4
              : 1,
        focusSpan: masonryMode ? 3 : null,
      }))
    : photoItems.map((item, index) => ({
        id: item.id,
        index,
        kind: "photo",
        title: item.name || "",
        src: mosaicMode
          ? mosaicWallThumbUrl(item, 1000)
          : filmrollMode
            ? filmrollWallThumbUrl(item, 900)
            : masonryMode
              ? `/api/masonry-wall/thumb/${item.id}?size=900&v=${encodeURIComponent(
                  [
                    item.masonryCrop?.ratioKey,
                    item.masonryCrop?.updatedAt,
                    item.mtime,
                    item.editRevision,
                  ].join("-"),
                )}`
              : photoWallThumbUrl(item, 600),
        large: mosaicMode
          ? mosaicWallThumbUrl(item, 2200)
          : filmrollMode
            ? filmrollWallThumbUrl(item, 1800)
            : masonryMode
              ? `/api/masonry-wall/thumb/${item.id}?size=1800&v=${encodeURIComponent(
                  [
                    item.masonryCrop?.ratioKey,
                    item.masonryCrop?.updatedAt,
                    item.mtime,
                    item.editRevision,
                  ].join("-"),
                )}`
              : photoWallThumbUrl(item, 2048),
        directWallSrc: /\.(jpe?g|jfif)$/i.test(item.name || "") &&
          item.size > 0 && item.size <= 524288 && !Number(item.editRevision) &&
          ((item.width * item.height > 0 && item.width * item.height <= 1048576) ||
            (!item.width && item.size <= 65536))
            ? viewItemUrl(item) : "",
        sourceAspect: item.width && item.height ? item.width / item.height : 0,
        aspect: mosaicMode
          ? item.mosaicCrop?.aspect || 1
          : filmrollMode
            ? item.filmrollCrop?.aspect || 1
            : masonryMode
              ? item.masonryCrop?.aspect ||
                (item.width && item.height ? item.width / item.height : 1)
              : item.width && item.height
                ? item.width / item.height
                : 1,
        ratioKey: mosaicMode
          ? item.mosaicCrop?.ratioKey || "1:1"
          : filmrollMode
            ? item.filmrollCrop?.ratioKey || "1:1"
            : item.masonryCrop?.ratioKey || null,
        focusSpan: item.masonryCrop?.span || null,
        cropAnchor: item.masonryCrop?.anchor || "center",
        crop: photoWallCropForItem(item),
      }));
  return {
    items,
    wallKind,
    layout: mosaicMode
      ? "interlock"
      : filmrollMode
        ? "filmroll"
        : masonryMode
          ? "masonry"
          : "photo",
    albumId: playback?.albumId ?? null,
    masonrySeed: playback?.seed ?? null,
    wallSeed: playback?.seed ?? null,
    filmrollSeed: playback?.seed ?? null,
    mosaicSeed: playback?.seed ?? null,
    wallGap: 8,
    masonryWallCruiseDirection,
    wallpaperCruiseSeconds,
    wallpaperCruiseDirection: currentWallpaperCruiseOption().direction || null,
    wallpaperCruiseSpeedMultiplier:
      currentWallpaperCruiseSpeedOption().multiplier,
    showPhotoWallControls,
  };
}

const wallPayloads = new WeakMap();
function postPhotoWallData(frame = photoWallFrame) {
  if (!frame?.contentWindow || !photoWallReady) return false;
  const playback = state.photoWallPlayback;
  const previous = wallPayloads.get(frame);
  if (previous && previous.playback === playback && previous.photos === playback?.photos &&
      previous.album === playback?.currentAlbumId && previous.mode === playback?.mode) return false;
  const payload = photoWallAppPayload();
  wallPayloads.set(frame, {playback, photos: playback?.photos,
    album: playback?.currentAlbumId, mode: playback?.mode});
  frame.contentWindow.postMessage(
    {
      type: "photo-wall:init",
      payload,
    },
    window.location.origin,
  );
  return true;
}

function mountPhotoWallApp() {
  if (photoWallFrame?.isConnected) {
    if (photoWallReady && state.photoWall) postPhotoWallData(photoWallFrame);
    return;
  }
  const frame = document.createElement("iframe");
  frame.className = "photo-wall-frame";
  frame.id = "photoWallFrame";
  const masonryMode =
    state.photoWallPlayback?.wallKind === "masonry" ||
    state.photoWallPlayback?.mode === "masonry";
  const filmrollMode = state.photoWallPlayback?.wallKind === "filmroll";
  const mosaicMode = state.photoWallPlayback?.wallKind === "mosaic";
  frame.setAttribute(
    "aria-label",
    mosaicMode
      ? "嵌合拼图"
      : filmrollMode
        ? "横向胶卷"
        : masonryMode
          ? "纵向画廊"
          : "错落磁贴",
  );
  frame.src = mosaicMode
    ? "/photo-wall/index.html?layout=interlock"
    : filmrollMode
      ? "/photo-wall/index.html?layout=filmroll"
      : masonryMode
        ? "/photo-wall/index.html?layout=masonry"
        : "/photo-wall/index.html";
  photoWallReady = false;
  photoWallFrame = frame;
  document.body.appendChild(frame);
}

function unmountPhotoWallApp() {
  endPhotoWallWindowMove();
  photoWallFrame?.remove();
  photoWallFrame = null;
  photoWallReady = false;
}

let photoWallWindowMove = null;

function setWindowDragState(active) {
  const dragging = active === true;
  if (
    document.documentElement.classList.contains("is-window-dragging") ===
    dragging
  )
    return;
  document.documentElement.classList.toggle("is-window-dragging", dragging);
  postToLocationsMap({
    type: "locations-map:set-window-drag",
    active: dragging,
  });
  postToAlbumMap({
    type: "album-map:set-window-drag",
    active: dragging,
  });
}

function endPhotoWallWindowMove() {
  if (!photoWallWindowMove) return;
  if (photoWallWindowMove.frame)
    cancelAnimationFrame(photoWallWindowMove.frame);
  photoWallWindowMove = null;
  setWindowDragState(false);
  window.albumWindow?.endWindowMove?.();
}

function schedulePhotoWallWindowMove() {
  const move = photoWallWindowMove;
  if (!move?.pos || !move.pending || move.frame) return;
  move.frame = requestAnimationFrame(() => {
    move.frame = 0;
    if (photoWallWindowMove !== move || !move.pending) return;
    window.albumWindow?.moveWindow?.(move.pending[0], move.pending[1]);
  });
}

function startPhotoWallWindowMove(screenX, screenY) {
  endPhotoWallWindowMove();
  if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) return;
  if (!window.albumWindow?.getWindowPosition || !window.albumWindow?.moveWindow)
    return;
  const move = {
    startX: screenX,
    startY: screenY,
    pos: null,
    pending: null,
    frame: 0,
  };
  photoWallWindowMove = move;
  setWindowDragState(true);
  window.albumWindow.beginWindowMove?.();
  window.albumWindow
    .getWindowPosition()
    .then(([x, y]) => {
      if (photoWallWindowMove !== move) return;
      move.pos = [x, y];
      schedulePhotoWallWindowMove();
    })
    .catch(() => {
      if (photoWallWindowMove === move) endPhotoWallWindowMove();
    });
}

function movePhotoWallWindow(screenX, screenY) {
  const move = photoWallWindowMove;
  if (!move || !Number.isFinite(screenX) || !Number.isFinite(screenY)) return;
  move.pending = [
    move.pos ? move.pos[0] + screenX - move.startX : null,
    move.pos ? move.pos[1] + screenY - move.startY : null,
  ];
  if (move.pos) schedulePhotoWallWindowMove();
}

