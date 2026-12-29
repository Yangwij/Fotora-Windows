var e = new Set(),
  t = new Set(),
  n = [],
  r = 0,
  i = (t) => {
    for (e.delete(t), e.add(t); e.size > 3600;) {
      let t = e.values().next().value;
      if (t === void 0) break;
      e.delete(t);
    }
  },
  a = () => {
    for (; r < 3 && n.length && !document.hidden;) {
      let o = n.shift();
      if (!o || e.has(o) || t.has(o)) continue;
      (t.add(o), (r += 1));
      let s = new Image();
      ((s.decoding = `async`), (s.fetchPriority = `low`));
      let c = (event) => {
        s.onload = s.onerror = null;
        (t.delete(o), event.type === "load" && i(o), (r = Math.max(0, r - 1)), a());
      };
      ((s.onload = c), (s.onerror = c), (s.src = o));
    }
  },
  o = (e) => {
    if (!e) return ``;
    try {
      let t = new URL(e, window.location.href);
      if (/\/(?:mosaic|masonry|filmroll)-wall\/thumb\//.test(t.pathname))
        return (t.searchParams.set(`size`, `96`), `${t.pathname}${t.search}`);
    } catch {}
    return e;
  },
  s = (urls) => {
    const pending = new Set();
    for (const url of urls) {
      if (url && !e.has(url) && !t.has(url)) pending.add(url);
      if (pending.size >= 192) break;
    }
    n = [...pending];
    a();
  };
document.addEventListener("visibilitychange", a);
window.addEventListener("pagehide", () => { n.length = 0; });
export { s as n, o as t };
