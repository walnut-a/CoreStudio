import { instance } from "./workspaceLibrary";
import { z } from "zod";
import type { CoreStudioKernel } from "./kernel";
import type { ProjectRoom } from "./roomHub";
import { BoardRoom, coverScene } from "./workspace";
import { kernelError } from "./types";

const id = z.string().uuid();
const args = z.object({
  page: z.number().int().min(0).max(1000000).optional(),
  favorite: z.boolean().optional(),
  action: z.string(),
  attempt: z.string().optional(),
  path: z.string().min(1).optional(),
  workspaceId: id.optional(),
  projectId: z.string().min(1).optional(),
  boardId: id.optional(),
  name: z.string().optional(),
  target: id.optional(),
  parentId: id.nullable().optional(),
  position: z.number().int().nonnegative().optional(),
  assetId: z.string().min(1).optional(),
  value: z.boolean().optional(),
  paths: z.array(z.string().min(1)).optional(),
  token: z.string().optional(),
  ids: z.array(z.string()).optional(),
  query: z.string().optional(),
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
});
function required<T>(value: T | undefined): T {
  if (value === undefined) throw kernelError("BAD_REQUEST", "缺少项目操作参数。");
  return value;
}

export async function workspaceRequest(
  kernel: CoreStudioKernel,
  raw: unknown,
  snapshot: (room: ProjectRoom, desktop: boolean) => unknown,
) {
  const parsed = args.safeParse(raw);
  if (!parsed.success) throw kernelError("BAD_REQUEST", "项目参数无效。");
  const p = parsed.data;
  const manager = kernel.workspaces;
  if (p.action === "cover") {
    const room = kernel.room(required(p.projectId));
    if (!room || room.closed) throw kernelError("NOT_FOUND", "项目未打开。");
    return room instanceof BoardRoom
      ? manager.get(room.workspaceId).coverBoard(p.token)
      : coverScene(room, p.token);
  }
  if (p.action === "spaces") return manager.desktopList();
  if (p.action === "resume") return snapshot(await manager.resume(required(p.workspaceId), p.attempt), true);
  if (p.action === "forget") {
    await manager.forget(required(p.workspaceId));
    return { ok: true };
  }
  if (p.action === "previewNew") return kernel.migration.previewNew(required(p.path), required(p.paths));
  if (p.action === "open")
    return snapshot(await manager.openLastBoard(required(p.path), p.attempt, p.boardId), true);
  if (p.action === "create" || p.action === "importNew") {
    const ws =
      p.action === "create"
        ? await manager.create(required(p.path), p.name)
        : await kernel.migration.create(manager, required(p.path), required(p.paths), required(p.token));
    const room = await ws.openBoard(ws.defaultBoardId);
    room.reserve(p.attempt, true);
    return snapshot(room, true);
  }
  const ws = manager.get(required(p.workspaceId));
  await ws.assertCurrent();
  switch (p.action) {
    case "gallery":
      return ws.gallery();
    case "list":
      return { items: ws.list(), name: ws.name, path: ws.root };
    case "board":
      return snapshot(await ws.openBoard(required(p.boardId), p.attempt), true);
    case "new": {
      const room = await ws.createBoard(required(p.name), p.parentId);
      room.reserve(p.attempt, true);
      return snapshot(room, true);
    }
    case "folder":
      return ws.createFolder(required(p.name), p.parentId);
    case "rename":
      await ws.rename(required(p.target), required(p.name));
      break;
    case "move":
      await ws.move(required(p.target), p.parentId ?? null, p.position);
      break;
    case "preview":
      return kernel.migration.preview(ws, required(p.paths));
    case "import":
      return kernel.migration.commit(ws, required(p.paths), required(p.token));
    case "assets":
      return ws.library.page(p.page ?? 0, !!p.value, !!p.favorite, p.query ?? "");
    case "uses": {
      const names = new Map(ws.list().map((i) => [i.id, i.name]));
      return (await ws.uses(required(p.assetId))).map((hit) => ({ ...hit, name: names.get(hit.boardId) }));
    }
    case "favorite":
      ws.library.flag(required(p.assetId), "favorite", required(p.value));
      break;
    case "trash":
      await ws.trash(required(p.assetId));
      break;
    case "restore":
      await ws.restore(required(p.assetId));
      break;
    case "prepare": {
      const room = await ws.openBoard(required(p.boardId));
      const asset = ws.library.get(required(p.assetId));
      if (asset.record) await room.mergeImageRecords({ [asset.id]: asset.record });
      return { element: instance(asset), record: asset.record };
    }
    case "asset":
      return ws.library.get(required(p.assetId));
    case "place":
      return ws.place(required(p.boardId), required(p.assetId), p.x, p.y);
    case "transfer":
      return ws.transfer(required(p.boardId), required(p.target), required(p.ids), !!p.value);
    case "search":
      return ws.search(required(p.query));
    default:
      throw kernelError("BAD_REQUEST", "未知项目操作。");
  }
  return { ok: true };
}
