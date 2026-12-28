import { describe, expect, it } from "vitest";
import { internalConfig } from "@/lib/config/internal";
import { emptyState } from "@/lib/seed/seed";
import type { LogRecord, WorkspaceState } from "@/lib/types";
import { lateOwner } from "@/lib/sync/uptime";
import { periodFromState, scoreAllMembers } from "./engine";
import { COMPLIANCE_KPI, UPTIME_KPI, infraGap, ownerPatches, periodMonths, platformMonths, suggestOwners } from "./infra";

const WEB = "Web Developer";
const CLOUD = "Cloud Server Architect";
const IOS = "iOS Developer";
const dec = { start: "2026-12-01", end: "2026-12-31" };
const period = periodFromState(dec.start, dec.end);

function stateWith(records: Record<string, Partial<LogRecord>[]>, owners: Record<string, string> = {}): WorkspaceState {
  const s = emptyState(internalConfig);
  s.roster = [
    { id: "a", name: "Asha", title: "", roleGroup: CLOUD },
    { id: "b", name: "Bilal", title: "", roleGroup: CLOUD },
    { id: "c", name: "Chen", title: "", roleGroup: IOS },
    { id: "d", name: "Dev", title: "", roleGroup: WEB },
  ];
  s.config.platformOwners = owners;
  for (const [k, rows] of Object.entries(records)) s.records[k] = rows.map((r, i) => ({ id: `${k}${i}`, source: "manual", ...r }) as LogRecord);
  return s;
}
const cell = (s: WorkspaceState, p: { start: string; end: string }, kpi: string, name = "Asha") =>
  scoreAllMembers(internalConfig, s, periodFromState(p.start, p.end), new Date("2026-12-28T10:00:00"))
    .find((r) => r.member.name === name)!
    .cells.find((c) => c.kpiId === kpi)!;

describe("the monthly platform rows in a period", () => {
  const s = stateWith({ platformHealth: [{ month: "2026-12-01", platform: "CRM", owner: "Asha", uptime: 0.995, backupsVerified: "Yes", patchesOnTime: "Yes" }] });
  it("count when the month overlaps the period, not only when the 1st is in it", () => {
    for (const p of [dec, { start: "2026-12-10", end: "2026-12-20" }, { start: "2026-11-15", end: "2026-12-02" }]) {
      expect(cell(s, p, UPTIME_KPI).attainment).toBe(1);
      expect(cell(s, p, COMPLIANCE_KPI).attainment).toBe(1);
    }
    expect(cell(s, { start: "2026-11-01", end: "2026-11-30" }, UPTIME_KPI).attainment).toBeNull();
    expect(cell(s, { start: "2027-01-01", end: "2027-01-31" }, UPTIME_KPI).attainment).toBeNull();
  });
  it("periodMonths stops at the current month", () => {
    expect(periodMonths(periodFromState("2026-11-15", "2027-03-31"), new Date("2026-12-28T00:00:00"))).toEqual(["2026-11", "2026-12"]);
  });
});

describe("why an infrastructure cell is blank", () => {
  const gap = (rows: Partial<LogRecord>[], kpi: string, name = "Asha") => infraGap(stateWith({ platformHealth: rows }), period, kpi, name);
  it("names the missing step", () => {
    expect(gap([], UPTIME_KPI)).toMatch(/recorded yet/);
    expect(gap([{ month: "2026-10-01", platform: "CRM", owner: "Asha", uptime: 1 }], UPTIME_KPI)).toMatch(/in this period/);
    expect(gap([{ month: "2026-12-01", platform: "CRM", owner: null, uptime: 1 }], UPTIME_KPI)).toMatch(/owner of any platform/);
    const synced = [{ month: "2026-12-01", platform: "CRM", owner: "Asha", uptime: 1 }];
    expect(gap(synced, UPTIME_KPI)).toBeNull();
    expect(gap(synced, COMPLIANCE_KPI)).toBe("Backup and patch checks not filled in for CRM");
    expect(gap(synced, "in_releases")).toBeNull();
  });
});

describe("platform owners", () => {
  it("are suggested from releases and work, only for people the KPIs apply to", () => {
    const s = stateWith({
      releases: [
        { releaseDate: "2026-12-05", platform: "CRM", releasedBy: "Asha", developers: "Chen" },
        { releaseDate: "2026-12-06", platform: "CRM", releasedBy: "Chen", developers: "Chen" },
        { releaseDate: "2026-12-07", platform: "CRM", releasedBy: "Chen" },
        { releaseDate: "2026-01-07", platform: "Old", releasedBy: "Asha" },
      ],
      workItems: [{ completedDate: "2026-12-09", platform: "Canva", assignedTo: "Bilal" }],
    });
    s.config.weights[UPTIME_KPI].byRole[IOS] = 0;
    s.config.weights[COMPLIANCE_KPI].byRole[IOS] = 0;
    const r = suggestOwners(s, new Date("2026-12-31T00:00:00"));
    expect(r.suggestions.get("CRM")).toEqual({ platform: "CRM", owners: ["Asha"], evidence: "Asha (1 release) in the last 90 days" });
    expect(r.suggestions.has("Canva")).toBe(false); // too little to go on
    expect(r.platforms).toEqual(["CRM"]);
  });
  it("suggest several people who share a platform, never the shared account", () => {
    const rel = (releasedBy: string, n: number) => Array.from({ length: n }, () => ({ releaseDate: "2026-12-05", platform: "CRM", releasedBy }));
    const s = stateWith({ releases: [...rel("Asha", 4), ...rel("Bilal", 2), ...rel("Dev", 1), ...rel("ATLAS Tech", 100)] });
    s.roster.push({ id: "t", name: "ATLAS Tech", title: "", roleGroup: CLOUD });
    expect(suggestOwners(s, new Date("2026-12-31T00:00:00")).suggestions.get("CRM")!.owners).toEqual(["Asha", "Bilal"]);
  });
  it("credit every owner of a shared platform", () => {
    const s = stateWith({ platformHealth: [{ month: "2026-12-01", platform: "CRM", owner: "Asha; Bilal", uptime: 0.995, backupsVerified: "No" }] });
    for (const who of ["Asha", "Bilal"]) {
      expect(cell(s, dec, UPTIME_KPI, who).attainment).toBe(1);
      expect(cell(s, dec, COMPLIANCE_KPI, who).attainment).toBe(0);
    }
  });
  it("replacing the owner shown updates the month's row, typed or not", () => {
    const rows = [{ id: "1", platform: "CRM", month: "2026-12-01", owner: "Bilal" }] as unknown as LogRecord[];
    expect(ownerPatches(rows, "CRM", "Asha; Bilal", "2026-12", "Bilal")).toEqual([{ id: "1", patch: { owner: "Asha; Bilal", autoOwner: "Asha; Bilal" } }]);
  });
  it("setting one fills blank rows and the month's automatic owner, never one changed by hand", () => {
    const rows = [
      { id: "1", platform: "CRM", month: "2026-11-01", owner: null },
      { id: "2", platform: "CRM", month: "2026-12-01", owner: "Bilal", autoOwner: "Bilal" },
      { id: "3", platform: "CRM", month: "2026-11-01", owner: "Bilal", autoOwner: "Bilal" },
      { id: "4", platform: "CRM", month: "2026-12-01", owner: "Bilal", autoOwner: "" },
      { id: "5", platform: "HRMS", month: "2026-12-01", owner: null },
    ] as unknown as LogRecord[];
    expect(ownerPatches(rows, "CRM", "Asha", "2026-12").map((p) => p.id)).toEqual(["1", "2"]);
  });
  it("the sync credits an earlier month nobody owned", () => {
    const owners = { CRM: "Asha" };
    expect(lateOwner({ platform: "CRM", month: "2026-11-01", owner: null }, owners, "2026-12")).toBe("Asha");
    expect(lateOwner({ platform: "CRM", month: "2026-11-01", owner: "Bilal" }, owners, "2026-12")).toBeNull();
    expect(lateOwner({ platform: "CRM", month: "2026-12-01", owner: null }, owners, "2026-12")).toBeNull();
    expect(lateOwner({ platform: "HRMS", month: "2026-11-01", owner: null }, owners, "2026-12")).toBeNull();
  });
});

describe("platformMonths", () => {
  it("joins the synced uptime row and a typed check row of one platform", () => {
    const s = stateWith(
      {
        platformHealth: [
          { month: "2026-12-01", platform: "CRM", owner: "Asha", uptime: 0.99, source: "sync" },
          { month: "2026-12-01", platform: "crm", owner: "Asha", backupsVerified: "Yes", patchesOnTime: "No" },
        ],
      },
      { HRMS: "Bilal" },
    );
    const rows = platformMonths(s, "2026-12", ["CRM", "Career Service"]);
    expect(rows.map((r) => [r.platform, r.owner, r.uptime, r.checked, r.allOk])).toEqual([
      ["Career Service", "", null, false, null],
      ["CRM", "Asha", 0.99, true, 0],
      ["HRMS", "Bilal", null, false, null],
    ]);
  });
});
