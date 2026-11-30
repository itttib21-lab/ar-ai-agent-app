import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { resolve } from "node:path";

const path = resolve(
  process.argv[2] || "artifacts/Arena-Studio-Windows-x64.exe",
);
const env = { ...process.env, ARENA_API_KEY: "", OPENAI_API_KEY: "" };
const child = spawn(path, ["--no-browser"], {
  env,
  stdio: ["ignore", "pipe", "inherit"],
});
try {
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(Error("Desktop server did not start")),
      15000,
    );
    const finish = (fn, value) => {
      clearTimeout(timer);
      fn(value);
    };
    child.once("error", (error) => finish(reject, error));
    child.once("exit", (code) =>
      finish(reject, Error(`Launcher exited (${code})`)),
    );
    let log = "";
    child.stdout.on("data", (chunk) => {
      log += chunk;
      const match = log.match(/Arena Studio: (http:\/\/127\.0\.0\.1:\d+\/)/);
      if (match) finish(resolve, match[1]);
    });
  });
  const html = await fetch(url).then((r) => {
    assert.equal(r.status, 200);
    return r.text();
  });
  const js = html.match(/src="(\/assets\/[^"\s]+\.js)"/)[1];
  assert.equal((await fetch(new URL(js, url))).status, 200);
  const status = await fetch(new URL("/api/status", url)).then((r) => r.json());
  assert.equal(status.desktop, true);
  assert.equal(status.mode, "demo");
  console.log("Desktop: local listener, embedded UI, and status API verified.");
} finally {
  child.kill();
}
