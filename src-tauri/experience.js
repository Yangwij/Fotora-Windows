// Runs only on the disposable library supplied by --experience-probe.
async function experienceProbe({path}) {
  const checks={}, wait=ms=>new Promise(r=>setTimeout(r,ms));
  const check=(key,ok,detail="")=>{checks[key]=ok?true:"FAIL "+detail};
  const until=async(fn,ms=3500)=>{
    const start=performance.now();
    while(!fn()&&performance.now()-start<ms) await wait(40);
    return !!fn();
  };
  const click=async(sel,ms=280)=>{
    const el=typeof sel==="string"?document.querySelector(sel):sel;
    if(!el)throw Error("Missing "+sel);
    el.click();await wait(ms);
  };
  const key=(key,repeat=false)=>document.body.dispatchEvent(new KeyboardEvent("keydown",{key,repeat,bubbles:true,cancelable:true}));
  const errors=[];
  window.addEventListener("error",e=>errors.push(e.message));
  window.addEventListener("unhandledrejection",e=>errors.push(String(e.reason)));
  const original=window.fetch;
  let folder=path;
  window.fetch=(url,opts)=>url==="/api/pick-folder"?Promise.resolve(Response.json({path:folder})):original(url,opts);
  window.alert=msg=>errors.push(String(msg));
  try{
    checks.before=[path,rootImportInProgress,exportInFlight,!!state.exportTask,typeof pickFolder];
    await window.pickFolder(path);
    checks.after=[state.roots.length,$("#toast").textContent,state.busy];
    const reportReady=()=>state.items.length===29 && /信息读取失败 1|Metadata failures 1/.test($("#notice-import")?.textContent);
    check("import",await until(reportReady),state.items.length);
    checks.report=$("#notice-import")?.textContent;
    await click("#notice-import button");
    check("failures",$(".ft-failures li")?.textContent==="broken.jpg");
    await click(".ft-failures button:last-child");
    check("retry",await until(reportReady));
    $("#notice-import button:last-child")?.click();
    await click("#sidebarRailBtn",420);
    await click("#sidebarOptionsBtn");
    await click('[data-ux-category="viewer"]');
    const toggles=[...document.querySelectorAll("[data-ux-toggle]")];
    const keep=toggles.find(b=>b.parentElement.textContent.includes("保持缩放"));
    await click(keep);
    await click("[data-ux-settings-confirm]");
    check("keepSetting",keepViewerZoom);
    await click("#sidebarOptionsBtn");
    await click('[data-ux-category="storage"]');
    const ready=()=>$(".ft-storage select:enabled") && !$(".ft-storage[aria-busy=true]");
    const status=()=>$(".ft-storage [role=status]")?.textContent||"";
    const clean='.ft-storage [data-storage-action="clean"]';
    const rebuild='.ft-storage [data-storage-action="rebuild"]';
    check("storage",await until(ready) && $(".ft-storage select").value==="4",status());
    const limit=$(".ft-storage select");
    limit.value="2";limit.dispatchEvent(new Event("change",{bubbles:true}));
    check("limit",await until(()=>ready() && /上限已保存|Limit saved/.test(status())) &&
      (await api("/api/storage")).limit===2,status());
    await click(clean);
    check("cleanup",await until(()=>ready() && /已清理|Removed/.test(status())),status());
    const previous=status();
    await click(rebuild);
    const prompted=!$("#ask").hidden;
    await click("#askCancel");
    check("cancel",prompted && $("#ask").hidden && !$("#uxSettingsLayer").hidden && previous===status());
    await click(rebuild);
    await click("#askOk");
    check("rebuild",await until(()=>ready() && /已安排后台重建|Rebuild queued/.test(status()),9000),status());
    // The deliberately invalid JPEG has no thumbnail. All valid inputs must finish.
    let job;
    const deadline=performance.now()+20000;
    do {
      ({job}=await api("/api/thumbs/atlas/warm"));
      if(job && job.status!=="running")break;
      await wait(100);
    } while(performance.now()<deadline);
    check("rebuildFinished",job?.processedItems===29 && job.totalItems===29 &&
      job.failedItems===1 && job.status==="partial",JSON.stringify(job));
    await click("[data-ux-settings-confirm]");
    await select("library");await wait(400);
    applyAlbumFilter("video");await wait(600);
    check("empty",!!$("[data-empty-action]"),$("#content").innerText.slice(0,60));
    await click("[data-empty-action]");
    check("clear",await until(()=>state.items.length===29));
    const album=state.albums.find(a=>a.name==="QA0");
    const second=state.albums.find(a=>a.name==="QA1");
    await select(album.id);await wait(500);
    const tile=i=>document.querySelector('#content .tile[data-index="'+i+'"]');
    await click(tile(0),700);
    const photo=()=>$("#viewerPhoto > img");
    const dbl=()=>photo().dispatchEvent(new MouseEvent("dblclick",{bubbles:true,clientX:innerWidth*.58,clientY:innerHeight*.5}));
    dbl();await wait(350);
    check("zoom",viewerZoom===2&&viewerPanX<0,viewerZoom+"/"+viewerPanX);
    key("ArrowRight");await wait(420);
    check("kept",viewerZoom===2 && viewerIndex===1,viewerZoom+"/"+viewerIndex);
    dbl();check("fit",viewerZoom===1&&!viewerPanX);
    for(let n=0;n<5;n++)key("ArrowRight",true);
    await wait(400);
    check("fast",viewerIndex===6&&$("#viewerTitle").textContent===state.items[6].name,viewerIndex);
    key("End");await wait(300);
    check("end",!!$(".ft-edge")&&viewerIndex===13);
    key("Home");await wait(300);
    check("start",!!$(".ft-edge")&&viewerIndex===0);
    await wait(2450);
    check("idle",$("#viewer").classList.contains("ft-quiet"));
    $("#viewerStage").dispatchEvent(new PointerEvent("pointermove",{bubbles:true}));
    check("wake",!$("#viewer").classList.contains("ft-quiet"));
    key("Escape");await wait(540);
    check("return",$("#viewer").hidden && !!tile(0),$("#viewer").className);
    const albumReady=()=>!undoing && !state.busy && !state.select &&
      state.activeId===album.id && state.items.length===14 && tile(0) && tile(1);
    const choose=async()=>{
      if(!await until(albumReady,12000))throw Error("Album not ready for selection");
      await click("#selectBtn");
      if(!await until(()=>state.select && tile(0) && tile(1)))throw Error("Selection not ready");
      await click(tile(0),60);
      await click(tile(1),60);
    };
    for(const [label,act] of [["move",()=>moveSelectedTo(second.id)],["remove",()=>removeSelectedFromAlbum()],["trash",()=>trashSelected()]]){
      await choose();check(label+"Select",state.selected.size===2,state.selected.size);
      await act();await wait(400);
      check(label,!!$("#notice-undo")&&state.items.length===12,state.items.length+"/"+$("#notice-undo")?.textContent);
      await click("#notice-undo button");
      check(label+"Undo",await until(albumReady,12000),state.items.length+"/"+$("#toast").textContent);
      await wait(550);
    }
    await select("library");await wait(350);
    const removing=removeRoot(state.activeRootId);
    await wait(310);
    check("warning",$("#askNote").textContent.includes("保留")&&$("#askNote").scrollHeight<=$("#askNote").clientHeight+1);
    await click("#askCancel");await removing;
    check("preserved",state.roots.length===1);
    folder=(await window.__TAURI_INTERNALS__.invoke("desktop",{action:"fixtureMove",args:null})).path;
    applyState(await api("/api/state"));await handleUnavailableRoots();
    await click('[id^="notice-offline"] button');
    check("offline",!!$('[id^="notice-offline"]'));
    await click('[id^="notice-offline"] button:nth-of-type(2)');
    await click("#askOk");
    check("relink",await until(()=>state.roots[0].path.endsWith("新位置")&&!rootImportInProgress,9000),state.roots[0].path);
  }catch(e){checks.stopped=String(e)+e.stack}
  finally{window.fetch=original}
  checks.errors=errors;
  return checks;
}
