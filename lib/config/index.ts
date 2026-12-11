import type { WorkspaceConfig } from "@/lib/types";
import { itConfig } from "./it";
import { internalConfig } from "./internal";

/** The two built-in (code-defined) team types. Custom ones come from the Team Type Builder. */
export const WORKSPACES: Record<string, WorkspaceConfig> = {
  it: itConfig,
  internal: internalConfig,
};

export const WORKSPACE_IDS: string[] = ["it", "internal"];

/** A built-in team type's config (custom types: see useTeamTypes / resolveConfig). */
export function getWorkspaceConfig(id: string): WorkspaceConfig | null {
  return Object.hasOwn(WORKSPACES, id) ? WORKSPACES[id] : null;
}

export { itConfig, internalConfig };
