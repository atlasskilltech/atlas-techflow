/**
 * GET /api/tickets — the portal tickets the signed-in person may see.
 *
 *   Super Admin / Admin → every ticket from every connected portal.
 *   Manager             → their team's tickets (worked by or raised by a team
 *                          member, whoever assigned it) and their own.
 *   Standard User       → tickets assigned to / worked by them, and the ones
 *                          they raised.
 *
 * The rule is lib/tickets/visibility.ts; it is applied HERE, on the server —
 * a ticket a person may not see never reaches their browser.
 */
import type { RowDataPacket } from "mysql2";
import { currentUser } from "@/lib/auth/guard";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { listRoster } from "@/lib/db/workspace";
import { listPortalTickets } from "@/lib/tickets/store";
import { scopeFor, visibleTickets, type Identity } from "@/lib/tickets/visibility";
import { portalLabel } from "@/lib/sync/display";
import type { User } from "@/lib/auth/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status });

/** The people in the team(s) this person leads (by team, and anyone whose manager they are). */
async function teamOf(me: User): Promise<{ email: string; name: string }[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT u.email, u.name FROM users_techtrack u
      WHERE u.id <> ?
        AND (u.manager_id = ? OR u.team_id IN (SELECT t.team_id FROM teams_techtrack t WHERE t.manager_id = ?))`,
    [me.id, me.id, me.id],
  );
  return rows.map((r) => ({ email: String(r.email ?? ""), name: String(r.name ?? "") }));
}

/** Each person plus the name they carry on their workspace roster (portals often use that one). */
async function withRosterNames(people: { email: string; name: string }[], workspace: string | null | undefined): Promise<Identity[]> {
  const out: Identity[] = people.map((p) => ({ email: p.email || null, name: p.name || null }));
  if (!workspace) return out;
  const roster = await listRoster(workspace).catch(() => []);
  const byEmail = new Map(roster.filter((m) => m.email).map((m) => [String(m.email).toLowerCase(), m.name]));
  for (const p of people) {
    const name = byEmail.get(p.email.toLowerCase());
    if (name && name !== p.name) out.push({ email: null, name });
  }
  return out;
}

export async function GET() {
  const me = await currentUser();
  if (!me) return json({ error: "Unauthorized" }, 401);
  try {
    const scope = scopeFor(me.role);
    const [{ tickets, capped }, team] = await Promise.all([
      listPortalTickets(),
      scope === "team" ? teamOf(me) : Promise.resolve([]),
    ]);
    const meIds = await withRosterNames([{ email: me.email, name: me.name }], me.workspace);
    const teamIds = await withRosterNames(team, me.workspace);
    const result = visibleTickets(tickets, { role: me.role, me: meIds, team: teamIds });
    const portals = [...new Set(tickets.map((t) => t.source))].map((id) => ({ id, label: portalLabel(id) }));
    return json({
      scope: result.scope,
      teamSize: team.length,
      capped,
      portals,
      tickets: result.tickets,
    });
  } catch (err) {
    console.error("[tickets:GET]", err);
    return json({ error: "Could not load portal tickets." }, 500);
  }
}
