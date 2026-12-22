/**
 * The agent page's section addresses (agent page kit 1.6, boot.features.pages): the same page is
 * served at /<team type>/agent/<slug>, and the kit opens that section. Only these slugs — any other
 * path under /agent is a 404 (and /agent/ui/… stays the kit's contract). Client-safe.
 */
export const AGENT_SECTIONS = ["waiting", "inbox", "missions", "workflows", "automations", "activity", "history", "memory", "noticed", "capabilities"] as const;

export type AgentSection = (typeof AGENT_SECTIONS)[number];

export function isAgentSection(s: string): s is AgentSection {
  return (AGENT_SECTIONS as readonly string[]).includes(s);
}

/** Is this path the agent page or one of its section addresses? */
export function isAgentPagePath(pathname: string | null | undefined): boolean {
  const m = /^\/[^/]+\/agent(?:\/([a-z-]+))?\/?$/.exec(pathname ?? "");
  return !!m && (!m[1] || isAgentSection(m[1]));
}
