import React from "react";
import { render, fireEvent } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { KernelHttpClient } from "../client/kernelClient";
import { PresentationFrame } from "./PresentationFrame";

const client = new KernelHttpClient("http://127.0.0.1:5333", "test");
const host = "cs-" + "a".repeat(32) + ".localhost";
const origin = "http://" + host + ":5333";
const props = { projectId: "project", asset: "doc", client, title: "文档", className: "frame" };

it("enables native origin only for a dedicated preview and checks both sender and origin", async () => {
  vi.spyOn(client, "presentationUrl").mockResolvedValue(origin + "/page?view=test");
  const exit = vi.fn();
  const view = render(<PresentationFrame {...props} onExit={exit} />);
  const frame = await view.findByTitle("文档") as HTMLIFrameElement;
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-same-origin");
  expect(frame.hasAttribute("credentialless")).toBe(true);
  const send = (from: string, source: Window | null) => fireEvent(window, new MessageEvent("message", {
    source, origin: from, data: "corestudio:exit-presentation-fullscreen",
  }));
  send("null", frame.contentWindow);
  send(origin, window);
  expect(exit).not.toHaveBeenCalled();
  send(origin, frame.contentWindow);
  expect(exit).toHaveBeenCalledTimes(1);
});

it.each([client.baseUrl, "http://" + host + ".invalid:5333", "http://" + host + ":5000", "http://other.localhost:5333", "blob:http://127.0.0.1:5333/abc"])(
  "keeps the opaque sandbox for %s", async (src) => {
    vi.spyOn(client, "presentationUrl").mockResolvedValue(src);
    const view = render(<PresentationFrame {...props} />);
    const frame = await view.findByTitle("文档");
    expect(frame.getAttribute("sandbox")).not.toContain("allow-same-origin");
  },
);
