/**
 * Data-access interface. Everything the app persists goes through a Repository.
 * Writes are single operations (see ./ops), never a whole-workspace overwrite,
 * so concurrent users can't clobber each other's data.
 */
import type { WorkspaceId, WorkspaceState } from "@/lib/types";
import type { WorkspaceOp } from "./ops";

export interface Repository {
  /** Load the full state for a workspace, or null if nothing is stored yet. */
  load(workspace: WorkspaceId): Promise<WorkspaceState | null>;
  /** Apply one change. Rejects with a readable message if the server refuses it. */
  apply(workspace: WorkspaceId, op: WorkspaceOp): Promise<void>;
  /** Remove all stored data for a workspace (Admin "Clear all data"). */
  clear(workspace: WorkspaceId): Promise<void>;
}
