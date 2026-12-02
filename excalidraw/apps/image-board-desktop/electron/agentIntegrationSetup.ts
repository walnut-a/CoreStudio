import { getAgentSessionDirectory } from "./agent/sessionPaths";
import { installAgentIntegration } from "./agentIntegrationService";

export async function runIntegrationSetup(
  args: string[],
  context: { homeDir: string; resourcesPath: string; appVersion: string },
) {
  // Older guides supply a client name. It never changes installation or permissions.
  if (args.some((arg) => !/^[a-z][a-z0-9-]*$/.test(arg))) {
    return { ok: false, error: "用法：setup.sh" };
  }
  return installAgentIntegration({
    ...context,
    settingsDirectory: getAgentSessionDirectory({
      platform: "darwin",
      homeDir: context.homeDir,
    }),
  });
}
