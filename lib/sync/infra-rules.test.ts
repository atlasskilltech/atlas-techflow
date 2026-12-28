import { describe, expect, it } from "vitest";
import type { LogRecord } from "@/lib/types";
import { applyFindings, checksDue, findingsFor, isAuto, parseAwsKey, parseAwsSettings, platformsOf, type AwsResource } from "./infra-rules";

const now = new Date("2026-12-28T06:00:00Z");
const ago = (d: number) => new Date(now.getTime() - d * 86_400_000);
const T = ["CRM", "HRMS", "Academics / LMS platform"];
const res = (r: Partial<AwsResource>): AwsResource => ({ kind: "server", id: "i", name: "srv", tag: "CRM", backupAt: ago(1), missingPatches: undefined, ...r });
const find = (ev: Partial<Parameters<typeof findingsFor>[2]>, p = "CRM") => findingsFor(p, T, { resources: [], costs: [], repos: [], ...ev }, now);

describe("the AWS connection", () => {
  it("parses regions, rate and key", () => {
    expect(parseAwsSettings("ap-south-1, us-east-1;usd=88.5")).toEqual({ regions: ["ap-south-1", "us-east-1"], usd: 88.5 });
    expect(parseAwsSettings("ap-south-1;usd=")).toEqual({ regions: ["ap-south-1"], usd: null });
    for (const bad of ["", "mumbai", "ap-south-1;usd=x", "https://x"]) expect(parseAwsSettings(bad)).toBeNull();
    expect(parseAwsKey(`AKIAABCDEFGHIJKLMNOP:${"s/+".repeat(14)}`)?.accessKeyId).toBe("AKIAABCDEFGHIJKLMNOP");
    expect(parseAwsKey(`:${"s".repeat(40)}`)).toBeNull();
  });
});

describe("which platform", () => {
  it("tag first, then a clear production name", () => {
    expect(platformsOf("crm + HRMS", "x", T)).toEqual(["CRM", "HRMS"]);
    expect(platformsOf("Academics / LMS platform", null, T)).toEqual(["Academics / LMS platform"]);
    expect(platformsOf("shared", null, T)).toEqual(T);
    expect(platformsOf(null, "crm-prod-db", T)).toEqual(["CRM"]);
    expect(platformsOf(null, "uat-crm", T)).toEqual([]);
    expect(platformsOf("Other", "crm-prod", T)).toEqual([]);
  });
});

describe("findings", () => {
  it("backups: recent, old, missing, unreadable", () => {
    expect(find({ resources: [res({})] }).backups?.value).toBe("Yes");
    expect(find({ resources: [res({}), res({ name: "db", backupAt: ago(12) })] }).backups).toMatchObject({ value: "No", note: expect.stringContaining("db last backed up 12 days ago") });
    expect(find({ resources: [res({ backupAt: null })] }).backups?.value).toBe("No");
    expect(find({ resources: [res({}), res({ backupAt: undefined })] }).backups).toBeUndefined();
    expect(find({}).backups).toBeUndefined();
  });
  it("patches: overdue alerts and missing server patches", () => {
    const repo = (c: number | null, h: number | null) => ({ repo: "uat-crm", platform: "CRM", oldestCritical: c === null ? null : ago(c), oldestHigh: h === null ? null : ago(h) });
    expect(find({ repos: [repo(6, 29)] }).patches?.value).toBe("Yes");
    expect(find({ repos: [repo(8, null)] }).patches?.value).toBe("No");
    expect(find({ repos: [repo(null, 31)] }).patches?.value).toBe("No");
    expect(find({ repos: [repo(null, null)], resources: [res({ missingPatches: 2 })] }).patches).toEqual({ value: "No", note: "srv is missing 2 security patches" });
    expect(find({ repos: [repo(null, null)] }).patches?.note).toContain("server patches not reported");
    expect(find({ resources: [res({})] }).patches).toBeUndefined();
  });
  it("cost: a shared tag is split, untagged is not counted", () => {
    const costs = [{ tag: "CRM", rupees: 1000 }, { tag: "CRM + Unowned", rupees: 500 }, { tag: "Shared", rupees: 300 }, { tag: "", rupees: 9999 }];
    expect(find({ costs }).cost?.value).toBe(1350);
    expect(find({ costs: [{ tag: "", rupees: 5 }] }).cost).toBeUndefined();
  });
});

describe("filling the row", () => {
  const ctx = { platform: "CRM", month: "2026-12", owner: "A; B", lastBudget: 5000 };
  const f = { backups: { value: "Yes" as const, note: "n" }, cost: { value: 100, note: "c" } };
  it("makes one, then follows changes, and keeps what a person set", () => {
    const made = applyFindings(null, f, ctx)!;
    expect(made).toMatchObject({ id: "sync:webinsight:crm:2026-12", source: "sync", owner: "A; B", backupsVerified: "Yes", cloudCost: 100, budget: 5000 });
    expect(isAuto(made, "backupsVerified")).toBe(true);
    expect(applyFindings(made, f, ctx)).toBeNull();
    const later = applyFindings(made, { backups: { value: "No", note: "old" } }, ctx)!;
    expect(later).toMatchObject({ backupsVerified: "No", backupsNote: "old" });
    const typed = { ...later, backupsVerified: "Yes", budget: 9 } as LogRecord;
    expect(isAuto(typed, "backupsVerified")).toBe(false);
    expect(applyFindings(typed, { backups: { value: "No", note: "old" } }, ctx)).toBeNull();
    expect(applyFindings(null, {}, ctx)).toBeNull();
    expect(applyFindings({ ...made, owner: null, autoOwner: null } as LogRecord, f, ctx)).toMatchObject({ owner: "A; B", autoOwner: "A; B" });
    expect(applyFindings({ ...made, owner: "C" } as LogRecord, { cost: { value: 7, note: "c" } }, ctx)!.owner).toBe("C");
  });
  it("runs daily, sooner after a problem or a new owner", () => {
    const last = (h: number, ok = true) => ({ at: new Date(now.getTime() - h * 3_600_000).toISOString(), ok, owners: "x" });
    expect([checksDue(null, "x", now), checksDue(last(2), "x", now), checksDue(last(25), "x", now), checksDue(last(2, false), "x", now), checksDue(last(0.5), "y", now)]).toEqual([true, false, true, true, true]);
  });
});
