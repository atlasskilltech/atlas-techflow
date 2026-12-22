/**
 * Commits and pull requests on GitHub. READ-ONLY (GET requests only). SERVER-ONLY.
 *
 * Most code is pushed from the shared organisation account or by Claude, so
 * only people who commit from their OWN GitHub account can be credited. A
 * login is matched to a team member by name ("SumairaSaifee" = "Sumaira
 * Saifee") or by an alias set on the Portal Activity page.
 *
 * Commits come from each repo's DEFAULT branch only, except the repos in
 * ALL_BRANCH_REPOS (ATLAS_DASHBOARD, whose app work lives on its android /
 * iOS / testing / development branches): there EVERY branch is read, and a
 * commit on several branches counts once.
 *
 * Env: SYNC_GITHUB_TOKEN (or GITHUB_TOKEN), SYNC_GITHUB_ORG (default
 * atlasskilltech), SYNC_GITHUB_REPOS (optional comma list; default every repo
 * in the org), SYNC_GITHUB_INTERVAL_MIN (default 15),
 * SYNC_GITHUB_ALL_BRANCH_REPOS (optional comma list, adds to ALL_BRANCH_REPOS).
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

/**
 * Whether `key` can read GitHub Actions (workflow runs), needed for releases.
 * Tries the UAT repos first. Null when there is no repo to try.
 */
export async function canReadActions(key: string, owner: string, repos: string[]): Promise<{ ok: boolean; repo: string } | null> {
  const order = [...repos.filter((r) => /^uat-/i.test(r)), ...repos.filter((r) => !/^uat-/i.test(r))].slice(0, 3);
  for (const repo of order) {
    try {
      await ghWith(key, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows?per_page=1`);
      return { ok: true, repo };
    } catch (e) {
      if (e instanceof GhError && (e.status === 403 || e.status === 404)) return { ok: false, repo };
      throw e;
    }
  }
  return null;
}

/** Repos whose EVERY branch is read, not only the default branch. */
export const ALL_BRANCH_REPOS = ["ATLAS_DASHBOARD"];

export function readsAllBranches(repo: string): boolean {
  const extra = (process.env.SYNC_GITHUB_ALL_BRANCH_REPOS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const r = repo.trim().toLowerCase();
  return ALL_BRANCH_REPOS.some((x) => x.toLowerCase() === r) || extra.includes(r);
}

const MAX_BRANCH_PAGES = 5;

interface GhBranch {
  name: string;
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
export interface GhWorkflow {
  id: number;
  name: string;
  path: string;
  state?: string;
}
interface GhRun {
  id: number;
  run_number: number;
  name?: string | null;
  head_sha: string;
  conclusion: string | null;
  created_at: string;
  updated_at: string;
  run_started_at?: string | null;
  html_url: string;
  actor?: { login?: string } | null;
  triggering_actor?: { login?: string } | null;
}
interface GhCompare {
  commits: GhCommit[];
}

/**
 * The workflow that pushes UAT to production ("Promote to Production",
 * promote-to-prod.yml in every uat-* repo). SYNC_RELEASE_WORKFLOW (a regex)
 * overrides the match.
 */
export function isPromoteWorkflow(w: Pick<GhWorkflow, "name" | "path">): boolean {
  const custom = (process.env.SYNC_RELEASE_WORKFLOW ?? "").trim();
  const text = `${w.name} ${w.path}`;
  if (custom) {
    try {
      return new RegExp(custom, "i").test(text);
    } catch {
      return false;
    }
  }
  return /promot/i.test(text) && /prod/i.test(text);
}

/**
 * Repos named here are treated as LIVE from their staging branch. Since Dec 2026
 * every repo WITHOUT a Promote to Production workflow is (see releaseWorkflows),
 * so this list only documents the original three; SYNC_DIRECT_DEPLOY_REPOS is
 * still honoured.
 */
export const DIRECT_DEPLOY_REPOS = ["uat-hr", "uat-international", "uat-webinsight"];

export function isDirectDeployRepo(repo: string): boolean {
  const extra = (process.env.SYNC_DIRECT_DEPLOY_REPOS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const r = repo.trim().toLowerCase();
  return DIRECT_DEPLOY_REPOS.includes(r) || extra.includes(r);
}

/**
 * The workflows whose successful runs are releases: the Promote to Production
 * workflow when the repo has one; otherwise (the repo goes live straight from a
 * push, e.g. atlas-techflow's "Deploy to EC2 Server") its deploy workflow, runs
 * started by a push only. Owner rule (Dec 2026): every repo's live deploy counts.
 */
export function releaseWorkflows(_repo: string, flows: GhWorkflow[]): { wf: GhWorkflow; mode: "promote" | "deploy" }[] {
  const promote = flows.filter(isPromoteWorkflow);
  if (promote.length) return promote.map((wf) => ({ wf, mode: "promote" as const }));
  return flows.filter((w) => /deploy/i.test(`${w.name} ${w.path}`)).map((wf) => ({ wf, mode: "deploy" as const }));
}

/**
 * The shared GitHub account (the org/owner login, "atlasskilltech") is not a
 * person: pushes made through it (e.g. from AI coding sessions) start deploy runs
 * that belong to whoever wrote the commits, not to "ATLAS Tech".
 */
export function isSharedLogin(login: string | null | undefined): boolean {
  const l = String(login ?? "").trim().toLowerCase();
  return !!l && l === org().toLowerCase();
}

/** Pull request numbers named in commit messages ("Merge pull request #12", "Title (#12)"). */
export function prNumbersIn(messages: string[]): number[] {
  const out = new Set<number>();
  for (const m of messages) {
    const first = m.split("\n")[0];
    for (const hit of first.matchAll(/(?:pull request #|\(#)(\d+)/gi)) out.add(Number(hit[1]));
  }
  return [...out].sort((a, b) => a - b);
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
      const seen = new Set<string>();
      const readCommits = async (branch: string | null): Promise<void> => {
        const sha = branch ? `&sha=${encodeURIComponent(branch)}` : "";
        for (let page = 1; page <= MAX_PAGES; page++) {
          const commits = await gh<GhCommit[]>(
            `/repos/${org()}/${repo}/commits?since=${encodeURIComponent(from.toISOString())}${sha}&per_page=100&page=${page}`,
          );
          for (const c of commits) {
            if (seen.has(c.sha)) continue;
            seen.add(c.sha);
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
      };
      // The default branch …
      await readCommits(null);
      // … and, for an all-branch repo, every other branch too (a commit already seen counts once).
      if (readsAllBranches(repo)) {
        for (let page = 1; page <= MAX_BRANCH_PAGES; page++) {
          const branches = await gh<GhBranch[]>(`/repos/${org()}/${repo}/branches?per_page=100&page=${page}`);
          for (const b of branches) if (b && typeof b.name === "string" && b.name) await readCommits(b.name);
          if (branches.length < 100) break;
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

      try {
        await readReleases(repo);
      } catch (e) {
        // No Actions access on this repo (token scope) must not drop its commits and PRs.
        if (!(e instanceof GhError) || ![403, 404].includes(e.status) || /rate limit/.test(e.message)) throw e;
        noActions.push(repo);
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

  /**
   * Production releases: every SUCCESSFUL run of the repo's "Promote to Production"
   * workflow (or, in a repo live from staging, of its deploy workflow). Credited to whoever ran it; the commits it shipped (since the previous
   * successful run) name the developers. Runs are re-read from the start date each
   * time (there are few) so the previous run is always known.
   */
  const readReleases = async (repo: string): Promise<void> => {
    const flows = await gh<{ workflows: GhWorkflow[] }>(`/repos/${org()}/${repo}/actions/workflows?per_page=100`);
    for (const { wf, mode } of releaseWorkflows(repo, flows.workflows ?? [])) {
      const runs: GhRun[] = [];
      const created = encodeURIComponent(`>=${since.toISOString().slice(0, 10)}`);
      for (let page = 1; page <= MAX_PAGES; page++) {
        const batch = await gh<{ workflow_runs: GhRun[] }>(
          `/repos/${org()}/${repo}/actions/workflows/${wf.id}/runs?status=success${mode === "deploy" ? "&event=push" : ""}&created=${created}&per_page=100&page=${page}`,
        );
        const got = batch.workflow_runs ?? [];
        runs.push(...got.filter((r) => r.conclusion === "success"));
        if (got.length < 100) break;
      }
      runs.sort((a, b) => a.created_at.localeCompare(b.created_at));
      for (let i = 0; i < runs.length; i++) {
        const run = runs[i];
        const at = toDateOrNull(run.updated_at);
        if (at && at < from) continue;
        const prev = runs[i - 1];
        let commits: GhCommit[] = [];
        if (prev && prev.head_sha !== run.head_sha) {
          try {
            commits = (await gh<GhCompare>(`/repos/${org()}/${repo}/compare/${prev.head_sha}...${run.head_sha}`)).commits ?? [];
          } catch (e) {
            if (!(e instanceof GhError) || e.status !== 404) throw e; // history rewritten: no developer list
          }
        }
        const prs = prNumbersIn(commits.map((c) => c.commit.message));
        const ran = run.triggering_actor?.login ?? run.actor?.login ?? null;
        // a run started by the shared account (atlasskilltech) is credited to the commit
        // authors it shipped; with no commits to go by it stays with the account
        const releaser = isSharedLogin(ran) && commits.length ? null : ran;
        items.push({
          source: "github",
          kind: "release",
          externalId: `${repo}@run${run.id}`,
          ref: `${repo} #${run.run_number}`,
          title: `${mode === "deploy" ? "Deployed live from staging" : "Promoted to production"}${commits.length ? ` · ${commits.length} commit${commits.length === 1 ? "" : "s"}` : ""}${prs.length ? ` · PR ${prs.map((n) => `#${n}`).join(", ")}` : ""}`.slice(0, 300),
          itemType: "release",
          category: repo,
          status: "deployed",
          createdAt: toDateOrNull(run.run_started_at) ?? toDateOrNull(run.created_at),
          resolvedAt: at,
          url: run.html_url,
          people: [
            ...(releaser ? [{ login: releaser, role: "released" as const, at }] : []),
            ...commits.map((c) => ({
              login: c.author?.login ?? null,
              name: c.commit.author?.name ?? null,
              email: c.commit.author?.email ?? null,
              role: "author" as const,
              at: toDateOrNull(c.commit.author?.date),
            })),
          ],
          updatedAt: at,
        });
      }
    }
  };

  const list = await repos();
  const skipped: string[] = [];
  const noActions: string[] = [];
  // A few repos at a time: 75 repos one by one takes minutes.
  for (let i = 0; i < list.length; i += REPO_CONCURRENCY) {
    await Promise.all(list.slice(i, i + REPO_CONCURRENCY).map(readRepo));
  }
  if (noActions.length) console.warn(`[sync:github] no Actions access (releases not read) on: ${noActions.join(", ")}`);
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
