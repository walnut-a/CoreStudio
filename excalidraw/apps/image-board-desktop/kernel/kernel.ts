import { ExternalImageIntake, type DecodeImage } from "./externalImageIntake";
import { AssetPipeline, type RenditionGenerator } from "./assetPipeline";
import { DeliveryEngine } from "./deliveryEngine";
import { GenerationEngine, type GenerationRunner } from "./generation/engine";
import { LinkedDirectoryEngine } from "./linkedDirectoryEngine";
import type { DiagramSource, PreviewRequest, SceneElement } from "./types";
import { ProjectStore } from "./projectStore";
import { BoardSessions } from "./boardSessions";
import { WorkspaceMigration } from "./workspaceMigration";
import { WorkspaceManager } from "./workspace";
import { RoomHub } from "./roomHub";

export interface CoreStudioKernelOptions {
  settingsDir: string;
  persistDebounceMs?: number;
  renditionGenerator?: RenditionGenerator;
  decodeExternalImage?: DecodeImage;
  generationRunner?: GenerationRunner;
  convertDiagram?: (source: DiagramSource) => Promise<SceneElement[]>;
  renderPreviewPng?: (input: PreviewRequest) => Promise<{ png: Buffer; width: number; height: number } | null>;
}

/**
 * Pure Node/TS CoreStudio v2 Kernel (zero Electron / GUI dependencies).
 * Lifecycle is owned by the host (Desktop App opens it on ready, closes it on quit).
 */
export class CoreStudioKernel {
  public readonly settingsDir: string;
  public readonly store: ProjectStore;
  public readonly rooms: RoomHub;
  public readonly sessions=new BoardSessions();
  public room(id:string){return this.rooms.get(id)??this.workspaces.room(id);}
  public readonly migration: WorkspaceMigration;
  public readonly workspaces: WorkspaceManager;
  public readonly intake: ExternalImageIntake;
  public readonly assets: AssetPipeline;
  public readonly linkedDirs: LinkedDirectoryEngine;
  public readonly delivery: DeliveryEngine;
  public readonly generation: GenerationEngine;
  public readonly renderPreviewPng?: CoreStudioKernelOptions["renderPreviewPng"];

  constructor(options: CoreStudioKernelOptions) {
    this.settingsDir = options.settingsDir;
    this.workspaces = new WorkspaceManager(options.persistDebounceMs, options.settingsDir);
    this.store = new ProjectStore(options.settingsDir);
    this.migration=new WorkspaceMigration(this.store);
    this.intake = new ExternalImageIntake(options.decodeExternalImage);
    this.rooms = new RoomHub(this.store, {
      persistDebounceMs: options.persistDebounceMs,
      afterOpen: room => this.intake.attach(room),
      beforeClose: (room) => {
        this.generation.closeRoom(room);
        this.linkedDirs.forget(room.projectPath);
      },
    });
    this.assets = new AssetPipeline(options.renditionGenerator);
    this.linkedDirs = new LinkedDirectoryEngine(options.settingsDir);
    this.delivery = new DeliveryEngine(this.assets, this.linkedDirs, options.convertDiagram);
    this.generation = new GenerationEngine(options.settingsDir, this.assets, {
      runner: options.generationRunner,
    });
    this.renderPreviewPng = options.renderPreviewPng;
  }

  public async close(reason = "kernel-closed"): Promise<void> {
    await Promise.all([this.rooms.closeAll(reason), this.workspaces.closeAll(reason)]);
  }
}
