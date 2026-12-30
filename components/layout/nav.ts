import {
  Blocks,
  Bot,
  BrainCircuit,
  ClipboardList,
  ClipboardCheck,
  Ticket,
  Download,
  Grid3x3,
  Network,
  LayoutDashboard,
  Settings,
  Sparkles,
  Table2,
  TrendingUp,
  UserCheck,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { WorkspaceConfig } from "@/lib/types";
import type { Role } from "@/lib/auth/types";
import { isAdmin, isSuperAdmin } from "@/lib/auth/roles";
import { AGENT_NAME } from "@/lib/agent/persona";

export interface NavItem {
  label: string;
  href: string; // relative to /[workspace]
  icon: LucideIcon;
  /** Other pages this item stays highlighted on (the Work Item Log on the Bug & Incident Log's address). */
  also?: string[];
}

/** Whether the page at `pathname` belongs to this item. */
export function navMatches(item: NavItem, pathname: string): boolean {
  return [item.href, ...(item.also ?? [])].some((h) => pathname === h || pathname.startsWith(h + "/"));
}

export interface NavSection {
  heading?: string;
  items: NavItem[];
}

export function buildNav(config: WorkspaceConfig, role?: Role): NavSection[] {
  const base = `/${config.id}`;
  const canManageUsers = isAdmin(role) || role === "Manager";
  // Employees only add their own log entries; the Manage pages are read-only for them.
  const isMember = role === "Member";
  const sections: NavSection[] = [
    {
      items: [
        { label: "Dashboard", href: `${base}/dashboard`, icon: LayoutDashboard },
        // TARA's full page (ATLAS Agent Page Standard) — every role
        { label: AGENT_NAME, href: `${base}/agent`, icon: Bot },
        { label: "Productivity Matrix", href: `${base}/matrix`, icon: Grid3x3 },
        { label: "Team Actuals", href: `${base}/actuals`, icon: Table2 },
        { label: "Individual Scorecard", href: `${base}/scorecard`, icon: UserCheck },
        { label: "Trends", href: `${base}/trends`, icon: TrendingUp },
        ...(config.id === "internal"
          ? [{ label: "Portal Activity", href: `${base}/activity`, icon: Network } as NavItem]
          : []),
        // every connected portal's tickets — each person sees only theirs (lib/tickets/visibility.ts)
        { label: "Portal Tickets", href: `${base}/tickets`, icon: Ticket },
      ],
    },
    {
      heading: "Logs",
      // The Bug & Incident Log is a tab of the Work Item Log where a team has both (its address still opens there).
      items: config.logs
        .filter((log) => !(log.key === "bugs" && config.logs.some((l) => l.key === "workItems")))
        .map((log) => ({
          label: log.label,
          href: `${base}/logs/${log.key}`,
          icon: ClipboardList,
          ...(log.key === "workItems" && config.logs.some((l) => l.key === "bugs") ? { also: [`${base}/logs/bugs`] } : {}),
        })),
    },
    {
      heading: "Manage",
      items: [
        ...(canManageUsers
          ? [{ label: "Users & Teams", href: `${base}/users`, icon: UserCog } as NavItem]
          : []),
        ...(isMember
          ? []
          : [
              { label: "Team Roster", href: `${base}/roster`, icon: Users } as NavItem,
              ...(config.custom ? [] : [{ label: "Claude Projects", href: `${base}/claude`, icon: Sparkles } as NavItem]),
              { label: "KPI Targets & Settings", href: `${base}/targets`, icon: Settings } as NavItem,
              { label: "Stakeholder Surveys", href: `${base}/surveys`, icon: ClipboardCheck } as NavItem,
              { label: "Export", href: `${base}/export`, icon: Download } as NavItem,
            ]),
        ...(isAdmin(role) ? [{ label: "Team Types", href: `${base}/team-types`, icon: Blocks } as NavItem] : []),
        // connect TARA to ATLAS IntelligenceOS (keys for the Agent API, /agent-api)
        ...(isSuperAdmin(role) ? [{ label: "IntelligenceOS", href: `${base}/intelligence-os`, icon: BrainCircuit } as NavItem] : []),
      ],
    },
  ];
  return sections.filter((s) => s.items.length > 0);
}

/** Manage pages an employee (Member) can't use; they are hidden and redirect home. */
export const MEMBER_HIDDEN_PAGES = ["roster", "claude", "targets", "surveys", "export", "users", "team-types", "intelligence-os"];

/**
 * Where a user lands in a workspace: employees go straight to the workspace's main log
 * (e.g. Work Item Log), everyone else to the dashboard.
 */
export function homeHref(config: WorkspaceConfig, role?: Role): string {
  const firstLog = config.logs[0];
  if (role === "Member" && firstLog) return `/${config.id}/logs/${firstLog.key}`;
  return `/${config.id}/dashboard`;
}

export function allNavItems(config: WorkspaceConfig, role?: Role): NavItem[] {
  return buildNav(config, role).flatMap((s) => s.items);
}
