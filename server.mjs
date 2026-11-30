import express from "express";
import { fileURLToPath } from "node:url";
import { createApp } from "./agent-server.mjs";
const dev = process.argv.includes("--dev");
const app = createApp();
if (dev) {
  const { createServer } = await import("vite");
  const vite = await createServer({
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.use(vite.middlewares);
} else {
  const dir = fileURLToPath(new URL("./dist/", import.meta.url));
  app.use(express.static(dir));
  app.get("/", (_req, res) => res.sendFile(dir + "index.html"));
}
app.listen(Number(process.env.PORT || 5173), "0.0.0.0", () =>
  console.log(`Arena Studio · http://localhost:${process.env.PORT || 5173}`),
);
