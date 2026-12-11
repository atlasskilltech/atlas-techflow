/**
 * Opt-in end-to-end test of the portal sync against real MySQL databases.
 * Skipped unless SYNC_IT=1 (needs DB_* for TechTrack and SYNC_DB_* for a
 * read-only user that can read seeded portal ticket tables).
 */
import { describe, expect, it } from "vitest";

const run = process.env.SYNC_IT === "1";

describe.skipIf(!run)("portal sync (integration)", () => {
  it("syncs the team's tickets into TechTrack and is idempotent", async () => {
    const { getPool } = await import("@/lib/db/mysql");
    const { insertMember, listRoster } = await import("@/lib/db/workspace");
    const { prepareWorkspace, listActivity } = await import("@/lib/sync/store");
    const { runSync } = await import("@/lib/sync/engine");

    await prepareWorkspace();
    const roster = await listRoster("internal");
    const people = [
      ["Meraj Syed", "meraj.syed@x.edu"],
      ["Sumaira Saifee", "sumaira.saifee@x.edu"],
      ["Rizwan Hashmi", "rizwan.hashmi@x.edu"],
    ];
    for (const [name, email] of people) {
      if (!roster.some((m) => m.email === email)) {
        await insertMember("internal", { id: `it_${email}`, name, email, title: "", roleGroup: "Web Developer" });
      }
    }

    const first = await runSync({ force: true });
    expect(first.ran).toBe(true);
    for (const s of first.sources) expect(s.status, `${s.source}: ${s.error ?? ""}`).not.toBe("error");

    const [recs] = await getPool().query<import("mysql2").RowDataPacket[]>(
      "SELECT record_id, log_key, data FROM records_techtrack WHERE workspace_id = 'internal' AND source = 'sync' ORDER BY record_id",
    );
    const byId = new Map(recs.map((r) => [String(r.record_id), { log: String(r.log_key), data: JSON.parse(String(r.data)) }]));
    // Career CS-1 (Aug) yes, CS-0 (June, untouched since) no.
    expect(byId.get("sync:career:1")?.data.assignedTo).toBe("Meraj Syed");
    expect(byId.get("sync:career:1")?.data.severity).toBe("P1 - Critical");
    expect(byId.has("sync:career:2")).toBe(false);
    expect(byId.get("sync:international:1")?.log).toBe("workItems");
    expect(byId.get("sync:hr:1")?.data.assignedTo).toBe("Rizwan Hashmi");
    expect(byId.has("sync:hr:2")).toBe(false); // HR ticket handled by someone not on the team
    expect(byId.get("sync:dashboard:1")?.data.assignedTo).toBe("Rizwan Hashmi");

    const acts = await listActivity({ from: new Date("2026-07-01"), to: new Date("2027-01-01") });
    expect(acts.length).toBeGreaterThanOrEqual(4);

    // Second run reads nothing new and creates no duplicates.
    const second = await runSync({ force: true });
    expect(second.sources.filter((s) => s.items > 0)).toHaveLength(0);
    const [[{ n }]] = await getPool().query<import("mysql2").RowDataPacket[]>(
      "SELECT COUNT(*) AS n FROM records_techtrack WHERE source = 'sync'",
    );
    expect(Number(n)).toBe(recs.length);
    await getPool().end();
  }, 60_000);
});
