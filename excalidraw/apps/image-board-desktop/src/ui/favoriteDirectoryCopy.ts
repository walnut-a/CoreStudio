import { DESKTOP_LANG_CODE } from "./copy";
import type { DesktopLocale } from "./uiTypes";

// Loaded with the materials browser and settings, outside the startup bundle.
const zhCn = {
  favorites: "常用目录",
  manageFavorites: "管理常用目录",
  favorite: "加入常用目录",
  removeFavorite: "移除",
  unfavorite: "从常用目录移除",
  addFavorite: "添加常用目录",
  favoritesScope: "本机所有项目共用。修改常用目录不会影响已关联的文件夹。",
  backToLinked: "返回关联目录",
  folderName: "目录名称",
  chooseFolder: "选择文件夹",
  editFavorite: "编辑",
  saveFavorite: "保存",
  hideFavorite: "隐藏",
  showFavorite: "显示",
  resetFavorite: "恢复默认",
  unavailable: "暂不可用",
  presets: "预置",
  customFolders: "自定义",
  defaultName: "使用文件夹名称",
  unconfigured: "待指定",
  configureFolder: "指定目录",
  hiddenFavorite: "已隐藏",
};

const en: typeof zhCn = {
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
};

const labels: Record<DesktopLocale, typeof zhCn> = { "zh-CN": zhCn, en };

export const getFavoriteDirectoryCopy = () => labels[DESKTOP_LANG_CODE];
