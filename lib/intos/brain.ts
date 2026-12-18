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
import { AGENT_NAME, AGENT_MEANING } from "@/lib/agent/persona";
import type { User } from "@/lib/auth/types";
import type { LogDef, LogRecord, WorkspaceConfig } from "@/lib/types";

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

/** tara_brain for the named person. `portalTickets` runs the Portal Tickets rule as them. */
export async function buildBrain(me: User, portalTickets: () => Promise<{ status: string; source: string }[] | null>, opts: { all?: boolean } = {}) {
  const today = ymd(istClock());
  const pictures: { workspace: string; picture: ReturnType<typeof logPicture> }[] = [];
  // opts.all: TARA's own missions read every team type (Super-Admin-equivalent READ scope)
  for (const cfg of opts.all ? await allConfigs() : await workspacesFor(me)) {
    const log = ticketLogOf(cfg.logs);
    if (!log) continue;
    const state = await loadWorkspace(cfg.id);
    pictures.push({ workspace: cfg.name, picture: logPicture(log, state?.records[log.key] ?? [], ownerFieldOf(cfg, log.key), today) });
  }
  let portal: { open: number; byPortal: Record<string, number> } | null = null;
  const tickets = await portalTickets().catch(() => null);
  if (tickets) {
    const openOnes = tickets.filter((t) => !["resolved", "closed", "invalid", "cancelled"].includes(String(t.status)));
    const byPortal: Record<string, number> = {};
    for (const t of openOnes) byPortal[t.source] = (byPortal[t.source] ?? 0) + 1;
    portal = { open: openOnes.length, byPortal };
  }
  return {
    agent: { name: AGENT_NAME, meaning: AGENT_MEANING, portal: "ATLAS TechTrack" },
    builtAt: new Date().toISOString(),
    today,
    teamTypes: pictures.map((p) => ({ teamType: p.workspace, ...p.picture })),
    portalTickets: portal,
    observations: observe(pictures, portal),
  };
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
