/**
 * Work Item ⇄ Procurement Support Ticket mapping. Pure, exported for tests.
 *
 * A Work Item whose Platform includes "Procurement" is the TechTrack side of a Procurement
 * Support Ticket. The link and sync state live in the record's own data (extra keys the
 * forms don't show):
 *   procurementId / procurementRef / procurementUrl   the ticket (id, TKT-YYYYMM-####, link)
 *   procurementSync / procurementError                "synced" | "failed" (+ why) — retried
 *   syncChangedAt                                     ISO time of the last change (newest wins)
 */
import type { LogRecord, LogValue, Member, StatusFlow } from "@/lib/types";
import { joinMulti, splitMulti } from "@/lib/log/multi";
import { stampStatus } from "@/lib/log/status";
import { istClock, istDay } from "@/lib/utils";

export const WORK_ITEMS = "workItems";
export const STATUSES = ["To do", "In progress", "On hold", "In review", "Done"];

export interface TicketPerson {
  name?: string | null;
  email?: string | null;
}

/** The ticket as Procurement sends it (src/services/techtrackSync.js toDto there). */
export interface InboundTicket {
  procurementId?: number | null;
  ref?: string | null;
  techtrackId?: string | null;
  title?: string | null;
  description?: string | null;
  workType?: string | null;
  subCategory?: string | null;
  priority?: string | null;
  status?: string | null;
  requester?: (TicketPerson & { department?: string | null }) | null;
  raisedBy?: TicketPerson | null;
  assignees?: TicketPerson[] | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  startedAt?: string | null;
  resolvedAt?: string | null;
  url?: string | null;
}

export interface InboundComment {
  key?: string | null;
  author?: TicketPerson | null;
  body?: string | null;
  createdAt?: string | null;
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** Whether this Work Item belongs to Procurement (Platform includes it, any case). */
export function isProcurementItem(rec: { [field: string]: unknown } | null | undefined, platform = "Procurement"): boolean {
  if (!rec) return false;
  const want = platform.trim().toLowerCase();
  return splitMulti(rec.platform as LogValue | undefined).some((p) => p.toLowerCase() === want);
}

/** "datetime-local" / date / ISO text → ISO, or null. */
export function toIso(v: LogValue | undefined): string | null {
  const s = str(v);
  if (!s) return null;
  const d = new Date(s);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

/** Roster names of the people Procurement sent (matched by email), else the name it gave. */
export function assigneeNames(people: TicketPerson[] | null | undefined, roster: Member[]): string[] {
  const out: string[] = [];
  for (const p of people ?? []) {
    const email = str(p?.email).toLowerCase();
    const m = email ? roster.find((r) => str(r.email).toLowerCase() === email) : undefined;
    const name = m?.name || str(p?.name) || email;
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

/** The Work Item → the ticket shape Procurement's /support-tickets/sync takes. */
export function toTicket(rec: LogRecord, roster: Member[], now = new Date()) {
  const byName = new Map(roster.map((m) => [m.name, m.email ?? null]));
  const requesterName = splitMulti(rec.requestedBy)[0] ?? null;
  return {
    techtrackId: rec.id,
    procurementId: Number(rec.procurementId) || null,
    ref: str(rec.procurementRef) || null,
    title: str(rec.workItem),
    description: str(rec.remarks),
    workType: splitMulti(rec.workType),
    status: STATUSES.includes(str(rec.status)) ? str(rec.status) : "To do",
    requester: {
      name: requesterName,
      email: str(rec.procurementRequesterEmail) || null,
      department: splitMulti(rec.department)[0] ?? null,
    },
    assignees: splitMulti(rec.assignedTo).map((name) => ({ name, email: byName.get(name) ?? null })),
    createdAt: toIso(rec.dateCreated),
    updatedAt: toIso(rec.syncChangedAt) ?? now.toISOString(),
    startedAt: toIso(rec.startedAt),
    resolvedAt: toIso(rec.doneAt),
  };
}

/** A new Work Item for a ticket raised in Procurement. */
export function newWorkItem(
  t: InboundTicket,
  roster: Member[],
  flow: StatusFlow | undefined,
  id: string,
  platform = "Procurement",
  now = new Date(),
): LogRecord {
  const status = STATUSES.includes(str(t.status)) ? str(t.status) : "To do";
  const ref = str(t.ref);
  const title = str(t.title);
  const extra = [
    t.priority ? `Priority: ${t.priority}` : "",
    t.subCategory ? `Area: ${t.subCategory}` : "",
  ].filter(Boolean).join(" · ");
  const values: Record<string, LogValue> = {
    dateCreated: istDay(t.createdAt ? new Date(t.createdAt) : now),
    workItem: ref ? `${ref} — ${title}` : title,
    platform,
    department: str(t.requester?.department),
    requestedBy: str(t.requester?.name),
    workType: joinMulti([str(t.workType) || "Support"]),
    assignedTo: joinMulti(assigneeNames(t.assignees, roster)),
    status,
    remarks: [extra, str(t.description)].filter(Boolean).join("\n\n"),
    procurementId: t.procurementId ? String(t.procurementId) : null,
    procurementRef: ref || null,
    procurementUrl: str(t.url) || null,
    procurementRequesterEmail: str(t.requester?.email).toLowerCase() || null,
    procurementSync: "synced",
    syncChangedAt: t.updatedAt ?? now.toISOString(),
  };
  const stamps = flow ? stampStatus(flow, undefined, values, istClock(now), "Procurement") : {};
  return { id, source: "manual", ...values, ...stamps } as LogRecord;
}

/**
 * The changes a later ticket update makes to an existing Work Item: status and assignees,
 * only when it is newer than the item's last change. Returns null when nothing changes.
 */
export function updateFromTicket(
  rec: LogRecord,
  t: InboundTicket,
  roster: Member[],
  flow: StatusFlow | undefined,
  now = new Date(),
): { patch: Record<string, LogValue>; changes: string[] } | null {
  const mine = toIso(rec.syncChangedAt);
  const theirs = t.updatedAt ? new Date(t.updatedAt) : now;
  if (mine && new Date(mine).getTime() > theirs.getTime()) return null; // ours is newer
  const patch: Record<string, LogValue> = {};
  const changes: string[] = [];
  const status = str(t.status);
  if (STATUSES.includes(status) && status !== str(rec.status)) {
    patch.status = status;
    Object.assign(patch, flow ? stampStatus(flow, rec, { ...rec, status }, istClock(now), "Procurement") : {});
    changes.push(`Status ${str(rec.status) || "—"} → ${status}`);
  }
  const names = assigneeNames(t.assignees, roster);
  if (names.length && joinMulti(names) !== joinMulti(splitMulti(rec.assignedTo))) {
    patch.assignedTo = joinMulti(names);
    changes.push(`Assigned to ${names.join(", ")}`);
  }
  if (t.procurementId && str(rec.procurementId) !== String(t.procurementId)) patch.procurementId = String(t.procurementId);
  if (t.ref && str(rec.procurementRef) !== str(t.ref)) patch.procurementRef = str(t.ref);
  if (t.url && str(rec.procurementUrl) !== str(t.url)) patch.procurementUrl = str(t.url);
  if (!Object.keys(patch).length) return null;
  patch.syncChangedAt = t.updatedAt ?? now.toISOString();
  patch.procurementSync = "synced";
  patch.procurementError = null;
  return { patch, changes };
}
