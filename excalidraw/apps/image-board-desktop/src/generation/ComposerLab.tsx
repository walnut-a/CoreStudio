import React, { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { GenerationComposer, type ComposerDraft, type GenerationComposerProps } from "./GenerationComposer";
import "../styles/designTokens.css";
import "../styles/dialogPrimitives.css";
import "../shell/App.css";

const images = Object.fromEntries([1, 2, 3, 4].map(n => [`img${n}`, {
  fileId: `img${n}`, fileName: `参考图 ${n}`, createdAt: "2026-01-01", width: 100, height: 100,
  assetPath: "", mimeType: "image/svg+xml",
}]));
const fixture = {
  fetchAssetBlob: async (_project: string, id: string) => ({ blob: new Blob([
    `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="hsl(${Number(id.slice(-1))*80} 45% 65%)"/></svg>`,
  ], { type: "image/svg+xml" }) }),
  uploadImageBlob: async () => images.img4,
} as unknown as GenerationComposerProps["client"];
const noop = () => {};
function Lab() {
  const [theme, setTheme] = useState("light");
  const [scenario, setScenario] = useState("空白");
  const [width, setWidth] = useState(480);
  const draft = useRef<ComposerDraft | undefined>(undefined);
  const count = scenario === "单图" ? 1 : scenario === "三图" || scenario === "上限" ? 3 : 0;
  return <div className="image-board-app" data-theme={theme} style={{ display: "block", background: "var(--workspace-desk)", height: "100vh" }}>
    <button onClick={() => setTheme(theme === "light" ? "dark" : "light")}>主题</button>
    {[360, 480, 640].map(n => <button key={n} onClick={() => setWidth(n)}>{n}</button>)}
    {["空白", "长文", "单图", "三图", "上限", "待确认"].map(name => <button key={name} onClick={() => { draft.current = undefined; setScenario(name); }}>{name}</button>)}
    <div style={{ position: "relative", width, height: "90vh", margin: "auto" }}>
      <GenerationComposer key={scenario} open isDesktop onClose={noop} draft={draft} client={fixture} projectId="lab" imageRecords={images}
        selectedImages={new Map(scenario === "待确认" || scenario === "上限" ? [["img4", undefined]] : [])}
        providerConfig={{ defaultProvider: "gemini", providers: [{ provider: "gemini", label: "Gemini", hasApiKey: true, apiKeyPreview: "", customModels: [], model: "lab",
          models: [{ id: "lab", label: "Studio Image Model", supportsReferenceImages: true, maxReferenceImageCount: 3, maxImageCount: 1, aspectRatios: ["auto", "1:1", "16:9"], resolutions: ["1K", "2K"] }] }] }}
        reuseDraft={{ seq: 1, prompt: scenario === "长文" ? "柔和的自然光，磨砂铝合金外壳。".repeat(45) : count ? "保留轮廓，探索不同材质。" : "", referenceFileIds: Object.keys(images).slice(0, count) }}
        jobs={[]} onStartGeneration={async () => { throw new Error("Lab 不会发送生成请求"); }} onCancelJob={async () => {}} onRetryJob={async () => {}} onLocateElement={noop} onOpenSettings={noop} />
    </div>
  </div>;
}
if (import.meta.env.DEV) createRoot(document.getElementById("root")!).render(<Lab />);
