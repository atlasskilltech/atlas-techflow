import { beforeEach, describe, expect, it, vi } from "vitest";
import { observeExtras, upPct } from "@/lib/intos/brain";
import { SEEDS, DAILY_KEY, WATCHER_KEY, watcherDecision } from "./missions-core";

describe("TARA brain: scorecards, KPIs, reviews, uptime / SLA and sync", () => {
  it("names what needs attention with the numbers it read", () => {
    const obs = observeExtras({
      kpis: [{ workspace: "IT", kpi: { score: 0.55, rating: "Critical focus", belowTarget: ["Tickets resolved", "SLA met"], watch: [] } }],
      reviews: [{ workspace: "IT", reviews: { members: 6, reviewedLast90: 1 } }],
      uptime: [
        { platform: "CRM", name: "CRM", upPct: 97.5, incidents: 3, lastState: "up" },
        { platform: "HR", name: "HRMS", upPct: 100, incidents: 0, lastState: "down" },
        { platform: "LMS", name: "LMS", upPct: 99.9, incidents: 0, lastState: "up" },
      ],
      sync: [{ source: "github", lastOkAt: "2026-12-10T00:00:00Z", lastError: "401" }, { source: "crm", lastOkAt: new Date().toISOString(), lastError: "blip" }],
      portalStale: 6,
      now: Date.parse("2026-12-18T00:00:00Z"),
    });
    expect(obs).toEqual([
      'IT: the team scorecard is "Critical focus" (score 55%).',
      "IT: 2 KPIs are below target this period (Tickets resolved, SLA met).",
      "IT: only 1 of 6 team members have a review in the last 90 days.",
      "CRM: uptime this month is 97.5% — below the 99% SLA (3 incidents).",
      "HRMS is down right now (uptime monitor).",
      'Portal sync "github" is stuck: no successful run in over 24 hours (401).',
      "6 portal tickets have been open for more than 7 days — stuck work.",
    ]);
    // every one of those is something the hourly watcher alerts on
    expect(watcherDecision(obs, null).alerts).toHaveLength(obs.length);
    expect(upPct(0, 0)).toBeNull();
    expect(upPct(99, 1)).toBe(99);
  });
});

describe("TARA standing missions: seeds", () => {
  it("seeds the daily analysis at 07:00 IST and an hourly watcher", () => {
    const daily = SEEDS.find((s) => s.key === DAILY_KEY)!;
    expect(daily).toMatchObject({ name: "TARA daily analysis", schedule: "daily", atMinute: 420, kind: "analysis" });
    expect(daily.prompt).toMatch(/techtrack_database/);
    expect(daily.prompt).toMatch(/5–10 concrete insights/);
    expect(SEEDS.find((s) => s.key === WATCHER_KEY)).toMatchObject({ schedule: "hourly", kind: "watcher" });
  });
});

describe("TARA missions: the tick", () => {
  const rows: Record<string, unknown>[] = [];
  const delivered: string[][] = [];
  const mailed: string[] = [];
  type Person = { userId: string; email: string; name: string };
  let ownerSetting: { owner: Person | null; backup: Person | null } = { owner: null, backup: null };
  let claims = 0;
  beforeEach(() => {
    rows.length = 0;
    delivered.length = 0;
    mailed.length = 0;
    ownerSetting = { owner: null, backup: null };
    claims = 0;
    vi.resetModules();
    rows.push({
      id: "w",
      mission_key: WATCHER_KEY,
      name: "TARA hourly watcher",
      kind: "watcher",
      schedule: "hourly",
      at_minute: 5,
      enabled: 1,
      next_run_at: new Date("2026-12-18T10:05:00Z"),
      last_alert_key: null,
      prompt: null,
    });
    vi.doMock("@/lib/db/mysql", () => ({
      ensureSchema: async () => undefined,
      getPool: () => ({
        query: async (sql: string) => {
          if (/^INSERT IGNORE INTO agent_missions/.test(sql)) return [{}];
          if (/^SELECT \* FROM agent_missions_techtrack WHERE enabled = 1/.test(sql)) return [rows];
          if (/^UPDATE agent_missions_techtrack SET next_run_at/.test(sql)) return [{ affectedRows: claims++ === 0 ? 1 : 0 }];
          return [[]];
        },
      }),
    }));
    vi.doMock("@/lib/db/users", () => ({
      listAll: async () => [
        { id: "s1", email: "super@x.edu", name: "Super", role: "Super Admin" },
        { id: "o1", email: "owner@x.edu", name: "Owner", role: "Admin" },
      ],
      findById: async (id: string) => (id === "o1" ? { id: "o1", email: "owner@x.edu", name: "Owner", role: "Admin" } : null),
    }));
    vi.doMock("@/lib/db/team-types", () => ({ defaultTypeId: async () => "internal", allConfigs: async () => [], resolveConfig: async () => null }));
    vi.doMock("./owner-store", () => ({ getAgentOwner: async () => ownerSetting, notifyOwnerWaiting: () => undefined }));
    vi.doMock("@/lib/intos/brain", () => ({ buildBrain: async () => ({ observations: ["IT: 3 open Work Item Log entries are past the committed date."] }) }));
    vi.doMock("@/lib/notifications/store", () => ({ notify: async (to: string[]) => void delivered.push(to) }));
    vi.doMock("@/lib/email/sendgrid", () => ({ sendMail: async (m: { to: string }) => (mailed.push(m.to), { sent: false }) }));
    vi.doMock("@/lib/intos/activity", () => ({ record: () => undefined }));
  });

  it("claims a due mission once across two processes; no owner: the bell goes to the Super Admins, the e-mail ONLY to the Tech mailbox", async () => {
    const { tickMissions } = await import("./missions");
    const now = new Date("2026-12-18T10:06:00Z");
    const [a, b] = await Promise.all([tickMissions(now), tickMissions(now)]);
    expect(a + b).toBe(1);
    expect(delivered).toEqual([["super@x.edu"]]); // in-app bell, unchanged
    expect(mailed).toEqual(["tech@atlasuniversity.edu.in"]); // never a Super Admin by role
  });

  it("owner + backup set: the e-mail goes to exactly them, a Super Admin who is neither gets nothing", async () => {
    ownerSetting = {
      owner: { userId: "o1", email: "owner@x.edu", name: "Owner" },
      backup: { userId: "b1", email: "backup@x.edu", name: "Backup" },
    };
    const { tickMissions } = await import("./missions");
    await tickMissions(new Date("2026-12-18T10:06:00Z"));
    expect(mailed).toEqual(["owner@x.edu", "backup@x.edu"]);
    expect(mailed).not.toContain("super@x.edu");
    expect(mailed).not.toContain("tech@atlasuniversity.edu.in");
  });
});
