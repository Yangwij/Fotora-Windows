"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const sharp = require("sharp");
const { DatabaseSync } = require("node:sqlite");

async function check() {
  const [, , port, base] = process.argv;
  const root = path.join(base, "测试 图库");
  const folder = path.join(root, "春天");
  await fs.mkdir(folder, { recursive: true });
  const photo = path.join(folder, "一.jpg");
  await sharp({
    create: { width: 50, height: 50, channels: 3, background: "#00ff00" },
  })
    .jpeg()
    .toFile(photo);
  const response = await fetch("http://127.0.0.1:" + port + "/api/roots", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path: root }),
    signal: AbortSignal.timeout(30000),
  });
  assert.equal(response.status, 200, await response.text());
  const db = new DatabaseSync(path.join(base, "data", "library-v2.db"), {
    readOnly: true,
  });
  try {
    assert.equal(db.prepare("SELECT path FROM items").get()?.path, photo);
  } finally {
    db.close();
  }
}
check().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
