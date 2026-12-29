function formatStorage(bytes){
  const power=Math.max(0,Math.min(4,Math.floor(Math.log2(bytes||1)/10)));
  return (bytes/1024**power).toLocaleString(undefined,{maximumFractionDigits:1})+" "+["B","KiB","MiB","GiB","TiB"][power];
}
async function renderStorage(panel){
  let data = null, busy = false;
  const caches = [];
  function element(tag, text = ""){
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }
  function row(label, value){
    const line = element("div");
    line.append(element("span",label), value);
    panel.append(line);
  }
  function button(label, run){
    const control = element("button", label);
    control.type = "button";
    control.disabled = true;
    control.onclick = async event => {
      event.stopPropagation();
      if(busy) return;
      busy = true;
      try { await run(); }
      catch(error){ toast(readableError(error),4500); }
      finally { busy = false; }
    };
    return control;
  }
  async function confirmAction(anchor, options, request){
    const answer = askConfirm(anchor,{centered:true,...options});
    document.getElementById("askCancel")?.focus({preventScroll:true});
    const confirmed = await answer;
    if(!panel.isConnected) return;
    anchor.focus({preventScroll:true});
    if(confirmed) await refresh(request);
  }
  function cacheRow(label, field, action){
    const tools = element("span");
    tools.className = "cache-tools";
    const size = element("span","—");
    const clear = button(tr("清理","Clear"),()=>confirmAction(clear,{
      title:tr(`清理${label}？`,`Clear ${label.toLowerCase()}?`),
      message:tr(`将清理所有图库的这类缓存（${size.textContent}）。原图、视频和编辑记录会保留。下次查看时会按需重新生成。`,`Clear this cache across all libraries (${size.textContent})? Originals and edits are preserved. Files regenerate as needed.`),
      actionText:tr("清理","Clear"),
    },{action}));
    clear.setAttribute("aria-label",tr("清理","Clear ")+label);
    caches.push({field,size,clear});
    tools.append(size,clear);
    row(label,tools);
  }

  panel.append(element("h2",tr("存储空间","Storage")));
  cacheRow(tr("缩略图（含视频小封面）","Thumbnails incl. small posters"),"thumbs","clearThumbs");
  cacheRow(tr("视频封面","Video posters"),"posters","clearPosters");
  cacheRow(tr("预览与转码","Previews and transcodes"),"other","clearPreviews");
  cacheRow(tr("空间照片缓存","Spatial photo cache"),"spatialBytes","clearSpatial");
  const database = element("span","—");
  row(tr("图库数据库","Library database"),database);
  const limit = element("select");
  limit.disabled = true;
  limit.setAttribute("aria-label",tr("缩略图上限","Thumbnail limit"));
  for(const size of [1,2,4,8,16,32]) limit.add(new Option(size+" GiB",size));
  limit.selectedIndex = -1;
  limit.onchange = async ()=>{
    if(busy){ limit.value = data.limit; return; }
    busy = true;
    try { await refresh({action:"limit",limit:Number(limit.value)}); }
    finally { busy = false; }
  };
  row(tr("缩略图上限","Thumbnail limit"),limit);
  const help = element("p",tr("缩略图上限立即生效。请退出空间照片后再清理缓存。清理不会删除原图或 SHARP 文件。 ","Thumbnail limits apply immediately. Close spatial photos before clearing their cache."));
  const progress = element("p");
  progress.className = "storage-progress";
  const clean = button(tr("清理无效缩略图","Clean obsolete thumbnails"),()=>refresh({action:"clean"}));
  const rebuild = button(tr("重建当前图库缩略图","Rebuild current thumbnails"),()=>confirmAction(rebuild,{
    title:tr("重建当前图库的缩略图？","Rebuild current thumbnails?"),
    message:tr("将清除当前图库的缩略图并在后台重新生成。原文件和编辑记录会保留。","Thumbnails will be rebuilt in the background. Originals and edits are preserved."),
    actionText:tr("重新生成","Rebuild"),
  },{action:"rebuild",rootId:data.rootId}));
  clean.dataset.storageAction = "clean";
  rebuild.dataset.storageAction = "rebuild";
  const status = element("p",tr("正在统计存储空间…","Checking storage…"));
  status.setAttribute("role","status");
  const retry = button(tr("重新检测","Refresh"),()=>refresh());
  retry.hidden = true;
  panel.append(help,progress,clean,rebuild,status,retry);

  async function refresh(request){
    panel.setAttribute("aria-busy","true");
    const timer = setTimeout(()=>status.textContent=tr("正在处理…","Working…"),300);
    try {
      data = await api("/api/storage",request?{method:"POST",body:JSON.stringify(request)}:undefined);
      if(!panel.isConnected) return;
      for(const {field,size,clear} of caches){
        size.textContent = formatStorage(data[field]||0);
        clear.disabled = !data[field];
      }
      database.textContent = formatStorage(data.database);
      limit.value = data.limit;
      limit.disabled = clean.disabled = false;
      rebuild.disabled = !data.rootId || rootImportInProgress;
      retry.hidden = true;
      status.textContent = !request ? "" : request.action==="limit"?tr("上限已保存","Limit saved"):
        (request.action==="rebuild"?tr("已安排后台重建 · ","Rebuild queued · "):"")+
        tr(`已清理 ${data.removed} 项，占用中 ${data.locked} 项`,`Removed ${data.removed}, busy ${data.locked}`);
      progress.dataset.revision = String(Number(progress.dataset.revision||0)+1);
      if(data.rootId) void watchWarmProgress(progress,data.rootId,progress.dataset.revision);
      else progress.textContent = "";
    } catch(error){
      if(data) limit.value = data.limit;
      status.textContent = readableError(error);
      retry.hidden = retry.disabled = false;
    } finally {
      clearTimeout(timer);
      panel.removeAttribute("aria-busy");
    }
  }
  await refresh();
}

async function watchWarmProgress(label,rootId,revision){
  while(label.dataset.revision===revision && label.isConnected && !$("#uxSettingsLayer").hidden && state.activeRootId===rootId){
    let job;
    try { ({job}=await api("/api/thumbs/atlas/warm")); } catch {return}
    if(label.dataset.revision!==revision || !job || !label.isConnected || state.activeRootId!==rootId)return;
    const failed=job.failedItems||0;
    const count=(job.processedItems||0)+" / "+job.totalItems;
    label.textContent=tr("后台缩略图 · ","Background thumbnails · ")+count+
      (failed?tr(" · 失败 "," · Failed ")+failed:"");
    if(job.status==="error")label.textContent=tr("缩略图任务中断，请重新生成。","Thumbnail task interrupted. Rebuild to retry.");
    if(job.status!=="running")return;
    await new Promise(resolve=>setTimeout(resolve,1200));
  }
}
