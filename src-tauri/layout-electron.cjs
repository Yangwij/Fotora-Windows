"use strict";
const {app,ipcMain,BrowserWindow}=require("electron");
const path=require("node:path"),fs=require("node:fs");
const dir=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"fotora-layout-"));
app.setPath("userData",dir);
process.env.PHOTO_DATA=path.join(dir,"data");
process.env.PHOTO_DB=path.join(dir,"data","library-v2.db");
const server=require("../server/index");
for(const [key,value] of Object.entries({"settings:get":{},"settings:set":{ok:true},"window:is-maximized":false,"window:is-fullscreen":false,"window:set-controls-style":{ok:true}})){
 ipcMain.handle(key,()=>value);
}
app.whenReady().then(async()=>{
 const service=await server.start({port:0});
 const win=new BrowserWindow({show:false,frame:false,width:1534,height:951,webPreferences:{backgroundThrottling:false,preload:path.resolve(__dirname,"../electron/preload.js")}});
 await win.loadURL(service.address);
 const result=await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname,"layout-probe.js"),"utf8")+"\nlayoutProbe()");
 console.log("LAYOUT="+JSON.stringify(result));
 win.destroy();
 await service.stop();
 app.exit(0);
}).catch(e=>{console.error(e);app.exit(1)});
