const tr = (zh,en) => uiLanguageIsEnglish() ? en : zh;
function readableError(value) {
  const message = String(value?.message || value);
  for (const [pattern,zh,en] of [
    [/os error 5\b|access.*denied|permission denied/i,"没有访问权限，请检查文件夹权限。","Access denied. Check folder permissions."],
    [/os error (2|3)\b|not found|目录不存在/i,"找不到文件或目录，请检查路径和硬盘连接。","Check the file path and drive connection."],
    [/os error 32\b|sharing violation/i,"文件正被占用，请关闭其他使用它的程序后重试。","Close the other app using this file and retry."],
    [/os error 112\b|disk.*full/i,"磁盘空间不足，请腾出空间后重试。","Free some disk space and retry."],
    [/database is (locked|busy)/i,"图库正在写入，请稍后重试。","Library busy. Try again shortly."],
    [/Failed to fetch|networkerror/i,"本地服务暂时不可用，请稍后重试或重启 Fotora。","Local service unavailable. Retry or restart Fotora."],
    [/图库已更新，撤销已过期/,"图库已更新，无法撤销这次操作。","Library changed. This undo has expired."],
  ]) if(pattern.test(message)) return tr(zh,en);
  return uiText(message);
}
function uiButton(label,run) {
  const button=document.createElement("button");
  button.type="button";
  button.textContent=label;
  button.onclick=async e=>{
    e.stopPropagation();
    button.disabled=true;
    try { await run(); } catch(error) { toast(readableError(error),4500); }
    finally { button.disabled=false; }
  };
  return button;
}
function notice(key,text,actions=[],delay=7000) {
  let stack=$("#actionStack");
  if(!stack){
    stack=document.createElement("section");
    stack.id="actionStack";
    stack.setAttribute("aria-live","polite");
    $(".main").append(stack);
  }
  document.getElementById("notice-"+key)?.remove();
  const box=document.createElement("div");
  box.id="notice-"+key;
  const label=document.createElement("span");
  label.textContent=text;
  box.append(label);
  const close=()=>box.remove();
  for(const [title,action] of actions) box.append(uiButton(title,async()=>{await action();close()}));
  const dismiss=uiButton("×",close);
  dismiss.setAttribute("aria-label",tr("关闭","Dismiss"));
  box.append(dismiss);
  stack.append(box);
  let timer;
  const arm=()=>{
    clearTimeout(timer);
    if(delay&&!box.matches(":focus-within,:hover")) timer=setTimeout(close,delay);
  };
  box.onpointerenter=box.onfocusin=()=>clearTimeout(timer);
  box.onpointerleave=box.onfocusout=()=>requestAnimationFrame(arm);
  arm();
}
function notifyChange(path,data,opts){
  if(data.operationRevision)$("#notice-undo")?.remove();
  if(/^\/api\/albums\/\d+\/trash$/.test(path)&&data.operationRevision){
    notice("undo",tr("已解散相簿","Album dissolved"),[[tr("撤销","Undo"),()=>undoLast(data.operationRevision)]]);
    return;
  }
  const names={
    "/api/items/trash":tr("已移至最近删除","Moved to Recently Deleted"),
    "/api/items/move":tr("已移动","Moved"),
    "/api/items/add-to-album":tr("已添加到相簿","Added to album")+(data.album?.name?"「"+data.album.name+"」":""),
  };
  const label=names[path] || (/^\/api\/albums\/\d+\/remove-items$/.test(path)&&tr("已移出相簿","Removed from album"));
  if(!label || !data.operationRevision)return;
  const count=data.trashed??data.changed??0;
  const total=typeof opts?.body==="string" ? (JSON.parse(opts.body)?.ids?.length || count) : count;
  const skipped=total-count;
  const summary=label+" · "+count+(skipped?tr("，未更改 "," · unchanged ")+skipped:"");
  notice("undo",summary,count?[[tr("撤销","Undo"),()=>undoLast(data.operationRevision)]]:[]);
}
function importReport(ctx){
  const stats=ctx.summary;
  if(!stats?.failed?.length)return;
  const {photos,videos,existing,failed=[]}=stats;
  const text=tr(`新增照片 ${photos} · 视频 ${videos} · 已有 ${existing} · 信息读取失败 ${failed.length}`,
    `New photos ${photos} · Videos ${videos} · Existing ${existing} · Metadata failures ${failed.length}`);
  const actions=failed.length?[[tr("查看失败项目","Review failures"),()=>failureList(failed,async()=>{
    const result=await api("/api/metadata/retry",{method:"POST",body:JSON.stringify({rootId:ctx.rootId,ids:failed.map(f=>f.id)})});
    stats.failed=result.failed;
    importReport(ctx);
    markPendingExternalUpdate();
    await flushPendingUpdate();
  })]]:[];
  notice("import",text,actions,failed.length?8000:3000);
}
function failureList(failed,retry) {
  const dialog=document.createElement("dialog");
  dialog.className="ft-failures";
  const title=document.createElement("h3");
  title.textContent=tr("失败项目","Failed items")+" · "+failed.length;
  const list=document.createElement("ol");
  let cursor=0;
  function more(){
    const end=Math.min(cursor+100,failed.length);
    for(;cursor<end;cursor++){
      const f=failed[cursor], row=document.createElement("li");
      row.textContent=(f.name||"#"+f.id)+(f.reason?" — "+readableError(f.reason):"");
      list.append(row);
    }
    next.hidden=cursor>=failed.length;
  }
  const next=uiButton(tr("显示更多","Show more"),more);
  more();
  dialog.append(title,list,next,uiButton(tr("关闭","Close"),()=>dialog.close()),uiButton(tr("仅重试失败项","Retry failed only"),async()=>{
    dialog.close();
    try{await retry()}catch(error){failureList(failed,retry);throw error}
  }));
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
}
function offlineNotice(root){
  const key="offline-"+root.id;
  const check=async()=>{
    const data=await api("/api/state");
    const current=data.roots.find(r=>r.id===root.id);
    if(current?.available===false){offlineNotice(current);return}
    if(current) await pickFolder(current.path);
  };
  notice(key,tr("目录离线 · ","Offline · ")+root.path,[
    [tr("重新检测","Check again"),check],
    [tr("重新定位","Relink"),async()=>{
      const picked=await api("/api/pick-folder",{method:"POST"});
      if(!picked.path || !await askConfirm(null,{
        centered:true,wide:true,
        title:tr("将图库重新关联到以下目录？","Relink library to this folder?"),
        message:picked.path,
        note:tr("仅更新图库路径，不移动或改写磁盘文件。","Updates library paths without moving or changing files."),
        actionText:tr("重新定位","Relink"),
      })){
        offlineNotice(root);return;
      }
      await api("/api/roots/relocate",{method:"POST",body:JSON.stringify({id:root.id,old:root.path,path:picked.path})});
      await pickFolder(picked.path);
    }],
    [tr("移除","Remove"),async()=>{if(!await removeRoot(root.id))offlineNotice(root)}]
  ],0);
}
document.addEventListener("click",e=>{
  const action=e.target.closest("[data-empty-action]")?.dataset.emptyAction;
  if(!action)return;
  e.stopImmediatePropagation();
  if(action==="import")void pickFolder();
  else updateAlbumItems(resetTransientAlbumFilters,{crossfade:true});
},true);
