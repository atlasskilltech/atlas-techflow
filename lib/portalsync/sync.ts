/**
 * TechTrack ⇄ portal ticket sync (contract v2, docs/TECHTRACK_PORTAL_SYNC.md). SERVER-ONLY.
 *
 *   TechTrack → portal  pushRecord(): after a Work Item linked to a portal (or naming a
 *     connected portal as its Platform) is added / changed / commented, POST
 *     {base}/techtrack/tickets/upsert with the connector key. A failed push leaves the
 *     link "failed" and the retry loop (startPortalSyncLoop) sends it again; the same loop
 *     sends old Work Items whose platform is connected (backfill).
 *   portal → TechTrack  applyInbound(): the portal's signed webhook
 *     (POST /api/inbound/portal/[source]) and the v1 feed (lib/sync) bring its changes.
 *
 * Loop guard: what arrives from a portal is written straight to the store, never pushed back.
 * Only the "internal" (Software Development) workspace syncs with portals.
 */
import { randomBytes } from "node:crypto";
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { getRecord, listRoster, writeRecord } from "@/lib/db/workspace";
import { resolveConfig } from "@/lib/db/team-types";
import type { LogRecord, LogValue, Member, StatusFlow } from "@/lib/types";
import { decryptSecret, encryptSecret, loadConnections } from "@/lib/sync/connections";
import { listForRecord, getAttachment } from "@/lib/attachments/store";
import { addComment, commentByKey, listComments } from "@/lib/procurement/comments";
import { SYNC_WORKSPACE } from "@/lib/sync/map";
import { splitMulti } from "@/lib/log/multi";
import {
  PORTAL_LABELS,
  PORTAL_SOURCES,
  WORK_ITEMS,
  inboundAttachments,
  inboundComments,
  isPortalSource,
  linksOf,
  parseJsonObj,
  patchFromTicket,
  portalsOfRecord,
  syncedTicketOf,
  targetsOf,
  toTicketIn,
  withLink,
  type Person,
  type PortalSource,
  type TicketIn,
  type TicketOut,
} from "./map";

export const PORTAL_WORKSPACE = SYNC_WORKSPACE;
/** Total file bytes sent to one portal in one push (the rest go on the next one). */
const MAX_PUSH_BYTES = 20 * 1024 * 1024;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

// ── Connections ─────────────────────────────────────────────────────────

/** Portals with an enabled API connection (address + key). */
export async function connectedPortals(): Promise<Map<PortalSource, { baseUrl: string; key: string }>> {
  const conns = await loadConnections().catch(() => new Map());
  const out = new Map<PortalSource, { baseUrl: string; key: string }>();
  for (const s of PORTAL_SOURCES) {
    const c = conns.get(s);
    if (c?.enabled && c.baseUrl && c.secret) out.set(s, { baseUrl: c.baseUrl, key: c.secret });
  }
  return out;
}

export class PortalError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string, readonly body?: Record<string, unknown>) {
    super(message);
  }
}

async function call(
  source: PortalSource,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  timeoutMs = 20_000,
): Promise<Record<string, unknown>> {
  const conn = (await connectedPortals()).get(source);
  if (!conn) throw new PortalError(`${PORTAL_LABELS[source]} is not connected`, 503, "NOT_CONNECTED");
  let res: Response;
  try {
    res = await fetch(`${conn.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${conn.key}`,
        Accept: "application/json",
        "User-Agent": "atlas-techtrack-sync",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new PortalError(`${PORTAL_LABELS[source]} did not answer: ${err instanceof Error ? err.message : String(err)}`, 504, "UNREACHABLE");
  }
  const json = ((await res.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const data = (json.data && typeof json.data === "object" ? json.data : json) as Record<string, unknown>;
  if (!res.ok || json.ok === false || data.ok === false) {
    const code = str(json.code ?? data.code) || undefined;
    const msg = str(json.message ?? data.message ?? json.error ?? data.error) || `${PORTAL_LABELS[source]} answered ${res.status}`;
    throw new PortalError(msg, res.status, code, data);
  }
  return data;
}

// ── Callback registration (portal → TechTrack webhook) ──────────────────

/** TechTrack's own public address (APP_URL), else the one saved at the last registration. */
export function appOrigin(fallback?: string | null): string {
  const env = str(process.env.APP_URL).replace(/\/+$/, "");
  if (env) return env;
  return str(fallback).replace(/\/+$/, "");
}

export async function callbackSecret(source: string): Promise<string> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT secret_enc FROM portal_callbacks_techtrack WHERE source = ?", [source]);
  return rows[0] ? decryptSecret(String(rows[0].secret_enc)) : "";
}

async function callbackRow(source: string): Promise<{ url: string; registeredAt: Date | null; secret: string } | null> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT secret_enc, callback_url, registered_at FROM portal_callbacks_techtrack WHERE source = ?",
    [source],
  );
  if (!rows[0]) return null;
  return { url: String(rows[0].callback_url), registeredAt: rows[0].registered_at ?? null, secret: decryptSecret(String(rows[0].secret_enc)) };
}

/**
 * Tell a portal where to post its ticket changes (and the secret to sign them with).
 * Done when its connection is saved / tested, and before the first push. `force` re-sends.
 */
export async function registerCallback(source: PortalSource, opts: { origin?: string | null; force?: boolean } = {}): Promise<{ ok: boolean; error?: string }> {
  const row = await callbackRow(source).catch(() => null);
  const origin = appOrigin(opts.origin) || (row?.url ? new URL(row.url).origin : "");
  if (!origin) return { ok: false, error: "Set APP_URL so the portals know where to send their changes." };
  const url = `${origin}/api/inbound/portal/${source}`;
  if (!opts.force && row?.registeredAt && row.url === url && row.secret) return { ok: true };
  const secret = row?.secret && row.url === url ? row.secret : randomBytes(32).toString("base64url");
  let error: string | null = null;
  try {
    await call(source, "POST", "/techtrack/connect", { callbackUrl: url, secret });
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }
  await getPool().query(
    `INSERT INTO portal_callbacks_techtrack (source, secret_enc, callback_url, registered_at, last_error) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE secret_enc = VALUES(secret_enc), callback_url = VALUES(callback_url),
       registered_at = VALUES(registered_at), last_error = VALUES(last_error)`,
    [source, encryptSecret(secret), url, error ? null : new Date(), error ? error.slice(0, 500) : null],
  );
  return error ? { ok: false, error } : { ok: true };
}

// ── Pre-check: the creator must have an account on each portal ─────────

export interface MissingAccount {
  source: PortalSource;
  portal: string;
  message: string;
}

/** Of the connected portals a Platform value names, the ones where `email` has no active account. */
export async function checkAccounts(platform: LogValue | undefined, email: string): Promise<MissingAccount[]> {
  const connected = await connectedPortals();
  const out: MissingAccount[] = [];
  for (const s of portalsOfRecord({ platform: platform ?? null })) {
    if (!connected.has(s)) continue;
    try {
      await call(s, "POST", "/techtrack/users/check", { email }, 10_000);
    } catch (err) {
      const e = err as PortalError;
      const portal = PORTAL_LABELS[s];
      const message =
        e.status === 404 || e.code === "USER_NOT_FOUND"
          ? `Your account (${email}) is not in ${portal}. Ask the ${portal} admin to add you, then raise it again.`
          : `${portal} could not be checked right now (${e.message}). Try again in a minute.`;
      out.push({ source: s, portal, message });
    }
  }
  return out;
}

// ── TechTrack → portal ──────────────────────────────────────────────────

async function flowFor(workspace: string): Promise<StatusFlow | undefined> {
  const config = await resolveConfig(workspace);
  return config?.logs.find((l) => l.key === WORK_ITEMS)?.statusFlow;
}

/** Who raised the ticket: the creator saved on the entry, else its first assignee. */
function raisedByOf(rec: LogRecord, roster: Member[]): Person {
  const email = str(rec.createdByEmail).toLowerCase();
  if (email) return { name: str(rec.createdBy) || null, email };
  const first = splitMulti(rec.assignedTo ?? null)[0];
  const m = first ? roster.find((r) => r.name === first) : undefined;
  return { name: m?.name ?? first ?? null, email: str(m?.email).toLowerCase() || null };
}

export function techtrackUrlFor(recordId: string): string | null {
  const base = appOrigin();
  return base ? `${base}/${PORTAL_WORKSPACE}/logs/${WORK_ITEMS}?open=${encodeURIComponent(recordId)}` : null;
}

/** Locks TechTrack holds on portal tickets (this process), so its own pushes pass. */
const g = globalThis as unknown as {
  __portalLocks?: Map<string, { token: string; until: number }>;
  __portalSyncLoop?: ReturnType<typeof setInterval>;
  __portalResync?: ReturnType<typeof setTimeout>;
};
const locks = (g.__portalLocks ??= new Map());
const lockKey = (recordId: string, source: string) => `${recordId}|${source}`;

async function commentsFor(workspace: string, recordId: string, source: PortalSource): Promise<TicketIn["comments"]> {
  const list = await listComments(workspace, recordId).catch(() => []);
  return list
    .filter((c) => !(c.origin === "portal" && c.via === source))
    .map((c) => ({
      key: `techtrack:comment:${c.id}`,
      author: { name: c.authorName, email: c.authorEmail },
      body: c.body,
      createdAt: c.createdAt,
    }));
}

async function attachmentsFor(workspace: string, rec: LogRecord, source: PortalSource): Promise<{ list: TicketIn["attachments"]; ids: string[] }> {
  const sent = parseJsonObj<Record<string, string[]>>(rec.portalAttSent)[source] ?? [];
  const files = (await listForRecord(workspace, rec.id).catch(() => [])).filter((f) => !sent.includes(f.id) && f.size <= MAX_FILE_BYTES);
  const list: TicketIn["attachments"] = [];
  const ids: string[] = [];
  let total = 0;
  for (const f of files) {
    if (total + f.size > MAX_PUSH_BYTES) break;
    const full = await getAttachment(workspace, f.id).catch(() => null);
    if (!full) continue;
    total += f.size;
    list.push({ key: `techtrack:att:${f.id}`, name: f.name, type: f.type, size: f.size, dataBase64: full.data.toString("base64") });
    ids.push(f.id);
  }
  return { list, ids };
}

export interface PushResult {
  source: PortalSource;
  ok: boolean;
  error?: string;
  code?: string;
}

/**
 * Send one entry to every portal it belongs to. Never throws: the outcome is stored on the
 * entry's link ("synced" / "failed" + why). `only` limits it to some portals.
 */
export async function pushRecord(
  workspace: string,
  recordId: string,
  opts: { actor?: Person; only?: PortalSource[] } = {},
): Promise<PushResult[]> {
  if (workspace !== PORTAL_WORKSPACE) return [];
  const connected = await connectedPortals();
  if (!connected.size) return [];
  const found = await getRecord(workspace, recordId);
  if (!found || found.logKey !== WORK_ITEMS) return [];
  const targets = targetsOf(found.record, new Set(connected.keys())).filter((s) => !opts.only || opts.only.includes(s));
  if (!targets.length) return [];
  const roster = await listRoster(workspace);
  const out: PushResult[] = [];
  for (const source of targets) {
    await registerCallback(source).catch(() => undefined);
    const rec = (await getRecord(workspace, recordId))?.record ?? found.record;
    const raisedBy = raisedByOf(rec, roster);
    const actor = opts.actor ?? raisedBy;
    const files = await attachmentsFor(workspace, rec, source);
    const lock = locks.get(lockKey(recordId, source));
    const ticket = toTicketIn(rec, source, {
      roster,
      raisedBy,
      actor,
      techtrackUrl: techtrackUrlFor(recordId),
      lockToken: lock && lock.until > Date.now() ? lock.token : null,
      comments: await commentsFor(workspace, recordId, source),
      attachments: files.list,
    });
    let result: PushResult;
    let answer: TicketOut | null = null;
    try {
      if (!ticket.portalTicketId && ticket.origin === "techtrack" && !raisedBy.email) {
        throw new PortalError("Nobody to raise it as — the entry has no creator or assignee with an e-mail.", 400, "NO_CREATOR");
      }
      const data = await call(source, "POST", "/techtrack/tickets/upsert", ticket, 60_000);
      answer = (data.ticket ?? null) as TicketOut | null;
      result = { source, ok: true };
    } catch (err) {
      const e = err as PortalError;
      result = { source, ok: false, error: e.message, code: e.code };
      if (e.status === 409 && e.body?.ticket) answer = e.body.ticket as TicketOut;
    }

    // Re-read so a save made meanwhile is kept; only the link, fields and comments change.
    const latest = (await getRecord(workspace, recordId))?.record;
    if (latest) {
      let next = { ...latest } as LogRecord;
      if (answer) {
        const flow = await flowFor(workspace);
        const upd = patchFromTicket(next, source, answer, roster, flow);
        if (upd) next = { ...next, ...upd.patch } as LogRecord;
        await storeInboundExtras(workspace, next.id, source, answer).catch((err) => console.error("[portal-sync] extras", err));
      }
      const prev = linksOf(next)[source];
      next.portalLinks = withLink(next, source, {
        id: str((answer as TicketOut | null)?.id) || prev?.id || null,
        sync: result.ok ? "synced" : "failed",
        error: result.ok ? null : str(result.error).slice(0, 300),
        changedAt: prev?.changedAt ?? null,
        triedAt: new Date().toISOString(),
      });
      if (result.ok && files.ids.length) {
        const sent = parseJsonObj<Record<string, string[]>>(next.portalAttSent);
        sent[source] = [...new Set([...(sent[source] ?? []), ...files.ids])].slice(-500);
        next.portalAttSent = JSON.stringify(sent);
      }
      await writeRecord(workspace, next);
    }
    if (!result.ok) console.error(`[portal-sync] push ${recordId} → ${source} failed: ${result.error}`);
    out.push(result);
  }
  return out;
}

/** Background push after a save (never blocks or breaks the save). */
export function pushInBackground(workspace: string, recordId: string, actor?: Person): void {
  if (workspace !== PORTAL_WORKSPACE) return;
  void pushRecord(workspace, recordId, { actor }).catch((err) => console.error("[portal-sync] push", err));
}

/** Whether a saved entry is (or should be) linked to a connected portal. */
export async function shouldPushPortal(workspace: string, logKey: string, rec: LogRecord | null | undefined): Promise<boolean> {
  if (workspace !== PORTAL_WORKSPACE || logKey !== WORK_ITEMS || !rec) return false;
  const connected = await connectedPortals();
  return targetsOf(rec, new Set(connected.keys())).length > 0;
}

// ── Edit lock (held on the portal) ──────────────────────────────────────

export interface LockConflict {
  source: PortalSource;
  portal: string;
  holderName: string;
  until: string | null;
}

/**
 * Take (or renew / release) the edit lock on every portal ticket this entry is linked to.
 * Answers the first conflict: someone on a portal is editing it right now.
 */
export async function lockRecord(
  workspace: string,
  recordId: string,
  me: { id: string; name: string },
  release = false,
): Promise<{ ok: true } | { ok: false; conflict: LockConflict }> {
  if (workspace !== PORTAL_WORKSPACE) return { ok: true };
  const found = await getRecord(workspace, recordId);
  if (!found || found.logKey !== WORK_ITEMS) return { ok: true };
  const connected = await connectedPortals();
  const links = linksOf(found.record);
  const taken: PortalSource[] = [];
  for (const [s, link] of Object.entries(links)) {
    if (!isPortalSource(s) || !connected.has(s) || !link?.id) continue;
    const key = lockKey(recordId, s);
    const held = locks.get(key);
    try {
      const data = await call(
        s,
        "POST",
        `/techtrack/tickets/${encodeURIComponent(link.id)}/lock`,
        { holder: `techtrack:${me.id}`, holderName: me.name, ttlSec: 120, release, token: held?.token ?? null },
        10_000,
      );
      if (release) locks.delete(key);
      else {
        locks.set(key, { token: str(data.token), until: Date.now() + 115_000 });
        taken.push(s);
      }
    } catch (err) {
      const e = err as PortalError;
      if (release) {
        locks.delete(key);
        continue;
      }
      if (e.status === 409 || e.code === "LOCKED") {
        // give back what we took on the other portals
        for (const t of taken) {
          const tl = links[t];
          const tok = locks.get(lockKey(recordId, t))?.token ?? null;
          locks.delete(lockKey(recordId, t));
          if (tl?.id) {
            void call(t, "POST", `/techtrack/tickets/${encodeURIComponent(tl.id)}/lock`, { holder: `techtrack:${me.id}`, holderName: me.name, release: true, token: tok }, 10_000).catch(() => undefined);
          }
        }
        const lock = (e.body?.lock ?? {}) as { holderName?: string; until?: string };
        return { ok: false, conflict: { source: s, portal: PORTAL_LABELS[s], holderName: str(lock.holderName) || "someone", until: str(lock.until) || null } };
      }
      // portal unreachable: don't block editing here; the push retries later
      console.error(`[portal-sync] lock ${recordId} on ${s}: ${e.message}`);
    }
  }
  return { ok: true };
}

// ── portal → TechTrack ──────────────────────────────────────────────────

/** Comments and the attachment list a portal sent, stored on the entry (each comment once). */
async function storeInboundExtras(workspace: string, recordId: string, source: PortalSource, t: TicketOut): Promise<number> {
  let added = 0;
  for (const c of inboundComments(t)) {
    const key = `${source}|${c.key}`.slice(0, 128);
    if (await commentByKey(key)) continue;
    await addComment({
      workspace,
      recordId,
      authorName: c.author.name ?? PORTAL_LABELS[source],
      authorEmail: c.author.email ?? null,
      body: c.internal ? `[Internal note] ${c.body}` : c.body,
      origin: "portal",
      externalKey: key,
      createdAt: c.createdAt ? new Date(c.createdAt) : undefined,
      synced: true,
    });
    added++;
  }
  const files = inboundAttachments(t);
  if (files.length) {
    const found = await getRecord(workspace, recordId);
    if (found) {
      const all = parseJsonObj<Record<string, unknown>>(found.record.portalAttachments);
      const next = JSON.stringify({ ...all, [source]: files });
      if (next !== str(found.record.portalAttachments)) await writeRecord(workspace, { ...found.record, portalAttachments: next } as LogRecord);
    }
  }
  return added;
}

async function findLinked(workspace: string, source: PortalSource, t: TicketOut): Promise<LogRecord | null> {
  const ttId = str(t.techtrackId);
  if (ttId) {
    const f = await getRecord(workspace, ttId);
    if (f && f.logKey === WORK_ITEMS) return f.record;
  }
  const id = str(t.id);
  if (!id) return null;
  const synced = await getRecord(workspace, `sync:${source}:${id}`.slice(0, 128));
  if (synced) return synced.record;
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT record_id FROM records_techtrack WHERE workspace_id = ? AND log_key = ? AND data LIKE ? LIMIT 20",
    [workspace, WORK_ITEMS, `%${id.replace(/[%_\\]/g, "\\$&")}%`],
  );
  for (const r of rows) {
    const f = await getRecord(workspace, String(r.record_id));
    if (f && linksOf(f.record)[source]?.id === id) return f.record;
  }
  return null;
}

/** Re-read the portals soon (a ticket changed that TechTrack does not hold yet). */
export function resyncSoon(): void {
  if (g.__portalResync) return;
  g.__portalResync = setTimeout(() => {
    g.__portalResync = undefined;
    void import("@/lib/sync/engine")
      .then(({ runSync }) => runSync())
      .catch((err) => console.error("[portal-sync] resync", err));
  }, 5_000);
  g.__portalResync.unref?.();
}

export class InboundError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** One ticket change a portal posted. */
export async function applyInbound(source: string, payload: unknown): Promise<{ ok: true; recordId: string | null; changes: string[] }> {
  if (!isPortalSource(source)) throw new InboundError("Unknown portal", 404);
  const p = (payload ?? {}) as { type?: string; ticket?: TicketOut };
  if (p.type !== "ticket.upsert" || !p.ticket) throw new InboundError("Unknown payload", 400);
  const t = p.ticket;
  if (!str(t.id)) throw new InboundError("ticket.id is required", 400);
  const ws = PORTAL_WORKSPACE;
  const rec = await findLinked(ws, source, t);
  if (!rec) {
    // a portal-born ticket TechTrack does not hold yet: the feed brings it (with who worked it)
    resyncSoon();
    return { ok: true, recordId: null, changes: ["queued for the next portal read"] };
  }
  const roster = await listRoster(ws);
  const flow = await flowFor(ws);
  const changes: string[] = [];
  const upd = patchFromTicket(rec, source, t, roster, flow);
  if (upd) {
    await writeRecord(ws, { ...rec, ...upd.patch } as LogRecord);
    changes.push(...upd.changes);
  }
  const added = await storeInboundExtras(ws, rec.id, source, t);
  if (added) changes.push(`${added} comment${added === 1 ? "" : "s"}`);
  // portal-born: the feed refreshes who worked it and the KPI record
  if (syncedTicketOf(rec.id)) resyncSoon();
  // another portal linked to the same entry gets the change too
  const others = Object.keys(linksOf({ ...rec, ...(upd?.patch ?? {}) } as LogRecord)).filter((s) => s !== source && isPortalSource(s)) as PortalSource[];
  if (others.length && (upd?.changes.length || added)) {
    void pushRecord(ws, rec.id, { only: others }).catch((err) => console.error("[portal-sync] fan-out", err));
  }
  return { ok: true, recordId: rec.id, changes };
}

// ── Retry + backfill ────────────────────────────────────────────────────

/** Re-send failed pushes, and send old Work Items whose platform names a connected portal. */
export async function retryPending(limit = 50): Promise<number> {
  const connected = await connectedPortals();
  if (!connected.size) return 0;
  await ensureSchema();
  const ws = PORTAL_WORKSPACE;
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT record_id, data, source FROM records_techtrack WHERE workspace_id = ? AND log_key = ?",
    [ws, WORK_ITEMS],
  );
  const due: { id: string; only: PortalSource[] }[] = [];
  const now = Date.now();
  for (const r of rows) {
    let data: Record<string, LogValue> = {};
    try {
      data = JSON.parse(String(r.data ?? "{}"));
    } catch {
      continue;
    }
    const rec = { ...data, id: String(r.record_id), source: String(r.source) } as LogRecord;
    const links = linksOf(rec);
    const only: PortalSource[] = [];
    for (const s of targetsOf(rec, new Set(connected.keys()))) {
      const l = links[s];
      if (!l || (!l.id && rec.source !== "sync")) {
        if (!l || l.sync !== "failed" || now - new Date(l.triedAt ?? 0).getTime() > 15 * 60_000) only.push(s);
      } else if (l.sync === "failed" && now - new Date(l.triedAt ?? 0).getTime() > 5 * 60_000) only.push(s);
    }
    if (only.length) due.push({ id: rec.id, only });
    if (due.length >= limit) break;
  }
  for (const d of due) await pushRecord(ws, d.id, { only: d.only }).catch((err) => console.error("[portal-sync] retry", err));
  return due.length;
}

export function startPortalSyncLoop(): void {
  if (g.__portalSyncLoop) return;
  const run = () => retryPending().catch((err) => console.error("[portal-sync] retry failed", err));
  g.__portalSyncLoop = setInterval(run, 5 * 60_000);
  g.__portalSyncLoop.unref?.();
  setTimeout(run, 60_000).unref?.();
  console.log("[portal-sync] retry + backfill of portal tickets every 5 min");
}

/** Whether a record is portal-born (its e-mails go from the portal, not from here). */
export function isPortalBorn(rec: LogRecord): boolean {
  return rec.source === "sync" || !!syncedTicketOf(rec.id);
}
