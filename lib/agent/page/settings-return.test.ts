import { describe, expect, it, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { currentReturnPath, returnAfterSave, returnPathFor, settingsLinkFor } from "./settings-return";

const root = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("settings opened from TARA's agent page return there", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("maps ?from=agent to the agent page — a fixed allow-list, never a URL from the request", () => {
    expect(returnPathFor("agent", "internal")).toBe("/internal/agent");
    expect(returnPathFor("agent", "a b")).toBe("/a%20b/agent");
    expect(returnPathFor("", "internal")).toBeNull();
    expect(returnPathFor(null, "internal")).toBeNull();
    expect(returnPathFor("https://evil.example", "internal")).toBeNull();
    expect(returnPathFor("__proto__", "internal")).toBeNull();
    expect(returnPathFor("agent", "")).toBeNull();
  });

  it("the boot links carry from=agent", () => {
    expect(settingsLinkFor("internal")).toBe("/internal/intelligence-os?from=agent");
    expect(settingsLinkFor("internal", "#keys")).toBe("/internal/intelligence-os?from=agent#keys");
    const adapter = read("lib/agent/page/adapter.ts");
    const links = adapter.match(/links:\s*\{[\s\S]*?portalHome[^\n]*\n/)![0];
    expect(links).toContain("settingsLinkFor(ws)");
    expect(links).toContain('settingsLinkFor(ws, "#keys")');
    expect(links).not.toMatch(/classic/);
  });

  it("after a save it goes back only when opened from the agent page", () => {
    const go = vi.fn();
    vi.stubGlobal("window", { location: { search: "?from=agent" } });
    expect(currentReturnPath("internal")).toBe("/internal/agent");
    expect(returnAfterSave("internal", go)).toBe(true);
    expect(go).toHaveBeenCalledWith("/internal/agent");
    go.mockClear();
    vi.stubGlobal("window", { location: { search: "" } });
    expect(returnAfterSave("internal", go)).toBe(false);
    vi.stubGlobal("window", { location: { search: "?from=//evil.example" } });
    expect(returnAfterSave("internal", go)).toBe(false);
    expect(go).not.toHaveBeenCalled();
  });

  it("every settings save on the page calls it, and the page shows Back to TARA", () => {
    expect(read("app/[workspace]/intelligence-os/page.tsx").match(/returnAfterSave\(/g)?.length).toBe(1);
    expect(read("app/[workspace]/intelligence-os/page.tsx").match(/<BackToAgent /g)?.length).toBe(2);
    expect(read("components/agent/autonomy-panel.tsx")).toMatch(/returnAfterSave\(/);
    expect(read("components/agent/page-policy-card.tsx")).toMatch(/returnAfterSave\(/);
  });
});
