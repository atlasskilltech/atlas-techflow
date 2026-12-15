/**
 * Claude Projects storage (MySQL, `_techtrack` tables only). SERVER-ONLY.
 * Secrets (GitHub tokens, Anthropic Admin keys) are stored encrypted and never
 * sent to the browser; a push account's key is stored only as a SHA-256 hash.
 */
import { createHash, randomBytes } from "node:crypto";
import type { RowDataPacket } from "mysql2";
import { ensureSchema, getPool } from "@/lib/db/mysql";
import { decryptSecret, encryptSecret, loadConnections } from "@/lib/sync/connections";
import { uid } from "@/lib/utils";
import { classifyProject, projectStats, sessionUrl, weeklyActivity } from "./detect";
import type {
  AccountKind,
  ClaudeAccountView,
  ClaudeEvent,
  ClaudeProject,
  ManagedMode,
  ProjectDetail,
  ProjectKind,
  UsageTotals,
} from "./types";

export const ACCOUNT_KINDS: AccountKind[] = ["github", "anthropic", "push"];
export const PROJECT_KINDS: ProjectKind[] = ["repo", "portal", "other"];
export const MANAGED_MODES: ManagedMode[] = ["auto", "claude", "manual"];

const iso = (v: unknown): string | null => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return isNaN(d.getTime()) ? null : d.toISOString();
};
const parseList = (v: unknown): string[] => {
  try {
    const x = JSON.parse(String(v ?? "[]"));
    return Array.isArray(x) ? x.map(String) : [];
  } catch {
    return [];
  }
};
export const hashKey = (key: string) => createHash("sha256").update(key.trim()).digest("hex");

// ── accounts ────────────────────────────────────────────────────────────

export interface ClaudeAccount {
  id: string;
  name: string;
  kind: AccountKind;
  owner: string;
  repos: string;
  /** Decrypted token / admin key (blank when not set). */
  secret: string;
  enabled: boolean;
  cursorAt: string | null;
  lastSyncAt: string | null;
  lastStatus: "ok" | "error" | "never";
  lastMessage: string;
  createdAt: string | null;
}

function rowToAccount(r: RowDataPacket): ClaudeAccount {
  return {
    id: String(r.account_id),
    name: String(r.name),
    kind: (ACCOUNT_KINDS.includes(r.kind) ? r.kind : "github") as AccountKind,
    owner: String(r.owner ?? ""),
    repos: String(r.repos ?? ""),
    secret: decryptSecret(r.secret),
    enabled: Number(r.enabled) === 1,
    cursorAt: r.cursor_at ? String(r.cursor_at) : null,
    lastSyncAt: iso(r.last_sync_at),
    lastStatus: r.last_status === "ok" || r.last_status === "error" ? r.last_status : "never",
    lastMessage: String(r.last_message ?? ""),
    createdAt: iso(r.created_at),
  };
}

export async function listAccounts(): Promise<ClaudeAccount[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT * FROM claude_accounts_techtrack ORDER BY created_at, name");
  return rows.map(rowToAccount);
}

export async function getAccount(id: string): Promise<ClaudeAccount | null> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>("SELECT * FROM claude_accounts_techtrack WHERE account_id = ?", [id]);
  return rows.length ? rowToAccount(rows[0]) : null;
}

/** The GitHub token an account reads with: its own, else the Portal Activity GitHub connection, else the env. */
export async function githubTokenFor(a: ClaudeAccount): Promise<{ token: string; shared: boolean }> {
  if (a.secret) return { token: a.secret, shared: false };
  const conn = (await loadConnections()).get("github");
  const token = (conn?.secret || process.env.SYNC_GITHUB_TOKEN || process.env.GITHUB_TOKEN || "").trim();
  return { token, shared: true };
}

export function accountView(a: ClaudeAccount, sharedAvailable: boolean): ClaudeAccountView {
  return {
    id: a.id,
    name: a.name,
    kind: a.kind,
    owner: a.owner,
    repos: a.repos,
    enabled: a.enabled,
    hasSecret: Boolean(a.secret),
    secretHint: a.secret ? `…${a.secret.slice(-4)}` : "",
    usesSharedToken: a.kind === "github" && !a.secret && sharedAvailable,
    lastSyncAt: a.lastSyncAt,
    lastStatus: a.lastStatus,
    lastMessage: a.lastMessage,
    createdAt: a.createdAt,
  };
}

/** Create an account. A push account gets a key, returned ONCE (only its hash is kept). */
export async function createAccount(input: {
  name: string;
  kind: AccountKind;
  owner?: string;
  repos?: string;
  secret?: string;
}): Promise<{ id: string; pushKey: string | null }> {
  await ensureSchema();
  const id = uid("cacct");
  const pushKey = input.kind === "push" ? `ccp_${randomBytes(24).toString("base64url")}` : null;
  const secret = (input.secret ?? "").trim();
  await getPool().query(
    `INSERT INTO claude_accounts_techtrack (account_id, name, kind, owner, repos, secret, push_key_hash, enabled, last_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'never')`,
    [
      id,
      input.name.trim(),
      input.kind,
      (input.owner ?? "").trim() || null,
      (input.repos ?? "").trim() || null,
      secret ? encryptSecret(secret) : null,
      pushKey ? hashKey(pushKey) : null,
    ],
  );
  return { id, pushKey };
}

/** Update an account. A blank `secret` keeps the saved one; `clearSecret` removes it. */
export async function updateAccount(
  id: string,
  patch: { name?: string; owner?: string; repos?: string; secret?: string; clearSecret?: boolean; enabled?: boolean },
): Promise<void> {
  await ensureSchema();
  const sets: string[] = [];
  const vals: unknown[] = [];
  if (patch.name !== undefined) {
    sets.push("name = ?");
    vals.push(patch.name.trim());
  }
  if (patch.owner !== undefined) {
    sets.push("owner = ?");
    vals.push(patch.owner.trim() || null);
  }
  if (patch.repos !== undefined) {
    sets.push("repos = ?");
    vals.push(patch.repos.trim() || null);
  }
  if (patch.clearSecret) sets.push("secret = NULL");
  else if (patch.secret && patch.secret.trim()) {
    sets.push("secret = ?");
    vals.push(encryptSecret(patch.secret.trim()));
  }
  if (patch.enabled !== undefined) {
    sets.push("enabled = ?");
    vals.push(patch.enabled ? 1 : 0);
  }
  if (!sets.length) return;
  await getPool().query(`UPDATE claude_accounts_techtrack SET ${sets.join(", ")} WHERE account_id = ?`, [...vals, id]);
}

/** Issue a new push key (the old one stops working). */
export async function rotatePushKey(id: string): Promise<string> {
  const key = `ccp_${randomBytes(24).toString("base64url")}`;
  await getPool().query("UPDATE claude_accounts_techtrack SET push_key_hash = ? WHERE account_id = ? AND kind = 'push'", [hashKey(key), id]);
  return key;
}

export async function accountByPushKey(key: string): Promise<ClaudeAccount | null> {
  if (!key || !key.startsWith("ccp_")) return null;
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    "SELECT * FROM claude_accounts_techtrack WHERE kind = 'push' AND enabled = 1 AND push_key_hash = ? LIMIT 1",
    [hashKey(key)],
  );
  return rows.length ? rowToAccount(rows[0]) : null;
}

/** Delete an account with the projects, activity and usage it brought in (projects added by hand stay). */
export async function deleteAccount(id: string): Promise<void> {
  await ensureSchema();
  const pool = getPool();
  await pool.query(
    "DELETE e FROM claude_events_techtrack e JOIN claude_projects_techtrack p ON p.project_id = e.project_id WHERE p.account_id = ? AND p.source <> 'manual'",
    [id],
  );
  await pool.query("DELETE FROM claude_projects_techtrack WHERE account_id = ? AND source <> 'manual'", [id]);
  await pool.query("UPDATE claude_projects_techtrack SET account_id = NULL WHERE account_id = ?", [id]);
  await pool.query("DELETE FROM claude_usage_techtrack WHERE account_id = ?", [id]);
  await pool.query("DELETE FROM claude_accounts_techtrack WHERE account_id = ?", [id]);
}

export async function recordSync(id: string, ok: boolean, message: string, cursorAt?: string | null): Promise<void> {
  await getPool().query(
    `UPDATE claude_accounts_techtrack SET last_sync_at = NOW(), last_status = ?, last_message = ?${cursorAt !== undefined ? ", cursor_at = ?" : ""} WHERE account_id = ?`,
    cursorAt !== undefined ? [ok ? "ok" : "error", message.slice(0, 2000), cursorAt, id] : [ok ? "ok" : "error", message.slice(0, 2000), id],
  );
}

// ── projects ────────────────────────────────────────────────────────────

export interface SyncedProject {
  id: string;
  accountId: string;
  source: "github" | "push";
  fullName: string;
  name: string;
  description?: string | null;
  url?: string | null;
  homepage?: string | null;
  language?: string | null;
  defaultBranch?: string | null;
}

/** Insert or refresh a synced project. Fields people edit (name shown, type, managed, notes, hidden) are never overwritten. */
export async function upsertSyncedProject(p: SyncedProject): Promise<void> {
  await getPool().query(
    `INSERT INTO claude_projects_techtrack (project_id, account_id, source, full_name, name, description, url, homepage, language, default_branch)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE account_id = COALESCE(account_id, VALUES(account_id)), full_name = VALUES(full_name),
       name = VALUES(name), description = COALESCE(VALUES(description), description), url = COALESCE(VALUES(url), url),
       homepage = COALESCE(homepage, VALUES(homepage)), language = COALESCE(VALUES(language), language),
       default_branch = COALESCE(VALUES(default_branch), default_branch)`,
    [
      p.id,
      p.accountId,
      p.source,
      p.fullName,
      p.name,
      p.description || null,
      p.url || null,
      p.homepage || null,
      p.language || null,
      p.defaultBranch || null,
    ],
  );
}

export async function createManualProject(input: {
  name: string;
  kind: ProjectKind;
  managedMode: ManagedMode;
  url?: string;
  homepage?: string;
  description?: string;
  notes?: string;
  fullName?: string | null;
}): Promise<string> {
  await ensureSchema();
  const id = uid("cproj");
  await getPool().query(
    `INSERT INTO claude_projects_techtrack (project_id, source, full_name, name, kind, managed_mode, url, homepage, description, notes)
     VALUES (?, 'manual', ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.fullName || null,
      input.name.trim(),
      input.kind,
      input.managedMode,
      input.url || null,
      input.homepage || null,
      input.description || null,
      input.notes || null,
    ],
  );
  return id;
}

export interface ProjectPatch {
  displayName?: string;
  kind?: ProjectKind;
  managedMode?: ManagedMode;
  homepage?: string;
  url?: string;
  description?: string;
  notes?: string;
  hidden?: boolean;
}

export async function updateProject(id: string, patch: ProjectPatch): Promise<void> {
  await ensureSchema();
  const map: [keyof ProjectPatch, string, (v: unknown) => unknown][] = [
    ["displayName", "display_name", (v) => String(v).trim() || null],
    ["kind", "kind", (v) => v],
    ["managedMode", "managed_mode", (v) => v],
    ["homepage", "homepage", (v) => String(v).trim() || null],
    ["url", "url", (v) => String(v).trim() || null],
    ["description", "description", (v) => String(v).trim() || null],
    ["notes", "notes", (v) => String(v).trim() || null],
    ["hidden", "hidden", (v) => (v ? 1 : 0)],
  ];
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, col, f] of map) {
    if (patch[k] === undefined) continue;
    sets.push(`${col} = ?`);
    vals.push(f(patch[k]));
  }
  if (!sets.length) return;
  await getPool().query(`UPDATE claude_projects_techtrack SET ${sets.join(", ")} WHERE project_id = ?`, [...vals, id]);
}

/** Delete a project and its activity. */
export async function deleteProject(id: string): Promise<void> {
  await ensureSchema();
  await getPool().query("DELETE FROM claude_events_techtrack WHERE project_id = ?", [id]);
  await getPool().query("DELETE FROM claude_projects_techtrack WHERE project_id = ?", [id]);
}

// ── events ──────────────────────────────────────────────────────────────

export async function saveEvents(events: ClaudeEvent[]): Promise<number> {
  if (!events.length) return 0;
  const pool = getPool();
  for (let i = 0; i < events.length; i += 200) {
    const batch = events.slice(i, i + 200);
    await pool.query(
      `INSERT INTO claude_events_techtrack (event_id, project_id, kind, title, author, at, url, is_claude, sessions, state, branch)
       VALUES ?
       ON DUPLICATE KEY UPDATE title = VALUES(title), state = VALUES(state), is_claude = GREATEST(is_claude, VALUES(is_claude)),
         sessions = VALUES(sessions), branch = COALESCE(branch, VALUES(branch)), url = COALESCE(VALUES(url), url)`,
      [
        batch.map((e) => [
          e.id.slice(0, 255),
          e.projectId,
          e.kind,
          e.title.slice(0, 500),
          e.author.slice(0, 255) || null,
          e.at ? new Date(e.at) : null,
          e.url,
          e.claude ? 1 : 0,
          JSON.stringify(e.sessions),
          e.state ?? null,
          e.branch ? e.branch.slice(0, 255) : null,
        ]),
      ],
    );
  }
  return events.length;
}

function rowToEvent(r: RowDataPacket): ClaudeEvent {
  return {
    id: String(r.event_id),
    projectId: String(r.project_id),
    kind: r.kind,
    title: String(r.title ?? ""),
    author: String(r.author ?? ""),
    at: iso(r.at),
    url: r.url ?? null,
    claude: Number(r.is_claude) === 1,
    sessions: parseList(r.sessions),
    state: r.state ?? null,
    branch: r.branch ?? null,
  };
}

// ── reads ───────────────────────────────────────────────────────────────

function rowToProject(r: RowDataPacket, events: ClaudeEvent[], accountName: string): ClaudeProject {
  const stats = projectStats(events);
  const managedMode = (MANAGED_MODES.includes(r.managed_mode) ? r.managed_mode : "auto") as ManagedMode;
  const { managed, reason } = classifyProject(stats, managedMode);
  const name = String(r.name);
  return {
    id: String(r.project_id),
    accountId: r.account_id ?? null,
    accountName,
    source: r.source === "github" || r.source === "push" ? r.source : "manual",
    fullName: String(r.full_name ?? ""),
    name,
    displayName: String(r.display_name ?? "") || name,
    description: String(r.description ?? ""),
    kind: (PROJECT_KINDS.includes(r.kind) ? r.kind : "repo") as ProjectKind,
    managedMode,
    managed,
    managedReason: reason,
    url: r.url ?? null,
    homepage: r.homepage ?? null,
    language: r.language ?? null,
    defaultBranch: r.default_branch ?? null,
    notes: String(r.notes ?? ""),
    hidden: Number(r.hidden) === 1,
    stats,
    updatedAt: iso(r.updated_at),
  };
}

/** Every project with its stats. */
export async function listProjects(): Promise<ClaudeProject[]> {
  await ensureSchema();
  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>("SELECT * FROM claude_projects_techtrack");
  const [evRows] = await pool.query<RowDataPacket[]>(
    "SELECT event_id, project_id, kind, '' AS title, author, at, NULL AS url, is_claude, sessions, state, NULL AS branch FROM claude_events_techtrack",
  );
  const accounts = new Map((await listAccounts()).map((a) => [a.id, a.name]));
  const byProject = new Map<string, ClaudeEvent[]>();
  for (const r of evRows) {
    const e = rowToEvent(r);
    (byProject.get(e.projectId) ?? byProject.set(e.projectId, []).get(e.projectId)!).push(e);
  }
  return rows.map((r) => rowToProject(r, byProject.get(String(r.project_id)) ?? [], accounts.get(r.account_id) ?? ""));
}

/** One project with its summary: weekly activity, recent work, sessions, contributors. */
export async function projectDetail(id: string): Promise<ProjectDetail | null> {
  await ensureSchema();
  const pool = getPool();
  const [rows] = await pool.query<RowDataPacket[]>("SELECT * FROM claude_projects_techtrack WHERE project_id = ?", [id]);
  if (!rows.length) return null;
  const [evRows] = await pool.query<RowDataPacket[]>(
    "SELECT * FROM claude_events_techtrack WHERE project_id = ? ORDER BY at DESC",
    [id],
  );
  const events = evRows.map(rowToEvent);
  const account = rows[0].account_id ? await getAccount(String(rows[0].account_id)) : null;
  const base = rowToProject(rows[0], events, account?.name ?? "");

  const sessions = new Map<string, { firstAt: number; lastAt: number; items: number }>();
  for (const e of events) {
    const t = e.at ? Date.parse(e.at) : NaN;
    for (const s of e.sessions) {
      const cur = sessions.get(s) ?? { firstAt: Infinity, lastAt: -Infinity, items: 0 };
      cur.items++;
      if (!isNaN(t)) {
        cur.firstAt = Math.min(cur.firstAt, t);
        cur.lastAt = Math.max(cur.lastAt, t);
      }
      sessions.set(s, cur);
    }
  }
  const people = new Map<string, { commits: number; claude: number }>();
  for (const e of events) {
    if (e.kind !== "commit") continue;
    const who = e.claude ? "Claude" : e.author || "Unknown";
    const cur = people.get(who) ?? { commits: 0, claude: 0 };
    cur.commits++;
    if (e.claude) cur.claude++;
    people.set(who, cur);
  }
  return {
    ...base,
    weekly: weeklyActivity(events, 12),
    recent: events.slice(0, 40),
    sessionList: [...sessions.entries()]
      .map(([sid, v]) => ({
        id: sid,
        url: sessionUrl(sid),
        firstAt: isFinite(v.firstAt) ? new Date(v.firstAt).toISOString() : null,
        lastAt: isFinite(v.lastAt) ? new Date(v.lastAt).toISOString() : null,
        items: v.items,
      }))
      .sort((a, b) => (b.lastAt ?? "").localeCompare(a.lastAt ?? ""))
      .slice(0, 50),
    topContributors: [...people.entries()]
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.commits - a.commits)
      .slice(0, 10),
  };
}

// ── Claude Code usage (Anthropic Console accounts) ───────────────────────

export interface UsageRow {
  day: string;
  actor: string;
  sessions: number;
  linesAdded: number;
  linesRemoved: number;
  commits: number;
  prs: number;
  costCents: number;
}

export async function saveUsage(accountId: string, rows: UsageRow[]): Promise<void> {
  if (!rows.length) return;
  await getPool().query(
    `INSERT INTO claude_usage_techtrack (account_id, day, actor, sessions, lines_added, lines_removed, commits, prs, cost_cents)
     VALUES ?
     ON DUPLICATE KEY UPDATE sessions = VALUES(sessions), lines_added = VALUES(lines_added), lines_removed = VALUES(lines_removed),
       commits = VALUES(commits), prs = VALUES(prs), cost_cents = VALUES(cost_cents)`,
    [rows.map((r) => [accountId, r.day, r.actor.slice(0, 255), r.sessions, r.linesAdded, r.linesRemoved, r.commits, r.prs, r.costCents])],
  );
}

/** Claude Code usage per Console account over the last `days` days. */
export async function usageTotals(days = 30): Promise<UsageTotals[]> {
  await ensureSchema();
  const [rows] = await getPool().query<RowDataPacket[]>(
    `SELECT account_id, actor, COUNT(DISTINCT day) AS days, SUM(sessions) AS sessions, SUM(lines_added) AS la,
       SUM(lines_removed) AS lr, SUM(commits) AS commits, SUM(prs) AS prs, SUM(cost_cents) AS cost
     FROM claude_usage_techtrack WHERE day >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
     GROUP BY account_id, actor`,
    [days],
  );
  const names = new Map((await listAccounts()).map((a) => [a.id, a.name]));
  const out = new Map<string, UsageTotals>();
  for (const r of rows) {
    const id = String(r.account_id);
    const t =
      out.get(id) ??
      out
        .set(id, {
          accountId: id,
          accountName: names.get(id) ?? id,
          days: 0,
          sessions: 0,
          linesAdded: 0,
          linesRemoved: 0,
          commits: 0,
          prs: 0,
          costCents: 0,
          people: [],
        })
        .get(id)!;
    const p = {
      actor: String(r.actor),
      sessions: Number(r.sessions) || 0,
      commits: Number(r.commits) || 0,
      prs: Number(r.prs) || 0,
      linesAdded: Number(r.la) || 0,
      costCents: Number(r.cost) || 0,
    };
    t.people.push(p);
    t.days = Math.max(t.days, Number(r.days) || 0);
    t.sessions += p.sessions;
    t.linesAdded += p.linesAdded;
    t.linesRemoved += Number(r.lr) || 0;
    t.commits += p.commits;
    t.prs += p.prs;
    t.costCents += p.costCents;
  }
  for (const t of out.values()) t.people.sort((a, b) => b.sessions - a.sessions);
  return [...out.values()];
}
