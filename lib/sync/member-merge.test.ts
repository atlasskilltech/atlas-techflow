import { describe, expect, it } from "vitest";
import { byHandlePrefix, emailHandle, learnedLogins, matchPerson } from "./map";
import { mergeOutsideRows, type ActivityRow } from "./store";
import type { SyncItem, TeamPerson } from "./types";

const team: TeamPerson[] = [
  { email: "prasun.pakhira@atlasuniversity.edu.in", name: "Prasun Pakhira" },
  { email: "aamir.khan@isdi.in", name: "Aamir Khan" },
  { email: "sushant.amin@atlasuniversity.edu.in", name: "Sushant Amin" },
  { email: "meraj.syed@atlasuniversity.edu.in", name: "Meraj Syed" },
  { email: "mujtaba.khan@atlasuniversity.edu.in", name: "Mujtaba Khan" },
];

describe("one line per member", () => {
  it("a login that is a member's full name plus a suffix is that member", () => {
    expect(byHandlePrefix("prasunpakhira19", team)?.name).toBe("Prasun Pakhira");
    expect(byHandlePrefix("aamirkhan1600-atlas", team)?.name).toBe("Aamir Khan");
    expect(byHandlePrefix("SushantAmin17", team)?.name).toBe("Sushant Amin");
  });

  it("never guesses: different surnames, first names and short names stay apart", () => {
    expect(byHandlePrefix("MerajAhemad", team)).toBeNull();
    expect(byHandlePrefix("MujtabaMK", team)).toBeNull();
    expect(byHandlePrefix("MujtabaISDI", team)).toBeNull();
    expect(byHandlePrefix("prasun", team)).toBeNull();
    const twins = [...team, { email: "a2@x.in", name: "Aamir Khan" }];
    expect(byHandlePrefix("aamirkhan1600", twins)).toBeNull();
  });

  it("reads the login out of a GitHub noreply address", () => {
    expect(emailHandle("12345+prasunpakhira19@users.noreply.github.com")).toBe("prasunpakhira19");
    expect(matchPerson({ email: "12345+prasunpakhira19@users.noreply.github.com", role: "author" }, "github", team)?.name).toBe("Prasun Pakhira");
  });

  it("learns a login from a commit that carries a member's e-mail", () => {
    const items = [
      { source: "github", people: [{ login: "pp-dev", email: "Prasun.Pakhira@atlasuniversity.edu.in", role: "author" }] },
      { source: "github", people: [{ login: "stranger", email: "x@gmail.com", role: "author" }] },
    ] as unknown as SyncItem[];
    expect([...learnedLogins(items, team)]).toEqual([["pp-dev", "prasun.pakhira@atlasuniversity.edu.in"]]);
  });

  it("merges stored GitHub-handle rows into the member, joining the same item", () => {
    const base = { source: "github", kind: "pr", ref: "", title: "", itemType: null, category: null, priority: null, status: "merged", requester: null, url: null, eventAt: null, actedAt: null, resolvedAt: null };
    const rows: ActivityRow[] = [
      { ...base, id: "1", itemKey: "a", memberEmail: "prasun.pakhira@atlasuniversity.edu.in", memberName: "Prasun Pakhira", roles: ["author"] },
      { ...base, id: "2", itemKey: "a", memberEmail: "github:prasunpakhira19", memberName: "prasunpakhira19", roles: ["assignee"] },
      { ...base, id: "3", itemKey: "b", memberEmail: "github:prasunpakhira19", memberName: "prasunpakhira19", roles: ["author"] },
      { ...base, id: "4", itemKey: "c", memberEmail: "github:merajahemad", memberName: "MerajAhemad", roles: ["author"] },
    ];
    const out = mergeOutsideRows(rows, team, new Map());
    expect(out.map((r) => [r.itemKey, r.memberName])).toEqual([
      ["a", "Prasun Pakhira"],
      ["b", "Prasun Pakhira"],
      ["c", "MerajAhemad"],
    ]);
    expect(out[0].roles.sort()).toEqual(["assignee", "author"]);
    // an alias links the rest
    const linked = mergeOutsideRows(rows.slice(3), team, new Map([["*|merajahemad", "meraj.syed@atlasuniversity.edu.in"]]));
    expect(linked[0].memberName).toBe("Meraj Syed");
  });
});

describe("confirmed links", () => {
  it("MerajAhemad is Meraj Syed; MujtabaMK and MujtabaISDI are Mujtaba Khan; a saved alias wins", async () => {
    const { withKnownAliases } = await import("./map");
    const base = { source: "github", kind: "commit", ref: "", title: "", itemType: null, category: null, priority: null, status: "done", requester: null, url: null, eventAt: null, actedAt: null, resolvedAt: null };
    const rows: ActivityRow[] = [
      { ...base, id: "1", itemKey: "x", memberEmail: "github:merajahemad", memberName: "MerajAhemad", roles: ["author"] },
      { ...base, id: "2", itemKey: "y", memberEmail: "github:mujtabamk", memberName: "MujtabaMK", roles: ["author"] },
      { ...base, id: "3", itemKey: "z", memberEmail: "github:mujtabaisdi", memberName: "MujtabaISDI", roles: ["author"] },
    ];
    const out = mergeOutsideRows(rows, team, withKnownAliases(new Map(), team));
    expect(out.map((r) => r.memberName)).toEqual(["Meraj Syed", "Mujtaba Khan", "Mujtaba Khan"]);
    const saved = withKnownAliases(new Map([["github|merajahemad", "other@x.in"]]), team);
    expect(saved.get("*|merajahemad")).toBeUndefined();
  });
});

describe("Reported by department/portal", () => {
  it("is the requester's department, else the portal; old synced rows show their portal; a typed value stays", async () => {
    const { reportedByFor, withReportedBy, mergeRecord } = await import("./map");
    expect(reportedByFor({ requesterDept: "Admissions", source: "dashboard" })).toBe("Admissions");
    expect(reportedByFor({ requesterDept: null, source: "career" })).toBe("Career Service");
    expect((withReportedBy("bugs", { source: "sync", syncPortal: "ATLAS Dashboard" }) as Record<string, unknown>).reportedBy).toBe("ATLAS Dashboard");
    expect(withReportedBy("bugs", { source: "sync", syncPortal: "CRM", reportedBy: "Finance" }).reportedBy).toBe("Finance");
    expect((withReportedBy("bugs", { source: "manual", platform: "CRM" }) as Record<string, unknown>).reportedBy).toBeUndefined();
    expect((withReportedBy("workItems", { source: "sync", syncPortal: "CRM" }) as Record<string, unknown>).reportedBy).toBeUndefined();
    const fresh = { id: "r", source: "sync", reportedBy: "CRM" } as never;
    expect(mergeRecord({ reportedBy: "Finance" }, fresh).reportedBy).toBe("Finance");
    expect(mergeRecord({ reportedBy: "" }, fresh).reportedBy).toBe("CRM");
  });
});
