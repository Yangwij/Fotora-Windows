// One scheduler per iframe. Tile coordinates are in world units.
const tiles = new Set(),
  pending = new Map(),
  recent = new Map();
const MAX_REQUESTS = new URLSearchParams(location.search).get("layout") === "filmroll" ? 24 : 16,
  MAX_PIXELS = 32 * 1024 * 1024;
let pixels = 0,
  moving = false,
  idleTimer,
  queued = false,
  lastPump = 0;
let camera = {
  x: 0,
  y: 0,
  scale: 1,
  width: innerWidth,
  height: innerHeight,
  time: -Infinity,
  dx: 0,
  dy: 0,
};

// Keep the full reversal buffer for quick changes of direction. During
// long cruises let older, detached images go once a few screens are warm.
const RECENT_GRACE_MS = 12000;
let recentTimer = 0;
function trimRecent() {
  const screenPixels = innerWidth * innerHeight * (devicePixelRatio || 1) ** 2;
  const target = Math.min(MAX_PIXELS, Math.max(12 * 1024 * 1024, screenPixels * 3));
  while (recent.size && (pixels > target || recent.size > 384)) {
    const [key, old] = recent.entries().next().value;
    const remaining = old.used + RECENT_GRACE_MS - performance.now();
    if (pixels <= MAX_PIXELS && recent.size <= 384 && remaining > 0) {
      if (!recentTimer) recentTimer = setTimeout(() => {
        recentTimer = 0;
        trimRecent();
      }, Math.ceil(remaining));
      break;
    }
    recent.delete(key);
    pixels -= old.area;
    old.image.removeAttribute("src");
  }
}

function remember(url, image) {
  if (recent.has(url)) return;
  const area = image.naturalWidth * image.naturalHeight;
  recent.set(url, { image, area, used: performance.now() });
  pixels += area;
  trimRecent();
}
export function trackWall(x, y, scale, width, height) {
  const time = performance.now(),
    old = camera;
  if (
    old.x === x &&
    old.y === y &&
    old.scale === scale &&
    old.width === width &&
    old.height === height
  )
    return old;
  const dt = old ? time - old.time : Infinity;
  const pan = dt > 0 && dt < 100 && old.scale === scale;
  const lead = (delta, previous) => {
    const raw = (delta * 200) / dt / scale;
    const predicted = raw * previous > 0 ? 0.65 * previous + 0.35 * raw : raw;
    // Small timing fluctuations must not repeatedly mount a whole block.
    return (
      Math.sign(predicted) *
      Math.min(1400, Math.round(Math.abs(predicted) / 200) * 200)
    );
  };
  const dx = pan ? lead(old.x - x, old.dx) : 0;
  const dy = pan ? lead(old.y - y, old.dy) : 0;
  camera = { x, y, scale, width, height, time, dx, dy };
  if (Math.abs(dx) + Math.abs(dy) > 100 || (old && scale !== old.scale)) {
    moving = true;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      moving = false;
      camera.dx = camera.dy = 0;
      schedule();
    }, 130);
  }
  if (time - lastPump > 24) schedule();
  return { dx, dy };
}

export function useWallImage(React, card, focused, x = card.x) {
  const ref = React.useRef(null);
  const { item, y, width: w, height: h } = card;
  React.useLayoutEffect(
    () =>
      mountTile({
        img: ref.current,
        item,
        x,
        y,
        w,
        h,
        focused,
        detail: item.src,
      }),
    [
      item.src,
      item.id,
      item.directWallSrc,
      item.sourceAspect,
      item.aspect,
      focused,
      x,
      y,
      w,
      h,
    ],
  );
  return ref;
}

// A fitted gallery image can be clipped directly by object-fit:cover.
// Do not use it for manually positioned square crops.
function source(t, scale) {
  const { item, detail } = t;
  if (
    !item ||
    item.kind === "album" ||
    !/\/api\/[a-z]+-wall\/thumb\//.test(detail)
  )
    return detail;
  const crop = item.crop;
  const manual =
    t.square && crop && (crop.size !== 1 || crop.x !== 0.5 || crop.y !== 0.5);
  if (!manual && item.directWallSrc) return item.directWallSrc;
  const ratio = item.sourceAspect || (t.square ? item.aspect : 0) || 1;
  const edge = Math.max(t.w, t.h) * scale;
  const width = t.square
    ? edge
    : Math.max(t.w, t.h * (item.aspect || 1)) * scale;
  const needed =
    Math.max(width, (t.square ? edge : t.h * scale) * ratio) /
    Math.min(1, ratio);
  if (
    !manual &&
    needed <= 400 &&
    !t.focused &&
    (t.square || Math.abs(t.w / t.h - item.aspect) < 0.02)
  ) {
    const side = needed <= 174 ? 192 : 400;
    return detail
      .replace(/\/api\/[a-z]+-wall\/thumb\//, "/api/thumb/")
      .replace(/size=\d+/, `size=${side}&fit=inside`);
  }
  const size =
    [400, 600, 900, 1200, 1600, 2200].find((n) => n >= width) || 2200;
  return t.focused ? detail : detail.replace(/size=\d+/, "size=" + size);
}

export function mountTile(t) {
  const img = t.img;
  const identity = t.item.src;
  if (img.dataset.wallSource !== identity) {
    img.removeAttribute("src");
    img.dataset.wallSource = identity;
    img.classList.remove("is-failed");
  }
  if (t.item.ratioKey === "9:16" && !t.square)
    img.style.objectPosition = "center bottom";
  else img.style.objectPosition = "center";
  t.current = img.naturalWidth ? img.getAttribute("src") : null;
  if (!t.current) img.dataset.streaming = "true";
  t.errors = 0;
  tiles.add(t);
  schedule();
  return () => {
    tiles.delete(t);
    const task = pending.get(t.want);
    if (task?.image === img) {
      pending.delete(t.want);
      clearTimeout(task.timer);
      img.onload = img.onerror = null;
      img.removeAttribute("src");
    }
    // A detached DOM node may retain a React subtree. Pin only an
    // independent image reference for fast reversals.
    if (t.current && img.naturalWidth && !recent.has(t.current)) {
      const copy = new Image();
      copy.src = t.current;
      if (copy.naturalWidth) remember(t.current, copy);
    }
    clearTimeout(t.retry);
    schedule();
  };
}

function schedule() {
  if (queued) return;
  queued = true;
  queueMicrotask(pump);
}

function start(url, visible, first) {
  // For a blank cell let the browser paint directly while the request is
  // in flight. Upgrades always decode separately to retain current pixels.
  const direct = !first.current && !first.img.hasAttribute("src");
  const image = direct ? first.img : new Image();
  image.decoding = "async";
  image.fetchPriority = visible ? "high" : moving ? "auto" : "low";
  const task = { image };
  pending.set(url, task);
  const finish = (ok) => {
    if (pending.get(url) !== task) return;
    clearTimeout(task.timer);
    image.onload = image.onerror = null;
    pending.delete(url);
    if (ok && !direct) remember(url, image);
    if (!ok && direct) image.removeAttribute("src");
    for (const t of tiles) {
      if (t.want !== url) continue;
      if (ok) commit(t, url);
      else if (++t.errors <= 2) {
        t.retry = setTimeout(() => {
          t.retry = null;
          schedule();
        }, 120 * t.errors);
      } else if (!t.current) t.broken?.();
    }
    schedule();
  };
  image.onload = () =>
    !direct && image.decode
      ? image.decode().then(
          () => finish(true),
          () => finish(false),
        )
      : finish(true);
  image.onerror = () => finish(false);
  task.timer = setTimeout(() => {
    finish(false);
    image.removeAttribute("src");
  }, 6000);
  image.src = url;
}

function commit(t, url) {
  t.want = null;
  t.current = url;
  if (t.img.getAttribute("src") !== url) t.img.src = url;
  t.errors = 0;
  t.img.removeAttribute("data-streaming");
  t.img.classList.add("is-loaded");
}

function pump() {
  queued = false;
  lastPump = performance.now();
  const { x, y, width, height, scale, dx, dy } = camera;
  const jobs = new Map();
  const resolution = scale * (window.devicePixelRatio || 1);
  for (const t of tiles) {
    if (t.current && t.current === t.target && resolution === t.resolution) continue;
    const left = x + t.x * scale,
      top = y + t.y * scale;
    const right = left + t.w * scale,
      bottom = top + t.h * scale;
    const visible = left < width && top < height && right > 0 && bottom > 0;
    const distance =
      Math.max(0, left - width, -right) + Math.max(0, top - height, -bottom);
    // Distance to the swept viewport, including the near edge. Looking
    // only at the endpoint can skip tiles that cross it before 200 ms.
    const ahead =
      Math.max(
        0,
        left - Math.max(0, dx * scale) - width,
        Math.min(0, dx * scale) - right,
      ) +
      Math.max(
        0,
        top - Math.max(0, dy * scale) - height,
        Math.min(0, dy * scale) - bottom,
      );
    if (resolution !== t.resolution) {
      t.resolution = resolution;
      t.target = source(t, resolution);
    }
    const primary = t.target;
    if (t.primary !== primary) {
      t.primary = primary;
      t.errors = 0;
    }
    if (t.retry || t.errors > 2) {
      t.want = null;
      continue;
    }
    const url = t.errors === 1 ? t.detail : primary;
    t.want = url;
    if (!url || t.current === url) {
      t.want = null;
      continue;
    }
    // Never downgrade a sharper decoded image when returning from focus.
    if (
      t.current &&
      !t.focused &&
      !t.errors &&
      !t.current.includes("/api/thumb/") &&
      Number(t.current.match(/size=(\d+)/)?.[1]) >=
        Number(url.match(/size=(\d+)/)?.[1])
    ) {
      t.want = null;
      continue;
    }
    // Another copy of this photo may have unmounted during a direct load.
    // Keep the pending job until onload so cancellation cannot clear its img.
    if (recent.has(url) && !pending.has(url)) {
      const entry = recent.get(url);
      entry.used = performance.now();
      recent.delete(url);
      recent.set(url, entry);
      commit(t, url);
      continue;
    }
    if (
      !visible &&
      moving &&
      ahead === distance &&
      distance > 500 &&
      !pending.has(url)
    ) {
      t.want = null;
      continue;
    }
    const priority = t.focused
      ? -1
      : visible
        ? t.current
          ? 2
          : 0
        : moving && ahead < distance
          ? 1
          : 3;
    const arrival = Math.max(
      Math.max(0, left - width, -right) / Math.max(1, Math.abs(dx * scale)),
      Math.max(0, top - height, -bottom) / Math.max(1, Math.abs(dy * scale)),
    );
    const score =
      priority * 1e6 + (priority === 1 ? arrival * 1000 : distance + ahead * 2);
    if (!jobs.has(url) || jobs.get(url).score > score)
      jobs.set(url, { score, visible, priority, first: t });
  }
  for (const [url, task] of pending) {
    if (jobs.has(url)) continue;
    pending.delete(url);
    clearTimeout(task.timer);
    task.image.onload = task.image.onerror = null;
    task.image.removeAttribute("src");
  }
  for (const [url, job] of [...jobs].sort((a, b) => a[1].score - b[1].score)) {
    if (pending.has(url)) {
      if (job.visible) pending.get(url).image.fetchPriority = "high";
      continue;
    }
    const limit =
      job.priority <= 0
        ? MAX_REQUESTS
        : job.priority === 2
          ? 4
          : moving
            ? MAX_REQUESTS - 2
            : 12;
    if (pending.size < limit) start(url, job.visible, job.first);
  }
}
