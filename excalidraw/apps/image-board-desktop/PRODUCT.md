# Product

## Register

product

## Users

CoreStudio 面向持续迭代、评审和讲解方案的人。工业设计者可以把结构演示、渲染图和实物照片摆在一起，开发者和研究者也可以比较原型、报告与测试结果。

用户可以独立创作，也可以与 Codex、Cursor 等环境中的 Agent 合作。再次打开项目时，用户关心哪些成果有了变化，以及如何从原来的布局和批注继续工作。

## Product Purpose

CoreStudio 是一个本地优先的可视化项目工作空间。[产品定位](../../../docs/doc/corestudio-product-positioning.md)说明如何围绕一个工作目标发现、组织和展示成果。桌面端以 Excalidraw 无限画布承载方案比较、创作与批注，图片生成按需使用。

数据由本地客户端维护。Agent 内嵌画布与 CLI / Local Bridge 共用受控的项目数据。新增能力沿用 Excalidraw 的画布、菜单、侧栏、按钮和浮层体系。

## Brand Personality

克制、专业、底座一致。

语气应该像一个可靠的桌面生产力工具：清楚、直接、安静。新功能可以有明确状态和反馈，但不能因为 Agent、生图或自动化而变成另一套风格。

## Anti-references

- 不要做成独立于 Excalidraw 的新视觉系统。
- 不要使用 SaaS 官网式 hero、装饰性卡片堆叠、营销文案和大面积视觉包装。
- 不要使用玻璃拟态、紫蓝渐变、装饰光斑、过重阴影或“AI 工具感”的炫技界面。
- 不要重造 Excalidraw 已经提供的菜单、工具栏、侧栏、按钮语汇。
- 不要让 Agent Board 和桌面客户端分叉成两套交互规则。

## Design Principles

1. **底座优先。** 新组件先寻找 Excalidraw 已有的 MainMenu、DefaultSidebar、ToolIcon、Island、按钮和浮层模式；只有底座没有承载点时才新增组件。
2. **内容优先。** 成果、布局和标注是主角。状态、设置、Agent 入口都应该轻量、靠边、可关闭，不抢画布注意力。
3. **同数据层，入口边界清楚。** 桌面客户端和 Agent 内置画板共享同一套项目数据与画布体验，但任务入口由所在环境决定，不在 Codex 画布里复制 CoreStudio 的生成调度器。
4. **本地优先清晰可见。** Bridge、项目、token、生成方式等状态要让用户知道当前连接到哪里，但不要把安全或协议细节放大成主要界面。
5. **标准控件胜过新奇控件。** 下拉、按钮、开关、菜单、tab、侧栏都应使用熟悉结构和完整交互状态。除非有明确收益，不发明新 affordance。

## Open Project Data Principles

[外部文件引用与关联目录](../../../docs/spec/2026-12-18-corestudio-linked-directories.md)支持从多个目录手动选取文件。桌面端只读访问外部原件，目录更新只标记新增和修改。拖入画布后，卡片跟随原件更新，复制到项目后保留当时的内容。项目保存相对路径和布局，来源授权只保存在本机。直接从 Finder 导入仍按原方式复制，关联目录不会开启 Agent 自动投递。

项目文件夹内的原图是素材存在与内容的事实来源。CoreStudio 负责核对和维护数据关系；索引、整理结果、原生场景及其他附加信息都可能被外部修改或丢失。局部异常不得带崩应用或阻断整个项目的维护，能读取的有效内容继续可用，无法安全写回的部分单独暂停，不能用降级结果覆盖原件。

整理结果随项目保存、公开可读且不加密。原生 Excalidraw 场景继续完整保存，由 CoreStudio 项目适配桥接纳外部整理结果；不另建排布历史系统。图片可以帮助重建基础记录，但不能凭空恢复手动坐标、标注或生成信息。

这些是已确认的演进原则，不表示当前版本支持任意文件的完整双向同步。完整合同、现状差距与验收要求见[开放项目数据协议](../../../docs/doc/corestudio-open-project-contract.md)。

## Agent Integration Principles

[内嵌画布的自动投递](../../../docs/spec/2026-12-20-corestudio-agent-delivery.md)只在当前对话已连接画布且页面在线时启用。Agent 每完成一件给用户看的成品就投递一次，画布按任务分组并保留用户的布局。关掉页面就停止，不扫描目录或补投历史文件。

**任务发起位置决定调度者。** 在 CoreStudio 发起的直接生成由 CoreStudio 调度，并使用 CoreStudio 已配置的模型 API；在 Codex 发起的任务由 Codex 调度，默认使用 Codex 自身的生图能力。Codex 通过 CLI / Local Bridge 读取和写回 CoreStudio 数据，内置画布只承担查看、选择、标注和结果确认。

CoreStudio 不内置 Agent runtime，也不承担多 Agent 调度。应用内输入框只负责单次生成；需要分析、连续迭代或并行工作的任务从 Codex 发起，由 Codex 调度。

Agent 的正式项目操作默认经过 CoreStudio CLI / Local Bridge，使桌面客户端、CLI 和 Agent Board 共享同一套项目格式、事务和校验规则。用户通过文件管理器新增图片，以及后续通过公开整理文件修改排布，是独立的产品入口，由同一项目数据层核对接纳；这不构成 Agent 绕过授权直接改写内部事务文件的许可。

## Accessibility & Inclusion

以 WCAG AA 作为产品 UI 的默认基线。新增控件必须有可读文字或 `aria-label`，支持键盘焦点和 Escape 关闭浮层，不能只靠颜色传达状态。动效只用于状态反馈，保持 120-250ms 的短过渡，并遵守 `prefers-reduced-motion`。中文界面优先保证字号、行高和长路径/长项目名的可读性。
