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
    provider: "arena",
    model: "coding-router-preview",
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

test("Ollama uses installed local models without credentials or a cloud fallback", async (t) => {
  const requests = [];
  const localModel = "qwen2.5-coder:3b";
  let removed = false;
  const call = await server(t, {
    desktop: true,
    env: { ARENA_API_KEY: "cloud-key", OPENAI_API_KEY: "other-key" },
    request: async (url, init) => {
      requests.push(url);
      assert.equal(init.headers?.Authorization, undefined);
      assert.equal(init.redirect, "error");
      if (url.endsWith("/api/tags"))
        return Response.json({
          models: [
            ...(!removed ? [{ name: localModel }] : []),
            { name: "big-model:cloud" },
            {
              name: "alias:latest",
              remote_host: "https://service.invalid",
              remote_model: "big-model",
            },
          ],
        });
      assert.equal(url, "http://127.0.0.1:11434/api/chat");
      const { model, stream, format, messages } = JSON.parse(init.body);
      assert.equal(model, localModel);
      assert.equal(stream, false);
      assert.equal(format, "json");
      assert.deepEqual(
        JSON.parse(messages[1].content).files.map((f) => f.path),
        ["src/index.ts"],
      );
      return Response.json({
        message: {
          content: JSON.stringify({
            message: "Локальная правка",
            changes: [{ path: "src/new.ts", content: "export {};" }],
          }),
        },
      });
    },
  });
  const prompt = {
    prompt: "Add a file",
    provider: "ollama",
    model: localModel,
    files: [
      { path: "src/index.ts", content: "export {};" },
      { path: ".env", content: "secret" },
    ],
  };
  assert.equal(
    (await call("/api/ollama/models", {}, { Origin: "https://other.invalid" }))
      .status,
    403,
  );
  assert.equal((await call("/api/agent", prompt)).status, 409);
  assert.equal(requests.length, 0);
  assert.deepEqual(await call("/api/ollama/models", {}).then((r) => r.json()), {
    models: [localModel],
  });
  assert.equal(
    (await call("/api/ollama", { model: "big-model:cloud" })).status,
    400,
  );
  assert.deepEqual(
    await call("/api/ollama", { model: localModel }).then((r) => r.json()),
    { desktop: true, mode: "ai", provider: "ollama", model: localModel },
  );
  assert.deepEqual(
    (await call("/api/agent", prompt).then((r) => r.json())).changes,
    [{ path: "src/new.ts", content: "export {};" }],
  );
  removed = true;
  assert.equal((await call("/api/agent", prompt)).status, 502);
  assert.equal(requests.filter((url) => url.endsWith("/api/chat")).length, 1);
  assert.equal(
    (await call("/api/ollama", { disconnect: true }).then((r) => r.json()))
      .provider,
    null,
  );
  assert.equal((await call("/api/agent", prompt)).status, 503);
});

test("Ollama reports missing local server and is not exposed by the web preview", async (t) => {
  const disabled = await server(t, {
    env: {},
    request: () => {
      throw Error("unexpected");
    },
  });
  assert.equal((await disabled("/api/ollama/models", {})).status, 404);
  const desktop = await server(t, {
    desktop: true,
    env: {},
    request: async () => {
      throw Error("connection refused");
    },
  });
  const response = await desktop("/api/ollama/models", {});
  assert.equal(response.status, 502);
  assert.match((await response.json()).error, /Запустите Ollama/);
});

test("desktop downloads only catalog entries and streams sanitized progress", async (t) => {
  const calls = [];
  const call = await server(t, {
    desktop: true,
    env: {},
    request: async (url, init) => {
      calls.push(url);
      assert.equal(init.headers.Authorization, undefined);
      assert.equal(init.redirect, "error");
      assert.deepEqual(JSON.parse(init.body), {
        model: "qwen3.5:4b",
        stream: true,
      });
      const stream = new ReadableStream({
        start(controller) {
          for (const chunk of [
            '{"status":"downloading","completed":',
            '20,"total":100,"digest":"do not forward"}\n{"status":"success"}\n',
          ])
            controller.enqueue(new TextEncoder().encode(chunk));
          controller.close();
        },
      });
      return new Response(stream);
    },
  });
  assert.equal(
    (await call("/api/ollama/pull", { model: "qwen3.5:cloud" })).status,
    400,
  );
  assert.equal(
    (
      await call(
        "/api/ollama/pull",
        { model: "qwen3.5:4b" },
        { Origin: "https://example.invalid" },
      )
    ).status,
    403,
  );
  assert.equal(calls.length, 0);
  const result = await call("/api/ollama/pull", { model: "qwen3.5:4b" });
  assert.equal(result.status, 200);
  assert.match(result.headers.get("content-type"), /application\/x-ndjson/);
  assert.deepEqual((await result.text()).trim().split("\n").map(JSON.parse), [
    { type: "progress", percent: 20 },
    { type: "done" },
  ]);
  assert.deepEqual(calls, ["http://127.0.0.1:11434/api/pull"]);
});

test("missing completion in an Ollama download is not reported as success", async (t) => {
  const call = await server(t, {
    desktop: true,
    env: {},
    request: async () => new Response('{"status":"verifying"}\n'),
  });
  const result = await call("/api/ollama/pull", { model: "qwen3.5:4b" });
  const events = (await result.text()).trim().split("\n").map(JSON.parse);
  assert.deepEqual(
    events.map((e) => e.type),
    ["progress", "error"],
  );
});

test("server mode sends inference to the selected HTTPS origin and never falls back locally", async (t) => {
  const urls = [];
  const model = "qwen3.5:4b";
  const first = "https://models.example.test";
  const second = "https://other.example.test";
  const call = await server(t, {
    desktop: true,
    env: { ARENA_API_KEY: "cloud-key" },
    request: async (url, init) => {
      urls.push(url);
      assert.equal(init.redirect, "error");
      assert.equal(
        init.headers?.Authorization,
        url.startsWith(first) ? "Bearer access-token" : undefined,
      );
      if (url.endsWith("/api/tags"))
        return Response.json({ models: [{ name: model }] });
      assert.equal(url, first + "/api/chat");
      const body = JSON.parse(init.body);
      assert.equal(body.model, model);
      assert.equal(body.options, undefined);
      assert.deepEqual(
        JSON.parse(body.messages[1].content).files.map((x) => x.path),
        ["src/index.ts"],
      );
      return Response.json({
        message: { content: '{"message":"Выполнено на сервере","changes":[]}' },
      });
    },
  });
  for (const origin of [
    "http://models.example.test",
    "https://models.example.test/extra",
    "https://u:p@models.example.test",
    "https://127.0.0.1",
  ]) {
    assert.equal(
      (await call("/api/ollama/remote", { action: "list", origin })).status,
      400,
    );
  }
  assert.equal(
    (
      await call(
        "/api/ollama/remote",
        { action: "list", origin: first },
        { Origin: "https://other-site.test" },
      )
    ).status,
    403,
  );
  assert.equal(urls.length, 0);
  const response = await call("/api/ollama/remote", {
    action: "connect",
    origin: first,
    model,
    token: "access-token",
  }).then((r) => r.json());
  assert.equal(response.provider, "ollama_remote");
  assert.equal(response.remoteOrigin, first);
  assert.ok(response.connection);
  assert.doesNotMatch(JSON.stringify(response), /access-token/);
  const input = {
    prompt: "Explain",
    provider: "ollama_remote",
    model,
    connection: response.connection,
    files: [
      { path: "src/index.ts", content: "export {};" },
      { path: ".env", content: "test secret" },
    ],
  };
  assert.equal(
    (await call("/api/agent", input).then((r) => r.json())).message,
    "Выполнено на сервере",
  );
  const reconnected = await call("/api/ollama/remote", {
    action: "connect",
    origin: second,
    model,
  }).then((r) => r.json());
  assert.notEqual(reconnected.connection, response.connection);
  assert.equal((await call("/api/agent", input)).status, 409);
  assert.deepEqual(urls, [
    first + "/api/tags",
    first + "/api/chat",
    second + "/api/tags",
  ]);
  assert.equal(
    (
      await call("/api/ollama/remote", { action: "disconnect" }).then((r) =>
        r.json(),
      )
    ).provider,
    null,
  );
});

test("web preview cannot be used as a proxy to arbitrary Ollama servers", async (t) => {
  const call = await server(t, {
    env: {},
    request: () => assert.fail("unexpected outbound request"),
  });
  assert.equal(
    (
      await call("/api/ollama/remote", {
        action: "list",
        origin: "https://models.example.test",
      })
    ).status,
    404,
  );
});
