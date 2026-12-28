import { describe, expect, it } from "vitest";
import type { LogRecord } from "@/lib/types";
import { platformMonths, uptimeAssumed } from "@/lib/kpi/infra";
import type { UptimeRow } from "./uptime";
import { ASSUMED_NOTE, fillUptime, foldPlatform, readingByName } from "./uptime-fill";

const M = "2026-12";
const site = (s: Partial<UptimeRow>): UptimeRow => ({ assetId: "a", month: M, name: "", url: "", platform: "", upMs: 98, downMs: 2, incidents: 1, lastState: "up", lastSeenAt: null, ...s });
const row = (r: Record<string, unknown>) => ({ id: "m1", source: "manual", month: `${M}-01`, ...r }) as LogRecord;

it("folds spellings, without merging different platforms", () => {
  expect(["admission_portal", "admissions", "Admissions portal"].map(foldPlatform)).toEqual(["admission", "admission", "admission"]);
  expect(foldPlatform("atlas-careers")).not.toBe(foldPlatform("Career Service"));
  expect(foldPlatform("ATLAS HR App")).not.toBe(foldPlatform("HRMS"));
  expect(foldPlatform("ATLAS portal")).toBe("");
});

describe("a site under another spelling", () => {
  it("matches the platform, site name or address", () => {
    expect(readingByName("admission_portal", M, [site({ platform: "Admissions portal" })])).toMatchObject({ uptime: 0.98, platform: "admission_portal" });
    expect(readingByName("applicationform", M, [site({ platform: "Form", url: "https://applicationform.x.in" })])?.uptime).toBe(0.98);
    expect(readingByName("applicationform", "2026-11", [site({ name: "applicationform" })])).toBeNull();
    expect(readingByName("atlas", M, [site({ url: "https://atlas.x.in" })])).toBeNull();
  });
});

describe("fillUptime", () => {
  it("takes an owned platform with no reading as up, once, and leaves unowned ones alone", () => {
    const { insert, update } = fillUptime([row({ platform: "Other" })], { alpha: "Asha; Bilal" }, [], M);
    expect(update).toEqual([]);
    expect(insert).toEqual([expect.objectContaining({ platform: "alpha", owner: "Asha; Bilal", uptime: 1, autoUptime: 1, remarks: ASSUMED_NOTE })]);
    expect(uptimeAssumed(insert[0])).toBe(true);
    expect(fillUptime(insert, { alpha: "Asha; Bilal" }, [], M)).toEqual({ insert: [], update: [] });
    expect(fillUptime(insert, { alpha: "Asha" }, [], M).update[0]).toMatchObject({ owner: "Asha", autoOwner: "Asha" });
  });
  it("uses the row the checks are on, and keeps an uptime typed by hand", () => {
    const checks = row({ platform: "alpha", owner: "Asha", backupsVerified: "Yes" });
    expect(fillUptime([checks], {}, [], M)).toEqual({ insert: [], update: [{ ...checks, uptime: 1, autoUptime: 1, remarks: ASSUMED_NOTE }] });
    expect(fillUptime([{ ...checks, uptime: 0.9 } as LogRecord], {}, [], M).update).toEqual([]);
  });
  it("a real reading replaces the assumption", () => {
    const [up] = fillUptime([], { admissions: "Asha" }, [], M).insert;
    const read = fillUptime([up], { admissions: "Asha" }, [site({ platform: "Admissions portal" })], M).update;
    expect(read).toHaveLength(1);
    expect(read[0]).toMatchObject({ id: up.id, uptime: 0.98, owner: "Asha", downtimeMinutes: 0 });
    expect(uptimeAssumed(read[0])).toBe(false);
    // assumed on a typed row while the sync's own row holds the reading
    const typed = row({ platform: "CRM", owner: "Asha", uptime: 1, autoUptime: 1, backupsVerified: "Yes" });
    const real = row({ id: "s", source: "sync", platform: "CRM", owner: "Asha", uptime: 0.97 });
    expect(platformMonths({ records: { platformHealth: [typed, real] }, config: {} as never }, M)[0]).toMatchObject({ uptime: 0.97, assumed: false });
    expect(fillUptime([typed, real], { CRM: "Asha" }, [site({ platform: "CRM" })], M).update).toEqual([{ ...typed, uptime: null, autoUptime: null, remarks: undefined }]);
  });
  it("platforms that shorten to the same id get their own rows", () => {
    const { insert } = fillUptime([], { "ATLAS Dashboard": "Asha", "atlas-dashboard": "Bilal" }, [], M);
    expect(new Set(insert.map((r) => r.id)).size).toBe(2);
  });
});
