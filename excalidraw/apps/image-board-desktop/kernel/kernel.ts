import { AssetPipeline, type RenditionGenerator } from "./assetPipeline";
import { DeliveryEngine } from "./deliveryEngine";
import { LinkedDirectoryEngine } from "./linkedDirectoryEngine";
import { ProjectStore } from "./projectStore";
import { RoomHub } from "./roomHub";

export interface CoreStudioKernelOptions {
  settingsDir: string;
  persistDebounceMs?: number;
  renditionGenerator?: RenditionGenerator;
  renderPreviewPng?: (input: {
    projectId: string;
    diagramId?: string;
    maxDimension: number;
  }) => Promise<{ png: Buffer; width: number; height: number } | null>;
}

/**
 * Pure Node/TS CoreStudio v2 Kernel (zero Electron / GUI dependencies).
 * Lifecycle is owned by the host (Desktop App opens it on ready, closes it on quit).
 */
export class CoreStudioKernel {
  public readonly settingsDir: string;
  public readonly store: ProjectStore;
  public readonly rooms: RoomHub;
  public readonly assets: AssetPipeline;
  public readonly linkedDirs: LinkedDirectoryEngine;
  public readonly delivery: DeliveryEngine;
  public readonly renderPreviewPng?: CoreStudioKernelOptions["renderPreviewPng"];

  constructor(options: CoreStudioKernelOptions) {
    this.settingsDir = options.settingsDir;
    this.store = new ProjectStore(options.settingsDir);
    this.rooms = new RoomHub(this.store, {
      persistDebounceMs: options.persistDebounceMs,
    });
    this.assets = new AssetPipeline(options.renditionGenerator);
    this.linkedDirs = new LinkedDirectoryEngine(options.settingsDir);
    this.delivery = new DeliveryEngine(this.assets, this.linkedDirs);
    this.renderPreviewPng = options.renderPreviewPng;
  }

  public async close(reason = "kernel-closed"): Promise<void> {
    await this.rooms.closeAll(reason);
  }
}
