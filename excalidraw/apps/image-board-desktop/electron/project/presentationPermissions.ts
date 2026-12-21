import { createHash } from "node:crypto";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { sourceIdFromAsset } from "../../src/shared/linkedDirectories";
import { getLinkedStore } from "./linkedDirectories";
import { checkedSource } from "./linkedDirectoryScan";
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
  resolvePlaybackEntry,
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
export function resourceMime(file: string) {
  const ext = path.extname(file).slice(1).toLowerCase();
  return Object.hasOwn(mimeTypes, ext)
    ? mimeTypes[ext]
    : binaryExtensions.has(ext)
    ? "application/octet-stream"
    : undefined;
}

type BundleManifest = Record<string, string>;
async function bundleManifest(root: string, external = false) {
  const result: BundleManifest = Object.create(null);
  let resources = 0;
  async function visit(dir: string, depth: number) {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (
        external &&
        depth > 0 &&
        ["EACCES", "EPERM", "ENOENT", "ELOOP"].includes(
          (error as NodeJS.ErrnoException).code ?? "",
        )
      )
        return;
      throw error;
    }
    for (const entry of entries) {
      if (
        entry.name.startsWith(".") ||
        (external && ["node_modules", "__MACOSX"].includes(entry.name))
      )
        continue;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth + 1 > 16)
          throw new Error("文件夹层级过深，请选择更具体的演示目录");
        await visit(file, depth + 1);
      } else if (entry.isFile() && resourceMime(entry.name)) {
        let st;
        try {
          st = await fs.lstat(file, { bigint: true });
        } catch (error) {
          if (
            external &&
            ["EACCES", "EPERM", "ENOENT", "ELOOP"].includes(
              (error as NodeJS.ErrnoException).code ?? "",
            )
          )
            continue;
          throw error;
        }
        if (!st.isFile()) continue;
        resources++;
        if (resources > 2000)
          throw new Error("文件夹内资源文件过多，请选择更具体的演示目录");
        result[path.relative(root, file).replaceAll(path.sep, "/")] = [
          st.dev,
          st.ino,
          st.size,
          st.ctimeNs,
        ].join("-");
      }
    }
  }
  await visit(root, 0);
  return result;
}
async function bundleUnchanged(
  root: string,
  saved: BundleManifest,
  requestPath?: string,
  external = false,
) {
  if (requestPath) {
    let relative: string;
    try {
      relative = decodeURIComponent(requestPath).slice(1);
    } catch {
      return false;
    }
    if (
      relative
        .split("/")
        .some((p) => !p || p.startsWith(".") || p.includes("\\"))
    )
      return false;
    const st = await fs
      .lstat(path.join(root, ...relative.split("/")), { bigint: true })
      .catch(() => null);
    // Missing files are reported separately by the resource loader.
    return (
      !st ||
      (st.isFile() &&
        saved[relative] === [st.dev, st.ino, st.size, st.ctimeNs].join("-"))
    );
  }
  let actual: BundleManifest;
  try {
    actual = await bundleManifest(root, external);
  } catch {
    return false;
  }
  return (
    Object.keys(actual).length === Object.keys(saved).length &&
    Object.entries(actual).every(
      ([name, signature]) => saved[name] === signature,
    )
  );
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

async function snapshotFolder(
  source: string,
  destination: string,
  entrySubdirectory?: string,
) {
  const root = await fs.realpath(source);
  if (destination === root || destination.startsWith(root + path.sep)) {
    throw new Error("请选择只包含演示及其配套文件的目录");
  }
  let resources = 0;
  let totalBytes = 0;
  const skipDirs = new Set(["node_modules", "__MACOSX"]);
  const staging = await fs.mkdtemp(
    path.join(path.dirname(destination), ".html-import-"),
  );
  try {
    await fs.cp(root, staging, {
      recursive: true,
      filter: async (src) => {
        if (src !== root) {
          const base = path.basename(src);
          if (base.startsWith(".")) return false;
          const depth = path.relative(root, src).split(path.sep).length;
          if (depth > 16)
            throw new Error("文件夹层级过深，请选择更具体的演示目录");
          const stat = await fs.lstat(src);
          if (stat.isDirectory()) return !skipDirs.has(base);
          if (!stat.isFile() || !resourceMime(src)) return false;
          resources++;
          if (resources > 2000)
            throw new Error("文件夹内资源文件过多，请选择更具体的演示目录");
          totalBytes += stat.size;
          if (totalBytes > 256 * 1024 * 1024)
            throw new Error("文件夹内资源总大小超过 256 MB 限制");
          return true;
        }
        return true;
      },
    });
    if (entrySubdirectory)
      await fs.writeFile(
        path.join(staging, ".entry-directory"),
        entrySubdirectory,
      );
    if (!resources && entrySubdirectory === undefined)
      throw new Error("所选文件夹中没有可导入的配套资源");
    if (await hasBundle(destination)) {
      const previous = staging + ".previous";
      await fs.rename(destination, previous);
      try {
        await fs.rename(staging, destination);
      } catch (error) {
        await fs.rename(previous, destination);
        throw error;
      }
      await fs.rm(previous, { recursive: true, force: true });
    } else {
      await fs.rename(staging, destination);
    }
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

const permissionFile = (profile: string, project: string, asset: string) =>
  path.join(
    profile,
    "html-permissions",
    presentationKey(project, asset) + ".json",
  );

export async function presentationRevision(entry: string) {
  const stat = await fs.lstat(entry, { bigint: true });
  if (!stat.isFile()) throw new Error("无效的 HTML 文件");
  return [stat.dev, stat.ino, stat.size, stat.ctimeNs].join("-");
}

// Called under the project write lock. Never re-authorize a stale grant or
// rebuild its bundle manifest from potentially modified resources.
export async function restorePresentationPermissions(
  profile: string,
  project: string,
  asset: string,
  previousRevision: string,
  previous: Buffer,
) {
  const file = permissionFile(profile, project, asset);
  let saved;
  try {
    saved = JSON.parse(await fs.readFile(file, "utf8"));
  } catch (error) {
    if (
      (error as NodeJS.ErrnoException).code === "ENOENT" ||
      error instanceof SyntaxError
    )
      return;
    throw error;
  }
  if (saved?.revision !== previousRevision) return;
  const entry = await resolvePresentationAsset(project, asset);
  const revision = await presentationRevision(entry);
  if (
    !(await fs.readFile(entry)).equals(previous) ||
    (await presentationRevision(entry)) !== revision
  )
    return;
  await writeJsonAtomic(file, { ...saved, revision });
}

// Trust belongs to this installation. A project can carry resource files but
// cannot grant those files (or a remote script) permission to run.
export async function presentationAccess(
  profile: string,
  project: string,
  asset: string,
  change?: PresentationChange,
  source?: string,
  requestPath?: string | null,
  entrySubdirectory?: string,
): Promise<PresentationAccess> {
  const entry = await resolvePlaybackEntry(project, asset);
  const revision = await presentationRevision(entry);
  const file = permissionFile(profile, project, asset);
  const linked = sourceIdFromAsset(asset);
  let bundle = linked
    ? ""
    : path.join(await projectAssetsDirectory(project), "." + asset + ".files");
  let manifest: BundleManifest | undefined;
  const read = async () => {
    let imageIds: string[] = [];
    let local = false,
      network = false,
      wasm = false;
    try {
      const saved = JSON.parse(await fs.readFile(file, "utf8"));
      if (saved.revision === revision && Array.isArray(saved.imageIds))
        imageIds = saved.imageIds.filter((v: unknown) => typeof v === "string");
      if (
        linked &&
        saved.revision === revision &&
        typeof saved.sourceFolder === "string"
      ) {
        bundle = saved.sourceFolder;
      }
      manifest = saved.bundleManifest;
      wasm = saved.revision === revision && saved.wasm === true;
      local = saved.revision === revision && saved.local === true;
      network = saved.revision === revision && saved.network === true;
    } catch (error) {
      if (
        (error as NodeJS.ErrnoException).code !== "ENOENT" &&
        !(error instanceof SyntaxError)
      )
        throw error;
    }
    let bundled = false;
    if (bundle) {
      try {
        bundled = await hasBundle(bundle);
      } catch (error) {
        if (!linked) throw error;
        bundled = false;
        local = false;
      }
    }
    if (
      linked &&
      (!manifest ||
        !bundle ||
        !validExternalFolder(project, linked, entry, bundle))
    )
      local = false;
    if (local && bundled && manifest && requestPath !== null)
      local = await bundleUnchanged(bundle, manifest, requestPath, !!linked);
    return {
      local: local && bundled,
      network,
      wasm,
      bundled: linked ? false : bundled,
      imageIds,
    };
  };
  if (!change) {
    const current = await read();
    if (!current.local || manifest) return current;
    // Adopt the already-authorized 1.1.72 copy once to detect subsequent edits.
    return withProjectWritebackLock(project, async () => {
      const fresh = await read();
      if (fresh.local && !manifest)
        await writeJsonAtomic(file, {
          ...fresh,
          revision,
          bundleManifest: await bundleManifest(bundle),
        });
      return fresh;
    });
  }
  if (
    change.permission === "images"
      ? !Array.isArray(change.imageIds) ||
        change.imageIds.some(
          (id) =>
            typeof id !== "string" ||
            !id ||
            id.includes("/") ||
            id.length > 256,
        )
      : !["local", "network", "wasm"].includes(change.permission) ||
        typeof change.enabled !== "boolean"
  )
    throw new Error("无效的 HTML 授权");
  if (change.permission === "images") {
    const { readProjectImageRecords } = await import("../projectFs");
    const records = await readProjectImageRecords(project);
    if (change.imageIds.some((id) => !Object.hasOwn(records, id)))
      throw new Error("请选择当前项目中的图片");
  }
  return withProjectWritebackLock(project, async () => {
    const access = await read();
    if (
      change.permission === "local" &&
      change.enabled &&
      (source || !access.bundled)
    ) {
      if (!source || !path.isAbsolute(source))
        throw new Error("请选择 HTML 配套文件夹");
      if (linked) {
        bundle = await fs.realpath(source);
        if (!validExternalFolder(project, linked, entry, bundle))
          throw new Error("请选择关联目录内包含这份演示的配套文件夹");
        manifest = await bundleManifest(bundle, true);
      } else {
        await snapshotFolder(source, bundle, entrySubdirectory);
        access.bundled = true;
      }
    }
    if (change.permission === "local" && change.enabled && access.bundled)
      manifest = await bundleManifest(bundle);
    if (change.permission === "images") {
      access.imageIds = [...new Set(change.imageIds)];
    } else access[change.permission] = change.enabled;
    await writeJsonAtomic(file, {
      revision,
      bundleManifest: manifest,
      sourceFolder: linked ? bundle : undefined,
      imageIds: access.imageIds,
      local: access.local,
      network: access.network,
      wasm: access.wasm,
    });
    return access;
  });
}

function validExternalFolder(
  project: string,
  id: string,
  entry: string,
  folder: string,
) {
  const root = getLinkedStore(project).get(id).dir;
  return (
    (root === folder || folder.startsWith(root + path.sep)) &&
    entry.startsWith(folder + path.sep)
  );
}
export async function externalGrant(
  profile: string,
  project: string,
  asset: string,
) {
  const id = sourceIdFromAsset(asset);
  if (!id) throw new Error("无效的外部演示");
  const { sourceFolder, revision, local, bundleManifest } = JSON.parse(
    await fs.readFile(permissionFile(profile, project, asset), "utf8"),
  );
  const entry = await resolvePlaybackEntry(project, asset);
  if (
    !local ||
    !sourceFolder ||
    !bundleManifest ||
    !validExternalFolder(project, id, entry, sourceFolder) ||
    revision !== (await presentationRevision(entry))
  )
    throw new Error("配套文件未授权");
  return {
    entry,
    folder: sourceFolder as string,
    manifest: bundleManifest as BundleManifest,
  };
}
export async function linkedEntryPrefix(
  profile: string,
  project: string,
  asset: string,
) {
  const grant = await externalGrant(profile, project, asset).catch(() => null);
  if (!grant) return "";
  const relative = path.relative(grant.folder, path.dirname(grant.entry));
  return relative
    ? relative.split(path.sep).map(encodeURIComponent).join("/") + "/"
    : "";
}
export async function readPresentationResource(
  project: string,
  asset: string,
  pathname: string,
  profile?: string,
) {
  const linked = sourceIdFromAsset(asset);
  if (!isPresentationAsset(asset) && !linked)
    throw new Error("无效的 HTML 素材");
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new Error("无效的配套文件路径");
  }
  const parts = decoded.slice(1).split("/");
  const mime = resourceMime(parts.at(-1) ?? "");
  if (!mime || parts.some((p) => !p || p.startsWith(".") || /[\\\0]/.test(p)))
    throw new Error("无效的配套文件路径");
  let target: string;
  if (linked) {
    if (!profile) throw new Error("配套文件未授权");
    const { folder, manifest } = await externalGrant(profile, project, asset);
    const relative = parts.join("/");
    target = await checkedSource(folder, relative);
    if (
      !Object.hasOwn(manifest, relative) ||
      (await presentationRevision(target)) !== manifest[relative]
    )
      throw new Error("配套文件已变化，请重新授权");
    getLinkedStore(project).trackResource(linked, target, manifest[relative]);
  } else {
    target = path.join(
      await projectAssetsDirectory(project),
      "." + asset + ".files",
      ...parts,
    );
  }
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

export async function presentationContentSignature(
  project: string,
  asset: string,
) {
  const entry = await resolvePlaybackEntry(project, asset);
  if (sourceIdFromAsset(asset)) return presentationRevision(entry);
  const st = await fs.stat(entry, { bigint: true });
  const folder = path.join(path.dirname(entry), "." + asset + ".files");
  const files = (await hasBundle(folder)) ? await bundleManifest(folder) : {};
  return createHash("sha256")
    .update(String(st.ctimeNs))
    .update(
      JSON.stringify(
        Object.entries(files).sort(([a], [b]) => a.localeCompare(b)),
      ),
    )
    .digest("hex");
}
