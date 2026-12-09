import {
  ClipboardList,
  Download,
  Grid3x3,
  LayoutDashboard,
  Settings,
  Sparkles,
  Table2,
  TrendingUp,
  UserCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { WorkspaceConfig } from "@/lib/types";

export interface NavItem {
  label: string;
  href: string; // relative to /[workspace]
  icon: LucideIcon;
}

export interface NavSection {
  heading?: string;
  items: NavItem[];
}

export function buildNav(config: WorkspaceConfig): NavSection[] {
  const base = `/${config.id}`;
  return [
    {
      items: [
        { label: "Dashboard", href: `${base}/dashboard`, icon: LayoutDashboard },
        { label: "Productivity Matrix", href: `${base}/matrix`, icon: Grid3x3 },
        { label: "Team Actuals", href: `${base}/actuals`, icon: Table2 },
        { label: "Individual Scorecard", href: `${base}/scorecard`, icon: UserCheck },
        { label: "Trends", href: `${base}/trends`, icon: TrendingUp },
      ],
    },
    {
      heading: "Logs",
      items: config.logs.map((log) => ({
        label: log.label,
        href: `${base}/logs/${log.key}`,
        icon: ClipboardList,
      })),
    },
    {
      heading: "Manage",
      items: [
        { label: "Team Roster", href: `${base}/roster`, icon: Users },
        { label: "Claude Projects", href: `${base}/claude`, icon: Sparkles },
        { label: "KPI Targets & Settings", href: `${base}/targets`, icon: Settings },
        { label: "Export", href: `${base}/export`, icon: Download },
      ],
    },
  ];
}

export function allNavItems(config: WorkspaceConfig): NavItem[] {
  return buildNav(config).flatMap((s) => s.items);
}
