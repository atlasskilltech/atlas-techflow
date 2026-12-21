"use client";

/**
 * TARA's floating launcher on every other TechTrack page: the kit's own AtlasAgentUI.launcher,
 * which opens TARA's page (?embed=1) as a slide-over. Not shown on TARA's page itself.
 * The kit's launcher has no remove call, so leaving its pages removes its button and panel here.
 */
import { useEffect } from "react";
import { AGENT_AVATAR, AGENT_COLOR, AGENT_NAME } from "@/lib/agent/persona";
import { agentHref, loadKit } from "./kit";

export function AgentLauncher({ workspace }: { workspace: string }) {
  useEffect(() => {
    let gone = false;
    loadKit()
      .then((kit) => {
        if (!gone) kit.launcher({ href: agentHref(workspace), name: AGENT_NAME, avatar: AGENT_AVATAR, color: AGENT_COLOR });
      })
      .catch((e) => console.warn("[agent] launcher", e));
    return () => {
      gone = true;
      document.querySelectorAll(".aui-launcher, .aui-slide").forEach((n) => n.remove());
    };
  }, [workspace]);
  return null;
}
