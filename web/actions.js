let exportInFlight = false;

function clearExportTask(exportId = "") {
  const task = state.exportTask;
  if (!task || (exportId && task.id !== exportId)) return;
  state.exportTask = null;
  if (/^正在(?:取消)?导出 \d+\/\d+$/.test(state.busy)) state.busy = "";
  renderStatus();
}

function exportProgressBusyText(task) {
  if (task.canceling) {
    return `正在取消导出 ${task.completed}/${task.total}`;
  }
  return `正在导出 ${task.completed}/${task.total}`;
}

window.albumWindow?.onExportProgress?.((progress) => {
  if (!progress || typeof progress !== "object") return;
  const exportId = String(progress.exportId || "");
  if (!exportId) return;
  if (progress.phase === "exporting") {
    const total = Math.max(0, Math.floor(Number(progress.total) || 0));
    const completed = Math.min(
      total,
      Math.max(0, Math.floor(Number(progress.completed) || 0)),
    );
    state.exportTask = {
      id: exportId,
      total,
      completed,
      canceling: Boolean(progress.canceling),
    };
    state.busy = exportProgressBusyText(state.exportTask);
    renderStatus();
  } else if (progress.phase === "done") {
    clearExportTask(exportId);
  }
});

async function cancelActiveExport() {
  const task = state.exportTask;
  if (!task || task.canceling || !window.albumWindow?.cancelExport) return;
  task.canceling = true;
  state.busy = exportProgressBusyText(task);
  renderStatus();
  try {
    const result = await window.albumWindow.cancelExport(task.id);
    if (!result?.ok) throw new Error(result?.error || "取消导出失败");
  } catch (err) {
    if (state.exportTask === task) {
      task.canceling = false;
      state.busy = exportProgressBusyText(task);
      renderStatus();
    }
    toast(`取消导出失败：${err?.message || err}`);
  }
}

async function exportSelectedItems(itemsOverride = null, retryIds = null) {
  const items = Array.isArray(itemsOverride)
    ? itemsOverride
    : selectedItemsInViewOrder();
  if (!items.length) {
    toast("所选项目已变化，请重新选择");
    return;
  }
  if (exportInFlight) {
    toast("正在导出上一组项目，请稍候");
    return;
  }
  if (!window.albumWindow?.exportItems) {
    toast("导出只能在照片桌面应用中使用");
    return;
  }
  if (state.rootImport || rootImportInProgress) {
    toast("正在导入图库，请等待当前任务完成");
    return;
  }
  const menuClosed = closeMenu();
  exportInFlight = true;
  try {
    const root = state.activeRootId;
    const result = await window.albumWindow.exportItems(Array.isArray(retryIds) ? retryIds : itemActionIds(items));
    if (result?.canceled) {
      toast("已取消导出", 2000);
      return;
    }
    if (!result?.ok) throw new Error(result?.error || "导出失败");

    const exported = result.count || 0;
    const skipped = result.skipped || 0;
    const failed = result.failed?.length || 0;
    if (failed) {
      const byId=new Map(items.map(item=>[item.id,item]));
      const failures=result.failed.map(f=>({...f,name:byId.get(f.id)?.name}));
      const revision=state.revision;
      notice("export",tr(`已导出 ${exported} · 跳过 ${skipped} · 失败 ${failed}`,
        `Exported ${exported} · Skipped ${skipped} · Failed ${failed}`),
        [[tr("查看失败项目","Review failures"),()=>failureList(failures,()=>{
          if(root!==state.activeRootId || revision!==state.revision)throw Error(tr("图库已变化，请重新选择项目","Library changed. Please reselect the items."));
          return exportSelectedItems(items,failures.map(f=>f.id));
        })]],0);
      return;
    }
    if (exported) {
      toast(tr(`已导出 ${exported} 项，跳过 ${skipped} 项`,`Exported ${exported} · Skipped ${skipped}`),3000);
      await menuClosed;
      await exitSelection({ reuseGrid: true });
    } else if (skipped) {
      toast("导出完成：所选项目已在目标位置", 2500);
    } else {
      toast("导出完成：没有项目被导出", 2500);
    }
  } catch (err) {
    toast(`导出失败：${err?.message || err}`);
  } finally {
    exportInFlight = false;
    if (state.exportTask) clearExportTask(state.exportTask.id);
  }
}

const selectedTrashAlbumIds = () =>
  [...state.selectedTrashAlbums].filter((id) =>
    state.trashAlbums.some((album) => album.id === id),
  );

const trashSelectionIsEmpty = () =>
  state.selected.size === 0 && state.selectedTrashAlbums.size === 0;

/* 面板上那两行都要用的「XXX」：
   上面一行是「这 XXX 将从磁盘中删除」，红按钮是「删除这 XXX」。
   一张照片 → 张照片；两张以上照片 → 些照片；
   一个视频 → 个视频；多个视频 → 些视频；
   照片和视频混着（哪怕各一张）→ 些项目 */
/* 全选按钮不换元素，只换里面的字：
   旧字先留在原位淡出，新字淡入，同时按键宽度从旧尺寸长到新尺寸。
   顶栏右对齐，所以「取消全选」变宽时，左边缘会一边向左铺开一边完成换字。 */
let selectAllWidthAnim = null;
function syncSelectAllLabel(allSelected) {
  const btn = $("#selectAllBtn");
  const label = btn.querySelector(".pill-label");
  if (!label) return;

  const next = allSelected ? "取消全选" : "全选";
  const nextState = allSelected ? "all" : "none";
  const previousState = btn.dataset.selectAllState;
  if (previousState === nextState) return;
  btn.dataset.selectAllState = nextState;

  /* 语言桥接可能已经把按钮文字翻成英文，不能用 textContent 判断逻辑状态。
     首次建立状态时直接同步文字，不播放一次无意义的交叉动画。 */
  if (previousState == null) {
    label.textContent = next;
    btn.setAttribute("aria-label", next);
    window.FotoraLanguage?.translate?.(btn);
    return;
  }

  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const oldWidth = reducedMotion
    ? 0
    : parseFloat(getComputedStyle(btn).width) || btn.offsetWidth;
  selectAllWidthAnim?.cancel();
  selectAllWidthAnim = null;
  btn.querySelectorAll(".pill-label-ghost").forEach((el) => el.remove());

  const ghost = document.createElement("span");
  ghost.className = "pill-label pill-label-ghost";
  ghost.textContent = label.textContent;
  ghost.setAttribute("aria-hidden", "true");
  label.textContent = next;
  btn.setAttribute("aria-label", next);
  window.FotoraLanguage?.translate?.(btn);
  if (reducedMotion) {
    ghost.remove();
    return;
  }

  btn.append(ghost);
  const newWidth = btn.offsetWidth;
  const timing = {
    duration: TOP_ENTER_MS,
    easing: "cubic-bezier(0.32, 0.72, 0.42, 1)",
    fill: "both",
  };
  const widthAnim = btn.animate(
    [{ width: `${oldWidth}px` }, { width: `${newWidth}px` }],
    timing,
  );
  selectAllWidthAnim = widthAnim;
  widthAnim.onfinish = () => {
    if (selectAllWidthAnim !== widthAnim) return;
    selectAllWidthAnim = null;
    widthAnim.cancel();
  };

  label.animate([{ opacity: 0 }, { opacity: 1 }], timing);
  ghost.animate([{ opacity: 1 }, { opacity: 0 }], timing).onfinish = () =>
    ghost.remove();
}

/* 图库是所有照片的集合，收藏和所有相簿也不是具体相簿，没有“移出到
   另一个相簿”的来源语义。只有打开真实相簿时才允许使用移动。 */
function selectionCanMoveToAlbum() {
  const album =
    typeof state.activeId === "number" ? albumById(state.activeId) : null;
  return Boolean(album && !isUnfiledAlbum(album));
}

let selectionWidthAnimation;
function syncSelbar() {
  const trash = state.activeId === "trash";
  const floating = !trash && !numberingSession;
  const bar = $("#selbar");
  bar.classList.toggle("floating-selection", floating);
  if (floating && bar.inert === Boolean(state.select && !state.copyTarget && state.selected.size)) syncSelectionBar();
  const numbering = Boolean(numberingSession);
  const selectedAlbums = trash ? selectedTrashAlbumIds() : [];
  const none = trash ? trashSelectionIsEmpty() : state.selected.size === 0;
  const total = numbering
    ? numberingEligibleIndexes().length
    : trash
      ? state.items.length + state.trashAlbums.length
      : state.items.length;
  const picked = state.selected.size + selectedAlbums.length;
  const allSelected = total > 0 && picked === total;
  let countText;
  if (trash) {
    const pickedText = picked
      ? trashBulkCountText(selectedItems(), selectedAlbums)
      : state.trashAlbums.length
        ? "0 个项目"
        : "0 张照片";
    countText = uiLanguageIsEnglish()
      ? picked
        ? `${pickedText} selected`
        : state.trashAlbums.length
          ? "0 items selected"
          : "0 photos selected"
      : `已选择 ${pickedText}`;
  } else {
    const numberingUnit = state.selected.size
      ? selectionUnit(selectedItems())
      : uiLanguageIsEnglish()
        ? "items"
        : "个项目";
    const unit = numbering ? numberingUnit : state.selected.size === 1 ? "item" : "items";
    const selectedCount = formatCount(state.selected.size);
    countText = uiLanguageIsEnglish()
      ? numbering
        ? `${selectedCount} ${unit} selected in order`
        : `${selectedCount} ${unit} selected`
      : numbering
        ? `已按顺序选择 ${selectedCount} ${unit}`
        : `已选择 ${selectedCount} 项`;
  }
  const count = $("#selCount");
  /* 计数 odometer-lite：句子里的第一个数字包成 .selbar-count-num，
     数值变化时让新数字从下方滚入定位，批量勾选时不突变。
     中 / 英、编号、回收站各变体都把计数写成数字串，统一命中。 */
  const countHTML = esc(countText).replace(
    /[\d,]+/,
    (digits) => `<span class="selbar-count-num">${digits}</span>`,
  );
  if (count.dataset.html !== countHTML && (!floating || !none)) {
    const resize = floating && !bar.classList.contains("is-collapsed") &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const before = resize ? count.getBoundingClientRect().width : 0;
    selectionWidthAnimation?.cancel();
    const prevValue = count.dataset.value;
    const nextValue = (countText.match(/[\d,]+/) || [""])[0];
    count.dataset.html = countHTML;
    count.dataset.value = nextValue;
    count.innerHTML = countHTML;
    if (before) {
      const after = count.getBoundingClientRect().width;
      if (before !== after) selectionWidthAnimation = count.animate(
        [{width: before + "px"}, {width: after + "px"}],
        {duration: 170, easing: "ease-out"},
      );
    }
    const numEl = count.querySelector(".selbar-count-num");
    if (
      numEl &&
      prevValue !== undefined &&
      prevValue !== nextValue &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      numEl.animate(
        [
          { transform: "translateY(0.55em)", opacity: 0 },
          { transform: "translateY(0)", opacity: 1 },
        ],
        { duration: 180, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
      );
    }
  }
  $("#shareBtn").disabled = true;
  $("#trashSelBtn").disabled = none || numbering;
  $("#shareBtn").hidden = true;
  $("#trashSelBtn").hidden = trash || numbering;
  $("#numberingDoneBtn").hidden = !numbering;
  $("#numberingDoneBtn").disabled = none;
  syncSelectAllLabel(allSelected);
  syncSelectionMenuButton(trash);
  /* 普通相簿的移动操作在更多菜单。
     最近删除：左下角删除、右下角恢复；没选东西时作用于全部 */
  $("#trashDelSelBtn").hidden = !trash;
  $("#trashRestoreSelBtn").hidden = !trash;
  if (trash) {
    const delLabel = none ? "全部删除" : "删除";
    const restoreLabel = none ? "全部恢复" : "恢复";
    $("#trashDelSelBtn .selbar-label").textContent = delLabel;
    $("#trashRestoreSelBtn .selbar-label").textContent = restoreLabel;
    $("#trashDelSelBtn").setAttribute(
      "aria-label",
      none ? "全部删除" : "删除选中的相簿和照片视频",
    );
    $("#trashRestoreSelBtn").setAttribute(
      "aria-label",
      none ? "全部恢复" : "恢复选中的相簿和照片视频",
    );
  }
  syncSelbarRovingFocus();
  syncBackToTop();
  scheduleCornerMaterialSync();
}

function selbarFocusableActions() {
  return [
    ...$("#selbar").querySelectorAll("button:not([hidden]):not(:disabled)"),
  ];
}

function syncSelbarRovingFocus(preferred = null) {
  const bar = $("#selbar");
  const actions = selbarFocusableActions();
  const active = preferred || document.activeElement;
  const target = actions.includes(active) ? active : actions[0] || null;
  for (const button of bar.querySelectorAll("button")) {
    button.tabIndex = button === target ? 0 : -1;
  }
}

$("#selbar").addEventListener("focusin", (event) => {
  if (!(event.target instanceof HTMLButtonElement)) return;
  syncSelbarRovingFocus(event.target);
});

/* 计数那句的量词跟选中的东西走：全是照片说「张照片」，全是视频说「个视频」，
   照片视频混着说「个项目」。一件没选时按照片说（那时候也没别的可报） */
function selectionUnit(items) {
  const videos = items.filter((it) => it.kind === "video").length;
  const photos = items.length - videos;
  if (uiLanguageIsEnglish()) {
    if (photos && videos) return items.length === 1 ? "item" : "items";
    if (videos) return videos === 1 ? "video" : "videos";
    return items.length === 1 ? "photo" : "photos";
  }
  if (photos && videos) return "个项目";
  if (videos) return "个视频";
  return "张照片";
}

/* ---------------- 彻底删除的确认面板 ---------------- */
/* 不用浏览器自带的 confirm（那是系统样式的小对话框，摆在窗口中间，跟相簿不是一套），
   用一张贴着底栏的毛玻璃卡片说明后果、给出取消和删除两条明确出路。
   点面板外面 / 按 Esc / 点取消 = 取消。返回 Promise：确认了是 true，取消了是 false。 */

function captureVisualFrame(el) {
  const style = getComputedStyle(el);
  return {
    opacity: Number(style.opacity),
    transform: style.transform,
  };
}

function visualScaleOf(frame) {
  if (!frame?.transform || frame.transform === "none") return 1;
  try {
    const matrix = new DOMMatrixReadOnly(frame.transform);
    return Math.min(
      Math.hypot(matrix.a, matrix.b),
      Math.hypot(matrix.c, matrix.d),
    );
  } catch {
    return 1;
  }
}

const DIALOG_REDUCED_MS = 80;

/* 取消入场动画前先记住当前画面。快速关闭时从这一帧继续退场，
   不能先跳回 opacity: 1 / scale(1) 再开始淡出。 */
function animateDialogPairOut(card, dim, existingAnims, duration = 120) {
  const cardFrame = captureVisualFrame(card);
  const dimFrame = captureVisualFrame(dim);
  existingAnims.forEach((anim) => anim.cancel());
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const resolvedDuration = reducedMotion ? DIALOG_REDUCED_MS : duration;
  const endScale = Math.min(0.96, visualScaleOf(cardFrame));
  return [
    card.animate(
      [
        cardFrame,
        reducedMotion
          ? { opacity: 0, transform: cardFrame.transform }
          : { opacity: 0, transform: `scale(${endScale})` },
      ],
      {
        duration: resolvedDuration,
        easing: UI_EASE_OUT,
        fill: "forwards",
      },
    ),
    dim.animate([{ opacity: dimFrame.opacity }, { opacity: 0 }], {
      duration: resolvedDuration,
      easing: UI_EASE_OUT,
      fill: "forwards",
    }),
  ];
}

function animateCardOut(
  el,
  existingAnims,
  { duration = 120, endScale = 0.96 } = {},
) {
  const frame = captureVisualFrame(el);
  existingAnims.forEach((anim) => anim.cancel());
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const resolvedDuration = reducedMotion ? DIALOG_REDUCED_MS : duration;
  const scale = Math.min(endScale, visualScaleOf(frame));
  return el.animate(
    [
      frame,
      reducedMotion
        ? { opacity: 0, transform: frame.transform }
        : { opacity: 0, transform: `scale(${scale})` },
    ],
    { duration: resolvedDuration, easing: ASK_EASE_DISMISS, fill: "forwards" },
  );
}

let askOpen = false;
let askDone = null; /* 面板关掉时兑现的那个 resolve */
let askAnims = [];
let askConfirmReadyAt = 0;
let askAnchorBtn = null; /* 确认面板贴着哪颗按钮（centered 时为 null） */
let askCentered = false;
let askWide = false; /* 长文案面板加宽一档，避免每段末尾吊一个字 */

/* 入场：从中心（或贴着的那颗按钮）放大浮现；退场：朝同一个原点缩回去淡出。
   时长直接取 motion.css 那两档共享值：进场 210ms、退场 140ms。 */
const ASK_POP_MS = 210;
const ASK_OUT_MS = 140;
const ASK_EASE_POP = UI_EASE_OUT;
/* 退场反过来用加速曲线：越收越快，不在半路拖泥带水 */
const ASK_EASE_DISMISS = "cubic-bezier(0.4, 0, 1, 1)";
const ASK_CONFIRM_GUARD_MS = 160;

/* 按当前窗口几何重新落位确认面板：窗口缩放时重定位而不是收掉，
   保住用户正在确认的那一步（askDone 那个 Promise 不被打断）。 */
function placeAsk() {
  const card = $("#askCard");
  if (!card) return;
  const pad = 10;
  const main = $(".main").getBoundingClientRect();
  const available = Math.max(200, main.width - pad * 2);
  /* 常规 354；wide 用于「清除所有数据」这类三段长文案，加宽到 420
     让每段最多两行、末尾不吊单字。 */
  card.style.width = `${Math.min(askWide ? 420 : 354, available)}px`;
  const w = card.offsetWidth;
  const h = card.offsetHeight;
  const minTop =
    Math.ceil($(".toolbar").getBoundingClientRect().bottom) + POPOVER_EDGE_GAP;
  if (askCentered || !askAnchorBtn) {
    card.style.left = `${Math.max(pad, (window.innerWidth - w) / 2)}px`;
    card.style.top = `${Math.max(minTop, (window.innerHeight - h) / 2)}px`;
  } else {
    const btn = askAnchorBtn.getBoundingClientRect();
    const minLeft = Math.max(pad, main.left + pad);
    const maxLeft = Math.max(
      minLeft,
      Math.min(window.innerWidth, main.right) - w - pad,
    );
    const left = Math.min(Math.max(minLeft, btn.right - w), maxLeft);
    const limit = $("#selbar").getBoundingClientRect().top - 8;
    const top = Math.max(minTop, limit - h);
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }

  /* 放大入场的原点：居中面板从自己中心长出来；贴按钮的面板从按钮
     中心长出来，看起来像从触发它的那颗按钮展开。 */
  if (askCentered || !askAnchorBtn) {
    card.style.transformOrigin = "50% 50%";
  } else {
    const btn = askAnchorBtn.getBoundingClientRect();
    const axis = (delta, size) =>
      `${Math.min(85, Math.max(15, (delta / size) * 100))}%`;
    card.style.transformOrigin =
      `${axis(btn.left + btn.width / 2 - card.offsetLeft, w)} ` +
      axis(btn.top + btn.height / 2 - card.offsetTop, h);
  }
}

function askConfirm(
  anchorBtn,
  {
    title,
    message,
    note = "",
    actionText,
    centered = false,
    alert = false,
    wide = false,
  },
) {
  const wrap = $("#ask");
  const card = $("#askCard");
  /* alert = 只有一个动作的告知面板（例如「正在导出，稍后再清除数据」），
     和两键确认共用同一张卡片、同一套动效。 */
  card.classList.toggle("is-alert", alert);
  $("#askCancel").hidden = alert;
  $("#askTitle").textContent = uiText(title);
  $("#askMsg").textContent = uiText(message);
  $("#askNote").textContent = uiText(note);
  $("#askNote").hidden = !note;
  $("#askOk").textContent = uiText(actionText);
  wrap.hidden = false;

  askAnchorBtn = anchorBtn || null;
  askCentered = centered;
  askWide = wide;
  placeAsk();

  askOpen = true;
  askConfirmReadyAt = performance.now() + ASK_CONFIRM_GUARD_MS;
  askAnims.forEach((a) => a.cancel());
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const dim = wrap.querySelector(".ask-dim");
  /* 放大浮现：不透明度先到位，缩放再收一点点尾巴。和重命名那类面板是同一套动作，
     只是原点换成 placeAsk() 算出来的那个（居中 = 卡片中心，贴按钮 = 按钮中心）。 */
  askAnims = [
    card.animate(
      reducedMotion
        ? [{ opacity: 0 }, { opacity: 1 }]
        : [
            { opacity: 0, transform: "scale(0.92)" },
            { opacity: 1, transform: "scale(1.004)", offset: 0.72 },
            { opacity: 1, transform: "scale(1)" },
          ],
      {
        duration: reducedMotion ? DIALOG_REDUCED_MS : ASK_POP_MS,
        easing: ASK_EASE_POP,
        fill: "backwards",
      },
    ),
    dim.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: reducedMotion ? DIALOG_REDUCED_MS : ASK_POP_MS,
      easing: ASK_EASE_POP,
      fill: "backwards",
    }),
  ];
  return new Promise((resolve) => {
    askDone = resolve;
  });
}

function askClose(answer) {
  if (!askOpen) return;
  askOpen = false;
  const card = $("#askCard");
  const dim = $("#ask").querySelector(".ask-dim");
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  /* 先记下遮罩当前这一帧：入场还没放完就被关掉时，要从这一帧接着淡出，
     不能先跳回全暗再开始收（animateCardOut 会把入场动画取消掉）。 */
  const dimFrame = captureVisualFrame(dim);
  const out = [
    animateCardOut(card, askAnims, {
      duration: ASK_OUT_MS,
      endScale: 0.95,
    }),
    dim.animate([{ opacity: dimFrame.opacity }, { opacity: 0 }], {
      duration: reducedMotion ? DIALOG_REDUCED_MS : ASK_OUT_MS,
      easing: ASK_EASE_DISMISS,
      fill: "forwards",
    }),
  ];
  askAnims = out;
  out[0].onfinish = () => {
    if (askOpen) return; /* 还没收完又被叫开了：交给新的那次管 */
    askAnims.forEach((a) => a.cancel());
    askAnims = [];
    $("#ask").hidden = true;
  };
  const done = askDone;
  askDone = null;
  if (done) done(answer);
}

/* 点面板外面（透明点击区）= 取消 */
$("#ask").addEventListener("click", (e) => {
  if (e.target.closest("#askCard")) return;
  askClose(false);
});
$("#askCancel").addEventListener("click", () => askClose(false));
$("#askOk").addEventListener("click", () => {
  /* 打开确认面板的那一下点击不能穿透成「确认删除」。 */
  if (performance.now() < askConfirmReadyAt) return;
  askClose(true);
});
/* 窗口缩放时确认面板跟着重定位，不收掉 —— 用户正在确认的那一步不能丢。 */
window.addEventListener("resize", () => {
  if (askOpen) placeAsk();
});

/* ------------------- 带箭头那颗按钮弹出来的相簿列表 ------------------- */

/* 左下角那颗带箭头的按钮：选好照片 / 视频之后，点它挑一个相簿，把它们搬过去。
   做法是 iPadOS 那种小弹窗 —— 一层浅浅的灰蒙在当前这个选择界面上
   （背景还看得见，只是暗下去，不是一整块黑），弹窗就摆在「照片页」自己的左下角
   （紧挨着侧边栏右边那条线），弹出 / 收起的动画跟右上角「⋯」菜单是同一套：
   从按钮那个点弹开，不是从整个窗口的底边滑上来。

   弹窗里就是左侧栏那一列相簿：一级相簿先摆出来，里面还套着相簿的那几行右边带个小箭头
   （跟左侧栏那个一个用法），点它才展开、子相簿缩一格排在下面；点到底的相簿就是搬进去。 */

let pickerOpen = false; /* 弹窗开着没有（光看 hidden 不够：收起动画期间还得算「开着」） */

function syncSidebarModalBlur() {
  const sidebar = $("#sidebar");
  const blocked = state.copyTarget || pickerOpen;
  sidebar.classList.toggle("is-copy-target-disabled", blocked);
  sidebar.inert = blocked;
  document.documentElement.classList.toggle("sidebar-modal-blocked", blocked);
  const railButton = $("#sidebarRailBtn");
  if (railButton) railButton.inert = blocked;
}
let pickerAnims = [];
let pickerExpanded =
  new Set(); /* 列表里展开了哪几个相簿（点开才展开，初始全收着） */
let pickerMotionAnims = []; /* 展开 / 收起子相簿时的高度、行移动和整块上移 */
let pickerScrollRaf = 0;
let pickerExpandSeq = 0;

/* 弹窗直接在最终位置淡入 / 淡出。这里不能再做缩放：
   面板从 0.9 倍放大时，左边缘会短暂往右退，让底下的深色照片从缝里透出来，
   看起来像一条瞬态暗边。淡入不会改变面板占位。 */
const PICKER_IN_MS = 140;
const PICKER_OUT_MS = 130;
/* 顶栏菜单和移动面板都从工具栏分隔线下面留出同一道缝，别让面板顶边压到线上 */
const POPOVER_EDGE_GAP = 10;
/* 移动面板底边和选择模式底栏之间留 2px：看起来更轻，不像直接粘在底栏上 */
const PICKER_BOTTOM_GAP = 2;
/* 一栏排下来顶到窗口外面时，就并成两栏、三栏（最多三栏），这样一眼看得全，
   也不用拉滚动条。不过一行本身有封面有名字，太窄就没法看了，
   所以按弹窗宽度算一下最多能并几栏 */
const PICKER_MAX_COLS = 3;
const PICKER_MIN_COL_W = 250;

/* 选中的这一堆该用什么量词：「张照片」「个视频」「个项目」（前面的数字另给）。
   照片视频混着（哪怕各一张）就笼统说「个项目」 */
function selectionUnit(items) {
  const videos = items.filter((it) => it.kind === "video").length;
  if (uiLanguageIsEnglish()) {
    if (videos && videos < items.length)
      return items.length === 1 ? "item" : "items";
    if (videos) return videos === 1 ? "video" : "videos";
    return items.length === 1 ? "photo" : "photos";
  }
  if (videos && videos < items.length) return "个项目";
  return videos ? "个视频" : "张照片";
}

function pickerRowHTML(album, level) {
  /* 封面跟左侧栏一样用这个相簿里的第一张；一张都没有就画个灰色占位 */
  const albumEmpty = usesEmptyAlbumIcon(album);
  const cover = album.coverIds.length
    ? `<span class="picker-cover"><img src="${coverThumbUrl(
        album.coverIds[0],
        200,
        album.coverVersions?.[album.coverIds[0]],
      )}" alt="" loading="lazy"></span>`
    : `<span class="picker-cover${albumEmpty ? " picker-cover-album-empty" : ""}">${
        albumEmpty ? ICON_EMPTY_ALBUM : ICON_PHOTOS
      }</span>`;
  /* 张数跟相簿卡片一个规矩：一张照片都没有（纯粹装相簿的）就不写 */
  const count = album.count
    ? `<span class="picker-count">${formatCount(album.count)}</span>`
    : "";
  const current = album.id === state.activeId;
  /* 当前正开着的这个相簿：标一下「当前」—— 照片本来就在里面，搬过去等于没搬 */
  const tag = current
    ? `<span class="picker-tag">${esc(uiText("当前"))}</span>`
    : "";
  /* 里面还套着相簿的：右边一个小箭头（跟左侧栏那个一模一样），
     点这一行就是展开 / 收起 —— 一开始都是收着的，点开才看到里面的相簿 */
  const openHere = album.childCount > 0 && pickerExpanded.has(album.id);
  const chev =
    album.childCount > 0
      ? `<span class="picker-chevron${openHere ? " open" : ""}">${ICON_CHEVRON}</span>`
      : "";
  const body = `${cover}<span class="picker-name">${esc(albumDisplayName(album))}</span>${tag}${count}${chev}`;

  if (album.childCount > 0) {
    return `<button class="picker-row${current ? " is-current" : ""}" data-expand="${album.id}"
      style="--level:${level}">${body}</button>`;
  }
  /* 当前这个相簿又没有子相簿：点了也没去处，做成点不动的 */
  if (current)
    return `<div class="picker-row is-current" style="--level:${level}">${body}</div>`;
  return `<button class="picker-row" data-album="${album.id}" style="--level:${level}">${body}</button>`;
}

function pickerChildrenHTML(album, level) {
  const inner = pickerRowsHTML(kidsOf(album.id), level + 1);
  return `<div class="picker-children" data-children-of="${album.id}">
    <div class="picker-children-inner">${inner}</div>
  </div>`;
}

/* 一路铺下来：一级相簿在前，展开之后它里面的相簿紧跟着缩一格排在后面 */
function pickerRowsHTML(list, level) {
  let html = "";
  for (const album of list) {
    html += pickerRowHTML(album, level);
    if (album.childCount > 0 && pickerExpanded.has(album.id)) {
      html += pickerChildrenHTML(album, level);
    }
  }
  return html;
}

function renderPickerList() {
  let html = "";
  for (const root of state.roots) {
    /* 一个一级相簿（连同它展开出来的子相簿）算一组：
       并栏的时候整组一起挪，不会父子被拆到两栏去 */
    for (const album of visibleAlbumCardsOf(root.id)) {
      html += `<div class="picker-group">${pickerRowsHTML([album], 0)}</div>`;
    }
  }
  const list = $("#pickerList");
  list.innerHTML =
    html ||
    (uiLanguageIsEnglish()
      ? '<div class="picker-hint">This is the only album in the library.<br>There is nowhere else to move the items.</div>'
      : '<div class="picker-hint">相簿库里只有当前这一个相簿，<br>没有别的地方可以放。</div>');
}

const pickerChildrenEl = (id) =>
  $(`#pickerList .picker-children[data-children-of="${id}"]`);
const pickerChevronEl = (id) =>
  $(`#pickerList .picker-row[data-expand="${id}"] .picker-chevron`);

/* 和相簿栏共用的缓动：滚动位置没法直接交给 Web Animations，就按同一组
   cubic-bezier(0.33, 0.18, 0.22, 1) 逐帧推进，视觉上跟高度动画同步 */
function cubicBezierEase(x1, y1, x2, y2) {
  const sample = (t, p1, p2) => {
    const u = 1 - t;
    return 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t;
  };
  return (x) => {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 9; i += 1) {
      const mid = (lo + hi) / 2;
      if (sample(mid, x1, x2) < x) lo = mid;
      else hi = mid;
    }
    return sample((lo + hi) / 2, y1, y2);
  };
}
const PICKER_NAV_EASE = cubicBezierEase(0.33, 0.18, 0.22, 1);

function cancelPickerMotion() {
  pickerExpandSeq += 1;
  pickerMotionAnims.forEach((anim) => anim.cancel());
  pickerMotionAnims = [];
  if (pickerScrollRaf) {
    cancelAnimationFrame(pickerScrollRaf);
    pickerScrollRaf = 0;
  }
  document
    .querySelectorAll("#pickerList .picker-children.is-animating")
    .forEach((group) => {
      group.classList.remove("is-animating");
      group.style.height = "";
    });
}

function animatePickerScroll(list, from, to, seq) {
  if (Math.abs(to - from) < 0.5) return;
  const started = performance.now();
  const step = (now) => {
    if (seq !== pickerExpandSeq) return;
    const t = Math.min(1, (now - started) / NAV_MOVE_MS);
    list.scrollTop = from + (to - from) * PICKER_NAV_EASE(t);
    pickerScrollRaf = t < 1 ? requestAnimationFrame(step) : 0;
  };
  pickerScrollRaf = requestAnimationFrame(step);
}

/* 把最终布局量出来（面板撑到目标高度、子相簿完整展开），
   看看列表要往上滚多少，才能让这一整组（相簿自己 + 子相簿）都落在可视区里 */
function pickerRevealScroll(group, list) {
  const listRect = list.getBoundingClientRect();
  const groupRect = group.getBoundingClientRect();
  const contentTop = list.scrollTop + groupRect.top - listRect.top;
  const contentBottom = contentTop + groupRect.height;
  const maxScroll = Math.max(0, list.scrollHeight - list.clientHeight);
  let target = list.scrollTop;
  if (contentBottom > target + list.clientHeight)
    target = contentBottom - list.clientHeight;
  if (contentTop < target) target = contentTop;
  return Math.min(maxScroll, Math.max(0, target));
}

function pickerLimits() {
  const toolbarBottom = Math.ceil($(".toolbar").getBoundingClientRect().bottom);
  const limit = $("#selbar").getBoundingClientRect().top - PICKER_BOTTOM_GAP;
  return { minTop: toolbarBottom + POPOVER_EDGE_GAP, limit };
}

/* 先让面板按内容自然长高（不带上一次的 max-height），再按上下边界收进屏幕 */
function pickerNaturalHeight(sheet, wrap) {
  const before = {
    top: sheet.style.top,
    height: sheet.style.height,
    max: wrap.style.getPropertyValue("--picker-max"),
  };
  sheet.style.top = "0px";
  sheet.style.height = "";
  wrap.style.setProperty("--picker-max", "none");
  const height = Math.round(sheet.getBoundingClientRect().height);
  sheet.style.top = before.top;
  sheet.style.height = before.height;
  if (before.max) wrap.style.setProperty("--picker-max", before.max);
  else wrap.style.removeProperty("--picker-max");
  return height;
}

function pickerTargetHeight(naturalHeight) {
  const { minTop, limit } = pickerLimits();
  const height = Math.min(naturalHeight, Math.max(0, limit - minTop));
  return { height, top: limit - height, minTop, limit };
}

function animatePickerChevron(id, from, to) {
  const el = pickerChevronEl(id);
  if (!el) return null;
  el.getAnimations().forEach((anim) => anim.cancel());
  return el.animate(
    [{ transform: `rotate(${from}deg)` }, { transform: `rotate(${to}deg)` }],
    {
      duration: NAV_CHEVRON_MS,
      easing: NAV_EASE,
      fill: "forwards",
    },
  );
}

function animatePickerGroupRows(group, closing) {
  const from = closing
    ? "translate3d(0, 0, 0)"
    : `translate3d(0, -${NAV_MOVE_Y}px, 0)`;
  const to = closing
    ? `translate3d(0, -${NAV_MOVE_Y}px, 0)`
    : "translate3d(0, 0, 0)";
  return [...group.querySelectorAll(".picker-row")].map((row) =>
    row.animate([{ transform: from }, { transform: to }], {
      duration: NAV_MOVE_MS,
      easing: NAV_EASE,
      fill: closing ? "forwards" : "backwards",
    }),
  );
}

function openPickerGroup(albumId) {
  const seq = pickerExpandSeq;
  const sheet = $("#pickerSheet");
  const wrap = $("#picker");
  const list = $("#pickerList");
  const fromAngle = navChevronAngle(pickerChevronEl(albumId));
  const oldRect = sheet.getBoundingClientRect();
  const oldScroll = list.scrollTop;

  pickerExpanded.add(albumId);
  renderPickerList();
  fitPickerColumns();

  const group = pickerChildrenEl(albumId);
  if (!group) return;
  const inner = group.firstElementChild;
  const fullHeight = inner ? inner.offsetHeight : group.scrollHeight;

  const naturalHeight = pickerNaturalHeight(sheet, wrap);
  const target = pickerTargetHeight(naturalHeight);
  const { minTop, limit } = pickerLimits();
  const available = Math.max(0, limit - minTop);

  /* 先摆到展开后的最终尺寸量滚动目标，再把视觉状态退回收着的时候 */
  wrap.style.setProperty("--picker-max", `${available}px`);
  sheet.style.top = `${target.top}px`;
  sheet.style.height = `${target.height}px`;
  group.style.height = `${fullHeight}px`;
  const targetScroll = pickerRevealScroll(group, list);

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const chevron = reduced ? null : animatePickerChevron(albumId, fromAngle, 90);
  if (reduced) {
    sheet.style.top = `${target.top}px`;
    sheet.style.height = "";
    placePicker();
    list.scrollTop = targetScroll;
    return;
  }

  sheet.style.top = `${oldRect.top}px`;
  sheet.style.height = `${oldRect.height}px`;
  group.classList.add("is-animating");
  group.style.height = "0px";
  list.scrollTop = oldScroll;

  const sheetAnim = sheet.animate(
    [
      { top: `${oldRect.top}px`, height: `${oldRect.height}px` },
      { top: `${target.top}px`, height: `${target.height}px` },
    ],
    {
      duration: NAV_MOVE_MS,
      easing: NAV_EASE,
    },
  );
  const heightAnim = group.animate(
    [{ height: "0px" }, { height: `${fullHeight}px` }],
    {
      duration: NAV_MOVE_MS,
      easing: NAV_EASE,
    },
  );

  pickerMotionAnims = [
    sheetAnim,
    heightAnim,
    ...animatePickerGroupRows(group, false),
  ];
  if (chevron) pickerMotionAnims.push(chevron);
  animatePickerScroll(list, oldScroll, targetScroll, seq);

  heightAnim.onfinish = () => {
    if (seq !== pickerExpandSeq || !group.isConnected) return;
    group.style.height = "";
    group.classList.remove("is-animating");
    sheet.style.height = "";
    placePicker();
    list.scrollTop = targetScroll;
    pickerMotionAnims = [];
  };
}

function closePickerGroup(albumId) {
  const seq = pickerExpandSeq;
  const sheet = $("#pickerSheet");
  const wrap = $("#picker");
  const list = $("#pickerList");
  const group = pickerChildrenEl(albumId);
  if (!group) {
    pickerExpanded.delete(albumId);
    renderPickerList();
    fitPickerColumns();
    return;
  }

  const fromAngle = navChevronAngle(pickerChevronEl(albumId));
  const oldRect = sheet.getBoundingClientRect();
  const oldScroll = list.scrollTop;
  const oldHeight = group.getBoundingClientRect().height;
  pickerExpanded.delete(albumId);

  /* 收起后的自然高度：先把这一组高度收成 0 量一次，再还原到当前高度开始动画 */
  group.classList.add("is-animating");
  group.style.height = "0px";
  const naturalHeight = pickerNaturalHeight(sheet, wrap);
  const target = pickerTargetHeight(naturalHeight);
  const { minTop, limit } = pickerLimits();
  const available = Math.max(0, limit - minTop);

  wrap.style.setProperty("--picker-max", `${available}px`);
  sheet.style.top = `${target.top}px`;
  sheet.style.height = `${target.height}px`;
  const finalMaxScroll = Math.max(0, list.scrollHeight - list.clientHeight);
  const targetScroll = Math.min(oldScroll, finalMaxScroll);

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    renderPickerList();
    fitPickerColumns();
    placePicker();
    list.scrollTop = targetScroll;
    return;
  }

  sheet.style.top = `${oldRect.top}px`;
  sheet.style.height = `${oldRect.height}px`;
  list.scrollTop = oldScroll;
  group.style.height = `${oldHeight}px`;

  const heightAnim = group.animate(
    [{ height: `${oldHeight}px` }, { height: "0px" }],
    {
      duration: NAV_MOVE_MS,
      easing: NAV_EASE,
    },
  );
  const sheetAnim = sheet.animate(
    [
      { top: `${oldRect.top}px`, height: `${oldRect.height}px` },
      { top: `${target.top}px`, height: `${target.height}px` },
    ],
    {
      duration: NAV_MOVE_MS,
      easing: NAV_EASE,
    },
  );
  const chevron = animatePickerChevron(albumId, fromAngle, 0);

  pickerMotionAnims = [
    sheetAnim,
    heightAnim,
    ...animatePickerGroupRows(group, true),
  ];
  if (chevron) pickerMotionAnims.push(chevron);
  animatePickerScroll(list, oldScroll, targetScroll, seq);

  heightAnim.onfinish = () => {
    if (seq !== pickerExpandSeq) return;
    renderPickerList();
    fitPickerColumns();
    placePicker();
    list.scrollTop = targetScroll;
    pickerMotionAnims = [];
  };
}

/* 点一下有子相簿的那一行 = 展开 / 收起：子相簿就在这一行下面往下铺。
   和相簿栏共用高度 / 位移 / 缓动；展开出来的内容顶到底边时，
   列表会顺势往上滚，让被点的那一组连着子相簿一起露出来。 */
function togglePickerExpand(albumId) {
  if (pickerMotionAnims.length || pickerScrollRaf) {
    cancelPickerMotion();
    placePicker();
    fitPickerColumns();
  }
  pickerExpandSeq += 1;
  if (pickerExpanded.has(albumId)) closePickerGroup(albumId);
  else openPickerGroup(albumId);
}

/* 一栏排下来有多少、弹窗最多能用多少地方：一栏装不下就并栏（最多三栏），
   这样既不用拉滚动条，也不会把相簿截在外面。得等弹窗显出来之后再量 ——
   藏着的时候整块是 display:none，量到的高度是 0 */
function fitPickerColumns() {
  const list = $("#pickerList");
  list.style.columnCount = "";
  const need = list.scrollHeight;
  const room = list.clientHeight || need;
  const byHeight = Math.ceil(need / room);
  const byWidth =
    Math.floor($("#pickerSheet").clientWidth / PICKER_MIN_COL_W) || 1;
  const cols = Math.min(PICKER_MAX_COLS, byWidth, Math.max(1, byHeight));
  list.style.columnCount = cols > 1 ? String(cols) : "";
}

/* 摆位置：左边缘跟那颗按钮的左边缘齐平；顶上的位置按「收着的时候」算 ——
   底边正好压在底栏上沿那条线上。内容太高时，顶边最多碰到工具栏
   分隔线下方的留白线，不会压在分隔线上。展开时如果下面装不下，
   面板会向上长（见 openPickerGroup），底边仍贴着底栏。 */
function placePicker() {
  const wrap = $("#picker");
  const sheet = $("#pickerSheet");
  const btn = $("#shareBtn").getBoundingClientRect();
  const { minTop, limit } = pickerLimits();

  sheet.style.left = `${Math.round(btn.left)}px`;
  sheet.style.top = "0px";
  sheet.style.height = "";
  wrap.style.setProperty("--picker-max", "none");
  const height = Math.round(sheet.getBoundingClientRect().height);
  const top = Math.max(minTop, limit - height);
  sheet.style.top = `${top}px`;
  wrap.style.setProperty("--picker-max", `${Math.max(0, limit - top)}px`);
}

function openPicker() {
  if (!selectionCanMoveToAlbum()) return;
  const items = selectedItems();
  if (!items.length) return;
  const wrap = $("#picker");
  const sheet = $("#pickerSheet");

  /* 每次都收着开始：一级相簿先摆出来，有子相簿的点了才展开 */
  cancelPickerMotion();
  pickerExpanded = new Set();
  renderPickerList();
  wrap.hidden = false;
  pickerOpen = true;
  syncSidebarModalBlur();
  syncToolbarForState();
  /* 先把上一轮没播完的动画撤掉：下面要量的是「没有缩放」时的真实位置 */
  cancelPickerAnims();

  placePicker();
  fitPickerColumns();

  /* 按钮保持悬停的样子：面板还开着的时候一眼看得出它是从哪儿出来的 */
  $("#shareBtn").classList.add("is-open");

  pickerAnims = [
    sheet.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: PICKER_IN_MS,
      easing: "ease-out",
      fill: "backwards",
    }),
  ];
}

function cancelPickerAnims() {
  pickerAnims.forEach((a) => a.cancel());
  pickerAnims = [];
}

function closePicker() {
  if (!pickerOpen) return;
  pickerOpen = false;
  syncSidebarModalBlur();
  syncToolbarForState();
  const wrap = $("#picker");
  const sheet = $("#pickerSheet");

  cancelPickerMotion();
  $("#shareBtn").classList.remove("is-open");
  const startOpacity = Number(getComputedStyle(sheet).opacity);
  cancelPickerAnims();
  /* 收起来也只淡出，不缩小，免得退出时又从左边露出底下照片 */
  const anim = sheet.animate([{ opacity: startOpacity }, { opacity: 0 }], {
    duration: PICKER_OUT_MS,
    easing: UI_EASE_OUT,
    fill: "forwards",
  });
  pickerAnims = [anim];
  anim.onfinish = () => {
    if (pickerOpen) return; /* 还没收完又被叫开了：交给新的那次管 */
    cancelPickerAnims();
    $("#shareBtn").classList.remove("is-open");
    wrap.hidden = true;
  };
}

/* 没工夫放动画的时候（换相簿、退出选择模式）：立刻收掉，别让它飘在下一屏上 */
function hidePickerNow({ syncChrome = true } = {}) {
  cancelPickerMotion();
  cancelPickerAnims();
  pickerOpen = false;
  syncSidebarModalBlur();
  if (syncChrome) syncToolbarForState();
  $("#shareBtn").classList.remove("is-open");
  $("#picker").hidden = true;
}

/* 点一行：有子相簿的是展开 / 收起，其余的是把选中的东西搬进去；
   点弹窗以外的地方 = 收回弹窗（背后该发生什么照常发生，跟「⋯」菜单一个脾气） */
$("#picker").addEventListener("click", (e) => {
  const expand = e.target.closest("[data-expand]");
  if (expand) return togglePickerExpand(Number(expand.dataset.expand));
  const row = e.target.closest("[data-album]");
  if (row) return moveSelectedTo(Number(row.dataset.album));
  if (e.target.closest("#pickerSheet")) return;
  closePicker();
});

/* 窗口缩放时相簿选择弹窗按当前按钮 / 侧边栏几何重定位，保住展开状态与搬移意图。 */
window.addEventListener("resize", () => {
  if (pickerOpen) {
    placePicker();
    fitPickerColumns();
  }
});

/* 左下角那颗带箭头的按钮 = 开 / 关这个弹窗（跟右上角那颗「⋯」一样，再点一下收起来） */
$("#shareBtn").addEventListener("click", () =>
  pickerOpen ? closePicker() : openPicker(),
);

/* 软件内移动：只改相簿关联，真实文件路径和所在文件夹都不变。 */
let movingSelected = false;
async function moveSelectedTo(albumId) {
  if (movingSelected) {
    toast("正在移动到相簿，请稍候");
    return;
  }
  const items = selectedItems();
  const target = albumById(albumId);
  if (!items.length || !target) return;
  if (
    typeof state.activeId === "number" &&
    Number(state.activeId) === Number(albumId)
  )
    return;
  closePicker();

  const ids = itemActionIds(items);
  if (!ids.length) return;
  movingSelected = true;
  const beforeLayout = capturePhotoLayout();
  const previousItemIds = state.items.map((item) => Number(item.id));
  const scrollTop = $("#content").scrollTop;
  const beforeAlbums = state.albums;
  const snapshot = capturePhotoRemovalSnapshot();
  const sourceAlbum =
    typeof state.activeId === "number" ? albumById(state.activeId) : null;

  /* 与删除相同：接口先出发，选中项在下一帧立即从当前相簿退场，
     后面的照片用旧坐标做连续补位，不再等网络回来才一起跳位。 */
  const request = api("/api/items/move", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      ids,
      albumId,
      sourceAlbumId:
        sourceAlbum && !isUnfiledAlbum(sourceAlbum) ? sourceAlbum.id : null,
    }),
  });
  /* 移动全程不在底栏显示进度，保持照片墙稳定。 */
  quietUntil = Date.now() + 5000;
  let ghosts = [];
  let moveSucceeded = false;
  try {
    ghosts = commitOptimisticPhotoRemoval(
      items,
      beforeLayout,
      previousItemIds,
      scrollTop,
    );
    const res = await request;
    moveSucceeded = true;
    const failedCount = Array.isArray(res.result?.failed)
      ? res.result.failed.length
      : 0;
    const movedCount = Number(res.result?.moved) || 0;
    applyState(res.state);
    state.copyTarget = false;
    state.copyTargetParentId = null;
    copyTargetMode = "add";
    contextAddToAlbumPending = false;
    /* 逻辑移动完成后，选中的东西已经不在当前相簿里了 */
    state.select = false;
    clearSelection();

    /* 全部移动成功时复用已经补好位的当前 DOM；若有部分失败，
       再用服务端最终列表静默校准，避免残留已失败的格子。 */
    if (failedCount || movedCount < ids.length) {
      await reloadActiveCollection();
      render({ holdReveal: true });
      $("#content").scrollTop = scrollTop;
      revealRightContent();
    } else {
      rebaseRenderedContentViewAfterMetadataUpdate();
      renderSidebar();
      syncToolbarForState();
      syncSelectionBar();
      syncBackToTop();
    }
    await preloadChangedCoverThumbs(beforeAlbums, res.state);
    state.busy = "";

    /* 磁盘没有变化，继续保持静默，避免自动刷新造成闪动。 */
    quietUntil = Date.now() + 5000;
    await flushPendingUpdate();
    /* 自己先把移动引起的版本变化记下来，避免下一次轮询再弹刷新提示。 */
    lastRev = (await api("/api/revision")).rev;
  } catch (err) {
    if (!moveSucceeded)
      restorePhotoRemovalSnapshot(snapshot, ghosts, scrollTop);
    alert(err.message);
  } finally {
    movingSelected = false;
    state.busy = "";
    renderStatus();
  }
}

let copyTargetScrollTop = 0;
let addingToAlbum = false;
let copyTargetMode = "add";

function openCopyTargetView(mode = "add") {
  if (!state.select || !selectedItems().length) return;
  closeMenu();
  hidePickerNow();
  copyTargetScrollTop = $("#content").scrollTop;
  copyTargetMode = mode === "move" ? "move" : "add";
  state.copyTarget = true;
  state.copyTargetParentId = null;
  render();
  $("#content").scrollTop = 0;
}

function closeCopyTargetView() {
  if (!state.copyTarget) return;
  const fromContext = contextAddToAlbumPending;
  contextAddToAlbumPending = false;
  state.copyTarget = false;
  state.copyTargetParentId = null;
  copyTargetMode = "add";
  if (fromContext) {
    state.select = false;
    clearSelection();
    state.cursor = -1;
  }
  render();
  $("#content").scrollTop = copyTargetScrollTop;
}

function openCopyTargetGroup(albumId) {
  const album = albumById(albumId);
  if (!album || album.childCount < 1) return;
  state.copyTargetParentId = album.id;
  render();
  $("#content").scrollTop = 0;
}

function backCopyTargetLevel() {
  const current =
    state.copyTargetParentId == null
      ? null
      : albumById(state.copyTargetParentId);
  if (!current) {
    closeCopyTargetView();
    return;
  }
  state.copyTargetParentId = current.parentId == null ? null : current.parentId;
  render();
  $("#content").scrollTop = 0;
}

async function addSelectedToAlbum(albumId) {
  if (addingToAlbum) return;
  const items = selectedItems();
  const target = albumById(albumId);
  if (!items.length || !target) return;
  addingToAlbum = true;
  try {
    const beforeAlbums = state.albums;
    const res = await api("/api/items/add-to-album", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: itemActionIds(items), albumId }),
    });
    applyState(res.state);
    contextAddToAlbumPending = false;
    state.copyTarget = false;
    state.copyTargetParentId = null;
    state.select = false;
    clearSelection();
    await reloadActiveCollection();
    await preloadChangedCoverThumbs(beforeAlbums, res.state);
    render({ holdReveal: true });
    $("#content").scrollTop = copyTargetScrollTop;
    if (albumById(state.activeId) && state.items.length) revealRightContent();
    else releaseContentReveal();
    lastRev = (await api("/api/revision")).rev;
    flushPendingUpdate();
  } catch (err) {
    alert(err.message);
  } finally {
    addingToAlbum = false;
  }
}

let favoriteInFlight = false;

function applyFavoriteState(ids, favorite) {
  const changed = new Set(ids || []);
  const stamp = Date.now();
  for (const item of [
    ...state.albumItemsRaw,
    ...state.albumItems,
    ...state.items,
  ]) {
    if (!changed.has(item.id)) continue;
    item.favorite = favorite ? 1 : 0;
    if (favorite) item.favoriteAt = item.favoriteAt || stamp;
    else delete item.favoriteAt;
  }
  return changed;
}

function syncFavoriteTileState(id, favorite) {
  const index = state.items.findIndex((item) => Number(item.id) === Number(id));
  if (index < 0) return;
  const tile = document.querySelector(
    `.photo-grid .tile[data-index="${index}"]`,
  );
  if (!tile) return;
  tile.classList.toggle("is-favorite", favorite);
  const shot = tile.querySelector(".shot");
  if (!shot) return;
  let heart = shot.querySelector(".tile-heart");
  if (!favorite) {
    heart?.remove();
    return;
  }
  if (heart) return;
  heart = document.createElement("span");
  heart.className = "tile-heart";
  heart.innerHTML = ICON_FAVORITES;
  shot.insertBefore(heart, shot.querySelector(".tile-rating, .tile-check"));
}

async function saveFavorite(ids, favorite) {
  const res = await api("/api/items/favorite", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids: itemActionIdsFromIds(ids), favorite }),
  });
  applyState(res.state);
  const changed = applyFavoriteState(res.ids || [], favorite);
  try {
    lastRev = (await api("/api/revision")).rev;
  } catch {}
  return changed;
}

/* 收藏是给项目加一个索引标记：原文件不动，也不会从当前相簿消失；
   左侧「收藏」只是把带标记的项目再列一遍。 */
async function favoriteItems(items) {
  if (favoriteInFlight) return false;
  if (!items.length) return false;
  const makeFavorite = !items.every((item) => !!item.favorite);
  const removingFromFavorites = state.activeId === "favorites" && !makeFavorite;
  const beforeLayout = removingFromFavorites ? capturePhotoLayout() : null;
  const previousItemIds = removingFromFavorites
    ? state.items.map((item) => Number(item.id))
    : null;
  const scrollTop = $("#content").scrollTop;
  favoriteInFlight = true;
  let succeeded = false;
  try {
    const changed = await saveFavorite(
      items.map((item) => item.id),
      makeFavorite,
    );

    /* 在收藏页取消收藏时，项目应当当场离开这一页；其他页面保留选中态，
       方便连续把几组项目加进收藏。 */
    if (state.activeId === "favorites" && !makeFavorite && changed.size) {
      const removedItems = items.filter(
        (item) => changed.has(item.id) || changed.has(Number(item.id)),
      );
      commitOptimisticPhotoRemoval(
        removedItems,
        beforeLayout,
        previousItemIds,
        scrollTop,
      );
    }

    if (state.activeId === "favorites" && state.favoriteCount === 0) {
      await navigateFromEmptyFavorites();
    } else if (
      state.activeId === "favorites" &&
      !makeFavorite &&
      changed.size
    ) {
      syncToolbarForState();
      syncSelectionBar();
      syncSelbar();
      syncBackToTop();
    } else {
      for (const id of changed) syncFavoriteTileState(id, makeFavorite);
      rebaseRenderedContentViewAfterMetadataUpdate();
      renderSidebar();
    }
    succeeded = true;
  } catch (err) {
    alert(err.message);
  } finally {
    favoriteInFlight = false;
  }
  return succeeded;
}

async function favoriteSelectedItems(itemsOverride = null) {
  const items = Array.isArray(itemsOverride)
    ? itemsOverride
    : selectedItemsInViewOrder();
  if (!items.length) return;
  const makeFavorite = !items.every((item) => !!item.favorite);
  if (await favoriteItems(items)) {
    toast(
      makeFavorite
        ? `已收藏 ${items.length} 个项目`
        : `已取消收藏 ${items.length} 个项目`,
    );
    if (state.select) exitSelection();
  }
}

let ratingInFlight = false;

function patchItemsById(ids, patch) {
  const wanted = new Set((ids || []).map(Number));
  if (!wanted.size || typeof patch !== "function") return new Set();
  const visited = new WeakSet();
  const changed = new Set();
  for (const collection of [
    state.items,
    state.albumItemsRaw,
    state.albumItems,
    state.locationItemsRaw,
    state.albumMapItems,
  ]) {
    for (const item of collection || []) {
      const id = Number(item?.id);
      if (!wanted.has(id) || visited.has(item)) continue;
      visited.add(item);
      patch(item);
      changed.add(id);
    }
  }
  return changed;
}

/* 单张/少量项目修改后的原地刷新：只重建受影响的格子与信息卡/查看器，
   不重新拉取整片集合。resort=true 时本地重排并重渲染（仍不走网络）。 */
function refreshItemsInPlace(
  ids,
  { resort = false, replaceTiles = true } = {},
) {
  const set = new Set((ids || []).map(Number));
  if (!set.size) return;
  if (resort) {
    state.items = sortAlbumItems(state.items, state.itemSort);
    render();
    for (const id of set) refreshOpenItemInfo(id);
    return;
  }
  const grid = replaceTiles
    ? document.querySelector("#content .photo-grid")
    : null;
  if (grid) {
    for (const tile of [
      ...grid.querySelectorAll(":scope > .tile[data-index]"),
    ]) {
      const index = Number(tile.dataset.index);
      const item = state.items[index];
      if (!item || !set.has(Number(item.id))) continue;
      const pos = {
        left: tile.style.left,
        top: tile.style.top,
        width: tile.style.width,
        height: tile.style.height,
      };
      const tpl = document.createElement("template");
      tpl.innerHTML = itemTile(item, index);
      const fresh = tpl.content.firstElementChild;
      if (!fresh) continue;
      fresh.style.left = pos.left;
      fresh.style.top = pos.top;
      fresh.style.width = pos.width;
      fresh.style.height = pos.height;
      tile.replaceWith(fresh);
    }
    observeGalleryImageTiles([grid]);
  }
  for (const id of set) refreshOpenItemInfo(id);
  rebaseRenderedContentViewAfterMetadataUpdate();
  renderSidebar();
}

function applyRatingState(ids, rating) {
  const changed = new Set(ids || []);
  const value = normalizeItemRating(rating);
  for (const list of new Set([state.albumItemsRaw, state.albumItems, state.items])) {
    for (const item of list) {
      if (changed.has(item.id)) item.rating = value;
    }
  }
  rebaseRenderedContentViewAfterMetadataUpdate();
  return changed;
}

async function saveItemRating(ids, rating) {
  const res = await api("/api/items/rating", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids, rating: normalizeItemRating(rating) }),
  });
  const value = normalizeItemRating(res.rating);
  applyState(res.state);
  applyRatingState(res.ids?.length ? res.ids : ids, value);
  try {
    lastRev = (await api("/api/revision")).rev;
  } catch {}
  return value;
}

async function restoreSelectedRating(itemsOverride = null) {
  if (ratingInFlight) return false;
  const source = Array.isArray(itemsOverride)
    ? itemsOverride
    : selectedItemsInViewOrder();
  const photos = source.filter(hasRestorableRating);
  if (!photos.length) return false;
  ratingInFlight = true;
  try {
    await saveItemRating(itemActionIds(photos), 0);
    render();
    toast(`已还原 ${photos.length} 张照片的评级`);
    return true;
  } catch (err) {
    alert(err.message);
    return false;
  } finally {
    ratingInFlight = false;
  }
}

function dateMetadataChangesCurrentOrder() {
  if (state.activeId === "locations") {
    return state.locationSubview !== "map";
  }
  if (state.activeId === "library" || Number.isInteger(state.activeId)) {
    /* 相簿开启时间分组后顺序同样由拍摄时间决定，日期改动要重新归位。 */
    return (
      state.libraryTimelineMode !== "all" ||
      state.itemSort === "newest" ||
      state.itemSort === "oldest"
    );
  }
  return (
    state.activeId === "favorites" &&
    (state.itemSort === "newest" || state.itemSort === "oldest")
  );
}

/* 信息卡关闭后，用已经写入前端状态的拍摄时间重新排列当前集合。
   这里只更新派生顺序，不重新请求整片集合；关闭动画先用原槽位收尾，
   随后再把同一批照片节点连续移到新位置。 */
function resortActiveCollectionForNewCaptureTime() {
  if (state.activeId === "library") {
    state.albumItems = sortLibraryAlbumItems();
    state.items = visibleAlbumItems();
    return true;
  }
  if (state.activeId === "favorites") {
    state.albumItems = sortAlbumItems(state.albumItemsRaw, state.itemSort);
    state.items = visibleAlbumItems();
    return true;
  }
  if (Number.isInteger(state.activeId)) {
    /* 相簿开了时间分组就与图库一样按时间归位，否则保持当前排序偏好。 */
    state.albumItems =
      state.libraryTimelineMode !== "all"
        ? sortLibraryAlbumItems()
        : sortAlbumItems(state.albumItemsRaw, state.itemSort);
    state.items = visibleAlbumItems();
    return true;
  }
  if (state.activeId === "locations" && state.locationSubview !== "map") {
    const keptIds = new Set(state.items.map((item) => Number(item.id)));
    state.items = sortedLocationItems().filter((item) =>
      keptIds.has(Number(item.id)),
    );
    return true;
  }
  return false;
}

/* 把菜单里选的拍摄时间写入“照片”的软件覆盖层。成功后按有效时间重排当前视图，
   并从选择模式返回普通浏览状态；需要换槽位的照片用 FLIP 连续移动。 */
async function saveSelectedItemDate(ms, items) {
  if (!items.length) return false;
  const ids = itemActionIds(items);
  const scrollTop = $("#content").scrollTop;
  const beforeLayout = capturePhotoLayout();
  const wasSelecting = state.select;
  quietUntil = Date.now() + 6000;
  state.busy = "正在保存到“照片”…";
  renderStatus();
  try {
    const res = await api("/api/items/date", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, takenAt: ms }),
    });
    applyState(res.state);
    const changed = new Set(res.ids || []);
    patchItemsById([...changed], (item) => {
      item.taken_at = ms;
    });
    const menuClosed = closeMenu();
    await menuClosed;
    const changesOrder = dateMetadataChangesCurrentOrder();
    /* 时间只影响按时间排序的顺序。需要换槽位时重载结构，但复用已显示的
       缩略图节点并在新旧坐标之间做一次统一 FLIP；其它排序只原地刷新。 */
    if (wasSelecting) {
      if (changesOrder) {
        await reloadActiveCollection();
        state.copyTarget = false;
        state.copyTargetParentId = null;
        contextAddToAlbumPending = false;
        state.select = false;
        numberingSession = null;
        clearSelection();
        state.cursor = -1;
        renderPhotoOrderingChange(beforeLayout, { scrollTop });
        await flushPendingUpdate();
      } else {
        rebaseRenderedContentViewAfterMetadataUpdate();
        state.cursor = -1;
        await exitSelection({ reuseGrid: true });
      }
    } else if (changesOrder) {
      await reloadActiveCollection();
      renderPhotoOrderingChange(beforeLayout, { scrollTop });
    } else {
      refreshItemsInPlace(res.ids || ids, { replaceTiles: false });
    }
    if (wasSelecting || changesOrder) {
      for (const id of changed) refreshOpenItemInfo(id);
    }
    lastRev = (await api("/api/revision")).rev;
    $("#content").scrollTop = scrollTop;
    const failed = (res.failed || []).length;
    toast(
      failed
        ? `已保存 ${changed.size} 项，${failed} 项没能保存`
        : changed.size === 1
          ? "已更新拍摄时间"
          : `已更新 ${changed.size} 项拍摄时间`,
    );
    return true;
  } catch (err) {
    alert(err.message);
    return false;
  } finally {
    state.busy = "";
    renderStatus();
  }
}

async function saveSelectedCameraDevice(deviceId, itemsOverride = null) {
  const items = Array.isArray(itemsOverride)
    ? itemsOverride
    : selectedItemsInViewOrder();
  if (!items.length) return false;
  const ids = itemActionIds(items);
  const wasSelecting = state.select;
  const menuClosed = closeMenu();
  quietUntil = Date.now() + 6000;
  state.busy = deviceId ? "正在保存拍摄设备…" : "正在还原设备…";
  renderStatus();
  try {
    const res = await api("/api/items/camera", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids, deviceId }),
    });
    applyState(res.state);
    const changed = new Set(res.ids || []);
    const camera = CAMERA_DEVICE_OPTIONS.find(
      (option) => option.id === deviceId,
    );
    const label = res.cameraLabel || camera?.label || "";
    patchItemsById([...changed], (item) => {
      item.cameraOverride = deviceId || null;
      if (deviceId) {
        item.camera = label;
        if (camera?.lens) item.lens = camera.lens;
      } else {
        item.camera = item.originalCamera || "";
        item.lens = item.originalLens || "";
      }
    });
    lastRev = (await api("/api/revision")).rev;
    /* 设备不影响排序/成员：只原地刷新受影响格子，不整片重载。 */
    if (wasSelecting) {
      rebaseRenderedContentViewAfterMetadataUpdate();
      state.cursor = -1;
      await menuClosed;
      await exitSelection({ reuseGrid: true });
    } else {
      refreshItemsInPlace(res.ids || ids, { replaceTiles: false });
    }
    if (wasSelecting) {
      for (const id of changed) refreshOpenItemInfo(id);
    }
    const failed = res.failed?.length || 0;
    toast(
      deviceId
        ? `拍摄设备已改为 ${label}${failed ? `，${failed} 项失败` : ""}`
        : `已还原设备${failed ? `，${failed} 项失败` : ""}`,
    );
    return true;
  } catch (err) {
    alert(err.message);
    return false;
  } finally {
    state.busy = "";
    renderStatus();
  }
}

async function restoreSelectedMetadata(kind, itemsOverride = null) {
  const restoringLocation = kind === "location";
  const items = Array.isArray(itemsOverride)
    ? itemsOverride
    : selectedItemsInViewOrder();
  if (!items.length) return false;
  const ids = itemActionIds(items);
  const beforeLayout = capturePhotoLayout();
  const scrollTop = $("#content").scrollTop;
  const wasSelecting = state.select;
  const menuClosed = closeMenu();
  quietUntil = Date.now() + 6000;
  state.busy = restoringLocation ? "正在还原位置…" : "正在还原拍摄时间…";
  renderStatus();
  try {
    const res = await api(
      restoringLocation
        ? "/api/items/restore-location"
        : "/api/items/restore-date",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      },
    );
    applyState(res.state);
    if (restoringLocation) invalidateLocationItems();
    await menuClosed;
    await reloadActiveCollection();
    const restored = new Set(res.ids || []);
    if (wasSelecting) {
      state.copyTarget = false;
      state.copyTargetParentId = null;
      contextAddToAlbumPending = false;
      state.select = false;
      numberingSession = null;
      clearSelection();
    }
    state.cursor = -1;
    /* 还原会让时间顺序或地点成员发生变化，但照片本身仍然有效。
       沿用原缩略图节点做 FLIP，避免先闪出新网格再补位。 */
    renderPhotoOrderingChange(beforeLayout, { scrollTop });
    for (const id of restored) refreshOpenItemInfo(id);
    try {
      lastRev = (await api("/api/revision")).rev;
    } catch {}
    const failed = res.failed?.length || 0;
    const changed = restored.size;
    toast(
      failed
        ? `已还原 ${changed} 项，${failed} 项失败`
        : restoringLocation
          ? `已还原 ${changed} 项位置`
          : `已还原 ${changed} 项拍摄时间`,
    );
    return changed > 0;
  } catch (err) {
    alert(err.message);
    return false;
  } finally {
    state.busy = "";
    renderStatus();
  }
}

/* 查看器里一次只修改正在看的这一项。保存后按新时间重新排序，
   但让查看器继续停在这张照片 / 视频上，不把画面跳去别的项目。 */
async function saveViewerItemDate(ms, item) {
  if (!item) return false;
  const editedId = item.id;
  const beforeLayout = capturePhotoLayout();
  const scrollTop = $("#content").scrollTop;
  quietUntil = Date.now() + 6000;
  try {
    const res = await api("/api/items/date", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: itemActionIds([item]), takenAt: ms }),
    });
    applyState(res.state);
    const changed = new Set(res.ids?.length ? res.ids : [editedId]);
    patchItemsById([...changed], (entry) => {
      entry.taken_at = ms;
    });
    const changesOrder = dateMetadataChangesCurrentOrder();
    if (state.activeId === "trash") await loadTrash();
    else if (changesOrder) await reloadActiveCollection();

    const nextIndex = state.items.findIndex((entry) => entry.id === editedId);
    if (nextIndex >= 0) {
      viewerIndex = nextIndex;
      state.cursor = nextIndex;
      state.zoomAnchorId = editedId;
    }
    if (changesOrder || state.activeId === "trash") {
      renderPhotoOrderingChange(beforeLayout, { scrollTop });
    } else {
      refreshItemsInPlace([...changed], { replaceTiles: false });
    }

    const shown = state.items[viewerIndex];
    if (shown) {
      $("#viewerTitle").textContent = shown.name;
      $("#viewerCounter").textContent =
        `${viewerIndex + 1}/${state.items.length}`;
      $("#viewer").classList.toggle("has-multi", state.items.length > 1);
      refreshOpenItemInfo(editedId);
    }
    lastRev = (await api("/api/revision")).rev;
    return !(res.failed || []).length;
  } catch {
    return false;
  }
}

/* 从当前相簿移出：只取消照片与这个相簿的归类关系，原文件仍留在磁盘
   并继续出现在图库。与删除和移动共用乐观移除流程，先退场补位，
   再由接口确认。 */
let removingFromAlbum = false;
async function removeSelectedFromAlbum(
  itemsOverride = null,
  {
    albumId: providedAlbumId = null,
    beforeLayout: providedBeforeLayout = null,
  } = {},
) {
  if (removingFromAlbum) {
    toast("正在移出相簿，请稍候");
    return;
  }
  const activeAlbumId =
    typeof state.activeId === "number" ? state.activeId : null;
  const requestedAlbumId =
    providedAlbumId == null ? null : Number(providedAlbumId);
  const albumId =
    Number.isInteger(requestedAlbumId) && requestedAlbumId > 0
      ? requestedAlbumId
      : activeAlbumId;
  const items = Array.isArray(itemsOverride) ? itemsOverride : selectedItems();
  if (!albumId || !items.length) return;
  const ids = itemActionIds(items);
  if (!ids.length) return;
  removingFromAlbum = true;
  const beforeLayout = providedBeforeLayout || capturePhotoLayout();
  const previousItemIds = state.items.map((item) => Number(item.id));
  const scrollTop = $("#content").scrollTop;
  const beforeAlbums = state.albums;
  const snapshot = capturePhotoRemovalSnapshot();
  const request = api(`/api/albums/${albumId}/remove-items`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
  quietUntil = Date.now() + 5000;
  let ghosts = [];
  let removeSucceeded = false;
  try {
    ghosts = commitOptimisticPhotoRemoval(
      items,
      beforeLayout,
      previousItemIds,
      scrollTop,
    );
    const res = await request;
    removeSucceeded = true;
    const removed = res.result?.removed || 0;
    const failed = res.result?.failed || [];
    if (!removed) {
      restorePhotoRemovalSnapshot(snapshot, ghosts, scrollTop);
      toast(failed[0]?.reason || "没有可移出的项目");
      return;
    }
    applyState(res.state);
    state.select = false;
    clearSelection();
    if (failed.length || removed < ids.length) {
      await reloadActiveCollection();
      render({ holdReveal: true });
      $("#content").scrollTop = scrollTop;
      revealRightContent();
    } else {
      rebaseRenderedContentViewAfterMetadataUpdate();
      renderSidebar();
      syncToolbarForState();
      syncSelectionBar();
      syncBackToTop();
    }
    await preloadChangedCoverThumbs(beforeAlbums, res.state);
    quietUntil = Date.now() + 5000;
    try {
      lastRev = (await api("/api/revision")).rev;
    } catch {}
  } catch (err) {
    if (!removeSucceeded) {
      restorePhotoRemovalSnapshot(snapshot, ghosts, scrollTop);
    }
    alert(err.message);
  } finally {
    removingFromAlbum = false;
    state.busy = "";
    renderStatus();
  }
}

/* ---------------------- 按顺序编号 ---------------------- */

function numberingEligibleIndexes() {
  if (!numberingSession) return state.items.map((_, index) => index);
  return state.items
    .map((item, index) =>
      isNumberingCandidate(item) && numberingSession.candidateIds.has(item.id)
        ? index
        : -1,
    )
    .filter((index) => index >= 0);
}

function numberingAllowsItem(item) {
  return (
    !numberingSession ||
    (isNumberingCandidate(item) && numberingSession.candidateIds.has(item.id))
  );
}

function syncNumberingTileOrder({ animate = true } = {}) {
  if (!numberingSession || !state.select) return false;
  const selectedOrder = new Map(
    [...state.selected].map((index, position) => [
      state.items[index]?.id,
      position,
    ]),
  );
  const before = animate ? capturePhotoLayout() : null;
  let changed = false;

  for (const grid of photoLayoutGrids()) {
    const tiles = [...grid.querySelectorAll(":scope > .tile[data-index]")].map(
      (tile, domIndex) => {
        const itemIndex = Number(tile.dataset.index);
        const item = state.items[itemIndex];
        return {
          tile,
          domIndex,
          itemIndex,
          selectedRank: selectedOrder.get(item?.id),
        };
      },
    );
    const ordered = [...tiles].sort((a, b) => {
      const aSelected = a.selectedRank != null;
      const bSelected = b.selectedRank != null;
      if (aSelected !== bSelected) return aSelected ? -1 : 1;
      if (aSelected) return a.selectedRank - b.selectedRank;
      return a.itemIndex - b.itemIndex || a.domIndex - b.domIndex;
    });
    if (ordered.every((entry, index) => entry.tile === tiles[index]?.tile)) {
      continue;
    }
    const fragment = document.createDocumentFragment();
    for (const entry of ordered) fragment.append(entry.tile);
    grid.append(fragment);
    changed = true;
  }

  if (!changed) return false;
  applyPhotoGridLayouts();
  if (before) animatePhotoReflow(before);
  refreshNumberingBadges();
  return true;
}

function refreshNumberingBadges() {
  if (!numberingSession) return;
  const ordinals = new Map();
  let position = 0;
  for (const index of state.selected) ordinals.set(index, ++position);
  for (const tile of document.querySelectorAll(
    "#content .photo-grid .tile[data-index]",
  )) {
    const index = Number(tile.dataset.index);
    const badge = tile.querySelector(".tile-check");
    if (!badge) continue;
    const ordinal = ordinals.get(index) || 0;
    syncTileCheckMark(tile, ordinal);
    const item = state.items[index];
    if (ordinal) {
      tile.setAttribute(
        "aria-label",
        `${item?.kind === "video" ? "视频" : "照片"}，${item?.name || ""}，顺序 ${ordinal}`,
      );
    } else {
      const rating = state.ratingMode ? normalizeItemRating(item?.rating) : 0;
      tile.setAttribute(
        "aria-label",
        `${item?.kind === "video" ? "视频" : "照片"}，${item?.name || ""}${rating ? `，评分 ${rating} 星` : ""}`,
      );
    }
  }
}

function startNumberingSession(session) {
  const candidateIds = new Set(
    state.items.filter(isNumberingCandidate).map((item) => Number(item.id)),
  );
  if (!candidateIds.size) {
    toast("当前页面没有可编号的照片或视频");
    return false;
  }
  numberingSession = { ...session, candidateIds };
  enterSelection();
  toast(
    session.kind === "filename"
      ? "按最终顺序依次点击照片或视频；Ctrl+A 会从当前第一项开始全选"
      : "按最终顺序依次点击照片或视频；Ctrl+A 会从当前第一项开始编号",
  );
  return true;
}

function randomFiveDigitStart(count) {
  const highest = Math.max(10000, 99999 - Math.max(0, count - 1));
  return 10000 + Math.floor(Math.random() * (highest - 10000 + 1));
}

function cleanNumberingPrefix(value) {
  return String(value || "")
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/[. ]+$/g, "");
}

async function beginFilenameNumbering(format) {
  if (!NUMBERING_FORMATS.some((entry) => entry.id === format)) return;
  let prefix = "";
  if (format === "sequence") {
    const form = $("#nameForm");
    const fields = document.createElement("div");
    fields.className = "sequence-fields";
    fields.innerHTML = `<label>${tr("起始编号","Start")}<input type="number" required min="0" max="999999999" value="1"></label>
      <label>${tr("位数","Digits")}<input type="number" required min="1" max="9" value="4"></label>`;
    $("#nameInput").after(fields);
    const [start, width] = fields.querySelectorAll("input");
    const preview = () => {
      start.max = String(10 ** Math.min(9, Math.max(1,width.valueAsNumber || 1)) - 1);
      $("#nameMessage").textContent = form.checkValidity()
        ? cleanNumberingPrefix($("#nameInput").value) + "_" + start.valueAsNumber.toString().padStart(width.valueAsNumber,"0")
        : tr("请检查起始编号和位数","Check start and digit count");
    };
    const answer = askAlbumName({title: "自定义序号", message:"", value: tr("照片","Photo")});
    form.addEventListener("input",preview);
    preview();
    prefix = cleanNumberingPrefix((await answer) ?? "");
    form.removeEventListener("input",preview);
    fields.remove();
    if (!prefix) return;
    startNumberingSession({kind:"filename",format,prefix,start:start.valueAsNumber,width:width.valueAsNumber});
    return;
  }
  if (format !== "img5") {
    const answer = await askAlbumName({
      title: "文件编号",
      message: uiLanguageIsEnglish()
        ? format === "adaptive"
          ? "Enter a name. A space and sequence number will be added automatically."
          : "Enter a name. An underscore and sequence number will be added automatically."
        : format === "adaptive"
          ? "请输入名称。空格和序号会自动追加。"
          : "请输入名称。下划线和序号会自动追加。",
      value: uiLanguageIsEnglish() ? "Photo" : "照片",
    });
    if (answer == null) return;
    prefix = cleanNumberingPrefix(answer);
    if (!prefix) {
      toast("名称不能为空");
      return;
    }
  }
  startNumberingSession({
    kind: "filename",
    format,
    prefix,
    randomStart: randomFiveDigitStart(1),
  });
}

function beginTimeNumbering(scope) {
  if (!NUMBERING_TIME_SCOPES.some((entry) => entry.id === scope)) return;
  startNumberingSession({ kind: "time", scope });
}

function numberingFilenamePlan(items) {
  const count = items.length;
  const format = numberingSession.format;
  const random = format === "img5" || format === "custom5";
  if (random && count > 90000) {
    throw new Error("一次编号超过 90000 张时，无法保证五位随机号");
  }
  if (format === "custom4" && count > 9999) {
    throw new Error("四位序号一次最多编号 9999 张");
  }
  const start = random
    ? Math.min(numberingSession.randomStart, 99999 - count + 1)
    : 1;
  const width =
    format === "custom4" ? 4 : format === "adaptive" ? String(count).length : 5;
  return items.map((item, index) => {
    const number = String(start + index).padStart(width, "0");
    let baseName;
    if (format === "img5")
      baseName = `${item.kind === "video" ? "V" : "IMG"}_${number}`;
    else if (format === "custom5")
      baseName = `${numberingSession.prefix}_${number}`;
    else baseName = `${numberingSession.prefix} ${number}`;
    return { id: Number(item.id), baseName };
  });
}

function numberingTimeGroupKey(timestamp, scope) {
  const group = new Date(timestamp);
  if (scope === "clock") group.setMinutes(0, 0, 0);
  else if (scope === "minute") group.setSeconds(0, 0);
  else group.setMilliseconds(0);
  return group.getTime();
}

function numberingTimeStep(scope) {
  return scope === "clock" ? 60 * 1000 : scope === "minute" ? 1000 : 1;
}

function numberingTimeGroupCapacity(scope, base) {
  const first = new Date(base);
  if (scope === "clock") return 60 - first.getMinutes();
  if (scope === "minute") return 60 - first.getSeconds();
  return 1000 - first.getMilliseconds();
}

function numberingTimePlan(items) {
  const scope = numberingSession.scope;
  const groups = new Map();
  for (const item of items) {
    const timestamp = itemTime(item);
    if (Number.isNaN(new Date(timestamp).getTime())) {
      throw new Error(`${item.name || "项目"}没有可用的拍摄时间`);
    }
    const key = numberingTimeGroupKey(timestamp, scope);
    if (!groups.has(key)) groups.set(key, { base: timestamp, items: [] });
    groups.get(key).items.push(item);
  }
  const step = numberingTimeStep(scope);
  const dates = [];
  for (const group of groups.values()) {
    if (group.items.length > numberingTimeGroupCapacity(scope, group.base)) {
      throw new Error("同一时间组里的项目太多，无法保留原有分组");
    }
    group.items.forEach((item, index) => {
      dates.push({
        id: Number(item.id),
        takenAt: group.base + index * step,
      });
    });
  }
  return { dates, groupCount: groups.size };
}

function numberingPreviewText(entries) {
  const names = [...new Set(entries.map(entry => entry.baseName))];
  if (names.length <= 4) return names.join("、");
  return `${names.slice(0, 3).join("、")}、…、${names[names.length - 1]}`;
}

async function applyNumberingSession() {
  if (!numberingSession) return;
  const button = $("#numberingDoneBtn");
  const items = selectedItems().filter(isNumberingCandidate);
  if (!items.length) {
    toast("先按顺序选择照片或视频");
    return;
  }
  button.disabled = true;
  try {
    if (numberingSession.kind === "filename") {
      const session = numberingSession;
      const entries = session.format === "sequence"
        ? await api("/api/menu/sequence", {method:"POST", body:JSON.stringify({
            prefix: session.prefix, start: session.start, width: session.width,
            ids:items.map(item=>Number(item.id))
          })})
        : numberingFilenamePlan(items);
      if (session !== numberingSession) return;
      const current = selectedItems().filter(isNumberingCandidate);
      if (current.length !== items.length || current.some((item,i)=>item.id !== items[i].id)) {
        toast("所选项目已变化，请重新选择");
        return;
      }
      const ok = await askConfirm(button, {
        title: "按顺序修改文件名？",
        message: numberingPreviewText(entries),
        note: `将修改 ${entries.length} 个项目；保留原扩展名，不移动文件夹。目标名称已存在时会覆盖同名文件。`,
        actionText: "开始编号",
      });
      if (!ok) return;
      const result = await api("/api/items/rename-numbered", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries }),
      });
      const beforeLayout = capturePhotoLayout();
      const scrollTop = $("#content").scrollTop;
      applyState(result.state);
      numberingSession = null;
      state.select = false;
      clearSelection();
      await reloadActiveCollection();
      renderPhotoOrderingChange(beforeLayout, { scrollTop });
      lastRev = (await api("/api/revision")).rev;
      toast(
        result.replaced
          ? `已按顺序修改 ${result.renamed} 个文件名，覆盖 ${result.replaced} 个同名文件`
          : `已按顺序修改 ${result.renamed} 个文件名`,
      );
      return;
    }

    const plan = numberingTimePlan(items);
    const ok = await askConfirm(button, {
      title: "按顺序写入拍摄时间？",
      message: `将按当前点击顺序写入 ${plan.dates.length} 个项目，共 ${plan.groupCount} 个时间组。`,
      note: "只修改软件内的有效拍摄时间，不改磁盘原文件或 EXIF。",
      actionText: "写入时间",
    });
    if (!ok) return;
    const result = await api("/api/items/number-times", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dates: plan.dates }),
    });
    const beforeLayout = capturePhotoLayout();
    const scrollTop = $("#content").scrollTop;
    applyState(result.state);
    numberingSession = null;
    state.select = false;
    state.itemSort = "oldest";
    persistItemSort("oldest");
    clearSelection();
    await reloadActiveCollection();
    renderPhotoOrderingChange(beforeLayout, { scrollTop });
    lastRev = (await api("/api/revision")).rev;
    toast(`已按 1→${result.ids.length} 写入拍摄时间`);
  } catch (error) {
    toast(`编号失败：${error?.message || error}`);
  } finally {
    if (document.contains(button)) button.disabled = false;
  }
}

/* 选择模式 / 照片样式 / 菜单 */
function captureSelectionViewport() {
  const content = $("#content");
  if (!content) return null;
  return {
    scrollTop: Math.max(0, content.scrollTop),
    anchor: capturePhotoViewportAnchor(),
  };
}

function restoreSelectionViewport(viewport) {
  const content = $("#content");
  if (!content || !viewport) return;
  content.scrollTop = viewport.scrollTop;
  if (viewport.anchor) {
    const tile = tileAt(viewport.anchor.index);
    if (tile) {
      const contentRect = content.getBoundingClientRect();
      const offset = tile.getBoundingClientRect().top - contentRect.top;
      content.scrollTop = Math.max(
        0,
        content.scrollTop + offset - viewport.anchor.offset,
      );
    }
  }
  syncVirtualPhotoGridWindowNow();
}

function syncSelectionEntryChrome() {
  const ctx = toolbarContext();
  const selecting = state.select && !state.copyTarget;
  document.documentElement.classList.toggle("toolbar-selecting", selecting);
  document.documentElement.classList.toggle(
    "toolbar-editing",
    state.edit &&
      !state.copyTarget &&
      !state.select &&
      (!!ctx.album || ctx.isAll),
  );
  syncToolbarForState(ctx);
  const content = $("#content");
  content.classList.toggle("select-mode", selecting);
  content.classList.toggle(
    "numbering-mode",
    selecting && Boolean(numberingSession),
  );
  syncGridSelectionClasses();
  syncSelectionBar();
  syncSelbar();
  syncBackToTop();
  renderStatus();
}

function enterSelection({ selectAll = false } = {}) {
  if (!hasGridItems()) return;
  /* 位置分配会启用另一个 WebGL 地图；多选期间提前释放信息卡地图的
     预热上下文，给主地图留出 GPU 资源。 */
  setContextMapPrewarmSuspended(true);
  const viewport = captureSelectionViewport();
  const reusePhotoSurface = Boolean(
    $("#content .photo-grid") &&
    !state.filmstrip &&
    !state.photoWall &&
    !state.albumMapOpen &&
    !state.copyTarget,
  );
  const focusIndex =
    selectAll && viewport?.anchor
      ? viewport.anchor.index
      : state.cursor >= 0 && state.cursor < state.items.length
        ? state.cursor
        : 0;
  state.filmstrip = false;
  state.select = true;
  state.copyTarget = false;
  state.copyTargetParentId = null;
  clearSelection();
  if (selectAll) {
    const allowed = new Set(numberingEligibleIndexes());
    state.items.forEach((_, index) => {
      if (allowed.has(index)) state.selected.add(index);
    });
  }
  if (selectAll && state.activeId === "trash") {
    state.trashAlbums.forEach((album) =>
      state.selectedTrashAlbums.add(album.id),
    );
  }
  state.cursor = focusIndex;
  if (reusePhotoSurface) {
    syncSelectionEntryChrome();
  } else {
    render();
    restoreSelectionViewport(viewport);
  }
  syncNumberingTileOrder({ animate: false });
}

function captureSelectionExitFrames() {
  const frames = [];
  for (const tile of document.querySelectorAll(
    "#content .photo-grid .tile[data-index]",
  )) {
    const index = Number(tile.dataset.index);
    if (!state.selected.has(index)) continue;
    const item = state.items[index];
    if (!item) continue;
    const rect = tile.getBoundingClientRect();
    if (!rect.width || !rect.height) continue;
    frames.push({
      id: item.id,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    });
  }
  return frames;
}

function animateSelectionExit(frames) {
  if (
    !frames.length ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  const byId = new Map(frames.map((frame) => [frame.id, frame]));
  for (const tile of document.querySelectorAll(
    "#content .photo-grid .tile[data-index]",
  )) {
    const item = state.items[Number(tile.dataset.index)];
    const old = item && byId.get(item.id);
    if (!old) continue;
    const now = tile.getBoundingClientRect();
    if (!now.width || !now.height) continue;
    const dx = old.left - now.left;
    const dy = old.top - now.top;
    const sx = old.width / now.width;
    const sy = old.height / now.height;
    if (
      Math.abs(dx) < 0.1 &&
      Math.abs(dy) < 0.1 &&
      Math.abs(sx - 1) < 0.001 &&
      Math.abs(sy - 1) < 0.001
    )
      continue;
    tile.animate(
      [
        {
          transformOrigin: "0 0",
          transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`,
        },
        {
          transformOrigin: "0 0",
          transform: "translate3d(0, 0, 0) scale(1, 1)",
        },
      ],
      {
        duration: 180,
        easing: "cubic-bezier(0.22, 0.72, 0.24, 1)",
      },
    );
  }
}

async function exitSelection({ reuseGrid = false } = {}) {
  if (!state.select) return;
  const restoringNumberingOrder = Boolean(numberingSession);
  const exitFrames = restoringNumberingOrder
    ? capturePhotoLayout()
    : captureSelectionExitFrames();
  state.copyTarget = false;
  state.copyTargetParentId = null;
  contextAddToAlbumPending = false;
  state.select = false;
  numberingSession = null;
  clearSelection();
  closeMenu();
  hidePickerNow();
  if (reuseGrid && document.querySelector("#content .photo-grid")) {
    syncSelectionEntryChrome();
  } else {
    render();
  }
  if (restoringNumberingOrder) animatePhotoReflow(exitFrames);
  else animateSelectionExit(exitFrames);
  await flushPendingUpdate();
  resumeContextMapPrewarmIfPossible();
}

$("#selectBtn").addEventListener("click", () => {
  if (state.select) return;
  closeMenu();
  enterSelection();
});

$("#cancelSelBtn").addEventListener("click", () => exitSelection());
$("#numberingDoneBtn").addEventListener("click", () => {
  void applyNumberingSession();
});

function toggleSelectAll() {
  const viewport = captureSelectionViewport();
  const total = numberingSession
    ? numberingEligibleIndexes().length
    : state.activeId === "trash"
      ? state.items.length + state.trashAlbums.length
      : state.items.length;
  const picked =
    state.selected.size +
    (state.activeId === "trash" ? state.selectedTrashAlbums.size : 0);
  clearSelection();
  if (picked !== total) {
    const allowed = new Set(numberingEligibleIndexes());
    state.items.forEach((_, index) => {
      if (allowed.has(index)) state.selected.add(index);
    });
    if (state.activeId === "trash") {
      state.trashAlbums.forEach((album) =>
        state.selectedTrashAlbums.add(album.id),
      );
    }
  }
  render();
  restoreSelectionViewport(viewport);
  syncNumberingTileOrder({ animate: false });
}

$("#selectAllBtn").addEventListener("click", toggleSelectAll);

function setCurrentPhotoStyle(style, { animate = true } = {}) {
  if (!document.querySelector(".photo-grid")) return false;
  const key = ratioViewKey();
  const nextStyle = PHOTO_STYLE_CYCLE.includes(style) ? style : "square";
  if (state.photoStyleOverrides.get(key) === nextStyle) return false;
  // 方格之间只换裁剪，不重建虚拟窗口。若仍在重排，先接住当前帧。
  const cropOnly = !photoGridFlipMotions.size &&
    effectivePhotoLayoutMode() === "tile" &&
    (nextStyle === "original" || nextStyle === "square" ||
      state.photoZoom < GALLERY_STANDARD_ZOOM);
  const before = animate && !cropOnly ? capturePhotoGridPositions() : null;
  setPhotoGridLayoutInstant(!animate);
  state.photoStyleOverrides.set(key, nextStyle);
  if (cropOnly) {
    syncPhotoGridLayoutClasses();
  } else {
    if (!animate) stopAllPhotoGridFlips();
    photoGridLastWidth = -1;
    applyPhotoGridLayouts({ animate, before });
  }
  syncToolbarForState();
  return true;
}

function currentPhotoStyle() {
  return activePhotoStyle();
}

function applyPhotoStyle(style, { dismissMenu = true, animate = true } = {}) {
  setCurrentPhotoStyle(style, { animate });
  if (dismissMenu) closeMenu({ duration: 150 });
}

function cyclePhotoStyle({ animate = false } = {}) {
  if (!document.querySelector(".photo-grid")) return false;
  const currentIndex = PHOTO_STYLE_CYCLE.indexOf(currentPhotoStyle());
  const next =
    PHOTO_STYLE_CYCLE[
      (Math.max(0, currentIndex) + 1) % PHOTO_STYLE_CYCLE.length
    ];
  applyPhotoStyle(next, { dismissMenu: false, animate });
  return true;
}

/* ---------------------- 相簿 / 图库照片墙四档大小 ---------------------- */

