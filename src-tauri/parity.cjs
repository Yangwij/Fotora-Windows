"use strict";
const path = require("node:path");
const fs = require("node:fs/promises");
// Test-only reference checkout. Keep its packages outside the Rust distribution.
const referenceRoot = path.resolve(process.env.FOTORA_REFERENCE_ROOT || path.join(__dirname, ".."));
const referenceRequire = require("node:module").createRequire(path.join(referenceRoot, "package.json"));
const sharp = referenceRequire("sharp");
const assert = require("node:assert/strict");
const [, , port, dir] = process.argv;
process.env.PHOTO_DATA = path.join(dir, "legacy");
process.env.PHOTO_DB = path.join(process.env.PHOTO_DATA, "library-v2.db");
const original = referenceRequire("./server/index");
const base = "http://127.0.0.1:" + port;
let failed = 0,
  passed = 0;
async function run() {
  const service = await original.start({ port: 0 });
  try {
    const folder = path.join(dir, "对照图库");
    await fs.mkdir(path.join(folder, "春天"), { recursive: true });
    for (const name of ["春天/风景", "正方形", "春天/人像"]) {
      await sharp({
        create: {
          width: name === "正方形" ? 80 : 120,
          height: 80,
          channels: 3,
          background: "#4a7aff",
        },
      })
        .jpeg()
        .toFile(path.join(folder, name + ".jpg"));
    }
    const exec=require("node:util").promisify(require("node:child_process").execFile);
    const ffmpeg=path.resolve("../vendor/engines/ffmpeg.exe");
    await exec(ffmpeg,["-nostdin","-loglevel","error","-f","lavfi","-i","testsrc2=size=320x180:rate=12","-t","1","-c:v","libx264","-pix_fmt","yuv420p",path.join(folder,"测试视频.mp4")],{windowsHide:true});
    for(const format of ["png","webp","tiff","gif"]){
      await sharp(path.join(folder,"正方形.jpg")).toFormat(format).toFile(path.join(folder,"样本."+format));
    }
    async function api(host, p, body, method = body ? "POST" : "GET") {
      const r = await fetch(host + "/api/" + p, {
        method,
        headers: { Origin: host, "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(30000),
      });
      if (!r.ok) throw Error(p + " " + r.status + " " + (await r.text()));
      return r.headers.get("content-type").includes("json")
        ? r.json()
        : Buffer.from(await r.arrayBuffer());
    }
    async function scenario(host) {
      const get = (p) => api(host, p);
      const post = (p, b = {}) => api(host, p, b);
      const results = {};
      const check = async (key, f) => {
        try {
          results[key] = await f();
        } catch (e) {
          results[key] = { error: e.message };
        }
      };
      const imported = await post("roots", { path: folder });
      const albums = imported.state.albums;
      const album = albums.find((a) => a.name === "春天");
      const list = (await get("library/items")).items;
      const item = list.find((x) => x.name === "风景.jpg");
      if (!album || !item) throw Error(JSON.stringify(imported.state));
      const id = item.id,
        ids = [id],
        aid = album.id;
      const names = (v) => v.items.map((i) => i.name).sort();
      const current = async () =>
        (await get("library/items")).items.find((i) => i.id === id);
      await check("图库结构", () =>
        albums
          .map((a) => [
            a.name,
            a.kind,
            a.depth,
            a.count,
            a.childCount,
            a.isRoot,
          ])
          .sort(),
      );
      await check("图库项目", () =>
        list
          .map((x) => [
            x.name,
            x.width,
            x.height,
            x.kind,
            x.metaState,
            x.rating,
            x.favorite,
          ])
          .sort(),
      );
      await check("相簿项目", async () =>
        names(await get("albums/" + aid + "/items")),
      );
      await check("收藏", async () => {
        await post("items/favorite", { ids, favorite: true });
        return names(await get("favorites/items"));
      });
      await check("评分", async () => {
        await post("items/rating", { ids, rating: 4 });
        return (await current()).rating;
      });
      await check("调整时间", async () => {
        await post("items/date", { ids, takenAt: 1700000000000 });
        return (await current()).taken_at;
      });
      await check("恢复时间", async () => {
        await post("items/restore-date", { ids });
        return (await current()).taken_at;
      });
      await check("时间编号", async () => {
        await post("items/number-times", {
          dates: [{ id, takenAt: 1700000010000 }],
        });
        return (await current()).taken_at;
      });
      await check("相机", async () => {
        await post("items/camera", { ids, deviceId: "sony-a7m4" });
        return (await current()).camera;
      });
      await check("定位", async () => {
        await post("items/location", {
          ids,
          lat: 30.5,
          lon: 120.4,
          locationName: "杭州",
        });
        return names(await get("locations/stream"));
      });
      await check("位置撤销", async () => {
        await post("undo");
        return names(await get("locations/stream"));
      });
      await check("照片墙封面", async () => {
        const v = await get("walls/albums");
        return Object.fromEntries(
          Object.entries(v).map(([k, l]) => [
            k,
            l.map((a) => [a.name, a.photoCount]).sort(),
          ]),
        );
      });
      for (const wall of ["photo", "mosaic", "filmroll", "masonry"]) {
        await check(wall + "照片", async () =>
          names(await get(wall + "-wall/photos?albums=" + aid)),
        );
        await check(wall + "裁剪", async () => {
          const { crop } = await post(wall + "-wall/crop", {
            itemId: id,
            x: 0.3,
            y: 0.6,
            size: 0.8,
            ratioKey: "9:16",
          });
          return [crop.x ?? null, crop.size ?? null, crop.ratioKey ?? null];
        });
      }
      await check("原图", async () =>
        (await get("file/" + id)).equals(await fs.readFile(item.path)),
      );
      await check("旋转", async () => {
        await api(
          host,
          "edit/" + id,
          { recipe: { geometry: { quarterTurns: 1 } } },
          "PUT",
        );
        const m = await sharp(await get("view/" + id)).metadata();
        return [m.width, m.height];
      });
      await check("还原编辑", async () => {
        await api(host, "edit/" + id, null, "DELETE");
        return (await get("edit/" + id)).revision;
      });
      await check("最近删除", async () => {
        await post("items/trash", { ids });
        return names(await get("trash"));
      });
      await check("恢复项目", async () => {
        await post("trash/restore", { ids });
        return names(await get("library/items"));
      });
      await check("解散相簿", async () => {
        await post("albums/" + aid + "/trash");
        return (await get("state")).albums.map((a) => a.name).sort();
      });
      await check("撤销解散", async () => {
        await post("undo");
        return names(await get("albums/" + aid + "/items"));
      });
      const dimensions=async p=>{const m=await sharp(await get(p)).metadata();return [m.width,m.height]};
      for(const format of ["png","webp","tiff","gif","jpg"]){
        const sample=list.find(x=>x.name.endsWith("."+format));
        await check(format+"缩略图",()=>dimensions("thumb/"+sample.id+"?size=64"));
        await check(format+"预览",()=>dimensions("view/"+sample.id));
      }
      const video=list.find(x=>x.kind==="video");
      await check("视频索引",()=>[video.name,video.width,video.height,Math.round(video.duration)]);
      await check("视频原文件",async()=> (await get("file/"+video.id)).equals(await fs.readFile(video.path)));
      await check("视频首帧",()=>dimensions("opening/"+video.id));
      await check("视频缩略图",()=>dimensions("thumb/"+video.id+"?size=64"));
      await check("缩略图集",()=>dimensions("thumbs/atlas?ids="+list.map(i=>i.id).join(",")+"&cell=64&cols=4"));
      await check("相簿改名",async()=>{const data=await post("albums/"+aid+"/rename",{name:"测试相簿"});return data.album.name;});
      await check("取消收藏",async()=>{await post("items/favorite",{ids,favorite:false});return names(await get("favorites/items"));});
      return results;
    }
    const a = await scenario(service.address),
      b = await scenario(base);
    for (const k of Object.keys(a)) {
      try {
        assert.ok(!a[k]?.error);
        assert.deepEqual(a[k], b[k]);
        passed++;
      } catch {
        console.log("DIFF", k, JSON.stringify(a[k]), JSON.stringify(b[k]));
        failed++;
      }
    }
    console.log({ passed, failed });
    if (failed) process.exitCode = 1;
  } finally {
    await service.stop();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

