"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, Menu, PanelLeftClose, PanelLeftOpen, X } from "lucide-react";
import type { WorkspaceConfig } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Wordmark } from "@/components/brand";
import { useAuth } from "@/components/providers/auth";
import { buildNav, allNavItems } from "./nav";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { UserMenu } from "./user-menu";
import { ThemeToggle } from "./theme-toggle";
import { HeaderExport } from "@/components/export/header-export";
import { isAdmin as isAdminRole } from "@/lib/auth/roles";
import { AgentPanel } from "@/components/agent/agent-panel";
import { AgentLauncher } from "@/components/agent/agent-launcher";
import { isAgentPagePath } from "@/lib/agent/page/sections";
import { NotificationBell, NotificationPopup, RightRail, useNotifications, useRightRail } from "./right-rail";

/** Desktop sidebar collapsed state, persisted in localStorage. */
const COLLAPSE_KEY = "techtrack.sidebar-collapsed";
const collapseListeners = new Set<() => void>();
function readCollapse(): boolean {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
}
function writeCollapse(value: boolean) {
  try {
    localStorage.setItem(COLLAPSE_KEY, value ? "1" : "0");
  } catch {}
  collapseListeners.forEach((l) => l());
}
function subscribeCollapse(listener: () => void) {
  collapseListeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === COLLAPSE_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    collapseListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function NavLinks({
  config,
  onNavigate,
  collapsed = false,
}: {
  config: WorkspaceConfig;
  onNavigate?: () => void;
  collapsed?: boolean;
}) {
  const pathname = usePathname();
  const { user } = useAuth();
  const sections = buildNav(config, user?.role);
  return (
    <nav className="flex flex-col gap-5">
      {sections.map((section, i) => (
        <div key={i}>
          {section.heading && collapsed ? (
            <div className="mx-3 mb-2 border-t border-white/10" aria-hidden />
          ) : section.heading ? (
            <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-200/45">
              {section.heading}
            </p>
          ) : null}
          <ul className="flex flex-col gap-0.5">
            {section.items.map((item) => {
              const active = pathname === item.href || pathname.startsWith(item.href + "/");
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    title={collapsed ? item.label : undefined}
                    aria-label={collapsed ? item.label : undefined}
                    className={cn(
                      "group relative flex items-center gap-2.5 rounded-lg py-2 text-[13px] transition-colors",
                      collapsed ? "justify-center px-0" : "px-3",
                      active
                        ? "bg-primary/15 font-semibold text-white"
                        : "text-white/65 hover:bg-white/5 hover:text-white",
                    )}
                    aria-current={active ? "page" : undefined}
                  >
                    {active ? (
                      <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r-full bg-primary" aria-hidden />
                    ) : null}
                    <Icon
                      className={cn(
                        "h-4 w-4 shrink-0 transition-colors",
                        active ? "text-primary" : "text-white/45 group-hover:text-emerald-300",
                      )}
                    />
                    {collapsed ? null : <span className="truncate">{item.label}</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Breadcrumbs({ config }: { config: WorkspaceConfig }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const item = allNavItems(config, user?.role).find((i) => pathname === i.href || pathname.startsWith(i.href + "/"));
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-sm">
      <span className="truncate font-medium text-muted">{config.name}</span>
      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted/70" aria-hidden />
      <span className="truncate font-semibold text-foreground">{item?.label ?? "Dashboard"}</span>
    </div>
  );
}

/** Logo, workspace switcher and navigation, shared by the desktop sidebar and the mobile drawer. */
function SidebarBody({
  config,
  isAdmin,
  onNavigate,
  collapsed = false,
}: {
  config: WorkspaceConfig;
  isAdmin: boolean;
  onNavigate?: () => void;
  collapsed?: boolean;
}) {
  return (
    <>
      {/* A soft emerald glow behind the logo. */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(240px_140px_at_30%_0%,rgba(16,185,129,0.22),transparent_70%)]"
        aria-hidden
      />
      <div className={cn("relative pb-4 pt-5", collapsed ? "flex justify-center px-2" : "px-5")}>
        <Link href={`/${config.id}/dashboard`} aria-label="ATLAS TechTrack home" onClick={onNavigate}>
          <Wordmark variant="dark" compact={collapsed} />
        </Link>
        {isAdmin || collapsed ? null : (
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
          {config.name}
        </p>
        )}
      </div>
      {isAdmin && !collapsed ? (
        <div className="relative px-3 pb-3">
          <WorkspaceSwitcher current={config.id} onDark />
        </div>
      ) : null}
      <div
        className={cn(
          "relative flex-1 overflow-y-auto overflow-x-hidden border-t border-white/5 pb-6 pt-4",
          // The narrow icon rail hides its scrollbar (it still scrolls); the open menu shows a thin one.
          collapsed ? "px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" : "scroll-dark px-3",
        )}
      >
        <NavLinks config={config} onNavigate={onNavigate} collapsed={collapsed} />
      </div>
      {collapsed ? null : (
        <div className="relative border-t border-white/5 px-5 py-3 text-[10px] text-white/35">
          ATLAS SkillTech University · TechTrack
        </div>
      )}
    </>
  );
}

/**
 * Which TARA this portal shows: the shared agent page with its floating launcher (default), or —
 * for one release, AGENT_PAGE_CLASSIC=1 on the server — the classic floating chat panel.
 */
function useClassicAgent(workspace: string): boolean | null {
  const [classic, setClassic] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(`/${encodeURIComponent(workspace)}/agent/ui/page-mode`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { classic: false }))
      .then((d: { classic?: boolean }) => alive && setClassic(!!d.classic))
      .catch(() => alive && setClassic(false));
    return () => {
      alive = false;
    };
  }, [workspace]);
  return classic;
}

export function AppShell({ config, children }: { config: WorkspaceConfig; children: ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  const pathname = usePathname();
  const classicAgent = useClassicAgent(config.id);
  const onAgentPage = isAgentPagePath(pathname);
  const { user } = useAuth();
  const isAdmin = isAdminRole(user?.role);
  const collapsed = useSyncExternalStore(subscribeCollapse, readCollapse, () => false);
  // Collapsed: hovering (or tabbing into) the icon rail opens the full menu over the page
  // for a moment, without moving the page. A short delay stops it flashing open when the
  // pointer only passes over it, and a short grace period lets it be re-entered.
  const [peek, setPeek] = useState(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const schedulePeek = (open: boolean, ms: number) => {
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = setTimeout(() => {
      peekTimer.current = null;
      setPeek(open);
    }, ms);
  };
  useEffect(
    () => () => {
      if (peekTimer.current) clearTimeout(peekTimer.current);
    },
    [],
  );

  const toggleCollapsed = useCallback(() => {
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = null;
    setPeek(false);
    writeCollapse(!readCollapse());
  }, []);
  const expanded = !collapsed || peek;
  const [railOpen, setRailOpen] = useRightRail();
  const notes = useNotifications(() => setRailOpen(true));

  // Ctrl/Cmd + B toggles the sidebar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggleCollapsed();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleCollapsed]);

  return (
    // --rail: room the docked right sidebar takes (wide screens), so TARA's button moves over
    <div className={cn("min-h-screen bg-background [--rail:0px]", railOpen && "xl:[--rail:20rem]")}>
      {/* Desktop sidebar: the dark ATLAS-green brand panel */}
      <aside
        onPointerEnter={(e) => {
          if (collapsed && e.pointerType === "mouse") schedulePeek(true, 120);
        }}
        onPointerMove={(e) => {
          // The pointer can already be over the rail when the page loads (no "enter" then).
          if (collapsed && !peek && !peekTimer.current && e.pointerType === "mouse") schedulePeek(true, 120);
        }}
        onPointerLeave={(e) => {
          if (collapsed && e.pointerType === "mouse") schedulePeek(false, 250);
        }}
        onFocus={() => {
          if (collapsed) schedulePeek(true, 0);
        }}
        onBlur={(e) => {
          if (collapsed && !e.currentTarget.contains(e.relatedTarget as Node | null)) schedulePeek(false, 0);
        }}
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-white/5 bg-navy transition-[width,box-shadow] duration-200 lg:flex",
          expanded ? "w-64" : "w-16",
          collapsed && peek && "z-40 shadow-2xl shadow-black/40",
        )}
      >
        <SidebarBody config={config} isAdmin={isAdmin} collapsed={!expanded} />
      </aside>

      {/* Mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setDrawer(false)} aria-hidden />
          <div className="animate-in absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col bg-navy">
            <button
              onClick={() => setDrawer(false)}
              aria-label="Close menu"
              className="absolute right-3 top-5 z-10 text-white/60 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
            <SidebarBody config={config} isAdmin={isAdmin} onNavigate={() => setDrawer(false)} />
          </div>
        </div>
      )}

      {/* Main column */}
      <div className={cn("transition-[padding] duration-200", collapsed ? "lg:pl-16" : "lg:pl-64", railOpen && "xl:pr-80")}>
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border/80 bg-surface/75 px-4 backdrop-blur-md sm:px-6">
          <button
            onClick={() => setDrawer(true)}
            className="text-muted hover:text-foreground lg:hidden"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <button
            onClick={toggleCollapsed}
            className="hidden text-muted hover:text-foreground lg:inline-flex"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            title={`${collapsed ? "Expand" : "Collapse"} sidebar (Ctrl+B)`}
          >
            {collapsed ? <PanelLeftOpen className="h-5 w-5" /> : <PanelLeftClose className="h-5 w-5" />}
          </button>
          <div className="min-w-0 flex-1">
            <Breadcrumbs config={config} />
          </div>
          {/* TARA's header pill (kit 1.8 launcher puts it here; React renders the slot empty) */}
          <span data-agent-pill-slot="" className="flex items-center empty:hidden" />
          <HeaderExport config={config} />
          <ThemeToggle />
          <NotificationBell
            unread={notes.unread}
            pending={notes.pending.total}
            overdue={notes.pending.overdue}
            open={railOpen}
            onToggle={() => setRailOpen(!railOpen)}
          />
          <UserMenu />
        </header>
        <main className="w-full px-4 py-5 sm:px-6 sm:py-6 lg:px-8 animate-in">{children}</main>
      </div>
      {/* Notifications + Google Calendar, and the one-at-a-time popup */}
      <RightRail api={notes} open={railOpen} onClose={() => setRailOpen(false)} />
      <NotificationPopup api={notes} />
      {/* TARA, the TechTrack agent: the launcher opens her page as a slide-over (classic: the old panel) */}
      {classicAgent === true ? <AgentPanel workspace={config.id} /> : classicAgent === false && !onAgentPage ? <AgentLauncher workspace={config.id} /> : null}
    </div>
  );
}
