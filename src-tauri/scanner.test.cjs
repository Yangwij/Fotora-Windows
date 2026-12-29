"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { spawn } = require("node:child_process");
const { createInterface } = require("node:readline");
const { once } = require("node:events");

test(
  "目录桥接能匹配乱序响应并区分空目录与读取失败",
  { timeout: 10000 },
  async (t) => {
    const child = spawn(
      process.execPath,
      [
        "-e",
        `
    require("./scanner.cjs");
    const { readDirectoryEntries } = require("../server/fs-scan");
    Promise.allSettled(["照片", "空", "错误"].map(readDirectoryEntries)).then(([first, empty, failed]) => {
      const [file, dir] = first.value;
      console.log(JSON.stringify([file.name, file.isFile(), dir.isDirectory(), empty.value, failed.reason.code]));
    });
  `,
      ],
      { cwd: __dirname },
    );
    t.after(() => child.kill());
    const exit = once(child, "exit");
    const lines = createInterface({ input: child.stdout })[
      Symbol.asyncIterator
    ]();
    const ids = [];
    for (const dir of ["照片", "空", "错误"]) {
      const { value } = await lines.next();
      assert.ok(value.startsWith("FOTORA_READ="));
      const [id, name] = JSON.parse(value.slice("FOTORA_READ=".length));
      assert.equal(name, dir);
      ids.push(id);
    }
    child.stdin.end(
      [
        { id: ids[2], error: "offline" },
        {
          id: ids[0],
          entries: [
            ["图.jpg", true, false],
            ["相册", false, true],
          ],
        },
        { id: ids[1], entries: [] },
      ]
        .map((row) => JSON.stringify(row))
        .join("\n") + "\n",
    );
    assert.deepEqual(JSON.parse((await lines.next()).value), [
      "图.jpg",
      true,
      true,
      [],
      "SCAN_READ_FAILED",
    ]);
    assert.equal((await exit)[0], 0);
  },
);
