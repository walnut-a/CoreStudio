import type { ImageRecordMap } from "../client/types";
import type { PreviewTarget } from "../workspace/SplitPaneViewer";

// Display names only. Keep file names, prompt text and preview targets intact.
export function paneTitles(targets: PreviewTarget[], records: ImageRecordMap) {
  const labels = targets.map(target => {
    if (target.kind !== "image" || target.source !== "canvas") return target.title;
    const record = records[target.fileId];
    const name = record?.fileName?.trim();
    if (name && !/^[a-f\d-]{20,}(?:\.\w+)?$/i.test(name)) return name;
    const prompt = record?.prompt?.trim().replace(/\s+/g, " ");
    if (!prompt) return /^图片 [a-f\d]{6}$/i.test(target.title) ? "参考图" : target.title;
    const first = prompt.split(/[，。；！？,;!?]/u).find(part => part.trim().length > 3)?.trim() || prompt;
    const short = first.replace(/^(?:请)?(?:生成|设计|绘制)?(?:一台|一款|一张|一个)/u, "") || first;
    const chars = Array.from(short);
    return chars.length > 18 ? chars.slice(0, 18).join("") + "…" : short;
  });
  const counts = new Map<string, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  const seen = new Map<string, number>();
  return labels.map(label => {
    if (counts.get(label) === 1 && label !== "参考图") return label;
    const index = (seen.get(label) ?? 0) + 1;
    seen.set(label, index);
    return `${label} · ${String(index).padStart(2, "0")}`;
  });
}
