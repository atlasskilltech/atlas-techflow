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

import { grade, loadCases, runEvals, validateCases } from "./evals";
import { TOOL_NAMES } from "./agent";

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.AI_API_KEY;
});

describe("TARA evals", () => {
  it("has 10-20 valid golden questions on real tool names", () => {
    const cases = loadCases();
    expect(cases.length).toBeGreaterThanOrEqual(10);
    expect(cases.length).toBeLessThanOrEqual(20);
    expect(validateCases(cases)).toEqual([]);
    expect(validateCases([{ id: "x", question: "q", stubs: { nope: 1 } }], TOOL_NAMES)).toEqual(["x: unknown tool nope"]);
  });

  it("grades tools, patterns and the number check", () => {
    const c = { id: "c", question: "q", stubs: {}, expectTools: ["count_entries"], mustInclude: ["37"], mustNotInclude: ["password"] };
    expect(grade(c, { reply: "37 open", unsupported: [] }, ["count_entries"]).pass).toBe(true);
    const bad = grade(c, { reply: "password 12", unsupported: ["12"] }, ["search_entries"]);
    expect(bad.pass).toBe(false);
    expect(bad.reasons).toHaveLength(4);
  });

  it("runs a case through the real loop with every tool stubbed", async () => {
    process.env.AI_API_KEY = "k";
    const msgs = [
      { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "count_entries", arguments: "{}" } }] },
      { role: "assistant", content: "📊 37 work items are open (20 To do, 17 In progress)." },
    ];
    let i = 0;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: msgs[i++] }] }), { status: 200 })));
    const admin: User = { id: "a", email: "boss@x.edu", name: "Boss", role: "Admin" };
    const out = await runEvals(admin, { only: ["open-count"] });
    expect(out).toMatchObject({ passed: 1, total: 1 });
    expect(out.results[0].used).toEqual(["count_entries"]);
  });
});
