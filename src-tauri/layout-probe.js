async function layoutProbe() {
  await document.fonts.ready;
  await new Promise(resolve=>setTimeout(resolve,1100));
  const result={viewport:[innerWidth,innerHeight]};
  for(const id of ["windowControls","sidebar","sidebarTitle","sidebarList","sidebarResizer","toolbarLeftZone","toolbarRightZone","content","trashNavBtn","viewer"]){
    const el=document.getElementById(id);
    if(!el) throw Error(id);
    const r=el.getBoundingClientRect(),s=getComputedStyle(el);
    result[id]=[...[r.x,r.y,r.width,r.height].map(Math.round),s.display,s.fontSize,s.fontWeight,s.color,s.backgroundColor];
  }
  return result;
}
