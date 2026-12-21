"use client";

/**
 * TARA's full page: the shared agent page kit (atlas-agent-ui) mounted from React. The kit is plain
 * JS + CSS (public/agent-ui/, copied unchanged from IntelligenceOS); everything TechTrack-specific
 * comes from the contract at /<team type>/agent/ui (lib/agent/page/adapter.ts).
 *
 * ?embed=1 (the floating launcher's slide-over on every other page) covers the portal's own
 * sidebar and header, so only the agent shows in the frame. ?chat=<id> and ?open=waiting are the
 * kit's own deep links.
 */
import { useEffect, useRef, useState } from "react";
import { agentBase, loadKit, type AtlasAgentHandle } from "./kit";

export function AgentPage({ workspace, embed }: { workspace: string; embed: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let handle: AtlasAgentHandle | null = null;
    let gone = false;
    loadKit()
      .then((kit) => kit.mount(el, { base: agentBase(workspace), embed }))
      .then((h) => {
        if (gone) h.destroy();
        else handle = h;
      })
      .catch((e: unknown) => {
        // the kit draws its own message when /boot fails; this is for the script itself
        if (!gone && !el.querySelector(".aui-fatal")) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      gone = true;
      handle?.destroy();
      handle = null;
    };
  }, [workspace, embed]);

  return (
    // the kit fills its box (height 100%): below the portal's header, or the whole frame when embedded
    <div className={embed ? "fixed inset-0 z-[200] bg-background" : "-mx-4 -my-5 h-[calc(100dvh-3.5rem)] sm:-mx-6 sm:-my-6 lg:-mx-8"}>
      {error ? <p className="p-6 text-sm text-red">{error}</p> : null}
      <div ref={root} id="agent" className="h-full" />
    </div>
  );
}
