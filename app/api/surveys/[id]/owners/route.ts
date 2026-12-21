/**
 * Portal owners of a survey (Managers and Admins).
 *   GET  /api/surveys/[id]/owners?email=   the person HRMS holds under that e-mail
 *                                          (name, department, designation), to add as an owner
 *   GET  /api/surveys/[id]/owners?department=&name=   the same, picked from a department's people
 *   POST /api/surveys/[id]/owners { emails?: string[] }
 *        e-mails each owner their personal link, from the Tech mailbox: the
 *        owners named, else every owner who hasn't answered yet. The survey must be open.
 */
import type { NextRequest } from "next/server";
import { emailsOf, getHrDirectory, personByEmail } from "@/lib/hr/directory";
import { sendMail } from "@/lib/email/sendgrid";
import { ownerList } from "@/lib/survey/def";
import { managedSurvey } from "@/lib/survey/access";
import { renderOwnerInvite } from "@/lib/survey/email";
import { listResponses } from "@/lib/survey/store";
import { answeredBy, surveyLink, surveyToken } from "@/lib/survey/token";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const json = (body: unknown, status = 200) => Response.json(body, { status });
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const g = await managedSurvey(id);
  if ("error" in g) return g.error;
  const q = req.nextUrl.searchParams;
  const name = (q.get("name") ?? "").trim();
  const department = (q.get("department") ?? "").trim();
  let email = (q.get("email") ?? "").trim().toLowerCase();
  if (!name && !EMAIL.test(email)) return json({ error: "Type a full e-mail address." }, 400);
  const dir = await getHrDirectory().catch(() => null);
  if (!dir) return json({ error: "HRMS can't be read right now, so the owner can't be checked. Try again in a minute." }, 503);
  if (name) {
    const hit = emailsOf(dir, [name], department ? [department] : [])[0];
    if (!hit) return json({ error: `HRMS has no e-mail for ${name}. Type their e-mail instead.` }, 404);
    email = hit.email;
    const inDept = (dir.people[department] ?? []).find((x) => x.name === name);
    if (inDept) return json({ owner: { email, name, department, designation: inDept.designation ?? "" } });
  }
  const p = personByEmail(dir, email);
  if (!p) return json({ error: `${email} isn't in HRMS. Check the address (use the official one).` }, 404);
  return json({ owner: { email, name: p.name, department: p.department, designation: p.designation } });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const g = await managedSurvey(id);
  if ("error" in g) return g.error;
  const def = g.row.def;
  if (def.status !== "open") return json({ error: "Open the survey before e-mailing the portal owners." }, 400);
  const owners = ownerList(def);
  if (!owners.length) return json({ error: "No portal owners yet. Add them in Build, next to each portal." }, 400);
  const body = (await req.json().catch(() => null)) as { emails?: unknown } | null;
  const named = Array.isArray(body?.emails) ? new Set(body.emails.map((e) => String(e).trim().toLowerCase())) : null;

  let responses: Awaited<ReturnType<typeof listResponses>> = [];
  try {
    responses = await listResponses(id);
  } catch {
    /* treat as nobody answered */
  }
  const answered = answeredBy(id, responses, owners.map((o) => o.email));
  const to = named ? owners.filter((o) => named.has(o.email)) : owners.filter((o) => !answered.has(o.email));
  if (!to.length) return json({ sent: 0, failed: 0, failedEmails: [], skipped: owners.length, note: "Every portal owner has already answered." });

  const base = (process.env.APP_URL ?? "").trim() || req.nextUrl.origin;
  let sent = 0;
  const failed: string[] = [];
  for (const o of to) {
    // an owner's link always names them, even in an anonymous survey: it limits them to their own portals
    const mail = renderOwnerInvite(def, { name: o.name, portals: o.portals, link: surveyLink(base, surveyToken(id, o.email)) });
    const res = await sendMail({ to: o.email, subject: mail.subject, html: mail.html, text: mail.text, fromName: "ATLAS Tech Team", kind: "system" }).catch(() => ({ sent: false }));
    if (res.sent) sent += 1;
    else failed.push(o.email);
  }
  return json({ sent, failed: failed.length, failedEmails: failed.slice(0, 20), skipped: owners.length - to.length });
}
