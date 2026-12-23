import { useEffect, useRef, useState, type ReactNode } from "react";

import { copy } from "../ui/copy";
import {
  checkIcon,
  toolArrowIcon,
  toolAutoShapeIcon,
  toolbarCaretIcon,
  toolBucketFillIcon,
  toolDiamondIcon,
  toolEllipseIcon,
  toolEmbedIcon,
  toolEraserIcon,
  toolFrameIcon,
  toolFreedrawIcon,
  toolHandIcon,
  toolImageIcon,
  toolLaserIcon,
  toolLassoIcon,
  toolLineIcon,
  toolLockIcon,
  toolMermaidIcon,
  toolMoreIcon,
  toolRectangleIcon,
  toolSelectIcon,
  toolStickyNoteIcon,
  toolTextIcon,
} from "../ui/CoreStudioIcons";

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
  | "lasso"
  | "laser"
  | "bucketfill"
  | "autoshape"
  | "embeddable";

export type DesktopShapeToolType =
  | "rectangle"
  | "diamond"
  | "ellipse"
  | "arrow"
  | "line";

export type DesktopExtraToolType =
  | "image"
  | "stickynote"
  | "frame"
  | "lasso"
  | "laser"
  | "bucketfill"
  | "autoshape"
  | "embeddable";

interface ToolMenuItem {
  type: DesktopCanvasToolType;
  label: string;
  shortcut?: string;
  icon: ReactNode;
}

export interface DesktopCanvasToolbarProps {
  leadingTools?: ReactNode;
  moreTools?: (close: () => void) => ReactNode;
  activeToolType: string;
  toolLocked: boolean;
  onSelectTool: (type: DesktopCanvasToolType) => void;
  onStickyNotePointerDown: (event: PointerEvent) => void;
  onToggleToolLock: () => void;
  onOpenMermaidDialog: () => void;
}

const SHAPE_TOOL_TYPES: readonly DesktopShapeToolType[] = [
  "rectangle",
  "diamond",
  "ellipse",
  "arrow",
  "line",
];

const EXTRA_TOOL_TYPES: readonly DesktopExtraToolType[] = [
  "image",
  "stickynote",
  "frame",
  "lasso",
  "laser",
  "bucketfill",
  "autoshape",
  "embeddable",
];

const isShapeTool = (type: string): type is DesktopShapeToolType =>
  (SHAPE_TOOL_TYPES as readonly string[]).includes(type);

const isExtraTool = (type: string): type is DesktopExtraToolType =>
  (EXTRA_TOOL_TYPES as readonly string[]).includes(type);

const formatTitle = (label: string, shortcut?: string) =>
  shortcut ? `${label} (${shortcut})` : label;

export const DesktopCanvasToolbar = ({
  leadingTools,
  moreTools,
  activeToolType,
  toolLocked,
  onSelectTool,
  onStickyNotePointerDown,
  onToggleToolLock,
  onOpenMermaidDialog,
}: DesktopCanvasToolbarProps) => {
  const [openMenu, setOpenMenu] = useState<"shapes" | "more" | null>(null);
  const [lastShapeTool, setLastShapeTool] =
    useState<DesktopShapeToolType>("rectangle");
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isShapeTool(activeToolType)) {
      setLastShapeTool(activeToolType);
    }
  }, [activeToolType]);

  useEffect(() => {
    const ownerDocument = rootRef.current?.ownerDocument;
    if (!openMenu || !ownerDocument) {
      return;
    }
    const closeOutside = (event: Event) => {
      const target = event.target as Node | null;
      if (target && rootRef.current?.contains(target)) {
        return;
      }
      setOpenMenu(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpenMenu(null);
      }
    };
    ownerDocument.addEventListener("pointerdown", closeOutside, true);
    ownerDocument.addEventListener("focusin", closeOutside, true);
    ownerDocument.addEventListener("keydown", handleKeyDown, true);
    return () => {
      ownerDocument.removeEventListener("pointerdown", closeOutside, true);
      ownerDocument.removeEventListener("focusin", closeOutside, true);
      ownerDocument.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [openMenu]);

  const t = copy.workbench.toolbar;

  const shapeItems: readonly (ToolMenuItem & { type: DesktopShapeToolType })[] =
    [
      {
        type: "rectangle",
        label: t.rectangle,
        shortcut: "R",
        icon: toolRectangleIcon,
      },
      {
        type: "diamond",
        label: t.diamond,
        shortcut: "D",
        icon: toolDiamondIcon,
      },
      {
        type: "ellipse",
        label: t.ellipse,
        shortcut: "O",
        icon: toolEllipseIcon,
      },
      {
        type: "arrow",
        label: t.arrow,
        shortcut: "A",
        icon: toolArrowIcon,
      },
      {
        type: "line",
        label: t.line,
        shortcut: "L",
        icon: toolLineIcon,
      },
    ];

  const extraItems: readonly (ToolMenuItem & { type: DesktopExtraToolType })[] =
    [
      {
        type: "image",
        label: t.image,
        shortcut: "9",
        icon: toolImageIcon,
      },
      {
        type: "stickynote",
        label: t.stickyNote,
        icon: toolStickyNoteIcon,
      },
      {
        type: "frame",
        label: t.frame,
        shortcut: "F",
        icon: toolFrameIcon,
      },
      {
        type: "lasso",
        label: t.lasso,
        icon: toolLassoIcon,
      },
      {
        type: "laser",
        label: t.laser,
        shortcut: "K",
        icon: toolLaserIcon,
      },
      {
        type: "bucketfill",
        label: t.bucketfill,
        shortcut: "B",
        icon: toolBucketFillIcon,
      },
      {
        type: "autoshape",
        label: t.autoshape,
        icon: toolAutoShapeIcon,
      },
      {
        type: "embeddable",
        label: t.embeddable,
        icon: toolEmbedIcon,
      },
    ];

  const currentShapeItem =
    shapeItems.find((item) => item.type === lastShapeTool) ?? shapeItems[0]!;
  const shapeGroupActive = isShapeTool(activeToolType);
  const activeExtraItem = isExtraTool(activeToolType)
    ? extraItems.find((item) => item.type === activeToolType) ?? null
    : null;

  const selectAndClose = (type: DesktopCanvasToolType) => {
    onSelectTool(type);
    setOpenMenu(null);
  };

  return (
    <div
      ref={rootRef}
      className="desktop-canvas-toolbar"
      role="toolbar"
      aria-label={t.label}
      data-prevent-outside-click="true"
    >
      {leadingTools}
      <button
        type="button"
        className="desktop-canvas-toolbar__btn"
        aria-label={t.selection}
        aria-pressed={activeToolType === "selection"}
        title={formatTitle(t.selection, "V")}
        data-testid="desktop-toolbar-selection"
        onClick={(event) =>
          selectAndClose(
            activeToolType === "selection" && event.detail > 0
              ? "lasso"
              : "selection",
          )
        }
      >
        {toolSelectIcon}
      </button>

      <button
        type="button"
        className="desktop-canvas-toolbar__btn"
        aria-label={t.hand}
        aria-pressed={activeToolType === "hand"}
        title={formatTitle(t.hand, "H")}
        data-testid="desktop-toolbar-hand"
        onClick={() => selectAndClose("hand")}
      >
        {toolHandIcon}
      </button>

      <span className="desktop-canvas-toolbar__divider" aria-hidden="true" />

      <div
        className={[
          "desktop-canvas-toolbar__group",
          shapeGroupActive ? "desktop-canvas-toolbar__group--active" : "",
          openMenu === "shapes" ? "desktop-canvas-toolbar__group--open" : "",
        ]
          .filter(Boolean)
          .join(" ")}
      >
        <button
          type="button"
          className="desktop-canvas-toolbar__btn desktop-canvas-toolbar__group-main"
          aria-label={currentShapeItem.label}
          aria-pressed={shapeGroupActive}
          title={formatTitle(currentShapeItem.label, currentShapeItem.shortcut)}
          data-testid="desktop-toolbar-shape-active"
          onClick={() => selectAndClose(currentShapeItem.type)}
          onContextMenu={(event) => {
            event.preventDefault();
            setOpenMenu((current) => (current === "shapes" ? null : "shapes"));
          }}
        >
          {currentShapeItem.icon}
        </button>
        <button
          type="button"
          className="desktop-canvas-toolbar__group-caret"
          aria-label={t.shapes}
          aria-haspopup="menu"
          aria-expanded={openMenu === "shapes"}
          title={t.shapes}
          data-testid="desktop-toolbar-shapes-toggle"
          onClick={() =>
            setOpenMenu((current) => (current === "shapes" ? null : "shapes"))
          }
        >
          {toolbarCaretIcon}
        </button>

        {openMenu === "shapes" && (
          <div
            className="desktop-canvas-toolbar__popover"
            role="menu"
            aria-label={t.shapes}
          >
            {shapeItems.map((item) => {
              const selected = activeToolType === item.type;
              return (
                <button
                  key={item.type}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  className={[
                    "desktop-canvas-toolbar__menu-item",
                    selected
                      ? "desktop-canvas-toolbar__menu-item--selected"
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  data-testid={`desktop-toolbar-shape-${item.type}`}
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
          </div>
        )}
      </div>

      <button
        type="button"
        className="desktop-canvas-toolbar__btn"
        aria-label={t.freedraw}
        aria-pressed={activeToolType === "freedraw"}
        title={formatTitle(t.freedraw, "P")}
        data-testid="desktop-toolbar-freedraw"
        onClick={() => selectAndClose("freedraw")}
      >
        {toolFreedrawIcon}
      </button>

      <button
        type="button"
        className="desktop-canvas-toolbar__btn"
        aria-label={t.text}
        aria-pressed={activeToolType === "text"}
        title={formatTitle(t.text, "T")}
        data-testid="desktop-toolbar-text"
        onClick={() => selectAndClose("text")}
      >
        {toolTextIcon}
      </button>

      <button
        type="button"
        className="desktop-canvas-toolbar__btn"
        aria-label={t.eraser}
        aria-pressed={activeToolType === "eraser"}
        title={formatTitle(t.eraser, "E")}
        data-testid="desktop-toolbar-eraser"
        onClick={() => selectAndClose("eraser")}
      >
        {toolEraserIcon}
      </button>

      <span className="desktop-canvas-toolbar__divider" aria-hidden="true" />

      <div className="desktop-canvas-toolbar__more-wrap">
        <button
          type="button"
          className={[
            "desktop-canvas-toolbar__btn",
            "desktop-canvas-toolbar__more-trigger",
            toolLocked ? "desktop-canvas-toolbar__more-trigger--locked" : "",
          ]
            .filter(Boolean)
            .join(" ")}
          aria-label={activeExtraItem ? activeExtraItem.label : t.moreTools}
          aria-haspopup="menu"
          aria-expanded={openMenu === "more"}
          aria-pressed={Boolean(activeExtraItem)}
          title={
            activeExtraItem
              ? formatTitle(activeExtraItem.label, activeExtraItem.shortcut)
              : t.moreTools
          }
          data-testid="desktop-toolbar-more-toggle"
          onClick={() =>
            setOpenMenu((current) => (current === "more" ? null : "more"))
          }
        >
          {activeExtraItem ? activeExtraItem.icon : toolMoreIcon}
        </button>

        {openMenu === "more" && (
          <div
            className="desktop-canvas-toolbar__popover desktop-canvas-toolbar__popover--align-end"
            role="menu"
            aria-label={t.moreTools}
          >
            {moreTools?.(() => setOpenMenu(null))}
            {extraItems.map((item) => {
              const selected = activeToolType === item.type;
              return (
                <button
                  key={item.type}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  className={[
                    "desktop-canvas-toolbar__menu-item",
                    selected
                      ? "desktop-canvas-toolbar__menu-item--selected"
                      : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  data-testid={`desktop-toolbar-extra-${item.type}`}
                  onPointerDown={
                    item.type === "stickynote"
                      ? (event) => onStickyNotePointerDown(event.nativeEvent)
                      : undefined
                  }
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

            <div
              className="desktop-canvas-toolbar__menu-sep"
              role="separator"
            />

            <button
              type="button"
              role="menuitem"
              className="desktop-canvas-toolbar__menu-item"
              data-testid="desktop-toolbar-mermaid"
              onClick={() => {
                setOpenMenu(null);
                onOpenMermaidDialog();
              }}
            >
              <span className="desktop-canvas-toolbar__menu-icon">
                {toolMermaidIcon}
              </span>
              <span className="desktop-canvas-toolbar__menu-label">
                {t.mermaid}
              </span>
            </button>

            <div
              className="desktop-canvas-toolbar__menu-sep"
              role="separator"
            />

            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={toolLocked}
              className={[
                "desktop-canvas-toolbar__menu-item",
                toolLocked ? "desktop-canvas-toolbar__menu-item--selected" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              data-testid="desktop-toolbar-lock"
              onClick={() => {
                onToggleToolLock();
                setOpenMenu(null);
              }}
            >
              <span className="desktop-canvas-toolbar__menu-icon">
                {toolLockIcon}
              </span>
              <span className="desktop-canvas-toolbar__menu-label">
                {t.lockTool}
              </span>
              {toolLocked ? (
                <span
                  className="desktop-canvas-toolbar__menu-check"
                  aria-hidden="true"
                >
                  {checkIcon}
                </span>
              ) : (
                <kbd className="desktop-canvas-toolbar__menu-shortcut">Q</kbd>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
