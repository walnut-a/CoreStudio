# CoreStudio 独立同步内核（Sync Kernel）架构规格

2026-12-21 · 阶段 1–3 核心已实施 · [产品定位](../doc/corestudio-product-positioning.md) · [内嵌画布自动投递](2026-12-20-corestudio-agent-delivery.md)

**把项目房间、资产写入与 Agent 协作从 Electron GUI 中彻底剥离，形成独立的无头同步内核（CoreStudio Sync Kernel）。** 桌面客户端和对话内嵌画布页都只是内核的普通视图消费者；GUI 崩溃、重载、关闭或未打开，均不影响 Agent 与项目数据之间的读写、排布和落盘。

---

## V2 回归修复与取舍（2026-12-23）

V2 当前实现位于 `excalidraw/apps/image-board-desktop/kernel/`。下文的阶段记录描述早期拆分过程。现行代码由纯 Node 内核持有项目，桌面壳只接入系统能力，桌面和内嵌画布共用同一个前端。修复按以下顺序验收。

1. **先保住数据。** 同一项目目录只允许一个写入内核，复用既有的本机进程互斥地址。场景请求携带基线序号、变化元素和移除 ID，只有层级变化才传顺序。内核完成保存后返回成功。客户端保留未确认编辑，重连时补快照，冲突只让用户决定同时被改动的元素。没有新增操作日志、同步服务或第二套文档模型。
2. **保持用户意图。** 项目切换隔离分栏和草稿，项目关闭时释放。生成只使用已放入提示词的参考图。裁剪区域无法提取时停止提交。删除占位框即取消任务。内嵌画布负责查看、选择和编辑，付费任务由桌面端发起。
3. **限制工作量。** 素材列表和画廊各记自己的滚动位置，只渲染可见窗口及少量相邻项。画布只调度视口附近图片，六个并发槽由所有缩放和滚动共享。缩回后换回小图。列表、画布和导出仍共用内核的原始素材。
4. **验证真实路径。** 从定向失败测试开始，复测旧项目、两个窗口与 Agent 同时编辑、关页与断线、生成取消、素材浏览和导出。性能比较固定画布尺寸、图片、滚轮输入与缩放范围，分别看首图、全图、内存和保存请求。

### 复测结果

同一台 M4 / 32 GB Mac，V1 为 1.1.77 对应的 `375dc91f`，V2 为 `07fb6c99` 加本次修复。表中均为中位数。

| 场景 | V1 | 修复后的 V2 |
| --- | ---: | ---: |
| 5,000 个矩形，打开项目数据 | 39.5 ms | 13.5 ms |
| 移动其中一个矩形，场景变更请求体 | 722 B | 516 B |
| 强制写盘，核对原生场景和外部布局 | 99.6 ms | 18.4 ms |
| 100 张图片，首图 / 全部画出 | 460 / 557 ms | 154 / 272 ms |
| 1,000 张图片，首图 / 全部画出 | 539 / 2,384 ms | 182 / 1,761 ms |
| 千图加载期间切换全图，图片响应次数 / 数据量 | 1,010 / 95.6 MiB | 1,013 / 71.9 MiB |
| 千图总览，素材列表实际行数 / 回收后 JS 堆 | 13 / 93.0 MiB | 22 / 9.9 MiB |
| 千图总览，平移 / 缩放 | 58.8 / 60 FPS | 59.9 / 60 FPS |
| 千图总览，画矩形松手到场景文件出现新元素 | 814 ms | 38 ms |

内核按 5 组数据、2 个版本、每组各 12 次交替测量，另做预热。强制写盘包含 V2 的临时恢复记录，成功后只保留项目文件。请求体只统计增量，磁盘上仍是完整场景。早期 V2 测到的 5.4 ms 缺少外部布局同步和恢复保护，不能用作等价比较。

界面在隔离 Chromium 加载生产构建，V1 原生 IPC 用本地 HTTP 适配。使用 944 × 812 画布、1600 × 1000 JPEG 和预热的 320 px 缩略图，首图出现即按 Shift+1。百图和千图分别交替测 3、4 轮。松手到落盘按约 7 ms 轮询，连续键盘输入仍有 300 ms 防抖。JS 堆不包含图片解码和 GPU 占用，结果不代表整机内存或正式版的绝对耗时。

### 验收边界

- 源码桌面与内嵌页实测双向编辑、选区预览、带标签图形和 Mermaid。同一 MCP 会话内重复投递单个成品，保留卡片和画框身份。打包 smoke 检查工作台与内嵌画布的实际尺寸，并验证渲染进程返回 PNG。
- 在开发版临时项目中连续模拟两次保存失败，确认窗口保留未保存编辑。写入恢复后，自动重试和手动重试分别通过，场景与外部布局一致。
- 同一目录被另一内核占用时拒绝写入。打开期间若画布或布局与外部改动冲突，会暂停保存。恢复记录保护已进入落盘流程的写入，强杀前尚未发到内核的编辑仍可能丢失。
- 离线内核支持基础图形。带标签图形、Mermaid 和 PNG 预览借用现有桌面窗口。预览中 Markdown 显示摘要，HTML 显示文件名。跨项目复制缺少目标资产的外部卡片时会提示并停止。
- 生成服务使用本地替身，未调用付费模型。V2 缺少独立的 Composer Lab 页面，输入框用生产工作台实测 360、480、640 px 和明暗主题。系统文件对话框未做人工验收。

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
