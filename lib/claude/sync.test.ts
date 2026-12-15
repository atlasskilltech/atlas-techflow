import { describe, expect, it } from "vitest";
import { commitEvent, pullEvent, usageRowsFor } from "./sync";

describe("claude sync mapping", () => {
  it("marks a commit with a Claude trailer and session link as Claude's", () => {
    const e = commitEvent(
      "gh:a/b",
      "a/b",
      {
        sha: "abc",
        html_url: "https://github.com/a/b/commit/abc",
        commit: {
          message: "Fix it\n\nClaude-Session: https://claude.ai/code/session_123\nCo-Authored-By: Claude <noreply@anthropic.com>",
          author: { name: "Prasun", email: "p@x.com", date: "2026-12-01T10:00:00Z" },
        },
        author: null,
      },
      "main",
    );
    expect(e.claude).toBe(true);
    expect(e.sessions).toEqual(["session_123"]);
    expect(e.title).toBe("Fix it");
    expect(e.id).toBe("a/b@abc");
  });

  it("keeps a plain commit as manual", () => {
    const e = commitEvent("gh:a/b", "a/b", { sha: "d", html_url: "", commit: { message: "Typo", author: { name: "Imran" } }, author: null }, "main");
    expect(e.claude).toBe(false);
  });

  it("reads a pull request's state and Claude branch", () => {
    const e = pullEvent("gh:a/b", "a/b", {
      number: 7,
      title: "Add page",
      body: null,
      html_url: "u",
      state: "closed",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-02T00:00:00Z",
      merged_at: "2026-12-02T00:00:00Z",
      user: { login: "x" },
      head: { ref: "claude/adoring-bell" },
    });
    expect(e.state).toBe("merged");
    expect(e.claude).toBe(true);
  });

  it("adds up a day's Claude Code usage per person", () => {
    const rows = usageRowsFor("2026-12-01", [
      {
        date: "2026-12-01",
        actor: { type: "user_actor", email_address: "a@x.com" },
        core_metrics: { num_sessions: 2, lines_of_code: { added: 10, removed: 1 }, commits_by_claude_code: 1, pull_requests_by_claude_code: 0 },
        model_breakdown: [{ estimated_cost: { amount: 120 } }],
      },
      {
        date: "2026-12-01",
        actor: { type: "user_actor", email_address: "a@x.com" },
        core_metrics: { num_sessions: 1 },
        model_breakdown: [{ estimated_cost: { amount: 30 } }],
      },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actor: "a@x.com", sessions: 3, linesAdded: 10, commits: 1, costCents: 150 });
  });
});
