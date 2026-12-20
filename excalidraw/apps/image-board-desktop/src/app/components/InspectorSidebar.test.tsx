import { fireEvent, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { InspectorSidebar } from "./InspectorSidebar";

it("opens file inspection within the canvas without a dock or a persistent toggle", () => {
  const change = vi.fn();
  const inspector = (open: boolean, multipleFiles = false) => (
    <InspectorSidebar
      desktopWorkbench
      open={open}
      onOpenChange={change}
      multipleFiles={multipleFiles}
      selectedShapeActions={<button>对齐</button>}
      shouldRenderSelectedShapeActions
      isImageCropping={false}
      onFinishImageCropping={vi.fn()}
      record={null}
      ancestorRecords={[]}
      descendantRecords={[]}
      task={null}
      onCopyPrompt={vi.fn()}
      onCopyTaskError={vi.fn()}
      onLocateImageRecord={vi.fn()}
      onLocatePromptReference={vi.fn()}
      presentation={{ name: "收音机.html", sizeLabel: "45 KB", label: "HTML" }}
    />
  );
  const view = render(inspector(false));
  expect(view.container.childElementCount).toBe(0);
  view.rerender(inspector(true));
  expect(view.getByText("收音机.html")).toBeVisible();
  expect(view.container.querySelector(".side-dock")).toBeNull();
  const close = view.getByRole("button", { name: "关闭检视" });
  expect(close).toHaveFocus();
  fireEvent.keyDown(close, { key: "Escape", isComposing: true });
  expect(change).not.toHaveBeenCalled();
  fireEvent.keyDown(close, { key: "Escape" });
  expect(change).toHaveBeenCalledWith(false);
  view.rerender(inspector(true, true));
  expect(view.getByText("对齐")).toBeVisible();
  expect(view.queryByText("收音机.html")).toBeNull();
  change.mockClear();
  fireEvent.click(close);
  expect(change).toHaveBeenCalledWith(false);
});
