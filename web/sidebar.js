let folderPromptBusy = false;
let folderPromptTimer = 0;

/* 自动检测到新磁盘文件夹时只询问一次；导入的是接受时的快照。 */
async function promptFolderImports() {
  if (folderPromptBusy || !state.folderPrompts.length || !state.roots.length)
    return;
  if (askOpen || state.busy) {
    clearTimeout(folderPromptTimer);
    folderPromptTimer = setTimeout(promptFolderImports, 500);
    return;
  }
  folderPromptBusy = true;
  try {
    while (state.folderPrompts.length) {
      const prompt = state.folderPrompts[0];
      const ok = await askConfirm($("#sidebarOptionsBtn"), {
        title: `检测到新文件夹「${prompt.name}」`,
        message: "要把它此刻的内容导入为软件相簿吗？",
        note: "只导入现在的照片；之后放进这个文件夹的新照片会进入“未归档”。选择取消后，本次导入不再询问。",
        actionText: "导入为相簿",
      });
      const action = ok ? "import" : "dismiss";
      const res = await api(`/api/roots/${prompt.rootId}/folders/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: prompt.path }),
      });
      await preloadCoverThumbs(res.state);
      applyState(res.state);
      render();
      lastRev = (await api("/api/revision")).rev;
    }
  } catch (err) {
    toast(err.message);
  } finally {
    folderPromptBusy = false;
  }
}

async function renameAlbumTo(albumId, name) {
  const album = albumById(albumId);
  if (!album) return false;
  const next = String(name || "").trim();
  if (!next) return false;
  if (next === album.name) {
    closeMenu();
    return true;
  }
  try {
    const res = await api(`/api/albums/${albumId}/rename`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: next }),
    });
    await preloadCoverThumbs(res.state);
    applyState(res.state);
    if (state.activeId === albumId) await loadAlbum(albumId);
    /* 行内重命名完成时，菜单停在原地等文件系统写完，普通关闭的 130ms
       快速收尾会显得像突然消失。这里先启动一次更平缓的淡出，再刷新页面；
       render() 随后看到 menuOpen 已是 false，不会再覆盖这段动画。 */
    if (menuOpen && albumSubmenu === "rename") {
      closeMenu({
        duration: 220,
        easing: "cubic-bezier(0.22, 0.72, 0.3, 1)",
        endScale: 0.985,
      });
    }
    state.busy = "";
    render();
    try {
      lastRev = (await api("/api/revision")).rev;
    } catch {}
    return true;
  } catch (err) {
    state.busy = "";
    renderStatus();
    alert(err.message);
    return false;
  }
}

/* 在相簿里点「删除相簿」：原地解散并提升子相簿；
   当前正在看的相簿消失后回到它的上一层。 */
async function deleteCurrentAlbum(albumId) {
  const album = albumById(albumId);
  if (!album) return;
  if (album.isRoot) {
    alert(uiText("这是根文件夹本身，不能删除；换文件夹请点「选择文件夹」"));
    return;
  }
  const parentId = album.parentId;
  quietUntil = Date.now() + 5000;
  try {
    const res = await api(`/api/albums/${albumId}/trash`, { method: "POST" });
    await preloadCoverThumbs(res.state);
    applyState(res.state);
    state.busy = "";
    try {
      lastRev = (await api("/api/revision")).rev;
    } catch {}
    if (parentId != null) await select(String(parentId));
    else await select("all");
  } catch (err) {
    state.busy = "";
    renderStatus();
    alert(err.message);
  }
}

let libraryPickerOpen = false;
let libraryPickerTargetAlbumId = null;
let libraryPickerMode = "library";
let libraryPickerAlbumId = null;
let libraryPickerItems = [];
let libraryPickerLibraryItems = [];
let libraryPickerLibraryLoaded = false;
let libraryPickerItemsById = new Map();
let libraryPickerSelected = new Set();
let libraryPickerRequest = 0;
let libraryPickerAdding = false;
let libraryPickerCloseTimer = null;

function rememberLibraryPickerItems(items) {
  for (const item of items) libraryPickerItemsById.set(item.id, item);
}

function libraryPickerAlbumsAtLevel() {
  const albums =
    libraryPickerAlbumId == null
      ? state.roots.flatMap((root) => topAlbumsOf(root.id))
      : childrenOf(libraryPickerAlbumId);
  return albums.filter(
    (album) =>
      !isUnfiledAlbum(album) && album.id !== libraryPickerTargetAlbumId,
  );
}

function libraryPickerAlbumCardHTML(album) {
  /* 相簿来源沿用主界面的相簿卡片：方形封面在上，名称和数量在下。 */
  const count = album.count || album.childCount;
  return `<div class="album-card library-picker-album-card" role="button"
    tabindex="0" data-library-picker-album="${album.id}">
    <div class="cover-frame">${coverHTML(album, true)}</div>
    <div class="card-meta">
      <div class="card-title">${esc(albumDisplayName(album))}</div>
      ${count ? `<div class="card-count">${formatCount(count)}</div>` : ""}
    </div>
  </div>`;
}

function libraryPickerAlbumPath() {
  const names = [];
  let current =
    libraryPickerAlbumId == null ? null : albumById(libraryPickerAlbumId);
  let guard = 0;
  while (current && guard < 30) {
    names.unshift(albumDisplayName(current));
    current = current.parentId == null ? null : albumById(current.parentId);
    guard += 1;
  }
  return names.join(" / ");
}

function renderLibraryPickerAlbumBrowser() {
  const browser = $("#libraryPickerAlbumBrowser");
  const visible = libraryPickerMode === "album";
  browser.hidden = !visible;
  if (!visible) return;
  const atRoot = libraryPickerAlbumId == null;
  $("#libraryPickerBrowseHead").hidden = atRoot;
  $("#libraryPickerAlbumBack").hidden = atRoot;
  const pathLabel = $("#libraryPickerAlbumPath");
  pathLabel.textContent = libraryPickerAlbumPath();
  pathLabel.hidden = atRoot;
  const albums = libraryPickerAlbumsAtLevel();
  const list = $("#libraryPickerAlbumList");
  list.innerHTML = albums.map(libraryPickerAlbumCardHTML).join("");
  list.hidden = albums.length === 0;
  return albums.length;
}

function syncLibraryPickerModeUI() {
  const libraryName = interfaceDisplayName("library");
  const albumName = interfaceDisplayName("all");
  const sourceName = libraryPickerMode === "album" ? albumName : libraryName;
  $("#libraryPickerSource").textContent = sourceName;
  const title = $("#libraryPickerTitle");
  const prefix = title.querySelector(".library-picker-title-prefix");
  const suffix = title.querySelector(".library-picker-title-suffix");
  if (prefix) {
    prefix.textContent = uiLanguageIsEnglish() ? "Add Items from " : "从 ";
  }
  if (suffix) {
    suffix.textContent = uiLanguageIsEnglish() ? "" : " 添加项目";
  }
  const libraryTab = document.querySelector(
    '[data-library-picker-mode="library"]',
  );
  if (libraryTab) libraryTab.textContent = libraryName;
  for (const tab of document.querySelectorAll("[data-library-picker-mode]")) {
    const current = tab.dataset.libraryPickerMode === libraryPickerMode;
    tab.classList.toggle("is-current", current);
    tab.setAttribute("aria-selected", String(current));
  }
  renderLibraryPickerAlbumBrowser();
}

function libraryPickerItemHTML(item) {
  const selected = libraryPickerSelected.has(item.id);
  const ar = item.width && item.height ? item.width / item.height : 1;
  const coverScale = ar >= 1 ? ar : 1 / ar;
  const label = formatDuration(item.duration);
  const thumb =
    itemThumbUrl(item, 600, "inside") +
    (item.kind === "video" ? "&picker=1" : "");
  const media =
    item.kind === "video"
      ? `<img loading="lazy" src="${thumb}" alt="" draggable="false"
         onload="syncTileAspect(this)"
         onerror="handleGalleryThumbError(this, 'failed-video')">
       ${label ? `<span class="tile-badge">${label}</span>` : ""}`
      : `<img loading="lazy" src="${thumb}" alt="" draggable="false"
         onload="syncTileAspect(this)"
         onerror="handleGalleryThumbError(this)">`;
  return `<div class="tile${item.kind === "video" ? " is-video" : ""}${selected ? " is-selected" : ""}"
    data-library-picker-item="${item.id}" role="checkbox"
    aria-checked="${selected}" aria-label="${esc(item.name || "项目")}"
    tabindex="0" style="--ar:${ar.toFixed(4)};--cs:${coverScale.toFixed(4)}">
    <div class="shot"><span class="crop">${media}</span>
      ${item.favorite ? `<span class="tile-heart">${ICON_FAVORITES}</span>` : ""}
      ${tileCheckHTML()}
    </div>
  </div>`;
}

function syncLibraryPickerSelection() {
  const count = libraryPickerSelected.size;
  const confirm = $("#libraryPickerConfirm");
  const actions = $("#libraryPickerHeadActions");
  actions.classList.toggle("has-selection", count > 0);
  confirm.disabled = !count || libraryPickerAdding;
  confirm.setAttribute("aria-hidden", String(count === 0));
  for (const tile of document.querySelectorAll("[data-library-picker-item]")) {
    const selected = libraryPickerSelected.has(
      Number(tile.dataset.libraryPickerItem),
    );
    tile.classList.toggle("is-selected", selected);
    tile.setAttribute("aria-checked", String(selected));
  }
}

function renderLibraryPicker() {
  const grid = $("#libraryPickerGrid");
  const message = $("#libraryPickerMessage");
  syncLibraryPickerModeUI();
  if (libraryPickerMode === "album" && libraryPickerAlbumId == null) {
    grid.hidden = true;
    grid.innerHTML = "";
    const albumCount = $("#libraryPickerAlbumList").children.length;
    message.hidden = albumCount > 0;
    message.textContent = albumCount > 0 ? "" : "还没有可选择的相簿";
    syncLibraryPickerSelection();
    return;
  }
  if (!libraryPickerItems.length) {
    grid.hidden = true;
    grid.innerHTML = "";
    message.hidden = false;
    message.textContent =
      libraryPickerMode === "album"
        ? "这个相簿里还没有照片或视频"
        : "图库里还没有照片或视频";
  } else {
    message.hidden = true;
    grid.innerHTML = libraryPickerItems.map(libraryPickerItemHTML).join("");
    grid.hidden = false;
  }
  syncLibraryPickerSelection();
}

function finalizeLibraryPickerClose() {
  if (libraryPickerCloseTimer) {
    clearTimeout(libraryPickerCloseTimer);
    libraryPickerCloseTimer = null;
  }
  const dialog = $("#libraryPicker");
  dialog.hidden = true;
  dialog.classList.remove("is-open", "is-closing");
  $("#libraryPickerHeadActions").classList.remove("has-selection");
  libraryPickerItems = [];
  libraryPickerLibraryItems = [];
  libraryPickerLibraryLoaded = false;
  libraryPickerItemsById = new Map();
  libraryPickerSelected = new Set();
  libraryPickerTargetAlbumId = null;
  libraryPickerMode = "library";
  libraryPickerAlbumId = null;
}

function closeLibraryPicker(immediate = false) {
  if (!libraryPickerOpen || libraryPickerAdding) return;
  libraryPickerOpen = false;
  libraryPickerRequest += 1;
  const dialog = $("#libraryPicker");
  dialog.classList.remove("is-open");
  dialog.classList.add("is-closing");
  if (immediate) {
    finalizeLibraryPickerClose();
    return;
  }
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  libraryPickerCloseTimer = setTimeout(
    finalizeLibraryPickerClose,
    reducedMotion ? DIALOG_REDUCED_MS : 190,
  );
}

async function loadLibraryPickerLibrary(request = ++libraryPickerRequest) {
  const message = $("#libraryPickerMessage");
  const grid = $("#libraryPickerGrid");
  message.textContent = "正在载入图库…";
  message.hidden = false;
  grid.hidden = true;
  grid.innerHTML = "";
  try {
    const data = await api("/api/library/items");
    if (
      !libraryPickerOpen ||
      request !== libraryPickerRequest ||
      libraryPickerMode !== "library"
    )
      return;
    libraryPickerLibraryItems = sortAlbumItems(
      data.items || [],
      state.itemSort,
    );
    libraryPickerLibraryLoaded = true;
    rememberLibraryPickerItems(libraryPickerLibraryItems);
    libraryPickerItems = libraryPickerLibraryItems;
    renderLibraryPicker();
    requestAnimationFrame(() => {
      $("#libraryPickerGrid [data-library-picker-item]")?.focus();
    });
  } catch (err) {
    if (
      !libraryPickerOpen ||
      request !== libraryPickerRequest ||
      libraryPickerMode !== "library"
    )
      return;
    message.hidden = false;
    message.textContent = err.message;
  }
}

function setLibraryPickerMode(mode) {
  if (libraryPickerAdding || (mode !== "library" && mode !== "album")) return;
  if (libraryPickerMode === mode) return;
  libraryPickerMode = mode;
  libraryPickerAlbumId = null;
  libraryPickerItems = [];
  libraryPickerRequest += 1;
  syncLibraryPickerModeUI();
  if (mode === "library" && libraryPickerLibraryLoaded) {
    libraryPickerItems = libraryPickerLibraryItems;
    renderLibraryPicker();
    return;
  }
  if (mode === "library") {
    void loadLibraryPickerLibrary();
    return;
  }
  renderLibraryPicker();
}

async function openLibraryPickerAlbum(albumId) {
  const album = albumById(albumId);
  if (!album || libraryPickerAdding) return;
  const request = ++libraryPickerRequest;
  libraryPickerMode = "album";
  libraryPickerAlbumId = album.id;
  libraryPickerItems = [];
  syncLibraryPickerModeUI();
  const grid = $("#libraryPickerGrid");
  const message = $("#libraryPickerMessage");
  grid.hidden = true;
  grid.innerHTML = "";
  message.hidden = false;
  message.textContent = "正在载入相簿…";
  try {
    const data = await api(`/api/albums/${album.id}/items?limit=100000`);
    if (
      !libraryPickerOpen ||
      request !== libraryPickerRequest ||
      libraryPickerMode !== "album" ||
      libraryPickerAlbumId !== album.id
    )
      return;
    libraryPickerItems = sortAlbumItems(data.items || [], state.itemSort);
    rememberLibraryPickerItems(libraryPickerItems);
    renderLibraryPicker();
    requestAnimationFrame(() => {
      $("#libraryPickerGrid [data-library-picker-item]")?.focus();
    });
  } catch (err) {
    if (
      !libraryPickerOpen ||
      request !== libraryPickerRequest ||
      libraryPickerMode !== "album" ||
      libraryPickerAlbumId !== album.id
    )
      return;
    message.hidden = false;
    message.textContent = err.message;
  }
}

function leaveLibraryPickerAlbum() {
  const album =
    libraryPickerAlbumId == null ? null : albumById(libraryPickerAlbumId);
  if (album?.parentId != null) {
    void openLibraryPickerAlbum(album.parentId);
    return;
  }
  libraryPickerRequest += 1;
  libraryPickerAlbumId = null;
  libraryPickerItems = [];
  renderLibraryPicker();
}

async function openLibraryPicker(albumId) {
  const album = albumById(albumId);
  if (!album || libraryPickerOpen) return;
  libraryPickerOpen = true;
  libraryPickerAdding = false;
  libraryPickerTargetAlbumId = album.id;
  libraryPickerMode = "library";
  libraryPickerAlbumId = null;
  libraryPickerItems = [];
  libraryPickerLibraryItems = [];
  libraryPickerLibraryLoaded = false;
  libraryPickerItemsById = new Map();
  libraryPickerSelected = new Set();
  const request = ++libraryPickerRequest;
  const dialog = $("#libraryPicker");
  if (libraryPickerCloseTimer) {
    clearTimeout(libraryPickerCloseTimer);
    libraryPickerCloseTimer = null;
  }
  $("#libraryPickerConfirm").disabled = true;
  $("#libraryPickerConfirm").setAttribute("aria-hidden", "true");
  $("#libraryPickerHeadActions").classList.remove("has-selection");
  syncLibraryPickerModeUI();
  dialog.hidden = false;
  dialog.classList.remove("is-closing");
  requestAnimationFrame(() => {
    if (libraryPickerOpen && request === libraryPickerRequest) {
      dialog.classList.add("is-open");
    }
  });
  $("#libraryPickerClose").focus();
  void loadLibraryPickerLibrary(request);
}

function toggleLibraryPickerItem(itemId, tile) {
  if (libraryPickerAdding) return;
  if (libraryPickerSelected.has(itemId)) libraryPickerSelected.delete(itemId);
  else libraryPickerSelected.add(itemId);
  tile.classList.toggle("is-selected", libraryPickerSelected.has(itemId));
  tile.setAttribute("aria-checked", String(libraryPickerSelected.has(itemId)));
  syncLibraryPickerSelection();
}

async function addLibraryPickerSelection() {
  if (libraryPickerAdding || !libraryPickerSelected.size) return;
  const albumId = libraryPickerTargetAlbumId;
  const album = albumById(albumId);
  const ids = [...libraryPickerSelected];
  if (!album || !ids.length) return;
  libraryPickerAdding = true;
  syncLibraryPickerSelection();
  try {
    const beforeAlbums = state.albums;
    const actionIds = itemActionIds(
      ids.map((id) => libraryPickerItemsById.get(id)).filter(Boolean),
    );
    const res = await api("/api/items/add-to-album", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: actionIds, albumId }),
    });
    applyState(res.state);
    invalidateCollectionData("album", albumId);
    await loadAlbum(albumId);
    await preloadChangedCoverThumbs(beforeAlbums, res.state);
    libraryPickerAdding = false;
    closeLibraryPicker(true);
    render({ holdReveal: true });
    revealRightContent();
    lastRev = (await api("/api/revision")).rev;
    flushPendingUpdate();
    const added = res.result?.added || 0;
    const skipped = res.result?.skipped || 0;
    toast(
      added
        ? `已添加到「${album.name}」${added} 个项目${skipped ? `，${skipped} 项已存在` : ""}`
        : "这些项目已经在相簿里",
    );
  } catch (err) {
    libraryPickerAdding = false;
    syncLibraryPickerSelection();
    alert(err.message);
  }
}

$("#libraryPickerGrid").addEventListener("click", (event) => {
  const tile = event.target.closest("[data-library-picker-item]");
  if (!tile) return;
  toggleLibraryPickerItem(Number(tile.dataset.libraryPickerItem), tile);
});
$("#libraryPickerGrid").addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const tile = event.target.closest("[data-library-picker-item]");
  if (!tile) return;
  event.preventDefault();
  toggleLibraryPickerItem(Number(tile.dataset.libraryPickerItem), tile);
});
for (const tab of document.querySelectorAll("[data-library-picker-mode]")) {
  tab.addEventListener("click", () => {
    setLibraryPickerMode(tab.dataset.libraryPickerMode);
  });
}
$("#libraryPickerAlbumList").addEventListener("click", (event) => {
  const card = event.target.closest("[data-library-picker-album]");
  if (!card) return;
  void openLibraryPickerAlbum(Number(card.dataset.libraryPickerAlbum));
});
$("#libraryPickerAlbumBack").addEventListener("click", leaveLibraryPickerAlbum);
$("#libraryPickerDim").addEventListener("click", () => closeLibraryPicker());
$("#libraryPickerClose").addEventListener("click", () => closeLibraryPicker());
$("#libraryPickerConfirm").addEventListener("click", addLibraryPickerSelection);

$("#createBtn").addEventListener("click", (e) => {
  e.stopPropagation();
  toggleMenu($("#createBtn"), "create");
});

async function trashAlbum(albumId) {
  const album = albumById(albumId);
  if (!album) return;
  /* 直接删除时先把被删这张的摆动停下来。真正离场要等新状态和封面都准备好，
     避免删失败后闪一下。 */
  markAlbumDeleting(albumId);
  /* 删除过程保持静默：不弹底部「正在删除…」，避免内容区高度先缩再长。 */
  quietUntil = Date.now() + 5000;
  /* 网络请求回来之前先记下每张相簿的位置。重绘后留下来的相簿
     从旧位置滑到新槽位，与删除照片后的连续补位一致。 */
  const beforeCards = captureAlbumCardLayout();
  const beforeSidebar = captureSidebarAlbumLayout();
  const beforeAlbums = state.albums;
  const scrollTop = $("#content").scrollTop;
  const sidebarScrollTop = $("#sidebarList").scrollTop;
  beginAlbumDeletePreview(albumId);
  try {
    const res = await api(`/api/albums/${albumId}/trash`, { method: "POST" });
    /* 删除会让服务端换封面版本号。先把新版本封面解码好，再换 DOM，
       否则卡片会先空一帧再出现，看起来像闪了一下。 */
    await preloadChangedCoverThumbs(beforeAlbums, res.state);
    applyState(res.state);
    if (state.activeId !== "all") await loadAlbum(state.activeId);
    state.busy = "";
    const exitTargets = detachAlbumDeleteTargets(albumId);
    render();
    $("#content").scrollTop = scrollTop;
    $("#sidebarList").scrollTop = sidebarScrollTop;
    animateAlbumCardReflow(beforeCards);
    animateSidebarReflow(beforeSidebar, SIDEBAR_REFLOW_MS);
    animateAlbumDeleteTargets(exitTargets);
    albumDeletePreviews.delete(albumId);
    /* 这次重绘已经包含删除后的状态，记下版本号，免得轮询再整页刷一次。 */
    try {
      lastRev = (await api("/api/revision")).rev;
    } catch {}
  } catch (err) {
    clearAlbumDeleting(albumId);
    state.busy = "";
    renderStatus();
    alert(err.message);
  }
}

/* 「未归档」的红减号：它没有独立文件夹，实际是把根目录和带子目录的
   父目录中所有未归档移到最近删除，保留各层相簿与子相簿。 */
async function trashUnfiledAlbum(albumId) {
  const album = albumById(albumId);
  if (!isUnfiledAlbum(album)) return;
  markAlbumDeleting(albumId);
  quietUntil = Date.now() + 5000;
  const beforeCards = captureAlbumCardLayout();
  const beforeSidebar = captureSidebarAlbumLayout();
  const beforeAlbums = state.albums;
  const scrollTop = $("#content").scrollTop;
  const sidebarScrollTop = $("#sidebarList").scrollTop;
  beginAlbumDeletePreview(albumId);
  try {
    const data = await api(`/api/albums/${albumId}/items?limit=100000`);
    const ids = itemActionIds(data.items || []);
    if (!ids.length) {
      clearAlbumDeleting(albumId);
      return;
    }
    const res = await api("/api/items/trash", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    });
    await preloadChangedCoverThumbs(beforeAlbums, res.state);
    applyState(res.state);
    if (state.activeId === albumId) fallbackToAllAlbums();
    state.busy = "";
    const exitTargets = detachAlbumDeleteTargets(albumId);
    render();
    $("#content").scrollTop = scrollTop;
    $("#sidebarList").scrollTop = sidebarScrollTop;
    animateAlbumCardReflow(beforeCards);
    animateSidebarReflow(beforeSidebar, SIDEBAR_REFLOW_MS);
    animateAlbumDeleteTargets(exitTargets);
    albumDeletePreviews.delete(albumId);
    try {
      lastRev = (await api("/api/revision")).rev;
    } catch {}
  } catch (err) {
    clearAlbumDeleting(albumId);
    state.busy = "";
    renderStatus();
    alert(err.message);
  }
}

let sidebarRailCollapsed = false;
let railMotion = null;
let railLayoutCache = null;
let railRememberedHoverId = null;
let sidebarHoverPeekOpen = false;
let sidebarHoverPeekSuppressed = false;
let sidebarHoverOpenTimer = 0;
let sidebarHoverCloseTimer = 0;
let sidebarHoverCloseMotionTimer = 0;
let sidebarHoverCloseMotionPromise = null;
let sidebarHoverCloseMotionResolve = null;
let sidebarHoverPointerFrame = 0;
let sidebarHoverPointerX = Number.NaN;
let sidebarHoverPointerY = Number.NaN;

const SIDEBAR_HOVER_OPEN_DELAY_MS = 150;
const SIDEBAR_HOVER_CLOSE_DELAY_MS = 250;
const SIDEBAR_HOVER_CLOSE_MOTION_MS = 270;
const SIDEBAR_MAP_HOVER_SAFE_ZONE_WIDTH = 96;
const SIDEBAR_MAP_HOVER_SAFE_ZONE_BOTTOM = 112;

function syncSidebarRailButtonState() {
  const button = $("#sidebarRailBtn");
  if (!button) return;
  const hoverModeDisabled = hoverExpandSidebar;
  button.disabled = false;
  button.classList.toggle("is-context-disabled", hoverModeDisabled);
  button.setAttribute("aria-disabled", String(hoverModeDisabled));
  const collapsed = $("#sidebar").classList.contains("is-rail-collapsed");
  button.setAttribute(
    "aria-expanded",
    String(!collapsed || sidebarHoverPeekOpen),
  );
  if (hoverModeDisabled) {
    button.setAttribute(
      "aria-label",
      "相簿栏由鼠标靠近展开，或使用键盘聚焦左侧感应区展开",
    );
    return;
  }
  button.setAttribute(
    "aria-label",
    sidebarHoverPeekOpen
      ? "固定展开相簿栏"
      : collapsed
        ? "展开相簿栏"
        : "收起相簿栏",
  );
}

function syncSidebarRailInteractionState() {
  const sidebar = $("#sidebar");
  const button = $("#sidebarRailBtn");
  const list = $("#sidebarList");
  const foot = sidebar.querySelector(".sidebar-foot");
  const actions = document.getElementById("headActions");
  const title = $("#sidebarTitle");
  const back = $("#backBtn");
  const exposed = !sidebarRailCollapsed || sidebarHoverPeekOpen;
  hideSidebarTip();
  const navigationVisible = exposed || sidebarCollapseMode === "covers";
  list.inert = !navigationVisible;
  foot.inert = !navigationVisible;
  const actionsCollapsed =
    sidebarRailCollapsed &&
    !sidebarHoverPeekOpen &&
    actions?.parentElement === sidebar.querySelector(".sidebar-head");
  if (actions) actions.inert = actionsCollapsed;
  list.setAttribute("aria-hidden", String(!navigationVisible));
  foot.setAttribute("aria-hidden", String(!navigationVisible));
  actions?.setAttribute("aria-hidden", String(actionsCollapsed));
  title.setAttribute("aria-hidden", String(!exposed));
  /* 主内容里的返回键与浮层不属于同一交互层：浮层展开时它仍保持收起态。 */
  back.inert = sidebarRailCollapsed;
  back.setAttribute("aria-hidden", String(sidebarRailCollapsed));
  button.setAttribute(
    "aria-hidden",
    String(hoverExpandSidebar && sidebarRailCollapsed && !sidebarHoverPeekOpen),
  );
  syncSidebarRailButtonState();
}

function sidebarHoverPeekFocusInside() {
  const sidebar = $("#sidebar");
  const button = $("#sidebarRailBtn");
  const edge = $("#sidebarHoverEdge");
  const active = document.activeElement;
  return Boolean(
    active &&
    (active === button ||
      active === edge ||
      sidebar.contains(active) ||
      button?.contains(active)),
  );
}

function sidebarHoverPointerInMapSafeZone(x, y) {
  return (
    document.documentElement.classList.contains(
      "locations-map-titlebar-hidden",
    ) &&
    sidebarRailCollapsed &&
    Number.isFinite(x) &&
    Number.isFinite(y) &&
    x >= 0 &&
    x <= SIDEBAR_MAP_HOVER_SAFE_ZONE_WIDTH &&
    y >= 0 &&
    y < SIDEBAR_MAP_HOVER_SAFE_ZONE_BOTTOM
  );
}

function sidebarHoverPeekPointerNear(
  x = sidebarHoverPointerX,
  y = sidebarHoverPointerY,
) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (sidebarHoverPointerInMapSafeZone(x, y)) return false;
  if (x <= 40) return true;
  const button = $("#sidebarRailBtn");
  if (button) {
    const rect = button.getBoundingClientRect();
    if (
      x >= rect.left - 5 &&
      x <= rect.right + 5 &&
      y >= rect.top - 5 &&
      y <= rect.bottom + 5
    ) {
      return true;
    }
  }
  if (!sidebarHoverPeekOpen) return false;
  const sidebar = $("#sidebar").getBoundingClientRect();
  return (
    x >= sidebar.left &&
    x <= sidebar.right &&
    y >= sidebar.top &&
    y <= sidebar.bottom
  );
}

function sidebarHoverPeekInteractionAllowed() {
  return (
    hoverExpandSidebar &&
    sidebarRailCollapsed &&
    !askOpen &&
    !pickerOpen &&
    !nameDialogOpen &&
    !metadataLocationOpen &&
    !photoEditorOpen &&
    !contextMenuOpen &&
    $("#viewer")?.hidden !== false
  );
}

function clearSidebarHoverPeekTimers() {
  window.clearTimeout(sidebarHoverOpenTimer);
  window.clearTimeout(sidebarHoverCloseTimer);
  sidebarHoverOpenTimer = 0;
  sidebarHoverCloseTimer = 0;
}

function finishSidebarHoverPeekCloseMotion() {
  window.clearTimeout(sidebarHoverCloseMotionTimer);
  sidebarHoverCloseMotionTimer = 0;
  if (sidebarHoverPeekOpen) return;
  document.documentElement.classList.remove(
    "sidebar-hover-peek-open",
    "sidebar-hover-peek-closing",
  );
  syncSidebarRailInteractionState();
  syncSidebarRailButtonState();
  sidebarHoverCloseMotionResolve?.();
  sidebarHoverCloseMotionResolve = null;
  sidebarHoverCloseMotionPromise = null;
}

function cancelSidebarHoverPeekCloseMotion() {
  window.clearTimeout(sidebarHoverCloseMotionTimer);
  sidebarHoverCloseMotionTimer = 0;
  document.documentElement.classList.remove("sidebar-hover-peek-closing");
  sidebarHoverCloseMotionResolve?.();
  sidebarHoverCloseMotionResolve = null;
  sidebarHoverCloseMotionPromise = null;
}

function openSidebarHoverPeek() {
  clearSidebarHoverPeekTimers();
  if (!sidebarHoverPeekInteractionAllowed()) return false;
  const sidebar = $("#sidebar");
  cancelSidebarHoverPeekCloseMotion();
  sidebarHoverPeekOpen = true;
  document.documentElement.classList.add("sidebar-hover-peek-open");
  sidebar.classList.add("is-rail-hover-peek-ready", "is-rail-hover-peek-open");
  syncSidebarRailInteractionState();
  syncSidebarHoverPeekMode();
  return true;
}

function closeSidebarHoverPeek({ immediate = false } = {}) {
  clearSidebarHoverPeekTimers();
  if (immediate) {
    sidebarHoverPeekOpen = false;
    cancelSidebarHoverPeekCloseMotion();
    document.documentElement.classList.remove("sidebar-hover-peek-open");
    $("#sidebar").classList.remove(
      "is-rail-hover-peek-open",
      "is-rail-hover-peek-ready",
    );
    syncSidebarRailInteractionState();
    return Promise.resolve();
  }
  if (!sidebarHoverPeekOpen) {
    return sidebarHoverCloseMotionPromise || Promise.resolve();
  }
  sidebarHoverPeekOpen = false;
  $("#sidebar").classList.remove("is-rail-hover-peek-open");
  document.documentElement.classList.add("sidebar-hover-peek-closing");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  sidebarHoverCloseMotionPromise = new Promise((resolve) => {
    sidebarHoverCloseMotionResolve = resolve;
  });
  sidebarHoverCloseMotionTimer = window.setTimeout(
    finishSidebarHoverPeekCloseMotion,
    reduced ? 1 : SIDEBAR_HOVER_CLOSE_MOTION_MS,
  );
  syncSidebarRailInteractionState();
  return sidebarHoverCloseMotionPromise;
}

function dismissSidebarHoverPeekBeforeNavigation() {
  if (!sidebarHoverPeekOpen) return Promise.resolve();
  sidebarHoverPeekSuppressed = true;
  return closeSidebarHoverPeek();
}

function scheduleSidebarHoverPeekOpen() {
  if (
    sidebarHoverOpenTimer ||
    sidebarHoverPeekOpen ||
    sidebarHoverPeekSuppressed ||
    !sidebarHoverPeekInteractionAllowed()
  ) {
    return;
  }
  window.clearTimeout(sidebarHoverCloseTimer);
  sidebarHoverCloseTimer = 0;
  sidebarHoverOpenTimer = window.setTimeout(() => {
    sidebarHoverOpenTimer = 0;
    if (sidebarHoverPeekPointerNear() || sidebarHoverPeekFocusInside()) {
      openSidebarHoverPeek();
    }
  }, SIDEBAR_HOVER_OPEN_DELAY_MS);
}

function scheduleSidebarHoverPeekClose() {
  window.clearTimeout(sidebarHoverOpenTimer);
  sidebarHoverOpenTimer = 0;
  if (!sidebarHoverPeekOpen || sidebarHoverCloseTimer) return;
  sidebarHoverCloseTimer = window.setTimeout(() => {
    sidebarHoverCloseTimer = 0;
    if (
      sidebarHoverPeekFocusInside() ||
      sidebarHoverPeekPointerNear() ||
      !sidebarHoverPeekInteractionAllowed()
    ) {
      return;
    }
    closeSidebarHoverPeek();
  }, SIDEBAR_HOVER_CLOSE_DELAY_MS);
}

function syncSidebarHoverPeekMode() {
  const sidebar = $("#sidebar");
  const edge = $("#sidebarHoverEdge");
  const ready = hoverExpandSidebar && sidebarRailCollapsed;
  if (!ready) closeSidebarHoverPeek({ immediate: true });
  const closing = document.documentElement.classList.contains(
    "sidebar-hover-peek-closing",
  );
  document.documentElement.classList.toggle(
    "sidebar-hover-peek-open",
    ready && (sidebarHoverPeekOpen || closing),
  );
  sidebar.classList.toggle("is-rail-hover-peek-ready", ready);
  edge?.classList.toggle(
    "is-disabled",
    !ready || !sidebarHoverPeekInteractionAllowed(),
  );
  if (edge) {
    edge.tabIndex = ready ? 0 : -1;
    edge.setAttribute("aria-hidden", String(!ready));
    edge.setAttribute(
      "aria-label",
      sidebarHoverPeekOpen ? "相簿栏已展开" : "展开相簿栏",
    );
  }
  syncSidebarRailButtonState();
}

function applySidebarRailHoverMemory() {
  document
    .querySelectorAll(
      "#sidebarList .nav-item.rail-hover-memory, #trashNavBtn.rail-hover-memory",
    )
    .forEach((row) => row.classList.remove("rail-hover-memory"));
  if (railRememberedHoverId == null) return;
  if (railRememberedHoverId === "trash") {
    $("#trashNavBtn").classList.add("rail-hover-memory");
    return;
  }
  document
    .querySelector(
      `#sidebarList .nav-item[data-id="${String(railRememberedHoverId)}"]`,
    )
    ?.classList.add("rail-hover-memory");
}

$("#sidebarList").addEventListener(
  "pointermove",
  (event) => {
    const row =
      event.target instanceof Element
        ? event.target.closest(".nav-item[data-id]")
        : null;
    const nextId = row?.dataset.id ?? null;
    if (nextId === railRememberedHoverId) return;
    railRememberedHoverId = nextId;
    applySidebarRailHoverMemory();
  },
  { passive: true },
);
$("#trashNavBtn").addEventListener(
  "pointermove",
  () => {
    if (railRememberedHoverId === "trash") return;
    railRememberedHoverId = "trash";
    applySidebarRailHoverMemory();
  },
  { passive: true },
);
const RAIL_GRID_SELECTOR = "#content .album-grid, #content .photo-grid";
const RAIL_ITEM_SELECTOR =
  "#content .album-grid > *, #content .photo-grid > *, #content .photo-wall-style-choice";
const RAIL_ITEM_MARGIN = 320;
const RAIL_VIRTUAL_EXTRA_ROWS = 2;

function railItemBottomMargin(grid, layout) {
  return (
    RAIL_ITEM_MARGIN +
    virtualPhotoGridRowPitch(grid, layout) * RAIL_VIRTUAL_EXTRA_ROWS
  );
}

function captureContentLayout() {
  const map = new Map();
  const margin = 240;
  for (const el of document.querySelectorAll(
    "#content .album-card, #content .tile[data-index]",
  )) {
    const r = el.getBoundingClientRect();
    if (r.bottom < -margin || r.top > window.innerHeight + margin) continue;
    const key = el.dataset.album
      ? `album:${el.dataset.album}`
      : `tile:${el.dataset.index}`;
    map.set(key, {
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
    });
  }
  return map;
}

function animateContentReflow(before, duration = 280) {
  if (
    !before.size ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  const margin = 240;
  for (const el of document.querySelectorAll(
    "#content .album-card, #content .tile[data-index]",
  )) {
    const key = el.dataset.album
      ? `album:${el.dataset.album}`
      : `tile:${el.dataset.index}`;
    const old = before.get(key);
    if (!old) continue;
    const now = el.getBoundingClientRect();
    if (now.bottom < -margin || now.top > window.innerHeight + margin) continue;
    const dx = old.left - now.left;
    const dy = old.top - now.top;
    const sx = old.width / now.width;
    const sy = old.height / now.height;
    if (
      Math.abs(dx) < 0.5 &&
      Math.abs(dy) < 0.5 &&
      Math.abs(sx - 1) < 0.002 &&
      Math.abs(sy - 1) < 0.002
    )
      continue;
    el.animate(
      [
        {
          transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`,
          transformOrigin: "top left",
        },
        {
          transform: "translate3d(0, 0, 0) scale(1, 1)",
          transformOrigin: "top left",
        },
      ],
      {
        duration,
        easing: "cubic-bezier(0.22, 0.72, 0.24, 1)",
      },
    );
  }
}

function railItemKey(el, fallbackIndex) {
  if (el.dataset.album != null) return `album:${el.dataset.album}`;
  if (el.dataset.index != null) return `tile:${el.dataset.index}`;
  if (el.dataset.wallStyleChoice != null) {
    return `wall-style:${el.dataset.wallStyleChoice}`;
  }
  if (el.dataset.trashAlbum != null)
    return `trash-album:${el.dataset.trashAlbum}`;
  return `grid-item:${fallbackIndex}`;
}

function captureRailItems({ useLayout = false, include = null } = {}) {
  const gridMetrics = new Map();
  const items = new Map();
  const layouts = new Map();
  const content = $("#content");
  const contentRect = content.getBoundingClientRect();
  const contentPaddingLeft =
    Number.parseFloat(getComputedStyle(content).paddingLeft) || 0;
  let fallbackIndex = 0;
  for (const el of document.querySelectorAll(RAIL_ITEM_SELECTOR)) {

    const grid = el.dataset.index != null ? el.closest(".photo-grid") : null;
    const layout = grid && virtualPhotoGridLayouts.get(grid);
    let metrics = gridMetrics.get(grid);
    if (!metrics) {
      metrics = {
        rect: grid?.getBoundingClientRect(),
        margin: railItemBottomMargin(grid, layout),
      };
      gridMetrics.set(grid, metrics);
    }
    if (grid && !metrics.rect.width) continue;
    if (layout) layouts.set(grid, layout);
    const box = useLayout && layout?.boxByIndex.get(Number(el.dataset.index));
    const rect = box ? {
      left: metrics.rect.left + box.x,
      top: metrics.rect.top + box.y,
      width: box.width,
      height: box.height,
    } : el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    const key = railItemKey(el, fallbackIndex++);
    if (!include?.has(key) && (
      rect.top + rect.height < -RAIL_ITEM_MARGIN ||
      rect.top > window.innerHeight + metrics.margin
    )) {
      continue;
    }
    items.set(key, {
      el,
      anchored: grid?.hasAttribute("data-rail-anchored"),
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    });
  }
  return {
    items,
    layouts,
    scrollTop: content.scrollTop,
    timeline: $("#libraryTimelineModes")?.getBoundingClientRect(),
    edge: railMotion?.divider?.getBoundingClientRect().right ?? contentRect.left,
    titleX: $(".toolbar-center").getBoundingClientRect().left,
    backX: $("#backBtn").getBoundingClientRect().left,
    contentLeft: contentRect.left,
    contentTop: contentRect.top,
    contentBottom: contentRect.bottom,
    contentOriginLeft: contentRect.left + contentPaddingLeft,
  };
}

/* 先量出栏体到位后的最终网格。量完马上恢复，真正可见的仍从原位置起步。 */
let railViewportAnchor = null;
function measureRailTarget(collapsed) {
  const sidebar = $("#sidebar");
  const content = $("#content");
  const wasCollapsed = sidebar.classList.contains("is-rail-collapsed");
  const originalScrollTop = content.scrollTop;
  // Keep the same photo through repeated column changes. A new scroll
  // position or collection starts a fresh anchor.
  const viewportAnchor = railViewportAnchor?.items.deref() === state.items &&
    Math.abs(railViewportAnchor.scrollTop - originalScrollTop) < 1
    ? railViewportAnchor.anchor : capturePhotoViewportAnchor();
  sidebar.classList.add("is-rail-measuring");
  sidebar.classList.toggle("is-rail-collapsed", collapsed);
  void sidebar.offsetWidth;
  /* 等高成行 / 等宽成列的照片是绝对定位，不会像相册卡片那样
     随 CSS Grid 自动重排。这里必须先把两端的成列坐标都算好，
     否则收起动画只拿到了旧坐标；随后 ResizeObserver 会在栏体
     移动的每一帧改写照片尺寸，看起来就是部分照片在闪。 */
  syncAlbumGridSpacing();
  applyPhotoGridLayouts({ preserveViewport: false, syncWindow: false });
  /* 目标网格可能因列数变化让浏览器自动夹紧 scrollTop，先把视口中心
     对应的照片移到目标网格中的同一位置，再记录两端几何。 */
  restorePhotoViewportAnchor(viewportAnchor);
  // Measure only at the anchored offset. Recycling against the previous
  // scrollTop would destroy the very nodes that need to animate.
  syncVirtualPhotoGridWindowNow({ extraRowsBelow: RAIL_VIRTUAL_EXTRA_ROWS });
  railViewportAnchor = viewportAnchor ? {
    items: new WeakRef(state.items), anchor: viewportAnchor, scrollTop: content.scrollTop,
  } : null;
  const target = captureRailItems({ useLayout: true });
  target.scrollTop = content.scrollTop;
  sidebar.classList.toggle("is-rail-collapsed", wasCollapsed);
  void sidebar.offsetWidth;
  syncAlbumGridSpacing();
  applyPhotoGridLayouts({ preserveViewport: false, syncWindow: false });
  content.scrollTop = originalScrollTop;
  syncVirtualPhotoGridWindowNow({ extraRowsBelow: RAIL_VIRTUAL_EXTRA_ROWS });
  sidebar.classList.remove("is-rail-measuring");
  return target;
}

/* 两端都向视口下方借两行虚拟槽位。换列后落在窗口外的兄弟照片也会
   一起进入 FLIP，右下角就不会只剩几张孤立照片提前补位。 */
function prepareRailTargetItems(start, target) {
  const content = $("#content");
  if (!content || !target.layouts?.size) return;
  target.entering = new Set();
  const contentRect = content.getBoundingClientRect();
  /* 快速反转时目标可能来自上一轮布局缓存。缓存缺少 scrollTop 会让
     scrollDelta 变成 NaN，下面的范围比较全部失配，最终把整库 7000+
     个格子一次性插进 DOM。这里必须把异常值收回到当前视口。 */
  const scrollDelta = Number.isFinite(target.scrollTop)
    ? target.scrollTop - content.scrollTop
    : 0;
  const rects = new Map();
  for (const grid of target.layouts.keys()) rects.set(grid, grid.getBoundingClientRect());
  for (const [grid, layout] of target.layouts) {
    const gridRect = rects.get(grid);
    const tiles = virtualPhotoGridTileMaps.get(grid);
    const startLayout = start.layouts?.get(grid);
    const bottomMargin = railItemBottomMargin(grid, layout);
    const boxes = virtualPhotoGridVisibleBoxes(
      layout,
      contentRect.top - RAIL_ITEM_MARGIN - gridRect.top + scrollDelta,
      contentRect.bottom + bottomMargin - gridRect.top + scrollDelta,
      0,
    );
    for (const box of boxes) {
      const key = `tile:${box.index}`;
      // 换列后刚进入视口的照片也需要起点，否则会先跳到终点再闪回。
      const measured = target.items.get(key);
      if (measured && start.items.has(key)) continue;
      const predictedTop = gridRect.top + box.y - scrollDelta;
      if (
        predictedTop + box.height < contentRect.top - RAIL_ITEM_MARGIN ||
        predictedTop > contentRect.bottom + bottomMargin
      ) {
        continue;
      }
      let tile = measured?.el;
      if (tile?.parentElement !== grid) tile = tiles?.get(box.index);
      if (tile?.parentElement !== grid) tile = grid.querySelector(
        `:scope > .tile[data-index="${box.index}"]`,
      );
      if (!tile) {
        const template = document.createElement("template");
        template.innerHTML = itemTile(state.items[box.index], box.index);
        tile = template.content.firstElementChild;
        if (!tile) continue;
        grid.append(tile);
      }
      const startBox = startLayout?.boxByIndex.get(box.index);
      if (startBox && !start.items.has(key)) {
        tile.style.left = `${startBox.x.toFixed(3)}px`;
        tile.style.top = `${startBox.y.toFixed(3)}px`;
        tile.style.width = `${startBox.width.toFixed(3)}px`;
        tile.style.height = `${startBox.height.toFixed(3)}px`;
        start.items.set(key, {
          el: tile,
          left: start.contentOriginLeft + startBox.x,
          top: gridRect.top + startBox.y,
          width: startBox.width,
          height: startBox.height,
        });
      } else if (!start.items.has(key)) {
        tile.style.left = `${box.x.toFixed(3)}px`;
        tile.style.top = `${box.y.toFixed(3)}px`;
        tile.style.width = `${box.width.toFixed(3)}px`;
        tile.style.height = `${box.height.toFixed(3)}px`;
      }
      if (!measured || measured.el !== tile) target.items.set(key, {
        el: tile,
        left: target.contentOriginLeft + box.x,
        top: predictedTop,
        width: box.width,
        height: box.height,
      });
      if (!start.items.has(key)) target.entering.add(key);
    }
  }
  /* 展开时，目标视口边缘外的照片仍需要拿到目标槽位并飞出去；
     否则它们会停在原处，直到动画结束才被虚拟窗口移除。 */
  for (const [key, from] of start.items) {
    if (target.items.has(key) || !from.el.isConnected) continue;
    const grid = from.el.closest(".photo-grid");
    const targetLayout = grid && target.layouts.get(grid);
    const targetBox = targetLayout?.boxByIndex.get(
      Number(from.el.dataset.index),
    );
    if (!grid || !targetBox) continue;
    const gridRect = rects.get(grid);
    target.items.set(key, {
      el: from.el,
      left: target.contentOriginLeft + targetBox.x,
      top: gridRect.top + targetBox.y - scrollDelta,
      width: targetBox.width,
      height: targetBox.height,
    });
  }
}

/* 动画期间把网格钉在当前槽位。内容区左缘仍跟相簿栏一起移动，
   卡片在网格内部则一次性飞向已经量好的最终槽位。 */
function freezeRailGrids() {
  const grids = [];
  for (const grid of document.querySelectorAll(RAIL_GRID_SELECTOR)) {
    const style = getComputedStyle(grid);
    // 用不动的右边缘定位照片画布，消除父布局和合成动画之间的逐帧抵消误差。
    const anchor = grid.matches(".photo-grid:not(.photo-wall-library-photo-grid)") &&
      parseFloat(style.width) > 0 && parseFloat(style.marginLeft) === 0 &&
      parseFloat(style.marginRight) === 0;
    const columns = style.gridTemplateColumns;
    if (!anchor && (!columns || columns === "none")) continue;
    const width = style.width;
    grids.push({
      anchor,
      width: grid.style.width,
      marginLeft: grid.style.marginLeft,
      grid,
      template: grid.style.gridTemplateColumns,
      justify: grid.style.justifyContent,
      columnGap: grid.style.columnGap,
      rowGap: grid.style.rowGap,
    });
    if (anchor) {
      grid.setAttribute("data-rail-anchored", "");
      grid.style.width = width;
      grid.style.marginLeft = `calc(100% - ${width})`;
    }
    if (!columns || columns === "none") continue;
    grid.style.gridTemplateColumns = columns;
    grid.style.justifyContent = "start";
    grid.style.columnGap = style.columnGap;
    grid.style.rowGap = style.rowGap;
  }
  return grids;
}

function restoreRailGrids(grids) {
  for (const grid of grids) {
    if (grid.anchor) {
      grid.grid.removeAttribute("data-rail-anchored");
      grid.grid.style.width = grid.width;
      grid.grid.style.marginLeft = grid.marginLeft;
    }
    grid.grid.style.gridTemplateColumns = grid.template;
    grid.grid.style.justifyContent = grid.justify;
    grid.grid.style.columnGap = grid.columnGap;
    grid.grid.style.rowGap = grid.rowGap;
  }
}

function animateRailItems(start, base, target, duration) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return [];
  const animations = [];
  const easing = getComputedStyle(document.documentElement)
    .getPropertyValue("--sidebar-motion-ease").trim() || NAV_EASE;
  const contentDx = target.contentOriginLeft - base.contentOriginLeft;
  const contentDy = target.contentTop - base.contentTop;
  const dense = state.photoZoom < GALLERY_STANDARD_ZOOM;
  const margin = state.photoZoom === 0 ? 16 : 64;
  const bottom = Math.min(window.innerHeight, Math.max(base.contentBottom, target.contentBottom)) + margin;

  for (const [key, from] of start.items) {
    const pinned = base.items.get(key);
    const to = target.items.get(key);
    if (!pinned || !to || !from.el.isConnected || pinned.el !== from.el)
      continue;

    // 两端都在同一侧屏外的格子不创建动画层，保留一圈滚动余量。
    if (dense && key.startsWith("tile:") &&
        ((from.top > bottom && to.top > bottom) ||
         (from.top + from.height < base.contentTop - margin &&
          to.top + to.height < target.contentTop - margin))) continue;
    const fromX = from.left - pinned.left;
    const fromY = from.top - pinned.top;
    const toX = to.left - pinned.left - (pinned.anchored ? 0 : contentDx);
    const toY = to.top - (pinned.top + contentDy);
    const fromScaleX = pinned.width ? from.width / pinned.width : 1;
    const fromScaleY = pinned.height ? from.height / pinned.height : 1;
    const toScaleX = pinned.width ? to.width / pinned.width : 1;
    const toScaleY = pinned.height ? to.height / pinned.height : 1;

    if (
      Math.max(
        Math.abs(fromX), Math.abs(toX), Math.abs(fromY), Math.abs(toY),
        Math.abs(fromScaleX - 1), Math.abs(toScaleX - 1),
        Math.abs(fromScaleY - 1), Math.abs(toScaleY - 1),
      ) < 0.002
    ) {
      continue;
    }

    /* 与栏宽共用曲线，两端速度归零。 */
    const animation = pinned.el.animate(
      [
        {
          translate: `${fromX}px ${fromY}px`,
          scale: `${fromScaleX} ${fromScaleY}`,
          transformOrigin: "top left",
        },
        {
          translate: `${toX}px ${toY}px`,
          scale: `${toScaleX} ${toScaleY}`,
          transformOrigin: "top left",
        },
      ],
      {
        duration,
        easing,
        fill: "both",
      },
    );
    animations.push(animation);
  }
  for (const key of target.entering || []) {
    const to = target.items.get(key);
    if (!to?.el?.isConnected) continue;
    const animation = to.el.animate(
      [
        {
          opacity: 0,
          scale: "0.96 0.96",
          transformOrigin: "top left",
          offset: 0,
        },
        {
          opacity: 0,
          scale: "0.96 0.96",
          transformOrigin: "top left",
          offset: 0.38,
        },
        {
          opacity: 1,
          scale: "1 1",
          transformOrigin: "top left",
          offset: 1,
        },
      ],
      {
        duration,
        easing,
        fill: "both",
      },
    );
    animations.push(animation);
  }
  return animations;
}

function animateRailTimeline(from, to, duration) {
  const control = $("#libraryTimelineModes");
  const zone = $("#toolbarLeftZone");
  const toolbar = zone?.closest(".toolbar");
  if (!control || !toolbar || !from?.width || !to?.width || duration <= 0) return null;
  const bounds = toolbar.getBoundingClientRect();
  const easing = getComputedStyle(document.documentElement)
    .getPropertyValue("--sidebar-motion-ease").trim();
  zone.style.setProperty("--rail-time-right", `${bounds.right - to.right}px`);
  zone.style.setProperty("--rail-time-top", `${to.top - bounds.top - toolbar.clientTop}px`);
  zone.style.setProperty("--rail-time-width", `${to.width}px`);
  zone.classList.add("is-rail-timeline-moving");
  return control.animate([
    { translate: `${from.left - to.left}px ${from.top - to.top}px` },
    { translate: "0px 0px" },
  ], { duration, easing, fill: "both" });
}

// The right-anchored photo canvas already has its own FLIP animation.
// Keep its viewport fixed too, so moving the edge never resizes the grid.
function animateRailViewport(start, target, duration, animations) {
  const sidebar = $("#sidebar");
  const main = $(".main");
  const divider = document.createElement("div");
  divider.className = "rail-motion-divider";
  divider.setAttribute("aria-hidden", "true");
  sidebar.parentElement.append(divider);
  const easing = getComputedStyle(document.documentElement)
    .getPropertyValue("--sidebar-motion-ease").trim() || NAV_EASE;
  const timing = { duration, easing, fill: "both" };
  const edges = [start.edge, target.edge];
  animations.push(
    main.animate(edges.map(x => ({ clipPath: `inset(0 0 0 ${x}px)` })), timing),
    divider.animate(edges.map(x => ({ transform: `translateX(${x}px)` })), timing),
  );
  // Preserve the trailing inset and rounded corners until layout takes over.
  if (sidebarCollapseMode === "covers") {
    const width = sidebar.getBoundingClientRect().width;
    for (const row of sidebar.querySelectorAll(".nav-item.is-active, #trashNavBtn.is-active")) {
      animations.push(row.animate(edges.map(x => ({
        clipPath: `inset(0 ${Math.max(0, width - x)}px 0 0 round 12px)`,
      })), timing));
    }
  }
  for (const [el, key] of [[$(".toolbar-center"), "titleX"], [$("#backBtn"), "backX"]]) {
    if (!el.offsetWidth) continue;
    const left = el.getBoundingClientRect().left;
    animations.push(el.animate([start, target].map(snapshot => ({
      translate: `${snapshot[key] - left}px 0px`,
    })), timing));
  }
  return divider;
}

function finishRailMotion({ settlePhotoGrid = true } = {}) {
  if (!railMotion) return;
  const motion = railMotion;
  railMotion = null;
  clearTimeout(motion.timer);
  if (motion.timeline) {
    motion.timeline.cancel();
    const zone = $("#toolbarLeftZone");
    zone.classList.remove("is-rail-timeline-moving");
    for (const name of ["right", "top", "width"]) {
      zone.style.removeProperty(`--rail-time-${name}`);
    }
  }
  for (const animation of motion.animations) animation.cancel();
  if (motion.divider) {
    motion.divider.remove();
    const sidebar = $("#sidebar");
    sidebar.classList.add("is-rail-measuring");
    sidebar.classList.remove("rail-fixed-viewport");
    void sidebar.offsetWidth;
    sidebar.classList.remove("is-rail-measuring");
  }
  restoreRailGrids(motion.grids);
  if (photoGridLayoutFrame) {
    cancelAnimationFrame(photoGridLayoutFrame);
    photoGridLayoutFrame = 0;
  }
  photoGridLayoutSuspended = false;
  albumGridSpacingSuspended = false;
  syncAlbumGridSpacing();
  if (settlePhotoGrid) {
    const scrollBeforeLayout = $("#content")?.scrollTop;
    applyPhotoGridLayouts({ preserveViewport: false, syncWindow: false });
    photoGridLastWidth = photoLayoutGrids()[0]?.clientWidth ?? -1;
    const content = $("#content");
    if (content && Number.isFinite(motion.targetScrollTop)) {
      // 动画中用户滚动的距离应保留，避免结束时把视口拉回旧位置。
      const delta = (scrollBeforeLayout ?? motion.startScrollTop) - motion.startScrollTop;
      content.scrollTop = motion.targetScrollTop + delta;
    }
    syncVirtualPhotoGridWindowNow();
    scheduleVisibleGalleryImageSweep();
    railLayoutCache = null;
  }
  // A reversal must retain the live CSS transitions until the new target is set.
  if (settlePhotoGrid || sidebarCollapseMode !== "covers") {
    document.documentElement.classList.remove("sidebar-rail-motion-active");
  }
  if (settlePhotoGrid && galleryZoomPending) queueMicrotask(drainGalleryZoom);
}

/* 整个相簿栏向左收到只剩切换图标；列表、标题和底栏一起淡出。
   栏体宽度负责推 / 拉，主内容区自然补上腾出来的空间。 */
function setSidebarRailCollapsed(collapsed, { animate = true } = {}) {
  const sidebar = $("#sidebar");
  const reducedMotion =
    !animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!collapsed) {
    clearSidebarHoverPeekTimers();
    sidebarHoverPeekOpen = false;
    sidebar.classList.remove(
      "is-rail-hover-peek-open",
      "is-rail-hover-peek-ready",
    );
  }
  if (collapsed) sidebarHoverPeekSuppressed = true;
  const syncMapRailStates = (motion = false) => {
    syncLocationsMapRailState(sidebarRailCollapsed);
    syncAlbumMapRailState(sidebarRailCollapsed, { motion });
  };
  /* 收起前把鼠标停留过的相簿行固定为悬浮态，随后跟列表一起慢速淡出。 */
  if (!collapsed && railRememberedHoverId != null)
    applySidebarRailHoverMemory();
  const interrupted = !!railMotion;
  const visualStart = interrupted ? captureRailItems() : null;
  finishRailMotion({ settlePhotoGrid: reducedMotion });
  sidebarRailCollapsed = !!collapsed;
  albumGridSpacingSuspended = !reducedMotion;
  /* 先同步相簿地图内部画布的目标位置和移动时长，再切换父页面侧栏；
     两侧从同一个绘制帧启动，地图与侧栏边缘保持连续。 */
  syncMapRailStates(!reducedMotion);
  document.documentElement.classList.toggle(
    "sidebar-rail-is-collapsed",
    sidebarRailCollapsed,
  );
  /* 地图里的“显示地图按钮”关闭后，只有相簿栏已经收起时，
     左上角切换按钮才进入靠近显示模式；相簿栏展开时必须始终可点。 */
  syncLocationsMapRailVisibility();
  if (sidebarRailCollapsed && !showLocationMapButtons) {
    hideLocationsMapRail();
  }
  // 等侧栏开始改变宽度后，同步地图两侧按钮。
  requestAnimationFrame(() => syncMapRailStates(!reducedMotion));

  if (reducedMotion) {
    railLayoutCache = null;
    sidebar.classList.toggle("is-rail-collapsed", sidebarRailCollapsed);
    sidebar.classList.remove("is-rail-animating");
    syncAlbumGridSpacing();
    photoGridLastWidth = -1;
    applyPhotoGridLayouts();
    syncMapRailStates();
  } else {
    /* 测量目标网格会造成一次同步重排，先进入保护态，避免观察器把
       当前可见缩略图当成离屏内容卸载，也避免底部格子在首帧闪空。 */
    document.documentElement.classList.add("sidebar-rail-motion-active");
    cancelAlbumWheelScroll();
    let start;
    let target;
    if (interrupted && railLayoutCache) {
      /* 连点时不能再量一次目标：那会把栏体宽度临时归零，产生闪跳。
         直接复用上一次已经量好的两端布局，并从当前可见位置接着走。 */
      start = visualStart;
      target = railLayoutCache[sidebarRailCollapsed ? "collapsed" : "expanded"];
    } else {
      syncVirtualPhotoGridWindowNow({
        extraRowsBelow: RAIL_VIRTUAL_EXTRA_ROWS,
      });
      start = captureRailItems();
      target = measureRailTarget(sidebarRailCollapsed);
      railLayoutCache = {
        [sidebarRailCollapsed ? "expanded" : "collapsed"]: start,
        [sidebarRailCollapsed ? "collapsed" : "expanded"]: target,
      };
    }
    /* 成列坐标已经写成绝对定位。动画期间先暂停 ResizeObserver 的
       逐帧重算，让 Web Animations 把它们连续送到刚量好的目标；
       动画结束后再落到同一份最终布局，避免最后一帧回弹。 */
    photoGridLayoutSuspended = true;
    const grids = freezeRailGrids();
    prepareRailTargetItems(start, target);
    const base = captureRailItems({ include: target.items });
    // Grouped views, maps and mixed grids also have in-flow headers.
    const fixedViewport = !hoverExpandSidebar && grids.length === 1 && grids[0].anchor &&
      grids[0].grid.matches("#content > .photo-grid:only-child") &&
      !document.body.classList.contains("filmstrip-view-mode");
    sidebar.classList.toggle("rail-fixed-viewport", fixedViewport);

    sidebar.classList.toggle("is-rail-collapsed", sidebarRailCollapsed);
    /* 收 / 推的整段时间里先停用分界线，避免它跟着右边缘扫过
       左上角切换图标，也避免动画中途误抓到宽度。 */
    sidebar.classList.add("is-rail-animating");
    const images = new Set();
    for (const snapshot of [start, target]) {
      for (const [key, item] of snapshot.items) {
        if (key.startsWith("tile:") && item.el.isConnected) images.add(item.el);
      }
    }
    for (const tile of images) loadGalleryWindowImage(tile);
    /* 外壳、淡变和卡片补位保持同一段时长，连点时也能从当前帧连续接上。 */
    // CSS 反转会自动缩短过渡，照片也按栏宽的实际时长走完。
    const widthTransition = sidebar.getAnimations().find(
      (animation) => animation.transitionProperty === "width",
    );
    const widthMs = widthTransition?.effect?.getComputedTiming().duration;
    const duration = Number.isFinite(widthMs) ? widthMs : NAV_MOVE_MS;
    if (duration <= 0) sidebar.classList.remove("is-rail-animating");
    const timeline = animateRailTimeline(start.timeline, target.timeline, duration);
    const animations = animateRailItems(start, base, target, duration);
    const divider = fixedViewport
      ? animateRailViewport(start, target, duration, animations) : null;
    const motion = {
      divider,
      timeline,
      animations,
      grids,
      startScrollTop: base.scrollTop,
      targetScrollTop: target.scrollTop,
      timer: 0,
    };
    railMotion = motion;
    const settle = () => {
      if (railMotion !== motion) return;
      finishRailMotion();
      sidebar.classList.remove("is-rail-animating");
      syncMapRailStates();
      syncSidebarHoverPeekMode();
    };
    // 照片共用一条时间线。等栏宽和同批照片都到位再交还布局，
    // 快速反向时旧动画的完成回调不能结束新动画。
    const clocks = [widthTransition, timeline, animations[0]].filter(Boolean);
    if (clocks.length) {
      Promise.allSettled(clocks.map((animation) => animation.finished)).then(settle);
    }
    motion.timer = setTimeout(settle, duration + (clocks.length ? 500 : 30));
  }
  if (reducedMotion) syncSidebarHoverPeekMode();
  syncSidebarRailInteractionState();
  syncSidebarRailButtonState();
}

// The list clips overflow, so place the label outside its scroll container.
const sidebarTip = document.createElement("div");
sidebarTip.className = "sidebar-cover-tip";
sidebarTip.setAttribute("aria-hidden", "true");
sidebarTip.hidden = true;
const sidebarTipLabel = document.createElement("span");
sidebarTip.append(sidebarTipLabel);
document.body.append(sidebarTip);
let sidebarTipGapTimer;
function hideSidebarTip() {
  clearTimeout(sidebarTipGapTimer);
  sidebarTip.classList.remove("is-following");
  sidebarTip.hidden = true;
}
$("#sidebar").addEventListener("pointerover", (event) => {
  const sidebar = $("#sidebar");
  if (sidebarCollapseMode !== "covers" || !sidebarRailCollapsed || event.buttons ||
      sidebar.classList.contains("is-rail-animating")) return;
  const row = event.target.closest(".nav-item, #trashNavBtn");
  const label = row?.querySelector(".nav-label, .sidebar-trash-label");
  if (!label || row.contains(event.relatedTarget)) return;
  const rect = row.getBoundingClientRect();
  clearTimeout(sidebarTipGapTimer);
  sidebarTip.classList.toggle("is-following", !sidebarTip.hidden);
  sidebarTipLabel.textContent = label.textContent.trim();
  sidebarTip.style.left = sidebar.getBoundingClientRect().right + 8 + "px";
  sidebarTip.hidden = false;
  const edge = sidebarTip.offsetHeight / 2 + 8;
  const center = rect.top + rect.height / 2;
  const top = Math.max(edge, Math.min(innerHeight - edge, center));
  sidebarTip.style.top = top + "px";
  setFrostedBubbleShape(sidebarTip, center - top);
  row.addEventListener("pointerleave", (leave) => {
    // Bridge the narrow gap between rows without delaying exits from the rail.
    const next = leave.relatedTarget;
    if (!(next instanceof Element) || !sidebar.contains(next)) return hideSidebarTip();
    if (next.closest(".nav-item, #trashNavBtn")) return;
    sidebarTipGapTimer = setTimeout(hideSidebarTip, 55);
  }, { once: true });
});
$("#sidebar").addEventListener("pointerleave", hideSidebarTip);
$("#sidebarList").addEventListener("scroll", hideSidebarTip, { passive: true });
document.addEventListener("pointerdown", hideSidebarTip, true);
window.addEventListener("blur", hideSidebarTip);

function toggleSidebarRail() {
  if (contextMenuOpen || !$("#viewer").hidden) return;
  if (hoverExpandSidebar) {
    syncSidebarRailButtonState();
    return;
  }
  /* 以界面上的实际状态为准，避免热刷新或中断动画后变量与 DOM 不同步，
     导致点击像是在“收起”但实际又把状态算回展开。 */
  const currentlyCollapsed =
    $("#sidebar").classList.contains("is-rail-collapsed");
  const nextCollapsed = !currentlyCollapsed;
  setSidebarRailCollapsed(nextCollapsed);
  writeSidebarRailCollapsed(nextCollapsed);
}

let sidebarRailPressHandled = false;

function handleSidebarRailPress(event) {
  if (event.button !== 0) return;
  const button =
    event.target instanceof Element
      ? event.target.closest("#sidebarRailBtn")
      : null;
  if (!button) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (sidebarRailPressHandled) return;
  sidebarRailPressHandled = true;
  /* 先安排解锁再执行动画。即便布局阶段抛错，也不会把下一帧的点击
     永久吞掉，用户仍可再次开合相簿栏。 */
  window.setTimeout(() => {
    sidebarRailPressHandled = false;
  }, 0);
  toggleSidebarRail();
}

/* pointerdown 和 mousedown 都监听：前者更及时，后者兜底旧版 Chromium /
   窗口拖动层只派发鼠标事件的情况。随后产生的 click 不再重复切换。 */
document.addEventListener("pointerdown", handleSidebarRailPress, true);
document.addEventListener("mousedown", handleSidebarRailPress, true);
$("#sidebarRailBtn").addEventListener("click", (event) => {
  if (event.detail !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  toggleSidebarRail();
});

document.addEventListener(
  "pointermove",
  (event) => {
    sidebarHoverPointerX = event.clientX;
    sidebarHoverPointerY = event.clientY;
    if (!hoverExpandSidebar || !sidebarRailCollapsed) return;
    if (sidebarHoverPointerFrame) return;
    sidebarHoverPointerFrame = requestAnimationFrame(() => {
      sidebarHoverPointerFrame = 0;
      if (!hoverExpandSidebar || !sidebarRailCollapsed) return;
      const near = sidebarHoverPeekPointerNear();
      if (!near) sidebarHoverPeekSuppressed = false;
      if (!sidebarHoverPeekInteractionAllowed()) {
        scheduleSidebarHoverPeekClose();
        return;
      }
      if (near && !sidebarHoverPeekSuppressed) {
        scheduleSidebarHoverPeekOpen();
      } else {
        scheduleSidebarHoverPeekClose();
      }
    });
  },
  { passive: true },
);

document.addEventListener("pointerleave", () => {
  scheduleSidebarHoverPeekClose();
});
$("#sidebar").addEventListener("pointerleave", (event) => {
  if (!sidebarHoverPeekOpen) return;
  const next = event.relatedTarget;
  if (
    next instanceof Element &&
    next.closest("#sidebarRailBtn, .sidebar-hover-edge")
  ) {
    return;
  }
  /* 指针直接进入地图等 iframe 时，父页面收不到后续 pointermove。
     清掉旧坐标，让离开计时器能够正常完成收起。 */
  sidebarHoverPointerX = Number.NaN;
  sidebarHoverPointerY = Number.NaN;
  scheduleSidebarHoverPeekClose();
});

window.addEventListener("blur", () => {
  scheduleSidebarHoverPeekClose();
});

function handleSidebarHoverPeekFocus(target) {
  if (
    !(target instanceof Element) ||
    (!target.closest("#sidebar") &&
      target !== $("#sidebarRailBtn") &&
      target !== $("#sidebarHoverEdge"))
  ) {
    return;
  }
  if (!sidebarHoverPeekInteractionAllowed()) return;
  window.clearTimeout(sidebarHoverCloseTimer);
  sidebarHoverCloseTimer = 0;
  openSidebarHoverPeek();
}

document.addEventListener("focusin", (event) => {
  handleSidebarHoverPeekFocus(event.target);
});
document.addEventListener("focusout", (event) => {
  if (
    !(event.target instanceof Element) ||
    (!event.target.closest("#sidebar") &&
      event.target !== $("#sidebarRailBtn") &&
      event.target !== $("#sidebarHoverEdge"))
  ) {
    return;
  }
  requestAnimationFrame(() => {
    if (!sidebarHoverPeekFocusInside()) scheduleSidebarHoverPeekClose();
  });
});

/* 拖动分界线调侧边栏宽度，右边网格会自动重排 */
(function initResizer() {
  const bar = $("#sidebar");
  const handle = $("#sidebarResizer");
  const MIN = 228;
  const MAX = () => Math.min(560, Math.round(window.innerWidth * 0.6));
  let frozenGrids = [];
  const setSidebarVisibleWidth = (width) => {
    document.documentElement.style.setProperty(
      "--sidebar-visible-width",
      `${width}px`,
    );
    syncLocationsMapRailState();
    syncAlbumMapRailState();
  };
  /* 每次打开相簿都从最窄宽度开始；拖动只改变这次打开时的宽度，不再记住上次的尺寸 */
  bar.style.setProperty("--sidebar-current", `${MIN}px`);
  setSidebarVisibleWidth(MIN);
  localStorage.removeItem("album-sidebar-width");

  const albumCardGrids = () =>
    document.querySelectorAll("#content .album-grid");

  // 拖动期间保留原来的分行和列数，松手后只计算一次最终布局。
  const startPhotoResize = () => {
    if (photoGridLayoutSuspended || !photoLayoutGrids().length) return null;
    cancelAlbumWheelScroll();
    syncVirtualPhotoGridWindowNow({ extraRowsBelow: RAIL_VIRTUAL_EXTRA_ROWS });
    const grids = photoLayoutGrids().map(grid => ({
      grid,
      width: grid.getBoundingClientRect().width,
      previousWidth: grid.style.width,
      previousZoom: grid.style.zoom,
      columns: grid.style.gridTemplateColumns,
      tracks: grid.classList.contains("photo-layout-measured")
        ? null : getComputedStyle(grid).gridTemplateColumns,
    })).filter(item => item.width > 0);
    if (!grids.length) return null;
    const anchor = capturePhotoViewportAnchor();
    const content = $("#content");
    const tile = anchor && content.querySelector(
      '.photo-grid .tile[data-index="' + anchor.index + '"]',
    );
    photoGridLayoutSuspended = true;
    for (const { grid, width, tracks } of grids) {
      grid.style.width = width + "px";
      if (tracks && tracks !== "none") grid.style.gridTemplateColumns = tracks;
    }
    return {
      resize(delta) {
        for (const { grid, width } of grids) {
          grid.style.zoom = Math.max(1, width + delta) / width;
        }
        if (tile?.isConnected) {
          content.scrollTop += tile.getBoundingClientRect().top -
            content.getBoundingClientRect().top - anchor.offset;
        }
      },
      finish() {
        const before = capturePhotoGridPositions();
        for (const { grid, previousWidth, previousZoom, columns } of grids) {
          grid.style.zoom = previousZoom;
          grid.style.width = previousWidth;
          grid.style.gridTemplateColumns = columns;
        }
        photoGridLayoutSuspended = false;
        photoGridLastWidth = photoLayoutGrids()[0]?.clientWidth ?? -1;
        applyPhotoGridLayouts({ animate: true, before });
      },
    };
  };

  const freezeContentGrids = () => {
    frozenGrids = [...albumCardGrids()].map((grid) => ({
      grid,
      previous: grid.style.gridTemplateColumns,
    }));
    for (const { grid } of frozenGrids) {
      const columns = getComputedStyle(grid).gridTemplateColumns;
      if (columns && columns !== "none")
        grid.style.gridTemplateColumns = columns;
    }
  };

  const releaseContentGrids = () => {
    if (!frozenGrids.length) return;
    const before = captureContentLayout();
    for (const { grid, previous } of frozenGrids) {
      grid.style.gridTemplateColumns = previous;
    }
    frozenGrids = [];
    animateContentReflow(before);
  };

  const apply = (px) => {
    const width = Math.max(MIN, Math.min(MAX(), Math.round(px)));
    bar.style.setProperty("--sidebar-current", `${width}px`);
    setSidebarVisibleWidth(width);
    return width;
  };

  handle.addEventListener("pointerdown", (e) => {
    /* 顶栏与侧栏表头的分界线以上不参与宽度调整；
        拖动热区本身也从这条线下方开始。 */
    if (e.clientY < $(".toolbar").getBoundingClientRect().bottom) return;
    e.preventDefault();
    if (!e.isPrimary || e.button !== 0 || document.body.classList.contains("resizing")) return;
    handle.setPointerCapture(e.pointerId);
    const initialWidth = bar.getBoundingClientRect().width;
    const photos = startPhotoResize();
    freezeContentGrids();
    document.body.classList.add("resizing");
    let frame = 0;
    let x = e.clientX;
    const update = () => {
      frame = 0;
      const width = apply(initialWidth + x - e.clientX);
      photos?.resize(initialWidth - width);
    };
    const onMove = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      x = ev.clientX;
      if (!frame) frame = requestAnimationFrame(update);
    };
    const onUp = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      handle.removeEventListener("lostpointercapture", onUp);
      if (frame) cancelAnimationFrame(frame);
      if (ev.type === "pointerup") x = ev.clientX;
      update();
      document.body.classList.remove("resizing");
      photos?.finish();
      releaseContentGrids();
      ev.preventDefault();
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
    handle.addEventListener("lostpointercapture", onUp);
  });
})();

/* --------------------------- 选文件夹 / 扫描 --------------------------- */

async function refreshState() {
  const data = await api("/api/state");
  applyState(data);
  return data;
}

const COVER_PRELOAD_CONCURRENCY = 8;

async function preloadImageUrls(
  urls,
  { timeout = 5000, concurrency = 8, onLoaded = null } = {},
) {
  const queue = [...new Set(urls || [])];
  if (!queue.length) return;
  let next = 0;
  const workerCount = Math.min(
    queue.length,
    Math.max(1, Math.min(COVER_PRELOAD_CONCURRENCY, Number(concurrency) || 1)),
  );
  const loadOne = (url) =>
    new Promise((resolve) => {
      const img = new Image();
      let settled = false;
      let timer = null;
      const done = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      img.onload = () => {
        /* onload 只代表资源到了；decode 完再换界面，插入时才是已经能画的图。 */
        const loaded = img.decode
          ? img.decode().catch(() => {})
          : Promise.resolve();
        loaded.then(() => {
          if (settled) return;
          try {
            onLoaded?.(img, url);
          } catch {}
          done();
        });
      };
      img.onerror = done;
      img.src = url;
      timer = setTimeout(done, timeout);
    });
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (next < queue.length) await loadOne(queue[next++]);
    }),
  );
}

/* 切换图库前先把新库首屏的 48px 预览真正解码好，并把节点交给 L0 池。
   这样新网格第一次挂进 DOM 时可以直接接回已解码节点，不会先画一排灰骨架。 */
const FIRST_SCREEN_LOW_RES_PREVIEW_MIN = 36;
const FIRST_SCREEN_LOW_RES_PREVIEW_MAX = 240;
const FIRST_SCREEN_LOW_RES_PREVIEW_TIMEOUT_MS = 1800;

function firstScreenLowResPreviewLimit() {
  const range = galleryViewportIndexRange();
  const visibleCount = range ? range.last - range.first + 1 : 0;
  return Math.min(
    FIRST_SCREEN_LOW_RES_PREVIEW_MAX,
    Math.max(FIRST_SCREEN_LOW_RES_PREVIEW_MIN, visibleCount * 2),
  );
}

async function preloadFirstScreenLowResPreviews(
  items,
  limit = firstScreenLowResPreviewLimit(),
) {
  const urls = (items || [])
    .slice(0, limit)
    .filter(Boolean)
    .map((item) => thumbLowResUrl(item));
  if (!urls.length) return;
  await preloadImageUrls(urls, {
    timeout: FIRST_SCREEN_LOW_RES_PREVIEW_TIMEOUT_MS,
    concurrency: 8,
    onLoaded: (img, url) => thumbLowResKeep(url, img),
  });
}

async function prepareLibraryFirstScreen() {
  const seq = navSelectionSeq;
  const root = state.activeRootId;
  const data = await api("/api/library/items");
  if (seq !== navSelectionSeq || root !== state.activeRootId) return false;
  cacheCollectionData("library", "", data);
  state.album = null;
  state.albumItemsRaw = Array.isArray(data.items) ? data.items : [];
  state.albumItems = sortLibraryAlbumItems();
  state.items = visibleAlbumItems();
  await preloadFirstScreenLowResPreviews(state.items);
  if (seq !== navSelectionSeq || root !== state.activeRootId) return false;
  void loadGalleryAtlasPage(0, state.items);
  return true;
}

/* 后台刷新完成后，先把新封面装进浏览器缓存，再换界面。
   这样从「上次的封面」切到「当前封面」时不会经过一排空白格。 */
async function preloadCoverThumbs(payload) {
  const version = payload.coverEpoch || payload.scan?.finishedAt || 0;
  const urls = (payload.albums || []).flatMap((album) =>
    (album.coverIds || []).flatMap((id) => {
      const coverVersion = album.coverVersions?.[id] || version;
      return [
        thumbUrlAt(id, 200, "cover", coverVersion),
        thumbUrlAt(id, 400, "cover", coverVersion),
      ];
    }),
  );
  await preloadImageUrls(urls, { timeout: 5000 });
}

const coverKeyOf = (album) =>
  (album?.coverIds || [])
    .map((id) => `${id}:${album.coverVersions?.[id] || ""}`)
    .join("|");

/* 移动、复制、添加项目后，只有封面真的换了的相簿需要重新等图。
   先把新封面装进浏览器缓存，再换 DOM，侧栏和相簿卡片就不会闪空。 */
async function preloadChangedCoverThumbs(beforeAlbums, payload) {
  const before = new Map(
    (beforeAlbums || []).map((album) => [album.id, coverKeyOf(album)]),
  );
  const urls = new Set();
  for (const album of payload?.albums || []) {
    if (before.get(album.id) === coverKeyOf(album)) continue;
    for (const id of album.coverIds || []) {
      const version = album.coverVersions?.[id] || payload.coverEpoch || 0;
      urls.add(thumbUrlAt(id, 200, "cover", version));
      urls.add(thumbUrlAt(id, 400, "cover", version));
    }
  }
  if (!urls.size) return;
  await preloadImageUrls(urls, { timeout: 1200 });
}

