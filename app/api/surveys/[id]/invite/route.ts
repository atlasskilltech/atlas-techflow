/**
 * POST /api/surveys/[id]/invite { departments?: string[], emails?: string[] }
 * E-mails a personal survey link to everyone in the chosen HRMS departments and
 * to the addresses typed in. The survey must be open.
 */
import type { NextRequest } from "next/server";
import { getHrDirectory } from "@/lib/hr/directory";
import { sendMail } from "@/lib/email/sendgrid";
import { managedSurvey } from "@/lib/survey/access";
import { renderSurveyInvite } from "@/lib/survey/email";
import { surveyLink, surveyToken } from "@/lib/survey/token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const json = (body: unknown, status = 200) => Response.json(body, { status });
const MAX_INVITES = 1000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const g = await managedSurvey(id);
  if ("error" in g) return g.error;
  const def = g.row.def;
  if (def.status !== "open") return json({ error: "Open the survey before sending invitations." }, 400);
  const body = (await req.json().catch(() => null)) as { departments?: unknown; emails?: unknown } | null;
  const depts = Array.isArray(body?.departments) ? body.departments.map(String) : [];
  const typed = Array.isArray(body?.emails) ? body.emails.map((e) => String(e).trim().toLowerCase()).filter((e) => EMAIL.test(e)) : [];

  const people = new Map<string, string>(); // email → name
  if (depts.length) {
    const dir = await getHrDirectory().catch(() => null);
    if (!dir) return json({ error: "HRMS could not be read, so departments can't be used. Type the e-mail addresses instead." }, 503);
    for (const d of depts) for (const p of dir.people[d] ?? []) if (p.email && EMAIL.test(p.email)) people.set(p.email.toLowerCase(), p.name);
  }
  for (const e of typed) if (!people.has(e)) people.set(e, "");
  if (!people.size) return json({ error: "Choose a department or type at least one e-mail address." }, 400);
  if (people.size > MAX_INVITES) return json({ error: `That is ${people.size} people; send at most ${MAX_INVITES} at a time.` }, 400);

  const base = (process.env.APP_URL ?? "").trim() || req.nextUrl.origin;
  let sent = 0;
  const failed: string[] = [];
  for (const [email, name] of people) {
    const mail = renderSurveyInvite(def, { name, link: surveyLink(base, surveyToken(id, def.anonymous ? "" : email)), from: g.me.name || "The Tech Team" });
    const res = await sendMail({ to: email, subject: mail.subject, html: mail.html, text: mail.text, kind: "system" }).catch(() => ({ sent: false }));
    if (res.sent) sent += 1;
    else failed.push(email);
  }
  return json({ sent, failed: failed.length, failedEmails: failed.slice(0, 20) });
}
