/* ===========================================================
   照片 —— 前端逻辑
   数据来自本地服务 /api/*：选一个根文件夹 → 里面的子文件夹变成相簿 →
   点相簿，右侧铺出这个文件夹里的照片和视频。
   =========================================================== */

const $ = (sel) => document.querySelector(sel);
const uiLanguageIsEnglish = () =>
  window.FotoraLanguage?.getLanguage?.() === "en";
const uiText = (value) =>
  window.FotoraLanguage?.translateValue?.(String(value)) ?? String(value);
const nativeUiAlert = window.alert.bind(window);
window.alert = (message) => nativeUiAlert(readableError(message));
const EN_MONTH_YEAR_FORMAT = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
});
const EN_LONG_DATE_FORMAT = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
});
const EN_DATE_TIME_FORMAT = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const ZH_COUNT_FORMAT = new Intl.NumberFormat("zh-CN");
const EN_COUNT_FORMAT = new Intl.NumberFormat("en-US");

function formatCount(value) {
  const count = Number(value);
  if (!Number.isFinite(count)) return "0";
  return (uiLanguageIsEnglish() ? EN_COUNT_FORMAT : ZH_COUNT_FORMAT).format(
    Math.max(0, Math.trunc(count)),
  );
}

const cssMotionToken = (name, fallback) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() ||
  fallback;
const UI_EASE_OUT = cssMotionToken(
  "--ease-out",
  "cubic-bezier(0.23, 1, 0.32, 1)",
);
const collator = new Intl.Collator("zh-Hans-CN", {
  numeric: true,
  sensitivity: "base",
});
const DEFAULT_ITEM_SORT = "newest";
const ITEM_SORT_KEY = "photo-item-sort";
const ITEM_SORT_IDS = Object.freeze([
  "newest",
  "oldest",
  "nameAsc",
  "nameDesc",
  "custom",
]);
function normalizeItemSort(value) {
  return ITEM_SORT_IDS.includes(value) ? value : DEFAULT_ITEM_SORT;
}
function readItemSort() {
  try {
    return normalizeItemSort(localStorage.getItem(ITEM_SORT_KEY));
  } catch {
    return DEFAULT_ITEM_SORT;
  }
}
function persistItemSort(kind) {
  try {
    localStorage.setItem(ITEM_SORT_KEY, normalizeItemSort(kind));
  } catch {}
}
const NUMBERING_FORMATS = Object.freeze([
  Object.freeze({ id: "sequence", label: "自定义序号", example: "旅行_0001 → 旅行_0002" }),
  Object.freeze({
    id: "img5",
    label: "IMG / V 五位序号",
    example: "IMG_74023 / V_74024",
  }),
  Object.freeze({
    id: "custom5",
    label: "下划五位序号",
    example: "XX_74023 → XX_74024",
  }),
  Object.freeze({
    id: "custom4",
    label: "空格四位序号",
    example: "XX 0001 → XX 0002",
  }),
  Object.freeze({
    id: "adaptive",
    label: "空格动态序号",
    example: "XX 01 → XX 02",
  }),
]);
const isNumberingCandidate = (item) =>
  item?.kind === "photo" || item?.kind === "video";
const NUMBERING_TIME_SCOPES = Object.freeze([
  Object.freeze({ id: "clock", label: "按小时分组", example: "12:00–12:59" }),
  Object.freeze({
    id: "minute",
    label: "按分钟分组",
    example: "12:34:00–12:34:59",
  }),
  Object.freeze({ id: "second", label: "按秒钟分组", example: "12:34:56" }),
]);
const MASONRY_WALL_RATIOS = Object.freeze([
  Object.freeze({
    key: "9:16",
    width: 9,
    height: 16,
    span: 2,
    anchor: "bottom",
  }),
  Object.freeze({ key: "2:3", width: 2, height: 3, span: 2, anchor: "center" }),
  Object.freeze({ key: "3:4", width: 3, height: 4, span: 3, anchor: "center" }),
  Object.freeze({ key: "1:1", width: 1, height: 1, span: 3, anchor: "center" }),
  Object.freeze({ key: "4:3", width: 4, height: 3, span: 3, anchor: "center" }),
  Object.freeze({ key: "3:2", width: 3, height: 2, span: 3, anchor: "center" }),
  Object.freeze({
    key: "16:9",
    width: 16,
    height: 9,
    span: 3,
    anchor: "center",
  }),
]);
const MASONRY_WALL_RATIO_BY_KEY = new Map(
  MASONRY_WALL_RATIOS.map((ratio) => [ratio.key, ratio]),
);
const FILMROLL_WALL_RATIOS = MASONRY_WALL_RATIOS;
const FILMROLL_WALL_RATIO_BY_KEY = MASONRY_WALL_RATIO_BY_KEY;
const MOSAIC_WALL_RATIOS = Object.freeze([
  Object.freeze({ key: "9:16", width: 9, height: 16, anchor: "bottom" }),
  Object.freeze({ key: "3:5", width: 3, height: 5, anchor: "center" }),
  Object.freeze({ key: "2:3", width: 2, height: 3, anchor: "center" }),
  Object.freeze({ key: "5:7", width: 5, height: 7, anchor: "center" }),
  Object.freeze({ key: "3:4", width: 3, height: 4, anchor: "center" }),
  Object.freeze({ key: "4:5", width: 4, height: 5, anchor: "center" }),
  Object.freeze({ key: "1:1", width: 1, height: 1, anchor: "center" }),
  Object.freeze({ key: "5:4", width: 5, height: 4, anchor: "center" }),
  Object.freeze({ key: "4:3", width: 4, height: 3, anchor: "center" }),
  Object.freeze({ key: "7:5", width: 7, height: 5, anchor: "center" }),
  Object.freeze({ key: "3:2", width: 3, height: 2, anchor: "center" }),
  Object.freeze({ key: "5:3", width: 5, height: 3, anchor: "center" }),
  Object.freeze({ key: "16:9", width: 16, height: 9, anchor: "center" }),
]);
const MOSAIC_WALL_RATIO_BY_KEY = new Map(
  MOSAIC_WALL_RATIOS.map((ratio) => [ratio.key, ratio]),
);

const state = {
  roots: [],
  activeRootId: null,
  revision: 0,
  albums: [],
  items: [],
  trashAlbums: [],
  folderPrompts: [],
  favoriteCount: 0 /* 有收藏项目时，侧栏才显示「收藏」 */,
  album: null,
  activeId: "library" /* 启动时会切换到设置里选择的“默认打开”视图 */,
  expanded: new Set() /* 展开了哪些子相簿 */,
  libraryPickerOpen: false /* 「图库」下面的根目录列表是否展开 */,
  allAlbumsOpen: true /* 「所有相簿」底下的一级 / 二级相簿是否展开 */,
  edit: false /* 编辑模式：卡片上出现红色减号 */,
  copyTarget: false /* 从「添加到相簿」进入的目标相簿选择视图 */,
  copyTargetParentId: null /* 目标选择里当前打开的是哪一级相簿 */,
  photoStyleOverrides:
    new Map() /* 每个图库 / 相簿在当前运行期间临时覆盖的布局 */,
  photoZoom: 4 /* 相簿 / 图库的六档大小；每次打开软件都从标准档开始 */,
  zoomAnchorId: null /* 换档时保持居中的项目；没点过项目就用第一项 */,
  libraryTimelineMode: "all" /* 图库日期分组；每次启动都回到「所有照片」 */,
  filterKind: "all" /* 相簿详情页的筛选：all / photo / video */,
  typeKind:
    "all" /* 相簿详情页的项目类型：all / heic / jpg / png / raw / live / other */,
  deviceKind: "all" /* 全部或品牌、型号键的集合 */,
  locationFilter:
    "all" /* 位置筛选：all / located / unlocated / modified / unmodified */,
  extensionFilter: null /* 文件扩展名多选过滤；null = 当前可用类型全选 */,
  itemSort: readItemSort() /* 项目排序：切换视图和重启应用后继续保留 */,
  albumItems: [] /* 当前相簿未筛选的全部项目 */,
  albumItemsRaw: [] /* 服务端返回的原始顺序 */,
  select: false /* 选择模式 */,
  selected: new Set() /* 选中了哪几张（按在当前列表里的序号） */,
  selectedTrashAlbums:
    new Set() /* 最近删除里选中了哪几个相簿（按 trashed_albums.id） */,
  cursor: -1 /* 当前项目位置（-1 = 还没落过） */,
  hoverPinId: null /* 退出查看器后暂时保留悬停阴影的那张照片 */,
  coverEpoch: 0 /* 索引变化时换一个数，用来让封面 URL 换新 */,
  photoWall: false /* 当前相册 / 图库是否使用沉浸式照片墙视图 */,
  photoWallAlbums: [] /* 照片墙资料库中的叶子相簿 */,
  photoWallAlbumId: null /* 照片墙资料库当前打开的相簿 */,
  wallLibraryKind: "tile" /* 照片墙资料库当前展开的风格 */,
  masonryWallAlbums: [] /* 纵向画廊模式的独立叶子相簿视图 */,
  masonryWallAlbumId: null,
  filmrollWallAlbums: [] /* 横向胶卷模式的独立叶子相簿视图 */,
  filmrollWallAlbumId: null,
  photoWallPlayback: null /* 当前沉浸照片墙的启动模式与层级 */,
  photoWallSelectedAlbums: new Set() /* 部分播放里选中的相簿 ID */,
  photoWallSelectMode: null /* null / albums-some / photos-some */,
  masonryWallSelectedAlbums: new Set(),
  masonryWallSelectMode: null,
  filmrollWallSelectedAlbums: new Set(),
  filmrollWallSelectMode: null,
  mosaicWallAlbums: [],
  mosaicWallAlbumId: null,
  mosaicWallSelectedAlbums: new Set(),
  mosaicWallSelectMode: null,
  filmstrip: false /* 当前是否使用大图 + 缩略图胶片栏视图 */,
  ratingMode: false /* 查看器中是否显示五颗星的“分类评级”控件 */,
  filmstripZoom: 1,
  filmstripPanX: 0,
  filmstripPanY: 0,
  filmstripRotation: 0,
  locationItemsRaw: [] /* 图库中含和不含 GPS 的照片、视频快照 */,
  locationItemsRevision: null /* 快照对应的服务端索引版本 */,
  locationSubview: "map" /* map / group */,
  albumMapOpen: false /* 当前相簿临时切换为地图视图 */,
  albumMapAssignMode: false /* 多选照片时逐张分配位置 */,
  albumMapItems: [] /* 相簿地图照片；分配模式下包含未定位照片 */,
  albumMapFitToken: 0 /* 每次进入相簿地图都要求重新按分布取景 */,
  albumMapReturnScroll: 0 /* 返回相簿时恢复的滚动位置 */,
  albumMapReturnFilmstrip: null /* 返回相簿时恢复进入地图前的胶片视图 */,
  busy: "" /* 正在忙什么，显示在顶部状态条 */,
  rootImport: null /* 正在进行的图库导入；底栏据此显示取消按钮 */,
  exportTask: null /* 正在进行的项目导出；底栏据此显示进度与取消按钮 */,
};

let numberingSession = null;
let albumNumberingBranch = null;

const WALLPAPER_CRUISE_SECONDS_KEY = "photo-wall-wallpaper-cruise-seconds";
const WALLPAPER_CRUISE_CHOICE_KEY = "photo-wall-wallpaper-cruise-choice";
const WALLPAPER_CRUISE_INTERVAL_MINUTES_KEY =
  "photo-wall-wallpaper-cruise-interval-minutes";
const WALLPAPER_CRUISE_LEGACY_CUSTOM_MINUTES_KEY =
  "photo-wall-wallpaper-cruise-custom-minutes";
const WALLPAPER_CRUISE_LEGACY_CUSTOM_SECONDS_KEY =
  "photo-wall-wallpaper-cruise-custom-seconds";
const WALLPAPER_CRUISE_INTERVAL_MIN_MINUTES = 1;
const WALLPAPER_CRUISE_INTERVAL_MAX_MINUTES = 9;
const WALLPAPER_CRUISE_DEFAULT_INTERVAL_MINUTES = 1;
const WALLPAPER_CRUISE_SPEED_KEY = "photo-wall-wallpaper-cruise-speed";
const WALLPAPER_CRUISE_SPEEDS = Object.freeze([
  { id: "fast", label: "快", multiplier: 1.5, hint: "以较快速度巡航。" },
  { id: "medium", label: "中", multiplier: 1, hint: "以适中速度巡航。" },
  { id: "slow", label: "慢", multiplier: 0.65, hint: "以较慢速度巡航。" },
]);
const MASONRY_WALL_CRUISE_DIRECTION_KEY = "photo-wall-masonry-cruise-direction";
const MASONRY_WALL_CRUISE_DIRECTIONS = Object.freeze([
  { id: "up", label: "⬆️", directionLabel: "向上" },
  { id: "down", label: "⬇️", directionLabel: "向下" },
]);
const WALLPAPER_CRUISE_OPTIONS = Object.freeze([
  { id: "timed", label: "自动换向", timed: true },
  { id: "up", label: "⬆️", direction: "up", directionLabel: "向上" },
  { id: "down", label: "⬇️", direction: "down", directionLabel: "向下" },
  { id: "left", label: "⬅️", direction: "left", directionLabel: "向左" },
  { id: "right", label: "➡️", direction: "right", directionLabel: "向右" },
  {
    id: "up-right",
    label: "↗️",
    direction: "up-right",
    directionLabel: "向右上",
  },
  {
    id: "down-right",
    label: "↘️",
    direction: "down-right",
    directionLabel: "向右下",
  },
  {
    id: "up-left",
    label: "↖️",
    direction: "up-left",
    directionLabel: "向左上",
  },
  {
    id: "down-left",
    label: "↙️",
    direction: "down-left",
    directionLabel: "向左下",
  },
]);
const LEGACY_CRUISE_CHOICE_INDEX = Object.freeze({
  "10s": 0,
  "20s": 0,
  "30s": 0,
  "60s": 0,
  custom: 0,
});
const wallpaperCruiseChoiceIndexForId = (id) => {
  const current = WALLPAPER_CRUISE_OPTIONS.findIndex(
    (option) => option.id === id,
  );
  if (current >= 0) return current;
  return LEGACY_CRUISE_CHOICE_INDEX[id] ?? -1;
};
const DEFAULT_ORIGINAL_RATIO_KEY = "photo-default-original-ratio";
const PREVIEW_BLUR_ENABLED_KEY = "preview-blur-enabled";
const TRASH_HOVER_ONLY_KEY = "sidebar-trash-hover-only";
const SHOW_SETTINGS_CONTROL_KEY = "sidebar-show-settings-control";
const SHOW_LIBRARY_CHEVRON_KEY = "sidebar-show-library-chevron";
const LIBRARY_TITLE_KEY = "sidebar-library-title";
const LIBRARY_TITLE_MIGRATION_KEY = "sidebar-library-title-v2";
const DEFAULT_LIBRARY_TITLE = "Fotora";
const LIBRARY_TITLE_MAX_LENGTH = 60;
const PERSISTENT_SETTINGS_VERSION = 2;
const INTERFACE_NAMES_KEY = "interface-display-names";
const INTERFACE_NAME_MAX_LENGTH = 60;
const DEFAULT_INTERFACE_NAMES = Object.freeze({
  library: "图库",
  locations: "地点",
  photoWall: "照片墙",
  unfiled: "未归档",
  all: "所有相簿",
});
const INTERFACE_NAME_FIELDS = Object.freeze([
  Object.freeze({ id: "libraryTitle", defaultName: DEFAULT_LIBRARY_TITLE }),
  Object.freeze({
    id: "library",
    defaultName: DEFAULT_INTERFACE_NAMES.library,
  }),
  Object.freeze({
    id: "photoWall",
    defaultName: DEFAULT_INTERFACE_NAMES.photoWall,
  }),
  Object.freeze({ id: "all", defaultName: DEFAULT_INTERFACE_NAMES.all }),
  Object.freeze({
    id: "unfiled",
    defaultName: DEFAULT_INTERFACE_NAMES.unfiled,
  }),
]);
window.FotoraSettingsMeta = Object.freeze({
  wallpaperCruiseOptions: WALLPAPER_CRUISE_OPTIONS,
  wallpaperCruiseIntervalMinMinutes: WALLPAPER_CRUISE_INTERVAL_MIN_MINUTES,
  wallpaperCruiseIntervalMaxMinutes: WALLPAPER_CRUISE_INTERVAL_MAX_MINUTES,
  interfaceNameFields: INTERFACE_NAME_FIELDS,
  interfaceNameMaxLength: INTERFACE_NAME_MAX_LENGTH,
  libraryTitleMaxLength: LIBRARY_TITLE_MAX_LENGTH,
});
const PHOTO_WALL_GLASS_BORDER_KEY = "photo-wall-show-glass-border";
const SHOW_PHOTO_WALL_CONTROLS_KEY = "photo-wall-show-function-controls";
const PHOTO_WALL_LIBRARY_KIND_KEY = "photo-wall-library-kind";
const PHOTO_WALL_DEFAULT_KIND_KEY = "photo-wall-default-kind";
const DEFAULT_OPEN_VIEW_KEY = "default-open-view";
const SHOW_SLIDESHOW_CONTROLS_KEY = "slideshow-show-function-controls";
const SHOW_GLASS_BORDER_KEY = "show-glass-border";
const TRANSPARENT_TITLEBAR_KEY = "transparent-titlebar";
const BLUR_TITLEBAR_KEY = "blur-titlebar";
const WINDOW_CONTROLS_STYLE_KEY = "window-controls-style";
const CLOSE_WINDOW_BEHAVIOR_KEY = "close-window-behavior";
const HOVER_TOOLBAR_CONTROLS_KEY = "toolbar-hover-controls";
const VIEWER_FILMSTRIP_ENABLED_KEY = "viewer-filmstrip-enabled";
const MAP_NETWORK_ENABLED_KEY = "map-network-enabled";
const MAP_TILE_PROVIDER_KEY = "map-tile-provider";
const SHOW_LOCATION_SATELLITE_KEY = "show-location-satellite";
const SHOW_LOCATION_MAP_BUTTONS_KEY = "show-location-map-buttons";
const SHOW_LOCATION_MAP_FILMSTRIP_KEY = "show-location-map-filmstrip";
const LOCATION_FLIGHT_SPEED_KEY = "location-flight-speed";
const SHOW_UNFILED_CARD_KEY = "sidebar-show-unfiled-card";
const HIDE_ALL_ALBUMS_CARD_KEY = "sidebar-hide-all-albums-card";
const SHOW_TIMELINE_SCRUBBER_KEY = "show-timeline-scrubber";
const SHOW_LIBRARY_TIMELINE_KEY = "show-library-timeline";
const HIDE_LIBRARY_TIME_BUTTONS_KEY = "hide-library-time-buttons";
const HIDE_BACK_TO_TOP_KEY = "hide-back-to-top";
const HIDE_ALBUM_PHOTO_WALL_KEY = "sidebar-hide-album-photo-wall";
const SIDEBAR_COLLAPSE_MODE_KEY = "sidebar-collapse-mode";
const HOVER_EXPAND_SIDEBAR_KEY = "sidebar-hover-expand";
const SIDEBAR_RAIL_COLLAPSED_KEY = "sidebar-rail-collapsed";
const PHOTO_LAYOUT_KEY = "photo-layout-mode";
const FILMSTRIP_POSITION_KEY = "filmstrip-position";
const COLOR_MODE_KEY = "color-mode";
const COLOR_THEME_KEY = "color-theme";
const FONT_THEME_KEY = "font-theme";
const THUMBNAIL_CORNER_STYLE_KEY = "thumbnail-corner-style";
const VIEWER_WHEEL_MODE_KEY = "viewer-wheel-mode";
const VIEWER_PREVIEW_SIZE_KEY = "viewer-preview-size";
const VIDEO_LOOP_ENABLED_KEY = "video-loop-enabled";
const AUTO_PLAY_NEXT_VIDEO_KEY = "auto-play-next-video";
const VIEWER_FRAME_ENABLED_KEY = "viewer-frame-enabled";
const VIEWER_FIT_ENABLED_KEY = "viewer-fit-enabled";
const SHOW_VIEWER_STEP_BUTTONS_KEY = "show-viewer-step-buttons";
const SHOW_VIEWER_COUNTER_KEY = "show-viewer-counter";
const MUTE_PREVIEW_VIDEO_KEY = "mute-preview-video";
const MUTE_PREVIEW_LIVE_PHOTO_KEY = "mute-preview-live-photo";
const AUTO_PLAY_LIVE_PHOTO_KEY = "auto-play-live-photo";
const WINDOW_CONTROLS_OPTIONS = Object.freeze([
  { id: "windows", label: "右上角", hint: "使用 Windows 风格的右上角按钮。" },
  { id: "macos", label: "左上角", hint: "使用左上角圆形彩色窗口按钮。" },
  {
    id: "hidden",
    label: "快捷键",
    hint: "隐藏后：Ctrl+1 最小化/恢复，Ctrl+2 最大化/还原，Ctrl+3 或 Alt+W 按“关闭窗口”设置执行。",
  },
]);
const CLOSE_WINDOW_BEHAVIORS = Object.freeze([
  {
    id: "quit",
    label: "退出 Fotora",
    hint: "关闭窗口并结束应用进程。",
  },
  {
    id: "tray",
    label: "最小化到托盘",
    hint: "隐藏窗口并继续在后台运行；按 Ctrl+3 或 Alt+W 可重新打开。",
  },
]);
const PHOTO_LAYOUT_MODES = Object.freeze([
  { id: "tile", label: "方形网格" },
  { id: "justified", label: "等高成行" },
  { id: "masonry", label: "等宽成列" },
]);
const PHOTO_STYLE_CYCLE = Object.freeze([
  "original",
  "square",
  "justified",
  "masonry",
]);
const DEFAULT_OPEN_VIEW_OPTIONS = Object.freeze([
  Object.freeze({ id: "library", label: "图库", hint: "启动后进入图库。" }),
  Object.freeze({ id: "all", label: "所有相簿", hint: "启动后进入所有相簿。" }),
]);
const LIBRARY_TIMELINE_MODES = Object.freeze(["year", "month", "day", "all"]);
const FILMSTRIP_POSITIONS = Object.freeze([
  { id: "top", label: "顶部" },
  { id: "bottom", label: "底部" },
  { id: "left", label: "左侧" },
  { id: "right", label: "右侧" },
]);
const COLOR_MODES = Object.freeze([
  { id: "auto", label: "跟随系统", hint: "跟随 Windows 外观。" },
  { id: "light", label: "浅色", hint: "浅色模式。" },
  { id: "dark", label: "深色", hint: "深色模式。" },
]);
const COLOR_THEMES = Object.freeze([
  { id: "default", label: "原色", hint: "保留 Fotora 当前的灰蓝配色。" },
  { id: "warm", label: "暖纸", hint: "暖白画布与陶土色强调。" },
  { id: "mist", label: "雾岚", hint: "冷灰画布与雾蓝强调。" },
  {
    id: "claude",
    label: "杏陶",
    hint: "奶油纸张、墨色文字与陶土橙强调。",
  },
]);
const FONT_THEMES = Object.freeze([
  {
    id: "pingfang",
    label: "中文",
    hint: "中文界面，使用内置 Noto Sans SC。",
  },
  {
    id: "anthropic",
    label: "English",
    hint: "英文界面，使用内置 Inter 与 Source Serif 4。",
  },
]);
const THUMBNAIL_CORNER_STYLES = Object.freeze([
  { id: "rounded", label: "圆角", hint: "缩略图使用柔和圆角。" },
  { id: "square", label: "直角", hint: "缩略图使用直角边界。" },
]);
const VIEWER_WHEEL_MODES = Object.freeze([
  {
    id: "zoom-navigate",
    label: "缩放 / Ctrl 切换",
    hint: "滚轮缩放，Ctrl+滚轮切换。",
  },
  {
    id: "navigate",
    label: "切换 / Ctrl 缩放",
    hint: "滚轮切换，Ctrl+滚轮缩放。",
  },
]);
const VIEWER_PREVIEW_SIZES = Object.freeze([
  { id: "small", label: "紧凑", scale: 1 },
  { id: "medium", label: "适中", scale: 1.5 },
  { id: "large", label: "宽大", scale: 2 },
]);
const LOCATION_FLIGHT_SPEEDS = Object.freeze([
  { id: "fast", label: "快", hint: "快速完成地图移动。" },
  { id: "medium", label: "中", hint: "以适中速度移动地图。" },
  { id: "slow", label: "慢", hint: "以较慢速度移动地图。" },
  { id: "gentle", label: "缓", hint: "以缓慢速度移动地图。" },
]);

function normalizePhotoLayoutMode(value) {
  return PHOTO_LAYOUT_MODES.some((mode) => mode.id === value) ? value : "tile";
}

function normalizeFilmstripPosition(value) {
  return FILMSTRIP_POSITIONS.some((position) => position.id === value)
    ? value
    : "bottom";
}

function normalizeColorMode(value) {
  return COLOR_MODES.some((mode) => mode.id === value) ? value : "auto";
}

function normalizeColorTheme(value) {
  return COLOR_THEMES.some((theme) => theme.id === value) ? value : "default";
}

function normalizeFontTheme(value) {
  return FONT_THEMES.some((theme) => theme.id === value) ? value : "pingfang";
}

function normalizeThumbnailCornerStyle(value) {
  return THUMBNAIL_CORNER_STYLES.some((style) => style.id === value)
    ? value
    : "rounded";
}

function normalizeViewerWheelMode(value) {
  return VIEWER_WHEEL_MODES.some((mode) => mode.id === value)
    ? value
    : "zoom-navigate";
}

function normalizeViewerPreviewSize(value) {
  return VIEWER_PREVIEW_SIZES.some((size) => size.id === value)
    ? value
    : "small";
}

function viewerPreviewScale(value = viewerPreviewSize) {
  return (
    VIEWER_PREVIEW_SIZES.find(
      (size) => size.id === normalizeViewerPreviewSize(value),
    )?.scale || 1
  );
}

function normalizeLocationFlightSpeed(value) {
  return LOCATION_FLIGHT_SPEEDS.some((speed) => speed.id === value)
    ? value
    : "medium";
}

function normalizeWindowControlsStyle(value) {
  return WINDOW_CONTROLS_OPTIONS.some((option) => option.id === value)
    ? value
    : "windows";
}

function normalizeCloseWindowBehavior(value) {
  return CLOSE_WINDOW_BEHAVIORS.some((option) => option.id === value)
    ? value
    : "quit";
}

function readPhotoLayoutMode() {
  try {
    return normalizePhotoLayoutMode(localStorage.getItem(PHOTO_LAYOUT_KEY));
  } catch {
    return "tile";
  }
}

function readColorMode() {
  try {
    return normalizeColorMode(localStorage.getItem(COLOR_MODE_KEY));
  } catch {
    return "auto";
  }
}

function readColorTheme() {
  try {
    return normalizeColorTheme(localStorage.getItem(COLOR_THEME_KEY));
  } catch {
    return "default";
  }
}

function readFontTheme() {
  try {
    return normalizeFontTheme(localStorage.getItem(FONT_THEME_KEY));
  } catch {
    return "pingfang";
  }
}

function readThumbnailCornerStyle() {
  try {
    return normalizeThumbnailCornerStyle(
      localStorage.getItem(THUMBNAIL_CORNER_STYLE_KEY),
    );
  } catch {
    return "rounded";
  }
}

function readViewerWheelMode() {
  try {
    return normalizeViewerWheelMode(
      localStorage.getItem(VIEWER_WHEEL_MODE_KEY),
    );
  } catch {
    return "zoom";
  }
}

function readViewerPreviewSize() {
  try {
    return normalizeViewerPreviewSize(
      localStorage.getItem(VIEWER_PREVIEW_SIZE_KEY),
    );
  } catch {
    return "small";
  }
}

function readVideoLoopEnabled() {
  try {
    return localStorage.getItem(VIDEO_LOOP_ENABLED_KEY) === "true";
  } catch {
    return false;
  }
}

function readAutoPlayNextVideoEnabled() {
  try {
    return localStorage.getItem(AUTO_PLAY_NEXT_VIDEO_KEY) === "true";
  } catch {
    return false;
  }
}

function readMutePreviewVideo() {
  try {
    const stored = localStorage.getItem(MUTE_PREVIEW_VIDEO_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return false;
  }
}

function readMutePreviewLivePhoto() {
  try {
    return localStorage.getItem(MUTE_PREVIEW_LIVE_PHOTO_KEY) === "true";
  } catch {
    return false;
  }
}

function readAutoPlayLivePhotoEnabled() {
  try {
    const stored = localStorage.getItem(AUTO_PLAY_LIVE_PHOTO_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readViewerFrameEnabled() {
  try {
    const stored = localStorage.getItem(VIEWER_FRAME_ENABLED_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readViewerFitEnabled() {
  try {
    const stored = localStorage.getItem(VIEWER_FIT_ENABLED_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return false;
  }
}

function readShowViewerStepButtons() {
  try {
    const stored = localStorage.getItem(SHOW_VIEWER_STEP_BUTTONS_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readShowViewerCounter() {
  try {
    const stored = localStorage.getItem(SHOW_VIEWER_COUNTER_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readDefaultOriginalRatio() {
  try {
    return localStorage.getItem(DEFAULT_ORIGINAL_RATIO_KEY) === "true";
  } catch {
    return false;
  }
}

function readPreviewBlurEnabled() {
  try {
    const stored = localStorage.getItem(PREVIEW_BLUR_ENABLED_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readTrashHoverOnly() {
  try {
    return localStorage.getItem(TRASH_HOVER_ONLY_KEY) === "true";
  } catch {
    return false;
  }
}

function readShowSettingsControl() {
  try {
    const stored = localStorage.getItem(SHOW_SETTINGS_CONTROL_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readShowLibraryChevron() {
  try {
    const stored = localStorage.getItem(SHOW_LIBRARY_CHEVRON_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function normalizeLibraryTitle(value) {
  const title = String(value ?? "")
    .trim()
    .slice(0, LIBRARY_TITLE_MAX_LENGTH);
  return title || DEFAULT_LIBRARY_TITLE;
}

function readLibraryTitle() {
  try {
    const title = normalizeLibraryTitle(
      localStorage.getItem(LIBRARY_TITLE_KEY),
    );
    if (
      title.toLowerCase() === "library" &&
      localStorage.getItem(LIBRARY_TITLE_MIGRATION_KEY) !== "done"
    ) {
      localStorage.setItem(LIBRARY_TITLE_KEY, DEFAULT_LIBRARY_TITLE);
      localStorage.setItem(LIBRARY_TITLE_MIGRATION_KEY, "done");
      return DEFAULT_LIBRARY_TITLE;
    }
    localStorage.setItem(LIBRARY_TITLE_MIGRATION_KEY, "done");
    return title;
  } catch {
    return DEFAULT_LIBRARY_TITLE;
  }
}

function normalizeInterfaceName(value, fallback) {
  const name = String(value ?? "")
    .trim()
    .slice(0, INTERFACE_NAME_MAX_LENGTH);
  return name || fallback;
}

function normalizeInterfaceNames(value) {
  const source = value && typeof value === "object" ? value : {};
  const names = {};
  for (const [key, defaultName] of Object.entries(DEFAULT_INTERFACE_NAMES)) {
    const name = normalizeInterfaceName(source[key], defaultName);
    names[key] = name === defaultName ? "" : name;
  }
  return names;
}

function readInterfaceNames() {
  try {
    return normalizeInterfaceNames(
      JSON.parse(localStorage.getItem(INTERFACE_NAMES_KEY) || "{}"),
    );
  } catch {
    return normalizeInterfaceNames({});
  }
}

function interfaceDisplayName(key, names = interfaceNames) {
  const fallback = DEFAULT_INTERFACE_NAMES[key];
  return fallback ? normalizeInterfaceName(names?.[key], fallback) : key;
}

function readTransparentTitlebar() {
  try {
    return localStorage.getItem(TRANSPARENT_TITLEBAR_KEY) === "true";
  } catch {
    return false;
  }
}

function readBlurTitlebar() {
  try {
    return localStorage.getItem(BLUR_TITLEBAR_KEY) === "true";
  } catch {
    return false;
  }
}

function normalizeTitlebarPresentation(transparent, blur) {
  if (transparent === true) {
    return { transparentTitlebar: true, titlebarBlur: false };
  }
  return {
    transparentTitlebar: false,
    titlebarBlur: blur === true,
  };
}

function readWindowControlsStyle() {
  try {
    return normalizeWindowControlsStyle(
      localStorage.getItem(WINDOW_CONTROLS_STYLE_KEY),
    );
  } catch {
    return "windows";
  }
}

function readCloseWindowBehavior() {
  try {
    return normalizeCloseWindowBehavior(
      localStorage.getItem(CLOSE_WINDOW_BEHAVIOR_KEY),
    );
  } catch {
    return "quit";
  }
}

function applyWindowControlsPresentation(style) {
  windowControlsStyle = normalizeWindowControlsStyle(style);
  document.documentElement.dataset.windowControls = windowControlsStyle;
  syncAppControlActionsHost();
  syncWindowCardClip();
  window.albumWindow
    ?.setWindowControlsStyle?.(windowControlsStyle)
    .catch(() => {});
}

function syncAppControlActionsHost() {
  const actions = document.getElementById("headActions");
  const sidebarHead = document.querySelector(".sidebar-head");
  if (!actions || !sidebarHead) return;

  if (actions.parentElement !== sidebarHead) sidebarHead.append(actions);
  const collapsed =
    document
      .getElementById("sidebar")
      ?.classList.contains("is-rail-collapsed") === true;
  actions.inert = collapsed;
  actions.setAttribute("aria-hidden", String(collapsed));
}

function readHoverToolbarControls() {
  try {
    return localStorage.getItem(HOVER_TOOLBAR_CONTROLS_KEY) === "true";
  } catch {
    return false;
  }
}

function readViewerFilmstripEnabled() {
  try {
    const stored = localStorage.getItem(VIEWER_FILMSTRIP_ENABLED_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readPhotoWallGlassBorder() {
  try {
    const stored = localStorage.getItem(PHOTO_WALL_GLASS_BORDER_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return false;
  }
}

function readPhotoWallLibraryKind() {
  try {
    return localStorage.getItem(PHOTO_WALL_LIBRARY_KIND_KEY) || "tile";
  } catch {
    return "tile";
  }
}

function readPhotoWallDefaultKind() {
  try {
    const stored = localStorage.getItem(PHOTO_WALL_DEFAULT_KIND_KEY);
    return ["mosaic", "tile", "masonry", "filmroll"].includes(stored)
      ? stored
      : "tile";
  } catch {
    return "tile";
  }
}

function normalizeDefaultOpenView(view) {
  return DEFAULT_OPEN_VIEW_OPTIONS.some((option) => option.id === view)
    ? view
    : "library";
}

function readDefaultOpenView() {
  try {
    return normalizeDefaultOpenView(
      localStorage.getItem(DEFAULT_OPEN_VIEW_KEY),
    );
  } catch {
    return "library";
  }
}

function readShowPhotoWallControls() {
  try {
    const stored = localStorage.getItem(SHOW_PHOTO_WALL_CONTROLS_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readShowSlideshowControls() {
  try {
    const stored = localStorage.getItem(SHOW_SLIDESHOW_CONTROLS_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readShowGlassBorder() {
  try {
    const stored = localStorage.getItem(SHOW_GLASS_BORDER_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readMapNetworkEnabled() {
  try {
    const stored = localStorage.getItem(MAP_NETWORK_ENABLED_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function normalizeMapTileProvider(value) {
  return value === "google" ? "google" : "amap";
}

function readMapTileProvider() {
  try {
    return normalizeMapTileProvider(
      localStorage.getItem(MAP_TILE_PROVIDER_KEY),
    );
  } catch {
    return "amap";
  }
}

function readShowLocationSatellite() {
  try {
    const stored = localStorage.getItem(SHOW_LOCATION_SATELLITE_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readShowLocationMapButtons() {
  try {
    const stored = localStorage.getItem(SHOW_LOCATION_MAP_BUTTONS_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readShowLocationMapFilmstrip() {
  try {
    const stored = localStorage.getItem(SHOW_LOCATION_MAP_FILMSTRIP_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readLocationFlightSpeed() {
  try {
    return normalizeLocationFlightSpeed(
      localStorage.getItem(LOCATION_FLIGHT_SPEED_KEY),
    );
  } catch {
    return "medium";
  }
}

function readShowUnfiledCard() {
  try {
    const stored = localStorage.getItem(SHOW_UNFILED_CARD_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readHideAllAlbumsCard() {
  try {
    return localStorage.getItem(HIDE_ALL_ALBUMS_CARD_KEY) === "true";
  } catch {
    return false;
  }
}

function readShowLibraryTimeline() {
  try {
    const stored = localStorage.getItem(SHOW_LIBRARY_TIMELINE_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readShowTimelineScrubber() {
  try {
    const stored = localStorage.getItem(SHOW_TIMELINE_SCRUBBER_KEY);
    return stored === null ? true : stored === "true";
  } catch {
    return true;
  }
}

function readHideLibraryTimeButtons() {
  try {
    return localStorage.getItem(HIDE_LIBRARY_TIME_BUTTONS_KEY) === "true";
  } catch {
    return false;
  }
}

function readHideBackToTop() {
  try {
    return localStorage.getItem(HIDE_BACK_TO_TOP_KEY) === "true";
  } catch {
    return false;
  }
}

function readHideAlbumPhotoWall() {
  try {
    return localStorage.getItem(HIDE_ALBUM_PHOTO_WALL_KEY) === "true";
  } catch {
    return false;
  }
}

function readSidebarCollapseMode() {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSE_MODE_KEY) ??
      (localStorage.getItem(HOVER_EXPAND_SIDEBAR_KEY) === "true" ? "hover" : "hidden");
  } catch {
    return "hidden";
  }
}

function setSidebarCollapseMode(mode) {
  sidebarCollapseMode = ["covers", "hover"].includes(mode) ? mode : "hidden";
  hoverExpandSidebar = sidebarCollapseMode === "hover";
  const classes = document.documentElement.classList;
  classes.toggle("sidebar-hover-expand", hoverExpandSidebar);
  classes.toggle("sidebar-covers", sidebarCollapseMode === "covers");
}

function readSidebarRailCollapsed() {
  try {
    const stored = localStorage.getItem(SIDEBAR_RAIL_COLLAPSED_KEY);
    return stored == null ? null : stored === "true";
  } catch {
    return null;
  }
}

function writeSidebarRailCollapsed(collapsed) {
  try {
    localStorage.setItem(SIDEBAR_RAIL_COLLAPSED_KEY, String(!!collapsed));
  } catch {}
}

function readWallpaperCruiseChoice() {
  try {
    const stored = localStorage.getItem(WALLPAPER_CRUISE_CHOICE_KEY);
    const index = wallpaperCruiseChoiceIndexForId(stored);
    if (index >= 0) return index;
    const legacyRaw = localStorage.getItem(WALLPAPER_CRUISE_SECONDS_KEY);
    const legacySeconds = Number(legacyRaw);
    if (legacyRaw != null && Number.isFinite(legacySeconds)) {
      return 0;
    }
  } catch {}
  return 0;
}

function normalizeMasonryWallCruiseDirection(value) {
  return MASONRY_WALL_CRUISE_DIRECTIONS.some((option) => option.id === value)
    ? value
    : "down";
}

function normalizeWallpaperCruiseSpeed(value) {
  return WALLPAPER_CRUISE_SPEEDS.some((option) => option.id === value)
    ? value
    : "medium";
}

function readWallpaperCruiseSpeed() {
  try {
    return normalizeWallpaperCruiseSpeed(
      localStorage.getItem(WALLPAPER_CRUISE_SPEED_KEY),
    );
  } catch {
    return "medium";
  }
}

function readMasonryWallCruiseDirection() {
  try {
    return normalizeMasonryWallCruiseDirection(
      localStorage.getItem(MASONRY_WALL_CRUISE_DIRECTION_KEY),
    );
  } catch {
    return "down";
  }
}

function normalizeWallpaperCruiseIntervalMinutes(
  value,
  fallback = WALLPAPER_CRUISE_DEFAULT_INTERVAL_MINUTES,
) {
  if (value == null || String(value).trim() === "") return fallback;
  const minutes = Math.round(Number(value));
  if (!Number.isFinite(minutes)) return fallback;
  return Math.min(
    WALLPAPER_CRUISE_INTERVAL_MAX_MINUTES,
    Math.max(WALLPAPER_CRUISE_INTERVAL_MIN_MINUTES, minutes),
  );
}

function readWallpaperCruiseIntervalMinutes() {
  try {
    const storedMinutes = localStorage.getItem(
      WALLPAPER_CRUISE_INTERVAL_MINUTES_KEY,
    );
    if (storedMinutes != null) {
      return normalizeWallpaperCruiseIntervalMinutes(storedMinutes);
    }
    const legacyMinutes = localStorage.getItem(
      WALLPAPER_CRUISE_LEGACY_CUSTOM_MINUTES_KEY,
    );
    if (legacyMinutes != null) {
      return normalizeWallpaperCruiseIntervalMinutes(legacyMinutes);
    }
    const legacySeconds = Number(
      localStorage.getItem(WALLPAPER_CRUISE_LEGACY_CUSTOM_SECONDS_KEY),
    );
    if (Number.isFinite(legacySeconds)) {
      return normalizeWallpaperCruiseIntervalMinutes(
        Math.ceil(legacySeconds / 60),
      );
    }
    return WALLPAPER_CRUISE_DEFAULT_INTERVAL_MINUTES;
  } catch {
    return WALLPAPER_CRUISE_DEFAULT_INTERVAL_MINUTES;
  }
}

let wallpaperCruiseChoiceIndex = readWallpaperCruiseChoice();
let wallpaperCruiseIntervalMinutes = readWallpaperCruiseIntervalMinutes();
const wallpaperCruiseSecondsForOption = (option) =>
  option?.timed ? wallpaperCruiseIntervalMinutes * 60 : 60;
let wallpaperCruiseSeconds = wallpaperCruiseSecondsForOption(
  WALLPAPER_CRUISE_OPTIONS[wallpaperCruiseChoiceIndex],
);
let wallpaperCruiseSpeed = readWallpaperCruiseSpeed();
let masonryWallCruiseDirection = readMasonryWallCruiseDirection();
const currentWallpaperCruiseOption = (index = wallpaperCruiseChoiceIndex) =>
  WALLPAPER_CRUISE_OPTIONS[index];
const currentWallpaperCruiseSpeedOption = () =>
  WALLPAPER_CRUISE_SPEEDS.find(
    (option) => option.id === wallpaperCruiseSpeed,
  ) || WALLPAPER_CRUISE_SPEEDS[1];
let settingsDraft = null;
let defaultOriginalRatio = readDefaultOriginalRatio();
let previewBlurEnabled = readPreviewBlurEnabled();
document.documentElement.classList.toggle(
  "preview-blur-enabled",
  previewBlurEnabled,
);
let trashHoverOnly = readTrashHoverOnly();
document.documentElement.classList.toggle("trash-hover-only", trashHoverOnly);
let showSettingsControl = readShowSettingsControl();
document.documentElement.classList.toggle(
  "show-settings-control",
  showSettingsControl,
);
let showLibraryChevron = readShowLibraryChevron();
let libraryTitle = readLibraryTitle();
let showUnfiledCard = readShowUnfiledCard();
let hideAllAlbumsCard = readHideAllAlbumsCard();
let showTimelineScrubber = readShowTimelineScrubber();
let showLibraryTimeline = readShowLibraryTimeline();
let hideLibraryTimeButtons = readHideLibraryTimeButtons();
let hideBackToTop = readHideBackToTop();
let hideAlbumPhotoWall = readHideAlbumPhotoWall();
let sidebarCollapseMode, hoverExpandSidebar;
setSidebarCollapseMode(readSidebarCollapseMode());
let transparentTitlebar = readTransparentTitlebar();
let titlebarBlur = readBlurTitlebar();
({ transparentTitlebar, titlebarBlur } = normalizeTitlebarPresentation(
  transparentTitlebar,
  titlebarBlur,
));
try {
  localStorage.setItem(TRANSPARENT_TITLEBAR_KEY, String(transparentTitlebar));
  localStorage.setItem(BLUR_TITLEBAR_KEY, String(titlebarBlur));
} catch {}
document.documentElement.classList.toggle(
  "transparent-titlebar",
  transparentTitlebar,
);
document.documentElement.classList.toggle("blur-titlebar", titlebarBlur);
let windowControlsStyle = readWindowControlsStyle();
document.documentElement.dataset.windowControls = windowControlsStyle;
let closeWindowBehavior = readCloseWindowBehavior();
syncAppControlActionsHost();
let hoverToolbarControls = readHoverToolbarControls();
document.documentElement.classList.toggle(
  "toolbar-hover-controls",
  hoverToolbarControls,
);
let showViewerCropButton = false;
let viewerFilmstripEnabled = readViewerFilmstripEnabled();
let photoWallGlassBorder = readPhotoWallGlassBorder();
state.wallLibraryKind = readPhotoWallLibraryKind();
document.documentElement.classList.toggle(
  "photo-wall-glass-border",
  photoWallGlassBorder,
);
let showPhotoWallControls = readShowPhotoWallControls();
let showSlideshowControls = readShowSlideshowControls();
let showGlassBorder = readShowGlassBorder();
document.documentElement.classList.toggle(
  "hide-glass-border",
  !showGlassBorder,
);
let mapNetworkEnabled = readMapNetworkEnabled();
let mapTileProvider = readMapTileProvider();
let showLocationSatellite = readShowLocationSatellite();
let showLocationMapButtons = readShowLocationMapButtons();
let showLocationMapFilmstrip = readShowLocationMapFilmstrip();
let locationFlightSpeed = readLocationFlightSpeed();
let photoLayoutMode = readPhotoLayoutMode();
let filmstripPosition = "bottom";
let colorMode = readColorMode();
let colorTheme = readColorTheme();
let fontTheme = readFontTheme();
let thumbnailCornerStyle = readThumbnailCornerStyle();
let viewerWheelMode = readViewerWheelMode();
let viewerPreviewSize = readViewerPreviewSize();
let videoLoopEnabled = readVideoLoopEnabled();
let autoPlayNextVideoEnabled = readAutoPlayNextVideoEnabled();
if (autoPlayNextVideoEnabled) videoLoopEnabled = false;
let showViewerFrame = readViewerFrameEnabled();
let viewerFitEnabled = readViewerFitEnabled();
let keepViewerZoom=false, hideViewerTools=true;
let spatialAutoOpen = false;
let spatialAutoPlay = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let fullWindowPhotos = false;
let sharpModeEnabled = false;
function syncSharpWindowMode(enabled = sharpModeEnabled) {
  sharpModeEnabled = enabled;
  document.documentElement.classList.toggle("full-window-photos", enabled && fullWindowPhotos);
}
function applySpatialSettings(settings) {
  spatialAutoOpen = settings.spatialAutoOpen === true;
  const play = settings.spatialAutoPlay;
  if (typeof play === "boolean") spatialAutoPlay = play;
  fullWindowPhotos = settings.fullWindowPhotos === true;
  syncSharpWindowMode();
}
let showViewerStepButtons = readShowViewerStepButtons();
let showViewerCounter = readShowViewerCounter();
let mutePreviewVideo = readMutePreviewVideo();
let mutePreviewLivePhoto = readMutePreviewLivePhoto();
let autoPlayLivePhotoEnabled = readAutoPlayLivePhotoEnabled();
let photoWallDefaultKind = readPhotoWallDefaultKind();
let defaultOpenView = readDefaultOpenView();
let interfaceNames = readInterfaceNames();
setColorMode(colorMode, { persist: false });
setColorTheme(colorTheme, { persist: false });
setFontTheme(fontTheme, { persist: false });
document.documentElement.dataset.thumbnailCorners = thumbnailCornerStyle;
document.documentElement.classList.toggle(
  "hide-viewer-frame",
  !showViewerFrame,
);
document.documentElement.classList.toggle(
  "hide-viewer-step-buttons",
  !showViewerStepButtons,
);
document.documentElement.classList.toggle(
  "hide-viewer-counter",
  !showViewerCounter,
);

function applyPreviewAudioPreference(video, { live = false } = {}) {
  if (!video) return;
  video.muted = live ? mutePreviewLivePhoto : mutePreviewVideo;
  video.volume = 1;
}

function syncPreviewAudioPreferences() {
  const previewVideos = document.querySelectorAll(
    ".filmstrip-video, .filmstrip-live-video, .context-source-video",
  );
  for (const video of previewVideos) {
    const live =
      video.classList.contains("filmstrip-live-video") ||
      video.classList.contains("context-source-live-video");
    applyPreviewAudioPreference(video, { live });
  }
}

function persistentSettingsSnapshot() {
  return {
    version: PERSISTENT_SETTINGS_VERSION,
    albumMenuHiddenItems: [...albumMenuHiddenItems],
    hoverToolbarControls,
    photoWallGlassBorder,
    photoWallDefaultKind,
    defaultOpenView,
    showPhotoWallControls,
    showSlideshowControls,
    showGlassBorder,
    wallpaperCruiseChoice: currentWallpaperCruiseOption().id,
    wallpaperCruiseIntervalMinutes,
    wallpaperCruiseSpeed,
    masonryWallCruiseDirection,
    defaultOriginalRatio,
    previewBlurEnabled,
    trashHoverOnly,
    showSettingsControl,
    showLibraryChevron,
    libraryTitle,
    interfaceNames,
    showUnfiledCard,
    hideAllAlbumsCard,
    showTimelineScrubber,
    showLibraryTimeline,
    hideLibraryTimeButtons,
    hideBackToTop,
    hideAlbumPhotoWall,
    sidebarCollapseMode,
    hoverExpandSidebar,
    transparentTitlebar,
    titlebarBlur,
    windowControlsStyle,
    closeWindowBehavior,
    showViewerCropButton,
    viewerFilmstripEnabled,
    mapNetworkEnabled,
    mapNetworkConfigVersion: 1,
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

function applyPersistentSettings(settings) {
  if (!settings || typeof settings !== "object") return false;
  if (Array.isArray(settings.albumMenuHiddenItems)) {
    albumMenuHiddenItems = new Set(
      settings.albumMenuHiddenItems.filter(
        (id) => typeof id === "string" && ALBUM_MENU_ITEM_IDS.has(id),
      ),
    );
    persistAlbumMenuHiddenItems();
  }
  if (typeof settings.hoverToolbarControls === "boolean") {
    hoverToolbarControls = settings.hoverToolbarControls;
  }
  if (typeof settings.photoWallGlassBorder === "boolean") {
    photoWallGlassBorder = settings.photoWallGlassBorder;
  }
  if (settings.photoWallDefaultKind != null) {
    photoWallDefaultKind = normalizeWallLibraryKind(
      settings.photoWallDefaultKind,
    );
    try {
      localStorage.setItem(PHOTO_WALL_DEFAULT_KIND_KEY, photoWallDefaultKind);
    } catch {}
  }
  if (settings.defaultOpenView != null) {
    defaultOpenView = normalizeDefaultOpenView(settings.defaultOpenView);
    try {
      localStorage.setItem(DEFAULT_OPEN_VIEW_KEY, defaultOpenView);
    } catch {}
  }
  if (typeof settings.showPhotoWallControls === "boolean") {
    showPhotoWallControls = settings.showPhotoWallControls;
  }
  if (typeof settings.showSlideshowControls === "boolean") {
    showSlideshowControls = settings.showSlideshowControls;
    try {
      localStorage.setItem(
        SHOW_SLIDESHOW_CONTROLS_KEY,
        String(showSlideshowControls),
      );
    } catch {}
    window.albumSlideshow?.setControlsInitiallyVisible?.(showSlideshowControls);
  }
  if (typeof settings.showGlassBorder === "boolean") {
    showGlassBorder = settings.showGlassBorder;
  }
  if (typeof settings.defaultOriginalRatio === "boolean") {
    defaultOriginalRatio = settings.defaultOriginalRatio;
  }
  if (typeof settings.previewBlurEnabled === "boolean") {
    previewBlurEnabled = settings.previewBlurEnabled;
    try {
      localStorage.setItem(
        PREVIEW_BLUR_ENABLED_KEY,
        String(previewBlurEnabled),
      );
    } catch {}
  }
  if (typeof settings.trashHoverOnly === "boolean") {
    trashHoverOnly = settings.trashHoverOnly;
  }
  if (typeof settings.showSettingsControl === "boolean") {
    showSettingsControl = settings.showSettingsControl;
  }
  if (typeof settings.showLibraryChevron === "boolean") {
    showLibraryChevron = settings.showLibraryChevron;
  }
  if (typeof settings.libraryTitle === "string") {
    libraryTitle = normalizeLibraryTitle(settings.libraryTitle);
    try {
      localStorage.setItem(LIBRARY_TITLE_KEY, libraryTitle);
    } catch {}
    syncSidebarTitle();
  }
  if (settings.interfaceNames && typeof settings.interfaceNames === "object") {
    interfaceNames = normalizeInterfaceNames(settings.interfaceNames);
    try {
      localStorage.setItem(INTERFACE_NAMES_KEY, JSON.stringify(interfaceNames));
    } catch {}
    syncInterfaceNavigationLabels();
  }
  if (typeof settings.showUnfiledCard === "boolean") {
    showUnfiledCard = settings.showUnfiledCard;
  }
  if (typeof settings.hideAllAlbumsCard === "boolean") {
    hideAllAlbumsCard = settings.hideAllAlbumsCard;
    if (hideAllAlbumsCard) state.allAlbumsOpen = true;
  }
  if (typeof settings.showLibraryTimeline === "boolean") {
    showLibraryTimeline = settings.showLibraryTimeline;
  }
  if (typeof settings.showTimelineScrubber === "boolean") {
    showTimelineScrubber = settings.showTimelineScrubber;
  }
  if (typeof settings.hideLibraryTimeButtons === "boolean") {
    hideLibraryTimeButtons = settings.hideLibraryTimeButtons;
  }
  if (typeof settings.hideBackToTop === "boolean") {
    hideBackToTop = settings.hideBackToTop;
    syncBackToTop();
  }
  if (typeof settings.hideAlbumPhotoWall === "boolean") {
    hideAlbumPhotoWall = settings.hideAlbumPhotoWall;
  }
  if (typeof settings.sidebarCollapseMode === "string") {
    setSidebarCollapseMode(settings.sidebarCollapseMode);
  } else if (typeof settings.hoverExpandSidebar === "boolean") {
    setSidebarCollapseMode(settings.hoverExpandSidebar ? "hover" : "hidden");
  }
  if (typeof settings.transparentTitlebar === "boolean") {
    transparentTitlebar = settings.transparentTitlebar;
  }
  if (typeof settings.titlebarBlur === "boolean") {
    titlebarBlur = settings.titlebarBlur;
  }
  ({ transparentTitlebar, titlebarBlur } = normalizeTitlebarPresentation(
    transparentTitlebar,
    titlebarBlur,
  ));
  if (settings.windowControlsStyle != null) {
    windowControlsStyle = normalizeWindowControlsStyle(
      settings.windowControlsStyle,
    );
    try {
      localStorage.setItem(WINDOW_CONTROLS_STYLE_KEY, windowControlsStyle);
    } catch {}
  }
  if (settings.closeWindowBehavior != null) {
    closeWindowBehavior = normalizeCloseWindowBehavior(
      settings.closeWindowBehavior,
    );
    try {
      localStorage.setItem(CLOSE_WINDOW_BEHAVIOR_KEY, closeWindowBehavior);
    } catch {}
  }
  showViewerCropButton = settings.showViewerCropButton === true;
  if (typeof settings.viewerFilmstripEnabled === "boolean") {
    viewerFilmstripEnabled = settings.viewerFilmstripEnabled;
  }
  // The offline-only build persisted false even without a user choice.
  if (settings.mapNetworkConfigVersion === 1 && typeof settings.mapNetworkEnabled === "boolean") {
    mapNetworkEnabled = settings.mapNetworkEnabled;
  }
  if (settings.mapTileProvider != null) {
    mapTileProvider = normalizeMapTileProvider(settings.mapTileProvider);
    syncLocationsMapTileProvider();
    syncAlbumMapTileProvider();
  }
  if (typeof settings.showLocationSatellite === "boolean") {
    showLocationSatellite = settings.showLocationSatellite;
    syncLocationsMapSatellite();
    syncAlbumMapSatellite();
  }
  if (typeof settings.showLocationMapButtons === "boolean") {
    showLocationMapButtons = settings.showLocationMapButtons;
    syncLocationsMapButtons();
  }
  if (typeof settings.showLocationMapFilmstrip === "boolean") {
    showLocationMapFilmstrip = settings.showLocationMapFilmstrip;
    syncAlbumMapFilmstripVisibility();
  }
  if (settings.locationFlightSpeed != null) {
    locationFlightSpeed = normalizeLocationFlightSpeed(
      settings.locationFlightSpeed,
    );
    try {
      localStorage.setItem(LOCATION_FLIGHT_SPEED_KEY, locationFlightSpeed);
    } catch {}
    syncLocationsMapFlightSpeed();
    syncAlbumMapFlightSpeed();
  }
  if (settings.photoLayoutMode != null) {
    photoLayoutMode = normalizePhotoLayoutMode(settings.photoLayoutMode);
    try {
      localStorage.setItem(PHOTO_LAYOUT_KEY, photoLayoutMode);
    } catch {}
  }
  if (settings.filmstripPosition != null) {
    setFilmstripPosition(settings.filmstripPosition, { persist: false });
  }
  if (settings.masonryWallCruiseDirection != null) {
    masonryWallCruiseDirection = normalizeMasonryWallCruiseDirection(
      settings.masonryWallCruiseDirection,
    );
    try {
      localStorage.setItem(
        MASONRY_WALL_CRUISE_DIRECTION_KEY,
        masonryWallCruiseDirection,
      );
    } catch {}
  }
  if (settings.colorMode != null) {
    setColorMode(settings.colorMode, { persist: false });
  }
  if (settings.colorTheme != null) {
    setColorTheme(settings.colorTheme, { persist: false });
  }
  if (settings.fontTheme != null) {
    setFontTheme(settings.fontTheme, { persist: false });
  }
  if (settings.thumbnailCornerStyle != null) {
    thumbnailCornerStyle = normalizeThumbnailCornerStyle(
      settings.thumbnailCornerStyle,
    );
    document.documentElement.dataset.thumbnailCorners = thumbnailCornerStyle;
    try {
      localStorage.setItem(THUMBNAIL_CORNER_STYLE_KEY, thumbnailCornerStyle);
    } catch {}
  }
  if (settings.viewerWheelMode != null) {
    viewerWheelMode = normalizeViewerWheelMode(settings.viewerWheelMode);
    try {
      localStorage.setItem(VIEWER_WHEEL_MODE_KEY, viewerWheelMode);
    } catch {}
  }
  if (settings.viewerPreviewSize != null) {
    viewerPreviewSize = normalizeViewerPreviewSize(settings.viewerPreviewSize);
    try {
      localStorage.setItem(VIEWER_PREVIEW_SIZE_KEY, viewerPreviewSize);
    } catch {}
  }
  if (typeof settings.videoLoopEnabled === "boolean") {
    videoLoopEnabled = settings.videoLoopEnabled;
    if (videoLoopEnabled) autoPlayNextVideoEnabled = false;
    try {
      localStorage.setItem(VIDEO_LOOP_ENABLED_KEY, String(videoLoopEnabled));
    } catch {}
  }
  if (typeof settings.autoPlayNextVideoEnabled === "boolean") {
    autoPlayNextVideoEnabled = settings.autoPlayNextVideoEnabled;
    if (autoPlayNextVideoEnabled) videoLoopEnabled = false;
    try {
      localStorage.setItem(
        AUTO_PLAY_NEXT_VIDEO_KEY,
        String(autoPlayNextVideoEnabled),
      );
    } catch {}
  }
  if (typeof settings.showViewerFrame === "boolean") {
    showViewerFrame = settings.showViewerFrame;
    document.documentElement.classList.toggle(
      "hide-viewer-frame",
      !showViewerFrame,
    );
    try {
      localStorage.setItem(VIEWER_FRAME_ENABLED_KEY, String(showViewerFrame));
    } catch {}
  }
  keepViewerZoom=settings.keepViewerZoom===true;
  hideViewerTools=settings.hideViewerTools!==false;
  applySpatialSettings(settings);
  if (typeof settings.viewerFitEnabled === "boolean") {
    viewerFitEnabled = settings.viewerFitEnabled;
    try {
      localStorage.setItem(VIEWER_FIT_ENABLED_KEY, String(viewerFitEnabled));
    } catch {}
  }
  if (typeof settings.showViewerStepButtons === "boolean") {
    showViewerStepButtons = settings.showViewerStepButtons;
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
  }
  if (typeof settings.showViewerCounter === "boolean") {
    showViewerCounter = settings.showViewerCounter;
    document.documentElement.classList.toggle(
      "hide-viewer-counter",
      !showViewerCounter,
    );
    try {
      localStorage.setItem(SHOW_VIEWER_COUNTER_KEY, String(showViewerCounter));
    } catch {}
  }
  if (typeof settings.mutePreviewVideo === "boolean") {
    mutePreviewVideo = settings.mutePreviewVideo;
    try {
      localStorage.setItem(MUTE_PREVIEW_VIDEO_KEY, String(mutePreviewVideo));
    } catch {}
  }
  if (typeof settings.mutePreviewLivePhoto === "boolean") {
    mutePreviewLivePhoto = settings.mutePreviewLivePhoto;
    try {
      localStorage.setItem(
        MUTE_PREVIEW_LIVE_PHOTO_KEY,
        String(mutePreviewLivePhoto),
      );
    } catch {}
  }
  if (typeof settings.autoPlayLivePhotoEnabled === "boolean") {
    autoPlayLivePhotoEnabled = settings.autoPlayLivePhotoEnabled;
    try {
      localStorage.setItem(
        AUTO_PLAY_LIVE_PHOTO_KEY,
        String(autoPlayLivePhotoEnabled),
      );
    } catch {}
    if (!autoPlayLivePhotoEnabled) cancelViewerLiveAutoplay();
  }
  if (
    settings.wallpaperCruiseIntervalMinutes != null ||
    settings.wallpaperCruiseCustomMinutes != null ||
    settings.wallpaperCruiseCustomSeconds != null
  ) {
    wallpaperCruiseIntervalMinutes = normalizeWallpaperCruiseIntervalMinutes(
      settings.wallpaperCruiseIntervalMinutes ??
        settings.wallpaperCruiseCustomMinutes ??
        Math.ceil(Number(settings.wallpaperCruiseCustomSeconds) / 60),
    );
    try {
      localStorage.setItem(
        WALLPAPER_CRUISE_INTERVAL_MINUTES_KEY,
        String(wallpaperCruiseIntervalMinutes),
      );
    } catch {}
  }
  if (typeof settings.wallpaperCruiseChoice === "string") {
    const index = wallpaperCruiseChoiceIndexForId(
      settings.wallpaperCruiseChoice,
    );
    if (index >= 0) {
      wallpaperCruiseChoiceIndex = index;
      const option = currentWallpaperCruiseOption();
      wallpaperCruiseSeconds = wallpaperCruiseSecondsForOption(option);
    }
  }
  if (settings.wallpaperCruiseSpeed != null) {
    wallpaperCruiseSpeed = normalizeWallpaperCruiseSpeed(
      settings.wallpaperCruiseSpeed,
    );
    try {
      localStorage.setItem(WALLPAPER_CRUISE_SPEED_KEY, wallpaperCruiseSpeed);
    } catch {}
  }
  document.documentElement.classList.toggle(
    "toolbar-hover-controls",
    hoverToolbarControls,
  );
  document.documentElement.classList.toggle(
    "photo-wall-glass-border",
    photoWallGlassBorder,
  );
  document.documentElement.classList.toggle(
    "hide-glass-border",
    !showGlassBorder,
  );
  syncWindowCardClip();
  document.documentElement.classList.toggle("trash-hover-only", trashHoverOnly);
  document.documentElement.classList.toggle(
    "show-settings-control",
    showSettingsControl,
  );
  try {
    localStorage.setItem(HIDE_ALBUM_PHOTO_WALL_KEY, String(hideAlbumPhotoWall));
    localStorage.setItem(HIDE_ALL_ALBUMS_CARD_KEY, String(hideAllAlbumsCard));
    localStorage.setItem(SHOW_LIBRARY_CHEVRON_KEY, String(showLibraryChevron));
  } catch {}
  syncLibraryTimelineScrubber();
  syncLibraryTimelineModeControl();
  if ($("#sidebarList")?.isConnected) renderSidebar();
  document.documentElement.classList.toggle(
    "transparent-titlebar",
    transparentTitlebar,
  );
  document.documentElement.classList.toggle("blur-titlebar", titlebarBlur);
  try {
    localStorage.setItem(TRANSPARENT_TITLEBAR_KEY, String(transparentTitlebar));
    localStorage.setItem(BLUR_TITLEBAR_KEY, String(titlebarBlur));
  } catch {}
  applyWindowControlsPresentation(windowControlsStyle);
  document.documentElement.classList.toggle(
    "preview-blur-enabled",
    previewBlurEnabled,
  );
  fitViewerImageToStage();
  syncViewerFilmstrip();
  syncPhotoGridLayoutClasses();
  syncPreviewAudioPreferences();
  return true;
}

async function hydratePersistentSettings() {
  if (!window.albumWindow?.getSettings) return false;
  try {
    const saved = await window.albumWindow.getSettings();
    return applyPersistentSettings(saved);
  } catch {
    return false;
  }
}

async function persistPersistentSettings() {
  if (!window.albumWindow?.saveSettings) return false;
  try {
    const result = await window.albumWindow.saveSettings(
      persistentSettingsSnapshot(),
    );
    return Boolean(result?.ok);
  } catch {
    return false;
  }
}

let contextMenuOpen = false;
let photoWallAlbumConfirmBusy = false;
let trashOverlapFrame = 0;

let galleryZoomPending = 0;
let galleryZoomBusy = false;
let galleryZoomSeq = 0;
let galleryZoomFocusPoint = null;
let galleryZoomTarget = 4;
let galleryWheelPreviewLog = 0;
let galleryWheelPreviewBaseLevel = 4;
let galleryWheelPreviewFocus = null;
let galleryWheelPreviewActive = false;
let galleryWheelPreviewHosts = [];
let galleryWheelSettleTimer = 0;
let galleryWheelCommitTimer = 0;
let galleryWheelMouseLocked = false;
let galleryWheelMouseUnlockTimer = 0;
let galleryWheelMouseDirection = 0;
let galleryWheelMouseLastAt = 0;
let galleryZoomCrossfadeMotion = null;
let galleryFullObserver = null;

/* 相簿网格的鼠标滚轮和 Folia 一样做指数趋近：
   普通滚轮格数先累加成待滚动距离，再由 requestAnimationFrame 逐帧追；
   触控板自身已经连续且有系统惯性，继续交给浏览器原生滚动。 */
const ALBUM_WHEEL_SMOOTHING = {
  timeConstantMs: 80,
  restDistancePx: 0.5,
  maxFrameMs: 50,
  lineHeightPx: 16,
  minNotchPx: 50,
  gestureGapMs: 120,
};
/* 地图照片栏比普通项目网格更紧凑，滚轮需要更大的位移才容易浏览。 */
const MAP_FILMSTRIP_WHEEL_MULTIPLIER = 1.8;
const albumWheelScroll = {
  velocity: 0,
  remainder: 0,
  pending: 0,
  frame: 0,
  lastTime: null,
  gesture: null,
  lastEventTime: Number.NEGATIVE_INFINITY,
};

/* 与 Folia 相同的松手惯性参数：
   速度按最后一段指针位移计算，松手后速度指数衰减并停止。 */
const PHOTO_WALL_INERTIA = {
  minSpeed: 40,
  maxSpeed: 4000,
  power: 0.3,
  timeConstant: 280,
  restDelta: 0.5,
  staleReleaseMs: 80,
};
const albumGridDragScroll = {
  frame: 0,
  inertia: null,
};
let albumGridDrag = null;
let albumGridDragClickGuardUntil = 0;

let photoWallFrame = null;
let photoWallReady = false;
let photoWallTransition = "idle";
let photoWallExitResolver = null;
let photoWallExitPromise = null;
let photoWallLaunchSeq = 0;
let photoWallSidebarRailMarker = null;
let photoWallDomFrozen = false;
let pendingRenderAfterPhotoWall = false;
let ordinarySurfaceRecoveryTimer = 0;
let ordinarySurfaceRecoveryAttempts = 0;
let ordinarySurfaceRecoveryForce = false;
let ordinarySurfaceRecoveryRendering = false;
let photoWallAppWasInert = false;
let photoWallAppAriaHidden = null;
let photoWallEnterTimer = 0;
let photoWallLoadingShowTimer = 0;
let photoWallLoadingHideTimer = 0;
let photoWallLoadingRequest = 0;
let photoWallLoadWatchdogTimer = 0;
let photoWallInitRetryAttempted = false;

const PHOTO_WALL_ENTER_TIMEOUT_MS = 20000;
const PHOTO_WALL_LOADING_FADE_MS = 180;
const PHOTO_WALL_LOADING_DELAY_MS = 320;
const PHOTO_WALL_LIBRARY_LOADING_DELAY_MS = 520;
const PHOTO_WALL_LOAD_WATCHDOG_MS = 5000;
const PHOTO_WALL_PENDING_ENTRY_KEY = "photo-wall-pending-entry";
const PHOTO_WALL_PENDING_ENTRY_MAX_AGE_MS = 60000;

function rememberPhotoWallPendingEntry(mode) {
  try {
    sessionStorage.setItem(
      PHOTO_WALL_PENDING_ENTRY_KEY,
      JSON.stringify({
        mode,
        activeId: state.activeId,
        photoWallAlbumId: state.photoWallAlbumId,
        masonryWallAlbumId: state.masonryWallAlbumId,
        filmrollWallAlbumId: state.filmrollWallAlbumId,
        mosaicWallAlbumId: state.mosaicWallAlbumId,
        at: Date.now(),
      }),
    );
  } catch {}
}

function readPhotoWallPendingEntry() {
  try {
    const pending = JSON.parse(
      sessionStorage.getItem(PHOTO_WALL_PENDING_ENTRY_KEY) || "null",
    );
    if (
      !pending ||
      !["wall", "library"].includes(pending.mode) ||
      !Number.isFinite(Number(pending.at)) ||
      Date.now() - Number(pending.at) > PHOTO_WALL_PENDING_ENTRY_MAX_AGE_MS
    ) {
      return null;
    }
    return pending;
  } catch {
    return null;
  }
}

function clearPhotoWallPendingEntry() {
  try {
    sessionStorage.removeItem(PHOTO_WALL_PENDING_ENTRY_KEY);
  } catch {}
}

function showPhotoWallLoading({ delay = 0 } = {}) {
  const layer = $("#photoWallLoading");
  if (!layer) return;
  window.clearTimeout(photoWallLoadingShowTimer);
  window.clearTimeout(photoWallLoadingHideTimer);
  photoWallLoadingShowTimer = 0;
  photoWallLoadingHideTimer = 0;
  layer.classList.remove("is-masonry-fade");
  const request = ++photoWallLoadingRequest;
  const reveal = () => {
    photoWallLoadingShowTimer = 0;
    if (request !== photoWallLoadingRequest) return;
    layer.hidden = false;
    document.body.classList.add("photo-wall-loading-active");
    requestAnimationFrame(() => {
      if (request === photoWallLoadingRequest && !layer.hidden) {
        hydrateLemniscateCurveLoaders();
        layer.classList.add("is-visible");
        restartLemniscateCurveLoader(layer);
      }
    });
  };
  /* 资料库通常能在一两帧内读出缓存，短暂遮住整窗反而像界面闪了一下。
     只有读取确实变慢时才显示载入层。 */
  if (delay > 0 && !layer.classList.contains("is-visible")) {
    photoWallLoadingShowTimer = window.setTimeout(reveal, delay);
    return;
  }
  reveal();
}

function hidePhotoWallLoading({ immediate = false, masonryFade = false } = {}) {
  const layer = $("#photoWallLoading");
  if (!layer) return;
  photoWallLoadingRequest += 1;
  window.clearTimeout(photoWallLoadingShowTimer);
  window.clearTimeout(photoWallLoadingHideTimer);
  photoWallLoadingShowTimer = 0;
  photoWallLoadingHideTimer = 0;
  layer.classList.toggle("is-masonry-fade", masonryFade);
  layer.classList.remove("is-visible");
  if (immediate) {
    disposeLemniscateCurveLoaders(layer);
    layer.hidden = true;
    document.body.classList.remove("photo-wall-loading-active");
    return;
  }
  photoWallLoadingHideTimer = window.setTimeout(() => {
    photoWallLoadingHideTimer = 0;
    if (!layer.classList.contains("is-visible")) {
      disposeLemniscateCurveLoaders(layer);
      layer.hidden = true;
      document.body.classList.remove("photo-wall-loading-active");
    }
  }, masonryFade ? 150 : PHOTO_WALL_LOADING_FADE_MS);
}

function clearPhotoWallEnterTimeout() {
  window.clearTimeout(photoWallEnterTimer);
  photoWallEnterTimer = 0;
}

function clearPhotoWallLoadWatchdog() {
  window.clearTimeout(photoWallLoadWatchdogTimer);
  photoWallLoadWatchdogTimer = 0;
}

function armPhotoWallLoadWatchdog() {
  clearPhotoWallLoadWatchdog();
  photoWallLoadWatchdogTimer = window.setTimeout(() => {
    photoWallLoadWatchdogTimer = 0;
    if (photoWallInitRetryAttempted) return;
    if (!state.photoWall || photoWallTransition !== "entering") return;
    if (!photoWallFrame?.isConnected) {
      mountPhotoWallApp();
    } else if (photoWallReady) {
      /* ready 已到达但没有进入 reveal-start，说明初始化消息没有完成处理。
         清掉去重标记后再发一次同一份数据。 */
      wallPayloads.delete(photoWallFrame);
      postPhotoWallData(photoWallFrame);
    } else {
      /* iframe 首轮导航或懒加载没有完成：换一个全新的 iframe 再试一次。 */
      unmountPhotoWallApp();
      mountPhotoWallApp();
    }
    photoWallInitRetryAttempted = true;
  }, PHOTO_WALL_LOAD_WATCHDOG_MS);
}

function armPhotoWallEnterTimeout() {
  clearPhotoWallEnterTimeout();
  photoWallEnterTimer = window.setTimeout(() => {
    photoWallEnterTimer = 0;
    if (!state.photoWall || photoWallTransition !== "entering") return;
    clearPhotoWallLoadWatchdog();
    clearPhotoWallPendingEntry();
    photoWallPlaybackOpenSeq += 1;
    unmountPhotoWallApp();
    releasePhotoWallBackdrop();
    const needsDeferredRender = pendingRenderAfterPhotoWall;
    pendingRenderAfterPhotoWall = false;
    state.photoWall = false;
    state.photoWallPlayback = null;
    photoWallTransition = "idle";
    hidePhotoWallLoading({ immediate: true });
    void flushPendingUpdate();
    scheduleOrdinarySurfaceRecovery({ force: needsDeferredRender });
    toast("照片墙载入超时，请重试");
  }, PHOTO_WALL_ENTER_TIMEOUT_MS);
}

async function resumePendingPhotoWallEntry() {
  const pending = readPhotoWallPendingEntry();
  if (!pending) return false;
  clearPhotoWallPendingEntry();
  if (pending.mode === "library") {
    await select("photoWall");
    return state.activeId === "photoWall";
  }
  try {
    if (pending.activeId === "photoWall") {
      state.activeId = "photoWall";
      await loadPhotoWallAlbums();
      const pendingAlbumId = (value) => {
        const id = Number(value);
        return Number.isInteger(id) && id > 0 ? id : null;
      };
      const tileAlbumId = pendingAlbumId(pending.photoWallAlbumId);
      const masonryAlbumId = pendingAlbumId(pending.masonryWallAlbumId);
      const filmrollAlbumId = pendingAlbumId(pending.filmrollWallAlbumId);
      const mosaicAlbumId = pendingAlbumId(pending.mosaicWallAlbumId);
      if (mosaicAlbumId != null) {
        return startMosaicWallPlayback("photos-some", [mosaicAlbumId]);
      }
      if (filmrollAlbumId != null) {
        return startFilmrollWallPlayback("photos-some", [filmrollAlbumId]);
      }
      if (masonryAlbumId != null) {
        return startMasonryWallPlayback("photos-some", [masonryAlbumId]);
      }
      return startPhotoWallPlayback(
        tileAlbumId != null ? "photos-some" : "photos-all",
        tileAlbumId != null ? [tileAlbumId] : null,
      );
    }
    const pendingId = Number(pending.activeId);
    if (Number.isInteger(pendingId) && albumById(pendingId)) {
      state.activeId = pendingId;
      await loadAlbum(pendingId, { quiet: true });
    } else if (pending.activeId === "library") {
      state.activeId = "library";
      await loadLibrary();
    } else {
      return false;
    }
    if (!photoWallCandidates().length) return false;
    setPhotoWall(true);
    return true;
  } catch {
    return false;
  }
}

function clearSelection() {
  state.selected.clear();
  state.selectedTrashAlbums.clear();
}

const ACTIVE_VIEW_KEY = "album-active-view";
const COLLECTION_SCROLL_KEY = "photo-collection-scroll-positions";
const readCollectionScrollPositions = () => {
  try {
    const value = JSON.parse(
      localStorage.getItem(COLLECTION_SCROLL_KEY) || "{}",
    );
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
};
const collectionScrollPositions = readCollectionScrollPositions();

function collectionScrollKey(id = state.activeId) {
  if (id !== "library" && typeof id !== "number") return "";
  return `${Number(state.activeRootId) || 0}:${id}`;
}

function rememberCollectionScroll(id = state.activeId) {
  const key = collectionScrollKey(id);
  const content = $("#content");
  if (!key || !content || content.hidden || isAlbumMapView?.()) return;
  collectionScrollPositions[key] = Math.max(0, content.scrollTop);
  try {
    localStorage.setItem(
      COLLECTION_SCROLL_KEY,
      JSON.stringify(collectionScrollPositions),
    );
  } catch {}
}

function restoreCollectionScroll(id = state.activeId) {
  const key = collectionScrollKey(id);
  const content = $("#content");
  if (!key || !content) return;
  const top = Math.max(0, Number(collectionScrollPositions[key]) || 0);
  const seq = navSelectionSeq;
  content.scrollTop = top;
  syncVirtualPhotoGridWindowNow();
  const applied = content.scrollTop;
  if (Math.abs(applied - top) < 1) return;
  requestAnimationFrame(() => {
    if (seq !== navSelectionSeq || collectionScrollKey() !== key ||
        $("#content") !== content || Math.abs(content.scrollTop - applied) >= 1) return;
    content.scrollTop = top;
    syncVirtualPhotoGridWindowNow();
  });
}

let collectionScrollPersistTimer = 0;
$("#content").addEventListener(
  "scroll",
  () => {
    scheduleProgressivePhotoGridFill();
    clearTimeout(collectionScrollPersistTimer);
    const key = collectionScrollKey();
    collectionScrollPersistTimer = setTimeout(() => {
      collectionScrollPersistTimer = 0;
      if (key === collectionScrollKey()) rememberCollectionScroll();
    }, 140);
  },
  { passive: true },
);
window.addEventListener("beforeunload", () => rememberCollectionScroll());

/* sessionStorage 只在当前这个应用窗口里有效：
   窗口内刷新会保留当前视图，关闭软件后重新启动则从「图库」开始。 */
const rememberActiveView = () =>
  sessionStorage.setItem(ACTIVE_VIEW_KEY, String(state.activeId));

/* 崩溃恢复快照：记录崩溃前所在视图，渲染进程重载后据此回到原视图，
   而不是掉回默认图库。每次 render 刷新，开销极小。 */
const LAST_VIEW_KEY = "fotora-last-view";
let pendingRecoverySnapshot = null;
let recoveryPlaybackSuppressed = false;
function snapshotCurrentView() {
  const targetLat = Number(locationAssignTarget?.lat);
  const targetLon = Number(locationAssignTarget?.lon);
  const hasTarget =
    Number.isFinite(targetLat) &&
    Number.isFinite(targetLon) &&
    targetLat >= -90 &&
    targetLat <= 90 &&
    targetLon >= -180 &&
    targetLon <= 180;
  const slideshowState = window.albumSlideshow?.getState?.();
  const photoWallPlayback = state.photoWall
    ? {
        wallKind: state.photoWallPlayback?.wallKind || "tile",
        mode: state.photoWallPlayback?.mode || "photos",
        albumIds: (state.photoWallPlayback?.albums || [])
          .map((album) => Number(album?.id))
          .filter((id) => Number.isInteger(id) && id > 0),
        currentAlbumId: Number(state.photoWallPlayback?.currentAlbumId) || null,
      }
    : null;
  const value = JSON.stringify({
    activeId: state.activeId,
    locationSubview: state.locationSubview,
    albumMapOpen: state.albumMapOpen,
    albumMapAssignMode: state.albumMapOpen && state.albumMapAssignMode,
    albumMapItemIds: state.albumMapOpen
      ? state.albumMapItems
          .map((item) => Number(item?.id))
          .filter((id) => Number.isInteger(id) && id > 0)
      : [],
    albumMapSelectedId:
      state.albumMapOpen && state.albumMapAssignMode
        ? Number(albumMapSelectedId) || null
        : null,
    albumMapReturnScroll: state.albumMapOpen
      ? Math.max(0, Number(state.albumMapReturnScroll) || 0)
      : 0,
    albumMapReturnFilmstrip:
      state.albumMapOpen && state.albumMapReturnFilmstrip
        ? {
            enabled: state.albumMapReturnFilmstrip.enabled === true,
            zoom: Number(state.albumMapReturnFilmstrip.zoom) || 1,
            panX: Number(state.albumMapReturnFilmstrip.panX) || 0,
            panY: Number(state.albumMapReturnFilmstrip.panY) || 0,
            rotation: Number(state.albumMapReturnFilmstrip.rotation) || 0,
          }
        : null,
    locationAssignTarget: hasTarget ? { lat: targetLat, lon: targetLon } : null,
    locationAssignSavedIds:
      state.albumMapOpen && state.albumMapAssignMode
        ? [...locationAssignSavedIds]
        : [],
    photoWallPlayback,
    slideshow:
      slideshowState?.active === true
        ? {
            active: true,
            paused:
              slideshowState.paused === true || slideshowState.ended === true,
            ended: slideshowState.ended === true,
            sceneIndex: Number(slideshowState.sceneIndex) || 0,
            currentPhotoId: Number(slideshowState.currentPhotoId) || null,
            title: String(slideshowState.title || "").slice(0, 120),
          }
        : null,
  });
  /* sessionStorage 足够快，但渲染进程硬崩溃时可能来不及落盘，甚至会一起
     丢失。再写一份 localStorage，确保崩溃后的自动重载仍能回到原视图。 */
  for (const storage of [sessionStorage, localStorage]) {
    try {
      storage.setItem(LAST_VIEW_KEY, value);
    } catch {}
  }
}

window.addEventListener("fotora:slideshow-state-change", (event) => {
  const active = event.detail?.active === true;
  setContextMapPrewarmSuspended(active || state.photoWall);
  if (active) thumbClearDecodePool();
  else if (!state.photoWall) {
    resumeContextMapPrewarmIfPossible();
    scheduleOrdinarySurfaceRecovery({ delay: 240 });
  }
  snapshotCurrentView();
});

function readLastViewSnapshot() {
  for (const storage of [sessionStorage, localStorage]) {
    try {
      const parsed = JSON.parse(storage.getItem(LAST_VIEW_KEY) || "null");
      if (parsed && typeof parsed === "object") return parsed;
    } catch {}
  }
  return null;
}

/* 兜底的全局版本号：没有单项版本信息的旧数据才用它。
   网格和相簿封面各自带自己的版本，移动照片时不会整片换 URL。 */
const thumbVersion = () => state.coverEpoch || state.scan?.finishedAt || 0;
const thumbUrlAt = (id, size = 400, fit = "cover", version = thumbVersion()) =>
  `/api/thumb/${id}?size=${size}${fit === "inside" ? "&fit=inside" : ""}&v=${version}`;
/* 网格里的照片按自己的修改时间和大小版本化：移动别的照片时，
   剩下的照片 URL 不变，不会整片闪空。根文件夹的 addedAt 用来防换库后 id 复用。 */
const itemThumbVersion = (item) => {
  const root = state.roots.find(
    (entry) => Number(entry.id) === Number(item?.rootId),
  );
  return `${Number(root?.addedAt) || 0}-${Number(item?.mtime) || 0}-${Number(item?.size) || 0}-${Number(item?.editRevision) || 0}-${Number(item?.videoPosterRevision) || 0}-${Number(item?.orientation) || 1}`;
};
const itemThumbUrl = (item, size = 400, fit = "inside") =>
  thumbUrlAt(item.id, size, fit, itemThumbVersion(item));
const filmrollWallThumbUrl = (item, size = 900) => {
  const crop = item?.filmrollCrop || {};
  const version = [
    crop.ratioKey || "",
    crop.updatedAt || 0,
    crop.anchor || "center",
    itemThumbVersion(item),
  ].join("-");
  return `/api/filmroll-wall/thumb/${item.id}?size=${size}&v=${encodeURIComponent(
    version,
  )}`;
};
const mosaicWallThumbUrl = (item, size = 1200) => {
  const crop = item?.mosaicCrop || {};
  const version = [
    crop.ratioKey || "",
    crop.updatedAt || 0,
    crop.anchor || "center",
    itemThumbVersion(item),
  ].join("-");
  return `/api/mosaic-wall/thumb/${item.id}?size=${size}&v=${encodeURIComponent(
    version,
  )}`;
};
const mosaicWallDataCache = new Map();
const mosaicWallDataRequests = new Map();
const mosaicWallSeedCache = new Map();
const mosaicWallWarmThumbs = new Set();
let mosaicWallWarmQueue = [];
let mosaicWallWarmActive = 0;
const MOSAIC_WALL_THUMB_SIZE = 1000;
const MOSAIC_WALL_WARM_CONCURRENCY = 8;

function mosaicWallCacheKey(albumIds = null) {
  const scope = albumIds
    ? [...albumIds]
        .map(Number)
        .sort((first, second) => first - second)
        .join(",")
    : "all";
  return `${state.activeRootId || 0}:${scope}`;
}

function mosaicWallSeedFor(albumIds = null) {
  const normalized = albumIds?.length ? [...albumIds].map(Number) : null;
  const key = mosaicWallCacheKey(normalized);
  if (mosaicWallSeedCache.has(key)) return mosaicWallSeedCache.get(key);
  const seed = randomPhotoWallSeed();
  if (mosaicWallSeedCache.size >= 32 && !mosaicWallSeedCache.has(key)) {
    mosaicWallSeedCache.delete(mosaicWallSeedCache.keys().next().value);
  }
  mosaicWallSeedCache.set(key, seed);
  return seed;
}

function pumpMosaicWallWarmQueue() {
  while (
    mosaicWallWarmActive < MOSAIC_WALL_WARM_CONCURRENCY &&
    mosaicWallWarmQueue.length
  ) {
    const url = mosaicWallWarmQueue.shift();
    if (!url || mosaicWallWarmThumbs.has(url)) continue;
    mosaicWallWarmActive += 1;
    const image = new Image();
    image.decoding = "async";
    const finish = () => {
      image.onload = image.onerror = null;
      if (image.naturalWidth) mosaicWallWarmThumbs.add(url);
      if (mosaicWallWarmThumbs.size > 512)
        mosaicWallWarmThumbs.delete(mosaicWallWarmThumbs.values().next().value);
      mosaicWallWarmActive = Math.max(0, mosaicWallWarmActive - 1);
      pumpMosaicWallWarmQueue();
    };
    image.onload = finish;
    image.onerror = finish;
    image.src = url;
  }
}

function warmMosaicWallThumbnails(items) {
  const urls = [
    ...new Set(
      (items || [])
        .map((item) => mosaicWallThumbUrl(item, MOSAIC_WALL_THUMB_SIZE))
        .filter(Boolean),
    ),
  ];
  mosaicWallWarmQueue.push(
    ...urls.filter((url) => !mosaicWallWarmThumbs.has(url)),
  );
  pumpMosaicWallWarmQueue();
}

async function loadMosaicWallData(albumIds = null) {
  const normalized = albumIds?.length ? [...albumIds].map(Number) : null;
  const key = mosaicWallCacheKey(normalized) + "@" + lastRev;
  if (mosaicWallDataCache.has(key)) {
    return mosaicWallDataCache.get(key);
  }
  if (mosaicWallDataRequests.has(key)) {
    return mosaicWallDataRequests.get(key);
  }
  const query = normalized
    ? `?albums=${[...new Set(normalized)].join(",")}`
    : "";
  const request = api(`/api/mosaic-wall/photos${query}`)
    .then((data) => {
      if (mosaicWallDataRequests.get(key) !== request) return data;
      while (mosaicWallDataCache.size >= 4)
        mosaicWallDataCache.delete(mosaicWallDataCache.keys().next().value);
      mosaicWallDataCache.set(key, data);
      return data;
    })
    .finally(() => {
      if (mosaicWallDataRequests.get(key) === request) mosaicWallDataRequests.delete(key);
    });
  mosaicWallDataRequests.set(key, request);
  return request;
}
const photoWallCropForItem = (item) =>
  item?.photoWallCropX != null && item?.photoWallCropY != null
    ? {
        x: Number(item.photoWallCropX),
        y: Number(item.photoWallCropY),
        size: Number(item.photoWallCropSize) || 1,
        updatedAt: Number(item.photoWallCropUpdatedAt) || 0,
      }
    : { x: 0.5, y: 0.5, size: 1, updatedAt: 0 };
const photoWallThumbUrl = (item, size = 600) => {
  const crop = photoWallCropForItem(item);
  return `/api/photo-wall/thumb/${item.id}?size=${size}&v=${encodeURIComponent(
    `${itemThumbVersion(item)}-${crop.updatedAt}`,
  )}`;
};
const isLivePhoto = (item) =>
  item?.kind === "photo" && Number(item.liveVideoId) > 0;
const liveVideoId = (item) =>
  isLivePhoto(item) ? Number(item.liveVideoId) : 0;
const viewItemUrl = (item) =>
  `/api/view/${item.id}?v=${encodeURIComponent(itemThumbVersion(item))}`;
// Keep export, editing and the filmstrip on their original URLs.
function viewerScreenUrl(item) {
  if (Number(item.editRevision) > 0 || !/\.(jpe?g|jfif)$/i.test(item.path || item.name))
    return viewItemUrl(item);
  const edge = Math.max(innerWidth, innerHeight) * (devicePixelRatio || 1);
  const size = edge <= 1600 ? 1600 : edge <= 2560 ? 2560 : 3840;
  const pixels = Math.max(item.width, item.height);
  if (edge > size || (pixels ? pixels <= size * 1.35 : item.size < 1024 * 1024))
    return viewItemUrl(item);
  return "/api/screen/" + item.id + "?size=" + size + "&v=" + encodeURIComponent(itemThumbVersion(item));
}

function requestViewerDetail() {
  const item = state.items[viewerIndex];
  const image = $("#viewerPhoto > img");
  if (!item || Number(item.editRevision) > 0 || !image?.naturalWidth || image.dataset.detail) return;
  const raw = /\.(nef|nrw|dng|cr[23w]|arw|srf|sr2|raf|orf|rw2|raw|rwl|pef|srw|3fr|fff|iiq|mos|mef|x3f|kdc|dcr|mrw|erf|bay|cap|dcs|ptx)$/i.test(item.path || item.name);
  if (!raw && !image.getAttribute("src")?.includes("/api/screen/")) return;
  const target = raw ? viewItemUrl(item).replace("/api/view/", "/api/develop/") : viewItemUrl(item);
  const detail = new Image();
  image.dataset.detail = "pending";
  detail.decoding = "async";
  detail.src = target;
  detail.decode().then(() => {
    if (!image.isConnected || state.items[viewerIndex]?.id !== item.id ||
        image !== $("#viewerPhoto > img") || viewerZoom <= 1.001) {
      delete image.dataset.detail;
      return;
    }
    image.dataset.detail = "ready";
    image.addEventListener("load", () => {
      if (!image.isConnected) return;
      syncActiveViewerImageBytes(image);
      fitViewerImageToStage(image);
    }, {once:true});
    image.src = target;
  }).catch(() => { delete image.dataset.detail; });
}

const itemActionIds = (items) => [
  ...new Set(
    (items || []).flatMap((item) => {
      const ids = [Number(item.id)];
      const companion = liveVideoId(item);
      if (companion) ids.push(companion);
      return ids.filter((id) => Number.isInteger(id) && id > 0);
    }),
  ),
];
const itemActionIdsFromIds = (ids) => {
  const known = new Map();
  for (const item of [
    ...state.items,
    ...state.albumItems,
    ...state.albumItemsRaw,
  ]) {
    if (item?.id != null) known.set(Number(item.id), item);
  }
  const result = itemActionIds(
    (ids || []).map((id) => known.get(Number(id))).filter(Boolean),
  );
  for (const id of ids || []) {
    const number = Number(id);
    if (Number.isInteger(number) && number > 0 && !result.includes(number))
      result.push(number);
  }
  return result;
};
const coverThumbUrl = (id, size = 400, version = "") =>
  thumbUrlAt(id, size, "cover", version || thumbVersion());
const openingPosterUrl = (item, version = thumbVersion()) => {
  const id = typeof item === "object" && item ? item.id : item;
  /* 开场封面也按视频内容版本化。只带全局 coverEpoch 时，服务端缓存
     被重建但版本号没变，浏览器仍会继续使用同一 URL 的旧封面。 */
  const sourceVersion =
    item && typeof item === "object"
      ? `${item.mtime || item.taken_at || item.size || 0}-${Number(item.videoPosterRevision) || 0}`
      : 0;
  return `/api/opening/${id}?v=${version}-${sourceVersion}`;
};
const fileUrl = (itemOrId) => {
  const id = typeof itemOrId === "object" ? itemOrId?.id : itemOrId;
  const item =
    typeof itemOrId === "object"
      ? itemOrId
      : state.items.find((entry) => Number(entry.id) === Number(itemOrId));
  const version = item
    ? `${Number(item.mtime) || 0}-${Number(item.size) || 0}-${Number(item.editRevision) || 0}`
    : thumbVersion();
  return `/api/file/${id}?v=${version}`;
};
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

async function api(path, opts) {
  const headers = new Headers(opts?.headers || {});
  if (opts?.body != null && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const res = await fetch(path, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      data.error ||
      (uiLanguageIsEnglish()
        ? `Request failed (${res.status})`
        : `请求失败（${res.status}）`);
    throw new Error(readableError(message));
  }
  if(opts?.method==='POST') notifyChange(path,data,opts);
  return data;
}

let interruptedRootNotice = null;
function applyState(payload) {
  if (payload.scan?.phase !== "interrupted" || interruptedRootNotice !== payload.activeRootId) {
    $("#notice-resume")?.remove();
    interruptedRootNotice=null;
  }
  if (payload.scan?.phase === "interrupted" && interruptedRootNotice !== payload.activeRootId) {
    interruptedRootNotice = payload.activeRootId;
    const root=payload.roots.find(r=>r.id===payload.activeRootId);
    if(root) notice("resume",tr("上次导入中断 · ","Import interrupted · ")+root.name,
      [[tr("继续导入","Resume"),()=>pickFolder(root.path)]],0);
  }
  state.roots = payload.roots || [];
  state.activeRootId =
    payload.activeRootId == null ? null : Number(payload.activeRootId);
  state.albums = payload.albums || [];
  state.revision = Number(payload.revision) || 0;
  state.scan = payload.scan || null;
  state.coverEpoch = payload.coverEpoch || 0;
  state.folderPrompts = payload.folderPrompts || [];
  state.trashCount = payload.trashCount || 0;
  state.favoriteCount = Number(payload.favoriteCount) || 0;
}

const activeRootEntry = () =>
  state.roots.find((root) => Number(root.id) === Number(state.activeRootId)) ||
  state.roots[0] ||
  null;

function activeLibraryIsBrowsable() {
  return Boolean(
    state.activeRootId != null &&
    state.roots.some((root) => Number(root.id) === Number(state.activeRootId)),
  );
}

function ensureActiveLibraryFeature() {
  if (activeLibraryIsBrowsable()) return true;
  closeMenu();
  toast(
    state.rootImport || pendingImportedRootActivation
      ? "图库正在导入，完成后再使用这个功能"
      : "请先导入一个图库",
  );
  return false;
}

/* 图库与相簿的 DOM / 数据缓存必须带当前根目录身份。
   两个图库的 revision 或照片 ID 恰好相同时，也不能互相命中缓存。 */
function activeRootCacheKey() {
  const root = activeRootEntry();
  if (!root) return "none";
  return `${Number(root.id) || 0}:${Number(root.addedAt) || 0}`;
}

function resetPhotoWallLibraryState() {
  state.photoWallAlbums = [];
  state.photoWallAlbumId = null;
  state.photoWallPlayback = null;
  state.photoWallSelectedAlbums.clear();
  state.photoWallSelectMode = null;
  state.masonryWallAlbums = [];
  state.masonryWallAlbumId = null;
  state.masonryWallSelectedAlbums.clear();
  state.masonryWallSelectMode = null;
  state.filmrollWallAlbums = [];
  state.filmrollWallAlbumId = null;
  state.filmrollWallSelectedAlbums.clear();
  state.filmrollWallSelectMode = null;
  state.mosaicWallAlbums = [];
  state.mosaicWallAlbumId = null;
  state.mosaicWallSelectedAlbums.clear();
  state.mosaicWallSelectMode = null;
  photoWallAlbumConfirmBusy = false;
}

const albumById = (id) => state.albums.find((a) => a.id === Number(id));
const compareAlbumOrder = (x, y) => {
  const xUnfiled = !!x.isUnfiled || !!x.isRoot;
  const yUnfiled = !!y.isUnfiled || !!y.isRoot;
  /* 根文件夹里的直属项目显示成「未归档」，永远排在普通相簿后面。 */
  if (xUnfiled !== yUnfiled) return xUnfiled ? 1 : -1;
  const xo = x.sortOrder == null ? null : Number(x.sortOrder);
  const yo = y.sortOrder == null ? null : Number(y.sortOrder);
  if (xo != null || yo != null) {
    if (xo == null) return 1;
    if (yo == null) return -1;
    if (xo !== yo) return xo - yo;
  }
  return collator.compare(x.name, y.name);
};
const childrenOf = (id) =>
  state.albums.filter((a) => a.parentId === id).sort(compareAlbumOrder);
const kidsOf = (id) => childrenOf(id);
const topAlbumsOf = (rootId) =>
  state.albums
    .filter((a) => a.rootId === rootId && a.parentId === null)
    .sort(compareAlbumOrder);
const isUnfiledAlbum = (album) =>
  !!album?.isUnfiled || album?.kind === "unfiled" || !!album?.isRoot;
const albumDisplayName = (album) => {
  if (!isUnfiledAlbum(album)) return album?.name || "";
  return interfaceDisplayName("unfiled");
};
const isAlbumMapView = () =>
  Boolean(
    state.albumMapOpen &&
    (state.activeId === "library" ||
      (typeof state.activeId === "number" && albumById(state.activeId))),
  );
const visibleTopAlbumsOf = (rootId) =>
  topAlbumsOf(rootId).filter(
    (album) => !isUnfiledAlbum(album) || (showUnfiledCard && album.count > 0),
  );
const visibleAlbumCardsOf = (rootId) =>
  topAlbumsOf(rootId).filter((album) => !isUnfiledAlbum(album));

/* 筛选只属于当前一次集合浏览。布局和排序是长期偏好，
   进入其他视图再回来时不能与筛选一起被清掉。 */
function resetTransientAlbumFilters() {
  state.filterKind = "all";
  state.typeKind = "all";
  state.deviceKind = "all";
  state.locationFilter = "all";
  state.extensionFilter = null;
}

function fallbackToAllAlbums() {
  state.activeId = "all";
  state.album = null;
  state.items = [];
  state.albumItems = [];
  state.albumItemsRaw = [];
  state.albumMapOpen = false;
  state.albumMapAssignMode = false;
  state.albumMapItems = [];
  state.albumMapReturnFilmstrip = null;
  resetTransientAlbumFilters();
  state.zoomAnchorId = null;
  /* 档位只属于刚刚离开的那次浏览。 */
  resetGalleryZoomForViewChange();
  rememberActiveView();
}

/* 设置页写入全局默认；右上角布局菜单只覆盖当前图库或相簿。
   临时覆盖在当前运行期间保留，重新打开软件后回到全局默认。 */
const ratioViewKey = () =>
  `${state.activeRootId == null ? "" : state.activeRootId}:${state.activeId}`;
function defaultPhotoStyle() {
  if (photoLayoutMode === "justified" || photoLayoutMode === "masonry") {
    return photoLayoutMode;
  }
  return defaultOriginalRatio ? "original" : "square";
}
function activePhotoStyle() {
  return state.photoStyleOverrides.get(ratioViewKey()) || defaultPhotoStyle();
}
const GALLERY_ZOOM_MIN = 0;
const GALLERY_STANDARD_ZOOM = 4;
const GALLERY_GRID_THUMB_SIZE = 192;
const GALLERY_GRID_DETAIL_SIZE = 400;
const GALLERY_BLANK_IMAGE =
  "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=";
const GALLERY_LOW_RES_THUMB_SIZE = 48;
const GALLERY_ATLAS_PAGE_SIZE = 64;
const GALLERY_ATLAS_COLUMNS = 8;
const GALLERY_ATLAS_CELL_SIZE = 48;
const GALLERY_ATLAS_FORMAT_VERSION = 3;
const GALLERY_ATLAS_TIMEOUT_MS = 1800;
const GALLERY_ATLAS_WARM_DELAY_MS = 60;
const GALLERY_ATLAS_WARM_IDLE_MS = 1000;
const GALLERY_ATLAS_WARM_CONCURRENCY = 4;
const GALLERY_ATLAS_WARM_AHEAD_PAGES = 3;
const GALLERY_ATLAS_WARM_BEHIND_PAGES = 2;
const GALLERY_LOW_RES_FALLBACK_SPAN = 120;
const GALLERY_ZOOM_MAX = 5;
const GALLERY_LEVEL_SCALE = Object.freeze({
  0: 0.16,
  1: 0.32,
  2: 0.46,
  3: 0.64,
  4: 1,
  5: 1.55,
});
const clampGalleryZoom = (level) =>
  Math.max(GALLERY_ZOOM_MIN, Math.min(GALLERY_ZOOM_MAX, level));
/* 与 Lap 的核心相同：普通缩放和四种布局都复用同一张轻量网格图。
   从标准档开始再叠一层 400px 细节图，图层可以被复用，但底层 img.src
   永远不变。这样缩放、布局切换和返回都不会把整屏照片重新加载一遍。 */
function galleryThumbSizeForZoom() {
  return GALLERY_GRID_THUMB_SIZE;
}
const isOriginalRatio = () =>
  state.photoZoom >= GALLERY_STANDARD_ZOOM && activePhotoStyle() === "original";
const galleryZoomClasses = () => {
  const level = clampGalleryZoom(state.photoZoom);
  return ` gallery-zoom-${level}${
    level < GALLERY_STANDARD_ZOOM ? " gallery-square" : ""
  }`;
};
const canZoomGallery = () => {
  if (state.copyTarget || state.photoWall || state.filmstrip) return false;
  return (
    (state.activeId === "library" ||
      (state.activeId === "locations" && state.locationSubview !== "map") ||
      !!albumById(state.activeId)) &&
    state.items.length > 0
  );
};

/* ---------------------- 照片网格布局 ---------------------- */

const PHOTO_LAYOUT_GAP = 5;
const PHOTO_GRID_FLIP_MS = 320;
const PHOTO_GRID_FLIP_EASE = "cubic-bezier(0.22, 0.78, 0.28, 1.09)";
const PHOTO_GRID_FLIP_MARGIN_PX = 180;
const PHOTO_GRID_INSTANT_CLASS = "photo-grid-layout-instant";
const VIRTUAL_PHOTO_GRID_MIN_ITEMS = 160;
const VIRTUAL_PHOTO_GRID_OVERSCAN_MIN_PX = 120;
const VIRTUAL_PHOTO_GRID_OVERSCAN_MAX_PX = 460;
/* 滚动方向的背后多留一段：往回翻一点点时格子还没被回收，画面原样还在。
   多留就是多养几张解码好的位图，所以按当前档位的单格成本折算成行数，
   再套一个像素总上限 —— 小图档几乎不要钱，大图档自动收回来。 */
const VIRTUAL_PHOTO_GRID_TRAIL_BUDGET_BYTES = 24 * 1024 * 1024;
const VIRTUAL_PHOTO_GRID_TRAIL_MAX_PX = 1200;
const VIRTUAL_PHOTO_GRID_TRAIL_MAX_ROWS = 4;
let galleryScrollTrailDirection = 1;
let galleryScrollTrailLastTop = 0;
let photoGridLayoutFrame = 0;
let photoGridLastWidth = -1;
let photoGridLayoutSuspended = false;
let photoGridInstantSeq = 0;
let virtualPhotoGridWindowFrame = 0;
const virtualPhotoGridLayouts = new WeakMap();
const virtualPhotoGridTileMaps = new WeakMap();
const virtualPhotoGridLayoutCache = new WeakMap();
const VIRTUAL_PHOTO_GRID_LAYOUT_CACHE_LIMIT = 18;
const photoGridFlipByTile = new WeakMap();
const photoGridFlipMotions = new Set();

function photoLayoutGrids() {
  return [...document.querySelectorAll("#content .photo-grid")].filter(
    (grid) => !grid.classList.contains("photo-wall-library-photo-grid"),
  );
}

function stopPhotoGridFlip(motion) {
  if (!motion) return;
  photoGridFlipMotions.delete(motion);
  if (photoGridFlipByTile.get(motion.tile) === motion) {
    photoGridFlipByTile.delete(motion.tile);
    motion.tile?.classList.remove("is-photo-grid-flipping");
  }
  for (const layer of motion.layers || []) layer.cancel();
  motion.animation?.cancel();
}

function stopAllPhotoGridFlips() {
  for (const motion of [...photoGridFlipMotions]) stopPhotoGridFlip(motion);
}

// 外框可分别改变宽高，画面按原比例缩放。用同一进度反算内层补偿，
// 在缩小较快的区间加密采样，播放期间无需 JS 逐帧读取布局。
function photoCropFrames(sx, sy, mx, my) {
  const change = Math.max(Math.abs(mx / sx - 1), Math.abs(my / sy - 1));
  if (change < 0.001) return null;
  const frames = [];
  const sample = (t) => ({
    t,
    x: (mx + (1 - mx) * t) / (sx + (1 - sx) * t),
    y: (my + (1 - my) * t) / (sy + (1 - sy) * t),
  });
  // 仅在直线插值误差超过 0.2% 的区间继续细分。
  function append(a, b, depth) {
    const mid = sample((a.t + b.t) / 2);
    if (depth < 7 && (Math.abs((a.x + b.x) / (2 * mid.x) - 1) > 0.002 ||
        Math.abs((a.y + b.y) / (2 * mid.y) - 1) > 0.002)) {
      append(a, mid, depth + 1);
      append(mid, b, depth + 1);
      return;
    }
    frames.push({ offset: a.t, scale: a.x + " " + a.y });
  }
  append(sample(0), sample(1), 0);
  frames.push({ offset: 1, scale: "1 1" });
  return frames;
}

function animatePhotoTileFlip(
  tile,
  fromRect,
  toRect,
  { duration = PHOTO_GRID_FLIP_MS } = {},
) {
  if (
    !tile?.isConnected ||
    !fromRect ||
    !toRect?.width ||
    !toRect?.height ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return null;
  }
  const scaleX = fromRect.width / toRect.width;
  const scaleY = fromRect.height / toRect.height;
  const translateX =
    fromRect.left - toRect.left - (toRect.width * (1 - scaleX)) / 2;
  const translateY =
    fromRect.top - toRect.top - (toRect.height * (1 - scaleY)) / 2;
  const previous = photoGridFlipByTile.get(tile);
  if (previous) stopPhotoGridFlip(previous);
  const media = fromRect.media;
  const end = toRect.media;
  const frames = media?.width && media.height && end?.width && end.height
    ? photoCropFrames(scaleX, scaleY, media.width / end.width, media.height / end.height)
    : null;
  if (
    !frames &&
    Math.abs(translateX) < 0.5 &&
    Math.abs(translateY) < 0.5 &&
    Math.abs(scaleX - 1) < 0.002 &&
    Math.abs(scaleY - 1) < 0.002
  ) {
    return null;
  }

  // 大幅缩小时，外框越过终点会放大窄边误差。同步限制两层的过冲。
  const easing = frames && Math.max(scaleX, scaleY, media.width / end.width,
    media.height / end.height) > 3
    ? "cubic-bezier(0.22, 0.78, 0.28, 1)"
    : PHOTO_GRID_FLIP_EASE;
  const motion = { tile, animation: null };
  motion.animation = tile.animate(
    [
      {
        translate: `${translateX.toFixed(3)}px ${translateY.toFixed(3)}px`,
        scale: `${scaleX.toFixed(5)} ${scaleY.toFixed(5)}`,
      },
      { translate: "0px 0px", scale: "1 1" },
    ],
    {
      duration,
      easing,
    },
  );
  if (frames) {
    motion.layers = [];
    for (const img of tile.querySelectorAll(".crop > img:not(.gallery-thumb-l0)")) {
      motion.layers.push(img.animate(frames, { duration, easing }));
    }
  }
  photoGridFlipByTile.set(tile, motion);
  photoGridFlipMotions.add(motion);
  tile.classList.add("is-photo-grid-flipping");
  const settle = () => stopPhotoGridFlip(motion);
  motion.animation.finished.then(settle, settle);
  return motion.animation;
}

function setPhotoGridLayoutInstant(instant) {
  const seq = ++photoGridInstantSeq;
  const grids = photoLayoutGrids();
  for (const grid of grids) {
    grid.classList.toggle(PHOTO_GRID_INSTANT_CLASS, instant);
  }
  if (!instant) return;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (seq !== photoGridInstantSeq) return;
      for (const grid of grids) {
        grid.classList.remove(PHOTO_GRID_INSTANT_CLASS);
      }
    });
  });
}

/* 原始比例保留固定方格作为排版槽位，照片在槽位内按自身比例显示。
   格子周围的空间属于原始比例模式本身；空白页问题必须从图片加载/
   缩略图状态修复，不能通过替换整个布局来掩盖。 */
function effectivePhotoLayoutMode() {
  if (state.photoZoom < GALLERY_STANDARD_ZOOM) return "tile";
  const style = activePhotoStyle();
  return style === "original" || style === "square" ? "tile" : style;
}

function syncPhotoGridLayoutClasses() {
  const effectiveMode = effectivePhotoLayoutMode();
  const originalRatio = isOriginalRatio();
  const content = $("#content");
  if (content) {
    content.classList.toggle("original", originalRatio);
    for (const mode of PHOTO_LAYOUT_MODES) {
      content.classList.toggle(
        `photo-layout-${mode.id}`,
        mode.id === effectiveMode,
      );
    }
  }
  for (const grid of photoLayoutGrids()) {
    grid.classList.toggle("original", originalRatio);
    for (const mode of PHOTO_LAYOUT_MODES) {
      grid.classList.toggle(
        `photo-layout-${mode.id}`,
        mode.id === effectiveMode,
      );
    }
  }
}

function photoLayoutTargetSize(grid) {
  const style = getComputedStyle(grid);
  const baseSize =
    parseFloat(style.getPropertyValue("--photo-tile-base")) || 190;
  const level = clampGalleryZoom(state.photoZoom);
  /* 手势预览、CSS 档位和虚拟网格必须使用同一张倍率表。三处各写一套时，
     预览结束会从 0.16 跳到 0.10 这类不同尺寸，看起来像重排后又缩了一下。 */
  const scale = GALLERY_LEVEL_SCALE[level];
  return Math.max(1, baseSize * scale);
}

function photoLayoutGap(grid) {
  const value = parseFloat(
    getComputedStyle(grid).getPropertyValue("--photo-grid-current-gap"),
  );
  return Number.isFinite(value) ? Math.max(0, value) : PHOTO_LAYOUT_GAP;
}

/* 无缝档（缩到正方形的四档）读的是 --gallery-seam-bleed：格子为了盖住
   亚像素接缝要互相压住的宽度。其余两档为 0，等于不生效。跟 photoLayoutGap
   一样从计算样式里取，CSS 改了这里自动跟上。 */
function photoLayoutSeamBleed(grid) {
  const value = parseFloat(
    getComputedStyle(grid).getPropertyValue("--gallery-seam-bleed"),
  );
  return Number.isFinite(value) ? Math.max(0, value) : 0;
}

/* JS 布局（虚拟窗口的大图库，以及原始比例 / 瀑布流）把格子按算好的盒子
   绝对定位，间隔归零后相邻两格正好共用一条落在像素中间的边，两边抗锯齿
   会把背景混进去，拼成一条发丝细缝。这里让每个盒子朝右、朝下各多长 bleed
   像素（左上角不动），后画的格子把这条边整个盖住——和 CSS 网格那套负
   margin 的做法一致。bleed 为 0 时原样返回，不做任何改动。 */
function growPhotoBoxesForSeam(boxes, bleed) {
  if (!(bleed > 0) || !Array.isArray(boxes)) return boxes;
  for (const box of boxes) {
    box.width += bleed;
    box.height += bleed;
  }
  return boxes;
}

function photoAspect(item, tile) {
  const width = Number(item?.width);
  const height = Number(item?.height);
  const fallback = Number(tile?.style.getPropertyValue("--ar")) || 1;
  const ratio = width > 0 && height > 0 ? width / height : fallback;
  return Math.max(0.08, Math.min(12, Number.isFinite(ratio) ? ratio : 1));
}

/* 行内布局：先按同一目标高度估宽，再比较“提前换行”和“带上这张再换行”
   哪种更接近目标高度。完整行最终拉到容器宽度，最后一行不强行放大。 */
function justifiedPhotoBoxes(
  entries,
  width,
  targetSize,
  gap = PHOTO_LAYOUT_GAP,
) {
  const boxes = [];
  let row = [];
  let rowAspect = 0;
  let rowWidth = 0;
  let y = 0;

  const flush = (isLastRow) => {
    if (!row.length) return;
    const available = Math.max(1, width - gap * (row.length - 1));
    const rowHeight = isLastRow
      ? Math.min(targetSize, available / rowAspect)
      : available / rowAspect;
    let x = 0;
    for (const entry of row) {
      const itemWidth = rowHeight * entry.aspect;
      boxes.push({
        index: entry.index,
        x,
        y,
        width: itemWidth,
        height: rowHeight,
      });
      x += itemWidth + gap;
    }
    y += rowHeight + gap;
    row = [];
    rowAspect = 0;
    rowWidth = 0;
  };

  for (const entry of entries) {
    const nextWidth =
      rowWidth + (row.length ? gap : 0) + entry.aspect * targetSize;
    if (row.length && nextWidth > width) {
      const heightBefore =
        Math.max(1, width - gap * (row.length - 1)) / rowAspect;
      const heightAfter =
        Math.max(1, width - gap * row.length) / (rowAspect + entry.aspect);
      if (
        Math.abs(heightBefore - targetSize) < Math.abs(heightAfter - targetSize)
      ) {
        flush(false);
        row.push(entry);
        rowAspect = entry.aspect;
        rowWidth = entry.aspect * targetSize;
      } else {
        row.push(entry);
        rowAspect += entry.aspect;
        flush(false);
      }
    } else {
      row.push(entry);
      rowAspect += entry.aspect;
      rowWidth = nextWidth;
    }
  }
  flush(true);
  return {
    boxes,
    height: boxes.length ? Math.max(0, y - gap) : 0,
  };
}

/* 等宽成列固定列宽，每一项保持自己的宽高比，放进当前最矮的一列。 */
function masonryPhotoBoxes(
  entries,
  width,
  targetWidth,
  gap = PHOTO_LAYOUT_GAP,
) {
  const columns = Math.max(
    1,
    Math.floor((width + gap) / Math.max(1, targetWidth + gap)),
  );
  const columnWidth = Math.max(1, (width - gap * (columns - 1)) / columns);
  const heights = new Array(columns).fill(0);
  const boxes = entries.map((entry) => {
    let column = 0;
    for (let i = 1; i < columns; i += 1) {
      if (heights[i] < heights[column]) column = i;
    }
    const itemHeight = columnWidth / entry.aspect;
    const box = {
      index: entry.index,
      x: column * (columnWidth + gap),
      y: heights[column],
      width: columnWidth,
      height: itemHeight,
    };
    heights[column] += itemHeight + gap;
    return box;
  });
  return {
    boxes,
    height: boxes.length ? Math.max(...heights) - gap : 0,
  };
}

function tilePhotoBoxes(entries, width, targetSize, gap = PHOTO_LAYOUT_GAP) {
  const columns = Math.max(
    1,
    Math.floor((width + gap) / Math.max(1, targetSize + gap)),
  );
  const cellSize = Math.max(1, (width - gap * (columns - 1)) / columns);
  const boxes = entries.map((entry, position) => ({
    index: entry.index,
    x: (position % columns) * (cellSize + gap),
    y: Math.floor(position / columns) * (cellSize + gap),
    width: cellSize,
    height: cellSize,
  }));
  const rows = Math.ceil(entries.length / columns);
  return {
    boxes,
    height: rows ? rows * cellSize + (rows - 1) * gap : 0,
  };
}

function virtualPhotoGridEntries(grid) {
  const rawIndices = grid?.dataset.windowIndices;
  if (rawIndices == null) return [];
  return rawIndices
    .split(",")
    .map(Number)
    .filter(Number.isInteger)
    .map((index) => {
      const item = state.items[index];
      return item ? { item, index, aspect: photoAspect(item) } : null;
    })
    .filter(Boolean);
}

function virtualPhotoGridRowPitch(grid, layout) {
  const box = layout?.boxes.find((entry) => entry.height > 0);
  return box ? box.height + photoLayoutGap(grid) : 0;
}

/* 记下这一刻是往下翻还是往上翻。两像素以内的抖动不改方向，
   免得在原地小幅滚两下就把缓冲区来回搬。 */
function noteGalleryScrollDirection() {
  const top = $("#content")?.scrollTop || 0;
  const delta = top - galleryScrollTrailLastTop;
  galleryScrollTrailLastTop = top;
  if (Math.abs(delta) < 2) return;
  galleryScrollTrailDirection = delta > 0 ? 1 : -1;
}

/* 身后还能多留多少像素。按「一格解码后要占多少内存」折算：缩略图是
   fit=inside，边长² × 4 是它的上界，宁可少留几行也不要超预算。 */
function galleryTrailOverscanPx(grid, layout, rowPitch) {
  if (!rowPitch) return 0;
  const thumbSize = galleryThumbSizeForZoom();
  const box = layout.boxes.find((entry) => entry.height > 0);
  if (!box) return 0;
  const gap = photoLayoutGap(grid);
  const perRow = Math.max(
    1,
    Math.floor((grid.clientWidth + gap) / (box.width + gap)),
  );
  const rows = Math.min(
    state.photoZoom <= 1 ? 2 : VIRTUAL_PHOTO_GRID_TRAIL_MAX_ROWS,
    Math.floor(
      VIRTUAL_PHOTO_GRID_TRAIL_BUDGET_BYTES /
        (thumbSize * thumbSize * 4 * perRow),
    ),
  );
  if (rows <= 0) return 0;
  return Math.min(VIRTUAL_PHOTO_GRID_TRAIL_MAX_PX, rows * rowPitch);
}

/* 布局完成后预先记录每项起点和累计最大终点。滚动时只做两次二分查找，
   不再每一帧 filter 整个图库的盒子数组。 */
function virtualPhotoGridGeometryMetrics(boxes) {
  const starts = new Array(boxes.length);
  const prefixMaxEnds = new Array(boxes.length);
  let maxEnd = 0;
  let monotonic = true;
  for (let index = 0; index < boxes.length; index += 1) {
    const box = boxes[index];
    const start = Number(box?.y) || 0;
    const end = start + (Number(box?.height) || 0);
    if (index > 0 && start < starts[index - 1]) monotonic = false;
    starts[index] = start;
    maxEnd = Math.max(maxEnd, end);
    prefixMaxEnds[index] = maxEnd;
  }
  return { starts, prefixMaxEnds, monotonic };
}

function virtualPhotoGridVisibleBoxes(
  layout,
  rangeTop,
  rangeBottom,
  contentTop,
) {
  const range = virtualPhotoGridRange(layout, rangeTop, rangeBottom, contentTop);
  return range.filtered ?? layout.boxes.slice(range.start, range.end);
}

const virtualPhotoGridRanges = new WeakMap();

function virtualPhotoGridRange(layout, rangeTop, rangeBottom, contentTop) {
  const boxes = layout?.boxes || [];
  if (!boxes.length) return { filtered: [] };
  const localTop = rangeTop - contentTop;
  const localBottom = rangeBottom - contentTop;
  const { starts, prefixMaxEnds, monotonic } = layout.geometryMetrics || {};
  if (!monotonic || !starts || !prefixMaxEnds) {
    const filtered = boxes.filter(
      (box) => box.y + box.height >= localTop && box.y <= localBottom,
    );
    return { filtered };
  }

  let low = 0;
  let high = prefixMaxEnds.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (prefixMaxEnds[middle] >= localTop) high = middle;
    else low = middle + 1;
  }
  const start = low;

  low = start;
  high = starts.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (starts[middle] <= localBottom) low = middle + 1;
    else high = middle;
  }
  return { start, end: low };
}

function syncVirtualPhotoGrid(grid, layout, { extraRowsBelow = 0 } = {}) {
  const content = $("#content");
  if (!grid?.isConnected || !content || !layout?.boxes.length) return;
  const contentTop = Number.isFinite(layout.gridTop)
    ? layout.gridTop
    : (() => {
        const contentRect = content.getBoundingClientRect();
        const gridRect = grid.getBoundingClientRect();
        return content.scrollTop + gridRect.top - contentRect.top;
      })();
  const rowPitch = virtualPhotoGridRowPitch(grid, layout);
  /* 小缩略图档位一屏可能有上千格。原来的 1.5 屏上下缓冲会把这些格子
     和它们的解码任务同时留在窗口里；按“几行”而不是“几屏”估算，
     既能覆盖正常滚动，又不会在滚动时反复创建成片的离屏内容。 */
  const overscanRows =
    state.photoZoom <= 1
      ? 1
      : state.photoZoom < GALLERY_STANDARD_ZOOM
        ? 2
        : 3;
  const overscan = Math.min(
    VIRTUAL_PHOTO_GRID_OVERSCAN_MAX_PX,
    Math.max(
      VIRTUAL_PHOTO_GRID_OVERSCAN_MIN_PX,
      Math.min(content.clientHeight * 0.5, rowPitch * overscanRows),
    ),
  );
  /* 往回翻是最容易撞上「明明看过了却还要再加载一次」的场景，所以滚动方向的
     身后按预算多留一段；身前那段交给缩略图预热和提前解码去铺。 */
  const trail = Math.max(
    overscan,
    galleryTrailOverscanPx(grid, layout, rowPitch),
  );
  const scrollingDown = galleryScrollTrailDirection > 0;
  const rangeTop = content.scrollTop - (scrollingDown ? trail : overscan);
  const rangeBottom =
    content.scrollTop +
    content.clientHeight +
    (scrollingDown ? overscan : trail) +
    rowPitch * extraRowsBelow;
  const range = virtualPhotoGridRange(
    layout,
    rangeTop,
    rangeBottom,
    contentTop,
  );
  const focusedTile = document.activeElement?.closest?.(
    ".photo-grid .tile[data-index]",
  );
  const focusedIndex =
    focusedTile && grid.contains(focusedTile)
      ? Number(focusedTile.dataset.index)
      : -1;
  const positionPending = grid.dataset.virtualLayoutPending === "true";
  let tiles = virtualPhotoGridTileMaps.get(grid);
  const tileMapStale = !tiles || tiles.size !== grid.childElementCount;
  if (tileMapStale) {
    tiles = new Map();
    for (const tile of grid.querySelectorAll(":scope > .tile[data-index]")) {
      const index = Number(tile.dataset.index);
      if (!Number.isInteger(index)) continue;
      /* 导入中的渐进填充和换档窗口可能在同一索引短暂留下两个节点。
         以前 Map 只保留一个，剩下的旧节点会一直卡在原比例位置，
         看起来就是上半屏还是非方形、下半屏已经是方形。 */
      if (tiles.has(index)) {
        galleryImageWindowObserver?.unobserve(tile);
        galleryImageWindowObserved.delete(tile);
        galleryFullObserver?.unobserve(tile);
        tile.remove();
        continue;
      }
      tiles.set(index, tile);
    }
    virtualPhotoGridTileMaps.set(grid, tiles);
  }
  // 同一布局下，窗口是连续区间。只增删两端的差集，避免逐格访问整屏 DOM。
  const previous = virtualPhotoGridRanges.get(grid);
  const measuringRail = $("#sidebar")?.classList.contains("is-rail-measuring");
  const contiguous = !range.filtered && !measuringRail;
  const incremental = contiguous && !positionPending && !tileMapStale &&
    previous?.layout === layout && !previous.filtered && previous.tiles === tiles &&
    previous.focusedIndex === focusedIndex &&
    tiles.size === previous.size;
  if (incremental && range.start === previous.start && range.end === previous.end) return;

  const visibleBoxes = range.filtered ?? (incremental ? null :
    layout.boxes.slice(range.start, range.end));
  if (range.filtered && !positionPending && !tileMapStale && !measuringRail &&
      previous?.layout === layout && previous.tiles === tiles &&
      previous.size === tiles.size && previous.focusedIndex === focusedIndex &&
      previous.filtered?.length === visibleBoxes.length &&
      visibleBoxes.every((box, i) => box === previous.filtered[i])) return;

  function removeTile(index, tile) {
    galleryImageWindowObserver?.unobserve(tile);
    galleryImageWindowObserved.delete(tile);
    galleryFullObserver?.unobserve(tile);
    /* 摘走已经解码好的那张图，留着给之后同一位置的格子直接接回去。 */
    donateThumbDecodeImage(tile);
    donateThumbLowResImage(tile);
    tile.remove();
    tiles.delete(index);
  }
  let missing;
  if (incremental) {
    const boxes = layout.boxes;
    const removeAt = (i) => {
      const index = boxes[i].index;
      if (index !== focusedIndex) removeTile(index, tiles.get(index));
    };
    for (let i = previous.start; i < Math.min(previous.end, range.start); i++) removeAt(i);
    for (let i = Math.max(previous.start, range.end); i < previous.end; i++) removeAt(i);
    missing = boxes.slice(range.start, Math.min(range.end, previous.start))
      .concat(boxes.slice(Math.max(range.start, previous.end), range.end));
    if (focusedIndex >= 0) missing = missing.filter(box => !tiles.has(box.index));
  } else {
    const visible = new Set(visibleBoxes.map(box => box.index));
    for (const [index, tile] of tiles) {
      if (!tile.isConnected || tile.parentElement !== grid) tiles.delete(index);
      else if (!visible.has(index) && index !== focusedIndex && !measuringRail) removeTile(index, tile);
    }
    missing = visibleBoxes.filter(box => !tiles.has(box.index));
  }
  if (missing.length) {
    const template = document.createElement("template");
    template.innerHTML = missing
      .map((box) => itemTile(state.items[box.index], box.index))
      .join("");
    for (const tile of template.content.children) {
      tiles.set(Number(tile.dataset.index), tile);
    }
    grid.append(template.content);
  }

  /* 这里必须直接查 Map。以前每个可见格都执行一次 grid.querySelector，
     缩到最小档时是上千次带全树扫描的查询，正好发生在每一帧滚动上。 */
  // 滚动只定位新进入窗口的照片，换列才需要重排整个窗口。
  for (const box of positionPending ? visibleBoxes : missing) {
    const tile = tiles.get(box.index);
    if (!tile) continue;
    const left = `${box.x.toFixed(3)}px`;
    const top = `${box.y.toFixed(3)}px`;
    const width = `${box.width.toFixed(3)}px`;
    const height = `${box.height.toFixed(3)}px`;
    if (tile.style.left !== left) tile.style.left = left;
    if (tile.style.top !== top) tile.style.top = top;
    if (tile.style.width !== width) tile.style.width = width;
    if (tile.style.height !== height) tile.style.height = height;
  }
  for (const box of missing) {
    const tile = tiles.get(box.index);
    if (!tile) continue;
    /* 新建的格子先去离屏解码池领一张同一 URL 的现成图：领到的节点已经解码
       完成，插好就地可见，连 onload 都不用等，这一帧画面就已经在了。
       这一步必须等格子进了真文档再做 —— <template> 的内容文档不是「完全
       活动」的，把一张已经加载好的 <img> 挪进去，浏览器会把这次加载作废。 */
    const img = adoptThumbDecodeImage(tile);
    adoptThumbLowResImage(tile);
    /* 领来的节点不会再触发 onload，得自己补一次就绪同步。 */
    if (img?.complete && img.naturalWidth > 0) syncTileAspect(img);
    if (galleryImageWindowObserver) observeGalleryImageTile(tile);
    observeGalleryDetailTile(tile);
  }
  if (!measuringRail) {
    virtualPhotoGridRanges.set(grid, { layout, tiles, focusedIndex, size: tiles.size, ...range });
  }
  else virtualPhotoGridRanges.delete(grid);
  delete grid.dataset.virtualLayoutPending;
}

function syncVirtualPhotoGridWindowNow({ extraRowsBelow = 0 } = {}) {
  if (virtualPhotoGridWindowFrame) {
    cancelAnimationFrame(virtualPhotoGridWindowFrame);
    virtualPhotoGridWindowFrame = 0;
  }
  for (const grid of photoLayoutGrids()) {
    const layout = virtualPhotoGridLayouts.get(grid);
    if (layout) syncVirtualPhotoGrid(grid, layout, { extraRowsBelow });
  }
}

function scheduleVirtualPhotoGridWindow() {
  if (photoGridLayoutSuspended) return;
  if (virtualPhotoGridWindowFrame) return;
  virtualPhotoGridWindowFrame = requestAnimationFrame(() => {
    virtualPhotoGridWindowFrame = 0;
    syncVirtualPhotoGridWindowNow();
  });
}

function virtualPhotoLayoutForIndex(index) {
  for (const grid of photoLayoutGrids()) {
    const layout = virtualPhotoGridLayouts.get(grid);
    const box = layout?.boxByIndex.get(Number(index));
    if (!box) continue;
    const content = $("#content");
    const contentRect = content.getBoundingClientRect();
    const gridTop =
      content.scrollTop + grid.getBoundingClientRect().top - contentRect.top;
    return { grid, layout, box, gridTop };
  }
  return null;
}

function ensureVirtualPhotoTile(index) {
  const existing = document.querySelector(
    `.photo-grid .tile[data-index="${Number(index)}"]`,
  );
  if (existing) return existing;
  const found = virtualPhotoLayoutForIndex(index);
  if (!found) return null;
  const template = document.createElement("template");
  template.innerHTML = itemTile(state.items[Number(index)], Number(index));
  const tile = template.content.firstElementChild;
  if (!tile) return null;
  const { box } = found;
  tile.style.left = `${box.x.toFixed(3)}px`;
  tile.style.top = `${box.y.toFixed(3)}px`;
  tile.style.width = `${box.width.toFixed(3)}px`;
  tile.style.height = `${box.height.toFixed(3)}px`;
  found.grid.append(tile);
  virtualPhotoGridTileMaps.get(found.grid)?.set(Number(index), tile);
  /* 查看器跳到远处再关闭时，这一格不是由虚拟窗口批量补出来的，
     同样要先领回大图旁边已经预解码好的网格节点。 */
  const img = adoptThumbDecodeImage(tile);
  adoptThumbLowResImage(tile);
  if (img?.complete && img.naturalWidth > 0) syncTileAspect(img);
  observeGalleryImageTiles([found.grid]);
  observeGalleryDetailTile(tile);
  return tile;
}

function capturePhotoViewportAnchor(snapshots = null) {
  const content = $("#content");
  if (!content || content.scrollTop <= 1) return null;
  const contentRect = content.getBoundingClientRect();
  const centerY = contentRect.top + content.clientHeight / 2;
  let anchor = null;
  function consider(tile, rect) {
    if (rect.top + rect.height < contentRect.top || rect.top > contentRect.bottom)
      return;
    const distance = Math.abs(rect.top + rect.height / 2 - centerY);
    if (anchor && distance >= anchor.distance) return;
    anchor = {
      index: Number(tile.dataset.index),
      offset: rect.top - contentRect.top,
      distance,
    };
  }
  if (snapshots?.size) {
    for (const tiles of snapshots.values()) {
      for (const [tile, rect] of tiles) consider(tile, rect);
    }
  } else {
    for (const tile of content.querySelectorAll(".photo-grid .tile[data-index]")) {
      consider(tile, tile.getBoundingClientRect());
    }
  }
  return anchor;
}

function restorePhotoViewportAnchor(anchor) {
  if (!anchor) return;
  const content = $("#content");
  const grid = photoLayoutGrids().find((target) =>
    virtualPhotoGridLayouts.get(target)?.boxByIndex.has(anchor.index),
  );
  const layout = grid && virtualPhotoGridLayouts.get(grid);
  const box = layout?.boxByIndex.get(anchor.index);
  if (!content || !grid || !box) return;
  const contentRect = content.getBoundingClientRect();
  const gridTop =
    content.scrollTop + grid.getBoundingClientRect().top - contentRect.top;
  content.scrollTop = Math.max(0, gridTop + box.y - anchor.offset);
}

function photoFlipRect(tile, rect) {
  const image = tile.querySelector(".crop > img:not(.gallery-thumb-l0)");
  return {
    left: rect.left, top: rect.top, width: rect.width, height: rect.height,
    media: image?.getBoundingClientRect(),
  };
}

function capturePhotoGridPositions() {
  const snapshots = new Map();
  const viewport = $("#content")?.getBoundingClientRect();
  if (!viewport || matchMedia("(prefers-reduced-motion: reduce)").matches)
    return snapshots;
  const top = viewport.top - PHOTO_GRID_FLIP_MARGIN_PX;
  const bottom = viewport.bottom + PHOTO_GRID_FLIP_MARGIN_PX;
  for (const grid of photoLayoutGrids()) {
    const bounds = grid.getBoundingClientRect();
    if (!photoGridFlipMotions.size && (bounds.bottom < top || bounds.top > bottom))
      continue;
    const tiles = new Map();
    for (const tile of grid.querySelectorAll(":scope > .tile[data-index]")) {
      const rect = tile.getBoundingClientRect();
      if (rect.bottom < top || rect.top > bottom || !rect.width || !rect.height) continue;
      tiles.set(tile, photoFlipRect(tile, rect));
    }
    if (tiles.size) snapshots.set(grid, tiles);
  }
  return snapshots;
}

function animatePhotoGridLayouts(snapshots) {
  const viewport = $("#content")?.getBoundingClientRect();
  if (!viewport) return;
  const moves = [];
  // 使用视口坐标，分组标题移动和滚动锚点调整也算进位移。
  // 先读完全部终点，再写动画，避免交替触发布局。
  for (const [grid, tiles] of snapshots) {
    for (const [tile, from] of tiles) {
      if (!tile.isConnected || tile.parentElement !== grid) continue;
      const rect = tile.getBoundingClientRect();
      if (rect.bottom < viewport.top - PHOTO_GRID_FLIP_MARGIN_PX ||
          rect.top > viewport.bottom + PHOTO_GRID_FLIP_MARGIN_PX) continue;
      moves.push([tile, from, photoFlipRect(tile, rect)]);
    }
  }
  for (const [tile, from, to] of moves) animatePhotoTileFlip(tile, from, to);
}

function virtualPhotoGridLayoutCacheKey(
  grid,
  { width, effectiveMode, targetSize, layoutGap, seamBleed },
) {
  const items = state.items;
  const middle = items[Math.floor(items.length / 2)];
  const rawIndices = grid.dataset.windowIndices || "";
  return [
    state.activeRootId ?? "",
    state.activeId,
    state.revision || 0,
    items.length,
    items[0]?.id ?? "",
    middle?.id ?? "",
    items[items.length - 1]?.id ?? "",
    rawIndices.length,
    rawIndices.slice(0, 16),
    rawIndices.slice(-16),
    width.toFixed(2),
    effectiveMode,
    targetSize.toFixed(2),
    layoutGap.toFixed(2),
    seamBleed.toFixed(2),
  ].join(":");
}

function cachedVirtualPhotoGridLayout(grid, key, create) {
  let cache = virtualPhotoGridLayoutCache.get(grid);
  if (!cache) {
    cache = new Map();
    virtualPhotoGridLayoutCache.set(grid, cache);
  }
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    return cached;
  }
  const created = create();
  cache.set(key, created);
  while (cache.size > VIRTUAL_PHOTO_GRID_LAYOUT_CACHE_LIMIT) {
    cache.delete(cache.keys().next().value);
  }
  return created;
}

function applyPhotoGridLayouts({
  animate = false,
  before = null,
  preserveViewport = true,
  syncWindow = true,
} = {}) {
  if (photoGridLayoutSuspended) return;
  const content = $("#content");
  const initialScrollTop = content?.scrollTop ?? 0;
  const snapshots = animate ? before || capturePhotoGridPositions() : null;
  const viewportAnchor = preserveViewport ? capturePhotoViewportAnchor(snapshots) : null;
  const virtualGrids = [];
  if (snapshots) {
    // 起点已采样，测量终点前撤销旧变换，避免把上一帧的偏移算两次。
    stopAllPhotoGridFlips();
    setPhotoGridLayoutInstant(true);
  }
  const effectiveMode = effectivePhotoLayoutMode();
  syncPhotoGridLayoutClasses();

  for (const grid of photoLayoutGrids()) {
    const windowed = grid.classList.contains("photo-grid-windowed");
    // 虚拟窗口下方会直接覆盖可见格子的坐标，无需先清空再写回。
    const tiles = windowed && syncWindow
      ? []
      : [...grid.querySelectorAll(":scope > .tile[data-index]")];
    grid.classList.remove("photo-layout-measured");
    grid.style.removeProperty("height");
    for (const tile of tiles) {
      tile.style.removeProperty("left");
      tile.style.removeProperty("top");
      tile.style.removeProperty("width");
      tile.style.removeProperty("height");
    }

    const width = grid.clientWidth;
    if (width <= 0) continue;
    const targetSize = photoLayoutTargetSize(grid);
    const layoutGap = photoLayoutGap(grid);
    const seamBleed = photoLayoutSeamBleed(grid);
    if (windowed) {
      const cacheKey = virtualPhotoGridLayoutCacheKey(grid, {
        width,
        effectiveMode,
        targetSize,
        layoutGap,
        seamBleed,
      });
      const cached = cachedVirtualPhotoGridLayout(grid, cacheKey, () => {
        const entries = virtualPhotoGridEntries(grid);
        if (!entries.length) return null;
        const result =
          effectiveMode === "tile"
            ? tilePhotoBoxes(entries, width, targetSize, layoutGap)
            : effectiveMode === "justified"
              ? justifiedPhotoBoxes(entries, width, targetSize, layoutGap)
              : masonryPhotoBoxes(entries, width, targetSize, layoutGap);
        growPhotoBoxesForSeam(result.boxes, seamBleed);
        return {
          layout: {
            boxes: result.boxes,
            boxByIndex: new Map(result.boxes.map((box) => [box.index, box])),
            geometryMetrics: virtualPhotoGridGeometryMetrics(result.boxes),
            gridTop: 0,
          },
          height: result.height,
        };
      });
      if (!cached) continue;
      virtualPhotoGridLayouts.set(grid, cached.layout);
      grid.dataset.virtualLayoutPending = "true";
      grid.style.height = `${Math.ceil(cached.height)}px`;
      grid.classList.add("photo-layout-measured");
      /* 交叉淡化会临时 scale 网格。在动画开始前记录内容坐标中的稳定
         顶部，后续滚动窗口不会把 transform 后的位置当成真实布局。 */
      cached.layout.gridTop =
        (content?.scrollTop || 0) +
        grid.getBoundingClientRect().top -
        (content?.getBoundingClientRect().top || 0);
      virtualGrids.push(grid);
      continue;
    }
    const entries = windowed
      ? virtualPhotoGridEntries(grid)
      : tiles.map((tile) => {
          const index = Number(tile.dataset.index);
          return {
            tile,
            index,
            aspect: photoAspect(state.items[index], tile),
          };
        });
    if (!entries.length) continue;
    const entriesByIndex = new Map(
      entries.map((entry) => [entry.index, entry]),
    );
    const result =
      effectiveMode === "tile"
        ? tilePhotoBoxes(entries, width, targetSize, layoutGap)
        : effectiveMode === "justified"
          ? justifiedPhotoBoxes(entries, width, targetSize, layoutGap)
          : masonryPhotoBoxes(entries, width, targetSize, layoutGap);
    growPhotoBoxesForSeam(result.boxes, seamBleed);
    if (effectiveMode === "tile") continue;
    for (const box of result.boxes) {
      const tile = entriesByIndex.get(box.index)?.tile;
      if (!tile) continue;
      tile.style.left = `${box.x.toFixed(3)}px`;
      tile.style.top = `${box.y.toFixed(3)}px`;
      tile.style.width = `${box.width.toFixed(3)}px`;
      tile.style.height = `${box.height.toFixed(3)}px`;
    }
    grid.style.height = `${Math.ceil(result.height)}px`;
    grid.classList.add("photo-layout-measured");
  }
  if (content && Math.abs(content.scrollTop - initialScrollTop) > 0.5) {
    content.scrollTop = initialScrollTop;
  }
  restorePhotoViewportAnchor(viewportAnchor);
  if (syncWindow) {
    for (const grid of virtualGrids) {
      const layout = virtualPhotoGridLayouts.get(grid);
      if (layout) syncVirtualPhotoGrid(grid, layout);
    }
  }
  if (snapshots) {
    animatePhotoGridLayouts(snapshots);
    setPhotoGridLayoutInstant(false);
  }
  if (libraryTimelineIsVisible()) scheduleLibraryTimelineScrubberSync();
}

function schedulePhotoGridLayout() {
  if (photoGridLayoutSuspended) return;
  if (photoGridLayoutFrame) return;
  photoGridLayoutFrame = requestAnimationFrame(() => {
    photoGridLayoutFrame = 0;
    if (photoGridLayoutSuspended) return;
    const grid = photoLayoutGrids()[0];
    if (!grid) return;
    if (grid.clientWidth === photoGridLastWidth) return;
    photoGridLastWidth = grid.clientWidth;
    applyPhotoGridLayouts();
  });
}

function setDefaultPhotoStyle(style, { persist = true } = {}) {
  const nextStyle = PHOTO_STYLE_CYCLE.includes(style) ? style : "square";
  const changed = nextStyle !== defaultPhotoStyle();
  const hasViewOverrides = state.photoStyleOverrides.size > 0;
  if (!changed && !hasViewOverrides) return false;
  const before = capturePhotoGridPositions();
  setPhotoGridLayoutInstant(false);
  defaultOriginalRatio = nextStyle === "original";
  photoLayoutMode =
    nextStyle === "original" || nextStyle === "square" ? "tile" : nextStyle;
  state.photoStyleOverrides.clear();
  photoGridLastWidth = -1;
  try {
    localStorage.setItem(PHOTO_LAYOUT_KEY, photoLayoutMode);
    localStorage.setItem(
      DEFAULT_ORIGINAL_RATIO_KEY,
      String(defaultOriginalRatio),
    );
  } catch {}
  applyPhotoGridLayouts({ animate: true, before });
  syncToolbarForState();
  if (persist) void persistPersistentSettings();
  return true;
}

let colorModeSwitchFrame = 0;

function setColorMode(mode, { persist = true } = {}) {
  const next = normalizeColorMode(mode);
  const changing = document.documentElement.dataset.colorMode !== next;
  if (changing) {
    cancelAnimationFrame(colorModeSwitchFrame);
    document.documentElement.classList.add("color-mode-switching");
  }
  colorMode = next;
  document.documentElement.dataset.colorMode = next;
  document.documentElement.style.colorScheme =
    next === "auto" ? "light dark" : next;
  try {
    localStorage.setItem(COLOR_MODE_KEY, next);
  } catch {}
  for (const frame of document.querySelectorAll("iframe")) {
    try {
      frame.contentWindow?.postMessage(
        { type: "photo:color-mode", mode: next },
        window.location.origin,
      );
    } catch {}
  }
  if (changing) {
    colorModeSwitchFrame = requestAnimationFrame(() => {
      colorModeSwitchFrame = requestAnimationFrame(() => {
        colorModeSwitchFrame = 0;
        document.documentElement.classList.remove("color-mode-switching");
      });
    });
  }
  if (persist) void persistPersistentSettings();
  return next;
}

function setColorTheme(theme, { persist = true } = {}) {
  const next = normalizeColorTheme(theme);
  colorTheme = next;
  document.documentElement.dataset.colorTheme = next;
  try {
    localStorage.setItem(COLOR_THEME_KEY, next);
  } catch {}
  for (const frame of document.querySelectorAll("iframe")) {
    try {
      frame.contentWindow?.postMessage(
        { type: "photo:color-theme", theme: next },
        window.location.origin,
      );
    } catch {}
  }
  if (persist) void persistPersistentSettings();
  return next;
}

function setFontTheme(theme, { persist = true } = {}) {
  const next = normalizeFontTheme(theme);
  const languageChanged = next !== fontTheme;
  fontTheme = next;
  document.documentElement.dataset.fontTheme = next;
  window.FotoraLanguage?.setLanguage(next === "anthropic" ? "en" : "zh-CN");
  requestAnimationFrame(() => {
    const title = $("#viewTitle");
    if (title) fitTitleNameWidth(title.textContent || "");
    if (languageChanged && document.readyState !== "loading") {
      syncToolbarForState();
      window.dispatchEvent(
        new CustomEvent("fotora:language-change", {
          detail: {
            language: next === "anthropic" ? "en" : "zh-CN",
          },
        }),
      );
    }
  });
  try {
    localStorage.setItem(FONT_THEME_KEY, next);
  } catch {}
  for (const frame of document.querySelectorAll("iframe")) {
    try {
      frame.contentWindow?.postMessage(
        { type: "photo:font-theme", theme: next },
        window.location.origin,
      );
    } catch {}
  }
  if (persist) void persistPersistentSettings();
  return next;
}

/* ------------------------------ 侧边栏 ------------------------------ */

/* 「所有相簿」的图标：两条圆头横线 + 一个描边圆角矩形（叠起来的相册）。
   三段线宽统一 2，宽度按 8.4 / 12.1 / 15.6 等差递增，段与段之间留 2.2 的空，
   整体外框正好居中在 24×24 里，放进外面的方框才不会一边挤一边空。 */
const ICON_PHOTOS = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"
  stroke-linecap="round" aria-hidden="true">
  <path d="M7.8 2.8h8.4" stroke-width="2"/>
  <path d="M5.95 7h12.1" stroke-width="2"/>
  <rect x="4.2" y="11.2" width="15.6" height="10" rx="3.4" stroke-width="2"/></svg>`;
/* 「照片墙」：方形画框里错落排列四张照片，表达一面照片墙。 */
const ICON_PHOTO_WALL = `<svg class="photo-wall-glyph-icon" viewBox="0 0 20 20"
  fill="none" stroke="var(--accent)"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <rect x="2.5" y="2.5" width="15" height="15" rx="2.65"
    stroke-width="1.7"/>
  <path d="M2.9 10.1h14.2M9.25 2.9v7.2M11.45 10.1v7.4"
    stroke-width="1.3"/>
</svg>`;
/* 「图库」：两张叠放的蓝底照片，只保留图标，不带截图里的文字。 */
const ICON_LIBRARY = `<svg viewBox="0 0 30 30" aria-hidden="true">
  <rect class="library-back" x="4" y="3.5" width="17.5" height="16" rx="4.2"/>
  <rect class="library-front" x="7.5" y="7.5" width="19.5" height="19" rx="4.7"
        stroke="currentColor" stroke-width="2.2"/>
  <circle cx="15.8" cy="14.2" r="2" fill="currentColor"/>
  <path d="M10.5 24.2l5-4.7 3.6 3.1 2.3-1.9 3.4 3.5"
        fill="none" stroke="currentColor" stroke-width="1.9"
        stroke-linecap="round" stroke-linejoin="round"/></svg>`;
/* 「导入图库」沿用原底栏的托盘 + 向下箭头。 */
const ICON_LIBRARY_IMPORT = `<svg viewBox="0 0 20 20" aria-hidden="true">
  <path d="M3.2 10.7v4.2c0 .9.7 1.6 1.6 1.6h10.4c.9 0 1.6-.7 1.6-1.6v-4.2"
        fill="none" stroke="currentColor" stroke-width="1.6"
        stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M10 3.1v7.2M7.1 7.4 10 10.3l2.9-2.9"
        fill="none" stroke="currentColor" stroke-width="1.6"
        stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
/* 「收藏」：实心蓝色爱心，和菜单里的线框收藏图标区分开。 */
const ICON_FAVORITES = `<svg viewBox="0 0 30 30" aria-hidden="true">
  <path d="M15 25.5C11.3 22.8 3.2 17.8 3.2 10.4C3.2 5.9 7 3.4 10.4 3.4C12.5 3.4 14.1 4.5 15 5.9C15.9 4.5 17.5 3.4 19.6 3.4C23 3.4 26.8 5.9 26.8 10.4C26.8 17.8 18.7 22.8 15 25.5Z"
        fill="currentColor"/></svg>`;
/* 查看器里的收藏状态：跟侧栏同一颗爱心，但只描边、不填色，颜色交给 CSS。 */
const ICON_FAVORITE_LINE = `<svg viewBox="0 0 30 30" aria-hidden="true">
  <path d="M15 25.5C11.3 22.8 3.2 17.8 3.2 10.4C3.2 5.9 7 3.4 10.4 3.4C12.5 3.4 14.1 4.5 15 5.9C15.9 4.5 17.5 3.4 19.6 3.4C23 3.4 26.8 5.9 26.8 10.4C26.8 17.8 18.7 22.8 15 25.5Z"
        fill="none" stroke="currentColor" stroke-width="2.4"
        stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_STAR = `<svg viewBox="0 0 20 20" aria-hidden="true">
  <path d="m10 2.35 2.35 4.76 5.25.76-3.8 3.7.9 5.23L10 14.33 5.3 16.8l.9-5.23-3.8-3.7 5.25-.76Z"
        fill="currentColor"/></svg>`;
const MENU_DISCLOSURE_ARROW_PATH = "M5.2 3.2 10 8 5.2 12.8";
const ICON_MENU_DISCLOSURE = `<svg viewBox="0 0 16 16" aria-hidden="true">
  <path class="menu-disclosure-path" d="${MENU_DISCLOSURE_ARROW_PATH}"
        fill="none" stroke="currentColor" stroke-width="1.8"
        stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_CHEVRON = `<svg viewBox="0 0 12 12" aria-hidden="true">
  <path d="M4.2 2.4 8 6l-3.8 3.6" fill="none" stroke="currentColor" stroke-width="1.7"
        stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_CHECK = `<svg viewBox="0 0 16 16" aria-hidden="true">
  <path d="M3.4 8.4l3 3 6.2-6.6" fill="none" stroke="currentColor" stroke-width="2.2"
        stroke-linecap="round" stroke-linejoin="round"/></svg>`;
function tileCheckHTML(ordinal = 0) {
  const numbered = Boolean(ordinal);
  return `<span class="tile-check${numbered ? " is-numbering" : ""}">${ICON_CHECK}<span class="tile-check-number">${
    numbered ? ordinal : ""
  }</span></span>`;
}
const ICON_X = `<svg viewBox="0 0 16 16" aria-hidden="true">
  <path d="M4.1 4.1l7.8 7.8M11.9 4.1l-7.8 7.8" fill="none"
        stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
/* 一级或二级空相簿用的封面图标：
   只保留一个蓝色照片图标，和「图片加载失败」的灰图标区分开。 */
const ICON_EMPTY_ALBUM = `<svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
  <rect x="4.5" y="6" width="31" height="28" rx="6.4"
        stroke="var(--accent)" stroke-width="2.2"/>
  <circle cx="27.6" cy="14.1" r="1.8" fill="var(--accent)"/>
  <path d="M7.8 28.8l7.2-6.3 5.6 5 4.4-3.7 7.2 5.5"
        stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round"
        stroke-linejoin="round"/></svg>`;
/* 「未归档」只属于相簿栏，用中性灰的收纳图标，不拿某张照片当封面。 */
const ICON_UNFILED = `<svg viewBox="0 0 30 30" fill="none" aria-hidden="true">
  <rect x="4.2" y="6.2" width="21.6" height="17.6" rx="4.2"
        stroke="currentColor" stroke-width="1.9"/>
  <circle cx="20.4" cy="11.9" r="1.7" fill="currentColor"/>
  <path d="M7.1 20.8l4.9-4.3 3.7 3.2 3.1-2.5 4.5 3.8"
        stroke="currentColor" stroke-width="1.9" stroke-linecap="round"
        stroke-linejoin="round"/>
  <path d="M10.2 3.6h9.6" stroke="currentColor" stroke-width="1.7"
        stroke-linecap="round" opacity=".55"/>
</svg>`;
/* 最近删除里的整本文件夹：轮廓比照片图标略宽，视觉重量保持一致。 */
const ICON_EMPTY_FOLDER = `<svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
  <path d="M4.5 11.5c0-2.3 1.9-4.2 4.2-4.2h7.5c1.3 0 2.5.6 3.3 1.6l2.6 3.2h8.7c2.3 0 4.2 1.9 4.2 4.2v12.2c0 2.3-1.9 4.2-4.2 4.2H8.7c-2.3 0-4.2-1.9-4.2-4.2z"
        stroke="var(--accent)" stroke-width="2.2" stroke-linecap="round"
        stroke-linejoin="round"/></svg>`;
/* 右下角三个点里的菜单（这一版只有样子，功能以后做） */
const MENU_ICONS = {
  remove: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"
    stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h12M8 6V4.2h4V6M5.6 6l.7 10.2h7.4L14.4 6"/></svg>`,
  removeFromAlbum: `<svg viewBox="0 0 20 20" fill="none"
    stroke="currentColor" stroke-width="1.6" stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true">
    <path d="M14.3 4.5H3.8v11h10.5"/>
    <path d="M7.2 10h9.4M14 7.4l2.6 2.6-2.6 2.6"/>
  </svg>`,
  move: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor"
    stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true">
    <path d="M5.7 4.5h10.5v11H5.7"/>
    <path d="M2.4 10h7.6M7.4 7.4 10 10l-2.6 2.6"/>
  </svg>`,
  rename: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"
    stroke-linecap="round" stroke-linejoin="round"><path d="M13.4 3.6l3 3-9.2 9.2-3.6.6.6-3.6z"/>
    <path d="M11.6 5.4l3 3"/></svg>`,
  date: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"
    stroke-linecap="round" stroke-linejoin="round"><rect x="3.4" y="4.6" width="13.2" height="12" rx="2.4"/>
    <path d="M3.4 8.2h13.2M7 3.2v2.6M13 3.2v2.6"/></svg>`,
  camera: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"
    stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 6.2h3l1.2-1.8h5.2l1.2 1.8h3A1.4 1.4 0 0 1 18.2 7.6v7.2a1.4 1.4 0 0 1-1.4 1.4H3.2a1.4 1.4 0 0 1-1.4-1.4V7.6a1.4 1.4 0 0 1 1.4-1.4Z"/>
    <circle cx="10" cy="11" r="3"/></svg>`,
  restoreLocation: `<svg viewBox="0 0 20 20" fill="none"
    stroke="currentColor" stroke-width="1.55" stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true">
    <circle cx="10" cy="5.8" r="2.55"/>
    <circle cx="10" cy="5.8" r="0.75" fill="currentColor" stroke="none"/>
    <path d="M10 8.35v3.55"/>
    <path d="M4.45 12.45c.55 3.15 4.05 5.05 7.05 3.65 1.2-.55 2.15-1.45 2.75-2.55"/>
    <path d="m12.25 12.2 2.85 1.55-1.55 2.8"/>
  </svg>`,
  restoreDate: `<svg viewBox="0 0 20 20" fill="none"
    stroke="currentColor" stroke-width="1.6" stroke-linecap="round"
    stroke-linejoin="round"><circle cx="10.7" cy="9.6" r="5.8"/>
    <path d="M10.7 6.2v3.5l2.5 1.5M4.2 4.2v3.1h3.1"/></svg>`,
  restoreCamera: `<svg viewBox="0 0 20 20" fill="none"
    stroke="currentColor" stroke-width="1.6" stroke-linecap="round"
    stroke-linejoin="round"><path d="M4 7.1h2.4l1-1.5h5.2l1 1.5H16a1.3 1.3 0 0 1 1.3 1.3v6.2A1.3 1.3 0 0 1 16 15.9H4a1.3 1.3 0 0 1-1.3-1.3V8.4A1.3 1.3 0 0 1 4 7.1Z"/>
    <circle cx="10" cy="11.3" r="2.55"/>
    <path d="M3.2 4.1v2.8M3.2 6.9H6"/></svg>`,
  restoreRating: `<svg viewBox="0 0 20 20" fill="none"
    stroke="currentColor" stroke-width="1.5" stroke-linecap="round"
    stroke-linejoin="round"><path d="m10 3.3 1.45 2.94 3.25.47-2.35 2.29.56 3.24L10 10.7l-2.91 1.53.56-3.24L5.3 6.71l3.25-.47z"/>
    <path d="M5.1 15.2c1.35 1.1 3.02 1.65 4.9 1.65 2.3 0 4.3-.95 5.7-2.55"/></svg>`,
  album: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"
    stroke-linecap="round" stroke-linejoin="round"><path d="M3 6.2A1.8 1.8 0 0 1 4.8 4.4h3l1.4 1.6h5.8A1.8 1.8 0 0 1 16.8 7.8v6a1.8 1.8 0 0 1-1.8 1.8H4.8A1.8 1.8 0 0 1 3 13.8z"/>
    <path d="M9.9 9v4M7.9 11h4"/></svg>`,
  albumsAdd: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"
    stroke-linecap="round" stroke-linejoin="round"><rect x="3.1" y="5.1" width="12.2" height="9.3" rx="2.2"/>
    <path d="M5.4 3.1h7.2"/>
    <circle cx="15.2" cy="14.8" r="3.7" fill="var(--sheet-bg)"/>
    <path d="M15.2 13.2v3.2M13.6 14.8h3.2"/></svg>`,
  folderAdd: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"
    stroke-linecap="round" stroke-linejoin="round"><path d="M2.9 6.2A1.8 1.8 0 0 1 4.7 4.4h3l1.4 1.6h5.6a1.8 1.8 0 0 1 1.8 1.8v6a1.8 1.8 0 0 1-1.8 1.8H4.7a1.8 1.8 0 0 1-1.8-1.8z"/>
    <circle cx="15.2" cy="14.8" r="3.7" fill="var(--sheet-bg)"/>
    <path d="M15.2 13.2v3.2M13.6 14.8h3.2"/></svg>`,
  slideshow: ICON_PHOTO_WALL,
  memorySlideshow: `<svg viewBox="0 0 20 20" fill="none"
    stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"
    aria-hidden="true">
    <rect x="2.8" y="3.6" width="14.4" height="12.8" rx="2.8"/>
    <path d="m8.3 7.1 4.4 2.9-4.4 2.9z" fill="currentColor" stroke="none"/>
  </svg>`,
  tileWall: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor"
    stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">
    <rect x="3" y="4.4" width="5.4" height="5.4" rx="1.3"/>
    <rect x="11.6" y="2.6" width="5.4" height="5.4" rx="1.3"/>
    <rect x="3" y="12" width="5.4" height="5.4" rx="1.3"/>
    <rect x="11.6" y="10.2" width="5.4" height="5.4" rx="1.3"/>
  </svg>`,
  mosaicWall: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor"
    stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">
    <rect x="3" y="3" width="8.6" height="8.6" rx="1.8"/>
    <rect x="12.5" y="3" width="4.5" height="3.8" rx="1.2"/>
    <rect x="12.5" y="7.6" width="4.5" height="4" rx="1.2"/>
    <rect x="3" y="12.5" width="14" height="4.5" rx="1.2"/>
  </svg>`,
  masonryWall: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor"
    stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">
    <rect x="4.1" y="2.8" width="4.6" height="14.4" rx="1.7"/>
    <rect x="11.3" y="5.6" width="4.6" height="9.6" rx="1.7"/>
  </svg>`,
  filmrollWall: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor"
    stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true">
    <rect x="2.8" y="5.6" width="14.4" height="8.8" rx="1.7"/>
    <path d="M5.4 7.6h2M5.4 12.4h2M12.6 7.6h2M12.6 12.4h2"/>
    <rect x="8.2" y="7.3" width="3.6" height="5.4" rx="0.7"/>
  </svg>`,
  filmstrip: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor"
    stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true">
    <rect x="2.8" y="5.2" width="14.4" height="9.6" rx="2"/>
    <path d="M5.2 5.5v9M14.8 5.5v9M7.2 8h5.6v4H7.2z"/>
  </svg>`,
  rating: ICON_STAR,
  layout: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor"
    stroke-width="1.55" stroke-linejoin="round" stroke-linecap="round"
    aria-hidden="true">
    <rect x="3" y="3.2" width="14" height="13.6" rx="2.35"/>
    <path d="m6.9 13.3 6.2-6.2"/>
    <path d="M6.9 10.4v2.9h2.9"/>
    <path d="M13.1 9.8V6.9h-2.9"/>
  </svg>`,
  fav: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"
    stroke-linecap="round" stroke-linejoin="round"><path d="M10 16.4S3.4 12.6 3.4 8.4A3.4 3.4 0 0 1 10 6.6a3.4 3.4 0 0 1 6.6 1.8c0 4.2-6.6 8-6.6 8z"/></svg>`,
  favFilled: `<svg viewBox="0 0 20 20" fill="currentColor" stroke="currentColor" stroke-width="1.6"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 16.4S3.4 12.6 3.4 8.4A3.4 3.4 0 0 1 10 6.6a3.4 3.4 0 0 1 6.6 1.8c0 4.2-6.6 8-6.6 8z"/></svg>`,
  copy: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"
    stroke-linecap="round" stroke-linejoin="round"><rect x="3.4" y="3.4" width="10" height="10" rx="2"/>
    <path d="M6.6 16.6h7.4a2.6 2.6 0 0 0 2.6-2.6V6.6"/></svg>`,
  export: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor"
    stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true">
    <path d="M3.2 12.1v2.8c0 .9.7 1.6 1.6 1.6h10.4c.9 0 1.6-.7 1.6-1.6v-2.8"/>
    <path d="M10 11.4V3.3M7.1 6.2 10 3.3l2.9 2.9"/>
  </svg>`,
  allItems: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"
    stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="3.2" width="9.8" height="8.2" rx="1.8"/>
    <path d="M3.2 6.8v7.4a2.6 2.6 0 0 0 2.6 2.6h7.4"/>
    <path d="M9 9.3l1.7-1.7 2.2 2.2"/></svg>`,
  photo: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"
    stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="14" height="12" rx="2.2"/>
    <circle cx="7.2" cy="8" r="1.1" fill="currentColor" stroke="none"/>
    <path d="M4.5 14.2l4.1-4 3.1 3 2.2-2 2.6 2.6"/></svg>`,
  details: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"
    stroke-linecap="round"><circle cx="10" cy="10" r="7"/>
    <path d="M10 8.8v4.4"/>
    <circle cx="10" cy="6.2" r="1" fill="currentColor" stroke="none"/></svg>`,
  video: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"
    stroke-linecap="round" stroke-linejoin="round"><rect x="2.8" y="5.2" width="10.4" height="9.6" rx="2.2"/>
    <path d="M13.2 8.4l3.4-2v7.2l-3.4-2z"/></svg>`,
  filter: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"
    stroke-linecap="round"><circle cx="10" cy="10" r="7"/>
    <path d="M6.5 8.1h7M7.9 10.2h4.2M9.1 12.3h1.8"/></svg>`,
  funnel: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"
    stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 4.1h13.6l-5.2 6.1v4.5l-3.2 1.7v-6.2z"/></svg>`,
  device: `<svg class="menu-icon-device" viewBox="0 0 20 20" fill="none"
    stroke="currentColor" stroke-width="1.5" stroke-linecap="round"
    stroke-linejoin="round"><path d="M3 6.5h2.5l1.2-1.8h6.6l1.2 1.8H17v8.2H3z"/>
    <circle cx="10" cy="10.6" r="2.7"/><path d="M14.2 8.2h.1"/></svg>`,
  sort: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"
    stroke-linecap="round" stroke-linejoin="round"><path d="M7 3.4v13M4.2 13.8 7 16.6l2.8-2.8"/>
    <path d="M13 16.6v-13M10.2 6.2 13 3.4l2.8 2.8"/></svg>`,
  format: formatGlyphHTML("F"),
  typeAll: formatGlyphHTML("A"),
  typeHeic: formatGlyphHTML("H"),
  typeJpg: formatGlyphHTML("J"),
  typePng: formatGlyphHTML("P"),
  typeRaw: formatGlyphHTML("R"),
  /* 和信息卡里的实况标记共用同一套三层同心圆，避免菜单另画一个近似图标。 */
  live: livePhotoGlyphHTML(),
  other: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"
    stroke-linecap="round" stroke-linejoin="round"><circle cx="4.5" cy="10" r="1.2"/>
    <circle cx="10" cy="10" r="1.2"/><circle cx="15.5" cy="10" r="1.2"/></svg>`,
  map: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"
    stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 5.6 7.3 3.8l5.4 1.8 4.1-1.8v10.6l-4.1 1.8-5.4-1.8-4.1 1.8z"/>
    <path d="M7.3 3.9v10.4M12.7 5.7v10.4"/></svg>`,
};
function formatGlyphHTML(letter) {
  const letterPaths = {
    A: "M6 11.7 8.9 6.3 11.8 11.7M7.2 9.4h3.4",
    F: "M6.5 11.8V6.2h5M6.5 8.9h4.1",
    H: "M6.3 6.2v5.6M11.5 6.2v5.6M6.3 9h5.2",
    J: "M11.3 6.2v4.1c0 1.1-.9 2-2 2s-2-.9-2-2",
    P: "M6.5 11.8V6.2h2.1a2.1 2.1 0 1 1 0 4.2H6.5",
    R: "M6.3 11.8V6.2h2.3a2 2 0 0 1 0 4H6.3M9.2 10.2l2.5 1.6",
  };
  const safeLetter = Object.hasOwn(letterPaths, letter) ? letter : "A";
  return `<svg class="menu-icon-format" data-format-letter="${safeLetter}"
    viewBox="0 0 22 22" fill="none"
    stroke="currentColor" stroke-width="1.55" stroke-linejoin="round"
    aria-hidden="true" focusable="false">
    <path d="M7 3.2h6.2a2.7 2.7 0 0 1 2.7 2.7v9.7"/>
    <rect x="3.2" y="7" width="11.2" height="11.8" rx="2.7"/>
    <path d="${letterPaths[safeLetter]}" transform="translate(0 3.8)"
      stroke-width="1.3" stroke-linecap="round"/>
  </svg>`;
}
/* 选中项目后的「⋯」菜单；照片墙只保留在相簿 / 图库的三横栏菜单中。 */
const MENU_ITEMS = [
  ["加入相簿", "album"],
  ["移出相簿", "removeFromAlbum"],
  ["收藏项目", "fav"],
  ["调整时间", "date"],
  ["调整位置", "map"],
  ["调整设备", "camera"],
  ["还原时间", "restoreDate"],
  ["还原位置", "restoreLocation"],
  ["还原设备", "restoreCamera"],
  ["还原评级", "restoreRating"],
  ["拷贝项目", "copy"],
  ["导出项目", "export"],
];

/* 一级菜单只在功能组之间插入宽分隔带，不显示分组标题。 */
const SELECTION_MENU_GROUPS = Object.freeze({
  album: "organize",
  remove: "organize",
  fav: "mark",
  date: "metadata",
  map: "metadata",
  camera: "metadata",
  restoreLocation: "restore",
  restoreCamera: "restore",
  restoreDate: "restore",
  restoreRating: "restore",
  copy: "output",
  export: "output",
});

const hasRestorableLocation = (item) =>
  item?.gpsLatOverride != null ||
  item?.gpsLonOverride != null ||
  item?.locationNameOverride != null ||
  Number(item?.gpsCleared) === 1 ||
  Number(item?.gpsFileModified) === 1;
const hasRestorableDate = (item) => item?.takenAtOverride != null;
const hasRestorableCamera = (item) => Boolean(item?.cameraOverride);
const hasRestorableRating = (item) =>
  item?.kind === "photo" && normalizeItemRating(item.rating) > 0;

const CAMERA_DEVICE_OPTIONS = Object.freeze([
  Object.freeze({
    id: "sony-a7m4",
    label: "Sony A7 IV",
    lens: "FE 24-105mm F4 G OSS",
  }),
  Object.freeze({
    id: "ricoh-gr-iii",
    label: "RICOH GR III",
    lens: "18.3mm F2.8",
  }),
  Object.freeze({
    id: "fujifilm-x-t5",
    label: "FUJIFILM X-T5",
    lens: "XF16-80mmF4 R OIS WR",
  }),
  Object.freeze({
    id: "nikon-z5-ii",
    label: "Nikon Z5 II",
    lens: "NIKKOR Z 24-120mm f/4 S",
  }),
]);
/* 编辑模式下，「完成」左侧的「＋」用的新建菜单：两行，跟图二一致。
   这个相簿程序里「相簿」和「文件夹」在磁盘上都是文件夹，所以两行走同一个
   建文件夹的接口，只是提示语不同。 */
const CREATE_MENU_ITEMS = [
  ["新建相簿", "albumsAdd"],
  ["新建文件夹", "folderAdd"],
];
/* 相簿右上角三横线菜单。group 只控制分割带，不作为可见标题。 */
const ALBUM_MENU_GROUPS = Object.freeze([
  Object.freeze({
    id: "walls",
    items: Object.freeze([
      Object.freeze({ id: "photoWall", label: "错落磁贴", icon: "tileWall" }),
      Object.freeze({
        id: "mosaicWall",
        label: "嵌合拼图",
        icon: "mosaicWall",
      }),
      Object.freeze({
        id: "masonryWall",
        label: "纵向画廊",
        icon: "masonryWall",
      }),
      Object.freeze({
        id: "filmrollWall",
        label: "横向胶卷",
        icon: "filmrollWall",
      }),
    ]),
  }),
  Object.freeze({
    id: "viewing",
    items: Object.freeze([
      Object.freeze({ id: "filmstrip", label: "胶片预览", icon: "filmstrip" }),
      Object.freeze({ id: "rating", label: "分类评级", icon: "rating" }),
      Object.freeze({
        id: "slideshow",
        label: "放映照片",
        icon: "memorySlideshow",
      }),
      Object.freeze({ id: "map", label: "显示地图", icon: "map" }),
    ]),
  }),
  Object.freeze({
    id: "arrange",
    items: Object.freeze([
      Object.freeze({ id: "layout", label: "布局调整", icon: "layout" }),
      Object.freeze({ id: "sort", label: "项目排序", icon: "sort" }),
    ]),
  }),
  Object.freeze({
    id: "filtering",
    items: Object.freeze([
      Object.freeze({ id: "locationFilter", label: "位置筛选", icon: "map" }),
      Object.freeze({ id: "filter", label: "照片视频", icon: "filter" }),
      Object.freeze({ id: "device", label: "设备筛选", icon: "device" }),
      Object.freeze({ id: "type", label: "媒体类型", icon: "format" }),
      Object.freeze({ id: "extension", label: "文件格式", icon: "funnel" }),
    ]),
  }),
  Object.freeze({
    id: "naming",
    items: Object.freeze([
      Object.freeze({ id: "numbering", label: "批量编号", icon: "sort" }),
      Object.freeze({ id: "rename", label: "相簿更名", icon: "rename" }),
    ]),
  }),
  Object.freeze({
    id: "danger",
    items: Object.freeze([
      Object.freeze({ id: "delete", label: "删除相簿", icon: "remove" }),
    ]),
  }),
]);

const ALBUM_MENU_SUBMENUS = Object.freeze({
  locationFilter: "locationFilter",
  filter: "filter",
  device: "device",
  type: "type",
  extension: "extension",
  sort: "sort",
  numbering: "numbering",
  layout: "style",
  rename: "rename",
});
const ALBUM_MENU_HIDDEN_ITEMS_KEY = "album-menu-hidden-items";
const ALBUM_MENU_ITEM_IDS = new Set(
  ALBUM_MENU_GROUPS.flatMap((group) => group.items.map((item) => item.id)),
);

function readAlbumMenuHiddenItems() {
  try {
    const value = JSON.parse(
      localStorage.getItem(ALBUM_MENU_HIDDEN_ITEMS_KEY) || "[]",
    );
    return new Set(
      Array.isArray(value)
        ? value.filter(
            (id) => typeof id === "string" && ALBUM_MENU_ITEM_IDS.has(id),
          )
        : [],
    );
  } catch {
    return new Set();
  }
}

let albumMenuHiddenItems = readAlbumMenuHiddenItems();
let albumMenuEditMode = false;
let albumMenuHiddenDraft = null;
const ALBUM_FILTERS = [
  ["all", "全部", "allItems"],
  ["photo", "照片", "photo"],
  ["video", "视频", "video"],
];
const LOCATION_FILTERS = Object.freeze([
  Object.freeze(["located", "已有位置"]),
  Object.freeze(["unlocated", "未有位置"]),
  Object.freeze(["modified", "已有修改"]),
  Object.freeze(["unmodified", "未有修改"]),
]);
const ALBUM_SORTS = [
  ["newest", "最新到最旧"],
  ["oldest", "最旧到最新"],
  ["nameAsc", "按名称正序"],
  ["nameDesc", "按名称逆序"],
  ["custom", "自定义顺序"],
];
/* RAW 先覆盖常见相机厂商，再带上手机 ProRAW 使用的 DNG 和主流摄影机 RAW 容器。 */
const RAW_TYPE_EXTENSIONS = new Set([
  ".nef",
  ".nrw",
  ".dng",
  ".cr2",
  ".cr3",
  ".crw",
  ".arw",
  ".srf",
  ".sr2",
  ".raf",
  ".orf",
  ".rw2",
  ".raw",
  ".rwl",
  ".pef",
  ".srw",
  ".3fr",
  ".fff",
  ".iiq",
  ".mos",
  ".mef",
  ".x3f",
  ".erf",
  ".mrw",
  ".bay",
  ".cap",
  ".dcr",
  ".dcs",
  ".kdc",
  ".ptx",
  ".braw",
  ".crm",
  ".rmf",
  ".r3d",
  ".ari",
]);
const ALBUM_TYPES = [
  ["all", "全部", "typeAll"],
  ["heic", "HEIC", "typeHeic"],
  ["jpg", "JPG", "typeJpg"],
  ["png", "PNG", "typePng"],
  ["raw", "RAW", "typeRaw"],
  ["live", "实况照片", "live"],
  ["other", "其他", "other"],
];
/* 相机和手机的 Make 常见写法都归到稳定品牌键；这里只定义归类和顺序，
   子菜单仍只显示当前相簿真正检测到的品牌。 */
const DEVICE_BRANDS = Object.freeze([
  ["sony", "Sony", /\bSONY\b/i],
  ["canon", "Canon", /\bCANON\b/i],
  ["nikon", "Nikon", /\bNIKON\b/i],
  ["fujifilm", "Fujifilm", /\b(?:FUJIFILM|FUJI PHOTO FILM)\b/i],
  ["panasonic", "Panasonic", /\b(?:PANASONIC|LUMIX)\b/i],
  ["hasselblad", "Hasselblad", /\bHASSELBLAD\b/i],
  ["leica", "Leica", /\b(?:LEICA|ERNST LEITZ)\b/i],
  ["huawei", "HUAWEI", /\bHUAWEI\b/i],
  ["xiaomi", "XIAOMI", /\bXIAOMI\b/i],
  ["oppo", "OPPO", /\bOPPO\b/i],
  ["vivo", "VIVO", /\bVIVO\b/i],
  ["apple", "Apple", /\bAPPLE\b/i],
  ["samsung", "Samsung", /\bSAMSUNG\b/i],
  ["dji", "DJI", /\bDJI\b/i],
  ["gopro", "GoPro", /\bGOPRO\b/i],
  ["olympus", "Olympus", /\b(?:OLYMPUS|OM DIGITAL SOLUTIONS)\b/i],
  ["om-system", "OM SYSTEM", /\bOM SYSTEM\b/i],
  ["pentax", "Pentax", /\bPENTAX\b/i],
  ["ricoh", "RICOH", /\bRICOH\b/i],
  ["sigma", "Sigma", /\bSIGMA\b/i],
  ["phase-one", "Phase One", /\bPHASE ONE\b/i],
  ["blackmagic", "Blackmagic", /\bBLACKMAGIC(?: DESIGN)?\b/i],
  ["red", "RED", /\bRED DIGITAL CINEMA\b/i],
  ["arri", "ARRI", /\bARRI\b/i],
  ["insta360", "Insta360", /\bINSTA360\b/i],
  ["oneplus", "OnePlus", /\bONEPLUS\b/i],
  ["realme", "realme", /\bREALME\b/i],
  ["google", "Google", /\bGOOGLE\b/i],
  ["motorola", "Motorola", /\bMOTOROLA\b/i],
  ["honor", "HONOR", /\bHONOR\b/i],
  ["nothing", "Nothing", /\bNOTHING\b/i],
  ["nubia", "nubia", /\bNUBIA\b/i],
  ["meizu", "MEIZU", /\bMEIZU\b/i],
  ["zte", "ZTE", /\bZTE\b/i],
  ["asus", "ASUS", /\bASUS\b/i],
  ["sharp", "Sharp", /\bSHARP\b/i],
  ["casio", "Casio", /\bCASIO\b/i],
  ["kodak", "Kodak", /\bKODAK\b/i],
  ["other", "其他设备", null],
]);
function albumDeviceBrand(item) {
  const camera = String(item?.camera || "").trim();
  if (!camera) return null;
  for (const [id, , pattern] of DEVICE_BRANDS) {
    if (pattern?.test(camera)) return id;
  }
  return "other";
}
const CAMERA_MANUFACTURER_PREFIX =
  /^(?:NIKON CORPORATION|CANON INC\.?|SONY CORPORATION|FUJIFILM CORPORATION|PANASONIC CORPORATION|OLYMPUS CORPORATION|OM DIGITAL SOLUTIONS CORPORATION|RICOH IMAGING COMPANY(?:,? LTD\.?)?|HASSELBLAD(?: AB)?|LEICA CAMERA AG|SAMSUNG ELECTRONICS(?: CO\.,? LTD\.?)?|APPLE INC\.?|HUAWEI TECHNOLOGIES(?: CO\.,? LTD\.?)?|XIAOMI(?: COMMUNICATIONS(?: CO\.,? LTD\.?)?)?|GOOGLE LLC|MOTOROLA MOBILITY LLC)\s+/i;

function cameraDisplayName(camera) {
  let value = String(camera || "").trim();
  let next = value.replace(CAMERA_MANUFACTURER_PREFIX, "").trim();
  while (next && next !== value) {
    value = next;
    next = value.replace(CAMERA_MANUFACTURER_PREFIX, "").trim();
  }
  return value;
}

function fileNameStem(name) {
  const value = String(name || "").trim();
  const dot = value.lastIndexOf(".");
  return dot > 0 ? value.slice(0, dot) : value;
}
const itemExtension = (item) => {
  const name = String(item?.name || item?.path || "");
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
};
const normalizeItemRating = (value) =>
  Math.max(0, Math.min(5, Math.round(Number(value) || 0)));
const ratingStarsMarkup = (rating) =>
  Array.from(
    { length: rating },
    (_, index) =>
      `<span class="tile-rating-star is-filled" aria-hidden="true" data-star="${index + 1}">${ICON_STAR}</span>`,
  ).join("");
function albumItemType(item) {
  if (isLivePhoto(item)) return "live";
  const extension = itemExtension(item);
  if (extension === ".heic" || extension === ".heif") return "heic";
  if (extension === ".jpg" || extension === ".jpeg") return "jpg";
  if (extension === ".png") return "png";
  if (RAW_TYPE_EXTENSIONS.has(extension)) return "raw";
  return "other";
}
const availableAlbumTypes = () =>
  ALBUM_TYPES.filter(
    ([value]) =>
      value === "all" ||
      state.albumItems.some((item) => albumItemType(item) === value),
  );
const extensionFilterKey = (item) => {
  const extension = itemExtension(item).slice(1);
  if (extension === "jpeg" || extension === "jfif") return "jpg";
  if (extension === "heif") return "heic";
  if (extension === "tiff") return "tif";
  return extension || "unknown";
};
const locationFilterMatches = (item) => {
  if (state.locationFilter === "all") return true;
  const hasLocation = Boolean(locationCoordinate(item));
  const modified = hasRestorableLocation(item);
  const metadataPending = item?.metaState === "pending";
  if (state.locationFilter === "located") return hasLocation;
  if (state.locationFilter === "unlocated")
    return !metadataPending && !hasLocation;
  if (state.locationFilter === "modified") return modified;
  if (state.locationFilter === "unmodified")
    return !metadataPending && !modified;
  return true;
};
const extensionFilterBaseItems = () =>
  state.locationFilter === "all" && state.filterKind === "all" &&
  state.typeKind === "all" && state.deviceKind === "all"
    ? state.albumItems.slice()
    : state.albumItems.filter(
    (item) =>
      locationFilterMatches(item) &&
      matchesMenuFilters(item, state, false),
  );
/* 照片墙只收照片。实况照片仍以静帧进入，伴随视频不进入子应用。 */
function isPhotoWallCandidate(item) {
  return item?.kind === "photo";
}
function photoWallCandidates(items = state.items) {
  return items.filter(isPhotoWallCandidate);
}
const availableFileExtensions = () =>
  [...new Set(extensionFilterBaseItems().map(extensionFilterKey))].sort(
    collator.compare,
  );
const extensionFilterLabel = (key) => String(key || "").toUpperCase();
/* 没有直属照片、也没有可用子相簿封面的相簿，统一使用同一个蓝色空相簿图标。 */
const usesEmptyAlbumIcon = (album) => album.count === 0;


function livePhotoGlyphHTML() {
  return `<svg viewBox="0 0 18 18">
      <circle cx="9" cy="9" r="2.8" fill="none" stroke="currentColor"
              stroke-width="2.15"/>
      <circle cx="9" cy="9" r="5.35" fill="none" stroke="currentColor"
              stroke-width="0.82"/>
      <circle cx="9" cy="9" r="7.35" fill="none" stroke="currentColor"
              stroke-width="1.08" stroke-linecap="round"
              stroke-dasharray="0.01 1.9"/>
    </svg>`;
}

function measureTitleName(text) {
  const style = getComputedStyle($("#viewTitle"));
  titleNameMeasure.style.font = style.font;
  titleNameMeasure.style.fontWeight = style.fontWeight;
  titleNameMeasure.style.letterSpacing = style.letterSpacing;
  titleNameMeasure.textContent = String(text || " ");
  return Math.max(
    18,
    Math.ceil(titleNameMeasure.getBoundingClientRect().width),
  );
}

function fitTitleNameWidth(text) {
  const slot = $(".title-name-slot");
  const maxWidth = Math.max(48, Math.min(680, window.innerWidth * 0.52));
  const nextWidth = Math.min(maxWidth, measureTitleName(text));
  const currentWidth = slot.getBoundingClientRect().width;

  /* 变长必须立即为完整名称腾出空间，否则新名字会先被挤成省略号；
     变短才走 220ms 过渡，让右侧按钮慢慢回到更靠中间的位置。 */
  if (nextWidth > currentWidth + 0.5) {
    slot.style.transition = "none";
    slot.style.width = `${nextWidth}px`;
    void slot.offsetWidth;
    slot.style.removeProperty("transition");
  } else {
    slot.style.width = `${nextWidth}px`;
  }
}

const titleNameMeasure = document.createElement("span");
titleNameMeasure.className = "title-rename-measure";
titleNameMeasure.setAttribute("aria-hidden", "true");
document.body.append(titleNameMeasure)
