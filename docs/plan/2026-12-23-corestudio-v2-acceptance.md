# CoreStudio V2 重构验收：保留现有架构，补齐交付证据

审查对象 `v1-baseline^{}`（`e5bbb784`）至 `9cac152e`。依据：[同步内核规格](../spec/2026-12-21-corestudio-sync-kernel.md)、M1–M6 提交和当前源码。规格第 1–3 节描述早期设计；按用户能完成的任务验收，不要求复刻旧类名、Yjs 或独立 Daemon。未发现独立的 M1–M6 验收清单，以下是按提交还原的范围。

## 本轮合并验收结论（`fde6ef37` + 文档编辑修复）

**V2 功能范围冻结，源码阶段收尾。** 本结论优先于下文的历史候选项。图片、Markdown/TXT、HTML 及现有 Agent 交付为本轮范围；PDF 和其他新增格式不纳入。未发现需要继续重构或阻止源码收尾的已知问题。以下不是正式安装包验收。

- 临时生产内核一次投递 SVG、带图 Markdown、TXT、带 CSS 和字体的 HTML。删除来源、移动项目、重开后，Chromium 加载真实共享工作台，显示 1 个画框、4 张卡片，TXT 保留字面标记，Markdown 配图宽 120；同时打开文档与 HTML 分屏，保留画布和两个 HTML iframe。浏览器使用隔离内核，不操作用户项目。
- 实测发现退出文档编辑只提交空的 `IMMEDIATELY` 更新，工具栏撤销状态改变但正文和磁盘未回退。改为脏会话失焦时仅对仍匹配的正文提交一次新版本，保留输入过程同步。连续两次输入→失焦→画布按钮撤销→重做→撤销，正文整次回退、恢复、再回退，配图宽始终 120；关闭重开后仍有 5 个元素，磁盘保留已确认正文。组件测试另覆盖输入法 Esc、外部更新、空正文和失焦。
- 最终桌面 19 文件 109 项、独立 Node 3 文件 37 项、上游边界 4 项、类型及差异检查通过（部分套件重叠）。5000 条合成记录内核 P50：差异 0.338 ms、移动并落盘 36.043 ms、重开 11.287 ms、历史分组 2.924 ms；不代表整个工作台打开或最终像素显示耗时。
- 唯一保留的交付关口：发布前用更新后的 Electron 和目标构建集中复验原生拖入、中文输入、关闭保存与安装启动。当前已有 Dev 身份为 `3715149e6-dirty`，不因验收中断用户工作。旧清单不作为逐项扩展任务，仅在出现可复现的数据损坏、权限越界、关键流程故障或显著回退时重新打开。

## 首轮架构结论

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
- 关联目录相对图片首轮：同目录 `design.md`、`design.TXT`、`design.html` 和 `local.svg`（20×20）。改前 Markdown 图片自然宽度为 0，HTML 触发 `error`；改后独立 Chromium 快速预览和分屏均读到宽度 20，HTML 触发 `load` 且脚本继续运行。TXT 只在显式格式化时显示图片。10 次切换回原文后，10 个 Blob URL 均已释放。此项不等于完整 Electron 或进程内存验收。
- 限制：只解析文档同目录及后代目录、当前授权索引中的图片。HTTP 测试覆盖重名、子目录、中文编码、父目录、符号链接、非图片、票据篡改、暂停授权、关闭重开。HTML 仅处理不超过 1 MiB 的 UTF-8 预览中静态 `img[src]`，保留原文件与沙箱，不替换含 `base[href]` 的页面；每页最多处理 256 个引用。Markdown 最多 256 个不同引用、4 路并发。本阶段的图片范围不含 srcset 和运行时动态路径；CSS 与字体见后续验证。
- 独立副本首轮：从已授权关联目录将 Markdown / HTML 添加到画布，识别静态相对图片后流式暂存，使用 `assets/document-images/` 按内容摘要和规范扩展名去重，索引只记录相对名及对象标识。正文不改写；Markdown 卡片保存索引摘要，HTML 资源文件名包含索引摘要。保留项目已有直接文档、图片和纯文本路径，不对 TXT 内容隐式抓取附件。项目副本读取只走项目内资源，不回退关联目录。
- 验证：真实内核导入同内容不同名的两张 SVG 只保存一个对象；第二张图片不存在时不新增卡片、不留下该次暂存目录；同路径替换再导入，旧版与新版保留各自字节。删除外部目录、关闭并移动临时项目目录后重新打开，独立 Chromium 的快速预览及分屏均读到 Markdown 的 20×20 SVG、原文仍保留相对路径，HTML 收到图片加载成功事件。此为同机迁移，不是跨机器或正式安装包验收。
- 边界：首轮只覆盖关联目录添加到画布，单份源文档解析上限 1 MiB、最多 256 个静态引用、单图 64 MiB、单份累计 128 MiB。超限或非 UTF-8 HTML 保留原有单文件导入，不承诺附图；Markdown 在检测到图片语法且超限时明确拒绝。源缺失不发布残缺卡片；最终发布阶段磁盘故障或取消放置可能留下未引用的共享对象，不自动删除。后续需评估多文件 HTML、直接拖放和 Agent 投递的显式授权、失败反馈与外部修改刷新。不开放通用目录访问、不放宽 CSP、不取消沙箱。

### Agent 独立交付（真实 MCP HTTP 会话）

- 改前：显式传入不含 CSS 的资源列表，旧工具忽略未知字段，仍报告成功。改后：`deliver` 的可选 `resourceFiles` 仅允许复制列出的静态依赖，不扫描或关联来源目录。空列表同样禁用关联；省略该参数保留旧行为。Agent 必须先确认当前工具声明该字段。未增加 MCP 工具或自动重试。
- 验收：Markdown 和 HTML 两张卡共用一个画框；遗漏样式表或间接配图时报出相对路径，场景未追加；完整交付后关闭项目、删除来源、重开，能读取配图和重写后的样式表。无依赖图片与 Markdown 同批交付不调用目录关联。按 `artifactId` 原位更新时移除失效资源包引用，用户仅更改资源包也触发冲突保护。失败不等于所有已落盘对象均回滚。
- 完整桌面 18 文件 102 项、独立 Node 3 文件 37 项（共享内核测试）、类型检查通过。未在旧的常驻开发主进程中调用新参数，未修改用户已安装的 Agent 技能。

### 从 Finder 添加文档与一次性导入目录

- 先前已关联文档从素材栏添加会复制资源，直接拖入仅取正文。现在桌面端按完整路径匹配已授权索引，命中后复用同一个文件 ID 和复制流程。未关联的单个文件仍不授权相邻文件。
- 拖入未关联的完整文件夹时，桌面专用 `document-folder/prepare` 校验房间身份，仅枚举顶层（最多 2000 项），选择唯一文档或唯一 `index.html` / `index.htm`，歧义时停止。只收集入口的静态依赖，不创建长期关联。新入口明确拒绝超过 1 MiB 或非 UTF-8 的 HTML，不静默降级。返回卡片交给画布原有撤销栈，内核不直接追加场景。
- 真实 HTTP 临时项目：HTML 与 Markdown 共用同一张 PNG，未引用的 PNG 不入包，删除来源后 CSS 和图片仍可读取，关联目录和场景均为空。覆盖嵌入端拒绝、过期房间、多入口、目录符号链接和暂停授权。桌面 18 文件 101 项、独立 Node 3 文件 36 项（含重复覆盖的内核测试）、类型检查通过。已验证源码 Electron 的拖放路径和文件夹识别，当前 Dev 主进程早于新增接口，完整拖入至重开仍需新版主进程复验。

### HTML 样式表、背景与字体（独立 Chromium 与临时生产内核）

- 关联目录和从中添加的独立副本支持相对路径 `<link rel="stylesheet">`、`<style>` 及 `style` 属性的 CSS `url(...)` 图片、`@font-face` 本地 WOFF2 / WOFF / TTF / OTF 字体。外部样式表以自身目录为起点，例如 `styles/main.css` 可引用 `../fonts/Body.woff2`，不得越出 HTML 所在目录。CSS、字体不列入素材列表，不开放独立原始文件入口。仅对签名精确匹配且浏览器声明为字体加载的请求保留沙箱所需的 null-origin CORS，未放宽页面 CSP。
- 复现：临时 `design.html` 引用 `styles/main.css`，外部样式指定正文颜色 `#102030`、仓库内 Assistant-Regular.woff2、带中文和空格的 `../images/图%201.svg`，内联样式表及元素属性各引用 `local.svg`。在关联目录及删除源目录后迁移的项目中分别打开 Quick Look 和分屏。4 组均测得颜色 `rgb(16, 32, 48)`、字体 `loaded`、三处背景图解码宽度 `29 / 20 / 20`，普通 img 宽 20，沙箱来源仍不透明。仅 WOFF2 经过浏览器字体解码实测。自动化覆盖扫描列表、暂停授权、未签名 CSS 拒绝、资源缺失时不添加残缺卡片和离线重开。完整桌面套件 17 文件 96 项及 TypeScript 检查通过。
- 限制：CSS 512 KiB/份，字体 12 MiB/个，文档资源累计 128 MiB，最多 256 个不同资源。此轮只处理 UTF-8 静态引用，不打包 `@import`、外部 JavaScript、远程资源、动态路径或带 `<base href>` 的页面。不代表任意网站都可完整离线运行。
- 后续验收：文档编辑撤销与保存、混合分屏焦点及恢复、多 HTML 运行与关闭释放，再评估 PDF、动图、视频和三维格式。真实 Electron 全流程未由组件测试替代。

## 首轮审查验证

在 `excalidraw/` 执行，10 个文件、64 项通过；这是 L1 定向验证，不是完整发版验收。

```bash
node_modules/.bin/vitest run scripts/upstreamBaseline.test.ts apps/image-board-desktop/{kernel/kernel.test.ts,kernel/generation/engine.test.ts,src/client/sceneSync.test.ts,src/canvas/binaryImageLoader.test.ts,src/generation/GenerationComposer.test.ts,src/ui/ProjectLoading.test.tsx,src/ui/splitLayout.test.ts,src/workspace/workspace.test.tsx,electron/desktopRuntimeConfig.test.ts}
```
