import type { Role, User } from "./types";

export interface DemoAccount extends User {
  password: string;
}

export const DEMO_ACCOUNTS: DemoAccount[] = [
  { id: "u-admin", email: "admin@atlas.test", password: "Admin@123", name: "Aisha Admin", role: "Admin" },
  { id: "u-manager", email: "manager@atlas.test", password: "Manager@123", name: "Maya Manager", role: "Manager" },
  { id: "u-member", email: "member@atlas.test", password: "Member@123", name: "Sam Member", role: "Member" },
];

export const ROLE_SUMMARY: Record<Role, string> = {
  Admin: "Full access — everything",
  Manager: "Edit logs, roster and targets",
  Member: "Add own entries and view",
};
