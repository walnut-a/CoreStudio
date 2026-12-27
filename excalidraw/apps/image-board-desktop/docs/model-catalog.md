# 生图模型预置目录

## 当前内置目录 · 修订 8

以 `kernel/generation/builtinModelCatalog.json` 为准。2026-12-27 核对六家服务，共保留 58 项。读取旧设置和派发任务时按服务匹配迁移表，保留自定义 ID 和未知 ID，不回写原始设置。

| 服务 | 旧模型 | 现有替代项 |
| --- | --- | --- |
| ZenMux | klingai/kling-v3 | klingai/kling-image-4.0 |
| OpenRouter | google/gemini-3.1-flash-image-preview | google/gemini-3.1-flash-image（默认） |
| OpenRouter | google/gemini-3-pro-image-preview | google/gemini-3-pro-image |
| OpenRouter | openai/gpt-5-image | openai/gpt-5.4-image-2 |

替代模型可能有不同的价格和输出效果。设置里的「测试连接」只发送只读请求，不消耗生图次数。公开列表、ZenMux 查无记录、兼容服务返回 200 都不能证明密钥有效。鉴权通过也不能保证有特定模型的调用权限或余额。

## 定期核对

在本目录执行 `node scripts/check-model-catalog.mjs`。工作流 `corestudio-model-catalog.yml` 合入默认分支后每周一北京时间 09:17 运行，也可手动触发。PR 仅运行离线规则测试。

- ZenMux 按请求适配器核对两份目录，OpenRouter 核对图片输出和 30 天内的到期时间。fal 核对发布状态。Gemini、OpenAI 和火山方舟核对官方文档中的模型 ID。
- 发现异常或无法核实时，工作流失败并写入运行摘要。先区分上游网络、文档变化和确实下线，再人工调整目录、默认值与迁移表。
- 巡检不使用个人密钥，不自动修改或发布目录。以下为历史版本的远程目录方案和发布记录。

## 历史方案目标

CoreStudio 可以从公开 GitHub 仓库手动更新模型 ID、显示名称、能力参数和旧模型迁移关系，不必因为上游仅调整模型目录而重新发布客户端。

公开目录仓库： <https://github.com/walnut-a/CoreStudio-Model-Catalog>

## 边界

- 客户端只接受已经编译支持的服务商和请求适配器。
- 远程文件不能定义 API 地址、鉴权信息、脚本或请求实现。
- 新请求协议仍需发布客户端版本。
- 客户端不在启动时请求网络，只在设置页点击“检查更新”时下载。

## 数据与回退

远程文件使用 `schemaVersion: 1`。客户端检查字段白名单、最低客户端版本、模型唯一性、默认模型、能力数值范围、服务商与适配器组合，以及迁移目标是否存在。

revision 7 已于 2026-12-02 发布，按客户端支持的请求参数分为两个入口。1.1.61–1.1.62 沿用
`model-catalog.current.v1.json`（59 项），可获得预置清理、OpenAI 默认模型和迁移。
1.1.63 源码读取 `model-catalog.1.1.63.v1.json`（62 项），与内置目录逐字节相同；
使用独立缓存，避免升级后旧入口同为 revision 7 的缓存遮住新增模型。
1.1.48 及以前继续使用旧入口 revision 3，1.1.49–1.1.60 按最低版本回退。
两个入口均已从公开仓库下载并与发布文件逐字节核对。

验证成功后，客户端原子写入本地缓存并立即启用。验证或下载失败时保留上一次有效缓存；缓存不存在时继续使用应用内置目录。远程文件只替换其中明确列出的服务商，其他服务仍使用内置目录。

低于当前有效版本的目录不会启用或写回缓存，避免旧远端覆盖新版内置预置。

`modelAliases` 用于迁移本机已保存的默认模型。迁移只修改匹配的模型 ID，不改 API Key、自定义模型或服务地址。

## 更新入口

“应用设置 → 图片集成 → 模型目录 → 检查更新”。

## ZenMux Muse / Grok 接口适配（2026-09-06）

- 在 CoreStudio 外层增加 `zenmux-openai-images` 接口类型；没有修改 Excalidraw
  基座、项目数据结构或上游依赖。模型元数据放在独立的 `zenmuxOpenAIModels.ts`。
- Muse Image 1.0 与 Grok Imagine Image 2.0 走固定的
  `https://zenmux.ai/api/v1/images/generations` 和 `/images/edits`，继续使用 ZenMux Key。
- 复用现有 OpenAI 图片请求实现：文本生成使用 JSON，参考图编辑使用 multipart；
  复用提示词引用处理、base64 / URL 结果解析、日志及取消信号。
- 新模型先开放单张生成、单张参考图编辑及现有的三种比例预置，不启用种子、
  负面提示词、批量或 GPT 专用的 `output_format`、quality 等参数。
- 返回记录的服务商保持 ZenMux；下载结果图片时不携带 ZenMux API Key。
- Gemini 与 GPT Image 的现有 ZenMux Vertex 路由不变；其他 OpenAI 服务的
  `output_format: png` 默认行为不变。

依据：[生成接口](https://zenmux.ai/docs/api/openai/generate-an-image.html)、
[编辑接口](https://zenmux.ai/docs/api/openai/create-image-edit.html)、
[Muse 模型](https://zenmux.ai/meta/muse-image-1.0)、
[Grok 模型](https://zenmux.ai/x-ai/grok-imagine-image-2.0)。

验证：先添加失败测试，再实现适配。50 项定向测试通过，覆盖两款模型的请求
路由、输出数量约束、编辑上传、链接结果下载、空结果、取消、目录版本边界和现有服务回归。
按锁文件安装依赖后，50 项定向测试及 `test:typecheck` 均通过。
SOURCE DEV（1.1.49）已实机验证新目录下载显示“已更新”，ZenMux 下拉列表为
22 个模型，包含 Muse 和 Grok；已选择 Muse 并保存界面截图。外部目录提交为
`0391e6d`，旧入口文件保持不变。
未发起付费请求，因此不把协议与界面验证当成实际模型生图质量验收。

## 2026-11-13：目录 revision 6 与内置清单统一

内置清单改为 `src/shared/builtinModelCatalog.json`，使用与远程目录相同的严格解析，
不再维护另一份硬编码模型表。外置仓库的 `model-catalog.current.v1.json` 与此文件
内容一致；旧 `model-catalog.v1.json` 保持不动。上文 9 月的记录是历史结果，
`zenmuxOpenAIModels.ts` 已合并到统一清单，GPT Image 2 经实时列表核实改走 OpenAI Images。

| 服务商 | 预置数 | 本轮主要更新 |
| --- | ---: | --- |
| Gemini | 9 | Nano Banana 2.1、3.1 Flash Lite Image、3.1 Flash Image / 3 Pro Image 正式版 |
| ZenMux | 34 | Nano Banana 2.1、Seedream 5 Flash、FLUX.3、HY 3.5、MiniMax H3、LLaDA、Ming Design、GPT Image 2.6；移除列表已无的 Kling v2 |
| fal.ai | 4 | `google/nano-banana-2.1` 及其 `/edit` 路由 |
| 火山方舟 / Seedream | 8 | 补齐 5 Pro，加入 5 Flash 和 5.5 |
| OpenAI | 8 | GPT Image 2.6 Flare / Sunburst |
| OpenRouter | 10 | 对齐实时图像输出模型；移除该接口列表中不存在的 GPT Image / FLUX 条目 |

合计 73 个服务商模型预置（相同模型通过不同服务接入分别计数）。保留已存在的
别名迁移，不新增免费到付费的自动迁移。即梦默认模型统一为此前客户端已有的 5 Pro，
避免旧远端清单重新覆盖成 Lite。

适配边界：

- Gemini 新模型走原生 `generateContent`；Nano Banana 2.1 最多开放 14 张参考图。
- fal Nano Banana 2.1 使用 Google 命名空间，编辑发送 `image_urls`；只发送
  1K / 2K / 4K，不沿用旧模型的 0.5K。
- Seedream 5 Flash / 5.5 最多开放 10 张参考图、单张输出，不发送不支持的组图字段。
- GPT Image 2.6 复用已有 Images 适配，支持扩展质量档位、透明背景、最多 10 张
  输出和 16 张参考图；本轮未接入新增的 SVG / GIF 等输出协议。
- 未确认的批量及参考图能力从保守上限开放；Ming Design 为文生图，未收录
  需要独立图层语义的 Design Layer 模型。fal 其他新模型需要新的参数适配，暂未加入。
- 模型能力表表示客户端当前开放范围，不等于各供应商全部能力。

核对来源（2026-11-13 实时读取）：

- [ZenMux OpenAI 列表](https://zenmux.ai/api/v1/models)、[Vertex 列表](https://zenmux.ai/api/vertex-ai/v1beta/models)、[Vertex 图片参数](https://zenmux.ai/docs/api/vertexai/generate-images.html)
- [OpenRouter 模型列表](https://openrouter.ai/api/v1/models)
- [Gemini 图片生成](https://aistudio.google.com/docs/image-generation)
- [GPT Image 2.6 Flare](https://developers.openai.com/api/docs/models/gpt-image-2.6-flare)、[OpenAI 图片生成](https://developers.openai.com/api/docs/guides/image-generation)
- [火山方舟图片生成](https://docs.volcengine.com/docs/ark/image-generation-tutorial?lang=zh&redirect=1)
- [fal Nano Banana 2.1](https://fal.ai/models/google/nano-banana-2.1)

验证：目录加载、旧版本拒绝、新版本移除预置、失败保留缓存，以及 Gemini / fal /
Seedream 新模型请求参数均有自动化回归。全部桌面测试 27 个文件、105 项通过；
类型检查和 renderer / Electron 构建通过。未发起付费生成，不能据此确认每款模型的
服务可用性、生成质量及所有尺寸组合。

SOURCE DEV 设置页确认 ZenMux 34 个模型并可选择 GPT Image 2.6 Flare；未保存测试凭证。

## 2026-12-02 核查：建议更新到 revision 7

公开目录与客户端内置 revision 6 的 SHA-256 一致，共 73 个预置。按服务商逐个比对，15 个现有预置应移除或替换，其中包括 OpenAI 默认模型。下表统计目录条目，同一家服务商的两个别名算两项。结论依据公开模型接口、停服公告和客户端请求代码，未发起计费生图。

| 服务商 | 建议处理的现有预置 | 依据及处理方式 |
| --- | ---: | --- |
| OpenAI 直连 | 3 | 12 月 1 日关停默认模型 `gpt-image-1.5` 和 `gpt-image-1-mini`；`gpt-image-1` 已于 10 月 23 日关停。建议默认改为目录已有的 `gpt-image-2.6-flare`，同时处理已保存的旧默认值。`gpt-image-2` 计划于 2027 年 2 月 10 日停服。[下线公告](https://developers.openai.com/api/docs/deprecations) |
| 火山方舟 | 5 | 11 月 24 日关停 `doubao-seedream-4-5-251128`、`doubao-seedream-5-0-lite-260128` 和 `doubao-seedream-5-0-260128`，官方建议迁至现有默认 5.0 Pro。同日旧 4.0（`doubao-seedream-4-0-250828`）列入 EOS，公告列出的替换 ID 为 `doubao-seedream-4-0-20260415`。旧 3.0 T2I 已于 5 月 11 日进入 EOS。5.5 已收录，11 月至本次核查未见更新的方舟生图型号。[下线公告](https://console.volcengine.com/ark/region:cn-beijing/docs/model-deprecation-notice) · [发布公告](https://console.volcengine.com/ark/region:cn-beijing/docs/model-release-announcement) |
| ZenMux | 2 | `bytedance/doubao-seedream-5.0-lite`、`inclusionai/ming-image-0.1-design` 模型页均标记 Sunset，也已退出图片输出列表。官方页面未给出确切关停日。ZenMux 两个接口仍列出 `openai/gpt-image-1.5`，其可用性应以该路由为准。[Seedream Lite](https://zenmux.ai/bytedance/doubao-seedream-5.0-lite) · [Ming Design](https://zenmux.ai/inclusionai/ming-image-0.1-design) · [OpenAI 兼容列表](https://zenmux.ai/api/v1/models) · [Vertex 列表](https://zenmux.ai/api/vertex-ai/v1beta/models) |
| OpenRouter | 1 | `openai/gpt-5-image-mini` 从 12 月 1 日起没有服务商。另一个仍在列的 `openai/gpt-5-image` 标注 12 月 11 日到期。原有两个 Gemini Preview 仍列出 Chat 路由。[Mini 状态](https://openrouter.ai/openai/gpt-5-image-mini) · [模型及端点列表](https://openrouter.ai/api/v1/models?output_modalities=image) |
| Gemini 直连 | 4 | 未见期内新增的原生静态生图型号。历史遗留的 `gemini-3.1-flash-image-preview`、`gemini-3-pro-image-preview` 已于 6 月 25 日停用，`imagen-4.0-fast-generate-001`、`imagen-4.0-generate-001` 已于 8 月 17 日停用。现有默认 `gemini-2.5-flash-image` 最早于 2027 年 3 月 15 日退役，官方建议迁至 `gemini-3.1-flash-lite-image`。[下线清单](https://aistudio.google.com/docs/deprecations) · [当前图像模型](https://aistudio.google.com/docs/image-generation) |
| fal.ai | 0 | 4 个现有文生图预置以及两个 Nano Banana 编辑端点在模型列表中均为 active。[文生图列表](https://api.fal.ai/v1/models?category=text-to-image&limit=100) · [编辑列表](https://api.fal.ai/v1/models?category=image-to-image&limit=100) |

### 可新增的模型及接入条件

- **ZenMux**：`klingai/kling-image-4.0` 发布于 11 月 23 日；`bytedance/doubao-seedream-5.5` 发布于 11 月 13 日，revision 6 未收录。两者均在 Vertex 图片输出列表，优先核对现有 `:predict` 适配器对尺寸和参考图的请求参数，先按已验证能力配置。[Kling Image 4.0](https://zenmux.ai/klingai/kling-image-4.0) · [Seedream 5.5](https://zenmux.ai/bytedance/doubao-seedream-5.5) · [Vertex 图片接口](https://zenmux.ai/docs/api/vertexai/generate-images.html)
- **OpenRouter**：按接口创建时间折算北京时间，11 月 14 日新增 Recraft V4.1 Flash V2 和 HY World 2.1 Panorama，11 月 18 日新增 MAI-Image-2.7 和 Flash。四者的端点列表均只有 `/api/v1/images`。客户端现有 OpenRouter 适配器只调用 Chat Completions，要接入这批模型需要新增请求适配。[模型及端点列表](https://openrouter.ai/api/v1/models?output_modalities=image)
- **fal.ai**：本期值得评估的常规生图模型有 MAI-Image-2.7 / Flash、Ideogram 4.6 和 Recraft V4.1 Flash V2；目录还新增了 Kling 4 Long Image、Krea 3 LoRA、Seedream 5 Pro 美国区端点和 Iris-Z 系列。Ideogram 4.6 文生图接受客户端已有的 `prompt`、`image_size`、`num_images`、`seed`，自定义边长需为 32 的倍数；编辑另需 `image_url`。MAI 和 Recraft 的文生图 schema 未列出当前适配器固定发送的 `num_images`。优先验 Ideogram 文生图，其余按端点核对参数。[模型动态](https://fal.ai/changelog) · [Ideogram 4.6](https://fal.ai/models/ideogram/v4.6/api) · [MAI-Image-2.7](https://fal.ai/models/microsoft/mai-image-2.7/text-to-image/api) · [Recraft](https://fal.ai/models/recraft/v4.1/flash/v2/text-to-image/api)

### revision 7 实现与验证

已移除表中 15 个旧 ID，火山方舟 4.0 使用官方替换 ID `doubao-seedream-4-0-20260415`。OpenAI 默认模型及旧 1、1 mini、1.5（含日期快照）的已保存默认值均迁至 `gpt-image-2.6-flare`。迁移按服务商和完整 ID 匹配。ZenMux 的 Ming Design 需要用户另选模型，不自动切换到收费替代项。[方舟 4.0 替换说明](https://docs.volcengine.com/docs/ark/image-generation-tutorial?lang=zh)

三个新增预置通过生产请求路径与模拟响应测试。ZenMux 的 Kling Image 4.0 和 Seedream 5.5 使用 Vertex `:predict`，各开放单张输出、最多一张参考图。选定比例走 `parameters.aspectRatio`，自动比例省略此字段。fal 的 `ideogram/v4.6` 开放文生图、种子与最多 4 张输出；请求前检查每边为 256 至 4096 之间的 32 的倍数，最长边不超过最短边的 6 倍。[ZenMux 协议](https://zenmux.ai/docs/api/vertexai/generate-images.html) · [fal 接口](https://fal.ai/models/ideogram/v4.6/api)

目录验收覆盖旧版本解析、预置差异、两个入口的迁移目标、缓存隔离及三个新增模型的请求和图片响应。未使用真实凭证或计费生图。
