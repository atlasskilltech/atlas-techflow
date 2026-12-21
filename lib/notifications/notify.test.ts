import { describe, expect, it, vi } from "vitest";
import { notificationHref } from "./types";

const sent: { to: string[]; n: { title: string; body: string; recordId: string } }[] = [];
vi.mock("@/lib/notifications/store", () => ({
  notify: async (to: string[], n: { title: string; body: string; recordId: string }) => {
    sent.push({ to, n });
  },
}));
vi.mock("@/lib/hr/directory", () => ({
  getHrDirectory: async () => ({ departments: ["Human Resources"], people: {} }),
  emailsOf: () => [{ name: "Swati Khanna", email: "swati@x.edu" }],
}));

describe("ticket notifications", () => {
  it("tells the assignees and the requester, but not the person who raised it", async () => {
    const { notifyTicketRaised } = await import("@/lib/email/ticket-send");
    const roster = [
      { id: "1", name: "Prasun Pakhira", title: "", roleGroup: "", email: "prasun@x.edu" },
      { id: "2", name: "Rizwan Hashmi", title: "", roleGroup: "", email: "rizwan@x.edu" },
    ];
    await notifyTicketRaised({
      workspace: "it",
      record: { id: "w9", source: "manual", workItem: "Deactivate email", assignedTo: "Prasun Pakhira; Rizwan Hashmi", requestedBy: "Swati Khanna" },
      actor: "Prasun Pakhira",
      actorEmail: "Prasun@x.edu",
      roster,
    });
    expect(sent).toEqual([
      { to: ["rizwan@x.edu"], n: expect.objectContaining({ title: "New ticket assigned to you", body: "Prasun Pakhira: Deactivate email", recordId: "w9" }) },
      { to: ["swati@x.edu"], n: expect.objectContaining({ title: "Ticket raised for your request" }) },
    ]);
  });

  it("links to the entry in its log", () => {
    expect(notificationHref({ workspace: "it", logKey: "workItems", recordId: "w 9" })).toBe("/it/logs/workItems?open=w%209");
  });
});

describe("TARA's notices open her page", () => {
  it("a mission report opens the agent page, a waiting change its Waiting for you", () => {
    expect(notificationHref({ workspace: "internal", logKey: "agent", recordId: "x", kind: "agent_mission" })).toBe("/internal/agent");
    expect(notificationHref({ workspace: "internal", logKey: "agent", recordId: "x", kind: "agent_waiting" })).toBe("/internal/agent?open=waiting");
  });
});
