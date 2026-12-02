# Excalidraw Fork 维护说明

**日期：** 2026-12-02
**状态：** Current

## 当前基线

本仓库把 Excalidraw monorepo 作为源码目录保存在 `excalidraw/`，CoreStudio 桌面端实现集中在 `excalidraw/apps/image-board-desktop/`。

当前基线以 `excalidraw/upstream-baseline.json` 为机器可读的唯一事实来源。本表同时保留初始导入依据，不能把两者混用：

| 项目 | 当前记录 |
| --- | --- |
| CoreStudio 初始导入提交 | `0b6d56623aa6b9b2fb4c66a40921d4fffb134daf`（2026-04-17） |
| Excalidraw upstream 初始导入基线 | `1caec99b290c75cda05385e637138998807a65ae`（2026-04-13，`docs: change twitter label by X (#11158)`） |
| Excalidraw upstream 当前源码基线 | `4a12effe9a774816dcdaf2cd9d40adf3c246c9b5` |
| Excalidraw `v0.18.0` tag | `817d8c553c3389650f8b4503984a6d4a5d2f0c11`（2025-03-11，仅作版本历史参照） |
| Excalidraw `v0.18.1` tag | `a2ec2889babf7d2295469c6d90ebe77fae57df84`（2026-04-20，包含 Mermaid XSS backport） |
| `@excalidraw/excalidraw` | `0.18.0` |
| `@excalidraw/common` | `0.18.0` |
| `@excalidraw/element` | `0.18.0` |
| `@excalidraw/math` | `0.18.0` |
| `@excalidraw/utils` | `0.1.2` |

这里必须区分“初始导入基线”“当前源码基线”和“npm package version”：初始导入时，本地包仍标为 `0.18.0`，但源码已经来自 2026-04-13 的 upstream `master`，并不是 2025-03-11 的 `v0.18.0` tag。后续同步以源码 SHA 为准。直接拿初始导入和 `v0.18.0` 比较会出现 993 个路径差异，不能把 tag 当成 fork 基线，也不能再从初始导入 SHA 开始计算下一次升级。

### 2026-12-02 同步范围

从 `82d5847e` 同步至 `4a12effe`，共 22 条提交、138 个上游路径。该区间包含折线箭头绑定、Frame 内分组拖动、文字自动缩放和 SVG 字体导出修复。9 个路径与宿主补丁重叠，只有 `locales/zh-CN.json` 需要手工合并。保留宿主常用颜色、常用字体及 Mermaid 提示，纳入上游新增的工具栏提示和颜色校验翻译。另将既有的 Vitest 链接回调类型适配登记在 `build-and-test-integration`。

在 `host-action-integration` 的键盘分发中，文字自动缩放沿用上游快捷键判定。菜单项只对单个已换行文本出现，Option/Alt+W 则能双向切换一个或多个自由文本。

本轮止于 `4a12effe`。后续的 `ea74995a` 涉及扩展字体与离线字体策略，`30a4c631` 开始迁移 pnpm，两者均留待单独评估。继续使用 Yarn 1.22.22 和 Mermaid 转换器 3.6.0。

### 初始导入基线复核证据

把 `0b6d566:excalidraw` 与 upstream `1caec99` 展开后做 `diff -qr`：

- upstream 侧没有初始导入缺失的路径；
- 初始导入多出的 411 个路径主要是 CoreStudio 桌面应用 `apps/image-board-desktop/`，以及当时随源码一并导入的编译后 `.js` 文件；
- 两边共有文件只有 10 个内容不同：`dev-docs/docusaurus.config.js`、根 `package.json`、`packages/excalidraw/components/Actions.tsx`、`packages/excalidraw/components/Sidebar/Sidebar.test.tsx`、`packages/excalidraw/context/tunnels.ts`、`packages/excalidraw/index.tsx`、`packages/excalidraw/tests/excalidraw.test.tsx`、根 `tsconfig.json`、`vitest.config.mts` 和 `yarn.lock`。这些属于初始导入时已经存在的 CoreStudio 接入或构建改动，不是另一个 upstream tag 的证据。

可复核命令：

```sh
git fetch https://github.com/excalidraw/excalidraw.git \
  refs/heads/master:refs/upstream/excalidraw-master \
  refs/tags/v0.18.0:refs/upstream/excalidraw-v0.18.0 \
  refs/tags/v0.18.1:refs/upstream/excalidraw-v0.18.1

mkdir -p "$TMPDIR/corestudio-import" "$TMPDIR/excalidraw-upstream"
git archive 0b6d566:excalidraw | tar -x -C "$TMPDIR/corestudio-import"
git archive 1caec99b290c75cda05385e637138998807a65ae | \
  tar -x -C "$TMPDIR/excalidraw-upstream"
diff -qr "$TMPDIR/corestudio-import" "$TMPDIR/excalidraw-upstream"
```

## 当前补丁边界

当前 CoreStudio 对上游源码的定制按 `excalidraw/upstream-baseline.json` 中的 `patchGroups` 管理。该文件记录每组补丁的目的、核心路径和合同测试，本文件不再复制容易漂移的逐文件清单。

补丁组及共享路径归属以机器清单为准，避免在文档中维护第二份容易过期的数量和路径列表。

### 2026-09-05 定向回补

当时的 `currentSha` / `targetSha` 为 `85270fcc8db26f98d119e2d2752b0c0139e86e16`。本轮仅引入以下上游提交，登记在 `upstream-selection-color-backports` 组；后续完整基线覆盖这些提交后，可采用上游实现并移除该组：

| 上游提交 | 回补目的 |
| --- | --- |
| `c5a50d223feb5fceaebc916ad75f2dcecb399467` | 套索遵守包围/相交选择设置及边界几何修复 |
| `4872083c044491b6d5c96ae134a75464f96d6831` | 取色改进所依赖的填色工具光标与取色支持 |
| `cf212b2f3354c09bd6f960b53a9cfb0a3ecbfa58` | 深色主题取色、预览对比度及交互修复 |

仅回补这些提交的生产代码与对应测试，保留已有宿主补丁，不引入箭头文字拖动、跨 document 渲染或网页端功能。Electron 44 的剪贴板迁移位于桌面应用自有 `electron/systemClipboard.ts`，不下沉到上游画布。执行和验证进度见 [Review 修复计划](../plan/2026-09-05-corestudio-review-reliability.md)。

不要默认假设 `packages/` 与 Excalidraw upstream 完全一致。升级前必须运行 upstream 检查工具，并按补丁组复核目录级差异。

## 后续升级流程

1. 从 `excalidraw/upstream-baseline.json` 的 `currentSha` 起计算 upstream 变更，不从初始导入 SHA 或 `v0.18.0` tag 起算。
2. 确认目标 Excalidraw upstream commit 和 package version，将固定提交写入 `targetSha`。
3. 对比 `excalidraw/packages/` 和 upstream 的差异，先列出 CoreStudio 必须保留的初始接入改动及后续补丁。
4. 优先把 CoreStudio 逻辑留在 `excalidraw/apps/image-board-desktop/`，只有没有窄接入点时才修改 `packages/`。
5. 升级后至少运行：

```sh
cd excalidraw
corepack yarn test:typecheck
corepack yarn test:desktop --run
corepack yarn check:desktop-secrets --source
```

6. 验证通过后把 `currentSha` 更新为目标 SHA；如果新增或删除 CoreStudio 补丁，同步更新 `patchGroups` 和对应合同测试。

## 上游维护规范

本节定义 CoreStudio 以后如何观察和同步 Excalidraw upstream。

### 检查节奏

- 每次 CoreStudio 正式发布前检查一次 Excalidraw Release、security advisory 和当前 upstream `master` 的相关变更。
- 活跃开发期间至少每月检查一次；没有开发活动时不要求为了打卡制造同步提交，但恢复开发后必须先补做检查。
- 遇到画布、导入导出、字体、图片、剪贴板、国际化、浏览器兼容或安全问题时，先查询 upstream 是否已有修复，再决定本地补丁。
- upstream 发布安全修复，或发布与 CoreStudio 当前问题直接相关的版本时，立即进入评估，不等待月度检查。

检查不等于升级。没有明确收益、没有兼容验证或会扩大产品回归面的 upstream 变化，只记录观察结果，不强行同步。

### 同步单位

- 一次 PR 只处理一组目标明确、能够独立验证的 upstream 变化，例如一条安全修复或同一问题域的一组提交。
- PR 必须记录目标 upstream commit/tag、选择这些提交的原因、涉及的 CoreStudio 本地补丁、冲突处理和验证结果。
- 优先 cherry-pick、手工回补或按文件同步经过确认的小范围变化；不把 upstream `master` 整体 merge 作为常规升级方式。
- package version 只有在对应源码范围确实完成升级后才能修改，不能用版本号替代源码基线和差异证据。

### 禁止事项

- 禁止从 `v0.18.0` 重新推导当前 fork 基线。
- 禁止未经目录级 diff 就覆盖 `excalidraw/packages/`。
- 禁止把 CoreStudio 桌面逻辑继续下沉到上游 packages，除非桌面层不存在可维护的窄接入点，并在 PR 中解释原因。
- 禁止在同一个同步 PR 中顺带处理无关重构、产品功能或依赖大升级。
- 禁止仅因为 upstream 出现新版本就追求版本号一致。

### 完成标准

一次 upstream 同步只有同时满足以下条件才算完成：

1. 本文件更新了新的源码基线或补丁清单；
2. workspace scope 和依赖安全 contract 通过；
3. typecheck、完整桌面测试、secret scan、production build 和 bundle budget 通过；
4. 涉及最终桌面行为时完成 packaged smoke；
5. 经受保护 PR 合入，没有直接推送 `main`。


### CoreStudio 外部图片接纳边界（2026-09-05）

外部图片分类、稳定读取、沙箱解码、ledger、监听/退避和 UI 均在 `apps/image-board-desktop/`，通过自有资产事务与 Project Room 接入。普通目录正式原图读取是项目格式扩展；没有新增 Excalidraw packages 补丁或依赖。升级底座后应运行桌面回归及纯 Node 的 `test:agent-integration`，并核对真实桌面的批次撤销和原图/缓存展示。完整规则与验收记录见 [外部图片接纳需求](../spec/2026-09-05-corestudio-external-image-intake.md)。

### 桌面图片导出与本地能力（2026-12-02）

桌面项目菜单挂载上游 `ImageExportDialog`。对话框用画布现有文件预览，用户点击 PNG、SVG 或复制时，宿主按对话框最终给出的元素列表读取原图。原图只参与本次渲染。独立的桌面保存对话框默认指向项目的 `exports/`，沿用上游 Frame 裁切、背景、倍率和嵌入场景选项。通用画布的文件导出动作保持关闭，项目文件继续由 CoreStudio 管理。

后续能力分别评估如下。

- **原生 Mermaid 输入**。上游 `TTDDialog` 可以从本地依赖动态加载 Mermaid 解析器。桌面入口还需确定输入草稿的生命周期、插入位置和撤销行为，并在离线构建中验证按图型加载的资源。本轮沿用已有 CLI 写入入口。
- **本地图形库**。上游支持导入库文件，但默认菜单同时提供浏览和发布到外部图形库。若开放本地导入，需要宿主提供本地持久化、过滤外链操作并验证重启恢复。暂缓开放，沿用现有 CSP。
