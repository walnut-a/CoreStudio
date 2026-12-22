import { EventEmitter } from "node:events";
import type { WebContents } from "electron";
import { expect, it, vi } from "vitest";
import { onDocumentReset, onViewDestroyed } from "./projectViewLifecycle";

it("runs onDocumentReset on navigation, crash and destroy without leaking listeners", () => {
  const contents = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
  }) as unknown as WebContents;
  const reset = vi.fn();
  onDocumentReset(contents, reset);

  contents.emit("did-navigate");
  contents.emit("render-process-gone");
  contents.emit("destroyed");
  contents.emit("did-navigate");

  expect(reset).toHaveBeenCalledTimes(3);
  expect(contents.listenerCount("did-navigate")).toBe(0);
  expect(contents.listenerCount("render-process-gone")).toBe(0);
});

it("invokes onViewDestroyed immediately when contents is already destroyed", () => {
  const contents = Object.assign(new EventEmitter(), {
    isDestroyed: () => true,
  }) as unknown as WebContents;
  const cleanup = vi.fn();
  onViewDestroyed(contents, cleanup);
  expect(cleanup).toHaveBeenCalledTimes(1);
  expect(contents.listenerCount("destroyed")).toBe(0);
});
