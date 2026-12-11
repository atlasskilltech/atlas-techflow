/**
 * Support tickets from the MySQL portals that share the same ticket model:
 * Career Service, ATLAS International and HRMS. READ-ONLY. SERVER-ONLY.
 *
 * Each portal has a tickets table, a users / employees table (for emails) and a
 * messages / comments table (who replied). Only the columns that exist are
 * read, so a portal that adds or lacks a column doesn't break the sync.
 */
import type { RowDataPacket } from "mysql2";
import type { SourceResult, SyncItem, SyncPerson, SyncSource } from "../types";
import {
  columnsOf,
  ident,
  makeCursor,
  parseCursor,
  portalDbConfigured,
  read,
  str,
  tableExists,
  toDateOrNull,
} from "./portal-db";

export const BATCH = Math.max(50, Number(process.env.SYNC_BATCH) || 300);

interface PortalTicketDef {
  id: string;
  label: string;
  db: string;
  tickets: string;
  users: string;
  userEmail: string;
  userName: string;
  messages: string;
  msgAuthor: string;
  /** Extra SQL condition (on alias `m`) that keeps only team replies. */
  msgTeamOnly: string;
  /** Columns that move when a ticket changes, newest wins. */
  updatedCols: string[];
  /** Column holding who raised it (a user id), if the ticket doesn't store the name itself. */
  raisedBy?: string;
  csatCol: string;
}

function envName(name: string, fallback: string): string {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : fallback;
}

export function careerDef(): PortalTicketDef {
  const p = envName("SYNC_CAREER_PREFIX", "aicp_");
  return {
    id: "career",
    label: "Career Service",
    db: envName("SYNC_CAREER_DB", "atlas_career"),
    tickets: `${p}support_tickets`,
    users: `${p}users`,
    userEmail: "email",
    userName: "name",
    messages: `${p}support_ticket_messages`,
    msgAuthor: "author_id",
    msgTeamOnly: "m.by_role = 'agent'",
    updatedCols: ["updated_at"],
    csatCol: "csat_rating",
  };
}

export function internationalDef(): PortalTicketDef {
  const p = envName("SYNC_INTERNATIONAL_PREFIX", "international_");
  return {
    id: "international",
    label: "ATLAS International",
    db: envName("SYNC_INTERNATIONAL_DB", "diceapp_adobe"),
    tickets: `${p}support_tickets`,
    users: `${p}users`,
    userEmail: "email",
    userName: "name",
    messages: `${p}support_ticket_messages`,
    msgAuthor: "author_id",
    msgTeamOnly: "m.kind = 'agent'",
    updatedCols: ["updated_at"],
    raisedBy: "raised_by",
    csatCol: "csat",
  };
}

export function hrDef(): PortalTicketDef {
  const p = envName("SYNC_HR_PREFIX", "atlas_hrapp_");
  return {
    id: "hr",
    label: "HRMS",
    db: envName("SYNC_HR_DB", "diceapp_adobe"),
    tickets: `${p}support_ticket`,
    users: `${p}employee`,
    userEmail: "official_email",
    userName: "display_name",
    messages: `${p}support_ticket_comment`,
    msgAuthor: "author_employee_id",
    msgTeamOnly: "m.is_staff = 1",
    updatedCols: ["updated_at", "last_activity_at"],
    raisedBy: "employee_id",
    csatCol: "csat",
  };
}

/** SQL for "when did this ticket last change". */
function updExpr(cols: Set<string>, def: PortalTicketDef): string {
  const parts = def.updatedCols.filter((c) => cols.has(c)).map((c) => `COALESCE(t.${ident(c)}, t.\`created_at\`)`);
  if (parts.length === 0) return "t.`created_at`";
  return parts.length === 1 ? parts[0] : `GREATEST(${parts.join(", ")})`;
}

function normStatus(v: unknown): string {
  const s = str(v).toLowerCase().replace(/\s+/g, "_");
  return s || "open";
}

async function fetchTickets(def: PortalTicketDef, cursor: string | null, since: Date): Promise<SourceResult> {
  if (!(await tableExists(def.db, def.tickets))) return { items: [], cursor: null, more: false };
  const cols = await columnsOf(def.db, def.tickets);
  const T = `${ident(def.db)}.${ident(def.tickets)}`;
  const U = `${ident(def.db)}.${ident(def.users)}`;
  const upd = updExpr(cols, def);
  const usersOk = await tableExists(def.db, def.users);
  const join = (col: string, alias: string) =>
    usersOk && cols.has(col)
      ? {
          select: `, ${alias}.${ident(def.userEmail)} AS _${alias}_email, ${alias}.${ident(def.userName)} AS _${alias}_name`,
          from: ` LEFT JOIN ${U} ${alias} ON ${alias}.\`id\` = t.${ident(col)}`,
        }
      : { select: "", from: "" };
  const ja = join("assigned_to", "ua");
  const jr = join("resolved_by", "ur");
  const jq = def.raisedBy ? join(def.raisedBy, "uq") : { select: "", from: "" };

  const c = parseCursor(cursor, since);
  const lastId = Number(c.id) || 0;
  const rows = await read<RowDataPacket[]>(
    `SELECT t.*, ${upd} AS _upd${ja.select}${jr.select}${jq.select}
       FROM ${T} t${ja.from}${jr.from}${jq.from}
      WHERE (${upd} > ? OR (${upd} = ? AND t.\`id\` > ?))
      ORDER BY _upd ASC, t.\`id\` ASC
      LIMIT ?`,
    [c.at, c.at, lastId, BATCH],
  );
  if (rows.length === 0) return { items: [], cursor: null, more: false };

  // Who replied on these tickets (team side only).
  const replies = new Map<number, SyncPerson[]>();
  if (await tableExists(def.db, def.messages)) {
    const M = `${ident(def.db)}.${ident(def.messages)}`;
    const ids = rows.map((r) => Number(r.id));
    const msgs = await read<RowDataPacket[]>(
      `SELECT m.\`ticket_id\` AS tid, m.\`created_at\` AS at${usersOk ? `, u.${ident(def.userEmail)} AS email, u.${ident(def.userName)} AS uname` : ""}
         FROM ${M} m${usersOk ? ` LEFT JOIN ${U} u ON u.\`id\` = m.${ident(def.msgAuthor)}` : ""}
        WHERE m.\`ticket_id\` IN (?) AND ${def.msgTeamOnly}`,
      [ids],
    );
    for (const m of msgs) {
      const list = replies.get(Number(m.tid)) ?? [];
      list.push({ email: str(m.email) || null, name: str(m.uname) || null, role: "replied", at: toDateOrNull(m.at) });
      replies.set(Number(m.tid), list);
    }
  }

  const items: SyncItem[] = rows.map((r) => {
    const people: SyncPerson[] = [];
    const updatedAt = toDateOrNull(r._upd);
    if (r.assigned_to) {
      people.push({ email: str(r._ua_email) || null, name: str(r._ua_name) || str(r.assigned_to_name) || null, role: "assignee", at: updatedAt });
    }
    if (r.resolved_by) {
      people.push({
        email: str(r._ur_email) || null,
        name: str(r._ur_name) || str(r.resolved_by_name) || null,
        role: "resolved",
        at: toDateOrNull(r.resolved_at) ?? updatedAt,
      });
    }
    people.push(...(replies.get(Number(r.id)) ?? []));
    const csat = Number(r[def.csatCol]);
    return {
      source: def.id,
      kind: "ticket",
      externalId: String(r.id),
      ref: str(r.ticket_no) || `#${r.id}`,
      title: str(r.subject) || str(r.description).slice(0, 120),
      itemType: str(r.ticket_type) || null,
      category: [str(r.category), str(r.sub_category)].filter(Boolean).join(" › ") || null,
      priority: str(r.priority) || null,
      status: normStatus(r.status),
      createdAt: toDateOrNull(r.created_at),
      resolvedAt: toDateOrNull(r.resolved_at) ?? toDateOrNull(r.closed_at),
      dueAt: toDateOrNull(r.tat_due_at),
      reopenCount: Number(r.reopen_count) || 0,
      csat: Number.isFinite(csat) && csat > 0 ? csat : null,
      requester: str(r.raised_by_name) || str(r._uq_name) || str(r.raised_by_email) || null,
      requesterDept: null,
      url: null,
      people,
      updatedAt,
    } satisfies SyncItem;
  });

  const last = rows[rows.length - 1];
  return { items, cursor: makeCursor(toDateOrNull(last._upd), Number(last.id)), more: rows.length >= BATCH };
}

function source(make: () => PortalTicketDef): SyncSource {
  const def = make();
  return {
    id: def.id,
    label: def.label,
    configured: portalDbConfigured,
    fetch: (cursor, since) => fetchTickets(make(), cursor, since),
  };
}

export const careerSource = () => source(careerDef);
export const internationalSource = () => source(internationalDef);
export const hrSource = () => source(hrDef);
