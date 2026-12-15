import { describe, expect, it } from "vitest";
import { ratingToken, verifyRatingToken } from "./token";
import { renderRatingEmail, ratingLink } from "./email";
import { shouldAskForRating } from "./rules";
import { ratingCounted, UNRATED_RATING } from "@/lib/kpi/derive";
import { internalConfig } from "@/lib/config/internal";
import { renderTicketEmail } from "@/lib/email/ticket";
import { recordFor } from "@/lib/sync/map";
import type { KpiContext, LogRecord } from "@/lib/types";

const rec = (r: Record<string, unknown>): LogRecord => ({ id: "x", source: "manual", ...r }) as LogRecord;
const now = new Date("2026-12-16T10:00:00Z");

describe("signed rating links", () => {
  it("round-trips and rejects tampering, another secret and expiry", () => {
    const t = ratingToken("internal", "sync:crm:42", now, "s3cret");
    expect(verifyRatingToken(t, now, "s3cret")).toEqual({ workspace: "internal", recordId: "sync:crm:42" });
    expect(verifyRatingToken(t, now, "other")).toBeNull();
    expect(verifyRatingToken(t.replace(/.$/, (c) => (c === "A" ? "B" : "A")), now, "s3cret")).toBeNull();
    expect(verifyRatingToken(t, new Date(now.getTime() + 31 * 86_400_000), "s3cret")).toBeNull();
    expect(verifyRatingToken("garbage", now, "s3cret")).toBeNull();
  });
});

describe("who is asked", () => {
  const resolved = rec({ resolvedAt: "2026-12-16T08:00:00Z", requesterEmail: "a@x.edu" });
  it("a ticket resolved in the last day, once, if not rated", () => {
    expect(shouldAskForRating(resolved, now)).toBe(true);
    expect(shouldAskForRating({ ...resolved, ratingRequestedAt: "2026-12-16T08:01:00Z" }, now)).toBe(false);
    expect(shouldAskForRating({ ...resolved, stakeholderRating: 4 }, now)).toBe(false);
    expect(shouldAskForRating({ ...resolved, syncStatus: "invalid" }, now)).toBe(false);
  });
  it("not old or open tickets", () => {
    expect(shouldAskForRating(rec({ resolvedAt: "2026-12-10T08:00:00Z" }), now)).toBe(false);
    expect(shouldAskForRating(rec({}), now)).toBe(false);
  });
});

describe("no rating = 5/5", () => {
  it("counts the rating given, else 5, only once resolved", () => {
    expect(ratingCounted(rec({ resolvedAt: "2026-12-01T10:00", stakeholderRating: 3 }))).toBe(3);
    expect(ratingCounted(rec({ completedDate: "2026-12-01" }))).toBe(UNRATED_RATING);
    expect(ratingCounted(rec({ resolvedAt: "2026-12-01T10:00", stakeholderRating: 9 }))).toBe(5);
    expect(ratingCounted(rec({}))).toBeNull();
    expect(ratingCounted(rec({ resolvedAt: "2026-12-01T10:00", syncStatus: "invalid" }))).toBeNull();
  });
  it("Stakeholder rating averages work items and bugs, old unrated ones as 5", () => {
    const kpi = internalConfig.kpis.find((k) => k.id === "in_stakeholder")!;
    const ctx: KpiContext = {
      records: {
        workItems: [rec({ assignedTo: "Meraj Syed", completedDate: "2026-11-05", stakeholderRating: 3 })],
        bugs: [
          rec({ assignedTo: "Meraj Syed", resolvedAt: "2026-11-06T10:00" }), // unrated → 5
          rec({ assignedTo: "Meraj Syed", resolvedAt: "2026-11-07T10:00", stakeholderRating: 4 }),
          rec({ assignedTo: "Meraj Syed", reportedAt: "2026-11-07T10:00" }), // still open
          rec({ assignedTo: "Someone", resolvedAt: "2026-11-07T10:00", stakeholderRating: 1 }),
        ],
      },
      member: "Meraj Syed",
      start: new Date(2026, 10, 1),
      end: new Date(2026, 10, 30),
      today: now,
      now,
      slaHours: {},
    };
    expect(kpi.actual(ctx)).toBe(4);
    expect(kpi.actual({ ...ctx, member: "Nobody" })).toBeNull();
  });
  it("portal ratings now reach bug rows too", () => {
    const out = recordFor(
      {
        source: "crm",
        kind: "ticket",
        externalId: "1",
        ref: "CRM-1",
        title: "Login fails",
        itemType: "bug_fix",
        status: "resolved",
        createdAt: now,
        resolvedAt: now,
        updatedAt: now,
        csat: 4,
        requesterEmail: "A@X.edu",
        people: [],
      },
      "Meraj Syed",
    )!;
    expect(out.logKey).toBe("bugs");
    expect(out.record).toMatchObject({ stakeholderRating: 4, requesterEmail: "a@x.edu" });
  });
});

describe("rating e-mails", () => {
  const link = (n: number) => ratingLink("https://tt.example", "TOKEN", n);
  it("the portal-ticket mail has five score links", () => {
    const m = renderRatingEmail({ name: "Asha Rao", title: "Login fails", ref: "CRM-1", portal: "CRM", resolvedBy: "Meraj Syed", link });
    for (let n = 1; n <= 5; n++) expect(m.html).toContain(`https://tt.example/rate/TOKEN?s=${n}`);
    expect(m.subject).toContain("CRM-1");
    expect(m.text).toContain("Dear Asha Rao");
  });
  it("the TechTrack ticket-resolved mail carries them for the requester only", () => {
    const record = rec({ workItem: "Add report", status: "Done" });
    const withRate = renderTicketEmail({ event: "status", record, actor: "Meraj", recipient: { name: "Asha", email: "a@x", role: "requester" }, rateLink: link });
    expect(withRate.html).toContain("How did we do?");
    const without = renderTicketEmail({ event: "status", record, actor: "Meraj", recipient: { name: "M", email: "m@x", role: "assignee" } });
    expect(without.html).not.toContain("How did we do?");
  });
});
