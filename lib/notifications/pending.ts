/**
 * "Pending for you": the tickets a person still has to take up — log entries
 * assigned to them whose status isn't done yet (To do, In progress, On hold …)
 * and portal tickets assigned to them that aren't resolved. Overdue and urgent
 * ones first. Pure and client-safe; the server route gathers the records
 * (app/api/notifications/pending/route.ts).
 */
import type { LogDef, LogRecord, LogValue, WorkspaceConfig } from "@/lib/types";
import { splitMulti } from "@/lib/log/multi";

export interface PendingItem {
  /** Stable id: "log:<workspace>:<log>:<id>" or "portal:<id>". */
  key: string;
  source: "log" | "portal";
  /** Where it lives: the log's label, or the portal's name. */
  where: string;
  ref: string | null;
  title: string;
  status: string;
  priority: string | null;
  /** YYYY-MM-DD or ISO; null when unknown. */
  createdAt: string | null;
  dueAt: string | null;
  overdue: boolean;
  /** In-app page that opens it (logs) … */
  href: string | null;
  /** … or the portal's own page (portal tickets). */
  url: string | null;
  /** For a log entry: what OPEN_RECORD_EVENT needs. */
  workspace?: string;
  logKey?: string;
  recordId?: string;
}

/** Statuses that mean finished. */
const DONE_WORDS = ["done", "completed", "closed", "resolved", "cancelled", "canceled", "rejected", "invalid", "merged"];

export function isDone(log: LogDef, status: string): boolean {
  const s = status.trim().toLowerCase();
  return DONE_WORDS.includes(s) || (log.statusFlow?.doneOn ?? []).some((d) => d.toLowerCase() === s);
}

const str = (v: LogValue | undefined) => (v === null || v === undefined ? "" : String(v)).trim();

/** The log's title field (the required text one, else one that reads like a title). */
function titleKey(log: LogDef): string | null {
  return (
    log.fields.find((f) => f.type === "text" && f.required)?.key ??
    log.fields.find((f) => f.type === "text" && /title|work ?item|subject|summary|issue/i.test(`${f.key} ${f.label}`))?.key ??
    null
  );
}

/** A due / committed / target date field, if the log has one. */
function dueKey(log: LogDef): string | null {
  return log.fields.find((f) => (f.type === "date" || f.type === "datetime") && /commit|due|target|deadline|planned/i.test(`${f.key} ${f.label}`))?.key ?? null;
}

function priorityKey(log: LogDef): string | null {
  return log.fields.find((f) => /priority|severity|urgency/i.test(`${f.key} ${f.label}`))?.key ?? null;
}

/** Local "YYYY-MM-DD" of a date. */
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/**
 * The open entries in one team type that are assigned to the person, by any
 * of their names (roster name, account name). Only logs with a status flow.
 */
export function pendingFromLogs(cfg: WorkspaceConfig, records: Record<string, LogRecord[]>, myNames: Set<string>, now = new Date()): PendingItem[] {
  const names = new Set([...myNames].map((n) => n.trim().toLowerCase()).filter(Boolean));
  if (!names.size) return [];
  const today = ymd(now);
  const out: PendingItem[] = [];
  for (const log of cfg.logs) {
    if (!log.statusFlow) continue;
    const owner = log.fields.find((f) => f.listKey === "members")?.key;
    if (!owner) continue;
    const tKey = titleKey(log);
    const dKey = dueKey(log);
    const pKey = priorityKey(log);
    for (const r of records[log.key] ?? []) {
      if (!splitMulti(r[owner]).some((n) => names.has(n.trim().toLowerCase()))) continue;
      const status = str(r[log.statusFlow.field]) || log.statusFlow.initial;
      if (isDone(log, status)) continue;
      const due = dKey ? str(r[dKey]) || null : null;
      out.push({
        key: `log:${cfg.id}:${log.key}:${r.id}`,
        source: "log",
        where: cfg.logs.length > 1 ? log.label : cfg.name,
        ref: null,
        title: (tKey && str(r[tKey])) || `${log.singular} ${str(r[log.dateKey])}`,
        status,
        priority: pKey ? str(r[pKey]) || null : null,
        createdAt: str(r[log.dateKey]) || null,
        dueAt: due,
        overdue: !!due && due.slice(0, 10) < today,
        href: `/${cfg.id}/logs/${log.key}?open=${encodeURIComponent(String(r.id))}`,
        url: null,
        workspace: cfg.id,
        logKey: log.key,
        recordId: String(r.id),
      });
    }
  }
  return out;
}

/** How urgent a priority reads: 0 most urgent … 3 least, 4 unknown. */
export function priorityRank(p: string | null): number {
  const s = (p ?? "").toLowerCase();
  if (/^p1\b|critical|urgent|blocker/.test(s)) return 0;
  if (/^p2\b|high|major/.test(s)) return 1;
  if (/^p3\b|medium|normal|moderate/.test(s)) return 2;
  if (/^p4\b|low|minor|trivial/.test(s)) return 3;
  return 4;
}

/** Waiting to be taken up (To do / Open / Reopened) before work already started. */
function statusRank(s: string): number {
  const v = s.toLowerCase().replace(/_/g, " ");
  if (v === "reopened") return 0;
  if (v === "to do" || v === "todo" || v === "open" || v === "new" || v === "pending") return 1;
  if (v === "on hold" || v === "waiting") return 3;
  return 2; // in progress, in review …
}

/** Overdue first, then priority, then not-started before started, then oldest first. */
export function sortPending(list: PendingItem[]): PendingItem[] {
  return [...list].sort(
    (a, b) =>
      Number(b.overdue) - Number(a.overdue) ||
      priorityRank(a.priority) - priorityRank(b.priority) ||
      statusRank(a.status) - statusRank(b.status) ||
      String(a.createdAt ?? "9999").localeCompare(String(b.createdAt ?? "9999")),
  );
}
