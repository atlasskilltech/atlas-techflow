import { describe, expect, it } from "vitest";
import { isRevertedDeployRelease } from "./release-cleanup";

describe("release rows of the reverted push-deploy rule", () => {
  const row = (repo: string, remarks: string, source = "sync") => ({ source, version: `${repo} #12`, remarks });
  it("removes push deploys of repos not live from staging", () => {
    expect(isRevertedDeployRelease(row("procurement", "[GitHub procurement #12] Deployed live from staging · 2 commits"))).toBe(true);
    expect(isRevertedDeployRelease(row("atlas-techflow", "[GitHub atlas-techflow #12] Deployed live from staging"))).toBe(true);
  });
  it("keeps direct-deploy repos, promotions and hand-made rows", () => {
    expect(isRevertedDeployRelease(row("uat-international", "[GitHub uat-international #12] Deployed live from staging"))).toBe(false);
    expect(isRevertedDeployRelease(row("uat-dashboard", "[GitHub uat-dashboard #12] Promoted to production"))).toBe(false);
    expect(isRevertedDeployRelease(row("procurement", "[GitHub procurement #12] Deployed live from staging", "manual"))).toBe(false);
  });
});
