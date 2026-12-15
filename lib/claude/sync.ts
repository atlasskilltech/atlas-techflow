/**
 * Claude Projects sync. SERVER-ONLY. READ-ONLY towards GitHub and Anthropic.
 *
 * github account:    every repo of the owner (or the listed ones) becomes a
 *                    project; commits on the default branch and on claude/…
 *                    branches, and pull requests, become its activity. Claude's
 *                    work is recognised by its fingerprints (lib/claude/detect).
 *                    Repos with no push since the last run are not re-read.
 * anthropic account: Claude Code usage per person per day from the Claude Code
 *                    Analytics Admin API (Console organisations, Admin API key).
 *                    The SDK has no binding for this report, so it is plain HTTP.
 * push account:      nothing to pull — its activity arrives at /api/claude/ingest.
 *
 * Env: CLAUDE_SYNC_DAYS (first GitHub sync window, default 180),
 *      CLAUDE_USAGE_DAYS (first usage window, default 30).
 */
import { GhError, ghWith } from "@/lib/sync/sources/github";
import { isClaudeCommit, isClaudePr, repoProjectId, sessionIdsOf } from "./detect";
import {
  getAccount,
  githubTokenFor,
  listAccounts,
  recordSync,
  saveEvents,
  saveUsage,
  upsertSyncedProject,
  type ClaudeAccount,
  type UsageRow,
} from "./store";
import type { ClaudeEvent } from "./types";

const DAY = 86400000;
const OVERLAP_MS = 10 * 60 * 1000;
const MAX_PAGES = 10;
const REPO_CONCURRENCY = 4;

export interface SyncOutcome {
  accountId: string;
  name: string;
  ok: boolean;
  message: string;
}

interface GhRepoFull {
  name: string;
  full_name: string;
  description: string | null;
  homepage: string | null;
  language: string | null;
  html_url: string;
  default_branch: string;
  archived?: boolean;
  pushed_at?: string | null;
  owner?: { login?: string };
}
interface GhCommit {
  sha: string;
  html_url: string;
  commit: { message: string; author: { name?: string; email?: string; date?: string } | null };
  author: { login?: string } | null;
}
interface GhPull {
  number: number;
  title: string;
  body: string | null;
  html_url: string;
  state: string;
  created_at: string;
  updated_at: string;
  merged_at: string | null;
  user: { login?: string } | null;
  head?: { ref?: string };
}

async function listRepos(token: string, owner: string, only: string[]): Promise<GhRepoFull[]> {
  const o = encodeURIComponent(owner);
  if (only.length) {
    const out: GhRepoFull[] = [];
    for (const r of only) {
      const full = r.includes("/") ? r : `${owner}/${r}`;
      try {
        out.push(await ghWith<GhRepoFull>(token, `/repos/${full}`));
      } catch (e) {
        if (!(e instanceof GhError && e.status === 404)) throw e;
      }
    }
    return out;
  }
  const out: GhRepoFull[] = [];
  try {
    for (let page = 1; page <= 5; page++) {
      const batch = await ghWith<GhRepoFull[]>(token, `/orgs/${o}/repos?per_page=100&page=${page}`);
      out.push(...batch);
      if (batch.length < 100) break;
    }
    return out.filter((r) => !r.archived);
  } catch (e) {
    if (!(e instanceof GhError) || e.status !== 404) throw e;
  }
  // A user account: the repos the token can read that this user owns.
  const want = owner.toLowerCase();
  for (let page = 1; page <= 5; page++) {
    const batch = await ghWith<GhRepoFull[]>(token, `/user/repos?affiliation=owner,organization_member,collaborator&per_page=100&page=${page}`);
    out.push(...batch.filter((r) => (r.owner?.login ?? "").toLowerCase() === want));
    if (batch.length < 100) break;
  }
  if (out.length) return out.filter((r) => !r.archived);
  for (let page = 1; page <= 5; page++) {
    const batch = await ghWith<GhRepoFull[]>(token, `/users/${o}/repos?type=owner&per_page=100&page=${page}`);
    out.push(...batch);
    if (batch.length < 100) break;
  }
  return out.filter((r) => !r.archived);
}

const refPath = (ref: string) => ref.split("/").map(encodeURIComponent).join("/");

/** Turn one GitHub commit into a project event. Exported for tests. */
export function commitEvent(projectId: string, fullName: string, c: GhCommit, branch: string | null): ClaudeEvent {
  const message = c.commit?.message ?? "";
  const authorName = c.commit?.author?.name ?? null;
  const authorEmail = c.commit?.author?.email ?? null;
  return {
    id: `${fullName}@${c.sha}`,
    projectId,
    kind: "commit",
    title: (message.split("\n")[0] || "").slice(0, 300),
    author: authorName || c.author?.login || "",
    at: c.commit?.author?.date ?? null,
    url: c.html_url,
    claude: isClaudeCommit({ message, authorName, authorEmail, branch }),
    sessions: sessionIdsOf(message),
    branch,
  };
}

/** Turn one GitHub pull request into a project event. Exported for tests. */
export function pullEvent(projectId: string, fullName: string, p: GhPull): ClaudeEvent {
  return {
    id: `${fullName}#${p.number}`,
    projectId,
    kind: "pr",
    title: p.title.slice(0, 300),
    author: p.user?.login ?? "",
    at: p.created_at,
    url: p.html_url,
    claude: isClaudePr({ body: p.body, headRef: p.head?.ref, title: p.title }),
    sessions: sessionIdsOf(p.body),
    state: p.merged_at ? "merged" : p.state === "closed" ? "closed" : "open",
    branch: p.head?.ref ?? null,
  };
}

async function syncGithub(a: ClaudeAccount): Promise<string> {
  const { token } = await githubTokenFor(a);
  if (!token) throw new Error("No GitHub token: add one to this account, or connect GitHub on Portal Activity → Connections.");
  if (!a.owner) throw new Error("Set the GitHub owner (user or organisation).");
  const startedAt = Date.now();
  const firstDays = Math.max(7, Number(process.env.CLAUDE_SYNC_DAYS) || 180);
  const cursor = a.cursorAt ? Date.parse(a.cursorAt) : NaN;
  const since = new Date(isNaN(cursor) ? startedAt - firstDays * DAY : cursor);
  const only = a.repos.split(",").map((s) => s.trim()).filter(Boolean);
  const repos = await listRepos(token, a.owner, only);
  let commits = 0;
  let claudeCommits = 0;
  let prs = 0;
  let read = 0;
  const skipped: string[] = [];

  const readRepo = async (r: GhRepoFull) => {
    const projectId = repoProjectId(r.full_name);
    await upsertSyncedProject({
      id: projectId,
      accountId: a.id,
      source: "github",
      fullName: r.full_name,
      name: r.name,
      description: r.description,
      url: r.html_url,
      homepage: r.homepage,
      language: r.language,
      defaultBranch: r.default_branch,
    });
    if (r.pushed_at && Date.parse(r.pushed_at) < since.getTime()) return; // nothing new
    read++;
    const events: ClaudeEvent[] = [];
    const seen = new Set<string>();
    const take = (c: GhCommit, branch: string | null) => {
      if (seen.has(c.sha)) return;
      seen.add(c.sha);
      const at = c.commit?.author?.date ? Date.parse(c.commit.author.date) : NaN;
      if (!isNaN(at) && at < since.getTime()) return;
      events.push(commitEvent(projectId, r.full_name, c, branch));
    };
    try {
      for (let page = 1; page <= MAX_PAGES; page++) {
        const batch = await ghWith<GhCommit[]>(
          token,
          `/repos/${r.full_name}/commits?since=${encodeURIComponent(since.toISOString())}&per_page=100&page=${page}`,
        );
        batch.forEach((c) => take(c, r.default_branch));
        if (batch.length < 100) break;
      }
      // Claude Code works on claude/… branches: their unmerged commits count too.
      const branches: { name: string }[] = [];
      for (let page = 1; page <= 3; page++) {
        const batch = await ghWith<{ name: string }[]>(token, `/repos/${r.full_name}/branches?per_page=100&page=${page}`);
        branches.push(...batch);
        if (batch.length < 100) break;
      }
      for (const b of branches.filter((x) => /^claude\//i.test(x.name))) {
        try {
          const cmp = await ghWith<{ commits?: GhCommit[] }>(
            token,
            `/repos/${r.full_name}/compare/${refPath(r.default_branch)}...${refPath(b.name)}`,
          );
          (cmp.commits ?? []).forEach((c) => take(c, b.name));
        } catch (e) {
          if (!(e instanceof GhError && [404, 422].includes(e.status))) throw e;
        }
      }
      pulls: for (let page = 1; page <= MAX_PAGES; page++) {
        const batch = await ghWith<GhPull[]>(
          token,
          `/repos/${r.full_name}/pulls?state=all&sort=updated&direction=desc&per_page=100&page=${page}`,
        );
        for (const p of batch) {
          if (Date.parse(p.updated_at) < since.getTime()) break pulls;
          events.push(pullEvent(projectId, r.full_name, p));
        }
        if (batch.length < 100) break;
      }
    } catch (e) {
      // An empty repo (409), one the token can't see (403/404): skip it, keep going.
      if (e instanceof GhError && [403, 404, 409, 451].includes(e.status) && !/rate limit/.test(e.message)) {
        skipped.push(r.name);
        return;
      }
      throw e;
    }
    await saveEvents(events);
    for (const e of events) {
      if (e.kind === "commit") {
        commits++;
        if (e.claude) claudeCommits++;
      } else if (e.kind === "pr") prs++;
    }
  };

  for (let i = 0; i < repos.length; i += REPO_CONCURRENCY) {
    await Promise.all(repos.slice(i, i + REPO_CONCURRENCY).map(readRepo));
  }
  await recordSync(
    a.id,
    true,
    `${repos.length} repos (${read} with new pushes) · ${commits} commits (${claudeCommits} by Claude) · ${prs} pull requests` +
      (skipped.length ? ` · skipped ${skipped.length}: ${skipped.slice(0, 5).join(", ")}` : ""),
    new Date(startedAt - OVERLAP_MS).toISOString(),
  );
  return `${repos.length} repos, ${commits} commits (${claudeCommits} by Claude), ${prs} PRs`;
}

interface CcRecord {
  date: string;
  actor: { type: string; email_address?: string; api_key_name?: string };
  core_metrics?: {
    num_sessions?: number;
    lines_of_code?: { added?: number; removed?: number };
    commits_by_claude_code?: number;
    pull_requests_by_claude_code?: number;
  };
  model_breakdown?: { estimated_cost?: { amount?: number } }[];
}

/** Add up one day's records per actor (an actor can have several records a day). Exported for tests. */
export function usageRowsFor(day: string, records: CcRecord[]): UsageRow[] {
  const by = new Map<string, UsageRow>();
  for (const r of records) {
    const actor = r.actor?.email_address || r.actor?.api_key_name || "unknown";
    const row = by.get(actor) ?? { day, actor, sessions: 0, linesAdded: 0, linesRemoved: 0, commits: 0, prs: 0, costCents: 0 };
    const m = r.core_metrics ?? {};
    row.sessions += m.num_sessions ?? 0;
    row.linesAdded += m.lines_of_code?.added ?? 0;
    row.linesRemoved += m.lines_of_code?.removed ?? 0;
    row.commits += m.commits_by_claude_code ?? 0;
    row.prs += m.pull_requests_by_claude_code ?? 0;
    for (const mb of r.model_breakdown ?? []) row.costCents += Number(mb.estimated_cost?.amount) || 0;
    by.set(actor, row);
  }
  return [...by.values()];
}

async function claudeCodeDay(key: string, day: string): Promise<CcRecord[]> {
  const out: CcRecord[] = [];
  let page: string | null = null;
  for (let i = 0; i < 50; i++) {
    const qs = new URLSearchParams({ starting_at: day, limit: "1000" });
    if (page) qs.set("page", page);
    const res = await fetch(`https://api.anthropic.com/v1/organizations/usage_report/claude_code?${qs}`, {
      headers: {
        "x-api-key": key,
        "anthropic-version": "2026-10-21",
        "User-Agent": "atlas-techtrack/1.0",
      },
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      if (res.status === 401 || res.status === 403)
        throw new Error("Anthropic refused the key — it must be an Admin API key (sk-ant-admin…) of a Claude Console organisation.");
      throw new Error(`Anthropic ${res.status}: ${body.slice(0, 200)}`);
    }
    const json = (await res.json()) as { data?: CcRecord[]; has_more?: boolean; next_page?: string | null };
    out.push(...(json.data ?? []));
    if (!json.has_more || !json.next_page) break;
    page = json.next_page;
  }
  return out;
}

async function syncAnthropic(a: ClaudeAccount): Promise<string> {
  if (!a.secret) throw new Error("Add the organisation's Admin API key.");
  const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  const firstDays = Math.max(1, Number(process.env.CLAUDE_USAGE_DAYS) || 30);
  // Re-read the last 2 days each run: a day's figures settle after it ends.
  const last = a.cursorAt ? Date.parse(a.cursorAt) : NaN;
  const start = new Date(isNaN(last) ? today.getTime() - firstDays * DAY : Math.min(last - 2 * DAY, today.getTime()));
  let days = 0;
  let sessions = 0;
  for (let d = start.getTime(); d <= today.getTime(); d += DAY) {
    const day = new Date(d).toISOString().slice(0, 10);
    const rows = usageRowsFor(day, await claudeCodeDay(a.secret, day));
    await saveUsage(a.id, rows);
    days++;
    sessions += rows.reduce((s, r) => s + r.sessions, 0);
  }
  const msg = `${days} days of Claude Code usage · ${sessions} sessions`;
  await recordSync(a.id, true, msg, today.toISOString());
  return msg;
}

let running: Promise<SyncOutcome[]> | null = null;

/** Sync one account (or every enabled one). Runs one at a time; a second call joins the running one. */
export function syncClaude(accountId?: string): Promise<SyncOutcome[]> {
  if (running) return running;
  running = (async () => {
    const accounts = accountId ? [await getAccount(accountId)].filter((a): a is ClaudeAccount => Boolean(a)) : await listAccounts();
    const out: SyncOutcome[] = [];
    for (const a of accounts) {
      if (!accountId && !a.enabled) continue;
      if (a.kind === "push") {
        out.push({ accountId: a.id, name: a.name, ok: true, message: "Receives activity by push — nothing to pull." });
        continue;
      }
      try {
        const message = a.kind === "github" ? await syncGithub(a) : await syncAnthropic(a);
        out.push({ accountId: a.id, name: a.name, ok: true, message });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        await recordSync(a.id, false, message).catch(() => {});
        out.push({ accountId: a.id, name: a.name, ok: false, message });
      }
    }
    return out;
  })().finally(() => {
    running = null;
  });
  return running;
}
