/**
 * Commits and pull requests on GitHub. READ-ONLY (GET requests only). SERVER-ONLY.
 *
 * Most code is pushed from the shared organisation account or by Claude, so
 * only people who commit from their OWN GitHub account can be credited. A
 * login is matched to a team member by name ("SumairaSaifee" = "Sumaira
 * Saifee") or by an alias set on the Portal Activity page.
 *
 * Every BRANCH of every repo is read (not only the default branch), so work
 * on staging / feature branches counts too; a commit on several branches
 * counts once. People named in "Co-authored-by:" trailers are credited too.
 *
 * Env: SYNC_GITHUB_TOKEN (or GITHUB_TOKEN), SYNC_GITHUB_ORG (default
 * atlasskilltech), SYNC_GITHUB_REPOS (optional comma list; default every repo
 * in the org), SYNC_GITHUB_INTERVAL_MIN (default 15).
 */
import type { SourceResult, SyncItem, SyncSource } from "../types";
import { toDateOrNull } from "./portal-db";

const API = "https://api.github.com";
const MAX_PAGES = 10;
const REPO_CONCURRENCY = 4;
/** Re-read this far back each run so nothing landing out of order is missed. */
const OVERLAP_MS = 10 * 60 * 1000;

/** Token / org saved on the Connections screen win over the env values. */
let saved: { token?: string; org?: string } = {};

function token(): string {
  return (saved.token || process.env.SYNC_GITHUB_TOKEN || process.env.GITHUB_TOKEN || "").trim();
}

function org(): string {
  return (saved.org || process.env.SYNC_GITHUB_ORG || "atlasskilltech").trim();
}

export class GhError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function ghWith<T>(key: string, path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: "GET",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${key}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "atlas-techtrack-sync",
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const left = res.headers.get("x-ratelimit-remaining");
    throw new GhError(`GitHub ${res.status} on ${path.split("?")[0]}${left === "0" ? " (rate limit reached)" : ""}`, res.status);
  }
  return (await res.json()) as T;
}

async function gh<T>(path: string): Promise<T> {
  return ghWith<T>(token(), path);
}

/**
 * Every repository the token can read under `owner`. The owner may be an
 * ORGANISATION (/orgs/:o/repos) or a USER account — "atlasskilltech" is a user
 * account, where /orgs answers 404. For a user the authenticated listing is
 * used (it includes private repos the token can read), keeping only repos the
 * owner owns. Shared by the sync and the Connections "Test" button.
 */
export async function listOwnerRepos(key: string, owner: string, maxPages = 5): Promise<string[]> {
  const out: string[] = [];
  const o = encodeURIComponent(owner);
  try {
    for (let page = 1; page <= maxPages; page++) {
      const batch = await ghWith<GhRepo[]>(key, `/orgs/${o}/repos?per_page=100&page=${page}`);
      out.push(...batch.filter((r) => !r.archived).map((r) => r.name));
      if (batch.length < 100) break;
    }
    return out;
  } catch (e) {
    if (!(e instanceof GhError) || e.status !== 404) throw e;
  }
  const want = owner.toLowerCase();
  for (let page = 1; page <= maxPages; page++) {
    const batch = await ghWith<GhRepo[]>(key, `/user/repos?affiliation=owner,organization_member,collaborator&per_page=100&page=${page}`);
    out.push(...batch.filter((r) => !r.archived && (r.owner?.login ?? "").toLowerCase() === want).map((r) => r.name));
    if (batch.length < 100) break;
  }
  if (out.length) return out;
  // Token not tied to that account: fall back to its public repos.
  for (let page = 1; page <= maxPages; page++) {
    const batch = await ghWith<GhRepo[]>(key, `/users/${o}/repos?type=owner&per_page=100&page=${page}`);
    out.push(...batch.filter((r) => !r.archived).map((r) => r.name));
    if (batch.length < 100) break;
  }
  return out;
}

/** Branch heads seen on the last run (`repo|branch` → sha): an unchanged branch is not re-read. */
const branchHeads = new Map<string, string>();
const MAX_BRANCH_PAGES = 5;
/** A branch name in a URL path: "claude/x" keeps its slash. */
const refPath = (ref: string) => ref.split("/").map(encodeURIComponent).join("/");

interface GhBranch {
  name: string;
  commit?: { sha?: string };
}

/** Bots and shared accounts are not people (the commit's real author is). */
const NOT_A_PERSON = /(noreply@anthropic\.com|\[bot\]|^claude$|github-actions|dependabot)/i;

/** People named in "Co-authored-by: Name <email>" trailers. Pure — unit tested. */
export function coAuthors(message: string): { name: string; email: string | null }[] {
  const out: { name: string; email: string | null }[] = [];
  const seen = new Set<string>();
  for (const line of String(message ?? "").split("\n")) {
    const m = /^\s*co-authored-by:\s*(.+?)\s*(?:<([^>]*)>)?\s*$/i.exec(line);
    if (!m) continue;
    const name = m[1].trim();
    const email = (m[2] ?? "").trim().toLowerCase() || null;
    if (!name || NOT_A_PERSON.test(name) || (email && NOT_A_PERSON.test(email))) continue;
    const key = email || name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, email });
  }
  return out;
}

interface GhRepo {
  name: string;
  archived?: boolean;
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
  html_url: string;
  state: string;
  created_at: string;
  updated_at: string;
  merged_at: string | null;
  closed_at: string | null;
  user: { login?: string } | null;
}

async function repos(): Promise<string[]> {
  const listed = (process.env.SYNC_GITHUB_REPOS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (listed.length) return listed;
  return listOwnerRepos(token(), org());
}

async function fetchGithub(cursor: string | null, since: Date): Promise<SourceResult> {
  const startedAt = new Date();
  const fromCursor = cursor ? new Date(cursor) : null;
  const from = fromCursor && !isNaN(fromCursor.getTime()) && fromCursor > since ? fromCursor : since;
  const items: SyncItem[] = [];

  const readRepo = async (repo: string): Promise<void> => {
    try {
      // Every branch; a branch whose head has not moved since the last run is skipped.
      const branches: GhBranch[] = [];
      for (let page = 1; page <= MAX_BRANCH_PAGES; page++) {
        const batch = await gh<GhBranch[]>(`/repos/${org()}/${repo}/branches?per_page=100&page=${page}`);
        branches.push(...batch.filter((b) => b && typeof b.name === "string" && b.name));
        if (batch.length < 100) break;
      }
      const seen = new Set<string>();
      const info = await gh<{ default_branch?: string }>(`/repos/${org()}/${repo}`);
      const main = info.default_branch || "";
      const toRead = branches.filter((b) => {
        if (b.name === main) return false; // read in full below
        const head = b.commit?.sha ?? "";
        const key = `${repo}|${b.name}`;
        const unchanged = fromCursor && head && branchHeads.get(key) === head;
        if (head) branchHeads.set(key, head);
        return !unchanged;
      });
      const take = (c: GhCommit) => {
          if (seen.has(c.sha)) return;
          seen.add(c.sha);
          const at = toDateOrNull(c.commit.author?.date);
          if (at && at < from) return;
          items.push({
            source: "github",
            kind: "commit",
            externalId: `${repo}@${c.sha}`,
            ref: `${repo}@${c.sha.slice(0, 7)}`,
            title: (c.commit.message.split("\n")[0] || "").slice(0, 300),
            itemType: "commit",
            category: repo,
            status: "merged",
            createdAt: at,
            resolvedAt: at,
            url: c.html_url,
            people: [
              { login: c.author?.login ?? null, name: c.commit.author?.name ?? null, email: c.commit.author?.email ?? null, role: "author", at },
              ...coAuthors(c.commit.message).map((p) => ({ name: p.name, email: p.email, role: "author" as const, at })),
            ],
            updatedAt: at,
          });
      };
      // The default branch in full (by date) …
      for (let page = 1; page <= MAX_PAGES; page++) {
        const commits = await gh<GhCommit[]>(
          `/repos/${org()}/${repo}/commits?since=${encodeURIComponent(from.toISOString())}&per_page=100&page=${page}`,
        );
        commits.forEach(take);
        if (commits.length < 100) break;
      }
      // … and every other branch: only the commits it has that the default branch doesn't (one request each).
      if (main) {
        for (const b of toRead) {
          try {
            const cmp = await gh<{ commits?: GhCommit[] }>(
              `/repos/${org()}/${repo}/compare/${refPath(main)}...${refPath(b.name)}`,
            );
            (cmp.commits ?? []).forEach(take);
          } catch (e) {
            if (e instanceof GhError && [404, 422].includes(e.status)) continue; // unrelated history / deleted meanwhile
            throw e;
          }
        }
      }

      pulls: for (let page = 1; page <= MAX_PAGES; page++) {
        const pulls = await gh<GhPull[]>(
          `/repos/${org()}/${repo}/pulls?state=all&sort=updated&direction=desc&per_page=100&page=${page}`,
        );
        for (const p of pulls) {
          const updated = toDateOrNull(p.updated_at);
          if (updated && updated < from) break pulls;
          const created = toDateOrNull(p.created_at);
          items.push({
            source: "github",
            kind: "pr",
            externalId: `${repo}#${p.number}`,
            ref: `${repo}#${p.number}`,
            title: p.title.slice(0, 300),
            itemType: "pull request",
            category: repo,
            status: p.merged_at ? "merged" : p.state === "closed" ? "closed" : "open",
            createdAt: created,
            resolvedAt: toDateOrNull(p.merged_at) ?? toDateOrNull(p.closed_at),
            url: p.html_url,
            people: [{ login: p.user?.login ?? null, role: "author", at: created }],
            updatedAt: updated,
          });
        }
        if (pulls.length < 100) break;
      }
    } catch (e) {
      // One repo must not stop the rest: an EMPTY repo answers 409 on
      // /commits, a repo the token cannot see answers 404/403. A bad token
      // (401) or the rate limit still fails the whole run.
      if (e instanceof GhError && [403, 404, 409, 451].includes(e.status) && !/rate limit/.test(e.message)) {
        skipped.push(repo);
        return;
      }
      throw e;
    }
  };

  const list = await repos();
  const skipped: string[] = [];
  // A few repos at a time: 75 repos one by one takes minutes.
  for (let i = 0; i < list.length; i += REPO_CONCURRENCY) {
    await Promise.all(list.slice(i, i + REPO_CONCURRENCY).map(readRepo));
  }
  if (skipped.length) console.warn(`[sync:github] skipped ${skipped.length} repo(s): ${skipped.join(", ")}`);
  return { items, cursor: new Date(startedAt.getTime() - OVERLAP_MS).toISOString(), more: false };
}

export function githubSource(opts: { token?: string; org?: string } = {}): SyncSource {
  saved = { token: opts.token || undefined, org: opts.org || undefined };
  return {
    id: "github",
    label: "GitHub",
    configured: () => Boolean(token()),
    minIntervalMin: Math.max(2, Number(process.env.SYNC_GITHUB_INTERVAL_MIN) || 15),
    fetch: fetchGithub,
  };
}
