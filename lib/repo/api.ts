/**
 * Repository backed by the /api/workspace endpoints (MySQL on the server).
 *
 * Runs in the browser and only uses `fetch` — it never imports the DB driver.
 * Writes are debounced so a burst of edits collapses into one request, and a
 * localStorage fallback keeps the app usable if the API/DB is briefly
 * unreachable.
 */
import type { WorkspaceId, WorkspaceState } from "@/lib/types";
import type { Repository } from "./types";

const SAVE_DEBOUNCE_MS = 400;

export class ApiRepository implements Repository {
  private pending = new Map<WorkspaceId, { state: WorkspaceState; timer: ReturnType<typeof setTimeout> }>();

  constructor(private readonly fallback?: Repository) {}

  private url(ws: WorkspaceId): string {
    return `/api/workspace/${encodeURIComponent(ws)}`;
  }

  async load(ws: WorkspaceId): Promise<WorkspaceState | null> {
    try {
      const res = await fetch(this.url(ws), { cache: "no-store" });
      if (!res.ok) throw new Error(`load ${ws} -> HTTP ${res.status}`);
      return (await res.json()) as WorkspaceState | null;
    } catch (err) {
      console.error("[repo] load failed, falling back to local cache:", err);
      return this.fallback ? this.fallback.load(ws) : null;
    }
  }

  async save(ws: WorkspaceId, state: WorkspaceState): Promise<void> {
    // Keep a local cache immediately so nothing is lost if the tab closes.
    void this.fallback?.save(ws, state);

    const existing = this.pending.get(ws);
    if (existing) clearTimeout(existing.timer);
    const timer = setTimeout(() => void this.flush(ws), SAVE_DEBOUNCE_MS);
    this.pending.set(ws, { state, timer });
  }

  private async flush(ws: WorkspaceId): Promise<void> {
    const entry = this.pending.get(ws);
    if (!entry) return;
    this.pending.delete(ws);
    try {
      const res = await fetch(this.url(ws), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(entry.state),
      });
      if (!res.ok) throw new Error(`save ${ws} -> HTTP ${res.status}`);
    } catch (err) {
      console.error("[repo] save failed (kept in local cache):", err);
    }
  }

  async clear(ws: WorkspaceId): Promise<void> {
    const existing = this.pending.get(ws);
    if (existing) {
      clearTimeout(existing.timer);
      this.pending.delete(ws);
    }
    void this.fallback?.clear(ws);
    try {
      const res = await fetch(this.url(ws), { method: "DELETE" });
      if (!res.ok) throw new Error(`clear ${ws} -> HTTP ${res.status}`);
    } catch (err) {
      console.error("[repo] clear failed:", err);
    }
  }
}
