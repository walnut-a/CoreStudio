import { randomBytes, randomUUID } from "node:crypto";
import { kernelError } from "./types";
import type { BoardRoom } from "./workspace";

export class BoardSessions {
  private active = new Map<string, BoardSession>();
  create(room: BoardRoom, continuous: boolean) {
    if (room.closed || room.data.meta.agentAccess?.enabled === false)
      throw kernelError("FORBIDDEN", "此画布已停止接收。");
    const token = randomBytes(32).toString("hex");
    const session = new BoardSession(room, continuous, token, () => this.active.delete(token));
    this.active.set(token, session);
    return session;
  }
  has(room: BoardRoom) {
    return [...this.active.values()].some(session => session.room === room && session.live);
  }
  find(token: string, id: string) {
    const session = this.active.get(token);
    if (session?.room.boardId === id && session.live) return session;
  }
}
export class BoardSession {
  readonly clientId = randomUUID();
  private ended = false;
  private readonly epoch: number;
  private readonly detach: () => void;
  private readonly expiry: ReturnType<typeof setTimeout>;
  private sockets = new Set<() => void>();
  constructor(
    readonly room: BoardRoom,
    readonly continuous: boolean,
    readonly token: string,
    private remove: () => void,
  ) {
    this.epoch = room.agentEpoch;
    this.detach = room.subscribe((event) => {
      if (event.type === "room.closed" || (event.type === "agent.access" && !event.enabled)) this.end();
    });
    this.expiry = setTimeout(() => this.end(), 8 * 60 * 60 * 1000);
    this.expiry.unref?.();
  }
  get live() {
    return !this.ended && !this.room.closed && this.room.agentEpoch === this.epoch;
  }
  attach(disconnect: () => void) {
    this.sockets.add(disconnect);
    return () => {
      this.sockets.delete(disconnect);
      if (!this.sockets.size && !this.continuous) this.end();
    };
  }
  end() {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.expiry);
    this.detach();
    this.remove();
    this.room.removeClientViewport(this.clientId);
    for (const close of this.sockets) close();
    this.sockets.clear();
    this.room.retryClose?.();
  }
}
