# 规范类文档

本目录用于存放后续由用户或维护者主导补充的项目规范，例如接口规范、数据格式规范、测试规范、分支规范、提交规范或 Agent 协作规范。

本次初始化只建立入口，不默认制定具体规范。

## 当前规范文档

项目方向见 [CoreStudio 产品定位](../doc/corestudio-product-positioning.md)。各项规格保留制定时的范围与状态。

- [工作空间、画布与素材库](2026-12-24-corestudio-workspace-architecture.md)（工作空间主方案与源码验收）默认一张无限画布，按需增加画布，共享右侧素材库。包含存储设计、Agent 协作边界、V2 迁移和分阶段验收。
- [以 Agent 产物为中心的工作台](2026-12-24-corestudio-artifact-workspace.md)（V2 首版验收记录）通过一次首页方案评审串联独立副本交付、画布内交互、选区引用和下一轮交付。
- [独立同步内核（Sync Kernel）架构规格](2026-12-21-corestudio-sync-kernel.md)（阶段 1–2 实施中）将项目房间、资产写入与 Agent 协作抽离为独立无头内核，桌面端与内嵌画布页作为平权视图消费者。
- [目录引用与画布副本模型](2026-12-21-corestudio-directory-reference-canvas-copy.md)（核心模型与底座首期已实施）确立关联目录纯引用发现、画布独立副本整理的单向边界，以及配套简化与底座减重清单。
- [工作台需求 v2](2026-12-20-corestudio-workbench-interaction.md)（桌面端首轮开发）包含交互规则、4px 间距、组件复用与精简清单、源码验收结果。
- [画廊与分屏体验优化](2026-12-20-corestudio-gallery-and-splits.md)（桌面端首版，源码已验收）统一素材和目录画廊、看图、并排和拖放，简化最近更新、文件工具及 Agent 入口。
- [工作区分屏](2026-12-20-corestudio-workspace-splits.md)（桌面端首版）说明如何在画布旁打开画廊和文件、独立翻看内容，以及从全屏回到原布局。
- [内嵌画布的自动投递](2026-12-20-corestudio-agent-delivery.md)（首版开发）说明当前对话如何逐件交付、分组和原位更新，以及关页停投的边界。
- [外部文件引用与关联目录](2026-12-18-corestudio-linked-directories.md)（桌面端首版）说明画布如何跟随或留存文件，以及用户如何从多个外部目录手动选取内容。
- [CoreStudio 富媒体画布重新定位与工作台重构规格](2026-12-04-corestudio-rich-media-canvas-repositioning.md)（Phase 1 已定稿）：定义本地优先轻量富媒体画布定位（5 类原生富媒体 + 通用文件附件）、对齐左侧项目导航栏的方案 B 工作台（左检视 / 右素材与生成双 Tab）、生图双态选区解耦规则与分阶段实施路线。
- [画布上的本地 HTML 演示](2026-12-04-corestudio-local-html-presentations.md)（需求草案）涵盖批量拖入、自由摆放、按需运行与全屏演示。
- [2026-12-02-corestudio-explanatory-diagrams-and-native-export.md](2026-12-02-corestudio-explanatory-diagrams-and-native-export.md)：非侵入式讲解图增强与原生导出规格，覆盖上游精准同步边界、`--format skeleton`、`--replace`、`read preview` 自检、现代工程风 Skill 与桌面原生图片导出。
- [2026-09-06-corestudio-view-mode.md](2026-09-06-corestudio-view-mode.md)：客户端画布／查看切换、只读网格、大图浏览与非侵入式实现和验收记录。
- [2026-09-05-corestudio-external-image-intake.md](2026-09-05-corestudio-external-image-intake.md)：外部新增图片自动接纳与项目维护一致性需求草案，包含根目录／可选 inbox、状态恢复、去重、软删除保护及待定产品取舍。
- [2026-07-14-corestudio-application-settings-redesign.md](2026-07-14-corestudio-application-settings-redesign.md)：CoreStudio 统一应用设置重构设计。
- [2026-07-14-corestudio-codex-collaboration-usability.md](2026-07-14-corestudio-codex-collaboration-usability.md)：CoreStudio 与 Codex 当前协作边界。
- [2026-07-14-corestudio-usability-improvement-backlog.md](2026-07-14-corestudio-usability-improvement-backlog.md)：易用性优化清单。
- [2026-07-23-corestudio-canvas-selection-context-and-codex-reference.md](2026-07-23-corestudio-canvas-selection-context-and-codex-reference.md)：画布选区状态、复制引用与 Codex 主动读取规则。
- [2026-07-23-corestudio-agent-board-editing-soft-delete-and-incremental-writeback.md](2026-07-23-corestudio-agent-board-editing-soft-delete-and-incremental-writeback.md)：Agent Board 画布编辑、软删除、资产保留与元素级增量写回规则。
- [2026-07-31-corestudio-agent-image-generation-authorization.md](2026-07-31-corestudio-agent-image-generation-authorization.md)：按 Agent 集成授权调用 CoreStudio 当前图片生成服务的权限、CLI、Skill 与验收规则。
- [2026-07-31-corestudio-cli-diagram-write.md](2026-07-31-corestudio-cli-diagram-write.md)：CoreStudio CLI 使用 Mermaid 创建原生可编辑图表的契约、边界与验收标准。
- [2026-08-03-corestudio-seedream-dual-access.md](2026-08-03-corestudio-seedream-dual-access.md)：火山方舟 Seedream 与即梦 AI AK/SK 双通道接入、迁移和验收规则。
- [2026-08-19-corestudio-canvas-minimap.md](2026-08-19-corestudio-canvas-minimap.md)：大画布迷你地图的产品边界、导航交互、几何渲染、性能与验收方案。
- [2026-08-31-corestudio-website-agent-integration-webmcp.md](2026-08-31-corestudio-website-agent-integration-webmcp.md)：官网 Agent 集成中心、Skill / CLI 安装教程、WebMCP 只读工具与 GitHub 文档 fallback 设计方案。
- [2026-09-01-corestudio-update-notification.md](2026-09-01-corestudio-update-notification.md)：稳定版清单、静默更新检查、设置红点与关于页手动检查方案。
- [2026-09-04-corestudio-agent-project-routing.md](2026-09-04-corestudio-agent-project-routing.md)：Agent Board 认领后的项目无感路由、Agent session 与人类标签解耦、Home 活跃状态，以及 CLI / Skill / 官网同步发版规范。

## 既有历史规格

仓库已有历史规格文档保留在 `docs/superpowers/specs/`：

- `docs/superpowers/specs/2026-04-24-corestudio-modification-boundary.md`
- `docs/superpowers/specs/2026-06-26-corestudio-project-agent-token-design.md`

这些文档不在本次初始化中迁移或改写。

## 更新规则

- 后续新增规范文档时，先由用户或维护者确认规范内容。
- 新增、删除或移动规范文档后，同步更新本 README。
- 不要把临时实现偏好写成项目规范。
- 仓库内路径使用相对路径。
