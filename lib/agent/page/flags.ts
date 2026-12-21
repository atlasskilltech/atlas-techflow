/** The agent page's switches. Server-only (reads the environment at request time). */

/** The classic page (TARA's floating panel only) for one release, for rollback: AGENT_PAGE_CLASSIC=1. */
export function classicPage(env: Record<string, string | undefined> = process.env): boolean {
  return ["1", "true", "yes"].includes(String(env.AGENT_PAGE_CLASSIC ?? "").trim().toLowerCase());
}
