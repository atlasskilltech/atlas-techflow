/**
 * Teams (MySQL). SERVER-ONLY.
 *
 * A team belongs to one workspace and has at most one Manager; a Manager
 * leads at most one team. Admins create any number of teams. Every member
 * of a team works in the team's workspace, so users' `workspace` and
 * `manager_id` columns are kept in step with their team here.
 */
import type { RowDataPacket } from "mysql2";
import type { Team, User } from "@/lib/auth/types";
import { uid } from "@/lib/utils";
import { ensureSchema, getPool } from "./mysql";
import { findById } from "./users";
import { addToRoster } from "./roster-link";

type Ws = "it" | "internal";

function rowToTeam(r: RowDataPacket): Team {
  return {
    id: String(r.team_id),
    name: r.name ?? "",
    workspace: r.workspace === "internal" ? "internal" : "it",
    managerId: r.manager_id ?? null,
  };
}

/**
 * One-time upgrade: before teams existed, a team was "a Manager and the
 * employees whose manager_id points at them". Turn each into a real team.
 */
let migrated: Promise<void> | null = null;
function ensureTeams(): Promise<void> {
  if (!migrated) {
    migrated = (async () => {
      await ensureSchema();
      const pool = getPool();
      const [[{ n }]] = await pool.query<RowDataPacket[]>("SELECT COUNT(*) AS n FROM teams_techtrack");
      if (Number(n) > 0) return;
      const [managers] = await pool.query<RowDataPacket[]>(
        "SELECT id, name, email, workspace FROM users_techtrack WHERE role = 'Manager'",
      );
      for (const m of managers) {
        const id = uid("team");
        const name = `${m.name || String(m.email).split("@")[0]}'s team`;
        const ws: Ws = m.workspace === "internal" ? "internal" : "it";
        await pool.query("INSERT INTO teams_techtrack (team_id, name, workspace, manager_id) VALUES (?, ?, ?, ?)", [
          id,
          name,
          ws,
          m.id,
        ]);
        await pool.query("UPDATE users_techtrack SET workspace = ? WHERE id = ?", [ws, m.id]);
        await pool.query(
          "UPDATE users_techtrack SET team_id = ?, workspace = ? WHERE role = 'Member' AND manager_id = ?",
          [id, ws, m.id],
        );
      }
    })().catch((err) => {
      migrated = null;
      throw err;
    });
  }
  return migrated;
}

export async function listTeams(): Promise<Team[]> {
  await ensureTeams();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT team_id, name, workspace, manager_id FROM teams_techtrack ORDER BY workspace, name",
  );
  return rows.map(rowToTeam);
}

export async function getTeam(id: string): Promise<Team | null> {
  await ensureTeams();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT team_id, name, workspace, manager_id FROM teams_techtrack WHERE team_id = ? LIMIT 1",
    [id],
  );
  return rows.length ? rowToTeam(rows[0]) : null;
}

/** The team a Manager leads, if any. */
export async function teamOfManager(managerId: string): Promise<Team | null> {
  await ensureTeams();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT team_id, name, workspace, manager_id FROM teams_techtrack WHERE manager_id = ? LIMIT 1",
    [managerId],
  );
  return rows.length ? rowToTeam(rows[0]) : null;
}

async function teamMembers(teamId: string): Promise<{ id: string; name: string; email: string }[]> {
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT id, name, email FROM users_techtrack WHERE role = 'Member' AND team_id = ?",
    [teamId],
  );
  return rows.map((r) => ({ id: String(r.id), name: r.name ?? "", email: r.email }));
}

export async function createTeam(input: { name: string; workspace: Ws; managerId?: string | null }): Promise<Team> {
  await ensureTeams();
  const team: Team = { id: uid("team"), name: input.name, workspace: input.workspace, managerId: null };
  await getPool().query("INSERT INTO teams_techtrack (team_id, name, workspace, manager_id) VALUES (?, ?, ?, NULL)", [
    team.id,
    team.name,
    team.workspace,
  ]);
  if (input.managerId) await setTeamManager(team.id, input.managerId);
  return { ...team, managerId: input.managerId ?? null };
}

export async function renameTeam(id: string, name: string): Promise<void> {
  await ensureTeams();
  await getPool().query("UPDATE teams_techtrack SET name = ? WHERE team_id = ?", [name, id]);
}

/** Move a team (its manager and every employee) to another workspace. */
export async function setTeamWorkspace(id: string, workspace: Ws): Promise<void> {
  const team = await getTeam(id);
  if (!team || team.workspace === workspace) return;
  const pool = getPool();
  await pool.query("UPDATE teams_techtrack SET workspace = ? WHERE team_id = ?", [workspace, id]);
  await pool.query("UPDATE users_techtrack SET workspace = ? WHERE role = 'Member' AND team_id = ?", [workspace, id]);
  const people = await teamMembers(id);
  if (team.managerId) {
    await pool.query("UPDATE users_techtrack SET workspace = ? WHERE id = ?", [workspace, team.managerId]);
    const mgr = await findById(team.managerId);
    if (mgr) people.push({ id: mgr.id, name: mgr.name, email: mgr.email });
  }
  for (const p of people) await addToRoster(workspace, p);
}

/**
 * Make `managerId` (a Manager) the lead of a team, or clear the lead with null.
 * A Manager leads one team only, so they leave any team they led before.
 */
export async function setTeamManager(id: string, managerId: string | null): Promise<void> {
  const team = await getTeam(id);
  if (!team) return;
  const pool = getPool();
  if (managerId) {
    const prev = await teamOfManager(managerId);
    if (prev && prev.id !== id) {
      await pool.query("UPDATE teams_techtrack SET manager_id = NULL WHERE team_id = ?", [prev.id]);
      await pool.query("UPDATE users_techtrack SET manager_id = NULL WHERE role = 'Member' AND team_id = ?", [prev.id]);
    }
  }
  await pool.query("UPDATE teams_techtrack SET manager_id = ? WHERE team_id = ?", [managerId, id]);
  await pool.query("UPDATE users_techtrack SET manager_id = ? WHERE role = 'Member' AND team_id = ?", [managerId, id]);
  if (managerId) {
    await pool.query("UPDATE users_techtrack SET workspace = ? WHERE id = ?", [team.workspace, managerId]);
    const mgr = await findById(managerId);
    if (mgr) await addToRoster(team.workspace, mgr);
  }
}

/** Put an employee in a team (null = unassigned); they follow its workspace and manager. */
export async function setMemberTeam(user: Pick<User, "id" | "name" | "email">, teamId: string | null): Promise<void> {
  await ensureTeams();
  const pool = getPool();
  if (!teamId) {
    await pool.query("UPDATE users_techtrack SET team_id = NULL, manager_id = NULL WHERE id = ?", [user.id]);
    return;
  }
  const team = await getTeam(teamId);
  if (!team) throw new Error("Team not found");
  await pool.query("UPDATE users_techtrack SET team_id = ?, manager_id = ?, workspace = ? WHERE id = ?", [
    team.id,
    team.managerId,
    team.workspace,
    user.id,
  ]);
  await addToRoster(team.workspace, user);
}

/** Delete a team. Its people are kept: employees become unassigned. */
export async function deleteTeam(id: string): Promise<void> {
  await ensureTeams();
  const pool = getPool();
  await pool.query("UPDATE users_techtrack SET team_id = NULL, manager_id = NULL WHERE role = 'Member' AND team_id = ?", [
    id,
  ]);
  await pool.query("DELETE FROM teams_techtrack WHERE team_id = ?", [id]);
}

/** When a user stops being a Manager, their team loses its lead. */
export async function releaseManager(managerId: string): Promise<void> {
  const team = await teamOfManager(managerId);
  if (team) await setTeamManager(team.id, null);
}

/** When a user stops being an employee, they leave their team. */
export async function releaseMember(userId: string): Promise<void> {
  await ensureTeams();
  await getPool().query("UPDATE users_techtrack SET team_id = NULL WHERE id = ?", [userId]);
}

export { ensureTeams };
