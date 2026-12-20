import { isHtmlFile } from "./htmlPresentation";
import { IMAGE_FILE_EXTENSIONS } from "./imageFormatProtocol";
import {
  previewKindForFile,
  type CanvasFilePreviewKind,
} from "./projectDocumentAsset";

export type SourceKind = CanvasFilePreviewKind | "image" | "html";
export type SourceStatus =
  | "ready"
  | "missing"
  | "offline"
  | "denied"
  | "unbound";
export type SourceChange = "added" | "modified";
export type DirectoryRules = {
  recursive: boolean;
  all: boolean;
  includeTypes: string;
  excludeTypes: string;
  includePaths: string;
  excludePaths: string;
};
export const defaultDirectoryRules: DirectoryRules = {
  recursive: true,
  all: false,
  includeTypes: "",
  excludeTypes: "",
  includePaths: "",
  excludePaths: "",
};

export interface LinkedRoot {
  id: string;
  name: string;
  path?: string;
  linked: boolean;
  paused: boolean;
  status: SourceStatus;
  rules: DirectoryRules;
  singleFile?: boolean;
}
export interface LinkedFile {
  id: string;
  rootId: string;
  relative: string;
  kind: SourceKind;
  size: number;
  modifiedAt: number;
  revision: string;
  listed: boolean;
  pinned: boolean;
  status: SourceStatus;
  change?: SourceChange;
  changedAt?: number;
}
export interface LinkedFolder {
  rootId: string;
  relative: string;
}
export interface LinkedDirectorySnapshot {
  roots: LinkedRoot[];
  files: LinkedFile[];
  folders: LinkedFolder[];
}
export type DirectoryOptions = {
  name?: string;
  paused?: boolean;
  rules?: Partial<DirectoryRules>;
};
export type LinkedDirectoryAction =
  | { type: "load" | "link" }
  | { type: "rescan"; rootId?: string }
  | { type: "configure"; rootId: string; options: DirectoryOptions }
  | { type: "unlink" | "relocate"; rootId: string }
  | { type: "read"; ids?: string[]; revisions?: Record<string, string> }
  | { type: "pin"; ids: string[] }
  | { type: "replace"; id: string };
export type LinkedDirectoryResult = LinkedDirectorySnapshot & {
  chosenId?: string;
};
export type CollectedFile =
  | { kind: "image"; fileId: string }
  | { kind: "html" | "document"; asset: string; needsNetwork?: boolean };
export type SourceAccessAction =
  | "thumbnail"
  | "read"
  | "read-text"
  | "url"
  | "reveal"
  | "open"
  | "image";
export const linkedAsset = (id: string) => "linked_" + id;
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const isSourceId = (id: unknown): id is string =>
  typeof id === "string" && idPattern.test(id);
export const sourceIdFromAsset = (asset: string) => {
  const value = asset.startsWith("linked_") ? asset.slice(7) : null;
  return isSourceId(value) ? value : null;
};
const prefix = "https://source.corestudio.invalid/";
export const sourceLink = (id: string) => prefix + id;
export function sourceIdFromLink(link?: string | null) {
  const value = link?.startsWith(prefix) ? link.slice(prefix.length) : null;
  return isSourceId(value) ? value : null;
}
export const sourceName = (file: Pick<LinkedFile, "relative">) =>
  file.relative.split("/").at(-1)!;
export function sourceKind(name: string): SourceKind {
  if (isHtmlFile(name)) return "html";
  const ext = name.split(".").pop()?.toLowerCase();
  return IMAGE_FILE_EXTENSIONS.some((e) => e === ext)
    ? "image"
    : previewKindForFile(name);
}
export const linkedDragType = "application/x-corestudio-linked-files";
