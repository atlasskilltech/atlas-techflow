import { afterEach, describe, expect, it, vi } from "vitest";
import { githubSource } from "./sources/github";
import { creditsFor } from "./map";

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.SYNC_GITHUB_TOKEN;
  delete process.env.SYNC_GITHUB_REPOS;
});

function respond(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

describe("github source", () => {
  it("is off without a token", () => {
    const saved = process.env.GITHUB_TOKEN;
    delete process.env.GITHUB_TOKEN;
    try {
      expect(githubSource().configured()).toBe(false);
    } finally {
      if (saved !== undefined) process.env.GITHUB_TOKEN = saved;
    }
  });

  it("reads commits and PRs with GET only and credits personal logins", async () => {
    process.env.SYNC_GITHUB_TOKEN = "t";
    process.env.SYNC_GITHUB_REPOS = "uat-crm";
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push(`${init.method} ${url}`);
        if (url.includes("/branches")) return respond([{ name: "main", commit: { sha: "1" } }, { name: "claude/x", commit: { sha: "2" } }]);
        if (url.endsWith("/uat-crm")) return respond({ default_branch: "main" });
        if (url.includes("/compare/"))
          return respond({
            commits: [
              { sha: "abc1234def", html_url: "u", commit: { message: "dup", author: { date: "2026-08-01T10:00:00Z" } }, author: null },
              { sha: "bbb2222", html_url: "u", commit: { message: "On a branch", author: { name: "Dipesh", date: "2026-08-05T10:00:00Z" } }, author: { login: "dipesh" } },
            ],
          });
        if (url.includes("/commits")) {
          return respond([
            {
              sha: "abc1234def",
              html_url: "https://github.com/x/uat-crm/commit/abc",
              commit: { message: "Fix import\n\nbody", author: { name: "SumairaSaifee", email: "s@gmail.com", date: "2026-08-01T10:00:00Z" } },
              author: { login: "SumairaSaifee" },
            },
            {
              sha: "fff0000aaa",
              html_url: "u",
              commit: { message: "Shared account work", author: { name: "ATLAS SkillTech University", email: "tech@x.edu", date: "2026-08-02T10:00:00Z" } },
              author: { login: "atlasskilltech" },
            },
          ]);
        }
        return respond([
          {
            number: 12,
            title: "Add report",
            html_url: "https://github.com/x/uat-crm/pull/12",
            state: "closed",
            created_at: "2026-08-03T10:00:00Z",
            updated_at: "2026-08-04T10:00:00Z",
            merged_at: "2026-08-04T10:00:00Z",
            closed_at: "2026-08-04T10:00:00Z",
            user: { login: "SumairaSaifee" },
          },
        ]);
      }),
    );
    const res = await githubSource().fetch(null, new Date("2026-07-01T00:00:00Z"));
    expect(calls.every((c) => c.startsWith("GET "))).toBe(true);
    expect(res.items.map((i) => i.kind)).toEqual(["commit", "commit", "commit", "pr"]);
    expect(res.items[2].title).toBe("On a branch");
    expect(res.items[3]).toMatchObject({ ref: "uat-crm#12", status: "merged" });
    const team = [{ email: "sumaira.saifee@x.edu", name: "Sumaira Saifee" }];
    expect(creditsFor(res.items[0], team)).toHaveLength(1);
    expect(creditsFor(res.items[1], team)).toHaveLength(0); // shared account isn't anyone on the team
    expect(res.cursor).toBeTruthy();
    // Both branches are read; a commit on both counts once.
    expect(calls.some((c) => c.includes("/compare/main...claude/x"))).toBe(true);
  });

  it("credits Co-authored-by people and lists GitHub people who are not on the roster", async () => {
    const { coAuthors } = await import("./sources/github");
    const { outsideCredits } = await import("./map");
    expect(
      coAuthors("Fix\n\nCo-authored-by: Dipesh Patel <dipesh@x.edu>\nCo-Authored-By: Claude Opus <noreply@anthropic.com>"),
    ).toEqual([{ name: "Dipesh Patel", email: "dipesh@x.edu" }]);
    const item: import("./types").SyncItem = {
      source: "github",
      kind: "commit",
      externalId: "r@1",
      ref: "r@1",
      title: "t",
      status: "merged",
      createdAt: null,
      updatedAt: null,
      people: [
        { login: "SumairaSaifee", role: "author" as const },
        { login: "rizwan-dev", name: "Rizwan", role: "author" as const },
        { login: "Claude", role: "author" as const },
      ],
    };
    const team = [{ email: "sumaira.saifee@x.edu", name: "Sumaira Saifee" }];
    const out = outsideCredits(item, team);
    expect(out.map((c) => [c.member.email, c.member.name])).toEqual([["github:rizwandev", "Rizwan"]]);
  });
});

describe("listOwnerRepos", () => {
  it("falls back to the user listing when the owner is a user account (orgs answers 404)", async () => {
    const { listOwnerRepos } = await import("./sources/github");
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        if (url.includes("/orgs/")) return new Response("{}", { status: 404 });
        if (url.includes("/user/repos"))
          return respond([
            { name: "uat-crm", owner: { login: "atlasskilltech" } },
            { name: "old", archived: true, owner: { login: "atlasskilltech" } },
            { name: "someone-else", owner: { login: "other" } },
          ]);
        return respond([]);
      }),
    );
    expect(await listOwnerRepos("t", "atlasskilltech")).toEqual(["uat-crm"]);
    expect(calls.some((c) => c.includes("/users/"))).toBe(false);
  });

  it("uses the org listing when the owner is an organisation", async () => {
    const { listOwnerRepos } = await import("./sources/github");
    vi.stubGlobal("fetch", vi.fn(async () => respond([{ name: "a" }, { name: "b", archived: true }])));
    expect(await listOwnerRepos("t", "some-org")).toEqual(["a"]);
  });

  it("does not hide a non-404 error", async () => {
    const { listOwnerRepos } = await import("./sources/github");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    await expect(listOwnerRepos("bad", "atlasskilltech")).rejects.toThrow("GitHub 401");
  });
});

describe("github source — one bad repo", () => {
  it("skips an empty repo (409) and still reads the others", async () => {
    process.env.SYNC_GITHUB_TOKEN = "t";
    process.env.SYNC_GITHUB_REPOS = "empty-repo,uat-crm";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("/empty-repo/")) return new Response("{}", { status: 409 });
        if (url.includes("/commits"))
          return respond([{ sha: "abc1234def", html_url: "u", commit: { message: "x", author: { date: "2026-08-01T10:00:00Z" } }, author: null }]);
        return respond([]);
      }),
    );
    const res = await githubSource().fetch(null, new Date("2026-07-01T00:00:00Z"));
    expect(res.items.map((i) => i.ref)).toEqual(["uat-crm@abc1234"]);
  });

  it("still fails the run on a bad token (401)", async () => {
    process.env.SYNC_GITHUB_TOKEN = "t";
    process.env.SYNC_GITHUB_REPOS = "uat-crm";
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    await expect(githubSource().fetch(null, new Date("2026-07-01T00:00:00Z"))).rejects.toThrow("GitHub 401");
  });
});
