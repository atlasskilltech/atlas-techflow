"use client";

/**
 * TARA's launcher on every other TechTrack page: the kit's own AtlasAgentUI.launcher (kit 1.8),
 * which shows BOTH a floating avatar button the person can drag anywhere (the spot is remembered
 * per person on this device) AND a pill (avatar + name) in the header's agent slot. Either opens
 * TARA's page (?embed=1) as a slide-over. Not shown on TARA's page itself (the shell decides).
 * Leaving the shell destroys the button, the pill, the slide-over and their listeners.
 */
import { useEffect } from "react";
import { useAuth } from "@/components/providers/auth";
import { AGENT_AVATAR, AGENT_COLOR, AGENT_NAME } from "@/lib/agent/persona";
import { agentHref, loadKit, type AtlasLauncherHandle } from "./kit";

/** The header slot the pill goes into (rendered empty by the app shell, before the header actions). */
export const AGENT_PILL_SLOT = "[data-agent-pill-slot]";

export function AgentLauncher({ workspace }: { workspace: string }) {
  const { user } = useAuth();
  const userId = user?.id ?? "";
  useEffect(() => {
    let gone = false;
    let handle: AtlasLauncherHandle | null = null;
    loadKit()
      .then((kit) => {
        if (gone) return;
        handle = kit.launcher({
          href: agentHref(workspace),
          name: AGENT_NAME,
          avatar: AGENT_AVATAR,
          color: AGENT_COLOR,
          user: userId,
          header: AGENT_PILL_SLOT,
          floating: true,
        });
      })
      .catch((e) => console.warn("[agent] launcher", e));
    return () => {
      gone = true;
      if (handle) handle.destroy();
      else document.querySelectorAll(".aui-launcher, .aui-pill, .aui-slide").forEach((n) => n.remove());
    };
  }, [workspace, userId]);
  return null;
}
