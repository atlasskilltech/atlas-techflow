/**
 * TechTrack side of the portal sync: team, aliases, sync state, and writing
 * synced items into TechTrack's own `_techtrack` tables. SERVER-ONLY.
 * Nothing here touches another project's tables.
 */
import { upsertPortalTickets } from "@/lib/tickets/store";
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { getRecord, initWorkspace, listRoster, patchConfig, writeRecord } from "@/lib/db/workspace";
import { isPortalSource, linksOf, patchFromTicket, WORK_ITEMS as PORTAL_LOG, type TicketOut } from "@/lib/portalsync/map";
import { resolveConfig } from "@/lib/db/team-types";
import { emptyState } from "@/lib/seed/seed";
import type { ConfigState, LogRecord, StatusFlow } from "@/lib/types";
import { uid } from "@/lib/utils";
import {
  SOURCE_LABELS,
  sourceLabel,
  SYNC_WORKSPACE,
  aliasKey,
  creditsFor,
  learnedLogins,
  withKnownAliases,
  matchPerson,
  OUTSIDE_PREFIX,
  itemKeyFor,
  mergeRecord,
  primaryCredit,
  recordFor,
  recordIdFor,
  type AliasMap,
} from "./map";
import type { SyncItem, TeamPerson } from "./types";
import { emailsOf, getHrDirectory, type HrDirectory } from "@/lib/hr/directory";
import { ratingMailsOn, shouldAskForRating } from "@/lib/rating/rules";
import { sendRatingRequest } from "@/lib/rating/send";

function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || !value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

/** Software Development roster members who have an email (the people the sync credits). */
export async function listTeam(): Promise<TeamPerson[]> {
  const roster = await listRoster(SYNC_WORKSPACE);
  return roster
    .filter((m) => m.email && m.name)
    .map((m) => ({ email: String(m.email).trim().toLowerCase(), name: m.name.trim() }));
}

// ── Aliases ─────────────────────────────────────────────────────────────

export interface Alias {
  id: string;
  source: string;
  alias: string;
  memberEmail: string;
}

export async function listAliases(): Promise<Alias[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT identity_id, source, alias, member_email FROM sync_identity_techtrack ORDER BY source, alias",
  );
  return rows.map((r) => ({
    id: String(r.identity_id),
    source: String(r.source),
    alias: String(r.alias),
    memberEmail: String(r.member_email),
  }));
}

export function aliasMap(aliases: Alias[]): AliasMap {
  const map: AliasMap = new Map();
  for (const a of aliases) map.set(aliasKey(a.source, a.alias), a.memberEmail.toLowerCase());
  return map;
}

export async function addAlias(source: string, alias: string, memberEmail: string): Promise<void> {
  await ensureSchema();
  await getPool().query(
    `INSERT INTO sync_identity_techtrack (identity_id, source, alias, member_email) VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE member_email = VALUES(member_email)`,
    [uid("alias"), source || "*", alias.trim(), memberEmail.trim().toLowerCase()],
  );
}

export async function deleteAlias(id: string): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM sync_identity_techtrack WHERE identity_id = ?", [id]);
}

// ── Sync state ──────────────────────────────────────────────────────────

export interface SourceState {
  source: string;
  cursor: string | null;
  lastRunAt: Date | null;
  lastOkAt: Date | null;
  lastError: string | null;
  lastCount: number;
}

export async function loadStates(): Promise<Map<string, SourceState>> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT source, cursor_value, last_run_at, last_ok_at, last_error, last_count FROM sync_state_techtrack",
  );
  const out = new Map<string, SourceState>();
  for (const r of rows) {
    out.set(String(r.source), {
      source: String(r.source),
      cursor: r.cursor_value ?? null,
      lastRunAt: r.last_run_at ?? null,
      lastOkAt: r.last_ok_at ?? null,
      lastError: r.last_error ?? null,
      lastCount: Number(r.last_count) || 0,
    });
  }
  return out;
}

export async function saveState(
  source: string,
  patch: { cursor?: string | null; ok?: boolean; error?: string | null; count?: number },
): Promise<void> {
  await ensureSchema();
  const now = new Date();
  await getPool().query(
    `INSERT INTO sync_state_techtrack (source, cursor_value, last_run_at, last_ok_at, last_error, last_count)
     VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       cursor_value = IF(? , VALUES(cursor_value), cursor_value),
       last_run_at = VALUES(last_run_at),
       last_ok_at = IF(?, VALUES(last_ok_at), last_ok_at),
       last_error = VALUES(last_error),
       last_count = VALUES(last_count)`,
    [
      source,
      patch.cursor ?? null,
      now,
      patch.ok ? now : null,
      patch.error ? patch.error.slice(0, 2000) : null,
      patch.count ?? 0,
      patch.cursor !== undefined && patch.cursor !== null,
      Boolean(patch.ok),
    ],
  );
}

/** Forget where every source got to, so the next run re-reads from the start date. */
export async function resetStates(): Promise<void> {
  await ensureSchema();
  await getPool().query("UPDATE sync_state_techtrack SET cursor_value = NULL");
}

// ── Workspace prep ──────────────────────────────────────────────────────

/** Make sure the Software Development workspace exists and its Platform list names every portal. */
export async function prepareWorkspace(): Promise<void> {
  const cfg = await resolveConfig(SYNC_WORKSPACE);
  if (!cfg) throw new Error("Software Development team type not found");
  await initWorkspace(cfg.id, emptyState(cfg));
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT config FROM workspaces_techtrack WHERE workspace_id = ?",
    [cfg.id],
  );
  const config = parseJson<ConfigState>(rows[0]?.config, {} as ConfigState);
  const lists = { ...(config.lists ?? cfg.defaultLists) };
  const platforms = [...(lists.platform ?? cfg.defaultLists.platform ?? [])];
  const missing = Object.entries(SOURCE_LABELS)
    .filter(([id]) => id !== "github")
    .map(([, label]) => label)
    .filter((l) => !platforms.includes(l));
  // Tools added to the built-in Platform list later reach a team whose list is
  // already saved ONCE — an admin who then removes one keeps it removed.
  const seeds = config.seeds ?? [];
  const newSeeds = PLATFORM_SEEDS.filter((s) => !seeds.includes(s.id));
  const toolsMissing = [...new Set(newSeeds.flatMap((s) => s.names))].filter(
    (n) => !platforms.includes(n) && !missing.includes(n),
  );
  if (missing.length || toolsMissing.length || newSeeds.length) {
    lists.platform = [...platforms, ...missing, ...toolsMissing];
    await patchConfig(cfg.id, newSeeds.length ? { lists, seeds: [...seeds, ...newSeeds.map((s) => s.id)] } : { lists });
  }
}

/**
 * Platforms added to the built-in list later (also in lib/config/internal.ts).
 * Each batch is added to a saved list once; add a NEW entry for new names.
 */
export const PLATFORM_SEEDS = [
  { id: "platform-tools-2026-12", names: ["Canva", "Figma", "Mailmodo", "WATI", "Adobe Admin", "Google Admin"] },
  { id: "platform-aws-2026-12", names: ["AWS"] },
];

// ── Writing items ───────────────────────────────────────────────────────

export interface WriteResult {
  items: number;
  credited: number;
  records: number;
}

/**
 * Write one batch of items. Per item:
 *  - activity rows: one per team member who worked it (replaced each time)
 *  - a TechTrack log record (tickets, and promotions to production as
 *    releases), credited to the main person;
 *    removed again if no team member is on the item any more.
 */
export async function writeItems(items: SyncItem[], team: TeamPerson[], aliases: AliasMap): Promise<WriteResult> {
  const result: WriteResult = { items: items.length, credited: 0, records: 0 };
  if (items.length === 0) return result;
  await ensureSchema();
  const pool = getPool();

  // Latest version of each item only (a batch can see the same item twice).
  const latest = new Map<string, SyncItem>();
  for (const it of items) latest.set(itemKeyFor(it), it);
  const list = [...latest.values()];

  // A commit names both a login and an e-mail: remember the login as the
  // member's, so their pull requests (login only) are credited to them too.
  const learned = learnedLogins(list, team, aliases);
  for (const [login, email] of learned) {
    aliases.set(aliasKey("github", login), email);
    await addAlias("github", login, email).catch((err) => console.error("[sync] alias", err));
  }

  // Every portal ticket, whoever worked it, for the Portal Tickets page (never a KPI).
  await upsertPortalTickets(list);

  const keys = list.map(itemKeyFor);
  await pool.query("DELETE FROM activity_techtrack WHERE item_key IN (?)", [keys]);

  // Tickets and promotions to production are log rows. Pull requests are read too, so a
  // release row an older version made from a merged PR is removed again.
  const recIds = list.filter((i) => i.kind !== "commit").map(recordIdFor);
  const stored = new Map<string, Record<string, unknown>>();
  if (recIds.length) {
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT record_id, data FROM records_techtrack WHERE workspace_id = ? AND record_id IN (?)",
      [SYNC_WORKSPACE, recIds],
    );
    for (const r of rows) stored.set(String(r.record_id), parseJson<Record<string, unknown>>(r.data, {}));
  }

  const activityRows: unknown[][] = [];
  let directory: HrDirectory | null | undefined;
  let roster: Awaited<ReturnType<typeof listRoster>> | undefined;
  let flow: StatusFlow | null | undefined;
  for (const item of list) {
    const credits = creditsFor(item, team, aliases);
    const key = itemKeyFor(item);
    if (credits.length) result.credited++;
    for (const c of credits) {
      activityRows.push([
        `${key}|${c.member.email}`.slice(0, 191),
        key,
        SYNC_WORKSPACE,
        item.source,
        item.kind,
        item.ref.slice(0, 120),
        item.title.slice(0, 500),
        item.itemType?.slice(0, 64) ?? null,
        item.category?.slice(0, 120) ?? null,
        item.priority?.slice(0, 32) ?? null,
        item.status.slice(0, 32),
        c.member.email,
        c.member.name,
        [...c.roles].join(","),
        item.requester?.slice(0, 255) ?? null,
        item.url?.slice(0, 600) ?? null,
        item.createdAt,
        c.lastAt ?? item.updatedAt,
        item.resolvedAt ?? null,
      ]);
    }

    if (item.kind === "commit") continue;
    // A ticket raised FROM a TechTrack Work Item (two-way sync) updates that Work Item —
    // it is not logged a second time as a synced entry.
    // Procurement tickets are already Work Items through Procurement's own two-way sync
    // (lib/procurement): that sync keeps the Work Item up to date, so here the ticket only
    // credits who worked it (above) and is never logged a second time.
    if (item.kind === "ticket" && item.source === "procurement" && item.techtrackId) {
      const linked = await getRecord(SYNC_WORKSPACE, item.techtrackId).catch(() => null);
      if (linked && linked.record.source !== "sync") continue;
    }
    if (item.kind === "ticket" && item.techtrackId && isPortalSource(item.source)) {
      const linked = await getRecord(SYNC_WORKSPACE, item.techtrackId).catch(() => null);
      if (linked && linked.logKey === PORTAL_LOG && linked.record.source !== "sync") {
        roster ??= await listRoster(SYNC_WORKSPACE);
        flow ??= (await resolveConfig(SYNC_WORKSPACE))?.logs.find((l) => l.key === PORTAL_LOG)?.statusFlow ?? null;
        const upd = patchFromTicket(linked.record, item.source, ticketOutOf(item), roster, flow ?? undefined);
        if (upd) await writeRecord(SYNC_WORKSPACE, { ...linked.record, ...upd.patch } as LogRecord);
        continue;
      }
    }
    const recId = recordIdFor(item);
    const primary = primaryCredit(credits);
    const developers = credits.filter((c) => c.roles.has("author")).map((c) => c.member.name);
    const built = primary ? recordFor(item, primary.member.name, developers) : null;
    const prev = stored.get(recId);
    // edited in TechTrack and not on the portal yet: the portal's older copy must not undo it
    if (prev && isPortalSource(item.source)) {
      const link = linksOf({ ...(prev as Record<string, never>), id: recId, source: "sync" } as LogRecord)[item.source];
      const mine = Date.parse(String(prev.syncChangedAt ?? ""));
      const theirs = item.updatedAt ? item.updatedAt.getTime() : 0;
      if (link && link.sync !== "synced" && Number.isFinite(mine) && mine > theirs) continue;
    }
    if (!built) {
      if (prev) await pool.query("DELETE FROM records_techtrack WHERE workspace_id = ? AND record_id = ?", [SYNC_WORKSPACE, recId]);
      continue;
    }
    const merged = mergeRecord(prev ?? null, built.record);
    // Going forward: ask whoever raised a just-resolved ticket to rate it (once).
    if (built.logKey !== "releases" && ratingMailsOn() && shouldAskForRating(merged, new Date())) {
      let to = String(merged.requesterEmail ?? "").trim();
      if (!to && item.requester) {
        directory ??= await getHrDirectory().catch(() => null);
        to = directory ? (emailsOf(directory, [item.requester], item.requesterDept ? [item.requesterDept] : [])[0]?.email ?? "") : "";
      }
      if (to) {
        const sent = await sendRatingRequest({
          workspace: SYNC_WORKSPACE,
          recordId: recId,
          to,
          name: item.requester ?? "",
          title: item.title,
          ref: item.ref,
          portal: sourceLabel(item.source),
          resolvedBy: primary?.member.name ?? "",
        });
        if (sent) merged.ratingRequestedAt = new Date().toISOString();
      }
    }
    const { id: _id, source: _source, ...fields } = merged as LogRecord;
    void _id;
    void _source;
    if (prev) {
      await pool.query(
        "UPDATE records_techtrack SET log_key = ?, source = 'sync', data = ? WHERE workspace_id = ? AND record_id = ?",
        [built.logKey, JSON.stringify(fields), SYNC_WORKSPACE, recId],
      );
    } else {
      await pool.query(
        "INSERT INTO records_techtrack (record_id, workspace_id, log_key, source, data) VALUES (?, ?, ?, 'sync', ?)",
        [recId, SYNC_WORKSPACE, built.logKey, JSON.stringify(fields)],
      );
    }
    result.records++;
  }

  if (activityRows.length) {
    await pool.query(
      `INSERT INTO activity_techtrack
         (activity_id, item_key, workspace_id, source, kind, ref, title, item_type, category, priority, status,
          member_email, member_name, roles, requester, url, event_at, acted_at, resolved_at)
       VALUES ?`,
      [activityRows],
    );
  }
  return result;
}

// ── Reading activity ────────────────────────────────────────────────────

export interface ActivityRow {
  id: string;
  itemKey: string;
  source: string;
  kind: string;
  ref: string;
  title: string;
  itemType: string | null;
  category: string | null;
  priority: string | null;
  status: string;
  memberEmail: string;
  memberName: string;
  roles: string[];
  requester: string | null;
  url: string | null;
  eventAt: string | null;
  actedAt: string | null;
  resolvedAt: string | null;
}

const iso = (d: unknown) => (d instanceof Date && !isNaN(d.getTime()) ? d.toISOString() : null);

/** Activity of the Software Development team touched between two dates (by created or acted date). */
export async function listActivity(opts: { from: Date; to: Date; memberEmail?: string | null; limit?: number }): Promise<ActivityRow[]> {
  await ensureSchema();
  const params: unknown[] = [SYNC_WORKSPACE, opts.from, opts.to, opts.from, opts.to];
  let where = "workspace_id = ? AND ((event_at BETWEEN ? AND ?) OR (acted_at BETWEEN ? AND ?))";
  // A member's own rows plus GitHub-handle rows, which may turn out to be theirs once merged.
  if (opts.memberEmail) {
    where += " AND (member_email = ? OR member_email LIKE 'github:%')";
    params.push(opts.memberEmail.toLowerCase());
  }
  // Every row of the range: a cap cut off older work (a member's July commits fell past the newest 5000).
  params.push(Math.min(opts.limit ?? 100_000, 100_000));
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT activity_id, item_key, source, kind, ref, title, item_type, category, priority, status,
            member_email, member_name, roles, requester, url, event_at, acted_at, resolved_at
       FROM activity_techtrack WHERE ${where}
      ORDER BY COALESCE(acted_at, event_at) DESC LIMIT ?`,
    params,
  );
  const list: ActivityRow[] = rows.map((r) => ({
    id: String(r.activity_id),
    itemKey: String(r.item_key),
    source: String(r.source),
    kind: String(r.kind),
    ref: r.ref ?? "",
    title: r.title ?? "",
    itemType: r.item_type ?? null,
    category: r.category ?? null,
    priority: r.priority ?? null,
    status: r.status ?? "",
    memberEmail: String(r.member_email),
    memberName: r.member_name ?? "",
    roles: String(r.roles ?? "").split(",").filter(Boolean),
    requester: r.requester ?? null,
    url: r.url ?? null,
    eventAt: iso(r.event_at),
    actedAt: iso(r.acted_at),
    resolvedAt: iso(r.resolved_at),
  }));
  const [team, aliases] = await Promise.all([listTeam(), listAliases()]);
  // Only Software Development team members: an old GitHub-handle row that is no member is not shown.
  const merged = mergeOutsideRows(list, team, withKnownAliases(aliasMap(aliases), team)).filter(
    (r) => !r.memberEmail.startsWith(OUTSIDE_PREFIX),
  );
  const want = opts.memberEmail?.toLowerCase();
  return want ? merged.filter((r) => r.memberEmail === want) : merged;
}

/**
 * Rows stored under a GitHub handle ("github:prasunpakhira19") that is in fact
 * a roster member — by an alias, the e-mail, or the member's full name — are
 * shown as that member: one line per person on Portal Activity. If the member
 * already has a row for the same item, the two are joined.
 */
export function mergeOutsideRows(rows: ActivityRow[], team: TeamPerson[], aliases: AliasMap): ActivityRow[] {
  const seen = new Map<string, ActivityRow>();
  const out: ActivityRow[] = [];
  for (const r of rows) {
    let row = r;
    if (r.memberEmail.startsWith(OUTSIDE_PREFIX)) {
      const handle = r.memberEmail.slice(OUTSIDE_PREFIX.length);
      const m =
        matchPerson({ login: handle, name: r.memberName, role: "author" }, r.source, team, aliases) ??
        matchPerson({ login: r.memberName, role: "author" }, r.source, team, aliases);
      if (m) row = { ...r, memberEmail: m.email.toLowerCase(), memberName: m.name };
    }
    const key = `${row.itemKey}|${row.memberEmail}`;
    const prev = seen.get(key);
    if (prev) {
      prev.roles = [...new Set([...prev.roles, ...row.roles])];
      continue;
    }
    seen.set(key, row);
    out.push(row);
  }
  return out;
}

/**
 * Forget every stored row of one source before it is read again from the start
 * (a full re-read), so work it no longer reports — e.g. commits that were only
 * on side branches, or people not on the roster — does not linger.
 */
export async function clearSourceActivity(source: string): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM activity_techtrack WHERE workspace_id = ? AND source = ?", [SYNC_WORKSPACE, source]);
}

/** Short-lived MySQL named lock so only one server process syncs at a time. */
export async function withSyncLock<T>(fn: () => Promise<T>): Promise<{ ran: boolean; value?: T }> {
  await ensureSchema();
  const conn = await getPool().getConnection();
  try {
    const [rows] = await conn.query<RowDataPacket[]>("SELECT GET_LOCK('techtrack_portal_sync', 0) AS ok");
    if (Number(rows[0]?.ok) !== 1) return { ran: false };
    try {
      return { ran: true, value: await fn() };
    } finally {
      await conn.query("SELECT RELEASE_LOCK('techtrack_portal_sync')");
    }
  } finally {
    conn.release();
  }
}

/** A feed ticket in the shape the two-way sync reads (lib/portalsync/map.ts). */
export function ticketOutOf(item: SyncItem): TicketOut {
  const a = item.people.find((p) => p.role === "assignee");
  return {
    id: item.externalId,
    ref: item.ref,
    url: item.url,
    techtrackId: item.techtrackId ?? null,
    title: item.title,
    status: item.status,
    priority: item.priority,
    type: item.itemType,
    category: item.category,
    requester: { name: item.requester ?? null, email: item.requesterEmail ?? null, department: item.requesterDept ?? null },
    assignee: a ? { name: a.name ?? null, email: a.email ?? null } : null,
    createdAt: item.createdAt?.toISOString() ?? null,
    updatedAt: item.updatedAt?.toISOString() ?? null,
    resolvedAt: item.resolvedAt?.toISOString() ?? null,
    dueAt: item.dueAt?.toISOString() ?? null,
    reopenCount: item.reopenCount ?? 0,
    csat: item.csat ?? null,
  };
}
