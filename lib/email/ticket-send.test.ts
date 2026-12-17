import { afterEach, describe, expect, it, vi } from "vitest";
import type { LogRecord, Member } from "@/lib/types";
import { sendTicketMails } from "./ticket-send";

const roster = [{ id: "1", name: "Faizan Shaikh", title: "", roleGroup: "", email: "faizan@atlas.edu" }] as Member[];
const record = { id: "w1", source: "manual", workItem: "Filter closed", status: "Done", assignedTo: "Faizan Shaikh" } as LogRecord;
const file = (name: string, size: number) => ({
  id: name,
  name,
  type: "image/png",
  size,
  stage: "done" as const,
  uploadedBy: "u",
  uploadedName: "U",
  at: "",
  data: Buffer.alloc(size, 1),
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("ticket mail with files", () => {
  it("sends the files as SendGrid attachments", async () => {
    vi.stubEnv("SENDGRID_API_KEY", "k");
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response("", { status: 202 });
    });
    await sendTicketMails({ workspace: "internal", event: "status", record, previousStatus: "In progress", actor: "F", roster, files: [file("fix.png", 10)] });
    expect(bodies).toHaveLength(1);
    const att = (bodies[0].attachments as { filename: string; content: string; disposition: string }[])[0];
    expect(att.filename).toBe("fix.png");
    expect(Buffer.from(att.content, "base64")).toEqual(Buffer.alloc(10, 1));
    expect(att.disposition).toBe("attachment");
  });

  it("if SendGrid refuses the files, the mail still goes without them", async () => {
    vi.stubEnv("SENDGRID_API_KEY", "k");
    const bodies: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      const b = JSON.parse(String(init.body));
      bodies.push(b);
      return new Response("", { status: b.attachments ? 413 : 202 });
    });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    await sendTicketMails({ workspace: "internal", event: "files", record, actor: "F", roster, files: [file("a.png", 5)] });
    expect(bodies).toHaveLength(2);
    expect(bodies[1].attachments).toBeUndefined();
    expect(JSON.stringify(bodies[1])).toContain("a.png");
  });
});

describe("no ticket mail while To do", () => {
  it("sends nothing for a To do ticket, and mails once it moves on", async () => {
    vi.stubEnv("SENDGRID_API_KEY", "k");
    const bodies: unknown[] = [];
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response("", { status: 202 });
    });
    const todo = { ...record, status: "To do" } as LogRecord;
    await sendTicketMails({ workspace: "internal", event: "raised", record: todo, actor: "F", roster });
    await sendTicketMails({ workspace: "internal", event: "files", record: todo, actor: "F", roster, files: [file("a.png", 5)] });
    await sendTicketMails({ workspace: "internal", event: "status", record: todo, previousStatus: "In progress", actor: "F", roster });
    expect(bodies).toHaveLength(0);
    await sendTicketMails({ workspace: "internal", event: "status", record: { ...record, status: "In progress" } as LogRecord, previousStatus: "To do", actor: "F", roster });
    expect(bodies).toHaveLength(1);
  });
});
