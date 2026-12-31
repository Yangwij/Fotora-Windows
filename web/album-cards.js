function albumRow(album, level) {
  const isActive = album.id === state.activeId;
  const active = isActive ? " is-active" : "";
  const open = state.expanded.has(album.id);
  const albumEmpty = usesEmptyAlbumIcon(album);
  const unfiled = isUnfiledAlbum(album);
  const parentId = album.parentId ?? (hideAllAlbumsCard ? "" : "all");
  const treeLevel = hideAllAlbumsCard ? level + 1 : level + 2;
  const cover = unfiled
    ? `<span class="thumb t1 thumb-unfiled">${ICON_UNFILED}</span>`
    : album.coverIds.length
      ? `<span class="thumb t1"><img src="${coverThumbUrl(
          album.coverIds[0],
          200,
          album.coverVersions?.[album.coverIds[0]],
        )}" alt="" loading="lazy" draggable="false"></span>`
      : albumEmpty
        ? `<span class="thumb t1 thumb-album-empty">${ICON_EMPTY_ALBUM}</span>`
        : `<span class="thumb t1 thumb-empty"></span>`;
  const chevron =
    album.childCount > 0
      ? `<button class="nav-chevron${open ? " open" : ""}" data-toggle="${album.id}"
         type="button" tabindex="-1" aria-hidden="true"
         aria-label="展开 / 收起子相簿" aria-expanded="${open}">${ICON_CHEVRON}</button>`
      : "";
  return `<div class="nav-item${active}" data-id="${album.id}"
    data-parent-id="${parentId}" role="treeitem" aria-level="${treeLevel}"
    aria-selected="${isActive}"${isActive ? ' aria-current="page"' : ""}
    ${album.childCount > 0 ? `aria-expanded="${open}"` : ""} tabindex="-1"
    style="--level:${level}">
    ${cover}<span class="nav-label">${esc(albumDisplayName(album))}</span>${chevron}</div>`;
}

function albumRows(list, level) {
  let html = "";
  for (const album of list) {
    html += albumRow(album, level);
    if (state.expanded.has(album.id)) {
      html += `<div class="nav-children" data-children-of="${album.id}" role="group">
        <div class="nav-children-inner">${albumRows(
          childrenOf(album.id),
          level + 1,
        )}</div>
      </div>`;
    }
  }
  return html;
}

/* 展开 / 收起时让子相簿从一级相簿底下「推」出来：
   外层只负责把高度从 0 撑开，里面的行稍稍靠上起步、跟着露出来。
   这样被点的那一行和整个列表的起点都不动，下面的相簿会被顺带推开。 */
const NAV_MOVE_MS = 360;
const NAV_CHEVRON_MS = 330;
const NAV_MOVE_Y = 10;
/* 整棵相簿树要真的往「所有相簿」卡片里走一截，不能只在卡片外面淡掉。 */
const ALL_ALBUMS_MOVE_Y = 26;
/* 一级相簿下显示的是更窄、更小的二级相簿，位移不能沿用整棵树的 26px。 */
const FIRST_LEVEL_CHILD_MOVE_Y = 20;
const NAV_EASE_POINTS = [0.33, 0.18, 0.22, 1];
const NAV_EASE = `cubic-bezier(${NAV_EASE_POINTS.join(", ")})`;
let navAnimSeq = 0;

function firstLevelEdgeMotion() {
  const rootStyle = getComputedStyle(document.documentElement);
  const gap = parseFloat(rootStyle.getPropertyValue("--nav-row-gap")) || 2;
  const tuck = parseFloat(rootStyle.getPropertyValue("--nav-child-tuck")) || 3;
  return {
    closed: `${-gap}px`,
    open: `${-(gap + tuck)}px`,
  };
}

const navGroupEl = (id) =>
  $(`#sidebarList .nav-children[data-children-of="${id}"]`);
const libraryPickerGroupEl = () =>
  $("#sidebarList .nav-library-picker[data-library-picker]");
const allAlbumsGroupEl = () => $("#sidebarList .nav-albums[data-all-albums]");
const favoritesNavGroupEl = () =>
  $("#sidebarList .nav-favorites[data-favorites-album]");

function compactLibraryPath(value, maxLength = 20) {
  const path = String(value || "");
  if (path.length <= maxLength) return path;
  const separator = path.includes("\\") ? "\\" : "/";
  const parts = path.split(/[\\/]+/).filter(Boolean);
  const drive = path.match(/^([A-Za-z]:)[\\/]/)?.[1];
  const prefix = drive ? `${drive}${separator}…${separator}` : `…${separator}`;
  const twoLevels = `${prefix}${parts.slice(-2).join(separator)}`;
  if (twoLevels.length <= maxLength) return twoLevels;
  return `${prefix}${parts.at(-1) || ""}`;
}

function libraryPickerInnerHTML() {
  const rows = state.roots.length
    ? state.roots
        .map((root) => {
          const current = Number(root.id) === Number(state.activeRootId);
          const unavailable = root.available === false;
          const path = String(root.path || root.name || "未知路径");
          const pathLabel = compactLibraryPath(path);
          return `<button class="nav-library-choice${current ? " is-current-root" : ""}${unavailable ? " is-unavailable" : ""}"
            type="button" data-sidebar-root-choice="${root.id}" data-parent-id="library"
            role="treeitem" aria-level="2" aria-selected="${current}"
            ${current ? 'aria-current="page"' : ""} tabindex="-1"
            aria-label="${esc(path)}${unavailable ? "，目录不可用" : ""}"
            aria-disabled="${unavailable}">
            <span class="nav-library-path" dir="ltr">${esc(pathLabel)}</span>
          </button>`;
        })
        .join("")
    : `<div class="nav-library-empty">还没有导入图库</div>`;
  return `<div class="nav-library-choice-list" role="group" aria-label="图库列表">${rows}</div>
    <button class="nav-library-import" type="button" role="treeitem"
      aria-level="2" data-parent-id="library" tabindex="-1"
      data-sidebar-library-import aria-label="导入图库（Alt+D）">
      <span class="nav-library-import-glyph">${ICON_LIBRARY_IMPORT}</span>
      <span class="nav-library-import-label">导入图库</span>
    </button>`;
}

function libraryPickerMarkup({ animating = false } = {}) {
  return `<div class="nav-library-picker${animating ? " is-animating" : ""}"
    data-library-picker${animating ? ' style="height:0px"' : ""}>
    <div class="nav-library-picker-inner">${libraryPickerInnerHTML()}</div>
  </div>`;
}

function navChevronAngle(el) {
  if (!el) return 0;
  const transform = getComputedStyle(el).transform;
  if (!transform || transform === "none") return 0;
  const matrix = new DOMMatrixReadOnly(transform);
  return (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI;
}

function animateDisclosureChevron(el, from, to, easing = NAV_EASE) {
  if (!el) return;
  el.getAnimations().forEach((anim) => anim.cancel());
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    el.style.removeProperty("transform");
    return;
  }
  el.animate(
    [{ transform: `rotate(${from}deg)` }, { transform: `rotate(${to}deg)` }],
    {
      duration: NAV_CHEVRON_MS,
      easing,
      fill: "forwards",
    },
  );
}

function animateNavChevron(id, from, to, easing = NAV_EASE) {
  animateDisclosureChevron(
    $(`#sidebarList .nav-chevron[data-toggle="${id}"]`),
    from,
    to,
    easing,
  );
}

function animateNavPanelOpen(
  group,
  seq,
  moveY = NAV_MOVE_Y,
  edgeMotion = null,
  afterOpen = null,
) {
  if (!group) return;
  group.__navMotionSeq = seq;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    group.style.height = "";
    if (edgeMotion) group.style.removeProperty("margin-top");
    group.classList.remove("is-animating");
    scheduleTrashCardOverlapCheck();
    afterOpen?.();
    return;
  }

  const inner = group.firstElementChild;
  const fullHeight = inner ? inner.offsetHeight : group.scrollHeight;
  const rows = [...group.querySelectorAll(".nav-item")];

  group.classList.add("is-animating");
  group.style.height = "0px";
  if (edgeMotion) group.style.marginTop = edgeMotion.open;
  const heightAnim = group.animate(
    [{ height: "0px" }, { height: `${fullHeight}px` }],
    {
      duration: NAV_MOVE_MS,
      easing: NAV_EASE,
    },
  );

  rows.forEach((row) => {
    row.animate(
      [
        { transform: `translate3d(0, -${moveY}px, 0)` },
        { transform: "translate3d(0, 0, 0)" },
      ],
      {
        duration: NAV_MOVE_MS,
        easing: NAV_EASE,
        fill: "backwards",
      },
    );
  });
  if (edgeMotion) {
    group.animate(
      [{ marginTop: edgeMotion.closed }, { marginTop: edgeMotion.open }],
      {
        duration: NAV_MOVE_MS,
        easing: NAV_EASE,
      },
    );
  }

  heightAnim.onfinish = () => {
    if (group.__navMotionSeq !== seq || !group.isConnected) return;
    group.style.height = "";
    if (edgeMotion) group.style.removeProperty("margin-top");
    group.classList.remove("is-animating");
    scheduleTrashCardOverlapCheck();
    afterOpen?.();
  };
}

function animateNavPanelClose(
  group,
  seq,
  afterClose,
  moveY = NAV_MOVE_Y,
  edgeMotion = null,
) {
  if (!group) {
    afterClose();
    scheduleTrashCardOverlapCheck();
    return;
  }
  group.__navMotionSeq = seq;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    afterClose();
    scheduleTrashCardOverlapCheck();
    return;
  }

  const fromHeight = group.getBoundingClientRect().height;
  const rows = [...group.querySelectorAll(".nav-item")];

  group.classList.add("is-animating");
  group.style.height = `${fromHeight}px`;
  if (edgeMotion) group.style.marginTop = edgeMotion.closed;
  /* 收回沿用展开的前快后慢曲线，位移距离仍由同一个 moveY 决定。 */
  const heightAnim = group.animate(
    [{ height: `${fromHeight}px` }, { height: "0px" }],
    {
      duration: NAV_MOVE_MS,
      easing: NAV_EASE,
      /* 结束后先保持 0 高度，等移除容器，避免最后一帧闪回完整高度。 */
      fill: "forwards",
    },
  );

  rows.forEach((row) => {
    row.animate(
      [
        { transform: "translate3d(0, 0, 0)" },
        { transform: `translate3d(0, -${moveY}px, 0)` },
      ],
      {
        duration: NAV_MOVE_MS,
        easing: NAV_EASE,
        fill: "forwards",
      },
    );
  });
  if (edgeMotion) {
    group.animate(
      [{ marginTop: edgeMotion.open }, { marginTop: edgeMotion.closed }],
      {
        duration: NAV_MOVE_MS,
        easing: NAV_EASE,
        fill: "forwards",
      },
    );
  }

  heightAnim.onfinish = () => {
    if (group.__navMotionSeq !== seq || !group.isConnected) return;
    afterClose();
    scheduleTrashCardOverlapCheck();
  };
}

function animateNavGroupOpen(id, seq, moveY = NAV_MOVE_Y, edgeMotion = null) {
  animateNavPanelOpen(navGroupEl(id), seq, moveY, edgeMotion);
}

let favoritesNavMotion = null; /* 'opening' / 'closing' */
let favoritesNavDirty = false;
let libraryPickerMotion = null; /* 'opening' / 'closing' */
let libraryPickerDirty = false;

function animateFavoritesNavOpen(group) {
  if (!group) return;
  if (favoritesNavMotion === "opening") return;
  const seq = ++navAnimSeq;
  favoritesNavMotion = "opening";
  animateNavPanelOpen(group, seq, ALL_ALBUMS_MOVE_Y, null, () => {
    favoritesNavMotion = null;
    if (favoritesNavDirty) {
      favoritesNavDirty = false;
      renderSidebar();
    }
  });
}

function animateFavoritesNavClose() {
  const group = favoritesNavGroupEl();
  if (!group) return false;
  /* 收回过程中若侧栏再次更新，不要用完整 DOM 立刻替换掉正在收口的行。 */
  if (favoritesNavMotion === "closing") return true;

  const seq = ++navAnimSeq;
  favoritesNavMotion = "closing";
  animateNavPanelClose(
    group,
    seq,
    () => {
      group.remove();
      favoritesNavMotion = null;
      favoritesNavDirty = false;
      /* 动画期间可能刚切过其他视图；收完后再同步一次当前选中行。 */
      renderSidebar();
    },
    ALL_ALBUMS_MOVE_Y,
  );
  return true;
}

function animateNavGroupClose(
  id,
  seq,
  moveY = NAV_MOVE_Y,
  removeGroupOnly = false,
  edgeMotion = null,
) {
  const group = navGroupEl(id);
  animateNavPanelClose(
    group,
    seq,
    () => {
      if (state.expanded.has(id)) return;
      if (removeGroupOnly) group?.remove();
      else renderSidebar();
    },
    moveY,
    edgeMotion,
  );
}

function toggleSidebarGroup(id) {
  const seq = ++navAnimSeq;
  const toggle = $(`#sidebarList .nav-chevron[data-toggle="${id}"]`);
  const row = toggle?.closest(".nav-item");
  const open = !state.expanded.has(id);
  const fromAngle = navChevronAngle(toggle);
  const firstLevel = Number(row?.style.getPropertyValue("--level") || 0) === 0;
  const moveY = firstLevel ? FIRST_LEVEL_CHILD_MOVE_Y : NAV_MOVE_Y;
  const edgeMotion = firstLevel ? firstLevelEdgeMotion() : null;

  if (open) {
    state.expanded.add(id);
    row?.setAttribute("aria-expanded", "true");
    if (firstLevel && row) {
      /* 一级相簿与「所有相簿」一样原地插入子树，不重建整条侧栏。 */
      navGroupEl(id)?.remove();
      row.insertAdjacentHTML(
        "afterend",
        `<div class="nav-children is-first-level is-animating"
        data-children-of="${id}" role="group" style="height:0px;margin-top:${edgeMotion.closed}">
        <div class="nav-children-inner">${albumRows(childrenOf(id), 1)}</div>
      </div>`,
      );
      toggle.classList.add("open");
      toggle.setAttribute("aria-expanded", "true");
    } else {
      renderSidebar();
    }
    animateNavChevron(id, fromAngle, 90);
    animateNavGroupOpen(id, seq, moveY, edgeMotion);
    return;
  }

  state.expanded.delete(id);
  row?.setAttribute("aria-expanded", "false");
  if (toggle) {
    toggle.classList.remove("open");
    toggle.setAttribute("aria-expanded", "false");
  }
  animateNavChevron(id, fromAngle, 0);
  animateNavGroupClose(id, seq, moveY, firstLevel, edgeMotion);
}

function toggleAllAlbums() {
  if (hideAllAlbumsCard) return;
  const seq = ++navAnimSeq;
  const toggle = $("#sidebarList [data-all-toggle]");
  const open = !state.allAlbumsOpen;
  const fromAngle = navChevronAngle(toggle);

  state.allAlbumsOpen = open;
  toggle?.closest(".nav-item")?.setAttribute("aria-expanded", String(open));
  if (open) {
    const sections = albumSectionsHTML();
    if (!sections.hasRows) return;
    const allRow = toggle?.closest(".nav-item");
    if (!allRow) return;

    /* 只插入相簿树，不重建整条侧栏：正在悬停的行保持同一个 DOM 节点，
       展开第一帧也不会先以完整高度露出来。 */
    for (const old of document.querySelectorAll(
      "#sidebarList .nav-albums[data-all-albums]",
    )) {
      old.remove();
    }
    allRow.insertAdjacentHTML(
      "afterend",
      `<div class="nav-albums is-animating"
      data-all-albums role="group" style="height:0px">
      <div class="nav-albums-inner">${sections.html}</div>
    </div>`,
    );
    toggle.classList.add("open");
    toggle.setAttribute("aria-expanded", "true");
    toggle.setAttribute("aria-label", `收起${interfaceDisplayName("all")}`);
    animateDisclosureChevron(toggle, fromAngle, 90);
    animateNavPanelOpen(allAlbumsGroupEl(), seq, ALL_ALBUMS_MOVE_Y);
    return;
  }

  /* 「所有相簿」整棵收起时，各一级相簿也一起收起自己的二级相簿，
     再次展开只显示一级相簿。 */
  state.expanded.clear();
  if (toggle) {
    toggle.classList.remove("open");
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-label", `展开${interfaceDisplayName("all")}`);
  }
  animateDisclosureChevron(toggle, fromAngle, 0);
  const group = allAlbumsGroupEl();
  animateNavPanelClose(
    group,
    seq,
    () => {
      group?.remove();
    },
    ALL_ALBUMS_MOVE_Y,
  );
}

function toggleLibraryPicker() {
  return new Promise((resolve) => {
    const seq = ++navAnimSeq;
    const row = $('#sidebarList .nav-item[data-id="library"]');
    if (!row) {
      resolve(false);
      return;
    }
    const toggle = row.querySelector("[data-library-toggle]");
    const open = !state.libraryPickerOpen;
    const fromAngle = navChevronAngle(toggle);
    let settled = false;
    let fallbackTimer = 0;
    const settle = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(fallbackTimer);
      resolve(open);
    };
    fallbackTimer = window.setTimeout(settle, NAV_MOVE_MS + 80);
    state.libraryPickerOpen = open;
    row.setAttribute("aria-expanded", String(open));

    if (open) {
      libraryPickerMotion = "opening";
      libraryPickerGroupEl()?.remove();
      row.insertAdjacentHTML(
        "afterend",
        libraryPickerMarkup({ animating: true }),
      );
      if (toggle) {
        toggle.classList.add("open");
        toggle.setAttribute("aria-expanded", "true");
        toggle.setAttribute("aria-label", "收起图库");
        animateDisclosureChevron(toggle, fromAngle, 90);
      }
      animateNavPanelOpen(
        libraryPickerGroupEl(),
        seq,
        ALL_ALBUMS_MOVE_Y,
        null,
        () => {
          libraryPickerMotion = null;
          settle();
          if (libraryPickerDirty) {
            libraryPickerDirty = false;
            renderSidebar();
          }
        },
      );
      return;
    }

    libraryPickerMotion = "closing";
    if (toggle) {
      toggle.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
      toggle.setAttribute("aria-label", "展开图库");
      animateDisclosureChevron(toggle, fromAngle, 0);
    }
    animateNavPanelClose(
      libraryPickerGroupEl(),
      seq,
      () => {
        libraryPickerGroupEl()?.remove();
        libraryPickerMotion = null;
        settle();
        if (libraryPickerDirty) {
          libraryPickerDirty = false;
          renderSidebar();
        }
      },
      ALL_ALBUMS_MOVE_Y,
    );
  });
}

function albumSectionsHTML() {
  let albumSections = "";
  let hasAlbumRows = false;
  for (const root of state.roots) {
    const albums = visibleTopAlbumsOf(root.id);
    if (albums.length) {
      hasAlbumRows = true;
      albumSections += albumRows(albums, 0);
    }
  }
  return { html: albumSections, hasRows: hasAlbumRows };
}

/* 「最近删除」只在普通相簿实际经过按钮后方时抬起。
   滚动时把密集调用合并到一帧，避免每一行都单独触发布局读取。 */
function syncTrashCardOverlap() {
  trashOverlapFrame = 0;
  const list = $("#sidebarList");
  const button = $("#trashNavBtn");
  if (!list || !button) return;

  const buttonRect = button.getBoundingClientRect();
  const listRect = list.getBoundingClientRect();
  let overlapped = false;
  for (const row of list.querySelectorAll(".nav-item[data-id]")) {
    if (!albumById(row.dataset.id)) continue;
    const rowRect = row.getBoundingClientRect();
    const horizontallyOverlaps =
      rowRect.right > buttonRect.left && rowRect.left < buttonRect.right;
    const verticallyOverlaps =
      rowRect.bottom > buttonRect.top && rowRect.top < buttonRect.bottom;
    const visibleInList =
      rowRect.bottom > listRect.top && rowRect.top < listRect.bottom;
    if (horizontallyOverlaps && verticallyOverlaps && visibleInList) {
      overlapped = true;
      break;
    }
  }
  button.classList.toggle("has-album-under", overlapped);
}

function scheduleTrashCardOverlapCheck() {
  if (trashOverlapFrame) return;
  trashOverlapFrame = requestAnimationFrame(syncTrashCardOverlap);
}

function syncSidebarTitle(value = libraryTitle) {
  const title = $("#sidebarTitle");
  if (!title) return;
  const displayTitle = normalizeLibraryTitle(value);
  title.textContent = displayTitle;
}

function applyLibraryTitle(value) {
  libraryTitle = normalizeLibraryTitle(value);
  syncSidebarTitle();
  try {
    localStorage.setItem(LIBRARY_TITLE_KEY, libraryTitle);
  } catch {}
}

function applyInterfaceNames(value) {
  interfaceNames = normalizeInterfaceNames(value);
  try {
    localStorage.setItem(INTERFACE_NAMES_KEY, JSON.stringify(interfaceNames));
  } catch {}
  syncInterfaceNavigationLabels();
}

function syncUnfiledInterfaceLabels(value = interfaceDisplayName("unfiled")) {
  const displayName = normalizeInterfaceName(
    value,
    DEFAULT_INTERFACE_NAMES.unfiled,
  );
  for (const thumb of document.querySelectorAll(
    "#sidebarList .thumb-unfiled",
  )) {
    const label = thumb.closest(".nav-item")?.querySelector(".nav-label");
    if (!label) continue;
    label.textContent = displayName;
  }
  for (const card of document.querySelectorAll(".album-card[data-album]")) {
    const album = albumById(card.dataset.album);
    if (!isUnfiledAlbum(album)) continue;
    const label = card.querySelector(".card-title");
    if (!label) continue;
    label.textContent = displayName;
  }
  if (isUnfiledAlbum(albumById(state.activeId))) {
    setViewTitle(displayName);
  }
}

function syncInterfaceNavigationLabels() {
  syncSidebarTitle();
  for (const key of Object.keys(DEFAULT_INTERFACE_NAMES)) {
    const label = document.querySelector(
      `#sidebarList [data-id="${key}"] .nav-label`,
    );
    if (!label) continue;
    const displayName = interfaceDisplayName(key);
    label.textContent = displayName;
  }
  const allToggle = document.querySelector("#sidebarList [data-all-toggle]");
  if (allToggle) {
    allToggle.setAttribute(
      "aria-label",
      `${state.allAlbumsOpen ? "收起" : "展开"}${interfaceDisplayName("all")}`,
    );
  }
  syncUnfiledInterfaceLabels();
  if ($("#viewTitle")) syncToolbarForState();
}

const SIDEBAR_TREE_ITEM_SELECTOR =
  ".nav-item[data-id], [data-sidebar-root-choice], [data-sidebar-library-import]";
let sidebarRovingKey = null;

function sidebarTreeItemKey(item) {
  if (!item) return "";
  if (item.matches("[data-sidebar-root-choice]")) {
    return `root:${item.dataset.sidebarRootChoice}`;
  }
  if (item.matches("[data-sidebar-library-import]")) return "library:import";
  return `row:${item.dataset.id}`;
}

function sidebarTreeItems() {
  return [
    ...$("#sidebarList").querySelectorAll(SIDEBAR_TREE_ITEM_SELECTOR),
  ].filter((item) => {
    if (!item.getClientRects().length) return false;
    if (item.closest(".nav-library-picker") && !state.libraryPickerOpen) {
      return false;
    }
    if (item.closest(".nav-albums[data-all-albums]") && !state.allAlbumsOpen) {
      return false;
    }
    const childGroup = item.closest(".nav-children[data-children-of]");
    return (
      !childGroup || state.expanded.has(Number(childGroup.dataset.childrenOf))
    );
  });
}

function setSidebarRovingItem(item) {
  if (!item?.isConnected) return false;
  for (const candidate of sidebarTreeItems()) {
    candidate.tabIndex = candidate === item ? 0 : -1;
  }
  sidebarRovingKey = sidebarTreeItemKey(item);
  return true;
}

function syncSidebarRovingFocus() {
  const items = sidebarTreeItems();
  if (!items.length) {
    sidebarRovingKey = null;
    return;
  }
  const selected = items.find(
    (item) => item.getAttribute("aria-selected") === "true",
  );
  const remembered = items.find(
    (item) => sidebarTreeItemKey(item) === sidebarRovingKey,
  );
  setSidebarRovingItem(remembered || selected || items[0]);
}

// 重建列表后浏览器可能下一帧才恢复 :hover，同一行先沿用原有阴影。
function replaceSidebarRows(list, html) {
  const hovered = list.querySelector(".nav-item[data-id]:hover, .nav-item[data-id].settle-hover");
  const id = hovered?.dataset.id;
  list.innerHTML = html;
  if (!id || hovered.classList.contains("is-drag-source")) return;
  const row = list.querySelector(`.nav-item[data-id="${CSS.escape(id)}"]`);
  if (!row) return;
  row.classList.add("settle-hover");
  requestAnimationFrame(() => {
    if (!row.isConnected) return;
    requestAnimationFrame(() => row.classList.remove("settle-hover"));
  });
}

function renderSidebar() {
  /* 图库目录正在展开 / 收起时，期间的状态变化先记账；
     等当前动画落位后再重画，避免时间分组或相册切换把动画节点替换掉。 */
  if (libraryPickerGroupEl() && libraryPickerMotion) {
    libraryPickerDirty = true;
    return;
  }
  const existingFavorites = favoritesNavGroupEl();
  const showFavorites = state.favoriteCount > 0;
  /* 收藏正在展开时，退出多选等后续重绘不能替换掉动画中的那一行。 */
  if (existingFavorites && showFavorites && favoritesNavMotion === "opening") {
    favoritesNavDirty = true;
    return;
  }
  /* 收藏清空时先从图库下面收回去，收完再重画侧栏；不能突然整行消失。 */
  if (existingFavorites && !showFavorites && animateFavoritesNavClose()) {
    favoritesNavDirty = true;
    return;
  }
  if (existingFavorites && showFavorites) {
    favoritesNavMotion = null;
  }

  syncSidebarTitle();

  const libraryPickerOpen = state.libraryPickerOpen;
  const libraryExpanded = showLibraryChevron
    ? ` aria-expanded="${libraryPickerOpen}"`
    : "";
  let html = `<div class="nav-library-shell">
    <div class="nav-item${state.activeId === "library" ? " is-active" : ""}" data-id="library"
      role="treeitem" aria-level="1" aria-selected="${state.activeId === "library"}"
      ${state.activeId === "library" ? 'aria-current="page"' : ""}${libraryExpanded}
      tabindex="-1">
      <span class="nav-library-icon">${ICON_LIBRARY}</span>
      <span class="nav-label">${esc(interfaceDisplayName("library"))}</span>
      ${
        showLibraryChevron
          ? `<button class="nav-chevron${libraryPickerOpen ? " open" : ""}" data-library-toggle
        type="button" tabindex="-1" aria-hidden="true"
        aria-label="${libraryPickerOpen ? "收起" : "展开"}图库"
        aria-expanded="${libraryPickerOpen}">${ICON_CHEVRON}</button>`
          : ""
      }
    </div>
    ${libraryPickerOpen ? libraryPickerMarkup() : ""}
  </div>`;
  if (!hideAlbumPhotoWall) {
    html += `<div class="nav-item${state.activeId === "photoWall" ? " is-active" : ""}" data-id="photoWall"
      role="treeitem" aria-level="1" aria-selected="${state.activeId === "photoWall"}"
      ${state.activeId === "photoWall" ? 'aria-current="page"' : ""} tabindex="-1">
      <span class="nav-photo-wall-icon">${ICON_PHOTO_WALL}</span>
      <span class="nav-label">${esc(interfaceDisplayName("photoWall"))}</span>
    </div>`;
  }
  if (showFavorites) {
    html += `<div class="nav-favorites" data-favorites-album role="group">
      <div class="nav-favorites-inner">
        <div class="nav-item${state.activeId === "favorites" ? " is-active" : ""}" data-id="favorites"
          role="treeitem" aria-level="1" aria-selected="${state.activeId === "favorites"}"
          ${state.activeId === "favorites" ? 'aria-current="page"' : ""} tabindex="-1">
          <span class="nav-favorite-icon">${ICON_FAVORITES}</span>
          <span class="nav-label">收藏</span>
        </div>
      </div>
    </div>`;
  }

  const albumSections = albumSectionsHTML();
  const allOpen = state.allAlbumsOpen;
  const showAllAlbumRows = hideAllAlbumsCard || allOpen;
  const allChevron = albumSections.hasRows
    ? `<button class="nav-chevron${allOpen ? " open" : ""}" data-all-toggle
         type="button" tabindex="-1" aria-hidden="true"
         aria-label="${allOpen ? "收起" : "展开"}${esc(interfaceDisplayName("all"))}"
         aria-expanded="${allOpen}">${ICON_CHEVRON}</button>`
    : "";
  html += `<div class="nav-albums-shell${hideAllAlbumsCard ? " is-all-card-hidden" : ""}">`;
  if (!hideAllAlbumsCard) {
    html += `<div class="nav-item${state.activeId === "all" ? " is-active" : ""}" data-id="all"
      role="treeitem" aria-level="1" aria-selected="${state.activeId === "all"}"
      ${state.activeId === "all" ? 'aria-current="page"' : ""}
      ${allChevron ? `aria-expanded="${allOpen}"` : ""} tabindex="-1">
      <span class="stack-glyph">${ICON_PHOTOS}</span>
      <span class="nav-label">${esc(interfaceDisplayName("all"))}</span>
      ${allChevron}
    </div>`;
  }

  if (albumSections.hasRows && showAllAlbumRows) {
    html += `<div class="nav-albums" data-all-albums role="group">
      <div class="nav-albums-inner">${albumSections.html}</div>
    </div>`;
  } else if (!albumSections.hasRows) {
    html += albumSections.html;
  }
  html += "</div>";
  replaceSidebarRows($("#sidebarList"), html);
  if (showFavorites && !existingFavorites) {
    animateFavoritesNavOpen(favoritesNavGroupEl());
  }

  /* 回收站为空时仍可进入空状态。 */
  const trashButton = $("#trashNavBtn");
  const hasTrash = Number(state.trashCount) > 0;
  trashButton.hidden = false;
  trashButton.setAttribute("aria-disabled", "false");
  trashButton.classList.toggle("is-empty", !hasTrash);
  trashButton.classList.toggle("is-active", state.activeId === "trash");
  $("#trashCount").hidden = !hasTrash;
  $("#trashCount").textContent = hasTrash
    ? Number(state.trashCount) > 99
      ? "99+"
      : String(state.trashCount)
    : "";
  applySidebarRailHoverMemory();
  scheduleTrashCardOverlapCheck();
  syncSidebarRovingFocus();
}

/* ------------------------------ 主区域 ------------------------------ */

function coverHTML(album, single = false) {
  /* 二级相簿默认用相簿内排序第一的那张照片当封面；
     一级相簿仍保留最多四张照片的拼图封面。 */
  const ids = album.coverIds.slice(0, single ? 1 : 4);
  if (!ids.length) {
    if (usesEmptyAlbumIcon(album)) {
      return `<div class="cover empty album-empty">${ICON_EMPTY_ALBUM}</div>`;
    }
    return `<div class="cover empty"><svg viewBox="0 0 32 32" aria-hidden="true">
      <rect x="7" y="7" width="18" height="18" rx="3.4" fill="none" stroke="currentColor" stroke-width="2"/>
      <rect x="3.5" y="3.5" width="18" height="18" rx="3.4" fill="none" stroke="currentColor"
            stroke-width="2" opacity=".5"/>
      <path d="M4 20.5l5-4.6 4.6 4.2 3.4-3 4 3.6" fill="none" stroke="currentColor" stroke-width="2"
            stroke-linejoin="round"/></svg></div>`;
  }
  const tiles = ids
    .map(
      (id) =>
        `<i><img src="${coverThumbUrl(id, 400, album.coverVersions?.[id])}"
      alt="" loading="lazy" draggable="false"></i>`,
    )
    .join("");
  return `<div class="cover m${ids.length}">${tiles}</div>`;
}

function albumCardHTML(album) {
  /* 卡片下面只写照片张数；纯粹装文件夹的相簿不写这行 */
  const meta = album.count
    ? `<div class="card-count">${formatCount(album.count)}</div>`
    : "";
  const singleCover = album.parentId !== null || !!album.coverCustom;
  const quad = !singleCover && album.coverIds.length >= 4 ? " has-quad" : "";
  const unfiled = isUnfiledAlbum(album);
  const showDelete = !unfiled || album.count > 0;
  const deleteAttrs = unfiled ? ' data-del-unfiled="1"' : "";
  const deleteLabel = unfiled
    ? "删除未归档（移到最近删除）"
    : `解散这个${album.kind === "folder" ? "文件夹" : "相簿"}（项目和磁盘不变）`;
  return `<div class="album-card" data-album="${album.id}">
      <div class="cover-frame${quad}">${coverHTML(album, singleCover)}</div>
      <div class="card-meta">
        <div class="card-title">${esc(albumDisplayName(album))}</div>
        ${meta}
      </div>
      ${
        showDelete
          ? `<button class="card-minus" data-del="${album.id}"${deleteAttrs}
        aria-label="${deleteLabel}">−</button>`
          : ""
      }
    </div>`;
}

function renderAlbumCards() {
  const list = [];
  for (const root of state.roots) list.push(...visibleAlbumCardsOf(root.id));
  if (!list.length) {
    return state.roots.length
      ? renderEmpty("这个文件夹里还没有相簿", "empty-all-albums")
      : renderWelcome();
  }
  return `<div class="album-grid all-albums-grid">${list.map(albumCardHTML).join("")}</div>`;
}

const ALBUM_GRID_MIN_GAP = 18;
let albumGridSpacingFrame = 0;
let albumGridSpacingSuspended = false;

function applyAlbumGridSpacing(grid, width = grid.clientWidth) {
  const cardWidth =
    Number.parseFloat(
      getComputedStyle(grid).getPropertyValue("--album-card-size"),
    ) || 213;
  if (width <= 0 || cardWidth <= 0) return;
  const columns = Math.max(
    1,
    Math.floor((width - ALBUM_GRID_MIN_GAP) / (cardWidth + ALBUM_GRID_MIN_GAP)),
  );
  const sharedGap = Math.max(0, (width - columns * cardWidth) / (columns + 1));
  grid.style.setProperty("--album-grid-columns", String(columns));
  grid.style.setProperty("--album-grid-gap", `${sharedGap.toFixed(3)}px`);
}

function syncAlbumGridSpacing() {
  for (const grid of document.querySelectorAll("#content .album-grid")) {
    applyAlbumGridSpacing(grid);
  }
}

function scheduleAlbumGridSpacing() {
  if (albumGridSpacingSuspended) return;
  if (albumGridSpacingFrame) return;
  albumGridSpacingFrame = requestAnimationFrame(() => {
    albumGridSpacingFrame = 0;
    syncAlbumGridSpacing();
  });
}

let photoWallLibraryGridSpacingFrame = 0;

function schedulePhotoWallLibraryGridSpacing() {
  if (photoWallLibraryGridSpacingFrame) return;
  photoWallLibraryGridSpacingFrame = requestAnimationFrame(() => {
    photoWallLibraryGridSpacingFrame = 0;
    const panels = document.querySelector(
      "#content .photo-wall-library-panels",
    );
    const width = panels?.clientWidth || 0;
    if (width <= 0) return;
    for (const grid of panels.querySelectorAll(".photo-wall-library-grid")) {
      applyAlbumGridSpacing(grid, width);
    }
  });
}

function renderCopyTargetAlbums() {
  const actionLabel = copyTargetMode === "move" ? "移动" : "添加";
  const currentId = typeof state.activeId === "number" ? state.activeId : null;
  const parentId =
    state.copyTargetParentId == null ? null : Number(state.copyTargetParentId);
  const source =
    parentId == null
      ? state.roots.flatMap((root) => visibleAlbumCardsOf(root.id))
      : childrenOf(parentId);
  const albums = source.filter(
    (album) =>
      (album.id !== currentId || album.childCount > 0) &&
      !isUnfiledAlbum(album),
  );
  if (!albums.length) {
    return renderEmpty(
      parentId == null
        ? `没有其他相簿可以${actionLabel}`
        : "这个相簿里没有子相簿",
    );
  }
  return `<div class="album-grid copy-target-grid">${albums.map(albumCardHTML).join("")}</div>`;
}

function formatDuration(sec) {
  if (!sec) return "";
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/* 缩略图加载并真正可绘制后，用图片自己的宽高比修正方形裁切。
   元数据偶尔和实际画面差一点点，预览层按真实比例收回时，
   如果格子仍用元数据，最后一帧会横向错开约 1px。
   onload 只代表资源下载完成，解码和首帧绘制仍可能慢半拍；
   等 decode() 完成、再让图片画出一帧后才开放悬停，
   避免慢缩略图还是一片空白时先浮出一圈选中效果。 */
function syncTileAspect(img) {
  if (img?.dataset.galleryWindowUnloaded === "true") return;
  const tile = img?.closest?.(".tile");
  if (!tile || !img.naturalWidth || !img.naturalHeight) return;
  tile.classList.remove("failed", "failed-video", "is-thumb-retrying");
  tile.classList.remove("is-load-failed");
  tile.querySelector(".tile-retry")?.remove();
  const ar = img.naturalWidth / img.naturalHeight;
  tile.style.setProperty("--ar", ar.toFixed(4));
  tile.style.setProperty("--cs", Math.max(ar, 1 / ar).toFixed(4));
  const source = thumbImageKey(img);
  /* 这张已经完整上过屏：磁盘、HTTP 缓存、解码全是热的，真正花掉的只有几毫秒。
     剩下的「两帧 + 210ms 淡入」纯粹是动画，可它对用户就是「又加载了一次」。
     is-thumb-warm 和 is-media-ready 必须同一帧加上 —— CSS 里过渡时长是 none，
     浏览器根本不会起过渡，滑回看过的区域时画面就是原样在那儿。 */
  if (thumbWasPainted(source)) {
    tile.classList.add("is-thumb-warm", "is-media-ready");
    return;
  }
  tile.classList.remove("is-thumb-warm");
  const revealAfterPaint = () => {
    const stillCurrent = () => img.isConnected && img.closest(".tile") === tile;
    if (!stillCurrent()) return;
    /* 第一帧让解码后的画面先上屏；第二帧再开启悬停，
       这样阴影和照片至少从同一帧起出现。 */
    requestAnimationFrame(() => {
      if (!stillCurrent()) return;
      requestAnimationFrame(() => {
        if (!stillCurrent()) return;
        tile.classList.add("is-media-ready");
        /* 从这里开始这张就算「上过屏」了：之后再见到它，一律走上面的免动画路径。 */
        thumbRememberPainted(source);
      });
    });
  };
  const decoded =
    typeof img.decode === "function"
      ? Promise.resolve()
          .then(() => img.decode())
          .catch(() => {})
      : Promise.resolve();
  decoded.then(revealAfterPaint);
}

function handleGalleryLowResLoad(img) {
  const tile = img?.closest?.(".tile");
  if (!tile) return;
  tile.classList.add("has-thumb-l0");
}

function handleGalleryLowResError(img) {
  img?.closest?.(".tile")?.classList.remove("has-thumb-l0");
}

const GALLERY_THUMB_RETRY_LIMIT = 2;

function handleGalleryThumbError(img, failureClass = "failed") {
  const tile = img?.closest?.(".tile");
  if (!tile) return;
  const attempt = (Number(img.dataset.galleryThumbRetryAttempt) || 0) + 1;
  if (attempt > GALLERY_THUMB_RETRY_LIMIT) {
    tile.classList.remove("is-thumb-retrying");
    finalizeGalleryThumbFailure(img, tile, failureClass);
    return;
  }
  img.dataset.galleryThumbRetryAttempt = String(attempt);
  tile.classList.add("is-thumb-retrying");
  const source =
    img.dataset.galleryThumbRetrySource || img.getAttribute("src") || "";
  if (!source || source.startsWith("data:")) {
    tile.classList.remove("is-thumb-retrying");
    tile.classList.add(failureClass);
    return;
  }
  img.dataset.galleryThumbRetrySource = source;
  window.setTimeout(() => {
    if (!img.isConnected || img.dataset.galleryWindowUnloaded === "true") {
      return;
    }
    const retryUrl = new URL(source, window.location.href);
    retryUrl.searchParams.set("retry", String(attempt));
    img.src = retryUrl.href;
  }, 420 * attempt);
}

/* 重试用尽后再问一次服务器失败原因：415 = 这个格式确实做不出缩略图，
   保留格式提示；其它错误 = 偶发失败，降级成「加载失败 + 重试按钮」。
   单张照片的失败只留在自己的格子里，不冒泡、不影响邻居。 */
function finalizeGalleryThumbFailure(img, tile, failureClass) {
  const source =
    img.dataset.galleryThumbRetrySource || img.getAttribute("src") || "";
  const failedSrc = img.getAttribute("src") || source;
  const stillCurrent = () =>
    img.isConnected &&
    img.dataset.galleryWindowUnloaded !== "true" &&
    img.getAttribute("src") === failedSrc &&
    img.closest(".tile") === tile;
  if (!source || source.startsWith("data:") || typeof fetch !== "function") {
    tile.classList.add(failureClass);
    return;
  }
  const markLoadFailed = () => {
    if (!stillCurrent()) return;
    tile.classList.add(failureClass, "is-load-failed");
    showTileRetryPill(tile);
  };
  fetch(source)
    .then((res) => {
      if (!stillCurrent()) return;
      if (res.status === 415) {
        tile.classList.add(failureClass);
        return;
      }
      /* 请求本身能成功：只是刚才偶发抽风。再给一次机会，但只给一次，
         避免「解码失败 ↔ 重试」之间无限打转。 */
      if (res.ok && img.dataset.galleryThumbRecovered !== "1") {
        img.dataset.galleryThumbRecovered = "1";
        img.dataset.galleryThumbRetryAttempt = "0";
        tile.classList.add("is-thumb-retrying");
        const retryUrl = new URL(source, window.location.href);
        retryUrl.searchParams.set("retry", "recover");
        img.src = retryUrl.href;
        return;
      }
      markLoadFailed();
    })
    .catch(markLoadFailed);
}

function showTileRetryPill(tile) {
  if (!tile || tile.querySelector(".tile-retry")) return;
  const retry = document.createElement("button");
  retry.type = "button";
  retry.className = "tile-retry";
  retry.textContent = tr("重新生成","Retry");
  retry.title=tr("重新加载此缩略图","Reload this thumbnail");
  tile.append(retry);
}

function retryFailedGalleryTile(tile) {
  const img = tile?.querySelector(".crop > img");
  if (!tile || !img) return;
  const source =
    img.dataset.galleryThumbRetrySource || img.getAttribute("src") || "";
  if (!source || source.startsWith("data:")) return;
  tile.classList.remove("failed", "failed-video", "is-load-failed");
  tile.querySelector(".tile-retry")?.remove();
  img.dataset.galleryThumbRetryAttempt = "0";
  delete img.dataset.galleryThumbRecovered;
  tile.classList.add("is-thumb-retrying");
  const retryUrl = new URL(source, window.location.href);
  retryUrl.searchParams.set("retry", `manual-${Date.now()}`);
  img.src = retryUrl.href;
}

function itemTile(item, index) {
  const label = formatDuration(item.duration);
  /* 两张参数交给 CSS：--ar 是照片自己的宽高比，--cs 是「方形模式」下要放大多少倍才铺满格子 */
  const ar = item.width && item.height ? item.width / item.height : 1;
  const coverScale = ar >= 1 ? ar : 1 / ar;
  /* 缩略图统一用不裁剪的那种；裁成方形还是按原始比例显示全交给 CSS，
     这样两种模式之间只改 transform，切换时浏览器才能自己做过渡动画 */
  /* 普通图库和相簿按网格档位选择缩略图；最小两档只占一屏几百个
     小格子，使用 128px 已足够视网膜显示，也避免大量 200px 图像同时解码。
     照片墙中的大块继续使用更高的独立档位。 */
  const thumbSize = galleryThumbSizeForZoom();
  const thumb = itemThumbUrl(item, thumbSize, "inside");
  const deferThumbDuringScroll =
    state.photoZoom < GALLERY_STANDARD_ZOOM &&
    document.documentElement.classList.contains("gallery-is-scrolling");
  const thumbSrc = deferThumbDuringScroll ? "" : `src="${thumb}"`;
  const lowResThumb = itemThumbUrl(item, GALLERY_LOW_RES_THUMB_SIZE, "inside");
  const atlasPage = Math.floor(index / 64);
  const atlasSlot = index % 64;
  const atlasX = ((atlasSlot % 8) / 7) * 100;
  const atlasY = (Math.floor(atlasSlot / 8) / 7) * 100;
  const atlasLayer = `<span class="gallery-thumb-atlas"
    data-gallery-atlas-page="${atlasPage}" data-gallery-atlas-slot="${atlasSlot}"
    aria-hidden="true" style="--atlas-x:${atlasX.toFixed(3)}%;--atlas-y:${atlasY.toFixed(3)}%"></span>`;
  const body =
    item.kind === "video"
      ? `<img loading="lazy" decoding="async" fetchpriority="low"
         data-gallery-thumb-size="${thumbSize}"
         data-gallery-thumb-src="${thumb}"
         ${thumbSrc} alt="" draggable="false"
         onload="syncTileAspect(this)"
         onerror="handleGalleryThumbError(this, 'failed-video')">${atlasLayer}<img
         class="gallery-thumb-l0" loading="eager" decoding="async"
         fetchpriority="low"
         data-gallery-low-res-src="${lowResThumb}" alt="" aria-hidden="true" draggable="false"
         onload="handleGalleryLowResLoad(this)"
         onerror="handleGalleryLowResError(this)">
       ${label ? `<span class="tile-badge">${label}</span>` : ""}`
      : `<img loading="lazy" decoding="async" fetchpriority="low"
         data-gallery-thumb-size="${thumbSize}"
         data-gallery-thumb-src="${thumb}"
         ${thumbSrc} alt="" draggable="false"
         onload="syncTileAspect(this)"
         onerror="handleGalleryThumbError(this)">${atlasLayer}<img
         class="gallery-thumb-l0" loading="eager" decoding="async"
         fetchpriority="low"
         data-gallery-low-res-src="${lowResThumb}" alt="" aria-hidden="true" draggable="false"
         onload="handleGalleryLowResLoad(this)"
         onerror="handleGalleryLowResError(this)">`;
  const selected = state.selected.has(index) ? " is-selected" : "";
  const numberingOrdinal =
    numberingSession && state.selected.has(index)
      ? [...state.selected].indexOf(index) + 1
      : 0;
  const favorite = item.favorite ? " is-favorite" : "";
  const rating = state.ratingMode ? normalizeItemRating(item.rating) : 0;
  const ratingClass = rating ? " has-rating" : "";
  const hoverPinned =
    state.hoverPinId != null && item.id === state.hoverPinId
      ? " is-hover-pinned"
      : "";
  /* 上过屏的缩略图从建格子那一刻就不该有骨架微光：图基本是缓存命中的，
     一两帧内就会盖上，闪一下灰底反而更像「在重新加载」。 */
  const painted = thumbWasPainted(thumb) ? " is-thumb-warm" : "";
  const tabIndex =
    state.cursor === index || (state.cursor < 0 && index === 0) ? 0 : -1;
  const ariaLabel = galleryTileAriaLabel(item, index, {
    rating,
    numberingOrdinal,
  });
  /* 这里故意不加 title：鼠标停住时浏览器会弹一个文件名的黑框，很碍事。
     想看文件名，点开大图后按 X，拍摄信息里有。 */
  /* 选中时缩的是 .tile 这一层（CSS 里），所以照片、视频暗角、时长、对勾
     会一起、均匀地往里缩，悬停那圈阴影也跟着缩小后的画面走。
     .crop 是「照片真正露出来的那块」：方形模式下照片要放大到铺满格子、
     多出来的部分被裁掉，所以裁切这一步得收在照片自己的盒子里 ——
     这样选中时缩的是「裁好之后的画面」，四条边才会一起、一样多地往里收。
     （不然横图左右、竖图上下还顶在格子边上，看着像只有一个方向在缩） */
  return `<div class="tile${item.kind === "video" ? " is-video" : ""}${selected}${favorite}${ratingClass}${hoverPinned}${painted}"
    data-index="${index}" role="button" tabindex="${tabIndex}" aria-label="${esc(ariaLabel)}"
    ${state.select ? `aria-pressed="${state.selected.has(index)}"` : ""}
    style="--ar:${ar.toFixed(4)};--cs:${coverScale.toFixed(4)}">
    <div class="shot"><span class="crop">${body}</span>${
      item.favorite ? `<span class="tile-heart">${ICON_FAVORITES}</span>` : ""
    }${
      rating
        ? `<span class="tile-rating" role="img" aria-label="评分 ${rating} 星">${ratingStarsMarkup(rating)}</span>`
        : ""
    }${tileCheckHTML(numberingOrdinal)}</div></div>`;
}

function galleryTileAriaLabel(
  item,
  index,
  {
    rating = state.ratingMode ? normalizeItemRating(item?.rating) : 0,
    numberingOrdinal = numberingSession && state.selected.has(index)
      ? [...state.selected].indexOf(index) + 1
      : 0,
  } = {},
) {
  const zooming = state.photoZoom < GALLERY_STANDARD_ZOOM || galleryZoomBusy;
  return `${item?.kind === "video" ? "视频" : "照片"}，${item?.name || ""}${
    rating ? `，评分 ${rating} 星` : ""
  }${numberingOrdinal ? `，顺序 ${numberingOrdinal}` : ""}${
    zooming ? "，点击放大照片网格" : state.select ? "" : "，打开大图"
  }`;
}

const PROGRESSIVE_PHOTO_GRID_MIN_ITEMS = 240;
const PROGRESSIVE_PHOTO_GRID_INITIAL_ITEMS = 120;
const PROGRESSIVE_PHOTO_GRID_CHUNK_ITEMS = 120;
const PROGRESSIVE_PHOTO_GRID_LOOKAHEAD_PX = 900;
let progressivePhotoGridSeq = 0;
let progressivePhotoGridBuilder = null;
let progressivePhotoGridBatch = null;
let progressivePhotoGridReady = false;
let progressivePhotoGridFrame = 0;

function photoGridEntries(items) {
  return (items || []).map((item, index) => ({ item, index }));
}

function photoGridEntriesHTML(entries, start, end) {
  let html = "";
  for (let index = start; index < end; index += 1) {
    const entry = entries[index];
    if (entry) html += itemTile(entry.item, entry.index);
  }
  return html;
}

function progressivePhotoGridHTML(items, className, entries = null) {
  const resolvedEntries = entries || photoGridEntries(items);
  const collectionSize = Math.max(resolvedEntries.length, state.items.length);
  if (
    collectionSize > VIRTUAL_PHOTO_GRID_MIN_ITEMS &&
    !className.includes("photo-wall")
  ) {
    const indices = resolvedEntries.map((entry) => entry.index).join(",");
    return `<div class="${className} photo-grid-windowed" data-window-indices="${indices}"></div>`;
  }
  if (
    collectionSize <= PROGRESSIVE_PHOTO_GRID_MIN_ITEMS ||
    !progressivePhotoGridBuilder
  ) {
    return `<div class="${className}">${photoGridEntriesHTML(
      resolvedEntries,
      0,
      resolvedEntries.length,
    )}</div>`;
  }
  const gridId = `progressive-grid-${progressivePhotoGridBuilder.seq}-${progressivePhotoGridBuilder.grids.length}`;
  const initialEnd = Math.min(
    resolvedEntries.length,
    progressivePhotoGridBuilder.initialRemaining,
  );
  progressivePhotoGridBuilder.initialRemaining -= initialEnd;
  progressivePhotoGridBuilder.grids.push({
    gridId,
    entries: resolvedEntries,
    next: initialEnd,
  });
  return (
    `<div class="${className}" data-progressive-grid="${gridId}">` +
    `${photoGridEntriesHTML(resolvedEntries, 0, initialEnd)}</div>`
  );
}

function progressiveGridLastTile(grid) {
  const tiles = grid?.querySelectorAll(":scope > .tile[data-index]");
  return tiles?.length ? tiles[tiles.length - 1] : null;
}

function appendProgressivePhotoGridChunk(spec) {
  const batch = progressivePhotoGridBatch;
  if (!batch || !batch.grids.includes(spec)) return false;
  const grid = document.querySelector(
    `[data-progressive-grid="${spec.gridId}"]`,
  );
  if (!grid?.isConnected) {
    cancelProgressivePhotoGridFill();
    return false;
  }
  const end = Math.min(
    spec.entries.length,
    spec.next + PROGRESSIVE_PHOTO_GRID_CHUNK_ITEMS,
  );
  if (end <= spec.next) return false;
  grid.insertAdjacentHTML(
    "beforeend",
    photoGridEntriesHTML(spec.entries, spec.next, end),
  );
  spec.next = end;
  if (effectivePhotoLayoutMode() !== "tile") applyPhotoGridLayouts();
  observeGalleryImageTiles([grid]);
  return true;
}

function completeProgressivePhotoGridFill() {
  if (!progressivePhotoGridBatch) return;
  for (const spec of progressivePhotoGridBatch.grids) {
    document
      .querySelector(`[data-progressive-grid="${spec.gridId}"]`)
      ?.removeAttribute("data-progressive-grid");
  }
  progressivePhotoGridBatch = null;
  applyPhotoGridLayouts();
  setGalleryImageQuality(photoLayoutGrids(), state.photoZoom);
  scheduleVisibleContextMapPreviews();
}

function nextProgressiveGridSpec() {
  const batch = progressivePhotoGridBatch;
  if (!batch) return null;
  while (batch.gridIndex < batch.grids.length) {
    const spec = batch.grids[batch.gridIndex];
    const grid = document.querySelector(
      `[data-progressive-grid="${spec.gridId}"]`,
    );
    if (!grid?.isConnected) {
      batch.gridIndex += 1;
      continue;
    }
    if (spec.next >= spec.entries.length) {
      batch.gridIndex += 1;
      continue;
    }
    return { spec, grid };
  }
  return null;
}

function progressiveGridNeedsMore(spec, grid) {
  const content = $("#content");
  const lastTile = progressiveGridLastTile(grid);
  if (!content || !lastTile) return true;
  return (
    lastTile.getBoundingClientRect().bottom <
    content.getBoundingClientRect().bottom + PROGRESSIVE_PHOTO_GRID_LOOKAHEAD_PX
  );
}

function runProgressivePhotoGridFill() {
  progressivePhotoGridFrame = 0;
  if (!progressivePhotoGridReady || !progressivePhotoGridBatch) return;
  let appended = false;
  for (let pass = 0; pass < 2; pass += 1) {
    const next = nextProgressiveGridSpec();
    if (!next || !progressiveGridNeedsMore(next.spec, next.grid)) break;
    appended = appendProgressivePhotoGridChunk(next.spec) || appended;
    if (!appended) break;
  }
  if (!nextProgressiveGridSpec()) completeProgressivePhotoGridFill();
}

function scheduleProgressivePhotoGridFill() {
  if (
    !progressivePhotoGridReady ||
    !progressivePhotoGridBatch ||
    progressivePhotoGridFrame
  )
    return;
  progressivePhotoGridFrame = requestAnimationFrame(
    runProgressivePhotoGridFill,
  );
}

function cancelProgressivePhotoGridFill() {
  progressivePhotoGridBatch = null;
  if (progressivePhotoGridFrame) {
    cancelAnimationFrame(progressivePhotoGridFrame);
    progressivePhotoGridFrame = 0;
  }
}

function hasIncompleteProgressivePhotoGrid() {
  return Boolean(progressivePhotoGridBatch);
}

function filmstripCurrentIndex() {
  if (!state.items.length) return -1;
  if (state.cursor >= 0 && state.cursor < state.items.length)
    return state.cursor;
  if (state.zoomAnchorId != null) {
    const anchored = state.items.findIndex(
      (item) => item.id === state.zoomAnchorId,
    );
    if (anchored >= 0) return anchored;
  }
  return 0;
}

function filmstripThumbHTML(item, index, currentIndex) {
  const selected = index === currentIndex;
  const duration = item.kind === "video" ? formatDuration(item.duration) : "";
  const aspect = photoAspect(item).toFixed(4);
  return `<button class="filmstrip-thumb${selected ? " is-current" : ""}"
    type="button" data-filmstrip-thumb="${index}"
    style="--filmstrip-thumb-ar:${aspect}"
    aria-label="${esc(item.name || `项目 ${index + 1}`)}"
    aria-current="${selected ? "true" : "false"}" tabindex="${selected ? 0 : -1}">
    <img src="${itemThumbUrl(item, 200, "inside")}" alt="" loading="lazy"
      draggable="false">
    ${duration ? `<span class="filmstrip-thumb-duration">${duration}</span>` : ""}
  </button>`;
}

function filmstripMediaHTML(item) {
  if (!item) return "";
  if (item.kind === "video") {
    return `<div class="filmstrip-media-content" data-filmstrip-media-content>
        <video class="filmstrip-video" src="${fileUrl(item)}"
          playsinline preload="auto" disablepictureinpicture disableremoteplayback
          controlslist="nodownload noplaybackrate noremoteplayback"></video>
      </div>`;
  }
  const liveVideo = liveVideoId(item);
  return `<div class="filmstrip-media-content" data-filmstrip-media-content>
      <img class="filmstrip-photo" src="${viewItemUrl(item)}"
        alt="${esc(item.name || "")}" draggable="false">
      ${
        liveVideo
          ? `<video class="filmstrip-live-video"
        src="${fileUrl(liveVideo)}" preload="auto" playsinline
        disablepictureinpicture disableremoteplayback></video>
      <button class="filmstrip-live-button" data-filmstrip-live-button
        type="button" aria-label="播放实况照片">
        ${viewerLiveMarkHTML()}
      </button>`
          : ""
      }
    </div>`;
}

function renderFilmstripView() {
  const currentIndex = filmstripCurrentIndex();
  const item = state.items[currentIndex];
  if (!item) return renderEmpty("没有可预览的照片或视频");
  state.cursor = currentIndex;
  state.zoomAnchorId = item.id;
  const vertical =
    filmstripPosition === "left" || filmstripPosition === "right";
  const multi = state.items.length > 1 ? " has-multi" : "";
  const atStart = currentIndex <= 0;
  const atEnd = currentIndex >= state.items.length - 1;
  return `<section class="filmstrip-view filmstrip-${filmstripPosition}${multi}"
    data-filmstrip-position="${filmstripPosition}" aria-label="胶片栏">
    <div class="filmstrip-preview">
      <div class="filmstrip-preview-stage" data-filmstrip-stage>
        <button class="photo-step-button filmstrip-step-button is-prev"
          type="button" data-filmstrip-step="-1"
          aria-label="上一个项目" aria-keyshortcuts="ArrowLeft"
          ${atStart ? "disabled" : ""}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M12.4 4.5 6.9 10l5.5 5.5" fill="none"
              stroke="currentColor" stroke-width="1.8"
              stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        <button class="photo-step-button filmstrip-step-button is-next"
          type="button" data-filmstrip-step="1"
          aria-label="下一个项目" aria-keyshortcuts="ArrowRight"
          ${atEnd ? "disabled" : ""}>
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M7.6 4.5 13.1 10l-5.5 5.5" fill="none"
              stroke="currentColor" stroke-width="1.8"
              stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
        <div class="filmstrip-media" data-filmstrip-media
          data-filmstrip-file-id="${item.id}">
          <div class="filmstrip-media-frame is-current"
            data-filmstrip-media-frame>
            ${filmstripMediaHTML(item)}
          </div>
        </div>
        <div class="filmstrip-video-controls" data-filmstrip-video-controls
          hidden>
          <span class="filmstrip-video-time" data-filmstrip-video-time>0:00 / 0:00</span>
          <input class="filmstrip-video-seek" data-filmstrip-video-seek
            type="range" min="0" max="1" value="0" step="0.01"
            aria-label="播放进度">
        </div>
        <div class="viewer-rating filmstrip-rating" data-filmstrip-rating
          role="group" aria-label="照片分类评级" hidden></div>
      </div>
    </div>
    <div class="filmstrip-strip-wrap${vertical ? " is-vertical" : ""}">
      <div class="filmstrip-strip" data-filmstrip-strip data-current-index="${currentIndex}">
        ${state.items
          .map((entry, index) => filmstripThumbHTML(entry, index, currentIndex))
          .join("")}
      </div>
    </div>
  </section>`;
}

let filmstripPlaybackToken = 0;
let filmstripAutoplayItemId = null;
let filmstripLiveLeaveTimer = 0;
let filmstripFrameTransitionToken = 0;
let filmstripVideoClickTimer = 0;

function filmstripCurrentItem() {
  const index = filmstripCurrentIndex();
  return index >= 0 ? state.items[index] : null;
}

function filmstripCurrentFrame() {
  const media = $("[data-filmstrip-media]");
  return (
    media?.querySelector(".filmstrip-media-frame.is-incoming") ||
    media?.querySelector(".filmstrip-media-frame.is-current") ||
    null
  );
}

function mountFilmstripMediaFrame(item) {
  const media = $("[data-filmstrip-media]");
  if (!media || !item) return null;
  const previous = [...media.querySelectorAll(".filmstrip-media-frame")];
  const frame = document.createElement("div");
  frame.className = "filmstrip-media-frame is-incoming";
  frame.innerHTML = filmstripMediaHTML(item);
  media.appendChild(frame);
  const token = ++filmstripFrameTransitionToken;
  const reduceMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  if (reduceMotion) {
    for (const old of previous) old.remove();
    frame.classList.add("is-current");
    frame.classList.remove("is-incoming");
    return frame;
  }
  void frame.offsetWidth;
  requestAnimationFrame(() => {
    if (token !== filmstripFrameTransitionToken || !frame.isConnected) return;
    for (const old of previous) {
      old.classList.remove("is-current");
      old.classList.add("is-leaving");
    }
    frame.classList.add("is-current");
    frame.classList.remove("is-incoming");
  });
  setTimeout(() => {
    for (const old of previous) old.remove();
  }, 320);
  return frame;
}

function filmstripPlaybackRunning(item = filmstripCurrentItem()) {
  const frame = filmstripCurrentFrame();
  if (!frame || !item) return false;
  const video =
    item.kind === "video"
      ? frame.querySelector(".filmstrip-video")
      : frame.querySelector(".filmstrip-live-video");
  return Boolean(video && !video.paused && !video.ended);
}

function clearFilmstripLiveTimers() {
  if (filmstripLiveLeaveTimer) {
    clearTimeout(filmstripLiveLeaveTimer);
    filmstripLiveLeaveTimer = 0;
  }
}

function setFilmstripLivePlaying(playing) {
  const frame = filmstripCurrentFrame();
  const video = frame?.querySelector(".filmstrip-live-video");
  const button = frame?.querySelector("[data-filmstrip-live-button]");
  video?.classList.toggle("is-playing", playing);
  button?.classList.toggle("is-playing", playing);
  button?.setAttribute("aria-pressed", String(playing));
  button?.setAttribute(
    "aria-label",
    playing ? "停止播放实况照片" : "播放实况照片",
  );
}

function revealFilmstripLiveCover(showButton = true) {
  const frame = filmstripCurrentFrame();
  const video = frame?.querySelector(".filmstrip-live-video");
  const button = frame?.querySelector("[data-filmstrip-live-button]");
  if (video) {
    video.pause();
    video.classList.remove("is-playing");
  }
  if (button) {
    button.classList.remove("is-playing");
    button.hidden = !showButton;
  }
}

function stopFilmstripPlayback({ revealLive = true } = {}) {
  filmstripPlaybackToken += 1;
  clearFilmstripLiveTimers();
  const frames =
    $("[data-filmstrip-media]")?.querySelectorAll(".filmstrip-media-frame") ||
    [];
  const video = [...frames]
    .find(
      (frame) =>
        frame.classList.contains("is-incoming") ||
        frame.classList.contains("is-current"),
    )
    ?.querySelector(".filmstrip-video");
  const liveVideo = [...frames]
    .find(
      (frame) =>
        frame.classList.contains("is-incoming") ||
        frame.classList.contains("is-current"),
    )
    ?.querySelector(".filmstrip-live-video");
  video?.pause();
  liveVideo?.pause();
  if (revealLive && liveVideo) revealFilmstripLiveCover(true);
}

function playFilmstripVideo(video) {
  if (!video?.isConnected) return;
  const token = ++filmstripPlaybackToken;
  video.loop = false;
  applyPreviewAudioPreference(video);
  try {
    video.currentTime = 0;
  } catch {}
  const attempt = video.play();
  if (!attempt?.catch) return;
  attempt.catch(() => {
    if (token !== filmstripPlaybackToken || !video.isConnected) return;
    toast("这个视频暂时无法播放");
  });
}

function playFilmstripLive(video, button, { keepButton = false } = {}) {
  if (!video?.isConnected) return;
  const token = ++filmstripPlaybackToken;
  clearFilmstripLiveTimers();
  video.loop = false;
  applyPreviewAudioPreference(video, { live: true });
  if (button && !keepButton) button.hidden = true;
  try {
    video.currentTime = 0;
  } catch {}
  const showMotion = () => {
    if (
      token !== filmstripPlaybackToken ||
      !video.isConnected ||
      video.paused ||
      video.ended
    )
      return;
    const image = filmstripCurrentFrame()?.querySelector(".filmstrip-photo");
    if (!image?.naturalWidth || !image?.naturalHeight) {
      if (image && !image.complete) {
        image.addEventListener("load", showMotion, { once: true });
      }
      return;
    }
    scheduleFilmstripMediaLayout();
    setFilmstripLivePlaying(true);
  };
  video.addEventListener("playing", showMotion, { once: true });
  const attempt = video.play();
  if (!attempt?.catch) return;
  attempt.catch(() => {
    if (token !== filmstripPlaybackToken || !video.isConnected) return;
    stopFilmstripPlayback();
    toast("这段实况视频暂时无法播放");
  });
}

function playFilmstripItem(item = filmstripCurrentItem()) {
  if (!item) return false;
  const media = $("[data-filmstrip-media]");
  if (!media || Number(media.dataset.filmstripFileId) !== Number(item.id)) {
    return false;
  }
  const frame = filmstripCurrentFrame();
  if (item.kind === "video") {
    const video = frame?.querySelector(".filmstrip-video");
    if (!video) return false;
    playFilmstripVideo(video);
    return true;
  }
  if (isLivePhoto(item)) {
    const video = frame?.querySelector(".filmstrip-live-video");
    const button = frame?.querySelector("[data-filmstrip-live-button]");
    if (!video) return false;
    playFilmstripLive(video, button);
    return true;
  }
  return false;
}

function toggleFilmstripVideo(video) {
  if (!video?.isConnected) return;
  if (video.paused || video.ended) {
    if (video.ended) {
      try {
        video.currentTime = 0;
      } catch {}
    }
    filmstripPlaybackToken += 1;
    applyPreviewAudioPreference(video);
    const attempt = video.play();
    if (attempt?.catch) attempt.catch(() => toast("这个视频暂时无法播放"));
  } else {
    video.pause();
  }
}

function syncFilmstripVideoControls(video) {
  const controls = $("[data-filmstrip-video-controls]");
  const time = controls?.querySelector("[data-filmstrip-video-time]");
  const seek = controls?.querySelector("[data-filmstrip-video-seek]");
  const duration = Number.isFinite(video?.duration) ? video.duration : 0;
  const current = Math.min(
    Number(video?.currentTime) || 0,
    duration || Infinity,
  );
  if (time) {
    time.textContent = `${formatPlaybackTime(current)} / ${formatPlaybackTime(duration, true)}`;
  }
  if (seek) {
    seek.max = String(duration || 0);
    seek.disabled = !duration;
    if (document.activeElement !== seek) seek.value = String(current);
  }
}

function bindFilmstripVideoControls(video) {
  const controls = $("[data-filmstrip-video-controls]");
  const seek = controls?.querySelector("[data-filmstrip-video-seek]");
  if (!controls || !seek) return;
  controls.hidden = false;
  syncFilmstripVideoControls(video);
  for (const eventName of [
    "loadedmetadata",
    "durationchange",
    "timeupdate",
    "play",
    "pause",
    "seeked",
    "ended",
  ]) {
    video.addEventListener(eventName, () => syncFilmstripVideoControls(video));
  }
  seek.addEventListener("pointerdown", (event) => event.stopPropagation());
  seek.addEventListener("click", (event) => event.stopPropagation());
  seek.addEventListener("input", () => {
    if (!video.isConnected || !Number.isFinite(video.duration)) return;
    video.currentTime = Number(seek.value) || 0;
  });
  controls.addEventListener("pointerdown", (event) => event.stopPropagation());
  controls.addEventListener("click", (event) => event.stopPropagation());
}

function bindFilmstripLiveButton(button, video) {
  if (!button || button.dataset.bound === "true") return;
  button.dataset.bound = "true";
  button.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "touch" || filmstripPlaybackRunning()) return;
    clearFilmstripLiveTimers();
    playFilmstripLive(video, button, { keepButton: true });
  });
  button.addEventListener("pointerleave", () => {
    clearFilmstripLiveTimers();
    if (!filmstripPlaybackRunning()) return;
    filmstripLiveLeaveTimer = setTimeout(() => {
      filmstripLiveLeaveTimer = 0;
      if (!button.matches(":hover")) stopFilmstripPlayback();
    }, 80);
  });
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!filmstripPlaybackRunning()) {
      playFilmstripLive(video, button, { keepButton: true });
    }
  });
  button.addEventListener("wheel", (event) => event.stopPropagation(), {
    passive: true,
  });
}

function bindFilmstripMedia(item, frame = filmstripCurrentFrame()) {
  if (!frame || !item) return;
  const controls = $("[data-filmstrip-video-controls]");
  if (controls) controls.hidden = item.kind !== "video";
  const video = frame.querySelector(".filmstrip-video");
  if (video) {
    applyPreviewAudioPreference(video);
    video.loop = false;
    bindFilmstripVideoControls(video);
    video.addEventListener("ended", () => {
      filmstripPlaybackToken += 1;
      syncFilmstripVideoControls(video);
    });
    video.addEventListener(
      "error",
      () => {
        toast("这个视频暂时无法播放");
      },
      { once: true },
    );
    video.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      clearTimeout(filmstripVideoClickTimer);
      if (event.detail > 1) {
        filmstripVideoClickTimer = 0;
        return;
      }
      filmstripVideoClickTimer = setTimeout(() => {
        filmstripVideoClickTimer = 0;
        toggleFilmstripVideo(video);
      }, 240);
    });
    video.addEventListener("loadedmetadata", applyFilmstripMediaTransform, {
      once: true,
    });
  }
  const liveVideo = frame.querySelector(".filmstrip-live-video");
  if (liveVideo) {
    applyPreviewAudioPreference(liveVideo, { live: true });
    liveVideo.loop = false;
    liveVideo.addEventListener("playing", () => setFilmstripLivePlaying(true));
    liveVideo.addEventListener("ended", () => {
      filmstripPlaybackToken += 1;
      revealFilmstripLiveCover(true);
    });
    liveVideo.addEventListener(
      "error",
      () => {
        filmstripPlaybackToken += 1;
        revealFilmstripLiveCover(true);
        toast("这段实况视频暂时无法播放");
      },
      { once: true },
    );
    bindFilmstripLiveButton(
      frame.querySelector("[data-filmstrip-live-button]"),
      liveVideo,
    );
    applyFilmstripMediaTransform();
  }
}

function scheduleRequestedFilmstripAutoplay(item) {
  if (!item || filmstripAutoplayItemId !== item.id) return;
  filmstripAutoplayItemId = null;
  requestAnimationFrame(() => {
    if (!state.filmstrip || filmstripCurrentItem()?.id !== item.id) return;
    if (filmstripPlaybackRunning(item)) return;
    playFilmstripItem(item);
  });
}

function activateFilmstripThumbnail(index) {
  if (!state.filmstrip || !Number.isInteger(index)) return false;
  const current = filmstripCurrentIndex();
  if (index === current) {
    if (filmstripPlaybackRunning()) return false;
    return playFilmstripItem(state.items[index]);
  }
  return setFilmstripIndex(index);
}

function resetFilmstripMediaZoom() {
  state.filmstripZoom = 1;
  state.filmstripPanX = 0;
  state.filmstripPanY = 0;
  applyFilmstripMediaTransform();
}

function rotateFilmstripMedia(delta) {
  if (!state.filmstrip) return;
  state.filmstripRotation += delta;
  state.filmstripPanX = 0;
  state.filmstripPanY = 0;
  applyFilmstripMediaTransform();
}

function scrollFilmstripThumbIntoView(index, behavior = "smooth") {
  const thumb = document.querySelector(
    `[data-filmstrip-thumb="${Number(index)}"]`,
  );
  const strip = $("[data-filmstrip-strip]");
  if (!thumb || !strip) return;
  const resolvedBehavior = window.matchMedia("(prefers-reduced-motion: reduce)")
    .matches
    ? "auto"
    : behavior;
  const vertical = strip
    .closest(".filmstrip-strip-wrap")
    ?.classList.contains("is-vertical");
  const stripRect = strip.getBoundingClientRect();
  const thumbRect = thumb.getBoundingClientRect();
  if (vertical) {
    const itemTop = thumbRect.top - stripRect.top + strip.scrollTop;
    const top = itemTop - (strip.clientHeight - thumbRect.height) / 2;
    const maxTop = Math.max(0, strip.scrollHeight - strip.clientHeight);
    strip.scrollTo({
      top: Math.min(maxTop, Math.max(0, top)),
      behavior: resolvedBehavior,
    });
  } else {
    const itemLeft = thumbRect.left - stripRect.left + strip.scrollLeft;
    const left = itemLeft - (strip.clientWidth - thumbRect.width) / 2;
    const maxLeft = Math.max(0, strip.scrollWidth - strip.clientWidth);
    strip.scrollTo({
      left: Math.min(maxLeft, Math.max(0, left)),
      behavior: resolvedBehavior,
    });
  }
}

function filmstripSourceSize(media) {
  const frame =
    media?.querySelector(".filmstrip-media-frame.is-incoming") ||
    media?.querySelector(".filmstrip-media-frame.is-current");
  const image = frame?.querySelector(".filmstrip-photo");
  if (image?.naturalWidth && image?.naturalHeight) {
    return { width: image.naturalWidth, height: image.naturalHeight };
  }
  const video = frame?.querySelector(".filmstrip-video");
  if (video?.videoWidth && video?.videoHeight) {
    return { width: video.videoWidth, height: video.videoHeight };
  }
  return null;
}

function filmstripViewMetrics(media, source) {
  const fitScale = Math.min(
    media.clientWidth / source.width,
    media.clientHeight / source.height,
  );
  const contentWidth = source.width * fitScale;
  const contentHeight = source.height * fitScale;
  const radians = (state.filmstripRotation * Math.PI) / 180;
  const cosine = Math.abs(Math.cos(radians));
  const sine = Math.abs(Math.sin(radians));
  const rotatedWidth = contentWidth * cosine + contentHeight * sine;
  const rotatedHeight = contentWidth * sine + contentHeight * cosine;
  const rotationFit = Math.min(
    1,
    media.clientWidth / Math.max(1, rotatedWidth),
    media.clientHeight / Math.max(1, rotatedHeight),
  );
  return {
    contentWidth,
    contentHeight,
    rotatedWidth,
    rotatedHeight,
    rotationFit,
  };
}

function filmstripPanBounds() {
  const media = $("[data-filmstrip-media]");
  const source = filmstripSourceSize(media);
  if (!media || !source) {
    return { x: 0, y: 0 };
  }
  const metrics = filmstripViewMetrics(media, source);
  const scale = state.filmstripZoom * metrics.rotationFit;
  const displayWidth = metrics.rotatedWidth * scale;
  const displayHeight = metrics.rotatedHeight * scale;
  return {
    x: Math.max(0, (displayWidth - media.clientWidth) / 2),
    y: Math.max(0, (displayHeight - media.clientHeight) / 2),
  };
}

function clampFilmstripPan() {
  const bounds = filmstripPanBounds();
  state.filmstripPanX = Math.max(
    -bounds.x,
    Math.min(bounds.x, state.filmstripPanX),
  );
  state.filmstripPanY = Math.max(
    -bounds.y,
    Math.min(bounds.y, state.filmstripPanY),
  );
  return bounds;
}

function layoutFilmstripMediaContent() {
  const media = $("[data-filmstrip-media]");
  const frame = filmstripCurrentFrame();
  const content = frame?.querySelector("[data-filmstrip-media-content]");
  const source = filmstripSourceSize(media);
  if (
    !media ||
    !content ||
    !source ||
    media.clientWidth < 1 ||
    media.clientHeight < 1
  )
    return;
  const fitScale = Math.min(
    media.clientWidth / source.width,
    media.clientHeight / source.height,
  );
  const width = source.width * fitScale;
  const height = source.height * fitScale;
  content.style.left = `${(media.clientWidth - width) / 2}px`;
  content.style.top = `${(media.clientHeight - height) / 2}px`;
  content.style.width = `${width}px`;
  content.style.height = `${height}px`;
}

function applyFilmstripMediaTransform() {
  const media = $("[data-filmstrip-media]");
  const frame = filmstripCurrentFrame();
  const content = frame?.querySelector("[data-filmstrip-media-content]");
  if (!media || !content) return;
  layoutFilmstripMediaContent();
  const bounds = clampFilmstripPan();
  const canPan = bounds.x > 0.5 || bounds.y > 0.5;
  media.classList.toggle("is-pannable", canPan);
  const source = filmstripSourceSize(media);
  const rotationFit = source
    ? filmstripViewMetrics(media, source).rotationFit
    : 1;
  const scale = state.filmstripZoom * rotationFit;
  const transform =
    `translate3d(${state.filmstripPanX}px, ${state.filmstripPanY}px, 0)` +
    ` scale(${scale})` +
    (state.filmstripRotation ? ` rotate(${state.filmstripRotation}deg)` : "");
  content.style.transform = transform;
}

let filmstripMediaResizeObserver = null;
let filmstripMediaResizeTarget = null;
let filmstripMediaLayoutFrame = 0;

function scheduleFilmstripMediaLayout() {
  if (!state.filmstrip || filmstripMediaLayoutFrame) return;
  filmstripMediaLayoutFrame = requestAnimationFrame(() => {
    filmstripMediaLayoutFrame = 0;
    applyFilmstripMediaTransform();
  });
}

function observeFilmstripMediaLayout() {
  const media = $("[data-filmstrip-media]");
  if (!media || typeof ResizeObserver !== "function") return;
  if (filmstripMediaResizeObserver && filmstripMediaResizeTarget === media)
    return;
  filmstripMediaResizeObserver?.disconnect();
  filmstripMediaResizeTarget = media;
  filmstripMediaResizeObserver = new ResizeObserver(
    scheduleFilmstripMediaLayout,
  );
  filmstripMediaResizeObserver.observe(media);
}

function disconnectFilmstripMediaLayoutObserver() {
  filmstripMediaLayoutFrame && cancelAnimationFrame(filmstripMediaLayoutFrame);
  filmstripMediaLayoutFrame = 0;
  filmstripMediaResizeObserver?.disconnect();
  filmstripMediaResizeObserver = null;
  filmstripMediaResizeTarget = null;
}

const ratingStarBounceAnimations = new WeakMap();

/* 只让被点中的星星回弹，避免整排星级一起缩放。连续快速评级时，
   新动画直接接管当前画面，不排队等待。 */
function bounceRatingStar(container, value) {
  const button = container?.querySelector(
    `[data-viewer-rating="${normalizeItemRating(value)}"]`,
  );
  const star = button?.querySelector("svg");
  if (!star) return;

  ratingStarBounceAnimations.get(star)?.cancel();
  const reduceMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const easing =
    getComputedStyle(star).getPropertyValue("--ease-out").trim() || "ease-out";
  const animation = star.animate(
    reduceMotion
      ? [
          { opacity: 0.55, offset: 0 },
          { opacity: 1, offset: 1 },
        ]
      : [
          { transform: "scale(0.9)", offset: 0 },
          { transform: "scale(1.08)", offset: 0.52 },
          { transform: "scale(0.98)", offset: 0.78 },
          { transform: "scale(1)", offset: 1 },
        ],
    {
      duration: reduceMotion ? 140 : 240,
      easing,
    },
  );
  ratingStarBounceAnimations.set(star, animation);
  animation.finished
    .catch(() => {})
    .finally(() => {
      if (ratingStarBounceAnimations.get(star) === animation) {
        ratingStarBounceAnimations.delete(star);
      }
    });
}

/* 评级模式的可见性只跟随模式本身，不跟随鼠标位置。
   整组星级要么随模式开启后完整出现，要么在模式关闭时整体隐藏。 */
function syncRatingControlMode(container, enabled) {
  if (!container) return false;
  container.hidden = !enabled;
  container.classList.toggle("is-rating-active", enabled);
  if (enabled) container.removeAttribute("aria-hidden");
  else container.setAttribute("aria-hidden", "true");
  return enabled;
}

function syncFilmstripRating(
  item = filmstripCurrentItem(),
  { pop = false } = {},
) {
  const rating = $("[data-filmstrip-rating]");
  if (!rating) return;
  const enabled = state.filmstrip && state.ratingMode && item?.kind === "photo";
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

function syncFilmstripView({ scrollThumb = true } = {}) {
  if (!state.filmstrip) return;
  const currentIndex = filmstripCurrentIndex();
  const item = state.items[currentIndex];
  if (!item) return;
  state.cursor = currentIndex;
  state.zoomAnchorId = item.id;

  const media = $("[data-filmstrip-media]");
  const changedFile =
    Number(media?.dataset.filmstripFileId) !== Number(item.id);
  if (media && changedFile) {
    stopFilmstripPlayback({ revealLive: false });
    state.filmstripZoom = 1;
    state.filmstripPanX = 0;
    state.filmstripPanY = 0;
    state.filmstripRotation = 0;
    media.dataset.filmstripFileId = String(item.id);
    mountFilmstripMediaFrame(item);
  }
  const needsBind =
    changedFile || Number(media?.dataset.filmstripBoundId) !== Number(item.id);
  if (media && needsBind) {
    media.dataset.filmstripBoundId = String(item.id);
    bindFilmstripMedia(item, filmstripCurrentFrame());
  }
  observeFilmstripMediaLayout();
  const previewImage =
    filmstripCurrentFrame()?.querySelector(".filmstrip-photo");
  if (previewImage) {
    if (previewImage.complete) scheduleFilmstripMediaLayout();
    else
      previewImage.addEventListener("load", scheduleFilmstripMediaLayout, {
        once: true,
      });
  }
  scheduleFilmstripMediaLayout();
  scheduleRequestedFilmstripAutoplay(item);
  syncFilmstripRating(item);
  syncFilmstripStepButtons(currentIndex);

  syncFilmstripThumbSelection($("[data-filmstrip-strip]"), currentIndex);
  if (scrollThumb) scrollFilmstripThumbIntoView(currentIndex);
}

function syncFilmstripThumbSelection(strip, currentIndex) {
  if (!strip) return;
  const previous = Number(strip.dataset.currentIndex);
  if (previous === currentIndex) return;
  strip.dataset.currentIndex = String(currentIndex);
  for (const thumb of [strip.children[previous], strip.children[currentIndex]]) {
    if (!thumb) continue;
    const selected = Number(thumb.dataset.filmstripThumb) === currentIndex;
    thumb.classList.toggle("is-current", selected);
    thumb.setAttribute("aria-current", String(selected));
    thumb.tabIndex = selected ? 0 : -1;
  }
}

function syncFilmstripStepButtons(currentIndex = filmstripCurrentIndex()) {
  const multi = state.items.length > 1;
  const atStart = !multi || currentIndex <= 0;
  const atEnd = !multi || currentIndex >= state.items.length - 1;
  const previous = $('[data-filmstrip-step="-1"]');
  const next = $('[data-filmstrip-step="1"]');
  if (previous) previous.disabled = atStart;
  if (next) next.disabled = atEnd;
}

function setFilmstripIndex(index, options = {}) {
  if (!state.items.length) return false;
  clearTimeout(filmstripVideoClickTimer);
  filmstripVideoClickTimer = 0;
  const next = Math.max(0, Math.min(state.items.length - 1, Number(index)));
  if (!Number.isInteger(next) || next === state.cursor) {
    if (options.scrollThumb) scrollFilmstripThumbIntoView(next);
    return false;
  }
  stopFilmstripPlayback({ revealLive: false });
  state.cursor = next;
  state.zoomAnchorId = state.items[next].id;
  state.filmstripZoom = 1;
  state.filmstripPanX = 0;
  state.filmstripPanY = 0;
  state.filmstripRotation = 0;
  filmstripAutoplayItemId =
    options.autoplay === false ? null : state.items[next].id;
  syncFilmstripView(options);
  return true;
}

function stepFilmstrip(delta) {
  return setFilmstripIndex(filmstripCurrentIndex() + Math.sign(delta));
}

function setFilmstripMode(enabled) {
  if (enabled && !ensureActiveLibraryFeature()) return false;
  if (enabled && !state.items.length) return;
  const returnIndex = filmstripCurrentIndex();
  clearTimeout(filmstripVideoClickTimer);
  filmstripVideoClickTimer = 0;
  if (!enabled) {
    stopFilmstripPlayback();
    filmstripAutoplayItemId = null;
    disconnectFilmstripMediaLayoutObserver();
  }
  state.filmstrip = Boolean(enabled);
  state.filmstripZoom = 1;
  state.filmstripPanX = 0;
  state.filmstripPanY = 0;
  state.filmstripRotation = 0;
  if (state.filmstrip) {
    state.select = false;
    clearSelection();
    const index = filmstripCurrentIndex();
    state.cursor = index;
    if (state.items[index]) {
      state.zoomAnchorId = state.items[index].id;
      filmstripAutoplayItemId = state.items[index].id;
    }
  }
  closeMenu({ duration: 0 });
  syncFilmstripMenuButtonState();
  render();
  if (!state.filmstrip) scheduleOrdinarySurfaceRecovery();
  if (!state.filmstrip && returnIndex >= 0) {
    const tile = tileAt(returnIndex);
    centerContentTile(tile);
    requestAnimationFrame(() => {
      const settledTile = tileAt(returnIndex);
      centerContentTile(settledTile);
    });
  }
}

function syncFilmstripMenuButtonState() {
  const button = $("#albumMenuBtn");
  if (!button) return;
  button.classList.toggle("is-filmstrip-exit", state.filmstrip);
  button.setAttribute(
    "aria-label",
    state.filmstrip ? "退出胶片预览" : "更多显示选项",
  );
  if (state.filmstrip) {
    button.removeAttribute("aria-haspopup");
    button.removeAttribute("aria-expanded");
  } else {
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
  }
}

function setRatingMode(enabled) {
  const next = Boolean(enabled);
  if (next && !state.items.some((item) => item.kind === "photo")) {
    state.ratingMode = false;
    return;
  }
  state.ratingMode = next;
  syncFilmstripRating();
  syncRenderedRatingTiles();
  syncViewerFilmstrip();
  syncViewerRating();
}

function setFilmstripPosition(position, { persist = true } = {}) {
  const next = normalizeFilmstripPosition(position);
  if (next === filmstripPosition) return false;
  filmstripPosition = next;
  try {
    localStorage.setItem(FILMSTRIP_POSITION_KEY, filmstripPosition);
  } catch {}
  if (state.filmstrip) render();
  if (persist) void persistPersistentSettings();
  return true;
}

