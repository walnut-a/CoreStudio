# CoreStudio Website Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- 需要把参考图、方案笔记、流程图和交互演示放在一起的设计者与项目协作者。
- 使用本地 Agent，希望从画布选区出发，把笔记、图片或可编辑的图写回同一项目的人。

## Product Purpose

CoreStudio 是基于 Excalidraw 的本地优先轻量富媒体画布，供人和 Agent 共同整理与呈现项目材料。官网用一份工业设计项目展示画布，并提供 Apple Silicon 版 macOS 客户端下载。

## Positioning

一个项目对应一个本地文件夹。用户可以直接整理素材、画图、比较方案；Agent 可通过通用 Skill、本地 CLI 或 stdio MCP 接入。图片生成是按需配置的工具，第三方服务可在设备外处理请求。

## Operating Context

把参考图、SVG 和 Markdown 拖到画布，画流程图说明方案，再并排运行两份单文件 HTML 演示。项目素材可以按类型筛选、搜索并定位到画布；其他附件可以用系统应用打开。

## Capabilities and Constraints

- 基于 Excalidraw，保留图形、文字、连线和自由布局能力。
- 画布和素材保存在本地项目中；单文件 HTML 保存导入时的副本，可在画布中运行或单独全屏。
- 需要生成图片时，在设置中启用内置生成、配置服务商，在右侧「生成」抽屉提交请求。
- Codex 等 Agent 可以通过 CLI / Local Bridge 使用当前画布与选区，并把结果写回项目。
- 官网提供 `/integrations/` 与 `/zh/integrations/` 双语 Agent 集成中心，承载 Skill、CLI、首次使用和受控故障排查；GitHub 原始文档保留为事实来源与 fallback。
- 支持 WebMCP 的浏览器可从官网首页和集成页发现同一组共三项只读工具；页面不检测本机状态、不执行命令，也不代替 CoreStudio 本地 Bridge。
- CoreStudio 本身免费、开源、可定制；第三方模型和 Agent 的费用与额度按各自规则计算。
- 官网主行动是下载 macOS 版本，下载地址始终指向 GitHub Latest Release。
- 官网为静态 HTML、CSS 和 JavaScript，并同时提供英文根路径与 `/zh/` 中文路径。

## Brand Commitments

- 产品名称固定为 CoreStudio。
- 应用图标以 `excalidraw/apps/image-board-desktop/build/icon.png` 为唯一原始素材，不重新绘制。
- 语气直接、具体、少形容词，不把通用生图能力包装成独家能力。
- 真实产品界面与工作过程优先于装饰和营销话术。

## Evidence on Hand

- 应用图标及官网衍生资源：`website/assets/corestudio-icon-*`。
- 真实产品截图：`website/assets/corestudio-product.jpeg` 及响应式 WebP。
- GitHub 仓库、Latest Release 与 MIT License 链接均可作为真实行动与开源证据。
- 当前没有客户案例、使用数据、性能基准或商业背书，官网不得自行虚构。

## Product Principles

- 让产品操作本身解释产品，而不是依赖长篇介绍。
- 本地项目是叙事起点，同时呈现素材整理、HTML 演示与 Agent 写回。
- 下载动作始终清晰，不被实验性交互隐藏。
- 模拟演示必须忠于当前产品能力，并明确保持轻量，不伪装成完整网页版应用。

## Accessibility & Inclusion

核心信息、下载动作和语言入口必须在没有动画或精细指针操作时仍然可用；键盘焦点、减弱动态模式、颜色对比和移动端触控目标遵循 WCAG AA 基线。
