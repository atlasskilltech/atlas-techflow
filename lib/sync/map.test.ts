import { describe, expect, it } from "vitest";
import {
  aliasKey,
  creditsFor,
  foldName,
  istDateTime,
  logKeyFor,
  matchPerson,
  mergeRecord,
  portalWorkType,
  primaryCredit,
  recordFor,
  recordIdFor,
  severityFor,
  workStatusFor,
} from "./map";
import type { SyncItem, TeamPerson } from "./types";

const team: TeamPerson[] = [
  { email: "sumaira.saifee@x.edu", name: "Sumaira Saifee" },
  { email: "meraj.syed@x.edu", name: "Meraj Syed" },
  { email: "rizwan.hashmi@x.edu", name: "Rizwan Hashmi" },
];

function ticket(over: Partial<SyncItem> = {}): SyncItem {
  return {
    source: "crm",
    kind: "ticket",
    externalId: "abc",
    ref: "CRM-0001",
    title: "Lead import fails",
    itemType: "bug_fix",
    category: "Bug / Error",
    priority: "high",
    status: "resolved",
    createdAt: new Date("2026-07-10T04:30:00Z"),
    resolvedAt: new Date("2026-07-10T10:00:00Z"),
    updatedAt: new Date("2026-07-10T10:00:00Z"),
    reopenCount: 0,
    people: [],
    ...over,
  };
}

describe("matchPerson", () => {
  it("matches by email, case-insensitively", () => {
    expect(matchPerson({ email: "MERAJ.SYED@x.edu", role: "assignee" }, "crm", team)?.name).toBe("Meraj Syed");
  });
  it("matches a joined GitHub login to a spaced name", () => {
    expect(matchPerson({ login: "SumairaSaifee", role: "author" }, "github", team)?.name).toBe("Sumaira Saifee");
  });
  it("matches by an alias, source-specific or any portal", () => {
    const aliases = new Map([[aliasKey("github", "MerajAhemad"), "meraj.syed@x.edu"]]);
    expect(matchPerson({ login: "MerajAhemad", role: "author" }, "github", team, aliases)?.name).toBe("Meraj Syed");
    expect(matchPerson({ login: "MerajAhemad", role: "author" }, "crm", team, aliases)).toBeNull();
  });
  it("never credits someone not on the team, nor a blank name", () => {
    expect(matchPerson({ name: "ATLAS SkillTech University", email: "tech@x.edu", role: "author" }, "github", team)).toBeNull();
    expect(matchPerson({ name: "", role: "replied" }, "dashboard", team)).toBeNull();
  });
  it("folds names", () => {
    expect(foldName(" Rizwan  Hashmi ")).toBe("rizwanhashmi");
  });
});

describe("credits", () => {
  const item = ticket({
    people: [
      { email: "rizwan.hashmi@x.edu", role: "assignee", at: new Date("2026-07-10T05:00:00Z") },
      { name: "Meraj Syed", role: "replied", at: new Date("2026-07-10T06:00:00Z") },
      { email: "meraj.syed@x.edu", role: "resolved", at: new Date("2026-07-10T10:00:00Z") },
      { email: "someone.else@x.edu", role: "replied" },
    ],
  });
  it("credits every team member once, with all their roles", () => {
    const c = creditsFor(item, team);
    expect(c).toHaveLength(2);
    const meraj = c.find((x) => x.member.name === "Meraj Syed")!;
    expect([...meraj.roles].sort()).toEqual(["replied", "resolved"]);
  });
  it("puts the KPI record on whoever resolved it", () => {
    expect(primaryCredit(creditsFor(item, team))?.member.name).toBe("Meraj Syed");
  });
  it("falls back to the assignee when nobody on the team resolved it", () => {
    const open = ticket({ status: "open", people: [{ email: "rizwan.hashmi@x.edu", role: "assignee" }] });
    expect(primaryCredit(creditsFor(open, team))?.member.name).toBe("Rizwan Hashmi");
  });
});

describe("records", () => {
  it("sends only tickets that say \"bug\" to the Bug log; everything else is a Work Item", () => {
    expect(logKeyFor(ticket())).toBe("bugs");
    expect(logKeyFor(ticket({ itemType: null, category: "IT Services › Bug Fixing" }))).toBe("bugs");
    expect(logKeyFor(ticket({ itemType: "BUG_FIX", category: "Leads" }))).toBe("bugs");
    expect(logKeyFor(ticket({ itemType: "New Feature Development", category: null }))).toBe("workItems");
    expect(logKeyFor(ticket({ itemType: "ENHANCEMENT", category: "Lead Management" }))).toBe("workItems");
    expect(logKeyFor(ticket({ itemType: null, category: "IT Services › Tech Request" }))).toBe("workItems");
    expect(logKeyFor(ticket({ itemType: null, category: "IT Services › Module Development" }))).toBe("workItems");
    expect(logKeyFor(ticket({ itemType: null, category: "IT Services › UI/UX Changes" }))).toBe("workItems");
    expect(logKeyFor(ticket({ itemType: null, category: "IT Services › Tech Support" }))).toBe("workItems");
    expect(logKeyFor(ticket({ itemType: null, category: "Login / Access" }))).toBe("workItems");
    expect(logKeyFor(ticket({ itemType: null, category: null }))).toBe("workItems");
    expect(logKeyFor(ticket({ kind: "commit" }))).toBeNull();
  });
  it("gives a synced work item the portal's own work type", () => {
    expect(portalWorkType({ itemType: null, category: "IT Services › Tech Request" })).toBe("Tech Request");
    expect(portalWorkType({ itemType: null, category: "IT Services" })).toBe("IT Services");
    expect(portalWorkType({ itemType: "ENHANCEMENT", category: "Lead Management" })).toBe("Enhancement");
    expect(portalWorkType({ itemType: "data_request", category: null })).toBe("Data Request");
    expect(portalWorkType({ itemType: "Configuration", category: "Login / Access › Account deactivated" })).toBe("Configuration");
    expect(portalWorkType({ itemType: "Tech; Request", category: null })).toBe("Tech, Request");
    expect(portalWorkType({ itemType: null, category: null })).toBe("Support");
    const rec = recordFor(ticket({ itemType: null, category: "IT Services › Tech Request" }), "X")!;
    expect(rec.logKey).toBe("workItems");
    expect(rec.record.workType).toBe("Tech Request");
  });
  it("maps priority to severity", () => {
    expect(severityFor("urgent")).toBe("P1 - Critical");
    expect(severityFor("HIGH")).toBe("P2 - High");
    expect(severityFor("NORMAL")).toBe("P3 - Medium");
    expect(severityFor(null)).toBe("P3 - Medium");
    expect(severityFor("low")).toBe("P4 - Low");
  });
  it("writes IST date-times", () => {
    expect(istDateTime(new Date("2026-07-10T04:30:00Z"))).toBe("2026-07-10T10:00");
  });
  it("builds a bug record with a stable id", () => {
    const out = recordFor(ticket(), "Meraj Syed")!;
    expect(out.logKey).toBe("bugs");
    expect(out.record.id).toBe(recordIdFor(ticket()));
    expect(out.record).toMatchObject({
      source: "sync",
      assignedTo: "Meraj Syed",
      platform: "CRM",
      severity: "P2 - High",
      reportedAt: "2026-07-10T10:00",
      resolvedAt: "2026-07-10T15:30",
      reopened: "No",
    });
  });
  it("leaves an open ticket unresolved", () => {
    expect(recordFor(ticket({ status: "in_progress" }), "X")!.record.resolvedAt).toBeNull();
  });
  it("keeps hand-entered fields when re-syncing", () => {
    const fresh = recordFor(ticket({ itemType: "new_feature" }), "Meraj Syed")!.record;
    const merged = mergeRecord({ storyPoints: 5, stakeholderRating: 4, assignedTo: "Old" }, fresh);
    expect(merged.storyPoints).toBe(5);
    expect(merged.stakeholderRating).toBe(4);
    expect(merged.assignedTo).toBe("Meraj Syed");
  });
});

describe("normStatus", () => {
  it("folds the spellings portals use", async () => {
    const { normStatus, isDone } = await import("./map");
    expect(normStatus("In Progress")).toBe("in_progress");
    expect(normStatus("in-progress")).toBe("in_progress");
    expect(normStatus("Completed")).toBe("resolved");
    expect(normStatus("Re-opened")).toBe("reopened");
    expect(normStatus("Cancelled")).toBe("invalid");
    expect(normStatus("On Hold")).toBe("on_hold");
    expect(normStatus("")).toBe("open");
    expect(isDone(normStatus("Done"))).toBe(true);
    expect(isDone(normStatus("On Hold"))).toBe(false);
  });
});

describe("work item status from the portal", () => {
  it("maps every portal status onto the Work Item Log's own list", () => {
    expect(workStatusFor("open")).toBe("To do");
    expect(workStatusFor("New")).toBe("To do");
    expect(workStatusFor("reopened")).toBe("To do");
    expect(workStatusFor("In Progress")).toBe("In progress");
    expect(workStatusFor("in_review")).toBe("In progress");
    expect(workStatusFor("on_hold")).toBe("On hold");
    expect(workStatusFor("resolved")).toBe("Done");
    expect(workStatusFor("closed")).toBe("Done");
    expect(workStatusFor("cancelled")).toBe("Done");
    expect(workStatusFor("something_else")).toBe("To do");
  });

  it("a synced work item carries it, and the portal's status wins over a stored one", () => {
    const fresh = recordFor(ticket({ status: "in_progress", itemType: "new_feature", category: "Leads" }), "X")!.record;
    expect(fresh.status).toBe("In progress");
    const merged = mergeRecord({ ...fresh, status: "To do" }, recordFor(ticket({ status: "resolved", itemType: "new_feature", category: "Leads" }), "X")!.record);
    expect(merged.status).toBe("Done");
  });
});
