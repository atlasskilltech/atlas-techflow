/**
 * Two-way sync of Work Items (Platform = Procurement) with the Procurement app's Support
 * Tickets. SERVER-ONLY.
 *
 *   TechTrack → Procurement  pushRecord(): after a Procurement work item is added / changed, or
 *     gets a comment here, POST {PROCUREMENT_SYNC_URL}/support-tickets/sync. A failed push leaves
 *     procurementSync = "failed" on the item and the retry loop (startProcurementRetry) sends it
 *     again every 15 minutes.
 *   Procurement → TechTrack  applyInbound(): POST /api/inbound/procurement. A ticket assigned in
 *     Procurement becomes a Work Item here (in PROCUREMENT_SYNC_WORKSPACE, default "internal");
 *     later status / assignee changes and comments follow.
 *
 * Loop guard: what arrives from Procurement is written straight to the store (not through the
 * workspace route), so it is never pushed back; an older change never overwrites a newer one.
 *
 * .env: PROCUREMENT_SYNC_URL, PROCUREMENT_SYNC_SECRET (same value as TECHTRACK_SYNC_SECRET in
 * Procurement), optional PROCUREMENT_SYNC_WORKSPACE, PROCUREMENT_PLATFORM.
 */
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { getRecord, insertRecords, listRoster, writeRecord } from "@/lib/db/workspace";
import { resolveConfig } from "@/lib/db/team-types";
import type { LogRecord, StatusFlow } from "@/lib/types";
import { uid } from "@/lib/utils";
import { sign } from "./sign";
import {
  WORK_ITEMS,
  newWorkItem,
  toTicket,
  updateFromTicket,
  type InboundComment,
  type InboundTicket,
} from "./map";
import { addComment, commentByKey, markSynced, recordsWithUnsynced, unsyncedComments } from "./comments";

export const syncUrl = () => String(process.env.PROCUREMENT_SYNC_URL ?? "").replace(/\/+$/, "");
export const syncSecret = () => String(process.env.PROCUREMENT_SYNC_SECRET ?? "");
export const syncWorkspace = () => String(process.env.PROCUREMENT_SYNC_WORKSPACE || "internal");
export const platformName = () => String(process.env.PROCUREMENT_PLATFORM || "Procurement");
/**
 * RETIRED (Dec 2026): Procurement syncs like every other portal now (lib/portalsync, Portal Activity →
 * Connections → Procurement), so this older Procurement-only path never runs, whatever
 * PROCUREMENT_SYNC_URL / PROCUREMENT_SYNC_SECRET say. Kept only for the shared helpers.
 */
export const procurementSyncEnabled = () => false;

export class InboundError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function flowFor(workspace: string): Promise<StatusFlow | undefined> {
  const config = await resolveConfig(workspace);
  return config?.logs.find((l) => l.key === WORK_ITEMS)?.statusFlow;
}

/** Whether a saved entry should be (re)sent to Procurement. */
/**
 * RETIRED (Dec 2026): Procurement now syncs exactly like the other portals (lib/portalsync, set up on
 * Portal Activity → Connections → Procurement). Nothing is pushed through this path any more.
 */
export function shouldPush(logKey: string, rec: LogRecord | null | undefined): boolean {
  void logKey;
  void rec;
  return false;
}

// ── TechTrack → Procurement ───────────────────────────────────────────────

/** Send one work item (+ comments not yet delivered). Never throws: the outcome is stored on the item. */
export async function pushRecord(workspace: string, recordId: string): Promise<{ ok: boolean; error?: string }> {
  if (!procurementSyncEnabled()) return { ok: false, error: "not configured" };
  const found = await getRecord(workspace, recordId);
  if (!found || !shouldPush(found.logKey, found.record)) return { ok: false, error: "not a Procurement work item" };
  const roster = await listRoster(workspace);
  const pending = await unsyncedComments(workspace, recordId);
  const payload = {
    type: "ticket.upsert",
    ticket: toTicket(found.record, roster),
    comments: pending.map((c) => ({
      key: `techtrack:comment:${c.id}`,
      author: { name: c.authorName, email: c.authorEmail },
      body: c.body,
      createdAt: c.createdAt,
    })),
  };
  const raw = JSON.stringify(payload);
  const ts = String(Date.now());
  let result: { ok: boolean; error?: string; procurementId?: number; ref?: string };
  try {
    const res = await fetch(`${syncUrl()}/support-tickets/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Atlas-Timestamp": ts, "X-Atlas-Signature": sign(raw, ts, syncSecret()) },
      body: raw,
      signal: AbortSignal.timeout(15_000),
    });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; procurementId?: number; ref?: string } | null;
    result = res.ok && body?.ok ? { ok: true, procurementId: body.procurementId, ref: body.ref } : { ok: false, error: body?.error || `Procurement answered ${res.status}` };
  } catch (err) {
    result = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }

  // Re-read so a save that happened meanwhile is not overwritten; only the link / state change.
  const latest = await getRecord(workspace, recordId);
  if (latest) {
    const rec = { ...latest.record } as LogRecord;
    if (result.ok) {
      if (result.procurementId) rec.procurementId = String(result.procurementId);
      if (result.ref) rec.procurementRef = result.ref;
      if (result.procurementId && !rec.procurementUrl) {
        const base = syncUrl();
        rec.procurementUrl = `${base}/support-tickets/${result.procurementId}`;
      }
      rec.procurementSync = "synced";
      rec.procurementError = null;
    } else {
      rec.procurementSync = "failed";
      rec.procurementError = String(result.error ?? "").slice(0, 300);
    }
    await writeRecord(workspace, rec);
  }
  if (result.ok) await markSynced(pending.map((c) => c.id));
  else console.error(`[procurement-sync] push ${recordId} failed: ${result.error}`);
  return { ok: result.ok, error: result.error };
}

/** Background push after a save (never blocks or breaks the save). */
export function pushInBackground(workspace: string, recordId: string): void {
  if (!procurementSyncEnabled()) return;
  void pushRecord(workspace, recordId).catch((err) => console.error("[procurement-sync] push", err));
}

/** Re-send items whose push failed and comments not yet delivered. */
export async function retryPending(): Promise<number> {
  if (!procurementSyncEnabled()) return 0;
  await ensureSchema();
  const ws = syncWorkspace();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT record_id FROM records_techtrack
      WHERE workspace_id = ? AND log_key = ? AND data LIKE '%"procurementSync":"failed"%' LIMIT 100`,
    [ws, WORK_ITEMS],
  );
  const ids = new Set<string>([...rows.map((r) => String(r.record_id)), ...(await recordsWithUnsynced(ws))]);
  for (const id of ids) await pushRecord(ws, id);
  return ids.size;
}

const g = globalThis as unknown as { __procurementRetry?: ReturnType<typeof setInterval> };
export function startProcurementRetry(): void {
  if (!procurementSyncEnabled() || g.__procurementRetry) return;
  g.__procurementRetry = setInterval(() => {
    retryPending().catch((err) => console.error("[procurement-sync] retry failed", err));
  }, 15 * 60_000);
  g.__procurementRetry.unref?.();
  console.log("[procurement-sync] retry of failed pushes every 15 min");
}

// ── Procurement → TechTrack ───────────────────────────────────────────────

async function findByProcurementId(workspace: string, procurementId: number): Promise<LogRecord | null> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT record_id FROM records_techtrack WHERE workspace_id = ? AND log_key = ? AND data LIKE ? LIMIT 1",
    [workspace, WORK_ITEMS, `%"procurementId":"${procurementId}"%`],
  );
  if (!rows[0]) return null;
  return (await getRecord(workspace, String(rows[0].record_id)))?.record ?? null;
}

export async function applyInbound(payload: unknown): Promise<{ ok: true; workItemId: string | null; created: boolean; changes: string[] }> {
  const p = (payload ?? {}) as { type?: string; ticket?: InboundTicket; comments?: InboundComment[] };
  if (p.type !== "ticket.upsert" || !p.ticket) throw new InboundError("Unknown payload", 400);
  const t = p.ticket;
  const procurementId = Number(t.procurementId) || 0;
  if (!procurementId) throw new InboundError("procurementId is required", 400);

  const ws = syncWorkspace();
  const config = await resolveConfig(ws);
  if (!config?.logs.some((l) => l.key === WORK_ITEMS)) throw new InboundError(`Workspace "${ws}" has no Work Item Log`, 500);
  const flow = await flowFor(ws);
  const roster = await listRoster(ws);

  let rec: LogRecord | null = null;
  if (t.techtrackId) {
    const found = await getRecord(ws, String(t.techtrackId));
    if (found && found.logKey === WORK_ITEMS) rec = found.record;
  }
  if (!rec) rec = await findByProcurementId(ws, procurementId);

  let created = false;
  let changes: string[] = [];
  if (!rec) {
    // Owner rule: Procurement only sends a ticket once it is assigned.
    if (!t.assignees?.length || t.status === "Unassigned") return { ok: true, workItemId: null, created: false, changes };
    rec = newWorkItem(t, roster, flow, uid(WORK_ITEMS), platformName());
    await insertRecords(ws, WORK_ITEMS, [rec]);
    created = true;
    changes = ["Created from Procurement"];
  } else {
    const upd = updateFromTicket(rec, t, roster, flow);
    if (upd) {
      rec = { ...rec, ...upd.patch } as LogRecord;
      await writeRecord(ws, rec);
      changes = upd.changes;
    }
  }

  for (const c of p.comments ?? []) {
    const key = String(c?.key ?? "").slice(0, 128);
    if (!key || key.startsWith("techtrack:")) continue; // our own, echoed back
    if (await commentByKey(key)) continue;
    const body = String(c.body ?? "").trim();
    if (!body) continue;
    await addComment({
      workspace: ws,
      recordId: rec.id,
      authorName: c.author?.name ?? "Procurement",
      authorEmail: c.author?.email ?? null,
      body,
      origin: "procurement",
      externalKey: key,
      createdAt: c.createdAt ? new Date(c.createdAt) : undefined,
      synced: true,
    });
    changes.push("Comment");
  }
  return { ok: true, workItemId: rec.id, created, changes };
}
