/**
 * Portal tickets table (portal_tickets_techtrack). SERVER-ONLY.
 *
 * The sync writes EVERY ticket it reads from a portal here — whoever worked
 * it, whatever its status — so the Portal Tickets page can show each person
 * the tickets that are theirs (lib/tickets/visibility.ts). KPIs and the logs
 * keep reading records_techtrack; nothing here changes a KPI.
 */
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import type { SyncItem } from "@/lib/sync/types";
import type { PortalTicket, TicketPerson, TicketRole } from "./visibility";

const ROLES = new Set<TicketRole>(["assignee", "resolved", "replied"]);

const cut = (v: string | null | undefined, n: number) => {
  const s = String(v ?? "").trim();
  return s ? s.slice(0, n) : null;
};

/** The ticket's key: same as the activity table's item key. */
export function ticketKey(item: Pick<SyncItem, "source" | "externalId">): string {
  return `${item.source}:ticket:${item.externalId}`.slice(0, 160);
}

/** One portal ticket → the row stored for it. Pure, exported for tests. */
export function rowFor(item: SyncItem): unknown[] {
  const people: TicketPerson[] = item.people
    .filter((p) => ROLES.has(p.role as TicketRole))
    .map((p) => ({
      name: cut(p.name, 255),
      email: cut(p.email, 255)?.toLowerCase() ?? null,
      role: p.role as TicketRole,
      at: p.at ? p.at.toISOString() : null,
    }))
    .slice(0, 60);
  const assignee = item.people.find((p) => p.role === "assignee");
  const resolver = item.people.find((p) => p.role === "resolved");
  return [
    ticketKey(item),
    item.source,
    item.externalId.slice(0, 100),
    cut(item.ref, 120),
    cut(item.title, 500),
    cut(item.itemType, 64),
    cut(item.category, 255),
    cut(item.priority, 32),
    cut(item.status, 32),
    cut(item.requester, 255),
    cut(item.requesterEmail, 255)?.toLowerCase() ?? null,
    cut(item.requesterDept, 255),
    cut(assignee?.name, 255),
    cut(assignee?.email, 255)?.toLowerCase() ?? null,
    cut(resolver?.name ?? resolver?.email, 255),
    JSON.stringify(people),
    cut(item.url, 600),
    Number(item.reopenCount) || 0,
    item.csat ?? null,
    item.createdAt ?? null,
    item.updatedAt ?? null,
    item.resolvedAt ?? null,
    item.dueAt ?? null,
  ];
}

/** Store / refresh every ticket in a sync batch. Re-reading a ticket overwrites its row. */
export async function upsertPortalTickets(items: SyncItem[]): Promise<number> {
  const tickets = items.filter((i) => i.kind === "ticket");
  if (!tickets.length) return 0;
  await ensureSchema();
  const latest = new Map<string, SyncItem>();
  for (const t of tickets) latest.set(ticketKey(t), t);
  const rows = [...latest.values()].map(rowFor);
  await getPool().query(
    `INSERT INTO portal_tickets_techtrack
       (item_key, source, external_id, ref, title, item_type, category, priority, status,
        requester, requester_email, requester_dept, assignee_name, assignee_email, resolver_name,
        people_json, url, reopen_count, csat, created_at, updated_at, resolved_at, due_at)
     VALUES ?
     ON DUPLICATE KEY UPDATE
       ref = VALUES(ref), title = VALUES(title), item_type = VALUES(item_type), category = VALUES(category),
       priority = VALUES(priority), status = VALUES(status), requester = VALUES(requester),
       requester_email = VALUES(requester_email), requester_dept = VALUES(requester_dept),
       assignee_name = VALUES(assignee_name), assignee_email = VALUES(assignee_email),
       resolver_name = VALUES(resolver_name), people_json = VALUES(people_json), url = VALUES(url),
       reopen_count = VALUES(reopen_count), csat = VALUES(csat), created_at = VALUES(created_at),
       updated_at = VALUES(updated_at), resolved_at = VALUES(resolved_at), due_at = VALUES(due_at)`,
    [rows],
  );
  return rows.length;
}

const iso = (v: unknown): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return isNaN(d.getTime()) ? null : d.toISOString();
};

function parsePeople(raw: unknown): TicketPerson[] {
  try {
    const list = JSON.parse(String(raw ?? "[]"));
    return Array.isArray(list) ? (list as TicketPerson[]).filter((p) => p && ROLES.has(p.role)) : [];
  } catch {
    return [];
  }
}

/** Upper bound on one read (newest change first). */
export const MAX_TICKETS = Math.max(1000, Number(process.env.PORTAL_TICKETS_MAX) || 20000);

export async function listPortalTickets(): Promise<{ tickets: PortalTicket[]; capped: boolean }> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT item_key, source, ref, title, item_type, category, priority, status, requester, requester_email,
            requester_dept, assignee_name, assignee_email, resolver_name, people_json, url, reopen_count, csat,
            created_at, updated_at, resolved_at, due_at
       FROM portal_tickets_techtrack
      ORDER BY updated_at DESC, item_key ASC
      LIMIT ?`,
    [MAX_TICKETS + 1],
  );
  const capped = rows.length > MAX_TICKETS;
  const tickets = rows.slice(0, MAX_TICKETS).map(
    (r): PortalTicket => ({
      id: String(r.item_key),
      source: String(r.source),
      ref: String(r.ref ?? ""),
      title: String(r.title ?? ""),
      type: r.item_type ?? null,
      category: r.category ?? null,
      priority: r.priority ?? null,
      status: String(r.status ?? "open"),
      requester: r.requester ?? null,
      requesterEmail: r.requester_email ?? null,
      requesterDept: r.requester_dept ?? null,
      assigneeName: r.assignee_name ?? null,
      assigneeEmail: r.assignee_email ?? null,
      resolverName: r.resolver_name ?? null,
      people: parsePeople(r.people_json),
      url: r.url ?? null,
      reopenCount: Number(r.reopen_count) || 0,
      csat: r.csat === null || r.csat === undefined ? null : Number(r.csat),
      createdAt: iso(r.created_at),
      updatedAt: iso(r.updated_at),
      resolvedAt: iso(r.resolved_at),
      dueAt: iso(r.due_at),
    }),
  );
  return { tickets, capped };
}
