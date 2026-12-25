# Canvas Engine Lab

在 `excalidraw/` 运行 `corepack yarn dev:canvas`，打开 [独立画布](http://127.0.0.1:5200/)。保持这个地址，独立预览服务会校验宿主来源。退出开发服务时同时关闭预览服务。

- 触控板平移，捏合或 ⌘ / Ctrl + 滚轮以指针为中心缩放。空格临时抓手，H / V 切换工具，1 查看全部。
- 拖动标题移动，双击标题聚焦或返回。从空白处框选，或按住 Shift 点选多个标题。选中两页时可并排对比，返回时还原原先位置。Esc 可取消拖动。
- 页面内直接操作和输入。单击长网页后可在页内滚动。Esc 先把焦点交还画布。标题在极小比例下会隐藏，放大可见。
- 可在顶部打开或往空白处拖入可信的单文件 HTML，最多 100 个，合计不超过 64 MiB。脚本会执行，图片、样式和依赖需内联。没有项目目录访问、持久化、文件关联或快照。切换内容、数量或网页视口会重新加载。重排、对比、移动与缩放保留已挂载的文档。
- 性能测试会重排所有页面，待全部就绪后预热 700 ms，再自动平移缩放 8 秒。点击右下角的帧率查看最近 10 次记录。标签页隐藏时取消测量。

## 实验边界

[Scene](src/scene.ts) 只保存世界坐标、镜头和临时对比的原布局。[画布控制器](src/board.ts) 处理用户输入、选择和显示，平移缩放修改公共容器，移动只修改选中页面所在的容器。选框是容器自身的伪元素。离屏时隐藏页面，实例全部常驻。

[网页层](src/surfaces.ts) 使用 Artifact Engine 的 `mount` 和现有 HTML Canvas Lab 的 [LabClient](../../apps/image-board-desktop/src/html-lab/pages.ts)。复用同一组样例、布局、镜头曲线、统计函数与独立来源服务。每个页面分配不同的来源，只向匹配的预览窗口发送文档。实验不加载 Excalidraw、React 工作台或桌面内核，不提供绘图工具和项目保存。

## 自动化

从本目录运行。测量时两个 Lab 均需启动，原 Lab 从 `excalidraw/` 另开终端执行 `corepack yarn dev:html`。Chrome 只在后台运行，脚本不操作已有标签页。

```sh
corepack yarn test
corepack yarn test:browser
corepack yarn benchmark 4 30 100
corepack yarn benchmark --reverse 100 30 4
```

`--retina` 改用 DPR 2。macOS 上可单独编译 `../../apps/image-board-desktop/scripts/html-lab-footprint.c` 到临时目录，将可执行路径设为环境变量 `FOOTPRINT`，记录轨迹结束时 Chrome 进程组的物理内存。每轮单开浏览器，验证网页操作成功、iframe 无重载且文档状态保留。结果只用于比较实验条件下的宿主行为。

[对照条件、结果与局限](../../../docs/plan/2026-12-25-canvas-engine-lab.md)
