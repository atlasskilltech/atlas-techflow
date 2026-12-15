/**
 * CRM support tickets (MongoDB). READ-ONLY. SERVER-ONLY.
 *
 * Only `find` is ever called. Use a MongoDB user with the `read` role on the
 * CRM database.
 *
 * Env: SYNC_CRM_MONGO_URI (required), SYNC_CRM_DB (default atlas_crm)
 */
import { MongoClient, ObjectId, type Document } from "mongodb";
import type { SourceResult, SyncItem, SyncPerson, SyncSource } from "../types";
import { normStatus } from "../map";
import { makeCursor, parseCursor, str, toDateOrNull } from "./portal-db";
import { BATCH } from "./tickets-mysql";

let client: MongoClient | null = null;

function uri(): string {
  return (process.env.SYNC_CRM_MONGO_URI ?? "").trim();
}

async function crmDb() {
  if (!client) {
    client = new MongoClient(uri(), {
      maxPoolSize: 2,
      serverSelectionTimeoutMS: 10000,
      readPreference: "secondaryPreferred",
      appName: "atlas-techtrack-sync",
    });
    await client.connect();
  }
  const name = (process.env.SYNC_CRM_DB ?? "").trim() || "atlas_crm";
  return client.db(name);
}

function oid(v: unknown): string {
  return v instanceof ObjectId ? v.toHexString() : str(v);
}

async function fetchCrm(cursor: string | null, since: Date): Promise<SourceResult> {
  const db = await crmDb();
  const c = parseCursor(cursor, since);
  const filter: Document = c.id
    ? { $or: [{ updatedAt: { $gt: c.at } }, { updatedAt: c.at, _id: { $gt: new ObjectId(c.id) } }] }
    : { updatedAt: { $gte: c.at } };
  const rows = await db
    .collection("supporttickets")
    .find(filter, {
      projection: {
        ticketNo: 1,
        subject: 1,
        category: 1,
        subCategory: 1,
        ticketType: 1,
        priority: 1,
        status: 1,
        createdAt: 1,
        updatedAt: 1,
        resolvedAt: 1,
        resolvedBy: 1,
        assignedTo: 1,
        assignedToName: 1,
        raisedByName: 1,
        raisedByEmail: 1,
        reopenCount: 1,
        csat: 1,
        tatDueAt: 1,
        "thread.by": 1,
        "thread.authorId": 1,
        "thread.authorName": 1,
        "thread.at": 1,
      },
      maxTimeMS: 15000,
    })
    .sort({ updatedAt: 1, _id: 1 })
    .limit(BATCH)
    .toArray();
  if (rows.length === 0) return { items: [], cursor: null, more: false };

  // Emails for everyone named on these tickets.
  const ids = new Set<string>();
  for (const r of rows) {
    if (r.assignedTo) ids.add(oid(r.assignedTo));
    if (r.resolvedBy) ids.add(oid(r.resolvedBy));
    for (const t of (r.thread as Document[] | undefined) ?? []) if (t.by === "agent" && t.authorId) ids.add(oid(t.authorId));
  }
  const users = new Map<string, { email: string; name: string }>();
  if (ids.size) {
    const list = await db
      .collection("users")
      .find(
        { _id: { $in: [...ids].filter((i) => ObjectId.isValid(i)).map((i) => new ObjectId(i)) } },
        { projection: { email: 1, name: 1 }, maxTimeMS: 15000 },
      )
      .toArray();
    for (const u of list) users.set(oid(u._id), { email: str(u.email), name: str(u.name) });
  }

  const items: SyncItem[] = rows.map((r) => {
    const people: SyncPerson[] = [];
    const updatedAt = toDateOrNull(r.updatedAt);
    if (r.assignedTo) {
      const u = users.get(oid(r.assignedTo));
      people.push({ email: u?.email || null, name: u?.name || str(r.assignedToName) || null, role: "assignee", at: updatedAt });
    }
    if (r.resolvedBy) {
      const u = users.get(oid(r.resolvedBy));
      people.push({ email: u?.email || null, name: u?.name || null, role: "resolved", at: toDateOrNull(r.resolvedAt) });
    }
    for (const t of (r.thread as Document[] | undefined) ?? []) {
      if (t.by !== "agent") continue;
      const u = t.authorId ? users.get(oid(t.authorId)) : undefined;
      people.push({ email: u?.email || null, name: u?.name || str(t.authorName) || null, role: "replied", at: toDateOrNull(t.at) });
    }
    const csat = Number(r.csat);
    return {
      source: "crm",
      kind: "ticket",
      externalId: oid(r._id),
      ref: str(r.ticketNo) || oid(r._id).slice(-6),
      title: str(r.subject),
      itemType: str(r.ticketType) || null,
      category: [str(r.category), str(r.subCategory)].filter(Boolean).join(" › ") || null,
      priority: str(r.priority) || null,
      status: normStatus(r.status),
      createdAt: toDateOrNull(r.createdAt),
      resolvedAt: toDateOrNull(r.resolvedAt),
      dueAt: toDateOrNull(r.tatDueAt),
      reopenCount: Number(r.reopenCount) || 0,
      csat: Number.isFinite(csat) && csat > 0 ? csat : null,
      requester: str(r.raisedByName) || str(r.raisedByEmail) || null,
      requesterDept: null,
      requesterEmail: str(r.raisedByEmail) || null,
      url: null,
      people,
      updatedAt,
    } satisfies SyncItem;
  });
  const last = rows[rows.length - 1];
  return { items, cursor: makeCursor(toDateOrNull(last.updatedAt), oid(last._id)), more: rows.length >= BATCH };
}

export function crmSource(): SyncSource {
  return { id: "crm", label: "CRM", configured: () => Boolean(uri()), fetch: fetchCrm };
}
