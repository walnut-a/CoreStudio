import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import { expect, it, vi } from "vitest";
import type {
  DesktopProjectBundle,
  ProjectAssetPayload,
} from "../shared/desktopBridgeTypes";
import {
  buildEmptyImageRenditionTrackingSets,
  createVisibleImageRenditionLoadRendererActions,
} from "./imageRenditionLoadPlan";

const fixture = () => {
  const elements = ["a", "b", "c", "d", "e"].map((id) => ({
    id,
    type: "image",
    fileId: id,
    isDeleted: false,
    x: 0,
    y: 0,
    width: 800,
    height: 600,
  })) as ExcalidrawElement[];
  const scene = {
    elements,
    appState: {
      width: 1000,
      height: 800,
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 },
    } as AppState,
    files: {},
  };
  const project = {
    projectPath: "/fixture",
    imageRecords: Object.fromEntries(
      elements.map((e: any) => [
        e.fileId,
        {
          fileId: e.fileId,
          assetPath: `${e.fileId}.png`,
          width: 1600,
          height: 1200,
        },
      ]),
    ),
  } as DesktopProjectBundle;
  const sets = buildEmptyImageRenditionTrackingSets();
  const asset = (fileId: string, rendition = "original") =>
    ({
      fileId,
      rendition,
      width: 1600,
      height: 1200,
      mimeType: "image/png",
      dataBase64: "test",
    } as ProjectAssetPayload);
  const readAssets = vi.fn(
    async ({ fileIds, rendition }: { fileIds: string[]; rendition: string }) =>
      fileIds.map((id) => asset(id, rendition)),
  );
  const prepareAssets = vi.fn(
    async (assets: readonly ProjectAssetPayload[]) => assets,
  );
  const applyAssetsToScene = vi.fn(
    (
      _project: DesktopProjectBundle,
      _assets: readonly ProjectAssetPayload[],
    ) => true,
  );
  const reader = { getAppState: () => scene.appState };
  const readerRef = { current: reader as typeof reader | null };
  const actions = createVisibleImageRenditionLoadRendererActions({
    delayMs: 220,
    getProject: () => project,
    getSceneReader: () => readerRef.current,
    getDevicePixelRatio: () => 1,
    getLatestScene: () => scene,
    getTimerId: () => null,
    clearTimer: vi.fn(),
    setTimerId: vi.fn(),
    scheduleTimeout: vi.fn(),
    getLoadedPreviewFileIds: () => sets.loadedPreviewFileIds,
    getLoadedOriginalFileIds: () => sets.loadedOriginalFileIds,
    getLoadingPreviewFileIds: () => sets.loadingPreviewFileIds,
    getLoadingOriginalFileIds: () => sets.loadingOriginalFileIds,
    setLoadedPreviewFileIds: (v) => (sets.loadedPreviewFileIds = v),
    setLoadedOriginalFileIds: (v) => (sets.loadedOriginalFileIds = v),
    setLoadingPreviewFileIds: (v) => (sets.loadingPreviewFileIds = v),
    setLoadingOriginalFileIds: (v) => (sets.loadingOriginalFileIds = v),
    setLatestScene: vi.fn(),
    readAssets,
    prepareAssets,
    applyAssetsToScene,
    yieldToRenderer: async () => {},
  });
  return {
    actions,
    readerRef,
    scene,
    sets,
    project,
    asset,
    readAssets,
    prepareAssets,
    applyAssetsToScene,
  };
};

it("limits reads to two files and waits for their decoding before reading the next batch", async () => {
  const f = fixture();
  let finishDecode!: () => void;
  f.prepareAssets.mockImplementationOnce(
    () =>
      new Promise<readonly ProjectAssetPayload[]>(
        (resolve) =>
          (finishDecode = () => resolve([f.asset("a"), f.asset("b")])),
      ),
  );
  const loading = f.actions.load(f.scene);
  await vi.waitFor(() => expect(f.prepareAssets).toHaveBeenCalledOnce());
  expect(f.readAssets).toHaveBeenCalledTimes(1);
  expect(f.readAssets.mock.calls[0][0].fileIds).toHaveLength(2);
  expect(f.applyAssetsToScene).not.toHaveBeenCalled();
  finishDecode();
  await expect(loading).resolves.toEqual({ status: "applied", assetCount: 5 });
  expect(f.readAssets).toHaveBeenCalledTimes(3);
});

it("does not apply an obsolete asset revision or a result from a reset project", async () => {
  for (const reset of [false, true]) {
    const f = fixture();
    let finish!: (assets: ProjectAssetPayload[]) => void;
    f.readAssets.mockImplementationOnce(
      () => new Promise((resolve) => (finish = resolve)),
    );
    const loading = f.actions.load(f.scene);
    await vi.waitFor(() => expect(f.readAssets).toHaveBeenCalledOnce());
    if (reset) {
      f.actions.resetTracking();
    } else {
      f.project.imageRecords.a.assetPath = "replaced.png";
      f.scene.elements = [];
    }
    finish([f.asset("a")]);
    await loading;
    expect(f.applyAssetsToScene).not.toHaveBeenCalled();
    expect(f.sets.loadedOriginalFileIds.size).toBe(0);
  }
});

it("does not spin when a thumbnail request falls back to an original", async () => {
  const f = fixture();
  f.actions.markLoaded([f.asset("a")]);
  f.scene.appState.zoom = { value: 0.05 } as AppState["zoom"];
  f.readAssets.mockImplementation(async ({ fileIds }) =>
    fileIds.map((id) => f.asset(id)),
  );
  await f.actions.load(f.scene);
  await f.actions.load(f.scene);
  expect(f.readAssets).toHaveBeenCalledOnce();
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 11_000);
  try {
    f.readAssets.mockResolvedValueOnce([f.asset("a", "thumbnail")]);
    await f.actions.load(f.scene);
    expect(f.sets.loadedOriginalFileIds.has("a")).toBe(false);
  } finally {
    clock.mockRestore();
  }
});

it("hydrates missing thumbnails from live editor files in viewport batches", async () => {
  const f = fixture();
  f.scene.appState.zoom = { value: 0.1 } as AppState["zoom"];
  const liveFiles: Record<string, unknown> = {
    a: { id: "a", mimeType: "image/png", dataURL: "data:image/png;base64,a", created: 1 },
  };
  f.readerRef.current = {
    getAppState: () => f.scene.appState,
    getFiles: () => liveFiles as any,
  } as any;
  f.applyAssetsToScene.mockImplementation((_proj, assets) => {
    for (const item of assets) {
      liveFiles[item.fileId] = {
        id: item.fileId,
        mimeType: item.mimeType,
        dataURL: `data:${item.mimeType};base64,${item.dataBase64}`,
        created: 1,
      };
    }
    return true;
  });
  await expect(f.actions.load(f.scene)).resolves.toEqual({
    status: "applied",
    assetCount: 4,
  });
  expect(f.readAssets).toHaveBeenCalledTimes(1);
  expect(f.readAssets.mock.calls[0][0]).toMatchObject({
    rendition: "thumbnail",
    fileIds: ["b", "c", "d", "e"],
  });
  expect(Object.keys(liveFiles).sort()).toEqual(["a", "b", "c", "d", "e"]);
});

it("deduplicates concurrent asset reads for the same project and rendition", async () => {
  const { createProjectImageAssetReader } = await import(
    "./projectImageAssetReader"
  );
  const readPayloads = vi.fn(
    async ({
      fileIds,
      rendition = "original",
    }: {
      projectPath: string;
      fileIds: string[];
      rendition?: string;
    }) => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return fileIds.map((fileId) => ({
        fileId,
        rendition: rendition as any,
        mimeType: "image/png",
        dataBase64: fileId,
        width: 320,
        height: 320,
        createdAt: "2026-01-01T00:00:00.000Z",
      }));
    },
  );
  const reader = createProjectImageAssetReader(readPayloads);
  const project = { projectPath: "/p", imageRecords: {} } as DesktopProjectBundle;
  const [first, second] = await Promise.all([
    reader(project, ["a", "b"], "thumbnail"),
    reader(project, ["b", "c"], "thumbnail"),
  ]);
  expect(readPayloads).toHaveBeenCalledTimes(2);
  expect(readPayloads.mock.calls[0][0].fileIds).toEqual(["a", "b"]);
  expect(readPayloads.mock.calls[1][0].fileIds).toEqual(["c"]);
  expect(first.map((x) => x.fileId)).toEqual(["a", "b"]);
  expect(second.map((x) => x.fileId)).toEqual(["b", "c"]);
});

it("routes room imageRecords updates through the adaptive scheduler and buffers bootstrap updates", async () => {
  const { createProjectRoomAssetRefreshRendererActions } = await import(
    "./projectRoomAssetRefreshController"
  );
  let project: { imageRecords: Record<string, any> } | null = null;
  const scheduleVisibleImageRenditionLoad = vi.fn();
  const actions = createProjectRoomAssetRefreshRendererActions({
    getProject: () => project,
    getLatestScene: () => ({ elements: [], appState: {}, files: {} }),
    updateProject: (next) => {
      project = next;
    },
    scheduleVisibleImageRenditionLoad,
  });
  // Arrives before project is ready -> buffered, not dropped!
  actions.applyImageRecords({
    a: { fileId: "a", assetPath: "assets/a.png", width: 1000, height: 1000 } as any,
  });
  project = { imageRecords: {} };
  actions.applyAuthoritativeScene({ elements: [], appState: {}, files: {} });
  expect(project.imageRecords.a).toBeDefined();
  expect(scheduleVisibleImageRenditionLoad).toHaveBeenCalledTimes(2);
});

it("seeds loadedRevisions via markLoaded so pre-schedule record updates trigger reloads, and propagates reader failures", async () => {
  const { createProjectImageAssetReader } = await import(
    "./projectImageAssetReader"
  );
  const failingReader = createProjectImageAssetReader(async () => {
    throw new Error("IPC_DOWN");
  });
  await expect(
    failingReader(
      { projectPath: "/p", imageRecords: {} } as DesktopProjectBundle,
      ["a"],
      "thumbnail",
    ),
  ).rejects.toThrow("IPC_DOWN");

  const loadedPreview = new Set<string>();
  const loadedOriginal = new Set<string>();
  const liveFiles: Record<string, any> = {
    a: { id: "a", dataURL: "old-thumb" },
  };
  let project = {
    projectPath: "/p",
    imageRecords: {
      a: {
        fileId: "a",
        assetPath: "assets/a.png",
        contentHash: "hash-v1",
        width: 1000,
        height: 1000,
      } as any,
    },
  } as unknown as DesktopProjectBundle;
  const readAssets = vi.fn(async ({ fileIds, rendition }) =>
    fileIds.map((fileId: string) => ({
      fileId,
      rendition,
      mimeType: "image/jpeg",
      dataBase64: "new-thumb",
      width: 320,
      height: 320,
      createdAt: "2026-01-01T00:00:00.000Z",
    })),
  );
  const reader = {
    getSceneElementsIncludingDeleted: () => [
      {
        id: "img-a",
        type: "image",
        fileId: "a",
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        isDeleted: false,
      } as any,
    ],
    getAppState: () => ({
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 as any },
      width: 800,
      height: 600,
    }),
    getFiles: () => liveFiles,
  };
  const actions = createVisibleImageRenditionLoadRendererActions({
    getProject: () => project,
    getSceneReader: () => reader,
    getLatestScene: () => null,
    getDevicePixelRatio: () => 1,
    delayMs: 0,
    getTimerId: () => null,
    clearTimer: () => {},
    setTimerId: () => {},
    scheduleTimeout: () => 1,
    getLoadedPreviewFileIds: () => loadedPreview,
    getLoadingPreviewFileIds: () => new Set(),
    getLoadedOriginalFileIds: () => loadedOriginal,
    getLoadingOriginalFileIds: () => new Set(),
    setLoadedPreviewFileIds: () => {},
    setLoadingPreviewFileIds: () => {},
    setLoadedOriginalFileIds: () => {},
    setLoadingOriginalFileIds: () => {},
    setLatestScene: () => {},
    readAssets,
    applyAssetsToScene: (_p, assets) => {
      for (const a of assets) liveFiles[a.fileId] = { id: a.fileId, dataURL: a.dataBase64 };
      return true;
    },
  });

  // Initial open seeds loadedRevisions with v1 BEFORE any scheduler run.
  actions.markLoaded(
    [
      {
        fileId: "a",
        rendition: "thumbnail",
        mimeType: "image/jpeg",
        dataBase64: "old-thumb",
        width: 320,
        height: 320,
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    project.imageRecords,
  );
  // Record bumps to v2 BEFORE first scheduler run.
  project = {
    ...project,
    imageRecords: {
      a: {
        ...project.imageRecords.a,
        contentHash: "hash-v2",
      } as any,
    },
  };
  await actions.load({
    elements: [],
    appState: {
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 },
      width: 800,
      height: 600,
    } as any,
    files: liveFiles,
  });
  expect(readAssets).toHaveBeenCalled();
  expect(liveFiles.a.dataURL).toBe("new-thumb");
});
