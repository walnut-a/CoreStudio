import type { GenerationJobStatus } from "./generation/engine";

// Totals belong to this room incarnation. Each desktop window has its own read position.
export interface ActivityCounts {
  agent: number;
  generating: number;
  delivered: number;
  completed: number;
  failed: number;
}
export interface ActivitySnapshot extends ActivityCounts {
  version: number;
}
export interface ActivityUpdate {
  roomId: string;
  activity: ActivitySnapshot | null;
}
export interface ActivityTarget {
  roomId: string;
  projectId: string;
}

type Listener = (activity: ActivitySnapshot | null) => void;

export class RoomActivity {
  private readonly listeners = new Set<Listener>();
  private readonly jobs = new Set<string>();
  private state: ActivitySnapshot = {
    version: 0,
    agent: 0,
    generating: 0,
    delivered: 0,
    completed: 0,
    failed: 0,
  };

  get snapshot() {
    return this.state;
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  private update(changes: Partial<ActivityCounts>) {
    this.state = { ...this.state, ...changes, version: this.state.version + 1 };
    this.publish(this.state);
  }

  private publish(activity: ActivitySnapshot | null) {
    for (const listener of this.listeners) {
      try {
        listener(activity);
      } catch {
        this.listeners.delete(listener);
      } // A disconnected window cannot fail an Agent write.
    }
  }

  close() {
    this.publish(null);
    this.listeners.clear();
  }

  generation(id: string, status: GenerationJobStatus) {
    if (status === "running") this.jobs.add(id);
    else if (!this.jobs.delete(id)) return;
    this.update({
      generating: this.jobs.size,
      completed: this.state.completed + Number(status === "done"),
      failed: this.state.failed + Number(status === "error"),
    });
  }

  async deliver<T>(write: () => Promise<T>, count: (result: T) => number = () => 1) {
    this.update({ agent: this.state.agent + 1 });
    try {
      const result = await write();
      this.update({ agent: this.state.agent - 1, delivered: this.state.delivered + count(result) });
      return result;
    } catch (error) {
      this.update({ agent: this.state.agent - 1, failed: this.state.failed + 1 });
      throw error;
    }
  }
}
