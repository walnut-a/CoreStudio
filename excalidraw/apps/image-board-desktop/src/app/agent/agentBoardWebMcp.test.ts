import { describe, expect, it, vi } from "vitest";
import type { ExcalidrawElement } from "@excalidraw/element/types";

import { PRESENTATION_LINK_PREFIX } from "../../shared/htmlPresentation";
import { documentLink, noteLink } from "../../shared/projectDocumentAsset";
import {
  createAgentBoardWebMcpToolDefinitions,
  type AgentBoardWebMcpState,
} from "./agentBoardWebMcp";

const makeElement = (overrides: Record<string, unknown>) =>
  ({
    id: "el-1",
    type: "rectangle",
    isDeleted: false,
    link: null,
    ...overrides,
  }) as unknown as ExcalidrawElement;

describe("agentBoardWebMcp", () => {
  it("counts HTML presentations, Markdown cards, documents, frames, images, text, and shapes accurately", async () => {
    const elements: ExcalidrawElement[] = [
      makeElement({ id: "img-1", type: "image", fileId: "file-img-1" }),
      makeElement({ id: "txt-1", type: "text" }),
      makeElement({
        id: "html-1",
        type: "embeddable",
        link: `${PRESENTATION_LINK_PREFIX}presentation-12345678-1234-1234-1234-123456789abc.html`,
      }),
      makeElement({
        id: "md-1",
        type: "embeddable",
        link: noteLink,
        customData: { markdown: "# Spec" },
      }),
      makeElement({
        id: "doc-1",
        type: "embeddable",
        link: documentLink("files/12345678-1234-1234-1234-123456789abc/spec.pdf"),
      }),
      makeElement({ id: "frame-1", type: "frame" }),
      makeElement({ id: "rect-1", type: "rectangle" }),
      makeElement({ id: "deleted-1", type: "rectangle", isDeleted: true }),
    ];

    const state: AgentBoardWebMcpState = {
      isAgentBoardRoute: true,
      stableBoardId: "board-1",
      integrationStatus: {
        state: "ready",
        appVersion: "1.0.0",
        integrationVersion: "31",
        bridgeProtocolVersion: 7,
        actorClaimed: true,
        projectName: "Demo",
        issues: [],
      },
      projectRoomReady: true,
      refreshRequired: false,
      project: {
        projectPath: "/tmp/demo",
        project: {
          formatVersion: 2,
          appVersion: "1.0.0",
          projectId: "proj-1",
          name: "Demo",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
          sceneFile: "scene.excalidraw.json",
          imageRecordsFile: "image-records.json",
          assetsDir: "assets",
          exportsDir: "exports",
          agentAccess: { enabled: true, token: "tok" },
        },
        sceneJson: "{}",
        imageRecords: {},
      },
      scene: {
        elements,
        appState: {
          selectedElementIds: {
            "html-1": true,
            "md-1": true,
            "img-1": true,
          },
        },
      },
      editorReady: true,
    };

    const tools = createAgentBoardWebMcpToolDefinitions({
      getState: () => state,
      locateElement: vi.fn(),
      selectElements: vi.fn(),
    });
    const summaryTool = tools.find(
      (tool) => tool.name === "corestudio_get_canvas_summary",
    );
    const selectionTool = tools.find(
      (tool) => tool.name === "corestudio_get_selection",
    );
    expect(summaryTool).toBeDefined();
    expect(selectionTool).toBeDefined();

    const summary = (await summaryTool!.execute({})) as {
      elements: Record<string, number>;
      selection: Record<string, number>;
    };
    expect(summary.elements).toEqual({
      total: 7,
      images: 1,
      text: 1,
      htmlPresentations: 1,
      markdownCards: 1,
      documents: 1,
      frames: 1,
      shapes: 1,
    });
    expect(summary.selection).toEqual({
      elements: 3,
      images: 1,
      text: 0,
      htmlPresentations: 1,
      markdownCards: 1,
      documents: 0,
      frames: 0,
      shapes: 0,
    });

    const selection = (await selectionTool!.execute({})) as {
      selected: boolean;
      counts: Record<string, number>;
      fileIds: string[];
    };
    expect(selection.selected).toBe(true);
    expect(selection.fileIds).toEqual(["file-img-1"]);
    expect(selection.counts.htmlPresentations).toBe(1);
    expect(selection.counts.markdownCards).toBe(1);
  });
});
