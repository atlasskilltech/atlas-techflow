"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, User as UserIcon } from "lucide-react";
import { useAuth } from "@/components/providers/auth";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { roleLabel } from "@/lib/auth/roles";

export function UserMenu() {
  const { user, signOut } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(false);

  if (!user) return null;

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 w-9 items-center justify-center rounded-full focus:outline-none focus:ring-2 focus:ring-ring/40"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="User menu"
      >
        <Avatar name={user.name} email={user.email} picture={user.picture} size={36} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />
          <div className="animate-in absolute right-0 top-full z-20 mt-2 w-56 overflow-hidden rounded-lg border border-border bg-surface shadow-lg">
            <div className="border-b border-border px-4 py-3">
              <div className="flex items-center gap-3">
                <Avatar name={user.name} email={user.email} picture={user.picture} size={40} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                    <UserIcon className="h-3.5 w-3.5 text-muted" />
                    <span className="truncate">{user.name || user.email}</span>
                  </div>
                  <div className="mt-0.5 truncate text-xs text-muted">{user.email}</div>
                </div>
              </div>
              <div className="mt-2">
                <Badge tone="primary">{roleLabel(user.role)}</Badge>
              </div>
            </div>
            <button
              onClick={async () => {
                setOpen(false);
                await signOut();
                router.push("/login");
              }}
              className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-foreground hover:bg-surface-2"
            >
              <LogOut className="h-4 w-4 text-muted" />
              Sign out
            </button>
          </div>
        </>
      )}
    </div>
  );
}
