import {
  defaultDirectoryRules,
  type LinkedRoot,
} from "../../../shared/linkedDirectories";
import type { Slide } from "../../components/PresentationDeck";
import type { BinaryFileData, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { FileId } from "@excalidraw/element/types";

export const images = {
  radio: new URL(
    "../../../../../../../website/assets/corestudio-canvas-result-rams-v2.webp",
    import.meta.url,
  ).href,
  t4: new URL(
    "../../../../../../../website/assets/dieter-rams-t4.webp",
    import.meta.url,
  ).href,
  tp1: new URL(
    "../../../../../../../website/assets/dieter-rams-tp1.webp",
    import.meta.url,
  ).href,
  sk4: new URL(
    "../../../../../../../website/assets/dieter-rams-sk4-v2.webp",
    import.meta.url,
  ).href,
  et66: new URL(
    "../../../../../../../website/assets/dieter-rams-et66-v2.webp",
    import.meta.url,
  ).href,
  lamp: new URL(
    "../../../../../../../website/assets/corestudio-canvas-result.webp",
    import.meta.url,
  ).href,
};
export type Source = "project" | "all" | "recent" | "samples" | "library";
export const sourceNames: Record<Source, string> = {
  project: "项目素材",
  all: "全部目录",
  recent: "最近更新",
  samples: "打样记录",
  library: "设计参考",
};
export const roots: LinkedRoot[] = (["samples", "library"] as const).map(
  (id) => ({
    id,
    name: sourceNames[id],
    status: "ready",
    rules: defaultDirectoryRules,
    linked: true,
    paused: false,
  }),
);

export type Material = Slide & {
  kind: "image" | "markdown" | "html";
  width: number;
  height: number;
  url?: string;
  sourceId: "project" | "samples" | "library";
  change?: "新增" | "修改";
};
function photo(
  id: keyof typeof images,
  name: string,
  width: number,
  height: number,
  sourceId: Material["sourceId"] = "project",
  change?: Material["change"],
): Material {
  return {
    id,
    kind: "image",
    asset: id,
    name,
    width,
    height,
    url: images[id],
    sourceId,
    source: sourceNames[sourceId] + " / " + name,
    change,
  };
}
function note(
  id: string,
  name: string,
  inline: string,
  sourceId: Material["sourceId"] = "project",
  change?: Material["change"],
): Material {
  return {
    id,
    kind: "markdown",
    name,
    asset: id,
    inline,
    width: 560,
    height: 390,
    sourceId,
    source: sourceNames[sourceId] + " / " + name,
    change,
  };
}
const materials: Material[] = [
  photo("radio", "桌面收音机 · 暖白.webp", 1536, 1024),
  photo("t4", "T4 便携收音机.webp", 720, 480),
  photo("tp1", "TP 1 结构参考.webp", 598, 720),
  {
    id: "deck",
    kind: "html",
    name: "设计评审.html",
    asset: "review-79283652-bc35-4b87-a24b-209bded00b91.html",
    width: 1280,
    height: 800,
    sourceId: "project",
    source: "项目素材 / 设计评审.html",
  },
  note(
    "brief",
    "设计手记.md",
    "# 桌面收音机\n\n保留机械调音时指尖能感到的阻尼。坐在书桌前，手不必离开桌面就能调节音量。\n\n## 需要试装\n\n- 右侧旋钮向内收 3 mm，给手指多留一点空间。\n- 下方两只旋钮采用不同直径，闭眼也能区分。\n- 在暖白和浅灰两组样件上对照指示灯的亮度。\n\n## 下一轮\n\n将旧样件与新样件摆在一起，检查网罩和外壳的接缝。",
  ),
  photo("sk4", "SK 4 结构图.webp", 720, 720, "library", "修改"),
  photo("et66", "ET 66 控制面板.webp", 488, 720, "library", "新增"),
  photo("lamp", "铝合金表面试样.webp", 1536, 1024, "samples", "新增"),
  note(
    "trial",
    "第二次试装.md",
    "# 第二次试装\n\n## 旋钮\n\n加深滚花后，指尖更容易带动旋钮。边缘仍有一点刮手。\n\n## 网罩\n\n清洁后近看仍能看到细小的接缝。下一次试装检查左侧卡扣。",
    "samples",
    "修改",
  ),
];
const lampNote = note(
  "lamp-note",
  "照明测试.md",
  "# 阅读灯\n\n用 3000 K 和 4000 K 两种色温测试漫反射。\n\n## 下一步\n\n观察灯罩内侧亮度是否均匀，检查坐姿下的眩光。",
);
export const byId = (id: string) =>
  materials.find((m) => m.id === id || m.asset === id);
// Each sample project owns its index, including files imported by Excalidraw.
export function createCatalog(project: string, files: BinaryFiles) {
  const reference = materials.filter((m) => m.sourceId !== "project");
  const items =
    project === "lamp"
      ? [
          photo("lamp", "阅读灯 · 拉丝铝.webp", 1536, 1024),
          lampNote,
          ...reference.filter((m) => m.id !== "lamp"),
        ]
      : [...materials];
  const known = new Map(
    items.flatMap(
      (m) =>
        [
          [m.id, m],
          [m.asset, m],
        ] as const,
    ),
  );
  const add = (m: Material, file?: BinaryFileData) => {
    items.unshift(m);
    known.set(m.id, m);
    known.set(m.asset, m);
    if (file) files[file.id] = file;
  };
  return { items, files, byId: (id: string) => known.get(id), add };
}
export type Catalog = ReturnType<typeof createCatalog>;
export const fileId = (id: string) => id as FileId;
export async function loadImages() {
  const files: BinaryFiles = {};
  await Promise.all(
    materials.map(async (item) => {
      if (!item.url) return;
      const response = await fetch(item.url);
      if (!response.ok) throw new Error(item.name);
      const blob = await response.blob();
      const dataURL = await new Promise<BinaryFileData["dataURL"]>(
        (resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () =>
            resolve(reader.result as BinaryFileData["dataURL"]);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        },
      );
      const id = fileId(item.id);
      files[id] = { id, mimeType: "image/webp", dataURL, created: Date.now() };
    }),
  );
  return files;
}
