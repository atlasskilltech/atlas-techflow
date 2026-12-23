/**
 * Claude Projects: the rules that decide what Claude did. PURE — unit tested.
 *
 * Claude Code leaves fingerprints on the work it pushes:
 *   - a "Co-Authored-By: Claude … <noreply@anthropic.com>" trailer,
 *   - a "Claude-Session: https://claude.ai/code/session_…" trailer / link,
 *   - "Generated with [Claude Code]" in a commit or pull-request body,
 *   - a branch named claude/… (Claude Code on the web),
 *   - an author account named Claude / noreply@anthropic.com.
 * Any of them marks the commit or pull request as Claude's.
 */
import { istDay } from "@/lib/utils";
import type { ClaudeEvent, ManagedMode, ProjectStats, WeekPoint } from "./types";

/** A project is Claude-managed when Claude wrote at least this share of its commits. */
export const CLAUDE_MANAGED_SHARE = 0.5;

const SESSION_RE = /claude\.ai\/code\/(session_[A-Za-z0-9_-]+)/g;
const CLAUDE_TRAILER = /co-authored-by:\s*claude\b[^\n]*|<noreply@anthropic\.com>/i;
const GENERATED = /generated with \[?claude code\]?/i;

/** Claude Code session ids named in a text (commit message, PR body). */
export function sessionIdsOf(text: string | null | undefined): string[] {
  const out = new Set<string>();
  for (const m of String(text ?? "").matchAll(SESSION_RE)) out.add(m[1]);
  return [...out];
}

export function sessionUrl(id: string): string {
  return `https://claude.ai/code/${id}`;
}

export function isClaudeBranch(branch: string | null | undefined): boolean {
  return /^claude\//i.test(String(branch ?? ""));
}

/** Did Claude write this commit? */
export function isClaudeCommit(c: {
  message: string;
  authorName?: string | null;
  authorEmail?: string | null;
  branch?: string | null;
}): boolean {
  const msg = c.message ?? "";
  if (CLAUDE_TRAILER.test(msg) || GENERATED.test(msg) || sessionIdsOf(msg).length) return true;
  if (/^claude$/i.test((c.authorName ?? "").trim())) return true;
  if (/noreply@anthropic\.com$/i.test((c.authorEmail ?? "").trim())) return true;
  // Merging a pull request from a Claude branch lands Claude's work.
  if (/^Merge (pull request #\d+ from [^\s/]+\/|branch ')claude\//i.test(msg)) return true;
  return isClaudeBranch(c.branch);
}

/** Did Claude open this pull request? */
export function isClaudePr(p: { body?: string | null; headRef?: string | null; title?: string | null }): boolean {
  const body = p.body ?? "";
  return GENERATED.test(body) || sessionIdsOf(body).length > 0 || isClaudeBranch(p.headRef);
}

/** Stats for one project from its events. */
export function projectStats(events: ClaudeEvent[], now = new Date()): ProjectStats {
  const commits = events.filter((e) => e.kind === "commit");
  const prs = events.filter((e) => e.kind === "pr");
  const claudeCommits = commits.filter((e) => e.claude).length;
  const sessions = new Set<string>();
  for (const e of events) for (const s of e.sessions) sessions.add(s);
  const people = new Set<string>();
  for (const e of commits) if (e.author && !e.claude) people.add(e.author);
  const times = events.map((e) => (e.at ? Date.parse(e.at) : NaN)).filter((t) => !isNaN(t));
  const monthAgo = now.getTime() - 30 * 86400000;
  return {
    commits: commits.length,
    claudeCommits,
    manualCommits: commits.length - claudeCommits,
    claudeShare: commits.length ? claudeCommits / commits.length : null,
    prs: prs.length,
    openPrs: prs.filter((p) => p.state === "open").length,
    mergedPrs: prs.filter((p) => p.state === "merged").length,
    claudePrs: prs.filter((p) => p.claude).length,
    sessions: sessions.size,
    contributors: [...people].sort((a, b) => a.localeCompare(b)),
    firstActivity: times.length ? new Date(Math.min(...times)).toISOString() : null,
    lastActivity: times.length ? new Date(Math.max(...times)).toISOString() : null,
    commits30d: commits.filter((e) => e.at && Date.parse(e.at) >= monthAgo).length,
  };
}

/** Claude-managed or Manual, and why. An explicit choice on the project wins. */
export function classifyProject(stats: ProjectStats, mode: ManagedMode): { managed: "claude" | "manual"; reason: string } {
  if (mode === "claude") return { managed: "claude", reason: "Marked Claude-managed" };
  if (mode === "manual") return { managed: "manual", reason: "Marked Manual" };
  if (stats.claudeShare !== null) {
    const pct = Math.round(stats.claudeShare * 100);
    return stats.claudeShare >= CLAUDE_MANAGED_SHARE
      ? { managed: "claude", reason: `Claude wrote ${pct}% of commits` }
      : { managed: "manual", reason: `Claude wrote ${pct}% of commits` };
  }
  if (stats.sessions > 0 || stats.claudePrs > 0) return { managed: "claude", reason: "Claude Code sessions recorded" };
  return { managed: "manual", reason: "No Claude activity found" };
}

/** Monday of the (IST) week, YYYY-MM-DD. */
export function weekOf(d: Date): string {
  const x = new Date(`${istDay(d)}T00:00:00Z`);
  const dow = (x.getUTCDay() + 6) % 7;
  x.setUTCDate(x.getUTCDate() - dow);
  return x.toISOString().slice(0, 10);
}

/** Commits per week (Claude vs manual) for the last `weeks` weeks, oldest first, empty weeks included. */
export function weeklyActivity(events: ClaudeEvent[], weeks = 12, now = new Date()): WeekPoint[] {
  const out: WeekPoint[] = [];
  const start = new Date(weekOf(now) + "T00:00:00Z");
  start.setUTCDate(start.getUTCDate() - 7 * (weeks - 1));
  const idx = new Map<string, WeekPoint>();
  for (let i = 0; i < weeks; i++) {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() + 7 * i);
    const p = { week: d.toISOString().slice(0, 10), claude: 0, manual: 0 };
    out.push(p);
    idx.set(p.week, p);
  }
  for (const e of events) {
    if (e.kind !== "commit" || !e.at) continue;
    const p = idx.get(weekOf(new Date(e.at)));
    if (p) p[e.claude ? "claude" : "manual"]++;
  }
  return out;
}

/** "owner/repo" from a GitHub URL or "owner/repo" text; null when it isn't one. */
export function repoFullName(input: string | null | undefined): string | null {
  const s = String(input ?? "").trim().replace(/\.git$/i, "");
  const m = /^(?:https?:\/\/github\.com\/|git@github\.com:)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/?$/.exec(s);
  return m ? `${m[1]}/${m[2]}` : null;
}

/** Stable project id for a GitHub repo. */
export function repoProjectId(fullName: string): string {
  return `gh:${fullName.toLowerCase()}`;
}
