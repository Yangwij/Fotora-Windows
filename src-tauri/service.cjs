"use strict";

const path = require("node:path");
const base = path.join(process.env.FOTORA_PREVIEW_DIR, "data");
process.env.PHOTO_DATA = process.env.ALBUM_DATA = base;
process.env.PHOTO_DB = path.join(base, "library-v2.db");
require("./scanner.cjs");
const api = require("../server/index.js");

async function run() {
  const service = await api.start({ port: 0 });
  process.stdin.once("end", async () => {
    await service.stop();
    process.exit(0);
  });
  process.stdin.resume();
  console.log("FOTORA_PORT=" + service.port);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
