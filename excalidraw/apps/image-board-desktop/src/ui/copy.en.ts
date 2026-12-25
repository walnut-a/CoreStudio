import type { DesktopCopy } from "./copy";

const formatFileSize = (bytes: number) => {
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

export const enCopy: DesktopCopy = {
  workspace: {
    addProjectFiles: "Add assets",
    pickProjectFiles: "Choose files…",
    pasteProjectFiles: "Paste file path",
    project: "Project assets",
    source: "Choose source",
    list: "Switch to list",
    filter: "Filter assets",

    canvas: "Canvas",
    assets: "Asset browser",
    fileActions: "File actions",
    document: "Documents",
    showSource: "View source",
    showFormatted: "Formatted view",
    editDocument: "Edit document",
    add: "Open alongside",
    pair: "Open side by side",
    size: "Resize panes",
    expand: (name: string) => "Expand " + name,
    minimize: (name: string) => "Minimize " + name,
    restore: (name: string) => "Restore " + name,
    close: (name: string) => "Close " + name,
  },
  linked: {
    favorites: "Favorite folders",
    manageFavorites: "Manage favorite folders",
    favorite: "Add to favorites",
    removeFavorite: "Remove",
    unfavorite: "Remove from favorites",
    addFavorite: "Add favorite folder",
    favoritesScope: "Shared across projects on this device. Changes won’t affect linked folders.",
    backToLinked: "Back to linked folders",
    folderName: "Folder name",
    chooseFolder: "Choose folder",
    editFavorite: "Edit",
    saveFavorite: "Save",
    hideFavorite: "Hide",
    showFavorite: "Show",
    resetFavorite: "Reset",
    unavailable: "Unavailable",
    presets: "Presets",
    customFolders: "Custom",
    defaultName: "Use folder name",
    unconfigured: "Not configured",
    configureFolder: "Set folder",
    hiddenFavorite: "Hidden",
    addDirectory: "Add folder",
    addByPath: "Add by path",
    folderPath: "Folder path",
    pastePath: "Paste folder path",
    dropToLink: "Drop to link folders",
    add: "Add",
    empty: "Keep your folders here",
    emptyBody:
      "Drop folders here or add a path from the folder menu above.",
    all: "All folders",
    recent: "Recent changes",
    fileCount: (count: number) => `${count} ${count === 1 ? "file" : "files"}`,
    added: "New",
    modified: "Changed",
    tree: "Tree",
    sort: "Sort",
    time: "Modified",
    name: "Name",
    type: "Type",
    allTypes: "All types",
    controls: "Manage folders",
    settings: "Linked folders",
    menu: "Linked folders menu",
    openProject: "Open a project to manage its linked folders.",
    scope: "Folders are shared within this project. Adding a file to the canvas copies it and keeps the original in place.",
    dropFolders: "Drop one or more folders here",
    folderList: "Back to linked folders",
    watching: "Watching",
    rescanAll: "Rescan all",
    scanned: "Scan complete",
    collectHint:
      "This canvas still contains legacy external references. Copy them into the project as independent files.",
    confirmRemove: "Confirm unlink",
    rescan: "Rescan",
    pause: "Pause updates",
    resume: "Resume updates",
    paused: "Paused",
    remove: "Unlink folder",
    removeHint: "Keeps copies already on the canvas and leaves original files untouched",
    relocate: "Locate folder",
    path: "Original path",
    relink: "Relink file",
    copy: "Copy to project",
    collect: "Collect external files",
    external: "External reference",
    local: "Project copy",
    readOnly: "Read only · follows the original",
    sourceOffline: "Folder offline",
    sourceMissing: "Missing file",
    sourceDenied: "Access denied",
    sourceUnbound: "Locate original",
    cached: "Last preview",
    emptySource: "No matching files",
    noPreview: "Preview unavailable",
    sourceOnly: "Open this reference on desktop",
    onCanvas: "On canvas",
    locate: "Locate on canvas",
    selection: "Selected",
    place: "Add to canvas",
    retryPlace: "Couldn’t add, retry",
    preview: "Preview",
    showAll: "Show all files",
    recursive: "Include subfolders",
    sourceTitle: "Folder name",
    includeTypes: "Include types",
    excludeTypes: "Exclude types",
    includePaths: "Include paths",
    excludePaths: "Exclude paths",
    rulesHint:
      "Separate with commas. Paths support * and **. Leave empty for any.",
    cancel: "Cancel",
    save: "Save",
    sourceUpdated: "Source changed",
    refresh: "Reload presentation",
    later: "Later",
    linkPermission:
      "Choose the folder containing the presentation. Changes to its contents require permission again.",
    copySuccess: "Copied to project",
    copyFailure: "Not copied. Reference kept",
    network: "Online resources still require a connection",
    busy: "Working…",
    placementError: "Card is locked or has changed",
    folder: "Folder",
    reveal: "Show in Finder",
    refreshError: "Check the original and permissions and retry",
    sourceInfo: "Show source",
    open: "Open in default app",
    previewImage: "Images",
    audio: "Audio",
    video: "Video",
    text: "Text",
    attachment: "Other",
    browseParent: "Up one level",
  },
  help: {
    settings: "Help and shortcuts",
    quickLook: "Preview the focused asset or selected canvas file",
    space: "Space",
    pan: "Pan the canvas",
    drag: "Hold Space and drag",
    move: "Move through assets",
    open: "Open the focused asset",
    exit: "Exit the current preview or full screen",
    allShortcuts: "Show all drawing shortcuts on the canvas",
    website: "CoreStudio website",
    assetsTitle: "Organize assets",
    presentTitle: "Present and export",
    generateTitle: "Generate images",
    agentsTitle: "Connect an agent",
    about:
      "CoreStudio is a local-first design tool built on the open-source Excalidraw canvas.",
    assets:
      "Search project assets and linked folders in the browser. Click a placed item in the list to locate it. Drag external files onto the canvas to reference them, then copy them into the project if needed.",
    present:
      "Preview a selected file, or open it alongside the canvas. Export a PNG or SVG from the project menu.",
    generate:
      "Enable image generation and configure a provider in Settings. Choose Generate an image from More tools on the canvas, enter a prompt and confirm any reference images.",
    agents:
      "Install the Skill and CLI in Settings under Agent Integration. Agents can read a selection and write results back to the canvas through the CLI or local MCP server.",
  },
  workbench: {
    fitCanvas: "Fit canvas",
    projectSettings: "Project settings",
    inspect: "Inspect",
    attachment: "Attachments",
    fileUnavailable: "File unavailable",
    vectorSource: "View SVG source",
    copySource: "Copy source",
    editMarkdown: "Edit Markdown",
    openFile: "Open file",
    revealFile: "Show in Finder",
    saveNote: "Save",
    noteConflict: "The note changed. Reopen it before merging edits.",
    noteLength: (n: number) => n + " characters",
    imageSource: "Image source",
    allSources: "All sources",
    image: "Images",
    presentation: "HTML presentation",
    search: "Search assets",
    assets: "Assets",
    menu: "Project menu",
    imageGeneration: "Generate an image",
    reuse: "Generate with these settings",
    retry: "Retry generation",
    arrangeTitle: "Arrange your materials",
    arrangeDescription:
      "Drop in images, SVGs, Markdown notes, HTML presentations, or attachments. You can also draw a diagram on the canvas.",
    agentTitle: "Work with an agent",
    agentDescription:
      "Connect an agent to read selections and add results to this project.",
    toolbar: {
      label: "Drawing toolbar",
      selection: "Selection",
      hand: "Hand",
      shapes: "Shapes & lines",
      rectangle: "Rectangle",
      diamond: "Diamond",
      ellipse: "Ellipse",
      arrow: "Arrow",
      line: "Line",
      freedraw: "Draw",
      text: "Text",
      eraser: "Eraser",
      moreTools: "More tools",
      image: "Insert image",
      stickyNote: "Sticky note",
      frame: "Frame",
      lasso: "Lasso selection",
      laser: "Laser pointer",
      bucketfill: "Bucket fill",
      autoshape: "Auto shape",
      embeddable: "Web embed",
      mermaid: "Mermaid to Excalidraw",
      lockTool: "Keep selected tool active",
    },
  },
  projectNavigation: {
    label: "Project navigation",
    home: "Home",
    openProjects: "Open projects",
    delivering: (n: number) => `${n} Agent ${n === 1 ? "delivery" : "deliveries"} in progress`,
    generating: (n: number) => `${n} ${n === 1 ? "task" : "tasks"} running`,
    delivered: (n: number) => `${n} new ${n === 1 ? "artifact" : "artifacts"}`,
    completed: (n: number) => `${n} ${n === 1 ? "task" : "tasks"} completed`,
    failed: (n: number) => `${n} ${n === 1 ? "task" : "tasks"} failed`,
    settings: "Settings",
    expand: "Show project navigation",
    collapse: "Hide project navigation",
    close: (name: string) => `Close project ${name}`,
  },
  htmlPresentation: {
    suggested: "Use suggested ratio",
    snapshot: "Capture to canvas",
    snapshotting: "Capturing…",
    snapshotted: "Captured",
    popout: "Pop out",
    refreshCover: "Update cover",
    advanced: "More tools",
    doubleClickHint: "Double-click or press Space to interact",
    desktopPlaybackHint: "Open in the CoreStudio desktop app to present",
    interactingBadge: "Live",
    interactingHint: "Interacting · Click canvas or press Esc to return",
    enterInteract: "Interact",
    fullscreenInteract: "Open fullscreen",
    doneInteracting: "Exit",
    playMedia: "Play",
    pauseMedia: "Pause",
    deck: {
      quickLook: "Quick Look",
      close: "Close",
      exit: "Exit",
    },
    images: "Canvas image access",
    imagesDescription:
      "Selected images can be read by this HTML. If HTTPS is enabled, it can also send them externally.",
    source: "View source",
    editSource: "Open in editor",
    copyLog: "Copy error log",
    scriptError: "Script error",
    viewport: "Aspect",
    viewports: {
      auto: "Fit",
      desktop: "Desktop",
      slides: "Slides",
      phone: "Phone",
    },
    retryAccess: {
      network: "Allow HTTPS and retry",
      wasm: "Allow WebAssembly and retry",
      local: "Choose companion folder and retry",
      bundled: "Allow bundled project files",
    },
    permissions: "Permissions",
    local: "Load companion files",
    localDescription:
      "Choose a folder dedicated to this demo. Supported files in it and its subfolders will be copied into the project.",
    network: "Allow HTTPS network access",
    wasm: "Run WebAssembly",
    wasmDescription: "Allow this HTML to compile and run WebAssembly modules.",
    networkDescription:
      "This HTML can download and run remote scripts and send data to websites.",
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
        image: "Project image is unavailable or permission is missing",
        script: "Script error",
        wasm: "WebAssembly permission is off",
        local: "Local file access is off",
        network: "Network access is off",
        policy: "Blocked by the runtime policy",
        missing: "Companion file missing or unreadable",
        load: "Online resource failed to load",
      }[reason] +
      " · " +
      resource),
    restart: "Restart",
    run: "Run",
    opening: "Opening…",
    stop: "Stop",
    fullScreen: "Full screen",
    exitFullScreen: "Exit full screen",
  },
  imageColors: {
    palette: "Palette",
    copyColor: (hex: string) => `Copy color ${hex}`,
    colorCopied: (hex: string) => `Color ${hex} copied`,
    paletteLoading: "Extracting colors…",
    paletteEmpty: "No colors to extract",
    paletteFailed: "Could not read image colors",
  },
  browse: {
    actualSize: "Actual size",
    fit: "Fit to view",
    clearFilters: "Clear filters",
    emptyLibrary: "No assets yet. Drag files onto the canvas to get started.",
    properties: "Properties",
    imageProperties: "Image properties",
    noProperties: "No image properties available",
    openGrid: "Open gallery",
    backToCanvas: "Back to canvas",
    backToTop: "Back to top",
    locateOnCanvas: "Locate on canvas",
    grid: "Gallery",
    untitled: "Image",
    empty: "No images in this project yet",
    previewUnavailable: "No preview",
    loading: "Loading image…",
    loadFailed: "This image could not be loaded",
    retry: "Retry",
    zoomOut: "Zoom out",
    zoomIn: "Zoom in",
  },
  welcome: {
    eyebrow: "Local projects",
    studioTitle: "CoreStudio",
    title: "Choose a project to begin",
    description:
      "Local-first rich-media canvas for images, diagrams, SVGs, Markdown notes, and HTML presentations—kept right in your project folder.",
    newProjectHint: "Start a fresh canvas with a local project folder",
    openProjectHint: "Continue an existing project folder on disk",
    recentTitle: "Recent projects",
    searchPlaceholder: "Search by name or path",
    clearSearch: "Clear search",
    revealFolder: "Show project folder",
    searchEmpty: (query: string) => `No projects matching “${query}”`,
    openBadge: "Open",
    justNow: "Just now",
    minutesAgo: (minutes: number) => `${minutes}m ago`,
    todayAt: (time: string) => `Today ${time}`,
    yesterday: "Yesterday",
    agentActiveTitle: "Active Agents",
    agentWorking: "Working",
    agentConnected: "Connected",
    agentReconnecting: "Waiting to reconnect",
    agentCount: (count: number) =>
      `${count} ${count === 1 ? "Agent" : "Agents"}`,
    endAgentConnection: "End connection",
    endingAgentConnection: "Ending…",
    endAgentConnectionHint:
      "End this session’s access to CoreStudio. Saved content is kept. This does not stop the external Agent app.",
    endAgentConnectionFailed: "Could not end the connection. Try again.",
    openAgentProject: "Open to view",
    projectSelectionTitle: "Choose a project to switch to",
    projectSelectionDescription:
      "The current project stays in the list. Choose another available project.",
    projectSelectionListTitle: "Choose a project",
    projectCurrent: "Current project",
    projectAvailable: "Available",
    projectUnavailable: "Unavailable",
    recentEmptyTitle: "No recent projects yet",
    recentEmptyDescription:
      "Projects you open manually appear here. Projects currently used by Agents can be opened above.",
    recentLoadingTitle: "Loading projects",
    recentLoadingDescription:
      "CoreStudio is preparing your recent projects. This should only take a moment.",
    recentLoadFailedTitle: "Projects could not be loaded",
    recentLoadFailedDescription:
      "This list comes from the running CoreStudio app. Projects will not appear if the app is closed, restarting, or this page's connection has expired.",
    recentLoadFailedInstruction:
      "Make sure CoreStudio is running, then reload the list. If you just restarted the app, open Switch project again from the current board.",
    recentReload: "Reload project list",
    projectSelectionEmptyTitle: "No projects available to switch to",
    projectSelectionEmptyDescription:
      "Create or open another project in CoreStudio, then return here and reload the list.",
    gettingStartedTitle: "Start creating in three steps",
    gettingStartedDescription:
      "Your canvas and materials are saved in the local project.",
    setupProviderTitle: "Configure image generation",
    setupProviderDescription:
      "Add an API Key for at least one service before generating images.",
    providerConfigured: "Configured",
    providerNotConfigured: "Not configured",
    providerChecking: "Checking",
    configureApiKey: "Configure API Key",
    manageProvider: "Manage image generation",
    createFirstProjectTitle: "Create or open a project",
    createFirstProjectDescription:
      "Projects keep boards, images, and generation history on your device.",
    startGeneratingTitle: "Add references and start generating",
    startGeneratingDescription:
      "Place reference images on the board, describe your idea, and generate a concept.",
    lastOpenedAt: "Last opened",
    sort: "Change sort order",
    byName: "Project name",
    view: "Switch list or grid",
    copyPath: "Copy project path",
    deleteProject: "Remove from recent projects",
    deleteProjectRecordOnly: "Remove from list",
    revealProjectForManualDelete: "Show in file manager",
    cancelDeleteProject: "Cancel",
    deleteProjectRecordHint:
      "This only removes the project from the list. It does not delete the local project folder.",
    deleteProjectManualHint:
      "To delete the data itself, remove the project folder manually in the file manager.",
    creating: "Creating...",
    newProject: "New project",
    opening: "Opening...",
    openProject: "Open project",
    removeProjectFailed: "Could not remove this project from the project list.",
  },
  toolbar: {
    generateImage: "Generate image",
  },
  generateDialog: {
    eyebrow: "Generate image",
    title: "Generate directly onto the board",
    close: "Close",
    promptPlaceholder: "Describe what you want to generate",
    expandedPromptLabel: "Expand prompt input",
    promptInputHint: "Enter to send, Shift+Enter for a new line",
    expandPrompt: "Expand input",
    collapsePrompt: "Collapse input",
    showComposer: "Expand image generation composer",
    hideComposer: "Hide image generation composer",
    expandSettings: "Expand settings",
    collapseSettings: "Collapse settings",
    providerWarning: "No image generation service is configured.",
    openApplicationSettings: "Open Application Settings",
    provider: "Model service",
    model: "Model",
    prompt: "Prompt",
    negativePrompt: "Negative prompt",
    aspectRatio: "Aspect ratio",
    aspectRatioAuto: "Auto (not specified)",
    width: "Width",
    height: "Height",
    seed: "Seed",
    imageCount: "Image count",
    quality: "Quality",
    qualityAuto: "Auto",
    qualityLow: "Low",
    qualityMedium: "Medium",
    qualityHigh: "High",
    qualityXHigh: "Extra high",
    qualityMax: "Maximum",
    transparentBackground: "Transparent background",
    customModel: (label: string) => `Custom: ${label}`,
    referenceThumbnail: (label: string) => `${label} thumbnail`,
    pendingReference: (index: number, label: string) =>
      `${index} ${label}, pending confirmation`,
    pendingReferenceThumbnail: (index: number, label: string) =>
      `${index} ${label} pending confirmation thumbnail`,
    pendingImage: "Image",
    pendingAnnotatedImage: "Annotated image",
    pendingCanvasLabel: "Generating",
    failedCanvasLabel: "Generation failed",
    referenceTitle: "References",
    referenceToggle: "Use the current selection as a reference",
    referenceRemove: "Remove reference",
    referenceLimitReached: "This model accepts up to {count} reference images.",
    referenceLimitExceeded:
      "This model supports up to {count} reference images. Remove the extras first.",
    referenceUnsupportedWithInlineReferences:
      "This model does not support reference images. Remove the inserted references first.",
    referenceAutoStatus: "Current selection added automatically",
    referenceEmpty: "Nothing is currently selected.",
    referenceUnsupported: "This model does not support reference images yet.",
    referenceTextTitle: "Selected text",
    keepOpen: "Keep this dialog open after generation",
    cancel: "Cancel",
    cancelGeneration: "Stop generation",
    generating: "Generating...",
    generate: "Generate",
    generateCompact: "Generate",
  },
  providersDialog: {
    eyebrow: "Model services",
    title: "Configure your API key",
    close: "Close",
    currentProvider: "Current service",
    status: "Status",
    apiKey: "API Key",
    keepCurrentKey: "Leave blank to keep the current key",
    pasteApiKey: "Paste API Key",
    defaultModel: "Default model",
    saving: "Saving...",
    save: "Save",
    saved: "Saved locally. The key will not be displayed again.",
    saveFailed: "Save failed",
  },
  inspector: {
    title: "Image details",
    sidebarTitle: "Inspector",
    selectElementHint: "Select an element to adjust its style here.",
    sidebarToggle: "Sidebar",
    empty:
      "Select an AI-generated image or generation placeholder to inspect its prompt, model, size, and task status.",
    generatedImageTitle: "AI-generated image",
    importedImageTitle: "Imported image",
    coreStudioGenerationByCodex:
      "CoreStudio image generation · Initiated by Agent",
    coreStudioGenerationByApp:
      "CoreStudio image generation · Initiated by CoreStudio",
    taskTitle: "Generation task",
    taskPending: "Generating",
    taskFailed: "Generation failed",
    taskStatusTitle: "Generation status",
    taskStarted: (value: string) => `Started ${value}`,
    errorDetails: "Error details",
    technicalInfo: "Technical information",
    taskStatus: "Status",
    taskStartedAt: "Started",
    taskMessage: "Current message",
    taskRawError: "Raw error",
    taskStack: "Call stack",
    source: "Source",
    imageId: "Image ID",
    assetName: "Image name",
    rename: "Rename",
    saveName: "Save name",
    cancelRename: "Cancel",
    generationInfo: "Generation",
    assetPath: "File location",
    mimeType: "File type",
    originalSize: "Original size",
    generationOrigin: "Generation origin",
    copyImageId: "Copy image ID",
    parentImage: "Source image",
    chainTitle: "Edit chain",
    currentImage: "Current image",
    descendantImages: "Later versions",
    locateImage: "Locate image",
    locateImageAsset: "Show in image assets",
    locateReference: (label: string) => `Locate ${label}`,
    locatedReferencingResult:
      "This image is a reference for a later result. Located the board image that uses it.",
    missingBoardElement:
      "This image record has no matching board element. Run project data repair to restore it to the canvas.",
    provider: "Model service",
    importedProvider: "Imported",
    agentProvider: "Agent",
    unrecordedProvider: "Not recorded",
    detailsTitle: "Generation parameters",
    model: "Model",
    prompt: "Prompt",
    promptReferences: "Reference images",
    negativePrompt: "Negative prompt",
    seed: "Seed",
    size: "Size",
    autoAspectRatio: "Auto aspect ratio",
    createdAt: "Created",
    unknownTime: "Unknown time",
    emptyValue: "None",
    copyPrompt: "Copy prompt",
    copyTaskError: "Copy error details",
    moreInfo: "More information",
    name: "Name",
    format: "Format",
  },
  elementActions: {
    title: "Element editing",
    finishCrop: "Finish cropping",
  },
  clipboard: {
    writeFailed: "Copy failed. Check the system clipboard permission.",
  },
  startup: {
    eyebrow: "Startup diagnostics",
    heading: "Desktop app not connected",
    description:
      "This page is not connected to the local desktop capabilities, so it cannot create or open projects. Launch it from the CoreStudio desktop app.",
    retryInstruction:
      "In development, run `corepack yarn start:desktop`. For a packaged app, quit and reopen CoreStudio.",
    editorLoading: "Loading board...",
    agentConnectionEnded: "Agent connection ended",
    agentConnectionEndedInstruction:
      "This session was ended in CoreStudio. Saved content is kept. To continue, start a new Agent session and connect the project again.",
    editorReloadRequired: "Board connection lost",
    editorReloadInstruction:
      "This page may have been idle for a while, or CoreStudio may have restarted. Refresh the page to reconnect.",
    editorReloadAction: "Refresh page",
    providerLoadFailed:
      "The desktop connection is unavailable, so model service settings could not be loaded.",
    createProjectFailed: "Could not create the project.",
    openProjectFailed: "Could not open the project.",
    importImagesFailed: "Could not import images.",
    revealProjectFailed: "Could not show the project folder.",
    saveProjectFailed: "Could not save the project.",
    saveBeforeOpenFailed:
      "The previous project could not be saved, so opening the new project was stopped.",
    generateFailed: "Image generation failed.",
  },
  debugError: {
    title: "Error details",
    view: "View error details",
    close: "Close",
    copy: "Copy error details",
    copied: "Copied",
    provider: "Model service",
    model: "Model",
    occurredAt: "Occurred at",
    message: "Current message",
    raw: "Raw error",
    payload: "Request payload",
    stack: "Call stack",
  },
  generationError: {
    canvasNotReady: "The CoreStudio board is not ready yet.",
    missingSelectionReference:
      "No usable selection reference is available. Select the elements again and retry.",
    geminiInvalidKey:
      "The Gemini API Key is invalid. Generate a new key in Google AI Studio and save it.",
    geminiNotConfigured:
      "The Gemini API Key is not configured. Complete the setup in Application Settings.",
    zenmuxInsufficientBalance:
      "Your ZenMux balance is too low. This model requires a positive account balance.",
    zenmuxInvalidKey:
      "The ZenMux API Key is invalid. Check the API Key and account status in ZenMux.",
    zenmuxNotConfigured:
      "The ZenMux API Key is not configured. Complete the setup in Application Settings.",
    falInvalidKey: "The fal API Key is invalid. Check it and save again.",
    seedreamApiKeyInvalid:
      "Volcengine Ark / Seedream API Key authentication failed (401). Only an API Key Secret created in the Volcengine Ark console is currently supported; an API Key ID is not required. API keys created in the main-account key list or for IAM users are not currently supported.",
    seedreamModelNotOpen:
      "The Volcengine Ark / Seedream model is not activated. Activate the current model in the Volcengine Ark console before trying again.",
    providerInvalidKey: (provider: string) =>
      `The ${provider} API Key is invalid. Check it in Application Settings and save again.`,
    providerNetwork: (provider: string) =>
      `Could not connect to ${provider}. Check the service URL and network connection.`,
    modelNotFound: (provider: string) =>
      `${provider} could not find the current model. Check the model ID in Application Settings.`,
    unsupportedParameters:
      "The current model does not support these generation parameters. Adjust the size, count, or reference images and try again.",
  },
  about: {
    title: "About CoreStudio",
    close: "Close",
    closeLabel: "Close About",
    versionLabel: "Version",
    versionUnknown: "Unknown",
    description:
      "A local-first AI board for industrial design, built to organize references, generate concepts, and preserve the design process.",
  },
  menu: {
    currentProject: (name: string) => `Current project: ${name}`,
    file: "File",
    newProject: "New Project",
    openProject: "Open Project",
    exportImage: "Export image…",
    switchProject: "Switch Project...",
    boardLinkInstruction: "Open and connect this CoreStudio board in Agent:",
    boardLinkInstructionCopied:
      "Board link instruction copied. Paste and send it to Agent.",
    boardAddressUnavailable:
      "The Board address is unavailable. Make sure Agent Bridge is enabled.",
    openProjectSafe: "Open Project in Safe Mode",
    recentProjects: "Recent Projects",
    version: "Version",
    projectMaintenance: "Project Maintenance",
    inspectProjectHealth: "Check Current Project Health",
    repairProjectThumbnails: "Repair Current Project Data",
    cleanProjectCache: "Clean Current Project Cache",
    importImages: "Import Images",
    revealProject: "Show Project Folder",
    generate: "Generate",
    generateImage: "Generate Image",
    providers: "Model Services",
    edit: "Edit",
    undo: "Undo",
    redo: "Redo",
    cut: "Cut",
    copy: "Copy",
    paste: "Paste",
    selectAll: "Select All",
    settings: "Settings",
    appSettings: "Application Settings",
    aboutAndUpdates: "About & Updates",
    quit: "Quit CoreStudio",
  },
  applicationSettings: {
    advanced: "Advanced settings",
    title: "Application Settings",
    close: "Close",
    categoriesLabel: "Settings categories",
    general: "General",
    imageGeneration: "Image Integrations",
    agentIntegration: "Agent Integrations",
    experimental: "Experimental Features",
    about: "About",
    language: "Language",
    languageDescription:
      "Choose the language used by CoreStudio and the board interface.",
    languageSystem: "Use system language",
    languageChinese: "简体中文",
    languageEnglish: "English",
    appearance: "Appearance",
    appearanceDescription: "Choose light or dark appearance for CoreStudio.",
    themeLight: "Light",
    themeDark: "Dark",
    inputDevice: "Input device",
    inputDeviceDescription:
      "Choose whether scrolling pans or zooms the canvas.",
    inputDeviceAuto: "Auto",
    inputDeviceTrackpad: "Trackpad",
    inputDeviceMouse: "Mouse",
    trackpadZoomSpeed: "Trackpad zoom speed",
    trackpadZoomSpeedDescription:
      "Adjust the canvas response to pinch gestures. Changes apply immediately.",
    trackpadZoomSpeedSlowest: "Slow",
    trackpadZoomSpeedSlow: "Slower",
    trackpadZoomSpeedStandard: "Standard",
    trackpadZoomSpeedFast: "Faster",
    trackpadZoomSpeedFastest: "Fast",
    discardTitle: "Discard unsaved changes?",
    discardDescription: "Changes on this page have not been saved.",
    continueEditing: "Continue editing",
    discardChanges: "Discard changes",
    aboutPage: {
      version: "Version",
      repository: "Repository",
      dependencies: "Key Open Source Dependencies",
      dependenciesDescription:
        "These versions come from the current build configuration and update with the application.",
      update: {
        indicator: "Update available",
        title: "Software Update",
        description:
          "Quietly check the latest stable release. You decide when to download and install it.",
        check: "Check for Updates",
        checking: "Checking…",
        availableTitle: (version: string) =>
          `CoreStudio ${version} is available`,
        availableDescription: (version: string) =>
          `You are using CoreStudio ${version}. A newer release is available.`,
        incompatibleTitle: (version: string) =>
          `CoreStudio ${version} has been released`,
        incompatibleDescription: (systemVersion: string) =>
          `This release requires macOS ${systemVersion} or later.`,
        upToDate: "CoreStudio is up to date",
        failureTitle: "Unable to check for updates",
        failureDescriptions: {
          network:
            "Could not connect to the update service. Check your network or proxy settings and try again.",
          timeout: "The update service timed out. Try again later.",
          serviceNotConfigured:
            "The update service has not been deployed correctly. Try again later.",
          serviceUnavailable:
            "The update service is temporarily unavailable. Try again later.",
          serviceError:
            "The update service returned an error. Try again later.",
          invalidResponse:
            "The update information could not be read. Try again later.",
          unsupported: "This version does not support checking for updates.",
          unknown:
            "An unknown error occurred while checking for updates. Try again later.",
        },
        openDownload: "Go to Download",
        viewNotes: "View Release Notes",
      },
    },
    imageGenerationPage: {
      composerVisibilityTitle: "Enable built-in generation",
      composerVisibilityLabel: "Enable built-in generation",
      composerVisibilitySaveFailed: "Could not save the generation preference.",
      servicesTitle: "Image Sources",
      secondarySettingsLabel: "Additional Settings",
      addService: "Add Source",
      back: "← Back to Image Integrations",
      selectProvider: "Choose an Image Source",
      selectProviderDescription:
        "Choose a source, then enter the settings it requires.",
      addProvider: (label: string) => `Add ${label}`,
      compatibleProviderDescription:
        "Connect a service compatible with OpenAI Images",
      builtInProviderDescription: "Use CoreStudio's built-in integration",
      editProvider: (label: string) => `Edit ${label}`,
      defaultStatus: "Default",
      emptyTitle: "No image source added",
      emptyDescription: "Add a source to generate images from the board.",
      catalogTitle: "Model Catalog",
      catalogPublishedAt: (date: string) => `Updated ${date}`,
      catalogBuiltin: "Built-in catalog",
      catalogRepositoryAction: "Update Source",
      catalogOpenRepository: "Open the model catalog repository",
      catalogCheck: "Check for Updates",
      catalogUpdating: "Checking…",
      catalogUpdated: "Updated",
      catalogUpdateFailed: "Model catalog update failed",
      catalogUpdateUnsupported: "This version cannot update the model catalog.",
    },
    providerEditor: {
      description:
        "Configure credentials and the models available on the board.",
      serviceName: "Service Name",
      keepCurrentKey: "Leave blank to keep the current key",
      pasteApiKey: "Paste API Key",
      apiKeySecret: "API Key Secret",
      seedreamApiKeySources:
        "Only an API Key Secret created in the Volcengine Ark console is supported; an API Key ID is not required. API keys created in the main-account key list or for IAM users are not currently supported.",
      seedreamSetup: {
        apiKeyAction: "Get API Key",
        apiKeyActionLabel: "Get API Key (opens in browser)",
        apiKeyHint:
          "Paste the API Key Secret created in the Volcengine Ark console, not the API Key ID. Leave this blank to keep an existing key.",
        modelAction: "Activate or Manage Models",
        modelActionLabel: "Activate or Manage Models (opens in browser)",
        modelHint:
          "The selected model must be activated under Open Management → Vision Models. The console may require cross-service authorization and acceptance of model terms.",
        documentationAction: "View Official API Docs",
        documentationActionLabel: "View Official API Docs (opens in browser)",
        failedTitle: "Verification failed",
        failedDescription:
          "Check the latest error, API Key Secret, and model activation status. Save your changes, then verify again.",
        lastCheckedAt: (value: string) => `Last verified: ${value}`,
      },
      modelId: "Model ID",
      modelUsage: "Model Usage",
      capabilityPending: "Enter a model ID to detect its usage",
      capabilityAutoStatus: "Detected automatically from the model ID",
      capabilityManualStatus: "Adjusted manually",
      adjustCapabilities: "Adjust manually",
      restoreAutomaticCapabilities: "Restore automatic detection",
      supportsReferenceImages: "Supports reference images",
      sizeControl: "Size control",
      aspectRatioSize: "Control by aspect ratio",
      exactSize: "Control by width and height",
      supportsSeed: "Supports seed",
      supportsImageCount: "Supports multiple outputs",
      capabilitySummary: {
        referenceImages: "Reference images",
        textOnly: "Text only",
        aspectRatio: "Aspect ratio sizing",
        exactSize: "Width and height sizing",
        seed: "Seed",
        imageCount: "Multiple outputs",
      },
      defaultModel: "Default Model",
      advancedSettings: "Advanced Settings",
      advancedSettingsDescription: "Add a custom model (optional)",
      customModelCount: (count: number) => `${count} custom models added`,
      customModels: "Custom Models",
      remove: "Remove",
      removeModel: (name: string) => `Remove model ${name}`,
      displayName: "Display Name",
      adapterType: "API Type",
      addCustomModel: "Add Custom Model",
      discardDraft: "Discard Changes",
      saved: "Saved",
      saveFailed: "Save failed",
      deleteConfirmation: (name: string) =>
        `Delete the ${name} configuration? It will no longer appear in the board's provider list.`,
      deleteService: "Delete Service",
      saving: "Saving...",
      save: "Save",
      saveConfiguration: "Save Configuration",
      adapters: {
        "gemini-generate-content": "Gemini official API",
        "zenmux-vertex-generate-content": "ZenMux Vertex: Gemini / Nano Banana",
        "zenmux-vertex-gpt-image": "ZenMux Vertex: Image API",
        "zenmux-openai-images": "ZenMux OpenAI: Image API",
        "fal-image": "fal.ai image API",
        "jimeng-image": "Volcengine Ark Seedream API",
        "openai-images": "OpenAI Images API",
        "openrouter-chat-image": "OpenRouter Chat image API",
      },
    },
    agentPage: {
      description: "Connect a local Agent to a project.",
      refresh: "Check Again",
      loading: "Checking Agent integration...",
      detectionFailed: "Unable to complete the check",
      readStatusFailed: "Could not read the local integration status.",
      installOnDevice: "Local installation",
      repairWithAgent: "Hand off to Agent if needed",
      stateTitle: {
        install: "Not installed",
        update: "Update available",
        repair: "Installation incomplete",
        ready: "Installed",
        error: "Unable to complete the check",
      },
      copyToAgent: "Copy for Agent",
      installAction: {
        install: "Install Agent Integration",
        update: "Update Agent Integration",
        repair: "Repair Agent Integration",
        ready: "Reinstall",
        error: "Reinstall",
      },
      installing: "Installing...",
      installFailed: "Agent integration installation failed",
      removeAction: "Remove Agent Integration",
      removing: "Removing...",
      removeFailed: "Could not remove the Agent integration",
      removeDescription:
        "Removes the managed Skill and its legacy links. The CLI remains available.",
      projectNeeded: "Open a project first",
      connected: "An Agent is connected to this project",
      disconnected: "No Agent connected to this project",
      copied: "Copied",
      environmentChecks: "Environment Checks",
      environmentChecksDescription:
        "Checks local CLI, Skill files, and version records; it does not establish an Agent task connection.",
      checkStatus: {
        ready: "Ready",
        missing: "Missing",
        outdated: "Update needed",
        broken: "Repair needed",
      },
      checkLabel: {
        cli: "CoreStudio CLI",
        skill: "CoreStudio Skill",
        compatibility: "Integration compatibility",
      },
      checkDetail: {
        cliReady: (executablePath: string) => `Executable: ${executablePath}`,
        cliMissing: (executablePath: string) =>
          `Executable not found: ${executablePath}`,
        skillReady:
          "The CoreStudio Skill file for Agent exists; start a new task to load it.",
        skillMissing: "The CoreStudio Skill is not installed for Agent.",
        compatibilityReady: (integrationVersion: string) =>
          `Integration ${integrationVersion}; local CoreStudio session discovery is available.`,
        compatibilityOutdated: (
          installedVersion: string,
          integrationVersion: string,
        ) =>
          `Integration ${installedVersion} is installed; ${integrationVersion} is required.`,
        compatibilityBroken:
          "The integration record is incomplete or could not be read.",
        compatibilityMissing: "No integration installation record was found.",
        unknownVersion: "unknown version",
      },
      agentPermissions: "Agent Permissions",
      imageGenerationPermissionTitle:
        "Allow Agent to use CoreStudio image generation",
      imageGenerationPermissionDescription:
        "All connected tasks can use the selected image service. Generated images consume provider quota.",
      imageGenerationPermissionLabel:
        "Allow Agent to use CoreStudio image generation",
      imageGenerationPermissionSaveFailed:
        "Could not save the Agent image generation permission.",
      imageGenerationNotConfigured:
        "No image generation service is configured. After enabling permission, select a service and model in Image Integrations.",
      openImageIntegrations: "Open Image Integrations",
      bridgeDisabledPermissionNote:
        "Permission is saved and will take effect after Agent Bridge is enabled.",

      copyMcp: "Copy MCP configuration",
      copySkill: "Copy Skill path",
    },
  },
  agentUi: {
    conversationTitle: "Agent Conversation",
    currentConversation: "Current conversation",
    imageAssetsTitle: "Image Assets",
    imageAssetsList: "Image assets",
    imageAssetSearch: "Search image assets",
    imageAssetFilter: "Filter image assets by type",
    imageAssetFilterAll: "All",
    imageAssetFilterGenerated: "Generated",
    imageAssetFilterImported: "Imported",
    imageAsset: {
      imported: "Imported image",
      untitledGenerated: "Untitled generation",
      agentGenerated: "Agent-generated image",
      coreStudioGenerated: "CoreStudio-generated image",
      onBoard: "On canvas",
      reference: "Reference",
      unused: "Unused",
    },
    integration: {
      status: {
        disabled: "Agent integration off",
        connected: "Agent connected",
        waitingProject: "Agent integration on",
        unready: "Agent not ready",
      },
      badge: {
        disabled: "Off",
        connected: "Online",
        waitingProject: "Waiting for project",
        unready: "Disconnected",
      },
      collaboration: {
        disabledStatus: "Not enabled",
        disabledDescription:
          "Once enabled, Agent can view the current canvas and safely write back results.",
        readyStatus: "Available",
        readyDescription: "Agent can access the current project.",
        waitingProjectStatus: "Open a project first",
        waitingProjectDescription:
          "The connection is enabled. Open a project to use it in Agent.",
        unavailableStatus: "Temporarily unavailable",
        unavailableDescription:
          "The connection is not ready. Try again shortly or view connection details.",
      },
      bridgeNotStarted: "Not started",
      bridgeStarted: "Local bridge started",
      cliDiscoverable: "Can auto-discover the current session",
      cliEnableToDiscover: "Enable the connection for discovery",
      boardLinkReady: "Copy Board link",
      boardLinkWaiting: "Waiting for Board link",
      boardLinkNotReady: "Agent Board link is not ready.",
      boardLinkCopied: "Agent Board link copied.",
      cliEnvironmentNotReady:
        "CLI environment variables are not ready. Enable Agent integration and open a project first.",
      cliEnvironmentCopied: "CLI environment variables copied.",
      startup: {
        connecting: "Connecting to desktop app",
        disconnected: "Desktop app disconnected",
        connectionDescription:
          "Make sure the CoreStudio desktop app is still running, then refresh the connection status.",
        refresh: "Refresh connection status",
        openingProject: "Opening the current desktop project",
        currentProject: (name: string) => `Current project: ${name}`,
        loadingProject:
          "The local bridge is connected. Loading the current desktop project.",
        reloadBoard: "Reload current board",
      },
      composer: {
        unavailable: "Agent unavailable",
        enableFirst: "Agent unavailable",
        taskRunning: "Current task is in progress",
        unavailableSentence: "Agent unavailable.",
        enableFirstSentence: "Agent unavailable.",
      },
    },
  },
  agentBoard: {
    showArtifact: "Show new artifact",
    showArtifactWithTask: (taskName: string) => `Show new artifact · ${taskName}`,
    showArtifacts: (count: number, taskName?: string) =>
      taskName
        ? `Show ${count} new artifacts · ${taskName}`
        : `Show ${count} new artifacts`,
    dismissArtifact: "Dismiss delivery hint",
    materials: {
      title: "Materials & Folders",
      canvasTab: "On Canvas",
      linkedTab: "Linked Folders",
      searchPlaceholder: "Search canvas or linked files…",
      refresh: "Refresh folders",
      emptyCanvas: "No materials on canvas yet",
      emptyCanvasFiltered: "No matching canvas materials",
      emptyLinked: "No linked folders yet",
      emptyLinkedHint:
        "Add folders in the desktop app. Drag files onto the canvas to copy them into the project.",
      emptyLinkedFiles: "No placeable files in this folder",
      placeAction: "Place on canvas",
      placing: "Placing…",
      placedNotice: (name: string) => `Placed "${name}" on canvas as an independent copy`,
      unsupportedType: "Desktop only",
      quickLook: "Quick Look",
      locate: "Locate on canvas",
      loadError: "Could not load linked folders",
      imageBadge: "IMG",
      htmlBadge: "HTML",
      markdownBadge: "MD",
      fileBadge: "FILE",
    },
    connectionClaim: {
      title: "This board is waiting for an Agent",
      targetProjectLabel: "Project about to connect",
      returnToProjectSelection: "Back to project selection",
      currentStateTitle: "Current status",
      currentStateDescription:
        "CoreStudio and the project are ready, but this board page is not connected to a local Agent conversation yet, so the canvas cannot open.",
      nextStepTitle: "What to do next",
      nextStepDescription:
        "Copy the connection instruction below, return to the local Agent conversation where you want to use this board, then paste and send it.",
      completionTitle: "What happens next",
      completionDescription:
        "The Agent will connect this board. When the connection succeeds, this page will open the editable canvas automatically. You do not need to refresh or reopen it.",
      copyAction: "Copy connection instruction",
      copying: "Copying…",
      copySucceeded:
        "Connection instruction copied. Return to your local Agent, then paste and send it.",
      copyFailed: "Copy failed. Try again.",
      clipboardInstruction:
        "Connect this CoreStudio board, then confirm that the page opened the editable canvas.",
    },
    errors: {
      missingConfig: "The Agent Board link is missing bridge or projectToken.",
      unrecognizedBridgeData: "Agent Bridge returned unrecognized data.",
      refreshFailed: "Could not refresh Agent Board.",
    },
    expiredConnectionTitle: "This built-in board connection has expired",
    expiredConnectionDescription:
      "Previous board links stop working after CoreStudio restarts or switches projects. Return to the current local Agent conversation and reopen CoreStudio Agent Board.",
    missingConnectionTitle: "Connection information missing",
    missingConnectionDescription:
      "Copy the Agent Board link from the CoreStudio desktop app, then open it in a browser available to the current Agent.",
    defaultTitle: "CoreStudio Agent Board",
    description:
      "View the current CoreStudio board in a browser available to your local Agent. Write-back goes through Local Bridge.",
    loadingBuiltInTitle: "Loading built-in board",
    loadingBuiltInDescription:
      "Please wait while CoreStudio prepares Agent Board.",
    refreshing: "Refreshing",
    refresh: "Refresh",
    loadingBoard: "Loading board",
    waitingForBoard: "Waiting for the current project board",
    boardStatus: "Board status",
    currentProject: "Current project",
    noProject: "No project open",
    boardSyncedAt: (time: string) => `Board synced at ${time}`,
    boardSummary: "Board summary",
    elements: "Elements",
    images: "Images",
    text: "Text",
    selection: "Selection",
    selectedCount: (count: number) => `${count} selected`,
    noSelection: "None",
    imageLoading: "Image loading",
    missingImages: (count: number) =>
      `${count} ${count === 1 ? "image" : "images"} failed to load`,
    missingImagesDescription:
      "Refresh the status, or check the project assets in the desktop app.",
    selectionContext: {
      label: "Current canvas selection",
      empty: "No canvas elements selected",
      previews: "Selected element previews",
      imagePreview: (index: number) => `Image ${index}`,
      imagePlaceholder: "Image",
      textIndicator: (count: number) =>
        `${count} text ${count === 1 ? "element" : "elements"}`,
      shapeIndicator: (count: number) =>
        `${count} ${count === 1 ? "shape" : "shapes"}`,
      snapshotInstruction:
        "Use the CoreStudio Skill to process the following fixed canvas selection reference.",
      copyReference: "Copy reference",
      clearSelection: "Clear selection",
      copySucceeded: "Copied. Paste into the Agent composer to use it.",
      copyFailed: "Copy failed. Try again.",
      imageSummary: (count: number) =>
        `${count} ${count === 1 ? "image" : "images"}`,
      textSummary: (count: number) =>
        `${count} text ${count === 1 ? "element" : "elements"}`,
      shapeSummary: (count: number) =>
        `${count} ${count === 1 ? "shape" : "shapes"}`,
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
          `${elements} elements`,
          images ? `${images} ${images === 1 ? "image" : "images"}` : null,
          text ? `${text} text` : null,
          shapes ? `${shapes} ${shapes === 1 ? "shape" : "shapes"}` : null,
        ]
          .filter(Boolean)
          .join(" · "),
    },
  },
  sideDock: {
    close: (title: string) => `Close ${title}`,
  },
  selectionReference: {
    text: "Text",
    textLabel: (text: string) => `Text: ${text}`,
    image: "Image",
    element: "Element",
    shapes: {
      rectangle: "Rectangle",
      diamond: "Diamond",
      ellipse: "Ellipse",
      arrow: "Arrow",
      line: "Line",
      freedraw: "Drawing",
      frame: "Frame",
      embeddable: "Embed",
    },
  },
  helpers: {
    referenceSummary: (elementCount: number, textCount: number) =>
      textCount
        ? `${elementCount} elements selected, including ${textCount} text element${
            textCount === 1 ? "" : "s"
          }.`
        : `${elementCount} elements selected.`,
    referenceInlineStatus: (enabled: boolean, elementCount: number) =>
      enabled ? `Referenced: ${elementCount}` : `Selected: ${elementCount}`,
    customModelPlaceholder: {
      gemini: "For example, gemini-next-image-preview",
      zenmux: "For example, google/gemini-next-image-preview",
      fal: "For example, fal-ai/flux-pro-next",
      jimeng: "For example, doubao-seedream-next",
      openai: "For example, gpt-image-next",
      openrouter: "For example, google/gemini-next-image-preview",
      "openai-compatible": "For example, vendor/image-model",
    },
    imageSource: {
      generated: "AI-generated",
      imported: "Imported",
    },
    imageGenerationOrigin: {
      corestudio: "Generated by CoreStudio",
      "agent-board": "Agent",
    },
    providerStatus: {
      success: "Connected",
      error: "Connection failed",
      unknown: "Saved, awaiting validation",
      notConfigured: "Not configured",
    },
  },
  projectDataReport: {
    confirmImage: "Accept this image",
    confirmingImage: "Accepting…",
    title: {
      checkAndRepair: "Data check and repair details",
      repair: "Data repair details",
      check: "Data check details",
    },
    close: "Close",
    severity: {
      error: "Error",
      warning: "Warning",
      info: "Info",
    },
    resolution: {
      repairable: "Repairable",
      manual: "Manual action",
      info: "Information",
    },
    summary: {
      repairable: "Repairable items",
      projectCounts: (
        imageRecordCount: number,
        generatedImageRecordCount: number,
        sceneImageFileCount: number,
      ) =>
        `This project has ${imageRecordCount} image records, including ${generatedImageRecordCount} generation records, with ${sceneImageFileCount} images referenced on the board.`,
    },
    recordState: {
      title: "Image status",
      description:
        "Image status is based on the relationship between project assets, board elements, and generation records.",
      onBoard: "On board",
      repairable: "Repairable",
      manual: "Needs manual review",
    },
    repairResult: {
      title: "Last repair result",
      description:
        "Specific reasons appear only in the details so the completion message stays concise.",
      rebuiltCache: "Rebuilt cache",
      skipped: "Skipped",
      failed: "Failed",
      restoredToBoard: "Restored to board",
      repairedSources: (count: number) => `Restored sources: ${count}`,
      notRestoredToBoard: (count: number) => `Not restored to board: ${count}`,
      backup: (path: string) => `Backup: ${path}`,
      failedDetails: "Repair failures",
      skippedDetails: "Skipped items",
      detailDescription:
        "Images that need attention during project data repair are listed here.",
    },
    count: {
      items: (count: number) => `${count} ${count === 1 ? "item" : "items"}`,
      repairable: (count: number) => `${count} repairable`,
      manual: (count: number) => `${count} manual`,
      info: (count: number) => `${count} informational`,
    },
    fields: {
      type: (value: string) => `Type: ${value}`,
      path: (value: string) => `Path: ${value}`,
      reason: (value: string) => `Reason: ${value}`,
      nextStep: (value: string) => `Next step: ${value}`,
      resolution: (label: string, summary: string) => `${label}: ${summary}`,
    },
    fallbackResolution: {
      repairable: "Repairable: Project data repair will attempt to fix this.",
      manual: "Manual action: Review the suggestion above.",
    },
    healthy: "No issues need attention.",
    issueMeta: {
      "scene-parse-failed": {
        title: "Board file cannot be parsed",
        description: "scene.excalidraw.json does not contain valid board data.",
        suggestion:
          "Restore the board file from a backup or an earlier version.",
      },
      "missing-image-record": {
        title: "Board image is missing an index record",
        description:
          "The board contains an image element with no matching entry in image-records.json.",
        suggestion: "Recreate the index entry or import the image again.",
      },
      "missing-asset-file": {
        title: "Missing original image file",
        description:
          "The index entry still exists, but the original image file is missing from assets.",
        suggestion:
          "Restore the original image from a backup or remove its record.",
      },
      "missing-thumbnail-cache": {
        title: "Image cache needs rebuilding",
        description:
          "The original image exists, but the display cache used to open the project quickly is incomplete.",
        suggestion: "Run project data repair to rebuild this cache.",
      },
      "missing-preview-cache": {
        title: "Preview cache has not been generated",
        description:
          "The high-resolution preview cache has not been generated. Project data is still intact.",
        suggestion: "No manual action is usually needed.",
      },
      "orphan-image-record": {
        title: "Project image is not on the board",
        description:
          "The image record and asset file exist, but the current board has no matching image element.",
        suggestion:
          "Run project data repair to restore readable images to the board.",
      },
      "orphan-generated-record": {
        title: "Generated image is not on the board",
        description:
          "The generated asset and record exist, but the current board has no matching image element, so the generation list may not be able to locate it.",
        suggestion:
          "Run project data repair to restore readable generated images to the board.",
      },
      "incomplete-generation-record": {
        title: "Incomplete generation record metadata",
        description:
          "The generated image is missing its origin. Prompts may be empty, but the origin is required to distinguish CoreStudio from Agent output.",
        suggestion:
          "Repair assigns legacy records a CoreStudio origin. New writes are validated and rejected when required data is missing.",
      },
      "broken-parent-link": {
        title: "Previous image in edit chain is missing",
        description:
          "An image record points to a parent image that does not exist.",
        suggestion:
          "Restore the parent image record or remove the broken link.",
      },
      "broken-prompt-reference": {
        title: "Prompt reference is missing an index record",
        description:
          "A reference image used by a generation record does not exist in image-records.json.",
        suggestion:
          "Restore the reference image index or remove the reference.",
      },
      "inconsistent-provenance": {
        title: "Inconsistent image provenance",
        description: "The image type conflicts with its generation origin.",
        suggestion:
          "Project repair normalizes deterministic legacy data; review other records manually.",
      },
      "record-key-mismatch": {
        title: "Image record ID mismatch",
        description:
          "An image-records.json key does not match the fileId stored in its record.",
        suggestion: "The record is quarantined until it is reviewed manually.",
      },
      "invalid-record-field": {
        title: "Invalid image record field",
        description:
          "An image record contains data that cannot be used safely by the interface.",
        suggestion:
          "The original record and asset remain intact. Review the reported reason.",
      },
      "invalid-provider-metadata": {
        title: "Invalid provider metadata",
        description: "The image provider is not stored as a non-empty string.",
        suggestion:
          "The field is ignored at runtime and can be corrected manually if needed.",
      },
      "external-image-intake": {
        title: "External image intake",
        description: "External images or unfinished intake tasks were found.",
        suggestion: "Inspect, retry or confirm the source in Image intake.",
      },
      "changed-original-file": {
        title: "Original cannot be verified",
        description: "The original content, path or permissions changed.",
        suggestion: "Restore the original or explicitly accept it again.",
      },
      "invalid-writeback-journal": {
        title: "Damaged image writeback journal",
        description:
          "An unfinished image writeback journal cannot be parsed safely.",
        suggestion:
          "The journal and image assets remain intact. Review the journal before writing to this project again.",
      },
    },
    groups: {
      "project-file": {
        title: "Project board file issue",
        description:
          "The project board file cannot be parsed correctly, so some board content may be unreadable.",
        suggestion:
          "Restore the board file from a backup or earlier version, then check the project data again.",
      },
      "missing-file": {
        title: "Missing image files",
        description:
          "Project records still exist, but the local image files cannot be found.",
        suggestion:
          "Restore the original images from a backup or remove the records after confirming they are no longer needed.",
      },
      "missing-board-element": {
        title: "Missing board image elements",
        description:
          "Image assets and records exist, but the current board has no matching image elements, so list items may not be locatable.",
        suggestion:
          "Run project data repair to restore readable images to the board.",
      },
      "record-metadata": {
        title: "Incomplete record metadata",
        description:
          "Image records, generation records, or references are missing required information, which can obscure their origin or context.",
        suggestion:
          "Project data repair handles legacy records that can be completed automatically. Unclear relationships need manual review.",
      },
      "display-cache": {
        title: "Display cache needs attention",
        description:
          "The original images still exist, but thumbnail or preview caches are incomplete.",
        suggestion:
          "Run project data repair to rebuild recoverable display caches.",
      },
    },
    repairReasons: {
      "record-missing": "Missing image record",
      "thumbnail-not-needed": "No action needed",
      "thumbnail-cache-exists": "Cache already exists",
      "thumbnail-source-unreadable": "Original image is unreadable",
      "thumbnail-rebuild-failed": "Display cache incomplete",
      "board-restore-failed": "Board restore failed",
    },
    repairNextActions: {
      "record-missing":
        "This image has no project index record. Confirm whether the original file should be kept and import it again if needed.",
      "thumbnail-not-needed":
        "No action is needed because this image does not require an additional display cache.",
      "thumbnail-cache-exists":
        "No action is needed because the display cache already exists.",
      "thumbnail-source-unreadable":
        "The original image cannot be read. Restore it from a backup or import it again.",
      "thumbnail-rebuild-failed":
        "The original remains usable on the canvas. Retry the cache repair later; there is no need to import the image again.",
      "board-restore-failed":
        "Confirm that the original image is still in the project's assets folder, restore it if needed, then run project data repair again.",
    },
  },
  projectRepair: {
    viewDetails: "View details",
    thumbnailRepairing: (count: number) =>
      `Repairing ${count} image ${count === 1 ? "asset" : "assets"}`,
    thumbnailUnavailable: (count: number) =>
      `${count} image ${
        count === 1 ? "asset is" : "assets are"
      } temporarily unavailable`,
    noProject: "Open a project first.",
    noImages: "This project has no image assets to process.",
    healthCheckFailed: "The project health check failed.",
    healthChecking: "Checking project data",
    healthHealthy: (imageCount: number, generationRecordCount = 0) =>
      generationRecordCount
        ? `Project check complete: ${imageCount} image assets and ${generationRecordCount} generation records match the board.`
        : `Project check complete: ${imageCount} image assets match the board.`,
    healthHasInfo: (infoCount: number) =>
      `Project check complete with no errors or warnings. ${infoCount} informational items are available.`,
    healthNeedsRepair: (
      errorCount: number,
      warningCount: number,
      repairableCount: number,
    ) =>
      `Project check complete: ${errorCount} errors and ${warningCount} warnings found; ${repairableCount} can be handled by project data repair.`,
    thumbnailsFailed: "Project data repair did not complete.",
    cacheCleanFailed: "The project cache could not be cleaned.",
    cacheCleaned: (removedCount: number, removedBytes: number) =>
      removedCount
        ? `Project cache cleaned: removed ${removedCount} cache files and freed ${formatFileSize(
            removedBytes,
          )}.`
        : "Project cache cleaned. There were no cache files to remove.",
    safeModeOpened:
      "Project opened in safe mode. Cache loading and background data repair are paused.",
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
        ? "Project data repair complete. Some images still need review."
        : "Project data repair complete.",
  },
  agentBoardSave: {
    syncing: "Syncing canvas changes…",
    pending: "Synced, writing project…",
    saved: "Canvas changes saved",
    error: "Canvas changes could not be saved",
  },
  projectRenderBoundary: {
    title: "Project interface failed to load",
    unknownError: "An unknown error occurred.",
    backToProjectList: "Back to project list",
  },
};
