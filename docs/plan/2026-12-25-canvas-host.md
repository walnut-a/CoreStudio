# 工作台画布适配边界

2026-12-25 · [Artifact Engine](2026-12-25-artifact-engine.md) · [独立 Canvas Engine Lab](2026-12-25-canvas-engine-lab.md)

正式工作台继续使用 Excalidraw。项目只保存一份原生场景，既有项目无需迁移。工作台没有新增切换引擎的入口。需要验证另一套布局实现时，在测试里绑定即可。

## M1　宿主与画布

[host.tsx](../../excalidraw/apps/image-board-desktop/src/canvas/host.tsx) 是工作台的画布入口。工作台调用适应内容、定位、焦点和放置命令，接收选中和视口事件。菜单根据实现声明的能力显示网格、导出和帮助。拖动、命中、绘制和历史记录留在引擎内。切换项目会卸载旧实例，定位在新实例完成加载后执行。

HTML 通过 [ArtifactHost](../../excalidraw/apps/image-board-desktop/src/client/artifactHost.ts) 获取隔离预览。输入焦点由当前宿主收回。工作台不接管网页内部状态，不生成快照，也不跟踪源文件变化。

## M2　工作台读取

[readItems](../../excalidraw/apps/image-board-desktop/kernel/sceneModel.ts) 只投影可识别的素材实例。实例 ID 标识一次放置，素材 ID 标识文件。右侧列表沿用原有去重逻辑，选区和检查器基于具体实例。未显示的图形、删除标记和未知扩展仍在完整场景内。

## M3　两条写入路径

| 来源 | 允许提交 | 数据保护 |
| --- | --- | --- |
| 正式画布 | 完整元素和支持的画布设置 | 保留原有恢复检查、原生撤销和远端更新策略 |
| 局部布局画布 | 手势结束后提交改动项的 ID、原修订标记及新位置和尺寸 | 不暴露完整场景写入口。拒绝过期、重复、非法尺寸和有关联约束的编辑。未列出的元素保持原样 |

局部实现使用 `bindLayoutCanvas`，通过 `items`、`artifacts` 和 `onLayout` 工作。先检查 `canEditLayout`。锁定、旋转、分组、Frame 内部或有绑定关系的对象交给原生画布处理。布局写入只取几何字段，按原顺序合并并更新版本。一次提交有任一项无效就全部拒绝。并发更新仍由 [SceneSync](../../excalidraw/apps/image-board-desktop/src/client/sceneSync.ts) 解决，保留服务端序号、冲突处理和保存防抖。

[sceneCodec](../../excalidraw/apps/image-board-desktop/kernel/sceneCodec.ts) 集中处理格式校验、视口恢复、修订比较和差异生成。[sceneOperations](../../excalidraw/apps/image-board-desktop/kernel/sceneOperations.ts) 与 [cards](../../excalidraw/apps/image-board-desktop/kernel/cards.ts) 封装投递分组、内容更新、生成占位和跨画布复制关系。业务层保留授权、文件收纳、布局策略和事务。原生图表转换、导出和旧项目兼容仍可使用 Excalidraw 格式。

## M4　往返验收

[宿主集成测试](../../excalidraw/apps/image-board-desktop/src/canvas/host.test.tsx) 创建临时项目，使用 Lab 的 Scene 移动 HTML，挂载真实 Artifact Viewer。保存前通过内核投递 Markdown，合并后只发送一次局部移动。关闭并重开项目，使用 Excalidraw 的 restoreElements 校验坐标、链接、图层顺序、箭头、分组、自定义字段和新增 Frame。此测试覆盖局部布局适配器，不要求另一套绘图工具实现全部原生编辑能力。

在 `excalidraw/` 下运行定向验证。

```sh
corepack yarn vitest run --maxWorkers=1 src/canvas/host.test.tsx src/canvas/boundaries.test.ts kernel/sceneModel.test.ts src/client/sceneSync.test.ts
```

[依赖检查](../../excalidraw/apps/image-board-desktop/src/canvas/boundaries.test.ts) 约束桌面应用的直接包导入和工作台对原生字段的使用。既有原生工具栏、帮助和侧栏的部分 CSS 仍依赖原生 DOM。更换完整编辑器或项目文件格式时，需要单独验证这些界面、原生工具和文件兼容。
