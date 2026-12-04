import { Excalidraw } from "@excalidraw/excalidraw/index";
import { render as renderDom } from "@testing-library/react";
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

import { GeneralSettingsSection } from "./GeneralSettingsSection";
import ProjectImageExportDialog from "./ProjectImageExportDialog";
import { ProjectMainMenu } from "./ProjectMainMenu";
import { bindCanvasPreferences } from "../canvasInteraction/canvasPreferences";

describe("项目菜单与应用通用设置拆分", () => {
  it("项目菜单仅保留项目级操作，不包含软件设置项", async () => {
    const view = await render(
      <Excalidraw>
        <ProjectMainMenu
          currentProjectName="验收"
          onSwitchProject={() => {}}
          onExportImage={() => {}}
          onCopyBoardAddress={() => {}}
          onCopyBoardLinkInstruction={() => {}}
        />
      </Excalidraw>,
    );
    toggleMenu(view.container);
    expect(view.getByRole("menuitem", { name: "切换项目..." })).toBeTruthy();
    expect(view.getByRole("menuitem", { name: "导出图片…" })).toBeTruthy();
    expect(view.getByRole("menuitem", { name: "复制画布地址" })).toBeTruthy();
    expect(view.getByRole("menuitem", { name: "复制画布链接指令" })).toBeTruthy();
    expect(view.queryByText("Preferences")).toBeNull();
    expect(view.queryByText("关于与更新")).toBeNull();
    expect(view.queryByText("深色模式")).toBeNull();
  });

  it("在通用设置中切换输入设备与主题，并在编辑器重新初始化后恢复", async () => {
    let settings: DesktopCanvasInteractionSettings = {
      schemaVersion: 1,
      trackpadZoomSpeed: "standard",
    };
    let onChanged: ((next: DesktopCanvasInteractionSettings) => void) | null =
      null;
    const bridge = {
      loadCanvasInteractionSettings: async () => settings,
      saveCanvasPreferences: async (
        canvasPreferences: DesktopCanvasPreferences,
      ) => {
        settings = { ...settings, canvasPreferences };
        onChanged?.(settings);
        return settings;
      },
      onCanvasInteractionSettingsChanged: (
        callback: (next: DesktopCanvasInteractionSettings) => void,
      ) => {
        onChanged = callback;
        return () => {
          onChanged = null;
        };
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
    await renderEditor();
    const settingsView = renderDom(
      <GeneralSettingsSection
        preference="system"
        onPreferenceChange={() => {}}
        theme="light"
        onThemeChange={(theme) => {
          void bridge.saveCanvasPreferences({
            fontTopPicks: null,
            colorTopPicks: {
              elementStroke: null,
              elementBackground: null,
              bucketFill: null,
              stickyNoteStroke: null,
              stickyNoteBackground: null,
            },
            inputDevice: settings.canvasPreferences?.inputDevice ?? "auto",
            theme,
          });
        }}
        inputDevice="auto"
        onInputDeviceChange={(inputDevice) => {
          void bridge.saveCanvasPreferences({
            fontTopPicks: null,
            colorTopPicks: {
              elementStroke: null,
              elementBackground: null,
              bucketFill: null,
              stickyNoteStroke: null,
              stickyNoteBackground: null,
            },
            inputDevice,
            theme: settings.canvasPreferences?.theme,
          });
        }}
        trackpadZoomSpeed="standard"
        onTrackpadZoomSpeedChange={() => {}}
      />,
    );
    fireEvent.change(settingsView.getByLabelText("输入设备"), {
      target: { value: "mouse" },
    });
    fireEvent.change(settingsView.getByLabelText("外观主题"), {
      target: { value: "dark" },
    });
    await waitFor(() => {
      expect(window.h.state.inputDevice).toBe("mouse");
      expect(window.h.state.theme).toBe("dark");
    });
    act(() =>
      window.h.app.api.updateScene({ appState: { fontTopPicks: [8, 5, 6] } }),
    );
    dispose();
    unmountComponent();
    await renderEditor();
    await waitFor(() => {
      expect(window.h.state.inputDevice).toBe("mouse");
      expect(window.h.state.theme).toBe("dark");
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
