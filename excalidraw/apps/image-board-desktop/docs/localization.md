# CoreStudio 多语言开发约定

CoreStudio 的工作台和画布共享界面语言。语言偏好保存在本机，不写入项目文件。本文覆盖渲染界面，不涉及系统原生菜单的翻译。

## 当前实现

- [uiTypes.ts](../src/ui/uiTypes.ts) 定义 `DesktopLocale`，支持 `zh-CN` 和 `en`。
- [copy.ts](../src/ui/copy.ts) 包含简体中文基线、`DesktopCopy` 和当前的 `copy`。英文词典 [copy.en.ts](../src/ui/copy.en.ts) 使用同一类型，选择英文时按需加载。
- [main.tsx](../src/main.tsx) 挂载前读取本机 `corestudio:locale`。读取或加载失败时仍能用中文进入工作台。
- [设置页](../src/ui/ApplicationSettingsDialog.tsx) 等待 `setActiveDesktopLocale` 完成后保存偏好。连续选择以最后一次为准。加载语言失败时保留原界面，本机写入失败时提示本次选择仅在当前会话生效。
- [App.tsx](../src/shell/App.tsx) 和 [CanvasAdapter.tsx](../src/canvas/CanvasAdapter.tsx) 通过 `useDesktopLocale()` 订阅语言。切换时保留画布实例、选区和预览状态。

## 新增功能时怎么做

1. 不要在组件、controller 或 Electron 菜单里直接写用户可见文案。
2. 在 `src/ui/copy.ts` 的对应功能命名空间添加中文 key。
3. 在 `src/ui/copy.en.ts` 的相同位置添加英文文案。
4. 组件通过 `copy.<feature>.<key>` 读取文案。带数量或参数的内容使用词典函数，不在组件里拼中文句子。
5. 日期、时间和排序使用当前语言。缓存目录名、生成历史等显示内容时，依赖项要包含当前语言或对应的翻译文案。
6. renderer / Electron 边界优先传稳定状态码、错误码和参数，最终在展示层翻译；不要把某一种语言的错误句子当协议。
7. Agent 原始回复、用户提示词和第三方 API 原始报错保持原文，只翻译 CoreStudio 自己控制的标签、状态和解释。

## 验证

在 `excalidraw/` 目录运行相关测试。桌面端类型检查共用仓库的 Vite、CSS 和窗口声明。

```bash
corepack yarn vitest run --maxWorkers=1 \
  apps/image-board-desktop/src/ui/ApplicationSettingsDialog.test.tsx \
  apps/image-board-desktop/src/workspace/WorkspaceManager.test.tsx \
  apps/image-board-desktop/src/workspace/workspace.test.tsx

cd apps/image-board-desktop
corepack yarn tsc --noEmit -p tsconfig.json
corepack yarn build
```

界面测试应至少覆盖一个中文断言和一个英文断言，并确认 Excalidraw 的 `langCode` 与 CoreStudio 当前 locale 一致。
