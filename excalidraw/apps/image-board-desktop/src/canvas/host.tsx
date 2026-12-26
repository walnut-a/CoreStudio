import React, { lazy, useEffect, type RefObject } from "react";
import { readItems, type LayoutEdit, type SceneChange, type SceneItem } from "../../kernel/sceneModel";
import type { ArtifactHost } from "@corestudio/artifact-engine";
import { previewHost } from "../client/artifactHost";
import type { KernelHttpClient } from "../client/kernelClient";
import type {
  ClientViewportState,
  LinkedDirectorySnapshot,
  ImageRecord,
  ProjectSnapshotPayload,
} from "../client/types";

export type LocateTarget = { elementId?: string; fileId?: string; force?: boolean };

// Pointer moves and native history stay inside the surface. Selection and viewport
// changes flow back as events, including changes initiated by the user.
export interface LivePresentation {
  surface: HTMLElement;
  reload(): void;
  release(): void;
}

export interface CanvasHost {
  present?(elementId: string, onExit: () => void): LivePresentation | undefined;
  focus(): void;
  fit(): void;
  locate(target: LocateTarget): void;
  place(input: string[] | "pick" | "paste"): Promise<boolean>;
  exportImage?(): void;
  toggleGrid?(): void;
  showHelp?(): void;
}

export interface CanvasSurfaceProps {
  client: KernelHttpClient;
  snapshot: ProjectSnapshotPayload;
  linked: LinkedDirectorySnapshot;
  theme: "light" | "dark";
  appRootRef: RefObject<HTMLElement | null>;
  wheelZoomSensitivity?: number;
  remoteSceneVersion: number;
  readOnly?: boolean;
  hostRef: RefObject<CanvasHost | null>;
  composerOpen?: boolean;
  shapeInspectorHost: HTMLDivElement | null;
  onImageRecordAdded?: (record: ImageRecord) => void;
  onCroppingChange?: (cropping: boolean) => void;
  onToggleComposer?: () => void;
  referenceHandle?: React.ReactNode;
  imageInfo: React.ReactNode;
  stylePopover: React.ReactNode;
  onSceneChange: (change: SceneChange) => void;
  onEditEnd: () => void;
  onRestoreFailure: () => void;
  onViewportChange: (viewport: ClientViewportState) => void;
  onSelectionChange?: (selectedIds: string[]) => void;
  onQuickLookElements?: (elementIds: string[]) => void;
  onCopyReference: (text: string) => void;
  onSplitElements?: (elementIds: string[], below?: boolean) => void;
  onNotice?: (message: string) => void;
}

type CanvasProps = CanvasSurfaceProps & { locateSignal: LocateTarget | null };

type Tool = "toggleGrid" | "exportImage" | "showHelp";
function bindCanvas(load: () => Promise<React.ComponentType<CanvasSurfaceProps>>, tools: readonly Tool[] = []) {
  const Canvas = lazy(async () => {
    const Surface = await load();
    // Handle navigation only after the lazy surface has attached its command ref.
    function MountedCanvas({ locateSignal, ...props }: CanvasProps) {
      const { hostRef } = props;
      useEffect(() => {
        if (locateSignal) hostRef.current?.locate(locateSignal);
      }, [hostRef, locateSignal]);
      return <Surface {...props} />;
    }
    return { default: MountedCanvas };
  });
  return Object.assign(Canvas, { supports: (tool: Tool) => tools.includes(tool) });
}

export type LayoutSurfaceProps = Pick<
  CanvasSurfaceProps,
  "hostRef" | "theme" | "readOnly" | "onSelectionChange" | "onViewportChange" | "onEditEnd" | "onNotice"
> & {
  items: readonly SceneItem[];
  artifacts: ArtifactHost;
  onLayout: (edits: readonly LayoutEdit[]) => void;
};

// Only pass the projection to a partial renderer. In particular, do not expose
// the native snapshot or the complete-scene writer through a props spread.
export function bindLayoutCanvas(load: () => Promise<React.ComponentType<LayoutSurfaceProps>>) {
  return bindCanvas(async () => {
    const Surface = await load();
    return function LayoutCanvas(props: CanvasSurfaceProps) {
      const { scene, projectId } = props.snapshot;
      const artifacts = React.useMemo(() => previewHost(props.client, projectId, true), [props.client, projectId]);
      const items = React.useMemo(() => readItems(scene.elements), [scene]);
      return (
        <Surface
          hostRef={props.hostRef}
          artifacts={artifacts}
          items={items}
          theme={props.theme}
          readOnly={props.readOnly}
          onViewportChange={props.onViewportChange}
          onSelectionChange={props.onSelectionChange}
          onEditEnd={props.onEditEnd}
          onNotice={props.onNotice}
          onLayout={(edits) => {
            if (props.readOnly) return;
            try {
              props.onSceneChange({ kind: "layout", items: edits });
            } catch (error) {
              if (!props.onNotice) throw error;
              props.onNotice(error instanceof Error ? error.message : String(error));
            }
          }}
        />
      );
    };
  });
}

// Single production binding. No runtime switch or Lab dependency.
export const WorkbenchCanvas = bindCanvas(
  async () => (await import("./CanvasAdapter")).CanvasAdapter,
  ["toggleGrid", "exportImage", "showHelp"],
);
