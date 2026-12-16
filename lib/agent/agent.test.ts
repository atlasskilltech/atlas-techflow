import { describe, expect, it } from "vitest";
import { internalConfig, itConfig } from "@/lib/config";
import { istClock, normalizeValues, stampFor, ticketLogOf } from "./record";
import { signAction, verifyAction, ACTION_TTL_MS } from "./action-token";

const workItems = internalConfig.logs.find((l) => l.key === "workItems")!;
const choices = {
  platform: ["CRM", "HRMS"],
  workType: ["Bug fix", "New feature"],
  workStatus: ["To do", "In progress", "Done"],
  members: ["Faizan Shaikh", "Rizwan Hashmi"],
  "hr:departments:department": ["Admissions", "Finance"],
  "hr:people:requestedBy": ["Riya Shah"],
};
const NOW = new Date("2026-12-16T06:30:00Z"); // 12:00 IST

describe("Vincenzo: building an entry like the form", () => {
  it("fills today's date and the starting status for a new work item, in IST", () => {
    const n = normalizeValues(
      workItems,
      {
        workItem: "Lead export fails",
        platform: "crm",
        workType: ["bug fix"],
        assignedTo: "faizan shaikh",
        department: "Admissions",
        requestedBy: "Riya Shah",
      },
      choices,
      { isNew: true, now: NOW },
    );
    expect(n.errors).toEqual({});
    expect(n.values).toMatchObject({
      dateCreated: "2026-12-16",
      status: "To do",
      platform: "CRM",
      workType: "Bug fix",
      assignedTo: "Faizan Shaikh",
    });
  });

  it("asks for every required field that is missing", () => {
    const n = normalizeValues(workItems, { workItem: "x" }, choices, { isNew: true, now: NOW });
    expect(Object.keys(n.errors)).toEqual(
      expect.arrayContaining(["Platform", "Requesting department", "Requested by", "Work type", "Assigned to"]),
    );
  });

  it("refuses a value that is not one of the choices, but keeps a new one where Other is allowed", () => {
    const bad = normalizeValues(workItems, { assignedTo: "Nobody Here" }, choices, { isNew: false });
    expect(bad.errors["Assigned to"]).toMatch(/not one of the choices/);
    const other = normalizeValues(workItems, { platform: "New Portal" }, choices, { isNew: false });
    expect(other.values.platform).toBe("New Portal");
  });

  it("joins several values and reads day-first dates", () => {
    const n = normalizeValues(workItems, { assignedTo: ["Faizan Shaikh", "Rizwan Hashmi"], committedDate: "20/12/2026" }, choices, { isNew: false });
    expect(n.values.assignedTo).toBe("Faizan Shaikh; Rizwan Hashmi");
    expect(n.values.committedDate).toBe("2026-12-20");
  });

  it("never takes the app-filled status times from the model", () => {
    const n = normalizeValues(workItems, { doneAt: "2026-01-01T00:00" }, choices, { isNew: false });
    expect(n.values.doneAt).toBeUndefined();
  });

  it("stamps a status change with the IST time and who made it", () => {
    const out = stampFor(workItems, { id: "w1", source: "manual", status: "To do" }, { status: "Done" }, "Faizan Shaikh", NOW);
    expect(out.doneAt).toBe("2026-12-16T12:00");
    expect(out.completedDate).toBe("2026-12-16");
    expect(JSON.parse(String(out.statusLog))).toEqual([{ status: "Done", at: "2026-12-16T12:00", by: "Faizan Shaikh" }]);
  });

  it("finds each team type's ticket log", () => {
    expect(ticketLogOf(internalConfig.logs)?.key).toBe("workItems");
    expect(ticketLogOf(itConfig.logs)?.key).toBe("tickets");
  });

  it("reads IST whatever the server timezone", () => {
    const c = istClock(NOW);
    expect([c.getHours(), c.getMinutes()]).toEqual([12, 0]);
  });
});

describe("Vincenzo: a change is only made with a signed, own, fresh token", () => {
  const action = { kind: "delete" as const, workspace: "internal", logKey: "workItems", id: "w1" };

  it("round-trips for the same user", () => {
    expect(verifyAction(signAction("u1", action), "u1")).toEqual({ action });
  });

  it("refuses another user, a tampered token and an expired one", () => {
    const t = signAction("u1", action);
    expect(verifyAction(t, "u2")).toHaveProperty("error");
    const [body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url").toString()), uid: "u2" })).toString("base64url");
    expect(verifyAction(`${forged}.${sig}`, "u2")).toHaveProperty("error");
    expect(verifyAction(t, "u1", Date.now() + ACTION_TTL_MS + 1000)).toHaveProperty("error");
  });
});
