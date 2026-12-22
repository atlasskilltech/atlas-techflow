/**
 * Settings opened from TARA's agent page come back to it after a save.
 *
 * The boot links (`settings`, `connect`) open `/<ws>/intelligence-os?from=agent`.
 * When the page carries that param, a settings save (owner, auto-run list, page
 * policy) returns to `/<ws>/agent`, and the page shows a Back link there.
 * The target is built from a FIXED allow-list and the workspace slug — never a
 * URL read from the request, so this can never be an open redirect.
 */
const RETURN_TO: Record<string, (ws: string) => string> = {
  agent: (ws) => `/${encodeURIComponent(ws)}/agent`,
};

/** The path to return to for `?from=<from>`, or null when there is none to return to. */
export function returnPathFor(from: string | null | undefined, workspace: string): string | null {
  const key = String(from ?? "");
  if (!workspace || !Object.prototype.hasOwnProperty.call(RETURN_TO, key)) return null;
  return RETURN_TO[key](workspace);
}

/** The settings link handed to the kit (`?from=agent`, keeping any #section). */
export function settingsLinkFor(workspace: string, hash = ""): string {
  return `/${encodeURIComponent(workspace)}/intelligence-os?from=agent${hash}`;
}

/** Client side: where this page should go back to, from its own URL. */
export function currentReturnPath(workspace: string): string | null {
  if (typeof window === "undefined") return null;
  return returnPathFor(new URLSearchParams(window.location.search).get("from"), workspace);
}

/** Client side: after a successful settings save, go back to the agent page when opened from it. */
export function returnAfterSave(workspace: string, go: (path: string) => void): boolean {
  const to = currentReturnPath(workspace);
  if (!to) return false;
  go(to);
  return true;
}
