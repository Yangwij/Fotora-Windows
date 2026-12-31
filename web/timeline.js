const visibleAlbumItems = () => {
  if (state.extensionFilter == null) return extensionFilterBaseItems();
  return state.albumItems.filter(item =>
    locationFilterMatches(item) && matchesMenuFilters(item, state),
  );
};

const itemTime = (item) => Number(item?.taken_at ?? item?.mtime ?? 0) || 0;
const itemAddedSeq = (item) =>
  Number(item?.addedSeq ?? Number.MIN_SAFE_INTEGER);

/* 只改显示顺序，不动磁盘上的文件。默认按拍摄时间从新到旧；
   自定义顺序仍按添加序号倒序，序号相同时按文件名排，保证顺序稳定。 */
function sortAlbumItems(items, kind = state.itemSort) {
  return [...items].sort(albumComparator(kind));
}

function albumComparator(kind) {
  if (kind === "nameAsc" || kind === "nameDesc") {
    const direction = kind === "nameDesc" ? -1 : 1;
    return (a, b) => {
      const result =
        collator.compare(String(a.name || ""), String(b.name || "")) ||
        Number(a.id) - Number(b.id);
      return result * direction;
    };
  }
  if (kind === "custom") {
    return (a, b) => {
      const delta = itemAddedSeq(b) - itemAddedSeq(a);
      if (delta) return delta;
      return collator.compare(a.name, b.name);
    };
  }
  const direction = kind === "oldest" ? 1 : -1;
  return (a, b) => {
    const delta = itemTime(a) - itemTime(b);
    if (delta) return delta * direction;
    return collator.compare(a.name, b.name);
  };
}

// Preserve raw insertion order for ties, including metadata corrections.
// Reuse the sorted run only while both arrays belong to this preview.
function mergeImportBatch(ctx, batch, first) {
  const raw = first ? [] : state.albumItemsRaw.slice();
  const kind = state.libraryTimelineMode === "all" ? state.itemSort : "newest";
  const cache = first ? null : ctx.previewIndex?.get(state.albumItemsRaw);
  const reuse = cache && cache.sorted.has(state.albumItems) && cache.kind === kind &&
    state.albumItems.length === raw.length && cache.positions.size === raw.length;
  const positions = reuse ? cache.positions : new Map();
  if (!reuse) {
    for (let i = 0; i < raw.length; i++) positions.set(raw[i].id, i);
  }
  const changes = new Map();
  for (const item of batch) {
    if (!positions.has(item.id)) positions.set(item.id, raw.length);
    raw[positions.get(item.id)] = item;
    changes.set(item.id, item);
  }
  let sorted;
  if (reuse && changes.size < raw.length / 2) {
    const compare = albumComparator(kind);
    const stable = (a, b) => compare(a, b) || positions.get(a.id) - positions.get(b.id);
    const incoming = [...changes.values()].sort(stable);
    sorted = [];
    let next = 0;
    for (const item of state.albumItems) {
      if (changes.has(item.id)) continue;
      while (next < incoming.length && stable(incoming[next], item) < 0)
        sorted.push(incoming[next++]);
      sorted.push(item);
    }
    while (next < incoming.length) sorted.push(incoming[next++]);
  } else {
    sorted = sortAlbumItems(raw, kind);
  }
  state.albumItemsRaw = raw;
  state.albumItems = sorted;
  // Leaving the library must not pin a previous preview in the import context.
  ctx.previewIndex = new WeakMap([[raw, { positions, kind, sorted: new WeakSet([sorted]) }]]);
}

const LIBRARY_TIMELINE_WEEKDAYS = Object.freeze([
  "星期日",
  "星期一",
  "星期二",
  "星期三",
  "星期四",
  "星期五",
  "星期六",
]);

function libraryTimelineDate(item) {
  const ms = itemTime(item);
  if (!ms) return null;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date;
}

function libraryTimelineGroupKey(item) {
  const date = libraryTimelineDate(item);
  if (!date) return "undated";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  if (state.libraryTimelineMode === "year") return String(year);
  if (state.libraryTimelineMode === "month") return `${year}-${month}`;
  return `${year}-${month}-${String(date.getDate()).padStart(2, "0")}`;
}

function libraryTimelineGroupLabel(item) {
  const date = libraryTimelineDate(item);
  if (!date) return "未标注日期";
  return libraryTimelineGroupLabelForDate(date);
}

function libraryTimelineGroupLabelForDate(date) {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  if (uiLanguageIsEnglish()) {
    if (state.libraryTimelineMode === "year") return String(year);
    if (state.libraryTimelineMode === "month")
      return EN_MONTH_YEAR_FORMAT.format(date);
    return EN_LONG_DATE_FORMAT.format(date);
  }
  if (state.libraryTimelineMode === "year") return `${year}年`;
  if (state.libraryTimelineMode === "month") return `${year}年${month}月`;
  return `${year}年${month}月${date.getDate()}日 ${LIBRARY_TIMELINE_WEEKDAYS[date.getDay()]}`;
}

/* 切换语言时静态文案由翻译器就地替换，但时间分组标题是渲染期生成的
   日期串，不在词典里。监听语言事件，按 data-timeline-group 的日期键
   就地重算标题，不重渲染网格、不丢滚动与选择现场。 */
window.addEventListener("fotora:language-change", () => {
  for (const section of document.querySelectorAll(
    ".library-timeline-group[data-timeline-group]",
  )) {
    const parts = section.dataset.timelineGroup.split("-").map(Number);
    if (!parts.length || parts.some(Number.isNaN)) continue;
    const date = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
    const title = section.querySelector(".library-timeline-group-title");
    if (title) title.textContent = libraryTimelineGroupLabelForDate(date);
  }
});

/* 时间分组开启时统一按拍摄时间派生顺序；图库与相簿共用这条规则，
   关闭分组后各自回到当前的排序偏好。 */
function sortLibraryAlbumItems() {
  return sortAlbumItems(
    state.albumItemsRaw,
    state.libraryTimelineMode === "all" ? state.itemSort : "newest",
  );
}

function groupLibraryTimelineItems(items = state.items) {
  const groups = [];
  let currentKey = null;
  let currentGroup = null;
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index];
    const key = libraryTimelineGroupKey(item);
    if (key !== currentKey) {
      currentKey = key;
      currentGroup = {
        key,
        label: libraryTimelineGroupLabel(item),
        entries: [],
      };
      groups.push(currentGroup);
    }
    currentGroup.entries.push({ item, index });
  }
  return groups;
}

function libraryTimelineAnchorSnapshot() {
  const content = $("#content");
  if (!content || !state.items.length) return null;
  const contentRect = content.getBoundingClientRect();
  let best = null;
  for (const tile of content.querySelectorAll(
    ".photo-grid .tile[data-index]",
  )) {
    const rect = tile.getBoundingClientRect();
    if (rect.bottom <= contentRect.top + 1) continue;
    if (!best || rect.top < best.top) {
      best = {
        id: state.items[Number(tile.dataset.index)]?.id,
        offset: Math.max(0, rect.top - contentRect.top),
        top: rect.top,
      };
    }
  }
  if (best?.id != null) return best;
  const fallback =
    state.items[state.cursor]?.id ?? state.zoomAnchorId ?? state.items[0]?.id;
  return fallback == null
    ? null
    : { id: fallback, offset: 0, top: contentRect.top };
}

function remapLibrarySelectionByIds(ids) {
  if (!ids.length) return;
  const indices = new Map(state.items.map((item, index) => [item.id, index]));
  state.selected = new Set(
    ids.map((id) => indices.get(id)).filter((index) => Number.isInteger(index)),
  );
  state.select = state.selected.size > 0;
}

function scrollToLibraryTimelineAnchor(anchor) {
  if (anchor?.id == null) return;
  requestAnimationFrame(() => {
    const content = $("#content");
    const index = state.items.findIndex((item) => item.id === anchor.id);
    if (!content || index < 0) return;
    const tile = content.querySelector(
      `.photo-grid .tile[data-index="${index}"]`,
    );
    if (!tile) return;
    const contentRect = content.getBoundingClientRect();
    content.scrollTop +=
      tile.getBoundingClientRect().top - contentRect.top - anchor.offset;
    revealLibraryTimelineHeading();
    syncLibraryTimelineScrubber();
  });
}

function revealLibraryTimelineHeading() {
  const content = $("#content");
  const toolbar = $(".toolbar");
  if (
    !content ||
    !toolbar ||
    !content.classList.contains("library-timeline-mode")
  )
    return;
  const contentTop = content.getBoundingClientRect().top;
  const safeTop =
    toolbar.getBoundingClientRect().bottom +
    parseInt(
      getComputedStyle(content).getPropertyValue("--photo-grid-gap"),
      10,
    );
  const heading = [
    ...content.querySelectorAll(".library-timeline-group-title"),
  ].find((element) => {
    const rect = element.getBoundingClientRect();
    return rect.bottom > contentTop && rect.top < safeTop;
  });
  if (!heading) return;
  const overlap = safeTop - heading.getBoundingClientRect().top;
  if (overlap > 0) content.scrollTop = Math.max(0, content.scrollTop - overlap);
}

function setLibraryTimelineMode(mode) {
  if (!LIBRARY_TIMELINE_MODES.includes(mode)) {
    return false;
  }
  if (mode === state.libraryTimelineMode) {
    return toggleLibraryTimelineScrollEdge();
  }
  libraryTimelineRepeatScrollEdge = "bottom";
  const anchor = libraryTimelineAnchorSnapshot();
  const preserveAnchor = ($("#content")?.scrollTop || 0) > 1 ? anchor : null;
  const selectedIds = [...state.selected]
    .map((index) => state.items[index]?.id)
    .filter((id) => id != null);
  const cursorId = state.items[state.cursor]?.id;
  const contentCrossfade = beginContentCrossfade();

  state.libraryTimelineMode = mode;
  state.albumItems = sortLibraryAlbumItems();
  state.items = visibleAlbumItems();
  state.zoomAnchorId = preserveAnchor?.id ?? state.items[0]?.id ?? null;
  remapLibrarySelectionByIds(selectedIds);
  state.cursor =
    cursorId == null
      ? -1
      : state.items.findIndex((item) => item.id === cursorId);
  playContentCrossfade(contentCrossfade, { fallbackDelayMs: 0 });
  render({ holdReveal: true });
  if (preserveAnchor) scrollToLibraryTimelineAnchor(preserveAnchor);
  else requestAnimationFrame(revealLibraryTimelineHeading);
  revealRightContent();
  startContentCrossfadeFade(contentCrossfade, ".library-timeline-group-title");
  return true;
}

function syncLibraryTimelineModeControl() {
  const control = $("#libraryTimelineModes");
  if (!control) return;
  /* 时间按钮与右侧滑块共用同一套视图判定：图库或相簿里确有项目时
     才提供年 / 月 / 日分组，空视图不摆空按钮。 */
  const visible =
    timelineGroupingViewActive() &&
    !state.copyTarget &&
    !state.photoWall &&
    !state.filmstrip &&
    !hideLibraryTimeButtons &&
    state.roots.length > 0 &&
    state.items.length > 0;
  control.hidden = !visible;
  let activeButton = null;
  for (const button of control.querySelectorAll(
    "[data-library-timeline-mode]",
  )) {
    const active =
      button.dataset.libraryTimelineMode === state.libraryTimelineMode;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
    if (active) activeButton = button;
  }
  const indicator = control.querySelector(".library-time-mode-indicator");
  if (indicator && activeButton && !control.hidden) {
    const placeIndicator = () => {
      if (
        !indicator.isConnected ||
        control.hidden ||
        state.libraryTimelineMode !== activeButton.dataset.libraryTimelineMode
      ) {
        return;
      }
      indicator.style.width = `${activeButton.offsetWidth}px`;
      indicator.style.transform = `translateX(${activeButton.offsetLeft}px)`;
    };
    placeIndicator();
    requestAnimationFrame(placeIndicator);
  }
}

let libraryTimelineSyncFrame = 0;
let libraryTimelineTicksSignature = "";
let libraryTimelineDrag = null;
let libraryTimelineRepeatScrollEdge = "bottom";
let libraryTimelineEdgeTravelSeq = 0;

async function toggleLibraryTimelineScrollEdge() {
  const content = $("#content");
  if (!content) return false;
  const goToBottom = libraryTimelineRepeatScrollEdge === "bottom";
  libraryTimelineRepeatScrollEdge = goToBottom ? "top" : "bottom";
  const targetTop = goToBottom
    ? Math.max(0, content.scrollHeight - content.clientHeight)
    : 0;
  const distance = Math.abs(targetTop - content.scrollTop);
  if (distance <= Math.max(320, content.clientHeight * 1.5)) {
    content.scrollTo({
      top: targetTop,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
    return true;
  }

  /* 远距离跳转不逐帧穿过全库。先准备终点的 L0，期间保留当前画面；
     目标可以画出来后再一次性落位，中间位置不进入任何缩略图队列。 */
  const seq = ++libraryTimelineEdgeTravelSeq;
  const startTop = content.scrollTop;
  const previewLimit = firstScreenLowResPreviewLimit();
  const targetItems = goToBottom
    ? state.items.slice(-previewLimit)
    : state.items.slice(0, previewLimit);
  const atlasReady = await Promise.race([
    preloadGalleryAtlasPagesForItems(targetItems),
    new Promise((resolve) => window.setTimeout(() => resolve(false), 360)),
  ]);
  if (!atlasReady) await preloadFirstScreenLowResPreviews(targetItems);
  if (
    seq !== libraryTimelineEdgeTravelSeq ||
    !content.isConnected ||
    Math.abs(content.scrollTop - startTop) > 2
  ) {
    return false;
  }
  content.scrollTop = targetTop;
  syncVirtualPhotoGridWindowNow();
  syncLibraryTimelineScrubber();
  queueThumbLowResWarm();
  queueGalleryAtlasWarm(state.items, { retarget: true });
  armThumbPrefetch({ force: true });
  return true;
}

function libraryTimelineUsesTime() {
  return (
    state.libraryTimelineMode !== "all" ||
    state.itemSort === "newest" ||
    state.itemSort === "oldest"
  );
}

function libraryTimelineShowsTime() {
  return showLibraryTimeline && libraryTimelineUsesTime();
}

function photoWallSurfaceActive() {
  return Boolean(
    state.photoWall ||
    state.photoWallAlbumId ||
    state.masonryWallAlbumId ||
    state.filmrollWallAlbumId ||
    state.mosaicWallAlbumId,
  );
}

/* 时间分组与右缘滑块不再只属于图库：当前视图是图库或任意相簿时，
   年 / 月 / 日按钮与时间轴滑块一起生效，行为与图库完全一致。 */
function timelineGroupingViewActive() {
  return state.activeId === "library" || Boolean(albumById(state.activeId));
}

function libraryTimelineIsVisible() {
  const content = $("#content");
  return (
    showTimelineScrubber &&
    timelineGroupingViewActive() &&
    !photoWallSurfaceActive() &&
    state.items.length > 0 &&
    !state.copyTarget &&
    !state.filmstrip &&
    Boolean(content && content.scrollHeight > content.clientHeight + 1)
  );
}

function libraryTimelineYearCounts() {
  const counts = [];
  let current = null;
  for (const item of state.items) {
    const date = libraryTimelineDate(item);
    const year = date ? date.getFullYear() : null;
    if (!current || current.year !== year) {
      current = { year, count: 0 };
      counts.push(current);
    }
    current.count += 1;
  }
  return counts;
}

function libraryTimelineTickContent() {
  const host = $("#libraryTimelineScrubber");
  const ticks = $("#libraryTimelineTicks");
  if (!host || !ticks) return;
  const showsTime = libraryTimelineShowsTime();
  const counts = showsTime ? libraryTimelineYearCounts() : [];
  const signature =
    `${state.libraryTimelineMode}:${state.itemSort}:${showTimelineScrubber}:${showLibraryTimeline}:` +
    counts.map((entry) => `${entry.year}:${entry.count}`).join(",");
  if (signature === libraryTimelineTicksSignature) return;
  libraryTimelineTicksSignature = signature;
  ticks.replaceChildren();
  if (!showsTime) return;
  const total = counts.reduce((sum, entry) => sum + entry.count, 0);
  if (!total) return;
  const span = Math.max(0, host.clientHeight - 28);
  let before = 0;
  let lastLabelY = -Infinity;
  for (const entry of counts) {
    const y = 14 + (before / total) * span;
    const tick = document.createElement("span");
    tick.className = "library-timeline-tick";
    tick.style.top = `${y.toFixed(2)}px`;
    if (entry.year != null && y - lastLabelY >= 18) {
      const label = document.createElement("span");
      label.className = "library-timeline-tick-label";
      label.textContent = String(entry.year);
      tick.append(label);
      lastLabelY = y;
    }
    ticks.append(tick);
    before += entry.count;
  }
}

function libraryTimelineRatioAtEvent(event) {
  const host = $("#libraryTimelineScrubber");
  if (!host) return 0;
  const rect = host.getBoundingClientRect();
  const span = Math.max(1, rect.height - 28);
  return Math.max(0, Math.min(1, (event.clientY - rect.top - 14) / span));
}

function libraryTimelineDateAtRatio(ratio) {
  if (!state.items.length) return "";
  const index = Math.min(
    state.items.length - 1,
    Math.floor(Math.max(0, Math.min(0.999999, ratio)) * state.items.length),
  );
  return libraryTimelineGroupLabel(state.items[index]);
}

// Clip a single glass layer. The pointer is the exposed half of a 10px
// square rotated 45 degrees, with no second fill over the bubble.
function setFrostedBubbleShape(bubble, offset = 0) {
  const w = bubble.offsetWidth + 7;
  const h = bubble.offsetHeight;
  const y = Math.max(15, Math.min(h - 15, h / 2 + offset));
  const outline = `M15 0 H${w-8} q8 0 8 8 V${h-8} q0 8 -8 8 H15 q-8 0 -8 -8 V${y+7} l-7 -7 7 -7 V8 q0 -8 8 -8 Z`;
  bubble.style.setProperty("--tip-shape", `path("${outline}")`);
}

function updateLibraryTimelineBubble(ratio) {
  const host = $("#libraryTimelineScrubber");
  const bubble = $("#libraryTimelineBubble");
  if (!host || !bubble) return;
  const span = Math.max(0, host.clientHeight - 28);
  const label = libraryTimelineShowsTime() ? libraryTimelineDateAtRatio(ratio) : "";
  if (bubble.textContent !== label) {
    bubble.textContent = label;
    if (label) setFrostedBubbleShape(bubble);
  }
  bubble.style.top = `${(14 + ratio * span).toFixed(2)}px`;
}

function updateLibraryTimelineThumb() {
  const host = $("#libraryTimelineScrubber");
  const content = $("#content");
  const thumb = $("#libraryTimelineThumb");
  if (!host || !content || !thumb || host.hidden) return;
  const max = Math.max(0, content.scrollHeight - content.clientHeight);
  const ratio = max > 0 ? Math.max(0, Math.min(1, content.scrollTop / max)) : 0;
  const span = Math.max(0, host.clientHeight - 28);
  thumb.style.top = `${(ratio * span).toFixed(2)}px`;
  const percent = Math.round(ratio * 100);
  host.setAttribute("aria-valuenow", String(percent));
  host.setAttribute(
    "aria-valuetext",
    libraryTimelineShowsTime()
      ? libraryTimelineDateAtRatio(ratio)
      : `${percent}%`,
  );
}

function syncLibraryTimelineScrubber({ rebuildTicks = false } = {}) {
  const host = $("#libraryTimelineScrubber");
  const content = $("#content");
  const toolbar = $(".toolbar");
  if (!host || !content || !toolbar) return;
  const visible = libraryTimelineIsVisible();
  host.hidden = !visible;
  if (!visible) {
    host.classList.remove("is-hovering", "is-dragging", "has-time-marks");
    libraryTimelineDrag = null;
    return;
  }

  const contentRect = content.getBoundingClientRect();
  const toolbarRect = toolbar.getBoundingClientRect();
  const gutter =
    Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue(
        "--content-gutter",
      ),
    ) || 25;
  const trackTop =
    toolbarRect.height > 0
      ? Math.max(contentRect.top, toolbarRect.bottom)
      : contentRect.top + gutter;
  const trackBottom = contentRect.bottom - gutter;
  host.style.top = `${trackTop.toFixed(2)}px`;
  host.style.height = `${Math.max(80, trackBottom - trackTop).toFixed(2)}px`;
  host.classList.toggle("always-visible", showTimelineScrubber);
  host.classList.toggle("has-time-marks", libraryTimelineShowsTime());
  if (rebuildTicks) libraryTimelineTicksSignature = "";
  libraryTimelineTickContent();
  updateLibraryTimelineThumb();
}

function scheduleLibraryTimelineScrubberSync(rebuildTicks = false) {
  if (rebuildTicks) libraryTimelineTicksSignature = "";
  if (libraryTimelineSyncFrame) return;
  libraryTimelineSyncFrame = requestAnimationFrame(() => {
    libraryTimelineSyncFrame = 0;
    syncLibraryTimelineScrubber();
  });
}

function scrubLibraryTimelineToPointer(event) {
  const content = $("#content");
  const host = $("#libraryTimelineScrubber");
  if (!content || !host) return;
  const ratio = libraryTimelineRatioAtEvent(event);
  const max = Math.max(0, content.scrollHeight - content.clientHeight);
  primeThumbLowResAtRatio(ratio);
  content.scrollTop = ratio * max;
  updateLibraryTimelineBubble(ratio);
  updateLibraryTimelineThumb();
}

function beginLibraryTimelineScrub(event) {
  const host = $("#libraryTimelineScrubber");
  if (!host || host.hidden || event.button !== 0) return;
  event.preventDefault();
  libraryTimelineDrag = { pointerId: event.pointerId };
  host.classList.add("is-dragging", "is-hovering");
  try {
    host.setPointerCapture(event.pointerId);
  } catch {}
  scrubLibraryTimelineToPointer(event);
}

function moveLibraryTimelineScrub(event) {
  if (!libraryTimelineDrag || libraryTimelineDrag.pointerId !== event.pointerId)
    return;
  event.preventDefault();
  scrubLibraryTimelineToPointer(event);
}

function endLibraryTimelineScrub(event) {
  const host = $("#libraryTimelineScrubber");
  if (!libraryTimelineDrag || libraryTimelineDrag.pointerId !== event.pointerId)
    return;
  libraryTimelineDrag = null;
  host?.classList.remove("is-dragging");
  if (host && !host.matches(":hover")) host.classList.remove("is-hovering");
  try {
    host?.releasePointerCapture(event.pointerId);
  } catch {}
  updateLibraryTimelineThumb();
}

function handleLibraryTimelineKey(event) {
  const content = $("#content");
  if (!content || !libraryTimelineIsVisible()) return;
  const step = Math.max(100, content.clientHeight / 8);
  const page = Math.max(200, content.clientHeight * 0.8);
  switch (event.key) {
    case "ArrowUp":
      content.scrollTop -= step;
      break;
    case "ArrowDown":
      content.scrollTop += step;
      break;
    case "PageUp":
      content.scrollTop -= page;
      break;
    case "PageDown":
      content.scrollTop += page;
      break;
    case "Home":
      content.scrollTop = 0;
      break;
    case "End":
      content.scrollTop = content.scrollHeight;
      break;
    default:
      return;
  }
  event.preventDefault();
  const max = Math.max(0, content.scrollHeight - content.clientHeight);
  primeThumbLowResAtRatio(max > 0 ? content.scrollTop / max : 0);
  updateLibraryTimelineThumb();
}

$("#libraryTimelineScrubber").addEventListener("pointerenter", () => {
  const host = $("#libraryTimelineScrubber");
  if (!host.hidden) host.classList.add("is-hovering");
});
$("#libraryTimelineScrubber").addEventListener("pointerleave", () => {
  const host = $("#libraryTimelineScrubber");
  if (!libraryTimelineDrag) host.classList.remove("is-hovering");
});
$("#libraryTimelineScrubber").addEventListener(
  "pointerdown",
  beginLibraryTimelineScrub,
);
$("#libraryTimelineScrubber").addEventListener(
  "pointermove",
  moveLibraryTimelineScrub,
);
$("#libraryTimelineScrubber").addEventListener(
  "pointerup",
  endLibraryTimelineScrub,
);
$("#libraryTimelineScrubber").addEventListener(
  "pointercancel",
  endLibraryTimelineScrub,
);
$("#libraryTimelineScrubber").addEventListener(
  "keydown",
  handleLibraryTimelineKey,
);
$("#content").addEventListener(
  "scroll",
  () => {
    if (libraryTimelineIsVisible()) scheduleLibraryTimelineScrubberSync();
  },
  { passive: true },
);
window.addEventListener("resize", () => {
  syncLibraryTimelineModeControl();
  scheduleLibraryTimelineScrubberSync(true);
});

/* ------------------------------ 地点 ------------------------------ */

const locationCoordinate = (item) => {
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
    return null;
  return { lat, lon };
};

function dedupeLocationItems(items) {
  const seen = new Set();
  return (Array.isArray(items) ? items : []).filter((item) => {
    const id = Number(item?.id);
    if (!Number.isInteger(id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function sortedLocationItems(items = state.locationItemsRaw) {
  return sortAlbumItems(dedupeLocationItems(items), "newest");
}

function locationMapPayload(items = state.locationItemsRaw) {
  const seen = new Set();
  const payload = [];
  for (const item of items) {
    const id = Number(item?.id);
    const coordinate = locationCoordinate(item);
    if (
      !Number.isInteger(id) ||
      (item.kind !== "photo" && item.kind !== "video") ||
      !coordinate ||
      seen.has(id)
    )
      continue;
    seen.add(id);
    payload.push({
      id,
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
    });
  }
  return payload;
}

