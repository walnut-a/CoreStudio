import type { ProviderId } from "../../kernel/generation/providerTypes";
import type {
  DesktopLocale,
  ImageGenerationOrigin,
  ImageSourceType,
  PublicProviderSettings,
} from "./uiTypes";

import { enCopy } from "./copy.en";

export const DESKTOP_APP_NAME = "CoreStudio";
export let DESKTOP_LANG_CODE: DesktopLocale = "zh-CN";

export const formatFileSize = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kilobytes = bytes / 1024;
  if (kilobytes < 1024) {
    return `${kilobytes.toFixed(1)} KB`;
  }
  return `${(kilobytes / 1024).toFixed(1)} MB`;
};

const zhCnCopy = {
  workspace: {
    addProjectFiles: "添加素材",
    pickProjectFiles: "选择文件…",
    pasteProjectFiles: "粘贴文件地址",
    project: "项目素材",
    source: "选择来源",
    list: "切换到列表",
    filter: "筛选素材",

    canvas: "画布",
    assets: "素材浏览器",
    fileActions: "文件操作",
    document: "文档",
    showSource: "查看原文",
    showFormatted: "格式化阅读",
    editDocument: "编辑文档",
    add: "在旁边打开",
    pair: "并排打开",
    size: "调整面板宽度",
    expand: (name: string) => "全屏查看" + name,
    minimize: (name: string) => "收起 " + name,
    restore: (name: string) => "恢复 " + name,
    close: (name: string) => "关闭 " + name,
  },
  linked: {
    addDirectory: "添加文件夹",
    addByPath: "通过路径添加",
    folderPath: "文件夹路径",
    pastePath: "粘贴文件夹路径",
    dropToLink: "松开以关联文件夹",
    add: "添加",
    empty: "把常用的文件夹放在这里",
    emptyBody: "拖入文件夹，或从目录菜单添加路径。",
    all: "全部目录",
    recent: "最近更新",
    fileCount: (count: number) => `${count} 个文件`,
    added: "新增",
    modified: "修改",
    tree: "目录树",
    sort: "排序",
    time: "修改时间",
    name: "文件名",
    type: "类型",
    allTypes: "全部类型",
    controls: "管理目录",
    settings: "关联目录",
    menu: "关联目录菜单",
    openProject: "关联目录按项目保存，请先打开项目。",
    scope: "目录供本项目使用。添加到画布时会复制文件，原件保留在原处。",
    dropFolders: "可以把一个或多个文件夹拖到这里",
    folderList: "返回目录列表",
    watching: "监听中",
    rescanAll: "重新扫描全部",
    scanned: "已完成扫描",
    collectHint:
      "检测到画布上仍有旧版外部引用，可一键复制为当前项目的独立副本。",
    confirmRemove: "确认解除关联",
    rescan: "重新扫描",
    pause: "暂停监听",
    resume: "恢复监听",
    paused: "已暂停",
    remove: "解除关联",
    removeHint: "不影响已复制到画布的文件，也不删除原文件",
    relocate: "重新定位目录",
    path: "来源路径",
    relink: "重新关联文件",
    copy: "复制到项目",
    collect: "收集外部资源",
    external: "外部引用",
    local: "项目副本",
    readOnly: "只读，跟随原文件更新",
    sourceOffline: "目录离线",
    sourceMissing: "找不到原文件",
    sourceDenied: "无权访问",
    sourceUnbound: "请重新定位来源",
    cached: "上次预览",
    emptySource: "没有符合条件的文件",
    noPreview: "此文件暂不支持预览",
    sourceOnly: "请在桌面端查看外部引用",
    onCanvas: "已在画布",
    locate: "定位到画布",
    selection: "已选",
    place: "添加到画布",
    retryPlace: "未能添加，重试",
    preview: "预览",
    showAll: "显示所有文件",
    recursive: "包含子目录",
    sourceTitle: "显示名称",
    includeTypes: "包含类型",
    excludeTypes: "排除类型",
    includePaths: "包含路径",
    excludePaths: "排除路径",
    rulesHint: "留空不限。多项用逗号分隔，路径支持 * 和 **。",
    cancel: "取消",
    save: "保存",
    sourceUpdated: "原文件已更新",
    refresh: "刷新演示",
    later: "稍后",
    linkPermission:
      "选择包含入口的演示目录，允许读取本地配套文件。内容改变后需重新授权。",
    copySuccess: "已复制到项目",
    copyFailure: "未复制，已保留原引用",
    network: "演示包含在线资源，仍需联网",
    busy: "处理中…",
    placementError: "此卡片已锁定或发生变化",
    folder: "文件夹",
    reveal: "在 Finder 中显示",
    refreshError: "请检查原件和权限后重试",
    sourceInfo: "查看来源",
    open: "用默认应用打开",
    previewImage: "图片",
    audio: "音频",
    video: "视频",
    text: "文本",
    attachment: "其他",
    browseParent: "返回上一级",
  },
  help: {
    settings: "帮助与快捷键",
    quickLook: "速览当前素材或画布选中的文件",
    space: "空格",
    pan: "平移画布",
    drag: "按住空格并拖动",
    move: "在素材浏览器中移动焦点",
    open: "打开当前素材",
    exit: "退出当前预览或应用内全屏",
    allShortcuts: "在画布中查看全部绘图快捷键",
    website: "CoreStudio 官网",
    assetsTitle: "整理项目素材",
    presentTitle: "演示与导出",
    generateTitle: "生成图片",
    agentsTitle: "接入 Agent",
    about: "CoreStudio 是基于开源画布 Excalidraw 开发的本地优先设计工具。",
    assets:
      "在素材浏览器里搜索项目素材和关联目录。单击列表中已放置的素材可定位原件。把外部文件拖到画布上会保留引用，可按需复制到项目。",
    present:
      "用选框上的预览按钮打开文件，或选「在旁边打开」保留分栏。从项目菜单导出 PNG 或 SVG。",
    generate:
      "在设置中启用图片生成并配置服务。从画布底部的「更多工具」打开「生成图片」，输入提示词并确认要使用的参考图。",
    agents:
      "在设置的「Agent 集成」中安装 Skill 和 CLI。外部 Agent 可通过 CLI 或本地 MCP 读取选区并把结果写回画布。",
  },
  workbench: {
    fitCanvas: "适应画布",
    projectSettings: "项目设置",
    inspect: "检视",
    attachment: "附件",
    fileUnavailable: "文件无法读取",
    vectorSource: "查看 SVG 源码",
    copySource: "复制源码",
    editMarkdown: "编辑 Markdown",
    openFile: "打开文件",
    revealFile: "在 Finder 中显示",
    saveNote: "保存",
    noteConflict: "笔记已更新，请重新打开后合并修改。",
    noteLength: (n: number) => n + "个字符",
    imageSource: "图片来源",
    allSources: "全部来源",
    image: "图片",
    presentation: "HTML 演示",
    search: "搜索素材",
    assets: "素材",
    menu: "项目菜单",
    imageGeneration: "生成图片",
    reuse: "基于此参数再生成",
    retry: "重试生成",
    arrangeTitle: "整理素材",
    arrangeDescription:
      "拖入图片、SVG、Markdown、HTML 演示或项目附件，也可以在画布上绘制流程图。",
    agentTitle: "按需接入 Agent",
    agentDescription: "通过本地集成读取选区，把结果写回当前项目。",
    toolbar: {
      label: "绘图工具栏",
      selection: "选择",
      hand: "抓手",
      shapes: "形状与连线",
      rectangle: "矩形",
      diamond: "菱形",
      ellipse: "椭圆",
      arrow: "箭头",
      line: "线条",
      freedraw: "画笔",
      text: "文字",
      eraser: "橡皮擦",
      moreTools: "更多工具",
      image: "插入图片",
      stickyNote: "便签",
      frame: "画框",
      lasso: "套索选择",
      laser: "激光笔",
      bucketfill: "油漆桶填充",
      autoshape: "自动形状",
      embeddable: "网页嵌入",
      mermaid: "Mermaid 转画布",
      lockTool: "保持当前工具激活",
    },
  },
  projectNavigation: {
    label: "项目导航",
    home: "项目首页",
    openProjects: "打开的项目",
    delivering: (n: number) => `Agent 正在投递（${n}）`,
    generating: (n: number) => `${n} 个任务进行中`,
    delivered: (n: number) => `收到 ${n} 个新产物`,
    completed: (n: number) => `${n} 个任务已完成`,
    failed: (n: number) => `${n} 个任务失败`,
    settings: "设置",
    expand: "展开项目导航",
    collapse: "收起项目导航",
    close: (name: string) => `关闭项目 ${name}`,
  },
  htmlPresentation: {
    suggested: "采用建议比例",
    snapshot: "定格到画布",
    snapshotting: "定格中…",
    snapshotted: "已定格",
    popout: "浮窗",
    refreshCover: "更新封面",
    advanced: "更多工具",
    doubleClickHint: "双击或按空格交互",
    desktopPlaybackHint: "在 CoreStudio 桌面端打开演示",
    interactingBadge: "交互中",
    interactingHint: "交互中 · 点空白处或按 Esc 返回画布",
    enterInteract: "预览与交互",
    fullscreenInteract: "全屏交互",
    doneInteracting: "退出交互",
    playMedia: "播放",
    pauseMedia: "停止播放",
    deck: {
      quickLook: "快速预览",
      close: "关闭",
      exit: "退出",
    },
    images: "画布图片授权",
    imagesDescription:
      "勾选的图片可被此 HTML 读取；开启联网时页面也可能对外发送这些图片。",
    source: "查看源码",
    editSource: "在编辑器中打开",
    copyLog: "复制错误日志",
    scriptError: "脚本错误",
    viewport: "画面比例",
    viewports: {
      auto: "自适应",
      desktop: "桌面",
      slides: "演示",
      phone: "手机",
    },
    retryAccess: {
      network: "允许 HTTPS 联网并重试",
      wasm: "允许运行 WebAssembly 并重试",
      local: "选择配套目录并重试",
      bundled: "允许加载项目内配套文件",
    },
    permissions: "权限",
    local: "加载本地配套文件",
    localDescription:
      "请选择演示专用文件夹。目录及子目录中的脚本、样式、模型等资源将复制到项目中。",
    network: "允许 HTTPS 联网",
    wasm: "运行 WebAssembly",
    wasmDescription: "允许此 HTML 编译并运行 WebAssembly 模块。",
    networkDescription:
      "此 HTML 可下载并运行在线脚本，也可向外部网站发送数据。",
    resourceIssue: (
      reason:
        | "local"
        | "network"
        | "wasm"
        | "policy"
        | "missing"
        | "load"
        | "image"
        | "script",
      resource: string,
    ) =>
      ({
        image: "项目图片未授权、已移除或不可读取",
        script: "脚本错误",
        wasm: "WebAssembly 运行权限未开启",
        local: "本地文件权限未开启",
        network: "联网权限未开启",
        policy: "运行策略已阻止",
        missing: "配套文件缺失或不可读取",
        load: "在线资源加载失败",
      }[reason] +
      " · " +
      resource),
    restart: "重新运行",
    run: "运行",
    opening: "打开中…",
    stop: "停止",
    fullScreen: "全屏",
    exitFullScreen: "退出全屏",
  },
  imageColors: {
    palette: "配色",
    copyColor: (hex: string) => `复制色值 ${hex}`,
    colorCopied: (hex: string) => `色值 ${hex} 已复制`,
    paletteLoading: "正在提取配色…",
    paletteEmpty: "暂无可提取的颜色",
    paletteFailed: "无法读取图片颜色",
  },
  browse: {
    actualSize: "原始尺寸",
    fit: "适应窗口",
    clearFilters: "清除筛选",
    emptyLibrary: "项目中还没有素材，可以把文件拖到画布上。",
    properties: "属性",
    imageProperties: "图片属性",
    noProperties: "暂无图片属性",
    openGrid: "打开画廊",
    backToCanvas: "返回画布",
    backToTop: "回到顶部",
    locateOnCanvas: "在画布中定位",
    grid: "画廊",
    untitled: "图片",
    empty: "项目中还没有图片",
    previewUnavailable: "暂无预览",
    loading: "正在读取图片…",
    loadFailed: "暂时无法读取这张图片",
    retry: "重试",
    zoomOut: "缩小",
    zoomIn: "放大",
  },
  welcome: {
    eyebrow: "本地项目",
    studioTitle: "CoreStudio",
    title: "选择项目开始",
    description:
      "本地优先的富媒体画布，支持图片、流程图、SVG、Markdown 与 HTML 演示，所有素材均保存在项目文件夹中。",
    newProjectHint: "在空文件夹中新建项目和第一张画布",
    openProjectHint: "选择已有的 CoreStudio 项目文件夹",
    recentTitle: "最近项目",
    searchPlaceholder: "搜索项目名称或路径",
    clearSearch: "清除搜索",
    revealFolder: "显示项目文件夹",
    searchEmpty: (query: string) => `没有找到与“${query}”匹配的项目`,
    openBadge: "已打开",
    justNow: "刚刚",
    minutesAgo: (minutes: number) => `${minutes} 分钟前`,
    todayAt: (time: string) => `今天 ${time}`,
    yesterday: "昨天",
    agentActiveTitle: "Agent 正在使用",
    agentWorking: "正在工作",
    agentConnected: "已连接",
    agentReconnecting: "等待重连",
    agentCount: (count: number) => `${count} 个 Agent`,
    endAgentConnection: "结束连接",
    endingAgentConnection: "正在结束…",
    endAgentConnectionHint:
      "结束该会话对 CoreStudio 的访问，保留已保存内容；不会关闭第三方 Agent 软件。",
    endAgentConnectionFailed: "未能结束连接，请重试。",
    openAgentProject: "打开查看",
    projectSelectionTitle: "选择要切换到的项目",
    projectSelectionDescription:
      "当前项目会保留在列表中，请选择另一个可用项目。",
    projectSelectionListTitle: "选择项目",
    projectCurrent: "当前项目",
    projectAvailable: "可切换",
    projectUnavailable: "不可用",
    recentEmptyTitle: "还没有最近项目",
    recentEmptyDescription:
      "手动打开过的项目会显示在这里；Agent 使用中的项目可直接从上方打开。",
    recentLoadingTitle: "正在读取项目列表",
    recentLoadingDescription: "CoreStudio 正在准备最近项目，请稍候。",
    recentLoadFailedTitle: "未能读取项目列表",
    recentLoadFailedDescription:
      "这个列表由正在运行的 CoreStudio 提供。应用已关闭、正在重启，或当前页面连接已过期时，项目就不会显示。",
    recentLoadFailedInstruction:
      "确认 CoreStudio 正在运行，然后重新加载。若刚重启过应用，请从当前画板重新打开“切换项目”。",
    recentReload: "重新加载项目列表",
    projectSelectionEmptyTitle: "没有可切换的项目",
    projectSelectionEmptyDescription:
      "请先在 CoreStudio 中新建或打开另一个项目，再回到这里重新加载。",
    gettingStartedTitle: "三步开始创作",
    gettingStartedDescription: "画布和素材保存在本地项目中。",
    setupProviderTitle: "配置图片生成服务",
    setupProviderDescription: "添加至少一个服务的 API Key，才能生成图片。",
    providerConfigured: "已配置",
    providerNotConfigured: "未配置",
    providerChecking: "检查中",
    configureApiKey: "配置 API Key",
    manageProvider: "管理图片生成服务",
    createFirstProjectTitle: "新建或打开项目",
    createFirstProjectDescription: "项目会在本地保存画板、图片和生成记录。",
    startGeneratingTitle: "添加参考图并开始生成",
    startGeneratingDescription: "把参考图片放到画板，描述想法后即可生成方案。",
    lastOpenedAt: "上次打开",
    sort: "切换项目排序",
    byName: "项目名称",
    view: "切换列表或网格",
    copyPath: "复制项目路径",
    deleteProject: "从最近项目中移除",
    deleteProjectRecordOnly: "仅删除记录",
    revealProjectForManualDelete: "在文件管理器中显示",
    cancelDeleteProject: "取消",
    deleteProjectRecordHint:
      "这只会从项目列表移除记录，不会删除本地项目文件夹。",
    deleteProjectManualHint:
      "如果要真实删除数据，请在文件管理器中手动删除项目文件夹。",
    creating: "创建中...",
    newProject: "新建项目",
    opening: "打开中...",
    openProject: "打开项目",
    removeProjectFailed: "无法从项目列表移除这个项目。",
  },
  toolbar: {
    generateImage: "生成图片",
  },
  generateDialog: {
    eyebrow: "生成图片",
    title: "直接生成到画板",
    close: "关闭",
    promptPlaceholder: "描述你想生成的内容",
    expandedPromptLabel: "展开提示词输入",
    promptInputHint: "Enter 发送，Shift+Enter 换行",
    expandPrompt: "展开输入框",
    collapsePrompt: "收起输入框",
    showComposer: "展开图片生成输入框",
    hideComposer: "隐藏图片生成输入框",
    expandSettings: "展开设置",
    collapseSettings: "收起设置",
    providerWarning: "尚未配置图像生成服务。",
    openApplicationSettings: "打开应用设置",
    provider: "模型服务",
    model: "模型",
    prompt: "提示词",
    negativePrompt: "反向提示词",
    aspectRatio: "比例",
    aspectRatioAuto: "自动（不指定）",
    width: "宽度",
    height: "高度",
    seed: "种子",
    imageCount: "出图数量",
    quality: "质量",
    qualityAuto: "自动",
    qualityLow: "低",
    qualityMedium: "中",
    qualityHigh: "高",
    qualityXHigh: "超高",
    qualityMax: "最高",
    transparentBackground: "透明背景",
    customModel: (label: string) => `自定义：${label}`,
    referenceThumbnail: (label: string) => `${label} 缩略图`,
    pendingReference: (index: number, label: string) =>
      `${index} ${label}，待确认`,
    pendingReferenceThumbnail: (index: number, label: string) =>
      `${index} ${label}待确认缩略图`,
    pendingImage: "图片",
    pendingAnnotatedImage: "标注图",
    pendingCanvasLabel: "生成中",
    failedCanvasLabel: "生成失败",
    referenceTitle: "参考信息",
    referenceToggle: "使用当前选区作为参考",
    referenceRemove: "移除引用",
    referenceLimitReached: "当前模型最多可插入 {count} 张参考图。",
    referenceLimitExceeded:
      "当前模型最多支持 {count} 张参考图，请先删除多余引用。",
    referenceUnsupportedWithInlineReferences:
      "当前模型不支持参考图，请先删除已插入的引用。",
    referenceAutoStatus: "已自动引用当前选区",
    referenceEmpty: "当前没有选中的元素。",
    referenceUnsupported: "这个模型暂时不支持参考图。",
    referenceTextTitle: "选中文字",
    keepOpen: "生成后保持弹窗打开",
    cancel: "取消",
    cancelGeneration: "停止生成",
    generating: "生成中...",
    generate: "开始生成",
    generateCompact: "生成",
  },
  providersDialog: {
    eyebrow: "模型服务",
    title: "自行填写 API Key",
    close: "关闭",
    currentProvider: "当前服务",
    status: "状态",
    apiKey: "API Key",
    keepCurrentKey: "留空则保留当前密钥",
    pasteApiKey: "粘贴 API Key",
    defaultModel: "默认模型",
    saving: "保存中...",
    save: "保存",
    saved: "已保存到本地，密钥不会回显。",
    saveFailed: "保存失败",
  },
  inspector: {
    title: "图片信息",
    sidebarTitle: "检视",
    selectElementHint: "选中元素后可在这里调整样式。",
    sidebarToggle: "侧边栏",
    empty:
      "选中一张 AI 生成图片，或一个生成任务占位框，查看提示词、模型、尺寸和任务状态。",
    generatedImageTitle: "AI 生成图片",
    importedImageTitle: "导入图片",
    coreStudioGenerationByCodex: "CoreStudio 图片生成 · 由 Agent 发起",
    coreStudioGenerationByApp: "CoreStudio 图片生成 · 由 CoreStudio 发起",
    taskTitle: "生成任务",
    taskPending: "生成中",
    taskFailed: "生成失败",
    taskStatusTitle: "生成状态",
    taskStarted: (value: string) => `开始于 ${value}`,
    errorDetails: "错误详情",
    technicalInfo: "技术信息",
    taskStatus: "状态",
    taskStartedAt: "开始时间",
    taskMessage: "当前提示",
    taskRawError: "原始报错",
    taskStack: "调用堆栈",
    source: "来源",
    imageId: "图片 ID",
    assetName: "图片名称",
    rename: "重命名",
    saveName: "保存名称",
    cancelRename: "取消",
    generationInfo: "生成信息",
    assetPath: "文件位置",
    mimeType: "文件类型",
    originalSize: "原始尺寸",
    generationOrigin: "生成来源",
    copyImageId: "复制图片 ID",
    parentImage: "来源图片",
    chainTitle: "编辑链",
    currentImage: "当前图片",
    descendantImages: "后续版本",
    locateImage: "定位到图片",
    locateImageAsset: "在图片资产中显示",
    locateReference: (label: string) => `定位${label}`,
    locatedReferencingResult:
      "这张图片是后续结果的参考图，已定位到引用它的画板图片。",
    missingBoardElement:
      "这张图片记录没有对应画板元素，可以运行项目数据修复补回画布。",
    provider: "模型服务",
    importedProvider: "导入",
    agentProvider: "Agent",
    unrecordedProvider: "未记录",
    detailsTitle: "生成参数",
    model: "模型",
    prompt: "提示词",
    promptReferences: "参考图",
    negativePrompt: "反向提示词",
    seed: "种子",
    size: "尺寸",
    autoAspectRatio: "自动比例",
    createdAt: "创建时间",
    unknownTime: "时间未知",
    emptyValue: "无",
    copyPrompt: "复制提示词",
    copyTaskError: "复制详细报错",
    moreInfo: "更多信息",
    name: "名称",
    format: "格式",
  },
  elementActions: {
    title: "元素编辑",
    finishCrop: "完成裁切",
  },
  clipboard: {
    writeFailed: "复制失败，请检查系统剪贴板权限。",
  },
  startup: {
    eyebrow: "启动诊断",
    heading: "桌面应用未连接",
    description:
      "当前页面没有连接到本地桌面能力，所以不能创建或打开项目。请从 CoreStudio 桌面应用启动。",
    retryInstruction:
      "开发模式下运行 `corepack yarn start:desktop`；正式包请退出后重新打开 CoreStudio。",
    editorLoading: "正在加载画板…",
    agentConnectionEnded: "Agent 连接已结束",
    agentConnectionEndedInstruction:
      "该会话已在 CoreStudio 中结束，已保存内容不受影响。如需继续，请在 Agent 中新建会话并重新连接项目。",
    editorReloadRequired: "画板连接已断开",
    editorReloadInstruction:
      "当前页面闲置时间较长，或 CoreStudio 已重新启动。刷新页面即可恢复连接。",
    editorReloadAction: "刷新页面",
    providerLoadFailed: "桌面连接异常，暂时无法读取模型服务配置。",
    createProjectFailed: "新建项目失败。",
    openProjectFailed: "打开项目失败。",
    importImagesFailed: "导入图片失败。",
    revealProjectFailed: "无法显示项目文件夹。",
    saveProjectFailed: "项目保存失败。",
    saveBeforeOpenFailed: "当前项目未能保存，已停止切换。",
    generateFailed: "生成图片失败。",
  },
  debugError: {
    title: "详细报错",
    view: "查看详细报错",
    close: "关闭",
    copy: "复制详细报错",
    copied: "已复制",
    provider: "模型服务",
    model: "模型",
    occurredAt: "发生时间",
    message: "当前提示",
    raw: "原始报错",
    payload: "请求载荷",
    stack: "调用堆栈",
  },
  generationError: {
    canvasNotReady: "CoreStudio 画板还没有准备好。",
    missingSelectionReference: "当前没有可用的选区参考，请重新选中元素后再试。",
    geminiInvalidKey:
      "Gemini API Key 无效，请在 Google AI Studio 重新生成并保存。",
    geminiNotConfigured: "Gemini API Key 还没配置，请在应用设置中完成配置。",
    zenmuxInsufficientBalance: "ZenMux 余额不足，这个模型需要账户里有正余额。",
    zenmuxInvalidKey:
      "ZenMux API Key 无效，请检查 ZenMux 后台里的 API Key 和账户状态。",
    zenmuxNotConfigured: "ZenMux API Key 还没配置，请在应用设置中完成配置。",
    falInvalidKey: "fal API Key 无效，请检查后重新保存。",
    seedreamApiKeyInvalid:
      "火山方舟 / Seedream API Key 鉴权失败（401）。当前仅支持在火山方舟控制台创建的 API Key Secret，无需填写 API Key ID；主账号密钥列表或 IAM 用户创建的 API Key 暂不支持。",
    seedreamModelNotOpen:
      "火山方舟 / Seedream 模型尚未开通，请先在火山方舟控制台的开通管理中开通当前模型。",
    providerInvalidKey: (provider: string) =>
      `${provider} API Key 无效，请在应用设置中检查后重新保存。`,
    providerNetwork: (provider: string) =>
      `无法连接到 ${provider}，请检查服务地址和网络。`,
    modelNotFound: (provider: string) =>
      `${provider} 找不到当前模型，请在应用设置中检查模型 ID。`,
    unsupportedParameters:
      "当前模型不支持这些生成参数，请调整尺寸、数量或参考图后重试。",
  },
  about: {
    title: `关于 ${DESKTOP_APP_NAME}`,
    close: "关闭",
    closeLabel: "关闭关于页面",
    versionLabel: "版本",
    versionUnknown: "未知",
    description:
      "本地优先的工业设计 AI 画板，用来整理参考、生成方案和沉淀设计过程。",
  },
  menu: {
    currentProject: (name: string) => `当前项目：${name}`,
    file: "文件",
    newProject: "新建项目",
    openProject: "打开项目",
    exportImage: "导出图片…",
    switchProject: "切换项目...",
    boardLinkInstruction: "请在 Agent 中打开并连接这个 CoreStudio 画布：",
    boardLinkInstructionCopied: "画布链接指令已复制，可直接粘贴并发送给 Agent",
    boardAddressUnavailable:
      "当前无法生成画布地址，请确认 Agent Bridge 已开启。",
    openProjectSafe: "安全模式打开项目",
    recentProjects: "最近项目",
    version: "版本",
    projectMaintenance: "项目维护",
    inspectProjectHealth: "检查当前项目健康",
    repairProjectThumbnails: "修复当前项目数据",
    cleanProjectCache: "清理当前项目缓存",
    importImages: "导入图片",
    revealProject: "显示项目文件夹",
    generate: "生成",
    generateImage: "生成图片",
    providers: "模型服务",
    edit: "编辑",
    undo: "撤销",
    redo: "重做",
    cut: "剪切",
    copy: "复制",
    paste: "粘贴",
    selectAll: "全选",
    settings: "设置",
    appSettings: "应用设置",
    aboutAndUpdates: "关于与更新",
    quit: `退出 ${DESKTOP_APP_NAME}`,
  },
  applicationSettings: {
    advanced: "高级设置",
    title: "应用设置",
    close: "关闭",
    categoriesLabel: "设置分类",
    general: "通用",
    imageGeneration: "图片集成",
    agentIntegration: "Agent 集成",
    experimental: "实验性功能",
    about: "关于",
    language: "语言",
    languageDescription: "设置 CoreStudio 和画板界面使用的语言。",
    languageSystem: "跟随系统",
    languageChinese: "简体中文",
    languageEnglish: "English",
    appearance: "外观主题",
    appearanceDescription: "切换 CoreStudio 界面的浅色或深色主题。",
    themeLight: "浅色",
    themeDark: "深色",
    inputDevice: "输入设备",
    inputDeviceDescription: "控制双指滑动或鼠标滚轮是平移画布还是缩放画布。",
    inputDeviceAuto: "自动检测",
    inputDeviceTrackpad: "触控板",
    inputDeviceMouse: "鼠标",
    trackpadZoomSpeed: "触控板缩放速度",
    trackpadZoomSpeedDescription:
      "调整双指捏合画布时的缩放响应，修改后立即生效。",
    trackpadZoomSpeedSlowest: "慢",
    trackpadZoomSpeedSlow: "较慢",
    trackpadZoomSpeedStandard: "标准",
    trackpadZoomSpeedFast: "较快",
    trackpadZoomSpeedFastest: "快",
    discardTitle: "放弃未保存的修改？",
    discardDescription: "当前页面的修改还没有保存。",
    continueEditing: "继续编辑",
    discardChanges: "放弃修改",
    aboutPage: {
      version: "版本",
      repository: "代码仓库",
      dependencies: "主要开源依赖",
      dependenciesDescription: "以下版本来自当前构建配置，随应用升级同步更新。",
      update: {
        indicator: "有可用更新",
        title: "版本更新",
        description: "静默检查最新稳定版；下载和安装仍由你决定。",
        check: "检查更新",
        checking: "正在检查…",
        availableTitle: (version: string) => `CoreStudio ${version} 可以更新`,
        availableDescription: (version: string) =>
          `你正在使用 CoreStudio ${version}。新版本已经发布。`,
        incompatibleTitle: (version: string) => `CoreStudio ${version} 已发布`,
        incompatibleDescription: (systemVersion: string) =>
          `此版本需要 macOS ${systemVersion} 或更高版本。`,
        upToDate: "当前已是最新版本",
        failureTitle: "暂时无法检查更新",
        failureDescriptions: {
          network: "无法连接更新服务，请检查网络连接或代理设置后重试。",
          timeout: "更新服务响应超时，请稍后重试。",
          serviceNotConfigured: "更新服务尚未正确部署，请稍后重试。",
          serviceUnavailable: "更新服务暂时不可用，请稍后重试。",
          serviceError: "更新服务返回异常，请稍后重试。",
          invalidResponse: "更新信息暂时无法识别，请稍后重试。",
          unsupported: "当前版本暂不支持检查更新。",
          unknown: "检查更新时发生未知错误，请稍后重试。",
        },
        openDownload: "前往下载",
        viewNotes: "查看更新说明",
      },
    },
    imageGenerationPage: {
      composerVisibilityTitle: "启用内置生成",
      composerVisibilityLabel: "启用内置生成",
      composerVisibilitySaveFailed: "无法保存内置生成设置。",
      servicesTitle: "图片来源",
      secondarySettingsLabel: "其他设置",
      addService: "添加来源",
      back: "← 返回图片集成",
      selectProvider: "选择图片来源",
      selectProviderDescription: "选择后填写该来源需要的参数。",
      addProvider: (label: string) => `添加 ${label}`,
      compatibleProviderDescription: "连接兼容 OpenAI Images 的服务",
      builtInProviderDescription: "使用 CoreStudio 内置适配",
      editProvider: (label: string) => `编辑 ${label}`,
      defaultStatus: "默认",
      emptyTitle: "尚未添加图片来源",
      emptyDescription: "添加来源后，就可以从画布直接生成图片。",
      catalogTitle: "模型目录",
      catalogPublishedAt: (date: string) => `更新于 ${date}`,
      catalogBuiltin: "内置目录",
      catalogRepositoryAction: "更新来源",
      catalogOpenRepository: "打开模型目录更新仓库",
      catalogCheck: "检查更新",
      catalogUpdating: "检查中…",
      catalogUpdated: "已更新",
      catalogUpdateFailed: "模型目录更新失败",
      catalogUpdateUnsupported: "当前版本暂不支持更新模型目录。",
    },
    providerEditor: {
      description: "配置凭证和画布中可以使用的模型。",
      serviceName: "服务名称",
      keepCurrentKey: "留空以保留当前 Key",
      pasteApiKey: "粘贴 API Key",
      apiKeySecret: "API Key Secret",
      seedreamApiKeySources:
        "仅支持在火山方舟控制台创建的 API Key Secret，无需填写 API Key ID。主账号密钥列表或 IAM 用户创建的 API Key 暂不支持。",
      seedreamSetup: {
        apiKeyAction: "获取 API Key",
        apiKeyActionLabel: "获取 API Key（将在浏览器打开）",
        apiKeyHint:
          "仅支持在火山方舟控制台创建的 API Key Secret，不要填写 API Key ID；主账号密钥列表或 IAM 用户创建的 API Key 暂不支持。已配置时可留空以保留当前 Key。",
        modelAction: "开通或管理模型",
        modelActionLabel: "开通或管理模型（将在浏览器打开）",
        modelHint:
          "所选模型需要先在火山方舟开通；请前往“开通管理 → 视觉模型”。控制台可能要求完成跨服务授权并接受模型协议。",
        documentationAction: "查看官方接入文档",
        documentationActionLabel: "查看官方接入文档（将在浏览器打开）",
        failedTitle: "验证失败",
        failedDescription:
          "请根据最近错误检查 API Key Secret 和模型开通状态，修改并保存后重新验证。",
        lastCheckedAt: (value: string) => `最近验证：${value}`,
      },
      modelId: "模型 ID",
      modelUsage: "模型用法",
      capabilityPending: "填写模型 ID 后自动识别",
      capabilityAutoStatus: "已根据模型 ID 自动识别",
      capabilityManualStatus: "已手动调整",
      adjustCapabilities: "手动调整",
      restoreAutomaticCapabilities: "恢复自动识别",
      supportsReferenceImages: "支持参考图",
      sizeControl: "尺寸控制",
      aspectRatioSize: "按比例控制尺寸",
      exactSize: "按宽高控制尺寸",
      supportsSeed: "支持种子参数",
      supportsImageCount: "支持批量生成",
      capabilitySummary: {
        referenceImages: "支持参考图",
        textOnly: "仅文字生成",
        aspectRatio: "按比例控制尺寸",
        exactSize: "按宽高控制尺寸",
        seed: "支持种子参数",
        imageCount: "支持批量生成",
      },
      defaultModel: "默认模型",
      advancedSettings: "高级设置",
      advancedSettingsDescription: "添加自定义模型（可选）",
      customModelCount: (count: number) => `已添加 ${count} 个自定义模型`,
      customModels: "自定义模型",
      remove: "移除",
      removeModel: (name: string) => `移除模型 ${name}`,
      displayName: "显示名称",
      adapterType: "接口类型",
      addCustomModel: "添加自定义模型",
      discardDraft: "撤销修改",
      saved: "已保存",
      saveFailed: "保存失败",
      deleteConfirmation: (name: string) =>
        `删除 ${name} 配置？删除后，它将不再出现在画布的服务商列表中。`,
      deleteService: "删除服务",
      saving: "保存中...",
      save: "保存",
      saveConfiguration: "保存配置",
      adapters: {
        "gemini-generate-content": "Gemini 官方接口",
        "zenmux-vertex-generate-content": "ZenMux Vertex：Gemini / Nano Banana",
        "zenmux-vertex-gpt-image": "ZenMux Vertex：图片 API",
        "zenmux-openai-images": "ZenMux OpenAI：图片 API",
        "fal-image": "fal.ai 生图接口",
        "jimeng-image": "火山方舟 Seedream 接口",
        "openai-images": "OpenAI Images 接口",
        "openrouter-chat-image": "OpenRouter Chat 图像接口",
      },
    },
    agentPage: {
      description: "在对话中打开画布，让 Agent 把成果放到当前项目。",
      refresh: "重新检测",
      loading: "正在检测 Agent 集成...",
      detectionFailed: "无法完成检测",
      readStatusFailed: "无法读取本机集成状态",
      installOnDevice: "本机安装",
      repairWithAgent: "遇到问题时交给 Agent",
      stateTitle: {
        install: "尚未安装",
        update: "有可用更新",
        repair: "安装不完整",
        ready: "已安装",
        error: "无法完成检测",
      },
      copyToAgent: "复制给 Agent",
      installAction: {
        install: "安装 Agent 集成",
        update: "更新 Agent 集成",
        repair: "修复 Agent 集成",
        ready: "重新安装",
        error: "重新安装",
      },
      installing: "正在安装...",
      installFailed: "Agent 集成安装失败",
      removeAction: "移除 Agent 集成",
      removing: "正在移除...",
      removeFailed: "Agent 集成移除失败",
      removeDescription: "移除通用 Skill 和旧安装链接，保留 CLI。",
      projectNeeded: "请先打开项目",
      connected: "已有 Agent 连接当前项目",
      disconnected: "当前项目暂无 Agent 连接",
      copied: "已复制",
      environmentChecks: "环境检测",
      environmentChecksDescription:
        "检查本机 CLI、Skill 文件和版本记录，不代表当前 Agent 任务已经连接。",
      checkStatus: {
        ready: "正常",
        missing: "缺失",
        outdated: "需要更新",
        broken: "需要修复",
      },
      checkLabel: {
        cli: "CoreStudio CLI",
        skill: "CoreStudio Skill",
        compatibility: "集成兼容性",
      },
      checkDetail: {
        cliReady: (executablePath: string) => `可执行：${executablePath}`,
        cliMissing: (executablePath: string) =>
          `未找到可执行文件：${executablePath}`,
        skillReady: "已找到 Agent 的 CoreStudio Skill 文件；新建任务后加载",
        skillMissing: "Agent Skill 尚未安装",
        compatibilityReady: (integrationVersion: string) =>
          `集成 ${integrationVersion}，支持发现本机 CoreStudio 会话`,
        compatibilityOutdated: (
          installedVersion: string,
          integrationVersion: string,
        ) => `已安装集成 ${installedVersion}，当前需要 ${integrationVersion}`,
        compatibilityBroken: "安装记录不完整或无法读取",
        compatibilityMissing: "尚未找到集成安装记录",
        unknownVersion: "未知版本",
      },
      agentPermissions: "Agent 权限",
      imageGenerationPermissionTitle: "允许 Agent 使用 CoreStudio 图片生成",
      imageGenerationPermissionDescription:
        "开启后，所有已连接任务都可使用选定的图片服务，生成会消耗服务商额度。",
      imageGenerationPermissionLabel: "允许 Agent 使用 CoreStudio 图片生成",
      imageGenerationPermissionSaveFailed: "无法保存 Agent 图片生成权限",
      imageGenerationNotConfigured:
        "尚未配置图片生成服务。开启权限后仍需前往“图片集成”配置并选定服务和模型。",
      openImageIntegrations: "前往图片集成",
      bridgeDisabledPermissionNote: "权限已保存，开启 Agent Bridge 后生效。",

      copyMcp: "复制 MCP 配置",
      copySkill: "复制 Skill 路径",
    },
  },
  agentUi: {
    conversationTitle: "Agent 对话",
    currentConversation: "当前对话",
    imageAssetsTitle: "图片资产",
    imageAssetsList: "图片资产列表",
    imageAssetSearch: "搜索图片资产",
    imageAssetFilter: "按类型筛选图片资产",
    imageAssetFilterAll: "全部",
    imageAssetFilterGenerated: "生成",
    imageAssetFilterImported: "导入",
    imageAsset: {
      imported: "导入图片",
      untitledGenerated: "未命名生成",
      agentGenerated: "Agent 生成图片",
      coreStudioGenerated: "CoreStudio 生成图片",
      onBoard: "画布中",
      reference: "参考图",
      unused: "未使用",
    },
    integration: {
      status: {
        disabled: "Agent 集成已关闭",
        connected: "Agent 已连接",
        waitingProject: "Agent 集成已开启",
        unready: "Agent 未就绪",
      },
      badge: {
        disabled: "关闭",
        connected: "在线",
        waitingProject: "等待项目",
        unready: "未连接",
      },
      collaboration: {
        disabledStatus: "尚未开启",
        disabledDescription:
          "开启后，可在 Agent 中查看当前画布并安全写回结果。",
        readyStatus: "已可用",
        readyDescription: "Agent 可以访问当前项目。",
        waitingProjectStatus: "请先打开项目",
        waitingProjectDescription:
          "连接已经开启，打开项目后即可在 Agent 中使用。",
        unavailableStatus: "暂不可用",
        unavailableDescription: "连接尚未就绪，请稍后重试或查看连接详情。",
      },
      bridgeNotStarted: "未启动",
      bridgeStarted: "本地桥已启动",
      cliDiscoverable: "可自动发现当前会话",
      cliEnableToDiscover: "开启连接后可发现",
      boardLinkReady: "可复制 Board 链接",
      boardLinkWaiting: "等待 Board 链接",
      boardLinkNotReady: "Agent Board 链接尚未就绪。",
      boardLinkCopied: "Agent Board 链接已复制。",
      cliEnvironmentNotReady:
        "CLI 环境变量尚未就绪，请先开启 Agent 集成并打开项目。",
      cliEnvironmentCopied: "CLI 环境变量已复制。",
      startup: {
        connecting: "正在连接桌面端",
        disconnected: "桌面端未连接",
        connectionDescription:
          "请确认 CoreStudio 桌面端仍在运行，然后刷新连接状态。",
        refresh: "刷新连接状态",
        openingProject: "正在进入桌面端当前项目",
        currentProject: (name: string) => `当前项目：${name}`,
        loadingProject: "已确认本地桥连接，正在读取桌面端当前项目。",
        reloadBoard: "重新加载当前画板",
      },
      composer: {
        unavailable: "Agent 暂不可用",
        enableFirst: "Agent 暂不可用",
        taskRunning: "当前任务处理中",
        unavailableSentence: "Agent 暂不可用。",
        enableFirstSentence: "Agent 暂不可用。",
      },
    },
  },
  agentBoard: {
    showArtifact: "查看新产物",
    showArtifactWithTask: (taskName: string) => `查看新产物 · ${taskName}`,
    showArtifacts: (count: number, taskName?: string) =>
      taskName ? `查看 ${count} 个新产物 · ${taskName}` : `查看 ${count} 个新产物`,
    dismissArtifact: "忽略本次投递提示",
    materials: {
      title: "素材与目录",
      canvasTab: "画布素材",
      linkedTab: "关联目录",
      searchPlaceholder: "搜索画布或目录文件…",
      refresh: "刷新目录",
      emptyCanvas: "画布上暂无素材",
      emptyCanvasFiltered: "没有匹配的画布素材",
      emptyLinked: "暂无关联目录",
      emptyLinkedHint: "可在桌面端添加素材目录，拖入画布时会复制所选文件。",
      emptyLinkedFiles: "该目录下暂无可放置的文件",
      placeAction: "放上画布",
      placing: "放置中…",
      placedNotice: (name: string) => `已将「${name}」作为独立副本放上画布`,
      unsupportedType: "仅桌面端支持",
      quickLook: "全屏预览",
      locate: "定位到画布",
      loadError: "无法读取关联目录",
      imageBadge: "图片",
      htmlBadge: "HTML",
      markdownBadge: "MD",
      fileBadge: "文件",
    },
    connectionClaim: {
      title: "画布正在等待连接 Agent",
      targetProjectLabel: "即将连接的项目",
      returnToProjectSelection: "返回选择项目",
      currentStateTitle: "当前状态",
      currentStateDescription:
        "CoreStudio 和项目已经就绪，但这个画布页面尚未连接到本地 Agent 对话，因此暂时无法进入画布。",
      nextStepTitle: "你需要做什么",
      nextStepDescription:
        "点击下方按钮复制连接指令，然后返回你希望使用这个画布的本地 Agent 对话，粘贴并发送。",
      completionTitle: "完成后",
      completionDescription:
        "Agent 会连接这个画布。连接成功后，本页面将自动进入可编辑画布，无需刷新或重新打开。",
      copyAction: "复制连接指令",
      copying: "正在复制…",
      copySucceeded: "连接指令已复制。现在请返回本地 Agent，粘贴并发送。",
      copyFailed: "复制失败，请重试。",
      clipboardInstruction:
        "请连接这个 CoreStudio 画布，完成后确认页面已进入可编辑状态。",
    },
    errors: {
      missingConfig: "Agent Board 链接缺少 bridge 或 projectToken。",
      unrecognizedBridgeData: "Agent Bridge 返回了无法识别的数据。",
      refreshFailed: "Agent Board 刷新失败。",
    },
    expiredConnectionTitle: "这个内置画布连接已失效",
    expiredConnectionDescription:
      "CoreStudio 重新启动或切换项目后，之前的画布链接不能继续使用。请回到当前本地 Agent 对话，重新打开 CoreStudio Agent Board。",
    missingConnectionTitle: "缺少连接信息",
    missingConnectionDescription:
      "请从 CoreStudio 桌面端复制 Agent Board 链接，再在当前 Agent 可用的浏览器中打开。",
    defaultTitle: "CoreStudio Agent Board",
    description:
      "在本地 Agent 可用的浏览器中查看当前 CoreStudio 画板；写回通过 Local Bridge 完成。",
    loadingBuiltInTitle: "正在载入内置画板",
    loadingBuiltInDescription: "请稍等，CoreStudio 正在准备 Agent Board。",
    refreshing: "刷新中",
    refresh: "刷新",
    loadingBoard: "正在载入画板",
    waitingForBoard: "等待当前项目画板",
    boardStatus: "画板状态",
    currentProject: "当前项目",
    noProject: "未打开项目",
    boardSyncedAt: (time: string) => `Board 同步于 ${time}`,
    boardSummary: "画板摘要",
    elements: "元素",
    images: "图片",
    text: "文字",
    selection: "选区",
    selectedCount: (count: number) => `${count} 个`,
    noSelection: "无",
    imageLoading: "图片加载",
    missingImages: (count: number) => `${count} 张图片未载入`,
    missingImagesDescription: "可刷新状态，或在桌面端确认项目资源是否完整。",
    selectionContext: {
      label: "当前画布选区",
      empty: "未选择画布元素",
      previews: "选中元素预览",
      imagePreview: (index: number) => `图片 ${index}`,
      imagePlaceholder: "图",
      textIndicator: (count: number) => `${count} 段文字`,
      shapeIndicator: (count: number) => `${count} 个图形`,
      snapshotInstruction: "请使用 CoreStudio Skill 处理以下固定画布选区引用。",
      copyReference: "复制引用",
      clearSelection: "清除选择",
      copySucceeded: "已复制，粘贴到 Agent 输入框即可使用",
      copyFailed: "复制失败，请重试",
      imageSummary: (count: number) => `${count} 张图片`,
      textSummary: (count: number) => `${count} 段文字`,
      shapeSummary: (count: number) => `${count} 个图形`,
      mixedSummary: ({
        elements,
        images,
        text,
        shapes,
      }: {
        elements: number;
        images: number;
        text: number;
        shapes: number;
      }) =>
        [
          `${elements} 个元素`,
          images ? `${images} 图片` : null,
          text ? `${text} 文字` : null,
          shapes ? `${shapes} 图形` : null,
        ]
          .filter(Boolean)
          .join(" · "),
    },
  },
  sideDock: {
    close: (title: string) => `关闭${title}`,
  },
  selectionReference: {
    text: "文本",
    textLabel: (text: string) => `文本：${text}`,
    image: "图片",
    element: "元素",
    shapes: {
      rectangle: "矩形",
      diamond: "菱形",
      ellipse: "椭圆",
      arrow: "箭头",
      line: "线条",
      freedraw: "手绘",
      frame: "画框",
      embeddable: "嵌入",
    },
  },
  helpers: {
    referenceSummary: (elementCount: number, textCount: number) =>
      textCount
        ? `当前已选 ${elementCount} 个元素，包含 ${textCount} 段文字。`
        : `当前已选 ${elementCount} 个元素。`,
    referenceInlineStatus: (enabled: boolean, elementCount: number) =>
      enabled ? `已引用：${elementCount}` : `已选择：${elementCount}`,
    customModelPlaceholder: {
      gemini: "例如 gemini-next-image-preview",
      zenmux: "例如 google/gemini-next-image-preview",
      fal: "例如 fal-ai/flux-pro-next",
      jimeng: "例如 doubao-seedream-next",
      openai: "例如 gpt-image-next",
      openrouter: "例如 google/gemini-next-image-preview",
      "openai-compatible": "例如 vendor/image-model",
    },
    imageSource: {
      generated: "AI 生成",
      imported: "导入",
    },
    imageGenerationOrigin: {
      corestudio: "CoreStudio 生成",
      "agent-board": "Agent",
    },
    providerStatus: {
      success: "已连接",
      error: "连接失败",
      unknown: "已保存，待验证",
      notConfigured: "未配置",
    },
  },
  projectDataReport: {
    confirmImage: "接纳这张图片",
    confirmingImage: "正在接纳…",
    title: {
      checkAndRepair: "数据检查与修复详情",
      repair: "数据修复详情",
      check: "数据检查详情",
    },
    close: "关闭",
    severity: {
      error: "错误",
      warning: "警告",
      info: "提示",
    },
    resolution: {
      repairable: "可修复",
      manual: "需手动",
      info: "说明",
    },
    summary: {
      repairable: "可修复项",
      projectCounts: (
        imageRecordCount: number,
        generatedImageRecordCount: number,
        sceneImageFileCount: number,
      ) =>
        `当前项目共有 ${imageRecordCount} 条图片记录，其中 ${generatedImageRecordCount} 条生成记录，画板中引用了 ${sceneImageFileCount} 张图片。`,
    },
    recordState: {
      title: "图片状态",
      description: "图片状态按项目资产、画板元素和生成记录之间的关系计算。",
      onBoard: "已在画板",
      repairable: "可通过修复处理",
      manual: "需要手动确认",
    },
    repairResult: {
      title: "上次修复结果",
      description: "修复过程只在详情中展示具体原因，完成提示保持简洁。",
      rebuiltCache: "重建缓存",
      skipped: "跳过",
      failed: "失败",
      restoredToBoard: "补回画板",
      repairedSources: (count: number) => `补全来源：${count} 条`,
      notRestoredToBoard: (count: number) => `未补回画板：${count} 张`,
      backup: (path: string) => `备份：${path}`,
      failedDetails: "修复失败",
      skippedDetails: "跳过说明",
      detailDescription: "这里列出项目数据修复过程中需要关注的图片。",
    },
    count: {
      items: (count: number) => `${count} 项`,
      repairable: (count: number) => `${count} 项可修复`,
      manual: (count: number) => `${count} 项需手动`,
      info: (count: number) => `${count} 条说明`,
    },
    fields: {
      type: (value: string) => `类型: ${value}`,
      path: (value: string) => `路径: ${value}`,
      reason: (value: string) => `原因: ${value}`,
      nextStep: (value: string) => `下一步: ${value}`,
      resolution: (label: string, summary: string) => `${label}：${summary}`,
    },
    fallbackResolution: {
      repairable: "可修复：项目数据修复会尝试处理。",
      manual: "需手动：请根据上方建议确认。",
    },
    healthy: "没有发现需要处理的问题。",
    issueMeta: {
      "scene-parse-failed": {
        title: "画板文件无法解析",
        description: "scene.excalidraw.json 不是有效的画板数据。",
        suggestion: "需要从备份或历史版本恢复画板文件。",
      },
      "missing-image-record": {
        title: "画板图片缺少索引记录",
        description:
          "画布上有图片元素，但 image-records.json 里找不到对应记录。",
        suggestion: "需要补索引或重新导入这张图片。",
      },
      "missing-asset-file": {
        title: "图片原始文件缺失",
        description: "索引记录还在，但 assets 里的原始图片文件已经找不到。",
        suggestion: "需要从备份恢复原始图片，或删除对应记录。",
      },
      "missing-thumbnail-cache": {
        title: "图片缓存待重建",
        description: "原始图片存在，但用于快速打开项目的显示缓存不完整。",
        suggestion: "运行项目数据修复会重建这部分缓存。",
      },
      "missing-preview-cache": {
        title: "预览缓存尚未生成",
        description: "高清预览缓存还没有生成，不影响项目数据完整性。",
        suggestion: "通常无需手动处理。",
      },
      "orphan-image-record": {
        title: "项目图片未显示在画板",
        description: "图片记录和资产文件存在，但当前画板没有对应图片元素。",
        suggestion: "运行项目数据修复会把可读取的图片放回画板。",
      },
      "orphan-generated-record": {
        title: "生成图未显示在画板",
        description:
          "生成图的资产和记录存在，但当前画板没有对应图片元素，所以从生成记录列表点击时可能无法定位。",
        suggestion: "运行项目数据修复会把可读取的生成图放回画板。",
      },
      "incomplete-generation-record": {
        title: "生成记录元数据不完整",
        description:
          "生成图缺少来源字段。提示词允许为空，但来源不能为空，否则后续无法判断它来自 CoreStudio 还是 Agent。",
        suggestion:
          "修复项目时会把这类记录补为 CoreStudio 来源。保存前会校验新记录并拒绝不完整数据。",
      },
      "broken-parent-link": {
        title: "图片编辑链前序缺失",
        description: "一张图片记录指向了不存在的父图片。",
        suggestion: "需要恢复父图片记录，或清理这条链路关系。",
      },
      "broken-prompt-reference": {
        title: "提示词引用缺少索引记录",
        description:
          "生成记录里引用的参考图片，在 image-records.json 中不存在。",
        suggestion: "需要恢复参考图片索引，或清理这条引用。",
      },
      "inconsistent-provenance": {
        title: "图片来源记录不一致",
        description: "图片类型与生成来源字段相互矛盾。",
        suggestion:
          "可确定的旧数据会在项目修复时规范化，其余记录需要手动检查。",
      },
      "record-key-mismatch": {
        title: "图片记录 ID 不一致",
        description: "image-records.json 的记录键与记录内 fileId 不一致。",
        suggestion: "记录已被隔离，请核对原始记录后手动修复。",
      },
      "invalid-record-field": {
        title: "图片记录字段无效",
        description: "图片记录包含无法安全用于界面的字段。",
        suggestion: "原始记录和资产仍然保留，请核对健康报告中的具体原因。",
      },
      "invalid-provider-metadata": {
        title: "模型服务字段无效",
        description: "图片记录的 provider 不是有效的非空字符串。",
        suggestion: "运行时已忽略该字段；需要时可手动修正原始记录。",
      },
      "external-image-intake": {
        title: "外部图片待接纳",
        description: "发现外部图片或未完成的接纳任务。",
        suggestion: "通过图片接纳入口检查、重试或确认来源。",
      },
      "changed-original-file": {
        title: "原图无法验证",
        description: "原图内容、路径或访问权限已改变。",
        suggestion: "恢复原图或明确重新接纳，不使用旧缓存代替原图。",
      },
      "invalid-writeback-journal": {
        title: "图片写回事务日志损坏",
        description: "未完成的图片写回事务日志无法安全解析。",
        suggestion:
          "原日志和图片资产已保留。检查日志并确认事务状态前，不要继续写入同一项目。",
      },
    },
    groups: {
      "project-file": {
        title: "项目画板文件异常",
        description:
          "项目画板文件本身无法被正常解析，画布内容可能无法完整读取。",
        suggestion: "需要从备份或历史版本恢复画板文件，再重新检查项目数据。",
      },
      "missing-file": {
        title: "图片文件缺失",
        description: "项目记录仍然存在，但本地图片文件已经找不到。",
        suggestion: "需要从备份恢复原始图片，或确认后清理对应记录。",
      },
      "missing-board-element": {
        title: "画板缺少图片元素",
        description:
          "图片资产和记录存在，但当前画板没有对应图片元素，所以列表点击时可能无法定位。",
        suggestion: "运行项目数据修复会把可读取的图片补回画板。",
      },
      "record-metadata": {
        title: "记录元数据不完整",
        description:
          "图片记录、生成记录或引用关系缺少必要信息，后续可能无法判断来源或上下文。",
        suggestion:
          "能自动补齐的旧记录会通过项目数据修复处理；无法确认的关系需要手动检查。",
      },
      "display-cache": {
        title: "显示缓存需要处理",
        description: "原始图片仍在，但缩略图或预览缓存不完整。",
        suggestion: "运行项目数据修复会重建可恢复的显示缓存。",
      },
    },
    repairReasons: {
      "record-missing": "缺少图片记录",
      "thumbnail-not-needed": "无需处理",
      "thumbnail-cache-exists": "缓存已存在",
      "thumbnail-source-unreadable": "原图无法读取",
      "thumbnail-rebuild-failed": "显示缓存未完成",
      "board-restore-failed": "画板补回失败",
    },
    repairNextActions: {
      "record-missing":
        "这张图片缺少项目索引记录；请确认原始文件是否仍需要保留，必要时重新导入。",
      "thumbnail-not-needed": "不用处理这张图片；它不需要额外显示缓存。",
      "thumbnail-cache-exists": "不用处理这张图片；显示缓存已经存在。",
      "thumbnail-source-unreadable":
        "原始图片文件无法读取；请从备份恢复文件，或重新导入这张图片。",
      "thumbnail-rebuild-failed":
        "原图仍可在画布中正常使用；可稍后重试缓存修复，无需重新导入图片。",
      "board-restore-failed":
        "请确认原始图片文件仍在项目 assets 中；恢复文件后再重新运行项目数据修复。",
    },
  },
  projectRepair: {
    viewDetails: "查看详情",
    thumbnailRepairing: (count: number) => `正在修复 ${count} 个图片资源`,
    thumbnailUnavailable: (count: number) => `${count} 个图片资源暂时不可用`,
    noProject: "请先打开一个项目。",
    noImages: "当前项目没有需要处理的图片资源。",
    healthCheckFailed: "当前项目健康检查失败。",
    healthChecking: "正在检查项目数据",
    healthHealthy: (imageCount: number, generationRecordCount = 0) =>
      generationRecordCount
        ? `项目检查完成：${imageCount} 张图片资源、${generationRecordCount} 条生成记录与画板一致。`
        : `项目检查完成：${imageCount} 张图片资源与画板一致。`,
    healthHasInfo: (infoCount: number) =>
      `项目检查完成：没有错误或警告，另有 ${infoCount} 条说明可查看。`,
    healthNeedsRepair: (
      errorCount: number,
      warningCount: number,
      repairableCount: number,
    ) =>
      `项目检查完成：发现 ${errorCount} 个错误、${warningCount} 个警告，其中 ${repairableCount} 项可通过项目数据修复处理。`,
    thumbnailsFailed: "项目数据修复未完成。",
    cacheCleanFailed: "当前项目缓存清理失败。",
    cacheCleaned: (removedCount: number, removedBytes: number) =>
      removedCount
        ? `项目缓存清理完成：删除 ${removedCount} 个缓存文件，释放 ${formatFileSize(
            removedBytes,
          )}。`
        : "项目缓存清理完成：没有需要删除的缓存文件。",
    safeModeOpened: "已用安全模式打开项目，已暂停缓存加载和后台数据修复。",
    thumbnailsRepaired: (
      _generatedCount: number,
      _skippedCount: number,
      failedCount: number,
      _backupPath?: string | null,
      _repairedGenerationRecordCount = 0,
      _restoredImageRecordCount = 0,
      skippedImageRecordCount = 0,
    ) =>
      failedCount || skippedImageRecordCount
        ? "项目数据修复完成，部分图片需要再确认。"
        : "项目数据修复完成。",
  },
  agentBoardSave: {
    syncing: "正在同步画布修改…",
    pending: "已同步，正在写入项目…",
    saved: "画布修改已保存",
    error: "画布修改保存失败",
  },
  projectRenderBoundary: {
    title: "项目界面加载失败",
    unknownError: "发生了未知错误。",
    backToProjectList: "返回项目列表",
  },
} as const;

type WidenCopy<T> = T extends (...args: infer Args) => unknown
  ? (...args: Args) => string
  : T extends string
  ? string
  : T extends object
  ? { readonly [Key in keyof T]: WidenCopy<T[Key]> }
  : T;

export type DesktopCopy = WidenCopy<typeof zhCnCopy>;

const desktopCopies: Record<DesktopLocale, DesktopCopy> = {
  "zh-CN": zhCnCopy,
  en: enCopy,
};

export let copy: DesktopCopy = zhCnCopy;

export const getDesktopCopy = (locale: DesktopLocale): DesktopCopy =>
  desktopCopies[locale];

export const setActiveDesktopLocale = (locale: DesktopLocale) => {
  DESKTOP_LANG_CODE = locale;
  copy = getDesktopCopy(locale);
};

export const getReferenceSummaryText = (
  elementCount: number,
  textCount: number,
) => copy.helpers.referenceSummary(elementCount, textCount);

export const getReferenceInlineStatusText = (
  enabled: boolean,
  elementCount: number,
) => copy.helpers.referenceInlineStatus(enabled, elementCount);

export const getCustomModelPlaceholder = (provider: ProviderId) =>
  copy.helpers.customModelPlaceholder[provider];

export const getImageSourceLabel = (sourceType: ImageSourceType) =>
  copy.helpers.imageSource[sourceType];

export const getImageGenerationOriginLabel = (
  origin: ImageGenerationOrigin | undefined,
) => (origin ? copy.helpers.imageGenerationOrigin[origin] : null);

export const getProviderStatusLabel = (
  settings: PublicProviderSettings[ProviderId] | undefined,
) => {
  if (!settings?.isConfigured) {
    return copy.helpers.providerStatus.notConfigured;
  }

  return copy.helpers.providerStatus[settings.lastStatus || "unknown"];
};

export const getOptionalText = (value?: string | number | null) => {
  if (value === null || value === undefined || value === "") {
    return copy.inspector.emptyValue;
  }

  return String(value);
};
