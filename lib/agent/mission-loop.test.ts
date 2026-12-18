import { afterEach, describe, expect, it, vi } from "vitest";
import { internalConfig } from "@/lib/config";
import type { User } from "@/lib/auth/types";

const roster = [
  { id: "m1", name: "Faizan Shaikh", title: "", roleGroup: "", email: "faizan@x.edu" },
  { id: "m2", name: "Rizwan Hashmi", title: "", roleGroup: "", email: "rizwan@x.edu" },
];
const records = {
  workItems: [{ id: "w1", source: "manual", workItem: "Old bug", assignedTo: "Rizwan Hashmi", status: "To do", dateCreated: "2026-12-01" }],
};

vi.mock("@/lib/db/team-types", () => ({
  allConfigs: async () => [internalConfig],
  resolveConfig: async (id: string) => (id === "internal" ? internalConfig : null),
}));
vi.mock("@/lib/db/workspace", () => ({
  loadWorkspace: async () => ({ roster, records, config: { lists: { platform: ["CRM"], workType: ["Bug fix"] } } }),
  listRoster: async () => roster,
  memberByEmail: async (_w: string, email: string) => roster.find((m) => m.email === email) ?? null,
  getRecord: async (_w: string, id: string) => {
    const r = records.workItems.find((x) => x.id === id);
    return r ? { logKey: "workItems", record: r } : null;
  },
}));
vi.mock("@/lib/db/user-options", () => ({ listUserOptions: async () => ({}) }));
vi.mock("@/lib/hr/directory", () => ({
  getHrDirectory: async () => ({
    departments: ["Admissions", "Software Development"],
    people: {
      Admissions: [{ name: "Riya Shah", designation: null }],
      "Software Development": [{ name: "Faizan Shaikh", designation: null, email: "FAIZAN@x.edu" }],
    },
  }),
}));

vi.mock("./database", () => ({ DATABASE_TOOL_DESCRIPTION: "db", runDatabaseTool: async () => ({ tables: [{ table: "records_techtrack", approxRows: 12 }] }) }));

const bodies: { tools?: { function: { name: string } }[] }[] = [];
function stubOpenAi(calls: { name: string; args: unknown }[], final = "Report.") {
  let i = 0;
  bodies.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_u: unknown, init?: { body?: string }) => {
      bodies.push(JSON.parse(String(init?.body ?? "{}")));
      const call = calls[i++];
      const message = call
        ? { role: "assistant", content: null, tool_calls: [{ id: `c${i}`, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } }] }
        : { role: "assistant", content: final };
      return new Response(JSON.stringify({ choices: [{ message }] }), { status: 200 });
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.AI_API_KEY;
});

const ticket = { workItem: "Stuck item", platform: "CRM", workType: "Bug fix", department: "Admissions", requestedBy: "Riya Shah", assignedTo: "Rizwan Hashmi" };

describe("TARA in mission mode", () => {
  it("prepares several agent-originated changes, capped per run, and never saves one itself", async () => {
    process.env.AI_API_KEY = "k";
    stubOpenAi([
      { name: "propose_update_entry", args: { id: "w1", values: { status: "Done" } } },
      { name: "create_ticket", args: { values: ticket } },
      { name: "create_ticket", args: { values: { ...ticket, workItem: "Another" } } },
    ]);
    const { runAgent } = await import("./agent");
    const manager: User = { id: "m", email: "m@x.edu", name: "Mona", role: "Manager", workspace: "internal" };
    const out = await runAgent({
      me: manager,
      current: "internal",
      history: [{ role: "user", content: "daily analysis" }],
      portalTickets: async () => ({}),
      mission: { name: "TARA daily analysis", maxProposals: 2, readAll: true },
    });
    expect(out.proposals).toHaveLength(2);
    expect(out.proposals.every((p) => p.origin === "agent" && !p.state)).toBe(true);
    // the mission reads the whole database even as a Manager; the prompt says so
    expect(bodies[0].tools?.some((t) => t.function.name === "techtrack_database")).toBe(true);
    expect(JSON.stringify(bodies[0])).toMatch(/MISSION MODE/);
  });

  it("offers techtrack_database to Admins only in chat", async () => {
    process.env.AI_API_KEY = "k";
    const { runAgent } = await import("./agent");
    const member: User = { id: "f", email: "faizan@x.edu", name: "Faizan Shaikh", role: "Member", workspace: "internal" };
    stubOpenAi([{ name: "techtrack_database", args: { op: "tables" } }]);
    await runAgent({ me: member, current: "internal", history: [{ role: "user", content: "tables?" }], portalTickets: async () => ({}) });
    expect(bodies[0].tools?.some((t) => t.function.name === "techtrack_database")).toBe(false);
    expect(JSON.stringify(bodies[1])).toMatch(/Only Admins and Super Admins/);
    const admin: User = { id: "a", email: "boss@x.edu", name: "Boss", role: "Admin" };
    stubOpenAi([{ name: "techtrack_database", args: { op: "tables" } }]);
    await runAgent({ me: admin, current: "internal", history: [{ role: "user", content: "tables?" }], portalTickets: async () => ({}) });
    expect(bodies[0].tools?.some((t) => t.function.name === "techtrack_database")).toBe(true);
    expect(JSON.stringify(bodies[1])).toMatch(/records_techtrack/);
  });
});

describe("TARA: the number check on a final answer", () => {
  function script(msgs: unknown[]) {
    let i = 0;
    bodies.length = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: unknown, init?: { body?: string }) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")));
        return new Response(JSON.stringify({ choices: [{ message: msgs[i++] }] }), { status: 200 });
      }),
    );
  }
  const call = (name: string, args: unknown) => ({ role: "assistant", content: null, tool_calls: [{ id: "c", type: "function", function: { name, arguments: JSON.stringify(args) } }] });
  const admin: User = { id: "a", email: "boss@x.edu", name: "Boss", role: "Admin" };

  it("re-asks once with the unsupported figures, and keeps the fixed answer", async () => {
    process.env.AI_API_KEY = "k";
    script([call("techtrack_database", { op: "tables" }), { role: "assistant", content: "There are 57 rows." }, { role: "assistant", content: "There are 12 rows." }]);
    const { runAgent } = await import("./agent");
    const out = await runAgent({ me: admin, current: "internal", history: [{ role: "user", content: "how many?" }], portalTickets: async () => ({}) });
    expect(out.reply).toBe("There are 12 rows.");
    expect(out.unsupported).toEqual([]);
    expect(out.numbersChecked).toBe(1);
    expect(JSON.stringify(bodies[2])).toMatch(/could not be found in the tool results: 57/);
  });

  it("still unsupported after one re-ask: keeps the answer and adds the note", async () => {
    process.env.AI_API_KEY = "k";
    script([{ role: "assistant", content: "About 345 tickets are open." }, { role: "assistant", content: "About 346 tickets are open." }]);
    const { runAgent } = await import("./agent");
    const out = await runAgent({ me: admin, current: "internal", history: [{ role: "user", content: "open?" }], portalTickets: async () => ({}) });
    expect(out.reply).toMatch(/^About 346 tickets are open\.\n\nNote: 1 figure\(s\) above could not be traced to the data and may be inaccurate\.$/);
    expect(out.unsupported).toEqual(["346"]);
    expect(bodies).toHaveLength(2);
  });
});
