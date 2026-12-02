import { Excalidraw } from "@excalidraw/excalidraw/index";
import {
  act,
  fireEvent,
  render,
  waitFor,
  toggleMenu,
  unmountComponent,
} from "@excalidraw/excalidraw/tests/test-utils";
import { describe, it, expect } from "vitest";
import type {
  DesktopCanvasInteractionSettings,
  DesktopCanvasPreferences,
} from "../../shared/canvasInteractionSettings";

import ProjectImageExportDialog from "./ProjectImageExportDialog";
import { ProjectMainMenu } from "./ProjectMainMenu";
import { bindCanvasPreferences } from "../canvasInteraction/canvasPreferences";

describe("项目菜单的输入设备偏好", () => {
  it("从宿主菜单切换输入设备，并在编辑器重新初始化后恢复", async () => {
    let settings: DesktopCanvasInteractionSettings = {
      schemaVersion: 1,
      trackpadZoomSpeed: "standard",
    };
    const bridge = {
      loadCanvasInteractionSettings: async () => settings,
      saveCanvasPreferences: async (
        canvasPreferences: DesktopCanvasPreferences,
      ) => {
        settings = { ...settings, canvasPreferences };
        return settings;
      },
    };
    let dispose = () => {};
    const renderEditor = () =>
      render(
        <Excalidraw
          onInitialize={(api) => {
            dispose = bindCanvasPreferences(api, bridge);
          }}
        >
          <ProjectMainMenu
            currentProjectName="验收"
            onSwitchProject={() => {}}
          />
        </Excalidraw>,
      );
    const view = await renderEditor();
    toggleMenu(view.container);
    fireEvent.click(view.getByText("Preferences"));
    fireEvent.click(await view.findByRole("radio", { name: "Mouse" }));
    await waitFor(() => expect(window.h.state.inputDevice).toBe("mouse"));
    act(() =>
      window.h.app.api.updateScene({ appState: { fontTopPicks: [8, 5, 6] } }),
    );
    dispose();
    unmountComponent();
    await renderEditor();
    await waitFor(() => {
      expect(window.h.state.inputDevice).toBe("mouse");
      expect(window.h.state.fontTopPicks).toEqual([8, 5, 6]);
    });
    dispose();
  });
});

it("桌面宿主提供图片导出入口", async () => {
  let opened = false;
  const view = await render(
    <Excalidraw>
      <ProjectMainMenu
        currentProjectName="验收"
        onSwitchProject={() => {}}
        onExportImage={() => {
          opened = true;
        }}
      />
    </Excalidraw>,
  );
  toggleMenu(view.container);
  fireEvent.click(view.getByRole("menuitem", { name: "导出图片…" }));
  expect(opened).toBe(true);
});

it("菜单通过原生对话框状态打开导出，Escape 关闭后画布仍可使用", async () => {
  const view = await render(
    <Excalidraw UIOptions={{ canvasActions: { saveAsImage: false } }}>
      <ProjectMainMenu
        currentProjectName="验收"
        onSwitchProject={() => {}}
        onExportImage={() =>
          window.h.app.api.updateScene({
            appState: { openDialog: { name: "imageExport" } },
          })
        }
      />
      <ProjectImageExportDialog
        prepareFiles={async (_, files) => files}
        save={async () => {}}
        onError={() => {}}
      />
    </Excalidraw>,
  );
  toggleMenu(view.container);
  fireEvent.click(view.getByRole("menuitem", { name: "导出图片…" }));
  const button = await view.findByRole("button", { name: /export to png/i });
  fireEvent.keyDown(button, { key: "Escape" });
  await waitFor(() => expect(window.h.state.openDialog).toBeNull());
  expect(window.h.app.api.isDestroyed).toBe(false);
});
