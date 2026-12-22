# CoreStudio Agent CLI Contract

CoreStudio CLI 是本地 Agent 与 Agent Board 使用的自动化入口，也是 Local Bridge 的薄客户端。CLI 不直接读取或修改项目文件。

## Agent Board WebMCP

CoreStudio 会在本地 `http://127.0.0.1:<port>/board/<stableBoardId>` Agent Board 页面中注册 WebMCP 工具。该能力不需要公网 MCP Server 或 CoreStudio 云端 API，也不改变 CLI / Local Bridge / Project Room 现有数据所有权。

- 未完成画布认领时，只提供 `corestudio_get_board_status`。
- 已认领且房间与画布就绪时，另提供 `corestudio_get_canvas_summary`、`corestudio_get_selection`、`corestudio_locate_element` 和 `corestudio_select_elements`。
- WebMCP 不接收项目路径，不返回绝对路径、令牌、Base64 资产或完整场景文本。
- 定位与选择只改变当前 Agent Board 参与者的视口和选区，不持久化场景内容。
- 需要图片绝对路径、项目写入或不支持 WebMCP 时，继续使用本文下述 CLI 合同。

## Tool Shape

- `read`：读取当前状态和项目证据。
- `write`：通过 CoreStudio 校验创建项目变更。
- `edit`：只改变选区、定位等临时画布状态。
- `generate`：在用户按集成明确授权后，使用 CoreStudio 当前图片服务生成并写回。
- `bash`：输出当前会话环境与示例。
- `agent`：为当前本地 Agent 对话建立短期可信身份。

## Agent Session

每个本地 Agent 对话通过 CLI 或 MCP 建立独立会话。在同一对话内继续已连接画布的任务时复用 sessionRef。

```sh
corestudio agent connect --label "当前任务" --json
```

`corestudio mcp` 提供 stdio 工具。通过 `tools/list` 读取参数契约；认领 Board 后，读选区、预览和写图复用 CLI 的同一绑定与权限。

返回的 `sessionRef` 只在当前 CoreStudio 进程内有效。同一 Agent 对话认领稳定 Agent Board 后，Bridge 把这个 session 绑定到 Board 对应项目；后续所有项目级命令都通过 `--agent-session <sessionRef>` 复用。CoreStudio 退出后旧 session 明确失效。`CODEX_THREAD_ID` 仅作为旧流程兼容入口，新 Skill 统一显式建立并复用 session。

## Read Commands

- `read status --json`
- `read capabilities --json`
- `read context --json`
- `read project --json`
- `read records --json`
- `read health --json`
- `read board --json`
- `read scene --json`
- `read selection --json`
- `read image-paths --selection|--file-ids <ids>|--all --json`：完整原始资产。
- `read image-paths --visible --element-ids <ids>|--selection --json`：逐元素导出可见参考图。
- `read board-url --json`
- `read projects --json`
- `read board-url --project <projectPath> --json`

`board-url` 返回 `http://127.0.0.1:60909/board/<stableBoardId>` 形式的项目稳定入口。地址不包含开发服务器端口、Bridge 查询参数或任何连接凭证。

带 `--agent-session` 的 `read project --json` 返回该 Agent session 所绑定项目的 `projectId`、`formatVersion`、名称、创建时间、更新时间和本地路径。`projectId` 是固定选区引用使用的非敏感稳定身份；不得用项目名或创建时间代替它进行项目匹配。

带 `--agent-session` 的 `read status --json` 和全部项目级命令都按 session 绑定解析目标。桌面客户端当前标签、是否打开目标标签以及最近项目顺序均不参与路由。目标项目没有人类标签时，Bridge 会在主进程中按需打开 Project Room；客户端只需保持运行并开启 Agent Bridge。

## 开放项目诊断（Agent integration 2.2.1 / Skill 25）

本次保持 Bridge 协议 7 兼容，沿用现有命令，增加可选能力和状态字段。以运行时返回为准，不凭应用或 Skill 版本推断本机功能。

`read capabilities --json` 的 `openProject` 在支持的新运行时返回：

```json
{ "formatVersion": 2, "externalLayout": true, "storageStatus": true, "recovery": "desktop" }
```

`formatVersion` 是运行时支持的项目格式；目标项目格式通过 `read project` 查看。`recovery: desktop` 表示修复与冲突选择通过桌面入口完成，不声明 CLI 提供重建或强制覆盖命令。

`read status --agent-session <sessionRef> --json` 的 `projectRoom.storage` 是绑定房间最近已知的存储状态：

| state | 含义 | 后续动作 |
| --- | --- | --- |
| `saved` | 房间序列已落盘，没有已知保存或外部同步错误 | 不是实时磁盘健康证明；写入仍需检查回执 |
| `pending` | 仍有未保存的房间操作 | 等待保存回执，不报告持久化完成 |
| `blocked` | 已知外部同步冲突或保存失败 | 查看 `error.code/message`，处理文件变化后重新查询 |

没有错误时 `error` 为 null。外部同步问题优先于最近一次普通保存失败显示。Bridge `ready: true`、房间 `lifecycle: active` 或两个序列相等，都不能单独否定外部文件冲突。旧运行时没有 `openProject`、没有 `storage` 或没有已加载房间时视为未知；这些字段不触发额外扫描或修改文件。

`read health` 继续负责图片、记录与元素关系检查，不先重复加载一次无关场景。项目清单无法解析、身份无法确认或格式不支持时，CLI 可能受控报错，不能承诺健康报告总可返回，更不能回退到另一个项目。根据错误从桌面打开对应文件夹进行恢复。

v2 的公开结果在 `project.json`，原生完整场景在 `scene.excalidraw.json`；不再新建旧图片记录、接纳文件或单独 layout 文件。`layout.order` 与原生层叠顺序、记录列表顺序不同；修改顺序不隐式重排。创建时间只用于新图初始排序，后发现的追加，已有排布保留。原图是素材事实来源，生成参数与用户删除意图不能由原图猜测。

有内存画布时显式恢复可以保留项目 ID；仅剩原图时显式重建会产生新身份，旧 Agent 绑定和固定引用必须重新核对。项目目录改名后以 Bridge 返回路径为准。完整格式及恢复边界见[开放项目数据协议](../../../../docs/doc/corestudio-open-project-contract.md)。

## 已有图片的公开排布整理（Agent integration 2.2.2 / Skill 26）

CLI 不提供批量重排命令。用户授权整理已有图片后，Agent 先完成目标认领，成功读取项目身份、能力、场景和存储状态；仅在 v2、`openProject.externalLayout/storageStatus` 可用且 `projectRoom.storage` 为 `saved` 时，使用公开 `project.json.layout` 入口修改授权顺序和坐标，由 Bridge 合并并写回原生场景。该入口不用于绕过 CLI、身份或保存失败；不得同时重写原生文件或修改 `sceneHash`、素材记录和内部事务。

排序依据沿用用户约定。`layout.order` 是结果，`imageRecords.createdAt` 可能是同批记录时间，都不能替代逐图添加时间证据。使用文件创建时间时读取原图 birth time，同时间按文件名和相对路径排序，重复放置保留相对顺序；创建时间缺失或不能代表添加时间时说明局限，不静默改用 mtime、ctime、随机 ID 或旧顺序。实际重排需一起更新顺序和坐标，写前核对快照并原子发布，写后按同一时间依据核对公开结果、Room、原生场景及保存状态。

## 逐件自动投递（Agent integration 3.2.0 / Skill 30）

```sh
corestudio read status --agent-session <sessionRef> --json
corestudio write artifact --file ./review.md --task "支架评审" --request-id report-1 --agent-session <sessionRef> --json
```

- 兼容 Bridge 协议 7。`read capabilities` 的 `autoDelivery.formats` 列出支持的格式。只有当前会话的 `read status` 返回 `autoDelivery.active: true` 才能自动投递。旧版没有此字段时停用。保留普通写入原有的项目绑定规则。
- CLI 先确认页面在线，锁定 `currentProject.agentRoomId`，再读取一个本地文件。专用入口 `POST /v1/scene/deliver-artifact` 校验同一 actor、同一房间与页面在线状态。每次传递 `roomId`、`task`、`artifactId`、`requestId`、`format` 及成品内容。只收单图或一份非空 UTF-8 Markdown / HTML（各不超过 256 KiB）。请求不接受指定元素替换、批量文件或试写。图片沿用生成来源 `agent-board`，支持 `--prompt`、`--reference-file-ids`、`--reference-element-ids`。
- MCP 工具 `deliver`（替代早期单文件 `deliver_artifact`）接受 `file` 或 `files`（1–32 个本机绝对路径）、`task` 及可选的 `sessionRef`、`artifactId`、`requestId`、`prompt`、`referenceFileIds`、`referenceElementIds`，并自动绑定产物所在目录。不通过网页或文件系统监听发送。
- `--task` 是 1 至 80 个字符的单行标题，同一对话中同标题共享 Frame。`--artifact-id` 最长 128 个字符，缺省用源路径的摘要。新版本沿用原标识，新方案另取标识。会话或房间重建后不靠文件名猜已有卡片。
- 在原回执上补充 `elementId`、`frameId`（移出框后可为空）、`updated`。相同图片重复投递可返回 `unchanged: true`。新版本另用请求 ID，网络失败重试沿用原 ID。仅 `persisted: true` 表示已落盘。页面关闭或目标改变时返回 `AGENT_TARGET_REQUIRED` 并停止投递。手动编辑、锁定、移除或版本冲突时保留原内容。不要改用普通写入绕过限制。

## Write Commands

- `write image <path...> --source-type generated --origin agent-board --prompt <prompt> --reference-file-ids <ids> --reference-element-ids <ids> --json`
- `write image <path> --source-type imported --json`
- `write prompt --text <text> --json`
支持 HTML 写入的构建提供 `corestudio write html --file review.html --name review.html --request-id <id> --agent-session <sessionRef> --json` 和 MCP 工具 `write_html`。源码上限 256 KiB。记录回执的 asset、elementId 和 version。更新同一张卡时传入 elementId 和 expectedVersion（CLI 使用 `--element-id`、`--expected-version`），新编辑使用新的 requestId，同一写入重试复用原 requestId。版本冲突时先核对当前项目副本，避免覆盖用户修改。运行及图片、配套文件、联网、Wasm 授权由用户控制。已授权图片可通过相对路径 `/project-images/<fileId>` 引用。

- `write markdown --file <UTF-8 .md> --request-id <id> --json` 将最多 256 KiB 的 Markdown 写成可双击编辑的项目笔记。带上已认领项目的 `--agent-session`；`--dry-run` 只检查本次写入。MCP 的 `write_markdown` 接受 `sessionRef`、`source`、`requestId` 和可选的 `dryRun`。
- `write diagram --format mermaid --file <path> --anchor auto|selection|viewport --json`

Agent 生成的图片使用 `--source-type generated --origin agent-board`；搜索或下载的外部图片使用 `--source-type imported`。生成图必须显式提供有效 `--origin`，否则 CLI 在读取本地图片前拒绝命令。

Agent 自身生成图片且有实际生成提示词时必须通过 `--prompt` 一并提交，内容应是实际传给图片生成模型的最终提示词，而不是后来整理的标题或摘要。没有提示词或生成工具未返回最终提示词时可以省略；调用方不得猜测或补写。CoreStudio 内置的 `generate image` 会自动保存其实际提示词，不需要再次运行 `write image`。

手动执行 `write image` 时，同一次生成调用使用同一提示词得到多张成功图片，在同一条命令中依次提供全部路径并只提交一次该提示词。自动投递则按上节规则逐件调用 `write artifact`。手动批量写回时，按最终提示词分组。CLI 会读取同组全部图片并以一个 `files[]` 请求提交，CoreStudio 使用同一组参考元素和现有批量布局算法创建一个房间操作。

`write image` 只负责把已存在的本地图片写入项目，不调用 CoreStudio 内置生成模型。

引用元数据必须是非空有效 id。`--reference-file-ids` 和 `--reference-element-ids` 接受逗号分隔列表；空列表或无效值在读取图片和调用 Bridge 前被拒绝。

图表命令由 CLI 读取 UTF-8 Mermaid 文件，再由主进程写入运行时使用上游 Mermaid 转换器生成原生 Excalidraw 节点、文字和箭头绑定，不依赖桌面 renderer。`auto` 优先放到当前 Agent Board 选区右侧，否则使用当前视口；`selection` 要求已有选区；`viewport` 忽略选区。追加 `--dry-run` 时仍完成解析、转换和碰撞避让，但不提交房间 operation。需要二进制图片资产的图表会被拒绝，不会降级为图片或上传到云端。

## Record Diagnostics

`read records` 为每条记录返回 `boardPresence`：

- `locateKind: "direct"`：记录有自己的画布元素。
- `locateKind: "referenced-by-result"`：原图已不在画布，但后续结果引用它，可定位到该结果。
- `locateKind: "missing-board-element"`：没有可解释记录的画布元素；若 `needsBoardRepair` 为 true，应提示用户运行项目修复。

## Edit Commands

- `edit locate --file-id <fileId> --json`
- `edit locate --element-id <elementId> --json`
- `edit select --file-ids <ids> --json`
- `edit select --element-ids <ids> --json`

`locate` 会选择并滚动到目标。找不到直接元素时，会尝试定位引用该文件的结果图；仍找不到时返回 `located: false`、`reason: "missing-board-element"` 和 `repairable: true`。

`edit` 是视觉命令，只发送给同一 Agent actor 已连接的 Agent Board，不会发送给桌面当前标签。Board 页面未打开或未连接时返回 `CAPABILITY_UNAVAILABLE`。常规数据读写沿用会话绑定，自动投递另须页面在线。

## Generate Commands

- `generate image --prompt <text> [--count <number>] [--reference-file-ids <ids>] [--reference-element-ids <ids>] --json`

应用设置中的统一生图权限适用于所有已连接任务。新安装和从旧版独立授权迁移时默认关闭。项目读取、Agent Bridge 与图片生成分别控制。

命令不接受 `--provider`、`--model`、`--api-key` 或 `--base-url`。Local Bridge 在接受请求时锁定用户当前默认服务及其当前默认模型；调用失败时不切换模型，也不静默删减不受支持的参数。

运行前先读取 `read capabilities --json`。只有 `imageGeneration.supported`、`authorized` 和 `configured` 均为 `true` 时才允许调用。返回成功表示 CoreStudio 已完成生成、资产记录、画布元素和房间持久化；调用方不得再运行 `write image`。只有 `persisted: true` 才算完成。

```bash
corestudio generate image \
  --prompt "继续细化当前工业设计方案" \
  --count 2 \
  --reference-file-ids image-file-1 \
  --reference-element-ids element-1 \
  --json
```

## Structured Errors

```json
{
  "ok": false,
  "error": {
    "code": "PROJECT_REQUIRED",
    "message": "当前没有打开 CoreStudio 项目。"
  }
}
```

Agent 应根据 `error.code` 分支，不解析本地化 `message`：

- `AGENT_TARGET_REQUIRED`：自动投递时表示页面未连接或目标变更，停止投递。用户主动连接时表示当前会话尚未认领目标 Board，或 Bridge 重启后原绑定已清除，复用原稳定 Board 重新认领。始终不得回退到桌面当前项目。
- `PROJECT_REQUIRED`：没有当前项目。
- `COMMAND_FAILED`：Bridge、renderer 或本地准备阶段失败。
- `CAPABILITY_UNAVAILABLE`：当前运行时缺少对应能力。
- `BAD_REQUEST`：参数无效。
- `BRIDGE_UNAVAILABLE`：CoreStudio 未运行或会话不可达。
- `PROJECT_STORAGE_DIVERGED`：磁盘项目与房间持有的持久化基线不一致；存在未合并的外部修改或保存基线冲突；外部编辑是正常入口，保留双方并使用“处理文件变化”选择版本，不能自动覆盖。
- `IMAGE_GENERATION_DISABLED`：当前 Agent 宿主没有获得图片生成权限。
- `IMAGE_PROVIDER_NOT_CONFIGURED`：当前默认服务或模型尚未配置完成。
- `IMAGE_MODEL_CAPABILITY_UNSUPPORTED`：当前模型不支持请求的数量或参考图能力。
- `IMAGE_GENERATION_FAILED`：当前服务或模型调用失败；不得自动切换服务或模型。

## Bash Commands

- `bash env`
- `bash examples --json`

## CLI Examples

### Read Current Selection

```bash
corestudio read selection --json
```

### Resolve Original Image Paths

```bash
corestudio read image-paths --selection --json
```

或指定记录：

```bash
corestudio read image-paths --file-ids image-file-1,image-file-2 --json
```

### Write An Agent Image Batch

```bash
corestudio write image \
  /absolute/path/to/result-1.png \
  /absolute/path/to/result-2.png \
  --source-type generated \
  --origin agent-board \
  --prompt "Make the selected desktop CNC more minimal and Apple-like." \
  --reference-file-ids image-file-1 \
  --reference-element-ids element-1 \
  --json
```

CoreStudio 会复制图片、创建图片与生成记录，并把整批结果有序放到参考图附近，随后返回可定位的 id。

搜索或下载的外部图片需要先保存到本地，再按导入资产写回：

```bash
corestudio write image /absolute/path/to/searched.png \
  --source-type imported \
  --json
```

### Locate A Written Result

```bash
corestudio edit locate --file-id generated-file-1 --json
```

### Write A Native Mermaid Diagram

```bash
corestudio write diagram \
  --format mermaid \
  --file /absolute/path/to/process.mmd \
  --anchor auto \
  --json
```

成功结果包含 `diagramId`、`elementIds`、`bounds`、`operationId`、`roomSequence`、`persistedSequence` 和 `persisted`。整张图作为一个房间 operation 写入，仍可在 Excalidraw 中逐个编辑节点、文字和连线。

### Read Project Health Report

```bash
corestudio read health --json
```

当记录、资产和画布元素不一致时，先读取健康报告，避免重复写入已有资产。

## Writeback Consistency

图片、提示词、图表和生成结果都由 CoreStudio 主进程直接准备并提交到 Agent session 绑定的 Project Room，不要求桌面打开该项目，也不使用浏览器剪贴板、粘贴、拖放或模拟点击传输文件。房间立即协调并广播元素，磁盘持久化由主进程统一完成。

房间已经接受操作后，即使磁盘持久化失败，也不会撤销双方已经看到的元素或删除对应资产。`PROJECT_STORAGE_DIVERGED` 表示外部变化尚未合并或与当前保存基线冲突。先处理文件变化，再决定是否用原请求 ID 继续保存；不能通过手工覆盖 JSON 或删除待提交记录绕过冲突。

### 请求身份与安全重试

`write image`、`write prompt` 和 `write diagram` 支持 `--request-id <id>`。CLI 为普通写入自动产生 UUID；需要在回执丢失后重试的 Agent 应在第一次调用前为这次写入创建并保留唯一 ID，例如：

```bash
corestudio write image /absolute/path/to/result.png --source-type imported --request-id <本次写入的唯一ID> --json
```

- 相同 actor、相同 Project Room、相同 ID 和内容只准备并接受一次。并发重复请求共用操作；已保存请求返回原 operation/元素/资产 ID；已接受待保存请求只继续保存，不重新插入。
- 成功结果包含 `requestId`。保存失败的 `error.details.writeStatus` 包含 `requestId`、`accepted: true`、`operationId`、`elementIds`、可选 `fileIds` 和 `persisted: false`。接受前失败为 `accepted: false`；网络或响应解析失败为 `accepted: "unknown"`、`persisted: "unknown"`，不能把它解释为未写入。
- 重试必须携带原 `--request-id` 和原内容。新一批写入使用新 ID；同 ID 换图片、提示词或命令返回 `WRITEBACK_CONFLICT`。图片读取产生的新 fileId/createdAt 不影响同内容判断。
- 请求记录仅在当前房间生命周期有效，不承诺跨 CoreStudio 重启的幂等。重新认领其他项目、房间关闭或客户端重启后，先检查原画布结果，不自动重放旧请求。
- 每个房间最多保留 4,096 个带 ID 的请求，达到上限时拒绝新请求，已有请求仍可重试；不静默淘汰记录后重复执行。旧版直接 HTTP 调用省略 requestId 时不提供请求级去重保证。
- `generate image` 不在此协议内：它可能消耗模型费用，不能套用写入重试规则。`--dry-run` 不占用写入 ID。

## 可见参考图（Agent integration 2.1.3 / Skill 22）

分析或生图时优先使用 `corestudio read image-paths --visible --element-ids <已读取的图片元素ID> --json`。导出应用元素裁切、翻转和旋转，按原图分辨率计算，返回 `rendition: visible`、逐图的 elementId/fileId、实际宽高与临时 path。同一原图的不同元素分别返回，不合并；文字、图形与多选空间布局不合成到图片中，空间关系仍由 Board 提供。

不带 `--visible` 的读取继续返回完整原始资产，语义不变。可见导出需要明确元素或当前选区，不支持 `--all`。应优先冻结选区中的 elementIds，避免下一次读取时选区变化。临时文件不进入项目，当前 CoreStudio 进程正常退出后清理；导出失败或旧客户端不支持时，禁止回退完整原图。

`generate image --reference-element-ids <ids>` 使用同一可见参考图处理。若同时传 fileIds，必须与图片元素对应；只传 fileIds 时，唯一画布实例自动应用裁切，存在多个实例则要求指定元素；没有画布实例的原始资产仍可明确按 fileId 使用。无效裁切、失效元素、缺失资产会在请求模型前失败，不暴露隐藏原图区。生成记录中每张参考图只关联自身来源元素，模型参考数量限制按实际图片数计算。

## 原生讲解图与 PNG 预览

`write diagram --format skeleton --file diagram.json` 接受 UTF-8 JSON 数组或仅含 `elements` 的对象，上限为 256 KiB，转换前后均最多 500 个图元。允许 rectangle、ellipse、diamond、line、arrow、text、frame、freedraw 和 image。图片使用项目已登记的 fileId 及正数宽高。使用绑定的 label 和箭头 start/end 描述原生关系。

`write diagram --replace <diagramId>` 适用于 Mermaid 和 skeleton。默认对齐旧图左上角，显式给出 anchor 可覆盖位置。同一次房间操作软删除旧图并加入新图。dry-run 返回 bounds、elementCount 和 replacedElementCount。未知图表返回 BAD_REQUEST，准备期间房间变化返回 WRITEBACK_CONFLICT。新内容使用新 requestId，丢回执时以相同内容和 requestId 重试。

`read preview` 必须选用 `--diagram-id <id>`、`--selection`、`--element-ids <id1,id2>` 中的一项。图像最长边默认至多 1400 像素，可用 `--max-dimension` 设为 1–2048。返回 path、width、height、elementCount 和场景坐标 bounds。PNG 位于应用退出时清理的临时目录。所有项目命令复用认领时的 agent-session。
