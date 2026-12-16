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
    expect(res.items.map((i) => i.kind)).toEqual(["commit", "commit", "pr"]);
    expect(res.items[2]).toMatchObject({ ref: "uat-crm#12", status: "merged" });
    const team = [{ email: "sumaira.saifee@x.edu", name: "Sumaira Saifee" }];
    expect(creditsFor(res.items[0], team)).toHaveLength(1);
    expect(creditsFor(res.items[1], team)).toHaveLength(0); // shared account isn't anyone on the team
    expect(res.cursor).toBeTruthy();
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

describe("github source — every branch of ATLAS_DASHBOARD", () => {
  const commit = (sha: string, date: string) => ({
    sha,
    html_url: `https://github.com/x/r/commit/${sha}`,
    commit: { message: `Work ${sha}`, author: { name: "Rizwan Hashmi", email: "r@x.edu", date } },
    author: { login: "rizwan" },
  });

  function stubRepo(calls: string[]) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push(`${init.method} ${url}`);
        if (url.includes("/branches")) return respond([{ name: "main" }, { name: "android" }, { name: "claude/x" }]);
        if (url.includes("/commits")) {
          if (url.includes("sha=android")) return respond([commit("aaa1111", "2026-08-02T10:00:00Z"), commit("bbb2222", "2026-08-01T10:00:00Z")]);
          if (url.includes("sha=claude%2Fx")) return respond([commit("ccc3333", "2026-08-03T10:00:00Z")]);
          return respond([commit("bbb2222", "2026-08-01T10:00:00Z")]); // main (default and sha=main)
        }
        return respond([]);
      }),
    );
  }

  it("reads every branch of ATLAS_DASHBOARD and counts a shared commit once", async () => {
    process.env.SYNC_GITHUB_TOKEN = "t";
    process.env.SYNC_GITHUB_REPOS = "ATLAS_DASHBOARD";
    const calls: string[] = [];
    stubRepo(calls);
    const res = await githubSource().fetch(null, new Date("2026-07-01T00:00:00Z"));
    expect(calls.every((c) => c.startsWith("GET "))).toBe(true);
    const shas = res.items.filter((i) => i.kind === "commit").map((i) => i.externalId).sort();
    expect(shas).toEqual(["ATLAS_DASHBOARD@aaa1111", "ATLAS_DASHBOARD@bbb2222", "ATLAS_DASHBOARD@ccc3333"]);
  });

  it("still reads only the default branch of every other repo", async () => {
    process.env.SYNC_GITHUB_TOKEN = "t";
    process.env.SYNC_GITHUB_REPOS = "uat-crm";
    const calls: string[] = [];
    stubRepo(calls);
    const res = await githubSource().fetch(null, new Date("2026-07-01T00:00:00Z"));
    expect(calls.some((c) => c.includes("/branches"))).toBe(false);
    expect(res.items.filter((i) => i.kind === "commit").map((i) => i.externalId)).toEqual(["uat-crm@bbb2222"]);
  });
});
