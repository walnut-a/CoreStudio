// This app-level shortcut remains available in every workspace pane.
export const isSettingsShortcut = (
  event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey">,
) => event.key === "," && (event.metaKey || event.ctrlKey);
