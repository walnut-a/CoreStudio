import type { Session } from "electron";
import { expect, it, vi } from "vitest";
import {
  openHtmlPresentation,
  presentationDiagnostic,
} from "./htmlPresentationProtocol";

vi.mock("electron", () => ({ webFrameMain: {} }));
vi.mock("./project/htmlPresentations", () => ({
  resolvePresentationAsset: vi.fn(),
  serveHtmlPresentation: vi.fn(async () => new Response("demo")),
}));

vi.mock("./project/presentationPermissions", async (load) => ({
  ...(await load<typeof import("./project/presentationPermissions")>()),
  presentationAccess: vi.fn(async () => ({
    local: false,
    network: false,
    wasm: false, bundled: false,
  })),
}));

it("isolates storage per asset and issues fresh single-use tickets on restart", async () => {
  const handle = vi.fn();
  const session = { protocol: { handle } } as unknown as Session;
  const open = async (asset: string) =>
    new URL(
      await openHtmlPresentation(session, "/project", asset, "/profile", 1),
    );
  const asset = "版本 A-3e128e5e-760e-45e0-a7b0-51a567932bb5.html";
  const first = await open(asset);
  const restart = await open(asset);
  const other = await open("版本 A-e654ca73-ce88-4d26-9ebc-39844565be7e.html");
  expect(first.host).not.toBe(other.host);
  expect(restart.host).toBe(first.host);
  expect(restart.href).not.toBe(first.href);
  const serve = handle.mock.calls[0][1];
  const request = new Request(first.href);
  expect((await serve(request)).status).toBe(200);
  expect((await serve(request)).status).toBe(404);
});

it("reports the blocked path without duplicating punctuation or suggesting an already-granted permission", () => {
  const origin = "corestudio-demo://asset-example";
  const url = origin + "/entry";
  expect(
    presentationDiagnostic(
      url,
      "Cannot load " + origin + "/boot.js. Content Security Policy",
      "",
    ),
  ).toMatchObject({ reason: "local", resource: "/boot.js" });
  const message =
    "Loading 'https://example.com/library.js' violates Content Security Policy";
  expect(presentationDiagnostic(url, message, "")).toMatchObject({
    reason: "network",
    resource: "https://example.com",
  });
  expect(
    presentationDiagnostic(url, message, "", {
      local: false,
      network: true,
      wasm: false, bundled: false,
    }),
  ).toMatchObject({ reason: "policy" });
});
