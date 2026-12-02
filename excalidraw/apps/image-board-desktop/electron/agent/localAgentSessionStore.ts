import { randomUUID } from "node:crypto";

import type { LocalAgentSession } from "../../src/shared/agentBridgeTypes";

const createSessionError = (
  code: "AUTH_REQUIRED" | "BAD_REQUEST" | "COMMAND_FAILED",
  message: string,
) => Object.assign(new Error(message), { code });

export interface LocalAgentSessionStoreOptions {
  randomId?: () => string;
  now?: () => number;
}

export const createLocalAgentSessionStore = (
  options: LocalAgentSessionStoreOptions = {},
) => {
  const randomId = options.randomId ?? randomUUID;
  const now = options.now ?? Date.now;
  const sessions = new Map<string, LocalAgentSession>();

  return {
    issue(input: {
      displayLabel: string;
      externalConversationId?: string;
    }): LocalAgentSession {
      const displayLabel = input.displayLabel.trim();
      if (!displayLabel) {
        throw createSessionError(
          "BAD_REQUEST",
          "A local Agent display label is required.",
        );
      }
      const sessionRef = randomId().trim();
      if (!sessionRef || sessions.has(sessionRef)) {
        throw createSessionError(
          "COMMAND_FAILED",
          "CoreStudio could not issue a unique local Agent session.",
        );
      }
      const session: LocalAgentSession = {
        sessionRef,
        // Presence exposes actorId to other participants; sessionRef stays private.
        actorId: `agent:${randomUUID()}`,
        displayLabel,
        issuedAt: new Date(now()).toISOString(),
        ...(input.externalConversationId?.trim()
          ? { externalConversationId: input.externalConversationId.trim() }
          : {}),
      };
      sessions.set(sessionRef, session);
      return structuredClone(session);
    },
    revokeActor(actorId: string) {
      for (const [ref, session] of sessions) {
        if (session.actorId === actorId) sessions.delete(ref);
      }
    },
    resolve(sessionRef: string): LocalAgentSession {
      const session = sessions.get(sessionRef.trim());
      if (!session) {
        throw createSessionError(
          "AUTH_REQUIRED",
          "The local Agent session is missing or no longer active.",
        );
      }
      return structuredClone(session);
    },
  };
};
