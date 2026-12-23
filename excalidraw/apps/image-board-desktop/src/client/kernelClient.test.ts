import { expect, it, vi } from "vitest";
import { KernelHttpClient } from "./kernelClient";
import { THUMB_BATCH_TYPE } from "../../thumbnailBatch";

it("rejects truncated, extra and unknown thumbnail entries before publishing", async () => {
  const client = new KernelHttpClient("http://localhost", "test");
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  try {
    for (const bytes of [[0, 0, 0, 2, 42], [0, 0, 0, 0, 42], [255, 0, 0, 1, 42]]) {
      request.mockResolvedValueOnce(new Response(new Uint8Array(bytes), { headers: {
        "content-type": THUMB_BATCH_TYPE, "content-length": String(bytes.length),
      } }));
      await expect(client.fetchThumbnails("p", "room", [["id", null]])).rejects.toThrow(/Malformed/);
    }
  } finally { vi.unstubAllGlobals(); }
});

it("reconnects after a transport failure but stops after room.closed", () => {
  const sockets: Socket[] = [];
  class Socket {
    onclose?: () => void;
    onmessage?: (event: { data: string }) => void;
    constructor() { sockets.push(this); }
    close() { this.onclose?.(); }
  }
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", Socket);
  try {
    const client = new KernelHttpClient("http://localhost", "test");
    const receive = vi.fn();
    const connection = client.connectRoomWs("project", "view", receive);
    sockets[0].close();
    vi.advanceTimersByTime(2000);
    expect(sockets).toHaveLength(2);
    const event = { type: "room.closed", projectId: "project", reason: "closed" };
    sockets[1].onmessage?.({ data: JSON.stringify(event) });
    sockets[1].close();
    vi.advanceTimersByTime(10000);
    expect(receive).toHaveBeenCalledWith(event);
    expect(sockets).toHaveLength(2);
    connection.close();
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
