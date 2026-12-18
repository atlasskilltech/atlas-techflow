/**
 * The "How did we do?" block and e-mail sent to the person who raised a ticket
 * once it is resolved. Each score is a link that opens the rating page with that
 * score picked; the rating is saved only when they press Submit there (so a mail
 * scanner opening links can't rate). Pure — unit tested.
 */
/** Same address as TECH_BCC in lib/email/ticket.ts (not imported: that module imports this one). */
import { BRAND_GREEN, emailLogoHtml } from "@/lib/brand";

const TECH_BCC = "tech@atlasuniversity.edu.in";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export const SCORE_LABELS: Record<number, string> = {
  1: "Very poor",
  2: "Poor",
  3: "Okay",
  4: "Good",
  5: "Excellent",
};

/** `${base}/rate/${token}?s=N` */
export function ratingLink(base: string, token: string, score?: number): string {
  return `${base.replace(/\/$/, "")}/rate/${token}${score ? `?s=${score}` : ""}`;
}

/** The block with five score buttons, for any e-mail. */
export function ratingBlockHtml(link: (score: number) => string): string {
  const cells = [1, 2, 3, 4, 5]
    .map(
      (n) =>
        `<td style="padding:0 4px"><a href="${esc(link(n))}" style="display:inline-block;width:52px;padding:9px 0;border-radius:8px;border:1px solid #d1d5db;background:#ffffff;color:#111827;text-decoration:none;text-align:center;font-size:16px;font-weight:700">${n}<div style="font-size:9px;font-weight:500;color:#6b7280">${esc(SCORE_LABELS[n])}</div></a></td>`,
    )
    .join("");
  return `<div style="margin-top:20px;padding:16px;border:1px solid #bbf7d0;border-radius:10px;background:#f0fdf4">
  <div style="color:#111827;font-size:14px;font-weight:700">How did we do?</div>
  <div style="margin:4px 0 12px;color:#4b5563;font-size:13px">Rate how this was handled, from 1 (very poor) to 5 (excellent). It takes one click and helps the Tech Team improve.</div>
  <table role="presentation" cellpadding="0" cellspacing="0"><tr>${cells}</tr></table>
</div>`;
}

export function ratingBlockText(link: (score: number) => string): string {
  return ["How did we do? Rate from 1 (very poor) to 5 (excellent):", ...[1, 2, 3, 4, 5].map((n) => `  ${n} – ${SCORE_LABELS[n]}: ${link(n)}`)].join("\n");
}

export interface RatingMailInput {
  name: string;
  title: string;
  ref: string;
  portal: string;
  resolvedBy: string;
  link: (score: number) => string;
}

/** A stand-alone rating request for a ticket resolved in another portal. */
export function renderRatingEmail(input: RatingMailInput): { subject: string; html: string; text: string } {
  const title = input.title.slice(0, 140);
  const subject = `How did we do? ${input.ref ? `${input.ref} — ` : ""}${title}`.slice(0, 180);
  const first = esc(input.name.split(" ")[0] || input.name || "there");
  const by = input.resolvedBy ? ` by <strong>${esc(input.resolvedBy)}</strong>` : "";
  const intro = `Your ${esc(input.portal)} ticket <strong>${esc(input.ref ? `${input.ref} — ${title}` : title)}</strong> has been resolved${by}.`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef1f4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f4;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden">
<tr><td style="background:${BRAND_GREEN};background-image:linear-gradient(135deg,${BRAND_GREEN},#158a6a);padding:22px 24px">
  ${emailLogoHtml()}
  <div style="margin-top:12px;color:#ffffff;font-size:15px"><strong>ATLAS</strong> SkillTech University · Tech Team</div>
  <div style="margin-top:10px;color:#ffffff;font-size:22px;font-weight:700;line-height:1.3">Your ticket is resolved</div>
</td></tr>
<tr><td style="padding:24px">
  <p style="margin:0 0 12px;color:#111827;font-size:14px">Dear ${first},</p>
  <p style="margin:0;color:#374151;font-size:14px;line-height:1.55">${intro}</p>
  ${ratingBlockHtml(input.link)}
  <p style="margin:18px 0 0;color:#9ca3af;font-size:12px">If the problem is not solved, reply to the ticket in ${esc(input.portal)} and it will be reopened. No rating is needed if you're happy — an unrated ticket counts as resolved.</p>
</td></tr>
<tr><td style="padding:14px 24px;background:#f3f4f6;color:#9ca3af;font-size:11px">ATLAS TechTrack · Tech Team, ATLAS SkillTech University · Questions? Write to ${TECH_BCC}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    `Dear ${input.name || "there"},`,
    "",
    intro.replace(/<[^>]+>/g, ""),
    "",
    ratingBlockText(input.link),
    "",
    `If the problem is not solved, reply to the ticket in ${input.portal} and it will be reopened.`,
  ].join("\n");
  return { subject, html, text };
}
