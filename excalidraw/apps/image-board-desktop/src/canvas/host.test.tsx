import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import React, { Suspense, useImperativeHandle } from "react";
import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ArtifactViewer } from "@corestudio/artifact-engine/react";
import { restoreElements } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/element/types";
import { Scene } from "../../../../packages/canvas-engine-lab/src/scene";
import { startKernelServer, type RunningKernelServer } from "../../kernel/server";
import { CoreStudioKernel } from "../../kernel/kernel";
import { baseElement } from "../../kernel/cards";
import { readItems } from "../../kernel/sceneModel";
import { SceneSync } from "../client/sceneSync";
import { KernelHttpClient } from "../client/kernelClient";
import { bindLayoutCanvas, type CanvasHost, type LayoutSurfaceProps } from "./host";

// An HTML-only surface. It cannot submit an authoritative element array.
function LabSurface(props: LayoutSurfaceProps) {
  expect(props).not.toHaveProperty("snapshot");
  expect(props).not.toHaveProperty("onSceneChange");
  const { hostRef, items, onSelectionChange, onLayout } = props;
  const pages = items.filter((item) => item.kind === "html");
  const scene = new Scene(0, 720);
  scene.boxes = pages.map(({ x, y, width, height }) => ({ x, y, width, height }));
  useImperativeHandle(hostRef, () => ({
    fit: () => scene.fit(1200, 800),
    focus() {},
    locate: ({ elementId }) => onSelectionChange?.(pages.filter((p) => p.id === elementId).map((p) => p.id)),
    place: async () => false,
  }));
  const page = pages[0];
  return (
    <>
      <output>{items.length}</output>
      <ArtifactViewer
        host={props.artifacts}
        input="embedded"
        viewport={{ mode: "auto" }}
        source={{ format: "html", id: page.assetRef, title: page.title }}
        placement={"canvas:" + page.id}
        onEvent={() => {}}
      />
      <button
        disabled={!page.canEditLayout}
        onClick={() => {
          scene.mover([0])(35, -20);
          onLayout([{ ...pages[0], ...scene.boxes[0] }]);
        }}
      >
        移动网页
      </button>
    </>
  );
}

it("round-trips a Lab edit and concurrent delivery through the real board and native restore", async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "cs-host-")));
  const kernel = new CoreStudioKernel({ settingsDir: path.join(root, "settings") });
  let server: RunningKernelServer | undefined;
  try {
    server = await startKernelServer({ kernel, sessionFilePath: path.join(root, "session.json") });
    const ws = await kernel.workspaces.create(path.join(root, "project"));
    const room = await ws.openBoard(ws.defaultBoardId);
    const { elementId } = await kernel.delivery.writeHtmlCard(room, { source: "<p>Hello</p>", name: "page.html" });
    const grouped = baseElement("rectangle", 3, 4, 100, 80, { groupIds: ["g"], customData: { future: 1 } });
    const arrow = baseElement("arrow", 5, 6, 100, 10, {
      groupIds: ["g"],
      points: [
        [0, 0],
        [100, 10],
      ],
    });
    room.appendElements([grouped, arrow], "test");
    await room.flush();
    const latest = () => ({ seq: room.seq, scene: structuredClone(room.data.scene) });
    const initial = latest();
    const [page] = readItems(initial.scene.elements);
    const save = vi.fn(async (patch: Parameters<typeof room.updateScene>[0] & { baseSeq: number }) => ({
      seq: room.updateScene(patch, "lab", patch.baseSeq),
    }));
    const sync = new SceneSync(initial, save, async () => latest(), vi.fn());
    const Lab = bindLayoutCanvas(async () => LabSurface);
    expect(Lab.supports("exportImage")).toBe(false);
    const hostRef = React.createRef<CanvasHost>();
    const selected = vi.fn();
    const client = new KernelHttpClient(server.baseUrl, server.getBoardToken(room.projectId));
    const locateSignal = { elementId };
    const surface = (readOnly = false) => (
      <Suspense fallback={null}>
        <Lab
          readOnly={readOnly}
          hostRef={hostRef}
          locateSignal={locateSignal}
          onSelectionChange={selected}
          snapshot={{
            seq: sync.seq,
            scene: sync.scene,
            projectId: room.projectId,
            roomId: room.roomId,
            boardUrl: "",
            meta: room.data.meta,
            imageRecords: {},
          }}
          appRootRef={React.createRef()}
          client={client}
          theme="light"
          remoteSceneVersion={0}
          linked={{ roots: [], files: [] }}
          shapeInspectorHost={null}
          imageInfo={null}
          stylePopover={null}
          onSceneChange={(change) => {
            if (change.kind !== "layout") throw new Error("不允许替换整张画布");
            sync.apply(change);
          }}
          onViewportChange={vi.fn()}
          onEditEnd={vi.fn()}
          onRestoreFailure={vi.fn()}
          onCopyReference={vi.fn()}
        />
      </Suspense>
    );
    const mounted = render(surface(true));
    const frame = (await mounted.findByTitle("page.html", {}, { timeout: 3500 })) as HTMLIFrameElement;
    expect(new URL(frame.src).searchParams.get("canvas")).toBe("1");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin");
    fireEvent.click(mounted.getByText("移动网页"));
    expect(sync.dirty).toBe(false);
    mounted.rerender(surface());
    fireEvent.click(mounted.getByText("移动网页"));
    expect(selected).toHaveBeenCalledWith([elementId]);

    const file = path.join(root, "agent.md");
    await fs.writeFile(file, "# 投递");
    const delivery = await kernel.delivery.deliverFiles(room, { files: [file], task: "评审" });
    await sync.refresh();
    mounted.rerender(surface());
    expect(mounted.getByRole("status").textContent).toBe("2");
    expect(mounted.getByTitle("page.html")).toBe(frame);
    expect(selected).toHaveBeenCalledOnce();
    mounted.unmount();
    expect(hostRef.current).toBeNull();
    await sync.flush();
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][0]).toMatchObject({ remove: [], upsert: [{ id: elementId }] });
    await room.flush();
    await ws.close();
    const reopened = await kernel.workspaces.open(ws.root);
    const board = await reopened.openBoard(ws.defaultBoardId);
    const elements = board.data.scene.elements;
    expect(elements.slice(1, 3)).toEqual(initial.scene.elements.slice(1));
    expect(elements.map((el) => el.id)).toEqual([
      elementId,
      grouped.id,
      arrow.id,
      delivery.frameId,
      ...delivery.elementIds,
    ]);
    const restored = restoreElements(elements as unknown as ExcalidrawElement[], null, { repairBindings: true });
    expect(restored.map((el) => el.id)).toEqual(elements.map((el) => el.id));
    expect(restored[0]).toMatchObject({ x: page.x + 35, y: page.y - 20, link: initial.scene.elements[0].link });
    expect(restored[1]).toMatchObject({ groupIds: ["g"], customData: { future: 1 } });
    expect(restored[2]).toMatchObject({ type: "arrow", groupIds: ["g"] });
    expect(restored[4]).toMatchObject({ frameId: delivery.frameId, customData: { markdown: "# 投递" } });
  } finally {
    await server?.stop();
    await kernel.close();
    await fs.rm(root, { recursive: true, force: true });
  }
});
