// 自动生成，请修改 docs/agent-integration/content.mjs。
export const INSTALL_COMMAND = '/bin/bash "/Applications/CoreStudio.app/Contents/Resources/agent-integration/setup.sh"';
export const INSTALL_NOTES = {en:"These instructions require integration 3.0 or later (check corestudio --version --json). For stdio MCP, configure the absolute path to corestudio and the single argument mcp. If your client does not scan the shared Skill directory, import the Skill path shown in Settings.", "zh-CN":"此流程适用于集成 3.0 及以上版本，可用 corestudio --version --json 查看。本地 MCP 配置使用 corestudio 的绝对路径，启动参数为 mcp。客户端未扫描通用目录时，可从设置复制 Skill 路径并导入。"};
export const CONTENT_REVISION = "20261205-1";
export const LOCALES = ["en","zh-CN"];
const REPOSITORY_BASE = "https://github.com/walnut-a/CoreStudio/blob/main/";
const SITE_BASE = "https://getcorestudio.com";

const SOURCE_URL = `${REPOSITORY_BASE}excalidraw/apps/image-board-desktop/docs/agent-integration-user-guide.md`;
const CLI_CONTRACT_URL = `${REPOSITORY_BASE}excalidraw/apps/image-board-desktop/docs/agent-cli-contract.md`;
const ARCHITECTURE_URL = `${REPOSITORY_BASE}excalidraw/apps/image-board-desktop/docs/agent-integration-architecture-and-principles.md`;
const RELEASE_URL = "https://github.com/walnut-a/CoreStudio/releases/latest";

const SHARED_CLI_PATH = "~/.local/bin/corestudio";
const CONTENT = {
  "en": {
    "language": "English",
    "htmlLang": "en",
    "sitePath": "/integrations/",
    "meta": {
      "title": "Agent integrations · CoreStudio",
      "description": "Install the shared CoreStudio Skill and connect to the canvas with the local CLI or stdio MCP."
    },
    "navigation": {
      "back": "CoreStudio",
      "integrations": "Agent integrations",
      "github": "GitHub",
      "language": "中文",
      "download": "Download for macOS",
      "skip": "Skip to the guide",
      "sections": {
        "overview": "Overview",
        "install": "Install",
        "verify": "Verify",
        "first-use": "First use",
        "cli": "CLI tasks",
        "troubleshooting": "Troubleshooting"
      }
    },
    "hero": {
      "title": "Use CoreStudio in your Agent",
      "intro": "Connect an agent to your local project with the shared Skill and CLI or stdio MCP. It can read your selection, add an editable diagram, or leave a Markdown note on the canvas.",
      "localNote": "The website explains the process. It does not inspect your Mac or run an installer."
    },
    "facts": {
      "skill": {
        "label": "Skill",
        "value": "~/.agents/skills/corestudio/SKILL.md"
      },
      "cli": {
        "label": "CLI",
        "value": "~/.local/bin/corestudio"
      },
      "transport": {
        "label": "Connection",
        "value": "Local CoreStudio and Local Bridge"
      },
      "mcp": {
        "label": "MCP · stdio",
        "value": "corestudio mcp"
      }
    },
    "sectionCopy": {
      "install": {
        "title": "Install Skill and CLI together",
        "intro": "Do not download a Skill archive or run a network install script. CoreStudio uses the integration resources bundled inside its signed application."
      },
      "verify": {
        "title": "Verify installation before project access",
        "intro": "Installation integrity and project connectivity are different checks. Start with the version command, then check the running app."
      },
      "first-use": {
        "title": "Bind one Agent task to one project",
        "intro": "Keep CoreStudio running with Agent Bridge enabled. The Skill creates a task session and binds it to the Agent Board project you claim; desktop tabs do not choose the target."
      },
      "cli": {
        "title": "Common CLI tasks",
        "intro": "These examples are task entry points, not the complete contract. Agents should keep JSON output enabled and use the linked contract for full parameters."
      },
      "troubleshooting": {
        "title": "Recover without stacking fixes",
        "intro": "Match the visible symptom, take the shortest supported recovery path, and verify once before trying another change."
      }
    },
    "installSteps": [
      {
        "title": "Install CoreStudio",
        "body": "If CoreStudio is not installed, download the latest signed macOS release from GitHub. Installation itself does not need an open window. Start CoreStudio with Agent Bridge enabled only when connecting to a project; the target project does not need an open desktop tab."
      },
      {
        "title": "Install or update once",
        "body": "Install from Agent integration in Settings or run the bundled command below. Copy the Skill path and MCP configuration from Settings."
      },
      {
        "title": "Start a fresh Agent conversation",
        "body": "A conversation that was already open may not rescan newly installed Skills. Start a new local conversation before first use."
      }
    ],
    "verify": {
      "installTitle": "1. Installation integrity",
      "installBody": "This command does not require an open project or a reachable Local Bridge.",
      "installCommand": "corestudio --version --json",
      "connectionTitle": "2. Local connection",
      "connectionBody": "Run this after CoreStudio is open. It reports Bridge state without changing project data; after a Board claim, project commands use the task session binding.",
      "connectionCommand": "corestudio read status --json"
    },
    "labels": {
      "copy": "Copy",
      "copied": "Copied",
      "source": "View source document",
      "fullContract": "Open the full CLI contract",
      "release": "Download latest release",
      "prerequisites": "Before you start",
      "evidence": "Installed artifacts",
      "pageStatus": "Guide only — no local state was inspected",
      "doNot": "Do not",
      "action": "Recovery",
      "verify": "Verify"
    },
    "noScript": "Select and copy commands directly from this page.",
    "prompt": "Connect to my chosen CoreStudio project and read its board and selection."
  },
  "zh-CN": {
    "language": "简体中文",
    "htmlLang": "zh-CN",
    "sitePath": "/zh/integrations/",
    "meta": {
      "title": "Agent 集成 · CoreStudio",
      "description": "安装通用 CoreStudio Skill，通过本地 CLI 或 stdio MCP 连接画布。"
    },
    "navigation": {
      "back": "CoreStudio",
      "integrations": "Agent 集成",
      "github": "GitHub",
      "language": "EN",
      "download": "下载 macOS 版",
      "skip": "跳到安装指南",
      "sections": {
        "overview": "概览",
        "install": "安装",
        "verify": "验证",
        "first-use": "首次使用",
        "cli": "CLI 常用任务",
        "troubleshooting": "故障排查"
      }
    },
    "hero": {
      "title": "在你的 Agent 中使用 CoreStudio",
      "intro": "安装通用 Skill，通过本地 CLI 或 stdio MCP 将 Agent 连到项目。它可以读取选区、画可编辑的讲解图，也可以在画布上留下 Markdown 笔记。",
      "localNote": "官网只负责说明流程，不会检测你的 Mac，也不会执行安装。"
    },
    "facts": {
      "skill": {
        "label": "Skill",
        "value": "~/.agents/skills/corestudio/SKILL.md"
      },
      "cli": {
        "label": "CLI",
        "value": "~/.local/bin/corestudio"
      },
      "transport": {
        "label": "连接",
        "value": "本机 CoreStudio 与 Local Bridge"
      },
      "mcp": {
        "label": "MCP · stdio",
        "value": "corestudio mcp"
      }
    },
    "sectionCopy": {
      "install": {
        "title": "一次安装 Skill 与 CLI",
        "intro": "不要下载 Skill 压缩包，也不要运行网络安装脚本。CoreStudio 使用已签名应用内自带的集成资源。"
      },
      "verify": {
        "title": "先验证安装，再验证项目连接",
        "intro": "安装完整与项目可连接是两个不同层级。先检查版本，再检查正在运行的 CoreStudio。"
      },
      "first-use": {
        "title": "让一个 Agent 任务绑定一个项目",
        "intro": "保持 CoreStudio 运行并开启 Agent Bridge。Skill 会建立任务 session，并在认领 Agent Board 时绑定所选项目；桌面标签不决定目标。"
      },
      "cli": {
        "title": "CLI 常用任务",
        "intro": "这里提供按任务组织的入口，不复制完整命令合同。Agent 调用应保留 JSON 输出，完整参数以原始合同为准。"
      },
      "troubleshooting": {
        "title": "先定位现象，不连续叠加修复",
        "intro": "找到与当前现象匹配的一项，执行最短恢复路径，再验证一次后决定是否继续。"
      }
    },
    "installSteps": [
      {
        "title": "安装 CoreStudio",
        "body": "尚未安装时，从 GitHub 下载最新签名 macOS 版本。安装集成本身不要求打开窗口；需要连接项目时再启动 CoreStudio 并开启 Agent Bridge，目标项目不需要预先打开桌面标签。"
      },
      {
        "title": "安装或更新一次",
        "body": "在应用设置的「Agent 集成」中安装，或执行下方随包命令。装好后可复制 Skill 路径和 MCP 配置。"
      },
      {
        "title": "新建 Agent 对话",
        "body": "已经打开的对话可能不会重新扫描刚安装的 Skill。首次使用前请新建一个本地对话。"
      }
    ],
    "verify": {
      "installTitle": "1. 安装完整性",
      "installBody": "这个命令不要求当前已经打开项目，也不要求 Local Bridge 可达。",
      "installCommand": "corestudio --version --json",
      "connectionTitle": "2. 本地连接",
      "connectionBody": "打开 CoreStudio 后再运行。它只报告 Bridge 状态，不修改项目数据；认领 Board 后，项目命令使用任务 session 绑定。",
      "connectionCommand": "corestudio read status --json"
    },
    "labels": {
      "copy": "复制",
      "copied": "已复制",
      "source": "查看原始文档",
      "fullContract": "打开完整 CLI 合同",
      "release": "下载最新版本",
      "prerequisites": "开始之前",
      "evidence": "安装产物",
      "pageStatus": "仅提供指南，未检测本机状态",
      "doNot": "不要这样做",
      "action": "恢复方式",
      "verify": "验证"
    },
    "noScript": "可直接复制页面中的命令。",
    "prompt": "连接我选择的 CoreStudio 项目，读取画布与选区。"
  }
};
const CLI_TASKS = {
  status: {
    command: "corestudio read status --json",
    requiresCoreStudioRunning: true,
    requiresOpenProject: false,
    requiresAgentSession: false,
    purpose: {
      en: "Read Local Bridge and current-project status without changing project data.",
      "zh-CN": "只读检查 Local Bridge 与当前项目状态，不修改项目数据。",
    },
  },
  selection: {
    command: "corestudio read selection --agent-session <sessionRef> --json",
    requiresCoreStudioRunning: true,
    requiresOpenProject: false,
    requiresAgentSession: true,
    purpose: {
      en: "Read the current canvas selection and stable image references.",
      "zh-CN": "读取当前画布选区与稳定图片引用。",
    },
  },
  "board-url": {
    command: "corestudio read board-url --json",
    requiresCoreStudioRunning: true,
    requiresOpenProject: false,
    requiresAgentSession: false,
    purpose: {
      en: "Get the stable local Agent Board URL for the current project or project chooser.",
      "zh-CN": "取得当前项目或项目选择页的稳定本地 Agent Board 地址。",
    },
  },
  "write-html": {
    command: "corestudio write html --file /absolute/path/review.html --request-id <requestId> --agent-session <sessionRef> --json",
    requiresCoreStudioRunning: true,
    requiresOpenProject: false,
    requiresAgentSession: true,
    purpose: {
      en: "Create an HTML presentation. Update the same card with --element-id and --expected-version from the write receipt.",
      "zh-CN": "创建本地 HTML 演示。用写入回执中的 elementId 和 version 作为 --element-id 与 --expected-version，可原位更新卡片。",
    },
  },
  "write-markdown": {
    command: "corestudio write markdown --file /absolute/path/notes.md --request-id <requestId> --agent-session <sessionRef> --json",
    requiresCoreStudioRunning: true,
    requiresOpenProject: false,
    requiresAgentSession: true,
    purpose: {
      en: "Add a Markdown file as an editable note on the canvas.",
      "zh-CN": "把 Markdown 文件的内容写成可在画布中编辑的笔记。",
    },
  },
  "write-image": {
    command:
      'corestudio write image /absolute/path/result.png --source-type generated --request-id <requestId> --origin agent-board --prompt "<finalPrompt>" --agent-session <sessionRef> --json',
    requiresCoreStudioRunning: true,
    requiresOpenProject: false,
    requiresAgentSession: true,
    purpose: {
      en: "Write an existing local generated image and its actual final prompt through CoreStudio validation and persistence; omit the prompt only when none is available.",
      "zh-CN":
        "通过 CoreStudio 校验和持久化写回本地生成图片及其实际最终提示词；确实没有提示词时可以省略。",
    },
  },
  "read-preview": {
    command: "corestudio read preview --diagram-id <diagramId> --agent-session <sessionRef> --json",
    requiresCoreStudioRunning:true, requiresOpenProject:false, requiresAgentSession:true,
    purpose:{en:"Inspect a PNG preview of the diagram.", "zh-CN":"预览讲解图并检查文字和引线。"},
  },
  "write-diagram": {
    command:
      "corestudio write diagram --format mermaid --file /absolute/path/process.mmd --request-id <requestId> --anchor auto --agent-session <sessionRef> --json",
    requiresCoreStudioRunning: true,
    requiresOpenProject: false,
    requiresAgentSession: true,
    purpose: {
      en: "Convert Mermaid input into native editable Excalidraw elements in the project.",
      "zh-CN": "把 Mermaid 输入转换为项目中的原生可编辑 Excalidraw 图元。",
    },
  },
};

const TROUBLESHOOTING = {
  "browser-tools-missing": {
    "zh-CN": {
      diagnosis: "已安装 Skill，但任务没有可用的浏览器工具。",
      actions: [
        "先确认是本地任务；安装或更改连接器后新建任务加载工具。",
        "检查当前任务是否能读取实际 Board 页面。",
        "无法使用浏览器工具时，从原 Agent Board 复制完整连接指令到目标本地任务；复制后保留原页，不刷新。",
      ],
      doNot: [
        "不要将 HTTP 200、WebFetch、预览或扩展已安装当作浏览器已连接。",
        "不要猜 nonce，不自动安装扩展或操作用户其他标签页。",
      ],
      verification:
        "任务能从目标真实页面读取 nonce 并认领，或明确通过原页面复制引用完成 CLI 认领。",
    },
    en: {
      diagnosis:
        "The Skill is installed, but browser tools are missing.",
      actions: [
        "Use a local task; start a new task after installing the Skill or changing connectors.",
        "Check whether the current task can read the live Board page.",
        "Without browser tools, copy the complete connection instructions from the original Board into the local task; keep that page open without refreshing.",
      ],
      doNot: [
        "Do not treat HTTP 200, WebFetch, previews, or extension installation as an active browser connection.",
        "Do not guess a nonce, install extensions automatically, or access unrelated tabs.",
      ],
      verification:
        "The task reads the real page nonce and claims it, or explicitly completes CLI claiming with the original copied reference.",
    },
  },
  "local-task-required": {
    "zh-CN": {
      diagnosis: "当前任务无法访问本机文件。",
      actions: [
        "使用当前 Mac 上可以执行命令或连接 stdio MCP 的本地任务。",
        "在 CoreStudio 安装通用集成，复制 Skill 路径或 MCP 配置到客户端。",
      ],
      doNot: [
        "不要猜测其他账号、云端或自定义 workspace 的目录。",
        "不要把本机 Bridge 暴露到公网来绕过云端隔离。",
      ],
      verification:
        "本地任务能加载 Skill，并用其中的绝对 CLI 路径读取版本和本机状态。",
    },
    en: {
      diagnosis:
        "The current task cannot access local files.",
      actions: [
        "Use a task with local command or stdio MCP access on this Mac.",
        "Install the shared integration and copy the Skill path or MCP configuration from Settings.",
      ],
      doNot: [
        "Do not invent account, cloud, or custom workspace paths.",
        "Do not expose the local Bridge publicly to bypass cloud isolation.",
      ],
      verification:
        "The local task discovers the Skill and uses its recorded absolute CLI path to read version and local status.",
    },
  },
  "image-output-unavailable": {
    "zh-CN": {
      diagnosis: "Agent 能聊天或展示图片，但没有可写回的本机原图。",
      actions: [
        "检查当前任务实际图片工具与账号能力；聊天预览不是原始文件。",
        "将宿主生成结果保存或下载到本地任务可读路径，保存真实最终提示词与参考关系，再经 CLI 写回。",
        "参考图使用 read image-paths --visible 按元素导出可见区域；临时导出文件失效时重新导出。无原生工具时仅在用户授权后使用 CoreStudio 生图。",
      ],
      doNot: [
        "不要把云端路径、缩略图或网页 URL 当成本机原图。",
        "不要通过浏览器粘贴写入，或用完整原图替代裁切参考图。",
      ],
      verification:
        "写回返回 persisted: true，重新读取记录或画布能找到结果；收费生成不能盲目重试。",
    },
    en: {
      diagnosis:
        "The Agent can show an image, but no readable local original is available for writeback.",
      actions: [
        "Check the current task’s image tools and account capabilities; a chat preview is not an original file.",
        "Save or download the generated original to a path readable by the local task, retain the actual final prompt and references, then write it through the CLI.",
        "Export visible reference regions per element with read image-paths --visible; re-export expired temporary files. Use CoreStudio generation only with user authorization if native tools are unavailable.",
      ],
      doNot: [
        "Do not pass cloud-only paths, thumbnails, or webpage URLs as local originals.",
        "Do not paste into the browser or replace cropped references with full originals.",
      ],
      verification:
        "The write receipt reports persisted: true and a record or canvas reread finds the result; never blindly retry paid generation.",
    },
  },
  "skill-not-found": {
    en: {
      diagnosis:
        "The current Agent conversation may not have rescanned Skills installed after it started.",
      actions: [
        "Start a fresh local Agent conversation and retry the same natural-language task.",
      ],
      doNot: [
        "Do not reinstall repeatedly to hide a conversation discovery problem.",
      ],
      verification:
        "Confirm the new conversation recognizes the CoreStudio Skill before running project commands.",
    },
    "zh-CN": {
      diagnosis: "当前 Agent 对话可能没有重新扫描对话启动后安装的 Skill。",
      actions: ["新建一个本地 Agent 对话，然后重试同一条自然语言任务。"],
      doNot: ["不要用反复重装掩盖当前对话未重新发现 Skill 的问题。"],
      verification: "先确认新对话已经识别 CoreStudio Skill，再运行项目命令。",
    },
  },
  "cli-not-found": {
    en: {
      diagnosis:
        "The graphical Agent host may not inherit the terminal PATH that includes ~/.local/bin.",
      actions: [
        "Let the installed Skill use the absolute CLI path recorded by CoreStudio.",
      ],
      doNot: [
        "Do not create another CLI copy or edit the managed Skill by hand.",
      ],
      verification:
        "Run corestudio --version --json through the path recorded by the Skill.",
    },
    "zh-CN": {
      diagnosis: "图形化 Agent 宿主可能没有继承包含 ~/.local/bin 的终端 PATH。",
      actions: ["让已安装 Skill 使用 CoreStudio 记录的 CLI 绝对路径。"],
      doNot: ["不要再复制一份 CLI，也不要手工修改受管 Skill。"],
      verification: "通过 Skill 记录的路径运行 corestudio --version --json。",
    },
  },
  "bridge-unavailable": {
    en: {
      diagnosis:
        "CoreStudio is not running, or the local session has not become reachable yet.",
      actions: [
        "Open the installed CoreStudio app, wait for it to finish starting, then run read status once.",
      ],
      doNot: ["Do not bypass Local Bridge by editing project files directly."],
      verification:
        "corestudio read status --json returns a structured status response.",
    },
    "zh-CN": {
      diagnosis: "CoreStudio 没有运行，或本机会话尚未变为可达。",
      actions: [
        "打开已安装的 CoreStudio，等待启动完成，然后只运行一次 read status。",
      ],
      doNot: ["不要绕过 Local Bridge 直接修改项目文件。"],
      verification: "corestudio read status --json 返回结构化状态。",
    },
  },
  "no-project": {
    en: {
      diagnosis:
        "The Bridge is available, but this Agent task has not claimed and bound a project yet.",
      actions: [
        "Ask the Agent to list CoreStudio projects, open the stable project chooser, and claim the selected Board.",
      ],
      doNot: ["Do not invent a project path or reuse an old board token URL."],
      verification:
        "Read project with the same Agent session reports the intended bound project before any write operation.",
    },
    "zh-CN": {
      diagnosis: "Bridge 已可达，但当前 Agent 任务还没有认领并绑定项目。",
      actions: [
        "让 Agent 读取 CoreStudio 项目列表，打开稳定项目选择页，并认领选中的 Board。",
      ],
      doNot: ["不要猜项目路径，也不要复用旧的带 token 画布地址。"],
      verification:
        "任何写入前，使用同一 Agent session 的 read project 已报告目标绑定项目。",
    },
  },
  "integration-outdated": {
    en: {
      diagnosis:
        "The managed Skill, CLI wrapper, or integration contract is missing or out of date.",
      actions: [
        "Open Application Settings → Agent integration and use Update or Repair for local agents.",
      ],
      doNot: [
        "Do not overwrite a user-modified Skill without reviewing the conflict shown by CoreStudio.",
      ],
      verification:
        "corestudio --version --json reports the current integration contract.",
    },
    "zh-CN": {
      diagnosis: "受管 Skill、CLI 包装器或集成合同缺失或过期。",
      actions: ["打开“应用设置 → Agent 集成”，执行更新或修复。"],
      doNot: ["CoreStudio 提示 Skill 被用户修改时，不要直接覆盖冲突。"],
      verification: "corestudio --version --json 报告当前集成合同。",
    },
  },
  "session-expired": {
    en: {
      diagnosis: "Agent sessions end when CoreStudio restarts.",
      actions: [
        "Keep CoreStudio open and let the Skill establish a new Agent session for the current conversation.",
      ],
      doNot: ["Do not reuse or persist the old session reference."],
      verification:
        "Retry the read or write through the Skill and confirm the new session is accepted.",
    },
    "zh-CN": {
      diagnosis: "CoreStudio 重启后，Agent session 会失效。",
      actions: [
        "保持 CoreStudio 运行，让 Skill 为当前对话重新建立 Agent session。",
      ],
      doNot: ["不要复用或长期保存旧 session 引用。"],
      verification: "通过 Skill 重试读取或写入，确认新 session 已被接受。",
    },
  },
  "board-page-expired": {
    en: {
      diagnosis:
        "The Agent Board page was idle for a while, or CoreStudio restarted, so its room connection expired.",
      actions: [
        "Use Refresh page in the Board recovery view to establish a new room connection.",
      ],
      doNot: [
        "Do not assume the desktop active tab changed the Agent project, and do not rely on automatic refresh for unsaved edits.",
      ],
      verification:
        "The same stable Board reopens its bound project and returns to the editable canvas.",
    },
    "zh-CN": {
      diagnosis:
        "Agent Board 页面闲置时间较长，或 CoreStudio 已重新启动，房间连接因此失效。",
      actions: ["在画板恢复提示中点击“刷新页面”，重新建立房间连接。"],
      doNot: [
        "不要把它误判为桌面当前标签改变了 Agent 项目，也不要依赖自动刷新处理尚未保存的编辑。",
      ],
      verification: "同一个稳定 Board 重新打开已绑定项目并回到可编辑画布。",
    },
  },
  "generation-not-authorized": {
    en: {
      diagnosis:
        "CoreStudio image generation is either not authorized for local agents or no current provider is configured.",
      actions: [
        "Review local agents in Agent integration settings and configure the image service separately if needed.",
      ],
      doNot: [
        "Do not pass provider, model, API key, or base URL through the CLI.",
      ],
      verification:
        "Read capabilities reports supported, authorized, and configured as true before generation.",
    },
    "zh-CN": {
      diagnosis:
        "本地 Agent未获 CoreStudio 图片生成授权，或没有配置可用的当前服务。",
      actions: [
        "在 Agent 集成设置中检查本地 Agent权限；需要时另行配置图片服务。",
      ],
      doNot: ["不要通过 CLI 传入 provider、model、API Key 或 Base URL。"],
      verification:
        "生成前，read capabilities 同时报告 supported、authorized、configured 为 true。",
    },
  },
};

const normalizeLocale = (locale) => (LOCALES.includes(locale) ? locale : "en");

export const getLocalizedContent = (locale = "en") => ({...CONTENT[normalizeLocale(locale)], revision:CONTENT_REVISION,sourceUrl:SOURCE_URL,cliContractUrl:CLI_CONTRACT_URL,architectureUrl:ARCHITECTURE_URL,releaseUrl:RELEASE_URL,sharedCliPath:SHARED_CLI_PATH});

export const getIntegrationGuide = ({
  locale = "en",
  stage = "overview",
} = {}) => {
  const normalizedLocale = normalizeLocale(locale);
  const content = getLocalizedContent(normalizedLocale);
  const stages = ["overview", "install", "verify", "first-use"];
  const normalizedStage = stages.includes(stage) ? stage : "overview";
  const pageUrl = `${SITE_BASE}${content.sitePath}#${normalizedStage}`;

  const warnings =
    normalizedLocale === "zh-CN"
      ? [
          "官网只提供教程，不检测本机安装状态。",
          "不要运行网络安装脚本；安装资源必须来自已签名的 CoreStudio 应用包。",
        ]
      : [
          "The website provides instructions only and does not inspect local installation state.",
          "Do not run a network install script; integration resources must come from the signed CoreStudio app.",
        ];

  return {
    status: "instructions-only",
    locale: normalizedLocale,
    stage: normalizedStage,
    title: content.hero.title,
    summary: content.hero.intro,
    prerequisites:
      normalizedLocale === "zh-CN"
        ? ["macOS 上已安装 CoreStudio", "可以执行本地命令或连接 stdio MCP"]
        : [
            "CoreStudio is installed on macOS",
            "Local CLI or stdio MCP access",
          ],
    steps: content.installSteps,
    installCommand: INSTALL_COMMAND,
    installNotes: INSTALL_NOTES[normalizedLocale],
    artifacts: [
      { type: "skill", path: content.facts.skill.value },
      { type: "cli", path: SHARED_CLI_PATH },
    ],
    warnings,
    firstPrompt: content.prompt,
    pageUrl,
    sourceUrl: content.sourceUrl,
    contentRevision: CONTENT_REVISION,
  };
};

export const getCliExample = ({
  task = "status",
  locale = "en",
} = {}) => {
  const normalizedLocale = normalizeLocale(locale);
  const example = CLI_TASKS[task];
  if (!example) {
    throw new TypeError(`Unsupported CLI task: ${task}`);
  }

  return {
    task,
    command: example.command,
    purpose: example.purpose[normalizedLocale],
    requiresCoreStudioRunning: example.requiresCoreStudioRunning,
    requiresOpenProject: example.requiresOpenProject,
    requiresAgentSession:
      example.requiresAgentSession,
    safetyNotes:
      normalizedLocale === "zh-CN"
        ? [
            "CLI 不直接修改项目文件。",
            "写入类任务必须通过 CoreStudio 校验并持久化。",
            "浏览器不承担图片粘贴或文件写入。",
          ]
        : [
            "The CLI does not edit project files directly.",
            "Write operations must pass CoreStudio validation and persistence.",
            "The browser is not an image-paste or file-write path.",
          ],
    contractUrl: CLI_CONTRACT_URL,
    contentRevision: CONTENT_REVISION,
  };
};

export const getTroubleshootingGuide = ({
  symptom,
  locale = "en",
} = {}) => {
  const normalizedLocale = normalizeLocale(locale);
  const guide = TROUBLESHOOTING[symptom]?.[normalizedLocale];
  if (!guide) {
    throw new TypeError(`Unsupported symptom: ${symptom}`);
  }

  return {
    symptom,
    ...guide,
    sourceUrl: SOURCE_URL,
    contentRevision: CONTENT_REVISION,
  };
};

export const CLI_TASK_IDS = Object.keys(CLI_TASKS);
export const TROUBLESHOOTING_IDS = Object.keys(TROUBLESHOOTING);

// Each example serializes directly to an ExcalidrawElementSkeleton array.
const text = (x, y, value, fontSize = 20) => ({type:"text", x, y, text:value, fontFamily:2, fontSize, strokeColor:"#263238"});
const card = (id, x, y, value) => ({id, type:"rectangle", x, y, width:180, height:76, roughness:0, strokeWidth:1.5, backgroundColor:"#f4f6f5", label:{text:value,fontFamily:2,fontSize:18}});
const edge = (x,y,width,height,start,end) => ({type:"arrow",x,y,width,height,start:{id:start},end:{id:end},roughness:0,strokeWidth:1.5,strokeColor:"#52716b"});
export const DIAGRAM_EXAMPLES = [
  {title:["图文引线","Image callout"],elements:[
    {id:"product",type:"image",x:0,y:0,width:180,height:180,fileId:"<fileId>"},
    {type:"line",x:115,y:65,points:[[0,0],[90,-30],[135,-30]],roughness:0},
    text(260,18,"快拆拨杆",24),text(260,60,"推至止点后取出模块",16)]},
  {title:["方案对比","Comparison"],elements:[card("a",0,0,"方案 A"),card("b",220,0,"方案 B"),text(0,100,"卡扣固定"),text(220,100,"旋钮固定")]},
  {title:["2×2 矩阵","2×2 matrix"],elements:[text(0,0,"成本 × 维护频率",28),card("a",0,60,"低成本／低频"),card("b",204,60,"高成本／低频"),card("c",0,156,"低成本／高频"),card("d",204,156,"高成本／高频")]},
  {title:["时间线","Timeline"],elements:[card("a",0,0,"需求确认"),card("b",250,0,"试制"),card("c",500,0,"验收"),edge(180,38,70,0,"a","b"),edge(430,38,70,0,"b","c")]},
  {title:["思维导图","Mind map"],elements:[card("root",0,70,"设计验证"),card("fit",290,0,"装配间隙"),card("life",290,140,"使用寿命"),edge(180,100,110,-60,"root","fit"),edge(180,110,110,60,"root","life")]},
];
export const DIAGRAM_GUIDE = {
  "zh-CN": "简单流程和时序图用 Mermaid。图文引线、对比板、矩阵、时间线和概念图用 skeleton。先用 read image-paths --selection 读取已登记的 fileId，替换示例中的占位符并保持原图比例。用 roughness: 0、1.5–2 像素线宽和无衬线字体，标题、正文和注释按层级排布，留出中文换行和引线空间。用 write diagram --format skeleton 写入，再用 read preview --diagram-id 检查 PNG。需要修正时，带同一 diagramId 和新的 requestId 执行 write diagram --replace。每一步沿用已认领项目的 --agent-session。",
  en: "Use Mermaid for simple flowcharts and sequences. Use skeleton for callouts, comparisons, matrices, timelines and concept diagrams. Read registered file IDs with read image-paths --selection and preserve the source aspect ratio. Use roughness 0, strokes of 1.5–2 px, sans-serif text, clear type levels and space for labels. Write the diagram, inspect its PNG with read preview --diagram-id, and revise with write diagram --replace using the same diagram ID and a new request ID. Pass the claimed --agent-session on each command.",
};
