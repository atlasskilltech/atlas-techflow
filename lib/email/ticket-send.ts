/**
 * Send the ticket mails for a Work Item Log entry. SERVER-ONLY.
 * Assigned to → the roster e-mail; Requested by → the official e-mail from
 * HRMS (looked up in the chosen department). Each person gets their own mail;
 * Tech is BCC'd once per event (or gets it directly if nobody has an e-mail).
 * Nothing is mailed while the ticket is To do (raised, files added or moved
 * back to To do); the first mail goes when its status moves on.
 * Never throws — a mail failure must not fail the save.
 */
import type { LogRecord, Member } from "@/lib/types";
import { splitMulti } from "@/lib/log/multi";
import { emailsOf, getHrDirectory } from "@/lib/hr/directory";
import { sendMail } from "./sendgrid";
import { TECH_BCC, renderTicketEmail, ticketTitle, type RecipientRole, type TicketEvent } from "./ticket";
import { ratingLink } from "@/lib/rating/email";
import { ratingToken } from "@/lib/rating/token";
import { fitMailBudget } from "@/lib/attachments/rules";
import type { ClaimedFile } from "@/lib/attachments/store";
import { notify } from "@/lib/notifications/store";

/** The log ticket mails are sent for. */
export const TICKET_LOG_KEY = "workItems";

export interface TicketRecipient {
  name: string;
  email: string;
  role: RecipientRole;
}

/** No ticket mail while a ticket is still To do: it is mailed once someone moves it on. Pure. */
export function mailsAllowed(record: LogRecord): boolean {
  const status = String(record.status ?? "").trim().toLowerCase();
  return status !== "" && status !== "to do" && status !== "todo";
}

/** Who to mail: the assignees (roster) and the requesters (HRMS), once each. Pure. */
export function ticketRecipients(
  record: LogRecord,
  roster: Member[],
  requesters: { name: string; email: string }[],
): TicketRecipient[] {
  const out = new Map<string, TicketRecipient>();
  const byName = new Map(roster.map((m) => [m.name.toLowerCase(), m]));
  for (const name of splitMulti(record.assignedTo)) {
    const email = (byName.get(name.toLowerCase())?.email ?? "").trim().toLowerCase();
    if (email && !out.has(email)) out.set(email, { name, email, role: "assignee" });
  }
  for (const r of requesters) {
    const email = r.email.toLowerCase();
    if (!out.has(email)) out.set(email, { name: r.name, email, role: "requester" });
  }
  return [...out.values()];
}

/** Everyone a ticket is for: assignees (roster) and requesters (HRMS e-mail). */
export async function ticketPeople(record: LogRecord, roster: Member[]): Promise<TicketRecipient[]> {
  const names = splitMulti(record.requestedBy);
  const dir = names.length ? await getHrDirectory().catch(() => null) : null;
  const requesters = dir ? emailsOf(dir, names, splitMulti(record.department)) : [];
  return ticketRecipients(record, roster, requesters);
}

/**
 * In-app notification for a new ticket: each assignee and requester, but not
 * the person who raised it (they know). Never throws.
 */
export async function notifyTicketRaised(params: {
  workspace: string;
  record: LogRecord;
  actor: string;
  actorEmail?: string;
  roster: Member[];
}): Promise<void> {
  try {
    const self = (params.actorEmail ?? "").trim().toLowerCase();
    const people = (await ticketPeople(params.record, params.roster)).filter((p) => p.email !== self);
    const title = ticketTitle(params.record);
    for (const role of ["assignee", "requester"] as const) {
      const to = people.filter((p) => p.role === role).map((p) => p.email);
      if (!to.length) continue;
      await notify(to, {
        kind: "ticket_raised",
        workspace: params.workspace,
        logKey: TICKET_LOG_KEY,
        recordId: String(params.record.id),
        title: role === "assignee" ? "New ticket assigned to you" : "Ticket raised for your request",
        body: `${params.actor || "Someone"}: ${title}`,
        actor: params.actor,
      });
    }
  } catch (err) {
    console.error("[notifications] ticket raised", err);
  }
}

export async function sendTicketMails(params: {
  workspace: string;
  event: TicketEvent;
  record: LogRecord;
  previousStatus?: string | null;
  actor: string;
  actorEmail?: string;
  roster: Member[];
  /** Files added in this save: sent with the mail (within the size budget, the rest named). */
  files?: ClaimedFile[];
}): Promise<void> {
  try {
    if (!process.env.SENDGRID_API_KEY) return;
    const { record } = params;
    if (!mailsAllowed(record)) return;
    const recipients = await ticketPeople(record, params.roster);
    const base = (process.env.APP_URL || "").replace(/\/$/, "");
    const link = base ? `${base}/${params.workspace}/logs/${TICKET_LOG_KEY}` : undefined;

    const list: TicketRecipient[] = recipients.length ? recipients : [{ name: "Tech Team", email: TECH_BCC, role: "assignee" }];
    // Resolved: the requester is asked to rate it (unless it is rated already).
    const rated = Number(record.stakeholderRating) >= 1;
    const resolved = params.event === "status" && String(record.status ?? "").trim().toLowerCase() === "done";
    const token = resolved && !rated && base && record.id ? ratingToken(params.workspace, String(record.id)) : null;
    const { attached, skipped } = fitMailBudget(params.files ?? []);
    const mailFiles = attached.map((f) => ({ filename: f.name, type: f.type, content: f.data }));
    const fileList = [...attached.map((f) => ({ name: f.name, size: f.size, attached: true })), ...skipped.map((f) => ({ name: f.name, size: f.size, attached: false }))];
    let bccDone = false;
    for (const r of list) {
      const mail = renderTicketEmail({
        event: params.event,
        record,
        previousStatus: params.previousStatus,
        actor: params.actor,
        recipient: r,
        link,
        rateLink: token && r.role === "requester" ? (n: number) => ratingLink(base, token, n) : undefined,
        files: fileList,
      });
      const bcc: string[] = !bccDone && r.email !== TECH_BCC ? [TECH_BCC] : [];
      let res = await sendMail({ to: r.email, bcc, subject: mail.subject, html: mail.html, text: mail.text, replyTo: params.actorEmail, attachments: mailFiles });
      if (!res.sent && mailFiles.length) {
        // the files must not cost the mail: send it again without them (they are listed by name)
        console.error(`[ticket-mail] could not mail ${r.email} with its files (${res.reason}); sending without them`);
        res = await sendMail({ to: r.email, bcc, subject: mail.subject, html: mail.html, text: mail.text, replyTo: params.actorEmail });
      }
      if (res.sent) bccDone = bccDone || bcc.length > 0 || r.email === TECH_BCC;
      else console.error(`[ticket-mail] could not mail ${r.email}: ${res.reason}`);
    }
  } catch (err) {
    console.error("[ticket-mail] failed", err);
  }
}
