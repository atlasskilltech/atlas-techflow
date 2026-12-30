/**
 * "All tickets" on the Work Item Log: the Work Item Log and the Bug & Incident
 * Log side by side, as one list with one count. The two logs stay separate
 * (their own fields, KPIs and SLA); this only reads them. Pure — unit tested.
 */
import type { LogRecord } from "@/lib/types";
import { splitMulti } from "./multi";

export type TicketType = "work" | "bug";

export interface CombinedTicket {
  /** `${logKey}:${record id}` — unique across both logs. */
  key: string;
  logKey: "workItems" | "bugs";
  id: string;
  type: TicketType;
  title: string;
  /** Portal ticket number, when it came from a portal. */
  ref: string | null;
  /** When it was raised: "YYYY-MM-DD" or "YYYY-MM-DDTHH:mm" (IST), as stored. */
  raisedAt: string;
  /** Stored status, shown through statusLabel (bugs: "Done" once resolved, else "To do"). */
  status: string;
  done: boolean;
  /** When it was completed / resolved, as stored. */
  doneAt: string | null;
  assignedTo: string[];
  platform: string[];
  /** Work type of a work item; severity of a bug. */
  kind: string[];
  requestedBy: string[];
  source: string;
}

const str = (v: unknown) => String(v ?? "").trim();

/** A bug has no title field: the first line of its remarks stands in. */
function bugTitle(rec: LogRecord): string {
  const first = str(rec.remarks).split(/\r?\n/)[0] ?? "";
  return first.slice(0, 200) || "Bug / incident";
}

export function combinedTickets(workItems: LogRecord[], bugs: LogRecord[]): CombinedTicket[] {
  const out: CombinedTicket[] = [];
  for (const r of workItems) {
    const date = str(r.dateCreated);
    const time = str(r.createdTime);
    const done = str(r.status) === "Done";
    out.push({
      key: `workItems:${r.id}`,
      logKey: "workItems",
      id: r.id,
      type: "work",
      title: str(r.workItem) || "Work item",
      ref: str(r.syncRef) || null,
      raisedAt: time && (!date || time.startsWith(date)) ? time : date,
      status: str(r.status) || "To do",
      done,
      doneAt: done ? str(r.doneAt) || str(r.completedDate) || null : null,
      assignedTo: splitMulti(r.assignedTo),
      platform: splitMulti(r.platform),
      kind: splitMulti(r.workType),
      requestedBy: splitMulti(r.requestedBy),
      source: str(r.source) || "manual",
    });
  }
  for (const r of bugs) {
    const resolved = str(r.resolvedAt);
    out.push({
      key: `bugs:${r.id}`,
      logKey: "bugs",
      id: r.id,
      type: "bug",
      title: bugTitle(r),
      ref: str(r.syncRef) || null,
      raisedAt: str(r.reportedAt),
      status: resolved ? "Done" : "To do",
      done: !!resolved,
      doneAt: resolved || null,
      assignedTo: splitMulti(r.assignedTo),
      platform: splitMulti(r.platform),
      kind: splitMulti(r.severity),
      requestedBy: splitMulti(r.requestedBy),
      source: str(r.source) || (String(r.id).startsWith("sync:") ? "sync" : "manual"),
    });
  }
  // newest first
  return out.sort((a, b) => b.raisedAt.localeCompare(a.raisedAt));
}

export interface CombinedFilter {
  q?: string;
  type?: "all" | TicketType;
  status?: "all" | "open" | "done";
  /** A roster name, or "all". */
  assignee?: string;
  /** YYYY-MM-DD, on the day it was raised. */
  from?: string;
  to?: string;
}

export function filterCombined(rows: CombinedTicket[], f: CombinedFilter): CombinedTicket[] {
  const q = str(f.q).toLowerCase();
  return rows.filter((t) => {
    if (f.type && f.type !== "all" && t.type !== f.type) return false;
    if (f.status === "open" && t.done) return false;
    if (f.status === "done" && !t.done) return false;
    if (f.assignee && f.assignee !== "all" && !t.assignedTo.includes(f.assignee.trim())) return false;
    const day = t.raisedAt.slice(0, 10);
    if (f.from && (!day || day < f.from)) return false;
    if (f.to && (!day || day > f.to)) return false;
    if (q) {
      const hay = [t.title, t.ref, ...t.assignedTo, ...t.platform, ...t.kind, ...t.requestedBy].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export interface CombinedCounts {
  total: number;
  work: number;
  bugs: number;
  open: number;
  done: number;
}

export function countCombined(rows: CombinedTicket[]): CombinedCounts {
  const c = { total: rows.length, work: 0, bugs: 0, open: 0, done: 0 };
  for (const t of rows) {
    if (t.type === "work") c.work++;
    else c.bugs++;
    if (t.done) c.done++;
    else c.open++;
  }
  return c;
}
