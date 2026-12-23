/**
 * Filtering, sorting and summing the Portal Tickets list. Pure, client-safe,
 * unit tested — the page only holds the state.
 */
import type { VisibleTicket } from "./visibility";

export type TicketView = "all" | "mine" | "raised" | "team";
export type DatePreset = "any" | "7" | "30" | "90" | "custom";
export type DateField = "created" | "updated" | "resolved";

export interface TicketFilters {
  q: string;
  view: TicketView;
  portals: string[];
  statuses: string[];
  priorities: string[];
  types: string[];
  assignees: string[];
  requesters: string[];
  dateField: DateField;
  datePreset: DatePreset;
  from: string; // YYYY-MM-DD, custom only
  to: string;
  overdue: boolean;
  unassigned: boolean;
}

export const EMPTY_FILTERS: TicketFilters = {
  q: "",
  view: "all",
  portals: [],
  statuses: [],
  priorities: [],
  types: [],
  assignees: [],
  requesters: [],
  dateField: "created",
  datePreset: "any",
  from: "",
  to: "",
  overdue: false,
  unassigned: false,
};

/** Status groups shown on the page, in order. A ticket's status falls in exactly one. */
export const STATUS_GROUPS: { id: string; label: string; tone: "info" | "primary" | "amber" | "green" | "slate" | "red" }[] = [
  { id: "open", label: "Open", tone: "info" },
  { id: "in_progress", label: "In progress", tone: "primary" },
  { id: "on_hold", label: "On hold", tone: "amber" },
  { id: "reopened", label: "Reopened", tone: "red" },
  { id: "resolved", label: "Resolved / Closed", tone: "green" },
  { id: "invalid", label: "Invalid / Cancelled", tone: "slate" },
];

const DONE = new Set(["resolved", "closed", "invalid", "merged"]);

export function statusGroup(status: string): string {
  const s = String(status || "open");
  if (s === "closed" || s === "merged") return "resolved";
  if (STATUS_GROUPS.some((g) => g.id === s)) return s;
  return "open";
}

export const isDoneStatus = (status: string) => DONE.has(String(status));

export function isOverdue(t: Pick<VisibleTicket, "dueAt" | "status">, now: Date): boolean {
  if (!t.dueAt || isDoneStatus(t.status)) return false;
  const due = new Date(t.dueAt).getTime();
  return Number.isFinite(due) && due < now.getTime();
}

/** "urgent" / "P1" / "High" … → one of Critical · High · Medium · Low (or "Not set"). */
export function priorityLabel(p: string | null | undefined): string {
  const s = String(p ?? "").toLowerCase();
  if (!s) return "Not set";
  if (/urgent|critical|p1/.test(s)) return "Critical";
  if (/high|p2/.test(s)) return "High";
  if (/low|p4/.test(s)) return "Low";
  return "Medium";
}

/** `new_feature` → "New Feature"; blank → "Not set". */
export function typeName(t: string | null | undefined): string {
  const s = String(t ?? "").replace(/[_-]+/g, " ").trim().replace(/\s+/g, " ");
  return s ? s.replace(/\b\w/g, (c) => c.toUpperCase()) : "Not set";
}

export function assigneeOf(t: VisibleTicket): string {
  return (t.assigneeName || t.assigneeEmail || "").trim() || "Unassigned";
}

export function requesterOf(t: VisibleTicket): string {
  return (t.requester || t.requesterEmail || "").trim() || "Unknown";
}

function dateOf(t: VisibleTicket, field: DateField): string | null {
  return field === "resolved" ? t.resolvedAt : field === "updated" ? t.updatedAt : t.createdAt;
}

function inRange(iso: string | null, f: TicketFilters, now: Date): boolean {
  if (f.datePreset === "any") return true;
  if (!iso) return false;
  const at = new Date(iso).getTime();
  if (!Number.isFinite(at)) return false;
  if (f.datePreset === "custom") {
    const from = f.from ? new Date(`${f.from}T00:00:00+05:30`).getTime() : -Infinity;
    const to = f.to ? new Date(`${f.to}T23:59:59.999+05:30`).getTime() : Infinity;
    return at >= from && at <= to;
  }
  const days = Number(f.datePreset);
  return at >= now.getTime() - days * 86_400_000;
}

/** Everything except the View, so the View tabs can show their own counts. */
export function matchesExceptView(t: VisibleTicket, f: TicketFilters, now: Date): boolean {
  if (f.portals.length && !f.portals.includes(t.source)) return false;
  if (f.statuses.length && !f.statuses.includes(statusGroup(t.status))) return false;
  if (f.priorities.length && !f.priorities.includes(priorityLabel(t.priority))) return false;
  if (f.types.length && !f.types.includes(typeName(t.type))) return false;
  if (f.assignees.length && !f.assignees.includes(assigneeOf(t))) return false;
  if (f.requesters.length && !f.requesters.includes(requesterOf(t))) return false;
  if (f.overdue && !isOverdue(t, now)) return false;
  if (f.unassigned && assigneeOf(t) !== "Unassigned") return false;
  if (!inRange(dateOf(t, f.dateField), f, now)) return false;
  const q = f.q.trim().toLowerCase();
  if (q) {
    const hay = [t.ref, t.title, t.category, t.type, t.requester, t.requesterEmail, t.requesterDept, t.assigneeName, t.assigneeEmail, t.resolverName, ...t.people.map((p) => p.name)]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
  }
  return true;
}

export function matchesView(t: VisibleTicket, view: TicketView): boolean {
  if (view === "mine") return t.relation.mine;
  if (view === "raised") return t.relation.raisedByMe;
  if (view === "team") return t.relation.team;
  return true;
}

export function applyFilters(list: VisibleTicket[], f: TicketFilters, now: Date): VisibleTicket[] {
  return list.filter((t) => matchesView(t, f.view) && matchesExceptView(t, f, now));
}

/** How many filters are set (the View and the date field don't count). */
export function activeCount(f: TicketFilters): number {
  return (
    (f.q.trim() ? 1 : 0) +
    f.portals.length +
    f.statuses.length +
    f.priorities.length +
    f.types.length +
    f.assignees.length +
    f.requesters.length +
    (f.datePreset !== "any" ? 1 : 0) +
    (f.overdue ? 1 : 0) +
    (f.unassigned ? 1 : 0)
  );
}

export type SortKey = "ref" | "portal" | "status" | "priority" | "assignee" | "requester" | "created" | "updated" | "due";

const PRIORITY_RANK: Record<string, number> = { Critical: 0, High: 1, Medium: 2, Low: 3, "Not set": 4 };
const STATUS_RANK: Record<string, number> = Object.fromEntries(STATUS_GROUPS.map((g, i) => [g.id, i]));

function sortVal(t: VisibleTicket, key: SortKey): number | string {
  const time = (v: string | null) => (v ? new Date(v).getTime() || 0 : 0);
  switch (key) {
    case "ref":
      return t.ref.toLowerCase();
    case "portal":
      return t.source;
    case "status":
      return STATUS_RANK[statusGroup(t.status)] ?? 99;
    case "priority":
      return PRIORITY_RANK[priorityLabel(t.priority)] ?? 9;
    case "assignee":
      return assigneeOf(t).toLowerCase();
    case "requester":
      return requesterOf(t).toLowerCase();
    case "created":
      return time(t.createdAt);
    case "due":
      return time(t.dueAt) || Number.MAX_SAFE_INTEGER;
    default:
      return time(t.updatedAt);
  }
}

export function sortTickets(list: VisibleTicket[], key: SortKey, dir: "asc" | "desc"): VisibleTicket[] {
  return [...list].sort((a, b) => {
    const av = sortVal(a, key);
    const bv = sortVal(b, key);
    if (av < bv) return dir === "asc" ? -1 : 1;
    if (av > bv) return dir === "asc" ? 1 : -1;
    return a.id < b.id ? -1 : 1;
  });
}

export interface TicketSummary {
  total: number;
  open: number;
  inProgress: number;
  done: number;
  overdue: number;
}

export function summarize(list: VisibleTicket[], now: Date): TicketSummary {
  const s: TicketSummary = { total: list.length, open: 0, inProgress: 0, done: 0, overdue: 0 };
  for (const t of list) {
    const g = statusGroup(t.status);
    if (g === "open" || g === "reopened") s.open++;
    else if (g === "in_progress" || g === "on_hold") s.inProgress++;
    else if (g === "resolved") s.done++;
    if (isOverdue(t, now)) s.overdue++;
  }
  return s;
}

/** Distinct values for a filter, most common first, each with its count. */
export function optionsOf(list: VisibleTicket[], pick: (t: VisibleTicket) => string): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const t of list) counts.set(pick(t), (counts.get(pick(t)) ?? 0) + 1);
  return [...counts.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}
