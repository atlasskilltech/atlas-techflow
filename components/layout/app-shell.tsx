"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight, Menu, X } from "lucide-react";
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

function NavLinks({ config, onNavigate }: { config: WorkspaceConfig; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const sections = buildNav(config, user?.role);
  return (
    <nav className="flex flex-col gap-5">
      {sections.map((section, i) => (
        <div key={i}>
          {section.heading ? (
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
                    className={cn(
                      "group relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-colors",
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
                    <span className="truncate">{item.label}</span>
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
}: {
  config: WorkspaceConfig;
  isAdmin: boolean;
  onNavigate?: () => void;
}) {
  return (
    <>
      {/* A soft emerald glow behind the logo. */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(240px_140px_at_30%_0%,rgba(16,185,129,0.22),transparent_70%)]"
        aria-hidden
      />
      <div className="relative px-5 pb-4 pt-5">
        <Link href={`/${config.id}/dashboard`} aria-label="ATLAS TechTrack home" onClick={onNavigate}>
          <Wordmark variant="dark" />
        </Link>
        {isAdmin ? null : (
        <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />
          {config.name}
        </p>
        )}
      </div>
      {isAdmin ? (
        <div className="relative px-3 pb-3">
          <WorkspaceSwitcher current={config.id} onDark />
        </div>
      ) : null}
      <div className="scroll-dark relative flex-1 overflow-y-auto border-t border-white/5 px-3 pb-6 pt-4">
        <NavLinks config={config} onNavigate={onNavigate} />
      </div>
      <div className="relative border-t border-white/5 px-5 py-3 text-[10px] text-white/35">
        ATLAS SkillTech University · TechTrack
      </div>
    </>
  );
}

export function AppShell({ config, children }: { config: WorkspaceConfig; children: ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  const { user } = useAuth();
  const isAdmin = isAdminRole(user?.role);

  return (
    <div className="min-h-screen bg-background">
      {/* Desktop sidebar: the dark ATLAS-green brand panel */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-white/5 bg-navy lg:flex">
        <SidebarBody config={config} isAdmin={isAdmin} />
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
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border/80 bg-surface/75 px-4 backdrop-blur-md sm:px-6">
          <button
            onClick={() => setDrawer(true)}
            className="text-muted hover:text-foreground lg:hidden"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex-1">
            <Breadcrumbs config={config} />
          </div>
          <HeaderExport config={config} />
          <ThemeToggle />
          <UserMenu />
        </header>
        <main className="w-full px-4 py-5 sm:px-6 sm:py-6 lg:px-8 animate-in">{children}</main>
      </div>
    </div>
  );
}
