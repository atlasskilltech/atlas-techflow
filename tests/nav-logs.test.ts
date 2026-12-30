import { describe, expect, it } from "vitest";
import { internalConfig, itConfig } from "@/lib/config";
import { allNavItems, buildNav, navMatches } from "@/components/layout/nav";

const logHrefs = (cfg: typeof internalConfig) =>
  buildNav(cfg, "Admin").find((s) => s.heading === "Logs")!.items.map((i) => i.href);

describe("Logs in the sidebar", () => {
  it("shows the Bug & Incident Log as a tab of the Work Item Log, not its own item", () => {
    const hrefs = logHrefs(internalConfig);
    expect(hrefs).toContain("/internal/logs/workItems");
    expect(hrefs).not.toContain("/internal/logs/bugs");
    const work = allNavItems(internalConfig, "Admin").find((i) => i.href === "/internal/logs/workItems")!;
    expect(navMatches(work, "/internal/logs/bugs")).toBe(true);
    expect(navMatches(work, "/internal/logs/releases")).toBe(false);
  });

  it("leaves other teams' logs alone", () => {
    expect(logHrefs(itConfig)).toEqual(itConfig.logs.map((l) => `/it/logs/${l.key}`));
  });
});
