/** Sends the rating request for a resolved portal ticket. SERVER-ONLY; never throws. */
import { sendMail } from "@/lib/email/sendgrid";
import { TECH_BCC } from "@/lib/email/ticket";
import { renderRatingEmail, ratingLink } from "./email";
import { ratingToken } from "./token";

export async function sendRatingRequest(p: {
  workspace: string;
  recordId: string;
  to: string;
  name: string;
  title: string;
  ref: string;
  portal: string;
  resolvedBy: string;
}): Promise<boolean> {
  try {
    const base = (process.env.APP_URL ?? "").trim();
    if (!base || !p.to) return false;
    const token = ratingToken(p.workspace, p.recordId);
    const mail = renderRatingEmail({ ...p, link: (n) => ratingLink(base, token, n) });
    const res = await sendMail({ to: p.to, subject: mail.subject, html: mail.html, text: mail.text, replyTo: TECH_BCC });
    if (!res.sent) console.error(`[rating-mail] could not mail ${p.to}: ${res.reason}`);
    return res.sent;
  } catch (err) {
    console.error("[rating-mail] failed", err);
    return false;
  }
}
