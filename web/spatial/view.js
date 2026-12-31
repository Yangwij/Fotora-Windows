// Stop rendering before calling this. Only a manual exit on the same photo
// should keep the last frame around for the transition back to the original.
function retireSpatialCanvas(canvas, fade, img, gl = null) {
  function release() {
    if (gl) gl.getExtension("WEBGL_lose_context")?.loseContext();
    else canvas.width = 0;
  }
  function detach() {
    canvas.remove();
    // Let the viewer present the original before retiring the backing surface.
    if (window.requestIdleCallback) window.requestIdleCallback(release, { timeout: 450 });
    else setTimeout(release, 32);
  }
  if (!fade || !canvas.isConnected || document.hidden || !img.isConnected) {
    detach();
    return;
  }
  const src = img.currentSrc;
  if (img.parentElement.querySelector(".viewer-live-video")) stopLiveMotion();
  // Keep the last rendered frame until the underlying still has had a paint.
  let finished = false;
  const timeout = setTimeout(finish, 1500);
  function finish() {
    if (finished) return;
    finished = true;
    clearTimeout(timeout);
    detach();
  }
  function reveal() {
    if (finished || !canvas.isConnected || !img.isConnected ||
        img.currentSrc !== src || document.hidden ||
        matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return;
    }
    const exit = canvas.animate([{ opacity: getComputedStyle(canvas).opacity }, { opacity: 0 }], {
      duration: 145, easing: "cubic-bezier(.22,.7,.3,1)", fill: "forwards",
    });
    exit.finished.then(finish, finish);
  }
  const painted = () => requestAnimationFrame(() => requestAnimationFrame(reveal));
  img.decode().then(painted, painted);
}

function createSpatialCube() {
  const cube = document.createElement("span");
  cube.className = "spatial-cube";
  cube.setAttribute("aria-hidden", "true");
  // Project each corner before stroking so edge-on faces keep a continuous line.
  const ns = "http://www.w3.org/2000/svg";
  const frame = document.createElementNS(ns, "svg");
  frame.setAttribute("viewBox", "-75 -75 150 150");
  frame.setAttribute("aria-hidden", "true");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const turns = [[0,-45], [22,0], [44,0], [54,-4], [100,-225]];
  function project(axis, side, t, corner = 0) {
    const stop = turns.findIndex(([time], i) => i && time >= t);
    const [start, from] = turns[stop - 1], [end, to] = turns[stop];
    const angle = (from + (to - from) * (t - start) / (end - start)) * Math.PI / 180;
    const c = Math.cos(angle), s = Math.sin(angle);
    const opening = Math.max(0, Math.min(1, t / 21, (55 - t) / 11));
    const distance = 25 + 18 * opening ** 2 * (3 - 2 * opening);
    const points = [[-25,-25], [25,-25], [25,25], [-25,25]].map(pair => {
      pair.splice(axis, 0, side * distance);
      const [x, y, z] = pair;
      const scale = 260 / (260 + x * s - z * c);
      return ((x * c + z * s) * scale).toFixed(2) + " " + (y * scale).toFixed(2);
    });
    if (corner) {
      // Only a near vertical edge can cross the ring once the cube closes.
      const near = side * c - corner * s > 0;
      const edge = corner < 0 ? [points[0], points[3]] : [points[1], points[2]];
      const x = Math.abs(corner * c + side * s) * 25;
      const opacity = near && t >= 55 && t <= 89
        ? Math.max(0, Math.min(1, (20 - x) / 8)) : 0;
      return { d: "M" + edge.join("L"), opacity };
    }
    return "M" + points.join("L") + "Z";
  }
  for (const axis of [0, 1, 2]) {
    for (const side of [-1, 1]) {
      const face = document.createElementNS(ns, "path");
      face.setAttribute("d", project(axis, side, 0));
      frame.append(face);
      if (reduced) continue;
      // Sample once. The browser interpolates the paths without a JS render loop.
      const frames = Array.from({ length: 101 }, (_, t) => ({
        d: 'path("' + project(axis, side, t) + '")',
        opacity: axis === 2 ? Math.min(1, Math.max(0, 1 - t / 10, (t - 46) / 8)) : 1,
      }));
      face.animate(frames, { duration: 3200, iterations: Infinity });
    }
  }
  // Keep the original CSS ring independent of both rotating layers.
  const ring = document.createElement("span");
  ring.className = "spatial-ring";
  const front = frame.cloneNode(false);
  if (!reduced) {
    // Draw near edges again above the ring, leaving distant edges behind it.
    for (const side of [-1, 1]) {
      for (const corner of [-1, 1]) {
        const edge = document.createElementNS(ns, "path");
        edge.classList.add("spatial-near");
        front.append(edge);
        const keys = Array.from({ length: 101 }, (_, t) => {
          const { d, opacity } = project(2, side, t, corner);
          return { d: 'path("' + d + '")', opacity };
        });
        edge.animate(keys, { duration: 3200, iterations: Infinity });
      }
    }
    // The end pose is mirror-symmetric. Keep the opening and closing timings.
    for (const layer of [frame, front]) layer.animate([{ transform: "scaleX(1)" }, { transform: "scaleX(-1)" }],
      { duration: 6400, easing: "steps(2, jump-none)", iterations: Infinity });
  }
  cube.append(frame, ring, front);
  return cube;
}

function createSpatialLoading(button, status, title) {
  let fade, running = false;
  function reset() {
    status.removeAttribute("aria-label");
    clearTimeout(fade);
    status.classList.remove("spatial-loading", "spatial-done");
    status.replaceChildren();
  }
  return {
    start() {
      if (running) return;
      reset();
      running = true;
      status.setAttribute("aria-label", title);
      button.setAttribute("aria-busy", "true");
      status.classList.add("spatial-loading");
      status.replaceChildren(createSpatialCube());
    },
    stop(completed = false) {
      const wasRunning = running;
      running = false;
      button.setAttribute("aria-busy", "false");
      if (completed && wasRunning) {
        status.classList.add("spatial-done");
        fade = setTimeout(reset, 180);
      } else reset();
    },
  };
}

(() => {
  const viewer = document.querySelector("#viewer"),
    stage = document.querySelector("#viewerStage");
  const button = document.querySelector("#spaceToggle"),
    status = document.querySelector("#spaceStatus");
  const loading = createSpatialLoading(button, status, "正在生成空间照片");
  const exitPhoto = document.getElementById("exitFullPhoto");
  exitPhoto.onpointerdown = e => e.stopPropagation();
  exitPhoto.onclick = e => {
    e.stopPropagation();
    closeViewer();
  };

  const modes=document.createElement('div');
  modes.id='spaceCompare';modes.hidden=true;
  button.before(modes);
  let configured=false;
  let info={},checking=false;
  const preference = "fotora.sharp.paused";
  let paused = false;
  try { paused = localStorage.getItem(preference) === "1"; } catch {}
  function display(){
    const el=document.querySelector('[data-sharp-status]');
    if(!el)return;
    const panel=el.closest(".ux-settings-groups");
    const master=panel.querySelector('[data-sharp-action="toggle"]');
    const select=panel.querySelector(".sharp-select");
    const path=panel.querySelector(".sharp-path");
    const root=info.path || "";
    const ready=!!info.enabled;
    el.dataset.state=checking?"checking":ready?"ready":root?"error":"empty";
    el.textContent=checking?tr("正在检查","Checking"):ready?tr("已就绪","Ready"):
      root?tr("不可用","Unavailable"):tr("未配置","Not configured");
    master.disabled=checking;
    const locked=!configured || checking;
    select.disabled=locked;
    for(const row of panel.querySelectorAll(".sharp-env,.sharp-help,.sharp-foot,.ux-settings-group-title")){
      row.classList.toggle("sharp-muted",locked);
      row.inert=locked;
    }
    master.setAttribute("aria-checked",String(configured));
    select.textContent=ready?tr("更改文件夹","Change folder"):root?tr("重新选择","Choose again"):tr("选择文件夹","Choose folder");
    const cut=Math.max(root.lastIndexOf("/"),root.lastIndexOf("\\"),0);
    path.firstElementChild.textContent=root.slice(0,cut);
    path.lastElementChild.textContent=root?root.slice(cut):tr("请选择可信的 SHARP 文件夹","Choose a trusted SHARP folder");
    const help=panel.querySelector(".sharp-help");
    help.hidden=ready;
    if(!ready && root)help.open=true;
    for(const control of panel.querySelectorAll("[data-sharp-dependent]")){
      control.disabled=locked;
      control.closest(".ux-settings-row").classList.toggle("sharp-muted",control.disabled);
    }
  }
  window.renderSharpSettings=display;
  async function update(action){
    if(checking)return;
    checking=true;
    display();
    try{
      const toggle=action==="toggle";
      if(toggle)action=configured || info.enabled?"sharpStatus":"sharpSelect";
      const next=await window.__TAURI_INTERNALS__.invoke("desktop",{action,args:{}});
      let off=paused;
      if(toggle && configured)off=true;
      else if(next.enabled && (toggle || next.path!==info.path))off=false;
      if(off!==paused){
        localStorage.setItem(preference,off?"1":"0");
        paused=off;
      }
      const active=!!next.enabled && !paused;
      if(next.path!==info.path || active!==configured){
        clear();
        photoId=null;
      }
      info=next;
      configured=active;
      syncSharpWindowMode(active);
      sync();
    }catch(err){toast(String(err))}
    finally{checking=false;display()}
  }
  document.addEventListener("click",e=>{
    const control=e.target.closest("[data-sharp-action]");
    if(control && !control.disabled){e.stopPropagation();update(control.dataset.sharpAction)}
  },true);
  const play=document.createElement("button");
  play.id="spacePlay";
  play.type="button";
  play.hidden=true;
  play.setAttribute("aria-controls","viewerStage");
  modes.prepend(play);
  for(const control of [play,button])control.onpointerdown=e=>e.stopPropagation();
  function playbackLabel(){
    const on=!!job?.playing;
    play.hidden=!job || job.pending;
    play.setAttribute("aria-label",on?"暂停 SHARP 空间照片":"播放 SHARP 空间照片");
    play.setAttribute("aria-pressed",String(on));
    play.innerHTML='<svg viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true"><path d="'+
      (on?"M4 3h3v10H4zM9 3h3v10H9z":"M4 2.5v11L13 8z")+'"/></svg>';
  }
  play.onclick=e=>{
    e.stopPropagation();
    if(!job || job.pending)return;
    job.playing=!job.playing;
    playbackLabel();
    job.resume();
  };
  let autoTimer, photoId=null, handled=false;
  function suppress(){
    clearTimeout(autoTimer);
    handled=true;
  }
  let job=null, timeout, cancel=Promise.resolve();
  function label(){
    playbackLabel();
    stage.classList.toggle("spatial-active",!!job);
    syncViewerEditVisibility();
    modes.hidden=play.hidden;modes.classList.toggle("is-open",!play.hidden);
    button.setAttribute("aria-label",job?(job.pending?"取消生成 SHARP":"关闭 SHARP 空间照片"):"SHARP 空间照片");
    button.setAttribute("aria-pressed",String(!!job));
    button.setAttribute("aria-busy",String(!!job?.pending));
  }
  function clear(fade=false){
    clearTimeout(timeout);
    loading.stop();
    const old=job;
    if(!old)return;
    job=null;
    old.fadeOnExit=fade && !old.pending && photo()===old.img && !viewer.classList.contains("is-closing");
    old.controller.abort();
    if(old.sent) cancel=fetch("/api/sharp/cancel/"+old.id,{method:"POST",keepalive:true}).catch(()=>{});
    label();
  }
  const photo=()=>!configured || viewer.hidden || viewer.classList.contains("is-closing") || state.items[viewerIndex]?.kind!=="photo"?null:stage.querySelector("#viewerPhoto > img:not(.viewer-photo-poster)");
  function livePlaying(){
    const video=stage.querySelector("#viewerPhoto .viewer-live-video");
    return video && !video.paused && !video.ended && !video.error;
  }
  function sync(){
    const img=photo();
    const nextId=viewer.hidden?null:state.items[viewerIndex]?.id;
    if(photoId!==nextId){
      photoId=nextId;
      handled=false;
      clearTimeout(autoTimer);
    }
    button.hidden=!img;
    if(job && (nextId!==job.item || img!==job.img ||
       (!job.waiting && (img.currentSrc!==job.src || img.src!==job.url || !img.complete))))clear();
    if(job?.waiting && img?.complete && img.naturalWidth)startReady(job);
    // Wait for actual playback, not just the Live Photo preference.
    if(!img || livePlaying() || !spatialAutoOpen || handled || job || !img.complete || !img.naturalWidth)return;
    // Delay heavy work until a photo stays selected. Never retry a cancelled photo.
    clearTimeout(autoTimer);
    autoTimer=setTimeout(()=>{
      if(!configured || livePlaying() || nextId!==state.items[viewerIndex]?.id || photo()!==img || handled || job ||
         !spatialAutoOpen || document.hidden || viewer.classList.contains("is-closing") ||
         button.getAttribute("aria-pressed")==="true" || typeof photoEditorOpen!=="undefined" && photoEditorOpen)return;
      if(viewerLiveAutoplayTimer){sync();return}
      if(configured)begin(img);
    },650);
  }
  function failure(current,message){
    if(current!==job)return;
    clear();

    status.textContent=message;
    timeout=setTimeout(()=>status.textContent="",4500);
  }
  function startPreview(current){
    const {img,controller,id,item}=current, signal=controller.signal;
    const canvas=document.createElement("canvas");
    canvas.className="spatial-view sharp-cuda";
    const ctx=canvas.getContext("2d",{alpha:false});
    if(typeof viewerZoom!=="undefined" && viewerZoom!==1)resetViewerZoom();
    let x=0,y=0,tx=0,ty=0,z=0,tz=0,busy=false,raf=0,timer=0,resizePending=true;
    // Use a native cursor so pointer movement stays independent of CUDA frames.
    const updateCursor=()=>{
      const accent=getComputedStyle(stage).getPropertyValue("--accent").trim() || "#0a84ff";
      const svg='<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="3.5" fill="#0006"/><circle cx="8" cy="8" r="2.5" fill="'+accent+'" stroke="white" stroke-width=".8" stroke-opacity=".85"/></svg>';
      stage.style.setProperty("--sharp-pointer",'url("data:image/svg+xml,'+encodeURIComponent(svg)+'") 8 8, crosshair');
    };
    const themeObserver=new MutationObserver(updateCursor);
    const moving=()=>tx!==x || ty!==y || tz!==z || ax!==targetX || ay!==targetY;
    const request=()=>{
      if(!signal.aborted && !busy && !raf)raf=requestAnimationFrame(render);
    };
    let phase=0,last=0,blend=0,fromX=0,fromY=0;
    current.resume=()=>{
      fromX=tx=x;fromY=ty=y;
      last=blend=0;
      request();
    };
    // Store zoom-weighted offsets so a new wheel gesture never snaps the camera.
    let ax=0,ay=0,targetX=0,targetY=0,anchorX=0,anchorY=0,lastWheel=-Infinity;
    const capture={signal,capture:true,passive:false};
    stage.addEventListener("wheel",e=>{
      e.preventDefault();
      e.stopImmediatePropagation();
      const pixels=e.deltaY*(e.deltaMode===1?32:e.deltaMode===2?800:1);
      const now=performance.now();
      if(now-lastWheel>220){
        const r=img.getBoundingClientRect();
        const weight=v=>.7*Math.max(-.85,Math.min(.85,v));
        anchorX=weight(2*(e.clientX-r.left)/Math.max(1,r.width)-1);
        anchorY=weight(2*(e.clientY-r.top)/Math.max(1,r.height)-1);
      }
      lastWheel=now;
      const next=Math.min(1,Math.max(0,tz-pixels/1000));
      if(next>tz){
        targetX+=(next-tz)*anchorX;
        targetY+=(next-tz)*anchorY;
      }else if(tz){
        targetX*=next/tz;
        targetY*=next/tz;
      }
      tz=next;
      request();
    },capture);
    stage.addEventListener("dblclick",e=>{
      e.preventDefault();
      e.stopImmediatePropagation();
      current.playing=false;
      playbackLabel();
      tx=ty=tz=targetX=targetY=0;
      lastWheel=-Infinity;
      phase=last=blend=0;
      request();
    },capture);
    document.addEventListener("visibilitychange",()=>{
      last=0;
      if(!document.hidden)request();
    },{signal});
    const observer=new ResizeObserver(()=>{resizePending=true;request()});
    signal.addEventListener("abort",()=>{
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      observer.disconnect();
      themeObserver.disconnect();
      stage.classList.remove("sharp-active");
      stage.style.removeProperty("--sharp-pointer");
      if (!canvas.dataset.returnFrame) retireSpatialCanvas(canvas,current.fadeOnExit,img);
    },{once:true});
    async function render(now){
      raf=0;
      if(signal.aborted || busy || document.hidden)return;
      if(photo()!==img || state.items[viewerIndex]?.id!==item){clear();return}
      const width=img.clientWidth,height=img.clientHeight;
      if(!width || !height)return;
      // Reduce readback during interaction. Always finish with a full detail frame.
      const preview=current.sent && (moving() || current.playing);
      const scale=Math.min(devicePixelRatio,(preview?1440:1920)/Math.max(width,height));
      const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
      const first=!current.sent;
      busy=true;
      resizePending=false;
      const elapsed=last?Math.min(100,Math.max(0,now-last)):0;
      last=now;
      // Idle time before the first input is not camera travel time.
      const dt=elapsed && elapsed<90?elapsed:16;
      const k=1-Math.exp(-dt/105);
      const ease=(value,target)=>Math.abs(target-value)<.00025?target:value+(target-value)*k;
      z=ease(z,tz);
      ax=ease(ax,targetX);
      ay=ease(ay,targetY);
      if(current.playing && !first){
        phase+=elapsed*2*Math.PI/1000;
        blend=Math.min(1,blend+elapsed/1350);
        const t=blend*blend*(3-2*blend);
        x=fromX+(.76*Math.cos(phase)-fromX)*t;
        y=fromY+(.76*Math.sin(phase)-fromY)*t;
      }else{
        x=ease(x,tx); y=ease(y,ty);
      }
      const packet=new ArrayBuffer(28);
      const offset=v=>z?Math.max(-.595,Math.min(.595,v/z)):0;
      new Float32Array(packet,20,2).set([offset(ax),offset(ay)]);
      new DataView(packet).setFloat32(16,z,true);
      new Float32Array(packet,0,2).set([x*(1-.12*z),y*(1-.12*z)]);
      new Uint32Array(packet,8,2).set([w,h]);
      try{
        if(first)await cancel;
        if(signal.aborted)return;
        current.sent=true;
        timer=setTimeout(()=>failure(current,"SHARP 响应超时"),first?180000:15000);
        const url=first?"/api/sharp/run/"+id+"?item="+encodeURIComponent(item):"/api/sharp/frame/"+id;
        const res=await fetch(url,{method:"POST",body:packet,signal,cache:"no-store"});
        if(!res.ok){
          const error=first?await res.text():"";

          if(error.includes("SHARP busy")){
            failure(current,"SHARP 正在处理其他照片，请稍后重试");
            return;
          }
          throw Error("SHARP "+res.status);
        }
        const data=await res.arrayBuffer();
        clearTimeout(timer);
        if(signal.aborted)return;
        if(data.byteLength!==w*h*4)throw Error("incomplete CUDA frame");
        if(canvas.width!==w)canvas.width=w;
        if(canvas.height!==h)canvas.height=h;
        canvas.style.width=width+"px";
        canvas.style.height=height+"px";
        ctx.putImageData(new ImageData(new Uint8ClampedArray(data),w,h),0,0);
        if(first){
          img.after(canvas);
          updateCursor();
          stage.classList.add("sharp-active");
          for(const node of [document.documentElement,document.body])
            themeObserver.observe(node,{attributes:true,attributeFilter:["class","style","data-color-theme","data-color-mode"]});
          current.pending=false;
          last=0;
          label();
          loading.stop(true);
        }
        busy=false;
        if(current.playing || resizePending || moving() || preview){
          // A slow response already consumed a refresh interval. Keep one request in flight.
          const ready=performance.now();
          if(!first && ready-now>=16 && (current.playing || moving()))void render(ready);
          else request();
        }else last=0;
      }catch(err){
        if(signal.aborted)return;
        console.warn(err);
        failure(current,first?"SHARP 无法生成，请检查原图格式和 CUDA 显存":"SHARP 渲染失败");
      }
    }
    // Sample the whole monitor, including the taskbar. Keep one IPC call in flight.
    let previous=null, cursorFrame=0, nativeCursor=window.albumWindow?.sharpCursor;
    function follow(px,py){
      const prior=previous;
      previous=[px,py];
      if(!prior || (prior[0]===px && prior[1]===py) || current.playing)return;
      const axis=v=>Math.max(-1,Math.min(1,2*v-1));
      tx=axis(px);
      ty=axis(py);
      request();
    }
    async function sample(){
      if(signal.aborted || !nativeCursor)return;
      if(!current.pending && !current.playing && !document.hidden){
        try{
          const point=await nativeCursor();
          if(!signal.aborted && !document.hidden)follow(...point);
        }catch{
          nativeCursor=null;
          previous=null;
          return;
        }
      }else previous=null;
      if(!signal.aborted)cursorFrame=requestAnimationFrame(sample);
    }
    signal.addEventListener("abort",()=>cancelAnimationFrame(cursorFrame),{once:true});
    window.addEventListener("pointermove",e=>{
      if(current.pending || (nativeCursor && e.pointerType==="mouse"))return;
      follow((e.screenX-(screen.left||0))/screen.width,(e.screenY-(screen.top||0))/screen.height);
    },{signal,capture:true});
    sample();
    observer.observe(img);
    request();
  }
  button.onclick=e=>{
    e.stopPropagation();
    suppress();

    if(job){clear(true);return}
    begin(photo());
  };
  function begin(img){
    if(!configured || !img || viewer.hidden || viewer.classList.contains("is-closing"))return;

    if(img.complete && !img.naturalWidth){toast("请先重新加载原图");return}
    suppress();
    clear();
    if(isLivePhoto(state.items[viewerIndex]))stopLiveMotion();
    job={playing:spatialAutoPlay,img,item:state.items[viewerIndex].id,controller:new AbortController(),id:crypto.randomUUID(),pending:true,waiting:true};
    label();
    loading.start();
    if(img.complete && img.naturalWidth)startReady(job);
  }
  function startReady(current){
    current.waiting=false;
    current.src=current.img.currentSrc;
    current.url=current.img.src;
    startPreview(current);
  }
  const observer=new MutationObserver(sync);
  observer.observe(viewer,{attributes:true,attributeFilter:["hidden","class"]});
  observer.observe(stage,{attributes:true,attributeFilter:["src","srcset"],childList:true,subtree:true});
  stage.addEventListener("load",sync,true);
  for(const event of ["pause","ended","error"]){
    stage.addEventListener(event,e=>{
      if(e.target.matches(".viewer-live-video"))sync();
      if(event==="error" && job?.waiting && e.target===job.img){
        const pending=job;
        // Let the viewer attempt its original-file fallback first.
        setTimeout(()=>{
          if(job===pending && pending.img.complete && !pending.img.naturalWidth){
            clear();
            toast("请先重新加载原图");
          }
        },0);
      }
    },true);
  }
  window.addEventListener("pagehide",()=>{suppress();clear()});
  window.addEventListener("sharp-close",e=>{suppress();clear(e.detail===true)});
  document.getElementById("viewerEditButton")?.addEventListener("click",()=>{suppress();clear()},true);
  document.addEventListener("visibilitychange",sync);
  label();sync();update("sharpStatus");
})();
