
let toastTimer = null;
/* 轻提示的进出场：入场带一点轻微回弹（从下方 14px 浮起），退场用共享
   out 曲线短短沉下去。提示还挂在屏幕上时换了文案，就让旧字先淡出、
   新字再淡入，不整块闪换。所有动画都挂在同一个序号上，连点时旧动画
   会被干净地取消，不会叠出残影。 */
const TOAST_ENTER_MS = 250;
const TOAST_EXIT_MS = 180;
const TOAST_REDUCED_ENTER_MS = 120;
const TOAST_REDUCED_EXIT_MS = 100;
const TOAST_TEXT_OUT_MS = 90;
const TOAST_TEXT_IN_MS = 140;
const TOAST_SPRING_EASING = "cubic-bezier(0.34, 1.35, 0.44, 1)";
const TOAST_BASE_TRANSFORM = "translateX(-50%)";
let toastMotion = null;
let toastTextMotion = null;
let toastSeq = 0;
let toastExiting = false;

function toastReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function cancelToastMotion() {
  toastMotion?.cancel();
  toastMotion = null;
  toastTextMotion?.cancel();
  toastTextMotion = null;
}

function toastTextSpan(el) {
  let span = el.querySelector(".toast-text");
  if (!span) {
    span = document.createElement("span");
    span.className = "toast-text";
    span.textContent = el.textContent;
    el.textContent = "";
    el.appendChild(span);
  }
  return span;
}

function playToastEnter(el, { fromOpacity = 0 } = {}) {
  const reduced = toastReducedMotion();
  toastMotion?.cancel();
  toastExiting = false;
  toastMotion = el.animate(
    reduced
      ? [{ opacity: fromOpacity }, { opacity: 1 }]
      : [
          {
            opacity: fromOpacity,
            transform: `${TOAST_BASE_TRANSFORM} translateY(14px) scale(0.96)`,
          },
          { opacity: 1, transform: TOAST_BASE_TRANSFORM },
        ],
    {
      duration: reduced ? TOAST_REDUCED_ENTER_MS : TOAST_ENTER_MS,
      easing: reduced ? "ease-out" : TOAST_SPRING_EASING,
      fill: "both",
    },
  );
  toastMotion.finished
    .then(() => {
      /* 落位后把动画收掉，元素回到 CSS 基准位，后续退场从干净的
         当前状态起步。 */
      if (toastMotion?.playState === "finished") {
        toastMotion.cancel();
        toastMotion = null;
      }
    })
    .catch(() => {});
}

function playToastExit(el, seq) {
  const reduced = toastReducedMotion();
  const currentOpacity = Number(getComputedStyle(el).opacity);
  toastMotion?.cancel();
  toastTextMotion?.cancel();
  toastTextMotion = null;
  toastExiting = true;
  toastMotion = el.animate(
    reduced
      ? [
          { opacity: Number.isFinite(currentOpacity) ? currentOpacity : 1 },
          { opacity: 0 },
        ]
      : [
          {
            opacity: Number.isFinite(currentOpacity) ? currentOpacity : 1,
            transform: TOAST_BASE_TRANSFORM,
          },
          {
            opacity: 0,
            transform: `${TOAST_BASE_TRANSFORM} translateY(10px) scale(0.98)`,
          },
        ],
    {
      duration: reduced ? TOAST_REDUCED_EXIT_MS : TOAST_EXIT_MS,
      easing: UI_EASE_OUT,
      fill: "forwards",
    },
  );
  toastMotion.finished
    .then(() => {
      if (seq !== toastSeq) return;
      toastMotion?.cancel();
      toastMotion = null;
      toastExiting = false;
      el.hidden = true;
    })
    .catch(() => {});
}

function crossfadeToastText(el, nextText, seq) {
  const span = toastTextSpan(el);
  if (toastReducedMotion()) {
    span.textContent = nextText;
    return;
  }
  toastTextMotion?.cancel();
  const out = span.animate(
    [
      { opacity: 1, transform: "translateY(0)" },
      { opacity: 0, transform: "translateY(-6px)" },
    ],
    { duration: TOAST_TEXT_OUT_MS, easing: UI_EASE_OUT, fill: "forwards" },
  );
  toastTextMotion = out;
  out.finished
    .then(() => {
      if (seq !== toastSeq || toastTextMotion !== out) return;
      span.textContent = nextText;
      const incoming = span.animate(
        [
          { opacity: 0, transform: "translateY(6px)" },
          { opacity: 1, transform: "translateY(0)" },
        ],
        {
          duration: TOAST_TEXT_IN_MS,
          easing: UI_EASE_OUT,
          fill: "forwards",
        },
      );
      toastTextMotion = incoming;
      incoming.finished
        .then(() => {
          if (toastTextMotion === incoming) {
            incoming.cancel();
            toastTextMotion = null;
          }
        })
        .catch(() => {});
    })
    .catch(() => {});
}

function toast(text, duration = 2500) {
  text=readableError(text);
  const el = $("#toast");
  const nextText = uiText(text);
  const seq = ++toastSeq;
  clearTimeout(toastTimer);
  toastTimer = null;
  const span = toastTextSpan(el);
  const wasVisible = !el.hidden;
  if (!wasVisible) {
    cancelToastMotion();
    span.textContent = nextText;
    el.hidden = false;
    playToastEnter(el);
  } else if (toastExiting) {
    /* 退场进行到一半又来了提示：取消退场，从当前透明度重新浮起。 */
    const currentOpacity = Number(getComputedStyle(el).opacity);
    cancelToastMotion();
    span.textContent = nextText;
    playToastEnter(el, {
      fromOpacity: Number.isFinite(currentOpacity) ? currentOpacity : 0,
    });
  } else if (span.textContent !== nextText) {
    crossfadeToastText(el, nextText, seq);
  }
  if (!(duration > 0)) return;
  toastTimer = setTimeout(() => {
    toastTimer = null;
    if (seq !== toastSeq) return;
    playToastExit(el, seq);
  }, duration);
}


