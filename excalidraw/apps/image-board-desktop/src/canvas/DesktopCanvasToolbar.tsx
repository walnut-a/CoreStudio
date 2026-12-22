import React, { useEffect, useRef, useState } from "react";
import {
  checkIcon,
  generateImageIcon,
  toolArrowIcon,
  toolDiamondIcon,
  toolEllipseIcon,
  toolEraserIcon,
  toolFrameIcon,
  toolFreedrawIcon,
  toolHandIcon,
  toolImageIcon,
  toolLaserIcon,
  toolLineIcon,
  toolLockIcon,
  toolMoreIcon,
  toolRectangleIcon,
  toolSelectIcon,
  toolStickyNoteIcon,
  toolTextIcon,
  toolbarCaretIcon,
} from "../shell/CoreStudioIcons";
import "./DesktopCanvasToolbar.css";

export type DesktopCanvasToolType =
  | "selection"
  | "hand"
  | "rectangle"
  | "diamond"
  | "ellipse"
  | "arrow"
  | "line"
  | "freedraw"
  | "text"
  | "eraser"
  | "image"
  | "stickynote"
  | "frame"
  | "laser";

type ShapeToolType = "rectangle" | "diamond" | "ellipse" | "arrow" | "line";

const SHAPE_TOOLS: Array<{
  type: ShapeToolType;
  label: string;
  shortcut: string;
  icon: React.ReactNode;
}> = [
  { type: "rectangle", label: "矩形", shortcut: "R", icon: toolRectangleIcon },
  { type: "diamond", label: "菱形", shortcut: "D", icon: toolDiamondIcon },
  { type: "ellipse", label: "椭圆", shortcut: "O", icon: toolEllipseIcon },
  { type: "arrow", label: "箭头", shortcut: "A", icon: toolArrowIcon },
  { type: "line", label: "直线", shortcut: "L", icon: toolLineIcon },
];

const EXTRA_TOOLS: Array<{
  type: DesktopCanvasToolType;
  label: string;
  shortcut?: string;
  icon: React.ReactNode;
}> = [
  { type: "image", label: "插入图片", shortcut: "9", icon: toolImageIcon },
  { type: "frame", label: "画框 Frame", shortcut: "F", icon: toolFrameIcon },
  { type: "stickynote", label: "便利贴", shortcut: "S", icon: toolStickyNoteIcon },
  { type: "laser", label: "激光笔", shortcut: "K", icon: toolLaserIcon },
];

export interface DesktopCanvasToolbarProps {
  activeToolType: string;
  toolLocked: boolean;
  zoom: number;
  composerOpen: boolean;
  hasRunningJobs: boolean;
  onToggleComposer: () => void;
  onSelectTool: (type: DesktopCanvasToolType) => void;
  onToggleToolLock: () => void;
  onResetZoom: () => void;
  onFitToContent: () => void;
}

export const DesktopCanvasToolbar: React.FC<DesktopCanvasToolbarProps> = ({
  activeToolType,
  toolLocked,
  zoom,
  composerOpen,
  hasRunningJobs,
  onToggleComposer,
  onSelectTool,
  onToggleToolLock,
  onResetZoom,
  onFitToContent,
}) => {
  const [openMenu, setOpenMenu] = useState<"shapes" | "more" | "zoom" | null>(null);
  const [lastShape, setLastShape] = useState<ShapeToolType>("rectangle");
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const found = SHAPE_TOOLS.find((t) => t.type === activeToolType);
    if (found) setLastShape(found.type);
  }, [activeToolType]);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenu(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu]);

  const activeShapeItem =
    SHAPE_TOOLS.find((s) => s.type === activeToolType) ??
    SHAPE_TOOLS.find((s) => s.type === lastShape)!;
  const isShapeActive = SHAPE_TOOLS.some((s) => s.type === activeToolType);
  const activeExtraItem = EXTRA_TOOLS.find((t) => t.type === activeToolType);

  const selectAndClose = (type: DesktopCanvasToolType) => {
    onSelectTool(type);
    setOpenMenu(null);
  };

  return (
    <div
      ref={rootRef}
      className="desktop-canvas-toolbar"
      role="toolbar"
      aria-label="画布工具栏"
    >
      <button
        type="button"
        className="desktop-canvas-toolbar__btn desktop-canvas-toolbar__btn--accent"
        aria-pressed={composerOpen}
        title="AI 生图 (⌘G)"
        onClick={onToggleComposer}
      >
        {generateImageIcon}
        <span>生图</span>
        {hasRunningJobs && <span className="desktop-canvas-toolbar__running-dot" />}
      </button>

      <span className="desktop-canvas-toolbar__divider" aria-hidden="true" />

      <button
        type="button"
        className="desktop-canvas-toolbar__btn"
        aria-label="选择"
        aria-pressed={activeToolType === "selection"}
        title="选择 (V)"
        onClick={() => selectAndClose("selection")}
      >
        {toolSelectIcon}
      </button>

      <button
        type="button"
        className="desktop-canvas-toolbar__btn"
        aria-label="抓手平移"
        aria-pressed={activeToolType === "hand"}
        title="抓手平移 (H)"
        onClick={() => selectAndClose("hand")}
      >
        {toolHandIcon}
      </button>

      <div
        className={`desktop-canvas-toolbar__group ${
          isShapeActive ? "desktop-canvas-toolbar__group--active" : ""
        } ${openMenu === "shapes" ? "desktop-canvas-toolbar__group--open" : ""}`}
      >
        <button
          type="button"
          className="desktop-canvas-toolbar__btn desktop-canvas-toolbar__group-main"
          aria-label={activeShapeItem.label}
          aria-pressed={isShapeActive}
          title={`${activeShapeItem.label} (${activeShapeItem.shortcut})`}
          onClick={() => selectAndClose(activeShapeItem.type)}
        >
          {activeShapeItem.icon}
        </button>
        <button
          type="button"
          className="desktop-canvas-toolbar__group-caret"
          aria-label="切换图形工具"
          aria-expanded={openMenu === "shapes"}
          onClick={() =>
            setOpenMenu((cur) => (cur === "shapes" ? null : "shapes"))
          }
        >
          {toolbarCaretIcon}
        </button>

        {openMenu === "shapes" && (
          <div className="desktop-canvas-toolbar__popover" role="menu">
            {SHAPE_TOOLS.map((item) => {
              const selected = activeToolType === item.type;
              return (
                <button
                  key={item.type}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  className={`desktop-canvas-toolbar__menu-item ${
                    selected ? "desktop-canvas-toolbar__menu-item--selected" : ""
                  }`}
                  onClick={() => selectAndClose(item.type)}
                >
                  <span className="desktop-canvas-toolbar__menu-icon">
                    {item.icon}
                  </span>
                  <span className="desktop-canvas-toolbar__menu-label">
                    {item.label}
                  </span>
                  <kbd className="desktop-canvas-toolbar__menu-shortcut">
                    {item.shortcut}
                  </kbd>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <button
        type="button"
        className="desktop-canvas-toolbar__btn"
        aria-label="画笔"
        aria-pressed={activeToolType === "freedraw"}
        title="画笔 (P)"
        onClick={() => selectAndClose("freedraw")}
      >
        {toolFreedrawIcon}
      </button>

      <button
        type="button"
        className="desktop-canvas-toolbar__btn"
        aria-label="文字"
        aria-pressed={activeToolType === "text"}
        title="文字 (T)"
        onClick={() => selectAndClose("text")}
      >
        {toolTextIcon}
      </button>

      <button
        type="button"
        className="desktop-canvas-toolbar__btn"
        aria-label="橡皮擦"
        aria-pressed={activeToolType === "eraser"}
        title="橡皮擦 (E)"
        onClick={() => selectAndClose("eraser")}
      >
        {toolEraserIcon}
      </button>

      <span className="desktop-canvas-toolbar__divider" aria-hidden="true" />

      <div className="desktop-canvas-toolbar__more-wrap">
        <button
          type="button"
          className={`desktop-canvas-toolbar__btn ${
            toolLocked ? "desktop-canvas-toolbar__more-trigger--locked" : ""
          }`}
          aria-label={activeExtraItem?.label ?? "更多工具"}
          aria-expanded={openMenu === "more"}
          aria-pressed={Boolean(activeExtraItem)}
          title={activeExtraItem?.label ?? "更多工具"}
          onClick={() => setOpenMenu((cur) => (cur === "more" ? null : "more"))}
        >
          {activeExtraItem ? activeExtraItem.icon : toolMoreIcon}
        </button>

        {openMenu === "more" && (
          <div
            className="desktop-canvas-toolbar__popover desktop-canvas-toolbar__popover--align-end"
            role="menu"
          >
            {EXTRA_TOOLS.map((item) => {
              const selected = activeToolType === item.type;
              return (
                <button
                  key={item.type}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  className={`desktop-canvas-toolbar__menu-item ${
                    selected ? "desktop-canvas-toolbar__menu-item--selected" : ""
                  }`}
                  onClick={() => selectAndClose(item.type)}
                >
                  <span className="desktop-canvas-toolbar__menu-icon">
                    {item.icon}
                  </span>
                  <span className="desktop-canvas-toolbar__menu-label">
                    {item.label}
                  </span>
                  {item.shortcut && (
                    <kbd className="desktop-canvas-toolbar__menu-shortcut">
                      {item.shortcut}
                    </kbd>
                  )}
                </button>
              );
            })}
            <div className="desktop-canvas-toolbar__menu-sep" />
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={toolLocked}
              className={`desktop-canvas-toolbar__menu-item ${
                toolLocked ? "desktop-canvas-toolbar__menu-item--selected" : ""
              }`}
              onClick={() => {
                onToggleToolLock();
                setOpenMenu(null);
              }}
            >
              <span className="desktop-canvas-toolbar__menu-icon">
                {toolLockIcon}
              </span>
              <span className="desktop-canvas-toolbar__menu-label">
                锁定当前工具
              </span>
              {toolLocked ? (
                <span className="desktop-canvas-toolbar__menu-check">
                  {checkIcon}
                </span>
              ) : (
                <kbd className="desktop-canvas-toolbar__menu-shortcut">Q</kbd>
              )}
            </button>
          </div>
        )}
      </div>

      <span className="desktop-canvas-toolbar__divider" aria-hidden="true" />

      <div className="desktop-canvas-toolbar__more-wrap">
        <button
          type="button"
          className="desktop-canvas-toolbar__btn desktop-canvas-toolbar__btn--zoom"
          title="缩放视图"
          aria-expanded={openMenu === "zoom"}
          onClick={() => setOpenMenu((cur) => (cur === "zoom" ? null : "zoom"))}
        >
          {Math.round(zoom * 100)}%
        </button>

        {openMenu === "zoom" && (
          <div
            className="desktop-canvas-toolbar__popover desktop-canvas-toolbar__popover--align-end"
            role="menu"
          >
            <button
              type="button"
              role="menuitem"
              className="desktop-canvas-toolbar__menu-item"
              onClick={() => {
                onFitToContent();
                setOpenMenu(null);
              }}
            >
              <span className="desktop-canvas-toolbar__menu-label">
                适应画布全部内容
              </span>
              <kbd className="desktop-canvas-toolbar__menu-shortcut">⇧1</kbd>
            </button>
            <button
              type="button"
              role="menuitem"
              className="desktop-canvas-toolbar__menu-item"
              onClick={() => {
                onResetZoom();
                setOpenMenu(null);
              }}
            >
              <span className="desktop-canvas-toolbar__menu-label">
                重置为 100%
              </span>
              <kbd className="desktop-canvas-toolbar__menu-shortcut">⌘0</kbd>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
