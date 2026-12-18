/**
 * User accounts data layer (MySQL). SERVER-ONLY.
 * Table: users_techtrack. Roles: Admin | Manager | Member (Member = employee).
 */
import type { RowDataPacket } from "mysql2";
import type { Role, User } from "@/lib/auth/types";
import { uid } from "@/lib/utils";
import { ensureSchema, getPool } from "./mysql";

/**
 * Sign-in is Google-only, so no password is stored. The legacy NOT NULL
 * password_hash column gets this marker, which can never match a password.
 */
const NO_PASSWORD = "!google-sso";

function rowToUser(r: RowDataPacket): User {
  return {
    id: String(r.id),
    email: r.email,
    name: r.name ?? "",
    role: (r.role ?? "Member") as Role,
    managerId: r.manager_id ?? null,
    picture: r.picture ?? null,
    workspace: r.workspace ? String(r.workspace) : null,
    teamId: r.team_id ?? null,
    // a row from before the column existed reads as active
    active: r.active == null ? true : Number(r.active) === 1,
  };
}

/** Ensure the bootstrap admin (ADMIN_EMAIL from env) exists. Idempotent. */
let adminReady: Promise<void> | null = null;
export function ensureAdmin(): Promise<void> {
  if (!adminReady) {
    adminReady = (async () => {
      await ensureSchema();
      await ensureSuperAdmin();
      const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
      if (!email) return; // no bootstrap configured
      const pool = getPool();
      const [rows] = await pool.query<RowDataPacket[]>(
        "SELECT id FROM users_techtrack WHERE email = ? LIMIT 1",
        [email],
      );
      if (rows.length > 0) return; // already seeded; never overwrite
      await pool.query(
        "INSERT INTO users_techtrack (id, email, password_hash, name, role, manager_id) VALUES (?, ?, ?, ?, 'Super Admin', NULL)",
        [uid("u"), email, NO_PASSWORD, ""],
      );
    })().catch((err) => {
      adminReady = null;
      throw err;
    });
  }
  return adminReady;
}

export async function findByEmail(email: string): Promise<User | null> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT id, email, name, role, manager_id, picture, workspace, team_id, active FROM users_techtrack WHERE email = ? LIMIT 1",
    [email.trim().toLowerCase()],
  );
  return rows.length ? rowToUser(rows[0]) : null;
}

export async function findById(id: string): Promise<User | null> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT id, email, name, role, manager_id, picture, workspace, team_id, active FROM users_techtrack WHERE id = ? LIMIT 1",
    [id],
  );
  return rows.length ? rowToUser(rows[0]) : null;
}

export async function listAll(): Promise<User[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT id, email, name, role, manager_id, picture, workspace, team_id, active FROM users_techtrack ORDER BY role, name",
  );
  return rows.map(rowToUser);
}

export async function listByTeam(teamId: string): Promise<User[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT id, email, name, role, manager_id, picture, workspace, team_id, active FROM users_techtrack WHERE role = 'Member' AND team_id = ? ORDER BY name",
    [teamId],
  );
  return rows.map(rowToUser);
}

export async function listByManager(managerId: string): Promise<User[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT id, email, name, role, manager_id, picture, workspace, team_id, active FROM users_techtrack WHERE manager_id = ? ORDER BY name",
    [managerId],
  );
  return rows.map(rowToUser);
}

export interface CreateUserInput {
  email: string;
  name: string;
  role: Role;
  managerId?: string | null;
  workspace?: string | null;
  teamId?: string | null;
}

export async function createUser(input: CreateUserInput): Promise<User> {
  await ensureSchema();
  const id = uid("u");
  await getPool().query(
    "INSERT INTO users_techtrack (id, email, password_hash, name, role, manager_id, workspace, team_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [
      id,
      input.email.trim().toLowerCase(),
      NO_PASSWORD,
      input.name,
      input.role,
      input.role === "Member" ? (input.managerId ?? null) : null,
      input.workspace ?? null,
      input.role === "Member" ? (input.teamId ?? null) : null,
    ],
  );
  return {
    id,
    email: input.email.trim().toLowerCase(),
    name: input.name,
    role: input.role,
    managerId: input.managerId ?? null,
    workspace: input.workspace ?? null,
    teamId: input.role === "Member" ? (input.teamId ?? null) : null,
  };
}

export interface UpdateUserInput {
  name?: string;
  email?: string;
  picture?: string | null;
  workspace?: string | null;
  teamId?: string | null;
  role?: Role;
  managerId?: string | null;
  /** false = deactivated: cannot sign in, and IntelligenceOS cannot act as them. */
  active?: boolean;
}

export async function updateUser(id: string, patch: UpdateUserInput): Promise<void> {
  await ensureSchema();
  const sets: string[] = [];
  const vals: (string | null)[] = [];
  if (patch.name !== undefined) {
    sets.push("name = ?");
    vals.push(patch.name);
  }
  if (patch.email !== undefined) {
    sets.push("email = ?");
    vals.push(patch.email.trim().toLowerCase());
  }
  if (patch.teamId !== undefined) {
    sets.push("team_id = ?");
    vals.push(patch.teamId);
  }
  if (patch.workspace !== undefined) {
    sets.push("workspace = ?");
    vals.push(patch.workspace);
  }
  if (patch.picture !== undefined) {
    sets.push("picture = ?");
    vals.push(patch.picture);
  }
  if (patch.active !== undefined) {
    sets.push("active = ?");
    vals.push(patch.active ? "1" : "0");
  }
  if (patch.role !== undefined) {
    sets.push("role = ?");
    vals.push(patch.role);
    // A non-member has no manager.
    sets.push("manager_id = ?");
    vals.push(patch.role === "Member" ? (patch.managerId ?? null) : null);
  } else if (patch.managerId !== undefined) {
    sets.push("manager_id = ?");
    vals.push(patch.managerId);
  }
  if (sets.length === 0) return;
  vals.push(id);
  await getPool().query(`UPDATE users_techtrack SET ${sets.join(", ")} WHERE id = ?`, vals);
}

/**
 * Delete one user. A deleted Manager's team stays, without a manager; their
 * employees are kept (never deleted along with them).
 */
export async function deleteUser(id: string): Promise<void> {
  await ensureSchema();
  const pool = getPool();
  await pool.query("UPDATE teams_techtrack SET manager_id = NULL WHERE manager_id = ?", [id]);
  await pool.query("UPDATE users_techtrack SET manager_id = NULL WHERE manager_id = ?", [id]);
  await pool.query("DELETE FROM users_techtrack WHERE id = ?", [id]);
}

/** Users with Admin-level access (Super Admin + Admin). */
export async function countAdmins(): Promise<number> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM users_techtrack WHERE role IN ('Admin', 'Super Admin')",
  );
  return Number(rows[0]?.n ?? 0);
}

export async function countSuperAdmins(): Promise<number> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM users_techtrack WHERE role = 'Super Admin'",
  );
  return Number(rows[0]?.n ?? 0);
}

/**
 * Super Admin arrived after Admin. While nobody is a Super Admin yet, every
 * Admin becomes one — they keep exactly the powers they had (Admins could
 * already manage other Admins). After that, Super Admins hand the role out.
 */
async function ensureSuperAdmin(): Promise<void> {
  if ((await countSuperAdmins()) > 0) return;
  await getPool().query("UPDATE users_techtrack SET role = 'Super Admin' WHERE role = 'Admin'");
}

/** Active Super Admins (deactivating the last one is refused). */
export async function countActiveSuperAdmins(): Promise<number> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM users_techtrack WHERE role = 'Super Admin' AND active = 1",
  );
  return Number(rows[0]?.n ?? 0);
}

export async function emailExists(email: string): Promise<boolean> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT 1 FROM users_techtrack WHERE email = ? LIMIT 1",
    [email.trim().toLowerCase()],
  );
  return rows.length > 0;
}
