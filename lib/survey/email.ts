/** The survey invitation e-mail. Pure — unit tested. */
import { TEXT_FOOTER, emailDocument, emailFooterHtml, emailHeaderHtml, esc } from "@/lib/email/shell";
import type { SurveyDef } from "./def";

export function renderSurveyInvite(def: SurveyDef, p: { name: string; link: string; from: string }): { subject: string; html: string; text: string } {
  const subject = `${def.title} — 5 minutes of your time`.slice(0, 180);
  const first = esc(p.name.split(" ")[0] || p.name || "Colleague");
  const portals = def.portals.slice(0, 12).map((x) => `<li style="margin:2px 0">${esc(x)}</li>`).join("");
  const html = emailDocument(
    subject,
    `${emailHeaderHtml({ heading: def.title, audience: "external" })}
<tr><td class="tt-body" style="padding:24px">
  <p style="margin:0 0 12px;color:#111827;font-size:14px">Dear ${first},</p>
  <p style="margin:0 0 12px;color:#374151;font-size:14px;line-height:1.55">${esc(def.intro)}</p>
  <p style="margin:0 0 6px;color:#374151;font-size:13px">The survey covers the portals you use among:</p>
  <ul style="margin:0 0 16px;padding-left:18px;color:#374151;font-size:13px">${portals}</ul>
  <a href="${esc(p.link)}" style="display:inline-block;padding:11px 22px;border-radius:8px;background:#0f766e;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none">Take the survey</a>
  <p style="margin:16px 0 0;color:#9ca3af;font-size:12px">${def.anonymous ? "Your answers are anonymous: your name and e-mail are not recorded." : "This link is personal to you: answering again updates your earlier answers."}</p>
</td></tr>
${emailFooterHtml({ why: `${esc(p.from)} invited you to this survey of the ATLAS portals.` })}`,
  );
  const text = [
    `Dear ${p.name || "Colleague"},`,
    "",
    def.intro,
    "",
    `Portals: ${def.portals.join(", ")}`,
    "",
    `Take the survey: ${p.link}`,
    "",
    TEXT_FOOTER,
  ].join("\n");
  return { subject, html, text };
}
