let viewerIdleTimer, viewerKeyTimer, viewerKeySteps=0;
function wakeViewerTools(){
  const viewer=$("#viewer");
  viewer.classList.remove("ft-quiet");
  clearTimeout(viewerIdleTimer);
  if(!hideViewerTools)return;
  viewerIdleTimer=setTimeout(()=>{
    if(viewer.hidden||viewerInfoOpen||viewerDateOpen||viewerDrag||
       state.items[viewerIndex]?.kind!=="photo"||viewer.matches(":focus-within:has(:focus-visible)"))return;
    if(viewer.querySelector(":is(.viewer-top-close,.viewer-edit-zone,.viewer-step-button,.viewer-filmstrip,.viewer-rating):hover"))return;
    if (viewer.querySelector("#viewerEditZone.is-visible")) return;
    viewer.classList.add("ft-quiet");
  },2400);
}
for(const type of ["pointermove","pointerdown","keydown","wheel","focusin"]){
  document.addEventListener(type,()=>{
    if(!$("#viewer").hidden && !$("#viewer").classList.contains("is-closing"))wakeViewerTools();
  },{capture:true,passive:true});
}
function viewerEdge(index){
  const viewer=$("#viewer");
  let badge=viewer.querySelector(".ft-edge");
  if(!badge){
    badge=document.createElement("div");
    badge.className="ft-edge";
    badge.setAttribute("role","status");
    viewer.append(badge);
  }
  badge.textContent=state.items.length===1?tr("仅此一项","Only item"):
    index===0?tr("第一项","First item"):tr("最后一项","Last item");
  clearTimeout(badge.timer);
  badge.timer=setTimeout(()=>badge.remove(),1050);
}
// Accumulate key repeats and decode only the latest requested item.
function viewerKeyStep(event,delta){
  if(!event.repeat){
    cancelViewerSteps();
    stepViewer(delta);
    return;
  }
  viewerKeySteps+=delta;
  if(viewerKeyTimer)return;
  viewerKeyTimer=setTimeout(()=>{
    const n=state.items.length, steps=viewerKeySteps;
    cancelViewerSteps();
    if(n>1&&!$("#viewer").hidden&&!$("#viewer").classList.contains("is-closing")&&steps%n)stepViewer(steps%n);
  },66);
}
function cancelViewerSteps(){
  clearTimeout(viewerKeyTimer);
  viewerKeyTimer=null;
  viewerKeySteps=0;
}
