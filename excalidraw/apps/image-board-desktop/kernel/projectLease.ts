import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs/promises";
import net from "node:net";
import { kernelError } from "./types";

const hash = (value: string, length: number) =>
  createHash("sha256").update(value).digest("hex").slice(0, length);

// Keep the v1 endpoint so an older desktop and a standalone MCP cannot both own a project.
export async function acquireProjectLease(canonical: string): Promise<() => void> {
  const name = `corestudio-${process.getuid?.() ?? 0}-${hash("corestudio-project", 8)}-${hash(canonical, 32)}`;
  const endpoint = process.platform === "win32" ? `\\\\.\\pipe\\${name}` : `/tmp/${name}.sock`;
  const owner = { appName: "CoreStudio", pid: process.pid, processNonce: randomUUID() };
  const server = net.createServer((socket) => {
    socket.on("error", () => {});
    socket.end(JSON.stringify({ version: 1, owner }));
  });
  for (let attempt = 0; ; attempt++) {
    try {
      server.listen(endpoint);
      await once(server, "listening");
      server.unref();
      return () => server.close();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EADDRINUSE") throw err;
      if (attempt || process.platform === "win32" || !(await removeAbandonedSocket(endpoint))) {
        throw kernelError("CONFLICT", "此项目已在另一个 CoreStudio 中打开。", { reason: "PROJECT_IN_USE" });
      }
    }
  }
}

async function removeAbandonedSocket(endpoint: string) {
  const before = await fs.lstat(endpoint).catch(() => null);
  if (!before) return true;
  if (!before.isSocket()) return false;
  const probe = net.createConnection(endpoint);
  probe.setTimeout(750, () => probe.destroy(new Error("timeout")));
  try {
    await once(probe, "connect");
    return false;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ECONNREFUSED") return false;
    const current = await fs.lstat(endpoint).catch(() => null);
    if (before.ino !== current?.ino || !current.isSocket()) return false;
    await fs.unlink(endpoint);
    return true;
  } finally {
    probe.destroy();
  }
}
