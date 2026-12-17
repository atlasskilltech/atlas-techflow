/**
 * Google Calendar, read-only, through a service account with domain-wide
 * delegation. SERVER-ONLY.
 *
 * The service account acts as the signed-in person (JWT `sub` = their e-mail),
 * so each person sees exactly their own calendar and nobody has to press
 * "Allow". A Google Workspace super admin grants the service account's client
 * id the scope below once (Admin console → Security → API controls →
 * Domain-wide delegation).
 *
 *   GOOGLE_SERVICE_ACCOUNT_JSON — the service account's JSON key, as is or base64
 *   GOOGLE_ALLOWED_DOMAIN       — optional; only these e-mails are looked up
 */
import { createSign } from "node:crypto";

export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.readonly";
const DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token";
const EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

interface ServiceAccount {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  /** ISO date-time, or YYYY-MM-DD for an all-day event. */
  start: string;
  end: string;
  allDay: boolean;
  location?: string;
  /** Google Meet link, if any. */
  meet?: string;
  /** The event in Google Calendar. */
  link?: string;
}

export class CalendarError extends Error {
  constructor(
    message: string,
    readonly status = 502,
  ) {
    super(message);
  }
}

/** The service account key from the environment, or null when calendar is not set up. */
export function serviceAccount(): ServiceAccount | null {
  const raw = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON ?? "").trim();
  if (!raw) return null;
  const text = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  try {
    const j = JSON.parse(text) as Partial<ServiceAccount>;
    if (!j.client_email || !j.private_key) return null;
    return { client_email: j.client_email, private_key: j.private_key.replace(/\\n/g, "\n"), token_uri: j.token_uri };
  } catch {
    console.error("[calendar] GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON");
    return null;
  }
}

export function calendarConfigured(): boolean {
  return serviceAccount() !== null;
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

/** The signed JWT the token endpoint swaps for an access token acting as `email`. Pure (given `now`). */
export function delegationJwt(sa: ServiceAccount, email: string, now = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({ iss: sa.client_email, sub: email, scope: CALENDAR_SCOPE, aud: sa.token_uri || DEFAULT_TOKEN_URI, iat: now, exp: now + 3600 }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${signer.sign(sa.private_key).toString("base64url")}`;
}

const tokens = new Map<string, { token: string; until: number }>();

async function accessToken(sa: ServiceAccount, email: string): Promise<string> {
  const hit = tokens.get(email);
  if (hit && hit.until > Date.now()) return hit.token;
  const res = await fetch(sa.token_uri || DEFAULT_TOKEN_URI, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: delegationJwt(sa, email) }),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !data.access_token) {
    console.error(`[calendar] token for ${email} refused: ${data.error ?? res.status} ${data.error_description ?? ""}`);
    // unauthorized_client = the Workspace admin hasn't granted the scope yet
    throw new CalendarError(
      data.error === "unauthorized_client"
        ? "Calendar access isn't approved yet in Google Admin (domain-wide delegation)."
        : "Google didn't let TechTrack read this calendar.",
    );
  }
  tokens.set(email, { token: data.access_token, until: Date.now() + Math.max(60, (data.expires_in ?? 3600) - 300) * 1000 });
  return data.access_token;
}

interface RawEvent {
  id?: string;
  status?: string;
  summary?: string;
  location?: string;
  htmlLink?: string;
  hangoutLink?: string;
  start?: { date?: string; dateTime?: string };
  end?: { date?: string; dateTime?: string };
  attendees?: { self?: boolean; responseStatus?: string }[];
}

/** Google's events → ours: cancelled ones and ones the person declined are left out. Pure. */
export function toEvents(items: RawEvent[]): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  for (const e of items) {
    if (!e.id || e.status === "cancelled") continue;
    if (e.attendees?.some((a) => a.self && a.responseStatus === "declined")) continue;
    const start = e.start?.dateTime ?? e.start?.date;
    const end = e.end?.dateTime ?? e.end?.date ?? start;
    if (!start || !end) continue;
    out.push({
      id: e.id,
      title: (e.summary ?? "").trim() || "(No title)",
      start,
      end,
      allDay: !e.start?.dateTime,
      ...(e.location ? { location: e.location } : {}),
      ...(e.hangoutLink ? { meet: e.hangoutLink } : {}),
      ...(e.htmlLink ? { link: e.htmlLink } : {}),
    });
  }
  return out;
}

/** May this e-mail be looked up? (Only the organisation's own accounts.) */
export function calendarAllowed(email: string): boolean {
  const domain = (process.env.GOOGLE_ALLOWED_DOMAIN ?? "").trim().toLowerCase();
  const e = email.trim().toLowerCase();
  return !!e && (!domain || e.endsWith(`@${domain}`));
}

/** `email`'s own events from `from` to `to`, in start order. */
export async function listEvents(email: string, from: Date, to: Date): Promise<CalendarEvent[]> {
  const sa = serviceAccount();
  if (!sa) throw new CalendarError("Google Calendar isn't set up on this server.", 503);
  if (!calendarAllowed(email)) throw new CalendarError("Only university accounts have a calendar here.", 403);
  const token = await accessToken(sa, email);
  const url = new URL(EVENTS_URL);
  url.search = new URLSearchParams({
    timeMin: from.toISOString(),
    timeMax: to.toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "100",
  }).toString();
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" });
  if (res.status === 401) tokens.delete(email);
  const data = (await res.json().catch(() => ({}))) as { items?: RawEvent[]; error?: { message?: string } };
  if (!res.ok) {
    console.error(`[calendar] events for ${email}: ${res.status} ${data.error?.message ?? ""}`);
    throw new CalendarError("Your calendar couldn't be read just now.");
  }
  return toEvents(data.items ?? []);
}
