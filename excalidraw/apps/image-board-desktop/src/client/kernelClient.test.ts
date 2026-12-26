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

it("桌面活动断线重连后只订阅仍打开的画布，关闭窗口后停止重试", () => {
  const sockets: Socket[] = [];
  class Socket {
    static OPEN = 1;
    readyState = 0;
    onopen?: () => void;
    onclose?: () => void;
    send = vi.fn();
    constructor() { sockets.push(this); }
    open() { this.readyState = Socket.OPEN; this.onopen?.(); }
    close() { this.readyState = 3; this.onclose?.(); }
  }
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", Socket);
  try {
    const client = new KernelHttpClient("http://localhost", "test");
    const channel = client.connectActivity(vi.fn());
    const a = { projectId: "a", roomId: "ra" };
    const b = { projectId: "b", roomId: "rb" };
    channel.watch([a, b]);
    sockets[0].open();
    channel.watch([a, b]);
    expect(sockets[0].send).toHaveBeenCalledTimes(1);
    sockets[0].close();
    channel.watch([b]);
    vi.advanceTimersByTime(2000);
    sockets[1].open();
    expect(sockets[1].send).toHaveBeenCalledWith(JSON.stringify([b]));
    channel.close();
    vi.advanceTimersByTime(5000);
    expect(sockets).toHaveLength(2);
  } finally {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it("封面请求在下载前拒绝大图回退，允许缩略图和已经足够小的图片", async () => {
  const client = new KernelHttpClient("http://localhost", "test");
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  try {
    const fetchImage = () => client.fetchAssetBlob("p", "id", "thumb", undefined, { maxBytes: 1024, maxOriginalEdge: 320 });
    for (const [rendition, edge, bytes, allowed] of [
      ["thumb", 2048, 100, true], ["original", 320, 100, true], ["original", 3200, 100, false],
      ["thumb", 1200, 9999, false], ["original", 0, 100, false],
    ] as const) {
      const blob = vi.fn().mockResolvedValue(new Blob());
      const cancel = vi.fn();
      request.mockResolvedValueOnce({ ok: true, blob, body: { cancel }, headers: new Headers({
        "content-length": String(bytes), "content-type": "image/png", "x-corestudio-rendition": rendition,
        "x-corestudio-width": String(edge), "x-corestudio-height": String(edge),
      }) });
      if (allowed) await expect(fetchImage()).resolves.toMatchObject({ actualRendition: rendition });
      else {
        await expect(fetchImage()).rejects.toThrow();
        expect(blob).not.toHaveBeenCalled();
        expect(cancel).toHaveBeenCalled();
      }
    }
  } finally { vi.unstubAllGlobals(); }
});
