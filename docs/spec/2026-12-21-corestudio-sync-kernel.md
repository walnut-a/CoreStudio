# CoreStudio 独立同步内核（Sync Kernel）架构规格

2026-12-21 · 阶段 1–3 核心已实施 · [产品定位](../doc/corestudio-product-positioning.md) · [内嵌画布自动投递](2026-12-20-corestudio-agent-delivery.md)

**把项目房间、资产写入与 Agent 协作从 Electron GUI 中彻底剥离，形成独立的无头同步内核（CoreStudio Sync Kernel）。** 桌面客户端和对话内嵌画布页都只是内核的普通视图消费者；GUI 崩溃、重载、关闭或未打开，均不影响 Agent 与项目数据之间的读写、排布和落盘。

---

## 1. 为什么独立出同步内核

1. **隔离 GUI 故障与数据交互。** 过去 `ProjectRoomService`、`LocalBridgeServer` 与 `AgentProjectLifecycle` 寄宿在 `electron/main.ts` 中，且自动投递强依赖浏览器内嵌页的 WebSocket 存活；窗口重载、渲染进程崩溃或关闭网页就会打断数据投递。
2. **桌面端与内嵌页平权消费。** 独立内核作为唯一事实调度层，向所有已连接视图（桌面端项目视图、内嵌画布页、后续多窗口）平等广播 `scene.updated`、`assets.updated` 与新产物到达通知，不再出现“内嵌页有新产物提示、桌面端无感知”的分裂。
3. **降低 Agent 链路摩擦。** 内核与 MCP 层持久化当前会话绑定，不再依赖 LLM 在长对话中反复手工记忆 `sessionRef`，并放宽单文件交互式 HTML 投递的体积限制。

---

## 2. 三层架构

```
                 ┌──────────────────────────────┐
                 │   Agent (CLI / MCP / Skill)  │
                 └──────────────┬───────────────┘
                                │ 本地 HTTP / JSON 协议（无视 GUI 生死）
                                ▼
       ┌─────────────────────────────────────────────────┐
       │      CoreStudio Sync Kernel（独立无头内核）       │
       │  · ProjectRoomService（Yjs / Scene / 落盘）      │
       │  · LocalAgentSessionStore（会话签发与撤销）       │
       │  · AgentProjectLifecycle（绑定、投递授权与状态）  │
       │  · LocalBridgeServer（HTTP/WS 协议与资产写入）    │
       └───────────┬─────────────────────────┬───────────┘
                   │ IPC / WS                │ WS / HTTP
                   ▼                         ▼
     ┌──────────────────────────┐ ┌──────────────────────────┐
     │   CoreStudio 桌面客户端   │ │   对话内嵌画布页 (Web)    │
     │   (纯视图消费者 + 交互)   │ │   (纯视图消费者 + 选区)   │
     └──────────────────────────┘ └──────────────────────────┘
```

### 模块边界
- **`electron/kernel/syncKernel.ts`**（零 Electron API 依赖）：
  - 统一拥有 `roomService`、`sessionStore`、`lifecycle` 和无头生命周期控制（`openProject`、`issueSession`、`claimBoard`、`endActor`、`closeAll`、`snapshot`）。
  - 既可由 Electron 主进程宿主启动（注入可选的桌面 UI 回调），也可在纯 Node 环境（CLI / 自动化集成测试 / 独立 Daemon）直接启动运行。
- **桌面客户端与内嵌画布页**：
  - 均作为内核的视图客户端连接房间；
  - 收到视野外的 Agent 新产物时，桌面端与内嵌画布页均展示 `AgentDeliveryNotice`（「查看新产物」）。

---

## 3. 阶段实施路线

### 阶段 1（本轮落地）：无头内核抽离与接口收口
- 抽取零 Electron 依赖的 `electron/kernel/syncKernel.ts`，接管 `ProjectRoomService`、`LocalAgentSessionStore` 与 `AgentProjectLifecycle` 的创建、协调与关闭。
- `electron/main.ts` 改为通过 `syncKernel` 消费房间与 Agent 会话，不直接拼装内部状态机。
- 提供无头纯 Node 单测 `electron/kernel/syncKernel.test.ts`，证明脱离 Electron GUI 可独立完成会话签发、项目房间打开、资产写入与断线恢复。

### 阶段 2（本轮落地）：打通投递链路流畅度
- **MCP 会话记忆与 11 工具正交瘦身**：`mcpServer.ts` 在当前会话内自动记住 `sessionRef`（遇到 `AUTH_REQUIRED` 自动重连），将工具收口为 `list_projects` / `bind_project` / `board_claim` / `read_workspace` / `read_preview` / `deliver` / `write_diagram` / `write_html` / `write_markdown` / `write_image` / `locate_canvas` 共 11 个正交工具，并支持 `corestudio://` Resources 与 Streamable HTTP `/mcp`。
- **桌面端与内嵌页平权提示**：`AgentDeliveryNotice` 放开给桌面端项目视图，Agent 在视野外投递新产物时桌面端同样弹出轻量「查看新产物」定位条。
- **放宽单文件投递上限与本地直传**：
  - 将单文件投递上限放宽至 HTML `128 MiB`、Markdown `16 MiB`、图片 `64 MiB`，并在 `localBridgeServer` 中统一放开 `payloadLimit`。
  - 增加 `localFileTransfer` 本地内核直传快路径（`electron/kernel/localArtifactLoader.ts`）：CLI/MCP 在同机投递成品时仅向内核发送不到 1 KB 的元信息与本地绝对 `sourcePath`，由 `SyncKernel` 在校验权限后通过 `O_NOFOLLOW` 直接读盘并校验，避免大体积 HTML / 图片经过 HTTP JSON / Base64 二次膨胀与内存拷贝。
- **投递自动绑定关联目录（形成闭环）**：`electron/kernel/autoLinkDeliveryDirectory.ts` 在 Agent 成功投递本地文件后，自动将产物所在目录绑定为项目的关联目录（安全跳过根目录、`$HOME`、系统临时根目录、项目内部目录及已被已有递归根目录覆盖的目录；若桌面端已打开该项目则通过 `LinkedDirectoryRuntime` 实时刷新素材目录）。

### 阶段 3（本轮落地）：独立无头 Daemon 与零 GUI 投递
- 基于零 Electron 依赖的 `SyncKernel`，实现 `electron/kernel/headlessKernelServer.ts` 与独立打包入口 `electron/kernel/daemonEntry.ts`（构建产物 `dist-electron/kernel/daemonEntry.js`），支持无 Electron 环境独立运行并响应 CLI/MCP。
- 无头服务默认开启 `allowHeadlessDelivery`，已认领会话的房间无需依赖浏览器内嵌页 WebSocket 即可直接完成成品投递、自动落盘与目录绑定。
