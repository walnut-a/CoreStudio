import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createSyncKernel } from "./syncKernel";
import { createSyncKernelBridgeBindings } from "./kernelBridgeBindings";
import type { AgentAvailableProject } from "./projectDiscovery";
import { createLocalBridgeServer } from "../agent/localBridgeServer";
import { createTaskGrantStore } from "../agent/taskGrants";
import { createReadAgentProjectCommand } from "../agent/readAgentProjectCommand";
import { createPrepareAgentWriterCommand } from "../agent/prepareAgentWriterCommand";
import { createStableBoardSessionClaimStore } from "../room/stableBoardSessionClaimStore";
import { createProjectProcessLeaseRegistry } from "../room/projectProcessLease";
import { executeProjectRoomAgentWriterCommand } from "../room/projectRoomAgentWriter";
import { writeTextAtomic } from "../project/atomicProjectFile";
import {
  ensureProjectStableBoardId,
  persistImageAssets,
  readProjectBundle,
  readProjectManifestSnapshot,
  writeProjectScene,
} from "../projectFs";

export interface HeadlessKernelServerOptions {
  settingsDirectory: string;
  sessionPath: string;
  preferredPort?: number;
  projectPaths?: string[];
  appName?: string;
  allowHeadlessDelivery?: boolean;
}

export async function startHeadlessKernelServer(
  options: HeadlessKernelServerOptions,
) {
  const settingsDirectory = path.resolve(options.settingsDirectory);
  const sessionPath = path.resolve(options.sessionPath);
  await fs.mkdir(settingsDirectory, { recursive: true });
  await fs.mkdir(path.dirname(sessionPath), { recursive: true });

  const registeredProjects = new Map<
    string,
    {
      projectPath: string;
      name: string;
      agentAccess: {
        token: string;
        enabled: boolean;
        stableBoardId: string;
      };
    }
  >();

  const registerProject = async (projectPath: string) => {
    const resolvedPath = await fs.realpath(projectPath);
    const { project, stableBoardId } = await ensureProjectStableBoardId(
      resolvedPath,
    );
    const record = {
      projectPath: resolvedPath,
      name: project.name,
      agentAccess: {
        token: project.agentAccess.token,
        enabled: project.agentAccess.enabled,
        stableBoardId,
      },
    };
    registeredProjects.set(stableBoardId, record);
    return record;
  };

  for (const projectPath of options.projectPaths ?? []) {
    await registerProject(projectPath);
  }

  const claims = createStableBoardSessionClaimStore();
  const leaseRegistry = createProjectProcessLeaseRegistry({
    appName: options.appName ?? "CoreStudio Kernel",
    pid: process.pid,
    processNonce: randomUUID(),
  });

  let bridgeHandle: Awaited<ReturnType<typeof createLocalBridgeServer>> | null =
    null;
  let kernelBridgeBindingsRef: ReturnType<
    typeof createSyncKernelBridgeBindings
  > | null = null;

  const kernel = createSyncKernel({
    room: {
      readProjectBundle,
      writeProjectScene,
      projectProcessLeaseRegistry: leaseRegistry,
      beforeRoomClosed: async (room) => {
        bridgeHandle?.revokePresentationTickets(
          room.identity.canonicalProjectPath,
        );
        kernelBridgeBindingsRef?.evictProjectCache(
          room.identity.canonicalProjectPath,
        );
      },
    },
    getProjectByStableBoardId: async (id) => registeredProjects.get(id) ?? null,
    readProject: readProjectManifestSnapshot,
    claimPage: (input) => claims.claim(input),
    onActorRevoked: (actorId) => claims.revokeActor(actorId),
    disconnectAgentFromRoom: (roomId, actorId) => {
      bridgeHandle?.disconnectAgent(roomId, actorId);
    },
  });

  kernel.lifecycle.start();
  const participantIssuerToken = randomUUID();

  const listHeadlessAvailableProjects = async (): Promise<
    AgentAvailableProject[]
  > => {
    const openPaths = new Set(
      kernel
        .listOpenRooms()
        .map((room) => room.identity.canonicalProjectPath),
    );
    const byPath = new Map<string, AgentAvailableProject>();
    for (const room of kernel.listOpenRooms()) {
      const p = room.identity.canonicalProjectPath;
      const manifest = await readProjectManifestSnapshot(p).catch(() => null);
      byPath.set(p, {
        projectId: room.identity.projectId,
        name: manifest?.name ?? path.basename(p),
        projectPath: p,
        ...(manifest?.stableBoardId
          ? { stableBoardId: manifest.stableBoardId }
          : {}),
        open: true,
        active: false,
      });
    }
    for (const [stableId, rec] of registeredProjects) {
      if (byPath.has(rec.projectPath)) {
        byPath.get(rec.projectPath)!.stableBoardId = stableId;
        continue;
      }
      const manifest = await readProjectManifestSnapshot(rec.projectPath).catch(
        () => null,
      );
      byPath.set(rec.projectPath, {
        projectId: manifest?.projectId ?? null,
        name: manifest?.name ?? rec.name,
        projectPath: rec.projectPath,
        stableBoardId: stableId,
        open: openPaths.has(rec.projectPath),
        active: false,
      });
    }
    return [...byPath.values()];
  };

  const kernelBridgeBindings = createSyncKernelBridgeBindings({
    kernel,
    settingsDirectory,
    listAvailableProjects: listHeadlessAvailableProjects,
    ensureProjectForBinding: async (projectPath) => {
      const registered = await registerProject(projectPath);
      return {
        projectPath: registered.projectPath,
        name: registered.name,
        stableBoardId: registered.agentAccess.stableBoardId,
        agentAccess: registered.agentAccess,
      };
    },
  });
  kernelBridgeBindingsRef = kernelBridgeBindings;

  bridgeHandle = await createLocalBridgeServer({
    preferredPort: options.preferredPort ?? 0,
    isAgentAccessEnabled: () => true,
    getCurrentProject: () => [...registeredProjects.values()][0] ?? null,
    participantIssuerToken,
    grants: createTaskGrantStore(),
    issueAgentSession: (input) => kernel.sessionStore.issue(input),
    resolveAgentSession: (ref) => kernel.sessionStore.resolve(ref),
    getProjectRoomParticipantState: async ({ project, actorId, threadId }) =>
      (
        await kernel.roomService.findOpenRoom(project.projectPath)
      )?.getParticipantSelectionByActor(actorId ?? `codex:${threadId}`) ?? null,
    isAgentBoardLive: (actorId, roomId) => {
      if (kernel.lifecycle.isBoardLive(actorId, roomId)) return true;
      if (options.allowHeadlessDelivery === false) return false;
      const binding = kernel.lifecycle
        .listBindings()
        .find((item) => item.actorId === actorId && item.roomId === roomId);
      if (!binding) return false;
      const room = kernel.roomService.manager.get(binding.project.projectId);
      return (
        room?.identity.roomId === roomId &&
        room.identity.sessionEpoch === binding.sessionEpoch &&
        room.lifecycle !== "closed" &&
        room.lifecycle !== "closing"
      );
    },
    onArtifactDelivered: kernelBridgeBindings.onArtifactDelivered,
    getProjectLinkedDirectories:
      kernelBridgeBindings.getProjectLinkedDirectories,
    listAvailableProjects: kernelBridgeBindings.listAvailableProjects,
    bindAgentProject: kernelBridgeBindings.bindAgentProject,
    resolveAgentProject: (identity) =>
      kernel.lifecycle.resolveTarget(
        identity.actorId ??
          ("threadId" in identity ? `codex:${identity.threadId}` : ""),
      ),
    claimStableBoardSession: (input) =>
      kernel.lifecycle.claim({
        ...input,
        actorId: input.actorId ?? `codex:${input.threadId}`,
        sessionRef: input.threadId,
      }),
    renderer: {
      request: async () => {
        throw Object.assign(
          new Error("Headless SyncKernel does not attach a desktop renderer."),
          { code: "CAPABILITY_UNAVAILABLE" },
        );
      },
    },
    readAgentProjectCommand: createReadAgentProjectCommand({
      readProjectBundle,
      inspectProjectHealth: async () => ({}),
      getRoomScene: async (projectPath) =>
        (await kernel.roomService.openProject(projectPath)).getSnapshot().scene,
    }),
    prepareAgentWriterCommand: createPrepareAgentWriterCommand({
      readProjectBundle,
    }),
    withAgentWriterCommand: async (
      { project, actorId, threadId, displayLabel, request, dryRun },
      prepare,
    ) => {
      const resolvedActorId = actorId ?? `codex:${threadId}`;
      const room = await kernel.roomService.openProject(project.projectPath);
      return executeProjectRoomAgentWriterCommand({
        room,
        settingsDirectory,
        actorId: resolvedActorId,
        displayLabel,
        assertActorActive: () =>
          kernel.lifecycle.assertActorActive(resolvedActorId),
        prepare,
        request,
        dryRun,
        persistAssets: async (files) => {
          const imageRecords = await persistImageAssets({
            projectPath: project.projectPath,
            files,
          });
          room.publishAssetRecords(imageRecords);
          return imageRecords;
        },
      });
    },
  });

  await writeTextAtomic(
    sessionPath,
    JSON.stringify(
      {
        bridge: { baseUrl: bridgeHandle.baseUrl, mcpUrl: bridgeHandle.mcpUrl },
        projectToken: "",
        participantIssuerToken,
        pid: process.pid,
        mode: "headless-kernel",
      },
      null,
      2,
    ),
    0o600,
  );

  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    try {
      kernel.lifecycle.stop();
      await bridgeHandle?.close();
      await kernel.closeAllRooms("app-closed");
    } finally {
      await fs.rm(sessionPath, { force: true }).catch(() => {});
    }
  };

  return {
    baseUrl: bridgeHandle.baseUrl,
    mcpUrl: bridgeHandle.mcpUrl,
    sessionPath,
    participantIssuerToken,
    kernel,
    registerProject,
    stop,
  };
}
