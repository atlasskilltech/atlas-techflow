/**
 * /<team type>/agent — TARA's full page (ATLAS Agent Page Standard): the shared kit mounted inside
 * TechTrack's own layout and sidebar. AGENT_PAGE_CLASSIC=1 (one release, for rollback) keeps the
 * classic floating chat panel instead, which the app shell then shows on every page.
 */
import { connection } from "next/server";
import { AgentPage } from "@/components/agent/agent-page";
import { classicPage } from "@/lib/agent/page/flags";
import { AGENT_NAME } from "@/lib/agent/persona";

export default async function AgentRoute({ params, searchParams }: { params: Promise<{ workspace: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await connection(); // the rollback switch is read at request time
  const { workspace } = await params;
  const sp = await searchParams;
  if (classicPage()) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <p className="text-lg font-semibold text-foreground">{AGENT_NAME} opens from her button</p>
        <p className="mt-2 text-sm text-muted">The classic {AGENT_NAME} chat is on for now: press her picture at the bottom right of any page.</p>
      </div>
    );
  }
  return <AgentPage workspace={decodeURIComponent(workspace)} embed={sp.embed === "1"} />;
}
