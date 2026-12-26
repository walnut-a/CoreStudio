// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { mount, type Preview, type ViewerEvent } from "../src/viewer";

const origin = "http://a.localhost:5000";
const preview = (): Preview => ({
  url: origin + "/demo",
  isolation: { kind: "dedicated", origin },
  release: vi.fn(),
});

function setup(open: (signal: AbortSignal) => Promise<Preview>) {
  const target = document.createElement("div");
  document.body.append(target);
  const events: ViewerEvent[] = [];
  const viewer = mount(target, {
    source: { id: "abc", format: "html", title: "Demo" },
    placement: "first",
    input: "embedded",
    viewport: { mode: "auto" },
    host: { open: (_source, _placement, signal) => open(signal) },
    onEvent: (event) => events.push(event),
  });
  return { viewer, events, target };
}

it("releases late results once, even after a reload followed by disposal", async () => {
  const a = preview(),
    b = preview();
  const signals: AbortSignal[] = [];
  let resolve!: (preview: Preview) => void;
  const { viewer, target } = setup((signal) => {
    signals.push(signal);
    return signals.length === 1
      ? new Promise((done) => {
          resolve = done;
        })
      : Promise.resolve(b);
  });
  viewer.reload();
  await Promise.resolve();
  expect(target.querySelector("iframe")?.src).toBe(b.url);
  viewer.dispose();
  viewer.dispose();
  resolve(a);
  await Promise.resolve();
  expect(signals.every((s) => s.aborted)).toBe(true);
  expect(target.children).toHaveLength(0);
  for (const p of [a, b]) expect(p.release).toHaveBeenCalledTimes(1);
});

it("keeps the document across input and viewport changes and rejects stale or malformed events", async () => {
  const { viewer, events, target } = setup(async () => preview());
  await Promise.resolve();
  const frame = target.querySelector("iframe")!;
  const source = frame.contentWindow;
  const send = (dx: number) =>
    window.dispatchEvent(
      new MessageEvent("message", {
        origin,
        source,
        data: { channel: "corestudio:canvas", kind: "wheel", dx, dy: 1, x: 0, y: 0 },
      }),
    );
  send(NaN);
  send(10001);
  viewer.setInputMode("direct");
  send(1);
  viewer.setInputMode("embedded");
  viewer.setViewport({ mode: "slides" });
  expect(frame.contentWindow).toBe(source);
  send(2);
  viewer.reload();
  await Promise.resolve();
  send(3);
  expect(events.filter((event) => event.kind === "wheel")).toEqual([
    { kind: "wheel", dx: 2, dy: 1, x: 0, y: 0, zoom: false, shift: false },
  ]);
  viewer.dispose();
});

it("fails closed on a mismatched dedicated origin and releases the lease", async () => {
  const p = preview();
  p.url = "http://b.localhost:5000/";
  const { viewer, target, events } = setup(async () => p);
  await Promise.resolve();
  expect(target.children).toHaveLength(0);
  expect(events).toContainEqual({ kind: "error", code: "invalid-preview" });
  expect(p.release).toHaveBeenCalledTimes(1);
  viewer.dispose();
});

it("reports a blank page only for its own dedicated frame, without carrying document content", async () => {
  const a = setup(async () => preview());
  const b = setup(async () => ({ ...preview(), isolation: { kind: "opaque" } }));
  await Promise.resolve();
  const send = (target: HTMLElement, from: string, resolved = false) => window.dispatchEvent(new MessageEvent("message", {
    source: target.querySelector("iframe")!.contentWindow,
    origin: from,
    data: { channel: "corestudio:canvas", kind: "blank-script", resolved, url: "secret" },
  }));
  try {
    send(a.target, "http://other.localhost:5000");
    send(b.target, "null");
    expect(a.events).toEqual([]);
    expect(b.events).toEqual([]);
    send(a.target, origin);
    a.viewer.setInputMode("direct");
    send(a.target, origin, true);
    expect(a.events).toEqual([
      { kind: "warning", code: "external-script", resolved: false },
      { kind: "warning", code: "external-script", resolved: true },
    ]);
  } finally {
    a.viewer.dispose();
    b.viewer.dispose();
  }
});

it("never grants same-origin access to the host itself", async () => {
  const p = preview();
  p.url = window.location.href;
  p.isolation = { kind: "dedicated", origin: window.location.origin };
  const { viewer, target, events } = setup(async () => p);
  await Promise.resolve();
  expect(events).toEqual([{ kind: "error", code: "invalid-preview" }]);
  expect(target.children).toHaveLength(0);
  viewer.dispose();
});

it("checks the sender even when two opaque frames have null origins", async () => {
  const open = async (): Promise<Preview> => ({ ...preview(), isolation: { kind: "opaque" } });
  const a = setup(open),
    b = setup(open);
  await Promise.resolve();
  const source = a.target.querySelector("iframe")!.contentWindow;
  window.dispatchEvent(
    new MessageEvent("message", {
      source,
      origin: "null",
      data: { channel: "corestudio:canvas", kind: "escape" },
    }),
  );
  expect(a.events).toContainEqual({ kind: "escape" });
  expect(b.events).not.toContainEqual({ kind: "escape" });
  a.viewer.dispose();
  b.viewer.dispose();
});

it.each([
  [403, "forbidden"],
  [404, "missing"],
  [500, "open-failed"],
])("does not forward private details when a host returns %s", async (status, code) => {
  const { viewer, events, target } = setup(async () => {
    throw Object.assign(Error("/private/path"), { status });
  });
  await Promise.resolve();
  expect(events).toEqual([{ kind: "error", code }]);
  expect(target.children).toHaveLength(0);
  viewer.dispose();
});

it("routes through one listener per owner window and removes it with the last viewer", async () => {
  const add = vi.spyOn(window, "addEventListener");
  const remove = vi.spyOn(window, "removeEventListener");
  try {
    const a = setup(async () => preview());
    const b = setup(async () => preview());
    await Promise.resolve();
    const messages = () => add.mock.calls.filter(([type]) => type === "message");
    expect(messages()).toHaveLength(1);
    a.viewer.dispose();
    expect(remove).not.toHaveBeenCalledWith("message", messages()[0][1]);
    b.viewer.dispose();
    expect(remove).toHaveBeenCalledWith("message", messages()[0][1]);
  } finally {
    add.mockRestore();
    remove.mockRestore();
  }
});
