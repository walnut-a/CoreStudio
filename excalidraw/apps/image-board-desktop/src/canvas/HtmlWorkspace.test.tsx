import React from "react";
import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { ExcalidrawEmbeddableElement } from "@excalidraw/element/types";
import { htmlCard, noteCard } from "../../kernel/cards";
import type { ProjectSnapshotPayload } from "../client/types";
import { useHtmlWorkspace } from "./HtmlWorkspace";

vi.mock("@excalidraw/excalidraw", () => ({
  CaptureUpdateAction: { NEVER: "NEVER", IMMEDIATELY: "IMMEDIATELY" },
}));

function setup() {
  const page = {
    ...htmlCard({ name: "Home.html", assetRef: "home.html", size: 42, sha256: "v1" }),
    id: "page", x: 20, y: 40,
  } as unknown as ExcalidrawEmbeddableElement;
  const api = {
    getAppState: () => ({ zoom: { value: 0.5 } }),
    getSceneElements: () => [page],
    updateScene: vi.fn(), setViewport: vi.fn(),
  };
  function Board() {
    const workspace = useHtmlWorkspace(
      { current: api as unknown as ExcalidrawImperativeAPI },
      { projectId: "test" } as ProjectSnapshotPayload, ["page"], vi.fn(),
    );
    const interaction = workspace.getEmbeddableInteraction(page);
    expect(interaction).toMatchObject({ controls: "layout", link: false });
    expect(workspace.getEmbeddableInteraction(
      noteCard("Note") as unknown as ExcalidrawEmbeddableElement,
    )).toBeUndefined();
    return <div ref={workspace.host}>
      <div className="excalidraw" tabIndex={0} />
      {interaction?.renderLabel?.({ left: 20, top: 40, width: 720, viewportWidth: 900, selected: true })}
      {workspace.hud.viewportControl}
    </div>;
  }
  const view = render(<Board />);
  const title = view.getByText("Home.html").parentElement!;
  return { view, api, title, host: title.parentElement! };
}

it("focuses a page and restores the saved viewport on the second double click", () => {
  const { api, title } = setup();
  expect(title.dataset.selected).toBe("true");
  expect(title.style.transform).toBe("translate(20px, 16px)");
  fireEvent.doubleClick(title);
  expect(api.setViewport).toHaveBeenCalledWith(expect.objectContaining({ fit: "contain" }));
  fireEvent.doubleClick(title);
  expect(api.setViewport).toHaveBeenLastCalledWith(null);
  expect(api.updateScene).toHaveBeenCalledWith(expect.objectContaining({
    appState: expect.objectContaining({ zoom: { value: 0.5 } }),
  }));
});

it("returns keyboard focus after picking a page width", () => {
  const { view, host } = setup();
  const phone = view.getByRole("button", { name: "手机 390" });
  phone.focus();
  fireEvent.click(phone);
  expect(host.ownerDocument.activeElement).toBe(host.querySelector(".excalidraw"));
});

it("offers the current width and every preset as named icons", () => {
  const { view } = setup();
  const trigger = view.getByRole("button", { name: "网页宽度" });
  expect(trigger.title).toContain("自适应");
  for (const name of ["自适应", "桌面 1280", "演示", "手机 390"]) {
    const button = view.getByRole("button", { name });
    expect(button.querySelector("svg")).not.toBeNull();
    expect(button.textContent).toBe("");
  }
});
