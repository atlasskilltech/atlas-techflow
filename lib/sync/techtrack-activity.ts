/**
 * Work items raised IN TechTrack (Work Item Log, not synced from a portal),
 * shown on Portal Activity beside the portal tickets: one row per person it
 * is assigned to who is on the roster with an e-mail. Pure — unit tested.
 */
import type { LogRecord, Member } from "@/lib/types";
import { timeForDate } from "@/lib/log/created";
import { splitMulti } from "@/lib/log/multi";
import { toDate } from "@/lib/utils";
import type { ActivityRow } from "./store";

export const TECHTRACK_SOURCE = "techtrack";

/** TechTrack status → the portal status words Portal Activity groups by. */
export function activityStatus(status: unknown): string {
  const s = String(status ?? "").trim().toLowerCase();
  if (s === "done") return "resolved";
  if (s === "in progress") return "in_progress";
  if (s === "on hold") return "on_hold";
  if (s === "in review") return "in_review";
  return "open";
}

const iso = (v: unknown, dayOnly = false): string | null => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  // a plain date is that day in India
  const d = toDate(dayOnly || /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s.slice(0, 10)}T00:00:00+05:30` : `${s}${/[zZ]|[+-]\d\d:\d\d$/.test(s) ? "" : "+05:30"}`);
  return d ? d.toISOString() : null;
};

export function techtrackActivity(
  records: LogRecord[],
  roster: Member[],
  from: Date,
  to: Date,
  memberEmail?: string | null,
  link: string | null = null,
): ActivityRow[] {
  const byName = new Map(roster.filter((m) => m.email).map((m) => [m.name.toLowerCase(), m]));
  const want = memberEmail ? memberEmail.toLowerCase() : null;
  const out: ActivityRow[] = [];
  const inRange = (x: string | null) => !!x && new Date(x) >= from && new Date(x) <= to;
  for (const r of records) {
    if (r.source === "sync") continue; // portal tickets already come from the portal
    const eventAt = iso(timeForDate(r.dateCreated, r.createdTime)) ?? iso(r.dateCreated, true);
    const resolvedAt = String(r.status ?? "").toLowerCase() === "done" ? iso(r.doneAt) ?? iso(r.completedDate, true) : null;
    const actedAt = resolvedAt ?? iso(r.startedAt);
    if (!inRange(eventAt) && !inRange(actedAt)) continue;
    const title = String(r.workItem ?? "").trim() || "Work item";
    const status = activityStatus(r.status);
    for (const name of splitMulti(r.assignedTo)) {
      const m = byName.get(name.toLowerCase());
      const email = String(m?.email ?? "").toLowerCase();
      if (!m || !email || (want && email !== want)) continue;
      out.push({
        id: `tt:${r.id}:${email}`,
        itemKey: `techtrack:${r.id}`,
        source: TECHTRACK_SOURCE,
        kind: "ticket",
        ref: `TT-${String(r.id).slice(-6).toUpperCase()}`,
        title,
        itemType: splitMulti(r.workType).join(", ") || null,
        category: splitMulti(r.platform).join(", ") || null,
        priority: null,
        status,
        memberEmail: email,
        memberName: m.name,
        roles: ["assigned"],
        requester: splitMulti(r.requestedBy).join(", ") || null,
        url: link,
        eventAt,
        actedAt,
        resolvedAt,
      });
    }
  }
  return out;
}

/**
 * Bugs / incidents entered by hand in TechTrack's Bug & Incident Log, shown on
 * Portal Activity like the Work Item Log ones: one row per assignee on the
 * roster with an e-mail. Synced portal bugs are skipped (the portal row has them).
 */
export function techtrackBugActivity(
  records: LogRecord[],
  roster: Member[],
  from: Date,
  to: Date,
  memberEmail?: string | null,
  link: string | null = null,
): ActivityRow[] {
  const byName = new Map(roster.filter((m) => m.email).map((m) => [m.name.toLowerCase(), m]));
  const want = memberEmail ? memberEmail.toLowerCase() : null;
  const out: ActivityRow[] = [];
  const inRange = (x: string | null) => !!x && new Date(x) >= from && new Date(x) <= to;
  for (const r of records) {
    if (r.source === "sync" || String(r.id ?? "").startsWith("sync:")) continue;
    const eventAt = iso(r.reportedAt);
    const resolvedAt = iso(r.resolvedAt);
    if (!inRange(eventAt) && !inRange(resolvedAt)) continue;
    const title = String(r.remarks ?? "").trim().split(/\r?\n/)[0].slice(0, 200) || "Bug / incident";
    for (const name of splitMulti(r.assignedTo)) {
      const m = byName.get(name.toLowerCase());
      const email = String(m?.email ?? "").toLowerCase();
      if (!m || !email || (want && email !== want)) continue;
      out.push({
        id: `ttbug:${r.id}:${email}`,
        itemKey: `techtrack-bug:${r.id}`,
        source: TECHTRACK_SOURCE,
        kind: "ticket",
        ref: `BUG-${String(r.id).slice(-6).toUpperCase()}`,
        title,
        itemType: "Bug / incident",
        category: splitMulti(r.platform).join(", ") || null,
        priority: String(r.severity ?? "").trim() || null,
        status: resolvedAt ? "resolved" : "open",
        memberEmail: email,
        memberName: m.name,
        roles: ["assigned"],
        requester: splitMulti(r.requestedBy).join(", ") || null,
        url: link,
        eventAt,
        actedAt: resolvedAt,
        resolvedAt,
      });
    }
  }
  return out;
}
