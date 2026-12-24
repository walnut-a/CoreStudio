# CoreStudio Agent 集成安装指南

<!-- 自动生成。 -->

# CoreStudio 本地 Agent 集成使用说明

<!-- 自动生成：node docs/agent-integration/generate.mjs；禁止直接编辑 -->

## English

Use CoreStudio in your Agent

Connect an agent to your local project with the shared Skill and CLI or stdio MCP. It can read your selection, add an editable diagram, or leave a Markdown note on the canvas.

### Install CoreStudio

If CoreStudio is not installed, download the latest signed macOS release from GitHub. Installation itself does not need an open window. Start CoreStudio with Agent Bridge enabled only when connecting to a project; the target project does not need an open desktop tab.

### Install or update once

Install from Agent integration in Settings or run the bundled command below. Copy the Skill path and MCP configuration from Settings.

### Start a fresh Agent conversation

A conversation that was already open may not rescan newly installed Skills. Start a new local conversation before first use.

```sh
/bin/bash "/Applications/CoreStudio.app/Contents/Resources/agent-integration/setup.sh"
```

These instructions require integration 3.0 or later (check corestudio --version --json). For stdio MCP, configure the absolute path to corestudio and the single argument mcp. If your client does not scan the shared Skill directory, import the Skill path shown in Settings.

Connect to my chosen CoreStudio project and read its board and selection.

### 1. Installation integrity

This command does not require an open project or a reachable Local Bridge.

`corestudio --version --json`

### 2. Local connection

Run this after CoreStudio is open. It reports Bridge state without changing project data; after a Board claim, project commands use the task session binding.

`corestudio read status --json`

Read Local Bridge and current-project status without changing project data.

```sh
corestudio read status --json
```

Read the current canvas selection and stable image references.

```sh
corestudio read selection --agent-session <sessionRef> --json
```

Get the stable local Agent Board URL for the current project or project chooser.

```sh
corestudio read board-url --json
```

Create an HTML presentation. Update the same card with --element-id and --expected-version from the write receipt.

```sh
corestudio write html --file /absolute/path/review.html --request-id <requestId> --agent-session <sessionRef> --json
```

Add a Markdown file as an editable note on the canvas.

```sh
corestudio write markdown --file /absolute/path/notes.md --request-id <requestId> --agent-session <sessionRef> --json
```

Write an existing local generated image and its actual final prompt through CoreStudio validation and persistence; omit the prompt only when none is available.

```sh
corestudio write image /absolute/path/result.png --source-type generated --request-id <requestId> --origin agent-board --prompt "<finalPrompt>" --agent-session <sessionRef> --json
```

Inspect a PNG preview of the diagram.

```sh
corestudio read preview --diagram-id <diagramId> --agent-session <sessionRef> --json
```

Convert Mermaid input into native editable Excalidraw elements in the project.

```sh
corestudio write diagram --format mermaid --file /absolute/path/process.mmd --request-id <requestId> --anchor auto --agent-session <sessionRef> --json
```

Use Mermaid for simple flowcharts and sequences. Use skeleton for callouts, comparisons, matrices, timelines and concept diagrams. Read registered file IDs with `read_workspace()` and preserve the source aspect ratio. Use `roughness: 0`, strokes of 1.5–2 px, sans-serif text, clear type levels and space for labels. Write the diagram with `write_diagram`, inspect its inline PNG with `read_preview({ diagramId })`, and revise with `write_diagram({ diagramId, replace: true, requestId })`.

#### Image callout

```json
[
  {"id":"product","type":"image","x":0,"y":0,"width":180,"height":180,"fileId":"<fileId>"},
  {"type":"line","x":115,"y":65,"points":[[0,0],[90,-30],[135,-30]],"roughness":0},
  {"type":"text","x":260,"y":18,"text":"快拆拨杆","fontFamily":2,"fontSize":24,"strokeColor":"#263238"},
  {"type":"text","x":260,"y":60,"text":"推至止点后取出模块","fontFamily":2,"fontSize":16,"strokeColor":"#263238"}
]
```

#### Comparison

```json
[
  {"id":"a","type":"rectangle","x":0,"y":0,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"方案 A","fontFamily":2,"fontSize":18}},
  {"id":"b","type":"rectangle","x":220,"y":0,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"方案 B","fontFamily":2,"fontSize":18}},
  {"type":"text","x":0,"y":100,"text":"卡扣固定","fontFamily":2,"fontSize":20,"strokeColor":"#263238"},
  {"type":"text","x":220,"y":100,"text":"旋钮固定","fontFamily":2,"fontSize":20,"strokeColor":"#263238"}
]
```

#### 2×2 matrix

```json
[
  {"type":"text","x":0,"y":0,"text":"成本 × 维护频率","fontFamily":2,"fontSize":28,"strokeColor":"#263238"},
  {"id":"a","type":"rectangle","x":0,"y":60,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"低成本／低频","fontFamily":2,"fontSize":18}},
  {"id":"b","type":"rectangle","x":204,"y":60,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"高成本／低频","fontFamily":2,"fontSize":18}},
  {"id":"c","type":"rectangle","x":0,"y":156,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"低成本／高频","fontFamily":2,"fontSize":18}},
  {"id":"d","type":"rectangle","x":204,"y":156,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"高成本／高频","fontFamily":2,"fontSize":18}}
]
```

#### Timeline

```json
[
  {"id":"a","type":"rectangle","x":0,"y":0,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"需求确认","fontFamily":2,"fontSize":18}},
  {"id":"b","type":"rectangle","x":250,"y":0,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"试制","fontFamily":2,"fontSize":18}},
  {"id":"c","type":"rectangle","x":500,"y":0,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"验收","fontFamily":2,"fontSize":18}},
  {"type":"arrow","x":180,"y":38,"width":70,"height":0,"start":{"id":"a"},"end":{"id":"b"},"roughness":0,"strokeWidth":1.5,"strokeColor":"#52716b"},
  {"type":"arrow","x":430,"y":38,"width":70,"height":0,"start":{"id":"b"},"end":{"id":"c"},"roughness":0,"strokeWidth":1.5,"strokeColor":"#52716b"}
]
```

#### Mind map

```json
[
  {"id":"root","type":"rectangle","x":0,"y":70,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"设计验证","fontFamily":2,"fontSize":18}},
  {"id":"fit","type":"rectangle","x":290,"y":0,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"装配间隙","fontFamily":2,"fontSize":18}},
  {"id":"life","type":"rectangle","x":290,"y":140,"width":180,"height":76,"roughness":0,"strokeWidth":1.5,"backgroundColor":"#f4f6f5","label":{"text":"使用寿命","fontFamily":2,"fontSize":18}},
  {"type":"arrow","x":180,"y":100,"width":110,"height":-60,"start":{"id":"root"},"end":{"id":"fit"},"roughness":0,"strokeWidth":1.5,"strokeColor":"#52716b"},
  {"type":"arrow","x":180,"y":110,"width":110,"height":60,"start":{"id":"root"},"end":{"id":"life"},"roughness":0,"strokeWidth":1.5,"strokeColor":"#52716b"}
]
```

### The Skill is installed, but browser tools are missing.

Use a local task; start a new task after installing the Skill or changing connectors.

Check whether the current task can read the live Board page.

Without browser tools, copy the complete connection instructions from the original Board into the local task; keep that page open without refreshing.

Do not treat HTTP 200, WebFetch, previews, or extension installation as an active browser connection.

Do not guess a nonce, install extensions automatically, or access unrelated tabs.

The task reads the real page nonce and claims it, or explicitly completes CLI claiming with the original copied reference.

### The current task cannot access local files.

Use a task with local command or stdio MCP access on this Mac.

Install the shared integration and copy the Skill path or MCP configuration from Settings.

Do not invent account, cloud, or custom workspace paths.

Do not expose the local Bridge publicly to bypass cloud isolation.

The local task discovers the Skill and uses its recorded absolute CLI path to read version and local status.

### The Agent can show an image, but no readable local original is available for writeback.

Check the current task’s image tools and account capabilities; a chat preview is not an original file.

Save or download the generated original to a path readable by the local task, retain the actual final prompt and references, then write it through the CLI.

Export visible reference regions per element with read image-paths --visible; re-export expired temporary files. Use CoreStudio generation only with user authorization if native tools are unavailable.

Do not pass cloud-only paths, thumbnails, or webpage URLs as local originals.

Do not paste into the browser or replace cropped references with full originals.

The write receipt reports persisted: true and a record or canvas reread finds the result; never blindly retry paid generation.

### The current Agent conversation may not have rescanned Skills installed after it started.

Start a fresh local Agent conversation and retry the same natural-language task.

Do not reinstall repeatedly to hide a conversation discovery problem.

Confirm the new conversation recognizes the CoreStudio Skill before running project commands.

### The graphical Agent host may not inherit the terminal PATH that includes ~/.local/bin.

Let the installed Skill use the absolute CLI path recorded by CoreStudio.

Do not create another CLI copy or edit the managed Skill by hand.

Run corestudio --version --json through the path recorded by the Skill.

### CoreStudio is not running, or the local session has not become reachable yet.

Open the installed CoreStudio app, wait for it to finish starting, then run read status once.

Do not bypass Local Bridge by editing project files directly.

corestudio read status --json returns a structured status response.

### The Bridge is available, but this Agent task has not claimed and bound a project yet.

Ask the Agent to list CoreStudio projects, open the stable project chooser, and claim the selected Board.

Do not invent a project path or reuse an old board token URL.

Read project with the same Agent session reports the intended bound project before any write operation.

### The managed Skill, CLI wrapper, or integration contract is missing or out of date.

Open Application Settings → Agent integration and use Update or Repair for local agents.

Do not overwrite a user-modified Skill without reviewing the conflict shown by CoreStudio.

corestudio --version --json reports the current integration contract.

### Agent sessions end when CoreStudio restarts.

Keep CoreStudio open and let the Skill establish a new Agent session for the current conversation.

Do not reuse or persist the old session reference.

Retry the read or write through the Skill and confirm the new session is accepted.

### The Agent Board page was idle for a while, or CoreStudio restarted, so its room connection expired.

Use Refresh page in the Board recovery view to establish a new room connection.

Do not assume the desktop active tab changed the Agent project, and do not rely on automatic refresh for unsaved edits.

The same stable Board reopens its bound project and returns to the editable canvas.

### CoreStudio image generation is either not authorized for local agents or no current provider is configured.

Review local agents in Agent integration settings and configure the image service separately if needed.

Do not pass provider, model, API key, or base URL through the CLI.

Read capabilities reports supported, authorized, and configured as true before generation.

## 简体中文

在你的 Agent 中使用 CoreStudio

安装通用 Skill，通过本地 CLI 或 stdio MCP 将 Agent 连到项目。它可以读取选区、画可编辑的讲解图，也可以在画布上留下 Markdown 笔记。

### 安装 CoreStudio

尚未安装时，从 GitHub 下载最新签名 macOS 版本。安装集成本身不要求打开窗口；需要连接项目时再启动 CoreStudio 并开启 Agent Bridge，目标项目不需要预先打开桌面标签。

### 安装或更新一次

在应用设置的「Agent 集成」中安装，或执行下方随包命令。装好后可复制 Skill 路径和 MCP 配置。

### 新建 Agent 对话

已经打开的对话可能不会重新扫描刚安装的 Skill。首次使用前请新建一个本地对话。

```sh
/bin/bash "/Applications/CoreStudio.app/Contents/Resources/agent-integration/setup.sh"
```

此流程适用于集成 3.0 及以上版本，可用 corestudio --version --json 查看。本地 MCP 配置使用 corestudio 的绝对路径，启动参数为 mcp。客户端未扫描通用目录时，可从设置复制 Skill 路径并导入。

连接我选择的 CoreStudio 项目，读取画布与选区。

### 1. 安装完整性

这个命令不要求当前已经打开项目，也不要求 Local Bridge 可达。

`corestudio --version --json`

### 2. 本地连接

打开 CoreStudio 后再运行。它只报告 Bridge 状态，不修改项目数据；认领 Board 后，项目命令使用任务 session 绑定。

`corestudio read status --json`

只读检查 Local Bridge 与当前项目状态，不修改项目数据。

```sh
corestudio read status --json
```

读取当前画布选区与稳定图片引用。

```sh
corestudio read selection --agent-session <sessionRef> --json
```

取得当前项目或项目选择页的稳定本地 Agent Board 地址。

```sh
corestudio read board-url --json
```

创建本地 HTML 演示。用写入回执中的 elementId 和 version 作为 --element-id 与 --expected-version，可原位更新卡片。

```sh
corestudio write html --file /absolute/path/review.html --request-id <requestId> --agent-session <sessionRef> --json
```

把 Markdown 文件的内容写成可在画布中编辑的笔记。

```sh
corestudio write markdown --file /absolute/path/notes.md --request-id <requestId> --agent-session <sessionRef> --json
```

通过 CoreStudio 校验和持久化写回本地生成图片及其实际最终提示词；确实没有提示词时可以省略。

```sh
corestudio write image /absolute/path/result.png --source-type generated --request-id <requestId> --origin agent-board --prompt "<finalPrompt>" --agent-session <sessionRef> --json
```

预览讲解图并检查文字和引线。

```sh
corestudio read preview --diagram-id <diagramId> --agent-session <sessionRef> --json
```

把 Mermaid 输入转换为项目中的原生可编辑 Excalidraw 图元。

```sh
corestudio write diagram --format mermaid --file /absolute/path/process.mmd --request-id <requestId> --anchor auto --agent-session <sessionRef> --json
```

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

### 已安装 Skill，但任务没有可用的浏览器工具。

先确认是本地任务；安装或更改连接器后新建任务加载工具。

检查当前任务是否能读取实际 Board 页面。

无法使用浏览器工具时，从原 Agent Board 复制完整连接指令到目标本地任务；复制后保留原页，不刷新。

不要将 HTTP 200、WebFetch、预览或扩展已安装当作浏览器已连接。

不要猜 nonce，不自动安装扩展或操作用户其他标签页。

任务能从目标真实页面读取 nonce 并认领，或明确通过原页面复制引用完成 CLI 认领。

### 当前任务无法访问本机文件。

使用当前 Mac 上可以执行命令或连接 stdio MCP 的本地任务。

在 CoreStudio 安装通用集成，复制 Skill 路径或 MCP 配置到客户端。

不要猜测其他账号、云端或自定义 workspace 的目录。

不要把本机 Bridge 暴露到公网来绕过云端隔离。

本地任务能加载 Skill，并用其中的绝对 CLI 路径读取版本和本机状态。

### Agent 能聊天或展示图片，但没有可写回的本机原图。

检查当前任务实际图片工具与账号能力；聊天预览不是原始文件。

将宿主生成结果保存或下载到本地任务可读路径，保存真实最终提示词与参考关系，再经 CLI 写回。

参考图使用 read image-paths --visible 按元素导出可见区域；临时导出文件失效时重新导出。无原生工具时仅在用户授权后使用 CoreStudio 生图。

不要把云端路径、缩略图或网页 URL 当成本机原图。

不要通过浏览器粘贴写入，或用完整原图替代裁切参考图。

写回返回 persisted: true，重新读取记录或画布能找到结果；收费生成不能盲目重试。

### 当前 Agent 对话可能没有重新扫描对话启动后安装的 Skill。

新建一个本地 Agent 对话，然后重试同一条自然语言任务。

不要用反复重装掩盖当前对话未重新发现 Skill 的问题。

先确认新对话已经识别 CoreStudio Skill，再运行项目命令。

### 图形化 Agent 宿主可能没有继承包含 ~/.local/bin 的终端 PATH。

让已安装 Skill 使用 CoreStudio 记录的 CLI 绝对路径。

不要再复制一份 CLI，也不要手工修改受管 Skill。

通过 Skill 记录的路径运行 corestudio --version --json。

### CoreStudio 没有运行，或本机会话尚未变为可达。

打开已安装的 CoreStudio，等待启动完成，然后只运行一次 read status。

不要绕过 Local Bridge 直接修改项目文件。

corestudio read status --json 返回结构化状态。

### Bridge 已可达，但当前 Agent 任务还没有认领并绑定项目。

让 Agent 读取 CoreStudio 项目列表，打开稳定项目选择页，并认领选中的 Board。

不要猜项目路径，也不要复用旧的带 token 画布地址。

任何写入前，使用同一 Agent session 的 read project 已报告目标绑定项目。

### 受管 Skill、CLI 包装器或集成合同缺失或过期。

打开“应用设置 → Agent 集成”，执行更新或修复。

CoreStudio 提示 Skill 被用户修改时，不要直接覆盖冲突。

corestudio --version --json 报告当前集成合同。

### CoreStudio 重启后，Agent session 会失效。

保持 CoreStudio 运行，让 Skill 为当前对话重新建立 Agent session。

不要复用或长期保存旧 session 引用。

通过 Skill 重试读取或写入，确认新 session 已被接受。

### Agent Board 页面闲置时间较长，或 CoreStudio 已重新启动，房间连接因此失效。

在画板恢复提示中点击“刷新页面”，重新建立房间连接。

不要把它误判为桌面当前标签改变了 Agent 项目，也不要依赖自动刷新处理尚未保存的编辑。

同一个稳定 Board 重新打开已绑定项目并回到可编辑画布。

### 本地 Agent未获 CoreStudio 图片生成授权，或没有配置可用的当前服务。

在 Agent 集成设置中检查本地 Agent权限；需要时另行配置图片服务。

不要通过 CLI 传入 provider、model、API Key 或 Base URL。

生成前，read capabilities 同时报告 supported、authorized、configured 为 true。

## 完整工作流

# CoreStudio 本地 Agent 集成使用说明

> 本指南在 GitHub main 持续维护；版本标签保留历史快照。操作能力以本机实际安装的 CoreStudio 为准，同版本重新打包也可能存在差异。安装资源始终来自本机应用包，不从本指南下载或执行远程脚本。

“Agent 集成”让 本地 Agent 通过本地客户端安全地读取和写回 CoreStudio 项目。它不是账户连接功能；Agent Bridge 和消耗用户图片服务额度的权限分别控制。

## 工作空间与画布协作

桌面端统一显示为「项目」。打开项目直接进入画布，无需选择格式或导入。

先确认用户同意交付的内容和目标。拒绝后保持原来的交付方式。按内核返回的标识选择工具。有 `workspaceId` 时按下面的步骤选择画布，单独列在 `list_projects` 中的项目使用 `bind_project`。

1. 用 `list_workspaces()` 查看已打开的工作空间，再用 `list_boards({ workspaceId })` 核对画布、分组和 ID。遇到重名先确认。只在用户要求新建画布时调用 `create_board({ workspaceId, name, parentId })`。
2. 用 `open_board({ workspaceId, boardId })` 进入指定画布。需要网页时打开返回的临时地址，不要把凭据写进文档或日志。只有用户明确同意关页后继续投递，才传 `continuous: true`。临时网页最后一个连接断开后停投。会话最久 8 小时。
3. 用 `read_workspace()` 读取本次会话选区，或传入用户复制的 `reference`。通过 `deliver` 交付允许的文件和依赖。用唯一的 `deliveryId` 标记批次。断线重连后重新确认同一画布，再用 `read_workspace({ deliveryId })` 核对结果。切换失败、停止接收和授权失效都应停下，不能退回上一个目标。
4. 用 `end_session()` 结束协作。确认后才能重新进入。原始文件的后续变化不会同步到画布。

## 两条产品路径

| 路径 | 适用场景 | 调度者 | 写入方式 |
| --- | --- | --- | --- |
| CoreStudio 单次生成 | 在当前画布基于 prompt 和参考图快速生图 | CoreStudio | 客户端内部保存资产、记录和画布元素 |
| 在本地 Agent 中使用 CoreStudio | 分析画布、连续迭代、并行生成或组合工具 | 发起任务的 Agent | CLI / Local Bridge |

任务从哪个 Agent 发起，哪个 Agent 就是该工作流的唯一调度者；CLI / Local Bridge 只是受 CoreStudio 校验的数据通道。

## CoreStudio 单次生成

- 预选中的提示词只作为候选内容，点击输入框后才进入正式编辑状态。
- 未输入额外指令时不能提交。
- 提交后输入框自动清空。
- 一次提交可以按当前设置并行生成多张图片。
- 左侧生成记录同时展示 CoreStudio 结果和 Agent 写回结果。

## 在本地 Agent 中使用 CoreStudio

安装与首次接入步骤见上方由官网同源内容生成的指南。

安装器会把共享 CLI 安装到 `~/.local/bin/corestudio`，并将通用 Skill 安装到 `~/.agents/skills/corestudio/SKILL.md`。Agent 会先尝试直接运行 `corestudio`；如果图形客户端没有继承终端的 `PATH`，则从设置中复制 CLI 的绝对路径，不需要重复安装。

如果安装后当前 Agent 对话还没有发现新 Skill，请新建一个本地 Agent 对话再试。需要本机命令或 stdio MCP 访问能力。

Agent 默认优先使用自身图片生成能力。如果当前 Agent 没有合适的生图能力，或用户明确要求使用 CoreStudio，可以在 Agent 集成设置中开启统一图片生成权限。该权限使用用户当前选定的服务和模型并消耗对应服务商额度；Agent 不能读取凭证、切换模型或修改图片集成配置。所有连接的任务共用这个开关。

本地 CoreStudio 必须保持运行。网页画布用于连接、查看、选择、标注和确认结果，不承担图片文件传输；Agent 不会通过浏览器粘贴、拖放或模拟点击写入项目。

如果稳定画布地址已经打开，但页面尚未连接到 Agent 对话，页面会说明当前状态、下一步操作和连接成功后的结果。点击“复制连接指令”，把复制的完整内容粘贴到目标本地 Agent 对话中发送。指令包含当前页面的一次性结构化连接引用；Agent 完成身份认领后，原页面会自动进入可编辑画布，无需刷新或重新打开。

## 在对话里边做边看

CoreStudio 提供 **MCP 一等协作入口**（支持标准 stdio `corestudio mcp` 与原生 Streamable HTTP `http://127.0.0.1:<port>/mcp`），由独立于 GUI 的 `SyncKernel` 统一托管项目房间与数据通道：

- **免仪式直连绑定**：Agent 可直接调用 `list_projects` 发现所有已打开与未打开的历史项目，并通过 `bind_project` 直接绑定并按需加载，无需手动打开浏览器或复制粘贴连接指令；若在浏览器中打开了内嵌画布页，仍支持通过 `board_claim` 配对。
- **独立投递**：先确认当前 `deliver` 工具声明了 `resourceFiles`，旧内核可能忽略未知字段。示例：`deliver({ files: ["/abs/brief.md", "/abs/index.html"], resourceFiles: ["/abs/styles/main.css", "/abs/hero.png"], task: "方案评审" })`。1–32 份主文件共用一个画框；最多 256 项显式授权的资源仅按静态引用复制，须包含 CSS 间接依赖。无依赖传 `[]`，不建立目录关联。HTML 与带图 Markdown 解析上限 1 MiB。等待最终回执，进度通知不是保存成功；断线先核对画布再决定是否重试。
- **单文件投递**。新版内核省略 `resourceFiles` 时仅复制入口文件，HTML 上限 128 MiB，图片 64 MiB，Markdown 16 MiB。不收集相对依赖，不加入来源目录。
- **从选区继续**。选中两页 HTML 和批注后，点击「复制引用给 Agent」。确认项目及交付范围后，Agent 调用 `bind_project({ project: reference.projectId })` 和 `read_workspace({ reference })`，按复制时的对象读取位置、文字和项目副本。换选区不影响这次引用。引用的对象有改动或被删除时需重新复制。
- **在下方排新方案**。确认工具支持 `below` 和 `deliveryId` 后调用 `deliver({ files: ["/abs/C.html", "/abs/D.html", "/abs/E.html"], resourceFiles: [], below: reference, deliveryId: batchId, task: "首页下一轮" })`。先用 `bind_project` 选定已确认的项目。每批生成一个新的 UUID 作为 `batchId`，只有重试同一批才复用。桌面项目菜单可停止或恢复接收，恢复后旧会话需重新确认并绑定。
- **断线核对**。重新绑定原项目，确认 `read_workspace` 支持 `deliveryId` 后调用 `read_workspace({ deliveryId: batchId })`。查看 `delivery.found` 和 `delivery.positions`，只列仍在画布上的卡片。跨会话重复投递会返回冲突，`error.details.code` 为 `DELIVERY_ALREADY_PLACED`。没有批次号、工具不支持或标记已清除时，请人工核对。即使 `found` 为假也不要自动重投。
- **内嵌画布平等消费内核**：内嵌 Agent Board 与桌面端共同消费同一 `SyncKernel`，支持沙箱内联播放 HTML 卡片与全屏 Quick Look、内联编辑 Markdown 卡片、投递提示条与选区栏叠放不遮挡，以及左侧可折叠「素材与目录」抽屉（1:1 画布素材定位与关联目录一键放上画布）。
- 图片与 HTML 存入项目，Markdown 成为可编辑卡片。外部修改不影响已有副本。再次拖入同名文件会创建独立副本。仅在用户明确要求更新同一成品时，才使用同一会话内的单文件 `artifactId` 原位更新。
- 需要支持此能力的客户端和配套的 Agent 集成。通过设置更新集成，让 Agent 加载新版 Skill 或重新连接 MCP。投递由 Agent 发起，普通聊天和不支持该流程的工具不会自动发送文件。

## CLI 边界

- `read`：读取状态、项目、选区、图片路径、记录和健康报告。
- `write` 用于逐件投递成品、写入图片、提示词、文档或图表。
- `edit`：定位、选择等临时画布操作。
- `generate`：获得单独授权后，使用 CoreStudio 当前图片服务生成、写回并持久化。
- `bash`：输出当前会话环境与示例。

Agent 生成图片的写回来源统一使用 `agent-board`。

所有项目级命令复用认领时建立的 `--agent-session`。该 session 的绑定项目才是目标；桌面当前标签、是否打开目标项目和最近项目列表都不参与判断。

## 人与 Agent 的独立状态

- Home 单独显示“Agent 正在使用”，包括尚未被人打开、甚至不在最近项目列表里的绑定项目。
- 点击“打开查看”才为人创建或激活项目标签；Agent 连接不会自动打断人的当前工作。
- 关闭人的项目标签不会停止 Agent、关闭 Project Room 或弹出“Agent 正在使用”确认。保存失败仍会按正常数据保护流程提示。
- 退出 CoreStudio 或关闭 Agent Bridge 会终止当前进程中的 Agent session，之后需要重新连接和认领。

## 项目健康检查和修复

如果图片资产存在但画布找不到、生成记录无法定位或写回中断，使用项目维护中的项目数据检查和修复。画布写入会先进入当前项目房间并同步到两个画布，再由 CoreStudio 主进程统一保存；项目维护会根据元素引用关系恢复资产，不会用旧画布快照覆盖房间中的新结果。

## 外部整理与文件恢复

在支持开放项目的运行时，项目原图可以从文件夹外部添加，顺序与坐标保存在公开的 `project.json.layout`，完整原生场景仍保存在 `scene.excalidraw.json`。只改顺序不会重新排布，后台接纳也不会移动已整理的图片。不要另建旧图片索引、接纳文件或 layout 历史文件。

让 Agent 整理已有图片时，说明或沿用已确认的排序依据。已存 `layout.order` 是整理结果，素材记录时间可能由同批导入共用，都不等于真实添加先后。选择文件创建时间时按原图 birth time 排序，同时间按文件名和相对路径确定顺序；无法还原添加时间时应说明，不静默改用其他依据。需要改变画布排布时一起更新公开顺序和坐标，由 Bridge 同步，并核对原生场景及保存状态。Skill 26 补充了这条流程；使用前通过应用集成安装器更新本机 Skill。

Agent 通过 `read capabilities` 检查 `openProject`，再使用同一任务 session 的 `read status` 查看 `projectRoom.storage`。Bridge 正常不代表文件同步正常；`blocked` 时保留错误与原请求 ID，在对应项目中点击“处理文件变化”查看差异和选择版本。旧客户端缺少字段时状态未知；CLI 不提供强制覆盖命令。需要图片关联证据时读取 `read health`，身份或清单不可读时先从桌面恢复。

项目窗口仍保有画布时，可以据此恢复丢失文件；仅剩原图时，从文件夹重建会创建新项目身份，无法还原旧坐标、文字、删除意图和生成参数，Agent 需要重新认领。安装旧版客户端不会因为源码或在线文档更新而获得这些能力；更新应用后再通过应用内集成安装器更新受管 Skill。

## 常见问题

### Agent 集成检测未通过

点击当前页面给出的安装、更新或修复按钮。若应用内安装失败，再保留页面显示的路径和错误信息排查；不要手工覆盖已有 Skill。

### Agent 找不到 corestudio 命令

不要重复安装。安装后的 Skill 已记录本机 CLI 绝对路径，Agent 应改用该路径继续执行；如果当前对话连 Skill 本身也未发现，请新建一个本地 Agent 对话。

### 网页画布打不开项目

确认 CoreStudio 正在运行，并使用 Agent 集成页生成的当前项目入口。如果页面提示“画布正在等待连接 Agent”，点击“复制连接指令”，返回目标本地 Agent 对话粘贴并发送。不要刷新页面；刷新会生成新的页面连接引用。

每个本地 Agent 对话中已认领的 Agent Board 页面独立绑定它自己的项目。桌面客户端可以同时打开多个项目并停留在另一个项目标签；这不代表该对话的网页项目失效，也不要求为了继续网页任务切换桌面标签。

画布已经进入可编辑状态后，如果页面闲置过久或 CoreStudio 重新启动，页面会显示“画板连接已断开”。此时点击“刷新页面”重新连接；页面不会自动刷新，以免静默丢掉刚发生但尚未写入的操作。这个恢复提示属于网页房间连接，不表示桌面当前标签或 Agent 绑定项目发生了变化。

### 写回后找不到图片

运行项目数据检查。若资产存在但缺少画板元素，项目修复会尝试补回并重新建立生成记录关系。

### 写入失败后的恢复

CLI 图片、提示词和图表写入现在携带请求 ID。保存失败后，Agent 可在同一项目房间内用原请求 ID 继续保存，避免把同一结果插入两遍。网络断开不代表写入没有发生；重新连接或重启客户端后应先确认原画布内容。只有回执中的 `persisted: true` 才表示结果已经保存。详细协议见 [CLI contract](agent-cli-contract.md#请求身份与安全重试)。

## 在 CoreStudio 中结束单个 Agent 连接

适用于已包含此功能的构建（源码提交 `7cbce9dbf` 起）；早期同为 1.1.50 的包可能没有该入口。以客户端是否显示“结束连接”为准。

项目首页的“Agent 正在使用”按项目显示当前会话，每个会话右侧都有“结束连接”。当外部 Agent 已结束任务但没有正确退出、或你希望停止它访问项目时，可直接结束对应连接。

- 只撤销所选会话，其他 Agent、项目窗口和已保存内容保持不变。最后一个会话结束后，该项目从“Agent 正在使用”中移除。
- 旧 CLI session、画板连接及恢复凭证失效；等待中的认领或尚未提交的生图结果不能重新写回。已提交的操作不回滚。
- 这不会关闭第三方 Agent 软件，也不能保证取消已经发往外部服务的付费生成请求。
- 再次使用需要建立新的 Agent 会话并重新认领项目。此功能不等于禁用某一款宿主的全部权限。
