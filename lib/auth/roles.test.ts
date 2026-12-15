import { describe, expect, it } from "vitest";
import { bootstrapSuperAdmins, canAssignRole, canLeadTeam, canManageRole, isAdmin, roleLabel } from "./roles";
import { can } from "./permissions";

describe("roles", () => {
  it("Super Admin and Admin have admin access; Manager and Standard User don't", () => {
    expect(isAdmin("Super Admin")).toBe(true);
    expect(isAdmin("Admin")).toBe(true);
    expect(isAdmin("Manager")).toBe(false);
    expect(isAdmin("Member")).toBe(false);
    expect(can("Super Admin", "resetDemo")).toBe(true);
  });
  it("an Admin or Super Admin can also lead a team", () => {
    expect(canLeadTeam("Admin")).toBe(true);
    expect(canLeadTeam("Super Admin")).toBe(true);
    expect(canLeadTeam("Manager")).toBe(true);
    expect(canLeadTeam("Member")).toBe(false);
  });
  it("only a Super Admin hands out or touches Super Admin", () => {
    expect(canAssignRole("Admin", "Super Admin")).toBe(false);
    expect(canAssignRole("Admin", "Admin")).toBe(true);
    expect(canAssignRole("Super Admin", "Super Admin")).toBe(true);
    expect(canAssignRole("Manager", "Member")).toBe(false);
    expect(canManageRole("Admin", "Super Admin")).toBe(false);
    expect(canManageRole("Admin", "Admin")).toBe(true);
    expect(canManageRole("Super Admin", "Super Admin")).toBe(true);
  });
  it("labels Member as Standard User", () => {
    expect(roleLabel("Member")).toBe("Standard User");
  });
  it("reads bootstrap Super Admin emails", () => {
    expect(bootstrapSuperAdmins({ SUPER_ADMIN_EMAILS: "A@x.com, b@y.in", ADMIN_EMAIL: "c@z.org" })).toEqual(["a@x.com", "b@y.in", "c@z.org", "prasun.pakhira@atlasuniversity.edu.in"]);
    expect(bootstrapSuperAdmins({})).toEqual(["prasun.pakhira@atlasuniversity.edu.in"]);
  });
});
