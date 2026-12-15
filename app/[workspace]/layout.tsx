"use client";

import { useEffect, type ReactNode } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { useTeamTypes } from "@/components/providers/team-types";
import { useAuth } from "@/components/providers/auth";
import { WorkspaceStoreProvider } from "@/components/providers/workspace-store";
import { AppShell } from "@/components/layout/app-shell";
import { MEMBER_HIDDEN_PAGES } from "@/components/layout/nav";
import { Button } from "@/components/ui/button";
import { isAdmin } from "@/lib/auth/roles";

function Splash() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <span className="inline-block h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
    </div>
  );
}

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  const params = useParams();
  const router = useRouter();
  const pathname = usePathname();
  const { user, loading } = useAuth();
  const workspace = String(params.workspace);
  const teamTypes = useTeamTypes();
  const config = teamTypes.get(workspace);

  // Managers and employees only ever see their own team's workspace.
  const home = user && !isAdmin(user.role) && user.workspace ? user.workspace : null;
  const wrongWorkspace = !!home && home !== workspace;
  // Employees can't use the Manage pages, so send them home if they open one by URL.
  const page = pathname.split("/")[2] ?? "";
  const memberBlocked = user?.role === "Member" && MEMBER_HIDDEN_PAGES.includes(page);
  // A built-in team type the Admin deleted: go to the default one instead.
  const deletedType = !teamTypes.loading && teamTypes.builtinState.hidden.includes(workspace) && teamTypes.homeId !== workspace;

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
    else if (wrongWorkspace) router.replace(`/${home}/start`);
    else if (memberBlocked) router.replace(`/${workspace}/start`);
    else if (user && deletedType) router.replace(`/${teamTypes.homeId}/${page || "dashboard"}`);
  }, [loading, user, router, wrongWorkspace, home, memberBlocked, workspace, deletedType, teamTypes.homeId, page]);

  if (wrongWorkspace || memberBlocked || deletedType || (!config && teamTypes.loading)) return <Splash />;

  if (!config) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background px-6 text-center">
        <p className="text-lg font-semibold text-foreground">Page not found</p>
        <p className="text-sm text-muted">&ldquo;{workspace}&rdquo; is not a valid team type.</p>
        <Link href={`/${teamTypes.homeId}/dashboard`}>
          <Button>Go to the dashboard</Button>
        </Link>
      </div>
    );
  }

  if (loading || !user) return <Splash />;

  return (
    <WorkspaceStoreProvider key={config.id} config={config}>
      <AppShell config={config}>{children}</AppShell>
    </WorkspaceStoreProvider>
  );
}
