# CoreStudio 讲解图增强与原生导出能力规格

> 所属项目：CoreStudio
>
> 日期：2026-12-02
>
> 状态：三个阶段已实施并合入 main，验收记录见对应实施计划。
>
> 前置基线：本文在 [CLI 原生图表写入 v1 规格](2026-07-31-corestudio-cli-diagram-write.md) 与 [Excalidraw Fork 维护说明](../doc/excalidraw-fork-maintenance.md) 之上演进；如实现范围变化，先更新本文，不再平行创建同类规格。

## 1. 背景与产品原则

CoreStudio 已具备 `corestudio write diagram --format mermaid`，但第一版只支持 Mermaid，受限于 `@excalidraw/mermaid-to-excalidraw` 的原生图型覆盖，难以表达工业设计与通用方案讲解中高频使用的**图文混排讲解图**（产品图引线拆解、多方案对比板、2×2 竞品矩阵）以及**概念原理图、思维导图、时间线、对比表**；同时缺少“写完自检”与“原地替换改图”闭环，且桌面端原生导出仍处于关闭状态。

本轮升级严格遵循以下原则：

1. **开源底座优先、非侵入式扩展**：不修改 `excalidraw/packages/` 内核（除非独立的上游基线同步 PR），不自造私有图表 DSL、不自造私有布局引擎、不自造私有颜色 token 枚举。
2. **只采用开源标准输入协议**：图表写入只接受两种公开标准格式——现有 `mermaid` 与 Excalidraw 官方开源的 `ExcalidrawElementSkeleton`（`skeleton`）。
3. **风格规范进 Skill，不写死在客户端**：现代工程/产品制图风（平滑线条 `roughness: 0`、规范无衬线字体、克制配色与留白）以及各类讲解图范例沉淀到单一来源的 Agent Skill，客户端仅负责忠实编译、边界校验与安全落盘。
4. **同数据层、无桌面标签可用**：新增写入与预览能力继续经由 CLI → Local Bridge → 主进程/沙箱 Worker → Project Room 完成，不依赖桌面端打开对应项目标签，也不绕过既有图片写回事务与资产权限边界。

## 2. 范围定义

### 2.1 包含

1. **前置上游精准同步（独立 PR 1）**
   - 将 `excalidraw/upstream-baseline.json` 从 `82d5847e57dcb6fb5982833ea9ec2137fe0b2bd5`（2026-11-12）精准推进至 `4a12effe`（2026-11-30，22 条提交），纳入上游折线箭头（Elbow Arrow）内联绑定/容器内起点绑定、流程图快捷选择、Frame 大分组拖动与防散组、文字自动缩放与包裹、以及 SVG 导出嵌入字体内存泄漏修复。
   - **明确排除** `4a12effe` 之后的提交：`ea74995a`（90 文件 Google Fonts 扩展字体，冲突离线严格 CSP 字体策略）及 `30a4c631` 起的 `yarn → pnpm` 工具链迁移。
   - 同步更新 `docs/doc/excalidraw-fork-maintenance.md` 中已滞后的源码基线说明。

2. **Agent 讲解图闭环（独立 PR 2）**
   - `corestudio write diagram` 新增 `--format skeleton`，直接接入 Excalidraw 官方 `convertToExcalidrawElements`。
   - 允许 `skeleton` 中的 `image` 元素引用当前项目**已登记的 `fileId`**，自然支持图文混排讲解图（产品图引线标注、多方案对比板、2×2 竞品矩阵）。
   - `corestudio write diagram` 新增 `--replace <diagramId>`，基于既有 `customData.corestudioDiagram.diagramId` 实现原地整图替换与单步可撤销。
   - 新增只读预览命令 `corestudio read preview`，复用 Excalidraw 公开 `exportScene({ type: "png" })` 导出指定图表或选区的轻量 PNG 到临时路径，供 Agent 视觉自检与微调。
   - 更新 `docs/agent-integration/` 单一来源内容并重新生成多宿主 Skill 与官网文档：补充现代工程制图风约定、图文混排与概念讲解图 `skeleton` 范例，以及“写入 → 预览自检 → `--replace` 微调”工作流。

3. **桌面端非侵入式解锁原生能力（独立 PR 3）**
   - 接通 Excalidraw 底座自带的 `ImageExportDialog`（PNG / SVG 原生导出），导出前复用既有原图读取链路补齐原图分辨率，避免导出成 320px 缩略图。
   - 评估并按需开放底座自带的 `TTDDialog`（桌面端原生 Mermaid 转图入口）及本地 `.excalidrawlib` 图形库持久化（不连云端、不引入外部网络请求）。

### 2.2 不包含

- 不更换画布底座（继续使用 MIT 开源的 Excalidraw，不迁移 tldraw）。
- 不设计私有图表模板 DSL、不内置自动布局引擎或私有语义色板字段。
- 不开放任意完整 scene 替换（`write scene`）。
- 不做细粒度节点级 JSON Patch 增量协议（先用 `--replace <diagramId>` 解决 90% 的对话改图需求）。
- 不在桌面端内置 AI 聊天画图侧栏或 Agent runtime。
- 不在本轮内引入 Frame 演示模式、侧栏大图检索筛选或 Local MCP Server（留作后续独立议题）。

## 3. 详细接口契约

### 3.1 `corestudio write diagram --format skeleton`

CLI 形态：

```sh
corestudio write diagram \
  --format skeleton \
  --file /path/to/diagram.json \
  --anchor auto \
  [--replace <diagramId>] \
  [--request-id <unique-write-id>] \
  [--dry-run] \
  --json
```

#### 输入规则
- `--format` 接受 `mermaid` 或 `skeleton`，不自动猜测。
- `--format skeleton` 时，`--file` 必须为合法 UTF-8 JSON，大小不超过现有 `256 KiB` 限制；顶层可为 `ExcalidrawElementSkeleton[]` 数组，或 `{ "elements": ExcalidrawElementSkeleton[] }` 对象（其余顶层未知字段拒绝或明确校验）。
- 允许的元素类型限于 Excalidraw 原生安全图元：`rectangle`、`ellipse`、`diamond`、`line`、`arrow`、`text`、`frame`、`freedraw`、`image`（不支持 `embeddable`、`iframe`、`magicframe` 等外链/嵌入类型）。
- 原生圆角属性 `roundness` 接受 `null` 或含 `type` 的对象。算法编号为 1、2 或 3，可选的 `value` 为有限数值。箭头内联端点仍按元素类型校验。
- **已登记图片引用规则**：
  - `type: "image"` 的 skeleton 必须提供非空 `fileId`（以及合法尺寸）；
  - 不接受内联 `dataURL` / 外部 URL / 新增二进制文件（新增图片仍必须先走 `corestudio write image` 事务）；
  - 编译与房间提交前经既有 `validateProjectRoomOperationAssets` 校验，缺失或未登记 `fileId` 返回结构化错误，不写入任何元素。
- **元数据写入**：编译后的原生元素统一写入 `customData.corestudioDiagram`：
  ```json
  {
    "schemaVersion": 1,
    "diagramId": "<diagramId>",
    "format": "skeleton",
    "semanticId": "<skeleton.id || fallback>"
  }
  ```
- **元素数量与编译边界**：
  - 转换前后均受 `MAX_DIAGRAM_ELEMENTS`（当前 `500`）限制；
  - 复用 `excalidraw/apps/image-board-desktop/src/diagramWorkerMain.ts`（沙箱隐藏窗口）执行 `convertToExcalidrawElements(..., { regenerateIds: true })`，保证中文真实字宽测量、文字容器居中与箭头绑定，且**不依赖桌面项目标签打开**。
  - 遵循现有 `requestId` 幂等与并发冲突语义。

#### 放置规则（新增写入）
- 无 `--replace` 时沿用现有 `--anchor` 规则：`auto`（优先选区右侧，无选区则视口中心）、`selection`（无选区返回 `BAD_REQUEST`）、`viewport`（忽略选区）；重叠时调用现有 `findNearestOpenScenePlacement` 寻找最近空位，整批元素统一平移。

### 3.2 `corestudio write diagram --replace <diagramId>`

- 允许同时用于 `--format mermaid` 与 `--format skeleton`。
- 执行语义：
  1. 在当前房间活动场景中查找 `isDeleted !== true` 且 `customData?.corestudioDiagram?.diagramId === replaceDiagramId` 的全部元素；
  2. 若未找到任何活动元素，返回明确结构化错误（如 `BAD_REQUEST` 或 `NOT_FOUND` 对应错误码），不得降级成追加新图；
  3. 计算原图表活动元素的包围盒 `previousBounds` 作为默认放置锚点（若未显式指定新的 `--anchor` 覆盖，则以原包围盒左上角或中心为基准对齐放置，避免替换后图表乱跑）；
  4. 新生成元素沿用同一个 `diagramId`（使后续可连续多次 `--replace`）；
  5. 在**同一次** Project Room `agent-writer` 操作中将旧图表元素标记软删除（`isDeleted: true`）并写入新元素，保证广播原子性与单步 `Cmd/Ctrl+Z` 撤销。
- `--dry-run` 时完整执行上述查找、编译与包围盒计算，返回预期替换的旧元素数、新元素数与目标范围，但不修改房间或落盘。

### 3.3 `corestudio read preview`（Agent 视觉自检预览）

CLI 形态：

```sh
corestudio read preview --diagram-id <diagramId> [--max-dimension 1400] --json
corestudio read preview --selection [--max-dimension 1400] --json
corestudio read preview --element-ids <id1,id2,...> [--max-dimension 1400] --json
```

- **定位**：只读能力，不修改项目场景、不在项目目录内生成文件。
- **目标选择**：`--diagram-id`、`--selection`、`--element-ids` 三选一（互斥且必填其一）；若目标无可见元素返回明确错误。
- **渲染链路**：
  - 主进程从当前 Project Room 读取权威场景元素，筛选目标元素及其引用的 `fileId`；
  - 从项目资产读取所涉及图片的适当清晰度（优先满足预览尺寸需求的 `preview` 或 `original`）；
  - 通过沙箱隐藏渲染器调用 Excalidraw 公开 `exportScene({ type: "png" })`（遵循项目既有 `export-rendering-policy` 帧渲染规则，支持背景色，默认 `exportPadding` 留白并限制输出最大边长不超过 `maxDimension`，默认如 `1400px`、上限如 `2048px`）；
  - 将生成的 PNG 写入受控临时缓存目录（遵循既有 `agentReferenceImages` 生命周期清理机制，退出时自动释放），返回 `{ path, width, height, elementCount, bounds }` 给 CLI。
- 若目标引用的任一原图未能读取，预览返回 `BAD_REQUEST` 和缺失的文件 ID，本次请求不会生成预览文件。
- **安全边界**：只渲染当前绑定项目的房间数据；不接收任意磁盘路径；`read capabilities --json` 同步声明该能力与路由。

### 3.4 Agent Skill 规范（`docs/agent-integration/`）

在单一来源 `docs/agent-integration/content.mjs` 中补充（并通过 `node docs/agent-integration/generate.mjs` 同步生成全部宿主 Skill 与官网文档）：

1. **格式选型指引**：简单流程/时序图用 `mermaid`；架构讲解图、概念原理图、思维导图、时间线、对比表、2×2 矩阵与图文混排标注一律用 `skeleton`。
2. **现代工程/产品制图风默认约定**（全为 Excalidraw 原生属性）：
   - 线条：`roughness: 0`、`strokeWidth: 1.5` 或 `2`、统一克制圆角；
   - 字体与层级：统一无衬线字体（非手绘体），标题 / 正文 / 辅助注释分层明确，容器预留充足内边距避免中文贴边；
   - 色彩：浅灰/暖白卡片底面、炭黑主字、低饱和度克制强调色（避免大面积高饱和红绿蓝）；
   - 结构：合理使用 `frame` 或 `groupIds` 组织大板块，箭头尽量使用 `start` / `end` 绑定节点。
3. **图文混排工作流**：先 `read image-paths --selection` 看图与拿 `fileId` → 在 `skeleton` 中引用已有 `fileId` 或围绕选中图生成引线标注 → `write diagram --format skeleton` → `read preview --diagram-id <id>` 自检是否有文字压框/引线偏移 → 如有偏差用 `write diagram --replace <diagramId>` 微调。

### 3.5 桌面端原生导出与底座能力解锁

1. **接通 `ImageExportDialog`（PNG / SVG 导出）**：
   - 在桌面客户端打开 Excalidraw 原生 `canvasActions.saveAsImage`（保持 `export` 保存 `.excalidraw` 文件关闭以免绕过项目目录管理，或按实际底座配置只开图片导出入口，不破坏项目文件单一所有权）。
   - **关键约束**：画布运行时加载的是分级缩略图/预览图；打开导出或执行导出前，必须复用现有原图读取能力（参考 `src/app/projectClipboardController.ts` 中的 `preparePngExportFiles`）为待导出图片补齐原图数据，确保导出的 PNG/SVG 使用原图清晰度。
   - **存储路径**：保存窗口默认定位到项目 `exports/` 目录，目录缺失时自动创建。单个有名称的 Frame 使用其名称作为建议文件名，未命名 Frame 和普通选区使用画布名称，不破坏现有单文件/选区复制到剪贴板行为。
   - **视觉一致性**：沿用已有 `export-rendering-policy` 补丁，导出时隐藏 Frame 名称与边框线但保留裁切语义。
2. **可选评估项（不阻塞主线）**：
   - 底座自带 `TTDDialog`（Mermaid 转图）是否通过 Excalidraw 原生菜单暴露给桌面用户；
   - 本地 `.excalidrawlib` 图形库持久化（仅存本地应用数据目录，禁用远程库拉取与外链提交，符合严格 CSP）。

## 4. 验收口径

### PR 1（上游同步至 `4a12effe`）
- [x] `excalidraw/upstream-baseline.json` 的 `currentSha` 与 `targetSha` 更新为 `4a12effe` 对应完整 SHA，且 `upstreamBaseline.test.ts` 与 `workspaceScope.test.ts` 通过。
- [x] 未引入 `ea74995a`（Google Fonts 扩展字体）或 `30a4c631`（pnpm 迁移）；根包管理器保持 `yarn@1.22.22`。
- [x] `docs/doc/excalidraw-fork-maintenance.md` 同步更新当前基线与本轮观察记录。
- [x] 通过 typecheck、依赖安全测试、完整桌面测试、密钥扫描、桌面构建、bundle budget 及 L3 源码开发版验证（含折线箭头、Frame 分组拖动、既有核心补丁回归）。

### PR 2（Agent 讲解图闭环）
- [x] `corestudio write diagram --format skeleton` 支持原生图元与引用项目已登记 `fileId`，在无桌面标签打开时也可经沙箱 Worker 编译并持久化。
- [x] 非法类型（如 `embeddable`）、未登记 `fileId`、超 256 KiB、超 500 元素、无效 JSON 均返回结构化错误且不改动房间。
- [x] `write diagram --replace <diagramId>` 可原地替换并保留 `diagramId`，单步撤销可恢复旧图；未知 `diagramId` 明确报错。
- [x] `corestudio read preview` 可针对 `--diagram-id`、`--selection`、`--element-ids` 渲染限幅 PNG 到临时路径，不污染项目目录。
- [x] `node docs/agent-integration/generate.mjs --check` 与官网契约测试通过，CLI contract 文档与 `read capabilities` 同步更新。
- [x] 纯 Node 纵向集成测试（`test:agent-integration`）覆盖 `skeleton` 写入、图文引用、`--replace`、`--dry-run` 与 `read preview`；L3 源码开发版真实界面验收至少 1 张图文引线拆解/对比板与 1 张概念讲解图，确认桌面端与 Agent Board 均清晰可读且原生可编辑。

### PR 3（桌面原生导出解锁）
- [x] 桌面端可通过 Excalidraw 原生导出对话框将画布/选区/Frame 导出为 PNG 与 SVG，且包含图片时自动使用原图分辨率而非缩略图。
- [x] 导出结果遵守 `export-rendering-policy`（Frame 裁切有效、不带 Frame 标题边框），且未破坏既有“复制为 PNG”与项目保存链路。
- [x] 严格 CSP 下无外部网络请求、无控制台报错；通过 L3 真实桌面界面导出验收（浅色/深色主题与透明/带背景选项）。
