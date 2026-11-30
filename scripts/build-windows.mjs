import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  chmodSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { build } from "esbuild";
import { inject } from "postject";

const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const NODE_VERSION = "22.22.3";
const sentinel = "NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2";
const output = resolve("artifacts/Arena-Studio-Windows-x64.exe");
const work = mkdtempSync(join(tmpdir(), "arena-desktop-"));
try {
  const entry = join(work, "desktop.cjs");
  const blob = join(work, "desktop.blob");
  const config = join(work, "sea.json");
  await build({
    entryPoints: ["scripts/desktop.mjs"],
    bundle: true,
    platform: "node",
    target: "node22",
    format: "cjs",
    outfile: entry,
  });
  const assets = Object.fromEntries(
    readdirSync("dist", { recursive: true, withFileTypes: true })
      .filter((file) => file.isFile())
      .map((file) => {
        const path = join(file.parentPath, file.name);
        return ["/" + path.slice(5).replaceAll("\\", "/"), resolve(path)];
      }),
  );
  writeFileSync(
    config,
    JSON.stringify({
      main: entry,
      output: blob,
      disableExperimentalSEAWarning: true,
      useCodeCache: false,
      useSnapshot: false,
      assets,
    }),
  );
  // Node 22 SEA blobs are architecture and OS independent without code cache/snapshots.
  if (process.versions.node !== NODE_VERSION)
    throw Error(
      `Build with Node.js ${NODE_VERSION} to match the Windows runtime.`,
    );
  execFileSync(process.execPath, ["--experimental-sea-config", config], {
    stdio: "inherit",
  });
  // The stock runtime is obtained from npm instead of relying on a platform packager.
  const archive = execFileSync(
    npm,
    ["pack", `node-win-x64@${NODE_VERSION}`, "--silent"],
    { cwd: work, encoding: "utf8", shell: process.platform === "win32" },
  ).trim();
  execFileSync("tar", ["-xf", archive, "package/bin/node.exe"], {
    cwd: work,
    stdio: "inherit",
  });
  const exe = readFileSync(join(work, "package/bin/node.exe"));
  const pe = exe.readUInt32LE(0x3c);
  if (
    exe.readUInt32LE(pe) !== 0x4550 ||
    exe.readUInt16LE(pe + 4) !== 0x8664 ||
    exe.readUInt16LE(pe + 24) !== 0x20b
  )
    throw Error("Expected a Windows x64 PE executable.");
  // Invalidate the stock Authenticode signature before changing the executable.
  const certificate = pe + 24 + 112 + 4 * 8;
  const offset = exe.readUInt32LE(certificate),
    size = exe.readUInt32LE(certificate + 4);
  exe.fill(0, certificate, certificate + 8);
  const binary =
    offset && offset + size === exe.length ? exe.subarray(0, offset) : exe;
  mkdirSync(resolve("artifacts"), { recursive: true });
  writeFileSync(output, binary);
  await inject(output, "NODE_SEA_BLOB", readFileSync(blob), {
    sentinelFuse: sentinel,
  });
  if (process.argv.includes("--smoke-native")) {
    let native = output;
    if (process.platform !== "win32" || process.arch !== "x64") {
      native = join(
        work,
        "ArenaStudio" + (process.platform === "win32" ? ".exe" : ""),
      );
      copyFileSync(process.execPath, native);
      chmodSync(native, 0o755);
      await inject(native, "NODE_SEA_BLOB", readFileSync(blob), {
        sentinelFuse: sentinel,
        machoSegmentName: "NODE_SEA",
      });
    }
    execFileSync(process.execPath, ["scripts/smoke-desktop.mjs", native], {
      stdio: "inherit",
    });
  }
  console.log(output);
} catch (error) {
  rmSync(output, { force: true });
  throw error;
} finally {
  rmSync(work, { recursive: true, force: true });
}
