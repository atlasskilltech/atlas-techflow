import type { Role } from "./types";

export type Permission =
  | "editLogs"
  | "deleteLogs"
  | "editRoster"
  | "editTargets"
  | "addOwnEntries"
  | "resetDemo";

const MATRIX: Record<Role, Permission[]> = {
  "Super Admin": ["editLogs", "deleteLogs", "editRoster", "editTargets", "addOwnEntries", "resetDemo"],
  Admin: ["editLogs", "deleteLogs", "editRoster", "editTargets", "addOwnEntries", "resetDemo"],
  Manager: ["editLogs", "deleteLogs", "editRoster", "editTargets", "addOwnEntries"],
  Member: ["addOwnEntries"],
};

export function can(role: Role | undefined, permission: Permission): boolean {
  if (!role) return false;
  return MATRIX[role].includes(permission);
}
