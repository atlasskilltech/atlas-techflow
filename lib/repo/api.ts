/**
 * Repository backed by the /api/workspace endpoints (MySQL on the server).
 *
 * Runs in the browser and only uses `fetch` — it never imports the DB driver.
 * Changes are sent one at a time, in order (an "add" then "edit" of the same
 * entry must arrive in that order).
 */
import type { WorkspaceId, WorkspaceState } from "@/lib/types";
import type { Repository } from "./types";
import type { WorkspaceOp } from "./ops";

async function errorOf(res: Response, fallback: string): Promise<Error> {
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return new Error(body.error || fallback);
}

export class ApiRepository implements Repository {
  private queue: Promise<unknown> = Promise.resolve();

  private url(ws: WorkspaceId): string {
    return `/api/workspace/${encodeURIComponent(ws)}`;
  }

  async load(ws: WorkspaceId): Promise<WorkspaceState | null> {
    const res = await fetch(this.url(ws), { cache: "no-store" });
    if (!res.ok) throw await errorOf(res, `Could not load workspace (HTTP ${res.status}).`);
    return (await res.json()) as WorkspaceState | null;
  }

  apply(ws: WorkspaceId, op: WorkspaceOp): Promise<void> {
    const run = async () => {
      const res = await fetch(this.url(ws), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(op),
      });
      if (!res.ok) throw await errorOf(res, `Could not save (HTTP ${res.status}).`);
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  async clear(ws: WorkspaceId): Promise<void> {
    await this.queue;
    const res = await fetch(this.url(ws), { method: "DELETE" });
    if (!res.ok) throw await errorOf(res, `Could not clear workspace (HTTP ${res.status}).`);
  }
}
