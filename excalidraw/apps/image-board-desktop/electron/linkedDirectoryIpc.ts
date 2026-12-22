import {
  BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  type IpcMainInvokeEvent,
  type WebContents,
} from "electron";
import path from "node:path";
import fs, { constants } from "node:fs/promises";
import { IPC_CHANNELS } from "../src/shared/desktopBridgeTypes";
import {
  linkedAsset,
  type LinkedDirectoryAction,
  type LinkedDirectorySnapshot,
} from "../src/shared/linkedDirectories";
import { LinkedDirectoryRuntime } from "./project/linkedDirectoryRuntime";
import { onViewDestroyed } from "./projectViewLifecycle";
import type { ProjectRoom } from "./room/projectRoom";
import { linkedPreview, collectLinkedFile } from "./project/linkedAccess";
import { EXTERNAL_IMAGE_MIME_TYPES } from "./project/externalImageFiles";
import { readPresentationCover } from "./presentationSurface";
import { previewKindForFile } from "../src/shared/projectDocumentAsset";

export async function mediaCover(target: string) {
  const kind = previewKindForFile(target);
  if (process.platform !== "darwin" || (kind !== "pdf" && kind !== "video"))
    return "";
  const img = await nativeImage.createThumbnailFromPath(target, {
    width: 480,
    height: 480,
  });
  return img.isEmpty() ? "" : img.toDataURL();
}

async function pick(sender: WebContents, file: boolean) {
  const win = BrowserWindow.fromWebContents(sender);
  const options: Electron.OpenDialogOptions = {
    title: file ? "重新关联文件" : "选择来源目录",
    properties: file ? ["openFile"] : ["openDirectory"],
  };
  const result = win
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options);
  if (!result.canceled) return result.filePaths[0];
}
async function imageBytes(file: string) {
  const handle = await fs.open(file, constants.O_NOFOLLOW | constants.O_RDONLY);
  try {
    if ((await handle.stat()).size > 100 * 1024 * 1024)
      throw new Error("图片过大，无法生成预览");
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

export function registerLinkedDirectoryIpc(deps: {
  profile: string;
  openRoom: (project: string) => Promise<ProjectRoom>;
  projectForDocument: (event: IpcMainInvokeEvent, project: string) => string;
  copyImage: (
    project: string,
    target: string,
  ) => Promise<string | { fileId: string; width?: number; height?: number }>;
  confirmLarge: (name: string, bytes: number) => Promise<boolean>;
  decode: (
    bytes: Buffer,
    mime: string,
    maxDimension?: number,
  ) => Promise<{ dataBase64?: string }>;
}) {
  const runtimes = new WeakMap<WebContents, Promise<LinkedDirectoryRuntime>>();
  async function get(event: IpcMainInvokeEvent, project: string) {
    const root = deps.projectForDocument(event, project);
    const owner = event.sender;
    const open = () => {
      const publish = (
        snapshot: LinkedDirectorySnapshot,
        updated: string[],
      ) => {
        if (owner.isDestroyed()) return;
        owner.send(IPC_CHANNELS.linkedChanges, snapshot);
        for (const id of updated) {
          if (snapshot.files.some((f) => f.id === id && f.kind === "html"))
            owner.send(IPC_CHANNELS.htmlPresentationEvent, {
              type: "changed",
              asset: linkedAsset(id),
            });
        }
      };
      const opening = LinkedDirectoryRuntime.open(
        root,
        deps.profile,
        publish,
        (error) => {
          void opening
            .then((r) => {
              if (!owner.isDestroyed())
                owner.send(
                  IPC_CHANNELS.linkedChanges,
                  r.store.snapshot(),
                  String(error),
                );
            })
            .catch(() => {});
        },
      );
      runtimes.set(owner, opening);
      onViewDestroyed(owner, () => {
        if (runtimes.get(owner) === opening) runtimes.delete(owner);
        void opening.then(
          (r) => r.close(),
          () => {},
        );
      });
      void opening.catch(() => {
        if (runtimes.get(owner) === opening) runtimes.delete(owner);
      });
      return opening;
    };
    let runtime = runtimes.get(owner) ?? open();
    let current = await runtime;
    if (current.isClosed && !owner.isDestroyed()) {
      if (runtimes.get(owner) === runtime) runtimes.delete(owner);
      runtime = open();
      current = await runtime;
    }
    if (owner.isDestroyed() || current.store.project !== root)
      throw new Error("项目已切换");
    return current;
  }
  ipcMain.handle(
    IPC_CHANNELS.linkedDirectories,
    async (
      event,
      project: string,
      action: LinkedDirectoryAction,
      dropped?: string,
    ) => {
      const runtime = await get(event, project);
      if (action.type === "link" || action.type === "load")
        runtime.bindRoom(await deps.openRoom(runtime.store.project));
      const pathToUse =
        action.type === "link" ||
        action.type === "relocate" ||
        action.type === "replace"
          ? (action.type !== "replace" && dropped) ||
            (await pick(event.sender, action.type === "replace"))
          : undefined;
      return runtime.run(async (store) => {
        let chosenId: string | undefined;
        switch (action.type) {
          case "load":
            break;
          case "link":
            if (pathToUse) chosenId = await store.link(pathToUse);
            break;
          case "replace": {
            if (!pathToUse) break;
            const previous = store
              .snapshot()
              .files.find((f) => f.id === action.id);
            if (!previous?.pinned) throw new Error("请选择画布上的引用");
            chosenId = await store.linkFile(pathToUse);
            break;
          }
          case "relocate":
            if (pathToUse) await store.relocate(action.rootId, pathToUse);
            break;
          case "configure":
            await store.configure(action.rootId, action.options);
            break;
          case "unlink":
            await store.unlink(action.rootId);
            break;
          case "rescan":
            await store.scan({ force: true, rootId: action.rootId });
            break;
          case "pin":
            await store.pin(action.ids);
            break;
          default:
            throw new Error("未知目录操作");
        }
        return { ...store.snapshot(), chosenId };
      });
    },
  );
  const renders = new Map<string, Promise<string>>();
  ipcMain.handle(
    IPC_CHANNELS.linkedPreview,
    async (event, project, id: string, original?: boolean) => {
      const { store } = await get(event, project);
      const { file } = store.get(id);
      const key = [event.sender.id, id, file.revision, original ? 1 : 0].join(
        "/",
      );
      const prior = renders.get(key);
      if (prior) return prior;
      const load = async () => {
        if (original) {
          if (file.kind !== "image") throw new Error("请选择图片");
          const target = await store.resolve(id);
          const mime =
            EXTERNAL_IMAGE_MIME_TYPES[path.extname(target).toLowerCase()];
          const bytes = await imageBytes(target);
          await deps.decode(bytes, mime);
          return "data:" + mime + ";base64," + bytes.toString("base64");
        }
        return linkedPreview(store, id, async (target, kind) => {
          if (kind === "html")
            return readPresentationCover(
              store.project,
              linkedAsset(id),
              deps.profile,
            );
          if (kind === "image") {
            const mime =
              EXTERNAL_IMAGE_MIME_TYPES[path.extname(target).toLowerCase()];
            const decoded = await deps.decode(
              await imageBytes(target),
              mime,
              file.pinned ? 1024 : 320,
            );
            return decoded.dataBase64
              ? "data:image/png;base64," + decoded.dataBase64
              : "";
          }
          return mediaCover(target);
        });
      };
      const result = load();
      renders.set(key, result);
      try {
        return await result;
      } finally {
        renders.delete(key);
      }
    },
  );
  ipcMain.handle(
    IPC_CHANNELS.collectLinkedFile,
    async (event, project, id: string) => {
      const runtime = await get(event, project);
      return runtime.run((store) =>
        collectLinkedFile(store, id, {
          confirmLarge: deps.confirmLarge,
          copyImage: (target) => deps.copyImage(store.project, target),
        }),
      );
    },
  );
}
