import { describe, expect, it } from "vitest";
import type { LogRecord, Member } from "@/lib/types";
import { renderTicketEmail, ticketRows } from "./ticket";
import { ticketRecipients } from "./ticket-send";

const rec = {
  id: "w1",
  source: "manual",
  workItem: "WI-12 — Fix <login> bug",
  status: "To do",
  assignedTo: "Faizan Shaikh; Asha Rao",
  requestedBy: "Priya Nair",
  department: "Admissions",
  platform: "CRM; AWS",
  workType: "Bug fix",
  dateCreated: "2026-12-14",
  committedDate: "2026-12-20",
  remarks: "Users can't sign in on Safari.",
} as LogRecord;

const roster = [
  { id: "1", name: "Faizan Shaikh", title: "", roleGroup: "", email: "faizan@atlas.edu" },
  { id: "2", name: "Asha Rao", title: "", roleGroup: "", email: null },
] as Member[];

describe("ticket mail", () => {
  it("mails the assignees with an e-mail and the requesters, once each", () => {
    const r = ticketRecipients(rec, roster, [
      { name: "Priya Nair", email: "Priya@atlas.edu" },
      { name: "Faizan Shaikh", email: "faizan@atlas.edu" },
    ]);
    expect(r).toEqual([
      { name: "Faizan Shaikh", email: "faizan@atlas.edu", role: "assignee" },
      { name: "Priya Nair", email: "priya@atlas.edu", role: "requester" },
    ]);
  });

  it("shows only the useful details, escaped, with the subject naming TechTrack", () => {
    const m = renderTicketEmail({
      event: "raised",
      record: rec,
      actor: "Faizan Shaikh",
      recipient: { name: "Priya Nair", email: "priya@atlas.edu", role: "requester" },
      link: "https://techtrack.example/internal/logs/workItems",
    });
    expect(m.subject).toBe("ATLAS TechTrack: Ticket raised — WI-12 — Fix <login> bug");
    expect(m.html).toContain("Fix &lt;login&gt; bug");
    expect(m.html).not.toContain("<login>");
    expect(m.html).toContain("Dear Priya,");
    expect(m.html).toContain("20 Dec 2026");
    expect(m.html).toContain("Users can&#39;t sign in on Safari.");
    expect(m.text).toContain("Committed date: 20 Dec 2026");
    // blanks are left out
    expect(ticketRows(rec, new Date()).map(([k]) => k)).not.toContain("Resolved at");
  });

  it("names the status change", () => {
    const m = renderTicketEmail({
      event: "status",
      record: { ...rec, status: "Done", doneAt: "2026-12-15T16:30" } as LogRecord,
      previousStatus: "In progress",
      actor: "Faizan Shaikh",
      recipient: { name: "Priya Nair", email: "p@x.edu", role: "requester" },
    });
    expect(m.subject).toBe("ATLAS TechTrack: Ticket Completed — WI-12 — Fix <login> bug");
    expect(m.text).toContain("moved WI-12 — Fix <login> bug from In progress to Completed");
    expect(m.text).toContain("Resolved at:");
  });
});

describe("ticket e-mail attachments", () => {
  const record = { id: "w1", source: "manual", workItem: "Filter closed by default", status: "Done", assignedTo: "Faizan Shaikh", requestedBy: "Prasun" } as LogRecord;
  const recipient = { name: "Prasun Pakhira", email: "p@x.edu", role: "requester" as const };

  it("lists the files, marking those too large for the mail", () => {
    const m = renderTicketEmail({
      event: "status",
      record,
      previousStatus: "In progress",
      actor: "Faizan",
      recipient,
      files: [
        { name: "fix.png", size: 2048, attached: true },
        { name: "huge.zip", size: 30 * 1024 * 1024, attached: false },
      ],
    });
    expect(m.html).toContain("ATTACHMENTS");
    expect(m.html).toContain("fix.png");
    expect(m.html).toContain("too large for e-mail");
    expect(m.text).toContain("- fix.png (2 KB, attached)");
  });

  it("a files-only save has its own subject and intro", () => {
    const m = renderTicketEmail({ event: "files", record, actor: "Faizan", recipient, files: [{ name: "a.png", size: 10, attached: true }] });
    expect(m.subject).toBe("ATLAS TechTrack: Files added — Filter closed by default");
    expect(m.text).toContain("Faizan added a file to Filter closed by default.");
  });

  it("no files, no attachments block", () => {
    const m = renderTicketEmail({ event: "raised", record, actor: "Faizan", recipient });
    expect(m.html).not.toContain("ATTACHMENTS");
  });

  it("escapes file names", () => {
    const m = renderTicketEmail({ event: "files", record, actor: "A", recipient, files: [{ name: "<b>x</b>.png", size: 1, attached: true }] });
    expect(m.html).not.toContain("<b>x</b>");
  });
});
