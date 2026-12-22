/**
 * /<team type>/agent/<section> — the agent page's section addresses (agent page kit 1.6):
 * /agent/workflows, /agent/missions, … render the SAME page (same layout, auth and ?embed=1
 * handling); the kit reads the section from the path. Any other slug is a 404, and the static
 * /agent/ui/… contract route is matched before this segment, so it is never shadowed.
 * Served only while the kit page is on (the classic rollback has no sections: 404).
 */
import { notFound } from "next/navigation";
import AgentRoute from "../page";
import { classicPage } from "@/lib/agent/page/flags";
import { isAgentSection } from "@/lib/agent/page/sections";
import { connection } from "next/server";

export default async function AgentSectionRoute({
  params,
  searchParams,
}: {
  params: Promise<{ workspace: string; section: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await connection();
  const { workspace, section } = await params;
  if (!isAgentSection(section) || classicPage()) notFound();
  return AgentRoute({ params: Promise.resolve({ workspace }), searchParams });
}
