import test from "node:test";
import assert from "node:assert/strict";
import { prepareTabRequest, importTabReply } from "../src/arena-tab.js";

const files = {
  "src/index.ts": "const original = true;",
  "src/long.ts": "x".repeat(12001),
  "README.md": "Notes",
  ".env": "PRIVATE_TOKEN",
};
const draft = prepareTabRequest({
  id: "test-id",
  task: "Update the project",
  files,
  paths: ["src/index.ts", "src/index.ts", "src/long.ts", ".env"],
});
const encode = (changes, requestId = draft.id) =>
  JSON.stringify({ requestId, message: "Готово", changes });
const change = (path, content = "export {};") => ({ path, content });

test("tab request includes only approved paths, with long files marked truncated", () => {
  assert.deepEqual(
    draft.attached.map(({ path, truncated }) => ({ path, truncated })),
    [
      { path: "src/index.ts", truncated: false },
      { path: "src/long.ts", truncated: true },
    ],
  );
  assert.equal(draft.attached[1].content.length, 12000);
  assert.doesNotMatch(draft.request, /PRIVATE_TOKEN|README\.md/);
});

test("pasted fenced reply becomes reviewable changes without modifying the project", () => {
  const result = importTabReply(
    "Готово!\n```json\n" +
      encode([change("src/index.ts"), change("src/new.ts")]) +
      "\n```",
    draft,
    files,
  );
  assert.equal(result.changes[0].before, files["src/index.ts"]);
  assert.equal(result.changes[1].before, undefined);
  assert.equal(files["src/index.ts"], "const original = true;");
  assert.equal(Object.hasOwn(files, "src/new.ts"), false);
  assert.deepEqual(importTabReply(encode([]), draft, files).changes, []);
});

test("tab import rejects unrelated, stale, truncated or unsafe edits", () => {
  assert.throws(
    () => importTabReply(encode([], "another-id"), draft, files),
    /requestId/,
  );
  assert.throws(
    () =>
      importTabReply(encode([change("src/index.ts")]), draft, {
        ...files,
        "src/index.ts": "already changed",
      }),
    /изменился/,
  );
  for (const path of ["src/long.ts", "README.md", "src/new.ts"])
    assert.throws(
      () =>
        importTabReply(encode([change(path)]), draft, {
          ...files,
          "src/new.ts": "created later",
        }),
      /не был приложен полностью/,
    );
  for (const path of ["../escape.ts", ".env"])
    assert.throws(
      () => importTabReply(encode([change(path)]), draft, files),
      /недопустимые пути/,
    );
  assert.throws(
    () =>
      importTabReply(
        encode([change("new.ts"), change("new.ts/child")]),
        draft,
        files,
      ),
    /конфликтует/,
  );
  assert.throws(
    () =>
      importTabReply(
        encode([change("new.ts"), change("new.ts")]),
        draft,
        files,
      ),
    /дубликаты/,
  );
});
