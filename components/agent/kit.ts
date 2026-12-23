/**
 * Loads the shared agent page kit (atlas-agent-ui, copied unchanged from IntelligenceOS into
 * public/agent-ui/) once per page: its stylesheet and script, served at /agent-ui/. Client-only.
 */
export interface AtlasAgentHandle {
  destroy(): void;
  send?(text: string): void;
  openChat?(id: string): void;
  openWaiting?(): void;
}
/** Kit 1.8 launcher: a movable floating button and, with `header`, a pill in the header bar. */
export interface AtlasLauncherOptions {
  href: string;
  key?: string;
  name?: string;
  avatar?: string;
  color?: string;
  /** The signed-in user's id: the dragged spot is remembered per person on this device. */
  user?: string;
  /** Where the header pill goes (selector or element); `headerBefore` sits it before a child. */
  header?: string | HTMLElement;
  headerBefore?: string;
  /** false keeps only the header pill. */
  floating?: boolean;
}
export interface AtlasLauncherHandle {
  open(): void;
  close(): void;
  toggle(): void;
  resetPosition(): void;
  destroy(): void;
}
export interface AtlasAgentUIApi {
  version: string;
  mount(root: HTMLElement, opts: { base: string; csrf?: string; embed?: boolean }): Promise<AtlasAgentHandle>;
  launcher(o: AtlasLauncherOptions): AtlasLauncherHandle;
}

declare global {
  interface Window {
    AtlasAgentUI?: AtlasAgentUIApi;
  }
}

export const KIT_JS = "/agent-ui/atlas-agent-ui.js";
export const KIT_CSS = "/agent-ui/atlas-agent-ui.css";

let loading: Promise<AtlasAgentUIApi> | null = null;

export function loadKit(): Promise<AtlasAgentUIApi> {
  if (typeof window === "undefined") return Promise.reject(new Error("The agent kit runs in the browser."));
  if (window.AtlasAgentUI) return Promise.resolve(window.AtlasAgentUI);
  if (loading) return loading;
  if (!document.querySelector(`link[href="${KIT_CSS}"]`)) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = KIT_CSS;
    document.head.appendChild(link);
  }
  loading = new Promise<AtlasAgentUIApi>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = KIT_JS;
    s.async = true;
    s.onload = () => (window.AtlasAgentUI ? resolve(window.AtlasAgentUI) : reject(new Error("The agent kit did not load.")));
    s.onerror = () => {
      loading = null;
      reject(new Error("The agent kit could not be loaded."));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/** The agent page's contract base for a team type: /<team type>/agent/ui. */
export const agentBase = (workspace: string) => `/${encodeURIComponent(workspace)}/agent/ui`;
export const agentHref = (workspace: string) => `/${encodeURIComponent(workspace)}/agent`;
