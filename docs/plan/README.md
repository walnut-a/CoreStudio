# 计划类文档

本目录用于存放后续由用户或维护者主导补充的计划类文档，例如阶段计划、迁移计划、重构计划、测试计划或路线图。

本次初始化只建立入口，不默认创建具体计划文档，也不默认制定下一步计划。

## 当前计划文档

- [独立画廊方案](2026-12-30-immersive-gallery.md)，讨论画布画廊和项目画廊的观看范围、连续浏览与返回规则。

- [工作台画布适配边界](2026-12-25-canvas-host.md)，记录正式画布与局部布局画布的读写契约、项目格式兼容和往返验收。
- [独立 Canvas Engine Lab](2026-12-25-canvas-engine-lab.md)，记录脱离 Excalidraw 后的网页操作、选框和多页性能对照。
- [Artifact Engine 架构与实施计划](2026-12-25-artifact-engine.md)，说明如何抽离 HTML 运行能力、接回画布与预览，并分阶段评估 Rust 和 Blood。
- [本地 HTML 演示迭代计划](2026-12-06-corestudio-html-presentation-roadmap.md)，以 1.1.72 为基线，分批改善画布操作、权限恢复、封面、评审截图和 Agent 协作。
- [富媒体工作台改版建议](2026-12-04-corestudio-rich-media-workbench-roadmap.md)，基于可折叠项目导航给出工作台布局、首期交付顺序和实机验收场景。

- [2026-12-02-corestudio-diagram-upgrade-roadmap.md](2026-12-02-corestudio-diagram-upgrade-roadmap.md)：拆分为 3 个独立 PR 的实施路线——上游精准对齐至 `4a12effe`、Agent 讲解图闭环（`skeleton` / `--replace` / `read preview` / Skill）、以及桌面端非侵入式解锁原生图片导出。
- [2026-09-05-corestudio-review-reliability.md](2026-09-05-corestudio-review-reliability.md)：基于 1.1.45 补强 Agent 目标绑定、写入重试和保存回执，优化大画布局部编辑并完成分级验收。
- [2026-08-05-excalidraw-upgrade-regression-audit.md](2026-08-05-excalidraw-upgrade-regression-audit.md)：已完成 Excalidraw 升级后的宿主 UI、补丁合同、上游 DOM/API 接缝和遗留补丁审计与实施，补丁路径由 63 个收缩至 53 个，并通过完整测试、构建和真实界面矩阵验收。
- [2026-07-27-corestudio-test-process-lifecycle.md](2026-07-27-corestudio-test-process-lifecycle.md)：把 CoreStudio 桌面全量测试收敛为一次性、资源有界、互斥运行、可取消且无孤儿进程的统一执行流程。
- [2026-07-26-generation-placeholder-undo-theme.md](2026-07-26-generation-placeholder-undo-theme.md)：修复生成输入撤销、占位一次删除、删除后的任务/结果生命周期及 Excalidraw 深色主题继承。
- [2026-07-26-workspace-fence-removal.md](2026-07-26-workspace-fence-removal.md)：移除主编辑器工作区围栏，并用批量语义、有效锚点和最近空位搜索固定图片局部放置。
- [2026-07-19-generation-record-robustness.md](2026-07-19-generation-record-robustness.md)：收紧图片来源与记录读取边界，并修复引用链定位和生成记录 reveal。
- [2026-07-19-agent-runtime-removal.md](2026-07-19-agent-runtime-removal.md)：移除 CoreStudio 内置 Agent runtime，保留单次生成与 Codex Agent 两条清晰路径。
- [2026-07-16-corestudio-codex-integration-reliability.md](2026-07-16-corestudio-codex-integration-reliability.md)：一次性修复 Codex 集成安装、打开当前项目、Agent Board 错误保存和旧快照恢复问题。
- [2026-07-16-excalidraw-host-api-adoption.md](2026-07-16-excalidraw-host-api-adoption.md)：在新基线上接入 Excalidraw 的宿主交互、UI、视口和本地字体资产能力。
- [2026-07-16-excalidraw-baseline-upgrade.md](2026-07-16-excalidraw-baseline-upgrade.md)：保留 CoreStudio 定制、升级 Excalidraw 上游基线并建立可重复同步机制的执行计划。

## 既有历史计划

仓库已有历史计划文档保留在 `docs/superpowers/plans/`：

- `docs/superpowers/plans/2026-04-12-image-board-desktop.md`
- `docs/superpowers/plans/2026-06-24-corestudio-agent-board-browser-canvas.md`
- `docs/superpowers/plans/2026-06-24-corestudio-agent-cli-local-bridge.md`
- `docs/superpowers/plans/2026-06-25-corestudio-agent-board-client-parity.md`
- `docs/superpowers/plans/2026-06-26-corestudio-project-agent-token.md`
- `docs/superpowers/plans/2026-06-26-corestudio-project-menu.md`

这些文档不在本次初始化中迁移或改写。

## 更新规则

- 后续新增计划文档时，先由用户或维护者确认计划方向。
- 新增、删除或移动计划文档后，同步更新本 README。
- 不确定或尚未确认的计划不要写成既定路线。
- 仓库内路径使用相对路径。
