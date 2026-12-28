/** "Context metrics (not scored)" for the Individual Scorecard, per workbook. */
import type { LogRecord, WorkspaceConfig, WorkspaceState } from "@/lib/types";
import { addDays, fmtInr, fmtNum, round, toDate } from "@/lib/utils";
import { average, count, inPeriod, monthInPeriod, ownedBy, sum } from "./calc";
import { ticketWithinSla } from "./derive";

export interface ContextMetric {
  label: string;
  display: string;
}

interface Args {
  config: WorkspaceConfig;
  state: WorkspaceState;
  member: string;
  start: Date;
  end: Date;
  today: Date;
  now: Date;
}

const NETWORK_CATS = ["Network / LAN-WAN", "Wi-Fi"];

function openCurrent(rows: LogRecord[], ownerField: string, member: string, startField: string, endField: string) {
  return count(
    rows,
    (r) => ownedBy(r, ownerField, member) && !!toDate(r[startField]) && !toDate(r[endField]),
  );
}

export function contextMetrics({ config, state, member, start, end, today, now }: Args): ContextMetric[] {
  const r = state.records;
  const slaHours = state.config.slaHours;
  const int = (n: number) => `${round(n, 0)}`;

  if (config.custom) {
    // Team Type Builder: entries logged per log (fixed "date" and "by" fields)
    return config.logs.map((log) => ({
      label: `${log.label} entries`,
      display: int(count(r[log.key] ?? [], (x) => inPeriod(x.date, start, end) && ownedBy(x, "by", member))),
    }));
  }

  if (config.id === "it") {
    const tickets = r.tickets ?? [];
    const onboarding = r.onboarding ?? [];
    const assets = r.assets ?? [];
    const soon = addDays(today, 60);
    return [
      { label: "Tickets logged (assigned)", display: int(count(tickets, (t) => inPeriod(t.loggedAt, start, end) && ownedBy(t, "assignedTo", member))) },
      { label: "Open tickets (current)", display: int(openCurrent(tickets, "assignedTo", member, "loggedAt", "resolvedAt")) },
      {
        label: "Open tickets past SLA (current)",
        display: int(
          count(tickets, (t) => ownedBy(t, "assignedTo", member) && !toDate(t.resolvedAt) && ticketWithinSla(t, slaHours, now) === 0),
        ),
      },
      {
        label: "Average resolution time (hours)",
        display: fmtNum(average(tickets, "resolutionHours", (t) => inPeriod(t.resolvedAt, start, end) && ownedBy(t, "assignedTo", member)), 1),
      },
      { label: "P1 – Critical tickets", display: int(count(tickets, (t) => inPeriod(t.loggedAt, start, end) && ownedBy(t, "assignedTo", member) && t.priority === "P1 - Critical")) },
      { label: "Network & Wi-Fi tickets", display: int(count(tickets, (t) => inPeriod(t.loggedAt, start, end) && ownedBy(t, "assignedTo", member) && NETWORK_CATS.includes(String(t.category)))) },
      { label: "Password reset / unlock tickets", display: int(count(tickets, (t) => inPeriod(t.loggedAt, start, end) && ownedBy(t, "assignedTo", member) && t.category === "Password reset / unlock")) },
      { label: "Onboardings & exits handled", display: int(count(onboarding, (o) => inPeriod(o.requiredBy, start, end) && ownedBy(o, "handledBy", member))) },
      { label: "Assets under repair (in custody)", display: int(count(assets, (a) => ownedBy(a, "custodian", member) && a.status === "Under repair")) },
      {
        label: "Warranty expiring in 60 days",
        display: int(
          count(assets, (a) => {
            const w = toDate(a.warrantyExpiry);
            return ownedBy(a, "custodian", member) && !!w && w >= today && w <= soon;
          }),
        ),
      },
    ];
  }

  const workItems = r.workItems ?? [];
  const releases = r.releases ?? [];
  const bugs = r.bugs ?? [];
  const ph = r.platformHealth ?? [];
  const costOver =
    sum(ph, "cloudCost", (p) => monthInPeriod(p.month, start, end) && ownedBy(p, "owner", member)) -
    sum(ph, "budget", (p) => monthInPeriod(p.month, start, end) && ownedBy(p, "owner", member));
  return [
    { label: "Work items completed", display: int(count(workItems, (w) => inPeriod(w.completedDate, start, end) && ownedBy(w, "assignedTo", member))) },
    {
      label: "Overdue, not completed (current)",
      display: int(
        count(workItems, (w) => {
          const c = toDate(w.committedDate);
          return ownedBy(w, "assignedTo", member) && !!c && c < today && !toDate(w.completedDate);
        }),
      ),
    },
    { label: "Work items reworked / reopened", display: int(count(workItems, (w) => inPeriod(w.completedDate, start, end) && ownedBy(w, "assignedTo", member) && w.reworked === "Yes")) },
    { label: "Releases rolled back", display: int(count(releases, (x) => inPeriod(x.releaseDate, start, end) && ownedBy(x, "releasedBy", member) && x.outcome === "Rolled back")) },
    { label: "Post-release defects (7 days)", display: int(sum(releases, "postReleaseDefects", (x) => inPeriod(x.releaseDate, start, end) && ownedBy(x, "releasedBy", member))) },
    { label: "Open bugs assigned (current)", display: int(openCurrent(bugs, "assignedTo", member, "reportedAt", "resolvedAt")) },
    { label: "P1 – Critical incidents", display: int(count(bugs, (b) => inPeriod(b.reportedAt, start, end) && ownedBy(b, "assignedTo", member) && b.severity === "P1 - Critical")) },
    {
      label: "Average bug resolution (hours)",
      display: fmtNum(average(bugs, "resolutionHours", (b) => inPeriod(b.resolvedAt, start, end) && ownedBy(b, "assignedTo", member)), 1),
    },
    { label: "Unplanned downtime (minutes)", display: int(sum(ph, "downtimeMinutes", (p) => monthInPeriod(p.month, start, end) && ownedBy(p, "owner", member))) },
    { label: "Cloud cost vs budget", display: fmtInr(costOver) + (costOver > 0 ? " over" : costOver < 0 ? " under" : "") },
  ];
}
