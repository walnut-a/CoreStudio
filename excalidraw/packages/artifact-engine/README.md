# Artifact Engine

在指定区域运行一份已经授权的 HTML。引擎不读项目目录，不依赖 Excalidraw、CoreStudio 或 Electron。当前提供 TypeScript 源码入口，供工作区内的 Vite / esbuild 打包。

| 导入入口 | 使用位置 |
| --- | --- |
| `@corestudio/artifact-engine` | 浏览器。调用 `mount(target, options)`，返回管理视口、输入、重载与销毁的 Viewer |
| `@corestudio/artifact-engine/react` | React 容器。使用 `ArtifactViewer`，传入相同的 options |
| `@corestudio/artifact-engine/runtime` | 将手势脚本附加到受限的预览响应。保留 v1 消息名以兼容原宿主 |
| `@corestudio/artifact-engine/server` | Node 宿主。按宿主规则解析 HTML / CSS 引用，提供预览响应头和兼容脚本 |
| `@corestudio/artifact-engine/compiler` | Node 宿主可选。检查显式提供的文件，转换静态模块和独立 React 组件。目前只在 Playground 使用 |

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

## 可选编译入口

宿主先确认允许读取哪些文件，再把相对路径和文本传给引擎。只给一个 HTML 文件时，缺失的依赖会列入诊断，引擎不会去同级目录找文件。普通 HTML 可以继续直接使用原来的 Viewer。

```ts
import { prepareArtifact } from "@corestudio/artifact-engine/compiler";

const result = await prepareArtifact({
  entry: "index.html",
  files: new Map([
    ["index.html", '<h1></h1><script type="module" src="./main.js"></script>'],
    ["main.js", 'import item from "./data.json"; document.querySelector("h1").textContent = item.name;'],
    ["data.json", '{"name":"松石绿"}'],
  ]),
});
```

- 入口在虚拟根目录。HTML 支持一个内联或本地的模块入口。静态导入和再导出须写明相对路径与扩展名，支持 JS、MJS、TS、JSX、TSX 和默认导入的 JSON。动态导入、CommonJS、外链经典脚本、已有 import map 和任意 npm 包不在支持范围内。
- 独立 JSX / TSX 入口须默认导出组件。宿主通过第二个参数提供可信的 `reactRuntime`，仅暴露预设的 React、JSX runtime 与 React DOM client 接口。组装示例见 [samples.ts](playground/samples.ts)。不执行工程构建脚本，不做类型检查。
- 最多 64 份文本，每份 1 MiB、总计 4 MiB。可用 `assets` 声明最多 256 个由宿主独立提供的资源路径。预检覆盖 HTML 直接引用的图片和样式表，以及模块的静态依赖。运行时生成的 URL 和样式表内部引用仍由宿主控制。
- `dependencies` 列出发现的依赖。存在诊断时只返回清单和最多 16 条诊断，不返回可执行页面。成功时也要把 `html` 交给独立来源和受限响应策略，不能在宿主页面执行。静态检查无法保证导出匹配或运行成功。

默认转换器使用 esbuild。可用 Node 24 和单独安装的 `oxc-transform@0.164.0` 复现 Rust 实验。将下方目录替换成临时安装的实际位置。原生绑定只供开发者主动加载。

```sh
export NODE_PATH=/path/to/experiment/node_modules
corepack yarn build
ARTIFACT_TRANSFORM=oxc corepack yarn test:browser
corepack yarn benchmark:compiler
```

## M5 资源路径对照实验

[实验脚本](experiments/resource-path/run.mjs)使用现有 `localResourcePath` 作基准。Blood 和 Rust 只编译为临时 Wasm。测试包含输入与输出校验、单次加载、混合路径、峰值 RSS 和 20 个子模块的完整编译。实验文件不在引擎导出和构建入口内。

复测使用 Node 24、Blood 0.0.22、Rust 1.95.0 和已安装的 `wasm32-unknown-unknown` 目标。将 `BLOOD` 指向本地编译器，或在 PATH 提供 `blood`。默认复用 Rust 工具链的 `wasm-ld`，也可以通过 `BLOOD_WASM_LD` 指定。可省略 `--browser` 跳过后台 Chrome。

```sh
export BLOOD=/path/to/sdk/blood
export RUSTUP_TOOLCHAIN=1.95
corepack yarn benchmark:paths --browser
# 复用上节的可选 Oxc 环境
ARTIFACT_TRANSFORM=oxc corepack yarn benchmark:paths
```

默认构建和运行不需要以上两种语言的工具链。测量方法和选型见实施记录第 6.8 节。

[设计、迁移和验收记录](../../../docs/plan/2026-12-25-artifact-engine.md)
