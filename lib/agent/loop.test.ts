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

/** OpenAI answers: first a tool call, then a final message. */
function stubOpenAi(calls: { name: string; args: unknown }[]) {
  let i = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      const call = calls[i++];
      const message = call
        ? { role: "assistant", content: null, tool_calls: [{ id: `c${i}`, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } }] }
        : { role: "assistant", content: "Please press Confirm." };
      return new Response(JSON.stringify({ choices: [{ message }] }), { status: 200 });
    }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.AI_API_KEY;
});

const ticket = {
  workItem: "Lead export fails",
  platform: "CRM",
  workType: "Bug fix",
  department: "Admissions",
  requestedBy: "Riya Shah",
  assignedTo: "Rizwan Hashmi",
};

async function ask(me: User, calls: { name: string; args: unknown }[], pendingCards?: { kind: "add" | "update" | "delete"; title: string; fields: { label: string; value: string }[] }[]) {
  process.env.AI_API_KEY = "k";
  stubOpenAi(calls);
  const { runAgent } = await import("./agent");
  return runAgent({ me, current: "internal", history: [{ role: "user", content: "raise a ticket" }], portalTickets: async () => ({}), pendingCards });
}

describe("TARA: the conversation loop", () => {
  it("prepares a ticket card for an Admin without saving it", async () => {
    const admin: User = { id: "a", email: "boss@x.edu", name: "Boss", role: "Admin" };
    const out = await ask(admin, [{ name: "create_ticket", args: { workspace: "internal", values: ticket } }]);
    expect(out.reply).toBe("Please press Confirm.");
    expect(out.proposals).toHaveLength(1);
    expect(out.proposals[0]).toMatchObject({ kind: "add", workspace: "internal", logLabel: "Work Item Log" });
    expect(out.proposals[0].fields).toContainEqual({ label: "Assigned to", value: "Rizwan Hashmi" });
  });

  it("puts a Standard User on their own ticket, and won't let them change someone else's", async () => {
    const member: User = { id: "f", email: "faizan@x.edu", name: "Faizan Shaikh", role: "Member", workspace: "internal" };
    const out = await ask(member, [
      { name: "create_ticket", args: { values: ticket } },
      { name: "propose_update_entry", args: { id: "w1", values: { status: "Done" } } },
      { name: "propose_delete_entry", args: { id: "w1" } },
    ]);
    expect(out.proposals).toHaveLength(1);
    expect(out.proposals[0].fields).toContainEqual({ label: "Assigned to", value: "Faizan Shaikh; Rizwan Hashmi" });
  });

  it("does not create anything while one of the three asked fields is missing", async () => {
    const admin: User = { id: "a", email: "boss@x.edu", name: "Boss", role: "Admin" };
    const out = await ask(admin, [{ name: "create_ticket", args: { values: { workItem: "x" } } }]);
    expect(out.proposals).toHaveLength(0);
  });

  it("fills the rest itself, forgives spelling, and stays in the team type the person is on", async () => {
    const member: User = { id: "f", email: "faizan@x.edu", name: "Faizan Shaikh", role: "Member", workspace: "internal" };
    const out = await ask(member, [
      {
        name: "create_ticket",
        args: { workspace: "it", values: { workItem: "Lead filter broken", platform: "crm", department: "admision", requestedBy: "riya", workType: "bug fx", status: "Done", dateCreated: "2020-01-01" } },
      },
    ]);
    expect(out.proposals).toHaveLength(1);
    const card = out.proposals[0];
    expect(card.workspace).toBe("internal");
    const f = Object.fromEntries(card.fields.map((x) => [x.label, x.value]));
    expect(f).toMatchObject({
      "Requesting department": "Admissions",
      "Requested by": "Riya Shah",
      "Work type": "Bug fix",
      "Assigned to": "Faizan Shaikh",
      Platform: "CRM",
      Status: "To do",
    });
    expect(f["Date created"]).not.toBe("2020-01-01");
  });

  it("finds the department from the requester", async () => {
    const member: User = { id: "f", email: "faizan@x.edu", name: "Faizan Shaikh", role: "Member", workspace: "internal" };
    const out = await ask(member, [{ name: "create_ticket", args: { values: { workItem: "x", requestedBy: "Riya", workType: "Bug fix", platform: "CRM" } } }]);
    expect(out.proposals[0].fields).toContainEqual({ label: "Requesting department", value: "Admissions" });
  });

  it("makes one card per reply, however often the model asks", async () => {
    const admin: User = { id: "a", email: "boss@x.edu", name: "Boss", role: "Admin" };
    const call = { name: "create_ticket", args: { values: ticket } };
    const out = await ask(admin, [call, call, call]);
    expect(out.proposals).toHaveLength(1);
  });

  it("doesn't repeat a card that is already waiting for Confirm", async () => {
    const admin: User = { id: "a", email: "boss@x.edu", name: "Boss", role: "Admin" };
    const first = await ask(admin, [{ name: "create_ticket", args: { values: ticket } }]);
    const again = await ask(admin, [{ name: "create_ticket", args: { values: ticket } }], first.proposals);
    expect(again.proposals).toHaveLength(0);
  });

  it("matches the platform the person typed", async () => {
    const admin: User = { id: "a", email: "boss@x.edu", name: "Boss", role: "Admin" };
    const crm = await ask(admin, [{ name: "create_ticket", args: { values: { ...ticket, platform: "crm" } } }]);
    expect(crm.proposals[0].fields).toContainEqual({ label: "Platform", value: "CRM" });
  });

  it("saves the ticket straight away with only Platform, Department and Requested by, defaults for the rest", async () => {
    const member: User = { id: "f", email: "faizan@x.edu", name: "Faizan Shaikh", role: "Member", workspace: "internal" };
    process.env.AI_API_KEY = "k";
    stubOpenAi([{ name: "create_ticket", args: { values: { platform: "CRM", department: "Admissions", requestedBy: "Riya", workType: "UI fix" } } }]);
    const saved: unknown[] = [];
    const { runAgent } = await import("./agent");
    const out = await runAgent({
      me: member,
      current: "internal",
      history: [{ role: "user", content: "x" }],
      portalTickets: async () => ({}),
      save: async (a) => {
        saved.push(a);
        return { ok: true, id: "w9", workspace: "internal", logKey: "workItems", logLabel: "Work Item Log" };
      },
    });
    expect(saved).toHaveLength(1);
    expect(out.proposals[0]).toMatchObject({ state: "done", logKey: "workItems" });
    const values = (saved[0] as { values: Record<string, unknown> }).values;
    expect(values).toMatchObject({
      platform: "CRM",
      department: "Admissions",
      requestedBy: "Riya Shah",
      assignedTo: "Faizan Shaikh",
      status: "To do",
      workType: "Bug fix",
      workItem: "CRM request from Riya Shah",
    });
  });

  it("asks only for a missing Platform / Department / Requested by", async () => {
    const admin: User = { id: "a", email: "boss@x.edu", name: "Boss", role: "Admin" };
    process.env.AI_API_KEY = "k";
    const bodies: { messages: { content: string }[] }[] = [];
    let i = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        const message =
          i++ === 0
            ? { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "create_ticket", arguments: JSON.stringify({ values: { department: "Admissions", requestedBy: "Riya Shah" } }) } }] }
            : { role: "assistant", content: "Which platform?" };
        return new Response(JSON.stringify({ choices: [{ message }] }), { status: 200 });
      }),
    );
    const { runAgent } = await import("./agent");
    const out = await runAgent({ me: admin, current: "internal", history: [{ role: "user", content: "x" }], portalTickets: async () => ({}), save: async () => ({ ok: false, error: "no", status: 500 }) });
    expect(out.proposals).toHaveLength(0);
    const result = JSON.parse(bodies[1].messages[bodies[1].messages.length - 1].content);
    expect(result.askAgain).toBe("Platform");
  });

  it("matches a typed answer to the real department / person, spelling forgiven", async () => {
    const member: User = { id: "f", email: "faizan@x.edu", name: "Faizan Shaikh", role: "Member", workspace: "internal" };
    process.env.AI_API_KEY = "k";
    const calls = [
      { name: "match_answer", args: { field: "department", text: "admision" } },
      { name: "match_answer", args: { field: "requested_by", text: "riya", department: "Admissions" } },
      { name: "match_answer", args: { field: "work_type", text: "bug fx" } },
      { name: "match_answer", args: { field: "requested_by", text: "zzzz" } },
    ];
    const bodies: { messages: { role: string; content: string }[] }[] = [];
    let i = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        const call = calls[i++];
        const message = call
          ? { role: "assistant", content: null, tool_calls: [{ id: `c${i}`, type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } }] }
          : { role: "assistant", content: "ok" };
        return new Response(JSON.stringify({ choices: [{ message }] }), { status: 200 });
      }),
    );
    const { runAgent } = await import("./agent");
    await runAgent({ me: member, current: "internal", history: [{ role: "user", content: "x" }], portalTickets: async () => ({}) });
    const results = bodies.slice(1).map((b) => JSON.parse(b.messages[b.messages.length - 1].content));
    expect(results[0]).toEqual({ match: "Admissions" });
    expect(results[1]).toMatchObject({ match: "Riya Shah", department: "Admissions" });
    expect(results[2]).toEqual({ match: "Bug fix" });
    expect(results[3]).toMatchObject({ notFound: true });
  });

  it("offers tap-to-answer options for its one question", async () => {
    const admin: User = { id: "a", email: "boss@x.edu", name: "Boss", role: "Admin" };
    const out = await ask(admin, [{ name: "ask_question", args: { options: ["CRM", " CRM ", "HRMS", "", "Google Admin"] } }]);
    expect(out.proposals).toHaveLength(0);
    expect(out.options).toEqual(["CRM", "HRMS", "Google Admin"]);
  });

  it("drops the options once a card is ready", async () => {
    const admin: User = { id: "a", email: "boss@x.edu", name: "Boss", role: "Admin" };
    const out = await ask(admin, [
      { name: "ask_question", args: { options: ["Yes", "No"] } },
      { name: "create_ticket", args: { workspace: "internal", values: ticket } },
    ]);
    expect(out.proposals).toHaveLength(1);
    expect(out.options).toBeUndefined();
  });

  it("says so plainly when the AI key is missing", async () => {
    const { runAgent } = await import("./agent");
    await expect(
      runAgent({ me: { id: "a", email: "a@x", name: "A", role: "Admin" }, current: null, history: [{ role: "user", content: "hi" }], portalTickets: async () => ({}) }),
    ).rejects.toThrow(/AI_API_KEY/);
  });
});

describe("TARA: never asks an answered question again", () => {
  const member: User = { id: "f", email: "faizan@x.edu", name: "Faizan Shaikh", role: "Member", workspace: "internal" };

  it("keeps each matched answer with the reply", async () => {
    process.env.AI_API_KEY = "k";
    stubOpenAi([
      { name: "match_answer", args: { field: "department", text: "admision" } },
      { name: "match_answer", args: { field: "platform", text: "crm" } },
    ]);
    const { runAgent } = await import("./agent");
    const out = await runAgent({ me: member, current: "internal", history: [{ role: "user", content: "admision" }], portalTickets: async () => ({}) });
    expect(out.facts).toMatchObject({ "Requesting department": "Admissions", Platform: "CRM" });
  });

  it("tells the model what was already answered earlier in the chat", async () => {
    process.env.AI_API_KEY = "k";
    const bodies: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: { body: string }) => {
        bodies.push(init.body);
        return new Response(JSON.stringify({ choices: [{ message: { role: "assistant", content: "Who requested it?" } }] }), { status: 200 });
      }),
    );
    const { runAgent } = await import("./agent");
    await runAgent({
      me: member,
      current: "internal",
      history: [{ role: "user", content: "riya" }],
      portalTickets: async () => ({}),
      known: { Platform: "CRM", "Requesting department": "Admissions" },
    });
    expect(bodies[0]).toContain("ALREADY ANSWERED");
    expect(bodies[0]).toContain("Platform = CRM; Requesting department = Admissions");
  });

  it("forgets the answers once that ticket is created", async () => {
    const { knownAnswers } = await import("./chats");
    const card = { token: "t", kind: "add" as const, title: "New", workspace: "internal", workspaceName: "", logLabel: "", fields: [], state: "done" as const };
    expect(
      knownAnswers([
        { role: "assistant", content: "Which department?", facts: { Platform: "CRM" } },
        { role: "assistant", content: "Who?", facts: { "Requesting department": "Admissions" } },
      ]),
    ).toEqual({ Platform: "CRM", "Requesting department": "Admissions" });
    expect(
      knownAnswers([
        { role: "assistant", content: "Which department?", facts: { Platform: "CRM" } },
        { role: "assistant", content: "✅ created", cards: [card] },
        { role: "assistant", content: "Platform?", facts: { Platform: "HRMS" } },
      ]),
    ).toEqual({ Platform: "HRMS" });
  });
});

describe("TARA: raises a ticket like AILA, deciding the details herself", () => {
  const member: User = { id: "f", email: "faizan@x.edu", name: "Faizan Shaikh", role: "Member", workspace: "internal" };

  async function raise(values: Record<string, unknown>, said: string) {
    process.env.AI_API_KEY = "k";
    stubOpenAi([{ name: "create_ticket", args: { values } }]);
    const saved: { values: Record<string, unknown> }[] = [];
    const { runAgent } = await import("./agent");
    const out = await runAgent({
      me: member,
      current: "internal",
      history: [{ role: "user", content: said }],
      portalTickets: async () => ({}),
      save: async (a) => {
        saved.push(a as { values: Record<string, unknown> });
        return { ok: true, id: "w9", workspace: "internal", logKey: "workItems", logLabel: "Work Item Log" };
      },
    });
    return { out, saved };
  }

  it("raises it from one sentence: requester = the person (HRMS), platform from what they said", async () => {
    const { saved } = await raise(
      { workItem: "CRM: lead export fails", remarks: "Issue: export button errors", workType: "Bug fix" },
      "the lead export on the crm is failing, please fix",
    );
    expect(saved).toHaveLength(1);
    expect(saved[0].values).toMatchObject({
      platform: "CRM",
      requestedBy: "Faizan Shaikh",
      department: "Software Development",
      workItem: "CRM: lead export fails",
      workType: "Bug fix",
      status: "To do",
    });
  });

  it("asks only for the platform when nothing names it", async () => {
    const { out, saved } = await raise({ workItem: "Fix the report", workType: "Bug fix" }, "the report is wrong");
    expect(saved).toHaveLength(0);
    expect(out.proposals).toHaveLength(0);
  });

  it("keeps a requester the person named", async () => {
    const { saved } = await raise({ workItem: "x", platform: "CRM", requestedBy: "riya" }, "for riya");
    expect(saved[0].values).toMatchObject({ requestedBy: "Riya Shah", department: "Admissions" });
  });

  it("finds a platform named word for word, and not inside another word", async () => {
    const { platformsIn, selfInHr } = await import("./agent");
    const offered = ["CRM", "WATI", "Admissions portal", "Canva", "Other"];
    expect(platformsIn("WhatsApp template on wati is stuck", offered)).toEqual(["WATI"]);
    expect(platformsIn("issue in the admissions portal", offered)).toEqual(["Admissions portal"]);
    expect(platformsIn("the canvas looks off", offered)).toEqual([]);
    expect(platformsIn("other things", offered)).toEqual([]);
    expect(selfInHr(null, member)).toBeNull();
    const two = { departments: ["A", "B"], people: { A: [{ name: "X", designation: null, email: "x@y.z" }], B: [{ name: "Y", designation: null, email: "x@y.z" }] } };
    expect(selfInHr(two, { email: "x@y.z", name: "Z" })).toBeNull();
  });
});

describe("TARA's agent page modes (Agent Page Standard M1 / M2)", () => {
  const member: User = { id: "f", email: "faizan@x.edu", name: "Faizan Shaikh", role: "Member", workspace: "internal" };

  it("without Just do it a new ticket is a card to Confirm, and the prompt says so (the no-confirm bug)", async () => {
    process.env.AI_API_KEY = "k";
    const bodies: { messages: { role: string; content: string }[] }[] = [];
    let i = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        const message =
          i++ === 0
            ? { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "create_ticket", arguments: JSON.stringify({ values: { platform: "CRM", department: "Admissions", requestedBy: "Riya" } }) } }] }
            : { role: "assistant", content: "Check the card and press Confirm." };
        return new Response(JSON.stringify({ choices: [{ message }] }), { status: 200 });
      }),
    );
    const { runAgent } = await import("./agent");
    const out = await runAgent({ me: member, current: "internal", history: [{ role: "user", content: "x" }], portalTickets: async () => ({}) });
    expect(out.proposals).toHaveLength(1);
    expect(out.proposals[0].state).toBeUndefined(); // waiting for Confirm, not saved
    expect(out.proposals[0].token).toBeTruthy();
    expect(bodies[0].messages[0].content).toContain("NOT saved until the person presses Confirm");
    expect(bodies[0].messages[0].content).not.toContain("SAVED straight away");
  });

  it("Chat mode refuses every change tool and asks for Agent mode", async () => {
    process.env.AI_API_KEY = "k";
    stubOpenAi([{ name: "propose_update_entry", args: { workspace: "internal", log: "workItems", id: "w1", values: { status: "Done" } } }]);
    const saved: unknown[] = [];
    const { runAgent } = await import("./agent");
    const out = await runAgent({
      me: member,
      current: "internal",
      history: [{ role: "user", content: "mark it done" }],
      portalTickets: async () => ({}),
      chatOnly: true,
      save: async (a) => (saved.push(a), { ok: true, id: "w", workspace: "internal", logKey: "workItems", logLabel: "Work Item Log" }),
    });
    expect(out.proposals).toHaveLength(0);
    expect(out.switchToAgent).toBe(true);
    expect(saved).toHaveLength(0);
  });
});
