# CoreStudio V2 重构验收：保留现有架构，补齐交付证据

审查对象 `v1-baseline^{}`（`e5bbb784`）至 `9cac152e`。依据：[同步内核规格](../spec/2026-12-21-corestudio-sync-kernel.md)、M1–M6 提交和当前源码。规格第 1–3 节描述早期设计；按用户能完成的任务验收，不要求复刻旧类名、Yjs 或独立 Daemon。未发现独立的 M1–M6 验收清单，以下是按提交还原的范围。

## 结论

保留现有实现。桌面业务的权威状态已迁至 `kernel/`；桌面与内嵌页共用客户端和同一套场景协议。没有发现 V1 `electron/room`、`electron/kernel` 和 V2 同时处理项目的运行路径。并存的是部分历史说明、依赖和测试口径。**可无界面启动不等于既有会话可跨宿主退出无缝存活**。这项产品承诺与实际行为需先对齐，不能把“纯 Node”直接当成进程独立性的证明。

下列路径除特别注明外相对 `excalidraw/apps/image-board-desktop/`。

| 里程碑 | 可核对的实现与测试 | 验收判断 |
|---|---|---|
| M1 `3990a9cd` 内核、素材、MCP | `kernel/{kernel,roomHub,projectStore,server}.ts`，`kernel/mcp/server.ts`。内核测试覆盖 11 工具、2 资源、二进制响应、广播、旧项目、竞争写入、外部改动、恢复记录和持久化回执。 | 内核边界有证据。离线与桌面切换见下。 |
| M2 `88bc8da7` 桌面壳、同一前端 | `electron/preload.ts` 提供启动信息、文件选择等系统能力；`src/client/{kernelClient,useWorkspace,sceneSync}.ts` 共享请求、重连和补丁；`src/shell/App.tsx` 负责退出保存。 | 共用协议成立。主进程仍托管内核、预览和原生能力，不是单独常驻服务。 |
| M3 `94c13c65` 工作台 | `src/ui/splitLayout.ts`、`src/workspace/MaterialsBrowser.tsx`、`src/canvas/binaryImageLoader.ts`。有布局、列表、缩略图升降级与过期请求测试。 | 无需重写。`App` 按 roomId 保留状态，`ProjectShell` 切项目时重新挂载；不能由此推断存在性能回退。 |
| M4 `bf478d4f` 生成 | `kernel/generation/engine.ts` 与 `src/generation/`。替身测试覆盖占位、取消、失败重试和无效裁剪；现有 `composer-lab.html` 已补上历史记录中的缺口。 | 保留。没有在本轮验证付费服务或强制退出后的任务恢复。 |
| M5 `794b3d0d` 上游边界 | `git diff v1-baseline HEAD -- excalidraw/packages` 仅 `common/src/utils.ts` 三处撤回旧环境兼容修改；`excalidraw/scripts/upstreamBaseline.test.ts` 本次通过。 | 相对 V1 没有扩大上游改动，不等于与上游零差异。桌面 CI 指定测试列表未包含该边界文件。 |
| M6 `0dd5ce03` 打包、接入和 CI | `scripts/build-electron.mjs`、`kernel/mcp/{stdio,setupAgent}.ts`、`bin/corestudio.cjs`、`scripts/smoke-packaged.cjs`、`.github/workflows/corestudio-desktop.yml`。 | 入口存在，真实 CLI 与退出切换缺回归证据。本次未重打包。 |

## 收尾事项（按顺序）

### 1. 先验证 MCP 生命周期，再决定是否需要改代码

`electron/main.ts` 启动内核并在 `will-quit` 关闭；`kernel/mcp/stdio.ts` 仅启动时选择在线 HTTP 代理或本进程 Node 内核，在线分支在 HTTP 关闭时也关闭 stdio，未见热切换。窗口重载、关掉最后一个窗口、退出整个桌面进程是三个不同事件。现有源码不足以判定具体宿主是否自动重新拉起 MCP，也不能断言编辑会丢失。

下一步用临时配置、独立临时项目和真实 stdio 子进程验证：无桌面启动 → 列工具、绑定、写入、重读；在线启动 → 视图断开后继续写；在线宿主退出 → 正在执行的请求有明确结果、不会挂起或重复写，重连后可明确重绑；离线持有项目时再开桌面 → 无第二写者、释放后可重开。每次核对项目身份、文件内容与进程清理。不使用用户会话文件，不对未确认写入自动重放。若产品只要求重连后继续，先写清契约，不引入新常驻服务。

### 2. 消除过期操作说明与测试口径差异

- `README.md` 仍示例 `write image`，仓库 `docs/agent-integration/workflows.md` 仍指导 `read capabilities` 和 `--agent-session`。实测 `node bin/corestudio.cjs read capabilities --json` 返回 usage、退出码 1；`--version --json` 成功。安装用 `resources/agent-integration/SKILL.md` 已指向 MCP，不应把旧说明误判为安装器仍在分发旧 Skill。修正现行入口，历史审计按版本标记，不恢复旧 CLI。
- `vitest.agent-integration.config.mts` 仅包含 `kernel/kernel.test.ts` 和 `kernel/generation/engine.test.ts`。覆盖真实 HTTP、房间和文件读写，但不是 README 声称的真实 CLI 端到端验证；不要把重复运行当作新增覆盖。将上一步的进程测试纳入该套件。桌面工作流的上游测试列表另补 `scripts/upstreamBaseline.test.ts`。
- `package.json` 仍直接声明 `yjs`，本应用源码未发现直接导入。先核查工作区依赖、打包产物再考虑删除，不据此判断运行时存在双同步引擎。

### 3. 性能只处理有用户路径证据的问题

[既有对照实验](../spec/2026-12-21-corestudio-sync-kernel.md) 的 V1 是发行对照 `375dc91f`，不是分支起点 `e5bbb784`；V2 为 `07fb6c99` 加当时补丁，不是当前 HEAD 重测。历史千图首图 539 → 182 ms，平移 58.8 → 59.9 FPS，5000 矩形强制写盘 99.6 → 18.4 ms。不能拿[本轮合成图片微基准](2026-12-23-corestudio-v2-performance-baseline.md)的 38.2 ms 与 18.4 ms 比较，场景、元数据和计时边界不同。

只优先验证素材浏览器打开但来源非 AI 时，位置变化触发多少次 `generationHistory`。`sceneSync.test.ts` 已验证不会每次指针移动都发布工作台更新。微基准的 29 ms 是一次历史整理成本，不是每帧成本。画布 URL 在 dispose 后归零；没有真实解码内存和帧时间证据前，不引入全局资源池、不改保存格式或同步协议。

## 后续实测：MCP 子进程与内核生命周期

在 `excalidraw/` 执行 `corepack yarn --cwd apps/image-board-desktop test:agent-integration`。已将 `kernel/mcp/stdio.integration.ts` 纳入 Node 套件，补齐前述 CLI 入口缺口。测试将当前 stdio 入口构建到临时目录，使用真实 `bin/corestudio.cjs mcp` 子进程、临时项目、隔离的 HOME 和会话路径。在线宿主使用生产 Node 内核与 HTTP 服务，不启动 Electron。

- 离线：列出 11 个工具，绑定并写入 Markdown；另一个内核打开同一项目收到 `CONFLICT`，关闭子进程后可重开并读到已落盘元素。
- 在线：无视图连接时投递到宿主房间；按桌面退出顺序关闭内核和服务。修复前后续 `listTools` 等到客户端 2 秒超时（`-32001`），因为转发失败只写 stderr。修复后 HTTP 发送拒绝时按原请求 ID 返回 `-32603`，提示结果未确认；通知不回包，不自动重放。并发验证读写失败后，重新启动 CLI、显式重绑原项目、再写入，最终仅有两次确认写入的元素。
- 这不是热迁移。未覆盖响应流已建立时的中途断线、桌面进程被强杀、宿主自动重启策略或实际安装包。不能把发送失败的处理扩大为所有断线场景的保证。

## 后续实测：保存、并发冲突与导航

- `kernel/kernel.test.ts`：通过真实 HTTP、`KernelHttpClient`、`SceneSync` 和临时项目，延迟首次保存回执，在原元素上继续编辑并由房间插入 Agent 元素。旧序号被拒绝后重新合并，关闭重开核对最终坐标、Agent 元素及外部布局。另用两个客户端同时修改同一元素，复现选择对方版本时本地无关图层排序被丢弃，修复后读盘顺序正确。
- `src/client/sceneSync.ts`：仅在选择对方版本时过滤冲突修改，按最终存活 ID 校正本地顺序；`sceneSync.test.ts` 覆盖双方各自删除不同元素和新增 Agent 元素的组合。未改磁盘格式、请求协议和成功回执时机。
- `src/client/useWorkspace.test.ts`：真实 Hook、模拟客户端。验证目标加载期间编辑仍保存至原项目，切换后旧画布回调无效，第二次保存失败阻止切换、重试后才离开，以及慢请求不能覆盖新选择。不是实体 Electron 双窗口或 WebSocket 故障注入测试。
- 验证：`test:desktop` 14 文件 75 项，`test:agent-integration` 3 文件 27 项（含与桌面套件重叠的内核测试），`test:typecheck` 和 `git diff --check` 通过。仍待验证实际窗口关闭后的资源驻留与进程强杀恢复。

## 后续实测：关闭项目后的资源释放

- **MCP 会话**：在 Node `--expose-gc` 使用生产内核与 SDK 进程内传输，5 个绑定房间和 5 个未绑定对照房间分别关闭，保持会话在线。跨事件循环强制回收 6 轮后查看 `WeakRef`，修复前绑定组仍存活 5/5、对照组 0/5，修复后三次独立运行均为 0/5、0/5。会话仅强引用项目及房间标识；投递历史按房间弱引用保存。关掉再打开同一项目时，旧会话仍需重新绑定。对象存活实验不代表进程 RSS。
- **WebSocket**：真实连接测试复现房间关闭后仍为 OPEN。现先发 `room.closed`，再以 1000 关闭；客户端收到终态后不重连，非正常断开仍可重连。`kernel/kernel.test.ts`、`src/client/kernelClient.test.ts` 覆盖两端。
- **目录索引**：测试复现先启动扫描、随后关闭房间，迟到的结果重新填充索引。现在在首次异步读取前登记任务，关闭或变更授权时标记失效，遍历时停止，拒绝发布失效结果，最后移除任务。重开后可正常扫描。当前文件系统调用会自然结束，不强行中断。
- **画布 Blob 对照实验**：Node 使用真实 `BinaryImageLoader`、模拟 Excalidraw 文件表、1000 个独立的 32 KiB 测试 Blob，遍历并返回原位，连续 3 轮有效 URL 都是 1000 → dispose 后 0，强制回收后的 `arrayBuffers` 都是 0.17 → 31.42 → 0.17 MiB。仅说明当前测试中 Blob 生命周期，未解码图片，不能代表 Electron / GPU 占用。保留三级加载与缓存策略，待真实图片测量。
- 这轮 Node 集成测试 28 项、客户端定向 18 项、类型检查和差异检查通过。强制 GC 只作手动实验，不设跨平台 CI 内存阈值。

## 多格式验收：文档与 HTML

- 已确认：Markdown、TXT、内嵌笔记在操作层共用「文档」分类、卡片和查看器，不按文本内容猜格式。格式和来源仍独立；Markdown 默认格式化，TXT 默认原文。分屏和快速预览在原有工具栏切换显示方式，不转换文件、不写入项目、不改变其他窗口。已有未标明格式的内嵌笔记保持 Markdown，不按笔记标题改写。
- 已验证：在临时项目中从关联目录放置 `.TXT`、`.markdown`、`.htm` 后删除外部样本，关闭重开，文档内容、类型和 HTML 原文件保留。HTML 预览的 Esc 桥接脚本只在响应时添加。关联目录直接阅读与放到画布生成的副本是两种不同来源。
- 已验证：Chromium 独立生产组件及临时内核，300 段文档在快速预览和 640×580 分屏中切换原文与格式化阅读，4 组均保持 840px 滚动偏移；分屏工具栏原先随正文滚动 −840px，改由分屏外框定位后偏移为 0。保持像素偏移不等于重排后仍定位在同一段落。HTML 不显示文本切换入口。
- 待解决：在同一个已关联目录放入 `design.md`、`design.html` 和 `local.svg`，分别使用 Markdown 相对图片和 HTML `<img src="local.svg">`。两种预览均无法加载邻近文件，HTML 内联脚本正常。下一步先区分关联目录受控引用与项目内独立副本，再验证相对路径、重名、失效授权、资源更新、离线重开和多文件 HTML。不得以放开整个目录、放宽 CSP 或取消沙箱换兼容性。
- 后续验收：文档编辑撤销与保存、混合分屏焦点及恢复、多 HTML 运行与关闭释放，再评估 PDF、动图、视频和三维格式。真实 Electron 全流程未由组件测试替代。

## 首轮审查验证

在 `excalidraw/` 执行，10 个文件、64 项通过；这是 L1 定向验证，不是完整发版验收。

```bash
node_modules/.bin/vitest run scripts/upstreamBaseline.test.ts apps/image-board-desktop/{kernel/kernel.test.ts,kernel/generation/engine.test.ts,src/client/sceneSync.test.ts,src/canvas/binaryImageLoader.test.ts,src/generation/GenerationComposer.test.ts,src/ui/ProjectLoading.test.tsx,src/ui/splitLayout.test.ts,src/workspace/workspace.test.tsx,electron/desktopRuntimeConfig.test.ts}
```
