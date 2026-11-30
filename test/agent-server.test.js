import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "../agent-server.mjs";

async function server(t, options) {
  const app = createApp(options);
  const listener = app.listen(0, "127.0.0.1");
  await once(listener, "listening");
  t.after(() => new Promise((resolve) => listener.close(resolve)));
  const origin = `http://127.0.0.1:${listener.address().port}`;
  return (path, body, headers = {}) =>
    fetch(
      origin + path,
      body === undefined
        ? {}
        : {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: origin,
              ...headers,
            },
            body: JSON.stringify(body),
          },
    );
}

test("desktop connects to Arena directly, validates proposed files, and forgets the key", async (t) => {
  const urls = [];
  const call = await server(t, {
    desktop: true,
    env: {},
    request: async (url, init) => {
      urls.push(url);
      assert.equal(init.headers.Authorization, "Bearer test-key");
      if (url.endsWith("/models")) return Response.json({ data: [] });
      const body = JSON.parse(init.body);
      assert.equal(body.model, "coding-router-preview");
      assert.equal(body.response_format, undefined);
      const { files } = JSON.parse(body.messages[1].content);
      assert.deepEqual(
        files.map((f) => f.path),
        ["src/index.ts"],
      );
      const change = (path) => ({ path, content: "export {};" });
      const output = {
        message: "Готово",
        changes: [
          change("src/new.ts"),
          change(".env"),
          change("../outside.ts"),
        ],
      };
      return Response.json({
        choices: [
          {
            message: {
              content: "```json\n" + JSON.stringify(output) + "\n```",
            },
          },
        ],
      });
    },
  });
  assert.equal(
    (
      await call(
        "/api/arena",
        { key: "test-key" },
        { Origin: "https://elsewhere.invalid" },
      )
    ).status,
    403,
  );
  assert.equal(urls.length, 0);
  assert.equal((await call("/api/status").then((r) => r.json())).mode, "demo");
  const settings = await call("/api/arena", { key: "test-key" }).then((r) =>
    r.json(),
  );
  assert.deepEqual(settings, {
    desktop: true,
    mode: "ai",
    provider: "arena",
    model: "coding-router-preview",
  });
  const answer = await call("/api/agent", {
    prompt: "Add file",
    files: [
      { path: "src/index.ts", content: "// code" },
      { path: ".env", content: "PRIVATE" },
    ],
  }).then((r) => r.json());
  assert.deepEqual(answer.changes, [
    { path: "src/new.ts", content: "export {};" },
  ]);
  assert.deepEqual(urls, [
    "https://api.arena.ai/v1/models",
    "https://api.arena.ai/v1/chat/completions",
  ]);
  assert.equal(
    (await call("/api/arena", { disconnect: true }).then((r) => r.json())).mode,
    "demo",
  );
  assert.equal(
    (await call("/api/agent", { prompt: "hello", files: [] })).status,
    503,
  );
});

test("Arena access restrictions are surfaced without exposing provider data", async (t) => {
  const call = await server(t, {
    env: { ARENA_API_KEY: "restricted" },
    request: async () =>
      new Response("private provider diagnostic", { status: 403 }),
  });
  const response = await call("/api/agent", { prompt: "hello", files: [] });
  assert.equal(response.status, 502);
  const { error } = await response.json();
  assert.match(error, /сторонних приложений/);
  assert.doesNotMatch(error, /private provider/);
  assert.equal((await call("/api/arena", { key: "test-key" })).status, 404);
});
