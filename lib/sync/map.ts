/**
 * Pure rules of the portal sync: who on the team gets credit for an item, and
 * how an item becomes a TechTrack log record. No DB, no network — unit tested.
 */
import type { LogRecord } from "@/lib/types";
import type { SyncItem, SyncPerson, SyncRole, TeamPerson } from "./types";
import { joinMulti } from "@/lib/log/multi";

/** The TechTrack team type the sync feeds (Software Development). */
export const SYNC_WORKSPACE = "internal";

/** Portal names as they appear on the Platform dropdown. */
export const SOURCE_LABELS: Record<string, string> = {
  crm: "CRM",
  career: "Career Service",
  international: "ATLAS International",
  hr: "HRMS",
  dashboard: "ATLAS Dashboard",
  procurement: "Procurement",
  github: "GitHub",
};

export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

/** Case, spaces and punctuation don't distinguish two spellings of a name or login. */
export function foldName(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

/** Alias lookup: `${source}|${foldedAlias}` or `*|${foldedAlias}` → member email. */
export type AliasMap = Map<string, string>;

export function aliasKey(source: string, alias: string): string {
  return `${source}|${foldName(alias)}`;
}

/** The team member a person a source named is, or null if they're not on the team. */
export function matchPerson(
  person: SyncPerson,
  source: string,
  team: TeamPerson[],
  aliases: AliasMap = new Map(),
): TeamPerson | null {
  const byEmail = (email: string | null | undefined) => {
    const e = String(email ?? "").trim().toLowerCase();
    return e ? (team.find((t) => t.email.toLowerCase() === e) ?? null) : null;
  };
  const viaAlias = (alias: string | null | undefined) => {
    if (!alias || !foldName(alias)) return null;
    const mail = aliases.get(aliasKey(source, alias)) ?? aliases.get(aliasKey("*", alias));
    return mail ? byEmail(mail) : null;
  };
  const byName = (name: string | null | undefined) => {
    const f = foldName(name);
    if (!f) return null;
    const hits = team.filter((t) => foldName(t.name) === f || foldName(t.email.split("@")[0]) === f);
    return hits.length === 1 ? hits[0] : null; // never guess between two people
  };
  return (
    byEmail(person.email) ??
    viaAlias(person.email) ??
    viaAlias(person.login) ??
    viaAlias(person.name) ??
    byName(person.login) ??
    byName(person.name) ??
    byName(emailHandle(person.email)) ??
    byHandlePrefix(person.login, team) ??
    byHandlePrefix(emailHandle(person.email), team)
  );
}

/** Local part of an e-mail; GitHub's "12345+login@users.noreply.github.com" gives the login. */
export function emailHandle(email: string | null | undefined): string {
  const local = String(email ?? "").trim().toLowerCase().split("@")[0] ?? "";
  return local.includes("+") ? local.slice(local.indexOf("+") + 1) : local;
}

/**
 * A handle that is a member's full name plus a suffix ("prasunpakhira19",
 * "aamirkhan1600-atlas", "SushantAmin17") is that member. Only a full name of
 * two or more words and at least 8 letters counts, and only when exactly one
 * member fits — never a guess between two people, never a first name alone.
 */
export function byHandlePrefix(handle: string | null | undefined, team: TeamPerson[]): TeamPerson | null {
  const h = foldName(handle);
  if (h.length < 8) return null;
  const hits = team.filter((t) => {
    const words = String(t.name ?? "").trim().split(/\s+/).filter(Boolean);
    const full = foldName(t.name);
    return words.length >= 2 && full.length >= 8 && h.startsWith(full);
  });
  return hits.length === 1 ? hits[0] : null;
}

/** Bots and shared accounts are not people. */
const NOT_A_PERSON = /(noreply@anthropic\.com|\[bot\]|^claude$|github-actions|dependabot)/i;

/**
 * GitHub logins the data itself ties to a member: a commit carries both the
 * author's login and their e-mail, so when the e-mail is a member's, every
 * pull request from that login (which has no e-mail) is theirs too.
 */
export function learnedLogins(items: SyncItem[], team: TeamPerson[], aliases: AliasMap = new Map()): Map<string, string> {
  const out = new Map<string, string>();
  for (const item of items) {
    if (item.source !== "github") continue;
    for (const p of item.people) {
      const login = String(p.login ?? "").trim();
      const email = String(p.email ?? "").trim().toLowerCase();
      if (!login || !email || NOT_A_PERSON.test(login)) continue;
      const m = team.find((t) => t.email.toLowerCase() === email);
      if (!m || aliases.has(aliasKey("github", login))) continue;
      out.set(login, m.email.toLowerCase());
    }
  }
  return out;
}

export interface Credit {
  member: TeamPerson;
  roles: Set<SyncRole>;
  lastAt: Date | null;
}

/** Every team member who worked the item, with what they did. */
export function creditsFor(item: SyncItem, team: TeamPerson[], aliases?: AliasMap): Credit[] {
  const byEmail = new Map<string, Credit>();
  for (const p of item.people) {
    const m = matchPerson(p, item.source, team, aliases);
    if (!m) continue;
    const key = m.email.toLowerCase();
    const c = byEmail.get(key) ?? { member: m, roles: new Set<SyncRole>(), lastAt: null };
    c.roles.add(p.role);
    if (p.at && (!c.lastAt || p.at > c.lastAt)) c.lastAt = p.at;
    byEmail.set(key, c);
  }
  return [...byEmail.values()];
}

/** Prefix of old rows stored under a GitHub handle (no longer written; merged into the member or hidden when read). */
export const OUTSIDE_PREFIX = "github:";

/**
 * The one person a KPI record is credited to (a log row has one "Assigned to"):
 * whoever resolved it, else the assignee, else the latest team member to reply,
 * else the code author. Everyone else still shows on the Portal Activity page.
 */
export function primaryCredit(credits: Credit[]): Credit | null {
  const order: SyncRole[] = ["released", "resolved", "assignee", "replied", "author"];
  for (const role of order) {
    const hits = credits.filter((c) => c.roles.has(role));
    if (hits.length) {
      return hits.sort((a, b) => (b.lastAt?.getTime() ?? 0) - (a.lastAt?.getTime() ?? 0))[0];
    }
  }
  return null;
}

const WORK_TYPES: Record<string, string> = {
  new_feature: "Feature",
  enhancement: "Enhancement",
  configuration: "Support",
  data_correction: "Support",
  data_request: "Support",
  access: "Support",
  integration: "Integration / API",
  maintenance: "Infrastructure / DevOps",
  query: "Support",
};

/** A ticket's type key, whatever spelling a portal uses ("BUG_FIX", "Bug Fixing", "bug_fix"). */
export function typeKey(item: Pick<SyncItem, "itemType">): string {
  const raw = String(item.itemType ?? "").trim().toLowerCase();
  if (!raw) return "";
  if (/bug/.test(raw)) return "bug_fix";
  if (/feature/.test(raw)) return "new_feature";
  if (/enhanc|change/.test(raw)) return "enhancement";
  if (/config|setup/.test(raw)) return "configuration";
  if (/data.*(correct|clean)/.test(raw)) return "data_correction";
  if (/report|data/.test(raw)) return "data_request";
  if (/access|user/.test(raw)) return "access";
  if (/integrat/.test(raw)) return "integration";
  if (/perform/.test(raw)) return "performance";
  if (/mainten/.test(raw)) return "maintenance";
  if (/secur|compl/.test(raw)) return "security";
  if (/query|training|question/.test(raw)) return "query";
  return raw.replace(/[^a-z0-9]+/g, "_");
}

/**
 * Which TechTrack log a ticket feeds. Requests to build or change something
 * are Work Items; everything else a portal user reports (bugs, errors, access,
 * performance, untyped issues) is a Bug / Incident with an SLA.
 */
export function logKeyFor(item: SyncItem): "bugs" | "workItems" | null {
  if (item.kind !== "ticket") return null;
  const t = typeKey(item);
  if (t && WORK_TYPES[t]) return "workItems";
  if (t === "bug_fix" || t === "performance" || t === "security") return "bugs";
  if (/feature|enhancement|change request/i.test(String(item.category ?? ""))) return "workItems";
  return "bugs";
}

/** Portal priority → TechTrack severity (urgent→P1, high→P2, medium/normal→P3, low→P4). */
export function severityFor(priority: unknown): string {
  const p = String(priority ?? "").toLowerCase();
  if (/urgent|critical|p1/.test(p)) return "P1 - Critical";
  if (/high|p2/.test(p)) return "P2 - High";
  if (/low|p4/.test(p)) return "P4 - Low";
  return "P3 - Medium";
}

const TZ = "Asia/Kolkata";

function parts(d: Date): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d)) {
    out[p.type] = p.value;
  }
  return out;
}

/** "YYYY-MM-DDTHH:mm" in IST — the value a datetime field holds. */
export function istDateTime(d: Date | null | undefined): string | null {
  if (!d || isNaN(d.getTime())) return null;
  const p = parts(d);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** "YYYY-MM-DD" in IST — the value a date field holds. */
export function istDate(d: Date | null | undefined): string | null {
  const s = istDateTime(d);
  return s ? s.slice(0, 10) : null;
}

const DONE = new Set(["resolved", "closed", "invalid", "merged"]);

/**
 * A portal's status, whatever its spelling ("In Progress", "in-progress", "Completed",
 * "Re-opened", "Cancelled"), as one of: open | in_progress | on_hold | resolved | closed |
 * reopened | invalid | merged. Unknown statuses are kept (snake_case) and count as not done.
 */
export function normStatus(value: unknown): string {
  const raw = String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!raw) return "open";
  if (/^re_?open/.test(raw)) return "reopened";
  if (/^(resolved|fixed|done|completed?|solved)$/.test(raw)) return "resolved";
  if (/^closed?$/.test(raw)) return "closed";
  if (/^(invalid|cancell?ed|rejected|duplicate|wont_?fix|not_?an?_?issue|spam)$/.test(raw)) return "invalid";
  if (/^(merged)$/.test(raw)) return "merged";
  if (/^(in_?progress|wip|working|under_?progress|ongoing|assigned|in_?review|testing|qa)$/.test(raw)) return "in_progress";
  if (/^(on_?hold|hold|paused|waiting|awaiting.*|pending_.*)$/.test(raw)) return "on_hold";
  if (/^(open|new|pending|to_?do|raised|submitted)$/.test(raw)) return "open";
  return raw;
}

export function isDone(status: string): boolean {
  return DONE.has(status);
}

/**
 * The Work Item Log status for a portal status (the log's own list: To do,
 * In progress, On hold, In review, Done). Re-opened work is back to To do;
 * anything the portal has closed (resolved, closed, cancelled, merged) is Done.
 */
export function workStatusFor(status: string): string {
  const s = normStatus(status);
  if (isDone(s)) return "Done";
  if (s === "in_progress") return "In progress";
  if (s === "on_hold") return "On hold";
  return "To do";
}

/** Stable TechTrack record id for an item — re-syncing updates, never duplicates. */
export function recordIdFor(item: Pick<SyncItem, "source" | "externalId">): string {
  return `sync:${item.source}:${item.externalId}`.slice(0, 128);
}

/** Item key for the activity table. */
export function itemKeyFor(item: Pick<SyncItem, "source" | "kind" | "externalId">): string {
  return `${item.source}:${item.kind}:${item.externalId}`.slice(0, 160);
}

/** Fields the sync owns on a record. Anything else (story points, ratings typed by hand) is kept. */
export const SYNC_OWNED_FIELDS = [
  "reportedAt",
  "platform",
  "severity",
  "assignedTo",
  "resolvedAt",
  "reopened",
  "remarks",
  "dateCreated",
  "createdTime",
  "workItem",
  "workType",
  "status",
  "completedDate",
  "reworked",
  "syncPortal",
  "syncRef",
  "syncStatus",
  "syncUrl",
  // Release Log rows made from merged pull requests
  "releaseDate",
  "releasedAt",
  "version",
  "releasedBy",
  "developers",
] as const;

/**
 * Filled by the sync only while blank, so a value typed by hand stays:
 * the department that reported a bug, and a release's type and outcome.
 */
const SYNC_FILL_IF_BLANK = ["reportedBy", "releaseType", "outcome", "requesterEmail"] as const;

/** Release type given to a promotion to production. */
export const SYNC_RELEASE_TYPE = "Production release";

/**
 * The Platform a UAT repository deploys, as the portals' tickets name it, so a
 * release and the bugs reported after it meet on the same platform. Any other
 * repository keeps its own name.
 */
export const REPO_PLATFORMS: Record<string, string> = {
  "uat-crm": "CRM",
  atlas_crm: "CRM",
  "uat-carrerservice": "Career Service",
  "uat-careerservice": "Career Service",
  "uat-international": "ATLAS International",
  "uat-hr": "HRMS",
  "uat-dashboard": "ATLAS Dashboard",
  "uat-admissions": "Admissions portal",
  "uat-learnx": "Academics / LMS platform",
  "uat-webinsight": "Web Insights",
  procurement: "Procurement",
  "atlas-techflow": "TechTrack",
};

export function platformForRepo(repo: string): string {
  return REPO_PLATFORMS[repo.trim().toLowerCase()] ?? repo.trim();
}

/**
 * The TechTrack log record for an item, credited to `owner`: tickets, and
 * promotions to production (with the team members whose code shipped). Null otherwise.
 */
export function recordFor(
  item: SyncItem,
  owner: string,
  developers: string[] = [],
): { logKey: "bugs" | "workItems" | "releases"; record: LogRecord } | null {
  if (item.kind === "release") return { logKey: "releases", record: releaseRecordFor(item, owner, developers) };
  const logKey = logKeyFor(item);
  if (!logKey) return null;
  const portal = sourceLabel(item.source);
  const done = isDone(item.status);
  const reopened = (item.reopenCount ?? 0) > 0 ? "Yes" : "No";
  const by = [item.requester, item.requesterDept].filter(Boolean).join(", ");
  const remarks = `[${portal} ${item.ref}] ${item.title}${by ? ` · Raised by ${by}` : ""} · ${item.status.replace(/_/g, " ")}`;
  const common = {
    id: recordIdFor(item),
    source: "sync" as const,
    platform: portal,
    assignedTo: owner,
    remarks: remarks.slice(0, 500),
    syncPortal: portal,
    syncRef: item.ref,
    syncStatus: item.status,
    syncUrl: item.url ?? null,
    ...(item.requesterEmail ? { requesterEmail: item.requesterEmail.trim().toLowerCase() } : {}),
    // the requester's rating in the portal, on bugs and work items alike
    ...(item.csat && item.csat >= 1 && item.csat <= 5 ? { stakeholderRating: item.csat } : {}),
  };
  if (logKey === "bugs") {
    return {
      logKey,
      record: {
        ...common,
        reportedAt: istDateTime(item.createdAt),
        severity: severityFor(item.priority),
        resolvedAt: done ? istDateTime(item.resolvedAt ?? item.updatedAt) : null,
        reopened,
        reportedBy: reportedByFor(item),
      },
    };
  }
  const record: LogRecord = {
    ...common,
    dateCreated: istDate(item.createdAt),
    // when the ticket was raised on the portal, not when TechTrack read it
    createdTime: istDateTime(item.createdAt),
    workItem: `${item.ref} — ${item.title}`.slice(0, 300),
    workType: WORK_TYPES[typeKey(item)] ?? "Support",
    status: workStatusFor(item.status),
    completedDate: done ? istDate(item.resolvedAt ?? item.updatedAt) : null,
    reworked: reopened,
  };
  // The portal's due date (TAT) is the date the work was committed for.
  const due = istDate(item.dueAt);
  if (due) record.committedDate = due;
  return { logKey, record };
}

/** A Release Log row for a promotion to production, credited to whoever ran it. */
function releaseRecordFor(item: SyncItem, owner: string, developers: string[]): LogRecord {
  const repo = String(item.category ?? "").trim() || item.ref.split(" ")[0];
  const at = item.resolvedAt ?? item.updatedAt;
  return {
    id: recordIdFor(item),
    source: "sync",
    releaseDate: istDate(at),
    releasedAt: istDateTime(at),
    platform: platformForRepo(repo),
    version: item.ref,
    releasedBy: owner,
    developers: joinMulti(developers.length ? developers : [owner]),
    releaseType: SYNC_RELEASE_TYPE,
    outcome: "Successful",
    remarks: `[GitHub ${item.ref}] ${item.title}`.slice(0, 500),
    syncPortal: sourceLabel(item.source),
    syncRef: item.ref,
    syncStatus: item.status,
    syncUrl: item.url ?? null,
  };
}

/** Who reported a synced bug: the requester's department, else the portal it came from. */
export function reportedByFor(item: Pick<SyncItem, "requesterDept" | "source">): string {
  return String(item.requesterDept ?? "").trim() || sourceLabel(item.source);
}

/** A synced bug saved before "Reported by" was filled shows its portal there. */
export function withReportedBy<T extends Record<string, unknown>>(logKey: string, rec: T): T {
  if (logKey !== "bugs" || rec.source !== "sync" || String(rec.reportedBy ?? "").trim()) return rec;
  const portal = String(rec.syncPortal ?? rec.platform ?? "").trim();
  return portal ? { ...rec, reportedBy: portal } : rec;
}

/** Merge a fresh sync record over what's stored: sync fields win, hand-entered fields stay. */
export function mergeRecord(stored: Record<string, unknown> | null, fresh: LogRecord): LogRecord {
  if (!stored) return fresh;
  const out: Record<string, unknown> = { ...stored };
  for (const k of SYNC_OWNED_FIELDS) if (k in fresh || k in stored) out[k] = fresh[k] ?? null;
  // the portal's value wins when it has one; otherwise a value typed by hand stays
  if (fresh.stakeholderRating != null) out.stakeholderRating = fresh.stakeholderRating;
  if (fresh.committedDate != null) out.committedDate = fresh.committedDate;
  for (const k of SYNC_FILL_IF_BLANK) {
    if (fresh[k] != null && fresh[k] !== "" && !String(stored[k] ?? "").trim()) out[k] = fresh[k];
  }
  out.id = fresh.id;
  out.source = "sync";
  return out as LogRecord;
}

/**
 * Other GitHub logins confirmed by the team lead (no name or e-mail ties them
 * to the member). Matched to the roster by the member's name, so a changed
 * e-mail doesn't break them; an alias saved under Aliases wins.
 */
export const KNOWN_ALIASES: { alias: string; member: string }[] = [
  { alias: "MerajAhemad", member: "Meraj Syed" },
  { alias: "MujtabaMK", member: "Mujtaba Khan" },
  { alias: "MujtabaISDI", member: "Mujtaba Khan" },
];

export function withKnownAliases(aliases: AliasMap, team: TeamPerson[]): AliasMap {
  for (const { alias, member } of KNOWN_ALIASES) {
    const hits = team.filter((t) => foldName(t.name) === foldName(member));
    const key = aliasKey("*", alias);
    if (hits.length === 1 && !aliases.has(key) && !aliases.has(aliasKey("github", alias))) {
      aliases.set(key, hits[0].email.toLowerCase());
    }
  }
  return aliases;
}
