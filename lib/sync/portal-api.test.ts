import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchFeed, fromDto } from "./sources/portal-api";
import { cleanBaseUrl, decryptSecret, encryptSecret } from "./connections";

describe("portal API feed", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("maps a ticket DTO defensively", () => {
    const it = fromDto("career", {
      id: 7,
      title: "Login broken",
      status: "In Progress",
      createdAt: "2026-08-01T10:00:00Z",
      url: "javascript:alert(1)",
      people: [
        { email: "a@x.com", name: "A", role: "assignee", at: "2026-08-01T11:00:00Z" },
        { email: "b@x.com", role: "hacker" },
      ],
    });
    expect(it?.externalId).toBe("7");
    expect(it?.ref).toBe("#7");
    expect(it?.status).toBe("in_progress");
    expect(it?.url).toBeNull();
    expect(it?.people).toHaveLength(1);
    expect(fromDto("career", { title: "no id" })).toBeNull();
  });

  it("reads the enveloped feed and passes the cursor through", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push(url);
      expect((init.headers as Record<string, string>).Authorization).toBe("Bearer k1");
      expect(init.method).toBe("GET");
      return new Response(JSON.stringify({ success: true, data: { items: [{ id: "1" }], nextCursor: "abc", more: true } }));
    });
    const r = await fetchFeed("crm", "https://p/api/intos/v1", "k1", "prev", new Date("2026-07-01T00:00:00Z"), 50);
    expect(calls[0]).toContain("https://p/api/intos/v1/techtrack/tickets?");
    expect(calls[0]).toContain("cursor=prev");
    expect(calls[0]).toContain("limit=50");
    expect(r.items).toHaveLength(1);
    expect(r.cursor).toBe("abc");
    expect(r.more).toBe(true);
  });

  it("names a refused key and a wrong address", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ message: "bad key" }), { status: 401 }));
    await expect(fetchFeed("hr", "https://p", "k", null, new Date())).rejects.toThrow(/API key refused/);
    vi.stubGlobal("fetch", async () => new Response("<html></html>", { status: 200 }));
    await expect(fetchFeed("hr", "https://p", "k", null, new Date())).rejects.toThrow(/Unexpected response/);
  });
});

describe("connections", () => {
  it("round-trips an encrypted secret", () => {
    const enc = encryptSecret("super-secret");
    expect(enc).not.toContain("super-secret");
    expect(decryptSecret(enc)).toBe("super-secret");
  });

  it("cleans a base URL", () => {
    expect(cleanBaseUrl("https://x.app/agent-api/")).toBe("https://x.app/agent-api");
    expect(cleanBaseUrl("ftp://x")).toBeNull();
  });
});

describe("portal dates and cursors", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("reads a date with no timezone as IST", async () => {
    const { toDateOrNull } = await import("./sources/portal-db");
    expect(toDateOrNull("2026-07-05 14:30:00")?.toISOString()).toBe("2026-07-05T09:00:00.000Z");
    expect(toDateOrNull("2026-07-05T14:30:00Z")?.toISOString()).toBe("2026-07-05T14:30:00.000Z");
  });

  it("starts again from the start date when the portal rejects the saved cursor", async () => {
    const { apiSource } = await import("./sources/portal-api");
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      calls.push(url);
      if (url.includes("cursor=")) return new Response(JSON.stringify({ message: "Invalid cursor" }), { status: 400 });
      return new Response(JSON.stringify({ data: { items: [{ id: "1" }], nextCursor: "n", more: false } }));
    });
    const r = await apiSource("crm", "CRM", "https://p", "k").fetch("stale", new Date("2026-07-01T00:00:00Z"));
    expect(calls).toHaveLength(2);
    expect(calls[1]).not.toContain("cursor=");
    expect(r.items).toHaveLength(1);
  });
});
