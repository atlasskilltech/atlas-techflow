/**
 * Signed survey links (/survey/<token>). A token names the survey and, for an
 * e-mailed invitation, the person invited (so their second answer replaces the
 * first). Signed with AUTH_SECRET (HMAC-SHA256); whether the survey still takes
 * answers is decided by its status, not the link. SERVER-ONLY.
 */
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { authSecret } from "@/lib/auth/secret";

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

function sign(payload: string, secret: string): string {
  return createHmac("sha256", `techtrack-survey:${secret}`).update(payload).digest("base64url").slice(0, 32);
}

/** The link token: the open link (anyone), or one person's invitation. */
export function surveyToken(surveyId: string, email = "", secret: string = authSecret()): string {
  const payload = b64(JSON.stringify([surveyId, email.toLowerCase()]));
  return `${payload}.${sign(payload, secret)}`;
}

export function verifySurveyToken(token: string, secret: string = authSecret()): { surveyId: string; email: string } | null {
  const [payload, sig] = String(token ?? "").split(".");
  if (!payload || !sig) return null;
  const want = Buffer.from(sign(payload, secret));
  const got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const [surveyId, email] = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as [string, string];
    if (typeof surveyId !== "string" || !surveyId || typeof email !== "string") return null;
    return { surveyId, email };
  } catch {
    return null;
  }
}

/** The response id for an invited person: the same every time, so answering again replaces. */
export function inviteResponseId(surveyId: string, email: string): string {
  return `inv_${createHash("sha256").update(`${surveyId}:${email.toLowerCase()}`).digest("hex").slice(0, 24)}`;
}

export function surveyLink(base: string, token: string): string {
  return `${base.replace(/\/$/, "")}/survey/${token}`;
}

/** Which of these people have answered: by their invitation's response id, or the e-mail they gave. */
export function answeredBy(surveyId: string, responses: { id: string; respondent: { email: string } }[], emails: string[]): Set<string> {
  const ids = new Set(responses.map((r) => r.id));
  const given = new Set(responses.map((r) => r.respondent.email.toLowerCase()).filter(Boolean));
  return new Set(emails.map((e) => e.toLowerCase()).filter((e) => given.has(e) || ids.has(inviteResponseId(surveyId, e))));
}
