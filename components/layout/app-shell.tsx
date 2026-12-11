"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import type { WorkspaceConfig } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Wordmark } from "@/components/brand";
import { useAuth } from "@/components/providers/auth";
import { buildNav, allNavItems } from "./nav";
import { WorkspaceSwitcher } from "./workspace-switcher";
import { UserMenu } from "./user-menu";
import { ThemeToggle } from "./theme-toggle";
import { HeaderExport } from "@/components/export/header-export";

function NavLinks({ config, onNavigate }: { config: WorkspaceConfig; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const sections = buildNav(config, user?.role);
  return (
    <nav className="flex flex-col gap-5">
      {sections.map((section, i) => (
        <div key={i}>
          {section.heading ? (
            <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-wider text-muted">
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
                      "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors",
                      active
                        ? "bg-accent font-semibold text-primary"
                        : "text-foreground hover:bg-surface-2",
                    )}
                    aria-current={active ? "page" : undefined}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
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
      <span className="text-muted">/</span>
      <span className="truncate font-semibold text-foreground">{item?.label ?? "Dashboard"}</span>
    </div>
  );
}

export function AppShell({ config, children }: { config: WorkspaceConfig; children: ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  const { user } = useAuth();
  const isAdmin = user?.role === "Admin";

  return (
    <div className="min-h-screen bg-background">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-border bg-surface lg:flex">
        <div className="px-4 py-4">
          <Link href={`/${config.id}/dashboard`} aria-label="ATLAS TechTrack home">
            <Wordmark />
          </Link>
        </div>
        {isAdmin ? (
          <div className="px-3 pb-3">
            <WorkspaceSwitcher current={config.id} />
          </div>
        ) : null}
        <div className="scroll-thin flex-1 overflow-y-auto px-3 pb-6">
          <NavLinks config={config} />
        </div>
      </aside>

      {/* Mobile drawer */}
      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setDrawer(false)} aria-hidden />
          <div className="animate-in absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col border-r border-border bg-surface">
            <div className="flex items-center justify-between px-4 py-4">
              <Wordmark />
              <button onClick={() => setDrawer(false)} aria-label="Close menu" className="text-muted hover:text-foreground">
                <X className="h-5 w-5" />
              </button>
            </div>
            {isAdmin ? (
              <div className="px-3 pb-3">
                <WorkspaceSwitcher current={config.id} />
              </div>
            ) : null}
            <div className="scroll-thin flex-1 overflow-y-auto px-3 pb-6">
              <NavLinks config={config} onNavigate={() => setDrawer(false)} />
            </div>
          </div>
        </div>
      )}

      {/* Main column */}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-border bg-surface/80 px-4 backdrop-blur sm:px-6">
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
        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
