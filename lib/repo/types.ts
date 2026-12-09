/**
 * Data-access interface. Everything the app persists goes through a Repository.
 * The localStorage implementation is swappable for a real database later:
 * only this layer changes (see README → "Swapping in a database").
 */
import type { WorkspaceId, WorkspaceState } from "@/lib/types";

export interface Repository {
  /** Load the full state for a workspace, or null if nothing is stored yet. */
  load(workspace: WorkspaceId): Promise<WorkspaceState | null>;
  /** Persist the full state for a workspace. */
  save(workspace: WorkspaceId, state: WorkspaceState): Promise<void>;
  /** Remove stored state for a workspace (used by "Reset demo data"). */
  clear(workspace: WorkspaceId): Promise<void>;
}
