import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSyncKernel } from "./syncKernel";
import {
  createProjectStructure,
  readProjectBundle,
  readProjectManifestSnapshot,
  writeProjectScene,
} from "../projectFs";
import { createProjectProcessLeaseRegistry } from "../room/projectProcessLease";

let root: string;
let projectPath: string;

beforeEach(async () => {
  root = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), "sync-kernel-")),
  );
  const created = await createProjectStructure(root, "Kernel Demo");
  projectPath = created.projectPath;
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

it("runs rooms, sessions and actor revocation headlessly without Electron GUI", async () => {
  const onLifecycleChanged = vi.fn();
  const onActorRevoked = vi.fn();
  const disconnectAgentFromRoom = vi.fn();
  const claimPage = vi.fn();
  const leaseRegistry = createProjectProcessLeaseRegistry({
    appName: "KernelTest",
    pid: process.pid,
    processNonce: "test-nonce",
  });

  const kernel = createSyncKernel({
    room: {
      readProjectBundle,
      writeProjectScene,
      projectProcessLeaseRegistry: leaseRegistry,
    },
    getProjectByStableBoardId: async () => ({
      projectPath,
      name: "Kernel Demo",
      agentAccess: {
        token: "test-token",
        enabled: true,
        stableBoardId: "00000000-0000-4000-8000-000000000001",
      },
    }),
    readProject: readProjectManifestSnapshot,
    claimPage,
    onLifecycleChanged,
    onActorRevoked,
    disconnectAgentFromRoom,
  });

  kernel.lifecycle.start();
  const issued = kernel.sessionStore.issue({ displayLabel: "Headless Agent" });
  await kernel.lifecycle.claim({
    stableBoardId: "00000000-0000-4000-8000-000000000001",
    pageNonce: "00000000-0000-4000-8000-000000000002",
    actorId: issued.actorId,
    sessionRef: issued.sessionRef,
    displayLabel: issued.displayLabel,
  });

  expect(claimPage).toHaveBeenCalledTimes(1);
  expect(kernel.listOpenRooms()).toHaveLength(1);
  expect(kernel.lifecycle.listBindings()).toHaveLength(1);
  expect(kernel.sessionStore.resolve(issued.sessionRef)?.actorId).toBe(
    issued.actorId,
  );

  expect(kernel.endActor(issued.actorId)).toBe(true);
  expect(onActorRevoked).toHaveBeenCalledWith(issued.actorId);
  expect(disconnectAgentFromRoom).toHaveBeenCalledTimes(1);
  expect(() => kernel.sessionStore.resolve(issued.sessionRef)).toThrow();
  expect(kernel.lifecycle.listBindings()).toHaveLength(0);

  await kernel.closeAllRooms("project-closed");
  expect(kernel.listOpenRooms()).toHaveLength(0);
});
