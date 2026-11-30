export const initialFiles = {
  "src/index.ts": `import { createServer } from './server';
import { config } from './config';

// Arena Studio · пример приложения
const app = createServer({
  name: 'arena-starter',
  version: '1.0.0',
});

app.get('/', (_req, res) => {
  res.json({
    message: 'Hello from Arena Studio!',
    status: 'online',
  });
});

app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

app.listen(config.port, () => {
  console.log(\`Server running on port \${config.port}\`);
});
`,
  "src/server.ts": `import express from 'express';

export function createServer(options: { name: string; version: string }) {
  const app = express();
  app.locals.project = options;
  return app;
}
`,
  "src/config.ts": `export const config = {
  port: Number(process.env.PORT ?? 3000),
};
`,
  "public/index.html": `<!doctype html>
<html lang="en">
  <head><title>Arena Starter</title></head>
  <body><h1>Hello from Arena Studio!</h1></body>
</html>
`,
  ".gitignore": "node_modules/\ndist/\n.env\n",
  "package.json":
    '{\n  "name": "arena-starter",\n  "version": "1.0.0",\n  "type": "module",\n  "scripts": { "start": "tsx src/index.ts" },\n  "dependencies": { "express": "^5.1.0" },\n  "devDependencies": { "tsx": "^4.19.4" }\n}\n',
  "README.md":
    "# Arena Starter\n\nПример проекта на TypeScript и Express.\n\nУстановите зависимости командой `npm install` и запустите `npm start`.\n",
  "tsconfig.json":
    '{\n  "compilerOptions": {\n    "target": "ES2022",\n    "module": "ESNext",\n    "moduleResolution": "bundler",\n    "strict": true\n  }\n}\n',
};

const ignored = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  ".next",
  ".venv",
  "vendor",
  "coverage",
]);
export const textLimit = 350_000;
export function safePath(path) {
  return (
    typeof path === "string" &&
    path.length <= 240 &&
    path
      .split("/")
      .every(
        (p) =>
          !!p &&
          p !== "." &&
          p !== ".." &&
          !ignored.has(p) &&
          !/[\\:*?"<>|\u0000-\u001f]/.test(p),
      )
  );
}
export function shareable(path) {
  return (
    safePath(path) &&
    !path
      .split("/")
      .some((p) =>
        /^\.env($|\.)|^\.npmrc$|^\.netrc$|^\.ssh$|^\.aws$|^id_(rsa|ed25519)$|credentials|secrets|\.(pem|key|p12|pfx|jks)$/i.test(
          p,
        ),
      )
  );
}
export function language(path = "") {
  return (
    {
      ts: "TypeScript",
      tsx: "TypeScript JSX",
      js: "JavaScript",
      jsx: "JavaScript JSX",
      json: "JSON",
      md: "Markdown",
      html: "HTML",
      css: "CSS",
      py: "Python",
      yml: "YAML",
      yaml: "YAML",
      txt: "Обычный текст",
    }[path.split(".").pop()] || "Обычный текст"
  );
}
export async function readText(file) {
  if (file.size > textLimit) return null;
  try {
    const value = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
    return value.includes("\0") ? null : value;
  } catch {
    return null;
  }
}
export async function readFolder(handle) {
  const files = Object.create(null);
  let visited = 0;
  async function walk(dir, prefix = "", depth = 0) {
    if (depth > 14) return;
    for await (const entry of dir.values()) {
      if (visited++ >= 1800 || Object.keys(files).length >= 400) return;
      const path = prefix + entry.name;
      if (!safePath(path)) continue;
      if (entry.kind === "directory") await walk(entry, path + "/", depth + 1);
      else {
        const text = await readText(await entry.getFile());
        if (text !== null) files[path] = text;
      }
    }
  }
  await walk(handle);
  return files;
}
export async function writeToFolder(root, path, content, expected) {
  if (!safePath(path)) throw Error("Недопустимый путь.");
  let dir = root;
  const parts = path.split("/");
  const name = parts.pop();
  for (const part of parts)
    dir = await dir.getDirectoryHandle(part, { create: true });
  let handle;
  try {
    handle = await dir.getFileHandle(name);
  } catch (error) {
    if (error.name !== "NotFoundError") throw error;
  }
  if (
    handle
      ? expected === undefined ||
        (await readText(await handle.getFile())) !== expected
      : expected !== undefined
  )
    throw Error(
      "Файл на диске изменился. Откройте папку заново перед записью.",
    );
  if (!handle) handle = await dir.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  await writable.write(content);
  await writable.close();
}
export function diffLines(before, after) {
  const a = before === undefined ? [] : before.split("\n"),
    b = after.split("\n");
  if ((a.length + 1) * (b.length + 1) > 300000)
    return a.map((line) => ["−", line]).concat(b.map((line) => ["+", line]));
  const dp = Array.from(
    { length: a.length + 1 },
    () => new Uint32Array(b.length + 1),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      dp[i][j] =
        a[i] === b[j]
          ? 1 + dp[i + 1][j + 1]
          : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const lines = [];
  let i = 0,
    j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push([" ", a[i]]);
      i++;
      j++;
    } else if (i < a.length && (j === b.length || dp[i + 1][j] >= dp[i][j + 1]))
      lines.push(["−", a[i++]]);
    else lines.push(["+", b[j++]]);
  }
  return lines;
}
