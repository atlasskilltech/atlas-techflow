import { afterEach, describe, expect, it } from "vitest";
import { healthRecordId, healthRecords, isProductionSite, MAX_GAP_MS, mergeHealth, monthOf, observe, platformForSite, previousMonth, type UptimeRow } from "./uptime";
import { isDirectDeployRepo, releaseWorkflows } from "./sources/github";
import { platformAllOk } from "@/lib/kpi/derive";
import type { LogRecord } from "@/lib/types";

afterEach(() => {
  delete process.env.SYNC_DIRECT_DEPLOY_REPOS;
});

const site = { id: "a1", name: "CRM", url: "https://crm.atlasuniversity.edu.in", monitorEnabled: 1, monitorState: "up" };
const t0 = new Date("2026-12-10T06:00:00Z");
const later = (ms: number) => new Date(t0.getTime() + ms);

describe("which Web Insights sites count", () => {
  it("only monitored production sites", () => {
    expect(isProductionSite(site)).toBe(true);
    expect(isProductionSite({ ...site, monitorEnabled: 0 })).toBe(false);
    expect(isProductionSite({ ...site, environment: "UAT" })).toBe(false);
    expect(isProductionSite({ ...site, url: "https://uat-crm.atlasuniversity.edu.in" })).toBe(false);
    expect(isProductionSite({ ...site, url: "https://crm.uat.atlasuniversity.edu.in" })).toBe(false);
    expect(isProductionSite({ ...site, environment: "Production", url: "https://uat.x.in" })).toBe(true);
  });
  it("maps a site to the platform tickets use", () => {
    expect(platformForSite({ name: "Career portal", url: "https://careers.x.in" })).toBe("Career Service");
    expect(platformForSite({ name: "HR", url: "https://hr.x.in" })).toBe("HRMS");
    expect(platformForSite({ name: "Main site", url: "https://www.atlasuniversity.edu.in" })).toBe("University website");
    expect(platformForSite({ name: "Alumni", url: "https://alumni.x.in" })).toBe("Alumni");
  });
});

describe("building uptime from looks at the current state", () => {
  it("adds the time since the last look to the state seen then", () => {
    let row = observe(site, null, t0);
    expect(row).toMatchObject({ upMs: 0, downMs: 0, incidents: 0, platform: "CRM", month: "2026-12" });
    row = observe({ ...site, monitorState: "down" }, row, later(120_000)); // up for 2 min, now down
    expect(row).toMatchObject({ upMs: 120_000, downMs: 0, incidents: 1 });
    row = observe({ ...site, monitorState: "down" }, row, later(240_000)); // still down: no new incident
    row = observe({ ...site, monitorState: "degraded" }, row, later(360_000));
    expect(row).toMatchObject({ upMs: 120_000, downMs: 240_000, incidents: 1, lastState: "degraded" });
    row = observe(site, row, later(480_000)); // degraded counts as up
    expect(row.upMs).toBe(240_000);
  });
  it("does not count a gap when TechTrack itself was not looking", () => {
    const row = observe(site, observe(site, null, t0), later(MAX_GAP_MS + 1));
    expect(row.upMs).toBe(0);
  });
  it("starts a new row in a new month (IST)", () => {
    const dec = observe(site, null, new Date("2026-12-31T18:28:00Z")); // 23:58 IST
    const jan = observe(site, dec, new Date("2026-12-31T18:32:00Z")); // 00:02 IST
    expect(jan.month).toBe("2027-01");
    expect(jan.upMs).toBe(240_000);
    expect(monthOf(new Date("2026-12-31T18:32:00Z"))).toBe("2027-01");
    expect(previousMonth("2027-01")).toBe("2026-12");
  });
});

describe("Platform Health Log rows", () => {
  const row = (over: Partial<UptimeRow>): UptimeRow => ({
    assetId: "a",
    month: "2026-12",
    name: "CRM",
    url: "",
    platform: "CRM",
    upMs: 0,
    downMs: 0,
    incidents: 0,
    lastState: "up",
    lastSeenAt: null,
    ...over,
  });
  it("one row per platform per month, all its sites together", () => {
    const out = healthRecords([
      row({ assetId: "a", upMs: 3_000_000, downMs: 0 }),
      row({ assetId: "b", name: "CRM API", upMs: 2_700_000, downMs: 300_000, incidents: 2 }),
      row({ assetId: "c", platform: "HRMS", name: "HR", upMs: 0, downMs: 0 }), // no data yet
    ]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      id: healthRecordId("CRM", "2026-12"),
      month: "2026-12-01",
      platform: "CRM",
      uptime: 0.95,
      unplannedIncidents: 2,
      downtimeMinutes: 5,
    });
  });
  it("keeps hand-typed checks and owner, fills the owner from settings", () => {
    const fresh = healthRecords([row({ upMs: 1000 })])[0];
    const kept = mergeHealth({ backupsVerified: "Yes", owner: "Imran Kapadia" }, fresh, "Aamir Khan");
    expect(kept).toMatchObject({ backupsVerified: "Yes", owner: "Imran Kapadia", uptime: 1 });
    const filled = mergeHealth(null, fresh, "Aamir Khan");
    expect(filled.owner).toBe("Aamir Khan");
    // owner changed in settings: a row still holding the old setting follows it
    expect(mergeHealth(filled, fresh, "Meraj Syed").owner).toBe("Meraj Syed");
  });
  it("an uptime-only row is not a compliance fail", () => {
    const rec = { id: "x", source: "sync", month: "2026-12-01", uptime: 0.99 } as LogRecord;
    expect(platformAllOk(rec)).toBeNull();
    expect(platformAllOk({ ...rec, backupsVerified: "Yes", patchesOnTime: "No" })).toBe(0);
  });
});

describe("releases in repos live from staging", () => {
  const flows = [
    { id: 1, name: "CI and Deploy to Staging (UAT HR)", path: ".github/workflows/ci.yml" },
    { id: 2, name: "Lint", path: ".github/workflows/lint.yml" },
  ];
  it("use the deploy workflow when there is no Promote to Production", () => {
    expect(releaseWorkflows("uat-hr", flows)).toEqual([{ wf: flows[0], mode: "deploy" }]);
    // any other repo: its push deploys are not releases
    expect(releaseWorkflows("atlas-techflow", flows)).toEqual([]);
    expect(releaseWorkflows("procurement", flows)).toEqual([]);
    const promote = { id: 3, name: "Promote to Production", path: ".github/workflows/promote-to-prod.yml" };
    expect(releaseWorkflows("uat-hr", [...flows, promote])).toEqual([{ wf: promote, mode: "promote" }]);
  });
  it("SYNC_DIRECT_DEPLOY_REPOS adds more", () => {
    expect(isDirectDeployRepo("uat-international")).toBe(true);
    process.env.SYNC_DIRECT_DEPLOY_REPOS = "procurement";
    expect(isDirectDeployRepo("Procurement")).toBe(true);
  });
});

describe("the shared GitHub account is not a person", () => {
  it("isSharedLogin matches the org login only", async () => {
    const { isSharedLogin } = await import("./sources/github");
    expect(isSharedLogin("atlasskilltech")).toBe(true);
    expect(isSharedLogin("AtlasSkillTech")).toBe(true);
    expect(isSharedLogin("prasunpakhira19")).toBe(false);
    expect(isSharedLogin(null)).toBe(false);
  });
  it("a release with no released person is credited to the latest commit author", async () => {
    const { primaryCredit } = await import("./map");
    const faizan = { member: { email: "f@x", name: "Faizan Shaikh" }, roles: new Set(["author" as const]), lastAt: new Date("2026-12-22T10:00:00Z") };
    expect(primaryCredit([faizan] as never)?.member.name).toBe("Faizan Shaikh");
  });
});
