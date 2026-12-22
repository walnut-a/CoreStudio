---
name: corestudio
description: 当用户要打开、读取或修改本机 CoreStudio 项目，任务明确涉及当前画布、选区、参考图和结果写回，或本对话已连接内嵌画布且正在交付成品时使用。优先通过 CoreStudio MCP 工具直连 SyncKernel，零拷贝投递大文件并自动关联来源目录。
---

# CoreStudio MCP 协作指南

CoreStudio 以 **MCP（Model Context Protocol）** 作为 Agent 协作的一等入口，默认通过标准 stdio（`corestudio mcp`）直连本地 `SyncKernel`，不依赖桌面界面焦点；也提供同机受鉴权的 Streamable HTTP 端点（`http://127.0.0.1:<port>/mcp`，需携带 `agent-session.json` 中的动态 `Authorization: Bearer <participantIssuerToken>`）。

## 核心工作流（4 步闭环）

1. **零仪式直连项目（推荐，无需开浏览器或复制粘贴）**
   - 直接调用 `bind_project()`（仅打开 1 个项目时可零参数；有多个项目或要绑定**未打开**的历史/本地项目时，先调 `list_projects()` 查看所有已开/未开项目，再调 `bind_project({ project: "<项目名或绝对路径>" })`）。
   - `bind_project` 会自动建立会话并激活投递（若目标项目未打开，SyncKernel 会自动按需加载）。
   - *仅当用户把浏览器内嵌画布页上的 `stableBoardId` + `pageNonce` 发给你配对时*，才调用 `board_claim({ stableBoardId, pageNonce })`。

2. **一次读取完整工作区上下文**
   - 调用 `read_workspace()`（只读，现代宿主可免确认放行），一次性获取：连接状态、项目信息、当前选区、选中图片的本机绝对路径、以及项目已绑定的关联目录（`linkedDirectories`）。
   - 也支持通过 MCP 资源 `corestudio://projects`、`corestudio://workspace` 读取只读状态。

3. **交付成品到画布（自动零拷贝 + 自动关联目录）**
   - 单个文件：`deliver({ file: "/abs/path/demo.html", task: "方案展示" })`（支持通过 `artifactId` 原位更新）。
   - 批量文件（1–32 个）：`deliver({ files: ["/abs/a.png", "/abs/b.md", "/abs/c.html"], task: "概念方案包" })`（共享同一个任务画框，支持 MCP 实时进度通知）。
   - **体量上限与零拷贝**：所有本地绝对路径均走内核本地通道与 APFS CoW 零拷贝，不经 JSON/Base64 膨胀：
     - **HTML**：最高 **128 MiB**
     - **图片**（PNG/JPG/WebP/SVG 等）：最高 **64 MiB**
     - **Markdown**：最高 **16 MiB**
   - **目录闭环**：本地文件投递成功后，SyncKernel 自动将其所在目录绑定到项目的「关联目录」（系统临时目录除外），方便设计师随时在桌面端或内嵌画布中查看目录全貌。

4. **专项创作、视觉自检与视口协同**
   - `write_diagram`：用原生图形骨架（`elements`）或 `mermaid` 绘制/替换架构图与流程图。
   - `write_html` / `write_markdown` / `write_image`：独立创建或按版本更新 HTML 演示卡、可编辑 Markdown 笔记卡或零拷贝图片。
   - `read_preview`：渲染图或选区的 PNG 预览并**直接以内联图片（`ImageContent`）返回**，单次调用即可完成视觉排版自检。
   - `locate_canvas`：将设计师画布平滑聚焦到指定 `elementId` 或 `fileId`。

## 协作原则

- **画布不是日志**：只把用户要看、要评审、要继续编辑的成品放上画布，不要把过程草稿和日志刷屏。
- **尊重人工编辑**：更新成品若返回 `WRITEBACK_CONFLICT`，说明用户在画布上改过、锁过或删掉了这张卡——保留用户改动，或换新的 `artifactId` 创建对比版。
- **所有路径必须传绝对路径**：MCP 工具涉及本地文件读取时只接受本机绝对路径。
- **遇错按 `recoveryHint` 处理**：返回 `ok: false` 时先读 `error.recoveryHint` 再做针对性恢复，不要盲目重试。

<!-- diagram-guide:start -->

## 讲解图写入与预览

简单流程和时序图用 Mermaid。图文引线、对比板、矩阵、时间线和概念图用 skeleton。先用 `read_workspace()` 读取已登记的 `fileId`，替换示例中的占位符并保持原图比例。用 `roughness: 0`、1.5–2 像素线宽和无衬线字体，标题、正文和注释按层级排布，留出中文换行和引线空间。用 `write_diagram({ format: "skeleton", elements: [...] })` 写入，再用 `read_preview({ diagramId })` 检查内联 PNG。需要修正时，带同一 `diagramId`、`replace: true` 和新的 `requestId` 再次调用 `write_diagram`。

#### 图文引线

```json
[
  {"id":"product","type":"image","x":0,"y":0,"width":180,"height":180,"fileId":"<fileId>"},
  {"type":"line","x":115,"y":65,"points":[[0,0],[90,-30],[135,-30]],"roughness":0},
  {"type":"text","x":260,"y":18,"text":"快拆拨杆","fontFamily":2,"fontSize":24,"strokeColor":"#263238"},
  {"type":"text","x":260,"y":60,"text":"推至止点后取出模块","fontFamily":2,"fontSize":16,"strokeColor":"#263238"}
]
```

#### 方案对比

```json
[
  {"id":"a","type":"rectangle","x":0,"y":0,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"方案 A","fontFamily":2,"fontSize":18}},
  {"id":"b","type":"rectangle","x":220,"y":0,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"方案 B","fontFamily":2,"fontSize":18}},
  {"type":"text","x":0,"y":100,"text":"卡扣固定","fontFamily":2,"fontSize":20,"strokeColor":"#263238"},
  {"type":"text","x":220,"y":100,"text":"旋钮固定","fontFamily":2,"fontSize":20,"strokeColor":"#263238"}
]
```

#### 2×2 矩阵

```json
[
  {"type":"text","x":0,"y":0,"text":"成本 × 维护频率","fontFamily":2,"fontSize":28,"strokeColor":"#263238"},
  {"id":"a","type":"rectangle","x":0,"y":60,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"低成本／低频","fontFamily":2,"fontSize":18}},
  {"id":"b","type":"rectangle","x":204,"y":60,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"高成本／低频","fontFamily":2,"fontSize":18}},
  {"id":"c","type":"rectangle","x":0,"y":156,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"低成本／高频","fontFamily":2,"fontSize":18}},
  {"id":"d","type":"rectangle","x":204,"y":156,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"高成本／高频","fontFamily":2,"fontSize":18}}
]
```

#### 时间线

```json
[
  {"id":"a","type":"rectangle","x":0,"y":0,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"需求确认","fontFamily":2,"fontSize":18}},
  {"id":"b","type":"rectangle","x":250,"y":0,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"试制","fontFamily":2,"fontSize":18}},
  {"id":"c","type":"rectangle","x":500,"y":0,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"验收","fontFamily":2,"fontSize":18}},
  {"type":"arrow","x":180,"y":38,"width":70,"height":0,"start":{"id":"a"},"end":{"id":"b"},"roughness":0,"strokeWidth":1.5,"strokeColor":"#52716b"},
  {"type":"arrow","x":430,"y":38,"width":70,"height":0,"start":{"id":"b"},"end":{"id":"c"},"roughness":0,"strokeWidth":1.5,"strokeColor":"#52716b"}
]
```

#### 思维导图

```json
[
  {"id":"root","type":"rectangle","x":0,"y":70,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"设计验证","fontFamily":2,"fontSize":18}},
  {"id":"fit","type":"rectangle","x":290,"y":0,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"装配间隙","fontFamily":2,"fontSize":18}},
  {"id":"life","type":"rectangle","x":290,"y":140,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"使用寿命","fontFamily":2,"fontSize":18}},
  {"type":"arrow","x":180,"y":100,"width":110,"height":-60,"start":{"id":"root"},"end":{"id":"fit"},"roughness":0,"strokeWidth":1.5,"strokeColor":"#52716b"},
  {"type":"arrow","x":180,"y":110,"width":110,"height":60,"start":{"id":"root"},"end":{"id":"life"},"roughness":0,"strokeWidth":1.5,"strokeColor":"#52716b"}
]
```

<!-- diagram-guide:end -->
