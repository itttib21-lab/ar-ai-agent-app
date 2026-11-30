import { execFile } from "node:child_process";
import { join } from "node:path";
import { getAsset, getAssetKeys } from "node:sea";
import { createApp } from "../agent-server.mjs";

const app = createApp({ desktop: true });
const types = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  woff2: "font/woff2",
  svg: "image/svg+xml",
  png: "image/png",
};
const assets = new Set(getAssetKeys());
app.get(/.*/, (req, res) => {
  const path = req.path === "/" ? "/index.html" : req.path;
  if (!assets.has(path)) return res.sendStatus(404);
  const type = types[path.split(".").at(-1)] || "application/octet-stream";
  res.set("X-Content-Type-Options", "nosniff");
  res.set(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  );
  res.type(type).send(Buffer.from(getAsset(path)));
});

const server = app.listen(0, "127.0.0.1", () => {
  const url = `http://127.0.0.1:${server.address().port}/`;
  console.log(
    `Arena Studio: ${url}\nKeep this window open while using Arena Studio. Close it to quit.`,
  );
  if (process.platform === "win32" && !process.argv.includes("--no-browser")) {
    const system = join(
      process.env.SystemRoot || "C:\\Windows",
      "System32",
      "rundll32.exe",
    );
    execFile(
      system,
      ["url.dll,FileProtocolHandler", url],
      { windowsHide: true },
      (error) => {
        if (error) console.error(`Open the app in a browser at ${url}`);
      },
    );
  }
});
