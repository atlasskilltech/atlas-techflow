import { describe, expect, it, vi } from "vitest";
import { internalConfig } from "@/lib/config";
import type { User } from "@/lib/auth/types";

const roster = [{ id: "m1", name: "Rizwan Hashmi", title: "", roleGroup: "", email: "rizwan@x.edu" }];
const records = {
  workItems: [
    { id: "w1", source: "manual", workItem: "CRM: export fails", assignedTo: "Prasun Pakhira", status: "To do", dateCreated: "2026-12-10" },
    { id: "w2", source: "manual", workItem: "WATI: template sync", assignedTo: "prasun pakhira; Rizwan Hashmi", status: "In progress", dateCreated: "2026-12-11" },
    { id: "w3", source: "manual", workItem: "Old fix", assignedTo: "Prasun Pakhira", status: "Done", dateCreated: "2026-12-01" },
    { id: "w4", source: "manual", workItem: "Someone else's", assignedTo: "Rizwan Hashmi", status: "To do", dateCreated: "2026-12-12" },
  ],
};

vi.mock("@/lib/db/team-types", () => ({
  allConfigs: async () => [internalConfig],
  resolveConfig: async (id: string) => (id === "internal" ? internalConfig : null),
}));
vi.mock("@/lib/db/workspace", () => ({
  loadWorkspace: async () => ({ roster, records, config: { lists: {} } }),
  listRoster: async () => roster,
  memberByEmail: async (_w: string, email: string) => roster.find((m) => m.email === email) ?? null,
  getRecord: async () => null,
}));
vi.mock("@/lib/db/user-options", () => ({ listUserOptions: async () => ({}) }));
vi.mock("@/lib/hr/directory", () => ({ getHrDirectory: async () => null }));

const admin: User = { id: "p", email: "prasun@x.edu", name: "Prasun Pakhira", role: "Admin" };

describe("TARA: my open work items", () => {
  it("finds To do + In progress items assigned by account name (not on the roster), not Done ones", async () => {
    const { runReadTool } = await import("./agent");
    const out = (await runReadTool(admin, "internal", "search_entries", { mine: true, open: true })) as { total: number; rows: { id: string; link: string }[] };
    expect(out.total).toBe(2);
    expect(out.rows.map((r) => r.id).sort()).toEqual(["w1", "w2"]);
    expect(out.rows[0].link).toMatch(/^\/internal\/logs\/workItems\?open=w/);
  });

  it("reads status \"open\" as not done, never as a literal status", async () => {
    const { runReadTool } = await import("./agent");
    const out = (await runReadTool(admin, "internal", "search_entries", { status: "open" })) as { total: number };
    expect(out.total).toBe(3);
  });

  it("still matches an exact status", async () => {
    const { runReadTool } = await import("./agent");
    const out = (await runReadTool(admin, "internal", "search_entries", { status: "In progress" })) as { total: number };
    expect(out.total).toBe(1);
  });

  it("keeps only safe links", async () => {
    const { cleanLinks } = await import("./types");
    expect(
      cleanLinks([
        { title: "a", href: "/internal/logs/workItems?open=w1", status: "To do" },
        { title: "b", href: "javascript:alert(1)" },
        { title: "c", href: "//evil.com" },
        { title: "d", href: "https://crm.example/t/1" },
      ]).map((l) => l.title),
    ).toEqual(["a", "d"]);
  });

  it("turns portal tickets into links (their own URL, else the Tickets page)", async () => {
    const { portalLinks } = await import("./agent");
    const ctx = { links: [] as { href: string }[], current: "internal" };
    portalLinks(ctx as never, { rows: [{ ref: "CRM-12", title: "Login", status: "in_progress", url: "https://crm.example/t/12" }, { ref: "HR-3", title: "Leave", status: "open", url: null }] });
    expect(ctx.links.map((l) => l.href)).toEqual(["https://crm.example/t/12", "/internal/tickets"]);
  });
});
