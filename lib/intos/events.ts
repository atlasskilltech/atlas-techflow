/**
 * Signed events from TechTrack to IntelligenceOS. SERVER-ONLY.
 *
 * IntelligenceOS registers itself with POST /agent-api/connect (the manifest's
 * `events.register`), giving { callbackUrl, webhookSecret }. Stored in
 * agent_settings_techtrack (key "intos_events"), the secret encrypted.
 * Every event is the envelope { id, event, at, occurredAt, portal, data }, POSTed
 * to the callback with  x-atlas-signature: sha256=<hex HMAC-SHA256 of the raw body>.
 *
 * email.sent (Email Log & Block List contract v1): every e-mail TechTrack sends is
 * buffered in memory and flushed DETACHED every ~30 s or at 50 items (≤ 200 per
 * event). Never blocks or fails a send; dropped with a console warning when
 * IntelligenceOS is not connected or the post fails. No bodies, no attachments.
 *
 * action.proposed / action.decided (Approvals, AGENT_API_SPEC §2d): sent one by one, detached,
 * by lib/agent/proposal-events.ts when a mission's change starts waiting for TARA's owner and when
 * it is approved, rejected, expired or done — wherever it was decided.
 */
import { createHmac, randomUUID } from "node:crypto";
import { getSetting, putSetting } from "@/lib/agent/settings-store";
import { decryptSecret, encryptSecret } from "@/lib/sync/connections";

export const EVENTS = ["email.sent", "action.proposed", "action.decided"] as const;
export type EventName = (typeof EVENTS)[number];
export const PORTAL = "techtrack";
const KEY = "intos_events";

export interface EmailLogItem {
  id: string;
  at: string;
  subject: string;
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  blocked: string[];
  kind: "agent" | "system" | "external";
  agent: string | null;
  status: "sent" | "failed" | "blocked";
  error: string | null;
}

interface Stored {
  callbackUrl: string;
  secretBox: string;
  platformName?: string;
  at: string;
}

export function signBody(secret: string, raw: string): string {
  return "sha256=" + createHmac("sha256", secret).update(raw).digest("hex");
}

/** The callback URL, if usable: http(s) only. Pure. */
export function cleanCallback(v: unknown): string | null {
  try {
    const u = new URL(String(v ?? "").trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

let conn: { at: number; value: { url: string; secret: string } | null } | null = null;
const CONN_MS = 60_000;

async function connection(): Promise<{ url: string; secret: string } | null> {
  if (conn && Date.now() - conn.at < CONN_MS) return conn.value;
  const s = await getSetting<Stored>(KEY);
  const secret = s ? decryptSecret(s.secretBox) : "";
  const value = s?.callbackUrl && secret ? { url: s.callbackUrl, secret } : null;
  conn = { at: Date.now(), value };
  return value;
}

/** Save IntelligenceOS's callback (POST /agent-api/connect). */
export async function saveConnection(input: { callbackUrl: unknown; webhookSecret: unknown; platformName?: unknown }, by: string) {
  const url = cleanCallback(input.callbackUrl);
  const secret = String(input.webhookSecret ?? "").trim();
  if (!url) return { ok: false as const, error: "callbackUrl must be an http(s) URL." };
  if (secret.length < 16) return { ok: false as const, error: "webhookSecret is missing or too short." };
  const stored: Stored = {
    callbackUrl: url,
    secretBox: encryptSecret(secret),
    platformName: String(input.platformName ?? "").slice(0, 80),
    at: new Date().toISOString(),
  };
  await putSetting(KEY, stored, by.slice(0, 255));
  conn = { at: Date.now(), value: { url, secret } };
  return { ok: true as const };
}

/** Build one signed envelope. Pure (apart from the id / clock defaults). */
export function envelope(event: EventName, data: unknown, secret: string, opts: { id?: string; at?: string } = {}) {
  const at = opts.at ?? new Date().toISOString();
  const raw = JSON.stringify({ id: opts.id ?? randomUUID(), event, at, occurredAt: at, portal: PORTAL, data });
  return { raw, signature: signBody(secret, raw), at };
}

/** POST one event. Never throws; false when not connected or it failed. */
export async function emit(event: EventName, data: unknown): Promise<boolean> {
  try {
    const c = await connection();
    if (!c) return false;
    const { raw, signature, at } = envelope(event, data, c.secret);
    const res = await fetch(c.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-atlas-signature": signature, "x-atlas-timestamp": at, "User-Agent": "ATLAS-TechTrack/1" },
      body: raw,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      console.warn(`[intos:events] ${event} answered HTTP ${res.status}`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn(`[intos:events] ${event} not delivered`, err instanceof Error ? err.message : err);
    return false;
  }
}

// --- email.sent buffer ------------------------------------------------------
export const FLUSH_MS = 30_000;
export const FLUSH_AT = 50;
export const MAX_PER_EVENT = 200;
const MAX_BUFFER = 2000;

let buffer: EmailLogItem[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

/** Queue one email.sent row. Detached: never throws, never awaits the network. */
export function logEmail(item: EmailLogItem): void {
  try {
    buffer.push({ ...item, subject: String(item.subject ?? "").slice(0, 300) });
    if (buffer.length > MAX_BUFFER) buffer = buffer.slice(-MAX_BUFFER);
    if (buffer.length >= FLUSH_AT) void flushEmails();
    else if (!timer) {
      timer = setTimeout(() => void flushEmails(), FLUSH_MS);
      timer.unref?.();
    }
  } catch {
    /* the log must never cost a send */
  }
}

/** Send what is buffered (≤ 200 per event). Never throws. */
export async function flushEmails(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  while (buffer.length) {
    const batch = buffer.splice(0, MAX_PER_EVENT);
    const ok = await emit("email.sent", { emails: batch });
    if (!ok) {
      console.warn(`[intos:events] dropped ${batch.length + buffer.length} email.sent row(s) — IntelligenceOS not connected or unreachable`);
      buffer = [];
      return;
    }
  }
}

/** For tests. */
export function _resetEvents() {
  buffer = [];
  conn = null;
  if (timer) clearTimeout(timer);
  timer = null;
}
export const _bufferSize = () => buffer.length;
