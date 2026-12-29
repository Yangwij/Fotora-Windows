let albumSubmenu =
  null; /* null / 'locationFilter' / 'filter' / 'type' / 'device' / 'extension' / 'sort' / 'numbering' / 'colorMode' / 'rename' / 'date' / 'cameraDevice' */
let menuContentAnim = null;
let menuSubmenuAnim = null;
let menuSubmenuContentAnim = null;
let menuHeadRadiusAnim = null;
let menuCardRadiusAnim = null;
let menuCardSurfaceAnim = null;
let menuBorderRadiusAnim = null;
let menuGroupPaddingAnim = null;
let menuAnchorBottomRadiusAnim = null;
let albumSubmenuSwitchTimer = 0;
let menuSubmenuGeneration = 0;
let numberingBranchMotion = null;
let rootSwitchScrollFrame = 0;
let detachedSubmenuCleanup = null;
/* iOS 17 入流推开：被选项卡盖住而收拢淡出的旧行，收回时反向推回。 */
let menuPushedRows = [];
let menuInlinePush = false;
let menuDateRevealAnims = [];
let extensionFilterDraft = new Set();

const MENU_MOTION_DURATION_MS = 210;
/* iOS 17：收回时菜单缩回触发按钮一角，缩得比展开起点更小。 */
const MENU_CLOSE_SCALE = 0.5;
const MENU_SUBMENU_OPEN_MS =
  Number.parseFloat(cssMotionToken("--menu-submenu-open-duration", "230ms")) ||
  230;
const MENU_SUBMENU_CLOSE_MS =
  Number.parseFloat(cssMotionToken("--menu-submenu-close-duration", "230ms")) ||
  230;
/* 进入保留逐行揭开的从容感；退出更快、更直接。反向路径不变，
   但使用独立的强 ease-out，避免把展开曲线倒放成慢起。 */
const ALBUM_SUBMENU_OPEN_MS = 280;
const ALBUM_SUBMENU_CLOSE_MS = ALBUM_SUBMENU_OPEN_MS;
const ALBUM_SUBMENU_OPEN_EASING = "cubic-bezier(0.23, 1, 0.32, 1)";
const ALBUM_SUBMENU_CLOSE_EASING = "cubic-bezier(0.23, 1, 0.32, 1)";
const ALBUM_CARD_SCALE = 1.0408163265;
const ALBUM_CARD_TOP_RADIUS_START_RATIO = 0.32;
const ALBUM_SUBMENU_SWITCH_DELAY_MS = 40;
const MENU_MOTION_EASING = "cubic-bezier(0.42, 0, 0.58, 1)";
/* iOS 慢放实测：二级菜单推开/推回的高度是匀速（linear），不是缓动。 */
const MENU_SUBMENU_OPEN_EASING = "linear";
const DETACHED_SETTINGS_SUBMENUS = new Set([
  "interfaceNames",
  "colorMode",
  "viewerWheel",
  "locationFlightSpeed",
  "wallpaperCruise",
  "wallpaperCruiseSpeed",
  "display",
  "windowControls",
  "closeWindowBehavior",
  "thumbnailCorners",
  "masonryWallDirection",
  "filmstripPosition",
  "photoWallDefault",
  "rootSwitch",
]);

function albumFilterOptionsHTML() {
  return ALBUM_FILTERS.map(([value, label, icon], index) => {
    const current = state.filterKind === value;
    return `<button class="menu-row menu-submenu-option menu-filter-option${current ? " is-current" : ""}"
      data-filter-kind="${value}">
      <span class="menu-leading">${current ? ICON_CHECK : ""}</span>
      <span class="menu-label">${label}</span>${MENU_ICONS[icon]}
    </button>${index === 0 ? '<div class="menu-group-gap" aria-hidden="true"></div>' : ""}`;
  }).join("");
}

function locationFilterOptionsHTML() {
  const allSelected = state.locationFilter === "all";
  const allRow = `<button class="menu-row menu-submenu-option menu-location-option${allSelected ? " is-current" : ""}"
    data-location-filter="all" role="menuitemradio" aria-checked="${allSelected}">
    <span class="menu-leading">${allSelected ? ICON_CHECK : ""}</span>
    <span class="menu-label">全部</span>
  </button>`;
  const optionRows = LOCATION_FILTERS.map(([value, label]) => {
    const current = state.locationFilter === value;
    return `<button class="menu-row menu-submenu-option menu-location-option${current ? " is-current" : ""}"
      data-location-filter="${value}" role="menuitemradio" aria-checked="${current}">
      <span class="menu-leading">${current ? ICON_CHECK : ""}</span>
      <span class="menu-label">${esc(label)}</span>
    </button>`;
  }).join("");
  return `${allRow}<div class="menu-group-gap" aria-hidden="true"></div>${optionRows}`;
}

function rootSwitchOptionsHTML() {
  if (!state.roots.length) {
    return '<div class="menu-root-empty">还没有根目录</div>';
  }
  return state.roots
    .map((root) => {
      const current = Number(root.id) === Number(state.activeRootId);
      return `<div class="menu-root-option${current ? " is-current" : ""}${root.available === false ? " is-unavailable" : ""}">
      <button class="menu-root-choice" type="button" data-root-switch="${root.id}"
        role="menuitemradio" aria-checked="${current}"
        aria-disabled="${root.available === false}">
        <span class="menu-leading" aria-hidden="true">${current ? ICON_CHECK : ""}</span>
        <span class="menu-label menu-root-path">${esc(root.path)}</span>
      </button>
      <button class="menu-root-remove" type="button" data-remove-root="${root.id}"
        aria-label="从软件中移除 ${esc(root.path)}">${ICON_X}</button>
    </div>`;
    })
    .join("");
}

function albumSortOptionsHTML() {
  return ALBUM_SORTS.map(([value, label]) => {
    const current = state.itemSort === value;
    return `<button class="menu-row menu-submenu-option menu-sort-option${current ? " is-current" : ""}"
      data-sort-kind="${value}">
      <span class="menu-leading">${current ? ICON_CHECK : ""}</span>
      <span class="menu-label">${label}</span>
    </button>`;
  }).join("");
}

function numberingMenuOptionsHTML() {
  return `<div class="menu-numbering-view">
    <button class="menu-row menu-submenu-option menu-numbering-branch"
        data-numbering-branch="filename" aria-expanded="false">
      <span class="menu-leading menu-leading-spacer" aria-hidden="true"></span>
      <span class="menu-label">文件编号</span>
      <span class="menu-submenu-chevron">${ICON_CHEVRON}</span>
    </button>
    <button class="menu-row menu-submenu-option menu-numbering-branch"
        data-numbering-branch="time" aria-expanded="false">
      <span class="menu-leading menu-leading-spacer" aria-hidden="true"></span>
      <span class="menu-label">时间编号</span>
      <span class="menu-submenu-chevron">${ICON_CHEVRON}</span>
    </button>
  </div>`;
}

function numberingBranchOptionsHTML(branch) {
  if (branch === "filename") {
    return NUMBERING_FORMATS.map(
      (format) => `<button
      class="menu-row menu-submenu-option menu-numbering-format"
      data-numbering-format="${format.id}">
      <span class="menu-leading menu-leading-spacer" aria-hidden="true"></span>
      <span class="menu-numbering-option-copy">
        <span class="menu-label">${esc(format.label)}</span>
        <span class="menu-numbering-example">${esc(format.example)}</span>
      </span>
    </button>`,
    ).join("");
  }
  return NUMBERING_TIME_SCOPES.map(
    (scope) => `<button
    class="menu-row menu-submenu-option menu-numbering-time"
    data-numbering-time="${scope.id}">
    <span class="menu-leading menu-leading-spacer" aria-hidden="true"></span>
    <span class="menu-numbering-option-copy">
      <span class="menu-label">${scope.label}</span>
      <span class="menu-numbering-example">${scope.example}</span>
    </span>
  </button>`,
  ).join("");
}

function cameraDeviceOptionsHTML() {
  const items = selectedItems();
  const cameras = new Set(
    items
      .map((item) => String(item.originalCamera || "").trim())
      .filter(Boolean),
  );
  const lenses = new Set(
    items.map((item) => String(item.originalLens || "").trim()).filter(Boolean),
  );
  const hasOriginalDetails =
    items.length > 0 &&
    items.every(
      (item) =>
        String(item.originalCamera || "").trim() &&
        String(item.originalLens || "").trim(),
    ) &&
    cameras.size === 1 &&
    lenses.size === 1;
  const originalRow = hasOriginalDetails
    ? `<div class="menu-camera-original" role="note"
        aria-label="项目原始设备和镜头">
        <span class="menu-camera-original-device">${esc(cameraDisplayName([...cameras][0]))}</span>
        <span class="menu-camera-original-lens">${esc([...lenses][0])}</span>
      </div><div class="menu-group-gap" aria-hidden="true"></div>`
    : "";
  const rows = CAMERA_DEVICE_OPTIONS.map((device) => {
    const selected = cameraDeviceDraftId === device.id;
    return `<button class="menu-row menu-submenu-option menu-camera-device-option${
      selected ? " is-current" : ""
    }" data-camera-device="${device.id}"
      role="menuitemradio" aria-checked="${selected}">
      <span class="menu-label">${esc(device.label)}</span>
      <span class="menu-camera-device-lens">${esc(device.lens)}</span>
    </button>`;
  });
  return originalRow + rows.join("");
}

function currentSharedCameraOverrideId(items = selectedItemsInViewOrder()) {
  const first = items[0]?.cameraOverride || null;
  return first && items.every((item) => item.cameraOverride === first)
    ? first
    : null;
}

function syncCameraDeviceDraftUI() {
  const inner = $("#popMenu .menu-cameraDevice-submenu .menu-submenu-inner");
  for (const row of inner?.querySelectorAll("[data-camera-device]") || []) {
    const restore =
      row.hasAttribute("data-camera-device") && row.dataset.cameraDevice === "";
    const selected = restore
      ? cameraDeviceDraftActive && cameraDeviceDraftId == null
      : cameraDeviceDraftId === row.dataset.cameraDevice;
    row.classList.toggle("is-current", selected);
    row.setAttribute("aria-checked", String(selected));
  }

  const group = $(
    '#popMenu .menu-submenu-group[data-submenu-group="cameraDevice"]',
  );
  const anchor = group?.querySelector(":scope > .menu-row");
  if (!group || !anchor) return;
  group.classList.add("has-camera-actions");
  let controls = group.querySelector(".menu-camera-anchor-actions");
  if (!controls) {
    controls = document.createElement("span");
    controls.className = "menu-camera-anchor-actions";
    controls.innerHTML = `<span class="menu-camera-anchor-action" role="button" tabindex="-1"
      data-camera-commit aria-label="应用设备修改" hidden>${ICON_CHECK}</span>`;
    group.append(controls);
  }
  controls.style.setProperty(
    "--menu-camera-anchor-center",
    `${Math.max(18, anchor.offsetHeight / 2)}px`,
  );
  const commit = controls.querySelector("[data-camera-commit]");
  if (commit) commit.hidden = !cameraDeviceDraftActive;
  group.classList.toggle("has-camera-draft", Boolean(commit && !commit.hidden));
  if (!commit) return;
  commit.setAttribute("aria-disabled", String(cameraDeviceDraftSaving));
  commit.tabIndex = commit.hidden || cameraDeviceDraftSaving ? -1 : 0;
}

function albumTypeOptionsHTML() {
  const choices = availableAlbumTypes();
  return choices
    .map(([value, label, icon], index) => {
      const current = state.typeKind === value;
      return `<button class="menu-row menu-submenu-option menu-type-option${current ? " is-current" : ""}"
      data-type-kind="${value}">
      <span class="menu-leading">${current ? ICON_CHECK : ""}</span>
      <span class="menu-label">${label}</span>${MENU_ICONS[icon]}
    </button>${
      index === 0 && choices.length > 1
        ? '<div class="menu-group-gap" aria-hidden="true"></div>'
        : ""
    }`;
    })
    .join("");
}



function matchesMenuFilters(item, f, includeExtension = true) {
  if (f.filterKind !== "all" && item.kind !== f.filterKind) return false;
  if (f.typeKind !== "all" && albumItemType(item) !== f.typeKind) return false;
  if (includeExtension && f.extensionFilter && !f.extensionFilter.has(extensionFilterKey(item))) return false;
  if (f.deviceKind !== "all") {
    const brand = albumDeviceBrand(item);
    if (f.deviceKind instanceof Set) {
      if (!f.deviceKind.has(brand) && !f.deviceKind.has("model:" + item.camera)) return false;
    } else if (brand !== f.deviceKind) return false;
  }
  return true;
}

function menuSummary(id) {
  const label = (list, key) => uiText(list.find(([k]) => k === key)?.[1] || "");
  let value = "";
  switch (id) {
    case "layout": value = uiText({square:"方形网格",original:"原始比例",masonry:"等宽成列",justified:"等高成行"}[currentPhotoStyle()]); break;
    case "sort": value = label(ALBUM_SORTS, state.itemSort); break;
    case "filter": value = label(ALBUM_FILTERS, state.filterKind); break;
    case "type": value = label(ALBUM_TYPES, state.typeKind); break;
    case "device": {
      const keys = state.deviceKind instanceof Set ? [...state.deviceKind] : [state.deviceKind];
      value = keys.length > 1 ? `${keys.length} ${tr("项","selected")}` :
        keys[0] === "all" ? uiText("全部") : keys[0].startsWith("model:") ? cameraDisplayName(keys[0].slice(6)) : label(DEVICE_BRANDS,keys[0]);
      break;
    }
    case "extension": value = state.extensionFilter ? [...state.extensionFilter].map(extensionFilterLabel).join(", ") : uiText("全部"); break;
    default: return "";
  }
  return `<small class="menu-value" title="${esc(value)}">${esc(value)}</small>`;
}

function deviceFilterEditor() {
  const devices = new Map();
  for (const item of state.albumItems) {
    const brand = albumDeviceBrand(item);
    if (brand) {
      if (!devices.has(brand)) devices.set(brand,new Set());
      devices.get(brand).add(item.camera);
    }
  }
  const check = (name,key,title,selected) =>
    `<label class="menu-field"><input type="checkbox" name="${name}" value="${esc(key)}" ${selected ? "checked" : ""}><span>${esc(title)}</span><small class="menu-value"></small></label>`;
  const selected = key => state.deviceKind === key || state.deviceKind instanceof Set && state.deviceKind.has(key);
  const deviceRows = DEVICE_BRANDS.filter(([key]) => devices.has(key)).map(([key,title]) =>
    check("camera",key,title,selected(key)) + [...devices.get(key)].sort(collator.compare).map(camera =>
      check("camera","model:"+camera,cameraDisplayName(camera),selected("model:"+camera))).join("")).join("");
  return `<div data-filter-editor>
    <div class="menu-field menu-filter-actions"><button data-reset>${tr("重置","Reset")}</button><output aria-live="polite"></output><button data-apply>${tr("应用","Apply")}</button></div>
    <div class="menu-field menu-caption">${tr("设备 · 不选即全部","Devices · All if empty")}</div>
    ${deviceRows || `<div class="menu-field">${tr("暂无设备信息","No camera data")}</div>`}
  </div>`;
}

async function showMenuCounts(layer, mode) {
  const field = {filter:"filterKind",type:"typeKind",device:"deviceKind",extension:"extensionFilter"}[mode];
  if (!field) return;
  const f = {...state,[field]:mode === "extension" ? null : "all"};
  const keys = [];
  let total = 0;
  for (const item of state.albumItems) {
    if (!locationFilterMatches(item) || !matchesMenuFilters(item,f)) continue;
    total++;
    if (mode === "device") {
      const brand = albumDeviceBrand(item);
      if (brand) keys.push(brand,"model:"+item.camera);
    } else keys.push(mode === "extension" ? extensionFilterKey(item) : mode === "type" ? albumItemType(item) : item.kind);
  }
  const counts = Object.create(null);
  for(let i=0;i<keys.length;i+=20000) {
    if (!layer.isConnected) return;
    const batch = keys.slice(i,i+20000);
    try {
      const data = await api("/api/menu/counts",{method:"POST",body:JSON.stringify(batch)});
      for (const [key,n] of Object.entries(data)) counts[key]=(counts[key]||0)+n;
    } catch {
      for (const key of batch) counts[key]=(counts[key]||0)+1;
    }
  }
  for(const row of layer.querySelectorAll("[data-filter-kind],[data-type-kind],[data-file-extension-filter],[data-extension-filter-all],input[name=camera]")) {
    const key = row.dataset.filterKind ?? row.dataset.typeKind ?? row.dataset.fileExtensionFilter ?? row.value;
    const n = row.hasAttribute("data-extension-filter-all") || (!row.hasAttribute("data-file-extension-filter") && key==="all") ? total : counts[key] || 0;
    if (mode==="device") row.parentElement.querySelector("small").textContent=n.toLocaleString();
    else row.querySelector(".menu-label").insertAdjacentHTML("afterend",`<small class="menu-value">${n.toLocaleString()}</small>`);
  }
}

function setupMenuExtras(layer, mode) {
  if (mode === "style") bindLayoutPreview(layer);
  if (["device","filter","type","extension"].includes(mode)) requestAnimationFrame(()=>showMenuCounts(layer,mode));
  const editor = layer.querySelector("[data-filter-editor]");
  if (!editor) return;
  const inputs = name => [...editor.querySelectorAll(`input[name="${name}"]`)];
  const checked = name => new Set(inputs(name).filter(el=>el.checked).map(el=>el.value));
  const apply = editor.querySelector("[data-apply]");
  function draft() {
    const devices = checked("camera");
    return {deviceKind: devices.size ? devices : "all"};
  }
  function refresh() {
    const f = {...state,...draft()};
    let count=0;
    for (const item of state.albumItems) {
      if(locationFilterMatches(item) && matchesMenuFilters(item,f)) count++;
    }
    editor.querySelector("output").textContent=`${count.toLocaleString()} ${tr("项","items")}`;
  }
  editor.onchange = e => {
    const el = e.target;
    if(el.name==="camera" && el.checked) {
      const models=inputs("camera");
      if(el.value.startsWith("model:")) {
        const brand=albumDeviceBrand({camera:el.value.slice(6)});
        for(const x of models) if(x.value===brand) x.checked=false;
      } else for(const x of models) if(x.value.startsWith("model:") && albumDeviceBrand({camera:x.value.slice(6)})===el.value) x.checked=false;
    }
    refresh();
  };
  editor.querySelector("[data-reset]").onclick=()=>{
    for (const x of inputs("camera")) x.checked = false;
    refresh();
  };
  apply.onclick=()=>{
    const changes=draft();
    closeMenu();
    updateAlbumItems(()=>Object.assign(state,changes),{crossfade:true});
  };
  refresh();
}


let cancelLayoutPreview = null;
function bindLayoutPreview(layer) {
  const key = ratioViewKey();
  const previous = state.photoStyleOverrides.get(key);
  const original = currentPhotoStyle();
  let timer, preview = false;
  function restore() {
    clearTimeout(timer);
    if (!preview) return;
    preview = false;
    if (key === ratioViewKey()) setCurrentPhotoStyle(original);
    if (previous === undefined) state.photoStyleOverrides.delete(key);
    else state.photoStyleOverrides.set(key,previous);
  }
  cancelLayoutPreview = restore;
  for (const button of layer.querySelectorAll("[data-photo-style]")) {
    button.onpointerenter = event => {
      if (event.pointerType !== "mouse") return;
      clearTimeout(timer);
      timer = setTimeout(()=>{
        if (layer.isConnected && cancelLayoutPreview === restore && key === ratioViewKey()) {
          preview = setCurrentPhotoStyle(button.dataset.photoStyle) || preview;
        }
      },180);
    };
    button.onclick = () => {
      clearTimeout(timer);
      preview = false;
      cancelLayoutPreview = null;
    };
  }
  layer.onpointerleave = restore;
}

function prepareExtensionFilterDraft() {
  const choices = availableFileExtensions();
  extensionFilterDraft =
    state.extensionFilter == null
      ? new Set(choices)
      : new Set(choices.filter((key) => state.extensionFilter.has(key)));
}

function extensionFilterDraftMatchesApplied() {
  const choices = availableFileExtensions();
  const applied =
    state.extensionFilter == null
      ? new Set(choices)
      : new Set(choices.filter((key) => state.extensionFilter.has(key)));
  return choices.every(
    (key) => extensionFilterDraft.has(key) === applied.has(key),
  );
}

function extensionFilterOptionsHTML() {
  const choices = availableFileExtensions();
  const allSelected =
    choices.length > 0 && choices.every((key) => extensionFilterDraft.has(key));
  const allRow = `<button class="menu-row menu-submenu-option menu-extension-option${allSelected ? " is-current" : ""}"
    data-extension-filter-all>
    <span class="menu-leading">${allSelected ? ICON_CHECK : ""}</span>
    <span class="menu-label">全部</span>
  </button>`;
  const typeRows = choices
    .map((key) => {
      const current = extensionFilterDraft.has(key);
      return `<button class="menu-row menu-submenu-option menu-extension-option${current ? " is-current" : ""}"
      data-file-extension-filter="${esc(key)}">
      <span class="menu-leading">${current ? ICON_CHECK : ""}</span>
      <span class="menu-label">${esc(extensionFilterLabel(key))}</span>
    </button>`;
    })
    .join("");
  return `${allRow}<button class="menu-row menu-submenu-option" data-invert><span class="menu-leading"></span>反选</button>${choices.length ? '<div class="menu-group-gap" aria-hidden="true"></div>' : ""}${typeRows}`;
}

function syncExtensionFilterDraftUI(menu = $("#popMenu")) {
  const group = menu.querySelector(
    '.menu-submenu-group[data-submenu-group="extension"]',
  );
  if (!group) return;
  const choices = availableFileExtensions();
  const allSelected =
    choices.length > 0 && choices.every((key) => extensionFilterDraft.has(key));
  const allRow = group.querySelector("[data-extension-filter-all]");
  allRow?.classList.toggle("is-current", allSelected);
  if (allRow)
    allRow.querySelector(".menu-leading").innerHTML = allSelected
      ? ICON_CHECK
      : "";
  for (const row of group.querySelectorAll("[data-file-extension-filter]")) {
    const current = extensionFilterDraft.has(row.dataset.fileExtensionFilter);
    row.classList.toggle("is-current", current);
    row.querySelector(".menu-leading").innerHTML = current ? ICON_CHECK : "";
  }
  const dirty = !extensionFilterDraftMatchesApplied();
  const confirm = group.querySelector("[data-extension-confirm]");
  group.classList.toggle("has-extension-confirm", dirty);
  if (confirm) {
    confirm.setAttribute("aria-hidden", String(!dirty));
    if (dirty) confirm.removeAttribute("tabindex");
    else confirm.setAttribute("tabindex", "-1");
    confirm.disabled = extensionFilterDraft.size === 0;
  }
}

/* 菜单里真正占一行高度的项目；二级菜单里的选项不算。 */
function mainMenuRows(menu) {
  return [
    ...menu.querySelectorAll(":scope > .menu-submenu-group > .menu-row"),
    ...menu.querySelectorAll(":scope > .menu-row"),
  ];
}

/* 按 DOM 顺序取锚点行之后的一级行。mainMenuRows() 先收集分组行再收集
   直属行，顺序不是视觉顺序，不能直接用它做切片。 */
function menuRowsBelow(menu, anchorRow) {
  const rows = [
    ...menu.querySelectorAll(
      ":scope > .menu-row, :scope > .menu-submenu-group > .menu-row",
    ),
  ];
  const index = rows.indexOf(anchorRow);
  return index < 0 ? [] : rows.slice(index + 1);
}

/* 圆角跟菜单尺寸一起缩放。普通卡片组反向放大了 1.0408…，所以结束
   半径先除回这个比例，让展开后的视觉半径与父菜单保持一致。 */
function albumCardRadiusRange(menu, scale = ALBUM_CARD_SCALE) {
  const visualRadius =
    Number.parseFloat(getComputedStyle(menu).borderTopLeftRadius) || 30;
  return {
    start: Math.max(
      6,
      Math.min(10, visualRadius * ALBUM_CARD_TOP_RADIUS_START_RATIO),
    ),
    bottomStart: 0,
    end: visualRadius / scale,
  };
}

/* 圆角和逐行高度共用一组路径。展开按行向下揭开，收回沿同一条路径
   从末行往回撤，但使用更短的退出时间和独立的 ease-out。 */
function albumSubmenuRadiusFrames(
  rowHeights,
  radii,
  { reverse = false, keepBottomRadius = false } = {},
) {
  const count = rowHeights.length;
  const amountFor = (visibleRows) => {
    if (!count) return visibleRows ? 1 : 0;
    return Math.sin(
      (Math.min(1, Math.max(0, visibleRows / (count + 1))) * Math.PI) / 2,
    );
  };
  const frameAt = (amount, offset) => {
    const top = radii.start + (radii.end - radii.start) * amount;
    const bottom = keepBottomRadius
      ? radii.end
      : radii.bottomStart + (radii.end - radii.bottomStart) * amount;
    return {
      offset,
      easing: reverse ? ALBUM_SUBMENU_CLOSE_EASING : ALBUM_SUBMENU_OPEN_EASING,
      borderTopLeftRadius: `${top}px`,
      borderTopRightRadius: `${top}px`,
      borderBottomLeftRadius: `${bottom}px`,
      borderBottomRightRadius: `${bottom}px`,
    };
  };
  if (!count) {
    return [frameAt(reverse ? 1 : 0, 0), frameAt(reverse ? 0 : 1, 1)];
  }
  const frames = [frameAt(reverse ? 1 : 0, 0)];
  if (!reverse) {
    rowHeights.forEach((_, index) => {
      frames.push(frameAt(amountFor(index + 1), (index + 0.62) / count));
    });
  } else {
    for (let index = count - 1; index >= 0; index -= 1) {
      frames.push(frameAt(amountFor(index), (count - index - 0.38) / count));
    }
  }
  frames.push(frameAt(reverse ? 0 : 1, 1));
  return frames;
}

function albumSubmenuHeadRadiusFrames(radiusFrames) {
  return radiusFrames.map(
    ({ offset, easing, borderTopLeftRadius, borderTopRightRadius }) => ({
      offset,
      easing,
      borderTopLeftRadius,
      borderTopRightRadius,
    }),
  );
}

/* 逐行高度关键帧：每一行占一个时间槽，前段长高、后段停住，
   视觉上就是 iOS 17 菜单里一行文字被卡片底边裁开、再落定的节奏。 */
function albumSubmenuHeightFrames(
  startHeight,
  rowHeights,
  endHeight,
  { reverse = false } = {},
) {
  if (!rowHeights.length) {
    return [
      { height: `${startHeight}px`, offset: 0 },
      { height: `${endHeight}px`, offset: 1 },
    ];
  }
  const count = rowHeights.length;
  const frames = [];
  if (!reverse) {
    let height = startHeight;
    frames.push({
      height: `${height}px`,
      offset: 0,
      easing: ALBUM_SUBMENU_OPEN_EASING,
    });
    rowHeights.forEach((rowHeight, index) => {
      height += rowHeight;
      frames.push({
        height: `${height}px`,
        offset: Math.min(1, (index + 0.62) / count),
        easing: ALBUM_SUBMENU_OPEN_EASING,
      });
      if (index < count - 1) {
        frames.push({
          height: `${height}px`,
          offset: Math.min(1, (index + 1) / count),
        });
      }
    });
    frames.push({ height: `${endHeight}px`, offset: 1 });
  } else {
    let height = startHeight;
    frames.push({
      height: `${height}px`,
      offset: 0,
      easing: ALBUM_SUBMENU_CLOSE_EASING,
    });
    for (let index = count - 1; index >= 0; index -= 1) {
      height -= rowHeights[index];
      frames.push({
        height: `${Math.max(endHeight, height)}px`,
        offset: Math.min(1, (count - index - 0.38) / count),
        easing: ALBUM_SUBMENU_CLOSE_EASING,
      });
      if (index > 0) {
        frames.push({
          height: `${Math.max(endHeight, height)}px`,
          offset: Math.min(1, (count - index) / count),
        });
      }
    }
    frames.push({ height: `${endHeight}px`, offset: 1 });
  }
  return frames;
}

/* 二级菜单收回时，外壳要回到所有一级行和功能分隔带的实际总高度。
   只累加 menu-row 会漏掉分组带，导致底边先缩短再突然弹回。 */
function collapsedMainMenuHeight(menu) {
  const rowHeight = mainMenuRows(menu).reduce(
    (sum, row) => sum + row.offsetHeight,
    0,
  );
  const separatorHeight = [
    ...menu.querySelectorAll(
      ":scope > .album-menu-separator, :scope > .settings-group-divider",
    ),
  ].reduce((sum, separator) => sum + separator.offsetHeight, 0);
  return rowHeight + separatorHeight;
}

const MENU_WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

function menuDateInputValue(ms) {
  const d = new Date(Number(ms) || Date.now());
  const pad = (n) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

const MENU_DATE_WHEEL_VISIBLE_RADIUS = 2;
const MENU_DATE_WHEEL_PEEK_RADIUS = 2;
const MENU_DATE_WHEEL_BUFFER_RADIUS = 4;
const MENU_DATE_WHEEL_RADIUS_PX = 112;
const MENU_DATE_WHEEL_PERSPECTIVE_PX = 720;
const MENU_DATE_WHEEL_STEP_ANGLE = 22.5;
const MENU_DATE_WHEEL_LENS_SCALE = 1.16;
const MENU_DATE_WHEEL_TRAPEZOID_SKEW = 0.027;
const MENU_DATE_WHEEL_COLUMNS = ["month", "day", "hour", "minute"];
const MENU_DATE_ROLL_MS = 225;
const MENU_DATE_ROLL_EASING = "cubic-bezier(0.18, 0.74, 0.2, 1)";
const menuDateRollStates = new WeakMap();

/* 每列是一段横放圆柱的正面。±2 档正好跨越 90°，也就是屏幕上能看到的
   四分之一圆周；再各多缓存两档，供滚动时从视窗上下边缘接替。 */
function menuDateWheelSteps(radius = MENU_DATE_WHEEL_BUFFER_RADIUS) {
  const visible = Array.from(
    { length: MENU_DATE_WHEEL_VISIBLE_RADIUS * 2 + 1 },
    (_, index) => index - MENU_DATE_WHEEL_VISIBLE_RADIUS,
  );
  const buffer = [];
  for (
    let step = MENU_DATE_WHEEL_VISIBLE_RADIUS + 1;
    step <= radius;
    step += 1
  ) {
    buffer.push(step);
  }
  for (let step = -radius; step < -MENU_DATE_WHEEL_VISIBLE_RADIUS; step += 1) {
    buffer.push(step);
  }
  return [...visible, ...buffer];
}

function menuDateWheelGeometry(position) {
  const radians = (position * MENU_DATE_WHEEL_STEP_ANGLE * Math.PI) / 180;
  const distance = Math.abs(position);
  const z = MENU_DATE_WHEEL_RADIUS_PX * Math.cos(radians);
  const perspectiveScale =
    MENU_DATE_WHEEL_PERSPECTIVE_PX / (MENU_DATE_WHEEL_PERSPECTIVE_PX - z);
  const interpolateStops = (stops) => {
    const clamped = Math.min(stops.length - 1, distance);
    const from = Math.floor(clamped);
    const to = Math.min(stops.length - 1, from + 1);
    const progress = clamped - from;
    return stops[from] + (stops[to] - stops[from]) * progress;
  };
  return {
    angle: -position * MENU_DATE_WHEEL_STEP_ANGLE,
    z,
    /* 给点击命中与旧样式读取的近似投影纵向位置。真正的位置、转向和
       近大远小由下面的 CSS 3D 变换一次计算，不再逐行伪造。 */
    y: MENU_DATE_WHEEL_RADIUS_PX * Math.sin(radians) * perspectiveScale,
    trapezoid: Math.sin(radians) * MENU_DATE_WHEEL_TRAPEZOID_SKEW,
    scale: Math.min(
      1,
      (MENU_DATE_WHEEL_PERSPECTIVE_PX - MENU_DATE_WHEEL_RADIUS_PX) /
        (MENU_DATE_WHEEL_PERSPECTIVE_PX - z),
    ),
    opacity: interpolateStops([1, 0.73, 0.34, 0.1, 0]),
    blur: interpolateStops([0, 0, 0.14, 1.2, 2.8]),
  };
}

function menuDateWheelTransform(position) {
  const depth = menuDateWheelGeometry(position);
  return (
    "translate3d(0, -50%, 0) " +
    `perspective(${MENU_DATE_WHEEL_PERSPECTIVE_PX}px) ` +
    `rotateX(${depth.angle}deg) ` +
    `translateZ(${MENU_DATE_WHEEL_RADIUS_PX}px)`
  );
}

function menuDateWheelLensTransform(position) {
  const depth = menuDateWheelGeometry(position);
  return (
    "translate3d(0, -50%, 0) " +
    `perspective(${MENU_DATE_WHEEL_PERSPECTIVE_PX}px) ` +
    `rotateX(${depth.angle}deg) ` +
    `translateZ(${MENU_DATE_WHEEL_RADIUS_PX}px)`
  );
}

/* 两点之间直接插值会让数字沿直线跳格。沿圆周多采几帧后，
   上下位移按正弦轨迹经过，梯形角度和明暗也随圆柱转角连续变化。 */
function menuDateWheelMotionFrames(
  from,
  to,
  inLens,
  { fromColor, toColor, fromWeight, toWeight },
) {
  const distance = Math.abs(to - from);
  const frameCount = Math.min(25, Math.max(5, Math.ceil(distance * 4) + 1));
  return Array.from({ length: frameCount }, (_, index) => {
    const offset = index / (frameCount - 1);
    const position = from + (to - from) * offset;
    const depth = menuDateWheelGeometry(position);
    const frame = {
      offset,
      transform: inLens
        ? menuDateWheelLensTransform(position)
        : menuDateWheelTransform(position),
      opacity: depth.opacity,
      filter: `blur(${depth.blur}px)`,
    };
    if (index === 0) {
      frame.color = fromColor;
      frame.fontWeight = fromWeight;
    } else if (index === frameCount - 1) {
      frame.color = toColor;
      frame.fontWeight = toWeight;
    }
    return frame;
  });
}

function menuDateWheelDepthStyle(step) {
  const depth = menuDateWheelGeometry(step);
  return (
    `--wheel-angle:${depth.angle}deg;--wheel-radius:${MENU_DATE_WHEEL_RADIUS_PX}px;` +
    `--wheel-perspective:${MENU_DATE_WHEEL_PERSPECTIVE_PX}px;` +
    `--wheel-y:${depth.y}px;--wheel-trapezoid:${depth.trapezoid};` +
    `--wheel-scale:${depth.scale};` +
    `--wheel-opacity:${depth.opacity};--wheel-blur:${depth.blur}px;` +
    `pointer-events:${depth.opacity > 0.01 ? "auto" : "none"}`
  );
}

/* 拖动时同一个数字会经过 0.5 档的中间位置。直接在节点上重算整套圆柱
   参数，让位置、大小、明暗和选中颜色都按连续角度变化，而不是等越过
   半格后换一次 class 才整体跳到新状态。 */
function applyMenuDateWheelDepth(node, position) {
  if (!node) return;
  const depth = menuDateWheelGeometry(position);
  node.style.setProperty("--wheel-angle", `${depth.angle}deg`);
  node.style.setProperty("--wheel-radius", `${MENU_DATE_WHEEL_RADIUS_PX}px`);
  node.style.setProperty(
    "--wheel-perspective",
    `${MENU_DATE_WHEEL_PERSPECTIVE_PX}px`,
  );
  node.style.setProperty("--wheel-y", `${depth.y}px`);
  node.style.setProperty("--wheel-trapezoid", String(depth.trapezoid));
  node.style.setProperty("--wheel-scale", String(depth.scale));
  node.style.setProperty("--wheel-opacity", String(depth.opacity));
  node.style.setProperty("--wheel-blur", `${depth.blur}px`);
  node.style.setProperty(
    "--wheel-focus",
    String(Math.max(0, 1 - Math.min(1, Math.abs(position) / 0.5))),
  );
  node.style.pointerEvents =
    depth.opacity > 0.01 && Math.abs(position) <= MENU_DATE_WHEEL_VISIBLE_RADIUS
      ? "auto"
      : "none";
}

/* 滚轮用多个层叠的 3D 数字做出椭圆弧面，缓存数字的命中框会与可见数字
   重叠。点击不能依赖最上层 DOM 节点，而要按指针所在的列和弧形中的一行
   来判定；这样连续点击时，即使数字正在滚动或刚被重建也不会丢点击。 */
function menuDateWheelPointerHit(face, clientX, clientY) {
  const wheel = face?.querySelector(".menu-date-wheel");
  if (!wheel) return null;
  const wheelRect = wheel.getBoundingClientRect();
  if (
    clientX < wheelRect.left ||
    clientX > wheelRect.right ||
    clientY < wheelRect.top ||
    clientY > wheelRect.bottom
  ) {
    return null;
  }
  const column = [...wheel.querySelectorAll(".menu-date-wheel-col")].find(
    (node) => {
      const rect = node.getBoundingClientRect();
      return clientX >= rect.left && clientX <= rect.right;
    },
  );
  if (!column) return null;

  const centerY = wheelRect.top + wheelRect.height / 2;
  let step = 0;
  let nearest = Infinity;
  for (
    let candidate = -MENU_DATE_WHEEL_VISIBLE_RADIUS;
    candidate <= MENU_DATE_WHEEL_VISIBLE_RADIUS;
    candidate += 1
  ) {
    const distance = Math.abs(
      clientY - centerY - menuDateWheelGeometry(candidate).y,
    );
    if (distance < nearest) {
      nearest = distance;
      step = candidate;
    }
  }
  return { part: column.dataset.wheel, step };
}

function menuDateWheelTargetHit(event) {
  const value = event.target.closest?.("[data-date-ms]");
  if (!value) return null;
  const part = value.dataset.wheel;
  const step = Number(value.dataset.step) || 0;
  if (
    !MENU_DATE_WHEEL_COLUMNS.includes(part) ||
    Math.abs(step) > MENU_DATE_WHEEL_VISIBLE_RADIUS
  ) {
    return null;
  }
  return { part, step };
}

function finishMenuDateRoll(face) {
  const state = face && menuDateRollStates.get(face);
  if (!state) return;
  menuDateRollStates.delete(face);
  state.animations.forEach((animation) => {
    try {
      animation.cancel();
    } catch {}
  });
  state.finalize();
}

const wrapMenuDateValue = (value, size) => ((value % size) + size) % size;

function menuDatePartStep(ms, part, step) {
  const d = new Date(Number(ms));
  const delta = Number(step) || 0;
  if (part === "month") {
    const year = d.getFullYear();
    const month = wrapMenuDateValue(d.getMonth() + delta, 12);
    const lastDay = new Date(year, month + 1, 0).getDate();
    d.setFullYear(year, month, Math.min(d.getDate(), lastDay));
  } else if (part === "day") {
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(wrapMenuDateValue(d.getDate() - 1 + delta, lastDay) + 1);
  } else if (part === "hour") {
    d.setHours(wrapMenuDateValue(d.getHours() + delta, 24));
  } else {
    d.setMinutes(wrapMenuDateValue(d.getMinutes() + delta, 60));
  }
  return d.getTime();
}

function menuDateWheelColumn(part, ms, radius = MENU_DATE_WHEEL_BUFFER_RADIUS) {
  const base = new Date(Number(ms) || Date.now());
  const steps = menuDateWheelSteps(radius);
  const values = steps.map((step) => {
    const d = new Date(menuDatePartStep(base.getTime(), part, step));
    const pad = (n) => String(n).padStart(2, "0");
    const text =
      part === "month"
        ? pad(d.getMonth() + 1)
        : part === "day"
          ? pad(d.getDate())
          : part === "hour"
            ? pad(d.getHours())
            : pad(d.getMinutes());
    const spoken = uiLanguageIsEnglish()
      ? part === "month"
        ? EN_MONTH_YEAR_FORMAT.format(d)
        : part === "day"
          ? EN_LONG_DATE_FORMAT.format(d)
          : `${pad(d.getHours())}:${pad(d.getMinutes())}`
      : part === "month"
        ? `${d.getFullYear()}年${d.getMonth() + 1}月`
        : part === "day"
          ? `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`
          : `${pad(d.getHours())}时${pad(d.getMinutes())}分`;
    return {
      ms: d.getTime(),
      text,
      spoken,
      step,
      current: step === 0,
      peeked: Math.abs(step) === MENU_DATE_WHEEL_PEEK_RADIUS,
      buffered: Math.abs(step) > MENU_DATE_WHEEL_PEEK_RADIUS,
    };
  });
  return `<div class="menu-date-wheel-col" data-wheel="${part}">
    <div class="menu-date-wheel-base">
      ${values
        .map(
          (
            entry,
          ) => `<button class="menu-date-wheel-value${entry.current ? " is-current" : ""}${entry.peeked ? " is-peek" : ""}"
      type="button" data-wheel="${part}" data-date-ms="${entry.ms}" data-step="${entry.step}"
      style="${menuDateWheelDepthStyle(entry.step, part)}"
      aria-label="${entry.spoken}"${entry.current ? ' aria-current="true"' : ""}
      ${entry.buffered ? 'aria-hidden="true" tabindex="-1"' : ""}>
        <span class="menu-date-wheel-glyph">${entry.text}</span>
      </button>`,
        )
        .join("")}
    </div>
    <div class="menu-date-wheel-lens" data-wheel="${part}" aria-hidden="true">
      <div class="menu-date-wheel-lens-content"
        style="--wheel-lens-magnify:${MENU_DATE_WHEEL_LENS_SCALE}">
        ${values
          .map(
            (
              entry,
            ) => `<span class="menu-date-wheel-lens-value${entry.current ? " is-current" : ""}"
          data-wheel="${part}" data-date-ms="${entry.ms}" data-step="${entry.step}"
          style="${menuDateWheelDepthStyle(entry.step, part)}">
            <span class="menu-date-wheel-glyph">${entry.text}</span>
          </span>`,
          )
          .join("")}
      </div>
    </div>
  </div>`;
}

function menuDateWheelHTML(ms, radius = MENU_DATE_WHEEL_BUFFER_RADIUS) {
  const labels = uiLanguageIsEnglish()
    ? ["Month", "Day", "Hour", "Minute"]
    : ["月", "日", "时", "分"];
  return `<div class="menu-date-wheel-labels" aria-hidden="true">
      ${labels.map((label) => `<span>${label}</span>`).join("")}
    </div>
    <div class="menu-date-wheel">
      <span class="menu-date-selection" aria-hidden="true"></span>
      ${menuDateWheelColumn("month", ms, radius)}
      ${menuDateWheelColumn("day", ms, radius)}
      ${menuDateWheelColumn("hour", ms, radius)}
      ${menuDateWheelColumn("minute", ms, radius)}
    </div>`;
}

function menuDateEditorHTML(ms, { showHint = false } = {}) {
  const base = new Date(Number(ms) || Date.now());
  const weekday = uiLanguageIsEnglish()
    ? new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(base)
    : MENU_WEEKDAYS[base.getDay()];
  return `<div class="menu-submenu-inner menu-date-inner">
    <div class="menu-date-head" data-date-reveal>
      <span class="menu-date-weekday">${weekday}</span>
      <span class="menu-date-year-field">
        <span class="menu-date-year" role="button" tabindex="0">${base.getFullYear()}${uiLanguageIsEnglish() ? "" : "年"}</span>
        <input class="menu-date-year-input" type="text" inputmode="numeric"
          maxlength="4" autocomplete="off" spellcheck="false"
          aria-label="输入年份" hidden />
      </span>
      <button class="menu-inline-confirm menu-date-confirm" type="button"
        aria-label="关闭时间调整">${ICON_X}</button>
    </div>
    <div class="menu-date-face" tabindex="0" role="group" data-part="day"
      aria-label="上下键调整当前一列，左右键切换年、月、日、时、分">
      ${menuDateWheelHTML(ms)}
    </div>
    <div class="menu-date-foot${showHint ? "" : " is-status-only"}" data-date-reveal>
      ${showHint ? `<span>${uiLanguageIsEnglish() ? "Scroll or drag vertically · Press Enter to save" : "滚轮或按住上下拖动调整 · 回车存储"}</span>` : ""}
      <span class="menu-date-status" aria-live="polite"></span>
    </div>
    <input class="menu-date-input" type="datetime-local" step="60" tabindex="-1"
      value="${menuDateInputValue(ms)}" aria-hidden="true" />
  </div>`;
}

function syncMenuDateEditor(
  layer,
  ms,
  { animate = true, rollPart = null, rollSteps = 0, radius = null } = {},
) {
  finishMenuDateReveal();
  if (!layer || !Number.isFinite(Number(ms))) return;
  const face = layer.querySelector(".menu-date-face");
  finishMenuDateRoll(face);
  const input = layer.querySelector(".menu-date-input");
  if (input) input.value = menuDateInputValue(ms);
  const weekday = layer.querySelector(".menu-date-weekday");
  const year = layer.querySelector(".menu-date-year");
  const base = new Date(Number(ms));
  if (weekday)
    weekday.textContent = uiLanguageIsEnglish()
      ? new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(base)
      : MENU_WEEKDAYS[base.getDay()];
  if (year)
    year.textContent = `${base.getFullYear()}${uiLanguageIsEnglish() ? "" : "年"}`;
  if (!face) return;
  const part = face.dataset.part || "day";
  const wheelRadius = radius ?? MENU_DATE_WHEEL_BUFFER_RADIUS;
  const replacementParts = rollPart
    ? rollPart === "month"
      ? ["day"]
      : [rollPart]
    : [];
  const replaceWheelColumns = (parts, value) => {
    for (const partName of parts) {
      const current = face.querySelector(
        `.menu-date-wheel-col[data-wheel="${partName}"]`,
      );
      if (!current) continue;
      const template = document.createElement("template");
      template.innerHTML = menuDateWheelColumn(
        partName,
        value,
        wheelRadius,
      ).trim();
      current.replaceWith(template.content.firstElementChild);
    }
  };
  const applyActiveColumn = () => {
    face.dataset.part = part;
    face.querySelectorAll(".menu-date-wheel-col").forEach((node) => {
      node.classList.toggle("is-active", node.dataset.wheel === part);
    });
  };
  const motionAllowed =
    animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const animatedColumn = rollPart
    ? face.querySelector(`.menu-date-wheel-col[data-wheel="${rollPart}"]`)
    : null;
  let rolling = false;

  if (motionAllowed && animatedColumn && rollSteps) {
    rolling = true;
    /* 月份变化可能同时收窄日期范围；日期列直接更新，月份列连续滚动。 */
    if (rollPart === "month") replaceWheelColumns(["day"], ms);
    applyActiveColumn();

    const currentSample = animatedColumn.querySelector(
      ".menu-date-wheel-value.is-current",
    );
    const restSample = animatedColumn.querySelector(
      ".menu-date-wheel-value:not(.is-current)",
    );
    const currentColor = currentSample
      ? getComputedStyle(currentSample).color
      : "";
    const restColor = restSample ? getComputedStyle(restSample).color : "";
    const currentWeight = currentSample
      ? getComputedStyle(currentSample).fontWeight
      : "500";
    const restWeight = restSample
      ? getComputedStyle(restSample).fontWeight
      : "400";
    const duration =
      MENU_DATE_ROLL_MS + Math.min(170, (Math.abs(rollSteps) - 1) * 70);
    const buttons = [
      ...animatedColumn.querySelectorAll(".menu-date-wheel-value"),
    ];
    const lensValues = [
      ...animatedColumn.querySelectorAll(".menu-date-wheel-lens-value"),
    ];
    const animateValue = (node, inLens) => {
      const from = Number(node.dataset.step) || 0;
      const to = from - rollSteps;
      return node.animate(
        menuDateWheelMotionFrames(from, to, inLens, {
          fromColor: getComputedStyle(node).color,
          toColor: to === 0 ? currentColor : restColor,
          fromWeight: getComputedStyle(node).fontWeight,
          toWeight: to === 0 ? currentWeight : restWeight,
        }),
        {
          duration,
          easing: MENU_DATE_ROLL_EASING,
          fill: "both",
        },
      );
    };
    const animations = [
      ...buttons.map((button) => animateValue(button, false)),
      ...lensValues.map((value) => animateValue(value, true)),
    ];
    let finalized = false;
    const finalize = () => {
      if (finalized) return;
      finalized = true;
      if (menuDateRollStates.get(face)?.animations === animations) {
        menuDateRollStates.delete(face);
      }
      if (!face.isConnected) return;
      const finalMs = new Date(input?.value || "").getTime();
      if (!Number.isFinite(finalMs)) return;
      const rebuiltParts = [
        ...new Set([rollPart, ...replacementParts].filter(Boolean)),
      ];
      replaceWheelColumns(rebuiltParts, finalMs);
      applyActiveColumn();
    };
    menuDateRollStates.set(face, { animations, finalize });
    Promise.all(animations.map((animation) => animation.finished))
      .then(finalize)
      .catch(() => {});
  } else {
    /* 拖动时不做滚动动画，但当前拖动列也必须立即重建；
       月份变化还要同步重建“日”列，避免月底日期范围过期。 */
    const directParts = rollPart
      ? [...new Set([rollPart, ...replacementParts])]
      : replacementParts;
    replaceWheelColumns(directParts, ms);
    if (!directParts.length)
      face.innerHTML = menuDateWheelHTML(ms, wheelRadius);
    applyActiveColumn();
  }

  if (motionAllowed && !rolling) {
    const wheel = face.querySelector(".menu-date-wheel");
    wheel?.animate(
      [
        { opacity: 0.45, transform: "translateY(2px)" },
        { opacity: 1, transform: "translateY(0)" },
      ],
      { duration: 150, easing: "cubic-bezier(0.22, 0.72, 0.3, 1)" },
    );
    const activeColumn = face.querySelector(
      `.menu-date-wheel-col[data-wheel="${part}"]`,
    );
    activeColumn
      ?.querySelectorAll(".is-current .menu-date-wheel-glyph")
      .forEach((glyph) => {
        glyph.animate(
          [
            { transform: "scale(0.92)" },
            { transform: "scale(1.02)", offset: 0.7 },
            { transform: "scale(1)" },
          ],
          { duration: 170, easing: "cubic-bezier(0.22, 0.72, 0.3, 1)" },
        );
      });
  }
}

function shiftMenuDate(ms, part, delta) {
  return menuDatePartStep(ms, part, delta);
}

function shiftMenuDateMonth(ms, delta) {
  return menuDatePartStep(ms, "month", delta);
}

function setMenuDateYear(ms, year) {
  const d = new Date(Number(ms));
  const month = d.getMonth();
  const day = d.getDate();
  /* 先把日期落在目标月份，再夹到该月最后一天，闰日跨年不会滚到下个月。 */
  d.setDate(1);
  d.setFullYear(year, month + 1, 0);
  const lastDay = d.getDate();
  d.setFullYear(year, month, Math.min(day, lastDay));
  return d.getTime();
}

const MENU_DATE_OPEN_MS = 280;
const MENU_DATE_OPEN_EASING = "cubic-bezier(0.32, 0.72, 0.42, 1)";
const MENU_DATE_CLOSE_MS = 240;
const MENU_DATE_CLOSE_EASING = "cubic-bezier(0.16, 1, 0.3, 1)";
const VIEWER_DATE_CLOSE_MS = 190;

/* 日期卡片放大时，标题、日期、滚轮一档一档浮出来；所有阶段的终点
   都对齐到外框展开完成的那一刻，不再出现框已经停稳、内容还在浮现。 */
function revealMenuDate(inner, { duration = MENU_DATE_OPEN_MS } = {}) {
  menuDateRevealAnims.forEach((anim) => anim.cancel());
  menuDateRevealAnims = [];
  if (!inner || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    return;
  const groups = inner.querySelectorAll("[data-date-reveal]");
  groups.forEach((node, index) => {
    const delay = Math.round(duration * (0.12 + index * 0.055));
    menuDateRevealAnims.push(
      node.animate(
        [
          { opacity: 0, transform: "translateY(9px)", filter: "blur(2px)" },
          { opacity: 1, transform: "translateY(0)", filter: "blur(0)" },
        ],
        {
          duration: duration - delay,
          delay,
          easing: "cubic-bezier(0.2, 0.72, 0.26, 1)",
          fill: "both",
        },
      ),
    );
  });
  const values = inner.querySelectorAll(".menu-date-wheel-glyph");
  values.forEach((node, index) => {
    const delay = Math.round(duration * (0.3 + Math.min(index, 8) * 0.025));
    menuDateRevealAnims.push(
      node.animate(
        [
          { opacity: 0, transform: "translateY(5px) scale(0.97)" },
          { opacity: 1, transform: "translateY(0) scale(1)" },
        ],
        {
          duration: duration - delay,
          delay,
          easing: "cubic-bezier(0.2, 0.72, 0.26, 1)",
          fill: "both",
        },
      ),
    );
  });
}

/* 用户很快开始滚动或点击时，不要让其后的列还停在展开动画的中间透明态。 */
function finishMenuDateReveal() {
  menuDateRevealAnims.forEach((animation) => {
    try {
      animation.finish();
    } catch {}
  });
  menuDateRevealAnims = [];
}

/* 照片菜单和查看器共用同一套时间滚轮交互。保存与关闭由调用方决定：
   菜单里写选中的项目并收回菜单，查看器里只写当前这一项并收起右上角卡片。 */
function bindDateEditorControls(
  layer,
  { items = [], save, onClose, onDismiss, showSavingStatus = true } = {},
) {
  const input = layer.querySelector(".menu-date-input");
  const confirm = layer.querySelector(".menu-date-confirm");
  const face = layer.querySelector(".menu-date-face");
  const status = layer.querySelector(".menu-date-status");
  const yearLabel = layer.querySelector(".menu-date-year");
  const yearInput = layer.querySelector(".menu-date-year-input");
  const columns = MENU_DATE_WHEEL_COLUMNS;
  const editorItems = [...items];
  let saving = false;
  let editingYear = false;

  const closeEditor = () => {
    stopAllDateFlings(true);
    if (typeof onClose === "function") onClose();
  };
  const dismissEditor = () => {
    if (typeof onDismiss === "function") onDismiss();
    else closeEditor();
  };
  const currentMs = () => {
    const value = new Date(input?.value || "").getTime();
    return Number.isFinite(value) ? value : null;
  };
  const isUnchanged = (ms = currentMs()) =>
    editorItems.length > 0 &&
    editorItems.every(
      (item) => Math.floor(itemTime(item) / 60000) === Math.floor(ms / 60000),
    );
  const syncConfirm = () => {
    if (!confirm) return;
    const ms = currentMs();
    const unchanged = isUnchanged(ms);
    const mode = unchanged ? "unchanged" : "changed";
    confirm.disabled = saving || !ms;
    confirm.dataset.mode = mode;
    confirm.innerHTML = unchanged ? ICON_X : ICON_CHECK;
    confirm.setAttribute(
      "aria-label",
      unchanged ? "关闭时间调整" : "保存并关闭时间调整",
    );
  };
  const setDate = (ms, animate = true, rollPart = null, rollSteps = 0) => {
    if (!Number.isFinite(Number(ms)) || !input) return;
    syncMenuDateEditor(layer, Number(ms), { animate, rollPart, rollSteps });
    syncConfirm();
  };
  const setPart = (part) => {
    if (!face || !columns.includes(part)) return;
    face.dataset.part = part;
    face.querySelectorAll(".menu-date-wheel-col").forEach((node) => {
      node.classList.toggle("is-active", node.dataset.wheel === part);
    });
  };
  const finishYearEdit = (commit) => {
    if (!editingYear || !yearInput || !yearLabel) return;
    editingYear = false;
    const yearText = yearInput.value.trim();
    const ms = currentMs();
    if (commit && ms && /^\d{4}$/.test(yearText) && Number(yearText) >= 1000) {
      setDate(setMenuDateYear(ms, Number(yearText)), false);
    }
    yearInput.hidden = true;
    yearLabel.hidden = false;
    yearInput.value = "";
  };
  const beginYearEdit = (event) => {
    const ms = currentMs();
    if (!ms || !yearInput || !yearLabel || saving) return;
    event?.preventDefault();
    event?.stopPropagation();
    stopAllDateFlings(true);
    editingYear = true;
    yearInput.value = String(new Date(ms).getFullYear());
    yearLabel.hidden = true;
    yearInput.hidden = false;
    yearInput.focus({ preventScroll: true });
    yearInput.select();
  };
  const submit = async () => {
    stopAllDateFlings(true);
    const ms = currentMs();
    if (!input || !ms) {
      input?.focus({ preventScroll: true });
      return;
    }
    if (isUnchanged(ms)) {
      dismissEditor();
      return;
    }
    if (saving || typeof save !== "function") return;
    saving = true;
    input.disabled = true;
    if (confirm) confirm.disabled = true;
    if (status && showSavingStatus) status.textContent = "正在保存到“照片”…";
    const ok = await save(ms, editorItems);
    if (!ok && input.isConnected) {
      saving = false;
      input.disabled = false;
      face?.focus({ preventScroll: true });
      if (status) status.textContent = "写入失败，请重试";
      syncConfirm();
    }
  };

  input?.addEventListener("input", () => {
    setDate(currentMs());
  });
  input?.addEventListener("change", () => {
    setDate(currentMs());
  });
  input?.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (!saving) closeEditor();
    }
  });
  yearLabel?.addEventListener("dblclick", beginYearEdit);
  yearLabel?.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key !== "Enter" && event.key !== " ") return;
    beginYearEdit(event);
  });
  yearInput?.addEventListener("input", () => {
    yearInput.value = yearInput.value.replace(/\D/g, "").slice(0, 4);
  });
  yearInput?.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Enter") {
      event.preventDefault();
      finishYearEdit(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finishYearEdit(false);
    }
  });
  yearInput?.addEventListener("blur", () => finishYearEdit(true));
  const activateWheelValue = (part, step, event) => {
    event.preventDefault();
    event.stopPropagation();
    stopDateFling(part, true);
    setPart(part);
    if (step) setDate(shiftMenuDate(currentMs(), part, step), true, part, step);
  };
  /* 相邻刻度中心距离的一半，就是“下一格已经进入阴影区域一半”的位置。
     从那里开始磁吸，因此不用继续拖满一整格，也不必等松手。 */
  const DATE_DRAG_ROW_GAP_PX = Math.max(
    1,
    menuDateWheelGeometry(1).y - menuDateWheelGeometry(0).y,
  );
  const DATE_DRAG_MAGNET_TRIGGER_PX = DATE_DRAG_ROW_GAP_PX / 2;
  /* 与前版 160ms 相比速度降低 30%：160 / 0.7 ≈ 229ms。 */
  const DATE_DRAG_MAGNET_MS = 229;
  const DATE_DRAG_MAGNET_STRENGTH = 0.7;
  const menuDateMagnetEase = (progress) => {
    const magneticEase = 1 - Math.pow(1 - progress, 3);
    return progress + (magneticEase - progress) * DATE_DRAG_MAGNET_STRENGTH;
  };
  let dateDrag = null;
  let dateDragPointerResidual = 0;
  let dateDragVisualResidual = 0;
  let dateDragMagnetFrame = 0;
  let dateDragMagnetColumn = null;
  const dateFlings = new Map();
  const applyDateDragOffset = (column, residual) => {
    if (!column) return;
    dateDragVisualResidual = residual;
    const residualSteps = residual / DATE_DRAG_ROW_GAP_PX;
    column.querySelectorAll("[data-date-ms]").forEach((node) => {
      applyMenuDateWheelDepth(node, Number(node.dataset.step) + residualSteps);
    });
  };
  const stopDateDragMagnet = (removeOffset = false) => {
    if (dateDragMagnetFrame) cancelAnimationFrame(dateDragMagnetFrame);
    dateDragMagnetFrame = 0;
    if (removeOffset) {
      applyDateDragOffset(dateDragMagnetColumn, 0);
    }
    dateDragMagnetColumn = null;
  };
  const startDateDragMagnet = (column, offset) => {
    stopDateDragMagnet();
    if (!column) return;
    dateDragMagnetColumn = column;
    column.classList.add("is-wheel-moving");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      applyDateDragOffset(column, dateDragPointerResidual);
      dateDragMagnetColumn = null;
      column.classList.remove("is-wheel-moving");
      return;
    }
    const startedAt = performance.now();
    applyDateDragOffset(column, dateDragPointerResidual + offset);
    const tick = (now) => {
      if (!column.isConnected) {
        dateDragMagnetFrame = 0;
        return;
      }
      const progress = Math.min(1, (now - startedAt) / DATE_DRAG_MAGNET_MS);
      /* 保留一部分线性跟随，只叠加 70% 的磁吸加速度：
         总时长不变，但刚越过半格时的吸力比原来弱约 30%。 */
      const eased = menuDateMagnetEase(progress);
      const target = dateDrag ? dateDragPointerResidual : 0;
      applyDateDragOffset(column, target + offset * (1 - eased));
      if (progress < 1) {
        dateDragMagnetFrame = requestAnimationFrame(tick);
      } else {
        dateDragMagnetFrame = 0;
        if (!dateDrag) {
          applyDateDragOffset(column, 0);
          dateDragMagnetColumn = null;
          column.classList.remove("is-wheel-moving");
        }
      }
    };
    dateDragMagnetFrame = requestAnimationFrame(tick);
  };
  const roundedWheelPosition = (position) =>
    position < 0 ? -Math.floor(-position + 0.5) : Math.floor(position + 0.5);
  const commitDateFlingStep = (fling, position) => {
    const nextStep = roundedWheelPosition(position);
    if (nextStep === fling.committed) return;
    const ms = currentMs();
    if (!ms) return;
    const stepDelta = nextStep - fling.committed;
    setDate(
      shiftMenuDate(ms, fling.part, stepDelta),
      false,
      fling.part,
      stepDelta,
    );
    fling.committed = nextStep;
    fling.column = face.querySelector(
      `.menu-date-wheel-col[data-wheel="${fling.part}"]`,
    );
  };
  const stopDateFling = (part, removeOffset = true) => {
    const fling = dateFlings.get(part);
    if (!fling) return;
    if (fling.frame) cancelAnimationFrame(fling.frame);
    if (removeOffset) applyDateDragOffset(fling.column, 0);
    fling.column?.classList.remove("is-wheel-moving");
    dateFlings.delete(part);
  };
  const stopAllDateFlings = (removeOffset = true) => {
    [...dateFlings.keys()].forEach((part) => {
      stopDateFling(part, removeOffset);
    });
  };
  const startDateFling = (fling) => {
    stopDateFling(fling.part, false);
    const state = {
      ...fling,
      frame: 0,
      lastTime: performance.now(),
    };
    dateFlings.set(state.part, state);
    state.column?.classList.add("is-wheel-moving");
    const tick = (now) => {
      const current = dateFlings.get(state.part);
      if (!current || current !== state || !current.column?.isConnected) {
        if (current === state) dateFlings.delete(state.part);
        return;
      }
      const elapsed = Math.min(42, Math.max(8, now - current.lastTime));
      current.lastTime = now;
      /* 约 310ms 的速度衰减时间常数，让快拖有连续余速，
         慢拖松手后则尽快停住；最低速度会把剩余距离柔和地收进整数刻度。 */
      current.velocity *= Math.exp(-0.0032 * elapsed);
      if (Math.abs(current.velocity) >= 0.0012) {
        current.position += current.velocity * elapsed;
        current.settle = null;
      } else {
        const target = roundedWheelPosition(current.position);
        if (!current.settle || current.settle.target !== target) {
          current.settle = {
            target,
            origin: current.position,
            startedAt: now,
          };
        }
        const settleProgress = Math.min(
          1,
          (now - current.settle.startedAt) / DATE_DRAG_MAGNET_MS,
        );
        current.position =
          current.settle.origin +
          (target - current.settle.origin) * menuDateMagnetEase(settleProgress);
        current.settle.progress = settleProgress;
      }
      commitDateFlingStep(current, current.position);
      const residual =
        (current.committed - current.position) * DATE_DRAG_ROW_GAP_PX;
      applyDateDragOffset(current.column, residual);
      const settled =
        Math.abs(current.velocity) < 0.0012 &&
        current.settle?.progress >= 1 &&
        Math.abs(current.committed - current.position) < 0.004;
      if (!settled) {
        current.frame = requestAnimationFrame(tick);
      } else {
        applyDateDragOffset(current.column, 0);
        current.column?.classList.remove("is-wheel-moving");
        dateFlings.delete(current.part);
      }
    };
    state.frame = requestAnimationFrame(tick);
  };
  const finishDateDrag = (event, cancelled = false) => {
    if (!dateDrag || event.pointerId !== dateDrag.pointerId) return;
    const drag = dateDrag;
    const releaseResidual = dateDragVisualResidual;
    const releaseTime = performance.now();
    dateDrag = null;
    face.classList.remove("is-dragging");
    try {
      face.releasePointerCapture(event.pointerId);
    } catch {}
    if (!cancelled && !drag.moved && drag.hit) {
      stopDateFling(drag.part, true);
      stopDateDragMagnet(true);
      activateWheelValue(drag.hit.part, drag.hit.step, event);
    } else if (!cancelled && drag.moved) {
      const recentSamples = [
        ...drag.samples.filter((sample) => releaseTime - sample.time <= 120),
        { time: releaseTime, y: drag.latestY },
      ];
      const firstSample = recentSamples[0];
      const lastSample = recentSamples[recentSamples.length - 1];
      const sampleDuration = lastSample.time - firstSample.time;
      const travelVelocity =
        sampleDuration >= 16
          ? -(lastSample.y - firstSample.y) / sampleDuration
          : 0;
      const flingVelocity = Math.max(
        -0.055,
        Math.min(0.055, travelVelocity / DATE_DRAG_ROW_GAP_PX),
      );
      const traveled = drag.startY - drag.latestY;
      /* 只越过半格才进入下一档；松手时不会额外补一次尚未达到门槛的滚动。 */
      const finalStep = Math.trunc(traveled / DATE_DRAG_MAGNET_TRIGGER_PX);
      const steps = finalStep - drag.committedSteps;
      const ms = currentMs();
      let committedSteps = drag.committedSteps;
      let residual = releaseResidual;
      let column = face.querySelector(
        `.menu-date-wheel-col[data-wheel="${drag.part}"]`,
      );
      if (steps && ms) {
        setDate(shiftMenuDate(ms, drag.part, steps), false, drag.part, steps);
        committedSteps = finalStep;
        residual = Math.sign(steps) * DATE_DRAG_MAGNET_TRIGGER_PX;
        column = face.querySelector(
          `.menu-date-wheel-col[data-wheel="${drag.part}"]`,
        );
      }
      stopDateDragMagnet();
      const position = committedSteps - residual / DATE_DRAG_ROW_GAP_PX;
      if (Math.abs(flingVelocity) >= 0.0014) {
        startDateFling({
          part: drag.part,
          column,
          committed: committedSteps,
          position,
          velocity: flingVelocity,
        });
      } else if (Math.abs(residual) > 0.05) {
        dateDragPointerResidual = 0;
        startDateDragMagnet(column, residual);
      } else {
        applyDateDragOffset(column, 0);
        column?.classList.remove("is-wheel-moving");
      }
    } else {
      stopDateFling(drag.part, true);
      stopDateDragMagnet(true);
    }
  };
  face?.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.isPrimary === false) return;
    /* 可见数字自身优先；缓存数字和层叠命中框则退回按坐标判定。 */
    const hit =
      menuDateWheelTargetHit(event) ||
      menuDateWheelPointerHit(face, event.clientX, event.clientY);
    if (!hit || !currentMs()) return;
    event.preventDefault();
    event.stopPropagation();
    stopDateFling(hit.part, true);
    stopDateDragMagnet(true);
    setPart(hit.part);
    dateDragPointerResidual = 0;
    dateDrag = {
      pointerId: event.pointerId,
      startY: event.clientY,
      latestY: event.clientY,
      committedSteps: 0,
      part: hit.part,
      column: face.querySelector(
        `.menu-date-wheel-col[data-wheel="${hit.part}"]`,
      ),
      hit,
      moved: false,
      samples: [{ time: performance.now(), y: event.clientY }],
    };
    dateDrag.column?.classList.add("is-wheel-moving");
    applyDateDragOffset(dateDrag.column, 0);
    face.classList.add("is-dragging");
    face.focus({ preventScroll: true });
    try {
      face.setPointerCapture(event.pointerId);
    } catch {}
  });
  face?.addEventListener("pointermove", (event) => {
    if (!dateDrag || event.pointerId !== dateDrag.pointerId) return;
    const deltaY = event.clientY - dateDrag.startY;
    if (Math.abs(deltaY) < 2) return;
    event.preventDefault();
    event.stopPropagation();
    dateDrag.latestY = event.clientY;
    dateDrag.moved = true;
    dateDrag.samples.push({ time: performance.now(), y: event.clientY });
    if (dateDrag.samples.length > 8) dateDrag.samples.shift();
    const traveled = dateDrag.startY - event.clientY;
    const rawSteps = Math.trunc(traveled / DATE_DRAG_MAGNET_TRIGGER_PX);
    const stepDelta = rawSteps - dateDrag.committedSteps;
    if (stepDelta) {
      const ms = currentMs();
      if (ms) {
        setDate(
          shiftMenuDate(ms, dateDrag.part, stepDelta),
          false,
          dateDrag.part,
          stepDelta,
        );
        dateDrag.committedSteps = rawSteps;
        dateDrag.column = face.querySelector(
          `.menu-date-wheel-col[data-wheel="${dateDrag.part}"]`,
        );
      }
    }
    dateDragPointerResidual = -(
      traveled -
      dateDrag.committedSteps * DATE_DRAG_MAGNET_TRIGGER_PX
    );
    if (stepDelta) {
      startDateDragMagnet(
        dateDrag.column,
        Math.sign(stepDelta) * DATE_DRAG_MAGNET_TRIGGER_PX,
      );
    } else if (!dateDragMagnetFrame) {
      applyDateDragOffset(dateDrag.column, dateDragPointerResidual);
    }
  });
  face?.addEventListener("pointerup", (event) => finishDateDrag(event));
  face?.addEventListener("pointercancel", (event) =>
    finishDateDrag(event, true),
  );
  /* 键盘 / 辅助技术产生的 click 没有鼠标指针坐标，继续按数字节点处理。 */
  face?.addEventListener("click", (event) => {
    if (event.detail !== 0) return;
    const value = event.target.closest("[data-date-ms]");
    if (!value) return;
    activateWheelValue(
      value.dataset.wheel,
      Number(value.dataset.step) || 0,
      event,
    );
  });
  let lastWheelAt = 0;
  face?.addEventListener(
    "wheel",
    (event) => {
      if (dateDrag) return;
      const hit = menuDateWheelPointerHit(face, event.clientX, event.clientY);
      const ms = currentMs();
      if (!hit || !ms) return;
      event.preventDefault();
      event.stopPropagation();
      stopDateFling(hit.part, true);
      const now = performance.now();
      if (now - lastWheelAt < 38) return;
      lastWheelAt = now;
      setPart(hit.part);
      const direction = event.deltaY > 0 ? 1 : -1;
      setDate(
        shiftMenuDate(ms, hit.part, direction),
        true,
        hit.part,
        direction,
      );
    },
    { passive: false },
  );
  layer.addEventListener("keydown", (event) => {
    if (event.target === input) return;
    const ms = currentMs();
    if (!ms) return;
    const part = face?.dataset.part || "day";
    stopDateFling(part, true);
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      setDate(shiftMenuDate(ms, part, direction), true, part, direction);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      const index = columns.indexOf(part);
      const next =
        (index + (event.key === "ArrowRight" ? 1 : -1) + columns.length) %
        columns.length;
      setPart(columns[next]);
    } else if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      event.stopPropagation();
      const direction = event.key === "PageUp" ? -1 : 1;
      setDate(shiftMenuDateMonth(ms, direction), true, "month", direction);
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      submit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (!saving) closeEditor();
    }
  });
  confirm?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    submit();
  });
  setPart("day");
  syncConfirm();
}

function animateMenuContent(kind = menuKind) {
  const menu = $("#popMenu");
  if (
    kind !== "album" &&
    kind !== "library" &&
    kind !== "settings" &&
    kind !== "photos"
  ) {
    renderMenu(kind);
    return;
  }
  const menuSubmenuRun = ++menuSubmenuGeneration;
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  /* WAAPI 不受 CSS 的 reduced-motion 覆盖影响，所以要在发起动画前
     自己降级；同时记住正在播放的高度，快速反向操作不会先跳回起点。 */
  const interruptedSubmenu = menu.querySelector(".menu-submenu");
  const interruptedSubmenuHeight =
    interruptedSubmenu?.getBoundingClientRect().height || 0;
  const interruptedSubmenuOpacity = interruptedSubmenu
    ? Number.parseFloat(getComputedStyle(interruptedSubmenu).opacity) || 0
    : 0;
  finishNumberingBranchMotion();
  /* 展开二级菜单前停掉整菜单的"长出/收回"动画，并解除其高度裁切，
     否则 inline overflow:hidden 会盖过 has-submenu-expanded 的 visible。 */
  menuGrow?.cancel();
  menuGrow = null;
  menu.style.overflow = "";
  menuContentAnim?.cancel();
  menuSubmenuAnim?.cancel();
  menuSubmenuContentAnim?.cancel();
  cancelAnimationFrame(rootSwitchScrollFrame);
  rootSwitchScrollFrame = 0;
  menuContentAnim = null;
  menuSubmenuAnim = null;
  menuSubmenuContentAnim = null;
  menuHeadRadiusAnim?.cancel();
  menuHeadRadiusAnim = null;
  menuCardRadiusAnim?.cancel();
  menuCardRadiusAnim = null;
  menuCardSurfaceAnim?.cancel();
  menuCardSurfaceAnim = null;
  menuGroupPaddingAnim?.cancel();
  menuGroupPaddingAnim = null;
  menuAnchorBottomRadiusAnim?.cancel();
  menuAnchorBottomRadiusAnim = null;
  menuBorderRadiusAnim?.cancel();
  menuBorderRadiusAnim = null;
  detachedSubmenuCleanup?.();
  detachedSubmenuCleanup = null;
  menuDateRevealAnims.forEach((anim) => anim.cancel());
  menuDateRevealAnims = [];

  const timing = {
    duration: MENU_MOTION_DURATION_MS,
    easing: MENU_MOTION_EASING,
  };
  const submenuOpenTiming = {
    duration: MENU_SUBMENU_OPEN_MS,
    easing: MENU_SUBMENU_OPEN_EASING,
  };
  const albumCardOpenTiming = {
    duration: ALBUM_SUBMENU_OPEN_MS,
    easing: ALBUM_SUBMENU_OPEN_EASING,
  };
  const submenu = menu.querySelector(".menu-submenu");
  /* 菜单圆角由 CSS 统一控制；展开 / 收回时别把半径写死回旧值。 */
  const menuRadius = getComputedStyle(menu).borderTopLeftRadius;

  if (albumSubmenu && !submenu) {
    const group = menu.querySelector(
      `.menu-submenu-group[data-submenu-group="${albumSubmenu}"]`,
    );
    const anchorRow = group?.querySelector(":scope > .menu-row");
    if (!group || !anchorRow) return;
    const editingRename = albumSubmenu === "rename";
    const editingTitle =
      menuKind === "settings" && albumSubmenu === "libraryTitle";
    const editingInline = editingRename || editingTitle;
    const editingDate = albumSubmenu === "date";
    const albumOptions = menuKind === "album" || menuKind === "library";
    const albumCard =
      (albumOptions && !editingInline && !editingDate) ||
      albumSubmenu === "cameraDevice";
    const albumCardRadii = albumCard ? albumCardRadiusRange(menu) : null;
    if (albumSubmenu === "cameraDevice") syncCameraDeviceDraftUI();
    const atMenuTop = group.offsetTop === 0;
    const beforeHeight = menu.offsetHeight;
    const anchorHeight = anchorRow.offsetHeight;
    anchorRow.classList.remove("is-closing");
    const fromRadius = getComputedStyle(anchorRow).borderTopLeftRadius;
    anchorRow.classList.add("menu-submenu-head");
    if (editingInline) {
      anchorRow.classList.add("menu-rename-anchor");
      group.classList.add("menu-rename-group");
    } else if (editingDate) {
      anchorRow.classList.add("menu-date-anchor");
      group.classList.add("menu-date-group-expanded");
    } else if (!albumCard && !atMenuTop) {
      menuHeadRadiusAnim = anchorRow.animate(
        [
          { borderTopLeftRadius: fromRadius, borderTopRightRadius: fromRadius },
          { borderTopLeftRadius: menuRadius, borderTopRightRadius: menuRadius },
        ],
        submenuOpenTiming,
      );
    }
    if (editingTitle) anchorRow.classList.add("menu-title-anchor");
    anchorRow.dataset.menuOriginal = anchorRow.dataset.menu;
    anchorRow.removeAttribute("data-menu");
    anchorRow.dataset.submenuBack = "";
    anchorRow.querySelector(".menu-submenu-chevron")?.classList.add("is-open");
    menu.classList.add("has-submenu-expanded");

    const layer = document.createElement("div");
    layer.className = editingInline
      ? `menu-submenu menu-rename-editor${editingTitle ? " menu-title-editor" : ""}`
      : editingDate
        ? "menu-submenu menu-date-editor"
        : `menu-submenu menu-${albumSubmenu}-submenu`;
    if (albumCard) layer.classList.add("is-album-submenu-card");
    /* 日期这一行在菜单中间，展开层从这一行开始接管到菜单底部；
       和二级菜单不同，它覆盖原行，让拍摄时间替代菜单文案出现。 */
    layer.style.top =
      editingInline || editingDate || albumCard
        ? `${anchorRow.offsetTop}px`
        : `${anchorRow.offsetTop + anchorHeight}px`;
    if (albumCard) {
      layer.style.paddingTop = `${anchorHeight}px`;
      layer.style.setProperty(
        "--submenu-card-top-radius",
        `${albumCardRadii.start}px`,
      );
    }
    layer.style.height = "0px";
    if (editingRename) {
      const currentName = albumById(state.activeId)?.name || "";
      layer.innerHTML = `<div class="menu-submenu-inner menu-rename-inner">
        <div class="menu-inline-edit">
          <input class="menu-inline-input" type="text" maxlength="100"
            autocomplete="off" spellcheck="false" aria-label="相簿名称"
            value="${esc(currentName)}" />
          <button class="menu-inline-confirm" type="button" aria-label="确认重命名">${ICON_CHECK}</button>
        </div>
      </div>`;
    } else if (editingTitle) {
      const currentTitle = normalizeLibraryTitle(
        settingsDraft?.libraryTitle ?? libraryTitle,
      );
      layer.innerHTML = `<div class="menu-submenu-inner menu-rename-inner">
        <div class="menu-inline-edit">
          <input class="menu-inline-input" type="text"
            maxlength="${LIBRARY_TITLE_MAX_LENGTH}"
            autocomplete="off" spellcheck="false" aria-label="相簿栏标题"
            value="${esc(currentTitle)}" />
          <button class="menu-inline-confirm" type="button"
            aria-label="应用相簿栏标题">${ICON_CHECK}</button>
        </div>
      </div>`;
    } else if (editingDate) {
      const menuItems =
        menuKind === "photos" ? selectionMenuItems : selectedItemsInViewOrder();
      const first = menuItems[0];
      const initialMs = first ? itemTime(first) : Date.now();
      layer.innerHTML = menuDateEditorHTML(initialMs);
    } else {
      if (albumSubmenu === "extension") prepareExtensionFilterDraft();
      let options;
      switch (albumSubmenu) {
        case "rootSwitch":
          options = rootSwitchOptionsHTML();
          break;
        case "sort":
          options = albumSortOptionsHTML();
          break;
        case "numbering":
          options = numberingMenuOptionsHTML();
          break;
        case "style":
          options = photoStyleOptionsHTML();
          break;
        case "locationFilter":
          options = locationFilterOptionsHTML();
          break;
        case "type":
          options = albumTypeOptionsHTML();
          break;
        case "device":
          options = deviceFilterEditor();
          break;
        case "extension":
          options = extensionFilterOptionsHTML();
          break;
        case "interfaceNames":
          options = interfaceNameOptionsHTML();
          break;
        case "colorMode":
          options = colorModeOptionsHTML();
          break;
        case "windowControls":
          options = windowControlsOptionsHTML();
          break;
        case "closeWindowBehavior":
          options = closeWindowBehaviorOptionsHTML();
          break;
        case "filmstripPosition":
          options = filmstripPositionOptionsHTML();
          break;
        case "viewerWheel":
          options = viewerWheelOptionsHTML();
          break;
        case "locationFlightSpeed":
          options = locationFlightSpeedOptionsHTML();
          break;
        case "thumbnailCorners":
          options = thumbnailCornerOptionsHTML();
          break;
        case "photoWallDefault":
          options = photoWallDefaultOptionsHTML();
          break;
        case "defaultOpen":
          options = defaultOpenOptionsHTML();
          break;
        case "wallpaperCruise":
          options = wallpaperCruiseOptionsHTML();
          break;
        case "wallpaperCruiseSpeed":
          options = wallpaperCruiseSpeedOptionsHTML();
          break;
        case "masonryWallDirection":
          options = masonryWallDirectionOptionsHTML();
          break;
        case "display":
          options = displayOptionsHTML();
          break;
        case "cameraDevice":
          options = cameraDeviceOptionsHTML();
          break;
        case "filter":
        default:
          options = albumFilterOptionsHTML();
          break;
      }
      layer.innerHTML = `<div class="menu-submenu-inner">${options}</div>`;
    }
    group.append(layer);
    setupMenuExtras(layer, albumSubmenu);
    menuPushedRows.forEach((p) => p.anim?.cancel());
    menuPushedRows = [];
    menuInlinePush = false;
    const recedingRows = mainMenuRows(menu).filter((row) => row !== anchorRow);
    for (const row of recedingRows) {
      row.classList.add("is-menu-receding");
      row.inert = true;
      row.setAttribute("aria-hidden", "true");
    }

    const inner = layer.querySelector(".menu-submenu-inner");
    const currentChoice = albumCard
      ? inner.querySelector(
          ".menu-submenu-option.is-current, .menu-root-option.is-current, .is-current",
        )
      : null;
    let submenuHeight = editingInline
      ? anchorHeight
      : editingDate
        ? Math.max(anchorHeight, inner.offsetHeight)
        : inner.offsetHeight;
    if (!DETACHED_SETTINGS_SUBMENUS.has(albumSubmenu)) {
      const availableBelow =
        window.innerHeight -
        anchorRow.getBoundingClientRect().bottom -
        POPOVER_EDGE_GAP;
      if (submenuHeight > availableBelow) {
        if (availableBelow < 140) {
          const actions = inner.querySelector(".menu-filter-actions");
          if (actions) actions.style.position = "static";
        }
        inner.style.maxHeight = `${Math.max(anchorHeight, availableBelow)}px`;
        inner.style.overflowY = "auto";
        inner.style.overscrollBehavior = "contain";
        submenuHeight = inner.offsetHeight;
      }
    }
    if (DETACHED_SETTINGS_SUBMENUS.has(albumSubmenu)) {
      layer.classList.add("menu-settings-submenu");
      /* 设置菜单的行高是 42px，须在类名生效后重新测量。否则内容未溢出时
         会沿用通用菜单的 44px 行高，在最后一项下方留下空白，并让末行悬停
         底色错位到菜单底边。 */
      submenuHeight = Math.max(anchorHeight, inner.offsetHeight);
      const rootSwitchExpanded = albumSubmenu === "rootSwitch";
      menu.classList.add("is-detached-settings-submenu-expanded");
      const anchorBottom = anchorRow.getBoundingClientRect().bottom;
      const maximumCardHeight = Math.max(
        anchorHeight,
        window.innerHeight - anchorBottom - POPOVER_EDGE_GAP,
      );
      if (submenuHeight > maximumCardHeight) {
        inner.style.maxHeight = `${maximumCardHeight}px`;
        inner.style.overflowY = "auto";
        inner.style.overscrollBehavior = "contain";
        submenuHeight = inner.offsetHeight;
      }
      layer.classList.add("is-detached");
      layer.style.position = "absolute";
      layer.style.left = "0";
      layer.style.right = "0";
      layer.style.width = "auto";
      layer.style.top = `${anchorRow.offsetTop + anchorHeight}px`;
      if (rootSwitchExpanded) {
        const fromBottomRadius = getComputedStyle(menu).borderBottomLeftRadius;
        menu.classList.add("is-root-switch-expanded");
        menuBorderRadiusAnim = menu.animate(
          [
            {
              borderBottomLeftRadius: fromBottomRadius,
              borderBottomRightRadius: fromBottomRadius,
            },
            { borderBottomLeftRadius: "0px", borderBottomRightRadius: "0px" },
          ],
          { ...timing, fill: "forwards" },
        );
      }
    }
    /* 筛选、类型、排序都只让当前行的二级菜单向下铺开；
       三横杠菜单本身始终保持展开前的高度，下边缘不能跟着变长。
       内嵌的重命名 / 时间编辑也不需要拉伸外壳。 */
    const expandedHeight = beforeHeight;
    const albumCardHeight = anchorHeight + submenuHeight;
    menu.style.height = `${beforeHeight}px`;
    layer.style.height =
      editingInline || editingDate
        ? `${submenuHeight}px`
        : albumCard
          ? `${anchorHeight}px`
          : "0px";
    void layer.offsetHeight;
    group.getBoundingClientRect();
    group.classList.add("is-expanded", "has-open-submenu");
    if (albumCard) {
      group.classList.add("is-submenu-card");
      group.classList.toggle("has-current-choice", Boolean(currentChoice));
    }
    if (albumCard && reducedMotion) {
      layer.style.height = `${albumCardHeight}px`;
      layer.style.opacity = "1";
      layer.style.setProperty(
        "--submenu-card-top-radius",
        `${albumCardRadii.end}px`,
      );
      anchorRow.style.setProperty(
        "--submenu-card-top-radius",
        `${albumCardRadii.end}px`,
      );
      menu.style.removeProperty("--menu-submenu-ms");
    } else if (albumCard && !reducedMotion) {
      /* 展开与收回共用同一段连续高度和圆角路径。 */
      menuCardSurfaceAnim = null;
      const openFrames = albumSubmenuHeightFrames(
        anchorHeight,
        [],
        albumCardHeight,
      );
      const radiusFrames = albumSubmenuRadiusFrames([], albumCardRadii, {
        keepBottomRadius: menuRowsBelow(menu, anchorRow).length === 0,
      });
      menu.style.setProperty("--menu-submenu-ms", `${ALBUM_SUBMENU_OPEN_MS}ms`);
      anchorRow.style.setProperty(
        "--submenu-card-top-radius",
        `${albumCardRadii.start}px`,
      );
      layer.style.setProperty(
        "--submenu-card-top-radius",
        `${albumCardRadii.start}px`,
      );
      menuContentAnim = null;
      menuSubmenuContentAnim = null;
      menuSubmenuAnim = layer.animate(openFrames, {
        ...albumCardOpenTiming,
        fill: "forwards",
      });
      menuCardRadiusAnim = layer.animate(radiusFrames, {
        ...albumCardOpenTiming,
        fill: "forwards",
      });
      menuHeadRadiusAnim = anchorRow.animate(
        albumSubmenuHeadRadiusFrames(radiusFrames),
        { ...albumCardOpenTiming, fill: "forwards" },
      );
    } else if (editingInline || editingDate) {
      if (editingDate) {
        /* 时间卡片先占住“调整时间”这一整行，再从行底向下铺开。
           外框、阴影和内部内容共用同一条 280ms 时间线；内容和外框
           在最后一帧同时就位，类似右键项目预览从原卡片展开。 */
        const dateOpenTiming = {
          duration: MENU_DATE_OPEN_MS,
          easing: MENU_DATE_OPEN_EASING,
        };
        const dateWidthRatio = Math.min(
          1,
          anchorRow.offsetWidth / Math.max(1, layer.offsetWidth),
        );
        layer.style.transformOrigin = "100% 50%";
        menuContentAnim =
          expandedHeight !== beforeHeight
            ? menu.animate(
                [
                  { height: `${beforeHeight}px` },
                  { height: `${expandedHeight}px` },
                ],
                { ...dateOpenTiming, fill: "forwards" },
              )
            : null;
        const menuGlassColor = getComputedStyle(menu).backgroundColor;
        const dateSurfaceColor = getComputedStyle(layer).backgroundColor;
        const cardShadow = getComputedStyle(layer).boxShadow;
        menu.classList.add("is-date-expanded");
        menuSubmenuAnim = layer.animate(
          [
            {
              height: `${anchorHeight}px`,
              boxShadow: "0 0 0 rgba(0, 0, 0, 0), 0 0 0 rgba(0, 0, 0, 0)",
              backgroundColor: menuGlassColor,
              transform: `scale(${dateWidthRatio}, 1)`,
            },
            {
              height: `${submenuHeight}px`,
              boxShadow: cardShadow,
              backgroundColor: dateSurfaceColor,
              transform: "scale(1, 1)",
            },
          ],
          { ...dateOpenTiming, fill: "forwards" },
        );
        menuSubmenuContentAnim = inner.animate(
          [
            {
              transform: "translateY(-12px) scale(0.985)",
            },
            {
              transform: "translateY(0) scale(1)",
            },
          ],
          { ...dateOpenTiming, fill: "forwards" },
        );
        revealMenuDate(inner, { duration: MENU_DATE_OPEN_MS });
      } else {
        /* 行内重命名不做高度推拉：输入框直接在原行位置从略小、透明
           放大到原尺寸，像整块浮层向屏幕外弹出来。 */
        layer.style.transformOrigin = "50% 50%";
        menuSubmenuAnim = layer.animate(
          [
            { opacity: 0, transform: "scale(0.92)" },
            { opacity: 1, transform: "scale(1.01)", offset: 0.7 },
            { opacity: 1, transform: "scale(1)" },
          ],
          { ...timing, fill: "forwards" },
        );
      }
    } else {
      /* iOS 17 慢放确认：选项卡入流向下推开；被它盖住的旧行同步收拢＋
         淡出（向下退出），菜单总高度基本不变；收回时反向推回。 */
      layer.style.position = "relative";
      layer.style.top = "auto";
      const pushRows = [
        ...menu.querySelectorAll(
          ":scope > .menu-submenu-group > .menu-row, :scope > .menu-row",
        ),
      ];
      const pushIdx = pushRows.indexOf(anchorRow);
      const pushCount = Math.max(
        1,
        Math.round(submenuHeight / Math.max(1, anchorHeight)),
      );
      menuPushedRows = pushRows
        .slice(pushIdx + 1, pushIdx + 1 + pushCount)
        .map((row) => {
          row.classList.remove("is-menu-receding");
          row.style.overflow = "hidden";
          const base = row.offsetHeight;
          const anim = row.animate(
            [
              { height: `${base}px`, opacity: 1 },
              { height: "0px", opacity: 0 },
            ],
            { ...submenuOpenTiming, fill: "forwards" },
          );
          return { row, base, anim };
        });
      menuInlinePush = true;
      menuContentAnim = menu.animate(
        [{ height: `${beforeHeight}px` }, { height: `${expandedHeight}px` }],
        { ...submenuOpenTiming, fill: "forwards" },
      );
      menuSubmenuAnim = layer.animate(
        [{ height: "0px" }, { height: `${submenuHeight}px` }],
        { ...submenuOpenTiming, fill: "forwards" },
      );
      /* iOS：选项原地被高度裁切"揭开"，不额外下滑，保持与父行对齐。 */
      menuSubmenuContentAnim = null;
    }

    if (editingRename) {
      const input = layer.querySelector(".menu-inline-input");
      const confirm = layer.querySelector(".menu-inline-confirm");
      const syncConfirm = () => {
        if (confirm) confirm.disabled = !input?.value.trim();
      };
      const submit = async () => {
        if (!input) return;
        const value = input.value.trim();
        if (!value) {
          input.focus({ preventScroll: true });
          return;
        }
        const album = albumById(state.activeId);
        if (album && value === album.name) {
          albumSubmenu = null;
          animateMenuContent("album");
          return;
        }
        input.disabled = true;
        if (confirm) confirm.disabled = true;
        const ok = await renameAlbumTo(Number(state.activeId), value);
        if (!ok && input.isConnected) {
          input.disabled = false;
          input.focus({ preventScroll: true });
          input.select();
          syncConfirm();
        }
      };
      input?.addEventListener("input", syncConfirm);
      input?.addEventListener("click", (event) => event.stopPropagation());
      input?.addEventListener("keydown", (event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          submit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          albumSubmenu = null;
          animateMenuContent("album");
        }
      });
      confirm?.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        submit();
      });
      syncConfirm();
      requestAnimationFrame(() => {
        if (!input?.isConnected) return;
        input.focus({ preventScroll: true });
        input.select();
      });
    }
    if (editingTitle) {
      const input = layer.querySelector(".menu-inline-input");
      const confirm = layer.querySelector(".menu-inline-confirm");
      const closeEditor = () => {
        albumSubmenu = null;
        animateMenuContent(menuKind);
      };
      const submit = () => {
        if (!input) return;
        const next = normalizeLibraryTitle(input.value);
        applyLibraryTitle(next);
        void persistPersistentSettings();
        closeEditor();
      };
      input?.addEventListener("input", () => {
        settingsDraft.libraryTitle = input.value;
        syncSidebarTitle(input.value);
      });
      input?.addEventListener("click", (event) => event.stopPropagation());
      input?.addEventListener("keydown", (event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          submit();
        } else if (event.key === "Escape") {
          event.preventDefault();
          syncSidebarTitle();
          closeEditor();
        }
      });
      confirm?.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        submit();
      });
      requestAnimationFrame(() => {
        if (!input?.isConnected) return;
        input.focus({ preventScroll: true });
        input.select();
      });
    }
    if (editingDate) {
      bindDateEditorControls(layer, {
        items:
          menuKind === "photos"
            ? selectionMenuItems
            : selectedItemsInViewOrder(),
        save: saveSelectedItemDate,
        onDismiss: () => closeMenu(),
        onClose: () => {
          albumSubmenu = null;
          animateMenuContent(menuKind);
        },
      });
    }
    const finish = () => {
      if (menuSubmenuRun !== menuSubmenuGeneration) return;
      const menuAnim = menuContentAnim;
      const submenuAnim = menuSubmenuAnim;
      const contentAnim = menuSubmenuContentAnim;
      const radiusAnim = menuHeadRadiusAnim;
      const cardRadiusAnim = menuCardRadiusAnim;
      const cardSurfaceAnim = menuCardSurfaceAnim;
      const borderAnim = menuBorderRadiusAnim;
      menu.style.height = `${expandedHeight}px`;
      layer.style.height = `${albumCard ? albumCardHeight : submenuHeight}px`;
      if (albumCard) {
        layer.style.setProperty(
          "--submenu-card-top-radius",
          `${albumCardRadii.end}px`,
        );
        anchorRow.style.setProperty(
          "--submenu-card-top-radius",
          `${albumCardRadii.end}px`,
        );
        menu.style.removeProperty("--menu-submenu-ms");
      }
      menuAnim?.cancel();
      submenuAnim?.cancel();
      contentAnim?.cancel();
      radiusAnim?.cancel();
      cardRadiusAnim?.cancel();
      cardSurfaceAnim?.cancel();
      if (albumCard) layer.style.removeProperty("opacity");
      borderAnim?.cancel();
      menuContentAnim = null;
      menuSubmenuAnim = null;
      menuSubmenuContentAnim = null;
      menuHeadRadiusAnim = null;
      menuCardRadiusAnim = null;
      menuCardSurfaceAnim = null;
      menuBorderRadiusAnim = null;
    };
    Promise.all(
      [
        menuContentAnim?.finished,
        menuSubmenuAnim?.finished,
        menuSubmenuContentAnim?.finished,
      ].filter(Boolean),
    ).then(finish, finish);
    return;
  }

  if (!albumSubmenu && submenu) {
    const beforeHeight = menu.offsetHeight;
    const submenuHeight = Math.max(
      submenu.offsetHeight,
      interruptedSubmenuHeight,
    );
    const editingRename = submenu.classList.contains("menu-rename-editor");
    const editingDate = submenu.classList.contains("menu-date-editor");
    cancelLayoutPreview?.();
    cancelLayoutPreview = null;
    const albumCard = submenu.classList.contains("is-album-submenu-card");
    const albumCardRadii = albumCard ? albumCardRadiusRange(menu) : null;
    const group = submenu.closest(".menu-submenu-group");
    const groupName = group?.dataset.submenuGroup;
    const closingDetachedSubmenu = DETACHED_SETTINGS_SUBMENUS.has(groupName);
    const closingRootSwitch = groupName === "rootSwitch";
    if (closingRootSwitch) {
      const targetRadius =
        getComputedStyle(menu).borderTopLeftRadius || menuRadius;
      menuBorderRadiusAnim = menu.animate(
        [
          { borderBottomLeftRadius: "0px", borderBottomRightRadius: "0px" },
          {
            borderBottomLeftRadius: targetRadius,
            borderBottomRightRadius: targetRadius,
          },
        ],
        { ...timing, fill: "forwards" },
      );
    }
    const editingInline = editingRename || editingDate;
    const closeTiming = editingDate
      ? {
          duration: MENU_DATE_CLOSE_MS,
          easing: MENU_DATE_CLOSE_EASING,
        }
      : albumCard
        ? {
            duration: ALBUM_SUBMENU_CLOSE_MS,
            easing: ALBUM_SUBMENU_CLOSE_EASING,
          }
        : editingInline
          ? timing
          : {
              duration: MENU_SUBMENU_CLOSE_MS,
              easing: "linear",
            };
    if (editingDate) menu.classList.remove("is-date-expanded");
    if (closingRootSwitch) {
      const paddingBottom =
        parseFloat(getComputedStyle(group).paddingBottom) || 0;
      if (paddingBottom > 0) {
        menuGroupPaddingAnim = group.animate(
          [{ paddingBottom: `${paddingBottom}px` }, { paddingBottom: "0px" }],
          { ...timing, fill: "forwards" },
        );
      }
    }
    const anchorRow = group?.querySelector(".menu-submenu-head");
    if (closingRootSwitch && anchorRow) {
      const fromBottomRadius =
        parseFloat(getComputedStyle(anchorRow).borderBottomLeftRadius) || 0;
      menuAnchorBottomRadiusAnim = anchorRow.animate(
        [
          {
            borderBottomLeftRadius: `${fromBottomRadius}px`,
            borderBottomRightRadius: `${fromBottomRadius}px`,
          },
          {
            borderBottomLeftRadius: menuRadius,
            borderBottomRightRadius: menuRadius,
          },
        ],
        { ...closeTiming, fill: "forwards" },
      );
    }
    const atMenuTop = group?.offsetTop === 0;
    anchorRow
      ?.querySelector(".menu-submenu-chevron")
      ?.classList.remove("is-open");
    const fromRadius = anchorRow
      ? getComputedStyle(anchorRow).borderTopLeftRadius
      : menuRadius;
    const straightenAnchorCorners =
      !!anchorRow && !atMenuTop && !editingRename && !albumCard;
    if (straightenAnchorCorners) anchorRow.classList.add("is-closing");
    if (straightenAnchorCorners) {
      menuHeadRadiusAnim = anchorRow.animate(
        [
          { borderTopLeftRadius: fromRadius, borderTopRightRadius: fromRadius },
          { borderTopLeftRadius: "0px", borderTopRightRadius: "0px" },
        ],
        closeTiming,
      );
    }
    /* 收起过程中二级菜单仍然存在，先让这一组继续压在其他行上面，
       等最后一帧移除二级菜单后再恢复普通层级。 */
    group?.classList.add("has-open-submenu");
    group?.classList.remove("is-expanded");
    group?.classList.remove("has-current-choice");
    group?.classList.remove("has-extension-confirm");
    const anchorHeight = anchorRow?.offsetHeight || 44;
    if (albumCard) {
      group?.classList.add("is-submenu-card", "is-collapsing-card");
      const belowRows = menuRowsBelow(menu, anchorRow);
      for (const row of belowRows) {
        row.inert = true;
        row.setAttribute("aria-hidden", "true");
        /* 展开时这些行由 CSS 同步退晕；收回时移除类名，
           使用更短的退出时间立即恢复。 */
        row.classList.remove("is-menu-receding", "is-hover-pinned");
      }
      mainMenuRows(menu).forEach((row) => {
        if (belowRows.includes(row)) return;
        row.classList.remove("is-menu-receding", "is-hover-pinned");
        row.inert = false;
        row.removeAttribute("aria-hidden");
      });
    } else {
      mainMenuRows(menu).forEach((row) => {
        row.classList.remove("is-menu-receding", "is-hover-pinned");
        row.inert = false;
        row.removeAttribute("aria-hidden");
      });
    }
    menuSubmenuCollapsing = true;
    menu.classList.add("is-submenu-collapsing");
    menu.style.setProperty(
      "--menu-submenu-collapse-ms",
      `${closeTiming.duration}ms`,
    );
    menu.style.setProperty("--menu-submenu-collapse-ease", closeTiming.easing);
    anchorRow?.classList.add("is-menu-anchor-closing");
    submenu.style.pointerEvents = "none";
    const closingNumberingCard = albumCard && groupName === "numbering";
    const baseHeight = menuInlinePush
      ? beforeHeight
      : closingNumberingCard
        ? collapsedMainMenuHeight(menu)
        : albumCard
          ? beforeHeight
          : collapsedMainMenuHeight(menu);
    menu.style.height = `${beforeHeight}px`;
    submenu.style.height = `${submenuHeight}px`;
    if (albumCard) {
      submenu.style.opacity = `${interruptedSubmenuOpacity}`;
    }
    if (editingInline) {
      menuContentAnim = menu.animate(
        [{ height: `${beforeHeight}px` }, { height: `${baseHeight}px` }],
        { ...closeTiming, fill: "forwards" },
      );
      if (editingDate) {
        /* 时间卡片把“调整时间”文字中心作为折叠原点：
           顶边向下、底边向上同时合拢，最终消失在这一行文字的位置。 */
        anchorRow?.classList.remove("menu-date-anchor");
        group?.classList.remove("menu-date-group-expanded");
        const anchorHeight = anchorRow?.offsetHeight || 44;
        const anchorTextY = anchorHeight / 2;
        const retractY = anchorTextY - submenuHeight / 2;
        const anchorWidth = anchorRow?.offsetWidth || menu.offsetWidth;
        const widthRatio = Math.min(
          1,
          anchorWidth / Math.max(1, submenu.offsetWidth),
        );
        submenu.style.transformOrigin = "100% 50%";
        menuSubmenuAnim = submenu.animate(
          [
            { opacity: 1, transform: "translateY(0) scale(1, 1)" },
            {
              opacity: 0,
              transform: `translateY(${retractY}px) scale(${widthRatio}, 0.03)`,
            },
          ],
          { ...closeTiming, fill: "forwards" },
        );
      } else {
        /* 重命名仍保留原来的原位淡出与小幅度缩小。 */
        submenu.style.transformOrigin = "50% 50%";
        menuSubmenuAnim = submenu.animate(
          [
            { opacity: 1, transform: "scale(1)" },
            { opacity: 0, transform: "scale(0.955)" },
          ],
          { duration: 180, easing: UI_EASE_OUT, fill: "forwards" },
        );
      }
      menuSubmenuContentAnim = null;
    } else if (albumCard && reducedMotion) {
      menuContentAnim = null;
      menuSubmenuContentAnim = null;
      menuSubmenuAnim = null;
    } else if (albumCard && !reducedMotion) {
      /* 收回是一段连续运动：不再重放展开时的逐行停顿。 */
      const collapseFrames = albumSubmenuHeightFrames(
        submenuHeight,
        [],
        anchorHeight,
      );
      const radiusFrames = albumSubmenuRadiusFrames([], albumCardRadii, {
        reverse: true,
        keepBottomRadius: menuRowsBelow(menu, anchorRow).length === 0,
      });
      menuContentAnim = null;
      menuSubmenuContentAnim = null;
      menu.style.setProperty("--menu-submenu-ms", `${closeTiming.duration}ms`);
      submenu.style.setProperty(
        "--submenu-card-top-radius",
        `${albumCardRadii.end}px`,
      );
      anchorRow?.style.setProperty(
        "--submenu-card-top-radius",
        `${albumCardRadii.end}px`,
      );
      menuSubmenuAnim = submenu.animate(collapseFrames, {
        ...closeTiming,
        fill: "forwards",
      });
      if (groupName === "numbering") {
        /* 批量编号分支叠在卡片的绝对定位层里。外层从上往下收回时，
           只缩高度会把已经裁掉的选项留下成一块空白卡片；内容面要和
           卡片高度一起退掉，菜单壳也要收回一级行总高，点外部时不再
           留下这块空白。 */
        submenu.style.opacity = "1";
        menuSubmenuContentAnim = submenu.animate(
          [{ opacity: 1 }, { opacity: 0 }],
          { ...closeTiming, fill: "forwards" },
        );
        menuContentAnim = menu.animate(
          [{ height: `${beforeHeight}px` }, { height: `${baseHeight}px` }],
          { ...closeTiming, fill: "forwards" },
        );
      }
      /* 收回只靠高度反向裁切；不提前降低整张卡片的透明度。 */
      menuCardSurfaceAnim = null;
      menuCardRadiusAnim = submenu.animate(radiusFrames, {
        ...closeTiming,
        fill: "forwards",
      });
      menuHeadRadiusAnim = anchorRow?.animate(
        albumSubmenuHeadRadiusFrames(radiusFrames),
        { ...closeTiming, fill: "forwards" },
      );
    } else {
      for (const p of menuPushedRows) {
        p.anim?.cancel();
        p.row.style.overflow = "hidden";
        p.anim = p.row.animate(
          [
            { height: "0px", opacity: 0 },
            { height: `${p.base}px`, opacity: 1 },
          ],
          { ...closeTiming, fill: "forwards" },
        );
      }
      menuContentAnim = menu.animate(
        [{ height: `${beforeHeight}px` }, { height: `${baseHeight}px` }],
        { ...closeTiming, fill: "forwards" },
      );
      menuSubmenuAnim = submenu.animate(
        [{ height: `${submenuHeight}px` }, { height: "0px" }],
        { ...closeTiming, fill: "forwards" },
      );
      /* 展开只裁切高度，没有额外位移；收回保持同样路径。 */
      menuSubmenuContentAnim = null;
    }
    const finish = () => {
      if (menuSubmenuRun !== menuSubmenuGeneration) return;
      const menuAnim = menuContentAnim;
      const submenuAnim = menuSubmenuAnim;
      const contentAnim = menuSubmenuContentAnim;
      const radiusAnim = menuHeadRadiusAnim;
      const cardRadiusAnim = menuCardRadiusAnim;
      const cardSurfaceAnim = menuCardSurfaceAnim;
      const borderAnim = menuBorderRadiusAnim;
      const paddingAnim = menuGroupPaddingAnim;
      const anchorBottomAnim = menuAnchorBottomRadiusAnim;
      const wasHovered = !!anchorRow?.matches(":hover");
      menu.style.height = "";
      menuPushedRows.forEach((p) => {
        p.anim?.cancel();
        p.row.style.overflow = "";
      });
      menuPushedRows = [];
      menuInlinePush = false;
      menuAnim?.cancel();
      submenuAnim?.cancel();
      contentAnim?.cancel();
      radiusAnim?.cancel();
      cardRadiusAnim?.cancel();
      cardSurfaceAnim?.cancel();
      borderAnim?.cancel();
      paddingAnim?.cancel();
      anchorBottomAnim?.cancel();
      menuContentAnim = null;
      menuSubmenuAnim = null;
      menuSubmenuContentAnim = null;
      menuHeadRadiusAnim = null;
      menuCardRadiusAnim = null;
      menuCardSurfaceAnim = null;
      menuBorderRadiusAnim = null;
      menuGroupPaddingAnim = null;
      menuAnchorBottomRadiusAnim = null;
      menu.classList.remove("is-submenu-collapsing");
      if (albumCard) {
        menu.style.removeProperty("--menu-submenu-ms");
        group?.classList.remove(
          "is-submenu-card",
          "is-collapsing-card",
          "has-current-choice",
        );
        group?.style.removeProperty("transform");
        mainMenuRows(menu).forEach((row) => {
          row.classList.remove("is-menu-receding", "is-hover-pinned");
          row.inert = false;
          row.removeAttribute("aria-hidden");
        });
        submenu.style.removeProperty("--submenu-card-top-radius");
        submenu.style.removeProperty("opacity");
        anchorRow?.style.removeProperty("--submenu-card-top-radius");
      }
      if (closingDetachedSubmenu) {
        menu.classList.remove("is-detached-settings-submenu-expanded");
      }
      if (closingRootSwitch) {
        menu.classList.remove("is-root-switch-expanded");
        group?.style.removeProperty("padding-bottom");
        cancelAnimationFrame(rootSwitchScrollFrame);
        rootSwitchScrollFrame = 0;
        if (menu.dataset.rootSwitchBaseScroll != null) {
          menu.scrollTop = Number(menu.dataset.rootSwitchBaseScroll) || 0;
          delete menu.dataset.rootSwitchBaseScroll;
        }
      }
      menu.style.removeProperty("--menu-submenu-collapse-ms");
      menu.style.removeProperty("--menu-submenu-collapse-ease");
      menuSubmenuCollapsing = false;
      menu.classList.remove("has-submenu-expanded");
      if (!menuOpen) return;
      /* 动画最后一帧直接重建菜单内容：把展开时留下的圆角合成层一起丢掉，
         否则某些显卡下旧的圆角会一直留在缓存里，直到鼠标再次移动。 */
      const reopenAfterCollapse =
        Boolean(groupName) && albumSubmenu === groupName;
      renderMenu(menuKind);
      if (reopenAfterCollapse) {
        animateMenuContent(menuKind);
        return;
      }
      if (wasHovered && groupName) {
        const freshRow = menu.querySelector(
          `.menu-submenu-group[data-submenu-group="${groupName}"] > .menu-row`,
        );
        if (freshRow) {
          freshRow.classList.add("is-hover-pinned");
          const clearPin = () => {
            freshRow.classList.remove("is-hover-pinned");
            document.removeEventListener("pointermove", clearPin, true);
          };
          document.addEventListener("pointermove", clearPin, true);
        }
      }
    };
    Promise.all(
      [
        menuContentAnim?.finished,
        menuSubmenuAnim?.finished,
        ...(menuSubmenuContentAnim ? [menuSubmenuContentAnim.finished] : []),
      ].filter(Boolean),
    ).then(finish, finish);
  }
}

/* ------------------- 顶栏按键的进出场 ------------------- */
/* 以前是直接切 hidden，一进选择模式这一排按键「啪」地一下整块换掉，很生硬。
   现在改成：要退场的先量好位置、钉在原地（绝对定位，脱离文档流）再淡出缩一点，
   这样进场的按键立刻落到它最终该在的位置，不会被正在退场的那几颗挤着走、
   等它们没了再跳一下。落点差不多重合的两颗（比如「选择」和「⋯」）
   看着就是一进一出的交叉淡入淡出。
   以后顶栏再加按键，只要在 render() 的 wanted 里收一下，动画自动就有。 */
const topbarBtns = [...document.querySelectorAll(".toolbar button")];
const topbarShown = new Set(); /* 现在显示着哪几颗 */
const topbarAnims = new Map(); /* 每颗按键身上正跑着的那个进退场动画 */
const topbarShifts = new Map(); /* 因为旁边按键变宽 / 出现而挪位置的动画 */

const TOP_ENTER_MS = 170; /* 进场：淡入，顺带从 0.88 倍弹回原大小 */
const TOP_EXIT_MS = 100; /* 退场：淡出缩一点。快一点，先把位置腾出来 */
const TOP_ENTER_GAP = 18; /* 一起进场的几颗依次错开，看着有先后，而不是一整块冒出来 */
const TOP_EXIT_GAP = 12;
const TOP_SHIFT_MS = 220; /* 「⋯」进出、按键变宽变窄时，旁边按键滑开 / 让位 */
/* 两组按键换班时，退场的先走、进场的等 TOP_HANDOFF_MS 再开始 ——
   两排字（比如「选择」和「取消」）宽度不一样，同时淡入淡出会糊成一团。
   错开这一小段，进场的字亮起来的时候，退场的已经淡到看不清了。
   没有人退场时（比如从「所有相簿」进相簿，只是冒出来）就不必等这一下。 */
const TOP_HANDOFF_MS = 70;

/* 退场期间钉在原地：量出它现在待的地方，改成绝对定位摆在那儿，不再占位置 */
function topbarPin(el, measuredRect = null) {
  const r = measuredRect || el.getBoundingClientRect();
  const p = el.parentElement.getBoundingClientRect();
  const cs = getComputedStyle(el);
  /* 绝对定位仍然会吃 margin。先补偿现有外边距，
     避免从文档流切到绝对定位的第一帧凭空横向跳动。 */
  const marginLeft = parseFloat(cs.marginLeft) || 0;
  const marginTop = parseFloat(cs.marginTop) || 0;
  el.style.position = "absolute";
  el.style.left = `${r.left - p.left - marginLeft}px`;
  el.style.top = `${r.top - p.top - marginTop}px`;
  el.style.width = `${r.width}px`;
  el.style.height = `${r.height}px`;
}

function topbarUnpin(el) {
  el.style.position = "";
  el.style.left = "";
  el.style.top = "";
  el.style.width = "";
  el.style.height = "";
}

/* 动画播到一半被打断：从它「现在看得见的样子」接着走，别跳回起点 */
function topbarNow(el) {
  const cs = getComputedStyle(el);
  return {
    opacity: cs.opacity,
    transform: cs.transform === "none" ? "scale(1)" : cs.transform,
  };
}

/* 用独立 translate 做横向补位，不碰按钮自身的 transform：
   这样正在淡入 / 缩放的按键，也能同时被旁边新出现的按键推着走。 */
function animateTopbarShift(el, dx) {
  if (Math.abs(dx) < 0.5) return;
  topbarShifts.get(el)?.cancel();
  const anim = el.animate([{ translate: `${dx}px 0` }, { translate: "0 0" }], {
    duration: TOP_SHIFT_MS,
    easing: "cubic-bezier(0.32, 0.72, 0.42, 1)",
    fill: "both",
  });
  topbarShifts.set(el, anim);
  const finishClose = () => {
    if (topbarShifts.get(el) !== anim) return;
    topbarShifts.delete(el);
    anim.cancel();
  };
}

function topbarIsHiddenByHoverMode(el) {
  return (
    document.documentElement.classList.contains("toolbar-hover-controls") &&
    getComputedStyle(el).opacity === "0" &&
    !el.matches(":hover, :focus-visible, .is-open")
  );
}

function syncTopbar(wanted) {
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const leaving = topbarBtns.filter(
    (el) => topbarShown.has(el) && !wanted.has(el.id),
  );
  const coming = topbarBtns.filter(
    (el) => !topbarShown.has(el) && wanted.has(el.id),
  );
  if (!leaving.length && !coming.length) return;

  /* 先把所有还在顶栏里的按键位置记下来；等「⋯」出现或让开之后，
     没进出场的按键就按这份旧位置滑到新位置。 */
  const before = new Map();
  for (const el of topbarBtns) {
    if (el.hidden || el.getBoundingClientRect().width === 0) continue;
    before.set(el, el.getBoundingClientRect().left);
  }

  /* 退场的：位置要在「进场的还没显出来」的时候量，那才是它本来的位置；
     而且要先把几颗都量完再钉 —— 边量边钉的话，前一颗一脱离文档流，
     后一颗量到的位置就被带偏了 */
  const spots = leaving.map((el) => el.getBoundingClientRect());
  leaving.forEach((el, i) => {
    const isBack = el.id === "backBtn";
    const prev = topbarAnims.get(el);
    const from = prev ? topbarNow(el) : null;
    prev?.cancel();
    topbarShifts.get(el)?.cancel();
    topbarShifts.delete(el);
    topbarShown.delete(el);
    if (topbarIsHiddenByHoverMode(el)) {
      topbarAnims.delete(el);
      topbarUnpin(el);
      if (isBack) el.style.transformOrigin = "";
      el.hidden = true;
      return;
    }
    topbarPin(el, spots[i]);
    if (isBack) el.style.transformOrigin = "left center";

    const exitStart = from || { opacity: 1, transform: "scale(1)" };
    /* 新建相簿的「＋」和进入选择模式后的「选择」只原地淡出，
       不缩小、不位移，避免看起来像被旁边新出现的按键推走。 */
    const exitEnd =
      el.id === "createBtn" || el.id === "selectBtn"
        ? { opacity: 0, transform: exitStart.transform }
        : isBack
          ? { opacity: 0, transform: "translateX(-9px) scale(0.96)" }
          : { opacity: 0, transform: "scale(0.92)" };
    const exitFrames = reducedMotion
      ? [
          { opacity: exitStart.opacity, transform: exitStart.transform },
          { opacity: 0, transform: exitStart.transform },
        ]
      : [exitStart, exitEnd];
    const anim = el.animate(
      exitFrames,
      /* 淡出用 ease-out：开头掉得快，位置早点腾干净，不给后面那排字留重影 */
      {
        duration: reducedMotion ? 60 : isBack ? 130 : TOP_EXIT_MS,
        delay: reducedMotion ? 0 : i * TOP_EXIT_GAP,
        easing: "cubic-bezier(0.32, 0.62, 0.32, 1)",
        fill: "forwards",
      },
    );
    topbarAnims.set(el, anim);
    anim.onfinish = () => {
      if (topbarAnims.get(el) !== anim)
        return; /* 没播完又被叫回来了：交给新的那次管 */
      topbarAnims.delete(el);
      anim.cancel();
      topbarUnpin(el);
      if (isBack) el.style.transformOrigin = "";
      el.hidden = true;
    };
  });

  /* 进场的：显出来，就地淡入（落点就是最终位置，不飘） */
  coming.forEach((el, i) => {
    const isBack = el.id === "backBtn";
    const prev = topbarAnims.get(el);
    const from = prev ? topbarNow(el) : null;
    prev?.cancel();
    topbarShifts.get(el)?.cancel();
    topbarShifts.delete(el);
    if (prev)
      topbarUnpin(el); /* 上一轮退到一半被叫回来：先松开，回到正常占位 */
    topbarShown.add(el);
    el.hidden = false;
    if (isBack) el.style.transformOrigin = "left center";

    /* 悬停模式下，普通按钮不该为了出场动画短暂显示一次。
       先让浏览器按当前 CSS 算目标透明度；若它本来就应隐藏，直接结束。 */
    if (topbarIsHiddenByHoverMode(el)) {
      topbarAnims.delete(el);
      if (isBack) el.style.transformOrigin = "";
      return;
    }

    const enterStart = reducedMotion
      ? { opacity: 0, transform: "scale(1)" }
      : from ||
        (isBack
          ? { opacity: 0, transform: "translateX(-9px) scale(0.96)" }
          : { opacity: 0, transform: "scale(0.88)" });
    const anim = el.animate(
      [enterStart, { opacity: 1, transform: "scale(1)" }],
      {
        duration: reducedMotion ? 80 : isBack ? 150 : TOP_ENTER_MS,
        delay: reducedMotion
          ? 0
          : (leaving.length ? TOP_HANDOFF_MS : 0) + i * TOP_ENTER_GAP,
        easing: "cubic-bezier(0.32, 0.72, 0.42, 1)",
        fill: "backwards",
      },
    );
    topbarAnims.set(el, anim);
    anim.onfinish = () => {
      if (topbarAnims.get(el) !== anim) return;
      topbarAnims.delete(el);
      if (isBack) el.style.transformOrigin = "";
    };
  });

  if (reducedMotion) return;
  const changing = new Set([...leaving, ...coming]);
  for (const el of topbarBtns) {
    if (!topbarShown.has(el) || changing.has(el)) continue;
    const oldLeft = before.get(el);
    if (oldLeft == null) continue;
    animateTopbarShift(el, oldLeft - el.getBoundingClientRect().left);
  }
}

/* 选择模式里的「⋯」只在选中东西后出现。逐张点选、滑选时顶栏不重绘，
   所以这里单独把这一颗按钮接进同一套进出场动画；一件都没选时也顺手收起菜单。 */
function syncSelectionMenuButton(isTrash) {
  const shouldShow =
    state.select &&
    !state.copyTarget &&
    !isTrash &&
    !numberingSession &&
    state.selected.size > 0;
  if (!shouldShow) closeMenu();

  const wanted = new Set([...topbarShown].map((el) => el.id));
  if (shouldShow) wanted.add("moreTopBtn");
  else wanted.delete("moreTopBtn");
  syncTopbar(wanted);

  const menuButton = $("#moreTopBtn");
  if (shouldShow) menuButton.removeAttribute("aria-hidden");
  else menuButton.setAttribute("aria-hidden", "true");
  menuButton.tabIndex = shouldShow ? 0 : -1;
}

function toolbarContext() {
  const isTrash = state.activeId === "trash";
  const isAll = state.activeId === "all";
  const isLibrary = state.activeId === "library";
  const isFavorites = state.activeId === "favorites";
  const isPhotoWall = state.activeId === "photoWall";
  const isLocations = state.activeId === "locations";
  const isAlbumMap = isAlbumMapView();
  const activeWallAlbumId =
    state.photoWallAlbumId ||
    state.masonryWallAlbumId ||
    state.filmrollWallAlbumId ||
    state.mosaicWallAlbumId;
  const album =
    isAll || isTrash || isLibrary || isFavorites || isPhotoWall || isLocations
      ? null
      : albumById(state.activeId);
  /* 在相簿里就显示「返回上一级」，标签是上一级的名字 */
  const parent = album && album.parentId ? albumById(album.parentId) : null;
  /* 相簿里要么是照片/视频，要么是子相簿，两种不会混着来：
     只要有照片或视频，浏览时右上角是「样式 / 选择」，
     进入选择模式并选中东西后才多出「⋯」，不出现「编辑」；
     只有「纯文件夹相簿」（里面一张照片都没有）才给「编辑」，用来新建 / 删除子相簿。
     「所有相簿」也用同一套编辑方式：新建一级相簿、删除一级相簿。 */
  const media = isAlbumMap
    ? false
    : isLocations
      ? state.locationSubview !== "map" && state.items.length > 0
      : isPhotoWall
        ? activeWallAlbumId
          ? state.items.length > 0
          : state.photoWallAlbums.length > 0 ||
            state.masonryWallAlbums.length > 0 ||
            state.filmrollWallAlbums.length > 0 ||
            state.mosaicWallAlbums.length > 0
        : isLibrary || isFavorites
          ? state.items.length > 0
          : isTrash
            ? state.items.length > 0 || state.trashAlbums.length > 0
            : !!album && album.count > 0;
  const hasPhotos = isTrash ? state.items.length > 0 : media;
  const canSelect = media;
  const folder = !!album && album.kind === "folder" && album.count === 0;
  const canEdit = !isAlbumMap && (folder || (isAll && state.roots.length > 0));
  const canRename = !isAlbumMap && !!album && !isUnfiledAlbum(album);
  /* 显示选项只属于相簿详情页：从「所有相簿」点进来后才出现 */
  const showAlbumOptions =
    isAlbumMap || isPhotoWall || isLocations
      ? false
      : isLibrary
        ? media
        : !!album && media;
  return {
    isTrash,
    isAll,
    isLibrary,
    isFavorites,
    isPhotoWall,
    isLocations,
    isAlbumMap,
    album,
    parent,
    media,
    hasPhotos,
    canSelect: isAlbumMap || isPhotoWall || isLocations ? false : canSelect,
    canEdit,
    canRename,
    showAlbumOptions,
  };
}

function syncToolbarForState(ctx = toolbarContext()) {
  const {
    isTrash,
    isAll,
    isLibrary,
    isFavorites,
    isPhotoWall,
    isLocations,
    isAlbumMap,
    album,
    parent,
    canSelect,
    canEdit,
    canRename,
    showAlbumOptions,
  } = ctx;
  const targetParent =
    state.copyTarget && state.copyTargetParentId != null
      ? albumById(state.copyTargetParentId)
      : null;
  const targetUp = targetParent?.parentId
    ? albumById(targetParent.parentId)
    : null;
  const wallActive =
    state.photoWall && !state.copyTarget && state.items.length > 0;
  const libraryDisplayName = interfaceDisplayName("library");
  const locationsDisplayName = interfaceDisplayName("locations");
  const photoWallDisplayName = interfaceDisplayName("photoWall");
  const allAlbumsDisplayName = interfaceDisplayName("all");
  syncLibraryTimelineModeControl();
  const backLabel = isAlbumMap
    ? isLibrary
      ? `返回${libraryDisplayName}`
      : "返回相簿"
    : wallActive
      ? "照片网格"
      : isPhotoWall &&
          (state.photoWallAlbumId ||
            state.masonryWallAlbumId ||
            state.filmrollWallAlbumId ||
            state.mosaicWallAlbumId)
        ? state.mosaicWallAlbumId
          ? "嵌合拼图"
          : state.filmrollWallAlbumId
            ? "横向胶卷"
            : state.masonryWallAlbumId
              ? "纵向画廊"
              : "错落磁贴"
        : state.copyTarget
          ? targetParent
            ? targetUp
              ? albumDisplayName(targetUp)
              : allAlbumsDisplayName
            : "照片"
          : parent
            ? parent.name
            : allAlbumsDisplayName;
  $("#backLabel").textContent = backLabel;
  $("#backBtn").setAttribute(
    "aria-label",
    isAlbumMap
      ? isLibrary
        ? `返回${libraryDisplayName}`
        : "返回相簿"
      : wallActive
        ? "退出照片墙，返回照片网格"
        : "返回上一级",
  );
  setViewTitle(
    state.copyTarget
      ? targetParent
        ? albumDisplayName(targetParent)
        : copyTargetMode === "move"
          ? "移动到相簿"
          : "加入相簿"
      : isLocations
        ? locationsDisplayName
        : isTrash
          ? "最近删除"
          : isLibrary
            ? libraryDisplayName
            : isFavorites
              ? "收藏"
              : isPhotoWall
                ? anyWallSelectionActive()
                  ? "选择相簿"
                  : state.photoWallAlbumId
                    ? state.photoWallAlbums.find(
                        (entry) => entry.id === state.photoWallAlbumId,
                      )?.displayName ||
                      albumDisplayName(albumById(state.photoWallAlbumId) || {})
                    : state.masonryWallAlbumId
                      ? state.masonryWallAlbums.find(
                          (entry) => entry.id === state.masonryWallAlbumId,
                        )?.displayName ||
                        albumDisplayName(
                          albumById(state.masonryWallAlbumId) || {},
                        )
                      : state.mosaicWallAlbumId
                        ? state.mosaicWallAlbums.find(
                            (entry) => entry.id === state.mosaicWallAlbumId,
                          )?.displayName ||
                          albumDisplayName(
                            albumById(state.mosaicWallAlbumId) || {},
                          )
                        : state.filmrollWallAlbumId
                          ? state.filmrollWallAlbums.find(
                              (entry) => entry.id === state.filmrollWallAlbumId,
                            )?.displayName ||
                            albumDisplayName(
                              albumById(state.filmrollWallAlbumId) || {},
                            )
                          : photoWallDisplayName
                : album
                  ? albumDisplayName(album)
                  : allAlbumsDisplayName,
  );
  syncTitleRenameControls(
    canRename && state.edit && !state.select && !state.copyTarget,
  );
  $("#editBtn").textContent = state.edit ? "完成" : "编辑";
  $("#createBtn").setAttribute(
    "aria-label",
    isAll ? "在根文件夹里新建一个相簿" : "在当前相簿里新建一个相簿",
  );
  /* 顶栏该出现哪几颗，交给 syncTopbar 去办 —— 它顺手管进出场动画 */
  const wanted = new Set();
  const selectingPhotoWallAlbums = isPhotoWall && anyWallSelectionActive();
  const selectedAlbumCount = state.photoWallSelectedAlbums.size;
  const selectedMasonryAlbumCount = state.masonryWallSelectedAlbums.size;
  const selectedFilmrollAlbumCount = state.filmrollWallSelectedAlbums.size;
  const selectedMosaicAlbumCount = state.mosaicWallSelectedAlbums.size;
  const photoWallConfirmBtn = document.querySelector(
    `[data-wall-album-confirm-kind="${normalizeWallLibraryKind(
      state.wallLibraryKind,
    )}"]`,
  );
  const activeSelectedCount = state.mosaicWallSelectMode
    ? selectedMosaicAlbumCount
    : state.filmrollWallSelectMode
      ? selectedFilmrollAlbumCount
      : state.masonryWallSelectMode
        ? selectedMasonryAlbumCount
        : selectedAlbumCount;
  const showPhotoWallConfirm =
    selectingPhotoWallAlbums && activeSelectedCount > 0;
  for (const button of document.querySelectorAll(
    "[data-wall-album-confirm-kind]",
  )) {
    button.hidden = true;
    button
      .closest(".photo-wall-style-choice")
      ?.classList.remove("has-inline-confirm");
  }
  if (photoWallConfirmBtn) {
    photoWallConfirmBtn.disabled =
      !activeSelectedCount || photoWallAlbumConfirmBusy;
    photoWallConfirmBtn.setAttribute(
      "aria-label",
      activeSelectedCount
        ? `播放所选的 ${activeSelectedCount} 个相簿`
        : "播放所选相簿",
    );
    photoWallConfirmBtn.hidden = !showPhotoWallConfirm;
    photoWallConfirmBtn
      .closest(".photo-wall-style-choice")
      ?.classList.toggle("has-inline-confirm", showPhotoWallConfirm);
  }
  if (isAlbumMap) {
    wanted.add("backBtn");
  } else if (isLocations && state.locationSubview !== "map") {
    wanted.add("locationBackBtn");
  } else if (state.copyTarget) {
    wanted.add("backBtn");
    wanted.add("cancelSelBtn");
  } else {
    /* 顶层项目已经有侧栏的「所有相簿」入口，不再在标题栏重复一个
       「返回所有相簿」按钮。只有真正位于子相簿时，才保留返回上一级。 */
    if (
      (album?.parentId != null ||
        (isPhotoWall &&
          (state.photoWallAlbumId ||
            state.masonryWallAlbumId ||
            state.filmrollWallAlbumId ||
            state.mosaicWallAlbumId))) &&
      !state.edit
    ) {
      wanted.add("backBtn");
    }
    if ((album || isAll) && state.edit) wanted.add("createBtn");
    if (canEdit && !state.select) wanted.add("editBtn");
    if (showAlbumOptions && !state.select) wanted.add("albumMenuBtn");
    if (canSelect && !state.select) wanted.add("selectBtn");
    /* 顶栏那颗「⋯」只属于选择模式，而且要等真正选中东西后才出现 */
    if (state.select) {
      wanted.add("selectAllBtn");
      wanted.add("cancelSelBtn");
      /* 「⋯」只在选中项目后出现；取消最后一项时要完整收回，
         让「全选 / 取消」重新贴回右侧。 */
      if (!isTrash && !numberingSession && state.selected.size > 0)
        wanted.add("moreTopBtn");
    }
  }
  /* 左下角「移动到相簿」面板打开时，左上角不再留返回入口，
     避免在挑选目标相簿的过程中误离开当前照片页。 */
  if (pickerOpen) wanted.delete("backBtn");
  const filmstripButton = $("#filmstripBtn");
  filmstripButton.setAttribute("aria-pressed", String(state.filmstrip));
  filmstripButton.classList.toggle("is-active", state.filmstrip);
  syncTopbar(wanted);
}

let titleRenameOpen = false;
let titleRenameClickGuardUntil = 0;

;





let viewTitleAnim = null;

/* 换名时从中间向两边展开，末尾带一点回弹；
   文字本身已经占好最终宽度，所以不会先出现省略号。 */
function animateViewTitleChange() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const title = $("#viewTitle");
  viewTitleAnim?.cancel();
  const anim = title.animate(
    [
      {
        clipPath: "inset(0 50% 0 50%)",
        transform: "scale(0.84)",
        opacity: 0.2,
        easing: "cubic-bezier(0.2, 0.78, 0.25, 1)",
      },
      {
        clipPath: "inset(0 0 0 0)",
        transform: "scale(1.028)",
        opacity: 1,
        offset: 0.58,
        easing: "ease-in-out",
      },
      {
        clipPath: "inset(0 0 0 0)",
        transform: "scale(0.992)",
        opacity: 1,
        offset: 0.8,
        easing: "ease-in-out",
      },
      {
        clipPath: "inset(0 0 0 0)",
        transform: "scale(1)",
        opacity: 1,
      },
    ],
    {
      duration: 460,
      easing: "linear",
    },
  );
  viewTitleAnim = anim;
  anim.onfinish = () => {
    if (viewTitleAnim === anim) viewTitleAnim = null;
  };
}

function setViewTitle(text) {
  const title = $("#viewTitle");
  const displayText = uiText(text);
  const changed = title.textContent !== displayText;
  title.textContent = displayText;
  fitTitleNameWidth(displayText);
  if (changed) animateViewTitleChange();
}

function hideTitleRenameImmediately(showPencil = true) {
  titleRenameOpen = false;
  const form = $("#titleRenameForm");
  const input = $("#titleRenameInput");
  const pencil = $("#renameAlbumBtn");
  form.hidden = true;
  input.disabled = false;
  $("#toolbarTitleGroup").classList.remove("is-editing");
  pencil.disabled = false;
  pencil.classList.remove("is-confirming");
  pencil.classList.toggle("is-shown", showPencil);
  pencil.setAttribute("aria-label", "重命名相簿");
  $("#viewTitle").setAttribute("aria-hidden", "false");
  fitTitleNameWidth($("#viewTitle").textContent);
}

function syncTitleRenameControls(canShow) {
  if (titleRenameOpen && !canShow) {
    hideTitleRenameImmediately(false);
  }
  const pencil = $("#renameAlbumBtn");
  $("#toolbarTitleGroup").classList.toggle(
    "is-editing",
    canShow && titleRenameOpen,
  );
  pencil.classList.toggle("is-shown", canShow);
  pencil.classList.toggle("is-confirming", canShow && titleRenameOpen);
  pencil.setAttribute(
    "aria-label",
    canShow && titleRenameOpen ? "确认重命名" : "重命名相簿",
  );
  $("#titleRenameForm").hidden = !(canShow && titleRenameOpen);
  $("#viewTitle").setAttribute(
    "aria-hidden",
    String(canShow && titleRenameOpen),
  );
  if (!titleRenameOpen) fitTitleNameWidth($("#viewTitle").textContent);
}

function openTitleRename() {
  const album = albumById(state.activeId);
  if (!album || isUnfiledAlbum(album) || !state.edit || titleRenameOpen) return;

  const group = $("#toolbarTitleGroup");
  const pencil = $("#renameAlbumBtn");
  const form = $("#titleRenameForm");
  const input = $("#titleRenameInput");

  titleRenameOpen = true;
  input.value = album.name;
  input.disabled = false;
  fitTitleNameWidth(album.name);
  group.classList.add("is-editing");
  form.hidden = false;
  pencil.classList.add("is-shown", "is-confirming");
  pencil.setAttribute("aria-label", "确认重命名");
  $("#viewTitle").setAttribute("aria-hidden", "true");
  requestAnimationFrame(() => {
    if (!titleRenameOpen) return;
    input.focus({ preventScroll: true });
    input.select();
  });
}

function closeTitleRename() {
  if (!titleRenameOpen) return;
  hideTitleRenameImmediately(!!albumById(state.activeId) && state.edit);
}

async function submitTitleRename() {
  if (!titleRenameOpen) return;
  const album = albumById(state.activeId);
  const input = $("#titleRenameInput");
  const pencil = $("#renameAlbumBtn");
  const value = input.value.trim();
  if (!album || !value) {
    return;
  }
  if (value === album.name) {
    closeTitleRename();
    return;
  }

  input.disabled = true;
  pencil.disabled = true;
  const ok = await renameAlbumTo(album.id, value);
  if (ok) {
    hideTitleRenameImmediately(true);
    syncTitleRenameControls(!!albumById(state.activeId) && state.edit);
    return;
  }

  input.disabled = false;
  pencil.disabled = false;
  pencil.classList.add("is-shown", "is-confirming");
}

/* 普通相簿与图库的 DOM 和本地索引数据只在版本真正变化时重建。
   切换视图时把节点整体摘下，返回后原节点直接接回，照片元素及其解码状态
   不会被 innerHTML 销毁；入场动画仍由 revealRightContent() 重新播放。 */
/* 缓存整棵内容树，等于把它那些已解码的位图一起扣在内存里，所以收不收要按
   字节算，不能按格子数：最小档一屏能有上千格，按 360 格卡会把最常见的情况
   直接拒掉，切回图库又得从头加载一遍。 */
const CONTENT_VIEW_CACHE_LIMIT = 3;
const CONTENT_VIEW_CACHE_MAX_BYTES = 64 * 1024 * 1024;
/* 几份缓存加起来的总上限，超了从最旧的那份开始丢。 */
const CONTENT_VIEW_CACHE_TOTAL_BYTES = 128 * 1024 * 1024;
const COLLECTION_DATA_CACHE_LIMIT = 4;
const contentViewCache = new Map();
const collectionDataCache = new Map();
let renderedContentView = null;

function itemViewSignature(items) {
  let hash = 2166136261;
  const add = (value) => {
    const text = String(value ?? "");
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
  };
  for (const item of items) {
    add(item.id);
    add(item.name);
    add("\u001f");
    add(item.kind);
    add(item.width);
    add(item.height);
    add(item.mtime);
    add(item.size);
    add(item.editRevision);
    add(item.favorite ? 1 : 0);
    add(item.rating || 0);
    add(item.duration);
    add(item.liveVideoId);
    add("\u001e");
  }
  return `${items.length}:${(hash >>> 0).toString(36)}`;
}

function ordinaryContentView() {
  if (
    state.copyTarget ||
    state.edit ||
    state.filmstrip ||
    state.photoWall ||
    state.albumMapOpen
  ) {
    return null;
  }
  const isLibrary = state.activeId === "library";
  const isAlbum =
    Number.isInteger(state.activeId) && state.album?.id === state.activeId;
  if (!isLibrary && !isAlbum) return null;
  const extensionFilter =
    state.extensionFilter == null
      ? "*"
      : [...state.extensionFilter].sort().join(",");
  return contentViewDescriptor(
    [
      "content-v2",
      activeRootCacheKey(),
      isLibrary ? "library" : `album:${state.activeId}`,
      state.revision,
      state.coverEpoch,
      itemViewSignature(state.items),
      state.filterKind,
      state.typeKind,
      state.deviceKind instanceof Set ? [...state.deviceKind] : state.deviceKind,
      state.locationFilter,
      extensionFilter,
      state.itemSort,
      currentPhotoStyle(),
      isOriginalRatio(),
      photoLayoutMode,
      isLibrary || isAlbum ? state.libraryTimelineMode : "",
    ],
    state.photoZoom,
  );
}

/* 网格档位单独挂在缓存键的尾巴上，不混进 parts：换档是就地改 DOM，
   不会重新 render，必须能只改写档位这一位（见 rebaseRenderedContentViewZoom）。
   早先档位埋在 parts 中间，缩放后键还停在旧档位，于是切走时那份「缩小档」
   的网格被存进了「标准档」的缓存槽，切回来直接复用，看到的还是走之前那一档。
   图库照片多、解码字节常常超过缓存上限而根本不入缓存，每次回来都重铺，
   所以只有相簿露馅 —— 两边看着像两套逻辑，其实是同一套缓存错位。 */
function contentViewDescriptor(parts, zoom) {
  const level = clampGalleryZoom(zoom);
  const baseKey = JSON.stringify(parts);
  return {
    key: `${baseKey}@z${level}`,
    baseKey,
    parts,
    zoom: level,
  };
}

/* 只重算键尾的档位。parts 里的 itemViewSignature 要遍历全部项目，
   缩放手势里重算一次就是一次看得见的卡顿，所以整份沿用。 */
function rebaseRenderedContentViewZoom(zoom) {
  const current = renderedContentView;
  if (!current?.parts) return;
  const level = clampGalleryZoom(zoom);
  if (current.zoom === level) return;
  renderedContentView = contentViewDescriptor(current.parts, level);
}

function contentThumbDecodedBytes(root) {
  let bytes = 0;
  for (const img of root?.querySelectorAll?.(".tile .crop > img") || []) {
    bytes += thumbImageBytes(img);
  }
  return bytes;
}

function trimContentCache() {
  let total = 0;
  for (const entry of contentViewCache.values()) total += entry.bytes || 0;
  for (const key of contentViewCache.keys()) {
    if (
      contentViewCache.size <= CONTENT_VIEW_CACHE_LIMIT &&
      total <= CONTENT_VIEW_CACHE_TOTAL_BYTES
    ) {
      break;
    }
    const entry = contentViewCache.get(key);
    contentViewCache.delete(key);
    /* 明确把子树丢掉：只删 Map 里那条引用，位图还得等 GC 才肯放手。 */
    entry?.fragment?.replaceChildren();
    total -= entry?.bytes || 0;
  }
}

function cacheCurrentContentView() {
  const content = $("#content");
  const descriptor = renderedContentView;
  const bytes = contentThumbDecodedBytes(content);
  if (
    hasIncompleteProgressivePhotoGrid() ||
    bytes > CONTENT_VIEW_CACHE_MAX_BYTES
  ) {
    cancelProgressivePhotoGridFill();
    content?.replaceChildren();
    renderedContentView = null;
    return;
  }
  if (!content || !descriptor?.key) {
    content?.replaceChildren();
    renderedContentView = null;
    return;
  }
  /* 特殊视图退场时可能先清空 #content，再等待异步清理。空树绝不能作为
     「正常图库」缓存保存，否则之后按同一个描述符恢复时只会得到空白页。 */
  if (content && !content.childElementCount) {
    renderedContentView = null;
    return;
  }
  const fragment = document.createDocumentFragment();
  while (content.firstChild) fragment.append(content.firstChild);
  contentViewCache.delete(descriptor.key);
  contentViewCache.set(descriptor.key, { fragment, bytes });
  trimContentCache();
  renderedContentView = null;
}

function restoreCachedContentView(descriptor) {
  const entry = descriptor?.key ? contentViewCache.get(descriptor.key) : null;
  if (!entry) return false;
  contentViewCache.delete(descriptor.key);
  $("#content").replaceChildren(entry.fragment);
  trimContentCache();
  return true;
}

function promoteCachedContentView(descriptor) {
  if (!descriptor?.key || !contentViewCache.has(descriptor.key)) return;
  const entry = contentViewCache.get(descriptor.key);
  contentViewCache.delete(descriptor.key);
  contentViewCache.set(descriptor.key, entry);
}

/* 元数据保存会提升 revision，但照片网格结构没有变化。把当前 DOM
   对应的描述符换成新的缓存键，退出选择模式时可继续复用同一批图片节点。 */
function rebaseRenderedContentViewAfterMetadataUpdate() {
  if (!renderedContentView) return false;
  const next = ordinaryContentView();
  if (!next?.key) return false;
  renderedContentView = next;
  return true;
}

function collectionDataCacheKey(kind, id = "") {
  return `${activeRootCacheKey()}:${kind}:${String(id)}@${String(lastRev)}`;
}

function cachedCollectionData(kind, id = "") {
  const key = collectionDataCacheKey(kind, id);
  const data = collectionDataCache.get(key);
  if (!data) return null;
  collectionDataCache.delete(key);
  collectionDataCache.set(key, data);
  return data;
}

function cacheCollectionData(kind, id, data) {
  const key = collectionDataCacheKey(kind, id);
  collectionDataCache.delete(key);
  collectionDataCache.set(key, data);
  while (collectionDataCache.size > COLLECTION_DATA_CACHE_LIMIT) {
    collectionDataCache.delete(collectionDataCache.keys().next().value);
  }
  return data;
}

function invalidateCollectionData(kind, id = "") {
  const prefix = `${activeRootCacheKey()}:${kind}:${String(id)}@`;
  for (const key of collectionDataCache.keys()) {
    if (key.startsWith(prefix)) collectionDataCache.delete(key);
  }
}

function render({
  keepContextMenu = false,
  chrome = true,
  holdReveal = false,
  force = false,
} = {}) {
  /* 照片墙打开期间，原页面需要作为真实背景留在 DOM 中；
     外部刷新先挂起，等墙面退场后再同步。 */
  if (photoWallDomFrozen) {
    pendingRenderAfterPhotoWall = true;
    return false;
  }
  snapshotCurrentView();
  /* 换页时先把媒体压住，等 revealRightContent() 真正建立入场动画后
     再放开。这样即使缩略图已经缓存、首帧立即可画，也不会在载入动画
     启动前先完整闪出一张照片。 */
  if (holdReveal) holdContentReveal();
  cancelAlbumWheelScroll();
  cancelAlbumGridDragScroll();
  cancelAlbumCardReveal();
  /* 收藏已经清空时，收回收藏相簿等同于用户点击「图库」。 */
  if (state.activeId === "favorites" && state.favoriteCount === 0) {
    navigateFromEmptyFavorites();
    return;
  }
  if (contextMenuOpen && !keepContextMenu) closeItemContextMenu(true);
  cancelGalleryZoomMotion();
  syncBackToTop();
  /* 「未归档」没有项目或设置关闭时自动消失；
     如果正停在这个虚拟相簿里，回到所有相簿，不留下空页面。 */
  if (
    state.activeId !== "all" &&
    state.activeId !== "trash" &&
    state.activeId !== "hidden"
  ) {
    const active = albumById(state.activeId);
    if (isUnfiledAlbum(active) && (!showUnfiledCard || active.count === 0)) {
      fallbackToAllAlbums();
    }
  }
  if (chrome) {
    renderSidebar();
    /* 「添加到相簿」和左下角「移动项目」都让整条侧栏退成模糊背景，
       不能切换相簿，也不能被 Tab 或读屏选中。 */
    syncSidebarModalBlur();
  }
  const ctx = toolbarContext();
  const {
    isTrash,
    isLibrary,
    isFavorites,
    isAll,
    isPhotoWall,
    isLocations,
    isAlbumMap,
    album,
  } = ctx;
  document.documentElement.classList.toggle(
    "no-root-directory",
    state.roots.length === 0,
  );
  document.documentElement.classList.toggle(
    "toolbar-selecting",
    state.select && !state.copyTarget,
  );
  document.documentElement.classList.toggle(
    "toolbar-editing",
    state.edit && !state.copyTarget && !state.select && (!!album || isAll),
  );
  document.documentElement.classList.toggle(
    "toolbar-photo-wall-selecting",
    anyWallSelectionActive() &&
      isPhotoWall &&
      !state.photoWallAlbumId &&
      !state.masonryWallAlbumId &&
      !state.filmrollWallAlbumId &&
      !state.mosaicWallAlbumId,
  );
  document.documentElement.classList.toggle(
    "locations-map-titlebar-hidden",
    (isLocations && state.locationSubview === "map") || isAlbumMap,
  );
  if (
    !document.documentElement.classList.contains(
      "locations-map-titlebar-hidden",
    )
  ) {
    stopMapRailMaterialSync();
  }
  document.documentElement.classList.toggle(
    "photo-wall-library-titlebar-hidden",
    isPhotoWall &&
      !state.photoWall &&
      !state.photoWallAlbumId &&
      !state.masonryWallAlbumId &&
      !state.filmrollWallAlbumId &&
      !state.mosaicWallAlbumId,
  );
  document.body.classList.toggle("photo-wall-library-active", isPhotoWall);
  syncSidebarRailButtonState();
  if (chrome) syncToolbarForState(ctx);

  const photoWallVisible =
    state.photoWall &&
    !state.copyTarget &&
    !isTrash &&
    Boolean(state.photoWallPlayback);
  const albumMapVisible = isAlbumMap;
  const locationsMapVisible = isLocations && state.locationSubview === "map";
  setContextMapPrewarmSuspended(
    albumMapVisible || locationsMapVisible || state.select,
  );
  const filmstripVisible =
    state.filmstrip &&
    !state.copyTarget &&
    !state.select &&
    !photoWallVisible &&
    !locationsMapVisible &&
    !albumMapVisible &&
    state.items.length > 0;
  /* 视图模式必须在内容进入 DOM 前落到外壳上。胶片预览依赖 body 级
     样式把工具栏变成不占高度的透明浮层；若等到 syncFilmstripView
     之后才加类，任何同步刷新异常都会留下一条实色顶栏。 */
  $("#content").classList.toggle("filmstrip-view-mode", filmstripVisible);
  document.body.classList.toggle("filmstrip-view-mode", filmstripVisible);
  const nextContentView =
    albumMapVisible || locationsMapVisible ? null : ordinaryContentView();
  const content = $("#content");
  let reusedContentView = Boolean(
    !force &&
    nextContentView &&
    content.childElementCount &&
    renderedContentView?.key === nextContentView.key,
  );
  let nextProgressiveGridBatch = null;
  if (!reusedContentView) {
    resetGalleryImageWindow();
    promoteCachedContentView(nextContentView);
    cacheCurrentContentView();
    reusedContentView = restoreCachedContentView(nextContentView);
    if (!reusedContentView) {
      let html = "";
      const progressiveBuild = {
        seq: ++progressivePhotoGridSeq,
        grids: [],
        gridIndex: 0,
        initialRemaining: PROGRESSIVE_PHOTO_GRID_INITIAL_ITEMS,
      };
      progressivePhotoGridBuilder = progressiveBuild;
      try {
        if (!albumMapVisible) {
          if (state.copyTarget) html = renderCopyTargetAlbums();
          else if (filmstripVisible) html = renderFilmstripView();
          else if (photoWallVisible) html = renderPhotoWallView();
          else if (isTrash) html = renderTrashView();
          else if (isPhotoWall) {
            html =
              state.photoWallAlbumId ||
              state.masonryWallAlbumId ||
              state.filmrollWallAlbumId ||
              state.mosaicWallAlbumId
                ? renderPhotoWallAlbumView()
                : renderPhotoWallLibraryView();
          } else if (isLocations) {
            html = locationsMapVisible ? "" : renderLocationItemsView();
          } else if (isLibrary) html = renderLibraryView();
          else if (isFavorites) html = renderFavoritesView();
          else html = album ? renderAlbumView(album) : renderAlbumCards();
        }
      } finally {
        progressivePhotoGridBuilder = null;
      }
      content.innerHTML = html;
      nextProgressiveGridBatch = progressiveBuild.grids.length
        ? progressiveBuild
        : null;
    }
  }
  hydrateCurveLoaders();
  if (nextProgressiveGridBatch) {
    progressivePhotoGridBatch = nextProgressiveGridBatch;
  }
  renderedContentView = nextContentView;
  // 地图退出时先恢复可测量的视口。隐藏时网格宽度为 0，虚拟网格不会生成照片。
  const returningFromMap = content.hidden && !locationsMapVisible && !albumMapVisible;
  if (returningFromMap) content.hidden = false;
  if (!reusedContentView || returningFromMap) {
    if (filmstripVisible) syncFilmstripView();
    else applyPhotoGridLayouts();
  }
  $("#content").classList.toggle(
    "library-timeline-mode",
    (isLibrary || Boolean(album)) && state.libraryTimelineMode !== "all",
  );
  syncLibraryTimelineScrubber({ rebuildTicks: true });
  $("#content").classList.toggle(
    "location-grid-view",
    isLocations && !locationsMapVisible,
  );
  if (locationsMapVisible) showLocationsMapView();
  else hideLocationsMapView();
  if (albumMapVisible) showAlbumMapView();
  else hideAlbumMapView();
  $("#content").hidden = locationsMapVisible || albumMapVisible;
  document.body.classList.toggle("album-map-view-mode", albumMapVisible);
  document.body.classList.toggle(
    "location-assign-mode",
    albumMapVisible && state.albumMapAssignMode,
  );
  $("#content").classList.toggle("photo-wall-mode", photoWallVisible);
  document.body.classList.toggle("photo-wall-mode", photoWallVisible);
  if (photoWallVisible) mountPhotoWallApp();
  else unmountPhotoWallApp();
  if (!reusedContentView && canZoomGallery() && !photoWallVisible) {
    setGalleryImageQuality(photoLayoutGrids(), state.photoZoom);
  }
  if (!reusedContentView || returningFromMap) {
    observeGalleryImageTiles(photoLayoutGrids());
  }
  if (!reusedContentView) {
    scheduleProgressivePhotoGridFill();
  }
  $("#content").classList.remove("edit-leaving");
  $("#content").classList.toggle(
    "edit-mode",
    state.edit && !state.copyTarget && (!!album || isAll),
  );
  $("#content").classList.toggle(
    "select-mode",
    state.select && !state.copyTarget,
  );
  $("#content").classList.toggle(
    "numbering-mode",
    state.select && !state.copyTarget && Boolean(numberingSession),
  );
  syncGridSelectionClasses();
  $("#content").classList.toggle(
    "photo-wall-album-select-mode",
    anyWallSelectionActive() &&
      isPhotoWall &&
      !state.photoWallAlbumId &&
      !state.masonryWallAlbumId &&
      !state.filmrollWallAlbumId &&
      !state.mosaicWallAlbumId,
  );
  $("#content").classList.toggle(
    "masonry-wall-album-select-mode",
    masonryWallAlbumSelectionActive(),
  );
  $("#content").classList.toggle(
    "filmroll-wall-album-select-mode",
    filmrollWallAlbumSelectionActive(),
  );
  $("#content").classList.toggle(
    "mosaic-wall-album-select-mode",
    mosaicWallAlbumSelectionActive(),
  );
  $("#content").classList.toggle(
    "wall-select-tile",
    Boolean(state.photoWallSelectMode),
  );
  $("#content").classList.toggle(
    "wall-select-masonry",
    Boolean(state.masonryWallSelectMode),
  );
  $("#content").classList.toggle(
    "wall-select-filmroll",
    Boolean(state.filmrollWallSelectMode),
  );
  $("#content").classList.toggle(
    "wall-select-mosaic",
    Boolean(state.mosaicWallSelectMode),
  );
  syncSelectionBar();
  syncSelbar();
  if (!state.select) {
    closeMenu();
    hidePickerNow({ syncChrome: chrome });
  }
  renderStatus();
  applySettledAlbumHover();
  if (!reusedContentView) syncAlbumGridSpacing();
  $("#content").classList.toggle(
    "is-content-crossfade-active",
    Boolean(contentCrossfadeMotion?.snapshot?.isConnected),
  );
  scheduleVisibleContextMapPreviews();
  /* 视图落定了（导入完成 / 切图库 / 切相簿都会走到这里）：
     从当前可见区开始，往下按顺序把缩略图补起来。 */
  armThumbPrefetch();
  queueThumbLowResWarm();
  ensureLibraryAtlasWarm();
  if (
    state.roots.length &&
    !photoWallVisible &&
    !locationsMapVisible &&
    !albumMapVisible &&
    !ordinarySurfaceRecoveryRendering &&
    !content.childElementCount
  ) {
    scheduleOrdinarySurfaceRecovery();
  }
  return true;
}

/* 所有覆盖式功能最终都必须把普通图库 / 相簿交还给用户。这里集中做最后一次
   可见性校验，只有内容树为空或残留特殊视图外壳时才重建，正常返回不增加一次
   大图库重绘。 */
function presentationOverlayOwnsPrimarySurface() {
  const viewer = $("#viewer");
  const slideshow = $("#albumSlideshow");
  return Boolean(
    state.photoWall ||
    photoWallFrame ||
    state.albumMapOpen ||
    (state.activeId === "locations" && state.locationSubview === "map") ||
    (viewer && !viewer.hidden) ||
    (slideshow && !slideshow.hidden),
  );
}

function ordinarySurfaceNeedsRecovery() {
  const content = $("#content");
  if (!content) return false;
  const body = document.body;
  return Boolean(
    content.hidden ||
    !content.childElementCount ||
    content.classList.contains("photo-wall-mode") ||
    body.classList.contains("photo-wall-active") ||
    body.classList.contains("photo-wall-mode") ||
    body.classList.contains("album-map-view-mode") ||
    (body.classList.contains("location-assign-mode") && !state.albumMapOpen) ||
    (body.classList.contains("filmstrip-view-mode") && !state.filmstrip) ||
    body.classList.contains("slideshow-open") ||
    body.classList.contains("viewer-open"),
  );
}

function restoreOrdinarySurfaceAfterOverlay({ force = false } = {}) {
  if (presentationOverlayOwnsPrimarySurface()) return false;
  const content = $("#content");
  if (!content || (!force && !ordinarySurfaceNeedsRecovery())) return false;
  releaseStalePhotoWallFreezeForPrimarySurface();
  ordinarySurfaceRecoveryRendering = true;
  try {
    content.hidden = false;
    content.classList.remove("photo-wall-mode");
    if (!state.filmstrip) content.classList.remove("filmstrip-view-mode");
    document.body.classList.remove(
      "photo-wall-mode",
      "photo-wall-active",
      "photo-wall-exiting",
      "album-map-view-mode",
      "location-assign-mode",
      "slideshow-open",
      "viewer-open",
      "viewer-returning",
    );
    const rendered = render({ force: true });
    if (!rendered || !content.childElementCount) return false;
    revealRightContent({ animateEntrance: false });
    return true;
  } finally {
    ordinarySurfaceRecoveryRendering = false;
  }
}

function scheduleOrdinarySurfaceRecovery({ force = false, delay = 0 } = {}) {
  ordinarySurfaceRecoveryForce ||= force;
  if (ordinarySurfaceRecoveryTimer) return;
  const retry = () => {
    ordinarySurfaceRecoveryAttempts += 1;
    if (ordinarySurfaceRecoveryAttempts < 24) {
      ordinarySurfaceRecoveryTimer = window.setTimeout(check, 100);
      return true;
    }
    ordinarySurfaceRecoveryAttempts = 0;
    ordinarySurfaceRecoveryForce = false;
    return false;
  };
  const check = () => {
    ordinarySurfaceRecoveryTimer = 0;
    if (presentationOverlayOwnsPrimarySurface()) {
      retry();
      return;
    }
    const forceRender = ordinarySurfaceRecoveryForce;
    ordinarySurfaceRecoveryForce = false;
    if (!forceRender && !ordinarySurfaceNeedsRecovery()) {
      ordinarySurfaceRecoveryAttempts = 0;
      return;
    }
    if (
      !restoreOrdinarySurfaceAfterOverlay({ force: forceRender }) &&
      ordinarySurfaceNeedsRecovery()
    ) {
      ordinarySurfaceRecoveryForce = forceRender;
      retry();
      return;
    }
    ordinarySurfaceRecoveryAttempts = 0;
  };
  ordinarySurfaceRecoveryTimer = window.setTimeout(check, Math.max(0, delay));
}

function syncSelectionBar() {
  const bar = $("#selbar");
  const visible = state.select && !state.copyTarget &&
    (state.selected.size > 0 || state.activeId === "trash" || Boolean(numberingSession));
  bar.inert = !visible;
  bar.setAttribute("aria-hidden", String(!visible));
  if (!visible) {
    bar.classList.add("is-collapsed");
    return;
  }
  if (!bar.classList.contains("is-collapsed")) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    bar.classList.remove("is-collapsed");
    return;
  }
  /* 先让折叠态产生一次布局，再在下一帧展开，height 过渡才会真正播放。 */
  bar.getBoundingClientRect();
  requestAnimationFrame(() => {
    if (!bar.inert) bar.classList.remove("is-collapsed");
  });
}

/* ------------------------------ 交互 ------------------------------ */

