/**
 * Who may see which portal ticket. Pure — no DB, client-safe, unit tested.
 *
 *   Super Admin / Admin  → every ticket from every portal (a Super Admin who
 *                          also leads a team still sees everything).
 *   Manager              → tickets worked by or raised by anyone in their team,
 *                          and their own (a ticket an outsider assigned to a
 *                          team member counts — it is the team member's ticket).
 *   Standard User        → tickets assigned to / worked by them, and tickets
 *                          they raised.
 *
 * "Worked by" = assignee, whoever resolved it, or a support-side reply. A
 * person is matched by e-mail (case-insensitive), else by their full name.
 */
import { isAdmin } from "@/lib/auth/roles";

export type TicketRole = "assignee" | "resolved" | "replied";

export interface TicketPerson {
  name: string | null;
  email: string | null;
  role: TicketRole;
  at: string | null;
}

export interface PortalTicket {
  id: string;
  source: string;
  ref: string;
  title: string;
  type: string | null;
  category: string | null;
  priority: string | null;
  /** Normalised: open | in_progress | on_hold | reopened | resolved | closed | invalid … */
  status: string;
  requester: string | null;
  requesterEmail: string | null;
  requesterDept: string | null;
  assigneeName: string | null;
  assigneeEmail: string | null;
  resolverName: string | null;
  people: TicketPerson[];
  url: string | null;
  reopenCount: number;
  csat: number | null;
  createdAt: string | null;
  updatedAt: string | null;
  resolvedAt: string | null;
  dueAt: string | null;
}

/** A person the viewer "is" for matching: themselves, or a member of their team. */
export interface Identity {
  email: string | null;
  name: string | null;
}

export type TicketScope = "all" | "team" | "mine";

/** How a ticket relates to the viewer — drives the View filter on the page. */
export interface TicketRelation {
  /** Assigned to / worked by the viewer. */
  mine: boolean;
  /** Raised by the viewer. */
  raisedByMe: boolean;
  /** Worked by or raised by someone in the viewer's team (not the viewer). */
  team: boolean;
}

export function foldName(v: string | null | undefined): string {
  return String(v ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z]+/g, "");
}

const mail = (v: string | null | undefined) => String(v ?? "").trim().toLowerCase();

/** The scope a role gets. */
export function scopeFor(role: string | null | undefined): TicketScope {
  if (isAdmin(role)) return "all";
  if (role === "Manager") return "team";
  return "mine";
}

class IdentitySet {
  private emails = new Set<string>();
  private names = new Set<string>();
  constructor(list: Identity[]) {
    for (const i of list) {
      const e = mail(i.email);
      const n = foldName(i.name);
      if (e) this.emails.add(e);
      // a name of 4+ letters only — "Ab" must not match every "Ab…"
      if (n.length >= 4) this.names.add(n);
    }
  }
  has(p: { email?: string | null; name?: string | null }): boolean {
    const e = mail(p.email);
    if (e && this.emails.has(e)) return true;
    const n = foldName(p.name);
    return !!n && this.names.has(n);
  }
  get empty(): boolean {
    return this.emails.size === 0 && this.names.size === 0;
  }
}

function workers(t: PortalTicket): { email: string | null; name: string | null }[] {
  const list: { email: string | null; name: string | null }[] = [...t.people];
  if (t.assigneeName || t.assigneeEmail) list.push({ email: t.assigneeEmail, name: t.assigneeName });
  if (t.resolverName) list.push({ email: null, name: t.resolverName });
  return list;
}

function requesterOf(t: PortalTicket) {
  return { email: t.requesterEmail, name: t.requester };
}

export function relationOf(t: PortalTicket, me: Identity[], team: Identity[]): TicketRelation {
  const mine = new IdentitySet(me);
  const others = new IdentitySet(team);
  const w = workers(t);
  return {
    mine: !mine.empty && w.some((p) => mine.has(p)),
    raisedByMe: !mine.empty && mine.has(requesterOf(t)),
    team: !others.empty && (w.some((p) => others.has(p)) || others.has(requesterOf(t))),
  };
}

export interface VisibleTicket extends PortalTicket {
  relation: TicketRelation;
}

/**
 * The tickets one viewer may see, each with how it relates to them.
 * `me` = the viewer, `team` = the people in the team(s) they lead (Manager).
 */
export function visibleTickets(
  tickets: PortalTicket[],
  viewer: { role: string | null | undefined; me: Identity[]; team: Identity[] },
): { scope: TicketScope; tickets: VisibleTicket[] } {
  const scope = scopeFor(viewer.role);
  const team = scope === "mine" ? [] : viewer.team;
  const out: VisibleTicket[] = [];
  for (const t of tickets) {
    const relation = relationOf(t, viewer.me, team);
    const visible =
      scope === "all" ||
      relation.mine ||
      relation.raisedByMe ||
      (scope === "team" && relation.team);
    if (visible) out.push({ ...t, relation });
  }
  return { scope, tickets: out };
}
