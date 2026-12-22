import { createAgentProjectLifecycle } from "../agent/agentProjectLifecycle";
import { createLocalAgentSessionStore } from "../agent/localAgentSessionStore";
import { createProjectRoomService } from "../room/projectRoomService";
import type { ProjectRoom } from "../room/projectRoom";

type AgentLifecycleInput = Parameters<typeof createAgentProjectLifecycle>[0];

export interface SyncKernelOptions {
  room: Parameters<typeof createProjectRoomService>[0];
  getProjectByStableBoardId: AgentLifecycleInput["getProjectByStableBoardId"];
  readProject: AgentLifecycleInput["readProject"];
  claimPage: AgentLifecycleInput["claimPage"];
  onLifecycleChanged?: () => void;
  onActorRevoked?: (actorId: string) => void;
  disconnectAgentFromRoom?: (roomId: string, actorId: string) => void;
}

// Headless collaboration & storage kernel. Owns project rooms, agent sessions
// and actor bindings without any Electron GUI dependency so views (desktop app
// or embedded Agent Board) act purely as consumers.
export function createSyncKernel(options: SyncKernelOptions) {
  const sessionStore = createLocalAgentSessionStore();
  const roomService = createProjectRoomService(options.room);
  const lifecycle = createAgentProjectLifecycle({
    getProjectByStableBoardId: options.getProjectByStableBoardId,
    openRoom: (projectPath) => roomService.openProject(projectPath),
    isRoomOpen: async (projectPath) =>
      Boolean(await roomService.findOpenRoom(projectPath)),
    closeOrphanRoom: async (room) => {
      await roomService.closeProjectPath(room.identity.canonicalProjectPath, {
        reason: "project-closed",
      });
    },
    getRoom: (projectId) => roomService.manager.get(projectId),
    readProject: options.readProject,
    claimPage: options.claimPage,
    onChanged: () => options.onLifecycleChanged?.(),
  });

  const endActor = (actorId: string) => {
    const binding = lifecycle
      .listBindings()
      .find((candidate) => candidate.actorId === actorId);
    if (!binding) return false;
    lifecycle.end(actorId);
    sessionStore.revokeActor(actorId);
    options.onActorRevoked?.(actorId);
    for (const room of roomService.manager.list()) {
      options.disconnectAgentFromRoom?.(room.identity.roomId, actorId);
      for (const participant of room.getSnapshot().participants) {
        if (participant.actorId === actorId) {
          room.leave(participant.sessionId);
        }
      }
    }
    options.onLifecycleChanged?.();
    return true;
  };

  const closeAllRooms = async (reason?: "app-closed" | "project-closed") => {
    for (const room of roomService.manager.list()) {
      try {
        await roomService.closeProjectPath(room.identity.canonicalProjectPath, {
          reason,
        });
      } catch {
        // Ensure remaining rooms still release their leases even if one flush fails.
        await roomService
          .closeProjectPath(room.identity.canonicalProjectPath, {
            reason,
            force: true,
          })
          .catch(() => {});
      }
    }
  };

  const listOpenRooms = (): ProjectRoom[] => roomService.manager.list();

  return {
    roomService,
    sessionStore,
    lifecycle,
    endActor,
    closeAllRooms,
    listOpenRooms,
  };
}

export type SyncKernel = ReturnType<typeof createSyncKernel>;
