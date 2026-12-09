import type { WorkspaceConfig, WorkspaceId } from "@/lib/types";
import { itConfig } from "./it";
import { internalConfig } from "./internal";

export const WORKSPACES: Record<WorkspaceId, WorkspaceConfig> = {
  it: itConfig,
  internal: internalConfig,
};

export const WORKSPACE_IDS: WorkspaceId[] = ["it", "internal"];

export function getWorkspaceConfig(id: string): WorkspaceConfig | null {
  if (id === "it" || id === "internal") return WORKSPACES[id];
  return null;
}

export function isWorkspaceId(id: string): id is WorkspaceId {
  return id === "it" || id === "internal";
}

export { itConfig, internalConfig };
