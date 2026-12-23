/**
 * Release Log rows made by the reverted rule "every repo's live deploy counts as a
 * release" (22 Dec 2026): a synced release from a push deploy ("Deployed live from
 * staging") of a repo that is NOT live from staging. Pure — unit tested.
 * Promote to Production rows and the direct-deploy repos' rows are kept.
 */
import { isDirectDeployRepo } from "./sources/github";

export function isRevertedDeployRelease(data: Record<string, unknown>): boolean {
  if (data.source !== "sync") return false;
  const remarks = String(data.remarks ?? "");
  if (!/\] Deployed live from staging/.test(remarks)) return false;
  const repo = String(data.version ?? "").split(" #")[0].trim();
  return !!repo && !isDirectDeployRepo(repo);
}
