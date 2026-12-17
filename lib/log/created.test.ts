import { describe, expect, it } from "vitest";
import { internalConfig } from "@/lib/config/internal";
import type { LogRecord } from "@/lib/types";
import type { SyncItem } from "@/lib/sync/types";
import { backfillTimeFor, istDateTimeOf, stampCreatedTime, timeForDate } from "./created";
import { recordFor } from "@/lib/sync/map";

// 17 Dec 2026, 10:11 UTC = 15:41 IST
const NOW = new Date(Date.UTC(2026, 11, 17, 10, 11));

describe("created time", () => {
  it("is IST whatever the server zone", () => {
    expect(istDateTimeOf(NOW)).toBe("2026-12-17T15:41");
    // 20:00 UTC is already the next day in IST
    expect(istDateTimeOf(new Date(Date.UTC(2026, 11, 17, 20, 0)))).toBe("2026-12-18T01:30");
  });

  it("stamps a new work item dated today or undated, never a back-dated / imported one", () => {
    const today = { id: "a", source: "manual", dateCreated: "2026-12-17" } as LogRecord;
    stampCreatedTime("workItems", today, NOW);
    expect(today.createdTime).toBe("2026-12-17T15:41");

    const undated = { id: "b", source: "manual" } as LogRecord;
    stampCreatedTime("workItems", undated, NOW);
    expect(undated.createdTime).toBe("2026-12-17T15:41");

    const old = { id: "c", source: "manual", dateCreated: "2026-11-02" } as LogRecord;
    stampCreatedTime("workItems", old, NOW);
    expect(old.createdTime).toBeUndefined();

    const kept = { id: "d", source: "manual", dateCreated: "2026-12-17", createdTime: "2026-12-17T09:05" } as LogRecord;
    stampCreatedTime("workItems", kept, NOW);
    expect(kept.createdTime).toBe("2026-12-17T09:05");

    const otherLog = { id: "e", source: "manual", dateCreated: "2026-12-17" } as LogRecord;
    stampCreatedTime("bugs", otherLog, NOW);
    expect(otherLog.createdTime).toBeUndefined();
  });

  it("is shown only beside the same day", () => {
    expect(timeForDate("2026-12-17", "2026-12-17T15:41")).toBe("2026-12-17T15:41");
    // Date created edited to another day later: the old time is not shown with it
    expect(timeForDate("2026-12-16", "2026-12-17T15:41")).toBeNull();
    expect(timeForDate("2026-12-17", "")).toBeNull();
    expect(timeForDate("2026-12-17", "junk")).toBeNull();
  });

  it("backfills an old manual row from its insert time only on its own day", () => {
    expect(backfillTimeFor({ dateCreated: "2026-12-17" }, NOW)).toBe("2026-12-17T15:41");
    expect(backfillTimeFor({ dateCreated: "2026-12-10" }, NOW)).toBeNull();
    expect(backfillTimeFor({ dateCreated: "2026-12-17", createdTime: "2026-12-17T09:00" }, NOW)).toBeNull();
  });

  it("is a work item field shown with Date created, not a column of its own", () => {
    const log = internalConfig.logs.find((l) => l.key === "workItems")!;
    expect(log.fields.find((f) => f.key === "dateCreated")?.timeKey).toBe("createdTime");
    const f = log.fields.find((x) => x.key === "createdTime")!;
    expect(f).toMatchObject({ type: "datetime", auto: true, hideInTable: true, appOnly: true });
  });

  it("a synced portal ticket carries the time it was raised on the portal", () => {
    const item = {
      source: "crm", kind: "ticket", externalId: "t1", ref: "CRM-0001", title: "Add a report", itemType: "new_feature",
      status: "open", createdAt: new Date("2026-11-02T04:30:00Z"), updatedAt: new Date("2026-11-02T04:30:00Z"), people: [],
    } as SyncItem;
    const out = recordFor(item, "Meraj Syed")!;
    expect(out.record.dateCreated).toBe("2026-11-02");
    expect(out.record.createdTime).toBe("2026-11-02T10:00");
  });
});
