/**
 * Transactional email via SendGrid. SERVER-ONLY.
 * Env: EMAIL_PROVIDER (must be "sendgrid"), SENDGRID_API_KEY, EMAIL_FROM.
 * Optional: EMAIL_FROM_NAME, APP_URL (for the sign-in link).
 */
import { randomUUID } from "node:crypto";
import { renderInviteEmail } from "./agent";
import { AGENT_FROM_NAME } from "./shell";
import { applyBlocklist, blockedSet } from "./blocklist";
import { logEmail, type EmailLogItem } from "@/lib/intos/events";
import { AGENT_NAME } from "@/lib/agent/persona";

/*
 * THE ONE SEND CHOKE POINT. Every e-mail TechTrack sends goes through
 * guardedSend() below (sendMail and sendViaSendgrid both call it): it removes
 * addresses on the IntelligenceOS block list from to / cc / bcc (Tech copies
 * included), refuses a mail with nobody left (status "blocked", never throws), and
 * logs every attempt to IntelligenceOS as an email.sent row (detached).
 */

export interface SendResult {
  sent: boolean;
  reason?: string;
  /** True when every recipient was on the block list (nothing was sent). */
  blocked?: boolean;
}

interface Envelope {
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  from: string;
  fromName?: string;
  kind?: EmailLogItem["kind"];
}

/** agent when it goes out as TARA, else system (TechTrack mails staff only). Pure. */
export function kindOf(e: Pick<Envelope, "fromName" | "kind">): EmailLogItem["kind"] {
  if (e.kind) return e.kind;
  return e.fromName === AGENT_FROM_NAME ? "agent" : "system";
}

/** Apply the block list, run the send with what is left, log the outcome. Never throws. */
export async function guardedSend(e: Envelope, send: (r: { to: string[]; cc: string[]; bcc: string[] }) => Promise<SendResult>): Promise<SendResult> {
  let blockedAddrs = new Set<string>();
  try {
    blockedAddrs = await blockedSet();
  } catch {
    /* fail open */
  }
  const r = applyBlocklist({ to: e.to, cc: e.cc, bcc: e.bcc }, blockedAddrs);
  const kind = kindOf(e);
  const base = {
    id: randomUUID(),
    at: new Date().toISOString(),
    subject: String(e.subject ?? "").slice(0, 300),
    from: String(e.from ?? "").toLowerCase(),
    to: r.to,
    cc: r.cc,
    bcc: r.bcc,
    blocked: r.blocked,
    kind,
    agent: kind === "agent" ? AGENT_NAME : null,
  };
  if (!r.to.length && !r.cc.length && !r.bcc.length) {
    if (r.blocked.length) {
      logEmail({ ...base, status: "blocked", error: null });
      return {
        sent: false,
        blocked: true,
        reason: "every recipient is on the email block list",
      };
    }
    return { sent: false, reason: "no recipient" };
  }
  // SendGrid needs at least one To: a mail whose To was blocked goes to the first cc / bcc instead
  if (!r.to.length) {
    const first = r.cc.length ? r.cc.shift()! : r.bcc.shift()!;
    r.to.push(first);
    base.to = r.to;
  }
  let res: SendResult;
  try {
    res = await send(r);
  } catch (err) {
    res = {
      sent: false,
      reason: err instanceof Error ? err.message : "send failed",
    };
  }
  logEmail({
    ...base,
    status: res.sent ? "sent" : "failed",
    error: res.sent ? null : String(res.reason ?? "send failed").slice(0, 300),
  });
  return res;
}

async function sendViaSendgrid(to: string, subject: string, text: string, html?: string): Promise<SendResult> {
  if ((process.env.EMAIL_PROVIDER || "").toLowerCase() !== "sendgrid") {
    return { sent: false, reason: "EMAIL_PROVIDER is not set to 'sendgrid'" };
  }
  const apiKey = process.env.SENDGRID_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey) return { sent: false, reason: "SENDGRID_API_KEY is not set" };
  if (!from)
    return {
      sent: false,
      reason: "EMAIL_FROM is not set (must be a verified SendGrid sender)",
    };

  return guardedSend(
    {
      to: [to],
      subject,
      from,
      fromName: process.env.EMAIL_FROM_NAME || "ATLAS TechTrack",
    },
    async (r) => {
      try {
        const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            personalizations: [{ to: r.to.map((email) => ({ email })) }],
            from: {
              email: from,
              name: process.env.EMAIL_FROM_NAME || "ATLAS TechTrack",
            },
            subject,
            content: [{ type: "text/plain", value: text }, ...(html ? [{ type: "text/html", value: html }] : [])],
          }),
        });
        if (!res.ok) {
          const body = await res.text().catch(() => "");
          return {
            sent: false,
            reason: `SendGrid ${res.status}: ${body.slice(0, 300)}`,
          };
        }
        return { sent: true };
      } catch (err) {
        return {
          sent: false,
          reason: err instanceof Error ? err.message : "send failed",
        };
      }
    },
  );
}

export interface MailMessage {
  to: string;
  bcc?: string[];
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  /** Sender display name (default EMAIL_FROM_NAME, else "ATLAS TechTrack"); the address stays EMAIL_FROM. */
  fromName?: string;
  /** Files sent with the mail. */
  attachments?: { filename: string; type: string; content: Buffer }[];
  /** For the IntelligenceOS email log; default: agent when sent as TARA, else system. */
  kind?: EmailLogItem["kind"];
}

/**
 * One HTML + text e-mail. Needs SENDGRID_API_KEY; the sender is EMAIL_FROM
 * (a verified SendGrid sender), else tech@atlasuniversity.edu.in.
 */
export async function sendMail(m: MailMessage): Promise<SendResult> {
  const apiKey = process.env.SENDGRID_API_KEY;
  if (!apiKey) return { sent: false, reason: "SENDGRID_API_KEY is not set" };
  const from = process.env.EMAIL_FROM || "tech@atlasuniversity.edu.in";
  return guardedSend(
    {
      to: [m.to],
      bcc: m.bcc,
      subject: m.subject,
      from,
      fromName: m.fromName,
      kind: m.kind,
    },
    async (r) => {
      const to = r.to[0];
      // SendGrid refuses an address that is both To and Bcc
      const bcc = [...new Set([...r.to.slice(1), ...r.cc, ...r.bcc])].filter((b) => b && b !== to);
      try {
        const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            personalizations: [
              {
                to: [{ email: to }],
                ...(bcc.length ? { bcc: bcc.map((email) => ({ email })) } : {}),
              },
            ],
            from: {
              email: from,
              name: m.fromName || process.env.EMAIL_FROM_NAME || "ATLAS TechTrack",
            },
            ...(m.replyTo ? { reply_to: { email: m.replyTo } } : {}),
            subject: m.subject,
            content: [
              { type: "text/plain", value: m.text },
              { type: "text/html", value: m.html },
            ],
            ...(m.attachments?.length
              ? {
                  attachments: m.attachments.map((a) => ({
                    content: a.content.toString("base64"),
                    filename: a.filename,
                    type: a.type,
                    disposition: "attachment",
                  })),
                }
              : {}),
          }),
          signal: AbortSignal.timeout(m.attachments?.length ? 60_000 : 20_000),
        });
        if (!res.ok) {
          const body = await res.text().catch(() => "");
          return {
            sent: false,
            reason: `SendGrid ${res.status}: ${body.slice(0, 300)}`,
          };
        }
        return { sent: true };
      } catch (err) {
        return {
          sent: false,
          reason: err instanceof Error ? err.message : "send failed",
        };
      }
    },
  );
}

/** Tell a newly created user they can now sign in with Google (branded shell, see ./agent.ts). */
export async function sendInviteEmail(params: { to: string; name: string; role: string }): Promise<SendResult> {
  const mail = renderInviteEmail(params);
  return sendViaSendgrid(params.to, mail.subject, mail.text, mail.html);
}
