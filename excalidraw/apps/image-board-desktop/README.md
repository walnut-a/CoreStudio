# CoreStudio Desktop

CoreStudio 是基于 Excalidraw 的本地优先图像画板。本目录包含 Electron 桌面端、renderer、Local Bridge、CLI 和本地 Agent 集成资源。

当前源码采用 Electron 44.2.0，运行最低要求为 macOS 13；本地开发需要 Node.js 22.12.0 或更高版本。正式发布支持范围仍以对应版本的发布说明为准。

## 产品路径

- 在“图片资产”面板标题栏点击“网格查看”进入查看模式；网格左上角提供“返回画布”。查看模式以网格浏览画布中的图片，点击打开原图，支持适应窗口、原始尺寸及前后切图；关闭详情返回原滚动位置。浏览不改变原画布布局，也不接受拖拽、批注或编辑命令，外部图片接纳和 Agent 更新继续同步。
- CoreStudio 内使用底部输入框进行单次生成。
- Codex、Cursor、Claude Code、WorkBuddy、千问办公中国版和豆包工作的本地任务负责 Agent 工作流；[接入指南](docs/agent-integration-user-guide.md)说明各宿主浏览器、安装目录和权限差异。
- Agent Board 提供画布查看、选择、标注和结果确认。
- 支持 WebMCP 的浏览器 Agent 可从本地 Agent Board 读取脱敏画布上下文，并执行定位、选择等可逆操作。
- CLI / Local Bridge 负责受控读取和写回，不直接修改项目文件。

## 从本机地址添加文件

在桌面端右侧切换到「项目素材」，点击列表顶部的「添加素材」，可选择本地文件或从剪贴板粘贴文件地址。

也可以点击画布空白处，按 `⌘V` 粘贴 `file:///…` 地址或 Finder 复制的绝对路径。也可以把本地文件链接拖到画布上的目标位置。支持 HTML、Markdown、TXT 和图片。一次可粘贴最多 32 个文件，每行一个，整批可以一次撤销。

画布只导入指定的文件，不会关联所在目录或跟随原件更新。网页依赖同目录的图片、样式等资源时，请拖入完整的文档文件夹。文字编辑和网页内的粘贴保持原有行为。

## 外部图片自动接纳

项目加载后，把 PNG、JPEG/JFIF、WebP、AVIF、GIF、BMP、ICO 或静态 SVG 放进项目根目录或普通子目录，CoreStudio 会就地登记原图，补齐画布图片和显示缓存。只有根目录 `inbox/` 子树会复制到 `assets/`，并保留 inbox 来源文件。公开整理入口为 `project.json` 的 `layout.order` 与 `layout.elements`，可在外部编辑顺序和坐标；原生场景继续完整保存，应用负责核对与同步。出现冲突时通过“处理文件变化”查看并选择保留版本。原图仍在但两份业务文件都不可用时，重新打开项目可预览并从原图重建。字段、恢复边界与容量证据见[开放项目数据协议](../../../docs/doc/corestudio-open-project-contract.md)。

接纳按内容去重，删除或撤销后不会因重扫复活。自动接纳始终随已加载项目静默运行，无需开关、专门面板或扫描操作；文件修好后会自动重试，来源不明的受管图片只在已有项目数据报告中提供确认；自动追加不移动原有内容、选区或视口。仅处理已加载项目，退出应用后停止；缓存、导出、隐藏/临时文件、链接和嵌套项目不纳入扫描。单文件上限 64 MiB、6400 万像素，SVG 不接受外部资源或活动内容。

所有图片输入入口共用同一份 [图片格式协议](../../../docs/spec/2026-09-14-corestudio-image-format-protocol.md)。完整扫描规则、异常处理和验收记录见 [外部图片接纳需求](../../../docs/spec/2026-09-05-corestudio-external-image-intake.md)。

## CLI

CLI 分为四组：

- `read`：状态、项目、记录、健康报告、场景、选区、图片路径和 Board URL。
- `write`：图片、prompt 和 CoreStudio 生成请求。
- `edit`：定位和选择现有画布元素。
- `bash`：当前会话环境和示例。

源码运行示例：

```sh
node bin/corestudio.cjs read status --json
node bin/corestudio.cjs read selection --json
node bin/corestudio.cjs read image-paths --selection --json
node bin/corestudio.cjs write image ./result.png --origin agent-board --json
node bin/corestudio.cjs edit locate --file-id <fileId> --json
```

CLI 是 Local Bridge 的薄客户端。所有项目写入由 CoreStudio 校验并通过事务保存。

## 验证分级与开发

从仓库 `excalidraw/` 目录运行：

```sh
corepack yarn vitest <相关测试文件> --run
corepack yarn test:typecheck
```

默认从最低充分层级开始，同类小调整合并后再验收：

| 层级 | 触发场景 | 入口 |
| --- | --- | --- |
| L1 定向验证 | 文案、简单样式、局部逻辑、小范围重构 | 相关 Vitest、静态检查、必要的 `test:typecheck` |
| L2 组件验收 | 复杂组件结构、输入行为、响应式、主题 | Composer Lab 等生产组件入口及相关定向测试 |
| L3 源码 Electron | 窗口、字体、系统缩放、跨层 CSS、菜单、IPC、文件选择、Electron 行为 | `corepack yarn dev:desktop` |
| L4 打包验收 | 构建、资源装载、签名、安装包、打包或发版准备 | `preview:desktop`、packaged smoke 或正式打包链路 |

打包不是普通 UI 修改的默认验证。完整 `corepack yarn test:desktop` 只在收尾或高风险改动时运行一次；已经取得更高层级充分证据时，不机械重复同类低价值流程。

测试维护优先覆盖当前行为与安全边界，不再为历史重构、已删除功能或旧稿像素值保留源码字符串清单。精简依据、覆盖对应关系与验证记录见[测试维护说明](../../../docs/doc/corestudio-test-maintenance.md)。

桌面测试的其他固定入口：

| 场景 | 命令 | 说明 |
| --- | --- | --- |
| 全量一次性 | `corepack yarn test:desktop` | 固定使用 Vitest `run`，默认最多 2 个 worker |
| 交互式 watch | `corepack yarn test:desktop:watch` | 唯一明确的全量 watch 入口 |
| CI | `corepack yarn test:desktop:ci` | 与本地全量入口共用 runner、锁和 worker 边界 |
| Agent 纵向集成 | `corepack yarn --cwd apps/image-board-desktop test:agent-integration` | 纯 Node，真实 CLI/HTTP/房间/磁盘，无 DOM 或桌面 renderer；CI 独立执行 |

全量入口由统一 Node runner 管理。`CORESTUDIO_TEST_MAX_WORKERS=<正整数>` 可显式覆盖 worker 上限，`CORESTUDIO_TEST_TIMEOUT_MS=<毫秒>` 可覆盖默认 30 分钟超时；watch 默认不设置超时。同一 Git 仓库默认只允许一套全量桌面测试，活跃锁会报告已有 runner 的 PID、启动时间和退出命令。只有经过明确判断的特殊场景才可使用 `CORESTUDIO_TEST_ALLOW_CONCURRENT=1` 绕过互斥。

### Artifact Engine

单页的视口、输入和隔离策略在[独立 Playground](../../packages/artifact-engine/README.md)验证。画布缩放、聚焦和多页性能在 HTML Canvas Lab 验证，两者使用同一个 Viewer。

从本目录运行以下命令，用后台 Chrome 验证素材导入、网页内输入与滚动、画布删除、切换宽度、快速预览、分栏和两种对比入口。

```sh
corepack yarn build
node scripts/check-artifact-workbench.mjs
```

脚本使用临时项目、构建后的渲染层与 preload、源码内核。原生 IPC 由测试宿主提供，系统文件选择和窗口焦点仍需 L3 验收。

### Composer Lab

生成输入框的结构、样式或编辑行为优先在 Composer Lab 中调试：

```sh
corepack yarn dev:composer
```

该命令只启动 Vite renderer，并打开 `http://127.0.0.1:5174/composer-lab.html`，不启动 Electron、Bridge 或项目房间。Lab 直接引用客户端的 `GenerateDialogComposerSection`、Lexical 输入框、`GenerateImageDialog.css`、`App.css` 和设计 token，不维护第二套输入框实现。

Lab 内置空内容、短文字、长文字、一张参考图、三张参考图混排、参考图上限提示和待确认参考图场景，可切换 `360px`、`480px`、`640px` 宽度和浅色、深色主题。选图、发送和配置状态由浏览器内的薄 mock 提供，不读取正式版配置或项目数据。当前场景、主题和宽度会写入 URL 查询参数，可直接保存成稳定的截图地址。

复杂输入框改动的 L2 验收顺序为：

1. 在 Composer Lab 中完成布局和编辑行为调试。
2. 运行输入框与 Lab 的定向自动化测试。
3. 只有证据表明改动涉及真实窗口字体、缩放、跨层 CSS 或 Electron 事件边界时，才升级到 L3。

`composer-lab.html` 是 Vite 开发入口，不属于正式 renderer 的 `index.html` 构建入口，也不会进入 Electron 安装包。

## 长任务执行协议

- session、cell 或 job ID 代表任务仍在运行。暂时没有输出时必须继续轮询原任务，不能重新执行同一条命令。
- 启动全量测试、构建或打包前，先检查同一仓库是否已有等价任务。
- 定向测试优先于全量测试；开发过程中不要反复运行全量套件。
- 不并行运行两套全量 Vitest，也不默认把全量 Vitest、多个 Vite build 和 packaging 同时启动。
- 取消或放弃任务前，必须等待 runner 完成进程树清理和残留复查。复查应使用当前仓库 cwd、已记录的 PID/PPID/PGID 和完整命令行，禁止使用 `killall node` 或宽泛 `pkill`。

`dev:desktop` 是源码桌面开发的固定入口。它会解析当前 workspace 的 Electron 绝对路径，并把应用绝对路径、独立 `.electron-dev-profile`、renderer 端口 `5174`、调试端口 `9331`、Agent Bridge 端口 `60910` 和开发 session 绑定到同一次启动。打包预览固定使用 `.electron-preview-profile`、调试端口 `9332`、Bridge `60913`。两者不会共享 profile、端口或 session。

主进程把运行身份写入各 profile 的 `runtime-identity.json`，并以 `[corestudio:runtime-identity]` 单行 JSON 输出。字段包括 runtime mode、实例类型、应用名、可执行文件、app path、user-data-dir、renderer URL、调试端口、Bridge/session、主 PID/PGID、Git 短 SHA/dirty、版本和构建标识。源码开发版和打包预览版在窗口右下角显示 `SOURCE DEV` 或 `PACKAGED PREVIEW` 与构建标识，供人工辨认；正式版只保留机器可读身份，不在产品界面显示常驻徽标。显示文本不能作为自动化选实例的证据。

GUI 自动化操作前必须运行：

```sh
corepack yarn verify:desktop:source
corepack yarn verify:desktop:preview
```

校验器同时核对身份文件、精确 PID/PGID、可执行文件路径、user-data-dir 和调试端口。字段错误、身份不完整或未指定目标时发现多个实例都会快速失败，并列出冲突命令与精确 PGID 退出提示。

这些边界由主进程强制执行，而不只是文档约定：源码被裸 Electron 启动、人工使用 `qa` runtime，或给开发版注入其他 Bridge、设置目录、profile/session 时都会直接启动失败。`smoke:packaged` 会先在隔离目录中验证无 runtime 覆盖的正式包身份，再验证仅供自动化检查使用的 `qa` runtime；人工 UI 验收必须使用 `CoreStudio Dev`。若已有开发版实例，复用它，或者精确关闭后通过固定入口重启，不能另建临时应用名、端口或 profile。

正式版和开发版的默认运行身份如下：

| 项目 | 正式版 | 源码开发版 | 打包预览版 |
| --- | --- | --- | --- |
| 界面标识 | 无常驻徽标 | `SOURCE DEV` | `PACKAGED PREVIEW` |
| 应用名 | `CoreStudio` | `CoreStudio Dev` | `CoreStudio Preview` |
| Bundle ID | `com.corestudio.desktop` | Electron 开发运行时 | `com.corestudio.desktop.dev` |
| Debug | 无固定调试端口 | `9331` | `9332` |
| Agent Bridge | `127.0.0.1:60909` | `127.0.0.1:60910` | `127.0.0.1:60913` |
| 用户配置 | 正式全局目录 | `.electron-dev-profile` | `.electron-preview-profile` |

这些运行身份彼此隔离，但项目所有权不会隔离：同一个项目路径同时只能由一个 Electron 进程打开。另一个 Electron 若尝试打开同一项目会被明确拦截；需要多端协作时，保留一个 Electron 作为房间宿主，其余参与者通过浏览器 Agent Board 加入。

本地打包验收使用独立开发包：

```sh
corepack yarn --cwd apps/image-board-desktop package:dev:dir
corepack yarn --cwd apps/image-board-desktop open:dev:packaged
```

产物位于 `apps/image-board-desktop/release-dev/mac-arm64/CoreStudio Dev.app`。人工预览必须通过固定 `open:dev:packaged` 入口启动，才能取得 `PACKAGED PREVIEW` 机器身份；直接双击只保留与正式版隔离的兼容开发身份，不属于可被自动化接受的预览实例。`release/mac-arm64/CoreStudio.app` 始终是正式身份，不用于本地开发验收。

Electron UI、项目读写和退出流程验收必须使用临时项目，不能把正式用户项目同时交给正式版与开发版。需要验证房间协作时，启动一个 Electron 宿主，并用一个或多个浏览器 Agent Board 连接该宿主。

`start:desktop` 保留为兼容别名。多项目并行开发时不要使用全局 `electron`、 `electron .`、`open -a Electron`、`killall Electron` 或 `pkill -f Electron`。

详细契约见：

- [Agent CLI Contract](docs/agent-cli-contract.md)
- [本地 Agent 集成使用说明](docs/agent-integration-user-guide.md)
- [Agent 集成架构与迭代原则](docs/agent-integration-architecture-and-principles.md)
- [Seedream / 即梦服务接入说明](docs/seedream-provider-integration.md)
- [本地多 Agent 集成方案](docs/local-agent-multi-host-integration-plan.md)
