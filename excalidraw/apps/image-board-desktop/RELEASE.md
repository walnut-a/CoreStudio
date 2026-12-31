# CoreStudio 桌面端发布清单

这份文件用于桌面端发布检查。源码保存在仓库中，生成的安装包不要提交到 git，统一上传到 GitHub Releases。

## 版本

桌面端版本号在：

```text
excalidraw/apps/image-board-desktop/package.json
```

当前发布版本以 `package.json` 为准，发布时不要在本文档里写死版本快照。

## 平台范围

当前已验证并正式发布的桌面包只有 macOS。`package.json` 的 electron-builder 配置只保留 macOS / DMG 目标；Windows NSIS 和 Linux AppImage 不再作为声明性目标保留。

如果后续要恢复 Windows 或 Linux 包，需要先在对应平台补齐构建、启动冒烟测试和发布说明，再把目标加回配置。

## Agent 接入文档交付门禁（包括同版本重新打包）

维护规则以 [接入文档维护链条](docs/agent-integration-maintenance.md) 为准。文档不能仅在本地修改后就认定已交付。

1. 修改公共 Skill 和受影响的用户指南；若官网的步骤或能力声明变化，修改唯一内容源 `docs/agent-integration/content.mjs`，运行 `node docs/agent-integration/generate.mjs` 同步官网、仓库指南和随包指南。不得直接改生成输出。
2. 运行接入文档、安装器和服务的定向测试。打包从同一份已确认源码生成；安装器使用包内资源，不下载线上脚本。
3. 合并并推送文档和安装资源到 main，等待官网部署完成。正式交付前从桌面应用目录执行 `corepack yarn check:agent-docs:online`，核对本地文件与 GitHub main 的内容哈希，以及中英文官网的实际响应。任何缺失、不同或网络失败均不得记为通过；保留命令输出作为交付证据。此检查用于交付，不阻止尚未合并代码的本地开发打包。
4. 对交付包执行现有 packaged smoke；若改动安装资源，用临时 HOME 验证通用 Skill、旧版迁移及本地 MCP，并检查集成更新状态。源码测试不能替代包内资源验收。
5. 同版本替换必须在 Release 说明记录实际源码提交、替换时间和 DMG SHA-256；保留原版本标签，不强推标签来追赶说明。持续维护的指南走 main，版本标签仅提供历史快照。
6. 分别报告源码、线上文档、官网、安装包与 Release 附件的状态。旧客户端若仍显示 `blob/v版本号` 链接，需安装含新链接逻辑的构建；更新 main 不能改变旧包中的链接。

## 2026-09-07：1.1.50 同版本交付记录

- 构建源码：`f8cd94922151540162dc82acf275d7e0f8e6cb6d`，PR #141 合并提交为 `4494b31c17de3dd5feaa8a0c98c34a6195ac98f1`，文件内容一致。版本标签保留原历史快照。
- 变更覆盖：统一接入文档和无界面安装、主动结束 Agent 连接、缩略图和文件位置修复、图片资产选中样式、设置默认通用、画廊切换闪烁修复。
- 远端完整 Desktop CI 通过；本地完整测试发现的两条过时契约已修正，80 项相关测试通过。
- 包内六宿主安装、重复安装、三宿主参考文档与用户修改保护通过；豆包未初始化技能目录时按预期返回可操作提示。
- packaged smoke 的旧版和多宿主安装、正式模式启动、QA 模式启动通过；测试进程已退出。
- 23 个接入文档与安装资源文件的 GitHub main 哈希及中英文官网内容一致性检查通过。
- Apple 公证：`17bd8a7f-8327-4ea0-acb3-0b7d6f8a4337`，Accepted；App 与 DMG 票据、Gatekeeper 和密钥扫描通过。
- 安装包：`CoreStudio-1.1.50-arm64.dmg`，137451855 字节。
- SHA-256：`e9175957362abc6666ac178ba745c6013673c22ae823e642c11b07a0eaa6d158`。
- 已安装旧构建的 1.1.50 用户需重新下载覆盖安装；同版本修订不触发版本号更新提醒。

## 本地打包

从代码工作区执行：

```sh
cd excalidraw
```

正式打包：

```sh
CSC_KEYCHAIN="$HOME/Library/Keychains/mylogin.keychain-db" corepack yarn package:desktop
```

正式发布不要在这个命令前额外运行 `build:desktop`；`package:desktop` 已经包含唯一一次生产构建。

同一版本、同一平台、同一份源码和同一套 Node / esbuild / Electron / electron-builder 工具链已经成功生成完整 App 与 DMG 时，再次执行该命令会直接复用现有产物，不会重复构建、公证。源码或实际工具链版本变化后必须重新生成，不能复用旧包。确实需要强制重新生成时，显式使用：

```sh
CORESTUDIO_FORCE_PACKAGE=1 CSC_KEYCHAIN="$HOME/Library/Keychains/mylogin.keychain-db" \
  corepack yarn package:desktop
```

目录包不属于常规发布流程，原来的 `package:dir` 入口已移除。只有明确排查安装态问题时才使用 `package:dir:diagnostic`，不要在正式打包前把它当作默认验证步骤。

这个命令会执行：

- renderer build
- 使用 workspace 内声明版本的 esbuild 构建 Electron main / preload / CLI runtime
- 扫描 renderer 和 Electron 构建输出，禁止写入 `/Users/`、`/home/` 或 `C:\Users\` 开发机路径
- 源码密钥扫描
- 打包输入密钥扫描
- electron-builder 生成签名 App 与 DMG
- 扫描签名 App 内的 `app.asar`，在公证前再次阻断开发机路径
- DMG 签名
- Apple 公证
- DMG / App 写入公证票据
- Gatekeeper 校验
- DMG blockmap 重新生成
- release 输出密钥扫描

唯一发布安装包是公证后的 DMG。`release/` 中的 `.app` 目录用于本地验证，`.blockmap` 是更新元数据，都不作为第二个安装包发布。

生成文件位于：

```text
excalidraw/apps/image-board-desktop/release/
```

`release/` 已被 git 忽略。

路径扫描也可以独立复核：

```sh
corepack yarn --cwd apps/image-board-desktop check:bundle-paths --build
corepack yarn --cwd apps/image-board-desktop check:bundle-paths --release
```

`build:electron` 通过固定的 Node 脚本设置 esbuild `absWorkingDir`，并在执行构建前核对实际加载版本必须等于 `package.json` 声明版本。禁止改回依赖调用目录或全局 PATH 的裸 `esbuild` 命令。

打包后先跑一次最小冒烟：

```sh
corepack yarn --cwd apps/image-board-desktop smoke:packaged
```

这个脚本会先在隔离目录中以正式模式启动最新的 macOS `.app` 产物，不注入 `CORESTUDIO_RUNTIME_MODE`，确认正式包完成 renderer 加载后自动退出；随后再验证隔离的 QA 身份。也可以用 `CORESTUDIO_APP_PATH=/path/to/CoreStudio.app` 指定待测包。

DMG 安装窗口布局由 `apps/image-board-desktop/package.json` 里的 `build.dmg` 和 `build/dmg-background.png` 固定，包括窗口尺寸、背景、图标尺寸以及 `CoreStudio.app` / `Applications` 两个图标的位置。当前 electron-builder 在设置背景图时以图片尺寸生成 Finder 窗口；标题栏会占用约 `32px` 的内容高度，因此 `640x452` 的背景底部预留了对应安全区，`build.dmg.window` 也保持同样尺寸。调整安装窗口视觉时，需要同步更新 SVG、1x / 2x PNG、窗口尺寸和测试，并重新生成 DMG。

## 签名

正式打包前，将 `CSC_NAME` 设置为钥匙串中 Developer ID Application 证书的 SHA-1 指纹（也可使用去掉证书类型前缀的名称），将 `CORESTUDIO_NOTARY_PROFILE` 设置为本机的 notarytool 配置名称。electron-builder 使用 `CSC_NAME` 选择证书，公证脚本使用同一身份签名 DMG。可以通过 `CSC_KEYCHAIN` 指定钥匙串。

## Apple 公证脚本

`package:app` 在生成 DMG 后调用 `notarize:release`。单独运行公证脚本时也支持 `CORESTUDIO_CODESIGN_IDENTITY`。可以用 `codesign -dv --verbose=4` 检查 app 的签名身份和 TeamIdentifier。

如果只是临时打一个不公证的内部包，可以显式跳过：

```sh
CORESTUDIO_SKIP_NOTARIZE=1 corepack yarn --cwd apps/image-board-desktop notarize:release
```

单独重跑公证：

```sh
cd excalidraw
CSC_KEYCHAIN="$HOME/Library/Keychains/login.keychain-db" \
  corepack yarn --cwd apps/image-board-desktop notarize:release
```

脚本成功后，预期校验结果应包含：

```text
accepted
source=Notarized Developer ID
```

可以直接校验发布目录里的 app：

```sh
xcrun stapler validate apps/image-board-desktop/release/mac-arm64/CoreStudio.app
spctl -a -vvv -t exec apps/image-board-desktop/release/mac-arm64/CoreStudio.app
```

## 密钥检查

发布前运行：

```sh
corepack yarn check:desktop-secrets --source --package-inputs --release
```

扫描会拦截常见 API Key、Bearer Token，以及本地 `image-board-settings.json` 配置文件。

模型服务 Key 只保存在用户本地应用数据目录，不应该进入源码或安装包。

## GitHub Release

提交并推送源码后，从仓库顶层上传安装包：

```text
excalidraw/apps/image-board-desktop/release/CoreStudio-1.1.0-arm64.dmg
```

示例：

```sh
gh release create v1.1.0 \
  excalidraw/apps/image-board-desktop/release/CoreStudio-1.1.0-arm64.dmg \
  --title "CoreStudio 1.1.0" \
  --notes-file release-notes.md \
  --repo OWNER/REPO
```

如果后续加入自动更新，再同时上传对应的 `.blockmap` 文件。

## 稳定版更新清单

官网将仓库中的 `website/updates/stable.json` 发布到 [稳定版清单](https://getcorestudio.com/updates/stable.json)。已接入更新检查的客户端从该地址读取版本。官网首页的下载按钮直接指向 [GitHub 最新正式版](https://github.com/walnut-a/CoreStudio/releases/latest)。

1.1.80 至 1.1.82 的桌面包均未接入应用内更新检查。使用这些版本时，请通过官网或 GitHub 下载更新。

清单只能在签名、公证、GitHub Release 和线上 DMG 都验证完成后更新。根据实际 Release 填写版本、发布时间、最低系统版本、下载与说明链接、DMG 大小、SHA-256 和中英文摘要，然后运行：

```sh
node --test website/update-manifest-contract.test.mjs
```

官网部署工作流会再次执行同一合同测试。部署成功后，在线复核清单内容和 DMG 链接。应用内更新提醒需另用支持此功能的客户端验证。开发中的 `package.json` 可以高于线上稳定版，不能为了让版本相等而提前发布清单。

## 1.1.60 发布说明

- 优化图片较多时的画布平移与缩放，减少重复业务计算和小地图绘制。
- 按视口分批加载合适清晰度的图片，缩回总览后降低普通图片的显示分辨率，减少已浏览高清图的持续占用。
- 修复画廊大图使用方向键切换图片的问题。

系统要求：Apple Silicon Mac，macOS 13 或更高版本。本版不改变 Excalidraw 底层、项目格式、Bridge 协议或 Agent 集成版本。裁剪图片保留与裁剪坐标一致的显示分辨率，放大后的清晰度可能受裁剪时所用尺寸限制。真实大项目的具体帧率改善尚未量化。

### 1.1.60 发布验收

- 发布源码：`9ff85089e7af633a552789722b25fddf7ba9a997`，PR #170；标签 `v1.1.60` 精确指向该提交。Excalidraw 底层与 1.1.59 主线保持一致。
- 正式 Desktop CI 通过：[37800667665](https://github.com/walnut-a/CoreStudio/actions/runs/37800667665)；322 个桌面测试文件通过，2520 项通过、2 项跳过，另有 50 项 Agent Node 集成测试通过；类型检查、文档一致性、源码扫描、生产构建与包体预算均通过。本机完整桌面回归 2522 项通过，版本检查 101 项通过。
- 固定开发版完成 600 张图片平移、缩放与小地图检查，以及大图清晰度双向切换、裁剪与撤销检查；未量化真实用户项目 FPS。
- Apple 公证：`2ffc42a7-6487-402d-85d8-0cecc998257c`，Accepted；签名、App 与 DMG 票据、Gatekeeper、路径与密钥扫描、DMG 完整性验证通过。
- 正式模式与 QA packaged smoke、旧版及多宿主 Agent 安装通过；本次打包及隔离测试进程已退出。
- 接入文档在线检查：23 个源码文件与 GitHub main 一致，中英文官网内容一致；本版未修改接入安装资源。
- 安装包：`CoreStudio-1.1.60-arm64.dmg`，137469889 字节；SHA-256：`f16494eda8e04e65d3840c9dc59bf1484c09eb082b12873448eeb627566e75be`。服务端附件摘要及公开地址重新下载结果均与本地公证包一致。
- Release 于 `2026-10-08T15:48:34Z` 公开发布并标记 Latest；稳定版清单仅在公开附件核验后更新。本次未替换本机正式应用或已安装 Skill，未修改正式用户数据。

## 1.1.59 发布说明

- 修复项目文件夹中已有图片被删除后，后续新图片自动加入画布时与现有图片隔出大段空白的问题。
- 自动追加只参考仍在项目文件夹且仍显示在画布上的图片；已有图片位置和原有顺序保持不变。

系统要求：Apple Silicon Mac，macOS 13 或更高版本。本版不改变项目格式、Bridge 协议或 Agent 集成版本。

### 1.1.59 发布验收

- 发布源码：`9b1ccfcf7a3b9572dba7680e32d59cf8752f586d`，修复 PR #167、版本 PR #168；标签 `v1.1.59` 精确指向该提交。
- 正式 Desktop CI 通过：[35767830965](https://github.com/walnut-a/CoreStudio/actions/runs/35767830965)；桌面测试、Agent 集成、类型检查、密钥扫描与生产构建均通过。
- Apple 公证：`465a4663-8ce1-4b36-8a28-8a1e59e8a9b6`，Accepted；App 与 DMG 票据、Gatekeeper、路径扫描及 DMG 完整性验证通过。
- 正式模式与 QA packaged smoke、旧版及多宿主 Agent 安装通过；隔离测试进程已退出。
- 接入文档在线检查：23 个源码文件与 GitHub main 一致，中英文官网内容一致。
- 安装包：`CoreStudio-1.1.59-arm64.dmg`，137465111 字节；SHA-256：`7ca21b31df2f760ef7acf0d36827a58e9a60ab56e81de820ea7246e21b5b23f4`。公开附件重新下载后大小和摘要一致。
- Release 于 `2026-09-22T18:46:34Z` 公开发布；稳定版清单在公开附件核验后更新。本次未替换本机正式应用或已安装 Skill，未修改正式用户数据。

## 1.1.58 发布说明

- 修复重启或磁盘重新挂载后，项目文件夹仍在却无法从最近项目打开的问题；最近项目按原路径与项目 ID 确认，不再依赖历史磁盘设备编号。
- 原项目已移动、改名或暂时不可读时，保留最近记录，不自动切换到同 ID 的备份；可通过“打开项目”重新定位。
- 打开失败只显示简短中文提示，隐藏 Electron IPC 技术前缀；重试沿用现有提示区域，不增加弹窗。

系统要求：Apple Silicon Mac，macOS 13 或更高版本。本版不改变项目格式、Bridge 协议或 Agent 集成版本。

### 1.1.58 发布验收

- 发布源码：`4ac767ab45b2d42a87dd801f0bcb9f1094bc2668`，PR #165 合并提交；标签 `v1.1.58` 精确指向该提交。
- 正式 Desktop CI 通过：[35515447974](https://github.com/walnut-a/CoreStudio/actions/runs/35515447974)；316 个桌面测试文件通过，2484 项测试通过、2 项跳过，另有 44 项 Agent Node 集成测试通过；类型检查及生产构建通过。
- Apple 公证：`f87176bb-d286-4342-b478-677829cd011c`，Accepted；签名、App 与 DMG 票据、Gatekeeper、路径与密钥扫描及 DMG 完整性验证通过。
- 正式模式与 QA packaged smoke、旧版及多宿主 Agent 安装通过；测试进程及临时用户目录已清理。
- 接入文档在线检查：23 个源码文件与 GitHub main 一致，中英文官网内容一致。
- 安装包：`CoreStudio-1.1.58-arm64.dmg`，137464992 字节；SHA-256：`f2f57d1a23f097e5c83dd493f05ce7c263b8cf0608d159e09e7026c52df07b29`。公开附件重新下载后大小和摘要一致。
- Release 于 `2026-09-20T14:53:15Z` 公开发布；稳定版清单在公开附件核验后更新。本次未替换本机正式应用或已安装 Skill，未修改正式用户数据。

## 1.1.57 发布说明

- 补齐 Agent 整理已有图片的流程，区分已存整理顺序、素材批次记录时间、文件创建时间和真实添加时间，避免把旧顺序直接当成时间顺序。
- 按已确认的排序依据同时更新公开顺序与坐标，保留原图、图片尺寸和删除状态；写入前核对变化，写入后验证 Room、原生场景及保存结果。
- 公共 Skill 升级为 26，Agent 集成合同升级为 2.2.2，同步随包指南。更新应用后，请在 Agent 集成中更新本机 Skill。

系统要求：Apple Silicon Mac，macOS 13 或更高版本。本版修订 Agent 操作指引与安装版本，不改变自动接纳算法、项目格式 v2 或 Bridge 协议 7。

### 1.1.57 发布验收

- 发布源码：`38d5959155427642ffabc22fd6061b545c9cdd34`，PR #163 合并提交；标签 `v1.1.57` 精确指向该提交。
- 正式 Desktop CI 通过：[35455838605](https://github.com/walnut-a/CoreStudio/actions/runs/35455838605)；119 项定向测试、Skill 校验及生成文档一致性检查通过。
- Apple 公证：`c2f60602-ea66-4b7d-a97d-b7f397858b93`，Accepted；签名、App 与 DMG 票据、Gatekeeper、路径与密钥扫描及 DMG 完整性验证通过。
- 正式模式与 QA packaged smoke、旧版及六宿主 Agent 安装通过；额外验证三宿主参考文档、版本 26、摘要、重复安装、旧版记录升级和用户修改保护，临时 HOME 已清理，无测试进程残留。
- 接入文档在线检查：23 个源码文件与 GitHub main 一致，中英文官网内容一致。
- 安装包：`CoreStudio-1.1.57-arm64.dmg`，137470105 字节；SHA-256：`ccc7dfc4dd9f98e065ee2cdf5fb7f77cf6db45ef2ee57fac0b8ef7272275776a`。公开附件重新下载后大小和摘要一致。
- Release 于 `2026-09-19T17:03:55Z` 公开发布；稳定版清单在公开附件核验后更新。本次未替换本机正式应用或已安装 Skill，未修改正式用户数据。

## 1.1.56 发布说明

- 调整项目文件夹图片自动接纳：合理使用横向宽度后向下换行，同批按创建时间排序，后发现的追加，保留已有手动排布。
- 项目整理顺序和坐标保存在公开的 `project.json`，支持外部编辑并同步画布；完整 Excalidraw 原生场景继续独立保存。
- 补齐项目文件缺失、损坏、外部修改冲突和文件夹改名的处理，提供差异预览、版本选择及从当前画布或原图重建。
- CLI 新增开放项目能力和存储状态诊断，公共 Skill 与安装契约同步到集成版本 2.2.1 / Skill 25。

系统要求：Apple Silicon Mac，macOS 13 或更高版本。本版启用项目格式 v2；旧项目由应用迁移。仅剩原图时重建会创建新项目身份，无法还原已丢失的手动位置、文字或生成参数。Agent Bridge 协议仍兼容版本 7。

### 1.1.56 发布验收

- 发布源码：`62f132bbc7da48c6053b0e19f9acb07df40f78e0`，PR #161 合并提交；标签 `v1.1.56` 精确指向该提交。
- 正式 Desktop CI 通过：[35449381443](https://github.com/walnut-a/CoreStudio/actions/runs/35449381443)。功能阶段的完整桌面回归及 SOURCE DEV 验收记录见开放项目协议，CLI / Skill 配套 244 项定向测试通过。
- Apple 公证：`a62b59cd-613b-4e71-a5fa-174d8b57d18d`，Accepted；签名、App 与 DMG 票据、Gatekeeper、路径与密钥扫描及 DMG 完整性验证通过。
- 正式模式与 QA packaged smoke、旧版及六宿主 Agent 安装通过；额外验证三宿主参考文档、版本 25、摘要、重复安装、旧版记录升级和用户修改保护，临时 HOME 已清理，无测试进程残留。
- 接入文档在线检查：23 个源码文件与 GitHub main 一致，中英文官网内容一致。
- 安装包：`CoreStudio-1.1.56-arm64.dmg`，137469682 字节；SHA-256：`1bc4966acbdefeea729c7e131d36eaa98ba088a947f122324949b8ffcc1e2d56`。公开附件重新下载后大小和摘要一致。
- Release 于 `2026-09-19T15:09:55Z` 公开发布；稳定版清单在公开附件核验后更新。本次未替换本机正式应用或已安装 Skill，未修改正式用户数据。

## 1.1.55 发布说明

- 修复右键菜单粘贴图片没有反应的问题，保留快捷键粘贴行为。
- 生成模型选择按项目保存；没有项目偏好时仍使用默认模型，不再依赖浏览器缓存记忆。
- 输入框保留紧凑单行布局，显示精简模型名称，悬停查看完整名称，点击打开模型设置。

### 1.1.55 发布验收

- 发布源码：`2f31b81f038dbd6d5cad9812c52e4b0e364faf57`，PR #158 合并提交；标签 `v1.1.55` 精确指向该提交。
- 正式 desktop CI 通过；本地全量回归 306 个测试文件、2410 条通过，唯一旧按钮名称断言修正后所在测试组 25 条通过；Agent Node 集成 5 个文件、37 条通过。
- Developer ID 签名、公证、应用与 DMG 票据附加、Gatekeeper 验证通过。公证编号：`a7b73974-6be3-4db9-b7b9-e301bef5caac`。首次票据下载遭遇 TLS 错误，仅重试附加步骤后成功。
- 安装包：`CoreStudio-1.1.55-arm64.dmg`，137458133 字节；SHA-256：`c92d443095d8ddd54c3921e1b3c432282ff980182dde0554d2d54fb418a79a98`。公开附件重新下载后大小与摘要一致。
- 正式模式与 QA packaged smoke、旧版及多宿主 Agent 安装验证通过；首次 smoke 清理临时目录发生退出竞态，确认无残留后重跑通过，最终再次确认无测试进程残留。
- 源码、打包输入及 release 密钥扫描通过；Agent 文档在线检查确认 23 个文件与发布源码、中英文官网一致。
- Release 已公开发布；稳定版清单仅在公开附件验证后更新。本次不替换本机正式应用，不修改正式用户数据。

## 1.1.54 发布说明

- 统一 CoreStudio 桌面端图片输入协议，桌面文件选择、项目目录自动接纳、Inbox、Agent/CLI 写入和系统剪贴板不再分别维护格式白名单。
- 自动接纳与 Agent/CLI 写入扩展支持 AVIF、GIF、BMP、ICO 和 JFIF，并继续支持 PNG、JPEG、WebP 与静态 SVG；JFIF 统一按 JPEG 原图和 `image/jpeg` 持久化。
- 新增 GIF、BMP、ICO、AVIF 的容器头与尺寸检查，所有持久化入口继续执行 64 MiB、6400 万像素和隔离真实解码限制；系统剪贴板输入仍统一转换为 PNG。
- CoreStudio 协议保留在桌面适配层，不修改上游 Excalidraw；契约测试负责检测上游画布白名单与桌面协议的格式或 MIME 漂移。

系统要求：Apple Silicon Mac，macOS 13 或更高版本。本版不修改项目文件格式、Agent Bridge 协议或上游 Excalidraw 基座。

### 1.1.54 发布验收

- 发布源码：`0c61950fa2cfc0135a2e9912f7837b5b0425c9c8`，PR #156 的合并提交；标签 `v1.1.54` 精确指向该提交。
- 本地完整桌面测试通过：307 个测试文件、2409 项测试；Agent Node integration 5 个测试文件、37 项测试；TypeScript 类型检查通过。远端必需检查通过：[34834284080](https://github.com/walnut-a/CoreStudio/actions/runs/34834284080)。
- SOURCE DEV 已验证 9 类实际图片样本解码；packaged smoke 的正式模式、QA 模式、旧版与多宿主 Agent 集成检查通过，测试进程已退出。
- Apple 公证：`68318a6b-479f-480c-935a-314554babc8d`，Accepted；App 与 DMG 票据、Gatekeeper、DMG 完整性、路径扫描和发布产物敏感信息扫描通过。
- 安装包：`CoreStudio-1.1.54-arm64.dmg`，137446445 字节；SHA-256：`e43465cd47f6512c38bec0038acb5b70217daf455a841a904c095be843c7a272`。
- GitHub Release 附件已通过公开地址重新下载，大小、SHA-256 与本地产物完全一致。

## 1.1.53 发布说明

- 重构画廊图片详情：从所选缩略图平滑放大进入，关闭时缩回原位置；图片切换改为右侧纵向导航，并统一弹窗、遮罩和侧栏的出现时序。
- 详情工具集中为悬浮侧边栏，移除标题、尺寸和原始尺寸等非关键入口；支持按钮、快捷键和滚轮连续缩放，放大后可拖动查看细节。
- 画廊与画布复用同一套图片信息排版、控件尺寸、图标语义和配色色板复制提醒。
- 画廊记住上次浏览位置，滚动条仅在滚动时显示；离开顶部后提供平滑回到顶部入口。

系统要求：Apple Silicon Mac，macOS 13 或更高版本。本版不修改项目文件格式或 Agent 集成协议。

### 1.1.53 发布验收

- 发布源码：`75f96d725ed35234f913d7ccfc57d67656bb25a1`，PR #152 的合并提交；标签 `v1.1.53` 精确指向该提交。
- 本地完整桌面测试通过：306 个测试文件、2385 项测试；TypeScript 类型检查通过。远端必需检查通过：[34804537944](https://github.com/walnut-a/CoreStudio/actions/runs/34804537944)。
- SOURCE DEV 真实窗口已验收连续缩放、放大后拖动、图片信息排版及配色色板复制提醒；packaged smoke 的正式模式、QA 模式、旧版与多宿主 Agent 集成检查通过，测试进程已退出。
- Apple 公证：`32aa5397-e12f-4548-a664-26c76995f2c8`，Accepted；App 与 DMG 票据、Gatekeeper、DMG 完整性、路径扫描和发布产物敏感信息扫描通过。
- 安装包：`CoreStudio-1.1.53-arm64.dmg`，137444594 字节；SHA-256：`6d3400e3f9d0d6b3ac1c0a74bcd4b8910e37426017e64d6c5351696e1a67622a`。
- GitHub Release 附件已通过公开地址重新下载，大小、SHA-256 与本地产物完全一致。

### 1.1.53 同版本替换记录（2026-09-14）

- 替换源码：`12f8ff595d2e2ccf0f58e27d19c8566361c1ddf9`，PR #154 的合并提交；保留原 `v1.1.53` 标签，不强推标签。
- 变更覆盖：画廊详情首次打开与连续切图时不再显示短暂的读取提示；缩略图或上一张会稳定承接到原图解码完成，真实读取失败时仍保留错误和重试入口。
- 远端必需检查通过：[34811486248](https://github.com/walnut-a/CoreStudio/actions/runs/34811486248)；本地 23 项定向测试、TypeScript 类型检查和 SOURCE DEV 真实窗口验收通过。
- Apple 公证：`dc0a172a-55d6-47b8-93a6-cb496de35853`，Accepted；App 与 DMG 票据、Gatekeeper、packaged smoke、路径扫描和发布产物敏感信息扫描通过。
- 替换时间：`2026-09-14T06:17:20Z`；安装包：`CoreStudio-1.1.53-arm64.dmg`，137443765 字节；SHA-256：`5f9663b8ff5aae66eebe2934769166cf3f609b694dbfa336c6f386af2b825392`。
- GitHub Release 同名附件已替换，并从公开地址重新下载；大小、SHA-256 与本地产物完全一致。已安装 1.1.53 的用户需重新下载覆盖安装，同版本修订不会触发版本号更新提醒。

## 1.1.52 发布说明

- 新增 GPT Image 2.5 Flare 与 GPT Image 2.5 Sunburst，支持 OpenAI 直连和 ZenMux，统一使用 OpenAI Images 生成与编辑接口。
- 完整开放模型支持的质量档位，包括自动、低、中、高、超高和最高；切换到旧模型时会自动归一化不支持的档位。
- 支持透明背景、最多 10 张批量输出、最多 16 张参考图，以及正方形、横版和竖版的 2K / 4K 尺寸预设；透明输出自动使用 PNG。
- GPT Image 2 及 2.5 默认使用最低审核级别。客户端会保留新版内置模型，旧版远端目录缓存不会再导致 2.5 模型从列表消失。
- 项目文件夹自动接入图片时使用限定宽度的分批布局，达到边界后向下换行，并避开画布上的现有内容。
- 生成任务根据提示词中记录的参考元素定位结果；即使提交时选区已经清空，生成图仍优先落在参考图右侧的最近空位。

系统要求：Apple Silicon Mac，macOS 13 或更高版本。本版不修改 Excalidraw 基座、项目文件格式或 Agent 集成协议；未增加独立蒙版或局部编辑入口，继续复用画布批注和整张参考图能力。

### 1.1.52 发布验收

- 发布源码：`1d6ca7389d425831fd369e7635be82fa7de043bf`，PR #146 的合并提交；标签 `v1.1.52` 精确指向该提交。
- 本地完整桌面测试通过：306 个测试文件、2373 项测试；TypeScript 类型检查通过。远端必需检查两次均通过：[34347725573](https://github.com/walnut-a/CoreStudio/actions/runs/34347725573)、[34347969635](https://github.com/walnut-a/CoreStudio/actions/runs/34347969635)。
- packaged smoke 的正式模式、QA 模式、旧版与多宿主 Agent 集成检查通过，测试进程已退出。
- Apple 公证：`0aaea94d-d5a6-4554-928c-0b3cd92d40c4`，Accepted；App 与 DMG 票据、Gatekeeper、DMG 完整性和发布产物敏感信息扫描通过。
- 安装包：`CoreStudio-1.1.52-arm64.dmg`，137448488 字节；SHA-256：`b42615ed0c8b4f92ad1434ba8090ae2b226d01742d4b2823c4a74f59227f4ddf`。
- GitHub Release 附件已通过公开地址重新下载，大小、SHA-256 与本地产物完全一致。

### 1.1.52 同版本替换记录（2026-09-10）

- 替换源码：`267e582d1f09c62a4b358d0075a7716d86803648`，PR #148 的合并提交；保留原 `v1.1.52` 标签，不强推标签。
- 变更覆盖：项目文件夹图片自动换行布局，以及生成图按已记录的参考元素就近落点。
- 远端必需检查通过：[34435215784](https://github.com/walnut-a/CoreStudio/actions/runs/34435215784)；本地相关定向测试、TypeScript 类型检查和 packaged smoke 通过。
- Apple 公证：`24a6b430-6d87-4421-8a04-6f18fbf763ab`，Accepted；App 与 DMG 票据、Gatekeeper 和发布产物敏感信息扫描通过。
- 替换时间：`2026-09-10T04:09:50Z`；安装包：`CoreStudio-1.1.52-arm64.dmg`，137454231 字节；SHA-256：`a0a7a50fa60f4cb6610ceb70842133773e7abc831220871a2cb9f596557efc53`。
- GitHub Release 同名附件已替换，并从公开地址重新下载；大小、SHA-256 与本地产物完全一致。

### 1.1.52 同版本替换记录（2026-09-13）

- 替换源码：`ed89b8ddef6b928e22cc0e36a461054ab27d701c`，PR #150 的合并提交；保留原 `v1.1.52` 标签，不强推标签。
- 变更覆盖：修复图片详情侧栏中的复制按钮被 Excalidraw 通用内边距挤压，统一图片 ID、提示词和错误信息复制入口为 32px 点击区域与 16px 图标。
- 远端必需检查通过：[34767137306](https://github.com/walnut-a/CoreStudio/actions/runs/34767137306)；本地 58 项定向测试、TypeScript 类型检查和 SOURCE DEV 真实窗口验收通过。
- Apple 公证：`30465b52-d561-4cc3-97d2-020134990842`，Accepted；App 与 DMG 票据、Gatekeeper、packaged smoke、路径扫描和发布产物敏感信息扫描通过。
- 替换时间：`2026-09-13T16:05:49Z`；安装包：`CoreStudio-1.1.52-arm64.dmg`，137454799 字节；SHA-256：`69652b5d9fe1f05e1ed3ebcd95765b0433f934a31e6605ca151ef6179442c4f9`。
- GitHub Release 同名附件已替换，并从公开地址重新下载；大小、SHA-256 与本地产物完全一致。

## 1.1.51 发布说明

- 在画布和画廊的图片属性面板中增加本地主色板提取，显示最多六个圆角方形色块；悬停显示 HEX 色值，点击直接复制并复用现有成功提示。
- 重构右侧图片属性的信息层级：图片信息、配色、生成信息和编辑链分别成组；名称、尺寸、格式直接展示，来源、时间、文件位置和图片 ID 收进统一的“更多信息”。
- 统一生成中与失败状态的排版，错误详情与图片信息共用折叠样式；任务阶段不再把请求尺寸、服务、种子或反向提示词误当作已生成图片信息。
- 移除图片属性中的重命名入口，模型显示友好名称；裁切完成操作改用产品标准小型主按钮，画布和画廊沿用同一侧栏宽度、间距与文字规范。

系统要求：Apple Silicon Mac，macOS 13 或更高版本。本版不修改 Excalidraw 基座、项目文件格式或 Agent 集成协议；配色在客户端本地提取，不接入 AI 服务。

### 1.1.51 发布验收

- 发布源码：`7a6f1d7e6811763fe69b6e5fc15d617197acb540`，PR #144 的合并提交；标签 `v1.1.51` 精确指向该提交。
- 本地完整桌面测试通过：306 个测试文件、2364 项测试；TypeScript 类型检查通过。远端必需检查 `desktop` 通过。
- packaged smoke 的正式模式、QA 模式、旧版与多宿主 Agent 集成检查通过，测试进程已退出。
- Apple 公证：`324e694d-3787-4d08-a134-8617cb3366b8`，Accepted；App 与 DMG 票据、Gatekeeper 和发布产物敏感信息扫描通过。
- 安装包：`CoreStudio-1.1.51-arm64.dmg`，137453282 字节；SHA-256：`aa5d777e1a640771bcd3d759e80f7a8a5ff841f518dfbe98891afd30ca1377a6`。
- GitHub Release 附件已通过公开地址重新下载，大小、SHA-256 与本地产物完全一致。

## 1.1.50 发布说明

- 新增 WorkBuddy、千问办公中国版和豆包工作接入，分别安装宿主 Skill，共用本机 CLI；会话与图片生成权限保持独立。
- 根据三款客户端的实际接入过程补齐准备步骤、首次使用指令和故障排查。千问明确使用官方扩展连接外部 Chrome；豆包使用“本地电脑”任务，WorkBuddy 需在本地任务中加载浏览器工具。
- 随包 Skill 升级到 24，集成版本为 2.2.0；已安装旧集成的用户可在“应用设置 → Agent 集成”更新对应宿主。
- 同步中英文官网和 WebMCP 接入指南，并修正指南信息区在中等屏幕和手机宽度下的留白、分栏、边框与长路径换行。

系统要求：Apple Silicon Mac，macOS 13 或更高版本。原生生图能力取决于宿主账号和当前任务；本轮未进行收费生图验收。使用 CoreStudio 生图仍需单独授权。本次更新不改变项目文件格式或 Excalidraw 基座。

### 1.1.50 发布验收

- 安装包来源：`1d71775ddf967cf01da6c3978cda8da6327600d1`（PR #138）；完整桌面 CI 2333 项通过、2 项跳过，Agent Node integration 33 项通过。
- Apple 公证 `5a5032a8-2155-4aed-bf2e-da906f811891` 已接受，App / DMG 签名、票据、Gatekeeper、DMG 完整性和发布扫描通过。
- 六宿主安装、正式模式与隔离 QA 模式 packaged smoke 通过；验收脚本原有三宿主白名单已补齐为六宿主，并补充豆包默认目录的隔离初始化。该脚本及测试不进入安装包，不改变已签名产物。
- 类型检查及 smoke 脚本 5 项回归测试通过；临时验收进程与端口已退出。
- GitHub Release 已公开，并从公开链接重新下载核对：137422652 字节，SHA-256 `58361ad773e90d39e7a5511e9349325ff54a06ab4c63b7a4d687132bdf51b795`，与本地和 GitHub 附件摘要一致。
- 公开下载验证后同步稳定版清单；官网样式修复已部署并截图，不替换本机已安装应用。

## 1.1.49 发布说明

### 同版本修订：图片缓存提示与裁切参考图（2026-09-06）

- 修复单张裁切图作为生图参考时仍上传完整原图的问题。沿用 Excalidraw 导出能力，只导出裁切可见区域，保留翻转、旋转和原始裁切分辨率；未裁切的单图继续直接使用原图。
- 裁切导出失败时停止本次参考图构建，不回退发送隐藏区域；保留原图片的来源和生成链信息，不改项目资产。
- 缩略图重建失败仍保留在维护报告中，但不再被汇总成红色“图片资源暂时不可用”；原图读取失败、索引缺失和未知失败继续提示。
- 先失败后实现的回归测试、163 项定向测试和类型检查通过。浏览器调用真实生产组件与导出函数，确认原图 1200×800 裁切为 600×800，翻转并旋转后为 800×600，被裁掉颜色的像素数为 0；缓存失败无红色提示，原图缺失仍有提示。
- 按用户要求维持版本 1.1.49，重新签名公证后替换同名 Release DMG，并同步稳定版清单哈希。已经安装旧 1.1.49 的用户需要重新下载安装，版本比较不会提示同版本修订。

本版汇总此前本地安装包中的图片浏览改进，并增加 ZenMux 新模型适配。

- 新增只读查看模式，从左上角“图片资产”切换，以网格平铺项目图片；默认隐藏名称，点击查看大图，关闭后回到原浏览位置。
- 大图支持返回画布并定位图片，右侧属性面板可折叠，集中展示图片信息、生成提示词和生成链；查看模式不支持拖拽和批注。
- 重新整理图片属性分类和侧栏样式，统一到现有设计系统。
- 增加 ZenMux Muse Image 1.0 和 Grok Imagine Image 2.0 的文本生图、单张参考图编辑适配，保留现有 Gemini / GPT Image Vertex 接口。
- 新客户端使用兼容的新模型目录入口；在“应用设置 → 图片集成 → 模型目录”点击“检查更新”，可获取包含两款新模型的 22 个 ZenMux 图片预置。旧客户端目录保持独立。

系统要求：Apple Silicon Mac，macOS 13 或更高版本。新模型已完成协议测试及界面验收，尚未进行付费生图质量验收。本版不修改 Excalidraw 基座、项目文件格式或 Agent 集成协议。

### 1.1.49 同版本修订验收

- 来源提交：`a09096d53d9c24a053a7b141b639e61c878b5ce6`，PR #135 已合并，`v1.1.49` 标签同步到该提交。
- 远端 desktop：301 个文件、2302 项测试通过，2 项跳过；Agent Node integration 33 项通过。
- Developer ID 签名、Apple 公证（`1ff6bf31-5dd9-4cb5-95ed-7c190cc3e074`）、App / DMG 票据与 Gatekeeper 均通过。
- production / QA packaged smoke、DMG 完整性、源码与打包输出扫描、包体预算通过；asar 中 135 个 JS / HTML 文件与当前构建逐字节一致，临时验收进程已退出。
- 已替换同名 Release 附件并从公开链接重新下载：大小 137397348 字节，SHA-256 与本地及 GitHub 附件摘要一致：`c238ee53a0fc9004578e5a4ad9fcd298813bf65154b36cfd23acb38a113a0ea8`。
- 公开下载验证后同步稳定版清单；版本与原始发布时间保持不变，不替换本机已安装应用。

### 1.1.49 首次发布验收（替换前历史记录）

- 来源提交：`04012434ed6babfc6bce0878c68ff14376870d40`，PR #133 已合并。
- 远端 desktop：301 个文件、2299 项测试通过，2 项跳过；Agent Node integration 33 项通过。
- Developer ID 签名、Apple 公证（`8cf6290f-73b3-4b0e-a1fe-d72b708e4ecc`）、App / DMG 票据与 Gatekeeper 均通过。
- 正式模式与隔离 QA 模式 packaged smoke、DMG 完整性、源码与打包输出扫描、包体预算通过；测试进程已退出。
- Release 公开后重新下载 DMG，大小 137396685 字节，SHA-256 与本地及 GitHub 附件摘要一致：`103a472143ec75a78ed76c34a0fa198a2d5c30a513b2ffefe0370f8a7613d889`。
- 仅在上述验证通过后更新 `website/updates/stable.json`；不替换本机已安装应用。

## 1.1.46 发布说明

- 图片放入已加载项目的根目录或普通子目录后，自动登记并追加到画布，无需开关、扫描按钮或专门面板；支持 PNG、JPEG、WebP 和静态 SVG。
- 普通目录保留原图位置；项目根目录的 `inbox/` 保留来源文件并复制到 `assets/`。自动接纳不抢视口或选区。
- 按内容跨重启去重，删除或撤销后不会被自动加回；文件修好后自动重试，来源不明的受管图片通过现有项目数据报告确认。
- 加强 Agent 项目身份与生命周期管理，修复重试写入、关闭房间及异步目标切换问题，改善大画布局部更新性能。
- 升级 Electron 至 44.2.0 并完成剪贴板迁移，回补 Excalidraw 套索与取色修复，更新相关依赖。

系统要求：Apple Silicon Mac，macOS 13 或更高版本。本次更新不改变 Agent Bridge 协议或集成安装版本；外部图片接纳由 CoreStudio 自有模块实现。

## 1.1.45 发布说明

1.1.45 完成 Agent 项目身份与桌面标签页的彻底解耦，并同步发布 CLI、Skill、安装器和官网合同：

- 每个 Agent 对话在认领稳定 Agent Board 时，把可信 session 绑定到 Board 对应项目；后续项目级 CLI 请求不再读取桌面当前标签
- Agent 目标项目可以没有人类标签，也可以不在最近项目列表；Bridge 在主进程中按需打开并维持该项目的 Project Room
- 图片、提示词、Mermaid 图表和图片生成结果全部由 CLI / Local Bridge 直接写入，不再依赖桌面 renderer，也禁止以浏览器剪贴板、粘贴、拖放或模拟点击作为写入兜底
- `locate/select` 只发送给同一 Agent actor 的 Board 页面；页面未连接时明确返回能力不可用，绝不误操作人的当前标签
- 关闭人的项目标签只关闭人的视图，不再显示“Agent 正在使用”确认，也不会关闭 Agent session 或 Project Room；正常保存失败保护保持不变
- Home 新增“Agent 正在使用”区域，展示未打开或不在最近列表中的 Agent 项目、连接状态和任务；用户可自主点击“打开查看”
- Agent Board 闲置或 CoreStudio 重启导致房间 HTTP 凭证失效时，页面统一进入“画板连接已断开”恢复态并提示手动刷新，不再把 `AUTH_REQUIRED`、`TOKEN_EXPIRED` 或英文协议错误交给通用错误弹窗
- Agent 自身生成图片后，有实际提示词时必须把真正传给生成模型的最终提示词随 `write image --prompt` 一并写入图片记录；没有或生成工具未返回提示词时允许留空，不得猜测补写
- 资产列表改为展示项目内全部图片，并提供搜索、生成/导入筛选、画布中/参考图/未使用状态；名称优先使用用户命名或源文件名，尺寸固定显示为整数像素，ID、路径和 MIME 等技术字段收进可展开详情
- 资产详情支持单独重命名，元数据通过项目写回锁和原子写入更新；精确 ID 仍可用于搜索和复制，但不再占据列表主信息层级
- 资产列表保持虚拟滚动和按可见项读取缩略图，并为缩略图内存缓存增加 96 项 LRU 上限；日期格式器与排序时间复用，避免大项目重复构造昂贵格式化对象
- Agent integration 提升到 `2.1.1 / Bridge protocol 7 / Skill 20 / CLI wrapper 2`；兼容 Codex integration 提升到 `1.13.1 / Skill 19 / CLI wrapper 1`
- 同步更新 Codex、Cursor、Claude Code Skill、CLI 合同、安装/升级检测、仓库文档和官网中英文 Agent 集成指南

本次更新不改变 CoreStudio 项目文件格式，也不会在 Agent 连接时自动创建或切换人的标签页。

## 1.1.44 发布说明

1.1.44 修正多项目架构下 Agent Board 的目标项目判定，并发布对应的 Agent 集成更新：

- 每个 Agent 对话以自己已连接并认领的稳定 Agent Board 页面作为当前画布任务目标，桌面客户端停留在另一个项目标签时不再误报 `PROJECT_MISMATCH`
- 已连接页面优先通过 WebMCP `corestudio_get_board_status` 校验项目 ID、认领状态和项目房间，不再用桌面当前激活项目名称覆盖页面身份
- 固定选区引用改为按页面项目 ID 校验；项目名称只用于显示和辅助核对，不再充当跨项目身份主键
- 页面支持的读取、定位、选择、导入和编辑继续作用于原 Agent Board；CLI-only 操作在认证项目与页面项目不同的时候明确停止，避免误写到桌面当前项目
- 多宿主 Agent 集成提升到 `2.0.1 / Skill 18`，兼容 Codex 集成提升到 `1.12.1 / Skill 17`，让已安装旧 Skill 正常提示更新
- 本次更新不改变项目文件格式、Agent Bridge protocol、CLI wrapper 或图片生成服务配置

## 1.1.43 发布说明

1.1.43 增加版本更新提醒和 Agent Board WebMCP，并改善大项目图片性能与 WebP 缓存修复：

- 在“应用设置 → 关于”和左上角画布菜单增加版本更新入口，支持有节流的静默检查和未读红点
- 手动检查区分断网、超时、更新服务未部署、服务不可用、其他 HTTP 错误和清单格式异常，不再把服务端 404 误报为用户网络问题
- Agent Board 在支持 WebMCP 的浏览器 Agent 中注册当前项目的读取、定位和选择工具，继续经过现有 Local Bridge 和权限边界
- 图片资产侧栏改用可复用的缩略图状态与有界缓存，减少大项目中重复读取和重复解码
- WebP/SVG 原图在 Electron `nativeImage` 缓冲区解码失败时改用系统缩略图解码重建显示缓存，并把“原图不可读”与“缓存生成未完成”分开报告
- 更新发现仍只做提醒和下载引导，不包含应用内下载、自动安装、强制更新或项目文件格式变更

## 1.1.42 发布说明

1.1.42 改善触控板缩放手感，并扩展画布链接的复制方式：

- 恢复适合触控板连续手势的指数缩放曲线，限制单次输入幅度，避免底层依赖升级后缩放响应过度灵敏
- 在“应用设置 → 通用”增加五档触控板缩放速度，可选择慢、较慢、标准、较快或快，修改后立即同步到所有已打开画板
- 缩放速度作为本机应用设置持久化，不写入项目数据；默认“标准”保持本次恢复后的推荐手感
- 修复窗口失焦期间鼠标移动后立即缩放时仍沿用旧指针位置的问题，触控板和鼠标滚轮缩放现在始终以本次事件坐标为中心
- 左上角画布菜单区分“复制画布地址”和“复制画布链接指令”，既可只复制 URL，也可直接复制包含完整上下文的 Agent 操作指令
- 为缩放曲线、设置存储与同步、设置界面和链接指令补齐自动化测试，并完成真实 SOURCE DEV 画板验收

本次更新不改变 CoreStudio 项目格式、图片生成服务配置、Agent Bridge protocol、Agent 集成版本或 Excalidraw 底座版本。

## 1.1.41 发布说明

1.1.41 为大画布增加迷你地图，并收紧左下角缩放控件的空间与交互一致性：

- 点击当前缩放倍率可展开或收起迷你地图，收起时只显示倍率，减少左下角空间占用
- 展开后显示缩小、当前倍率和放大控件，倍率继续作为迷你地图开关，不再混入重置缩放语义
- 迷你地图展示场景内容与当前视口范围，可点击目标位置或拖动视口快速定位，不改变当前缩放倍率
- 根据画布侧栏、生成输入框和可见区域计算实际视口，避免迷你地图定位被悬浮界面遮挡
- 支持方向键平移和 `Escape` 收起，并为开关、地图画布和空状态补齐中英文无障碍说明
- 倍率按钮完整复用现有缩放控件的 hover、按下和焦点样式，迷你地图与整组缩放控件左边缘对齐
- 放大 macOS DMG 安装窗口并增加底部安全区，避免安装完成说明贴边或被 Finder 标题栏裁切

本次更新不改变 CoreStudio 项目格式、图片生成服务配置、Agent Bridge protocol、Agent 集成版本或 Excalidraw 底座版本。

## 1.1.40 发布说明

1.1.40 修复桌面编辑快捷键和生成输入框的图片引用剪贴板，并完善项目列表加载失败时的恢复入口：

- 原生输入框恢复 `Command/Ctrl+A`、撤销、重做、剪切、复制和粘贴，并在输入框失焦或移除后正确恢复画布快捷键语义
- 生成输入框支持复制、剪切和粘贴文字与图片引用的混合内容，图片引用会保留完整载荷并在粘贴后生成新的内部 ID
- 应用菜单、原生输入框、生成输入框和画布统一复用当前编辑上下文，不再由 Electron 菜单角色绕过编辑器剪贴板处理
- 为图片引用增加版本化剪贴板片段，同时保留标准 HTML 和纯文本回退，兼容系统剪贴板与外部文本粘贴
- 项目列表读取失败时显示完整原因、恢复步骤和“重新加载项目列表”操作，并区分加载中、无可切换项目与读取失败状态
- 优化窄窗口下的项目列表失败空态，补齐中英文文案和桌面端回归测试

本次更新不改变 CoreStudio 项目格式、图片生成服务配置、Agent Bridge protocol、Agent 集成版本或 Excalidraw / Lexical 底座源码。

## 1.1.39 发布说明

1.1.39 修复 Codex 内置画布的视口恢复与项目切换，并改善 macOS 安装引导：

- 刷新稳定 Agent Board 后恢复刷新前的画布位置与缩放比例，不再被初始化阶段的中心点状态覆盖
- 按页面会话与稳定画布双层保存视口，同时保留跨浏览器会话的持久回退
- 修复内置画布“切换项目…”菜单显示但点击无响应的问题
- 使用当前稳定画布的 Actor 恢复凭据申请短期、一次性项目选择会话，避免重新开放无鉴权项目列表
- 项目选择页明确区分当前项目、可切换项目和不可用项目，并在项目被其他 CoreStudio 实例占用时提前禁用
- 选择目标项目后进入对应稳定画布并继续走标准 Agent 认领流程，连接提示会显示目标项目名称并支持返回项目选择页
- 项目切换上下文不再依赖内置浏览器缺失的会话存储，刷新连接提示页后仍可保留目标项目和返回入口
- 项目候选页不再加载无关的模型供应商设置，消除错误提示
- DMG 增加 Retina 安装背景，明确提示把 CoreStudio 拖入 Applications 文件夹

本次更新不改变 CoreStudio 项目格式、图片生成服务配置、Agent Bridge protocol 或 Agent 集成版本。

## 1.1.38 发布说明

1.1.38 改善图片生成输入框的画布占用与模型目录信息表达：

- 在画布右下角帮助按钮左侧增加图片生成输入框开关，随时隐藏或展开输入框
- 收展过程中保留输入内容和运行状态，并通过朝向开关位置的动画明确界面去向
- 统一开关与帮助按钮的点击区域、图标视觉尺寸和状态提示，完整说明“隐藏图片生成输入框”或“展开图片生成输入框”
- 模型目录不再显示内部修订版本号，改为显示目录实际发布日期；缺少有效发布日期时明确显示“内置目录”
- 补充收展状态、动画、无障碍名称、模型目录日期和上游边界的自动化测试

本次更新不改变图片生成服务配置、模型协议、CoreStudio 项目格式或 Excalidraw 的 Frame / Group 交互语义。

## 1.1.37 发布说明

1.1.37 升级并收紧 Excalidraw 画布底座，重点改善复杂流程图的组织、导出和桌面宿主稳定性：

- 更新 Excalidraw 上游基线，继续保留 CoreStudio 的项目数据、1% 最小缩放、图片替换、剪贴板和 Inspector 集成合同
- 图片导出、SVG 导出和复制图片时隐藏 Frame 名称与边框，同时保留 Frame 裁剪范围
- 修复宿主菜单延迟挂载时左上角出现两个菜单按钮的问题，并补齐主菜单可访问名称
- 移除没有生产入口的旧 Sidebar、Toolbar 和滚轮缩放补丁，恢复更合理的上游默认实现
- 建立 53/53 的上游差异登记门禁，后续升级出现未归属补丁时会直接阻断
- 本地托管字体时不再追加 `esm.sh` 远程兜底，消除严格 CSP 下的大量字体警告并保持离线边界

本次升级不改变现有 CoreStudio 项目格式，也不调整 Excalidraw 上游的 Frame、Group 或多边形交互语义。

## 1.1.36 发布说明

1.1.36 紧急修复桌面端全选快捷键在不同编辑上下文中失效的问题：

- 补齐 macOS `Command+A` 与其他平台 `Ctrl+A` 的桌面快捷键路由
- 画布文字编辑时，全选会选中当前文字内容，继续输入可直接完整替换
- 退出文字编辑后，同一快捷键继续保持画布语义，选择画布中的全部元素
- 生成输入框、普通输入控件与应用菜单统一复用当前焦点对应的全选行为
- 保留撤销、重做、剪切、复制、粘贴、光标移动和删除等已有快捷键的原生处理边界

本次修复不改变 Agent 集成、Local Bridge、Skill、CLI 协议或安装结构。

## 1.1.35 发布说明

1.1.35 重新适配火山方舟 Seedream 图片生成，并优化图片服务配置流程：

- 将原有混杂的即梦直连与多种火山凭证方案收敛为火山方舟 API Key，避免把不同控制台生成的凭证误当成可互换密钥
- 按火山方舟图片生成接口适配 Seedream 5.0 Pro，更新模型目录、请求参数和响应处理
- 配置页明确提示只填写方舟控制台创建的 API Key，不支持 Access Key、IAM API Key 或旧版即梦直连接口
- 细分鉴权失败、模型不可用和请求参数错误，保留服务端请求 ID 与原始错误，便于定位真实原因
- 重整图片集成页面的信息层级，以已添加的图片生成服务为核心，简化添加、编辑和保存流程
- 补充 Seedream Provider、设置迁移、错误归因与配置界面的自动化测试，并补齐接入说明和项目 Wiki

升级后请在“应用设置 → 图片集成”中添加或编辑“火山方舟 / Seedream”，重新保存方舟 API Key，并确认所选模型已在对应方舟账号下开通。

## 1.1.34 发布说明

1.1.34 扩展本地 Agent 协作能力，并修复跨项目复制图片时的原图保真问题：

- 将原有 Codex 专用集成扩展为 Codex、Cursor 和 Claude Code 本地 Agent 集成
- 新增运行时 Agent Session、宿主隔离身份和稳定画布认领，让多个本地 Agent 能在受控边界内读取、写入和协作
- 支持按宿主独立安装、更新和移除集成，并分别控制是否允许 Agent 使用 CoreStudio 的图片生成服务
- 保留 Codex 兼容路径，同时为各宿主提供独立 Skill、CLI 回退与打包内安装资源
- 修复跨项目复制图片时目标项目只保存缩略图的问题，内部粘贴现在会恢复源项目原图
- 保持外部软件快捷键粘贴为轻量预览，“复制为 PNG”继续输出高清结果
- 发布 CoreStudio 官方网站，并将仓库首页调整为英文优先、提供完整中文版本

本次客户端升级将统一 Agent 集成版本提升至 `2.0.0`、Agent Bridge protocol 提升至 `6`、Skill contract version 提升至 `17`、CLI wrapper version 提升至 `2`。安装 1.1.34 后，请在“应用设置 → Agent 集成”中为需要使用的宿主完成安装或更新。

## 1.1.33 发布说明

1.1.33 完善画布恢复、Agent 原生图表写入与图片生成授权边界：

- 修复 Codex 内置浏览器直接刷新画布后视口回到原点的问题，保留刷新前的位置与缩放比例
- 去掉左侧栏对汉堡菜单的额外避让，统一左右侧栏入口布局、按钮尺寸和图标视觉大小
- 在图片集成设置中新增画布生成输入框显示开关；关闭后只隐藏输入框，不清除服务、模型或密钥配置
- 在 Codex 集成中新增 Agent 使用 CoreStudio 图片生成能力的独立授权，默认关闭；开启后才允许消耗用户自己的图片服务额度
- Agent 调用 CoreStudio 生图时只能使用用户当前选定的服务与模型，不能读取凭据、切换模型或修改图片集成配置
- 新增 `corestudio generate image` 与受控 Local Bridge 生图路由，复用占位、原位替换、项目图片记录和严格持久化链路
- 新增 `corestudio write diagram --format mermaid`，将 Mermaid 写成可编辑的原生画布元素，并支持自动、选区和当前视口三种落点
- 同步中英文设置文案、CLI 合同、CoreStudio Skill、安装器与规格文档

本次客户端升级同时将 Codex 集成提升至 `1.12.0`、Agent Bridge protocol 提升至 `5`、Skill contract version 提升至 `16`。安装 1.1.33 后，请在“应用设置 → Codex 集成”中完成更新。

## 1.1.32 发布说明

1.1.32 完善 CoreStudio Agent Board 与 Codex 内置浏览器之间的连接和实时同步：

- 画布地址尚未连接到 Codex 对话时，明确说明当前状态、下一步操作和连接后的结果，并提供一键复制的结构化连接指令
- Codex 完成身份认领后，原页面会自动进入可编辑画布，无需刷新或重新打开
- 修复 CLI 写入图片后 Agent Board 不自动刷新、图片资源无法显示的问题
- 刷新图片资源时保留当前画布视口，避免回到中心点后找不到刚加入的内容
- 修复打包预览版无法生成有效画布地址的问题，并完善集成版本不匹配时的提示样式
- 统一连接提示的中英文文案、字号层级和“Codex 对话”术语

本次客户端升级同时将 Codex 集成提升至 `1.10.0`、Skill contract version 提升至 `14`。安装 1.1.32 后，请在“应用设置 → Codex 集成”中完成更新。

## 1.1.31 发布说明

1.1.31 集中完善图片详情侧栏、项目导航和模型配置体验：

- 统一图片详情侧栏的字号、字重、区块间距和滚动层级，优化提示词、编辑链、生成参数与复制操作的排版
- 统一左右侧栏的内容边距和出现动画，并修复新侧栏未覆盖画布帮助按钮的问题
- 优化模型目录来源、更新状态和能力选项说明，统一下拉控件与设置弹窗的交互和视觉规范
- 支持顶部项目标签拖拽排序，并在项目文件夹丢失或路径变化时提供安全的失效处理
- 修复图片裁切期间右侧栏裁切入口消失的问题，保留入口并显示对应的进行中状态
- 完善项目视图、房间持久化和桌面运行身份的防御性校验，继续保持对 Excalidraw 底座的低侵入边界

本次客户端升级不要求重新安装 Codex 集成；Codex 集成版本继续保持 `1.9.0`。

## 1.1.30 发布说明

1.1.30 集中完善生成输入、桌面验收边界和界面设计一致性：

- 重构生成输入编辑器的引用图与占位状态，完善粘贴、撤销、重做、退格删除和异步结果回写边界
- 修复图片信息、最近项目、删除确认弹窗、画板恢复提示和模型下拉控件的字号、间距、文案及图标不一致
- 统一右侧栏的字体层级、内容边距和区块节奏，并让左右侧栏使用同一组镜像出现动画与减少动态效果降级
- 完善源码开发版、打包预览版和正式版的运行身份校验；正式版不再显示常驻运行身份徽标
- 保留全量桌面测试的一次性、资源有界、互斥和完整进程树清理约束

本次客户端升级不要求重新安装 Codex 集成；Codex 集成版本继续保持 `1.9.0`。

## 1.1.29 发布说明

1.1.29 修复 1.1.28 正式安装包无法启动的严重回归：

- 正式包不再通过内部 package name 判断是否属于源码环境，改用 Electron 的 `app.isPackaged` 识别打包状态
- 保留源码必须通过固定 `CoreStudio Dev` 启动器运行的 fail-closed 边界
- 打包冒烟测试会先以无 `CORESTUDIO_RUNTIME_MODE` 覆盖的正式身份启动应用，再验证隔离的 QA 身份，防止开发或 QA 环境变量掩盖正式包启动故障

本次客户端升级不要求重新安装 Codex 集成；Codex 集成版本继续保持 `1.9.0`。

## 1.1.28 发布说明

1.1.28 修复 1.1.27 中影响生成输入的明显回归，并收紧开发验收边界：

- 修复输入任意内容后光标被重置到开头的问题，保持普通输入、中文输入法提交和控制器状态回显后的光标位置
- 修复删除最后一个图片引用后光标跳到开头的问题，剩余文字或引用仍存在时光标保持在正确位置
- 保留浏览器原生编辑历史，使粘贴大段文字、删除图片引用和撤销恢复引用能够连续工作
- 修复设置页模型下拉框使用系统原生箭头导致的歪斜，统一浅色和深色模式下的尺寸与垂直居中
- 优化未配置图片服务提示的上下间距，继续复用现有设计系统 token
- 为 Electron UI 验收增加仓库级规范和主进程 fail-closed 校验，人工验收固定使用 `CoreStudio Dev`

本次客户端升级不要求重新安装 Codex 集成；Codex 集成版本继续保持 `1.9.0`。

## 1.1.27 发布说明

1.1.27 完善首次使用体验、生成输入细节和本地多进程数据安全：

- Home 在没有项目时显示非阻断式三步新手引导，明确提示先配置图片服务 API Key；创建或打开项目后自动恢复最近项目视图
- Home、侧栏、设置弹窗和生成输入控件继续复用 Excalidraw 主题 token，完善深色模式、等高排版和对齐细节
- 收窄生成输入框默认宽度，统一单行高度、图片引用浮层与原生画布控件的垂直节奏
- 修复插入图片后输入框高度跳变、删除最后一个图片引用后光标回到开头等编辑问题
- 正式版与开发版使用独立的应用身份、用户目录、Bridge 端口和 session 文件，开发包不再抢占正式运行环境
- 同一项目同一时间只允许一个 Electron 进程持有并写入；多个浏览器 Agent Board 仍可加入该进程维护的项目房间
- 第二个 Electron 打开同一项目时给出明确冲突提示；异常退出遗留的项目租约可安全回收
- 修复窗口关闭期间重复销毁 WebContents 导致的 `Object has been destroyed` 主进程崩溃
- 桌面全量测试改为一次性、资源有界、互斥且可清理残留进程的统一执行入口

本次客户端升级不要求重新安装 Codex 集成；Codex 集成版本继续保持 `1.9.0`。

## 1.1.26 发布说明

1.1.26 进一步压缩 Agent Board 选区状态条，并把复制引用升级为稳定快照：

- 图片预览上限从 4 张降为 2 张，操作按钮改为带提示的图标
- 复制成功后图标短暂变为完成状态，反馈不再撑高状态条
- 复制内容包含固定协议标记、项目名、元素 ID、图片 ID 和分类摘要
- Codex 优先使用固定快照解析原图和元素，不再被后续实时选区变化干扰
- Codex 集成升级到 1.5.0、Skill 契约升级到 7；安装后需要在设置中更新集成环境
- 修复提示词输入框粘贴大段内容后无法撤销的问题，并恢复输入框的正常尺寸约束
- 生成占位改为一次可删除的整体；删除占位会取消任务或丢弃迟到结果，不再残留提示元素或重新写回图片
- 输入框、侧栏、设置弹窗和 Home 页统一复用基座主题 token，完整支持深色模式

## 1.1.25 发布说明

1.1.25 完成 Agent Board 画布选区上下文的首版闭环：

- 画布底部显示实时选区状态、有限图片预览以及文字和图形类型
- 支持复制人可读的 CoreStudio 选区引用，并在剪贴板失败时保留选区
- 支持仅清除临时画布选择，不删除元素、不触发 Agent Board 项目自动保存
- Codex Skill 在画布任务中优先读取选区，并固定任务开始时的元素和图片引用
- Codex 集成升级到 1.4.0、Skill 契约升级到 6；安装后需要在设置中更新集成环境

## 1.1.24 发布说明

1.1.24 收紧图片来源与生成记录的数据边界，并修复详情、历史记录与画布之间的定位问题：

- CoreStudio、Codex 生成与导入图片使用明确且不可伪装的来源组合
- 旧项目按单条记录容错读取，异常数据进入健康诊断，不再击穿整个项目
- 保留目录外图片服务的 provider 信息，并在详情与生成记录中统一安全展示
- 项目健康检查和实际画布定位共用引用链候选规则
- 详情中的“在生成记录中显示”可重复触发，后台记录更新不再抢走滚动位置
- 项目修复只执行确定性的来源变换，不删除图片资产

本次客户端升级不改变 CLI、Skill、Local Bridge 协议或安装结构。Codex 集成版本继续保持 `1.2.0`，已安装该版本集成的用户无需重新安装。

## 1.1.23 发布说明

1.1.23 明确分离 CoreStudio 本地生成与 Codex 外部 Agent 能力，并轻量联动现有的图片信息：

- CoreStudio 本地继续保留单次生成模式和内置模型配置
- Codex、CLI、Local Bridge 和 Agent Board 不再暴露或调用 CoreStudio 内置生成模型
- Codex 生成的图片和搜索导入的图片使用不同来源类型写回项目
- 画布选中图片时，左侧生成记录会高亮对应项；右侧详情可直接打开生成记录
- 移除退役的外部生成路由、命令、权限、上下文和无用测试

本次内置的 Codex 集成版本从 `1.1.0` 升级为 `1.2.0`，Bridge 协议升级为 2，Skill 契约升级为 4。安装 CoreStudio 1.1.23 后需在设置中执行一次 Codex 集成更新。

本次发布通过了这些检查：

- 195 个测试文件、1542 项测试全部通过
- TypeScript typecheck、source/package-input/release secret scan 和 production build 全部通过
- 包内 Codex 安装器、CLI 版本契约与独立用户数据目录的 renderer smoke 通过
- Developer ID signature：`Developer ID Application: junyan liu (CUP682RD2S)`
- Apple notarization：submission `2ad22069-4243-4af8-afd9-6819e16c0448`，状态 `Accepted`
- App 与 DMG 的 stapler validate、Gatekeeper 和 codesign 校验通过
- GitHub Release 为公开非预发布，四个远程资产校验值与本地一致

校验值：

```text
CoreStudio-1.1.23-arm64.dmg
sha256: 644a79cf07e3e1c5062032cf6416b4b89a22e737a99befaae30c774f98495576

CoreStudio-1.1.23-arm64-mac.zip
sha256: 0d504a22126261499795611715cd37d8f4a18896e2aa8f97977058b23e3fa9eb

CoreStudio-1.1.23-arm64.dmg.blockmap
sha256: 9a266de465d18df9df0fa824f4d082de81b1d15109d6a75fe4340600f2cf8b53

CoreStudio-1.1.23-arm64-mac.zip.blockmap
sha256: a551bda1dbeff530a75563c8e85a49f675b4b345d00a951cd6cf99480d30dd09
```

## 1.1.22 发布说明

1.1.22 移除 CoreStudio 内置的 ACP / Agent runtime，收敛产品交互和数据流：

- 删除内置 Agent 会话、任务、日志、设置、IPC 和调试入口
- 本地生成器只保留单次生成模式，并继续支持并发提交和任务级取消
- 保留 Codex 集成、CoreStudio CLI、Local Bridge 和 Agent Board 外部协作链路
- 删除退役协议的兼容代码、历史恢复逻辑、无用测试和依赖
- 项目图片资产与画布引用保持不变；旧 Agent 运行历史不再保留

本次客户端升级不会要求重新安装 Codex 集成；Codex 集成版本继续保持独立的 `1.1.0`。

本次发布通过了这些检查：

- 195 个测试文件、1545 项测试全部通过
- TypeScript typecheck、source/package-input/release secret scan 和 production build 全部通过
- 包内 Codex 安装器、CLI 版本契约与隔离 renderer smoke 通过
- Developer ID signature：`Developer ID Application: junyan liu (CUP682RD2S)`
- Apple notarization：submission `40323cce-7b21-458f-a8ba-53be74147bfc`，状态 `Accepted`
- App 与 DMG 的 stapler validate、Gatekeeper 和 codesign 校验通过

校验值：

```text
CoreStudio-1.1.22-arm64.dmg
sha256: 682ea8c639f3d9e1e09b397b992c156ecf7fa88d578266bb067fc0ca9e3a33f0

CoreStudio-1.1.22-arm64-mac.zip
sha256: 131331eab09c62a58d436af6e9e76029268666047002e225ad64bbfb3c90a8d8

CoreStudio-1.1.22-arm64.dmg.blockmap
sha256: 48d742d7a5843d11d0762f7052e12bb74056a0fa0f47a39e34d561898a664795

CoreStudio-1.1.22-arm64-mac.zip.blockmap
sha256: 37c6ea189eabc159649f36d4601f39a7bcbf81869d750d1d543a16af55e9b5c6
```

## 1.1.21 发布说明

1.1.21 修复生成输入状态和任务并发行为：

- 画布预选内容不再自动视为已输入提示词，需要先点击输入框确认引用
- 只有引用、没有额外指令时不允许提交，避免误触发生成
- 单次生成提交后立即清空输入内容，并允许继续提交多个并发任务
- 移除输入区全局“停止全部”操作，保留任务级取消能力

本次客户端升级不会要求重新安装 Codex 集成；Codex 集成版本继续保持独立的 `1.1.0`。

本次发布通过了这些检查：

- 264 个测试文件通过，2012 项测试通过、1 项跳过
- TypeScript typecheck、source/package-input/release secret scan 和 production build 全部通过
- 包内 Codex 安装器与 CLI 版本契约 smoke 通过
- 使用隔离用户数据目录的安装态 renderer smoke 通过，未干扰正在运行的 CoreStudio
- Developer ID signature：`Developer ID Application: junyan liu (CUP682RD2S)`
- Apple notarization：submission `3f267988-3548-4ebe-94fc-74585258b35c`，状态 `Accepted`
- App 与 DMG 的 stapler validate、Gatekeeper 和 codesign 校验通过

校验值：

```text
CoreStudio-1.1.21-arm64.dmg
sha256: 6633ef5fc4fb5373517c707e7d5431e4477e7e9f0774b077f8378ad23cb93dec

CoreStudio-1.1.21-arm64-mac.zip
sha256: 98a68ccf20450c6f267db2fc3d653e81c57460fcd0ceeb7e09274a2ef714246b

CoreStudio-1.1.21-arm64.dmg.blockmap
sha256: fdfb1886fb581104d10ae67f87b2e628c6c45db87e3a0e14959ed9d5007a939c

CoreStudio-1.1.21-arm64-mac.zip.blockmap
sha256: f0bd062592cb704982dad94e49670c2cd9d1a0461d3635aa1d2d645aa0a147ca
```

## 1.1.20 发布说明

1.1.20 集中修复 Codex 集成安装、Agent Board 持久化边界和项目并发恢复：

- Codex 集成版本提升至 `1.1.0`，Skill contract version 提升至 `3`
- CoreStudio 设置页可以直接执行当前应用包内的固定安装器，并在完成后自动重新检测
- 安装器改用 `corestudio --version --json` 做离线自检，不再依赖当前项目、Local Bridge 或 Codex 网络沙箱
- “打开当前 CoreStudio 项目”改用轻量 `read status`，避免读取完整项目记录
- 当前 Codex 对话缺少浏览器控制能力时，明确降级为一键链接，不再误报 CoreStudio 或 Bridge 故障
- Agent Board 只同步选择、视口和运行态画布，不再自动保存项目场景，也不再暴露 `writeProjectScene`
- 桌面端遇到旧项目快照时会停止重复排队和自动保存，改为显示“加载最新版本”恢复操作
- 旧快照冲突不再直接显示 Electron IPC 原始错误文案

本次客户端升级不会要求重新安装已经兼容的 Codex 集成；Codex 集成版本继续保持独立的 `1.1.0`。

本次发布通过了这些检查：

- 263 个测试文件、2010 项测试全部通过
- TypeScript typecheck、source/package-input/release secret scan 和 production build 全部通过
- 包内 Codex 安装器与 CLI 版本契约 smoke 通过
- 使用隔离 `--user-data-dir` 的安装态 renderer smoke 通过，未干扰正在运行的 CoreStudio
- Developer ID signature：`Developer ID Application: junyan liu (CUP682RD2S)`
- Apple notarization：submission `2f8343ca-5c1d-4114-962a-7ffde563948b`，状态 `Accepted`
- App 与 DMG 的 stapler validate、Gatekeeper 和 codesign 校验通过

校验值：

```text
CoreStudio-1.1.20-arm64.dmg
sha256: fbca184addfe32809ff5e5129acee01e11b1a675fa298d253fbccba12c64c3a4

CoreStudio-1.1.20-arm64-mac.zip
sha256: dfdc7bd40e15ef04b8536bce518eb0685b261c7929818c4e6cc0fc9970d9e8bd

CoreStudio-1.1.20-arm64.dmg.blockmap
sha256: 834604604d3ebcb5e83a1c8c5e84dd29566bb9b7a98c49675c8c63a15e64d01b

CoreStudio-1.1.20-arm64-mac.zip.blockmap
sha256: d13c620aad701b3a75c9dd6ec1b20da51ccb3b19fc37ec1aa5f90078d208d9e6
```

## 1.1.19 发布说明

1.1.19 升级 Excalidraw 上游基线，并收口 CoreStudio 的长期兼容边界：

- 在保留 CoreStudio 项目、图片生成、Agent、检查器和桌面工作流的基础上升级 Excalidraw 基线
- 增加“应用设置 → 关于”，展示 CoreStudio 版本、代码仓库和主要开源依赖版本
- 修复打开项目时 CoreStudio 加载动画底部短暂闪现 Excalidraw 英文加载提示的问题
- 将 Codex 集成版本从客户端版本中解耦，当前独立集成版本为 `1.0.1`
- Codex 集成兼容性改为检查 Local Bridge 协议、Skill 和 CLI 包装器版本，普通客户端升级不再要求重装
- 修复 Codex 网络沙箱阻断 localhost 时被误报为 CoreStudio 或 Bridge 未启动的问题
- 安装版通过 Local Bridge 托管 Agent Board，并由 CLI 安全补入当前项目 token，使“打开当前 CoreStudio 项目”可以真正打开画布
- CLI 增加 `--version` / `-v` 和 `--help` / `-h`，版本输出同时支持 `--json` 与 `--jsonl`
- 旧格式和 `1.0.0` 集成需要执行一次更新以获得新版 Skill；后续普通客户端升级仍不要求重装

本次发布通过了这些检查：

- 262 个测试文件、2001 项测试全部通过
- TypeScript typecheck、source/package-input/release secret scan 和 production build 全部通过
- Developer ID signature：`Developer ID Application: junyan liu (CUP682RD2S)`
- Apple notarization：submission `5dee160a-bc84-45ac-8d1f-6d797335c500`，状态 `Accepted`
- App 与 DMG 的 stapler validate、Gatekeeper、codesign 和 DMG 完整性校验通过

校验值：

```text
CoreStudio-1.1.19-arm64.dmg
sha256: c992390f0a98df30e813a04688c069ca26785b6942179129bab36f8436e8d67a

CoreStudio-1.1.19-arm64-mac.zip
sha256: 4c0ee980350dd660a2434cddd6e8677b38a7b4b4e445ee04483e19f297687c3e

CoreStudio-1.1.19-arm64.dmg.blockmap
sha256: 3e6b2f413567e92a2108ef398926546ff28ba8e9eb8a96b896ade47db1888ba6

CoreStudio-1.1.19-arm64-mac.zip.blockmap
sha256: 5fee8df9fc3b4660d88ac06c3afd44b2913c463d0481991e7b7ff04ce13fa8d7
```

## 1.1.18 发布说明

1.1.18 增加 CoreStudio 桌面界面的多语言支持：

- 增加统一的桌面端多语言底座，并支持跟随系统、简体中文和英文
- 补齐应用设置、项目数据、生成记录、Agent Board、画布状态和界面错误提示的中英文文案
- Agent 对话内容、项目名称、文件路径、模型与 API 原始错误继续保持原文，不参与 UI 翻译
- 环境检测改为返回结构化状态，由 UI 按当前语言展示 CLI、Skill、版本与会话发现结果
- 统一语言选择器与设置页其他控件的视觉样式

本次发布通过了这些检查：

- 258 个测试文件、1985 项测试全部通过
- TypeScript typecheck、source/package-input/release secret scan 和 production build 全部通过
- Developer ID signature：`Developer ID Application: junyan liu (CUP682RD2S)`
- Apple notarization：submission `08ca6d58-47c5-4a1b-af7b-0cda0b05a159`，状态 `Accepted`
- App 与 DMG 的 stapler validate、Gatekeeper 和 codesign 校验通过
- DMG `hdiutil verify` 与独立用户目录下的 packaged smoke 通过

校验值：

```text
CoreStudio-1.1.18-arm64.dmg
sha256: 2303d768e1719b75ebe2c4686323bd09a9181c86404d14314640fa5d2de7dab1

CoreStudio-1.1.18-arm64-mac.zip
sha256: dddb74fbe601c2670eedb458736cbcf3a8d71e0749af18e701dd50bbc6466ce2

CoreStudio-1.1.18-arm64.dmg.blockmap
sha256: 17e28fb3531b6abc69975370a09ac691bb623e8041b37b8cb702878d7c788370

CoreStudio-1.1.18-arm64-mac.zip.blockmap
sha256: b77b12a6ba7c21dd1318d7e29cc64197295a36db283f5c03a90abcaa8f33d522
```

## 1.1.17 已验证信息

1.1.17 聚焦 CoreStudio 的易用性和设置体验：

- Codex 集成改为自然语言安装引导、环境检测和明确的使用入口
- 图像服务统一由设置页配置，画布输入区只读取已经配置好的服务
- 支持 OpenAI 兼容图像服务，并彻底移除已退役的常用提示词功能
- 统一设置弹窗的排版、按钮尺寸、导航层级和 Excalidraw 视觉语言

本次发布通过了这些检查：

- `main` 远端 CI：245 个测试文件、1906 项测试全部通过
- workspace scope、依赖安全、TypeScript typecheck、source/package-input/release secret scan、production build 和 bundle budget 全部通过
- Developer ID signature：`Developer ID Application: junyan liu (CUP682RD2S)`
- Apple notarization：submission `93819ad9-8d06-40f1-b45f-294ec248603a`，状态 `Accepted`
- App、DMG 和 ZIP 内 App 的 stapler validate、Gatekeeper 与 codesign 校验通过
- DMG `hdiutil verify` 与 packaged smoke 通过

校验值：

```text
CoreStudio-1.1.17-arm64.dmg
sha256: 399fb4a60f7a9993bca952475e51a09b2b463cc71bbc1c68da876259361e8e99

CoreStudio-1.1.17-arm64-mac.zip
sha256: e2d2f86317df58ac9ac5767efedf65723e0fdab05bd2f80d1e284705e6be70aa

CoreStudio-1.1.17-arm64.dmg.blockmap
sha256: 90a136b935c7774969cc8d5ee46cd81538d75df721f0429d0bd8bd68639ed554

CoreStudio-1.1.17-arm64-mac.zip.blockmap
sha256: 690b7160981f3b347404e077e6630b5c456e5ca277be358d9dc860231bf4588d
```

## 1.1.16 已验证信息

1.1.16 完成仓库健康治理收口，产品的三种发现模式保持不变。本次发布通过了这些检查：

- 活动 workspace 只包含 CoreStudio Desktop 与 `packages/*`
- Vite `7.3.6`、`@vitejs/plugin-react` `5.2.0`、esbuild `0.28.1`
- 251 个测试文件、1932 项测试全部通过
- workspace scope、依赖安全、TypeScript typecheck、source/package-input/release secret scan、production build 和 bundle budget 全部通过
- PR `#8`、发布 PR `#9` 及两次合并后 `main` CI 全部通过
- `main` ruleset `18834688` 已启用，要求 PR 和 `desktop` 检查
- Developer ID signature：`Developer ID Application: junyan liu (CUP682RD2S)`
- Apple notarization：submission `f67d9ef7-d523-4365-a53a-9ef7d6f5282e`
- App 与 DMG stapler validate、Gatekeeper 校验通过
- packaged smoke 通过

校验值：

```text
CoreStudio-1.1.16-arm64.dmg
sha256: 9d51e5769b5d29bbb543a9fd41263c6036693f65b1af618f5d5afc94e43985fd

CoreStudio-1.1.16-arm64-mac.zip
sha256: 59bc264f0e4a6ec95110001ffe3ed26dd0dd8e449ad4b8f5ac3804dab9acb8fe

CoreStudio-1.1.16-arm64.dmg.blockmap
sha256: 3e923ec05931120139bc00eda11ad711e45b0c53ba1508b861306d6a3afc035c

CoreStudio-1.1.16-arm64-mac.zip.blockmap
sha256: 74e44b58875e167947f3978a97ad3f21f6fdf804875af33302b91f75006257ef
```

## 1.1.9 已验证信息

1.1.9 发布时通过了这些检查：

- 大项目图片性能：缩略图优先加载，按视口逐步升级预览图/原图
- 项目维护：支持从文件菜单修复当前项目缩略图缓存
- 画布体验：底部输入框和维护状态提示收回 Excalidraw 原生岛状控件风格
- Desktop tests：265 passed
- TypeScript typecheck：passed
- `git diff --check`：passed
- Source/package-input/release secret scan：passed
- Developer ID signature：`Developer ID Application: junyan liu (CUP682RD2S)`
- Apple notarization：submission `889b5871-a0eb-4ccb-aebb-b035a8da2eb5`
- Gatekeeper：DMG accepted as `Notarized Developer ID`
- ZIP app：stapler validate passed, Gatekeeper accepted as `Notarized Developer ID`, codesign verify passed

校验值：

```text
CoreStudio-1.1.9-arm64.dmg
sha256: 31dddb6d1fa6b9b5f778225e05c64fb0fd6cb74e828755781e960cfd8bf98fa7

CoreStudio-1.1.9-arm64-mac.zip
sha256: c7caf39f7e3003e7c36d438dd2b78ca767faa8c73152dc5d090ea7e8e80da000

CoreStudio-1.1.9-arm64.dmg.blockmap
sha256: db4be761493c219d12007c5f719cf7528c3a0981ef403d3fe202baf2fa4d71e0

CoreStudio-1.1.9-arm64-mac.zip.blockmap
sha256: 7c91e663a5d2775091ac964d6f60742e9a4087bd4690329e66374c976b95917f
```

## 1.1.8 已验证信息

1.1.8 发布时通过了这些检查：

- DMG 安装窗口：显式固定为 `640x420`，`CoreStudio.app` 和 `Applications` 图标居中横向排列
- Desktop tests：246 passed
- TypeScript typecheck：passed
- `git diff --check`：passed
- Source/package-input/release secret scan：passed
- Developer ID signature：`Developer ID Application: junyan liu (CUP682RD2S)`
- Apple notarization：submission `442032c9-dab5-4572-9a51-192c9dc45f79`
- Gatekeeper：DMG accepted as `Notarized Developer ID`
- ZIP app：stapler validate passed, Gatekeeper accepted as `Notarized Developer ID`, codesign verify passed

校验值：

```text
CoreStudio-1.1.8-arm64.dmg
sha256: 11b0d08aaf4be176fb74b9c5e1deeebaca409519ff0414201ca0227a2ab1ee3f

CoreStudio-1.1.8-arm64-mac.zip
sha256: dac2d7d128f301704903a72d9d941853737d2b04687b150d05e31e23d127986a

CoreStudio-1.1.8-arm64.dmg.blockmap
sha256: 6bdfd60e67adb9efc0ac475a15181673e2e3b1fd824bef0b087709fdfd0b1368

CoreStudio-1.1.8-arm64-mac.zip.blockmap
sha256: 33c023c7d6bbbb1657281c92428e6324f53d3b92ba37e723cc99f6dc36e6ba85
```

## 1.1.7 已验证信息

1.1.7 发布时通过了这些检查：

- Desktop tests：246 passed
- TypeScript typecheck：passed
- `git diff --check`：passed
- Source/package-input/release secret scan：passed
- Developer ID signature：`Developer ID Application: junyan liu (CUP682RD2S)`
- Apple notarization：submission `ad3bb935-7b9d-4e09-814a-906ca508d3a7`
- Gatekeeper：DMG accepted as `Notarized Developer ID`
- ZIP app：stapler validate passed, Gatekeeper accepted as `Notarized Developer ID`, codesign verify passed

校验值：

```text
CoreStudio-1.1.7-arm64.dmg
sha256: 09fc87c7a6d6845dcb135e50db84c1d3f166ec2c710abcb6e2a34c3b034281d4

CoreStudio-1.1.7-arm64-mac.zip
sha256: 3880624a0835e63b0612a1c07818dffa7fbc66d2bbb9b9cb8475ce8d7f472e9d

CoreStudio-1.1.7-arm64.dmg.blockmap
sha256: 763557c9197b871558a80af68acaf096e8df4f4812c08e7f349474572b6cb85a

CoreStudio-1.1.7-arm64-mac.zip.blockmap
sha256: 30001396a99ef1f984b155956042a60d8c5bfdb20ae2d5cc394394abe4f089d7
```

## 1.1.6 已验证信息

1.1.6 发布时通过了这些检查：

- Desktop tests：226 passed
- TypeScript typecheck：passed
- `git diff --check`：passed
- Source/package-input/release secret scan：passed
- Developer ID signature：`Developer ID Application: junyan liu (CUP682RD2S)`
- Apple notarization：submission `695877a1-acde-4e63-98b8-8cb7aa1fe923`
- Gatekeeper：DMG accepted as `Notarized Developer ID`
- ZIP app：stapler validate passed, Gatekeeper accepted as `Notarized Developer ID`

校验值：

```text
CoreStudio-1.1.6-arm64.dmg
sha256: fe391b2174f05ff764b1bdddd426fbd2db294e2f6640e4b2e204c86ba989dbda

CoreStudio-1.1.6-arm64-mac.zip
sha256: f10360ba51567f596ad3ad82e921584bdf2f2b60df087b988af765bf36c810d3

CoreStudio-1.1.6-arm64.dmg.blockmap
sha256: 000d727ba68c8bfee13b45d8aa694ebe268924f354967b8af77e22469a039b10

CoreStudio-1.1.6-arm64-mac.zip.blockmap
sha256: ac8f3b2267a753be720c65904d6740cf38fc77de7bb852860b88f6342001b06a
```

## 1.1.0 已验证信息

1.1.0 发布时通过了这些检查：

- Desktop tests：199 passed
- TypeScript typecheck：passed
- Source/package-input/release secret scan：passed
- Developer ID signature：`Developer ID Application: junyan liu (CUP682RD2S)`
- Apple notarization：submission `c4371ffa-5f0e-4d9e-926f-93ac4726e6ce`
- Gatekeeper：DMG accepted as `Notarized Developer ID`
- ZIP app：stapler validate passed, Gatekeeper accepted as `Notarized Developer ID`

校验值：

```text
CoreStudio-1.1.0-arm64.dmg
sha256: e5d3a181946eb3e99491a4de6a882691e44fbc24d7ee5eb08ea5c9021ceec208

CoreStudio-1.1.0-arm64-mac.zip
sha256: aa0ea56d5913537148ad27b7953d6c690d89f8329a527c1494cb343e19223b67
```

## 1.0.0 已验证信息

1.0.0 发布时通过了这些检查：

- Desktop tests：182 passed
- TypeScript typecheck：passed
- Source/package-input/release secret scan：passed
- Developer ID signature：`Developer ID Application: junyan liu (CUP682RD2S)`
- Apple notarization：submission `b6aab739-a138-4295-90a4-55ee172e8587`
- Gatekeeper：DMG accepted as `Notarized Developer ID`
- ZIP app：stapler validate passed, Gatekeeper accepted as `Notarized Developer ID`

校验值：

```text
CoreStudio-1.0.0-arm64.dmg
sha256: 69e842fbf83ee4e3377d439039b3d9e8222439740a4a6cbd69a4a0e987baab9a

CoreStudio-1.0.0-arm64-mac.zip
sha256: c9f4565fee75fb87de2c5672ff6efb7c5fa22585b4ffaf59ac2f145f3e4fc673
```

## 1.1.61 发布说明

- 更新 Excalidraw 画布内核，采用上游小地图，补齐侧栏与生成框避让。
- 新增便签、文字包裹与拆包、重叠元素轮选、箭头标签拖动和文字拖拽复制等画布能力，改进图片裁剪操作。
- Mermaid 支持将甘特图、象限图和时间线等转换为可编辑图元，并更新中文说明。
- 常用字体、颜色收藏和输入设备偏好保存到本机桌面设置，刷新或完整退出后均可恢复；菜单增加鼠标与触控板切换。
- 图片模型目录更新至 revision 6，共 73 个预置；更新各服务商模型和能力配置，保留旧客户端目录与兼容边界。
- 包含 Local Bridge 重复响应异常修复，提升 Agent 请求处理稳定性。

系统要求：Apple Silicon Mac，macOS 13 或更高版本。模型服务需要用户自行配置；未进行付费生图验收，目录仅开放已确认的能力范围。本次上游同步与新功能实机验收详见[升级记录](../../../docs/plan/2026-07-16-excalidraw-baseline-upgrade.md)。

### 1.1.61 发布准备

- 于 2026-11-15 按用户授权进入正式发布流程，从最新主线及已提交的上游/模型更新建立独立工作区。
- 排除主工作区未提交的 README、性能分析文档、浮动状态提示样式和 tools 目录；正式包从干净提交构建。
- 保持原生小地图避让所需的生成框高度上报接线；既有 SOURCE DEV 新功能、偏好冷启动恢复验收证据继续适用。
- 正式交付按 Desktop CI、一次生产构建、签名公证、packaged smoke、公开 DMG 下载校验、模型目录与稳定版清单的顺序执行。更新清单只在公开附件验证成功后发布。

### 1.1.61 发布验收

- 发布源码：`68e384aa72bce8af6abe8c4ea647ec9d0ac58415`，PR #174；标签 `v1.1.61` 精确指向该提交。
- 正式 Desktop CI 通过：[43725925584](https://github.com/walnut-a/CoreStudio/actions/runs/43725925584)。30 个桌面测试文件、114 项测试通过；3 个 Agent Node 集成测试文件、8 项测试通过；类型检查、文档一致性、密钥扫描、生产构建和包体预算通过。本地 4 个定向测试文件、12 项回归通过。
- 从干净主线执行一次正式生产打包；Apple 公证 `0065d4a7-33c5-4282-ba2d-efe5cd8a5f0a` 为 Accepted，App 和 DMG 的签名、公证票据及 Gatekeeper 校验通过；构建路径与发布密钥扫描通过。
- 已签名包的 packaged smoke 通过：旧版与多宿主 Agent 安装资源、隔离正式模式和 QA 模式均正常加载；测试进程已退出。
- 23 个 Agent 接入文件与 GitHub main 的哈希、中英文官网内容一致性检查通过。
- 唯一发布附件 `CoreStudio-1.1.61-arm64.dmg`，135870500 字节；`hdiutil verify` 通过。
- SHA-256：`f320855879eb9f75a80ac097cea13f2041121311a3f08d50ab4760196bdc13df`。
- [GitHub Release](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.61) 于 `2026-11-15T15:04:37Z` 公开；从公开链接重新下载，大小和 SHA-256 与验收包一致。
- 模型目录仓库已发布至 `ccb937e`，公开 revision 6 JSON 与客户端内置目录一致；旧版目录保留。稳定版清单使用实际 Release 时间、附件大小和哈希，合同测试通过。
- 本次仅发布安装包，不替换本机已安装正式 App；主工作区未提交修改保留。未执行付费生图测试。

## 1.1.62 发布说明

- 改进画布放大时的原图加载，缩略图暂时不可用时可以重试。生成面板展开后，画布底部提示会随面板高度避让。
- 保存模型设置时保留已配置的密钥，避免生成任务和设置窗口同时写入时覆盖修改。Gemini 图片请求支持传递取消信号。
- 加强桌面窗口导航、Local Bridge 和协作房间的访问校验，完善源码和安装包的密钥扫描。

系统要求为 Apple Silicon Mac，macOS 13 或更高版本。

### 1.1.62 发布验收

- 发布标签 `v1.1.62` 指向主线 `846d995a73e0a2e6f4c445b1811f30434a00438b`。构建提交 `14c5f8b9` 与标签文件树相同。PR #176 纳入审查修复，PR #177 排除了 lib0 自带的覆盖率数据。
- [主线桌面 CI](https://github.com/walnut-a/CoreStudio/actions/runs/46030150255) 通过，覆盖类型检查、119 项桌面测试、8 项 Agent 集成、官网测试、构建、密钥扫描与体积预算。签名包内 137 个 JS、CSS 和 HTML 文件与构建输出一致。
- Apple 公证 `d30074ea-25b4-4018-b954-16262b0a59bb` 已获 Accepted。App 与 DMG 的票据和 Gatekeeper 校验通过，DMG 完整性校验通过。隔离正式模式、QA 模式和多宿主 Agent 安装冒烟测试通过，临时进程已退出。
- 23 个接入文件与 GitHub 主线内容一致，中英文官网接入页已在线核验。
- [公开安装包](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.62) 于 `2026-11-27T16:04:26Z` 发布，附件大小为 136657404 字节。公开下载与本地公证包逐字节相同，SHA-256 为 `78d0b5c5cf5065568f61c4bb9f34c7d383195e0829bcbec81b81463ec31847c3`。

## 1.1.63 发布说明

模型目录更新至 revision 7。清理或替换 15 个失效预置，OpenAI 默认模型迁移到 GPT Image 2.6 Flare。新增 ZenMux Kling Image 4.0、Seedream 5.5 和 fal Ideogram 4.6 文生图。完整目录有 62 项，1.1.61–1.1.62 用户可通过设置页取得含 59 项的兼容清单。

更新桌面和测试依赖，修复发布前审计发现的 high 与 critical 告警。三个新预置依据官方接口及客户端请求、响应测试验收，未发起付费生图。支持 Apple Silicon Mac，最低系统版本为 macOS 13。

### 1.1.63 发布验收

- [源码 PR #179](https://github.com/walnut-a/CoreStudio/pull/179) 已合入主线。标签 `v1.1.63` 指向 `d69fd506132da1152e0ab569cbb75bc44294766d`，该提交与构建提交 `bfb39257c8d938d23493165df9840b6a49c998ec` 的 Git 文件树完全一致。
- [主线 CI](https://github.com/walnut-a/CoreStudio/actions/runs/46886181367) 通过冻结安装、类型检查、桌面及 Agent 回归、构建、路径与密钥检查、包体预算。签名包中的 137 份 JS、CSS、HTML 与构建输出一致。23 个接入源文件以及中英文官网接入内容通过在线核验。
- Apple 公证 `21933904-951a-483f-b95e-981cb6c9ae30` 已获 Accepted，App 与 DMG 票据和 Gatekeeper 均通过，DMG 完整性有效。隔离正式模式、QA 模式和多宿主 Agent 安装冒烟通过，临时进程已退出。
- [公开 Release](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.63) 于 2026-12-02 20:58（北京时间）发布。DMG 为 136661351 字节，SHA-256 为 `03a3e72f84b9cddbee1fd7b2c65d5357b41f36e8694ebcb945014edddc52e390`，公开下载与本地公证包逐字节一致。
- 模型目录已发布到 [a1a79dc](https://github.com/walnut-a/CoreStudio-Model-Catalog/commit/a1a79dc)，新旧客户端对应的两个 revision 7 入口均通过公开下载校验。

## 1.1.64 发布说明

- Agent 可用原生图元和项目原图创建讲解图，读取 PNG 预览并原地修订。桌面端可单步撤销整图替换。修复了 Agent Board 已选中图片时，部分 CLI 命令按错误身份读取选区的问题。
- 桌面项目菜单支持导出 PNG 与 SVG。单个 Frame 使用自己的名称，导出读取所选原图，保留裁切并隐藏 Frame 标题与边框。
- 同步 Excalidraw 上游至 `4a12effe`，包含折线箭头绑定、Frame 分组拖动和文字自动缩放修复。适用于 Apple Silicon Mac，最低 macOS 13。

### 1.1.64 发布验收

- 修复与验收文档随 [PR #184](https://github.com/walnut-a/CoreStudio/pull/184) 合入。实物图验收发现的 Agent Board 选区读取问题随 [PR #185](https://github.com/walnut-a/CoreStudio/pull/185) 修复。标签 `v1.1.64` 指向 `e8449603d20bd4d3238f47b03c894150ed143be0`，与构建提交 `33e134967ed21f226ba48717f65b04ae405008d2` 的文件树一致。
- 在 CoreStudio Dev 选中两张 1200 × 900 的 Pico 与 Pico W 产品图，从 CLI 读取原图并创建引线图和对比板，检查预览、原地调整引线路径并用 ⌘Z 验证单步撤销。原生菜单导出的 PNG 分别为 3060 × 1710、3060 × 2022。SVG 内嵌图片与原图逐字节相同，中文标注位于框内，Frame 标题和边框隐藏。
- [主线 CI](https://github.com/walnut-a/CoreStudio/actions/runs/46941432257) 通过。本地完整桌面测试 38 个文件、155 项通过。签名包内 140 份 JS、CSS、HTML 与构建输出逐字节一致。包体预算、产物扫描、隔离正式模式与 QA 模式 packaged smoke、多宿主 Agent 安装冒烟通过。23 个 Agent 接入源码文件及中英文官网接入内容已在线核验。
- Apple 公证 `e05e37ae-3376-41d7-a40e-c014e4f7ad99` 已获 Accepted。App 与 DMG 票据、Gatekeeper 以及 DMG 完整性通过。
- [公开 Release](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.64) 于 2026-12-03 02:36（北京时间）发布。公开下载的 DMG 与本地公证包逐字节相同，共 136750813 字节，SHA-256 为 `f60d8e822cae67cd0204697b8c5ad350fdc733df02a8e62e49050a0874d5419a`。

## 1.1.65 发布说明

- 设置页统一使用「Agent 集成」。安装一次即可共享 Skill 和 CLI，支持本地 stdio MCP 的客户端可配置 `corestudio mcp`。
- MCP 可以连接本地项目、读取上下文和原图、写入及修订讲解图、读取 PNG 预览。各任务独立建立会话。
- 升级时将可确认归属的旧版 Skill 链接到通用 Skill，保留用户改过的副本。付费生图使用统一开关，升级后需要按需重新开启。

适用于 Apple Silicon Mac，最低系统版本为 macOS 13。

### 1.1.65 发布验收

- [源码 PR #187](https://github.com/walnut-a/CoreStudio/pull/187) 已合入。标签 `v1.1.65` 指向 `427de472ac200d951b13557763ff5a44095b9e3c`，与签名构建提交 `5acf2c70cb15d3457c88450d453785b7d0b73a63` 的文件树一致。[主线 CI](https://github.com/walnut-a/CoreStudio/actions/runs/46952718730) 通过。
- 正式包通过通用 Skill 迁移、CLI、stdio MCP、隔离正式模式与 QA 模式冒烟。挂载发布 DMG 后，在临时用户目录安装的 Skill 与包内原文逐字节一致。包内应用通过 Gatekeeper。17 个接入文件与 GitHub 主线内容一致，中英文接入官网均通过在线核验。
- Apple 公证 `3484845c-6f02-41a9-abe4-392443dbf1c0` 已获 Accepted。App 与 DMG 票据、Gatekeeper、DMG 完整性及发布产物密钥扫描均通过。
- [公开 Release](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.65) 于北京时间 2026-12-03 03:33 发布。公开下载的 DMG 与本地公证包逐字节一致，共 137010323 字节，SHA-256 为 `62ddaa17a4a4230ae2b15d84620757f30a9c88abb115ebd9f72baf74e3067f47`。

## 1.1.66 发布说明

修复「应用设置 → Agent 集成」的横向溢出。MCP 配置、Skill 路径和安装状态说明在窄窗口内自动换行，复制按钮仍会复制完整原文。

适用于 Apple Silicon Mac，最低系统版本为 macOS 13。

### 1.1.66 发布验收

- [源码 PR #189](https://github.com/walnut-a/CoreStudio/pull/189) 已合入。标签 `v1.1.66` 指向 `d45ba5624f2dffece25898b22b9d4c9e26a69eca`，与签名构建的文件树一致。[主线 CI](https://github.com/walnut-a/CoreStudio/actions/runs/47042863505) 通过。
- Apple 公证 `63cfb0b3-9c99-4cd5-b9d0-9365671750ca` 已获 Accepted。App 和 DMG 票据、Gatekeeper、DMG 完整性、打包冒烟与产物扫描通过。
- [公开 Release](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.66) 的 DMG 与本地公证包逐字节相同，共 137009881 字节，SHA-256 为 `6089f1312005b6ce9302876c19b78f5a68d815c23698912824649e4eb7635ad3`。

## 1.1.67 发布说明

修复生成输入框选中或确认图片引用后，模型选择器和发送按钮向下跳动的问题。单行输入时控件保持垂直居中，长文字与多图仍可自然换行。

适用于 Apple Silicon Mac，最低系统版本为 macOS 13。

### 1.1.67 发布验收

- [源码 PR #191](https://github.com/walnut-a/CoreStudio/pull/191) 已合入。标签 `v1.1.67` 指向 `fa20262404f53475c40b6763756d614f9a3505ba`，与签名构建的文件树一致。[主线 CI](https://github.com/walnut-a/CoreStudio/actions/runs/47160838587) 通过。
- Apple 公证 `fb614fcb-7476-4bd4-89fb-56b6b40ed02a` 已获 Accepted。App 和 DMG 票据、Gatekeeper、DMG 完整性、打包冒烟与产物扫描通过。
- [公开 Release](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.67) 的 DMG 与本地公证包逐字节相同，共 137009609 字节，SHA-256 为 `a6303426d397f8dc506a273083f28b00be47151e0580b3ceb37c44731601ecbc`。

## 1.1.68 发布说明

- 工作台改用可折叠项目导航、左侧检视和右侧素材与生成抽屉。绘图工具栏移至底部，首页可搜索最近项目。
- 本地 HTML 可拖入画布、并排运行和单独全屏。图片、SVG、Markdown、HTML 与附件可在同一素材列表中筛选、搜索并定位。
- SVG 支持查看原始源码，Markdown 可在画布内编辑，附件可交给系统打开。Agent 集成 3.1.0 增加 Markdown 写入，支持 CLI 和本地 MCP。

适用于 Apple Silicon Mac，最低系统版本为 macOS 13。

### 1.1.68 发布验收

- [工作台 PR #193](https://github.com/walnut-a/CoreStudio/pull/193) 和 [打包修复 PR #194](https://github.com/walnut-a/CoreStudio/pull/194) 已合入。签名构建来自 `0f6d144977dca464dc6483b86a6dfefed25cce54`，文件树与标签提交一致。标签对应提交 `1fadda4fa8ded3e0acae34c5b1d734cde4c807b8`。
- Apple 公证 `e1d0a526-792d-480c-bec7-50c008fc5fe1` 已获 Accepted。App 和 DMG 已通过签名、公证票据与 Gatekeeper 校验。正式与 QA 模式启动冒烟、临时目录中的 Skill 安装与 MCP 工具发现通过。
- [公开安装包](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.68) 与本地公证 DMG 逐字节一致，大小为 137057732 字节，SHA-256 为 `6228ad4f6f50d5862fa25773e36163210438184b5ba8d915eb55f74be789b4dd`。

## 1.1.69 发布说明

- 项目菜单紧邻项目名，导出和复制画布链接可从这里进入。左侧导航底部的「设置」集中管理外观、输入设备和软件更新。
- 从素材抽屉的搜索框旁进入图片网格。点开图片可在灯箱中翻页、缩放、查看属性，或定位回画布。灯箱上方保留「返回画布」入口。

适用于 Apple Silicon Mac，最低系统版本为 macOS 13。

### 1.1.69 发布验收

- [工作台 PR #196](https://github.com/walnut-a/CoreStudio/pull/196) 已合入。标签与签名构建均对应提交 `4e993713697f82a87527b86f6785641a22cb484e`。
- App 和 DMG 通过签名、公证票据、Gatekeeper 与安装包完整性检查。已通过打包冒烟、Agent 文档线上一致性检查及桌面体积预算检查。
- [公开安装包](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.69) 已重新下载，与本地公证包逐字节一致。大小为 137049554 字节，SHA-256 为 `aa3a7a3eaf4e2366055183e0c48939b4a9b0da0aa2cfcbe7f328f7a372c139cf`。

## 1.1.70 发布说明

- 修复素材较多时，右侧抽屉顶部的「素材 / 生成」标签被裁切的问题。
- 底部绘图工具栏现在根据两侧面板之间的可用宽度排列。空间充足时与缩放和撤销控件同排，空间不足时上移避让。

适用于 Apple Silicon Mac，最低系统版本为 macOS 13。

### 1.1.70 发布验收

- [工作台 PR #198](https://github.com/walnut-a/CoreStudio/pull/198) 已合入。标签与签名构建均对应提交 `2f77449cbd92af83252d697c085c821bed72c078`。
- 在打包预览版中使用 500 张图片验证抽屉标题、长列表滚动及五组窗口宽度与侧栏组合。
- App 和 DMG 通过签名、公证票据、Gatekeeper 与安装包完整性检查。已通过打包冒烟、Agent 文档线上一致性检查及桌面体积预算检查。
- [公开安装包](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.70) 已重新下载，与本地公证包逐字节一致。大小为 137047450 字节，SHA-256 为 `e416e46fd4b5e3354c40ae44d44a571f0e8be7823c19ebf72c6c490a8785cddd`。

## 1.1.71 发布说明

- 底部绘图工具栏按工具类型分组，点击分组可选择更多绘图工具。素材列表的类型筛选收进下拉菜单。
- 项目侧栏保留「项目首页」入口，新建与打开项目集中在首页，两张入口卡片支持一致的悬停和键盘焦点反馈。
- 帮助页补充 CoreStudio 的素材管理、演示导出、生图和 Agent 接入说明，并提供官网入口。
- 帮助与快捷键说明跟随应用语言，已打开的项目也会同步切换简体中文或英文。

适用于 Apple Silicon Mac，macOS 13 或更高版本。

### 1.1.71 发布验收

- [PR #200](https://github.com/walnut-a/CoreStudio/pull/200) 的桌面 CI 已通过。签名构建及发布标签对应主线合并提交 `432236819141f4d962bae43d2b0984c52e1c5e18`。
- 开发版已验证两张首页卡片的悬停和键盘焦点反馈，打包预览版已验证帮助窗口跟随设置切换语言。签名包通过正式模式与 QA 模式冒烟检查。
- App 与 DMG 已通过签名、公证票据及 Gatekeeper 检查，DMG 完整性检查通过。[公开安装包](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.71) 已重新下载并与本地公证包逐字节比对。共 137067632 字节，SHA-256 为 `b65bbbf15088ead2afd899b0a58a6d17fe4e1067a635591320623a24b29abaad`。

## 1.1.72 发布说明

- 修复部分本地 HTML 演示打开后白屏的问题，包括使用浏览器存储的页面及内嵌 3D 模型。
- 每份 HTML 可单独授权加载本地配套文件、访问 HTTPS 在线资源和运行 WebAssembly。资源被拦截或缺失时，卡片会显示原因。
- 修复全屏演示中退出按钮无法点击的问题，移除卡片上额外的「点击以开始交互」提示。

适用于 Apple Silicon Mac，macOS 13 或更高版本。

### 1.1.72 发布验收

- [桌面修复 PR #203](https://github.com/walnut-a/CoreStudio/pull/203) 已合入。签名构建及版本标签对应提交 `62a05eea2e151cb9b8c4d7e935490177cc3ebd7f`。
- 在源码开发版用 24 个 HTML 样本验证本地文件和联网权限的四种组合。另对原 WebAssembly 样本验证了单独授权、停止后重跑及撤销。
- 正式包与 QA 模式启动冒烟通过。App 和 DMG 的签名、公证票据及 Gatekeeper 校验通过。
- [公开 DMG](https://github.com/walnut-a/CoreStudio/releases/download/v1.1.72/CoreStudio-1.1.72-arm64.dmg) 已重新下载并逐字节比对，共 137069590 字节，SHA-256 为 `422b420eef13ce4ba17c01ead0ea2524e9bdac9cd14e11f0673712e1b636ee47`。

## 1.1.73 发布说明

- 在画布上直接播放视频和音频、翻阅 PDF、阅读 Markdown 和文本文件，还能把视频当前帧保存到画布。
- 选中文件轻按空格即可速览。选中两个文件可并排对比，两张图片还支持拖动拉帘查看差异。
- HTML 演示支持导入带配套资源的文件夹、全屏交互和画面定格。可通过 CLI 或 MCP 创建和更新 HTML 卡片。
- 修复 Markdown 编辑时读不到最新内容的问题。改进媒体请求异常处理，HTML 写回失败时保留原有授权。

适用于 Apple Silicon Mac，macOS 13 或更高版本。

### 1.1.73 发布验收

- [富媒体画布 PR #205](https://github.com/walnut-a/CoreStudio/pull/205) 已合入。签名构建及版本标签对应提交 `d1c74df84358475475b724a8aaf0c3452c202258`。
- 桌面端 214 项测试、Agent 集成 12 项测试和官网 41 项测试通过。17 个接入文档及资源文件与 GitHub main 一致，中英文官网内容核验通过。
- 正式模式及 QA 模式启动、临时 HOME 中的 Skill 迁移、CLI 和本地 MCP 冒烟通过。Apple 公证 `c4cc50cb-87a3-4889-adad-8d9270e05eac` 已获批准，App 与 DMG 的签名、票据及 Gatekeeper 检查通过。
- [公开 DMG](https://github.com/walnut-a/CoreStudio/releases/download/v1.1.73/CoreStudio-1.1.73-arm64.dmg) 已重新下载并与公证包逐字节比对，共 137111131 字节，SHA-256 为 `41f37f9d8fc6c3be7abaf4700e55524f84d1169cd7c839a847e9b40ba4a32778`。

## 1.1.74 发布说明

- 画布上的 HTML 卡片改用静态封面，双击或按空格即可全屏操作。页面内容更新后，旧截图不会覆盖新封面。
- 在全屏底栏可以把当前画面定格到画布，也能将页面移到独立浮窗，继续在原来的位置输入。
- 全屏查看或并排对比时，可直接选择允许页面读取的项目图片。更改授权后，相关浮窗会关闭，重新打开时按最新权限加载。

适用于 Apple Silicon Mac，macOS 13 或更高版本。

### 1.1.74 发布验收

- [HTML 全屏交互与浮窗 PR #207](https://github.com/walnut-a/CoreStudio/pull/207) 已合入。签名构建及版本标签对应提交 `9a73dbeef51f866ed86d94303b99b08fe03f3528`。
- 新增 6 项回归测试，定向测试 218 项、类型检查、官网 41 项测试和主分支桌面端 CI 通过。17 个接入文件与 GitHub main 一致，中英文官网内容核验通过。
- 在源码开发版验证了图片授权和撤销、浮窗键盘焦点、内容变化时丢弃旧截图，以及空格打开与 Esc 退出。
- 正式模式和 QA 模式启动、临时 HOME 中的 Skill 迁移、CLI 和本地 MCP 冒烟通过。Apple 公证 `cbf4f1cd-fc49-4142-a117-ed648d3476db` 已获批准，App 与 DMG 的签名、票据及 Gatekeeper 检查通过。
- [公开 DMG](https://github.com/walnut-a/CoreStudio/releases/download/v1.1.74/CoreStudio-1.1.74-arm64.dmg) 已重新下载并与公证包逐字节比对，共 137125518 字节，SHA-256 为 `a43c9599a0f13ff60f7074c5f6eb1630f73e7868acc0fda7495a16042908a9bf`。

## 1.1.75 发布说明

- 修复 Mac 上全屏查看 HTML 时底栏按钮没有悬停反馈的问题。鼠标移到“定格到画布”“浮窗”“编排顺序”或“退出”时，按钮会高亮，移开后恢复。

适用于 Apple Silicon Mac，macOS 13 或更高版本。

### 1.1.75 发布验收

- [全屏 HTML 底栏悬停修复 PR #209](https://github.com/walnut-a/CoreStudio/pull/209) 已合入。签名构建及版本标签对应提交 `e6d0433d17bba6dd4d42b8c4d73d918a04b2c2f6`。
- 手动移动鼠标验证了四个按钮逐个高亮，移开时恢复。新增 2 项回归测试，桌面端 220 项测试、类型检查、官网 41 项测试和主分支 CI 通过。
- 17 个接入文件及中英文官网内容核验通过。正式模式和 QA 模式启动、Skill 迁移、CLI 和本地 MCP 冒烟通过。
- Apple 公证 `ceb06306-7793-43c8-9b81-e725caefde27` 已获批准，App 与 DMG 的签名、票据及 Gatekeeper 检查通过。
- [公开 DMG](https://github.com/walnut-a/CoreStudio/releases/download/v1.1.75/CoreStudio-1.1.75-arm64.dmg) 已重新下载并与公证包逐字节比对，共 137123302 字节，SHA-256 为 `3792b6781d04a52cb33f97aa6cb513785e6a6cec2ffd8971e3ba0363ce8a3041`。

## 1.1.76 发布说明

- 画布、素材浏览器和文件预览可以并排打开。拖动分栏调整顺序，收起后可从右上角恢复。列表和画廊在原来的位置切换。在列表中单击已放到画布的素材，可以直接找到它。
- 画布底部只保留一条工具栏，空间不足时自动折叠。应用内全屏预览不再为底栏单独留白。移除独立编排和拉帘对比，需要对照时可直接并排打开文件。
- 一个项目可以关联多个外部目录。文件默认引用原件，也可复制到项目。拖入文件夹会按子文件夹分框排列，后续新增文件由你决定是否放上画布。
- 在当前对话中打开并连接内嵌画布后，支持自动投递的 Agent 每完成一件作品就能送到画布上。关闭该页面后停止自动投递。
- 修复图片生成失败后重试偏离原位置、窄栏工具遮挡和项目反复重载时旧连接未清理的问题。

如需使用自动投递，请在「设置 → Agent 集成」更新本机集成，并让 Agent 重新加载 Skill 或重新连接 MCP。[查看接入说明](https://github.com/walnut-a/CoreStudio/blob/main/docs/codex-integration.md)

适用于 Apple Silicon Mac，macOS 13 或更高版本。

### 1.1.76 发布验收

- [工作台与 Agent 投递 PR #211](https://github.com/walnut-a/CoreStudio/pull/211) 已合入。签名构建和 [v1.1.76](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.76) 均对应提交 `6c4f504d5b1af5850431f4551eac3c99166e7604`。
- [主分支 CI](https://github.com/walnut-a/CoreStudio/actions/runs/50671868610) 通过，覆盖 385 项桌面测试、24 项 Agent 集成测试和 41 项官网测试。类型、构建、包体大小、开发机路径和密钥扫描通过。
- 在源码开发版实测分栏收起与恢复、画廊切换、窄栏工具折叠、HTML 演示页码保留、外部引用和逐件投递。图片重试使用模拟服务，结果回填到原位置。
- 17 个接入文件与 GitHub 主分支一致，中英文官网已核对。临时 HOME 中先安装 1.1.75 随包集成，再验证 1.1.76 提示更新。更新到 3.2.0 后 CLI、Skill 和兼容性检查均就绪。旧 Skill 迁移、重复安装和本地 MCP 握手通过。
- Apple 公证 `083c81c8-bb57-42b8-90ac-d8f663b20a3b` 已获批准。App 与 DMG 签名、公证票据、Gatekeeper 和磁盘映像完整性检查通过。从 DMG 复制的应用通过正式和 QA 两种模式的隔离启动测试。两版在临时目录下均记录了沙盒扩展权限警告，渲染进程均正常加载。
- [公开 DMG](https://github.com/walnut-a/CoreStudio/releases/download/v1.1.76/CoreStudio-1.1.76-arm64.dmg) 已重新下载，与本地公证包逐字节一致，共 137154941 字节，SHA-256 为 `4433f33901167a3d88919d7414bd98dfae7a31f18721c1aa614b0dbaaf1a05c0`。

## 1.1.77 发布说明

- 从关联目录把图片放到画布上时，项目会保存独立副本并保留原图比例。项目素材列表与画布内容保持一致。
- Agent 可以在桌面端关闭时投递作品。重新打开项目后可查看新增内容。MCP 工具精简为 11 个，请在「设置 → Agent 集成」更新集成并重新连接 MCP。
- 改进图片加载和分栏定位，修复外部文件访问与项目重载时的连接清理问题。

适用于 Apple Silicon Mac，macOS 13 或更高版本。

### 1.1.77 发布验收

- 首包在 MCP 握手时失败，未发布。[修复 #216](https://github.com/walnut-a/CoreStudio/pull/216) 将随包 CLI 切换到 runAgentMcpServer。重新构建使用 9a1e5dfe，文件与发布标签 v1.1.77 对应的主分支提交 b618b265 完全一致。
- 17 个接入文件及中英文官网核对通过。包内 Skill 迁移、CLI、MCP 握手、正式及 QA 启动测试通过。
- Apple 公证 2284657d-747f-4dfe-be57-c6d496709f7d 已批准，App 和 DMG 的 Gatekeeper 校验、磁盘映像完整性检查通过。
- [公开 DMG](https://github.com/walnut-a/CoreStudio/releases/download/v1.1.77/CoreStudio-1.1.77-arm64.dmg) 已下载并与公证包逐字节核对，SHA-256 为 `b86282871fb4cb99cd5e8d884cc0c3b9035d25d28f3e05de9b46bbd44f9011b9`。

## 1.1.78 发布说明

- 全新工作台支持拖拽分屏、收起和恢复窗口。两张图片可同步缩放、平移，方便对照设计细节。
- Markdown 和 TXT 统一为文档，可切换原文与格式化阅读。拖入提案文件夹时，可将文档引用的本地图片、HTML 样式表和字体保存到项目中。
- 批量加载画布缩略图，改进大型素材库浏览、项目切换保存和编辑撤销。
- Agent 可独立交付多份成品及其资源，不必长期关联工作目录。使用 Agent 的用户请在设置中更新集成至 3.4.0，并重新连接 MCP。

适用于 Apple Silicon Mac，macOS 13 或更高版本。升级前建议备份重要项目。

### 1.1.78 发布验收

- 发布标签 `v1.1.78` 对应主线 `35e804a2`（#219）。17 个接入文件与 GitHub 主线一致，中英文官网均已核对。
- Apple 公证 `29c42b2f-2414-48ee-a42f-f38aa9c960ed` 已批准，App 和 DMG 票据、Gatekeeper、路径和密钥扫描、磁盘映像完整性检查通过。
- 从 DMG 复制的应用通过正式与 QA 模式隔离启动、Skill 迁移、CLI 和 stdio MCP 握手测试。临时 HOME 中从 1.1.77 的集成 3.3.0 升级至 3.4.0，Skill 与随包内容一致。
- [公开 DMG](https://github.com/walnut-a/CoreStudio/releases/download/v1.1.78/CoreStudio-1.1.78-arm64.dmg) 已重新下载并与本地公证包逐字节比对，共 137416380 字节，SHA-256：`218ce844d083379eb0352c2e8e3612924b14cf3ebdc75f787d3f74b72da0ed05`。

## 1.1.79 发布说明

- 一个项目可以创建多张画布，按组整理，共用项目素材库。右侧素材库可切换「当前画布」和「全部素材」。
- 将多个 HTML 页面铺在画布上，直接缩放、对比和交互。可以拖入文件夹、选择文件夹或粘贴路径添加素材目录。目录更新不会改动画布上已收录的内容。
- 左侧导航显示后台任务进度和新的 Agent 投递。Agent 可以按授权将成品投到指定画布。使用 Agent 的用户请在设置中将集成更新至 3.5.0 并重新连接 MCP。

适用于 Apple Silicon Mac，macOS 13 或更高版本。升级前建议备份重要项目。

### 1.1.79 发布验收

- 发布标签 [v1.1.79](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.79) 指向主线 `27a14c4d`（#222）。[桌面检查](https://github.com/walnut-a/CoreStudio/actions/runs/51613211774)通过。重新部署官网后，17 个接入文件与 GitHub 主线一致，中英文官网内容核对通过。
- Apple 公证 `6b8632ba-5a41-4921-a1ee-79dfb25bfc23` 已批准。App 和 DMG 通过签名、票据及 Gatekeeper 校验。磁盘映像、构建路径、密钥扫描和包体积检查通过。
- 从 DMG 复制出的应用通过正式和 QA 模式隔离启动、Skill 迁移、CLI 和 stdio MCP 握手测试。临时 HOME 中从 1.1.78 的集成 3.4.0 升至 3.5.0，Skill 与用户指南均与随包内容一致。
- [公开 DMG](https://github.com/walnut-a/CoreStudio/releases/download/v1.1.79/CoreStudio-1.1.79-arm64.dmg) 已重新下载并与本地公证包逐字节比对，共 137235353 字节，SHA-256 为 `47499c8faa0b7a8f627ca9f97b922fd43ac2d9bbba60ffca91d9f55510118085`。

## 1.1.80 发布说明

- 修复部分 HTML 打开后白屏的问题。依赖浏览器存储的交互演示和 3D 模型可以直接在画布中运行。
- 同一份 HTML 可以在画布上放置多次，各自独立操作，互不覆盖。快速预览、分屏和素材比较也使用独立的网页环境。
- 修复网页标题盖住画布工具面板的问题，移除 HTML 卡片右上角重复的链接图标。

网页存储用于当前工作台会话。请在刷新或退出工作台前自行保存重要内容。网页预览默认使用内联和项目内配套资源，依赖在线脚本、图片或字体的页面可能显示不完整。

适用于 Apple Silicon Mac，macOS 13 或更高版本。无需迁移项目，建议升级前备份重要项目。

### 1.1.80 发布验收

- 标签 [v1.1.80](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.80) 对应主线 `b5a3dac0`（#224）。[桌面检查](https://github.com/walnut-a/CoreStudio/actions/runs/51624574242)通过，17 个接入文件与主线一致，中英文官网核对通过。
- Apple 公证 `4bbc7a29-d3e2-4a6d-931b-5ca74163ebaa` 已批准。签名、票据、Gatekeeper、磁盘映像、路径、密钥扫描和包体积检查通过。
- 从 DMG 复制的应用通过正式和 QA 模式隔离启动、Skill 迁移、CLI 和 stdio MCP 握手检查。核对了包内 HTML 独立来源逻辑，完整交互在后台 Chrome 验证。
- [公开 DMG](https://github.com/walnut-a/CoreStudio/releases/download/v1.1.80/CoreStudio-1.1.80-arm64.dmg) 重新下载后与本地公证包逐字节一致，共 137504768 字节，SHA-256 为 `b19d9eaaff97d07a4c36db98a53684e64847e03b86609dd2c7c4cb8242a6192d`。

## 1.1.81 发布说明

- 项目封面默认显示第一张非空画布的缩略图。选中图片，在「图片信息 → 更多信息」里可以设为封面，也可以恢复默认封面。
- 支持粘贴本地文件路径、粘贴或拖入 `file://` 链接。可在关联目录中预置或自定义常用文件夹，按网页和文档标题查找素材。
- 多份网页可批量放上画布、重新排列和并排比较。修复切换右侧网页时的白闪，左侧网页保留当前进度。
- 精简素材浏览器和窗口菜单，统一图片信息、移除最近项目的确认框和中英文显示。修复部分弹窗和画廊的键盘焦点冲突。

适用于 Apple Silicon Mac，macOS 13 或更高版本。建议升级前备份重要项目。

### 1.1.81 发布验收

- [v1.1.81](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.81) 对应 [#231](https://github.com/walnut-a/CoreStudio/pull/231) 的主线合并提交 `5326f8ac`。[主线检查](https://github.com/walnut-a/CoreStudio/actions/runs/51953415801)通过。17 个接入文件与主线一致，中英文官网接入页核对通过。
- Apple 公证 `b99229a8-9239-4992-832b-c002de070269` 已批准。分发的 DMG 已附票，公证记录与磁盘映像、包内主程序的签名哈希分别匹配。包内 App 未另附独立票据，从 DMG 复制出的应用通过签名和 Gatekeeper 检查。磁盘映像完整性、开发机路径、密钥扫描及体积预算均通过。
- 从 DMG 复制的应用通过正式和 QA 隔离启动、Skill 迁移、CLI 及 stdio MCP 握手验证。核对了 351 份构建输出和 7 份接入资源。交互验收使用隔离项目和后台 Chromium。
- [公开 DMG](https://github.com/walnut-a/CoreStudio/releases/download/v1.1.81/CoreStudio-1.1.81-arm64.dmg) 回下载后与本地公证包逐字节一致，共 137544187 字节，SHA-256 为 `3a41efdc2dbaa683e4d8ddffaae0f2c186b807c26d7f4516ede1426ab1ceec17`。

## 1.1.82 发布说明

- 左侧导航改用固定的画布图标，切换项目时不再随封面刷新。项目首页仍保留封面。
- 素材浏览器的「关联目录」标签保持固定。下方显示已关联的目录总数和当前浏览范围，点击加号可继续添加文件夹。
- 改善画布上 HTML 页面的触控板滚动。网页滚到边界后，再向外滑动可平移画布，连续滑动时减少网页与画布之间的意外切换。

适用于 Apple Silicon Mac，macOS 13 或更高版本。建议升级前备份重要项目。

### 1.1.82 发布验收

- [v1.1.82](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.82) 对应 [#233](https://github.com/walnut-a/CoreStudio/pull/233) 的主线合并提交 `276cf0887`。[主线检查](https://github.com/walnut-a/CoreStudio/actions/runs/51965302830)通过。本地桌面端 336 项测试、Artifact Engine 35 项测试通过，17 个接入文件及中英文官网接入页核对一致。
- 后台 Chrome 验证网页内滚动、上下边界平移、同一手势内的轻微反向、全屏与并排比较。实际触控板手感待体验。
- Apple 公证 `d356c15c-0910-4388-9402-1b402cbcb910` 已批准。DMG 已附票，包内 App 未单独附票。DMG、App 和主程序签名哈希均匹配公证记录，磁盘映像和复制出的应用通过 Gatekeeper。
- 从 DMG 复制出的应用通过正式与 QA 隔离启动、Skill 迁移、CLI 和 stdio MCP 验证。核对 351 份构建输出和 7 份接入资源，路径、密钥和体积检查通过。
- [公开 DMG](https://github.com/walnut-a/CoreStudio/releases/download/v1.1.82/CoreStudio-1.1.82-arm64.dmg) 回下载后与本地公证包逐字节一致，共 137542424 字节，SHA-256 为 `e80673da75b7b82723998440cf0b087d9a69e29756ff62774d8434f3862284fd`。

## 1.1.83 发布说明

- 画布底部工具栏更紧凑。点击缩放百分比即可打开或关闭小地图。
- 撤销和重做移出画布工具栏，可从编辑菜单操作，也可以使用 ⌘Z 和 ⇧⌘Z。
- 应用和官网换用白底蓝紫色叠层图标，安装窗口改为浅色背景。

适用于 Apple Silicon Mac，macOS 13 或更高版本。建议升级前备份重要项目。

### 1.1.83 发布验收

- [v1.1.83](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.83) 对应 [#236](https://github.com/walnut-a/CoreStudio/pull/236) 的主线提交 `bf5f0287f`。[主线检查](https://github.com/walnut-a/CoreStudio/actions/runs/52085018834)通过。17 个接入文件和中英文官网接入页核对一致。
- Apple 公证 `bc42b0b2-6be9-4c84-bf14-90ecd6e17b24` 已批准。DMG 已附票，映像内的 App 未单独附票。DMG、应用和主程序签名哈希均与 Apple 公证记录一致，DMG 和复制出的应用通过 Gatekeeper。
- 从安装包复制出的应用通过正式与 QA 隔离启动、Skill 迁移、CLI 和 stdio MCP 验证。应用图标与新版 ICNS 一致，351 份构建输出和 7 份接入资源逐字节核对通过。路径、密钥和体积检查通过。
- [公开 DMG](https://github.com/walnut-a/CoreStudio/releases/download/v1.1.83/CoreStudio-1.1.83-arm64.dmg) 回下载后与本地公证包逐字节一致，共 136616097 字节，SHA-256 为 `7d0a31ef1097f10ce468f3d9a50c78e9f97e462cfdea5a8250fd1892aac10807`。

## 桌面端应用内更新

从 1.1.84 起提供应用内更新。1.1.83 及更早的 V2 版本仍需从官网下载一次新包。只在 macOS arm64 正式应用启用，开发版、打包预览、冒烟测试和浏览器工作台不访问更新服务。

- 启动后延迟 5 秒检查，成功结果缓存 6 小时，运行期间每 6 小时再查。检查失败不弹窗。「设置 → 关于」可手动检查，设置入口的小圆点提示可用版本。
- 继续发布一份经过 Developer ID 签名和 Apple 公证的 DMG。保持稳定版清单地址、GitHub 仓库、标签和文件名约定。下载仅由用户触发。校验文件长度、SHA-256、签名团队、应用标识、Gatekeeper 和包内版本后，在本地生成 Squirrel.Mac 使用的临时 ZIP。更换签名团队或下载渠道前需先交付兼容的过渡版本。
- 只有点击「重启并更新」并通过所有窗口保存检查、正常退出和内核写盘后，才通过一次性本机地址交给 Electron 原生安装器。恢复信息仅保存在本机设置目录的 app-updates 下，记录窗口、项目路径、当前画布、视口、分栏和输入草稿。下一次启动读取后删除。更新不会保存网页内部运行状态或继续执行已经退出的进程。
- 从 1.1.84 升级到下一个版本时，用两个连续的已签名版本在隔离环境中验证原生替换、重启和项目恢复。包内冒烟测试和浏览器模拟无法覆盖系统安装器。

## 1.1.84 发布说明

- 在「设置 → 关于」查看新版本和更新说明。后台定期检查，有更新时设置入口会显示小圆点。
- 点击「下载更新」后可继续使用画布。安装包验证通过后，自己选择何时重启。
- 重启更新前会保存各窗口的画布。保存失败时暂停更新，重启后恢复打开的项目、视口、分栏和生图草稿。

**首次升级** 请从下方下载 DMG，退出旧版后将 CoreStudio 拖入「应用程序」替换旧版。1.1.83 及更早的 V2 客户端需要手动安装这一次。应用内更新从 1.1.84 升级到后续版本时可用。

适用于 Apple Silicon Mac，macOS 13 或更高版本。建议提前备份重要项目，并在后台任务结束后重启。

### 1.1.84 发布验收

- [v1.1.84](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.84) 对应 [#238](https://github.com/walnut-a/CoreStudio/pull/238) 的主线提交 `cd8d27129`。[主线检查](https://github.com/walnut-a/CoreStudio/actions/runs/52088107471)通过。17 个接入文件和中英文官网接入页核对一致。
- Apple 公证 `e882aad7-79b7-4800-bfc0-98aed1fcdb06` 已批准，DMG 已附票，映像内的 App 未单独附票。DMG、应用和主程序签名哈希均匹配公证记录，DMG 和复制出的应用通过 Gatekeeper。
- 从 DMG 复制出的应用通过正式与 QA 隔离启动、Skill 迁移、CLI 和 stdio MCP 验证。351 份构建输出、7 份接入资源逐字节核对通过。路径、密钥、体积检查通过。
- 使用本版 DMG 验证更新模块的校验、转换和本机传输。解压出的 ZIP 应用签名、Gatekeeper 和 app.asar 比对通过。1.1.83 无更新入口，本次未做跨版本原生替换和重启实测。
- [公开 DMG](https://github.com/walnut-a/CoreStudio/releases/download/v1.1.84/CoreStudio-1.1.84-arm64.dmg) 回下载后与本地公证包逐字节一致，共 136602874 字节，SHA-256 为 `28ac430f0e8f4e209ad2d060dbe0e940b987fdc0c0c5791a0285c7f0a0ec09ff`。

## 1.1.85 发布说明

- 点击项目名，选择「画廊」即可浏览当前画布的图片。在画廊右上角的「更多」里切换到「整个项目」，按画布分组查看作品。
- 在图片墙上用触控板双指捏合，或在「更多」中调节缩略图大小。支持 30% 到 200% 的缩放，按 0 恢复默认大小。
- 点击图片进入大图，用触控板横滑或方向键翻页，点击空白处返回图片墙。改善连续滚动时的缩略图闪烁。
- 更新生图模型预设和服务配置界面，改进连接验证。统一设置与素材浏览器的样式，让同一份 HTML 素材在不同视图中显示一致的图标。

1.1.84 用户可在「设置 → 关于」检查更新。更早的 V2 版本请下载 DMG，退出旧版后将 CoreStudio 拖入「应用程序」替换旧版。

适用于 Apple Silicon Mac，macOS 13 或更高版本。建议提前备份重要项目，并在后台任务结束后重启。

### 1.1.85 发布验收

- [v1.1.85](https://github.com/walnut-a/CoreStudio/releases/tag/v1.1.85) 对应 [#241](https://github.com/walnut-a/CoreStudio/pull/241) 的合并提交 `7d30d5a83`。[主线检查](https://github.com/walnut-a/CoreStudio/actions/runs/52910565787)通过，17 个接入文件和中英文官网接入页核对一致。
- Apple 公证 `3f44070a-fa0c-4bce-9eb3-544d73a8bbd6` 已批准。DMG 已附票，DMG、应用和主程序签名哈希均匹配公证记录。DMG 和从更新 ZIP 解出的应用通过 Gatekeeper。
- 使用本版 DMG 验证更新模块的校验、转换和本机传输。解出的应用通过正式和 QA 隔离启动、Skill 迁移、CLI 和 stdio MCP 验证。354 份构建输出和 7 份接入资源逐字节一致。未替换已安装的正式应用或执行跨版本重启。
- [公开 DMG](https://github.com/walnut-a/CoreStudio/releases/download/v1.1.85/CoreStudio-1.1.85-arm64.dmg) 回下载后与本地公证包逐字节一致，共 136632953 字节，SHA-256 为 `b40d090b9e4521ae20f655681955a18af6e46c8e850b682fd6437d9c8fd79843`。
