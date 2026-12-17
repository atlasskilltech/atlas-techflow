/**
 * Read a portal's tickets through its connector API (the same kind of API
 * IntelligenceOS uses), instead of its database. SERVER-ONLY. GET only.
 *
 * TechTrack ticket feed contract (v1), implemented by each portal:
 *
 *   GET {baseUrl}/techtrack/tickets?since=<ISO>&cursor=<opaque>&limit=<n>
 *   Authorization: Bearer <the portal's connector API key>
 *
 *   200 → { ..., data: { items: TicketDTO[], nextCursor: string|null, more: boolean } }
 *
 *   TicketDTO = { id, ref, title, type, category, priority, status,
 *                 createdAt, updatedAt, resolvedAt, dueAt, reopenCount, csat,
 *                 requester, requesterDept, url,
 *                 people: [{ email, name, role: assignee|replied|resolved, at }] }
 *
 * Items are ordered oldest-change first; `nextCursor` is passed back as is.
 */
import type { SourceResult, SyncItem, SyncPerson, SyncRole, SyncSource } from "../types";
import { BATCH } from "./tickets-mysql";
import { toDateOrNull } from "./portal-db";
import { normStatus } from "../map";

const ROLES = new Set<SyncRole>(["assignee", "replied", "resolved", "author"]);

interface TicketDTO {
  id?: unknown;
  ref?: unknown;
  title?: unknown;
  type?: unknown;
  category?: unknown;
  priority?: unknown;
  status?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  resolvedAt?: unknown;
  dueAt?: unknown;
  reopenCount?: unknown;
  csat?: unknown;
  requester?: unknown;
  requesterDept?: unknown;
  requesterEmail?: unknown;
  url?: unknown;
  people?: unknown;
  techtrackId?: unknown;
  origin?: unknown;
}

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/** One API ticket → SyncItem (defensive: the portal is another codebase). */
export function fromDto(source: string, t: TicketDTO): SyncItem | null {
  const id = s(t.id);
  if (!id) return null;
  const people: SyncPerson[] = [];
  if (Array.isArray(t.people)) {
    for (const p of t.people as Record<string, unknown>[]) {
      const role = s(p?.role) as SyncRole;
      if (!ROLES.has(role)) continue;
      people.push({ email: s(p.email) || null, name: s(p.name) || null, role, at: toDateOrNull(p.at) });
    }
  }
  const url = s(t.url);
  const csat = Number(t.csat);
  return {
    source,
    kind: "ticket",
    externalId: id.slice(0, 100),
    ref: (s(t.ref) || `#${id}`).slice(0, 120),
    title: s(t.title).slice(0, 500),
    itemType: s(t.type) || null,
    category: s(t.category) || null,
    priority: s(t.priority) || null,
    status: normStatus(t.status),
    createdAt: toDateOrNull(t.createdAt),
    updatedAt: toDateOrNull(t.updatedAt) ?? toDateOrNull(t.createdAt),
    resolvedAt: toDateOrNull(t.resolvedAt),
    dueAt: toDateOrNull(t.dueAt),
    reopenCount: Number(t.reopenCount) || 0,
    csat: Number.isFinite(csat) && csat > 0 ? csat : null,
    requester: s(t.requester) || null,
    requesterDept: s(t.requesterDept) || null,
    requesterEmail: s(t.requesterEmail) || null,
    url: /^https?:\/\//i.test(url) ? url : null,
    people,
    techtrackId: s(t.techtrackId) || null,
  };
}

export async function fetchFeed(
  source: string,
  baseUrl: string,
  key: string,
  cursor: string | null,
  since: Date,
  limit = BATCH,
): Promise<SourceResult> {
  const q = new URLSearchParams({ since: since.toISOString(), limit: String(limit) });
  if (cursor) q.set("cursor", cursor);
  const res = await fetch(`${baseUrl}/techtrack/tickets?${q}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${key}`, Accept: "application/json", "User-Agent": "atlas-techtrack-sync" },
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    const msg = s((body?.message as string) ?? (body?.error as string) ?? "");
    throw new Error(`${res.status === 401 || res.status === 403 ? "API key refused" : `HTTP ${res.status}`}${msg ? `: ${msg}` : ""}`);
  }
  const data = (body?.data as Record<string, unknown>) ?? body ?? {};
  const raw = Array.isArray(data.items) ? (data.items as TicketDTO[]) : null;
  if (!raw) throw new Error("Unexpected response — is this the TechTrack ticket feed address?");
  const items = raw.map((t) => fromDto(source, t)).filter((x): x is SyncItem => x !== null);
  const next = s(data.nextCursor) || null;
  return { items, cursor: next, more: Boolean(data.more) && Boolean(next) };
}

export function isCursorRejected(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /^HTTP 4(00|10|22)\b/.test(msg) && /cursor/i.test(msg);
}

/** A portal source that reads through its connector API with a saved connection. */
export function apiSource(id: string, label: string, baseUrl: string, key: string): SyncSource {
  return {
    id,
    label,
    stateKey: `api:${id}`,
    mode: "api",
    configured: () => Boolean(baseUrl && key),
    fetch: async (cursor, since) => {
      try {
        return await fetchFeed(id, baseUrl, key, cursor, since);
      } catch (err) {
        // The portal no longer accepts the cursor we saved (its format changed or it
        // expired): start again from the sync start date. Re-reading is safe — records
        // are keyed by ticket id, so nothing is duplicated.
        if (cursor && isCursorRejected(err)) return fetchFeed(id, baseUrl, key, null, since);
        throw err;
      }
    },
  };
}
