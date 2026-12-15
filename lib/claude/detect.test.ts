import { describe, expect, it } from "vitest";
import {
  classifyProject,
  isClaudeCommit,
  isClaudePr,
  projectStats,
  repoFullName,
  sessionIdsOf,
  weekOf,
  weeklyActivity,
} from "./detect";
import type { ClaudeEvent } from "./types";

const ev = (p: Partial<ClaudeEvent>): ClaudeEvent => ({
  id: Math.random().toString(36),
  projectId: "gh:a/b",
  kind: "commit",
  title: "x",
  author: "Asha",
  at: "2026-12-01T10:00:00Z",
  url: null,
  claude: false,
  sessions: [],
  ...p,
});

describe("Claude detection", () => {
  it("reads session ids from trailers and links", () => {
    const msg = "Fix\n\nClaude-Session: https://claude.ai/code/session_01VP68Hk\nsee https://claude.ai/code/session_01VP68Hk";
    expect(sessionIdsOf(msg)).toEqual(["session_01VP68Hk"]);
  });
  it("marks commits Claude wrote", () => {
    expect(isClaudeCommit({ message: "x\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" })).toBe(true);
    expect(isClaudeCommit({ message: "x", branch: "claude/adoring-bell" })).toBe(true);
    expect(isClaudeCommit({ message: "x", authorName: "Claude" })).toBe(true);
    expect(isClaudeCommit({ message: "x\n\nCo-authored-by: Sumaira <s@x.in>", authorName: "Asha" })).toBe(false);
    expect(isClaudeCommit({ message: "Claude-like refactor" })).toBe(false);
  });
  it("marks Claude Code pull requests", () => {
    expect(isClaudePr({ body: "🤖 Generated with [Claude Code](https://claude.com/claude-code)" })).toBe(true);
    expect(isClaudePr({ headRef: "claude/fix-x" })).toBe(true);
    expect(isClaudePr({ body: "manual change", headRef: "feature/x" })).toBe(false);
  });
});

describe("project stats", () => {
  const events = [
    ev({ claude: true, sessions: ["s1"], author: "Claude" }),
    ev({ claude: true, sessions: ["s1", "s2"] }),
    ev({ author: "Asha" }),
    ev({ kind: "pr", state: "open", claude: true }),
    ev({ kind: "pr", state: "merged" }),
  ];
  const s = projectStats(events, new Date("2026-12-10T00:00:00Z"));
  it("counts commits, sessions and PRs", () => {
    expect(s.commits).toBe(3);
    expect(s.claudeCommits).toBe(2);
    expect(s.claudeShare).toBeCloseTo(2 / 3);
    expect(s.sessions).toBe(2);
    expect([s.prs, s.openPrs, s.mergedPrs, s.claudePrs]).toEqual([2, 1, 1, 1]);
    expect(s.contributors).toEqual(["Asha"]);
    expect(s.commits30d).toBe(3);
  });
  it("classifies by Claude's share, an explicit choice wins", () => {
    expect(classifyProject(s, "auto").managed).toBe("claude");
    expect(classifyProject(s, "manual").managed).toBe("manual");
    const human = projectStats([ev({}), ev({}), ev({ claude: true })]);
    expect(classifyProject(human, "auto")).toEqual({ managed: "manual", reason: "Claude wrote 33% of commits" });
    expect(classifyProject(projectStats([]), "auto").managed).toBe("manual");
    expect(classifyProject(projectStats([ev({ kind: "session", claude: true, sessions: ["s9"] })]), "auto").managed).toBe("claude");
  });
});

describe("weekly activity", () => {
  it("buckets commits by Monday and keeps empty weeks", () => {
    expect(weekOf(new Date("2026-12-13T12:00:00Z"))).toBe("2026-12-07");
    const w = weeklyActivity(
      [ev({ at: "2026-12-08T00:00:00Z", claude: true }), ev({ at: "2026-12-09T00:00:00Z" }), ev({ at: "2025-01-01T00:00:00Z" })],
      4,
      new Date("2026-12-10T00:00:00Z"),
    );
    expect(w.map((p) => p.week)).toEqual(["2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07"]);
    expect(w[3]).toEqual({ week: "2026-12-07", claude: 1, manual: 1 });
  });
});

describe("repo names", () => {
  it("accepts URLs and owner/repo", () => {
    expect(repoFullName("https://github.com/atlasskilltech/uat-crm.git")).toBe("atlasskilltech/uat-crm");
    expect(repoFullName("atlasskilltech/uat-crm")).toBe("atlasskilltech/uat-crm");
    expect(repoFullName("not a repo")).toBeNull();
  });
});

describe("merge of a Claude branch", () => {
  it("counts as Claude's work", () => {
    expect(isClaudeCommit({ message: "Merge pull request #6 from atlasskilltech/claude/adoring-bell-ji55cs\n\nUI refresh", authorName: "prasun", branch: "main" })).toBe(true);
    expect(isClaudeCommit({ message: "Merge pull request #7 from atlasskilltech/feature/login", authorName: "prasun", branch: "main" })).toBe(false);
  });
});
