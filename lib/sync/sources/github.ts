/**
 * Commits and pull requests on GitHub. READ-ONLY (GET requests only). SERVER-ONLY.
 *
 * Most code is pushed from the shared organisation account or by Claude, so
 * only people who commit from their OWN GitHub account can be credited. A
 * login is matched to a team member by name ("SumairaSaifee" = "Sumaira
 * Saifee") or by an alias set on the Portal Activity page.
 *
 * Env: SYNC_GITHUB_TOKEN (or GITHUB_TOKEN), SYNC_GITHUB_ORG (default
 * atlasskilltech), SYNC_GITHUB_REPOS (optional comma list; default every repo
 * in the org), SYNC_GITHUB_INTERVAL_MIN (default 15).
 */
import type { SourceResult, SyncItem, SyncSource } from "../types";
import { toDateOrNull } from "./portal-db";

const API = "https://api.github.com";
const MAX_PAGES = 10;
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

async function gh<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: "GET",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token()}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "atlas-techtrack-sync",
    },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const left = res.headers.get("x-ratelimit-remaining");
    throw new Error(`GitHub ${res.status} on ${path.split("?")[0]}${left === "0" ? " (rate limit reached)" : ""}`);
  }
  return (await res.json()) as T;
}

interface GhRepo {
  name: string;
  archived?: boolean;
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
  const out: string[] = [];
  for (let page = 1; page <= 5; page++) {
    const batch = await gh<GhRepo[]>(`/orgs/${org()}/repos?per_page=100&page=${page}`);
    out.push(...batch.filter((r) => !r.archived).map((r) => r.name));
    if (batch.length < 100) break;
  }
  return out;
}

async function fetchGithub(cursor: string | null, since: Date): Promise<SourceResult> {
  const startedAt = new Date();
  const fromCursor = cursor ? new Date(cursor) : null;
  const from = fromCursor && !isNaN(fromCursor.getTime()) && fromCursor > since ? fromCursor : since;
  const items: SyncItem[] = [];

  for (const repo of await repos()) {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const commits = await gh<GhCommit[]>(
        `/repos/${org()}/${repo}/commits?since=${encodeURIComponent(from.toISOString())}&per_page=100&page=${page}`,
      );
      for (const c of commits) {
        const at = toDateOrNull(c.commit.author?.date);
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
          people: [{ login: c.author?.login ?? null, name: c.commit.author?.name ?? null, email: c.commit.author?.email ?? null, role: "author", at }],
          updatedAt: at,
        });
      }
      if (commits.length < 100) break;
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
  }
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
