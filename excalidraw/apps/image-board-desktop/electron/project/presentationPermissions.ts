import { createHash } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { isPresentationAsset } from "../../src/shared/htmlPresentation";
import type {
  PresentationAccess,
  PresentationChange,
} from "../../src/shared/htmlPresentation";
import { writeJsonAtomic } from "./atomicProjectFile";
import { withProjectWritebackLock } from "./projectImageWriteback";
import {
  projectAssetsDirectory,
  resolvePresentationAsset,
} from "./htmlPresentations";

const mimeTypes: Record<string, string> = {
  js: "text/javascript",
  mjs: "text/javascript",
  css: "text/css",
  json: "application/json",
  gltf: "model/gltf+json",
  glb: "model/gltf-binary",
  svg: "image/svg+xml",
  wasm: "application/wasm",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  mp4: "video/mp4",
  webm: "video/webm",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  csv: "text/csv",
  txt: "text/plain",
  xml: "application/xml",
};
const binaryExtensions = new Set(
  "bin stl obj mtl fbx ply dae hdr exr ktx ktx2 drc basis dat".split(" "),
);
function resourceMime(file: string) {
  const ext = path.extname(file).slice(1).toLowerCase();
  return Object.hasOwn(mimeTypes, ext)
    ? mimeTypes[ext]
    : binaryExtensions.has(ext)
    ? "application/octet-stream"
    : undefined;
}

async function hasBundle(folder: string) {
  try {
    const stat = await fs.lstat(folder);
    if (!stat.isDirectory()) throw new Error("无效的 HTML 配套目录");
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function snapshotFolder(source: string, destination: string) {
  const root = await fs.realpath(source);
  if (destination === root || destination.startsWith(root + path.sep)) {
    throw new Error("请选择只包含演示及其配套文件的目录");
  }
  let resources = 0;
  const staging = await fs.mkdtemp(
    path.join(path.dirname(destination), ".html-import-"),
  );
  try {
    await fs.cp(root, staging, {
      recursive: true,
      filter: async (src) => {
        if (src !== root && path.basename(src).startsWith(".")) return false;
        const stat = await fs.lstat(src);
        if (stat.isDirectory()) return true;
        if (!stat.isFile() || !resourceMime(src)) return false;
        resources++;
        return true;
      },
    });
    if (!resources) throw new Error("所选文件夹中没有可导入的配套资源");
    await fs.rename(staging, destination);
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

export const presentationKey = (project: string, asset: string) =>
  createHash("sha256")
    .update(project)
    .update("\0")
    .update(asset)
    .digest("hex")
    .slice(0, 32);

// Trust belongs to this installation. A project can carry resource files but
// cannot grant those files (or a remote script) permission to run.
export async function presentationAccess(
  profile: string,
  project: string,
  asset: string,
  change?: PresentationChange,
  source?: string,
): Promise<PresentationAccess> {
  const entry = await resolvePresentationAsset(project, asset);
  const stat = await fs.stat(entry, { bigint: true });
  // Replacing or editing an existing entry invalidates its previous consent.
  const revision = [stat.dev, stat.ino, stat.size, stat.ctimeNs].join("-");
  const file = path.join(
    profile,
    "html-permissions",
    presentationKey(project, asset) + ".json",
  );
  const bundle = path.join(
    await projectAssetsDirectory(project),
    "." + asset + ".files",
  );
  const read = async () => {
    let local = false,
      network = false,
      wasm = false;
    try {
      const saved = JSON.parse(await fs.readFile(file, "utf8"));
      wasm = saved.revision === revision && saved.wasm === true;
      local = saved.revision === revision && saved.local === true;
      network = saved.revision === revision && saved.network === true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const bundled = await hasBundle(bundle);
    return { local: local && bundled, network, wasm, bundled };
  };
  if (!change) return read();
  if (
    !["local", "network", "wasm"].includes(change.permission) ||
    typeof change.enabled !== "boolean"
  )
    throw new Error("无效的 HTML 授权");
  return withProjectWritebackLock(project, async () => {
    const access = await read();
    if (change.permission === "local" && change.enabled && !access.bundled) {
      if (!source || !path.isAbsolute(source))
        throw new Error("请选择 HTML 配套文件夹");
      await snapshotFolder(source, bundle);
      access.bundled = true;
    }
    access[change.permission] = change.enabled;
    await writeJsonAtomic(file, {
      revision,
      local: access.local,
      network: access.network,
      wasm: access.wasm,
    });
    return access;
  });
}

export async function readPresentationResource(
  project: string,
  asset: string,
  pathname: string,
) {
  if (!isPresentationAsset(asset)) throw new Error("无效的 HTML 素材");
  const parts = decodeURIComponent(pathname).slice(1).split("/");
  const mime = resourceMime(parts.at(-1) ?? "");
  if (!mime || parts.some((p) => !p || p.startsWith(".") || /[\\\0]/.test(p)))
    throw new Error("无效的配套文件路径");
  const target = path.join(
    await projectAssetsDirectory(project),
    "." + asset + ".files",
    ...parts,
  );
  if (
    (await fs.realpath(target)) !== target ||
    !(await fs.lstat(target)).isFile()
  ) {
    throw new Error("无效的 HTML 配套文件");
  }
  const handle = await fs.open(
    target,
    constants.O_RDONLY | constants.O_NOFOLLOW,
  );
  return new Response(
    Readable.toWeb(handle.createReadStream()) as ReadableStream<
      Uint8Array<ArrayBuffer>
    >,
    {
      headers: {
        "Content-Type": mime,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
}
