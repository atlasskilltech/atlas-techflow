/**
 * TARA's brain and memory for IntelligenceOS (tara_brain, tara_memory). SERVER-ONLY.
 *
 * Brain: a picture of the work the named person can see — per team type, its
 * ticket / work-item log by status, what is open, overdue or unassigned, who
 * holds the open work, the week's flow, plus the portal tickets they may see —
 * and observations naming what needs attention. Memory: the STRUCTURE of
 * TechTrack (team types, logs, fields, the dropdown vocabularies) with no
 * personal values (no people lists, no entries).
 * Both read only; both apply the person's own scope (workspacesFor + the
 * Portal Tickets rule, which runs as them through runAs).
 */
import { splitMulti } from "@/lib/log/multi";
import { ownerFieldOf } from "@/lib/repo/ops";
import { loadWorkspace } from "@/lib/db/workspace";
import { ticketLogOf, istClock } from "@/lib/agent/record";
import { workspacesFor } from "@/lib/agent/agent";
import { allConfigs } from "@/lib/db/team-types";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { isAdmin } from "@/lib/auth/roles";
import { periodFromState, teamScore } from "@/lib/kpi/engine";
import type { RowDataPacket } from "mysql2";
import { AGENT_NAME, AGENT_MEANING } from "@/lib/agent/persona";
import type { User } from "@/lib/auth/types";
import type { LogDef, LogRecord, WorkspaceConfig } from "@/lib/types";
import { withKpiSettings } from "@/lib/kpi/settings";

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** One log's numbers. Pure. */
export function logPicture(log: LogDef, records: LogRecord[], owner: string | null, today: string) {
  const statusKey = log.statusFlow?.field ?? log.fields.find((f) => f.key === "status")?.key ?? null;
  const done = new Set((log.statusFlow?.doneOn ?? ["Done", "Closed", "Resolved"]).map((s) => s.toLowerCase()));
  const dueKey = log.fields.find((f) => f.key === "committedDate" || f.key === "dueDate")?.key ?? null;
  const weekAgo = (() => {
    const d = new Date(`${today}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 7);
    return d.toISOString().slice(0, 10);
  })();
  const byStatus: Record<string, number> = {};
  const openByPerson: Record<string, number> = {};
  let open = 0;
  let overdue = 0;
  let unassigned = 0;
  let createdThisWeek = 0;
  let doneThisWeek = 0;
  for (const r of records) {
    const status = statusKey ? String(r[statusKey] ?? "") || "(none)" : "(none)";
    byStatus[status] = (byStatus[status] ?? 0) + 1;
    const created = String(r[log.dateKey] ?? "").slice(0, 10);
    if (created && created >= weekAgo) createdThisWeek++;
    const doneAt = String(r[log.statusFlow?.completedDateKey ?? log.statusFlow?.doneKey ?? ""] ?? "").slice(0, 10);
    const isDone = done.has(status.toLowerCase());
    if (isDone && doneAt && doneAt >= weekAgo) doneThisWeek++;
    if (isDone) continue;
    open++;
    const due = dueKey ? String(r[dueKey] ?? "").slice(0, 10) : "";
    if (due && due < today) overdue++;
    const people = owner ? splitMulti(r[owner]) : [];
    if (!people.length) unassigned++;
    for (const p of people) openByPerson[p] = (openByPerson[p] ?? 0) + 1;
  }
  const busiest = Object.entries(openByPerson)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, n]) => ({ name, open: n }));
  return { log: log.label, total: records.length, byStatus, open, overdue, unassigned, createdThisWeek, doneThisWeek, openByPerson: busiest };
}

/** What needs attention, in plain words. Pure. */
export function observe(pictures: { workspace: string; picture: ReturnType<typeof logPicture> }[], portal: { open: number; byPortal: Record<string, number> } | null): string[] {
  const out: string[] = [];
  for (const { workspace, picture: p } of pictures) {
    if (p.overdue) out.push(`${workspace}: ${p.overdue} open ${p.log} entr${p.overdue === 1 ? "y is" : "ies are"} past the committed date.`);
    if (p.unassigned) out.push(`${workspace}: ${p.unassigned} open entr${p.unassigned === 1 ? "y has" : "ies have"} nobody assigned.`);
    if (p.createdThisWeek > p.doneThisWeek * 2 && p.createdThisWeek >= 5) out.push(`${workspace}: ${p.createdThisWeek} raised this week but only ${p.doneThisWeek} done — the backlog is growing.`);
    const top = p.openByPerson[0];
    if (top && p.open >= 10 && top.open / p.open > 0.4) out.push(`${workspace}: one person holds ${top.open} of ${p.open} open entries.`);
  }
  if (portal && portal.open) out.push(`${portal.open} portal ticket${portal.open === 1 ? " is" : "s are"} still open across the connected portals.`);
  return out.slice(0, 12);
}

/** One team type's KPI picture for its current period. Pure (given the engine). */
export interface KpiPicture {
  score: number | null;
  rating: string | null;
  belowTarget: string[];
  watch: string[];
}
export interface ReviewPicture {
  members: number;
  reviewedLast90: number;
}
export interface UptimePicture {
  platform: string;
  name: string;
  upPct: number | null;
  incidents: number;
  lastState: string | null;
}
export interface SyncPicture {
  source: string;
  lastOkAt: string | null;
  lastError: string | null;
}

/** Up-time percentage to 2 decimals, or null with no time observed. Pure. */
export function upPct(upMs: number, downMs: number): number | null {
  const t = upMs + downMs;
  return t > 0 ? Math.round((upMs / t) * 10_000) / 100 : null;
}

/**
 * What needs attention in scorecards, KPIs, reviews, uptime / SLA and the portal sync — the
 * thresholds the hourly watcher alerts on. Pure.
 */
export function observeExtras(x: {
  kpis: { workspace: string; kpi: KpiPicture | null }[];
  reviews: { workspace: string; reviews: ReviewPicture | null }[];
  uptime: UptimePicture[];
  sync: SyncPicture[];
  portalStale: number;
  now?: number;
}): string[] {
  const out: string[] = [];
  const now = x.now ?? Date.now();
  for (const { workspace, kpi } of x.kpis) {
    if (!kpi) continue;
    if (kpi.rating === "Critical focus" || kpi.rating === "Needs improvement") out.push(`${workspace}: the team scorecard is "${kpi.rating}"${kpi.score != null ? ` (score ${Math.round(kpi.score * 100)}%)` : ""}.`);
    if (kpi.belowTarget.length) out.push(`${workspace}: ${kpi.belowTarget.length} KPI${kpi.belowTarget.length === 1 ? " is" : "s are"} below target this period (${kpi.belowTarget.slice(0, 4).join(", ")}).`);
  }
  for (const { workspace, reviews } of x.reviews) {
    if (reviews && reviews.members >= 3 && reviews.reviewedLast90 < reviews.members / 2) out.push(`${workspace}: only ${reviews.reviewedLast90} of ${reviews.members} team members have a review in the last 90 days.`);
  }
  for (const u of x.uptime) {
    if (u.lastState === "down") out.push(`${u.name || u.platform} is down right now (uptime monitor).`);
    else if (u.upPct != null && u.upPct < 99) out.push(`${u.name || u.platform}: uptime this month is ${u.upPct}% — below the 99% SLA (${u.incidents} incident${u.incidents === 1 ? "" : "s"}).`);
  }
  for (const s of x.sync) {
    const ok = s.lastOkAt ? Date.parse(s.lastOkAt) : NaN;
    if (s.lastError && (Number.isNaN(ok) || now - ok > 24 * 3600_000)) out.push(`Portal sync "${s.source}" is stuck: no successful run in over 24 hours (${s.lastError.slice(0, 80)}).`);
  }
  if (x.portalStale >= 5) out.push(`${x.portalStale} portal tickets have been open for more than 7 days — stuck work.`);
  return out;
}

/** tara_brain for the named person. `portalTickets` runs the Portal Tickets rule as them. */
export async function buildBrain(
  me: User,
  portalTickets: () => Promise<{ status: string; source: string; createdAt?: string | null }[] | null>,
  opts: { all?: boolean } = {},
) {
  const today = ymd(istClock());
  const pictures: { workspace: string; picture: ReturnType<typeof logPicture> }[] = [];
  const kpis: { workspace: string; kpi: KpiPicture | null }[] = [];
  const reviews: { workspace: string; reviews: ReviewPicture | null }[] = [];
  // opts.all: TARA's own missions read every team type (Super-Admin-equivalent READ scope)
  for (const cfg of opts.all ? await allConfigs() : await workspacesFor(me)) {
    const log = ticketLogOf(cfg.logs);
    if (!log) continue;
    const state = await loadWorkspace(cfg.id);
    pictures.push({ workspace: cfg.name, picture: logPicture(log, state?.records[log.key] ?? [], ownerFieldOf(cfg, log.key), today) });
    kpis.push({ workspace: cfg.name, kpi: state ? kpiPicture(cfg, state) : null });
    if (state) {
      const since = ymdShift(today, -90);
      const reviewed = new Set(state.reviews.filter((r) => String(r.periodEnd || r.updatedAt || "").slice(0, 10) >= since).map((r) => r.memberId));
      reviews.push({ workspace: cfg.name, reviews: { members: state.roster.length, reviewedLast90: state.roster.filter((m) => reviewed.has(m.id)).length } });
    }
  }
  // org-wide data (uptime / SLA, the portal sync): Admins and TARA's own missions only
  const org = opts.all || isAdmin(me.role);
  const uptime = org ? await readUptime(today.slice(0, 7)) : [];
  const sync = org ? await readSync() : [];
  let portal: { open: number; byPortal: Record<string, number>; openOver7Days: number } | null = null;
  const tickets = await portalTickets().catch(() => null);
  if (tickets) {
    const openOnes = tickets.filter((t) => !["resolved", "closed", "invalid", "cancelled"].includes(String(t.status)));
    const byPortal: Record<string, number> = {};
    for (const t of openOnes) byPortal[t.source] = (byPortal[t.source] ?? 0) + 1;
    const weekAgo = Date.now() - 7 * 86_400_000;
    const stale = openOnes.filter((t) => t.createdAt && Date.parse(t.createdAt) < weekAgo).length;
    portal = { open: openOnes.length, byPortal, openOver7Days: stale };
  }
  return {
    agent: { name: AGENT_NAME, meaning: AGENT_MEANING, portal: "ATLAS TechTrack" },
    builtAt: new Date().toISOString(),
    today,
    teamTypes: pictures.map((p) => ({ teamType: p.workspace, ...p.picture })),
    portalTickets: portal,
    scorecards: kpis.map((k) => ({
      teamType: k.workspace,
      ...(k.kpi ?? { score: null, rating: null, belowTarget: [], watch: [] }),
      scorePct: k.kpi?.score != null ? Math.round(k.kpi.score * 100) : null,
    })),
    reviews: reviews.map((r) => ({ teamType: r.workspace, ...r.reviews })),
    ...(org ? { uptime, sync } : {}),
    observations: [...observe(pictures, portal), ...observeExtras({ kpis, reviews, uptime, sync, portalStale: portal?.openOver7Days ?? 0 })].slice(0, 20),
  };
}

function ymdShift(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The team scorecard for the team type's current period (the KPI engine's own answer). */
function kpiPicture(baseCfg: WorkspaceConfig, state: NonNullable<Awaited<ReturnType<typeof loadWorkspace>>>): KpiPicture | null {
  try {
    const cfg = withKpiSettings(baseCfg, state.config);
    const period = periodFromState(state.period.start, state.period.end);
    const t = teamScore(cfg, state, period, istClock());
    const name = (id: string) => cfg.kpis.find((k) => k.id === id)?.shortName ?? id;
    return {
      score: t.score,
      rating: t.rating,
      belowTarget: t.cells.filter((c) => c.status === "Below target").map((c) => name(c.kpiId)),
      watch: t.cells.filter((c) => c.status === "Watch").map((c) => name(c.kpiId)),
    };
  } catch {
    return null;
  }
}

async function readUptime(month: string): Promise<UptimePicture[]> {
  try {
    await ensureSchema();
    const [rows] = await getPool().query<RowDataPacket[]>("SELECT name, platform, up_ms, down_ms, incidents, last_state FROM uptime_techtrack WHERE month = ? LIMIT 200", [month]);
    return rows.map((r) => ({
      platform: String(r.platform ?? ""),
      name: String(r.name ?? ""),
      upPct: upPct(Number(r.up_ms) || 0, Number(r.down_ms) || 0),
      incidents: Number(r.incidents) || 0,
      lastState: r.last_state ? String(r.last_state) : null,
    }));
  } catch {
    return [];
  }
}

async function readSync(): Promise<SyncPicture[]> {
  try {
    await ensureSchema();
    const [rows] = await getPool().query<RowDataPacket[]>("SELECT source, last_ok_at, last_error FROM sync_state_techtrack LIMIT 50");
    return rows.map((r) => ({ source: String(r.source), lastOkAt: r.last_ok_at ? new Date(r.last_ok_at).toISOString() : null, lastError: r.last_error ? String(r.last_error) : null }));
  } catch {
    return [];
  }
}

/** Dropdown vocabularies worth knowing: never the people lists. Pure. */
function vocab(cfg: WorkspaceConfig, log: LogDef, lists: Record<string, string[]>) {
  return log.fields.map((f) => {
    const values = f.type === "select" && f.listKey && f.listKey !== "members" && !f.hrSource ? (lists[f.listKey] ?? []).slice(0, 15) : [];
    return { name: f.key, label: f.label, type: f.type, ...(f.required || f.requiredOnAdd ? { required: true } : {}), ...(values.length ? { values } : {}), ...(f.listKey === "members" || f.hrSource === "people" ? { personal: true } : {}) };
  });
}

/** tara_memory: TechTrack's structure as the person can see it. */
export async function buildMemory(me: User) {
  const tables: unknown[] = [];
  const gaps: { table: string; error: string }[] = [];
  for (const cfg of await workspacesFor(me)) {
    try {
      const state = await loadWorkspace(cfg.id);
      const lists = { ...cfg.defaultLists, ...(state?.config.lists ?? {}) } as Record<string, string[]>;
      for (const log of cfg.logs) {
        tables.push({
          name: `${cfg.id}.${log.key}`,
          purpose: `${cfg.name} — ${log.label} (one row per ${log.singular})`,
          count: (state?.records[log.key] ?? []).length,
          fields: vocab(cfg, log, lists),
        });
      }
    } catch (err) {
      gaps.push({ table: cfg.id, error: err instanceof Error ? err.message : "not read" });
    }
  }
  return {
    persona: AGENT_NAME,
    data: { collections: tables, gaps, builtAt: new Date().toISOString() },
    orgRules: [
      "Tickets: TARA raises them in the team type the person is on (its ticket / work-item log), deciding the title, remarks, work type and platform from the description; Requested by defaults to the person themself.",
      "New entries start as To do and are assigned to the person who raised them. No e-mail goes out while an entry is To do.",
      "Portal tickets are synced from the other ATLAS portals; each person sees only theirs (raised by, assigned to or worked by them; a Manager also their team's; Admins all).",
    ],
    status: { builtAt: new Date().toISOString(), building: false },
    scope: tables.length ? "org" : "limited",
  };
}
