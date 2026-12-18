"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { BarChart3, CheckCircle2 } from "lucide-react";
import { Wordmark } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { useAuth } from "@/components/providers/auth";
import { useTeamTypes } from "@/components/providers/team-types";
import { isAdmin } from "@/lib/auth/roles";

const ERRORS: Record<string, string> = {
  not_registered:
    "This Google account doesn't have access to TechTrack. Ask an admin to add your email, then try again.",
  deactivated: "This TechTrack account is deactivated. Ask an admin to reactivate it.",
  cancelled: "Google sign-in was cancelled.",
  state: "Your sign-in session expired. Please try again.",
  google: "Google sign-in failed. Please try again.",
  not_configured: "Google sign-in is not configured on the server yet.",
};

export default function LoginPage() {
  return (
    <Suspense>
      <LoginView />
    </Suspense>
  );
}

function LoginView() {
  const { user, loading, signIn } = useAuth();
  const teamTypes = useTeamTypes();
  const router = useRouter();
  const params = useSearchParams();
  const errorKey = params.get("error");
  const error = errorKey ? (ERRORS[errorKey] ?? ERRORS.google) : "";
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (loading || !user) return;
    if (!isAdmin(user.role) && user.workspace) router.replace(`/${user.workspace}/start`);
    // Admins: wait for the team types so a deleted built-in isn't opened.
    else if (!teamTypes.loading) router.replace(`/${teamTypes.homeId}/start`);
  }, [loading, user, router, teamTypes.loading, teamTypes.homeId]);

  const start = () => {
    setBusy(true);
    signIn();
  };

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Brand panel */}
      <div className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-gradient-to-br from-navy via-navy-light to-[#060d0a] p-10 text-white lg:flex">
        <div className="relative z-10">
          <Wordmark variant="dark" className="h-9" />
        </div>
        <div className="relative z-10 max-w-md">
          <h1 className="text-3xl font-bold leading-tight">One home for every tech team&rsquo;s productivity.</h1>
          <p className="mt-3 text-slate-300">
            Track IT Support and Software Development teams against clear, role-based KPIs — tickets, releases, bugs,
            uptime and more — exactly as in the Atlas scorecards.
          </p>
          <ul className="mt-6 space-y-2.5 text-sm text-slate-200">
            {["Role-weighted KPI scoring & ratings", "Live dashboards, matrices and 12-month trends", "Excel export in the original template format"].map(
              (f) => (
                <li key={f} className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-primary" />
                  {f}
                </li>
              ),
            )}
          </ul>
        </div>
        <p className="relative z-10 text-xs text-slate-400">Atlas SkillTech University</p>
        <BarChart3 className="pointer-events-none absolute -bottom-10 -right-10 h-72 w-72 text-white/5" />
      </div>

      {/* Form panel */}
      <div className="scroll-thin flex h-screen w-full flex-col overflow-y-auto lg:w-1/2">
        <div className="flex items-center justify-between p-4">
          <div className="lg:hidden">
            <Wordmark />
          </div>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </div>
        <div className="flex flex-1 items-center justify-center px-6 py-6">
          <div className="w-full max-w-sm">
            <h2 className="text-2xl font-semibold text-foreground">Sign in</h2>
            <p className="mt-1 text-sm text-muted">Use your Google account to continue.</p>

            {error ? (
              <p className="mt-6 rounded-lg bg-red-soft px-3 py-2 text-sm text-red" role="alert">
                {error}
              </p>
            ) : null}

            <Button variant="outline" className="mt-6 w-full" onClick={start} disabled={busy}>
              {busy ? <Spinner /> : <GoogleGlyph />} Continue with Google
            </Button>

            <p className="mt-4 text-xs text-muted">
              Only accounts added by an administrator can sign in.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function GoogleGlyph() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 48 48" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.6 30.2 0 24 0 14.6 0 6.4 5.4 2.6 13.2l7.8 6.1C12.2 13.3 17.6 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.2-.4-4.7H24v9h12.7c-.5 3-2.2 5.5-4.7 7.2l7.3 5.7c4.3-3.9 6.8-9.7 6.8-17.2z" />
      <path fill="#FBBC05" d="M10.4 28.3c-.5-1.5-.8-3.1-.8-4.8s.3-3.3.8-4.8l-7.8-6.1C.9 16.1 0 19.9 0 24s.9 7.9 2.6 11.4l7.8-6.1z" />
      <path fill="#34A853" d="M24 48c6.2 0 11.4-2 15.2-5.5l-7.3-5.7c-2 1.4-4.7 2.3-7.9 2.3-6.4 0-11.8-3.8-13.6-9.3l-7.8 6.1C6.4 42.6 14.6 48 24 48z" />
    </svg>
  );
}
