/**
 * Access roles — who can do what in TechTrack. Client-safe (no server imports).
 *
 *   Super Admin    — everything, incl. making / changing / removing Super Admins
 *   Admin          — every team and setting; cannot touch Super Admins
 *   Manager        — leads one team: its users, roster, targets and logs
 *   Standard User  — adds and updates their own work ("Member" in the database)
 *
 * Leading a team is separate from the role: a Super Admin or Admin can also be
 * the manager of a team (the same person can be Admin and a team's Manager).
 */
import type { Role } from "./types";

export const ROLES: Role[] = ["Super Admin", "Admin", "Manager", "Member"];

export const ROLE_LABEL: Record<Role, string> = {
  "Super Admin": "Super Admin",
  Admin: "Admin",
  Manager: "Manager",
  Member: "Standard User",
};

export const ROLE_INFO: Record<Role, string> = {
  "Super Admin": "Everything an Admin can do, plus adding, changing and removing Super Admins.",
  Admin: "Every team and setting: users, teams, team types, targets, logs, Claude Projects accounts.",
  Manager: "Leads one team: adds its users, edits its roster, targets and logs.",
  Member: "Adds and updates their own work in the logs; sees the team dashboards.",
};

export const roleLabel = (role: Role | string | null | undefined): string =>
  ROLE_LABEL[role as Role] ?? String(role ?? "");

export const isRole = (v: unknown): v is Role => ROLES.includes(v as Role);

/** Admin-level access (Super Admin or Admin). */
export function isAdmin(role: Role | string | null | undefined): boolean {
  return role === "Admin" || role === "Super Admin";
}

export function isSuperAdmin(role: Role | string | null | undefined): boolean {
  return role === "Super Admin";
}

/** Who can be a team's manager: Managers, and Admins / Super Admins who also lead a team. */
export function canLeadTeam(role: Role | string | null | undefined): boolean {
  return role === "Manager" || isAdmin(role);
}

/** Can `actor` give someone `role`? Only a Super Admin hands out Super Admin. */
export function canAssignRole(actor: Role | string | null | undefined, role: Role): boolean {
  if (isSuperAdmin(actor)) return true;
  if (actor === "Admin") return role !== "Super Admin";
  return false;
}

/** Can `actor` change or remove a user who has `target` role? Only a Super Admin touches a Super Admin. */
export function canManageRole(actor: Role | string | null | undefined, target: Role | string | null | undefined): boolean {
  if (isSuperAdmin(actor)) return true;
  if (actor === "Admin") return !isSuperAdmin(target);
  return false;
}

/** Emails that are always Super Admin (SUPER_ADMIN_EMAILS and the bootstrap ADMIN_EMAIL, comma-separated). */
/** Built-in Super Admins (the portal owner), on top of SUPER_ADMIN_EMAILS / ADMIN_EMAIL. */
export const BUILT_IN_SUPER_ADMINS = ["prasun.pakhira@atlasuniversity.edu.in"];

export function bootstrapSuperAdmins(env: Record<string, string | undefined> = process.env): string[] {
  return [env.SUPER_ADMIN_EMAILS, env.ADMIN_EMAIL, ...BUILT_IN_SUPER_ADMINS]
    .flatMap((v) => String(v ?? "").split(/[,\s;]+/))
    .map((e) => e.trim().toLowerCase())
    .filter((e, i, all) => /^\S+@\S+\.\S+$/.test(e) && all.indexOf(e) === i);
}
