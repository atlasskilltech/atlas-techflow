import { describe, expect, it } from "vitest";
import { fullResyncReason, syncFingerprint } from "./full-resync";

const team = [{ email: "mujtaba.khan@atlasuniversity.edu.in", name: "Mujtaba Khan" }];
const sources = [{ id: "dashboard", stateKey: "api:dashboard", mode: "api", configured: true }];
const fp = syncFingerprint({ team, aliases: [], sources });
const now = new Date("2026-12-14T12:00:00Z");

describe("full re-read without a button", () => {
  it("runs on the first sync", () => {
    expect(fullResyncReason(undefined, fp, now)).toBe("first_run");
  });

  it("runs when a team member is added in TechTrack", () => {
    const more = syncFingerprint({ team: [...team, { email: "new.dev@atlasuniversity.edu.in", name: "New Dev" }], aliases: [], sources });
    expect(more).not.toBe(fp);
    expect(fullResyncReason({ cursor: fp, lastRunAt: new Date(now.getTime() - 60_000) }, more, now)).toBe("changed");
  });

  it("runs when an alias is linked or a portal is connected", () => {
    expect(syncFingerprint({ team, aliases: [{ source: "*", alias: "MK", memberEmail: team[0].email }], sources })).not.toBe(fp);
    expect(syncFingerprint({ team, aliases: [], sources: [...sources, { id: "crm", configured: true }] })).not.toBe(fp);
  });

  it("runs when the crediting rules change", () => {
    expect(syncFingerprint({ team, aliases: [], sources, rulesVersion: "next" })).not.toBe(fp);
  });

  it("runs again after the periodic interval, and not before", () => {
    const sixHours = 6 * 3_600_000;
    expect(fullResyncReason({ cursor: fp, lastRunAt: new Date(now.getTime() - sixHours + 60_000) }, fp, now, sixHours)).toBeNull();
    expect(fullResyncReason({ cursor: fp, lastRunAt: new Date(now.getTime() - sixHours) }, fp, now, sixHours)).toBe("periodic");
  });

  it("does not depend on the order of the roster or spelling case", () => {
    const two = [team[0], { email: "a@x.in", name: "A" }];
    const reordered = [{ email: "A@X.IN", name: "a" }, team[0]];
    expect(syncFingerprint({ team: two, aliases: [], sources })).toBe(syncFingerprint({ team: reordered, aliases: [], sources }));
  });

  it("fits the sync_state cursor column", () => {
    expect(fp.length).toBeLessThanOrEqual(64);
  });
});
