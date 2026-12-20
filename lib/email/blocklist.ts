/**
 * The ATLAS email block list (Email Log & Block List contract v1). SERVER-ONLY.
 *
 * IntelligenceOS owns the list and pushes it here (POST /agent-api/email-blocklist);
 * it REPLACES what TechTrack holds. Stored as DATA in agent_settings_techtrack
 * (key "email_blocklist"), read through a small cache (≤ 60 s) and set in memory at
 * once on a push. A blocked address receives NO email from TechTrack — agent,
 * system or external — and is removed from to / cc / bcc, Tech copies included.
 * Reads fail OPEN: a read error sends normally.
 */
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { putSetting } from "@/lib/agent/settings-store";

export const BLOCKLIST_KEY = "email_blocklist";
const CACHE_MS = 60_000;
const MAX_ENTRIES = 5000;

export interface BlockedEntry {
  email: string;
  reason: string;
  by: string;
  at: string;
}
export interface Blocklist {
  version: string | null;
  blocked: BlockedEntry[];
}

const EMPTY: Blocklist = { version: null, blocked: [] };

/** The bare, lower-case address of "Name <a@b.c>" / " A@B.C ". Pure. */
export function bareAddress(v: unknown): string {
  const s = String(v ?? "").trim();
  const m = s.match(/<([^<>]+)>\s*$/);
  return (m ? m[1] : s).trim().toLowerCase();
}

const looksLikeEmail = (s: string) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s);
const str = (v: unknown, n: number) => (v == null ? "" : String(v)).slice(0, n);

/** A pushed body, cleaned: valid addresses only, de-duplicated, bounded. Pure. */
export function normalizeBlocklist(body: unknown): Blocklist | null {
  if (!body || typeof body !== "object") return null;
  const b = body as { version?: unknown; blocked?: unknown };
  if (!Array.isArray(b.blocked)) return null;
  const seen = new Set<string>();
  const blocked: BlockedEntry[] = [];
  for (const e of b.blocked) {
    const raw = typeof e === "string" ? { email: e } : (e as Partial<BlockedEntry> | null);
    const email = bareAddress(raw?.email);
    if (!email || !looksLikeEmail(email) || seen.has(email)) continue;
    seen.add(email);
    blocked.push({ email, reason: str(raw?.reason, 300), by: str(raw?.by, 255), at: str(raw?.at, 40) });
    if (blocked.length >= MAX_ENTRIES) break;
  }
  return { version: str(b.version, 40) || new Date().toISOString(), blocked };
}

/**
 * Split the recipients against a blocked set. Pure.
 * Returns what may still be sent (lower-case, de-duplicated) and what was removed.
 */
export function applyBlocklist(
  rcpt: { to: string[]; cc?: string[]; bcc?: string[] },
  blocked: Set<string>,
): { to: string[]; cc: string[]; bcc: string[]; blocked: string[] } {
  const removed = new Set<string>();
  const clean = (list: string[] | undefined) => {
    const out: string[] = [];
    for (const a of list ?? []) {
      const e = bareAddress(a);
      if (!e) continue;
      if (blocked.has(e)) removed.add(e);
      else if (!out.includes(e)) out.push(e);
    }
    return out;
  };
  return { to: clean(rcpt.to), cc: clean(rcpt.cc), bcc: clean(rcpt.bcc), blocked: [...removed] };
}

let cache: { at: number; list: Blocklist; set: Set<string> } | null = null;
const setOf = (l: Blocklist) => new Set(l.blocked.map((e) => e.email));

/** The blocked addresses (cached). A read failure answers the last known list, else none. */
export async function blockedSet(now = Date.now()): Promise<Set<string>> {
  if (cache && now - cache.at < CACHE_MS) return cache.set;
  try {
    await ensureSchema();
    const [rows] = await getPool().query<RowDataPacket[]>("SELECT value FROM agent_settings_techtrack WHERE setting_key = ? LIMIT 1", [BLOCKLIST_KEY]);
    const list = rows.length ? (normalizeBlocklist(JSON.parse(String(rows[0].value))) ?? EMPTY) : EMPTY;
    cache = { at: now, list, set: setOf(list) };
    return cache.set;
  } catch (err) {
    console.warn("[email:blocklist] read failed — sending normally", err instanceof Error ? err.message : err);
    // keep a pushed list in force; try the store again in a minute
    if (cache) cache.at = now;
    return cache?.set ?? new Set();
  }
}

/** Replace the list (IntelligenceOS push). In memory at once, then stored. */
export async function replaceBlocklist(list: Blocklist, by: string | null): Promise<number> {
  cache = { at: Date.now(), list, set: setOf(list) };
  await putSetting(BLOCKLIST_KEY, list, by ? by.slice(0, 255) : "intelligenceos");
  return list.blocked.length;
}

/** For tests: forget the cache. */
export function _resetBlocklistCache() {
  cache = null;
}
