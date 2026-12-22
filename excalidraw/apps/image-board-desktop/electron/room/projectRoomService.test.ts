import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { createProjectRoomService } from "./projectRoomService";

const sceneJson = JSON.stringify({
  type: "excalidraw",
  version: 2,
  source: "local",
  elements: [
    {
      id: "element-1",
      version: 1,
      versionNonce: 10,
      index: "a0",
      isDeleted: false,
    },
  ],
  appState: { viewBackgroundColor: "#ffffff" },
  files: {},
});

const bundle = (projectId: string, projectPath: string) => ({
  projectPath,
  project: {
    formatVersion: 1,
    appVersion: "1.1.26",
    projectId,
    name: projectId,
    createdAt: "2026-07-23T00:00:00.000Z",
    updatedAt: "2026-07-23T00:00:00.000Z",
    sceneFile: "scene.excalidraw.json",
    imageRecordsFile: "image-records.json",
    assetsDir: "assets",
    exportsDir: "exports",
    agentAccess: { token: `token-${projectId}`, enabled: true },
  },
  sceneJson,
  imageRecords: {},
});

describe("ProjectRoomService", () => {
  it("restores an active room when close persistence fails", async () => {
    const writeProjectScene = vi.fn(async () => {
      throw new Error("disk unavailable");
    });
    const service = createProjectRoomService({
      readProjectBundle: vi.fn(async (projectPath: string) =>
        bundle("project-1", projectPath),
      ),
      writeProjectScene,
      canonicalizeProjectPath: vi.fn(async (value) => value),
      randomId: vi.fn(() => "room-id-1"),
      persistenceDebounceMs: 10_000,
    });
    const room = await service.openProject("/projects/project-1");
    room.join({
      actorId: "corestudio:desktop",
      sessionId: "desktop-session",
      transport: "ipc",
      role: "desktop-editor",
      displayLabel: "CoreStudio",
    });
    room.applySceneOperation("desktop-session", {
      ...room.identity,
      operationId: "operation-1",
      baseSequence: 0,
      elements: [
        {
          ...room.getSnapshot().scene.elements[0],
          version: 2,
          x: 100,
        },
      ],
    });

    await expect(service.closeProject("project-1")).rejects.toThrow(
      "disk unavailable",
    );

    expect(room.lifecycle).toBe("storage-error");
    expect(service.manager.get("project-1")).toBe(room);
    expect(() =>
      room.applySceneOperation("desktop-session", {
        ...room.identity,
        operationId: "operation-2",
        baseSequence: 1,
        elements: [
          {
            ...room.getSnapshot().scene.elements[0],
            version: 3,
            x: 200,
          },
        ],
      }),
    ).not.toThrow();
  });

  it("keeps every room open when one room fails during app-wide close", async () => {
    const writeProjectScene = vi.fn(
      async ({ projectPath }: { projectPath: string }) => {
        if (projectPath === "/projects/project-2") {
          throw new Error("project 2 storage failed");
        }
        return {};
      },
    );
    const service = createProjectRoomService({
      readProjectBundle: vi.fn(async (projectPath: string) =>
        bundle(path.basename(projectPath), projectPath),
      ),
      writeProjectScene,
      canonicalizeProjectPath: vi.fn(async (value) => value),
      randomId: vi
        .fn()
        .mockReturnValueOnce("room-id-1")
        .mockReturnValueOnce("room-id-2"),
      persistenceDebounceMs: 10_000,
    });
    const room1 = await service.openProject("/projects/project-1");
    const room2 = await service.openProject("/projects/project-2");
    for (const [room, sessionId] of [
      [room1, "desktop-session-1"],
      [room2, "desktop-session-2"],
    ] as const) {
      room.join({
        actorId: "corestudio:desktop",
        sessionId,
        transport: "ipc",
        role: "desktop-editor",
        displayLabel: "CoreStudio",
      });
      room.applySceneOperation(sessionId, {
        ...room.identity,
        operationId: `operation-${sessionId}`,
        baseSequence: room.sequence,
        elements: [
          {
            ...room.getSnapshot().scene.elements[0],
            version: 2,
            x: 100,
          },
        ],
      });
    }

    await expect(
      service.closeProjectPaths([
        {
          projectPath: room1.identity.canonicalProjectPath,
          expectedRoomId: room1.identity.roomId,
          acknowledgedParticipantSessionIds: ["desktop-session-1"],
        },
        {
          projectPath: room2.identity.canonicalProjectPath,
          expectedRoomId: room2.identity.roomId,
          acknowledgedParticipantSessionIds: ["desktop-session-2"],
        },
      ]),
    ).rejects.toThrow("project 2 storage failed");

    expect(service.manager.list()).toEqual([room1, room2]);
    expect(room1.lifecycle).toBe("active");
    expect(room2.lifecycle).toBe("storage-error");
  });
});

it("reopens a renamed project immediately without reusing an active room for a copy", async () => {
  const root = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "cs-room-rename-")),
  );
  const original = path.join(root, "original");
  const renamed = path.join(root, "renamed");
  const onProjectRelocated = vi.fn();
  const service = createProjectRoomService({
    readProjectBundle: async (dir) => bundle("stable", dir),
    writeProjectScene: vi.fn(),
    onProjectRelocated,
  });
  try {
    await fs.mkdir(original);
    await fs.writeFile(
      path.join(original, "project.json"),
      JSON.stringify({ projectId: "stable" }),
    );
    const room = await service.openProject(original);
    await fs.rename(original, renamed);
    const reopened = await service.openProject(renamed);
    expect(reopened).toBe(room);
    expect(room.identity.canonicalProjectPath).toBe(renamed);
    expect(onProjectRelocated).toHaveBeenCalledWith(room, original);
    await fs.cp(renamed, original, { recursive: true });
    await expect(service.openProject(original)).rejects.toMatchObject({
      code: "PROJECT_ROOM_ALREADY_OPEN",
    });
    expect(room.identity.canonicalProjectPath).toBe(renamed);
  } finally {
    await service.closeProject("stable", { force: true });
    await fs.rm(root, { recursive: true, force: true });
  }
});

it("reads a fresh bundle when Desktop opens a project already opened by an Agent", async () => {
  let currentRecords: Record<string, any> = {};
  const readProjectBundle = vi.fn(async (dir: string) => ({
    ...bundle("agent-first", dir),
    imageRecords: { ...currentRecords },
  }));
  const service = createProjectRoomService({
    canonicalizeProjectPath: async (dir) => dir,
    readProjectBundle,
    writeProjectScene: vi.fn(),
  });

  // Agent opens the room while Desktop has not opened the project yet.
  const room = await service.openProject("/projects/agent-first");
  currentRecords = {
    "img-delivered": {
      fileId: "img-delivered",
      fileName: "deliver.png",
      mimeType: "image/png",
      assetPath: "assets/img-delivered.png",
      width: 512,
      height: 512,
      createdAt: "2026-12-22T00:00:00.000Z",
    },
  };

  // Desktop opens the same project later -> must NOT receive stale T0 bundle.
  const opened = await service.openProjectWithBundle("/projects/agent-first");
  expect(opened.room).toBe(room);
  expect(opened.bundle.imageRecords).toHaveProperty("img-delivered");
  expect(readProjectBundle).toHaveBeenCalledTimes(2);
  await service.closeProject("agent-first", { force: true });
});
