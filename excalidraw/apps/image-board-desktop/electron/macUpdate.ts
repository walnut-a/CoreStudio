import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, rm, rmdir, stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { promisify } from "node:util";
import { download, type Release } from "./appUpdate";

const run = promisify(execFile);
const developerID =
  '=anchor apple generic and certificate leaf[subject.OU] = "CUP682RD2S" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists';

// Keep DMG as the sole public artifact. Squirrel.Mac consumes a local ZIP.
export async function stageMacUpdate(
  release: Release,
  dir: string,
  progress: (p: number) => void,
) {
  const dmg = await download(release, dir, progress);
  const mount = path.join(dir, "volume");
  const zip = path.join(dir, "CoreStudio.zip");
  const bundle = path.join(mount, "CoreStudio.app");
  await run("/usr/bin/codesign", [
    "--verify",
    "--strict",
    "-R",
    developerID,
    dmg,
  ]);
  await run("/usr/sbin/spctl", [
    "-a",
    "-t",
    "open",
    "--context",
    "context:primary-signature",
    dmg,
  ]);
  await mkdir(mount);
  await run("/usr/bin/hdiutil", [
    "attach",
    "-readonly",
    "-nobrowse",
    "-noautoopen",
    "-mountpoint",
    mount,
    dmg,
  ]);
  try {
    await run("/usr/bin/codesign", [
      "--verify",
      "--deep",
      "--strict",
      "-R",
      developerID + ' and identifier "com.corestudio.desktop"',
      bundle,
    ]);
    await run("/usr/sbin/spctl", ["-a", "-t", "exec", bundle]);
    const { stdout } = await run("/usr/bin/plutil", [
      "-extract",
      "CFBundleShortVersionString",
      "raw",
      "-o",
      "-",
      path.join(bundle, "Contents/Info.plist"),
    ]);
    if (stdout.trim() !== release.version)
      throw new Error("Unexpected app version");
    await run("/usr/bin/ditto", [
      "-c",
      "-k",
      "--sequesterRsrc",
      "--keepParent",
      bundle,
      zip,
    ]);
  } finally {
    await run("/usr/bin/hdiutil", ["detach", mount]);
    await rmdir(mount);
    await rm(dmg);
  }
  return zip;
}

// Ephemeral loopback feed: never expose a project path or accept a URL from a renderer.
export async function withLocalFeed(
  zip: string,
  version: string,
  consume: (url: string) => Promise<void>,
) {
  const key = "/" + randomUUID();
  const { size } = await stat(zip);
  let base: string;
  const server = createServer((req, res) => {
    if (req.method === "GET" && req.url === key) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({ url: base + key + ".zip", name: version, version }),
      );
    } else if (req.method === "GET" && req.url === key + ".zip") {
      res.writeHead(200, {
        "Content-Type": "application/zip",
        "Content-Length": size,
      });
      const stream = createReadStream(zip);
      res.on("close", () => stream.destroy());
      stream.on("error", () => res.destroy()).pipe(res);
    } else res.writeHead(404).end();
  });
  await new Promise<void>((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  try {
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing feed address");
    base = "http://127.0.0.1:" + address.port;
    await consume(base + key);
  } finally {
    server.close();
    server.closeAllConnections();
  }
}
