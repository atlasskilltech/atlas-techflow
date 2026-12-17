/**
 * Shared shapes for the portal sync (lib/sync). No server imports here so the
 * pure mapping rules can be unit tested.
 *
 * Every source (a portal's support tickets, GitHub) turns what it reads into
 * a list of `SyncItem`s. The engine then keeps only the people who belong to
 * the Software Development team and writes them into TechTrack.
 */

/** A person as a source names them. Any of the three may be blank. */
export interface SyncPerson {
  email?: string | null;
  name?: string | null;
  /** A source-specific handle, e.g. a GitHub login. */
  login?: string | null;
  /** What they did on the item. */
  role: SyncRole;
  /** When they did it (latest), if the source knows. */
  at?: Date | null;
}

/**
 * assignee = item assigned to them · replied = wrote on it · resolved = closed it ·
 * author = wrote the code · released = ran the promotion to production.
 */
export type SyncRole = "assignee" | "replied" | "resolved" | "author" | "released";

/** release = a successful "Promote to Production" run (UAT → production). */
export type SyncKind = "ticket" | "commit" | "pr" | "release";

export interface SyncItem {
  /** Source id, e.g. "crm", "career", "github". */
  source: string;
  kind: SyncKind;
  /** Stable id inside the source (ticket id, commit sha, "repo#12"). */
  externalId: string;
  /** Human reference: ticket number, short sha, PR number. */
  ref: string;
  title: string;
  /** Ticket type / category as the portal stores them (raw). */
  itemType?: string | null;
  category?: string | null;
  priority?: string | null;
  /** Normalised: open | in_progress | resolved | closed | reopened | invalid | merged. */
  status: string;
  createdAt: Date | null;
  resolvedAt?: Date | null;
  /** Due date the portal set (TAT), if any. */
  dueAt?: Date | null;
  reopenCount?: number;
  csat?: number | null;
  requester?: string | null;
  requesterDept?: string | null;
  /** The requester's e-mail, when the portal knows it (for the rating request). */
  requesterEmail?: string | null;
  url?: string | null;
  people: SyncPerson[];
  /** The TechTrack Work Item this ticket was raised from (two-way sync), if any. */
  techtrackId?: string | null;
  /** Last change in the source — drives the incremental cursor. */
  updatedAt: Date | null;
}

/** A Software Development team member TechTrack can credit. */
export interface TeamPerson {
  email: string;
  /** Roster name — what KPIs credit ("Assigned to"). */
  name: string;
}

/** Result of one source in one run. */
export interface SourceResult {
  items: SyncItem[];
  /** New cursor to store (ISO date or opaque); null keeps the old one. */
  cursor: string | null;
  /** True when the batch was full and more rows are waiting. */
  more: boolean;
}

/** One source of work. */
export interface SyncSource {
  id: string;
  label: string;
  /** False when its connection settings are missing (it is skipped, not failed). */
  configured(): boolean;
  /** Key its cursor is stored under (defaults to id) — API and DB reads keep separate cursors. */
  stateKey?: string;
  /** How it reads: through the portal's API or straight from its database. */
  mode?: "api" | "db";
  /** Don't run this source more often than this (minutes); default every sync run. */
  minIntervalMin?: number;
  fetch(cursor: string | null, since: Date): Promise<SourceResult>;
}
