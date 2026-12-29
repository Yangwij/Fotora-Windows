const { createInterface } = require("node:readline");
const pending = new Map();
let sequence = 0;

function readDirectory(dir) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    process.stdout.write("FOTORA_READ=" + JSON.stringify([id, dir]) + "\n");
  });
}

createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, entries, error } = JSON.parse(line);
  const request = pending.get(id);
  if (!request) return;
  pending.delete(id);
  if (error) return request.reject(new Error(error));
  request.resolve(
    entries.map(([name, file, directory]) => ({
      name,
      isFile: () => file,
      isDirectory: () => directory,
    })),
  );
});

process.stdin.once("end", () => {
  for (const request of pending.values())
    request.reject(new Error("Disconnected"));
  pending.clear();
});
require("../server/fs-scan").setDirectoryReader(readDirectory);
