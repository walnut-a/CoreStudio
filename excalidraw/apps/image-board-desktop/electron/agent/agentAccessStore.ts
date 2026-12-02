import fs from "fs/promises";
import { randomUUID } from "node:crypto";
import path from "path";

import { getDesktopSettingsDirectory } from "../desktopSettingsDirectory";

const AGENT_ACCESS_SETTINGS_FILE_NAME = "agent-access-settings.json";

export interface AgentAccessSettings {
  enabled: boolean;
  allowImageGeneration: boolean;
}

const defaultAgentAccessSettings = (
  defaultEnabled = false,
): AgentAccessSettings => ({
  enabled: defaultEnabled,
  allowImageGeneration: false,
});

const getAgentAccessSettingsPath = () =>
  path.join(getDesktopSettingsDirectory(), AGENT_ACCESS_SETTINGS_FILE_NAME);

export const normalizeAgentAccessSettings = (
  value: unknown,
): AgentAccessSettings => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return defaultAgentAccessSettings();
  }

  return {
    enabled: (value as Partial<AgentAccessSettings>).enabled === true,
    // Earlier per-client permissions never grant access to every local client.
    allowImageGeneration:
      (value as Partial<AgentAccessSettings>).allowImageGeneration === true,
  };
};

export const loadAgentAccessSettings = async (
  options: { defaultEnabled?: boolean } = {},
): Promise<AgentAccessSettings> => {
  try {
    const contents = await fs.readFile(getAgentAccessSettingsPath(), "utf8");
    return normalizeAgentAccessSettings(JSON.parse(contents));
  } catch (error: any) {
    if (error.code === "ENOENT") {
      return defaultAgentAccessSettings(options.defaultEnabled);
    }
    throw error;
  }
};

let pendingUpdate: Promise<unknown> = Promise.resolve();

export function updateAgentAccessSettings(
  patch: Partial<AgentAccessSettings>,
  defaultEnabled = false,
) {
  const operation = pendingUpdate.then(async () => {
    const current = await loadAgentAccessSettings({ defaultEnabled });
    const next = normalizeAgentAccessSettings({ ...current, ...patch });
    const file = getAgentAccessSettingsPath();
    const temporary = file + ".tmp-" + randomUUID();
    await fs.mkdir(path.dirname(file), { recursive: true });
    try {
      await fs.writeFile(temporary, JSON.stringify(next, null, 2), {
        mode: 0o600,
      });
      await fs.rename(temporary, file);
    } finally {
      await fs.rm(temporary, { force: true });
    }
    return next;
  });
  pendingUpdate = operation.catch(() => {});
  return operation;
}
