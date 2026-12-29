if (window === window.top) {
  window.addEventListener(
    "load",
    async () => {
      let result;
      try {
        const api = window.albumWindow;
        await api.getSettings();
        await api.showWhenReady();
        for(const expected of [true,false]){
          const response=await fetch("/api/window/toggle",{method:"POST"});
          const data=await response.json();
          if(!data.ok||data.maximized!==expected)throw Error("Window toggle failed");
          await new Promise(resolve=>setTimeout(resolve,250));
        }
        await document.fonts.ready;
        await api.setWindowControlsStyle("hidden");
        await api.setWindowControlsStyle("windows");
        if (!document.querySelector("#content") || !document.styleSheets.length)
          throw Error("missing layout");
        if (await api.isFullscreen()) throw Error("unexpected fullscreen");
        const position = await api.getWindowPosition();
        const response = await fetch("/api/state");
        const state = await response.json();
        const fixture = await window.__TAURI_INTERNALS__.invoke("desktop", {action:"smokeFixture",args:null});
        const probe = fixture?.experience ? await experienceProbe(fixture) : fixture ? await importProbe(fixture) : null;
        if (fixture?.experience && (probe.stopped || probe.errors?.length ||
            Object.values(probe).some(v => typeof v === "string" && v.startsWith("FAIL ")))) {
          throw Error("Experience check failed " + JSON.stringify(probe));
        }
        const displays = await displayProbe();
        if (displays?.some(d => !d.hits.every(Boolean) || d.hits.length !== 3 ||
            d.menuFits === false || d.bar[0] < 0 || d.bar[1] <= 0 ||
            Math.abs(d.actual[0]-d.target[0])>2 || Math.abs(d.actual[1]-d.target[1])>2))
          throw Error("Display check failed " + JSON.stringify(displays));
        result =
          response.ok &&
          Array.isArray(state.roots) &&
          position.length === 2 &&
          document.querySelector("[data-window-action]") &&
          !document.documentElement.classList.contains("browser-preview")
            ? { status: "ok", probe, displays, layout: await layoutProbe() }
            : "invalid";
      } catch (error) {
        result = String(error) + error.stack;
      }
      await window.__TAURI_INTERNALS__.invoke("desktop", {
        action: "smoke",
        args: result,
      });
    },
    { once: true },
  );
}



async function importProbe({path, media, wall, drag, cycles, count: expected, manual}) {
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const original = window.fetch;
  window.fetch = (url, opts) => url === "/api/pick-folder"
    ? Promise.resolve(Response.json({path})) : original(url, opts);
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const result = {};
  try {
    const importing = window.pickFolder();
    while (!state.items.length && elapsed() < 15000) await wait(20);
    result.first = elapsed();
    result.count = state.items.length;
    const decoded = () => [...document.querySelectorAll("#content .tile img")].some(img => img.naturalWidth && img.getBoundingClientRect().top < innerHeight);
    while (!decoded() && elapsed() - result.first < 1200) await wait(16);
    result.decoded = decoded() ? elapsed() : null;
    if (media) {
      await importing;
      const until = async (check, label) => {
        const end = elapsed() + 20000;
        while (!check() && elapsed() < end) await wait(40);
        if (!check()) throw Error(label + " " + JSON.stringify(result));
      };
      const open = name => {
        const index = state.items.findIndex(item => item.name === name);
        if (index < 0) throw Error("missing " + name);
        openViewer(index);
      };
      if(!document.querySelector("#notice-import"))throw Error("Missing import summary");
      window.uxSettingsDialog.open();
      document.querySelector('[data-ux-category="storage"]').click();
      await until(()=>document.querySelector(".ft-storage select"),"storage panel");
      result.limit=document.querySelector(".ft-storage select").value;
      window.uxSettingsDialog.close();
      open("large.jpg");
      const photo = () => document.querySelector("#viewerPhoto > img");
      await until(() => photo()?.naturalWidth, "screen");
      const it = state.items[viewerIndex];
      result.input = [it.width,it.height,it.editRevision,it.name,devicePixelRatio,viewerScreenUrl(it)];
      result.screen = photo().naturalWidth;
      result.route = photo().getAttribute("src");
      if (result.input[4] * Math.max(innerWidth,innerHeight) <= 3840 &&
          (!result.route.includes("/api/screen/") || result.screen >= 8000))
        throw Error("Missing screen preview " + JSON.stringify(result));
      await wait(700);
      const doubleClick=()=>photo().dispatchEvent(new MouseEvent("dblclick",{bubbles:true,clientX:innerWidth*.6,clientY:innerHeight*.5}));
      doubleClick();
      if(viewerZoom!==2)throw Error("Double click failed");
      doubleClick();
      if(viewerZoom!==1||viewerPanX||viewerPanY)throw Error("Fit failed");
      doubleClick();
      await until(() => photo()?.naturalWidth === 8000, "detail");
      result.detail = photo().naturalWidth;
      closeViewer({immediate:true});
      for (const name of ["direct.mp4","legacy.avi"]) {
        await wait(450);
        open(name);
        const video = () => document.querySelector("#viewerStage video");
        await until(() => video()?.readyState >= 2, "video " + name);
        const v = video();
        v.muted = true;
        await v.play();
        await until(() => v.currentTime > 0.1, "play");
        v.pause();
        v.currentTime = 2;
        await until(() => !v.seeking && Math.abs(v.currentTime - 2) < 0.2, "seek");
        result[name] = [v.dataset.viewerVideoSource,v.dataset.compatibilityEngine,v.videoWidth,v.currentTime];
        closeViewer({immediate:true});
      }
      return result;
    }
    if (manual && !cycles) { await importing; await wait(180000); }
    if (manual) {
      await importing;
      await wait(1700);
      const content=document.querySelector("#content");
      content.scrollTop=content.scrollHeight*0.65;
      await wait(1000);
      const tracked=[...content.querySelectorAll(".photo-grid .tile[data-index]")].sort((a,b)=>Math.abs(a.getBoundingClientRect().top-350)-Math.abs(b.getBoundingClientRect().top-350))[0];
      result.id=tracked?.dataset.index;
      result.rail=[];
      for(const collapsed of [false,true,false,true]){
        const snap=()=>{
          const el=document.querySelector('.photo-grid .tile[data-index="'+result.id+'"]');
          const r=el?.getBoundingClientRect();
          return [document.querySelector('#sidebar').offsetWidth,Math.round(r?.left),Math.round(r?.top),Math.round(r?.width),railMotion?.animations.length||0,Math.round(content.scrollTop),Number(el===tracked)];
        };
        const frames=[snap()];
        setSidebarRailCollapsed(collapsed);
        const t=performance.now();
        frames.push(snap());
        for(const ms of [80,180,290,355,415,600]){
          await wait(Math.max(0,ms-(performance.now()-t)));
          frames.push(snap());
        }
        result.rail.push(frames);
      }
      setSidebarRailCollapsed(false);
      await wait(120);
      setSidebarRailCollapsed(true);
      await wait(600);
      result.reversed = !railMotion && sidebarRailCollapsed && tracked.isConnected;
      return result;
    }
    if (wall) {
      const until = async (check, ms) => {
        const end = elapsed() + ms;
        while (!check() && elapsed() < end) await wait(25);
        return !!check();
      };
      const count = () => Number(photoWallFrame?.contentDocument?.documentElement?.dataset.wallCount || 0);
      result.motion = [];
      result.scrubberLeak = false;
      let trace;
      const sampleMotion = (frame, data) => {
        if (!frame?.isConnected || !frame.classList.contains("is-visible")) return;
        if (document.getElementById("libraryTimelineScrubber").getClientRects().length)
          result.scrubberLeak = true;
        const doc = frame.contentDocument;
        const animations = doc.getAnimations();
        if (data === trace.enter && trace.id === "masonryWall") {
          const layer = document.querySelector("#photoWallLoading");
          if (!layer.hidden && layer.getAnimations().some(a => a.transitionProperty === "opacity"))
            data.loaderFade = getComputedStyle(layer).transitionDuration;
          for (const a of animations) {
            if (!a.effect?.target?.matches(".pw-masonry-card")) continue;
            const first = a.effect.getKeyframes()[0];
            if (first.transform && !data.start) {
              data.start = first.transform;
              data.moveMs = a.effect.getTiming().duration;
            }
            if (first.opacity != null) data.fadeMs = a.effect.getTiming().duration;
          }
        }
        const fades = animations.filter(a => a.playState === "running" &&
          a.effect?.getKeyframes().some(k => k.opacity != null) &&
          a.effect.getTiming().duration >= 190 && (a.effect.getTiming().duration <= 250 ||
            (a.effect.target.matches(".pw-masonry-card") && a.effect.getTiming().duration === 360)));
        const delays = fades.map(a => a.effect.getTiming().delay);
        if (delays.length) {
          data.spread = Math.max(data.spread, Math.round(Math.max(...delays)-Math.min(...delays)));
          const values = fades.map(a => Number(doc.defaultView.getComputedStyle(a.effect.target).opacity));
          if (values.some(v => v > 0.02 && v < 0.98) && Math.max(...values)-Math.min(...values) > 0.3)
            data.staggerFrames++;
        }
      };
      const enter = async id => {
        trace = {id, enter:{spread:0,staggerFrames:0},exit:{spread:0,staggerFrames:0}};
        result.motion.push(trace);
        document.querySelector("#albumMenuBtn").click();
        await wait(32);
        const row = document.querySelector('[data-menu-id="' + id + '"]');
        if (!row || !menuOpen) throw Error("Missing action " + id);
        const clicked = performance.now();
        const reveal = event => {
          if (event.source !== photoWallFrame?.contentWindow || event.data?.type !== "photo-wall:reveal-start") return;
          trace.readyMs = Math.round(performance.now() - clicked);
          window.removeEventListener("message", reveal);
        };
        window.addEventListener("message", reveal);
        row.click();
        if (!await until(() => count() && photoWallTransition === "active", 6000))
          throw Error("Wall failed to open " + id + " " + count() + " " + photoWallTransition);
        const frame = photoWallFrame;
        const current = trace;
        const tick = () => {
          if (frame !== photoWallFrame || photoWallTransition !== "active") return;
          sampleMotion(frame,current.enter);
          requestAnimationFrame(tick);
        };
        tick();
      };
      const exit = async () => {
        const start = elapsed();
        const frame = photoWallFrame;
        const leaving = leavePhotoWallMode();
        const tick = () => {
          if (frame !== photoWallFrame) return;
          sampleMotion(frame,trace.exit);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        await leaving;
        trace.exitMs = elapsed() - start;
        trace.scrollbarRestored = !!document.getElementById("libraryTimelineScrubber").getClientRects().length;
        if (photoWallFrame || document.querySelector(".app").inert || state.photoWall)
          throw Error("Stale wall after exit");
        return elapsed() - start;
      };
      await enter(wall);
      result.wall = wall;
      result.initial = count();
      const frame = photoWallFrame;
      const seed = state.photoWallPlayback.seed;
      await until(() => count() > result.initial, 9000);
      result.grown = count();
      result.duringImport = !!state.rootImport;
      await importing;
      await until(() => count() === expected, 5000);
      result.final = count();
      result.sameFrame = frame === photoWallFrame && state.photoWallPlayback.seed === seed;
      result.images = [...frame.contentDocument.images].filter(i => i.naturalWidth).length;
      if (drag && wall === "photoWall") result.drag = await dragProbe(frame);
      result.exitMs = await exit();
      await until(() => state.items.length === expected, 5000);
      result.gallery = state.items.length;
      result.cycles = 0;
      result.maxExit = 0;
      for (let i=0; i<cycles; i++) {
        const kind = ["photoWall","filmrollWall","masonryWall","mosaicWall"][i%4];
        await enter(kind);
        await wait(1650);
        result.maxExit = Math.max(result.maxExit, await exit());
        await wait(170);
        result.cycles++;
        if (i%8===7) {
          document.querySelector("#albumMenuBtn").click();
          await wait(40);
          document.querySelector('[data-menu-id="slideshow"]').click();
          await wait(240);
          if (!window.albumSlideshow.isOpen()) throw Error("Slideshow failed");
          window.albumSlideshow.close({immediate:true});
          await wait(180);
        }
      }
      result.durationMs = elapsed();
      return result;
    }
    for (const id of ["map", "photoWall", "slideshow"]) {
      const click = elapsed();
      document.querySelector("#albumMenuBtn").click();
      await new Promise(requestAnimationFrame);
      const row = document.querySelector('[data-menu-id="' + id + '"]');
      result[id] = {menu: elapsed()-click, found: !!row, importing: !!state.rootImport};
      if (!row) {window.closeMenu({duration:0});continue;}
      row.click();
      await wait(200);
      result[id].open = !!(id === "map" ? state.albumMapOpen : id === "photoWall" ? state.photoWall : window.albumSlideshow.isOpen());
      if (id === "map") {
        while (!state.albumMapItems.length && elapsed() - click < 2200) await wait(30);
        result.map.pointMs = state.albumMapItems.length ? elapsed()-click : null;
        result.map.ready = albumMapReady;
        result.map.points = state.albumMapItems.length;
        window.closeAlbumMap({force:true});
      }
      if (id === "photoWall") window.setPhotoWall(false);
      if (id === "slideshow") window.albumSlideshow.close();
      await wait(250);
    }
    const content = document.querySelector("#content");
    content.scrollTop = 400;
    result.scroll = content.scrollTop;
    window.requestGalleryZoom(1);
    await wait(400);
    window.requestGalleryZoom(-1);
    await importing;
    result.end = elapsed();
    await wait(1800);
    result.finalCount = state.items.length;
    return result;
  } finally { window.fetch = original; }
}

async function displayProbe() {
  const results=[];
  for (const args of [[1280,672,2],[1366,720,1.5],[1366,720,1.25],[1920,1020,1.5],[2560,1380,1.75],[3840,2064,2],[3440,1392,1],[1024,728,1]]) {
    const target=await window.__TAURI_INTERNALS__.invoke("desktop",{action:"displayProbe",args});
    if(!target) return null;
    await new Promise(r=>setTimeout(r,400));
    const hits = [...document.querySelectorAll(".window-controls-windows button")].map(el=>{
      const b=el.getBoundingClientRect();
      return b.width>0 && b.height>0 && b.top>=0 && b.right<=innerWidth+1 &&
        el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2));
    });
    const bar=document.querySelector("#windowControls").getBoundingClientRect();
    const rail=document.querySelector("#sidebarRailBtn").getBoundingClientRect();
    const menuButton=document.querySelector("#albumMenuBtn");
    const menuRect=menuButton.getBoundingClientRect();
    let menuFits=null;
    if(menuRect.width){
      menuButton.click();
      await new Promise(r=>setTimeout(r,450));
      const menu=document.querySelector("#popMenu");
      const rect=menu.getBoundingClientRect();
      menuFits=!menu.hidden && rect.top>=0 && rect.bottom<=innerHeight+1 && rect.left>=0 && rect.right<=innerWidth+1;
      await window.closeMenu({duration:0});
    }
    results.push({menuFits,args,target,actual:[innerWidth,innerHeight,devicePixelRatio],hits,bar:[bar.y,bar.height],rail:[rail.x,rail.y]});
  }
  return results;
}

async function dragProbe(frame) {
  const w = frame.contentWindow, doc = frame.contentDocument;
  const field = doc.querySelector(".photo-wall-field");
  const world = doc.querySelector(".photo-wall-world");
  const raf = () => new Promise(resolve => w.requestAnimationFrame(resolve));
  const fire = (type, x) => field.dispatchEvent(new w.PointerEvent(type, {
    pointerId: 52, isPrimary: true, pointerType: "mouse", bubbles: true,
    clientX: x, clientY: 400, button: 0, buttons: type === "pointerup" ? 0 : 1
  }));
  // Synthetic events do not establish a native pointer capture.
  field.setPointerCapture = () => {};
  const sample = () => {
    let visible = 0, missing = 0, sharp = 0;
    for (const img of doc.querySelectorAll(".photo-tile-art")) {
      const b = img.parentElement.getBoundingClientRect();
      if (b.right <= 0 || b.bottom <= 0 || b.left >= w.innerWidth || b.top >= w.innerHeight) continue;
      visible++;
      if (!img.naturalWidth) missing++;
      else if (!img.currentSrc.includes("fit=motion")) sharp++;
    }
    return {visible, missing, sharp};
  };
  const rounds = [];
  try {
    await new Promise(r => setTimeout(r, 900));
    for (const direction of [-1, 1]) {
      const startX = Number(world.dataset.cameraX);
      fire("pointerdown", 600);
      const times = [];
      let gaps = 0, missing = 0, visible = 0;
      const start = await raf();
      let last = start;
      while (last - start < 2400) {
        const now = await raf();
        times.push(now - last);
        last = now;
        const m = sample();
        visible += m.visible;
        missing += m.missing;
        if (m.missing || !m.visible) gaps++;
        const x = 600 + direction * Math.min(now - start, 2400) * 6;
        for (let i = 3; i >= 0; --i) fire("pointermove", x - direction * i);
      }
      await new Promise(r => setTimeout(r, 110));
      fire("pointerup", 600 + direction * 14400);
      await new Promise(r => setTimeout(r, 700));
      const distance = Math.abs(Number(world.dataset.cameraX) - startX);
      times.sort((a,b) => a-b);
      const settled = sample();
      rounds.push({distance, frames:times.length, p95:Math.round(times[Math.floor(times.length*.95)]),
        slow:times.filter(n=>n>33.5).length, gaps, missing, visible, settled});
      if (!(distance > 14000) || !settled.visible) throw Error(JSON.stringify(rounds));
    }
    const tile = [...doc.querySelectorAll(".photo-tile")].find(el => {
      const b = el.getBoundingClientRect();
      return b.left >= 0 && b.top >= 0 && b.right <= w.innerWidth && b.bottom <= w.innerHeight;
    });
    tile.click();
    await new Promise(r => setTimeout(r, 1100));
    if (!doc.querySelector(".photo-tile.is-focused img")?.naturalWidth)
      throw Error("Focus failed " + JSON.stringify(rounds));
    field.click();
    await new Promise(r => setTimeout(r, 700));
    if (doc.querySelector(".photo-tile.is-focused")) throw Error("Focus did not close");
    return rounds;
  } finally {
    delete field.setPointerCapture;
  }
}
