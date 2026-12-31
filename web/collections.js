function handlePhotoWallAppMessage(event) {
  if (event.origin !== window.location.origin) return;
  if (!photoWallFrame || event.source !== photoWallFrame.contentWindow) return;
  const message = event.data;
  if (!message || typeof message.type !== "string") return;
  if (message.type === "photo-wall:ready") {
    photoWallReady = true;
    wallPayloads.delete(photoWallFrame);
    if (state.photoWall && photoWallTransition !== "exiting")
      postPhotoWallData();
    return;
  }
  if (message.type === "photo-wall:reveal-start") {
    if (photoWallTransition === "exiting") return;
    clearPhotoWallEnterTimeout();
    clearPhotoWallLoadWatchdog();
    clearPhotoWallPendingEntry();
    photoWallTransition = "active";
    // Start the crossfade concurrently with the cards, never before reveal.
    photoWallFrame.classList.add("is-visible");
    const masonryFade = message.masonryFade === true;
    hidePhotoWallLoading({ immediate: !masonryFade, masonryFade });
    return;
  }
  if (message.type === "photo-wall:exit-animation-complete") {
    photoWallExitResolver?.();
    return;
  }
  if (message.type === "photo-wall:exit") {
    void leavePhotoWallMode();
    return;
  }
  if (message.type === "photo-wall:back") {
    backPhotoWallLevel();
    return;
  }
  if (message.type === "photo-wall:navigate") {
    void openPhotoWallPlaybackAlbum(Number(message.albumId));
    return;
  }
  if (message.type === "photo-wall:window-move-start") {
    startPhotoWallWindowMove(Number(message.screenX), Number(message.screenY));
    return;
  }
  if (message.type === "photo-wall:window-move") {
    movePhotoWallWindow(Number(message.screenX), Number(message.screenY));
    return;
  }
  if (message.type === "photo-wall:window-move-end") {
    endPhotoWallWindowMove();
    return;
  }
  if (message.type === "photo-wall:window-shortcut") {
    const key = String(message.key || "");
    if (
      !["0", "1", "2", "3"].includes(key) ||
      (!message.ctrlKey && !message.metaKey)
    ) {
      return;
    }
    /* iframe 里的键盘事件不会冒泡到父页面；转成父页面事件后沿用同一套
       窗口控制逻辑，避免快捷键在两套界面中出现不同行为。 */
    document.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        ctrlKey: Boolean(message.ctrlKey),
        metaKey: Boolean(message.metaKey),
        bubbles: true,
        cancelable: true,
      }),
    );
  }
}

window.addEventListener("message", handlePhotoWallAppMessage);

function renderAlbumView(album) {
  const items = state.items;
  /* 文件夹里还有文件夹：先把子相簿铺出来，再铺自己这层的照片 */
  const kids = kidsOf(album.id);
  if (!kids.length && !items.length) {
    if (
      state.albumItems.length &&
      (state.locationFilter !== "all" ||
        state.filterKind !== "all" ||
        state.typeKind !== "all" ||
        state.deviceKind !== "all" ||
        state.extensionFilter != null)
    ) {
      if (state.deviceKind instanceof Set) return renderEmpty("没有符合当前筛选的项目");
      if (state.locationFilter !== "all") {
        return renderEmpty("没有符合当前位置筛选的项目");
      }
      if (state.extensionFilter?.size === 0) {
        return renderEmpty("没有选择文件类型");
      }
      if (state.extensionFilter != null) {
        return renderEmpty("没有符合当前过滤的项目");
      }
      if (state.filterKind !== "all" && state.typeKind !== "all") {
        return renderEmpty("没有符合当前筛选的项目");
      }
      if (state.filterKind !== "all") {
        return renderEmpty(
          state.filterKind === "photo" ? "没有照片" : "没有视频",
        );
      }
      if (state.deviceKind !== "all") {
        const deviceLabel =
          DEVICE_BRANDS.find(([value]) => value === state.deviceKind)?.[1] ||
          "此设备";
        return renderEmpty(`没有${deviceLabel}拍摄的项目`);
      }
      const typeLabel =
        ALBUM_TYPES.find(([value]) => value === state.typeKind)?.[1] ||
        "此类型";
      return renderEmpty(`没有${typeLabel}项目`);
    }
    return renderEmptyAlbum(album);
  }
  let html = "";
  if (kids.length) {
    html += `<div class="album-grid secondary-grid">${kids.map(albumCardHTML).join("")}</div>`;
  }
  if (items.length) {
    if (state.libraryTimelineMode !== "all") {
      /* 相簿复用图库的时间分组结构：子相簿卡片在上、日期分组在下，
         右缘滑块与分组标题因此能读到同一批节点。 */
      const gridClass =
        `photo-grid${isOriginalRatio() ? " original" : ""}` +
        galleryZoomClasses();
      const entries = groupLibraryTimelineItems().map((group) => ({
        group,
        entries: group.entries.map(({ item, index }) => ({ item, index })),
      }));
      html +=
        `<div class="library-timeline-groups${kids.length ? " with-gap" : ""}">` +
        entries
          .map(
            ({ group, entries: groupEntries }) => `
        <section class="library-timeline-group" data-timeline-group="${esc(group.key)}">
          <h2 class="library-timeline-group-title">${esc(group.label)}</h2>
          ${progressivePhotoGridHTML(state.items, gridClass, groupEntries)}
        </section>`,
          )
          .join("") +
        "</div>";
    } else {
      const cls = `photo-grid${kids.length ? " with-gap" : ""}${isOriginalRatio() ? " original" : ""}${galleryZoomClasses()}`;
      html += progressivePhotoGridHTML(items, cls);
    }
  }
  return html;
}

function renderLibraryView() {
  if (!state.items.length) {
    if (!state.roots.length) return renderWelcome();
    if (
      state.locationFilter !== "all" &&
      state.filterKind === "all" &&
      state.typeKind === "all" &&
      state.deviceKind === "all" &&
      state.extensionFilter == null
    ) {
      return renderEmpty("没有符合当前位置筛选的项目");
    }
    if (
      state.locationFilter !== "all" ||
      state.filterKind !== "all" ||
      state.typeKind !== "all" ||
      state.deviceKind !== "all" ||
      state.extensionFilter != null
    ) {
      return renderEmpty("没有符合当前筛选的项目");
    }
    return renderEmpty("图库里还没有照片或视频");
  }
  if (state.libraryTimelineMode !== "all") {
    const gridClass =
      `photo-grid${isOriginalRatio() ? " original" : ""}` +
      galleryZoomClasses();
    const entries = groupLibraryTimelineItems().map((group) => ({
      group,
      entries: group.entries.map(({ item, index }) => ({ item, index })),
    }));
    return (
      `<div class="library-timeline-groups">` +
      entries
        .map(
          ({ group, entries: groupEntries }) => `
        <section class="library-timeline-group" data-timeline-group="${esc(group.key)}">
          <h2 class="library-timeline-group-title">${esc(group.label)}</h2>
          ${progressivePhotoGridHTML(state.items, gridClass, groupEntries)}
        </section>`,
        )
        .join("") +
      "</div>"
    );
  }
  return progressivePhotoGridHTML(
    state.items,
    `photo-grid${isOriginalRatio() ? " original" : ""}${galleryZoomClasses()}`,
  );
}

function photoWallAlbumCoverUrl(album, size = 400) {
  if (!album?.coverItemId) return "";
  const version = [
    album.coverMtime || 0,
    album.coverSize || 0,
    album.coverEditRevision || 0,
    album.coverCrop?.updatedAt || 0,
  ].join("-");
  return `/api/photo-wall/thumb/${album.coverItemId}?size=${size}&v=${encodeURIComponent(version)}`;
}

function masonryWallAlbumCoverUrl(album, size = 400) {
  if (!album?.coverItemId) return "";
  const version = [
    album.coverMtime || 0,
    album.coverSize || 0,
    album.coverEditRevision || 0,
    album.coverCrop?.updatedAt || 0,
    album.coverCrop?.ratioKey || "",
  ].join("-");
  return `/api/masonry-wall/thumb/${album.coverItemId}?size=${size}&v=${encodeURIComponent(version)}`;
}

function filmrollWallAlbumCoverUrl(album, size = 600) {
  if (!album?.coverItemId) return "";
  const version = [
    album.coverCrop?.ratioKey || "",
    album.coverCrop?.updatedAt || 0,
    album.rootId || 0,
    album.coverMtime || 0,
    album.coverSize || 0,
    album.coverEditRevision || 0,
  ].join("-");
  return `/api/filmroll-wall/thumb/${album.coverItemId}?size=${size}&v=${encodeURIComponent(version)}`;
}

function mosaicWallAlbumCoverUrl(album, size = 900) {
  if (!album?.coverItemId) return "";
  const version = [
    album.coverCrop?.ratioKey || "",
    album.coverCrop?.updatedAt || 0,
    album.rootId || 0,
    album.coverMtime || 0,
    album.coverSize || 0,
    album.coverEditRevision || 0,
  ].join("-");
  return `/api/mosaic-wall/thumb/${album.coverItemId}?size=${size}&v=${encodeURIComponent(version)}`;
}

const WALL_KIND_LABELS = Object.freeze({
  tile: "错落磁贴",
  masonry: "纵向画廊",
  filmroll: "横向胶卷",
  mosaic: "嵌合拼图",
});
const WALL_KIND_ORDER = Object.freeze([
  "tile",
  "mosaic",
  "masonry",
  "filmroll",
]);
const WALL_KIND_ICONS = Object.freeze({
  tile: MENU_ICONS.tileWall,
  masonry: MENU_ICONS.masonryWall,
  filmroll: MENU_ICONS.filmrollWall,
  mosaic: MENU_ICONS.mosaicWall,
});

function normalizeWallLibraryKind(kind) {
  return WALL_KIND_ORDER.includes(kind) ? kind : "tile";
}

function saveWallLibraryKind(kind) {
  try {
    localStorage.setItem(PHOTO_WALL_LIBRARY_KIND_KEY, kind);
  } catch {
    /* 本地存储不可用时只影响下次恢复，不阻断当前切换。 */
  }
}

function syncPhotoWallLibraryKind() {
  const library = document.querySelector(
    "#content .photo-wall-library-accordion",
  );
  if (!library) return;
  const kind = state.roots.length
    ? normalizeWallLibraryKind(state.wallLibraryKind)
    : null;
  if (kind) state.wallLibraryKind = kind;
  library.dataset.activeWallKind = kind || "";
  for (const button of library.querySelectorAll(
    "[data-wall-album-confirm-kind]",
  )) {
    button.removeAttribute("id");
    button.hidden = true;
  }
  for (const choice of library.querySelectorAll("[data-wall-style-choice]")) {
    const active = choice.dataset.wallStyleChoice === kind;
    choice.classList.toggle("is-active", active);
    choice.classList.remove("has-inline-confirm");
    const toggle = choice.querySelector("[data-wall-library-toggle-kind]");
    if (toggle) toggle.setAttribute("aria-expanded", String(active));
    if (active) {
      choice
        .querySelector("[data-wall-album-confirm-kind]")
        ?.setAttribute("id", "photoWallAlbumConfirmBtn");
    }
  }
  for (const section of library.querySelectorAll("[data-wall-section]")) {
    section.hidden = !kind || section.dataset.wallSection !== kind;
  }
  schedulePhotoWallLibraryGridSpacing();
}

function setWallLibraryKind(
  kind,
  { persist = true, resetScroll = false, animate = true } = {},
) {
  /* 没有导入目录时，风格卡只作为预览入口，不建立无意义的展开选中态。 */
  if (!state.roots.length) {
    syncPhotoWallLibraryKind();
    return;
  }
  const next = normalizeWallLibraryKind(kind);
  const changed = state.wallLibraryKind !== next;
  state.wallLibraryKind = next;
  if (persist) saveWallLibraryKind(next);
  syncPhotoWallLibraryKind();
  if (resetScroll && changed) $("#content").scrollTop = 0;
  if (
    changed &&
    animate &&
    document.querySelector("#content .photo-wall-library-accordion")
  ) {
    revealAlbumCards();
  }
}

function cancelActiveWallAlbumSelection() {
  if (state.mosaicWallSelectMode) cancelMosaicWallAlbumSelection();
  else if (state.filmrollWallSelectMode) cancelFilmrollWallAlbumSelection();
  else if (state.masonryWallSelectMode) cancelMasonryWallAlbumSelection();
  else if (state.photoWallSelectMode) cancelPhotoWallAlbumSelection();
}

function wallAlbumsForKind(kind) {
  if (kind === "mosaic") return state.mosaicWallAlbums;
  if (kind === "masonry") return state.masonryWallAlbums;
  if (kind === "filmroll") return state.filmrollWallAlbums;
  return state.photoWallAlbums;
}

function wallSelectModeForKind(kind) {
  if (kind === "mosaic") return state.mosaicWallSelectMode;
  if (kind === "masonry") return state.masonryWallSelectMode;
  if (kind === "filmroll") return state.filmrollWallSelectMode;
  return state.photoWallSelectMode;
}

function wallSelectedAlbumsForKind(kind) {
  if (kind === "mosaic") return state.mosaicWallSelectedAlbums;
  if (kind === "masonry") return state.masonryWallSelectedAlbums;
  if (kind === "filmroll") return state.filmrollWallSelectedAlbums;
  return state.photoWallSelectedAlbums;
}

function wallSelectionActive(kind) {
  return (
    Boolean(wallSelectModeForKind(kind)) &&
    state.activeId === "photoWall" &&
    !state.photoWall &&
    !state.photoWallAlbumId &&
    !state.masonryWallAlbumId &&
    !state.filmrollWallAlbumId &&
    !state.mosaicWallAlbumId
  );
}

function anyWallSelectionActive() {
  return Boolean(
    state.photoWallSelectMode ||
    state.masonryWallSelectMode ||
    state.filmrollWallSelectMode ||
    state.mosaicWallSelectMode,
  );
}

function runWallPlayMode(kind, mode) {
  const nextKind = normalizeWallLibraryKind(kind);
  if (mode === "albums-some" || mode === "photos-some") {
    if (nextKind === "mosaic") beginMosaicWallAlbumSelection(mode);
    else if (nextKind === "filmroll") beginFilmrollWallAlbumSelection(mode);
    else if (nextKind === "masonry") beginMasonryWallAlbumSelection(mode);
    else beginPhotoWallAlbumSelection(mode);
    return;
  }
  if (nextKind === "mosaic") void startMosaicWallPlayback(mode);
  else if (nextKind === "filmroll") void startFilmrollWallPlayback(mode);
  else if (nextKind === "masonry") void startMasonryWallPlayback(mode);
  else void startPhotoWallPlayback(mode);
}

function wallStylePlayModes(kind) {
  if (kind === "tile") {
    return [
      ["albums-all", "全部相簿"],
      ["albums-some", "部分相簿"],
      ["photos-all", "全部照片"],
      ["photos-some", "部分照片"],
    ];
  }
  return [
    ["photos-all", "全部"],
    ["photos-some", "部分"],
  ];
}

function wallStyleActionButtonHTML(kind, mode, count) {
  const modeLabel =
    wallStylePlayModes(kind).find((entry) => entry[0] === mode)?.[1] || "全部";
  const partial = mode.endsWith("-some");
  const selecting = partial && wallSelectModeForKind(kind) === mode;
  const action = partial ? "some" : "all";
  const ariaLabel = selecting
    ? `退出${WALL_KIND_LABELS[kind]}${modeLabel}选择`
    : partial
      ? `选择${WALL_KIND_LABELS[kind]}${modeLabel}`
      : `播放${WALL_KIND_LABELS[kind]}${modeLabel}`;
  return `
    <button type="button"
      class="photo-wall-style-action${selecting ? " is-selecting" : ""}"
      data-wall-play-kind="${kind}"
      data-wall-play-action="${action}"
      data-wall-play-mode="${mode}"
      aria-label="${ariaLabel}"
      ${selecting ? 'aria-pressed="true"' : ""}
      ${count === 0 ? 'disabled aria-disabled="true"' : ""}>
      <span class="photo-wall-style-action-glyph" aria-hidden="true">
        ${
          partial
            ? ICON_CHECK
            : '<svg viewBox="0 0 16 16"><path d="M4.2 2.8 13 8l-8.8 5.2z" fill="currentColor"/></svg>'
        }
      </span>
      <span data-wall-action-label>${modeLabel}</span>
    </button>`;
}

function wallStyleCancelButtonHTML(kind) {
  return `
    <button type="button" class="photo-wall-style-action photo-wall-style-cancel"
      data-wall-selection-cancel-kind="${kind}" hidden
      aria-label="取消${WALL_KIND_LABELS[kind]}相簿选择">
      <span class="photo-wall-style-action-glyph" aria-hidden="true">
        <svg viewBox="0 0 16 16">
          <path d="M4.1 4.1l7.8 7.8M11.9 4.1l-7.8 7.8"
                fill="none" stroke="currentColor" stroke-width="2"
                stroke-linecap="round"/>
        </svg>
      </span>
      <span>取消</span>
    </button>`;
}

function renderPhotoWallSectionAlbums(albums, kind) {
  const selecting = Boolean(wallSelectModeForKind(kind));
  const selectedAlbums = wallSelectedAlbumsForKind(kind);
  return albums
    .map((album) => {
      const selected = selecting && selectedAlbums.has(album.id);
      const selectionState = selecting ? ` aria-pressed="${selected}"` : "";
      const actionLabel = selecting
        ? selected
          ? "已选择"
          : "未选择"
        : "打开相簿";
      return `
    <div class="album-card photo-wall-library-card${selected ? " is-selected" : ""}"
      data-wall-library-kind="${kind}"
      ${
        kind === "mosaic"
          ? `data-mosaic-wall-album="${album.id}"`
          : kind === "masonry"
            ? `data-masonry-wall-album="${album.id}"`
            : kind === "filmroll"
              ? `data-filmroll-wall-album="${album.id}"`
              : `data-photo-wall-album="${album.id}"`
      }
      data-album="${album.id}" role="button" tabindex="0"
      aria-label="相簿，${esc(album.displayName)}，${formatCount(album.photoCount)} 张照片，${actionLabel}"
      ${selectionState}>
      <div class="cover-frame">
        <div class="cover photo-wall-library-cover">
          <img src="${
            kind === "mosaic"
              ? mosaicWallAlbumCoverUrl(album)
              : kind === "masonry"
                ? masonryWallAlbumCoverUrl(album)
                : kind === "filmroll"
                  ? filmrollWallAlbumCoverUrl(album)
                  : photoWallAlbumCoverUrl(album)
          }" alt="" loading="lazy" draggable="false">
        </div>
        ${tileCheckHTML()}
      </div>
      <div class="card-meta">
        <div class="card-title">${esc(album.displayName)}</div>
        <div class="card-count">${formatCount(album.photoCount)}</div>
      </div>
    </div>`;
    })
    .join("");
}

function wallStyleChoiceHTML(kind) {
  const active = state.roots.length > 0 && state.wallLibraryKind === kind;
  const albums = wallAlbumsForKind(kind);
  const playActions = wallStylePlayModes(kind)
    .map(([mode]) => wallStyleActionButtonHTML(kind, mode, albums.length))
    .join("");
  return `
    <div class="photo-wall-style-choice${active ? " is-active" : ""}"
      data-wall-style-choice="${kind}">
      <button type="button" class="photo-wall-style-toggle"
        data-wall-library-toggle-kind="${kind}"
        aria-expanded="${active}" aria-controls="photo-wall-section-${kind}"
        aria-label="切换到${WALL_KIND_LABELS[kind]}，${albums.length} 个相簿">
        <span class="photo-wall-style-icon" aria-hidden="true">${WALL_KIND_ICONS[kind]}</span>
        <span class="photo-wall-style-copy">
          <span class="photo-wall-style-name">${WALL_KIND_LABELS[kind]}</span>
        </span>
      </button>
      <button type="button"
        class="pill-btn photo-wall-album-confirm photo-wall-style-confirm"
        data-wall-album-confirm-kind="${kind}"
        ${active ? 'id="photoWallAlbumConfirmBtn"' : ""}
        hidden aria-label="播放所选相簿">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3.4 8.4l3 3 6.2-6.6" fill="none" stroke="currentColor"
                stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
        <span class="pill-label">播放</span>
      </button>
      <div class="photo-wall-style-actions">
        ${playActions}
        ${wallStyleCancelButtonHTML(kind)}
      </div>
    </div>`;
}

function renderPhotoWallLibraryView() {
  const activeKind =
    state.roots.length > 0
      ? normalizeWallLibraryKind(state.wallLibraryKind)
      : null;
  if (activeKind) state.wallLibraryKind = activeKind;
  const choices = WALL_KIND_ORDER.map(wallStyleChoiceHTML).join("");
  const sections = WALL_KIND_ORDER.map((kind) => {
    const albums = wallAlbumsForKind(kind);
    const cards = renderPhotoWallSectionAlbums(albums, kind);
    const gridClass =
      kind === "mosaic"
        ? "album-grid photo-wall-library-grid mosaic-wall-library-grid"
        : kind === "filmroll"
          ? "album-grid photo-wall-library-grid filmroll-wall-library-grid"
          : "album-grid photo-wall-library-grid";
    return `
      <section class="photo-wall-library-section"
        id="photo-wall-section-${kind}" data-wall-section="${kind}"
        aria-label="${WALL_KIND_LABELS[kind]}相簿"
        ${kind === activeKind ? "" : "hidden"}>
        ${
          !albums.length && state.roots.length
            ? '<div class="photo-wall-section-empty">还没有包含照片的相簿</div>'
            : albums.length
              ? `<div class="${gridClass}">${cards}</div>`
              : ""
        }
      </section>`;
  }).join("");
  return `
    <div class="photo-wall-library-accordion"
      data-active-wall-kind="${activeKind || ""}">
      <div class="photo-wall-style-bar" role="group" aria-label="照片墙风格">
        ${choices}
      </div>
      <div class="photo-wall-library-panels">
        ${sections}
      </div>
    </div>`;
}

function photoWallLibraryItemTile(item, index) {
  const thumb = photoWallThumbUrl(item, 800);
  return `<div class="tile photo-wall-library-tile" data-index="${index}" role="button"
    tabindex="-1" aria-label="照片，点击查看和裁剪" style="--ar:1;--cs:1">
    <div class="shot"><span class="crop">
      <img loading="lazy" decoding="async" src="${thumb}" alt="" draggable="false"
        onload="syncTileAspect(this)">
    </span></div>
  </div>`;
}

function renderPhotoWallAlbumView() {
  if (state.mosaicWallAlbumId) {
    if (!state.items.length) return renderEmpty("这个相簿里还没有可显示的照片");
    return `<div class="photo-grid mosaic-wall-library-photo-grid">
      ${state.items
        .map((item, index) => {
          const crop = item.mosaicCrop || MOSAIC_WALL_RATIO_BY_KEY.get("1:1");
          return `<div class="tile mosaic-wall-library-tile" data-index="${index}"
          role="button" tabindex="-1" data-mosaic-ratio="${esc(crop.ratioKey)}"
          aria-label="照片，当前比例 ${esc(crop.ratioKey)}，右键调整裁剪"
          style="--wall-ratio:${crop.width / crop.height}">
          <div class="shot"><span class="crop">
            <img loading="lazy" decoding="async"
              src="${mosaicWallThumbUrl(item, 1200)}"
              alt="" draggable="false">
          </span></div>
        </div>`;
        })
        .join("")}
    </div>`;
  }
  if (state.filmrollWallAlbumId) {
    if (!state.items.length) return renderEmpty("这个相簿里还没有可显示的照片");
    return `<div class="photo-grid filmroll-wall-library-photo-grid">
      ${state.items
        .map((item, index) => {
          const crop =
            item.filmrollCrop || FILMROLL_WALL_RATIO_BY_KEY.get("1:1");
          return `<div class="tile filmroll-wall-library-tile" data-index="${index}"
          role="button" tabindex="-1" data-filmroll-ratio="${esc(crop.ratioKey)}"
          aria-label="照片，当前比例 ${esc(crop.ratioKey)}，右键调整裁剪"
          style="--wall-ratio:${crop.width / crop.height}">
          <div class="shot"><span class="crop">
            <img loading="lazy" decoding="async"
              src="${filmrollWallThumbUrl(item, 1000)}"
              alt="" draggable="false">
          </span></div>
        </div>`;
        })
        .join("")}
    </div>`;
  }
  if (state.masonryWallAlbumId) {
    if (!state.items.length) return renderEmpty("这个相簿里还没有可显示的照片");
    return `<div class="photo-grid masonry-wall-library-photo-grid">
      ${state.items
        .map((item, index) => {
          const ratio =
            item.masonryCrop || MASONRY_WALL_RATIO_BY_KEY.get("1:1");
          const crop = item.masonryCrop || {};
          const version = [
            crop.ratioKey,
            crop.updatedAt,
            item.mtime,
            item.editRevision,
          ].join("-");
          return `<div class="tile masonry-wall-library-tile" data-index="${index}" role="button"
          tabindex="-1" data-masonry-ratio="${esc(crop.ratioKey || "1:1")}"
          aria-label="照片，当前比例 ${esc(crop.ratioKey || "1:1")}，右键调整裁剪"
          style="--wall-ratio:${ratio.width / ratio.height}">
          <div class="shot"><span class="crop">
            <img loading="lazy" decoding="async"
              src="/api/masonry-wall/thumb/${item.id}?size=1000&v=${encodeURIComponent(version)}"
              alt="" draggable="false">
          </span></div>
        </div>`;
        })
        .join("")}
    </div>`;
  }
  if (!state.items.length) return renderEmpty("这个相簿里还没有可显示的照片");
  return `<div class="photo-grid gallery-square photo-wall-library-photo-grid">
    ${state.items.map(photoWallLibraryItemTile).join("")}
  </div>`;
}

let wallCropPopup = null;
let wallCropPopupItemIndex = null;
let wallCropPopupKind = null;

const WALL_CROP_SPECS = Object.freeze({
  masonry: {
    cropField: "masonryCrop",
    endpoint: "/api/masonry-wall/crop",
    label: "纵向画廊",
    tileSelector: ".masonry-wall-library-tile[data-index]",
    ratioAttribute: "masonryRatio",
    albumSelector: "[data-masonry-wall-album]",
    albumsField: "masonryWallAlbums",
    coverUrl: masonryWallAlbumCoverUrl,
    ratios: MASONRY_WALL_RATIOS,
  },
  filmroll: {
    cropField: "filmrollCrop",
    endpoint: "/api/filmroll-wall/crop",
    label: "横向胶卷",
    tileSelector: ".filmroll-wall-library-tile[data-index]",
    ratioAttribute: "filmrollRatio",
    albumSelector: "[data-filmroll-wall-album]",
    albumsField: "filmrollWallAlbums",
    coverUrl: filmrollWallAlbumCoverUrl,
    ratios: FILMROLL_WALL_RATIOS,
  },
  mosaic: {
    cropField: "mosaicCrop",
    endpoint: "/api/mosaic-wall/crop",
    label: "嵌合拼图",
    tileSelector: ".mosaic-wall-library-tile[data-index]",
    ratioAttribute: "mosaicRatio",
    albumSelector: "[data-mosaic-wall-album]",
    albumsField: "mosaicWallAlbums",
    coverUrl: mosaicWallAlbumCoverUrl,
    ratios: MOSAIC_WALL_RATIOS,
  },
});

const closeWallCropPopup = () => {
  wallCropPopup?.remove();
  wallCropPopup = null;
  wallCropPopupItemIndex = null;
  wallCropPopupKind = null;
};

const closeMasonryCropPopup = () => closeWallCropPopup();

function positionWallCropPopup(clientX, clientY) {
  if (!wallCropPopup) return;
  const rect = wallCropPopup.getBoundingClientRect();
  const margin = 12;
  const left = Math.min(
    Math.max(margin, clientX),
    Math.max(margin, window.innerWidth - rect.width - margin),
  );
  const top = Math.min(
    Math.max(margin, clientY),
    Math.max(margin, window.innerHeight - rect.height - margin),
  );
  wallCropPopup.style.left = `${left}px`;
  wallCropPopup.style.top = `${top}px`;
}

function renderWallCropPopupChoices(crop) {
  if (!wallCropPopup) return;
  for (const button of wallCropPopup.querySelectorAll(
    "[data-wall-ratio-choice]",
  )) {
    const value = button.dataset.wallRatioChoice;
    const selected =
      value === "auto"
        ? crop?.automatic !== false
        : value === crop?.ratioKey && crop?.automatic === false;
    button.classList.toggle("is-current", selected);
    button.setAttribute("aria-checked", String(selected));
  }
}

function openWallCropPopup(kind, index, clientX, clientY) {
  const spec = WALL_CROP_SPECS[kind];
  if (!spec) return;
  const item = state.items[Number(index)];
  if (!item || item.kind !== "photo") return;
  closeWallCropPopup();
  wallCropPopupItemIndex = Number(index);
  wallCropPopupKind = kind;
  const crop = item[spec.cropField];
  wallCropPopup = document.createElement("div");
  wallCropPopup.className = "masonry-crop-popup";
  wallCropPopup.setAttribute("role", "dialog");
  wallCropPopup.setAttribute("aria-label", `${spec.label}照片比例`);
  wallCropPopup.innerHTML = `
    <header>
      <strong>照片比例</strong>
      <span>${esc(crop?.ratioKey || "自动")}</span>
    </header>
    <div class="masonry-crop-ratios" role="radiogroup" aria-label="选择照片比例">
      <button type="button" data-wall-ratio-choice="auto"
        data-masonry-ratio-choice="auto" role="radio">
        <span class="masonry-ratio-glyph" aria-hidden="true">A</span>
        <span>自动</span>
      </button>
      ${spec.ratios
        .map((ratio) => {
          const aspect = ratio.width / ratio.height;
          const glyphWidth = aspect >= 1 ? 20 : 20 * aspect;
          const glyphHeight = aspect >= 1 ? 20 / aspect : 20;
          return `
        <button type="button" data-wall-ratio-choice="${ratio.key}"
          data-masonry-ratio-choice="${ratio.key}" role="radio">
          <span class="masonry-ratio-glyph" aria-hidden="true"
            style="--glyph-w:${glyphWidth.toFixed(1)}px;--glyph-h:${glyphHeight.toFixed(1)}px"></span>
          <span>${ratio.key}</span>
        </button>`;
        })
        .join("")}
    </div>`;
  document.body.append(wallCropPopup);
  renderWallCropPopupChoices(crop);
  positionWallCropPopup(clientX, clientY);
  requestAnimationFrame(() => {
    wallCropPopup?.classList.add("is-visible");
  });
}

const openMasonryCropPopup = (index, tile, clientX, clientY) =>
  openWallCropPopup("masonry", index, clientX, clientY);
const openFilmrollCropPopup = (index, tile, clientX, clientY) =>
  openWallCropPopup("filmroll", index, clientX, clientY);

async function applyWallCropChoice(choice) {
  const index = wallCropPopupItemIndex;
  const kind = wallCropPopupKind;
  const spec = WALL_CROP_SPECS[kind];
  const item = state.items[index];
  if (!item || !wallCropPopup || !spec) return;
  const buttons = wallCropPopup.querySelectorAll("[data-wall-ratio-choice]");
  for (const button of buttons) button.disabled = true;
  try {
    const result = await api(spec.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        itemId: item.id,
        ...(choice === "auto" ? { automatic: true } : { ratioKey: choice }),
      }),
    });
    item[spec.cropField] = result.crop;
    if (kind === "mosaic") {
      mosaicWallDataCache.clear();
      mosaicWallDataRequests.clear();
      warmMosaicWallThumbnails([item]);
    }
    const tile = document.querySelector(
      `${spec.tileSelector}[data-index="${index}"]`,
    );
    if (tile) {
      tile.dataset[spec.ratioAttribute] = result.crop.ratioKey;
      tile.style.setProperty("--wall-ratio", String(result.crop.aspect));
      tile.setAttribute(
        "aria-label",
        `照片，当前比例 ${result.crop.ratioKey}，右键调整裁剪`,
      );
      const image = tile.querySelector("img");
      if (image) {
        image.src =
          kind === "filmroll"
            ? filmrollWallThumbUrl(item, 1000)
            : kind === "mosaic"
              ? mosaicWallThumbUrl(item, 1200)
              : `/api/masonry-wall/thumb/${item.id}?size=1000&v=${encodeURIComponent(
                  [
                    result.crop.ratioKey,
                    result.crop.updatedAt,
                    item.mtime,
                    item.editRevision,
                  ].join("-"),
                )}`;
      }
    }
    const album = state[spec.albumsField].find(
      (entry) => entry.coverItemId === item.id,
    );
    if (album) {
      album.coverCrop = result.crop;
      const cover = document.querySelector(
        `.photo-wall-library-card${spec.albumSelector.replace(
          "]",
          `="${album.id}"]`,
        )}`,
      );
      if (cover) {
        const image = cover.querySelector("img");
        if (image) image.src = spec.coverUrl(album, 400);
      }
    }
    const headerValue = wallCropPopup?.querySelector("header span");
    if (headerValue) {
      headerValue.textContent = result.crop.automatic
        ? `${result.crop.ratioKey} · 自动`
        : result.crop.ratioKey;
    }
    renderWallCropPopupChoices(result.crop);
  } catch (err) {
    toast(err.message);
  } finally {
    for (const button of wallCropPopup?.querySelectorAll(
      "[data-wall-ratio-choice]",
    ) || [])
      button.disabled = false;
  }
}

const photoWallAlbumSelectionActive = () => wallSelectionActive("tile");

const masonryWallAlbumSelectionActive = () => wallSelectionActive("masonry");

const filmrollWallAlbumSelectionActive = () => wallSelectionActive("filmroll");
const mosaicWallAlbumSelectionActive = () => wallSelectionActive("mosaic");

function syncPhotoWallAlbumSelectionUi() {
  const tileSelecting = photoWallAlbumSelectionActive();
  const masonrySelecting = masonryWallAlbumSelectionActive();
  const filmrollSelecting = filmrollWallAlbumSelectionActive();
  const mosaicSelecting = mosaicWallAlbumSelectionActive();
  $("#content").classList.toggle("photo-wall-album-select-mode", tileSelecting);
  $("#content").classList.toggle(
    "masonry-wall-album-select-mode",
    masonrySelecting,
  );
  $("#content").classList.toggle(
    "filmroll-wall-album-select-mode",
    filmrollSelecting,
  );
  $("#content").classList.toggle(
    "mosaic-wall-album-select-mode",
    mosaicSelecting,
  );
  $("#content").classList.toggle("wall-select-tile", tileSelecting);
  $("#content").classList.toggle("wall-select-masonry", masonrySelecting);
  $("#content").classList.toggle("wall-select-filmroll", filmrollSelecting);
  $("#content").classList.toggle("wall-select-mosaic", mosaicSelecting);
  for (const card of document.querySelectorAll(".photo-wall-library-card")) {
    const kind = ["mosaic", "tile", "masonry", "filmroll"].includes(
      card.dataset.wallLibraryKind,
    )
      ? card.dataset.wallLibraryKind
      : "tile";
    const selecting = wallSelectionActive(kind);
    const albums = wallAlbumsForKind(kind);
    const selectedAlbums = wallSelectedAlbumsForKind(kind);
    const albumId = Number(
      card.dataset[
        kind === "mosaic"
          ? "mosaicWallAlbum"
          : kind === "masonry"
            ? "masonryWallAlbum"
            : kind === "filmroll"
              ? "filmrollWallAlbum"
              : "photoWallAlbum"
      ],
    );
    const album = albums.find((entry) => entry.id === albumId);
    const selected = selecting && selectedAlbums.has(albumId);
    card.classList.toggle("is-selected", selected);
    if (selecting) {
      card.setAttribute("aria-pressed", String(selected));
    } else {
      card.removeAttribute("aria-pressed");
    }
    if (album) {
      const actionLabel = selecting
        ? selected
          ? "已选择"
          : "未选择"
        : "打开相簿";
      card.setAttribute(
        "aria-label",
        `相簿，${album.displayName}，${album.photoCount} 张照片，${actionLabel}`,
      );
    }
  }
  for (const button of document.querySelectorAll("[data-wall-play-kind]")) {
    const kind = button.dataset.wallPlayKind;
    const mode = button.dataset.wallPlayMode;
    const selecting = wallSelectionActive(kind);
    const activeSelection =
      mode.endsWith("-some") &&
      selecting &&
      wallSelectModeForKind(kind) === mode;
    const modeLabel =
      wallStylePlayModes(kind).find((entry) => entry[0] === mode)?.[1] ||
      "全部";
    button.classList.toggle("is-selecting", activeSelection);
    if (activeSelection) button.setAttribute("aria-pressed", "true");
    else button.removeAttribute("aria-pressed");
    button.setAttribute(
      "aria-label",
      activeSelection
        ? `退出${WALL_KIND_LABELS[kind]}${modeLabel}选择`
        : mode.endsWith("-some")
          ? `选择${WALL_KIND_LABELS[kind]}${modeLabel}`
          : `播放${WALL_KIND_LABELS[kind]}${modeLabel}`,
    );
    const label = button.querySelector("[data-wall-action-label]");
    if (label) label.textContent = modeLabel;
    const glyph = button.querySelector(".photo-wall-style-action-glyph");
    if (glyph)
      glyph.innerHTML = mode.endsWith("-some")
        ? ICON_CHECK
        : '<svg viewBox="0 0 16 16"><path d="M4.2 2.8 13 8l-8.8 5.2z" fill="currentColor"/></svg>';
  }
  for (const kind of WALL_KIND_ORDER) {
    const cancelMode =
      wallSelectionActive(kind) && wallSelectedAlbumsForKind(kind).size > 0
        ? wallSelectModeForKind(kind)
        : null;
    for (const button of document.querySelectorAll(
      `[data-wall-play-kind="${kind}"]`,
    )) {
      button.hidden = Boolean(
        cancelMode && button.dataset.wallPlayMode === cancelMode,
      );
    }
    const cancel = document.querySelector(
      `[data-wall-selection-cancel-kind="${kind}"]`,
    );
    if (cancel) cancel.hidden = !cancelMode;
    const choice = document.querySelector(`[data-wall-style-choice="${kind}"]`);
    if (choice) choice.dataset.wallCancelMode = cancelMode || "";
  }
  syncToolbarForState();
}

function beginPhotoWallAlbumSelection(mode) {
  if (
    !["albums-some", "photos-some"].includes(mode) ||
    !state.photoWallAlbums.length
  ) {
    return;
  }
  setWallLibraryKind("tile");
  state.masonryWallSelectMode = null;
  state.filmrollWallSelectMode = null;
  state.mosaicWallSelectMode = null;
  state.masonryWallSelectedAlbums.clear();
  state.filmrollWallSelectedAlbums.clear();
  state.mosaicWallSelectedAlbums.clear();
  state.photoWallSelectMode = mode;
  state.photoWallSelectedAlbums.clear();
  photoWallAlbumConfirmBusy = false;
  closeMenu();
  if (state.photoWallAlbumId) {
    closePhotoWallAlbum();
    return;
  }
  syncPhotoWallAlbumSelectionUi();
}

function beginMasonryWallAlbumSelection(mode) {
  if (
    !["albums-some", "photos-some"].includes(mode) ||
    !state.masonryWallAlbums.length
  ) {
    return;
  }
  setWallLibraryKind("masonry");
  state.photoWallSelectMode = null;
  state.filmrollWallSelectMode = null;
  state.mosaicWallSelectMode = null;
  state.photoWallSelectedAlbums.clear();
  state.filmrollWallSelectedAlbums.clear();
  state.mosaicWallSelectedAlbums.clear();
  state.masonryWallSelectMode = mode;
  state.masonryWallSelectedAlbums.clear();
  closeMenu();
  if (state.masonryWallAlbumId) {
    closeMasonryWallAlbum();
    return;
  }
  syncPhotoWallAlbumSelectionUi();
}

function beginFilmrollWallAlbumSelection(mode) {
  if (
    !["albums-some", "photos-some"].includes(mode) ||
    !state.filmrollWallAlbums.length
  ) {
    return;
  }
  setWallLibraryKind("filmroll");
  state.photoWallSelectMode = null;
  state.masonryWallSelectMode = null;
  state.mosaicWallSelectMode = null;
  state.filmrollWallSelectMode = mode;
  state.photoWallSelectedAlbums.clear();
  state.masonryWallSelectedAlbums.clear();
  state.mosaicWallSelectedAlbums.clear();
  state.filmrollWallSelectedAlbums.clear();
  photoWallAlbumConfirmBusy = false;
  closeMenu();
  if (state.filmrollWallAlbumId) {
    closeFilmrollWallAlbum();
    return;
  }
  syncPhotoWallAlbumSelectionUi();
}

function cancelPhotoWallAlbumSelection() {
  if (!state.photoWallSelectMode || photoWallAlbumConfirmBusy) return;
  state.photoWallSelectMode = null;
  state.photoWallSelectedAlbums.clear();
  syncPhotoWallAlbumSelectionUi();
}

function beginMosaicWallAlbumSelection(mode) {
  if (
    !["photos-all", "photos-some"].includes(mode) ||
    !state.mosaicWallAlbums.length
  )
    return;
  setWallLibraryKind("mosaic");
  state.photoWallSelectMode = null;
  state.masonryWallSelectMode = null;
  state.filmrollWallSelectMode = null;
  state.mosaicWallSelectMode = mode;
  state.photoWallSelectedAlbums.clear();
  state.masonryWallSelectedAlbums.clear();
  state.filmrollWallSelectedAlbums.clear();
  state.mosaicWallSelectedAlbums.clear();
  photoWallAlbumConfirmBusy = false;
  void loadMosaicWallData(null).catch(() => {});
  closeMenu();
  if (state.mosaicWallAlbumId) {
    closeMosaicWallAlbum();
    return;
  }
  syncPhotoWallAlbumSelectionUi();
}

function cancelMasonryWallAlbumSelection() {
  if (!state.masonryWallSelectMode) return;
  state.masonryWallSelectMode = null;
  state.masonryWallSelectedAlbums.clear();
  photoWallAlbumConfirmBusy = false;
  syncPhotoWallAlbumSelectionUi();
}

function cancelFilmrollWallAlbumSelection() {
  if (!state.filmrollWallSelectMode) return;
  state.filmrollWallSelectMode = null;
  state.filmrollWallSelectedAlbums.clear();
  photoWallAlbumConfirmBusy = false;
  syncPhotoWallAlbumSelectionUi();
}

function cancelMosaicWallAlbumSelection() {
  if (!state.mosaicWallSelectMode) return;
  state.mosaicWallSelectMode = null;
  state.mosaicWallSelectedAlbums.clear();
  photoWallAlbumConfirmBusy = false;
  syncPhotoWallAlbumSelectionUi();
}

function togglePhotoWallAlbumSelected(albumId) {
  if (!photoWallAlbumSelectionActive()) return;
  const id = Number(albumId);
  if (!state.photoWallAlbums.some((album) => album.id === id)) return;
  if (state.photoWallSelectedAlbums.has(id)) {
    state.photoWallSelectedAlbums.delete(id);
  } else {
    state.photoWallSelectedAlbums.add(id);
  }
  syncPhotoWallAlbumSelectionUi();
}

function toggleMasonryWallAlbumSelected(albumId) {
  if (!masonryWallAlbumSelectionActive()) return;
  const id = Number(albumId);
  if (!state.masonryWallAlbums.some((album) => album.id === id)) return;
  if (state.masonryWallSelectedAlbums.has(id)) {
    state.masonryWallSelectedAlbums.delete(id);
  } else {
    state.masonryWallSelectedAlbums.add(id);
  }
  syncPhotoWallAlbumSelectionUi();
}

function toggleFilmrollWallAlbumSelected(albumId) {
  if (!filmrollWallAlbumSelectionActive()) return;
  const id = Number(albumId);
  if (!state.filmrollWallAlbums.some((album) => album.id === id)) return;
  if (state.filmrollWallSelectedAlbums.has(id)) {
    state.filmrollWallSelectedAlbums.delete(id);
  } else {
    state.filmrollWallSelectedAlbums.add(id);
  }
  syncPhotoWallAlbumSelectionUi();
}

function toggleMosaicWallAlbumSelected(albumId) {
  if (!mosaicWallAlbumSelectionActive()) return;
  const id = Number(albumId);
  if (!state.mosaicWallAlbums.some((album) => album.id === id)) return;
  if (state.mosaicWallSelectedAlbums.has(id)) {
    state.mosaicWallSelectedAlbums.delete(id);
  } else {
    state.mosaicWallSelectedAlbums.add(id);
  }
  void loadMosaicWallData([id]).catch(() => {});
  syncPhotoWallAlbumSelectionUi();
}

async function confirmPhotoWallAlbumSelection() {
  const mode = state.photoWallSelectMode;
  const ids = [...state.photoWallSelectedAlbums];
  if (!mode || !ids.length || photoWallAlbumConfirmBusy) return;
  photoWallAlbumConfirmBusy = true;
  syncPhotoWallAlbumSelectionUi();
  const started = await startPhotoWallPlayback(mode, ids);
  if (!started) {
    photoWallAlbumConfirmBusy = false;
    syncPhotoWallAlbumSelectionUi();
  }
}

async function confirmMasonryWallAlbumSelection() {
  const mode = state.masonryWallSelectMode;
  const ids = [...state.masonryWallSelectedAlbums];
  if (!mode || !ids.length || photoWallAlbumConfirmBusy) return;
  photoWallAlbumConfirmBusy = true;
  syncPhotoWallAlbumSelectionUi();
  const started = await startMasonryWallPlayback(mode, ids);
  if (!started) {
    photoWallAlbumConfirmBusy = false;
    state.masonryWallSelectMode = null;
    state.masonryWallSelectedAlbums.clear();
    syncPhotoWallAlbumSelectionUi();
  }
}

async function confirmFilmrollWallAlbumSelection() {
  const mode = state.filmrollWallSelectMode;
  const ids = [...state.filmrollWallSelectedAlbums];
  if (!mode || !ids.length || photoWallAlbumConfirmBusy) return;
  photoWallAlbumConfirmBusy = true;
  syncPhotoWallAlbumSelectionUi();
  const started = await startFilmrollWallPlayback(mode, ids);
  if (!started) {
    photoWallAlbumConfirmBusy = false;
    state.filmrollWallSelectMode = null;
    state.filmrollWallSelectedAlbums.clear();
    syncPhotoWallAlbumSelectionUi();
  }
}

async function confirmMosaicWallAlbumSelection() {
  const mode = state.mosaicWallSelectMode;
  const ids = [...state.mosaicWallSelectedAlbums];
  if (!mode || !ids.length || photoWallAlbumConfirmBusy) return;
  photoWallAlbumConfirmBusy = true;
  syncPhotoWallAlbumSelectionUi();
  const started = await startMosaicWallPlayback(mode, ids);
  if (!started) {
    photoWallAlbumConfirmBusy = false;
    state.mosaicWallSelectMode = null;
    state.mosaicWallSelectedAlbums.clear();
    syncPhotoWallAlbumSelectionUi();
  }
}

let photoWallPlaybackOpenSeq = 0;

async function startPhotoWallPlayback(mode, albumIds = null) {
  if (!ensureActiveLibraryFeature()) return false;
  const requestSeq = ++photoWallPlaybackOpenSeq;
  const viewSeq = navSelectionSeq;
  const albums = albumIds
    ? state.photoWallAlbums.filter((album) => albumIds.includes(album.id))
    : state.photoWallAlbums.slice();
  if (!albums.length) {
    toast("照片墙里还没有可播放的相簿");
    return false;
  }
  const photoMode = mode === "photos-all" || mode === "photos-some";
  let photos = [];
  if (photoMode) {
    const query =
      mode === "photos-some"
        ? `?albums=${albums.map((album) => album.id).join(",")}`
        : "";
    try {
      const result = await api(`/api/photo-wall/photos${query}`);
      if (
        requestSeq !== photoWallPlaybackOpenSeq ||
        viewSeq !== navSelectionSeq
      )
        return false;
      photos = Array.isArray(result.items) ? result.items : [];
    } catch (err) {
      if (requestSeq !== photoWallPlaybackOpenSeq) return false;
      alert(err.message);
      return false;
    }
  }
  if (state.photoWallSelectMode) {
    state.photoWallSelectMode = null;
    state.photoWallSelectedAlbums.clear();
    photoWallAlbumConfirmBusy = false;
    syncPhotoWallAlbumSelectionUi();
  }
  const playback = {
    wallKind: "tile",
    mode: photoMode ? "photos" : "albums",
    albums,
    photos,
    basePhotos: photoMode ? photos : [],
    seed: randomPhotoWallSeed(),
    currentAlbumId: null,
  };
  state.photoWallAlbumId = null;
  state.masonryWallAlbumId = null;
  state.filmrollWallAlbumId = null;
  state.mosaicWallAlbumId = null;
  state.masonryWallSelectMode = null;
  state.filmrollWallSelectMode = null;
  state.mosaicWallSelectMode = null;
  state.masonryWallSelectedAlbums.clear();
  state.filmrollWallSelectedAlbums.clear();
  state.mosaicWallSelectedAlbums.clear();
  return launchPhotoWallPlayback(playback);
}

async function startMasonryWallPlayback(mode, albumIds = null) {
  if (!ensureActiveLibraryFeature()) return false;
  const requestSeq = ++photoWallPlaybackOpenSeq;
  const viewSeq = navSelectionSeq;
  const albums = albumIds
    ? state.masonryWallAlbums.filter((album) => albumIds.includes(album.id))
    : state.masonryWallAlbums.slice();
  if (!albums.length) {
    toast("纵向画廊里还没有可播放的相簿");
    return false;
  }
  const query = albumIds
    ? `?albums=${albums.map((album) => album.id).join(",")}`
    : "";
  let photos = [];
  try {
    const result = await api(`/api/masonry-wall/photos${query}`);
    if (requestSeq !== photoWallPlaybackOpenSeq || viewSeq !== navSelectionSeq)
      return false;
    photos = Array.isArray(result.items) ? result.items : [];
  } catch (err) {
    if (requestSeq !== photoWallPlaybackOpenSeq) return false;
    alert(err.message);
    return false;
  }
  if (!photos.length) {
    toast("纵向画廊里还没有可播放的照片");
    return false;
  }
  const playback = {
    wallKind: "masonry",
    mode: "photos",
    albums,
    photos,
    basePhotos: photos,
    seed: randomPhotoWallSeed(),
    currentAlbumId: null,
  };
  state.photoWallAlbumId = null;
  state.masonryWallAlbumId = null;
  state.mosaicWallAlbumId = null;
  state.photoWallSelectMode = null;
  state.photoWallSelectedAlbums.clear();
  state.masonryWallSelectMode = null;
  state.masonryWallSelectedAlbums.clear();
  state.filmrollWallSelectMode = null;
  state.filmrollWallSelectedAlbums.clear();
  state.mosaicWallSelectMode = null;
  state.mosaicWallSelectedAlbums.clear();
  photoWallAlbumConfirmBusy = false;
  syncPhotoWallAlbumSelectionUi();
  return launchPhotoWallPlayback(playback);
}

async function startFilmrollWallPlayback(mode, albumIds = null) {
  if (!ensureActiveLibraryFeature()) return false;
  const requestSeq = ++photoWallPlaybackOpenSeq;
  const viewSeq = navSelectionSeq;
  const albums = albumIds
    ? state.filmrollWallAlbums.filter((album) => albumIds.includes(album.id))
    : state.filmrollWallAlbums.slice();
  if (!albums.length) {
    toast("横向胶卷里还没有可播放的相簿");
    return false;
  }
  const query = albumIds
    ? `?albums=${albums.map((album) => album.id).join(",")}`
    : "";
  let photos = [];
  try {
    const result = await api(`/api/filmroll-wall/photos${query}`);
    if (requestSeq !== photoWallPlaybackOpenSeq || viewSeq !== navSelectionSeq)
      return false;
    photos = Array.isArray(result.items)
      ? result.items.filter((item) => item.kind === "photo")
      : [];
  } catch (err) {
    if (requestSeq !== photoWallPlaybackOpenSeq) return false;
    alert(err.message);
    return false;
  }
  const playback = {
    wallKind: "filmroll",
    mode: "photos",
    albums,
    photos,
    basePhotos: photos,
    seed: randomPhotoWallSeed(),
    currentAlbumId: null,
  };
  state.photoWallAlbumId = null;
  state.masonryWallAlbumId = null;
  state.filmrollWallAlbumId = null;
  state.mosaicWallAlbumId = null;
  state.photoWallSelectMode = null;
  state.masonryWallSelectMode = null;
  state.filmrollWallSelectMode = null;
  state.mosaicWallSelectMode = null;
  state.photoWallSelectedAlbums.clear();
  state.masonryWallSelectedAlbums.clear();
  state.filmrollWallSelectedAlbums.clear();
  state.mosaicWallSelectedAlbums.clear();
  photoWallAlbumConfirmBusy = false;
  syncPhotoWallAlbumSelectionUi();
  return launchPhotoWallPlayback(playback);
}

async function startMosaicWallPlayback(mode, albumIds = null) {
  if (!ensureActiveLibraryFeature()) return false;
  const requestSeq = ++photoWallPlaybackOpenSeq;
  const viewSeq = navSelectionSeq;
  const albums = albumIds
    ? state.mosaicWallAlbums.filter((album) => albumIds.includes(album.id))
    : state.mosaicWallAlbums.slice();
  if (!albums.length) {
    toast("嵌合拼图里还没有可播放的相簿");
    return false;
  }
  let photos = [];
  try {
    const result = await loadMosaicWallData(
      mode === "photos-some" ? albums.map((album) => album.id) : null,
    );
    if (requestSeq !== photoWallPlaybackOpenSeq || viewSeq !== navSelectionSeq)
      return false;
    photos = Array.isArray(result.items)
      ? result.items.filter((item) => item.kind === "photo")
      : [];
  } catch (err) {
    if (requestSeq !== photoWallPlaybackOpenSeq) return false;
    alert(err.message);
    return false;
  }
  if (!photos.length) {
    toast("嵌合拼图里还没有可播放的照片");
    return false;
  }
  const playback = {
    wallKind: "mosaic",
    mode: "photos",
    albums,
    photos,
    basePhotos: photos,
    seed: mosaicWallSeedFor(
      mode === "photos-some" ? albums.map((album) => album.id) : null,
    ),
    currentAlbumId: null,
  };
  state.photoWallAlbumId = null;
  state.masonryWallAlbumId = null;
  state.filmrollWallAlbumId = null;
  state.mosaicWallAlbumId = null;
  state.photoWallSelectMode = null;
  state.masonryWallSelectMode = null;
  state.filmrollWallSelectMode = null;
  state.mosaicWallSelectMode = null;
  state.photoWallSelectedAlbums.clear();
  state.masonryWallSelectedAlbums.clear();
  state.filmrollWallSelectedAlbums.clear();
  state.mosaicWallSelectedAlbums.clear();
  photoWallAlbumConfirmBusy = false;
  syncPhotoWallAlbumSelectionUi();
  return launchPhotoWallPlayback(playback);
}

async function openPhotoWallPlaybackAlbum(albumId) {
  const playback = state.photoWallPlayback;
  if (!playback || !playback.albums.some((album) => album.id === albumId))
    return;
  if (!ensureActiveLibraryFeature()) return;
  const sequence = ++photoWallPlaybackOpenSeq;
  const viewSeq = navSelectionSeq;
  try {
    const data =
      playback.wallKind === "masonry"
        ? await api(`/api/masonry-wall/photos?albums=${Number(albumId)}`)
        : playback.wallKind === "filmroll"
          ? await api(`/api/filmroll-wall/photos?albums=${Number(albumId)}`)
          : playback.wallKind === "mosaic"
            ? await loadMosaicWallData([Number(albumId)])
            : await api(`/api/albums/${Number(albumId)}/items?limit=100000`);
    if (
      sequence !== photoWallPlaybackOpenSeq ||
      viewSeq !== navSelectionSeq ||
      state.photoWallPlayback !== playback
    ) {
      return;
    }
    const photos = (Array.isArray(data.items) ? data.items : []).filter(
      (item) => item.kind === "photo",
    );
    if (!photos.length) {
      toast("这个相簿里还没有可显示的照片");
      return;
    }
    if (playback.mode === "photos" && !playback.currentAlbumId) {
      playback.basePhotos = playback.photos;
    }
    playback.currentAlbumId = Number(albumId);
    playback.photos = photos;
    postPhotoWallData();
  } catch (err) {
    if (
      sequence !== photoWallPlaybackOpenSeq ||
      viewSeq !== navSelectionSeq ||
      state.photoWallPlayback !== playback
    ) {
      return;
    }
    alert(err.message);
  }
}

function backPhotoWallLevel() {
  const playback = state.photoWallPlayback;
  if (playback?.currentAlbumId) {
    photoWallPlaybackOpenSeq += 1;
    playback.currentAlbumId = null;
    playback.photos =
      playback.mode === "photos" ? playback.basePhotos || [] : [];
    postPhotoWallData();
    return;
  }
  setPhotoWall(false);
}

function renderFavoritesView() {
  if (!state.items.length) return renderEmpty("收藏里还没有照片或视频");
  return progressivePhotoGridHTML(
    state.items,
    `photo-grid${isOriginalRatio() ? " original" : ""}`,
  );
}

function renderEmpty(text, modifier = "") {
  const localizedText = esc(uiText(text));
  const filtered = state.filterKind!=="all" || state.typeKind!=="all" ||
    state.deviceKind!=="all" || state.locationFilter!=="all" || state.extensionFilter!=null;
  const action=filtered && text.startsWith("没有") ? "clear" :
    text==="图库里还没有照片或视频" ? "import" : "";
  const label=action==="clear"?tr("清除筛选","Clear filters"):tr("导入图库","Import library");
  const content = `
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <rect x="5" y="5" width="22" height="22" rx="4" fill="none" stroke="currentColor" stroke-width="2"/>
      <path d="M5.5 22 12 16.4l5 4.6 4-3.4 5.5 4.9" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linejoin="round"/>
    </svg><p>${localizedText}</p>${action?`<button data-empty-action="${action}">${label}</button>`:""}`;
  return `<div class="empty-state${modifier ? ` ${modifier}` : ""}">${content}</div>`;
}

/* 空相簿先引导「添加项目」；纯文件夹则直接给「创建相簿」，
   不用再先进编辑模式。 */
function renderEmptyAlbum(album) {
  const isFolder = album.kind === "folder" || album.childCount > 0;
  const text = uiText(isFolder ? "这个文件夹还是空的" : "这个相簿还是空的");
  const action = isFolder
    ? `<button class="primary-btn" id="emptyCreateAlbum" data-create-album="${album.id}">创建相簿</button>`
    : `<button class="primary-btn" id="emptyAddItems" data-add-items="${album.id}">添加项目</button>`;
  return `<div class="empty-state empty-album">
    <div class="empty-album-copy">
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <rect x="5" y="5" width="22" height="22" rx="4" fill="none" stroke="currentColor" stroke-width="2"/>
        <path d="M5.5 22 12 16.4l5 4.6 4-3.4 5.5 4.9" fill="none" stroke="currentColor" stroke-width="2"
              stroke-linejoin="round"/>
      </svg>
      <p>${text}</p>
    </div>
    ${action}
  </div>`;
}

function trashAlbumCardHTML(album) {
  const noun = album.kind === "folder" ? "文件夹" : "相簿";
  const selected = state.selectedTrashAlbums.has(album.id);
  const coverCount = Math.min(4, Math.max(0, Number(album.coverCount) || 0));
  const coverVersion = encodeURIComponent(album.deletedAt || 0);
  const icon = album.kind === "folder" ? ICON_EMPTY_FOLDER : ICON_EMPTY_ALBUM;
  const coverTiles = Array.from(
    { length: coverCount },
    (_, index) =>
      `<i><img src="/api/trash-album-cover/${album.id}/${index}?size=400&v=${coverVersion}"
      alt="" loading="lazy" draggable="false"></i>`,
  ).join("");
  const cover = coverCount
    ? `<div class="cover trash-album-cover m${coverCount}">
        ${coverTiles}
        <span class="trash-album-kind">${noun}</span>
        ${tileCheckHTML()}
      </div>`
    : `<div class="cover empty trash-album-cover">
        ${icon}
        <span class="trash-album-kind">${noun}</span>
        ${tileCheckHTML()}
      </div>`;
  return `<div class="album-card trash-album-card${selected ? " is-selected" : ""}"
    data-trash-album="${album.id}" role="${state.select ? "button" : "group"}"
    tabindex="${state.select ? 0 : -1}"${state.select ? ` aria-pressed="${selected}"` : ""}
    aria-label="${esc(`${noun}，${album.name}`)}">
    <div class="cover-frame${coverCount >= 4 ? " has-quad" : ""}">
      ${cover}
    </div>
    <div class="card-meta">
      <div class="card-title">${esc(album.name)}</div>
      <div class="card-count">${album.itemCount || 0}</div>
    </div>
  </div>`;
}

/* 「最近删除」：先列整个相簿，再铺照片 / 视频；空的时候给一句提示 */
function renderTrashView() {
  if (!state.items.length && !state.trashAlbums.length)
    return renderEmpty("删除的项目会显示在这里", "empty-trash");
  let html = "";
  if (state.trashAlbums.length) {
    html +=
      `<div class="album-grid trash-album-grid">` +
      `${state.trashAlbums.map(trashAlbumCardHTML).join("")}</div>`;
  }
  if (state.items.length) {
    html += progressivePhotoGridHTML(
      state.items,
      `photo-grid${state.trashAlbums.length ? " with-gap" : ""}${isOriginalRatio() ? " original" : ""}`,
    );
  }
  return html;
}

/* Rose Orbit 直接复用数学曲线画廊的参数和渲染节奏：轨迹与粒子在同一组中，
   组逆时针旋转，粒子沿组内路径顺时针推进。 */
const ROSE_ORBIT_CONFIG = Object.freeze({
  orbitRadius: 7,
  detailAmplitude: 2.7,
  petalCount: 7,
  curveScale: 3.9,
  particleCount: 96,
  trailSpan: 0.9,
  durationMs: 5200,
  rotationDurationMs: 28000,
  pulseDurationMs: 4600,
  strokeWidth: 5.2,
});
const ROSE_ORBIT_TIME_ORIGIN = performance.now();
const ROSE_ORBIT_PHASE_OFFSET = 0.38;
const ROSE_ORBIT_SVG_NS = "http://www.w3.org/2000/svg";
const roseCurveLoaderInstances = new Set();
const roseCurveLoaderMotion = window.matchMedia(
  "(prefers-reduced-motion: reduce)",
);
let roseCurveLoaderFrame = 0;

function normalizeRoseOrbitProgress(progress) {
  return ((progress % 1) + 1) % 1;
}

function roseOrbitPoint(progress, detailScale) {
  const t = progress * Math.PI * 2;
  const k = ROSE_ORBIT_CONFIG.petalCount;
  const radius =
    ROSE_ORBIT_CONFIG.orbitRadius -
    ROSE_ORBIT_CONFIG.detailAmplitude * detailScale * Math.cos(k * t);
  return {
    x: 50 + Math.cos(t) * radius * ROSE_ORBIT_CONFIG.curveScale,
    y: 50 + Math.sin(t) * radius * ROSE_ORBIT_CONFIG.curveScale,
  };
}

function roseOrbitPath(detailScale, steps = 480) {
  return Array.from({ length: steps + 1 }, (_, index) => {
    const point = roseOrbitPoint(index / steps, detailScale);
    return `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
  }).join(" ");
}

function roseOrbitDetailScale(time) {
  const pulseProgress =
    (time % ROSE_ORBIT_CONFIG.pulseDurationMs) /
    ROSE_ORBIT_CONFIG.pulseDurationMs;
  const pulseAngle = pulseProgress * Math.PI * 2;
  return 0.52 + ((Math.sin(pulseAngle + 0.55) + 1) / 2) * 0.48;
}

function roseOrbitRotation(time) {
  return (
    -(
      (time % ROSE_ORBIT_CONFIG.rotationDurationMs) /
      ROSE_ORBIT_CONFIG.rotationDurationMs
    ) * 360
  );
}

function roseOrbitParticle(index, progress, detailScale) {
  const tailOffset = index / (ROSE_ORBIT_CONFIG.particleCount - 1);
  const point = roseOrbitPoint(
    normalizeRoseOrbitProgress(
      progress - tailOffset * ROSE_ORBIT_CONFIG.trailSpan,
    ),
    detailScale,
  );
  const fade = Math.pow(1 - tailOffset, 0.56);
  return {
    x: point.x,
    y: point.y,
    radius: 0.9 + fade * 2.7,
    opacity: 0.04 + fade * 0.96,
  };
}

function renderRoseCurveLoader(instance, now) {
  const time = now - instance.startedAt;
  const progress =
    ((time + instance.phaseOffset * ROSE_ORBIT_CONFIG.durationMs) %
      ROSE_ORBIT_CONFIG.durationMs) /
    ROSE_ORBIT_CONFIG.durationMs;
  const detailScale = roseOrbitDetailScale(time);
  const rotation = roseOrbitRotation(time);
  if (instance.orbit) {
    const pulse = (detailScale - 0.52) / 0.48;
    const angle = -360 * ((time % 42000) / 42000);
    instance.orbit.style.transform = `rotate(${angle}deg) scale(${0.94 + pulse * 0.06})`;
    instance.orbit.style.opacity = String(0.76 + pulse * 0.24);
  }

  instance.group.setAttribute(
    "transform",
    `rotate(${rotation.toFixed(3)} 50 50)`,
  );
  instance.path.setAttribute("d", roseOrbitPath(detailScale));
  instance.particles.forEach((node, index) => {
    const particle = roseOrbitParticle(index, progress, detailScale);
    node.setAttribute("cx", particle.x.toFixed(2));
    node.setAttribute("cy", particle.y.toFixed(2));
    node.setAttribute("r", particle.radius.toFixed(2));
    node.setAttribute("opacity", particle.opacity.toFixed(3));
  });
}

function tickRoseCurveLoaders(now) {
  roseCurveLoaderFrame = 0;
  for (const instance of roseCurveLoaderInstances) {
    if (!instance.svg.isConnected) {
      instance.svg.removeAttribute("data-curve-loader-ready");
      roseCurveLoaderInstances.delete(instance);
      continue;
    }
    renderRoseCurveLoader(instance, now);
  }
  if (roseCurveLoaderInstances.size && !roseCurveLoaderMotion.matches) {
    roseCurveLoaderFrame = requestAnimationFrame(tickRoseCurveLoaders);
  }
}

function hydrateRoseCurveLoaders() {
  for (const svg of document.querySelectorAll(
    'svg[data-curve-loader="rose"]:not([data-curve-loader-ready])',
  )) {
    const group = svg.querySelector(".fotora-curve-loader__group");
    const path = group?.querySelector(".fotora-curve-loader__track");
    if (!group || !path) continue;
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", String(ROSE_ORBIT_CONFIG.strokeWidth));
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    path.setAttribute("opacity", "0.1");
    const particles = Array.from(
      { length: ROSE_ORBIT_CONFIG.particleCount },
      () => {
        const circle = document.createElementNS(ROSE_ORBIT_SVG_NS, "circle");
        circle.setAttribute("fill", "currentColor");
        group.appendChild(circle);
        return circle;
      },
    );
    const instance = {
      svg,
      group,
      path,
      particles,
      startedAt: ROSE_ORBIT_TIME_ORIGIN,
      orbit: svg.closest("#welcomePick")?.querySelector(".welcome-orbit"),
      phaseOffset: ROSE_ORBIT_PHASE_OFFSET,
    };
    svg.dataset.curveLoaderReady = "true";
    roseCurveLoaderInstances.add(instance);
    renderRoseCurveLoader(instance, performance.now());
  }
  if (roseCurveLoaderInstances.size && !roseCurveLoaderFrame) {
    if (roseCurveLoaderMotion.matches) {
      const staticNow = performance.now() + ROSE_ORBIT_CONFIG.durationMs * 0.38;
      for (const instance of roseCurveLoaderInstances) {
        renderRoseCurveLoader(instance, staticNow);
      }
    } else {
      roseCurveLoaderFrame = requestAnimationFrame(tickRoseCurveLoaders);
    }
  }
}

roseCurveLoaderMotion.addEventListener("change", () => {
  cancelAnimationFrame(roseCurveLoaderFrame);
  roseCurveLoaderFrame = 0;
  if (roseCurveLoaderMotion.matches) {
    const staticNow = performance.now() + ROSE_ORBIT_CONFIG.durationMs * 0.38;
    for (const instance of roseCurveLoaderInstances) {
      renderRoseCurveLoader(instance, staticNow);
    }
  } else if (roseCurveLoaderInstances.size) {
    roseCurveLoaderFrame = requestAnimationFrame(tickRoseCurveLoaders);
  }
});

const SPIRAL_SEARCH_CONFIG = Object.freeze({
  particleCount: 86,
  trailSpan: 0.28,
  durationMs: 6500,
  pulseDurationMs: 5800,
  strokeWidth: 4.3,
  searchTurns: 4,
  searchBaseRadius: 8,
  searchRadiusAmp: 8.5,
  searchPulse: 2.4,
  searchScale: 1,
});
const SPIRAL_SEARCH_TIME_ORIGIN = performance.now();
const spiralCurveLoaderInstances = new Set();
let spiralCurveLoaderFrame = 0;

function spiralSearchPoint(progress, detailScale) {
  const t = progress * Math.PI * 2;
  const angle = t * SPIRAL_SEARCH_CONFIG.searchTurns;
  const radius =
    SPIRAL_SEARCH_CONFIG.searchBaseRadius +
    (1 - Math.cos(t)) *
      (SPIRAL_SEARCH_CONFIG.searchRadiusAmp +
        detailScale * SPIRAL_SEARCH_CONFIG.searchPulse);
  return {
    x: 50 + Math.cos(angle) * radius * SPIRAL_SEARCH_CONFIG.searchScale,
    y: 50 + Math.sin(angle) * radius * SPIRAL_SEARCH_CONFIG.searchScale,
  };
}

function spiralSearchPath(detailScale, steps = 480) {
  return Array.from({ length: steps + 1 }, (_, index) => {
    const point = spiralSearchPoint(index / steps, detailScale);
    return `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
  }).join(" ");
}

function spiralSearchDetailScale(time) {
  const pulseProgress =
    (time % SPIRAL_SEARCH_CONFIG.pulseDurationMs) /
    SPIRAL_SEARCH_CONFIG.pulseDurationMs;
  const pulseAngle = pulseProgress * Math.PI * 2;
  return 0.52 + ((Math.sin(pulseAngle + 0.55) + 1) / 2) * 0.48;
}

function spiralSearchParticle(index, progress, detailScale) {
  const tailOffset = index / (SPIRAL_SEARCH_CONFIG.particleCount - 1);
  const point = spiralSearchPoint(
    normalizeRoseOrbitProgress(
      progress - tailOffset * SPIRAL_SEARCH_CONFIG.trailSpan,
    ),
    detailScale,
  );
  const fade = Math.pow(1 - tailOffset, 0.56);
  return {
    x: point.x,
    y: point.y,
    radius: 0.9 + fade * 2.7,
    opacity: 0.04 + fade * 0.96,
  };
}

function renderSpiralCurveLoader(instance, now) {
  const time = now - SPIRAL_SEARCH_TIME_ORIGIN;
  const progress =
    (time % SPIRAL_SEARCH_CONFIG.durationMs) / SPIRAL_SEARCH_CONFIG.durationMs;
  const detailScale = spiralSearchDetailScale(time);
  instance.path.setAttribute("d", spiralSearchPath(detailScale));
  instance.particles.forEach((node, index) => {
    const particle = spiralSearchParticle(index, progress, detailScale);
    node.setAttribute("cx", particle.x.toFixed(2));
    node.setAttribute("cy", particle.y.toFixed(2));
    node.setAttribute("r", particle.radius.toFixed(2));
    node.setAttribute("opacity", particle.opacity.toFixed(3));
  });
}

function tickSpiralCurveLoaders(now) {
  spiralCurveLoaderFrame = 0;
  for (const instance of spiralCurveLoaderInstances) {
    if (!instance.svg.isConnected) {
      instance.svg.removeAttribute("data-curve-loader-ready");
      spiralCurveLoaderInstances.delete(instance);
      continue;
    }
    renderSpiralCurveLoader(instance, now);
  }
  if (spiralCurveLoaderInstances.size && !roseCurveLoaderMotion.matches) {
    spiralCurveLoaderFrame = requestAnimationFrame(tickSpiralCurveLoaders);
  }
}

function hydrateSpiralCurveLoaders() {
  for (const svg of document.querySelectorAll(
    'svg[data-curve-loader="spiral"]:not([data-curve-loader-ready])',
  )) {
    const group = svg.querySelector(".fotora-curve-loader__group");
    if (!group) continue;
    const path = document.createElementNS(ROSE_ORBIT_SVG_NS, "path");
    path.setAttribute("class", "fotora-curve-loader__track");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", String(SPIRAL_SEARCH_CONFIG.strokeWidth));
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    path.setAttribute("opacity", "0");
    group.prepend(path);
    const particles = Array.from(
      { length: SPIRAL_SEARCH_CONFIG.particleCount },
      () => {
        const circle = document.createElementNS(ROSE_ORBIT_SVG_NS, "circle");
        circle.setAttribute("fill", "currentColor");
        group.appendChild(circle);
        return circle;
      },
    );
    const instance = { svg, path, particles };
    svg.dataset.curveLoaderReady = "true";
    spiralCurveLoaderInstances.add(instance);
    renderSpiralCurveLoader(instance, performance.now());
  }
  if (
    spiralCurveLoaderInstances.size &&
    !spiralCurveLoaderFrame &&
    !roseCurveLoaderMotion.matches
  ) {
    spiralCurveLoaderFrame = requestAnimationFrame(tickSpiralCurveLoaders);
  }
}

roseCurveLoaderMotion.addEventListener("change", () => {
  cancelAnimationFrame(spiralCurveLoaderFrame);
  spiralCurveLoaderFrame = 0;
  if (!roseCurveLoaderMotion.matches && spiralCurveLoaderInstances.size) {
    spiralCurveLoaderFrame = requestAnimationFrame(tickSpiralCurveLoaders);
  }
});

const CIRCLE_LOADER_CONFIG = Object.freeze({
  particleCount: 56,
  trailSpan: 0.36,
  durationMs: 1000,
  strokeWidth: 5.5,
  radius: 30,
});
const circleCurveLoaderInstances = new Set();
let circleCurveLoaderFrame = 0;

function circleCurveLoaderParticle(index, progress) {
  const tailOffset = index / (CIRCLE_LOADER_CONFIG.particleCount - 1);
  const pointProgress = normalizeRoseOrbitProgress(
    progress - tailOffset * CIRCLE_LOADER_CONFIG.trailSpan,
  );
  const angle = pointProgress * Math.PI * 2 - Math.PI / 2;
  const fade = Math.pow(1 - tailOffset, 0.56);
  return {
    x: 50 + Math.cos(angle) * CIRCLE_LOADER_CONFIG.radius,
    y: 50 + Math.sin(angle) * CIRCLE_LOADER_CONFIG.radius,
    radius: 0.9 + fade * 2.7,
    opacity: 0.04 + fade * 0.96,
  };
}

function renderCircleCurveLoader(instance, now) {
  const time = Math.max(0, now - instance.startedAt);
  const progress =
    (time % CIRCLE_LOADER_CONFIG.durationMs) / CIRCLE_LOADER_CONFIG.durationMs;
  instance.particles.forEach((node, index) => {
    const particle = circleCurveLoaderParticle(index, progress);
    node.setAttribute("cx", particle.x.toFixed(2));
    node.setAttribute("cy", particle.y.toFixed(2));
    node.setAttribute("r", particle.radius.toFixed(2));
    node.setAttribute("opacity", particle.opacity.toFixed(3));
  });
}

function circleCurveLoaderIsVisible(svg) {
  if (!svg?.isConnected) return false;
  if (
    svg.closest(
      "[hidden], .locations-map-loading.is-hidden, .album-map-loading.is-hidden",
    )
  ) {
    return false;
  }
  return svg.getClientRects().length > 0;
}

function tickCircleCurveLoaders(now) {
  circleCurveLoaderFrame = 0;
  let hasVisibleLoader = false;
  for (const instance of circleCurveLoaderInstances) {
    if (!instance.svg.isConnected) {
      instance.svg.removeAttribute("data-curve-loader-ready");
      circleCurveLoaderInstances.delete(instance);
      continue;
    }
    if (!circleCurveLoaderIsVisible(instance.svg)) continue;
    hasVisibleLoader = true;
    renderCircleCurveLoader(instance, now);
  }
  if (hasVisibleLoader && !roseCurveLoaderMotion.matches) {
    circleCurveLoaderFrame = requestAnimationFrame(tickCircleCurveLoaders);
  }
}

function hydrateCircleCurveLoaders() {
  for (const svg of document.querySelectorAll(
    'svg[data-curve-loader="circle"]:not([data-curve-loader-ready])',
  )) {
    const group = svg.querySelector(".fotora-curve-loader__group");
    if (!group) continue;
    const path = document.createElementNS(ROSE_ORBIT_SVG_NS, "path");
    path.setAttribute("class", "fotora-curve-loader__track");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", String(CIRCLE_LOADER_CONFIG.strokeWidth));
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute(
      "d",
      `M 50 ${50 - CIRCLE_LOADER_CONFIG.radius} A ${CIRCLE_LOADER_CONFIG.radius} ${CIRCLE_LOADER_CONFIG.radius} 0 0 1 50 ${50 + CIRCLE_LOADER_CONFIG.radius} A ${CIRCLE_LOADER_CONFIG.radius} ${CIRCLE_LOADER_CONFIG.radius} 0 0 1 50 ${50 - CIRCLE_LOADER_CONFIG.radius}`,
    );
    path.setAttribute("opacity", "0");
    group.prepend(path);
    const particles = Array.from(
      { length: CIRCLE_LOADER_CONFIG.particleCount },
      () => {
        const circle = document.createElementNS(ROSE_ORBIT_SVG_NS, "circle");
        circle.setAttribute("fill", "currentColor");
        group.appendChild(circle);
        return circle;
      },
    );
    const instance = {
      svg,
      group,
      path,
      particles,
      startedAt: performance.now(),
    };
    svg.dataset.curveLoaderReady = "true";
    circleCurveLoaderInstances.add(instance);
    renderCircleCurveLoader(instance, instance.startedAt);
  }
  if (
    !circleCurveLoaderFrame &&
    !roseCurveLoaderMotion.matches &&
    [...circleCurveLoaderInstances].some((instance) =>
      circleCurveLoaderIsVisible(instance.svg),
    )
  ) {
    circleCurveLoaderFrame = requestAnimationFrame(tickCircleCurveLoaders);
  }
}

function restartCircleCurveLoader(root) {
  if (!root) return;
  const now = performance.now();
  let restarted = false;
  for (const instance of circleCurveLoaderInstances) {
    if (!root.contains(instance.svg)) continue;
    instance.startedAt = now;
    renderCircleCurveLoader(instance, now);
    restarted = true;
  }
  if (restarted && !circleCurveLoaderFrame && !roseCurveLoaderMotion.matches) {
    circleCurveLoaderFrame = requestAnimationFrame(tickCircleCurveLoaders);
  }
}

roseCurveLoaderMotion.addEventListener("change", () => {
  cancelAnimationFrame(circleCurveLoaderFrame);
  circleCurveLoaderFrame = 0;
  if (!roseCurveLoaderMotion.matches && circleCurveLoaderInstances.size) {
    circleCurveLoaderFrame = requestAnimationFrame(tickCircleCurveLoaders);
  }
});

const LEMNISCATE_LOADER_CONFIG = Object.freeze({
  particleCount: 70,
  trailSpan: 0.4,
  durationMs: 1000,
  pulseDurationMs: 5000,
  strokeWidth: 4.8,
  curveScale: 20,
  pulseAmplitude: 7,
});
const lemniscateCurveLoaderInstances = new Set();
let lemniscateCurveLoaderFrame = 0;

function lemniscateLoaderPoint(progress, detailScale) {
  const t = progress * Math.PI * 2;
  const scale =
    LEMNISCATE_LOADER_CONFIG.curveScale +
    detailScale * LEMNISCATE_LOADER_CONFIG.pulseAmplitude;
  const denominator = 1 + Math.sin(t) ** 2;
  return {
    x: 50 + (scale * Math.cos(t)) / denominator,
    y: 50 + (scale * Math.sin(t) * Math.cos(t)) / denominator,
  };
}

function lemniscateLoaderPath(detailScale, steps = 320) {
  return Array.from({ length: steps + 1 }, (_, index) => {
    const point = lemniscateLoaderPoint(index / steps, detailScale);
    return `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`;
  }).join(" ");
}

function lemniscateLoaderDetailScale(time) {
  const pulseProgress =
    (time % LEMNISCATE_LOADER_CONFIG.pulseDurationMs) /
    LEMNISCATE_LOADER_CONFIG.pulseDurationMs;
  return 0.52 + ((Math.sin(pulseProgress * Math.PI * 2 + 0.55) + 1) / 2) * 0.48;
}

function lemniscateLoaderParticle(index, progress, detailScale) {
  const tailOffset = index / (LEMNISCATE_LOADER_CONFIG.particleCount - 1);
  const point = lemniscateLoaderPoint(
    normalizeRoseOrbitProgress(
      progress - tailOffset * LEMNISCATE_LOADER_CONFIG.trailSpan,
    ),
    detailScale,
  );
  const fade = Math.pow(1 - tailOffset, 0.56);
  return {
    x: point.x,
    y: point.y,
    radius: 0.9 + fade * 2.7,
    opacity: 0.04 + fade * 0.96,
  };
}

function renderLemniscateCurveLoader(instance, now) {
  const time = Math.max(0, now - instance.startedAt);
  const progress =
    (time % LEMNISCATE_LOADER_CONFIG.durationMs) /
    LEMNISCATE_LOADER_CONFIG.durationMs;
  const detailScale = lemniscateLoaderDetailScale(time);
  instance.path.setAttribute("d", lemniscateLoaderPath(detailScale));
  instance.particles.forEach((node, index) => {
    const particle = lemniscateLoaderParticle(index, progress, detailScale);
    node.setAttribute("cx", particle.x.toFixed(2));
    node.setAttribute("cy", particle.y.toFixed(2));
    node.setAttribute("r", particle.radius.toFixed(2));
    node.setAttribute("opacity", particle.opacity.toFixed(3));
  });
}

function lemniscateCurveLoaderIsVisible(svg) {
  if (!svg?.isConnected) return false;
  if (svg.closest("[hidden], .photo-wall-loading-layer:not(.is-visible)")) {
    return false;
  }
  return svg.getClientRects().length > 0;
}

function tickLemniscateCurveLoaders(now) {
  lemniscateCurveLoaderFrame = 0;
  let hasVisibleLoader = false;
  for (const instance of lemniscateCurveLoaderInstances) {
    if (!instance.svg.isConnected) {
      instance.svg.removeAttribute("data-curve-loader-ready");
      lemniscateCurveLoaderInstances.delete(instance);
      continue;
    }
    if (!lemniscateCurveLoaderIsVisible(instance.svg)) continue;
    hasVisibleLoader = true;
    renderLemniscateCurveLoader(instance, now);
  }
  if (hasVisibleLoader && !roseCurveLoaderMotion.matches) {
    lemniscateCurveLoaderFrame = requestAnimationFrame(
      tickLemniscateCurveLoaders,
    );
  }
}

function hydrateLemniscateCurveLoaders() {
  for (const svg of document.querySelectorAll(
    'svg[data-curve-loader="lemniscate"]:not([data-curve-loader-ready])',
  )) {
    const group = svg.querySelector(".fotora-curve-loader__group");
    if (!group) continue;
    const path = document.createElementNS(ROSE_ORBIT_SVG_NS, "path");
    path.setAttribute("class", "fotora-curve-loader__track");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute(
      "stroke-width",
      String(LEMNISCATE_LOADER_CONFIG.strokeWidth),
    );
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    path.setAttribute("opacity", "0");
    group.prepend(path);
    const particles = Array.from(
      { length: LEMNISCATE_LOADER_CONFIG.particleCount },
      () => {
        const circle = document.createElementNS(ROSE_ORBIT_SVG_NS, "circle");
        circle.setAttribute("fill", "currentColor");
        group.appendChild(circle);
        return circle;
      },
    );
    const instance = {
      svg,
      group,
      path,
      particles,
      startedAt: performance.now(),
    };
    svg.dataset.curveLoaderReady = "true";
    lemniscateCurveLoaderInstances.add(instance);
    renderLemniscateCurveLoader(instance, instance.startedAt);
  }
}

function restartLemniscateCurveLoader(root) {
  if (!root) return;
  const now = performance.now();
  let restarted = false;
  for (const instance of lemniscateCurveLoaderInstances) {
    if (!root.contains(instance.svg)) continue;
    instance.startedAt = now;
    renderLemniscateCurveLoader(instance, now);
    restarted = true;
  }
  if (
    restarted &&
    !lemniscateCurveLoaderFrame &&
    !roseCurveLoaderMotion.matches
  ) {
    lemniscateCurveLoaderFrame = requestAnimationFrame(
      tickLemniscateCurveLoaders,
    );
  }
}

function disposeLemniscateCurveLoaders(root) {
  if (!root) return;
  let disposed = false;
  for (const instance of [...lemniscateCurveLoaderInstances]) {
    if (!root.contains(instance.svg)) continue;
    lemniscateCurveLoaderInstances.delete(instance);
    instance.svg.removeAttribute("data-curve-loader-ready");
    instance.group.replaceChildren();
    disposed = true;
  }
  if (disposed && !lemniscateCurveLoaderInstances.size) {
    cancelAnimationFrame(lemniscateCurveLoaderFrame);
    lemniscateCurveLoaderFrame = 0;
  }
}

roseCurveLoaderMotion.addEventListener("change", () => {
  cancelAnimationFrame(lemniscateCurveLoaderFrame);
  lemniscateCurveLoaderFrame = 0;
  if (!roseCurveLoaderMotion.matches && lemniscateCurveLoaderInstances.size) {
    lemniscateCurveLoaderFrame = requestAnimationFrame(
      tickLemniscateCurveLoaders,
    );
  }
});

function hydrateCurveLoaders() {
  hydrateRoseCurveLoaders();
  hydrateSpiralCurveLoaders();
  hydrateCircleCurveLoaders();
  hydrateLemniscateCurveLoaders();
}

function curveLoaderMarkup(kind = "circle", extraClass = "") {
  const rose = kind === "rose";
  const circle = kind === "circle";
  const modifier = rose
    ? "fotora-curve-loader--rose"
    : circle
      ? "fotora-curve-loader--circle"
      : "fotora-curve-loader--spiral";
  if (rose) {
    return `<svg class="fotora-curve-loader ${modifier}${extraClass ? ` ${extraClass}` : ""}"
      viewBox="0 0 100 100" aria-hidden="true" focusable="false"
      data-curve-loader="rose">
      <g class="fotora-curve-loader__group">
        <path class="fotora-curve-loader__track"></path>
      </g>
    </svg>`;
  }
  if (circle) {
    return `<svg class="fotora-curve-loader ${modifier}${extraClass ? ` ${extraClass}` : ""}"
      viewBox="0 0 100 100" aria-hidden="true" focusable="false"
      data-curve-loader="circle">
      <g class="fotora-curve-loader__group"></g>
    </svg>`;
  }
  return `<svg class="fotora-curve-loader ${modifier}${extraClass ? ` ${extraClass}` : ""}"
    viewBox="0 0 100 100" aria-hidden="true" focusable="false"
    data-curve-loader="spiral">
    <g class="fotora-curve-loader__group">
      <use class="fotora-curve-loader__track" href="#fotora-spiral-search-path"></use>
      <use class="fotora-curve-loader__trail fotora-curve-loader__trail--glow" href="#fotora-spiral-search-path"></use>
      <use class="fotora-curve-loader__trail fotora-curve-loader__trail--tail" href="#fotora-spiral-search-path"></use>
      <use class="fotora-curve-loader__trail fotora-curve-loader__trail--body" href="#fotora-spiral-search-path"></use>
      <use class="fotora-curve-loader__trail fotora-curve-loader__trail--head" href="#fotora-spiral-search-path"></use>
    </g>
  </svg>`;
}

function renderWelcome() {
  const label = uiLanguageIsEnglish() ? "Click to import a folder" : "点击窗口任意位置以导入文件夹";
  const letters = Array.from(label);
  const step = 360 / (letters.length + 1);
  return `<div class="empty-state welcome">
    <button class="welcome-pick-icon" id="welcomePick" type="button"
      aria-label="选择文件夹">
      <svg class="welcome-orbit" viewBox="0 0 200 200" aria-hidden="true">
        ${letters.map((letter, i) =>
          `<text transform="rotate(${(i + 1) * step - 180} 100 100)" x="100" y="18" text-anchor="middle" dominant-baseline="central">${letter}</text>`
        ).join("")}
        <path d="M94 182h12 M100 176v12" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"/>
      </svg>
      ${curveLoaderMarkup("rose")}
    </button>
  </div>`;
}

/* 状态条文字换内容时先淡出再淡入，不整行硬切；减少动态时直接换字。 */
let statusLabelMotion = null;
function setStatusLabelText(label, nextText) {
  if (label.textContent === nextText) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    label.textContent = nextText;
    return;
  }
  statusLabelMotion?.cancel();
  const out = label.animate([{ opacity: 1 }, { opacity: 0 }], {
    duration: 80,
    easing: UI_EASE_OUT,
    fill: "forwards",
  });
  statusLabelMotion = out;
  out.finished
    .then(() => {
      if (statusLabelMotion !== out) return;
      label.textContent = nextText;
      const incoming = label.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 120,
        easing: UI_EASE_OUT,
        fill: "forwards",
      });
      statusLabelMotion = incoming;
      incoming.finished
        .then(() => {
          if (statusLabelMotion === incoming) {
            incoming.cancel();
            statusLabelMotion = null;
          }
        })
        .catch(() => {});
    })
    .catch(() => {});
}

function renderStatus() {
  const bar = $("#statusBar");
  /* 底栏一展开，右下角就被「取消」占了；导入开始 / 取消 / 完成都会走到这里，
     回到顶部弹簧跟着重新判定一次，不用等下一次滚动才收起。 */
  syncBackToTop();
  /* quietUntil 是「这段时间别出声」：删照片那条链路上（挪文件、重读相簿、
     还有随后被激起的那次自动刷新）都不摆底下那条「正在…」 */
  const visible = !!state.busy && Date.now() >= quietUntil;
  if (visible) bar.classList.toggle("export-status", !!state.exportTask);
  bar.inert = !visible;
  bar.setAttribute("aria-hidden", String(!visible));
  if (!visible) {
    const cancelButton = bar.querySelector(".status-task-cancel");
    if (cancelButton) cancelButton.hidden = true;
    bar.classList.add("is-collapsed");
    return;
  }
  let label = bar.querySelector(".status-label");
  let cancelButton = bar.querySelector(".status-task-cancel");
  const busyText = uiText(state.busy);
  if (!label || !cancelButton) {
    bar.innerHTML = `${curveLoaderMarkup("circle", "fotora-curve-loader--compact")}<span class="status-label">${esc(busyText)}</span><button class="status-task-cancel status-import-cancel" type="button" aria-label="取消" hidden>${esc(uiText("取消"))}</button>`;
    hydrateCircleCurveLoaders();
    label = bar.querySelector(".status-label");
    cancelButton = bar.querySelector(".status-task-cancel");
  } else if (label.textContent !== busyText) {
    /* 导出计数会连续变化；直接更新数字，避免每次淡出还没结束就被下一次覆盖。 */
    if (state.exportTask) label.textContent = busyText;
    else setStatusLabelText(label, busyText);
  }
  const importTask = state.rootImport;
  const exportTask = state.exportTask;
  const cancelableTask = importTask ? "import" : exportTask ? "export" : null;
  cancelButton.hidden = !cancelableTask;
  cancelButton.disabled = Boolean(
    cancelableTask === "import"
      ? importTask?.canceling
      : cancelableTask === "export"
        ? exportTask?.canceling
        : false,
  );
  cancelButton.setAttribute(
    "aria-label",
    uiText(
      cancelableTask === "import"
        ? "取消这次图库导入"
        : cancelableTask === "export"
          ? "取消这次项目导出"
          : "取消",
    ),
  );
  if (!bar.classList.contains("is-collapsed")) return;
  /* 先让折叠态完成一次布局，下一帧再展开高度，底栏才会真正推上来。 */
  bar.getBoundingClientRect();
  requestAnimationFrame(() => {
    if (!state.busy || Date.now() < quietUntil) return;
    bar.classList.remove("is-collapsed");
  });
}

$("#statusBar").addEventListener("click", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (!target.closest(".status-task-cancel")) return;
  if (state.rootImport) void cancelRootImport();
  else if (state.exportTask) void cancelActiveExport();
});

let quietUntil = 0;

function commitWallpaperCruiseChoice(index) {
  const count = WALLPAPER_CRUISE_OPTIONS.length;
  wallpaperCruiseChoiceIndex =
    ((Math.round(Number(index)) % count) + count) % count;
  const option = currentWallpaperCruiseOption();
  wallpaperCruiseSeconds = wallpaperCruiseSecondsForOption(option);
  try {
    localStorage.setItem(WALLPAPER_CRUISE_CHOICE_KEY, option.id);
    localStorage.setItem(
      WALLPAPER_CRUISE_INTERVAL_MINUTES_KEY,
      String(wallpaperCruiseIntervalMinutes),
    );
  } catch {}
}

function photoStyleOptionsHTML() {
  const items = [
    ["original", "原始比例"],
    ["square", "方形网格"],
    ["justified", "等高成行"],
    ["masonry", "等宽成列"],
  ];
  const active = currentPhotoStyle();
  return items
    .map(
      ([id, label]) => `
    <button class="menu-row menu-submenu-option menu-style-option${id === active ? " is-current" : ""}"
      data-photo-style="${id}" role="menuitemradio" aria-checked="${id === active}">
      <span class="menu-leading">${id === active ? ICON_CHECK : ""}</span>
      <span class="menu-label">${esc(label)}</span>
    </button>`,
    )
    .join("");
}

function renderMenu(kind = "photos") {
  finishNumberingBranchMotion();
  const menu = $("#popMenu");
  menu.classList.toggle("is-photo-wall-play", kind === "photoWallPlay");
  menu.classList.toggle("is-root-switch", kind === "rootSwitch");
  menu.classList.toggle("is-style", kind === "style");
  menu.classList.toggle(
    "is-album-options",
    kind === "album" || kind === "library",
  );
  menu.classList.toggle("is-selection", kind === "photos");
  if (kind === "photoWallPlay") {
    menu.classList.remove("is-filter-open");
    const albums = wallAlbumsForKind(wallPlayMenuKind);
    const disabled = albums.length === 0;
    const modeRows = [
      ["photos-all", "播放全部照片"],
      ["photos-some", "播放部分照片"],
    ];
    menu.innerHTML = modeRows
      .map(
        ([mode, label]) => `
      <button class="menu-row" data-photo-wall-mode="${mode}"
        ${disabled ? 'disabled aria-disabled="true"' : ""}>
        <span class="menu-label">${esc(label)}</span>
      </button>`,
      )
      .join("");
    return;
  }
  if (kind === "style") {
    menu.classList.remove("is-filter-open");
    menu.innerHTML = photoStyleOptionsHTML();
    return;
  }
  if (kind === "rootSwitch") {
    menu.classList.remove("is-filter-open");
    menu.innerHTML = rootSwitchOptionsHTML();
    return;
  }
  if (kind === "album" || kind === "library") {
    menu.classList.remove("is-filter-open");
    const optionsKind = kind;
    const canOpenPhotoWall = photoWallCandidates().length > 0;
    const activeAlbum = albumById(state.activeId);
    const activeAlbumHasChildren = activeAlbum
      ? kidsOf(activeAlbum.id).length > 0
      : true;
    const canOpenMasonryWall =
      (state.activeId === "library" ||
        (Boolean(activeAlbum) && !activeAlbumHasChildren)) &&
      photoWallCandidates(
        state.albumItemsRaw.length ? state.albumItemsRaw : state.items,
      ).length > 0;
    const canOpenFilmrollWall = canOpenMasonryWall;
    const canOpenMosaicWall = canOpenMasonryWall;
    const canOpenSlideshow = photoWallCandidates(state.items).length > 0;
    const unfiled = isUnfiledAlbum(activeAlbum);
    const visibleGroups = ALBUM_MENU_GROUPS.map((group) => ({
      ...group,
      items: group.items.filter(({ id }) => {
        if (!albumMenuEditMode && albumMenuHiddenItems.has(id)) return false;
        /* 时间分组接管了顺序：分组开着时不再摆出排序入口，
           否则会给人还能改顺序的错觉。自定义菜单时照常列出。 */
        if (
          id === "sort" &&
          !albumMenuEditMode &&
          timelineGroupingViewActive() &&
          state.libraryTimelineMode !== "all"
        ) {
          return false;
        }
        if (id === "slideshow") return canOpenSlideshow;
        if (id === "numbering" && !state.items.some(isNumberingCandidate)) {
          return false;
        }
        if (
          id === "rating" &&
          !state.items.some((item) => item.kind === "photo")
        ) {
          return false;
        }
        if (
          id === "mosaicWall" ||
          id === "masonryWall" ||
          id === "filmrollWall"
        ) {
          return (
            optionsKind === "library" ||
            (optionsKind === "album" &&
              Boolean(activeAlbum) &&
              !activeAlbumHasChildren)
          );
        }
        if (
          (optionsKind === "library" || unfiled) &&
          ["rename", "delete"].includes(id)
        )
          return false;
        return true;
      }),
    })).filter((group) => group.items.length);
    const items = visibleGroups.flatMap((group) =>
      group.items.map((item) => ({
        ...item,
        groupId: group.id,
      })),
    );
    let previousGroupId = null;
    menu.innerHTML = items
      .map((item) => {
        const { id, label, icon, groupId } = item;
        const viewTogglePressed =
          id === "filmstrip"
            ? state.filmstrip
            : id === "rating"
              ? state.ratingMode
              : null;
        const submenu = ALBUM_MENU_SUBMENUS[id] || null;
        const leading =
          viewTogglePressed === true
            ? `<span class="menu-leading menu-view-toggle-check" aria-hidden="true">${ICON_CHECK}</span>`
            : submenu && submenu !== "rename"
              ? `<span class="menu-leading menu-submenu-chevron" aria-hidden="true">${ICON_MENU_DISCLOSURE}</span>`
              : '<span class="menu-leading" aria-hidden="true"></span>';
        const danger = id === "delete" ? " menu-danger" : "";
        const wallDisabled =
          !albumMenuEditMode &&
          ((id === "photoWall" && !canOpenPhotoWall) ||
            (id === "mosaicWall" && !canOpenMosaicWall) ||
            (id === "masonryWall" && !canOpenMasonryWall) ||
            (id === "filmrollWall" && !canOpenFilmrollWall));
        const hiddenChoice =
          albumMenuEditMode && albumMenuHiddenDraft?.has(id) === true;
        const trailingIcon = MENU_ICONS[icon];
        const viewTogglePressedAttr =
          viewTogglePressed == null
            ? ""
            : ` aria-pressed="${viewTogglePressed}"`;
        const row = `<button class="menu-row${danger}${wallDisabled ? " is-disabled" : ""}${hiddenChoice ? " is-menu-hidden-choice" : ""}"
        data-menu="${esc(label)}"${id ? ` data-menu-id="${esc(id)}"` : ""}${viewTogglePressedAttr}${
          albumMenuEditMode && id
            ? ` data-menu-edit-choice="true" data-menu-hidden-choice="${hiddenChoice}"`
            : ""
        }${
          wallDisabled
            ? ` disabled aria-disabled="true" aria-description="${
                id === "masonryWall" ||
                id === "filmrollWall" ||
                id === "mosaicWall"
                  ? "这个相簿里还没有可显示的照片"
                  : "没有可用于照片墙的照片"
              }"`
            : ""
        }>${leading}<span class="menu-label">${esc(label)}</span>${albumMenuEditMode ? "" : menuSummary(id)}${trailingIcon}</button>`;
        /* 带二级菜单的行始终包在组里：展开/收回只加减类名，不在收尾时搬动
         正被鼠标悬停的那一行，避免它瞬间失去 hover 再淡回来。 */
        const confirm =
          submenu === "extension"
            ? `<button class="menu-extension-confirm" type="button"
            data-extension-confirm aria-label="应用文件格式筛选"
            aria-hidden="true" tabindex="-1" disabled>${ICON_CHECK}</button>`
            : "";
        const rowMarkup = submenu
          ? `<div class="menu-submenu-group" data-submenu-group="${submenu}">${row}${confirm}</div>`
          : row;
        const groupSeparator =
          groupId && previousGroupId && groupId !== previousGroupId
            ? '<div class="album-menu-separator" aria-hidden="true"></div>'
            : "";
        previousGroupId = groupId;
        return `${groupSeparator}${rowMarkup}`;
      })
      .join("");
    return;
  }
  let items = kind === "create" ? CREATE_MENU_ITEMS : MENU_ITEMS;
  /* 选中的项目已经全在收藏里时，这一行自然变成「取消收藏」。 */
  if (kind !== "create") {
    const picked =
      kind === "photos" ? selectionMenuItems : selectedItemsInViewOrder();
    if (picked.length && picked.every((item) => item.favorite)) {
      items = items.map(([label, icon]) =>
        label === "收藏项目" ? ["取消收藏", icon] : [label, icon],
      );
    }
  }
  if (state.activeId === "library" || state.activeId === "favorites") {
    items = items.filter(([label]) => label !== "移出相簿");
  }
  if (kind === "photos" && selectionCanMoveToAlbum()) {
    items = [...items];
    items.splice(1, 0, ["移动到相簿", "move"]);
  }
  const pickedForRestore =
    kind === "create"
      ? []
      : kind === "photos"
        ? selectionMenuItems
        : selectedItemsInViewOrder();
  const canRestoreLocation = pickedForRestore.some(hasRestorableLocation);
  const canRestoreCamera = pickedForRestore.some(hasRestorableCamera);
  const canRestoreDate = pickedForRestore.some(hasRestorableDate);
  const canRestoreRating = pickedForRestore.some(hasRestorableRating);
  items = items.filter(([label]) => {
    if (label === "还原位置") return canRestoreLocation;
    if (label === "还原设备") return canRestoreCamera;
    if (label === "还原时间") return canRestoreDate;
    if (label === "还原评级") return canRestoreRating;
    return true;
  });
  menu.classList.remove("is-filter-open");
  menu.innerHTML = items
    .map(([label, icon], index) => {
      const row = `<button class="menu-row"
      data-menu="${esc(label)}"><span class="menu-label">${esc(label)}</span>${MENU_ICONS[icon]}</button>`;
      /* 拍摄时间沿用筛选 / 类型 / 排序的二级菜单结构：
       行本身留在原位，下面接管菜单剩余空间，显示当前项目的拍摄时间。 */
      const rowMarkup =
        label === "调整时间"
          ? `<div class="menu-submenu-group menu-date-group" data-submenu-group="date">${row}</div>`
          : label === "调整设备"
            ? `<div class="menu-submenu-group" data-submenu-group="cameraDevice">${row}</div>`
            : row;
      const group = kind === "create" ? null : SELECTION_MENU_GROUPS[icon];
      const nextIcon = items[index + 1]?.[1];
      const nextGroup =
        kind === "create" ? null : SELECTION_MENU_GROUPS[nextIcon];
      if (group && nextGroup && group !== nextGroup) {
        return `${rowMarkup}<div class="menu-group-gap" aria-hidden="true"></div>`;
      }
      return rowMarkup;
    })
    .join("");
}
