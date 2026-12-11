/**
 * ATLAS Dashboard staff support tickets. READ-ONLY. SERVER-ONLY.
 *
 * These tickets have no assignee column: the team member who acted is known
 * only by NAME — `ticket_resolved_by_name`, `ticket_updated_by_name` and the
 * status-history `user_detail`. Names are matched to the team by name (or an
 * alias set on the Portal Activity page).
 */
import type { RowDataPacket } from "mysql2";
import type { SourceResult, SyncItem, SyncPerson, SyncSource } from "../types";
import { ident, makeCursor, parseCursor, portalDbConfigured, read, str, tableExists, toDateOrNull } from "./portal-db";
import { BATCH } from "./tickets-mysql";

const STATUS: Record<number, string> = {
  1: "open",
  2: "in_progress",
  3: "resolved",
  4: "reopened",
  5: "closed",
  6: "invalid",
};

/** History actors that are not people. */
const NOT_A_PERSON = /^(auto[- ]?expiry|system|cron)$/i;

function db(): string {
  const v = process.env.SYNC_DASHBOARD_DB;
  return v && v.trim() ? v.trim() : "atlas";
}

async function fetchDashboard(cursor: string | null, since: Date): Promise<SourceResult> {
  const D = db();
  if (!(await tableExists(D, "atlas_staff_tickets"))) return { items: [], cursor: null, more: false };
  const T = `${ident(D)}.\`atlas_staff_tickets\``;
  const hasCat = await tableExists(D, "atlas_staff_ticket_category");
  const hasSub = await tableExists(D, "atlas_staff_ticket_sub_category");
  const upd = "COALESCE(t.`updated_at`, t.`ticket_updated_at`, t.`ticket_created_at`)";
  const c = parseCursor(cursor, since);
  const rows = await read<RowDataPacket[]>(
    `SELECT t.\`ticket_id\`, t.\`ticket_code\`, t.\`ticket_description\`, t.\`ticket_staff_name\`,
            t.\`ticket_staff_dept_name\`, t.\`ticket_status\`, t.\`ticket_created_at\`, t.\`ticket_resolved_at\`,
            t.\`ticket_resolved_by_name\`, t.\`ticket_updated_by_name\`, t.\`ticket_updated_at\`,
            ${upd} AS _upd
            ${hasCat ? ", c.`ticket_categ_name` AS _cat" : ""}${hasSub ? ", s.`ticket_sub_categ_name` AS _sub" : ""}
       FROM ${T} t
       ${hasCat ? `LEFT JOIN ${ident(D)}.\`atlas_staff_ticket_category\` c ON c.\`ticket_categ_id\` = t.\`ticket_categry\`` : ""}
       ${hasSub ? `LEFT JOIN ${ident(D)}.\`atlas_staff_ticket_sub_category\` s ON s.\`ticket_sub_categ_id\` = t.\`ticket_sub_categry\`` : ""}
      WHERE (${upd} > ? OR (${upd} = ? AND t.\`ticket_id\` > ?))
      ORDER BY _upd ASC, t.\`ticket_id\` ASC
      LIMIT ?`,
    [c.at, c.at, Number(c.id) || 0, BATCH],
  );
  if (rows.length === 0) return { items: [], cursor: null, more: false };

  const history = new Map<number, SyncPerson[]>();
  if (await tableExists(D, "atlas_staff_ticket_status_history")) {
    const hs = await read<RowDataPacket[]>(
      `SELECT \`ticket_id\` AS tid, \`ticket_status\` AS st, \`user_detail\` AS who, \`created_at\` AS at
         FROM ${ident(D)}.\`atlas_staff_ticket_status_history\`
        WHERE \`ticket_id\` IN (?) AND \`ticket_status\` <> 1`,
      [rows.map((r) => Number(r.ticket_id))],
    );
    for (const h of hs) {
      const who = str(h.who).trim();
      if (!who || NOT_A_PERSON.test(who)) continue;
      const st = Number(h.st);
      const list = history.get(Number(h.tid)) ?? [];
      list.push({ name: who, role: st === 3 || st === 6 ? "resolved" : "replied", at: toDateOrNull(h.at) });
      history.set(Number(h.tid), list);
    }
  }

  const items: SyncItem[] = rows.map((r) => {
    const status = STATUS[Number(r.ticket_status)] ?? "open";
    const requester = str(r.ticket_staff_name).trim().toLowerCase();
    const people: SyncPerson[] = [...(history.get(Number(r.ticket_id)) ?? [])];
    if (str(r.ticket_resolved_by_name)) {
      people.push({ name: str(r.ticket_resolved_by_name), role: "resolved", at: toDateOrNull(r.ticket_resolved_at) });
    }
    if (str(r.ticket_updated_by_name)) {
      people.push({ name: str(r.ticket_updated_by_name), role: "replied", at: toDateOrNull(r.ticket_updated_at) });
    }
    const category = [str(r._cat), str(r._sub)].filter(Boolean).join(" › ");
    const desc = str(r.ticket_description).replace(/\s+/g, " ").trim();
    return {
      source: "dashboard",
      kind: "ticket",
      externalId: String(r.ticket_id),
      ref: str(r.ticket_code) || `#${r.ticket_id}`,
      title: (category ? `${category}: ` : "") + desc.slice(0, 140),
      itemType: null,
      category: category || null,
      priority: null,
      status,
      createdAt: toDateOrNull(r.ticket_created_at),
      resolvedAt: toDateOrNull(r.ticket_resolved_at),
      requester: str(r.ticket_staff_name) || null,
      requesterDept: str(r.ticket_staff_dept_name) || null,
      url: null,
      // The person who raised the ticket re-opening it is not work done on it.
      people: people.filter((p) => str(p.name).trim().toLowerCase() !== requester),
      updatedAt: toDateOrNull(r._upd),
    } satisfies SyncItem;
  });
  const last = rows[rows.length - 1];
  return { items, cursor: makeCursor(toDateOrNull(last._upd), Number(last.ticket_id)), more: rows.length >= BATCH };
}

export function dashboardSource(): SyncSource {
  return { id: "dashboard", label: "ATLAS Dashboard", configured: portalDbConfigured, fetch: fetchDashboard };
}
