import { describe, expect, it } from "vitest";
import { isReleasePr, mergeRecord, recordFor, recordIdFor, revertedRecordId, SYNC_RELEASE_TYPE } from "./map";
import { revertedRef } from "./sources/github";
import { effectiveStoryPoints, storyPointDefaults } from "@/lib/kpi/derive";
import { internalConfig } from "@/lib/config/internal";
import { defaultConfigState } from "@/lib/seed/defaults";
import type { KpiContext, LogRecord } from "@/lib/types";
import type { SyncItem } from "./types";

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

function pr(over: Partial<SyncItem> = {}): SyncItem {
  return {
    source: "github",
    kind: "pr",
    externalId: "uat-crm#12",
    ref: "uat-crm#12",
    title: "Add lead export",
    itemType: "pull request",
    category: "uat-crm",
    status: "merged",
    createdAt: new Date("2026-11-03T04:30:00Z"),
    resolvedAt: new Date("2026-11-04T20:00:00Z"),
    updatedAt: new Date("2026-11-04T20:00:00Z"),
    url: "https://github.com/x/uat-crm/pull/12",
    toDefaultBranch: true,
    revertsRef: null,
    people: [],
    ...over,
  };
}

describe("step 1 — portal due date → committed date", () => {
  it("fills Committed date from the portal's due date (IST)", () => {
    const out = recordFor(ticket({ dueAt: new Date("2026-11-06T20:00:00Z") }), "Meraj Syed")!;
    expect(out.logKey).toBe("workItems");
    expect(out.record.committedDate).toBe("2026-11-07");
  });
  it("leaves it blank when the portal has no due date, keeping one typed by hand", () => {
    const fresh = recordFor(ticket(), "Meraj Syed")!.record;
    expect(fresh.committedDate).toBeUndefined();
    expect(mergeRecord({ committedDate: "2026-11-10" }, fresh).committedDate).toBe("2026-11-10");
  });
  it("the portal's due date wins over a stored one", () => {
    const fresh = recordFor(ticket({ dueAt: new Date("2026-11-06T04:30:00Z") }), "X")!.record;
    expect(mergeRecord({ committedDate: "2026-11-10" }, fresh).committedDate).toBe("2026-11-06");
  });
});

describe("step 2 — GitHub merges → Release Log", () => {
  it("a PR merged into the default branch is a release, credited to its author", () => {
    const out = recordFor(pr(), "Sumaira Saifee")!;
    expect(out.logKey).toBe("releases");
    expect(out.record).toMatchObject({
      id: recordIdFor(pr()),
      source: "sync",
      releaseDate: "2026-11-05", // 20:00 UTC is the next day in IST
      platform: "uat-crm",
      releasedBy: "Sumaira Saifee",
      developers: "Sumaira Saifee",
      releaseType: SYNC_RELEASE_TYPE,
      outcome: "Successful",
      syncPortal: "GitHub",
    });
  });
  it("open, closed-unmerged, side-branch PRs, reverts and commits are not releases", () => {
    expect(recordFor(pr({ status: "open" }), "X")).toBeNull();
    expect(recordFor(pr({ status: "closed" }), "X")).toBeNull();
    expect(recordFor(pr({ toDefaultBranch: false }), "X")).toBeNull();
    expect(isReleasePr(pr({ title: 'Revert "Add lead export"' }))).toBe(false);
    expect(isReleasePr(pr({ revertsRef: "uat-crm#11" }))).toBe(false);
    expect(recordFor(pr({ kind: "commit" }), "X")).toBeNull();
  });
  it("a merged revert points at the release it undoes", () => {
    expect(revertedRecordId(pr({ externalId: "uat-crm#13", revertsRef: "uat-crm#12" }))).toBe(recordIdFor(pr()));
    expect(revertedRecordId(pr({ revertsRef: "uat-crm#12", status: "open" }))).toBeNull();
    expect(revertedRecordId(pr())).toBeNull();
  });
  it("reads the PR a revert undoes from GitHub's body", () => {
    expect(revertedRef("Reverts atlasskilltech/uat-crm#12", "uat-crm")).toBe("uat-crm#12");
    expect(revertedRef("Reverts #7\n\nmore", "repo-a")).toBe("repo-a#7");
    expect(revertedRef("Fixes #7", "repo-a")).toBeNull();
    expect(revertedRef(null, "repo-a")).toBeNull();
  });
  it("re-syncing keeps a hand-set outcome, type and developers", () => {
    const fresh = recordFor(pr(), "Sumaira Saifee")!.record;
    const merged = mergeRecord(
      { outcome: "Rolled back", releaseType: "Hotfix", developers: "A; B", criticalDefect7d: "Yes", releasedBy: "Old" },
      fresh,
    );
    expect(merged).toMatchObject({
      outcome: "Rolled back",
      releaseType: "Hotfix",
      developers: "A; B",
      criticalDefect7d: "Yes",
      releasedBy: "Sumaira Saifee",
    });
    expect(mergeRecord({ outcome: "" }, fresh).outcome).toBe("Successful");
  });
  it("does not add other logs' sync fields to a release row", () => {
    const merged = mergeRecord({ outcome: "Successful" }, recordFor(pr(), "X")!.record);
    expect("reportedAt" in merged).toBe(false);
    expect("assignedTo" in merged).toBe(false);
  });
});

describe("step 3 — default story points by work type", () => {
  const defaults = { Feature: 5, Support: 1, "Bug fix": 2 };
  it("a typed number always wins, even 0", () => {
    expect(effectiveStoryPoints({ id: "a", source: "manual", storyPoints: 8, workType: "Feature" }, defaults)).toBe(8);
    expect(effectiveStoryPoints({ id: "a", source: "manual", storyPoints: 0, workType: "Feature" }, defaults)).toBe(0);
  });
  it("blank uses the work type's default, the largest of several", () => {
    expect(effectiveStoryPoints({ id: "a", source: "manual", workType: "Support" }, defaults)).toBe(1);
    expect(effectiveStoryPoints({ id: "a", source: "manual", storyPoints: "", workType: "Support; Feature" }, defaults)).toBe(5);
    expect(effectiveStoryPoints({ id: "a", source: "manual", workType: "Research" }, defaults)).toBeNull();
    expect(effectiveStoryPoints({ id: "a", source: "manual", workType: "Feature" }, undefined)).toBeNull();
  });
  it("settings override the team type's built-in defaults", () => {
    expect(storyPointDefaults(internalConfig, {})?.Feature).toBe(5);
    expect(storyPointDefaults(internalConfig, { storyPointDefaults: { Feature: 8 } })?.Feature).toBe(8);
    expect(defaultConfigState(internalConfig).storyPointDefaults?.Support).toBe(1);
  });
  it("Story points delivered counts defaults for blank items", () => {
    const kpi = internalConfig.kpis.find((k) => k.id === "in_story_points")!;
    const rows: LogRecord[] = [
      { id: "1", source: "manual", assignedTo: "Meraj Syed", workType: "Feature", completedDate: "2026-11-05" },
      { id: "2", source: "manual", assignedTo: "Meraj Syed", workType: "Support", completedDate: "2026-11-06", storyPoints: 3 },
      { id: "3", source: "manual", assignedTo: "Meraj Syed", workType: "Support", completedDate: "2026-12-06" }, // other period
      { id: "4", source: "manual", assignedTo: "Someone", workType: "Feature", completedDate: "2026-11-06" },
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
    expect(kpi.actual({ ...ctx, storyPointDefaults: undefined })).toBe(3);
  });
});
