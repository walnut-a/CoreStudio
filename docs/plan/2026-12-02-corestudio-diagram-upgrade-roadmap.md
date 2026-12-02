# CoreStudio 讲解图增强与上游对齐实施计划

> 日期：2026-12-02
>
> 状态：3 个独立 PR 均已通过仓库检查并依次合入 main。
>
> 对应规格：[2026-12-02-corestudio-explanatory-diagrams-and-native-export.md](../spec/2026-12-02-corestudio-explanatory-diagrams-and-native-export.md)
>
> 基线核对：仓库 `HEAD` 为 `2f2a781e`（CoreStudio `1.1.63`），当前 Excalidraw 源码基线 `82d5847e57dcb6fb5982833ea9ec2137fe0b2bd5`（2026-11-12），`@excalidraw/mermaid-to-excalidraw` 已为最新 `3.6.0`。

## 执行原则（给后续执行 Agent 的硬约束）

1. **三件事必须分 3 个独立 PR / 分支顺序推进**，禁止把上游同步与新功能混在同一个 PR（遵循 `docs/doc/excalidraw-fork-maintenance.md`）。
2. **PR 2 与 PR 3 严禁修改 `excalidraw/packages/`**（除非遇到确实无宿主窄接入点的阻塞，需先向用户确认并登记到 `excalidraw/upstream-baseline.json`）。
3. **验证遵循 `AGENTS.md` 分级规范**：开发期用 L1 定向单测 + `corepack yarn test:typecheck`；每个 PR 收尾运行一次完整回归；涉及真实画布/导出/交互的验收必须走固定入口 `corepack yarn dev:desktop`（L3），严禁裸启动 Electron 或触碰正式版进程与用户数据。
4. **文档路径全部使用相对路径**，禁止写入本机绝对路径或临时目录路径。

---

## PR 1：Excalidraw 上游精准同步至 `4a12effe`（独立分支）

### 目标
将 `excalidraw/` 底座从 `82d5847e` 推进到 `4a12effe`（2026-11-30，共 22 条提交），获取折线箭头绑定、流程图快捷交互、Frame 大分组拖动/防散组、文字自动缩放与 SVG 导出字体内存泄漏修复。

### 明确边界
- **目标提交**：upstream `4a12effe`（完整 SHA 在 fetch 后写入 `targetSha`）。
- **必须跳过**：
  - `ea74995a`（2026-12-01，`Extended fonts support`，90 文件 +12.8k 行，涉及 `googleFonts.tsx` 与多处字体/剪贴板补丁冲突）；
  - `30a4c631` 及之后提交（2026-12-01 起，`Move to pnpm` 工具链迁移）。
- `@excalidraw/mermaid-to-excalidraw` 已为 `3.6.0`，本 PR 不做无关依赖升级。

### 执行步骤
- [x] 1.1 从最新 `main` 切出干净分支（如 `walnut/sync-excalidraw-4a12effe`），确认工作区干净。
- [x] 1.2 参考 `excalidraw/scripts/syncUpstream.mjs` 与 `docs/doc/excalidraw-fork-maintenance.md`，先将 `excalidraw/upstream-baseline.json` 的 `targetSha` 设为 `4a12effe` 完整 SHA 并执行只读 `corepack yarn upstream:check`，核对精确差异与冲突文件（预期仅轻触 `packages/excalidraw/components/App.tsx` 与 `HelpDialog.tsx`）。
- [x] 1.3 执行同步并仔细保留所有 `keep-core-patch` / `keep-support` 补丁组（重点复核 `file-replacement`、`host-ui-action-policy`、`inspector-integration`、`clipboard-and-images`、`trackpad-wheel-zoom`、`arrange-grid`、`self-hosted-font-policy`）。
- [x] 1.4 同步完成后将 `currentSha` 更新为目标完整 SHA，并同步更新 `docs/doc/excalidraw-fork-maintenance.md` 中滞后的基线记录与本轮排除 `ea74995a` / `30a4c631` 的观察说明。
- [x] 1.5 验证清单（PR 1 收尾）：
  - `corepack yarn vitest scripts/upstreamBaseline.test.ts apps/image-board-desktop/scripts/workspaceScope.test.ts apps/image-board-desktop/scripts/desktopDependencySecurity.test.ts --run`
  - `corepack yarn vitest packages/excalidraw/tests/corestudioCompatibility.test.tsx --run`
  - `corepack yarn test:typecheck`
  - `corepack yarn test:desktop:ci`（或 `corepack yarn test:desktop --run`）
  - `corepack yarn --cwd apps/image-board-desktop test:agent-integration`
  - `corepack yarn check:desktop-secrets --source --package-inputs`
  - `corepack yarn build:desktop` 与 `corepack yarn --cwd apps/image-board-desktop check:bundle-budget`
  - L3 固定 `corepack yarn dev:desktop` 冒烟验证：验证折线箭头绑定、Frame 内大分组拖动、文字自动缩放、以及 CoreStudio 既有右键/菜单/参考图/裁剪无回归，完成后使用固定清理入口并确认无残留进程。

---

## PR 2：Agent 讲解图闭环（`--format skeleton` + `--replace` + `read preview` + Skill）

> 前置条件：PR 1 合入 `main` 后从最新 `main` 切独立分支（如 `walnut/agent-explanatory-diagrams`）。全程不修改 `excalidraw/packages/`。

### 涉及主要模块
- 协议与路由：`excalidraw/apps/image-board-desktop/src/shared/agentBridgeTypes.ts`、`electron/agent/localBridgeServer.ts`、`electron/agent/agentWriteRequest.ts`
- CLI：`excalidraw/apps/image-board-desktop/electron/agent/cliRuntime.ts`、`docs/agent-cli-contract.md`
- 沙箱编译与预览：`excalidraw/apps/image-board-desktop/src/diagramWorkerMain.ts`、`electron/agent/agentDiagramRenderer.ts`、`electron/agent/agentReferenceImages.ts`、`electron/agent/readAgentProjectCommand.ts`
- 图表编译与写入准备：`excalidraw/apps/image-board-desktop/src/app/agent/agentDiagramCompiler.ts`、`src/app/agent/agentCommandWriteRuntime.ts`、`electron/agent/prepareAgentWriterCommand.ts`
- Skill 与官网单一来源：`docs/agent-integration/content.mjs`、`docs/agent-integration/generate.mjs` 及生成产物

### 执行步骤
- [x] 2.1 **沙箱 Worker 扩展（不依赖桌面标签）**：
  - 在 `src/diagramWorkerMain.ts` 新增 `__corestudioCompileSkeleton(skeletons, diagramId)`：校验白名单图元类型、写入 `customData.corestudioDiagram`（`format: "skeleton"`），调用 Excalidraw 官方 `convertToExcalidrawElements(..., { regenerateIds: true })` 返回原生元素。
  - 在 `src/diagramWorkerMain.ts`（或复用同一沙箱窗口契约）新增 `__corestudioRenderPreview(elements, files, options)`：调用公开 `exportScene({ type: "png" })` 渲染限幅 PNG 字节并返回。
- [x] 2.2 **`write diagram --format skeleton` 与已登记 `fileId` 引用**：
  - 扩展 `agentDiagramCompiler.ts`、`agentCommandWriteRuntime.ts`、`prepareAgentWriterCommand.ts`、`agentWriteRequest.ts`、`localBridgeServer.ts`、`cliRuntime.ts` 支持 `--format skeleton`。
  - 校验输入 JSON 结构、256 KiB 体积上限、500 元素上限、禁止非白名单图元（如 `embeddable`/`iframe`）与内联二进制；对 `type: "image"` 的 skeleton 校验 `fileId` 已存在于当前项目记录与资产（复用 `validateProjectRoomOperationAssets`）。
  - 保持 `--dry-run`、`--anchor`、`--request-id` 幂等与并发冲突语义一致。
- [x] 2.3 **`write diagram --replace <diagramId>`**：
  - 支持在同一次 Project Room `agent-writer` 操作中软删除该 `diagramId` 对应的旧活动元素并写入新元素，保持同一 `diagramId`、默认锚定原包围盒、支持单步撤销；找不到目标活动元素时返回明确错误。
  - 覆盖 `--dry-run` 与 `requestId` 指纹计算（将 `replaceDiagramId` 纳入请求指纹）。
- [x] 2.4 **`corestudio read preview`**：
  - 在 `agentBridgeTypes.ts`、`localBridgeServer.ts`、`readAgentProjectCommand.ts`、`cliRuntime.ts` 接入 `read preview`（支持 `--diagram-id`、`--selection`、`--element-ids` 三选一与 `--max-dimension`）。
  - 从 Project Room 权威场景筛出目标元素并加载关联图片资产，经沙箱渲染输出 PNG 到既有受控临时目录（随应用退出清理），返回路径、像素尺寸、元素数与包围盒；同步更新 `read capabilities`。
- [x] 2.5 **单一来源 Skill 与文档同步**：
  - 更新 `docs/agent-integration/content.mjs` 与 `excalidraw/apps/image-board-desktop/docs/agent-cli-contract.md`：写入 `mermaid` vs `skeleton` 选型原则、现代工程/产品制图风（`roughness: 0`、无衬线字、层级字号、克制色板、留白）约定、图文引线拆解 / 对比板 / 2×2 矩阵 / 时间线 / 思维导图的标准 `ExcalidrawElementSkeleton` 写法，以及「写入 → `read preview` 自检 → `--replace` 微调」闭环。
  - 运行 `node docs/agent-integration/generate.mjs` 并校验 `node docs/agent-integration/generate.mjs --check`。
- [x] 2.6 **测试与 L3 验收（PR 2 收尾）**：
  - TDD 补齐单测：compiler、worker bridge、write runtime、bridge route、CLI parser、replacement/undo 语义、非法类型与未登记 `fileId` 拒绝、`read preview` 目标筛选与限幅。
  - 补齐纯 Node 纵向集成测试（`test:agent-integration`）：真实 CLI → HTTP Bridge → Project Room → 临时项目磁盘，覆盖无桌面标签下的 `skeleton` 写入、引用已有图片 `fileId`、`--replace`、`--dry-run` 与 `read preview`。
  - 运行 `node docs/agent-integration/generate.mjs --check`、官网契约测试、`test:typecheck`、完整桌面测试、`check:desktop-secrets`、`build:desktop` 与 `check:bundle-budget`。
  - L3 固定 `corepack yarn dev:desktop` 验收：在临时测试项目中用真实 CLI 完成至少 1 张「围绕已有产品图的引线标注/多图对比讲解板」与 1 张「概念原理/时间线讲解图」，经 `read preview` 查看并使用 `--replace` 修订一次，确认桌面端与 Agent Board 均清晰显示、元素可手改、撤销有效；收尾清理精确开发实例。

---

## PR 3：桌面端非侵入式解锁原生导出（及底座能力评估）

> 前置条件：PR 2 合入 `main` 后从最新 `main` 切独立分支（如 `walnut/desktop-native-image-export`）。尽量保持 `excalidraw/packages/` 零新增补丁。

### 涉及主要模块
- `excalidraw/apps/image-board-desktop/src/app/App.tsx`（`UIOptions.canvasActions` 与导出前原图准备衔接）
- `excalidraw/apps/image-board-desktop/src/app/projectClipboardController.ts`（复用 `preparePngExportFiles` 思路抽取公共原图准备函数）
- `excalidraw/apps/image-board-desktop/src/app/components/ProjectMainMenu.tsx`（如菜单入口需要衔接）

### 执行步骤
- [x] 3.1 **核对原生 `ImageExportDialog` 接入缝**：检查 `App.tsx` 中 `canvasActions.saveAsImage` 打开后 Excalidraw 原生对话框的行为、CSP 兼容性、以及导出文件保存触发机制（浏览器下载或 Electron 保存对话框默认落入项目 `exports/`）。
- [x] 3.2 **原图清晰度保障**：在导出触发/准备阶段，复用现有项目原图读取逻辑将待导出元素涉及的图片替换为原图（不得把 320px 缩略图直接导出），同时避免把整张画布几百张未导出原图一次性塞进编辑器缓存。
- [x] 3.3 **验证导出策略**：确认既有的 `export-rendering-policy` 生效（隐藏 Frame 名称与边框线，保留 Frame 裁切），浅色/深色主题、含背景/透明背景、PNG 与 SVG 导出均正常。
- [x] 3.4 **底座能力轻量评估（文档记录决策，不强行塞入本 PR）**：评估 `TTDDialog`（桌面端原生 Mermaid 转图）与本地 `.excalidrawlib` 图形库持久化的 CSP/交互边界；若零侵入且成本极低可一并落或单拆 PR 4。
- [x] 3.5 **测试与 L3 验收（PR 3 收尾）**：
  - 补齐定向单测（原图替换、未导出图片不误读、菜单与导出入口回归）。
  - 运行 `test:typecheck`、完整桌面测试、`check:desktop-secrets`、`build:desktop` 与 `check:bundle-budget`。
  - L3 固定 `corepack yarn dev:desktop` 真实界面验收：导出包含高清图片 + PR 2 生成讲解图的 Frame / 选区为 PNG 与 SVG，核对输出像素分辨率与视觉一致性；收尾清理精确进程组。

---

## 阶段收尾检查表（供协调者核对）

| 阶段 | 独立 PR | 触碰 `excalidraw/packages/` | 关键门禁 |
| --- | --- | --- | --- |
| PR 1：同步上游至 `4a12effe` | 是 | 是（仅同步至 `4a12effe`） | `upstreamBaseline` + `corestudioCompatibility` + 全量回归 + L3 |
| PR 2：讲解图闭环（`skeleton` / `--replace` / `read preview` / Skill） | 是 | 否 | `generate.mjs --check` + `test:agent-integration` + 全量回归 + L3 |
| PR 3：桌面原生图片导出解锁 | 是 | 否（尽量零侵入） | 原图分辨率导出单测 + 全量回归 + L3 |

## 合入与验收记录

| 阶段 | PR / main 合并提交 | 实测结果 |
| --- | --- | --- |
| 上游同步 | [#181](https://github.com/walnut-a/CoreStudio/pull/181) · `c54fd4d2` | 基线前进 22 条提交。开发版验证折线箭头绑定、Frame 内 36 个图元整组拖动、文字自动缩放、参考图确认与裁剪。 |
| Agent 讲解图 | [#182](https://github.com/walnut-a/CoreStudio/pull/182) · `38c7e28b` | 真实 CLI 写入图文标注和时间线，生成 PNG 预览并原地替换。桌面与 Agent Board 均可见，桌面一次撤销恢复原元素，双击可编辑文字。Node 纵向集成 9 项通过。 |
| 桌面导出 | [#183](https://github.com/walnut-a/CoreStudio/pull/183) · `9de5686c` | 项目菜单接通原生图片导出对话框，按最终选区读取原图。380×160 Frame 以 3× 导出 1140×480 透明 PNG。深色选区 PNG 与 SVG 的尺寸一致，SVG 内嵌图片与 1024×1024 原图逐字节相同。已验证全画布 SVG 与保存后 Escape 关闭。 |

第二、三阶段的实现全部位于宿主。同步后的上游提供公开的 `exportScene`，PNG 预览和图片导出均采用此接口。原生 Mermaid 输入和本地图形库的评估结果见 [Fork 维护说明](../doc/excalidraw-fork-maintenance.md)。

### 合入后审查补丁（本地提交 `4453e2d6`）

- 单测覆盖三种原生圆角算法和非法圆角输入。预览按每个引用的文件 ID 核对原图，部分缺失时在渲染前返回错误。
- 导出有名称的单个 Frame 时默认使用 Frame 名称。剪贴板经现有 `exportCanvas` 应用 Frame 裁切策略，已补回归测试。
- 在源码开发版中移除临时项目的空 `exports/` 目录后，保存窗口默认定位到重建的目录，并以 Frame 名称保存了 380×160 PNG。空值、非对象、数组和不支持的导出格式均被 IPC 拒绝。
