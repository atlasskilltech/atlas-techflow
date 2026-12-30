import { afterEach, describe, expect, it, vi } from "vitest";
import { mergeRecord, platformForRepo, primaryCredit, creditsFor, recordFor, recordIdFor, SYNC_RELEASE_TYPE } from "./map";
import { githubSource, isPromoteWorkflow, prNumbersIn } from "./sources/github";
import { effectiveStoryPoints, storyPointDefaults, turnaroundDays } from "@/lib/kpi/derive";
import { addDaysIso, autoFillAll, autoReleaseDefects, autoWorkItem } from "@/lib/kpi/autofill";
import { internalConfig } from "@/lib/config/internal";
import { defaultConfigState } from "@/lib/seed/defaults";
import type { KpiContext, LogRecord } from "@/lib/types";
import type { SyncItem } from "./types";

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.SYNC_GITHUB_TOKEN;
  delete process.env.SYNC_GITHUB_REPOS;
  delete process.env.SYNC_RELEASE_WORKFLOW;
});

function ticket(over: Partial<SyncItem> = {}): SyncItem {
  return {
    source: "crm",
    kind: "ticket",
    externalId: "t1",
    ref: "CRM-0001",
    title: "Add a report",
    itemType: "new_feature",
    status: "resolved",
    createdAt: new Date("2026-11-02T04:30:00Z"),
    resolvedAt: new Date("2026-11-05T04:30:00Z"),
    updatedAt: new Date("2026-11-05T04:30:00Z"),
    people: [],
    ...over,
  };
}

function release(over: Partial<SyncItem> = {}): SyncItem {
  return {
    source: "github",
    kind: "release",
    externalId: "uat-crm@run99",
    ref: "uat-crm #42",
    title: "Promoted to production · 3 commits · PR #1550, #1551",
    itemType: "release",
    category: "uat-crm",
    status: "deployed",
    createdAt: new Date("2026-11-04T19:55:00Z"),
    resolvedAt: new Date("2026-11-04T20:00:00Z"),
    updatedAt: new Date("2026-11-04T20:00:00Z"),
    url: "https://github.com/x/uat-crm/actions/runs/99",
    people: [],
    ...over,
  };
}

const rec = (r: Record<string, unknown>): LogRecord => ({ id: "x", source: "manual", ...r }) as LogRecord;

describe("portal due date → committed date", () => {
  it("fills Committed date from the portal's due date (IST)", () => {
    const out = recordFor(ticket({ dueAt: new Date("2026-11-06T20:00:00Z") }), "Meraj Syed")!;
    expect(out.record.committedDate).toBe("2026-11-07");
  });
  it("without a due date, a stored committed date stays", () => {
    const fresh = recordFor(ticket(), "Meraj Syed")!.record;
    expect(mergeRecord({ committedDate: "2026-11-10" }, fresh).committedDate).toBe("2026-11-10");
  });
});

describe("releases = Promote to Production runs", () => {
  it("finds the promotion workflow (or the one SYNC_RELEASE_WORKFLOW names)", () => {
    expect(isPromoteWorkflow({ name: "Promote to Production", path: ".github/workflows/promote-to-prod.yaml" })).toBe(true);
    expect(isPromoteWorkflow({ name: "Deploy UAT", path: ".github/workflows/uat-crm.yaml" })).toBe(false);
    process.env.SYNC_RELEASE_WORKFLOW = "ship-it";
    expect(isPromoteWorkflow({ name: "Ship it", path: ".github/workflows/ship-it.yml" })).toBe(true);
  });
  it("reads PR numbers from commit messages", () => {
    expect(prNumbersIn(["Merge pull request #12 from x/y\n\nbody", "Fix (#14)", "plain"])).toEqual([12, 14]);
  });
  it("makes a Release Log row on the repo's platform, released by whoever ran it", () => {
    const out = recordFor(release(), "Prasun Pakhira", ["Meraj Syed", "Aamir Khan"])!;
    expect(out.logKey).toBe("releases");
    expect(out.record).toMatchObject({
      id: recordIdFor(release()),
      source: "sync",
      releaseDate: "2026-11-05", // 20:00 UTC is the next day in IST
      releasedAt: "2026-11-05T01:30",
      platform: "CRM",
      version: "uat-crm #42",
      releasedBy: "Prasun Pakhira",
      developers: "Meraj Syed; Aamir Khan",
      releaseType: SYNC_RELEASE_TYPE,
      outcome: "Successful",
    });
  });
  it("maps UAT repos to the platform their tickets use", () => {
    expect(platformForRepo("uat-carrerservice")).toBe("Career Service");
    expect(platformForRepo("uat-hr")).toBe("HRMS");
    expect(platformForRepo("some-repo")).toBe("some-repo");
  });
  it("credits whoever ran it before the developers", () => {
    const team = [
      { email: "p@x.edu", name: "Prasun Pakhira" },
      { email: "m@x.edu", name: "Meraj Syed" },
    ];
    const item = release({
      people: [
        { email: "m@x.edu", role: "author" },
        { email: "p@x.edu", role: "released" },
      ],
    });
    expect(primaryCredit(creditsFor(item, team))?.member.name).toBe("Prasun Pakhira");
  });
  it("PRs are no longer releases", () => {
    expect(recordFor(release({ kind: "pr", status: "merged" }), "X")).toBeNull();
  });
  it("re-syncing keeps a hand-set outcome and type", () => {
    const fresh = recordFor(release(), "P")!.record;
    expect(mergeRecord({ outcome: "Rolled back", releaseType: "Hotfix" }, fresh)).toMatchObject({
      outcome: "Rolled back",
      releaseType: "Hotfix",
    });
  });

  it("reads successful runs and the commits each shipped", async () => {
    process.env.SYNC_GITHUB_TOKEN = "t";
    process.env.SYNC_GITHUB_REPOS = "uat-crm";
    const calls: string[] = [];
    const respond = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push(`${init.method} ${url}`);
        if (url.includes("/actions/workflows?"))
          return respond({ workflows: [{ id: 7, name: "Promote to Production", path: ".github/workflows/promote-to-prod.yaml" }, { id: 8, name: "UAT", path: "uat.yml" }] });
        if (url.includes("/actions/workflows/7/runs"))
          return respond({
            workflow_runs: [
              { id: 2, run_number: 2, head_sha: "bbb", conclusion: "success", created_at: "2026-11-04T19:55:00Z", updated_at: "2026-11-04T20:00:00Z", html_url: "u2", triggering_actor: { login: "prasunpakhira19" } },
              { id: 1, run_number: 1, head_sha: "aaa", conclusion: "success", created_at: "2026-11-01T10:00:00Z", updated_at: "2026-11-01T10:05:00Z", html_url: "u1", triggering_actor: { login: "prasunpakhira19" } },
            ],
          });
        if (url.includes("/compare/aaa...bbb"))
          return respond({
            commits: [
              { sha: "c1", html_url: "", commit: { message: "Merge pull request #12 from x", author: { name: "Meraj", email: "m@x.edu", date: "2026-11-03T10:00:00Z" } }, author: { login: "MerajAhemad" } },
            ],
          });
        return respond([]);
      }),
    );
    const res = await githubSource().fetch(null, new Date("2026-07-01T00:00:00Z"));
    expect(calls.every((c) => c.startsWith("GET "))).toBe(true);
    const rel = res.items.filter((i) => i.kind === "release");
    expect(rel.map((r) => r.ref)).toEqual(["uat-crm #1", "uat-crm #2"]);
    expect(rel[1].title).toBe("Promoted to production · 1 commit · PR #12");
    expect(rel[1].people.map((p) => p.role)).toEqual(["released", "author"]);
    expect(rel[0].people).toHaveLength(1); // first run: no earlier run to compare with
  });

  it("a repo without Actions access still gives its commits", async () => {
    process.env.SYNC_GITHUB_TOKEN = "t";
    process.env.SYNC_GITHUB_REPOS = "uat-crm";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/actions/")) return new Response("{}", { status: 403 });
        if (url.includes("/commits"))
          return new Response(JSON.stringify([{ sha: "abc1234def", html_url: "u", commit: { message: "x", author: { date: "2026-08-01T10:00:00Z" } }, author: null }]));
        return new Response("[]");
      }),
    );
    const res = await githubSource().fetch(null, new Date("2026-07-01T00:00:00Z"));
    expect(res.items.map((i) => i.kind)).toEqual(["commit"]);
  });
});

describe("auto-filled work items", () => {
  const rules = { storyPoints: { Feature: 5, Support: 1 }, turnaroundDays: { Feature: 15, Support: 2 } };
  it("fills story points and committed date from the work type", () => {
    expect(autoWorkItem(rec({ workType: "Feature", dateCreated: "2026-11-02" }), rules)).toEqual({
      storyPoints: 5,
      autoStoryPoints: 5,
      committedDate: "2026-11-17",
      autoCommittedDate: "2026-11-17",
    });
  });
  it("takes the largest of several work types", () => {
    expect(autoWorkItem(rec({ workType: "Support; Feature" }), rules)?.storyPoints).toBe(5);
  });
  it("keeps values typed by hand and a portal due date", () => {
    expect(autoWorkItem(rec({ workType: "Feature", storyPoints: 8, committedDate: "2026-11-09", dateCreated: "2026-11-02" }), rules)).toBeNull();
    // changed by hand after it was filled
    expect(autoWorkItem(rec({ workType: "Feature", storyPoints: 8, autoStoryPoints: 5 }), rules)).toBeNull();
  });
  it("recalculates its own value when the rules or work type change", () => {
    const filled = rec({ workType: "Support", storyPoints: 5, autoStoryPoints: 5 });
    expect(autoWorkItem(filled, rules)).toEqual({ storyPoints: 1, autoStoryPoints: 1 });
    expect(autoWorkItem(rec({ workType: "Research", storyPoints: 5, autoStoryPoints: 5 }), rules)).toEqual({
      storyPoints: null,
      autoStoryPoints: null,
    });
  });
  it("does nothing once filled", () => {
    expect(autoWorkItem(rec({ workType: "Support", storyPoints: 1, autoStoryPoints: 1 }), rules)).toBeNull();
  });
  it("adds days across months", () => {
    expect(addDaysIso("2026-11-25", 10)).toBe("2026-12-05");
  });
});

describe("post-release defects", () => {
  const rel = rec({ platform: "CRM", releaseDate: "2026-11-05", releasedAt: "2026-11-05T10:00" });
  const bug = (reportedAt: string, severity = "P3 - Medium", platform = "CRM") => rec({ reportedAt, severity, platform });
  it("counts bugs on the platform in the 7 days after it went live; P1 = critical", () => {
    const bugs = [bug("2026-11-05T09:00"), bug("2026-11-06T09:00"), bug("2026-11-07T09:00", "P1 - Critical"), bug("2026-11-07T09:00", "P1 - Critical", "HRMS"), bug("2026-11-13T09:00")];
    expect(autoReleaseDefects(rel, bugs, new Date("2026-11-08T00:00"))).toEqual({
      postReleaseDefects: 2,
      autoPostReleaseDefects: 2,
      criticalDefect7d: "Yes",
      autoCriticalDefect7d: "Yes",
    });
  });
  it("says No only once the 7 days are over", () => {
    expect(autoReleaseDefects(rel, [], new Date("2026-11-08T00:00"))).toEqual({ postReleaseDefects: 0, autoPostReleaseDefects: 0 });
    expect(autoReleaseDefects(rel, [], new Date("2026-11-13T00:00"))?.criticalDefect7d).toBe("No");
  });
  it("leaves a hand-set answer alone", () => {
    const hand = rec({ ...rel, criticalDefect7d: "No", autoCriticalDefect7d: "Yes", postReleaseDefects: 2, autoPostReleaseDefects: 2 });
    expect(autoReleaseDefects(hand, [bug("2026-11-07T09:00", "P1 - Critical"), bug("2026-11-06T09:00")], new Date("2026-11-08T00:00"))).toBeNull();
  });
  it("autoFillAll lists every change", () => {
    const all = autoFillAll({ workItems: [rec({ id: "w", workType: "Support" })], releases: [rel], bugs: [] }, { storyPoints: { Support: 1 } }, new Date("2026-11-20T00:00"));
    expect(all.map((c) => c.logKey)).toEqual(["workItems", "releases"]);
  });
});

describe("default work type rules", () => {
  it("settings override the team type's built-in rules", () => {
    expect(storyPointDefaults(internalConfig, {})?.Feature).toBe(5);
    expect(storyPointDefaults(internalConfig, { storyPointDefaults: { Feature: 8 } })?.Feature).toBe(8);
    expect(turnaroundDays(internalConfig, {})?.Support).toBe(2);
    expect(defaultConfigState(internalConfig).turnaroundDays?.Feature).toBe(15);
  });
  it("a typed number always wins, even 0", () => {
    expect(effectiveStoryPoints(rec({ storyPoints: 0, workType: "Feature" }), { Feature: 5 })).toBe(0);
  });
  it("Story points delivered still counts the default before the auto-fill has run", () => {
    const kpi = internalConfig.kpis.find((k) => k.id === "in_story_points")!;
    const rows = [
      rec({ id: "1", assignedTo: "Meraj Syed", workType: "Feature", completedDate: "2026-11-05" }),
      rec({ id: "2", assignedTo: "Meraj Syed", workType: "Support", completedDate: "2026-11-06", storyPoints: 3 }),
    ];
    const ctx: KpiContext = {
      records: { workItems: rows },
      member: "Meraj Syed",
      start: new Date(2026, 10, 1),
      end: new Date(2026, 10, 30),
      today: new Date(2026, 11, 15),
      now: new Date(2026, 11, 15),
      slaHours: {},
      storyPointDefaults: internalConfig.defaultStoryPoints,
    };
    expect(kpi.actual(ctx)).toBe(8);
  });
  it("a work item shared by several people splits its points, so members add up to the whole team", () => {
    const kpi = internalConfig.kpis.find((k) => k.id === "in_story_points")!;
    const rows = [
      rec({ id: "1", assignedTo: "Meraj Syed; Faizan Shaikh", completedDate: "2026-11-05", storyPoints: 30 }),
      rec({ id: "2", assignedTo: "Meraj Syed", completedDate: "2026-11-06", storyPoints: 3 }),
    ];
    const ctx = (member: string | null): KpiContext => ({
      records: { workItems: rows },
      member,
      start: new Date(2026, 10, 1),
      end: new Date(2026, 10, 30),
      today: new Date(2026, 11, 15),
      now: new Date(2026, 11, 15),
      slaHours: {},
    });
    expect(kpi.actual(ctx("Meraj Syed"))).toBe(18);
    expect(kpi.actual(ctx("Faizan Shaikh"))).toBe(15);
    expect(kpi.actual(ctx(null))).toBe(33);
  });
});

describe("portal tickets get 5 story points", () => {
  const rules = { storyPoints: { Feature: 8, Support: 2 } };
  const portal = (r: Record<string, unknown>): LogRecord => ({ id: "p", source: "sync", ...r }) as LogRecord;

  it("a ticket synced from a portal gets 5, whatever its work type", () => {
    expect(autoWorkItem(portal({ workType: "Feature" }), rules)).toMatchObject({ storyPoints: 5, autoStoryPoints: 5 });
    expect(autoWorkItem(portal({ workType: "Support" }), rules)).toMatchObject({ storyPoints: 5 });
    expect(autoWorkItem(portal({}), rules)).toMatchObject({ storyPoints: 5 });
  });

  it("one already filled from its work type moves to 5", () => {
    expect(autoWorkItem(portal({ workType: "Feature", storyPoints: 8, autoStoryPoints: 8 }), rules)).toMatchObject({ storyPoints: 5 });
  });

  it("a value typed by hand is kept", () => {
    expect(autoWorkItem(portal({ workType: "Feature", storyPoints: 3, autoStoryPoints: 5 }), rules)?.storyPoints).toBeUndefined();
    expect(autoWorkItem(portal({ storyPoints: 13 }), rules)?.storyPoints).toBeUndefined();
  });

  it("a work item added in TechTrack keeps its work type's default", () => {
    expect(autoWorkItem(rec({ workType: "Feature" }), rules)?.storyPoints).toBe(8);
  });
});
