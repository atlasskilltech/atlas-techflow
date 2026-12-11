"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronsUpDown } from "lucide-react";
import { WORKSPACE_IDS, WORKSPACES } from "@/lib/config";
import type { WorkspaceId } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useAuth } from "@/components/providers/auth";

export function WorkspaceSwitcher({ current, onDark = false }: { current: WorkspaceId; onDark?: boolean }) {
  const router = useRouter();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const active = WORKSPACES[current];
  // Only Admins move between teams; everyone else sees their own workspace, fixed.
  const canSwitch = user?.role === "Admin";

  if (!canSwitch) {
    return (
      <div
        className={cn(
          "rounded-lg border px-3 py-2 text-sm",
          onDark ? "border-white/10 bg-white/5" : "border-border bg-surface-2",
        )}
      >
        <span className={cn("block text-[10px] font-medium uppercase tracking-wide", onDark ? "text-slate-400" : "text-muted")}>
          Workspace
        </span>
        <span className={cn("block truncate font-semibold", onDark ? "text-white" : "text-foreground")}>{active.name}</span>
      </div>
    );
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors",
          onDark
            ? "border-white/10 bg-white/5 hover:bg-white/10"
            : "border-border bg-surface-2 hover:bg-accent",
        )}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="min-w-0">
          <span
            className={cn(
              "block text-[10px] font-medium uppercase tracking-wide",
              onDark ? "text-slate-400" : "text-muted",
            )}
          >
            Workspace
          </span>
          <span className={cn("block truncate font-semibold", onDark ? "text-white" : "text-foreground")}>
            {active.name}
          </span>
        </span>
        <ChevronsUpDown className={cn("h-4 w-4 shrink-0", onDark ? "text-slate-400" : "text-muted")} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />
          <ul
            className="animate-in absolute left-0 right-0 top-full z-20 mt-1 overflow-hidden rounded-lg border border-border bg-surface shadow-lg"
            role="listbox"
          >
            {WORKSPACE_IDS.map((id) => (
              <li key={id}>
                <button
                  role="option"
                  aria-selected={id === current}
                  onClick={() => {
                    setOpen(false);
                    if (id !== current) router.push(`/${id}/dashboard`);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm hover:bg-surface-2",
                    id === current && "bg-accent",
                  )}
                >
                  <span>
                    <span className="block font-medium text-foreground">{WORKSPACES[id].name}</span>
                    <span className="block text-[11px] text-muted">{WORKSPACES[id].tagline}</span>
                  </span>
                  {id === current && <Check className="h-4 w-4 shrink-0 text-primary" />}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
