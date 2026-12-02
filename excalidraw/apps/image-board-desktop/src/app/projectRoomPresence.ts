import type { ProjectRoomParticipant } from "../shared/projectRoomProtocol";
import type { Collaborator, SocketId } from "@excalidraw/excalidraw/types";

export const selectProjectRoomAgentPresence = (
  participants: ProjectRoomParticipant[],
) => {
  const byActorId = new Map<string, ProjectRoomParticipant>();
  for (const participant of participants) {
    if (participant.role === "desktop-editor") {
      continue;
    }
    const current = byActorId.get(participant.actorId);
    if (
      !current ||
      (current.role === "agent-writer" && participant.role === "board-editor")
    ) {
      byActorId.set(participant.actorId, participant);
    }
  }
  return [...byActorId.values()];
};

export const createProjectRoomCollaborators = (
  participants: ProjectRoomParticipant[],
) => {
  const collaborators = new Map<SocketId, Collaborator>();
  for (const participant of selectProjectRoomAgentPresence(participants)) {
    const socketId = participant.sessionId as SocketId;
    collaborators.set(socketId, {
      id: participant.actorId,
      socketId,
      username: participant.displayLabel.trim() || "Agent",
      canFollow: false,
    });
  }
  return collaborators;
};
