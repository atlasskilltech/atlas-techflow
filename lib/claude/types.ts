/**
 * Claude Projects: shared shapes (no server imports — used by the browser too).
 *
 * A PROJECT is a piece of work: a GitHub repository, a portal, anything
 * Claude (or a person) built. Projects come from Claude ACCOUNTS:
 *   github    — a GitHub owner (user or organisation) whose repos Claude works in
 *   anthropic — a Claude Console organisation (Admin API key): Claude Code
 *               usage per person per day (sessions, lines, commits, PRs, cost)
 *   push      — anything else posts its activity to /api/claude/ingest with a key
 *               (e.g. a Claude Code hook in each repo, for subscription accounts)
 * plus projects added by hand (portals not on GitHub).
 */

export type AccountKind = "github" | "anthropic" | "push";
export type ProjectKind = "repo" | "portal" | "other";
/** "auto" = decided from the work itself (see classifyProject). */
export type ManagedMode = "auto" | "claude" | "manual";

export interface ClaudeAccountView {
  id: string;
  name: string;
  kind: AccountKind;
  /** github: the owner (user or org). anthropic: the organisation label. */
  owner: string;
  /** github: optional comma list of repos (blank = every repo the token reads). */
  repos: string;
  enabled: boolean;
  hasSecret: boolean;
  secretHint: string;
  /** github with no own token: it reads with the Portal Activity GitHub connection. */
  usesSharedToken: boolean;
  lastSyncAt: string | null;
  lastStatus: "ok" | "error" | "never";
  lastMessage: string;
  createdAt: string | null;
}

export type EventKind = "commit" | "pr" | "session";

export interface ClaudeEvent {
  id: string;
  projectId: string;
  kind: EventKind;
  title: string;
  author: string;
  at: string | null;
  url: string | null;
  /** True when Claude did it (commit trailer, Claude branch, Claude Code PR, session). */
  claude: boolean;
  /** Claude Code session ids this item belongs to. */
  sessions: string[];
  /** pr: open | merged | closed. */
  state?: string | null;
  branch?: string | null;
}

export interface ProjectStats {
  commits: number;
  claudeCommits: number;
  manualCommits: number;
  /** claudeCommits / commits, 0..1; null without commits. */
  claudeShare: number | null;
  prs: number;
  openPrs: number;
  mergedPrs: number;
  claudePrs: number;
  sessions: number;
  contributors: string[];
  firstActivity: string | null;
  lastActivity: string | null;
  /** Commits in the last 30 days. */
  commits30d: number;
}

export interface ClaudeProject {
  id: string;
  accountId: string | null;
  accountName: string;
  source: "github" | "push" | "manual";
  /** owner/repo for GitHub projects. */
  fullName: string;
  name: string;
  displayName: string;
  description: string;
  kind: ProjectKind;
  managedMode: ManagedMode;
  /** Final verdict after the override. */
  managed: "claude" | "manual";
  /** Why it is that (shown on the card). */
  managedReason: string;
  url: string | null;
  homepage: string | null;
  language: string | null;
  defaultBranch: string | null;
  notes: string;
  hidden: boolean;
  stats: ProjectStats;
  updatedAt: string | null;
}

export interface WeekPoint {
  /** Monday of the week, YYYY-MM-DD. */
  week: string;
  claude: number;
  manual: number;
}

export interface ProjectDetail extends ClaudeProject {
  weekly: WeekPoint[];
  recent: ClaudeEvent[];
  sessionList: { id: string; url: string; firstAt: string | null; lastAt: string | null; items: number }[];
  topContributors: { name: string; commits: number; claude: number }[];
}

export interface UsageTotals {
  accountId: string;
  accountName: string;
  days: number;
  sessions: number;
  linesAdded: number;
  linesRemoved: number;
  commits: number;
  prs: number;
  costCents: number;
  people: { actor: string; sessions: number; commits: number; prs: number; linesAdded: number; costCents: number }[];
}
