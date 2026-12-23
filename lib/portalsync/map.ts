/**
 * TechTrack ⇄ portal ticket sync (contract v2, docs/TECHTRACK_PORTAL_SYNC.md) —
 * the PURE rules. No server imports, so everything here is unit tested.
 *
 * A Work Item is linked to portal tickets through two extra keys in its own data
 * (the forms don't show them):
 *   portalLinks   JSON { "<source>": { id, ref, url, sync: "synced"|"failed"|"pending", error, changedAt } }
 *   portalFields  JSON { "<source>": [{ label, value }] }   the portal's own fields, shown here
 * A record synced FROM a portal (id "sync:<source>:<ticket id>") is linked to that
 * ticket by its id alone.
 */
import type { LogRecord, LogValue, Member, StatusFlow } from "@/lib/types";
import { joinMulti, splitMulti } from "@/lib/log/multi";
import { stampStatus } from "@/lib/log/status";
import { istClock, toDateInput } from "@/lib/utils";

/** The portals that can hold a ticket (TechTrack source ids). */
export const PORTAL_SOURCES = ["crm", "career", "international", "hr", "dashboard", "procurement"] as const;
export type PortalSource = (typeof PORTAL_SOURCES)[number];

/** Platform words (folded) that mean each portal. The first is the label TechTrack seeds. */
export const PORTAL_PLATFORM_NAMES: Record<PortalSource, string[]> = {
  crm: ["CRM", "ATLAS CRM"],
  career: ["Career Service", "Career Services", "Career Connect", "Career Portal"],
  international: ["ATLAS International", "International", "VOYA"],
  hr: ["HRMS", "HR", "HR Portal", "ATLAS HRMS"],
  dashboard: ["ATLAS Dashboard", "Dashboard", "ERP", "ATLAS ERP"],
  procurement: ["Procurement", "ATLAS Procurement"],
};

export const PORTAL_LABELS: Record<PortalSource, string> = {
  crm: "CRM",
  career: "Career Service",
  international: "ATLAS International",
  hr: "HRMS",
  dashboard: "ATLAS Dashboard",
  procurement: "Procurement",
};

export const WORK_ITEMS = "workItems";

export const fold = (v: unknown) =>
  String(v ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

export function isPortalSource(s: unknown): s is PortalSource {
  return (PORTAL_SOURCES as readonly string[]).includes(String(s));
}

/** The portal a Platform value names, or null. */
export function portalForPlatform(platform: unknown): PortalSource | null {
  const f = fold(platform);
  if (!f) return null;
  for (const src of PORTAL_SOURCES) if (PORTAL_PLATFORM_NAMES[src].some((n) => fold(n) === f)) return src;
  return null;
}

/** The portals a Work Item's Platform names (in the order chosen, each once). */
export function portalsOfRecord(rec: { platform?: LogValue | undefined; [k: string]: unknown } | null | undefined): PortalSource[] {
  const out: PortalSource[] = [];
  for (const p of splitMulti(rec?.platform ?? null)) {
    const s = portalForPlatform(p);
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

// ── Links ───────────────────────────────────────────────────────────────

export interface PortalLink {
  id: string | null;
  ref?: string | null;
  url?: string | null;
  sync: "synced" | "failed" | "pending";
  error?: string | null;
  changedAt?: string | null;
  /** When TechTrack last tried to send it (for the retry loop). */
  triedAt?: string | null;
}
export type PortalLinks = Partial<Record<PortalSource, PortalLink>>;

export function parseJsonObj<T extends object>(v: LogValue | undefined): T {
  if (typeof v !== "string" || !v.trim()) return {} as T;
  try {
    const o = JSON.parse(v) as unknown;
    return o && typeof o === "object" && !Array.isArray(o) ? (o as T) : ({} as T);
  } catch {
    return {} as T;
  }
}

/** A synced record's own portal ticket ("sync:crm:665f…" → crm / 665f…). */
export function syncedTicketOf(recordId: string): { source: PortalSource; id: string } | null {
  const m = /^sync:([a-z]+):(.+)$/.exec(String(recordId));
  if (!m || !isPortalSource(m[1])) return null;
  return { source: m[1], id: m[2] };
}

/** Every portal ticket this record is linked to. */
export function linksOf(rec: LogRecord): PortalLinks {
  const links = parseJsonObj<PortalLinks>(rec.portalLinks);
  const own = syncedTicketOf(rec.id);
  if (own && !links[own.source]) {
    links[own.source] = { id: own.id, ref: str(rec.syncRef) || null, url: str(rec.syncUrl) || null, sync: "synced" };
  }
  return links;
}

export function withLink(rec: LogRecord, source: PortalSource, link: PortalLink): string {
  const links = parseJsonObj<PortalLinks>(rec.portalLinks);
  links[source] = { ...(links[source] ?? {}), ...link };
  return JSON.stringify(links);
}

/** Who created the ticket: TechTrack-born ("techtrack") or portal-born ("portal"). */
export function originOf(rec: LogRecord): "techtrack" | "portal" {
  return rec.source === "sync" || syncedTicketOf(rec.id) ? "portal" : "techtrack";
}

/**
 * The portals this record must be sent to: those it is linked to, plus — for a
 * TechTrack-born Work Item — every connected portal its Platform names.
 */
export function targetsOf(rec: LogRecord, connected: Set<string>): PortalSource[] {
  const out = new Set<PortalSource>();
  for (const s of Object.keys(linksOf(rec))) if (isPortalSource(s) && connected.has(s)) out.add(s);
  if (originOf(rec) === "techtrack") for (const s of portalsOfRecord(rec)) if (connected.has(s)) out.add(s);
  return [...out];
}

// ── Status (common vocabulary) ───────────────────────────────────────────

export const CANONICAL = ["open", "in_progress", "on_hold", "resolved", "closed", "reopened"] as const;
export type Canonical = (typeof CANONICAL)[number];

/** TechTrack Work Item status → the common status. */
export function toCanonical(status: unknown, reworked?: unknown): Canonical {
  const s = fold(status);
  if (s === "inprogress" || s === "inreview") return "in_progress";
  if (s === "onhold") return "on_hold";
  if (s === "done") return "resolved";
  if (s === "todo" || !s) return str(reworked).toLowerCase() === "yes" ? "reopened" : "open";
  return "open";
}

/** A common status (any spelling a portal sends) → the TechTrack Work Item status. */
export function fromCanonical(status: unknown): { status: string; reopened: boolean } | null {
  const s = fold(status);
  if (!s) return null;
  if (/^re?open/.test(s)) return { status: "To do", reopened: true };
  if (s === "open" || s === "new" || s === "todo" || s === "pending") return { status: "To do", reopened: false };
  if (s === "inprogress" || s === "inreview" || s === "assigned" || s === "working") return { status: "In progress", reopened: false };
  if (s === "onhold" || s === "hold" || s === "waiting") return { status: "On hold", reopened: false };
  if (s === "resolved" || s === "closed" || s === "done" || s === "completed" || s === "fixed") return { status: "Done", reopened: false };
  return null;
}

// ── TechTrack → portal ──────────────────────────────────────────────────

export interface Person {
  name?: string | null;
  email?: string | null;
}

/** Display label + value of each TechTrack field (what the portal shows in its "TechTrack" box). */
export const TECHTRACK_FIELDS: { key: string; label: string }[] = [
  { key: "dateCreated", label: "Date created" },
  { key: "platform", label: "Platform" },
  { key: "department", label: "Requesting department" },
  { key: "requestedBy", label: "Requested by" },
  { key: "workType", label: "Work type" },
  { key: "assignedTo", label: "Assigned to" },
  { key: "status", label: "Status" },
  { key: "startedAt", label: "Started at" },
  { key: "doneAt", label: "Resolved at" },
  { key: "storyPoints", label: "Story points" },
  { key: "committedDate", label: "Committed date" },
  { key: "reworked", label: "Reworked / reopened?" },
  { key: "stakeholderRating", label: "Stakeholder rating (1-5)" },
  { key: "remarks", label: "Remarks" },
];

export function techtrackFields(rec: LogRecord): { label: string; value: string }[] {
  return TECHTRACK_FIELDS.map((f) => ({ label: f.label, value: splitMulti(rec[f.key] ?? null).join(", ") || str(rec[f.key]) }))
    .filter((f) => f.value);
}

/** "CRM-123 — Fix login" → "Fix login" (the title without a ticket number prefix). */
export function titleOf(rec: LogRecord): string {
  const t = str(rec.workItem);
  const m = /^\s*[A-Z][A-Z0-9-]*[-#]?\d+\s+—\s+(.+)$/.exec(t);
  return (m ? m[1] : t).slice(0, 300);
}

export function iso(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const d = new Date(s);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}

export interface TicketIn {
  techtrackId: string;
  portalTicketId: string | null;
  origin: "techtrack" | "portal";
  raisedBy: Person;
  actor: Person;
  title: string;
  description: string;
  status: Canonical;
  priority: string | null;
  assignees: Person[];
  requester: Person & { department?: string | null };
  committedDate: string | null;
  techtrackFields: { label: string; value: string }[];
  techtrackUrl: string | null;
  changedAt: string;
  lockToken: string | null;
  comments: { key: string; author: Person; body: string; createdAt: string }[];
  attachments: { key: string; name: string; type: string; size: number; dataBase64: string }[];
}

/** The Work Item → the ticket the portal's /techtrack/tickets/upsert takes. */
export function toTicketIn(
  rec: LogRecord,
  source: PortalSource,
  ctx: {
    roster: Member[];
    raisedBy: Person;
    actor: Person;
    techtrackUrl: string | null;
    lockToken?: string | null;
    comments?: TicketIn["comments"];
    attachments?: TicketIn["attachments"];
    now?: Date;
  },
): TicketIn {
  const byName = new Map(ctx.roster.map((m) => [m.name, m.email ?? null]));
  const link = linksOf(rec)[source];
  const origin = originOf(rec);
  return {
    techtrackId: rec.id,
    portalTicketId: link?.id ?? null,
    origin,
    raisedBy: ctx.raisedBy,
    actor: ctx.actor,
    title: titleOf(rec),
    description: str(rec.remarks),
    status: toCanonical(rec.status, rec.reworked),
    priority: str(rec.priority) || null,
    assignees: splitMulti(rec.assignedTo ?? null).map((name) => ({ name, email: byName.get(name) ?? null })),
    requester: {
      name: splitMulti(rec.requestedBy ?? null)[0] ?? null,
      email: str(rec.requesterEmail) || null,
      department: splitMulti(rec.department ?? null)[0] ?? null,
    },
    committedDate: str(rec.committedDate) || null,
    techtrackFields: techtrackFields(rec),
    techtrackUrl: ctx.techtrackUrl,
    changedAt: iso(rec.syncChangedAt) ?? (ctx.now ?? new Date()).toISOString(),
    lockToken: ctx.lockToken ?? null,
    comments: ctx.comments ?? [],
    attachments: ctx.attachments ?? [],
  };
}

// ── Portal → TechTrack ──────────────────────────────────────────────────

export interface TicketOut {
  id?: unknown;
  ref?: unknown;
  url?: unknown;
  techtrackId?: unknown;
  origin?: unknown;
  title?: unknown;
  description?: unknown;
  status?: unknown;
  statusLabel?: unknown;
  priority?: unknown;
  type?: unknown;
  category?: unknown;
  requester?: (Person & { department?: string | null }) | null;
  raisedBy?: Person | null;
  assignee?: Person | null;
  createdAt?: unknown;
  updatedAt?: unknown;
  resolvedAt?: unknown;
  dueAt?: unknown;
  reopenCount?: unknown;
  csat?: unknown;
  fields?: unknown;
  comments?: unknown;
  attachments?: unknown;
  lock?: unknown;
}

/** The portal's own fields for display (label/value strings, bounded). */
export function displayFields(t: TicketOut): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  const push = (label: string, value: unknown) => {
    const v = str(value);
    if (label && v && !out.some((x) => x.label === label)) out.push({ label: label.slice(0, 80), value: v.slice(0, 500) });
  };
  push("Ticket", t.ref);
  push("Status", t.statusLabel ?? t.status);
  if (Array.isArray(t.fields)) for (const f of t.fields as { label?: unknown; value?: unknown }[]) push(str(f?.label), f?.value);
  push("Type", t.type);
  push("Category", t.category);
  push("Priority", t.priority);
  push("Raised by", t.raisedBy?.name ?? t.raisedBy?.email);
  push("Requester", [t.requester?.name, t.requester?.department].filter(Boolean).join(", "));
  push("Assigned to", t.assignee?.name ?? t.assignee?.email);
  push("Due", t.dueAt);
  push("CSAT", t.csat);
  return out.slice(0, 40);
}

export interface InboundComment {
  key: string;
  author: Person;
  body: string;
  createdAt: string | null;
  internal: boolean;
}

/** Comments the portal sent, minus the ones that came from TechTrack. */
export function inboundComments(t: TicketOut): InboundComment[] {
  if (!Array.isArray(t.comments)) return [];
  const out: InboundComment[] = [];
  for (const c of t.comments as Record<string, unknown>[]) {
    const key = str(c?.key).slice(0, 100);
    const body = str(c?.body);
    if (!key || !body || key.startsWith("techtrack:")) continue;
    const a = (c.author ?? {}) as Person;
    out.push({ key, author: { name: str(a.name) || null, email: str(a.email).toLowerCase() || null }, body, createdAt: iso(c.createdAt), internal: !!c.internal });
  }
  return out;
}

export function inboundAttachments(t: TicketOut): { key: string; name: string; size: number; url: string | null }[] {
  if (!Array.isArray(t.attachments)) return [];
  return (t.attachments as Record<string, unknown>[])
    .map((a) => {
      const url = str(a?.url);
      return { key: str(a?.key), name: str(a?.name).slice(0, 255), size: Number(a?.size) || 0, url: /^https?:\/\//i.test(url) ? url : null };
    })
    .filter((a) => a.key && a.name && !a.key.startsWith("techtrack:"))
    .slice(0, 100);
}

/**
 * A portal ticket's change → the patch for its linked TechTrack-born Work Item.
 * Status and assignee follow the portal; a change older than ours is ignored.
 * Returns null when nothing changes.
 */
export function patchFromTicket(
  rec: LogRecord,
  source: PortalSource,
  t: TicketOut,
  roster: Member[],
  flow: StatusFlow | undefined,
  now = new Date(),
): { patch: Record<string, LogValue>; changes: string[] } | null {
  const mine = iso(rec.syncChangedAt);
  const theirs = iso(t.updatedAt);
  const older = !!(mine && theirs && new Date(theirs).getTime() < new Date(mine).getTime());
  const patch: Record<string, LogValue> = {};
  const changes: string[] = [];

  if (!older) {
    const st = fromCanonical(t.status);
    if (st && st.status !== str(rec.status)) {
      patch.status = st.status;
      Object.assign(patch, flow ? stampStatus(flow, rec, { ...rec, status: st.status }, istClock(now), PORTAL_LABELS[source]) : {});
      changes.push(`Status ${str(rec.status) || "—"} → ${st.status}`);
    }
    if (st?.reopened && str(rec.reworked) !== "Yes") patch.reworked = "Yes";
    const email = str(t.assignee?.email).toLowerCase();
    const member = email ? roster.find((m) => str(m.email).toLowerCase() === email) : undefined;
    if (member && !splitMulti(rec.assignedTo ?? null).includes(member.name)) {
      // the portal has one assignee: they lead; teammates already on it stay
      patch.assignedTo = joinMulti([member.name, ...splitMulti(rec.assignedTo ?? null)]);
      changes.push(`Assigned to ${member.name}`);
    }
    const due = toDateInput(t.dueAt);
    if (due && !str(rec.committedDate)) patch.committedDate = due;
  }

  const prev = linksOf(rec)[source];
  const ref = str(t.ref) || prev?.ref || null;
  const url = /^https?:\/\//i.test(str(t.url)) ? str(t.url) : prev?.url ?? null;
  const id = str(t.id) || prev?.id || null;
  const link: PortalLink = { id, ref, url, sync: "synced", error: null, changedAt: theirs ?? prev?.changedAt ?? null };
  const nextLinks = withLink(rec, source, link);
  if (nextLinks !== str(rec.portalLinks)) patch.portalLinks = nextLinks;

  // the feed sends a short ticket (no `fields`): it never replaces what a webhook stored
  const fieldsAll = parseJsonObj<Record<string, unknown>>(rec.portalFields);
  if (Array.isArray(t.fields) || !fieldsAll[source]) {
    fieldsAll[source] = displayFields(t);
    const nextFields = JSON.stringify(fieldsAll);
    if (nextFields !== str(rec.portalFields)) patch.portalFields = nextFields;
  }

  if (!Object.keys(patch).length) return null;
  if (changes.length && theirs) patch.syncChangedAt = theirs;
  return { patch, changes };
}
