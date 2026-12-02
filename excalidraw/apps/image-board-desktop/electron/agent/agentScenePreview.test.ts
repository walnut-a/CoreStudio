import { expect, it, vi } from "vitest";
import { readScenePreview } from "./agentScenePreview";
import type { ProjectRoomScene } from "../../src/shared/projectRoomProtocol";

it.each(
  [[], ["a"], ["a", "a"], ["a", "unrelated"]].map((returnedIds) => ({
    returnedIds,
  })),
)(
  "rejects incomplete original assets before rendering ($returnedIds)",
  async ({ returnedIds }) => {
    const scene: ProjectRoomScene = {
      elements: ["a", "b"].map((id) => ({
        id,
        fileId: id,
        type: "image",
        x: 0,
        y: 0,
        width: 80,
        height: 80,
        angle: 0,
        version: 1,
        versionNonce: 1,
        isDeleted: false,
      })),
      sharedSceneConfig: {},
    };
    const readAssets = vi
      .fn()
      .mockResolvedValue(returnedIds.map((fileId) => ({ fileId })));
    const render = vi.fn();
    const save = vi.fn();
    await expect(
      readScenePreview(scene, "project", { elementIds: ["a", "b"] }, [], {
        readAssets,
        render,
        save,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(readAssets).toHaveBeenCalledWith({
      projectPath: "project",
      fileIds: ["a", "b"],
      rendition: "original",
    });
    expect(render).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  },
);
