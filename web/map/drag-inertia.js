(() => {
  "use strict";

  const RECENT_WINDOW_MS = 70;
  const FRICTION = 5.6;
  const MIN_RELEASE_SPEED = 0.09;
  const MAX_RELEASE_SPEED = 2.4;
  const MAX_DURATION_MS = 1100;
  const MAIN_GLIDE_TURNS = 0.60;
  const MAX_GLIDE_SECONDS = 2.6;

  // 速度随时间线性降到零。
  // 用解析积分计算位移，避免刷新率影响滑行距离。
  function glideDistance(time, duration) {
    const t = Math.min(time, duration);
    return t * (1 - 0.5 * t / duration);
  }
  const BEARING_PER_PX = 0.22;
  const PITCH_PER_PX = 0.2;

  function clamp(value, low, high) {
    return Math.max(low, Math.min(high, value));
  }

  function progressAt(seconds, friction) {
    return -Math.expm1(-friction * seconds) / friction;
  }

  function estimateRelease(gesture, releasedAt, globePan) {
    const samples = gesture?.samples;
    if (!samples || samples.length < 2) return null;
    const last = samples[samples.length - 1];
    const pause = Math.max(0, releasedAt - last.time);
    if (pause >= RECENT_WINDOW_MS) return null;

    // 只取最后一次变向后的连续移动，停顿和慢速微调自然消除惯性。
    let first = last;
    for (let i = samples.length - 2; i >= 0; i--) {
      const p = samples[i];
      if (last.time - p.time > RECENT_WINDOW_MS) break;
      const dx = last.x - first.x;
      const dy = last.y - first.y;
      if (dx * dx + dy * dy >= 4 &&
          dx * (first.x - p.x) + dy * (first.y - p.y) < 0) break;
      first = p;
    }
    const elapsed = Math.max(12, last.time - first.time);
    const fade = clamp((RECENT_WINDOW_MS - pause) / 50, 0, 1);
    const vx = (last.x - first.x) / elapsed;
    const vy = (last.y - first.y) / elapsed;
    const speed = Math.hypot(vx, vy);
    if (globePan) {
      // 普通甩动直接继承指针速度。仅在微调区平滑起步，异常高速样本软限幅。
      const raw = speed * fade;
      if (raw <= MIN_RELEASE_SPEED) return null;
      const ramp = clamp((raw - MIN_RELEASE_SPEED) / 0.09, 0, 1);
      const bounded = raw <= 6 ? raw : 6 + 2 * Math.tanh((raw - 6) / 2);
      const scale = bounded * ramp * ramp * (3 - 2 * ramp) / speed;
      return { velocityX: vx * scale, velocityY: vy * scale };
    }
    const release = Math.min(speed, MAX_RELEASE_SPEED) * fade;
    if (release <= MIN_RELEASE_SPEED) return null;
    const scale = (release - MIN_RELEASE_SPEED) / speed;
    return { velocityX: vx * scale, velocityY: vy * scale };
  }

  function zoomAtAnchor(map, zoom, pitch, anchor, point, afterZoom) {
    map.easeTo({
      zoom,
      around: anchor,
      pitch,
      duration: 0,
    });
    if (typeof afterZoom === "function") afterZoom();
    if (zoom >= 6 && map.getPitch() < 1) {
      const center = map.getCenter();
      const centerMercator = maplibregl.MercatorCoordinate.fromLngLat(center);
      const anchorMercator = maplibregl.MercatorCoordinate.fromLngLat(anchor);
      const underMercator = map.transform.screenPointToMercatorCoordinate(
        new maplibregl.Point(point[0], point[1]),
      );
      if (
        Number.isFinite(underMercator.x) &&
        Number.isFinite(underMercator.y)
      ) {
        const target = new maplibregl.MercatorCoordinate(
          anchorMercator.x + centerMercator.x - underMercator.x,
          anchorMercator.y + centerMercator.y - underMercator.y,
        );
        map.jumpTo({ center: target.toLngLat() });
      }
      return;
    }
    for (let index = 0; index < 4; index += 1) {
      const under = map.unproject(point);
      if (!under || !Number.isFinite(under.lng) || !Number.isFinite(under.lat))
        break;
      const errorLng = ((anchor.lng - under.lng + 540) % 360) - 180;
      const errorLat = anchor.lat - under.lat;
      if (Math.abs(errorLng) < 0.00005 && Math.abs(errorLat) < 0.00005) break;
      const center = map.getCenter();
      map.jumpTo({
        center: [
          center.lng + errorLng * 0.85,
          clamp(center.lat + errorLat * 0.85, -85, 85),
        ],
      });
    }
  }

  function rotateAtAnchor(map, bearing, pitch, anchor, point) {
    if (!anchor || !Array.isArray(point)) {
      map.jumpTo({ bearing, pitch });
      return;
    }
    map.jumpTo({ bearing, pitch });
    const transform = map._getTransformForUpdate();
    transform.setLocationAtPoint(
      anchor,
      new maplibregl.Point(point[0], point[1]),
    );
    map._update();
    map.fire("move");
  }

  class DragInertiaController {
    constructor(map, onPanEnd = null) {
      this.map = map;
      this.onPanEnd = onPanEnd;
      this.motion = null;
    }

    cancel() {
      const pan = this.motion?.mode === "pan";
      if (this.motion?.raf != null) this.motion.unschedule(this.motion.raf);
      this.motion = null;
      if (pan) this.onPanEnd?.();
    }

    start(gesture, mode) {
      this.cancel();
      if (
        !this.map ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ) {
        return false;
      }
      const globePan = mode === "pan" && this.onPanEnd != null;
      const release = estimateRelease(gesture, performance.now(), globePan);
      if (!release) return false;
      const initialSpeed = Math.hypot(release.velocityX, release.velocityY);
      const sphere = globePan && this.map.transform?.isGlobeRendering &&
        this.map.cameraHelper?.handleMapControlsPan;
      const circumference = sphere ? this.map.transform.worldSize : 0;
      // 松手时固定缩放系数，避免滑行途中纬度补偿改变减速曲线。
      // 4 级以内保持原手感，之后每放大 4 级滑行时间减半。
      const zoom = globePan ? this.map.getZoom() : 0;
      const glideScale = 2 ** (-clamp(zoom - 4, 0, 12) / 4);
      const duration = glideScale * MAX_GLIDE_SECONDS * initialSpeed / (initialSpeed + 1.6);
      // 主段积分最多 0.60 圈，起步段额外位移至多 0.05 圈。
      const reserve = 0.05;
      const limit = 2 * MAIN_GLIDE_TURNS / MAX_GLIDE_SECONDS;
      const rate = sphere ? initialSpeed * 1000 / circumference : 0;
      const main = limit * Math.tanh(rate / limit);
      const excess = rate - main;
      const launch = Math.min(duration, glideScale * 2 * reserve / (excess + 0.8));
      // 与 MapLibre 在同一帧更新相机，避免再等一次浏览器刷新。
      const mapFrame = globePan && this.map._requestRenderFrame && this.map._cancelRenderFrame;
      const schedule = mapFrame ? this.map._requestRenderFrame.bind(this.map) : requestAnimationFrame;
      const startedAt = performance.now();
      const motion = {
        unschedule: mapFrame ? this.map._cancelRenderFrame.bind(this.map) : cancelAnimationFrame.bind(window),
        mode,
        anchor: gesture.anchorLngLat || null,
        anchorPoint: gesture.anchorPoint || null,
        velocityX: release.velocityX,
        velocityY: release.velocityY,
        startedAt,
        lastProgress: 0,
        raf: 0,
      };
      this.motion = motion;

      const step = (now) => {
        if (this.motion !== motion) return;
        const elapsed = Math.max(0, (now - startedAt) / 1000);
        if (elapsed < 0.001) {
          motion.raf = schedule(step);
          return;
        }
        const progress = sphere
          ? main * glideDistance(elapsed, duration) + excess * glideDistance(elapsed, launch)
          : globePan ? glideDistance(elapsed, duration) : progressAt(elapsed, FRICTION);
        const moved = progress - motion.lastProgress;
        motion.lastProgress = progress;
        const pixels = sphere ? this.map.transform.worldSize / initialSpeed : 1000;
        const dx = motion.velocityX * moved * pixels;
        const dy = motion.velocityY * moved * pixels;

        if (mode === "rotation") {
          rotateAtAnchor(
            this.map,
            this.map.getBearing() + dx * BEARING_PER_PX,
            clamp(this.map.getPitch() - dy * PITCH_PER_PX, 0, 75),
            motion.anchor,
            motion.anchorPoint,
          );
        } else if (sphere) {
          // 与本项目 MapLibre 的鼠标拖动使用同一纬度补偿及旋转轴。
          // 只在副本上计算，再由 jumpTo 提交，避免修改当前帧的投影。
          const tr = this.map.transform.clone();
          const before = tr.center;
          this.map.cameraHelper.handleMapControlsPan(
            { panDelta: new maplibregl.Point(dx, dy) }, tr, tr.center,
          );
          if (before.lat === tr.center.lat && before.lng === tr.center.lng) {
            motion.raf = null;
            this.cancel();
            return;
          }
          this.map.jumpTo({ center: tr.center, zoom: tr.zoom });
        } else {
          const center = this.map.getCenter();
          const point = this.map.project(center);
          const target = this.map.unproject([point.x - dx, point.y - dy]);
          this.map.jumpTo({ center: target });
        }

        if (globePan ? elapsed + 1e-9 >= duration :
            now - startedAt >= MAX_DURATION_MS ||
            initialSpeed * Math.exp(-FRICTION * elapsed) < 0.006) {
          motion.raf = null;
          this.cancel();
          return;
        }
        motion.raf = schedule(step);
      };

      motion.raf = schedule(step);
      return true;
    }

    startPan(gesture) {
      return this.start(gesture, "pan");
    }

    startRotation(gesture) {
      return this.start(gesture, "rotation");
    }
  }

  window.DragInertiaController = DragInertiaController;
  window.MapInteractionHelpers = {
    zoomAtAnchor,
    rotateAtAnchor,
  };
})();
