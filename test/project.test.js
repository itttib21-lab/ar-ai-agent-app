import test from "node:test";
import assert from "node:assert/strict";
import {
  safePath,
  shareable,
  readText,
  writeToFolder,
  diffLines,
} from "../src/project.js";

test("paths stay relative and generated directories are ignored", () => {
  assert.equal(safePath("src/utils.ts"), true);
  for (const path of [
    "/etc/config",
    "../settings",
    "src/../README.md",
    "src\\code.ts",
    "x//y",
    "C:/test",
    "src/node_modules/x",
    ".git/config",
    "",
  ])
    assert.equal(safePath(path), false, path);
});

test("secrets are not shared in agent context", () => {
  assert.equal(shareable("src/config.ts"), true);
  for (const path of [
    ".env",
    "src/.env.local",
    "keys/cert.pem",
    ".npmrc",
    "config/credentials.json",
    "config/secrets.yml",
  ])
    assert.equal(shareable(path), false, path);
});

test("text reader skips binary and oversized files", async () => {
  assert.equal(await readText(new File(["hello"], "test.txt")), "hello");
  assert.equal(
    await readText(new File([new Uint8Array([0xff, 0xfe])], "test.bin")),
    null,
  );
  assert.equal(
    await readText(new File(["x".repeat(350001)], "test.txt")),
    null,
  );
});

function mockFolder(entries = new Map()) {
  return {
    entries,
    async getDirectoryHandle(name, { create }) {
      if (!entries.has(name) && create) entries.set(name, mockFolder());
      return entries.get(name);
    },
    async getFileHandle(name, { create } = {}) {
      if (!entries.has(name)) {
        if (!create) throw new DOMException("missing", "NotFoundError");
        entries.set(name, "");
      }
      return {
        async getFile() {
          return new File([entries.get(name)], name);
        },
        async createWritable() {
          let data;
          return {
            async write(value) {
              data = value;
            },
            async close() {
              entries.set(name, data);
            },
          };
        },
      };
    },
  };
}

test("writer creates nested files and detects stale or unrelated changes", async () => {
  const dir = mockFolder(new Map([["index.ts", "original"]]));
  await writeToFolder(dir, "src/utils.ts", "export {};");
  assert.equal(dir.entries.get("src").entries.get("utils.ts"), "export {};");
  await assert.rejects(
    writeToFolder(dir, "index.ts", "changed", "older content"),
    /изменился/,
  );
  await assert.rejects(writeToFolder(dir, "index.ts", "changed"), /изменился/);
  assert.equal(dir.entries.get("index.ts"), "original");
  await writeToFolder(dir, "index.ts", "changed", "original");
  assert.equal(dir.entries.get("index.ts"), "changed");
});

test("diff marks replacements and does not hide large changes", () => {
  assert.deepEqual(diffLines("a\nb", "a\nc"), [
    [" ", "a"],
    ["−", "b"],
    ["+", "c"],
  ]);
  const before = Array(650).fill("a"),
    after = Array(650).fill("b");
  const result = diffLines(before.join("\n"), after.join("\n"));
  assert.equal(result.filter(([kind]) => kind === "−").length, 650);
  assert.equal(result.filter(([kind]) => kind === "+").length, 650);
});
