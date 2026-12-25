# Artifact Engine

在指定区域运行一份已经授权的 HTML。引擎不读项目目录，不依赖 Excalidraw、CoreStudio 或 Electron。当前提供 TypeScript 源码入口，供工作区内的 Vite / esbuild 打包。

| 导入入口 | 使用位置 |
| --- | --- |
| `@corestudio/artifact-engine` | 浏览器。调用 `mount(target, options)`，返回管理视口、输入、重载与销毁的 Viewer |
| `@corestudio/artifact-engine/react` | React 容器。使用 `ArtifactViewer`，传入相同的 options |
| `@corestudio/artifact-engine/runtime` | 将手势脚本附加到受限的预览响应。保留 v1 消息名以兼容原宿主 |
| `@corestudio/artifact-engine/server` | Node 宿主。按宿主规则解析 HTML / CSS 引用，提供预览响应头和兼容脚本 |

## 使用

从本包目录运行。工作区依赖在 `excalidraw/` 安装一次。

```sh
corepack yarn build
corepack yarn test
corepack yarn test:browser
corepack yarn playground
```

前三条分别检查独立类型与构建边界、单元测试、后台 Chrome。最后一条启动本地 [Playground](http://127.0.0.1:5199/)，手动停止即可。它只提供内置样例，不加载桌面数据。

最小宿主见 [playground/main.ts](playground/main.ts)，接口见 [contracts.ts](src/contracts.ts)。宿主为 Viewer 提供有尺寸的容器和 iframe 样式，负责为每次放置提供隔离的预览地址，并在服务端应用响应策略。只把独立、受控的预览来源标为 `dedicated`。普通受限地址使用 `opaque`。不要把项目令牌或任意本地路径交给页面。

- React 宿主保持 `host` 对象和放置标识稳定。改标题、宽度、输入模式不重建 iframe。切换来源、重新加载、卸载时旧地址会释放，取消后迟到的结果也会释放。
- `loaded` 表示文档加载事件。页面内部脚本是否正确、资源是否齐全需要另行判断。
- 一个窗口内按消息来源分发事件。宿主自行检查焦点、命中位置、工具和权限，再决定是否操作画布。
- `build` 检查各入口的本地依赖图和外部导入，并输出到 `dist/`。浏览器入口不允许引入服务端依赖。React 入口只额外使用 React。

[设计、迁移和验收记录](../../../docs/plan/2026-12-25-artifact-engine.md)
