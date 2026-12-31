(() => {
  if (window !== window.top) return;
  const call = (action, args = null) =>
    window.__TAURI_INTERNALS__.invoke("desktop", { action, args });
  // Recheck on monitor or work-area changes without fighting normal dragging.
  const screenKey = () => [devicePixelRatio, screen.availLeft, screen.availTop,
    screen.availWidth, screen.availHeight].join("/");
  let displayKey = screenKey(), fitTimer;
  const checkDisplay = () => {
    const key = screenKey();
    clearTimeout(fitTimer);
    if (key === displayKey) return;
    fitTimer = setTimeout(() => {
      call("fitDisplay").then(() => { displayKey = key; }).catch(console.warn);
    }, 160);
  };
  const watchScale = () => {
    matchMedia("(resolution: " + devicePixelRatio + "dppx)").addEventListener("change", () => {
      checkDisplay();
      watchScale();
    }, {once:true});
  };
  watchScale();
  addEventListener("resize", checkDisplay);
  addEventListener("focus", checkDisplay);
  addEventListener("load", checkDisplay);
  const watch = (action, fn) => {
    const update = () => call(action).then(fn);
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  };
  window.albumWindow = Object.freeze({
    sharpCursor: () => call("sharpCursor"),
    copyItems: (ids) => call("copyItems", ids),
    exportItems: (ids) => call("exportItems", ids),
    cancelExport: (id) => call("cancelExport", id),
    onExportProgress: (fn) => {
      const handler = (e) => fn(e.detail);
      window.addEventListener("fotora-export", handler);
      return () => window.removeEventListener("fotora-export", handler);
    },
    setWindowControlsStyle: (style) => call("controls", style),
    showWhenReady: () => call("ready"),
    minimize: () => call("minimize"),
    close: () => call("close"),
    isMaximized: () => call("maximized"),
    isFullscreen: () => call("fullscreen"),
    toggleMaximize: () => call("toggleMaximize"),
    toggleFullscreen: () => call("toggleFullscreen"),
    onMaximizedChange: (fn) => watch("maximized", fn),
    onFullscreenChange: (fn) => watch("fullscreen", fn),
    getWindowPosition: () => call("position"),
    moveWindow: (x, y) => call("move", [x, y]),
    getSettings: () => call("settings"),
    saveSettings: (settings) => call("save", settings),
    clearAllData: () => call("clear"),
    getDataDir: () => call("directory"),
  });
})();


