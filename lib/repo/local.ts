/** localStorage-backed Repository. Swap this out for a DB-backed one later. */
import type { WorkspaceId, WorkspaceState } from "@/lib/types";
import type { Repository } from "./types";

const PREFIX = "atlas-techflow:v1:";

function key(ws: WorkspaceId): string {
  return `${PREFIX}${ws}`;
}

export class LocalStorageRepository implements Repository {
  async load(ws: WorkspaceId): Promise<WorkspaceState | null> {
    if (typeof window === "undefined") return null;
    try {
      const raw = window.localStorage.getItem(key(ws));
      if (!raw) return null;
      return JSON.parse(raw) as WorkspaceState;
    } catch {
      return null;
    }
  }

  async save(ws: WorkspaceId, state: WorkspaceState): Promise<void> {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(key(ws), JSON.stringify(state));
  }

  async clear(ws: WorkspaceId): Promise<void> {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(key(ws));
  }
}

export const repository: Repository = new LocalStorageRepository();
